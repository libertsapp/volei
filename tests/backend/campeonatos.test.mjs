// 🏆 Campeonatos internos (v26.0): chave do mata-mata (com folgas), todos contra todos, classificação e desempate,
// resultado por parciais, avanço na chave, pódio, transmissão ponto a ponto, estatísticas separadas e permissões.
import assert from 'node:assert/strict';
import { ta, t, fim } from './executor.mjs';
import { fixture } from './fixture.mjs';
import { criarRepoMemoria } from '../../backend/repo-memoria.js';
import { criarHandler } from '../../backend/handler.js';
import { PERMISSOES } from '../../backend/permissoes.js';
import { ordemDaChave, gerarMataMata, gerarPontos, resultadoDasParciais, classificacao, avancar } from '../../backend/campeonatos.js';

const TOKENS = {
  'tok-a': { ok: true, email: 'a@exemplo.com', nome: 'A' }, // admin
  'tok-b': { ok: true, email: 'b@exemplo.com', nome: 'B' }, // organizador
  'tok-c': { ok: true, email: 'c@exemplo.com', nome: 'C' }  // jogador
};
const verificarToken = async (tk) => (!tk ? { ok: false, erro: 'Sem token de login. Entre com sua conta Google.' } : TOKENS[tk] || { ok: false, erro: 'inválido' });
let seq = 0;
const novo = async (nJogadores = 16) => {
  const repo = criarRepoMemoria(structuredClone(fixture));
  for (let i = 3; i <= nJogadores; i++) await repo.inserirJogador({ id: 'p' + i, nome: 'Jogador ' + i, apelido: null, foto: null, estrelas: 3, sexo: 'M', porte: null, ordem: i });
  const h = criarHandler({ repo, config: { adminPassword: '' }, verificarToken, avisar: () => {}, relogio: () => new Date('2027-01-05T15:00:00.000Z'), gerarId: () => 'id-' + (++seq) });
  const org = (action, extra) => h.post({ action, idToken: 'tok-b', ...extra });
  return { repo, h, org };
};
// n times de "por" jogadores, com p1, p2, ... em ordem
const times = (n, por) => Array.from({ length: n }, (_, i) => ({ nome: 'Time ' + (i + 1), jogadores: Array.from({ length: por }, (_, k) => 'p' + (i * por + k + 1)) }));
const camp = (r, id) => r.campeonatos.find((c) => c.id === id);
const jogo = (c, id) => c.jogos.find((j) => j.id === id);

t('ordem da chave: 1º contra o último, e os dois melhores só se cruzam na final', () => {
  assert.deepEqual(ordemDaChave(2), [1, 2]);
  assert.deepEqual(ordemDaChave(4), [1, 4, 2, 3]);
  assert.deepEqual(ordemDaChave(8), [1, 8, 4, 5, 2, 7, 3, 6]);
});

t('mata-mata: 8 times = 4 quartas, 2 semis, final e 3º lugar; 5 times = três folgas na 1ª fase', () => {
  const oito = gerarMataMata(['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8'], true);
  assert.deepEqual(oito.map((j) => j.fase), ['Quartas de final', 'Quartas de final', 'Quartas de final', 'Quartas de final', 'Semifinal', 'Semifinal', 'Final', '3º lugar']);
  assert.deepEqual([oito[0].a, oito[0].b], ['t1', 't8']);
  assert.deepEqual([oito[4].deA, oito[4].deB], ['j1', 'j2']);
  assert.equal(oito[7].perdedores, true);
  const cinco = gerarMataMata(['t1', 't2', 't3', 't4', 't5'], false);
  assert.equal(cinco.length, 7);
  assert.deepEqual(cinco.filter((j) => j.status === 'folga').map((j) => j.vencedor), ['t1', 't2', 't3']);
  assert.deepEqual([cinco[1].a, cinco[1].b], ['t4', 't5']); // o único jogo de verdade da 1ª fase
  // 2 times: só a final; 3 times: nunca tem 3º lugar
  assert.deepEqual(gerarMataMata(['t1', 't2'], true).map((j) => j.fase), ['Final']);
  assert.equal(gerarMataMata(['t1', 't2', 't3'], true).some((j) => j.perdedores), false);
});

t('por pontos: todo mundo joga contra todo mundo uma vez, ninguém joga duas vezes na mesma rodada', () => {
  for (const n of [3, 4, 5, 6, 7, 8]) {
    const ids = Array.from({ length: n }, (_, i) => 't' + (i + 1));
    const jogos = gerarPontos(ids, false);
    assert.equal(jogos.length, n * (n - 1) / 2, n + ' times');
    const pares = new Set(jogos.map((j) => [j.a, j.b].sort().join('x')));
    assert.equal(pares.size, jogos.length);
    for (const r of new Set(jogos.map((j) => j.rodada))) {
      const daRodada = jogos.filter((j) => j.rodada === r).flatMap((j) => [j.a, j.b]);
      assert.equal(new Set(daRodada).size, daRodada.length, 'rodada ' + r);
    }
  }
  assert.equal(gerarPontos(['t1', 't2', 't3', 't4'], true).filter((j) => j.final).length, 1);
});

t('parciais: 1 set, melhor de 3, empate, set sobrando e número inválido', () => {
  assert.deepEqual(resultadoDasParciais([[25, 20]], 1), { sets: [1, 0], vencedor: 'a' });
  assert.deepEqual(resultadoDasParciais([[20, 25], [25, 10], [13, 15]], 3), { sets: [1, 2], vencedor: 'b' });
  assert.deepEqual(resultadoDasParciais([[25, 20], [25, 22]], 3), { sets: [2, 0], vencedor: 'a' });
  assert.match(resultadoDasParciais([[25, 20]], 3).erro, /ganhar 2 sets/);
  assert.match(resultadoDasParciais([[25, 20], [25, 22], [25, 10]], 3).erro, /Sobrou set/);
  assert.match(resultadoDasParciais([[25, 20], [20, 25]], 1).erro, /Sobrou set/);
  assert.match(resultadoDasParciais([[20, 20]], 1).erro, /empatado/);
  assert.match(resultadoDasParciais([[25.5, 20]], 1).erro, /inválido/);
  assert.match(resultadoDasParciais([], 1).erro, /Informe/);
});

t('classificação: 3 por vitória, 2×1 divide 2 e 1, desempate por vitórias, saldo e confronto direto', () => {
  const c = { formato: 'pontos', melhorDe: 3, finalMelhorDe: 3, times: ['t1', 't2', 't3'].map((id) => ({ id, nome: id, jogadores: [] })), jogos: gerarPontos(['t1', 't2', 't3'], false) };
  const por = (a, b) => c.jogos.find((j) => (j.a === a && j.b === b) || (j.a === b && j.b === a));
  const fecha = (a, b, parciais) => { const j = por(a, b); const inv = j.a !== a; j.parciais = parciais.map((p) => (inv ? [p[1], p[0]] : p)); j.status = 'encerrado'; j.vencedor = a; };
  fecha('t1', 't2', [[25, 20], [20, 25], [15, 10]]); // 2×1: t1 2 pts, t2 1 pt
  fecha('t2', 't3', [[25, 10], [25, 10]]);           // 2×0: t2 3 pts
  let tab = classificacao(c);
  assert.deepEqual(tab.map((l) => [l.timeId, l.pts, l.v]), [['t2', 4, 1], ['t1', 2, 1], ['t3', 0, 0]]);
  fecha('t3', 't1', [[25, 23], [25, 23]]);           // t3 3 pts: t2 4, t3 3, t1 2
  tab = classificacao(c);
  assert.deepEqual(tab.map((l) => l.timeId), ['t2', 't3', 't1']);
  assert.equal(tab[0].saldo, 30 - 5);
  avancar(c, '2027-01-05T00:00:00.000Z');
  assert.deepEqual([c.status, c.campeao, c.vice, c.terceiroLugar], ['encerrado', 't2', 't3', 't1']);
});

await ta('criar: valida nome, formato, times e jogadores; jogador não cria; todos veem pelo GET', async () => {
  const { h, org } = await novo();
  const base = { nome: 'Copa de Verão', formato: 'mata', porTime: 2, times: times(4, 2), terceiro: true };
  assert.match((await org('criarCampeonato', { campeonato: { ...base, nome: ' ' } })).error, /nome/);
  assert.match((await org('criarCampeonato', { campeonato: { ...base, formato: 'x' } })).error, /formato/);
  assert.match((await org('criarCampeonato', { campeonato: { ...base, times: times(1, 2) } })).error, /Número de times/);
  assert.match((await org('criarCampeonato', { campeonato: { ...base, formato: 'pontos', times: times(2, 2) } })).error, /de 3 a/);
  assert.match((await org('criarCampeonato', { campeonato: { ...base, porTime: 1 } })).error, /mais de 1/);
  assert.match((await org('criarCampeonato', { campeonato: { ...base, times: [{ jogadores: ['p1', 'p2'] }, { jogadores: ['p2', 'p3'] }] } })).error, /dois times/);
  assert.match((await org('criarCampeonato', { campeonato: { ...base, times: [{ jogadores: ['p1'] }, { jogadores: ['zzz'] }] } })).error, /não encontrado/);
  assert.match((await org('criarCampeonato', { campeonato: { ...base, times: [{ nome: 'X', jogadores: ['p1'] }, { nome: 'x', jogadores: ['p2'] }] } })).error, /mesmo nome/);
  assert.equal((await h.post({ action: 'criarCampeonato', idToken: 'tok-c', campeonato: base })).status, undefined); // jogador comum não cria
  assert.equal((await h.get()).campeonatos, undefined); // nada criado: a leitura fica como antes
  const r = await org('criarCampeonato', { campeonato: base });
  assert.equal(r.status, 'ok');
  const c = camp(r, r.id);
  assert.deepEqual([c.nome, c.formato, c.status, c.times.length, c.jogos.length, c.terceiro], ['Copa de Verão', 'mata', 'andamento', 4, 4, true]);
  assert.deepEqual(c.times[0].jogadores, [{ id: 'p1', nome: 'Ana' }, { id: 'p2', nome: 'Bru' }]); // vale o apelido
  assert.match(c.times[0].cor, /^#[0-9a-f]{6}$/i);
  assert.equal((await h.get()).campeonatos.length, 1);
  assert.match((await org('criarCampeonato', { campeonato: base })).error, /Já existe/);
  assert.deepEqual(PERMISSOES.criarCampeonato, ['organizador', 'admin']);
  assert.deepEqual(PERMISSOES.removerCampeonato, ['admin']);
});

await ta('mata-mata de 4: semis, final em melhor de 3, 3º lugar, pódio; correção só enquanto o jogo seguinte não foi jogado', async () => {
  const { org } = await novo();
  let r = await org('criarCampeonato', { campeonato: { nome: 'Copa', formato: 'mata', porTime: 2, times: times(4, 2), terceiro: true, finalMelhorDe: 3 } });
  const id = r.id;
  const lanca = (jogoId, parciais) => org('lancarJogoCampeonato', { id, jogoId, parciais });
  // final e 3º lugar ainda sem times
  assert.match((await lanca('j3', [[25, 20]])).error, /dois times definidos/);
  r = await lanca('j1', [[25, 18]]); // Time 1 × Time 4
  assert.deepEqual([jogo(camp(r, id), 'j3').a, jogo(camp(r, id), 'j4').a], ['t1', 't4']); // vencedor na final, perdedor no 3º lugar
  r = await lanca('j1', [[18, 25]]); // corrige: agora ganhou o Time 4
  assert.deepEqual([jogo(camp(r, id), 'j3').a, jogo(camp(r, id), 'j4').a], ['t4', 't1']);
  r = await lanca('j2', [[25, 23]]); // Time 2 × Time 3
  assert.deepEqual([jogo(camp(r, id), 'j3').b, jogo(camp(r, id), 'j4').b], ['t2', 't3']);
  assert.match((await lanca('j3', [[25, 20]])).error, /ganhar 2 sets/); // a final é melhor de 3
  r = await lanca('j3', [[25, 20], [20, 25], [15, 12]]);
  assert.equal(camp(r, id).status, 'andamento'); // falta o 3º lugar
  assert.match((await lanca('j1', [[25, 0]])).error, /jogo seguinte já foi jogado/); // trocar o vencedor da semi agora não dá
  assert.equal((await lanca('j1', [[10, 25]])).status, 'ok');                       // mesmo vencedor, outro placar: pode
  assert.match((await org('reabrirJogoCampeonato', { id, jogoId: 'j2' })).error, /desfaça ele primeiro/);
  r = await lanca('j4', [[25, 21]]);
  const c = camp(r, id);
  assert.deepEqual([c.status, c.campeao, c.vice, c.terceiroLugar], ['encerrado', 't4', 't2', 't1']);
  // estatísticas: jogos e vitórias do time de cada um (separadas: nada disso mexe em rodadas)
  const ana = c.estatisticas.find((e) => e.jogadorId === 'p1'); // Time 1: perdeu a semi, ganhou o 3º lugar
  assert.deepEqual([ana.jogos, ana.vitorias], [2, 1]);
  assert.deepEqual((await (await novo()).h.get()).rounds.length, fixture.rodadas.length);
  // desfazer a final reabre o campeonato
  r = await org('reabrirJogoCampeonato', { id, jogoId: 'j3' });
  assert.deepEqual([camp(r, id).status, camp(r, id).campeao], ['andamento', null]);
});

await ta('mata-mata de 5: quem folga já aparece na fase seguinte', async () => {
  const { org } = await novo();
  const r = await org('criarCampeonato', { campeonato: { nome: 'Cinco', formato: 'mata', porTime: 1, times: times(5, 1) } });
  const c = camp(r, r.id);
  assert.equal(c.jogos.filter((j) => j.status === 'folga').length, 3);
  const semis = c.jogos.filter((j) => j.fase === 'Semifinal');
  assert.deepEqual([semis[0].a, semis[0].b, semis[1].a, semis[1].b], ['t1', null, 't2', 't3']); // t1 espera o vencedor de t4 × t5
});

await ta('por pontos com final: tabela, finalistas definidos quando a fase acaba, campeão é quem ganha a final', async () => {
  const { org } = await novo();
  let r = await org('criarCampeonato', { campeonato: { nome: 'Liga', formato: 'pontos', porTime: 2, times: times(4, 2), finalPontos: true } });
  const id = r.id;
  let c = camp(r, id);
  assert.equal(c.jogos.length, 7);
  assert.equal(c.tabela.length, 4);
  // cada time vence quem tem número maior (t1 ganha todas, t4 perde todas)
  for (const j of c.jogos.filter((x) => !x.final)) {
    const aVence = Number(j.a.slice(1)) < Number(j.b.slice(1));
    r = await org('lancarJogoCampeonato', { id, jogoId: j.id, parciais: [aVence ? [25, 20] : [20, 25]] });
    assert.equal(r.status, 'ok', JSON.stringify(r));
  }
  c = camp(r, id);
  assert.deepEqual(c.tabela.map((l) => [l.pos, l.timeId, l.pts]), [[1, 't1', 9], [2, 't2', 6], [3, 't3', 3], [4, 't4', 0]]);
  const final = c.jogos.find((j) => j.final);
  assert.deepEqual([final.a, final.b, c.status], ['t1', 't2', 'andamento']);
  r = await org('lancarJogoCampeonato', { id, jogoId: final.id, parciais: [[22, 25]] }); // zebra: o 2º ganha a final
  c = camp(r, id);
  assert.deepEqual([c.status, c.campeao, c.vice, c.terceiroLugar], ['encerrado', 't2', 't1', 't3']);
  assert.match((await org('lancarJogoCampeonato', { id, jogoId: 'j1', parciais: [[0, 25]] })).error, /não dá mais|não pode mais/);
});

await ta('ao vivo: pontos por lance, desfazer, fechar set, jogo decidido encerra sozinho e as estatísticas somam', async () => {
  const { org, h } = await novo();
  let r = await org('criarCampeonato', { campeonato: { nome: 'Vivo', formato: 'mata', porTime: 2, times: times(2, 2), finalMelhorDe: 3 } });
  const id = r.id, jogoId = 'j1';
  const ac = (action, extra) => org(action, { id, jogoId, ...extra });
  assert.match((await ac('lanceCampeonato', { timeId: 't1' })).error, /não está ao vivo/);
  assert.equal((await h.post({ action: 'iniciarJogoCampeonato', idToken: 'tok-c', id, jogoId })).status, undefined); // jogador comum não transmite
  r = await ac('iniciarJogoCampeonato');
  assert.equal(jogo(camp(r, id), jogoId).status, 'aovivo');
  assert.match((await ac('lanceCampeonato', { timeId: 't9' })).error, /Time inválido/);
  assert.match((await ac('lanceCampeonato', { timeId: 't1', jogadorId: 'p3', tipo: 'ace' })).error, /não é desse time/);
  await ac('lanceCampeonato', { timeId: 't1', jogadorId: 'p1', tipo: 'ace' });
  await ac('lanceCampeonato', { timeId: 't1', jogadorId: 'p1', tipo: 'ataque' });
  await ac('lanceCampeonato', { timeId: 't2', tipo: 'erro' });
  r = await ac('lanceCampeonato', { timeId: 't2', jogadorId: 'p3', tipo: 'bloqueio' });
  let j = jogo(camp(r, id), jogoId);
  assert.deepEqual(j.vivo, { a: 2, b: 2 });
  assert.equal(j.lances[0].tipo, 'bloqueio'); // o mais recente primeiro
  assert.match((await ac('fecharSetCampeonato')).error, /empatado/);
  r = await ac('desfazerLanceCampeonato');
  assert.deepEqual(jogo(camp(r, id), jogoId).vivo, { a: 2, b: 1 });
  r = await ac('fecharSetCampeonato'); // 1º set: 2×1 pro t1; melhor de 3, segue
  j = jogo(camp(r, id), jogoId);
  assert.deepEqual([j.status, j.parciais, j.vivo], ['aovivo', [[2, 1]], { a: 0, b: 0 }]);
  assert.match((await ac('desfazerLanceCampeonato')).error, /Não há ponto/); // não volta pro set fechado
  await ac('lanceCampeonato', { timeId: 't1', jogadorId: 'p2', tipo: 'ponto' });
  r = await ac('fecharSetCampeonato'); // 2×0 em sets: acabou
  const c = camp(r, id);
  j = jogo(c, jogoId);
  assert.deepEqual([j.status, j.vencedor, j.parciais, j.vivo, j.lances], ['encerrado', 't1', [[2, 1], [1, 0]], undefined, undefined]);
  assert.deepEqual([c.status, c.campeao], ['encerrado', 't1']);
  const ana = c.estatisticas.find((e) => e.jogadorId === 'p1');
  assert.deepEqual([ana.pontos, ana.aces, ana.ataques, ana.jogos, ana.vitorias], [2, 1, 1, 1, 1]);
  assert.equal(c.estatisticas[0].jogadorId, 'p1'); // quem mais pontuou vem primeiro
  assert.equal(c.estatisticas.find((e) => e.jogadorId === 'p3').pontos, 0); // o bloqueio desfeito não conta
  assert.equal(c.temLances, true);
});

await ta('times: renomear, trocar a cor, substituir jogador, agendar jogo e remover (só admin)', async () => {
  const { org, h } = await novo();
  let r = await org('criarCampeonato', { campeonato: { nome: 'Edita', formato: 'mata', porTime: 2, times: times(2, 2) } });
  const id = r.id;
  r = await org('editarTimeCampeonato', { id, timeId: 't1', nome: 'Tubarões', cor: '#112233' });
  assert.deepEqual([camp(r, id).times[0].nome, camp(r, id).times[0].cor], ['Tubarões', '#112233']);
  assert.match((await org('editarTimeCampeonato', { id, timeId: 't2', nome: 'tubarões' })).error, /Já existe/);
  assert.match((await org('substituirJogadorCampeonato', { id, timeId: 't1', sai: 'p1', entra: 'p3' })).error, /já está em um time/);
  r = await org('substituirJogadorCampeonato', { id, timeId: 't1', sai: 'p1', entra: 'p9' });
  assert.deepEqual(camp(r, id).times[0].jogadores.map((p) => p.id), ['p9', 'p2']);
  assert.ok(camp(r, id).estatisticas.some((e) => e.jogadorId === 'p1')); // quem saiu continua nas estatísticas
  r = await org('agendarJogoCampeonato', { id, jogoId: 'j1', quando: '  ter 12/01 · 21h ' });
  assert.equal(jogo(camp(r, id), 'j1').quando, 'ter 12/01 · 21h');
  assert.equal((await org('removerCampeonato', { id })).status, undefined); // organizador não remove
  r = await h.post({ action: 'removerCampeonato', idToken: 'tok-a', id });
  assert.equal(r.campeonatos, null);
  assert.match((await org('lancarJogoCampeonato', { id, jogoId: 'j1', parciais: [[25, 1]] })).error, /não encontrado/);
});

fim();
