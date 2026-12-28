// 🧭 Navegação v24.0: as contas puras da busca "O que você procura?", do guia do dia de jogo e do endereço por tela.
// Rodar: node tests/navegacao-busca.test.js   (HTML_ARQUIVO=<outro .html> testa outro arquivo)
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const arquivo = process.env.HTML_ARQUIVO ? path.resolve(process.env.HTML_ARQUIVO) : path.join(__dirname, '..', 'volei-dashboard.html');
const html = fs.readFileSync(arquivo, 'utf8').replace(/\r/g, '');
const i = html.indexOf('// <busca-puro>'), f = html.indexOf('// </busca-puro>');
if(i < 0){ console.log('pulado - este arquivo ainda não tem o bloco <busca-puro>'); process.exit(0); }
const B = new Function(html.slice(i, f) + 'return { buscaNormalizar, buscaNota, buscaResultados, buscaServe, passosDoJogo, telaDoEndereco, filtrarJogadores: typeof filtrarJogadores === "function" ? filtrarJogadores : null, resumoFinanceiro: typeof resumoFinanceiro === "function" ? resumoFinanceiro : null, pendenciasDoOrganizador: typeof pendenciasDoOrganizador === "function" ? pendenciasDoOrganizador : null };')();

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

// ----- v24.1: busca em Jogadores, "Seu resumo" e pendências de quem organiza (arquivo mais antigo não tem: pula) -----
if(B.filtrarJogadores){
  const turma = [{ id: 1, nome: 'José Antônio', apelido: 'Zé' }, { id: 2, nome: 'Ana Paula', apelido: '' }, { id: 3, nome: 'Joana', apelido: 'Jô' }, { id: 4, nome: '', apelido: null }];
  const fmt = (c)=> 'R$' + (c / 100).toFixed(2);

  t('jogadores: filtra por nome ou apelido, sem acento; vazio devolve todos', () => {
    assert.equal(B.filtrarJogadores(turma, '').length, 4);
    assert.equal(B.filtrarJogadores(turma, '   ').length, 4);
    assert.deepEqual(B.filtrarJogadores(turma, 'jo').map(p=> p.id), [1, 3]);
    assert.deepEqual(B.filtrarJogadores(turma, 'ANTONIO').map(p=> p.id), [1]);
    assert.deepEqual(B.filtrarJogadores(turma, 'zé').map(p=> p.id), [1]);
    assert.deepEqual(B.filtrarJogadores(turma, 'paula').map(p=> p.id), [2]);
    assert.deepEqual(B.filtrarJogadores(turma, 'xuxa'), []);
    assert.deepEqual(B.filtrarJogadores(null, 'ana'), []);
  });

  t('seu resumo: em dia, crédito, jogo a pagar e dívida (a dívida fala mais alto)', () => {
    assert.deepEqual(B.resumoFinanceiro({}, fmt), { tom: 'ok', valor: 'Em dia', rotulo: 'nada a pagar' });
    // v27.4: mensalidade vencendo em até 5 dias aparece em destaque (dívida e jogo a pagar continuam falando mais alto)
    assert.deepEqual(B.resumoFinanceiro({ mensal: { situacao: 'prazo', valor: 8000, dia: 10, vence: 5 } }, fmt), { tom: 'alerta', valor: '5 dias', rotulo: 'para vencer a mensalidade: já dá para pagar' });
    assert.deepEqual(B.resumoFinanceiro({ mensal: { situacao: 'prazo', valor: 8000, dia: 10, vence: 1 } }, fmt), { tom: 'alerta', valor: 'Amanhã', rotulo: 'vence a mensalidade: já dá para pagar' });
    assert.deepEqual(B.resumoFinanceiro({ mensal: { situacao: 'pago', valor: 8000, dia: 30, vence: 0 } }, fmt), { tom: 'alerta', valor: 'Hoje', rotulo: 'vence a mensalidade: já dá para pagar' });
    assert.equal(B.resumoFinanceiro({ mensal: { situacao: 'prazo', valor: 8000, dia: 10, vence: undefined } }, fmt).rotulo, 'mensalidade vence dia 10');
    assert.equal(B.resumoFinanceiro({ jogo: 1200, mensal: { situacao: 'prazo', valor: 8000, dia: 10, vence: 3 } }, fmt).rotulo, 'a pagar do jogo da lista');
    assert.deepEqual(B.resumoFinanceiro(null, fmt), { tom: 'ok', valor: 'Em dia', rotulo: 'nada a pagar' });
    assert.deepEqual(B.resumoFinanceiro({ credito: 1500 }, fmt), { tom: 'credito', valor: 'R$15.00', rotulo: 'de crédito' });
    assert.deepEqual(B.resumoFinanceiro({ jogo: 1200 }, fmt), { tom: 'alerta', valor: 'R$12.00', rotulo: 'a pagar do jogo da lista' });
    // crédito que cobre o jogo: não é cobrança, é aviso de que o crédito paga
    assert.equal(B.resumoFinanceiro({ jogo: 1200, credito: 1200 }, fmt).tom, 'credito');
    // crédito menor que o jogo não cobre: continua a pagar
    assert.equal(B.resumoFinanceiro({ jogo: 1200, credito: 500 }, fmt).tom, 'alerta');
    assert.deepEqual(B.resumoFinanceiro({ dividas: 1000 }, fmt), { tom: 'alerta', valor: 'R$10.00', rotulo: 'em aberto' });
    assert.deepEqual(B.resumoFinanceiro({ dividas: 1000, jogo: 1200, credito: 9999 }, fmt), { tom: 'alerta', valor: 'R$22.00', rotulo: 'em aberto, somando o jogo da lista' });
    // número estranho (negativo, texto) não vira cobrança
    assert.equal(B.resumoFinanceiro({ dividas: -5, jogo: 'x', credito: undefined }, fmt).tom, 'ok');
  });

  t('pendências de quem organiza: zerado some, ordem por urgência, singular e plural', () => {
    assert.deepEqual(B.pendenciasDoOrganizador({}), []);
    assert.deepEqual(B.pendenciasDoOrganizador(null), []);
    assert.deepEqual(B.pendenciasDoOrganizador({ rascunhos: 0, contas: 0, semPagar: 0, semCheckin: false, dividas: 0 }), []);
    const tudo = B.pendenciasDoOrganizador({ sumidos: 2, dividas: 1, /* sumidos não entra: é estado, não pendência */ semCheckin: true, semPagar: 3, contas: 1, rascunhos: 2 });
    assert.deepEqual(tudo.map(x=> x.id), ['placar', 'contas', 'pagamentos', 'checkin', 'dividas']);
    assert.equal(tudo[0].texto, '2 rodadas sorteadas aguardando o placar');
    assert.equal(tudo[1].texto, '1 pedido de conta para aprovar');
    assert.equal(tudo[2].texto, '3 confirmados ainda não pagaram o jogo');
    assert.equal(tudo[4].texto, '1 dívida antiga em aberto');
    assert.ok(tudo.every(x=> x.ic && x.acao && x.texto && x.n > 0));
    assert.deepEqual(B.pendenciasDoOrganizador({ semPagar: 1 }).map(x=> x.texto), ['1 confirmado ainda não pagou o jogo']);
    // v25.3: "já paguei" esperando baixa e mensalista com muitas faltas
    assert.deepEqual(B.pendenciasDoOrganizador({ jaPaguei: 2, faltasMens: 1, dividas: 1 }).map(x=> [x.id, x.texto]),
      [['japaguei', '2 mensalistas avisaram que pagaram (ou mandaram comprovante)'], ['faltasmens', '1 mensalista com 3 ou mais faltas'], ['dividas', '1 dívida antiga em aberto']]);
  });
}

// 🗓️ mensalistas (v25.0): a mensalidade entra no "Seu resumo" e nas pendências do admin
if(B.resumoFinanceiro && B.pendenciasDoOrganizador && B.pendenciasDoOrganizador({ mensalidades: 1 }).length){
  t('mensalidade no resumo: atrasada soma no que está em aberto; paga ou no prazo só muda a legenda', ()=>{
    const fmt = (c)=> 'R$' + (c / 100).toFixed(2);
    assert.deepEqual(B.resumoFinanceiro({ mensal: { situacao: 'atrasado', valor: 8000, dia: 10 } }, fmt), { tom: 'alerta', valor: 'R$80.00', rotulo: 'mensalidade em aberto' });
    assert.deepEqual(B.resumoFinanceiro({ dividas: 1000, jogo: 1500, mensal: { situacao: 'atrasado', valor: 8000, dia: 10 } }, fmt), { tom: 'alerta', valor: 'R$105.00', rotulo: 'em aberto, com a mensalidade' });
    assert.deepEqual(B.resumoFinanceiro({ mensal: { situacao: 'pago', valor: 8000, dia: 10 } }, fmt), { tom: 'ok', valor: 'Em dia', rotulo: 'mensalidade paga' });
    assert.deepEqual(B.resumoFinanceiro({ mensal: { situacao: 'prazo', valor: 8000, dia: 10 } }, fmt), { tom: 'ok', valor: 'Em dia', rotulo: 'mensalidade vence dia 10' });
    // mensalista em dia que ainda tem dívida antiga continua vendo a dívida
    assert.equal(B.resumoFinanceiro({ dividas: 1000, mensal: { situacao: 'pago', valor: 8000, dia: 10 } }, fmt).rotulo, 'em aberto');
    // atrasada com valor zero (mensalidade ainda sem valor) não vira alerta
    assert.equal(B.resumoFinanceiro({ mensal: { situacao: 'atrasado', valor: 0, dia: 10 } }, fmt).tom, 'ok');
  });
  t('pendências do admin: mensalidades atrasadas aparecem, no singular e no plural', ()=>{
    assert.deepEqual(B.pendenciasDoOrganizador({ mensalidades: 1 }).map(x=> [x.id, x.texto]), [['mensalidades', '1 mensalista com a mensalidade atrasada']]);
    assert.equal(B.pendenciasDoOrganizador({ mensalidades: 3 })[0].texto, '3 mensalistas com a mensalidade atrasada');
    assert.deepEqual(B.pendenciasDoOrganizador({ mensalidades: 0 }), []);
  });
}

console.log(falhas ? `\n${falhas} teste(s) falharam` : '\ntodos passaram');
process.exit(falhas ? 1 : 0);
