import {existsSync} from 'node:fs'
import {knowledgeStatus} from './knowledge.js'

export function serviceStatus(c,sync,writer,db,copies){
 const calendar=sync.view(),credential=c.health?.().token,guide=knowledgeStatus().knowledge
 const connected=!!writer.connected()
 const signing=!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='trips'").get()
 const backup=copies?.status()
 const items=[
  ['WhatsApp access',['valid','quote-backup-verified'].includes(credential),credential==='quote-backup-verified'?'Backup verified':credential==='valid'?'Verified':'Check access'],
  ['Notion guide',guide==='ready',guide==='ready'?'Loaded':['checking','waiting'].includes(guide)?'Checking':'Check access'],
  ['AI access',!!c.OPENAI_API_KEY,c.OPENAI_API_KEY?'Configured':'Missing'],
  ['Calendar availability',!!calendar.fresh,calendar.fresh?'Current':'Refresh needed'],
  ['Google Calendar and Sheets',connected,connected?'Connected':'Check sync'],
  ['Team signature forms',signing,signing?'Available':'Check storage']
 ]
 if(c.productionStorage){
  const files=!!(c.TEAM_CORE&&c.TEAM_WASM&&existsSync(c.TEAM_CORE)&&existsSync(c.TEAM_WASM))
  items.push(['Video decoder',files,files?'Installed · clips up to 2 minutes':'Unavailable · review clips manually'])
 }
 if(backup)items.push(['Team database backup',!!backup.ok,backup.ok?'Checked':'Check backup'])
 return items
}

// A receipt only changes the exact confirmation sent to this phone. Never
// touch calendar approvals, quoted amounts, payments or an unrelated move.
export function confirmationReceipt(db,phone,mid,status){
 if(typeof mid!=='string'||!mid||typeof phone!=='string'||!/^\d{7,15}$/.test(phone)||!['sent','read','delivered','failed'].includes(status))return
 db.prepare(`UPDATE trips SET notices=json_set(notices,'$.windowSend.status',?)
 WHERE json_extract(notices,'$.windowSend.mid')=? AND json_extract(details,'$.phone')=?
 AND json_extract(notices,'$.windowSend.status') NOT IN ('read','failed')
 AND (json_extract(notices,'$.windowSend.status')!='delivered' OR ?='read')`).run(status,mid,phone,status)
 db.prepare(`UPDATE trips SET details=json_set(details,'$.questions.status',?)
 WHERE json_extract(details,'$.questions.mid')=? AND json_extract(details,'$.phone')=?
 AND json_extract(details,'$.questions.status') NOT IN ('read','failed')
 AND (json_extract(details,'$.questions.status')!='delivered' OR ?='read')`).run(status,mid,phone,status)
 db.prepare(`UPDATE trips SET notices=json_set(notices,'$.answers.tip.status',?)
 WHERE json_extract(notices,'$.answers.tip.mid')=? AND json_extract(details,'$.phone')=?
 AND json_extract(notices,'$.answers.tip.status') NOT IN ('read','failed')
 AND (json_extract(notices,'$.answers.tip.status')!='delivered' OR ?='read')`).run(status,mid,phone,status)
 const text={sent:'Confirmation sent',read:'Confirmation read',delivered:'Confirmation delivered',failed:'Confirmation failed · check WhatsApp'}
 db.prepare(`UPDATE trips SET details=json_set(details,'$.confirmation',?,'$.confirmationStatus',?)
 WHERE json_extract(details,'$.confirmationMid')=? AND json_extract(details,'$.phone')=?
 AND coalesce(json_extract(details,'$.confirmationStatus'),'') NOT IN ('read','failed')
 AND (coalesce(json_extract(details,'$.confirmationStatus'),'')!='delivered' OR ?='read')`).run(text[status],status,mid,phone,status)
}
