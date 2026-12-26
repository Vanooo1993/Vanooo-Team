// Run only in a trusted release workspace, never in an unreviewed pull request.
import {readFileSync,readdirSync,mkdirSync,writeFileSync,realpathSync} from 'node:fs'
import {resolve,sep} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
const root=realpathSync(fileURLToPath(new URL('.',import.meta.url)))
export function prepare(input,output){
if(!input||!output)throw Error('Supply an external private folder and a new external release folder')
const privateDir=realpathSync(input)
const dest=resolve(output)
for(const path of [privateDir,resolve(dest,'..')]){
 const target=realpathSync(path)
 if(target===root||target.startsWith(root+sep))throw Error('Keep private assets and releases outside the repository')
}
const config=JSON.parse(readFileSync(resolve(privateDir,'team.json'),'utf8'))
const files=new Map()
for(const name of readdirSync(resolve(root,'src'))){
 const buf=readFileSync(resolve(root,'src',name))
 if(name.endsWith('.png')){files.set(name,buf);continue}
 const text=buf.toString().replace(/const original=null \/\*(__PRIVATE_SEED_QUOTE__)\*\/; |__PRIVATE_[A-Z0-9_]+__/g,(whole,key)=>{
  const value=config[key||whole]
  if(typeof value!=='string'||!value)throw Error('Missing value for '+(key||whole))
  return value
 })
 if(text.includes('__PRIVATE_'))throw Error('Unresolved placeholder in '+name)
 files.set(name,text)
}
for(const name of ['standard.pdf','affordable.pdf','Standard1.pdf','Affordable1.pdf']){
 const data=readFileSync(resolve(privateDir,name))
 if(!data.toString('ascii',0,5).startsWith('%PDF-'))throw Error('Invalid template')
 files.set(name,data)
}
return files
}
export function writeRelease(dest,files){
mkdirSync(dest,{mode:0o700})
for(const [name,data] of files)writeFileSync(resolve(dest,name),data,{mode:0o600,flag:'wx'})

}
if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [input,output]=process.argv.slice(2)
 writeRelease(output,prepare(input,output))
}
