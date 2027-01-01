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
 const {at,start,end,busy,entries,incomplete}=JSON.parse(raw)
 if(!Number.isSafeInteger(at)||Math.abs(Date.now()-at)>300000||![start,end].every(t=>/^20\d\d-\d\d-\d\d$/.test(t))||start>=end||!Array.isArray(busy)||busy.some(a=>!Array.isArray(a)||a.length!==3||!['Transit','Luton'].includes(a[0])||!a.slice(1).every(v=>typeof v==='string'&&/^20\d\d-\d\d-\d\dT\d\d:\d\d$/.test(v))||a[1]>=a[2]))throw Error()
 db.prepare('INSERT INTO calendar21 VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET at=excluded.at,data=excluded.data WHERE excluded.at>at').run(at,JSON.stringify({start,end,busy}))
 if(Array.isArray(entries)&&entries.every(validEntry)){
  db.prepare('INSERT INTO calendar21 VALUES(2,?,?) ON CONFLICT(id) DO UPDATE SET at=excluded.at,data=excluded.data WHERE excluded.at>at').run(at,JSON.stringify({entries,incomplete:!!incomplete,end}))
 }
 return send(200,{ok:true})
 }catch{return send(400,{})}
 }
 const script=()=>`function syncVanooo() {
 const zone='Europe/London', fmt=d=>Utilities.formatDate(d,zone,"yyyy-MM-dd'T'HH:mm")
 const from=new Date(Date.now()-86400000),to=new Date(Date.now()+185*86400000)
 const at=Date.now(),busy=[],entries=[]
 let incomplete=false
 for(const [van,id] of [['Transit','__PRIVATE_CALENDAR_A__'],['Luton','__PRIVATE_CALENDAR_B__']]){
 const cal=CalendarApp.getCalendarById(id)
 if(!cal)throw Error('Missing calendar '+van)
 for(const event of cal.getEvents(from,to)){
 const a=fmt(event.getStartTime()),b=fmt(event.getEndTime())
 if(b<=a)continue
 if(event.getTransparency()!==CalendarApp.EventTransparency.TRANSPARENT)busy.push([van,a,b])
 try{
 if(event.getVisibility()===CalendarApp.Visibility.PRIVATE||event.getVisibility()===CalendarApp.Visibility.CONFIDENTIAL)continue
 const title=event.getTitle().trim().slice(0,240)
 if(!title||/^(?:private|personal|returning home|travel home|busy|unavailable|blocked|day off|holiday|maintenance|out of office)\\b|\\b(?:cancelled|canceled)\\b/i.test(title))continue
 const move=/\\b(?:collect(?:ion)?|deliver(?:y)?|pick[ -]?up|drop[ -]?off|mov(?:e|ing)|removals?|booking|booked|van|transit|luton|packing|storage|job|anyvan|shiply|load(?:ing)?|unload(?:ing)?)\\b/i.test(title)
 const place=String(event.getLocation()||'').slice(0,300)
 if(!move&&!place&&event.isRecurringEvent())continue
 const ref=String(event.getDescription()||'').match(/\\/control\\/moves#(?:inventory|sign|quote)-([a-f0-9-]{36,48})\\b/i)
 entries.push([van,a,b,title,place,ref?ref[1]:'',event.isAllDayEvent()])
 }catch(err){incomplete=true}
 }
 }
 const data={at,start:fmt(new Date()).slice(0,10),end:fmt(to).slice(0,10),busy}
 let payload=JSON.stringify({...data,entries,incomplete})
 if(payload.length>390000)payload=JSON.stringify(data)
 const signature=Utilities.computeHmacSha256Signature(payload,'${secret}').map(x=>('0'+(x&255).toString(16)).slice(-2)).join('')
 UrlFetchApp.fetch('https://pristine-blueviolet-manatee-98.hostingersite.com/control/calendar-in',{method:'post',contentType:'application/json',payload,headers:{'X-Team-Signature':signature},followRedirects:false})
}
function startVanooo(){
 syncVanooo()
 if(!ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==='syncVanooo'))ScriptApp.newTrigger('syncVanooo').timeBased().everyMinutes(5).create()
}`
 function upcoming(day,jobs){
  const row=db.prepare('SELECT * FROM calendar21 WHERE id=2').get()
  if(!row)return null
  const {entries,incomplete,end}=JSON.parse(row.data)
  return {at:row.at,end,incomplete,fresh:Date.now()-row.at<720000,items:calendarJobs(entries,day,jobs)}
 }
 return {view,receive,script,upcoming}
}

function validEntry(e){
 if(!Array.isArray(e)||e.length!==7)return false
 const [van,a,b,title,place,ref,allDay]=e
 return ['Transit','Luton'].includes(van)&&[a,b].every(t=>typeof t==='string'&&/^20\d\d-\d\d-\d\dT\d\d:\d\d$/.test(t))&&b>a&&
  typeof title==='string'&&title.length>0&&title.length<=240&&typeof place==='string'&&place.length<=300&&
  typeof ref==='string'&&(!ref||/^[a-f0-9-]{36,48}$/i.test(ref))&&typeof allDay==='boolean'
}

// Keep Google entries outside trips, billing and driver actions. Never join by time alone.
export function calendarJobs(entries,today,jobs){
 const linked=new Set(jobs.flatMap(j=>[j.id,j.requestId]).filter(Boolean))
 const rows=[],pairs=new Map(),byRef=new Map()
 const norm=s=>s.toLowerCase().replace(/\s+/g,' ').trim()
 for(const [van,a,b,title,place,ref,allDay] of entries.slice().sort((x,y)=>x[1].localeCompare(y[1]))){
  const day=a.slice(0,10),start=a.slice(11),end=b.slice(11)
  if(/^(private|personal)\b/i.test(title.trim())||b<=today+'T00:00'||(ref&&linked.has(ref)))continue
  if(!ref&&jobs.some(j=>j.van===van&&j.day===day&&j.events?.some(e=>e.start===start&&norm(e.title||'')===norm(title))))continue
  const stop={title,place,when:allDay?'All day':start+'–'+(b.startsWith(day)?'':b.slice(0,10)+' ')+end}
  const row={calendarOnly:true,van,day,start,stops:[stop]}
  if(ref){
   const key=van+day+ref
   if(byRef.has(key)){byRef.get(key).stops.push(stop);continue}
   byRef.set(key,row)
  }else{
   const leg=norm(title).match(/^(.*?)\b(collect(?:ion)?|pick[ -]?up|deliver(?:y)?|drop[ -]?off)\b/)
   const name=leg?.[1].replace(/[\s:–-]+$/,'')
   if(name&&!/^(transit|luton|van)$/.test(name)){
    const key=van+day+name
    if(!pairs.has(key))pairs.set(key,{pick:[],drop:[]})
    pairs.get(key)[leg[2].startsWith('d')?'drop':'pick'].push(row)
   }
  }
  rows.push(row)
 }
 const merged=new Set()
 for(const {pick,drop} of pairs.values()){
  if(pick.length===1&&drop.length===1&&pick[0].start<=drop[0].start){
   pick[0].stops.push(...drop[0].stops)
   merged.add(drop[0])
  }
 }
 return rows.filter(r=>!merged.has(r))
}
