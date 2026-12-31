import {callerLabel,titleNumber} from './call-label.js'
import {randomBytes,createHash,timingSafeEqual} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {callBytes} from './call-desk.js'
import {audioFormat} from './voice.js'

// Only the owner's shortcut can submit. A separately paired Google worker
// can collect new files, never read other calls or manage the shortcut.
const secret=()=>randomBytes(32).toString('hex')
const sha=b=>createHash('sha256').update(b).digest('hex')
const matches=(token,key)=>!!key&&timingSafeEqual(Buffer.from(sha(token)),Buffer.from(key))
const day=86400000
export function iphoneInbox(store,blob,desk,connected,clock=Date.now){
 function read(){
  const s=store.load()
  s.queue??=[]
  s.done??=[]
  s.done=s.done.filter(v=>v.at>clock()-7*day)
  return s
 }
 function status(){
  const s=read()
  return {linked:!!s.worker,active:!!s.upload,pending:s.queue.length,seen:s.seen,saved:s.saved,issue:s.issue}
 }
 function manage(action){
  const s=read()
  if(action==='stop'){
   delete s.upload
   delete s.pair
   store.save(s)
   return {ok:true}
  }
  if(!connected())throw Error('offline')
  if(action==='worker'){
   const code=secret()
   const script=readFileSync(new URL('./iphone.gs',import.meta.url),'utf8').replace('ONETIME_PAIR',code)
   store.save({...s,pair:sha(code),until:clock()+1800000})
   return {script}
  }
  if(action==='key'&&s.worker){
   const token=secret()
   store.save({...s,upload:sha(token)})
   return {token}
  }
  throw Error('unavailable')
 }
 async function receive(req,send,path){
  const reply=(code,message)=>send(code,{message})
  const token=req.headers['x-vanooo-key']||''
  if(req.method!=='POST'||req.headers.origin||!/^[a-f0-9]{64}$/.test(token)||!connected())return reply(403,'Check shortcut pairing in Team.')
  let s=read()
  if(path==='/control/iphone/pair'&&matches(token,s.pair)&&s.until>clock()){
   const worker=secret()
   delete s.pair
   store.save({...s,worker:sha(worker),seen:clock()})
   return send(200,{worker})
  }
  if(path==='/control/iphone/upload'&&matches(token,s.upload)){
   let audio
   try{audio=await callBytes(req)}catch{return reply(413,'Share one recording up to 24 MB.')}
   if(audio.length<250||!['audio/mp4','audio/wav','audio/mpeg'].includes(audioFormat(audio)))return reply(400,'Select Share Audio on one M4A, WAV or MP3 recording.')
   s=read()
   if(!connected()||!matches(token,s.upload))return reply(403,'Shortcut disconnected.')
   const header=req.headers['x-recording-number']
   const supplied=callerLabel(header)
   if(header&&!supplied&&header!=='0')return reply(400,'Check the caller number, or enter 0 for unknown. Nothing uploaded.')
   const displayNumber=supplied||(!header&&audioFormat(audio)==='audio/mp4'?titleNumber(audio):'')
   const id=sha(audio)
   if(s.done.some(v=>v.id===id))return reply(200,'Already saved. Check Phone enquiries in Reviews.')
   if(s.queue.some(v=>v.id===id))return reply(200,'Already queued. Check Phone enquiries in Reviews.')
   if(!s.seen||clock()-s.seen>900000)return reply(503,'Drive worker is offline. Keep the recording and try again later.')
   if(s.queue.length>=4||s.done.filter(v=>clock()-v.at<3600000).length>=15)return reply(429,'Inbox busy. Keep the recording and try again later.')
   const at=clock()
   blob(id).save({data:audio.toString('base64')})
   s.queue.push({id,at,displayNumber,fromTitle:!!displayNumber&&!supplied,ext:{'audio/mp4':'m4a','audio/wav':'wav','audio/mpeg':'mp3'}[audioFormat(audio)]})
   store.save(s)
   return reply(202,'Queued for Google Drive and AI. Check Reviews → Phone enquiries in a few minutes.')
  }
  if(!['/control/iphone/next','/control/iphone/saved'].includes(path)||!matches(token,s.worker))return reply(403,'Check connection.')
  const job=s.queue[0]
  if(path==='/control/iphone/next'){
   s.seen=clock()
   if(job&&clock()-job.at>day){
    s.queue.shift()
    s.issue='An upload expired. Share the recording again.'
    blob(job.id).clear()
    store.save(s)
    return send(200,{})
   }
   store.save(s)
   if(!job)return send(200,{})
   return send(200,{id:job.id,ext:job.ext,at:job.at,data:blob(job.id).load().data})
  }
  if(path!=='/control/iphone/saved'||!job||job.id!==req.headers['x-file-hash'])return reply(409,'No matching job.')
  const current=()=>connected()&&matches(token,read().worker)
  const audio=Buffer.from(blob(job.id).load().data,'base64')
  if(sha(audio)!==job.id)return reply(409,'Retry upload.')
  try{
   const result=await desk.ingest({audio,at:job.at,sourceId:'iphone-'+job.id,caller:null,displayNumber:job.displayNumber,fromTitle:job.fromTitle,permitted:true},current)
   s=read()
   if(!current()||s.queue[0]?.id!==job.id)return reply(409,'Already processed.')
   s.queue.shift()
   s.done.push({id:job.id,at:clock()})
   s.saved=clock()
   s.issue=result.duplicate?'Duplicate audio. Check the original review.':''
   store.save(s)
   blob(job.id).clear()
   return send(200,{ok:true})
  }catch{return reply(503,'Saved to Drive. Will retry analysis.')}
 }
 return {manage,status,receive}
}
