import {dayAt} from './dates.js'
const hourUK=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',hourCycle:'h23',hour:'2-digit'})
export function period(window){
 const m=/^([01]\d|2[0-3]):([0-5]\d)–([01]\d|2[0-3]):([0-5]\d)$/.exec(window)
 if(!m||Number(m[3])-Number(m[1])!==3||m[2]!==m[4])return ''
 return Number(m[1])<12?'morning':'afternoon'
}
export function updateDue(j,now=Date.now()){
 return !!period(j.window)&&dayAt(now/1000,1)===j.day&&Number(hourUK.format(now))>=12
}
export function timingNote(j,day,now=Date.now()){
 if(j.day<=day||updateDue(j,now))return 'We’ll update you separately with the latest collection details.'
 return 'We’ll send you a three-hour collection window the afternoon or evening before your move.'
}
export function windowMessage(j,now=Date.now()){
 if(!updateDue(j,now))return ''
 return 'Your collection window for tomorrow is '+j.window+' UK time. We’ll deliver the same day and let you know 30 minutes before we arrive.'
}
export function bookingAnswer(j,now){
 const date=new Date(j.day+'T12:00:00Z').toLocaleDateString('en-GB',{dateStyle:'long',timeZone:'Europe/London'})
 return windowMessage(j,now)||'Your collection is planned for the '+period(j.window)+' of '+date+', with delivery the same day. '+timingNote(j,dayAt(now/1000),now)
}
export function clockTime(text){
 const s=String(text).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632))
 return /\b\d{1,2}:\d{2}\b|\b\d{1,2}(?:\.\d{2})?\s*(?:[ap]\.?m\.?\b|o’clock|o'clock)|\b\d{1,2}\s*–\s*\d{1,2}\b|\b(?:between|from)\s+\d{1,2}\s+(?:and|to)\s+\d{1,2}\b|الساعة\s*\d/i.test(s)
}
