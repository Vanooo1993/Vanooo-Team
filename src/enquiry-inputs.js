import {createHmac,timingSafeEqual} from 'node:crypto'
import {number} from './commands.js'

const account='__PRIVATE_ACCOUNT_ID__',line='__PRIVATE_PHONE_ID__',business='__PRIVATE_BUSINESS_NUMBER__'
export const channels={
 email:'Email',whatsapp:'WhatsApp',sms:'SMS',messenger:'Facebook Messenger',
 instagram:'Instagram',nextdoor:'Nextdoor',phone:'Phone Calls',whatsapp_calls:'WhatsApp Calls'
}
export const phoneChannels=new Set(['whatsapp','sms','phone','whatsapp_calls'])
const direct=new Set(['email','sms','phone','nextdoor'])
const string=x=>typeof x==='string'?x.trim():''
const identifier=x=>!!string(x)&&x.length<=512&&!/[\p{Cc}\p{Cf}]/u.test(x)
const digits=x=>/^\d{1,32}$/.test(string(x))
const list=x=>Array.isArray(x)?x:[]
const seconds=x=>Math.round(Number(x)*1000)
const metaPhone=x=>/^\+?[1-9]\d{7,14}$/.test(string(x))?x.trim().replace(/^\+/,''):''
const sourceKey=channel=>'CHAT_'+channel.toUpperCase()
const relayKey=(c,channel)=>c[sourceKey(channel)+'_SECRET']
const metaId=(c,channel)=>c[sourceKey(channel)+'_ID']
export const socialChannel=object=>object==='page'?'messenger':object==='instagram'?'instagram':''
const messages=entry=>[...list(entry?.messaging),...list(entry?.standby)]

// Only classify a signed delivery. No sender, account or message data is
// returned here, including when another Page uses the same Meta app.
export function socialReceipt(event,c,events,now=Date.now()){
 const channel=socialChannel(event.object)
 if(!channel||!configured(c,channel))return
 const matched=list(event.entry).filter(e=>e?.id===metaId(c,channel))
 if(!matched.length)return 'account'
 if(events.some(e=>e.direction==='in'&&Number.isSafeInteger(e.at)&&e.at>now-7*86400000&&e.at<=now+60000))return 'incoming'
 if(!events.some(e=>e.direction==='out')&&matched.some(e=>messages(e).some(m=>m?.message||m?.postback)))return 'format'
 return 'other'
}

export function configured(c,channel){
 if(direct.has(channel))return string(relayKey(c,channel)).length>=32
 if(channel==='messenger'||channel==='instagram')return digits(metaId(c,channel))&&!!c.APP_SECRET
 return !!c.APP_SECRET
}

function waBody(m){
 const part=m[m.type]
 if(m.type==='text')return string(part?.body)||'[Text]'
 const label=['audio','image','video','document','location','contacts','sticker','reaction','interactive','button','order'].includes(m.type)?m.type:'message'
 const caption=string(part?.caption)||string(part?.button_reply?.title)||string(part?.list_reply?.title)||string(part?.text)||string(part?.emoji)
 return ['['+label+']',caption].filter(Boolean).join(' ')
}

export function waMessage(customer,id,at,body,direction,name='',source='WhatsApp Business'){
 return {channel:'whatsapp',customer,account:line,id,at,body,direction,name,source}
}

function* whatsapp({field,value:v}){
 if(v?.metadata?.phone_number_id!==line||v.group_id)return
 const name=n=>list(v.contacts).find(x=>x?.wa_id===n)?.profile?.name
 if(field==='calls'){
  for(const m of list(v.calls)){
   if(!m||m.group_id||!identifier(m.id))continue
   const out=m.direction==='BUSINESS_INITIATED'||[business,line].includes(m.from)
   if(out&&![business,line].includes(m.from)||!out&&m.to&&![business,line].includes(m.to))continue
   const customer=metaPhone(out?m.to:m.from)
   if(!customer)continue
   const at=seconds(m.timestamp||m.end_time||m.start_time)
   const status=string(m.status)||string(m.event)
   if(!status)continue
   yield {channel:'whatsapp_calls',account:line,id:m.id,customer,at,name:name(customer),
    direction:out?'out':'in',source:'WhatsApp Business',status,duration:m.duration}
  }
  return
 }
 if(!['messages','message_echoes','smb_message_echoes'].includes(field))return
 for(const m of [...list(v.messages),...list(v.message_echoes),...list(v.smb_message_echoes)]){
  if(!m||!identifier(m.id)||m.group_id||m.type==='system')continue
  const out=field!=='messages'||[business,line].includes(m.from)||m.from_me===true
  if(out&&m.from&&![business,line].includes(m.from)||!out&&m.to&&m.to!==business)continue
  const customer=metaPhone(out?m.to:m.from)
  if(customer)yield waMessage(customer,m.id,seconds(m.timestamp),waBody(m),out?'out':'in',name(customer))
 }
}

// Called only after verification of Meta's signature over the original bytes.
// Never pass social messages to the WhatsApp pilot or infer a phone from text.
export function* metaEvents(event,c){
 for(const entry of list(event?.entry)){
  if(event.object==='whatsapp_business_account'){
   if(entry?.id===account)for(const change of list(entry.changes))if(change)yield* whatsapp(change)
   continue
  }
  const channel=socialChannel(event.object)
  if(!channel||!configured(c,channel)||entry?.id!==metaId(c,channel))continue
  for(const m of messages(entry)){
   const msg=m?.message||m?.postback
   if(!msg||!identifier(msg.mid))continue
   const out=m.sender?.id===entry.id
   if(!out&&(m.recipient?.id!==entry.id||msg.is_echo))continue
   const customer=out?m.recipient?.id:m.sender?.id
   if(!digits(customer)||customer===entry.id)continue
   const attachments=list(msg.attachments).map(a=>['audio','video','image','file','share','story_mention'].includes(a?.type)?'['+a.type+']':'[Attachment]')
   const profile=out?m.recipient:m.sender
   const name=string(profile?.name)||(string(profile?.username)?'@'+string(profile.username).replace(/^@/,''):'')
   const stamp=Number(m.timestamp??entry.time)
   yield {channel,account:entry.id,id:msg.mid,customer,name,at:stamp<1e11?seconds(stamp):stamp,direction:out?'out':'in',
    source:channel==='messenger'?'Facebook Page':'Instagram Direct',
    body:msg.is_deleted?'[Message removed]':[string(msg.text||msg.title),...attachments].filter(Boolean).join(' ')||'[Message]'}
  }
 }
}

function relayEvent(channel,c,x){
 if(!identifier(x?.id)||!['in','out'].includes(x.direction)||!Number.isSafeInteger(x.at))return
 if(x.thread!==undefined&&!identifier(x.thread))return
 let customer=string(x.customer)
 if(channel==='email'){
  if(!/^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(customer))return
  customer=customer.toLowerCase()
 }
 if(phoneChannels.has(channel)){
  customer=channel==='phone'&&x.customer===null?'':number(customer)
  if(!customer&&x.customer!==null)return
 }
 if(!identifier(customer)&&!(channel==='phone'&&x.customer===null))return
 if(channel==='phone'?!string(x.status):!string(x.text)&&!string(x.subject))return
 const source=string(c[sourceKey(channel)+'_SOURCE'])||({email:'Gmail',sms:'Google Messages',phone:'Android call log',nextdoor:'Gmail notification'})[channel]
 return {channel,source,account:channel,customer,id:x.id,at:x.at,direction:x.direction,name:string(x.name),
  thread:x.thread,subject:string(x.subject),body:string(x.text),status:channel==='phone'?x.status:undefined,duration:x.duration}
}

// One signed feed per channel. Neither the channel nor its source label can
// be overridden by a sender. Retried deliveries keep their provider IDs.
export async function receiveEnquiry(req,path,c,inbox,now=Date.now(),config=()=>c){
 const channel=path.slice('/enquiries/'.length)
 if(!direct.has(channel))return 404
 if(req.method!=='POST')return 405
 if(!inbox||!configured(config(),channel))return 503
 const stamp=req.headers['x-team-time'],mac=req.headers['x-team-signature']
 if(!/^\d{13}$/.test(stamp)||Math.abs(now-Number(stamp))>300000||!/^[0-9a-f]{64}$/.test(mac))return 403
 const chunks=[]
 let size=0
 for await(const chunk of req){
  if((size+=chunk.length)>262144)return 413
  chunks.push(chunk)
 }
 const bytes=Buffer.concat(chunks)
 // Disconnection while a request is streaming must take effect immediately.
 c=config()
 if(!configured(c,channel))return 503
 const expected=createHmac('sha256',relayKey(c,channel)).update(stamp+'\n'+path+'\n').update(bytes).digest()
 if(!timingSafeEqual(expected,Buffer.from(mac,'hex')))return 403
 let input
 try{input=JSON.parse(bytes)}catch{return 400}
 const event=relayEvent(channel,c,input)
 if(!event||event.at<=now-7*86400000||event.at>now+60000)return 400
 try{inbox.capture([event]);return 204}catch{return 503}
}
