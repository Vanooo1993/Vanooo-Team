// The server supplies only the public HTML, never a cached signed-in response.
const shell=/*public-team-page*/null
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 try{await self.registration.navigationPreload?.enable()}catch{}
 await self.clients.claim()
})()))
async function openTeam(event){
 const controller=new AbortController()
 let timer
 try{
  const load=async()=>{
   const response=await event.preloadResponse||await fetch(event.request,{signal:controller.signal})
   if(response.status===408||response.status>=500)throw Error('Temporary connection failure')
   // Do not replace access decisions, redirects or challenges with a successful response.
   if(response.status!==200||response.redirected)return response
   // A tunnel can close after headers arrive. Validate that the body finishes before committing.
   await response.clone().arrayBuffer()
   return response
  }
  return await Promise.race([load(),new Promise((_,reject)=>{
   timer=setTimeout(()=>{controller.abort();reject(Error('Navigation timed out'))},8000)
  })])
 }catch(error){
  if(!shell)throw error
  return new Response(shell.page,{headers:shell.headers})
 }finally{clearTimeout(timer)}
}
self.addEventListener('fetch',event=>{
 const r=event.request
 if(r.mode!=='navigate'||r.method!=='GET')return
 const url=new URL(r.url)
 if(url.origin!==self.location.origin||url.pathname!=='/control/')return
 event.respondWith(openTeam(event))
})

// Only a one-use reference goes into the notification. The signed-in
// home-screen app resolves the destination after the user taps it.
self.addEventListener('push',event=>{
 let ref
 try{ref=event.data.json().ref}catch{}
 if(!/^[0-9a-f]{64}$/.test(ref))return
 event.waitUntil(self.registration.showNotification('Vanooo Team',{
  body:'Tap to open your calendar link in Team.',tag:'team-calendar',
  icon:'/control/icon-192.png?v=78',data:{ref}
 }))
})
self.addEventListener('notificationclick',event=>{
 const ref=event.notification.data?.ref
 event.notification.close()
 if(!/^[0-9a-f]{64}$/.test(ref))return
 event.waitUntil(self.clients.openWindow('/control/#open-'+ref))
})
