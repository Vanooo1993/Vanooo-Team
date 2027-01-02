import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {moves} from './src/moves.js'
const read=name=>readFileSync(new URL('./src/'+name,import.meta.url),'utf8')
const handler=moves(new DatabaseSync(':memory:'),key=>key==='staff')
async function get(path,key){
 let status,body,headers
 await handler({method:'GET'},{writeHead(n,h){status=n;headers=h},end(b){body=b}},path,key)
 return {status,body,headers}
}
test('Anonymous Moves request goes to sign-in',async()=>{
 const res=await get('/control/moves','')
 assert.equal(res.status,302)
 assert.equal(res.headers.Location,'/control/')
})
test('Public tracking contains no internal navigation',async()=>{
 const res=await get('/control/track','')
 assert.equal(res.body,read('moves.html'))
 assert.doesNotMatch(res.body,/id="tabs"/)
})
test('Staff retain all tools with five bottom tabs and three logo menu destinations',async()=>{
 const {body,status}=await get('/control/moves','staff')
 assert.equal(status,200)
 for(const name of ['booking.html','hub.html','ops.html'])assert.ok(body.includes(read(name)))
 const tabs=body.split('id="tabs"')
 assert.equal(tabs.length,2)
 const nav=tabs[1].split('</div>')[0]
 assert.equal(nav.match(/<button/g).length,5)
 assert.deepEqual([...nav.matchAll(/data-(?:view|move)="(\w+)"/g)].map(m=>m[1]),['reviews','moves','upcoming','driver','chats'])
 const menu=body.split('id="moreTeam"')[1].split('</dialog>')[0]
 assert.deepEqual([...menu.matchAll(/data-view="(\w+)"/g)].map(m=>m[1]),['team','activity','test'])
 assert.ok(body.includes(read('moves-nav.html')))
 assert.ok(body.includes(read('document-view.html')))
 assert.match(body,/id="documentBack"/)
 assert.match(body,/id="driverRoute"/)
 assert.doesNotMatch(body,/location.replace\('\/control\/moves\?quote=/)
 assert.match(body,/#tabs\{position:fixed;bottom:0/)
 assert.match(body,/env\(safe-area-inset-bottom\)/)
})
test('Staff ticks persist across devices without exposing PDF bytes or modifying ETA notices',async t=>{
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 const app=moves(db,key=>key==='staff'?{name:'Driver'}:null)
 db.prepare("INSERT INTO trips(id,day,details,notices) VALUES(?,?,?,?)").run('job','2099-02-01',JSON.stringify({inventory:'2 chairs'}),JSON.stringify({pdf:'internal',30:{by:'Driver'}}))
 const post=async(data,key='staff')=>{
  const req={method:'POST',headers:{origin:'https://pristine-blueviolet-manatee-98.hostingersite.com','x-vanooo':'control'},setEncoding(){},async *[Symbol.asyncIterator](){yield JSON.stringify(data)}}
  return app(req,{},'/control/moves',key,(status,body)=>({status,body}))
 }
 const tick={action:'tick',id:'job',label:'chairs · 1 of 2',index:0,checked:true}
 assert.equal((await post(tick,'guest')).status,403)
 assert.equal((await post({...tick,label:'wrong'})).status,409)
 assert.equal((await post(tick)).status,200)
 const data=await post({action:'list'})
 assert.equal(data.body.jobs[0].notices.ticks.i0,1)
 assert.equal(data.body.jobs[0].notices.pdf,undefined)
 assert.equal(data.body.jobs[0].notices[30].by,'Driver')
 assert.equal((await post({...tick,checked:false})).status,200)
 const saved=JSON.parse(db.prepare('SELECT notices FROM trips').get().notices)
 assert.equal(saved.ticks.i0,0)
 assert.equal(saved.pdf,'internal')
})

import {confirmationReceipt} from './src/team-status.js'
test('Confirmed day-before window requires one current staff check and sends once',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2032-07-02T11:00:00Z')})
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 let ticket='active'
 const messages=[]
 const app=moves(db,key=>key==='staff'?{name:'Driver'}:null,{
  inbox:{windowTicket:()=>ticket,own(){}},replyToken:()=>1,
  testPost:async(_url,_token,payload)=>{messages.push(payload);return {messages:[{id:'fake'}]}}
 })
 const job={day:'2032-07-03',phone:'441234567890',requestId:'example',invoice:'test',events:[],driver:'Example',van:'Test',crew:2,window:'08:00–11:00'}
 db.prepare("INSERT INTO trips(id,day,details,notices) VALUES('j',?,?,'{}')").run(job.day,JSON.stringify(job))
 db.prepare("INSERT INTO work VALUES('j',1,?)").run(JSON.stringify(job))
 const post=(data,key='staff')=>app({method:'POST',headers:{origin:'https://pristine-blueviolet-manatee-98.hostingersite.com','x-vanooo':'control'},setEncoding(){},async *[Symbol.asyncIterator](){yield JSON.stringify(data)}},{},'/control/moves',key,(status,body)=>({status,body}))
 const list=async()=>(await post({action:'list'})).body.jobs[0]
 const proof=(await list()).windowProof
 assert.ok(proof)
 const data={action:'approveWindow',approved:true,proof,id:'j'}
 assert.equal((await post(data,'guest')).status,403)
 assert.equal((await post({...data,approved:false})).status,409)
 for(ticket of [null,'new chat'])assert.equal((await post(data)).status,409)
 ticket='active'
 db.exec("UPDATE trips SET details=json_set(details,'$.driver','Changed')")
 assert.equal((await post(data)).status,409)
 db.prepare("UPDATE trips SET details=?").run(JSON.stringify(job))
 assert.equal(messages.length,0)
 assert.deepEqual((await Promise.all([post(data),post(data)])).map(r=>r.status).sort(),[200,409])
 assert.equal(messages.length,1)
 assert.equal(messages[0].to,job.phone)
 assert.match(messages[0].text.body,/08:00–11:00/)
 confirmationReceipt(db,job.phone,'fake','read')
 assert.equal((await list()).notices.windowSend.status,'read')
})

import {sendQuestions} from './src/driver.js'
test('Deep links preserve destinations and only the review QR is public',async t=>{
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 const app=moves(db,k=>k==='staff'?{name:'Staff'}:null)
 const key='00000000-1111-2222-3333-444444444444'
 async function open(query,who){
  const res={writeHead(status,h){this.status=status;this.to=h.Location},end(){return this}}
  return app({method:'GET',url:'/control/moves?'+query},res,'/control/moves',who,(status,body)=>({status,body}))
 }
 assert.equal((await open('quote='+key)).to,'/control/#quote-'+key)
 assert.equal((await open('form='+key)).to,'/control/#sign-'+key)
 assert.match((await open('form='+key,'staff')).body,/Sign and save/)
 const qr=await open('review=qr')
 assert.match(qr.body,/data:image\/png;base64,/)
 assert.doesNotMatch(qr.body,/driver|jobs|<script/i)
})
test('Staff signature captures the reviewed form once, protects ink and retains the PDF and ticks',async t=>{
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 const app=moves(db,k=>k==='staff'?{name:'Driver'}:null)
 const key='00000000-1111-2222-3333-444444444444'
 const j={name:'Example',day:'2099-02-01',from:'1 Example St NR11AA',to:'2 Example St CB12AB',requestId:key,total:20000,paid:5000,deposit:5000,inventory:'2 chairs',invoice:'Example',extras:'Wrapping £40.00'}
 db.prepare("INSERT INTO trips(id,day,details,notices) VALUES('trip',?,?,?)").run(j.day,JSON.stringify(j),JSON.stringify({pdf:'doc',ticks:{i0:1}}))
 db.prepare("INSERT INTO work VALUES('trip',1,?)").run(JSON.stringify({...j,signed:false}))
 const post=(data,k='staff')=>app({method:'POST',headers:{origin:'https://pristine-blueviolet-manatee-98.hostingersite.com','x-vanooo':'control'},setEncoding(){},async *[Symbol.asyncIterator](){yield JSON.stringify({key,...data})}},{},'/control/moves',k,(status,body)=>({status,body}))
 const get={action:'getSignature'}
 assert.equal((await post(get,'guest')).status,403)
 const {body}=await post(get)
 assert.doesNotMatch(JSON.stringify(body),/£|Total|Deposit|Balance|Paid|Invoice/)
 assert.equal(body.fields['Additional services'],'Wrapping')
 assert.match(body.fields.Collection,/NR1 1AA$/)
 const save={action:'saveSignature',proof:body.proof,agree:true,ink:[[1,2,40,52,120,85]]}
 for(const change of [{ink:[]},{ink:[[1,1,1,1]]},{ink:[[0,2,900,2]]},{agree:false},{proof:'wrong'}])assert.equal((await post({...save,...change})).status,409)
 assert.equal((await post(save,'guest')).status,403)
 assert.equal((await post(save)).status,200)
 assert.equal((await post(save)).status,409)
 db.exec("UPDATE trips SET notices=json_set(notices,'$.signedForm.fields.Total','£200','$.signedForm.fields.Balance','£150')")
 const legacy=(await post(get)).body
 assert.deepEqual(legacy.ink,save.ink)
 assert.doesNotMatch(JSON.stringify(legacy),/£|Total|Balance/)
 assert.match(db.prepare('SELECT notices FROM trips').get().notices,/£200/)
 const listed=(await post({action:'list'})).body.jobs[0]
 assert.ok(listed.signedAt)
 assert.equal(listed.notices.signedForm,undefined)
 assert.equal(listed.notices.ticks.i0,1)
 assert.equal(JSON.parse(db.prepare('SELECT notices FROM trips').get().notices).pdf,'doc')
 const w=JSON.parse(db.prepare('SELECT data FROM work').get().data)
 assert.equal(w.signed,true)
 assert.ok(w.form.endsWith('#sign-'+key))
})
test('Move questions require confirmation and never retry after an ambiguous send',async t=>{
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 moves(db,()=>null)
 db.exec("INSERT INTO trips(id,day,details,notices) VALUES('j','2099-02-01','{}','{}')")
 let calls=0
 const ask=()=>sendQuestions(db,'j','staff',async()=>{calls++;throw Error('timeout')})
 await ask()
 assert.equal(calls,0)
 db.exec("UPDATE trips SET details=json_set(details,'$.confirmationMid','synthetic')")
 await Promise.all([ask(),ask()])
 assert.equal(calls,1)
})

test('Driver and upcoming switches separate van routes without changing the source or calendar links',()=>{
 const html=read('moves.html')
 const buttons=['Transit','Luton'].map(van=>({dataset:{van},setAttribute(k,v){this[k]=v},querySelector(){return this}}))
 const picker={dataset:{},querySelectorAll:()=>buttons}
 const input={dataset:{}}
 const choose=new Function('$','localStorage','draw','window','Event',html.slice(html.indexOf('const selectedVan='),html.indexOf('function draw(d)'))+';return chooseVan')(
  id=>id==='vanPicker'?picker:input,{getItem:()=>null},()=>{},{dispatchEvent(){}},Event)
 const d={day:'today',driver:'X',jobs:[
  {van:'Transit',driver:'X',day:'today',start:'09:00'},
  {van:'Luton',driver:'Y',day:'today',start:'08:30'},
  {van:'Luton',driver:'X',day:'later'}]}
 assert.deepEqual(choose(d,'upcoming'),[d.jobs[0]])
 buttons[1].onclick()
 assert.deepEqual(choose(d,'upcoming'),d.jobs.slice(1))
 assert.equal(buttons[1]['aria-pressed'],'true')
 assert.deepEqual(choose(d,'driver'),[d.jobs[0]])
 buttons[1].onclick()
 assert.deepEqual(choose(d,'driver'),[])
 assert.deepEqual(choose({...d,driver:''},'driver'),[d.jobs[1]])
 assert.equal(d.jobs.length,3)
 assert.ok(html.includes("if(!$('vanPicker').hidden){\n  d.jobs=chooseVan"))
 assert.ok(html.includes("r.state!=='Removal complete'&&r.van===$('vanPicker').dataset.current"))
})

import vm from 'node:vm'
test('AI Test previews, cancels and sends media only to the private endpoint',async()=>{
 const panel=read('panel.html'),nodes={},sent=[],tracks=[],released=[]
 class Element extends EventTarget{
  constructor(){super();this.value='';this.classList={toggle(){}};this.duration=60;this.videoWidth=this.naturalWidth=640;this.videoHeight=this.naturalHeight=480}
  set src(v){if(v)this.dispatchEvent(new Event('load'))}
  set currentTime(t){this.dispatchEvent(new Event('seeked'))}
  load(){this.dispatchEvent(new Event('loadedmetadata'))}
  append(){} replaceChildren(){} querySelectorAll(){return []}
  removeAttribute(){} getContext(){return {drawImage(){}}}
  toDataURL(){return 'data:image/jpeg;base64,AA=='}
 }
 class Recorder{
  start(){this.state='recording'}
  stop(){this.state='inactive';this.ondataavailable({data:new Blob([Buffer.alloc(512)])});this.onstop()}
 }
 const $=id=>nodes[id]??=new Element()
 const ctx={$,Blob,Image:Element,MediaRecorder:Recorder,window:{MediaRecorder:Recorder,addEventListener(){}},
  FileReader:class{readAsDataURL(){this.result='data:audio/mp4;base64,AQ==';this.onload()}},
  document:{addEventListener(){},createElement:()=>new Element()},
  URL:{createObjectURL:()=> 'blob:local',revokeObjectURL:u=>released.push(u)},
  navigator:{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[{stop:()=>tracks.push(1)}]})}},
  online:true,data:{named:true},AbortSignal,showTestQuotes(){},setTimeout:()=>0,clearTimeout,setInterval:()=>0,clearInterval,
  fetch:async(url,options)=>{
   if(url.startsWith('/control/test/upload/')){
    assert.equal(options.body.size,128)
    return {ok:true,json:async()=>({id:'1'.repeat(36)})}
   }
   sent.push([url,JSON.parse(options.body)]);return {ok:true,json:async()=>({messages:[]})}}}
 vm.runInNewContext(panel.slice(panel.indexOf("let testUser="),panel.indexOf("$('testAccess').onclick")),ctx)
 await $('testRecord').onclick()
 assert.equal($('tryTest').disabled,true)
 $('testCancelMic').onclick()
 assert.equal($('testAttachment').hidden,true)
 await $('testRecord').onclick()
 await $('testRecord').onclick()
 assert.equal(tracks.length,2)
 assert.equal($('testAttachment').hidden,false)
 assert.equal(sent.length,0)
 await $('tryTest').onclick()
 const select=id=>$(id).onchange({target:{files:[new Blob([Buffer.alloc(128)])]}})
 select('testPhotos');$('testRemove').onclick()
 assert.equal(sent.length,1)
 select('testPhotos');$('testText').value='Living room'
 await $('tryTest').onclick()
 ctx.btoa=btoa
 ctx.window.OfflineAudioContext=class{
  async decodeAudioData(){return {length:16000,sampleRate:16000,duration:1,numberOfChannels:1,getChannelData:()=>new Float32Array(16000).fill(.5)}}
 }
 $('testVideo').onchange({target:{files:[new Blob([Buffer.alloc(128)])]}})
 await $('tryTest').onclick()
 const pcm=Buffer.from(sent[2][1].speech,'base64')
 assert.equal(pcm.length,32000)
 assert.equal(pcm.readInt16LE(0),16384)
 assert.equal(sent[1][1].speech,undefined)
 assert.deepEqual(sent[1][1].originals,['1'.repeat(36)])
 assert.deepEqual(sent[2][1].originals,['1'.repeat(36)])
 assert.deepEqual(sent.map(([url,p])=>[url,p.kind,p.parts.length,p.caption]),[
  ['/control/test/media','voice',1,''],['/control/test/media','photos',1,'Living room'],['/control/test/media','video',6,'']
 ])
 assert.equal(released.length,4)
})

function networkFixture(page,responses,actor='Staff',search=''){
 const html=read(page+'.html'),nodes={},timers=new Map(),calls=[]
 const $=id=>nodes[id]??={hidden:false,textContent:'',removeAttribute(){},replaceChildren(){this.cleared=true}}
 const ctx={$,busy:false,online:true,data:{actor},moveTarget:'',guest:false,serial:0,
  showReviews(){},showActivity(){},priceSignature:'',approvingPair:false,showTestQuotes(){},
  working:false,waitingForDraft:null,clock:()=>'',toggle(){},last:0,render(){},
  location:{hash:'',pathname:'/control/moves',search},sessionStorage:{removeItem(){}},
  showJobTool(){},view(){},customerChats:{sync(){}},channelGuide:{sync(){}},halt(){},links:new Map(),removalStatus(){},checkAlerts(){},draw(){},restoreY:null,
  window:{dispatchEvent(){}},Event,CustomEvent,AbortSignal,note(){},
  setTimeout(fn){timers.set(1,fn);return 1},clearTimeout(id){timers.delete(id)},
  async fetch(url,options){
   calls.push(url)
   const status=responses.shift()
   if(!status)throw Error('Network change')
   if(status==='timeout')throw new DOMException('Timed out','TimeoutError')
   if(status==='truncated')return {status:200,ok:true,json:async()=>{throw SyntaxError()}}
   return {status,ok:status===200,json:async()=>({actor,named:true,staff:[actor],all:{paused:false},events:[],jobs:[]})}
  }}
 const part=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)))
 vm.runInNewContext(page==='panel'
  ?part('function offline(', 'window.addEventListener')+part('const canRetryRead=',"$('q').oninput")
  :part('const canRetryRead=','function button(')+part('let retryList',"if(guest){$('back')"),ctx)
 return {ctx,$,calls,timers}
}
test('A channel setup link opens the requested guide only once after sign-in and cannot change settings',async()=>{
 for(const channel of ['messenger','instagram','invalid']){
  const {ctx,calls}=networkFixture('panel',[200,200],'Staff','?setup='+channel)
  const opened=[]
  ctx.location.hash='#chats'
  ctx.openInboxChannel=id=>opened.push(id)
  await ctx.request()
  await ctx.request()
  assert.deepEqual(calls,['/control/status','/control/status'])
  assert.deepEqual(opened,channel==='invalid'?[]:[channel])
 }
})
test('a network change retries status without closing the dashboard or replaying writes',async()=>{
 const {ctx,$,calls,timers}=networkFixture('panel',[0,200,0])
 $('contactLines').value='draft'
 await ctx.request()
 assert.equal($('dashboard').hidden,false)
 await timers.get(1)()
 assert.equal($('offline').hidden,true)
 assert.equal($('contactLines').value,'draft')
 await ctx.request('logout')
 assert.equal(timers.size,0)
 assert.deepEqual(calls,['/control/status','/control/status','/control/logout'])
})
test('persistent outages hide the panel and access refusals skip retry',async()=>{
 for(const responses of [[502,0],[403]]){
  const {ctx,$,timers}=networkFixture('panel',responses)
  await ctx.request()
  if(timers.size)await timers.get(1)()
  assert.equal($('dashboard').hidden,true)
  assert.equal(timers.size,0)
 }
})
test('Moves retains jobs across a transient gateway error and clears on denied access',async()=>{
 const {ctx,$,timers}=networkFixture('moves',[503,200,401])
 await ctx.refresh()
 assert.ok(!$('jobs').cleared)
 await timers.get(1)()
 assert.equal($('connection').textContent,'')
 assert.ok(!$('jobs').cleared)
 await ctx.refresh()
 assert.equal($('jobs').cleared,true)
 assert.equal(timers.size,0)
})

test('four independent staff sessions recover from interrupted reads',async()=>{
 await Promise.all(['timeout','truncated',0,503].map(async(failure,i)=>{
  const actor='Synthetic staff '+i
  const {ctx,$,timers}=networkFixture('panel',[200,failure,200],actor)
  await ctx.request()
  assert.ok($('updated').textContent.startsWith(actor))
  await ctx.request()
  assert.match($('updated').textContent,/Reconnecting/)
  await timers.get(1)()
  assert.equal($('offline').hidden,true)
  assert.ok($('updated').textContent.startsWith(actor))
  assert.equal(timers.size,0)
 }))
})

test('AI Test follows another session read-only, preserves drafts and rejects late replies after switching',async()=>{
 const html=read('panel.html'),nodes={},timers=[],pending=[]
 const $=id=>nodes[id]??={value:'',children:[],replaceChildren(...a){this.children=a},append(...a){this.children.push(...a)},querySelectorAll(){return []}}
 const ctx={$,online:true,data:{named:true},testActive:true,testBusy:false,testMic:null,AbortSignal,
  document:{addEventListener(){},createElement(){return {append(...a){this.children=a}}}},
  Option:class{constructor(label,value){Object.assign(this,{label,value})}},
  setTimeout(fn,ms){timers.push(ms)},clearTimeout(){},
  fetch:url=>new Promise(resolve=>pending.push(d=>resolve({ok:true,status:200,json:async()=>d})))}
 vm.runInNewContext(html.slice(html.indexOf('function savedMedia('),html.indexOf('function forgetTest()')),ctx)
 const chats=[{id:'first',name:'Member',count:1}],messages=[{body:'One desk',sent:'Which day?'}]
 $('testText').value='My unsent text'
 const poll=async data=>{const done=ctx.refreshTeam();pending.shift()(data);await done}
 ctx.document.hidden=true
 const first=ctx.refreshTeam(true)
 pending.shift()({chats})
 await first
 assert.equal($('teamSelect').children.length,2)
 await ctx.refreshTeam()
 assert.equal(pending.length,0)
 ctx.document.hidden=false
 ctx.switchTest('first')
 await poll({chats,messages})
 assert.equal($('ownTest').hidden,true)
 assert.equal($('teamLog').children[0].children[0].textContent,'Member')
 assert.equal($('teamLog').children.length,2)
 assert.equal($('deleteTest').hidden,true)
 await poll({chats})
 assert.equal($('teamLog').children.length,2)
 await poll({chats:[{...chats[0],mine:true}],messages})
 assert.equal($('deleteTest').hidden,false)
 assert.equal(timers.at(-1),4000)
 const late=ctx.refreshTeam()
 ctx.switchTest('')
 pending.shift()({chats,messages})
 await late
 assert.equal($('teamLog').children.length,0)
 assert.equal($('ownTest').hidden,false)
 assert.equal($('testText').value,'My unsent text')
 ctx.switchTest('first')
 await poll({chats:[]})
 assert.equal($('teamView').hidden,true)
 assert.equal($('teamSelect').value,'')
})

test('Saved originals open on demand and stop when the chat attachment is closed',()=>{
 const html=read('panel.html')
 const node=tag=>({tag,children:[],append(...a){this.children.push(...a)},replaceChildren(){this.children=[]},
  querySelectorAll(){return this.children.filter(n=>['audio','video'].includes(n.tag))},pause(){this.paused=true}})
 const ctx={document:{createElement:node}}
 vm.runInNewContext(html.slice(html.indexOf('function savedMedia('),html.indexOf('let teamTimer')),ctx)
 for(const [media,tag] of [['photos','img'],['video','video'],['voice','audio']]){
  const box=node('div')
  ctx.savedMedia(box,{media,originals:['sample']})
  const details=box.children[0],content=details.children[1]
  assert.equal(content.children.length,0)
  details.open=true;details.ontoggle()
  const player=content.children[0]
  assert.equal(player.tag,tag)
  assert.equal(player.src,'/control/test/original/sample')
  if(tag!=='img')assert.equal(player.controls,true)
  details.open=false;details.ontoggle()
  if(tag!=='img')assert.ok(player.paused)
  assert.equal(content.children.length,0)
 }
})
import {publicWorker} from './src/control.js'

function startup(fetch,timeout=setTimeout){
 const events={},origin='https://team.example'
 const self={location:{origin},addEventListener:(name,fn)=>events[name]=fn}
 vm.runInNewContext(publicWorker,{self,fetch,URL,Response,AbortController,setTimeout:timeout,clearTimeout})
 return (request={},preloadResponse)=>{
  let result
  events.fetch({request:{method:'GET',mode:'navigate',url:origin+'/control/#test',...request},
   preloadResponse,respondWith(promise){result=promise}})
  return result
 }
}
test('failed Team navigation opens the public shell and resumes each staff session through live status',async()=>{
 const broken=async()=>{throw TypeError('Tunnel closed')}
 const interrupted=()=>new Response(new ReadableStream({start(c){c.error(Error('Interrupted body'))}}))
 const failures=[startup(broken),startup(interrupted),startup(()=>new Response('',{status:503})),
  startup(()=>new Promise(()=>{}),fn=>setTimeout(fn,1))]
 for(const [i,open] of failures.entries()){
  const response=await open()
  assert.equal(response.headers.get('cache-control'),'no-store')
  assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'none'/)
  const html=await response.text()
  assert.match(html,/<title>Vanooo Team<\/title>/)
  assert.doesNotMatch(html,/No actions are queued|Synthetic staff/)
  assert.ok(html.includes(read('panel.html').split('const canRetryRead=')[1].split("$('q').oninput")[0]))
  const actor='Synthetic staff '+i
  const {ctx,$,timers}=networkFixture('panel',[0,0,200],actor)
  ctx.location.hash='#test'
  await ctx.request()
  await timers.get(1)()
  assert.equal($('dashboard').hidden,true)
  assert.match($('offline').textContent,/could not reach/)
  await ctx.request()
  assert.equal(ctx.location.hash,'#test')
  assert.equal($('dashboard').hidden,false)
  assert.ok($('updated').textContent.startsWith(actor))
 }
})
test('startup prefers live navigation, preserves refusals and never intercepts data, files or actions',async()=>{
 let calls=0
 const open=startup(async()=>{calls++;return new Response('Denied',{status:403})})
 const live=await open({},Promise.resolve(new Response('Live')))
 assert.equal(await live.text(),'Live')
 for(const request of [{method:'POST'},{mode:'cors'},{url:'https://elsewhere.example/control/'},
  {url:'https://team.example/control/moves'},{url:'https://team.example/control/status'}])assert.equal(open(request),undefined)
 assert.equal(calls,0)
 assert.equal((await open()).status,403)
 assert.equal(calls,1)
})
