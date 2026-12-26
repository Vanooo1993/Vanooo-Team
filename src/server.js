import {readFileSync} from 'node:fs'
import {team} from './roster.js'
import {readGuide} from './knowledge.js'
import {probe} from './receiver.js'
import {model} from './check.js'
import {post,quoteConnection,inspectPermanent} from './meta.js'
let health='pending',quoteToken
async function refresh(){
 const result=await quoteConnection(process.env)
 if(result.state==='unreachable'&&quoteToken){health='unreachable';return quoteToken}
 quoteToken=result.token;health=result.state
 return quoteToken
}
const seed=()=>({standard:readFileSync(new URL('./standard.pdf',import.meta.url)),affordable:readFileSync(new URL('./affordable.pdf',import.meta.url))})
async function notify(to,id){
 const r=await post('https://graph.facebook.com/v27.0/__PRIVATE_PHONE_ID__/messages',quoteToken||process.env.WA_PILOT_TOKEN,{messaging_product:'whatsapp',recipient_type:'individual',to,type:'text',text:{body:'Vanooo · Please review both quotations for '+id+' at https://pristine-blueviolet-manatee-98.hostingersite.com/control/ and check the recipient, move details and prices. Request changes if needed. One authorised decision covers the pair.'}})
 return !!r?.messages?.[0]?.id
}
const access={scope:'checking'}
async function inspect(){
 const info=await inspectPermanent(process.env.WA_PERMANENT_TOKEN_BACKUP)
 Object.assign(access,info)
}
inspect().catch(()=>{access.scope='unknown'})
setInterval(()=>inspect().catch(()=>{}),30*60*1000).unref()
let tests={}
const app=probe({...process.env,productionStorage:true,health:()=>({token:health,permanent:access.scope}),team,seed,notify,access,editorProbe:tests,replyToken:()=>quoteToken,refreshReply:refresh,quoteToken:()=>quoteToken},()=>health)
refresh()
setInterval(refresh,5*60*1000).unref()
app.prependListener('request',(req,res)=>{
 if(req.url==='/astra-check'&&req.method==='GET'){
 res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'})
 res.end(JSON.stringify({model,reasoning:'high',tests}))
 }
})
app.listen(Number(process.env.PORT||3000))
readGuide(process.env).catch(()=>{})
