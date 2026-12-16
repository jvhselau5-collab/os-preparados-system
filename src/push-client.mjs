// Browser only. Não armazena chaves privadas ou dados do sistema.
export function mobilePushSupport(){
 const ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
 const installed=window.matchMedia?.('(display-mode: standalone)')?.matches||navigator.standalone===true;
 if(ios&&!installed)return {supported:false,install:true};
 return {supported:window.isSecureContext&&'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window,install:false};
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
export async function getDevicePush(client){
 const support=mobilePushSupport();
 if(!support.supported)return {...support,enabled:false};
 if(Notification.permission==='denied')return {...support,enabled:false,denied:true};
 void register().catch(()=>{});
 const s=await existing();
 if(!s||Notification.permission!=='granted')return {...support,enabled:false};
 const result=await api(client,{action:'status',endpoint:s.endpoint});
 return {...support,enabled:result.enabled===true};
}
export async function activateDevicePush(client){
 const support=mobilePushSupport();
 if(!support.supported)throw new Error(support.install?'No iPhone, adicione o sistema à tela de início e abra pelo ícone.':'Este navegador não oferece Web Push.');
 // Precisa ocorrer diretamente na ativação do botão, antes de chamadas de rede.
 const permission=await Notification.requestPermission();
 if(permission!=='granted')throw new Error('Permita notificações nos ajustes do aparelho e tente novamente.');
 const {publicKey}=await api(client);
 const reg=await register(),key=bytes(publicKey);
 let s=await reg.pushManager.getSubscription();
 if(s){
  const current=s.options.applicationServerKey;
  if(current&&String(new Uint8Array(current))!==String(key)){
   await api(client,{action:'disable',endpoint:s.endpoint}).catch(()=>{});
   await s.unsubscribe();s=null;
  }
 }
 if(!s)s=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
 await api(client,{action:'enable',subscription:s.toJSON()});
 return {supported:true,enabled:true};
}
export async function deactivateDevicePush(client){
 const s=await existing();if(!s)return;
 let removed=false,unsubscribed=false;
 try{await api(client,{action:'disable',endpoint:s.endpoint});removed=true}catch{}
 try{unsubscribed=await s.unsubscribe()}catch{}
 if(!removed&&!unsubscribed)throw new Error('Não foi possível desligar o push. Desative também as notificações nos ajustes do aparelho.');
}
export async function testDevicePush(client){
 const s=await existing();if(!s)throw new Error('Ative as notificações neste aparelho.');
 return api(client,{action:'test',endpoint:s.endpoint});
}
