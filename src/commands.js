import {createHmac,randomInt} from 'node:crypto'

export function number(input){
 if(typeof input!=='string')return ''
 let n=input.trim()
 if(!/^\+?[0-9][0-9 ()-]*$/.test(n))return ''
 n=n.replace(/[ ()-]/g,'')
 if(n.startsWith('00'))n='+'+n.slice(2)
 if(/^07\d{9}$/.test(n))n='44'+n.slice(1)
 else if(n.startsWith('+'))n=n.slice(1)
 else if(!n.startsWith('44')&&!n.startsWith('963'))return ''
 if(n.startsWith('44')&&!/^44[1-9]\d{9}$/.test(n))return ''
 return /^[1-9]\d{7,14}$/.test(n)?n:''
}
export const trustedSeconds=365*86400
export function commandService({db,run,get,tx,claim,change,status,owner,secret,hash,team={},rememberContact}){
 const business='__PRIVATE_BUSINESS_NUMBER__'
 const key=n=>createHmac('sha256',secret||'unconfigured').update('wa-control-v1/'+n).digest('hex')
 db.exec(`CREATE TABLE IF NOT EXISTS operators (k TEXT PRIMARY KEY,tail TEXT,added INTEGER);
 CREATE TABLE IF NOT EXISTS pending_operator (k TEXT,tail TEXT,proof TEXT,expires INTEGER);
 CREATE TABLE IF NOT EXISTS recipients (k TEXT PRIMARY KEY,tail TEXT);
 CREATE TABLE IF NOT EXISTS ownersessions (k TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS aliases (alias TEXT PRIMARY KEY,target TEXT,tail TEXT);
 CREATE TABLE IF NOT EXISTS shared_cfg (k TEXT PRIMARY KEY,enabled INTEGER,changed INTEGER);
 INSERT OR IGNORE INTO shared_cfg VALUES('ownerchat',0,0);
 CREATE TABLE IF NOT EXISTS testonly(k TEXT PRIMARY KEY,op TEXT,name TEXT);
 CREATE TABLE IF NOT EXISTS bindings(k TEXT PRIMARY KEY,op TEXT,name TEXT);
 CREATE TABLE IF NOT EXISTS directory(k TEXT PRIMARY KEY,name TEXT,seen INTEGER);
 CREATE TABLE IF NOT EXISTS labels(alias TEXT PRIMARY KEY,name TEXT);
 CREATE TABLE IF NOT EXISTS migrations(k TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS removals (k TEXT PRIMARY KEY,at INTEGER);`)
 const scope=n=>n===owner?'chat':'recipient-'+key(n)
 const role=n=>n===owner?'owner':/^[1-9]\d{7,14}$/.test(n)&&get('SELECT k FROM operators WHERE k=?',key(n))?'staff':''
 const names=new Map(Object.entries(team).map(([n,name])=>[key(n),name]))
 const staff=()=>db.prepare('SELECT k,tail FROM operators ORDER BY added').all().map(r=>names.get(r.k)||'Staff •'+r.tail)
 if(names.size&&secret)tx(()=>{
  if(!run("INSERT OR IGNORE INTO migrations VALUES('staff-v1')").changes)return
  for(const n of Object.keys(team))if(!get('SELECT k FROM removals WHERE k=?',key(n)))
   run('INSERT OR IGNORE INTO operators VALUES(?,?,?)',key(n),n.slice(-4),Date.now())
 })
 const mido='__PRIVATE_MEMBER_5__'
 if(secret&&team[mido]==='__PRIVATE_LABEL_3__')tx(()=>{
  if(!run("INSERT OR IGNORE INTO migrations VALUES('staff-v2-mido')").changes)return
  if(!get('SELECT k FROM removals WHERE k=?',key(mido)))
   run('INSERT OR IGNORE INTO operators VALUES(?,?,?)',key(mido),mido.slice(-4),Date.now())
 })
 const isTester=n=>n===owner||(Object.hasOwn(team,n)&&role(n)==='staff')
 tx(()=>{
  for(const [n,name] of Object.entries(team)){
   if(!isTester(n)||n===owner)continue
   const k=scope(n)
   run('INSERT OR IGNORE INTO recipients VALUES(?,?)',k,n.slice(-4))
   run("INSERT OR IGNORE INTO gates VALUES (?,0,0,0,'Private staff test')",k)
   run("INSERT INTO directory VALUES(?,?,0) ON CONFLICT(k) DO UPDATE SET name=excluded.name",k,name+' · test')
  }
 })
 function track(n,name='',seen=0){
  if(!/^[1-9]\d{7,14}$/.test(n)||n===business||role(n))return
  const k=scope(n)
  run('INSERT OR IGNORE INTO recipients VALUES(?,?)',k,n.slice(-4))
  run("INSERT OR IGNORE INTO gates VALUES (?,0,0,0,'No individual pause')",k)
  const clean=typeof name==='string'?name.replace(/[\p{Cc}\p{Cf}]/gu,'').trim().slice(0,70):''
  run("INSERT INTO directory VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET seen=excluded.seen,name=coalesce(nullif(excluded.name,''),directory.name) WHERE excluded.seen>=directory.seen",k,clean,seen)
  if(!clean)rememberContact?.(n,k)
  return k
 }
 const ownerBrowser=k=>!!get('SELECT k FROM ownersessions WHERE k=?',k)
 // Ordinary owner-number pairing also proves the owner's identity. Only the
 // explicit OWNER pairing grants the separate global restart privilege.
 const canApproveStaff=k=>!!secret&&!!get('SELECT b.k FROM bindings b JOIN sessions s ON s.k=b.k WHERE b.k=? AND b.op=? AND s.approved=1 AND s.until>?',k,key(owner),Date.now())
 // Match the requesting browser and the independently verified, active staff number.
 // The owner cannot use this path to grant owner, guest or unregistered access.
 const deviceTag=n=>'device:'+key('request:'+n)+':'
 const deviceProof=(n,code)=>deviceTag(n)+key('approval:'+n+':'+code)
 function waitingStaff(k){
  if(!canApproveStaff(k))return
  const now=Date.now()
  const pending=db.prepare("SELECT code FROM sessions WHERE approved=0 AND until>? AND code LIKE 'device:%'").all(now)
  return Object.entries(team).filter(([n])=>role(n)==='staff'&&pending.some(r=>r.code.startsWith(deviceTag(n)))).map(([phone,name])=>({phone,name}))
 }
 function approveStaffDeviceInTransaction(n,code){
  if(!secret||!n||!(/^(?:[0-9]{8}|[A-F0-9]{16})$/).test(code)||n===owner||!isTester(n)||role(n)!=='staff')return false
  const now=Date.now()
  const device=get('SELECT k FROM sessions WHERE code=? AND approved=0 AND until>?',code.length===8?deviceProof(n,code):hash('staff:'+n+':'+code),now)
  if(!device)return false
  run('UPDATE sessions SET approved=1,code=NULL,until=? WHERE k=?',now+trustedSeconds*1000,device.k)
  run('INSERT INTO bindings VALUES(?,?,?)',device.k,key(n),team[n])
  return true
 }
 const approveStaffDevice=(n,code)=>tx(()=>approveStaffDeviceInTransaction(n,code))

 const help='AI OFF __PRIVATE_LABEL_11__ · AI ON __PRIVATE_LABEL_11__ · AI STATUS __PRIVATE_LABEL_11__ · AI LIST · AI OFF ALL · AI STATUS ALL. Use a UK number or +country code. Customer automation is managed in Team Chats.'
 const stale='No change. A newer or simultaneous action took priority. Wait a second, check STATUS and send a fresh command.'
 const only='Only the owner can do that.'
 const state=(k,n)=>{
  const all=status().all.paused
  if(k==='all')return 'Global GPT '+(all?'OFF':'ON')+'. Individual pauses are preserved. Customer replies also require the incoming customer switch.'
  const paused=get('SELECT paused FROM gates WHERE k=?',k)?.paused
  return 'Chat •'+n.slice(-4)+' · '+(paused?'OFF, human takeover':'No individual pause')+'. '+(all?'Global stop is active. ':'')+(isTester(n)?(paused||all?'GPT is paused.':'GPT is eligible for new test messages.'):(get("SELECT enabled FROM shared_cfg WHERE k='customer-inbound'")?.enabled?'New customer enquiries use the Team inbox.':'Incoming customer replies are off.'))
 }
 const sharedEnabled=()=>get("SELECT enabled FROM shared_cfg WHERE k='ownerchat'").enabled===1
 function command(text,m,shared=false){
  const who=shared?'shared':role(m.from)
  if(!who)return null
  const b=text.toUpperCase().replace(/\s+/g,' ').trim()
  const legacy=b.startsWith('AI ')
  let cmd=legacy?b.slice(3):b
  if(shared&&!legacy)return null
  cmd=cmd.replace(/^PAUSE(?= |$)/,'OFF').replace(/^(?:RESUME|ACTIVATE|REACTIVATE)(?= |$)/,'ON')
  if(!/^(?:OFF|ON|STATUS|LIST|HELP|NAME|UNNAME|SHARED|STOP ALL|RESUME ALL|STAFF|CONFIRM|LINK|REVOKE ALL)(?: |$)/.test(cmd))return null
  if(!legacy&&/^(ON|OFF) /.test(cmd)&&!/^((ON|OFF) (ALL|[+0-9 ()-]+))$/.test(cmd))return null
  return tx(()=>{
   if(!claim('cmd:'+m.id))return ''
   const now=Date.now(),at=Number(m.timestamp)*1000
   if(!Number.isFinite(at)||now-at>180000||at>now+30000)return ''
   if(m.context?.forwarded||m.context?.frequently_forwarded||text.length>120)return 'Ignored. Type a fresh command directly.'
   if(who==='staff'&&at<get('SELECT added FROM operators WHERE k=?',key(m.from)).added)return ''
   if(cmd==='SHARED ON'||cmd==='SHARED OFF'){
    if(who!=='owner'||!legacy)return only
    const isOn=cmd==='SHARED ON'
    if(isOn&&at<=get("SELECT changed FROM shared_cfg WHERE k='ownerchat'").changed)return stale
    run("UPDATE shared_cfg SET enabled=?,changed=? WHERE k='ownerchat'",+isOn,now)
    return isOn?'Shared control enabled in this chat. Company devices can send AI STATUS ALL here. Global restart stays owner-only.':'Shared control disabled in this personal thread.'
   }
   if(cmd.startsWith('NAME ')||cmd.startsWith('UNNAME ')){
    if(!legacy||who!=='owner')return only
    const remove=cmd.startsWith('UNNAME ')
    const [name,value,...rest]=cmd.slice(remove?7:5).split('=').map(s=>s.trim())
    if(!/^[\p{L}][\p{L} .'-]{1,39}$/u.test(name)||['ALL','ME','OWNER'].includes(name)||rest.length)return 'Use AI NAME Jane Smith = +number. Use a unique name.'
    const alias=key('alias:'+name)
    if(remove){if(value!==undefined)return 'Use AI UNNAME followed by a name.';run('DELETE FROM aliases WHERE alias=?',alias);run('DELETE FROM labels WHERE alias=?',alias);return 'Name removed. Pauses are unchanged.'}
    const n=number(value||'')
    if(!n||n===business)return 'Use AI NAME Jane Smith = +number.'
    if(get('SELECT alias FROM aliases WHERE alias=?',alias))return 'Name already used. Choose another unique name.'
    run('INSERT INTO aliases VALUES(?,?,?)',alias,scope(n),n.slice(-4))
    track(n)
    run('INSERT OR REPLACE INTO labels VALUES(?,?)',alias,name)
    return 'Name linked to •'+n.slice(-4)+'. Check with AI STATUS '+name+' before using it.'
   }
   if(cmd==='HELP')return help+(who==='owner'?' Owner only: AI ON ALL, AI NAME Jane Smith = +number, AI SHARED ON or AI SHARED OFF, AI STAFF ADD +number, AI STAFF REMOVE +number, AI STAFF LIST, AI LINK STAFF +number CODE (verify the employee first), AI REVOKE ALL.':'')
   if(/^(STAFF|CONFIRM|LINK|REVOKE)( |$)/.test(cmd)){
    if(who!=='owner'&&!(who==='staff'&&/^LINK [A-F0-9]{16}$/.test(cmd)))return only
    if(!legacy)return 'Owner commands must start with AI.'
    if(cmd==='REVOKE ALL'){
     run('DELETE FROM testonly');run('DELETE FROM bindings');run('DELETE FROM sessions');run('DELETE FROM ownersessions');run('DELETE FROM pending_operator')
     return 'All panel browsers signed out. WhatsApp staff access unchanged.'
    }
    if(cmd.startsWith('LINK STAFF ')){
     // Direct owner-only approval after independently verifying the employee.
     // The enclosing transaction consumes this exact device request once.
     if(who!=='owner'||shared||!secret)return only
     const pair=cmd.replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)&15)).match(/^LINK STAFF (.+) ([0-9]{8}|[A-F0-9]{16})$/)
     const n=pair&&number(pair[1])
     if(!pair||!n)return 'Use AI LINK STAFF +country-number CODE after verifying the employee.'
     if(now-at>120000||!approveStaffDeviceInTransaction(n,pair[2]))return 'Staff sign-in not approved. Check their authorised number and ask for a fresh code.'
     return 'Staff sign-in approved for •'+n.slice(-4)+'. Ask the employee to return to Team.'
    }
    const test=cmd.match(/^LINK TEST ([A-Z]+) ([A-F0-9]{16})$/)
    if(test){
     const n=Object.keys(team).find(n=>team[n].toUpperCase()===test[1])
     if(!n||role(n)!=='staff')return 'Use the active staff name from Team.'
     const device=get('SELECT k FROM sessions WHERE code=? AND approved=0 AND until>?',hash('test:'+test[2]),now)
     if(!device||now-at>120000)return 'Test request expired or invalid.'
     run('UPDATE sessions SET approved=2,code=NULL,until=? WHERE k=?',now+86400000,device.k)
     run('INSERT INTO testonly VALUES(?,?,?)',device.k,key(n),team[n])
     return team[n]+' can use AI Test only for 24 hours.'
    }
    const link=cmd.match(/^LINK (OWNER )?([A-F0-9]{16})$/)
    if(link){
     const s=get('SELECT k FROM sessions WHERE code=? AND approved=0 AND until>?',hash(link[2]),now)
     if(!s||now-at>120000)return 'Pairing expired or invalid. Request a new code.'
     run('UPDATE sessions SET approved=1,code=NULL,until=? WHERE k=?',now+trustedSeconds*1000,s.k)
     run('INSERT INTO bindings VALUES(?,?,?)',s.k,key(m.from),who==='owner'?'__PRIVATE_LABEL_1__':names.get(key(m.from))||'Staff •'+m.from.slice(-4))
     if(link[1])run('INSERT OR IGNORE INTO ownersessions VALUES(?)',s.k)
     return (link[1]?'Owner':'Staff')+' device authorised. Sign out on shared devices.'
    }
    if(cmd==='STAFF LIST'){
     const rows=db.prepare('SELECT tail FROM operators ORDER BY added').all()
     return 'Authorised staff: '+(rows.map(r=>'•'+r.tail).join(', ')||'none')+'. Owner access is separate.'
    }
    if(cmd.startsWith('CONFIRM ')){
     const item=get('SELECT * FROM pending_operator')
     run('DELETE FROM pending_operator')
     if(!item||item.expires<=now||item.proof!==key(cmd.slice(8)))return 'Approval invalid or expired. Start again with AI STAFF ADD.'
     run('INSERT OR IGNORE INTO operators VALUES(?,?,?)',item.k,item.tail,now)
     return 'Staff access granted to •'+item.tail+'. No global restart or admin rights.'
    }
    const admin=cmd.match(/^STAFF (ADD|REMOVE) (.+)$/)
    if(!admin)return 'Use AI STAFF ADD +number, AI STAFF REMOVE +number, or AI STAFF LIST.'
    const n=number(admin[2])
    if(!n||n===business||n===owner)return 'Invalid staff number. Use a different personal WhatsApp number.'
    const k=key(n),tail=n.slice(-4)
    if(admin[1]==='REMOVE'){
     run('DELETE FROM pending_operator WHERE k=?',k)
     run('INSERT OR REPLACE INTO removals VALUES(?,?)',k,now)
     run('DELETE FROM sessions WHERE k IN (SELECT k FROM testonly WHERE op=?)',k)
     run('DELETE FROM testonly WHERE op=?',k)
     run('DELETE FROM operators WHERE k=?',k)
     run('DELETE FROM sessions WHERE k IN (SELECT k FROM bindings WHERE op=?)',k)
     run('DELETE FROM bindings WHERE op=?',k)
     return 'WhatsApp command access removed for •'+tail+'. To sign out all paired browsers send AI REVOKE ALL.'
    }
    if(at<=(get('SELECT at FROM removals WHERE k=?',k)?.at||0))return stale
    if(role(n))return 'Already authorised.'
    if(get('SELECT count(*) AS n FROM operators').n>=50)return 'Staff limit reached.'
    const proof=String(randomInt(100000,1000000))
    run('DELETE FROM pending_operator')
    run('INSERT INTO pending_operator VALUES(?,?,?,?)',k,tail,key(proof),now+300000)
    return 'Grant chat control, LIST and emergency stop to +'+n+'? Check this number carefully. Within 5 minutes send AI CONFIRM '+proof+'. No access until confirmed.'
   }
   if(/^LIST(?: \d{1,4})?$/.test(cmd)){
    const p=Math.max(1,Number(cmd.split(' ')[1]||1))
    const rows=db.prepare("SELECT g.k,r.tail FROM gates g LEFT JOIN recipients r ON r.k=g.k WHERE g.k!='all' AND g.paused=1 ORDER BY g.changed DESC LIMIT 21 OFFSET ?").all((p-1)*20)
    return (status().all.paused?'Global stop active. ':'')+'Individual pauses: '+(rows.slice(0,20).map(r=>r.k==='chat'?'•__PRIVATE_LABEL_10__ (pilot)':'•'+r.tail).join(', ')||'none on this page')+'.'+(rows.length>20?' More: LIST '+(p+1):'')
   }
   if(cmd==='STOP ALL')cmd='OFF ALL'
   if(cmd==='RESUME ALL')cmd='ON ALL'
   if(['OFF','ON','STATUS'].includes(cmd)&&who==='owner')cmd+=' '+owner
   const match=cmd.match(/^(OFF|ON|STATUS) (.+)$/)
   if(!match)return help
   const action=match[1],all=match[2]==='ALL'
   const alias=(!all&&legacy)?get('SELECT target,tail FROM aliases WHERE alias=?',key('alias:'+match[2])):null
   const n=all?'':alias?(alias.target==='chat'?owner:alias.tail):number(match[2])
   if(!all&&(!n||n===business))return 'Invalid target. '+help
   if(all&&action==='ON'&&who!=='owner')return only
   const k=all?'all':alias?alias.target:scope(n)
   if(action==='STATUS')return state(k,n)
   if(!all&&!alias)track(n)
   if(!all&&n!==owner){
    run('INSERT OR IGNORE INTO recipients VALUES (?,?)',k,n.slice(-4))
    run("INSERT OR IGNORE INTO gates VALUES (?,0,0,0,'Private test')",k)
   }
   const current=get('SELECT rev,changed FROM gates WHERE k=?',k)
   if(action==='ON'&&at<=current.changed)return stale
   const reason=who==='owner'?'Owner WhatsApp':shared?'Shared business chat':names.get(key(m.from))||'Staff •'+m.from.slice(-4)
   change(k,action==='OFF',reason,current.rev)
   return state(k,n)
  })
 }
 return {track,staff,command,role,isTester,scope,ownerBrowser,sharedEnabled,approveStaffDevice,canApproveStaff,waitingStaff,deviceProof}
}
