// One-time upgrade for outstanding reviews. Only use the private recording project.
function fillOpenBriefs(){
 const token=PropertiesService.getUserProperties().getProperty('token')
 if(!token)throw Error('Connect Team')
 const post=(suffix,id,payload)=>UrlFetchApp.fetch(recordingInput+suffix,{method:'post',contentType:'application/octet-stream',headers:{Authorization:'Bearer '+token,'X-Drive-File':id},payload,followRedirects:false,muteHttpExceptions:true})
 const res=post('/pending-briefs','list','')
 if(res.getResponseCode()!==200)throw Error('Check Team')
 const ids=JSON.parse(res.getContentText()).files
 let count=0
 for(const id of ids){
  const file=DriveApp.getFileById(id)
  const parents=file.getParents()
  if(!parents.hasNext()||parents.next().getId()!==recordingFolder||file.isTrashed()||file.getSize()>24000000)continue
  if(post('/brief',id,file.getBlob().getBytes()).getResponseCode()===200)count++
 }
 console.log('Completed '+count+' of '+ids.length)
}
