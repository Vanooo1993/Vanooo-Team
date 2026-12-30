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
 const result=removeTeamCopies(id,job)
 const stage=[result.calendar,result.sheet].includes('review')?'review':'verified'
 postTeam({op:'removed',id,lease,stage,calendar:result.calendar,sheet:result.sheet})
}
function removeTeamCopies(id,j){
 const [email,sheetId]=destinations()[j.van]
 const local=t=>Utilities.parseDate(j.day+' '+t,'Europe/London','yyyy-MM-dd HH:mm')
 const ensure=b=>{if(!b)throw Error('Check linked records')}
 const marker='removed-'+id
 const props=PropertiesService.getScriptProperties()
 const prior=JSON.parse(props.getProperty(marker)||'{}')
 const save=()=>props.setProperty(marker,JSON.stringify(prior))
 const result={calendar:'review',sheet:'review'}
 const ref=j.reference||id
 const owns=desc=>!!(j.sign&&desc.includes(j.sign))||
  (!!j.linked&&/^[a-f0-9-]{36,48}$/.test(ref)&&['#inventory-','?quote=','#quote-','#sign-'].some(key=>desc.includes('/control/moves'+key+ref)))||
  (!j.linked&&!!j.route&&desc.includes(j.route))
 function matchEvents(cal){
  const events=cal.getEventsForDay(local('12:00')),matched=[]
  const title=a=>a.getTitle().replace(/^Test\s*\|\s*/i,'')
  for(const e of j.events){
   const same=events.filter(a=>title(a)===e.title&&+a.getStartTime()===+local(e.start)&&+a.getEndTime()===+local(e.end))
   ensure(same.length<=1)
   if(!same.length)continue
   const a=same[0]
   ensure(!a.isRecurringEvent()&&!a.getGuestList().length)
   if(e.kind!=='Returning Home')ensure(owns(a.getDescription()||''))
   matched.push(a)
  }
  ensure(!events.some(a=>!matched.includes(a)&&(owns(a.getDescription()||'')||j.events.some(e=>e.kind!=='Returning Home'&&e.title===title(a)))))
  if(prior.ids)ensure(matched.every(a=>prior.ids.includes(a.getId())))
  else if(matched.length)ensure(matched.some(a=>title(a)!=='Returning Home'))
  return matched
 }
 try{
  const cal=CalendarApp.getCalendarById(email)
  const events=matchEvents(cal)
  if(!prior.ids){
   prior.ids=events.map(a=>a.getId())
   save()
  }
  for(const a of events)a.deleteEvent()
  ensure(!matchEvents(cal).length)
  result.calendar=prior.ids.length?'removed':'absent'
 }catch{console.error('Check the calendar entries for the cancelled move')}
 try{
  const sheet=SpreadsheetApp.openById(sheetId).getSheetByName(j.month)
  ensure(sheet||!j.invoice)
  function row(){
   if(!j.invoice)return null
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
  const target=row()
  if(target){
   if(!('row' in prior)){
    prior.row=target.getValues()[0]
    save()
   }
   const fresh=row()
   ensure(fresh&&JSON.stringify(fresh.getValues()[0])===JSON.stringify(JSON.parse(props.getProperty(marker)).row))
   fresh.clearContent()
   SpreadsheetApp.flush()
   ensure(!row())
  }
  result.sheet=prior.row?'removed':'absent'
 }catch{console.error('Check the sheet entry for the cancelled move')}
 return result
}
