import {handledReason} from './review-attention.js'
import {recordAnswers} from './move-answers.js'
import {planningText} from './load-plan.js'
import {thanks} from './compose.js'
import {replyLanguage,localiseReply,needsLocalisation} from './reply-language.js'
import {period,bookingAnswer} from './timing.js'
import {randomUUID} from 'node:crypto'
import {amounts,requests} from './requests.js'
import {bookingChat} from './booking-chat.js'
import {bookingIntent} from './intent.js'
import {inspectLoad,voiceNote} from './reception.js'
import {describeLoad,mediaQuestion,visualSummary} from './visual-load.js'
import {analyse} from './ai.js'
import {readGuide} from './knowledge.js'
import {context,compose} from './compose.js'
import {quotationServices} from './quotation.js'
import {post,safeError} from './meta.js'
import {formFacts} from './facts.js'
import {dayAt} from './dates.js'
import {triage,safeReply,explicitChoice,callOpener} from './customer-intent.js'
import {hash,prepareQuote,customerFile,adjusted,envelopes,delivered,forBooking,kinds} from './customer-quote.js'

const hour=3600000,week=168*hour
const bridge='https://graph.facebook.com/v27.0/__PRIVATE_PHONE_ID__/messages'
const valid=phone=>typeof phone==='string'&&/^[1-9]\d{7,14}$/.test(phone)
const countryFailure='WhatsApp delivery failed · Meta 130497 country restriction'
const countryError=err=>/^http-\d{1,3}-code-130497-sub-\d{1,7}$/.test(safeError(err))
const attention=['Urgent','Team requested','Opted out','Sensitive request']
const yes=/^(?:yes|yes please|yes correct|yes thats right|that is correct|correct|confirmed|i confirm|نعم|تمام)[. !]*$/i
const privateFields=/account number|sort code|security code|password|verification code|(?:\d[ -]?){13,}/i
const matches=(row,x)=>!!row&&row.id===x.id&&row.rev===x.rev
const advance=(obj,status)=>{
 if(!obj||!['sent','delivered','read','failed'].includes(status)||obj.status==='read'||obj.status==='delivered'&&status!=='read'||obj.status==='failed'&&status==='sent')return false
 obj.status=status
 return true
}
// Customer data is kept in its own encrypted store, separate from AI Test.
// Only verified webhook senders create threads. No action accepts a phone
// number, a destination, document bytes or WhatsApp message text from the UI.
export function customers({db,c,store,tx,scope,permit,excluded,claim,change,own,sync,writer,confirm,signing,access,recordOutbound,
 vision=inspectLoad,transcribe=voiceNote,ai=analyse,guideReader=readGuide,transport=post,media=quotationServices(c),clock=Date.now,translate=localiseReply}){
 const one=(s,...a)=>db.prepare(s).get(...a)
 const mode=()=>one("SELECT enabled,changed FROM shared_cfg WHERE k='customer-inbound'")||{enabled:0,changed:0}
 const read=()=> (store.load().rows||[]).filter(r=>r.at>=clock()-week)
 const find=id=>read().find(r=>r.id===id)
 const write=rows=>store.save({rows})
 function patch(id,fn){
  const rows=read(),r=rows.find(r=>r.id===id)
  if(!r)throw Error('Refresh the customer inbox.')
  fn(r)
  r.rev++
  write(rows)
  return r
 }
 const update=(id,fn)=>tx(()=>patch(id,fn))
 const checked=(id,x,fn)=>update(id,r=>{
  if(!matches(r,x))throw Error('This conversation changed. Refresh Reviews.')
  fn(r)
 })
 const allowed=(row,stamp=row?.last)=>{
  if(!row||row.hold||row.closed||row.optOut||!valid(row.phone)||excluded(row.phone)||scope(row.phone)!==row.key||stamp!==row.last||clock()-stamp>=23.8*hour||stamp>clock()+30000)return null
  const config=mode(),ticket=permit(stamp/1000,row.phone)
  return config.enabled&&config.changed<=stamp&&ticket?config.changed+'/'+ticket:null
 }
 const jobs=r=>db.prepare("SELECT details FROM trips WHERE ltrim(json_extract(details,'$.phone'),'+')=? AND day>=? ORDER BY day LIMIT 2").all(r.phone,dayAt(clock()/1000))
 const booked=r=>jobs(r).length>0
 function reminder(r){
  const q=r.quote
  if(!q?.sent||!delivered(q)||r.hold||r.closed||r.optOut||q.reply!==r.latest||r.bookings?.length||q.dismissed||q.move.dateISO<=dayAt(clock()/1000))return 0
  const cfg=mode()
  // Never revive overdue reminders after a takeover or global pause.
  if(!cfg.enabled||cfg.changed>q.sent||!permit(q.sent/1000,r.phone))return 0
  const elapsed=clock()-q.sent
  if(elapsed>=72*hour)return q.lastReminder===72?0:72
  if(elapsed>=24*hour&&!q.lastReminder)return 24
  return 0
 }
 function channel(r,guard=()=>true){
  const {id,phone,last}=r,ticket=allowed(r)
  const current=()=>{
   if(!ticket||!guard())return false
   const fresh=find(id)
   return fresh?.latest===r.latest&&ticket===allowed(fresh,last)
  }
  const token=()=>c.quoteToken?.()||c.replyToken?.()||c.WA_PILOT_TOKEN
  async function dispatch(type,payload){
   const response=await tx(()=>{
    if(!current()||!token())throw Error('Check the customer pause or reply window.')
    return transport(bridge,token(),{messaging_product:'whatsapp',recipient_type:'individual',to:phone,type,[type]:payload})
   })
   const mid=response?.messages?.[0]?.id
   if(!mid)throw Error('Check WhatsApp.')
   own(mid)
   recordOutbound?.(phone,mid,type==='text'?payload.body:'[Document]')
   return mid
  }
  const message=body=>dispatch('text',{body})
  const document=(file,kind,caption)=>dispatch('document',{id:file,filename:'Vanooo-'+kind+'.pdf',caption})
  const records={load:()=>({rows:find(id)?.bookings||[]}),save:data=>patch(id,a=>{a.bookings=data.rows})}
  const desk=requests({db,store:records,owner:phone,tx,source:()=>forBooking(find(id)),now:clock})
  const inbox={own,enabled:current,bookings:desk}
  const config={...c,sync,writer,inbox,customerChannel:{recipient:phone,message,document}}
  const chat=bookingChat(db,config,(x,u,day,send)=>confirm(x,u,day,send,desk),signing)
  return {desk,chat,current,message,document}
 }
 function hold(row,label){
  return update(row.id,r=>{
   r.flag=label
   if(r.quote&&!r.bookings?.some(b=>b.plan||b.reported)&&/change|latest|flexible|service choice/i.test(label))r.quote.blocked=true
   r.hold=true
   if(label==='Opted out'||label==='Urgent'||label==='Team requested'){
    change(r.key,true,label)
   }
  })
 }
 function receipt(phone,mid,status,code){
  if(!valid(phone)||!mid||excluded(phone))return
  const row=read().find(r=>r.phone===phone)
  if(!row)return
  if(row.bookings?.some(x=>x.quick?.mid===mid||x.invoiceMid===mid))channel(row).desk.receipt(mid,status,code===130497?code:undefined)
  tx(()=>{
   const rows=read(),r=rows.find(r=>r.id===row.id)
   if(!r)return
   const doc=Object.values(r.quote?.docs||{}).find(x=>x.mid===mid)
   const target=doc||r.history.find(m=>m.mid===mid)
   if(!advance(target,status))return
   if(status==='failed'){
    r.hold=true
    // Only an actual provider rejection (never the customer's prefix)
    // establishes a country restriction. Do not expose raw error text.
    if(code===130497)r.flag=countryFailure
    else if(!r.flag?.startsWith(countryFailure))r.flag='WhatsApp delivery failed'
   }
   r.rev++
   write(rows)
  })
 }
 async function reply(row,text,ch,native=false,languageOverride=''){
  if(!ch.current())return
  const current=find(row.id)||row
  const latest=current.history.at(-1)?.body||''
  const language=languageOverride||replyLanguage(latest,current.history.slice(0,-1),'',current.replyLanguage)
  // Actual model replies are already in the customer's language. Translate
  // automatic English templates, or a model reply that missed obvious Arabic.
  if(native!=='approved'&&(!native||needsLocalisation(text,language))){
   try{text=await translate(c,text,language)}
   catch{if(ch.current())hold(row,'Reply language needs team review');return}
  }
  if(native===true&&!safeReply(text)){if(ch.current())hold(row,'Reply language needs team review');return}
  if(!ch.current())return
  const mid=await ch.message(text)
  update(row.id,r=>{
   const m=r.history.find(h=>h.ref===row.latest)
   if(m)Object.assign(m,{sent:text,mid,status:'accepted'})
  })
 }
 async function intake(row,ch,body){
  if(row.proposed&&row.history.at(-2)?.sent&&yes.test(body.toLowerCase().replace(/[’']/g,'').trim())){
   if(row.proposed.move.dateISO<dayAt(clock()/1000)){hold(row,'Check the date');return}
   const fresh=update(row.id,r=>{r.quote=r.proposed;delete r.proposed;r.flag=''})
   return reply(fresh,thanks(replyLanguage(body,row.history.slice(0,-1),'',row.replyLanguage)==='ar'),ch)
  }
  const ctx=context({record:row.record,replyLanguage:row.replyLanguage,history:row.history.filter(h=>h.at>(row.restartAt||0)&&!h.pending&&h.ref!==row.latest).map(({body,sent})=>({body,sent}))},body,row.last/1000)
  if(row.phoneEnquiry)ctx.phoneEnquiry={day:row.phoneEnquiry.day,facts:row.phoneEnquiry.facts}
  if(row.visual)ctx.visibleItems=describeLoad(row.visual)
  const response=await ai(ctx,c,true,true)
  if(!ch.current()||find(row.id)?.latest!==row.latest)return
  if(response.silent){update(row.id,r=>{r.flag='Check enquiry'});return}
  const result=compose({...response,quoteReady:false},ctx)
  if(result.review||!safeReply(result.text)){
   hold(row,'Needs a team reply')
   return
  }
  let quote
  if(response.quoteReady&&!row.history.some(m=>m.pending&&m.media)){
   try{
    quote=prepareQuote(result.record,response.metrics,randomUUID(),clock(),row.phone)
    const pcs=s=>s.toUpperCase().match(/\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/g)?.map(k=>k.replace(/\s/g,''))||[]
    const mentioned=pcs([...row.history.filter(m=>m.at>(row.restartAt||0)).map(m=>m.body),...Object.values(row.phoneEnquiry?.facts||{})].join(' '))
    if([quote.move.pickup,quote.move.dropoff].some(v=>pcs(v).length!==1||!mentioned.includes(pcs(v)[0])))throw Error('Check the original postcodes.')
    if(row.visual){
     if(row.visual.manual){hold(row,'Review the photographed load before quoting');return}
     quote.p.visual=visualSummary(row.visual)
    }
    if(c.market)quote.comparison=c.market(quote.p,quote.move)
    for(const kind of kinds)customerFile(quote,kind)
   }catch{hold(row,'Check route, access or quotation');return}
  }
  const fresh=update(row.id,r=>{
   r.record=result.record
   r.replyLanguage=replyLanguage(body,ctx.history,response.replyLanguage,row.replyLanguage)
   r.flag=''
   if(quote)r.proposed=quote
   else delete r.proposed
  })
  const f=quote&&formFacts(quote.move),m=quote?.move
  const text=quote?['Please check these details before we prepare your quotation.',m.dateISO+(/^(morning|afternoon)$/i.test(m.window)?' · '+m.window+' preferred':''),'From '+m.pickup+' · '+f.fromAccess,'To '+m.dropoff+' · '+f.toAccess,f.inventory,f.crew,f.extras,f.access,'Reply YES if everything is correct, or send any changes.'].filter(Boolean).join('\n'):safeReply(result.text)
  await reply(fresh,text,ch,!quote,fresh.replyLanguage)
 }
 async function process(row,body){
  const ch=channel(row,()=>find(row.id)?.latest===row.latest&&clock()-row.last<195000)
  if(!ch.current())return
  if(row.ackPending){
   try{
    const text=/late|where|arriv|waiting/i.test(body)&&row.flag==='Urgent'?'I’m sorry you’re waiting. I don’t have a confirmed arrival time yet. The team will need to check with your driver.':'I understand. A member of our team needs to review this with you.'
    await reply(row,text,ch)
   }finally{
    update(row.id,a=>{
     if(a.ackPending){
      a.hold=true
      a.ackPending=false
      change(a.key,true,a.flag)
     }
    })
   }
   return
  }
  // A photo is evidence for planning only. Use one set of observations per
  // enquiry and never treat a photo, video, caption or audio as acceptance.
  let spoken=''
  const attachments=row.history.filter(m=>m.pending&&m.media)
  const visuals=attachments.filter(m=>m.media.type!=='audio')
  const audio=attachments.filter(m=>m.media.type==='audio')
  if(audio.length>3||visuals.length>6||visuals.filter(m=>m.media.type==='video').length>2){
   hold(row,'Multiple attachments · review full inventory');return
  }
  for(const item of audio){
   if(!ch.current())return
   const result=await transcribe(item.media.id,c)
   if(!ch.current())return
   if(!result||result.length>1200||privateFields.test(result)||attention.includes(triage(result,true))||bookingIntent(result,true)){
    hold(row,'Check attachment with customer');return
   }
   const note='Unconfirmed voice note. '+result
   if(row.history.filter(m=>m.pending).length===1&&/^\[audio\]\s*$/.test(body))spoken=result.trim()
   body+='\n'+note
   update(row.id,r=>{
    const saved=r.history.find(m=>m.ref===item.ref)
    if(saved){saved.body=(saved.body+' '+note).slice(0,1800);delete saved.media}
   })
  }
  const matching=jobs(row)
  if(matching.length){
   const j=matching.length===1?JSON.parse(matching[0].details):null
   const exact=j?.requestId&&row.bookings.some(b=>b.plan&&b.id===j.requestId&&b.plan.invoice===j.invoice&&b.plan.day===j.day&&b.plan.phone===row.phone)
   const asks=/^(?:hi[, ]+)?(?:what (?:time|day|date) (?:are you (?:coming|arriving)|is (?:my |the )?(?:collection|pickup|move|booking))|when (?:are you (?:coming|arriving)|is (?:my |the )?(?:collection|pickup|move|booking))|what(?:’s|s| is) (?:my |the )?(?:arrival|collection) window)(?: please)?[?!. ]*$/i
   if(exact&&asks.test(spoken||body.trim())&&period(j.window)&&/^\d\d:\d\d–\d\d:\d\d$/.test(j.window)&&
    j.day>dayAt(clock()/1000)&&!one("SELECT 1 FROM work WHERE json_extract(data,'$.invoice')=? AND json_extract(data,'$.done')=1",j.invoice)){
    return reply(row,bookingAnswer(j,clock()),ch)
   }
   if(exact&&!visuals.length&&ch.current()){
    const answer=recordAnswers(db,{phone:row.phone,body:spoken||body,ref:row.latest,at:row.last,replyTo:row.history.at(-1)?.replyTo})
    if(answer===true)return
    if(answer)return reply(row,answer,ch)
   }
   hold(row,'Existing booking');return
  }
  if(row.phoneEnquiry?.first===row.latest&&!attachments.length){
   return reply(row,row.phoneEnquiry.draft,ch,'approved')
  }
  if(attachments.length&&(row.quote||row.proposed||row.bookings?.length)){
   if(spoken&&delivered(row.quote)&&!row.quote.blocked&&!row.bookings?.length&&/^(?:what(?:’s|'s| is) (?:the )?difference between (?:the )?standard and affordable(?: options)?)[?.! ]*$/i.test(spoken)){
    const a=await ai(context({record:row.record},spoken,row.last/1000),c,false,true)
    if(a.packageComparison&&safeReply(a.reply)&&ch.current())return reply(row,safeReply(a.reply),ch,true)
   }
   hold(row,'Check latest attachment against agreed details');return
  }
  if(row.visual&&!row.quote&&!row.proposed&&!row.bookings?.length&&
    (/\b(?:new|different|separate|another|second) (?:move|job|enquiry|quote|quotation|removal)\b/i.test(body)||
     (visuals.length&&row.visual.at&&clock()-row.visual.at>24*hour))){
   hold(row,'Check whether these items belong to a separate move');return
  }
  if(visuals.length){
   if(bookingIntent(body,true)||/\b(?:payment|invoice|deposit|paid|bank|receipt|damage|claim)\b/i.test(body)){
    hold(row,'Check attachment with customer');return
   }
   let plan
   const priorVoice=row.history.filter(m=>!m.pending&&clock()-m.at<15*60000&&m.body?.includes('Unconfirmed voice note.')).slice(-2).map(m=>m.body)
   try{plan=await vision(visuals.map(m=>m.media),c,row.visual,ch.current,[...priorVoice,body].join('\n'))}
   catch{
    if(!ch.current())return
    if(!row.record&&!row.visual&&!row.history.some(m=>m.sent)&&!/\b(?:move|quote|furniture|removal|sofa|boxes)\b/i.test(body)){
     hold(row,'Unreadable attachment · check WhatsApp');return
    }
    const what=visuals.some(m=>m.media.type==='video')?'video':'photo'
    const text='I couldn’t check the '+what+'. Could you send a short list of the items or a clearer '+(what==='video'?'clip under two minutes':'photo')+'?'
    update(row.id,r=>{r.flag='Waiting for clearer media'})
    return reply(row,text,ch)
   }
   if(!ch.current())return
   if(plan.kind==='declined'){hold(row,'Opted out');return}
   if(plan.kind==='unrelated'){hold(row,'Non-customer');return}
   if(plan.kind==='sensitive'||plan.kind==='conflict'){hold(row,'Check visual details with customer');return}
   if(plan.kind!=='inventory'||!plan.items?.length){
    if(!row.record&&!row.visual&&!row.history.some(m=>m.sent)){hold(row,'Check unclear attachment');return}
    return reply(row,'Could you send another view of the items or a short list with quantities?',ch)
   }
   const text=mediaQuestion(plan)
   if(!safeReply(text)){hold(row,'Check the visible inventory');return}
   const current=update(row.id,r=>{
    r.visual={...plan,at:clock()}
    r.flag=''
    for(const saved of r.history)if(visuals.some(v=>v.ref===saved.ref))delete saved.media
   })
   if(plan.manual){hold(current,'Review large, specialist or unlisted items');return}
   return reply(current,text,ch)
  }
  const active=ch.desk.list()[0]
  const paid=bookingIntent(body,true)?.paid||/^(paid|payment sent|deposit sent)[!. ]*$/i.test(body)
  if(active?.plan&&!paid&&/\b(?:how much|balance|remaining|what.*owe|deposit amount|total price)\b/i.test(body)&&!/\b(?:refund|dispute|change|extra|additional|new|wrong|cheaper|discount)\b/i.test(body)){
   const p=amounts(active.plan.total)
   return reply(row,'Your '+active.plan.tier+' total is £'+p.total+'. The deposit is £'+p.deposit+', leaving £'+p.balance+' after the full deposit is verified. This is not a payment receipt.',ch)
  }
  if(active?.quick){
   const answer=await ch.chat.incoming(body,ch.current,row.latest)
   if(answer===true)return
   if(answer)return reply(row,answer,ch)
   if(active.plan&&paid)return
   if(active.plan){hold(row,'Review invoiced move');return}
  }
  if(paid){hold(row,'Check payment record');return}
  if(row.quote){
   if(row.quote.blocked){hold(row,'Check changed quote');return}
   if(delivered(row.quote)&&/\b(?:price is too high|too expensive|cheaper|over (?:my |our )?budget|lower price|too much|discount)\b/i.test(body)){
    const guide=await guideReader(c)
    if(!guide.includes('15 days')||!guide.includes('flexible move')){hold(row,'Check price enquiry');return}
    update(row.id,r=>{r.flag='Price question · review flexibility';r.flexible=true})
    return reply(row,'Would you like us to check a lower price for a flexible move? We choose a day within an agreed window of up to 15 days. The team would need to confirm the new price and date.',ch)
   }
   if(row.flexible){hold(row,'Review flexible date and price before booking');return}
   const tier=explicitChoice(body)
   if(delivered(row.quote)&&(tier||bookingIntent(body,true))){
    if(row.flexible||/\b(?:change|add|also|except|different|instead|another|flexible|maybe|tentative|but|extra|more items)\b/i.test(body)){
     hold(row,'Check changes before booking');return
    }
    const chosen=tier||''
    ch.desk.capture({body:chosen?'Please book '+chosen:'Please book it',ref:row.latest,job:row.quote.id})
    const request=ch.desk.list()[0]
    if(!request||request.conflict){hold(row,'Check service choice');return}
    return reply(row,request.tier?thanks(false):'Would you like to go ahead with Standard or Affordable?',ch)
   }
   if(/\b(?:how much|price|cost|total|deposit|balance)\b/i.test(body)&&delivered(row.quote)&&!/\b(?:change|extra|discount|add|different|more|cheaper)\b/i.test(body)){
    const p=row.quote.p
    const prices=kinds.map(k=>{
     const a=amounts(p[k.toLowerCase()].total)
     return k+' £'+a.total+(/deposit|balance/i.test(body)?' (£'+a.deposit+' deposit, £'+a.balance+' remaining)':'')
    }).join(' · ')
    return reply(row,'Your quotation for '+row.quote.move.dateISO+' is '+prices+'. Please wait for the team to check availability before making any payment.',ch)
   }
   if(/standard|affordable|protection|covered|difference/i.test(body)&&!/\b(?:add|change|instead|different|swap|new)\b/i.test(body)){
    const a=await ai(context({record:row.record},body,row.last/1000),c,false,true)
    if(a.packageComparison&&safeReply(a.reply))return reply(row,safeReply(a.reply),ch,true)
   }
   hold(row,'Check latest message before proceeding')
   return
  }
  await intake(row,ch,body)
 }
 const running=new Set()
 async function drain(id){
  if(running.has(id))return
  running.add(id)
  try{
   while(true){
    const row=find(id)
    if(!row?.pending||!allowed(row))return
    const batch=row.history.filter(m=>m.pending)
    const body=batch.map(m=>m.body).join('\n')
    if(!body)return
    if(!tx(()=>{
     if(!claim('customer-batch:'+row.latest))return false
     patch(id,r=>{r.pending=false;r.working=row.latest;for(const m of r.history)m.pending=false})
     return true
    }))return
    try{await process(row,body)}
    catch(err){if(find(id)?.latest===row.latest)hold(row,countryError(err)?countryFailure:'Delivery or AI check needed')}
    finally{
     if(find(id)?.working===row.latest)update(id,r=>{
      delete r.working
      // Another message may have arrived while we downloaded the first view.
      // Rejoin any unprocessed attachments to that batch, never to a paused chat.
      for(const m of r.history)if(m.media&&batch.some(a=>a.ref===m.ref)){
       if(r.pending&&!r.hold&&!r.ackPending&&r.latest!==row.latest)m.pending=true
       else delete m.media
      }
     })
    }
   }
  }finally{running.delete(id)}
 }
 const timers=new Map()
 function receive(m){
  const phone=m.from,stamp=Number(m.timestamp)*1000
  if(!valid(phone)||excluded(phone)||typeof m.id!=='string'||!m.id||m.id.length>512||!Number.isFinite(stamp)||clock()-stamp>180000||stamp>clock()+30000||m.group_id||!mode().enabled||stamp<mode().changed)return
  const raw=m.type==='text'&&typeof m.text?.body==='string'?m.text.body.trim():''
  const kind=raw?'text':m.type
  if(!raw&&!['audio','image','video','document','location','contacts','interactive','button'].includes(kind))return
  let approved
  const ref=hash(m.id),key=scope(phone)
  const id=tx(()=>{
   if(!claim('customer-in:'+ref))return
   const rows=read()
   let row=rows.find(r=>r.key===key)
   approved=c.callDesk?.greeting?.(phone,raw,stamp,!!permit(stamp/1000,phone)&&(row?row.last<=stamp&&!row.ackPending&&!row.pending&&!row.working&&!row.hold&&!row.closed&&!row.optOut:rows.length<500))
   const keyword=callOpener(raw)&&!row&&rows.length<500&&!booked({phone})&&permit(stamp/1000,phone)&&c.callActive?.(phone,stamp)
   const invitation=/^MOVE [A-F0-9]{12}$/i.test(raw)
   const enquiry=(keyword||invitation)&&!row&&rows.length<500&&permit(stamp/1000,phone)&&c.callDesk?.match(phone,raw,stamp)
   if(invitation&&!enquiry)return
   const caption=String(m[kind]?.caption||'').trim()
   const attachment=!raw&&['audio','image','video'].includes(kind)&&!row?.hold&&
    /^\d{1,32}$/.test(m[kind]?.id)&&caption.length<=500&&!privateFields.test(caption)&&!bookingIntent(caption,true)
   const captionTag=caption&&triage(caption,true)
   // A caption asking us to stop takes precedence even when the file is
   // unsupported. A quick "thanks" must not discard an in-flight walkthrough.
   let tag=enquiry||keyword?'Enquiry':raw?triage(raw,!!row?.phoneEnquiry||!!row?.visual||!!row?.record||!!row?.quote||row?.pending||!!row?.working):
    attention.includes(captionTag)||captionTag==='Non-customer'?captionTag:attachment?'Enquiry':'Attachment for review'
   if(tag==='Acknowledgement'&&(row?.pending||row?.working)&&row.history.some(h=>h.media))tag='Enquiry'
   if(!row&&tag==='Acknowledgement'&&!approved)return
   if(!row){
    if(rows.length>=500&&!attention.includes(tag))return
    row={phone,key,id:randomUUID(),rev:0,history:[],bookings:[],at:clock()}
    if(keyword&&!enquiry)row.waitCall=ref
    if(enquiry)row.phoneEnquiry={...enquiry,first:ref}
    rows.unshift(row)
   }
   if(row.waitCall&&row.waitCall!==ref)delete row.waitCall
   if(row.last>stamp&&!attention.includes(tag)){
    if(row.last-stamp<180000&&!['Non-customer','Acknowledgement'].includes(tag)){
     row.rev++;row.hold=true;row.flag='Out-of-order message · check WhatsApp'
     write(rows)
    }
    return
   }
   if(!row.rate||row.rate.since<clock()-hour)row.rate={since:clock(),count:0}
   row.rate.count++
   const burst=row.history.filter(m=>m.at>=clock()-60000).length
   row.rev++;row.at=clock();row.last=Math.max(row.last||0,stamp);row.latest=ref
   const body=enquiry?'Please continue my phone quotation on WhatsApp.':raw&&!privateFields.test(raw)?raw.slice(0,1800):attachment?'['+kind+'] '+caption:'['+(raw?'Private information':kind)+']'
   if(raw&&raw.length<=1800&&!privateFields.test(raw)&&/\p{Script=Arabic}/u.test(raw))row.replyLanguage='ar'
   row.history=[...row.history,{body,ref,at:stamp,replyTo:typeof m.context?.id==='string'?m.context.id.slice(0,512):undefined}].slice(-14)
   if(attachment&&tag==='Enquiry')row.history.at(-1).media={type:kind,id:m[kind].id}
   if(row.ackPending){row.ackPending=false;row.hold=true;change(key,true,'Team requested')}
   if(approved){
    delete row.waitCall
    row.pending=false
    row.flag=''
    row.phoneEnquiry={facts:approved.facts,day:dayAt(stamp/1000)}
   }else if(row.waitCall){
    row.pending=false
    row.flag='Waiting for the call recording'
   }else if(attention.includes(tag)){
    if(tag==='Team requested'&&row.quote&&/change|cancel|postpone|reschedule/i.test(raw))row.quote.blocked=true
    const canAcknowledge=['Urgent','Team requested'].includes(tag)&&!row.hold&&!row.closed&&!row.acknowledged&&!row.optOut&&allowed(row)&&
     (row.history.some(m=>m.sent)||booked(row))&&!/do not reply|no reply|dont reply|do not respond|stop|unsubscribe/i.test(raw)
    row.flag=tag
    row.closed=false
    row.assigned=''
    if(tag==='Opted out')row.optOut=true
    if(canAcknowledge){
     row.ackPending=true
     row.acknowledged=stamp
     row.pending=true
     row.history.at(-1).pending=true
    }else{
     row.hold=true
     if(tag!=='Sensitive request')change(key,true,tag)
    }
   }else if(burst>=10||row.rate.count>60){
    row.hold=true;row.flag='High message volume'
   }else if(row.hold||row.closed||!permit(stamp/1000,phone)){
    row.flag=row.flag||'Paused · check message'
    if(row.closed&&tag==='Enquiry'&&!row.optOut){row.closed=false;row.flag='New message after closure'}
   }else if(tag!=='Enquiry'||raw.length>1800||privateFields.test(raw)){
    if(tag!=='Acknowledgement')row.flag=raw.length>1800?'Long message':tag
    if(!raw||raw.length>1800||privateFields.test(raw))row.hold=true
   }else{
    row.flag=''
    row.history.at(-1).pending=true
    row.pending=true
   }
   if(!row.history.at(-1).pending){
    row.pending=false
    for(const h of row.history){h.pending=false;delete h.media}
   }
   write(rows)
   return (approved||row.pending)&&allowed(row)?row.id:null
  })
  if(approved){
   const r=id&&find(id)
   const done=mid=>c.callDesk.remember(approved.id,'reply',mid)
   if(!r||r.latest!==ref){done();return}
   return channel(r).message(approved.draft).then(mid=>{
    done(mid)
    update(id,x=>{
     const h=x.history.find(y=>y.ref===ref)
     if(h)Object.assign(h,{sent:approved.draft,mid,status:'accepted'})
    })
   },err=>{
    done()
    if(countryError(err)&&find(id)?.latest===ref)hold(r,countryFailure)
   }).catch(()=>{})
  }
  if(!id)return
  clearTimeout(timers.get(id))
  timers.set(id,setTimeout(()=>{timers.delete(id);drain(id).catch(()=>{})},1800).unref())
 }
 function canRestartVisual(r,user){
  return !!(user?.admin&&r.visual&&r.hold&&!r.closed&&!r.optOut&&!r.quote&&!r.bookings?.length&&!r.working&&!r.pending&&!booked(r))
 }
 function list(actor){
  const cfg=mode()
  const result={enabled:!!cfg.enabled,version:cfg.changed,admin:!!actor?.admin,rows:[],bookings:[]}
  if(!actor)return result
  for(const r of read().sort((a,b)=>b.at-a.at)){
   const q=r.quote
   const request=r.bookings?.length?channel(r).desk.list()[0]:null
   const stalled=(r.working||r.pending||r.ackPending)&&clock()-r.at>210000
   const active=!stalled&&!r.ackPending&&!!allowed(r)
   const gate=one('SELECT * FROM gates WHERE k=?',r.key)
   const staffPause=!!gate?.paused
   const confirmed=r.bookings?.some(b=>b.plan&&one("SELECT id FROM trips WHERE json_extract(details,'$.requestId')=?",b.id))
   const expired=clock()-r.last>=23.8*hour&&!r.hold&&!r.closed&&!r.optOut&&!!permit(r.last/1000,r.phone)&&cfg.enabled&&cfg.changed<=r.last
   if(request)result.bookings.push({...request,customerId:r.id,customerRev:r.rev,recipient:r.phone,paused:!active,expired:!!expired})
   const waiting=r.pending||r.working||r.history.at(-1)?.pending
   const state=r.closed?'Closed':r.hold?'Needs team':confirmed?'Booked':request?.plan?'Deposit':request?'Booking request':delivered(q)?'Options delivered':q?.approved?'Check delivery':q?'Price review':waiting?'Processing':r.proposed?'Confirming details':r.flag||'Enquiry'
   const summary={id:r.id,rev:r.rev,staffPause,reminder:reminder(r),key:r.key,phone:r.phone,state,at:r.last,active,hold:r.hold,closed:r.closed,flag:r.flag,history:r.history.slice(-6).map(({at,body,sent,status})=>({at,body,sent,status})),name:r.record?.customerName||'',booking:!!request,retirable:!r.bookings?.some(b=>b.plan||b.reported)}
   if(r.priorVisual&&actor.admin)summary.priorVisual=r.priorVisual.visual
   if(r.visual){
    summary.visual=visualSummary(r.visual)
    if(canRestartVisual(r,actor))summary.canRestartVisual=true
   }
   if(staffPause&&!r.hold){summary.hold=true;summary.flag='Chat paused · check WhatsApp'}
   if(stalled){
    summary.flag='Interrupted message · check WhatsApp'
    summary.hold=true
    summary.state='Needs team'
   }
   if(r.hold||r.ackPending){
    summary.assigned=r.assigned||''
    summary.optOut=!!r.optOut
    const entries=jobs(r)
    if(entries.length===1){
     const j=JSON.parse(entries[0].details)
     summary.match=[j.day,j.window||j.arrival,j.driver,j.van].filter(Boolean).join(' · ')
    }else if(entries.length>1)summary.match='Multiple bookings · check Moves'
   }
   if(q){
    const f=formFacts(q.move)
    summary.quote={vehicle:planningText(q.p),blocked:!!q.blocked,date:q.move.dateISO,route:q.move.pickup+' → '+q.move.dropoff,inventory:f.inventory,access:f.fromAccess+' → '+f.toAccess,crew:f.crew,extras:f.extras,approved:!!q.approved,
     receipts:kinds.map(k=>q.docs?.[k]?.status||'Not sent')}
    if(actor.admin)Object.assign(summary.quote,{warnings:q.p.warnings,prices:[q.p.standard.total,q.p.affordable.total],comparison:q.comparison,miles:q.p.journey.totalMiles,volume:q.p.volume})
   }
   const handled=handledReason(r,gate,delivered(q))
   if(handled&&!summary.reminder)summary.handled=handled
   result.rows.push(summary)
  }
  return result
 }
 async function action(x,key,send){
  const fail=message=>send(409,{message})
  const current=()=>access(key),user=current()
  if(!user)return send(403,{})
  try{
   if(x.action==='mode'){
    if(!user.admin||typeof x.on!=='boolean'||x.confirm!==true)return send(403,{})
    tx(()=>{
     if(x.version!==mode().changed)throw Error('Refresh Chats.')
     db.prepare("INSERT OR REPLACE INTO shared_cfg VALUES('customer-inbound',?,?)").run(+x.on,clock())
     db.prepare('INSERT INTO events(at,action) VALUES(?,?)').run(clock(),'Incoming customer AI '+(x.on?'enabled':'stopped')+' · '+user.name)
    })
    return send(200,{ok:true})
   }
   const r=find(x.id)
   if(!r||!matches(r,x)||excluded(r.phone))return fail('The customer conversation changed. Refresh Reviews.')
   if(x.action==='reminder'){
    if(!x.confirm||!x.hours||x.hours!==reminder(r))return fail('Check the latest replies before marking a reminder.')
    checked(r.id,x,row=>{
     row.quote.lastReminder=x.hours
     row.quote.reminderBy=user.name
     row.quote.reminderAt=clock()
     if(x.dismiss===true)row.quote.dismissed=true
    })
    return send(200,{ok:true})
   }
   if(x.action==='restartVisual'){
    if(!user.admin||x.confirm!==true)return send(403,{})
    checked(r.id,x,row=>{
     if(!canRestartVisual(row,user))throw Error('Check the current chat and booking first.')
     row.priorVisual={visual:visualSummary(row.visual),by:user.name,at:clock()}
     row.restartAt=Math.max(clock(),row.last)
     delete row.visual
     delete row.phoneEnquiry
     delete row.record
     delete row.proposed
     row.flexible=false
     row.flag='Separate enquiry · check the chat before releasing'
    })
    return send(200,{ok:true})
   }
   if(x.action==='restartQuote'){
    if(!user.admin||x.confirm!==true||!r.quote||r.optOut||r.bookings.some(b=>b.plan||b.reported)||booked(r))return fail('Reconcile the current booking first.')
    checked(r.id,x,row=>{
     row.archivedQuotes=[...(row.archivedQuotes||[]),{quote:row.quote,bookings:row.bookings,by:user.name,at:clock()}]
     row.bookings=[];delete row.visual;delete row.phoneEnquiry;row.restartAt=clock();delete row.quote;delete row.proposed;delete row.record
     row.flexible=false
     row.hold=true;row.flag='Prior quote retired · check the chat before releasing'
     change(row.key,true,'Quote retired')
    })
    return send(200,{ok:true})
   }
   if(x.action==='acknowledge'&&r.hold){
    checked(r.id,x,row=>{row.assigned=user.name;row.ackAt=clock()})
    return send(200,{ok:true})
   }
   if(r.ackPending&&clock()-r.at<200000)return fail('Wait for the handover to finish.')
   if(x.action==='hold'||x.action==='release'||x.action==='archive'){
    if(x.confirm!==true||x.action==='release'&&r.optOut)return fail('Check the request and consent first.')
    if(x.action==='archive'&&channel(r).desk.list().length)return fail('Reconcile the booking first.')
    checked(r.id,x,row=>{
     const on=x.action==='release'
     const gate=one('SELECT rev FROM gates WHERE k=?',row.key)
     if(!gate||!change(row.key,!on,'Customer chat · '+user.name,gate.rev))throw Error('Check the current pause.')
     row.assigned=on?'':user.name
     if(on)row.acknowledged=0
     row.hold=!on;row.closed=x.action==='archive';row.flag=on?'':row.closed?'Closed':'Team handling'
     row.pending=false;row.ackPending=false;delete row.working
     for(const m of row.history){m.pending=false;delete m.media}
    })
    return send(200,{ok:true})
   }
   if(r.pending||r.working)return fail('Wait for the latest message to finish processing.')
   if(r.quote?.blocked)return fail('Check the changed scope with the customer before proceeding.')
   const ch=channel(r,current)
   const offlineVerify=x.action==='quickVerify'&&x.manualNotice===true&&clock()-r.last>=23.8*hour&&!r.hold&&!r.closed&&!r.optOut&&
    !!permit(r.last/1000,r.phone)&&mode().enabled&&mode().changed<=r.last
   if(!ch.current()&&!offlineVerify)return fail('Chat paused or outside the reply window. Wait for a new inbound message.')
   if(['quickPreview','quickApprove','quickVerify','quickInvoiceReview','quickInvoice','requestClose'].includes(x.action)){
    const request=ch.desk.check(x)
    if(x.action==='requestClose'){
     if(request.quick||request.reported)return fail('Reconcile the booking first.')
     ch.desk.close(x,user)
     return send(200,{ok:true})
    }
    if(!delivered(r.quote)||!request.tier||!r.quote.approved)return fail('Wait for the customer to select a delivered quotation.')
    return await ch.chat.action(x,user,dayAt(clock()/1000),send,current)
   }
   const q=r.quote
   if(!user.admin||!q||q.approved||r.closed||r.bookings?.length)return send(403,{})
   if(q.move.dateISO<dayAt(clock()/1000))return fail('Confirm a new date.')
   if(x.action==='price'){
    let copy
    try{copy=adjusted(q,x.prices,x.miles)}catch(e){return fail(e.message)}
    for(const k of kinds)customerFile(copy,k)
    checked(r.id,x,row=>{row.quote=copy})
    return send(200,{ok:true})
   }
   if(!['preview','dispatch'].includes(x.action))return send(400,{})
   if(!(q.p.journey.totalMiles>0))return fail('Add full journey miles in Edit prices before reviewing both PDFs.')
   const guide=await guideReader(c)
   const {files,captions,proof}=envelopes(r,guide)
   if(!current()?.admin||!matches(find(r.id),x)||!ch.current())return fail('Review the current version.')
   if(x.action==='preview')return send(200,{captions,proof,files:files.map(f=>f.toString('base64'))})
   if(x.confirm!==true||proof!==x.proof||x.recipient!==r.phone||x.readBoth!==true)return fail('Review both customer PDFs, prices, messages and recipient.')
   const uploads=[]
   for(const [i,kind] of kinds.entries()){
    if(!ch.current()||!matches(find(r.id),x))return fail('Delivery cancelled. Check the latest chat.')
    uploads.push(await media.upload(files[i],kind))
   }
   if(!uploads.every(Boolean)||!current()?.admin||!ch.current())return fail('Check WhatsApp before sending.')
   checked(r.id,x,row=>{
    row.quote.marketCode=true
    row.quote.approved=clock()
    row.quote.by=user.name
    row.quote.docs={}
   })
   try{
    for(const [i,kind] of kinds.entries()){
     if(!current()?.admin||!ch.current()||find(r.id)?.latest!==r.latest)throw Error()
     const mid=await ch.document(uploads[i],kind,captions[i])
     update(r.id,row=>{
      row.quote.docs[kind]={mid,status:'accepted',digest:hash(files[kinds.indexOf(kind)])}
      if(i===1){row.quote.sent=clock();row.quote.reply=r.latest}
     })
    }
   }catch(err){
    hold(r,countryError(err)?countryFailure+' · check partial quotation delivery':'Check partial quotation delivery')
    return fail('Check WhatsApp. A duplicate send has been blocked.')
   }
   return send(200,{ok:true,message:'WhatsApp accepted both quotations. Check delivery in Reviews.'})
  }catch{return fail('Could not complete this action. Refresh Reviews and check the customer, prices, Notion and WhatsApp.')}
 }
 async function handle(req,key,send){
  let raw=''
  req.setEncoding('utf8')
  for await(const chunk of req){raw+=chunk;if(raw.length>4200)return send(400,{})}
  try{
   const x=JSON.parse(raw)
   if(!x||typeof x!=='object')return send(400,{})
   return await action(x,key,send)
  }catch{return send(409,{message:'Customer review unavailable.'})}
 }
 function windowTicket(j){
  const r=read().find(a=>a.phone===j.phone)
  if(!r||r.pending||r.working||r.flag==='Urgent'||!r.bookings.some(b=>b.id===j.requestId&&b.plan?.invoice===j.invoice&&b.plan.day===j.day&&b.plan.phone===r.phone))return
  const ticket=allowed(r)
  return ticket&&[ticket,r.latest,r.rev]
 }
 const waiting=r=>r.waitCall&&r.waitCall===r.latest&&r.history.length===1&&!!allowed(r)&&!booked(r)
 function logCallReply(phone,text,mid){
  const r=read().find(x=>x.phone===phone)
  if(!r)return
  update(r.id,row=>{
   if(row.waitCall===row.latest){delete row.waitCall;row.flag=''}
   row.history=[...row.history,{ref:hash(mid),body:'[Phone follow-up]',at:clock(),sent:text,mid,status:'accepted'}].slice(-14)
  })
 }
 function callRoute(phone){
  const r=read().find(x=>x.phone===phone)
  if(!r)return 'first'
  if(r.hold||r.closed||r.optOut||r.pending||r.working||attention.includes(r.flag)||r.ackPending)return
  if(allowed(r))return 'text-'+hash(r.latest+'-'+r.rev)
  if(clock()-r.last>=24*hour)return 'first'
 }
 const hasConversation=phone=>read().some(r=>r.phone===phone&&!waiting(r))||booked({phone})
 async function resumeCalls(){
  for(const item of read().filter(r=>r.waitCall)){
   const start=tx(()=>{
    const row=find(item.id)
    if(!row?.waitCall)return
    if(!waiting(row)||clock()-row.last>1800000||!c.callActive?.(row.phone,row.last)){
     patch(row.id,r=>{
      delete r.waitCall
      if(/^move$/i.test(r.history[0]?.body||'')){r.hold=true;r.flag='Check the call and WhatsApp'}
      else r.flag='No matching call · check WhatsApp'
     })
     return
    }
    const enquiry=c.callDesk.match(row.phone,row.history[0].body,row.last)
    if(!enquiry)return
    patch(row.id,r=>{
     delete r.waitCall
     r.phoneEnquiry={...enquiry,first:r.latest}
     r.flag=''
     r.pending=true
     r.history[0].pending=true
     r.history[0].body='Please continue my phone quotation on WhatsApp.'
    })
    return true
   })
   if(start)await drain(item.id)
  }
 }
 return {callRoute,logCallReply,list,mode,handle,action,receive,drain,receipt,windowTicket,hasConversation,resumeCalls,contactStopped:n=>read().some(r=>r.phone===n&&(r.optOut||r.hold||r.closed)),hasThread:n=>read().some(r=>r.phone===n)}
}

