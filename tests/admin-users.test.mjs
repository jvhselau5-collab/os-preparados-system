import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAdminUsersHandler} from '../src/server/admin-users.mjs';

const adminId='10000000-0000-4000-8000-000000000001';
const userId='10000000-0000-4000-8000-000000000002';
const newId='10000000-0000-4000-8000-000000000003';
const memberId='20000000-0000-4000-8000-000000000001';
const newMemberId='20000000-0000-4000-8000-000000000002';
const adminMemberId='20000000-0000-4000-8000-000000000003';
const secret='sb_secret_TEST_NOT_REAL';
const config={url:'https://test-project.supabase.co',publicKey:'sb_publishable_TEST',secretKey:secret};
const password='mock_unique_StrongPassword_!9';
function fixture(overrides={}){
 const state={
  actor:{role:'admin',active:true},
  profiles:[{user_id:userId,role:'member',memberId,active:true},{user_id:adminId,role:'admin',memberId:adminMemberId,active:true}],
  members:[{id:memberId,name:'João'},{id:newMemberId,name:'Teste novo'}],
  users:[{id:userId,email:'member@example.com',encrypted_password:'never-return'},{id:adminId,email:'admin@example.com'},{id:'orphan-id',email:'unlinked@example.com'}],
  ...overrides
 };
 const calls=[];
 function query(source,table){
  let filters=[],update=null;
  return {
   select(){return this},eq(k,v){filters.push(r=>r[k]===v);return this},not(k,op,v){filters.push(r=>r[k]!==v);return this},order(){return this},
   range(from,to){return Promise.resolve({data:source.filter(r=>filters.every(fn=>fn(r))).slice(from,to+1),error:null})},
   maybeSingle(){
    const row=source.find(r=>filters.every(fn=>fn(r)));
    if(update&&row){calls.push(['profile-update',update,row.user_id]);Object.assign(row,update)}
    return Promise.resolve({data:row||null,error:null});
   },
   update(value){update=value;return this},
   insert(value){
    calls.push(['profile-insert',value]);
    if(state.insertError)return Promise.resolve({error:state.insertError});
    source.push(value);return Promise.resolve({error:null});
   }
  }
 }
 function factory(url,key,opts){
  calls.push(['client',key,opts.global?.headers?.Authorization||null]);
  if(key!==secret)return {
   auth:{async getUser(token){calls.push(['verify',token]);return state.authError?{data:null,error:state.authError}:{data:{user:{id:adminId}},error:null}}},
   from(table){assert.equal(table,'profiles');return query([state.actor?{user_id:adminId,...state.actor}:{}],table)}
  };
  return {
   from(table){return query(state[table],table)},
   auth:{admin:{
    async listUsers({page,perPage}){calls.push(['list',page,perPage]);return {data:{users:state.users.slice((page-1)*perPage,page*perPage)},error:null}},
    async createUser(attrs){calls.push(['auth-create',attrs]);if(state.createError)return {data:null,error:state.createError};
     const user={id:newId,email:attrs.email};state.users.push(user);return {data:{user},error:null}},
    async deleteUser(id){calls.push(['auth-delete',id]);return {error:state.rollbackError||null}},
    async updateUserById(id,attrs){calls.push(['auth-update',id,attrs]);return {data:{user:state.users.find(u=>u.id===id)},error:null}}
   }}
  };
 }
 const handler=createAdminUsersHandler({createClient:factory,getConfig:()=>state.config||config,makePassword:()=>password});
 function request(body,token='valid-test-jwt'){
  return handler(new Request('https://app.example/api/admin/users',{method:body?'POST':'GET',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})}));
 }
 return {state,calls,request,handler};
}
test('API rejeita requisições sem sessão antes de criar cliente privilegiado',async()=>{
 const {request,calls}=fixture();
 assert.equal((await request(null,null)).status,401);
 assert.equal(calls.length,0);
});
test('API valida JWT e bloqueia integrante, administrador inativo e perfil ausente',async()=>{
 for(const overrides of [{actor:{role:'member',active:true}},{actor:{role:'admin',active:false}},{actor:null},{authError:{message:'invalid'}}]){
  const {request,calls}=fixture(overrides);
  const result=await request({action:'create',memberId:newMemberId,email:'new@example.com'});
  assert.ok([401,403].includes(result.status));
  assert.ok(!calls.some(c=>c[0]==='client'&&c[1]===secret));
 }
});
test('API informa ausência da chave sem expor credenciais',async()=>{
 const {request,calls}=fixture({config:{...config,secretKey:'sb_publishable_wrong'}});
 const result=await request();
 assert.equal(result.status,503);
 assert.match((await result.json()).error,/SUPABASE_SECRET_KEY/);
 assert.ok(!calls.some(c=>c[0]==='client'&&c[1]==='sb_publishable_wrong'));
});
test('Listagem não expõe usuários avulsos, senha, ID de login ou e-mail de administrador',async()=>{
 const {request,calls}=fixture();const result=await request(),data=await result.json();
 assert.equal(result.status,200);
 assert.match(result.headers.get('cache-control'),/no-store/);
 assert.deepEqual(data.accounts,[
   {memberId,role:'member',active:true,email:'member@example.com'},
   {memberId:adminMemberId,role:'admin',active:true,email:null}
 ]);
 assert.doesNotMatch(JSON.stringify(data),/never-return|unlinked@example.com|admin@example.com|user_id/);
 assert.ok(calls.some(c=>c[0]==='verify'&&c[1]==='valid-test-jwt'));
 assert.ok(calls.some(c=>c[0]==='client'&&c[1]===secret&&c[2]===null));
});
test('Criação gera credencial e vincula somente perfil integrante, mesmo com role malicioso',async()=>{
 const {request,state,calls}=fixture();
 const result=await request({action:'create',memberId:newMemberId,email:'  NEW@Example.com ',role:'admin',password:'insecure'});
 assert.equal(result.status,201);
 assert.deepEqual(await result.json(),{email:'new@example.com',password});
 assert.deepEqual(state.profiles.at(-1),{user_id:newId,role:'member',memberId:newMemberId,active:true,display_name:'Teste novo'});
 assert.deepEqual(calls.find(c=>c[0]==='auth-create')[1],{email:'new@example.com',password,email_confirm:true});
 const duplicate=await request({action:'create',memberId:newMemberId,email:'another@example.com'});
 assert.equal(duplicate.status,409);
 assert.equal(calls.filter(c=>c[0]==='auth-create').length,1);
});
test('Criação rejeita integrante inexistente e e-mail inválido sem criar conta',async()=>{
 const {request,calls}=fixture();
 assert.equal((await request({action:'create',memberId:newMemberId,email:'no-email'})).status,400);
 assert.equal((await request({action:'create',memberId:'30000000-0000-4000-8000-000000000001',email:'valid@example.com'})).status,404);
 assert.ok(!calls.some(c=>c[0]==='auth-create'));
});
test('E-mail já existente não toma posse de conta anterior',async()=>{
 const {request,calls}=fixture({createError:{code:'email_exists',status:422}});
 assert.equal((await request({action:'create',memberId:newMemberId,email:'member@example.com'})).status,409);
 assert.ok(!calls.some(c=>['auth-delete','auth-update','profile-insert'].includes(c[0])));
});
test('Erro no vínculo remove apenas a conta recém-criada',async()=>{
 const {request,calls}=fixture({insertError:{code:'23505'}});
 const result=await request({action:'create',memberId:newMemberId,email:'new@example.com'});
 assert.equal(result.status,409);
 assert.deepEqual(calls.find(c=>c[0]==='auth-delete'),['auth-delete',newId]);
 assert.doesNotMatch(JSON.stringify(await result.json()),new RegExp(password.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
});
test('Bloqueio e liberação alternam perfil sem excluir ficha ou credenciais',async()=>{
 const {request,state,calls}=fixture();
 assert.equal((await request({action:'set_active',memberId,active:false})).status,200);
 assert.equal(state.profiles[0].active,false);
 assert.equal((await request({action:'set_active',memberId,active:true})).status,200);
 assert.equal(state.profiles[0].active,true);
 assert.ok(!calls.some(c=>['auth-delete','auth-update'].includes(c[0])));
});
test('Redefinição atua somente em conta de integrante e não altera administrador',async()=>{
 const {request,calls}=fixture();
 assert.equal((await request({action:'reset_password',memberId:adminMemberId})).status,403);
 assert.equal((await request({action:'set_active',memberId:adminMemberId,active:false})).status,403);
 const result=await request({action:'reset_password',memberId});
 assert.equal(result.status,200);
 assert.deepEqual(await result.json(),{email:'member@example.com',password});
 assert.deepEqual(calls.filter(c=>c[0]==='auth-update'),[['auth-update',userId,{password}]]);
});
