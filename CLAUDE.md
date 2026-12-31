# Vôlei de Terça & Vôlei Meme Brasil — instruções do projeto

Dois dashboards de vôlei recreativo, em produção, usados semanalmente por dois
grupos reais. Single-file HTML + Google Apps Script + Google Sheets. Sem
framework, sem build step — é só abrir o `.html` e funciona.

## Arquivos e o que cada um é

| Arquivo | O que é |
|---|---|
| `volei-dashboard.html` | App do Vôlei de Terça — completo (HTML+CSS+JS num arquivo só) |
| `volei-meme-dashboard.html` | App do Vôlei Meme Brasil — mesma estrutura, identidade visual diferente |
| `apps-script-codigo.gs` | Backend do Terça (script **vinculado** à planilha) |
| `apps-script-codigo-volei-meme.gs` | Backend do Meme (script **avulso**, usa `openById`) |
| `sw.js` | Service Worker — de propósito **sem cache nenhum**, só existe pra deixar o app instalável (PWA) |

Hospedagem: GitHub Pages. **Links oficiais (desde 2026-10-12): `https://memberstars.com/volei/` e `https://memberstars.com/voleimeme/`** — o domínio próprio do MemberStars configurado na conta `libertsapp` faz o antigo `libertsapp.github.io/...` redirecionar (301) pra lá. Pro navegador são sites DIFERENTES: app instalado pelo link antigo parou de receber notificação (push/instalação/permissão são por site) e precisa reinstalar pelo link novo (o aviso do topo, v17.1, pede isso). O Terça também sai em
`https://voleiterca.vercel.app` (e `https://libertsapp-volei.vercel.app`, mesmo projeto) (Vercel ligado ao repo; `vercel.json` monta a pasta `publicar/` só com
`volei-dashboard.html`→`index.html` + `sw.js`, a cada push na `main`). Endereço novo de hospedagem = acrescentar a
origem no segredo `ORIGENS_PERMITIDAS` da função (Supabase) e nas "Origens JavaScript autorizadas" do Client ID do Google. Os
`.gs` **não rodam a partir daqui de verdade** — vivem no editor do Google
Apps Script. Copiar/colar manual, sempre.

## 🔴 Regra de ouro: TERÇA PRIMEIRO, MEME SÓ COM AUTORIZAÇÃO

Os dois apps têm a mesma base de código — mesma funcionalidade, pele
diferente (cores, nome, logo). Mas a partir de agora, **nenhuma mudança é
replicada automaticamente**. O fluxo obrigatório é:

1. Implementar a mudança **só no `volei-dashboard.html`** (e no
   `apps-script-codigo.gs`, se for o caso)
2. Validar sintaxe e testar (ver seções abaixo)
3. Mostrar o resultado e **parar** — esperar autorização explícita antes de
   tocar em qualquer arquivo do Meme
4. Só depois de autorizado, replicar a mesma mudança pro
   `volei-meme-dashboard.html` (e `apps-script-codigo-volei-meme.gs`)

**Nunca edite os dois arquivos ao mesmo tempo por conta própria.** Se não
estiver claro se uma tarefa já foi autorizada a replicar, pergunte antes de
mexer no Meme.

## Validação obrigatória depois de qualquer mudança em JS

```bash
python3 -c "
import re
content = open('volei-dashboard.html').read()
m = re.search(r'<script>(.*)</script>', content, re.S)
open('/tmp/check.js','w').write(m.group(1))
"
node --check /tmp/check.js
```

Isso pega erro de sintaxe (parêntese sobrando, vírgula faltando) antes de
qualquer coisa ir pro ar. Rode em qualquer arquivo editado, sempre — Terça
primeiro; Meme só depois de autorizado.

Pra mudanças no `.gs`: `node --check arquivo.gs` funciona igual (é JS válido).

## Testando lógica não-trivial

Qualquer mudança em algoritmo (sorteio, cálculo de emblema, ranking, etc.)
merece um teste real antes de entregar — não só "parece certo". Padrão usado
nesse projeto: escrever um script Node.js autônomo (`/tmp/test_algo.js`)
simulando cenários realistas (incluindo casos de borda: empate, time sem
mulher suficiente, jogador sem nota cadastrada) e rodando várias vezes quando
há aleatoriedade envolvida (ex: 200 simulações do sorteio, checando que a
regra nunca é violada).

## Depois de qualquer mudança

1. Validar sintaxe
2. Testar lógica não-trivial com simulação, se aplicável
3. Subir a versão no rodapé (`Ver.: X.X` — mudança pequena = +0.1, mudança
   grande/reestruturação = vira número redondo tipo `4.0`) — só no arquivo
   que foi de fato alterado nesse momento; ao replicar pro Meme depois da
   autorização, a versão dos dois volta a ficar igual
   A página **Novidades** só recebe entrada quando há FUNÇÃO NOVA (pedido do usuário, v30.2, quando a lista foi
   recomeçada): ajuste pequeno e correção sobem a versão, mas não entram lá.
4. Lembrar: mudança em `.html` precisa de `git push` pra ir pro ar (GitHub
   Pages). Mudança em `.gs` precisa ser colada manualmente no editor do
   Apps Script **e reimplantada como Nova Versão** — esse passo é fácil de
   esquecer e é a causa mais comum de "mudei mas não aconteceu nada"

## Sistema de login com Google + perfis de acesso

Implementado em 2026-09-13 (spec em `docs/superpowers/specs/2026-09-13-login-google-design.md`,
plano em `docs/superpowers/plans/2026-09-13-login-google.md` — os dois documentam o desenho
original; o resumo abaixo é o estado FINAL, já com os ajustes feitos depois do plano).

**Identidade:** login opcional via Google (Google Identity Services). Quem não loga continua
vendo tudo e fazendo check-in livre, como sempre. `GOOGLE_CLIENT_ID` é o **mesmo valor** nos
dois apps (Terça e Meme) — o Google Cloud só valida a ORIGEM (domínio), não o caminho, e os
dois ficam em `libertsapp.github.io` (só muda a subpasta). **A chave mestra foi aposentada nos dois apps (v16.0, 2026-10-10)**: não existe mais senha de admin no app nem os segredos
`ADMIN_PASSWORD` / `MEME_ADMIN_PASSWORD` (as Edge Functions passam `adminPassword: ''`, o que faz o porteiro e o `bootstrapAdmin` recusarem qualquer senha). Admin de emergência / primeiro admin = SQL no painel do Supabase (que tem 2FA), no schema do grupo:
`update usuarios set perfil = 'admin' where email = 'fulano@gmail.com';` (se a linha ainda não existe, a pessoa precisa logar uma vez antes). Mantenha sempre 2+ admins. O código morto da chave em `backend/` (porteiro, `bootstrapAdmin`, limitador de senha) segue lá, inerte: ~45 testes ainda o usam como atalho de autenticação.

**Aba `Usuarios` / `UsuariosVoleiMeme`** (criada sozinha no primeiro login): `email | nome |
perfil | jogadorId | criadoEm | jogadorIdPendente`. `jogadorId` é o vínculo APROVADO;
`jogadorIdPendente` é um pedido aguardando aprovação — nunca vinculam sozinhos: **todo pedido
de vínculo de conta→jogador precisa ser aprovado por um organizador ou admin** (existe pra
impedir que um estranho se declare "dono" de um jogador de verdade). Aprovar deixa escolher um
jogador diferente do que foi pedido, caso o palpite automático por nome tenha errado.

**Perfis e o que cada um pode** (matriz em `PERMISSOES` no `.gs` e `PERMISSOES_UI` no `.html`
— front é só conforto visual, quem manda de verdade é o backend):

| Ação | jogador | organizador | admin |
|---|---|---|---|
| Ver tudo, check-in | ✅ (livre, sem login) | ✅ | ✅ |
| Cadastrar/editar jogador, montar/lançar rodada | ❌ | ✅ | ✅ |
| Ver estrelas mesmo se admin escondeu do público | ❌ | ✅ | ✅ |
| Travar/abrir/fechar check-in | ❌ | ✅ | ✅ |
| Ver lista de usuários e aprovar/rejeitar vínculo | ❌ | ✅ (sem ver cargo de ninguém) | ✅ |
| Remover jogador/rodada, mudar visibilidade de estrelas pro público, mudar CARGO de alguém, remover usuário | ❌ | ❌ | ✅ |

Editar a própria foto (não o nome) é liberado pra qualquer perfil, inclusive `jogador`, via
exceção específica no backend (`excecaoPropriaFoto_`).

**Tela "Meu Perfil"**: estatísticas pessoais (rodadas, vitórias, aproveitamento, ranking,
sequência de presença, comparação com a média do grupo, melhor/pior parceiro), troca de foto
(apaga a antiga do Drive automaticamente) e vínculo com jogador — igual nos dois apps.

## Amistosos entre grupos (v17.0 no Terça, 2026-10-12)

Spec: `docs/superpowers/specs/2026-10-12-amistosos-entre-grupos-design.md`. Schema **compartilhado** `liga` no mesmo
projeto Supabase (`sql/liga/schema-liga.sql`, roda uma vez só, sem versão Meme; "liga" precisa estar em Exposed schemas).
Backend: `backend/amistosos.js` + `repo-liga-*.js`, injetados em `criarHandler({ liga: { repo, grupoId } })`. Cada Edge
Function só altera o lado do próprio grupo. Grupo novo = linha em `liga.grupos` + função com o `grupoId` dele. Push de
"amistoso marcado" só vai para os inscritos do grupo que aceitou (as inscrições não são compartilhadas).

## Grupos independentes (v18.0 no Terça, 2026-10-12)

Spec: `docs/superpowers/specs/2026-10-12-grupos-independentes-design.md`. Qualquer pessoa cria o app do grupo em
`volei.memberstars.com/criar`; cada grupo vive em `volei.memberstars.com/<apelido>/`. Dados de todos os grupos no schema
`grupos` (coluna `grupo_id`; `backend/cliente-do-grupo.js` aplica o grupo em toda operação), servidos pela função
`grupos-api` (`backend/grupos-api.js`). O MESMO `volei-dashboard.html` entra em "modo grupo" só no host de
`HOSTS_MODO_GRUPO`; fora dele tudo é o Terça de sempre (teste `tests/grupo-puro.test.js`). Teste local:
`npm run servidor-grupos` (memória, login `dev:<email>`). Publicação: `docs/superpowers/grupos-deploy.md`.

Vitrine pública: `GET grupos-api?lista=grupos` (`backend/vitrine-grupos.js`), usada por memberstars.com. Só nome,
cidade/UF, cor, logo, `desde` e `jogouNoMes`, mais os totais; 5 min em memória. `GRUPOS_ORIGENS_PERMITIDAS` inclui
`https://memberstars.com` (o primeiro item continua `https://volei.memberstars.com`, usado pelo web push).

## Mensalistas (v25.0 no Terça, 2026-12-28)

Jogador que paga por mês. Tudo num JSON só, na chave `mensalistas` da tabela `config` (sem SQL novo): `{ valor, dia, limite, pix, lista:
[{id, desde, ate, jogo}], espera: [{id, desde}], pagos: {'aaaa-mm': {jogadorId: {em, por, valor, lancamentoId}}} }`. Backend em `backend/mensalistas.js`;
as contas puras têm CÓPIA no HTML (bloco `<mensalistas-puro>`), e `tests/mensalistas-puro.test.js` compara as duas.
Regras decididas: só admin configura, lança/tira e marca pagamento (organizador só vê); o admin define o número de mensalistas (`limite`; 0 = as vagas) e ele nunca passa do
dobro de `checkinVagas` (v26.1); "em dia" = mês do jogo pago OU jogo até o dia do pagamento (tolerância); quem está em dia entra sozinho no
check-in ao abrir (`lancarMensalistasNoCheckin`, uma vez por data) e o jogo dele não é cobrado (🗓️) — o dinheiro entra no caixa
quando a mensalidade é marcada como paga (lançamento "Mensalidade MM/AAAA — NOME"; desfazer = estorno). Quem sai da lista ganha
`ate`, pra o financeiro dos dias antigos não mudar.
v25.1: `jogo` = horário preferido (1/2) em dia com dois jogos, móvel no check-in; "Marcar pago" aceita outro valor (`b.valor`) e,
com o check-in do mês aberto, põe na lista quem estava fora por atraso (`entrouNoCheckin`); fila de espera de mensalista
(`filaMensalista`, só admin, lançamento manual); `pix` da mensalidade + botão "Cobrar no WhatsApp"; lembrete de vencimento por push
(`avisarMensalidades` dentro do `lembreteDoDia` do agendador: 3 dias antes, no dia e no dia seguinte). Mensalidade é fixa (jogo
cancelado não gera crédito) e dar baixa é só do admin — decisões do usuário.
v25.2: `valores` = reajustes com data (`mensValorDoMes(m, mes)`; use SEMPRE ela, nunca `m.valor` direto); `pedirMensalista` (o
próprio jogador entra na fila pelo Meu Perfil, `pedido: true`); `moverMensalistasParaJogo2` ao criar o 2º jogo com o check-in aberto;
aviso a quem organiza sobre quem o lembrete não alcançou; cartão "Minha mensalidade" no Meu Perfil; "Mensalidades e avulsos por mês"
no Financeiro. Amistosos: convite pendente com o dia passado é lido como `expirado` (no banco segue `pendente`) e não pode ser aceito.
v25.3: `desde` no futuro = mensalista lançado pra começar num mês que vem (`definirMensalista` com `desdeMes`): conta em `mensAtivos`
(guarda a vaga), mas quem já começou é `mensVigentes(m, hoje)` — use ela pra cobrança, pendência e resumo; `avisos` = "já paguei"
(`avisarPagamentoMensalidade`, só avisa: a baixa segue do admin); `ausentes` = "não vou no próximo jogo" (`ausenciaMensalista`, gasto
no próximo `lancarMensalistasNoCheckin`); `removerReajusteMensalidade` (só reajuste que ainda não começou); alerta com 3 faltas em 90
dias (`MENS_FALTAS_ALERTA`); relatório do ano com CSV (`mensRelatorioAno`). Amistosos: `avisarConvitesVencidos` no `lembreteDoDia`,
botão Revanche e amistosos no Meu Perfil. Ficaram de fora por decisão do usuário: mais de um plano e pausa de um mês.

v26.1: o `limite` vai até o DOBRO de `checkinVagas` (dia com dois horários; `mensLimite` = min(limite, 2×vagas); vazio = as vagas de um jogo). Em dia de
um horário só, todos entram no jogo 1 e quem passa das vagas fica na espera do dia. Pedido do usuário.

v27.0: `comprovantes` = `{ 'aaaa-mm': { jogadorId: { caminho, tipo: 'jpg'|'pdf', em } } }` — o PRÓPRIO mensalista anexa o comprovante (foto ou PDF,
máx. 400 KB por causa do limite de 600 KB do corpo em `edge.js`) do mês atual ou do PRÓXIMO (pagar adiantado): `enviarComprovanteMensalidade`
marca também o "já paguei" e avisa quem organiza; a baixa continua SÓ do admin (decisão do usuário). `verComprovanteMensalidade` devolve um link
de 2 minutos só pra própria pessoa e pro admin; `removerComprovanteMensalidade` (a pessoa enquanto não pago; o admin sempre = recusa, com push).
O arquivo mora no COFRE privado (`backend/cofre.js`, `deps.cofre`; bucket `comprovantes`, criado sozinho no 1º envio; pastas `terca/`, `meme/`,
`grupo-<id>/`) e o caminho NUNCA vai pro app (o bloco manda `caminho: ''`). `limparComprovantesAntigos` no `lembreteDoDia` apaga após 12 meses.
Os Termos de uso citam o comprovante desde a versão 2 (v29.0).

v27.1: `antecipado: true` = a mensalidade vence no MÊS ANTERIOR (pedido do usuário: janeiro vence em 30/12; em 31/12 já está atrasada). Só
nesse modo o `dia` vai até 31 (mês mais curto = último dia). Use SEMPRE `mensVencimento(m, mes)` (cópia no app e no servidor); nunca monte a
data com `m.dia`. No antecipado não há tolerância dentro do mês: sem pagar, o mensalista não entra sozinho no check-in daquele mês. Ligar o modo
faz quem não pagou o mês corrente aparecer atrasado na hora (o app avisa o admin antes de salvar).

v27.2: fila de espera por horário (pedido do usuário): cada item de `espera` pode ter `jogo` (1|2; sem o campo = "sem horário escolhido").
`pedirMensalista` e `filaMensalista` aceitam `b.jogo`; quem não tinha horário só marca (guarda o lugar), o próprio jogador que troca de fila
vai pro fim dela, e o admin troca sem a pessoa perder o lugar. `mensFilaPosicao(m, id)` (cópia no app e no servidor) = lugar dentro da própria
fila. Lançar pela fila sem `jogo` usa o horário em que a pessoa esperava. O app só pergunta o horário quando `mensDoisHorarios(m)` (limite
acima das vagas de um jogo, algum mensalista no 2º ou fila já dividida).

v27.4: aviso de vencimento 5 dias antes (pedido do usuário; eram 3): `MENS_AVISO_DIAS` (cópia no app e no servidor) vale para o push
(`avisarMensalidades`: 5 dias antes, no dia e no dia seguinte) e para o aviso dentro do app. `mensAVencer(m, id, hoje)` devolve o mês sem
pagar que vence em até 5 dias (olha o atual e o próximo, por causa do antecipado); alimenta o quadro "Seu resumo" (`mensal.vence`) e o
cartão Minha mensalidade. Pagar antes sempre foi liberado (mês atual e o próximo): nada mudou nisso.

v27.7: mês de início escolhido pessoa por pessoa ao tocar em "Lançar" (busca ou fila; caixinha `inicioHtml`, estado `MENS_INICIO`) e sempre
editável (pedido do usuário): `definirMensalista` com `desdeMes` também adia quem JÁ começou, menos quando há mensalidade paga nos meses que
deixariam de valer (primeiro desfaz o pagamento). A tela do admin ficou em quadros (`.mens-area`) e separada por horário (`.mens-grupo h1/h2`:
1º azul, 2º laranja) quando `mensDoisHorarios(m)`.

v27.8: lançamento automático por horário (pedido do usuário; MUDA o que a v26.1 dizia do dia de um horário só). Com dois jogos no dia, o
mensalista do 1º horário entra no jogo que começa MAIS CEDO e o do 2º no mais tarde (`jogoDoMensalista` compara os horários: o "jogo 2" pode
ser o mais cedo). Com um jogo só, entram só os do 1º horário; os do 2º ficam em `mensalistasPendentes` (chave própria da `config`:
`{ data, ids }`; vai pro app em `mensalistas.pendentes` → `MENS_PENDENTES`) até quem organiza tocar em "Trazer todos os mensalistas" no
Check-in (`trazerMensalistas`, organizador e admin) ou criar o 2º jogo (`moverMensalistasParaJogo2` também lança os pendentes). Quem é do 2º
horário e paga atrasado com o check-in aberto num dia de um jogo só entra nos pendentes, não na lista.

## Campeonatos internos (v26.0 no Terça, 2026-12-28)

Página `Campeonatos` (`view-campeonatos`). Sem SQL novo: cada campeonato é um JSON na própria chave `campeonato:<id>` da tabela
`config`. Backend em `backend/campeonatos.js`: o SERVIDOR calcula chave, tabela, estatísticas e pódio e manda o bloco pronto
(`campeonatos`) no GET e na resposta de toda ação de campeonato; o HTML só desenha (bloco `<campeonatos-puro>` = sorteio dos
times e leitura do bloco, testado em `tests/campeonatos-puro.test.js`; servidor em `tests/backend/campeonatos.test.mjs`).
Formatos: `mata` (chave com folgas quando o número de times não é potência de 2; 3º lugar opcional a partir de 4 times) e `pontos`
(todos contra todos em turno único; final opcional entre os 2 primeiros). Jogo em 1 set ou melhor de 3 (`melhorDe`,
`finalMelhorDe`); vitória 3 pontos, 2×1 dá 2/1; desempate: vitórias, saldo de pontos, confronto direto, pontos feitos.
Resultado pelo placar (`lancarJogoCampeonato`) ou ao vivo (`iniciarJogoCampeonato` → `lanceCampeonato` → `fecharSetCampeonato`).
Decisões: estatísticas SEPARADAS (não entram em ranking, aproveitamento nem financeiro); um jogador só pode estar em um time
por campeonato; organizador e admin fazem tudo, excluir é só do admin; quem assiste a um jogo ao vivo na página relê o servidor
a cada 6 s (`campSincMs`). Ação nova de campeonato = entrada em `permissoes.js`, em `PERMISSOES_UI` e na lista do teste de permissões.

## Início em formato de rede social (v28.0 no Terça, 2026-12-30)

Pedido do usuário: Início inspirado no Instagram. Faixa de stories no topo (`#stories-bar`, `storiesDoInicio` → `renderStories`): 📢 Avisos,
🎂 Aniversários, 📣 Mural, ⚔️ Rivalidades, 🏐 Presença, 🏅 Recordes, 🏆 Temporada; tocar abre o visualizador em tela cheia (`abrirStories`,
z-index 450), que passa sozinho (`ST_MS`, `storyTique`). O que já foi visto fica só no aparelho (assinatura por story). O quadro dos campeões
virou post (`renderFeedCampeoes`, id `campeao:<data>`): curtida = reação ❤️ do mural (`reagir`); comentários e avisos moram num JSON só, na
chave `feed` da `config` (sem SQL novo; `backend/feed.js`, bloco `feed` no GET): `{ avisos: [{id, texto, fotoUrl, fotoArquivo, autor, autorId,
em, ate}], comentarios: { postId: [{id, jogadorId, texto, em}] } }`. Comentar = conta com vínculo aprovado (como o mural); apagar = autor ou
organizador/admin. Aviso (`postarAviso`/`removerAviso`) = organizador e admin; texto + foto opcional, validade 1/3/7/15/30 dias, push opcional.
O cartão "O grupo em números" saiu (decisão do usuário: ficou confuso); `renderMural` agora só desenha palpite e enquete. Contas puras no bloco
`<stories-puro>` (`tests/stories-front.test.js`); servidor em `tests/backend/feed.test.mjs`. `?praia=0` desliga tudo e volta o cartão de aniversário.

v28.1: o voltar do celular fecha o que está aberto por cima (pedido do usuário, "igual ao insta"): story, comentários, qualquer `.profile-overlay`
(menos os Termos), busca, menu Mais e placar deitado. Um observador (`camadasAcertar`) põe uma entrada no histórico por janela aberta e devolve
quando ela fecha pelo ✕; `camadasVoltar()` roda primeiro no `popstate`. Janela nova pendurada direto no `<body>` com uma dessas classes já entra
sozinha; classe nova de janela = acrescentar em `camadasAbertas()`.

## Bate-papo, buscas nas listas e Termos v2 (v29.0 no Terça, 2026-12-30)

Pedido do usuário: jogadores conversarem dentro do app, no grupo e individualmente. Ícone **Papo** na barra de baixo (`#tab-chat-btn`) e 💬 no
cabeçalho (`#chat-btn`) abrem a janela `.chat-ver` (z-index 440; `chatAbrir`): lista de conversas, sala do grupo e conversa particular
(`CHAT.tela` = `lista`/`sala`/`nova`; `CHAT.com` = '' é o grupo). Sem SQL novo (`backend/chat.js`): chave `chat` da `config` = `{ v, dm, msgs }`
(sala do grupo; `dm` sobe a cada mudança em QUALQUER particular) e `chat:<idA>|<idB>` = `{ v, msgs }` (particular; ids dos jogadores em ordem).
Nenhuma mensagem vai no GET público: lá só `chat: { v, dm }`, que acende a bolinha (`chatBolinha`; mudou `dm` → `resumoChat` diz se é com a
pessoa). `lerChat`/`resumoChat`/`enviarChat`/`removerChat` pedem conta com vínculo aprovado e ficam ANTES do porteiro. Particular: só os dois
leem; organizador e admin não leem nem apagam pelo app. Grupo: apaga quem escreveu ou organizador/admin. Limites: 500 letras, 300 mensagens no
grupo, 200 na particular, 20 mensagens em 5 min por pessoa. Com a janela aberta o app relê a cada 5 s (`CHAT_MS`); o que já foi visto fica no
aparelho. Testes: `tests/backend/chat.test.mjs`. v29.1 (pedidos do usuário): push de mensagem nova dentro de `enviarChat` (particular avisa a outra pessoa; grupo avisa quem tem conta vinculada menos quem escreveu; `avisadoEm` guardado na conversa limita a 1 aviso por minuto na particular e 1 a cada 10 min no grupo; `CHAT_PUSH_DM_MIN`/`CHAT_PUSH_GRUPO_MIN`), convite "Ativar" na lista de conversas (`chatAvisosHtml`, clica no `#push-notif-btn`), botão flutuante no computador (`#chat-fab`, some até 640px) e ícone do bate-papo na cor de atenção (`--ball-yellow`) no celular e no computador.

Buscas: Ranking por nome (`#ranking-search`; a posição de cada um não muda) e Histórico por data e nome (`#history-search`; `historicoBate`),
contas no bloco `<listas-puro>` (`tests/busca-listas.test.js`). Os botões de resumo da semana e de exportar CSV foram para o fim das páginas
(`.fim-acoes`). Termos de uso **versão 2** (`TERMOS_VERSAO = '2'`, pedido do usuário): explicam quem vê mural, comentários, avisos, bate-papo
(particular não é criptografada de ponta a ponta) e comprovante; todo mundo aceita de novo.

v29.2 (pedidos do usuário): tocar no aviso de mensagem abre a conversa (o push leva `chat` = id do jogador ou `g`; o `sw.js` manda `{ abrirChat }` pra aba aberta ou abre `./?chat=<conversa>`; no app `chatPedirAbrir`/`chatAbrirPendente`). O `sw.js` do Saint Louiz é outro arquivo: mudança nele é feita à mão lá. Reações nas mensagens (`reagirChat`, `REACOES_CHAT` no servidor = `CHAT_REACOES` no app; `r: { emoji: [jogadorId] }` na mensagem; não avisa por push) e painel de emojis no campo (`CHAT_EMOJIS`).

## Galeria dos Campeões (v30.0 no Terça, 2026-12-30)

Pedido do usuário: lugar para a foto oficial dos vencedores, que pode sair nos stories e fica toda guardada por mês e ano; o nome "Galeria dos Campeões" é dele. Sem SQL novo
(`backend/fotos-campeoes.js`): chave `fotosCampeoes` da `config` = `{ fotos: [{ roundId, data, fotoUrl, fotoArquivo, por, em }] }`, UMA foto por rodada (postar de novo troca e
apaga o arquivo antigo); o GET manda `fotosCampeoes: [{ roundId, data, fotoUrl }]`. `postarFotoCampeoes`/`removerFotoCampeoes` = organizador e admin; JPEG até 300 KB (o app
reduz antes), push opcional. No app: foto no post dos campeões (`.feed-oficial-area`), círculo "Campeões" nos stories (fotos dos últimos 60 dias, no máximo 5; `fcRecentes`),
e a galeria (`fcAbrir`, botão no fim do Início e 📸 no post) com ano, mês e ampliar (`fcVer`). Contas puras no bloco `<fotos-campeoes-puro>` (`tests/fotos-campeoes-front.test.js`);
servidor em `tests/backend/fotos-campeoes.test.mjs`.

v30.1 (pedido do usuário: galeria no menu, "tipo um perfil de rede social"): a galeria deixou de ser janela e virou a página `view-galeria` (menu lateral em Números e painel Mais; `renderGaleria`): topo de perfil (fotos, campeões, anos) e as fotos com data e nomes dos vencedores; `FC.modo` troca entre `posts` (data + nomes) e `grade` (só fotos). `fcAbrir()` agora só leva pra página.

v30.2 (pedido do usuário): o quadro do check-in (`#inicio-hud`) voltou para logo abaixo dos stories, acima do post dos campeões.

v30.3 (pedido do usuário): curtida e comentário nas fotos da galeria, com o MESMO id do post do Início e do story (`campeao:<data>`); dois jogos no mesmo dia dividem os dois.
v30.4 (três ideias aceitas pelo usuário): (1) silenciar conversa: sino no topo da conversa, `silenciarChat` ({ com, silenciar }), chave `chatSilencio` da `config` = `{ jogadorId: ['g' | id] }`; só tira o push daquela conversa (a mensagem chega e a bolinha acende), e só a própria pessoa recebe a lista (`silenciadas` no `resumoChat`). (2) `lembrarFotoDosCampeoes` no `lembreteDoDia`: a partir das 9h do dia seguinte avisa quem organiza da rodada com campeão e sem foto, uma vez por rodada (até 3 dias depois do jogo); após 3 lembretes sem nenhuma foto postada, para, e a próxima foto religa (chave `pushFotoCampeoes`). (3) "Fotos de campeão" no Meu Perfil e no cartão do jogador (`fcPerfilHtml`, `fcDoJogador`).

v30.5 (pedido do usuário): compartilhar a foto da galeria, só para quem está logado desde a v30.6 (`fcCompartilhar`, `fcDesenharCartao`): imagem 1080×1350 com a foto INTEIRA, data, nomes (`fcLinhas`, até 3 linhas) e logo. Nome, logo e endereço são lidos do cabeçalho e da barra de endereço, sem `nomeDoApp`/`linkDoApp`, pra réplica no Saint Louiz não conflitar.

v30.7 (correção pedida pelo usuário): bolinhas dos últimos jogos com três tipos distintos nos dois apps. `.jc-bolinha.titulo` tem dourado FIXO, nunca `var(--ball-yellow)`: no Saint Louiz essa cor é o mesmo verde do `--accent` e campeão ficava igual a jogou. Legenda em `jcLegendaHtml(ctx)` acima dos cartões (Ranking, Jogadores, Início). Item novo do cartão com `data-dica` só abre a dica se a classe estiver em `JC_DICA_SEL`.

v30.8 (pedido do usuário): o gráfico do perfil virou "Evolução nas rodadas" (`evolucaoHtml`, no Meu Perfil e no cartão do jogador). Cada rodada vale a colocação do time (campeão 100, último 0, a mesma conta da parte Colocação do `computeIndice`); a tendência compara as últimas 5 rodadas com as 5 anteriores, sem repetir nenhuma (3 ou 4 de cada lado para quem tem de 6 a 9), e menos de 10 pontos é estável. Visões por rodada (10 últimas) e por mês (12 meses; mês sem jogo é buraco, não zero). Contas no bloco `<evolucao-puro>` (`tests/evolucao-perfil.test.js`).

## App instalado e notificações na página Contas (v30.9 no Terça, 2026-12-31)

Pedido do usuário. Área "App e notificações" no topo da página Contas (organizador e admin): `htmlAparelhos`. Sem SQL novo (`backend/aparelhos.js`):
o app aberto pelo ícone (`appJaInstalado()`) manda `aparelho: { app: true, bloqueado? }` junto do `loginGoogle`/`minhaConta` (`relatoDoAparelho`), gravado na
`config` em UMA chave por conta (`aparelho:<email>`; não juntar num JSON só: todo mundo entra ao mesmo tempo quando o check-in abre). Pelo navegador não manda nada,
pra o computador não apagar o registro do celular. Não existe aviso de desinstalação: por isso a tela mostra QUANDO foi o último uso. Notificações = linhas de
`push_inscricoes` com o e-mail da conta; desligar no 🔔 chama `desinscreverPush` (sem login; o endpoint é o segredo). `listarUsuarios` devolve `aparelho` em cada conta e
`avisosSemConta`. Publicar as funções ANTES do HTML. Testes: `tests/backend/aparelhos.test.mjs` e `tests/contas-front.test.js`.

## Erros já vividos neste projeto (não repetir)

- **Cache de GET no Apps Script**: nunca confiar em `fetch()` simples pra
  ações que precisam de dado sempre fresco (tipo contador de acesso) — POST
  não é cacheado por padrão, GET pode ser. Prefira POST pra qualquer ação que
  precise de garantia de dado atual.
- **Tag `<nav>` genérica**: CSS com seletor de tag pura (`nav{...}`) sem
  classe pode vazar pra qualquer elemento `<nav>` novo que for criado depois,
  mesmo sem querer. Prefira sempre seletor de classe/ID.
- **Tag `<section>` dentro de uma tela some**: o CSS tem `section{display:none;}` / `section.active{display:block;}`
  (é assim que as abas trocam). Qualquer `<section>` criado dentro de uma tela (cartão, placa, bloco) fica invisível.
  Use `<div>` (com `role="group"` + `aria-label` se precisar de rótulo). Visto na rodada dupla, v14.6→14.7.
- **z-index de tooltips dentro de modais**: qualquer popup/dica criado
  dinamicamente e inserido no `<body>` precisa de z-index maior que o do
  modal mais alto do app (hoje: 300), senão fica escondido atrás mesmo
  "existindo" no DOM.
- **`porte`, `datasCampeao` e outros campos novos**: ao adicionar campo em
  jogador/rodada, sempre atualizar os DOIS lados — o `readXxx()` e o
  `writeXxx()`/`addXxx()`/`updateXxx()` no `.gs` — e a coluna correspondente
  precisa existir na planilha antes de usar.
- **Função de teste que termina em `_` some do seletor "Executar"**: o Apps
  Script trata `nomeQualquer_()` como função privada e não lista ela no menu
  de execução manual do editor. Qualquer função pensada pra ser rodada à mão
  (testes de diagnóstico, etc.) não pode terminar em `_`.
- **Apps Script "esquece" de pedir autorização de um escopo novo**: se o
  código passa a usar algo novo (ex: `UrlFetchApp` depois que o script só usava
  `SpreadsheetApp`), rodar a função nem sempre reabre a tela de permissão —
  ele pode reusar uma autorização antiga e dar
  `You do not have permission to call UrlFetchApp.fetch...`. Solução: em
  https://myaccount.google.com/permissions, remover o acesso desse projeto
  específico e rodar a função de novo — aí a tela de permissão nova aparece
  com o escopo certo.
- **Mesmo Client ID OAuth serve pros dois apps**: o Google Cloud só valida a
  ORIGEM (esquema+domínio+porta) nas "Origens JavaScript autorizadas", não o
  caminho — então um Client ID com origem `https://libertsapp.github.io` já
  cobre `/volei/` e `/voleimeme` ao mesmo tempo. Não precisa criar um segundo.

## Convenções de estilo

- Comentários em português, explicando o *porquê*, não só o *o quê*
- Nomes de função/variável em português quando fazem sentido de domínio
  (`pesoDe`, `montarGrupos`, `equilibrarTimes`)
- Emojis usados com moderação em textos de interface, não em nomes de função
