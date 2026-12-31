// 💬 Bate-papo do grupo (v29.0). Rodar: node tests/backend/chat.test.mjs
import assert from 'node:assert/strict';
import { ta, fim } from './executor.mjs';
import { criarRepoMemoria } from '../../backend/repo-memoria.js';
import { criarHandler } from '../../backend/handler.js';
import { inscreverPush } from '../../backend/notificacoes.js';
import { CHAT_PUSH_GRUPO_MIN, CHAT_PUSH_DM_MIN, MAX_MSG_CHAT, MAX_MSGS_CHAT, MAX_MSGS_DM, MAX_CHAT_POR_5MIN, lerChatBruto, chaveDaConversa } from '../../backend/chat.js';

const conta = (email, jogador, perfil = 'jogador') => ({ email, nome: email, perfil, jogador_id: jogador, jogador_id_pendente: null, criado_em: '2026-09-01T10:00:00+00:00' });
function ambiente() {
  const ids = ['ana', 'bia', 'caio'];
  const repo = criarRepoMemoria({
    jogadores: ids.map((id, i) => ({ id, nome: id, apelido: '', convidado: false, removido: false, ordem: i + 1 })),
    usuarios: ids.map((id) => conta(id + '@x.com', id)).concat([conta('semvinculo@x.com', null), conta('org@x.com', null, 'organizador'), conta('adm@x.com', 'caio', 'admin')])
  });
  let agora = new Date('2026-12-30T22:00:00.000Z');
  let n = 0;
  const enviados = [];
  const d = { repo, enviarPush: async (insc, payload) => { enviados.push({ para: insc.email, ...JSON.parse(payload) }); }, relogio: () => agora, gerarId: () => 'id' + (++n), config: { adminPassword: '' },
    verificarToken: async (tok) => (tok ? { ok: true, email: tok, nome: tok } : { ok: false, erro: 'Entre com sua conta Google.' }) };
  const h = criarHandler(d);
  const como = (email, action, extra) => h.post({ action, idToken: email, ...extra });
  return { d, h, como, enviados, avancar: (min) => { agora = new Date(agora.getTime() + min * 60000); } };
}

await ta('GET sem conversa não traz a chave chat; com conversa traz só { v }, nunca as mensagens nem a chave nas configurações', async () => {
  const { h, como } = ambiente();
  assert.equal('chat' in (await h.get()), false);
  const r = await como('ana@x.com', 'enviarChat', { texto: 'segredo da galera' });
  assert.equal(r.status, 'ok');
  const g = await h.get();
  assert.deepEqual(g.chat, { v: 1, dm: 0 });
  assert.equal(JSON.stringify(g).includes('segredo da galera'), false);
});

await ta('ler e escrever pedem login com vínculo aprovado', async () => {
  const { h, como } = ambiente();
  assert.ok((await h.post({ action: 'lerChat' })).error);
  assert.ok((await h.post({ action: 'enviarChat', texto: 'oi' })).error);
  assert.match((await como('semvinculo@x.com', 'lerChat')).error, /Vincule/);
  assert.match((await como('semvinculo@x.com', 'enviarChat', { texto: 'oi' })).error, /Vincule/);
  assert.match((await como('org@x.com', 'lerChat')).error, /Vincule/); // organizador sem jogador também não lê
});

await ta('enviar devolve a conversa; ler com o mesmo v responde igual; com v velho devolve tudo', async () => {
  const { como } = ambiente();
  const a = await como('ana@x.com', 'enviarChat', { texto: '  oi   galera \n\n\n\n bora?  ' });
  assert.equal(a.msgs.length, 1);
  assert.equal(a.msgs[0].texto, 'oi galera\n\nbora?');
  assert.equal(a.msgs[0].jogadorId, 'ana');
  assert.equal('email' in a.msgs[0], false);
  const b = await como('bia@x.com', 'enviarChat', { texto: 'bora' });
  assert.equal(b.v, 2);
  assert.deepEqual(await como('ana@x.com', 'lerChat', { v: 2 }), { status: 'ok', com: '', v: 2, igual: true });
  const l = await como('ana@x.com', 'lerChat', { v: 1 });
  assert.deepEqual(l.msgs.map((m) => m.texto), ['oi galera\n\nbora?', 'bora']);
  assert.equal((await como('ana@x.com', 'lerChat')).msgs.length, 2);
});

await ta('mensagem vazia é recusada e a longa é cortada', async () => {
  const { como } = ambiente();
  assert.ok((await como('ana@x.com', 'enviarChat', { texto: '   \n ' })).error);
  const r = await como('ana@x.com', 'enviarChat', { texto: 'x'.repeat(MAX_MSG_CHAT + 50) });
  assert.equal(r.msgs[0].texto.length, MAX_MSG_CHAT);
});

await ta('limite por pessoa em 5 minutos; depois libera', async () => {
  const { como, avancar } = ambiente();
  for (let i = 0; i < MAX_CHAT_POR_5MIN; i++) assert.equal((await como('ana@x.com', 'enviarChat', { texto: 'm' + i })).status, 'ok');
  assert.match((await como('ana@x.com', 'enviarChat', { texto: 'mais uma' })).error, /Calma/);
  assert.equal((await como('bia@x.com', 'enviarChat', { texto: 'eu posso' })).status, 'ok');
  avancar(6);
  assert.equal((await como('ana@x.com', 'enviarChat', { texto: 'voltei' })).status, 'ok');
});

await ta('guarda só as últimas mensagens', async () => {
  const { d, como, avancar } = ambiente();
  await d.repo.gravarConfig([{ chave: 'chat', valor: JSON.stringify({ v: 7, msgs: Array.from({ length: MAX_MSGS_CHAT }, (_, i) => ({ id: 'a' + i, jogadorId: 'bia', texto: 't' + i, em: '2026-12-01T10:00:00.000Z' })) }) }]);
  avancar(1);
  const r = await como('ana@x.com', 'enviarChat', { texto: 'nova' });
  assert.equal(r.msgs.length, MAX_MSGS_CHAT);
  assert.equal(r.msgs[0].id, 'a1');
  assert.equal(r.msgs[r.msgs.length - 1].texto, 'nova');
  assert.equal(r.v, 8);
});

await ta('apagar: o autor apaga a própria, outro jogador não, organizador e admin apagam qualquer uma', async () => {
  const { d, como } = ambiente();
  const a = await como('ana@x.com', 'enviarChat', { texto: 'um' });
  await como('ana@x.com', 'enviarChat', { texto: 'dois' });
  await como('ana@x.com', 'enviarChat', { texto: 'tres' });
  const [m1, m2, m3] = (await como('ana@x.com', 'lerChat')).msgs.map((m) => m.id);
  assert.equal(a.msgs[0].id, m1);
  assert.match((await como('bia@x.com', 'removerChat', { id: m1 })).error, /Só quem escreveu/);
  assert.ok((await d.repo.lerConfig()) && (await como('semvinculo@x.com', 'removerChat', { id: m1 })).error);
  const r1 = await como('ana@x.com', 'removerChat', { id: m1 });
  assert.deepEqual(r1.msgs.map((m) => m.id), [m2, m3]);
  const r2 = await como('org@x.com', 'removerChat', { id: m2 }); // organizador sem vínculo: apaga, mas não recebe a conversa
  assert.equal(r2.status, 'ok');
  assert.equal('msgs' in r2, false);
  const r3 = await como('adm@x.com', 'removerChat', { id: m3 });
  assert.deepEqual(r3.msgs, []);
  assert.match((await como('adm@x.com', 'removerChat', { id: m3 })).error, /não existe/);
  assert.equal(lerChatBruto(await d.repo.lerConfig()).v, 6);
});

// ---------- conversa particular ----------
await ta('particular: só os dois leem; o GET não mostra nada além dos contadores; terceiro, organizador e admin não leem', async () => {
  const { h, como } = ambiente();
  const r = await como('ana@x.com', 'enviarChat', { com: 'bia', texto: 'segredo só nosso' });
  assert.equal(r.status, 'ok');
  assert.equal(r.com, 'bia');
  assert.deepEqual(r.msgs.map((m) => [m.jogadorId, m.texto]), [['ana', 'segredo só nosso']]);
  const g = await h.get();
  assert.deepEqual(g.chat, { v: 0, dm: 1 });
  assert.equal(JSON.stringify(g).includes('segredo só nosso'), false);
  // a Bia lê pedindo a conversa "com ana": é a mesma
  assert.deepEqual((await como('bia@x.com', 'lerChat', { com: 'ana' })).msgs.map((m) => m.texto), ['segredo só nosso']);
  // o Caio (que também é a conta do admin) pedindo "com ana" ou "com bia" cai na conversa DELE com cada uma: vazia
  assert.deepEqual((await como('caio@x.com', 'lerChat', { com: 'ana' })).msgs, []);
  assert.deepEqual((await como('adm@x.com', 'lerChat', { com: 'bia' })).msgs, []);
  assert.match((await como('org@x.com', 'lerChat', { com: 'ana' })).error, /Vincule/);
  assert.match((await como('semvinculo@x.com', 'lerChat', { com: 'ana' })).error, /Vincule/);
  // a sala do grupo continua vazia
  assert.deepEqual((await como('ana@x.com', 'lerChat')).msgs, []);
});

await ta('particular: não dá pra falar sozinho, com id inválido, com quem saiu do grupo nem com quem não tem conta', async () => {
  const { d, como } = ambiente();
  assert.match((await como('ana@x.com', 'enviarChat', { com: 'ana', texto: 'oi' })).error, /inválida/);
  assert.match((await como('ana@x.com', 'enviarChat', { com: 'a|b', texto: 'oi' })).error, /inválida/);
  assert.match((await como('ana@x.com', 'enviarChat', { com: 'fantasma', texto: 'oi' })).error, /não está mais/);
  await d.repo.inserirJogador({ id: 'davi', nome: 'Davi', apelido: null, foto: null, estrelas: 3, sexo: 'M', porte: null, ordem: 9 });
  assert.match((await como('ana@x.com', 'enviarChat', { com: 'davi', texto: 'oi' })).error, /conta vinculada/);
});

await ta('particular: resumo lista só as minhas conversas, a mais recente primeiro, e responde igual com o mesmo contador', async () => {
  const { como, avancar } = ambiente();
  await como('ana@x.com', 'enviarChat', { com: 'bia', texto: 'oi bia' });
  avancar(1);
  await como('caio@x.com', 'enviarChat', { com: 'ana', texto: 'oi ana' });
  avancar(1);
  await como('bia@x.com', 'enviarChat', { com: 'caio', texto: 'entre nós dois' });
  const ana = await como('ana@x.com', 'resumoChat');
  assert.equal(ana.dm, 3);
  assert.deepEqual(ana.conversas.map((c) => [c.com, c.texto, c.de, c.v]), [['caio', 'oi ana', 'caio', 1], ['bia', 'oi bia', 'ana', 1]]);
  assert.equal(JSON.stringify(ana).includes('entre nós dois'), false);
  assert.deepEqual((await como('bia@x.com', 'resumoChat')).conversas.map((c) => c.com), ['caio', 'ana']);
  assert.deepEqual(await como('ana@x.com', 'resumoChat', { dm: 3 }), { status: 'ok', v: 0, dm: 3, igual: true });
  assert.match((await como('semvinculo@x.com', 'resumoChat')).error, /Vincule/);
});

await ta('particular: só o autor apaga (admin não); apagada a última, a conversa some do resumo; limite de mensagens próprio', async () => {
  const { d, como } = ambiente();
  const r = await como('ana@x.com', 'enviarChat', { com: 'bia', texto: 'ops' });
  const id = r.msgs[0].id;
  assert.match((await como('bia@x.com', 'removerChat', { com: 'ana', id })).error, /Só quem escreveu pode/);
  assert.match((await como('adm@x.com', 'removerChat', { com: 'ana', id })).error, /não existe/); // o admin (Caio) só alcança a conversa dele
  assert.match((await como('adm@x.com', 'removerChat', { id })).error, /não existe/);            // e na sala do grupo ela não está
  assert.match((await como('org@x.com', 'removerChat', { com: 'ana', id })).error, /Vincule/);
  const ap = await como('ana@x.com', 'removerChat', { com: 'bia', id });
  assert.deepEqual(ap.msgs, []);
  assert.deepEqual((await como('bia@x.com', 'resumoChat')).conversas, []);
  assert.equal(lerChatBruto(await d.repo.lerConfig()).dm, 2);
  await d.repo.gravarConfig([{ chave: chaveDaConversa('bia', 'ana'), valor: JSON.stringify({ v: 5, msgs: Array.from({ length: MAX_MSGS_DM }, (_, i) => ({ id: 'a' + i, jogadorId: 'bia', texto: 't' + i, em: '2026-12-01T10:00:00.000Z' })) }) }]);
  const cheio = await como('ana@x.com', 'enviarChat', { com: 'bia', texto: 'nova' });
  assert.equal(cheio.msgs.length, MAX_MSGS_DM);
  assert.equal(cheio.msgs[0].id, 'a1');
  assert.equal(chaveDaConversa('bia', 'ana'), chaveDaConversa('ana', 'bia'));
});

// ---------- notificação no celular (v29.1) ----------
const aparelho = (d, email) => inscreverPush(d, { endpoint: 'https://push/' + email, keys: { p256dh: 'k', auth: 'a' } }, email);

await ta('push particular: só a outra pessoa recebe, com o nome de quem escreveu; no máximo um aviso por minuto', async () => {
  const { d, como, enviados, avancar } = ambiente();
  for (const e of ['ana@x.com', 'bia@x.com', 'caio@x.com', 'adm@x.com']) await aparelho(d, e);
  await como('ana@x.com', 'enviarChat', { com: 'bia', texto: 'oi\nbia' });
  assert.deepEqual(enviados, [{ para: 'bia@x.com', titulo: '💬 ana (particular)', corpo: 'oi bia', chat: 'ana' }]); // chat = a conversa que o toque abre
  await como('ana@x.com', 'enviarChat', { com: 'bia', texto: 'de novo' });
  assert.equal(enviados.length, 1); // dentro do mesmo minuto: não avisa outra vez
  avancar(CHAT_PUSH_DM_MIN + 1);
  await como('bia@x.com', 'enviarChat', { com: 'ana', texto: 'oi ana' });
  assert.deepEqual(enviados[1], { para: 'ana@x.com', titulo: '💬 bia (particular)', corpo: 'oi ana', chat: 'bia' });
  assert.equal(enviados.length, 2);
});

await ta('push do grupo: vai pra quem tem conta vinculada, menos quem escreveu e quem não tem vínculo; um aviso a cada 10 minutos', async () => {
  const { d, como, enviados, avancar } = ambiente();
  for (const e of ['ana@x.com', 'bia@x.com', 'caio@x.com', 'semvinculo@x.com', 'org@x.com']) await aparelho(d, e);
  await como('ana@x.com', 'enviarChat', { texto: 'bora terça?' });
  assert.deepEqual(enviados.map((x) => x.para).sort(), ['bia@x.com', 'caio@x.com']);
  assert.deepEqual([enviados[0].titulo, enviados[0].corpo, enviados[0].chat], ['💬 Bate-papo do grupo', 'ana: bora terça?', 'g']);
  avancar(2);
  await como('bia@x.com', 'enviarChat', { texto: 'bora' });
  assert.equal(enviados.length, 2); // conversa quente: sem aviso novo
  avancar(CHAT_PUSH_GRUPO_MIN);
  await como('bia@x.com', 'enviarChat', { texto: 'e aí?' });
  assert.deepEqual(enviados.slice(2).map((x) => x.para).sort(), ['ana@x.com', 'caio@x.com']);
});

await ta('push que falha não derruba o envio da mensagem', async () => {
  const { d, como } = ambiente();
  await aparelho(d, 'bia@x.com');
  d.enviarPush = async () => { throw new Error('serviço fora'); };
  const r = await como('ana@x.com', 'enviarChat', { com: 'bia', texto: 'chega mesmo assim' });
  assert.equal(r.status, 'ok');
  assert.equal(r.msgs.length, 1);
});

// ---------- reações (v29.2) ----------
await ta('reação no grupo: põe, soma de várias pessoas, tira ao tocar de novo; emoji fora da lista é recusado', async () => {
  const { como } = ambiente();
  const id = (await como('ana@x.com', 'enviarChat', { texto: 'ganhamos!' })).msgs[0].id;
  let r = await como('bia@x.com', 'reagirChat', { id, e: '🔥' });
  assert.deepEqual(r.msgs[0].r, { '🔥': ['bia'] });
  r = await como('caio@x.com', 'reagirChat', { id, e: '🔥' });
  r = await como('caio@x.com', 'reagirChat', { id, e: '👍' });
  assert.deepEqual(r.msgs[0].r, { '🔥': ['bia', 'caio'], '👍': ['caio'] });
  r = await como('bia@x.com', 'reagirChat', { id, e: '🔥' });
  assert.deepEqual(r.msgs[0].r, { '🔥': ['caio'], '👍': ['caio'] });
  await como('caio@x.com', 'reagirChat', { id, e: '🔥' });
  r = await como('caio@x.com', 'reagirChat', { id, e: '👍' });
  assert.equal('r' in r.msgs[0], false); // sem reação nenhuma, o campo some
  assert.match((await como('ana@x.com', 'reagirChat', { id, e: '💩' })).error, /inválida/);
  assert.match((await como('ana@x.com', 'reagirChat', { id: 'nao-existe', e: '👍' })).error, /não existe/);
  assert.match((await como('semvinculo@x.com', 'reagirChat', { id, e: '👍' })).error, /Vincule/);
  assert.ok((await ambiente().h.post({ action: 'reagirChat', id, e: '👍' })).error);
});

await ta('reação na particular: só os dois alcançam a mensagem; não manda notificação', async () => {
  const { d, como, enviados } = ambiente();
  await aparelho(d, 'ana@x.com'); await aparelho(d, 'bia@x.com');
  const id = (await como('ana@x.com', 'enviarChat', { com: 'bia', texto: 'segredo' })).msgs[0].id;
  const antes = enviados.length;
  const r = await como('bia@x.com', 'reagirChat', { com: 'ana', id, e: '❤️' });
  assert.deepEqual(r.msgs[0].r, { '❤️': ['bia'] });
  assert.equal(enviados.length, antes);
  assert.match((await como('caio@x.com', 'reagirChat', { com: 'ana', id, e: '👍' })).error, /não existe/); // cai na conversa dele com a Ana
  assert.match((await como('caio@x.com', 'reagirChat', { id, e: '👍' })).error, /não existe/);             // e no grupo ela não está
  assert.deepEqual((await como('ana@x.com', 'lerChat', { com: 'bia' })).msgs[0].r, { '❤️': ['bia'] });
});

const comAparelho = async (d, ...emails) => { for (const e of emails) await inscreverPush(d, { endpoint: 'https://push/' + e, keys: { p256dh: 'a', auth: 'b' } }, e); };

await ta('silenciar o grupo: só quem silenciou deixa de ser avisado; religar volta', async () => {
  const { d, como, enviados, avancar } = ambiente();
  await comAparelho(d, 'ana@x.com', 'bia@x.com', 'adm@x.com');
  assert.deepEqual((await como('bia@x.com', 'silenciarChat', { silenciar: true })).silenciadas, ['g']);
  await como('ana@x.com', 'enviarChat', { texto: 'oi' });
  assert.deepEqual(enviados.map((e) => e.para), ['adm@x.com']);
  // a particular com a bia continua avisando
  await como('ana@x.com', 'enviarChat', { com: 'bia', texto: 'psiu' });
  assert.equal(enviados.at(-1).para, 'bia@x.com');
  assert.deepEqual((await como('bia@x.com', 'silenciarChat', { silenciar: false })).silenciadas, []);
  avancar(CHAT_PUSH_GRUPO_MIN + 1);
  await como('ana@x.com', 'enviarChat', { texto: 'oi de novo' });
  assert.deepEqual(enviados.slice(2).map((e) => e.para).sort(), ['adm@x.com', 'bia@x.com']);
});

await ta('silenciar uma particular: a mensagem chega, o celular não toca e quem escreveu não fica sabendo', async () => {
  const { d, como, enviados } = ambiente();
  await comAparelho(d, 'ana@x.com', 'bia@x.com');
  await como('bia@x.com', 'silenciarChat', { com: 'ana', silenciar: true });
  const r = await como('ana@x.com', 'enviarChat', { com: 'bia', texto: 'oi' });
  assert.equal(enviados.length, 0);
  assert.equal(JSON.stringify(r).includes('silenci'), false);
  assert.equal((await como('bia@x.com', 'lerChat', { com: 'ana' })).msgs.length, 1);
  await como('bia@x.com', 'silenciarChat', { com: 'ana', silenciar: false });
});

await ta('o que cada um silenciou só aparece pra ele, nunca no GET; pedido inválido ou sem login é recusado', async () => {
  const { h, como } = ambiente();
  await como('bia@x.com', 'silenciarChat', { com: 'ana', silenciar: true });
  assert.deepEqual((await como('bia@x.com', 'resumoChat')).silenciadas, ['ana']);
  assert.deepEqual((await como('bia@x.com', 'resumoChat', { dm: 0 })).silenciadas, ['ana']);
  assert.equal('silenciadas' in (await como('ana@x.com', 'resumoChat')), false);
  assert.equal(JSON.stringify(await h.get()).toLowerCase().includes('silenc'), false);
  assert.ok((await h.post({ action: 'silenciarChat', silenciar: true })).error);
  assert.ok((await como('bia@x.com', 'silenciarChat', { silenciar: 'sim' })).error);
  assert.ok((await como('bia@x.com', 'silenciarChat', { com: 'bia', silenciar: true })).error);
});

fim();
