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
test('Staff retain operations and the six Team destinations',async()=>{
 const {body,status}=await get('/control/moves','staff')
 assert.equal(status,200)
 for(const name of ['booking.html','hub.html','ops.html'])assert.ok(body.includes(read(name)))
 const tabs=body.split('id="tabs"')
 assert.equal(tabs.length,2)
 const nav=tabs[1].split('</div>')[0]
 assert.equal(nav.match(/<button/g).length,6)
 assert.match(nav,/id="movesTab" aria-current="page"/)
 const icons=s=>s.match(/<svg.*?<\/svg>/g)
 assert.deepEqual(icons(nav),icons(read('panel.html').split('id="tabs"')[1].split('</div>')[0]))
 assert.deepEqual([...nav.matchAll(/data-view="(\w+)"/g)].map(m=>m[1]),['reviews','test','chats','activity','team'])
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
