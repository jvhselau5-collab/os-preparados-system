// Server only. Nunca importar este módulo em componentes ou scripts do navegador.
import {randomBytes} from 'node:crypto';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const emailPattern=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const options={auth:{autoRefreshToken:false,persistSession:false,detectSessionInUrl:false}};
const response=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store, max-age=0','Vary':'Authorization','X-Content-Type-Options':'nosniff'}});
const fail=(message,status)=>response({error:message},status);
function legacyServiceRole(key){
 try{return JSON.parse(Buffer.from(key.split('.')[1],'base64url').toString('utf8')).role==='service_role'}catch{return false}
}
function validSecret(key){return typeof key==='string'&&(key.startsWith('sb_secret_')||legacyServiceRole(key))}
function validPublicKey(key){
 if(typeof key!=='string')return false;
 if(key.startsWith('sb_publishable_'))return true;
 try{return JSON.parse(Buffer.from(key.split('.')[1],'base64url').toString('utf8')).role==='anon'}catch{return false}
}
function validUrl(url){
 try{const parsed=new URL(url);return parsed.protocol==='https:'&&parsed.pathname==='/'&&!parsed.username&&!parsed.password&&!parsed.search&&!parsed.hash}catch{return false}
}
function initialPassword(){return randomBytes(24).toString('base64url')+'!aA9'}
async function profiles(db){
 const rows=[];
 for(let from=0;;from+=500){
  const {data,error}=await db.from('profiles').select('user_id,memberId,role,active').not('memberId','is',null).order('user_id').range(from,from+499);
  if(error||!Array.isArray(data))throw new Error('profiles');
  rows.push(...data);
  if(data.length<500)return rows;
 }
}
async function linkedProfile(db,memberId){
 const {data,error}=await db.from('profiles').select('user_id,memberId,role,active').eq('memberId',memberId).maybeSingle();
 if(error)throw new Error('profile');
 return data;
}
async function listAccounts(db){
 const linked=await profiles(db),memberIds=new Set(linked.filter(p=>p.role==='member').map(p=>p.user_id)),byId=new Map();
 if(memberIds.size){
  // Só devolvemos e-mails de contas vinculadas a integrantes. Nunca contas Auth avulsas.
  let page=1;
  for(;;){
   const {data,error}=await db.auth.admin.listUsers({page,perPage:100});
   if(error||!Array.isArray(data?.users))throw new Error('users');
   for(const user of data.users)if(memberIds.has(user.id))byId.set(user.id,user.email||'');
   if(byId.size===memberIds.size||data.users.length<100)break;
   page++;
  }
 }
 return linked.map(p=>({
  memberId:p.memberId,role:p.role,active:p.active,
  email:p.role==='member'?(byId.get(p.user_id)||''):null
 }));
}

// Injeção de cliente permite testar todas as autorizações sem credenciais reais.
export function createAdminUsersHandler({createClient,getConfig,makePassword=initialPassword}){
 return async function handle(request){
  try{
   if(!['GET','POST'].includes(request.method))return fail('Método não permitido.',405);
   const bearer=request.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
   if(!bearer)return fail('Entre novamente no sistema.',401);
   const {url,publicKey,secretKey}=getConfig();
   if(!validUrl(url)||!validPublicKey(publicKey))return fail('Configuração do servidor indisponível.',503);
   // Verifica o JWT no Auth e consulta o próprio perfil por RLS. Não confia em dados enviados pelo navegador.
   const requester=createClient(url,publicKey,{...options,global:{headers:{Authorization:'Bearer '+bearer}}});
   const {data:auth,error:authError}=await requester.auth.getUser(bearer);
   if(authError||!auth?.user?.id)return fail('Sessão inválida. Entre novamente.',401);
   const {data:actor,error:actorError}=await requester.from('profiles').select('role,active').eq('user_id',auth.user.id).maybeSingle();
   if(actorError||actor?.role!=='admin'||actor.active!==true)return fail('Acesso restrito à administração.',403);
   if(!validSecret(secretKey))return fail('Configure SUPABASE_SECRET_KEY no servidor e publique novamente o projeto.',503);
   // Cliente privilegiado independente: nunca recebe JWT, cookies ou headers do usuário.
   const db=createClient(url,secretKey,options);
   if(request.method==='GET')return response({accounts:await listAccounts(db)});
   if(!request.headers.get('content-type')?.startsWith('application/json'))return fail('Envie os dados no formato JSON.',400);
   if(Number(request.headers.get('content-length')||0)>8192)return fail('Solicitação muito grande.',413);
   let input;
   try{
    const raw=await request.text();
    if(raw.length>8192)return fail('Solicitação muito grande.',413);
    input=JSON.parse(raw);
   }catch{return fail('Dados inválidos.',400)}
   if(!input||typeof input!=='object'||!['create','set_active','reset_password'].includes(input.action)||typeof input.memberId!=='string'||!uuid.test(input.memberId))return fail('Operação inválida.',400);
   const memberId=input.memberId;
   const existing=await linkedProfile(db,memberId);
   if(existing?.role==='admin')return fail('Contas administrativas não podem ser alteradas por este módulo.',403);
   if(input.action==='create'){
    if(existing)return fail('Este integrante já possui uma conta.',409);
    const email=typeof input.email==='string'?input.email.trim().toLowerCase():'';
    if(email.length>254||!emailPattern.test(email))return fail('Informe um e-mail válido.',400);
    const {data:member,error:memberError}=await db.from('members').select('id,name').eq('id',memberId).maybeSingle();
    if(memberError)throw new Error('member');
    if(!member)return fail('Integrante não encontrado.',404);
    const password=makePassword();
    const {data:created,error:createError}=await db.auth.admin.createUser({email,password,email_confirm:true});
    if(createError){
     if(['email_exists','user_already_exists'].includes(createError.code)||createError.status===422)return fail('Não foi possível criar a conta. Confira se o e-mail já está cadastrado no Supabase.',409);
     return fail('Não foi possível criar a conta. Verifique a configuração de Authentication.',502);
    }
    const userId=created?.user?.id;
    if(!userId)throw new Error('missing user');
    const {error:insertError}=await db.from('profiles').insert({user_id:userId,role:'member',memberId:memberId,active:true,display_name:member.name});
    if(insertError){
     // Só remove a conta recém-criada. Nunca assume controle de um e-mail existente.
     const {error:rollbackError}=await db.auth.admin.deleteUser(userId);
     if(rollbackError)return fail('Não foi possível confirmar o vínculo nem remover a conta. Revise Authentication e a tabela profiles antes de tentar novamente.',502);
     return fail(insertError.code==='23505'?'Este integrante já possui uma conta.':'Não foi possível vincular a conta ao integrante.',insertError.code==='23505'?409:502);
    }
    return response({email,password},201);
   }
   if(!existing||existing.role!=='member'||existing.user_id===auth.user.id)return fail('Conta de integrante não encontrada.',404);
   if(input.action==='set_active'){
    if(typeof input.active!=='boolean')return fail('Situação inválida.',400);
    const {data:saved,error}=await db.from('profiles').update({active:input.active}).eq('user_id',existing.user_id).eq('role','member').eq('memberId',memberId).select('user_id').maybeSingle();
    if(error||!saved)return fail('Não foi possível alterar a situação da conta.',502);
    return response({active:input.active});
   }
   const password=makePassword();
   const {data:updated,error}=await db.auth.admin.updateUserById(existing.user_id,{password});
   if(error||!updated?.user)return fail('Não foi possível redefinir a senha.',502);
   return response({email:updated.user.email||'',password});
  }catch{
   // Não imprimir JWT, chaves, senhas ou as mensagens internas do fornecedor.
   return fail('Não foi possível concluir a operação. Tente novamente ou confira o Supabase.',502);
  }
 };
}
