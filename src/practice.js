import {testArchive} from './test-archive.js'
import {walkthrough} from './walkthrough.js'
import {openings} from './availability.js'
import {estimate,documents} from './engine.js'
import {analyse} from './ai.js'
import {context,compose} from './compose.js'
import {replyLanguage,localiseReply,needsLocalisation} from './reply-language.js'

import {audioFormat,transcribe} from './voice.js'
import {identify,describeLoad,mediaQuestion,visualSummary} from './visual-load.js'
import {randomUUID} from 'node:crypto'
import {complete} from './pricing.js'
// Keep original attachments separate from the bounded AI analysis inputs.
function decodeTest(raw){
 const {kind,caption,parts,speech,originals}=JSON.parse(raw)
 const voice=kind==='voice',video=kind==='video'
 if(!['voice','photos','video'].includes(kind)||typeof caption!=='string'||caption.length>1800||
  !Array.isArray(parts)||parts.length<(video?2:1)||parts.length>(voice?1:video?10:6))throw Error()
 let total=0
 const bytes=parts.map(x=>{
  if(typeof x!=='string'||x.length%4||/[^a-zA-Z0-9+/=]/.test(x))throw Error()
  const b=Buffer.from(x,'base64')
  if(b.length<100||(total+=b.length)>5000000||b.toString('base64')!==x)throw Error()
  if(voice){
   if(b.length<250||!audioFormat(b))throw Error()
  }else if(b.readUInt16BE()!==0xffd8||b[2]!==255||b.readUInt16BE(b.length-2)!==0xffd9)throw Error()
  return b
 })
 let pcm
 if(!video&&speech!==undefined)throw Error()
 if(video&&speech!=null&&speech!=='unreadable'){
  if(typeof speech!=='string'||speech.length>5120000||speech.length%4)throw Error()
  pcm=Buffer.from(speech,'base64')
  if(!pcm.length||pcm.length%2||pcm.toString('base64')!==speech)throw Error()
 }
 return {kind,originals,caption:caption.trim(),bytes,pcm,unreadable:video&&(speech===undefined||speech==='unreadable')}
}
// Only the signed-in owner's own simulation can enter the private pricing queue.
export function practice(c,authorised,queue,dir){
 const archive=testArchive(c,dir),busy=new Set(),previews=new Map()
 // Only generated PDF previews are temporary. Conversations have no expiry.
 setInterval(()=>{for(const [id,p] of previews)if(p.until<Date.now())previews.delete(id)},60000).unref()
 const preview=id=>previews.get(id)?.pair
 return async function(req,path,key,send,bot,res){
  const user=authorised(key)
  if(!user?.op)return send(403,{})
  const current=()=>{const active=authorised(key);return !!active&&active.op===user.op&&!!active.admin===!!user.admin}
  const original=path.match(/^\/control\/test\/original\/([a-f0-9-]{36})$/)
  if(original){
   if(!user.name||!['GET','HEAD'].includes(req.method))return send(403,{})
   return archive.files.read(original[1],req,res,current,send)
  }
  const cancel=path.match(/^\/control\/test\/discard\/([a-f0-9-]{36})$/)
  if(cancel){archive.files.discard(key,cancel[1]);return send(200,{})}
  const uploadPart=path.match(/^\/control\/test\/upload\/(photos|video)\/(new|[a-f0-9-]{36})\/(\d{1,9})\/(\d{1,9})$/)
  if(uploadPart){
   const [,kind,id,size,offset]=uploadPart
   const chunks=[]
   let length=0
   for await(const b of req){
    if((length+=b.length)>2000000)return send(413,{})
    chunks.push(b)
   }
   if(!current())return send(403,{})
   try{return send(200,{id:archive.files.stage(key,kind,id,+size,+offset,Buffer.concat(chunks))})}
   catch(e){return send(e.message==='space'?507:400,{})}
  }
  const file=path.match(/^\/control\/test\/pdf\/([a-f0-9-]{36})\/(standard|affordable)$/)
  if(file){
   const pair=preview(archive.load(key,user).id)
   if(!pair||pair.id!==file[1]||!current())return send(404,{})
   res.writeHead(200,{'Content-Type':'application/pdf','Cache-Control':'private, no-store'})
   return res.end(pair.files[file[2]==='standard'?0:1])
  }
  const team=path.match(/^\/control\/test\/team(?:\/([a-f0-9-]{36}))?$/)
  if(team){
   if(!user.name)return send(403,{})
   return send(200,archive.team(key,user,team[1],busy,Number(req.headers?.['x-test-count'])))
  }
  const history=()=>{
   const v=archive.load(key,user,true)
   return {id:v.id,pricing:v.awaitingItems?undefined:user.admin?queue?.status(v.job):preview(v.id)?.view,
    messages:(v.history||[]).map(({body,sent,kind,media,plan,originals})=>({body,sent,kind,media,plan,originals}))}
  }
  if(path==='/control/test/history')return send(200,{...history(),busy:busy.has(key)})
  if(busy.has(key))return send(409,{})
  if(path==='/control/test/clear'){
   const id=archive.load(key,user).id
   archive.start(key,user)
   previews.delete(id)
   return send(200,history())
  }
  const remove=path.match(/^\/control\/test\/delete\/([a-f0-9-]{36})\/([1-9]\d{0,9})$/)
  if(remove){
   if(req.headers?.['x-confirm-delete']!=='yes')return send(400,{})
   if(!archive.remove(remove[1],Number(remove[2]),user,busy))return send(409,{})
   previews.delete(remove[1])
   return send(200,{deleted:true})
  }
  const upload=path==='/control/test/media'
  if(!upload&&path!=='/control/test/send')return send(404,{})
  const max=upload?11850000:1800
  if(upload&&Number(req.headers?.['content-length'])>max)return send(413,{error:'size'})
  let media
  let body=''
  req.setEncoding('utf8')
  for await(const part of req){body+=part;if(body.length>max)return send(upload?413:400,{error:'size'})}
  body=body.trim()
  if(!body||!current())return send(400,{})
  if(upload){
   try{
    media=decodeTest(body)
    body=media.caption
    if(c.productionStorage&&media.kind!=='voice'&&media.originals===undefined)return send(400,{error:'refresh'})
    if(media.originals!==undefined){
     if(media.kind==='voice')throw Error()
     archive.files.verify(key,media.originals,media.kind,media.kind==='photos'?media.bytes.length:1)
    }
   }catch{return send(400,{error:'media'})}
  }
  if(busy.has(key))return send(409,{})
  if(!bot.reserveTest())return send(429,{})
  busy.add(key)
  try{
   const saved=archive.load(key,user)
   if(media?.kind==='voice'){
    const clip=media.bytes[0]
    let transcript
    try{transcript=(await (c.practiceSpeech||transcribe)(c.OPENAI_API_KEY,clip,audioFormat(clip))).trim()}
    catch{return send(422,{error:'voice'})}
    if(!current())return send(401,{})
    if(!transcript||transcript.length+body.length>6000)return send(422,{error:'voice'})
    body=[body,transcript].filter(Boolean).join('\n')
   }
   const ctx=context(saved,body,Math.floor(Date.now()/1000))
   ctx.history=ctx.history.map(({plan,originals,...message})=>message)
   const fresh=/\b(?:new|different|separate|another) (?:move|job|enquiry|quote|quotation)\b/i.test(body)
   let visual=fresh?undefined:saved.visual
   if(media&&media.kind!=='voice'){
    const images=media.bytes.map(b=>({type:'input_image',image_url:'data:image/jpeg;base64,'+b.toString('base64')}))
    const photo=media.kind==='photos',n=images.length
    const audio=photo?{}:await walkthrough(c,media.pcm,media.unreadable)
    if(!current())return send(401,{})
    const prior=[]
    for(const m of [...(saved.history||[])].reverse().slice(0,4)){
     if(fresh||m.media!=='voice')break
     prior.unshift(m.body)
    }
    let plan
    try{plan=audio.hold?{kind:audio.hold}:await identify(images,visual,c,{
     notes:[...prior,body].join('\n'),unclear:audio.unclear,
     narration:audio.text?[{video:1,firstFrame:1,lastFrame:n,text:audio.text}]:[]
    })}catch{return send(503,{error:'visual'})}
    if(!current())return send(401,{})
    const label=photo?(n===1?'1 photo':n+' photos'):'Video · '+n+' views · '+
     (audio.hold?'Team review needed':audio.text?'Heard “'+audio.text+'”':audio.unclear?'Audio unclear':'No sound detected')
    const ok=plan.kind==='inventory'
    const language=replyLanguage([body,audio.text].filter(Boolean).join(' '),ctx.history,'',saved.replyLanguage)
    if(ok)visual={...plan,photos:(visual?.photos||0)+(photo?n:0),clips:(visual?.clips||0)+(photo?0:1)}
    const turn={...ctx.incoming,body:[label,body].filter(Boolean).join('\n'),media:media.kind,originals:media.originals,
     kind:ok?'reply':'review',plan:ok?visualSummary(visual):undefined,
     sent:ok?mediaQuestion(visual):audio.hold?'This needs team review. No automatic reply.':'Could you send a clearer view of the items or a short list with quantities?'}
    turn.sent=await (c.practiceTranslate||localiseReply)(c,turn.sent,language)
    if(!current())return send(401,{})
    archive.append(key,user,saved,turn,{job:saved.job,record:saved.record,visual,awaitingItems:true,replyLanguage:language})
    previews.delete(saved.id)
    return send(200,history())
   }
   if(visual)ctx.visibleItems=describeLoad(visual)
   const output=await (c.practiceAI||analyse)(ctx,c,true)
   if(!current())return send(401,{})
   const result=output.silent?{text:'',record:ctx.previous}:openings(c.schedule,ctx,compose(output,ctx))
   const language=replyLanguage(body,ctx.history,output.replyLanguage,saved.replyLanguage)
   if(result.text&&(result.text!==output.reply?.trim()||needsLocalisation(result.text,language)))result.text=await (c.practiceTranslate||localiseReply)(c,result.text,language)
   if(!current())return send(401,{})
   const kind=output.silent?'silent':result.review?'review':'reply'
   const turn={...ctx.incoming,sent:result.text,media:media?.kind}
   const job=saved.job||randomUUID()
   let pair=output.packageComparison?preview(saved.id):undefined
   const ready=output.quoteReady===true&&!output.silent&&complete(result.record)
   if(ready){
    try{
     const p=estimate(result.record,output.metrics),id=randomUUID(),refs=JSON.stringify({...p,visual:visualSummary(visual),whatsappSender:null})
     pair={id,refs,files:documents(result.record,p),view:{id,session:true,move:JSON.stringify(result.record),refs}}
    }catch{pair={view:{error:true}}}
   }
   if(user.admin&&queue&&!output.packageComparison)queue.update(job,result.record,ready,pair?.files?pair:null)
   if(media?.kind==='voice'){
    const clip=media.bytes[0]
    let ref='new'
    try{
     for(let i=0;i<clip.length;i+=2000000)ref=archive.files.stage(key,'voice',ref,clip.length,i,clip.subarray(i,i+2000000))
     turn.originals=[ref]
    }catch{
     archive.files.discard(key,ref)
     return send(507,{error:'storage'})
    }
   }
   const id=archive.append(key,user,saved,{...turn,kind},{job,visual,record:result.record,replyLanguage:language})
   if(pair)previews.set(id,{pair,until:Date.now()+1800000})
   else previews.delete(id)
   return send(200,history())
  }catch(err){return send(503,{error:err.message==='knowledge-unavailable'?'guide':'model'})}
  finally{busy.delete(key)}
 }
}

