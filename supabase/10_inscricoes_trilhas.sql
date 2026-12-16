-- OS PREPARADOS — migração 10, valores individuais e pagamento pelo integrante ou grupo.
-- Execute inteira após a migração 09. Compatível com a edição anterior da migração 10.
begin;

-- Coluna de valor geral legada: mantida apenas para migração, não usada pelo novo frontend.
alter table public.activities add column if not exists registration_fee numeric(12,2);
create table if not exists public.trail_registrations (
  id uuid primary key default gen_random_uuid(),
  activity uuid not null references public.activities(id) on delete restrict,
  "memberId" uuid not null references public.members(id) on delete restrict,
  paid_at timestamptz,
  unique(activity,"memberId")
);
alter table public.trail_registrations
  add column if not exists amount numeric(12,2) check(amount between 0 and 9999999999.99),
  add column if not exists payer text check(payer in ('Integrante','Grupo'));
alter table public.trail_registrations drop constraint if exists trail_registration_payment_consistency;
alter table public.trail_registrations add constraint trail_registration_payment_consistency
  check(payer is null or (paid_at is not null and amount is not null and amount>0));
alter table public.trail_registrations enable row level security;
revoke all on public.trail_registrations from public,anon,authenticated;
grant select on public.trail_registrations to authenticated;
drop policy if exists trail_registrations_admin_read on public.trail_registrations;
create policy trail_registrations_admin_read on public.trail_registrations
  for select to authenticated using((select public.my_role())='admin');
drop policy if exists trail_registrations_own_read on public.trail_registrations;
create policy trail_registrations_own_read on public.trail_registrations
  for select to authenticated using("memberId"=(select public.my_member_id()));
create index if not exists trail_registrations_member_idx on public.trail_registrations("memberId");

-- Preserva as presenças e os dados anteriores, sem inventar pagador.
insert into public.trail_registrations(activity,"memberId")
select a.activity,a."memberId" from public.attendance a
join public.activities t on t.id=a.activity where t.kind='trails'
on conflict(activity,"memberId") do nothing;
update public.trail_registrations r set amount=t.registration_fee
from public.activities t
where r.activity=t.id and t.kind='trails' and r.amount is null and t.registration_fee is not null;

-- Cada pagamento do grupo possui uma única despesa vinculada.
alter table public.transactions
  add column if not exists trail_registration_id uuid unique
  references public.trail_registrations(id) on delete restrict;
drop policy if exists transactions_trail_insert_guard on public.transactions;
create policy transactions_trail_insert_guard on public.transactions as restrictive
  for insert to authenticated with check(trail_registration_id is null);
drop policy if exists transactions_trail_update_guard on public.transactions;
create policy transactions_trail_update_guard on public.transactions as restrictive
  for update to authenticated using(trail_registration_id is null) with check(trail_registration_id is null);
drop policy if exists transactions_trail_delete_guard on public.transactions;
create policy transactions_trail_delete_guard on public.transactions as restrictive
  for delete to authenticated using(trail_registration_id is null);

-- Impede converter uma trilha com inscrições em outro tipo de atividade.
drop trigger if exists guard_trail_registration_price on public.activities;
create or replace function public.guard_trail_registration_price()
returns trigger language plpgsql security definer set search_path='' as $price$
begin
  if new.kind is distinct from old.kind and exists(
    select 1 from public.trail_registrations where activity=old.id
  ) then raise exception 'A trilha possui inscrições vinculadas'; end if;
  return new;
end;
$price$;
revoke all on function public.guard_trail_registration_price() from public,anon,authenticated;
create trigger guard_trail_registration_price before update of kind
on public.activities for each row execute function public.guard_trail_registration_price();
update public.activities set registration_fee=null where registration_fee is not null;

-- Check-in manual continua criando a inscrição se ela ainda não existir.
create or replace function public.ensure_trail_registration()
returns trigger language plpgsql security definer set search_path='' as $checkin$
begin
  if exists(select 1 from public.activities where id=new.activity and kind='trails') then
    insert into public.trail_registrations(activity,"memberId")
    values(new.activity,new."memberId") on conflict(activity,"memberId") do nothing;
  end if;
  return new;
end;
$checkin$;
revoke all on function public.ensure_trail_registration() from public,anon,authenticated;
drop trigger if exists ensure_trail_registration on public.attendance;
create trigger ensure_trail_registration after insert or update of activity,"memberId"
on public.attendance for each row execute function public.ensure_trail_registration();

-- Remove as RPCs da edição anterior, caso ela tenha sido aplicada.
drop function if exists public.save_trail(uuid,text,date,text,text,text,numeric,uuid[],uuid[]);
drop function if exists public.set_trail_registration_payment(uuid,uuid,boolean);

-- Evento, inscritos, presenças e despesas do grupo são atualizados atomicamente.
create or replace function public.save_trail(
  p_id uuid,p_title text,p_date date,p_location text,p_status text,p_notes text,
  p_registrations jsonb,p_attendees uuid[]
) returns uuid language plpgsql security definer set search_path='' as $trail$
begin
  if (select public.my_role()) is distinct from 'admin' then raise exception 'Acesso negado'; end if;
  if p_id is null or p_title is null or trim(p_title)='' or p_date is null
    or p_status is null or p_status not in ('Agendada','Realizada','Cancelada')
    or p_registrations is null or jsonb_typeof(p_registrations)<>'array'
  then raise exception 'Dados da trilha inválidos'; end if;
  p_attendees:=coalesce(p_attendees,'{}'::uuid[]);
  perform 1 from public.activities where id=p_id for update;
  if exists(select 1 from public.activities where id=p_id and kind<>'trails')
    then raise exception 'Atividade não é uma trilha'; end if;

  if exists(select 1 from jsonb_to_recordset(p_registrations) as r(member_id uuid,amount numeric,payer text,paid boolean)
    where member_id is null or paid is null
      or (amount is not null and (amount<0 or amount>9999999999.99 or amount<>round(amount,2)))
      or (payer is not null and payer not in ('Integrante','Grupo'))
      or (not paid and payer is not null)
      or (paid and payer is not null and (amount is null or amount<=0))
      or (paid and payer is null and not exists(
        select 1 from public.trail_registrations old
        where old.activity=p_id and old."memberId"=r.member_id and old.paid_at is not null and old.payer is null
      ))
  ) then raise exception 'Confira os valores e o responsável por cada pagamento'; end if;
  if (select count(*) from jsonb_to_recordset(p_registrations) as r(member_id uuid))
    <> (select count(distinct member_id) from jsonb_to_recordset(p_registrations) as r(member_id uuid))
    then raise exception 'Integrante repetido'; end if;
  if array_position(p_attendees,null::uuid) is not null or exists(
    select 1 from unnest(p_attendees) as a(member_id)
    where not exists(select 1 from jsonb_to_recordset(p_registrations) as r(member_id uuid) where r.member_id=a.member_id)
  ) then raise exception 'Selecione a inscrição dos presentes'; end if;
  if exists(select 1 from public.trail_registrations old
    where old.activity=p_id and old.paid_at is not null
    and not exists(select 1 from jsonb_to_recordset(p_registrations) as r(member_id uuid) where r.member_id=old."memberId"))
    then raise exception 'Desfaça o pagamento antes de remover uma inscrição paga'; end if;

  insert into public.activities(id,kind,title,date,location,status,notes)
  values(p_id,'trails',trim(p_title),p_date,p_location,p_status,p_notes)
  on conflict(id) do update set title=excluded.title,date=excluded.date,location=excluded.location,
    status=excluded.status,notes=excluded.notes where activities.kind='trails';
  if not found then raise exception 'Atividade não é uma trilha'; end if;
  insert into public.trail_registrations(activity,"memberId",amount,payer,paid_at)
  select p_id,member_id,amount,payer,case when paid then now() else null end
  from jsonb_to_recordset(p_registrations) as r(member_id uuid,amount numeric,payer text,paid boolean)
  where true
  on conflict(activity,"memberId") do update set amount=excluded.amount,payer=excluded.payer,
    paid_at=case when excluded.paid_at is not null then coalesce(trail_registrations.paid_at,excluded.paid_at) else null end;

  delete from public.attendance where activity=p_id and not ("memberId"=any(p_attendees));
  insert into public.attendance(activity,"memberId",date)
  select distinct p_id,member_id,p_date from unnest(p_attendees) as r(member_id) where true
  on conflict(activity,"memberId") do update set date=excluded.date;

  -- Reversão ou troca para pagamento pessoal cancela apenas a despesa vinculada.
  delete from public.transactions x using public.trail_registrations r
  where x.trail_registration_id=r.id and r.activity=p_id
    and (r.payer is distinct from 'Grupo' or r.paid_at is null);
  insert into public.transactions(title,type,amount,date,category,trail_registration_id)
  select 'Inscrição - '||trim(p_title)||' - '||m.name,'Despesa',r.amount,
    (r.paid_at at time zone 'America/Sao_Paulo')::date,'Inscrições de trilhas',r.id
  from public.trail_registrations r join public.members m on m.id=r."memberId"
  where r.activity=p_id and r.payer='Grupo' and r.paid_at is not null and r.amount>0
  on conflict(trail_registration_id) do update set title=excluded.title,type=excluded.type,
    amount=excluded.amount,date=excluded.date,category=excluded.category;

  delete from public.trail_registrations old where old.activity=p_id
    and not exists(select 1 from jsonb_to_recordset(p_registrations) as r(member_id uuid) where r.member_id=old."memberId");
  return p_id;
end;
$trail$;
revoke all on function public.save_trail(uuid,text,date,text,text,text,jsonb,uuid[]) from public,anon;
grant execute on function public.save_trail(uuid,text,date,text,text,text,jsonb,uuid[]) to authenticated;

commit;
