import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {syncBuiltinESMExports} from 'node:module'
import {DatabaseSync} from 'node:sqlite'
import {customers} from './src/customers.js'
import {triage,explicitChoice,safeReply} from './src/customer-intent.js'
import {booking} from './src/booking.js'
import {operations} from './src/ops.js'
import {hub} from './src/hub.js'
import {metrics} from './src/engine.js'
import {pilot} from './src/pilot.js'
import {phone,account,owner} from './src/control.js'

const guide=[
 '## 4. Send approved quotations',
 '### Standard message for a bedroom-based initial estimate','```txt',
 'Hi [Name], it’s [Your Name] from Vanooo Removals.',
 'Initial estimate (Ref: [00]) for a [ ]-bedroom house.',
 'Could you send an item list?', 'Thank you.', 'Kind regards,','Name/ Vanooo Removals','```',
 '### Standard message for an itemised private estimate','```txt','Standard estimate for your listed items.','```',
 '### Affordable message for every Affordable quotation','```txt','Affordable option attached.',
 'This does not include furniture protection. Damage due to the absence of protective wrapping would not be covered by our insurance.',
 'Please tell us which option suits you best.','```'
].join('\n')
const sender='447700900111',other='447700900222',staff='447700900333'
const date='2032-04-13'
const metric=Object.fromEntries(Object.entries(metrics.properties).map(([k,t])=>[k,t.type==='number'?0:false]))
Object.assign(metric,{miles:72,minutes:90,toBase:95,toPickup:20,sofas:1})
const move={dateISO:date,pickup:'NR1 1AA',dropoff:'CB1 2AB',inventory:'1 sofa',crew:'Two movers',collectionAccess:'Ground floor, no lift',deliveryAccess:'First floor, no lift',access:'Ground to first floor',customerName:'Example Person'}
const answer={record:move,metrics:metric,quoteReady:true,reply:'Thank you for the move details.'}
function fixture(t,overrides={}){
 const real=fs.readFileSync
 const mock=t.mock.method(fs,'readFileSync',(file,...a)=>String(file).endsWith('1.pdf')?Buffer.from('%PDF-'+String(file).split('/').at(-1)+'%VANOOO0'+' '.repeat(14000)+'%%EOF'):real(file,...a))
 syncBuiltinESMExports()
 t.after(()=>{mock.mock.restore();syncBuiltinESMExports()})
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 db.exec(`CREATE TABLE trips(id TEXT PRIMARY KEY,day TEXT,details TEXT,until INTEGER,notices TEXT);
 CREATE TABLE gates(k TEXT PRIMARY KEY,paused INTEGER,rev INTEGER);
 CREATE TABLE events(id INTEGER PRIMARY KEY,at INTEGER,action TEXT);
 CREATE TABLE shared_cfg(k TEXT PRIMARY KEY,enabled INTEGER,changed INTEGER)`)
 const one=(s,...a)=>db.prepare(s).get(...a)
 const run=(s,...a)=>db.prepare(s).run(...a)
 const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const v=fn();db.exec('COMMIT');return v}catch(e){db.exec('ROLLBACK');throw e}}
 const seen=new Set(),sent=[],actions=[],uploads=[]
 const cfg={now:Date.now()-20000,open:true,member:true}
 const sync={view:()=>({fresh:true,start:'2032-04-01',end:'2032-05-01',busy:[]})}
 const ops=operations(db)
 hub(db,{})
 let state={},seq=0
 const store={load:()=>structuredClone(state),save:s=>state=structuredClone(s)}
 const change=(n,paused)=>!!run('UPDATE gates SET paused=?,rev=rev+1 WHERE k=?',+paused,n).changes
 const permit=(stamp,n)=>{const g=one('SELECT * FROM gates WHERE k=?',n);return cfg.open&&g&&!g.paused?'global:'+g.rev:null}
 const admin={admin:true,name:'Example owner'},access=k=>k==='admin'&&cfg.member?admin:k==='staff'?{name:'Example staff'}:null
 const transport=async(url,key,p)=>{sent.push(p);return {messages:[{id:'mock-'+sent.length}]}}
 const claim=s=>!seen.has(s)&&!!seen.add(s)
 const c={WA_PILOT_TOKEN:'fake',sync}
 const reply=(x,u,send)=>{actions.push(x.action);return send(200,{hash:'synthetic'})}
 const desk=customers({db,c,store,scope:n=>n,permit,change,excluded:n=>[staff,owner].includes(n),tx,claim,own:()=>{},clock:()=>cfg.now,access,
  sync,confirm:booking(db,c,ops),signing:reply,writer:{action:reply},ai:async()=>structuredClone(answer),guideReader:async()=>guide,
  media:{upload:async(file,kind)=>{uploads.push(file);return 'file-'+kind}},transport,...overrides})
 const list=()=>desk.list(admin)
 const row=(n=sender)=>list().rows.find(r=>r.phone===n)
 const act=(x,k='admin')=>desk.action(x,k,(status,body)=>({status,...body}))
 const doIt=(action,x={},k='admin',n=sender)=>act({id:row(n)?.id,rev:row(n)?.rev,action,...x},k)
 const enable=async(on=true,k)=>act({action:'mode',version:list().version,on,confirm:true},k)
 const msg=(body,from=sender,opts={})=>{
  run('INSERT OR IGNORE INTO gates VALUES(?,0,0)',from)
  cfg.now+=1000
  desk.receive({id:'in-'+(++seq),timestamp:cfg.now/1000,from,type:'text',text:{body},...opts})
 }
 const inbound=async(...args)=>{msg(...args);const r=row(args[1]);if(r)await desk.drain(r.id)}
 const prepare=async()=>{
  await enable()
  await inbound('Please quote for moving my sofa NR1 1AA to CB1 2AB')
  await inbound('YES')
  const preview=await doIt('preview')
  assert.equal(preview.status,200,JSON.stringify(row()))
  return {proof:preview.proof,confirm:true,readBoth:true,recipient:sender}
 }
 const deliver=async()=>{
  const x=await prepare()
  assert.equal((await doIt('dispatch',x)).status,200)
  for(const mid of ['mock-3','mock-4'])desk.receipt(sender,mid,'delivered')
  assert.equal(row().state,'Options delivered')
 }
 const startBooking=async()=>{
  await deliver()
  await inbound('I would like to go ahead with Standard')
  const r=list().bookings[0]
  assert.equal(r?.tier,'Standard')
  const q=r.choices[0]
  const x={requestId:r.id,requestRev:r.rev,tier:r.tier,quoteId:q.id,quoteRev:q.rev}
  const preview=await doIt('quickPreview',x,'staff')
  assert.equal(preview.status,200,preview.message)
  assert.ok(preview.summary.includes(sender))
  assert.equal((await doIt('quickApprove',{...x,proof:preview.proof,approve:true},'staff')).status,200)
  return x
 }
 return {enable,act,doIt,list,row,desk,cfg,msg,inbound,change,sent,db,uploads,actions,prepare,deliver,startBooking,store}
}
test('Customer classification and consent protect unrelated senders, opt-outs and staff',()=>{
 for(const s of ['Are you hiring drivers?','I offer SEO services','wrong number'])assert.equal(triage(s),'Non-customer')
 for(const s of ['Can I hire a van and driver?','I need furniture moved','Could you collect my sofa?'])assert.equal(triage(s),'Enquiry')
 assert.equal(triage('Please stop messaging me'),'Opted out')
 assert.equal(triage('My van is late'),'Urgent')
 assert.equal(triage('I need to speak to a person'),'Team requested')
 for(const s of ['Are you sure about Standard?','I do not want Affordable','What happens if I choose Standard?','Can I change the date?'])assert.equal(explicitChoice(s),'')
 for(const s of ['Standard','Go with Standard please','OK let’s go ahead with the Standard'])assert.equal(explicitChoice(s),'Standard')
 for(const s of ['We are available','You are booked','Pay £100','https://example.test','My account number is ...'])assert.equal(safeReply(s),'')
})
test('Customer mode is owner only, off by default and isolates two conversations',async t=>{
 const f=fixture(t)
 assert.equal((await f.enable(true,'staff')).status,403)
 await f.inbound('I need removals')
 assert.equal(f.list().rows.length,0)
 await f.enable()
 await f.inbound('I need removals',staff)
 await f.inbound('I need removals',sender,{group_id:'test'})
 await f.inbound('Can you move a sofa NR1 1AA to CB1 2AB?',sender,{id:'same'})
 await f.inbound('Can you move a sofa NR1 1AA to CB1 2AB?',sender,{id:'same'})
 await f.inbound('I need a removal quote NR1 1AA to CB1 2AB',other)
 assert.deepEqual(f.sent.map(x=>x.to),[sender,other])
 assert.equal(f.list().rows.length,2)
 assert.equal(f.row().history.length,1)
 assert.ok(!JSON.stringify(f.row()).includes(other))
 await f.inbound('yes');await f.inbound('yes',other)
 assert.equal((await f.doIt('preview',{},'staff')).status,403)
 assert.equal((await f.doIt('price',{prices:['200','175']},'staff')).status,403)
 const view=await f.doIt('preview')
 const x={proof:view.proof,confirm:true,readBoth:true,recipient:sender}
 assert.equal((await f.doIt('dispatch',x,'admin',other)).status,409)
 assert.equal((await f.doIt('dispatch',{...x,recipient:other})).status,409)
 assert.equal((await f.doIt('price',{prices:['260','205']})).status,200)
 assert.equal((await f.doIt('dispatch',x)).status,409)
 assert.equal(f.sent.length,4)
})
test('Customer PDFs require fresh owner approval and each is captioned exactly once',async t=>{
 const f=fixture(t),x=await f.prepare()
 assert.equal((await f.doIt('dispatch',{...x,readBoth:false})).status,409)
 assert.equal((await f.doIt('dispatch',x)).status,200)
 assert.equal((await f.doIt('dispatch',x)).status,403)
 assert.equal(f.uploads.length,2)
 assert.ok(f.sent[2].document.caption.includes('Standard estimate'))
 assert.ok(f.sent[3].document.caption.includes('does not include furniture protection'))
 f.desk.receipt(other,'mock-3','delivered')
 assert.equal(f.row().quote.receipts[0],'accepted')
 f.desk.receipt(sender,'mock-3','read')
 f.desk.receipt(sender,'mock-3','sent')
 assert.equal(f.row().quote.receipts[0],'read')
 f.desk.receipt(sender,'mock-4','failed')
 assert.equal(f.row().active,false)
})
test('Booking requires a definite choice, staff approval and confirmation before an invoice',async t=>{
 const f=fixture(t)
 await f.startBooking()
 assert.ok(f.sent.at(-1).text.body.includes('full collection address'))
 await f.inbound('12 Example Street NR1 1AA\n6 Example Drive CB1 2AB')
 assert.match(f.sent.at(-1).text.body,/reply YES/)
 assert.equal(f.list().bookings[0]?.plan,undefined)
 await f.inbound('I paid')
 assert.equal(f.list().bookings[0]?.reported,true)
 assert.equal(f.db.prepare('SELECT count(*) n FROM trips').get().n,0)
})
test('Stop during analysis suppresses the pending response and opt-out survives restart',async t=>{
 let release
 const waiting=new Promise(ok=>{release=ok})
 const f=fixture(t,{ai:async()=>{await waiting;return answer}})
 await f.enable()
 f.msg('Can you move my bed?')
 const work=f.desk.drain(f.row().id)
 f.change(sender,true)
 release();await work
 assert.equal(f.sent.length,0)
 await f.inbound('Urgent, where is the driver?')
 assert.equal(f.row().flag,'Urgent')
 await f.inbound('Stop')
 assert.equal(f.row().flag,'Opted out')
 assert.equal((await f.doIt('release',{confirm:true})).status,409)
 assert.equal(f.sent.length,0)
})
test('Urgent handover is acknowledged once, assigned and never reset by another message',async t=>{
 const f=fixture(t)
 await f.enable()
 await f.inbound('Please quote a sofa move NR1 1AA to CB1 2AB')
 await f.inbound('Where is the driver? I am waiting')
 assert.equal(f.sent.length,2)
 assert.match(f.sent[1].text.body,/team will need to check/)
 assert.equal(f.row().flag,'Urgent')
 assert.equal(f.row().hold,true)
 assert.equal((await f.doIt('acknowledge',{},'staff')).status,200)
 assert.equal(f.row().assigned,'Example staff')
 await f.inbound('Anyone there?')
 assert.equal(f.sent.length,2)
 assert.equal(f.row().hold,true)
})
test('First and later media are unconfirmed input, never payment',async t=>{
 const calls=[]
 const f=fixture(t,{describe:async()=>{calls.push('item');return 'A small table'},transcribe:async()=>{calls.push('voice');return 'I have paid'},ai:async ctx=>({...answer,quoteReady:false,reply:ctx.incoming.body.includes('table')?'Can you confirm the table?':'Which day would you prefer?'})})
 await f.enable()
 await f.inbound('',other,{type:'image',image:{id:'23'}})
 assert.equal(f.sent.at(-1).text.body,'Can you confirm the table?')
 assert.deepEqual(calls.splice(0),['item'])
 await f.inbound('I need a removal quote')
 await f.inbound('',sender,{type:'image',image:{id:'42'}})
 assert.deepEqual(calls,['item'])
 assert.equal(f.row().quote,undefined)
 assert.equal(f.sent.at(-1).text.body,'Can you confirm the table?')
 await f.inbound('',sender,{type:'audio',audio:{id:'88'}})
 assert.equal(f.row().hold,true)
 assert.equal(f.list().bookings.length,0)
 assert.deepEqual(calls,['item','voice'])
})
test('A vague acceptance asks for a choice and cannot start payment',async t=>{
 const f=fixture(t)
 await f.deliver()
 await f.inbound('Please go ahead')
 const request=f.list().bookings[0]
 assert.ok(!request.tier)
 assert.match(f.sent.at(-1).text.body,/Standard or Affordable/)
 const x={requestId:request.id,requestRev:request.rev,quoteId:request.choices[0].id,quoteRev:request.choices[0].rev,tier:'Standard'}
 assert.equal((await f.doIt('quickPreview',x)).status,409)
 await f.inbound('Affordable')
 assert.equal(f.list().bookings[0].tier,'Affordable')
})
test('Unconfirmed, stale and conflicting customer data stay in review',async t=>{
 const f=fixture(t)
 await f.enable()
 await f.inbound('I need removals from NR1 1AA to XX1 1XX')
 assert.equal(f.row().hold,true)
 assert.equal(f.row().quote,undefined)
 assert.equal(f.sent.length,0)
 await f.inbound('I need removals from NR1 1AA to CB1 2AB',other)
 assert.equal(f.row(other).state,'Confirming details')
 assert.equal(f.row(other).quote,undefined)
 await f.inbound('YES',other)
 f.cfg.now+=24*3600000
 assert.equal((await f.doIt('preview',{},'admin',other)).status,409)
 assert.equal(f.row(other).active,false)
})
test('A global stop or customer stop during upload prevents both PDF sends',async t=>{
 let f
 f=fixture(t,{media:{upload:async()=>{f.cfg.open=false;return 'mock'}}})
 const x=await f.prepare()
 assert.equal((await f.doIt('dispatch',x)).status,409)
 assert.equal(f.sent.filter(p=>p.document).length,0)
})
test('Only the configured WhatsApp account, number and direct customer route reach intake',t=>{
 const received=[]
 const gate={role:n=>n===staff?'staff':'',isTester:n=>n===other,echo:()=>{},inbox:{customers:{receive:m=>received.push(m.id)}}}
 const bot=pilot({APP_SECRET:'fixture'},undefined,undefined,undefined,gate)
 const emit=(id,m,extra={},a=account,p=phone)=>bot.receive({object:'whatsapp_business_account',entry:[{id:a,changes:[{field:'messages',value:{metadata:{phone_number_id:p},messages:[{id,from:sender,...m}],...extra}}]}]})
 emit('wrong account',{}, {},'different')
 emit('wrong number',{}, {},account,'different')
 emit('group',{group_id:'test'})
 emit('group2',{}, {group_id:'test'})
 emit('echo',{from_me:true})
 emit('operator',{from:staff})
 emit('owner',{from:owner})
 emit('tester',{from:other})
 emit('inbound',{})
 assert.deepEqual(received,['inbound'])
})
test('24 and 72 hour follow-up alerts stop on reply, takeover or a missed schedule',async t=>{
 const f=fixture(t)
 await f.deliver()
 const before=f.sent.length
 assert.equal(f.row().reminder,0)
 f.cfg.now+=24*3600000
 assert.equal(f.row().reminder,24)
 assert.equal((await f.doIt('reminder',{confirm:true,hours:24})).status,200)
 assert.equal(f.row().reminder,0)
 f.cfg.now+=48*3600000
 assert.equal(f.row().reminder,72)
 assert.equal(f.sent.length,before)
 await f.inbound('Thanks')
 assert.equal(f.row().reminder,0)
 assert.equal(f.sent.length,before)
})
test('A changed scope prevents automatic invoicing even with a service selection',async t=>{
 const f=fixture(t)
 await f.deliver()
 await f.inbound('Please book Standard but add a wardrobe')
 assert.equal(f.row().hold,true)
 assert.equal(f.list().bookings.length,0)
 assert.equal(f.sent.length,4)
})
test('Partial delivery blocks automatic retry, invoice and accidental double send',async t=>{
 let count=0
 const f=fixture(t,{transport:async()=>{count++;if(count===4)throw Error('simulated interruption');return {messages:[{id:'mock-'+count}]}}})
 const x=await f.prepare()
 assert.equal((await f.doIt('dispatch',x)).status,409)
 assert.equal(f.row().hold,true)
 await f.inbound('Please book Standard')
 assert.equal(f.list().bookings.length,0)
 assert.equal(count,4)
})
test('Brief bursts are joined and staff takeover discards pending input',async t=>{
 const seen=[]
 const f=fixture(t,{ai:async ctx=>{seen.push(ctx.incoming.body);return {...answer,quoteReady:false}}})
 await f.enable()
 f.msg('I would like a quote')
 f.msg('1 sofa')
 f.msg('NR1 1AA')
 await f.desk.drain(f.row().id)
 assert.equal(seen.length,1)
 assert.ok(seen[0].includes('1 sofa'))
 f.msg('CB1 2AB')
 await f.doIt('hold',{confirm:true})
 await f.desk.drain(f.row().id)
 assert.equal(seen.length,1)
 assert.equal(f.row().hold,true)
})

import {controls} from './src/control.js'
import {Readable} from 'node:stream'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
test('The signed-in Team API saves the owner switch and respects staff takeover even after restart',async t=>{
 const root=fs.mkdtempSync(join(tmpdir(),'van-fixture-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 const config={APP_SECRET:randomUUID(),productionStorage:true,team:{[staff]:'Example staff'},VANOOO_DATA_ROOT:root}
 let gate=controls(config)
 const bot=pilot(config,undefined,undefined,root,gate)
 const request=async(path,token='',x={})=>{
  const req=Readable.from([JSON.stringify(x)])
  req.method='POST'
  req.headers={origin:'https://pristine-blueviolet-manatee-98.hostingersite.com','x-vanooo':'control',cookie:token}
  let cookie='',status,body
  const res={setHeader:(n,v)=>{if(n==='Set-Cookie')cookie=v.split(';')[0]},writeHead:s=>{status=s},end:value=>{body=JSON.parse(value)}}
  await gate.handle(req,res,'/control/'+path,bot)
  return {cookie,status,body}
 }
 const pair=async n=>{
  const a=await request('pair')
  const cmd='AI LINK '+(n===owner?'OWNER ':'')+a.body.code
  gate.command(cmd,{id:randomUUID(),timestamp:Date.now()/1000,from:n})
  return a.cookie
 }
 const admin=await pair(owner)
 const member=await pair(staff)
 assert.equal((await request('customer')).status,401)
 const on={action:'mode',on:true,confirm:true,version:0}
 assert.equal((await request('customer',member,on)).status,403)
 assert.equal((await request('customer',admin,on)).status,200)
 assert.equal((await request('customer',admin,on)).status,409)
 gate=controls(config)
 const status=await request('status',admin)
 assert.equal(status.body.customer.enabled,true)
 assert.equal(status.body.customer.admin,true)
 assert.equal(status.body.all.paused,1)
 gate.change('all',false,'test',status.body.all.rev)
 const m={id:'mock-customer',from:sender,type:'text',text:{body:'Could you move my sofa?'},timestamp:(Date.now()+10)/1000}
 gate.echo('messages',{messages:[m]})
 gate.inbox.customers.receive(m)
 const card=(await request('status',member)).body.customer.rows[0]
 assert.equal(card.phone,sender)
 assert.equal((await request('customer',member,{action:'hold',id:card.id,rev:card.rev,confirm:true})).status,200)
 await gate.inbox.customers.drain(card.id)
 assert.equal((await request('status',admin)).body.customer.rows[0].hold,true)
 assert.equal((await request('customer',admin,{...on,on:false,version:status.body.customer.version})).status,200)
 assert.equal((await request('status',admin)).body.customer.enabled,false)
})

import {serviceStatus,confirmationReceipt} from './src/team-status.js'
test('A booking receipt must match both sender and confirmation, and cannot downgrade a read',t=>{
 const f=fixture(t)
 const get=()=>JSON.parse(f.db.prepare('SELECT details FROM trips').get().details)
 f.db.prepare("INSERT INTO trips VALUES('one',?,?,0,'{}')").run(date,JSON.stringify({phone:sender,confirmationMid:'mock',paid:9200,day:date}))
 confirmationReceipt(f.db,other,'mock','read')
 confirmationReceipt(f.db,sender,'different','read')
 assert.equal(get().confirmationStatus,undefined)
 confirmationReceipt(f.db,sender,'mock','delivered')
 assert.equal(get().confirmationStatus,'delivered')
 confirmationReceipt(f.db,sender,'mock','read')
 confirmationReceipt(f.db,sender,'mock','sent')
 confirmationReceipt(f.db,sender,'mock','failed')
 assert.equal(get().confirmationStatus,'read')
 assert.equal(get().paid,9200)
})
test('Operational status returns labels only and distinguishes setup from live sync',t=>{
 const f=fixture(t)
 f.db.exec("CREATE TABLE sealConfig23(id INTEGER PRIMARY KEY,data TEXT);INSERT INTO sealConfig23 VALUES(1,'never expose')")
 const items=serviceStatus({OPENAI_API_KEY:'never expose',health:()=>({token:'quote-backup-verified'})},{view:()=>({fresh:false})},{connected:()=>true},f.db,{status:()=>({ok:true})})
 assert.equal(items.length,7)
 assert.equal(items.find(r=>r[0]==='Calendar availability')[1],false)
 assert.equal(items.find(r=>r[0]==='DocuSeal')[2],'Configured')
 assert.ok(!JSON.stringify(items).includes('never expose'))
})
test('An early timing question gets the period only for a uniquely matched booking',async t=>{
 const f=fixture(t)
 await f.enable()
 await f.inbound('I need a removal quote NR1 1AA to CB1 2AB')
 const state=f.store.load()
 state.rows[0].bookings=[{id:'synthetic',plan:{invoice:'demo',day:date,phone:sender},stage:'Awaiting deposit',at:f.cfg.now}]
 f.store.save(state)
 const add=id=>f.db.prepare("INSERT INTO trips VALUES(?,?,?,0,'{}')").run(id,date,JSON.stringify({requestId:'synthetic',invoice:'demo',phone:sender,window:'07:00–10:00',day:date}))
 add('first')
 await f.inbound('When is my move?')
 assert.match(f.sent.at(-1).text.body,/morning.*same day/)
 assert.doesNotMatch(f.sent.at(-1).text.body,/07:00|10:00/)
 add('other')
 await f.inbound('When is my move?')
 assert.equal(f.row().hold,true)
 assert.equal(f.sent.length,2)
})

test('Both customer PDFs keep the reference in the header above the crew and price',async t=>{
 const f=fixture(t)
 await f.prepare()
 const result=await f.doIt('preview')
 assert.equal(result.files.length,2)
 for(const base64 of result.files){
  const pdf=Buffer.from(base64,'base64').toString('latin1')
  const ref=Buffer.from('Ref VT-').toString('hex')
  const crew=Buffer.from('Two movers').toString('hex')
  assert.ok(pdf.includes('162 -63 Td <'+ref))
  assert.ok(pdf.includes('22 -217 Td <'+crew)||pdf.includes('22 -242 Td <'+crew))
  assert.ok(!pdf.includes(Buffer.from('PRIVATE AI TEST').toString('hex')))
 }
})
test('Captioned video can start an enquiry but cannot approve or issue a quote',async t=>{
 const f=fixture(t,{watch:async id=>id==='88'?'possible desk':'',ai:async ctx=>({...answer,quoteReady:true,reply:ctx.incoming.body.includes('possible desk')&&ctx.incoming.body.includes('office')?'Is this desk included?':'Which day?'})})
 await f.enable()
 await f.inbound('',sender,{type:'video',video:{id:'88',caption:'office'}})
 assert.equal(f.sent.at(-1).text.body,'Is this desk included?')
 assert.equal(f.row().quote,undefined)
 assert.equal(f.list().bookings.length,0)
})
test('Spoken approval after delivery cannot change the booking or request funds',async t=>{
 let listened=false
 const f=fixture(t,{transcribe:async()=>{listened=true;return 'Please proceed with Standard'}})
 await f.deliver()
 const before=f.sent.length
 await f.inbound('',sender,{type:'audio',audio:{id:'44'}})
 assert.equal(listened,true)
 assert.equal(f.row().hold,true)
 assert.equal(f.list().bookings.length,0)
 assert.equal(f.sent.length,before)
})
