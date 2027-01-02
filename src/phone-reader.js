// Optional read-only bridge for a dedicated Android business handset running
// Node 24 in Termux. No device commands run when this module is imported.
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createHash,createHmac} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {number} from './commands.js'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {readFileSync,writeFileSync,renameSync,lstatSync} from 'node:fs'
import {createInterface} from 'node:readline/promises'

const endpoint='https://pristine-blueviolet-manatee-98.hostingersite.com'
const run=promisify(execFile)
const week=7*86400000
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
function time(value){
 if(Number.isSafeInteger(value))return value<1e11?value*1000:value
 if(typeof value!=='string')return NaN
 if(/^\d{10}$/.test(value))return Number(value)*1000
 if(/^\d{13}$/.test(value))return Number(value)
 // Device logs without an offset use the handset's own local time zone.
 return Date.parse(value.replace(/^(\d{4}-\d\d-\d\d) /,'$1T'))
}
const types={incoming:'Incoming',outgoing:'Outgoing',missed:'Missed',rejected:'Declined',voicemail:'Voicemail',blocked:'Blocked'}
const smsTypes={1:'inbox',2:'sent',received:'inbox'}
const callTypes={1:'incoming',2:'outgoing',3:'missed',4:'voicemail',5:'rejected',6:'blocked'}
const eventTime=(r,sms)=>time(sms?r.received??r.date:r.date)
export function phoneEvents(channel,rows,now){
 const sms=channel==='sms',events=[],seen=new Map()
 for(const r of rows){
  const field=String(r.type).trim().toLowerCase().replace(/_type$/,'')
  const type=(sms?smsTypes:callTypes)[field]||field
  if(sms?!['inbox','sent'].includes(type):!Object.hasOwn(types,type))continue
  const at=eventTime(r,sms)
  if(!Number.isFinite(at))throw Error('Check device timestamps')
  if(at<=now-week+60000||at>now+60000)continue
  const raw=String(sms?r.number??r.address:r.phone_number??r.number??'').trim()
  const local=raw.replace(/[ ()-]/g,'')
  const customer=number(raw)||(/^0[12389]\d{9}$/.test(local)?'44'+local.slice(1):'')
  if(!customer&&(sms||!['','-1','-2','-3','unknown','private','withheld','null'].includes(raw.toLowerCase())))continue
  const direction=['sent','outgoing'].includes(type)?'out':'in'
  const base={at,direction,customer:customer?'+'+customer:null}
  if(sms){
   if(typeof r.body!=='string'||!r.body.trim())continue
   base.text=r.body
  }else{
   base.status=types[type]
   if(/^\d+$/.test(r.duration))base.duration=Number(r.duration)
  }
  // Some versions do not supply a row ID. Keep repeated identical texts
  // within the same second while making a second poll idempotent.
  const identity=digest([channel,base,r._id??r.id])
  const nth=seen.get(identity)||0
  seen.set(identity,nth+1)
  events.push({...base,id:identity+'-'+nth})
 }
 return events
}

async function readPage(channel,offset){
 const name=channel==='sms'?'termux-sms-list':'termux-call-log'
 const args=['-l','100','-o',String(offset)]
 if(channel==='sms')args.push('-n','-t','all')
 const {stdout}=await run(name,args,{timeout:30000,maxBuffer:4000000})
 return JSON.parse(stdout)
}

export function phoneBridge(env,read=readPage,post=fetch,clock=Date.now){
 if(env.TEAM_BUSINESS_DEVICE!=='dedicated')throw Error('Dedicated business handset required')
 const feeds=['sms','phone'].map(channel=>[channel,env['CHAT_'+channel.toUpperCase()+'_SECRET']]).filter(([,key])=>key)
 if(!feeds.length||feeds.some(([,key])=>key.length<32))throw Error('Channel setup required')
 const sent=new Map()
 async function sync(){
  const now=clock()
  for(const [id,at] of sent)if(at<=now-week)sent.delete(id)
  let ok=true
  for(const [channel,key] of feeds){
   try{
    const path='/enquiries/'+channel,rows=[]
    let previous=''
    for(let offset=0;;offset+=100){
     const page=await read(channel,offset)
     if(!Array.isArray(page)||page.length>100)throw Error()
     const marker=digest(page)
     if(previous===marker)throw Error()
     previous=marker
     rows.push(...page)
     if(page.length<100||eventTime(page.at(-1),channel==='sms')<=now-week)break
    }
    for(const event of phoneEvents(channel,rows,now)){
     if(sent.has(event.id))continue
     const stamp=String(clock()),body=JSON.stringify(event)
     const mac=createHmac('sha256',key).update(stamp+'\n'+path+'\n'+body).digest('hex')
     const response=await post(endpoint+path,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
      headers:{'content-type':'application/json','x-team-time':stamp,'x-team-signature':mac},body})
     if(response.status!==204){ok=false;continue}
     sent.set(event.id,event.at)
    }
   }catch{ok=false}
  }
  return ok
 }
 return sync
}

export async function pairDevice(channel,code,post=fetch){
 if(!['sms','phone'].includes(channel)||!/^[a-f0-9]{64}$/.test(code))throw Error('Check the pairing code')
 const res=await post(endpoint+'/control/chat-pair',{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
  headers:{'x-team-channel':channel,'x-team-pair':code}})
 if(res.status!==200)throw Error('Pairing unavailable')
 const {key}=await res.json()
 if(!/^[a-f0-9]{64}$/.test(key))throw Error('Invalid pairing')
 return key
}
async function main(){
 const file=join(homedir(),'.vanooo-phone-settings')
 let saved={}
 try{
  const info=lstatSync(file)
  if(!info.isFile()||info.mode&0o077||info.uid!==process.getuid())throw Error('Private storage required')
  saved=JSON.parse(readFileSync(file,'utf8'))
 }catch(e){if(e.code!=='ENOENT')throw e}
 if(process.argv[2]==='--pair'){
  const channel=process.argv[3]
  if(!['sms','phone'].includes(channel)||!process.stdin.isTTY)throw Error('Use an interactive terminal')
  const prompt=createInterface({input:process.stdin,output:process.stdout})
  let code
  try{
   if(await prompt.question('This imports up to seven days of business records. Type dedicated to confirm this is a business-only phone: ')!=='dedicated')return
   code=(await prompt.question('Paste the single-use Team code: ')).trim()
  }finally{prompt.close()}
  const key=await pairDevice(channel,code)
  const next=file+'.'+process.pid
  writeFileSync(next,JSON.stringify({...saved,TEAM_BUSINESS_DEVICE:'dedicated',['CHAT_'+channel.toUpperCase()+'_SECRET']:key}),{mode:0o600,flag:'wx'})
  renameSync(next,file)
  console.log('Paired. Start or restart the reader to sync.')
  return
 }
 const sync=phoneBridge({...saved,...process.env})
 do{
  if(!await sync()){
   console.error('Phone sync incomplete. Check device access and Team setup.')
   if(process.argv.includes('--once'))process.exitCode=1
  }
  if(process.argv.includes('--once'))break
  await new Promise(resolve=>setTimeout(resolve,60000))
 }while(true)
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 main().catch(()=>{console.error('Phone reader unavailable. Check the setup instructions in Team Chats.');process.exitCode=1})
}
