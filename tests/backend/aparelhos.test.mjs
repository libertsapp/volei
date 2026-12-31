// 📱 App instalado e notificações na página Contas (v30.9): o app instalado se identifica ao abrir; a lista de contas diz quem usa
// o app e quem recebe notificação, só para organizador e admin. Nada disso sai no GET público.
import assert from 'node:assert/strict';
import { ta, fim } from './executor.mjs';
import { fixture } from './fixture.mjs';
import { criarRepoMemoria } from '../../backend/repo-memoria.js';
import { criarHandler } from '../../backend/handler.js';

const T0 = new Date('2026-12-31T15:00:00.000Z');
const TOKENS = {
  'tok-a': { ok: true, email: 'a@exemplo.com', nome: 'A' }, // admin
  'tok-b': { ok: true, email: 'b@exemplo.com', nome: 'B' }, // organizador
  'tok-c': { ok: true, email: 'c@exemplo.com', nome: 'C' }  // jogador
};
const sub = (n) => ({ endpoint: 'https://push.exemplo/' + n, keys: { p256dh: 'p', auth: 'a' } });
function novo(extra = {}) {
  let agora = T0;
  const avisos = [];
  const repo = Object.assign(criarRepoMemoria(structuredClone(fixture)), extra);
  const h = criarHandler({ repo, relogio: () => agora, config: { adminPassword: '' }, enviarPush: async () => ({ ok: true }),
    verificarToken: async (t) => TOKENS[t] || { ok: false, erro: 'inválido' }, avisar: (m) => avisos.push(m) });
  const listar = async (tok = 'tok-a') => h.post({ action: 'listarUsuarios', idToken: tok });
  const de = async (email, tok) => (await listar(tok)).usuarios.find((u) => u.email === email).aparelho;
  return { h, repo, avisos, listar, de, andar: (min) => { agora = new Date(agora.getTime() + min * 60000); } };
}

await ta('abrir pelo app instalado registra (no login e ao voltar); pelo navegador não registra nem apaga', async () => {
  const { h, de, andar } = novo();
  assert.deepEqual(await de('c@exemplo.com'), { app: '', avisos: 0, bloqueado: false });
  const { sessao } = await h.post({ action: 'loginGoogle', idToken: 'tok-c' });
  assert.equal((await de('c@exemplo.com')).app, '', 'login pelo navegador');
  await h.post({ action: 'minhaConta', sessao, aparelho: { app: true } });
  assert.equal((await de('c@exemplo.com')).app, T0.toISOString());
  andar(60);
  await h.post({ action: 'minhaConta', sessao });
  assert.equal((await de('c@exemplo.com')).app, T0.toISOString(), 'o computador não apaga o registro do celular');
  await h.post({ action: 'loginGoogle', idToken: 'tok-c', aparelho: { app: true, bloqueado: true } });
  assert.deepEqual(await de('c@exemplo.com'), { app: new Date(T0.getTime() + 3600000).toISOString(), avisos: 0, bloqueado: true });
});

await ta('conta que acabou de nascer pelo app instalado também aparece', async () => {
  const { h, de } = novo();
  TOKENS['tok-n'] = { ok: true, email: 'Nova@Exemplo.com', nome: 'Nova' };
  await h.post({ action: 'loginGoogle', idToken: 'tok-n', aparelho: { app: true } });
  assert.equal((await de('nova@exemplo.com')).app, T0.toISOString());
});

await ta('notificações: conta os aparelhos de cada conta, separa os sem conta e some na hora ao desligar', async () => {
  const { h, listar, de } = novo();
  await h.post({ action: 'inscreverPush', inscricao: sub(1), idToken: 'tok-c' });
  await h.post({ action: 'inscreverPush', inscricao: sub(2), idToken: 'tok-c' });
  await h.post({ action: 'inscreverPush', inscricao: sub(3) });
  assert.equal((await de('c@exemplo.com')).avisos, 2);
  assert.equal((await listar()).avisosSemConta, 1);
  assert.deepEqual(await h.post({ action: 'desinscreverPush', endpoint: sub(1).endpoint }), { status: 'ok' });
  await h.post({ action: 'desinscreverPush', endpoint: sub(3).endpoint });
  assert.equal((await de('c@exemplo.com')).avisos, 1);
  assert.equal((await listar()).avisosSemConta, 0);
  assert.ok((await h.post({ action: 'desinscreverPush' })).error);
});

await ta('só organizador e admin veem; organizador segue sem ver cargo; nada no GET público', async () => {
  const { h, listar, de } = novo();
  await h.post({ action: 'loginGoogle', idToken: 'tok-c', aparelho: { app: true } });
  assert.ok((await listar('tok-c')).error);
  assert.equal((await de('c@exemplo.com', 'tok-b')).app, T0.toISOString());
  assert.equal((await listar('tok-b')).usuarios.some((u) => 'perfil' in u), false);
  const publico = JSON.stringify(await h.get());
  assert.equal(/aparelho|c@exemplo\.com/.test(publico), false);
});

await ta('conta removida leva o registro junto', async () => {
  const { h, repo } = novo();
  await h.post({ action: 'loginGoogle', idToken: 'tok-c', aparelho: { app: true } });
  assert.equal((await repo.lerConfig()).filter((c) => c.chave.startsWith('aparelho:')).length, 1);
  assert.equal((await h.post({ action: 'removerUsuario', idToken: 'tok-a', email: 'c@exemplo.com' })).status, 'ok');
  assert.equal((await repo.lerConfig()).filter((c) => c.chave.startsWith('aparelho:')).length, 0);
});

await ta('falha ao gravar ou ler não derruba o login nem a lista', async () => {
  const a = novo({ gravarConfig: async () => { throw new Error('banco piscou'); } });
  assert.equal((await a.h.post({ action: 'loginGoogle', idToken: 'tok-c', aparelho: { app: true } })).status, 'ok');
  const b = novo({ lerPushInscricoes: async () => { throw new Error('banco piscou'); } });
  const r = await b.listar();
  assert.equal(r.usuarios.length, 3);
  assert.equal('aparelho' in r.usuarios[0] || 'avisosSemConta' in r, false);
  assert.ok(b.avisos.length);
  const c = novo();
  await c.repo.gravarConfig([{ chave: 'aparelho:c@exemplo.com', valor: '{estragado' }]);
  assert.equal((await c.de('c@exemplo.com')).app, '');
});

await ta('entrada estranha do app é ignorada', async () => {
  const { h, repo } = novo();
  for (const aparelho of ['x', 1, [], { app: 'sim' }, { app: false }, null]) await h.post({ action: 'loginGoogle', idToken: 'tok-c', aparelho });
  assert.equal((await repo.lerConfig()).some((c) => c.chave.startsWith('aparelho:')), false);
});
fim();
