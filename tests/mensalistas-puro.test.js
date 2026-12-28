// 🗓️ Mensalistas (v25.0): as contas do app (bloco <mensalistas-puro> do HTML) têm de dar o MESMO resultado que as do
// servidor (backend/mensalistas.js), senão o app mostra "em dia" pra quem o servidor cobra (ou o contrário).
// Rodar: node tests/mensalistas-puro.test.js   (HTML_ARQUIVO=<caminho> testa outra página)
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const html = fs.readFileSync(process.env.HTML_ARQUIVO || path.join(__dirname, '..', 'volei-dashboard.html'), 'utf8').replace(/\r/g, '');
const ini = html.indexOf('// <mensalistas-puro>');
const fim = html.indexOf('// </mensalistas-puro>');
assert.ok(ini > -1 && fim > ini, 'bloco <mensalistas-puro> não encontrado');
const A = new Function(html.slice(ini, fim) + `
  return { mensNormalizar, mensLimite, mensFilaPosicao, mensAVencer, MENS_AVISO_DIAS, mensMesDe, mensEhMensalista, mensPago, mensCoberto, mensVencimento, mensAtivos, mensDoMes, mensSituacao, mensMesVizinho, mensRotuloMes, mensHistorico, mensTextoCobranca, mensValorDoMes, mensResumoMeses, mensVigentes, mensRelatorioAno, MENS_FALTAS_ALERTA };`)();

let falhas = 0;
const t = (nome, fn) => { try { fn(); console.log('ok    - ' + nome); } catch (e) { falhas++; console.log('FALHA - ' + nome + '\n        ' + e.message); } };

(async () => {
  const B = await import(pathToFileURL(path.join(__dirname, '..', 'backend', 'mensalistas.js')).href);

  // gerador simples e repetível (sem Math.random: a mesma semente dá sempre os mesmos cenários)
  let semente = 12345;
  const sorteia = (n) => { semente = (semente * 1103515245 + 12345) % 2147483648; return semente % n; };
  const dia = () => '2027-' + String(1 + sorteia(4)).padStart(2, '0') + '-' + String(1 + sorteia(28)).padStart(2, '0');
  const ids = ['p1', 'p2', 'p3', 'p4'];
  const cenario = () => {
    const lista = [];
    ids.forEach((id) => {
      if (sorteia(4) === 0) return;
      const desde = dia();
      const ate = sorteia(3) === 0 ? dia() : null;
      lista.push({ id, desde, ate: ate && ate >= desde ? ate : null, jogo: sorteia(3) });
    });
    const pagos = {};
    ['2027-01', '2027-02', '2027-03', '2027-04'].forEach((mes) => {
      ids.forEach((id) => { if (sorteia(3) === 0) (pagos[mes] ||= {})[id] = { em: mes + '-05T12:00:00.000Z', por: 'Admin', valor: 80, lancamentoId: 'L' + id }; });
    });
    const espera = ids.filter(() => sorteia(3) === 0).map((id) => ({ id, desde: dia(), pedido: sorteia(2) === 0, jogo: sorteia(4) }));
    const valores = [0, 1, 2].filter(() => sorteia(2) === 0).map(() => ({ desde: dia().slice(0, 7), valor: 50 + sorteia(60) }));
    const avisos = {};
    ['2027-01', '2027-02', '2027-13'].forEach((mes) => { ids.forEach((id) => { if (sorteia(3) === 0) (avisos[mes] ||= {})[id] = sorteia(4) ? mes + '-06T12:00:00.000Z' : ''; }); });
    const ausentes = ['p1', 'p1', 'p2', 'p9', '', 'p4'].filter(() => sorteia(2) === 0);
    // 📎 comprovantes (v27.0): válidos e lixo misturados
    const comprovantes = sorteia(2) ? { '2026-12': { p1: { caminho: '2026-12/p1-1-aa.jpg', tipo: 'jpg', em: '2026-12-03T10:00:00Z' }, p2: { tipo: 'png', em: 'x' }, p3: { tipo: 'pdf' }, p4: null },
      '2027-01': { p2: { tipo: 'pdf', em: '2026-12-20T10:00:00Z' } }, 'lixo': { p1: { tipo: 'jpg', em: 'x' } }, '2026-11': 'texto' } : (sorteia(2) ? [] : undefined);
    return { valor: 80, dia: 1 + sorteia(33), antecipado: sorteia(2) ? true : (sorteia(2) ? 'sim' : undefined), limite: sorteia(3) ? sorteia(20) : undefined, pix: sorteia(2) ? ' chave@pix ' : undefined, valores, lista, espera, pagos, avisos, ausentes, comprovantes };
  };

  t('500 cenários: app e servidor concordam em quem é mensalista, quem pagou e quem está coberto em cada data', () => {
    for (let i = 0; i < 500; i++) {
      const bruto = cenario();
      const ma = A.mensNormalizar(JSON.stringify(bruto)), mb = B.mensNormalizar(JSON.stringify(bruto));
      assert.equal(ma.valor, mb.valor); assert.equal(ma.dia, mb.dia); assert.equal(ma.limite, mb.limite); assert.equal(ma.antecipado, mb.antecipado);
      for (const mes of ['2026-12', '2027-01', '2027-02', '2027-03', '2028-03']) assert.equal(A.mensVencimento(ma, mes), B.mensVencimento(mb, mes));
      for (const vagas of [0, 6, 12, 18]) assert.equal(A.mensLimite(ma, vagas), B.mensLimite(mb, vagas));
      assert.deepEqual(ma.avisos, mb.avisos); assert.deepEqual(ma.ausentes, mb.ausentes); assert.deepEqual(ma.comprovantes, mb.comprovantes);
      assert.deepEqual(ma.lista, mb.lista); assert.deepEqual(ma.espera, mb.espera); assert.equal(ma.pix, mb.pix); assert.deepEqual(ma.valores, mb.valores);
      for (const mes of ['2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05']) assert.equal(A.mensValorDoMes(ma, mes), B.mensValorDoMes(mb, mes));
      assert.deepEqual(A.mensAtivos(ma).map(x => x.id), B.mensAtivos(mb).map(x => x.id));
      for (let k = 0; k < 12; k++) {
        const data = dia(), id = ids[sorteia(ids.length)];
        assert.equal(A.mensEhMensalista(ma, id, data), B.mensEhMensalista(mb, id, data), 'mensEhMensalista ' + data + ' ' + id);
        assert.equal(A.mensPago(ma, A.mensMesDe(data), id), B.mensPago(mb, B.mensMesDe(data), id), 'mensPago ' + data + ' ' + id);
        assert.equal(A.mensCoberto(ma, data, id), B.mensCoberto(mb, data, id), 'mensCoberto ' + data + ' ' + id + ' ' + JSON.stringify(bruto));
      }
    }
  });

  t('normalizar: lixo, texto quebrado e vazio viram o padrão (valor 0, dia 10, ninguém) nos dois lados', () => {
    for (const bruto of [null, undefined, '', '{quebrado', '[]', 5, { valor: -3, dia: 40, lista: 'x', pagos: [] }]) {
      const ma = A.mensNormalizar(bruto), mb = B.mensNormalizar(bruto);
      assert.deepEqual([ma.valor, ma.dia, ma.lista, ma.pagos], [0, 10, [], {}]);
      assert.deepEqual([mb.valor, mb.dia, mb.lista], [0, 10, []]);
    }
  });

  t('tolerância: até o dia do pagamento todos estão cobertos; depois, só quem pagou o mês', () => {
    const m = A.mensNormalizar({ valor: 80, dia: 10, lista: [{ id: 'a', desde: '2027-01-01' }, { id: 'b', desde: '2027-01-01' }], pagos: { '2027-02': { a: { em: 'x', por: 'y', valor: 80 } } } });
    assert.equal(A.mensCoberto(m, '2027-02-09', 'b'), true);   // antes do vencimento, sem pagar
    assert.equal(A.mensCoberto(m, '2027-02-10', 'b'), true);   // no dia do vencimento ainda vale
    assert.equal(A.mensCoberto(m, '2027-02-16', 'b'), false);  // venceu e não pagou: avulso
    assert.equal(A.mensCoberto(m, '2027-02-16', 'a'), true);   // pagou o mês
    assert.equal(A.mensCoberto(m, '2027-03-16', 'a'), false);  // pagamento de fevereiro não vale pra março
    assert.equal(A.mensCoberto(m, '2027-02-05', 'c'), false);  // quem não é mensalista nunca está coberto
    assert.equal(A.mensCoberto(m, '2026-12-05', 'a'), false);  // antes de virar mensalista
  });

  t('quem saiu dos mensalistas continua coberto nos dias antigos e deixa de estar nos novos', () => {
    const m = A.mensNormalizar({ valor: 80, dia: 28, lista: [{ id: 'a', desde: '2027-01-01', ate: '2027-02-10' }], pagos: {} });
    assert.equal(A.mensCoberto(m, '2027-02-10', 'a'), true);
    assert.equal(A.mensCoberto(m, '2027-02-11', 'a'), false);
    assert.deepEqual(A.mensAtivos(m), []);
    assert.deepEqual(A.mensDoMes(m, '2027-02'), ['a']); // ainda aparece na lista de pagamento do mês em que saiu
    assert.deepEqual(A.mensDoMes(m, '2027-03'), []);
    assert.deepEqual(A.mensDoMes(m, '2026-12'), []);
  });

  t('situação do mês: pago, no prazo (até o dia do pagamento, inclusive) e atrasado', () => {
    const m = A.mensNormalizar({ valor: 80, dia: 10, lista: [{ id: 'a', desde: '2027-01-01' }], pagos: { '2027-01': { a: { em: 'x', por: 'y', valor: 80 } } } });
    assert.equal(A.mensSituacao(m, 'a', '2027-01', '2027-01-20'), 'pago');
    assert.equal(A.mensSituacao(m, 'a', '2027-02', '2027-02-10'), 'prazo');
    assert.equal(A.mensSituacao(m, 'a', '2027-02', '2027-02-11'), 'atrasado');
    assert.equal(A.mensSituacao(m, 'a', '2027-03', '2027-02-11'), 'prazo'); // mês que vem ainda não venceu
  });

  t('número de mensalistas: o que o admin definiu, nunca acima das vagas; sem número = as vagas', () => {
    assert.equal(A.mensLimite(A.mensNormalizar({ limite: 8 }), 16), 8);
    assert.equal(A.mensLimite(A.mensNormalizar({ limite: 20 }), 16), 20); // v26.1: até o dobro das vagas (dois horários)
    assert.equal(A.mensLimite(A.mensNormalizar({ limite: 32 }), 16), 32);
    assert.equal(A.mensLimite(A.mensNormalizar({ limite: 40 }), 16), 32);
    assert.equal(A.mensLimite(A.mensNormalizar({}), 16), 16);
    assert.equal(A.mensLimite(A.mensNormalizar({ limite: -2 }), 12), 12);
    assert.equal(A.mensNormalizar({ limite: 'x' }).limite, 0);
  });

  t('horário preferido e fila de espera: jogo vira 1 ou 2; a fila não repete nem guarda quem já é mensalista', () => {
    const m = A.mensNormalizar({ lista: [{ id: 'a', desde: '2027-01-01', jogo: 2 }, { id: 'b', desde: '2027-01-01', jogo: 7 }, { id: 'c', desde: '2027-01-01', ate: '2027-01-31' }],
      espera: [{ id: 'd', desde: '2027-02-01' }, { id: 'd', desde: '2027-02-02' }, { id: 'a', desde: '2027-02-01' }, { id: 'c', desde: '2027-02-03' }, { id: '', desde: '2027-02-01' }, { id: 'e', desde: 'ontem' }] });
    assert.deepEqual(m.lista.map((x) => x.jogo), [2, 1, 1]);
    assert.deepEqual(m.espera, [{ id: 'd', desde: '2027-02-01' }, { id: 'c', desde: '2027-02-03' }]); // "c" saiu, pode esperar de novo
    assert.deepEqual(A.mensNormalizar({ espera: [{ id: 'z', desde: '2027-02-01', pedido: true }, { id: 'y', desde: '2027-02-01', pedido: 'sim' }] }).espera,
      [{ id: 'z', desde: '2027-02-01', pedido: true }, { id: 'y', desde: '2027-02-01' }]);
  });

  t('aviso de vencimento (v27.4): de 5 dias antes até o dia; some ao pagar; no antecipado olha o mês seguinte', () => {
    for (const X of [A, B]) {
      assert.equal(X.MENS_AVISO_DIAS, 5);
      const m = X.mensNormalizar({ valor: 80, dia: 10, lista: [{ id: 'a', desde: '2027-01-01' }, { id: 'b', desde: '2027-01-01', ate: '2027-01-31' }], pagos: {} });
      assert.equal(X.mensAVencer(m, 'a', '2027-02-04'), null); // faltam 6
      assert.deepEqual(X.mensAVencer(m, 'a', '2027-02-05'), { mes: '2027-02', vencimento: '2027-02-10', dias: 5 });
      assert.deepEqual(X.mensAVencer(m, 'a', '2027-02-10'), { mes: '2027-02', vencimento: '2027-02-10', dias: 0 });
      assert.equal(X.mensAVencer(m, 'a', '2027-02-11'), null); // já venceu: aí é "atrasado", não aviso
      assert.equal(X.mensAVencer(m, 'b', '2027-02-08'), null); // saiu em janeiro
      assert.equal(X.mensAVencer(m, 'zz', '2027-02-08'), null);
      assert.equal(X.mensAVencer(m, 'a', 'ontem'), null);
      const pago = X.mensNormalizar({ valor: 80, dia: 10, lista: [{ id: 'a', desde: '2027-01-01' }], pagos: { '2027-02': { a: { em: '2027-02-01T12:00:00.000Z', por: 'Admin', valor: 80, lancamentoId: 'L' } } } });
      assert.equal(X.mensAVencer(pago, 'a', '2027-02-08'), null);
      // antecipado, dia 30: janeiro vence em 30/12, e a virada de ano acha o mês certo
      const ant = X.mensNormalizar({ valor: 80, dia: 30, antecipado: true, lista: [{ id: 'a', desde: '2026-11-01' }],
        pagos: { '2026-12': { a: { em: '2026-11-20T12:00:00.000Z', por: 'Admin', valor: 80, lancamentoId: 'L' } } } });
      assert.equal(X.mensAVencer(ant, 'a', '2026-12-24'), null);
      assert.deepEqual(X.mensAVencer(ant, 'a', '2026-12-25'), { mes: '2027-01', vencimento: '2026-12-30', dias: 5 });
      assert.deepEqual(X.mensAVencer(ant, 'a', '2026-12-29'), { mes: '2027-01', vencimento: '2026-12-30', dias: 1 });
      assert.equal(X.mensAVencer(ant, 'a', '2026-12-31'), null);
    }
  });

  t('fila por horário (v27.2): jogo só vale 1 ou 2; o lugar conta quem está na frente na mesma fila', () => {
    const bruto = { espera: [{ id: 'a', desde: '2027-02-01', jogo: 1 }, { id: 'b', desde: '2027-02-01', jogo: 2 }, { id: 'c', desde: '2027-02-02' },
      { id: 'd', desde: '2027-02-03', jogo: '2', pedido: true }, { id: 'e', desde: '2027-02-04', jogo: 1 }, { id: 'f', desde: '2027-02-05', jogo: 7 }] };
    for (const X of [A, B]) {
      const m = X.mensNormalizar(bruto);
      assert.deepEqual(m.espera, [{ id: 'a', desde: '2027-02-01', jogo: 1 }, { id: 'b', desde: '2027-02-01', jogo: 2 }, { id: 'c', desde: '2027-02-02' },
        { id: 'd', desde: '2027-02-03', pedido: true, jogo: 2 }, { id: 'e', desde: '2027-02-04', jogo: 1 }, { id: 'f', desde: '2027-02-05' }]);
      assert.deepEqual(X.mensFilaPosicao(m, 'a'), { posicao: 1, jogo: 1 });
      assert.deepEqual(X.mensFilaPosicao(m, 'b'), { posicao: 1, jogo: 2 });
      assert.deepEqual(X.mensFilaPosicao(m, 'c'), { posicao: 1, jogo: 0 }); // sem horário: fila à parte
      assert.deepEqual(X.mensFilaPosicao(m, 'd'), { posicao: 2, jogo: 2 }); // só b na frente
      assert.deepEqual(X.mensFilaPosicao(m, 'e'), { posicao: 2, jogo: 1 }); // só a na frente
      assert.deepEqual(X.mensFilaPosicao(m, 'f'), { posicao: 2, jogo: 0 });
      assert.deepEqual(X.mensFilaPosicao(m, 'nao-esta'), { posicao: 0, jogo: 0 });
    }
  });

  t('histórico: 12 meses do mais antigo ao mais novo, com "fora" antes de virar mensalista e o valor de cada pagamento', () => {
    const m = A.mensNormalizar({ valor: 80, dia: 10, lista: [{ id: 'a', desde: '2027-01-15' }],
      pagos: { '2027-01': { a: { em: 'x', por: 'y', valor: 40 } }, '2027-03': { a: { em: 'x', por: 'y', valor: 80 } } } });
    const h = A.mensHistorico(m, 'a', '2027-04', '2027-04-05', 12);
    assert.equal(h.length, 12);
    assert.equal(h[0].mes, '2026-05'); assert.equal(h[11].mes, '2027-04');
    assert.deepEqual(h.slice(7).map((x) => [x.mes, x.situacao, x.valor]),
      [['2026-12', 'fora', 0], ['2027-01', 'pago', 40], ['2027-02', 'atrasado', 0], ['2027-03', 'pago', 80], ['2027-04', 'prazo', 0]]);
  });

  t('mensagem de cobrança: mês, valor, vencimento, PIX e os nomes numerados; sem valor e sem PIX as linhas somem', () => {
    const fmt = (v) => 'R$ ' + v.toFixed(2).replace('.', ',');
    const txt = A.mensTextoCobranca(A.mensNormalizar({ valor: 80, dia: 10, pix: 'grupo@pix.com' }), '2027-02', ['Ana', 'Bruno'], fmt);
    assert.ok(txt.startsWith('🗓️ *Mensalidade de fev/2027*'));
    assert.ok(txt.includes('💰 Valor: R$ 80,00') && txt.includes('📅 Vencimento: dia 10') && txt.includes('📌 PIX:\ngrupo@pix.com'));
    assert.ok(txt.includes('Falta pagar:\n1- Ana\n2- Bruno\n'));
    const semNada = A.mensTextoCobranca(A.mensNormalizar({ dia: 5 }), '2027-02', ['Ana'], fmt);
    assert.ok(!semNada.includes('Valor') && !semNada.includes('PIX'));
  });

  t('reajuste com data: cada mês usa o último reajuste que já vale nele; lixo é descartado e mês repetido fica com o último', () => {
    const m = A.mensNormalizar({ valor: 80, valores: [{ desde: '2027-03', valor: 95 }, { desde: '2027-01', valor: 90 }, { desde: '2027-01', valor: 88 }, { desde: 'x', valor: 1 }, { desde: '2027-02', valor: -4 }] });
    assert.deepEqual(m.valores, [{ desde: '2027-01', valor: 88 }, { desde: '2027-03', valor: 95 }]);
    assert.deepEqual(['2026-12', '2027-01', '2027-02', '2027-03', '2028-01'].map((mes) => A.mensValorDoMes(m, mes)), [80, 88, 88, 95, 95]);
    const fmt = (v) => 'R$ ' + v.toFixed(2).replace('.', ',');
    assert.ok(A.mensTextoCobranca(m, '2027-03', ['Ana'], fmt).includes('R$ 95,00'));
    assert.ok(A.mensTextoCobranca(m, '2026-12', ['Ana'], fmt).includes('R$ 80,00'));
  });

  t('v27.1 — vencimento antecipado: janeiro vence em 30/12; dia 31/12 e 1º/01 já estão atrasados; mês curto usa o último dia', () => {
    const m = A.mensNormalizar({ valor: 80, dia: 30, antecipado: true, lista: [{ id: 'p1', desde: '2026-11-01' }] });
    assert.equal(m.dia, 30); assert.equal(m.antecipado, true);
    assert.equal(A.mensVencimento(m, '2027-01'), '2026-12-30');
    assert.equal(A.mensVencimento(m, '2027-03'), '2027-02-28', 'fevereiro não tem dia 30');
    assert.equal(A.mensVencimento(m, '2028-03'), '2028-02-29', 'ano bissexto');
    assert.equal(A.mensVencimento(m, '2027-02'), '2027-01-30');
    assert.equal(A.mensSituacao(m, 'p1', '2027-01', '2026-12-29'), 'prazo');
    assert.equal(A.mensSituacao(m, 'p1', '2027-01', '2026-12-30'), 'prazo');
    assert.equal(A.mensSituacao(m, 'p1', '2027-01', '2026-12-31'), 'atrasado');
    assert.equal(A.mensSituacao(m, 'p1', '2027-01', '2027-01-01'), 'atrasado');
    // sem pagar, nenhum jogo de janeiro está coberto; pagando, todos
    assert.equal(A.mensCoberto(m, '2027-01-05', 'p1'), false);
    const pago = A.mensNormalizar({ valor: 80, dia: 30, antecipado: true, lista: [{ id: 'p1', desde: '2026-11-01' }], pagos: { '2027-01': { p1: { em: 'x', por: 'A', valor: 80 } } } });
    assert.equal(A.mensCoberto(pago, '2027-01-05', 'p1'), true);
    assert.equal(A.mensSituacao(pago, 'p1', '2027-01', '2027-01-20'), 'pago');
    // sem antecipado nada muda: vence no próprio mês, e dia acima de 28 não é aceito
    const normal = A.mensNormalizar({ valor: 80, dia: 30, lista: [{ id: 'p1', desde: '2026-11-01' }] });
    assert.equal(normal.dia, 10); assert.equal(normal.antecipado, false);
    assert.equal(A.mensVencimento(A.mensNormalizar({ dia: 10 }), '2027-01'), '2027-01-10');
    assert.equal(A.mensCoberto(A.mensNormalizar({ dia: 10, lista: [{ id: 'p1', desde: '2026-11-01' }] }), '2027-01-10', 'p1'), true);
    assert.equal(A.mensCoberto(A.mensNormalizar({ dia: 10, lista: [{ id: 'p1', desde: '2026-11-01' }] }), '2027-01-11', 'p1'), false);
    // cobrança no WhatsApp mostra a data
    assert.ok(A.mensTextoCobranca(m, '2027-01', ['Ana'], (v) => 'R$ ' + v).includes('📅 Vencimento: 30/12/2026'));
  });
  t('v27.0 — comprovantes: só mês válido, tipo jpg/pdf e com data; o resto é descartado', () => {
    const m = A.mensNormalizar({ comprovantes: { '2026-12': { p1: { caminho: '', tipo: 'jpg', em: '2026-12-03T10:00:00Z' }, p2: { tipo: 'png', em: 'x' }, p3: { tipo: 'pdf' } }, 'lixo': { p1: { tipo: 'jpg', em: 'x' } } } });
    assert.deepEqual(m.comprovantes, { '2026-12': { p1: { caminho: '', tipo: 'jpg', em: '2026-12-03T10:00:00Z' } } });
    assert.deepEqual(A.mensNormalizar(null).comprovantes, {});
    assert.deepEqual(A.mensNormalizar({ comprovantes: [] }).comprovantes, {});
  });
  t('v25.3 — avisos e ausentes: "já paguei" de mês pago some; ausente só vale pra quem é mensalista, sem repetir', () => {
    const m = A.mensNormalizar({ valor: 80, lista: [{ id: 'p1', desde: '2027-01-01' }, { id: 'p2', desde: '2027-01-01', ate: '2027-01-31' }],
      pagos: { '2027-01': { p1: { em: 'x', por: 'A', valor: 80 } } },
      avisos: { '2027-01': { p1: '2027-01-03T10:00:00.000Z' }, '2027-02': { p1: '2027-02-03T10:00:00.000Z', p3: '' }, lixo: { p1: 'x' } },
      ausentes: ['p1', 'p1', 'p2', 'p9'] });
    assert.deepEqual(m.avisos, { '2027-02': { p1: '2027-02-03T10:00:00.000Z' } });
    assert.deepEqual(m.ausentes, ['p1']);
    assert.deepEqual(A.mensNormalizar(null).avisos, {});
    assert.deepEqual(A.mensNormalizar(null).ausentes, []);
  });

  t('v25.3 — mensalista que começa num mês que vem: guarda a vaga, mas ainda não está vigente nem coberto', () => {
    const m = A.mensNormalizar({ valor: 80, dia: 10, lista: [{ id: 'p1', desde: '2026-12-05' }, { id: 'p2', desde: '2027-02-01' }] });
    assert.deepEqual(A.mensAtivos(m).map(x => x.id), ['p1', 'p2']);
    assert.deepEqual(A.mensVigentes(m, '2026-12-28').map(x => x.id), ['p1']);
    assert.deepEqual(A.mensVigentes(m, '2027-02-01').map(x => x.id), ['p1', 'p2']);
    assert.equal(A.mensCoberto(m, '2027-01-05', 'p2'), false);
    assert.equal(A.mensCoberto(m, '2027-02-05', 'p2'), true);
    assert.deepEqual(A.mensDoMes(m, '2027-01'), ['p1']);
    assert.deepEqual(A.mensDoMes(m, '2027-02'), ['p1', 'p2']);
    assert.equal(A.MENS_FALTAS_ALERTA, 3);
  });

  t('v25.3 — relatório do ano: meses contados até hoje, pagos, atrasados e total; mês futuro só conta se pago', () => {
    const m = A.mensNormalizar({ valor: 80, dia: 10,
      lista: [{ id: 'p1', desde: '2027-01-01' }, { id: 'p2', desde: '2027-02-15', ate: '2027-03-31' }, { id: 'p3', desde: '2027-06-01' }],
      pagos: { '2027-01': { p1: { em: 'x', por: 'A', valor: 80 } }, '2027-02': { p2: { em: 'x', por: 'A', valor: 45.5 } }, '2027-05': { p1: { em: 'x', por: 'A', valor: 90 } } } });
    const r = A.mensRelatorioAno(m, '2027', '2027-04-05'); // abril ainda no prazo (vence dia 10)
    assert.deepEqual(r, [
      { id: 'p1', meses: 5, pagos: 2, atrasados: 2, total: 17000 }, // jan pago, fev e mar atrasados, abr no prazo, mai pago adiantado
      { id: 'p2', meses: 2, pagos: 1, atrasados: 1, total: 4550 }]);
    assert.deepEqual(A.mensRelatorioAno(m, '2026', '2027-04-05'), []);
  });

  t('mensalidades x avulsos: soma por mês, do mais novo ao mais antigo, sem estornado e sem pagamento por crédito', () => {
    const m = A.mensNormalizar({ valor: 80, lista: [{ id: 'a', desde: '2027-01-01' }],
      pagos: { '2027-02': { a: { em: 'x', por: 'y', valor: 80 }, b: { em: 'x', por: 'y', valor: 45.5 } }, '2027-01': { a: { em: 'x', por: 'y', valor: 80 } } } });
    const pagamentos = [{ data: '2027-02-03', valor: 15 }, { data: '2027-02-10', valor: 15, estornado: true }, { data: '2027-02-17', valor: 15, tipo: 'credito' },
      { data: '2027-02-24', valor: 14.5 }, { data: '2027-01-20', valor: 15 }];
    const r = A.mensResumoMeses(m, pagamentos, '2027-02', 3);
    assert.deepEqual(r, [
      { mes: '2027-02', mensalidades: 12550, nMensalidades: 2, avulsos: 2950, nAvulsos: 2 },
      { mes: '2027-01', mensalidades: 8000, nMensalidades: 1, avulsos: 1500, nAvulsos: 1 },
      { mes: '2026-12', mensalidades: 0, nMensalidades: 0, avulsos: 0, nAvulsos: 0 }]);
  });

  t('meses: vizinho atravessa a virada do ano e o rótulo sai em português', () => {
    assert.equal(A.mensMesVizinho('2026-12', 1), '2027-01');
    assert.equal(A.mensMesVizinho('2027-01', -1), '2026-12');
    assert.equal(A.mensMesVizinho('2027-06', 1), '2027-07');
    assert.equal(A.mensRotuloMes('2027-03'), 'mar/2027');
  });

  if (falhas) { console.log('\n' + falhas + ' FALHA(S)'); process.exit(1); }
  console.log('\nTODOS OS TESTES PASSARAM');
})().catch((e) => { console.error(e); process.exit(1); });
