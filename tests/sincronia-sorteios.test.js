// 🔄 Sincronia entre aparelhos e 🎲 últimos sorteios (v23.4): as contas puras do app.
// Rodar: node tests/sincronia-sorteios.test.js   (HTML_ARQUIVO=<outro .html> testa outro arquivo)
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const arquivo = process.env.HTML_ARQUIVO ? path.resolve(process.env.HTML_ARQUIVO) : path.join(__dirname, '..', 'volei-dashboard.html');
const html = fs.readFileSync(arquivo, 'utf8').replace(/\r/g, '');
const i = html.indexOf('// <sincronia-puro>'), f = html.indexOf('// </sincronia-puro>');
if(i < 0){ console.log('pulado - este arquivo ainda não tem o bloco <sincronia-puro>'); process.exit(0); }
const S = new Function(html.slice(i, f) + 'return { sincAssinatura, sincIntervaloMs, sincPode, sorteioParaGuardar, sorteioDosGuardados, sorteioResumo };')();

let falhas = 0;
function t(nome, fn){ try { fn(); console.log('ok    -', nome); } catch(e){ falhas++; console.log('FALHA -', nome, '\n       ', e.message); } }

t('assinatura: só o contador de acessos mudou = mesma leitura; qualquer outro dado mudou = leitura diferente', () => {
  const a = '{"players":[{"id":"a"}],"settings":{"checkinVagas":16,"contadorAcessos":120}}';
  const b = '{"players":[{"id":"a"}],"settings":{"checkinVagas":16,"contadorAcessos":121}}';
  const c = '{"players":[{"id":"a"}],"settings":{"checkinVagas":18,"contadorAcessos":121}}';
  assert.equal(S.sincAssinatura(a), S.sincAssinatura(b));
  assert.notEqual(S.sincAssinatura(b), S.sincAssinatura(c));
  assert.equal(S.sincAssinatura(''), '');
  assert.equal(S.sincAssinatura(null), '');
});

t('intervalo: quem organiza relê mais vezes do que quem só olha', () => {
  assert.equal(S.sincIntervaloMs(true), 20000);
  assert.equal(S.sincIntervaloMs(false), 60000);
});

t('pode reler: só com o app pronto e visível, sem nada sendo salvo, fora do Ao Vivo e sem ninguém digitando', () => {
  const ok = { pronto: true, visivel: true, buscando: false, postsAbertos: 0, carregando: false, tela: 'view-checkin', digitouHaMs: 60000 };
  assert.equal(S.sincPode(ok), true);
  assert.equal(S.sincPode(Object.assign({}, ok, { pronto: false })), false);
  assert.equal(S.sincPode(Object.assign({}, ok, { visivel: false })), false);       // app em segundo plano não gasta internet
  assert.equal(S.sincPode(Object.assign({}, ok, { buscando: true })), false);       // uma leitura por vez
  assert.equal(S.sincPode(Object.assign({}, ok, { postsAbertos: 1 })), false);      // gravação em andamento
  assert.equal(S.sincPode(Object.assign({}, ok, { carregando: true })), false);     // faixa "Salvando..."
  assert.equal(S.sincPode(Object.assign({}, ok, { tela: 'view-aovivo' })), false);  // o Ao Vivo tem a atualização dele
  assert.equal(S.sincPode(Object.assign({}, ok, { digitouHaMs: 3000 })), false);    // digitando agora
  assert.equal(S.sincPode(Object.assign({}, ok, { digitouHaMs: 8000 })), true);
  assert.equal(S.sincPode(null), false);
});

t('sorteio pra guardar: jogador do grupo só com o id; convidado leva nome, sexo e nota', () => {
  const times = [
    [{ id: 'a', nome: 'Ana', estrelas: 4, foto: 'x' }, { id: 'g1', nome: 'Zé', sexo: 'M', estrelas: 3, isGuest: true }],
    [{ id: 'b', nome: 'Bia' }, null, { nome: 'sem id' }, { id: 'g2', nome: 'Lu (Convidado(a))', isGuestMarker: true }]
  ];
  assert.deepEqual(S.sorteioParaGuardar(times), [
    [{ id: 'a' }, { id: 'g1', convidado: true, nome: 'Zé', sexo: 'M', estrelas: 3 }],
    [{ id: 'b' }, { id: 'g2', convidado: true, nome: 'Lu (Convidado(a))', sexo: '', estrelas: 0 }]
  ]);
  assert.deepEqual(S.sorteioParaGuardar(null), []);
});

t('sorteio guardado volta pros times: quem saiu do grupo fica de fora (e é contado); convidado é recriado', () => {
  const grupo = { a: { id: 'a', nome: 'Ana' }, b: { id: 'b', nome: 'Bia' } };
  const s = { id: 's1', times: [[{ id: 'a' }, { id: 'saiu' }], [{ id: 'b' }, { id: 'g1', convidado: true, nome: 'Zé', sexo: 'M', estrelas: 3 }, null]] };
  const r = S.sorteioDosGuardados(s, (id) => grupo[id]);
  assert.deepEqual(r.times.map((t) => t.map((p) => p.id)), [['a'], ['b', 'g1']]);
  assert.equal(r.faltando, 1);
  assert.deepEqual(r.convidados, [{ id: 'g1', nome: 'Zé', apelido: '', foto: '', estrelas: 3, sexo: 'M', isGuest: true }]);
  assert.equal(r.times[0][0], grupo.a); // é o próprio jogador do grupo, não uma cópia
  assert.deepEqual(S.sorteioDosGuardados(null, () => null), { times: [], convidados: [], faltando: 0 });
});

t('ida e volta: o que foi guardado remonta os mesmos times', () => {
  const grupo = {};
  for(let n = 0; n < 12; n++) grupo['p' + n] = { id: 'p' + n, nome: 'J' + n };
  const times = [0, 1, 2].map((ti) => [0, 1, 2, 3].map((k) => grupo['p' + (ti * 4 + k)]));
  times[2].push({ id: 'g9', nome: 'Convidada', sexo: 'F', estrelas: 2.5, isGuest: true });
  const volta = S.sorteioDosGuardados({ times: JSON.parse(JSON.stringify(S.sorteioParaGuardar(times))) }, (id) => grupo[id]);
  assert.deepEqual(volta.times.map((t) => t.map((p) => p.id)), times.map((t) => t.map((p) => p.id)));
  assert.equal(volta.faltando, 0);
  assert.equal(volta.times[2][4].estrelas, 2.5);
});

t('resumo: data e hora de Brasília, quantos times e quantos jogadores', () => {
  assert.deepEqual(S.sorteioResumo({ em: '2026-12-30T00:14:00.000Z', times: [[{ id: 'a' }, { id: 'b' }], [{ id: 'c' }]] }), { quando: '29/12 21:14', times: 2, jogadores: 3 });
  assert.deepEqual(S.sorteioResumo({ em: '', times: [] }), { quando: '', times: 0, jogadores: 0 });
  assert.deepEqual(S.sorteioResumo(null), { quando: '', times: 0, jogadores: 0 });
});

if(falhas){ console.log('\n' + falhas + ' TESTE(S) FALHARAM'); process.exit(1); }
console.log('\nTODOS OS TESTES PASSARAM');
