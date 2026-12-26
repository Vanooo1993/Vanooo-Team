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
