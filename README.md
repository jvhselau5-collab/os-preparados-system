# Os Preparados System

Gestão interna dos Trilheiros Os Preparados — A Tropa do Sertão, São João do Sul/SC.
Identidade em preto, branco e laranja com a logo oficial dos Trilheiros Os Preparados. Não inclui o Trilhão do Sertão.

## O que está nesta versão

Next.js (App Router), React, Supabase Auth/PostgreSQL e Row Level Security (RLS). A versão usa o Supabase como fonte de dados, não os registros locais da prévia. Sem dados reais nem credenciais. A mensalidade padrão é R$ 40. Trilhas valem 60 pontos por presença confirmada ou 40 por inscrição confirmada sem presença, creditados ao salvar; pontos de reuniões são configuráveis.

- Administrador: integrantes, mensalidades, caixa, trilhas, reuniões, presenças, pontos, benefícios, comunicados, aniversariantes, relatórios e configurações.
- Integrante: cadastro próprio, mensalidades, histórico de participações, pontos, benefícios e comunicados. Não acessa o caixa geral nem os registros financeiros de outros integrantes.
- Financeiro: saldo inicial opcional, extrato consolidado, receitas e despesas manuais por categoria, filtros de mês/ano, resumo por categoria e fechamento calculado com exportação CSV e impressão/PDF. Mensalidades pagas entram como receita pela data de recebimento; inscrições pagas pelo grupo entram como despesa vinculada, sem duplicação. Inscrições pessoais e rateios de reuniões ficam fora do caixa. Não repita pagamentos automáticos manualmente.
- O saldo inicial é o valor existente que ainda não consta no extrato, lançado a partir da data de referência. Não é receita. Configure-o apenas se necessário. O fechamento é calculado pelos registros atuais e não bloqueia períodos anteriores.
- Pontuação automática ao salvar a inscrição/presença: 60 pontos ao integrante com presença confirmada, ou 40 ao inscrito sem presença (independentemente do responsável pelo pagamento), inclusive em trilhas agendadas. Não acumula 60 + 40. Trilhas canceladas ou sem inscrição/presença não pontuam. O extrato de pontos, ranking e ficha usam as confirmações salvas como fonte única; editar uma confirmação atualiza o crédito correspondente sem duplicação. A data do crédito automático exibida é a data da atividade. Os pontos de reuniões realizadas permanecem configuráveis; os lançamentos manuais são independentes. A regra atual recalcula o histórico.
- Geração mensal sem duplicação por integrante e referência.
- Exportação CSV, JSON e impressão/PDF pelo navegador.
- Notificações: central com contador de não lidas, filtros e leitura sincronizada por conta. Lembretes de mensalidades a vencer até 7 dias, atrasadas e pendentes sem vencimento definido; trilhas/reuniões agendadas e aniversários nos próximos 7 dias; comunicados dos últimos 30 dias. Atualiza com o sistema aberto, ao recuperar foco e após alterações. Administradores veem cobranças e aniversários de todos; integrantes veem seus próprios dados, atividades e comunicados gerais, além dos avisos diários de aniversários do grupo. Aniversários de 29/02 são lembrados em 28/02 nos anos não bissextos. Sem envio por WhatsApp ou e-mail; Web Push pode ser ativado por aparelho após a configuração da migração 14.
- Administração de usuários: o administrador pode criar uma conta com e-mail para cada integrante já cadastrado, bloquear/liberar o acesso e gerar uma nova senha. O integrante pode mudar a própria senha em Minha conta. As senhas geradas são exibidas apenas no resultado da operação; não são armazenadas em texto aberto pelo aplicativo. Não há envio automático de senha nem troca obrigatória no primeiro login.
- Check-in manual pela diretoria. QR Code, recuperação de senha por e-mail no aplicativo, sorteios automáticos e trilha de auditoria ainda não estão implementados. Não há benefício automático por quantidade de trilhas, conforme regra do grupo. Use o backup do Supabase e a recuperação de senha no painel do Supabase. O JSON exportado é uma cópia de consulta, não um restaurador automático.

## 1. Criar banco no Supabase

1. Acesse https://supabase.com/dashboard e crie **um projeto novo** chamado Os Preparados System (não use o banco da Mata).
2. Abra SQL Editor > New query.
3. Copie todo o conteúdo de `supabase/01_schema.sql` e execute UMA vez no projeto novo. Cria tabelas, RLS, políticas, gatilho e funções.
4. Abra Authentication > Users > Add user (crie o usuário com e-mail e senha que você escolher). Se necessário, marque o e-mail como confirmado. Não habilite cadastro aberto de novos usuários; use apenas provisionamento pela diretoria.
5. No SQL Editor, copie `supabase/02_criar_admin.sql`, substitua o e-mail de exemplo pelo e-mail criado e execute. Não insira senha no SQL.
6. No painel do Supabase, abra Connect (ou Project Settings > API Keys) e copie Project URL e Publishable Key. Projetos antigos podem usar anon key. Nunca use Secret Key ou service_role no frontend.

**Se você já executou a primeira versão do SQL:** não execute o schema novamente. Use apenas `supabase/04_migracao_v1_sem_tesouraria.sql`. Ele remove os perfis de acesso da antiga tesouraria, preservando contas no Auth, integrantes e todos os registros financeiros. Para um banco novo, ignore essa migração.

**Atualização do campo Número:** em um banco já criado, execute `supabase/05_numero_integrantes.sql` antes de publicar o frontend. A migração mantém os dados antigos de Moto no banco e cria o campo Número, opcional e composto apenas por dígitos (por exemplo, 07 ou 082). Para um banco novo, o campo já está no schema inicial.

**Atualização de isenção:** execute `supabase/06_isencao_mensalidade.sql` em um banco existente, depois das migrações anteriores quando aplicáveis. Selecione Pagante ou Isento no cadastro. Novos lançamentos de isentos são registrados com situação Isento e valor zero. Registros antigos não são alterados. O cadastro de integrantes exibe somente Nome, Número, Situação, Mensalidade e Data de nascimento; telefone e observações antigos ficam preservados no banco. Em um banco novo, o schema inicial já inclui a isenção.

**Mensalidades:** em banco existente execute `supabase/07_mensalidades_vencimento.sql` depois das outras migrações. O valor padrão passa para R$ 40; o vencimento ainda é opcional e deve ser definido em Configurações. As datas de vencimento são gravadas nos novos lançamentos; lançamentos históricos sem data não são marcados automaticamente como atrasados. Em meses mais curtos, o vencimento é limitado ao último dia do mês.

**Rateio de reuniões:** em banco existente execute apenas `supabase/08_rateio_reunioes.sql` depois das migrações anteriores. Registre as presenças e os acompanhantes. Ative a divisão apenas quando necessário. Execute também `supabase/09_rateio_reuniao_flexivel.sql` após a migração 08: permite agendar com rateio ainda a definir, sem valor e/ou presenças. As cotas são calculadas quando houver valor positivo e presentes. A soma das cotas fecha exatamente com o custo total, inclusive arredondamentos; o rateio fica separado do caixa geral. O administrador registra a baixa de cada cota e pode desfazê-la. Se houver pagamento, os valores e as presenças não podem ser alterados até desfazer as baixas. Em reuniões com rateio, altere as presenças na reunião, não no módulo Check-in.

**Inscrições de trilhas:** em banco existente, execute `supabase/10_inscricoes_trilhas.sql` depois da migração 09 e antes de atualizar o frontend. Esta edição também é compatível com a primeira edição da migração 10. Crie o evento sem valor obrigatório e depois selecione os integrantes. Para cada inscrito informe seu valor individual (em branco = a definir; zero = gratuito), pagamento pendente/pago pelo integrante/pago pelo grupo e presença. Os pagamentos pessoais só aparecem na ficha; os pagamentos pelo grupo criam uma despesa única no caixa, vinculada à inscrição. Editar ou desfazer o pagamento corrige ou remove a despesa correspondente, sem duplicação. A data da despesa é a data do registro do pagamento, preservada nas correções. Altere a despesa vinculada pela própria trilha, não no Financeiro. Ao salvar a inscrição, são atribuídos 40 pontos; ao salvar a presença, o crédito passa para 60, sem acumular, mesmo em trilha agendada. Cancelar ou remover a inscrição/presença ajusta automaticamente o crédito. Não há benefício automático por quantidade de trilhas. Cancelar evento não apaga pagamentos que efetivamente foram registrados. As presenças antigas são preservadas, e pagamentos da edição anterior sem pagador informado não criam despesas até a diretoria indicar Grupo. Inscrições não integram a dívida de mensalidades/rateios.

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
6. No Supabase, configure Authentication > URL Configuration > Site URL para o endereço definitivo da Vercel. Este projeto usa login por senha provisionado pela diretoria; recuperação por e-mail no frontend não está implementada.
7. Teste admin e integrante com contas separadas antes de cadastrar informações reais.

## 5. Criar integrante e liberar conta

1. No painel web, como administrador, cadastre o integrante.
2. No Supabase Table Editor > members, localize o UUID `id` dele.
3. Em Authentication > Users, crie a conta com o e-mail do integrante.
4. Copie `supabase/03_liberar_usuario.sql`. Substitua UUID, e-mail e nome. Execute o script para liberar a conta do integrante.
5. O integrante já pode entrar pelo site. Para revogar acesso, no Table Editor > profiles coloque active = false. Não apague os registros financeiros por causa de uma saída do grupo.

Não distribua senhas por grupos públicos. Use senhas individuais e fortes. Atribua admin apenas a quem realmente precisa de acesso integral. As políticas de acesso no PostgreSQL são a autoridade; os controles da interface não substituem RLS.

## Ficha individual do integrante

Em Integrantes, clique no nome / Ver ficha. O administrador acompanha cadastro, mensalidades (inclusive em atraso e isentas), reuniões e acompanhantes, rateios pagos e pendentes, trilhas e pontos (automáticos conforme as regras vigentes e manuais). O ranking usa a mesma ordenação da aba Pontuação e ranking. O integrante acessa apenas sua própria ficha, sem posição geral quando os dados dos demais não estão disponíveis.

O total pendente soma mensalidades já lançadas e cotas definidas ainda não pagas; reuniões com rateio a definir não geram cobrança. A consulta não altera pagamentos nem o caixa. As baixas continuam nos módulos Mensalidades e Reuniões. Para editar os cinco campos de cadastro use Editar cadastro.

A ficha individual e a regra de pontos 60/40 utilizam as tabelas já existentes após a migração de inscrições (10). Para quem já aplicou a versão final dessa migração, a alteração de pontos não requer novo SQL. O cálculo é atualizado no ranking, no histórico de pontos (origem Automático ou Manual), na ficha e na lista de inscrições, inclusive para trilhas anteriores. Os lançamentos automáticos são derivados das confirmações persistidas, não duplicados na tabela de pontos manuais.

## Atualização do financeiro (banco existente)

Se você já executou todas as migrações até a 10, faça backup e execute somente `supabase/11_financeiro.sql` integralmente no SQL Editor. O saldo inicial é opcional e não altera as movimentações anteriores. Suba os arquivos atualizados para o GitHub e aguarde o deploy. Em Financeiro, escolha o período e confira o fechamento. A exportação inclui todos os registros do período escolhido, independentemente da busca ou de filtros de origem/tipo/categoria.

## Administração de usuários (atualização opcional)

O módulo reutiliza a tabela `profiles` e as políticas de segurança que já existem. Não precisa de nova migração SQL se você aplicou as anteriores.

1. No Supabase, acesse Project Settings > API Keys > Secret keys e copie a chave secreta do projeto (começa com `sb_secret_`).
2. Na Vercel, no projeto Os Preparados System, abra Environment Variables e adicione `SUPABASE_SECRET_KEY` com o valor da Secret key. Selecione Production (e Preview/Development apenas se necessário e seguro). Não use NEXT_PUBLIC_, não coloque a chave no GitHub, em .env.example ou no navegador.
3. Para teste local, utilize somente `.env.local` ignorado pelo Git. Faça o deploy após configurar a variável.
4. Entre como administrador e abra Administração de usuários. Crie um acesso para um integrante já cadastrado, confira o e-mail e copie a senha gerada para entregar diretamente ao titular. O sistema confirma o e-mail administrativamente, não envia mensagens.
5. O integrante entra com seu e-mail e a senha fornecida, e pode alterá-la na área Minha conta. O administrador pode gerar uma nova senha sem saber a anterior ou bloquear/liberar o acesso sem apagar os registros. As contas administrativas existentes são gerenciadas no Supabase.

A API usa o JWT do usuário e consulta o perfil ativo antes de usar a chave privilegiada no servidor. Perfil inativo não pode consultar dados protegidos pelas RLS. A interface revalida o perfil ao recuperar foco e a cada minuto enquanto a página está visível. Sessões antigas podem conservar dados já carregados; bloquear o acesso não apaga dados que já foram visualizados. Mudar a senha não garante revogação instantânea de todos os tokens já emitidos. Não ative cadastro público em Authentication.

## Atualização de notificações (banco existente)

Se já aplicou todas as migrações até a 11, execute somente `supabase/12_notificacoes.sql` no SQL Editor (até commit). A migração grava somente os marcadores de leitura de cada usuário, com RLS, sem duplicar as informações dos cadastros ou enviar mensagens externas. Faça o deploy do código atualizado e abra **Notificações** pelo sino ou menu. Teste com contas de administrador e integrante. A central usa os registros atuais: avisos resolvidos ou atividades passadas deixam de aparecer, mas os marcadores de leitura continuam armazenados.

## Notificações de novos lançamentos e testes

Após a migração 12, execute somente `supabase/13_notificacoes_lancamentos.sql` integralmente. Eventos de novas mensalidades, baixas, atividades, inscrições, presenças/rateios, pontos, benefícios e movimentações manuais são gravados junto das respectivas operações. Os comunicados usam a data de publicação e aparecem pela central existente. Avisos de lançamento e teste ficam na central por 30 dias; os lembretes anteriores continuam funcionando. A atualização é feita por Supabase Realtime quando disponível, com consulta periódica a cada minuto como alternativa.

No menu Notificações, clique em Enviar teste. Escolha a própria conta ou um integrante com login ativo. O teste não altera valores nem pontos. Para verificar a integração dos gatilhos no seu banco, use opcionalmente `supabase/tests/test_notificacoes_lancamentos.sql` (transação de teste com rollback); não execute como migração. Resultados reais do Realtime e dos gatilhos devem ser conferidos no projeto publicado. A migração 14 acrescenta Web Push fora do aplicativo; consulte GUIA_PUSH.md.

## Web Push e aplicativo instalável

Para o envio ao iPhone bloqueado, siga o passo a passo em [GUIA_PUSH.md](GUIA_PUSH.md). A migração 14 usa assinaturas privadas, fila, Vault e chamadas assíncronas ao Vercel.

## Estrutura

```
app/
  page.jsx           login e estrutura da aplicação
  layout.jsx         metadados
  globals.css        identidade visual
  api/admin/users/route.js API protegida de administração
src/
  dashboard.mjs      cadastros, telas e integração Supabase
  server/admin-users.mjs regras de autorização e provisionamento no servidor
supabase/
  01_schema.sql      banco, RLS, funções
  02_criar_admin.sql primeiro perfil autorizado
  03_liberar_usuario.sql contas individuais
  04_migracao_v1_sem_tesouraria.sql atualização opcional de banco anterior
  05_numero_integrantes.sql atualização do campo Número
  06_isencao_mensalidade.sql atualização de isenção de mensalidade
  07_mensalidades_vencimento.sql filtros, valor padrão e vencimentos
  08_rateio_reunioes.sql divisão opcional dos gastos das reuniões
  09_rateio_reuniao_flexivel.sql agendar antes de definir gastos/presenças
  10_inscricoes_trilhas.sql inscrições e pagamentos, separadas das presenças
  11_financeiro.sql saldo inicial protegido e extrato consolidado
  12_notificacoes.sql marcadores pessoais de leitura e função de baixa
  13_notificacoes_lancamentos.sql eventos de lançamentos e testes em tempo real
  14_push_celular.sql fila e inscrições Web Push
  configurar_push_vault.sql modelo de configuração privada (não migração)
  tests/test_notificacoes_lancamentos.sql teste opcional dos gatilhos com rollback
tests/
  dashboard.test.mjs testes unitários do frontend (Supabase simulado)
  admin-users.test.mjs testes da API de administração (Supabase simulado)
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

## Lembretes automáticos no celular (migração 15)

Em projetos existentes, após as migrações até 14 e a configuração Web Push, execute somente `supabase/15_lembretes_automaticos.sql` no SQL Editor. Copie o arquivo inteiro, sem substituir parâmetros, e execute sem seleção parcial. Não execute novamente o esquema inicial no banco existente. O job usa a extensão Supabase Cron e verifica a hora de Brasília; às 8h de cada dia cria os avisos do dia uma única vez.

| Aviso | Momento |
|---|---|
| Mensalidades pendentes | Diariamente a partir de 3 dias antes do vencimento, incluindo o dia e os dias em atraso, até marcar Pago ou Isento. |
| Reuniões e trilhas agendadas | Véspera e dia, às 8h. |
| Aniversários | Véspera e dia, às 8h, para todos os integrantes ativos e administração. |
| Comunicados | Na publicação. Se programado para uma data futura, às 8h da data. |
| Pontos e pagamentos | Imediatamente após o lançamento/confirmação; pontos automáticos de trilha seguem 60/40, não cumulativos. |

Cobranças são agrupadas em um único lembrete por integrante por dia, sem envio diário de cobrança para a conta de administrador de terceiros. Não há avisos diários para isentos/inativos. Registros sem vencimento usam o dia em Configurações quando disponível; sem dia definido, mensalidades pendentes do mês atual/anterior recebem lembrete diário sem prazo definido. A central preserva os lembretes antecipados internos. Avisos programados ficam visíveis no dia corrente; lançamentos imediatos permanecem por 30 dias. Aniversários de 29/02 são lembrados em 28/02 em anos não bissextos.

Mantenha os valores Web Push configurados anteriormente; quem ativou não precisa conceder uma nova permissão. O grupo recebe somente nos aparelhos vinculados a contas habilitadas, sujeito a rede/permissão/sistema operacional. O job não altera caixas, mensalidades ou pontuação, apenas cria notificações.

Para verificar o job e o histórico (apenas leitura):
```sql
select jobname,schedule,active from cron.job where jobname='os-preparados-lembretes-diarios';
select * from public.daily_reminder_runs order by day desc limit 10;
select type,title,reminder_day from public.notification_events where reminder_day is not null order by created_at desc limit 20;
```

O primeiro registro aparece na próxima execução das 8h. Não execute manualmente a função de geração para testar (ela encaminha avisos reais). Utilize Enviar teste na central ou Minha conta. Para pré-visualizar quantidades sem enviar:
```sql
select type,count(*) from public.daily_reminder_candidates((now() at time zone 'America/Sao_Paulo')::date) group by type;
```

## Relatórios gerenciais (sem nova migração)

Em **Relatórios**, disponível somente para administradores, selecione o tipo, ano e mês, ou Todo o histórico. A tela começa no mês corrente. Há relatório geral, financeiro, mensalidades/inadimplência, pontuação/ranking e trilhas/reuniões.

- Financeiro: saldo anterior, saldo inicial, entradas, saídas, saldo final, categorias e extrato. Mensalidades recebidas são computadas pela data da baixa, não pelo mês de referência. Movimentos sem data estão somente no histórico total.
- Mensalidades: valores pagos, pendentes, vencidos, quantidade de isentas, débitos agrupados por integrante e todas as referências selecionadas. A situação é a atual; o filtro não reconstrói o estado histórico em uma data passada. Pendências sem data de vencimento não são classificadas como atraso.
- Pontuação: ranking pela mesma regra de confirmação das trilhas (60 presença ou 40 inscrição sem presença, sem acumular), pontos manuais e eventuais pontos configurados por reunião realizada. Usa a data das atividades/lançamentos; mantém integrantes com histórico, inclusive os inativos.
- Trilhas e reuniões: inscrições, presenças, acompanhantes, inscrições pagas por cada responsável, e rateios pagos/pendentes. O rateio não integra o caixa; valores de inscrições na seção de atividades usam a data da trilha, enquanto o financeiro usa a data do movimento.
- Imprimir / PDF abre a interface de impressão do navegador com a logo oficial, período e relatório selecionado. No computador, escolha **Salvar como PDF**. Os relatórios extensos podem ocupar várias páginas; filtros e navegação não são impressos.
- CSV financeiro respeita ano e mês selecionados, independentemente do tipo de relatório exibido. Backup JSON continua disponível para exportar os registros completos autorizados.

Esta atualização é somente de consulta e apresentação: não requer alteração no banco nem novas chaves. Mantenha as permissões RLS do Supabase e a migração 15 já configurada.
