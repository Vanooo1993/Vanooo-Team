import {createCipheriv,createDecipheriv,createHmac,createHash,randomBytes} from 'node:crypto'
const host='https://docuseal.vanooo.co.uk'
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const fields=['name','day','from','to','inventory','tier','crew','invoice','total','deposit','paid','balance','phone','arrival','method']
export function seal(db,c){
 db.exec('CREATE TABLE IF NOT EXISTS sealConfig23(id INTEGER PRIMARY KEY,data TEXT); CREATE TABLE IF NOT EXISTS sealLog23(id TEXT PRIMARY KEY,actor TEXT,at INTEGER,state TEXT)')
 const key=createHmac('sha256',c.APP_SECRET||'').update('seal-config-23').digest()
 function store(data){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv)
 const bytes=Buffer.concat([cipher.update(JSON.stringify(data)),cipher.final()])
 db.prepare('INSERT OR REPLACE INTO sealConfig23 VALUES(1,?)').run(Buffer.concat([iv,cipher.getAuthTag(),bytes]).toString('base64'))
 }
 function load(){
 const row=db.prepare('SELECT data FROM sealConfig23').get()
 if(!row)return
 const b=Buffer.from(row.data,'base64'),dec=createDecipheriv('aes-256-gcm',key,b.subarray(0,12))
 dec.setAuthTag(b.subarray(12,28))
 return JSON.parse(Buffer.concat([dec.update(b.subarray(28)),dec.final()]))
 }
 async function request(token,path,data){
 const res=await (c.sealFetch||fetch)(host+'/api/'+path,{redirect:'error',signal:AbortSignal.timeout(8500),method:data?'POST':'GET',headers:{'X-Auth-Token':token,'Content-Type':'application/json'},body:data?JSON.stringify(data):undefined})
 if(!res.ok)throw Error()
 return res.json()
 }
 return async(x,u,send,current)=>{
 const ok=data=>send(200,data),fail=message=>send(409,{message})
 if(!c.APP_SECRET||!u?.name)return send(403,{})
 let submitted=false
 try{
 if(x.action==='sealSetup'||x.action==='sealFields'){
 if(!u.admin)return send(403,{})
 const {token,id,map}=x
 if(typeof token!=='string'||token.length<8||!Number.isSafeInteger(id)||id<1)return fail('Check the API key and template ID.')
 const tpl=await request(token,'templates/'+id)
 if(tpl.submitters?.length!==1||tpl.id!==id)return fail('Choose a template with one customer signing role.')
 const names=tpl.fields.filter(f=>['text','phone','number'].includes(f.type)&&f.name).map(f=>f.name)
 if(!current()?.admin)return send(403,{})
 if(x.action==='sealFields')return ok({name:tpl.name,names,fields})
 if(!map||!Object.keys(map).length||!Object.entries(map).every(([k,v])=>names.includes(k)&&fields.includes(v)))return fail('Check the field mapping.')
 store({token,id,map,name:tpl.name,role:tpl.submitters[0].name,version:tpl.updated_at})
 return ok({ok:true})
 }
 const cfg=load()
 if(x.action==='sealHealth')return ok({name:cfg?.name})
 if(!cfg)return fail('Owner setup required in Google Calendar & DocuSeal.')
 const id=String(x.id),trip=db.prepare('SELECT details FROM trips JOIN bookings22 USING(id) WHERE id=?').get(id)
 if(!trip)return fail('Select a verified booking.')
 const j=JSON.parse(trip.details)
 if(j.sign||db.prepare('SELECT id FROM sealLog23 WHERE id=?').get(id))return fail('Check the existing link or submission before retrying.')
 const data={...j,phone:'+'+j.phone,balance:(j.total-j.paid)/100,total:j.total/100,paid:j.paid/100,deposit:j.deposit/100}
 const values=Object.fromEntries(Object.entries(cfg.map).map(([k,v])=>[k,String(data[v])]))
 const body={template_id:cfg.id,send_email:false,send_sms:false,submitters:[{name:j.name,phone:data.phone,role:cfg.role,external_id:id,values,send_email:false,send_sms:false}]}
 const hash=digest([body,trip.details,cfg.version])
 if(x.action==='sealPreview')return ok({values,hash,name:cfg.name})
 if(x.action!=='sealApprove'||x.approve!==true||x.hash!==hash)return fail('Review the new preview first.')
 const tpl=await request(cfg.token,'templates/'+cfg.id)
 if(tpl.updated_at!==cfg.version||tpl.id!==cfg.id||!current()||load()?.token!==cfg.token||db.prepare('SELECT details FROM trips WHERE id=?').get(id)?.details!==trip.details)return fail('Template or booking changed. Review again.')
 db.prepare('INSERT INTO sealLog23 VALUES(?,?,?,?)').run(id,u.name,Date.now(),'Check DocuSeal')
 submitted=true
 const result=await request(cfg.token,'submissions',body)
 if(result.length!==1||!/^https:\/\/docuseal\.vanooo\.co\.uk\/s\/[A-Za-z0-9_-]+$/.test(result[0].embed_src))throw Error()
 const link=result[0].embed_src
 db.exec('BEGIN IMMEDIATE')
 try{
 db.prepare("UPDATE trips SET details=json_set(details,'$.sign',?) WHERE id=?").run(link,id)
 db.prepare("UPDATE work SET data=json_set(data,'$.sign',?,'$.form',?),rev=rev+1 WHERE id=?").run(link,link,id)
 db.prepare("UPDATE sealLog23 SET state='Created' WHERE id=?").run(id)
 db.exec('COMMIT')
 }catch(e){db.exec('ROLLBACK');throw e}
 return ok({ok:true})
 }catch{return fail(submitted?'Check DocuSeal before any retry. Creation could not be verified.':'Check the DocuSeal connection, permissions and template ID.')}
 }
}
