import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash,createHmac,randomUUID} from 'node:crypto'
import {mkdtempSync,readFileSync,readdirSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Readable} from 'node:stream'
import vm from 'node:vm'
import {enquiries} from './src/enquiries.js'
import {channels,waMessage} from './src/enquiry-inputs.js'
import {memory} from './src/memory.js'
import {probe} from './src/receiver.js'
import {account,phone} from './src/control.js'
import {phoneBridge,phoneEvents,pairDevice} from './src/phone-reader.js'
import {chatSetup} from './src/chat-setup.js'

const sender='447700900110',staff='447700900111',business='__PRIVATE_BUSINESS_NUMBER__'
const digest=s=>createHash('sha256').update(s).digest('hex')
const sign=(k,body)=>createHmac('sha256',k).update(body).digest('hex')
const blank={load:()=>({})}
const event=(field,value)=>({object:'whatsapp_business_account',entry:[{id:account,changes:[{field,
 value:{metadata:{phone_number_id:phone},...value}}]}]})
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'team-enquiries-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const c={APP_SECRET:randomUUID(),CHAT_MESSENGER_ID:'1234567',CHAT_INSTAGRAM_ID:'7654321',
  CHAT_EMAIL_SECRET:randomUUID(),CHAT_EMAIL_SOURCE:'Removals mailbox',CHAT_SMS_SECRET:randomUUID(),
  CHAT_NEXTDOOR_SECRET:randomUUID(),CHAT_PHONE_SECRET:randomUUID(),productionStorage:true}
 const store=memory(root,c,'channel-enquiries')
 let now=Date.now()
 const options={c,store,tx:fn=>fn(),excluded:n=>[staff,phone,business].includes(n),clock:()=>now,
  directory:()=>()=>'',customerStore:blank,callStore:blank}
 const desk=enquiries(options)
 const gate={inbox:{enquiries:desk},echo(){},command:()=>null,role:n=>n===staff?'staff':'',isTester:()=>false}
 const app=probe(c,()=>'',gate)
 const post=(url,body,headers)=>{
  const req=Object.assign(Readable.from([Buffer.from(body)]),{url,method:'POST',headers})
  return new Promise(resolve=>{
   let code
   app.emit('request',req,{writeHead:n=>{code=n},end:()=>resolve(code)})
  })
 }
 const meta=(e,secret=c.APP_SECRET)=>{
  const body=JSON.stringify(e)
  return post('/webhook',body,{'x-hub-signature-256':'sha256='+sign(secret,body)})
 }
 const challenge=(path,token,mode='subscribe')=>new Promise(resolve=>{
  let status
  const req={method:'GET',url:path+'?'+new URLSearchParams({'hub.mode':mode,'hub.verify_token':token,'hub.challenge':'12345'}),headers:{}}
  app.emit('request',req,{writeHead:n=>{status=n},end:body=>resolve({status,body})})
 })
 const relay=(channel,input,{path='/enquiries/'+channel,key=c['CHAT_'+channel.toUpperCase()+'_SECRET'],stamp=String(Date.now())}={})=>{
  const body=JSON.stringify(input)
  return post('/enquiries/'+channel,body,{'x-team-time':stamp,'x-team-signature':sign(key,stamp+'\n'+path+'\n'+body)})
 }
 const detail=r=>desk.browse({selected:r.id}).messages
 return {desk,now,meta,relay,post,challenge,options,gate,c,root,detail,advance:n=>{now+=n}}
}

test('Verified WhatsApp, calls, social messages and four signed feeds appear with no AI service or reply credentials',async t=>{
 const f=fixture(t),{now,desk}=f
 const m={id:'wa-one',from:sender,type:'text',text:{body:'Moving a piano'},timestamp:now/1000}
 const incoming=event('messages',{messages:[m,m],contacts:[{wa_id:sender,profile:{name:'Example'}}]})
 assert.equal(await f.meta(incoming),200)
 assert.equal(await f.meta(event('smb_message_echoes',{message_echoes:[{...m,id:'manual',from:business,to:sender,
  timestamp:(now+1000)/1000,text:{body:'Our team can check'}}]})),200)
 const call={from:sender,to:business,id:'call',event:'connect',timestamp:now/1000,session:{sdp:'private media'}}
 assert.equal(await f.meta(event('calls',{calls:[call,{...call,event:'terminate',status:'COMPLETED',timestamp:(now+2000)/1000,duration:2},call]})),200)
 for(const [object,id] of [['page',f.c.CHAT_MESSENGER_ID],['instagram',f.c.CHAT_INSTAGRAM_ID]]){
  const msg={sender:{id:'8888'},recipient:{id},timestamp:now,message:{mid:'same',text:'How much?'}}
  assert.equal(await f.meta({object,entry:[{id,messaging:[msg,{...msg,sender:{id},recipient:msg.sender,
   timestamp:now+1,message:{mid:'echo',text:'Human reply',is_echo:true}}]}]}),200)
 }
 for(const [channel,customer] of [['sms','07700900110'],['email','Example@Example.invalid'],['nextdoor','neighbour'],['phone','+447700900110']]){
  const x={at:now,customer,direction:'in',id:'same',text:'Small move',status:'Missed',channel:'spoof',source:'spoof'}
  assert.equal(await f.relay(channel,x),204)
  assert.equal(await f.relay(channel,x),204)
 }
 const result=desk.browse({},true)
 assert.equal(result.total,8)
 const reviews=desk.reviews(true)
 assert.deepEqual(reviews.rows.map(r=>r.id),result.rows.map(r=>r.id))
 assert.ok(reviews.sources.every(r=>r.received))
 assert.equal(reviews.rows.filter(r=>r.check).length,5)
 assert.deepEqual(result.rows.map(r=>r.channel).sort(),Object.keys(channels).sort())
 assert.ok(result.sources.every(s=>s.configured&&s.at))
 const row=channel=>result.rows.find(r=>r.channel===channel)
 assert.equal(row('email').source,'Removals mailbox')
 assert.equal(row('email').contact,'example@example.invalid')
 assert.equal(row('whatsapp').name,'Example')
 assert.deepEqual(f.detail(row('whatsapp')).map(m=>[m.body,m.direction]),[['Moving a piano','in'],['Our team can check','out']])
 assert.equal(row('whatsapp_calls').count,1)
 assert.match(row('whatsapp_calls').preview,/COMPLETED · 2s/)
 assert.match(row('phone').preview,/Missed/)
 assert.equal(row('sms').contact,'+'+sender)
 for(const id of ['messenger','instagram'])assert.deepEqual(f.detail(row(id)).map(m=>m.direction),['in','out'])
 assert.equal(enquiries(f.options).browse({query:'PIANO'}).total,1)
 assert.doesNotMatch(JSON.stringify(result),/spoof|private media|wa-one/)
 for(const file of readdirSync(f.root))assert.ok(!readFileSync(join(f.root,file)).includes('Moving a piano'))
})

test('Wrong signatures, stale replays, crossed channels, foreign accounts, staff and groups never populate Chat',async t=>{
 const f=fixture(t)
 const m={id:'a',from:sender,type:'text',timestamp:f.now/1000,text:{body:'secret'}}
 const w=event('messages',{messages:[m]})
 assert.equal(await f.meta(w,'wrong'),403)
 w.entry[0].id='unrelated'
 assert.equal(await f.meta(w),200)
 assert.equal(await f.meta(event('messages',{messages:[m],metadata:{phone_number_id:'other'}})),200)
 assert.equal(await f.meta(event('messages',{messages:[{...m,from:staff},{...m,group_id:'1'},{...m,to:'another'}]})),200)
 assert.equal(await f.meta(event('smb_message_echoes',{message_echoes:[{...m,to:staff,from:business}]})),200)
 const msg={sender:{id:'8888'},recipient:{id:'22'},timestamp:f.now,message:{mid:'bad',text:'bad'}}
 for(const id of ['22',f.c.CHAT_MESSENGER_ID])assert.equal(await f.meta({object:'page',entry:[{id,messaging:[msg]}]}),200)
 const x={customer:'+'+sender,id:'1',at:f.now,direction:'in',text:'test'}
 assert.equal(await f.relay('sms',x,{key:f.c.CHAT_EMAIL_SECRET}),403)
 assert.equal(await f.relay('sms',x,{path:'/enquiries/phone'}),403)
 assert.equal(await f.relay('sms',x,{stamp:String(f.now-600000)}),403)
 assert.equal(await f.relay('sms',{...x,customer:'+'+staff}),204)
 assert.equal(await f.relay('sms',{...x,customer:'unknown'}),400)
 assert.equal(await f.relay('sms',{...x,at:f.now-8*86400000}),400)
 delete f.c.CHAT_SMS_SECRET
 assert.equal(await f.post('/enquiries/sms','{}',{}),503)
 assert.equal(await f.post('/enquiries/whatsapp','{}',{}),404)
 assert.equal(f.desk.browse({}).total,0)
})

test('Retained WhatsApp and phone enquiries appear once without exposing review-only data or private attachments',async t=>{
 const f=fixture(t),{options,now}=f
 const h={ref:digest('first'),at:now,body:'Hello',mid:'out1',sent:'Automatic reply'}
 const reserved='do-not-show'
 options.customerStore={load:()=>({rows:[{phone:sender,closed:true,history:[h,{ref:'r',body:'[Phone follow-up]',at:now,mid:'out2',sent:'Approved follow-up'}],quote:{draft:reserved}}]})}
 options.callStore={load:()=>({rows:[
  {id:'abc',phone:sender,at:now,automatic:true,stage:'Check details',summary:'Three crates',channel:'SMS',draft:reserved,note:reserved,driveId:reserved},
  {id:'def',phone:sender,at:now,stage:'Closed'},
  {id:'ghi',phone:staff,at:now,summary:reserved},
  {id:'ijk',phone:sender,at:now,outcome:'Test call',summary:reserved}
 ]})}
 const desk=enquiries(options)
 desk.capture([waMessage(sender,'first',now,'Hello','in'),waMessage(sender,'out1',now+3,'Automatic reply','app'),waMessage(sender,'out1',now+4,'echo','out')])
 const rows=desk.browse({}).rows
 assert.equal(rows.length,2)
 assert.equal(rows.find(r=>r.channel==='whatsapp').count,3)
 const call=rows.find(r=>r.channel==='phone')
 assert.equal(call.count,2)
 const full=rows.map(r=>desk.browse({selected:r.id}))
 assert.ok(full.some(r=>r.messages.some(m=>m.source==='Groundwire'&&m.body.includes('Three crates'))))
 assert.deepEqual(full.find(r=>r.thread.channel==='whatsapp').messages.map(m=>m.body),['Hello','Approved follow-up','Automatic reply'])
 assert.doesNotMatch(JSON.stringify(full),/do-not-show|Phone follow-up|echo|out1/)
 const summary=desk.reviews(false)
 assert.ok(summary.rows.find(r=>r.channel==='phone').pending)
 assert.ok(summary.rows.every(r=>!r.check))
 assert.doesNotMatch(JSON.stringify(summary),/do-not-show|Phone follow-up|echo|out1/)
})

test('Threads, private fields, unknown callers, pagination, delayed events and retention',async t=>{
 const f=fixture(t),{desk,now}=f
 const input={id:'1',at:now,direction:'in',customer:'sample@example.invalid',subject:'Storage',thread:'thread-1',text:'Boxes'}
 for(const update of [{},{id:'2',text:'Verification code 111111'},{id:'3',thread:'thread-2'},{id:'4',customer:'other@example.invalid'}])
  assert.equal(await f.relay('email',{...input,...update}),204)
 assert.equal(desk.browse({channel:'email'}).total,3)
 assert.equal(desk.browse({query:'111111'}).total,0)
 for(const id of ['x','y'])assert.equal(await f.relay('phone',{...input,id,customer:null,status:'Missed'}),204)
 assert.equal(desk.browse({channel:'phone'}).total,2)
 desk.capture(Array.from({length:80},(_,i)=>waMessage(sender,'m'+i,now-i,'item'+i,'in')))
 const thread=desk.browse({channel:'whatsapp'}).rows[0]
 assert.equal(thread.preview,'item0')
 assert.equal(thread.count,80)
 assert.equal(f.detail(thread).length,50)
 assert.equal(desk.browse({selected:thread.id,limit:100}).messages.length,80)
 desk.capture(Array.from({length:31},(_,i)=>waMessage(String(447700900500+i),'unique'+i,now,'message','in')))
 assert.equal(desk.browse({}).rows.length,30)
 assert.equal(desk.browse({offset:30}).rows.length,7)
 f.advance(7*86400000+1)
 assert.equal(desk.browse({}).total,0)
})

test('Storage failure is retryable and Chat requires a current named staff session',async t=>{
 const f=fixture(t)
 const api=async(access,body={query:'',channel:'',offset:0,limit:50})=>f.desk.handle(Readable.from([JSON.stringify(body)]),access,(n,data)=>({n,data}))
 assert.equal((await api(()=>null)).n,403)
 let active=true
 assert.equal((await api(()=>{const a=active;active=false;return a?{name:'member'}:null})).n,403)
 assert.equal((await api(()=>({name:'member'}),{})).n,400)
 const r=await api(()=>({name:'member'}))
 assert.equal(r.n,200)
 assert.doesNotMatch(JSON.stringify(r),/configured|SECRET/)
 f.options.store.load=()=>{throw Error('private details')}
 assert.equal(await f.relay('sms',{id:'m1',text:'Hi',at:f.now,direction:'in',customer:'+'+sender}),503)
 assert.equal(await f.meta(event('messages',{messages:[{from:sender,id:'msg',timestamp:f.now/1000,type:'text',text:{body:'Hi'}}]})),503)
 assert.deepEqual(await api(()=>({name:'member'})),{n:503,data:{}})
})

test('Gmail uses customer labels and separates Nextdoor notices, filters private threads and signs UTF-8 bytes',async t=>{
 const f=fixture(t)
 const own='team@example.invalid',contact='visitor@example.invalid',notice='notify@nextdoor.invalid'
 const prefs={TEAM_MAILBOXES:own,TEAM_NEXTDOOR_SENDERS:notice,...f.c}
 const message=(id,from,to,body)=>({
  getId:()=>id,getFrom:()=>from,getTo:()=>to,getDate:()=>new Date(f.now),getSubject:()=>'Moving quote',
  isDraft:()=>false,isInTrash:()=>false,getPlainBody:()=>body
 })
 const mail=[message('a',contact,own,'Can I move? £20'),message('b',own,contact,'I will check'),
  message('c',own,own,'staff'),message('d',notice,own,'mislabelled')]
 const notices=[message('e',notice,own,'سعر النقل https://example.invalid/private-token'),message('f',contact,own,'spoof')]
 const events=[],cache=new Map()
 const ctx={
  LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},
  CacheService:{getScriptCache:()=>({get:k=>cache.get(k),put:(k,v)=>cache.set(k,v)})},
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>prefs[k]})},
  GmailApp:{getUserLabelByName:name=>name,search:q=>[{
   getId:()=>'thread',getMessages:()=>q.startsWith('label:Vanooo-Nextdoor ')?notices:mail
  }]},
  Utilities:{Charset:{UTF_8:'utf8'},computeHmacSha256Signature:(s,k)=>Array.from(Buffer.from(sign(k,s),'hex'),x=>x>=128?x-256:x)},
  UrlFetchApp:{fetch(url,options){
   assert.equal(options.followRedirects,false)
   events.push([new URL(url).pathname,options.payload,Object.fromEntries(Object.entries(options.headers).map(([k,v])=>[k.toLowerCase(),v]))])
   return {getResponseCode:()=>204}
  }}
 }
 vm.runInNewContext(readFileSync(new URL('./src/enquiry-mail.gs',import.meta.url),'utf8'),ctx)
 assert.equal(ctx.noticeName_('New message from Example Neighbour',''),'Example Neighbour')
 assert.equal(ctx.noticeName_('Question','Sample via Nextdoor <notify@nextdoor.invalid>'),'Sample')
 assert.equal(ctx.noticeName_('New activity in your neighbourhood','Nextdoor'),'')
 ctx.readCustomerMail()
 ctx.readCustomerMail()
 assert.equal(events.length,3)
 for(const e of events)assert.equal(await f.post(...e),204)
 const rows=f.desk.browse({}).rows
 assert.equal(rows.length,2)
 const email=rows.find(r=>r.channel==='email')
 assert.deepEqual(f.detail(email).map(m=>m.direction),['in','out'])
 assert.match(rows.find(r=>r.channel==='nextdoor').preview,/سعر النقل \[Link\]/)
 assert.doesNotMatch(JSON.stringify(events),/private-token|spoof|mislabelled|staff/)
})

test('Android bridge reads only SMS and call logs on an opted-in device, retries safely and never sends a reply',async t=>{
 const f=fixture(t)
 assert.throws(()=>phoneBridge(f.c),/Dedicated/)
 const env={...f.c,TEAM_BUSINESS_DEVICE:'dedicated'}
 const text={received:new Date(f.now).toISOString(),type:'inbox',body:'Need a van',number:'07700900110'}
 const records={sms:[text,{...text,type:'sent',body:'What day?'},{...text,type:'draft',body:'Draft'},{...text,number:'BANK'}],
  phone:[{date:f.now,type:'MISSED',phone_number:'+'+sender,duration:'0',name:'Private contact'},{date:f.now,type:'INCOMING',phone_number:'-1',duration:'23'}]}
 let posts=0
 const post=async(url,options)=>{
  posts++
  assert.equal(options.redirect,'error')
  assert.doesNotMatch(options.body,/Draft|BANK|Private contact/)
  if(posts===1)return {status:503}
  return {status:await f.post(new URL(url).pathname,options.body,options.headers)}
 }
 const run=phoneBridge(env,async channel=>records[channel],post)
 assert.equal(await run(),false)
 assert.equal(await run(),true)
 assert.equal(await run(),true)
 assert.equal(posts,5)
 assert.equal(f.desk.browse({channel:'phone'}).total,2)
 assert.equal(f.desk.browse({channel:'sms'}).rows[0].count,2)
 assert.equal(phoneEvents('sms',[text,{...text,received:f.now-8*86400000}],f.now).length,1)
 const android=phoneEvents('sms',[{address:'07700 900110',date:Math.floor(f.now/1000),type:1,body:'Hi'}],f.now)
 assert.equal(android[0].customer,'+'+sender)
 assert.equal(android[0].direction,'in')
 const missed=phoneEvents('phone',[{number:'+44 7700 900110',date:f.now,type:3}],f.now)
 assert.equal(missed[0].status,'Missed')
 assert.equal(missed[0].customer,'+'+sender)
})

test('Review acknowledgements are private, scoped to the current event and leave the conversation open to new messages',async t=>{
 const f=fixture(t)
 const post=(id,at)=>f.relay('sms',{customer:'+'+sender,direction:'in',at,id,text:'Quote please'})
 const ack=(r,access=()=>({name:'Member'}))=>f.desk.handle(Readable.from([JSON.stringify({
  action:'reviewed',confirm:true,id:r.id,check:r.check
 })]),access,status=>status)
 await post('a',f.now)
 const initial=f.desk.reviews().rows[0]
 assert.equal(await ack(initial,()=>null),403)
 await post('b',f.now+1)
 assert.equal(await ack(initial),409)
 const changed=f.desk.reviews().rows[0]
 assert.equal(await ack(changed),200)
 assert.equal(await ack(changed),409)
 await post('b',f.now+1)
 const reviewed=enquiries(f.options).reviews().rows[0]
 assert.equal(reviewed.reviewed,true)
 assert.equal(reviewed.check,undefined)
 assert.equal(f.detail(reviewed).length,2)
 await post('c',f.now+2)
 assert.ok(f.desk.reviews().rows[0].check)
 assert.equal(f.desk.browse({}).rows[0].check,undefined)
})

test('Reviews keeps distinct people, profile names and exact thread keys beyond the first Chats page',async t=>{
 const f=fixture(t)
 f.desk.capture(Array.from({length:37},(_,i)=>waMessage(String(447700900500+i),'w'+i,f.now,'Hi','in')))
 const id=f.c.CHAT_INSTAGRAM_ID
 const msg={sender:{id:'8888',username:'example'},recipient:{id},timestamp:Math.floor(f.now/1000),message:{mid:'one',text:'Hello'}}
 assert.equal(await f.meta({object:'instagram',entry:[{id,messaging:[msg]}]}),200)
 const summary=f.desk.reviews()
 assert.equal(summary.rows.length,38)
 assert.equal(summary.rows.find(r=>r.channel==='instagram').name,'@example')
 assert.equal(f.detail(summary.rows.at(-1)).length,1)
})

test('Chat view renders source and text safely, ignores stale responses, clears on sign-out and keeps controls separate',async()=>{
 const html=readFileSync(new URL('./src/panel.html',import.meta.url),'utf8')
 const nodes={},requests=[]
 const make=tag=>({tag,children:[],value:'',dataset:{},options:[{}],focus(){},add(x){this.options.push(x)},
  append(el){this.children.push(el)},replaceChildren(){this.children=[];this.textContent=''}})
 const $=id=>nodes[id]??=make(id)
 const ctx={$,document:{createElement:make},Option:class{},setTimeout,clearTimeout,AbortController,AbortSignal,
  clock:()=>'',fetch:(url,opts)=>new Promise(resolve=>requests.push({url,opts,reply:d=>resolve({ok:true,json:async()=>d})}))}
 const part=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)))
 vm.runInNewContext(part('function customerNode(','function loadCard(')+part('const customerChats=','const views=')+';this.chat=customerChats',ctx)
 const tick=()=>new Promise(resolve=>setTimeout(resolve,10))
 const row={channel:'sms',id:'a'.repeat(64),contact:'+447700900000',preview:'<script>test</script>',source:'Google Messages',direction:'in'}
 const sources=[{label:'SMS',id:'sms'}]
 ctx.chat.sync('staff')
 assert.equal(requests[0].url,'/control/enquiries')
 requests[0].reply({total:1,rows:[row],sources})
 await tick()
 const button=$('feedRows').children[0]
 assert.equal(button.children[0].children[0].textContent,'SMS')
 assert.equal(button.children[2].textContent,'Google Messages')
 assert.match(button.children[3].textContent,/<script>test/)
 await button.onclick()
 await tick()
 assert.equal(JSON.parse(requests[1].opts.body).selected,row.id)
 requests[1].reply({thread:row,messages:[{...row,body:'Customer enquiry'}],sources})
 await tick()
 assert.equal($('feedDetail').children.at(-1).children.at(-1).textContent,'Customer enquiry')
 ctx.chat.sync('staff')
 ctx.chat.sync('')
 requests[2].reply({thread:row,messages:[row],sources})
 await tick()
 assert.equal($('feedDetail').children.length,0)
 assert.equal($('chatFeed').hidden,true)
 assert.ok(requests.every(r=>r.opts.cache==='no-store'))
})

function settings(f){
 let now=f.now
 const c={APP_SECRET:randomUUID()}
 const store=memory(f.root,c,'chat-source-settings',Number.MAX_SAFE_INTEGER)
 const create=()=>chatSetup({c,tx:fn=>fn(),store,clock:()=>now})
 const setup=create()
 const send=(status,result)=>({status,result})
 const manage=(channel,action,extra={},owner=()=>true)=>setup.handle(Readable.from([JSON.stringify({action,channel,...extra})]),owner,send)
 const issue=async channel=>{
  const {version}= (await manage(channel,'status')).result
  return (await manage(channel,'issue',{version,confirm:true})).result.code
 }
 const redeem=(channel,code,headers={})=>setup.pair({method:'POST',headers:{'x-team-channel':channel,'x-team-pair':code,...headers}},send)
 f.gate.inbox.chatSetup=setup
 return {setup,c,manage,redeem,issue,create,advance:n=>{now+=n}}
}

test('Only a verified owner can pair readers, once, for the correct channel and within the activation window',async t=>{
 const f=fixture(t)
 const {setup,manage,issue,redeem,create,advance}=settings(f)
 assert.equal((await manage('sms','status',{},()=>false)).status,403)
 let calls=0
 assert.equal((await manage('sms','issue',{version:'',confirm:true},()=>++calls===1)).status,403)
 assert.equal((await manage('sms','issue',{version:''})).status,400)
 assert.equal((await manage('whatsapp','stop',{version:'',confirm:true})).status,400)
 const expired=await issue('sms')
 advance(31*60000)
 assert.equal(redeem('sms',expired).status,403)
 const first=await issue('sms'),code=await issue('sms')
 assert.equal(redeem('sms',first).status,403)
 assert.equal(redeem('phone',code).status,403)
 assert.equal(redeem('sms',code,{origin:'https://example.invalid'}).status,403)
 const key=await pairDevice('sms',code,async(url,req)=>{
  assert.equal(new URL(url).pathname,'/control/chat-pair')
  const {status,result}=redeem(req.headers['x-team-channel'],req.headers['x-team-pair'])
  return {status,json:()=>result}
 })
 assert.equal(create().config().CHAT_SMS_SECRET,key)
 assert.equal(redeem('sms',code).status,403)
 const status=await manage('sms','status')
 assert.ok(status.result.ready)
 assert.ok(!JSON.stringify(status).includes(key)&&!JSON.stringify(status).includes(code))
 for(const file of readdirSync(f.root))assert.ok(!readFileSync(join(f.root,file)).includes(key))
 const event={at:f.now,id:'one',customer:'+'+sender,direction:'in',text:'Example'}
 assert.equal(await f.relay('sms',event,{key}),204)
 assert.equal((await manage('sms','stop',{version:'',confirm:true})).status,409)
 assert.equal((await manage('sms','stop',{version:status.result.version,confirm:true})).status,200)
 assert.equal(await f.relay('sms',{...event,id:'second'},{key}),503)
 assert.equal(setup.config().CHAT_SMS_SECRET,undefined)
 assert.equal(f.desk.browse({}).total,1)
})

test('Saved Page and Instagram IDs restrict verified events and existing server configuration wins',async t=>{
 const f=fixture(t),{manage,c}=settings(f)
 for(const [channel,object] of [['instagram','instagram'],['messenger','page']]){
  const version=(await manage(channel,'status')).result.version
  const set=id=>manage(channel,'set',{version,id,confirm:true})
  assert.equal((await set('bad value')).status,409)
  assert.equal((await set('998877')).status,200)
  const send=id=>f.meta({object,entry:[{id,messaging:[{sender:{id:'100'},recipient:{id},timestamp:f.now,message:{mid:'incoming',text:'Check'}}]}]})
  await send('998876')
  assert.equal(f.desk.browse({channel}).total,0)
  await send('998877')
  assert.equal(f.desk.browse({channel}).total,1)
 }
 c.CHAT_EMAIL_SECRET=randomUUID()
 const status=(await manage('email','status')).result
 assert.ok(status.managed)
 assert.equal((await manage('email','stop',{version:status.version,confirm:true})).status,409)
})

test('Owner callback verification is scoped, single-use and independent of WhatsApp and reader pairing',async t=>{
 const f=fixture(t),{manage,advance,create,redeem}=settings(f)
 f.c.VERIFY_TOKEN=randomUUID()
 const path='/webhook/messenger'
 const change=async(action,fields={})=>manage('messenger',action,{version:(await manage('messenger','status')).result.version,confirm:true,...fields})
 assert.equal((await change('callback')).status,409)
 assert.equal((await change('set',{id:'9111'})).status,200)
 assert.equal((await manage('messenger','callback',{},()=>false)).status,403)
 const first=(await change('callback')).result.code
 advance(610000)
 assert.equal((await f.challenge(path,first)).status,403)
 const second=(await change('callback')).result.code
 const {code,verifying}=(await change('callback')).result
 assert.ok(verifying>f.now)
 assert.equal((await f.challenge(path,second)).status,403)
 assert.equal((await f.challenge(path,code,'test')).status,403)
 assert.equal((await f.challenge('/webhook/instagram',code)).status,403)
 assert.equal((await f.challenge('/webhook',code)).status,403)
 assert.equal((await f.challenge(path,f.c.VERIFY_TOKEN)).status,403)
 assert.equal(redeem('email',code).status,403)
 f.gate.inbox.chatSetup=create()
 assert.deepEqual(await f.challenge(path,code),{status:200,body:'12345'})
 assert.equal((await f.challenge(path,code)).status,403)
 const check=(await manage('messenger','status')).result
 assert.ok(check.verified&&!check.verifying&&!JSON.stringify(check).includes(code))
 assert.deepEqual(await f.challenge('/webhook',f.c.VERIFY_TOKEN),{status:200,body:'12345'})
 assert.equal(f.desk.browse({}).total,0)
 const revoked=(await change('callback')).result.code
 assert.equal((await change('stop')).status,200)
 assert.equal((await f.challenge(path,revoked)).status,403)
})

test('Signed social callbacks capture exact long numeric IDs and standby deliveries once, with private diagnostics',async t=>{
 const f=fixture(t),{manage,c}=settings(f)
 const id='17800000000000001',sender='17800000000000003'
 const check=async channel=>(await manage(channel,'status')).result
 const send=(path,body,key=f.c.APP_SECRET)=>f.post('/webhook/'+path,body,{'x-hub-signature-256':'sha256='+sign(key,body)})
 for(const [channel,object,field] of [['messenger','page','standby'],['instagram','instagram','messaging']]){
  const opposite=channel==='instagram'?'messenger':'instagram'
  c['CHAT_'+channel.toUpperCase()+'_ID']=id
  const body=JSON.stringify({object,entry:[{id,time:f.now,[field]:[{sender:{id:sender},recipient:{id},message:{mid:'m1',text:'Example message'}}]}]})
   .replaceAll('"'+id+'"',id).replaceAll('"'+sender+'"',sender)
  assert.equal(await send(opposite,body),403)
  assert.equal(await send(channel,body,'wrong'),403)
  assert.equal((await check(channel)).activity,undefined)
  assert.equal(await send(channel,body.replaceAll(id,'17800000000000002')),200)
  assert.equal((await check(channel)).activity.result,'account')
  assert.equal(await send(channel,body.replace('m1','')),200)
  assert.equal((await check(channel)).activity.result,'format')
  assert.equal(f.desk.browse({channel}).total,0)
  assert.equal(await send(channel,body),200)
  assert.equal(await send(channel,body.replace('standby','messaging')),200)
  const row=f.desk.reviews().rows.find(r=>r.channel===channel)
  assert.ok(row.check)
  assert.equal(row.count,1)
  assert.equal(row.contact,sender)
  const status=await check(channel)
  assert.equal(status.activity.result,'incoming')
  for(const value of [id,sender,'Example message'])assert.ok(!JSON.stringify(status).includes(value))
  assert.equal((await manage(channel,'status',{},()=>false)).status,403)
  const code=(await manage(channel,'callback',{version:status.version,confirm:true})).result.code
  assert.equal((await f.challenge('/webhook/'+channel,code)).status,200)
  assert.equal((await manage(channel,'stop',{version:(await check(channel)).version,confirm:true})).status,409)
 }
 assert.equal(f.desk.browse({}).total,2)
})

test('Owner reader downloads are standalone and customer-only Gmail setup exchanges one-time codes before scheduling',async t=>{
 const f=fixture(t),{manage,issue,redeem,setup}=settings(f)
 const body=(await manage('phone','reader')).result.script
 assert.ok(body.includes('function number(input)')&&!body.includes('./commands.js')&&!body.includes('__PRIVATE_'))
 const phone=await import('data:text/javascript;base64,'+Buffer.from(body).toString('base64'))
 assert.equal(phone.phoneEvents('sms',[{type:'inbox',number:'07700900110',received:f.now,body:'Hi'}],f.now)[0].customer,'+'+sender)
 const props={TEAM_CUSTOMER_INBOX:'yes',TEAM_MAILBOXES:'test@example.invalid',TEAM_NEXTDOOR_SENDERS:'notify@nextdoor.invalid',
  TEAM_EMAIL_PAIR:await issue('email'),TEAM_NEXTDOOR_PAIR:await issue('nextdoor')}
 let checked=0,scheduled=false
 const ctx={LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},CacheService:{getScriptCache:()=>new Map()},
  GmailApp:{search:q=>{assert.ok(q.startsWith('after:'));checked++;return []}},
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k],setProperty:(k,v)=>{props[k]=v},deleteProperty:k=>delete props[k]})},
  ScriptApp:{getProjectTriggers:()=>[],newTrigger:()=>({timeBased:()=>({everyMinutes:()=>({create:()=>{scheduled=true}})})})},
  UrlFetchApp:{fetch:(url,{headers})=>{
   assert.equal(new URL(url).pathname,'/control/chat-pair')
   const x=redeem(headers['X-Team-Channel'],headers['X-Team-Pair'])
   return {getResponseCode:()=>x.status,getContentText:()=>JSON.stringify(x.result)}
  }}}
 vm.runInNewContext((await manage('email','reader')).result.script,ctx)
 ctx.startCustomerMail()
 assert.equal(checked,2)
 assert.ok(scheduled)
 assert.ok(!props.TEAM_EMAIL_PAIR&&!props.TEAM_NEXTDOOR_PAIR)
 assert.equal(setup.config().CHAT_EMAIL_SECRET,props.CHAT_EMAIL_SECRET)
 assert.equal(setup.config().CHAT_NEXTDOOR_SECRET,props.CHAT_NEXTDOOR_SECRET)
})

test('The setup guide opens for the owner, displays a code only upon request and hides it on logout',async()=>{
 const html=readFileSync(new URL('./src/panel.html',import.meta.url),'utf8')
 const nodes={},requests=[]
 const createElement=tag=>({tag,children:[],value:'',append(x){this.children.push(x)},replaceChildren(){this.children=[]},setAttribute(){}})
 const $=id=>nodes[id]??=createElement(id)
 const ctx={$,document:{createElement},window:{addEventListener(){}},location:{origin:'https://example.invalid'},
  setTimeout:()=>1,clearTimeout(){},clock:()=>'',AbortSignal,confirm:()=>true,fetch:async(url,opts)=>{
   const x=JSON.parse(opts.body)
   assert.equal(url,'/control/chat-setup')
   requests.push(x)
   return {ok:true,json:async()=>x.action==='issue'?{pending:1,code:'mock'}:x.channel==='messenger'?
    {version:'v2',ready:true,code:x.action==='callback'?'mock-meta':undefined,activity:{at:10,result:'account'}}:{version:'v1'}}
  }}
 const part=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)))
 vm.runInNewContext(part('function customerNode(','function loadCard(')+part('const channelGuide=','const customerChats=')+';this.guide=channelGuide',ctx)
 ctx.guide.sync('owner')
 const guide=$('channelGuide')
 guide.open=true
 await guide.ontoggle()
 assert.equal(requests.length,0)
 $('setupSource').value='email'
 await $('setupSource').onchange()
 assert.equal(requests[0].action,'status')
 const button=$('setupActions').children.find(el=>el.textContent==='Create pairing code')
 await button.onclick()
 assert.deepEqual(requests[1],{channel:'email',action:'issue',version:'v1',confirm:true})
 assert.equal($('setupOutput').children[0].children[0].value,'mock')
 $('setupSource').value='messenger'
 await $('setupSource').onchange()
 assert.equal($('setupOutput').children.length,0)
 assert.ok($('setupActions').children.some(el=>el.textContent?.includes('different account')))
 assert.ok($('setupSteps').children.some(el=>el.textContent?.includes('/webhook/messenger')))
 await $('setupActions').children.find(el=>el.textContent==='Create verify token').onclick()
 assert.deepEqual(requests.at(-1),{channel:'messenger',action:'callback',version:'v2',confirm:true})
 assert.equal($('setupOutput').children[0].children[0].value,'mock-meta')
 ctx.guide.sync('')
 assert.equal(guide.hidden,true)
 assert.equal($('setupOutput').children.length,0)
})
