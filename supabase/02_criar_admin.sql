-- Antes de executar, crie a conta em Authentication > Users > Add user.
-- SUBSTITUA O EMAIL na linha abaixo pelo e-mail de administrador criado.
do $$
declare v_user uuid;
begin
 select id into v_user from auth.users where lower(email)=lower('SEU_EMAIL@EXEMPLO.COM');
 if v_user is null then raise exception 'Crie o usuário no Authentication e informe seu e-mail correto'; end if;
 insert into public.profiles (user_id,role,active,display_name)
 values (v_user,'admin',true,'Administrador');
end $$;
