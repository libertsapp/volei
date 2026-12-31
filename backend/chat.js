// 💬 Bate-papo (v29.0): a sala do GRUPO e conversas PARTICULARES entre dois jogadores. Só para quem tem conta com
// vínculo APROVADO a um jogador. Sem tabela nova: cada conversa é um JSON na própria chave das configurações
// (regravado inteiro, sempre sob a trava):
//   chave "chat"            -> { v, dm, msgs }  sala do grupo; "dm" sobe a cada mudança em QUALQUER conversa particular
//   chave "chat:<idA>|<idB>" -> { v, msgs }      conversa particular (ids dos dois jogadores, em ordem alfabética)
//   msgs: [{ id, jogadorId, texto, em }]; "v" sobe a cada mudança da conversa.
// Nenhuma mensagem vai na leitura pública (GET): lá só seguem { v, dm }, pro app saber que há novidade e acender a
// bolinha. Ler, escrever e listar pedem login. Apagar: quem escreveu; na sala do grupo, também organizador/admin.
// A conversa particular só é entregue aos dois envolvidos (organizador e admin NÃO leem nem apagam pelo app).
import { texto } from './mapeadores.js';
import { identificar } from './porteiro.js';
import { lerUsuarios } from './usuarios.js';
import { enviarParaJogadores } from './notificacoes.js';

export const CHAVE_CHAT = 'chat';
export const MAX_MSG_CHAT = 500;      // letras por mensagem
export const MAX_MSGS_CHAT = 300;     // mensagens guardadas na sala do grupo (a mais antiga sai primeiro)
export const MAX_MSGS_DM = 200;       // idem, em cada conversa particular
export const MAX_CHAT_POR_5MIN = 20;  // por pessoa em cada conversa (não vira metralhadora)
// 🔔 notificação no celular (v29.1): particular avisa a outra pessoa; grupo avisa quem tem conta vinculada (menos quem escreveu).
// Pra não virar enxurrada, cada conversa avisa no máximo uma vez a cada intervalo ("avisadoEm" fica guardado junto da conversa).
export const CHAT_PUSH_GRUPO_MIN = 10;
export const CHAT_PUSH_DM_MIN = 1;
// 👍 reações nas mensagens (v29.2): em cada mensagem, r = { '<emoji>': [ids de quem reagiu] }
export const REACOES_CHAT = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '👏'];
// 🔕 silenciar (v30.4): cada pessoa desliga o AVISO NO CELULAR de uma conversa sem perder os outros avisos do app. Fica na
// chave "chatSilencio" = { '<jogadorId>': ['g' (sala do grupo) | '<id da outra pessoa>'] }. A mensagem continua chegando
// (e a bolinha acende); só não toca no celular. Só a própria pessoa fica sabendo do que silenciou.
export const CHAVE_SILENCIO = 'chatSilencio';
const ID_JOGADOR = /^[A-Za-z0-9._-]{1,60}$/;

const agoraDe = (deps) => (deps.relogio ? deps.relogio() : new Date());
const novoId = (deps) => texto(deps.gerarId ? deps.gerarId() : globalThis.crypto.randomUUID()).replace(/[^A-Za-z0-9._-]/g, '');
// mantém as quebras de linha (até duas seguidas), tira espaço repetido e corta no limite
const limpo = (v) => texto(v).replace(/\r/g, '').replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_MSG_CHAT);
export const chaveDaConversa = (a, b) => CHAVE_CHAT + ':' + [String(a), String(b)].sort().join('|');

function lerSala(config, chave) {
  const linha = (config || []).find((l) => l.chave === chave);
  let c = null;
  try { c = linha ? JSON.parse(linha.valor) : null; } catch { c = null; } // chave estragada: começa de novo
  if (!c || typeof c !== 'object') c = {};
  return { v: Number(c.v) || 0, dm: Number(c.dm) || 0, avisadoEm: texto(c.avisadoEm), msgs: Array.isArray(c.msgs) ? c.msgs : [] };
}
export const lerChatBruto = (config) => lerSala(config, CHAVE_CHAT);
function lerSilencios(config) {
  const linha = (config || []).find((l) => l.chave === CHAVE_SILENCIO);
  let s = null;
  try { s = linha ? JSON.parse(linha.valor) : null; } catch { s = null; } // chave estragada: ninguém silenciado
  return s && typeof s === 'object' && !Array.isArray(s) ? s : {};
}
const silenciadasDe = (silencios, id) => (Object.hasOwn(silencios, id) && Array.isArray(silencios[id]) ? silencios[id].map(texto) : []);
const linhaDoGrupo = (g) => ({ chave: CHAVE_CHAT, valor: JSON.stringify({ v: g.v, dm: g.dm, avisadoEm: g.avisadoEm, msgs: g.msgs }) });

// o que vai na leitura pública: só os números da última mudança. null = ninguém conversou (GET idêntico ao de antes)
export function blocoChat(t) {
  const c = lerChatBruto(t.config);
  return (c.v || c.dm) ? { v: c.v, dm: c.dm } : null;
}
function reacoesDe(m) {
  const r = {};
  for (const [e, ids] of Object.entries((m && m.r && typeof m.r === 'object') ? m.r : {})) {
    if (REACOES_CHAT.includes(e) && Array.isArray(ids) && ids.length) r[e] = ids.map(texto);
  }
  return r;
}
const paraOApp = (sala, com) => ({ status: 'ok', com: com || '', v: sala.v,
  msgs: sala.msgs.map((m) => {
    const r = reacoesDe(m);
    return { id: texto(m.id), jogadorId: texto(m.jogadorId), texto: texto(m.texto), em: texto(m.em), ...(Object.keys(r).length ? { r } : {}) };
  }) });

// quem está agindo: conta logada -> jogador do vínculo APROVADO (a mesma regra do mural e dos comentários)
async function participante(deps, b) {
  const quem = await identificar(deps, b);
  if (!quem.ok) return { error: quem.erro };
  const usuarios = await lerUsuarios(deps.repo);
  const conta = usuarios.find((u) => u.email === quem.email);
  if (!conta || !conta.jogadorId) return { error: 'Vincule sua conta a um jogador pra entrar no bate-papo.' };
  return { email: quem.email, jogadorId: String(conta.jogadorId), perfil: conta.perfil, usuarios };
}
// b.com = jogador da conversa particular (vazio = sala do grupo). Devolve { chave, com } ou { error }.
function salaPedida(e, b) {
  const com = texto(b.com);
  if (!com) return { chave: CHAVE_CHAT, com: '' };
  if (!ID_JOGADOR.test(com) || com === e.jogadorId) return { error: 'Conversa inválida.' };
  return { chave: chaveDaConversa(e.jogadorId, com), com };
}

// b: { com (opcional), v (opcional: o que o app já tem) } — com o mesmo v, responde só { igual: true }
export async function lerChat(deps, b) {
  const e = await participante(deps, b);
  if (e.error) return e;
  const s = salaPedida(e, b);
  if (s.error) return s;
  const sala = lerSala(await deps.repo.lerConfig(), s.chave);
  if (b.v !== undefined && b.v !== null && Number(b.v) === sala.v) return { status: 'ok', com: s.com, v: sala.v, igual: true };
  return paraOApp(sala, s.com);
}

// b: { dm (opcional: o que o app já tem) } — as conversas particulares de quem pede, da mais recente pra mais antiga
export async function resumoChat(deps, b) {
  const e = await participante(deps, b);
  if (e.error) return e;
  const config = await deps.repo.lerConfig();
  const g = lerChatBruto(config);
  const mudas = silenciadasDe(lerSilencios(config), e.jogadorId);
  const extra = mudas.length ? { silenciadas: mudas } : {}; // sem a chave = nenhuma conversa silenciada
  if (b.dm !== undefined && b.dm !== null && Number(b.dm) === g.dm) return { status: 'ok', v: g.v, dm: g.dm, igual: true, ...extra };
  const conversas = [];
  for (const l of config) {
    if (!texto(l.chave).startsWith(CHAVE_CHAT + ':')) continue;
    const par = texto(l.chave).slice(CHAVE_CHAT.length + 1).split('|');
    if (par.length !== 2 || !par.includes(e.jogadorId)) continue;
    const sala = lerSala(config, l.chave);
    const ultima = sala.msgs[sala.msgs.length - 1];
    if (!ultima) continue; // tudo apagado: some da lista
    conversas.push({ com: par[0] === e.jogadorId ? par[1] : par[0], v: sala.v, texto: texto(ultima.texto).slice(0, 80), em: texto(ultima.em), de: texto(ultima.jogadorId) });
  }
  conversas.sort((x, y) => y.em.localeCompare(x.em));
  return { status: 'ok', v: g.v, dm: g.dm, conversas, ...extra };
}

// b: { com (opcional: vazio = sala do grupo), silenciar (true/false) } — liga ou desliga o aviso no celular daquela conversa
export async function silenciarChat(deps, b) {
  const e = await participante(deps, b);
  if (e.error) return e;
  const s = salaPedida(e, b);
  if (s.error) return s;
  if (typeof b.silenciar !== 'boolean') return { error: 'Pedido inválido.' };
  const silencios = lerSilencios(await deps.repo.lerConfig());
  const alvo = s.com || 'g';
  const lista = silenciadasDe(silencios, e.jogadorId).filter((x) => x !== alvo);
  if (b.silenciar) lista.push(alvo);
  if (lista.length) silencios[e.jogadorId] = lista.slice(-200); else delete silencios[e.jogadorId];
  await deps.repo.gravarConfig([{ chave: CHAVE_SILENCIO, valor: JSON.stringify(silencios) }]);
  return { status: 'ok', silenciadas: lista };
}

// b: { com (opcional), texto }
export async function enviarChat(deps, b) {
  const e = await participante(deps, b);
  if (e.error) return e;
  const s = salaPedida(e, b);
  if (s.error) return s;
  const msg = limpo(b.texto);
  if (!msg) return { error: 'Escreva a mensagem.' };
  if (s.com) {
    const jogador = (await deps.repo.lerTudo()).jogadores.find((j) => String(j.id) === s.com && !j.removido);
    if (!jogador) return { error: 'Esse jogador não está mais no grupo.' };
    if (!e.usuarios.some((u) => String(u.jogadorId || '') === s.com)) return { error: 'Essa pessoa ainda não tem conta vinculada no app, então não receberia a mensagem.' };
  }
  const config = await deps.repo.lerConfig();
  const sala = lerSala(config, s.chave);
  const agora = agoraDe(deps), limite = agora.getTime() - 5 * 60000;
  if (sala.msgs.filter((m) => m.jogadorId === e.jogadorId && Date.parse(m.em) > limite).length >= MAX_CHAT_POR_5MIN) {
    return { error: 'Calma! Muitas mensagens em pouco tempo. Espere um pouquinho.' };
  }
  sala.msgs.push({ id: novoId(deps), jogadorId: e.jogadorId, texto: msg, em: agora.toISOString() });
  const max = s.com ? MAX_MSGS_DM : MAX_MSGS_CHAT;
  if (sala.msgs.length > max) sala.msgs = sala.msgs.slice(-max);
  sala.v += 1;
  // 🔔 decide ANTES de gravar se esta mensagem avisa (o horário do último aviso é gravado junto)
  const espera = (s.com ? CHAT_PUSH_DM_MIN : CHAT_PUSH_GRUPO_MIN) * 60000;
  const avisa = !(Date.parse(sala.avisadoEm) > agora.getTime() - espera);
  if (avisa) sala.avisadoEm = agora.toISOString();
  await gravarSala(deps, config, s, sala);
  if (avisa) {
    try { // o aviso no celular é bônus: nunca derruba o envio
      const eu = (await deps.repo.lerTudo()).jogadores.find((j) => String(j.id) === e.jogadorId);
      const nome = texto(eu && (eu.apelido || eu.nome)).slice(0, 30) || 'Alguém';
      const corpo = msg.replace(/\n+/g, ' ').slice(0, 140);
      const silencios = lerSilencios(config);
      const quer = (id, conversa) => !silenciadasDe(silencios, id).includes(conversa); // 🔕 quem silenciou esta conversa fica de fora
      if (s.com && !quer(s.com, e.jogadorId)) { /* a outra pessoa silenciou: não avisa, e quem escreveu não fica sabendo */ }
      else if (s.com) await enviarParaJogadores(deps, [s.com], { titulo: '💬 ' + nome + ' (particular)', corpo, chat: e.jogadorId }); // o toque abre a conversa com quem escreveu
      else {
        const outros = e.usuarios.map((u) => String(u.jogadorId || '')).filter((id) => id && id !== e.jogadorId && quer(id, 'g'));
        await enviarParaJogadores(deps, outros, { titulo: '💬 Bate-papo do grupo', corpo: nome + ': ' + corpo, chat: 'g' });
      }
    } catch { /* nada */ }
  }
  return paraOApp(sala, s.com);
}
// grava a conversa; se for particular, sobe também o contador "dm" que vai na leitura pública
async function gravarSala(deps, config, s, sala) {
  if (!s.com) return deps.repo.gravarConfig([linhaDoGrupo(sala)]);
  const g = lerChatBruto(config);
  g.dm += 1;
  await deps.repo.gravarConfig([{ chave: s.chave, valor: JSON.stringify({ v: sala.v, avisadoEm: sala.avisadoEm, msgs: sala.msgs }) }, linhaDoGrupo(g)]);
}

// b: { com (opcional), id, e } — põe ou tira a reação de quem pede naquela mensagem (tocar de novo desfaz). Não avisa no celular.
export async function reagirChat(deps, b) {
  const p = await participante(deps, b);
  if (p.error) return p;
  const s = salaPedida(p, b);
  if (s.error) return s;
  const emoji = texto(b.e);
  if (!REACOES_CHAT.includes(emoji)) return { error: 'Reação inválida.' };
  const config = await deps.repo.lerConfig();
  const sala = lerSala(config, s.chave);
  const m = sala.msgs.find((x) => texto(x.id) === texto(b.id));
  if (!m) return { error: 'Essa mensagem não existe mais.' };
  const r = reacoesDe(m);
  const quem = r[emoji] || [];
  r[emoji] = quem.includes(p.jogadorId) ? quem.filter((id) => id !== p.jogadorId) : quem.concat([p.jogadorId]);
  if (!r[emoji].length) delete r[emoji];
  if (Object.keys(r).length) m.r = r; else delete m.r;
  sala.v += 1;
  await gravarSala(deps, config, s, sala);
  return paraOApp(sala, s.com);
}

// b: { com (opcional), id } — quem escreveu apaga a própria; na sala do grupo, organizador e admin apagam qualquer uma
export async function removerChat(deps, b) {
  const quem = await identificar(deps, b);
  if (!quem.ok) return { error: quem.erro };
  const conta = (await lerUsuarios(deps.repo)).find((u) => u.email === quem.email);
  const eu = conta && conta.jogadorId ? String(conta.jogadorId) : '';
  const com = texto(b.com), id = texto(b.id);
  if (com && !eu) return { error: 'Vincule sua conta a um jogador pra entrar no bate-papo.' };
  const s = com ? salaPedida({ jogadorId: eu }, b) : { chave: CHAVE_CHAT, com: '' };
  if (s.error) return s;
  const config = await deps.repo.lerConfig();
  const sala = lerSala(config, s.chave);
  const m = sala.msgs.find((x) => texto(x.id) === id);
  if (!m) return { error: 'Essa mensagem não existe mais.' };
  const moderador = !com && !!conta && (conta.perfil === 'organizador' || conta.perfil === 'admin');
  const autor = !!eu && eu === texto(m.jogadorId);
  if (!moderador && !autor) return { error: com ? 'Só quem escreveu pode apagar.' : 'Só quem escreveu ou um organizador pode apagar.' };
  sala.msgs = sala.msgs.filter((x) => x !== m);
  sala.v += 1;
  await gravarSala(deps, config, s, sala);
  // organizador sem vínculo apaga na sala do grupo, mas não lê a conversa: recebe só a confirmação
  return eu ? paraOApp(sala, s.com) : { status: 'ok', v: sala.v };
}
