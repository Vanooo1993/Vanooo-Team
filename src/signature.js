import {createHash} from 'node:crypto'
import {full,movesURL} from './driver.js'

export const formURL=(j,id)=>movesURL+'#sign-'+(j.requestId||id)
const consent='I confirm that the move details shown here are correct and agree to sign this job confirmation electronically.'
// The signed original stays intact. Only show non-financial job details.
function displayFields(fields){
 const allowed=['Customer','Move date','Collection','Delivery','Service','Movers','Vehicle','Inventory','Additional services']
 return Object.fromEntries(Object.entries(fields).filter(([k])=>allowed.includes(k)).map(([k,v])=>[k,
  typeof v==='string'?v.replace(/(?:[£€$]|\bGBP)\s*[\d,.]+|\b[\d,.]+\s*(?:GBP|pounds?)\b/gi,'').trim():v]))
}
function form(j){
 const fields={Customer:j.name,'Move date':j.day,Collection:full(j.from),Delivery:full(j.to),Service:j.tier,Movers:j.crew,Vehicle:j.van,Inventory:j.inventory,'Additional services':j.extras}
 return {fields:displayFields(fields),consent}
}
export function signature(db,x,u,send){
 if(!u?.name||typeof x.key!=='string'||!/^([a-f0-9-]{36}|[a-f0-9]{48})$/.test(x.key))return send(403,{})
 const fail=message=>send(409,{message})
 const save=x.action==='saveSignature'
 let result
 try{
  if(save)db.exec('BEGIN IMMEDIATE')
  const rows=db.prepare("SELECT id,details,json_extract(notices,'$.signedForm') saved FROM trips WHERE id=? OR json_extract(details,'$.requestId')=?").all(x.key,x.key)
  if(rows.length!==1)throw Error()
  const {id,details,saved}=rows[0],j=JSON.parse(details)
  const work=db.prepare('SELECT data,rev FROM work WHERE id=?').get(id)
  const w=work&&JSON.parse(work.data)
  if(saved){
   if(save)throw Error()
   result=JSON.parse(saved)
   result.fields=displayFields(result.fields)
  }else{
   if(w?.done||w?.signed)throw Error()
   const snapshot=form(j)
   const proof=createHash('sha256').update(JSON.stringify([id,snapshot])).digest('hex')
   result={...snapshot,proof}
   if(save){
    const ink=x.ink
    if(!x.proof||x.proof!==proof||x.agree!==true||!Array.isArray(ink)||ink.length>64||
     !ink.every(line=>Array.isArray(line)&&line.length>=4&&line.length%2===0&&line.every((v,i)=>Number.isSafeInteger(v)&&v>=0&&v<=(i%2?240:640)))||
     !ink.some(line=>line.some((v,i)=>Math.abs(v-line[i%2])>=12)))throw Error()
    const at=Date.now()
    const record={...snapshot,at,by:u.name,ink}
    if(!db.prepare("UPDATE trips SET notices=json_set(notices,'$.signedForm',json(?)) WHERE id=? AND json_extract(notices,'$.signedForm') IS NULL").run(JSON.stringify(record),id).changes)throw Error()
    if(work&&!db.prepare("UPDATE work SET rev=rev+1,data=json_set(data,'$.signed',json('true'),'$.form',?,'$.signedAt',?,'$.by',?) WHERE id=? AND rev=?").run(formURL(j,id),at,u.name,id,work.rev).changes)throw Error()
    db.exec('COMMIT')
    result=record
   }
  }
 }catch{
  if(save&&db.isTransaction)db.exec('ROLLBACK')
  return fail('Check the move, existing signature and current details. Reopen the form before signing.')
 }
 return send(200,result)
}
