// Standalone private Apps Script for the dedicated Vanooo business mailbox.
// Only labelled threads are eligible unless the owner explicitly opts
// into the whole customer-only mailbox in the project properties.
const chatEndpoint='https://pristine-blueviolet-manatee-98.hostingersite.com/enquiries/'
const chatWeek=7*86400000
function startCustomerMail(){
 const prefs=PropertiesService.getScriptProperties()
 for(const channel of ['email','nextdoor']){
  const name='TEAM_'+channel.toUpperCase()+'_PAIR',code=prefs.getProperty(name)
  if(!code)continue
  if(!/^[a-f0-9]{64}$/.test(code))throw Error('Check the code copied from Team.')
  const response=UrlFetchApp.fetch(chatEndpoint.replace('/enquiries/','/control/chat-pair'),{
   method:'post',headers:{'X-Team-Channel':channel,'X-Team-Pair':code},payload:'',followRedirects:false,muteHttpExceptions:true
  })
  if(response.getResponseCode()!==200)throw Error('Pairing unavailable. Check the channel and get a new code in Team.')
  const key=JSON.parse(response.getContentText()).key
  if(!/^[a-f0-9]{64}$/.test(key))throw Error('Check the Team connection.')
  prefs.setProperty('CHAT_'+channel.toUpperCase()+'_SECRET',key)
  prefs.deleteProperty(name)
 }
 if(!prefs.getProperty('CHAT_EMAIL_SECRET')&&!prefs.getProperty('CHAT_NEXTDOOR_SECRET'))throw Error('Pair this project in Team Chats first.')
 readCustomerMail()
 if(!ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==='readCustomerMail')){
  ScriptApp.newTrigger('readCustomerMail').timeBased().everyMinutes(5).create()
 }
}
function stopCustomerMail(){
 for(const t of ScriptApp.getProjectTriggers())if(t.getHandlerFunction()==='readCustomerMail')ScriptApp.deleteTrigger(t)
}
function mailAddress_(value){
 const s=String(value||'').trim()
 const address=(s.match(/<([^<>]+)>$/)||[])[1]||s
 return /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(address)?address.toLowerCase():''
}
// A name explicitly supplied by a notice is a display hint only. Keep the
// Gmail thread as the identity and never use a label to route a reply.
function noticeName_(subject,from){
 const match=subject.match(/^(?:new )?(?:private )?message from (.+?)(?: on nextdoor)?[.!]?$/i)||
  subject.match(/^(.+?) (?:sent you a (?:new )?(?:private )?message|messaged you)(?: on nextdoor)?[.!]?$/i)||
  from.match(/^"?([^"<>]+?) via Nextdoor"?\s*</i)
 const label=match&&match[1].trim()
 return label&&/^[\p{L}\p{M} .’'-]{2,70}$/u.test(label)?label:''
}
function mailEvent_(m,thread,isNotice,own,senders){
 const from=mailAddress_(m.getFrom())
 if(!from||m.isDraft()||m.isInTrash())return
 const out=own.includes(from)
 const id=m.getId(),subject=m.getSubject().slice(0,240)
 const base={id,thread,at:m.getDate().getTime(),subject,direction:out?'out':'in'}
 // Never place an account sign-in link or notification tracking URL in Chat.
 const text=()=>m.getPlainBody().replace(/https?:\/\/\S+/gi,'[Link]').trim().slice(0,12000)||'[Email without plain text]'
 if(isNotice){
  if(out||!senders.includes(from))return
  // Notification mail does not establish a verified customer address.
  return {...base,customer:'Nextdoor notification',name:noticeName_(subject,m.getFrom()),text:text()}
 }
 if(senders.includes(from)||/(^|[.@])nextdoor\./i.test(from))return
 const customer=out?mailAddress_(m.getTo()):from
 if(!customer||own.includes(customer)||out&&m.getTo().includes(','))return
 const name=out?'':m.getFrom().replace(/<[^<>]+>$/,'').trim().replace(/^"|"$/g,'')
 return {...base,customer,name:name===customer?'':name,text:text()}
}
function postMailEvent_(channel,key,event){
 const body=JSON.stringify(event),stamp=String(Date.now()),path='/enquiries/'+channel
 const bytes=Utilities.computeHmacSha256Signature(stamp+'\n'+path+'\n'+body,key,Utilities.Charset.UTF_8)
 const mac=bytes.map(b=>('0'+(b&255).toString(16)).slice(-2)).join('')
 const res=UrlFetchApp.fetch(chatEndpoint+channel,{method:'post',contentType:'application/json; charset=utf-8',
  headers:{'X-Team-Time':stamp,'X-Team-Signature':mac},payload:body,followRedirects:false,muteHttpExceptions:true})
 if(res.getResponseCode()!==204)throw Error('Team could not accept a customer event. Check channel setup.')
}
function readCustomerMail(){
 const lock=LockService.getScriptLock()
 if(!lock.tryLock(1000))return
 try{
  const prefs=PropertiesService.getScriptProperties()
  const addresses=key=>(prefs.getProperty(key)||'').split(',').map(mailAddress_).filter(Boolean)
  const own=addresses('TEAM_MAILBOXES'),senders=addresses('TEAM_NEXTDOOR_SENDERS')
  if(!own.length)throw Error('Set the business mailbox addresses.')
  const dedicated=prefs.getProperty('TEAM_CUSTOMER_INBOX')==='yes'
  const cache=CacheService.getScriptCache()
  const start=Date.now()-chatWeek+60000
  let failed=false
  for(const channel of ['nextdoor','email']){
   const notice=channel==='nextdoor'
   const key=prefs.getProperty(notice?'CHAT_NEXTDOOR_SECRET':'CHAT_EMAIL_SECRET')
   if(!key)continue
   if(key.length<32||notice&&!senders.length){failed=true;continue}
   const label=notice?'Vanooo-Nextdoor':'Vanooo-Customers'
   if(!dedicated&&!GmailApp.getUserLabelByName(label)){failed=true;continue}
   const filter=dedicated?'':('label:'+label+(notice?'':' -label:Vanooo-Nextdoor')+' ')
   const search=filter+'after:'+Math.floor(start/1000)+' -in:trash -in:spam'
   for(let page=0;;page+=50){
    const threads=GmailApp.search(search,page,50)
    for(const thread of threads)for(const m of thread.getMessages()){
     const marker=channel+'-'+m.getId()
     if(m.getDate().getTime()<=start||cache.get(marker)||m.isDraft())continue
     try{
      const event=mailEvent_(m,thread.getId(),notice,own,senders)
      if(event)postMailEvent_(channel,key,event)
      cache.put(marker,'1',21600)
     }catch{failed=true}
    }
    if(threads.length<50)break
   }
  }
  if(failed)throw Error('Some customer events could not sync. Check the filters and Team connection.')
 }finally{lock.releaseLock()}
}
