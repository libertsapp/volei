// 📸 Foto oficial dos campeões (v30.0). Rodar: node tests/backend/fotos-campeoes.test.mjs
import assert from 'node:assert/strict';
import { ta, fim } from './executor.mjs';
import { criarRepoMemoria } from '../../backend/repo-memoria.js';
import { criarHandler } from '../../backend/handler.js';
import { inscreverPush } from '../../backend/notificacoes.js';
import { lerFotosCampeoes, MAX_FOTOS_CAMPEOES } from '../../backend/fotos-campeoes.js';

const conta = (email, jogador, perfil = 'jogador') => ({ email, nome: email, perfil, jogador_id: jogador, jogador_id_pendente: null, criado_em: '2026-09-01T10:00:00+00:00' });
const JPEG = btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4));
const PNG = btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4));

function ambiente({ semArmazenamento = false } = {}) {
  const repo = criarRepoMemoria({
    jogadores: ['ana', 'bia'].map((id, i) => ({ id, nome: id, apelido: '', convidado: false, removido: false, ordem: i + 1 })),
    rodadas: [{ round_id: 'r1', data: '2026-12-22', rascunho: false, ordem: 1 }, { round_id: 'r2', data: '2026-12-29', rascunho: false, ordem: 2 }, { round_id: 'r3', data: '2027-01-05', rascunho: true, ordem: 3 }],
    usuarios: [conta('ana@x.com', 'ana'), conta('org@x.com', null, 'organizador'), conta('adm@x.com', 'bia', 'admin')]
  });
  const enviados = [], arquivos = new Map();
  let n = 0;
  const d = {
    repo, relogio: () => new Date('2026-12-30T22:00:00.000Z'), gerarId: () => 'id' + (++n), config: { adminPassword: '' },
    verificarToken: async (tok) => (tok ? { ok: true, email: tok, nome: tok } : { ok: false, erro: 'Entre com sua conta Google.' }),
    enviarPush: async (insc, payload) => { enviados.push({ para: insc.email, ...JSON.parse(payload) }); },
    armazenamento: semArmazenamento ? undefined : {
      enviar: async (caminho, bytes) => { arquivos.set(caminho, bytes.length); return 'https://fotos/' + caminho; },
      apagar: async (caminho) => { arquivos.delete(caminho); }
    }
  };
  const h = criarHandler(d);
  const como = (email, action, extra) => h.post({ action, idToken: email, ...extra });
  return { d, h, como, enviados, arquivos };
}

await ta('GET sem foto não traz a chave; com foto traz só roundId, data e endereço (sem o caminho do arquivo nem quem postou)', async () => {
  const { h, como } = ambiente();
  assert.equal('fotosCampeoes' in (await h.get()), false);
  const r = await como('org@x.com', 'postarFotoCampeoes', { roundId: 'r2', base64: JPEG });
  assert.equal(r.status, 'ok');
  assert.equal(r.trocou, false);
  const g = await h.get();
  assert.equal(g.fotosCampeoes.length, 1);
  assert.deepEqual(Object.keys(g.fotosCampeoes[0]).sort(), ['data', 'fotoUrl', 'roundId']);
  assert.equal(g.fotosCampeoes[0].data, '2026-12-29');
  assert.match(g.fotosCampeoes[0].fotoUrl, /^https:\/\/fotos\/campeoes-/);
  assert.equal(JSON.stringify(g).includes('org@x.com'), false);
  assert.equal('fotosCampeoes' in g.settings, false);
});

await ta('só organizador e admin postam e apagam', async () => {
  const { como } = ambiente();
  assert.ok((await como('ana@x.com', 'postarFotoCampeoes', { roundId: 'r2', base64: JPEG })).error);
  assert.ok((await como('', 'postarFotoCampeoes', { roundId: 'r2', base64: JPEG })).error);
  assert.equal((await como('adm@x.com', 'postarFotoCampeoes', { roundId: 'r2', base64: JPEG })).status, 'ok');
  assert.ok((await como('ana@x.com', 'removerFotoCampeoes', { roundId: 'r2' })).error);
  assert.equal((await como('org@x.com', 'removerFotoCampeoes', { roundId: 'r2' })).status, 'ok');
});

await ta('recusa rodada que não existe, rascunho, foto que não é JPEG, vazia e servidor sem armazenamento', async () => {
  const { como } = ambiente();
  assert.match((await como('org@x.com', 'postarFotoCampeoes', { roundId: 'zzz', base64: JPEG })).error, /não existe/);
  assert.match((await como('org@x.com', 'postarFotoCampeoes', { roundId: 'r3', base64: JPEG })).error, /placar/);
  assert.match((await como('org@x.com', 'postarFotoCampeoes', { roundId: 'r2', base64: PNG })).error, /JPEG/);
  assert.match((await como('org@x.com', 'postarFotoCampeoes', { roundId: 'r2', base64: '' })).error, /Escolha/);
  assert.match((await ambiente({ semArmazenamento: true }).como('org@x.com', 'postarFotoCampeoes', { roundId: 'r2', base64: JPEG })).error, /não configurado/);
});

await ta('postar de novo pra mesma rodada troca a foto e apaga o arquivo antigo; a lista vem da mais nova pra mais antiga', async () => {
  const { como, arquivos } = ambiente();
  await como('org@x.com', 'postarFotoCampeoes', { roundId: 'r2', base64: JPEG });
  const primeiro = [...arquivos.keys()][0];
  const r = await como('adm@x.com', 'postarFotoCampeoes', { roundId: 'r2', base64: JPEG });
  assert.equal(r.trocou, true);
  assert.equal(arquivos.size, 1);
  assert.equal(arquivos.has(primeiro), false);
  const r2 = await como('org@x.com', 'postarFotoCampeoes', { roundId: 'r1', base64: JPEG });
  assert.deepEqual(r2.fotosCampeoes.map((f) => f.roundId), ['r2', 'r1']);
  assert.equal(arquivos.size, 2);
});

await ta('apagar tira da lista e do armazenamento; apagar de novo avisa que não existe', async () => {
  const { h, como, arquivos } = ambiente();
  await como('org@x.com', 'postarFotoCampeoes', { roundId: 'r1', base64: JPEG });
  const r = await como('org@x.com', 'removerFotoCampeoes', { roundId: 'r1' });
  assert.deepEqual(r.fotosCampeoes, []);
  assert.equal(arquivos.size, 0);
  assert.equal('fotosCampeoes' in (await h.get()), false);
  assert.match((await como('org@x.com', 'removerFotoCampeoes', { roundId: 'r1' })).error, /não existe/);
});

await ta('avisar: manda no celular de todo mundo só quando pedido', async () => {
  const { d, como, enviados } = ambiente();
  await inscreverPush(d, { endpoint: 'https://push/ana', keys: { p256dh: 'k', auth: 'a' } }, 'ana@x.com');
  await como('org@x.com', 'postarFotoCampeoes', { roundId: 'r1', base64: JPEG });
  assert.equal(enviados.length, 0);
  const r = await como('org@x.com', 'postarFotoCampeoes', { roundId: 'r2', base64: JPEG, avisar: true });
  assert.equal(r.enviados, 1);
  assert.deepEqual(enviados[0], { para: 'ana@x.com', titulo: '📸 Foto oficial dos campeões', corpo: 'Saiu a foto dos campeões de 29/12. Abra o app pra ver!' });
});

await ta('passou do limite, a mais antiga sai junto com o arquivo', async () => {
  const { d, como, arquivos } = ambiente();
  const velhas = Array.from({ length: MAX_FOTOS_CAMPEOES }, (_, i) => ({ roundId: 'v' + i, data: '2020-01-' + String((i % 28) + 1).padStart(2, '0'), fotoUrl: 'https://fotos/x' + i, fotoArquivo: '' }));
  await d.repo.gravarConfig([{ chave: 'fotosCampeoes', valor: JSON.stringify({ fotos: velhas }) }]);
  await como('org@x.com', 'postarFotoCampeoes', { roundId: 'r2', base64: JPEG });
  const fotos = lerFotosCampeoes(await d.repo.lerConfig());
  assert.equal(fotos.length, MAX_FOTOS_CAMPEOES);
  assert.ok(fotos.some((f) => f.roundId === 'r2'));
  assert.equal(arquivos.size, 1);
});

fim();
