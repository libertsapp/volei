// 🏆 Campeões do ano (v22.3): o cartão sai do Início sozinho quando aparece check-in aberto ou rodada num ano DEPOIS
// do ano do destaque. Rodar: node tests/destaque-front.test.js   (HTML_ARQUIVO=<outro .html> testa o Meme)
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const arquivo = process.env.HTML_ARQUIVO ? path.resolve(process.env.HTML_ARQUIVO) : path.join(__dirname, '..', 'volei-dashboard.html');
const html = fs.readFileSync(arquivo, 'utf8').replace(/\r/g, '');
const ini = html.indexOf('// <destaque-puro>');
const fim = html.indexOf('// </destaque-puro>');
assert.ok(ini > -1 && fim > ini, 'bloco <destaque-puro> não encontrado');
const { destaqueAnoEncerrado } = new Function(html.slice(ini, fim) + 'return { destaqueAnoEncerrado };')();

let falhas = 0;
function t(nome, fn){ try { fn(); console.log('ok    -', nome); } catch(e){ falhas++; console.log('FALHA -', nome, '\n       ', e.message); } }

t('ainda em 2026 (último jogo de 2026, nada aberto): cartão fica', () => {
  assert.equal(destaqueAnoEncerrado('2026', ['', null, '2026-11-17', '2026-12-18']), false);
});
t('check-in de 2027 aberto (1º ou 2º jogo do dia): cartão sai', () => {
  assert.equal(destaqueAnoEncerrado('2026', ['2027-01-06', null, '2026-12-18']), true);
  assert.equal(destaqueAnoEncerrado('2026', ['', '2027-01-06', '2026-12-18']), true);
});
t('check-in já fechado, mas com rodada de 2027 lançada: cartão continua fora', () => {
  assert.equal(destaqueAnoEncerrado('2026', ['', null, '2026-12-18', '2027-01-06']), true);
});
t('check-in de dezembro do MESMO ano aberto depois de postar: cartão fica', () => {
  assert.equal(destaqueAnoEncerrado('2026', ['2026-12-22']), false);
});
t('destaque de ano antigo (2025) com dados de 2026: sai; trocar a temporada pra 2026 faz voltar', () => {
  assert.equal(destaqueAnoEncerrado('2025', ['2026-03-01']), true);
  assert.equal(destaqueAnoEncerrado('2026', ['2026-03-01']), false);
});
t('sem ano (ou ano inválido): não dá pra saber, cartão fica', () => {
  for (const ano of ['', null, undefined, '26', 'abcd']) assert.equal(destaqueAnoEncerrado(ano, ['2099-01-01']), false, String(ano));
});
t('datas vazias, nulas ou em formato estranho não derrubam nada', () => {
  assert.equal(destaqueAnoEncerrado('2026', null), false);
  assert.equal(destaqueAnoEncerrado('2026', [undefined, '', '06/01/2027', 'lixo']), false);
});

console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTODOS OS TESTES PASSARAM');
process.exit(falhas ? 1 : 0);
