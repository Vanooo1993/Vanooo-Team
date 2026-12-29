import {comparison} from './engine.js'

// Store only numeric move features. A repeated profile contributes once per crew.
// Keep the latest correction for each dated low, then select the cheapest date.
function profile(p,c){
 const x=p.inputs
 return JSON.stringify([p.m,p.t,x.fromFloor,x.toFloor,+x.fromLift,+x.toLift,
  x.beds,x.wardrobes,x.boxes,x.chests,x.bedsides,c.single?1:x.sofas,c.single?0:x.otherM3])
}
export function calendar(db,config){
 db.exec(`CREATE TABLE IF NOT EXISTS calendarChecks(
  id INTEGER PRIMARY KEY, profile TEXT, crew TEXT, pennies INTEGER, base INTEGER,
  day TEXT, checked INTEGER, synced INTEGER DEFAULT 0);
  CREATE INDEX IF NOT EXISTS calendarProfile ON calendarChecks(profile,crew,day)`)
 const last=db.prepare('SELECT * FROM calendarChecks WHERE profile=? AND crew=? ORDER BY id DESC LIMIT 1')
 const lows=`SELECT *,ROW_NUMBER() OVER (PARTITION BY profile,crew ORDER BY pennies,id DESC) AS rank
  FROM calendarChecks WHERE id IN (SELECT MAX(id) FROM calendarChecks GROUP BY profile,crew,day)`
 const recent=db.prepare('SELECT * FROM ('+lows+') WHERE rank=1 ORDER BY id DESC LIMIT 500')
 const best=db.prepare('SELECT * FROM calendarChecks WHERE id IN (SELECT MAX(id) FROM calendarChecks WHERE profile=? AND crew=? GROUP BY day) ORDER BY pennies,id DESC LIMIT 1')
 const compare=(p,move,rows=recent.all())=>{
  const c=comparison(p,move)
  if(!c)return null
  const key=profile(p,c),features=JSON.parse(key)
  for(const crew of ['one','two']){
   const exact=best.get(key,crew)
   if(exact){
    c.saved??={}
    c.saved[crew]={price:exact.pennies/100,day:exact.day,synced:!!exact.synced,issue:exact.synced?undefined:issue}
    continue
   }
   // Shrink sparse observations toward the original model. Never train on its adjusted output.
   let sum=0,count=0
   for(const r of rows){
    if(r.crew!==crew)continue
    const [m,t,...rest]=JSON.parse(r.profile)
    if(Math.abs(m-p.m)>15||Math.abs(t-p.t)>25||rest.some((v,i)=>v!==features[i+2]))continue
    sum+=Math.max(-.25,Math.min(.25,r.pennies/r.base-1))
    if(++count===10)break
   }
   if(count)c[crew]=Math.round(c[crew]*(1+sum/(count+3)))
  }
  c.amount=c.two
  return c
 }
 let syncing,issue='',nextTry=0
 const pending=db.prepare('SELECT 1 FROM calendarChecks WHERE synced=0 LIMIT 1')
 function retry(force=false){
  if(syncing)return syncing
  if((!force&&Date.now()<nextTry)||!pending.get())return
  nextTry=Date.now()+300000
  issue='Syncing'
  syncing=flush().then(()=>{issue=''}).catch(e=>{
   issue=String(e.message).startsWith('Notion ')?e.message:'Notion temporarily unavailable'
  }).finally(()=>{syncing=null})
  return syncing
 }
 async function flush(){
  if(!config.NOTION_KB_TOKEN)throw Error('Notion connection missing')
  const signal=AbortSignal.timeout(10000)
  const api=async(path,body)=>{
   const response=await (config.calendarFetch||fetch)('https://api.notion.com/v1/'+path,{
    method:body?'PATCH':'GET',headers:{Authorization:'Bearer '+config.NOTION_KB_TOKEN,'Notion-Version':'2026-12-01','Content-Type':'application/json'},
    redirect:'error',signal,body:body?JSON.stringify(body):undefined})
   if(!response.ok){
    if(response.status===403&&body)throw Error('Notion denied insert access (403)')
    if(response.status===404)throw Error('Notion page inaccessible (404)')
    throw Error('Notion '+(body?'write':'read')+' failed ('+Number(response.status)+')')
   }
   return response.json()
  }
  // Only write to the dedicated child page, never to the customer reply guide.
  let cursor='',page
  // A long parent can require many paginated reads. Try the guide's markdown first.
  const parent='__PRIVATE_PAGE__'
  const guide=await api('pages/'+parent+'/markdown')
  const link=guide.markdown?.match(/<page\s+url="https:\/\/(?:app\.|www\.)?notion\.(?:so|com)(?:\/p)?\/([a-f0-9-]{32,36})"[^>]*>\s*AnyVan calendar lows\s*<\/page>/i)
  if(link){
   const child=await api('pages/'+link[1])
   if(child.parent?.page_id?.replaceAll('-','')===parent.replaceAll('-','')&&child.properties?.title?.title?.map(t=>t.plain_text).join('')==='AnyVan calendar lows')page=child
  }
  if(!page)do{
   const data=await api('blocks/__PRIVATE_PAGE__/children?page_size=100'+cursor)
   page=data.results.find(b=>b.type==='child_page'&&b.child_page.title==='AnyVan calendar lows')
   cursor=data.has_more?'&start_cursor='+encodeURIComponent(data.next_cursor):''
  }while(!page&&cursor)
  if(!page||!/^[a-f0-9-]{32,36}$/i.test(page.id))throw Error('Notion calendar page missing')
  const rows=db.prepare('SELECT * FROM calendarChecks WHERE synced=0 ORDER BY id LIMIT 100').all()
  if(!rows.length)return
  const children=rows.map(r=>{
   const [m,t,f,g,l,h,...items]=JSON.parse(r.profile)
   const load=items.map((n,i)=>n?n+' '+['double beds','wardrobes','boxes','chests','bedsides','sofas','other m³'][i]:'').filter(Boolean).join(', ')
   const content='#'+r.id+' · '+new Date(r.checked).toISOString().slice(0,10)+' · '+(r.crew==='one'?'1 person':'2 people')+' · £'+(r.pennies/100).toFixed(2)+(r.day?' on '+r.day:'')+' · '+m+' mi, '+Number((t/60).toFixed(2))+' h · floors '+f+(l?' with lift':'')+' → '+g+(h?' with lift':'')+' · '+load
   return {object:'block',type:'paragraph',paragraph:{rich_text:[{type:'text',text:{content}}]}}
  })
  await api('blocks/'+page.id+'/children',{children})
  for(const r of rows)db.prepare('UPDATE calendarChecks SET synced=1 WHERE id=?').run(r.id)
 }
 async function save(p,move,{crew,prices,day=''}){
  const c=comparison(p,move)
  if(!c||!['one','two'].includes(crew)||!Array.isArray(prices)||!prices.length||prices.length>100||
   !prices.every(n=>Number.isSafeInteger(n)&&n>=100&&n<=1000000)||
   typeof day!=='string'||day&&(!/^\d{4}-\d\d-\d\d$/.test(day)||new Date(day).toISOString().slice(0,10)!==day))throw Error('price')
  const key=profile(p,c),low=Math.min(...prices),prev=last.get(key,crew)
  if(prev?.pennies!==low||prev.day!==day||Date.now()-prev.checked>86400000)
   db.prepare('INSERT INTO calendarChecks(profile,crew,pennies,base,day,checked) VALUES(?,?,?,?,?,?)').run(key,crew,low,c[crew]*100,day,Date.now())
  await retry(true)
  return {...compare(p,move),synced:!!last.get(key,crew).synced}
 }
 return {compare,save,recent,retry}
}
