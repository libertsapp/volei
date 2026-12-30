// 📱 Início em formato de rede social (v28.0): as contas puras dos stories (andar entre telas, assinatura do que foi visto,
// presença do ano e o "há quanto tempo" dos comentários). Rodar: node tests/stories-front.test.js   (HTML_ARQUIVO=<outro .html> testa outro arquivo)
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(process.env.HTML_ARQUIVO || path.join(__dirname, '..', 'volei-dashboard.html'), 'utf8');
const ini = html.indexOf('// <stories-puro>');
const fim = html.indexOf('// </stories-puro>');
if(ini < 0){ console.log('pulado - este arquivo ainda não tem o bloco <stories-puro>'); process.exit(0); }
assert.ok(fim > ini, 'bloco <stories-puro> sem fim');
const { storiesAndar, storiesAssinatura, presencaDoAno, feedHaPouco } = new Function(html.slice(ini, fim) + 'return { storiesAndar, storiesAssinatura, presencaDoAno, feedHaPouco };')();

let falhas = 0;
function t(nome, fn){ try{ fn(); console.log('ok    -', nome); }catch(e){ falhas++; console.log('FALHA -', nome, '\n       ', e.message); } }

t('andar: avança dentro do story, pula pro próximo no fim e fecha depois do último', () => {
  const tam = [2, 3, 1];
  assert.deepEqual(storiesAndar({ s: 0, i: 0 }, tam, 1), { s: 0, i: 1 });
  assert.deepEqual(storiesAndar({ s: 0, i: 1 }, tam, 1), { s: 1, i: 0 });
  assert.deepEqual(storiesAndar({ s: 1, i: 2 }, tam, 1), { s: 2, i: 0 });
  assert.equal(storiesAndar({ s: 2, i: 0 }, tam, 1), null);
});
t('andar: volta dentro do story; no primeiro slide vai pro começo do anterior; no primeiro de todos, fica', () => {
  const tam = [2, 3, 1];
  assert.deepEqual(storiesAndar({ s: 1, i: 2 }, tam, -1), { s: 1, i: 1 });
  assert.deepEqual(storiesAndar({ s: 1, i: 0 }, tam, -1), { s: 0, i: 0 });
  assert.deepEqual(storiesAndar({ s: 0, i: 0 }, tam, -1), { s: 0, i: 0 });
});
t('andar: story vazio no meio é pulado nos dois sentidos; passeio completo visita todos os slides uma vez', () => {
  const tam = [1, 0, 2, 0];
  assert.deepEqual(storiesAndar({ s: 0, i: 0 }, tam, 1), { s: 2, i: 0 });
  assert.deepEqual(storiesAndar({ s: 2, i: 0 }, tam, -1), { s: 0, i: 0 });
  assert.equal(storiesAndar({ s: 2, i: 1 }, tam, 1), null);
  for(let rodada = 0; rodada < 200; rodada++){
    const tams = Array.from({ length: 1 + Math.floor(Math.random() * 7) }, () => Math.floor(Math.random() * 5));
    const primeiro = tams.findIndex(n => n > 0);
    if(primeiro < 0) continue;
    let pos = { s: primeiro, i: 0 }, vistos = 0, guarda = 0;
    while(pos){ vistos++; assert.ok(pos.i < tams[pos.s]); pos = storiesAndar(pos, tams, 1); assert.ok(++guarda < 100, 'laço sem fim'); }
    assert.equal(vistos, tams.slice(primeiro).reduce((a, b) => a + b, 0));
  }
});
t('assinatura: igual para o mesmo conteúdo, muda com slide novo, com troca e com ordem', () => {
  assert.equal(storiesAssinatura(['a', 'b']), storiesAssinatura(['a', 'b']));
  assert.notEqual(storiesAssinatura(['a', 'b']), storiesAssinatura(['a', 'b', 'c']));
  assert.notEqual(storiesAssinatura(['a', 'b']), storiesAssinatura(['a', 'c']));
  assert.notEqual(storiesAssinatura(['a', 'b']), storiesAssinatura(['b', 'a']));
  assert.match(storiesAssinatura([]), /^0-/);
  assert.ok(storiesAssinatura(['x'.repeat(5000)]).length < 20, 'a assinatura é curta mesmo com conteúdo grande');
});
t('presença do ano: conta DIAS (dois jogos no dia = 1), ignora rascunho, convidado e outros anos; empate por id', () => {
  const r = (data, ids, extra) => Object.assign({ data, times: [{ playerIds: ids }] }, extra);
  const rounds = [
    r('2026-03-03', ['ana', 'bia', 'convidado:x']), r('2026-03-03', ['ana', 'caio']), // dois jogos no mesmo dia
    r('2026-03-10', ['ana', 'bia']), r('2026-03-17', ['bia', '']), r('2026-03-24', ['caio'], { rascunho: true }),
    r('2025-12-30', ['duda']), null
  ];
  assert.deepEqual(presencaDoAno(rounds, '2026', 5), [{ id: 'bia', dias: 3 }, { id: 'ana', dias: 2 }, { id: 'caio', dias: 1 }]);
  assert.deepEqual(presencaDoAno(rounds, '2026', 1), [{ id: 'bia', dias: 3 }]);
  assert.deepEqual(presencaDoAno(rounds, '2025', 5), [{ id: 'duda', dias: 1 }]);
  assert.deepEqual(presencaDoAno([], '2026'), []);
});
t('há pouco: agora, minutos, horas e vazio de um dia em diante (quem chama mostra a data)', () => {
  const agora = Date.parse('2026-12-30T20:00:00Z');
  assert.equal(feedHaPouco('2026-12-30T19:59:40Z', agora), 'agora');
  assert.equal(feedHaPouco('2026-12-30T20:05:00Z', agora), 'agora'); // relógio do aparelho atrasado
  assert.equal(feedHaPouco('2026-12-30T19:55:00Z', agora), 'há 5 min');
  assert.equal(feedHaPouco('2026-12-30T17:10:00Z', agora), 'há 2 h');
  assert.equal(feedHaPouco('2026-12-29T19:00:00Z', agora), '');
  assert.equal(feedHaPouco('lixo', agora), 'agora');
});

console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTODOS OS TESTES PASSARAM');
process.exit(falhas ? 1 : 0);
