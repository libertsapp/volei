// Início em formato de rede social (v28.0): 💬 comentários nos posts do Início e 📢 avisos de quem organiza.
// Sem tabela nova: tudo num JSON só, na chave "feed" das configurações (regravado inteiro, sempre sob a trava):
//   { avisos: [{ id, texto, fotoUrl, fotoArquivo, autor, autorId, em, ate }],
//     comentarios: { '<postId>': [{ id, jogadorId, texto, em }] } }
// A curtida (❤️) NÃO mora aqui: é uma reação do mural (backend/mural.js), que já conta por pessoa.
//   - comentar: como o mural, pede conta logada com vínculo APROVADO a um jogador;
//   - apagar comentário: quem escreveu, ou organizador/admin;
//   - aviso: só organizador e admin (passa pelo porteiro); texto + foto opcional; vale por alguns dias e some sozinho.
import { texto } from './mapeadores.js';
import { identificar } from './porteiro.js';
import { lerUsuarios } from './usuarios.js';
import { enviarNotificacao } from './notificacoes.js';
import { decodificar, ehJpeg, novoCaminho, LIMITE_BYTES, CAMINHO_VALIDO } from './fotos.js';

export const CHAVE_FEED = 'feed';
export const MAX_COMENTARIO = 200;        // letras por comentário
export const MAX_COMENTARIOS_POR_POST = 100;
export const MAX_POSTS_COMENTADOS = 40;   // posts com comentário guardados (o mais parado sai primeiro)
export const MAX_COMENTARIOS_POR_DIA = 30; // por pessoa (não vira spam)
export const MAX_AVISO = 400;
export const MAX_AVISOS = 8;              // avisos no ar ao mesmo tempo
export const DIAS_AVISO = [1, 3, 7, 15, 30];
// posts que aceitam comentário: os mesmos do mural, mais o aviso
const PREFIXOS = ['campeao', 'craque', 'titulos', 'jogos', 'estreia', 'aniversario', 'recorde', 'rival', 'foto', 'enquete', 'lances', 'aviso'];
const ID_DE_POST = /^[A-Za-z0-9:|._-]{3,160}$/;

const agoraDe = (deps) => (deps.relogio ? deps.relogio() : new Date());
const novoId = (deps) => texto(deps.gerarId ? deps.gerarId() : globalThis.crypto.randomUUID()).replace(/[^A-Za-z0-9._-]/g, '');
const hojeBrasil = (agora) => new Date(agora.getTime() - 3 * 3600000).toISOString().slice(0, 10);
// tira quebras e espaços repetidos (o app mostra numa linha só) e corta no limite
const limpo = (v, max) => texto(v).replace(/\s+/g, ' ').trim().slice(0, max);

export function lerFeed(config) {
  const linha = (config || []).find((l) => l.chave === CHAVE_FEED);
  let f = null;
  try { f = linha ? JSON.parse(linha.valor) : null; } catch { f = null; } // chave estragada: começa de novo
  if (!f || typeof f !== 'object') f = {};
  return { avisos: Array.isArray(f.avisos) ? f.avisos : [], comentarios: (f.comentarios && typeof f.comentarios === 'object') ? f.comentarios : {} };
}
async function carregar(deps) { return lerFeed(await deps.repo.lerConfig()); }
async function gravar(deps, f) { await deps.repo.gravarConfig([{ chave: CHAVE_FEED, valor: JSON.stringify(f) }]); }

// o que vai pro app. null = o grupo nunca comentou nem postou aviso (a resposta do GET fica idêntica à de antes).
// O caminho do arquivo da foto e o e-mail de quem postou nunca saem daqui.
export function blocoFeed(t, agora) {
  const f = lerFeed(t.config);
  const agoraIso = (agora || new Date()).toISOString();
  const avisos = f.avisos.filter((a) => a && texto(a.ate) > agoraIso)
    .sort((x, y) => texto(y.em).localeCompare(texto(x.em)))
    .map((a) => ({ id: texto(a.id), texto: texto(a.texto), fotoUrl: texto(a.fotoUrl), autor: texto(a.autor), autorId: texto(a.autorId), em: texto(a.em), ate: texto(a.ate) }));
  const comentarios = {};
  for (const [post, lista] of Object.entries(f.comentarios)) {
    if (!Array.isArray(lista) || !lista.length) continue;
    comentarios[post] = lista.map((c) => ({ id: texto(c.id), jogadorId: texto(c.jogadorId), texto: texto(c.texto), em: texto(c.em) }));
  }
  if (!avisos.length && !Object.keys(comentarios).length) return null;
  return { avisos, comentarios };
}
async function ok(deps, extra) { return { status: 'ok', ...(extra || {}), feed: blocoFeed(await deps.repo.lerTudo(), agoraDe(deps)) }; }

// quem está agindo: conta logada -> jogador do vínculo APROVADO (a mesma regra do mural)
async function participante(deps, b) {
  const quem = await identificar(deps, b);
  if (!quem.ok) return { error: quem.erro };
  const conta = (await lerUsuarios(deps.repo)).find((u) => u.email === quem.email);
  if (!conta || !conta.jogadorId) return { error: 'Vincule sua conta a um jogador pra comentar.' };
  return { email: quem.email, jogadorId: String(conta.jogadorId), perfil: conta.perfil };
}

// b: { postId, texto }
export async function comentar(deps, b) {
  const e = await participante(deps, b);
  if (e.error) return e;
  const postId = texto(b.postId);
  if (!ID_DE_POST.test(postId) || !PREFIXOS.includes(postId.split(':')[0])) return { error: 'Post inválido.' };
  const msg = limpo(b.texto, MAX_COMENTARIO);
  if (!msg) return { error: 'Escreva o comentário.' };
  const f = await carregar(deps);
  const agora = agoraDe(deps), hoje = hojeBrasil(agora);
  const meusHoje = Object.values(f.comentarios).reduce((n, lista) => n + (Array.isArray(lista) ? lista : [])
    .filter((c) => c.jogadorId === e.jogadorId && hojeBrasil(new Date(c.em)) === hoje).length, 0);
  if (meusHoje >= MAX_COMENTARIOS_POR_DIA) return { error: 'Chega de comentário por hoje! Amanhã tem mais.' };
  const lista = Array.isArray(f.comentarios[postId]) ? f.comentarios[postId] : [];
  if (lista.length >= MAX_COMENTARIOS_POR_POST) return { error: 'Este post já chegou ao limite de comentários.' };
  const id = novoId(deps);
  lista.push({ id, jogadorId: e.jogadorId, texto: msg, em: agora.toISOString() });
  f.comentarios[postId] = lista;
  // guarda só os posts mais "vivos": passou do limite, sai o que está há mais tempo sem comentário novo
  const ultimo = (l) => texto((l[l.length - 1] || {}).em);
  const posts = Object.keys(f.comentarios).sort((x, y) => ultimo(f.comentarios[y]).localeCompare(ultimo(f.comentarios[x])));
  for (const velho of posts.slice(MAX_POSTS_COMENTADOS)) delete f.comentarios[velho];
  await gravar(deps, f);
  return ok(deps, { id });
}

// b: { postId, id } — quem escreveu apaga o próprio; organizador e admin apagam qualquer um
export async function removerComentario(deps, b) {
  const quem = await identificar(deps, b);
  if (!quem.ok) return { error: quem.erro };
  const conta = (await lerUsuarios(deps.repo)).find((u) => u.email === quem.email);
  const postId = texto(b.postId), id = texto(b.id);
  const f = await carregar(deps);
  const lista = Array.isArray(f.comentarios[postId]) ? f.comentarios[postId] : [];
  const c = lista.find((x) => x.id === id);
  if (!c) return { error: 'Esse comentário não existe mais.' };
  const moderador = !!conta && (conta.perfil === 'organizador' || conta.perfil === 'admin');
  const autor = !!conta && !!conta.jogadorId && String(conta.jogadorId) === texto(c.jogadorId);
  if (!moderador && !autor) return { error: 'Só quem escreveu ou um organizador pode apagar.' };
  f.comentarios[postId] = lista.filter((x) => x.id !== id);
  if (!f.comentarios[postId].length) delete f.comentarios[postId];
  await gravar(deps, f);
  return ok(deps);
}

async function apagarFoto(deps, aviso) {
  try {
    const caminho = texto(aviso && aviso.fotoArquivo);
    if (deps.armazenamento && CAMINHO_VALIDO.test(caminho)) await deps.armazenamento.apagar(caminho);
  } catch { /* a limpeza do arquivo nunca derruba a ação */ }
}
// tira os avisos vencidos (e as fotos deles, e os comentários pendurados neles)
async function limparVencidos(deps, f, agoraIso) {
  const vencidos = f.avisos.filter((a) => !(texto(a.ate) > agoraIso));
  for (const a of vencidos) { await apagarFoto(deps, a); delete f.comentarios['aviso:' + a.id]; }
  f.avisos = f.avisos.filter((a) => texto(a.ate) > agoraIso);
}

// b: { texto, base64 (opcional, JPEG até 300 KB), dias (1, 3, 7, 15 ou 30), avisar (true = manda no celular de todos) }
export async function postarAviso(deps, b, auth) {
  const msg = limpo(b.texto, MAX_AVISO);
  if (!msg) return { error: 'Escreva o aviso.' };
  const dias = DIAS_AVISO.includes(Number(b.dias)) ? Number(b.dias) : 7;
  const agora = agoraDe(deps);
  const f = await carregar(deps);
  await limparVencidos(deps, f, agora.toISOString());
  if (f.avisos.length >= MAX_AVISOS) return { error: 'Já existem ' + MAX_AVISOS + ' avisos no ar. Apague um antes de postar outro.' };
  let fotoUrl = '', fotoArquivo = '';
  if (texto(b.base64)) {
    if (!deps.armazenamento) return { error: 'Envio de fotos não configurado neste servidor.' };
    const bytes = decodificar(b.base64);
    if (bytes === 'grande' || (bytes && bytes.length > LIMITE_BYTES)) return { error: 'Foto grande demais (máximo 300 KB).' };
    if (!bytes || bytes.length === 0) return { error: 'Foto inválida.' };
    if (!ehJpeg(bytes)) return { error: 'A foto precisa ser uma imagem JPEG.' };
    fotoArquivo = 'aviso-' + novoCaminho(agora);
    fotoUrl = await deps.armazenamento.enviar(fotoArquivo, bytes, 'image/jpeg');
  }
  const id = novoId(deps);
  f.avisos.push({ id, texto: msg, fotoUrl, fotoArquivo, autor: texto(auth && (auth.nome || auth.email)).split('@')[0].slice(0, 40), autorId: texto(auth && auth.jogadorId),
    em: agora.toISOString(), ate: new Date(agora.getTime() + dias * 86400000).toISOString() });
  await gravar(deps, f);
  let push = null;
  if (b.avisar === true) {
    try { push = await enviarNotificacao(deps, { titulo: '📢 Aviso do grupo', corpo: msg.slice(0, 160) }, auth); } catch { /* o aviso no celular é bônus */ }
  }
  return ok(deps, { id, ...(push && push.status === 'ok' ? { enviados: push.enviados || 0 } : {}) });
}

// b: { id }
export async function removerAviso(deps, b) {
  const id = texto(b.id);
  const f = await carregar(deps);
  const aviso = f.avisos.find((a) => texto(a.id) === id);
  if (!aviso) return { error: 'Esse aviso não existe mais.' };
  await apagarFoto(deps, aviso);
  f.avisos = f.avisos.filter((a) => a !== aviso);
  delete f.comentarios['aviso:' + id];
  await limparVencidos(deps, f, agoraDe(deps).toISOString());
  await gravar(deps, f);
  return ok(deps);
}
