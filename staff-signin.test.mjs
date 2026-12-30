import test from 'node:test'
import assert from 'node:assert/strict'
import {number} from './src/commands.js'
import {controls,owner} from './src/control.js'
import {pilot} from './src/pilot.js'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {randomUUID} from 'node:crypto'
import {Readable} from 'node:stream'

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
 const cmd=(body,from=owner)=>gate.command(body,{id:randomUUID(),timestamp:Date.now()/1000,from})
 const link=async(n,explicitOwner=n===owner)=>{
  const pair=await req('pair')
  cmd('AI LINK '+(explicitOwner?'OWNER ':'')+pair.result.code,n)
  return pair.cookie
 }
 const admin=await link(owner),staff=await link(other) // Same display name is not the owner identity.
 // A previously signed-in owner using the standard WhatsApp link is recognised
 // by their authenticated number, without granting the separate restart right.
 const ordinaryOwner=await link(owner,false)
 const ownerStatus=await req('status',ordinaryOwner)
 assert.equal(ownerStatus.status,200)
 assert.equal(ownerStatus.result.canApproveStaff,true)
 assert.equal(ownerStatus.result.canRestart,false)
 assert.equal((await req('status',admin)).result.canApproveStaff,true)
 assert.equal((await req('status',staff)).result.canApproveStaff,false)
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
 const invalid=await req('staffpair','','963900000222')
 assert.equal(invalid.status,200) // No public roster disclosure.
 assert.equal((await req('staff-approve',admin,{...approve,phone:unknown,code:invalid.result.code})).status,409)
 const wrongOwner=await req('staffpair','',owner)
 // The sanitized owner constant isn't a phone number; in production owner is explicitly rejected too.
 assert.equal(wrongOwner.status,400)
 const legacy=await req('testpair')
 assert.equal((await req('staff-approve',admin,{...approve,code:legacy.result.code})).status,409)
 const expire=await req('staffpair','',syrian)
 t.mock.timers.enable({apis:['Date'],now:Date.now()+301000})
 assert.equal((await req('staff-approve',admin,{...approve,code:expire.result.code})).status,409)
 assert.equal((await req('status',expire.cookie)).status,401)
 const afterExpiry=await req('staffpair','',syrian)
 assert.equal(afterExpiry.status,200)
 assert.match(cmd('AI STAFF REMOVE +'+syrian),/removed/)
 assert.equal((await req('staff-approve',admin,{...approve,code:afterExpiry.result.code})).status,409)
 assert.equal((await req('status',pending.cookie)).status,401)
 assert.equal(sends,0)
})
