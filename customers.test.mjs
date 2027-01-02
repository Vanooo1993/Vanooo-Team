import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {syncBuiltinESMExports} from 'node:module'
import {DatabaseSync} from 'node:sqlite'
import {customers} from './src/customers.js'
import {catalogue} from './src/catalogue.js'
import {measure,identify,visualSummary,mediaQuestion} from './src/visual-load.js'
const stockList=Object.values(catalogue).flat()
const visible=(name,count=1,possibleCount=count)=>({id:stockList.findIndex(s=>s[0]===name),count,possibleCount})
const observation=(items,extra={})=>({kind:'inventory',items,unlisted:false,overlap:false,uncertainSize:false,...extra})
const planned=(items,extra={})=>({kind:'inventory',photos:1,clips:0,...measure(observation(items,extra))})
import {triage,explicitChoice,safeReply} from './src/customer-intent.js'
import {booking} from './src/booking.js'
import {operations} from './src/ops.js'
import {hub} from './src/hub.js'
import {metrics,estimate,documents} from './src/engine.js'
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
Object.assign(metric,{miles:72,toBaseMiles:70,minutes:90,toBase:95,toPickup:20,sofas:1})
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
  vision:async()=>{throw Error('No mock visual input')},media:{upload:async(file,kind)=>{uploads.push(file);return 'file-'+kind}},transport,...overrides})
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
 assert.equal((await f.doIt('price',{prices:['260','205']})).status,409)
 assert.equal((await f.doIt('price',{prices:['260','208']})).status,200)
 assert.deepEqual(f.row().quote.prices,['260.00','208.00'])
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
 const f=fixture(t,{vision:async()=>{calls.push('item');return planned([visible('Small table')])},transcribe:async()=>{calls.push('voice');return 'I have paid'},ai:async ctx=>({...answer,quoteReady:false,reply:ctx.incoming.body.includes('table')?'Can you confirm the table?':'Which day would you prefer?'})})
 await f.enable()
 await f.inbound('',other,{type:'image',image:{id:'23'}})
 assert.match(f.sent.at(-1).text.body,/Small table.*confirm/)
 assert.deepEqual(calls.splice(0),['item'])
 await f.inbound('I need a removal quote')
 await f.inbound('',sender,{type:'image',image:{id:'42'}})
 assert.deepEqual(calls,['item'])
 assert.equal(f.row().quote,undefined)
 assert.match(f.sent.at(-1).text.body,/Small table.*confirm/)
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
import {randomUUID,createHmac} from 'node:crypto'
import {probe} from './src/receiver.js'
// Use the real signed webhook and customer intake with disposable storage,
// synthetic AI and transport. A mock delivery is not proof of Meta support.
function customerWebhook(f){
 const secret=randomUUID()
 const gate={role:()=>'',isTester:()=>false,echo(field,v){
  if(field==='messages')for(const m of v.messages||[])
   f.db.prepare('INSERT OR IGNORE INTO gates VALUES(?,0,0)').run(m.from)
 },inbox:{customers:f.desk}}
 const app=probe({APP_SECRET:secret},()=>'',gate)
 return async(value,{auth=true,accountId=account}={})=>{
  const body=Buffer.from(JSON.stringify({object:'whatsapp_business_account',entry:[{id:accountId,changes:[{field:'messages',value:{metadata:{phone_number_id:phone},...value}}]}]}))
  const req=Readable.from([body])
  Object.assign(req,{url:'/webhook',method:'POST',headers:{'x-hub-signature-256':auth?'sha256='+createHmac('sha256',secret).update(body).digest('hex'):'invalid'}})
  return new Promise(resolve=>app.emit('request',req,{writeHead:n=>resolve(n),end(){}}))
 }
}
test('A signed +963 customer enquiry follows the same intake and exact-recipient reply path as other countries',async t=>{
 const syrian='963900000111'
 const f=fixture(t,{ai:async ctx=>({record:{},quoteReady:false,reply:/[ء-ي]/.test(ctx.incoming.body)?'ما هو تاريخ النقلة؟':'Which day do you need to move?'})})
 await f.enable()
 const emit=customerWebhook(f)
 const message=(from,id,body)=>({from,id,timestamp:f.cfg.now/1000,type:'text',text:{body}})
 const m=message(syrian,'syrian-inbound','بدي نقل عفش من نوريتش')
 assert.equal(await emit({messages:[m]},{auth:false}),403)
 assert.equal(await emit({messages:[m]},{accountId:'other'}),200)
 assert.equal(f.list().rows.length,0)
 assert.equal(await emit({messages:[m,m]}),200)
 await f.desk.drain(f.row(syrian).id)
 assert.equal(f.row(syrian).phone,syrian)
 assert.equal(f.row(syrian).history.length,1)
 assert.deepEqual(f.sent.map(p=>[p.to,p.text.body]),[[syrian,'ما هو تاريخ النقلة؟']])
 assert.equal(f.row(syrian).history[0].status,'accepted')
 assert.equal(await emit({messages:[message(sender,'uk-inbound','I need a removals quote')]}),200)
 await f.desk.drain(f.row(sender).id)
 assert.deepEqual(f.sent.map(p=>p.to),[syrian,sender])
 // A rejection for a different recipient/message cannot mark this chat.
 await emit({statuses:[{recipient_id:syrian,id:'mock-2',status:'failed',errors:[{code:130497}]}]})
 assert.equal(!!f.row(syrian).hold,false)
 await emit({statuses:[{recipient_id:syrian,id:'mock-1',status:'failed',errors:[{code:130497,message:'Private API text'}]}]})
 assert.match(f.row(syrian).flag,/Meta 130497 country restriction/)
 assert.equal(f.row(syrian).history[0].status,'failed')
 assert.equal(f.row(syrian).active,false)
 assert.equal(!!f.row(sender).hold,false)
 assert.doesNotMatch(JSON.stringify(f.row(syrian)),/Private API text/)
 await emit({statuses:[{recipient_id:syrian,id:'mock-1',status:'failed'}]})
 assert.match(f.row(syrian).flag,/country restriction/)
})
test('Immediate WhatsApp country rejection retains the incoming customer enquiry and prevents automatic retry',async t=>{
 const syrian='963900000222'
 let sends=0
 const f=fixture(t,{ai:async()=>({record:{},quoteReady:false,reply:'Which day do you need to move?'}),transport:async(_url,_token,p)=>{
  assert.equal(p.to,syrian);sends++;throw Error('http-400-code-130497-sub-0')
 }})
 await f.enable()
 await f.inbound('I need a removals quote',syrian)
 const r=f.row(syrian)
 assert.match(r.flag,/Meta 130497 country restriction/)
 assert.equal(r.state,'Needs team')
 assert.equal(r.history[0].body,'I need a removals quote')
 assert.equal(r.history[0].sent,undefined)
 assert.equal(r.active,false)
 await f.inbound('Can you help me move?',syrian)
 assert.equal(sends,1)
 assert.match(f.row(syrian).flag,/country restriction/)
})

test('The signed-in Team API saves the owner switch and respects staff takeover even after restart',async t=>{
 const root=fs.mkdtempSync(join(tmpdir(),'van-fixture-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 const config={APP_SECRET:randomUUID(),productionStorage:true,team:{[staff]:'Example staff'},VANOOO_DATA_ROOT:root}
 let gate=controls(config)
 const bot=pilot(config,undefined,undefined,root,gate)
 const request=async(path,token='',x={},screen='')=>{
  const req=Readable.from([path==='contact-names'?x:JSON.stringify(x)])
  req.method='POST'
  req.headers={origin:'https://pristine-blueviolet-manatee-98.hostingersite.com','x-vanooo':'control',cookie:token,'x-team-inbox':screen}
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
 const channelSetup={action:'status',channel:'sms'}
 assert.equal((await request('chat-setup','',channelSetup)).status,401)
 assert.equal((await request('chat-setup',member,channelSetup)).status,403)
 assert.equal((await request('chat-setup',admin,channelSetup)).status,200)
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
 const other='4477008'+sender.slice(-4)
 gate.echo('messages',{messages:[{...m,id:'second-contact',from:other}]})
 gate=controls(config)
 const rows=(await request('status',member)).body.chats
 assert.ok(rows.some(r=>r.phone==='+'+sender))
 assert.ok(rows.some(r=>r.phone==='+'+other))
 assert.equal((await request('status')).status,401)
 gate.echo('messages',{contacts:[{wa_id:other,profile:{name:'Example'}}],messages:[{...m,id:'contact-name',from:other}]})
 assert.equal((await request('status',member)).body.chats.find(r=>r.name==='Example').phone,undefined)
 gate.inbox.customers.receive(m)
 const update='+'+sender+' Example Name'
 assert.equal((await request('contact-names',member,update)).status,403)
 assert.equal((await request('contact-names',admin,update)).status,200)
 assert.equal((await request('contact-names',admin,update)).status,409)
 assert.ok((await request('status',member)).body.chats.some(r=>r.name==='Example Name'))
 const card=(await request('status',member)).body.customer.rows[0]
 assert.equal(card.phone,sender)
 assert.equal((await request('customer',member,{action:'hold',id:card.id,rev:card.rev,confirm:true})).status,200)
 await gate.inbox.customers.drain(card.id)
 assert.equal((await request('status',admin)).body.customer.rows[0].hold,true)
 await new Promise(resolve=>setTimeout(resolve,25))
 const outbound={from:phone,to:sender,id:'team-answer',timestamp:Date.now()/1000,type:'text',text:{body:'How can we help?'}}
 gate.echo('smb_message_echoes',{message_echoes:[outbound]})
 const answered=(await request('status',member)).body.customer.rows[0]
 assert.equal(answered.handled,'Team replied')
 assert.ok(answered.staffPause&&!answered.active)
 assert.equal((await request('customer',admin,{...on,on:false,version:status.body.customer.version})).status,200)
 assert.equal((await request('status',admin)).body.customer.enabled,false)
 // A manual-only exchange must still be captured when both reply switches
 // are off and the team has taken over the conversation.
 gate.change('all',true,'test pause',0)
 const app=probe(config,()=>'',gate)
 async function webhook(field,value){
  const body=Buffer.from(JSON.stringify({object:'whatsapp_business_account',entry:[{id:account,
   changes:[{field,value:{metadata:{phone_number_id:phone},...value}}]}]}))
  const req=Object.assign(Readable.from([body]),{url:'/webhook',method:'POST',
   headers:{'x-hub-signature-256':'sha256='+createHmac('sha256',config.APP_SECRET).update(body).digest('hex')}})
  return new Promise(resolve=>app.emit('request',req,{writeHead:n=>resolve(n),end(){}}))
 }
 const manual={...m,id:'manual-only',timestamp:Date.now()/1000,text:{body:'Just saying hello'}}
 assert.equal(await webhook('messages',{messages:[manual,manual]}),200)
 assert.equal(await webhook('smb_message_echoes',{message_echoes:[{...outbound,id:'answered-manually',timestamp:(Date.now()+50)/1000}]}),200)
 gate=controls(config)
 const feed={channel:'whatsapp',query:'saying hello',offset:0,limit:50}
 assert.equal((await request('enquiries','',feed)).status,401)
 const chats=await request('enquiries',member,feed)
 assert.equal(chats.status,200)
 assert.equal(chats.body.total,1)
 const detail=await request('enquiries',member,{...feed,selected:chats.body.rows[0].id})
 assert.deepEqual(detail.body.messages.map(m=>m.body),['Could you move my sofa?','Just saying hello','How can we help?'])
 const after=(await request('status',admin)).body
 assert.equal(after.all.paused,1)
 assert.equal(after.customer.enabled,false)
 assert.equal(after.customer.rows[0].history.length,1)
 assert.equal(after.customer.rows[0].staffPause,true)
 assert.ok(!JSON.stringify(after).includes('Just saying hello'))
 assert.equal(after.customer.channels,undefined)
 assert.equal((await request('status','',{},'reviews')).status,401)
 const reviews=(await request('status',member,{},'reviews')).body.customer.channels
 assert.equal(reviews.rows.length,1)
 assert.equal(reviews.rows[0].id,chats.body.rows[0].id)
 assert.equal(reviews.rows[0].channel,'whatsapp')
 assert.equal(reviews.rows[0].preview,'How can we help?')
 assert.equal(reviews.rows[0].check,undefined)
 assert.equal(reviews.sources.length,8)
 assert.ok(!JSON.stringify(reviews).includes('configured'))
 const folder=join(root,fs.readdirSync(root).find(name=>name.startsWith('.vanooo-')))
 fs.renameSync(join(folder,'.vanooo-test-channel-enquiries'),join(folder,'missing-for-test'))
 assert.equal((await request('enquiries',admin,feed)).status,503)
 assert.equal((await request('status',admin,{},'reviews')).body.customer.channels.unavailable,true)
 assert.equal(await webhook('messages',{messages:[manual]}),503)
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
 assert.equal(items.find(r=>r[0]==='Team signature forms')[2],'Available')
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
  assert.ok(pdf.includes('22 -225 Td <'+crew)||pdf.includes('22 -250 Td <'+crew))
  assert.ok(pdf.includes(Buffer.from('Round trip 150 miles').toString('hex')))
  assert.match(pdf,/22 -(215|240) Td <5265666572656e6365204d/)
  assert.ok(!pdf.includes(Buffer.from('PRIVATE AI TEST').toString('hex')))
 }
})
test('Captioned video can start an enquiry but cannot approve or issue a quote',async t=>{
 const f=fixture(t,{vision:async files=>{assert.deepEqual(files,[{type:'video',id:'88'}]);return planned([visible('Office desk')])},ai:async ctx=>({...answer,quoteReady:true,reply:ctx.incoming.body.includes('possible desk')&&ctx.incoming.body.includes('office')?'Is this desk included?':'Which day?'})})
 await f.enable()
 await f.inbound('',sender,{type:'video',video:{id:'88',caption:'office'}})
 assert.match(f.sent.at(-1).text.body,/Office desk.*confirm/)
 assert.match(f.row().history[0].body,/office/)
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

import {staffDelivery} from './src/test-delivery.js'
test('Staff tests keep only a short status per tester, distinguish restrictions and isolate receipts',()=>{
 let time=100
 const tracker=staffDelivery(()=>time)
 const restricted='963000000000'
 assert.match(tracker.view(restricted).hint,/\+963/)
 assert.equal(tracker.view(staff).hint,'')
 const first=tracker.start(restricted,'first',1)
 first('accepted','fake-one')
 tracker.start(staff,'second',2)('accepted','fake-two')
 const fail={status:'failed',errors:[{code:130497,message:'private API text'}],recipient_id:restricted,id:'fake-one'}
 tracker.receipt({...fail,id:'fake-two'})
 assert.match(tracker.view(restricted).stage,/Accepted/)
 tracker.receipt(fail)
 assert.match(tracker.view(restricted).stage,/130497.*country restriction/)
 assert.doesNotMatch(JSON.stringify(tracker.view(restricted)),/fake|private API text|963000/)
 assert.match(tracker.view(staff).stage,/Accepted/)
 tracker.receipt({recipient_id:staff,id:'fake-two',status:'read'})
 tracker.receipt({...fail,id:'fake-two',recipient_id:staff})
 assert.match(tracker.view(staff).stage,/Read/)
 tracker.start(restricted,'third',3)('paused')
 first('processing')
 tracker.receipt(fail)
 assert.match(tracker.view(restricted).stage,/paused/)
 tracker.start(staff,'fourth',4)('meta-http-400-code-130497-sub-0')
 assert.match(tracker.view(staff).stage,/130497/)
 time+=86400001
 assert.match(tracker.view(staff).stage,/No test seen/)
})
test('Staff diagnostics follow the incoming message and Meta receipt without logging the test',async t=>{
 const dir=fs.mkdtempSync(join(tmpdir(),'test-delivery-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 let open=true,attempts=0
 const gate={role:n=>n===staff?'staff':'',isTester:n=>n===staff,echo(){},command(){},own(){},
  permit:()=>open?'permit':null,valid:()=>open,dispatch:(_ticket,_at,fn)=>fn()}
 const config={APP_SECRET:randomUUID(),WA_PILOT_TOKEN:'synthetic',OPENAI_API_KEY:'synthetic'}
 const bot=pilot(config,async()=>({record:{},reply:'What are you moving?'}),async()=>{attempts++;return {messages:[{id:'fake-status'}]}},dir,gate)
 const emit=v=>bot.receive({object:'whatsapp_business_account',entry:[{id:account,changes:[{field:'messages',value:{metadata:{phone_number_id:phone},...v}}]}]})
 const input={from:staff,type:'text',id:'unique',timestamp:Date.now()/1000,text:{body:'Test conversation'}}
 emit({messages:[input]})
 await bot.drain()
 assert.match(bot.staffDiagnostic(staff).stage,/Accepted/)
 emit({statuses:[{recipient_id:staff,id:'fake-status',status:'delivered'}]})
 assert.match(bot.staffDiagnostic(staff).stage,/Delivered/)
 assert.doesNotMatch(JSON.stringify(bot.details()),/unique|Test conversation|fake-status|diagnostic/i)
 open=false
 emit({messages:[{...input,id:'held'}]})
 assert.match(bot.staffDiagnostic(staff).stage,/paused/)
 assert.equal(attempts,1)
})

const mediaInput=(type,id='11',caption='')=>({type,[type]:{id,caption}})
test('Visual catalogue handles mixed inventory, ranges, specialist items and invalid model responses',async()=>{
 const basket=[visible('Double wardrobe',2),visible('Office chair',2),visible('3-seater sofa',2),visible('Medium box',8,12)]
 const v=planned(basket,{uncertainSize:true,overlap:true})
 assert.deepEqual([v.volume,v.upper,v.vehicle],[7,7.4,'Luton'])
 assert.deepEqual(v.checks,['Check repeated views','Confirm sizes','Confirm quantities'])
 assert.equal(planned([visible('Medium box',70)]).vehicle,'Transit')
 assert.equal(planned([visible('Medium box',200)]).vehicle,'Luton')
 assert.equal(planned([visible('Medium box',201)]).manual,true)
 assert.equal(planned([visible('Grand piano')]).manual,true)
 assert.equal(planned([visible('Small table')],{unlisted:true}).manual,true)
 for(const invalid of [[],[visible('Unknown')],[visible('Small table',1.5)],[visible('Moving box',3,1)],[visible('Moving box',-1)],[visible('Moving box',501)],basket.concat(basket)])assert.throws(()=>measure(observation(invalid)))
 const sample=async result=>identify([{type:'input_image',image_url:'sample'}],v,{visualRequest:async(c,p)=>{
  assert.equal(p.text.format.strict,true)
  assert.equal(p.input[0].content[1].image_url,'sample')
  assert.equal(JSON.parse(p.input[0].content[0].text).previous.length,4)
  return {text:JSON.stringify(result)}
 }})
 const another=await sample(observation(basket))
 assert.equal(another.volume,7)
 assert.ok(another.checks.includes('Confirm sizes'))
 assert.match(mediaQuestion(v),/8–12 × Medium box/)
 assert.equal(visualSummary(v).items.find(i=>i.name==='Medium box').upper,1.2)
 assert.equal((await sample(observation(basket.slice(1)))).kind,'conflict')
 assert.equal((await sample({kind:'sensitive',items:basket})).kind,'sensitive')
 assert.doesNotMatch(mediaQuestion(v),/£|Transit|Luton|m³|price/)
 assert.ok(visualSummary(v).items.some(s=>s.count===8&&s.possibleCount===12&&s.name==='Medium box'))
})
test('One combined estimate in Reviews for mixed photos and video, then customer confirmation before price review',async t=>{
 const calls=[]
 const plan={...planned([visible('3-seater sofa')]),clips:1,photos:2,digests:['private-digest']}
 const f=fixture(t,{vision:async media=>{calls.push(media.map(m=>m.type));return plan},ai:async ctx=>{
  assert.equal(ctx.visibleItems,'1 × 3-seater sofa')
  return structuredClone(answer)
 }})
 await f.enable()
 f.msg('',sender,mediaInput('image','10','Moving a sofa from NR1 1AA to CB1 2AB'))
 f.msg('',sender,mediaInput('image','11'))
 await f.inbound('',sender,mediaInput('video','12'))
 assert.deepEqual(calls,[['image','image','video']])
 assert.equal(f.sent.length,1)
 assert.equal(f.row().state,'Enquiry')
 assert.deepEqual(f.row().visual,visualSummary(plan))
 assert.doesNotMatch(JSON.stringify(f.row()),/private-digest/)
 assert.equal(f.row().quote,undefined)
 assert.equal(f.store.load().rows[0].history.some(h=>h.media),false)
 await f.inbound('Yes just the sofa')
 assert.equal(f.row().state,'Confirming details')
 assert.equal(f.row().quote,undefined)
 await f.inbound('YES')
 assert.equal(f.row().state,'Price review')
 assert.equal(f.row().quote.volume,1.5)
 assert.match(f.row().quote.vehicle,/Transit/)
 assert.equal(f.sent.some(m=>m.type==='document'),false)
 assert.equal(f.list().bookings.length,0)
})
test('Visual attachments cannot bypass pause, opt-out, consent or invoice review',async t=>{
 let n=0
 const f=fixture(t,{vision:async()=>{n++;return planned([visible('Office chair')])}})
 await f.enable()
 await f.inbound('STOP')
 await f.inbound('',sender,mediaInput('image'))
 assert.equal(n,0)
 const g=fixture(t,{vision:async()=>{n++;return planned([visible('Office chair')])}})
 await g.deliver()
 const before=g.sent.length
 await g.inbound('',sender,mediaInput('video'))
 assert.equal(g.row().hold,true)
 assert.equal(g.row().quote.blocked,true)
 assert.equal(g.sent.length,before)
 assert.equal(n,0)
 const h=fixture(t,{vision:async()=>{n++;return {kind:'sensitive'}}})
 await h.enable()
 await h.inbound('',sender,mediaInput('image','12','I have paid'))
 assert.equal(n,0)
 await h.inbound('',other,mediaInput('image'))
 assert.equal(n,1)
 assert.equal(h.row(other).hold,true)
 assert.equal(h.sent.length,0)
})
test('Oversize visual plans and unsafe outputs wait for staff without making any commitments',async t=>{
 for(const plan of [planned([visible('Large box',130)]),planned([visible('Grand piano')]),{kind:'conflict'},{kind:'unrelated'}]){
  const f=fixture(t,{vision:async()=>plan})
  await f.enable()
  await f.inbound('',sender,mediaInput('image'))
  assert.equal(f.row().hold,true)
  assert.equal(f.sent.length,0)
  assert.equal(f.row().quote,undefined)
  assert.equal(f.list().bookings.length,0)
 }
})
test('An unreadable picture on an active enquiry asks for another view, not an invented volume',async t=>{
 const f=fixture(t,{ai:async()=>({...answer,quoteReady:false,reply:'What is moving?'})})
 await f.enable()
 await f.inbound('Can I get a removal quotation?')
 await f.inbound('',sender,mediaInput('image'))
 assert.match(f.sent.at(-1).text.body,/clearer photo/)
 assert.ok(f.store.load().rows[0].history.every(h=>!h.media))
 assert.equal(f.row().visual,undefined)
 assert.equal(f.row().quote,undefined)
})
test('A newer photo arriving while the previous one is analysed is included in one current response',async t=>{
 const visits=[]
 const f=fixture(t,{vision:async files=>{
  visits.push(files.map(a=>a.id))
  if(visits.length===1)f.msg('',sender,mediaInput('image','222'))
  return planned([visible('Bedside table',files.length)])
 }})
 await f.enable()
 await f.inbound('',sender,mediaInput('image','111'))
 assert.deepEqual(visits,[['111'],['111','222']])
 assert.equal(f.sent.length,1)
 assert.equal(f.row().visual.volume,.18)
})
test('Takeover during video analysis prevents both a send and an inventory update',async t=>{
 const f=fixture(t,{vision:async()=>{f.change(sender,true);return planned([visible('Office chair')])}})
 await f.enable()
 await f.inbound('',sender,mediaInput('video'))
 assert.equal(f.sent.length,0)
 assert.equal(f.row().visual,undefined)
})

test('Existing owner-paired AI Test works for a +963 staff account without WhatsApp delivery or wider access',async t=>{
 const root=fs.mkdtempSync(join(tmpdir(),'staff-test-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 const member='963000000111'
 const config={APP_SECRET:randomUUID(),productionStorage:true,team:{[member]:'Example'},VANOOO_DATA_ROOT:root,
  practiceAI:async()=>({record:{},reply:'Which day do you need?'})}
 const gate=controls(config)
 let sent=0
 const bot=pilot(config,undefined,async()=>{sent++},root,gate)
 const request=async(path,token='',body='')=>{
  const req=Readable.from([body])
  req.method='POST'
  req.headers={origin:'https://pristine-blueviolet-manatee-98.hostingersite.com','x-vanooo':'control',cookie:token}
  let cookie='',status,result
  const res={setHeader:(n,v)=>{if(n==='Set-Cookie')cookie=v.split(';')[0]},writeHead:s=>{status=s},end:value=>{result=JSON.parse(value)}}
  await gate.handle(req,res,'/control/'+path,bot)
  return {cookie,status,result}
 }
 const link=(body,from=owner)=>gate.command(body,{id:randomUUID(),timestamp:Date.now()/1000,from})
 const session=await request('testpair')
 const cmd='AI LINK TEST EXAMPLE '+session.result.code
 link(cmd,member)
 assert.equal((await request('status',session.cookie)).status,401)
 assert.match(link(cmd),/24 hours/)
 const state=await request('status',session.cookie)
 assert.deepEqual(Object.keys(state.result).sort(),['actor','named','testOnly'])
 assert.equal(state.result.testOnly,true)
 assert.equal((await request('customer',session.cookie,'{}')).status,403)
 assert.equal((await request('moves',session.cookie,'{"action":"list"}')).status,403)
 const test=await request('test/send',session.cookie,'Can I move a chair?')
 assert.equal(test.result.messages[0].sent,'Which day do you need?')
 assert.equal(sent,0)
 const admin=await request('pair')
 link('AI LINK OWNER '+admin.result.code)
 const status=await request('status',admin.cookie)
 const info=status.result.chats.find(c=>c.tester)
 assert.match(info.diagnostic.hint,/963/)
 assert.doesNotMatch(JSON.stringify(info.diagnostic),/963000|Example|chair/)
 assert.equal((await request('test/history',admin.cookie)).result.messages.length,0)
 const team=async(token,id='')=>(await request('test/team'+(id?'/'+id:''),token)).result
 const directory=await team(admin.cookie)
 assert.equal(directory.chats.length,1)
 const id=directory.chats[0].id
 assert.equal(directory.chats[0].name,'Example')
 assert.doesNotMatch(JSON.stringify(directory),/chair|963000|cookie|pricing|messages/)
 assert.equal((await team(admin.cookie,id)).messages[0].body,'Can I move a chair?')
 assert.equal((await request('test/team/'+id+'/clear',admin.cookie)).status,404)
 await request('test/send',session.cookie,'Also a sofa')
 assert.equal((await team(admin.cookie,id)).messages.length,2)
 await request('test/send',admin.cookie,'Owner sample')
 const ownerList=await team(session.cookie)
 assert.equal(ownerList.chats.length,1)
 const ownerView=await team(session.cookie,ownerList.chats[0].id)
 assert.equal(ownerView.messages[0].body,'Owner sample')
 assert.doesNotMatch(JSON.stringify(ownerView),/pricing|record|session|job|files|cookie/)
 assert.equal((await request('test/team/'+id)).status,401)
 await request('test/clear',admin.cookie)
 assert.equal((await team(session.cookie,ownerList.chats[0].id)).messages[0].body,'Owner sample')
 assert.equal((await team(admin.cookie,id)).messages.length,2)
 await request('logout',session.cookie)
 assert.equal((await request('test/history',session.cookie)).status,401)
 assert.equal((await request('test/team',session.cookie)).status,401)
 assert.equal((await team(admin.cookie,id)).messages.length,2)
 assert.equal((await team(admin.cookie)).chats.find(c=>c.id===id).mine,false)
})

import {inspectLoad} from './src/reception.js'
import {createHash} from 'node:crypto'
test('Only verified media from the WhatsApp media host reaches the structured image request and identical photos count once',async t=>{
 const bytes=Buffer.from('89504e470d0a1a0a','hex')
 const hash=createHash('sha256').update(bytes).digest('base64')
 let info={url:'https://lookaside.fbsbx.com/example',mime_type:'image/png',file_size:bytes.length,sha256:hash}
 let calls=0,downloads=0
 const seen=[]
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  assert.equal(opts.redirect,'error')
  url=String(url)
  if(url.startsWith('https://graph.facebook.com/'))return Response.json(info)
  assert.equal(url,'https://lookaside.fbsbx.com/example')
  downloads++
  return new Response(bytes)
 })
 const c={WA_PILOT_TOKEN:'synthetic',visualRequest:async(_,p)=>{
  calls++
  seen.push(p.input[0].content.filter(x=>x.type==='input_image').length)
  assert.ok(!JSON.stringify(p).includes('lookaside'))
  return {text:JSON.stringify(observation([visible('Moving box',3)]))}
 }}
 const file={type:'image',id:'99'}
 const plan=await inspectLoad([file,{...file,id:'100'}],c)
 assert.equal(plan.photos,1)
 assert.deepEqual(seen,[1])
 assert.equal((await inspectLoad([file],c,plan)).volume,.5)
 assert.equal(calls,1)
 assert.equal(downloads,3)
 const original=info
 for(const changed of [{url:'https://other.invalid/private'}, {mime_type:'application/pdf'}, {file_size:6000000}]){
  info={...original,...changed}
  await assert.rejects(inspectLoad([file],c))
 }
 assert.equal(downloads,3)
 for(const changed of [{file_size:100},{sha256:'bad'},{mime_type:'image/jpeg'}]){
  info={...original,...changed}
  await assert.rejects(inspectLoad([file],c))
 }
 assert.equal(calls,1)
 assert.equal(downloads,6)
})
test('A confirmed inventory from a photo follows the deposit review path with a suitable van',async t=>{
 const plan=planned([visible('Double wardrobe',6)])
 const f=fixture(t,{vision:async()=>plan,ai:async()=>({...structuredClone(answer),record:{...move,inventory:'6 double wardrobes'},metrics:{...metric,sofas:0,wardrobes:6}})})
 await f.enable()
 await f.inbound('',sender,mediaInput('image','1','Please quote for moving NR1 1AA to CB1 2AB'))
 assert.equal(f.row().visual.vehicle,'Luton')
 assert.equal(f.row().quote,undefined)
 await f.inbound('Yes, all six wardrobes. No other items.')
 await f.inbound('Correct')
 assert.equal(f.row().quote.volume,7.5)
 assert.match(f.row().quote.vehicle,/Luton/)
 const preview=await f.doIt('preview')
 assert.equal(preview.status,200)
 assert.equal((await f.doIt('dispatch',{confirm:true,readBoth:true,recipient:sender,proof:preview.proof})).status,200)
 for(const mid of ['mock-4','mock-5'])f.desk.receipt(sender,mid,'delivered')
 await f.inbound('Please proceed with Standard')
 const r=f.list().bookings[0],q=r.choices[0]
 const next=await f.doIt('quickPreview',{requestId:r.id,requestRev:r.rev,tier:r.tier,quoteId:q.id,quoteRev:q.rev},'staff')
 assert.equal(next.status,200,next.message)
 assert.match(next.summary,/Luton/)
 assert.match(next.summary,/7.5 m³ planned/)
 assert.equal(f.db.prepare('SELECT count(*) n FROM trips').get().n,0)
})

test('A separate enquiry cannot silently inherit the previous visual inventory or bypass staff takeover',async t=>{
 const previous=[]
 const f=fixture(t,{vision:async(media,c,prior)=>{
  previous.push(prior)
  return planned([visible(previous.length===1?'Double wardrobe':'Office chair')])
 }})
 await f.enable()
 await f.inbound('',sender,mediaInput('image','7','Moving a wardrobe'))
 assert.equal((await f.doIt('restartVisual',{confirm:true})).status,409)
 await f.inbound('',sender,mediaInput('image','8','A separate move for a chair'))
 assert.equal(f.row().hold,true)
 assert.equal(f.row().canRestartVisual,true)
 assert.equal(previous.length,1)
 assert.equal((await f.doIt('restartVisual',{confirm:true},'staff')).status,403)
 assert.equal((await f.doIt('restartVisual')).status,403)
 const rev=f.row().rev
 assert.equal((await f.doIt('restartVisual',{confirm:true})).status,200)
 assert.equal((await f.doIt('restartVisual',{confirm:true,rev})).status,409)
 assert.equal(f.row().visual,undefined)
 assert.equal(f.row().priorVisual.items[0].name,'Double wardrobe')
 assert.equal(f.row().hold,true)
 assert.equal(f.sent.length,1)
 assert.equal((await f.doIt('release',{confirm:true})).status,200)
 await f.inbound('',sender,mediaInput('image','9','Moving a chair'))
 assert.deepEqual(previous,[undefined,undefined])
 assert.equal(f.row().visual.items[0].name,'Office chair')
 assert.equal(f.sent.length,2)
})

test('The served calculator contains the same unique stock as visual planning and compiles without unresolved placeholders',async t=>{
 const root=fs.mkdtempSync(join(tmpdir(),'stock-panel-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 const gate=controls({APP_SECRET:randomUUID()},root)
 let html=''
 await gate.handle({method:'GET'},{writeHead:s=>assert.equal(s,200),end:b=>{html=b}},'/control',{})
 assert.equal(html.includes('/*team-stock*/'),false)
 const stock=Object.values(catalogue).flat()
 assert.ok(stock.length>=378)
 assert.equal(new Set(stock.map(i=>i[0])).size,stock.length)
 assert.ok(html.includes('const catalogue='+JSON.stringify(catalogue)))
 const scripts=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)]
 assert.ok(scripts.length)
 for(const s of scripts)new Function(s[1])
})

test('Late thanks keeps a walkthrough together, while captions can stop it even on unsupported files',async t=>{
 let calls=0
 const f=fixture(t,{vision:async files=>{
  calls++
  assert.equal(files.length,1)
  if(calls===1)f.msg('Thank you')
  return planned([visible('Double wardrobe')])
 }})
 await f.enable()
 await f.inbound('',sender,mediaInput('video'))
 assert.equal(calls,2)
 assert.equal(f.sent.length,1)
 assert.equal(f.row().visual.volume,1.25)
 await f.inbound('',sender,mediaInput('document','33','STOP'))
 assert.equal(f.row().optOut,true)
 assert.equal((await f.doIt('release',{confirm:true})).status,409)
 await f.inbound('',other,mediaInput('image','34','Wrong number'))
 assert.equal(f.row(other).hold,true)
 assert.equal(calls,2)
 assert.equal(f.sent.length,1)
})

test('A staff country error is shown in Chats without retrying, creating customer activity or exposing the reply',async t=>{
 const dir=fs.mkdtempSync(join(tmpdir(),'restricted-delivery-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const member='963000000123'
 const gate={role:n=>n===member?'staff':'',isTester:n=>n===member,echo(){},command(){},own(){},
  permit:()=>true,valid:()=>true,dispatch:(_ticket,_at,fn)=>fn(),inbox:{customers:{receive:()=>assert.fail('Not a customer')}}}
 let sends=0
 const bot=pilot({APP_SECRET:randomUUID(),WA_PILOT_TOKEN:'synthetic',OPENAI_API_KEY:'synthetic'},
  async()=>({record:{},reply:'Example private text'}),async()=>{sends++;throw Error('http-400-code-130497-sub-0')},dir,gate)
 const input={from:member,type:'text',id:'original-test',timestamp:Date.now()/1000,text:{body:'Test conversation'}}
 const emit=m=>bot.receive({object:'whatsapp_business_account',entry:[{id:account,changes:[{field:'messages',value:{metadata:{phone_number_id:phone},messages:[m]}}]}]})
 emit(input)
 emit(input)
 await bot.drain()
 assert.equal(sends,1)
 const d=bot.staffDiagnostic(member)
 assert.match(d.stage,/failed.*130497.*country restriction/)
 assert.match(d.hint,/AI Test/)
 assert.doesNotMatch(JSON.stringify(d),/original-test|963000|private text|conversation/)
 emit({...input,id:'new-clip',type:'video'})
 assert.match(bot.staffDiagnostic(member).stage,/send a text/)
 assert.equal(sends,1)
})

test('Customer journey mileage can be completed before PDF approval without changing the price or sending',async t=>{
 const f=fixture(t,{ai:async()=>structuredClone({...answer,metrics:{...metric,toBaseMiles:0}})})
 await f.enable()
 await f.inbound('Please quote for moving my sofa NR1 1AA to CB1 2AB')
 await f.inbound('YES')
 const prices=f.row().quote.prices
 assert.equal((await f.doIt('preview')).status,409)
 assert.equal((await f.doIt('price',{prices,miles:'72'})).status,409)
 assert.equal((await f.doIt('price',{prices,miles:'150'})).status,200)
 assert.deepEqual(f.row().quote.prices,prices)
 for(const bytes of (await f.doIt('preview')).files)assert.ok(Buffer.from(bytes,'base64').includes(Buffer.from('Round trip 150 miles').toString('hex')))
 assert.equal(f.sent.some(e=>e.type==='document'),false)
})

test('Both private PDFs place the compact reference outside the price box and include both depot legs',t=>{
 fixture(t)
 const p=estimate(move,metric)
 const files=documents(move,p,{one:100,two:120})
 for(const [i,file] of files.entries()){
  const stream=file.toString('latin1'),offset=i*25
  assert.ok(stream.includes('22 -'+(215+offset)+' Td <'+Buffer.from('Reference M100 MM120').toString('hex')))
  assert.ok(stream.includes(Buffer.from('Round trip 150 miles').toString('hex')))
  assert.ok(stream.includes('201 -'+(188+offset)+' Td <'+Buffer.from('£','latin1').toString('hex')))
 }
})

test('A matched call only continues after an inbound WhatsApp, confirming the facts before quotation review',async t=>{
 const code='MOVE 1234ABCDFE56',details={facts:{pickup:move.pickup,dropoff:move.dropoff,inventory:move.inventory},day:'2030-01-01',draft:'Please check the details of your move.'}
 const callDesk={match:(n,b)=>n===sender&&b===code?details:null}
 const f=fixture(t,{c:{WA_PILOT_TOKEN:'fake',callDesk},ai:async ctx=>{
  assert.equal(ctx.phoneEnquiry.facts.inventory,move.inventory)
  return structuredClone(answer)
 }})
 await f.enable()
 await f.inbound(code,other)
 assert.equal(f.sent.length,0)
 await f.inbound(code)
 assert.equal(f.sent[0].text.body,details.draft)
 assert.equal(f.row().quote,undefined)
 assert.ok(!JSON.stringify(f.row()).includes(code))
 await f.inbound('Yes, quote for those items please')
 assert.equal(f.row().state,'Confirming details')
 await f.inbound('YES')
 assert.equal(f.row().state,'Price review')
 assert.equal(f.sent.some(x=>x.type==='document'),false)
})
test('Inbound MOVE may precede the recording, with no duplicate, stale or opted-out replies',async t=>{
 let ready=false
 const callDesk={match:(n,b)=>ready&&b==='MOVE'?{draft:'Please check your move details.',facts:{}}:null}
 const f=fixture(t,{c:{WA_PILOT_TOKEN:'fake',callDesk,callActive:()=>true}})
 await f.enable()
 await f.inbound('MOVE')
 await f.inbound('MOVE',other)
 await f.inbound('STOP',other)
 assert.equal(f.sent.length,0)
 assert.equal(f.desk.hasConversation(sender),false)
 assert.equal(f.desk.hasConversation(other),true)
 ready=true
 await f.desk.resumeCalls()
 await f.desk.resumeCalls()
 assert.equal(f.sent.length,1)
 assert.equal(f.sent[0].to,sender)
 assert.equal(f.sent[0].text.body,'Please check your move details.')
 assert.equal(f.desk.hasConversation(sender),true)
 ready=false
 await f.inbound('MOVE','447700900444')
 f.cfg.now+=1800001
 ready=true
 await f.desk.resumeCalls()
 assert.equal(f.sent.length,1)
})

import {callDesk as phoneDesk,callReceiver as phoneReceiver} from './src/call-desk.js'
import {transcribe as speechToText} from './src/voice.js'
import {Readable as AudioStream} from 'node:stream'
test('Recorder to transcription, missing detail, simulated inbound greeting and one WhatsApp response through the customer inbox',async t=>{
 const memory=()=>{let state={};return {load:()=>structuredClone(state),save:s=>{state=structuredClone(s)}}}
 const clock=()=>f.cfg.now,tx=fn=>fn()
 let heard=0
 const speech=async(key,buf,mime)=>speechToText(key,buf,mime,async(url,opts)=>{
  assert.equal(opts.body.get('file').type,'audio/wav')
  assert.equal(opts.body.get('file').size,buf.length)
  heard++
  return Response.json({text:'Please quote for one sofa from a house NR1 1AA. WhatsApp me please.'})
 })
 const c={WA_PILOT_TOKEN:'fake',OPENAI_API_KEY:'example',callActive:()=>true,callModel:async(_,params)=>{
  assert.match(JSON.parse(params.input).transcript,/one sofa/)
  return {text:JSON.stringify({kind:'new_quote',unclear:false,differentNumber:false,contactRequest:'WhatsApp me please',inventory:'one sofa',pickup:'NR1 1AA',dropoff:'',date:'',collectionAccess:'house',deliveryAccess:'',extras:''})}
 }}
 const desk=phoneDesk({c,clock,tx,store:memory(),speech,excluded:()=>false,blocked:n=>f.desk.hasConversation(n)})
 c.callDesk=desk
 const f=fixture(t,{c})
 await f.enable()
 const receiver=phoneReceiver(c,desk,memory(),tx,clock)
 const at=clock(),key=receiver.setup('synthetic-folder-001','test',at).match(/Bearer ([a-f0-9]{64})/)[1]
 const post=(token,suffix='')=>{
  const req=AudioStream.from([Buffer.concat([Buffer.from('RIFF0000WAVE'),Buffer.alloc(500)])])
  req.method='POST'
  req.headers={authorization:'Bearer '+token,'x-call-id':'mock-call','x-call-direction':'inbound','x-call-line':'__PRIVATE_BUSINESS_NUMBER__','x-call-at':String(at),'x-call-processing':'permitted','x-caller':sender}
  return receiver.receive(req,(status,data)=>({status,data}),'/control/incoming-recording'+suffix)
 }
 const paired=await post(key,'/pair')
 await f.inbound('Hello!')
 assert.equal(f.sent.length,0)
 assert.equal((await post(paired.data.token)).status,201)
 assert.equal((await post(paired.data.token)).status,200)
 await f.desk.resumeCalls()
 await f.desk.resumeCalls()
 assert.equal(heard,1)
 assert.equal(f.sent.length,1)
 assert.equal(f.sent[0].to,sender)
 assert.match(f.sent[0].text.body,/one sofa/)
 assert.match(f.sent[0].text.body,/delivery postcode/)
 assert.equal(desk.list()[0].stage,'Continued on WhatsApp')
})

import {answerReviews,recordAnswers,recoverAnswers,approveAnswers,packingTip} from './src/move-answers.js'
import {dayAt} from './src/dates.js'
function confirmedFixture(t,initial=true){
 const f=fixture(t)
 const add=id=>{
  const j={day:date,phone:sender,invoice:'demo',name:'Example',requestId:id,questions:{at:f.cfg.now-1000,mid:'questions-'+id,status:'read'}}
  f.db.prepare("INSERT INTO trips VALUES(?,?,?,0,'{}')").run(id,date,JSON.stringify(j))
  f.db.prepare('INSERT INTO work VALUES(?,1,?)').run(id,JSON.stringify({...j,done:false}))
 }
 if(initial)add('one')
 return {...f,add}
}
test('Confirmed customer answers create a review and only the latest approval sends one packing tip',async t=>{
 const f=confirmedFixture(t,false)
 await f.enable()
 await f.inbound('I need a removal quote NR1 1AA to CB1 2AB')
 const state=f.store.load()
 f.add('one')
 state.rows[0].bookings=[{id:'one',plan:{invoice:'demo',day:date,phone:sender},stage:'Awaiting deposit',at:f.cfg.now}]
 f.store.save(state)
 await f.inbound('We already have the keys.')
 const list=()=>answerReviews(f.db,f.desk.windowTicket)
 assert.match(f.sent.at(-1).text.body,/passed your answers/)
 const a=list()[0]
 assert.equal(a.canSend,true)
 assert.equal(a.answers.length,1)
 const sent=[]
 const approve=r=>approveAnswers(f.db,{...r,approved:true},{name:'Example'},f.desk.windowTicket,(phone,text)=>{sent.push({phone,text});return 'tip-mid'})
 await f.inbound('We must be out by noon. No valuables.')
 await assert.rejects(approve(a))
 assert.equal(sent.length,0)
 const b=list()[0]
 assert.equal(b.answers.length,2)
 assert.equal((await Promise.allSettled([approve(b),approve(b)])).filter(x=>x.status==='fulfilled').length,1)
 assert.deepEqual(sent,[{phone:sender,text:packingTip}])
 assert.match(packingTip,/kitchen boxes red.*Bedroom 1 boxes blue.*door frame/)
 assert.equal(list().length,0)
 confirmationReceipt(f.db,other,'tip-mid','failed')
 assert.equal(list().length,0)
 confirmationReceipt(f.db,sender,'tip-mid','failed')
 assert.equal(list()[0].status,'failed')
 await assert.rejects(approve(list()[0]))
 assert.equal(sent.length,1)
})
test('Private reply recovery needs a matching handoff and never sends or repeats on restart',t=>{
 const f=confirmedFixture(t),at=Date.now()
 const saved={t:at,history:[{receivedUK:dayAt(at/1000),body:'Yes we have the keys and no valuables',sent:'Our team will need to check that before confirming anything.'}]}
 recoverAnswers(f.db,other,saved)
 assert.equal(answerReviews(f.db).length,0)
 recoverAnswers(f.db,sender,saved)
 recoverAnswers(f.db,sender,saved)
 const a=answerReviews(f.db)
 assert.equal(a.length,1)
 assert.equal(a[0].recovered,true)
 assert.equal(a[0].canSend,false)
 assert.equal(a[0].answers.length,1)
 assert.equal(f.sent.length,0)
})
test('Ambiguous bookings, stale windows, opt-outs and uncertain sends fail closed',async t=>{
 const f=confirmedFixture(t),at=Date.now(),ticket=()=>true
 f.add('two')
 const input={phone:sender,at,ref:'test',body:'No valuables'}
 assert.equal(recordAnswers(f.db,input),undefined)
 assert.equal(recordAnswers(f.db,{...input,replyTo:'questions-two',body:'Stop messaging me about the keys'}),undefined)
 recordAnswers(f.db,{...input,replyTo:'questions-two'})
 const a=answerReviews(f.db,ticket)[0]
 assert.equal(a.id,'two')
 assert.equal(answerReviews(f.db,ticket,at+86400000)[0].canSend,false)
 const x={...a,approved:true},u={name:'Example'}
 let calls=0
 const fail=()=>{calls++;throw Error()}
 await assert.rejects(approveAnswers(f.db,x,u,()=>false,fail))
 await approveAnswers(f.db,x,u,ticket,fail)
 assert.equal(answerReviews(f.db,ticket)[0].status,'unconfirmed')
 await assert.rejects(approveAnswers(f.db,x,u,ticket,fail))
 assert.equal(calls,1)
})

import {pauseReason,handledReason} from './src/review-attention.js'
test('manual WhatsApp answers clear ordinary work without releasing AI or hiding later questions',async t=>{
 const f=fixture(t)
 await f.enable()
 f.db.exec("ALTER TABLE gates ADD COLUMN reason TEXT; ALTER TABLE gates ADD COLUMN changed INTEGER")
 f.db.prepare("INSERT INTO gates(k,paused,rev) VALUES(?,0,0)").run(sender)
 const pause=(reason,at)=>f.db.prepare('UPDATE gates SET paused=1,reason=?,changed=? WHERE k=?').run(reason,at,sender)
 const incoming=body=>f.desk.receive({from:sender,timestamp:(f.cfg.now+=2000)/1000,id:String(f.cfg.now),type:'text',text:{body}})
 incoming('Hi there')
 const at=f.cfg.now
 pause('Shared WhatsApp · manual reply',at+1800)
 assert.equal(f.row().handled,'Team replied')
 incoming('Thanks')
 assert.equal(f.row().handled,'Team replied')
 incoming('Can you move my wardrobe?')
 incoming('Thank you')
 assert.ok(!f.row().handled&&f.row().hold)
 const msg={type:'text',text:{body:'Yes'},timestamp:Math.floor(f.cfg.now/1000)}
 pause(pauseReason(msg,null,f.cfg.now),f.cfg.now)
 assert.equal(f.row().handled,'Team replied')
 assert.ok(!f.row().active&&!f.row().closed&&f.row().staffPause)
 incoming('How much will it cost?')
 pause(pauseReason(msg,null,f.cfg.now),f.cfg.now)
 assert.ok(!f.row().handled&&f.row().hold)
 assert.equal(f.sent.length,0)
})
test('only substantive newer replies clear ordinary chat work, independent tasks stay visible',()=>{
 const r={history:[{body:'Hi there',at:10000}],flag:'Unclear'}
 const echo={type:'text',text:{body:'Hello'},timestamp:12}
 const gate=m=>({paused:1,reason:pauseReason(m,null,15000),changed:15000})
 for(const patch of [{timestamp:9},{timestamp:10},{timestamp:20},{timestamp:undefined},{type:'reaction'},{text:{body:' '}}])
  assert.equal(handledReason(r,gate({...echo,...patch})), '')
 const g=gate(echo)
 assert.equal(handledReason(r,g),'Team replied')
 assert.equal(pauseReason({...echo,timestamp:9},g,15000),g.reason)
 for(const patch of [{flag:'Urgent'},{flag:'WhatsApp delivery failed'},{quote:{}},{optOut:true},{flag:'Check changes before booking'},{working:true}])
  assert.equal(handledReason({...r,...patch},g),'')
 assert.equal(handledReason({history:[{body:'Many thanks!'}]},null),'Acknowledged')
 assert.equal(handledReason({history:[{body:'Thanks, what time?'}]},null),'')
})
test('passive updates drop out without losing questions or treating a pause as an answer',()=>{
 const g={changed:5000,paused:1,reason:'Staff · panel'}
 const check=(...texts)=>handledReason({last:2000,flag:'Unclear',history:texts.map((body,i)=>({body,at:1000+i}))},g)
 const update='Still waiting for dates. I’ll let you know when I hear.'
 assert.equal(check(update),'Waiting for customer')
 assert.equal(check(update,'Can you confirm the total?'),'')
 assert.equal(check('Please reserve the van',update),'')
 assert.equal(check('Hello','Monday إن شاء الله'),'Acknowledged')
 assert.equal(check('Hello','Monday انشالله'),'Acknowledged')
 assert.equal(check('Monday'),'')
 assert.equal(check('Monday انشالله','Can you collect at 9?'),'')
 const pitch='I can help your business with Facebook ads'
 assert.equal(check(pitch,'?','We can provide customer leads.'),'Sales offer')
 assert.equal(check(pitch,'I need a removal quote'),'')
})

async function approvedCall(t,opts={}){
 let data={},paused=false
 const c={WA_PILOT_TOKEN:'test',callActive:()=>true}
 const f=fixture(t,{c})
 await f.enable()
 const transport=async(url,key,p)=>{
  assert.match(url,/__PRIVATE_PHONE_ID__\/messages$/)
  f.sent.push(p)
  if(opts.fail)throw Error('network')
  return {messages:[{id:'test-out-'+f.sent.length}]}
 }
 const calls=c.callDesk=phoneDesk({c,tx:fn=>fn(),reviewOnly:true,clock:()=>f.cfg.now,excluded:n=>n===staff,blocked:()=>false,
  logReply:(...a)=>f.desk.logCallReply(...a),allowSend:()=>!paused,conversation:n=>f.desk.callRoute(n),stopped:n=>f.desk.contactStopped(n),
  store:{load:()=>structuredClone(data),save:x=>data=structuredClone(x)},speech:async()=>'A call',
  extract:async()=>({stage:'Check details',draft:'Draft',facts:{inventory:'one sofa'}}),
  template:async()=>{if(opts.lookupError)throw Error('Unavailable');return opts.verified?{token:'test',language:'en'}:undefined},transport})
 if(opts.open)await f.inbound('Hello')
 const audio=Buffer.concat([Buffer.from('RIFF0000WAVE'),Buffer.alloc(500)])
 const {id}=await calls.ingest({audio,caller:opts.unknown?null:sender,at:f.cfg.now,sourceId:'source',permitted:true},()=>true)
 const row=()=>calls.list()[0]
 const input=()=>({confirm:true,invite:true,consent:true,draft:'Edited reply',revision:row().revision,route:row().sendRoute,recipient:sender})
 const send=(x={},admin=true)=>calls.approveSend(id,{...input(),...x},()=>admin)
 return {f,calls,id,row,input,send,pause:()=>paused=true}
}
test('An owner can send one edited company reply in an open window with a checked destination and receipt',async t=>{
 const {row,send,calls,f}=await approvedCall(t,{open:true})
 assert.match(row().sendRoute,/^text-/)
 assert.equal(await send({consent:false}),false)
 assert.equal(await send({recipient:other}),false)
 assert.equal(await send({},false),false)
 assert.equal(await send({revision:4}),false)
 assert.deepEqual(await Promise.all([send(),send()]),[true,false])
 assert.equal(f.sent.length,1)
 assert.equal(f.sent[0].to,sender)
 assert.equal(f.sent[0].text.body,'Edited reply')
 assert.match(row().delivery,/accepted/)
 calls.receipt(sender,'test-out-1','delivered')
 assert.match(row().delivery,/delivered/)
 assert.equal(row().outcome,'Handled')
})
test('First contact sends only a verified invitation, then a matching greeting releases the approved wording once',async t=>{
 const {row,send,f,calls}=await approvedCall(t,{verified:true})
 assert.equal(await send(),true)
 assert.equal(f.sent.length,1)
 assert.equal(f.sent[0].type,'template')
 assert.doesNotMatch(JSON.stringify(f.sent),/Edited reply/)
 f.msg('Hi',other)
 assert.equal(f.sent.length,1)
 f.msg('Hi')
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(f.sent.length,2)
 assert.equal(f.sent[1].text.body,'Edited reply')
 assert.equal(f.sent[1].to,sender)
 assert.equal(row().outcome,'Handled')
 calls.receipt(sender,'mock-2','failed')
 assert.equal(row().outcome,'Follow up')
 assert.equal(await send(),false)
})
test('Unavailable template queues only, and an opt-out cancels the approved response',async t=>{
 const {row,send,f}=await approvedCall(t)
 assert.equal(await send(),true)
 assert.match(row().delivery,/Nothing sent/)
 f.msg('STOP')
 f.msg('Hi')
 assert.equal(f.sent.length,0)
 assert.equal(row().waitUntil,undefined)
})
test('A corrected iPhone label needs fresh approval, and a paused line cannot send',async t=>{
 const {send,calls,id,row,pause,f}=await approvedCall(t,{unknown:true})
 assert.equal(await send(),false)
 assert.ok(calls.label(id,'',sender))
 assert.equal(row().revision,1)
 assert.equal(await send({revision:0}),false)
 pause()
 assert.equal(await send(),false)
 assert.equal(f.sent.length,0)
})
test('Uncertain WhatsApp submission is visible and cannot trigger an automatic duplicate',async t=>{
 const {send,row,f}=await approvedCall(t,{open:true,fail:true})
 await send()
 assert.match(row().delivery,/unknown/)
 assert.equal(await send(),false)
 assert.equal(f.sent.length,1)
})
test('Owner cancellation keeps a later greeting from releasing the draft',async t=>{
 const {row,send,calls,id,f}=await approvedCall(t)
 await send()
 assert.ok(calls.reviewCall(id,{revision:row().revision,note:'',outcome:'Handled'}))
 f.msg('Hi')
 assert.equal(f.sent.length,0)
 assert.equal(row().waitUntil,undefined)
})
test('Approval expires when the conversation changes before submission',async t=>{
 const {send,f,input}=await approvedCall(t,{open:true})
 const original=input()
 f.msg('Hi again')
 assert.equal(await send(original),false)
 assert.equal(f.sent.length,0)
})
import {templateName as managerTemplate,templateText as preview} from './src/call-intake.js'
test('Missing management access permits only the explicitly selected fixed invitation and never the draft',async t=>{
 const {send,f}=await approvedCall(t,{lookupError:true})
 assert.equal(await send({managerTemplate,preview}),true)
 assert.equal(f.sent.length,1)
 assert.deepEqual(f.sent[0].template,{name:managerTemplate,language:{code:'en'}})
 assert.equal(f.sent[0].text,undefined)
})
test('An outdated preview cannot authorise a template without a successful lookup',async t=>{
 const {send,f}=await approvedCall(t,{lookupError:true})
 await send({managerTemplate,preview:'Different'})
 assert.equal(f.sent.length,0)
})
test('A negative template check always wins over the owner-selected invitation',async t=>{
 const {send,f}=await approvedCall(t)
 await send({managerTemplate,preview})
 assert.equal(f.sent.length,0)
})

import {practice as mediaPractice} from './src/practice.js'
function practiceMedia(extra={}){
 let member=true,quota=true,contexts=[],visuals=[]
 const chat=mediaPractice({
  practiceSpeech:async(_,buf,type)=>{assert.equal(type,'audio/wav');return 'Can you move this sofa?'},
  practiceAI:async ctx=>{contexts.push(ctx);return {record:{},reply:'Please share the collection postcode.'}},
  visualRequest:async(_,params)=>{
   visuals.push(params.input[0].content)
   return {text:JSON.stringify(observation([visible('3-seater sofa')]))}
  },...extra},key=>member&&{op:key}, {update:()=>assert.fail('No staff quote publication')})
 const call=async(action,body='',key='staff')=>{
  const req=AudioStream.from([body])
  req.headers={}
  return chat(req,'/control/test/'+action,key,(status,result)=>({status,...result}),{reserveTest:()=>quota})
 }
 return {contexts,visuals,call,revoke:()=>member=false,stop:()=>quota=false}
}
const sampleVoice=Buffer.concat([Buffer.from('RIFF0000WAVE'),Buffer.alloc(450)]).toString('base64')
const samplePhoto=Buffer.concat([Buffer.from('ffd8ff','hex'),Buffer.alloc(240),Buffer.from('ffd9','hex')]).toString('base64')
const sampleMedia=(kind,parts,caption='')=>JSON.stringify({kind,caption,parts})
test('AI Test turns voice into a test message, includes captions and keeps the recording out of history',async()=>{
 const {contexts,call}=practiceMedia()
 const r=await call('media',sampleMedia('voice',[sampleVoice],'From Norwich'))
 assert.equal(r.status,200)
 assert.equal(contexts[0].incoming.body,'From Norwich\nCan you move this sofa?')
 assert.equal(r.messages[0].media,'voice')
 assert.match(r.messages[0].sent,/postcode/)
 assert.ok(!JSON.stringify(r).includes(sampleVoice))
 assert.deepEqual((await call('history','','other')).messages,[])
 assert.deepEqual((await call('clear')).messages,[])
})
test('AI Test estimates photos and video as one inventory, including visual context for later voice messages',async()=>{
 const {contexts,visuals,call}=practiceMedia()
 const photos=await call('media',sampleMedia('photos',[samplePhoto,samplePhoto],'Kitchen'))
 assert.equal(photos.status,200)
 assert.equal(photos.messages[0].plan.photos,2)
 assert.equal(photos.messages[0].plan.vehicle,'Transit')
 assert.match(photos.messages[0].body,/Kitchen/)
 const clip=await call('media',sampleMedia('video',Array(6).fill(samplePhoto)))
 assert.equal(clip.messages[1].plan.clips,1)
 assert.equal(clip.messages[1].plan.items[0].count,1)
 assert.equal(visuals[1].length,7)
 assert.ok(!JSON.stringify(clip).includes(samplePhoto))
 await call('media',sampleMedia('voice',[sampleVoice]))
 assert.match(contexts[0].visibleItems,/sofa/)
 await call('clear')
 await call('send','Something else')
 assert.equal(contexts[1].visibleItems,undefined)
})
test('AI Test rejects unsupported media, excess items, external URLs and unauthorised or over-quota uploads',async()=>{
 const {call,stop,revoke,visuals}=practiceMedia()
 for(const [kind,parts] of [['voice',[samplePhoto]],['video',[samplePhoto]],['photos',Array(7).fill(samplePhoto)],['photos',['https://example.invalid']],['voice',[]],['raw',[sampleVoice]]]){
  assert.equal((await call('media',sampleMedia(kind,parts))).status,400)
 }
 const media=sampleMedia('photos',[samplePhoto])
 stop()
 assert.equal((await call('media',media)).status,429)
 revoke()
 assert.equal((await call('media',media)).status,403)
 assert.deepEqual(visuals,[])
})
test('AI Test never publishes results after losing access during transcription',async()=>{
 const f=practiceMedia({practiceSpeech:async()=>{f.revoke();return 'Private sample'}})
 assert.equal((await f.call('media',sampleMedia('voice',[sampleVoice]))).status,401)
 assert.equal(f.contexts.length,0)
})

const audibleClip=Buffer.alloc(32000,8)
const spokenVideo=speech=>JSON.stringify({kind:'video',parts:[samplePhoto,samplePhoto],caption:'Living room',speech})
test('AI Test sends the caption, adjacent voice note and spoken inventory with the right frames',async()=>{
 const {call,visuals}=practiceMedia({practiceSpeech:async(_,wav)=>wav.length<500?'Leave the table':'Take the sofa and two boxes upstairs'})
 await call('media',sampleMedia('voice',[sampleVoice]))
 const r=await call('media',spokenVideo(audibleClip.toString('base64')))
 const input=JSON.parse(visuals[0][0].text)
 assert.match(input.notes,/Leave the table\nLiving room/)
 assert.deepEqual(input.narration,[{video:1,firstFrame:1,lastFrame:2,text:'Take the sofa and two boxes upstairs'}])
 assert.match(r.messages[1].body,/two boxes/)
 assert.doesNotMatch(JSON.stringify(r),new RegExp(audibleClip.toString('base64').slice(0,60)))
})
test('Silent videos stay visual, failed speech asks for clarification and sensitive audio stops analysis',async()=>{
 let calls=0
 const {call,visuals}=practiceMedia({practiceSpeech:async()=>{if(++calls===1)throw Error();return 'My bank payment details'}})
 for(const bad of ['ABC','AA==',123,{},''])assert.equal((await call('media',spokenVideo(bad))).status,400)
 await call('media',spokenVideo(Buffer.alloc(32000).toString('base64')))
 assert.equal(calls,0)
 const audio=audibleClip.toString('base64')
 assert.match((await call('media',spokenVideo(audio))).messages.at(-1).sent,/voice note/)
 assert.equal((await call('media',spokenVideo(audio))).messages.at(-1).kind,'review')
 assert.equal(visuals.length,2)
 const f=practiceMedia({practiceSpeech:async()=>{f.revoke();return 'Take one sofa'}})
 assert.equal((await f.call('media',spokenVideo(audio))).status,401)
 assert.equal(f.visuals.length,0)
})
test('WhatsApp combines photos, captions, voice and video speech into one provisional inventory',async t=>{
 const seen=[]
 t.mock.method(globalThis,'fetch',async url=>{
  const id=String(url).split('/').at(-1).split('?')[0]
  if(String(url).startsWith('https://graph.facebook.com/'))return Response.json({url:'https://lookaside.fbsbx.com/'+id,mime_type:id==='10'?'image/jpeg':'video/mp4',file_size:id==='10'?3:2})
  return new Response(id==='10'?Buffer.from('ffd8ff','hex'):id)
 })
 const c={WA_PILOT_TOKEN:'mock',practiceDecode:async()=>({speech:audibleClip,frames:[Buffer.from('a'),Buffer.from('b')]}),
  practiceSpeech:async(_,wav,type)=>{seen.push([type,wav.toString('ascii',0,4),wav.readUInt32LE(24)]);return 'Take the sofa and two boxes off camera'},
  visualRequest:async(_,p)=>{seen.push(JSON.parse(p.input[0].content[0].text));return {text:JSON.stringify(observation([visible('3-seater sofa'),visible('Moving box',2)]))}}}
 const f=fixture(t,{vision:inspectLoad,c,transcribe:async()=> 'Leave the table here'})
 await f.enable()
 f.msg('',sender,mediaInput('audio','13'))
 f.msg('',sender,mediaInput('image','10','Living room'))
 await f.inbound('',sender,mediaInput('video','12'))
 assert.deepEqual(seen[0],['audio/wav','RIFF',16000])
 assert.match(seen[1].notes,/Living room/)
 assert.match(seen[1].notes,/Leave the table/)
 assert.deepEqual(seen[1].narration,[{video:1,firstFrame:2,lastFrame:3,text:'Take the sofa and two boxes off camera'}])
 assert.equal(f.sent.length,1)
 assert.match(f.sent[0].text.body,/1 × 3-seater sofa.*2 × Moving box.*confirm/)
 assert.doesNotMatch(JSON.stringify(f.row()),/off camera/)
 assert.equal(f.row().quote,undefined)
})

test('Saved AI Test history survives restarts, long inactivity, new chats and a change of device until confirmed author deletion',async t=>{
 const dir=fs.mkdtempSync(join(tmpdir(),'archive-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const c={productionStorage:true,APP_SECRET:randomUUID(),practiceAI:async ctx=>{
  assert.ok(ctx.history.length<=18)
  return {record:{},reply:'Which day do you need?'}
 }}
 const staff=k=>k==='guest'?null:{op:k==='reader'?'second':'first',name:k==='reader'?'Reader':'Author'}
 const boot=()=>mediaPractice(c,staff,null,dir)
 let app=boot()
 const call=(key,path,text='',headers={})=>{
  const req=Readable.from([text]);req.headers=headers
  return app(req,'/control/test/'+path,key,(status,d)=>({status,...d}),{reserveTest:()=>true})
 }
 for(let i=0;i<22;i++)assert.equal((await call('one','send','Synthetic chair '+i)).status,200)
 const before=await call('one','history')
 assert.equal(before.messages.length,22)
 const id=before.id
 const now=Date.now()
 t.mock.method(Date,'now',()=>now+365*86400000)
 app=boot()
 assert.deepEqual(await call('one','history'),before)
 assert.equal((await call('reader','team/'+id)).messages[0].body,'Synthetic chair 0')
 assert.equal((await call('reader','team/'+id,'',{'x-test-count':'22'})).messages,undefined)
 assert.equal((await call('guest','team/'+id)).status,403)
 await call('one','clear')
 assert.equal((await call('one','history')).messages.length,0)
 const next=await call('one','send','New test')
 assert.notEqual(id,next.id)
 const old=await call('replacement','team/'+id)
 assert.equal(old.messages.length,22)
 assert.ok(old.chats.find(x=>x.id===id).mine)
 const action='delete/'+id+'/',confirmed={'x-confirm-delete':'yes'}
 assert.equal((await call('reader',action+22,'',confirmed)).status,409)
 assert.equal((await call('replacement',action+22)).status,400)
 assert.equal((await call('replacement',action+21,'',confirmed)).status,409)
 assert.equal((await call('replacement',action+22,'',confirmed)).deleted,true)
 app=boot()
 assert.equal((await call('reader','team/'+id)).messages,undefined)
 assert.equal((await call('one','history')).messages[0].body,'New test')
 const raw=fs.readFileSync(join(dir,'ai-test.sqlite'))
 for(const text of ['New test','Synthetic chair','Which day do you need?','Author'])assert.ok(!raw.includes(text))
 assert.equal((await call('one','delete/'+next.id+'/1','',confirmed)).deleted,true)
 assert.deepEqual((await call('one','history')).messages,[])
 assert.throws(()=>mediaPractice(c,staff,null),/Private test storage required/)
})

test('Team originals are encrypted, seekable, session-bound during upload and removed with the whole saved chat',async t=>{
 const dir=fs.mkdtempSync(join(tmpdir(),'test-files-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const config={productionStorage:true,APP_SECRET:randomUUID(),
  practiceAI:async()=>({record:{},reply:'Which day do you need?'}),
  practiceSpeech:async()=> 'One chair',
  visualRequest:async()=>({text:JSON.stringify(observation([visible('Office chair')]))})}
 const boot=()=>mediaPractice(config,k=>k!=='guest'&&{op:k,name:k},null,dir)
 let app=boot()
 async function call(path,body='',who='author',headers={},method='POST'){
  const req=Readable.from([body]),parts=[]
  req.headers=headers;req.method=method
  const res={writeHead(status,h){this.status=status;this.headers=h},write(b){parts.push(b);return true},end(){},destroy(){assert.fail('unexpected close')}}
  const r=await app(req,'/control/test/'+path,who,(status,d)=>({status,...d}),{reserveTest:()=>true},res)
  return r||{status:res.status,headers:res.headers,bytes:Buffer.concat(parts)}
 }
 const get=(id,who='reader',range)=>call('original/'+id,'',who,{range},'GET')
 const clip=Buffer.concat([Buffer.from('000000186674797069736f6d','hex'),Buffer.alloc(2000100,17)])
 const jpg=Buffer.from(samplePhoto,'base64')
 const photo=await call('upload/photos/new/'+jpg.length+'/0',jpg)
 const photo2=await call('upload/photos/new/'+jpg.length+'/0',jpg)
 const video=await call('upload/video/new/'+clip.length+'/0',clip.subarray(0,2000000))
 assert.equal((await get(photo.id)).status,404)
 assert.equal((await call('upload/photos/new/12/0',Buffer.from('<svg></svg>!'))).status,400)
 const attach=(kind,originals,who)=>call('media',JSON.stringify({kind,parts:[samplePhoto,samplePhoto],originals,speech:kind==='video'?null:undefined,caption:''}),who)
 assert.equal((await attach('photos',[photo.id,photo2.id],'reader')).status,400)
 assert.equal((await attach('video',[video.id])).status,400)
 const next='upload/video/'+video.id+'/'+clip.length+'/2000000'
 assert.equal((await call(next,clip.subarray(2000000),'reader')).status,400)
 assert.equal((await call(next,clip.subarray(2000000))).status,200)
 const a=await attach('photos',[photo.id,photo2.id])
 assert.equal(a.status,200)
 assert.equal((await attach('photos',[photo.id,photo2.id])).status,400)
 assert.equal((await attach('video',[video.id])).status,200)
 const r=await call('media',sampleMedia('voice',[sampleVoice]))
 const voice=r.messages[2].originals[0]
 await call('clear')
 app=boot()
 const view=await call('team/'+a.id,'','reader')
 assert.deepEqual(view.messages.map(m=>m.originals),[[photo.id,photo2.id],[video.id],[voice]])
 assert.equal((await get(voice,'guest')).status,403)
 assert.deepEqual((await get(voice)).bytes,Buffer.from(sampleVoice,'base64'))
 assert.deepEqual((await get(photo.id)).bytes,jpg)
 const partial=await get(video.id,'reader','bytes=1999996-2000008')
 assert.equal(partial.status,206)
 assert.equal(partial.headers['Content-Range'],'bytes 1999996-2000008/'+clip.length)
 assert.equal(partial.headers['Content-Type'],'video/mp4')
 assert.deepEqual(partial.bytes,clip.subarray(1999996,2000009))
 assert.deepEqual((await get(video.id,'reader','bytes=-4')).bytes,clip.subarray(-4))
 assert.equal((await get(video.id,'reader','bytes=4000000-')).status,416)
 assert.ok(!fs.readFileSync(join(dir,'ai-test.sqlite')).includes(clip.subarray(0,100)))
 assert.equal((await call('delete/'+a.id+'/3','','author',{'x-confirm-delete':'yes'})).deleted,true)
 for(const id of [voice,video.id,photo.id,photo2.id])assert.equal((await get(id)).status,404)
 const db=new DatabaseSync(join(dir,'ai-test.sqlite'),{readOnly:true})
 assert.equal(db.prepare('SELECT count(*) AS n FROM testChunks').get().n,0)
 db.close()
})


test('Arabic customer language is carried through the fixed quotation summary and neutral YES confirmation',async t=>{
 const senderAr='963900000111'
 const languages=[]
 const f=fixture(t,{ai:async()=>({...structuredClone(answer),replyLanguage:'ar',reply:'شكراً للتفاصيل.'}),
  translate:async(c,text,language)=>{
   languages.push(language)
   if(text.includes('Please check'))return 'راجع تفاصيل النقلة 2032-04-13، من NR1 1AA إلى CB1 2AB، 1 كنبة. أرسل YES للتأكيد.'
   return text
  }})
 await f.enable()
 await f.inbound('بدي نقل كنبة NR1 1AA إلى CB1 2AB',senderAr)
 assert.equal(f.row(senderAr).state,'Confirming details')
 assert.match(f.sent[0].text.body,/راجع تفاصيل النقلة/)
 await f.inbound('YES',senderAr)
 assert.match(f.sent[1].text.body,/شكراً/)
 assert.equal(f.row(senderAr).state,'Price review')
 assert.deepEqual(languages,['ar','ar'])
})

test('Language follows customer text and not the phone prefix; neutral confirmations inherit the model language',async t=>{
 const french='447700900111'
 const languages=[]
 const f=fixture(t,{ai:async()=>({...structuredClone(answer),replyLanguage:'fr',reply:'Merci pour les détails.'}),
  translate:async(c,text,language)=>{languages.push(language);return 'Veuillez confirmer les détails.'}})
 await f.enable()
 await f.inbound('Bonjour, je souhaite déménager. Furniture quote NR1 1AA à CB1 2AB ?',french)
 await f.inbound('YES',french)
 assert.deepEqual(languages,['fr','fr'])
 assert.equal(f.row(french).state,'Price review')
})
