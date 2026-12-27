import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {Readable} from 'node:stream'
import {randomUUID} from 'node:crypto'
import {pricing} from './src/pricing.js'
import {estimate,metrics} from './src/engine.js'
import {owner} from './src/control.js'
import {readFileSync} from 'node:fs'

const move={pickup:'Example NR1 1AA',dropoff:'Example CB2 3AA',inventory:'Test inventory',dateISO:'2030-01-01',access:'Ground floor'}
const inputs=Object.fromEntries(Object.entries(metrics.properties).map(([key,v])=>[key,v.type==='boolean'?false:0]))
Object.assign(inputs,{miles:67,minutes:71,beds:2,wardrobes:2,boxes:7,largePack:4,bedTasks:1})
const refs=estimate(move,inputs)
const approval={standard:refs.standard.total,affordable:refs.affordable.total,confirm:true}
function fixture(t,{failAt=0,uploadFails=false}={}){
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 const run=(s,...v)=>db.prepare(s).run(...v),get=(s,...v)=>db.prepare(s).get(...v)
 const calls=[],id=randomUUID(),state={active:true,uploadFails}
 const services={
  async upload(bytes,kind){if(state.uploadFails)throw Error();return kind+'-media'},
  async send(to,media,kind){calls.push([to,media,kind]);if(failAt===calls.length)throw Error();return kind+'-receipt'}
 }
 const makePDFs=()=>[Buffer.from('Standard'),Buffer.from('Affordable')]
 const access=key=>state.active&&key==='owner'?{admin:true,op:'synthetic'}:{admin:false}
 const queue=pricing({},{db,get,run,access,services,owner,makePDFs})
 const save=()=>queue.update(id,move,true,{refs:JSON.stringify(refs),files:makePDFs()})
 save()
 const {rev}=queue.status(id)
 const act=async(action,body={},key='owner')=>{
  const req=Readable.from([JSON.stringify(body)])
  const path='/control/pricing/'+(action==='calculate'?'':id+'/'+rev+'/')+action
  const res={writeHead(){},end(bytes){return [200,bytes]}}
  return queue.handle(req,res,path,key,(status,data)=>[status,data])
 }
 const preview=async()=>{await act('standard');await act('affordable')}
 return {act,preview,calls,queue,state,save}
}
test('Manual calculator matches private estimates including extras, stairs and lifts',async t=>{
 const {act}=fixture(t)
 assert.deepEqual([refs.standard.total,refs.affordable.total,refs.standard.load,refs.t,refs.standard.unload],['398.00','328.80',78,71,39])
 for(const extra of [{},{fromFloor:2,toFloor:1,fromLift:true},{extraStops:true},{otherM3:22},{needsReview:true}]){
  const values={...inputs,...extra}
  const [status,calc]=await act('calculate',{pickup:'',dropoff:'',inputs:values})
  const p=estimate(move,values)
  assert.equal(status,200)
  for(const k of ['standard','affordable','stairs','removal','extras','volume','m','t'])assert.deepEqual(calc[k],p[k])
 }
 assert.equal((await act('calculate',{pickup:'',dropoff:'',inputs:{...inputs,boxes:-1}}))[0],400)
 assert.equal((await act('calculate',{},'guest'))[0],403)
})
test('Only the owner can confirm the current pair after both previews, with no recipient override',async t=>{
 const {act,preview,calls,queue}=fixture(t)
 assert.equal((await act('approve-send',approval,'staff'))[0],403)
 assert.equal((await act('approve-send',approval))[0],409)
 await act('standard')
 assert.equal((await act('approve-send',approval))[0],409)
 await preview()
 assert.equal((await act('approve-send',{...approval,recipient:'someone'}))[0],400)
 assert.equal((await act('approve-send',{...approval,standard:'10.00'}))[0],409)
 assert.equal((await act('approve-send',{...approval,confirm:false}))[0],400)
 assert.equal(calls.length,0)
 const results=await Promise.all([act('approve-send',approval),act('approve-send',approval)])
 assert.deepEqual(results.map(r=>r[0]).sort(),[200,409])
 assert.deepEqual(calls,[[owner,'Standard-media','Standard'],[owner,'Affordable-media','Affordable']])
 assert.equal(queue.list('owner')[0].delivery,'Accepted by WhatsApp')
})
test('A replaced quote cannot send from a stale preview',async t=>{
 const {act,preview,calls,save}=fixture(t)
 await preview();save()
 assert.equal((await act('approve-send',approval))[0],409)
 assert.equal(calls.length,0)
})
test('A partial WhatsApp failure cannot send duplicates',async t=>{
 const {act,preview,calls,queue}=fixture(t,{failAt:2})
 await preview()
 assert.equal((await act('approve-send',approval))[0],502)
 assert.equal((await act('approve-send',approval))[0],409)
 assert.equal(calls.length,2)
 assert.match(queue.list('owner')[0].delivery,/Check delivery/)
})
test('Upload failure permits a retry only before any send attempt',async t=>{
 const {act,preview,calls,state}=fixture(t,{uploadFails:true})
 await preview()
 assert.equal((await act('approve-send',approval))[0],502)
 assert.equal(calls.length,0)
 state.uploadFails=false
 assert.equal((await act('approve-send',approval))[0],200)
})
test('Review panel scripts parse and include private pricing controls',()=>{
 const page=readFileSync(new URL('./src/panel.html',import.meta.url),'utf8')
 new Function(page.split('<script>')[1].split('</script>')[0])
 assert.match(page,/Price calculator/)
 assert.match(page,/Approve & send both via WhatsApp/)
})
test('Travel includes both home legs without increasing the removal price',async t=>{
 const x={...inputs,toPickup:12,toBase:76}
 const p=estimate(move,x)
 assert.deepEqual(p.journey,{toPickup:18,toBase:76,drive:165})
 assert.equal(p.standard.load+p.standard.unload+p.journey.drive,282)
 assert.equal(p.standard.total,refs.standard.total)
 assert.equal(p.affordable.total,refs.affordable.total)
 const {act}=fixture(t)
 const [code,manual]=await act('calculate',{pickup:'',dropoff:'',inputs:{...x,toPickup:0}})
 assert.equal(code,200)
 assert.equal(manual.journey.drive,147)
 assert.throws(()=>estimate(move,{...x,toBase:-1}))
})
test('Older drafts use known routes and never present a partial trip as the total',()=>{
 const {toPickup,toBase,...old}=inputs
 assert.equal(estimate(move,old).journey.drive,null)
 assert.equal(estimate({...move,dropoff:'Example IP1 1AA'},old).journey.drive,18+71+75)
})

import {formFacts} from './src/facts.js'
test('One sofa stays one sofa and routine service wording stays off the form',()=>{
 const facts=formFacts({inventory:'One sofa',crew:'Vanooo to handle all loading and unloading.',extras:'No dismantling, reassembly or extra wrapping.',stops:'No extra stops'})
 assert.deepEqual([facts.inventory,facts.crew,facts.extras,facts.stops],['1 sofa','','',''])
 const requested=formFacts({inventory:'1 leather sofa bed, 2 boxes',extras:'Dismantle one bed; no wrapping',crew:'2 movers',accessNotes:'No parking on drive'})
 assert.deepEqual([requested.inventory,requested.extras,requested.crew,requested.access],['1 leather sofa bed, 2 boxes','Dismantle one bed','2 movers','No parking on drive'])
})
test('Keep access with the correct address and never infer a lift or ground floor',()=>{
 const pair=x=>{const f=formFacts({inventory:'1 sofa',...x});return [f.fromAccess,f.toAccess]}
 const expected=['Ground floor / No lift','First floor / Lift available']
 assert.deepEqual(pair({collectionAccess:'Ground floor, no lift',deliveryAccess:'1st floor, lift available'}),expected)
 assert.deepEqual(pair({access:'Collection ground floor without a lift; delivery first floor with lift'}),expected)
 assert.deepEqual(pair({access:'Delivery first floor with lift; collection ground floor, no lift'}),expected)
 assert.deepEqual(pair({collectionAccess:'Second floor',deliveryAccess:''}),['Second floor / Lift unconfirmed','Floor unconfirmed / Lift unconfirmed'])
})
test('Legacy display filters stock notes without mutating the saved enquiry',()=>{
 const draft=Object.freeze({inventory:'2 armchairs. Seating capacity unspecified. Provisional volume of 3.2 cubic metres.',crew:'Vanooo to handle all loading and unloading without customer assistance. Crew size unspecified.',stops:'Direct move with no extra stops.',extras:'No packing requested. Confirmed by customer. Assemble table.',access:'Collection: second floor, no lift. Delivery: ground floor, lift available. Confirmed by customer.'})
 const f=formFacts(draft)
 assert.deepEqual([f.inventory,f.crew,f.stops,f.extras],['2 armchairs.','','','Assemble table'])
 assert.deepEqual([f.fromAccess,f.toAccess],['Second floor / No lift','Ground floor / Lift available'])
 assert.doesNotMatch(f.access,/confirmed by/i)
 assert.match(draft.inventory,/capacity/)
 assert.equal(formFacts({inventory:'1 chair. 3.5 m rug.'}).inventory,'1 chair. 3.5 m rug.')
})
import {comparison} from './src/engine.js'
test('Owner comparison matches study anchors and keeps Vanooo extras separate',async t=>{
 const {act,queue}=fixture(t)
 assert.equal(queue.list('guest'),undefined)
 assert.deepEqual(queue.list('owner')[0].comparison,comparison(refs))
 assert.equal(refs.removal,346)
 assert.deepEqual([comparison(refs).one,comparison(refs).two],[136,182])
 assert.equal(comparison(refs).provisional,true)
 for(const [beds,amount] of [[1,162],[3,211],[5,270],[10,420]]){
  const x={...inputs,beds,wardrobes:0,boxes:0}
  const [,p]=await act('calculate',{pickup:'',dropoff:'',inputs:x})
  assert.equal(p.removal,amount)
  assert.equal(p.comparison.provisional,beds===10)
  assert.ok(p.comparison.one<p.comparison.two)
  assert.equal(+p.standard.total,amount+52)
 }
 assert.equal(comparison(estimate(move,{...inputs,extraStops:true})),null)
 const upstairs=estimate(move,{...inputs,fromFloor:1})
 assert.equal(upstairs.removal,346+upstairs.stairs)
 assert.ok(comparison(upstairs).two>comparison(refs).two)
})

test('Sofa comparison uses customer journey and access only, with independent Vanooo totals',()=>{
 const inventory='1 sofa'
 const x={...inputs,beds:0,wardrobes:0,boxes:0,otherM3:1.5,fromFloor:1,toFloor:1,miles:108,minutes:121,toPickup:10,toBase:100,largePack:0,bedTasks:0}
 const p=estimate(move,x)
 const original=JSON.stringify(p)
 const c=comparison(p,{inventory})
 assert.equal(c.amount,153)
 assert.equal(c.single,true)
 assert.equal(p.standard.total,'245.00')
 assert.equal(JSON.stringify(p),original)
 const altered=estimate(move,{...x,toPickup:200,toBase:250,largePack:5})
 assert.deepEqual(comparison(altered,{inventory}),c)
 assert.notEqual(altered.standard.total,p.standard.total)
 assert.equal(comparison(p,{inventory:'1 wardrobe'}).single,false)
 assert.equal(comparison(estimate(move,{...x,sofas:1,otherM3:0})).amount,c.amount)
 assert.ok(comparison(estimate(move,{...x,miles:130}),{inventory}).amount>c.amount)
 assert.ok(comparison(estimate(move,{...x,fromFloor:0}),{inventory}).amount<c.amount)
})
test('Customer route lookup is admin-only and passes only postcodes to the provider',async t=>{
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 const calls=[]
 const q=pricing({routeRequest:async(c,params)=>{calls.push(JSON.parse(params.input));return {text:'{"miles":45,"minutes":75}'}}},{db,access:k=>({admin:k==='owner'})})
 const ask=(key,dropoff='Other Road IP1 1AA')=>q.handle(Readable.from([JSON.stringify({pickup:'Example Road NR1 1AA',dropoff})]),{},'/control/pricing/customer-route',key,(code,data)=>[code,data],{reserveTest:()=>true})
 assert.equal((await ask('staff'))[0],403)
 assert.equal((await ask('owner','unknown'))[0],400)
 assert.deepEqual(await ask('owner'),[200,{miles:45,minutes:75}])
 assert.deepEqual(calls,[{from:'NR11AA',to:'IP11AA'}])
})
test('Both crew estimates reproduce the sampled calendar medians and ignore depot time and service fees',()=>{
 for(const [miles,minutes,sofas,beds,floor,one,two] of [
  [108,121,1,0,1,112,153],[108,121,2,0,1,132,176],[108,121,4,0,1,188,253],
  [108,121,1,0,0,98,139],[67,72,1,0,0,81,116],[67,72,1,1,0,92,130],
  [67,72,0,1,0,79,114],[67,72,0,5,0,143,191]
 ]){
  const sample={...inputs,miles,minutes,sofas,beds,wardrobes:0,boxes:0,fromFloor:floor,toFloor:floor}
  const c=comparison(estimate(move,sample))
  assert.deepEqual([c.one,c.two],[one,two])
  assert.deepEqual(comparison(estimate(move,{...sample,toPickup:180,toBase:360,largePack:0,bedTasks:0})),c)
 }
})
test('Interpolated prices keep the two-person option higher and flag extrapolation',()=>{
 for(const miles of [8,45,67,87,108,183,260]){
  let last=0
  for(const otherM3 of [.2,1.4,1.5,2,3,5,6,7,10,15,20]){
   const c=comparison(estimate(move,{...inputs,beds:0,boxes:0,wardrobes:0,otherM3,miles,minutes:miles*1.12}))
   assert.ok(c.one>0&&c.two>c.one&&c.one>=last)
   assert.equal(c.outside,miles<67||miles>108||otherM3<1.42||otherM3>7.1)
   last=c.one
  }
 }
})
