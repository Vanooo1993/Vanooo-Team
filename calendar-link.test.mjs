import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {calendarBridge} from './src/calendar-bridge.js'

const route='#sign-'+randomUUID()
const subscription={endpoint:'https://web.push.apple.com/0123456789abcdef',keys:{auth:'a'.repeat(22),p256dh:'b'.repeat(87)}}
function fixture(){
 let state={},cookie='',active=true
 const messages=[]
 const push={generateVAPIDKeys:()=>({publicKey:'public',privateKey:'never return'}),sendNotification:async(sub,data)=>messages.push({sub,data})}
 const bridge=calendarBridge({load:()=>structuredClone(state),save:v=>{state=structuredClone(v)}},fn=>fn(),k=>active&&['team','other'].includes(k)?{name:k}:null,push)
 async function request(action,key='guest',extra={},browser=cookie){
  const req={headers:{cookie:browser},setEncoding(){},async *[Symbol.asyncIterator](){yield JSON.stringify({action,...extra})}}
  const res={setHeader(name,value){assert.match(value,/Secure; HttpOnly; SameSite=Strict/);cookie=value.split(';')[0]}}
  return bridge(req,res,key,(status,d)=>({status,...d}))
 }
 return {request,messages,revoke:()=>active=false,push}
}
test('Signed-out Safari can only queue a validated destination for its paired app',async()=>{
 const {request,messages,revoke}=fixture()
 assert.equal((await request('setup')).status,403)
 assert.equal((await request('claim')).status,403)
 assert.equal((await request('queue','guest',{route})).status,409)
 assert.deepEqual(await request('setup','team'),{status:200,publicKey:'public',connected:false})
 const {code}=await request('code','team',{subscription})
 assert.match(code,/^\d{8}$/)
 assert.equal((await request('queue','guest',{route:'https://example.org',code})).status,400)
 assert.deepEqual(await request('queue','guest',{route,code}),{status:200,queued:true,notified:true})
 assert.equal((await request('queue','guest',{route,code},'')).status,409)
 assert.equal((await request('linked')).linked,true)
 assert.equal(messages.length,1)
 const {ref}=JSON.parse(messages[0].data)
 assert.deepEqual(Object.keys(JSON.parse(messages[0].data)),['ref'])
 assert.equal((await request('claim','other',{ref})).route,undefined)
 assert.equal((await request('claim','team',{ref:'wrong'})).route,undefined)
 assert.equal((await request('claim','team',{ref})).route,route)
 assert.equal((await request('claim','team',{ref})).route,undefined)
 revoke()
 assert.equal((await request('linked')).linked,false)
 assert.equal((await request('queue','guest',{route})).status,409)
})
test('Icon fallback survives unavailable push, expires and disconnects',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.now()})
 const {request,push}=fixture()
 await request('setup','team')
 const wrong={...subscription,endpoint:'https://example.org/0123456789abcdef'}
 assert.equal((await request('code','team',{subscription:wrong})).status,400)
 const first=await request('code','team')
 t.mock.timers.tick(301000)
 assert.equal((await request('queue','guest',{route,code:first.code})).status,409)
 const {code}=await request('code','team')
 await request('queue','guest',{route,code})
 assert.equal((await request('claim','team')).route,route)
 t.mock.timers.tick(3000)
 const next=await request('code','team',{subscription})
 push.sendNotification=async()=>{throw Error('unavailable')}
 for(const kind of ['inventory','quote','sign']){
  t.mock.timers.tick(3000)
  const target='#'+kind+'-'+randomUUID()
  const queued=await request('queue','guest',{route:target,code:kind==='inventory'?next.code:undefined})
  assert.equal(queued.notified,false)
  assert.equal((await request('claim','team')).route,target)
 }
 t.mock.timers.tick(3000)
 await request('queue','guest',{route})
 t.mock.timers.tick(301000)
 assert.equal((await request('claim','team')).route,undefined)
 await request('disconnect','team')
 assert.equal((await request('linked')).linked,false)
})
test('Calendar login and handoff do not open an empty tab',()=>{
 const panel=readFileSync('src/panel.html','utf8')
 const pair=panel.slice(panel.indexOf("$('pair').onclick"))
 assert.doesNotMatch(pair,/window.open|about:blank/)
 assert.match(panel,/whatsapp:\/\/send/)
 assert.match(panel,/Connect and open in Team/)
 new Function(readFileSync('src/calendar-ui.html','utf8').split('<script>')[1].split('</script>')[0])
})

test('The app opens exactly the requested screen from a notification or icon',async()=>{
 const code=readFileSync('src/calendar-ui.html','utf8').split('<script>')[1].split('</script>')[0]
 for(const mode of ['icon','notification']){
  const ref='a'.repeat(64),events={},element={prepend(){},hidden:true},opened=[]
  const location={hash:mode==='icon'?'':'#open-'+ref,assign:path=>opened.push(path)}
  const doc={getElementById:()=>element,createElement:()=>({}),querySelector:()=>null,addEventListener(){}}
  const win={addEventListener:(k,fn)=>events[k]=fn}
  const request=async(path,options)=>{
   assert.equal(path,'/control/calendar-link')
   const x=JSON.parse(options.body)
   assert.equal(x.action,'claim')
   assert.equal(x.ref,mode==='icon'?undefined:ref)
   return {ok:true,json:async()=>({route})}
  }
  new Function('document','window','location','navigator','MutationObserver','fetch',code)(doc,win,location,{standalone:true},class{observe(){}},request)
  await events.pageshow()
  assert.deepEqual(opened,['/control/moves'+route])
 }
})
test('Service worker click opens a same-origin route with an opaque reference only',async()=>{
 const events={},opened=[],ref='e'.repeat(64)
 new Function('self',readFileSync('src/sw.js','utf8'))({addEventListener:(name,fn)=>events[name]=fn,clients:{openWindow:url=>opened.push(url)}})
 for(const id of ['https://example.org',ref])events.notificationclick({notification:{data:{ref:id},close(){}},waitUntil(){}})
 assert.deepEqual(opened,['/control/#open-'+ref])
})

test('Connecting from Safari opens the exact move once, without granting Safari staff access',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.now()})
 const {request}=fixture()
 assert.equal((await request('start','guest',{route:'https://example.org'})).status,400)
 const {code}=await request('start','guest',{route})
 assert.equal((await request('connect','guest',{code})).status,403)
 assert.deepEqual(await request('connect','team',{code}),{status:200,route})
 t.mock.timers.tick(4000)
 assert.equal((await request('connect','other',{code})).status,409)
 assert.equal((await request('linked')).linked,true)
 assert.equal((await request('claim','guest')).status,403)
 const next='#inventory-'+randomUUID()
 assert.equal((await request('queue','guest',{route:next})).queued,true)
 assert.equal((await request('claim','team')).route,next)
 const expired=await request('start','guest',{route})
 t.mock.timers.tick(300001)
 assert.equal((await request('connect','team',{code:expired.code})).status,409)
})
test('Safari goes straight to the target without notifications and retains optional manual transfer',async()=>{
 const panel=readFileSync('src/panel.html','utf8')
 const script=panel.slice(panel.indexOf('const moveTarget='),panel.indexOf("if(location.pathname==='/control')"))
 for(const kind of ['inventory','quote','sign'])for(const linked of [false,true]){
  const hash='#'+kind+'-'+randomUUID(),events={},els={},calls=[]
  const get=id=>els[id]??={value:'',append(){}}
  const win={addEventListener:(k,fn)=>events[k]=fn}
  const request=async(path,options)=>{
   calls.push(JSON.parse(options.body))
   return {ok:true,json:async()=>({linked,code:'12345678'})}
  }
  const doc={hidden:true,getElementById:get,addEventListener:win.addEventListener}
  new Function('document','window','location','fetch',script)(doc,win,{hash},request)
  assert.equal(calls.length,0)
  assert.equal(get('loginHeading').textContent,'Sign in once in Safari')
  const direct=panel.slice(panel.indexOf('function openCalendarScreen()'),panel.indexOf('async function request('))
  const opened=[]
  new Function('location','moveTarget',direct+';openCalendarScreen()')({replace:x=>opened.push(x)},hash)
  assert.deepEqual(opened,['/control/moves'+(kind==='inventory'?hash:(kind==='quote'?'?quote=':'?form=')+hash.slice(1+kind.length+1))])
  get('optionalDevice').open=true
  await get('optionalDevice').ontoggle()
  assert.deepEqual(calls,[{action:'linked'}])
  if(linked)await get('routeSend').onclick()
  if(!linked){
   assert.match(get('routeStart').textContent,/^Open .+ in Team$/)
   await get('routeStart').onclick()
   assert.equal(get('routeNumber').textContent,'1234 5678')
  }
  assert.deepEqual(calls,[{action:'linked'},{action:linked?'queue':'start',route:hash}])
 }
})

import {controls} from './src/control.js'
import {Readable} from 'node:stream'
import {mkdtempSync,rmSync,readdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
test('One staff sign-in survives restart, renews on calendar visits and stops on logout or expiry',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.now()})
 const root=mkdtempSync(join(tmpdir(),'team-links-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const staff='447700900333',config={APP_SECRET:randomUUID(),team:{[staff]:'Example'}}
 let gate=controls(config,root)
 const db=new DatabaseSync(join(root,readdirSync(root)[0],'switches.sqlite'))
 const id=randomUUID(),day='2099-01-02',pdf=Buffer.from('%PDF-synthetic')
 db.prepare('INSERT INTO trips(id,day,details,notices) VALUES(?,?,?,?)').run('example',day,JSON.stringify({requestId:id,day,name:'Example',from:'AB12CD',to:'AB23CD',inventory:'2 chairs',tier:'Standard',quoteId:'test',total:20000}),JSON.stringify({pdf:pdf.toString('base64')}))
 db.close()
 let cookie=''
 const req=async(path,method='POST',data={})=>{
  const r=Readable.from([JSON.stringify(data)])
  r.headers={origin:'https://pristine-blueviolet-manatee-98.hostingersite.com','x-vanooo':'control',cookie}
  r.method=method;r.url='/control/'+path
  const out={}
  await gate.handle(r,{setHeader:(n,v)=>{out.cookie=v},writeHead:(n,h)=>{out.status=n;out.headers=h},end:b=>{out.body=method==='POST'?JSON.parse(b):b}},r.url.split('?')[0],{})
  return out
 }
 const login=async()=>{
  const pair=await req('pair')
  cookie=pair.cookie.split(';')[0]
  assert.equal((await req('move-session')).status,401)
  gate.command('AI LINK '+pair.body.code,{from:staff,id:randomUUID(),timestamp:Date.now()/1000})
  const signed=await req('move-session')
  assert.deepEqual(signed.body,{ready:true})
  assert.match(signed.cookie,/Max-Age=31536000; Path=\/; Secure; HttpOnly; SameSite=Strict/)
 }
 assert.equal((await req('moves?review=qr','GET')).status,200)
 assert.equal((await req('moves?quote='+id,'GET')).status,302)
 await login()
 gate=controls(config,root)
 const dayMs=86400000
 t.mock.timers.tick(300*dayMs)
 assert.match((await req('moves','GET')).cookie,/Max-Age=31536000/)
 t.mock.timers.tick(100*dayMs)
 assert.equal((await req('move-session')).status,200)
 assert.deepEqual((await req('moves','POST',{action:'list'})).body.jobs[0].checklist,['chairs · 1 of 2','chairs · 2 of 2'])
 assert.deepEqual((await req('moves?quote='+id,'GET')).body,pdf)
 assert.match((await req('moves?form='+id,'GET')).body,/Sign and save/)
 assert.equal((await req('moves','POST',{action:'getSignature',key:id})).body.fields.Customer,'Example')
 await req('logout')
 assert.equal((await req('move-session')).status,401)
 assert.equal((await req('moves?form='+id,'GET')).status,302)
 await login()
 t.mock.timers.tick(366*dayMs)
 assert.equal((await req('move-session')).status,401)
 assert.equal((await req('moves?quote='+id,'GET')).status,302)
})
