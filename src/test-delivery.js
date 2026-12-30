// One transient observation per authorised staff number. No message content,
// raw message IDs or recipient numbers leave this module.
import {createHash} from 'node:crypto'
const hash=s=>createHash('sha256').update(s).digest('hex')
const states={
 processing:'Test received · preparing reply',
 unsupported:'Test received · send a text message for a staff test',
 disabled:'Test received · check the app connections',
 stale:'Expired test · send a new message',
 paused:'Test received while replies were paused',
 cancelled:'Reply cancelled after a chat change',
 silent:'Test received · AI chose no reply',
 'rate-limited':'Shared hourly test limit reached',
 accepted:'Accepted by WhatsApp · delivery not confirmed',
 sent:'Sent by WhatsApp · delivery not confirmed',
 delivered:'Delivered by WhatsApp',
 read:'Read on WhatsApp',
 failed:'WhatsApp delivery failed',
 error:'Unable to confirm a test reply',
 storage:'Could not save this test safely'
}
const receiptOrder=['accepted','sent','delivered','read']
const numeric=n=>Number.isSafeInteger(n)&&n>0&&n<10000000?n:0
export function staffDelivery(clock=Date.now){
 const latest=new Map()
 function start(number,ref,stamp){
  const k=hash(number),prev=latest.get(k)
  if(prev?.ref===ref||prev?.stamp>stamp)return
  const entry={ref,stamp,state:'processing',at:clock()}
  latest.set(k,entry)
  return (state,mid)=>{
   if(latest.get(k)!==entry)return
   entry.state=Object.hasOwn(states,state)?state:'error'
   entry.code=numeric(Number(state.match(/-code-(\d+)-/)?.[1]))
   if(entry.code)entry.state='failed'
   if(state==='accepted'&&typeof mid==='string'&&mid)entry.mid=hash(mid)
   entry.at=clock()
  }
 }
 function receipt({recipient_id:to,id,status,errors}){
  if(typeof to!=='string'||typeof id!=='string'||!id)return
  const e=latest.get(hash(to))
  if(!e||e.mid!==hash(id)||e.state==='failed')return
  if(status==='failed'){
   if(['read','delivered'].includes(e.state))return
   e.code=numeric(errors?.[0]?.code)
  }else if(receiptOrder.indexOf(status)<=receiptOrder.indexOf(e.state))return
  e.state=status
  e.at=clock()
 }
 function view(number){
  const e=latest.get(hash(number))
  const restricted=number.startsWith('963')
  const hint=restricted?'WhatsApp Business Platform does not support +963 delivery. Sign in to Team without WhatsApp and use AI Test there.':''
  if(!e||clock()-e.at>=86400000)return {hint,stage:'No test seen since restart or in the past day'}
  const stage=e.state==='processing'&&clock()-e.at>210000?'Test interrupted · check Activity':states[e.state]
  const code=e.code?' · Meta '+e.code+(e.code===130497?' · country restriction':''):''
  return {at:e.at,stage:stage+code,hint}
 }
 return {start,receipt,view}
}
