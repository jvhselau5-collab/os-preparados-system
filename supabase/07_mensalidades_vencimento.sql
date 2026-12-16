-- OS PREPARADOS — melhorias de mensalidades
-- R$ 40 é o valor padrão para novos lançamentos. Não altera os lançamentos antigos.
begin;
alter table public.settings add column if not exists due_day integer check(due_day between 1 and 31);
alter table public.fees add column if not exists due_date date;
alter table public.settings alter column fee set default 40;
update public.settings set fee=40 where id=1;

-- Captura o vencimento de cada novo lançamento, sem alterar lançamentos anteriores.
create or replace function public.set_fee_due_date()
returns trigger language plpgsql security invoker set search_path='' as $$
declare
  configured_day integer;
  first_day date;
  last_day integer;
begin
  if tg_op='UPDATE' then
    if new.month is not distinct from old.month then return new; end if;
  end if;
  select due_day into configured_day from public.settings where id=1;
  if configured_day is null then
    new.due_date=null;
  else
    first_day=make_date(substring(new.month,1,4)::integer,substring(new.month,6,2)::integer,1);
    last_day=extract(day from (first_day + interval '1 month' - interval '1 day'))::integer;
    new.due_date=first_day+(least(configured_day,last_day)-1);
  end if;
  return new;
end $$;
revoke all on function public.set_fee_due_date() from public,anon;
grant execute on function public.set_fee_due_date() to authenticated;
drop trigger if exists fee_due_date_on_write on public.fees;
create trigger fee_due_date_on_write
 before insert or update of month on public.fees
 for each row execute function public.set_fee_due_date();

commit;
