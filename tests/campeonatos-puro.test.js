// Testes das partes puras dos Campeonatos internos (v26.0). Extrai o bloco <campeonatos-puro> direto do HTML.
// Rodar: node tests/campeonatos-puro.test.js   (HTML_ARQUIVO=<caminho> testa outro arquivo)
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const arquivo = process.env.HTML_ARQUIVO || path.join(__dirname, '..', 'volei-dashboard.html');
const html = fs.readFileSync(arquivo, 'utf8').replace(/\r/g, '');
const ini = html.indexOf('// <campeonatos-puro>');
const fim = html.indexOf('// </campeonatos-puro>');
assert.ok(ini > -1 && fim > ini, 'bloco <campeonatos-puro> não encontrado');
const C = new Function(html.slice(ini, fim) + `
  return { CAMP_CORES, CAMP_MAX_TIMES, CAMP_MAX_POR_TIME, campSortear, campFases, campTime, campPlacar, campAoVivo, campProximo,
           campTitulos, campDoJogador, campTextoPodio, campSincMs };
`)();

let falhas = 0;
function t(nome, fn){
  try { fn(); console.log('ok    -', nome); }
  catch(e){ falhas++; console.log('FALHA -', nome, '\n       ', e.message); }
}
// gerador repetível, pra o sorteio poder ser conferido em muitas rodadas
function semente(s){ return ()=> { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; }; }

t('campSortear: 200 sorteios nunca repetem jogador, nunca passam do tamanho e espalham as mulheres', () => {
  for(let n = 0; n < 200; n++){
    const rand = semente(n + 1);
    const nTimes = 2 + Math.floor(rand() * 7), porTime = 1 + Math.floor(rand() * 6);
    const qtd = nTimes + Math.floor(rand() * (nTimes * porTime - nTimes + 1));
    const jogadores = Array.from({ length: qtd }, (_, i)=> ({ id: 'p' + i, estrelas: 1 + Math.floor(rand() * 5), sexo: rand() < 0.3 ? 'F' : 'M' }));
    const times = C.campSortear(jogadores, nTimes, porTime, rand);
    assert.equal(times.length, nTimes);
    const todos = times.flat();
    assert.equal(todos.length, qtd, 'todo mundo entra');
    assert.equal(new Set(todos).size, qtd, 'ninguém em dois times');
    times.forEach(tm => { assert.ok(tm.length >= 1, 'time vazio'); assert.ok(tm.length <= porTime, 'time grande demais'); });
    const tamanhos = times.map(tm => tm.length);
    assert.ok(Math.max(...tamanhos) - Math.min(...tamanhos) <= 1, 'tamanhos desiguais: ' + tamanhos);
    const mulheres = times.map(tm => tm.filter(id => jogadores.find(p => p.id === id).sexo === 'F').length);
    assert.ok(Math.max(...mulheres) - Math.min(...mulheres) <= 1, 'mulheres mal espalhadas: ' + mulheres);
  }
});
t('campSortear: equilibra as estrelas (diferença pequena entre os times)', () => {
  for(let n = 0; n < 200; n++){
    const rand = semente(1000 + n);
    const jogadores = Array.from({ length: 16 }, (_, i)=> ({ id: 'p' + i, estrelas: 1 + (i % 5), sexo: 'M' }));
    const somas = C.campSortear(jogadores, 4, 4, rand).map(tm => tm.reduce((s, id)=> s + jogadores.find(p => p.id === id).estrelas, 0));
    assert.ok(Math.max(...somas) - Math.min(...somas) <= 4, 'somas: ' + somas);
  }
});
t('campSortear: jogador sem estrelas cadastradas e gente sobrando (corta nas vagas)', () => {
  const jogadores = Array.from({ length: 10 }, (_, i)=> ({ id: 'p' + i }));
  const times = C.campSortear(jogadores, 2, 3, semente(7));
  assert.deepEqual(times.map(tm => tm.length), [3, 3]);
});

const camp = (extra) => Object.assign({ id: 'c1', nome: 'Copa', formato: 'mata', melhorDe: 1, status: 'andamento',
  times: [{ id: 't1', nome: 'Azul', cor: '#00f3ff', jogadores: [{ id: 'p1', nome: 'Ana' }, { id: 'p2', nome: 'Bia' }] },
          { id: 't2', nome: 'Ouro', cor: '#ffd700', jogadores: [{ id: 'p3', nome: 'Caio' }] },
          { id: 't3', nome: 'Roxo', cor: '#9d4edd', jogadores: [{ id: 'p4', nome: 'Davi' }] },
          { id: 't4', nome: 'Verde', cor: '#4dffa6', jogadores: [{ id: 'p5', nome: 'Edu' }] }],
  jogos: [
    { id: 'j3', fase: 'Final', rodada: 2, ordem: 1, a: 't1', b: null, parciais: [], status: 'aguardando', melhorDe: 1 },
    { id: 'j4', fase: '3º lugar', rodada: 2, ordem: 1, perdedores: true, a: 't2', b: null, parciais: [], status: 'aguardando', melhorDe: 1 },
    { id: 'j2', fase: 'Semifinal', rodada: 1, ordem: 2, a: 't3', b: 't4', parciais: [], status: 'aguardando', melhorDe: 1 },
    { id: 'j1', fase: 'Semifinal', rodada: 1, ordem: 1, a: 't1', b: 't2', parciais: [[25, 20]], status: 'encerrado', vencedor: 't1', melhorDe: 1 }
  ], estatisticas: [] }, extra || {});

t('campFases: agrupa por fase na ordem certa, com o 3º lugar depois da final', () => {
  const f = C.campFases(camp());
  assert.deepEqual(f.map(x => x.fase), ['Semifinal', 'Final', '3º lugar']);
  assert.deepEqual(f[0].jogos.map(j => j.id), ['j1', 'j2']);
});
t('campPlacar: pontos em set único, sets em melhor de 3, null sem parciais', () => {
  assert.deepEqual(C.campPlacar({ melhorDe: 1, parciais: [[25, 20]] }), { a: 25, b: 20 });
  assert.deepEqual(C.campPlacar({ melhorDe: 3, parciais: [[25, 20], [18, 25], [15, 12]] }), { a: 2, b: 1 });
  assert.equal(C.campPlacar({ melhorDe: 1, parciais: [] }), null);
  assert.equal(C.campPlacar(null), null);
});
t('campProximo: primeiro jogo com os dois times e sem resultado', () => {
  assert.equal(C.campProximo(camp()).id, 'j2');
  assert.equal(C.campProximo({ jogos: [] }), null);
});
t('campAoVivo e campSincMs: só acelera na tela de campeonatos com jogo ao vivo', () => {
  const parado = [camp()];
  const c = camp(); c.jogos[2].status = 'aovivo'; c.jogos[2].vivo = { a: 3, b: 2 };
  assert.equal(C.campAoVivo(parado), null);
  assert.equal(C.campAoVivo([camp(), c]).j.id, 'j2');
  assert.equal(C.campSincMs(20000, 'view-campeonatos', [c]), 6000);
  assert.equal(C.campSincMs(20000, 'view-ranking', [c]), 20000);
  assert.equal(C.campSincMs(20000, 'view-campeonatos', parado), 20000);
  assert.equal(C.campSincMs(60000, 'view-campeonatos', null), 60000);
});
t('campTitulos e campDoJogador', () => {
  const fim = camp({ status: 'encerrado', campeao: 't1', vice: 't3' });
  assert.equal(C.campTitulos([fim, camp()], 'p1').length, 1);
  assert.equal(C.campTitulos([fim], 'p3').length, 0);
  assert.equal(C.campTitulos([camp({ campeao: 't1' })], 'p1').length, 0, 'em andamento não conta título');
  assert.equal(C.campDoJogador([fim, camp()], 'p3').length, 2);
  assert.equal(C.campDoJogador([fim], 'zz').length, 0);
});
t('campTextoPodio: campeão, elenco, vice, 3º e craque só quando houve transmissão', () => {
  const fim = camp({ status: 'encerrado', campeao: 't1', vice: 't3', terceiroLugar: 't2', temLances: true, estatisticas: [{ nome: 'Ana', pontos: 9 }] });
  const txt = C.campTextoPodio(fim);
  assert.ok(txt.includes('🥇 Campeão: *Azul*') && txt.includes('Ana, Bia') && txt.includes('🥈 Vice: Roxo') && txt.includes('🥉 3º lugar: Ouro'));
  assert.ok(txt.includes('Craque do campeonato: Ana (9 pts)'));
  assert.ok(!C.campTextoPodio(camp({ status: 'encerrado', campeao: 't1' })).includes('Craque'));
});
t('limites iguais aos do servidor', async () => {
  assert.equal(C.CAMP_MAX_TIMES, 16); assert.equal(C.CAMP_MAX_POR_TIME, 12); assert.equal(C.CAMP_CORES.length, 16);
});

console.log(falhas ? '\n' + falhas + ' FALHA(S)' : '\nTODOS OS TESTES PASSARAM');
process.exit(falhas ? 1 : 0);
