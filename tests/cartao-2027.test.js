// Prévia 2027 do cartão do jogador: sobe-e-desce no ranking e últimos jogos (contas puras) + o que o cartão desenha.
// Rodar: node tests/cartao-2027.test.js   (HTML_ARQUIVO=<outro .html> testa outro arquivo)
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const arquivo = process.env.HTML_ARQUIVO ? path.resolve(process.env.HTML_ARQUIVO) : path.join(__dirname, '..', 'volei-dashboard.html');
const html = fs.readFileSync(arquivo, 'utf8').replace(/\r/g, '');
const bloco = (nome) => { const i = html.indexOf('// <' + nome + '>'), f = html.indexOf('// </' + nome + '>'); return i > -1 && f > i ? html.slice(i, f) : null; };
if(!bloco('cartao-2027-puro')){ console.log('pulado - este arquivo ainda não tem o bloco <cartao-2027-puro>'); process.exit(0); }
const { movimentoNoRanking, ultimosJogosDeTodos } = new Function(bloco('cartao-2027-puro') + 'return { movimentoNoRanking, ultimosJogosDeTodos };')();

let falhas = 0;
function t(nome, fn){ try { fn(); console.log('ok    -', nome); } catch(e){ falhas++; console.log('FALHA -', nome, '\n       ', e.message); } }
const rod = (data, times, venc) => ({ data, times: times.map((ids, i) => ({ playerIds: ids, vitorias: i === venc ? 5 : 1 })), vencedores: venc == null ? [] : [venc] });

t('sem rodada no ano: ninguém se mexe', () => {
  assert.deepEqual(movimentoNoRanking([], '2027'), {});
  assert.deepEqual(movimentoNoRanking([rod('2026-12-01', [['a'], ['b']], 0)], '2027'), {});
});
t('quem ganhou o último dia sobe, quem foi passado desce, quem ficou igual não aparece', () => {
  const rounds = [rod('2027-01-05', [['a'], ['b'], ['c']], 0), rod('2027-01-12', [['a'], ['b'], ['c']], 0),
                  rod('2027-01-19', [['a'], ['b'], ['c']], 2), rod('2027-01-19', [['a'], ['b'], ['c']], 2), rod('2027-01-19', [['a'], ['b'], ['c']], 2)];
  // antes do dia 19: a (2 títulos), depois b e c empatados sem título; depois: c (3), a (2), b
  const m = movimentoNoRanking(rounds, '2027');
  assert.equal(m.c > 0, true); assert.equal(m.a, -1);
});
t('estreante no último dia não ganha seta (não tinha posição antes); convidado não entra', () => {
  const m = movimentoNoRanking([rod('2027-01-05', [['a'], ['b']], 0), rod('2027-01-12', [['novo', 'convidado:Zé#1'], ['b']], 0)], '2027');
  assert.equal('novo' in m, false); assert.equal('convidado:Zé#1' in m, false);
});
t('últimos jogos: do mais antigo pro mais novo, só os n últimos dias; título vence "jogou" em rodada dupla', () => {
  const rounds = [rod('2027-01-01', [['a'], ['b']], 0), rod('2027-01-08', [['a'], ['b']], 1), rod('2027-01-15', [['a'], []], null),
                  rod('2027-01-22', [['a'], ['b']], 1), rod('2027-01-22', [['a'], ['b']], 0)];
  const u = ultimosJogosDeTodos(rounds, 3);
  assert.deepEqual(u.a, ['jogou', 'jogou', 'titulo']);
  assert.deepEqual(u.b, ['titulo', 'fora', 'titulo']);
  assert.deepEqual(u.__vazio, ['fora', 'fora', 'fora']);
});
t('menos dias de jogo que o pedido: devolve só os que existem', () => {
  assert.deepEqual(ultimosJogosDeTodos([rod('2027-01-01', [['a']], 0)], 5).a, ['titulo']);
  assert.deepEqual(ultimosJogosDeTodos([], 5).__vazio, []);
});

// o cartão: sem extra2027 fica idêntico ao de hoje; com ele, mostra foguinho (3+), seta e resumo
const puro = bloco('jogador-card-puro');
if(puro){
  const { jogadorCardHtml } = new Function('escapeHtml', 'JC_BALOES_SVG', puro + 'return { jogadorCardHtml };')(s => String(s), '');
  const base = { id: 'a', nome: 'Ana', metricas: { partidas: 20, titulos: 4, pct: 61, sequencia: 7 } };
  t('cartão sem a prévia: nada novo aparece', () => {
    const h = jogadorCardHtml(base, { variante: 'lista' });
    assert.equal(/jc-fogo|jc-mov|jc-resumo/.test(h), false);
  });
  t('cartão com a prévia: foguinho, seta de subida, resumo e bolinhas', () => {
    const h = jogadorCardHtml(Object.assign({ extra2027: { movimento: 2, ultimos: ['fora', 'jogou', 'titulo'] } }, base), { variante: 'lista' });
    assert.ok(h.includes('🔥 7')); assert.ok(h.includes('jc-mov-sobe')); assert.ok(h.includes('▲2'));
    assert.equal((h.match(/jc-bolinha /g) || []).length, 3); assert.ok(h.includes('<b>61%</b>'));
  });
  t('sequência menor que 3 não tem foguinho; movimento 0 não tem seta; desceu = ▼', () => {
    const h = jogadorCardHtml({ id: 'a', nome: 'Ana', metricas: { partidas: 3, titulos: 0, pct: 20, sequencia: 2 }, extra2027: { movimento: 0, ultimos: [] } }, { variante: 'lista' });
    assert.equal(/jc-fogo|jc-mov/.test(h), false);
    const d = jogadorCardHtml(Object.assign({ extra2027: { movimento: -3, ultimos: [] } }, base), { variante: 'lista' });
    assert.ok(d.includes('▼3') && d.includes('jc-mov-desce'));
  });
  t('cartão reduzido e o do perfil não mudam', () => {
    const x = Object.assign({ extra2027: { movimento: 2, ultimos: ['titulo'] } }, base);
    assert.equal(/jc-fogo|jc-mov|jc-resumo/.test(jogadorCardHtml(x, { variante: 'reduzido' })), false);
    assert.equal(/jc-fogo|jc-mov|jc-resumo/.test(jogadorCardHtml(x, { variante: 'perfil' })), false);
  });
}
console.log(falhas ? '\n' + falhas + ' FALHA(S)' : '\nTODOS OS TESTES PASSARAM');
process.exit(falhas ? 1 : 0);
