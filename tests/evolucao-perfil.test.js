// Gráfico "Evolução nas rodadas" do perfil (v30.8): colocação por rodada, média por mês e tendência entre blocos que não se
// repetem. Substitui aproveitamento-tendencia.test.js (média móvel de títulos, comparada com a antepenúltima rodada).
// Rodar: node tests/evolucao-perfil.test.js   (HTML_ARQUIVO=<caminho> roda contra outra página, ex. o Saint Louiz)
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(process.env.HTML_ARQUIVO || path.join(__dirname, '..', 'volei-dashboard.html'), 'utf8').replace(/\r/g, '');
const puro = html.slice(html.indexOf('// <evolucao-puro>'), html.indexOf('// </evolucao-puro>'));
const ini = html.indexOf('function evolucaoMioloHtml(');
assert.ok(puro.length > 100 && ini > -1, 'código da evolução não encontrado');
const miolo = html.slice(ini, html.indexOf('\n}\n', ini) + 3);
const X = new Function('escapeHtml', 'formatDate', `${puro}${miolo}
  return { evolucaoRodadas, evolucaoMeses, evolucaoTendencia, evolucaoMedia, evolucaoMioloHtml, computeIndice: null };`)(s=> String(s), d=> d.split('-').reverse().join('/'));

// rodada com 4 times; o jogador "a" fica na posição pedida (1 = campeão)
const rodada = (data, pos, extra) => ({ data, vencedores: [0], times: [0, 1, 2, 3].map(i => ({ vitorias: 8 - 2 * i, playerIds: i === pos - 1 ? ['a'] : ['x' + i] })), ...extra });
const dia = (i) => new Date(Date.UTC(2026, 0, 6 + 7 * i)).toISOString().slice(0, 10);
const serie = (poss) => X.evolucaoRodadas(poss.map((p, i) => rodada(dia(i), p)), 'a');

// colocação vira 100/67/33/0, em ordem de data (e de horário no dia com dois jogos)
assert.deepEqual(serie([1, 2, 3, 4]).map(p => [p.pos, p.valor, p.campeao]), [[1, 100, true], [2, 67, false], [3, 33, false], [4, 0, false]]);
let o = X.evolucaoRodadas([rodada('2026-02-03', 4, { horario: '21:00' }), rodada('2026-02-03', 1, { horario: '19:00' }), rodada('2026-01-06', 2)], 'a');
assert.deepEqual(o.map(p => p.pos), [2, 1, 4]);
assert.deepEqual(X.evolucaoRodadas([rodada(dia(0), 1)], 'ninguem'), []);
// empatado em vitórias com o campeão, sem o título: vale 100, mas não é dourado
o = X.evolucaoRodadas([{ data: dia(0), vencedores: [0], times: [{ vitorias: 5, playerIds: ['x'] }, { vitorias: 5, playerIds: ['a'] }, { vitorias: 1, playerIds: [] }] }], 'a')[0];
assert.deepEqual([o.valor, o.campeao], [100, false]);

// tendência: 5 contra 5, sem repetir
let t = X.evolucaoTendencia(serie([4, 4, 4, 4, 4, 1, 1, 1, 1, 1]));
assert.deepEqual([t.n, t.media, t.mediaAntes, t.sinal, t.titulos, t.titulosAntes], [5, 100, 0, 'sobe', 5, 0]);
assert.equal(X.evolucaoTendencia(serie([1, 1, 1, 1, 1, 4, 4, 4, 4, 4])).sinal, 'desce');
assert.equal(X.evolucaoTendencia(serie([2, 3, 2, 3, 2, 3, 2, 3, 2, 3])).sinal, 'igual');
// o começo da carreira não pesa: só os dois últimos blocos contam
assert.equal(X.evolucaoTendencia(serie([1, 1, 1, 4, 4, 4, 4, 4, 1, 1, 1, 1, 1])).sinal, 'sobe');
// poucas rodadas: bloco menor a partir de 6; antes disso diz quantas faltam
assert.equal(X.evolucaoTendencia(serie([4, 4, 4, 1, 1, 1])).n, 3);
assert.equal(X.evolucaoTendencia(serie([4, 4, 4, 4, 1, 1, 1, 1, 1])).n, 4);
assert.equal(X.evolucaoTendencia(serie([1, 1, 1, 1, 1])).faltam, 1);
assert.equal(X.evolucaoTendencia(serie([1, 1])).faltam, 4);

// por mês: buraco é null (não zero), vira o ano e para em 12
o = X.evolucaoMeses(X.evolucaoRodadas([rodada('2025-11-04', 1), rodada('2025-11-11', 4), rodada('2026-01-06', 2)], 'a'), 12);
assert.deepEqual(o.map(m => [m.mes, m.valor, m.rodadas, m.titulos]), [['2025-11', 50, 2, 1], ['2025-12', null, 0, 0], ['2026-01', 67, 1, 0]]);
o = X.evolucaoMeses(X.evolucaoRodadas([rodada('2024-01-02', 1), rodada('2026-03-03', 1)], 'a'), 12);
assert.deepEqual([o.length, o[0].mes, o[11].mes], [12, '2025-04', '2026-03']);
assert.deepEqual(X.evolucaoMeses([], 12), []);

// a tela
const cols = (h) => (h.match(/class="ev-col"/g) || []).length;
let h = X.evolucaoMioloHtml(serie([4, 4, 4, 4, 4, 4, 4, 1, 2, 1, 1, 1]), 'rodadas');
assert.equal(cols(h), 10);
assert.equal((h.match(/class="ev-ouro"/g) || []).length, 4);
assert.match(h, /📈 Em alta/);
assert.match(h, /campeão entre 4 times, 8 vitórias/);
assert.doesNotMatch(h, /NaN|undefined|Infinity/);
h = X.evolucaoMioloHtml(serie([4, 4, 4, 4, 4, 4, 4, 1, 2, 1, 1, 1]), 'meses');
assert.equal(cols(h), 3);
assert.doesNotMatch(h, /ev-ouro"|NaN|undefined/);
assert.match(X.evolucaoMioloHtml(serie([1]), 'rodadas'), /a partir da 2ª rodada/);
assert.match(X.evolucaoMioloHtml(serie([1, 2]), 'rodadas'), /faltam 4/);
// nunca quebra, com qualquer histórico
for (let k = 0; k < 300; k++) {
  const s = serie(Array.from({ length: 2 + Math.floor(Math.random() * 60) }, () => 1 + Math.floor(Math.random() * 4)));
  for (const m of ['rodadas', 'meses']) {
    h = X.evolucaoMioloHtml(s, m);
    assert.doesNotMatch(h, /NaN|undefined|Infinity/);
    assert.ok(cols(h) >= 1 && cols(h) <= 12);
    assert.ok(!/(?:width|height)="-/.test(h), 'medida negativa');
  }
}
console.log('ok — evolução do perfil');
