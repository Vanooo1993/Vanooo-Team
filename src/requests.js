import {spaceFor} from './load-plan.js'
import {randomUUID,createHash} from 'node:crypto'
import {bookingIntent} from './intent.js'
import {formFacts} from './facts.js'
import {dayAt} from './dates.js'

export const bookingResolved=(db,id)=>db.prepare("SELECT id FROM trips WHERE json_extract(details,'$.requestId')=?").get(id)||
  (db.prepare("SELECT 1 FROM sqlite_master WHERE name='exports23'").get()&&db.prepare("SELECT id FROM exports23 WHERE state LIKE 'Removal %' AND json_extract(CASE WHEN json_valid(hash) THEN hash END,'$.requestId')=?").get(id))

const week=7*86400000
const active=r=>!['Closed','Confirmed'].includes(r.stage)
const hash=s=>createHash('sha256').update(s).digest('hex')
const money=p=>(p/100).toFixed(2)
export function amounts(total){
 if(!/^[1-9]\d{0,5}(?:\.\d{1,2})?$/.test(total))throw Error('Check the approved price.')
 const p=Math.round(Number(total)*100),deposit=Math.round(p/4)
 return {total:money(p),deposit:money(deposit),balance:money(p-deposit)}
}
// Use the private encrypted pilot store. Serialize read/modify/write through
// the same immediate transaction used for control actions across workers.
export function requests({db,store,tx,owner,source,now=Date.now}){
 const read=()=> (store.load().rows||[]).filter(r=>now()-r.at<week)
 const write=rows=>store.save({rows})
 const snapshot=(id,rev)=>{
  if(!source)return db.prepare('SELECT refs,move FROM testQuotes WHERE id=? AND rev=?').get(id,rev)
  const q=source()
  if(q?.id===id&&q.rev===rev&&q.delivered)return q
 }
 const options=()=>(source?[source()].filter(q=>q?.delivered):db.prepare(`SELECT q.id,q.rev,q.move,q.refs,s.approved,
 (s.state IN ('Accepted with messages','Accepted by WhatsApp') AND
 a.status IN ('delivered','read') AND b.status IN ('delivered','read')) AS delivered
 FROM testQuotes q LEFT JOIN priceSends s ON q.id=s.id AND q.rev=s.rev
 LEFT JOIN priceReceipts a ON a.mid=s.standard LEFT JOIN priceReceipts b ON b.mid=s.affordable
 WHERE q.updated>=? ORDER BY s.approved DESC`).all(now()-week)).flatMap(q=>{
  const p=JSON.parse(q.refs||'null'),m=JSON.parse(q.move)
  if(!p?.engine||p.whatsappSender!==owner&&(!q.delivered||p.whatsappSender))return []
  const facts=formFacts(m)
  return [{id:q.id,rev:q.rev,delivered:!!q.delivered,approved:q.approved,day:m.dateISO||'',window:m.window||'',from:m.pickup,to:m.dropoff,
   inventory:facts.inventory,crew:facts.crew,extras:facts.extras,access:[facts.fromAccess,facts.toAccess].join(' → '),
   volume:spaceFor(p),standard:p.standard.total,affordable:p.affordable.total}]
 })
 function capture({body,ref,job,at=now(),recover=false}){
  return tx(()=>{
   const rows=read()
   const latest=rows.find(r=>active(r)&&!completed(r.id))
   const intent=bookingIntent(body,!!latest)
   if(!intent||recover&&rows.length||rows.some(r=>r.refs.includes(ref)))return
   const choices=options().filter(q=>q.id===job||q.delivered&&q.approved<=at)
   const match=choices.find(q=>q.id===job)||(!job&&choices.length===1?choices[0]:null)
   const prev=rows.find(r=>active(r)&&!completed(r.id)&&r.quoteId===(match?.id||'')&&r.quoteRev===(match?.rev||0))||(!match&&intent.paid&&latest?.plan?latest:null)
   const r=prev||{id:randomUUID(),rev:0,refs:[],quoteId:match?.id||'',quoteRev:match?.rev||0,stage:'Review'}
   if(!prev){
    if(match)for(const older of rows){
     if(!older.plan&&older.quoteId===match.id&&older.quoteRev!==match.rev&&!older.reported)older.stage='Closed'
    }
    rows.unshift(r)
   }
   r.at=at;r.rev++;r.refs.push(ref);r.text=body.slice(0,500)
   if(intent.paid)r.reported=true
   if(r.plan&&intent.tier&&r.tier!==intent.tier)r.conflict=true
   if(r.quick&&intent.tier&&intent.tier!==r.quick.tier)r.conflict=true
   if(!r.plan&&intent.tier&&intent.tier!==r.tier){
    r.tier=intent.tier
    r.stage='Review'
   }
   write(rows)
   return {tier:r.tier,paid:r.reported,stage:r.stage}
  })
 }
 function recover(saved){
  const m=saved.history?.at(-1)
  if(!m?.body||!m.sent||!saved.t||now()-saved.t>=week||!bookingIntent(m.body))return
  capture({body:m.body,at:saved.t,job:saved.job,ref:hash('recovered:'+saved.t),recover:true})
 }
 const completed=id=>bookingResolved(db,id)
 // A private conversation can reuse its quote ID for a later move.
 // Only distinguish a completed job when revision, date and load all
 // differ. Keep missing legacy data and possible reschedules blocked.
 const bookedMove=(id,rev,day,inventory)=>{
  const items=s=>String(s||'').toLowerCase().replace(/[\s,;]+/g,' ').trim()
  return db.prepare("SELECT day,json_extract(details,'$.quoteRev') rev,json_extract(details,'$.inventory') inventory FROM trips WHERE json_extract(details,'$.quoteId')=?").all(id).some(old=>
   !old.rev||!rev||String(old.rev)===String(rev)||!old.day||!day||old.day===day||
   !items(old.inventory)||!items(inventory)||items(old.inventory)===items(inventory))
 }
 const pending=()=>read().filter(r=>active(r)&&!completed(r.id))
 function list(){
  const rows=pending()
  if(!rows.length)return []
  const choices=options()
  return rows.map(({refs,...r})=>({...r,choices:r.plan?[]:choices.filter(q=>r.quoteId?r.quoteId===q.id&&r.quoteRev===q.rev:q.delivered&&q.approved<=r.at)}))
 }
 function check(x){
  const r=pending().find(r=>r.id===x.requestId)
  if(!r||r.rev!==x.requestRev)throw Error('This booking request changed. Reopen Reviews.')
  return r
 }
 function update(x,fn){
  return tx(()=>{
   const r=check(x)
   const rows=read(),row=rows.find(a=>a.id===r.id)
   fn(row,rows)
   row.rev++;row.at=now()
   write(rows)
   return row
  })
 }
 function load(x){
  const r=check(x)
  if(r.conflict)throw Error('Service choice changed. Reconcile the approved invoice and contact the customer before proceeding.')
  if(r.plan)return {r,form:r.plan}
  if(r.quick&&(!r.quick.confirmed||r.reported||fields.some(k=>String(x[k]??'')!==String(r.quick[k]??''))))throw Error('Check WhatsApp details first.')
  const q=options().find(a=>a.id===x.quoteId&&a.rev===x.quoteRev&&(a.delivered||r.quick&&r.quick.confirmed&&r.quick.tier===x.tier)&&(r.quoteId===a.id||a.approved<=r.at))
  if(!q||r.quoteId&&(q.id!==r.quoteId||q.rev!==r.quoteRev)||!['Standard','Affordable'].includes(x.tier)||r.tier&&x.tier!==r.tier)throw Error('Confirm the delivered quotation and selected option in Reviews.')
  const p=JSON.parse(snapshot(q.id,q.rev).refs)
  const move=JSON.parse(snapshot(q.id,q.rev).move)
  const price=amounts(q[x.tier.toLowerCase()])
  const form={...price,name:move.customerName||'',phone:owner,day:q.day,from:q.from,to:q.to,inventory:q.inventory,volume:q.volume,
   tier:x.tier,out:p.journey?.toPickup??'',home:p.journey?.toBase??'',drive:p.t||'',stairs:p.inputs?.fromFloor!=null&&p.inputs?.toFloor!=null?(p.inputs.fromLift?0:p.inputs.fromFloor)+(p.inputs.toLift?0:p.inputs.toFloor):''}
  return {r,form,q}
 }
 const fields='name phone day from to inventory volume tier out home drive stairs van driver crew start pickup extra back invoice total deposit method'.split(' ')
 function validate(x,j){
  const {r,form}=load(x)
  if(!r.plan||x.paymentVerified!==true&&x.action==='confirm22')throw Error('Approve availability and verify the full deposit first.')
  if(fields.some(k=>String(form[k]??'')!==String(x[k]??'')))throw Error('The approved move changed. Review the booking request again.')
  if(j.day===dayAt(now()/1000)&&j.start<=new Date(now()).toLocaleTimeString('en-GB',{timeZone:'Europe/London',hour:'2-digit',minute:'2-digit'}))throw Error('Departure has passed. Check the date and payment.')
  if(j.paid<j.deposit||j.phone!==owner)throw Error('Verify the payment and recipient.')
  if(bookedMove(r.quoteId,r.quoteRev,j.day,j.inventory))throw Error('Quotation already booked.')
  j.requestId=r.id;j.quoteId=r.quoteId;j.quoteRev=r.quoteRev;j.checkedBy=r.by;j.checkedAt=r.checkedAt
  j.access=r.access;j.extras=r.extras
 }
 function approve(x,u,j,previewOnly=false){
  const {r,form,q}=load(x)
  if(r.plan||!q||!x.signature||x.checked!==true)throw Error('Review the scope and schedule first.')
  if(form.day&&form.day!==j.day||form.phone!==j.phone||form.tier!==j.tier||Math.round(+form.total*100)!==j.total||Math.round(+form.deposit*100)!==j.deposit||+form.volume!==j.volume||form.inventory.trim().replace(/\s+/g,' ')!==j.inventory)throw Error('Check the approved date, scope, option and amounts.')
  const pc=s=>s.toUpperCase().match(/\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/)?.[0].replace(/\s/g,'')
  if([['from',j.from],['to',j.to]].some(([k,v])=>!pc(v)||pc(form[k])!==pc(v)||v.replace(/\s/g,'').length<=pc(v).length))throw Error('Complete both addresses with the quoted postcodes.')
  if(!Number(j.crew)||!j.invoice||j.day===dayAt(now()/1000)&&j.start<=new Date(now()).toLocaleTimeString('en-GB',{timeZone:'Europe/London',hour:'2-digit',minute:'2-digit'}))throw Error('Check crew, invoice and departure.')
  const rows=read()
  if(rows.some(a=>a.plan&&a.plan.invoice.toLowerCase()===j.invoice.toLowerCase()))throw Error('This invoice already has a booking in progress.')
  if(rows.some(a=>a.plan&&a.quoteId===q.id&&!completed(a.id)))throw Error('Finish the open booking for this quotation first.')
  if(bookedMove(q.id,q.rev,j.day,j.inventory))throw Error('A booking already exists for this quotation or move. Check Moves before issuing another invoice.')
  if(previewOnly)return
  const plan=Object.fromEntries(fields.map(k=>[k,String(x[k]??'')]))
  const row=rows.find(a=>a.id===r.id)
  Object.assign(row,{plan,quoteId:q.id,quoteRev:q.rev,access:q.access,extras:q.extras,tier:j.tier,by:u.name,checkedAt:now(),at:now(),stage:'Awaiting deposit',rev:r.rev+1})
  write(rows)
  return {rev:row.rev}
 }
 function close(x,u){
  return tx(()=>{
   const r=check(x),rows=read()
   const current=rows.find(a=>a.id===r.id)
   if(current.plan||current.reported)throw Error('Reconcile payment and booking details first.')
   current.stage='Closed';current.by=u.name;current.rev++
   write(rows)
  })
 }
 function reserve(x,u){
  tx(()=>{
   const r=check(x),rows=read(),current=rows.find(a=>a.id===r.id)
   if(!r.plan||r.reported||r.dispatch||!u?.name)throw Error()
   current.dispatch='Check WhatsApp';current.sentBy=u.name;current.rev++
   write(rows)
  })
 }
 function accepted(id,mid){
  tx(()=>{
   const rows=read(),r=rows.find(a=>a.id===id)
   if(r?.dispatch){r.invoiceMid=mid;r.dispatch='Invoice accepted by WhatsApp';write(rows)}
  })
 }
 function restore(id,rev){
  const q=options().find(a=>a.id===id&&a.rev===rev)
  if(!q||pending().some(r=>r.quoteId===id&&(r.plan||r.quoteRev===rev))||bookedMove(id,rev,q.day,q.inventory))return false
  return !!capture({body:'Please review the request to proceed with this quotation (added by owner).',job:id,ref:hash('manual:'+id+rev)})
 }
 function receipt(mid,status,code){
  if(!mid||!['sent','delivered','read','failed'].includes(status))return
  tx(()=>{
   const rows=read(),r=rows.find(a=>a.quick?.mid===mid||a.invoiceMid===mid)
   if(!r)return
   const dest=r.invoiceMid===mid?r:r.quick
   if(dest.delivery==='read'||dest.delivery==='delivered'&&status!=='read')return
   dest.delivery=status==='failed'?'failed '+(Number(code)||''):status
   write(rows)
  })
 }
 return {owner,snapshot,receipt,check,update,restore,list,capture,recover,close,load,validate,approve,reserve,accepted,count:()=>pending().length}
}
