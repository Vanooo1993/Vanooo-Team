import {randomUUID} from 'node:crypto'
const phone=s=>String(s).replace(/^\+/,'')
export function reminder(r,now,day){
 if(r.closed||r.final||r.day<day)return 0
 const hours=(now-r.sent)/3600000
 return hours>=72?72:hours>=24&&!r.first?24:0
}
export function operations(db){
 db.exec(`CREATE TABLE IF NOT EXISTS work(id TEXT PRIMARY KEY, rev INTEGER, data TEXT);
 CREATE TABLE IF NOT EXISTS leads(id TEXT PRIMARY KEY,data TEXT);`)
 const run=(s,...a)=>db.prepare(s).run(...a)
 const all=t=>db.prepare('SELECT * FROM '+t).all().map(r=>({...JSON.parse(r.data),id:r.id,rev:r.rev}))
 const get=id=>db.prepare('SELECT * FROM trips WHERE id=?').get(id)
 const close=(p,why)=>{for(const r of all('leads'))if(r.phone===phone(p)&&!r.closed)run('UPDATE leads SET data=? WHERE id=?',JSON.stringify({...r,closed:why}),r.id)}
 return {close,handle(x,u,now,day,send){
 const err=message=>send(400,{message}),ok=()=>send(200,{})
 const stamp={at:now,by:u.name}
 if(x.action==='opsList'){
 const leads=all('leads').map(r=>({...r,due:reminder(r,now,day)}))
 const jobs=db.prepare('SELECT id,details FROM trips ORDER BY day DESC').all().map(r=>({...JSON.parse(r.details),id:r.id}))
 return send(200,{jobs,work:all('work'),leads,day,admin:!!u.admin})
 }
 if(x.action==='opsLead'){
 if(typeof x.name!=='string'||!x.name.trim()||x.name.length>90||typeof x.phone!=='string'||!/^\+?[1-9]\d{7,14}$/.test(x.phone)||typeof x.day!=='string'||!/^\d{4}-\d\d-\d\d$/.test(x.day)||!Number.isFinite(Date.parse(x.day))||new Date(x.day).toISOString().slice(0,10)!==x.day||x.day<day||!Number.isSafeInteger(x.sent)||x.sent>now||x.sent<now-365*86400000||x.checked!==true)return err('Check delivery time, customer, phone and move date.')
 if(db.prepare('SELECT details FROM trips WHERE day=?').all(x.day).some(j=>phone(JSON.parse(j.details).phone)===phone(x.phone)))return err('Already booked on that date.')
 close(x.phone,'Replaced by current quote')
 run('INSERT INTO leads VALUES(?,?)',randomUUID(),JSON.stringify({name:x.name.trim(),phone:phone(x.phone),day:x.day,sent:x.sent,...stamp}))
 return ok()
 }
 if(typeof x.id!=='string')return err('Select a record.')
 if(x.action==='opsMark'){
 const r=all('leads').find(r=>r.id===x.id)
 if(!r||r.closed)return err('Reminder closed. Refresh the list.')
 if(x.mark==='close')r.closed='Stopped by '+u.name
 else if(x.mark&&x.mark===reminder(r,now,day))r[x.mark===24?'first':'final']=stamp
 else return err('Reminder no longer due. Refresh the list.')
 run('UPDATE leads SET data=? WHERE id=?',JSON.stringify(r),r.id)
 return ok()
 }
 if(x.action!=='opsSave')return err('Unknown action.')
 const row=get(x.id),old=all('work').find(r=>r.id===x.id)
 if(!row&&!old||x.rev!==(old?.rev||0))return err('Job changed. Reload before editing.')
 const {name,day:date,van,tier,phone:p,sign}=row?JSON.parse(row.details):old
 const {invoice,total,deposit,paid,signed,done,form}=x
 const saved=row?.notices&&JSON.parse(row.notices).signedForm
 if(saved&&old&&(!signed||form!==old.form))return err('Keep the signed Team form with this move.')
 if(!saved&&signed&&form?.includes('/control/moves#sign-'))return err('Collect the customer signature in Moves first.')
 if(typeof invoice!=='string'||invoice.length>80||typeof form!=='string'||form.length>300||form&&!/^https:\/\/[^\s]+$/i.test(form)||typeof signed!=='boolean'||typeof done!=='boolean'||signed&&!form||done&&(date>day||!signed))return err('Check the secure form link and signature. Completion requires a signed form on or after move day.')
 if(![total,deposit,paid].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=100000000)||deposit>total||paid>total||(!total&&invoice)||total&&!invoice.trim())return err('Check invoice reference, total, deposit and cumulative payments.')
 if(invoice&&all('work').some(w=>w.id!==x.id&&w.invoice.toLowerCase()===invoice.trim().toLowerCase()))return err('Invoice already recorded. For two vans record the price once.')
 const record={name,day:date,van,tier,phone:p,invoice:invoice.trim(),total,deposit,paid,form,signed,done,...stamp,history:[...(old?.history||[]),{invoice,total,deposit,paid,signed,done,...stamp}]}
 if(old?.signedAt)record.signedAt=old.signedAt
 if(old&&(old.paid>paid||old.total&&old.total!==total||old.done&&!done||old.signed&&!signed)&&!u.admin)return err('Ask the owner to correct verified records.')
 db.exec('BEGIN IMMEDIATE')
 try{
 const changed=old?run('UPDATE work SET rev=rev+1,data=? WHERE id=? AND rev=?',JSON.stringify(record),x.id,x.rev):run('INSERT OR IGNORE INTO work VALUES(?,1,?)',x.id,JSON.stringify(record))
 if(!changed.changes){db.exec('ROLLBACK');return err('Job changed. Reload before editing.')}
 if(done)run('UPDATE trips SET share=NULL,until=0,fix=NULL,device=NULL,eta=NULL WHERE id=?',x.id)
 db.exec('COMMIT')
 }catch(e){db.exec('ROLLBACK');throw e}
 return ok()
 }}
}
