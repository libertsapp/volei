// 🏆 Campeões do ano (v22.1): organizador/admin posta a foto do campeão e do vice; a leitura do app devolve
// settings.destaqueAno só quando há ao menos uma foto (sem ela a resposta fica igual à de antes).
import assert from 'node:assert/strict';
import { ta, fim } from './executor.mjs';
import { fixture } from './fixture.mjs';
import { criarRepoMemoria } from '../../backend/repo-memoria.js';
import { criarArmazenamentoMemoria } from '../../backend/armazenamento-memoria.js';
import { criarHandler } from '../../backend/handler.js';
import { PERMISSOES } from '../../backend/permissoes.js';

const TOKENS = {
  'tok-a': { ok: true, email: 'a@exemplo.com', nome: 'A' }, // admin
  'tok-b': { ok: true, email: 'b@exemplo.com', nome: 'B' }, // organizador
  'tok-c': { ok: true, email: 'c@exemplo.com', nome: 'C' }  // jogador
};
const verificarToken = async (t) => (!t ? { ok: false, erro: 'Sem token de login. Entre com sua conta Google.' } : TOKENS[t] || { ok: false, erro: 'inválido' });
const novo = () => {
  const armazenamento = criarArmazenamentoMemoria();
  const repo = criarRepoMemoria(structuredClone(fixture));
  return { armazenamento, repo, h: criarHandler({ repo, config: { adminPassword: '' }, verificarToken, armazenamento, avisar: () => {} }) };
};
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64');
const chave = async (repo, k) => ((await repo.lerConfig()).find((c) => c.chave === k) || {}).valor;
const post = (h, corpo, idToken = 'tok-b') => h.post({ action: 'salvarDestaqueAno', idToken, ...corpo });

await ta('permissão: organizador e admin', () => {
  assert.deepEqual(PERMISSOES.salvarDestaqueAno, ['organizador', 'admin']);
});

await ta('sem foto: settings não traz destaqueAno (resposta igual à de antes)', async () => {
  const { h } = novo();
  assert.equal('destaqueAno' in (await h.get()).settings, false);
  await post(h, { ano: '2026', campeaoNome: 'Fulano' }); // só textos, sem foto: ainda não aparece
  assert.equal('destaqueAno' in (await h.get()).settings, false);
});

await ta('organizador posta campeão com ano e nomes; leitura do app devolve tudo', async () => {
  const { h, armazenamento } = novo();
  const r = await post(h, { posicao: 'campeao', base64: jpeg, ano: '2026', campeaoNome: '  Time   do\nFulano ', viceNome: 'Time do Beltrano' });
  assert.equal(r.status, 'ok');
  assert.match(r.destaqueAno.campeao.url, /^https:\/\/exemplo\.test\/fotos\/destaque-\d+-[0-9a-f]{8}\.jpg/);
  assert.equal(r.destaqueAno.campeao.nome, 'Time do Fulano');
  assert.deepEqual(r.destaqueAno.vice, { url: '', nome: 'Time do Beltrano' });
  assert.equal(r.destaqueAno.ano, '2026');
  assert.equal(armazenamento.arquivos.size, 1);
  assert.deepEqual((await h.get()).settings.destaqueAno, r.destaqueAno);
});

await ta('vice entra sem mexer no campeão; trocar a foto apaga a antiga', async () => {
  const { h, repo, armazenamento } = novo();
  await post(h, { posicao: 'campeao', base64: jpeg });
  const camp = await chave(repo, 'destaqueCampeaoArquivo');
  await post(h, { posicao: 'vice', base64: jpeg }, 'tok-a');
  const vice1 = await chave(repo, 'destaqueViceArquivo');
  await new Promise((r) => setTimeout(r, 2)); // carimbo diferente no nome
  const r = await post(h, { posicao: 'vice', base64: jpeg });
  const vice2 = await chave(repo, 'destaqueViceArquivo');
  assert.notEqual(vice1, vice2);
  assert.deepEqual([...armazenamento.arquivos.keys()].sort(), [camp, vice2].sort());
  assert.ok(r.destaqueAno.campeao.url && r.destaqueAno.vice.url);
});

await ta('tirar uma foto: some só ela; tirar tudo: limpa chaves e arquivos', async () => {
  const { h, repo, armazenamento } = novo();
  await post(h, { posicao: 'campeao', base64: jpeg, ano: '2026', campeaoNome: 'A' });
  await post(h, { posicao: 'vice', base64: jpeg, viceNome: 'B' });
  const r1 = await post(h, { posicao: 'vice', removerFoto: true });
  assert.equal(r1.destaqueAno.vice.url, '');
  assert.equal(r1.destaqueAno.vice.nome, 'B'); // o nome fica (pode subir outra foto)
  assert.equal(armazenamento.arquivos.size, 1);
  const r2 = await post(h, { apagarTudo: true });
  assert.deepEqual(r2, { status: 'ok', destaqueAno: null });
  assert.equal(armazenamento.arquivos.size, 0);
  assert.equal(await chave(repo, 'destaqueAno'), '');
  assert.equal(await chave(repo, 'destaqueCampeaoNome'), '');
  assert.equal('destaqueAno' in (await h.get()).settings, false);
});

await ta('jogador e visitante recusados, nada gravado', async () => {
  const { h, armazenamento } = novo();
  assert.match((await post(h, { posicao: 'campeao', base64: jpeg }, 'tok-c')).error, /permissão/i);
  assert.ok((await h.post({ action: 'salvarDestaqueAno', posicao: 'campeao', base64: jpeg })).error);
  assert.equal(armazenamento.arquivos.size, 0);
  assert.equal('destaqueAno' in (await h.get()).settings, false);
});

await ta('entradas inválidas: posição, ano, não-JPEG, vazio, base64 quebrado, grande demais, nada pra salvar', async () => {
  const { h, armazenamento } = novo();
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2]).toString('base64');
  assert.match((await post(h, { posicao: 'terceiro', base64: jpeg })).error, /Posição/);
  assert.match((await post(h, { ano: '26' })).error, /Ano/);
  assert.match((await post(h, { posicao: 'campeao', base64: png })).error, /JPEG/);
  assert.ok((await post(h, { posicao: 'campeao', base64: '' })).error);
  assert.ok((await post(h, { posicao: 'campeao', base64: '###' })).error);
  const grande = Buffer.alloc(301 * 1024, 0xff).toString('base64');
  assert.match((await post(h, { posicao: 'campeao', base64: grande })).error, /grande/);
  assert.match((await post(h, {})).error, /Nada/);
  assert.equal(armazenamento.arquivos.size, 0);
});

await ta('nome longo é cortado em 60 caracteres', async () => {
  const { h, repo } = novo();
  await post(h, { campeaoNome: 'x'.repeat(200) });
  assert.equal((await chave(repo, 'destaqueCampeaoNome')).length, 60);
});

fim();
