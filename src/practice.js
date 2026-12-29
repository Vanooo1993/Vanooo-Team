import {openings} from './availability.js'
import {estimate,documents} from './engine.js'
import {analyse} from './ai.js'
import {context,compose} from './compose.js'

import {randomUUID} from 'node:crypto'
import {complete} from './pricing.js'
// Only the signed-in owner's own simulation can enter the private pricing queue.
export function practice(c,authorised,queue){
 const chats=new Map(),busy=new Set()
 const ttl=1800000
 const expire=()=>{for(const [id,v] of chats)if(v.until<=Date.now())chats.delete(id)}
 setInterval(expire,60000).unref()
 return async function(req,path,key,send,bot,res){
  expire()
  const user=authorised(key)
  if(!user)return send(403,{})
  const current=()=>authorised(key)?.op===user.op
  const file=path.match(/^\/control\/test\/pdf\/([a-f0-9-]{36})\/(standard|affordable)$/)
  if(file){
   const pair=chats.get(key)?.pair
   if(!pair||pair.id!==file[1]||!current())return send(404,{})
   res.writeHead(200,{'Content-Type':'application/pdf','Cache-Control':'private, no-store'})
   return res.end(pair.files[file[2]==='standard'?0:1])
  }
  const history=()=>({pricing:user.admin?queue?.status(chats.get(key)?.job):chats.get(key)?.pair?.view,messages:(chats.get(key)?.history||[]).map(({body,sent,kind})=>({body,sent,kind}))})
  if(path==='/control/test/history')return send(200,{...history(),busy:busy.has(key)})
  if(busy.has(key))return send(409,{})
  if(path==='/control/test/clear'){chats.delete(key);return send(200,history())}
  if(path!=='/control/test/send')return send(404,{})
  let body=''
  req.setEncoding('utf8')
  for await(const part of req){body+=part;if(body.length>1800)return send(400,{})}
  body=body.trim()
  if(!body||!current())return send(400,{})
  if(busy.has(key))return send(409,{})
  if(!bot.reserveTest())return send(429,{})
  busy.add(key)
  try{
   const ctx=context(chats.get(key)||{},body,Math.floor(Date.now()/1000))
   const output=await (c.practiceAI||analyse)(ctx,c,true)
   if(!current())return send(401,{})
   const result=output.silent?{text:'',record:ctx.previous}:openings(c.schedule,ctx,compose(output,ctx))
   const kind=output.silent?'silent':result.review?'review':'reply'
   const turn={...ctx.incoming,sent:result.text}
   const previous=chats.get(key)?.history||[]
   const job=chats.get(key)?.job||randomUUID()
   let pair=output.packageComparison?chats.get(key)?.pair:undefined
   const ready=output.quoteReady===true&&!output.silent&&complete(result.record)
   if(ready){
    try{
     const p=estimate(result.record,output.metrics),id=randomUUID(),refs=JSON.stringify({...p,whatsappSender:null})
     pair={id,refs,files:documents(result.record,p),view:{id,session:true,move:JSON.stringify(result.record),refs}}
    }catch{pair={view:{error:true}}}
   }
   if(user.admin&&queue&&!output.packageComparison)queue.update(job,result.record,ready,pair?.files?pair:null)
   chats.set(key,{job,pair,record:result.record,history:[...previous,{...turn,kind}].slice(-18),until:Date.now()+ttl})
   return send(200,history())
  }catch(err){return send(503,{error:err.message==='knowledge-unavailable'?'guide':'model'})}
  finally{busy.delete(key)}
 }
}
