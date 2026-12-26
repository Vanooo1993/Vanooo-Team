import {createHmac,timingSafeEqual} from 'node:crypto'
export function calendar(db,c){
 db.exec('CREATE TABLE IF NOT EXISTS calendar21(id INTEGER PRIMARY KEY,at INTEGER,data TEXT)')
 const secret=createHmac('sha256',c.APP_SECRET||'').update('busy-only-v21').digest('hex')
 function view(){
 const r=db.prepare('SELECT * FROM calendar21 WHERE id=1').get()
 return r?{...JSON.parse(r.data),at:r.at,fresh:Date.now()-r.at<12*60000}:{fresh:false}
 }
 async function receive(req,send){
 if(!c.APP_SECRET||req.method!=='POST')return send(403,{})
 let raw='';req.setEncoding('utf8')
 for await(const chunk of req){raw+=chunk;if(raw.length>400000)return send(413,{})}
 const sig=Buffer.from(String(req.headers['x-team-signature']||''),'hex')
 if(sig.length!==32||!timingSafeEqual(sig,createHmac('sha256',secret).update(raw).digest()))return send(403,{})
 try{
 const {at,start,end,busy}=JSON.parse(raw)
 if(!Number.isSafeInteger(at)||Math.abs(Date.now()-at)>300000||![start,end].every(t=>/^20\d\d-\d\d-\d\d$/.test(t))||start>=end||!Array.isArray(busy)||busy.some(a=>!Array.isArray(a)||a.length!==3||!['Transit','Luton'].includes(a[0])||!a.slice(1).every(v=>typeof v==='string'&&/^20\d\d-\d\d-\d\dT\d\d:\d\d$/.test(v))||a[1]>=a[2]))throw Error()
 db.prepare('INSERT INTO calendar21 VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET at=excluded.at,data=excluded.data WHERE excluded.at>at').run(at,JSON.stringify({start,end,busy}))
 return send(200,{ok:true})
 }catch{return send(400,{})}
 }
 const script=()=>`function syncVanooo() {
 const zone='Europe/London', fmt=d=>Utilities.formatDate(d,zone,"yyyy-MM-dd'T'HH:mm")
 const from=new Date(Date.now()-86400000),to=new Date(Date.now()+185*86400000)
 const at=Date.now(),busy=[]
 for(const [van,id] of [['Transit','__PRIVATE_CALENDAR_A__'],['Luton','__PRIVATE_CALENDAR_B__']]){
 const cal=CalendarApp.getCalendarById(id)
 if(!cal)throw Error('Missing calendar '+van)
 for(const event of cal.getEvents(from,to)){
 if(event.getTransparency()===CalendarApp.EventTransparency.TRANSPARENT)continue
 const a=fmt(event.getStartTime()),b=fmt(event.getEndTime())
 if(b>a)busy.push([van,a,b])
 }
 }
 const payload=JSON.stringify({at,start:fmt(new Date()).slice(0,10),end:fmt(to).slice(0,10),busy})
 const signature=Utilities.computeHmacSha256Signature(payload,'${secret}').map(x=>('0'+(x&255).toString(16)).slice(-2)).join('')
 UrlFetchApp.fetch('https://pristine-blueviolet-manatee-98.hostingersite.com/control/calendar-in',{method:'post',contentType:'application/json',payload,headers:{'X-Team-Signature':signature},followRedirects:false})
}
function startVanooo(){
 syncVanooo()
 if(!ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==='syncVanooo'))ScriptApp.newTrigger('syncVanooo').timeBased().everyMinutes(5).create()
}`
 return {view,receive,script}
}
