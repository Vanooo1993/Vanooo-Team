import {createCipheriv,createDecipheriv,randomBytes,hkdfSync} from 'node:crypto'
import {readFileSync,writeFileSync,renameSync,unlinkSync} from 'node:fs'
import {join} from 'node:path'
export function memory(dir,c,scope='',lifetime=7*86400000){
 const file=join(dir,scope?'.vanooo-test-'+scope:'.vanooo-owner-v2')
 const key=hkdfSync('sha256',c.APP_SECRET,'Vanooo pilot v2','private test memory'+scope,32)
 function clear(){try{unlinkSync(file)}catch(e){if(e.code!=='ENOENT')throw e}}
 function load(){
 let b
 try{b=readFileSync(file)}catch(e){if(e.code==='ENOENT')return {};throw e}
 const d=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));d.setAuthTag(b.subarray(12,28))
 const state=JSON.parse(Buffer.concat([d.update(b.subarray(28)),d.final()]))
 if(Date.now()-state.t>lifetime){clear();return {}}
 return state
 }
 function save(s){
 const nonce=randomBytes(12),enc=createCipheriv('aes-256-gcm',key,nonce)
 const payload=Buffer.concat([enc.update(JSON.stringify({...s,t:Date.now()})),enc.final()])
 const next=file+'.'+randomBytes(12).toString('hex')
 writeFileSync(next,Buffer.concat([nonce,enc.getAuthTag(),payload]),{mode:0o600,flag:'wx'})
 renameSync(next,file)
 }
 return {load,save,clear}
}
