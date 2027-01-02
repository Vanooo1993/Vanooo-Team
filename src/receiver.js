import {controls} from './control.js'
import {knowledgeStatus} from './knowledge.js'
import {pilot} from './pilot.js'
import {metaEvents,receiveEnquiry} from './enquiry-inputs.js'
import {createServer} from 'node:http'
import {createHmac,timingSafeEqual} from 'node:crypto'
const equal=(x,y)=>x.length===y.length&&timingSafeEqual(x,y)
export function probe(c,health=()=> 'unchecked',gate=controls(c)){
 const bot=pilot(c,undefined,undefined,undefined,gate)
 let sample=false,live=false
 return createServer(async(req,res)=>{
 if(res.writableEnded)return
 const end=(n,s='')=>{res.writeHead(n,{'Content-Type':'text/plain','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex'});res.end(s)}
 try{
 const {pathname,searchParams:q}=new URL(req.url,'http://localhost')
 if(req.method==='GET'&&pathname==='/health/release'){
  if(!/^[a-f0-9]{64}$/.test(c.TEAM_SOURCE_ID||'')||!gate.ready?.())return end(503)
  return end(200,c.TEAM_SOURCE_ID)
 }
 if(pathname==='/control'||pathname.startsWith('/control/'))return await gate.handle(req,res,pathname,bot)
 if(pathname.startsWith('/enquiries/')){
  try{return end(await receiveEnquiry(req,pathname,c,gate.inbox?.enquiries,Date.now(),gate.inbox?.chatSetup?.config))}
  catch{return end(503)}
 }
 if(req.method==='GET'&&['/','/health'].includes(pathname))return end(200,'Vanooo Team.')
 if(req.method==='GET'&&pathname==='/test-result')return end(200,JSON.stringify({commandVersion:11,teamTest:gate.testStatus?.(),access:c.access,replyFailover:!!c.refreshReply,editor:c.editorProbe,control:gate.status().all.paused?'stopped':gate.status().chat.paused?'held':'eligible',configured:!!c.APP_SECRET,sample,live,privateTest:bot.ready,token:health(),...knowledgeStatus(),...bot.details(),diagnostic:bot.status().replace(/^read$/, 'delivered')}))
 if(pathname!=='/webhook')return end(404)
 if(req.method==='GET'){
 const a=Buffer.from(c.VERIFY_TOKEN||''),b=Buffer.from(q.get('hub.verify_token')||'')
 return a.length>=24&&equal(a,b)&&q.get('hub.mode')==='subscribe'?end(200,q.get('hub.challenge')||''):end(403)
 }
 if(req.method!=='POST')return end(405)
 if(!c.APP_SECRET)return end(503)
 let size=0,chunks=[]
 for await(const chunk of req){if((size+=chunk.length)>1048576)return end(413);chunks.push(chunk)}
 const raw=Buffer.concat(chunks)
 const expected=Buffer.from('sha256='+createHmac('sha256',c.APP_SECRET).update(raw).digest('hex'))
 if(!equal(expected,Buffer.from(req.headers['x-hub-signature-256']||'')))return end(403)
 const event=JSON.parse(raw)
 // Persist verified customer events before applying any reply switches or AI
 // triage. Return a retryable response if private storage cannot accept them.
 if(gate.inbox?.enquiries){
  try{
   const options=event.object==='page'||event.object==='instagram'?gate.inbox.chatSetup?.config()||c:c
   gate.inbox.enquiries.capture(metaEvents(event,options))
  }catch{return end(503)}
 }else if(c.productionStorage)return end(503)
 if(event.object==='page'||event.object==='instagram')return end(200,'OK')
 bot.receive(event)
 for(const {field,value:v} of event.entry?.flatMap(x=>x.changes||[])??[event]){
 if(field!=='messages')continue
 for(const m of v?.messages||[]){
 const id=v.metadata?.phone_number_id
 if(id==='123456123'&&m.id==='ABGGFlA5Fpa')sample=true
 if(event.object==='whatsapp_business_account'&&id==='__PRIVATE_PHONE_ID__'&&
 m.type==='text'&&m.text?.body?.trim().toUpperCase()==='VANOOO TEST 7592'&&
 Math.abs(Date.now()/1000-Number(m.timestamp))<900)live=true
 }}
 return end(200,'OK')
 }catch{return end(400)}
 })
}
