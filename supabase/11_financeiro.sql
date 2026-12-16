begin;

-- Um saldo inicial opcional, separado das receitas do grupo.
alter table public.transactions add column if not exists is_opening_balance boolean not null default false;
alter table public.transactions drop constraint if exists transactions_opening_balance_check;
alter table public.transactions add constraint transactions_opening_balance_check
  check (not is_opening_balance or (type = 'Receita' and trail_registration_id is null));
create unique index if not exists transactions_single_opening_balance
  on public.transactions (is_opening_balance) where is_opening_balance;

-- Somente a função administrativa pode criar, alterar ou remover o saldo inicial.
drop policy if exists transactions_opening_insert_guard on public.transactions;
create policy transactions_opening_insert_guard on public.transactions as restrictive
  for insert to authenticated with check (not is_opening_balance);
drop policy if exists transactions_opening_update_guard on public.transactions;
create policy transactions_opening_update_guard on public.transactions as restrictive
  for update to authenticated using (not is_opening_balance) with check (not is_opening_balance);
drop policy if exists transactions_opening_delete_guard on public.transactions;
create policy transactions_opening_delete_guard on public.transactions as restrictive
  for delete to authenticated using (not is_opening_balance);

create or replace function public.save_cash_opening(p_amount numeric, p_date date)
returns void language plpgsql security definer set search_path='' as $$
begin
  if (select public.my_role()) is distinct from 'admin' then
    raise exception 'Acesso negado' using errcode='42501';
  end if;
  if p_amount is null or p_amount<0 or p_amount>9999999999.99
     or p_amount<>round(p_amount,2) or (p_amount>0 and p_date is null) then
    raise exception 'Informe um saldo inicial válido e a data de referência.';
  end if;
  if p_amount=0 then
    delete from public.transactions where is_opening_balance;
  else
    insert into public.transactions(title,type,amount,date,category,is_opening_balance)
    values('Saldo inicial','Receita',p_amount,p_date,'Saldo inicial',true)
    on conflict (is_opening_balance) where is_opening_balance
    do update set amount=excluded.amount,date=excluded.date;
  end if;
end;
$$;
revoke all on function public.save_cash_opening(numeric,date) from public,anon;
grant execute on function public.save_cash_opening(numeric,date) to authenticated;

commit;
