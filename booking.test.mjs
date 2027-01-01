import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {bookingIntent} from './src/intent.js'
import {requests,amounts,bookingResolved} from './src/requests.js'
import {booking} from './src/booking.js'
import {operations} from './src/ops.js'
import {hub} from './src/hub.js'
import {pricing} from './src/pricing.js'
import {pilot} from './src/pilot.js'
import {owner,phone,account} from './src/control.js'
import {invoice} from './src/deposit.js'
import {approvals} from './src/approvals.js'

test('Acceptance, choice and payment are distinct from questions and cancellation',()=>{
 for(const s of ['Can I proceed with the quote?', 'Please book it','I want to go ahead','اريد الحجز'])assert.ok(bookingIntent(s))
 for(const s of ['How do I book?', 'I don’t want to proceed','Cancel my booking','Compare Standard and Affordable','Is Tuesday free?','Standard'])assert.equal(bookingIntent(s),undefined)
 assert.equal(bookingIntent('Affordable please',true).tier,'Affordable')
 assert.equal(bookingIntent('I’ve paid the deposit').paid,true)
 assert.deepEqual(amounts('350.02'),{total:'350.02',deposit:'87.51',balance:'262.51'})
 for(const file of ['booking','panel','moves'])new Function(readFileSync('src/'+file+'.html','utf8').split('<script>')[1].split('</script>')[0])
})
function fixture(t){
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 const user={name:'Test team'},sender='447700900123',id='test',day='2032-01-03'
 const get=(s,...p)=>db.prepare(s).get(...p),run=(s,...p)=>db.prepare(s).run(...p)
 db.exec('CREATE TABLE trips(id TEXT PRIMARY KEY,day TEXT,details TEXT,until INTEGER,notices TEXT)')
 const ops=operations(db)
 hub(db,{})
 const queue=pricing({},{db,get,run,access:()=>user})
 const move={dateISO:day,pickup:'Sample NR1 1AA',dropoff:'Sample CB1 2AB',inventory:'Test chair',access:'Ground'}
 const p={engine:1,whatsappSender:sender,standard:{total:'320.00'},affordable:{total:'280.00'},volume:2,t:90}
 const at=Date.now()-1000
 run('INSERT INTO testQuotes VALUES(?,?,?,?,?,NULL,NULL)',id,7,at,JSON.stringify(move),JSON.stringify(p))
 run("INSERT INTO priceSends VALUES(?,?,?,?,'Accepted with messages','a','b')",id,7,at,'synthetic')
 for(const k of ['a','b'])queue.receipt(k,'delivered')
 let data={}
 const desk=requests({db,owner:sender,tx:f=>f(),store:{load:()=>structuredClone(data),save:v=>data=structuredClone(v)}})
 const cal={fresh:true,start:'2032-01-01',end:'2032-02-01',busy:[]}
 const sync={view:()=>cal}
 const handler=booking(db,{inbox:{bookings:desk},sync},ops)
 const call=(action,x)=>handler({...x,action},user,'2032-01-01',(status,result)=>[status,result])
 return {desk,db,call,user,cal,sync}
}
test('Private inbound handoff reaches the queue and retains the quotation without real WhatsApp',async t=>{
 const {desk}=fixture(t)
 const gate={echo(){},permit:()=>1,valid:()=>true,command(){},own(){},dispatch:(a,b,f)=>f(),inbox:{bookings:desk,mark(){},pair:()=>assert.fail('changed quote')}}
 const sent=[]
 const bot=pilot({APP_SECRET:'test',WA_PILOT_TOKEN:'test',OPENAI_API_KEY:'test'},async()=>({review:true,reply:'',record:{}}),async(a,b,x)=>{sent.push(x.text.body);return {messages:[{id:'response'}]}},mkdtempSync(join(tmpdir(),'request-')),gate)
 const event={object:'whatsapp_business_account',entry:[{id:account,changes:[{field:'messages',value:{metadata:{phone_number_id:phone},messages:[{id:'one',type:'text',from:owner,timestamp:Math.floor(Date.now()/1000),text:{body:'I want to proceed with the quotation'}}]}}]}]}
 bot.receive(event);bot.receive(event);await bot.drain()
 assert.equal(desk.count(),1)
 assert.equal(sent.length,1)
 assert.match(sent[0],/Standard or Affordable/)
 const r=desk.list()[0]
 desk.close({requestId:r.id,requestRev:r.rev},{name:'tester'})
 assert.equal(desk.count(),0)
})
test('Staff approval checks availability. Only verified payment creates a single booking and calendar plan',t=>{
 const {desk,db,call,cal,user,sync}=fixture(t)
 desk.capture({body:'Please proceed',ref:'1'})
 desk.capture({body:'Standard please',ref:'2'})
 const [r]=desk.list()
 assert.equal(r.tier,'Standard')
 assert.equal(desk.count(),1)
 const request={requestId:r.id,requestRev:r.rev,quoteId:'test',quoteRev:7,tier:'Standard'}
 const form=desk.load(request).form
 const x={...form,...request,name:'Sample Person',from:'12 Road NR1 1AA',to:'4 Road CB1 2AB',out:'12',home:'82',driver:'__PRIVATE_LABEL_1__',van:'Transit',crew:'2',invoice:'TEST01',start:'08:00',pickup:15,extra:0,stairs:0,method:'Bank'}
 cal.fresh=false
 assert.equal(call('requestPreview',x)[0],400)
 cal.fresh=true
 cal.busy=[['Transit','2032-01-03T08:00','2032-01-03T09:00']]
 assert.equal(call('requestPreview',x)[0],400)
 cal.busy=[]
 const preview=call('requestPreview',x)
 assert.equal(preview[0],200,preview[1].message)
 const check={...x,checked:true,signature:preview[1].signature}
 assert.equal(call('requestApprove',{...check,day:'2032-01-04'})[0],400)
 const [status,approval]=call('requestApprove',check)
 assert.equal(status,200,approval.message)
 assert.equal(call('requestApprove',check)[0],400)
 assert.equal(db.prepare('SELECT count(*) n FROM trips').get().n,0)
 assert.ok(invoice(desk.list()[0].plan,['Example Bank'],'2032-01-01','2032-01-02','').toString().startsWith('%PDF-'))
 desk.capture({body:'I have paid',ref:'3'})
 const row=desk.list()[0]
 assert.equal(row.reported,true)
 const v={...x,requestRev:row.rev,paid:'80',depositDate:'2032-01-01',items:'https://example.org/items',sign:'https://example.org/document'}
 assert.throws(()=>desk.reserve(v,user))
 assert.equal(call('preview22',{...v,paid:'79.99'})[0],400)
 assert.equal(call('preview22',{...v,total:'330.00'})[0],400)
 const [n,p]=call('preview22',v)
 assert.equal(n,200,p.message)
 const final={...v,verified:true,signature:p.signature}
 assert.equal(call('confirm22',final)[0],400)
 final.paymentVerified=true
 const [code,result]=call('confirm22',final)
 assert.equal(code,201,result.message)
 assert.equal(call('confirm22',final)[0],400)
 assert.equal(desk.count(),0)
 const google=approvals(db,{},sync)
 const [ok,output]=google.action({id:result.id,action:'writerPreview'},user,(s,o)=>[s,o])
 assert.equal(ok,200,output.message)
 assert.deepEqual(output.job.events.map(e=>e.kind),['Collection','Delivery','Returning Home'])
 assert.match(output.job.events[0].description,/Inventory checklist/)
 assert.doesNotMatch(output.job.events[1].description,/Inventory checklist/)
 assert.match(output.job.events[1].description,/quotation PDF/)
 assert.match(output.job.events[1].description,/Google review/)
 for(const event of output.job.events.slice(0,2)){
  assert.match(event.description,/moves#sign-/)
  assert.match(event.description,/moves\?review=qr/)
  assert.doesNotMatch(event.description,/Share Google|docuseal/i)
 }
 assert.ok(output.job.events[0].location.includes(output.job.events[0].address))
 assert.equal(output.connected,false)
 // Same private conversation, new quote. A price edit or date change
 // alone must not unlock a duplicate booking.
 assert.equal(desk.restore('test',7),false)
 db.exec("UPDATE testQuotes SET rev=8,move=json_set(move,'$.dateISO','2032-01-05')")
 assert.equal(desk.restore('test',8),false)
 db.exec("UPDATE testQuotes SET move=json_set(move,'$.inventory','Two desks','$.dateISO','2032-01-03')")
 assert.equal(desk.restore('test',8),false)
 db.exec("UPDATE testQuotes SET move=json_set(move,'$.dateISO','2032-01-05')")
 assert.equal(desk.restore('test',8),true)
 const next=desk.list()[0]
 const second={...x,requestId:next.id,requestRev:next.rev,quoteRev:8,day:'2032-01-05',inventory:'Two desks',invoice:'TEST02'}
 db.exec("UPDATE priceSends SET rev=8")
 const secondPreview=call('requestPreview',second)
 assert.equal(secondPreview[0],200,secondPreview[1].message)
 const issued=call('requestApprove',{...second,checked:true,signature:secondPreview[1].signature})
 assert.equal(issued[0],200,issued[1].message)
 const paid=call('preview22',{...v,...second,requestRev:issued[1].rev})
 assert.equal(paid[0],200,paid[1].message)
 assert.equal(db.prepare('SELECT count(*) n FROM trips').get().n,1)
})
test('Recovery queues a missed request once, without approving the move',t=>{
 const {desk}=fixture(t)
 const saved={history:[{body:'Please proceed with Affordable',sent:'We need to check the price.'}],job:'test',t:Date.now()}
 desk.recover(saved);desk.recover(saved)
 assert.equal(desk.count(),1)
 const [row]=desk.list()
 assert.equal(row.tier,'Affordable')
 assert.equal(row.stage,'Review')
 assert.equal(desk.restore('test',7),false)
 assert.equal(row.choices[0].affordable,'280.00')
 assert.throws(()=>desk.load({requestId:row.id,requestRev:row.rev,tier:'Standard',quoteId:'test',quoteRev:7}))
})
test('Team can recover a missed request only for a delivered current pair',t=>{
 const {desk}=fixture(t)
 assert.equal(desk.restore('test',6),false)
 assert.equal(desk.restore('test',7),true)
 assert.equal(desk.restore('test',7),false)
 assert.equal(desk.count(),1)
})
test('A private draft can alert staff but only a delivered pair unlocks the booking form',t=>{
 const {desk,db}=fixture(t)
 db.exec("DELETE FROM priceReceipts")
 assert.equal(desk.restore('test',7),true)
 const [r]=desk.list()
 assert.equal(r.choices[0].delivered,false)
 const x={requestId:r.id,requestRev:r.rev,quoteId:'test',quoteRev:7,tier:'Standard'}
 assert.throws(()=>desk.load(x))
 db.exec("INSERT INTO priceReceipts VALUES('a',1,'delivered',0),('b',1,'read',0)")
 assert.equal(desk.load(x).form.total,'320.00')
 assert.equal(desk.list()[0].choices[0].delivered,true)
})

import {bookingChat,details} from './src/booking-chat.js'
test('Direct Reviews checks the private quote, collects details, requires verified funds and exports once',async t=>{
 const {db,desk,user,cal,sync}=fixture(t)
 db.exec('DELETE FROM priceSends')
 db.exec("UPDATE testQuotes SET refs=json_set(refs,'$.inputs.toBase',90,'$.inputs.toPickup',18)")
 desk.capture({body:'Please book it',ref:'one',job:'test'})
 const sent=[],actions=[]
 t.mock.method(globalThis,'fetch',async(url,x)=>{
  assert.match(url,/graph.facebook.com/)
  const m=JSON.parse(x.body)
  assert.equal(m.to,desk.owner)
  sent.push(m.text.body)
  return {ok:true,json:async()=>({messages:[{id:'mock'+sent.length}]})}
 })
 const reply=(x,u,send)=>{actions.push(x.action);return send(200,{hash:'mock'})}
 const c={inbox:{bookings:desk,enabled:()=>true},sync,WA_PILOT_TOKEN:'fixture',writer:{action:reply,status:()=>({state:'Approved'})}}
 const chat=bookingChat(db,c,booking(db,c,operations(db)),reply)
 const current=()=>user
 const call=(action,extra={})=>{
  const r=desk.list()[0]
  return chat.action({action,requestId:r?.id,requestRev:r?.rev,tier:'Standard',quoteId:'test',quoteRev:7,...extra},user,'2032-01-01',(s,v)=>({...v,s}),current)
 }
 let preview=await call('quickPreview')
 assert.equal(preview.s,200,preview.message)
 assert.match(preview.summary,/07:00–/)
 assert.match(preview.summary,/07:30–10:30/)
 cal.busy=[['Transit','2032-01-03T07:00','2032-01-03T10:00']]
 const approve=()=>call('quickApprove',{approve:true,proof:preview.proof})
 assert.equal((await approve()).s,409)
 cal.busy=[]
 assert.equal((await approve()).s,200)
 assert.equal((await approve()).s,409)
 assert.equal(sent.length,1)
 desk.receipt('mock1','delivered')
 assert.equal(desk.list()[0].quick.delivery,'delivered')
 const inbound=s=>chat.incoming(s,()=>true,'mock-in')
 assert.match(await inbound('YES'),/full billing name/)
 const remaining=await inbound('My full name is Jamie Example')
 assert.doesNotMatch(remaining,/full billing name/i)
 assert.match(remaining,/full collection address/)
 assert.equal(desk.list()[0].quick.name,'Jamie Example')
 assert.match(await inbound('5 Test Lane NR1 1AA\n4 Test Road ZZ1 1ZZ'),/full delivery address/)
 const summary=await inbound('4 Test Road CB1 2AB')
 assert.match(summary,/Bill to: Jamie Example\n/)
 assert.match(summary,/reply YES/)
 assert.equal(desk.list()[0].plan,undefined)
 assert.equal((await call('quickInvoiceReview')).s,409)
 cal.fresh=false
 assert.match(await inbound('YES'),/check the invoice status/)
 const stalled=desk.list()[0]
 assert.equal(stalled.quick.confirmed,true)
 assert.equal(stalled.plan,undefined)
 assert.match((await call('quickInvoiceReview')).message,/fresh calendar/)
 cal.fresh=true
 const review=await call('quickInvoiceReview')
 assert.equal(review.s,200,review.message)
 assert.match(review.summary,/Jamie Example/)
 assert.match(review.summary,/Deposit £80.00/)
 assert.equal(desk.list()[0].rev,stalled.rev)
 assert.equal((await call('quickInvoice',{approve:true,proof:'wrong'})).s,409)
 assert.equal(desk.list()[0].plan,undefined)
 assert.equal(sent.length,1)
 // The fixture has no payment template. Review must remain available.
 assert.equal((await call('quickInvoice',{approve:true,proof:review.proof})).s,409)
 assert.equal((await call('quickInvoiceReview')).s,200)
 const r=desk.list()[0]
 assert.ok(r.plan)
 assert.equal(r.dispatch,undefined)
 assert.equal((await call('quickVerify')).s,409)
 desk.reserve({requestId:r.id,requestRev:r.rev},user)
 desk.accepted(r.id,'mock2')
 assert.equal((await call('quickInvoiceReview')).s,409)
 assert.equal((await call('quickInvoice',{approve:true,proof:review.proof})).s,409)
 await inbound('I paid')
 assert.equal(desk.list()[0].reported,true)
 const funds={paymentVerified:true,invoice:r.plan.invoice,amount:r.plan.deposit}
 assert.equal((await call('quickVerify',{...funds,amount:'1'})).s,409)
 cal.busy=[['Transit','2032-01-03T07:00','2032-01-03T10:00']]
 assert.equal((await call('quickVerify',funds)).s,409)
 assert.equal(db.prepare('SELECT count(*) n FROM trips').get().n,0)
 cal.busy=[]
 const saved=await call('quickVerify',funds)
 assert.equal(saved.s,200,saved.message)
 assert.equal((await call('quickVerify',funds)).s,409)
 assert.deepEqual(actions,['writerPreview','writerApprove'])
 assert.equal(sent.length,3)
 for(const term of ['keys','specific time','valuable','loose items','parking'])assert.ok(sent[2].includes(term))
 assert.match(sent[0],/morning collection · same-day delivery/)
 assert.match(sent[1],/Collection: morning/)
 assert.doesNotMatch(sent.join(' '),/07:30|10:30/)
 assert.match(chat.notices()[0],/Confirmed in Team/)
 assert.equal(desk.list().length,0)
 assert.equal(details({fromQuote:'NR1 1AA'},'NR1 1AA').from,undefined)
})

import {sealValues} from './src/seal.js'
import {checks,confirmation,full,savedPDF} from './src/driver.js'
test('Move pack preserves addresses, postcode fields, counts and agreed terms',()=>{
 const job={day:'2032-02-03',window:'09:30–12:30',crew:'2',from:'1 Example Street /, ab12cd',to:'2 Example Lane, XY2 3AB',inventory:'1 sofa, 2 x chairs; 3 seater sofa',total:26000,paid:6500,access:'Ground → First',method:'Unspecified'}
 assert.equal(full(job.from),'1 Example Street, AB1 2CD')
 const fields=['Collection Zip Code','Delivery Zip Code','Customer'].map(name=>({name,type:'text'}))
 assert.deepEqual(sealValues({fields},{Customer:'name'},{...job,name:'Example'}),{'Collection Zip Code':'AB1 2CD','Delivery Zip Code':'XY2 3AB',Customer:'Example'})
 assert.deepEqual(checks('Boxes x2 · one desk'),['Boxes · 1 of 2','Boxes · 2 of 2','one desk'])
 assert.equal(sealValues({fields:[{name:'Date',type:'text'}]},{Date:'day'},job).Date,'03/02/2032')
 assert.deepEqual(checks(job.inventory),['1 sofa','chairs · 1 of 2','chairs · 2 of 2','3 seater sofa'])
 const msg=confirmation(job,'2032-02-02')
 for(const part of ['Collection: morning','three-hour collection window','30 minutes','£195.00','Ground → First','A team of movers','20 metres','Move Details'])assert.ok(msg.includes(part))
 assert.doesNotMatch(msg,/cash|undefined/)
 assert.doesNotMatch(confirmation({...job,extras:'Pack desk',paid:26000},job.day),/Not including|to be paid|day before/)
})
test('Archived quote uses only the agreed tier, recipient, amount and exact revision',()=>{
 const pdf=Buffer.from('%PDF-synthetic')
 const job={quoteId:'synthetic',quoteRev:4,tier:'Affordable',phone:'example',total:25000}
 const db={prepare:()=>({get:(id,rev)=>rev===4&&{refs:JSON.stringify({whatsappSender:'example',affordable:{total:250}}),affordable:pdf}})}
 assert.equal(savedPDF(db,job),pdf.toString('base64'))
 for(const change of [{quoteRev:5},{tier:'Standard'},{total:22000},{phone:'unrelated'}])assert.equal(savedPDF(db,{...job,...change}),undefined)
})

import vm from 'node:vm'
import {createHmac,randomUUID} from 'node:crypto'
test('Google writer reconciles only exact events, retries without duplicating invoices and reports mismatches',()=>{
 const code=readFileSync('src/writer.gs','utf8')
 const job={day:'2031-02-13',depositDate:'2031-02-01',invoice:'TEST',start:'08:00',end:'14:00',van:'Transit',events:['Collection','Delivery','Returning Home'].map((kind,i)=>({kind,title:kind,start:['08:00','10:00','12:00'][i],end:['10:00','12:00','14:00'][i],description:'https://docuseal.vanooo.co.uk/s/example'}))}
 job.row=[job.day,'Private',job.invoice,'Example','WhatsApp','From A to B',2,'','',job.depositDate,50,'',200,50]
 const header=['Type','Invoice/Number','Name','Job','Title','People','','','Deposite date','Deposit','','Invoice price','Paid']
 const events=[],reports=[]
 let writes=0,saved=null,repair=false,loseResponse=true
 const blank=()=>Array(14).fill('')
 const target={isBlank:()=>!saved,canEdit:()=>true,getCell:()=>({setNumberFormat(){}}),getRow:()=>4,getValues:()=>[saved],
  setValues:([row])=>{assert.equal(saved,null);writes++;saved=row;if(loseResponse){loseResponse=false;throw Error('connection')}}}
 const sheet={getParent:()=>({getSpreadsheetTimeZone:()=>''}),getMaxRows:()=>10,getRange:(r,c,h)=>r===1?{getDisplayValues:()=>[header]}:h===7?{getDisplayValues:()=>[(saved||blank()).map(String)],getFormulas:()=>[blank()]}:target}
 const cal={getEvents:()=>events,createEvent:(title,a,b,opts)=>{
  events.push({getTitle:()=>title,getStartTime:()=>a,getEndTime:()=>b,getDescription:()=>opts.description});return {setColor(){}}
 }}
 const ctx={LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},CalendarApp:{getCalendarById:()=>cal,EventColor:{}},SpreadsheetApp:{openById:()=>({getSheetByName:()=>sheet}),flush(){}},Utilities:{parseDate:s=>new Date(s.replace(' ','T')+':00Z'),formatDate:(d,z)=>{if(z!=='Etc/GMT')throw Error('Invalid timeZone');return d.toISOString().slice(0,10)},sleep(){}},console:{error(){}}}
 vm.runInNewContext(code,ctx)
 ctx.postTeam=({op,stage})=>{
  if(op==='report')reports.push(stage)
  if(op==='check')return {ok:true}
  return (repair?op==='sheet':op==='poll')?{id:'example',job,sheetOnly:repair}:{}
 }
 ctx.approvedMoves()
 assert.equal(reports.pop(),'Google saved')
 assert.equal(events.length,3);assert.equal(writes,1)
 // Range.getValues returns native Date objects for formatted serial date cells.
 for(const i of [0,9])saved[i]=new Date((saved[i]-25569)*86400000)
 ctx.Date=Date
 repair=true;ctx.approvedMoves()
 assert.equal(reports.pop(),'Google saved');assert.equal(writes,1)
 saved[12]=250;ctx.approvedMoves()
 assert.equal(reports.pop(),'Sheet check - invoice');assert.equal(writes,1)
 saved=null;ctx.approvedMoves()
 assert.equal(reports.pop(),'Google saved');assert.equal(writes,2);assert.equal(events.length,3)
 saved=null;events.pop();ctx.approvedMoves()
 assert.equal(reports.pop(),'Sheet check - calendar');assert.equal(writes,2)
})
test('Only the admin can recover a stalled sheet and recovery cannot queue calendar writes',async t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close())
 db.exec('CREATE TABLE trips(id TEXT,details TEXT);CREATE TABLE bookings22(id TEXT);CREATE TABLE work(id TEXT,data TEXT)')
 const j={day:'2031-02-13',van:'Transit',phone:'example',invoice:'TEST',name:'Example',from:'1 Example AB1 2CD',to:'2 Example AB1 2EF',sign:'https://example.org',total:20000,paid:5000,deposit:5000,depositDate:'2031-02-01',events:[{kind:'Collection',location:'AB1 2CD'},{kind:'Delivery',location:'AB1 2EF'}]}
 db.prepare('INSERT INTO trips VALUES(?,?)').run('id',JSON.stringify(j))
 db.exec("INSERT INTO bookings22 VALUES('id');INSERT INTO work SELECT * FROM trips")
 const writer=approvals(db,{APP_SECRET:'sample'},{view:()=>({fresh:false})})
 const key=createHmac('sha256','sample').update('approved-bookings-23').digest('hex')
 const call=async(op,stage)=>{
  const body=Buffer.from(JSON.stringify({op,id:'id',nonce:randomUUID(),at:Date.now(),stage}))
  const i=body.indexOf(194)+1
  return writer.receive({method:'POST',headers:{'x-approval':createHmac('sha256',key).update(body).digest('hex')},async *[Symbol.asyncIterator](){yield body.subarray(0,i);yield body.subarray(i)}},(s,d)=>({s,...d}))
 }
 db.prepare('INSERT INTO exports23 VALUES(?,?,?,?,?)').run('id','Processing','admin',Date.now()-1000000,'old')
 assert.equal((await call('report','Events created · check sheet')).s,200)
 const action=admin=>writer.action({action:'writerRepair',id:'id',invoice:'TEST'},{name:'staff',admin},s=>s)
 assert.equal(action(false),409);assert.equal(action(true),200)
 assert.equal((await call('poll')).ok,false)
 assert.equal((await call('sheet')).sheetOnly,true)
 assert.equal((await call('sheet')).ok,false)
 await call('report','Google saved')
 assert.equal(action(true),409);assert.equal(writer.status('id').state,'Google saved')
})

import {period,windowMessage,bookingAnswer} from './src/timing.js'
import {compose} from './src/compose.js'
import {openings} from './src/availability.js'
test('Only the separate day-before update shares a three-hour window, from noon UK in summer and winter',()=>{
 for(const [day,noon] of [['2032-01-10','2032-01-09T12:00:00Z'],['2032-07-10','2032-07-09T11:00:00Z']]){
  const job={day,window:'12:00–15:00',total:10000,paid:2500,crew:2,from:'Origin',to:'Destination',inventory:'Desk'}
  const at=Date.parse(noon)
  assert.match(bookingAnswer(job,at-1),/afternoon/)
  assert.doesNotMatch(bookingAnswer(job,at-1),/12:00|15:00/)
  assert.equal(windowMessage(job,at-1),'')
  assert.match(windowMessage(job,at),/12:00–15:00 UK time/)
  assert.doesNotMatch(bookingAnswer(job,at+7*3600000),/12:00–15:00/)
  assert.equal(windowMessage(job,at+86400000),'')
  assert.equal(windowMessage({...job,window:'12:00–14:30'},at),'')
  assert.doesNotMatch(confirmation(job,day),/12:00|15:00|evening before/)
 }
 assert.equal(period('11:30–14:30'),'morning')
 assert.equal(period('12:00–15:00'),'afternoon')
})
test('Availability and AI replies do not promise clock times',()=>{
 const ctx={incoming:{receivedUK:'2032-02-01',relativeMoveDate:'2032-02-03',body:'Are you available?'},history:[]}
 const result=compose({record:{},reply:'We can collect between 9 and 12.'},ctx)
 assert.doesNotMatch(result.text,/between 9 and 12/)
 const busy=['Transit','Luton'].map(v=>[v,'2032-02-03T07:00','2032-02-03T13:00'])
 const reply=openings(()=>({fresh:true,start:'2032-02-01',end:'2032-02-05',busy}),ctx,result).text
 assert.match(reply,/afternoon/)
 assert.doesNotMatch(reply,/13:00|16:00/)
})

test('Move confirmation acknowledges review without disclosing dispatch checks',()=>{
 const a={quoteReady:true,record:{inventory:'Table'},reply:'Thanks for confirming. We still need to check van and crew availability.'}
 const r=compose(a,{incoming:{body:'Correct'},history:[]})
 assert.match(r.text,/Our team will review the details and get back to you shortly/)
 assert.doesNotMatch(r.text,/crew|availability/)
})

import {build} from './src/booking.js'
import {proposal} from './src/booking-chat.js'
import {vehicleFor,spaceFor} from './src/load-plan.js'
test('Transit and Luton limits agree at the boundary and manual bookings include both trips',t=>{
 const {cal}=fixture(t)
 const x={name:'Test Person',day:'2032-01-03',phone:'447700900000',from:'Example NR1 1AA',to:'Example CB1 2AB',inventory:'Boxes',out:10,home:10,drive:15,driver:'__PRIVATE_LABEL_1__',van:'Transit',crew:'2',tier:'Standard',invoice:'TEST',start:'07:00',pickup:15,extra:0,stairs:0,method:'Bank',total:200,deposit:50}
 const check=(volume,van='Transit',back='')=>build({...x,volume,van,back},'2032-01-01',cal,[],true)
 assert.equal(check(7).j.events.length,3)
 assert.throws(()=>check(7.001),/Luton/)
 assert.equal(check(8,'Transit',25).j.events.length,5)
 assert.throws(()=>check(14.01,'Transit',25),/capacity/)
 assert.equal(check(20,'Luton').j.events.length,3)
 assert.throws(()=>check(20.01,'Luton'),/return drive/)
 assert.equal(check(21,'Luton',20).j.events.length,5)
 assert.throws(()=>check(40.1,'Luton',20),/capacity/)
 assert.deepEqual([0,7,7.001,20,20.001].map(vehicleFor),['','Transit','Luton','Luton','Review multiple trips or vans'])
})
test('Automatic proposal uses the larger planning allowance without changing prices or adding the same items twice',t=>{
 const {cal}=fixture(t)
 const move={pickup:'Example NR1 1AA',dropoff:'Example CB1 2AB'}
 const q={id:'test',rev:1,day:'2032-01-03',from:move.pickup,to:move.dropoff,inventory:'Sample',volume:6,standard:'320.00'}
 const suggest=upper=>proposal(q,'Standard',{volume:q.volume,t:25,m:20,inputs:{toBase:20,toPickup:15},visual:{upper}},move,cal,[],Date.parse('2032-01-01'),'447700900000')
 assert.equal(spaceFor({volume:7,visual:{upper:5}}),7)
 assert.equal(suggest(7).van,'Transit')
 const j=suggest(7.001)
 assert.equal(j.van,'Luton')
 assert.equal(j.volume,'7.01')
 assert.equal(j.total,'320.00')
 assert.throws(()=>suggest(20.01),/Moves/)
 cal.busy=[['Luton','2032-01-03T00:00','2032-01-04T00:00']]
 assert.throws(()=>suggest(8),/slot/)
})

test('Invoice replies accept conversational billing names without overwriting known details',()=>{
 const pending={name:'',from:'Collection',to:'Delivery'}
 for(const text of ['Jamie Example','My full name is Jamie Example.','my name is Jamie Example','Full billing name: Jamie Example','My full billing name is Jamie Example','Yes, my full name is Jamie Example!',"My name’s Jamie Example",'Name:Jamie Example']){
  assert.deepEqual(details(pending,text),{...pending,name:'Jamie Example'})
 }
 for(const text of ['My full name is','My full name is Happy','My full name is not available','My full name is Jamie Example?','Please send the invoice','My full name is Jamie Example please book']){
  assert.deepEqual(details(pending,text),pending)
 }
 assert.equal(details({...pending,name:'Example Person'},'My full name is Jamie Example').name,'Example Person')
})

test('Named staff can remove only a confirmed snapshot, with backup and authenticated Google acknowledgement',async t=>{
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 const {moves}=await import('./src/moves.js')
 moves(db,()=>null)
 const id=randomUUID(),j={day:'2031-02-13',name:'Example',van:'Transit',invoice:'EXAMPLE',requestId:randomUUID(),start:'08:00',drop:'09:00',end:'10:00'}
 db.prepare("INSERT INTO trips(id,day,details,notices) VALUES(?,?,?,?)").run(id,j.day,JSON.stringify(j),'{"signedForm":{"at":1}}')
 db.prepare('INSERT INTO work VALUES(?,1,?)').run(id,JSON.stringify({...j,paid:2000}))
 db.prepare('INSERT INTO cases21 VALUES(?,1,?)').run('case',JSON.stringify({job:id,stage:'Confirmed'}))
 let copy,broken=true
 const writer=approvals(db,{APP_SECRET:'example',archiveJob:()=>({save:r=>{if(broken)throw Error();copy=JSON.parse(JSON.stringify(r))},load:()=>copy})},{})
 const act=(action,opts={},u={name:'Staff'})=>writer.action({id,action,...opts},u,(status,d)=>({status,...d}))
 const call=async(op,opts={})=>{
  const bytes=Buffer.from(JSON.stringify({op,id,nonce:randomUUID(),at:Date.now(),...opts}))
  const key=createHmac('sha256','example').update('approved-bookings-23').digest('hex')
  return writer.receive({method:'POST',headers:{'x-approval':createHmac('sha256',key).update(bytes).digest('hex')},async *[Symbol.asyncIterator](){yield bytes}},(status,d)=>({status,...d}))
 }
 assert.equal(act('writerDeletePreview').status,409)
 await call('removals')
 assert.equal(act('writerDeletePreview',{},{}).status,403)
 const {hash}=act('writerDeletePreview')
 assert.equal(act('writerDelete',{hash}).status,400)
 assert.equal(act('writerDelete',{hash,confirm:true}).status,409)
 broken=false
 db.exec('UPDATE work SET rev=2')
 assert.equal(act('writerDelete',{hash,confirm:true}).status,409)
 assert.equal(act('writerDelete',{hash:act('writerDeletePreview').hash,confirm:true}).status,200)
 assert.equal(JSON.parse(copy.snapshot.work.data).paid,2000)
 assert.equal(JSON.parse(copy.snapshot.trip.notices).signedForm.at,1)
 assert.equal(db.prepare('SELECT id FROM trips').get(),undefined)
 assert.equal(db.prepare('SELECT id FROM work').get(),undefined)
 assert.equal(JSON.parse(db.prepare('SELECT data FROM cases21').get().data).job,'')
 assert.equal(act('writerHealth').removalConnected,true)
 assert.ok(bookingResolved(db,j.requestId))
 assert.ok(!bookingResolved(db,randomUUID()))
 const task=await call('removals')
 assert.equal(task.id,id)
 assert.equal((await call('removals')).ok,false)
 await call('removed',{stage:'verified',lease:task.lease-1})
 assert.equal(writer.status(id).state,'Removal processing')
 assert.equal(task.job.reference,j.requestId)
 await call('removed',{stage:'verified',lease:task.lease,calendar:'removed',sheet:'absent'})
 assert.equal(writer.removals()[0].sheet,'absent')
 assert.equal(writer.status(id).state,'Removal complete')
})

test('Calendar and sheet removal refuses ambiguous matches and resumes safely after partial failure',()=>{
 const events=['Collection','Delivery','Returning Home'].map((kind,i)=>({kind,title:kind,start:['08:00','09:00','10:00'][i],end:['09:00','10:00','11:00'][i]}))
 const job={events,invoice:'EX',van:'Transit',day:'2031-01-01',start:'08:00',end:'11:00',name:'Example',sign:'https://example.org/sign',expected:true,linked:true}
 let duplicate=true,fail=true,props=new Map(),saved=[Date.parse(job.day)/86400000+25569,'Private','EX','Example']
 const local=t=>Date.parse(job.day+'T'+t+':00Z')
 const live=events.map(e=>({getTitle:()=>e.title,getId:()=>e.kind,getDescription:()=>job.sign,getStartTime:()=>local(e.start),getEndTime:()=>local(e.end),getGuestList:()=>[],isRecurringEvent:()=>false,deleteEvent(){
  if(e.kind==='Delivery'&&fail)throw Error('mock outage')
  live.splice(live.indexOf(this),1)
 }}))
 const range={getValues:()=>[saved],canEdit:()=>true,getFormulas:()=>[[]],clearContent(){saved=null}}
 const sheet={getParent:()=>({getSpreadsheetTimeZone:()=>''}),getMaxRows:()=>10,getRange:(r,c)=>r===1?{getDisplayValues:()=>[['','','Invoice/Number','Name','','','','','','','','','Invoice price','']]}:c===3?{getDisplayValues:()=>duplicate?[['EX'],['EX']]:saved?[['EX']]:[['']]}:range}
 const ctx={PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k),setProperty:(k,v)=>props.set(k,v)})},CalendarApp:{getCalendarById:()=>({getEventsForDay:()=>live})},SpreadsheetApp:{openById:()=>({getSheetByName:()=>sheet}),flush(){}},Utilities:{parseDate:s=>Date.parse(s.replace(' ','T')+':00Z')}}
 vm.runInNewContext(readFileSync('src/writer.gs','utf8')+'\n'+readFileSync('src/removals.gs','utf8'),ctx)
 const later={getTitle:()=>'Returning Home',getDescription:()=>'',getStartTime:()=>local('19:00')}
 live.push(later)
 const remove=()=>ctx.removeTeamCopies('job',job)
 const original=live.slice(0,3),row=saved
 assert.equal(remove().sheet,'review')
 assert.equal(live.length,3)
 assert.ok(saved)
 duplicate=false
 fail=false
 const retry=remove()
 assert.equal(retry.calendar,'removed')
 assert.equal(retry.sheet,'removed')
 assert.deepEqual(live,[later])
 assert.equal(saved,null)
 remove()
 props.clear()
 // A user already removed the sheet row and one calendar event.
 job.reference=randomUUID()
 for(const e of original.slice(0,2)){
  const title=e.getTitle()
  e.getTitle=()=>'Test | '+title
  e.getDescription=()=>'https://example.org/control/moves?quote='+job.reference
  live.push(e)
 }
 const legacy=remove()
 assert.equal(legacy.sheet,'absent')
 assert.equal(legacy.calendar,'removed')
 assert.deepEqual(live,[later])
 props.clear()
 saved=row
 assert.equal(remove().sheet,'removed')
 assert.equal(saved,null)
 props.clear()
 live.push(original[2])
 assert.equal(remove().calendar,'review')
 assert.equal(live.length,2)
 live.pop()
 props.clear()
 live.push(original[0])
 original[0].getDescription=()=>'unrelated'
 assert.equal(remove().calendar,'review')
 assert.equal(live.length,2)
})

import {calendar as calendarFeed,calendarJobs} from './src/sync.js'
test('Calendar-only stops pair by van, day and identity without replacing Team actions',()=>{
 const day='2030-01-01',ref=randomUUID()
 const stop=(title,h,van='Transit',key='')=>[van,day+'T'+h+':00',day+'T'+h+':45',title,'Road',key,false]
 const entries=[stop('Example Delivery 1',11),stop('Example Collection','09'),stop('Example Delivery',12,'Luton'),stop('Team move',13,'Transit',ref)]
 const rows=calendarJobs(entries,day,[{requestId:ref}])
 assert.deepEqual(rows.map(x=>[x.van,x.stops.length]),[['Transit',2],['Luton',1]])
 assert.equal(rows[0].stops[0].when,'09:00–09:45')
 assert.equal(calendarJobs([...entries,stop('Example Collection',10)],day,[]).length,5)
 assert.equal(calendarJobs(entries,'2030-01-02',[]).length,0)
 assert.equal(calendarJobs(entries,day,[{id:ref}]).length,2)
})
test('Scheduled script sends minimal signed booking snapshots separately from busy times',async t=>{
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 const feed=calendarFeed(db,{APP_SECRET:'synthetic'})
 const day='2030-01-01',ref=randomUUID()
 const event=(title,visibility='DEFAULT',free=false)=>({
  getTitle:()=>title,getLocation:()=>'Sample lane',getDescription:()=>'hidden notes /control/moves#inventory-'+ref,
  getStartTime:()=>day+'T09:00',getEndTime:()=>day+'T11:00',getVisibility:()=>visibility,
  getTransparency:()=>free?'FREE':'BUSY',isAllDayEvent:()=>false,isRecurringEvent:()=>false
 })
 let options
 vm.runInNewContext(feed.script()+';syncVanooo()',{
  CalendarApp:{Visibility:{PRIVATE:'PRIVATE',CONFIDENTIAL:'SECRET'},EventTransparency:{TRANSPARENT:'FREE'},
   getCalendarById:()=>({getEvents:()=>[event('Manual booking','DEFAULT',true),event('Private call','PRIVATE'),event('Private'),event('Personal appointment'),event('Returning Home'),event('Cancelled delivery')]})},
  Utilities:{formatDate:d=>typeof d==='string'?d:d.toISOString().slice(0,16),
   computeHmacSha256Signature:(raw,k)=>[...createHmac('sha256',k).update(raw).digest()]},
  UrlFetchApp:{fetch:(_,opt)=>{options=opt}}
 })
 const {headers,payload}=options
 assert.doesNotMatch(payload,/hidden notes|Private|Personal appointment|Returning Home|Cancelled delivery/)
 const post=(body,key)=>feed.receive({method:'POST',headers:{'x-team-signature':key},setEncoding(){},async *[Symbol.asyncIterator](){yield body}},s=>s)
 assert.equal(await post(payload,'bad'),403)
 assert.equal(feed.upcoming(day,[]),null)
 assert.equal(await post(payload,headers['X-Team-Signature']),200)
 assert.equal(feed.view().busy.length,10)
 assert.equal(feed.view().entries,undefined)
 assert.equal(feed.upcoming(day,[]).items.length,2)
 const key=createHmac('sha256','synthetic').update('busy-only-v21').digest('hex')
 const replacement=JSON.stringify({...JSON.parse(payload),at:Date.now()+100,entries:[]})
 assert.equal(await post(replacement,createHmac('sha256',key).update(replacement).digest('hex')),200)
 await post(payload,headers['X-Team-Signature'])
 assert.equal(feed.upcoming(day,[]).items.length,0)
})
