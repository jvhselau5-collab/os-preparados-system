begin;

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

commit;
