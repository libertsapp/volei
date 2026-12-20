// 🏐 Prévia 2027, parte social (v22.7): rivalidades, dupla do momento, recordes, "tá por um", temporada com níveis,
// verso do cartão, entrosamento do time sorteado e os dados do resumo da semana em imagem.
// Rodar: node tests/social-2027.test.js   (HTML_ARQUIVO=<outro .html> testa outro arquivo)
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const arquivo = process.env.HTML_ARQUIVO ? path.resolve(process.env.HTML_ARQUIVO) : path.join(__dirname, '..', 'volei-dashboard.html');
const html = fs.readFileSync(arquivo, 'utf8').replace(/\r/g, '');
const bloco = (nome) => { const i = html.indexOf('// <' + nome + '>'), f = html.indexOf('// </' + nome + '>'); return i < 0 ? null : html.slice(i, f); };
if(!bloco('social-2027-puro')){ console.log('pulado - este arquivo ainda não tem o bloco <social-2027-puro>'); process.exit(0); }
const S = new Function(bloco('cartao-2027-puro') + bloco('social-2027-puro') + `return { placaresDeRivais, rivalidades, viradasDeRivais, duplaDoMomento,
  recordesDoGrupo, recordesQuebrados, postsSociais2027, juntarPostsDoMural, faltaUm, temporadaDe, pontosDaTemporada, nivelDaTemporada,
  melhorMesDe, primeiroJogoDe, entrosamentoDoTime, dadosDoResumoDaSemana };`)();

let falhas = 0;
function t(nome, fn){ try { fn(); console.log('ok    -', nome); } catch(e){ falhas++; console.log('FALHA -', nome, '\n       ', e.message); } }
// rodada(data, [[ids do time 1], [ids do time 2]...], [índices campeões])
const rodada = (data, times, vencedores, id) => ({ id: id || data, data, times: times.map((ids) => ({ nome: 'T', playerIds: ids, vitorias: 1 })), vencedores: vencedores || [] });
const dia = (n, mes) => '2027-' + String(mes || 1).padStart(2, '0') + '-' + String(n).padStart(2, '0');

t('sem dados: nada quebra', () => {
  assert.deepEqual(S.rivalidades([], 5), []);
  assert.deepEqual(S.viradasDeRivais([], 5), []);
  assert.equal(S.duplaDoMomento([], '2027-01'), null);
  assert.equal(S.recordesDoGrupo([]).presenca.valor, 0);
  assert.deepEqual(S.recordesQuebrados([]), []);
  assert.deepEqual(S.postsSociais2027([], 3), []);
  assert.deepEqual(S.faltaUm([], '2027', [10], [5]), {});
  assert.deepEqual(S.pontosDaTemporada([], '2027-01-05'), {});
  assert.equal(S.dadosDoResumoDaSemana([], []), null);
  assert.deepEqual(S.entrosamentoDoTime(['a', 'b'], []), { juntos: 0, titulos: 0, minimo: 2, dupla: null });
});
t('rivalidade: só conta em times diferentes, campeão × não campeão; convidado fica de fora', () => {
  const rounds = [
    rodada(dia(1), [['a', 'x'], ['b', 'convidado:Zé#1']], [0]),   // a 1 × 0 b
    rodada(dia(2), [['a'], ['b']], [1]),                          // 1 × 1
    rodada(dia(3), [['a', 'b'], ['x']], [0]),                     // juntos: não conta
    rodada(dia(4), [['a'], ['b'], ['x']], [2]),                   // nenhum dos dois campeão: confronto sem ponto
    rodada(dia(5), [['a'], ['b']], [0, 1]),                       // empate no topo: sem ponto
  ];
  const p = S.placaresDeRivais(rounds)['a|b'];
  assert.deepEqual({ contra: p.contra, va: p.va, vb: p.vb }, { contra: 4, va: 1, vb: 1 });
  assert.equal(Object.keys(S.placaresDeRivais(rounds)).some(k => k.includes('convidado')), false);
});
t('rivalidades: mínimo de confrontos, e a mais disputada vem primeiro', () => {
  const rounds = [];
  for(let i = 1; i <= 6; i++) rounds.push(rodada(dia(i), [['a', 'c'], ['b', 'd']], [i % 2]));       // a×b 3×3; c×d 3×3; a×d, c×b idem
  for(let i = 7; i <= 9; i++) rounds.push(rodada(dia(i), [['e'], ['f']], [0]));                     // e×f só 3 confrontos: fora
  const r = S.rivalidades(rounds, 5, 10);
  assert.equal(r.length, 4);
  assert.equal(r.some(x => x.a === 'e'), false);
  assert.deepEqual([r[0].va, r[0].vb], [3, 3]);
});
t('virada: quem estava atrás passa à frente no último dia; empate também vira notícia', () => {
  const base = [];
  for(let i = 1; i <= 3; i++) base.push(rodada(dia(i), [['a'], ['b']], [0]));      // a 3 × 0 b
  for(let i = 4; i <= 6; i++) base.push(rodada(dia(i), [['a'], ['b']], [1]));      // 3 × 3
  const emp = S.viradasDeRivais(base, 5);
  assert.deepEqual(emp.map(v => [v.a, v.b, v.va, v.vb, v.tipo]), [['a', 'b', 3, 3, 'empatou']]);
  const vir = S.viradasDeRivais(base.concat(rodada(dia(7), [['a'], ['b']], [1])), 5);
  assert.deepEqual(vir.map(v => [v.va, v.vb, v.tipo]), [[3, 4, 'virou']]);
  // sem mudança de liderança no último dia: nada
  assert.deepEqual(S.viradasDeRivais(base.concat(rodada(dia(7), [['a'], ['b']], [1]), rodada(dia(8), [['a'], ['b']], [1])), 5), []);
});
t('dupla do momento: precisa de 2 títulos juntos no mês, e só olha aquele mês', () => {
  const rounds = [
    rodada(dia(5), [['a', 'b', 'c'], ['d', 'e']], [0]),
    rodada(dia(12), [['a', 'b'], ['c', 'd']], [0]),
    rodada(dia(19), [['a', 'c'], ['b', 'd']], [1]),
    rodada(dia(2, 2), [['d', 'e'], ['a', 'b']], [0]), rodada(dia(9, 2), [['d', 'e'], ['a', 'b']], [0]), rodada(dia(16, 2), [['d', 'e'], ['a']], [0]),
  ];
  assert.deepEqual(S.duplaDoMomento(rounds, '2027-01'), { a: 'a', b: 'b', jogos: 2, titulos: 2 });
  assert.deepEqual(S.duplaDoMomento(rounds, '2027-02'), { a: 'd', b: 'e', jogos: 3, titulos: 3 });
  assert.equal(S.duplaDoMomento(rounds, '2027-03'), null);
});
t('recordes: presença e títulos seguidos contam DIAS (rodada dupla = 1) e a falta zera', () => {
  const rounds = [
    rodada(dia(1), [['a', 'b'], ['c']], [0], 'r1'), rodada(dia(1), [['a', 'b'], ['c']], [0], 'r1b'),
    rodada(dia(2), [['a'], ['c', 'convidado:Zé#1', 'convidado:Lu#2']], [0]),
    rodada(dia(3), [['a', 'b'], ['c']], [1]),
    rodada(dia(4), [['b'], ['c']], [1]),
  ];
  const r = S.recordesDoGrupo(rounds);
  assert.deepEqual([r.presenca.valor, r.presenca.ids], [4, ['c']]);
  assert.deepEqual([r.titulosSeguidos.valor, r.titulosSeguidos.ids.sort()], [2, ['a', 'c']]);
  assert.deepEqual([r.titulosNoMes.valor, r.titulosNoMes.mes], [2, '2027-01']);
  assert.deepEqual([r.maisGente.valor, r.maisGente.data], [4, dia(2)]); // convidado conta na quadra cheia
});
t('recorde quebrado: só depois de 6 dias de história e só quando o valor SOBE', () => {
  const rounds = [];
  for(let i = 1; i <= 5; i++) rounds.push(rodada(dia(i), [['a', 'b'], ['c']], [i === 1 ? 0 : 1]));
  assert.deepEqual(S.recordesQuebrados(rounds), []); // 5 dias: ainda é cedo
  rounds.push(rodada(dia(6), [['a', 'b'], ['c']], [1]));
  const q = S.recordesQuebrados(rounds).map(x => [x.chave, x.valor, x.ids.sort().join()]);
  assert.deepEqual(q, [['presenca', 6, 'a,b,c'], ['titulosSeguidos', 5, 'c'], ['titulosNoMes', 5, 'c']]);
  // dia seguinte sem ninguém bater nada novo em gente; "a" falta: presença do "b" e "c" sobe de novo
  rounds.push(rodada(dia(7), [['b'], ['c']], [0]));
  assert.deepEqual(S.recordesQuebrados(rounds).map(x => [x.chave, x.ids.sort().join()]), [['presenca', 'b,c']]);
});
t('posts sociais: ids únicos, tipos conhecidos, e entram na ordem do mural', () => {
  const rounds = [];
  for(let i = 1; i <= 3; i++) rounds.push(rodada(dia(i), [['a', 'c'], ['b']], [0]));
  for(let i = 4; i <= 7; i++) rounds.push(rodada(dia(i), [['a', 'c'], ['b']], [1]));
  const posts = S.postsSociais2027(rounds, 3);
  assert.equal(new Set(posts.map(p => p.id)).size, posts.length);
  assert.ok(posts.every(p => ['recorde', 'rival'].includes(p.tipo)));
  const rival = posts.filter(p => p.tipo === 'rival');
  assert.ok(rival.some(p => p.virada === 'empatou' && p.data === dia(6)) && rival.some(p => p.virada === 'virou' && p.data === dia(7)));
  const virou = rival.find(p => p.virada === 'virou');
  assert.deepEqual([virou.ids[0], virou.placar], ['b', [4, 3]]); // quem virou vem na frente
  const juntos = S.juntarPostsDoMural([{ id: 'campeao:' + dia(7), tipo: 'campeao', data: dia(7) }, { id: 'estreia:x', tipo: 'estreia', data: dia(7) }], posts, 4);
  assert.equal(juntos.length, 4);
  assert.equal(juntos[0].tipo, 'campeao');
  assert.ok(juntos.every((p, i) => i === 0 || juntos[i - 1].data >= p.data));
});
t('fotos e enquetes do servidor entram no mural: enquete e foto no topo do dia, e a foto mais reagida sobe', () => {
  const j = S.juntarPostsDoMural(
    [{ id: 'campeao:x', tipo: 'campeao', data: dia(7) }, { id: 'estreia:y', tipo: 'estreia', data: dia(8) }],
    [{ id: 'foto:a', tipo: 'foto', data: dia(7), peso: 1 }, { id: 'foto:b', tipo: 'foto', data: dia(7), peso: 5 }, { id: 'enquete:q', tipo: 'enquete', data: dia(7) }, { id: 'foto:c', tipo: 'foto', data: dia(7) }], 10);
  assert.deepEqual(j.map(p => p.id), ['estreia:y', 'enquete:q', 'foto:b', 'foto:a', 'foto:c', 'campeao:x']);
});
t('"tá por um": marca de títulos tem prioridade, depois presença, depois quem está logo acima no ranking', () => {
  const rounds = [];
  for(let i = 1; i <= 9; i++) rounds.push(rodada(dia(i), [['a', 'b'], ['c', 'd']], [i <= 4 ? 0 : (i <= 7 ? 1 : 0)]));
  // a e b: 6 títulos, 9 dias; c e d: 3 títulos, 9 dias
  const f = S.faltaUm(rounds, '2027', [10, 25], [5, 7]);
  assert.deepEqual(f.a, { tipo: 'titulos', total: 7 });
  assert.deepEqual(f.c, { tipo: 'jogos', total: 10 });
  const g = S.faltaUm([rodada(dia(1), [['a'], ['b']], [0]), rodada(dia(2), [['a'], ['b']], [0]), rodada(dia(3), [['a'], ['b']], [1])], '2027', [10], [5]);
  assert.deepEqual(g, { b: { tipo: 'ranking', alvo: 'a' } });
});
t('temporada: trimestres, pontos (1 por dia + 3 por título) e níveis', () => {
  assert.deepEqual(S.temporadaDe('2027-01-05'), { ano: 2027, tri: 1, inicio: '2027-01-01', fim: '2027-03-31', rotulo: 'jan–mar' });
  assert.equal(S.temporadaDe('2026-12-20').rotulo, 'out–dez');
  assert.equal(S.temporadaDe('2027-06-30').tri, 2);
  const rounds = [
    rodada('2026-12-29', [['a'], ['b']], [0]),                                       // temporada passada: não conta
    rodada(dia(5), [['a'], ['b']], [0], 'x1'), rodada(dia(5), [['a'], ['b']], [0], 'x2'), // rodada dupla: 1 dia, 1 título
    rodada(dia(12), [['a', 'convidado:Zé#1'], ['b']], [1]),
    rodada(dia(1, 4), [['a'], ['b']], [0]),                                          // temporada seguinte: não conta
  ];
  assert.deepEqual(S.pontosDaTemporada(rounds, '2027-02-10'), { a: { dias: 2, titulos: 1, pontos: 5 }, b: { dias: 2, titulos: 1, pontos: 5 } });
  assert.deepEqual(S.nivelDaTemporada(0), { nivel: '', nome: '', proximo: 'Bronze', faltam: 4 });
  assert.deepEqual(S.nivelDaTemporada(4), { nivel: 'bronze', nome: 'Bronze', proximo: 'Prata', faltam: 6 });
  assert.deepEqual(S.nivelDaTemporada(17), { nivel: 'prata', nome: 'Prata', proximo: 'Ouro', faltam: 1 });
  assert.deepEqual(S.nivelDaTemporada(30), { nivel: 'ouro', nome: 'Ouro', proximo: '', faltam: 0 });
});
t('verso do cartão: melhor mês e primeiro jogo', () => {
  const rounds = [rodada(dia(5), [['a'], ['b']], [0]), rodada(dia(12), [['a'], ['b']], [1]), rodada(dia(2, 2), [['a'], ['b']], [0]), rodada(dia(9, 2), [['a'], ['b']], [0]), rodada(dia(1, 3), [['b'], ['c']], [1])];
  assert.deepEqual(S.melhorMesDe(rounds, 'a'), { mes: '2027-02', jogos: 2, titulos: 2 });
  assert.equal(S.melhorMesDe(rounds, 'zzz'), null);
  assert.equal(S.primeiroJogoDe(rounds, 'c'), dia(1, 3));
  assert.equal(S.primeiroJogoDe(rounds, 'zzz'), '');
});
t('entrosamento do time sorteado: 3 ou mais juntos, dupla mais entrosada, convidado ignorado', () => {
  const rounds = [
    rodada(dia(1), [['a', 'b', 'c', 'x'], ['d']], [0]),
    rodada(dia(2), [['a', 'b'], ['c', 'd']], [1]),
    rodada(dia(3), [['a', 'b', 'c'], ['d']], [1]),
  ];
  const e = S.entrosamentoDoTime(['a', 'b', 'c', 'd', 'convidado:Zé#1'], rounds);
  assert.deepEqual({ juntos: e.juntos, titulos: e.titulos, minimo: e.minimo }, { juntos: 2, titulos: 1, minimo: 3 });
  assert.deepEqual(e.dupla, { a: 'a', b: 'b', jogos: 3, titulos: 1 });
  assert.equal(S.entrosamentoDoTime(['a', 'zz'], rounds).dupla, null); // time inédito
});
t('resumo da semana: último dia de jogo, campeões, Craque fechado, quem subiu e estreias', () => {
  const rounds = [
    rodada(dia(1), [['a', 'b'], ['c', 'd']], [0]),
    rodada(dia(8), [['a', 'b'], ['c', 'd']], [0]),
    rodada(dia(15), [['d', 'novo', 'convidado:Zé#1'], ['a', 'b', 'c']], [0]), // antes: a, b, c, d; o título leva o "d" pro 3º
  ];
  const votos = [{ data: dia(8), aberta: false, resultado: { craque: { ids: ['a'], votos: 3 } } }, { data: dia(15), aberta: false, resultado: { craque: { ids: ['c'], votos: 4 } } }];
  const d = S.dadosDoResumoDaSemana(rounds, votos);
  assert.equal(d.data, dia(15));
  assert.deepEqual(d.campeoes, ['d', 'novo', 'convidado:Zé#1']);
  assert.deepEqual(d.craque, ['c']);
  assert.equal(d.jogaram, 6);
  assert.deepEqual(d.estreias, ['novo']);
  assert.deepEqual(d.subiram, [{ id: 'd', n: 1 }]);
  // votação ainda aberta não entra
  assert.deepEqual(S.dadosDoResumoDaSemana(rounds, [{ data: dia(15), aberta: true, resultado: null }]).craque, []);
});
t('200 grupos sorteados: as contas nunca quebram e respeitam as regras', () => {
  let semente = 7;
  const rnd = () => { semente = (semente * 1103515245 + 12345) & 0x7fffffff; return semente / 0x7fffffff; };
  for(let s = 0; s < 200; s++){
    const gente = Array.from({ length: 6 + Math.floor(rnd() * 14) }, (_, i) => 'p' + i).concat(['convidado:X#1']);
    const rounds = [];
    const dias = 1 + Math.floor(rnd() * 30);
    for(let k = 0; k < dias; k++){
      const data = new Date(Date.UTC(2026, 9, 6 + k * 7)).toISOString().slice(0, 10);
      const presentes = gente.filter(() => rnd() < 0.7).sort(() => rnd() - 0.5);
      const nTimes = 2 + Math.floor(rnd() * 3), times = Array.from({ length: nTimes }, () => []);
      presentes.forEach((id, i) => times[i % nTimes].push(id));
      const venc = rnd() < 0.1 ? [] : (rnd() < 0.1 ? [0, 1] : [Math.floor(rnd() * nTimes)]);
      rounds.push(rodada(data, times, venc, 'r' + k));
      if(rnd() < 0.15) rounds.push(rodada(data, times.slice().reverse(), [0], 'r' + k + 'b'));
    }
    const hoje = rounds[rounds.length - 1].data;
    Object.values(S.placaresDeRivais(rounds)).forEach(p => { assert.ok(p.a < p.b && p.va + p.vb <= p.contra); assert.ok(!p.a.startsWith('convidado') && !p.b.startsWith('convidado')); });
    S.rivalidades(rounds, 5, 3).forEach(p => assert.ok(p.contra >= 5 && p.va + p.vb >= 3));
    const rec = S.recordesDoGrupo(rounds), nDias = new Set(rounds.map(r => r.data)).size;
    assert.ok(rec.presenca.valor <= nDias && rec.titulosSeguidos.valor <= rec.presenca.valor && rec.titulosNoMes.valor <= 5);
    assert.ok(rec.maisGente.valor <= gente.length);
    const posts = S.postsSociais2027(rounds, 3);
    assert.equal(new Set(posts.map(p => p.id)).size, posts.length);
    posts.forEach(p => assert.ok(p.data <= hoje && (p.tipo !== 'rival' || (p.placar[0] >= p.placar[1] && p.ids.length === 2))));
    const pts = S.pontosDaTemporada(rounds, hoje);
    Object.entries(pts).forEach(([id, o]) => { assert.ok(!id.startsWith('convidado') && o.titulos <= o.dias && o.pontos === o.dias + 3 * o.titulos && o.dias <= 14); });
    const f = S.faltaUm(rounds, hoje.slice(0, 4), [10, 25], [5, 10]);
    Object.entries(f).forEach(([id, x]) => assert.ok(['titulos', 'jogos', 'ranking'].includes(x.tipo) && (x.tipo !== 'ranking' || x.alvo !== id)));
    const dupla = S.duplaDoMomento(rounds, hoje.slice(0, 7));
    if(dupla) assert.ok(dupla.titulos >= 2 && dupla.titulos <= dupla.jogos && dupla.a < dupla.b);
    const e = S.entrosamentoDoTime(gente.slice(0, 4), rounds);
    assert.ok(e.titulos <= e.juntos && (!e.dupla || e.dupla.titulos <= e.dupla.jogos));
    const d = S.dadosDoResumoDaSemana(rounds, []);
    assert.ok(d.data === hoje && d.subiram.length <= 3 && d.subiram.every(x => x.n > 0));
  }
});
console.log(falhas ? '\n' + falhas + ' FALHA(S)' : '\nTODOS OS TESTES PASSARAM');
process.exit(falhas ? 1 : 0);
