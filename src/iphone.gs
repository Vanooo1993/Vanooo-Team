// Add as a separate file in the existing private Team recording project.
// The original Groundwire trigger and folder stay in place.
function iphonePost_(action,key,id){
 const headers={'X-Vanooo-Key':key}
 if(id)headers['X-File-Hash']=id
 const response=UrlFetchApp.fetch(recordingInput.replace(/incoming-recording$/,'iphone/')+action,{
  method:'post',headers,followRedirects:false,muteHttpExceptions:true,payload:''
 })
 if(response.getResponseCode()!==200)throw Error('Team could not confirm this step. Check Phone enquiries.')
 return JSON.parse(response.getContentText())
}
function connectIphoneInbox(){
 const props=PropertiesService.getUserProperties()
 if(!props.getProperty('token')||!DriveApp.getFolderById(recordingFolder).getName())throw Error('Use the connected Groundwire project.')
 const key=iphonePost_('pair','ONETIME_PAIR').worker
 if(!/^[a-f0-9]{64}$/.test(key))throw Error('Pairing failed')
 props.setProperty('iphoneInbox',key)
 if(!ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==='saveIphoneRecordings'))ScriptApp.newTrigger('saveIphoneRecordings').timeBased().everyMinutes(5).create()
 saveIphoneRecordings()
}
function saveIphoneRecordings(){
 const lock=LockService.getScriptLock()
 if(!lock.tryLock(1000))return
 try{
  const key=PropertiesService.getUserProperties().getProperty('iphoneInbox')
  if(!key)return
  const job=iphonePost_('next',key)
  if(!job.id)return
  const types={m4a:'audio/mp4',wav:'audio/wav',mp3:'audio/mpeg'}
  if(!/^[a-f0-9]{64}$/.test(job.id)||!Object.prototype.hasOwnProperty.call(types,job.ext)||!Number.isSafeInteger(job.at))throw Error('Invalid upload details')
  const folder=DriveApp.getFolderById(recordingFolder)
  const name='Vanooo_iPhone_'+Utilities.formatDate(new Date(job.at),'UTC','yyyyMMdd_HHmmss')+'_'+job.id.slice(0,20)+'.'+job.ext
  const files=folder.getFilesByName(name)
  const digest=bytes=>Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,bytes).map(n=>(n&255).toString(16).padStart(2,'0')).join('')
  let file
  if(files.hasNext())file=files.next()
  else{
   const bytes=Utilities.base64Decode(job.data)
   if(bytes.length>24000000||digest(bytes)!==job.id)throw Error('Audio check failed')
   file=folder.createFile(Utilities.newBlob(bytes,types[job.ext],name))
  }
  if(files.hasNext()||digest(file.getBlob().getBytes())!==job.id)throw Error('Could not verify saved recording')
  iphonePost_('saved',key,job.id)
 }finally{lock.releaseLock()}
}
