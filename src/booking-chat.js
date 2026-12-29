import {capacities,spaceFor} from './load-plan.js'
import {period,updateDue} from './timing.js'
import {createHash} from 'node:crypto'
import {dayAt} from './dates.js'
import {build} from './booking.js'
import {amounts} from './requests.js'
import {deposit} from './deposit.js'
import {post} from './meta.js'
import {journey} from './engine.js'
import {bookingIntent} from './intent.js'


const digest=s=>createHash('sha256').update(JSON.stringify(s)).digest('hex')
const postcode=s=>String(s).toUpperCase().match(/\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/)?.[0]||''
const key=s=>postcode(s).replace(/\s/g,'')
const clean=s=>String(s||'').trim().replace(/\s+/g,' ')
const fullName=s=>/^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’-]+(?: [A-Za-zÀ-ÿ'’-]+)+$/.test(s)&&s.length<=80&&!/unknown|not provided|customer name|not available/i.test(s)
function address(s,original){
 const pc=postcode(s)
 if((s.match(/\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/gi)||[]).length!==1||!pc||key(s)!==key(original)||s.length>200||/[<>@{}\[\]]|https?:|\d{7}/i.test(s))return ''
 const line=clean(s.toUpperCase().startsWith(pc)?s.slice(pc.length):s.replace(new RegExp(pc,'i'),'')).replace(/^[ ,]+|[ ,]+$/g,'')
 if(!/[a-z]/i.test(line)||!(/\d/.test(line)||line.split(' ').length>=3))return ''
 return line+', '+pc
}
const labels={name:'full billing name',from:'full collection address',to:'full delivery address'}
function missing(d){return Object.keys(labels).filter(k=>!d[k])}
function prompt(d){
 const fields=missing(d)
 const prefix=d.tier+' · '+d.day+' · £'+d.total+' total · £'+d.deposit+' deposit · £'+d.balance+' remaining'+(d.window?' · '+(period(d.window)||'TBC')+' collection · same-day delivery':'')
 if(!fields.length)return prefix+'\nBill to: '+d.name+'\nFrom: '+d.from+'\nTo: '+d.to+'\n'+d.inventory+'\nPlease reply YES to confirm these details and receive your deposit invoice, or CORRECT to update them. Your date is not yet reserved.'
 return prefix+'\nPlease send '+fields.map(k=>labels[k]+(k==='name'?'':' including '+postcode(d[k+'Quote']))).join(', ')+' in this order, one per line. We’ll check the details with you before sending the invoice.'
}
export function details(d,body){
 if(/^correct[.!]?$/i.test(body.trim()))return {...d,name:'',from:'',to:''}
 const next={...d}
 const lines=body.split(/[\n;]+/).map(clean).filter(Boolean)
 for(const raw of lines){
  const line=raw.replace(/^(?:collection(?: address)?|pickup|delivery(?: address)?|from|to)\s*[:\-]?\s+/i,'')
  if(!postcode(line)){
   // Remove the entire introduction before checking the name, including
   // "is" so it can never become part of the invoice.
   const name=line.replace(/^(?:(?:hi|hello|yes)[,!]? )?(?:my )?(?:full )?(?:billing )?name(?: is|['’]s)?(?: *[:\-] *| +)/i,'').replace(/[.!]+$/,'').trim()
   if(!next.name&&fullName(name)&&!/^(?:no|not|wrong|change|it is|i am|please|do|my|i|we|can|is|the|i’m|that|sorry|wait|hi|hey|name|full name|billing name|full billing name)\b/i.test(name)&&!/(?:please|proceed|book|yes|thank|help|confirm|cancel|change|what|can you|hello|paid|affordable|standard)\b/i.test(name))next.name=name
   continue
  }
  if(!next.from&&address(line,d.fromQuote))next.from=address(line,d.fromQuote)
  else if(!next.to&&address(line,d.toQuote))next.to=address(line,d.toQuote)
 }
 return next
}

export function proposal(q,tier,p,move,cal,jobs,now=Date.now(),owner='__PRIVATE_OWNER_NUMBER__'){
 const today=dayAt(now/1000)
 if(!q.day||q.day<today||!['Standard','Affordable'].includes(tier))throw Error('Choose a dated quote and service.')
 if(!cal?.fresh||cal.start>q.day||cal.end<=q.day)throw Error('Refresh calendar availability before approving.')
 const trip=journey(move,p.inputs||{},p.t,p.m)
 const space=Math.max(spaceFor(p),Number(q.volume))
 if(p.visual?.manual)throw Error('Check the photographed load and specialist items in Moves.')
 if(!Number.isFinite(space)||space<=0||!trip.drive||space>capacities.Luton||p.inputs?.extraStops||p.inputs?.needsReview||!postcode(q.from)||!postcode(q.to))throw Error('Review this route in Moves.')
 const uk=new Date(now).toLocaleTimeString('en-GB',{timeZone:'Europe/London',hour:'2-digit',minute:'2-digit'})
 const data={...amounts(q[tier.toLowerCase()]),tier,phone:owner,day:q.day,fromQuote:q.from,toQuote:q.to,
  name:fullName(clean(move.customerName))?clean(move.customerName):'',from:address(q.from,q.from),to:address(q.to,q.to),
  volume:String(space),inventory:clean(q.inventory),pickup:'15',out:String(Math.max(1,Math.ceil(trip.toPickup))),
  home:String(Math.max(1,Math.ceil(trip.toBase))),drive:String(Math.ceil(p.t)),extra:'0',back:'',method:'Unspecified',
  crew:/\b(?:one|1) (?:mover|man|person)\b/i.test(q.crew)?'1':'2',
  stairs:String((p.inputs?.fromLift?0:p.inputs?.fromFloor||0)+(p.inputs?.toLift?0:p.inputs?.toFloor||0)),
  invoice:'VT-'+digest([q.id,q.rev,tier]).slice(0,12).toUpperCase()}
 for(let n=420;n<1080;n+=15){
  const start=String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')
  if(today===q.day&&start<=uk)continue
  for(const [van,driver] of [['Transit','__PRIVATE_LABEL_1__'],['Luton','__PRIVATE_LABEL_0__']]){
   if(space>capacities[van])continue
   const plan={...data,start,van,driver}
   try{
    // Only for availability. The invoice and booking require verified addresses.
    const {j}=build({...plan,name:'Availability',from:postcode(q.from),to:postcode(q.to)},today,cal,jobs,true)
    const preferred=/^(morning|afternoon)$/i.test(q.window?.trim())?q.window.trim().toLowerCase():''
    if(preferred&&period(j.window)!==preferred)continue
    if(j.end<='18:00')return {...plan,end:j.end,window:j.window}
   }catch{}
  }
 }
 throw Error('No complete daytime slot. Check Moves for other arrangements.')
}

const today=()=>dayAt(Date.now()/1000)
const identity=r=>({requestId:r.id,requestRev:r.rev})
const result=(status,data)=>({status,...data})
function ok(response){
 if(!response||response.status>=400)throw Error(response?.message||'Check Reviews.')
 return response
}
export function bookingChat(db,c,confirm,signing){
 const desk=c.inbox.bookings,owner=desk.owner
 const enabled=()=>c.inbox.enabled()&&!!(c.quoteToken?.()||c.WA_PILOT_TOKEN)
 async function message(body){
  if(!enabled())throw Error('Private WhatsApp unavailable.')
  if(c.customerChannel)return c.customerChannel.message(body)
  const data=await post('https://graph.facebook.com/v27.0/__PRIVATE_PHONE_ID__/messages',c.quoteToken?.()||c.WA_PILOT_TOKEN,
   {messaging_product:'whatsapp',recipient_type:'individual',to:owner,type:'text',text:{body}})
  const mid=data.messages?.[0]?.id
  if(!mid)throw Error('Check WhatsApp.')
  c.inbox.own?.(mid)
  return mid
 }
 function preview(x){
  const r=desk.list().find(a=>a.id===x.requestId&&a.rev===x.requestRev)
  const q=r?.choices.find(a=>a.id===x.quoteId&&a.rev===x.quoteRev)
  if(!q||r.quick||r.plan||r.conflict||r.reported||r.tier&&r.tier!==x.tier||!enabled())throw Error('Refresh Reviews and check the private chat, service and AI status.')
  const row=desk.snapshot(q.id,q.rev)
  const p=JSON.parse(row.refs)
  if(p.whatsappSender!==owner)throw Error('Check the original WhatsApp sender.')
  if(c.customerChannel&&(!q.delivered||!r.tier||r.tier!==x.tier))throw Error('Wait for the customer’s choice and both deliveries.')
  const jobs=db.prepare('SELECT details FROM trips WHERE day=?').all(q.day).map(a=>JSON.parse(a.details))
  const plan=proposal(q,x.tier,p,JSON.parse(row.move),c.sync.view(),jobs,Date.now(),owner)
  const proof=digest([identity(r),plan])
  return {plan,proof,summary:[q.inventory,plan.volume+" m³ planned · "+capacities[plan.van]+" m³ per trip",q.access,q.extras,q.window,plan.driver+' · '+plan.van+' · '+plan.crew+' movers · '+plan.start+'–'+plan.end,'Internal collection window · '+plan.window,
   (c.customerChannel?'Customer WhatsApp +'+owner:'Private WhatsApp ending '+owner.slice(-4)),prompt(plan),'Balance £'+plan.balance].filter(Boolean).join('\n')}
 }
 async function issue(r,current){
  const saved=desk.check(identity(r))
  const p=saved.plan
  const jobs=db.prepare('SELECT details FROM trips WHERE day=?').all(p.day).map(a=>JSON.parse(a.details))
  build(p,today(),c.sync.view(),jobs,true)
  if(!desk.snapshot(saved.quoteId,saved.quoteRev))throw Error('Check the latest price before sending.')
  const x={...identity(r),due:today()}
  const a=ok(await deposit({...x,action:'depositPreview'},c,desk,current,result))
  return ok(await deposit({...x,action:'depositSend',proof:a.proof,approve:true},c,desk,current,result))
 }
 function invoiceReview(r,u){
  const d=r.quick
  if(!d?.confirmed||missing(d).length||r.conflict||r.reported||r.dispatch||d.phone!==owner||!enabled())throw Error('Check the confirmed details, WhatsApp access and payment status.')
  const plan=r.plan||d
  if(!desk.snapshot(r.quoteId,r.quoteRev))throw Error('Check the latest quotation before sending.')
  const v={...plan,...identity(r),quoteId:r.quoteId,quoteRev:r.quoteRev,checked:true}
  const a=ok(confirm({...v,action:'requestPreview'},u,today(),result))
  if(a.j.window!==d.window||a.j.end!==d.end)throw Error('The schedule changed. Recheck the approved collection window in Moves.')
  const proof=digest([identity(r),a.signature,today()])
  const summary=[plan.invoice+' · '+plan.day,plan.name,plan.from+' → '+plan.to,
   plan.tier+' £'+plan.total+' · Deposit £'+plan.deposit,
   plan.driver+' · '+plan.van+' · '+plan.crew+' movers · '+plan.start+'–'+a.j.end,
   c.customerChannel?'Customer WhatsApp +'+owner:'Private WhatsApp ending '+owner.slice(-4)].join('\n')
  return {v,signature:a.signature,proof,summary}
 }
 async function finishInvoice(r,u,review,current){
  if(!current()||!enabled())throw Error('Refresh Reviews and check WhatsApp access.')
  if(!r.plan){
   const b=ok(confirm({...review.v,signature:review.signature,action:'requestApprove'},u,today(),result))
   r={id:r.id,rev:b.rev}
  }
  return issue(r,()=>enabled()&&current())
 }
 async function incoming(body,allowed,ref){
  const r=desk.list().find(r=>r.quick&&!r.conflict)
  if(!r||!allowed())return
  const x=identity(r),d=r.quick,intent=bookingIntent(body,true)
  if(intent?.paid||/^(?:paid|sent the deposit)[.!]?$/i.test(body.trim())){
   desk.update(x,row=>{row.reported=true;row.refs.push(ref)})
   return 'Thank you. The team will check the payment record and confirm the booking once verified.'
  }
  if(/\b(?:cancel|reschedule|stop|refund|postpone|change the date)\b/i.test(body)||intent?.tier&&intent.tier!==d.tier){
   desk.update(x,row=>{row.conflict=true;row.text=body.slice(0,300)})
   return 'I’ve paused this request for the team to review.'
  }
  if(r.plan||r.reported)return
  if(!missing(d).length&&!/^yes[.!]?$/i.test(body.trim())&&!/^correct[.!]?$/i.test(body.trim()))return 'To change any details, reply CORRECT first.\n'+prompt(d)
  if(!/^yes[.!]?$/i.test(body.trim())||missing(d).length){
   const next=details(d,body)
   desk.update(x,row=>{row.quick={...next,confirmed:false}})
   return prompt(next)
  }
  try{
   const saved=desk.update(x,row=>{row.quick.confirmed=true})
   const u={name:d.by}
   await finishInvoice(saved,u,invoiceReview(saved,u),()=>allowed()&&u)
   return true
  }catch{
   return 'The team needs to check the invoice status. Please wait for confirmation before paying.'
  }
 }
 async function verify(x,u,day,current){
  const r=desk.check(x),p=r.plan
  if(!r.quick||!p||r.conflict||x.paymentVerified!==true||x.invoice!==p.invoice||x.amount!==p.deposit||r.dispatch!=='Invoice accepted by WhatsApp')throw Error('Check the invoice and full deposit first.')
  const v={...p,...identity(r),paid:p.deposit,depositDate:day,sign:'',items:'https://pristine-blueviolet-manatee-98.hostingersite.com/control/moves#inventory-'+r.id,paymentVerified:true}
  const a=ok(confirm({...v,action:'preview22'},u,day,result))
  if(!current()||a.j.window!==r.quick.window)throw Error('Review the collection window.')
  const {id}=ok(confirm({...v,signature:a.signature,verified:true,action:'confirm22'},u,day,result))
  let status=x.manualNotice?'Send confirmation manually':'Check WhatsApp',calendar='Check DocuSeal and Google in Moves'
  try{
   if(current()&&!x.manualNotice){
    const mid=await message(a.j.message)
    status='Confirmation accepted by WhatsApp'
    db.prepare("UPDATE trips SET details=json_set(details,'$.confirmation',?,'$.confirmationMid',?) WHERE id=?").run(status,mid,id)
   }
  }catch{}
  if(x.manualNotice)try{db.prepare("UPDATE trips SET details=json_set(details,'$.confirmation',?) WHERE id=?").run(status,id)}catch{}
  try{
   const preview=ok(await signing({id,action:'sealPreview'},u,result,current))
   ok(await signing({id,action:'sealApprove',approve:true,hash:preview.hash},u,result,current))
   if(!current())throw Error()
   const w=ok(c.writer.action({id,action:'writerPreview'},u,result))
   ok(c.writer.action({id,action:'writerApprove',approve:true,hash:w.hash},u,result))
   calendar='Google Calendar and sheet queued'
  }catch{}
  return {message:'Confirmed in Team · '+status+' · '+calendar}
 }
 async function action(x,u,day,send,current){
  try{
   if(!u?.name||!current())throw Error('Sign in again.')
   if(x.action==='quickVerify')return send(200,await verify(x,u,day,current))
   if(x.action==='quickInvoiceReview'||x.action==='quickInvoice'){
    const r=desk.check(x)
    const review=invoiceReview(r,u)
    if(x.action==='quickInvoiceReview')return send(200,{proof:review.proof,summary:review.summary})
    if(x.approve!==true||x.proof!==review.proof)throw Error('Review the current invoice before sending.')
    const sent=await finishInvoice(r,u,review,current)
    return send(200,{message:sent.message})
   }
   const {plan,proof,summary}=preview(x)
   if(x.action==='quickPreview')return send(200,{proof,summary})
   if(x.action!=='quickApprove'||x.approve!==true||x.proof!==proof)throw Error('Availability changed. Check again.')
   const saved=desk.update(x,(row,rows)=>{
    if(rows.some(a=>a.quick&&a.stage!=='Closed'&&!db.prepare("SELECT id FROM trips WHERE json_extract(details,'$.requestId')=?").get(a.id)))throw Error('Finish the current WhatsApp request first.')
    row.quick={...plan,by:u.name,delivery:'Check WhatsApp'}
    row.tier=plan.tier;row.quoteId=x.quoteId;row.quoteRev=x.quoteRev
   })
   try{
    const mid=await message(prompt(plan))
    desk.update(identity(saved),row=>{row.quick.mid=mid;row.quick.delivery='accepted'})
    return send(200,{message:'WhatsApp accepted the request. Waiting for the customer’s reply.'})
   }catch{return send(409,{message:'Check the private chat. Delivery could not be confirmed.'})}
  }catch(e){return send(409,{message:e.code?'Refresh Reviews.':e.message})}
 }
 function notices(){
  return db.prepare("SELECT id,details,json_extract(notices,'$.windowSend.status') sent FROM trips WHERE day>=? AND json_extract(details,'$.requestId') IS NOT NULL ORDER BY day").all(today()).map(({id,details,sent})=>{
   const j=JSON.parse(details)
   const tomorrow=dayAt(Date.now()/1000,1)
   const hint=sent?'Collection update · '+sent:j.day===today()?'Today · verify driver ETA and 30-minute notices':j.day===tomorrow?(updateDue(j)?'Tomorrow · review and approve the three-hour window in Moves':'Tomorrow · review the three-hour window in Moves from noon'):''
   return [j.day,j.invoice,'Confirmed in Team',hint,j.window,j.confirmation||'Check WhatsApp',c.writer?.status(id)?.state||'Check DocuSeal and Google in Moves'].filter(Boolean).join(' · ')
  })
 }
 return {action,incoming,notices}
}
