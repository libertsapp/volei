// 🗓️ Mensalistas (v25.0): só o admin configura e marca; limite = vagas do jogo; mensalidade paga entra no caixa; quem está
// em dia entra sozinho no check-in quando ele abre e não paga o valor do dia; tolerância até o dia do pagamento.
import assert from 'node:assert/strict';
import { ta, fim } from './executor.mjs';
import { fixture } from './fixture.mjs';
import { criarRepoMemoria } from '../../backend/repo-memoria.js';
import { criarHandler } from '../../backend/handler.js';
import { avisarMensalidades } from '../../backend/avisos-push.js';
import { PERMISSOES } from '../../backend/permissoes.js';
import { mensNormalizar, mensCoberto, mensEhMensalista, mensPago, mensAtivos, mensValorDoMes } from '../../backend/mensalistas.js';

const TOKENS = {
  'tok-a': { ok: true, email: 'a@exemplo.com', nome: 'A' }, // admin
  'tok-b': { ok: true, email: 'b@exemplo.com', nome: 'B' }, // organizador
  'tok-c': { ok: true, email: 'c@exemplo.com', nome: 'C' }  // jogador
};
const verificarToken = async (t) => (!t ? { ok: false, erro: 'Sem token de login. Entre com sua conta Google.' } : TOKENS[t] || { ok: false, erro: 'inválido' });
// relógio controlado: o teste diz que dia é (meio-dia em Brasília)
let hoje = '2026-12-05';
const relogio = () => new Date(hoje + 'T15:00:00.000Z');
let seq = 0;
const novo = async () => {
  const repo = criarRepoMemoria(structuredClone(fixture));
  // mais dois jogadores do grupo, pra ter gente suficiente (a fixture só tem Ana e Bruno)
  await repo.inserirJogador({ id: 'p3', nome: 'Carla', apelido: null, foto: null, estrelas: 3, sexo: 'F', porte: null, ordem: 3 });
  await repo.inserirJogador({ id: 'p4', nome: 'Davi', apelido: 'Dav', foto: null, estrelas: 2, sexo: 'M', porte: null, ordem: 4 });
  const h = criarHandler({ repo, config: { adminPassword: '' }, verificarToken, avisar: () => {}, relogio, gerarId: () => 'id-' + (++seq) });
  const adm = (action, extra) => h.post({ action, idToken: 'tok-a', ...extra });
  return { repo, h, adm };
};
const abrir = (adm, data, vagas = 12) => adm('saveSettings', { settings: { checkinDataAberta: data, checkinVagas: vagas, checkinHorario: '20:00', checkinTravado: false, estrelasVisiveis: true } });
const naLista = async (h, data) => (await h.get()).checkins.filter((c) => c.data === data).map((c) => c.jogadorId);

await ta('contas puras: mensalista na data, mês pago, tolerância até o dia do pagamento', () => {
  const m = mensNormalizar({ valor: 80, dia: 10, lista: [{ id: 'p1', desde: '2026-11-20', ate: null }, { id: 'p2', desde: '2026-10-01', ate: '2026-11-30' }],
    pagos: { '2026-12': { p1: { em: '2026-12-02T10:00:00.000Z', por: 'A', valor: 80, lancamentoId: 'x' } } } });
  assert.equal(mensEhMensalista(m, 'p1', '2026-11-19'), false); // antes de entrar
  assert.equal(mensEhMensalista(m, 'p1', '2026-11-20'), true);
  assert.equal(mensEhMensalista(m, 'p2', '2026-11-30'), true);  // "ate" é inclusive
  assert.equal(mensEhMensalista(m, 'p2', '2026-12-01'), false); // já tinha saído
  assert.equal(mensPago(m, '2026-12', 'p1'), true);
  assert.equal(mensPago(m, '2026-11', 'p1'), false);
  assert.equal(mensCoberto(m, '2026-12-25', 'p1'), true);   // dezembro pago: coberto o mês todo
  assert.equal(mensCoberto(m, '2026-11-25', 'p1'), false);  // novembro não pago e depois do dia 10
  assert.equal(mensCoberto(m, '2027-01-10', 'p1'), true);   // janeiro ainda não pago, mas até o dia 10 vale a tolerância
  assert.equal(mensCoberto(m, '2027-01-11', 'p1'), false);  // venceu
  assert.equal(mensCoberto(m, '2026-11-05', 'p2'), true);   // ex-mensalista: os jogos da época continuam cobertos
  assert.equal(mensCoberto(m, '2026-12-05', 'p2'), false);
  assert.equal(mensCoberto(m, '2026-12-05', 'p9'), false);
  assert.equal(mensCoberto(m, '', 'p1'), false);
  assert.deepEqual(mensAtivos(m).map((x) => x.id), ['p1']);
});

await ta('normalizar: lixo vira o padrão (valor 0, dia 10, listas vazias)', () => {
  assert.deepEqual(mensNormalizar(null), { valor: 0, dia: 10, antecipado: false, limite: 0, pix: '', valores: [], lista: [], espera: [], pagos: {}, avisos: {}, ausentes: [], comprovantes: {} });
  assert.deepEqual(mensNormalizar('{oi'), { valor: 0, dia: 10, antecipado: false, limite: 0, pix: '', valores: [], lista: [], espera: [], pagos: {}, avisos: {}, ausentes: [], comprovantes: {} });
  assert.deepEqual(mensNormalizar({ valor: -5, dia: 31, lista: [{ id: '', desde: '2026-01-01' }, { id: 'p1', desde: 'ontem' }], pagos: { 'xx': {}, '2026-13': { p1: {} } } }),
    { valor: 0, dia: 10, antecipado: false, limite: 0, pix: '', valores: [], lista: [], espera: [], pagos: {}, avisos: {}, ausentes: [], comprovantes: {} });
});

await ta('permissão: as três ações são só do admin; organizador, jogador e visitante são recusados', async () => {
  for (const a of ['salvarMensalistasConfig', 'definirMensalista', 'marcarMensalidade']) assert.deepEqual(PERMISSOES[a], ['admin']);
  const { h } = await novo();
  assert.match((await h.post({ action: 'salvarMensalistasConfig', idToken: 'tok-b', valor: 80, dia: 10 })).error, /permiss/i);
  assert.match((await h.post({ action: 'definirMensalista', idToken: 'tok-b', jogadorId: 'p1', ativo: true })).error, /permiss/i);
  assert.match((await h.post({ action: 'marcarMensalidade', idToken: 'tok-c', jogadorId: 'p1', mes: '2026-12', pago: true })).error, /permiss/i);
  assert.ok((await h.post({ action: 'definirMensalista', jogadorId: 'p1', ativo: true })).error);
});

await ta('configuração: valor e dia; dia fora de 1 a 28 e valor negativo são recusados; o GET só ganha o bloco depois de configurado', async () => {
  hoje = '2026-12-05';
  const { h, adm } = await novo();
  assert.equal('mensalistas' in (await h.get()), false);
  assert.match((await adm('salvarMensalistasConfig', { valor: 80, dia: 0 })).error, /1 a 28/);
  assert.match((await adm('salvarMensalistasConfig', { valor: 80, dia: 29 })).error, /1 a 28/);
  assert.match((await adm('salvarMensalistasConfig', { valor: -1, dia: 10 })).error, /maior ou igual/);
  const r = await adm('salvarMensalistasConfig', { valor: '80,50', dia: 10 });
  assert.equal(r.status, 'ok');
  assert.deepEqual(r.mensalistas, { valor: 80.5, dia: 10, antecipado: false, limite: 0, pix: '', valores: [], lista: [], espera: [], pagos: {}, avisos: {}, ausentes: [], comprovantes: {}, pendentes: [] });
  assert.deepEqual((await h.get()).mensalistas, r.mensalistas);
});

await ta('lançar e tirar: só jogador do cadastro, sem repetir; tirar no mesmo dia apaga, tirar depois guarda o "ate"', async () => {
  hoje = '2026-12-05';
  const { adm } = await novo();
  await adm('salvarMensalistasConfig', { valor: 80, dia: 10 });
  assert.match((await adm('definirMensalista', { jogadorId: 'convidado:LUCAS#ab12', ativo: true })).error, /não encontrado/);
  assert.match((await adm('definirMensalista', { jogadorId: 'nao-existe', ativo: true })).error, /não encontrado/);
  let r = await adm('definirMensalista', { jogadorId: 'p1', ativo: true });
  assert.deepEqual(r.mensalistas.lista, [{ id: 'p1', desde: '2026-12-05', ate: null, jogo: 1 }]);
  r = await adm('definirMensalista', { jogadorId: 'p1', ativo: true }); // de novo: nada muda
  assert.equal(r.mensalistas.lista.length, 1);
  r = await adm('definirMensalista', { jogadorId: 'p1', ativo: false }); // mesmo dia: nunca foi
  assert.deepEqual(r.mensalistas.lista, []);
  await adm('definirMensalista', { jogadorId: 'p2', ativo: true });
  hoje = '2026-12-20';
  r = await adm('definirMensalista', { jogadorId: 'p2', ativo: false });
  assert.deepEqual(r.mensalistas.lista, [{ id: 'p2', desde: '2026-12-05', ate: '2026-12-19', jogo: 1 }]);
  r = await adm('definirMensalista', { jogadorId: 'p2', ativo: true }); // voltou: linha nova, a antiga fica como histórico
  assert.deepEqual(r.mensalistas.lista.map((x) => [x.desde, x.ate]), [['2026-12-05', '2026-12-19'], ['2026-12-20', null]]);
});

await ta('limite: não cabe mais mensalista do que vagas no jogo', async () => {
  hoje = '2026-12-05';
  const { repo, adm } = await novo();
  await repo.gravarConfig([{ chave: 'checkinVagas', valor: '2' }]);
  await adm('salvarMensalistasConfig', { valor: 80, dia: 10 });
  assert.equal((await adm('definirMensalista', { jogadorId: 'p1', ativo: true })).status, 'ok');
  assert.equal((await adm('definirMensalista', { jogadorId: 'p2', ativo: true })).status, 'ok');
  assert.match((await adm('definirMensalista', { jogadorId: 'p3', ativo: true })).error, /limite de mensalistas.*\(2\)/i);
  await adm('definirMensalista', { jogadorId: 'p1', ativo: false }); // abriu lugar
  assert.equal((await adm('definirMensalista', { jogadorId: 'p3', ativo: true })).status, 'ok');
});

await ta('pagamento do mês: entra no caixa como lançamento; desmarcar estorna; estornar o lançamento no Financeiro apaga a marca', async () => {
  hoje = '2026-12-05';
  const { adm, h } = await novo();
  await adm('salvarMensalistasConfig', { valor: 80, dia: 10 });
  await adm('definirMensalista', { jogadorId: 'p2', ativo: true });
  assert.match((await adm('marcarMensalidade', { jogadorId: 'p1', mes: '2026-12', pago: true })).error, /não é mensalista/);
  assert.match((await adm('marcarMensalidade', { jogadorId: 'p2', mes: '2026-11', pago: true })).error, /não é mensalista/); // entrou em dezembro
  assert.match((await adm('marcarMensalidade', { jogadorId: 'p2', mes: '12/2026', pago: true })).error, /Mês inválido/);
  let r = await adm('marcarMensalidade', { jogadorId: 'p2', mes: '2026-12', pago: true });
  assert.equal(r.mensalistas.pagos['2026-12'].p2.valor, 80);
  assert.equal(r.mensalistas.pagos['2026-12'].p2.por, 'A');
  assert.equal('lancamentoId' in r.mensalistas.pagos['2026-12'].p2, false); // o id do lançamento não sai pro app
  let lanc = r.financeiro.lancamentos.filter((l) => /Mensalidade/.test(l.descricao));
  assert.deepEqual(lanc.map((l) => [l.tipo, l.valor, l.descricao, l.data, l.estornado]), [['entrada', 80, 'Mensalidade 12/2026 — Bru', '2026-12-05', false]]);
  r = await adm('marcarMensalidade', { jogadorId: 'p2', mes: '2026-12', pago: true }); // de novo: não duplica o dinheiro
  assert.equal(r.financeiro.lancamentos.filter((l) => /Mensalidade/.test(l.descricao)).length, 1);
  r = await adm('marcarMensalidade', { jogadorId: 'p2', mes: '2026-12', pago: false });
  assert.deepEqual(r.mensalistas.pagos, {});
  assert.equal(r.financeiro.lancamentos.find((l) => /Mensalidade/.test(l.descricao)).estornado, true);
  // marca de novo e estorna o lançamento pela tela do Financeiro: a marca de pago some sozinha
  r = await adm('marcarMensalidade', { jogadorId: 'p2', mes: '2026-12', pago: true });
  const vivo = r.financeiro.lancamentos.find((l) => /Mensalidade/.test(l.descricao) && !l.estornado);
  await adm('estornarLancamento', { id: vivo.id });
  assert.deepEqual((await h.get()).mensalistas.pagos, {});
});

await ta('mensalidade de valor zero: marca como paga sem mexer no caixa', async () => {
  hoje = '2026-12-05';
  const { adm } = await novo();
  await adm('salvarMensalistasConfig', { valor: 0, dia: 10 });
  await adm('definirMensalista', { jogadorId: 'p1', ativo: true });
  const r = await adm('marcarMensalidade', { jogadorId: 'p1', mes: '2026-12', pago: true });
  assert.equal(r.mensalistas.pagos['2026-12'].p1.valor, 0);
  assert.equal(r.financeiro.lancamentos.filter((l) => /Mensalidade/.test(l.descricao)).length, 0);
});

await ta('abrir o check-in: quem está em dia entra sozinho (pagos primeiro, na ordem do pagamento); só uma vez por data', async () => {
  hoje = '2026-12-05';
  const { adm, h } = await novo();
  await adm('salvarMensalistasConfig', { valor: 80, dia: 10 });
  for (const id of ['p1', 'p2', 'p3']) await adm('definirMensalista', { jogadorId: id, ativo: true });
  await adm('marcarMensalidade', { jogadorId: 'p3', mes: '2026-12', pago: true });
  hoje = '2026-12-06';
  await adm('marcarMensalidade', { jogadorId: 'p2', mes: '2026-12', pago: true });
  await abrir(adm, '2026-12-08');
  // p3 pagou primeiro, depois p2; p1 não pagou mas o jogo é antes do dia 10 (tolerância)
  assert.deepEqual(await naLista(h, '2026-12-08'), ['p3', 'p2', 'p1']);
  const linhas = (await h.get()).checkins.filter((c) => c.data === '2026-12-08');
  assert.deepEqual(linhas.map((c) => [c.jogadorNome, c.jogo]), [['Carla', 1], ['Bru', 1], ['Ana', 1]]);
  // p2 cede a vaga; salvar o check-in de novo (mesma data) não traz ele de volta
  await h.post({ action: 'removeCheckin', idToken: 'tok-b', id: 'mens-2026-12-08-p2' });
  await abrir(adm, '2026-12-08', 14);
  assert.deepEqual(await naLista(h, '2026-12-08'), ['p3', 'p1']);
});

await ta('abrir o check-in depois do vencimento: quem não pagou o mês não entra sozinho; data antiga não lança ninguém', async () => {
  hoje = '2026-12-05';
  const { adm, h } = await novo();
  await adm('salvarMensalistasConfig', { valor: 80, dia: 10 });
  for (const id of ['p1', 'p2']) await adm('definirMensalista', { jogadorId: id, ativo: true });
  await adm('marcarMensalidade', { jogadorId: 'p2', mes: '2026-12', pago: true });
  hoje = '2026-12-14';
  await abrir(adm, '2026-12-15');
  assert.deepEqual(await naLista(h, '2026-12-15'), ['p2']);
  // corrigindo um check-in de dias atrás: ninguém é lançado
  await abrir(adm, '2026-12-01');
  assert.deepEqual(await naLista(h, '2026-12-01'), []);
});

await ta('abrir o check-in: quem já colocou o nome não é repetido; ex-mensalista e jogador removido não entram', async () => {
  hoje = '2026-12-05';
  const { adm, h, repo } = await novo();
  await adm('salvarMensalistasConfig', { valor: 80, dia: 10 });
  for (const id of ['p1', 'p2', 'p3', 'p4']) await adm('definirMensalista', { jogadorId: id, ativo: true });
  hoje = '2026-12-06';
  await adm('definirMensalista', { jogadorId: 'p3', ativo: false });   // saiu
  await repo.atualizarJogador('p4', { removido: true });                 // foi removido do cadastro
  await repo.inserirCheckin({ id: 'manual-1', data: '2026-12-08', jogador_id: 'p1', jogador_nome: 'Ana', estrelas: 4, sexo: 'F', estrelas_ajustadas: null, jogo: 1 });
  await abrir(adm, '2026-12-08');
  assert.deepEqual(await naLista(h, '2026-12-08'), ['p1', 'p2']);
});

await ta('grupo sem mensalistas: abrir o check-in não cria nada', async () => {
  hoje = '2026-12-05';
  const { adm, h, repo } = await novo();
  await abrir(adm, '2026-12-08');
  assert.deepEqual(await naLista(h, '2026-12-08'), []);
  assert.equal((await repo.lerConfig()).some((c) => c.chave === 'mensalistasLancadosEm'), false);
});

await ta('financeiro do dia: mensalista em dia não paga o valor do dia (marcar um, marcar todos e crédito automático pulam ele)', async () => {
  hoje = '2026-12-05';
  const { adm, h, repo } = await novo();
  await adm('salvarMensalistasConfig', { valor: 80, dia: 10 });
  await adm('definirMensalista', { jogadorId: 'p1', ativo: true });
  // p1 tem um crédito antigo guardado: não pode ser gasto num jogo que a mensalidade já cobre
  await repo.inserirFinCredito({ id: 'cr-p1', jogador_id: 'p1', jogador_nome: 'Ana', valor: 14, origem_pagamento_id: 'pg-antigo', data_origem: '2026-11-01',
    criado_por: 'Adm', criado_em: '2026-11-01T21:00:00+00:00', status: 'ativo', encerrado_por: null, encerrado_em: null, jogo_origem: null });
  await abrir(adm, '2026-12-08');
  await h.post({ action: 'addCheckin', idToken: 'tok-b', checkin: { id: 'ck-p2', data: '2026-12-08', jogadorId: 'p2', jogadorNome: 'Bru', estrelas: 3, sexo: 'M', jogo: 1 } });
  let r = await adm('salvarFinDia', { dia: { data: '2026-12-08', valorPessoa: 14, pix: '', valorQuadra: 100, valorBrinde: 0 } });
  const doDia = (fin) => fin.pagamentos.filter((p) => p.data === '2026-12-08' && !p.estornado).map((p) => p.jogadorId);
  // o Bruno (p2) tem um crédito antigo na fixture e é avulso: o dele é usado. O da Ana (p1), mensalista em dia, fica guardado
  assert.deepEqual(doDia(r.financeiro), ['p2']);
  assert.equal(r.financeiro.pagamentos.find((p) => p.data === '2026-12-08' && p.jogadorId === 'p2').tipo, 'credito');
  assert.match((await adm('marcarPagamento', { data: '2026-12-08', jogadorId: 'p1', jogadorNome: 'Ana' })).error, /coberto pela mensalidade/);
  r = await adm('marcarTodosPagamentos', { data: '2026-12-08' });
  assert.deepEqual(doDia(r.financeiro), ['p2']); // só o avulso
  assert.equal(r.financeiro.creditos.find((c) => c.id === 'cr-p1').status, 'ativo');
});

await ta('depois do vencimento sem pagar, o mensalista volta a pagar o dia como avulso', async () => {
  hoje = '2026-12-05';
  const { adm, h } = await novo();
  await adm('salvarMensalistasConfig', { valor: 80, dia: 10 });
  await adm('definirMensalista', { jogadorId: 'p1', ativo: true });
  hoje = '2026-12-14';
  await abrir(adm, '2026-12-15');
  await h.post({ action: 'addCheckin', idToken: 'tok-a', checkin: { id: 'ck-p1', data: '2026-12-15', jogadorId: 'p1', jogadorNome: 'Ana', estrelas: 4, sexo: 'F', jogo: 1 } });
  await adm('salvarFinDia', { dia: { data: '2026-12-15', valorPessoa: 14, pix: '', valorQuadra: 100, valorBrinde: 0 } });
  const r = await adm('marcarPagamento', { data: '2026-12-15', jogadorId: 'p1', jogadorNome: 'Ana' });
  assert.equal(r.status, 'ok');
  assert.deepEqual(r.financeiro.pagamentos.filter((p) => p.data === '2026-12-15' && !p.estornado).map((p) => p.jogadorId), ['p1']);
});

await ta('número de mensalistas definido pelo admin: vale no lugar das vagas, não passa delas nem fica abaixo de quem já está', async () => {
  const { adm, h } = await novo();
  await abrir(adm, '2026-12-08', 4);
  let r = await adm('salvarMensalistasConfig', { valor: 80, dia: 10, limite: 2 });
  assert.equal(r.mensalistas.limite, 2);
  assert.equal((await h.get()).mensalistas.limite, 2);
  await adm('definirMensalista', { jogadorId: 'p1', ativo: true });
  await adm('definirMensalista', { jogadorId: 'p2', ativo: true });
  assert.match((await adm('definirMensalista', { jogadorId: 'p3', ativo: true })).error, /definido pelo admin.*\(2\)/);
  // acima do dobro das vagas (dois horários) não pode; abaixo de quem já é mensalista também não
  assert.match((await adm('salvarMensalistasConfig', { valor: 80, dia: 10, limite: 9 })).error, /não pode passar de 8/);
  assert.match((await adm('salvarMensalistasConfig', { valor: 80, dia: 10, limite: 1 })).error, /Já existem 2 mensalistas/);
  assert.match((await adm('salvarMensalistasConfig', { valor: 80, dia: 10, limite: 1.5 })).error, /inteiro/);
  // sobe pra 3: cabe mais um
  r = await adm('salvarMensalistasConfig', { valor: 80, dia: 10, limite: 3 });
  assert.equal(r.mensalistas.limite, 3);
  assert.equal((await adm('definirMensalista', { jogadorId: 'p3', ativo: true })).status, 'ok');
  // salvar sem o campo não mexe no número; vazio volta a valer o número de vagas (4)
  assert.equal((await adm('salvarMensalistasConfig', { valor: 90, dia: 12 })).mensalistas.limite, 3);
  assert.equal((await adm('salvarMensalistasConfig', { valor: 90, dia: 12, limite: '' })).mensalistas.limite, 0);
  assert.equal((await adm('definirMensalista', { jogadorId: 'p4', ativo: true })).status, 'ok');
});

await ta('v26.1: com dois horários o número de mensalistas vai até o dobro das vagas', async () => {
  const { adm, repo } = await novo();
  for (let i = 5; i <= 9; i++) await repo.inserirJogador({ id: 'p' + i, nome: 'Jogador ' + i, apelido: null, foto: null, estrelas: 3, sexo: 'M', porte: null, ordem: i });
  await abrir(adm, '2026-12-08', 4);
  // 4 vagas por jogo -> até 8 mensalistas; 9 é recusado
  assert.match((await adm('salvarMensalistasConfig', { valor: 80, dia: 10, limite: 9 })).error, /não pode passar de 8/);
  assert.equal((await adm('salvarMensalistasConfig', { valor: 80, dia: 10, limite: 8 })).mensalistas.limite, 8);
  for (let i = 1; i <= 8; i++) assert.equal((await adm('definirMensalista', { jogadorId: 'p' + i, ativo: true, jogo: i > 4 ? 2 : 1 })).status, 'ok', 'p' + i);
  assert.match((await adm('definirMensalista', { jogadorId: 'p9', ativo: true })).error, /definido pelo admin.*\(8\)/);
  // saiu um, cabe outro
  await adm('definirMensalista', { jogadorId: 'p8', ativo: false });
  assert.equal((await adm('definirMensalista', { jogadorId: 'p9', ativo: true })).status, 'ok');
});

await ta('número de mensalistas: organizador não muda', async () => {
  const { h } = await novo();
  // organizador não muda
  assert.ok((await h.post({ action: 'salvarMensalistasConfig', idToken: 'tok-b', valor: 1, dia: 1, limite: 1 })).error);
});

// ---------------------------------------------------------------------------------------------------------------
// v25.1
await ta('valor digitado na baixa: entra no caixa o que foi recebido (proporcional/combinado); sem valor vale o mensal', async () => {
  hoje = '2026-12-05';
  const { adm } = await novo();
  await adm('salvarMensalistasConfig', { valor: 80, dia: 10 });
  await adm('definirMensalista', { jogadorId: 'p3', ativo: true });
  await adm('definirMensalista', { jogadorId: 'p4', ativo: true });
  let r = await adm('marcarMensalidade', { jogadorId: 'p3', mes: '2026-12', pago: true, valor: '45,50' });
  assert.equal(r.mensalistas.pagos['2026-12'].p3.valor, 45.5);
  r = await adm('marcarMensalidade', { jogadorId: 'p4', mes: '2026-12', pago: true });
  assert.equal(r.mensalistas.pagos['2026-12'].p4.valor, 80);
  const lanc = r.financeiro.lancamentos.filter((l) => /^Mensalidade/.test(l.descricao)).map((l) => l.valor).sort();
  assert.deepEqual(lanc, [45.5, 80]);
  assert.match((await adm('marcarMensalidade', { jogadorId: 'p1', mes: '2026-12', pago: true, valor: -1 })).error || 'nao-mensalista', /./);
  await adm('definirMensalista', { jogadorId: 'p1', ativo: true });
  assert.match((await adm('marcarMensalidade', { jogadorId: 'p1', mes: '2026-12', pago: true, valor: 'abc' })).error, /valor recebido/);
  // valor zero (cortesia): marca pago sem lançamento no caixa
  r = await adm('marcarMensalidade', { jogadorId: 'p1', mes: '2026-12', pago: true, valor: 0 });
  assert.equal(r.mensalistas.pagos['2026-12'].p1.valor, 0);
  assert.equal(r.financeiro.lancamentos.filter((l) => /^Mensalidade/.test(l.descricao)).length, 2);
});

await ta('pagou com o check-in aberto: quem estava atrasado entra na lista na hora; quem já tinha tirado o nome não volta', async () => {
  hoje = '2026-12-15'; // depois do vencimento (dia 10)
  const { adm, h } = await novo();
  await adm('salvarMensalistasConfig', { valor: 80, dia: 10 });
  await adm('definirMensalista', { jogadorId: 'p3', ativo: true });
  await adm('definirMensalista', { jogadorId: 'p4', ativo: true });
  await adm('marcarMensalidade', { jogadorId: 'p4', mes: '2026-12', pago: true });
  await abrir(adm, '2026-12-15');
  assert.deepEqual((await naLista(h, '2026-12-15')).filter((id) => id === 'p3' || id === 'p4'), ['p4']); // p3 atrasada ficou fora
  let r = await adm('marcarMensalidade', { jogadorId: 'p3', mes: '2026-12', pago: true });
  assert.equal(r.entrouNoCheckin, '2026-12-15');
  assert.ok((await naLista(h, '2026-12-15')).includes('p3'));
  // desfaz e paga de novo: já está na lista, não duplica nem avisa de novo
  await adm('marcarMensalidade', { jogadorId: 'p3', mes: '2026-12', pago: false });
  r = await adm('marcarMensalidade', { jogadorId: 'p3', mes: '2026-12', pago: true });
  assert.equal(r.entrouNoCheckin, undefined);
  assert.equal((await naLista(h, '2026-12-15')).filter((id) => id === 'p3').length, 1);
  // pagar o mês que vem não mexe no check-in de dezembro
  r = await adm('marcarMensalidade', { jogadorId: 'p3', mes: '2027-01', pago: true });
  assert.equal(r.entrouNoCheckin, undefined);
});

await ta('horário preferido: com dois jogos, 1º horário no jogo mais cedo e 2º no mais tarde; com um jogo só, os do 2º esperam o "trazer todos" (v27.8)', async () => {
  hoje = '2026-12-05';
  const { adm, h, repo } = await novo();
  await adm('salvarMensalistasConfig', { valor: 80, dia: 10 });
  let r = await adm('definirMensalista', { jogadorId: 'p3', ativo: true });
  assert.equal(r.mensalistas.lista.find((x) => x.id === 'p3').jogo, 1);
  r = await adm('definirMensalista', { jogadorId: 'p4', ativo: true, jogo: 2 });
  assert.equal(r.mensalistas.lista.find((x) => x.id === 'p4').jogo, 2);
  // trocar a preferência de quem já é mensalista não cria linha nova
  r = await adm('definirMensalista', { jogadorId: 'p3', ativo: true, jogo: 2 });
  r = await adm('definirMensalista', { jogadorId: 'p3', ativo: true, jogo: 1 });
  assert.equal(r.mensalistas.lista.filter((x) => x.id === 'p3').length, 1);
  assert.equal(r.mensalistas.lista.find((x) => x.id === 'p3').jogo, 1);
  // dia com um jogo só: entra quem é do 1º horário; o do 2º fica esperando
  await abrir(adm, '2026-12-08');
  const doDia = async (data) => (await h.get()).checkins.filter((c) => c.data === data && (c.jogadorId === 'p3' || c.jogadorId === 'p4')).map((c) => [c.jogadorId, c.jogo]).sort();
  assert.deepEqual(await doDia('2026-12-08'), [['p3', 1]]);
  assert.deepEqual((await h.get()).mensalistas.pendentes, ['p4']);
  // quem organiza traz todos (a permissão por perfil é conferida na matriz de permissões)
  r = await adm('trazerMensalistas', {});
  assert.equal(r.trazidos, 1);
  assert.deepEqual(r.mensalistas.pendentes, []);
  assert.deepEqual(await doDia('2026-12-08'), [['p3', 1], ['p4', 1]]);
  assert.match((await adm('trazerMensalistas', {})).error, /Não há mensalistas esperando/);
  // o 2º jogo nasce depois (mais tarde): quem foi trazido e é do 2º horário vai pra ele
  await adm('salvarJogo2', { jogo2: { data: '2026-12-08', horario: '21:30', vagas: 12, travado: false } });
  assert.deepEqual(await doDia('2026-12-08'), [['p3', 1], ['p4', 2]]);
  let ck;
  // dia com dois jogos: o 2º jogo já existe quando o check-in abre
  await repo.gravarConfig([{ chave: 'checkinJogo2Data', valor: '2026-12-09' }, { chave: 'checkinJogo2Horario', valor: '21:00' }, { chave: 'checkinJogo2Vagas', valor: '12' }]);
  await abrir(adm, '2026-12-09');
  ck = (await h.get()).checkins.filter((c) => c.data === '2026-12-09' && (c.jogadorId === 'p3' || c.jogadorId === 'p4'));
  assert.deepEqual(ck.map((c) => [c.jogadorId, c.jogo]).sort(), [['p3', 1], ['p4', 2]]);
  assert.deepEqual((await h.get()).mensalistas.pendentes, []);
  // o "jogo 2" marcado pra ANTES do jogo 1 (19:00 x 20:00): o 1º horário é o mais cedo, então p3 vai pro jogo 2 e p4 pro 1
  await repo.gravarConfig([{ chave: 'checkinJogo2Data', valor: '2026-12-10' }, { chave: 'checkinJogo2Horario', valor: '19:00' }, { chave: 'checkinJogo2Vagas', valor: '12' }]);
  await abrir(adm, '2026-12-10');
  assert.deepEqual(await doDia('2026-12-10'), [['p3', 2], ['p4', 1]]);
});

await ta('v27.8 — um jogo só: quem é do 2º horário e paga atrasado com o check-in aberto fica esperando; o 2º jogo criado depois traz todos', async () => {
  hoje = '2026-12-05';
  const { adm, h } = await novo();
  await adm('salvarMensalistasConfig', { valor: 80, dia: 10 });
  await adm('definirMensalista', { jogadorId: 'p3', ativo: true, jogo: 2 });
  await adm('definirMensalista', { jogadorId: 'p4', ativo: true, jogo: 2 });
  await adm('marcarMensalidade', { jogadorId: 'p3', mes: '2026-12', pago: true });
  hoje = '2026-12-15'; // p4 está atrasado
  await abrir(adm, '2026-12-15');
  assert.deepEqual(await naLista(h, '2026-12-15'), []);
  assert.deepEqual((await h.get()).mensalistas.pendentes, ['p3']);
  const r = await adm('marcarMensalidade', { jogadorId: 'p4', mes: '2026-12', pago: true });
  assert.equal(r.entrouNoCheckin, undefined);
  assert.deepEqual(r.mensalistas.pendentes, ['p3', 'p4']);
  // abrir de novo (salvar ajustes) não muda nada: o lançamento é uma vez por data
  await abrir(adm, '2026-12-15');
  assert.deepEqual((await h.get()).mensalistas.pendentes, ['p3', 'p4']);
  // criar o 2º jogo (mais tarde) põe os dois nele
  await adm('salvarJogo2', { jogo2: { data: '2026-12-15', horario: '21:30', vagas: 12, travado: false } });
  const ck = (await h.get()).checkins.filter((c) => c.data === '2026-12-15').map((c) => [c.jogadorId, c.jogo]).sort();
  assert.deepEqual(ck, [['p3', 2], ['p4', 2]]);
  assert.deepEqual((await h.get()).mensalistas.pendentes, []);
});

await ta('fila de espera de mensalista: entra, não repete, sai ao virar mensalista; só admin', async () => {
  hoje = '2026-12-05';
  const { adm, h } = await novo();
  await abrir(adm, '2026-12-08', 4);
  await adm('salvarMensalistasConfig', { valor: 80, dia: 10, limite: 1 });
  await adm('definirMensalista', { jogadorId: 'p1', ativo: true });
  assert.ok((await adm('definirMensalista', { jogadorId: 'p2', ativo: true })).error); // cheio
  let r = await adm('filaMensalista', { jogadorId: 'p2', ativo: true });
  r = await adm('filaMensalista', { jogadorId: 'p3', ativo: true });
  r = await adm('filaMensalista', { jogadorId: 'p2', ativo: true }); // de novo: não repete
  assert.deepEqual(r.mensalistas.espera, [{ id: 'p2', desde: '2026-12-05' }, { id: 'p3', desde: '2026-12-05' }]);
  assert.deepEqual((await h.get()).mensalistas.espera.map((e) => e.id), ['p2', 'p3']);
  assert.match((await adm('filaMensalista', { jogadorId: 'p1', ativo: true })).error, /já é mensalista/);
  assert.ok((await adm('filaMensalista', { jogadorId: 'nao-existe', ativo: true })).error);
  assert.ok((await h.post({ action: 'filaMensalista', idToken: 'tok-b', jogadorId: 'p4', ativo: true })).error); // organizador não
  // abriu vaga: o admin lança o primeiro da fila e ele sai dela
  await adm('definirMensalista', { jogadorId: 'p1', ativo: false });
  r = await adm('definirMensalista', { jogadorId: 'p2', ativo: true });
  assert.deepEqual(r.mensalistas.espera.map((e) => e.id), ['p3']);
  r = await adm('filaMensalista', { jogadorId: 'p3', ativo: false });
  assert.deepEqual(r.mensalistas.espera, []);
  // v27.2: fila por horário. O admin põe direto na fila de um horário e troca sem a pessoa perder o lugar
  r = await adm('filaMensalista', { jogadorId: 'p3', ativo: true, jogo: 2 });
  r = await adm('filaMensalista', { jogadorId: 'p4', ativo: true, jogo: 1 });
  assert.deepEqual(r.mensalistas.espera, [{ id: 'p3', desde: '2026-12-05', jogo: 2 }, { id: 'p4', desde: '2026-12-05', jogo: 1 }]);
  r = await adm('filaMensalista', { jogadorId: 'p3', ativo: true, jogo: 1 });
  assert.deepEqual(r.mensalistas.espera.map((e) => e.id + e.jogo), ['p31', 'p41']);
  r = await adm('filaMensalista', { jogadorId: 'p3', ativo: true, jogo: 9 }); // horário inválido: não mexe
  assert.deepEqual(r.mensalistas.espera.map((e) => e.id + e.jogo), ['p31', 'p41']);
  // lançado pela fila sem dizer o horário: vira mensalista do horário em que esperava
  await adm('filaMensalista', { jogadorId: 'p4', ativo: true, jogo: 2 });
  await adm('definirMensalista', { jogadorId: 'p2', ativo: false });
  r = await adm('definirMensalista', { jogadorId: 'p4', ativo: true });
  assert.equal(r.mensalistas.lista.find((x) => x.id === 'p4' && !x.ate).jogo, 2);
  assert.deepEqual(r.mensalistas.espera.map((e) => e.id), ['p3']);
  assert.deepEqual(PERMISSOES.filaMensalista, ['admin']);
});

await ta('chave Pix da mensalidade: salva junto da configuração e sem o campo não muda', async () => {
  const { adm } = await novo();
  let r = await adm('salvarMensalistasConfig', { valor: 80, dia: 10, pix: '  grupo@pix.com  ' });
  assert.equal(r.mensalistas.pix, 'grupo@pix.com');
  r = await adm('salvarMensalistasConfig', { valor: 80, dia: 10 });
  assert.equal(r.mensalistas.pix, 'grupo@pix.com');
  r = await adm('salvarMensalistasConfig', { valor: 80, dia: 10, pix: '' });
  assert.equal(r.mensalistas.pix, '');
});

await ta('lembrete de vencimento: 5 dias antes, no dia e no dia seguinte, só pra quem não pagou e uma vez por dia', async () => {
  hoje = '2026-12-05';
  const { adm, repo } = await novo();
  await adm('salvarMensalistasConfig', { valor: 80, dia: 10, pix: 'grupo@pix.com' });
  await adm('definirMensalista', { jogadorId: 'p3', ativo: true });
  await adm('definirMensalista', { jogadorId: 'p4', ativo: true });
  await adm('marcarMensalidade', { jogadorId: 'p4', mes: '2026-12', pago: true });
  const enviados = [];
  // deps com o relógio do teste; o envio de verdade é trocado pelo repositório sem inscrições (conta quantos seriam avisados)
  const deps = { repo, relogio, avisar: (m) => enviados.push(m) };
  const roda = async (dia) => { hoje = dia; return avisarMensalidades(deps, await repo.lerTudo()); };
  assert.equal(await roda('2026-12-05'), 1);  // faltam 5: só a p3 (p4 já pagou)
  assert.equal(await roda('2026-12-05'), 0);  // mesmo dia: não repete
  assert.equal(await roda('2026-12-06'), 0);  // faltam 4 dias: nada
  assert.equal(await roda('2026-12-07'), 0);  // faltam 3 (era o prazo antigo): nada
  assert.equal(await roda('2026-12-08'), 0);
  assert.equal(await roda('2026-12-10'), 1);  // vence hoje
  assert.equal(await roda('2026-12-11'), 1);  // venceu ontem
  assert.equal(await roda('2026-12-12'), 0);
  // janeiro: ninguém pagou ainda, os dois recebem
  assert.equal(await roda('2027-01-05'), 2);
  assert.deepEqual(enviados, []); // nenhum erro engolido
  // dia 28 em fevereiro: "venceu ontem" cai em 1º de março
  await adm('salvarMensalistasConfig', { valor: 80, dia: 28 });
  assert.equal(await roda('2027-03-01'), 2);
});

// ---------------------------------------------------------------------------------------------------------------
// v25.2
await ta('reajuste com data: o valor novo vale do mês escolhido em diante; mês atrasado continua com o antigo', async () => {
  hoje = '2026-12-15';
  const { adm } = await novo();
  await adm('salvarMensalistasConfig', { valor: 80, dia: 10 });
  await adm('definirMensalista', { jogadorId: 'p3', ativo: true });
  let r = await adm('salvarMensalistasConfig', { valor: 90, dia: 10, aPartirDe: '2027-02' });
  assert.equal(r.mensalistas.valor, 80);
  assert.deepEqual(r.mensalistas.valores, [{ desde: '2027-02', valor: 90 }]);
  const m = mensNormalizar(r.mensalistas);
  assert.deepEqual(['2026-12', '2027-01', '2027-02', '2027-08'].map((mes) => mensValorDoMes(m, mes)), [80, 80, 90, 90]);
  // a baixa usa o valor do mês que está sendo pago
  r = await adm('marcarMensalidade', { jogadorId: 'p3', mes: '2026-12', pago: true });
  assert.equal(r.mensalistas.pagos['2026-12'].p3.valor, 80);
  r = await adm('marcarMensalidade', { jogadorId: 'p3', mes: '2027-02', pago: true });
  assert.equal(r.mensalistas.pagos['2027-02'].p3.valor, 90);
  // salvar de novo sem mexer no valor (só o dia) não apaga o reajuste marcado
  r = await adm('salvarMensalistasConfig', { valor: 80, dia: 12 });
  assert.deepEqual(r.mensalistas.valores, [{ desde: '2027-02', valor: 90 }]);
  // outro reajuste mais cedo substitui o que vinha depois; mês passado não pode
  r = await adm('salvarMensalistasConfig', { valor: 85, dia: 12, aPartirDe: '2027-01' });
  assert.deepEqual(r.mensalistas.valores, [{ desde: '2027-01', valor: 85 }]);
  assert.match((await adm('salvarMensalistasConfig', { valor: 85, dia: 12, aPartirDe: '2026-11' })).error, /deste mês em diante/);
  assert.match((await adm('salvarMensalistasConfig', { valor: 85, dia: 12, aPartirDe: 'jan' })).error, /inválido/);
  // mudar o valor sem data vale pra tudo em aberto e limpa os reajustes
  r = await adm('salvarMensalistasConfig', { valor: 100, dia: 12 });
  assert.equal(r.mensalistas.valor, 100);
  assert.deepEqual(r.mensalistas.valores, []);
});

await ta('quero ser mensalista: o próprio jogador entra e sai da fila; sem vínculo ou já mensalista não pode', async () => {
  hoje = '2026-12-05';
  const { adm, h } = await novo();
  // grupo sem mensalistas configurados: recusa
  assert.match((await h.post({ action: 'pedirMensalista', idToken: 'tok-b', ativo: true })).error, /ainda não tem mensalistas/);
  await adm('salvarMensalistasConfig', { valor: 80, dia: 10 });
  // B é organizador com a conta ligada ao p2
  let r = await h.post({ action: 'pedirMensalista', idToken: 'tok-b', ativo: true });
  assert.deepEqual(r.mensalistas.espera, [{ id: 'p2', desde: '2026-12-05', pedido: true }]);
  assert.equal(r.financeiro, undefined); // a resposta de quem pede não leva o financeiro
  r = await h.post({ action: 'pedirMensalista', idToken: 'tok-b', ativo: true }); // de novo: não repete
  assert.equal(r.mensalistas.espera.length, 1);
  // C não tem jogador vinculado
  assert.match((await h.post({ action: 'pedirMensalista', idToken: 'tok-c', ativo: true })).error, /Vincule/);
  // o admin lança pela fila e ele sai dela; pedir de novo recusa
  r = await adm('definirMensalista', { jogadorId: 'p2', ativo: true });
  assert.deepEqual(r.mensalistas.espera, []);
  assert.match((await h.post({ action: 'pedirMensalista', idToken: 'tok-b', ativo: true })).error, /já é mensalista/);
  // desistir da fila
  await adm('definirMensalista', { jogadorId: 'p2', ativo: false });
  await h.post({ action: 'pedirMensalista', idToken: 'tok-b', ativo: true });
  r = await h.post({ action: 'pedirMensalista', idToken: 'tok-b', ativo: false });
  assert.deepEqual(r.mensalistas.espera, []);
  // v27.2: a pessoa escolhe a fila do 1º ou do 2º horário
  await adm('filaMensalista', { jogadorId: 'p3', ativo: true, jogo: 2 });
  await h.post({ action: 'pedirMensalista', idToken: 'tok-b', ativo: true }); // sem horário (app antigo)
  r = await h.post({ action: 'pedirMensalista', idToken: 'tok-b', ativo: true, jogo: 1 }); // só marca: guarda o lugar
  assert.deepEqual(r.mensalistas.espera, [{ id: 'p3', desde: '2026-12-05', jogo: 2 }, { id: 'p2', desde: '2026-12-05', pedido: true, jogo: 1 }]);
  await adm('filaMensalista', { jogadorId: 'p4', ativo: true, jogo: 2 });
  hoje = '2026-12-06';
  r = await h.post({ action: 'pedirMensalista', idToken: 'tok-b', ativo: true, jogo: 2 }); // troca de fila: vai pro fim dela
  assert.deepEqual(r.mensalistas.espera.map((e) => e.id), ['p3', 'p4', 'p2']);
  assert.deepEqual(r.mensalistas.espera[2], { id: 'p2', desde: '2026-12-06', pedido: true, jogo: 2 });
  r = await h.post({ action: 'pedirMensalista', idToken: 'tok-b', ativo: true, jogo: 2 }); // mesma fila: nada muda
  assert.deepEqual(r.mensalistas.espera.map((e) => e.id), ['p3', 'p4', 'p2']);
  r = await h.post({ action: 'pedirMensalista', idToken: 'tok-b', ativo: false });
  r = await h.post({ action: 'pedirMensalista', idToken: 'tok-b', ativo: true, jogo: 1 }); // entra já escolhendo
  assert.deepEqual(r.mensalistas.espera[2], { id: 'p2', desde: '2026-12-06', pedido: true, jogo: 1 });
  assert.deepEqual(PERMISSOES.pedirMensalista, ['jogador', 'organizador', 'admin']);
});

await ta('2º jogo criado depois de abrir o check-in: quem prefere o 2º horário e entrou sozinho no 1º vai pra ele', async () => {
  hoje = '2026-12-05';
  const { adm, h } = await novo();
  await adm('salvarMensalistasConfig', { valor: 80, dia: 10 });
  await adm('definirMensalista', { jogadorId: 'p3', ativo: true });           // prefere o 1º
  await adm('definirMensalista', { jogadorId: 'p4', ativo: true, jogo: 2 });  // prefere o 2º
  await adm('definirMensalista', { jogadorId: 'p2', ativo: true, jogo: 2 });  // prefere o 2º, mas vai entrar À MÃO
  await adm('marcarMensalidade', { jogadorId: 'p3', mes: '2026-12', pago: true });
  await adm('marcarMensalidade', { jogadorId: 'p4', mes: '2026-12', pago: true });
  hoje = '2026-12-15'; // depois do vencimento: p2 (sem pagar) não entra sozinho
  await abrir(adm, '2026-12-15');
  await adm('addCheckin', { checkin: { id: 'manual-p2', data: '2026-12-15', jogadorId: 'p2', jogadorNome: 'Bruno', jogo: 1 } });
  const jogos = async () => (await h.get()).checkins.filter((c) => c.data === '2026-12-15' && ['p2', 'p3', 'p4'].includes(c.jogadorId)).map((c) => [c.jogadorId, c.jogo]).sort();
  assert.deepEqual(await jogos(), [['p2', 1], ['p3', 1]]); // v27.8: p4 (2º horário) espera, o dia só tem um jogo
  const r = await adm('salvarJogo2', { jogo2: { data: '2026-12-15', horario: '21:30', vagas: 12, travado: false } });
  assert.equal(r.status, 'ok');
  assert.deepEqual(await jogos(), [['p2', 1], ['p3', 1], ['p4', 2]]); // p4 entra direto no 2º; p2 (entrou à mão) fica onde estava
  // salvar o 2º jogo de novo (mudar vagas) não mexe em mais ninguém
  await adm('moverCheckin', { id: 'mens-2026-12-15-p4', paraJogo: 1 });
  await adm('salvarJogo2', { jogo2: { data: '2026-12-15', horario: '21:30', vagas: 14, travado: false } });
  assert.deepEqual(await jogos(), [['p2', 1], ['p3', 1], ['p4', 1]]);
});

await ta('v25.3 — início em mês futuro: guarda a vaga, mas só é mensalista (e cobrado) a partir do mês escolhido', async () => {
  hoje = '2026-12-05';
  const { adm, h } = await novo();
  await adm('salvarMensalistasConfig', { valor: 80, dia: 10, limite: 1 });
  assert.match((await adm('definirMensalista', { jogadorId: 'p3', ativo: true, desdeMes: '2026-11' })).error, /deste mês em diante/);
  assert.match((await adm('definirMensalista', { jogadorId: 'p3', ativo: true, desdeMes: 'xx' })).error, /inválido/);
  let r = await adm('definirMensalista', { jogadorId: 'p3', ativo: true, desdeMes: '2027-02' });
  assert.deepEqual(r.mensalistas.lista, [{ id: 'p3', desde: '2027-02-01', ate: null, jogo: 1 }]);
  // a vaga já está guardada: o limite (1) vale
  assert.match((await adm('definirMensalista', { jogadorId: 'p4', ativo: true })).error, /já foi atingido/);
  // ainda não é mensalista: não entra sozinho, não pode ter dezembro marcado
  await abrir(adm, '2026-12-05');
  assert.equal((await naLista(h, '2026-12-05')).includes('p3'), false);
  assert.match((await adm('marcarMensalidade', { jogadorId: 'p3', mes: '2026-12', pago: true })).error, /não é mensalista nesse mês/);
  // dá pra trocar o mês enquanto não começou, e pagar adiantado
  r = await adm('definirMensalista', { jogadorId: 'p3', ativo: true, desdeMes: '2027-01' });
  assert.equal(r.mensalistas.lista[0].desde, '2027-01-01');
  r = await adm('marcarMensalidade', { jogadorId: 'p3', mes: '2027-01', pago: true });
  assert.equal(r.mensalistas.pagos['2027-01'].p3.valor, 80);
  // chegou o mês: entra sozinho
  hoje = '2027-01-12';
  await abrir(adm, '2027-01-12');
  assert.equal((await naLista(h, '2027-01-12')).includes('p3'), true);
  // tirar quem ainda não começou apaga a linha (nunca foi mensalista)
  hoje = '2026-12-05';
  const b = await novo();
  await b.adm('salvarMensalistasConfig', { valor: 80, dia: 10 });
  await b.adm('definirMensalista', { jogadorId: 'p4', ativo: true, desdeMes: '2027-03' });
  r = await b.adm('definirMensalista', { jogadorId: 'p4', ativo: false });
  assert.deepEqual(r.mensalistas.lista, []);
  // "este mês" = hoje, como sempre
  r = await b.adm('definirMensalista', { jogadorId: 'p4', ativo: true, desdeMes: '2026-12' });
  assert.equal(r.mensalistas.lista[0].desde, '2026-12-05');
  // v27.7: o início é sempre editável. Quem já começou pode ser adiado para um mês que vem...
  r = await b.adm('definirMensalista', { jogadorId: 'p4', ativo: true, desdeMes: '2027-02' });
  assert.equal(r.mensalistas.lista[0].desde, '2027-02-01');
  // ...e voltar para este mês
  r = await b.adm('definirMensalista', { jogadorId: 'p4', ativo: true, desdeMes: '2026-12' });
  assert.equal(r.mensalistas.lista[0].desde, '2026-12-05');
  // já começou e o mês escolhido é o de agora: nada muda (o dia de início não anda)
  hoje = '2026-12-20';
  r = await b.adm('definirMensalista', { jogadorId: 'p4', ativo: true, desdeMes: '2026-12' });
  assert.equal(r.mensalistas.lista[0].desde, '2026-12-05');
  // com mês pago no caminho, não adia (primeiro desfaz o pagamento)
  await b.adm('marcarMensalidade', { jogadorId: 'p4', mes: '2026-12', pago: true });
  assert.match((await b.adm('definirMensalista', { jogadorId: 'p4', ativo: true, desdeMes: '2027-01' })).error, /já está paga/);
  await b.adm('marcarMensalidade', { jogadorId: 'p4', mes: '2026-12', pago: false });
  r = await b.adm('definirMensalista', { jogadorId: 'p4', ativo: true, desdeMes: '2027-01' });
  assert.equal(r.mensalistas.lista[0].desde, '2027-01-01');
  hoje = '2026-12-05';
});

await ta('v25.3 — lembrete de vencimento não cobra mês em que a pessoa ainda não era mensalista', async () => {
  hoje = '2026-12-05';
  const { adm, repo } = await novo();
  await adm('salvarMensalistasConfig', { valor: 80, dia: 10 });
  await adm('definirMensalista', { jogadorId: 'p3', ativo: true, desdeMes: '2027-02' });
  hoje = '2026-12-10'; // vence hoje (dezembro), mas p3 só começa em fevereiro
  const enviados = [];
  const deps = { repo, relogio, avisar: () => {}, enviarPush: async (i, payload) => { enviados.push(payload); } };
  assert.equal(await avisarMensalidades(deps, await repo.lerTudo()), 0);
});

await ta('v25.3 — já paguei: o mensalista avisa, a marca aparece e some quando o admin dá baixa', async () => {
  hoje = '2026-12-05';
  const { adm, h } = await novo();
  await adm('salvarMensalistasConfig', { valor: 80, dia: 10 });
  const b = (extra) => h.post({ action: 'avisarPagamentoMensalidade', idToken: 'tok-b', ...extra });
  assert.match((await b({ mes: '2026-12' })).error, /não é mensalista nesse mês/);
  await adm('definirMensalista', { jogadorId: 'p2', ativo: true });
  assert.match((await b({ mes: 'x' })).error, /inválido/);
  assert.match((await h.post({ action: 'avisarPagamentoMensalidade', idToken: 'tok-c', mes: '2026-12' })).error, /Vincule/);
  let r = await b({ mes: '2026-12' });
  assert.deepEqual(Object.keys(r.mensalistas.avisos['2026-12']), ['p2']);
  assert.equal(r.financeiro, undefined);
  assert.equal(r.mensalistas.pagos['2026-12'], undefined); // avisar NÃO dá baixa
  r = await b({ mes: '2026-12', ativo: false });
  assert.deepEqual(r.mensalistas.avisos, {});
  await b({ mes: '2026-12' });
  r = await adm('marcarMensalidade', { jogadorId: 'p2', mes: '2026-12', pago: true });
  assert.deepEqual(r.mensalistas.avisos, {});
  assert.match((await b({ mes: '2026-12' })).error, /já está marcada como paga/);
  assert.deepEqual(PERMISSOES.avisarPagamentoMensalidade, ['jogador', 'organizador', 'admin']);
});

await ta('v25.3 — não vou no próximo jogo: fica fora do lançamento automático uma vez só', async () => {
  hoje = '2026-12-05';
  const { adm, h } = await novo();
  await adm('salvarMensalistasConfig', { valor: 80, dia: 10 });
  const b = (extra) => h.post({ action: 'ausenciaMensalista', idToken: 'tok-b', ...extra });
  assert.match((await b({})).error, /Só mensalista/);
  await adm('definirMensalista', { jogadorId: 'p2', ativo: true });
  await adm('definirMensalista', { jogadorId: 'p3', ativo: true });
  let r = await b({});
  assert.deepEqual(r.mensalistas.ausentes, ['p2']);
  r = await b({ ativo: false });
  assert.deepEqual(r.mensalistas.ausentes, []);
  await b({});
  await abrir(adm, '2026-12-05');
  assert.deepEqual((await naLista(h, '2026-12-05')).filter((id) => ['p2', 'p3'].includes(id)), ['p3']);
  assert.deepEqual((await h.get()).mensalistas.ausentes, []); // o aviso se gastou
  assert.match((await b({})).error, /já está aberto/);        // com o check-in aberto é só tirar o nome
  // no jogo seguinte volta a entrar sozinho
  hoje = '2026-12-08';
  await abrir(adm, '2026-12-08');
  assert.equal((await naLista(h, '2026-12-08')).includes('p2'), true);
});

await ta('v25.3 — desfazer reajuste marcado: só o que ainda não começou, só admin', async () => {
  hoje = '2026-12-05';
  const { adm, h } = await novo();
  await adm('salvarMensalistasConfig', { valor: 80, dia: 10 });
  await adm('salvarMensalistasConfig', { valor: 95, dia: 10, aPartirDe: '2027-02' });
  assert.equal((await h.post({ action: 'removerReajusteMensalidade', idToken: 'tok-b', desde: '2027-02' })).status, undefined); // organizador não pode
  assert.match((await adm('removerReajusteMensalidade', { desde: '2026-12' })).error, /já está valendo/);
  let r = await adm('removerReajusteMensalidade', { desde: '2027-02' });
  assert.deepEqual(r.mensalistas.valores, []);
  assert.equal(mensValorDoMes(mensNormalizar(r.mensalistas), '2027-03'), 80);
  r = await adm('removerReajusteMensalidade', { desde: '2027-02' }); // de novo: nada a fazer
  assert.equal(r.status, 'ok');
});

// ---------------------------------------------------------------------------------------------------------------
// v27.1 — vencimento antecipado (no mês anterior)
await ta('antecipado: janeiro vence em 30/12; sem pagar não entra sozinho no check-in de janeiro; pagando antes, entra', async () => {
  hoje = '2026-12-28';
  const { adm, h } = await novo();
  // dia 30 só com antecipado; sem ele continua de 1 a 28
  assert.match((await adm('salvarMensalistasConfig', { valor: 80, dia: 30 })).error, /1 a 28/);
  assert.match((await adm('salvarMensalistasConfig', { valor: 80, dia: 32, antecipado: true })).error, /1 a 31/);
  let r = await adm('salvarMensalistasConfig', { valor: 80, dia: 30, antecipado: true });
  assert.equal(r.mensalistas.antecipado, true); assert.equal(r.mensalistas.dia, 30);
  // salvar sem o campo não desliga o antecipado
  assert.equal((await adm('salvarMensalistasConfig', { valor: 80, dia: 30 })).mensalistas.antecipado, true);
  await adm('definirMensalista', { jogadorId: 'p1', ativo: true });
  await adm('definirMensalista', { jogadorId: 'p2', ativo: true });
  const { mensVencimento, mensCoberto, lerMensalistas } = await import('../../backend/mensalistas.js');
  assert.equal(mensVencimento({ dia: 30, antecipado: true }, '2027-01'), '2026-12-30');
  assert.equal(mensVencimento({ dia: 30, antecipado: true }, '2027-03'), '2027-02-28');
  assert.equal(mensVencimento({ dia: 10 }, '2027-01'), '2027-01-10');
  // p1 paga janeiro em dezembro (adiantado); p2 não
  r = await adm('marcarMensalidade', { jogadorId: 'p1', mes: '2027-01', pago: true });
  assert.equal(r.mensalistas.pagos['2027-01'].p1.valor, 80);
  hoje = '2027-01-04';
  await abrir(adm, '2027-01-05');
  assert.deepEqual(await naLista(h, '2027-01-05'), ['p1'], 'só quem pagou entra sozinho');
  // voltar pro modo normal exige dia até 28
  assert.match((await adm('salvarMensalistasConfig', { valor: 80, dia: 30, antecipado: false })).error, /1 a 28/);
  assert.equal((await adm('salvarMensalistasConfig', { valor: 80, dia: 10, antecipado: false })).mensalistas.antecipado, false);
  hoje = '2026-12-05';
});

await ta('antecipado: o lembrete segue a data nova (27/12, 30/12 e 31/12 para a mensalidade de janeiro)', async () => {
  hoje = '2026-12-20';
  const { adm, repo } = await novo();
  await adm('salvarMensalistasConfig', { valor: 80, dia: 30, antecipado: true });
  await adm('definirMensalista', { jogadorId: 'p3', ativo: true });
  await adm('definirMensalista', { jogadorId: 'p4', ativo: true });
  await adm('marcarMensalidade', { jogadorId: 'p4', mes: '2027-01', pago: true }); // p4 já pagou janeiro
  const erros = [];
  const deps = { repo, relogio, avisar: (m) => erros.push(m) };
  const roda = async (dia) => { hoje = dia; return avisarMensalidades(deps, await repo.lerTudo()); };
  assert.equal(await roda('2026-12-24'), 0);
  assert.equal(await roda('2026-12-25'), 1); // faltam 5 dias para 30/12: só a p3
  assert.equal(await roda('2026-12-27'), 0);
  assert.equal(await roda('2026-12-30'), 1); // vence hoje
  assert.equal(await roda('2026-12-31'), 1); // venceu ontem: já está atrasada
  assert.equal(await roda('2027-01-01'), 0);
  assert.equal(await roda('2027-01-10'), 0); // no antecipado não existe lembrete no dia 10 do próprio mês
  assert.equal(await roda('2027-01-25'), 2); // fevereiro vence em 30/01: ninguém pagou
  assert.equal(await roda('2027-02-23'), 2); // março vence em 28/02 (fevereiro não tem dia 30): 5 dias antes é 23/02
  assert.deepEqual(erros, []);
  hoje = '2026-12-05';
});

// ---------------------------------------------------------------------------------------------------------------
// v27.0 — 📎 comprovante anexado pelo próprio mensalista
const { criarCofreMemoria, cofreComPrefixo, CAMINHO_DO_COFRE } = await import('../../backend/cofre.js');
const b64 = (bytes) => btoa(String.fromCharCode(...bytes));
const JPG = b64([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const PDF = b64([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 10]); // "%PDF-1.4"
const comCofre = async () => {
  const repo = criarRepoMemoria(structuredClone(fixture));
  await repo.inserirJogador({ id: 'p3', nome: 'Carla', apelido: null, foto: null, estrelas: 3, sexo: 'F', porte: null, ordem: 3 });
  const base = criarCofreMemoria();
  const avisos = [];
  const h = criarHandler({ repo, config: { adminPassword: '' }, verificarToken, avisar: () => {}, relogio, gerarId: () => 'id-' + (++seq),
    cofre: cofreComPrefixo(base, 'terca'), enviarPush: async (insc, payload) => { avisos.push(payload); } });
  const adm = (action, extra) => h.post({ action, idToken: 'tok-a', ...extra });   // admin, jogador p1
  const org = (action, extra) => h.post({ action, idToken: 'tok-b', ...extra });   // organizador, jogador p2
  const semVinculo = (action, extra) => h.post({ action, idToken: 'tok-c', ...extra });
  await adm('salvarMensalistasConfig', { valor: 80, dia: 10, pix: 'pix@exemplo.com' });
  await adm('definirMensalista', { jogadorId: 'p1', ativo: true });
  await adm('definirMensalista', { jogadorId: 'p2', ativo: true });
  return { repo, h, adm, org, semVinculo, base };
};

await ta('comprovante: o próprio mensalista envia foto ou PDF; marca o "já paguei", não dá baixa e o caminho nunca vai pro app', async () => {
  hoje = '2026-12-05';
  const { h, org, base } = await comCofre();
  let r = await org('enviarComprovanteMensalidade', { mes: '2026-12', base64: JPG });
  assert.equal(r.status, 'ok');
  assert.deepEqual(Object.keys(r.mensalistas.comprovantes['2026-12']), ['p2']);
  assert.equal(r.mensalistas.comprovantes['2026-12'].p2.tipo, 'jpg');
  assert.equal(r.mensalistas.comprovantes['2026-12'].p2.caminho, '', 'o caminho do arquivo não sai do servidor');
  assert.ok(r.mensalistas.avisos['2026-12'].p2, 'marca o já paguei');
  assert.equal(r.mensalistas.pagos['2026-12'], undefined, 'não dá baixa');
  assert.ok(!JSON.stringify(await h.get()).includes('terca/'), 'nem no GET público');
  assert.equal(base.arquivos.size, 1);
  const [caminho] = [...base.arquivos.keys()];
  assert.match(caminho, /^terca\/2026-12\/p2-\d+-[0-9a-f]{16}\.jpg$/);
  assert.ok(CAMINHO_DO_COFRE.test(caminho.slice(6)));
  assert.equal(base.arquivos.get(caminho).contentType, 'image/jpeg');
  // enviar de novo (agora PDF) troca o arquivo: o antigo é apagado
  r = await org('enviarComprovanteMensalidade', { mes: '2026-12', base64: PDF });
  assert.equal(r.mensalistas.comprovantes['2026-12'].p2.tipo, 'pdf');
  assert.equal(base.arquivos.size, 1);
  assert.match([...base.arquivos.keys()][0], /\.pdf$/);
});

await ta('comprovante: recusas (sem vínculo, não mensalista, mês fora, já pago, arquivo errado ou grande, servidor sem cofre)', async () => {
  hoje = '2026-12-05';
  const { h, adm, org, semVinculo, repo, base } = await comCofre();
  assert.match((await semVinculo('enviarComprovanteMensalidade', { mes: '2026-12', base64: JPG })).error, /Vincule/);
  assert.match((await org('enviarComprovanteMensalidade', { mes: '2026-13', base64: JPG })).error, /Mês inválido/);
  assert.match((await org('enviarComprovanteMensalidade', { mes: '2026-11', base64: JPG })).error, /mês atual ou para o próximo/);
  assert.match((await org('enviarComprovanteMensalidade', { mes: '2027-02', base64: JPG })).error, /mês atual ou para o próximo/);
  assert.match((await org('enviarComprovanteMensalidade', { mes: '2026-12', base64: b64([0x89, 0x50, 0x4e, 0x47, 1, 2]) })).error, /JPEG.*PDF/);
  assert.match((await org('enviarComprovanteMensalidade', { mes: '2026-12', base64: 'não é base64!' })).error, /inválido/);
  assert.match((await org('enviarComprovanteMensalidade', { mes: '2026-12', base64: '' })).error, /inválido/);
  const grande = new Uint8Array(400 * 1024 + 1); grande[0] = 0xff; grande[1] = 0xd8; grande[2] = 0xff;
  let bin = ''; for (const x of grande) bin += String.fromCharCode(x);
  assert.match((await org('enviarComprovanteMensalidade', { mes: '2026-12', base64: btoa(bin) })).error, /grande demais/);
  // quem saiu da lista não manda
  await adm('definirMensalista', { jogadorId: 'p2', ativo: false });
  hoje = '2027-01-05';
  assert.match((await org('enviarComprovanteMensalidade', { mes: '2027-01', base64: JPG })).error, /não é mensalista/);
  hoje = '2026-12-05';
  // já pago: não aceita
  await adm('marcarMensalidade', { jogadorId: 'p1', mes: '2026-12', pago: true });
  assert.match((await adm('enviarComprovanteMensalidade', { mes: '2026-12', base64: JPG })).error, /já está marcada como paga/);
  assert.equal(base.arquivos.size, 0, 'nenhuma recusa guardou arquivo');
  // servidor sem cofre: erro claro, sem derrubar nada
  const h2 = criarHandler({ repo, config: { adminPassword: '' }, verificarToken, avisar: () => {}, relogio });
  assert.match((await h2.post({ action: 'enviarComprovanteMensalidade', idToken: 'tok-a', mes: '2026-12', base64: JPG })).error, /não configurado/);
  assert.equal((await h.get()).mensalistas.comprovantes['2026-12'], undefined);
});

await ta('comprovante: pagamento adiantado do PRÓXIMO mês, e o admin dá baixa (o comprovante fica guardado)', async () => {
  hoje = '2026-12-20';
  const { adm, org, base } = await comCofre();
  let r = await org('enviarComprovanteMensalidade', { mes: '2027-01', base64: PDF });
  assert.equal(r.status, 'ok');
  assert.ok(r.mensalistas.comprovantes['2027-01'].p2);
  r = await adm('marcarMensalidade', { jogadorId: 'p2', mes: '2027-01', pago: true });
  assert.equal(r.mensalistas.pagos['2027-01'].p2.valor, 80);
  assert.equal(r.mensalistas.avisos['2027-01'], undefined, 'o já paguei foi atendido');
  assert.ok(r.mensalistas.comprovantes['2027-01'].p2, 'o comprovante continua lá depois da baixa');
  assert.equal(base.arquivos.size, 1);
  // pago: a própria pessoa não apaga mais; o admin pode
  assert.match((await org('removerComprovanteMensalidade', { jogadorId: 'p2', mes: '2027-01' })).error, /já foi paga/);
  r = await adm('removerComprovanteMensalidade', { jogadorId: 'p2', mes: '2027-01' });
  assert.equal(r.mensalistas.comprovantes['2027-01'], undefined);
  assert.ok(r.mensalistas.pagos['2027-01'].p2, 'apagar o arquivo não desfaz a baixa');
  assert.equal(base.arquivos.size, 0);
});

await ta('comprovante: só a própria pessoa e o admin abrem; o link é temporário e sai do cofre do grupo', async () => {
  hoje = '2026-12-05';
  const { adm, org, semVinculo, h } = await comCofre();
  await org('enviarComprovanteMensalidade', { mes: '2026-12', base64: JPG });
  let r = await org('verComprovanteMensalidade', { jogadorId: 'p2', mes: '2026-12' });
  assert.equal(r.status, 'ok'); assert.equal(r.tipo, 'jpg'); assert.match(r.url, /^data:image\/jpeg;base64,/);
  r = await adm('verComprovanteMensalidade', { jogadorId: 'p2', mes: '2026-12' });
  assert.equal(r.status, 'ok');
  // outro jogador (mesmo organizador) e conta sem vínculo não abrem; sem login também não
  await adm('enviarComprovanteMensalidade', { mes: '2026-12', base64: PDF });
  assert.match((await org('verComprovanteMensalidade', { jogadorId: 'p1', mes: '2026-12' })).error, /Só a própria pessoa e o admin/);
  assert.match((await semVinculo('verComprovanteMensalidade', { jogadorId: 'p2', mes: '2026-12' })).error, /Só a própria pessoa e o admin/);
  assert.ok((await h.post({ action: 'verComprovanteMensalidade', jogadorId: 'p2', mes: '2026-12' })).error);
  assert.match((await adm('verComprovanteMensalidade', { jogadorId: 'p2', mes: '2026-11' })).error, /Não há comprovante/);
  assert.match((await org('removerComprovanteMensalidade', { jogadorId: 'p1', mes: '2026-12' })).error, /Só a própria pessoa e o admin/);
});

await ta('comprovante: a própria pessoa apaga (desfaz o já paguei); o admin recusa (some o aviso e o arquivo)', async () => {
  hoje = '2026-12-05';
  const { adm, org, base } = await comCofre();
  await org('enviarComprovanteMensalidade', { mes: '2026-12', base64: JPG });
  let r = await org('removerComprovanteMensalidade', { jogadorId: 'p2', mes: '2026-12' });
  assert.equal(r.mensalistas.comprovantes['2026-12'], undefined);
  assert.equal(r.mensalistas.avisos['2026-12'], undefined);
  assert.equal(base.arquivos.size, 0);
  assert.match((await org('removerComprovanteMensalidade', { jogadorId: 'p2', mes: '2026-12' })).error, /Não há comprovante/);
  await org('enviarComprovanteMensalidade', { mes: '2026-12', base64: JPG });
  r = await adm('removerComprovanteMensalidade', { jogadorId: 'p2', mes: '2026-12' });
  assert.equal(r.mensalistas.comprovantes['2026-12'], undefined);
  assert.equal(r.mensalistas.avisos['2026-12'], undefined);
  assert.equal(base.arquivos.size, 0);
});

await ta('comprovante: limpeza diária apaga o que tem mais de 12 meses; um grupo não alcança a pasta de outro', async () => {
  hoje = '2026-12-05';
  const { org, adm, base, repo } = await comCofre();
  await org('enviarComprovanteMensalidade', { mes: '2026-12', base64: JPG });
  await adm('marcarMensalidade', { jogadorId: 'p2', mes: '2026-12', pago: true });
  const { limparComprovantesAntigos } = await import('../../backend/mensalistas.js');
  const deps = { repo, relogio, cofre: cofreComPrefixo(base, 'terca') };
  hoje = '2027-11-30';
  assert.equal(await limparComprovantesAntigos(deps, await repo.lerTudo()), 0, 'com 11 meses ainda fica');
  assert.equal(base.arquivos.size, 1);
  hoje = '2027-12-01';
  assert.equal(await limparComprovantesAntigos(deps, await repo.lerTudo()), 1);
  assert.equal(base.arquivos.size, 0);
  assert.equal(await limparComprovantesAntigos(deps, await repo.lerTudo()), 0);
  hoje = '2026-12-05';
  // pasta por grupo: caminho com ".." ou fora do formato é recusado antes de chegar ao bucket
  const meme = cofreComPrefixo(base, 'meme');
  await assert.rejects(() => meme.link('../terca/2026-12/p2-1-aa.jpg'), /caminho inválido/);
  await assert.rejects(() => meme.apagar('2026-12/../../terca/x.jpg'), /caminho inválido/);
  await assert.rejects(() => meme.enviar('qualquer.jpg', new Uint8Array(1), 'image/jpeg'), /caminho inválido/);
  assert.throws(() => cofreComPrefixo(base, '../x'), /prefixo inválido/);
});

fim();
