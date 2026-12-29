import {dayAt,display} from './dates.js'
export function schedule(db,sync){
 return ()=>{
 const cal=sync.view()
 if(!cal.fresh)return null
 const busy=cal.busy.slice()
 for(const {details} of db.prepare('SELECT details FROM trips WHERE day>=?').all(cal.start)){
 const j=JSON.parse(details)
 busy.push([j.van,j.day+'T'+j.start,j.day+'T'+j.end])
 }
 return {...cal,busy}
 }
}
export function openings(get,ctx,result,now=Date.now()){
 if(!get||result.packageComparison)return result
 const {body,receivedUK,relativeMoveDate}=ctx.incoming
 const ar=/[ء-ي]/.test(body),t=body.toLowerCase()
 const week=/\bnext week\b|(?:الأسبوع|الاسبوع|اسبوع) (?:الجاي|القادم|المقبل)/.test(t)
 const specific=/\b(mon|tues?|wed|thu(?:rs)?|fri|sat|sun)(?:day|nesday)?\b|\d{1,2}[\/.-]\d|(?:الاثنين|الثلاثاء|الأربعاء|الخميس|الجمعة|السبت|الأحد)/i.test(t)
 const asks=/availab|free (?:on|for|to|next)|any (?:slots|space|dates)|can you (?:do|move|fit)|متاح|فاضي|توافر|عندكم وقت|متوفر/.test(t)
 const follow=/which (?:move )?(?:day|date)|when .*mov|أي يوم|شو التاريخ/i.test(ctx.history?.at(-1)?.sent||'')
 if(!asks&&!follow&&!(week&&/mov|removal|نقل/.test(t))||/cancel|complaint|refund|already booked|reschedul|do not contact|stop messaging|إلغاء|شكوى/.test(t))return result
 const day=receivedUK,sec=Date.parse(day+'T12:00:00Z')/1000
 const offset=8-(new Date(sec*1000).getUTCDay()||7)
 let date=relativeMoveDate||result.record.dateISO
 if(week&&specific&&(!date||date<dayAt(sec,offset)||date>dayAt(sec,offset+6)))date=''
 const days=week&&!specific?Array.from({length:7},(_,i)=>dayAt(sec,offset+i)):date?[date]:[]
 if(!days.length)return {...result,text:ar?'لأي يوم بدك نتأكد من التوفر؟':'Which date would you like me to check?'}
 const cal=get()
 const fail=text=>({...result,review:true,text})
 if(!cal?.fresh||days.some(d=>d<cal.start||d>=cal.end||d<day||!Number.isFinite(Date.parse(d))))return fail(ar?'ما قدرت أتأكد من التوفر لهالتاريخ. لازم الفريق يتأكد.':'I can’t confirm availability for those dates right now. Our team will need to check.')
 const options=[]
 const uk=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',hour:'2-digit',minute:'2-digit'}).format(now)
 for(const d of days){
 const label=display(d,ar)
 for(const v of ['Transit','Luton']){
 let a=d+'T'+(d===dayAt(now/1000)&&uk>'07:00'?uk:'07:00'),end=d+'T18:00'
 const gap=b=>{if(Date.parse(b+'Z')-Date.parse(a+'Z')>=10800000)options.push({label,v,a:a.slice(-5),b:new Date(Date.parse(a+'Z')+10800000).toISOString().slice(11,16),full:a.endsWith('07:00')&&b===end})}
 for(const [van,b,c] of cal.busy.filter(x=>x[0]===v&&x[2]>a&&x[1]<end).sort((x,y)=>x[1].localeCompare(y[1]))){
 if(b>a)gap(b)
 if(c>a)a=c
 }
 gap(end)
 }
 }
 const both=[...new Set(options.filter(x=>x.full&&options.some(y=>y.full&&y.v!==x.v&&y.label===x.label)).map(x=>x.label))]
 const heard=both.length?both.join(ar?'، ':', '):[...new Set(options.map(x=>x.label+' '+(x.a<'12:00'?(ar?'صباحاً':'morning'):(ar?'بعد الظهر':'afternoon'))))].slice(0,5).join(ar?'، ':', ')
 if(!heard)return fail(ar?'تأكدت من التوفر. ما في وقت مناسب بهاليوم. بيناسبك يوم تاني؟':'I’ve checked availability. We don’t have a suitable opening that day. Would another day work?')
 const question=days.length>1?(ar?'أي يوم بناسبك؟':'Which day works for you?'):!result.record.pickup||!result.record.dropoff?(ar?'شو رمزي البريد للاستلام والتسليم؟':'What are the collection and delivery postcodes?'):(ar?'بتفضّل الصبح أو بعد الظهر؟':'Would morning or afternoon suit you?')
 const text=ar?'تأكدت من التوفر. '+(both.length?'عنا سيارتين متاحتين خلال النهار يوم ':'عنا توفر في الأوقات التالية: ')+heard+'. التأكيد حسب حجم النقلة والطريق وتوفر الفريق. '+question:'I’ve checked availability. '+(both.length?'We’ve got two vans available during the day on ':'We have openings on ')+heard+'. We’ll confirm once we check the load, travel time and crew. '+question
 return {...result,text}
}
