-- TESTE OPCIONAL, execute somente depois da migração 13.
-- O ROLLBACK ao final remove todos os dados fictícios e avisos do teste.
begin;
do $check$
declare
  m uuid:=gen_random_uuid();
  f uuid:=gen_random_uuid();
  a uuid:=gen_random_uuid();
  p uuid:=gen_random_uuid();
  label text:='[TESTE TEMPORÁRIO] '||gen_random_uuid()::text;
  n integer;
begin
  insert into public.members(id,name,status,fee_exempt) values(m,label,'Ativo',false);
  insert into public.fees(id,"memberId",month,amount,status,due_date) values(f,m,'2099-01',40,'Pendente','2099-01-10');
  select count(*) into n from public.notification_events where member_id=m and title='Mensalidade lançada';
  if n<>1 then raise exception 'Falhou: aviso de lançamento da mensalidade'; end if;
  update public.fees set status='Pago' where id=f;
  select count(*) into n from public.notification_events where member_id=m and title='Pagamento de mensalidade confirmado';
  if n<>1 then raise exception 'Falhou: aviso de pagamento'; end if;
  update public.fees set status='Pago' where id=f;
  select count(*) into n from public.notification_events where member_id=m and title='Pagamento de mensalidade confirmado';
  if n<>1 then raise exception 'Falhou: pagamento duplicado'; end if;
  insert into public.activities(id,kind,title,date,status) values(a,'trails',label,'2099-02-01','Agendada');
  select count(*) into n from public.notification_events where audience='group' and title='Trilha cadastrada' and message like label||'%';
  if n<>1 then raise exception 'Falhou: aviso de trilha futura'; end if;
  insert into public.points(id,"memberId",title,value,date) values(p,m,label,10,'2099-01-01');
  select count(*) into n from public.notification_events where member_id=m and title='Pontuação lançada';
  if n<>1 then raise exception 'Falhou: aviso de pontuação'; end if;
end;
$check$;
select 'PASSOU: lançamento, baixa, ausência de duplicação, trilha futura e pontos. Dados serão revertidos.' as resultado;
rollback;
