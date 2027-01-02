import {createHash,randomBytes,randomUUID} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {number} from './commands.js'
import {configured} from './enquiry-inputs.js'

const fields={email:'CHAT_EMAIL_SECRET',nextdoor:'CHAT_NEXTDOOR_SECRET',sms:'CHAT_SMS_SECRET',
 phone:'CHAT_PHONE_SECRET',instagram:'CHAT_INSTAGRAM_ID',messenger:'CHAT_MESSENGER_ID'}
const social=id=>id==='instagram'||id==='messenger'
const digest=code=>createHash('sha256').update(code).digest('hex')
const secret=()=>randomBytes(32).toString('hex')

// Only the two fixed reader templates are downloadable. Neither contains
// business configuration, a pairing code or a runtime credential.
function reader(channel){
 if(channel==='email'||channel==='nextdoor')return readFileSync(new URL('./enquiry-mail.gs',import.meta.url),'utf8')
 if(channel==='phone'||channel==='sms')return readFileSync(new URL('./phone-reader.js',import.meta.url),'utf8')
  .replace("import {number} from './commands.js'",()=>number.toString())
}

export function chatSetup({c,store,tx,clock=Date.now}){
 const load=()=>{
  const state=store.load()
  if(!Object.keys(state).length)return {entries:{},version:''}
  if(!state.entries||!state.version)throw Error('Channel settings unavailable')
  return state
 }
 const managed=channel=>!!c[fields[channel]]
 function config(){
  const {entries}=load(),options={...c}
  for(const [channel,field] of Object.entries(fields)){
   if(!managed(channel)&&entries[channel]?.value)options[field]=entries[channel].value
  }
  return options
 }
 function status(state,channel){
  const entry=state.entries[channel]
  return {version:state.version,managed:managed(channel),ready:managed(channel)?configured(c,channel):!!entry?.value,
   pending:!managed(channel)&&entry?.until>clock()?entry.until:0}
 }
 function manage(input,send){
  const {channel,action}=input
  if(!Object.hasOwn(fields,channel))return send(400,{})
  if(action==='status')return send(200,status(load(),channel))
  if(action==='reader'&&!social(channel))return send(200,{script:reader(channel)})
  if(input.confirm!==true)return send(400,{})
  const result=tx(()=>{
   const state=load(),current=status(state,channel)
   if(managed(channel)||current.version!==input.version)return
   let code
   if(action==='stop')delete state.entries[channel]
   else if(current.ready)return
   else if(action==='issue'&&!social(channel)){
    code=secret()
    state.entries[channel]={proof:digest(code),until:clock()+1800000}
   }else if(action==='set'&&social(channel)&&typeof input.id==='string'&&/^[1-9]\d{0,31}$/.test(input.id)){
    state.entries[channel]={value:input.id}
   }else return
   state.version=randomUUID()
   store.save(state)
   return {...status(state,channel),code}
  })
  return result?send(200,result):send(409,{})
 }
 async function handle(req,owner,send){
  if(!owner())return send(403,{})
  let body=''
  req.setEncoding('utf8')
  for await(const chunk of req){body+=chunk;if(body.length>512)return send(413,{})}
  if(!owner())return send(403,{})
  let input
  try{input=JSON.parse(body)}catch{return send(400,{})}
  if(!input||typeof input.channel!=='string')return send(400,{})
  try{return manage(input,send)}catch{return send(503,{})}
 }
 function pair(req,send){
  const code=req.headers['x-team-pair'],channel=req.headers['x-team-channel']
  if(req.method!=='POST'||req.headers.origin||!Object.hasOwn(fields,channel)||social(channel)||
     managed(channel)||!/^[a-f0-9]{64}$/.test(code))return send(403,{})
  try{
   const key=tx(()=>{
    const state=load(),entry=state.entries[channel]
    if(!entry||!(entry.until>clock())||entry.proof!==digest(code))return
    const value=secret()
    state.entries[channel]={value}
    state.version=randomUUID()
    store.save(state)
    return value
   })
   return key?send(200,{key}):send(403,{})
  }catch{return send(503,{})}
 }
 return {config,handle,pair}
}
