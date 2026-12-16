-- OS PREPARADOS SYSTEM — atualização para banco existente.
-- Adiciona o número do integrante como texto para preservar zeros à esquerda.
-- Não altera ou exclui a antiga coluna motorcycle nem os dados existentes.
alter table public.members
  add column if not exists rider_number text
  check (rider_number is null or rider_number ~ '^[0-9]+$');
