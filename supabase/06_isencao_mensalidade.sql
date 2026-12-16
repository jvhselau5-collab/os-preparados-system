-- OS PREPARADOS SYSTEM — isenção permanente no cadastro do integrante.
-- Não altera registros já existentes.
begin;
alter table public.members
 add column if not exists fee_exempt boolean not null default false;

-- Novos lançamentos de isentos não geram cobrança, mesmo se feitos manualmente.
create or replace function public.apply_fee_exemption() returns trigger
 language plpgsql security invoker set search_path='' as $$
begin
 if new.status='Isento' or exists (
   select 1 from public.members m where m.id=new."memberId" and m.fee_exempt
 ) then
   new.amount=0;
   new.status='Isento';
   new.paid_at=null;
 end if;
 return new;
end $$;
revoke all on function public.apply_fee_exemption() from public,anon;
grant execute on function public.apply_fee_exemption() to authenticated;
drop trigger if exists fee_exemption_on_insert on public.fees;
create trigger fee_exemption_on_insert before insert on public.fees
 for each row execute function public.apply_fee_exemption();

create or replace function public.generate_fees(p_month text,p_amount numeric) returns integer
 language plpgsql security invoker set search_path='' as $$
declare inserted_count integer;
begin
 if (select public.my_role()) is distinct from 'admin' then raise exception 'Acesso negado'; end if;
 if p_month is null or p_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' or p_amount is null or p_amount<0 then raise exception 'Dados inválidos'; end if;
 insert into public.fees("memberId",month,amount,status)
 select id,p_month,case when fee_exempt then 0 else p_amount end,
   case when fee_exempt then 'Isento' else 'Pendente' end
 from public.members where status='Ativo'
 on conflict ("memberId",month) do nothing;
 get diagnostics inserted_count=row_count;
 return inserted_count;
end $$;
revoke all on function public.generate_fees(text,numeric) from public,anon;
grant execute on function public.generate_fees(text,numeric) to authenticated;
commit;
