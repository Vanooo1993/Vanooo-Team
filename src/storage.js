import {homedir,tmpdir} from 'node:os'
import {join,isAbsolute} from 'node:path'
import {mkdirSync,lstatSync,existsSync,renameSync,chmodSync,unlinkSync,readdirSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
export function privateDir(root,name){
 const p=join(root,name)
 mkdirSync(p,{mode:0o700,recursive:true})
 const f=lstatSync(p)
 if(!f.isDirectory()||f.mode&0o077||f.uid!==process.getuid())throw Error('Private directory unavailable')
 return p
}
export function locate(name,configured,home=homedir()){
 const old=join(tmpdir(),name)
 const base=configured||home
 if(!isAbsolute(base)||base==='/'||base.includes('public_html'))throw Error('Private data root required')
 const dir=privateDir(base,'.'+name)
 const target=join(dir,'switches.sqlite'),source=join(old,'switches.sqlite')
 if(!existsSync(target)&&existsSync(source)){
 privateDir(tmpdir(),name)
 const previous=new DatabaseSync(source,{readOnly:true})
 try{
 const staging=join(dir,'migration-'+process.pid)
 previous.prepare('VACUUM INTO ?').run(staging)
 chmodSync(staging,0o600)
 renameSync(staging,target)
 }finally{previous.close()}
 }
 return dir
}
export function snapshots(db,dir){
 const folder=privateDir(dir,'snapshots')
 let status={ok:false},version=''
 function save(){
 const key=new Date().toISOString().slice(0,13)
 const v=key+':'+db.prepare('SELECT total_changes() n').get().n+':'+db.prepare('PRAGMA data_version').get().data_version
 if(version===v)return
 const file=join(folder,key+'.sqlite'),temp=file+'.'+process.pid+'.new'
 let copy
 try{
 if(existsSync(temp))unlinkSync(temp)
 copy=new DatabaseSync(temp)
 chmodSync(temp,0o600)
 copy.exec('BEGIN')
 db.exec('BEGIN')
 try{
 for(const t of ['sealLog23','exports23','bookings22','work','leads','trips','cases21','journal21','cost21','days21','quotes']){
 const schema=db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name=?").get(t)
 if(!schema)continue
 copy.exec(schema.sql)
 const cols=db.prepare('PRAGMA table_info('+t+')').all().map(c=>c.name)
 const insert=copy.prepare('INSERT INTO '+t+' VALUES('+cols.map(()=>'?').join(',')+')')
 for(const row of db.prepare('SELECT * FROM '+t).iterate()){
 if(t==='trips')Object.assign(row,{share:null,fix:null,eta:null,device:null,until:0})
 insert.run(...cols.map(c=>row[c]))
 }
 }
 }finally{db.exec('ROLLBACK')}
 copy.exec('COMMIT')
 if(copy.prepare('pragma quick_check').get().quick_check!=='ok')throw Error()
 copy.close();copy=null
 renameSync(temp,file)
 const files=readdirSync(folder).filter(x=>/^\d{4}-\d\d-\d\dT\d\d\.sqlite$/.test(x)).sort().reverse()
 for(const x of files.slice(24))unlinkSync(join(folder,x))
 const oldest=files[Math.min(23,files.length-1)]
 const check=new DatabaseSync(join(folder,oldest),{readOnly:true})
 try{
 if(check.prepare('pragma quick_check').get().quick_check!=='ok'||db.prepare('pragma quick_check').get().quick_check!=='ok')throw Error()
 }finally{check.close()}
 status={ok:true,oldest:oldest.slice(0,13)+':00 UTC',at:Date.now(),count:Math.min(24,files.length)};version=v
 }catch{copy?.close();status={...status,ok:false}}
 }
 save()
 const timer=setInterval(save,300000);timer.unref()
 return {save,status:()=>status,stop:()=>clearInterval(timer)}
}
