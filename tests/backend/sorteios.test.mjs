// 🎲 Últimos sorteios (v23.4): organizador e admin guardam e leem os 3 sorteios mais recentes; a leitura pública do app
// (GET) não traz nada disso (o convidado guardado leva a nota dele).
import assert from 'node:assert/strict';
import { ta, fim } from './executor.mjs';
import { fixture } from './fixture.mjs';
import { criarRepoMemoria } from '../../backend/repo-memoria.js';
import { criarHandler } from '../../backend/handler.js';
import { PERMISSOES } from '../../backend/permissoes.js';
import { lerSorteios, LIMITE_SORTEIOS } from '../../backend/sorteios.js';

const TOKENS = {
  'tok-a': { ok: true, email: 'a@exemplo.com', nome: 'A' }, // admin
  'tok-b': { ok: true, email: 'b@exemplo.com', nome: 'B' }, // organizador
  'tok-c': { ok: true, email: 'c@exemplo.com', nome: 'C' }  // jogador
};
const verificarToken = async (t) => (!t ? { ok: false, erro: 'Sem token de login. Entre com sua conta Google.' } : TOKENS[t] || { ok: false, erro: 'inválido' });
let hora = Date.parse('2026-12-29T23:00:00.000Z');
const novo = () => {
  const repo = criarRepoMemoria(structuredClone(fixture));
  return { repo, h: criarHandler({ repo, config: { adminPassword: '' }, verificarToken, avisar: () => {}, relogio: () => new Date(hora += 60000) }) };
};
const sorteio = (id, times) => ({ id, times: times || [[{ id: 'p1' }, { id: 'p2' }], [{ id: 'p3' }, { id: 'g1', convidado: true, nome: '  Zé   do Bar ', sexo: 'M', estrelas: 9 }]] });

await ta('permissão: organizador e admin (salvar e listar)', () => {
  assert.deepEqual(PERMISSOES.salvarSorteio, ['organizador', 'admin']);
  assert.deepEqual(PERMISSOES.listarSorteios, ['organizador', 'admin']);
});

await ta('jogador comum não salva nem lê; sem login também não', async () => {
  const { h } = novo();
  assert.match((await h.post({ action: 'salvarSorteio', idToken: 'tok-c', sorteio: sorteio('s1') })).error, /permiss/i);
  assert.match((await h.post({ action: 'listarSorteios', idToken: 'tok-c' })).error, /permiss/i);
  assert.ok((await h.post({ action: 'listarSorteios' })).error);
});

await ta('organizador salva: hora e nome são os do servidor, convidado é limpo, e a leitura pública não mostra nada', async () => {
  const { h } = novo();
  const r = await h.post({ action: 'salvarSorteio', idToken: 'tok-b', sorteio: { ...sorteio('s1'), em: '1999-01-01T00:00:00.000Z', por: 'Outro' } });
  assert.equal(r.status, 'ok');
  assert.equal(r.sorteios.length, 1);
  assert.equal(r.sorteios[0].por, 'B');
  assert.match(r.sorteios[0].em, /^2026-12-29T23:/);
  assert.deepEqual(r.sorteios[0].times, [[{ id: 'p1' }, { id: 'p2' }], [{ id: 'p3' }, { id: 'g1', convidado: true, nome: 'Zé do Bar', sexo: 'M', estrelas: 5 }]]);
  assert.deepEqual((await h.post({ action: 'listarSorteios', idToken: 'tok-a' })).sorteios, r.sorteios); // outro admin enxerga o mesmo
  const publico = JSON.stringify(await h.get());
  assert.ok(!publico.includes('ultimosSorteios') && !publico.includes('Zé do Bar'));
});

await ta('fica só com os 3 mais recentes, o mais novo primeiro; mesmo id troca em vez de duplicar', async () => {
  const { h } = novo();
  for (const id of ['s1', 's2', 's3', 's4']) await h.post({ action: 'salvarSorteio', idToken: 'tok-b', sorteio: sorteio(id) });
  let lista = (await h.post({ action: 'listarSorteios', idToken: 'tok-b' })).sorteios;
  assert.deepEqual(lista.map((s) => s.id), ['s4', 's3', 's2']);
  assert.equal(LIMITE_SORTEIOS, 3);
  // o s2 ajustado (arrastaram um jogador): volta pro topo com os times novos, sem virar um quarto
  const r = await h.post({ action: 'salvarSorteio', idToken: 'tok-a', sorteio: sorteio('s2', [[{ id: 'p9' }], [{ id: 'p8' }]]) });
  assert.deepEqual(r.sorteios.map((s) => s.id), ['s2', 's4', 's3']);
  assert.deepEqual(r.sorteios[0].times, [[{ id: 'p9' }], [{ id: 'p8' }]]);
  assert.equal(r.sorteios[0].por, 'A');
});

await ta('sorteio fora do formato é recusado e não estraga a lista; lixo no banco é ignorado', async () => {
  const { h, repo } = novo();
  await h.post({ action: 'salvarSorteio', idToken: 'tok-b', sorteio: sorteio('s1') });
  for (const ruim of [null, {}, { id: 's9' }, { id: '', times: [[{ id: 'p1' }], [{ id: 'p2' }]] }, { id: 's9', times: [[{ id: 'p1' }]] }, { id: 's9', times: [[], []] }, { id: 's9', times: 'x' }]) {
    assert.deepEqual(await h.post({ action: 'salvarSorteio', idToken: 'tok-b', sorteio: ruim }), { error: 'Sorteio inválido.' });
  }
  assert.deepEqual((await h.post({ action: 'listarSorteios', idToken: 'tok-b' })).sorteios.map((s) => s.id), ['s1']);
  assert.deepEqual(lerSorteios('isso não é json'), []);
  assert.deepEqual(lerSorteios('{"a":1}'), []);
  assert.deepEqual(lerSorteios(JSON.stringify([{ id: 'ok', em: 'x', times: [[{ id: 'p1' }, 7, null], [{ id: 'p2' }]] }, 'lixo', { id: 'sem-times' }])),
    [{ id: 'ok', em: '', por: '', times: [[{ id: 'p1' }], [{ id: 'p2' }]] }]);
  await repo.gravarConfig([{ chave: 'ultimosSorteios', valor: '[[[' }]);
  assert.deepEqual((await h.post({ action: 'listarSorteios', idToken: 'tok-b' })).sorteios, []);
});

fim();
