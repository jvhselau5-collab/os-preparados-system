-- OS PREPARADOS SYSTEM — execute UMA VEZ em um projeto Supabase NOVO.
-- Não execute no banco dos Trilheiros da Mata.
begin;
create table public.members (
 id uuid primary key default gen_random_uuid(), name text not null check (length(trim(name))>0),
 phone text, birth date, motorcycle text, status text not null default 'Ativo' check(status in ('Ativo','Inativo')), notes text,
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
 paid_at timestamptz, created_at timestamptz not null default now()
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
 fee numeric(12,2) check(fee>=0), "trailPoints" numeric(10,2) check("trailPoints">=0),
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

-- Geração mensal idempotente: não sobrescreve mensalidades existentes.
create function public.generate_fees(p_month text,p_amount numeric) returns integer
 language plpgsql security invoker set search_path='' as $$
declare inserted_count integer;
begin
 if (select public.my_role()) is distinct from 'admin' then raise exception 'Acesso negado'; end if;
 if p_month is null or p_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' or p_amount is null or p_amount<0 then raise exception 'Dados inválidos'; end if;
 insert into public.fees("memberId",month,amount,status)
 select id,p_month,p_amount,'Pendente' from public.members where status='Ativo'
 on conflict ("memberId",month) do nothing;
 get diagnostics inserted_count=row_count;
 return inserted_count;
end $$;
revoke all on function public.generate_fees(text,numeric) from public,anon;
grant execute on function public.generate_fees(text,numeric) to authenticated;
commit;
