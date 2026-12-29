import {clockTime} from './timing.js'
import {dayAt,relative} from './dates.js'
export const handoff=ar=>ar?'هالطلب بحاجة لمراجعة من الفريق قبل ما نأكد أي تفاصيل.':'Our team will need to check that before confirming anything.'
export function context(s,body,seconds){
 const relativeMoveDate=relative(body,seconds)
 return {previous:s.record||{},history:(s.history||[]).slice(-18),incoming:{body,receivedUK:dayAt(seconds),tomorrowUK:dayAt(seconds,1),relativeMoveDate}}
}
export function compose(a,ctx){
 const {body,relativeMoveDate}=ctx.incoming
 const ar=/[ء-ي]/.test(body)
 if(!a?.record||typeof a.reply!=='string')throw Error('format')
 let t=a.reply.trim()
 const r=a.record
 if(relativeMoveDate&&!a.packageComparison)r.dateISO=relativeMoveDate
 if(r.dateISO&&!/^\d{4}-\d\d-\d\d$/.test(r.dateISO))r.dateISO=''
 const unsafe=/[£$€]|\b(?:GBP|pounds?|booked you|we are available|we can definitely|booking is confirmed|you.re booked|slot is yours)\b|https?:|تم تأكيد الحجز|جنيه|حجزنالك/i
 if(!a.packageComparison&&clockTime(t)&&/arriv|collect|pick.?up|deliver|availab|slot|what time|when will|what hour|استلام|وصول|توصيل|الساعة/i.test(body+' '+t)){
  t=ar?'الاستلام صباحاً أو بعد الظهر والتوصيل في نفس اليوم. منرسل فترة وصول مدتها ثلاث ساعات بعد الظهر أو مساء اليوم السابق للنقلة.':'At booking we agree morning or afternoon collection, with same-day delivery. We’ll send a three-hour collection window the afternoon or evening before your move.'
 }
 if(!t||t.length>1300||unsafe.test(t)||(!a.packageComparison&&ctx.history.at(-1)?.sent===t))return {text:handoff(ar),record:r,review:true}
 return {text:t,record:r,review:Boolean(a.review),...(a.packageComparison?{packageComparison:true}:{})}
}
