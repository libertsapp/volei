// 🔎 Buscas dentro das listas (v29.0): Ranking por nome; Histórico por data e por nome.
// Rodar: node tests/busca-listas.test.js   (HTML_ARQUIVO=<outro .html> testa outro arquivo)
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(process.env.HTML_ARQUIVO || path.join(__dirname, '..', 'volei-dashboard.html'), 'utf8');
const ini = html.indexOf('// <listas-puro>');
const fim = html.indexOf('// </listas-puro>');
if(ini < 0){ console.log('pulado - este arquivo ainda não tem o bloco <listas-puro>'); process.exit(0); }
assert.ok(fim > ini, 'bloco <listas-puro> sem fim');
const { listaNormalizar, listaBateNome, historicoTextoDaRodada, historicoBate } = new Function(html.slice(ini, fim) + 'return { listaNormalizar, listaBateNome, historicoTextoDaRodada, historicoBate };')();

let falhas = 0;
function t(nome, fn){ try{ fn(); console.log('ok    -', nome); }catch(e){ falhas++; console.log('FALHA -', nome, '\n       ', e.message); } }

const nomes = { a: 'Ana Júlia Juju', b: 'João Pedro ', c: 'Zé Removido ' };
const rodada = { data: '2026-12-29', times: [{ nome: 'Time Azul', playerIds: ['a', 'b'], faltaram: ['c'] }, { nome: 'Time 2', playerIds: ['x'] }] };
const alvo = historicoTextoDaRodada(rodada, '29/12/2026', id => nomes[id] || '');
const alvoJan = historicoTextoDaRodada({ data: '2027-01-09', times: [] }, '09/01/2027', () => '');

t('ranking: nome ou apelido, sem acento, em qualquer ordem', () => {
  assert.equal(listaBateNome(listaNormalizar('joao'), ['João Pedro', '']), true);
  assert.equal(listaBateNome(listaNormalizar('JUJU'), ['Ana Júlia', 'Juju']), true);
  assert.equal(listaBateNome(listaNormalizar('pedro joão'), ['João Pedro', '']), true);
  assert.equal(listaBateNome(listaNormalizar('maria'), ['João Pedro', 'JP']), false);
  assert.equal(listaBateNome(listaNormalizar('jo'), ['João Pedro', null]), true);
});
t('histórico: o texto da rodada tem a data, os times, quem jogou e quem faltou', () => {
  assert.equal(alvo.data, '29 12 2026');
  assert.ok(alvo.nomes.includes('time azul') && alvo.nomes.includes('ana julia juju') && alvo.nomes.includes('ze removido'));
});
t('histórico: por data — dia/mês, mês/ano, data inteira, só o ano, com traço ou ponto', () => {
  for(const q of ['29/12', '12/2026', '29/12/2026', '2026', '29-12', '29.12.2026']) assert.equal(historicoBate(q, alvo), true, q);
  for(const q of ['28/12', '12/2025', '2027', '29/11']) assert.equal(historicoBate(q, alvo), false, q);
});
t('histórico: dia e mês de um dígito ganham o zero; "1/2" não casa com "11/12" nem "12/20"', () => {
  assert.equal(historicoBate('9/1', alvoJan), true);
  assert.equal(historicoBate('09/01', alvoJan), true);
  assert.equal(historicoBate('9/1/2027', alvoJan), true);
  assert.equal(historicoBate('1/9', alvoJan), false);
  assert.equal(historicoBate('2/20', alvo), false);
  assert.equal(historicoBate('9/12', alvo), false);
});
t('histórico: por nome — jogador, apelido, time, quem faltou; sem acento', () => {
  for(const q of ['ana', 'juju', 'JOAO', 'azul', 'zé', 'removido']) assert.equal(historicoBate(q, alvo), true, q);
  assert.equal(historicoBate('maria', alvo), false);
});
t('histórico: data e nome juntos precisam bater os dois; busca vazia mostra tudo', () => {
  assert.equal(historicoBate('ana 12/2026', alvo), true);
  assert.equal(historicoBate('joão ana', alvo), true);
  assert.equal(historicoBate('ana 11/2026', alvo), false);
  assert.equal(historicoBate('maria 29/12', alvo), false);
  assert.equal(historicoBate('', alvo), true);
  assert.equal(historicoBate('   ', alvo), true);
  assert.equal(historicoBate('!!', alvo), true);
});

if(falhas){ console.log('\n' + falhas + ' falha(s)'); process.exit(1); }
console.log('\nTODOS OS TESTES PASSARAM');
