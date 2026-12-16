import {test} from 'node:test';
import assert from 'node:assert/strict';
import {activateDevicePush,deactivateDevicePush,getDevicePush,resumeDevicePush} from '../src/push-client.mjs';
const pub=Buffer.concat([Buffer.from([4]),Buffer.alloc(64,1)]).toString('base64url');
function setup(t,{permission='default',testFail=false}={}){
 const names=['window','navigator','Notification','fetch'];
 const old=Object.fromEntries(names.map(n=>[n,Object.getOwnPropertyDescriptor(globalThis,n)]));
 t.after(()=>{for(const n of names){if(old[n])Object.defineProperty(globalThis,n,old[n]);else delete globalThis[n]}});
 let requests=0,sub=null,user='u1',binding=null;
 const calls=[],store=new Map();
 const notification={permission,async requestPermission(){requests++;notification.permission='granted';return 'granted'}};
 const manager={async getSubscription(){return sub},async subscribe(opts){
  sub={endpoint:'https://web.push.apple.com/example',options:{applicationServerKey:opts.applicationServerKey.buffer},
   toJSON(){return {endpoint:this.endpoint,keys:{p256dh:pub,auth:'mock'}}},
   async unsubscribe(){sub=null;return true}};
  return sub;
 }};
 const registration={pushManager:manager};
 const serviceWorker={async register(){return registration},ready:Promise.resolve(registration),async getRegistration(){return registration}};
 const set=(n,value)=>Object.defineProperty(globalThis,n,{configurable:true,writable:true,value});
 set('window',{isSecureContext:true,PushManager:function(){},Notification:notification,matchMedia:()=>({matches:true}),localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}});
 set('navigator',{userAgent:'iPhone',platform:'iPhone',serviceWorker});set('Notification',notification);
 set('fetch',async(_url,init)=>{
  const input=init.body&&JSON.parse(init.body);
  const action=input?.action||'config';calls.push(action);
  if(action==='config')return Response.json({publicKey:pub});
  if(action==='status')return Response.json({enabled:binding===user});
  if(action==='enable'){binding=user;return Response.json({enabled:true})}
  if(action==='disable'){if(binding===user)binding=null;return Response.json({enabled:false})}
  if(action==='test')return testFail?Response.json({error:'falha'},{status:502}):Response.json({accepted:true});
  throw Error('unexpected');
 });
 const client={auth:{getSession:async()=>({data:{session:{access_token:'session'}}})}};
 resumeDevicePush();
 return {client,calls,requests:()=>requests,sub:()=>sub,binding:()=>binding,setUser:v=>user=v};
}
test('Ativa com uma única permissão e envia exatamente um teste, sem repetir na consulta',async t=>{
 const f=setup(t);
 assert.deepEqual(await activateDevicePush(f.client,'u1'),{supported:true,enabled:true,testAccepted:true});
 assert.equal(f.requests(),1);
 assert.equal(f.calls.filter(v=>v==='test').length,1);
 assert.equal((await getDevicePush(f.client,'u1')).enabled,true);
 assert.equal((await activateDevicePush(f.client,'u1')).testAccepted,null);
 assert.equal(f.requests(),1);
 assert.equal(f.calls.filter(v=>v==='test').length,1);
});
test('Logout desvincula o aparelho e restaura só a mesma conta, sem novo teste ou permissão',async t=>{
 const f=setup(t,{permission:'granted'});
 await activateDevicePush(f.client,'u1');
 await deactivateDevicePush(f.client,{logout:true,userId:'u1'});
 assert.equal(f.binding(),null);assert.ok(f.sub());
 resumeDevicePush();f.setUser('u2');
 assert.equal((await getDevicePush(f.client,'u2')).enabled,false);
 assert.equal(f.binding(),null);
 f.setUser('u1');assert.equal((await getDevicePush(f.client,'u1')).enabled,true);
 assert.equal(f.binding(),'u1');assert.equal(f.requests(),0);
 assert.equal(f.calls.filter(v=>v==='test').length,1);
 await deactivateDevicePush(f.client,{userId:'u1'});
 assert.equal(f.binding(),null);assert.equal(f.sub(),null);
 assert.equal((await getDevicePush(f.client,'u1')).enabled,false);
});
test('Falha no teste não invalida a ativação nem solicita nova permissão',async t=>{
 const f=setup(t,{testFail:true});
 assert.deepEqual(await activateDevicePush(f.client,'u1'),{supported:true,enabled:true,testAccepted:false});
 assert.equal((await getDevicePush(f.client,'u1')).enabled,true);
 assert.equal(f.requests(),1);
});
