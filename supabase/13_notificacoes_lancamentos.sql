begin;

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

commit;
