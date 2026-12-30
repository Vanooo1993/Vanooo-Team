import {period,timingNote} from './timing.js'
export const reviewURL='https://g.page/r/CZMjwJpdzx-xEBE/review'
export const movesURL='https://pristine-blueviolet-manatee-98.hostingersite.com/control/moves'
export function postcode(address){
 const pc=address?.toUpperCase().match(/\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\s*$/)?.[0].replace(/\s/g,'')
 return pc?pc.slice(0,-3)+' '+pc.slice(-3):''
}
export function full(address){
 const pc=postcode(address)
 if(!pc)return address
 return address.replace(/[, /]*[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\s*$/i,'')+', '+pc
}
export function checks(items){
 const words='zero one two three four five six seven eight nine ten'.split(' ')
 return String(items||'').split(/[,;\n•·|]+|\s+\+\s+|\s+and\s+(?=(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|a|an)\b)/i).map(s=>s.trim()).filter(Boolean).flatMap(item=>{
  const trailing=item.match(/^(.+?)\s+[x×]\s*(\d{1,3})$/i)
  const m=trailing?[item,trailing[2],trailing[1]]:item.match(/^(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten)(?:\s*[x×]\s*|\s+)(.+)$/i)
  const n=m&&(Number(m[1])||words.indexOf(m[1].toLowerCase()))
  if(!(n>1&&n<=200)||/^(?:seater|door|drawer|ft|metre|piece|cm|inch|kg)\b/i.test(m[2]))return [item]
  return Array.from({length:n},(_,i)=>m[2]+' · '+(i+1)+' of '+n)
 })
}
export function confirmation(j,day){
 const money=n=>'£'+(n/100).toFixed(2)
 const balance=j.total-j.paid
 const access=j.access||j.message?.match(/^Access · (.+)$/m)?.[1]
 const extras=j.extras||j.message?.match(/^Additional services · (.+)$/m)?.[1]
 const method={Cash:' cash',Bank:' by bank transfer',Card:' by card'}[j.method]||''
 const team=['Driver only — you’ll load and unload','1 mover'][Number(j.crew)]||'A team of movers'
 const collection=period(j.window)
 const driver=j.driver==='__PRIVATE_LABEL_1__'&&/^44\d{10}$/.test('__PRIVATE_OWNER_NUMBER__')?'Driver Number: +__PRIVATE_OWNER_NUMBER__\nDriver Name: '+j.driver.slice(0,4):''
 return ['Just to confirm the details of your upcoming move with us:', '📦 Move Details:',
 'Date: '+new Date(j.day).toLocaleDateString('en-GB',{timeZone:'UTC',dateStyle:'long'}),
 'Collection: '+(collection||'period to be confirmed')+'. '+timingNote(j,day)+' We’ll also let you know 30 minutes before we arrive.',
 'Delivery Time: Same day','Collection Address: '+full(j.from),'Delivery Address: '+full(j.to),
 access&&'From/To Floors: '+access,'Items to Move: '+j.inventory,
 '🚚 Team & Vehicles:\nNumber of Vans: 1\nNumber of Movers: '+team,driver,
 '📝 Notes: Additional charges may apply for access restrictions or changes to the booked inventory.',
 'Walking distance: Up to 20 metres from the van to the property is included free of charge.',
 '💷 Price: '+money(j.total)+'\n(remaining '+money(balance)+(balance?method+' to be paid on the day of the move':'')+')'+(extras?'':'\n(Not including any additional Services)'),
 extras&&'🛠️Additional Services: '+extras,
 'If there are any changes or additional requirements, please let us know in advance so we can make the necessary arrangements. Thank you!'].filter(Boolean).join('\n\n')
}
export function savedPDF(db,j){
 if(!j.quoteId||!['Standard','Affordable'].includes(j.tier))return
 const row=db.prepare('SELECT * FROM testQuotes WHERE id=? AND rev=?').get(j.quoteId,j.quoteRev)
 const ref=JSON.parse(row?.refs||'null'),kind=j.tier.toLowerCase()
 if(!ref||ref.whatsappSender&&ref.whatsappSender!==j.phone||Math.round(Number(ref[kind]?.total)*100)!==j.total||!row[kind])return
 const buf=Buffer.from(row[kind])
 if(buf.subarray(0,5).toString()==='%PDF-')return buf.toString('base64')
}

export const questions=`Thank you so much for choosing us for your move! 😊

Could you please confirm the following:

• Do you already have the keys to the property?
• If not, when will you have the keys?
• Do you need to be out of the property by a specific time?
• Are there any high-value or particularly valuable items included in the move?

If possible, please pack any loose items into boxes before we arrive and arrange a safe, legal parking space for the van close to both properties on moving day.

Thank you so much! 😊`

export async function sendQuestions(db,id,by,send){
 const claim=db.prepare(`UPDATE trips SET details=json_set(details,'$.questions',json(?))
 WHERE id=? AND json_extract(details,'$.confirmationMid') IS NOT NULL
 AND coalesce(json_extract(details,'$.confirmationStatus'),'')!='failed'
 AND json_extract(details,'$.questions') IS NULL`).run(JSON.stringify({at:Date.now(),by,status:'pending'}),id)
 if(!claim.changes)return false
 try{
  const mid=await send(questions)
  if(!mid)throw Error()
  db.prepare("UPDATE trips SET details=json_set(details,'$.questions.mid',?,'$.questions.status','accepted') WHERE id=?").run(mid,id)
  return true
 }catch{
  db.prepare("UPDATE trips SET details=json_set(details,'$.questions.status','unconfirmed') WHERE id=?").run(id)
  return false
 }
}
