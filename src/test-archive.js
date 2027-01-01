import {testMediaStore} from './test-media.js'
import {DatabaseSync} from 'node:sqlite'
import {createCipheriv,createDecipheriv,hkdfSync,randomBytes,randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {chmodSync} from 'node:fs'

// Separate from operational data. Only synthetic tests use a volatile database.
export function testArchive(c,dir){
 if(c.productionStorage&&(!dir||!c.APP_SECRET))throw Error('Private test storage required')
 const key=hkdfSync('sha256',c.APP_SECRET||randomBytes(32),'Vanooo Team','AI Test conversations v1',32)
 const file=dir?join(dir,'ai-test.sqlite'):':memory:'
 const db=new DatabaseSync(file)
 if(dir)chmodSync(file,0o600)
 db.exec(`PRAGMA busy_timeout=2500; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON; PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS chats(
  id TEXT PRIMARY KEY, author TEXT NOT NULL, device TEXT UNIQUE, stamp INTEGER, n INTEGER, label BLOB, state BLOB);
 CREATE TABLE IF NOT EXISTS turns(
  chat TEXT REFERENCES chats(id) ON DELETE CASCADE, seq INTEGER, data BLOB, PRIMARY KEY(chat,seq));
 CREATE INDEX IF NOT EXISTS by_date ON chats(stamp DESC)`)
 const seal=(tag,value,binary=false)=>{
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv)
  cipher.setAAD(Buffer.from(tag))
  const bytes=Buffer.concat([cipher.update(binary?value:JSON.stringify(value)),cipher.final()])
  return Buffer.concat([iv,cipher.getAuthTag(),bytes])
 }
 const open=(tag,b,binary=false)=>{
  const d=createDecipheriv('aes-256-gcm',key,b.subarray(0,12))
  d.setAAD(Buffer.from(tag))
  d.setAuthTag(b.subarray(12,28))
  const plain=Buffer.concat([d.update(b.subarray(28)),d.final()])
  return binary?plain:JSON.parse(plain)
 }
 const files=testMediaStore(db,dir,seal,open)
 const active=db.prepare('SELECT id,n,state FROM chats WHERE device=? AND author=?')
 const messages=(id,n=0)=>db.prepare('SELECT seq,data FROM turns WHERE chat=? AND seq>? ORDER BY seq').all(id,n)
  .map(t=>open(id+'/'+t.seq,t.data))
 function load(device,user,full=false){
  const row=active.get(device,user.op)
  if(!row)return {}
  const {id,n}=row
  return {...open(id+'/state',row.state),id,n,history:messages(id,full?0:Math.max(0,n-18))}
 }
 function append(device,user,saved,turn,state){
  const id=saved.id||randomUUID(),n=(saved.n||0)+1
  const bytes=seal(id+'/state',state),data=seal(id+'/'+n,turn)
  db.exec('BEGIN IMMEDIATE')
  try{
   if(n===1)db.prepare('INSERT INTO chats VALUES(?,?,?,?,?,?,?)').run(id,user.op,device,Date.now(),n,seal(id+'/name',user.name||'Staff'),bytes)
   else if(!db.prepare('UPDATE chats SET stamp=?,n=?,state=? WHERE id=? AND author=? AND device=? AND n=?')
    .run(Date.now(),n,bytes,id,user.op,device,n-1).changes)throw Error('Chat changed')
   db.prepare('INSERT INTO turns VALUES(?,?,?)').run(id,n,data)
   files.attach(device,turn.originals,id)
   db.exec('COMMIT')
   return id
  }catch(e){db.exec('ROLLBACK');throw e}
 }
 function team(device,user,selected,busy,seen){
  const chats=[]
  let history
  const rows=db.prepare('SELECT id,author,device,stamp,n,label FROM chats WHERE device IS NOT ? ORDER BY stamp DESC,rowid DESC').all(device)
  for(const row of rows){
   const {id,stamp,n}=row
   chats.push({id,stamp,name:open(id+'/name',row.label),count:n,mine:row.author===user.op,busy:busy.has(row.device)})
   if(id===selected&&n!==seen)history=messages(id).map(({body,sent,kind,media,plan,originals})=>({body,sent,kind,media,plan,originals}))
  }
  const current=active.get(device,user.op)
  return {chats,messages:history,current:current?.id||null,length:current?.n||0}
 }
 function start(device,user){
  db.prepare('UPDATE chats SET device=NULL,state=NULL WHERE device=? AND author=?').run(device,user.op)
 }
 function remove(id,count,user,busy){
  const row=db.prepare('SELECT device FROM chats WHERE id=? AND author=? AND n=?').get(id,user.op,count)
  if(!row||busy.has(row.device))return false
  return !!db.prepare('DELETE FROM chats WHERE id=? AND author=? AND n=?').run(id,user.op,count).changes
 }
 return {load,append,team,start,remove,files}
}
