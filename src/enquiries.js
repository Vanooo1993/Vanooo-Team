import {createHash} from 'node:crypto'
import {channels,configured,phoneChannels,waMessage} from './enquiry-inputs.js'

const week=7*86400000
const hash=value=>createHash('sha256').update(value).digest('hex')
const key=(...parts)=>hash(JSON.stringify(parts))
const clean=(s,n)=>typeof s==='string'?s.replace(/[\p{Cc}\p{Cf}]/gu,' ').trim().slice(0,n):''
const sensitive=/account (?:number|no\b)|sort code|bank details|card number|security code|password|verification code|one.time (?:code|password)|\bOTP\b|\bAI (?:LINK|APPROVE)\b|\bMOVE [A-F0-9]{12}\b|(?:\d[ -]?){13,}/i
function safe(s,n=12000){
 if(!s||typeof s!=='string')return ''
 if(sensitive.test(s))return '[Private information]'
 const text=s.replace(/https?:\/\/\S+/gi,'[Link]')
 return text.length>n?text.slice(0,n)+'…':text
}
const byTime=(a,b)=>a.at-b.at
const callChannel=channel=>channel==='phone'||channel==='whatsapp_calls'
const isCurrent=(at,now)=>Number.isSafeInteger(at)&&at>now-week&&at<=now+60000

function item(e,ref=hash(e.id)){
 const {channel,account,customer,at,direction}=e
 const call=callChannel(channel)
 const contact=customer||ref // Never group unrelated anonymous callers.
 const thread=key(channel,account,contact,customer?e.thread||'':'')
 const id=key(channel,account,contact,direction==='in'?'in':'out',ref)
 let body=safe(e.body)
 if(call){
  const duration=Number.isSafeInteger(e.duration)&&e.duration>=0&&e.duration<=86400?e.duration+'s':''
  body=[clean(e.status,64).replaceAll('_',' '),duration,body].filter(Boolean).join(' · ')
 }
 return {id,thread,channel,source:clean(e.source,80),at,customer,name:safe(clean(e.name,100)),
  subject:safe(clean(e.subject,240)),direction,body}
}

// Project only existing customer-visible history. No drafts, notes, media,
// approval tokens, raw provider IDs or test conversations leave their stores.
function* retained(customers,calls){
 for(const r of customers){
  for(const h of r.history||[]){
   if(!h.ref)continue
   if(h.body!=='[Phone follow-up]')yield item(waMessage(r.phone,'',h.at,h.body,'in',r.record?.customerName),h.ref)
   if(h.sent&&h.mid)yield item(waMessage(r.phone,h.mid,h.at,h.sent,'app',r.record?.customerName))
  }
 }
 for(const r of calls){
  if(r.outcome==='Test call')continue
  const iphone=r.ref===hash('iphone-'+r.fingerprint)
  const source=iphone?'iPhone':r.automatic?'Groundwire':'Manual import'
  const call=item({channel:'phone',account:'recordings',id:r.id,at:r.at,customer:r.phone||'',
   name:r.phone?'':r.label,source,direction:'in',status:r.outcome||r.stage,body:r.summary})
  call.recording=true
  call.pending=r.outcome==='Follow up'||r.outcome!=='Handled'&&!['Continued on WhatsApp','Analysing','Closed'].includes(r.stage)
  yield call
 }
}

export function enquiries({c,config=()=>c,store,tx,excluded,customerStore,callStore,directory,clock=Date.now}){
 function read(){
  const state=store.load()
  if(!state.rows&&Object.keys(state).length===0)return []
  if(!Array.isArray(state.rows))throw Error('Enquiry storage unavailable')
  return state.rows
 }
 const privateContact=e=>phoneChannels.has(e.channel)&&e.customer&&excluded(e.customer)
 function capture(events){
  const now=clock()
  const incoming=[]
  for(const e of events){
   if(isCurrent(e.at,now)&&!privateContact(e))incoming.push(item(e))
  }
  if(!incoming.length)return
  tx(()=>{
   const saved=read()
   const rows=new Map(saved.filter(r=>isCurrent(r.at,now)).map(r=>[r.id,r]))
   let changed=rows.size!==saved.length
   for(const r of incoming){
    const old=rows.get(r.id)
    // A call's connect and terminate notifications share one provider ID.
    if(old&&!(callChannel(r.channel)&&r.at>=old.at&&(r.at!==old.at||r.body!==old.body))&&!(old.direction==='out'&&r.direction==='app'))continue
    if(old&&!r.name)r.name=old.name
    rows.set(r.id,r)
    changed=true
   }
   if(changed)store.save({rows:[...rows.values()]})
  })
 }
 const version=r=>key(r.id,r.at,r.body)
 function browse({channel='',query='',offset=0,selected='',limit=50},admin,review=false){
  const now=clock()
  const rows=read()
  const events=new Map(rows.map(r=>[r.id,r]))
  const managed=new Set()
  for(const r of retained(customerStore.load().rows||[],callStore.load().rows||[])){
   managed.add(r.id)
   if(!events.has(r.id))events.set(r.id,r)
  }
  const threads=new Map(),latest={},received={},names=directory(),excludedPhones=new Map()
  for(const r of events.values()){
   if(!isCurrent(r.at,now))continue
   if(phoneChannels.has(r.channel)&&r.customer){
    if(!excludedPhones.has(r.customer))excludedPhones.set(r.customer,excluded(r.customer))
    if(excludedPhones.get(r.customer))continue
   }
   latest[r.channel]=Math.max(latest[r.channel]||0,r.at)
   if(r.direction==='in'&&!r.recording)received[r.channel]=Math.max(received[r.channel]||0,r.at)
   if(channel&&channel!==r.channel)continue
   if(!threads.has(r.thread))threads.set(r.thread,[])
   threads.get(r.thread).push(r)
  }
  const search=query.trim().toLowerCase(),results=[]
  let messages
  for(const [id,history] of threads){
   history.sort(byTime)
   const last=history.at(-1),{channel,source,customer,at,direction}=last
   const phone=phoneChannels.has(channel)
   const contact=phone?(customer?'+'+customer:'Withheld number'):customer
   const name=(phone&&customer&&names(customer))||history.findLast(m=>m.name)?.name||''
   const subject=history.findLast(m=>m.subject)?.subject||''
   if(search&&![name,contact,subject,source,channels[channel]].some(s=>s.toLowerCase().includes(search))&&
    !history.some(m=>m.body.toLowerCase().includes(search)))continue
   const summary={id,channel,source,contact,name,subject,at,direction,preview:last.body.slice(0,180),count:history.length}
   if(review){
    // Existing reviews keep their own workflow. Only an independently
    // received enquiry can be acknowledged through the read-only feed.
    if(last.recording){
     summary.recording=true
     summary.pending=history.some(m=>m.pending)
    }else if(direction==='in'&&!managed.has(last.id)){
     if(last.reviewed)summary.reviewed=true
     else summary.check=version(last)
    }
   }
   results.push(summary)
   if(id===selected)messages=history.slice(-limit).map(({at,direction,body,source})=>({at,direction,body,source}))
  }
  results.sort((a,b)=>b.at-a.at||a.id.localeCompare(b.id))
  const options=admin?config():null
  const sources=Object.entries(channels).map(([id,label])=>({id,label,at:latest[id],received:received[id],
   configured:admin?configured(options,id):undefined}))
  if(review)return {sources,rows:results}
  if(selected)return {sources,thread:results.find(r=>r.id===selected),messages}
  return {sources,total:results.length,rows:results.slice(offset,offset+30)}
 }
 function acknowledge(id,check){
  return tx(()=>{
   const rows=read()
   const last=rows.filter(r=>r.thread===id&&isCurrent(r.at,clock())).sort(byTime).at(-1)
   if(!last||last.direction!=='in'||last.reviewed||privateContact(last)||version(last)!==check)return false
   if(last.channel==='whatsapp'){
    for(const r of retained(customerStore.load().rows||[],[]))if(r.id===last.id)return false
   }
   last.reviewed=true
   store.save({rows})
   return true
  })
 }
 async function handle(req,access,send){
  if(!access()?.name)return send(403,{})
  let input=''
  req.setEncoding('utf8')
  for await(const chunk of req){
   input+=chunk
   if(input.length>1024)return send(413,{})
  }
  const actor=access()
  if(!actor?.name)return send(403,{})
  let x
  try{x=JSON.parse(input||'{}')}catch{return send(400,{})}
  if(x?.action==='reviewed'){
   if(x.confirm!==true||![x.id,x.check].every(v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)))return send(400,{})
   try{return send(acknowledge(x.id,x.check)?200:409,{})}catch{return send(503,{})}
  }
  if(!x||typeof x.query!=='string'||x.query.length>150||x.channel!==''&&!Object.hasOwn(channels,x.channel)||
   !Number.isSafeInteger(x.offset)||x.offset<0||x.selected&&!/^[a-f0-9]{64}$/.test(x.selected)||
   !Number.isSafeInteger(x.limit)||x.limit<1)return send(400,{})
  try{return send(200,browse(x,actor.admin))}catch{return send(503,{})}
 }
 return {capture,browse,handle,reviews:admin=>browse({},admin,true)}
}
