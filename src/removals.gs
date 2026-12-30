function installTeamRemovals(){
 if(!ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==='runTeamRemovals'))ScriptApp.newTrigger('runTeamRemovals').timeBased().everyMinutes(5).create()
}
function runTeamRemovals(){
 const lock=LockService.getScriptLock()
 if(!lock.tryLock(1000))return
 try{processTeamRemovals()}finally{lock.releaseLock()}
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
  ensure(!events.some(a=>!matched.includes(a)&&((j.sign&&(a.getDescription()||'').includes(j.sign))||j.events.some(e=>e.kind!=='Returning Home'&&e.title===a.getTitle()))))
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
