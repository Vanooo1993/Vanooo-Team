import {approveAnswers} from './move-answers.js'
import {windowMessage} from './timing.js'
import {checks,savedPDF,full,confirmation} from './driver.js'
import {bookingChat} from './booking-chat.js'
import {deposit} from './deposit.js'
import {formURL,signature} from './signature.js'
import {questions,sendQuestions} from './driver.js'
import {post} from './meta.js'
import {booking} from './booking.js'
import {hub} from './hub.js'
import {operations} from './ops.js'
import {randomBytes,createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
const html=readFileSync(new URL('./moves.html',import.meta.url),'utf8')
const deviceUI=readFileSync(new URL('./calendar-ui.html',import.meta.url),'utf8')
const signingPage=readFileSync(new URL('./signature.html',import.meta.url),'utf8').replace('</html>',()=>deviceUI+'</html>')
const qr=html.match(/<img alt="Google review QR code" src="data:image\/png;base64,[^"]+"/)?.[0]
const qrPage='<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Review Vanooo</title><main style="margin:8vh auto;text-align:center;color:#301078;font:17px system-ui"><h1>Review Vanooo</h1><p>Scan with your camera to leave a Google review.</p>'+qr+' style="width:min(85vw,360px)"><p>Thank you for moving with us!</p><a href="/control/moves#upcoming">← Upcoming moves</a></main>'
const extras=readFileSync(new URL('./booking.html',import.meta.url),'utf8')+readFileSync(new URL('./hub.html',import.meta.url),'utf8')+readFileSync(new URL('./ops.html',import.meta.url),'utf8')
const navigation=readFileSync(new URL('./document-view.html',import.meta.url),'utf8')+readFileSync(new URL('./moves-nav.html',import.meta.url),'utf8')+deviceUI
const teamPage=html.replace('<b>VANOOO &nbsp; / &nbsp; Move day</b>','<button type="button" id="brandMenu" aria-label="More Team options" aria-haspopup="dialog"><img alt="" src="/control/icon-180.png?v=78">Vanooo Team</button>').replace('</main>',()=>'</main>'+navigation)
 .replace('<details id="create">',()=>extras+'<details id="create">')
// Inspect the same staff template used on authenticated GET requests.
export function staffPageReady(){
 return !html.includes('id="tabs"') && html.includes('id="guest"') &&
  teamPage.includes('id="tabs"') && teamPage.includes('id="movesTab" data-move="moves"') &&
  ['upcoming','driver'].every(key=>teamPage.includes('data-move="'+key+'"')) && teamPage.includes('id="moreTeam"') &&
  ['reviews','test','chats','activity','team'].every(key=>teamPage.includes('data-view="'+key+'"')) &&
  teamPage.includes('id="create"') && teamPage.includes('id="jobs"')
}
const hash=s=>createHash('sha256').update(s).digest('hex')
const token=()=>randomBytes(24).toString('hex')
export const todayUK=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/London'})
export function moves(db,access,c={}){
 db.exec('CREATE TABLE IF NOT EXISTS trips (id TEXT PRIMARY KEY,day TEXT,details TEXT,share TEXT UNIQUE,until INTEGER,fix TEXT,eta INTEGER,notices TEXT,device TEXT)')
 const ops=operations(db)
 const desk=hub(db,c)
 const confirm=booking(db,c,ops)
 if(c.inbox?.bookings)c.inbox.bookingTools={confirm}
 if(c.inbox?.bookings)c.inbox.bookingChat=bookingChat(db,c,confirm)
 const run=(q,...a)=>db.prepare(q).run(...a)
 const one=(q,...a)=>db.prepare(q).get(...a)
 const driver=u=>u?.name==='__PRIVATE_LABEL_1__'?'__PRIVATE_LABEL_1__':u?.name==='__PRIVATE_LABEL_2__'?'__PRIVATE_LABEL_0__':''
 const fresh=(r,now)=>r?.until>now&&r.fix&&JSON.parse(r.fix).at>now-120000?JSON.parse(r.fix):null
 function reviewWindow(r,j,now){
  if(!j.events||!j.requestId||!j.invoice||!j.crew||!j.van||!j.driver||!/^[1-9]\d{6,14}$/.test(j.phone)||r.day!==j.day)return {}
  const body=windowMessage(j,now)
  if(!body||JSON.parse(r.notices).windowSend)return {}
  const work=one('SELECT data FROM work WHERE id=?',r.id)
  if(!work)return {}
  const w=JSON.parse(work.data)
  if(w.done||['phone','day','invoice','window','driver','van','crew','from','to'].some(k=>w[k]!==j[k]))return {}
  let ticket
  try{ticket=c.inbox?.windowTicket?.(j)}catch{}
  return {windowDraft:body,windowProof:ticket?hash(JSON.stringify([r.id,r.details,work.data,ticket,body])):''}
 }
 const armed=new Set()
 const stop=id=>run('UPDATE trips SET share=NULL,until=0,fix=NULL,eta=NULL,device=NULL WHERE id=?',id)
 async function notices(){
 for(const id of armed){
 const r=one('SELECT * FROM trips WHERE id=?',id),now=Date.now()
 if(!r||r.day!==todayUK()||r.until<=now||!access(r.device)?.admin){armed.delete(id);continue}
 if(!fresh(r,now)||!r.eta||JSON.parse(r.details).phone.replace('+','')!=='__PRIVATE_OWNER_NUMBER__')continue
 const minutes=Math.ceil((r.eta-now)/60000)
 const n=minutes>=28&&minutes<=30?30:minutes>=2&&minutes<=3?3:0
 if(!n)continue
 const marks=JSON.parse(r.notices),key=c.replyToken?.()
 if(marks[n]||!key)continue
 marks[n]={at:now,by:'Test pending'}
 if(!run('UPDATE trips SET notices=? WHERE id=? AND notices=? AND device=?',JSON.stringify(marks),id,r.notices,r.device).changes)continue
 const msg=html.split('id="m'+n+'">')[1].split('</textarea>')[0]
 let by='Test failed · check WhatsApp'
 try{
 const result=await (c.testPost||post)('https://graph.facebook.com/v27.0/__PRIVATE_PHONE_ID__/messages',key,{messaging_product:'whatsapp',recipient_type:'individual',to:'__PRIVATE_OWNER_NUMBER__',type:'text',text:{body:'[Vanooo arrival test] '+msg}})
 if(result?.messages?.[0]?.id)by='Test accepted · check WhatsApp'
 }catch{}
 run('UPDATE trips SET notices=json_set(notices,?,?) WHERE id=?','$."'+n+'".by',by,id)
 }
 }
 setInterval(()=>notices().catch(()=>{}),15000).unref()
 function sweep(){
  run("DELETE FROM trips WHERE day<date('now','-365 days') AND id NOT IN (SELECT json_extract(data,'$.job') FROM cases21 WHERE json_extract(data,'$.job') IS NOT NULL)")
  run('UPDATE trips SET share=NULL,until=0,fix=NULL,device=NULL,eta=NULL WHERE until>0 AND (until<=? OR day<>?)',Date.now(),todayUK())
  run("UPDATE trips SET fix=NULL WHERE fix IS NOT NULL AND json_extract(fix,'$.at')<?",Date.now()-120000)
 }
 setInterval(sweep,60000).unref()
 return async function(req,res,path,key,send){
  if(req.method==='GET'){
   const params=new URL(req.url||path,'https://localhost').searchParams
   const quote=params.get('quote'),form=params.get('form')
   if(path==='/control/moves'&&params.get('review')==='qr'&&qr)return send(200,qrPage,true)
   if(path==='/control/moves'&&!access(key)){
    const target=quote?'quote-'+quote:form?'sign-'+form:''
    const suffix=/^(?:quote|sign)-(?:[a-f0-9-]{36}|[a-f0-9]{48})$/.test(target)?'#'+target:''
    res.writeHead(302,{Location:'/control/'+suffix,'Cache-Control':'no-store'});return res.end()
   }
   if(path==='/control/moves'&&form)return access(key)?.name?send(200,signingPage,true,true):send(403,{})
   if(path==='/control/moves'&&quote){
    if(!access(key)?.name||!/^[a-f0-9-]{36}$/.test(quote))return send(403,{})
    const row=one("SELECT * FROM trips WHERE day>=? AND json_extract(details,'$.requestId')=?",todayUK(),quote)
    try{
     const j=JSON.parse(row.details),pdf=JSON.parse(row.notices).pdf||savedPDF(db,j)
     if(!pdf||!j.quoteId||!['Standard','Affordable'].includes(j.tier))throw Error()
     run("UPDATE trips SET notices=json_set(notices,'$.pdf',?) WHERE id=? AND json_extract(notices,'$.pdf') IS NULL",pdf,row.id)
     res.writeHead(200,{'Content-Type':'application/pdf','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Disposition':'inline; filename="Vanooo-'+j.tier+'.pdf"'})
     return res.end(Buffer.from(pdf,'base64'))
    }catch{return send(404,'The agreed PDF is unavailable. Check the original WhatsApp document.',true)}
   }
   res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex','Content-Security-Policy':"default-src 'none'; img-src 'self' data:; frame-src 'self' blob: https://www.openstreetmap.org; worker-src 'self'; script-src 'self' 'unsafe-inline'; font-src 'self' blob: data:; style-src 'unsafe-inline'; connect-src 'self' blob:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"})
   return res.end(path==='/control/moves'?teamPage:html)
  }
  if(req.method!=='POST'||req.headers.origin!=='https://pristine-blueviolet-manatee-98.hostingersite.com'||req.headers['x-vanooo']!=='control')return send(403,{})
  let raw='',x
  req.setEncoding('utf8')
  for await(const part of req){raw+=part;if(raw.length>(path==='/control/moves'?32000:6500))return send(400,{})}
  try{x=JSON.parse(raw);if(!x||typeof x!=='object')throw Error()}catch{return send(400,{})}
  if(raw.length>6500&&x.action!=='saveSignature')return send(400,{})
  const now=Date.now(),day=todayUK(),error=message=>send(400,{message})
  if(path==='/control/track'){
   if(!/^[0-9a-f]{48}$/.test(x.token))return send(404,{})
   const r=one('SELECT * FROM trips WHERE share=? AND day=? AND until>?',hash(x.token),day,now)
   if(!r||!access(r.device))return send(404,{})
   const f=fresh(r,now)
   return send(200,{fix:f?{lat:+f.lat.toFixed(3),lng:+f.lng.toFixed(3),at:f.at}:null,eta:f&&r.eta>now?r.eta:null})
  }
  const u=access(key)
  if(!u)return send(403,{})
  sweep()
  if(c.inbox?.bookingChat&&['quickPreview','quickApprove','quickVerify','quickInvoiceReview','quickInvoice'].includes(x.action))return c.inbox.bookingChat.action(x,u,day,send,()=>access(key))
  if(x.action==='getSignature'||x.action==='saveSignature')return signature(db,x,u,send)
  if(typeof x.action==='string'&&x.action.startsWith('hub'))return desk(x,u,day,send,()=>access(key))
  if(typeof x.action==='string'&&x.action.startsWith('ops'))return ops.handle(x,u,now,day,send)
  if(typeof x.action==='string'&&x.action.startsWith('writer')&&c.writer)return c.writer.action(x,u,send)
  if(['depositPreview','depositSend'].includes(x.action))return deposit(x,c,c.inbox.bookings,()=>access(key),send)
  if(['preview22','confirm22','requestPreview','requestApprove','requestClose','requestLoad'].includes(x.action))return confirm(x,u,day,send)
  if(x.action==='list'){
   const jobs=db.prepare("SELECT id,day,details,until,device,fix,eta,json_extract(notices,'$.signedForm.at') signedAt,json_extract(notices,'$.answers.at') answersAt,json_extract(notices,'$.answers.tip.status') tipStatus,json_remove(notices,'$.pdf','$.signedForm','$.answers') notices FROM trips WHERE day>=? ORDER BY day").all(day).map(r=>{
    const j=JSON.parse(r.details)
    const preview=j.events&&j.window?confirmation(j,day):j.message
    return {...j,tipStatus:r.tipStatus,canFlagAnswers:!!(u.admin&&j.questions?.mid&&!r.answersAt),preview,sign:formURL(j,r.id),signedAt:r.signedAt,questionsDraft:questions,
     canAsk:!!(u.admin&&j.phone==='__PRIVATE_OWNER_NUMBER__'&&j.confirmationMid&&!j.questions&&j.confirmationStatus!=='failed'),...reviewWindow(r,j,now),canRepair:!!u.admin,checklist:checks(j.inventory),
     locations:j.events?.map(e=>e.address?full(e.address+', '+e.location):e.location),external:c.writer?.status(r.id),done:!!one("SELECT id FROM work WHERE id=? AND json_extract(data,'$.done')=1",r.id),test:armed.has(r.id),id:r.id,active:r.until>now,mine:r.device===key,fix:fresh(r,now),eta:r.eta,notices:JSON.parse(r.notices)}
   })
   return send(200,{jobs,day,calendarMoves:x.upcoming===true?c.sync?.upcoming?.(day,jobs):undefined,removals:c.writer?.removals?.()||[],driver:driver(u),pending:(c.inbox?.bookings?.count()||0)+(c.inbox?.answerReviews?.().length||0)})
  }
  if(x.action==='book'){
   const j={}
   for(const k of ['name','phone','from','to','van','driver','day','start','drop','end','crew','tier','sign','items']){
    if(typeof x[k]!=='string'||x[k].length>300||/[\r\n]/.test(x[k]))return error('Check the booking fields.')
    j[k]=x[k].trim()
   }
   if(!j.name||!j.from||!j.to||!/^\d{4}-\d\d-\d\d$/.test(j.day)||!Number.isFinite(Date.parse(j.day))||new Date(j.day).toISOString().slice(0,10)!==j.day||j.day<day||!['__PRIVATE_LABEL_1__','__PRIVATE_LABEL_0__'].includes(j.driver)||!['Transit','Luton'].includes(j.van)||!['Standard','Affordable','Hourly'].includes(j.tier)||!/^\d$/.test(j.crew)||!/^\+?[1-9]\d{7,14}$/.test(j.phone)||!x.verified)return error('Check customer, date, international number and booking verification.')
   if(![j.start,j.drop,j.end].every(t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t))||!(j.start<j.drop&&j.drop<j.end))return error('Choose increasing times on the same day.')
   if([j.sign,j.items].some(url=>url&&!/^https:\/\/[^\s]+$/i.test(url)))return error('Use secure links.')
   const cal=c.sync?.view()
   if(cal?.fresh&&cal.busy.some(([van,a,b])=>j.van===van&&a<j.day+'T'+j.end&&b>j.day+'T'+j.start))return error('Google Calendar shows this van is busy. Check the existing event.')
   for(const {details} of db.prepare('SELECT details FROM trips WHERE day=?').all(j.day)){
    const p=JSON.parse(details)
    if((p.driver===j.driver||p.van===j.van)&&p.start<j.end&&p.end>j.start)return error('This driver or van already has an overlapping move in the app.')
   }
   j.by=u.name
   run("INSERT INTO trips(id,day,details,until,notices) VALUES(?,?,?,0,'{}')",token(),j.day,JSON.stringify(j))
   ops.close(j.phone,'Booked')
   return send(201,{})
  }
  if(typeof x.id!=='string')return error('Select a job.')
  const r=one('SELECT * FROM trips WHERE id=?',x.id)
  if(!r)return send(404,{})
  const j=JSON.parse(r.details)
  if(x.action==='flagAnswers'){
   if(!u.admin||!u.name||x.approved!==true||!j.requestId||!j.questions?.mid||j.invoice!==x.invoice||r.day<day||!one("SELECT id FROM work WHERE id=? AND json_extract(data,'$.done')=0",r.id))return error('Check the booking first.')
   const a={at:now,items:[],manualBy:u.name}
   const saved=run("UPDATE trips SET notices=json_set(notices,'$.answers',json(?)) WHERE id=? AND json_extract(notices,'$.answers') IS NULL",JSON.stringify(a),r.id)
   return saved.changes?send(200,{ok:true}):error('Already in Reviews or previously handled.')
  }
  if(x.action==='approveAnswers'){
   const token=c.quoteToken?.()||c.replyToken?.()||c.WA_PILOT_TOKEN
   if(!x.manual&&!token)return error('Check WhatsApp access.')
   try{
    const message=await approveAnswers(db,x,u,c.inbox?.windowTicket,async(to,body)=>{
     const data=await (c.testPost||post)('https://graph.facebook.com/v27.0/__PRIVATE_PHONE_ID__/messages',token,{messaging_product:'whatsapp',recipient_type:'individual',to,type:'text',text:{body}})
     const mid=data?.messages?.[0]?.id
     if(mid)c.inbox.own(mid)
     return mid
    })
    return send(200,{message})
   }catch{return error('Check the latest answers, delivery and reply window in Reviews.')}
  }
  if(x.action==='askMoveQuestions'){
   if(!u.admin||!u.name||x.approved!==true||j.phone!=='__PRIVATE_OWNER_NUMBER__'||j.day<day||!j.requestId||j.invoice!==x.invoice||!c.inbox?.windowTicket?.(j)||!one("SELECT id FROM work WHERE id=? AND json_extract(data,'$.done')=0",r.id))return error('Check the private chat and booking first.')
   const credential=c.quoteToken?.()||c.replyToken?.()||c.WA_PILOT_TOKEN
   if(!credential)return error('Check WhatsApp access.')
   const accepted=await sendQuestions(db,r.id,u.name,async body=>{
    const data=await (c.testPost||post)('https://graph.facebook.com/v27.0/__PRIVATE_PHONE_ID__/messages',credential,{messaging_product:'whatsapp',recipient_type:'individual',to:j.phone,type:'text',text:{body}})
    const mid=data?.messages?.[0]?.id
    if(mid)c.inbox.own(mid)
    return mid
   })
   return accepted?send(200,{ok:true}):error('Check delivery in WhatsApp. Repeat sending blocked.')
  }
  if(x.action==='approveWindow'){
   const {windowDraft:body,windowProof}=reviewWindow(r,j,Date.now())
   if(!u.name||x.approved!==true||!windowProof||x.proof!==windowProof)return send(409,{message:'Review the latest booking, chat and WhatsApp reply window in Moves.'})
   const token=c.quoteToken?.()||c.replyToken?.()||c.WA_PILOT_TOKEN
   if(!token)return error('Check WhatsApp access.')
   const mark={by:u.name,at:Date.now(),status:'pending',window:j.window}
   const claim=run("UPDATE trips SET notices=json_set(notices,'$.windowSend',json(?)) WHERE id=? AND details=? AND json_extract(notices,'$.windowSend') IS NULL",JSON.stringify(mark),r.id,r.details)
   if(!claim.changes)return send(409,{message:'Already submitted. Check WhatsApp.'})
   try{
    const data=await (c.testPost||post)('https://graph.facebook.com/v27.0/__PRIVATE_PHONE_ID__/messages',token,{messaging_product:'whatsapp',recipient_type:'individual',to:j.phone,type:'text',text:{body}})
    const mid=data?.messages?.[0]?.id
    if(!mid)throw Error()
    run("UPDATE trips SET notices=json_set(notices,'$.windowSend.mid',?,'$.windowSend.status','accepted') WHERE id=?",mid,r.id)
    c.inbox.own(mid)
    return send(200,{message:'WhatsApp accepted the collection update. Check Moves for delivery.'})
   }catch{
    run("UPDATE trips SET notices=json_set(notices,'$.windowSend.status','unconfirmed') WHERE id=? AND json_extract(notices,'$.windowSend.status')='pending'",r.id)
    return send(409,{message:'Delivery uncertain. Check WhatsApp before following up.'})
   }
  }
  if(x.action==='tick'){
   if(!u.name||r.day<day||typeof x.checked!=='boolean'||!Number.isInteger(x.index)||checks(j.inventory)[x.index]!==x.label||!x.label)return send(409,{})
   if(one("SELECT id FROM work WHERE id=? AND json_extract(data,'$.done')=1",r.id))return error('Job completed.')
   run("UPDATE trips SET notices=json_set(notices,?,?) WHERE id=?",'$.ticks.i'+x.index,Number(x.checked),r.id)
   return send(200,{ok:true})
  }
  if(x.action==='stop'){armed.delete(r.id);stop(r.id);return send(200,{})}
  if((c.writer||j.events)&&x.action==='remove')return error('Refresh Team and use Delete job to review linked records.')
  if(x.action==='remove'&&(u.admin||j.by===u.name)){run('DELETE FROM trips WHERE id=?',r.id);return send(200,{})}
  if(one("SELECT id FROM work WHERE id=? AND json_extract(data,'$.done')=1",r.id))return error('Job completed.')
  if(r.day!==day)return error('Available on moving day only.')
  if(x.action==='sent'&&[3,30].includes(x.minutes)){
   const marks=JSON.parse(r.notices)
   if(marks[x.minutes])return error('Already recorded.')
   marks[x.minutes]={by:u.name,at:now}
   run('UPDATE trips SET notices=? WHERE id=?',JSON.stringify(marks),r.id)
   return send(200,{})
  }
  if(j.driver!==driver(u))return send(403,{})
  if(x.action==='start'&&x.consent===true){
   if(r.until>now)return error('Stop the existing session first.')
   if(db.prepare('SELECT details FROM trips WHERE until>?').all(now).some(a=>JSON.parse(a.details).driver===j.driver))return error('End your other active trip first.')
   armed.delete(r.id)
   run('UPDATE trips SET device=?,until=? WHERE id=?',key,now+4*3600000,r.id)
   return send(200,{})
  }
  if(r.device!==key||r.until<=now)return send(403,{})
  if(x.action==='arrivalTest'&&u.admin&&j.phone.replace('+','')==='__PRIVATE_OWNER_NUMBER__'){
 if(x.arm===true)armed.add(r.id);else armed.delete(r.id)
 return send(200,{})
 }
 if(x.action==='share'&&x.consent===true&&fresh(r,now)){
   const secret=token()
   run('UPDATE trips SET share=? WHERE id=?',hash(secret),r.id)
   return send(200,{token:secret})
  }
  if(x.action==='eta'&&Number.isInteger(x.minutes)&&x.minutes>=1&&x.minutes<=240){
   run('UPDATE trips SET eta=? WHERE id=?',now+60000*x.minutes,r.id);return send(200,{})
  }
  if(x.action==='fix'&&Number.isFinite(x.lat)&&Number.isFinite(x.lng)&&Math.abs(x.lat)<=90&&Math.abs(x.lng)<=180&&Number.isFinite(x.at)&&Math.abs(now-x.at)<60000){
   run('UPDATE trips SET fix=? WHERE id=?',JSON.stringify({lat:x.lat,lng:x.lng,at:x.at}),r.id);return send(200,{})
  }
  return error('Check the current job and your GPS signal.')
 }
}
