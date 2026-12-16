// Apenas Web Push: não intercepta requisições, não guarda dados de sessão ou financeiros.
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('push',event=>{
 let p={};try{p=event.data?.json()||{}}catch{}
 const title=typeof p.title==='string'?p.title:'Os Preparados';
 event.waitUntil(self.registration.showNotification(title,{
  body:typeof p.body==='string'?p.body:'Você tem uma nova atualização.',
  icon:'/icon-192.png',tag:typeof p.tag==='string'?p.tag:undefined,
  data:{url:'/?open=notifications'}
 }));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{
  const url=new URL('/?open=notifications',self.location.origin).href;
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  for(const w of windows)if(new URL(w.url).origin===self.location.origin){
   try{await w.navigate(url);return await w.focus()}catch{}
  }
  return self.clients.openWindow(url);
 })());
});
