import {createHash} from 'node:crypto'
import {readFileSync,readdirSync} from 'node:fs'

// Fingerprint only the sanitized sources, never the private rendered files.
export function version(){
 const files=['server.js','release.mjs','assemble.mjs','version.mjs','package.json']
 for(const name of readdirSync(new URL('./src/',import.meta.url)).sort()){
  if(/^[\w.-]+\.(js|json|gs|html|webmanifest|png)$/.test(name))files.push('src/'+name)
 }
 const hash=createHash('sha256')
 for(const path of files){
  const bytes=readFileSync(new URL(path,import.meta.url))
  hash.update(JSON.stringify([path,bytes.length])).update(bytes)
 }
 return hash.digest('hex')
}
