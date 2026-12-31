import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import test from 'node:test'
const html=readFileSync(new URL('./src/panel.html',import.meta.url),'utf8')
const source=html.slice(html.indexOf('function inboxRank('),html.indexOf("let lastActivity=''"))
const {inboxVisible:visible,inboxOrder:order,inboxAction:act}=Function(source+';return {inboxVisible,inboxOrder,inboxAction}')()
test('urgent linked bookings stay visible, closed records never require action',()=>{
 const r={state:'Booked',booking:true,flag:'Urgent'}
 assert.ok(visible(r,'Open')&&visible(r,'Action'))
 for(const k of ['Open','Action','Follow-ups','Unassigned'])assert.ok(!visible({...r,closed:true,hold:true,reminder:72},k))
 assert.ok(visible({...r,closed:true},'All'))
 assert.ok(!act({booking:true,state:'Deposit'}))
})
test('routine flags do not inflate the action count and explicit holds remain visible',()=>{
 for(const flag of ['Non-customer','Acknowledgement','',undefined]){
  assert.equal(act({flag}),false)
  assert.ok(act({flag,hold:true}))
 }
})
test('urgent first, delivery checks before holds, oldest first within equal priorities',()=>{
 const rows=[{at:3,hold:true},{at:4,state:'Price review'},{at:1,hold:true},{at:6,flag:'Urgent'},{at:2,state:'Check delivery'},{at:5,reminder:24},{at:7,flag:'Team requested'}]
 assert.deepEqual(rows.filter(act).sort(order).map(x=>x.at),[6,2,1,3,4,5,7])
 assert.equal(order({at:7},{at:1}),0)
})
test('filters distinguish unassigned holds and follow-ups',()=>{
 assert.ok(visible({hold:true},'Unassigned'))
 assert.ok(!visible({hold:true,assigned:'A'},'Unassigned'))
 assert.ok(!visible({state:'Price review'},'Unassigned'))
 for(const reminder of [24,72])assert.ok(visible({reminder},'Follow-ups'))
 assert.ok(!visible({reminder:0},'Follow-ups'))
})
test('full panel script parses and all views use shared queue',()=>{
 new Function(html.split('<script>')[1].split('</script>')[0])
 for(const fragment of ['rows.filter(inboxAction)','!r.booking&&inboxAction(r)','visible.sort(inboxOrder)','Review WhatsApp actions'])assert.ok(html.includes(fragment))
})
test('Reviews starts with actionable work and keeps answered conversations accessible in All',()=>{
 assert.ok(html.includes("customerFilter='Action'"))
 const r={hold:true,handled:'Team replied',state:'Needs team'}
 for(const filter of ['Action','Open','Unassigned','Follow-ups'])assert.equal(visible(r,filter),false)
 assert.ok(visible(r,'All')&&!act(r))
})
