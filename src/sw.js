// No cached customer data, document storage or background submission.
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()))
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()))
self.addEventListener('fetch',event=>{
 const r=event.request
 if(r.mode!=='navigate'||r.method!=='GET'||new URL(r.url).pathname!=='/control/')return
 event.respondWith(fetch(r).catch(()=>new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vanooo Team</title><main style="font:18px system-ui;padding:8%;color:#301078"><b>Vanooo Team</b><h1>You’re offline</h1><p>Reconnect to view quotes and manage replies. No actions are queued.</p><a href="/control/">Try again</a></main></html>`,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}})))
})
