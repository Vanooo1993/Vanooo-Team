import {formURL} from './signature.js'
import {full,movesURL} from './driver.js'
import {createHash,createHmac,timingSafeEqual} from 'node:crypto'
import {readFileSync} from 'node:fs'
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
export function approvals(db,c,sync){
 db.exec('CREATE TABLE IF NOT EXISTS exports23(id TEXT PRIMARY KEY,state TEXT,actor TEXT,at INTEGER,hash TEXT);CREATE TABLE IF NOT EXISTS nonce23(n TEXT PRIMARY KEY,at INTEGER)')
 const key=createHmac('sha256',c.APP_SECRET||'').update('approved-bookings-23').digest('hex')
 const one=(sql,...a)=>db.prepare(sql).get(...a),run=(sql,...a)=>db.prepare(sql).run(...a)
 const status=id=>one('SELECT state,actor,at FROM exports23 WHERE id=?',id)
 function pack(id,sheetOnly=false){
 const t=one('SELECT details FROM trips JOIN bookings22 USING(id) WHERE id=?',id),w=one('SELECT data FROM work WHERE id=?',id)
 if(!t||!w)throw Error('Use Confirm a booking first.')
 const j=JSON.parse(t.details),data=JSON.parse(w.data),cal=sync.view()
 if(!sheetOnly&&(!cal.fresh||j.day<cal.start||j.day>=cal.end||cal.busy.some(([van,a,b])=>van===j.van&&a<j.day+'T'+j.end&&b>j.day+'T'+j.start)))throw Error('Check fresh availability and any conflicting calendar entries.')
 if(data.done||!j.sign||['name','invoice','total','paid','deposit','depositDate','phone'].some(k=>data[k]!==j[k]))throw Error('Review changed job details or signing link.')
 const month=new Date(j.day).toLocaleDateString('en-GB',{month:'short',year:'2-digit',timeZone:'UTC'})
 const events=j.events.map(e=>{
  if(e.kind==='Returning Home')return {...e,description:''}
  const location=full(e.kind==='Collection'?j.from:j.to)
  const anchor=(url,label)=>'<a href="'+esc(url).replaceAll('"','&quot;')+'">'+esc(label)+'</a>'
  const key=encodeURIComponent(j.requestId||id)
  const details=[esc(location),anchor(formURL(j,id),'Job Confirmation Form – Customer signature'),
   esc(j.name+' · +'+j.phone),esc('£'+(j.total/100).toFixed(2)+' · £'+((j.total-j.paid)/100).toFixed(2)+' remaining'+(j.method==='Unspecified'?'':' · '+j.method)),
   e.kind==='Collection'&&anchor(movesURL+'#inventory-'+key,'Inventory checklist'),e.kind==='Collection'&&!j.requestId&&j.items&&anchor(j.items,'Original inventory'),
   j.quoteId&&anchor(movesURL+'#quote-'+key,j.tier+' quotation PDF'),
   anchor(movesURL+'?review=qr','Show Google review QR code after delivery')]
  return {...e,location,description:details.filter(Boolean).join('<br><br>')}
 })
 const row=[j.day,'Private',j.invoice,j.name,'WhatsApp','From '+j.events[0].location+' to '+j.events[1].location+'\nItems: '+j.inventory,Number(j.crew),'','',j.depositDate,j.deposit/100,'',j.total/100,j.paid/100]
 return {day:j.day,van:j.van,start:j.start,end:j.end,invoice:j.invoice,depositDate:j.depositDate,month,events,row,tier:j.tier}
 }
 const connected=()=>!!one('SELECT n FROM nonce23 WHERE at>?',Date.now()-720000)
 const removalOnline=()=>!!one("SELECT n FROM nonce23 WHERE n='removal:ready' AND at>?",Date.now()-900000)
 function snapshotFor(id){
  const trip=one('SELECT id,day,details,notices FROM trips WHERE id=?',id)
  if(!trip)throw Error('Job no longer available.')
  const j=JSON.parse(trip.details),work=one('SELECT * FROM work WHERE id=?',id)
  const exported=one('SELECT * FROM exports23 WHERE id=?',id)
  if(exported?.state==='Processing')throw Error('Google is processing this booking. Wait for it to finish.')
  if(one('SELECT id FROM trips WHERE id=? AND until>?',id,Date.now()))throw Error('Stop live GPS sharing before removing this job.')
  const cases=db.prepare("SELECT * FROM cases21 WHERE json_extract(data,'$.job')=?").all(id)
  const cost=one('SELECT * FROM cost21 WHERE id=?',id)
  const booking=one('SELECT * FROM bookings22 WHERE id=?',id)
  const events=j.events||['Collection','Delivery'].map((kind,i)=>({kind,title:j.van+' '+j.name+' '+kind+' ('+j.crew+'-people) · '+j.tier,start:i?j.drop:j.start,end:i?j.end:j.drop}))
  const job={name:j.name,day:j.day,van:j.van,invoice:j.invoice||JSON.parse(work?.data||'{}').invoice||'',start:j.start,end:j.end,
   month:new Date(j.day).toLocaleDateString('en-GB',{month:'short',year:'2-digit',timeZone:'UTC'}),
   events:events.map(({kind,title,start,end})=>({kind,title,start,end})),sign:j.sign||'',phone:j.phone,
   route:j.from+' → '+j.to,expected:exported?.state==='Google saved',linked:!!j.events}
  return {trip,work,cases,cost,booking,exported,job}
 }
 function remove(x,u,send){
  if(!u.name||typeof x.id!=='string')return send(403,{})
  const id=x.id
  if(!removalOnline())throw Error('Google removal connection offline. Nothing has been deleted.')
  if(x.action==='writerDeletePreview'){
   const snapshot=snapshotFor(id)
   return send(200,{job:snapshot.job,hash:digest(snapshot)})
  }
  if(x.action!=='writerDelete'||x.confirm!==true)return send(400,{})
  db.exec('BEGIN IMMEDIATE')
  try{
   const snapshot=snapshotFor(id),at=Date.now()
   if(!x.hash||digest(snapshot)!==x.hash)throw Error('Job changed. Check the details again.')
   const archive=c.archiveJob(id)
   archive.save({snapshot,by:u.name,at})
   if(digest(archive.load().snapshot)!==x.hash)throw Error('Backup failed.')
   const j=JSON.parse(snapshot.trip.details)
   run("INSERT OR REPLACE INTO exports23 VALUES(?,'Removal queued',?,?,?)",id,u.name,at,JSON.stringify({requestId:j.requestId||'',hash:x.hash}))
   for(const r of snapshot.cases){
    const item=JSON.parse(r.data)
    run('UPDATE cases21 SET data=?,rev=rev+1 WHERE id=?',JSON.stringify({...item,job:'',date:'',stage:'Closed',by:u.name,at}),r.id)
    run("INSERT INTO journal21(ref,at,actor,kind,note) VALUES(?,?,?,'Job removed',?)",r.id,at,u.name,snapshot.job.invoice)
   }
   for(const table of ['trips','work','cost21'])run('DELETE FROM '+table+' WHERE id=?',id)
   run("UPDATE bookings22 SET state='Removed' WHERE id=?",id)
   db.exec('COMMIT')
   return send(200,{ok:true})
  }catch(err){if(db.isTransaction)db.exec('ROLLBACK');throw err}
 }
 function removals(){
  return db.prepare("SELECT id,state,at,actor FROM exports23 WHERE state LIKE 'Removal %' ORDER BY at DESC").all().map(r=>{
   try{
    const {name,day,van,invoice}=c.archiveJob(r.id).load().snapshot.job
    const info=JSON.parse(one('SELECT hash FROM exports23 WHERE id=?',r.id).hash)
    return {...r,name,day,van,invoice,calendar:info.calendar,sheet:info.sheet}
   }catch{return {...r,name:'Check private backup'}}
  })
 }
 function action(x,u,send){
 try{
 if(x.action.startsWith('writerDelete'))return remove(x,u,send)
 if(x.action==='writerRetryRemoval'&&u.name&&x.confirm===true&&removalOnline()){
  if(!run("UPDATE exports23 SET state='Removal queued',at=?,actor=? WHERE id=? AND state='Removal needs review'",Date.now(),u.name,String(x.id)).changes)throw Error('Refresh Moves.')
  return send(200,{ok:true})
 }
 if(x.action==='writerSetup'&&u.admin&&c.APP_SECRET)return send(200,{code:readFileSync(new URL('./writer.gs',import.meta.url),'utf8').replace('WRITER_KEY',key)})
 if(x.action==='writerRemovalUpdate'&&u.admin)return send(200,{code:readFileSync(new URL('./removals.gs',import.meta.url),'utf8')})
 if(x.action==='writerHealth')return send(200,{connected:connected(),removalConnected:removalOnline()})
 if(x.action==='writerUpdate'&&u.admin){
  const code=readFileSync(new URL('./writer.gs',import.meta.url),'utf8')
  return send(200,{code:code.slice(code.indexOf('function approvedMoves(){'))})
 }
 const id=String(x.id)
 if(x.action==='writerRepair'){
  if(!u.admin||!u.name||!connected())throw Error('Owner access and an active Google connection are required.')
  const r=status(id),job=pack(id,true)
  if(!r||!(r.state.startsWith('Sheet check - ')||r.state==='Events created · check sheet'||r.state==='Processing'&&Date.now()-r.at>900000)||x.invoice!==job.invoice)throw Error('Check the job and current Google status.')
  if(!run("UPDATE exports23 SET state='Sheet queued',actor=?,at=?,hash=? WHERE id=? AND state=?",u.name,Date.now(),digest(job),id,r.state).changes)throw Error('Refresh Moves.')
  return send(200,{ok:true})
 }
 const job=pack(id),hash=digest(job)
 if(status(id))throw Error('Already submitted. Check status before any manual action.')
 if(x.action==='writerPreview')return send(200,{job,hash,connected:connected()})
 if(x.action!=='writerApprove'||x.approve!==true||hash!==x.hash||!u.name||!connected())throw Error('Refresh preview and verify the Google connection.')
 run('INSERT INTO exports23 VALUES(?,?,?,?,?)',id,'Approved',u.name,Date.now(),hash)
 return send(200,{ok:true})
 }catch(e){return send(409,{message:e.code?'Refresh the job.':e.message})}
 }
 async function receive(req,send){
 if(req.method!=='POST'||!c.APP_SECRET)return send(403,{})
 const chunks=[];let size=0
 for await(const part of req){const b=Buffer.from(part);size+=b.length;if(size>1500)return send(413,{});chunks.push(b)}
 const raw=Buffer.concat(chunks).toString('utf8')
 const sig=Buffer.from(String(req.headers['x-approval']||''),'hex')
 if(sig.length!==32||!timingSafeEqual(sig,createHmac('sha256',key).update(raw).digest()))return send(403,{})
 try{
 const {op,id,nonce,at,stage}=JSON.parse(raw),now=Date.now()
 if(!Number.isSafeInteger(at)||Math.abs(at-now)>90000||typeof nonce!=='string'||nonce.length<20)return send(403,{})
 run('DELETE FROM nonce23 WHERE at<?',now-3600000)
 run('INSERT INTO nonce23 VALUES(?,?)',nonce,at)
 if(op==='removals'){
  run("INSERT OR REPLACE INTO nonce23 VALUES('removal:ready',?)",now)
  const r=one("SELECT * FROM exports23 WHERE state='Removal queued' OR (state='Removal processing' AND at<?) ORDER BY at LIMIT 1",now-900000)
  if(!r)return send(200,{ok:false})
  const {snapshot}=c.archiveJob(r.id).load(),hash=JSON.parse(r.hash).hash
  if(!snapshot||digest(snapshot)!==hash||one('SELECT id FROM trips WHERE id=?',r.id))return send(409,{})
  if(!run("UPDATE exports23 SET state='Removal processing',at=? WHERE id=? AND at=? AND state=?",now,r.id,r.at,r.state).changes)return send(200,{ok:false})
  // Older exports used the request reference on both the inventory and quote links.
  const details=JSON.parse(snapshot.trip.details)
  const job={...snapshot.job,reference:details.requestId||r.id}
  return send(200,{id:r.id,job,lease:now})
 }
 if(op==='removed'){
  const {lease,calendar,sheet}=JSON.parse(raw)
  const current=one("SELECT hash FROM exports23 WHERE id=? AND state='Removal processing' AND at=?",id,lease)
  if(!current)return send(200,{ok:false})
  const info=JSON.parse(current.hash)
  const valid=v=>['removed','absent','review'].includes(v)?v:'review'
  info.calendar=valid(calendar);info.sheet=valid(sheet)
  const complete=stage==='verified'&&info.calendar!=='review'&&info.sheet!=='review'
  run("UPDATE exports23 SET state=?,hash=? WHERE id=? AND state='Removal processing' AND at=?",complete?'Removal complete':'Removal needs review',JSON.stringify(info),id,lease)
  return send(200,{ok:true})
 }
 if(op==='connect')return send(200,{ok:true})
 if(op==='report'&&(['Sheet check - calendar','Sheet check - columns','Sheet check - invoice','Sheet check - date','Sheet check - validation','Sheet check - access','Sheet check - write','Sheet check - verify','Sheet check - space','Check calendar and sheet','Check partial events','Events created · check sheet','Google saved'].includes(stage))){
 run("UPDATE exports23 SET state=? WHERE id=? AND state='Processing'",stage,id)
 return send(200,{ok:true})
 }
 if(op==='sheet'){
  const r=one("SELECT * FROM exports23 WHERE state='Sheet queued' ORDER BY at LIMIT 1")
  if(!r)return send(200,{ok:false})
  let job
  try{job=pack(r.id,true)}catch{}
  if(!job||digest(job)!==r.hash||now-r.at>1800000){
   run("UPDATE exports23 SET state='Sheet check - invoice' WHERE id=? AND state='Sheet queued'",r.id)
   return send(200,{ok:false})
  }
  if(!run("UPDATE exports23 SET state='Processing' WHERE id=? AND state='Sheet queued'",r.id).changes)return send(200,{ok:false})
  return send(200,{id:r.id,job,sheetOnly:true})
 }
 if(!['poll','check'].includes(op))return send(400,{})
 const r=op==='poll'?one("SELECT * FROM exports23 WHERE state='Approved' ORDER BY at LIMIT 1"):one("SELECT * FROM exports23 WHERE state='Processing' AND id=?",id)
 if(!r)return send(200,{ok:false})
 let job
 try{job=pack(r.id)}catch{}
 if(!job||digest(job)!==r.hash||now-r.at>1800000){
 run("UPDATE exports23 SET state='Stopped · review changes' WHERE id=?",r.id);return send(200,{ok:false})
 }
 if(op==='check')return send(200,{ok:true})
 if(!run("UPDATE exports23 SET state='Processing' WHERE id=? AND state='Approved'",r.id).changes)return send(200,{ok:false})
 return send(200,{id:r.id,job})
 }catch{return send(400,{})}
 }
 return {receive,action,status,connected,removals}
}
