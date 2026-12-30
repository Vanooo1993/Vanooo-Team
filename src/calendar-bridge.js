import {randomInt,randomBytes,createHash} from 'node:crypto'
import {createRequire} from 'node:module'
const hash=v=>createHash('sha256').update(v).digest('hex')
const secret=()=>randomBytes(32).toString('hex')
const year=365*86400000
export const routeOK=value=>typeof value==='string'&&/^#(?:review|(?:inventory|quote|sign)-(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{48}))$/.test(value)
function appleSubscription(s){
 if(!s||typeof s.endpoint!=='string'||!/^https:\/\/(?:[a-z0-9-]+\.)*web\.push\.apple\.com\/[a-zA-Z0-9._~-]{10,1500}$/.test(s.endpoint))return
 const {auth,p256dh}=s.keys||{}
 if(!/^[a-zA-Z0-9_-]{22}$/.test(auth)||!/^[a-zA-Z0-9_-]{87}$/.test(p256dh))return
 return {endpoint:s.endpoint,keys:{auth,p256dh}}
}
function provider(){
 try{return process.env.TEAM_WEB_PUSH?createRequire(import.meta.url)(process.env.TEAM_WEB_PUSH):null}catch{return null}
}
// A browser can queue a destination only. It cannot read the booking, get a
// session or choose a recipient. The named device checks its own staff access.
export function calendarBridge(store,tx,access,push=provider()){
 return async(req,res,key,send)=>{
  let x,raw=''
  try{
   req.setEncoding('utf8')
   for await(const chunk of req){raw+=chunk;if(raw.length>3000)return send(400,{})}
   x=JSON.parse(raw)
  }catch{return send(400,{})}
  if(!x||typeof x.action!=='string')return send(400,{})
  const browser=req.headers.cookie?.match(/(?:^|; *)__Host-vroute=([a-f0-9]{64})(?:;|$)/)?.[1]
  const now=Date.now(),staff=access(key)?.name
  let delivery,token
  const [status,out]=tx(()=>{
   const state=store.load()
   const list=state.devices=(state.devices||[]).filter(d=>now<d.until&&access(d.key)?.name)
   const device=list.find(d=>d.key===key)
   const linked=browser&&list.find(d=>d.browser===hash(browser))
   const save=data=>{store.save(state);return [200,data]}
   if(x.action==='linked')return [200,{linked:!!linked,pushAvailable:!!push,notify:!!(linked?.subscription&&push)}]
   // Start from Safari. A code carries only a destination, never a session.
   if(x.action==='start'){
    if(!routeOK(x.route))return [400,{}]
    const links=(state.links||[]).filter(l=>l.until>now)
    if(links.length>=60)return [429,{}]
    let code
    do{code=String(randomInt(10000000,100000000))}while(links.some(l=>l.code===hash(code)))
    token=secret()
    state.links=[...links,{browser:hash(token),code:hash(code),route:x.route,until:now+300000}]
    return save({code})
   }
   if(x.action==='queue'){
    if(!routeOK(x.route))return [400,{}]
    let dest=linked
    if(x.code){
     if(typeof x.code!=='string'||!/^\d{8}$/.test(x.code))return [400,{}]
     if(!state.limit||state.limit.until<=now)state.limit={until:now+60000,count:0}
     if(state.limit.count>=10)return [429,{}]
     dest=list.find(d=>d.code===hash(x.code)&&d.expiry>now)
     if(!dest){state.limit.count++;store.save(state);return [409,{}]}
     token=secret()
     dest.browser=hash(token)
     delete dest.code
    }
    if(!dest)return [409,{}]
    if(!token&&now-dest.last<2500&&dest.pending?.route===x.route)return [200,{queued:true}]
    if(now-dest.last<500)return [429,{}]
    dest.last=now
    const ref=secret()
    dest.pending={route:x.route,ref,until:now+5*60000}
    if(dest.subscription&&push&&state.vapid)delivery={sub:dest.subscription,vapid:state.vapid,ref}
    return save({queued:true})
   }
   if(!staff)return [403,{}]
   if(x.action==='claim'){
    if(!device?.pending||device.pending.until<=now||x.ref&&device.pending.ref!==x.ref)return [200,{}]
    const {route}=device.pending
    delete device.pending
    return save({route})
   }
   if(x.action==='disconnect'){
    state.devices=list.filter(d=>d.key!==key)
    return save({ok:true})
   }
   if(x.action==='setup'){
    if(push&&!state.vapid)state.vapid=push.generateVAPIDKeys()
    return save({publicKey:push?state.vapid.publicKey:null,connected:!!device?.browser})
   }
   if(x.action!=='code'&&x.action!=='connect')return [400,{}]
   const subscription=appleSubscription(x.subscription)
   if(x.subscription&&(!subscription||!state.vapid))return [400,{}]
   if(device&&now-device.issued<3000)return [429,{}]
   if(!device&&list.length>=100)return [429,{}]
   if(x.action==='connect'){
    if(typeof x.code!=='string'||!/^\d{8}$/.test(x.code))return [400,{}]
    if(!state.tries||state.tries.until<=now)state.tries={until:now+60000,count:0}
    if(state.tries.count>=10)return [429,{}]
    const link=state.links?.find(l=>l.code===hash(x.code)&&l.until>now)
    if(!link){state.tries.count++;store.save(state);return [409,{}]}
    state.links=state.links.filter(l=>l!==link)
    state.devices=list.filter(d=>d!==device)
    state.devices.push({key,browser:link.browser,subscription,issued:now,until:now+year})
    return save({route:link.route})
   }
   const d=device||{key}
   if(!device)list.push(d)
   let code
   do{code=String(randomInt(10000000,100000000))}while(list.some(a=>a.code===hash(code)))
   Object.assign(d,{subscription,issued:now,until:now+year,code:hash(code),expiry:now+300000})
   return save({code,notify:!!subscription})
  })
  if(status===200&&token)res.setHeader('Set-Cookie','__Host-vroute='+token+'; Max-Age=31536000; Path=/; Secure; HttpOnly; SameSite=Strict')
  if(delivery){
   try{
    await push.sendNotification(delivery.sub,JSON.stringify({ref:delivery.ref}),{
     TTL:240,urgency:'high',timeout:4000,topic:'team-calendar',
     vapidDetails:{subject:'https://pristine-blueviolet-manatee-98.hostingersite.com',...delivery.vapid}
    })
    out.notified=true
   }catch{out.notified=false}
  }
  return send(status,out)
 }
}
