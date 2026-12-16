-- Rateio opcional de reuniões. Cada integrante e acompanhante conta uma cota.
-- O rateio é separado do caixa geral e não modifica mensalidades.
begin;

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
    if p_split_total is null or p_split_total<=0 or p_split_total>9999999999.99
      or p_split_total<>round(p_split_total,2) or people_count=0
    then raise exception 'Informe o valor total e selecione os presentes'; end if;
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
    case when p_split_enabled then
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
commit;
