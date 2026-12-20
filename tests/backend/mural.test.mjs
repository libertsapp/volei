// 📣 Mural da galera no servidor (v22.7): reações, fotos do dia, enquete, palpite e salve. Rodar: node tests/backend/mural.test.mjs
import assert from 'node:assert/strict';
import { ta, fim } from './executor.mjs';
import { criarRepoMemoria } from '../../backend/repo-memoria.js';
import { criarHandler } from '../../backend/handler.js';
import { addRound, updateRound } from '../../backend/rodadas.js';
import { inscreverPush } from '../../backend/notificacoes.js';
import { MAX_FOTOS_POR_DIA, MAX_SALVES_POR_DIA } from '../../backend/mural.js';

const DATA = '2026-12-22'; // terça
const conta = (email, jogador, perfil = 'jogador') => ({ email, nome: email, perfil, jogador_id: jogador, jogador_id_pendente: null, criado_em: '2026-09-01T10:00:00+00:00' });
const JPEG = btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4));

function ambiente({ semArmazenamento = false } = {}) {
  const ids = ['ana', 'bia', 'caio', 'duda', 'eva'];
  const repo = criarRepoMemoria({
    jogadores: ids.map((id, i) => ({ id, nome: id[0].toUpperCase() + id.slice(1) + ' Silva', apelido: '', convidado: false, removido: false, ordem: i + 1 }))
      .concat([{ id: 'saiu', nome: 'Saiu', convidado: false, removido: true, ordem: 9 }]),
    usuarios: ids.map((id) => conta(id + '@x.com', id)).concat([conta('semvinculo@x.com', null), conta('org@x.com', null, 'organizador'), conta('adm@x.com', 'eva', 'admin')])
  });
  let agora = new Date('2026-12-22T22:00:00.000Z'); // 19h em Brasília
  const enviados = [], arquivos = new Map();
  let n = 0;
  const d = {
    repo, relogio: () => agora, gerarId: () => 'id' + (++n), config: { adminPassword: '' },
    verificarToken: async (tok) => (tok ? { ok: true, email: tok, nome: tok } : { ok: false, erro: 'Entre com sua conta Google.' }),
    enviarPush: async (insc, payload) => { enviados.push({ para: insc.email, ...JSON.parse(payload) }); },
    armazenamento: semArmazenamento ? undefined : {
      enviar: async (caminho, bytes) => { arquivos.set(caminho, bytes.length); return 'https://fotos/' + caminho; },
      apagar: async (caminho) => { arquivos.delete(caminho); }
    }
  };
  const h = criarHandler(d);
  const como = (email, action, extra) => h.post({ action, idToken: email, ...extra });
  return { d, h, como, enviados, arquivos, avancar: (horas) => { agora = new Date(agora.getTime() + horas * 3600000); } };
}
const rodada = (id, extra = {}) => ({ id, data: DATA, times: [{ nome: 'A', vitorias: 0, playerIds: ['ana', 'bia'] }, { nome: 'B', vitorias: 0, playerIds: ['caio', 'duda'] }], vencedores: [], rascunho: true, ...extra });

await ta('GET traz o bloco do mural vazio; repositório sem as tabelas devolve null e não derruba o GET', async () => {
  const { h, d } = ambiente();
  assert.deepEqual((await h.get()).mural, { reacoes: {}, posts: [], palpites: {}, placarPalpites: [] });
  const semMural = { ...d.repo }; delete semMural.lerMural;
  const g = await criarHandler({ ...d, repo: semMural }).get();
  assert.equal(g.mural, null);
  assert.ok(Array.isArray(g.players));
  const quebrado = { ...d.repo, lerMural: async () => { throw new Error('relation "mural_posts" does not exist'); } };
  assert.equal((await criarHandler({ ...d, repo: quebrado }).get()).mural, null);
  assert.deepEqual(await criarHandler({ ...d, repo: semMural }).post({ action: 'reagir', idToken: 'ana@x.com', postId: 'campeao:x', emoji: '🔥' }), { error: 'O mural ainda não está ligado neste grupo.' });
});

await ta('reagir: precisa de login e de conta vinculada; liga, soma por pessoa e desliga no segundo toque', async () => {
  const { h, como } = ambiente();
  const post = 'campeao:' + DATA + ':r1';
  assert.deepEqual(await h.post({ action: 'reagir', postId: post, emoji: '🔥' }), { error: 'Entre com sua conta Google.' });
  assert.deepEqual(await como('semvinculo@x.com', 'reagir', { postId: post, emoji: '🔥' }), { error: 'Vincule sua conta a um jogador pra participar do mural.' });
  assert.deepEqual(await como('ana@x.com', 'reagir', { postId: post, emoji: '💩' }), { error: 'Reação inválida.' });
  assert.deepEqual(await como('ana@x.com', 'reagir', { postId: 'qualquer:coisa', emoji: '🔥' }), { error: 'Post inválido.' });
  assert.deepEqual(await como('ana@x.com', 'reagir', { postId: 'campeao:<script>', emoji: '🔥' }), { error: 'Post inválido.' });
  assert.deepEqual(await como('ana@x.com', 'reagir', { postId: post, emoji: '🔥' }), { status: 'ok', ligada: true });
  await como('bia@x.com', 'reagir', { postId: post, emoji: '🔥' });
  await como('bia@x.com', 'reagir', { postId: post, emoji: '😂' });
  assert.deepEqual((await h.get()).mural.reacoes, { [post]: { '🔥': 2, '😂': 1 } });
  assert.deepEqual(await como('ana@x.com', 'reagir', { postId: post, emoji: '🔥' }), { status: 'ok', ligada: false });
  assert.deepEqual((await h.get()).mural.reacoes[post], { '🔥': 1, '😂': 1 });
  // o GET público nunca diz QUEM reagiu
  assert.equal(JSON.stringify((await h.get()).mural).includes('bia'), false);
  assert.deepEqual((await como('bia@x.com', 'meuMural')).meuMural.reacoes, { [post]: ['🔥', '😂'] });
});

await ta('foto do dia: só JPEG pequeno, com conta vinculada, no máximo ' + MAX_FOTOS_POR_DIA + ' por dia; legenda cortada em 140', async () => {
  const { h, como, arquivos, avancar } = ambiente();
  assert.deepEqual(await como('semvinculo@x.com', 'postarFoto', { base64: JPEG }), { error: 'Vincule sua conta a um jogador pra participar do mural.' });
  assert.deepEqual(await como('ana@x.com', 'postarFoto', { base64: btoa('GIF89a...') }), { error: 'A foto precisa ser uma imagem JPEG.' });
  assert.deepEqual(await como('ana@x.com', 'postarFoto', { base64: '###' }), { error: 'Foto inválida.' });
  assert.deepEqual(await como('ana@x.com', 'postarFoto', { base64: 'A'.repeat(500000) }), { error: 'Foto grande demais (máximo 300 KB).' });
  const r = await como('ana@x.com', 'postarFoto', { base64: JPEG, legenda: '  ' + 'x'.repeat(200) + '  ' });
  assert.deepEqual(r, { status: 'ok', id: 'foto:id1' });
  const [p] = (await h.get()).mural.posts;
  assert.deepEqual({ id: p.id, tipo: p.tipo, autorId: p.autorId, data: p.data, n: p.texto.length }, { id: 'foto:id1', tipo: 'foto', autorId: 'ana', data: DATA, n: 140 });
  assert.match(p.fotoUrl, /^https:\/\/fotos\/mural-\d+-[0-9a-f]{8}\.jpg$/);
  assert.equal(arquivos.size, 1);
  assert.equal(JSON.stringify(p).includes('@'), false); // o e-mail do autor não sai no GET
  for (let i = 1; i < MAX_FOTOS_POR_DIA; i++) assert.equal((await como('ana@x.com', 'postarFoto', { base64: JPEG })).status, 'ok');
  assert.match((await como('ana@x.com', 'postarFoto', { base64: JPEG })).error, /Você já postou 3 fotos hoje/);
  assert.equal((await como('bia@x.com', 'postarFoto', { base64: JPEG })).status, 'ok'); // o limite é por pessoa
  avancar(24);
  assert.equal((await como('ana@x.com', 'postarFoto', { base64: JPEG })).status, 'ok'); // dia seguinte libera
  assert.equal((await ambiente({ semArmazenamento: true }).como('ana@x.com', 'postarFoto', { base64: JPEG })).error, 'Envio de fotos não configurado neste servidor.');
});

await ta('apagar post: o autor apaga o próprio, organizador apaga qualquer um, os outros não; a foto e as reações saem junto', async () => {
  const { h, como, arquivos } = ambiente();
  await como('ana@x.com', 'postarFoto', { base64: JPEG });
  await como('ana@x.com', 'postarFoto', { base64: JPEG });
  await como('bia@x.com', 'reagir', { postId: 'foto:id1', emoji: '👏' });
  assert.deepEqual(await como('bia@x.com', 'removerPostMural', { postId: 'foto:id1' }), { error: 'Só quem postou ou um organizador pode apagar.' });
  assert.deepEqual(await h.post({ action: 'removerPostMural', postId: 'foto:id1' }), { error: 'Entre com sua conta Google.' });
  assert.deepEqual(await como('ana@x.com', 'removerPostMural', { postId: 'foto:id1' }), { status: 'ok' });
  assert.deepEqual(await como('org@x.com', 'removerPostMural', { postId: 'foto:id2' }), { status: 'ok' });
  assert.deepEqual(await como('org@x.com', 'removerPostMural', { postId: 'foto:id2' }), { error: 'Esse post não existe mais.' });
  const m = (await h.get()).mural;
  assert.deepEqual([m.posts.length, Object.keys(m.reacoes).length, arquivos.size], [0, 0, 0]);
});

await ta('enquete: só organizador/admin cria (2 a 4 opções); cada jogador vota uma vez, pode trocar e tirar', async () => {
  const { h, como } = ambiente();
  const enquete = { pergunta: 'Churrasco dia 10?', opcoes: ['Bora', 'Não posso', 'Talvez'] };
  assert.deepEqual(await como('ana@x.com', 'criarEnquete', { enquete }), { error: 'Seu perfil (jogador) não tem permissão para esta ação.' });
  assert.deepEqual(await como('org@x.com', 'criarEnquete', { enquete: { pergunta: 'x', opcoes: ['só uma'] } }), { error: 'A enquete precisa de 2 a 4 opções.' });
  assert.deepEqual(await como('org@x.com', 'criarEnquete', { enquete: { pergunta: 'x', opcoes: ['a', 'A'] } }), { error: 'As opções não podem se repetir.' });
  assert.deepEqual(await como('org@x.com', 'criarEnquete', { enquete: { pergunta: ' ', opcoes: ['a', 'b'] } }), { error: 'Escreva a pergunta da enquete.' });
  assert.deepEqual(await como('org@x.com', 'criarEnquete', { enquete }), { status: 'ok', id: 'enquete:id1' });
  assert.deepEqual(await como('ana@x.com', 'votarEnquete', { postId: 'enquete:id1', opcao: 7 }), { error: 'Opção inválida.' });
  assert.deepEqual(await como('ana@x.com', 'votarEnquete', { postId: 'enquete:nada', opcao: 0 }), { error: 'Essa enquete não existe mais.' });
  await como('ana@x.com', 'votarEnquete', { postId: 'enquete:id1', opcao: 0 });
  await como('bia@x.com', 'votarEnquete', { postId: 'enquete:id1', opcao: 0 });
  await como('caio@x.com', 'votarEnquete', { postId: 'enquete:id1', opcao: 2 });
  await como('ana@x.com', 'votarEnquete', { postId: 'enquete:id1', opcao: 1 }); // troca
  let [p] = (await h.get()).mural.posts;
  assert.deepEqual({ texto: p.texto, opcoes: p.opcoes, votos: p.votos, total: p.total }, { texto: 'Churrasco dia 10?', opcoes: enquete.opcoes, votos: [1, 1, 1], total: 3 });
  assert.deepEqual((await como('ana@x.com', 'meuMural')).meuMural.votos, { 'enquete:id1': 1 });
  await como('ana@x.com', 'votarEnquete', { postId: 'enquete:id1', opcao: -1 });
  [p] = (await h.get()).mural.posts;
  assert.deepEqual(p.votos, [1, 0, 1]);
});

await ta('palpite: só enquanto a rodada não tem campeão; aberto mostra só o total; fechado mostra quem acertou e o placar', async () => {
  const { d, h, como } = ambiente();
  await addRound(d, rodada('r1'));
  assert.deepEqual(await como('ana@x.com', 'palpitar', { roundId: 'nada', time: 0 }), { error: 'Essa rodada não existe.' });
  assert.deepEqual(await como('ana@x.com', 'palpitar', { roundId: 'r1', time: 5 }), { error: 'Time inválido.' });
  assert.deepEqual(await como('semvinculo@x.com', 'palpitar', { roundId: 'r1', time: 0 }), { error: 'Vincule sua conta a um jogador pra participar do mural.' });
  await como('ana@x.com', 'palpitar', { roundId: 'r1', time: 1 });
  await como('ana@x.com', 'palpitar', { roundId: 'r1', time: 0 }); // troca
  await como('bia@x.com', 'palpitar', { roundId: 'r1', time: 1 });
  await como('eva@x.com', 'palpitar', { roundId: 'r1', time: 0 }); // quem não está jogando também palpita
  await como('caio@x.com', 'palpitar', { roundId: 'r1', time: 1 });
  await como('caio@x.com', 'palpitar', { roundId: 'r1', time: -1 }); // desiste
  assert.deepEqual((await h.get()).mural.palpites, { r1: { aberto: true, total: 3 } });
  assert.deepEqual((await como('ana@x.com', 'meuMural')).meuMural.palpites, { r1: 0 });
  // sai o resultado: time A campeão
  await updateRound(d, rodada('r1', { rascunho: false, vencedores: [0], times: [{ nome: 'A', vitorias: 3, playerIds: ['ana', 'bia'] }, { nome: 'B', vitorias: 1, playerIds: ['caio', 'duda'] }] }));
  assert.deepEqual(await como('duda@x.com', 'palpitar', { roundId: 'r1', time: 0 }), { error: 'Os palpites dessa rodada já fecharam.' });
  const m = (await h.get()).mural;
  assert.deepEqual(m.palpites, { r1: { aberto: false, total: 3, porTime: [2, 1], acertaram: ['ana', 'eva'] } });
  assert.deepEqual(m.placarPalpites, [{ id: 'ana', palpites: 1, acertos: 1 }, { id: 'eva', palpites: 1, acertos: 1 }, { id: 'bia', palpites: 1, acertos: 0 }]);
});

await ta('salve: avisa só o destinatário, 1 por pessoa por dia, não pra si mesmo nem pra quem saiu; tem teto diário', async () => {
  const { d, como, enviados, avancar } = ambiente();
  await inscreverPush(d, { endpoint: 'https://p/bia', keys: { p256dh: 'k', auth: 'a' } }, 'bia@x.com');
  await inscreverPush(d, { endpoint: 'https://p/caio', keys: { p256dh: 'k', auth: 'a' } }, 'caio@x.com');
  assert.deepEqual(await como('ana@x.com', 'mandarSalve', { para: 'ana' }), { error: 'Escolha outro jogador pra mandar o salve.' });
  assert.deepEqual(await como('ana@x.com', 'mandarSalve', { para: 'saiu' }), { error: 'Esse jogador não está mais no grupo.' });
  assert.deepEqual(await como('semvinculo@x.com', 'mandarSalve', { para: 'bia' }), { error: 'Vincule sua conta a um jogador pra participar do mural.' });
  assert.deepEqual(await como('ana@x.com', 'mandarSalve', { para: 'bia' }), { status: 'ok', entregue: true });
  assert.deepEqual(enviados, [{ para: 'bia@x.com', titulo: '🏐 Salve!', corpo: 'Ana te mandou um salve. Bora pro próximo jogo!' }]);
  assert.deepEqual(await como('ana@x.com', 'mandarSalve', { para: 'bia' }), { error: 'Você já mandou um salve pra essa pessoa hoje.' });
  assert.deepEqual(await como('ana@x.com', 'mandarSalve', { para: 'duda' }), { status: 'ok', entregue: false }); // duda não ativou as notificações
  assert.equal(enviados.length, 1);
  avancar(24);
  assert.equal((await como('ana@x.com', 'mandarSalve', { para: 'bia' })).status, 'ok'); // no dia seguinte pode de novo
  assert.equal(MAX_SALVES_POR_DIA, 10);
});

await ta('teto de salves por dia: o 11º é recusado', async () => {
  const ids = Array.from({ length: 12 }, (_, i) => 'j' + i);
  const repo = criarRepoMemoria({
    jogadores: ids.map((id, i) => ({ id, nome: id, convidado: false, removido: false, ordem: i + 1 })),
    usuarios: [conta('j0@x.com', 'j0')]
  });
  const h = criarHandler({ repo, relogio: () => new Date('2026-12-22T22:00:00.000Z'), config: { adminPassword: '' }, enviarPush: async () => {},
    verificarToken: async (tok) => ({ ok: true, email: tok, nome: tok }) });
  for (let i = 1; i <= 10; i++) assert.equal((await h.post({ action: 'mandarSalve', idToken: 'j0@x.com', para: 'j' + i })).status, 'ok');
  assert.deepEqual(await h.post({ action: 'mandarSalve', idToken: 'j0@x.com', para: 'j11' }), { error: 'Chega de salve por hoje! Amanhã tem mais.' });
});

fim();
