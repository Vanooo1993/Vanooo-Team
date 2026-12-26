import {createHash,randomUUID} from 'node:crypto'
import {homedir} from 'node:os'
import {join,isAbsolute} from 'node:path'
import {existsSync,lstatSync,readFileSync,renameSync,chmodSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {prepare,writeRelease} from './assemble.mjs'

const digest=value=>createHash('sha256').update(value).digest('hex')
function check(db){
 if(db.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('Database check failed')
 for(const name of ['sessions','gates','trips','quotes']){
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name))throw Error('Missing Team table')
 }
 if(!db.prepare("SELECT 1 FROM gates WHERE k='all'").get())throw Error('Missing Team state')
}
function verifyAndBackup(dir){
 const file=join(dir,'switches.sqlite')
 if(!lstatSync(file).isFile())throw Error('Missing Team database')
 const db=new DatabaseSync(file,{readOnly:true})
 const backup=join(dir,'before-main-team24.sqlite')
 try{
  db.exec('PRAGMA busy_timeout=5000')
  check(db)
  if(!existsSync(backup)){
   const tmp=backup+'.'+randomUUID()
   db.prepare('VACUUM INTO ?').run(tmp)
   chmodSync(tmp,0o600)
   const copy=new DatabaseSync(tmp,{readOnly:true})
   try{check(copy)}finally{copy.close()}
   renameSync(tmp,backup)
  }
 }finally{db.close()}
}
export function stage(env){
 if(!env.APP_SECRET)throw Error('Missing Team configuration')
 const base=env.VANOOO_DATA_ROOT||homedir()
 if(!isAbsolute(base)||base==='/'||base.includes('public_html'))throw Error('Unsafe data root')
 const dir=join(base,'.vanooo-'+digest('control:'+env.APP_SECRET).slice(0,32))
 const stat=lstatSync(dir)
 if(!stat.isDirectory()||stat.mode&0o077||stat.uid!==process.getuid())throw Error('Invalid Team storage')
 verifyAndBackup(dir)
 const tmp=join(dir,'stage-'+randomUUID())
 const files=prepare(join(dir,'private'),tmp)
 const hash=createHash('sha256')
 for(const [name,data] of files)hash.update(name).update(digest(data))
 const dest=join(dir,'release-'+hash.digest('hex'))
 if(!existsSync(dest)){
  writeRelease(tmp,files)
  try{renameSync(tmp,dest)}catch(e){if(!existsSync(dest))throw e}
 }
 const target=lstatSync(dest)
 if(!target.isDirectory()||target.mode&0o077||target.uid!==process.getuid())throw Error('Unsafe release')
 for(const [name,data] of files){
  if(!readFileSync(join(dest,name)).equals(Buffer.from(data)))throw Error('Release mismatch')
 }
 return dest
}
