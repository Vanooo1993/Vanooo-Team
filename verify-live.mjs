import {version} from './version.mjs'
import {setTimeout as pause} from 'node:timers/promises'
import {pathToFileURL} from 'node:url'
const site='https://pristine-blueviolet-manatee-98.hostingersite.com'
export async function verify(request=fetch,expected=version()){
 const get=path=>request(site+path,{redirect:'manual',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(10000)})
 const release=await get('/health/release')
 if(release.status!==200||await release.text()!==expected)throw Error('Expected release is not ready')
 const moves=await get('/control/moves')
 if(moves.status!==302||new URL(moves.headers.get('location'),site).href!==site+'/control/')throw Error('Moves sign-in check failed')
 const panel=await get('/control/')
 if(panel.status!==200||!(await panel.text()).includes('<title>Vanooo Team</title>'))throw Error('Team sign-in page unavailable')
 const track=await get('/control/track')
 const html=await track.text()
 if(track.status!==200||!html.includes('id="guest"')||html.includes('id="tabs"'))throw Error('Guest tracking isolation check failed')
 const manifest=await get('/control/app.webmanifest')
 if(manifest.status!==200||(await manifest.json()).start_url!=='/control/')throw Error('Home screen manifest check failed')
 const again=await get('/health/release')
 if(again.status!==200||await again.text()!==expected)throw Error('Release changed during verification')
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const expected=version()
 const until=Date.now()+360000
 for(;;){
  try{
   await verify(fetch,expected)
   console.log('Confirmed expected Team runtime, database and backup readiness, staff template, sign-in redirect, tracking isolation and manifest.')
   break
  }catch(error){
   if(Date.now()>=until){console.error('Live Team verification failed. Inspect the current Hostinger release.');process.exitCode=1;break}
   console.log('Waiting for a healthy matching deployment...')
   await pause(10000)
  }
 }
}
