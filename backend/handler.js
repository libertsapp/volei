import {
  mapearJogadores, mapearJogadoresRemovidos, mapearRodadas, mapearConfig, mapearCheckins,
  mapearPerfisPublicos, mapearAoVivo, mapearFinanceiro
} from './mapeadores.js';
import { autorizar, identificar } from './porteiro.js';
import {
  loginGoogle, bootstrapAdmin, listarUsuarios, salvarUsuario, removerUsuario,
  solicitarVinculo, aprovarVinculo, rejeitarVinculo, minhaConta, sair, sairDeTodosOsAparelhos, aceitarTermos,
  solicitarEntrada, aprovarEntrada
} from './usuarios.js';
import { addPlayer, updatePlayer, removePlayer, restorePlayer } from './jogadores.js';
import { addRound, updateRound, removeRound } from './rodadas.js';
import { saveSettings } from './configuracoes.js';
import { uploadPhoto } from './fotos.js';
import { salvarLogo } from './logo.js';
import { salvarReplays, salvarQuadraDoDia } from './replays.js';
import { salvarFrasesAniversario } from './frases-aniversario.js';
import { salvarSorteio, listarSorteios } from './sorteios.js';
import { salvarDestaqueAno } from './destaque-ano.js';
import { addCheckin, removeCheckin, salvarEstrelasAjustadas, moverCheckin, salvarFaltas } from './checkins.js';
import { inscreverPush, removerInscricaoPush, enviarNotificacao } from './notificacoes.js';
import { cobrarPagamento, lembreteDoDia } from './avisos-push.js';
import { blocoCampeonatos, criarCampeonato, editarTimeCampeonato, substituirJogadorCampeonato, agendarJogoCampeonato, lancarJogoCampeonato,
  reabrirJogoCampeonato, iniciarJogoCampeonato, lanceCampeonato, desfazerLanceCampeonato, fecharSetCampeonato, removerCampeonato } from './campeonatos.js';
import { salvarJogo2, removerJogo2 } from './jogos2.js';
import {
  salvarFinDia, marcarPagamento, estornarPagamento, marcarTodosPagamentos, estornarTodosPagamentos,
  addLancamento, estornarLancamento, marcarDiaSemJogo, reabrirDia, aplicarCreditosDoDia, devolverCredito,
  addPendencia, baixarPendencia
} from './financeiro.js';
import { lerAoVivo, iniciarTransmissaoAoVivo, salvarParcialAoVivo, cancelarTransmissaoAoVivo, incrementarAcesso } from './aovivo.js';
import {
  lerBlocoLiga, convidarGrupo, responderConvite, cancelarAmistoso, recadoAmistoso,
  entrarAmistoso, sairAmistoso, confirmarEscalado, desconfirmarEscalado, travarEscalacao, destravarEscalacao,
  lancarPlacar, confirmarPlacar, contestarPlacar
} from './amistosos.js';
import { comTrava } from './trava.js';
import { lerBlocoVotacao, votar, meusVotos } from './votacao.js';
import { lerBlocoLances, lerLancesAoVivo, marcarLance, desfazerLance, encerrarJogo } from './lances.js';
import { blocoFeed, comentar, removerComentario, postarAviso, removerAviso } from './feed.js';
import { blocoFotosCampeoes, postarFotoCampeoes, removerFotoCampeoes } from './fotos-campeoes.js';
import { blocoChat, lerChat, resumoChat, enviarChat, removerChat, reagirChat, silenciarChat } from './chat.js';
import { lerBlocoMural, reagir, postarFoto, criarEnquete, votarEnquete, removerPostMural, palpitar, mandarSalve, meuMural } from './mural.js';
import { blocoMensalistas, salvarMensalistasConfig, definirMensalista, marcarMensalidade, filaMensalista, pedirMensalista, avisarPagamentoMensalidade, ausenciaMensalista, trazerMensalistas, removerReajusteMensalidade, enviarComprovanteMensalidade, verComprovanteMensalidade, removerComprovanteMensalidade } from './mensalistas.js';
import { ErroDeNegocio, MSG_ERRO_INTERNO } from './erros.js';

const naoDisponivel = (acao) => ({ error: 'Esta ação ainda não está disponível na versão Supabase (' + acao + ').' });
const semLogin = async () => ({ ok: false, erro: 'Login do Google não configurado neste servidor.' });

// Handler do backend: mesma cara do doGet/doPost do Apps Script. Tudo entra por injeção: o repositório
// (memória nos testes, Supabase de verdade no servidor e na Edge Function), a chave mestra, o verificador
// do token do Google e o relógio.
export function criarHandler({ repo, config = {}, verificarToken = semLogin, relogio = () => new Date(), armazenamento, cofre, gerarId, gerarDono = () => globalThis.crypto.randomUUID(), esperar, avisar = () => {}, limitador, ocultarErrosInternos = false, registrar = () => {}, enviarPush, liga }) {
  // gerarDono: dono da trava de gravação (separado de gerarId para não gastar ids de registros); esperar: pausa entre tentativas da trava
  // limitador (opcional): limita tentativas da chave mestra por IP; sem ele (servidor local, testes) nada muda
  // enviarPush (opcional): quem manda a notificação de verdade (VAPID/web-push); sem ele, enviarNotificacao dá erro claro
  // liga (opcional): { repo, grupoId } dos amistosos entre grupos (schema "liga"); sem ela o bloco vem vazio e as ações respondem erro claro
  const deps = { repo, config, verificarToken, relogio, armazenamento, cofre, gerarId, gerarDono, esperar, avisar, limitador, liga, enviarPush: enviarPush || (async () => { throw new Error('Notificações push não configuradas neste servidor.'); }) };
  // trava única 'gravacao' (o LockService do .gs): as ações do financeiro e o check-in (com seus ganchos) nunca se misturam.
  // As demais gravações (jogadores, rodadas, configurações, fotos) NÃO usam a trava hoje: para incluí-las, é só trocar
  // `return await acao(...)` por `return await travar(() => acao(...))` no case dela (uma linha por ação).
  // Exceção LANÇADA (não o { error } deliberado): no servidor local devolve a mensagem crua (útil para depurar); na Edge Function
  // (ocultarErrosInternos) o cliente anônimo só vê texto genérico e a mensagem real vai para `registrar`, para não vazar nome de
  // tabela, função, restrição ou SQL. ErroDeNegocio mantém a mensagem.
  const falhaInesperada = (erro) => {
    if (ocultarErrosInternos && !(erro instanceof ErroDeNegocio)) {
      try { registrar(erro); } catch { /* nada */ }
      return { error: MSG_ERRO_INTERNO };
    }
    return { error: String(erro && erro.message ? erro.message : erro) };
  };
  const travar = (fn) => comTrava(deps, 'gravacao', fn);
  // "jogo" vindo do app é 1, 2 ou ausente/null; a "chave de cobrança" do financeiro é sempre null (o dia) ou 1/2
  const chaveDe = (b) => (b.jogo === 1 || b.jogo === 2 ? b.jogo : null);

  return {
    async get() {
      try {
        // o bloco da liga nunca lança (schema ausente = bloco vazio), então pode correr em paralelo sem risco
        const [t, liga] = await Promise.all([repo.lerTudo(), lerBlocoLiga(deps)]);
        const votacoes = await lerBlocoVotacao(deps, t); // nunca lança: tabela ausente = lista vazia
        const mural = await lerBlocoMural(deps, t); // idem: tabela ausente = null (o app segue sem o mural compartilhado)
        const lances = await lerBlocoLances(deps, t); // idem: sem a tabela (ajuste 20) vem null e o Ao Vivo segue só com as vitórias
        const mensalistas = blocoMensalistas(t); // 🗓️ v25.0: null enquanto o grupo não usa (a resposta fica idêntica à de antes)
        const campeonatos = blocoCampeonatos(t); // 🏆 v26.0: null enquanto o grupo nunca criou campeonato
        const feed = blocoFeed(t, relogio()); // 💬 v28.0: comentários e avisos do Início; null enquanto ninguém usou
        const fotosCampeoes = blocoFotosCampeoes(t); // 📸 v30.0: foto oficial dos campeões de cada rodada; null enquanto ninguém postou
        const chat = blocoChat(t); // 💬 v29.0: bate-papo; aqui só os números da última mudança (a conversa pede login)
        return {
          players: mapearJogadores(t.jogadores),
          removidos: mapearJogadoresRemovidos(t.jogadores), // arquivados: a aba Jogadores lista pra reativar; o resto do app ignora
          rounds: mapearRodadas(t.rodadas, t.times_rodada, t.time_jogadores),
          settings: mapearConfig(t.config),
          checkins: mapearCheckins(t.checkins),
          perfisPublicos: mapearPerfisPublicos(t.usuarios),
          aoVivo: mapearAoVivo(t.ao_vivo, t.ao_vivo_log),
          financeiro: mapearFinanceiro(t),
          liga,
          votacoes, // Craque/Bola Murcha (v19.1): sem quem votou em quem; resultado só depois que fecha
          mural, // 📣 mural da galera (v22.7): reações, fotos, enquetes e palpites; sem quem reagiu nem quem votou em quê
          lances, // 🏐 lances do jogo ao vivo (v23.0): linhas das rodadas ao vivo + totais por jogador (cartão) e por dia (mural)
          ...(mensalistas ? { mensalistas } : {}), // 🗓️ quem é mensalista, valor, dia do pagamento e meses pagos
          ...(feed ? { feed } : {}), // 💬 comentários dos posts do Início e 📢 avisos de quem organiza (v28.0)
          ...(fotosCampeoes ? { fotosCampeoes } : {}), // 📸 fotos oficiais dos campeões (v30.0): galeria por ano e mês
          ...(chat ? { chat } : {}), // 💬 bate-papo (v29.0): só { v, dm }; as mensagens saem por lerChat, com login
          ...(campeonatos ? { campeonatos } : {}) // 🏆 campeonatos internos: times, chave/tabela, jogo ao vivo e estatísticas
        };
      } catch (erro) {
        return falhaInesperada(erro);
      }
    },

    // Mesmas regras do doPost do .gs: ações públicas primeiro, depois o porteiro, depois a ação.
    // contexto (opcional): { ip } vindo do adaptador HTTP; só serve ao limitador de tentativas
    async post(body, contexto = {}) {
      try {
        const b = body || {};
        const acao = String(b.action || '');

        // contador de acessos (público): soma atômica no banco, por isso NÃO usa a trava 'gravacao' (é chamado a cada abertura do app)
        if (acao === 'incrementarAcesso') return await incrementarAcesso(deps);
        // leitura pública do placar ao vivo (polling): sem senha, sem login e sem trava
        // (v23.0) junto vão os lances das rodadas transmitidas, pra quem assiste ver o placar do jogo e o lance a lance.
        // A chave "lances" só aparece quando há lance marcado: sem nenhum, a resposta é idêntica à de sempre.
        if (acao === 'lerAoVivo') {
          const aoVivo = await lerAoVivo(deps);
          if (!aoVivo.rounds.length) return aoVivo; // sem transmissão: resposta de sempre, sem consulta a mais
          const lances = await lerLancesAoVivo(deps, aoVivo.rounds.map((r) => r.id));
          return lances && lances.length ? { ...aoVivo, lances } : aoVivo;
        }
        if (acao === 'loginGoogle') return await loginGoogle(deps, b);
        if (acao === 'bootstrapAdmin') return await bootstrapAdmin(deps, b, contexto);

        // conta da própria pessoa: só com sessão do app (nunca com chave mestra, que não identifica ninguém)
        if (acao === 'minhaConta') return await minhaConta(deps, b);
        if (acao === 'sair') return await sair(deps, b);
        if (acao === 'sairDeTodosOsAparelhos') return await sairDeTodosOsAparelhos(deps, b);

        // check-in não pede senha nem perfil, só login (a chave mestra sozinha NÃO vale, como no .gs)
        if (acao === 'addCheckin' || acao === 'removeCheckin') {
          const token = await identificar(deps, b); // sessão do app ou token do Google
          if (!token.ok) return { error: token.erro };
          // os ganchos do financeiro rodam dentro de addCheckin/removeCheckin, sob a mesma trava
          return await travar(() => (acao === 'addCheckin' ? addCheckin(deps, b.checkin) : removeCheckin(deps, b.id, { semAviso: b.semAviso === true })));
        }

        // "Vou jogar" num amistoso: mesma regra do check-in (só login, qualquer perfil), por isso antes do porteiro
        if (acao === 'entrarAmistoso' || acao === 'sairAmistoso') {
          const token = await identificar(deps, b);
          if (!token.ok) return { error: token.erro };
          return await travar(() => (acao === 'entrarAmistoso' ? entrarAmistoso(deps, b) : sairAmistoso(deps, b)));
        }

        // votação do Craque/Bola Murcha (v19.1): como o check-in, só pede login (qualquer perfil); quem pode votar é decidido
        // lá dentro (precisa ter jogado no dia, pela conta vinculada)
        if (acao === 'votar') return await travar(() => votar(deps, b));
        // ⏰ lembrete do dia (v19.2): chamado pelo agendador (pg_cron), sem login; só age na janela e uma vez por jogo
        if (acao === 'lembreteDoDia') return await travar(() => lembreteDoDia(deps));
        if (acao === 'meusVotos') return await meusVotos(deps, b);
        // 📣 mural da galera (v22.7): como a votação, só pede login com conta vinculada a um jogador (conferido lá dentro)
        if (acao === 'meuMural') return await meuMural(deps, b);
        if (acao === 'reagir') return await travar(() => reagir(deps, b));
        if (acao === 'postarFoto') return await travar(() => postarFoto(deps, b));
        if (acao === 'votarEnquete') return await travar(() => votarEnquete(deps, b));
        if (acao === 'palpitar') return await travar(() => palpitar(deps, b));
        if (acao === 'mandarSalve') return await travar(() => mandarSalve(deps, b));
        // 💬 comentários do Início (v28.0): mesma regra do mural (login com conta vinculada); apagar = autor ou organizador/admin
        if (acao === 'comentar') return await travar(() => comentar(deps, b));
        if (acao === 'removerComentario') return await travar(() => removerComentario(deps, b));
        // 💬 bate-papo (v29.0), grupo e particular: ler e escrever pedem conta vinculada; apagar = autor (no grupo, também organizador/admin)
        if (acao === 'lerChat') return await lerChat(deps, b);
        if (acao === 'resumoChat') return await resumoChat(deps, b); // as conversas particulares de quem pede
        if (acao === 'enviarChat') return await travar(() => enviarChat(deps, b));
        if (acao === 'removerChat') return await travar(() => removerChat(deps, b));
        if (acao === 'silenciarChat') return await travar(() => silenciarChat(deps, b)); // 🔕 aviso no celular desta conversa (v30.4)
        if (acao === 'reagirChat') return await travar(() => reagirChat(deps, b)); // 👍 reação numa mensagem (v29.2)
        // apagar post: o autor apaga o próprio; organizador/admin apagam qualquer um (a regra está dentro da ação)
        if (acao === 'removerPostMural') return await travar(() => removerPostMural(deps, b));

        // inscrição de notificação push: igual ao check-in, livre, sem login (qualquer um que instalou o app). Com login
        // (sessão ou token), a inscrição fica ligada à conta para o aviso pessoal "você entrou na lista" (v18.7); login
        // inválido ou vencido não impede a inscrição, só a deixa sem conta
        if (acao === 'inscreverPush') {
          const quem = (b.sessao || b.idToken) ? await identificar(deps, b) : null;
          return await inscreverPush(deps, b.inscricao, quem && quem.ok ? quem.email : '');
        }

        // 🔕 desligou as notificações no 🔔 (v30.9): some da lista na hora, em vez de só no próximo envio. Sem login, como a
        // inscrição: o endpoint é um endereço secreto que só o próprio aparelho conhece
        if (acao === 'desinscreverPush') return await removerInscricaoPush(deps, b.endpoint);

        // daqui pra baixo é tudo sensível: passa pelo porteiro (chave mestra OU login do Google)
        const auth = await autorizar(deps, b, contexto);
        if (auth.error) return { error: auth.error };

        switch (acao) {
          case 'ping': return { status: 'ok', perfil: auth.perfil, viaChaveMestra: !!auth.viaChaveMestra };
          case 'listarUsuarios': return await listarUsuarios(deps, auth.perfil);
          case 'salvarUsuario': return await salvarUsuario(deps, b.usuario);
          case 'removerUsuario': return await removerUsuario(deps, b.email);
          case 'solicitarVinculo': return await solicitarVinculo(deps, auth, b.jogadorId);
          case 'aceitarTermos': return await aceitarTermos(deps, auth, b.versao);
          case 'aprovarVinculo': return await aprovarVinculo(deps, b.email, b.jogadorId);
          case 'rejeitarVinculo': return await rejeitarVinculo(deps, b.email);
          case 'solicitarEntrada': return await solicitarEntrada(deps, auth, b.nome); // 🙋 Quero jogar (v20.0)
          case 'aprovarEntrada': return await travar(() => aprovarEntrada(deps, b.email, b.nome));
          case 'uploadPhoto': return await uploadPhoto(deps, auth, b);
          case 'addPlayer': return await addPlayer(deps, b.player);
          case 'updatePlayer': return await updatePlayer(deps, b.player);
          case 'removePlayer': return await removePlayer(deps, b.id);
          case 'restorePlayer': return await restorePlayer(deps, b.id);
          case 'addRound': return await addRound(deps, b.round);
          case 'updateRound': return await updateRound(deps, b.round);
          case 'removeRound': return await removeRound(deps, b.id);
          case 'salvarLogo': return await salvarLogo(deps, b);
          case 'salvarReplays': return await salvarReplays(deps, b); // 🎥 replays do RegistraAí (v20.2)
          case 'salvarFrasesAniversario': return await salvarFrasesAniversario(deps, b); // 🎂 frases do cartão de parabéns (v21.0)
          case 'salvarSorteio': return await travar(() => salvarSorteio(deps, b, auth)); // 🎲 últimos 3 sorteios (v23.4)
          case 'listarSorteios': return await listarSorteios(deps);
          case 'salvarDestaqueAno': return await salvarDestaqueAno(deps, b); // 🏆 campeão e vice do ano no Início (v22.1)
          case 'salvarQuadraDoDia': return await travar(() => salvarQuadraDoDia(deps, b)); // v20.3: quadra de cada dia
          case 'saveSettings':
          case 'saveCheckinSettings': return await saveSettings(deps, b.settings);
          case 'salvarEstrelasAjustadas': return await salvarEstrelasAjustadas(deps, b.checkins);
          case 'salvarFaltas': return await travar(() => salvarFaltas(deps, b));
          case 'cobrarPagamento': return await cobrarPagamento(deps, b);
          // dois jogos no mesmo dia (2026-10-03): b.jogo vindo do app é 1, 2 ou ausente/null — normaliza pra "chave de
          // cobrança" (null = o dia; 1/2 = um jogo) antes de chamar o financeiro
          case 'moverCheckin': return await travar(() => moverCheckin(deps, b, auth));
          case 'salvarJogo2': return await travar(() => salvarJogo2(deps, b.jogo2, auth));
          case 'removerJogo2': return await travar(() => removerJogo2(deps, b, auth));
          // controle financeiro (etapas 4a e 4b): toda gravação sob a trava 'gravacao'
          case 'salvarFinDia': return await travar(() => salvarFinDia(deps, b.dia, auth));
          case 'marcarPagamento': return await travar(() => marcarPagamento(deps, b.data, chaveDe(b), b.jogadorId, b.jogadorNome, auth));
          case 'estornarPagamento': return await travar(() => estornarPagamento(deps, b.id, auth));
          case 'marcarTodosPagamentos': return await travar(() => marcarTodosPagamentos(deps, b.data, chaveDe(b), auth));
          case 'estornarTodosPagamentos': return await travar(() => estornarTodosPagamentos(deps, b.data, chaveDe(b), auth));
          case 'addLancamento': return await travar(() => addLancamento(deps, b.lancamento, auth));
          case 'estornarLancamento': return await travar(() => estornarLancamento(deps, b.id, auth));
          case 'marcarDiaSemJogo': return await travar(() => marcarDiaSemJogo(deps, b.data, chaveDe(b), b.destino, auth));
          case 'reabrirDia': return await travar(() => reabrirDia(deps, b.data, chaveDe(b), auth));
          case 'aplicarCreditosDoDia': return await travar(() => aplicarCreditosDoDia(deps, b.data, auth));
          case 'devolverCredito': return await travar(() => devolverCredito(deps, b.id, auth));
          case 'addPendencia': return await travar(() => addPendencia(deps, b.pendencia, auth));
          case 'baixarPendencia': return await travar(() => baixarPendencia(deps, b.id, auth));
          // 🗓️ mensalistas (v25.0): só admin; sob a trava, como o resto do financeiro (mexem no caixa e na mesma chave)
          case 'salvarMensalistasConfig': return await travar(() => salvarMensalistasConfig(deps, b, auth));
          case 'definirMensalista': return await travar(() => definirMensalista(deps, b, auth));
          case 'filaMensalista': return await travar(() => filaMensalista(deps, b, auth));
          case 'pedirMensalista': return await travar(() => pedirMensalista(deps, b, auth)); // o próprio jogador pede (v25.2)
          case 'avisarPagamentoMensalidade': return await travar(() => avisarPagamentoMensalidade(deps, b, auth)); // 💬 "já paguei" (v25.3)
          case 'enviarComprovanteMensalidade': return await travar(() => enviarComprovanteMensalidade(deps, b, auth)); // 📎 comprovante anexado pelo próprio mensalista (v27.0)
          case 'verComprovanteMensalidade': return await verComprovanteMensalidade(deps, b, auth); // só a própria pessoa e o admin (conferido lá dentro)
          case 'removerComprovanteMensalidade': return await travar(() => removerComprovanteMensalidade(deps, b, auth));
          case 'ausenciaMensalista': return await travar(() => ausenciaMensalista(deps, b, auth)); // 🙅 "não vou no próximo jogo"
          case 'trazerMensalistas': return await travar(() => trazerMensalistas(deps, b, auth)); // 🕗 dia de um jogo só: traz os do 2º horário (v27.8)
          case 'removerReajusteMensalidade': return await travar(() => removerReajusteMensalidade(deps, b, auth));
          case 'marcarMensalidade': return await travar(() => marcarMensalidade(deps, b, auth));
          // 🏆 campeonatos internos (v26.0): tudo sob a trava (cada campeonato é um JSON só, regravado inteiro)
          case 'criarCampeonato': return await travar(() => criarCampeonato(deps, b, auth));
          case 'editarTimeCampeonato': return await travar(() => editarTimeCampeonato(deps, b));
          case 'substituirJogadorCampeonato': return await travar(() => substituirJogadorCampeonato(deps, b));
          case 'agendarJogoCampeonato': return await travar(() => agendarJogoCampeonato(deps, b));
          case 'lancarJogoCampeonato': return await travar(() => lancarJogoCampeonato(deps, b));
          case 'reabrirJogoCampeonato': return await travar(() => reabrirJogoCampeonato(deps, b));
          case 'iniciarJogoCampeonato': return await travar(() => iniciarJogoCampeonato(deps, b));
          case 'lanceCampeonato': return await travar(() => lanceCampeonato(deps, b));
          case 'desfazerLanceCampeonato': return await travar(() => desfazerLanceCampeonato(deps, b));
          case 'fecharSetCampeonato': return await travar(() => fecharSetCampeonato(deps, b));
          case 'removerCampeonato': return await travar(() => removerCampeonato(deps, b));
          case 'enviarNotificacao': return await enviarNotificacao(deps, b.mensagem, auth);
          case 'postarAviso': return await travar(() => postarAviso(deps, b, auth)); // 📢 aviso de quem organiza no Início (v28.0)
          case 'removerAviso': return await travar(() => removerAviso(deps, b));
          case 'postarFotoCampeoes': return await travar(() => postarFotoCampeoes(deps, b, auth)); // 📸 foto oficial dos campeões (v30.0)
          case 'removerFotoCampeoes': return await travar(() => removerFotoCampeoes(deps, b));
          case 'criarEnquete': return await travar(() => criarEnquete(deps, b, auth)); // 📊 enquete rápida no mural (v22.7)
          // Ao Vivo (etapa 5): o .gs segurava a trava nas três
          case 'iniciarTransmissaoAoVivo': return await travar(() => iniciarTransmissaoAoVivo(deps, b.roundId, b.duracaoMinutos));
          case 'salvarParcialAoVivo': return await travar(() => salvarParcialAoVivo(deps, b.roundId, b.vitoriasPorTime));
          case 'cancelarTransmissaoAoVivo': return await travar(() => cancelarTransmissaoAoVivo(deps, b.roundId));
          // 🏐 lances do jogo ao vivo (v23.0): quem marca é quem já controla o placar ao vivo
          case 'marcarLance': return await travar(() => marcarLance(deps, b, auth));
          case 'desfazerLance': return await travar(() => desfazerLance(deps, b));
          case 'encerrarJogoAoVivo': return await travar(() => encerrarJogo(deps, b, auth));
          // amistosos entre grupos (2026-10-12): toda gravação sob a trava, como o resto
          case 'convidarGrupo': return await travar(() => convidarGrupo(deps, b.convite, auth));
          case 'responderConvite': return await travar(() => responderConvite(deps, b, auth));
          case 'cancelarAmistoso': return await travar(() => cancelarAmistoso(deps, b, auth));
          case 'recadoAmistoso': return await travar(() => recadoAmistoso(deps, b, auth));
          case 'confirmarEscalado': return await travar(() => confirmarEscalado(deps, b));
          case 'desconfirmarEscalado': return await travar(() => desconfirmarEscalado(deps, b));
          case 'travarEscalacao': return await travar(() => travarEscalacao(deps, b));
          case 'destravarEscalacao': return await travar(() => destravarEscalacao(deps, b));
          case 'lancarPlacar': return await travar(() => lancarPlacar(deps, b, auth));
          case 'confirmarPlacar': return await travar(() => confirmarPlacar(deps, b, auth));
          case 'contestarPlacar': return await travar(() => contestarPlacar(deps, b, auth));
          default: return naoDisponivel(acao);
        }
      } catch (erro) {
        return falhaInesperada(erro);
      }
    }
  };
}
