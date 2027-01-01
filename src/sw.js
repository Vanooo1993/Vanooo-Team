// No cached customer data, document storage or background submission.
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()))
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()))
self.addEventListener('fetch',event=>{
 const r=event.request
 if(r.mode!=='navigate'||r.method!=='GET'||new URL(r.url).pathname!=='/control/')return
 event.respondWith(fetch(r).catch(()=>new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vanooo Team</title><main style="font:18px system-ui;padding:8%;color:#301078"><b>Vanooo Team</b><h1>You’re offline</h1><p>Reconnect to view quotes and manage replies. No actions are queued.</p><a href="/control/">Try again</a></main></html>`,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}})))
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
