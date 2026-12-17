-- OS PREPARADOS SYSTEM — execute UMA VEZ em um projeto Supabase NOVO.
-- Não execute no banco dos Trilheiros da Mata.
begin;
create table public.members (
 id uuid primary key default gen_random_uuid(), name text not null check (length(trim(name))>0),
 phone text, birth date, rider_number text check(rider_number is null or rider_number ~ '^[0-9]+$'), status text not null default 'Ativo' check(status in ('Ativo','Inativo')), notes text,
 fee_exempt boolean not null default false,
 created_at timestamptz not null default now()
);
create table public.profiles (
 user_id uuid primary key references auth.users(id) on delete cascade,
 role text not null check(role in ('admin','member')),
 "memberId" uuid unique references public.members(id) on delete restrict,
 active boolean not null default true, display_name text not null,
 check(role<>'member' or "memberId" is not null)
);
create table public.fees (
 id uuid primary key default gen_random_uuid(), "memberId" uuid not null references public.members(id) on delete restrict,
 month text not null check(month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'), amount numeric(12,2) not null check(amount>=0),
 status text not null check(status in ('Pendente','Pago','Isento')), unique("memberId",month),
 paid_at timestamptz, due_date date, created_at timestamptz not null default now()
);
create table public.transactions (
 id uuid primary key default gen_random_uuid(), title text not null check(length(trim(title))>0), type text not null check(type in ('Receita','Despesa')),
 amount numeric(12,2) not null check(amount>0), date date not null, category text, created_at timestamptz not null default now()
);
create table public.activities (
 id uuid primary key default gen_random_uuid(), kind text not null check(kind in ('trails','meetings')),
 title text not null check(length(trim(title))>0), date date not null, location text,
 status text not null check(status in ('Agendada','Realizada','Cancelada')), notes text, created_at timestamptz not null default now()
);
create table public.attendance (
 id uuid primary key default gen_random_uuid(), activity uuid not null references public.activities(id) on delete restrict,
 "memberId" uuid not null references public.members(id) on delete restrict, date date not null,
 unique(activity,"memberId")
);
create table public.points (
 id uuid primary key default gen_random_uuid(), "memberId" uuid not null references public.members(id) on delete restrict,
 title text not null check(length(trim(title))>0), value numeric(10,2) not null check(value>=0), date date not null
);
create table public.benefits (
 id uuid primary key default gen_random_uuid(), "memberId" uuid not null references public.members(id) on delete restrict,
 title text not null check(length(trim(title))>0), date date not null,
 status text not null check(status in ('Disponível','Utilizado','Cancelado'))
);
create table public.announcements (
 id uuid primary key default gen_random_uuid(), title text not null check(length(trim(title))>0),
 message text not null check(length(trim(message))>0), date date not null
);
create table public.settings (
 id integer primary key check(id=1), name text not null default 'Trilheiros Os Preparados',
 fee numeric(12,2) default 40 check(fee>=0), due_day integer check(due_day between 1 and 31), "trailPoints" numeric(10,2) check("trailPoints">=0),
 "meetingPoints" numeric(10,2) check("meetingPoints">=0), "freeAfter" integer check("freeAfter">=1)
);
insert into public.settings (id) values (1);

-- Autorização baseada no perfil provisionado pela diretoria. Usuários não podem alterar papéis.
-- Funções SECURITY DEFINER limitadas à leitura do próprio perfil e com search_path fixo.
create function public.my_role() returns text language sql stable security definer set search_path='' as $$
 select role from public.profiles where user_id=(select auth.uid()) and active
$$;
create function public.my_member_id() returns uuid language sql stable security definer set search_path='' as $$
 select "memberId" from public.profiles where user_id=(select auth.uid()) and active
$$;
revoke all on function public.my_role() from public,anon;
revoke all on function public.my_member_id() from public,anon;
grant execute on function public.my_role(),public.my_member_id() to authenticated;

alter table public.members enable row level security;
alter table public.profiles enable row level security;
alter table public.fees enable row level security;
alter table public.transactions enable row level security;
alter table public.activities enable row level security;
alter table public.attendance enable row level security;
alter table public.points enable row level security;
alter table public.benefits enable row level security;
alter table public.announcements enable row level security;
alter table public.settings enable row level security;

revoke all on public.members,public.profiles,public.fees,public.transactions,public.activities,public.attendance,public.points,public.benefits,public.announcements,public.settings from anon,public;
grant select on public.profiles to authenticated;
grant select,insert,update,delete on public.members,public.fees,public.transactions,public.activities,public.attendance,public.points,public.benefits,public.announcements to authenticated;
grant select,update on public.settings to authenticated;

create policy profiles_own_read on public.profiles for select to authenticated using(user_id=(select auth.uid()));
create policy members_admin on public.members for all to authenticated using((select public.my_role())='admin') with check((select public.my_role())='admin');
create policy members_own_read on public.members for select to authenticated using(id=(select public.my_member_id()));

create policy fees_staff on public.fees for all to authenticated using((select public.my_role()) = 'admin') with check((select public.my_role()) = 'admin');
create policy fees_own_read on public.fees for select to authenticated using("memberId"=(select public.my_member_id()));
create policy transactions_staff on public.transactions for all to authenticated using((select public.my_role()) = 'admin') with check((select public.my_role()) = 'admin');

create policy activities_read on public.activities for select to authenticated using((select public.my_role()) in ('admin','member'));
create policy activities_admin on public.activities for all to authenticated using((select public.my_role())='admin') with check((select public.my_role())='admin');
create policy attendance_admin on public.attendance for all to authenticated using((select public.my_role())='admin') with check((select public.my_role())='admin');
create policy attendance_own_read on public.attendance for select to authenticated using("memberId"=(select public.my_member_id()));

create policy points_admin on public.points for all to authenticated using((select public.my_role())='admin') with check((select public.my_role())='admin');
create policy points_own_read on public.points for select to authenticated using("memberId"=(select public.my_member_id()));
create policy benefits_admin on public.benefits for all to authenticated using((select public.my_role())='admin') with check((select public.my_role())='admin');
create policy benefits_own_read on public.benefits for select to authenticated using("memberId"=(select public.my_member_id()));
create policy announcements_read on public.announcements for select to authenticated using((select public.my_role()) in ('admin','member'));
create policy announcements_admin on public.announcements for all to authenticated using((select public.my_role())='admin') with check((select public.my_role())='admin');
create policy settings_read on public.settings for select to authenticated using((select public.my_role()) in ('admin','member'));
create policy settings_admin on public.settings for update to authenticated using((select public.my_role())='admin') with check((select public.my_role())='admin');

create index fees_member_idx on public.fees("memberId");
create index attendance_member_idx on public.attendance("memberId");
create index points_member_idx on public.points("memberId");
create index benefits_member_idx on public.benefits("memberId");
create index activities_date_idx on public.activities(date);

-- Mantém o instante da baixa no banco, não no relógio do navegador.
create function public.set_fee_paid_at() returns trigger language plpgsql set search_path='' as $$
begin
 if new.status='Pago' then
   if tg_op='INSERT' then new.paid_at=now();
   elsif old.status<>'Pago' then new.paid_at=now();
   else new.paid_at=old.paid_at; end if;
 else new.paid_at=null; end if;
 return new;
end $$;
create trigger fee_paid_at before insert or update on public.fees for each row execute function public.set_fee_paid_at();

-- Atualiza a atividade e suas presenças em uma transação de banco.
-- SECURITY INVOKER: RLS continua valendo; somente admin pode executar a escrita.
create function public.save_activity(
 p_id uuid,p_kind text,p_title text,p_date date,p_location text,p_status text,p_notes text,p_attendees uuid[]
) returns uuid language plpgsql security invoker set search_path='' as $$
begin
 if (select public.my_role()) is distinct from 'admin' then raise exception 'Acesso negado'; end if;
 insert into public.activities(id,kind,title,date,location,status,notes)
 values(p_id,p_kind,p_title,p_date,p_location,p_status,p_notes)
 on conflict(id) do update set kind=excluded.kind,title=excluded.title,date=excluded.date,location=excluded.location,status=excluded.status,notes=excluded.notes;
 delete from public.attendance where activity=p_id and not ("memberId"=any(coalesce(p_attendees,'{}'::uuid[])));
 insert into public.attendance(activity,"memberId",date)
 select p_id, member_id,p_date from unnest(coalesce(p_attendees,'{}'::uuid[])) as member_id
 on conflict(activity,"memberId") do nothing;
 return p_id;
end $$;
revoke all on function public.save_activity(uuid,text,text,date,text,text,text,uuid[]) from public,anon;
grant execute on function public.save_activity(uuid,text,text,date,text,text,text,uuid[]) to authenticated;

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

-- Geração mensal idempotente: não sobrescreve mensalidades existentes.
create function public.generate_fees(p_month text,p_amount numeric) returns integer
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
alter table public.activities
  add column if not exists split_enabled boolean not null default false,
  add column if not exists split_total numeric(12,2) not null default 0 check (split_total>=0);
alter table public.attendance
  add column if not exists guest_count integer not null default 0 check (guest_count between 0 and 99),
  add column if not exists share_amount numeric(12,2) not null default 0 check (share_amount>=0),
  add column if not exists share_paid_at timestamptz;

-- Presenças e valores de reuniões com rateio devem passar pelas funções
-- transacionais abaixo. Consultas, trilhas e reuniões sem rateio continuam normais.
drop policy if exists activity_split_insert_guard on public.activities;
create policy activity_split_insert_guard on public.activities as restrictive
  for insert to authenticated with check (not split_enabled);
drop policy if exists activity_split_update_guard on public.activities;
create policy activity_split_update_guard on public.activities as restrictive
  for update to authenticated using (not split_enabled) with check (not split_enabled);
drop policy if exists activity_split_delete_guard on public.activities;
create policy activity_split_delete_guard on public.activities as restrictive
  for delete to authenticated using (not split_enabled);

drop policy if exists attendance_split_insert_guard on public.attendance;
create policy attendance_split_insert_guard on public.attendance as restrictive
  for insert to authenticated with check (
    share_amount=0 and share_paid_at is null and
    not exists (select 1 from public.activities a where a.id=attendance.activity and a.split_enabled)
  );
drop policy if exists attendance_split_update_guard on public.attendance;
create policy attendance_split_update_guard on public.attendance as restrictive
  for update to authenticated using (
    not exists (select 1 from public.activities a where a.id=attendance.activity and a.split_enabled)
  ) with check (
    share_amount=0 and share_paid_at is null and
    not exists (select 1 from public.activities a where a.id=attendance.activity and a.split_enabled)
  );
drop policy if exists attendance_split_delete_guard on public.attendance;
create policy attendance_split_delete_guard on public.attendance as restrictive
  for delete to authenticated using (
    not exists (select 1 from public.activities a where a.id=attendance.activity and a.split_enabled)
  );

-- SECURITY DEFINER apenas para contornar as restrições de escrita direta.
-- O papel admin é verificado antes de qualquer operação.
create or replace function public.save_meeting(
  p_id uuid,p_title text,p_date date,p_location text,p_status text,p_notes text,
  p_split_enabled boolean,p_split_total numeric,p_attendees jsonb
) returns uuid language plpgsql security definer set search_path='' as $meeting$
declare
  attendee_count integer;
  people_count bigint;
  total_cents bigint;
  has_paid boolean;
begin
  if (select public.my_role()) is distinct from 'admin' then raise exception 'Acesso negado'; end if;
  if p_id is null or p_title is null or trim(p_title)='' or p_date is null
    or p_status is null or p_status not in ('Agendada','Realizada','Cancelada')
    or p_split_enabled is null or p_attendees is null or jsonb_typeof(p_attendees)<>'array'
  then raise exception 'Dados da reunião inválidos'; end if;

  if exists (
    select 1 from jsonb_to_recordset(p_attendees) as r(member_id uuid, guests integer)
    where member_id is null or guests is null or guests<0 or guests>99
  ) then raise exception 'Presenças inválidas'; end if;
  attendee_count := (select count(*) from jsonb_to_recordset(p_attendees) as r(member_id uuid, guests integer));
  people_count := (select coalesce(sum(1+guests),0) from jsonb_to_recordset(p_attendees) as r(member_id uuid, guests integer));
  if attendee_count<>(select count(distinct member_id) from jsonb_to_recordset(p_attendees) as r(member_id uuid,guests integer))
    then raise exception 'Integrante repetido'; end if;
  if p_split_enabled then
    p_split_total := coalesce(p_split_total,0);
    if p_split_total<0 or p_split_total>9999999999.99
      or p_split_total<>round(p_split_total,2)
    then raise exception 'Informe um valor de gastos válido'; end if;
  else
    p_split_total=0;
  end if;

  perform 1 from public.activities where id=p_id for update;
  if exists(select 1 from public.activities where id=p_id and kind<>'meetings') then raise exception 'Atividade não é uma reunião'; end if;
  has_paid := exists(select 1 from public.attendance where activity=p_id and share_paid_at is not null);
  if has_paid then
    if exists (select 1 from public.activities where id=p_id and (split_enabled is distinct from p_split_enabled or split_total is distinct from p_split_total))
      or attendee_count<>(select count(*) from public.attendance where activity=p_id)
      or exists (
        select 1 from jsonb_to_recordset(p_attendees) as r(member_id uuid,guests integer)
        left join public.attendance a on a.activity=p_id and a."memberId"=r.member_id
        where a.id is null or a.guest_count<>r.guests
      )
    then raise exception 'Já existe rateio pago. Desfaça as baixas antes de alterar os valores ou presenças.'; end if;
    update public.activities set title=trim(p_title),date=p_date,location=p_location,status=p_status,notes=p_notes where id=p_id;
    update public.attendance set date=p_date where activity=p_id;
    return p_id;
  end if;

  insert into public.activities(id,kind,title,date,location,status,notes,split_enabled,split_total)
  values(p_id,'meetings',trim(p_title),p_date,p_location,p_status,p_notes,p_split_enabled,p_split_total)
  on conflict(id) do update set title=excluded.title,date=excluded.date,location=excluded.location,
    status=excluded.status,notes=excluded.notes,split_enabled=excluded.split_enabled,split_total=excluded.split_total;

  delete from public.attendance a where a.activity=p_id and not exists (
    select 1 from jsonb_to_recordset(p_attendees) as r(member_id uuid, guests integer) where r.member_id=a."memberId"
  );
  total_cents=(p_split_total*100)::bigint;
  -- Distribuição em centavos: cotas iguais por pessoa, sobras de centavo
  -- alocadas por UUID do integrante (ordem estável). A soma é exatamente o total.
  with people as (
    select member_id,guests,(1+guests)::bigint as seats,
      coalesce(sum(1+guests) over(order by member_id rows between unbounded preceding and 1 preceding),0) as before_seats
    from jsonb_to_recordset(p_attendees) as r(member_id uuid,guests integer)
  )
  insert into public.attendance(activity,"memberId",date,guest_count,share_amount,share_paid_at)
  select p_id,member_id,p_date,guests,
    case when p_split_enabled and p_split_total>0 and people_count>0 then
      ((total_cents/nullif(people_count,0))*seats + greatest(0,least(seats,mod(total_cents,nullif(people_count,0))-before_seats)))::numeric/100
    else 0 end,
    null
  from people where true
  on conflict(activity,"memberId") do update set date=excluded.date,
    guest_count=excluded.guest_count,share_amount=excluded.share_amount,share_paid_at=null;
  return p_id;
end;
$meeting$;
revoke all on function public.save_meeting(uuid,text,date,text,text,text,boolean,numeric,jsonb) from public,anon;
grant execute on function public.save_meeting(uuid,text,date,text,text,text,boolean,numeric,jsonb) to authenticated;

create or replace function public.set_meeting_share_payment(
  p_activity uuid,p_member uuid,p_paid boolean
) returns uuid language plpgsql security definer set search_path='' as $payment$
declare
  saved_id uuid;
begin
  if (select public.my_role()) is distinct from 'admin' then raise exception 'Acesso negado'; end if;
  if p_paid is null then raise exception 'Pagamento inválido'; end if;
  perform 1 from public.activities where id=p_activity and kind='meetings' and split_enabled for update;
  if not found then raise exception 'Reunião sem rateio'; end if;
  saved_id := (select id from public.attendance where activity=p_activity and "memberId"=p_member and share_amount>0 for update);
  if saved_id is null then raise exception 'Cota não encontrada'; end if;
  update public.attendance set share_paid_at=case when p_paid then coalesce(share_paid_at,now()) else null end where id=saved_id;
  return saved_id;
end;
$payment$;
revoke all on function public.set_meeting_share_payment(uuid,uuid,boolean) from public,anon;
grant execute on function public.set_meeting_share_payment(uuid,uuid,boolean) to authenticated;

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

-- Avisos são calculados a partir dos registros existentes; só a leitura é gravada.
create table if not exists public.notification_reads (
  user_id uuid not null references auth.users(id) on delete cascade,
  notice_key text not null check (length(notice_key) between 1 and 240),
  read_at timestamptz not null default now(),
  primary key (user_id,notice_key)
);
alter table public.notification_reads enable row level security;
revoke all on public.notification_reads from public,anon,authenticated;
grant select,insert on public.notification_reads to authenticated;
drop policy if exists notification_reads_own_select on public.notification_reads;
create policy notification_reads_own_select on public.notification_reads for select to authenticated
  using (user_id=(select auth.uid()) and (select public.my_role()) in ('admin','member'));
drop policy if exists notification_reads_own_insert on public.notification_reads;
create policy notification_reads_own_insert on public.notification_reads for insert to authenticated
  with check (user_id=(select auth.uid()) and (select public.my_role()) in ('admin','member'));

create or replace function public.mark_notifications_read(p_keys text[])
returns void language plpgsql security invoker set search_path='' as $notice$
begin
  if (select public.my_role()) is null or (select public.my_role()) not in ('admin','member') then
    raise exception 'Acesso negado' using errcode='42501';
  end if;
  if p_keys is null or cardinality(p_keys)>250 or exists(
    select 1 from unnest(p_keys) as t(k) where k is null or length(k) not between 1 and 240
  ) then
    raise exception 'Avisos inválidos.';
  end if;
  insert into public.notification_reads(user_id,notice_key)
  select (select auth.uid()),k from unnest(p_keys) as t(k)
  on conflict (user_id,notice_key) do nothing;
end;
$notice$;
revoke all on function public.mark_notifications_read(text[]) from public,anon;
grant execute on function public.mark_notifications_read(text[]) to authenticated;

-- Eventos gravados junto com o lançamento original. Nunca altera o caixa ou os pontos.
create table if not exists public.notification_events (
  id uuid primary key default gen_random_uuid(),
  type text not null check(type in ('fees','trails','meetings','points','benefits','transactions','test')),
  audience text not null check(audience in ('group','member','admin','user')),
  member_id uuid references public.members(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  title text not null,
  message text not null,
  ref_month text,
  created_at timestamptz not null default now(),
  check (
    (audience='member' and member_id is not null and user_id is null)
    or (audience='user' and user_id is not null and member_id is null)
    or (audience in ('group','admin') and member_id is null and user_id is null)
  )
);
create index if not exists notification_events_created_idx on public.notification_events(created_at);
create index if not exists notification_events_member_idx on public.notification_events(member_id);
create index if not exists notification_events_user_idx on public.notification_events(user_id);
alter table public.notification_events enable row level security;
revoke all on public.notification_events from public,anon,authenticated;
grant select on public.notification_events to authenticated;
drop policy if exists notification_events_read on public.notification_events;
create policy notification_events_read on public.notification_events for select to authenticated
using (
  (select public.my_role()) in ('admin','member')
  and (
    audience='group'
    or (audience='admin' and (select public.my_role())='admin')
    or (audience='member' and ((select public.my_role())='admin' or member_id=(select public.my_member_id())))
    or (audience='user' and user_id=(select auth.uid()))
  )
);

-- Função interna de gatilho: eventos são criados somente por operações autorizadas
-- nas tabelas de origem. Não é uma RPC disponível para o navegador.
create or replace function public.capture_notification_event()
returns trigger language plpgsql security definer set search_path='' as $events$
declare
  category text;
  destination text:='member';
  target_member uuid;
  subject text;
  body text;
  reference_month text;
  activity_row public.activities%rowtype;
begin
  if tg_table_name='fees' then
    if tg_op='UPDATE' then
      if row(old.status,old.amount,old.month,old.due_date,old."memberId")
         is not distinct from row(new.status,new.amount,new.month,new.due_date,new."memberId") then return new; end if;
    end if;
    category:='fees'; target_member:=new."memberId"; reference_month:=new.month;
    subject:=case when new.status='Pago' then 'Pagamento de mensalidade confirmado'
      when new.status='Isento' then 'Mensalidade isenta'
      when tg_op='INSERT' then 'Mensalidade lançada' else 'Mensalidade atualizada' end;
    body:='Referência '||substring(new.month from 6 for 2)||'/'||substring(new.month from 1 for 4)
      ||' · R$ '||replace(new.amount::text,'.',',')
      ||case when new.due_date is null then '' else ' · Vencimento '||to_char(new.due_date,'DD/MM/YYYY') end;
  elsif tg_table_name='activities' then
    if tg_op='UPDATE' then
      if row(old.title,old.date,old.location,old.status,old.kind)
         is not distinct from row(new.title,new.date,new.location,new.status,new.kind) then return new; end if;
    end if;
    category:=new.kind; destination:='group';
    subject:=case when new.kind='trails' then 'Trilha' else 'Reunião' end
      ||case when new.status='Cancelada' then ' cancelada' when new.status='Realizada' then ' realizada'
        when tg_op='INSERT' then ' cadastrada' else ' atualizada' end;
    body:=new.title||' · '||to_char(new.date,'DD/MM/YYYY')
      ||case when coalesce(new.location,'')='' then '' else ' · '||new.location end;
  elsif tg_table_name='trail_registrations' then
    if tg_op='UPDATE' then
      if row(old.amount,old.payer,old.paid_at) is not distinct from row(new.amount,new.payer,new.paid_at) then return new; end if;
    end if;
    select * into activity_row from public.activities where id=new.activity;
    if not found then return new; end if;
    category:='trails'; target_member:=new."memberId";
    subject:=case when tg_op='INSERT' then 'Inscrição de trilha registrada'
      when new.paid_at is not null then 'Pagamento de inscrição confirmado' else 'Inscrição de trilha atualizada' end;
    body:=activity_row.title||case when new.amount is null then '' else ' · R$ '||replace(new.amount::text,'.',',') end
      ||case when new.payer is null then '' else ' · Pagamento: '||new.payer end;
  elsif tg_table_name='attendance' then
    select * into activity_row from public.activities where id=new.activity;
    if not found then return new; end if;
    category:=activity_row.kind; target_member:=new."memberId";
    if tg_op='UPDATE' then
      if category<>'meetings' or row(old.share_amount,old.share_paid_at) is not distinct from row(new.share_amount,new.share_paid_at) then return new; end if;
      subject:=case when new.share_paid_at is not null then 'Pagamento do rateio confirmado' else 'Rateio da reunião atualizado' end;
    else
      subject:='Presença registrada';
    end if;
    body:=activity_row.title||case when category='meetings' and new.share_amount>0 then ' · Sua cota: R$ '||replace(new.share_amount::text,'.',',') else '' end;
  elsif tg_table_name='points' then
    if tg_op='UPDATE' then
      if row(old.title,old.value,old."memberId") is not distinct from row(new.title,new.value,new."memberId") then return new; end if;
    end if;
    category:='points'; target_member:=new."memberId";
    subject:=case when tg_op='INSERT' then 'Pontuação lançada' else 'Pontuação atualizada' end;
    body:=new.title||' · '||new.value::text||' pontos';
  elsif tg_table_name='benefits' then
    if tg_op='UPDATE' then
      if row(old.title,old.status,old."memberId") is not distinct from row(new.title,new.status,new."memberId") then return new; end if;
    end if;
    category:='benefits'; target_member:=new."memberId";
    subject:=case when tg_op='INSERT' then 'Benefício registrado' else 'Benefício atualizado' end;
    body:=new.title||' · '||new.status;
  elsif tg_table_name='transactions' then
    if new.is_opening_balance or new.trail_registration_id is not null then return new; end if;
    if tg_op='UPDATE' then
      if row(old.title,old.amount,old.type,old.date,old.category) is not distinct from row(new.title,new.amount,new.type,new.date,new.category) then return new; end if;
    end if;
    category:='transactions'; destination:='admin';
    subject:=case when tg_op='INSERT' then 'Movimentação registrada' else 'Movimentação atualizada' end;
    body:=new.type||' · '||new.title||' · R$ '||replace(new.amount::text,'.',',');
  else
    return new;
  end if;

  insert into public.notification_events(type,audience,member_id,title,message,ref_month)
  values(category,destination,target_member,subject,body,reference_month);
  return new;
end;
$events$;
revoke all on function public.capture_notification_event() from public,anon,authenticated;

drop trigger if exists notice_fee_launch on public.fees;
create trigger notice_fee_launch after insert or update on public.fees for each row execute function public.capture_notification_event();
drop trigger if exists notice_activity_launch on public.activities;
create trigger notice_activity_launch after insert or update on public.activities for each row execute function public.capture_notification_event();
drop trigger if exists notice_trail_registration on public.trail_registrations;
create trigger notice_trail_registration after insert or update on public.trail_registrations for each row execute function public.capture_notification_event();
drop trigger if exists notice_attendance on public.attendance;
create trigger notice_attendance after insert or update on public.attendance for each row execute function public.capture_notification_event();
drop trigger if exists notice_points on public.points;
create trigger notice_points after insert or update on public.points for each row execute function public.capture_notification_event();
drop trigger if exists notice_benefits on public.benefits;
create trigger notice_benefits after insert or update on public.benefits for each row execute function public.capture_notification_event();
drop trigger if exists notice_transactions on public.transactions;
create trigger notice_transactions after insert or update on public.transactions for each row execute function public.capture_notification_event();

-- Teste isolado: só administrador pode criar. Não cria registros de caixa ou atividade.
create or replace function public.send_test_notification(p_member_id uuid default null)
returns uuid language plpgsql security definer set search_path='' as $test$
declare new_id uuid;
begin
  if (select public.my_role()) is distinct from 'admin' then raise exception 'Acesso negado' using errcode='42501'; end if;
  if p_member_id is not null and not exists(
    select 1 from public.profiles where "memberId"=p_member_id and role='member' and active
  ) then raise exception 'Selecione um integrante com conta ativa.'; end if;
  if p_member_id is null then
    insert into public.notification_events(type,audience,user_id,title,message)
    values('test','user',(select auth.uid()),'Notificação de teste','Se esta mensagem apareceu, a central de avisos está funcionando.')
    returning id into new_id;
  else
    insert into public.notification_events(type,audience,member_id,title,message)
    values('test','member',p_member_id,'Notificação de teste','Mensagem de teste da diretoria. Nenhum lançamento financeiro ou de pontos foi realizado.')
    returning id into new_id;
  end if;
  return new_id;
end;
$test$;
revoke all on function public.send_test_notification(uuid) from public,anon;
grant execute on function public.send_test_notification(uuid) to authenticated;

-- Realtime quando disponível. A interface também consulta a cada minuto.
do $rt$
begin
  if exists(select 1 from pg_catalog.pg_publication where pubname='supabase_realtime') then
    if not exists(select 1 from pg_catalog.pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='notification_events') then
      alter publication supabase_realtime add table public.notification_events;
    end if;
    if not exists(select 1 from pg_catalog.pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='announcements') then
      alter publication supabase_realtime add table public.announcements;
    end if;
  end if;
exception when insufficient_privilege then
  raise notice 'Realtime não configurado; atualização periódica continuará funcionando.';
end;
$rt$;


-- Migração 14: Web Push

-- Web Push: nenhuma chave privada nem assinatura fica acessível pelo navegador.
create extension if not exists pg_net with schema extensions;
create schema if not exists vault;
create extension if not exists supabase_vault with schema vault;
create table if not exists public.push_subscriptions (
  endpoint text primary key check(length(endpoint)<=2048),
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  p256dh text not null,
  auth_secret text not null,
  updated_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from public,anon,authenticated;
grant select,insert,update,delete on public.push_subscriptions to service_role;

-- Uma fila por lançamento. Não envia avisos antigos ao instalar o app.
create table if not exists public.push_jobs (
  id uuid primary key default gen_random_uuid(),
  source text not null check(source in ('notification_events','announcements')),
  source_id uuid not null,
  created_at timestamptz not null default now(),
  status text not null default 'pending' check(status in ('pending','sending','accepted','partial','failed','no_devices','skipped')),
  accepted integer not null default 0,
  failed integer not null default 0
);
create index if not exists push_jobs_created_idx on public.push_jobs(created_at);
alter table public.push_jobs enable row level security;
revoke all on public.push_jobs from public,anon,authenticated;
grant select,insert,update,delete on public.push_jobs to service_role;

-- A configuração fica no Vault: os valores são definidos somente pelo dono do projeto.
-- A chamada HTTP é assíncrona; se o push falhar, o lançamento original continua válido.
create or replace function public.enqueue_mobile_push()
returns trigger language plpgsql security definer set search_path='' as $push$
declare
  job uuid;
  hook_url text;
  hook_secret text;
begin
  if tg_table_name='announcements' then
    if new.date>(now() at time zone 'America/Sao_Paulo')::date then return new; end if;
    if tg_op='UPDATE' then
      if row(old.title,old.message,old.date) is not distinct from row(new.title,new.message,new.date) then return new; end if;
    end if;
  end if;
  insert into public.push_jobs(source,source_id) values(tg_table_name,new.id) returning id into job;
  begin
    select decrypted_secret into hook_url from vault.decrypted_secrets where name='os_preparados_push_url';
    select decrypted_secret into hook_secret from vault.decrypted_secrets where name='os_preparados_push_secret';
    if hook_url is not null and hook_secret is not null then
      perform net.http_post(url:=hook_url,body:=jsonb_build_object('jobId',job),
        headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||hook_secret),timeout_milliseconds:=60000);
    end if;
  exception when others then
    -- Não registrar segredos ou interromper a operação de negócio.
    raise warning 'Web Push: não foi possível solicitar o envio.';
  end;
  return new;
exception when others then
  raise warning 'Web Push: não foi possível criar a fila.';
  return new;
end;
$push$;
revoke all on function public.enqueue_mobile_push() from public,anon,authenticated;
drop trigger if exists mobile_push_events on public.notification_events;
create trigger mobile_push_events after insert on public.notification_events for each row execute function public.enqueue_mobile_push();
drop trigger if exists mobile_push_announcements on public.announcements;
create trigger mobile_push_announcements after insert or update on public.announcements for each row execute function public.enqueue_mobile_push();

-- A lista de destinatários é calculada no momento do envio, com a mesma audiência da central.
create or replace function public.mobile_push_targets(p_job uuid)
returns table(endpoint text,user_id uuid,p256dh text,auth_secret text)
language sql stable security definer set search_path='' as $targets$
 select s.endpoint,s.user_id,s.p256dh,s.auth_secret
 from public.push_jobs j
 join public.push_subscriptions s on true
 join public.profiles p on p.user_id=s.user_id
 left join public.notification_events n on j.source='notification_events' and n.id=j.source_id
 left join public.announcements a on j.source='announcements' and a.id=j.source_id
 where j.id=p_job and j.status='sending' and p.active
 and p.role in ('admin','member')
 and (
   (a.id is not null and a.date<=(now() at time zone 'America/Sao_Paulo')::date)
   or (n.id is not null and (
     n.audience='group'
     or (n.audience='admin' and p.role='admin')
     or (n.audience='member' and (p.role='admin' or p."memberId"=n.member_id))
     or (n.audience='user' and p.user_id=n.user_id)
   ))
 )
 order by s.endpoint
$targets$;
revoke all on function public.mobile_push_targets(uuid) from public,anon,authenticated;
grant execute on function public.mobile_push_targets(uuid) to service_role;
grant select on public.notification_events,public.announcements,public.profiles to service_role;
commit;


-- Os Preparados System — execute após 14_push_celular.sql.
-- Não apaga registros, não altera caixa/pontuação e não precisa de novas chaves.
begin;
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

alter table public.notification_events
  add column if not exists reminder_day date,
  add column if not exists reminder_key text,
  add column if not exists reminder_ref uuid;
alter table public.notification_events drop constraint if exists notification_events_type_check;
alter table public.notification_events add constraint notification_events_type_check
 check(type in ('fees','trails','meetings','birthdays','points','benefits','transactions','test'));
create unique index if not exists notification_events_reminder_key_idx on public.notification_events(reminder_key);

create table if not exists public.daily_reminder_runs(
 day date primary key, executed_at timestamptz not null default now(),
 events_created integer not null default 0, announcements_queued integer not null default 0
);
alter table public.daily_reminder_runs enable row level security;
revoke all on public.daily_reminder_runs from public,anon,authenticated;

-- 29/02: em ano não bissexto, comemoração em 28/02.
create or replace function public.birthday_on(p_birth date,p_year integer)
returns date language sql immutable strict set search_path='' as $birthday$
 select make_date(p_year,extract(month from p_birth)::int,1)
  + (least(extract(day from p_birth)::int,
      extract(day from (make_date(p_year,extract(month from p_birth)::int,1)+interval '1 month - 1 day'))::int)-1)
$birthday$;

-- Prioriza o vencimento gravado. Para registros antigos sem data, usa o dia configurado.
create or replace function public.fee_reminder_due(p_due date,p_month text,p_due_day integer)
returns date language sql immutable set search_path='' as $due$
 select coalesce(p_due,case when p_due_day between 1 and 31 and p_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
     and substring(p_month,1,4)::int between 1 and 9999
   then (p_month||'-01')::date+
    (least(p_due_day,extract(day from ((p_month||'-01')::date+interval '1 month - 1 day'))::int)-1)
   else null end)
$due$;

create or replace function public.daily_reminder_candidates(p_day date)
returns table(type text,audience text,member_id uuid,title text,message text,reminder_key text,reminder_ref uuid)
language sql stable security definer set search_path='' as $candidates$
 with pending as (
  select f."memberId" as mid,f.month,f.amount,public.fee_reminder_due(f.due_date,f.month,s.due_day) as due
  from public.fees f join public.members m on m.id=f."memberId"
  left join public.settings s on s.id=1
  where f.status='Pendente' and f.amount>0 and m.status='Ativo' and not m.fee_exempt
 ), eligible as (
  select * from pending where due<=p_day+3 or (due is null and month<=to_char(p_day,'YYYY-MM'))
 ), summaries as (
  select mid,count(*) as qty,sum(amount) as total,
   count(*) filter(where due<p_day) as overdue,count(*) filter(where due=p_day) as today,
   count(*) filter(where due>p_day) as soon,
   string_agg(substring(month,6,2)||'/'||substring(month,1,4),', ' order by month) as months
  from eligible group by mid
 ), birthdays as (
  select distinct m.id,m.name,b.birthday
  from public.members m cross join lateral (
    values(public.birthday_on(m.birth,extract(year from p_day)::int)),
          (public.birthday_on(m.birth,extract(year from p_day+1)::int))
  ) b(birthday)
  where m.status='Ativo' and b.birthday in(p_day,p_day+1)
 )
 select 'fees','member',mid,
  case when overdue>0 then 'Mensalidade em atraso' when today>0 then 'Mensalidade vence hoje'
       when soon>0 then 'Mensalidade próxima do vencimento' else 'Mensalidade pendente' end,
  qty||' mensalidade(s) pendente(s) · Referências: '||months||' · Total R$ '||replace(total::text,'.',','),
  'fee:'||mid||':'||p_day,mid
 from summaries
 union all
 select a.kind,'group',null::uuid,
   (case when a.kind='trails' then 'Trilha' else 'Reunião' end)||
   (case when a.date=p_day then ' hoje' else ' amanhã' end),
   a.title||' · '||to_char(a.date,'DD/MM/YYYY')||case when coalesce(a.location,'')='' then '' else ' · '||a.location end,
   'activity:'||a.id||':'||p_day,a.id
 from public.activities a where a.kind in('meetings','trails') and a.status='Agendada' and a.date in(p_day,p_day+1)
 union all
 select 'birthdays','group',null::uuid,
  case when b.birthday=p_day then 'Aniversariante de hoje' else 'Aniversariante de amanhã' end,
  b.name||' · '||to_char(b.birthday,'DD/MM'),
  'birthday:'||b.id||':'||p_day,b.id
 from birthdays b
$candidates$;

-- Reutiliza a integração existente: comunicados preparados para uma data futura
-- entram na fila na manhã da publicação, sem repetir comunicados já enviados no dia.
create or replace function public.queue_scheduled_announcement(p_id uuid)
returns boolean language plpgsql security definer set search_path='' as $queue$
declare job uuid; hook_url text; hook_secret text;
begin
 select decrypted_secret into hook_url from vault.decrypted_secrets where name='os_preparados_push_url';
 select decrypted_secret into hook_secret from vault.decrypted_secrets where name='os_preparados_push_secret';
 if hook_url is null or hook_secret is null then return false; end if;
 insert into public.push_jobs(source,source_id) values('announcements',p_id) returning id into job;
 perform net.http_post(url:=hook_url,body:=jsonb_build_object('jobId',job),
   headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||hook_secret),timeout_milliseconds:=60000);
 return true;
exception when others then
 raise warning 'Web Push: não foi possível enfileirar comunicado programado.';
 return false;
end;
$queue$;

-- Chamada interna: idempotente e transacional. Não permite datas retroativas/futuras.
create or replace function public.generate_daily_reminders(p_day date)
returns integer language plpgsql security definer set search_path='' as $generate$
declare total integer; queued integer:=0; item record;
begin
 if p_day is distinct from (now() at time zone 'America/Sao_Paulo')::date then
   raise exception 'A data deve ser a de hoje em Brasília.';
 end if;
 insert into public.daily_reminder_runs(day) values(p_day) on conflict do nothing;
 if not found then return 0; end if;
 insert into public.notification_events(type,audience,member_id,title,message,reminder_day,reminder_key,reminder_ref)
 select c.type,c.audience,c.member_id,c.title,c.message,p_day,c.reminder_key,c.reminder_ref
 from public.daily_reminder_candidates(p_day) c on conflict(reminder_key) do nothing;
 get diagnostics total=row_count;
 for item in select a.id from public.announcements a
  where a.date=p_day and not exists(
   select 1 from public.push_jobs j where j.source='announcements' and j.source_id=a.id
    and (j.created_at at time zone 'America/Sao_Paulo')::date=p_day
  )
 loop
  if public.queue_scheduled_announcement(item.id) then queued:=queued+1; end if;
 end loop;
 update public.daily_reminder_runs set events_created=total,announcements_queued=queued where day=p_day;
 return total+queued;
end;
$generate$;

create or replace function public.run_daily_reminders()
returns integer language plpgsql security definer set search_path='' as $run$
declare local_now timestamp:=now() at time zone 'America/Sao_Paulo';
begin
 if extract(hour from local_now)<>8 then return 0; end if;
 return public.generate_daily_reminders(local_now::date);
end;
$run$;

revoke all on function public.birthday_on(date,integer) from public,anon,authenticated;
revoke all on function public.fee_reminder_due(date,text,integer) from public,anon,authenticated;
revoke all on function public.daily_reminder_candidates(date) from public,anon,authenticated;
revoke all on function public.queue_scheduled_announcement(uuid) from public,anon,authenticated;
revoke all on function public.generate_daily_reminders(date) from public,anon,authenticated;
revoke all on function public.run_daily_reminders() from public,anon,authenticated;

-- Avisos da manhã são restritos a integrantes ativos e administradores.
-- A cobrança individual não dispara push para todos os administradores.
drop policy if exists notification_events_daily_active on public.notification_events;
create policy notification_events_daily_active on public.notification_events as restrictive for select to authenticated
using (reminder_day is null or (select public.my_role())='admin' or exists(
 select 1 from public.members m where m.id=(select public.my_member_id()) and m.status='Ativo'
));

create or replace function public.mobile_push_targets(p_job uuid)
returns table(endpoint text,user_id uuid,p256dh text,auth_secret text)
language sql stable security definer set search_path='' as $targets$
 select s.endpoint,s.user_id,s.p256dh,s.auth_secret
 from public.push_jobs j
 join public.push_subscriptions s on true
 join public.profiles p on p.user_id=s.user_id
 left join public.members m on m.id=p."memberId"
 left join public.notification_events n on j.source='notification_events' and n.id=j.source_id
 left join public.announcements a on j.source='announcements' and a.id=j.source_id
 where j.id=p_job and j.status='sending' and p.active and p.role in ('admin','member')
 and (
   (a.id is not null and a.date<=(now() at time zone 'America/Sao_Paulo')::date)
   or (n.id is not null and (
     n.audience='group'
     or (n.audience='admin' and p.role='admin')
     or (n.audience='member' and (p.role='admin' or p."memberId"=n.member_id))
     or (n.audience='user' and p.user_id=n.user_id)
   ) and (
     n.reminder_day is null or (
       n.reminder_day=(now() at time zone 'America/Sao_Paulo')::date
       and (p.role='admin' or m.status='Ativo')
       and (n.type<>'fees' or (p."memberId"=n.member_id and m.status='Ativo' and not m.fee_exempt))
       and exists(select 1 from public.daily_reminder_candidates(n.reminder_day) c where c.reminder_key=n.reminder_key)
     )
   ))
 )
 order by s.endpoint
$targets$;
revoke all on function public.mobile_push_targets(uuid) from public,anon,authenticated;
grant execute on function public.mobile_push_targets(uuid) to service_role;

-- Estado das pontuações automáticas: apenas para evitar avisos repetidos.
-- O ranking continua calculado pelas confirmações, sem lançar pontos em duplicidade.
create table if not exists public.trail_point_notice_state(
 activity_id uuid not null references public.activities(id) on delete cascade,
 member_id uuid not null references public.members(id) on delete cascade,
 value integer not null check(value in(0,40,60)),
 primary key(activity_id,member_id)
);
alter table public.trail_point_notice_state enable row level security;
revoke all on public.trail_point_notice_state from public,anon,authenticated;
-- Semeia o histórico já existente sem enviar mensagens antigas.
insert into public.trail_point_notice_state(activity_id,member_id,value)
select a.id,r.mid,case when a.status='Cancelada' then 0
 when exists(select 1 from public.attendance t where t.activity=a.id and t."memberId"=r.mid) then 60 else 40 end
from public.activities a cross join lateral (
 select t."memberId" mid from public.attendance t where t.activity=a.id
 union select t."memberId" from public.trail_registrations t where t.activity=a.id
) r where a.kind='trails'
on conflict do nothing;

create or replace function public.sync_trail_point_notice(p_activity uuid)
returns void language plpgsql security definer set search_path='' as $sync$
declare a public.activities%rowtype; r record; previous integer; current_points integer;
begin
 select * into a from public.activities where id=p_activity for update;
 if not found or a.kind<>'trails' then return; end if;
 for r in
  select mid from (
   select s.member_id mid from public.trail_point_notice_state s where s.activity_id=a.id
   union select t."memberId" from public.attendance t where t.activity=a.id
   union select t."memberId" from public.trail_registrations t where t.activity=a.id
  ) ids where exists(select 1 from public.members m where m.id=ids.mid)
 loop
  current_points:=case when a.status='Cancelada' then 0
    when exists(select 1 from public.attendance t where t.activity=a.id and t."memberId"=r.mid) then 60
    when exists(select 1 from public.trail_registrations t where t.activity=a.id and t."memberId"=r.mid) then 40
    else 0 end;
  insert into public.trail_point_notice_state(activity_id,member_id,value) values(a.id,r.mid,0) on conflict do nothing;
  select s.value into previous from public.trail_point_notice_state s where s.activity_id=a.id and s.member_id=r.mid for update;
  if previous is distinct from current_points then
   update public.trail_point_notice_state set value=current_points where activity_id=a.id and member_id=r.mid;
   insert into public.notification_events(type,audience,member_id,title,message)
   values('points','member',r.mid,
     case when previous=0 then 'Pontuação da trilha confirmada' else 'Pontuação da trilha atualizada' end,
     a.title||' · '||current_points||' pontos'||case when previous>0 then ' (antes: '||previous||')' else '' end);
  end if;
 end loop;
end;
$sync$;

-- Ao fim da transação, inscrever e confirmar presença juntos envia só os 60 pontos.
create or replace function public.defer_trail_point_notice()
returns trigger language plpgsql security definer set search_path='' as $defer$
begin
 if tg_table_name='activities' then
  if old.status is distinct from new.status then perform public.sync_trail_point_notice(new.id); end if;
 elsif tg_op='DELETE' then perform public.sync_trail_point_notice(old.activity);
 elsif tg_op='INSERT' then perform public.sync_trail_point_notice(new.activity);
 else
  if old.activity is distinct from new.activity then perform public.sync_trail_point_notice(old.activity); end if;
  perform public.sync_trail_point_notice(new.activity);
 end if;
 return null;
end;
$defer$;
revoke all on function public.sync_trail_point_notice(uuid) from public,anon,authenticated;
revoke all on function public.defer_trail_point_notice() from public,anon,authenticated;
drop trigger if exists notice_auto_trail_points_registration on public.trail_registrations;
create constraint trigger notice_auto_trail_points_registration after insert or update or delete on public.trail_registrations
 deferrable initially deferred for each row execute function public.defer_trail_point_notice();
drop trigger if exists notice_auto_trail_points_attendance on public.attendance;
create constraint trigger notice_auto_trail_points_attendance after insert or update or delete on public.attendance
 deferrable initially deferred for each row execute function public.defer_trail_point_notice();
drop trigger if exists notice_auto_trail_points_activity on public.activities;
create constraint trigger notice_auto_trail_points_activity after update on public.activities
 deferrable initially deferred for each row execute function public.defer_trail_point_notice();

-- Mantém lançamentos imediatos e identifica pagamentos confirmados já na criação.
create or replace function public.capture_notification_event()
returns trigger language plpgsql security definer set search_path='' as $events$
declare
  category text;
  destination text:='member';
  target_member uuid;
  subject text;
  body text;
  reference_month text;
  activity_row public.activities%rowtype;
begin
  if tg_table_name='fees' then
    if tg_op='UPDATE' then
      if row(old.status,old.amount,old.month,old.due_date,old."memberId")
         is not distinct from row(new.status,new.amount,new.month,new.due_date,new."memberId") then return new; end if;
    end if;
    category:='fees'; target_member:=new."memberId"; reference_month:=new.month;
    subject:=case when new.status='Pago' then 'Pagamento de mensalidade confirmado'
      when new.status='Isento' then 'Mensalidade isenta'
      when tg_op='INSERT' then 'Mensalidade lançada' else 'Mensalidade atualizada' end;
    body:='Referência '||substring(new.month from 6 for 2)||'/'||substring(new.month from 1 for 4)
      ||' · R$ '||replace(new.amount::text,'.',',')
      ||case when new.due_date is null then '' else ' · Vencimento '||to_char(new.due_date,'DD/MM/YYYY') end;
  elsif tg_table_name='activities' then
    if tg_op='UPDATE' then
      if row(old.title,old.date,old.location,old.status,old.kind)
         is not distinct from row(new.title,new.date,new.location,new.status,new.kind) then return new; end if;
    end if;
    category:=new.kind; destination:='group';
    subject:=case when new.kind='trails' then 'Trilha' else 'Reunião' end
      ||case when new.status='Cancelada' then ' cancelada' when new.status='Realizada' then ' realizada'
        when tg_op='INSERT' then ' cadastrada' else ' atualizada' end;
    body:=new.title||' · '||to_char(new.date,'DD/MM/YYYY')
      ||case when coalesce(new.location,'')='' then '' else ' · '||new.location end;
  elsif tg_table_name='trail_registrations' then
    if tg_op='UPDATE' then
      if row(old.amount,old.payer,old.paid_at) is not distinct from row(new.amount,new.payer,new.paid_at) then return new; end if;
    end if;
    select * into activity_row from public.activities where id=new.activity;
    if not found then return new; end if;
    category:='trails'; target_member:=new."memberId";
    subject:=case when new.paid_at is not null then 'Pagamento de inscrição confirmado'
      when tg_op='INSERT' then 'Inscrição de trilha registrada' else 'Inscrição de trilha atualizada' end;
    body:=activity_row.title||case when new.amount is null then '' else ' · R$ '||replace(new.amount::text,'.',',') end
      ||case when new.payer is null then '' else ' · Pagamento: '||new.payer end;
  elsif tg_table_name='attendance' then
    select * into activity_row from public.activities where id=new.activity;
    if not found then return new; end if;
    category:=activity_row.kind; target_member:=new."memberId";
    if tg_op='UPDATE' then
      if category<>'meetings' or row(old.share_amount,old.share_paid_at) is not distinct from row(new.share_amount,new.share_paid_at) then return new; end if;
      subject:=case when new.share_paid_at is not null then 'Pagamento do rateio confirmado' else 'Rateio da reunião atualizado' end;
    else
      subject:=case when category='meetings' and new.share_paid_at is not null then 'Pagamento do rateio confirmado' else 'Presença registrada' end;
    end if;
    body:=activity_row.title||case when category='meetings' and new.share_amount>0 then ' · Sua cota: R$ '||replace(new.share_amount::text,'.',',') else '' end;
  elsif tg_table_name='points' then
    if tg_op='UPDATE' then
      if row(old.title,old.value,old."memberId") is not distinct from row(new.title,new.value,new."memberId") then return new; end if;
    end if;
    category:='points'; target_member:=new."memberId";
    subject:=case when tg_op='INSERT' then 'Pontuação lançada' else 'Pontuação atualizada' end;
    body:=new.title||' · '||new.value::text||' pontos';
  elsif tg_table_name='benefits' then
    if tg_op='UPDATE' then
      if row(old.title,old.status,old."memberId") is not distinct from row(new.title,new.status,new."memberId") then return new; end if;
    end if;
    category:='benefits'; target_member:=new."memberId";
    subject:=case when tg_op='INSERT' then 'Benefício registrado' else 'Benefício atualizado' end;
    body:=new.title||' · '||new.status;
  elsif tg_table_name='transactions' then
    if new.is_opening_balance or new.trail_registration_id is not null then return new; end if;
    if tg_op='UPDATE' then
      if row(old.title,old.amount,old.type,old.date,old.category) is not distinct from row(new.title,new.amount,new.type,new.date,new.category) then return new; end if;
    end if;
    category:='transactions'; destination:='admin';
    subject:=case when tg_op='INSERT' then 'Movimentação registrada' else 'Movimentação atualizada' end;
    body:=new.type||' · '||new.title||' · R$ '||replace(new.amount::text,'.',',');
  else
    return new;
  end if;

  insert into public.notification_events(type,audience,member_id,title,message,ref_month)
  values(category,destination,target_member,subject,body,reference_month);
  return new;
end;
$events$;
revoke all on function public.capture_notification_event() from public,anon,authenticated;


-- Verifica a hora local de Brasília; o nome do job impede agendamento duplicado.
select cron.schedule('os-preparados-lembretes-diarios','0 * * * *','select public.run_daily_reminders();');
commit;
