// Private standalone Apps Script. Only the configured incoming folder is read.
// Run connectRecordings once. Disconnect the input from Team before retiring this script.
const recordingInput='https://pristine-blueviolet-manatee-98.hostingersite.com/control/incoming-recording'
const recordingFolder='FOLDER_ID_HERE'
const recordingPrefix='SOURCE_HERE_Incoming_'
function connectRecordings(){
 const props=PropertiesService.getUserProperties()
 const folder=DriveApp.getFolderById(recordingFolder)
 if(!folder.getName())throw Error('Check recording folder.')
 if(!props.getProperty('token')){
  const res=UrlFetchApp.fetch(recordingInput+'/pair',{method:'post',headers:{Authorization:'Bearer PAIR_CODE_HERE'},followRedirects:false,muteHttpExceptions:true})
  if(res.getResponseCode()!==200)throw Error('Request a new setup code in Team.')
  const data=JSON.parse(res.getContentText())
  props.setProperties({token:data.token,since:String(data.since)})
 }
 if(!ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==='checkRecordings')){
  ScriptApp.newTrigger('checkRecordings').timeBased().everyMinutes(5).create()
 }
 checkRecordings()
}
function checkRecordings(){
 const lock=LockService.getUserLock()
 if(!lock.tryLock(500))return
 try{
  const props=PropertiesService.getUserProperties()
  const token=props.getProperty('token'),since=Number(props.getProperty('since'))
  if(!token||!since)return
  const post=(suffix,headers,payload)=>UrlFetchApp.fetch(recordingInput+suffix,{
   method:'post',contentType:'application/octet-stream',headers:Object.assign({Authorization:'Bearer '+token},headers),
   payload:payload||'',followRedirects:false,muteHttpExceptions:true
  }).getResponseCode()
  const alive=post('/ping',{})
  if(alive===403||alive===404){
   props.deleteProperty('token')
   for(const trigger of ScriptApp.getProjectTriggers())if(trigger.getHandlerFunction()==='checkRecordings')ScriptApp.deleteTrigger(trigger)
   return
  }
  if(alive!==200)throw Error('Recording input unavailable.')
  const now=Date.now(),start=Math.max(since,now-86400000)
  const cutoff=new Date(start-60000).toISOString().slice(0,19)
  const folder=DriveApp.getFolderById(recordingFolder); let files; try{files=folder.searchFiles("trashed = false and modifiedDate > '"+cutoff+"Z'"); files.hasNext()}catch{files=folder.getFiles()}
  const done=JSON.parse(props.getProperty('received')||'{}')
  for(const id in done)if(done[id]<start)delete done[id]
  let n=0,unmatched=0
  while(files.hasNext()&&n<4){
   const file=files.next(),id=file.getId(),time=file.getDateCreated().getTime()
   if(time<start||time>now-30000||done[id]||file.isTrashed())continue
   const name=file.getName()
   if(!name.startsWith(recordingPrefix)||!/^audio\/(?:x-)?wav$/i.test(file.getMimeType()))continue
   const match=/^(.+?)_(\d{4}-\d{2}-\d{2})_(\d{2})-(\d{2})-(\d{2})_[a-z0-9]+\.wav$/i.exec(name.slice(recordingPrefix.length))
   if(!match||file.getSize()>24000000||file.getSize()<250){unmatched++;continue}
   const callClock=Date.parse(match[2]+'T'+match[3]+':'+match[4]+':'+match[5]+'Z')
   // Groundwire uses the phone clock. Never replay a historical sync.
   const recorded=callClock-3*3600000
   if(!Number.isFinite(recorded)||recorded<start||recorded>time+60000||time-recorded>3600000){unmatched++;continue}
   const number=/^(?:\+?447\d{9}|07\d{9})$/.test(match[1])?match[1].replace(/^\+/,''):'withheld'
   const result=post('',{'X-Call-ID':id,'X-Caller':number,'X-Call-At':String(Math.min(time,recorded)),'X-Call-Line':'__PRIVATE_BUSINESS_NUMBER__',
    'X-Call-Direction':'inbound','X-Call-Processing':'permitted'},file.getBlob().getBytes())
   if(result===200||result===201){done[id]=time;props.setProperty('received',JSON.stringify(done))}
   else if(result===400)unmatched++
   else throw Error('Recording processing is temporarily unavailable.')
   n++
  }
  post('/ping',{'X-Call-Unmatched':String(unmatched)})
 }finally{lock.releaseLock()}
}
