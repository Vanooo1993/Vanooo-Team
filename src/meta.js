const graph='https://graph.facebook.com/v27.0'
const numeric=x=>Number.isSafeInteger(x)&&x>0&&x<10000000?x:0
export function failure(http,error){
 return 'http-'+numeric(http)+'-code-'+numeric(error?.code)+'-sub-'+numeric(error?.error_subcode)
}
export async function tokenCheck(token,request=fetch){
 if(!token)return 'missing'
 try {
  const res=await request(graph+'/me?fields=id',{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(10000)})
  const data=await res.json()
  if(!res.ok||data.error)return failure(res.status,data.error)
  return data.id?'valid':'unconfirmed'
 }catch{return 'unreachable'}
}
export async function post(url,token,data){
 const r=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(data)})
 const d=await r.json()
 if(!r.ok||d.error)throw Error(failure(r.status,d.error))
 return d
}
export function safeError(err){
 const msg=err?.message
 if(typeof msg==='string'&&/^(?:http-\d{1,3}-code-\d{1,7}-sub-\d{1,7}|unconfirmed)$/.test(msg))return msg
 return err?.name==='TimeoutError'?'timeout':'error'
}
export async function quoteConnection(c,request=fetch){
 const main=await tokenCheck(c.WA_PILOT_TOKEN,request)
 if(main==='valid')return {state:'valid',token:c.WA_PILOT_TOKEN}
 const backup=c.WA_PERMANENT_TOKEN_BACKUP
 if(!['missing','unreachable','unconfirmed'].includes(main)&&!main.includes('code-190-')||!backup||backup===c.WA_PILOT_TOKEN)return {state:main}
 try{
  const res=await request(graph+'/__PRIVATE_PHONE_ID__?fields=id,display_phone_number',{headers:{Authorization:'Bearer '+backup},redirect:'error',signal:AbortSignal.timeout(10000)})
  const phone=await res.json()
  if(res.ok&&phone.id==='__PRIVATE_PHONE_ID__'&&String(phone.display_phone_number).replace(/\D/g,'')==='__PRIVATE_BUSINESS_NUMBER__')return {state:'quote-backup-verified',token:backup}
 }catch{}
 return {state:main}
}

// Return only fixed diagnostic labels. Never log credentials, IDs or API payloads.
export async function inspectPermanent(token,request=fetch){
 if(!token)return {scope:'missing'}
 const read=async path=>{
  try{
   const res=await request(graph+'/'+path,{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(10000)})
   const data=await res.json()
   if(res.ok&&!data.error)return data
  }catch{}
  return {}
 }
 const [me,permissions,users,phones]=await Promise.all([
  read('me?fields=id,name'),read('me/permissions'),
  read('__PRIVATE_ACCOUNT_ID__/assigned_users?business=__PRIVATE_BUSINESS_ID__&fields=id,tasks&limit=100'),
  read('__PRIVATE_ACCOUNT_ID__/phone_numbers?fields=id&limit=100')
 ])
 const find=(list,id)=>Array.isArray(list.data)&&id?list.data.find(row=>row?.id===id):null
 const check=(list,id)=>find(list,id)?'yes':Array.isArray(list.data)&&!list.paging?.next&&id?'not-listed':'unknown'
 const scope=Array.isArray(permissions.data)&&permissions.data.find(p=>p?.permission==='whatsapp_business_messaging')
 const tasks=find(users,me.id)?.tasks
 return {
  identity:me.name?String(me.name).toLowerCase()==='vanopilot'?'matches':'check-name':'unknown',
  scope:scope?scope.status==='granted'?'granted':'not-granted':Array.isArray(permissions.data)&&!permissions.paging?.next?'not-listed':'unknown',
  accountAssignment:check(users,me.id),
  accountTask:Array.isArray(tasks)?tasks.includes('MANAGE')?'manage':tasks.includes('MESSAGING')?'messaging':'other':'unknown',
  linkedPhone:check(phones,'__PRIVATE_PHONE_ID__')
 }
}
