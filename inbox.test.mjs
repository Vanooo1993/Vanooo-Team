import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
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

test('Reviews shows each channel on the correct customer, links the exact chat and keeps automation on WhatsApp only',async()=>{
 const nodes={},opened=[]
 const createElement=tag=>({tag,children:[],value:'',dataset:{},options:[],add(o){this.options.push(o)},
  append(n){this.children.push(n)},replaceChildren(){this.children=[]},setAttribute(){}})
 const $=id=>nodes[id]??=createElement(id)
 const ctx={$,document:{createElement},clock:()=>'',data:{canApproveStaff:true},Option:class{},campaignHint:()=>'',customerChats:{open:id=>opened.push(id)}}
 const part=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)))
 vm.runInNewContext(source+part('let customerSignature=','async function customerApi(')+part('function customerNode(','function loadCard(')+
  part('function openInboxChannel(','const invoicePending='),ctx)
 const labels={whatsapp:'WhatsApp',email:'Email',sms:'SMS',nextdoor:'Nextdoor',messenger:'Facebook Messenger',instagram:'Instagram',phone:'Phone Calls',whatsapp_calls:'WhatsApp Calls'}
 const sources=Object.entries(labels).map(([id,label])=>({id,label,configured:true,received:100}))
 const channels={sources,rows:sources.map(({id})=>({id,channel:id,contact:'+447700900123',name:id+' customer',preview:'Hello',
  direction:'in',at:100,source:'Provider',check:id==='whatsapp'?undefined:'check'}))}
 const info={enabled:false,admin:true,rows:[{id:'managed',at:100,phone:'447700900123',history:[],hold:true,state:'Needs team'}],channels}
 ctx.showCustomers(info)
 const cards=()=>$('customerInbox').children.filter(n=>n.tag==='section')
 const flatten=n=>[n,...n.children.flatMap(flatten)]
 assert.equal(cards().length,8)
 for(const card of cards()){
  const id=card.dataset.channel,elements=flatten(card)
  assert.equal(elements.find(n=>n.className==='badge').textContent,labels[id])
  assert.ok(elements.find(n=>n.tag==='h3').textContent.includes(id+' customer'))
  assert.equal(elements.some(n=>n.textContent==='Release to AI'),id==='whatsapp')
  assert.equal(elements.some(n=>n.textContent==='Mark reviewed'),id!=='whatsapp')
  await elements.find(n=>n.textContent==='Open chat').onclick()
  assert.equal(opened.at(-1),id)
 }
 const filter=flatten($('customerInbox')).filter(n=>n.tag==='select')[1]
 assert.equal(filter.options.length,9)
 filter.value='sms';filter.onchange()
 assert.deepEqual(cards().map(c=>c.dataset.channel),['sms'])
})

test('A new manual message reopens the inbox view without changing an older WhatsApp review',()=>{
 const rows=Function(source+';return customerRows')()
 const customer={phone:'447700900123',closed:true,handled:'Team replied'}
 const feed={channel:'whatsapp',check:'new',contact:'+'+customer.phone}
 const [r]=rows({rows:[customer],channels:{rows:[feed]}})
 assert.ok(visible(r,'Action')&&visible(r,'Open'))
 assert.ok(!visible(customer,'Action'))
 assert.equal(customer.feed,undefined)
 assert.equal(visible(rows({channels:{rows:[{...feed,check:undefined,reviewed:true}]}})[0],'Action'),false)
})
