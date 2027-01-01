import test from 'node:test'
import assert from 'node:assert/strict'
import {number} from './src/commands.js'
import {controls,owner,account,phone} from './src/control.js'
import {pilot} from './src/pilot.js'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {randomUUID} from 'node:crypto'
import {Readable} from 'node:stream'
import {gunzipSync} from 'node:zlib'

test('Syrian international numbers normalise consistently without changing UK or other international handling',()=>{
 for(const value of ['+963 900 000 111','00963 900 000 111','963900000111','+963 (900) 000-111'])assert.equal(number(value),'963900000111')
 for(const value of ['07123456789','+44 7123 456789','447123456789'])assert.equal(number(value),'447123456789')
 assert.equal(number('+1 202 555 0123'),'12025550123')
 for(const value of ['963','+963abc','+9639000001110000','not a number',null,5])assert.equal(number(value),'')
})

test('Owner-approved Syrian staff sign-in grants normal staff access without WhatsApp and keeps all authorization checks',async t=>{
 const root=mkdtempSync(join(tmpdir(),'staff-pair-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const syrian='963900000111',other='447000000112',unknown='963900000222'
 const config={APP_SECRET:randomUUID(),productionStorage:true,team:{[syrian]:'Synthetic Syrian',[other]:'__PRIVATE_LABEL_1__'},VANOOO_DATA_ROOT:root,practiceAI:async()=>({record:{},reply:'Which day do you need?'})}
 let sends=0
 const gate=controls(config)
 const bot=pilot(config,undefined,async()=>{sends++},root,gate)
 const req=async(path,cookie='',body='',origin='https://pristine-blueviolet-manatee-98.hostingersite.com')=>{
  const input=Readable.from([typeof body==='string'?body:JSON.stringify(body)])
  input.method='POST';input.headers={origin,'x-vanooo':'control',cookie}
  let responseCookie='',status,result
  const res={setHeader:(n,v)=>{if(n==='Set-Cookie')responseCookie=v},writeHead:s=>{status=s},end:v=>{result=JSON.parse(v)}}
  await gate.handle(input,res,'/control/'+path,bot)
  return {cookie:responseCookie.split(';')[0],setCookie:responseCookie,status,result}
 }
 const cmd=(body,from=owner,extra={},shared=false)=>gate.command(body,{id:randomUUID(),timestamp:Date.now()/1000,from,...extra},shared)
 const emit=(text,from=owner,extra={})=>bot.receive({object:'whatsapp_business_account',entry:[{id:account,changes:[{field:'messages',value:{metadata:{phone_number_id:phone},messages:[{id:randomUUID(),from,timestamp:Date.now()/1000,type:'text',text:{body:text},...extra}]}}]}]})
 const link=async(n,explicitOwner=n===owner)=>{
  const pair=await req('pair')
  cmd('AI LINK '+(explicitOwner?'OWNER ':'')+pair.result.code,n)
  return pair.cookie
 }
 const admin=await link(owner),staff=await link(other) // Same display name is not the owner identity.
 // Browser startup files must be identical with and without a signed-in cookie.
 for(const path of ['/control/','/control/sw.js']){
  const load=async(headers={})=>{
   const result={headers:{}}
   await gate.handle({method:'GET',headers},{
    setHeader(k,v){result.headers[k]=v},
    writeHead(status,values){result.status=status;Object.assign(result.headers,values)},
    end(body){result.body=body}
   },path,bot)
   return result
  }
  const plain=await load(),compressed=await load({cookie:staff,'accept-encoding':'gzip, deflate, br'})
  assert.equal(plain.status,200)
  assert.equal(compressed.headers['Content-Encoding'],'gzip')
  assert.ok(gunzipSync(compressed.body).equals(Buffer.from(plain.body)))
  assert.ok(!plain.body.includes(staff))
  if(path.endsWith('sw.js')){
   assert.ok(plain.headers.ETag)
   assert.equal((await load({'if-none-match':plain.headers.ETag})).status,304)
  }
 }
 // A previously signed-in owner using the standard WhatsApp link is recognised
 // by their authenticated number, without granting the separate restart right.
 const ordinaryOwner=await link(owner,false)
 const ownerStatus=await req('status',ordinaryOwner)
 assert.equal(ownerStatus.status,200)
 assert.equal(ownerStatus.result.canApproveStaff,true)
 assert.equal(ownerStatus.result.canRestart,false)
 assert.equal((await req('status',admin)).result.canApproveStaff,true)
 assert.equal((await req('status',staff)).result.canApproveStaff,false)
 const originalList=gate.inbox.calls.list
 gate.inbox.calls.list=()=>[{summary:'Example move',stage:'Check details',note:'private',driveId:'private',draft:'private'}]
 const employee=(await req('status',staff)).result
 assert.equal(employee.named,true)
 assert.equal(employee.pricing,undefined)
 assert.deepEqual(employee.calls,{readOnly:true,rows:[{summary:'Example move',stage:'Check details'}]})
 assert.equal((await req('status',admin)).result.calls.rows[0].note,'private')
 gate.inbox.calls.list=originalList
 for(const action of ['calls/setup','calls/import','calls/send/'+randomUUID(),'pricing/observe']){
  assert.equal((await req(action,staff,{})).status,403)
 }
 const standard=await req('pair')
 cmd('AI LINK '+standard.result.code)
 const ordinary=standard.cookie
 const device=await req('staff-device','','+٩٦٣ ٩٠٠ ٠٠٠ ١١١')
 assert.match(device.result.code,/^[0-9]{8}$/)
 assert.equal(device.result.staffPair,true)
 assert.equal((await req('status',device.cookie)).status,401)
 const ownerState=(await req('status',ordinary)).result
 assert.equal(ownerState.canRestart,false)
 assert.deepEqual(ownerState.staffRequests,[{phone:syrian,name:'Synthetic Syrian'}])
 assert.equal((await req('status',staff)).result.staffRequests,undefined)
 const decision={phone:syrian,code:device.result.code,verified:true}
 assert.equal((await req('staff-approve',staff,decision)).status,403)
 assert.equal((await req('staff-approve',ordinary,{...decision,verified:false})).status,400)
 assert.equal((await req('staff-approve',ordinary,{...decision,phone:other})).status,409)
 assert.equal((await req('staff-approve',ordinary,{...decision,code:'00000000'})).status,409)
 assert.equal((await req('staff-approve',ordinary,decision)).status,200)
 assert.equal((await req('staff-approve',ordinary,decision)).status,409)
 assert.deepEqual((await req('status',ordinary)).result.staffRequests,[])
 assert.equal((await req('status',device.cookie)).result.actor,'Synthetic Syrian')
 assert.equal((await req('move-session',device.cookie)).status,200)
 const badDevice=await req('staff-device','',unknown)
 assert.equal(badDevice.status,200)
 assert.deepEqual((await req('status',ordinary)).result.staffRequests,[])
 assert.equal((await req('staff-approve',ordinary,{...decision,phone:unknown,code:badDevice.result.code})).status,409)
 const pending=await req('staffpair','','+963 900 000 111')
 assert.equal(pending.status,200)
 assert.equal(pending.result.staffPair,true)
 assert.match(pending.setCookie,/Secure; HttpOnly; SameSite=Strict/)
 assert.equal((await req('status',pending.cookie)).status,401)
 assert.equal((await req('moves',pending.cookie,{action:'list'})).status,403)
 const approve={phone:'00963 900 000 111',code:pending.result.code,verified:true}
 assert.equal((await req('staff-approve','',approve)).status,401)
 assert.equal((await req('staff-approve',staff,approve)).status,403)
 assert.equal((await req('staff-approve',admin,approve,'https://example.invalid')).status,403)
 assert.equal((await req('staff-approve',admin,{...approve,verified:false})).status,400)
 assert.equal((await req('staff-approve',admin,{...approve,phone:other})).status,409)
 assert.equal((await req('staff-approve',admin,{...approve,code:'0000000000000000'})).status,409)
 assert.match(cmd('AI LINK OWNER '+pending.result.code),/expired or invalid/)
 assert.equal((await req('status',pending.cookie)).status,401)
 assert.equal((await req('staff-approve',ordinaryOwner,approve)).status,200)
 const active=await req('status',pending.cookie)
 assert.equal(active.status,200)
 assert.equal(active.result.actor,'Synthetic Syrian')
 assert.equal(active.result.named,true)
 assert.equal(active.result.canRestart,false)
 assert.equal(active.result.canApproveStaff,false)
 assert.equal(active.result.testOnly,undefined)
 assert.match(active.setCookie,/Max-Age=31536000/)
 assert.equal((await req('move-session',pending.cookie)).status,200)
 assert.equal((await req('moves',pending.cookie,{action:'list'})).status,200)
 assert.equal((await req('customer',pending.cookie,{action:'mode',on:true,confirm:true,version:0})).status,403)
 assert.equal((await req('staff-approve',pending.cookie,approve)).status,403)
 assert.equal((await req('staff-approve',admin,approve)).status,409)
 assert.equal((await req('logout',ordinaryOwner)).status,200)
 assert.equal((await req('staff-approve',ordinaryOwner,approve)).status,401)
 const ai=await req('test/send',pending.cookie,'Can I move a chair?')
 assert.equal(ai.result.messages[0].sent,'Which day do you need?')
 assert.equal(sends,0)
 for(const path of ['staff-device','staffpair']){
  const viaWhatsApp=await req(path,'',syrian)
  const linkStaff='AI LINK STAFF +963 900 000 111 '+viaWhatsApp.result.code
  assert.match(cmd(linkStaff,other),/Only the owner/)
  assert.match(cmd(linkStaff,owner,{},true),/Only the owner/)
  assert.match(cmd(linkStaff,owner,{context:{forwarded:true}}),/fresh command/)
  assert.match(cmd(linkStaff,owner,{timestamp:Date.now()/1000-150}),/not approved/)
  assert.match(cmd('AI LINK STAFF +'+unknown+' '+viaWhatsApp.result.code),/not approved/)
  assert.equal((await req('status',viaWhatsApp.cookie)).status,401)
  emit(linkStaff,owner,{group_id:'synthetic group'})
  assert.equal((await req('status',viaWhatsApp.cookie)).status,401)
  emit(linkStaff)
  const approved=await req('status',viaWhatsApp.cookie)
  assert.equal(approved.status,200)
  assert.equal(approved.result.actor,'Synthetic Syrian')
  assert.equal(approved.result.canApproveStaff,false)
  assert.equal((await req('move-session',viaWhatsApp.cookie)).status,200)
  assert.match(cmd(linkStaff),/not approved/)
  assert.equal((await req('staff-approve',ordinary,{...approve,code:viaWhatsApp.result.code})).status,409)
 }
 const invalid=await req('staffpair','','963900000222')
 assert.equal(invalid.status,200) // No public roster disclosure.
 assert.equal((await req('staff-approve',admin,{...approve,phone:unknown,code:invalid.result.code})).status,409)
 const wrongOwner=await req('staffpair','',owner)
 // The sanitized owner constant isn't a phone number; in production owner is explicitly rejected too.
 assert.equal(wrongOwner.status,400)
 const legacy=await req('testpair')
 assert.equal((await req('staff-approve',admin,{...approve,code:legacy.result.code})).status,409)
 const timed=await req('staff-device','',syrian)
 const expire=await req('staffpair','',syrian)
 t.mock.timers.enable({apis:['Date'],now:Date.now()+301000})
 assert.equal((await req('staff-approve',admin,{...approve,code:expire.result.code})).status,409)
 assert.equal((await req('status',expire.cookie)).status,401)
 assert.deepEqual((await req('status',ordinary)).result.staffRequests,[])
 assert.equal((await req('staff-approve',ordinary,{...decision,code:timed.result.code})).status,409)
 assert.match(cmd('AI LINK STAFF +'+syrian+' '+timed.result.code),/not approved/)
 const removed=await req('staff-device','',syrian)
 const afterExpiry=await req('staffpair','',syrian)
 assert.equal(afterExpiry.status,200)
 assert.match(cmd('AI STAFF REMOVE +'+syrian),/removed/)
 assert.equal((await req('staff-approve',ordinary,{...decision,code:removed.result.code})).status,409)
 assert.match(cmd('AI LINK STAFF +'+syrian+' '+removed.result.code),/not approved/)
 assert.equal((await req('status',device.cookie)).status,401)
 assert.equal((await req('staff-approve',admin,{...approve,code:afterExpiry.result.code})).status,409)
 assert.equal((await req('status',pending.cookie)).status,401)
 assert.equal(sends,0)
})

test('Owner form selects a pending request and submits eight digits only after verification',async()=>{
 const {readFileSync}=await import('node:fs')
 const {runInNewContext}=await import('node:vm')
 const html=readFileSync('src/panel.html','utf8')
 const code=html.slice(html.indexOf("$('staffNotice').onclick"),html.indexOf('const views={'))
 const fields={},$=id=>fields[id]??={value:'',textContent:'',focus(){},replaceChildren(){this.buttons=[]},append(b){this.buttons.push(b)}}
 const phone='963900000111'
 const data={canApproveStaff:true,staffRequests:[{name:'Synthetic',phone}]}
 let sent
 const ui={$,data,document:{createElement:()=>({})},location:{hash:'#reviews'},confirm:()=>true,AbortSignal,fetch:async(path,options)=>{sent=JSON.parse(options.body);return {ok:true}}}
 runInNewContext(code+'\nrenderStaff()',ui)
 assert.equal($('staffNotice').hidden,false)
 assert.equal($('staffApprovalForm').hidden,false)
 assert.equal($('staffApprovalUnavailable').hidden,true)
 $('waitingStaff').buttons[0].onclick()
 assert.equal($('approvePhone').value,'+'+phone)
 $('approveCode').value='١٢٣٤ ٥٦٧٨'
 await $('approveStaff').onclick()
 assert.equal(sent,undefined)
 $('approveVerified').checked=true
 await $('approveStaff').onclick()
 assert.deepEqual(sent,{phone:'+'+phone,code:'12345678',verified:true})
 assert.equal($('approveCode').value,'')
 data.canApproveStaff=false
 runInNewContext('renderStaff()',ui)
 assert.equal($('staffNotice').hidden,true)
 assert.equal($('staffApproval').hidden,false)
 assert.equal($('staffApprovalForm').hidden,true)
 assert.equal($('staffApprovalUnavailable').hidden,false)
 assert.deepEqual($('waitingStaff').buttons,[])
})
