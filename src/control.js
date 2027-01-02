import {pauseReason} from './review-attention.js'
import {iphoneInbox} from './iphone.js'
import {calendarBridge} from './calendar-bridge.js'
import {answerReviews,recordAnswers,recoverAnswers} from './move-answers.js'
import {serviceStatus,confirmationReceipt} from './team-status.js'
import {verifiedTemplate} from './call-intake.js'
import {callDesk,callReceiver,callBytes} from './call-desk.js'
import {customers} from './customers.js'
import {enquiries} from './enquiries.js'
import {chatSetup} from './chat-setup.js'
import {waMessage} from './enquiry-inputs.js'
import {requests} from './requests.js'
import {memory} from './memory.js'
import {approvals} from './approvals.js'
import {schedule} from './availability.js'
import {reception} from './reception.js'
import {calendar} from './sync.js'
import {locate,snapshots} from './storage.js'
import {moves,staffPageReady} from './moves.js'
import {pricing} from './pricing.js'
import {practice} from './practice.js'
import {quotationServices} from './quotation.js'
import {reviews} from './review.js'
import {commandService,number,trustedSeconds} from './commands.js'
import {DatabaseSync} from 'node:sqlite'
import {createHash,randomBytes,randomInt} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import {mkdirSync,readFileSync,statSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
export const owner='__PRIVATE_OWNER_NUMBER__',phone='__PRIVATE_PHONE_ID__',account='__PRIVATE_ACCOUNT_ID__'
const hash=s=>createHash('sha256').update(s).digest('hex')
const origin='https://pristine-blueviolet-manatee-98.hostingersite.com'
import {affordableTotal} from './quote-totals.js'
import {catalogue} from './catalogue.js'
const page=readFileSync(new URL('./panel.html',import.meta.url),'utf8')
 .replace('<!--team-navigation-->',()=>readFileSync(new URL('./moves-nav.html',import.meta.url),'utf8')+readFileSync(new URL('./document-view.html',import.meta.url),'utf8'))
 .replace('</html>',()=>readFileSync(new URL('./calendar-ui.html',import.meta.url),'utf8')+'</html>')
 .replace('/*quote-discount*/null',()=>affordableTotal.toString())
 .replace('/*team-stock*/{}',()=>JSON.stringify(catalogue).replaceAll('<','\\u003c'))
const secure="default-src 'none'; style-src 'unsafe-inline'; script-src 'self' 'unsafe-inline'; font-src 'self' blob: data:; connect-src 'self' blob:; worker-src 'self'; manifest-src 'self'; frame-src blob: https://drive.google.com/file/d/; img-src 'self' data: blob:; media-src 'self' blob:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
const publicHeaders={'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':secure,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex'}
// Only the static, signed-out GET template is bundled. Never use a request or session response here.
export const publicWorker=readFileSync(new URL('./sw.js',import.meta.url),'utf8')
 .replace('/*public-team-page*/null',()=>JSON.stringify({page,headers:publicHeaders}))
const workerTag='W/"'+hash(publicWorker)+'"'
const zippedPage=gzipSync(page),zippedWorker=gzipSync(publicWorker)
function sendPublic(req,res,headers,plain,zipped){
 const gzip=/(?:^|,)\s*gzip\s*(?:,|$)/i.test(req.headers?.['accept-encoding']||'')
 res.writeHead(200,{...headers,Vary:'Accept-Encoding',...(gzip?{'Content-Encoding':'gzip'}:{})})
 res.end(gzip?zipped:plain)
}
const assets=new Map(['app.webmanifest','sw.js','icon-180.png','icon-192.png','icon-512.png','icon-540.png'].map(file=>['/control/'+file,{
 type:file.endsWith('.png')?'image/png':file==='sw.js'?'text/javascript; charset=utf-8':'application/manifest+json',
 content:file==='sw.js'?publicWorker:readFileSync(new URL('./'+file,import.meta.url))
}]))
for(const [name,path] of [['pdf',process.env.TEAM_PDF_VIEW],['pdf.worker',process.env.TEAM_PDF_WORKER]]){
 if(path)assets.set('/control/'+name+'.mjs',{type:'text/javascript; charset=utf-8',content:readFileSync(path)})
}
export function controls(c,root=tmpdir()){
 const name='vanooo-'+hash('control:'+c.APP_SECRET).slice(0,32)
 let dir=join(root,name),persistent=false
 if(c.productionStorage){try{dir=locate(name,c.VANOOO_DATA_ROOT);persistent=true}catch{console.error('Private storage unavailable');throw Error('Check private data root')}}
 mkdirSync(dir,{recursive:true,mode:0o700})
 if(statSync(dir).mode&0o077)throw Error('unsafe directory')
 const db=new DatabaseSync(join(dir,'switches.sqlite'))
 db.exec(`PRAGMA busy_timeout=2500;PRAGMA synchronous=FULL;
 CREATE TABLE IF NOT EXISTS gates (k TEXT PRIMARY KEY,paused INTEGER,rev INTEGER,changed INTEGER,reason TEXT);
 INSERT OR IGNORE INTO gates VALUES ('all',1,0,0,'Start locked'),('chat',0,0,0,'Private test');
 CREATE TABLE IF NOT EXISTS ids (k TEXT PRIMARY KEY, expiry INTEGER);
 CREATE TABLE IF NOT EXISTS trusted(k TEXT PRIMARY KEY, refreshed INTEGER);
 CREATE TABLE IF NOT EXISTS sessions (k TEXT PRIMARY KEY,code TEXT UNIQUE,until INTEGER,approved INTEGER);
 CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY,at INTEGER,action TEXT);`)
 const run=(s,...p)=>db.prepare(s).run(...p),get=(s,...p)=>db.prepare(s).get(...p)
 const tx=f=>{db.exec('BEGIN IMMEDIATE');try{const result=f();db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}}
 const status=()=>Object.fromEntries(db.prepare("SELECT * FROM gates WHERE k IN ('all','chat')").all().map(row=>[row.k,row]))
 function change(k,paused,reason,rev){
  if(!['chat','all'].includes(k)&&!/^recipient-[a-f0-9]{64}$/.test(k))throw Error('scope')
  const t=Date.now()
  if(!paused&&get('SELECT rev FROM gates WHERE k=?',k).rev!==rev)return false
  run('UPDATE gates SET paused=?,rev=rev+1,changed=?,reason=? WHERE k=?',+paused,t,reason,k)
  run('INSERT INTO events(at,action) VALUES(?,?)',t,(k==='all'?'All':k==='chat'?'Test chat':'Chat •'+get('SELECT tail FROM recipients WHERE k=?',k).tail)+(paused?' stopped · ':' resumed · ')+reason)
  run('DELETE FROM events WHERE id <= (SELECT max(id)-40 FROM events)')
  return true
 }
 const permit=(at,n=owner)=>{const {all}=status();const chat=get('SELECT * FROM gates WHERE k=?',scope(n))
 if(!all||!chat||all.paused||chat.paused||at*1000<Math.max(all.changed,chat.changed))return null
 return all.rev+':'+chat.rev}
 function claim(id){
 const now=Date.now()
 run('DELETE FROM ids WHERE expiry<?',now)
 return !!run('INSERT OR IGNORE INTO ids VALUES(?,?)',hash(id),now+8*86400000).changes
 }
 function echo(field,v,feedback=()=>{}){
 const business='__PRIVATE_BUSINESS_NUMBER__'
 if(!['message_echoes','smb_message_echoes','messages'].includes(field))return
 if(field==='messages'&&!v.group_id)for(const m of v.messages||[]){
  if(!m.id||m.group_id||!m.from||m.from===phone||m.to&&m.to!==business||role(m.from))continue
  const at=Number(m.timestamp)*1000
  if(!Number.isFinite(at)||Math.abs(Date.now()-at)>86400000)continue
  const name=v.contacts?.find(x=>x.wa_id===m.from)?.profile?.name
  tx(()=>{
   track(m.from,name,at)
   run("UPDATE leads SET data=json_set(data,'$.closed','Customer replied') WHERE json_extract(data,'$.phone')=? AND json_extract(data,'$.sent')<=? AND json_extract(data,'$.closed') IS NULL",String(m.from),at)
  })
 }
 const list=[...(v.message_echoes||[]),...(v.smb_message_echoes||[]),...(v.messages||[])]
 for(const m of list){
 if(!m.id||m.group_id||v.group_id||m.from&&![phone,business].includes(m.from))continue
 const self=m.to===business&&[business,phone].includes(m.from)
 const shared=m.to===owner&&sharedEnabled()&&field==='smb_message_echoes'&&[business,phone].includes(m.from)
 if((self||shared)&&m.type==='text'&&typeof m.text?.body==='string'&&/^AI\s/i.test(m.text.body.trim())){
  const result=command(m.text.body,m,true)
  if(result){
   const via=self?'Self-chat':'Shared thread'
   run('INSERT INTO events(at,action) VALUES(?,?)',Date.now(),via+' · '+result.slice(0,180))
   run('DELETE FROM events WHERE id <= (SELECT max(id)-40 FROM events)')
   feedback(self,result)
  }
  if(result!==null)continue
 }
 if(m.to!==owner&&(!m.to||m.to===business||m.to===phone||(role(m.to)&&!isTester(m.to))))continue
 if(field==='messages'&&!m.from)continue
 tx(()=>{
  if(!claim('out:'+m.id))return
  const k=isTester(m.to)?scope(m.to):track(m.to,'',Date.now())
  if(k)change(k,true,pauseReason(m,get('SELECT paused,reason,changed FROM gates WHERE k=?',k),Date.now()))
 })
 }
 }
 // Keep full numbers separate from the control log and its masked identifiers.
 const contacts=c.APP_SECRET&&memory(dir,c,'chat-contacts',365*86400000)
 function rememberContact(n,k){
  if(!contacts||isTester(n)||Object.hasOwn(c.team||{},n))return
  try{
   const rows=contacts.load().rows||{}
   if(rows[k]===n)return
   rows[k]=n
   contacts.save({rows})
  }catch{console.error('Chat contact storage unavailable')}
 }
 function fillPhones(chats,customer){
  const needed=new Map(chats.filter(g=>!g.name&&!g.tester).map(g=>[g.k,g]))
  function match(phone){
   const n=String(phone||'').replace(/^\+/,'')
   if(!/^[1-9]\d{7,14}$/.test(n)||role(n)||isTester(n)||Object.hasOwn(c.team||{},n))return
   const k=scope(n),chat=needed.get(k)
   if(chat){chat.phone='+'+n;needed.delete(k)}
  }
  if(!needed.size)return
  for(const r of customer?.rows||[])match(r.phone)
  try{
   const rows=contacts?.load().rows||{}
   for(const k of needed.keys())if(rows[k])match(rows[k])
  }catch{console.error('Chat contact storage unavailable')}
  if(!needed.size)return
  for(const row of db.prepare(`SELECT json_extract(details,'$.phone') phone FROM trips
   UNION SELECT json_extract(data,'$.phone') FROM cases21
   UNION SELECT json_extract(data,'$.phone') FROM leads
   UNION SELECT json_extract(data,'$.phone') FROM work`).all())match(row.phone)
 }
 const {track,staff,command,role,isTester:isTeamTester,scope,ownerBrowser,sharedEnabled,approveStaffDevice,canApproveStaff,waitingStaff,deviceProof}=commandService({rememberContact,db,run,get,tx,claim,change,status,owner,secret:c.APP_SECRET,hash,team:c.team})
 // A guest can receive private test replies only. Never enrol them as an operator.
 const guests=new Set(Object.keys(process.env)
  .filter(k=>/^WA_GUEST_TEST_NUMBER(?:_[1-9]\d*)?$/.test(k))
  .map(k=>number(process.env[k])).filter(Boolean))
 const isGuest=n=>guests.has(n)&&n!==phone&&n!=='__PRIVATE_BUSINESS_NUMBER__'&&!role(n)
 const isTester=n=>isTeamTester(n)||isGuest(n)
 for(const guest of guests)if(isGuest(guest))tx(()=>track(guest,'Guest · test'))
 const review=reviews({db,get,run,tx,ownerBrowser,owner,role,team:c.team,seed:c.seed,notify:c.notify,services:c.quoteServices||quotationServices(c)})
 const tester=k=>get('SELECT t.op,t.name FROM testonly t JOIN sessions s ON t.k=s.k JOIN operators o ON t.op=o.k WHERE t.k=? AND s.approved=2 AND s.until>?',k,Date.now())
 const sync=calendar(db,c),writer=approvals(db,{...c,archiveJob:id=>{
  if(!c.APP_SECRET||!/^([a-f0-9-]{36}|[a-f0-9]{48})$/.test(id))throw Error('Private backup unavailable.')
  return memory(dir,c,'removed-job-'+id,Number.MAX_SAFE_INTEGER)
 }},sync)
 let copies,liveBot
 const queue=pricing(c,{db,get,run,access:review.access,owner,services:c.quoteServices||quotationServices(c)})
 const bridge=c.APP_SECRET&&calendarBridge(memory(dir,c,'calendar-links',366*86400000),tx,review.access)
 const inbox=reception(db,queue)
 inbox.confirmationReceipt=(to,mid,status)=>confirmationReceipt(db,to,mid,status)
 inbox.own=mid=>claim('out:'+mid)
 inbox.enabled=()=>!!permit(Date.now()/1000,owner)
 inbox.windowTicket=j=>{
  if(j.phone!==owner)return inbox.customers?.windowTicket(j)
  const last=inbox.recent()[0]
  if(!last||last.status==='processing'||Date.now()-last.stamp>=23.8*3600000)return
  const ticket=permit(last.stamp/1000,owner)
  return ticket&&[ticket,last.stamp]
 }
 inbox.recordAnswers=m=>recordAnswers(db,{...m,phone:owner})
 inbox.recoverAnswers=saved=>recoverAnswers(db,owner,saved)
 inbox.answerReviews=()=>answerReviews(db,inbox.windowTicket)
 inbox.schedule=schedule(db,sync)
 if(c.APP_SECRET)inbox.bookings=requests({db,tx,owner,store:memory(dir,c,'booking-requests')})
 const trips=moves(db,review.access,{...c,sync,writer,inbox,botStatus:()=>liveBot?.status(),reserve:()=>liveBot?.reserveTest(),backup:()=>({...copies?.status(),persistent})})
 if(persistent&&c.APP_SECRET){
  copies=snapshots(db,dir)
  const excluded=n=>n===phone||n==='__PRIVATE_BUSINESS_NUMBER__'||!!role(n)||isTester(n)||Object.hasOwn(c.team||{},n)
  const customerStore=memory(dir,c,'customer-inbox'),callStore=memory(dir,c,'call-enquiries')
  const directory=()=>{
   const names=new Map(db.prepare("SELECT k,name FROM directory WHERE name<>''").all().map(r=>[r.k,r.name]))
   return n=>names.get(scope(n))
  }
  const history=memory(dir,c,'channel-enquiries')
  const store={
   load(){
    if(!statSync(join(dir,'switches.sqlite')).isFile())throw Error('Private storage unavailable')
    const saved=history.load()
    if(!saved.rows&&get("SELECT 1 FROM shared_cfg WHERE k='chat-history' AND changed>?",Date.now()-7*86400000))
     throw Error('Enquiry history unavailable')
    return saved
   },
   save(value){
    history.save(value)
    run("INSERT OR REPLACE INTO shared_cfg(k,enabled,changed) VALUES('chat-history',1,?)",Date.now())
   }
  }
  const settings=memory(dir,c,'chat-source-settings',Number.MAX_SAFE_INTEGER)
  inbox.chatSetup=chatSetup({c,tx,store:{
   load(){
    if(!statSync(join(dir,'switches.sqlite')).isFile())throw Error('Private storage unavailable')
    const saved=settings.load()
    if(!saved.entries&&get("SELECT 1 FROM shared_cfg WHERE k='chat-sources'"))throw Error('Missing settings')
    return saved
   },
   save(value){
    settings.save(value)
    run("INSERT OR REPLACE INTO shared_cfg(k,enabled,changed) VALUES('chat-sources',1,?)",Date.now())
   }
  }})
  inbox.enquiries=enquiries({c,config:inbox.chatSetup.config,tx,excluded,directory,customerStore,callStore,store})
  function recordOutbound(to,mid,body){
   // Once accepted by WhatsApp, a history write failure must never cause a resend.
   try{inbox.enquiries.capture([waMessage(to,mid,Date.now(),body,'app')])}
   catch{console.error('Enquiry history unavailable')}
  }
  const blocked=n=>!!get('SELECT paused FROM gates WHERE k=?',scope(n))?.paused||inbox.customers.hasConversation(n)
  const callActive=(n,at)=>{
   const mode=inbox.customers.mode(),all=status().all
   const chat=get('SELECT * FROM gates WHERE k=?',scope(n))
   return !!(mode.enabled&&at>=mode.changed&&all&&!all.paused&&at>=all.changed&&(!chat||!chat.paused&&at>=chat.changed))
  }
  inbox.calls=callDesk({c,reviewOnly:true,store:callStore,tx,excluded,blocked,recordOutbound,
   logReply:(...a)=>inbox.customers.logCallReply(...a),
   conversation:n=>inbox.customers.callRoute(n),allowSend:(n,at)=>callActive(n,at),
   stopped:n=>!!get('SELECT paused FROM gates WHERE k=?',scope(n))?.paused||inbox.customers.contactStopped(n),
   allow:(n,at)=>inbox.recorder.status().ready&&callActive(n,at)&&!inbox.customers.hasThread(n),
   smsActive:(n,at)=>inbox.recorder.status().ready&&callActive(n,at),own:inbox.own})
  inbox.iphone=iphoneInbox(memory(dir,c,'iphone-queue',365*86400000),id=>memory(dir,c,'iphone-'+id,2*86400000),inbox.calls,()=>inbox.recorder.status().ready)
  inbox.recorder=callReceiver(c,inbox.calls,memory(dir,c,'recording-input'),tx)
  inbox.customers=customers({db,c:{...c,callDesk:inbox.calls,callActive:(n,at)=>inbox.recorder.status().ready&&callActive(n,at),market:queue.compare},store:customerStore,recordOutbound,tx,scope,permit,change,claim,own:inbox.own,
   sync,writer,access:review.access,...inbox.bookingTools,
   excluded})
 }
 const chatTest=practice({...c,schedule:inbox.schedule},k=>tester(k)||review.access(k),queue,dir)
 const cookie=(res,v,age)=>res.setHeader("Set-Cookie","__Host-vp="+v+"; Max-Age="+age+"; Path=/; Secure; HttpOnly; SameSite=Strict")
 function renew(res,token,key,now){
  if(!get('SELECT k FROM trusted WHERE k=? AND refreshed<?',key,now-86400000))return
  const ok=tx(()=>{
   if(!run('UPDATE sessions SET until=? WHERE k=? AND approved=1 AND until>? AND EXISTS(SELECT 1 FROM bindings WHERE k=?)',now+trustedSeconds*1000,key,now,key).changes)return false
   run('UPDATE trusted SET refreshed=? WHERE k=?',now,key)
   return true
  })
  if(ok)cookie(res,token,trustedSeconds)
 }
 async function handle(req,res,path,bot){
 const send=(n,data,html=false,teamFrame=false)=>{
  const headers={...publicHeaders}
  if(!html)headers['Content-Type']='application/json'
  if(teamFrame===true)headers['Content-Security-Policy']=secure.replace("frame-ancestors 'none'","frame-ancestors 'self'")
  res.writeHead(n,headers)
  res.end(html?data:JSON.stringify(data))
 }
 if((req.method==='GET'||req.method==='HEAD')&&/^\/control\/test\/original\/[a-f0-9-]{36}$/.test(path)){
  const tok=req.headers.cookie?.match(/(?:^|; *)__Host-vp=([a-f0-9]{64})(?:;|$)/)?.[1]
  if(!tok)return send(401,{})
  return chatTest(req,path,hash(tok),send,bot,res)
 }
 if(path==='/control/chat-pair')return inbox.chatSetup?inbox.chatSetup.pair(req,send):send(503,{})
 if(path.startsWith('/control/iphone/')&&inbox.iphone)return inbox.iphone.receive(req,send,path)
 if(path.startsWith('/control/incoming-recording')&&inbox.recorder)return inbox.recorder.receive(req,(status,data)=>{
  send(status,data)
  if(status===201||status===200&&path.endsWith('/ping'))inbox.customers.resumeCalls().catch(()=>{})
 },path)
 if(path==='/control/approved-moves')return writer.receive(req,send)
 if(path==='/control/calendar-in')return sync.receive(req,send)
 if(path==='/control/moves'||path==='/control/track'){
  const tok=req.headers.cookie?.match(/(?:^|; *)__Host-vp=([a-f0-9]{64})(?:;|$)/)?.[1]||''
  liveBot=bot
  const sessionKey=hash(tok)
  if(path==='/control/moves'&&tok&&req.method==='GET'&&review.access(sessionKey)?.name)renew(res,tok,sessionKey,Date.now())
  return trips(req,res,path,sessionKey,send)
 }
 if(req.method==='GET'&&assets.has(path)){
  const {type,content}=assets.get(path)
  if(path==='/control/sw.js'){
   res.setHeader('ETag',workerTag)
   if(req.headers?.['if-none-match']===workerTag){
    res.writeHead(304,{'Cache-Control':'no-cache',Vary:'Accept-Encoding'})
    return res.end()
   }
   return sendPublic(req,res,{'Content-Type':type,'X-Content-Type-Options':'nosniff','Cache-Control':'no-cache','Cross-Origin-Resource-Policy':'same-origin'},content,zippedWorker)
  }
  res.writeHead(200,{'Content-Type':type,'X-Content-Type-Options':'nosniff','Cache-Control':'no-cache','Cross-Origin-Resource-Policy':'same-origin'})
  return res.end(content)
 }
 if(req.method==='GET'&&(path==='/control'||path==='/control/'))return sendPublic(req,res,publicHeaders,page,zippedPage)
 if(req.method!=='POST'||req.headers.origin!==origin||req.headers['x-vanooo']!=='control')return send(403,{})
 const token=req.headers.cookie?.match(/(?:^|; *)__Host-vp=([a-f0-9]{64})(?:;|$)/)?.[1]||''
 const key=hash(token)
 const now=Date.now()
 if(path==='/control/calendar-link'&&bridge)return bridge(req,res,key,send)
 const s=get('SELECT * FROM sessions WHERE k=? AND until>?',key,now)
 if(['/control/pair','/control/testpair','/control/staffpair','/control/staff-device'].includes(path)&&!s?.approved){
 const shortPair=path==='/control/staff-device'
 const staffPair=shortPair||path==='/control/staffpair'
 let requested=''
 if(staffPair){
  let input=''
  for await(const chunk of req){input+=chunk;if(input.length>60)return send(400,{})}
  requested=number(input.replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)&15)))
  if(!requested)return send(400,{})
 }
 // Do not reveal whether a number belongs to staff to an unauthenticated visitor.
 if(s)run('DELETE FROM sessions WHERE k=? AND approved=0',key)
 run('DELETE FROM testonly WHERE k NOT IN (SELECT k FROM sessions WHERE until>?)',now)
 const testOnly=path==='/control/testpair'
 run('DELETE FROM bindings WHERE k NOT IN (SELECT k FROM sessions WHERE until>?)',now)
 run('DELETE FROM ownersessions WHERE k NOT IN (SELECT k FROM sessions WHERE until>?)',now)
 run('DELETE FROM sessions WHERE until<=?',now)
 run('DELETE FROM trusted WHERE k NOT IN (SELECT k FROM sessions)')
 if(get('SELECT count(*) AS n FROM sessions WHERE approved=0').n>=100)return send(429,{})
 const secret=randomBytes(32).toString('hex'),code=shortPair?String(randomInt(10000000,100000000)):randomBytes(8).toString('hex').toUpperCase()
 run('INSERT INTO sessions VALUES (?,?,?,0)',hash(secret),shortPair?deviceProof(requested,code):hash((testOnly?'test:':staffPair?'staff:'+requested+':':'')+code),now+300000)
 run('INSERT INTO trusted VALUES(?,0)',hash(secret))
 cookie(res,secret,300)
 return send(200,{code,testOnly,...(staffPair?{staffPair:true}:{})})
 }
 if(path==='/control/logout'){
 tx(()=>{for(const table of ['trusted','bindings','ownersessions','testonly','sessions'])run('DELETE FROM '+table+' WHERE k=?',key)})
 cookie(res,'',0);return send(200,{})
 }
 if(!s?.approved)return send(401,{pending:!!s})
 if(path.startsWith('/control/test/'))return chatTest(req,path,key,send,bot,res)
 if(s.approved===2){
  const member=tester(key)
  if(!member)return send(401,{})
  if(path!=='/control/status')return send(403,{})
  cookie(res,token,Math.ceil((s.until-now)/1000))
  return send(200,{testOnly:true,named:true,actor:member.name})
 }
 if(s.approved!==1)return send(403,{})
 if(path==='/control/chat-setup'){
  if(!inbox.chatSetup)return send(503,{})
  return inbox.chatSetup.handle(req,()=>canApproveStaff(key)&&review.access(key)?.admin,send)
 }
 if(path==='/control/enquiries'){
  if(!inbox.enquiries)return send(503,{})
  return inbox.enquiries.handle(req,()=>review.access(key),send)
 }
 if(path==='/control/staff-approve'){
  if(!canApproveStaff(key))return send(403,{})
  let body=''
  for await(const chunk of req){body+=chunk;if(body.length>300)return send(400,{})}
  try{
   const x=JSON.parse(body),n=number(x.phone),code=typeof x.code==='string'?x.code.trim().toUpperCase():''
   if(!n||x.verified!==true)return send(400,{})
   if(!canApproveStaff(key))return send(403,{})
   return send(approveStaffDevice(n,code)?200:409,{})
  }catch{return send(400,{})}
 }

 if(path==='/control/move-session'){
  if(!review.access(key)?.name)return send(403,{})
  renew(res,token,key,now)
  return send(200,{ready:true})
 }
 if(path==='/control/status')renew(res,token,key,now)
 if(path.startsWith('/control/calls/')){
  if(!review.access(key)?.admin||!inbox.calls)return send(403,{})
  if(path.startsWith('/control/calls/iphone/')){
   if(req.headers['x-confirm']!=='yes'||!inbox.iphone)return send(400,{})
   try{return send(200,inbox.iphone.manage(path.slice('/control/calls/iphone/'.length)))}catch{return send(400,{})}
  }
  if(path==='/control/calls/template'){
   try{
    const checked=await verifiedTemplate(c)
    return send(200,{ready:!!checked})
   }catch{return send(503,{})}
  }
  const decision=path.match(/^\/control\/calls\/(?:review|approve|send)\/([a-f0-9-]{36})$/)
  if(decision){
   let input=''
   req.setEncoding('utf8')
   for await(const chunk of req){input+=chunk;if(input.length>5000)return send(400,{})}
   let body
   try{body=JSON.parse(input)}catch{return send(400,{})}
   if(!review.access(key)?.admin)return send(403,{})
   if(path.includes('/send/')){
    try{return send(await inbox.calls.approveSend(decision[1],body,()=>!!review.access(key)?.admin)?200:409,{})}
    catch{return send(503,{})}
   }
   if(path.includes('/approve/'))return send(inbox.calls.approveDraft(decision[1],body)?200:409,{})
   return send(inbox.calls.reviewCall(decision[1],body)?200:409,{})
  }
  const label=path.match(/^\/control\/calls\/label\/([a-f0-9-]{36})$/)
  if(label){
   if(req.method!=='POST'||req.headers['x-confirm']!=='yes')return send(400,{})
   const ok=inbox.calls.label(label[1],req.headers['x-previous']||'',req.headers['x-caller'])
   return send(ok?200:409,{})
  }
  const sms=path.match(/^\/control\/calls\/(reserve-sms|finish-sms)\/([a-f0-9-]{36})$/)
  if(sms){
   const ok=sms[1]==='reserve-sms'?inbox.calls.reserveSms(sms[2]):inbox.calls.finishSms(sms[2])
   return send(ok?200:409,{})
  }
  const close=path.match(/^\/control\/calls\/close\/([a-f0-9-]{36})$/)
  if(close)return send(inbox.calls.close(close[1])?200:409,{})
  if(path==='/control/calls/setup'||path==='/control/calls/disconnect'){
   let data=''
   for await(const chunk of req){data+=chunk;if(data.length>500)return send(400,{})}
   if(!review.access(key)?.admin)return send(403,{})
   try{
    const x=JSON.parse(data)
    if(x.confirm!==true)return send(400,{})
    if(path.endsWith('/disconnect')){inbox.recorder.disconnect();return send(200,{ok:true})}
    return send(200,{script:inbox.recorder.setup(x.folder,x.account,x.from)})
   }catch{return send(400,{message:'Check the folder, account prefix and connection status.'})}
  }
  if(path==='/control/calls/import'){
   const current=()=>!!review.access(key)?.admin
   if(req.headers['x-call-processing']!=='permitted')return send(400,{message:'Confirm permission before processing.'})
   try{
    const result=await inbox.calls.ingest({audio:await callBytes(req),caller:req.headers['x-caller'],at:Number(req.headers['x-call-at']),permitted:true},current)
    if(!current())return send(403,{})
    return send(200,{duplicate:!!result.duplicate})
   }catch(e){
    const errors={details:'Check the caller number and date. Use a customer call from the last seven days.',audio:'Use WAV, MP3, M4A, OGG or WebM up to 24 MB.',busy:'Call processing is busy. Try later.',conflict:'This recording is already linked to another number.'}
    return send(400,{message:errors[e.message]||'Check access and the recording.'})
   }
  }
  return send(404,{})
 }
 if(path==='/control/customer'&&inbox.customers)return inbox.customers.handle(req,key,send)
 const restore=path.match(/^\/control\/booking-review\/([a-f0-9-]{36})\/(\d+)$/)
 if(restore){
  if(!review.access(key)?.admin||!inbox.bookings)return send(403,{})
  return send(inbox.bookings.restore(restore[1],Number(restore[2]))?201:409,{})
 }
 if(path.startsWith('/control/pricing/'))return queue.handle(req,res,path,key,send,bot)
 if(path.startsWith('/control/reviews/'))return review.handle(req,res,path,key,send)
 const actor=get('SELECT name FROM bindings WHERE k=?',key)?.name||(ownerBrowser(key)?'__PRIVATE_LABEL_1__':'Previously paired device')
 let found=''
 if(path==='/control/contact-names'){
  if(!review.access(key)?.admin)return send(403,{})
  let raw=''
  req.setEncoding('utf8')
  for await(const chunk of req){raw+=chunk;if(raw.length>12000)return send(413,{})}
  try{
   const rows=raw.trim().split(/\r?\n/)
   if(rows.length>50)throw Error()
   const count=tx(()=>{
    for(const line of rows){
     const parts=line.trim().match(/^\+([1-9]\d{7,14})\s+(.{1,70})$/u)
     if(!parts||!/[\p{L}]/u.test(parts[2])||/[\p{Cc}\p{Cf}]/u.test(parts[2]))throw Error()
     const [,n,name]=parts,k=scope(n)
     if(isTester(n)||role(n)||!run("UPDATE directory SET name=? WHERE k=? AND coalesce(name,'')=''",name.trim(),k).changes)throw Error()
    }
    return rows.length
   })
   return send(200,{count})
  }catch{return send(409,{})}
 }
 if(path==='/control/find'){
  let input=''
  for await(const chunk of req){input+=chunk;if(input.length>60)return send(400,{})}
  const n=number(input)
  if(!get('SELECT k FROM sessions WHERE approved=1 AND k=? AND until>?',key,Date.now()))return send(401,{})
  if(!n||n===phone||n==='__PRIVATE_BUSINESS_NUMBER__'||(role(n)==='staff'&&!isTester(n)))return send(400,{})
  found=isTester(n)?scope(n):tx(()=>track(n))
  path='/control/status'
 }
 const match=path.match(/^\/control\/(chat|all|recipient-[a-f0-9]{64})\/(stop|resume)\/(\d+)$/)
 if(match){
 if(match[1]==='all'&&match[2]==='resume'&&!ownerBrowser(key))return send(403,{})
 if(!get('SELECT k FROM gates WHERE k=?',match[1]))return send(404,{})
 const ok=tx(()=>change(match[1],match[2]==='stop',actor+' · panel',Number(match[3])))
 if(!ok)return send(409,{})
 }else if(path!=='/control/status')return send(404,{})
 const chats=db.prepare("SELECT g.*,r.tail,d.name,d.seen,(SELECT group_concat(l.name,', ') FROM aliases a JOIN labels l ON a.alias=l.alias WHERE a.target=g.k) AS label FROM gates g JOIN recipients r ON g.k=r.k LEFT JOIN directory d ON d.k=g.k ORDER BY max(g.changed,coalesce(d.seen,0)) DESC").all()
 if(found)chats.sort((a,b)=>Number(b.k===found)-Number(a.k===found))
 const testers=new Set(Object.keys(c.team||{}).filter(isTester).map(scope))
 for(const guest of guests)if(isGuest(guest))testers.add(scope(guest))
 const viewer=review.access(key)
 const diagnosticUsers=new Map(Object.keys(c.team||{}).filter(n=>role(n)==='staff'&&isTester(n)).map(n=>[scope(n),n]))
 for(const chat of chats){
  chat.tester=testers.has(chat.k)
  const n=diagnosticUsers.get(chat.k)
  if(n&&viewer)chat.diagnostic=bot.staffDiagnostic?.(n)
 }
 let bookings=[],bookingNotices=[]
 if(viewer&&inbox.bookings){
  try{bookings=inbox.bookings.list();bookingNotices=inbox.bookingChat?.notices()||[]}catch{bookings=null}
 }
 let customer
 if(inbox.customers&&viewer){
  try{customer=inbox.customers.list(viewer)}catch{customer={unavailable:true}}
  // The screen requests compact conversation summaries explicitly. Keep
  // them out of ordinary status, test-only sessions and public responses.
  if(viewer.name&&req.headers['x-team-inbox']==='reviews'){
   try{customer.channels=inbox.enquiries.reviews(viewer.admin)}
   catch{customer.channels={unavailable:true}}
  }
 }
 if(viewer?.name)fillPhones(chats,customer)
 let calls
 if(viewer?.name&&!viewer.admin&&inbox.calls){
  try{
   const rows=inbox.calls.list().map(({at,source,phone,label,stage,outcome,summary,facts,missing,channel,delivery})=>
    ({at,source,phone,label,stage,outcome,summary,facts,missing,channel,delivery}))
   calls={readOnly:true,rows}
  }catch{calls={readOnly:true,unavailable:true}}
 }
 if(viewer?.admin&&inbox.calls){
  try{calls={...inbox.recorder.status(),iphone:inbox.iphone.status(),rows:inbox.calls.list()}}catch{calls={unavailable:true}}
 }
 const services=viewer?.admin?serviceStatus(c,sync,writer,db,copies):undefined
 const jobRates=viewer?.admin?{fuel:0.50,wage:8,whole:[20],extra:[10,15,20]}:undefined
 send(200,{...status(),jobRates,services,calls,customer,bookings,bookingNotices,moveAnswers:viewer?inbox.answerReviews():[],pricing:queue.list(key),reviews:review.list(key),quoteReady:!c.quoteToken||!!c.quoteToken(),named:!!viewer,actor,staff:staff(),chats,found,shared:sharedEnabled(),canRestart:ownerBrowser(key),canApproveStaff:canApproveStaff(key),staffRequests:waitingStaff(key),events:db.prepare('SELECT id,at,action FROM events ORDER BY id DESC LIMIT 6').all(),delivery:bot.status(),answer:bot.details().answer})
 }
 const testStatus=()=>{
  const staff=Object.keys(c.team||{}).filter(n=>isTester(n)&&n!==owner)
  return {staff:staff.length,eligible:staff.filter(n=>permit(Date.now()/1000,n)).length}
 }
 const ready=()=>persistent && copies?.status().ok===true && staffPageReady() &&
  !!get("SELECT 1 FROM gates WHERE k='all'")
 return {ready,inbox,handle,role,isTester,testStatus,sharedEnabled,change:(...args)=>tx(()=>change(...args)),permit,status,echo,command,own:id=>claim('out:'+id),valid:(ticket,at,n=owner)=>!!ticket&&isTester(n)&&permit(at,n)===ticket,
 dispatch:(ticket,at,fn,n=owner)=>tx(()=>ticket&&isTester(n)&&permit(at,n)===ticket?fn():null)}
}
