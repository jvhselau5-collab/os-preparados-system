import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as webpush from 'web-push';
import {validEndpoint,validSubscription,pushPayload,createDeviceHandler,createDispatchHandler} from '../src/server/push.mjs';
const vapid=webpush.generateVAPIDKeys(),sub={endpoint:'https://web.push.apple.com/QTEST',keys:{p256dh:vapid.publicKey,auth:Buffer.alloc(16,1).toString('base64url')}};
const config={url:'https://test.supabase.co',publicKey:'sb_publishable_test',secretKey:'sb_secret_test',vapidPublic:vapid.publicKey,vapidPrivate:vapid.privateKey,subject:'mailto:admin@example.com',webhookSecret:'a'.repeat(64)};
const jobId='00000000-0000-4000-8000-000000000001',user_id='00000000-0000-4000-8000-000000000002';
const row={endpoint:sub.endpoint,user_id,p256dh:sub.keys.p256dh,auth_secret:sub.keys.auth};
const request=(input,token='jwt',method='POST')=>new Request('https://test.vercel.app/api/push',{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(method==='POST'?{body:JSON.stringify(input)}:{})});
function fixture({active=true,providerStatus=0,targets=[row]}={}){
 const sent=[],writes=[];let job={id:jobId,source:'notification_events',source_id:'event',created_at:new Date().toISOString(),status:'pending'},device=null;
 const client={auth:{getUser:async()=>({data:{user:{id:user_id}}})},from(){return{select(){return this},eq(){return this},maybeSingle:async()=>({data:{user_id,role:'member',active}})}}};
 const db={rpc(name,args){assert.equal(name,'mobile_push_targets');assert.equal(args.p_job,jobId);return {range:async()=>({data:targets})}},from(table){
  let op,patch,filters={};
  const q={select(){return q},eq(k,v){filters[k]=v;return q},upsert(v){op='upsert';patch=v;return q},update(v){op='update';patch=v;return q},delete(){op='delete';return q},maybeSingle:async()=>{
   if(table==='push_jobs'&&op==='update'){if(job.status!==filters.status)return {data:null};job={...job,...patch};return {data:job}}
   if(table==='notification_events')return {data:{type:'test',audience:'user'}};
   if(table==='push_subscriptions')return {data:device&&device.user_id===filters.user_id?device:null};
   return {data:null}
  },then(resolve){writes.push({table,op,patch,filters});if(table==='push_jobs')job={...job,...patch};if(table==='push_subscriptions'&&op==='upsert')device=patch;if(table==='push_subscriptions'&&op==='delete')device=null;return Promise.resolve({data:null}).then(resolve)}};
  return q
 }};
 const deps={createClient:(_url,key)=>key===config.secretKey?db:client,getConfig:()=>config,webpush:{async sendNotification(s,p,opts){sent.push({s,p:JSON.parse(p),opts});if(providerStatus)throw {statusCode:providerStatus}}}};
 return {deps,sent,writes,get job(){return job}};
}
test('Push aceita apenas provedores conhecidos e chaves válidas',()=>{
 assert.equal(validSubscription(sub),true);
 for(const endpoint of ['http://web.push.apple.com/QTEST','https://127.0.0.1/test','https://web.push.apple.com.evil.test/test','https://web.push.apple.com:444/test','https://x@web.push.apple.com/test','https://evil.test/test'])assert.equal(validEndpoint(endpoint),false);
 assert.equal(validSubscription({...sub,keys:{...sub.keys,auth:'bad'}}),false);
});
test('Push financeiro mantém valores e detalhes fora da tela bloqueada',()=>{
 const p=pushPayload('notification_events',{title:'Mensalidade lançada',message:'Nome • R$ 40',audience:'member'},jobId);
 assert.equal(p.title,'Mensalidade lançada');assert.doesNotMatch(p.body,/Nome|40/);assert.equal(p.url,'/?open=notifications');
 const a=pushPayload('announcements',{title:'Reunião',message:'Hoje às 20h'},jobId);assert.match(a.title,/Reunião/);assert.equal(a.body,'Hoje às 20h');
});
test('Ativação e teste verificam a conta; não aceitam usuário enviado pelo navegador',async()=>{
 const f=fixture(),handle=createDeviceHandler(f.deps);
 assert.equal((await handle(request({action:'enable',subscription:sub},''))).status,401);
 assert.equal((await handle(request({action:'enable',subscription:sub,user_id:'other'}))).status,200);
 assert.equal(f.writes[0].patch.user_id,user_id);
 assert.equal((await handle(request({action:'test',endpoint:sub.endpoint}))).status,200);
 assert.equal(f.sent.length,1);assert.match(f.sent[0].p.title,/teste/i);
 assert.equal((await handle(request({action:'disable',endpoint:sub.endpoint}))).status,200);
 assert.equal(f.writes.at(-1).filters.user_id,user_id);
 assert.equal((await handle(request({action:'test',endpoint:sub.endpoint}))).status,409);
});
test('Conta inativa não pode registrar aparelho',async()=>{
 const f=fixture({active:false});
 assert.equal((await createDeviceHandler(f.deps)(request({action:'enable',subscription:sub}))).status,401);assert.equal(f.writes.length,0);
});
test('Webhook autenticado valida fila, envia uma única vez e contabiliza aceite',async()=>{
 const f=fixture(),handle=createDispatchHandler(f.deps);
 assert.equal((await handle(request({jobId},'wrong'))).status,401);
 assert.equal((await handle(request({jobId},config.webhookSecret))).status,200);
 assert.equal(f.sent.length,1);assert.equal(f.job.status,'accepted');
 assert.deepEqual(await (await handle(request({jobId},config.webhookSecret))).json(),{skipped:true});assert.equal(f.sent.length,1);
});
test('Apaga assinatura expirada após 410 e não diz que a entrega ocorreu',async()=>{
 const f=fixture({providerStatus:410}),handle=createDispatchHandler(f.deps);
 assert.deepEqual(await (await handle(request({jobId},config.webhookSecret))).json(),{status:'failed',accepted:0,failed:1});
 assert.equal(f.writes.find(x=>x.op==='delete').filters.user_id,user_id);
});
test('Webhook registra ausência de aparelhos sem afirmar envio',async()=>{
 const f=fixture({targets:[]});
 assert.deepEqual(await (await createDispatchHandler(f.deps)(request({jobId},config.webhookSecret))).json(),{status:'no_devices',accepted:0,failed:0});
});
test('Biblioteca real gera payload criptografado e autenticação VAPID sem rede',()=>{
 const r=webpush.generateRequestDetails(sub,JSON.stringify(pushPayload('notification_events',{type:'test'},jobId)),{vapidDetails:{subject:config.subject,publicKey:config.vapidPublic,privateKey:config.vapidPrivate},TTL:3600,urgency:'high'});
 assert.equal(r.endpoint,sub.endpoint);assert.ok(r.body.length>32);assert.match(r.headers.Authorization,/vapid /i);
});
