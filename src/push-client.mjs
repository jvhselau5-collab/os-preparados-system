// Browser only. No localStorage ficam apenas preferências de ativação por conta/aparelho.
let queue=Promise.resolve(),paused=false;
function serial(fn){
 const task=queue.then(fn,fn);
 queue=task.catch(()=>{});
 return task;
}
export function resumeDevicePush(){paused=false}
function preference(userId,value){
 if(!userId)return false;
 try{
  const k='op:push-opt-in:'+userId;
  if(value===true)window.localStorage.setItem(k,'1');
  else if(value===false)window.localStorage.removeItem(k);
  return window.localStorage.getItem(k)==='1';
 }catch{return false}
}
export function mobilePushSupport(){
 const ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
 const installed=window.matchMedia?.('(display-mode: standalone)')?.matches||navigator.standalone===true;
 if(ios&&!installed)return {supported:false,install:true};
 return {supported:!!(window.isSecureContext&&'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window),install:false};
}
async function api(client,input){
 const {data,error}=await client.auth.getSession();
 if(error||!data?.session?.access_token)throw new Error('Entre novamente para ativar as notificações.');
 const r=await fetch('/api/push/device',{method:input?'POST':'GET',headers:{Authorization:'Bearer '+data.session.access_token,...(input?{'Content-Type':'application/json'}:{})},...(input?{body:JSON.stringify(input)}:{})});
 const result=await r.json().catch(()=>({}));if(!r.ok)throw new Error(result.error||'Falha ao conectar com o serviço de notificações.');return result;
}
function bytes(s){return Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0))}
async function register(){
 await navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'});
 let timer;
 try{return await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('O aplicativo ainda está sendo preparado. Abra novamente e tente outra vez.')),15000)})])}
 finally{clearTimeout(timer)}
}
async function existing(){
 if(!('serviceWorker' in navigator))return null;
 const reg=await navigator.serviceWorker.getRegistration('/');
 return reg?await reg.pushManager?.getSubscription():null;
}
function sameKey(s,key){
 const current=s.options?.applicationServerKey;
 return !!current&&String(new Uint8Array(current))===String(key);
}
export function getDevicePush(client,userId){
 return serial(async()=>{
  const support=mobilePushSupport();
  if(paused||!support.supported)return {...support,enabled:false};
  if(Notification.permission==='denied')return {...support,enabled:false,denied:true};
  void register().catch(()=>{});
  const s=await existing();
  if(!s||Notification.permission!=='granted')return {...support,enabled:false};
  const result=await api(client,{action:'status',endpoint:s.endpoint});
  if(paused)return {...support,enabled:false};
  if(result.enabled===true){
   preference(userId,true);return {...support,enabled:true};
  }
  // Logout remove o vínculo no servidor, mas preserva a inscrição do navegador.
  // Só restaura uma conta que já optou por receber neste aparelho, sem novo teste.
  if(preference(userId)){
   const {publicKey}=await api(client);
   if(!paused&&sameKey(s,bytes(publicKey))){
    await api(client,{action:'enable',subscription:s.toJSON()});
    return {...support,enabled:true};
   }
  }
  return {...support,enabled:false};
 });
}
export async function activateDevicePush(client,userId){
 const support=mobilePushSupport();
 if(!support.supported)throw new Error(support.install?'No iPhone, adicione o sistema à tela de início e abra pelo ícone.':'Este navegador não oferece Web Push.');
 // Solicita permissão somente quando ainda não concedida e durante o clique.
 const permission=Notification.permission==='granted'?'granted':await Notification.requestPermission();
 if(permission!=='granted')throw new Error('Permita notificações nos ajustes do aparelho e tente novamente.');
 return serial(async()=>{
  if(paused)throw new Error('Entre novamente.');
  const {publicKey}=await api(client);
  const reg=await register(),key=bytes(publicKey);
  let s=await reg.pushManager.getSubscription();
  if(s){
   const current=s.options?.applicationServerKey;
   if(current&&!sameKey(s,key)){
    await api(client,{action:'disable',endpoint:s.endpoint}).catch(()=>{});
    await s.unsubscribe();s=null;
   }
  }
  if(s&&(await api(client,{action:'status',endpoint:s.endpoint})).enabled){
   preference(userId,true);return {supported:true,enabled:true,testAccepted:null};
  }
  if(!s)s=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
  if(paused)throw new Error('Entre novamente.');
  await api(client,{action:'enable',subscription:s.toJSON()});
  preference(userId,true);
  // Envia só depois da inscrição ser registrada. Falha no teste não cancela a ativação.
  try{
   const result=await api(client,{action:'test',endpoint:s.endpoint});
   return {supported:true,enabled:true,testAccepted:result.accepted===true};
  }catch{return {supported:true,enabled:true,testAccepted:false}}
 });
}
export function deactivateDevicePush(client,{userId,logout=false}={}){
 if(logout)paused=true;
 return serial(async()=>{
  if(!logout)preference(userId,false);
  const s=await existing();if(!s)return;
  let removed=false,unsubscribed=false;
  try{await api(client,{action:'disable',endpoint:s.endpoint});removed=true}catch{}
  // No logout normal, nenhuma conta continua vinculada. Mantém apenas a inscrição
  // local para evitar novo pedido ao entrar novamente com a mesma conta.
  if(logout&&removed)return;
  try{unsubscribed=await s.unsubscribe()}catch{}
  if(!removed&&!unsubscribed)throw new Error('Não foi possível desligar o push. Desative também as notificações nos ajustes do aparelho.');
 });
}
export function testDevicePush(client){
 return serial(async()=>{
  if(paused)throw new Error('Entre novamente.');
  const s=await existing();if(!s)throw new Error('Ative as notificações neste aparelho.');
  return api(client,{action:'test',endpoint:s.endpoint});
 });
}
