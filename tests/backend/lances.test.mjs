// 🏐 Lances do jogo ao vivo (v23.0): times em quadra, lance por jogador, toque no número, desfazer, fim de jogo (+1 vitória)
// e os totais que vão pro cartão. Rodar: node tests/backend/lances.test.mjs
import assert from 'node:assert/strict';
import { ta, fim } from './executor.mjs';
import { criarRepoMemoria } from '../../backend/repo-memoria.js';
import { criarHandler } from '../../backend/handler.js';
import { addRound, removeRound } from '../../backend/rodadas.js';
import { TIPOS, placarDoJogo, jogoAberto, mapearLances } from '../../backend/lances.js';

const DATA = '2026-12-29'; // terça
const conta = (email, jogador, perfil = 'jogador') => ({ email, nome: email, perfil, jogador_id: jogador, jogador_id_pendente: null, criado_em: '2026-09-01T10:00:00+00:00' });

async function ambiente({ transmitir = true } = {}) {
  const ids = ['ana', 'bia', 'caio', 'duda', 'eva', 'fabi'];
  const repo = criarRepoMemoria({
    jogadores: ids.map((id, i) => ({ id, nome: id, apelido: '', convidado: false, removido: false, ordem: i + 1 })),
    usuarios: [conta('ana@x.com', 'ana'), conta('org@x.com', null, 'organizador'), conta('adm@x.com', 'eva', 'admin')]
  });
  let agora = new Date('2026-12-29T23:00:00.000Z'); // 20h em Brasília
  let n = 0;
  const d = {
    repo, relogio: () => { agora = new Date(agora.getTime() + 1000); return agora; }, gerarId: () => 'id' + (++n), config: { adminPassword: '' },
    verificarToken: async (tok) => (tok ? { ok: true, email: tok, nome: tok } : { ok: false, erro: 'Entre com sua conta Google.' })
  };
  const h = criarHandler(d);
  const como = (email, action, extra) => h.post({ action, idToken: email, ...extra });
  await addRound(d, { id: 'r1', data: DATA, rascunho: true, vencedores: [], times: [
    { nome: 'Time 1', vitorias: 0, playerIds: ['ana', 'bia'] }, { nome: 'Time 2', vitorias: 0, playerIds: ['caio', 'duda'] }, { nome: 'Time 3', vitorias: 0, playerIds: ['eva', 'fabi'] }] });
  if (transmitir) assert.deepEqual(await como('org@x.com', 'iniciarTransmissaoAoVivo', { roundId: 'r1', duracaoMinutos: 60 }), { status: 'ok' });
  // atalho: Time 1 (índice 0) × Time 3 (índice 2) em quadra
  const lance = (time, jogadorId, tipo, extra = {}) => como('org@x.com', 'marcarLance', { roundId: 'r1', timeA: 0, timeB: 2, time, jogadorId, tipo, ...extra });
  const placar = async () => { const { aberto } = jogoAberto(await repo.lerLancesDaRodada('r1')); const p = placarDoJogo(aberto ? aberto.linhas : []); return p.a + 'x' + p.b; };
  return { d, h, repo, como, lance, placar };
}

await ta('GET traz o bloco de lances vazio; repositório sem a tabela devolve null e não derruba o GET nem o Ao Vivo', async () => {
  const { h, d, como } = await ambiente();
  const g = await h.get();
  assert.deepEqual(g.lances, { ano: '2026', aoVivo: [], porJogador: {}, geral: {}, porAno: {}, dias: [], jogos: [] });
  assert.ok(!('lances' in await h.post({ action: 'lerAoVivo' }))); // sem lance marcado, a resposta do Ao Vivo é a de sempre
  const sem = { ...d.repo }; delete sem.lerLances;
  const hSem = criarHandler({ ...d, repo: sem });
  assert.equal((await hSem.get()).lances, null);
  assert.ok(!('lances' in await hSem.post({ action: 'lerAoVivo' })));
  assert.deepEqual(await hSem.post({ action: 'marcarLance', idToken: 'org@x.com', roundId: 'r1', timeA: 0, timeB: 2, time: 0, tipo: 'ponto' }), { error: 'Os lances do jogo ainda não estão ligados neste grupo.' });
  const quebrado = { ...d.repo, lerLances: async () => { throw new Error('relation "lances" does not exist'); } };
  const gq = await criarHandler({ ...d, repo: quebrado }).get();
  assert.equal(gq.lances, null);
  assert.ok(Array.isArray(gq.players));
  assert.ok(como);
});

await ta('só organizador e admin marcam; jogador comum e quem não entrou são recusados', async () => {
  const { como, h, repo } = await ambiente();
  const pedido = { roundId: 'r1', timeA: 0, timeB: 2, time: 0, jogadorId: 'ana', tipo: 'saque' };
  assert.ok((await como('ana@x.com', 'marcarLance', pedido)).error);
  assert.ok((await h.post({ action: 'marcarLance', ...pedido })).error);
  assert.ok((await como('ana@x.com', 'encerrarJogoAoVivo', { roundId: 'r1' })).error);
  assert.ok((await como('ana@x.com', 'desfazerLance', { roundId: 'r1' })).error);
  assert.equal((await repo.lerLances()).length, 0);
  assert.equal((await como('adm@x.com', 'marcarLance', pedido)).status, 'ok');
  assert.equal((await como('org@x.com', 'marcarLance', pedido)).status, 'ok');
});

await ta('lance de ponto soma pro time, erro dá ponto pro adversário, zoeira não mexe; toque no número soma e corrige', async () => {
  const { lance, placar, h } = await ambiente();
  await lance(0, 'ana', 'saque'); assert.equal(await placar(), '1x0');
  await lance(2, 'eva', 'errou_saque'); assert.equal(await placar(), '2x0'); // erro do Time 3: ponto do Time 1
  await lance(2, 'fabi', 'cortada'); assert.equal(await placar(), '2x1');
  await lance(2, 'fabi', 'bolada'); await lance(0, 'bia', 'salvou'); assert.equal(await placar(), '2x1');
  await lance(2, '', 'ponto'); assert.equal(await placar(), '2x2'); // ponto sem dono
  await lance(2, '', 'menos'); assert.equal(await placar(), '2x1');
  await lance(2, '', 'menos'); assert.equal(await placar(), '2x0');
  assert.deepEqual(await lance(2, '', 'menos'), { error: 'O placar desse time já está em zero.' });
  const r = await lance(0, 'ana', 'rede'); assert.equal(await placar(), '2x1');
  assert.equal(r.lances.length, 9);
  assert.deepEqual(Object.keys(r.lances[0]).sort(), ['em', 'id', 'jogadorId', 'jogo', 'roundId', 'tempo'].concat(['time', 'timeA', 'timeB', 'tipo']).filter((k) => k !== 'tempo').sort());
  assert.ok(!JSON.stringify(r).includes('org@x.com')); // quem marcou não sai pro app
  // quem assiste recebe as mesmas linhas no polling, e o GET também
  assert.equal((await h.post({ action: 'lerAoVivo' })).lances.length, 9);
  assert.equal((await h.get()).lances.aoVivo.length, 9);
});

await ta('validações: jogador de outro time, time fora da quadra, lance desconhecido, times iguais e sem transmissão', async () => {
  const { lance, como } = await ambiente();
  assert.deepEqual(await lance(0, 'eva', 'saque'), { error: 'Esse jogador não está nesse time.' });
  assert.deepEqual(await lance(0, '', 'saque'), { error: 'Esse jogador não está nesse time.' });
  assert.deepEqual(await lance(1, 'caio', 'saque'), { error: 'Esse time não está em quadra agora.' });
  assert.deepEqual(await lance(0, 'ana', 'voleio'), { error: 'Lance desconhecido.' });
  assert.deepEqual(await lance(0, 'ana', 'toString'), { error: 'Lance desconhecido.' });
  assert.deepEqual(await lance(0, 'ana', 'fim'), { error: 'Lance desconhecido.' });
  assert.deepEqual(await lance(0, 'ana', 'saque', { timeB: 0 }), { error: 'Escolha os dois times que estão em quadra.' });
  assert.deepEqual(await lance(0, 'ana', 'saque', { timeB: 7 }), { error: 'Escolha os dois times que estão em quadra.' });
  assert.ok((await como('org@x.com', 'marcarLance', { roundId: 'nao-existe', timeA: 0, timeB: 2, time: 0, tipo: 'ponto' })).error.includes('transmissão'));
  const semTx = await ambiente({ transmitir: false });
  assert.ok((await semTx.lance(0, 'ana', 'saque')).error.includes('transmissão'));
});

await ta('com jogo em andamento não dá pra trocar os times; a ordem dos lados não muda no meio do jogo', async () => {
  const { lance, como, placar } = await ambiente();
  await lance(0, 'ana', 'saque');
  assert.deepEqual(await como('org@x.com', 'marcarLance', { roundId: 'r1', timeA: 0, timeB: 1, time: 1, jogadorId: 'caio', tipo: 'saque' }),
    { error: 'Encerre o jogo que está em andamento antes de trocar os times em quadra.' });
  // mesmo par invertido vale, e o placar continua "Time 1 × Time 3"
  const r = await como('org@x.com', 'marcarLance', { roundId: 'r1', timeA: 2, timeB: 0, time: 2, jogadorId: 'eva', tipo: 'cortada' });
  assert.equal(r.status, 'ok');
  assert.deepEqual([r.lances[1].timeA, r.lances[1].timeB, r.lances[1].jogo], [0, 2, 1]);
  assert.equal(await placar(), '1x1');
});

await ta('desfazer tira o último toque do jogo em andamento', async () => {
  const { lance, como, placar } = await ambiente();
  assert.deepEqual(await como('org@x.com', 'desfazerLance', { roundId: 'r1' }), { error: 'Não há lance pra desfazer.' });
  await lance(0, 'ana', 'saque'); await lance(0, 'bia', 'cortada'); await lance(2, 'eva', 'bolada');
  let r = await como('org@x.com', 'desfazerLance', { roundId: 'r1' });
  assert.deepEqual(r.lances.map((l) => l.tipo), ['saque', 'cortada']);
  r = await como('org@x.com', 'desfazerLance', { roundId: 'r1' });
  assert.equal(await placar(), '1x0');
  await como('org@x.com', 'desfazerLance', { roundId: 'r1' });
  assert.deepEqual(await como('org@x.com', 'desfazerLance', { roundId: 'r1' }), { error: 'Não há lance pra desfazer.' });
});

await ta('encerrar o jogo dá +1 vitória ao vencedor no Ao Vivo (com log), zera o placar e libera a troca de times', async () => {
  const { lance, como, placar, h } = await ambiente();
  assert.deepEqual(await como('org@x.com', 'encerrarJogoAoVivo', { roundId: 'r1' }), { error: 'Não há jogo em andamento.' });
  await lance(0, 'ana', 'saque'); await lance(2, 'eva', 'cortada');
  assert.deepEqual(await como('org@x.com', 'encerrarJogoAoVivo', { roundId: 'r1' }), { error: 'O placar está empatado: ajuste antes de encerrar o jogo.' });
  await lance(2, '', 'ponto');
  const r = await como('org@x.com', 'encerrarJogoAoVivo', { roundId: 'r1' });
  assert.equal(r.status, 'ok'); assert.equal(r.vencedor, 2); assert.deepEqual(r.placar, [1, 2]);
  const av = await h.post({ action: 'lerAoVivo' });
  assert.deepEqual(av.rounds[0].times.map((t) => t.vitorias), [0, 0, 1]);
  assert.deepEqual(av.log.map((l) => [l.timeIndex, l.delta]), [[2, 1]]);
  assert.equal(await placar(), '0x0');
  assert.deepEqual(await como('org@x.com', 'desfazerLance', { roundId: 'r1' }), { error: 'Não há lance pra desfazer.' }); // jogo encerrado não volta
  // próximo jogo: outro par de times, numerado como jogo 2
  const r2 = await como('org@x.com', 'marcarLance', { roundId: 'r1', timeA: 2, timeB: 1, time: 1, jogadorId: 'duda', tipo: 'bloqueio' });
  assert.equal(r2.status, 'ok');
  assert.deepEqual([r2.lances.at(-1).jogo, r2.lances.at(-1).timeA, r2.lances.at(-1).timeB], [2, 2, 1]);
  assert.equal(await placar(), '0x1');
  // as vitórias continuam ajustáveis à mão, como sempre
  assert.deepEqual(await como('org@x.com', 'salvarParcialAoVivo', { roundId: 'r1', vitoriasPorTime: [1, 0, 1] }), { status: 'ok' });
  assert.deepEqual((await h.post({ action: 'lerAoVivo' })).rounds[0].times.map((t) => t.vitorias), [1, 0, 1]);
});

await ta('totais pro cartão: por jogador no ano e de sempre, por dia; toque no número e fim não contam; rodada removida some', async () => {
  const { lance, como, h, d, repo } = await ambiente();
  await lance(0, 'ana', 'saque'); await lance(0, 'ana', 'saque'); await lance(0, 'ana', 'bolada'); await lance(2, 'eva', 'bloqueio');
  await lance(0, '', 'ponto'); await como('org@x.com', 'encerrarJogoAoVivo', { roundId: 'r1' });
  // um lance do ano passado (outra rodada): entra só no "de sempre"
  await addRound(d, { id: 'velha', data: '2025-03-04', rascunho: false, vencedores: [0], times: [{ nome: 'A', vitorias: 1, playerIds: ['ana'] }, { nome: 'B', vitorias: 0, playerIds: ['eva'] }] });
  await repo.inserirLance({ id: 'antigo', round_id: 'velha', data: '2025-03-04', jogo: 1, time_a: 0, time_b: 1, time_index: 0, jogador_id: 'ana', tipo: 'saque', autor_email: 'x', criado_em: '2025-03-04T23:00:00.000Z' });
  // lance de rodada que não existe: ignorado
  await repo.inserirLance({ id: 'orfao', round_id: 'sumiu', data: DATA, jogo: 1, time_a: 0, time_b: 1, time_index: 0, jogador_id: 'ana', tipo: 'saque', autor_email: 'x', criado_em: '2026-12-29T23:00:00.000Z' });
  let g = (await h.get()).lances;
  assert.deepEqual(g.porJogador, { ana: { saque: 2, bolada: 1 }, eva: { bloqueio: 1 } });
  assert.deepEqual(g.geral, { ana: { saque: 3, bolada: 1 }, eva: { bloqueio: 1 } });
  // totais de cada ano, pro Ranking do ano escolhido (v23.3)
  assert.deepEqual(g.porAno, { 2025: { ana: { saque: 1 } }, 2026: { ana: { saque: 2, bolada: 1 }, eva: { bloqueio: 1 } } });
  assert.deepEqual(g.dias, [{ data: DATA, porJogador: { ana: { saque: 2, bolada: 1 }, eva: { bloqueio: 1 } } }]);
  assert.equal(g.aoVivo.length, 6); // r1 ainda ao vivo: 4 lances + ponto + fim
  // jogo encerrado fica salvo (v23.1): placar, vencedor e o que cada um marcou nele; o lance solto da rodada velha (sem "fim") não vira jogo
  assert.deepEqual(g.jogos, [{ roundId: 'r1', data: DATA, jogo: 1, timeA: 0, timeB: 2, placar: [3, 1], vencedor: 0, em: g.jogos[0].em,
    porJogador: { ana: { saque: 2, bolada: 1 }, eva: { bloqueio: 1 } } }]);
  assert.ok(!JSON.stringify(g).includes('@'));
  // transmissão encerrada: as linhas ao vivo saem do GET, os totais ficam
  await como('org@x.com', 'cancelarTransmissaoAoVivo', { roundId: 'r1' });
  g = (await h.get()).lances;
  assert.equal(g.aoVivo.length, 0);
  assert.deepEqual(g.porJogador.ana, { saque: 2, bolada: 1 });
  assert.equal(g.jogos.length, 1); // o jogo salvo continua lá depois da transmissão
  // rodada removida: os lances dela param de contar
  await removeRound(d, 'r1');
  g = (await h.get()).lances;
  assert.deepEqual(g.porJogador, {});
  assert.deepEqual(g.geral, { ana: { saque: 1 } });
  assert.deepEqual(g.jogos, []);
});

await ta('placarDoJogo bate com a conta feita na mão em 300 jogos sorteados (nunca negativo)', async () => {
  const tipos = [...Object.keys(TIPOS), 'ponto', 'menos'];
  let semente = 12345;
  const sorteio = (n) => { semente = (semente * 1103515245 + 12345) % 2147483648; return semente % n; };
  for (let jogo = 0; jogo < 300; jogo++) {
    const linhas = [];
    let a = 0, b = 0;
    for (let i = 0, total = sorteio(60); i < total; i++) {
      const tipo = tipos[sorteio(tipos.length)];
      const ladoA = sorteio(2) === 0;
      linhas.push({ time_a: 3, time_b: 1, time_index: ladoA ? 3 : 1, tipo, ordem: i + 1, criado_em: '2026-12-29T23:00:00.000Z' });
      const efeito = tipo === 'ponto' ? 'ponto' : TIPOS[tipo];
      if (efeito === 'ponto') { if (ladoA) a++; else b++; }
      else if (efeito === 'erro') { if (ladoA) b++; else a++; }
      else if (tipo === 'menos') { if (ladoA) a = Math.max(0, a - 1); else b = Math.max(0, b - 1); }
    }
    const p = placarDoJogo(linhas);
    assert.deepEqual(p, { a, b });
    assert.ok(p.a >= 0 && p.b >= 0);
  }
  // mapearLances puro: ano e janela de dias pelo relógio do Brasil
  const m = mapearLances([{ id: '1', round_id: 'r', data: '2027-01-01', jogo: 1, time_a: 0, time_b: 1, time_index: 0, jogador_id: 'x', tipo: 'saque', ordem: 1, criado_em: '2027-01-01T23:00:00Z' }],
    ['r'], [], new Date('2027-01-02T01:00:00Z')); // ainda 1º de janeiro, 22h, em Brasília
  assert.equal(m.ano, '2027');
  assert.deepEqual(m.dias, [{ data: '2027-01-01', porJogador: { x: { saque: 1 } } }]);
});

fim();
