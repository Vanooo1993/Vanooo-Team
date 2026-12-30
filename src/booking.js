import {formURL} from './signature.js'
import {capacities} from './load-plan.js'
import {confirmation,savedPDF} from './driver.js'
import {randomUUID,createHash} from 'node:crypto'
const dateOK=s=>/^20\d\d-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s
const postcode=s=>s.toUpperCase().match(/\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/)?.[0]
const gb=n=>'£'+(n/100).toFixed(2)
const time=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')
const round=n=>Math.ceil(n/15)*15
const digest=s=>createHash('sha256').update(JSON.stringify(s)).digest('hex')
export function build(x,day,cal,booked,checking=false){
 const j={}
 for(const k of ['name','phone','from','to','day','start','van','driver','tier','invoice','crew','inventory','items','sign','depositDate','method']){
 if(checking&&['depositDate','items','sign'].includes(k))continue
 if(k==="sign" &&x[k]===""){j.sign="";continue}
 const s=k==='inventory'&&typeof x[k]==='string'?x[k].replace(/[\r\n]+/g,', '):x[k]
 if(typeof s!=='string'||s.length>(k==='inventory'?1100:300)||/[\x00-\x1f]/.test(s)||!s.trim())throw Error('Check '+k+'.')
 j[k]=s.trim()
 }
 j.phone=j.phone.replace(/^\+/,'')
 if(!/^\d{8,15}$/.test(j.phone)||!dateOK(j.day)||j.day<day||!checking&&(!dateOK(j.depositDate)||j.depositDate>day)||!['Transit','Luton'].includes(j.van)||!['__PRIVATE_LABEL_1__','__PRIVATE_LABEL_0__'].includes(j.driver)||!['Standard','Affordable'].includes(j.tier)||!/^\d$/.test(j.crew)||!['Cash','Bank','Card','Unspecified'].includes(j.method)||![j.sign,j.items].filter(Boolean).every(s=>/^https:\/\/[^\s<>"]+$/i.test(s))||[j.name,j.invoice,j.inventory].some(s=>/^[=+@-]/.test(s)))throw Error('Check the booking details and verified links.')
 if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(j.start))throw Error('Check departure.')
 const pc=[postcode(j.from),postcode(j.to)]
 if(!pc.every(Boolean))throw Error('Finish each address with its UK postcode.')
 const num=(k,min,max)=>{const n=Number(x[k]);if(!String(x[k]??'').trim()||!Number.isInteger(n)||n<min||n>max)throw Error('Check '+k+'.');return n}
 for(const k of ['total','paid','deposit']){
 if(checking&&k==='paid')continue
 if(!/^\d{1,6}(\.\d\d?)?$/.test(String(x[k])))throw Error('Check '+k+'.')
 j[k]=Math.round(Number(x[k])*100)
 }
 if(!j.total||!j.deposit||j.deposit>j.total||!checking&&(j.paid<j.deposit||j.paid>j.total))throw Error('Verify the agreed deposit and payments first.')
 const volume=Number(x.volume),capacity=capacities[j.van]
 if(!Number.isFinite(volume)||volume<=0||volume>capacity*2)throw Error('Check capacity. Split larger runs for review.')
 const trips=volume>capacity?2:1
 if(trips===2&&!(Number(x.back)>0))throw Error(j.van+' allows '+capacity+' m³ per trip. '+(volume<=capacities.Luton?'Choose Luton or enter the return drive between two trips.':'Enter the return drive between two trips.'))
 const pickup=num('pickup',0,120),out=num('out',1,720),drive=num('drive',1,720),home=num('home',1,720),back=trips===2?num('back',1,720):0
 const extra=num('extra',0,600),stairs=num('stairs',0,10)
 let at=+j.start.slice(0,2)*60 + +j.start.slice(-2)
 const events=[],warnings=[]
 if(trips===2)warnings.push('Two trips required. Check the return drive, team and price before approval.')
 const event=(kind,min,i,handling=0)=>{
 const a=time(at);at+=min
 if(at>=1440)throw Error('Overnight run. Split and review manually.')
 const ret=kind==='Returning Home',d=kind==='Delivery'?1:0
 events.push({kind,start:a,end:time(at),handling,title:ret?kind:[j.van,j.name,kind,trips>1?i+1:'',j.tier,'('+j.crew+'-people)'].filter(Boolean).join(' '),location:ret?'__PRIVATE_LABEL_9__':pc[d],address:ret?'':(d?j.to:j.from).slice(0,-pc[d].length).replace(/[, ]+$/,''),colour:ret?'8':j.tier==='Affordable'?'#795548':''})
 }
 j.arrival=time(at+pickup+out)
 const earliest=Math.max(420,Math.floor((at+pickup+out)/30)*30)
 if(earliest+180>=1440)throw Error('Review late arrival manually.')
 j.window=time(earliest)+'–'+time(earliest+180)
 for(let i=0;i<trips;i++){
 const size=Math.min(capacity,volume-i*capacity),load=Math.max(30,Math.round(size*12/30)*30)+60*stairs
 event('Collection',round(i?back:out+pickup)+load+(i?0:round(extra)),i,load)
 event('Delivery',round(drive)+load/2,i,load/2)
 }
 j.drop=events[0].end;j.deliveryEnd=time(at)
 event('Returning Home',round(home),0)
 j.end=time(at);j.events=events;j.volume=volume
 const overlap=(a,b)=>a<j.day+'T'+j.end&&b>j.day+'T'+j.start
 if(!cal?.fresh||cal.start>j.day||cal.end<=j.day)throw Error('A fresh calendar check covering this date is required.')
 const available=['Transit','Luton'].filter(v=>!cal.busy.some(([van,a,b])=>v===van&&overlap(a,b))&&!booked.some(p=>p.van===v&&p.start<j.end&&p.end>j.start))
 if(!available.includes(j.van))throw Error('Van busy including return. '+(available.join(' ')||'Neither van')+' has no recorded overlap. Check capacity.')
 if(booked.some(p=>p.driver===j.driver&&p.start<j.end&&p.end>j.start))throw Error('Driver already booked.')
 if(checking)return {j,available,warnings,signature:digest(j)}
 j.message=confirmation(j,day)
 return {j,available,warnings,signature:digest(j)}
}
export function booking(db,c,ops){
 db.exec('CREATE TABLE IF NOT EXISTS bookings22 (id TEXT PRIMARY KEY, reference TEXT UNIQUE, state TEXT,created INTEGER)')
 return (x,u,day,send,desk=c.inbox?.bookings)=>{
 const error=message=>send(400,{message})
 const cal=c.sync?.view()
 try{
 if(x.action==='requestClose'){desk.close(x,u);return send(200,{})}
 if(x.action==='requestLoad'){
  const {r,form,q}=desk.load(x)
  return send(200,{form,approved:!!r.plan,dispatch:r.dispatch,access:q?.access||r.access,extras:q?.extras||r.extras,reported:r.reported})
 }
 const checking=['requestPreview','requestApprove'].includes(x.action)
 db.exec('BEGIN IMMEDIATE')
 const jobs=db.prepare('SELECT details FROM trips WHERE day=?').all(String(x.day)).map(r=>JSON.parse(r.details))
 const p=build(x,day,cal,jobs,checking),j=p.j
 if(db.prepare("SELECT id FROM work WHERE lower(json_extract(data,'$.invoice'))=lower(?)").get(j.invoice))throw Error('Invoice already recorded.')
 if(checking){
  const {r}=desk.load(x)
  if(x.action==='requestPreview'){
   // Check the same constraints as approval without writing a plan.
   if(r.quick&&!r.plan)desk.approve({...x,signature:p.signature},u,j,true)
   db.exec('ROLLBACK');return send(200,p)
  }
  if(x.signature!==p.signature)throw Error('The plan changed. Check the schedule again.')
  const result=desk.approve(x,u,j)
  db.exec('COMMIT')
  return send(200,result)
 }
 if(x.requestId){
  desk.validate(x,j)
  j.message=confirmation(j,day)
  p.signature=digest(j)
 }
 if(x.action==='preview22'){db.exec('ROLLBACK');return send(200,p)}
 if(x.action!=='confirm22'||x.signature!==p.signature||x.verified!==true)throw Error('Preview again and confirm the exact details.')
 const id=randomUUID(),at=Date.now(),by=u.name
 const existing=x.caseId&&db.prepare('SELECT * FROM cases21 WHERE id=?').get(String(x.caseId))
 const prev=existing&&JSON.parse(existing.data)
 if(x.caseId&&(!prev||prev.phone!==j.phone||prev.job||existing.rev!==x.rev))throw Error('Customer changed. Refresh before confirming.')
 j.by=by
 j.sign=formURL(j,id)
 let pdf
 if(j.quoteId)try{pdf=desk.snapshot(j.quoteId,j.quoteRev)?.file?.(j.tier)||savedPDF(db,j)}catch{}
 const w={...j,form:j.sign,signed:false,done:false,at,history:[{at,by,total:j.total,paid:j.paid,deposit:j.deposit,invoice:j.invoice}]}
 const caseId=x.caseId||randomUUID()
 db.prepare("INSERT INTO trips(id,day,details,until,notices) VALUES(?,?,?,0,?)").run(id,j.day,JSON.stringify(j),JSON.stringify({pdf}))
 db.prepare('INSERT INTO work VALUES(?,1,?)').run(id,JSON.stringify(w))
 db.prepare('INSERT OR REPLACE INTO cases21 VALUES(?,?,?)').run(caseId,(existing?.rev||0)+1,JSON.stringify({...prev,name:j.name,phone:j.phone,date:j.day,stage:'Confirmed',job:id,inventory:j.items,media:prev?.media||'',quote:prev?.quote||'',at,by}))
 db.prepare('INSERT INTO journal21(ref,at,actor,kind,note) VALUES(?,?,?,?,?)').run(caseId,at,by,'Confirmed',j.invoice)
 db.prepare('INSERT INTO bookings22 VALUES(?,?,?,?)').run(id,j.invoice.toLowerCase(),'Team only',at)
 ops.close(j.phone,'Booked')
 db.exec('COMMIT')
 return send(201,{id,message:'Booked in Team. Review the Google, invoice and customer steps below.'})
 }catch(e){if(db.isTransaction)db.exec('ROLLBACK');return error(e.code?'Could not save. Refresh and check the invoice.':e.message)}
 }
}
