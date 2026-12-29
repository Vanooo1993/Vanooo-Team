import {audioFormat,voiceErrors} from './voice.js'
import {render,previewError,fields,clean} from './quotation.js'
import {createHash,randomBytes} from 'node:crypto'
import {number} from './commands.js'
const digest=b=>createHash('sha256').update(b).digest('hex')
import {affordableTotal} from './quote-totals.js'
const validAmount=s=>typeof s==='string'&&/^[1-9]\d{0,5}(?:\.\d{1,2})?$/.test(s)
export function reviews({db,get,run,tx,ownerBrowser,owner,role,team,seed,notify,services}){
 db.exec(`CREATE TABLE IF NOT EXISTS quotes(
 id TEXT PRIMARY KEY, recipient TEXT, title TEXT, created INTEGER, state TEXT,
 total1 TEXT,total2 TEXT, standard BLOB,affordable BLOB,h1 TEXT,h2 TEXT,
 reviewer TEXT, reviewed INTEGER,reason TEXT);
 CREATE TABLE IF NOT EXISTS notices(id TEXT PRIMARY KEY,summary TEXT); CREATE TABLE IF NOT EXISTS viewed(id TEXT,op TEXT,kind TEXT,PRIMARY KEY(id,op,kind));`)
 db.exec('CREATE TABLE IF NOT EXISTS previewViews(token TEXT, kind TEXT, PRIMARY KEY(token,kind))')
 db.exec('CREATE TABLE IF NOT EXISTS draftContent(token TEXT PRIMARY KEY,content TEXT)')
 const active=new Set(),recent=new Map()
 const allowed=n=>n===owner&&n==='__PRIVATE_OWNER_NUMBER__'
 db.exec('CREATE TABLE IF NOT EXISTS previews(token TEXT PRIMARY KEY,parent TEXT,op TEXT,original TEXT,expires INTEGER,total1 TEXT,total2 TEXT,standard BLOB,affordable BLOB,summary TEXT); CREATE TABLE IF NOT EXISTS dispatch(id TEXT,kind TEXT,mid TEXT,actor TEXT,PRIMARY KEY(id,kind));')
 function add({recipient,title,total1='',total2='',standard,affordable},parent,original,after){
  const n=number(recipient)
  if(!n||n==='__PRIVATE_BUSINESS_NUMBER__'||role(n)==='staff'||typeof title!=='string'||!title.trim()||title.length>100)return
  if(total1!==''&&!validAmount(total1)||total2!==''&&!validAmount(total2)||!parent&&!!total1!==!!total2)return
  if(![standard,affordable].every(b=>Buffer.isBuffer(b)&&b.length<=4000000&&b.subarray(0,5).toString()==='%PDF-'&&b.subarray(-1024).includes('%%EOF')))return
  const h1=digest(standard),h2=digest(affordable)
  if(h1===h2||!parent&&total1&&get("SELECT id FROM quotes WHERE total1='' AND (h1 IN (?,?) OR h2 IN (?,?))",h1,h2,h1,h2))return
  const id=randomBytes(10).toString('hex'),now=Date.now()
  return tx(()=>{
   if(get("SELECT id FROM quotes WHERE recipient=? AND state='Sending'",n))return
   if(parent&&!get('SELECT id FROM quotes WHERE id=? AND recipient=? AND state=?',parent,n,original))return
   run("UPDATE quotes SET state='Replaced',standard=NULL,affordable=NULL WHERE recipient=? AND state!='Replaced'",n)
   run("INSERT INTO quotes VALUES(?,?,?,?,'Review requested',?,?,?,?,?,?,NULL,NULL,NULL)",id,n,title.trim(),now,total1,total2,standard,affordable,h1,h2)
   if(after)after(id)
   return id
  })
 }
 function access(k){
  const b=get('SELECT * FROM bindings WHERE k=?',k)
  if(!b||!get('SELECT k FROM sessions WHERE k=? AND approved=1 AND until>?',k,Date.now()))return
  if(ownerBrowser(k)||b.name==="__PRIVATE_LABEL_1__"&&!get("SELECT k FROM operators WHERE k=?",b.op))return {...b,admin:true}
  if(Object.values(team||{}).includes(b.name)&&get('SELECT k FROM operators WHERE k=?',b.op))return b
 }
 function privateDraft(r,b){
  const v=get('SELECT token,total1,total2,summary,expires FROM previews WHERE parent=? AND original=? AND op=? AND expires>?',r.id,r.state,b.op,Date.now())
  if(!v)return
  const row=get('SELECT content FROM draftContent WHERE token=?',v.token)
  return row?{...v,documents:JSON.parse(row.content)}:v
 }
 function list(k){
  const b=access(k)
  if(!b)return []
  return db.prepare("SELECT id,recipient,title,created,state,total1,total2,reviewer,reviewed,reason,(SELECT summary FROM notices WHERE notices.id=quotes.id) AS alerts FROM quotes WHERE state!='Replaced' ORDER BY created DESC").all().map(r=>({...r,sendAllowed:allowed(r.recipient),draft:privateDraft(r,b)}))
 }
 function alertTeam(id){
   if(id&&notify){
    const recipients=[owner,...Object.keys(team||{}).filter(n=>role(n)==='staff')]
    run('INSERT INTO notices VALUES(?,?)',id,'Requesting WhatsApp alerts…')
    Promise.allSettled(recipients.map(async n=>{
     if(!role(n))throw Error('removed')
     return notify(n,id.slice(0,8))
    })).then(results=>{
     const ok=results.filter(x=>x.status==='fulfilled'&&x.value).length
     run('UPDATE notices SET summary=? WHERE id=?','WhatsApp accepted '+ok+' of '+recipients.length+' alerts. Confirm receipt separately.',id)
    }).catch(()=>{})
   }
 }
 async function handle(req,res,path,k,send){
  const b=access(k)
  if(!b)return send(403,{})
  if(path==='/control/reviews/new'){
   
   const parts=[];let size=0
   for await(const part of req){size+=part.length;if(size>8100000)return send(413,{});parts.push(part)}
   if(!access(k))return send(403,{})
   const buf=Buffer.concat(parts),p=buf.indexOf(10)
   if(p<0||p>1500)return send(400,{})
   const meta=JSON.parse(buf.subarray(0,p))
   if(!Number.isInteger(meta.size)||meta.size<=0||meta.size>4000000)return send(400,{})
   const id=add({...meta,standard:buf.subarray(p+1,p+1+meta.size),affordable:buf.subarray(p+1+meta.size)})
   alertTeam(id)
   return send(id?201:400,{id})
  }
  const m=path.match(/^\/control\/reviews\/([a-f0-9]{20})\/(standard|affordable|approve|check|return|withdraw|edit|voice|preview1|preview2|publish|acceptpreview|send)$/)
  if(!m)return send(404,{})
  const [,id,a]=m
  const source=()=>get("SELECT * FROM quotes WHERE id=? AND state IN ('Review requested','Changes requested','Checked · prices needed','Approved for sending')",id)
  const err=(status,error)=>send(status,{error})
  const valid=r=>r&&r.standard&&r.affordable&&digest(r.standard)===r.h1&&digest(r.affordable)===r.h2
  if(a==='send'){
   const r=source()
   if(!valid(r)||r.state!=='Approved for sending'||!validAmount(r.total1)||!validAmount(r.total2)||!r.reviewer)return send(409,{})
   if(get('SELECT token FROM previews WHERE parent=? AND op=? AND expires>?',id,b.op,Date.now()))return err(409,'A newer preview is waiting. Review that version before sending.')
   if(!allowed(r.recipient))return err(403,'Customer sending is locked during the personal pilot.')
   if(!run("UPDATE quotes SET state='Sending',reason=? WHERE id=? AND state='Approved for sending'",'Started by '+b.name,id).changes)return send(409,{})
   let attempted=false,count=0
   try{
    const files=[]
    for(const kind of ['Standard','Affordable']){
     const media=await services.upload(r[kind.toLowerCase()],kind)
     if(!media)throw Error()
     files.push({media,kind})
    }
    for(const {media,kind} of files){
     if(!access(k)||!allowed(r.recipient)||!get("SELECT id FROM quotes WHERE id=? AND state='Sending'",id))throw Error()
     attempted=true
     const mid=await services.send(r.recipient,media,kind)
     if(!mid)throw Error()
     run('INSERT INTO dispatch VALUES(?,?,?,?)',id,kind,mid,b.name)
     count++
    }
    run("UPDATE quotes SET state='Accepted by WhatsApp',reason=? WHERE id=?",'Both PDFs submitted by '+b.name+'. Confirm delivery in WhatsApp.',id)
    return send(200,{message:'WhatsApp accepted both PDFs. Check delivery in the chat.'})
   }catch{
    const reason=!attempted?'PDF upload failed. Nothing sent. Try again.':(count?'Standard accepted. Check Affordable':'Check both documents')+' in WhatsApp before any further sending. Automatic retries blocked.'
    run('UPDATE quotes SET state=?,reason=? WHERE id=?',attempted?'Check delivery':'Approved for sending',reason,id)
    return err(502,reason)
   }
  }
  if(['edit','voice','publish','acceptpreview','preview1','preview2'].includes(a)){
   const r=source()
   if(!valid(r))return send(409,{})
   const parts=[];let size=0
   for await(const part of req){size+=part.length;if(size>(a==='voice'?5000000:14000))return err(413,'Shorten your recording or instructions.');parts.push(part)}
   if(!access(k))return send(403,{})
   const buf=Buffer.concat(parts)
   run('DELETE FROM previews WHERE expires<=?',Date.now())
   run('DELETE FROM previewViews WHERE token NOT IN (SELECT token FROM previews)')
   run('DELETE FROM draftContent WHERE token NOT IN (SELECT token FROM previews)')
   if(a.startsWith('preview')||a==='publish'||a==='acceptpreview'){
    const v=get('SELECT * FROM previews WHERE token=? AND parent=? AND op=? AND expires>?',buf.toString(),id,b.op,Date.now())
    if(!v||source()?.state!==v.original)return err(409,'Preview expired or quote changed. Refresh and edit again.')
    if(a.startsWith('preview')){
     run('INSERT OR IGNORE INTO previewViews VALUES(?,?)',v.token,a)
     res.writeHead(200,{'Content-Type':'application/pdf','Cache-Control':'private, no-store','Content-Disposition':'inline; filename="'+(a==='preview1'?'Standard':'Affordable')+'-preview.pdf"'})
     return res.end(Buffer.from(a==='preview1'?v.standard:v.affordable))
    }
    const approve=a==='acceptpreview'
    if(approve&&(!validAmount(v.total1)||!validAmount(v.total2)||get('SELECT count(*) AS n FROM previewViews WHERE token=?',v.token).n!==2))return err(409,'Open both revised quotations and check both prices before approval.')
    const next=add({recipient:r.recipient,title:r.title,total1:v.total1,total2:v.total2,standard:Buffer.from(v.standard),affordable:Buffer.from(v.affordable)},id,v.original,next=>{
     run('UPDATE quotes SET reason=? WHERE id=?','Revised by '+b.name+' · '+v.summary,next)
     run('DELETE FROM draftContent WHERE token IN (SELECT token FROM previews WHERE parent=?)',id)
     run('DELETE FROM previews WHERE parent=?',id)
     if(approve){
      for(const tier of ['standard','affordable'])run('INSERT INTO viewed VALUES(?,?,?)',next,b.op,tier)
      run("UPDATE quotes SET state='Approved for sending',reviewer=?,reviewed=? WHERE id=?",b.name,Date.now(),next)
     }
    })
    if(!next)return send(409,{})
    if(approve)return send(201,{id:next,message:'Revised pair approved. Nothing has been sent.'})
    alertTeam(next)
    return send(201,{id:next,message:'New version saved for fresh review. No customer message sent.'})
   }
   if(active.has(b.op)||active.size>=3)return err(429,'An edit is already processing. Please wait.')
   const type=audioFormat(buf,req.headers['content-type'])
   if(a==='voice'&&(!size||!['audio/mp4','audio/webm','audio/ogg','audio/wav','audio/mpeg'].includes(type)))return err(400,'Use a shorter audio recording or type your changes.')
   let input
   if(a==='edit'){
    input=JSON.parse(buf)
    if(!['both','standard','affordable'].includes(input.scope)||typeof input.note!=='string'||!input.note.trim()||input.note.length>2500)return err(400,'Enter up to 2,500 characters.')
   }
   const times=(recent.get(b.op)||[]).filter(t=>Date.now()-t<60000)
   if(times.length>=6)return err(429,'Please wait a minute before using AI again.')
   recent.set(b.op,[...times,Date.now()])
   active.add(b.op)
   try{
    if(a==='voice'){
     const text=await services.voice(buf,type)
     if(!text?.trim()||!access(k))throw Error()
     return send(200,{text})
    }
    let base=r
    if(input.previous){
     const prior=get('SELECT * FROM previews WHERE token=? AND parent=? AND op=? AND original=? AND expires>?',input.previous,id,b.op,r.state,Date.now())
     if(!prior)return err(409,'The previous draft expired. Reopen Reviews to start from the saved version.')
     base={...r,standard:prior.standard,affordable:prior.affordable,total1:prior.total1,total2:prior.total2}
    }
    const result=await services.edit(base,input)
    if(!access(k)||source()?.state!==r.state)return send(409,{})
    if(result.issue)return err(422,result.issue.slice(0,500))
    const files=[],prices=[],documents=[]
    const linked=input.scope!=='affordable'&&result.standard?.total&&Number(result.standard.total)!==Number(base.total1)
    const mileages=[result.standard,result.affordable].filter(Boolean).map(doc=>doc.roundTripMiles).filter(Boolean)
    const miles=Number(mileages[0])
    if(!miles||mileages.some(n=>!/^\d{1,4}(?:\.\d{1,2})?$/.test(n)||Number(n)!==miles))return err(422,'Please include the full home-to-home journey distance in miles in your edit.')
    for(const [i,kind] of ['standard','affordable'].entries()){
     const old=i?base.total2:base.total1
     if(!linked&&input.scope!=='both'&&input.scope!==kind){files.push(base[kind]);prices.push(old);documents.push(null);continue}
     const doc=result[kind],automatic=i===1&&linked
     const price=automatic?affordableTotal(prices[0]):doc.total
     if(price!==''&&!validAmount(price))return err(422,'State the total for each option in pounds.')
     if(!automatic&&Number(price)!==Number(old)&&price&&!input.note.replace(/,/g,'').match(/\d+(?:\.\d+)?/g)?.some(n=>Number(n)===Number(price)))return err(422,'Please type or dictate the exact price using digits for each option.')
     prices.push(price);files.push(render(i?'Affordable':'Standard',doc,price,{miles}))
     documents.push(Object.fromEntries(fields.map(f=>[f,clean(doc[f])]).filter(([,t])=>t)))
    }
    const token=randomBytes(20).toString('hex'),summary=linked?'Updated totals · Standard £'+prices[0]+' · Affordable £'+prices[1]+' (20% less). Review both PDFs.':result.summary.slice(0,600)
    const expires=Date.now()+1800000
    tx(()=>{
    run('DELETE FROM draftContent WHERE token IN (SELECT token FROM previews WHERE op=? AND parent=?)',b.op,id)
    run('DELETE FROM previews WHERE op=? AND parent=?',b.op,id)
    run('INSERT INTO previews VALUES(?,?,?,?,?,?,?,?,?,?)',token,id,b.op,r.state,expires,...prices,...files,summary)
    run('INSERT INTO draftContent VALUES(?,?)',token,JSON.stringify(documents))
    })
    return send(200,{token,prices,summary,expires,documents})
   }catch(e){return err(502,a==='voice'?(voiceErrors[e.message]||'Could not transcribe. Retry or use keyboard dictation.'):previewError(e))}
   finally{active.delete(b.op)}
  }
  if(['standard','affordable'].includes(a)){
   const r=get("SELECT * FROM quotes WHERE id=? AND state!='Replaced'",id)
   if(!r||!r[a]||digest(r[a])!==r[a==='standard'?'h1':'h2'])return send(409,{})
   run('INSERT OR IGNORE INTO viewed VALUES(?,?,?)',id,b.op,a)
   res.writeHead(200,{'Content-Type':'application/pdf','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Disposition':'attachment; filename="Vanooo-'+a+'-'+id+'.pdf"'})
   return res.end(Buffer.from(r[a]))
  }
  let reason=''
  if(a==='return'){
   for await(const part of req){reason+=part;if(reason.length>300)return send(400,{})}
   if(!reason.trim())return send(400,{})
  }
  const ok=tx(()=>{
   const who=access(k)
   if(!who)return false
   if(a==='withdraw')return who.admin&&run("UPDATE quotes SET state='Replaced',standard=NULL,affordable=NULL WHERE id=? AND state NOT IN ('Replaced','Sending','Accepted by WhatsApp','Check delivery')",id).changes
   const r=get("SELECT total1,total2 FROM quotes WHERE id=? AND state='Review requested'",id)
   if(!r)return false
   if(a!=='return'){
    if(get('SELECT count(*) AS n FROM viewed WHERE id=? AND op=?',id,b.op).n!==2)return false
    if((a==='approve')!==!!(r.total1&&r.total2))return false
   }
   const state=a==='approve'?'Approved for sending':a==='check'?'Checked · prices needed':'Changes requested'
   return run('UPDATE quotes SET state=?,reviewer=?,reviewed=?,reason=? WHERE id=?',state,who.name,Date.now(),reason,id).changes
  })
  return send(ok?200:409,{})
 }
 if(seed&&!get("SELECT k FROM migrations WHERE k='review-demo-january'")){
  const pair=seed()
  if(!get('SELECT id FROM quotes WHERE recipient=?',owner)&&!add({...pair,recipient:owner,title:'Personal test · 12 Jan 2027 · Norwich to Cambridge'}))throw Error('invalid pair')
  run("INSERT OR IGNORE INTO migrations VALUES('review-demo-january')")
 }
 return {add,list,handle,access}
}
