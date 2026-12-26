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
 const r=postTeam({op:'poll'})
 if(!r.job)return
 const {id,job}=r
 let stage='Check calendar and sheet'
 try{
 const [email,sheetId]=destinations()[job.van],cal=CalendarApp.getCalendarById(email)
 const ss=SpreadsheetApp.openById(sheetId),sheet=ss.getSheetByName(job.month)
 const local=t=>Utilities.parseDate(job.day+' '+t,'Europe/London','yyyy-MM-dd HH:mm')
 const dates=d=>Utilities.parseDate(d+' 12:00',ss.getSpreadsheetTimeZone(),'yyyy-MM-dd HH:mm')
 if(!sheet||!cal||local(job.start)<=new Date())throw Error()
 const header=sheet.getRange(1,2,1,13).getDisplayValues()[0].map(x=>x.trim().toLowerCase())
 if(!['type','invoice/number','name','job','title','people',null,null,'deposite date','deposit',null,'invoice price','paid'].every((h,i)=>!h||h===header[i]))throw Error()
 const range=sheet.getRange(4,1,sheet.getMaxRows()-3,14),rows=range.getDisplayValues(),formula=range.getFormulas()
 if(rows.some(r=>r[2].trim().toLowerCase()===job.invoice.toLowerCase()))throw Error()
 const last=rows.reduce((n,r,i)=>r.slice(0,7).some(Boolean)||r.slice(9,14).some(Boolean)?i:n,-1)
 const row=last+5
 if(row>sheet.getMaxRows()||formula[row-4].some(Boolean)||!sheet.getRange(row,1,1,14).isBlank())throw Error()
 if(cal.getEvents(local(job.start),local(job.end)).some(e=>e.getTransparency()!==CalendarApp.EventTransparency.TRANSPARENT))throw Error()
 if(!postTeam({op:'check',id}).ok)throw Error()
 stage='Check partial events'
 for(const e of job.events){
 const event=cal.createEvent(e.title,local(e.start),local(e.end),{location:e.location,description:e.description,sendInvites:false})
 if(e.kind==='Returning Home')event.setColor(CalendarApp.EventColor.GRAY)
 }
 stage='Events created · check sheet'
 if(!sheet.getRange(row,1,1,14).isBlank())throw Error()
 const values=job.row.slice()
 values[0]=dates(job.day);values[9]=dates(job.depositDate)
 if(values.some(v=>typeof v==='string'&&/^[=+@-]/.test(v.trim())))throw Error()
 sheet.getRange(row,1,1,14).setValues([values])
 SpreadsheetApp.flush()
 if(String(sheet.getRange(row,3).getValue())!==job.invoice)throw Error()
 stage='Google saved'
 }catch(e){}
 postTeam({op:'report',id,stage})
 }finally{lock.releaseLock()}
}
