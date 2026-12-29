import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {bookingIntent} from './src/intent.js'
import {requests,amounts} from './src/requests.js'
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
 assert.equal(output.connected,false)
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
