// 📣 Mural da galera (prévia 2027): os posts que o app "posta sozinho" a partir das rodadas, votações e aniversários.
// Rodar: node tests/mural-front.test.js   (HTML_ARQUIVO=<outro .html> testa outro arquivo)
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const arquivo = process.env.HTML_ARQUIVO ? path.resolve(process.env.HTML_ARQUIVO) : path.join(__dirname, '..', 'volei-dashboard.html');
const html = fs.readFileSync(arquivo, 'utf8').replace(/\r/g, '');
const ini = html.indexOf('// <mural-puro>');
const fim = html.indexOf('// </mural-puro>');
if(ini < 0){ console.log('pulado - este arquivo ainda não tem o bloco <mural-puro>'); process.exit(0); }
assert.ok(fim > ini, 'bloco <mural-puro> sem fim');
const { postsDoMural, muralHaQuanto } = new Function(html.slice(ini, fim) + 'return { postsDoMural, muralHaQuanto };')();

let falhas = 0;
function t(nome, fn){ try { fn(); console.log('ok    -', nome); } catch(e){ falhas++; console.log('FALHA -', nome, '\n       ', e.message); } }
const rodada = (id, data, times, vencedores, extra) => Object.assign({ id, data, times: times.map((ids, i) => ({ nome: 'Time ' + (i + 1), playerIds: ids, vitorias: i === (vencedores || [])[0] ? 5 : 1 })), vencedores: vencedores || [] }, extra);

t('sem dados: lista vazia, sem erro', () => {
  assert.deepEqual(postsDoMural([], [], [], '2027-01-05'), []);
  assert.deepEqual(postsDoMural(null, null, null, '2027-01-05'), []);
});
t('campeão do dia: time, vitórias e todo mundo do time (convidado incluído)', () => {
  const p = postsDoMural([rodada('r1', '2027-01-05', [['a', 'b'], ['c', 'convidado:Leo#x1']], [1])], [], [], '2027-01-06');
  assert.equal(p.length, 1);
  assert.deepEqual({ tipo: p[0].tipo, time: p[0].time, vitorias: p[0].vitorias, ids: p[0].ids }, { tipo: 'campeao', time: 'Time 2', vitorias: 5, ids: ['c', 'convidado:Leo#x1'] });
});
t('rascunho não vira post; rodada sem vencedor também não', () => {
  const p = postsDoMural([rodada('r1', '2027-01-05', [['a'], ['b']], [0], { rascunho: true }), rodada('r2', '2027-01-05', [['a'], ['b']], [])], [], [], '2027-01-06');
  assert.equal(p.filter(x => x.tipo === 'campeao').length, 0);
});
t('estreia: só a partir do 2º dia de jogo do grupo, e convidado não conta', () => {
  const p = postsDoMural([
    rodada('r1', '2027-01-05', [['a', 'b'], ['c']], [0]),
    rodada('r2', '2027-01-12', [['a', 'novo'], ['c', 'convidado:Zé#1']], [1]),
  ], [], [], '2027-01-13');
  assert.deepEqual(p.filter(x => x.tipo === 'estreia').map(x => x.ids), [['novo']]);
});
t('marca de presença: conta DIAS (duas rodadas no mesmo dia = 1) e posta ao chegar em 10', () => {
  const rounds = [];
  for(let i = 1; i <= 10; i++){
    const d = '2027-01-' + String(i).padStart(2, '0');
    rounds.push(rodada('a' + i, d, [['x'], ['y']], []), rodada('b' + i, d, [['x'], ['y']], []));
  }
  const p = postsDoMural(rounds, [], [], '2027-01-11', 50).filter(x => x.tipo === 'jogos');
  assert.deepEqual(p.map(x => [x.ids[0], x.total, x.data]).sort(), [['x', 10, '2027-01-10'], ['y', 10, '2027-01-10']]);
});
t('marca de títulos: 5º título vira post no dia em que aconteceu', () => {
  const rounds = [];
  for(let i = 1; i <= 6; i++) rounds.push(rodada('r' + i, '2027-02-' + String(i).padStart(2, '0'), [['x'], ['y']], [0]));
  const p = postsDoMural(rounds, [], [], '2027-02-07', 50).filter(x => x.tipo === 'titulos');
  assert.deepEqual(p.map(x => [x.ids[0], x.total, x.data]), [['x', 5, '2027-02-05']]);
});
t('votação: só fechada e com Craque eleito; Bola Murcha vai junto', () => {
  const p = postsDoMural([], [
    { data: '2027-01-05', aberta: true, resultado: null },
    { data: '2027-01-12', aberta: false, resultado: { craque: { ids: [], votos: 0 }, murcha: { ids: [], votos: 0 } } },
    { data: '2027-01-19', aberta: false, resultado: { craque: { ids: ['a'], votos: 4 }, murcha: { ids: ['b'], votos: 3 } } },
  ], [], '2027-01-20');
  assert.equal(p.length, 1);
  assert.deepEqual({ tipo: p[0].tipo, ids: p[0].ids, murcha: p[0].murcha, votos: p[0].votos }, { tipo: 'craque', ids: ['a'], murcha: ['b'], votos: 4 });
});
t('ordem: mais novo primeiro; aniversário de hoje no topo; limite respeitado; ids únicos', () => {
  const rounds = [];
  for(let i = 1; i <= 20; i++) rounds.push(rodada('r' + i, '2027-03-' + String(i).padStart(2, '0'), [['x'], ['y']], [0]));
  const p = postsDoMural(rounds, [], [{ id: 'x' }], '2027-03-20', 6);
  assert.equal(p.length, 6);
  assert.equal(p[0].tipo, 'aniversario');
  for(let i = 1; i < p.length; i++) assert.ok(p[i - 1].data >= p[i].data);
  assert.equal(new Set(p.map(x => x.id)).size, p.length);
});
t('"há quanto tempo"', () => {
  assert.equal(muralHaQuanto('2027-01-05', '2027-01-05'), 'hoje');
  assert.equal(muralHaQuanto('2027-01-04', '2027-01-05'), 'ontem');
  assert.equal(muralHaQuanto('2027-01-02', '2027-01-05'), 'há 3 dias');
  assert.equal(muralHaQuanto('2026-12-29', '2027-01-05'), 'há 1 semana');
  assert.equal(muralHaQuanto('2026-12-10', '2027-01-05'), 'há 3 semanas');
  assert.equal(muralHaQuanto('2026-09-01', '2027-01-05'), 'há 4 meses');
  assert.equal(muralHaQuanto('2027-01-09', '2027-01-05'), 'hoje');
});
console.log(falhas ? '\n' + falhas + ' FALHA(S)' : '\nTODOS OS TESTES PASSARAM');
process.exit(falhas ? 1 : 0);
