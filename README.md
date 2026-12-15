# Os Preparados System

Gestão interna dos Trilheiros Os Preparados — A Tropa do Sertão, São João do Sul/SC.
Identidade provisória em preto, branco e laranja, com o visual da prévia aprovada. Não inclui o Trilhão do Sertão.

## O que está nesta versão

Next.js (App Router), React, Supabase Auth/PostgreSQL e Row Level Security (RLS). A versão usa o Supabase como fonte de dados, não os registros locais da prévia. Sem dados reais, credenciais, mensalidade ou pontos predefinidos.

- Administrador: integrantes, mensalidades, caixa, trilhas, reuniões, presenças, pontos, benefícios, comunicados, aniversariantes, relatórios e configurações.
- Integrante: cadastro próprio, mensalidades, histórico de participações, pontos, benefícios e comunicados. Não acessa o caixa geral nem os registros financeiros de outros integrantes.
- Pagamentos de mensalidades entram automaticamente no saldo. Não repita esses pagamentos como receitas manuais.
- Pontuação de trilhas e reuniões configurável e calculada a partir da participação em atividades realizadas. Alterar os pontos em configurações recalcula o histórico; valores manuais são independentes.
- Geração mensal sem duplicação por integrante e referência.
- Exportação CSV, JSON e impressão/PDF pelo navegador.
- Check-in manual pela diretoria. QR Code, criação de usuários dentro do aplicativo, recuperação de senha pelo aplicativo, sorteios automáticos, benefícios automáticos, trilha de auditoria e logo oficial ficam para a próxima etapa. Use o backup do Supabase e a recuperação de senha no painel do Supabase. O JSON exportado é uma cópia de consulta, não um restaurador automático.

## 1. Criar banco no Supabase

1. Acesse https://supabase.com/dashboard e crie **um projeto novo** chamado Os Preparados System (não use o banco da Mata).
2. Abra SQL Editor > New query.
3. Copie todo o conteúdo de `supabase/01_schema.sql` e execute UMA vez no projeto novo. Cria tabelas, RLS, políticas, gatilho e funções.
4. Abra Authentication > Users > Add user (crie o usuário com e-mail e senha que você escolher). Se necessário, marque o e-mail como confirmado. Não habilite cadastro aberto de novos usuários; use apenas provisionamento pela diretoria.
5. No SQL Editor, copie `supabase/02_criar_admin.sql`, substitua o e-mail de exemplo pelo e-mail criado e execute. Não insira senha no SQL.
6. No painel do Supabase, abra Connect (ou Project Settings > API Keys) e copie Project URL e Publishable Key. Projetos antigos podem usar anon key. Nunca use Secret Key ou service_role no frontend.

**Se você já executou a primeira versão do SQL:** não execute o schema novamente. Use apenas `supabase/04_migracao_v1_sem_tesouraria.sql`. Ele remove os perfis de acesso da antiga tesouraria, preservando contas no Auth, integrantes e todos os registros financeiros. Para um banco novo, ignore essa migração.

## 2. Rodar localmente (Windows/VS Code/Codespaces)

Extraia o ZIP. Abra a PASTA `os-preparados-system` (a que contém package.json) no VS Code. Instale Node.js 22 LTS ou 24 LTS e Git, caso ainda não tenha.

PowerShell:

```powershell
Copy-Item .env.example .env.local
notepad .env.local
npm ci
npm run dev
```

No Linux/Codespaces, troque os dois primeiros comandos por `cp .env.example .env.local` e edite o arquivo no VS Code.

No .env.local, informe os dados do seu próprio projeto:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://SEU-PROJETO.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=SUA_CHAVE_PUBLISHABLE
```

Salve e acesse http://localhost:3000. Entre com o e-mail e a senha do administrador criado no passo 1.
O arquivo .env.local é ignorado pelo Git. O arquivo .env.example não contém credenciais.

Verificação local:

```sh
npm run check
npm test
npm run build
```

## 3. Enviar para o GitHub

Crie um repositório **privado e vazio** no GitHub, chamado `os-preparados-system` (não selecione README nem licença).

No terminal da pasta que contém package.json:

```sh
git init
git add .
git commit -m "Versao inicial Os Preparados System"
git branch -M main
git remote add origin https://github.com/SEU-USUARIO/os-preparados-system.git
git push -u origin main
```

Substitua SEU-USUARIO pelo nome real da sua conta. Se Git pedir sua identidade de commit, configure `git config user.name "SEU NOME"` e `git config user.email "SEU EMAIL"` antes de executar git commit novamente. Faça login no GitHub pelo fluxo oficial. Não cole tokens no código.

## 4. Publicar na Vercel

1. Entre em https://vercel.com/dashboard com a mesma conta GitHub e selecione Add New > Project.
2. Importe `os-preparados-system`.
3. Framework preset: Next.js. Root Directory: a raiz que contém package.json. Comando de build: padrão do Next.js.
4. Antes de Deploy, adicione as variáveis em Environment Variables:
   - NEXT_PUBLIC_SUPABASE_URL
   - NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
5. Clique Deploy. Use o endereço gerado pela Vercel. Se alterar as variáveis, faça um novo deploy.
6. No Supabase, configure Authentication > URL Configuration > Site URL para o endereço definitivo da Vercel. Este projeto usa login por senha provisionado manualmente; recuperação por e-mail no frontend não está implementada.
7. Teste admin e integrante com contas separadas antes de cadastrar informações reais.

## 5. Criar integrante e liberar conta

1. No painel web, como administrador, cadastre o integrante.
2. No Supabase Table Editor > members, localize o UUID `id` dele.
3. Em Authentication > Users, crie a conta com o e-mail do integrante.
4. Copie `supabase/03_liberar_usuario.sql`. Substitua UUID, e-mail e nome. Execute o script para liberar a conta do integrante.
5. O integrante já pode entrar pelo site. Para revogar acesso, no Table Editor > profiles coloque active = false. Não apague os registros financeiros por causa de uma saída do grupo.

Não distribua senhas por grupos públicos. Use senhas individuais e fortes. Atribua admin apenas a quem realmente precisa de acesso integral. As políticas de acesso no PostgreSQL são a autoridade; os controles da interface não substituem RLS.

## Estrutura

```
app/
  page.jsx           login e estrutura da aplicação
  layout.jsx         metadados
  globals.css        identidade visual
src/
  dashboard.mjs      cadastros, telas e integração Supabase
supabase/
  01_schema.sql      banco, RLS, funções
  02_criar_admin.sql primeiro perfil autorizado
  03_liberar_usuario.sql contas individuais
  04_migracao_v1_sem_tesouraria.sql atualização opcional de banco anterior
tests/
  dashboard.test.mjs testes unitários do frontend (Supabase simulado)
.env.example         variáveis necessárias
.gitignore
package.json
package-lock.json
```

## Testes antes de usar em produção

- Administrador: criar integrante, gerar mensalidade, registrar pagamento, lançar despesa, cadastrar trilha/reunião e presença.
- Integrante: verificar que só aparecem as próprias mensalidades, presenças, pontos e benefícios e que não aparece o caixa geral.
- Conta sem perfil e conta inativa: não devem entrar.
- Usar contas distintas e apenas dados fictícios no teste. Depois conferir o SQL e as políticas no Supabase.
- Ative backups adequados e revise regras internas de mensalidade, pontos, benefícios, retenção/exclusão de dados antes de iniciar o uso real.

## Documentação

https://supabase.com/docs/guides/getting-started/tutorials/with-nextjs
https://supabase.com/docs/guides/database/secure-data
https://vercel.com/docs/git
