import {callerLabel} from './call-label.js'
import {readFileSync} from 'node:fs'
import {createHash,randomUUID,randomBytes,timingSafeEqual} from 'node:crypto'
import {callOpener} from './customer-intent.js'
import {number} from './commands.js'
import {audioFormat,transcribe} from './voice.js'
import {post} from './meta.js'
import {briefCall,extractCall,verifiedTemplate,templateName,templateText} from './call-intake.js'

const day=86400000
const hash=b=>createHash('sha256').update(b).digest('hex')
export const maxCallBytes=24000000
const types=['audio/mp4','audio/mpeg','audio/wav','audio/webm','audio/ogg']

// The contact is supplied by the call source. A transcript cannot set a
// recipient or open a WhatsApp service window. No call is a payment receipt.
export function callDesk({c,store,tx,excluded,blocked,recordOutbound,clock=Date.now,reviewOnly=false,conversation=()=>null,logReply=()=>{},allowSend=()=>false,stopped=()=>false,speech=transcribe,extract=reviewOnly?briefCall:extractCall,smsActive=()=>false,allow=()=>false,own=()=>{},template=verifiedTemplate,transport=post}){
 const read=()=> (store.load().rows||[]).filter(r=>clock()-r.at<7*day)
 const change=fn=>tx(()=>{
  const rows=read(),value=fn(rows)
  store.save({rows})
  return value
 })
 function smsEligible(rows,r){
  return !!(!reviewOnly&&r?.automatic&&!['Handled','Test call'].includes(r.outcome)&&r.stage==='Check details'&&r.channel==='SMS'&&r.draft&&r.code&&!r.delivery&&
   /^447(?:[1-5]|[7-9])\d{8}$/.test(r.phone)&&r.at<=clock()&&clock()-r.at<3600000&&
   !excluded(r.phone)&&!blocked(r.phone)&&smsActive(r.phone,r.at)&&
   !rows.some(other=>other.id!==r.id&&other.phone===r.phone&&clock()-other.at<day))
 }
 function reserveSms(id){
  return change(rows=>{
   const r=rows.find(r=>r.id===id)
   if(!smsEligible(rows,r))return false
   delete r.code
   r.delivery='SMS reserved · check Google Messages before any further contact'
   r.smsAt=clock()
   return true
  })
 }
 function finishSms(id){
  return change(rows=>{
   const r=rows.find(r=>r.id===id)
   if(!r?.smsAt||r.smsDone||r.stage!=='Check details')return false
   r.smsDone=true
   r.delivery='SMS submitted in Google Messages'
   return true
  })
 }
 function label(id,expected,input){
  const value=callerLabel(input)
  if(!value&&input!=='')return false
  return change(rows=>{
   const r=rows.find(x=>x.id===id)
   if(!r||r.phone||r.delivery||r.stage==='Closed'||(r.label||'')!==expected)return false
   r.revision=(r.revision||0)+1
   r.label=value
   r.labelOrigin=value?'Owner':''
   return true
  })
 }
 // Review notes are owner-only and never flow into a customer reply.
 function linkDrive(file,digest){
  if(typeof file!=='string'||!/^[-\w]{20,100}$/.test(file)||typeof digest!=='string'||!/^([a-f0-9]{64}|groundwire)$/.test(digest))return false
  const ref=hash(digest==='groundwire'?file:'iphone-'+digest)
  const matches=r=>r.automatic&&r.ref===ref&&r.stage!=='Closed'&&(digest==='groundwire'?r.ref!==hash('iphone-'+r.fingerprint):r.fingerprint===digest)
  if(!read().some(matches))return false
  return change(rows=>{
   const hits=rows.filter(matches)
   if(hits.length!==1||rows.some(r=>r!==hits[0]&&r.driveId===file))return false
   if(hits[0].driveId)return hits[0].driveId===file
   hits[0].driveId=file
   return true
  })
 }
 const paused=r=>!!(reviewOnly&&r.phone&&stopped(r.phone))
 const recipient=r=>r.phone||r.label
 const waiting=r=>r.waitUntil>clock()&&r.stage==='Check details'&&!['Handled','Test call'].includes(r.outcome)
 function route(r){
  const to=recipient(r)
  if(!reviewOnly||!r.draft||r.stage!=='Check details'||r.delivery||!to||excluded(to)||stopped(to)||!allowSend(to,r.at)||
   ['Handled','Test call'].includes(r.outcome)||busy.has(r.id)||!/^\d{8,15}$/.test(to))return
  return conversation(to)
 }
 function remember(id,type,mid,failed=false){
  return change(rows=>{
   const r=rows.find(x=>x.id===id)
   if(!r||r.stage==='Closed'||r.sending!==type)return
   delete r.sending
   if(!mid){
    if(type==='reply')delete r.waitUntil
    r.delivery=failed?'WhatsApp rejected the '+type+'. Check Chats.':'Delivery unknown · check Chats before any further contact.'
    return
   }
   r.mid=hash(mid)
   r.messageType=type
   delete r.receipt
   if(type==='reply'){
    r.stage='Continued on WhatsApp'
    r.outcome='Handled'
    delete r.waitUntil
   }
   r.delivery=(type==='reply'?'Reply':'Invitation')+' accepted by WhatsApp · awaiting delivery'
  })
 }
 async function dispatch(id,to,type,token,payload){
  let mid,failed=false
  try{
   const res=await transport('https://graph.facebook.com/v27.0/__PRIVATE_PHONE_ID__/messages',token,{messaging_product:'whatsapp',recipient_type:'individual',to,...payload})
   mid=res?.messages?.[0]?.id
   if(mid)own(mid)
  }catch(e){failed=/^http-4\d\d-code-/.test(e.message)}
  remember(id,type,mid,failed)
  if(mid)recordOutbound?.(to,mid,payload.text?.body||'[WhatsApp invitation]')
  return mid
 }
 async function approveSend(id,input,current){
  if(!reviewOnly||input?.confirm!==true||input.consent!==true||typeof input.draft!=='string'||!input.draft.trim()||input.draft.length>1100)return false
  const check=rows=>{
   const r=rows.find(x=>x.id===id)
   if(!current()||!r||!input.route||route(r)!==input.route||recipient(r)!==input.recipient||(r.revision||0)!==input.revision||
    rows.some(x=>x.id!==id&&recipient(x)===input.recipient&&(waiting(x)||x.sending)))return
   return r
  }
  if(!check(read()))return false
  let verified
  if(input.route==='first'&&input.invite===true){
   try{verified=await template(c)}
   catch{
    // The company may have messaging access without template management.
    // Only this owner-selected English utility template, checked in Manager,
    // can be submitted in that case. Never override an actual mismatch.
    if(input.managerTemplate===templateName&&input.preview===templateText){
     verified={language:'en',token:c.quoteToken?.()||c.replyToken?.()||c.WA_PILOT_TOKEN}
    }
   }
  }
  const direct=input.route.startsWith('text-')
  const token=direct?(c.quoteToken?.()||c.replyToken?.()||c.WA_PILOT_TOKEN):verified?.token
  if(direct&&!token)return false
  const type=direct?'reply':'invitation'
  const saved=change(rows=>{
   const r=check(rows)
   if(!r)return false
   r.draft=input.draft.trim()
   r.approved=clock()
   r.revision=input.revision+1
   delete r.code
   if(!direct)r.waitUntil=Math.min(r.at+7*day,clock()+day)
   if(!token){r.delivery='Nothing sent · waiting for a WhatsApp greeting';return true}
   r.sending=type
   r.delivery='Submitting '+type+' · check Chats before any further contact'
   return true
  })
  if(!saved)return false
  if(token){
   const mid=await dispatch(id,input.recipient,type,token,direct?
   {type:'text',text:{body:input.draft.trim(),preview_url:false}}:
   {type:'template',template:{name:templateName,language:{code:verified.language}}})
   if(mid&&direct)logReply(input.recipient,input.draft.trim(),mid)
  }
  return true
 }
 // Called inside the verified inbound transaction after deduplication.
 // A new question, opt-out or a pause invalidates the queued wording.
 function greeting(phone,body,stamp,allowed){
  if(!reviewOnly)return
  const rows=read(),hits=rows.filter(r=>recipient(r)===phone&&waiting(r))
  if(!hits.length)return
  const r=hits[0]
  if(stamp<Math.floor(r.approved/1000)*1000)return
  const ok=hits.length===1&&allowed&&!excluded(phone)&&!stopped(phone)&&allowSend(phone,r.at)&&
   /^(hi|hello|hey|hi there|yes|move|good morning|good afternoon|good evening|مرحبا|👋)[.!\s]*$/iu.test(body.trim())
  for(const x of hits){
   delete x.waitUntil
   delete x.sending
   x.revision++
   x.delivery=ok?'Submitting approved reply · check Chats before any further contact':'Approval cancelled · check the latest WhatsApp message'
  }
  if(ok)r.sending='reply'
  store.save({rows})
  if(ok)return {id:r.id,draft:r.draft,facts:r.facts||{}}
 }
 function approveDraft(id,input){
  if(!reviewOnly||typeof input?.draft!=='string'||!input.draft.trim()||input.draft.length>1100||input.confirm!==true)return false
  return change(rows=>{
   const r=rows.find(x=>x.id===id)
   if(!r?.draft||paused(r)||r.stage!=='Check details'||r.delivery||busy.has(id)||['Test call','Handled'].includes(r.outcome)||(r.revision||0)!==input.revision)return false
   r.draft=input.draft.trim()
   r.approved=clock()
   r.revision=input.revision+1
   delete r.code
   return true
  })
 }
 const eligible=r=>!paused(r)&&r.driveId&&!r.summary&&!r.delivery&&!r.approved&&!r.draft&&!r.reason&&!['Handled','Test call'].includes(r.outcome)&&['Needs review','Check recording','Check existing conversation'].includes(r.stage)&&!busy.has(r.id)
 const pendingAudio=()=>reviewOnly?read().filter(eligible).slice(0,10).map(r=>r.driveId):[]
 async function reanalyse(file,audio,current){
  if(!reviewOnly||!file||!current()||busy.size>=2)return false
  const digest=hash(audio)
  const row=read().find(r=>r.driveId===file&&eligible(r)&&r.fingerprint===digest)
  if(!row)return false
  busy.add(row.id)
  try{
   const raw=await speech(c.OPENAI_API_KEY,audio,audioFormat(audio))
   if(!current())return false
   const brief=await extract(c,raw,row.at)
   if(!current())return false
   return change(rows=>{
    const r=rows.find(x=>x.id===row.id)
    if(!r||paused(r)||r.stage!==row.stage||r.revision!==row.revision||r.delivery||r.summary||r.draft)return false
    Object.assign(r,brief,{revision:(r.revision||0)+1})
    delete r.code
    return true
   })
  }finally{busy.delete(row.id)}
 }
 function reviewCall(id,input){
  if(!input||typeof input.note!=='string'||input.note.length>600||
   !['','Follow up','Handled','Test call'].includes(input.outcome))return false
  return change(rows=>{
   const row=rows.find(r=>r.id===id)
   if(!row||row.sending||row.stage==='Closed'||(row.revision||0)!==input.revision||busy.has(id))return false
   if(['Handled','Test call'].includes(input.outcome)&&row.waitUntil){
    delete row.waitUntil
    row.delivery='Queued reply cancelled'
   }
   row.note=input.note.trim()
   row.outcome=input.outcome
   row.revision=(row.revision||0)+1
   return true
  })
 }
 const list=()=>{
  const rows=read()
  return rows.filter(r=>r.stage!=='Closed').map(row=>{
  const {id,at,phone,stage,facts,missing,draft,code,received,channel,delivery}=row
  const iphone=row.ref===hash('iphone-'+row.fingerprint)
  return {source:iphone?'iPhone':row.automatic?'Groundwire':'Manual import',
  recording:iphone?'Vanooo_iPhone_'+new Date(at).toISOString().slice(0,19).replace(/[-:]/g,'').replace('T','_')+'_'+row.fingerprint.slice(0,20):undefined,
  sendRoute:route(row),waitUntil:row.waitUntil,summary:row.summary,approved:!!row.approved,driveId:row.driveId,reason:paused(row)?'Contact paused. Check Chats before taking action.':row.reason,note:row.note,outcome:row.outcome,revision:row.revision||0,
  label:row.label||'',labelOrigin:row.labelOrigin,automatic:!!row.automatic,smsEligible:smsEligible(rows,row),smsReserved:!!row.smsAt&&!row.smsDone,
  id,at,phone,channel,delivery,stage:stage==='Analysing'&&clock()-received>240000?'Check recording':stage,facts,missing,draft:paused(row)?'':draft,
  code:!reviewOnly&&clock()-at<day&&stage==='Check details'?code:undefined
  }
 })
 }
 const busy=new Set()
 async function ingest({audio,caller,at,permitted,sourceId,displayNumber,fromTitle},current){
  if(!current()||permitted!==true)throw Error('permission')
  const phone=caller===null&&sourceId?'':number(String(caller||''))
  if((!phone&&!(caller===null&&sourceId))||phone&&excluded(phone)||!Number.isSafeInteger(at)||at>clock()+60000||at<=clock()-7*day)throw Error('details')
  if(!Buffer.isBuffer(audio)||audio.length<250||audio.length>maxCallBytes||!types.includes(audioFormat(audio)))throw Error('audio')
  const fingerprint=hash(audio)
  const ref=sourceId?hash(sourceId):fingerprint
  if(busy.size>=2)throw Error('busy')
  const id=randomUUID()
  const result=change(rows=>{
   const prev=rows.find(r=>r.fingerprint===fingerprint||r.ref===ref)
   if(prev){
    if(prev.phone!==phone||prev.fingerprint!==fingerprint)throw Error('conflict')
    return {id:prev.id,duplicate:true}
   }
   if(rows.length>=150||rows.filter(r=>clock()-r.received<3600000).length>=20)throw Error('busy')
   const held=!!phone&&(blocked(phone)||rows.some(r=>r.phone===phone&&r.stage!=='Closed'))
   const label=!phone&&sourceId==='iphone-'+fingerprint?callerLabel(displayNumber):''
   const driveId=sourceId&&/^[-A-Za-z0-9_]{20,100}$/.test(sourceId)&&!sourceId.startsWith('iphone-')?sourceId:undefined
   rows.unshift({id,at,phone,label,driveId,labelOrigin:label?(fromTitle?'Recording title · check number':'Shortcut'):'',received:clock(),fingerprint,ref,automatic:!!sourceId,stage:held&&!reviewOnly||paused({phone})?'Check existing conversation':'Analysing'})
   return {id,held,paused:paused({phone})}
  })
  if(result.duplicate||result.paused||result.held&&!reviewOnly)return result
  busy.add(id)
  let summary
  try{
   const transcript=await speech(c.OPENAI_API_KEY,audio,audioFormat(audio))
   if(!current()||paused({phone})||!reviewOnly&&phone&&blocked(phone))throw Error()
   summary=await extract(c,transcript,at)
  }catch{summary={stage:'Check recording'}}
  finally{busy.delete(id)}
  change(rows=>{
   const row=rows.find(r=>r.id===id)
   if(!row||row.stage!=='Analysing')return
   if(!current()||paused({phone})||!reviewOnly&&phone&&blocked(phone)){row.stage='Check existing conversation';return}
   Object.assign(row,summary)
   if(!reviewOnly&&summary.draft&&phone)row.code=randomBytes(6).toString('hex').toUpperCase()
  })
  if(!reviewOnly&&sourceId&&phone&&summary.channel==='WhatsApp'&&summary.draft&&current()&&allow(phone,at))await invite(id,current)
  return result
 }
 async function invite(id,current){
  let verified
  try{verified=await template(c)}catch{}
  const target=change(rows=>{
   const r=rows.find(x=>x.id===id)
   if(!r?.phone||['Handled','Test call'].includes(r.outcome)||r.delivery||!r.code||r.channel!=='WhatsApp'||r.stage!=='Check details'||!current()||
    excluded(r.phone)||blocked(r.phone)||!allow(r.phone,r.at)||clock()-r.at>3600000||
    rows.some(x=>x.phone===r.phone&&x.id!==id&&clock()-x.at<day))return
   if(!verified){r.delivery='Waiting for approved WhatsApp template · nothing sent';return}
   r.delivery='Checking WhatsApp delivery · do not resend'
   return {to:r.phone}
  })
  if(!target)return
  let mid
  try{
   const res=await transport('https://graph.facebook.com/v27.0/__PRIVATE_PHONE_ID__/messages',verified.token,
    {messaging_product:'whatsapp',to:target.to,type:'template',template:{name:templateName,language:{code:verified.language}}})
   mid=res.messages?.[0]?.id
   if(mid)own(mid)
  }catch{}
  change(rows=>{
   const r=rows.find(x=>x.id===id)
   if(!r||r.stage!=='Check details')return
   if(mid){r.mid=hash(mid);r.delivery='Invitation accepted by WhatsApp · awaiting delivery'}
   else r.delivery='Delivery unknown · check WhatsApp before further contact'
  })
 }
 function receipt(to,mid,status){
  if(typeof mid!=='string'||!mid||!['failed','delivered','read'].includes(status))return
  if(!read().some(r=>recipient(r)===to&&r.mid===hash(mid)))return
  change(rows=>{
   const r=rows.find(x=>recipient(x)===to&&x.mid===hash(mid))
   if(r?.messageType){
    if(r.stage==='Closed'||r.sending||r.messageType==='invitation'&&!r.waitUntil||r.receipt==='read'||r.receipt==='failed'||r.receipt==='delivered'&&status!=='read')return
    r.receipt=status
    r.delivery='WhatsApp '+r.messageType+' '+status
    if(status==='failed'){if(r.messageType==='reply')delete r.waitUntil;r.stage='Check details';r.outcome='Follow up'}
    return
   }
   if(!r||r.stage!=='Check details'||r.receipt==='read'||r.receipt==='delivered'&&status!=='read')return
   r.receipt=status
   r.delivery=status==='failed'?'Invitation failed · check recipient and SMS permission':'Invitation '+status+' on WhatsApp'
  })
 }
 function close(id){
  return change(rows=>{
   const row=rows.find(r=>r.id===id)
   if(!row||row.sending)return false
   delete row.waitUntil
   row.stage='Closed'
   delete row.summary;delete row.facts;delete row.draft;delete row.missing
   return true
  })
 }
 // Called inside the normal WhatsApp inbound transaction. Require both a
 // recent automatic call or an exact invitation code, always from its original number.
 function match(phone,body,stamp){
  if(reviewOnly)return
  const token=/^MOVE ([A-F0-9]{12})$/i.exec(body)?.[1]?.toUpperCase()
  const keyword=callOpener(body)
  if((!keyword&&!token)||excluded(phone)||blocked(phone))return
  const rows=read(),matches=rows.filter(r=>r.phone===phone&&r.stage!=='Closed')
  if(matches.length!==1)return
  const r=matches[0]
  if(keyword&&(!r.automatic||r.smsAt||!r.code||(!r.mid&&stamp-r.at>3600000)||clock()-stamp>1800000))return
  if(['Handled','Test call'].includes(r.outcome)||!r.draft||(!keyword&&r.code!==token)||r.stage!=='Check details'||stamp<r.at||clock()-r.at>=day)return
  delete r.code
  r.stage='Continued on WhatsApp'
  delete r.delivery
  store.save({rows})
  return {day:r.day,facts:r.facts,draft:r.draft}
 }
 return {ingest,list,approveSend,greeting,remember,approveDraft,pendingAudio,reanalyse,label,linkDrive,reviewCall,close,match,receipt,reserveSms,finishSms}
}

export async function callBytes(req){
 const chunks=[]
 let length=0
 if(Number(req.headers['content-length'])>maxCallBytes)throw Error('audio')
 for await(const chunk of req){
  length+=chunk.length
  if(length>maxCallBytes)throw Error('audio')
  chunks.push(chunk)
 }
 return Buffer.concat(chunks)
}

// A trusted company-line recorder can push a completed inbound recording.
// The separate credential is disabled until a source has been provisioned.
export function callReceiver(c,desk,config,tx,clock=Date.now){
 const equal=(a,b)=>!!a&&!!b&&timingSafeEqual(Buffer.from(hash(a),'hex'),Buffer.from(hash(b),'hex'))
 const status=()=>{
  const {since,last,completed,unmatched,key}=config.load()
  return {ready:!!key,since,last,completed,unmatched}
 }
 function setup(folder,account,from){
  if(typeof folder!=='string'||typeof account!=='string'||!/^[a-zA-Z0-9_-]{16,80}$/.test(folder)||!/^[a-zA-Z0-9-]{1,40}$/.test(account)||!c.OPENAI_API_KEY)throw Error('setup')
  const token=randomBytes(32).toString('hex')
  const template=readFileSync(new URL('./recordings.gs',import.meta.url),'utf8')
  tx(()=>{
   const configData=config.load()
   if(configData.key)throw Error('connected')
   const since=Number.isSafeInteger(from)&&from<=clock()&&from>=clock()-86400000?from:clock()
   config.save({pair:hash(token),expires:clock()+1800000,since})
  })
  return template.replace('PAIR_CODE_HERE',token).replace('FOLDER_ID_HERE',folder).replace('SOURCE_HERE',account)
 }
 const disconnect=()=>tx(()=>config.save({}))
 async function receive(req,send,path){
  const headers=req.headers
  if(req.method!=='POST'||headers.origin||!/^Bearer [a-f0-9]{64}$/.test(headers.authorization||''))return send(403,{})
  const incoming=hash(headers.authorization.slice(7))
  if(path==='/control/incoming-recording/pair')return tx(()=>{
   const {pair,expires,since}=config.load()
   if(!equal(pair,incoming)||!(expires>clock()))return send(403,{})
   const token=randomBytes(32).toString('hex')
   config.save({key:hash(token),since})
   return send(200,{token,since})
  })
  const authorized=()=>equal(config.load().key,incoming)
  if(!authorized())return send(403,{})
  if(path==='/control/incoming-recording/pending-briefs')return send(200,{files:desk.pendingAudio()})
  if(path==='/control/incoming-recording/brief'){
   try{
    const ok=await desk.reanalyse(headers['x-drive-file'],await callBytes(req),authorized)
    return send(ok?200:409,{ok})
   }catch{return send(503,{})}
  }
  if(path==='/control/incoming-recording/link'){
   const linked=desk.linkDrive(headers['x-drive-file'],headers['x-file-hash'])
   return send(linked?200:404,{linked})
  }
  if(path==='/control/incoming-recording/ping')return tx(()=>{
   const state=config.load()
   if(!equal(state.key,incoming))return send(403,{})
   state.last=clock()
   const count=Number(headers['x-call-unmatched'])
   if(Number.isSafeInteger(count)&&count>=0&&count<10000){state.unmatched=count;state.completed=state.last}
   config.save(state)
   return send(200,{ok:true})
  })
  if(path!=='/control/incoming-recording'||headers['x-call-line']!=='__PRIVATE_BUSINESS_NUMBER__'||headers['x-call-direction']!=='inbound'||
    headers['x-call-processing']!=='permitted'||!/^[-A-Za-z0-9._:]{1,128}$/.test(headers['x-call-id']||''))return send(400,{})
  const at=Number(headers['x-call-at'])
  if(!Number.isSafeInteger(at)||at<config.load().since||at>clock()+60000||clock()-at>86400000)return send(400,{})
  try{
   const result=await desk.ingest({audio:await callBytes(req),caller:headers['x-caller']==='withheld'?null:headers['x-caller'],sourceId:headers['x-call-id'],at,permitted:true},authorized)
   return send(result.duplicate?200:201,{received:true})
  }catch(e){return send(e.message==='busy'?429:400,{})}
 }
 return {setup,status,disconnect,receive}
}
