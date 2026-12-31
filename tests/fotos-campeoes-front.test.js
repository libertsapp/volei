// 📸 Foto oficial dos campeões (v30.0): as contas puras da galeria (anos, meses, filtro e as recentes dos stories).
// Rodar: node tests/fotos-campeoes-front.test.js   (HTML_ARQUIVO=<outro .html> testa outro arquivo)
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(process.env.HTML_ARQUIVO || path.join(__dirname, '..', 'volei-dashboard.html'), 'utf8');
const ini = html.indexOf('// <fotos-campeoes-puro>');
const fim = html.indexOf('// </fotos-campeoes-puro>');
if(ini < 0){ console.log('pulado - este arquivo ainda não tem o bloco <fotos-campeoes-puro>'); process.exit(0); }
assert.ok(fim > ini, 'bloco <fotos-campeoes-puro> sem fim');
const { fcAnos, fcMeses, fcFiltrar, fcRecentes, fcDoJogador } = new Function(html.slice(ini, fim) + 'return { fcAnos, fcMeses, fcFiltrar, fcRecentes, fcDoJogador };')();

let falhas = 0;
function t(nome, fn){ try{ fn(); console.log('ok    -', nome); }catch(e){ falhas++; console.log('FALHA -', nome, '\n       ', e.message); } }

const fotos = ['2026-11-10', '2026-12-22', '2026-12-29', '2027-01-05', '2025-03-04'].map((data, i) => ({ roundId: 'r' + i, data, fotoUrl: 'https://x/' + i }));

t('anos: só os que têm foto, do mais novo pro mais antigo', () => {
  assert.deepEqual(fcAnos(fotos), ['2027', '2026', '2025']);
  assert.deepEqual(fcAnos([]), []);
  assert.deepEqual(fcAnos([{ data: 'lixo' }]), []);
});
t('meses: só os do ano pedido, em ordem', () => {
  assert.deepEqual(fcMeses(fotos, '2026'), ['11', '12']);
  assert.deepEqual(fcMeses(fotos, 2027), ['01']);
  assert.deepEqual(fcMeses(fotos, '2024'), []);
});
t('filtro: ano todo ou um mês, da mais nova pra mais antiga', () => {
  assert.deepEqual(fcFiltrar(fotos, '2026', '').map(f => f.data), ['2026-12-29', '2026-12-22', '2026-11-10']);
  assert.deepEqual(fcFiltrar(fotos, '2026', '12').map(f => f.data), ['2026-12-29', '2026-12-22']);
  assert.deepEqual(fcFiltrar(fotos, '2026', '01'), []);
  assert.deepEqual(fcFiltrar(fotos, '2025').map(f => f.data), ['2025-03-04']);
});
t('recentes (stories): dentro do prazo, sem data futura, limitadas e da mais nova pra mais antiga', () => {
  assert.deepEqual(fcRecentes(fotos, '2026-12-30', 60, 5).map(f => f.data), ['2026-12-29', '2026-12-22', '2026-11-10']);
  assert.deepEqual(fcRecentes(fotos, '2026-12-30', 10, 5).map(f => f.data), ['2026-12-29', '2026-12-22']);
  assert.deepEqual(fcRecentes(fotos, '2026-12-30', 60, 1).map(f => f.data), ['2026-12-29']);
  assert.deepEqual(fcRecentes(fotos, '2027-01-05', 7, 5).map(f => f.data), ['2027-01-05', '2026-12-29']);
  assert.deepEqual(fcRecentes(fotos, '2024-01-01', 60, 5), []);
});
t('fotos do jogador: só das rodadas que ele ganhou, da mais nova pra mais antiga; rodada apagada não quebra', () => {
  const campeoes = { a: ['p1', 'p2'], b: ['p2'], c: ['p1'] };
  const lista = [{ roundId: 'a', data: '2026-01-05' }, { roundId: 'b', data: '2026-02-05' }, { roundId: 'c', data: '2026-03-05' }, { roundId: 'sumiu', data: '2026-04-05' }];
  const de = id => fcDoJogador(lista, r => campeoes[r] || [], id).map(f => f.roundId);
  assert.deepEqual(de('p1'), ['c', 'a']);
  assert.deepEqual(de('p2'), ['b', 'a']);
  assert.deepEqual(de('p9'), []);
});

if(falhas){ console.log('\n' + falhas + ' falha(s)'); process.exit(1); }
console.log('\nTODOS OS TESTES PASSARAM');
