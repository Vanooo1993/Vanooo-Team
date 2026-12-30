import {createRequire} from 'node:module'
import {version} from './version.mjs'
import {stage} from './release.mjs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'

// Avoid logging private paths, database contents or rendered configuration.
async function start(){
 process.env.TEAM_SOURCE_ID=version()
 const require=createRequire(import.meta.url)
 try{
  process.env.TEAM_CORE=require.resolve('@ffmpeg/core')
  process.env.TEAM_WASM=require.resolve('@ffmpeg/core/wasm')
 }catch{console.warn('Video decoding unavailable')}
 try{process.env.TEAM_WEB_PUSH=require.resolve('web-push')}catch{console.warn('Calendar notifications unavailable')}
 try{
  process.env.TEAM_PDF_VIEW=require.resolve('pdfjs-dist/legacy/build/pdf.min.mjs')
  process.env.TEAM_PDF_WORKER=require.resolve('pdfjs-dist/legacy/build/pdf.worker.min.mjs')
 }catch{console.warn('PDF canvas unavailable')}
 const release=stage(process.env)
 console.log('Team Git release: storage and assets verified')
 await import(pathToFileURL(join(release,'server.js')).href)
}
start().catch(()=>{
 console.error('Team startup failed. Check private storage, configuration and release before retrying.')
 process.exit(1)
})
