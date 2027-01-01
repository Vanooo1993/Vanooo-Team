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
const refs=estimate(move,{...inputs,toBaseMiles:75})
const approval={standard:refs.standard.total,affordable:refs.affordable.total,confirm:true}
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
function fixture(t,{failAt=0,uploadFails=false,failMessage='',options={}}={}){
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 const run=(s,...v)=>db.prepare(s).run(...v),get=(s,...v)=>db.prepare(s).get(...v)
 const calls=[],id=randomUUID(),state={active:true,uploadFails,guide,captions:[]}
 const services={
  async upload(bytes,kind){if(state.transient){state.transient=false;throw Error('http-503-code-0-sub-0')}if(state.uploadFails)throw Error();return kind+'-media'},
  async send(to,media,kind,caption){state.captions.push(caption);calls.push([to,media,kind]);if(failAt===calls.length)throw Error(failMessage);return kind+'-receipt'}
 }
 const makePDFs=()=>[Buffer.from('Standard'),Buffer.from('Affordable')]
 const access=key=>state.active&&key==='owner'?{admin:true,op:'synthetic'}:key==='staff'?{name:'Employee'}:undefined
 const queue=pricing(options,{db,get,run,access,services,owner,makePDFs,guideReader:async()=>state.guide})
 const save=()=>queue.update(id,move,true,{refs:JSON.stringify(refs),files:makePDFs()})
 save()
 const {rev}=queue.status(id)
 const act=async(action,body={},key='owner')=>{
  if(['approve-send','resend-messages'].includes(action)&&!Object.hasOwn(body,'proof')){
   body={...body,proof:(await act('messages'))[1]?.proof||'stale'}
  }
  const req=Readable.from([JSON.stringify(body)])
  const path='/control/pricing/'+(['calculate','observe'].includes(action)?'':id+'/'+rev+'/')+action
  const res={writeHead(){},end(bytes){return [200,bytes]}}
  return queue.handle(req,res,path,key,(status,data)=>[status,data])
 }
 const preview=async()=>{await act('standard');await act('affordable')}
 return {act,preview,calls,queue,state,save,id,rev,db}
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
 assert.equal((await act('calculate',{pickup:'',dropoff:'',inputs},'staff'))[0],200)
 assert.equal((await act('observe',{},'staff'))[0],403)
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
 assert.equal(queue.list('owner')[0].delivery,'Accepted with messages')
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
 assert.deepEqual(p.journey,{toPickup:18,toBase:76,drive:165,toPickupMiles:8,toBaseMiles:null,totalMiles:null})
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
 assert.deepEqual([comparison(refs).one,comparison(refs).two],[115,155])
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
 assert.equal(c.amount,139)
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
test('Customer route lookup requires a named reviewer and passes only postcodes to the provider',async t=>{
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 const calls=[]
 const q=pricing({routeRequest:async(c,params)=>{calls.push(JSON.parse(params.input));return {text:'{"miles":45,"minutes":75}'}}},{db,access:k=>k==='staff'?{name:'Employee'}:{admin:k==='owner'}})
 const ask=(key,dropoff='Other Road IP1 1AA')=>q.handle(Readable.from([JSON.stringify({pickup:'Example Road NR1 1AA',dropoff})]),{},'/control/pricing/customer-route',key,(code,data)=>[code,data],{reserveTest:()=>true})
 assert.equal((await ask('guest'))[0],403)
 assert.deepEqual(await ask('staff'),[200,{miles:45,minutes:75}])
 assert.equal((await ask('owner','unknown'))[0],400)
 assert.deepEqual(await ask('owner'),[200,{miles:45,minutes:75}])
 assert.deepEqual(calls,Array(2).fill({from:'NR11AA',to:'IP11AA'}))
})
test('Both crew estimates reproduce the sampled calendar lows and ignore depot time and service fees',()=>{
 for(const [miles,minutes,sofas,beds,floor,one,two] of [
  [108,121,1,0,1,102,139],[108,121,2,0,1,120,160],[108,121,4,0,1,171,230],
  [108,121,1,0,0,89,126],[67,72,1,0,0,67,96],[67,72,1,1,0,77,108],
  [67,72,0,1,0,66,95],[67,72,0,5,0,121,163]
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

import {calendar} from './src/calendar.js'
test('Mileage needs both home legs and never changes customer pricing',()=>{
 const manual={pickup:'',dropoff:''}
 const p=estimate(manual,{...inputs,toPickupMiles:12.5,toBaseMiles:75})
 assert.equal(p.journey.totalMiles,154.5)
 assert.equal(comparison(p).miles,67)
 assert.equal(p.standard.total,refs.standard.total)
 assert.equal(estimate(manual,{...inputs,toPickupMiles:undefined}).journey.totalMiles,null)
 assert.equal(estimate({...move,dropoff:'Example IP1 1AA'},inputs).journey.totalMiles,120)
 assert.throws(()=>estimate(manual,{...inputs,toBaseMiles:-1}))
})
test('Calendar checks persist per crew, validate the quote and learn from similar moves only',async t=>{
 const {act,id,rev,queue,db}=fixture(t)
 const body={id,rev,crew:'one',prices:[12600,9800,14500],day:'2030-01-01'}
 assert.equal((await act('observe',body,'guest'))[0],403)
 assert.equal((await act('observe',{...body,rev:rev+1}))[0],409)
 for(const patch of [{prices:[]},{prices:[0]},{prices:['9000']},{crew:'other'},{day:'2030-02-30'}])
  assert.equal((await act('observe',{...body,...patch}))[0],400)
 const result=await act('observe',body)
 assert.equal(result[0],200)
 assert.deepEqual(result[1].saved,{one:{price:98,day:body.day,synced:false,issue:'Notion connection missing'}})
 await act('observe',body)
 assert.equal(db.prepare('SELECT count(*) n FROM calendarChecks').get().n,1)
 await act('observe',{...body,day:'2030-01-02',prices:[13300]})
 assert.equal(queue.list('owner')[0].comparison.saved.one.price,98)
 const nearby=estimate(move,{...inputs,miles:70})
 const revised=calendar(db,{}).compare(nearby)
 assert.ok(revised.one<comparison(nearby).one)
 assert.equal(revised.two,comparison(nearby).two)
 assert.equal(revised.saved,undefined)
 const different=estimate(move,{...inputs,fromFloor:1})
 assert.deepEqual(calendar(db,{}).compare(different),comparison(different))
 await act('observe',{inputs,crew:'two',prices:[14050,18000]})
 const row=queue.list('owner')[0]
 assert.equal(row.comparison.saved.two.price,140.5)
 assert.equal(row.comparison.saved.one.price,98)
 assert.equal(JSON.parse(row.refs).standard.total,refs.standard.total)
 db.exec('DELETE FROM testQuotes')
 assert.equal(calendar(db,{}).compare(refs).saved.one.price,98)
})
test('Only anonymised price features go to the designated Notion child, with retry after failure',async t=>{
 const {db}=fixture(t)
 const calls=[],target=randomUUID()
 let available=false
 const checks=calendar(db,{NOTION_KB_TOKEN:'dummy',calendarFetch:async(url,options)=>{
  if(!available)throw Error('offline')
  if(options.method==='GET')return {ok:true,json:()=>({results:[{type:'child_page',child_page:{title:'AnyVan calendar lows'},id:target}]})}
  calls.push([url,options.body])
  return {ok:true,json:()=>({})}
 }})
 const data={crew:'two',prices:[14900,12850]}
 assert.equal((await checks.save(refs,move,data)).saved.two.synced,false)
 available=true
 assert.equal((await checks.save(refs,move,data)).saved.two.synced,true)
 await checks.save(refs,move,data)
 assert.equal(calls.length,1)
 assert.equal(calls[0][0],'https://api.notion.com/v1/blocks/'+target+'/children')
 assert.match(calls[0][1],/£128.50/)
 assert.doesNotMatch(calls[0][1],/Example|NR1|CB2|dummy|Test inventory/)
})
test('Pending lows retry from Reviews and distinguish denied writes from a failed read',async t=>{
 const {db}=fixture(t)
 let denied=true
 const id=randomUUID(),checks=calendar(db,{NOTION_KB_TOKEN:'dummy',calendarFetch:async(url,options)=>{
  if(url.endsWith('/markdown'))return {ok:true,json:()=>({markdown:'<page url="https://app.notion.com/p/'+id+'">AnyVan calendar lows</page>'})}
  if(url.endsWith('pages/'+id))return {ok:true,json:()=>({id,parent:{page_id:'__PRIVATE_PAGE__'},properties:{title:{title:[{plain_text:'AnyVan calendar lows'}]}}})}
  assert.equal(options.method,'PATCH')
  return {ok:!denied,status:denied?403:200,json:()=>({})}
 }})
 const result=await checks.save(refs,move,{crew:'one',prices:[9900]})
 assert.match(result.saved.one.issue,/denied insert/)
 denied=false
 await checks.retry(true)
 assert.equal(checks.compare(refs).saved.one.synced,true)
})

import {quoteContact} from './src/pricing.js'
test('Private headers prefer a supplied name, then the number, without inferring a contact from move notes',()=>{
 assert.equal(quoteContact({customerName:' Example Client ',customerPhone:'07700 900123'}),'Example Client')
 assert.equal(quoteContact({customerName:'Unknown',customerPhone:'07700 900123'}),'07700 900123')
 assert.equal(quoteContact({customer:{phone:'+44 7700 900123'}}),'+44 7700 900123')
 assert.equal(quoteContact({...move,notes:'Call driver 07700 900123'}),'')
})
test('Per-task charges on both tiers preserve the original inventory and AnyVan comparison',async t=>{
 const {act}=fixture(t)
 const clean={...inputs,bedTasks:0,largePack:0}
 const base=estimate(move,clean)
 for(const [key,rate] of Object.entries({bed:20,single:25,double:30,triple:35,table:20})){
  for(const [take,build] of [[0,1],[1,0],[2,1]]){
   const x={...clean,[key+'Dismantle']:take,[key+'Assemble']:build}
   const [status,p]=await act('calculate',{pickup:'',dropoff:'',inputs:x})
   assert.equal(status,200)
   assert.equal(p.extras,(take+build)*rate)
   for(const tier of ['standard','affordable'])assert.equal(+p[tier].total,+base[tier].total+p.extras)
   assert.deepEqual(p.comparison,comparison(base))
  }
 }
 const combined=estimate(move,{...clean,slidingDismantle:1,shedHours:1.5,smallPack:2,largeWrap:1})
 assert.equal(combined.extras,178)
 assert.ok(!('slidingAssemble' in metrics.properties))
 for(const n of [-1,1.5,NaN,'1'])assert.throws(()=>estimate(move,{...inputs,singleDismantle:n}))
 const old=Object.fromEntries(Object.entries(inputs).filter(([k])=>!/Assemble|Dismantle|shedHours/.test(k)))
 old.slidingDismantle=0
 assert.deepEqual(estimate(move,old).standard,refs.standard)
})
import {catalogue} from './src/catalogue.js'
test('Catalogue covers all popular groups with unique labels and positive editable planning volumes',()=>{
 const panel=readFileSync(new URL('./src/panel.html',import.meta.url),'utf8')
 assert.ok(panel.includes('const catalogue=/*team-stock*/{}'))
 const groups=catalogue
 const items=Object.values(groups).flat()
 assert.ok(items.length>=300)
 assert.equal(new Set(items.map(([name])=>name)).size,items.length)
 for(const [name,size] of items)assert.ok(name&&Number.isFinite(size)&&size>0)
 for(const title of ['Single wardrobe','Double wardrobe','Triple wardrobe','Bedside table','Washing machine','3-seater sofa','Medium box','Double bed & mattress','Office chair','TV stand'])
  assert.ok(items.some(([name])=>name===title))
 assert.equal(new Set(items.map(a=>a[2]).filter(Boolean)).size,6)
})

test('Sender takes precedence over a typed phone, while an actual name takes priority',()=>{
 const record={customerPhone:'07700 900123',whatsappSender:'447700900999'}
 assert.equal(quoteContact(record,'447700900456'),'+447700900456')
 assert.equal(quoteContact({...record,customerName:'Example'},'447700900456'),'Example')
 assert.equal(quoteContact(record,null),'07700 900123')
 assert.equal(quoteContact({whatsappSender:'447700900999'}),'')
})
test('Linking an older confirmed WhatsApp quote is owner-only and preserves quote contents and delivery state',async t=>{
 const {act,queue,id,rev,db,calls}=fixture(t)
 const confirm={privateWhatsApp:true}
 assert.equal((await act('link-sender',confirm,'guest'))[0],403)
 assert.equal((await act('link-sender',{...confirm,sender:'447700900999'}))[0],400)
 assert.equal((await act('link-sender',{}))[0],400)
 const before=queue.status(id)
 assert.equal(queue.list('owner')[0].canLinkSender,true)
 assert.equal((await act('link-sender',confirm))[0],200)
 assert.equal((await act('link-sender',confirm))[0],409)
 const after=queue.status(id)
 const {whatsappSender,...unchanged}=JSON.parse(after.refs)
 assert.equal(whatsappSender,owner)
 assert.deepEqual(unchanged,JSON.parse(before.refs))
 assert.deepEqual({...after,refs:before.refs},{...before})
 assert.equal(queue.list('owner')[0].canLinkSender,false)
 assert.equal(calls.length,0)
 db.prepare("UPDATE testQuotes SET refs=json_set(refs,'$.whatsappSender',NULL) WHERE id=?").run(id)
 assert.equal((await act('link-sender',confirm))[0],409)
 assert.equal(queue.list('owner')[0].contact,'')
 db.prepare('UPDATE testQuotes SET refs=?,rev=? WHERE id=?').run(before.refs,rev+1,id)
 assert.equal((await act('link-sender',confirm))[0],409)
})

test('Owner edits create a new PDF revision, preserve automatic prices and invalidate previews',async t=>{
 const {queue,act,preview,calls,id,rev,db}=fixture(t)
 const totals={standard:'451.25',affordable:'361.00'}
 await preview()
 assert.deepEqual(queue.list('owner')[0].opened,['affordable','standard'])
 assert.equal((await act('edit-totals',totals,'staff'))[0],403)
 for(const v of ['-1','0','1','£2','1.001','9e4','1000000',Infinity,{},null])assert.equal((await act('edit-totals',{...totals,standard:v}))[0],400)
 assert.equal((await act('edit-totals',{...totals,recipient:'other'}))[0],400)
 const [code,change]=await act('edit-totals',totals)
 assert.equal(code,200)
 assert.ok(change.rev>rev)
 const row=queue.list('owner')[0],p=JSON.parse(row.refs)
 assert.deepEqual(p.automatic,{standard:approval.standard,affordable:approval.affordable})
 assert.equal(p.standard.total,totals.standard)
 assert.equal(p.affordable.total,totals.affordable)
 assert.deepEqual(row.opened,[])
 assert.equal((await act('approve-send',approval))[0],409)
 assert.equal((await act('edit-totals',totals))[0],409)
 const next=async(action,body={})=>queue.handle(Readable.from([JSON.stringify(action==='approve-send'?{...body,proof:(await next('messages'))[1].proof}:body)]),{writeHead(){},end(){return [200]}},'/control/pricing/'+id+'/'+change.rev+'/'+action,'owner',(status,data)=>[status,data])
 assert.equal((await next('approve-send',{...totals,confirm:true}))[0],409)
 await next('standard');await next('affordable')
 assert.equal((await next('approve-send',approval))[0],409)
 assert.equal(calls.length,0)
 assert.equal((await next('approve-send',{...totals,confirm:true}))[0],200)
 assert.equal((await next('edit-totals',totals))[0],409)
 assert.equal(calls.length,2)
 assert.equal(db.prepare('SELECT count(*) n FROM priceSends').get().n,1)
})
test('Only matching WhatsApp receipts confirm delivery and partial delivery cannot be resent',async t=>{
 const {act,preview,queue,calls}=fixture(t)
 await preview()
 await act('approve-send',approval)
 const status=()=>queue.list('owner')[0]
 assert.equal(status().retryBoth,false)
 queue.receipt('unknown','read')
 assert.ok(status().receipts.every(v=>v.includes('awaiting delivery')))
 queue.receipt('Standard-receipt','delivered')
 queue.receipt('Standard-receipt','sent')
 queue.receipt('Affordable-receipt','failed',131047)
 assert.equal(status().receipts[0],'Delivered')
 assert.match(status().receipts[1],/reopen/)
 assert.equal(status().retryBoth,false)
 assert.equal((await act('approve-send',approval))[0],409)
 assert.equal(calls.length,2)
})
test('A confirmed failure for both documents allows a fresh owner approval',async t=>{
 const {act,preview,queue}=fixture(t)
 await preview();await act('approve-send',approval)
 queue.receipt('Standard-receipt','failed',131047)
 queue.receipt('Affordable-receipt','failed',131047)
 assert.equal(queue.list('owner')[0].retryBoth,true)
 assert.equal((await act('approve-send',approval))[0],200)
})
test('An explicit access expiry can refresh once. A lost response is never retried',async t=>{
 let refreshes=0
 const options={refreshReply:async()=>{refreshes++;return 'synthetic'}}
 const stale=fixture(t,{failAt:1,failMessage:'http-401-code-190-sub-0',options})
 await stale.preview()
 assert.equal((await stale.act('approve-send',approval))[0],200)
 assert.equal(refreshes,1)
 assert.equal(stale.calls.length,3)
 const lost=fixture(t,{failAt:1,failMessage:'timeout',options})
 await lost.preview()
 assert.equal((await lost.act('approve-send',approval))[0],502)
 assert.equal((await lost.act('approve-send',approval))[0],409)
 assert.equal(lost.calls.length,1)
 assert.equal(refreshes,1)
})
test('Rejection before the first document explains how to reopen the chat',async t=>{
 const {act,preview,queue}=fixture(t,{failAt:1,failMessage:'http-400-code-131047-sub-0'})
 await preview()
 const [code,message]=await act('approve-send',approval)
 assert.equal(code,502)
 assert.match(message.error,/Nothing sent.*reopen/)
 assert.equal(queue.list('owner')[0].delivery,null)
 assert.equal((await act('approve-send',approval))[0],200)
})
test('Only the reviewed Notion messages can accompany each private PDF',async t=>{
 const {act,preview,state,calls,queue}=fixture(t)
 await preview()
 assert.equal((await act('messages',{},'staff'))[0],403)
 const [,draft]=await act('messages')
 assert.match(draft.captions[0],/^Hi there,.*\n\nStandard estimate/)
 assert.doesNotMatch(draft.captions[0],/bedroom|\[|Ref:|item list/)
 assert.equal(draft.captions[1].split('\n\n').length,3)
 state.guide=guide.replace('Standard estimate','Updated estimate')
 const confirmed={...approval,proof:draft.proof}
 assert.equal((await act('approve-send',confirmed))[0],409)
 state.guide=guide.replace('protective wrapping','missing')
 assert.equal((await act('approve-send',confirmed))[0],502)
 assert.equal(calls.length,0)
 state.guide=guide
 assert.equal((await act('approve-send',confirmed))[0],200)
 assert.deepEqual(state.captions,draft.captions)
 for(const kind of ['Standard','Affordable'])queue.receipt(kind+'-receipt','read')
 assert.equal((await act('resend-messages',confirmed))[0],409)
})
test('Only a fully delivered legacy pair gets one explicit caption resend',async t=>{
 const {act,preview,queue,id,rev,db,calls}=fixture(t)
 db.prepare('INSERT INTO priceSends VALUES(?,?,?,?,?,?,?)').run(id,rev,Date.now(),'owner','Accepted by WhatsApp','old1','old2')
 await preview()
 queue.receipt('old1','read')
 assert.equal((await act('resend-messages',approval))[0],409)
 queue.receipt('old2','delivered')
 assert.ok(queue.list('owner')[0].canResend)
 assert.equal((await act('approve-send',approval))[0],409)
 const attempts=await Promise.all([act('resend-messages',approval),act('resend-messages',approval)])
 assert.deepEqual(attempts.map(a=>a[0]).sort(),[200,409])
 assert.equal(calls.length,2)
 assert.equal(db.prepare('SELECT count(*) n FROM priceSends').get().n,2)
 assert.equal(queue.list('owner')[0].canResend,false)
 assert.equal(queue.list('owner')[0].receipts[0],'Accepted, awaiting delivery')
})
test('The WhatsApp document payload carries the reviewed caption, never a separate text',async t=>{
 const {quotationServices}=await import('./src/quotation.js')
 const {quotationCaptions}=await import('./src/captions.js')
 const pair=quotationCaptions(guide,{inventory:'3-bedroom house'},'Test','Alex')
 assert.match(pair[0],/^Hi Alex,.*\n\nInitial estimate for a 3-bedroom house/)
 assert.doesNotMatch(pair[0],/Ref:|\[/)
 const posted=[]
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  posted.push(JSON.parse(options.body))
  return {ok:true,json:async()=>({messages:[{id:'unit'}]})}
 })
 const api=quotationServices({WA_PILOT_TOKEN:'synthetic'})
 await assert.rejects(api.send('other','file','Standard',pair[0]))
 for(const [i,kind] of ['Standard','Affordable'].entries())await api.send(owner,'file'+i,kind,pair[i])
 assert.equal(posted.length,2)
 assert.deepEqual(posted.map(m=>m.document.caption),pair)
 assert.deepEqual(posted.map(m=>m.document.filename),['Vanooo-Standard.pdf','Vanooo-Affordable.pdf'])
})

import {marketRef} from './src/engine.js'
test('House access and team proxy preserve explicit floors and both original tariffs',()=>{
 const both=formFacts({...move,access:'Both house-to-house',collectionAccess:'',deliveryAccess:''})
 assert.deepEqual([both.fromAccess,both.toAccess],['House','House'])
 assert.match(formFacts({...move,collectionAccess:'House first floor, no lift'}).fromAccess,/First floor/)
 const p=estimate(move,{...inputs,boxes:45,sofas:2,chests:2})
 const before=JSON.stringify(p),c=comparison(p)
 assert.ok(c.houseProxy&&c.provisional&&c.two>c.one)
 assert.equal(marketRef({...c,saved:{one:{price:111},two:{price:222}}}),'Reference M111 MM222')
 assert.equal(JSON.stringify(p),before)
})
test('Owner can correct unsent access without repurposing the WhatsApp number',async t=>{
 const {act,queue}=fixture(t)
 assert.equal((await act('details',{houses:true},'guest'))[0],403)
 assert.equal((await act('details',{houses:true}))[0],200)
 const row=queue.list('owner')[0]
 assert.equal(row.display.fromAccess,'House')
 assert.equal(row.display.toAccess,'House')
 assert.equal((await act('details',{name:'Example Person'}))[0],409)
})

import {affordableTotal,completeMileage} from './src/quote-totals.js'
test('Manual Standard totals discount every penny including extras and reject stale second totals',async t=>{
 for(const [standard,expected] of [['637','509.60'],['400','320.00'],['500','400.00'],['400.01','320.01'],['400.02','320.02'],['400.03','320.02'],['0.01','0.01'],['',''],['400.009',''],['-6',''],['1e4','']]){
  assert.equal(affordableTotal(standard),expected)
 }
 const {act,queue}=fixture(t)
 assert.equal((await act('edit-totals',{standard:'400',affordable:'399'}))[0],400)
 assert.equal((await act('edit-totals',{standard:'400',affordable:'320.00'}))[0],200)
 const p=JSON.parse(queue.list('owner')[0].refs)
 assert.deepEqual([p.standard.total,p.affordable.total,p.journey.totalMiles],['400.00','320.00',150])
})
test('Incomplete depot distances cannot be replaced by the customer leg or sent for approval',async t=>{
 const {act,db,preview,queue,calls}=fixture(t)
 const p=estimate(move,inputs)
 assert.equal(p.journey.totalMiles,null)
 db.prepare('UPDATE testQuotes SET refs=?').run(JSON.stringify(p))
 await preview()
 assert.equal((await act('approve-send',approval))[0],409)
 assert.deepEqual(calls,[])
 for(const n of ['67','-1','0','abc','1e3','130.122'])assert.throws(()=>completeMileage(p,n))
 const prices={standard:approval.standard,affordable:approval.affordable}
 assert.equal((await act('edit-totals',{...prices,miles:'155.5'}))[0],200)
 const saved=JSON.parse(queue.list('owner')[0].refs)
 assert.equal(saved.journey.totalMiles,155.5)
 assert.equal(saved.m,67)
 assert.throws(()=>completeMileage(saved,'88'))
})

test('Outdated PDFs lose both ticks before confirmation and cannot be sent',async t=>{
 const {act,preview,queue,db,calls}=fixture(t)
 const row=()=>queue.list('owner')[0]
 await preview()
 db.exec("UPDATE priceViews SET hash='obsolete'")
 assert.deepEqual(row().opened,[])
 assert.equal(row().changed,true)
 assert.equal((await act('preview-messages'))[0],409)
 assert.match(row().lastReview.message,/Standard PDF and Affordable PDF/)
 assert.equal(row().openedElsewhere,false)
 await act('standard')
 assert.deepEqual(row().opened,['standard'])
 assert.equal((await act('preview-messages'))[0],409)
 assert.match(row().lastReview.message,/current Affordable PDF/)
 await act('affordable')
 assert.equal((await act('preview-messages'))[0],200)
 assert.match(row().lastReview.message,/No final submission/)
 assert.equal(calls.length,0)
 db.exec("UPDATE priceViews SET hash='obsolete' WHERE kind='standard'")
 assert.equal((await act('approve-send',approval))[0],409)
 assert.equal(calls.length,0)
})
test('Review reasons survive refresh and clear on successful submission',async t=>{
 const {act,preview,queue,state,calls}=fixture(t,{uploadFails:true})
 const row=()=>queue.list('owner')[0]
 await preview()
 state.guide=''
 assert.equal((await act('preview-messages'))[0],502)
 assert.match(row().lastReview.message,/Notion/)
 assert.equal(queue.list('staff'),undefined)
 state.guide=guide
 assert.equal((await act('approve-send',approval))[0],502)
 assert.match(row().lastReview.message,/WhatsApp connection/)
 assert.equal(calls.length,0)
 state.uploadFails=false
 assert.equal((await act('approve-send',approval))[0],200)
 assert.equal(row().lastReview,undefined)
 assert.ok(row().submittedAt>0)
 assert.ok(row().receipts.every(x=>x.includes('awaiting delivery')))
 assert.equal(calls.length,2)
})

test('A transient media upload recovers before either WhatsApp message is sent',async t=>{
 const {act,preview,state,calls}=fixture(t)
 await preview()
 state.transient=true
 assert.equal((await act('approve-send',approval))[0],200)
 assert.deepEqual(calls.map(x=>x[2]),['Standard','Affordable'])
})
