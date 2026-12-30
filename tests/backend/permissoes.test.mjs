import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { t, fim } from './executor.mjs';
import { PERMISSOES } from '../../backend/permissoes.js';

t('matriz: regras principais (vale mesmo sem o .gs)', () => {
  assert.deepEqual(PERMISSOES.salvarUsuario, ['admin']);
  assert.deepEqual(PERMISSOES.removerUsuario, ['admin']);
  assert.deepEqual(PERMISSOES.listarUsuarios, ['organizador', 'admin']);
  assert.deepEqual(PERMISSOES.solicitarVinculo, ['jogador', 'organizador', 'admin']);
  assert.deepEqual(PERMISSOES.estornarLancamento, ['admin']);
  assert.deepEqual(PERMISSOES.marcarPagamento, ['organizador', 'admin']);
  assert.equal(PERMISSOES.acaoInexistente, undefined);
  assert.equal(Object.hasOwn(PERMISSOES, 'constructor'), false);
});

// a matriz do backend novo tem que ser IDÊNTICA à do .gs real (PERMISSOES + PERMISSOES_FIN_)
const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const caminhoGs = path.join(raiz, 'apps-script-codigo.gs');
if (!fs.existsSync(caminhoGs)) {
  console.log('PULADO - paridade da matriz: apps-script-codigo.gs não existe nesta pasta.');
} else {
  const require = createRequire(import.meta.url);
  const { criarAmbiente } = require('../helpers/planilha-falsa.js');
  t('matriz: idêntica à do .gs real (ações e perfis)', () => {
    const amb = criarAmbiente({}, [caminhoGs]);
    const doGs = JSON.parse(amb.rodar('JSON.stringify(Object.assign({}, PERMISSOES, PERMISSOES_FIN_))'));
    // restorePlayer só existe no backend novo (o .gs apaga a linha do jogador e não tem como restaurar).
    // moverCheckin/salvarJogo2/removerJogo2 (dois jogos no mesmo dia, 2026-10-03) também: a funcionalidade inteira
    // só existe no backend novo (Supabase) — o .gs não tem addCheckin com campo "jogo" nem essas três ações.
    // enviarNotificacao (ajuste 11, notificações push): também só existe no backend novo.
    // amistosos entre grupos (2026-10-12): também só existem no backend novo
    // aceitarTermos (termos de uso, v18.2) e salvarLogo (logo do grupo, v18.3): também só existem no backend novo
    // salvarDestaqueAno (campeões do ano, v22.1): também só existe no backend novo
    // criarEnquete (enquete do mural, v22.7): também só existe no backend novo
    // marcarLance, desfazerLance e encerrarJogoAoVivo (lances do jogo ao vivo, v23.0): idem
    // salvarSorteio e listarSorteios (últimos 3 sorteios, v23.4): idem
    // salvarMensalistasConfig, definirMensalista e marcarMensalidade (mensalistas, v25.0): idem
    // salvarFaltas (faltas, v18.8) e cobrarPagamento (cobrança pelo celular, v19.2): também só existem no backend novo
    const {
      restorePlayer, moverCheckin, salvarJogo2, removerJogo2, enviarNotificacao,
      convidarGrupo, responderConvite, cancelarAmistoso, recadoAmistoso, confirmarEscalado, desconfirmarEscalado,
      travarEscalacao, destravarEscalacao, lancarPlacar, confirmarPlacar, contestarPlacar, aceitarTermos, salvarLogo, salvarFaltas, cobrarPagamento, solicitarEntrada, aprovarEntrada, salvarReplays, salvarQuadraDoDia, salvarFrasesAniversario, salvarDestaqueAno, criarEnquete, marcarLance, desfazerLance, encerrarJogoAoVivo, salvarSorteio, listarSorteios, salvarMensalistasConfig, definirMensalista, marcarMensalidade, filaMensalista, pedirMensalista, avisarPagamentoMensalidade, enviarComprovanteMensalidade, verComprovanteMensalidade, removerComprovanteMensalidade, ausenciaMensalista, removerReajusteMensalidade, trazerMensalistas, criarCampeonato, editarTimeCampeonato, substituirJogadorCampeonato, agendarJogoCampeonato, lancarJogoCampeonato, reabrirJogoCampeonato, iniciarJogoCampeonato, lanceCampeonato, desfazerLanceCampeonato, fecharSetCampeonato, removerCampeonato, postarAviso, removerAviso, postarFotoCampeoes, removerFotoCampeoes, ...resto
    } = PERMISSOES;
    assert.deepEqual(resto, doGs);
    assert.deepEqual(restorePlayer, ['organizador', 'admin']);
    assert.deepEqual(moverCheckin, ['organizador', 'admin']);
    assert.deepEqual(salvarJogo2, ['organizador', 'admin']);
    assert.deepEqual(removerJogo2, ['organizador', 'admin']);
    assert.deepEqual(enviarNotificacao, ['organizador', 'admin']);
    assert.deepEqual(aceitarTermos, ['jogador', 'organizador', 'admin']);
    assert.deepEqual(salvarLogo, ['admin']);
    assert.deepEqual(salvarFaltas, ['organizador', 'admin']);
    assert.deepEqual(cobrarPagamento, ['organizador', 'admin']);
    // 🙋 Quero jogar (v20.0): só existe no backend novo
    assert.deepEqual(solicitarEntrada, ['jogador', 'organizador', 'admin']);
    assert.deepEqual(aprovarEntrada, ['organizador', 'admin']);
    // 🎥 replays do RegistraAí (v20.2): só existe no backend novo
    assert.deepEqual(salvarReplays, ['admin']);
    assert.deepEqual(salvarQuadraDoDia, ['organizador', 'admin']);
    assert.deepEqual(salvarFrasesAniversario, ['organizador', 'admin']); // 🎂 v21.0
    for (const acao of [convidarGrupo, responderConvite, cancelarAmistoso, recadoAmistoso, confirmarEscalado, desconfirmarEscalado,
      travarEscalacao, destravarEscalacao, lancarPlacar, confirmarPlacar, contestarPlacar]) assert.deepEqual(acao, ['organizador', 'admin']);
  });
}

fim();
