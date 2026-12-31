import {triage} from './customer-intent.js'

const manual='Shared WhatsApp · manual reply'
function replyTime(gate){
 if(!gate?.paused)return 0
 // Older pauses only recorded when the echo arrived. Ignore same-second ties.
 if(gate.reason===manual)return Math.floor(gate.changed/1000)*1000
 if(gate.reason?.startsWith(manual+' · '))return Date.parse(gate.reason.slice(manual.length+3))||0
 return 0
}

// Keep the pause's own changed time intact for outbound safety checks.
export function pauseReason(m,gate,now){
 const at=Number(m.timestamp)*1000
 const reply=m.type==='text'?typeof m.text?.body==='string'&&m.text.body.trim():
  ['audio','image','video','document','location','contacts'].includes(m.type)&&m[m.type]
 const last=Math.max(replyTime(gate),reply&&Number.isSafeInteger(at)&&at<=now?at:0)
 return last>0?manual+' · '+new Date(last).toISOString():'Shared WhatsApp · check activity'
}

const conversational=new Set(['','Unclear','Enquiry','Acknowledgement','Non-customer','Paused · check message',
 'Needs a team reply','Check enquiry','Team handling','Team requested','New message after closure','Long message','Attachment for review'])
function courtesy(body){
 return triage(body)==='Acknowledgement'||/^(?:thanks so much|thank you so much|many thanks|ok(?:ay)? thanks|great thank you|thanks a lot|perfect thanks|no reply needed)[!.,\s👍🙏]*$/iu.test(body)
}

function passiveUpdate(r,gate){
 if(r.hold||r.pending||r.quote||r.proposed||r.bookings?.length||r.waitCall||r.record||r.visual||r.phoneEnquiry)return ''
 const messages=r.history.filter(m=>!m.sent&&m.at>=replyTime(gate)&&!courtesy(m.body)).map(m=>
  String(m.body).normalize('NFKC').toLowerCase().replace(/[’']/g,'').trim())
 if(!messages.length)return ''
 const sales=/\b(?:customer leads|facebook ads|facebook advertising|lead generation|bringing (?:you )?(?:more )?customers|more customers and more orders)\b/
 const offer=/\b(?:i can help|i (?:can|would|could|will) (?:be |provide|bring)|opportunity to work|my services|give me a chance|your company|your business)\b/
 if(messages.some(s=>sales.test(s)&&offer.test(s))&&messages.every(s=>
  !/\b(?:my move|i need|we need|my house|my booking|quote|price|cost|pickup|collect|deliver|payment|deposit)\b/.test(s)&&
  (sales.test(s)||/^(?:[?!. ]+|hello|hi|any update\??|thank you(?: sir)?[.! ]*|[🙏👍😊 ]+)$/u.test(s))))return 'Sales offer'
 if(messages.some(s=>/[?؟]|\b(?:please|could you|can you|would you|let me know|need you|how much|price|deposit|invoice|payment|cancel|reschedule|reserve|hold|book|confirm my|call me)\b/.test(s)))return ''
 const greeting=/^(?:hi|hello|hey|السلام عليكم(?: ورحمة الله(?: وبركاته)?)?)[!. ]*$/
 const updates=messages.filter(s=>!greeting.test(s))
 if(updates.length!==1)return ''
 const s=updates[0]
 if(/\b(?:ill|i will|well|we will) (?:let you know|get back to you|be in touch|update you)\b/.test(s)&&
    /\b(?:date|dates|waiting|once|as soon as|when i|when we)\b/.test(s)&&
    !/\b(?:also|meanwhile|in the meantime|however|can i|could i|help|available|availability|quotation|quote)\b/.test(s))return 'Waiting for customer'
 // Only treat a short day acknowledgement as finished after a staff pause.
 if(gate?.paused&&gate.changed>r.last&&gate.reason?.endsWith(' · panel')&&
   /^(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|السبت|الأحد|الاثنين|الثلاثاء|الأربعاء|الخميس|الجمعة)\s+(?:[اإ]ن\s*شا?[ءئ]?\s*الله|insha\s*allah)[!. ]*$/.test(s))return 'Acknowledged'
 return ''
}

// A queue decision only. Never archive, resume AI, or change the conversation.
export function handledReason(r,gate,quoteDelivered){
 if(r.closed||r.optOut||r.working||r.ackPending||r.flexible||r.quote&&(!quoteDelivered||r.quote.blocked)||
    !conversational.has(r.flag||'')||r.history.some(m=>m.status==='failed'))return ''
 const passive=passiveUpdate(r,gate)
 if(passive)return passive
 const last=r.history.findLast(m=>!courtesy(m.body))
 if(last&&replyTime(gate)>last.at)return 'Team replied'
 if(!last&&!r.hold&&!r.pending)return 'Acknowledged'
 if(last?.sent&&!r.hold&&!r.pending)return 'Replied'
 if(last&&triage(last.body)==='Non-customer'&&!r.hold&&!r.pending&&
    !r.history.some(m=>!courtesy(m.body)&&!m.sent&&triage(m.body)!=='Non-customer'))return 'No reply needed'
 return ''
}
