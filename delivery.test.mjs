import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {randomUUID} from 'node:crypto'
import {probe} from './src/receiver.js'
import {version} from './version.mjs'
import {verify} from './verify-live.mjs'

test('Release checks use only anonymous reads and reject an old deployment',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'team-delivery-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const id=version()
 assert.match(id,/^[a-f0-9]{64}$/)
 const app=probe({VANOOO_DATA_ROOT:dir,productionStorage:true,APP_SECRET:randomUUID(),TEAM_SOURCE_ID:id,team:{}})
 const request=async(url,options)=>{
  assert.equal(options.credentials,'omit')
  assert.equal(options.redirect,'manual')
  assert.equal(new URL(url).hostname,'pristine-blueviolet-manatee-98.hostingersite.com')
  return new Promise((resolve,reject)=>{
   let status,headers
   const res={writeHead(n,h){status=n;headers=h},end(body){resolve(new Response(body,{status,headers}))}}
   app.emit('request',{url:new URL(url).pathname,method:'GET',headers:{}},res)
  })
 }
 await verify(request,id)
 await assert.rejects(verify(request,'old'),/Expected release/)
 await assert.rejects(verify((url,opts)=>url.endsWith('/control/moves')?new Response('unexpected'):request(url,opts),id),/sign-in/)
})
test('An unhealthy app discloses no configuration or internal status',async()=>{
 const app=probe({TEAM_SOURCE_ID:version()},()=>'',{ready:()=>false})
 const response=await new Promise(resolve=>{
  let code
  app.emit('request',{url:'/health/release',method:'GET',headers:{}},{writeHead(n){code=n},end(body){resolve([code,body])}})
 })
 assert.deepEqual(response,[503,''])
})

test('Live verification rejects a public tracker that exposes staff navigation',async()=>{
 const id=version()
 const pages=new Map([
  ['/health/release',()=>new Response(id)],
  ['/control/moves',()=>new Response(null,{status:302,headers:{location:'/control/'}})],
  ['/control/',()=>new Response('<title>Vanooo Team</title>')],
  ['/control/track',()=>new Response('<main id="guest"><div id="tabs"></div></main>')]
 ])
 await assert.rejects(verify(url=>pages.get(new URL(url).pathname)(),id),/Guest tracking isolation/)
})
