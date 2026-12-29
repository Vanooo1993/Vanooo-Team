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
