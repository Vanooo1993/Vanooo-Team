import {createHash} from 'node:crypto'
import {dayAt} from './dates.js'
import {triage} from './customer-intent.js'

export const packingTip=`Thank you! Our team has reviewed your answers and everything looks good for your move. 😊

📦 Packing tip — choose a colour for each room. For example, mark kitchen boxes red 🔴 and Bedroom 1 boxes blue 🔵. At your new home, put a matching removable label on each room’s door frame so our movers can take every box straight to the right room.`
const topic=/\b(?:keys?|valuables?|valuable|high[ -]?value|expensive|fragile|out by|be out|leave by|vacate|deadline|time limit|parking|park the van|loose items|no specific time|nothing of value)\b|مفتاح|مفاتيح|ثمينة|موقف/i
const short=/^(?:yes|no|none|nope|already have them|nothing|no rush|no time|not yet|[0-9]{1,2}(?::[0-9]{2})?\s*(?:am|pm)|نعم|لا)[,.!\s]*$/i
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const eligible=(db,phone,now)=>db.prepare(`SELECT t.id,t.details,json_extract(t.notices,'$.answers') saved
 FROM trips t JOIN work w ON t.id=w.id WHERE t.day>=? AND json_extract(w.data,'$.done')=0
 AND json_extract(t.details,'$.questions.mid') IS NOT NULL
 AND json_extract(t.details,'$.questions.status')!='failed'
 AND json_extract(t.details,'$.phone')=?`).all(dayAt(now/1000),phone)
 .map(r=>({...r,j:JSON.parse(r.details),answers:JSON.parse(r.saved||'null')}))

export function recordAnswers(db,{phone,body,ref,at,replyTo,recovered=false}){
 if(!phone||!body||!ref||!Number.isFinite(at)||triage(body,true)!=='Enquiry'||/\b(?:new (?:move|quote|enquiry)|deposit|invoice|quotation|payment|reset|draft)\b/i.test(body))return
 const rows=eligible(db,phone,Date.now()).filter(({j})=>j.requestId&&j.questions.at<=at+999&&(!replyTo||replyTo===j.questions.mid))
 if(rows.length!==1)return
 const {id,j,answers}=rows[0]
 if(answers?.tip||answers?.closed||recovered&&answers)return
 const follow=answers?.items.length&&at>=answers.at&&at-answers.at<15*60000
 if(!topic.test(body)&&!replyTo&&!(short.test(body)&&at-j.questions.at<86400000)&&!(follow&&body.length<250&&!/[?؟]/.test(body)))return
 const items=answers?.items||[]
 if(items.some(a=>a.ref===ref))return true
 const answer={at:Math.max(at,answers?.at||0),items:[...items,{body:body.slice(0,3600),ref,at,recovered}].slice(-18)}
 db.prepare("UPDATE trips SET notices=json_set(notices,'$.answers',json(?)) WHERE id=?").run(JSON.stringify(answer),id)
 return items.length?true:'Thank you for the information. I’ve passed your answers to our team for review. We’ll get back to you shortly.'
}

// Older private chat entries have a UK date but no message ID. Only recover a
// relevant handoff after the questions, never replay replies or send on startup.
export function recoverAnswers(db,phone,saved){
 if(!saved?.t||!saved.history?.length)return
 const last=saved.history.at(-1)
 if(!last?.body||last.receivedUK!==dayAt(saved.t/1000)||!topic.test(last.body)||!/(?:need to check|team will review|مراجعة)/i.test(last.sent))return
 recordAnswers(db,{phone,body:last.body,ref:hash([saved.t,last.body]),at:saved.t,recovered:true})
}

export function answerReviews(db,ticket,now=Date.now()){
 const rows=db.prepare(`SELECT t.id,t.details,json_extract(t.notices,'$.answers') saved,w.data FROM trips t JOIN work w ON w.id=t.id
 WHERE t.day>=? AND json_extract(t.notices,'$.answers') IS NOT NULL AND json_extract(w.data,'$.done')=0 ORDER BY t.day`).all(dayAt(now/1000))
 return rows.flatMap(({id,details,saved,data})=>{
  const j=JSON.parse(details),a=JSON.parse(saved),w=JSON.parse(data)
  if(a.closed||['accepted','sent','delivered','read'].includes(a.tip?.status))return []
  let window
  if(!a.tip&&j.questions?.mid&&j.questions.status!=='failed'&&j.confirmationStatus!=='failed'&&
    now-a.at<23.8*3600000&&['invoice','phone','day'].every(k=>j[k]&&j[k]===w[k]))try{window=ticket?.(j)}catch{}
  return [{id,day:j.day,name:j.name,tail:j.phone.slice(-4),answers:a.items.map(m=>m.body),recovered:a.items.some(m=>m.recovered),
   status:a.tip?.status,preview:packingTip,canSend:!!window,proof:hash([id,saved,j.phone,j.invoice,j.day,window,packingTip])}]
 })
}

export async function approveAnswers(db,x,u,ticket,send){
 const current=answerReviews(db,ticket).find(r=>r.id===x.id)
 if(!u?.name||!current||x.approved!==true||x.proof!==current.proof)throw Error('Refresh Reviews and check the latest reply.')
 const mark={by:u.name,at:Date.now()}
 if(x.manual===true){
  db.prepare("UPDATE trips SET notices=json_set(notices,'$.answers.closed',json(?)) WHERE id=?").run(JSON.stringify(mark),x.id)
  return 'Marked reviewed without sending.'
 }
 if(!current.canSend)throw Error('Check WhatsApp before replying manually.')
 const claim=db.prepare("UPDATE trips SET notices=json_set(notices,'$.answers.tip',json(?)) WHERE id=? AND json_extract(notices,'$.answers.tip') IS NULL RETURNING details").get(JSON.stringify({...mark,status:'pending'}),x.id)
 if(!claim)throw Error('Already submitted.')
 try{
  const mid=await send(JSON.parse(claim.details).phone,packingTip)
  if(!mid)throw Error()
  db.prepare("UPDATE trips SET notices=json_set(notices,'$.answers.tip.status','accepted','$.answers.tip.mid',?) WHERE id=?").run(mid,x.id)
  return 'WhatsApp accepted the confirmation and packing tip.'
 }catch{
  db.prepare("UPDATE trips SET notices=json_set(notices,'$.answers.tip.status','unconfirmed') WHERE id=?").run(x.id)
  return 'Delivery unconfirmed. Check WhatsApp before sending anything manually.'
 }
}
