import {staffDelivery} from './test-delivery.js'
import {replyLanguage,localiseReply,needsLocalisation} from './reply-language.js'
import {thanks} from './compose.js'
import {openings} from './availability.js'
import {inspectLoad,voiceNote} from './reception.js'
import {describeLoad,mediaQuestion} from './visual-load.js'
import {context,compose,handoff} from './compose.js'
import {draft} from './draft.js'
import {memory} from './memory.js'
import {analyse} from './ai.js'
import {post,safeError,failure} from './meta.js'
import {createHash} from 'node:crypto'
import {writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
const phone='__PRIVATE_PHONE_ID__', owner='__PRIVATE_OWNER_NUMBER__'
export function pilot(c,ai=analyse,send=post,dir=tmpdir(),gate){
 const queues=new Map()
 let sentTo='',state='waiting',sentId='',recent=[],answer='none'
 let selfSeen=false,sharedSeen=false,confirmations=Promise.resolve(),receipt='waiting',ackID='',ackFor=''
 const clock=c.clock||Date.now
 const diagnostics=staffDelivery(clock)
 // Recover the last missed handoff, without sending a reply or booking anything.
 if(gate?.inbox?.bookings&&c.APP_SECRET)try{gate.inbox.bookings.recover(memory(dir,c).load())}catch{}
 if(gate?.inbox?.recoverAnswers&&c.APP_SECRET)try{gate.inbox.recoverAnswers(memory(dir,c).load())}catch{}
 const limited=()=>{
  const cutoff=clock()-3600000
  recent=recent.filter(t=>t>cutoff)
  return recent.length>=35
 }
 async function testSend(dispatch,retry=false){
  const token=c.replyToken?.()||c.WA_PILOT_TOKEN
  try{return await dispatch(token)}catch(err){
   if(retry&&/^http-429-code-/.test(safeError(err))){
    await new Promise(resolve=>setTimeout(resolve,4000))
    return dispatch(c.replyToken?.()||token)
   }
   if(!/^http-40[01]-code-190-/.test(safeError(err))||!c.refreshReply)throw err
   const next=await c.refreshReply()
   if(!next||next===token)throw err
   return dispatch(next)
  }
 }
 const confirm=(to,reply)=>{
  confirmations=confirmations.then(async()=>{
   if(!gate.role(to))return
   receipt='sending'
   ackID=''
   const controlSend=token=>send('https://graph.facebook.com/v27.0/'+phone+'/messages',token,{messaging_product:'whatsapp',recipient_type:'individual',to,type:'text',text:{body:'[Vanooo control] '+reply}})
   const r=await (to===owner||gate.isTester?.(to)?testSend(controlSend):controlSend(c.WA_PILOT_TOKEN))
   if(!r?.messages?.[0]?.id)throw Error('unconfirmed')
   ackID=r.messages[0].id;ackFor=to;gate.own(ackID);receipt='accepted'
  }).catch(e=>{receipt='failed-'+safeError(e)})
 }
 const enabled=!!(c.APP_SECRET&&c.WA_PILOT_TOKEN&&c.OPENAI_API_KEY)

 function receive(e){
 if(!c.APP_SECRET||e.object!=='whatsapp_business_account')return
 for(const entry of e.entry||[]){
 if(entry.id!=='__PRIVATE_ACCOUNT_ID__')continue
 for(const {field,value:v} of entry.changes||[]){
 if(v?.metadata?.phone_number_id!==phone)continue
 gate?.echo(field,v,(self,result)=>{
   if(self)selfSeen=true
   else {sharedSeen=true;if(c.WA_PILOT_TOKEN)confirm(owner,result)}
  })
 if(field!=='messages')continue
 for(const s of v.statuses||[])if(s){
  diagnostics.receipt(s)
  if(['delivered','read','failed'].includes(s.status))try{gate?.inbox?.calls?.receipt(s.recipient_id,s.id,s.status)}catch{}
 }
 for(const s of v.statuses||[])gate?.inbox?.confirmationReceipt?.(s.recipient_id,s.id,s.status)
 for(const s of v.statuses||[])if(ackID&&s.id===ackID&&s.recipient_id===ackFor){
  if(s.status==='failed')receipt='failed'
  else if(['delivered','read'].includes(s.status))receipt='delivered'
 }
 for(const s of v.statuses||[])if(s.recipient_id===owner){gate?.inbox?.receipt(s.id,s.status,s.errors?.[0]?.code);gate?.inbox?.bookings?.receipt?.(s.id,s.status,s.errors?.[0]?.code)}
 for(const s of v.statuses||[])if(sentId&&s.id===sentId&&s.recipient_id===sentTo&&['sent','delivered','read','failed'].includes(s.status)){
  if(s.status==='failed')state='failed-'+failure(0,s.errors?.[0])
  else if(['accepted','sent','delivered','read'].indexOf(s.status)>['accepted','sent','delivered','read'].indexOf(state)&&!state.startsWith('failed'))state=s.status
 }
 for(const s of v.statuses||[])if(s.recipient_id!==owner)gate?.inbox?.customers?.receipt(s.recipient_id,s.id,s.status,s.errors?.[0]?.code)
 for(const m of v.messages||[]){
 if(m.from!==owner&&!gate?.role(m.from)&&!gate?.isTester?.(m.from)){
  if(!v.group_id&&!m.group_id&&(!m.to||m.to==='__PRIVATE_BUSINESS_NUMBER__')&&!m.from_me&&m.from!==phone&&m.from!=='__PRIVATE_BUSINESS_NUMBER__')gate?.inbox?.customers?.receive(m)
  continue
 }
 const staffTest=m.from!==owner&&gate?.role(m.from)==='staff'&&gate?.isTester?.(m.from)
 if(staffTest&&typeof m.id==='string'&&m.id&&!m.group_id&&!v.group_id&&m.type!=='text'&&['image','audio','video','document','sticker'].includes(m.type)){
  const stamp=Number(m.timestamp)
  if(Number.isFinite(stamp)&&Math.abs(stamp-Date.now()/1000)<180)diagnostics.start(m.from,createHash('sha256').update(m.id).digest('hex'),stamp)?.('unsupported')
 }
 const image=m.from===owner&&c.productionStorage&&['audio','video','image'].includes(m.type)&&m[m.type]?.id
 if((m.from!==owner&&!gate?.role(m.from)&&!gate?.isTester?.(m.from))||(!image&&(m.type!=='text'||typeof m.text?.body!=='string'))||!m.id||m.group_id||v.group_id||m.from===phone)continue
 const age=Date.now()/1000-Number(m.timestamp)
 if(!Number.isFinite(age)||age>180||age< -30)continue
 let body=image?'Unconfirmed '+m.type+' '+String(m[m.type].caption||'').slice(0,500):m.text.body.trim().slice(0,1800)
 if(!body)continue
 const reply=gate?.command(body,m)
 if(typeof reply==='string'){if(reply&&c.WA_PILOT_TOKEN)confirm(m.from,reply);continue}
 const to=m.from
 if(staffTest&&!enabled&&typeof m.id==='string')diagnostics.start(to,createHash('sha256').update(m.id).digest('hex'),Number(m.timestamp))?.('disabled')
 if(!enabled||typeof to!=='string'||(to!==owner&&!gate?.isTester?.(to)))continue
 const mem=memory(dir,c,to===owner?'':createHash('sha256').update(to).digest('hex'))
 const ref=createHash('sha256').update(m.id).digest('hex')
 let observe
 const mark=(status,mid)=>{
  if(to===owner)gate?.inbox?.mark(ref,status,mid)
  else if(staffTest){
   observe??=diagnostics.start(to,ref,Number(m.timestamp))
   observe?.(status,mid)
  }
 }
 if(limited()){state='rate-limited';mark(state);continue}
 const ticket=gate?.permit(m.timestamp,to)
 if(gate&&!ticket){state='held';answer='paused';mark('paused');continue}
 const allowed=()=>!gate||gate.valid(ticket,m.timestamp,to)
 try{writeFileSync(dir+'/vp-'+createHash('sha256').update(m.id).digest('hex'),'1',{flag:'wx',mode:0o600})}
 catch(err){if(err.code!=='EEXIST'){state='storage-error';mark('storage')};continue}
 mark('processing')
 recent.push(clock())
 queues.set(to,(queues.get(to)||Promise.resolve()).then(async()=>{
 if(!allowed()){state='held';answer='cancelled';mark('cancelled');return}
 sentId=''
 answer='command'
 if(Date.now()/1000-Number(m.timestamp)>200){state='stale';mark('stale');return}
 let text,updated
 const direct=to===owner&&!image&&allowed()&&(gate?.inbox?.recordAnswers?.({body,ref,at:Number(m.timestamp)*1000,replyTo:m.context?.id})||await gate?.inbox?.bookingChat?.incoming(body,allowed,ref))
 if(direct===true){state='accepted';mark('accepted');return}
 if(direct)text=direct
 else if(/^reset$/i.test(body)){
   mem.clear()
   text='Your private test history has been cleared. Send a new move enquiry when ready.'
 }else{
 let saved
 try{saved=mem.load()}catch{saved={}}
 if(to===owner&&/^DRAFT(?: +(?:FIXED|HOURLY)\b.*)?$/i.test(body))text=draft(saved.record,body)
 else{
 state='analysing'
 try{
 if(saved.visual&&(Date.now()-saved.visual.at>2*3600000||/\b(?:new|different|separate|another) (?:move|job|enquiry|quote|quotation)\b/i.test(body)))delete saved.visual
 if(image&&m.type!=='audio'){
  const voice=saved.history?.at(-1)?.body
  const notes=[voice?.startsWith('Unconfirmed audio ')?voice:'',body].join('\n')
  const plan=await (c.inspectLoad||inspectLoad)([{type:m.type,id:image}],c,saved.visual,allowed,notes)
  if(plan.kind==='declined'){answer='silent';state='held';mark('silent');return}
  const ctx=context(saved,body,Number(m.timestamp))
  if(plan.kind==='inventory'){
   text=mediaQuestion(plan)
   saved.visual={...plan,at:Date.now()}
   answer='inventory'
  }else{
   text='Please send a clear view of the items or a short list with quantities for the team to check.'
   answer='review'
  }
  const language=replyLanguage(body,ctx.history,'',saved.replyLanguage)
  text=await (c.practiceTranslate||localiseReply)(c,text,language)
  updated={...saved,replyLanguage:language,history:[...ctx.history,{...ctx.incoming,sent:text}].slice(-18)}
 }else{
 if(image)body+=' '+await voiceNote(image,c)
 const ctx=context(saved,body,Number(m.timestamp))
 if(saved.visual)ctx.visibleItems=describeLoad(saved.visual)
 const booking=to===owner&&!image&&allowed()&&gate?.inbox?.bookings?.capture({body,ref,job:saved.job})
 const response=await Promise.resolve(ai(ctx,c,to===owner&&!!gate?.inbox)).catch(err=>{
  if(!booking)throw err
  return {silent:true}
 })
 if(response.silent){answer='silent';state='held';mark('silent');return}
 const language=replyLanguage(body,ctx.history,response.replyLanguage,saved.replyLanguage)
 const ar=language==='ar'
 const notice=booking&&(booking.paid?
   (ar?'سيراجع الفريق الدفعة قبل تأكيد الحجز.':'The team will check the payment before confirming your booking.'):
   booking.tier?thanks(ar):
   (ar?'طلبك قيد المراجعة. هل تريد الخيار العادي أم الاقتصادي؟':'Your request is in review. Would you like to go ahead with Standard or Affordable?'))
 const result=booking?{record:ctx.previous,text:notice,review:true}:openings(gate?.inbox?.schedule,ctx,compose(response,ctx))
 answer=result.review?'review':'model'
 text=result.text
 if(text&&(text!==response.reply?.trim()||needsLocalisation(text,language)))text=await (c.practiceTranslate||localiseReply)(c,text,language)
 updated={record:result.record,review:result.review,replyLanguage:language,history:[...ctx.history,{...ctx.incoming,sent:text}].slice(-18)}
 if(saved.visual)updated.visual=saved.visual
 if(image&&saved.job)updated.job=saved.job
 if(to===owner&&!image&&gate?.inbox&&allowed())try{updated.job=booking?saved.job:gate.inbox.pair(response,result,saved,to)}catch{answer='quote-review'}
 }
 }catch(err){
 answer='fallback'
 const language=replyLanguage(body,saved?.history,'',saved?.replyLanguage)
 text=handoff(language==='ar')
 if(/next week/i.test(body)&&/availab|free for/i.test(body)){
 try{text=openings(gate?.inbox?.schedule,context(saved,body,Number(m.timestamp)),{record:{},text}).text}catch{}
 }
 text=await (c.practiceTranslate||localiseReply)(c,text,language)
 }
 }
 }
 if(!allowed()||Date.now()/1000-Number(m.timestamp)>200){state='held';answer='cancelled';mark('cancelled');return}
 state='sending'
 const r=await testSend(token=>{
 if(!allowed()||Date.now()/1000-Number(m.timestamp)>200)return null
 const deliver=()=>send('https://graph.facebook.com/v27.0/'+phone+'/messages',token,{messaging_product:'whatsapp',recipient_type:'individual',to,type:'text',text:{body:direct?text:'[Vanooo AI test] '+text}})
 return gate?gate.dispatch(ticket,m.timestamp,deliver,to):deliver()
 },to===owner)
 if(!r){state='held';answer='cancelled';mark('cancelled');return}
 if(!r.messages?.[0]?.id)throw Error('unconfirmed')
 sentTo=to;sentId=r.messages[0].id
 gate?.own(sentId)
 state='accepted';mark('accepted',sentId)
 if(updated)try{mem.save(updated)}catch{answer='memory-error'}
 }).catch(err=>{state=(state==='sending'?'meta':'pilot')+'-'+safeError(err);mark(state)}))
 }}}
 }
 return {receive,staffDiagnostic:diagnostics.view,reserveTest:()=>{if(limited())return false;recent.push(clock());return true},ready:enabled,status:()=>state,details:()=>({answer,commands:receipt,selfSeen,sharedSeen,limit:limited()?'reached':'ok'}),drain:()=>Promise.all([...queues.values(),confirmations])}
}

