// 🧭 Navegação v24.0: as contas puras da busca "O que você procura?", do guia do dia de jogo e do endereço por tela.
// Rodar: node tests/navegacao-busca.test.js   (HTML_ARQUIVO=<outro .html> testa outro arquivo)
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const arquivo = process.env.HTML_ARQUIVO ? path.resolve(process.env.HTML_ARQUIVO) : path.join(__dirname, '..', 'volei-dashboard.html');
const html = fs.readFileSync(arquivo, 'utf8').replace(/\r/g, '');
const i = html.indexOf('// <busca-puro>'), f = html.indexOf('// </busca-puro>');
if(i < 0){ console.log('pulado - este arquivo ainda não tem o bloco <busca-puro>'); process.exit(0); }
const B = new Function(html.slice(i, f) + 'return { buscaNormalizar, buscaNota, buscaResultados, buscaServe, passosDoJogo, telaDoEndereco };')();

let falhas = 0;
function t(nome, fn){ try { fn(); console.log('ok    -', nome); } catch(e){ falhas++; console.log('FALHA -', nome, '\n       ', e.message); } }

const itens = [
  { id: 'pix', rotulo: 'Quanto pago e qual é o PIX', chaves: ['pagar', 'valor', 'dinheiro'] },
  { id: 'ranking', rotulo: 'Ranking', chaves: ['classificacao', 'posicao'] },
  { id: 'posicao', rotulo: 'Minha posição no ranking', chaves: ['colocacao'] },
  { id: 'jose', rotulo: 'JOSÉ', chaves: ['José Antônio da Silva', 'Zé'] },
  { id: 'sorteio', rotulo: 'Sorteio', chaves: ['times', 'sortear'] }
];

t('normalizar: acento, maiúscula e pontuação não atrapalham', () => {
  assert.equal(B.buscaNormalizar('  Aproveitamento?  '), 'aproveitamento');
  assert.equal(B.buscaNormalizar('JOSÉ   Antônio'), 'jose antonio');
  assert.equal(B.buscaNormalizar('check-in'), 'check in');
  assert.equal(B.buscaNormalizar(null), '');
});

t('nota: campo vazio não acha nada; rótulo igual vale mais que começo, que vale mais que palavra-chave', () => {
  assert.equal(B.buscaNota('', itens[1]), 0);
  assert.equal(B.buscaNota('   ', itens[1]), 0);
  const igual = B.buscaNota('ranking', itens[1]), comeco = B.buscaNota('rank', itens[1]), chave = B.buscaNota('posicao', itens[1]);
  assert.ok(igual > comeco && comeco > chave && chave > 0);
  assert.equal(B.buscaNota('xyzq', itens[1]), 0);
});

t('resultados: acha por palavra-chave e sem acento, o melhor primeiro', () => {
  assert.deepEqual(B.buscaResultados('pagar', itens).map(x=> x.id), ['pix']);
  assert.deepEqual(B.buscaResultados('jose', itens).map(x=> x.id), ['jose']);
  assert.deepEqual(B.buscaResultados('antonio', itens).map(x=> x.id), ['jose']);       // nome completo fica nas chaves
  assert.deepEqual(B.buscaResultados('ranking', itens).map(x=> x.id), ['ranking', 'posicao']);
  assert.deepEqual(B.buscaResultados('times', itens).map(x=> x.id), ['sorteio']);
  assert.deepEqual(B.buscaResultados('nada disso', itens), []);
});

t('resultados: respeita o limite e, no empate, a ordem do cadastro', () => {
  const muitos = Array.from({ length: 20 }, (_, n)=> ({ id: 'j' + n, rotulo: 'Ana ' + n, chaves: [] }));
  assert.equal(B.buscaResultados('ana', muitos, 5).length, 5);
  assert.equal(B.buscaResultados('ana', muitos).length, 8);
  assert.deepEqual(B.buscaResultados('ana', muitos, 3).map(x=> x.id), ['j0', 'j1', 'j2']);
});

t('quem vê o quê: organizador, conta vinculada e tela escondida', () => {
  const visitante = { logado: false, vinculado: false, organiza: false, admin: false, telas: ['dashboard', 'checkin', 'ranking'] };
  const organizador = { logado: true, vinculado: true, organiza: true, admin: false, telas: ['dashboard', 'checkin', 'ranking', 'rodada'] };
  assert.equal(B.buscaServe({ para: 'organiza' }, visitante), false);
  assert.equal(B.buscaServe({ para: 'organiza' }, organizador), true);
  assert.equal(B.buscaServe({ para: 'admin' }, organizador), false);
  assert.equal(B.buscaServe({ para: 'vinculado' }, visitante), false);
  assert.equal(B.buscaServe({ para: 'logado' }, organizador), true);
  assert.equal(B.buscaServe({}, visitante), true);
  assert.equal(B.buscaServe({ tela: 'financeiro' }, organizador), false);  // tela sem botão no menu não é oferecida
  assert.equal(B.buscaServe({ tela: 'ranking' }, visitante), true);
  assert.equal(B.buscaServe({}, undefined), true);
});

t('guia do dia de jogo: só nas telas do roteiro, na ordem, marcando a atual', () => {
  const todas = ['dashboard', 'checkin', 'sorteio', 'aovivo', 'rodada', 'ranking'];
  assert.deepEqual(B.passosDoJogo('ranking', todas), []);
  assert.deepEqual(B.passosDoJogo('dashboard', todas), []);
  const p = B.passosDoJogo('sorteio', todas);
  assert.deepEqual(p.map(x=> x.tela), ['checkin', 'sorteio', 'aovivo', 'rodada']);
  assert.deepEqual(p.map(x=> x.n), [1, 2, 3, 4]);
  assert.deepEqual(p.map(x=> x.atual), [false, true, false, false]);
  // quem não tem a tela "Nova rodada" no menu não vê esse passo, e a numeração acompanha
  assert.deepEqual(B.passosDoJogo('aovivo', ['checkin', 'sorteio', 'aovivo']).map(x=> x.n + x.tela), ['1checkin', '2sorteio', '3aovivo']);
});

t('endereço: só abre tela que existe no menu da pessoa', () => {
  const telas = ['dashboard', 'ranking'];
  assert.equal(B.telaDoEndereco('#ranking', telas), 'ranking');
  assert.equal(B.telaDoEndereco('ranking', telas), 'ranking');
  assert.equal(B.telaDoEndereco('#financeiro', telas), '');
  assert.equal(B.telaDoEndereco('', telas), '');
  assert.equal(B.telaDoEndereco('#<script>', telas), '');
  assert.equal(B.telaDoEndereco(null, null), '');
});

console.log(falhas ? `\n${falhas} teste(s) falharam` : '\ntodos passaram');
process.exit(falhas ? 1 : 0);
