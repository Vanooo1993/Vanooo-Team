import {walkthrough} from './walkthrough.js'
import {transcribe} from './voice.js'
import {estimate,documents} from './engine.js'
import {complete} from './pricing.js'
import {randomUUID} from 'node:crypto'
import {identify,visualSummary} from './visual-load.js'
import {createHash} from 'node:crypto'
export function reception(db,queue){
 db.exec('CREATE TABLE IF NOT EXISTS delivery22(ref TEXT PRIMARY KEY,stamp INTEGER,updated INTEGER,status TEXT,mid TEXT UNIQUE)')
 const prune=()=>db.prepare('DELETE FROM delivery22 WHERE updated<?').run(Date.now()-7*86400000)
 const mark=(ref,status,mid=null)=>{
 prune()
 db.prepare('INSERT INTO delivery22 VALUES(?,?,?,?,?) ON CONFLICT(ref) DO UPDATE SET updated=excluded.updated,status=excluded.status,mid=coalesce(excluded.mid,mid)').run(ref,Date.now(),Date.now(),status,mid)
 }
 const receipt=(mid,status,code)=>{
 queue?.receipt?.(mid,status,code)
 if(typeof mid!=='string'||!['sent','read','delivered','failed'].includes(status))return
 const row=db.prepare('SELECT * FROM delivery22 WHERE mid=?').get(mid)
 if(!row||['read','failed'].includes(row.status)||row.status==='delivered'&&status!=='read')return
 mark(row.ref,status)
 }
 const recent=()=>db.prepare('SELECT stamp,updated,status FROM delivery22 ORDER BY stamp DESC LIMIT 6').all()
 function pair(a,result,saved,sender){
 const job=saved.job||randomUUID()
 if(!a.quoteReady||!complete(result.record))return job
 const p=estimate(result.record,a.metrics)
 if(saved.visual)p.visual=visualSummary(saved.visual)
 // Only the authenticated inbound envelope supplies the private display number.
 p.whatsappSender=/^[1-9]\d{6,14}$/.test(sender)?sender:null
 if(p.standard.total&&p.affordable.total)queue.update(job,result.record,true,{refs:JSON.stringify(p),files:documents(result.record,p)})
 return job
 }
 return {mark,receipt,recent,pair}
}
async function attachment(id,c,formats,limit=5000000){
 if(!/^\d{1,32}$/.test(id))throw Error()
 const token=c.replyToken?.()||c.WA_PILOT_TOKEN
 if(!token)throw Error()
 const opts={headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(15000),redirect:'error'}
 const meta=await fetch('https://graph.facebook.com/v27.0/'+id+'?phone_number_id=__PRIVATE_PHONE_ID__',opts)
 if(!meta.ok)throw Error()
 const info=await meta.json(),url=new URL(info.url)
 if(url.origin!=='https://lookaside.fbsbx.com'||!formats.includes(String(info.mime_type).split(';')[0])||!(info.file_size>0&&info.file_size<=limit))throw Error()
 const file=await fetch(url,opts)
 if(!file.ok)throw Error()
 const chunks=[];let size=0
 for await(const b of file.body){size+=b.length;if(size>limit)throw Error();chunks.push(b)}
 if(size!==Number(info.file_size))throw Error()
 const bytes=Buffer.concat(chunks)
 if(info.sha256&&createHash('sha256').update(bytes).digest('base64')!==info.sha256&&createHash('sha256').update(bytes).digest('hex')!==info.sha256)throw Error()
 return {bytes,type:String(info.mime_type).split(';')[0]}
}
export async function voiceNote(id,c){
 const {bytes,type}=await attachment(id,c,['audio/ogg','audio/mpeg','audio/mp4','audio/webm','audio/wav'])
 return transcribe(c.OPENAI_API_KEY,bytes,type)
}
import {Worker} from 'node:worker_threads'
let decoding=false
export async function frames(bytes,core=process.env.TEAM_CORE,wasm=process.env.TEAM_WASM){
 if(decoding||!core||!wasm||bytes.subarray(4,8).toString()!=='ftyp')throw Error()
 const worker=new Worker(new URL('./frames.js',import.meta.url),{workerData:{bytes,core,wasm},env:{},execArgv:[],resourceLimits:{maxOldGenerationSizeMb:96}})
 decoding=true
 let timer
 try{
  return await new Promise((resolve,reject)=>{
   timer=setTimeout(()=>reject(Error()),25000)
   worker.once('error',reject)
   worker.once('exit',()=>reject(Error()))
   worker.once('message',result=>result.frames?.length>=2?resolve(result):reject(Error()))
  })
 }finally{clearTimeout(timer);await worker.terminate();decoding=false}
}
// Decode one video at a time. A second chat can wait briefly instead of
// being rejected just because another video's worker is still finishing.
let decodeQueue=Promise.resolve(),waiting=0
async function queuedFrames(bytes,current){
 if(waiting>=3)throw Error('Decoder busy')
 waiting++
 const task=decodeQueue.then(()=>{
  if(!current())throw Error('Chat changed')
  return frames(bytes)
 })
 decodeQueue=task.catch(()=>{})
 try{return await task}finally{waiting--}
}
export async function inspectLoad(media,c,previous,current=()=>true,notes=''){
 if(!media.length||media.length>6||media.filter(m=>m.type==='video').length>2)throw Error('Split media')
 const narration=[]
 let unclear=false
 const images=[],seen=new Set(previous?.digests||[])
 let bytesRead=0,photos=previous?.photos||0,clips=previous?.clips||0
 for(const item of media){
  if(!current())throw Error('Chat changed')
  const clip=item.type==='video'
  if(!clip&&item.type!=='image')throw Error('Unsupported media')
  const {bytes,type}=await attachment(item.id,c,clip?['video/mp4','video/3gpp']:['image/jpeg','image/png'],clip?16000000:5000000)
  if(!current()||(bytesRead+=bytes.length)>24000000)throw Error('Review media')
  const digest=createHash('sha256').update(bytes).digest('hex')
  if(seen.has(digest))continue
  seen.add(digest)
  if(clip){
   const {frames:samples,speech,unreadable}=await (c.practiceDecode||queuedFrames)(bytes,current)
   if(!current())throw Error('Chat changed')
   const audio=await walkthrough(c,speech,unreadable)
   if(!current())throw Error('Chat changed')
   if(audio.hold)return {kind:audio.hold}
   if(audio.text)narration.push({video:clips+1,firstFrame:images.length+1,lastFrame:images.length+samples.length,text:audio.text})
   if(audio.unclear)unclear=true
   for(const frame of samples)images.push({type:'input_image',image_url:'data:image/jpeg;base64,'+Buffer.from(frame).toString('base64')})
   clips++
  }else{
   const header=bytes.subarray(0,8).toString('hex')
   if(type==='image/jpeg'?!header.startsWith('ffd8ff'):header!=='89504e470d0a1a0a')throw Error('Review image')
   images.push({type:'input_image',image_url:'data:'+type+';base64,'+bytes.toString('base64')})
   photos++
  }
 }
 if(!images.length&&previous)return previous
 if(!current())throw Error('Chat changed')
 const plan=await identify(images,previous,c,{notes,narration,unclear})
 if(plan.kind!=='inventory')return {kind:plan.kind}
 return {...plan,digests:[...seen].slice(-24),photos,clips}
}
