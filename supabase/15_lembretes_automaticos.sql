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
