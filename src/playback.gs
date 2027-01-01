function connectTeamPlayback(){
  syncTeamPlayback()
  if(!ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==='syncTeamPlayback')){
    ScriptApp.newTrigger('syncTeamPlayback').timeBased().everyMinutes(5).create()
  }
}
function syncTeamPlayback(){
  const props=PropertiesService.getUserProperties()
  const token=props.getProperty('token')
  if(!token)return
  const since=Math.max(Date.now()-7*86400000,Number(props.getProperty('since')))
  if(!Number.isFinite(since))return
  const cutoff=new Date(since).toISOString().slice(0,19)+'Z'
  const folder=DriveApp.getFolderById(recordingFolder)
  let files
  try{files=folder.searchFiles("trashed = false and modifiedDate > '"+cutoff+"'");files.hasNext()}catch{files=folder.getFiles()}
  const seen=JSON.parse(props.getProperty('playbackLinked')||'{}')
  for(const k in seen)if(seen[k]<since)delete seen[k]
  let sent=0
  while(files.hasNext()&&sent<12){
    const f=files.next(),id=f.getId(),created=f.getDateCreated().getTime(),name=f.getName()
    if(created<since||seen[id]||f.isTrashed())continue
    let hash='groundwire'
    const m=/^Vanooo_iPhone_\d{8}_\d{6}_([0-9a-f]{20})\.(m4a|wav|mp3)$/.exec(name)
    if(m){
      if(f.getSize()>24000000||f.getSize()<250)continue
      hash=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,f.getBlob().getBytes()).map(b=>(b&255).toString(16).padStart(2,'0')).join('')
      if(!hash.startsWith(m[1]))continue
    }else if(!name.startsWith(recordingPrefix)||!name.endsWith('.wav'))continue
    const res=UrlFetchApp.fetch(recordingInput+'/link',{method:'post',headers:{Authorization:'Bearer '+token,'X-Drive-File':id,'X-File-Hash':hash},followRedirects:false,muteHttpExceptions:true,payload:''})
    const code=res.getResponseCode()
    if(code===200&&JSON.parse(res.getContentText()).linked)seen[id]=created
    else if(code!==404)throw Error('Check Team recording access')
    sent++
  }
  props.setProperty('playbackLinked',JSON.stringify(seen))
}
