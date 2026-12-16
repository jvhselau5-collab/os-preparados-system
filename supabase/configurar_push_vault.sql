-- CONFIGURAÇÃO PRIVADA, NÃO É MIGRAÇÃO. Execute após 14_push_celular.sql e o deploy.
-- Substitua os dois exemplos diretamente no SQL Editor do Supabase.
-- Não copie os valores reais para o GitHub nem para o chat.
do $config$
declare
  hook_url text := 'https://SEU-DOMINIO.vercel.app/api/push/dispatch';
  hook_secret text := 'COLE_AQUI_O_PUSH_WEBHOOK_SECRET_GERADO';
  existing_id uuid;
begin
  if hook_url like '%SEU-DOMINIO%' or hook_url !~ '^https://[^/]+/api/push/dispatch$'
     or hook_secret !~ '^[0-9a-f]{64}$' then
    raise exception 'Substitua o domínio real e o PUSH_WEBHOOK_SECRET de 64 caracteres.';
  end if;
  select id into existing_id from vault.secrets where name='os_preparados_push_url';
  if existing_id is null then perform vault.create_secret(hook_url,'os_preparados_push_url');
  else perform vault.update_secret(existing_id,hook_url); end if;
  select id into existing_id from vault.secrets where name='os_preparados_push_secret';
  if existing_id is null then perform vault.create_secret(hook_secret,'os_preparados_push_secret');
  else perform vault.update_secret(existing_id,hook_secret); end if;
end;
$config$;
