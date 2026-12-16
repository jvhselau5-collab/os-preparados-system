# Os Preparados — notificações no celular

O Web Push funciona em iPhone/iPad a partir do iOS/iPadOS 16.4, com o site adicionado à Tela de Início como aplicativo e permissão concedida pelo usuário. Android e navegadores desktop compatíveis também podem ativar. Não é necessário publicar na App Store.

## 1. Supabase
No projeto atual, rode a migração `supabase/14_push_celular.sql` inteira no SQL Editor. Ela pressupõe que as migrações 1–13 já estejam instaladas. Não rode o SQL inicial num banco existente. A fila é criada para novos lançamentos e comunicados, sem enviar retroativamente os antigos.

## 2. GitHub / Codespaces
Substitua as pastas completas app, src, public, scripts, supabase e tests, mais package.json, package-lock.json, README.md e GUIA_PUSH.md. Não apague app/layout.jsx.
Antes de substituir, use `git pull --ff-only origin main` em uma árvore de trabalho limpa. Após substituir, execute:
```bash
npm ci
npm run check
npm test
npm run build
npm run push:keys
```
O último comando gera três chaves e uma linha de contato. Execute apenas uma vez e guarde a saída de forma privada. Não compartilhe print nem cole as chaves no chat/GitHub. Se mudar a chave VAPID, os aparelhos terão de reativar.

## 3. Vercel
Em Environment Variables do projeto, cadastre os valores gerados:
- VAPID_PUBLIC_KEY
- VAPID_PRIVATE_KEY
- PUSH_WEBHOOK_SECRET
- VAPID_SUBJECT — mailto: seguido de um e-mail válido do administrador.
O SUPABASE_SECRET_KEY, NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY já configurados permanecem. Nenhuma chave privada deve ter prefixo NEXT_PUBLIC_.
Selecione Production e salve. Publique o código:
```bash
git add app src public scripts supabase tests package.json package-lock.json README.md GUIA_PUSH.md .env.example
git commit -m "Adicionar Web Push no celular"
git push origin main
```
Aguarde o deploy Ready na Vercel. Se já publicou antes de salvar variáveis, faça Redeploy. Use o domínio público de produção, sem Deployment Protection que bloqueie o webhook.

## 4. Conectar Supabase ao Vercel
Abra `supabase/configurar_push_vault.sql` no editor do Codespaces, copie o modelo e cole no SQL Editor do Supabase.
Substitua SEU-DOMINIO pelo domínio real de produção da Vercel (ou substitua a URL inteira, mantendo /api/push/dispatch) e COLE_AQUI_O_PUSH_WEBHOOK_SECRET_GERADO pela mesma chave adicionada na Vercel.
Rode o SQL completo. Não salve a versão preenchida no GitHub.
O gatilho usa pg_net para enviar o ID da fila à API protegida, em segundo plano. O servidor verifica a chave e calcula os aparelhos das contas ativas conforme a audiência da notificação.

## 5. Instalar e testar no iPhone
- Abra o domínio de produção no Safari; toque em Compartilhar → Adicionar à Tela de Início. Se houver opção Abrir como aplicativo web, deixe ligada. Toque em Adicionar.
- Abra o ícone Os Preparados e faça login. Vá em Notificações → Ativar notificações e permita a solicitação do iOS.
- Na primeira ativação, o teste é enviado automaticamente e o painel de ativação desaparece da central. Para outro teste ou para desativar, acesse Minha conta. Se o serviço aceitar, confira a notificação; isso não comprova entrega até vê-la no iPhone.
- Bloqueie a tela. No computador, entre na mesma conta e use Notificações → Enviar teste → Somente minha conta. O iPhone deve receber o push.
- Crie um NOVO comunicado com a data de hoje (não apenas um antigo já cadastrado). Confira a tela bloqueada de uma conta de integrante ativa com push autorizado.
- Para apresentar na tela bloqueada: Ajustes → Notificações → Os Preparados → Permitir Notificações / Tela Bloqueada. Confira Wi-Fi/dados, modo Foco e resumo agendado, se houver.

## Diagnóstico
No SQL Editor, consulte somente a fila sem expor assinaturas ou segredos:
```sql
select source,status,accepted,failed,created_at
from public.push_jobs
order by created_at desc limit 15;
```
pending: o webhook ainda não processou; confira o Vault e o domínio, as variáveis e os logs da Vercel.
sending: processamento em andamento ou interrompido.
no_devices: nenhum destinatário com aparelho registrado.
accepted: provedor aceitou a mensagem (não significa que foi exibida).
partial/failed: envio parcial ou recusado; verifique a configuração, desative e reative no aparelho e gere novo teste.
skipped: evento removido/expirado.
Não há reenvio automático de falhas nesta versão. Testes novos não alteram pontos nem caixa. No logout normal, o vínculo com a conta é removido do servidor, preservando a inscrição local quando possível. Ao entrar com a mesma conta e com permissão já concedida, a inscrição ainda válida é restaurada sem outro teste. Se o desligamento falhar, desative nos ajustes do aparelho. Cada integrante ativa no próprio aparelho. Só contas ativas são selecionadas. Valores e detalhes de lançamentos privados ficam dentro do sistema; comunicados e eventos gerais mostram título e trecho do texto. Não há WhatsApp/e-mail, nem push agendado para lembretes de vencimento/aniversário ou comunicados futuros; esses continuam na central interna. 
