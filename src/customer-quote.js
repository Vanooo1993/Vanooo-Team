import {createHash} from 'node:crypto'
import {formFacts} from './facts.js'
import {affordableTotal,completeMileage} from './quote-totals.js'
import {estimate,comparison,marketRef,routePostcodes} from './engine.js'
import {render} from './quotation.js'
import {quotationCaptions} from './captions.js'
import {dayAt} from './dates.js'
import {complete} from './pricing.js'

export const hash=value=>createHash('sha256').update(value).digest('hex')
export const kinds=['Standard','Affordable']
export const arrived=status=>status==='delivered'||status==='read'
export const delivered=q=>!!q?.approved&&kinds.every(k=>arrived(q.docs?.[k]?.status))
export function forBooking(r){
 const q=r?.quote
 if(!q||!delivered(q)||q.blocked)return
 return {file:kind=>{
  const bytes=customerFile(q,kind)
  if(q.docs[kind].digest&&hash(bytes)!==q.docs[kind].digest)throw Error('Quotation changed')
  return Buffer.from(bytes).toString('base64')
 },id:q.id,rev:q.rev,approved:q.approved,delivered:true,refs:JSON.stringify({...q.p,whatsappSender:r.phone}),move:JSON.stringify(q.move)}
}
export function prepareQuote(move,metrics,id,now=Date.now(),phone=''){
 if(!complete(move)||!move.dateISO||move.dateISO<dayAt(now/1000)||new Date(move.dateISO).toISOString().slice(0,10)!==move.dateISO)throw Error('Confirm the exact moving date.')
 routePostcodes(move.pickup,move.dropoff)
 const f=formFacts(move)
 if(/\b(?:flexible|provisional|tentative|tbc|not sure|undecided|not confirmed|around|maybe|either)\b/i.test(move.window||''))throw Error('Confirm one fixed day.')
 if(/unconfirmed/i.test(f.fromAccess+f.toAccess)||!f.inventory||f.stops||/hourly|per hour|passenger|ride along|specialist/i.test(JSON.stringify(move)))throw Error('Review scope and access.')
 const p=estimate(move,metrics)
 if(!p.standard.total||!p.affordable.total||!p.journey.drive||p.volume>20||p.inputs.extraStops||p.inputs.needsReview)throw Error('Review scope and route.')
 const printed=[move.customerName,move.pickup,move.dropoff,f.inventory,f.crew,f.extras,f.access].filter(Boolean).join(' ')
 if(/[<>\[\]{}@]|https?:|(?:\d[ -]?){8,}|bank account|sort code|anyvan|internal|unknown|not specified|unconfirmed|tbc|AI test/i.test(printed))throw Error('Check the customer copy.')
 return {id,rev:1,marketCode:true,move,p,contact:move.customerName||(phone?'+'+phone:''),original:[p.standard.total,p.affordable.total],comparison:comparison(p,move)}
}
export function adjusted(q,prices,miles){
 if(!Array.isArray(prices)||prices.length!==2||prices.some(s=>typeof s!=='string'||!/^\d{1,6}(?:\.\d{1,2})?$/.test(s)||Number(s)<=q.p.extras)||q.approved)throw Error('Check both total prices including extras.')
 const copy=structuredClone(q)
 completeMileage(copy.p,miles)
 const unchanged=Number(prices[0])===Number(q.p.standard.total)&&Number(prices[1])===Number(q.p.affordable.total)
 if(!unchanged&&Number(prices[1]).toFixed(2)!==affordableTotal(prices[0]))throw Error('Refresh the linked prices.')
 copy.p.standard.total=Number(prices[0]).toFixed(2)
 copy.p.affordable.total=Number(prices[1]).toFixed(2)
 copy.rev++
 return copy
}
export function customerFile(q,kind){
 const {move:m,p}=q,f=formFacts(m),t=p[kind.toLowerCase()]
 const hours=n=>Number((n/60).toFixed(2))+' h'
 const reference='VT-'+q.id.slice(0,8).toUpperCase()+'-'+q.rev
 const crew=f.crew||'Moving team and van'
 return render(kind,{
  Customer:q.contact||'Customer', 'Move date':new Date(m.dateISO+'T12:00:00Z').toLocaleDateString('en-GB',{dateStyle:'long',timeZone:'Europe/London'}),
  Collection:m.pickup,Delivery:m.dropoff,Inventory:f.inventory,
  'Team and vehicle':crew,
  'Included services':f.extras||'',
  Exclusions:m.accessNotes?'Access: '+m.accessNotes:'','Optional extras':'',
  'Terms and conditions':'Subject to availability and the agreed move details.'
 },t.total,{estimate:true,customerCopy:true,miles:p.journey.totalMiles,marketRef:q.marketCode||!q.approved?marketRef(q.comparison):"",reference,volume:p.volume,trip:hours(p.journey.drive),total:hours(p.journey.drive+t.load+t.unload),fromAccess:f.fromAccess,toAccess:f.toAccess})
}
export function envelopes(row,guide){
 const q=row.quote
 const captions=quotationCaptions(guide,q.move,'__PRIVATE_LABEL_1__',q.move.customerName||'')
 const files=kinds.map(k=>customerFile(q,k))
 const proof=hash(JSON.stringify([row.id,row.rev,row.phone,q.id,q.rev,files.map(hash),captions]))
 return {proof,captions,files}
}
