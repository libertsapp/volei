// 📸 Foto oficial dos campeões (v30.0). Rodar: node tests/backend/fotos-campeoes.test.mjs
import assert from 'node:assert/strict';
import { ta, fim } from './executor.mjs';
import { criarRepoMemoria } from '../../backend/repo-memoria.js';
import { criarHandler } from '../../backend/handler.js';
import { inscreverPush } from '../../backend/notificacoes.js';
import { lembreteDoDia, FOTO_LEMBRETE_DESISTE } from '../../backend/avisos-push.js';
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

// 📸 lembrete da foto que falta (v30.4). Rodadas: [id, data, extra]; "sem" = rodada sem campeão
async function lembrete(rodadas, { semArmazenamento = false } = {}) {
  const repo = criarRepoMemoria({
    jogadores: [{ id: 'ana', nome: 'ana', apelido: '', convidado: false, removido: false, ordem: 1 }],
    rodadas: rodadas.map(([id, data, extra], i) => ({ round_id: id, data, rascunho: extra === 'rascunho', ordem: i + 1 })),
    times_rodada: rodadas.map(([id, , extra], i) => ({ id: i + 1, round_id: id, time_index: 0, time_nome: 'A', vitorias: 1, vencedor: extra !== 'sem' })),
    usuarios: [conta('ana@x.com', 'ana'), conta('org@x.com', null, 'organizador')]
  });
  const enviados = [];
  let agora = new Date('2026-12-30T12:30:00.000Z'); // 09h30 em Brasília
  const d = { repo, relogio: () => agora, gerarId: () => 'x', avisar: (m) => { throw new Error(m); }, config: { adminPassword: '' },
    enviarPush: async (insc, payload) => { enviados.push({ para: insc.email, ...JSON.parse(payload) }); },
    armazenamento: semArmazenamento ? undefined : { enviar: async (c) => 'https://fotos/' + c, apagar: async () => {} } };
  for (const e of ['ana@x.com', 'org@x.com']) await inscreverPush(d, { endpoint: 'https://push/' + e, keys: { p256dh: 'a', auth: 'b' } }, e);
  return { d, enviados, em: (iso) => { agora = new Date(iso); }, rodar: () => lembreteDoDia(d) };
}

await ta('lembrete: no dia seguinte avisa só quem organiza, uma vez por rodada', async () => {
  const a = await lembrete([['r1', '2026-12-29']]);
  await a.rodar(); await a.rodar();
  assert.deepEqual(a.enviados.map((e) => e.para), ['org@x.com']);
  assert.match(a.enviados[0].corpo, /29\/12/);
  a.em('2026-12-31T12:30:00.000Z'); await a.rodar();
  assert.equal(a.enviados.length, 1);
});

await ta('lembrete: não avisa antes das 9h, no próprio dia, de rascunho, sem campeão, rodada velha ou com foto', async () => {
  const cedo = await lembrete([['r1', '2026-12-29']]);
  cedo.em('2026-12-30T11:30:00.000Z'); await cedo.rodar();
  assert.equal(cedo.enviados.length, 0);
  cedo.em('2026-12-30T12:01:00.000Z'); await cedo.rodar(); // passou das 9h: agora sai
  assert.equal(cedo.enviados.length, 1);
  const nada = await lembrete([['hoje', '2026-12-30'], ['rasc', '2026-12-29', 'rascunho'], ['sem', '2026-12-29', 'sem'], ['velha', '2026-12-20'], ['foto', '2026-12-29']]);
  await nada.d.repo.gravarConfig([{ chave: 'fotosCampeoes', valor: JSON.stringify({ fotos: [{ roundId: 'foto', data: '2026-12-29', fotoUrl: 'https://f', em: '2026-12-30T01:00:00.000Z' }] }) }]);
  await nada.rodar();
  assert.equal(nada.enviados.length, 0);
  const semFotos = await lembrete([['r1', '2026-12-29']], { semArmazenamento: true });
  await semFotos.rodar();
  assert.equal(semFotos.enviados.length, 0);
});

await ta('lembrete: duas rodadas viram um aviso só; lançada com atraso ainda entra', async () => {
  const a = await lembrete([['r1', '2026-12-28'], ['r2', '2026-12-29'], ['r3', '2026-12-29']]);
  await a.rodar();
  assert.equal(a.enviados.length, 1);
  assert.match(a.enviados[0].corpo, /28\/12 e 29\/12/);
});

await ta('lembrete: grupo que não usa a galeria para de ser avisado; uma foto postada religa', async () => {
  const semanas = ['2026-12-01', '2026-12-08', '2026-12-15', '2026-12-22', '2026-12-29'];
  const a = await lembrete(semanas.map((d, i) => ['r' + i, d]));
  const diaSeguinte = async (d) => { a.em(new Date(Date.parse(d + 'T12:30:00.000Z') + 86400000).toISOString()); await a.rodar(); };
  for (const d of semanas.slice(0, 4)) await diaSeguinte(d);
  assert.equal(a.enviados.length, FOTO_LEMBRETE_DESISTE);
  await a.d.repo.gravarConfig([{ chave: 'fotosCampeoes', valor: JSON.stringify({ fotos: [{ roundId: 'r3', data: semanas[3], fotoUrl: 'https://f', em: '2026-12-24T12:00:00.000Z' }] }) }]);
  await diaSeguinte(semanas[4]);
  assert.equal(a.enviados.length, FOTO_LEMBRETE_DESISTE + 1);
});

fim();
