import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,mkdirSync,readFileSync,readdirSync,existsSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createHash} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {stage} from './release.mjs'
import {pathToFileURL} from 'node:url'
test('Team requires its existing private database and preserves a verified copy',async t=>{
 const root=mkdtempSync(join(tmpdir(),'team-unit-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const env={VANOOO_DATA_ROOT:root,APP_SECRET:'synthetic-test'}
 const dir=join(root,'.vanooo-'+createHash('sha256').update('control:'+env.APP_SECRET).digest('hex').slice(0,32))
 mkdirSync(dir,{mode:0o700})
 const file=join(dir,'switches.sqlite')
 assert.throws(()=>stage({}))
 assert.throws(()=>stage(env))
 assert.equal(existsSync(file),false)
 const db=new DatabaseSync(file)
 db.exec("CREATE TABLE gates(k); INSERT INTO gates VALUES ('all'); CREATE TABLE sessions(k); CREATE TABLE trips(id); CREATE TABLE quotes(id); CREATE TABLE extra(k); INSERT INTO extra VALUES ('synthetic')")
 db.close()
 assert.throws(()=>stage(env))
 const copy=join(dir,'before-main-team24.sqlite')
 const backup=new DatabaseSync(copy,{readOnly:true})
 assert.equal(backup.prepare('SELECT k FROM extra').get().k,'synthetic')
 backup.close()
 const assets=join(dir,'private')
 mkdirSync(assets)
 const config={}
 for(const name of readdirSync(new URL('src/',import.meta.url))){
  if(name.endsWith('.png'))continue
  for(const [key] of readFileSync(new URL('src/'+name,import.meta.url),'utf8').matchAll(/__PRIVATE_[A-Z0-9_]+__/g))config[key]='fixture'
 }
 config.__PRIVATE_SEED_QUOTE__='const original={};'
 writeFileSync(join(assets,'team.json'),JSON.stringify(config))
 for(const name of ['standard.pdf','Standard1.pdf','affordable.pdf','Affordable1.pdf'])writeFileSync(join(assets,name),'%PDF-1.4 synthetic')
 const before=readFileSync(file),saved=readFileSync(copy)
 const release=stage(env)
 assert.equal(stage(env),release)
 assert.deepEqual(readFileSync(file),before)
 assert.deepEqual(readFileSync(copy),saved)
 const {probe}=await import(pathToFileURL(join(release,'receiver.js')).href)
 assert.equal(typeof probe,'function')
 assert.doesNotMatch(readFileSync(join(release,'panel.html'),'utf8'),/__PRIVATE_/)
 writeFileSync(join(release,'server.js'),'changed')
 assert.throws(()=>stage(env),/mismatch/)
})
