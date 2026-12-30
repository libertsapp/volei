// 💬 Início em formato de rede social (v28.0): comentários, curtida (❤️) e avisos de quem organiza. Rodar: node tests/backend/feed.test.mjs
import assert from 'node:assert/strict';
import { ta, fim } from './executor.mjs';
import { criarRepoMemoria } from '../../backend/repo-memoria.js';
import { criarHandler } from '../../backend/handler.js';
import { inscreverPush } from '../../backend/notificacoes.js';
import { MAX_COMENTARIO, MAX_COMENTARIOS_POR_DIA, MAX_COMENTARIOS_POR_POST, MAX_POSTS_COMENTADOS, MAX_AVISOS, lerFeed } from '../../backend/feed.js';

const conta = (email, jogador, perfil = 'jogador') => ({ email, nome: email, perfil, jogador_id: jogador, jogador_id_pendente: null, criado_em: '2026-09-01T10:00:00+00:00' });
const JPEG = btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4));
const POST = 'campeao:2026-12-29';

function ambiente({ semArmazenamento = false } = {}) {
  const ids = ['ana', 'bia', 'caio'];
  const repo = criarRepoMemoria({
    jogadores: ids.map((id, i) => ({ id, nome: id, apelido: '', convidado: false, removido: false, ordem: i + 1 })),
    usuarios: ids.map((id) => conta(id + '@x.com', id)).concat([conta('semvinculo@x.com', null), conta('org@x.com', null, 'organizador'), conta('adm@x.com', 'caio', 'admin')])
  });
  let agora = new Date('2026-12-30T22:00:00.000Z');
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

await ta('GET sem nada não traz a chave feed (resposta idêntica à de antes); a chave "feed" não vaza nas configurações', async () => {
  const { h, como } = ambiente();
  assert.equal('feed' in (await h.get()), false);
  await como('ana@x.com', 'comentar', { postId: POST, texto: 'boa' });
  const g = await h.get();
  assert.ok(g.feed);
  assert.equal(JSON.stringify(g.settings).includes('boa'), false);
});

await ta('comentar: precisa de login e conta vinculada; valida post e texto; limpa espaços e corta no limite', async () => {
  const { h, como } = ambiente();
  assert.deepEqual(await h.post({ action: 'comentar', postId: POST, texto: 'oi' }), { error: 'Entre com sua conta Google.' });
  assert.deepEqual(await como('semvinculo@x.com', 'comentar', { postId: POST, texto: 'oi' }), { error: 'Vincule sua conta a um jogador pra comentar.' });
  assert.deepEqual(await como('ana@x.com', 'comentar', { postId: 'qualquer:coisa', texto: 'oi' }), { error: 'Post inválido.' });
  assert.deepEqual(await como('ana@x.com', 'comentar', { postId: 'campeao:<script>', texto: 'oi' }), { error: 'Post inválido.' });
  assert.deepEqual(await como('ana@x.com', 'comentar', { postId: POST, texto: '   \n ' }), { error: 'Escreva o comentário.' });
  const r = await como('ana@x.com', 'comentar', { postId: POST, texto: '  jogaram \n muito!  ' });
  assert.equal(r.status, 'ok');
  assert.deepEqual(r.feed.comentarios[POST], [{ id: r.id, jogadorId: 'ana', texto: 'jogaram muito!', em: '2026-12-30T22:00:00.000Z' }]);
  const longo = await como('bia@x.com', 'comentar', { postId: POST, texto: 'x'.repeat(500) });
  assert.equal(longo.feed.comentarios[POST][1].texto.length, MAX_COMENTARIO);
  // nada de e-mail no bloco público
  assert.equal(JSON.stringify((await h.get()).feed).includes('@x.com'), false);
});

await ta('apagar comentário: só quem escreveu ou organizador/admin', async () => {
  const { h, como } = ambiente();
  const a = await como('ana@x.com', 'comentar', { postId: POST, texto: 'um' });
  const b = await como('ana@x.com', 'comentar', { postId: POST, texto: 'dois' });
  assert.deepEqual(await h.post({ action: 'removerComentario', postId: POST, id: a.id }), { error: 'Entre com sua conta Google.' });
  assert.deepEqual(await como('bia@x.com', 'removerComentario', { postId: POST, id: a.id }), { error: 'Só quem escreveu ou um organizador pode apagar.' });
  assert.equal((await como('ana@x.com', 'removerComentario', { postId: POST, id: a.id })).feed.comentarios[POST].length, 1);
  assert.deepEqual(await como('ana@x.com', 'removerComentario', { postId: POST, id: a.id }), { error: 'Esse comentário não existe mais.' });
  // último comentário apagado: o post some do bloco, e o bloco vira null
  const fim2 = await como('org@x.com', 'removerComentario', { postId: POST, id: b.id });
  assert.equal(fim2.status, 'ok');
  assert.equal(fim2.feed, null);
});

await ta('limites: por pessoa por dia, por post e número de posts guardados', async () => {
  const { como, avancar, d } = ambiente();
  for (let i = 0; i < MAX_COMENTARIOS_POR_DIA; i++) assert.equal((await como('ana@x.com', 'comentar', { postId: 'foto:p' + i, texto: 'c' + i })).status, 'ok');
  assert.deepEqual(await como('ana@x.com', 'comentar', { postId: POST, texto: 'mais um' }), { error: 'Chega de comentário por hoje! Amanhã tem mais.' });
  assert.equal((await como('bia@x.com', 'comentar', { postId: POST, texto: 'eu posso' })).status, 'ok');
  avancar(24);
  assert.equal((await como('ana@x.com', 'comentar', { postId: POST, texto: 'novo dia' })).status, 'ok');
  // posts guardados: passou do limite, sai o mais parado
  for (let i = 0; i < 15; i++) { avancar(1 / 60); await como('bia@x.com', 'comentar', { postId: 'craque:d' + i, texto: 'x' }); }
  const f = lerFeed(await d.repo.lerConfig());
  assert.equal(Object.keys(f.comentarios).length, MAX_POSTS_COMENTADOS);
  assert.equal(Object.keys(f.comentarios).filter((k) => k.startsWith('foto:')).length, 24); // saíram 6 dos mais parados
  assert.ok(POST in f.comentarios);
  assert.ok('craque:d14' in f.comentarios);
  // por post
  f.comentarios[POST] = Array.from({ length: MAX_COMENTARIOS_POR_POST }, (_, i) => ({ id: 'z' + i, jogadorId: 'bia', texto: 'x', em: '2026-01-01T00:00:00.000Z' }));
  await d.repo.gravarConfig([{ chave: 'feed', valor: JSON.stringify(f) }]);
  assert.deepEqual(await como('caio@x.com', 'comentar', { postId: POST, texto: 'cheio' }), { error: 'Este post já chegou ao limite de comentários.' });
});

await ta('curtida: ❤️ é uma reação do mural (liga, conta e desliga); aviso também pode ser curtido', async () => {
  const { h, como } = ambiente();
  assert.deepEqual(await como('ana@x.com', 'reagir', { postId: POST, emoji: '❤️' }), { status: 'ok', ligada: true });
  await como('bia@x.com', 'reagir', { postId: POST, emoji: '❤️' });
  assert.deepEqual((await h.get()).mural.reacoes[POST], { '❤️': 2 });
  assert.deepEqual(await como('ana@x.com', 'reagir', { postId: POST, emoji: '❤️' }), { status: 'ok', ligada: false });
  assert.deepEqual((await como('bia@x.com', 'meuMural')).meuMural.reacoes, { [POST]: ['❤️'] });
  assert.deepEqual(await como('ana@x.com', 'reagir', { postId: 'aviso:id1', emoji: '❤️' }), { status: 'ok', ligada: true });
});

await ta('aviso: só organizador e admin; texto obrigatório; foto opcional; vale pelos dias pedidos e some sozinho', async () => {
  const { h, como, arquivos, avancar } = ambiente();
  assert.deepEqual(await h.post({ action: 'postarAviso', texto: 'oi' }), { error: 'Entre com sua conta Google.' });
  assert.match((await como('ana@x.com', 'postarAviso', { texto: 'oi' })).error, /não tem permissão/);
  assert.deepEqual(await como('org@x.com', 'postarAviso', { texto: '  ' }), { error: 'Escreva o aviso.' });
  assert.deepEqual(await como('org@x.com', 'postarAviso', { texto: 'x', base64: btoa('nao e jpeg') }), { error: 'A foto precisa ser uma imagem JPEG.' });
  const r = await como('org@x.com', 'postarAviso', { texto: 'Terça não tem jogo', dias: 3 });
  assert.equal(r.status, 'ok');
  assert.deepEqual(r.feed.avisos, [{ id: r.id, texto: 'Terça não tem jogo', fotoUrl: '', autor: 'org', autorId: '', em: '2026-12-30T22:00:00.000Z', ate: '2027-01-02T22:00:00.000Z' }]);
  avancar(1);
  const f = await como('adm@x.com', 'postarAviso', { texto: 'Churrasco sábado', base64: JPEG, dias: 99 }); // dias inválido = 7
  assert.match(f.feed.avisos[0].fotoUrl, /^https:\/\/fotos\/aviso-\d+-[0-9a-f]{8}\.jpg$/);
  assert.equal(f.feed.avisos[0].autorId, 'caio');
  assert.equal(f.feed.avisos[0].ate, '2027-01-06T23:00:00.000Z');
  assert.equal(arquivos.size, 1);
  assert.equal(JSON.stringify(f.feed).includes('fotoArquivo'), false);
  // comentário no aviso
  assert.equal((await como('ana@x.com', 'comentar', { postId: 'aviso:' + f.id, texto: 'vou!' })).status, 'ok');
  // 3 dias depois o primeiro some do GET; o segundo segue
  avancar(72);
  assert.deepEqual((await h.get()).feed.avisos.map((a) => a.texto), ['Churrasco sábado']);
  // 7 dias depois não sobra aviso; o comentário pendurado ainda está guardado até a próxima limpeza
  avancar(24 * 5);
  assert.deepEqual((await h.get()).feed.avisos, []);
  // a próxima postagem limpa os vencidos: a foto sai do armazenamento e o comentário do aviso também
  const novo = await como('org@x.com', 'postarAviso', { texto: 'novo' });
  assert.equal(arquivos.size, 0);
  assert.deepEqual(Object.keys(novo.feed.comentarios), []);
});

await ta('aviso: apagar tira a foto e os comentários; limite de avisos no ar; sem armazenamento a foto é recusada', async () => {
  const { como, arquivos } = ambiente();
  const a = await como('org@x.com', 'postarAviso', { texto: 'com foto', base64: JPEG });
  await como('ana@x.com', 'comentar', { postId: 'aviso:' + a.id, texto: 'ok' });
  assert.match((await como('ana@x.com', 'removerAviso', { id: a.id })).error, /não tem permissão/);
  const r = await como('adm@x.com', 'removerAviso', { id: a.id });
  assert.equal(r.status, 'ok'); assert.equal(r.feed, null); assert.equal(arquivos.size, 0);
  assert.deepEqual(await como('adm@x.com', 'removerAviso', { id: a.id }), { error: 'Esse aviso não existe mais.' });
  for (let i = 0; i < MAX_AVISOS; i++) assert.equal((await como('org@x.com', 'postarAviso', { texto: 'a' + i })).status, 'ok');
  assert.match((await como('org@x.com', 'postarAviso', { texto: 'demais' })).error, /Já existem/);
  const sem = ambiente({ semArmazenamento: true });
  assert.deepEqual(await sem.como('org@x.com', 'postarAviso', { texto: 'x', base64: JPEG }), { error: 'Envio de fotos não configurado neste servidor.' });
  assert.equal((await sem.como('org@x.com', 'postarAviso', { texto: 'só texto' })).status, 'ok');
});

await ta('aviso com "avisar": manda no celular de quem tem o app; sem marcar, não manda', async () => {
  const { d, como, enviados } = ambiente();
  await inscreverPush(d, { endpoint: 'https://push/1', keys: { p256dh: 'a', auth: 'b' } }, 'ana@x.com');
  await como('org@x.com', 'postarAviso', { texto: 'silencioso' });
  assert.equal(enviados.length, 0);
  const r = await como('org@x.com', 'postarAviso', { texto: 'Jogo cancelado hoje', avisar: true });
  assert.equal(r.enviados, 1);
  assert.equal(enviados[0].title || enviados[0].titulo, '📢 Aviso do grupo');
});

fim();
