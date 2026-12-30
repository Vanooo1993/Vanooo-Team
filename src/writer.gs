function connectVanooo(){
 const cfg=destinations()
 for(const v of Object.keys(cfg)){
 const [email,id]=cfg[v]
 if(!CalendarApp.getCalendarById(email)||!SpreadsheetApp.openById(id).getSheets().length)throw Error('Check access for '+v)
 }
 postTeam({op:'connect'})
 if(!ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==='approvedMoves'))ScriptApp.newTrigger('approvedMoves').timeBased().everyMinutes(5).create()
}
function destinations(){
 return {Transit:['__PRIVATE_CALENDAR_A__','__PRIVATE_SHEET_A__'],Luton:['__PRIVATE_CALENDAR_B__','__PRIVATE_SHEET_B__']}
}
function postTeam(x){
 const payload=JSON.stringify({...x,at:Date.now(),nonce:Utilities.getUuid()})
 const sig=Utilities.computeHmacSha256Signature(payload,'WRITER_KEY').map(x=>('0'+(x&255).toString(16)).slice(-2)).join('')
 const res=UrlFetchApp.fetch('https://pristine-blueviolet-manatee-98.hostingersite.com/control/approved-moves',{method:'post',contentType:'application/json',payload,headers:{'X-Approval':sig},followRedirects:false})
 if(res.getResponseCode()!==200)throw Error('Team connection failed')
 return JSON.parse(res.getContentText())
}
function approvedMoves(){
 const lock=LockService.getScriptLock()
 if(!lock.tryLock(1000))return
 try{
  let r=postTeam({op:'poll'})
  if(!r.job)r=postTeam({op:'sheet'})
  if(!r.job)return processTeamRemovals()
  const {id,job,sheetOnly}=r
  let stage='Check calendar and sheet'
  try{
   const [email,sheetId]=destinations()[job.van]
   const cal=CalendarApp.getCalendarById(email)
   const sheet=SpreadsheetApp.openById(sheetId).getSheetByName(job.month)
   const local=t=>Utilities.parseDate(job.day+' '+t,'Europe/London','yyyy-MM-dd HH:mm')
   if(!sheet||!cal||(!sheetOnly&&local(job.start)<=new Date()))throw Error()
   const events=cal.getEvents(local(job.start),local(job.end))
   if(sheetOnly){
    stage='Sheet check - calendar'
    const sign=job.events[0].description.match(/https:\/\/(?:pristine-blueviolet-manatee-98\.hostingersite\.com\/control\/moves#sign-[a-f0-9-]{36}|docuseal\.vanooo\.co\.uk\/s\/[A-Za-z0-9_-]+)/)
    if(!sign||!job.events.every(e=>events.filter(a=>a.getTitle()===e.title&&
      +a.getStartTime()===+local(e.start)&&+a.getEndTime()===+local(e.end)&&
      (e.kind==='Returning Home'||a.getDescription().includes(sign[0]))).length===1))throw Error()
   }else if(events.some(e=>e.getTransparency()!==CalendarApp.EventTransparency.TRANSPARENT))throw Error()
   const header=sheet.getRange(1,2,1,13).getDisplayValues()[0].map(x=>x.trim().toLowerCase())
   if(sheetOnly)stage='Sheet check - columns'
   if(!['type','invoice/number','name','job','title','people',null,null,'deposite date','deposit',null,'invoice price','paid'].every((h,i)=>!h||h===header[i]))throw Error()
   const serial=d=>{
    const ms=Date.parse(d+'T00:00:00Z')
    if(!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,10)!==d)throw Error()
    return ms/86400000+25569
   }
   if(sheetOnly)stage='Sheet check - date'
   const values=job.row.slice()
   values[0]=serial(job.day);values[9]=serial(job.depositDate)
   if(values.length!==14||values[2]!==job.invoice||values.some(v=>typeof v==='string'&&/^[=+@-]/.test(v.trim())))throw Error()
   const locate=()=>{
    const range=sheet.getRange(4,1,sheet.getMaxRows()-3,14)
    const rows=range.getDisplayValues(),formulas=range.getFormulas()
    const matches=[]
    let last=3
    rows.forEach((row,i)=>{
     if(row[2].trim().toLowerCase()===job.invoice.toLowerCase())matches.push(i+4)
     if(row.some(Boolean)||formulas[i].some(Boolean))last=i+4
    })
    if(matches.length)return {matches}
    if(last>=sheet.getMaxRows())throw Error('space')
    const target=sheet.getRange(last+1,1,1,14)
    if(!target.isBlank()||!target.canEdit())throw Error('access')
    return {matches,target}
   }
   const verify=n=>{
    const row=sheet.getRange(n,1,1,14).getValues()[0]
    // Apps Script can return a blank timezone even when Sheets reports Etc/GMT.
    const zone=String(sheet.getParent().getSpreadsheetTimeZone()||'').trim()||'Etc/GMT'
    return [2,3,6,10,12,13].every(i=>String(row[i])===String(values[i]))&&[0,9].every(i=>{
     const date=row[i]
     return date instanceof Date?Utilities.formatDate(date,zone,'yyyy-MM-dd')===job.row[i]:date===values[i]
    })
   }
   if(sheetOnly)stage='Sheet check - invoice'
   const before=locate()
   if(before.matches.length&&!sheetOnly)throw Error()
   if(!sheetOnly){
    if(!postTeam({op:'check',id}).ok)throw Error()
    stage='Check partial events'
    for(const e of job.events){
     const event=cal.createEvent(e.title,local(e.start),local(e.end),{location:e.location,description:e.description,sendInvites:false})
     if(e.kind==='Returning Home')event.setColor(CalendarApp.EventColor.GRAY)
    }
   }
   for(let attempt=0;attempt<2;attempt++){
    stage='Sheet check - write'
    try{
     const {matches,target}=locate()
     if(matches.length){
      stage='Sheet check - invoice'
      if(matches.length!==1||!verify(matches[0]))throw Error()
     }else{
      if(before.matches.length||!target.isBlank())throw Error('access')
      target.getCell(1,1).setNumberFormat('d-mmm-yyyy')
      target.getCell(1,10).setNumberFormat('d-mmm-yyyy')
      target.setValues([values])
      SpreadsheetApp.flush()
      stage='Sheet check - verify'
      if(!verify(target.getRow()))throw Error()
     }
     stage='Google saved'
     break
    }catch(e){
     if(/validation/i.test(e.message))stage='Sheet check - validation'
     if(/permission|protected|access/i.test(e.message))stage='Sheet check - access'
     if(e.message==='space')stage='Sheet check - space'
     if(attempt||stage!=='Sheet check - write')throw e
     Utilities.sleep(750)
    }
   }
  }catch(e){
   console.error('Booking export: '+stage)
  }
  try{postTeam({op:'report',id,stage})}
  catch(e){Utilities.sleep(1000);postTeam({op:'report',id,stage})}
 }finally{lock.releaseLock()}
}

function processTeamRemovals(){
 const {id,job,lease}=postTeam({op:'removals'})
 if(!job)return
 let stage='review'
 try{
  removeTeamCopies(id,job)
  stage='verified'
 }catch{console.error('Check matching calendar and sheet entries in Team')}
 postTeam({op:'removed',id,lease,stage})
}
function removeTeamCopies(id,j){
 const [email,sheetId]=destinations()[j.van]
 const cal=CalendarApp.getCalendarById(email)
 const sheet=SpreadsheetApp.openById(sheetId).getSheetByName(j.month)
 const local=t=>Utilities.parseDate(j.day+' '+t,'Europe/London','yyyy-MM-dd HH:mm')
 const ensure=b=>{if(!b)throw Error('Check linked records')}
 ensure(cal&&(!j.expected||sheet))
 const marker='removed-'+id
 const props=PropertiesService.getScriptProperties()
 const prior=JSON.parse(props.getProperty(marker)||'null')
 function matchEvents(){
  const events=cal.getEventsForDay(local('12:00'))
  const matched=[]
  for(const e of j.events){
   const same=events.filter(a=>a.getTitle()===e.title&&+a.getStartTime()===+local(e.start)&&+a.getEndTime()===+local(e.end))
   ensure(same.length<=1)
   if(!same.length)continue
   const a=same[0],desc=a.getDescription()||''
   ensure(!a.isRecurringEvent()&&!a.getGuestList().length)
   if(e.kind!=='Returning Home')ensure(j.sign&&desc.includes(j.sign)||!j.linked&&desc.includes(j.route)||j.linked&&desc.includes('#inventory-'+id)&&desc.includes('+'+j.phone))
   matched.push(a)
  }
  ensure(!events.some(a=>!matched.includes(a)&&((j.sign&&(a.getDescription()||'').includes(j.sign))||j.events.some(e=>e.title===a.getTitle()))))
  return matched
 }
 function row(){
  if(!sheet||!j.invoice)return null
  const heads=sheet.getRange(1,1,1,14).getDisplayValues()[0].map(v=>v.trim().toLowerCase())
  ensure(heads[2]==='invoice/number'&&heads[3]==='name'&&heads[12]==='invoice price')
  const matches=[]
  sheet.getRange(4,3,sheet.getMaxRows()-3,1).getDisplayValues().forEach(([v],i)=>{
   if(v.trim().toLowerCase()===j.invoice.toLowerCase())matches.push(i+4)
  })
  ensure(matches.length<=1)
  if(!matches.length)return null
  const range=sheet.getRange(matches[0],1,1,14),values=range.getValues()[0]
  const zone=sheet.getParent().getSpreadsheetTimeZone()||'Etc/GMT'
  const day=values[0] instanceof Date?Utilities.formatDate(values[0],zone,'yyyy-MM-dd'):new Date((values[0]-25569)*86400000).toISOString().slice(0,10)
  ensure(day===j.day&&String(values[2])===j.invoice&&values[3]===j.name&&range.canEdit()&&!range.getFormulas()[0].some(Boolean))
  return range
 }
 const events=matchEvents(),target=row()
 if(!prior){
  ensure(events.length===j.events.length||(!events.length&&!j.expected&&!target))
  ensure(!j.expected||target)
  ensure(!j.linked||!events.length||target)
  const plan={ids:events.map(a=>a.getId()),row:target?target.getValues()[0]:null}
  props.setProperty(marker,JSON.stringify(plan))
 }else{
  ensure(events.every(a=>prior.ids.includes(a.getId())))
  ensure(!target||JSON.stringify(target.getValues()[0])===JSON.stringify(prior.row))
 }
 for(const a of events)a.deleteEvent()
 ensure(!matchEvents().length)
 if(target){
  const fresh=row()
  ensure(fresh&&JSON.stringify(fresh.getValues()[0])===JSON.stringify(JSON.parse(props.getProperty(marker)).row))
  fresh.clearContent()
  SpreadsheetApp.flush()
  ensure(!row())
 }
}
