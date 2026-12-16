begin;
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
