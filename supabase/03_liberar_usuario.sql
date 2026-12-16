-- OPCIONAL: execute depois de cadastrar um integrante e criar a conta dele em Authentication.
-- Ajuste o e-mail, o UUID do integrante e o nome. UUID: Table Editor > members > id.
-- Não reutilize o login do administrador. Não use esta instrução em contas já provisionadas.
insert into public.profiles (user_id,role,"memberId",active,display_name)
select id,'member','UUID-DO-INTEGRANTE'::uuid,true,'NOME DO INTEGRANTE'
from auth.users where lower(email)=lower('EMAIL_DO_INTEGRANTE@EXEMPLO.COM');
