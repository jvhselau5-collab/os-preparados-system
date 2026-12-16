-- OPCIONAL: use SOMENTE se executou a versão inicial do schema que tinha o perfil finance.
-- Confira os perfis antes de executar. Esta migração revoga e remove SOMENTE a associação de
-- perfil da tesouraria; não exclui contas Auth, integrantes, mensalidades ou movimentações.
-- Para um projeto novo, execute apenas 01_schema.sql e 02_criar_admin.sql.
begin;
delete from public.profiles where role='finance';
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check(role in ('admin','member'));
drop policy if exists members_finance_read on public.members;
alter policy fees_staff on public.fees using ((select public.my_role())='admin') with check ((select public.my_role())='admin');
alter policy transactions_staff on public.transactions using ((select public.my_role())='admin') with check ((select public.my_role())='admin');
alter policy activities_read on public.activities using ((select public.my_role()) in ('admin','member'));
alter policy announcements_read on public.announcements using ((select public.my_role()) in ('admin','member'));
alter policy settings_read on public.settings using ((select public.my_role()) in ('admin','member'));
create or replace function public.generate_fees(p_month text,p_amount numeric) returns integer
 language plpgsql security invoker set search_path='' as $$
declare inserted_count integer;
begin
 if (select public.my_role()) is distinct from 'admin' then raise exception 'Acesso negado'; end if;
 if p_month is null or p_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' or p_amount is null or p_amount<0 then raise exception 'Dados inválidos'; end if;
 insert into public.fees("memberId",month,amount,status)
 select id,p_month,p_amount,'Pendente' from public.members where status='Ativo'
 on conflict ("memberId",month) do nothing;
 get diagnostics inserted_count=row_count;
 return inserted_count;
end $$;
revoke all on function public.generate_fees(text,numeric) from public,anon;
grant execute on function public.generate_fees(text,numeric) to authenticated;
commit;
