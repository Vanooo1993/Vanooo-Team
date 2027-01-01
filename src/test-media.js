import {randomUUID} from 'node:crypto'
import {statfsSync} from 'node:fs'
import {audioFormat} from './voice.js'

const chunk=2000000
function format(kind,b){
 const hex=b.subarray(0,12).toString('hex'),brand=b.toString('latin1',4,12)
 if(kind==='voice')return audioFormat(b)
 if(kind==='photos'){
  if(hex.startsWith('ffd8ff'))return 'image/jpeg'
  if(hex.startsWith('89504e470d0a1a0a'))return 'image/png'
  if(/^47494638(37|39)61/.test(hex))return 'image/gif'
  if(hex.startsWith('52494646')&&brand.endsWith('WEBP'))return 'image/webp'
  if(/^ftyp(avif|avis)/.test(brand))return 'image/avif'
  if(/^ftyp(heic|heix|mif1|msf1)/.test(brand))return 'image/heic'
 }else if(kind==='video'){
  if(hex.startsWith('1a45dfa3'))return 'video/webm'
  if(brand==='ftypqt  ')return 'video/quicktime'
  if(/^ftyp/.test(brand))return 'video/mp4'
 }
}
export function testMediaStore(db,dir,seal,open){
 db.exec(`CREATE TABLE IF NOT EXISTS testFiles(
  id TEXT PRIMARY KEY, device TEXT, stamp INTEGER, kind TEXT, mime TEXT, size INTEGER, received INTEGER,
  chat TEXT REFERENCES chats(id) ON DELETE CASCADE);
 CREATE INDEX IF NOT EXISTS attached ON testFiles(chat);
 CREATE INDEX IF NOT EXISTS staging ON testFiles(device);
 CREATE TABLE IF NOT EXISTS testChunks(
  file TEXT REFERENCES testFiles(id) ON DELETE CASCADE, idx INTEGER, bytes BLOB, PRIMARY KEY(file,idx))`)
 const purge=()=>db.prepare('DELETE FROM testFiles WHERE chat IS NULL AND stamp<?').run(Date.now()-3600000)
 purge()
 setInterval(()=>{try{purge()}catch{}},600000).unref()
 const pending=db.prepare('SELECT * FROM testFiles WHERE id=? AND device=? AND chat IS NULL')
 function stage(device,kind,id,size,offset,b){
  const limit={voice:5000000,photos:25000000,video:400000000}[kind]
  if(!limit||size<12||size>limit||offset%chunk||offset>=size||b.length!==Math.min(chunk,size-offset))throw Error()
  if(dir){
   const {bavail,bsize}=statfsSync(dir)
   if(bavail*bsize<size-offset+256000000)throw Error('space')
  }
  db.exec('BEGIN IMMEDIATE')
  try{
   if(id==='new'){
    const mime=format(kind,b)
    if(offset||!mime)throw Error()
    const usage=db.prepare('SELECT count(*) n,sum(size) total FROM testFiles WHERE device=?').get(device)
    if(usage.n>=6||usage.total+size>400000000)throw Error('pending')
    id=randomUUID()
    db.prepare('INSERT INTO testFiles VALUES(?,?,?,?,?,?,0,NULL)').run(id,device,Date.now(),kind,mime,size)
   }
   const row=pending.get(id,device)
   if(!row||row.size!==size||row.kind!==kind||row.received!==offset)throw Error()
   const i=offset/chunk
   db.prepare('INSERT INTO testChunks VALUES(?,?,?)').run(id,i,seal(id+'/chunk/'+i,b,true))
   db.prepare('UPDATE testFiles SET received=received+?,stamp=? WHERE id=?').run(b.length,Date.now(),id)
   db.exec('COMMIT')
   return id
  }catch(e){db.exec('ROLLBACK');throw e}
 }
 function verify(device,ids,kind,count){
  if(!Array.isArray(ids)||ids.length!==count||new Set(ids).size!==count)throw Error()
  for(const id of ids){
   const row=typeof id==='string'&&pending.get(id,device)
   if(!row||row.kind!==kind||row.received!==row.size)throw Error()
  }
 }
 function attach(device,ids,chat){
  for(const id of ids||[])if(!db.prepare('UPDATE testFiles SET chat=?,device=NULL WHERE id=? AND device=? AND received=size AND chat IS NULL').run(chat,id,device).changes)throw Error()
 }
 const discard=(device,id)=>db.prepare('DELETE FROM testFiles WHERE device=? AND id=? AND chat IS NULL').run(device,id)
 async function read(id,req,res,current,send){
  const row=db.prepare('SELECT size,mime FROM testFiles WHERE id=? AND chat IS NOT NULL').get(id)
  if(!row)return send(404,{})
  const {size,mime}=row,range=req.headers.range
  let start=0,end=size-1
  if(range){
   const m=/^bytes=(\d*)-(\d*)$/.exec(range)
   if(m){
    start=m[1]?Number(m[1]):Math.max(0,size-Number(m[2]))
    if(m[1]&&m[2])end=Math.min(end,Number(m[2]))
   }
   if(!m||start>end){res.writeHead(416,{'Content-Range':'bytes */'+size,'Cache-Control':'no-store'});return res.end()}
  }
  const ext=({'video/quicktime':'mov','audio/mp4':'m4a','audio/mpeg':'mp3'})[mime]||mime.split('/')[1]
  res.writeHead(range?206:200,{'Content-Disposition':'inline; filename="AI-Test-'+id.slice(0,8)+'.'+ext+'"','Content-Type':mime,'Content-Length':end-start+1,'Accept-Ranges':'bytes',
   ...(range?{'Content-Range':'bytes '+start+'-'+end+'/'+size}:{}),
   'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin',
   'Content-Security-Policy':"default-src 'none'; sandbox; frame-ancestors 'none'",'Referrer-Policy':'no-referrer'})
  if(req.method==='HEAD')return res.end()
  try{
   const part=db.prepare('SELECT bytes FROM testChunks WHERE file=? AND idx=?')
   for(let i=Math.floor(start/chunk);i<=Math.floor(end/chunk);i++){
    if(res.destroyed||!current())return res.destroy()
    const b=open(id+'/chunk/'+i,part.get(id,i).bytes,true)
    if(!res.write(b.subarray(Math.max(0,start-i*chunk),end+1-i*chunk))){
     await new Promise(resolve=>{
      const done=()=>{res.off('drain',done);res.off('close',done);resolve()}
      res.once('drain',done);res.once('close',done)
     })
    }
   }
   res.end()
  }catch{res.destroy()}
 }
 return {stage,verify,attach,discard,read}
}
