import {timingSafeEqual} from 'node:crypto';
const opts={auth:{autoRefreshToken:false,persistSession:false,detectSessionInUrl:false}};
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','Vary':'Authorization'}});
const fail=(error,status=400)=>json({error},status);
const token=req=>req.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1]||'';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validKey=(value,length)=>typeof value==='string'&&/^[A-Za-z0-9_-]+$/.test(value)&&Buffer.from(value,'base64url').length===length;
function roleKey(k,role,prefix){
 if(typeof k!=='string')return false;
 if(k.startsWith(prefix))return true;
 try{return JSON.parse(Buffer.from(k.split('.')[1],'base64url')).role===role}catch{return false}
}
export function validEndpoint(value){
 if(typeof value!=='string'||value.length>2048)return false;
 try{
  const u=new URL(value),h=u.hostname;
  const allowed=h==='fcm.googleapis.com'||h==='android.googleapis.com'||h==='web.push.apple.com'||h.endsWith('.push.apple.com')||h==='updates.push.services.mozilla.com'||h.endsWith('.push.services.mozilla.com')||h.endsWith('.notify.windows.com');
  return allowed&&u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&!u.hash&&u.pathname.length>1;
 }catch{return false}
}
export function validSubscription(s){
 return !!s&&validEndpoint(s.endpoint)&&validKey(s.keys?.p256dh,65)&&Buffer.from(s.keys.p256dh,'base64url')[0]===4&&validKey(s.keys?.auth,16);
}
function configIssues(c){
 const issues=[];
 try {
  const u=new URL(c.url);
  if(u.protocol!=='https:' || u.pathname!=='/' ||
     u.username || u.password || u.search || u.hash)
   issues.push('NEXT_PUBLIC_SUPABASE_URL');
 } catch {issues.push('NEXT_PUBLIC_SUPABASE_URL')}
 if(!roleKey(c.publicKey,'anon','sb_publishable_'))issues.push('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
 if(!roleKey(c.secretKey,'service_role','sb_secret_'))issues.push('SUPABASE_SECRET_KEY');
 if(!validKey(c.vapidPublic,65))issues.push('VAPID_PUBLIC_KEY');
 if(!validKey(c.vapidPrivate,32))issues.push('VAPID_PRIVATE_KEY');
 if(!/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.subject||''))issues.push('VAPID_SUBJECT');
 return issues;
}
function configOK(c){return configIssues(c).length===0}
function secretOK(actual,expected){
 if(typeof expected!=='string'||expected.length<32)return false;
 const a=Buffer.from(actual),b=Buffer.from(expected);
 return a.length===b.length&&timingSafeEqual(a,b);
}
async function body(req){
 if(Number(req.headers.get('content-length')||0)>8192)throw new Error('size');
 const raw=await req.text();if(raw.length>8192)throw new Error('size');return JSON.parse(raw)
}
function check(result){if(result.error)throw new Error('database');return result.data}
async function actor(createClient,c,req){
 const t=token(req);if(!t)return null;
 const client=createClient(c.url,c.publicKey,{...opts,global:{headers:{Authorization:'Bearer '+t}}});
 const {data,error}=await client.auth.getUser(t);
 if(error||!data?.user?.id)return null;
 const p=check(await client.from('profiles').select('user_id,role,active').eq('user_id',data.user.id).maybeSingle());
 return p?.active&&['admin','member'].includes(p.role)?p:null;
}
export function pushPayload(source,row,jobId){
 const clip=(v,n)=>Array.from(String(v||'')).slice(0,n).join('');
 if(source==='announcements')return {title:'Comunicado: '+clip(row.title,100),body:clip(row.message,180),tag:'op-'+jobId,url:'/?open=notifications'};
 if(row.type==='test')return {title:'Os Preparados · Notificação de teste',body:'Seu aparelho está recebendo notificações dos Os Preparados!',tag:'op-'+jobId,url:'/?open=notifications'};
 // Valores, informações de terceiros e detalhes pessoais ficam dentro da conta.
 return {title:clip(row.title,100)||'Os Preparados',body:row.audience==='group'?clip(row.message,160):'Abra o sistema para conferir sua atualização.',tag:'op-'+jobId,url:'/?open=notifications'};
}
async function deliver(webpush,c,db,s,payload){
 if(!validSubscription({endpoint:s.endpoint,keys:{p256dh:s.p256dh,auth:s.auth_secret}}))return false;
 try{
  await webpush.sendNotification({endpoint:s.endpoint,keys:{p256dh:s.p256dh,auth:s.auth_secret}},JSON.stringify(payload),{vapidDetails:{subject:c.subject,publicKey:c.vapidPublic,privateKey:c.vapidPrivate},TTL:3600,urgency:'high',timeout:8000});
  return true;
 }catch(e){
  if([404,410].includes(e?.statusCode))await db.from('push_subscriptions').delete().eq('endpoint',s.endpoint).eq('user_id',s.user_id).eq('p256dh',s.p256dh).eq('auth_secret',s.auth_secret);
  return false;
 }
}
export function createDeviceHandler({createClient,getConfig,webpush}){
 return async function handle(req){
  try{
   const c=getConfig();if(!configOK(c))return fail('Confira na Vercel: '+configIssues(c).join(', '),503);
   const p=await actor(createClient,c,req);if(!p)return fail('Entre novamente com uma conta ativa.',401);
   if(req.method==='GET')return json({publicKey:c.vapidPublic});
   if(req.method!=='POST')return fail('Método inválido.',405);
   let input;try{input=await body(req)}catch{return fail('Dados inválidos.')}
   const db=createClient(c.url,c.secretKey,opts);
   if(input?.action==='enable'){
    const s=input.subscription;if(!validSubscription(s))return fail('Assinatura de notificações inválida.');
    check(await db.from('push_subscriptions').upsert({endpoint:s.endpoint,user_id:p.user_id,p256dh:s.keys.p256dh,auth_secret:s.keys.auth,updated_at:new Date().toISOString()},{onConflict:'endpoint'}));
    return json({enabled:true});
   }
   if(!['disable','status','test'].includes(input?.action)||!validEndpoint(input.endpoint))return fail('Operação inválida.');
   if(input.action==='disable'){
    check(await db.from('push_subscriptions').delete().eq('endpoint',input.endpoint).eq('user_id',p.user_id));return json({enabled:false});
   }
   const s=check(await db.from('push_subscriptions').select('endpoint,user_id,p256dh,auth_secret').eq('endpoint',input.endpoint).eq('user_id',p.user_id).maybeSingle());
   if(input.action==='status')return json({enabled:!!s});
   if(!s)return fail('Ative as notificações neste aparelho primeiro.',409);
   const ok=await deliver(webpush,c,db,s,pushPayload('notification_events',{type:'test'},Date.now()));
   return ok?json({accepted:true}):fail('O serviço de push recusou o envio. Desative e ative novamente neste aparelho.',502);
  }catch{return fail('Não foi possível acessar as notificações. Confira a migração 14 e a configuração do servidor.',502)}
 };
}
export function createDispatchHandler({createClient,getConfig,webpush}){
 return async function handle(req){
  const c=getConfig();
  if(!secretOK(token(req),c.webhookSecret))return fail('Acesso negado.',401);
  if(!configOK(c))return fail('Configuração Web Push indisponível.',503);
  let input;try{input=await body(req)}catch{return fail('Dados inválidos.')}
  if(!uuid.test(input?.jobId||''))return fail('Identificador inválido.');
  const db=createClient(c.url,c.secretKey,opts);let job;
  try{
   // Claim atômico: webhooks repetidos não reenviam o mesmo trabalho.
   job=check(await db.from('push_jobs').update({status:'sending'}).eq('id',input.jobId).eq('status','pending').select('*').maybeSingle());
   if(!job)return json({skipped:true});
   const row=check(await db.from(job.source).select('*').eq('id',job.source_id).maybeSingle());
   if(!row||Date.now()-Date.parse(job.created_at)>3600000){
    check(await db.from('push_jobs').update({status:'skipped'}).eq('id',job.id));return json({skipped:true});
   }
   const list=[];
   for(let from=0;;from+=500){
    const rows=check(await db.rpc('mobile_push_targets',{p_job:job.id}).range(from,from+499));
    list.push(...rows);if(rows.length<500)break;
   }
   const payload=pushPayload(job.source,row,job.id);let accepted=0,failed=0;
   for(let i=0;i<list.length;i+=20){
    const results=await Promise.all(list.slice(i,i+20).map(s=>deliver(webpush,c,db,s,payload)));
    for(const ok of results)if(ok)accepted++;else failed++;
   }
   const status=!list.length?'no_devices':failed?(accepted?'partial':'failed'):'accepted';
   check(await db.from('push_jobs').update({status,accepted,failed}).eq('id',job.id));
   return json({status,accepted,failed});
  }catch{
   if(job)await db.from('push_jobs').update({status:'failed'}).eq('id',job.id);
   return fail('Falha no processamento.',502);
  }
 };
}
