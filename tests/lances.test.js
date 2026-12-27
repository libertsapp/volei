// 🏐 Lances do jogo ao vivo (v23.0), contas do app: placar do jogo, separação em jogos, totais, prêmios, linha do cartão
// e post do mural. Também confere que o app e o servidor (backend/lances.js) usam a MESMA lista de lances e a mesma conta.
// Rodar: node tests/lances.test.js   (HTML_ARQUIVO=<outro .html> testa outro arquivo)
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const arquivo = process.env.HTML_ARQUIVO ? path.resolve(process.env.HTML_ARQUIVO) : path.join(__dirname, '..', 'volei-dashboard.html');
const html = fs.readFileSync(arquivo, 'utf8').replace(/\r/g, '');
const bloco = (nome) => { const i = html.indexOf('// <' + nome + '>'), f = html.indexOf('// </' + nome + '>'); return i < 0 ? null : html.slice(i, f); };
if(!bloco('lances-puro')){ console.log('pulado - este arquivo ainda não tem o bloco <lances-puro>'); process.exit(0); }
const L = new Function(bloco('lances-puro') + 'return { LANCES_TIPOS, lanceTipo, lancesPlacarDoJogo, lancesJogos, lancesTotais, lancesMarcas, lancesDestaques, lancesDoCartao, postsDeLances, lancesSalvos, lancesRanking };')();

let falhas = 0;
const pendentes = [];
function t(nome, fn){ pendentes.push(async () => { try { await fn(); console.log('ok    -', nome); } catch(e){ falhas++; console.log('FALHA -', nome, '\n       ', e.message); } }); }
// linha(jogo, time, tipo, jogadorId) com Time 0 × Time 2 em quadra
let seq = 0;
const linha = (jogo, time, tipo, jogadorId, par) => ({ id: 'l' + (++seq), roundId: 'r1', jogo, timeA: (par || [0, 2])[0], timeB: (par || [0, 2])[1], time, jogadorId: jogadorId || '', tipo, em: '2026-12-29T23:00:00.000Z' });

t('sem dados: nada quebra', () => {
  assert.deepEqual(L.lancesPlacarDoJogo([]), { a: 0, b: 0 });
  assert.deepEqual(L.lancesJogos([]), { aberto: null, encerrados: [], proximo: 1 });
  assert.deepEqual(L.lancesTotais(null), {});
  assert.deepEqual(L.lancesDestaques({}), []);
  assert.deepEqual(L.lancesDoCartao(undefined), []);
  assert.deepEqual(L.postsDeLances(null), []);
});

t('16 lances: 4 de ponto, 2 de erro, 8 de zoeira; todos com ícone, nome e prêmio', () => {
  assert.equal(L.LANCES_TIPOS.length, 16);
  assert.equal(new Set(L.LANCES_TIPOS.map(x => x.id)).size, 16);
  assert.equal(L.LANCES_TIPOS.filter(x => x.efeito === 'ponto').length, 4);
  assert.equal(L.LANCES_TIPOS.filter(x => x.efeito === 'erro').length, 2);
  assert.equal(L.LANCES_TIPOS.filter(x => x.z).length, 8);
  assert.deepEqual(L.LANCES_TIPOS.slice(-4).map(x => x.t), ['Levantamento de centavos', 'Não se move', 'Isolou a bola', 'Tentou roubar']); // v23.3
  assert.ok(L.LANCES_TIPOS.every(x => x.e && x.t && x.premio && /^[a-z_]+$/.test(x.id)));
  assert.ok(L.LANCES_TIPOS.filter(x => x.z).every(x => x.efeito === '')); // zoeira nunca mexe no placar
});

t('placar: ponto soma pro time, erro pro adversário, zoeira não mexe, toque no número soma e corrige sem ficar negativo', () => {
  const linhas = [linha(1, 0, 'saque', 'ana'), linha(1, 2, 'errou_saque', 'eva'), linha(1, 2, 'cortada', 'eva'), linha(1, 2, 'bolada', 'eva'),
    linha(1, 2, 'ponto'), linha(1, 2, 'menos'), linha(1, 2, 'menos'), linha(1, 2, 'menos'), linha(1, 0, 'rede', 'ana'), linha(1, 0, 'salvou', 'ana')];
  assert.deepEqual(L.lancesPlacarDoJogo(linhas), { a: 2, b: 1 });
});

t('jogos: o último sem "fim" é o que está em andamento; os encerrados guardam placar e vencedor', () => {
  const linhas = [linha(1, 0, 'saque', 'ana'), linha(1, 0, 'ponto'), linha(1, 2, 'cortada', 'eva'), linha(1, 0, 'fim'),
    linha(2, 1, 'bloqueio', 'caio', [2, 1]), linha(2, 2, 'ponto', '', [2, 1])];
  const j = L.lancesJogos(linhas);
  assert.equal(j.encerrados.length, 1);
  assert.deepEqual([j.encerrados[0].jogo, j.encerrados[0].placar, j.encerrados[0].vencedor], [1, [2, 1], 0]);
  assert.deepEqual([j.aberto.jogo, j.aberto.timeA, j.aberto.timeB, j.aberto.placar], [2, 2, 1, [1, 1]]);
  assert.equal(j.proximo, 3);
  // tudo encerrado: nenhum em andamento, e o próximo número segue
  const fechado = L.lancesJogos(linhas.concat([linha(2, 2, 'ponto', '', [2, 1]), linha(2, 2, 'fim', '', [2, 1])]));
  assert.equal(fechado.aberto, null);
  assert.equal(fechado.encerrados.length, 2);
  assert.equal(fechado.proximo, 3);
});

t('totais e marcas só contam lance de jogador', () => {
  const linhas = [linha(1, 0, 'saque', 'ana'), linha(1, 0, 'saque', 'ana'), linha(1, 0, 'bolada', 'ana'), linha(1, 2, 'bloqueio', 'eva'), linha(1, 0, 'ponto'), linha(1, 0, 'fim')];
  assert.deepEqual(L.lancesTotais(linhas), { ana: { saque: 2, bolada: 1 }, eva: { bloqueio: 1 } });
  assert.deepEqual(L.lancesMarcas(linhas), { ana: ['🎯', '🎯', '🤕'], eva: ['🧱'] });
});

t('prêmios: quem mais fez cada lance; empate divide; quem saiu do grupo fica de fora', () => {
  const tot = { ana: { saque: 3, bolada: 1 }, bia: { saque: 3, cortada: 2 }, saiu: { cortada: 9, bolada: 5 } };
  const d = L.lancesDestaques(tot, (id) => id !== 'saiu');
  assert.deepEqual(d.map(x => [x.tipo, x.ids, x.n, x.zoeira]), [['saque', ['ana', 'bia'], 3, false], ['cortada', ['bia'], 2, false], ['bolada', ['ana'], 1, true]]);
  assert.equal(d[0].titulo, 'Rei do saque');
  assert.equal(L.lancesDestaques(tot)[1].ids[0], 'saiu'); // sem o filtro, vale quem mais fez
});

t('linha do cartão: do que mais fez pro que menos fez, no máximo 5; empate segue a ordem do menu', () => {
  const c = L.lancesDoCartao({ bolada: 4, saque: 4, cortada: 7, rede: 1, furou: 2, lua: 1, salvou: 1 }, 5);
  assert.deepEqual(c.map(x => [x.id, x.n]), [['cortada', 7], ['saque', 4], ['bolada', 4], ['furou', 2], ['salvou', 1]]);
  assert.ok(c.every(x => x.e && x.t));
  assert.equal(L.lancesDoCartao({ saque: 0 }).length, 0);
});

t('post do mural: um por dia com lance, até 3 prêmios sérios e 2 de zoeira; dia sem prêmio não vira post', () => {
  const dias = [
    { data: '2026-12-29', porJogador: { ana: { saque: 2, cortada: 1, bloqueio: 1, largada: 1, bolada: 2, furou: 1, lua: 1 }, eva: { bloqueio: 3 } } },
    { data: '2026-12-22', porJogador: { saiu: { saque: 5 } } },
    { data: '2026-12-15', porJogador: { bia: { deixa: 1 } } },
  ];
  const posts = L.postsDeLances(dias, (id) => id !== 'saiu', 3);
  assert.deepEqual(posts.map(p => p.id), ['lances:2026-12-29', 'lances:2026-12-15']);
  assert.deepEqual(posts[0].destaques.map(x => x.tipo), ['saque', 'cortada', 'bloqueio', 'bolada', 'furou']);
  assert.deepEqual(posts[0].ids, ['ana', 'eva']);
  assert.equal(posts[0].tipo, 'lances');
});

t('jogos salvos: agrupa por rodada (a mais recente primeiro), jogos na ordem e vitórias contadas por time', () => {
  const j = (roundId, data, jogo, vencedor, par) => ({ roundId, data, jogo, timeA: (par || [0, 1])[0], timeB: (par || [0, 1])[1], placar: [3, 1], vencedor, porJogador: {} });
  const grupos = L.lancesSalvos([j('nova', '2026-12-29', 3, 2, [0, 2]), j('nova', '2026-12-29', 1, 0), j('velha', '2026-12-22', 1, 1), j('nova', '2026-12-29', 2, 0, [0, 2]),
    j('torta', '29/12/2026', 1, 0), null, j('', '2026-12-29', 1, 0)]);
  assert.deepEqual(grupos.map(g => g.roundId), ['nova', 'velha']);
  assert.deepEqual(grupos[0].jogos.map(x => x.jogo), [1, 2, 3]);
  assert.deepEqual(grupos[0].vitorias, { 0: 2, 2: 1 });
  assert.deepEqual(grupos[1].vitorias, { 1: 1 });
  // duas rodadas no mesmo dia: fica a ordem em que chegaram (o servidor manda a mais recente primeiro)
  assert.deepEqual(L.lancesSalvos([j('b', '2026-12-29', 1, 0), j('a', '2026-12-29', 1, 1)]).map(g => g.roundId), ['b', 'a']);
  assert.deepEqual(L.lancesSalvos([]), []);
  assert.deepEqual(L.lancesSalvos(null), []);
});

t('ranking dos destaques: até 3 por lance, do maior pro menor, empatados na mesma posição, sem quem saiu do grupo', () => {
  const porJogador = { ana: { saque: 3, bolada: 1 }, bia: { saque: 3 }, caio: { saque: 2 }, duda: { saque: 1 }, saiu: { saque: 9, cortada: 4 }, eva: { bolada: 0 } };
  const r = L.lancesRanking(porJogador, (id) => id !== 'saiu', 3);
  assert.deepEqual(r.map((c) => c.tipo), ['saque', 'bolada']); // cortada só tinha quem saiu: some
  assert.deepEqual(r[0].top, [{ id: 'ana', n: 3, pos: 1 }, { id: 'bia', n: 3, pos: 1 }, { id: 'caio', n: 2, pos: 3 }]);
  assert.equal(r[0].total, 4);
  assert.equal(r[0].titulo, 'Rei do saque');
  assert.deepEqual([r[1].top, r[1].zoeira], [[{ id: 'ana', n: 1, pos: 1 }], true]);
  assert.deepEqual(L.lancesRanking({}, null, 3), []);
  assert.deepEqual(L.lancesRanking(null, null, 3), []);
});

t('app e servidor: mesma lista de lances, mesmo efeito, e o mesmo placar em 300 jogos sorteados', async () => {
  const servidor = await import(pathToFileURL(path.join(__dirname, '..', 'backend', 'lances.js')).href);
  const doApp = {};
  L.LANCES_TIPOS.forEach(x => { doApp[x.id] = x.efeito; });
  assert.deepEqual(doApp, servidor.TIPOS);
  const tipos = Object.keys(servidor.TIPOS).concat(['ponto', 'menos']);
  let semente = 987654321;
  const sorteio = (n) => { semente = (semente * 1103515245 + 12345) % 2147483648; return semente % n; };
  for(let jogo = 0; jogo < 300; jogo++){
    const app = [], banco = [];
    for(let i = 0, total = sorteio(70); i < total; i++){
      const tipo = tipos[sorteio(tipos.length)], time = sorteio(2) ? 3 : 1;
      app.push({ jogo: 1, timeA: 3, timeB: 1, time, tipo, jogadorId: 'x' });
      banco.push({ jogo: 1, time_a: 3, time_b: 1, time_index: time, tipo, ordem: i + 1, criado_em: '2026-12-29T23:00:00.000Z' });
    }
    const p = L.lancesPlacarDoJogo(app);
    assert.deepEqual(p, servidor.placarDoJogo(banco));
    assert.ok(p.a >= 0 && p.b >= 0);
  }
});

(async () => {
  for(const p of pendentes) await p();
  console.log(falhas ? '\n' + falhas + ' FALHA(S)' : '\nTODOS OS TESTES PASSARAM');
  process.exit(falhas ? 1 : 0);
})();
