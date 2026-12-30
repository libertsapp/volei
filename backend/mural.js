// Mural da galera no servidor (v22.7): o que o app precisa que TODO MUNDO veja igual.
//   - reações (🔥 😂 👏 🏐) nos posts do mural: os automáticos (campeão, estreia, recorde... o id é montado pelo app a
//     partir dos dados públicos) e os gravados aqui (foto e enquete);
//   - 📷 fotos do dia: qualquer jogador com conta vinculada posta, até MAX_FOTOS_POR_DIA por dia;
//   - 📊 enquete rápida: organizador/admin pergunta, cada jogador escolhe uma opção (pode trocar);
//   - 🔮 palpite: enquanto a rodada não tem campeão, cada um chuta o time. Enquanto está aberto só sai o total de
//     palpites; quem acertou aparece depois do resultado. NÃO dá ponto no ranking da quadra (decisão do grupo, 2026-12-20:
//     ponto só pelo que acontece em quadra);
//   - 🏐 salve: um toque manda um aviso no celular de outro jogador (1 por pessoa por dia).
// Identidade: como a votação do Craque, vale a conta logada com vínculo APROVADO a um jogador.
// Duas tabelas fora de TABELAS (ajuste 19): se não existirem neste schema, o bloco vem nulo e o resto do app segue igual.
import { mapearRodadas, texto } from './mapeadores.js';
import { identificar } from './porteiro.js';
import { lerUsuarios } from './usuarios.js';
import { enviarParaJogadores } from './notificacoes.js';
import { decodificar, ehJpeg, novoCaminho, LIMITE_BYTES, CAMINHO_VALIDO } from './fotos.js';

export const REACOES = ['🔥', '😂', '👏', '🏐', '❤️']; // ❤️ = a curtida dos posts do Início (v28.0)
export const MAX_FOTOS_POR_DIA = 3;
export const MAX_LEGENDA = 140;
export const MAX_SALVES_POR_DIA = 10;
export const MAX_POSTS_NO_GET = 40;
// posts que podem receber reação: os automáticos do app e os gravados aqui
const PREFIXOS = ['campeao', 'craque', 'titulos', 'jogos', 'estreia', 'aniversario', 'recorde', 'rival', 'foto', 'enquete', 'lances', 'aviso'];
const ID_DE_POST = /^[A-Za-z0-9:|._-]{3,160}$/;

const agoraDe = (deps) => (deps.relogio ? deps.relogio() : new Date());
const iso = (v) => (v instanceof Date ? v.toISOString() : new Date(v).toISOString());
// "hoje" no Brasil (-03:00): às 22h de Brasília o servidor (UTC) já está no dia seguinte
const hojeBrasil = (agora) => new Date(agora.getTime() - 3 * 3600000).toISOString().slice(0, 10);
const inteiro = (v) => (Number.isInteger(v) ? v : (/^-?\d+$/.test(texto(v)) ? Number(texto(v)) : NaN));
const novoId = (deps) => texto(deps.gerarId ? deps.gerarId() : globalThis.crypto.randomUUID()).replace(/[^A-Za-z0-9._-]/g, '');

function avisar(deps, onde, erro) {
  try { if (typeof deps.avisar === 'function') deps.avisar(onde + ': ' + (erro && erro.message ? erro.message : erro)); } catch { /* nada */ }
}
const semTabelas = (deps) => typeof deps.repo.lerMural !== 'function';
const INDISPONIVEL = { error: 'O mural ainda não está ligado neste grupo.' };

// rodada aberta pra palpite: existe, tem pelo menos 2 times e ainda não tem campeão (rascunho, ou oficial sem vencedor)
const aceitaPalpite = (r) => !!r && r.times.length >= 2 && (r.rascunho || !(r.vencedores || []).length);

// bloco público do GET. Nunca traz quem reagiu, quem votou em quê nem os salves; palpite aberto só mostra o total.
export function mapearMural(posts, marcas, rodadas) {
  const reacoes = {}, votosPor = {}, palpitesPor = {};
  for (const m of marcas) {
    if (m.tipo === 'reacao' && REACOES.includes(m.chave)) {
      const r = reacoes[m.post_id] || (reacoes[m.post_id] = {});
      r[m.chave] = (r[m.chave] || 0) + 1;
    } else if (m.tipo === 'voto') (votosPor[m.post_id] || (votosPor[m.post_id] = [])).push(m);
    else if (m.tipo === 'palpite') (palpitesPor[m.post_id] || (palpitesPor[m.post_id] = [])).push(m);
  }
  const saidaPosts = posts.slice().sort((a, b) => iso(b.criado_em).localeCompare(iso(a.criado_em))).slice(0, MAX_POSTS_NO_GET).map((p) => {
    const base = { id: texto(p.id), tipo: texto(p.tipo), autorId: texto(p.autor_jogador_id), texto: texto(p.texto), data: texto(p.data).slice(0, 10), criadoEm: iso(p.criado_em) };
    if (p.tipo === 'foto') return { ...base, fotoUrl: texto(p.foto_url) };
    const opcoes = Array.isArray(p.opcoes) ? p.opcoes.map(texto) : [];
    const votos = opcoes.map(() => 0);
    for (const v of votosPor[p.id] || []) { const i = inteiro(v.valor); if (i >= 0 && i < votos.length) votos[i]++; }
    return { ...base, opcoes, votos, total: votos.reduce((s, n) => s + n, 0) };
  });
  const palpites = {}, placar = {};
  for (const r of rodadas) {
    const lista = palpitesPor['palpite:' + r.id] || [];
    const aberto = aceitaPalpite(r);
    if (!lista.length && !aberto) continue;
    if (aberto) { palpites[r.id] = { aberto: true, total: lista.length }; continue; }
    if (r.rascunho) continue;
    const porTime = r.times.map(() => 0), acertaram = [];
    for (const m of lista) {
      const i = inteiro(m.valor);
      if (!(i >= 0 && i < porTime.length)) continue;
      porTime[i]++;
      const p = placar[m.jogador_id] || (placar[m.jogador_id] = { id: texto(m.jogador_id), palpites: 0, acertos: 0 });
      p.palpites++;
      if (r.vencedores.includes(i)) { p.acertos++; acertaram.push(texto(m.jogador_id)); }
    }
    palpites[r.id] = { aberto: false, total: lista.length, porTime, acertaram: acertaram.sort() };
  }
  const placarPalpites = Object.values(placar).sort((a, b) => b.acertos - a.acertos || a.palpites - b.palpites || a.id.localeCompare(b.id));
  return { reacoes, posts: saidaPosts, palpites, placarPalpites };
}

export async function lerBlocoMural(deps, tudo) {
  if (semTabelas(deps)) return null;
  try {
    const { posts, marcas } = await deps.repo.lerMural();
    return mapearMural(posts, marcas, mapearRodadas(tudo.rodadas, tudo.times_rodada, tudo.time_jogadores));
  } catch (erro) {
    avisar(deps, 'mural indisponível', erro);
    return null;
  }
}

// quem está agindo: conta logada -> jogador do vínculo APROVADO (e o perfil, pra quem pode remover post dos outros)
async function participante(deps, b) {
  const quem = await identificar(deps, b);
  if (!quem.ok) return { error: quem.erro };
  const conta = (await lerUsuarios(deps.repo)).find((u) => u.email === quem.email);
  if (!conta || !conta.jogadorId) return { error: 'Vincule sua conta a um jogador pra participar do mural.' };
  return { email: quem.email, jogadorId: String(conta.jogadorId), perfil: conta.perfil };
}

// b: { postId, emoji } — tocar de novo na mesma reação tira
export async function reagir(deps, b) {
  if (semTabelas(deps)) return INDISPONIVEL;
  const e = await participante(deps, b);
  if (e.error) return e;
  const postId = texto(b.postId), emoji = texto(b.emoji);
  if (!ID_DE_POST.test(postId) || !PREFIXOS.includes(postId.split(':')[0])) return { error: 'Post inválido.' };
  if (!REACOES.includes(emoji)) return { error: 'Reação inválida.' };
  const { marcas } = await deps.repo.lerMural();
  const ja = marcas.some((m) => m.post_id === postId && m.jogador_id === e.jogadorId && m.tipo === 'reacao' && m.chave === emoji);
  if (ja) await deps.repo.removerMarcaMural(postId, e.jogadorId, 'reacao', emoji);
  else await deps.repo.gravarMarcaMural({ post_id: postId, jogador_id: e.jogadorId, tipo: 'reacao', chave: emoji, valor: '', email: e.email, criado_em: agoraDe(deps).toISOString() });
  return { status: 'ok', ligada: !ja };
}

// b: { base64, legenda } — JPEG de até 300 KB (o app reduz antes de enviar), como a foto do jogador
export async function postarFoto(deps, b) {
  if (semTabelas(deps)) return INDISPONIVEL;
  if (!deps.armazenamento) return { error: 'Envio de fotos não configurado neste servidor.' };
  const e = await participante(deps, b);
  if (e.error) return e;
  const bytes = decodificar(b.base64);
  if (bytes === 'grande' || (bytes && bytes.length > LIMITE_BYTES)) return { error: 'Foto grande demais (máximo 300 KB).' };
  if (!bytes || bytes.length === 0) return { error: 'Foto inválida.' };
  if (!ehJpeg(bytes)) return { error: 'A foto precisa ser uma imagem JPEG.' };
  const agora = agoraDe(deps), hoje = hojeBrasil(agora);
  const { posts } = await deps.repo.lerMural();
  const minhasHoje = posts.filter((p) => p.tipo === 'foto' && p.autor_jogador_id === e.jogadorId && texto(p.data).slice(0, 10) === hoje).length;
  if (minhasHoje >= MAX_FOTOS_POR_DIA) return { error: 'Você já postou ' + MAX_FOTOS_POR_DIA + ' fotos hoje. Amanhã tem mais!' };
  const caminho = 'mural-' + novoCaminho(agora);
  const url = await deps.armazenamento.enviar(caminho, bytes, 'image/jpeg');
  const post = { id: 'foto:' + novoId(deps), tipo: 'foto', autor_jogador_id: e.jogadorId, autor_email: e.email,
    texto: texto(b.legenda).trim().slice(0, MAX_LEGENDA), foto_url: url, foto_arquivo: caminho, opcoes: null, data: hoje, criado_em: agora.toISOString() };
  await deps.repo.inserirPostMural(post);
  return { status: 'ok', id: post.id };
}

// b.enquete: { pergunta, opcoes: [2 a 4 textos] } — só organizador/admin (passa pelo porteiro)
export async function criarEnquete(deps, b, auth) {
  if (semTabelas(deps)) return INDISPONIVEL;
  const q = (b && b.enquete) || {};
  const pergunta = texto(q.pergunta).trim().slice(0, MAX_LEGENDA);
  const opcoes = (Array.isArray(q.opcoes) ? q.opcoes : []).map((o) => texto(o).trim().slice(0, 40)).filter(Boolean);
  if (!pergunta) return { error: 'Escreva a pergunta da enquete.' };
  if (opcoes.length < 2 || opcoes.length > 4) return { error: 'A enquete precisa de 2 a 4 opções.' };
  if (new Set(opcoes.map((o) => o.toLowerCase())).size !== opcoes.length) return { error: 'As opções não podem se repetir.' };
  const agora = agoraDe(deps);
  const post = { id: 'enquete:' + novoId(deps), tipo: 'enquete', autor_jogador_id: texto(auth && auth.jogadorId), autor_email: texto(auth && auth.email),
    texto: pergunta, foto_url: null, foto_arquivo: null, opcoes, data: hojeBrasil(agora), criado_em: agora.toISOString() };
  await deps.repo.inserirPostMural(post);
  return { status: 'ok', id: post.id };
}

// b: { postId, opcao } — opcao -1 tira o voto; votar de novo troca
export async function votarEnquete(deps, b) {
  if (semTabelas(deps)) return INDISPONIVEL;
  const e = await participante(deps, b);
  if (e.error) return e;
  const postId = texto(b.postId), opcao = inteiro(b.opcao);
  const post = (await deps.repo.lerMural()).posts.find((p) => p.id === postId && p.tipo === 'enquete');
  if (!post) return { error: 'Essa enquete não existe mais.' };
  if (opcao === -1) { await deps.repo.removerMarcaMural(postId, e.jogadorId, 'voto', ''); return { status: 'ok', opcao: -1 }; }
  if (!(opcao >= 0 && opcao < (post.opcoes || []).length)) return { error: 'Opção inválida.' };
  await deps.repo.gravarMarcaMural({ post_id: postId, jogador_id: e.jogadorId, tipo: 'voto', chave: '', valor: String(opcao), email: e.email, criado_em: agoraDe(deps).toISOString() });
  return { status: 'ok', opcao };
}

// b: { postId } — o autor apaga o próprio post; organizador e admin apagam qualquer um. A foto sai do armazenamento junto.
export async function removerPostMural(deps, b) {
  if (semTabelas(deps)) return INDISPONIVEL;
  const quem = await identificar(deps, b);
  if (!quem.ok) return { error: quem.erro };
  const conta = (await lerUsuarios(deps.repo)).find((u) => u.email === quem.email);
  const postId = texto(b.postId);
  const post = (await deps.repo.lerMural()).posts.find((p) => p.id === postId);
  if (!post) return { error: 'Esse post não existe mais.' };
  const moderador = !!conta && (conta.perfil === 'organizador' || conta.perfil === 'admin');
  const autor = !!conta && !!conta.jogadorId && String(conta.jogadorId) === texto(post.autor_jogador_id);
  if (!moderador && !autor) return { error: 'Só quem postou ou um organizador pode apagar.' };
  await deps.repo.removerPostMural(postId);
  try {
    const caminho = texto(post.foto_arquivo);
    if (deps.armazenamento && CAMINHO_VALIDO.test(caminho)) await deps.armazenamento.apagar(caminho);
  } catch (erro) { avisar(deps, 'apagar foto do mural', erro); } // a limpeza do arquivo nunca derruba a remoção
  return { status: 'ok' };
}

// b: { roundId, time } — time -1 tira o palpite; palpitar de novo troca. Só enquanto a rodada não tem campeão.
export async function palpitar(deps, b) {
  if (semTabelas(deps)) return INDISPONIVEL;
  const e = await participante(deps, b);
  if (e.error) return e;
  const roundId = texto(b.roundId), time = inteiro(b.time);
  const t = await deps.repo.lerTudo();
  const r = mapearRodadas(t.rodadas, t.times_rodada, t.time_jogadores).find((x) => x.id === roundId);
  if (!r) return { error: 'Essa rodada não existe.' };
  if (!aceitaPalpite(r)) return { error: 'Os palpites dessa rodada já fecharam.' };
  const postId = 'palpite:' + roundId;
  if (time === -1) { await deps.repo.removerMarcaMural(postId, e.jogadorId, 'palpite', ''); return { status: 'ok', time: -1 }; }
  if (!(time >= 0 && time < r.times.length)) return { error: 'Time inválido.' };
  await deps.repo.gravarMarcaMural({ post_id: postId, jogador_id: e.jogadorId, tipo: 'palpite', chave: '', valor: String(time), email: e.email, criado_em: agoraDe(deps).toISOString() });
  return { status: 'ok', time };
}

// b: { para } — um salve por pessoa por dia, e no máximo MAX_SALVES_POR_DIA por dia no total (não vira spam)
export async function mandarSalve(deps, b) {
  if (semTabelas(deps)) return INDISPONIVEL;
  const e = await participante(deps, b);
  if (e.error) return e;
  const para = texto(b.para);
  if (!para || para === e.jogadorId) return { error: 'Escolha outro jogador pra mandar o salve.' };
  const jogadores = await deps.repo.lerJogadores();
  const alvo = jogadores.find((p) => String(p.id) === para && !p.removido && !p.convidado);
  if (!alvo) return { error: 'Esse jogador não está mais no grupo.' };
  const agora = agoraDe(deps), hoje = hojeBrasil(agora);
  const meusHoje = (await deps.repo.lerMural()).marcas.filter((m) => m.tipo === 'salve' && m.jogador_id === e.jogadorId && m.chave === hoje);
  if (meusHoje.some((m) => m.post_id === 'salve:' + para)) return { error: 'Você já mandou um salve pra essa pessoa hoje.' };
  if (meusHoje.length >= MAX_SALVES_POR_DIA) return { error: 'Chega de salve por hoje! Amanhã tem mais.' };
  await deps.repo.gravarMarcaMural({ post_id: 'salve:' + para, jogador_id: e.jogadorId, tipo: 'salve', chave: hoje, valor: '', email: e.email, criado_em: agora.toISOString() });
  const eu = jogadores.find((p) => String(p.id) === e.jogadorId) || {};
  const nome = texto(eu.apelido) || texto(eu.nome).split(' ')[0] || 'Alguém';
  let entregue = false;
  try {
    const r = await enviarParaJogadores(deps, [para], { titulo: '🏐 Salve!', corpo: nome + ' te mandou um salve. Bora pro próximo jogo!' });
    entregue = (r.alcancados || []).includes(para) && r.enviados > 0;
  } catch (erro) { avisar(deps, 'mandarSalve', erro); }
  return { status: 'ok', entregue };
}

// o que é SÓ da pessoa: as reações dela, o voto em cada enquete e os palpites (o app pinta o que ela já marcou)
export async function meuMural(deps, b) {
  if (semTabelas(deps)) return INDISPONIVEL;
  const e = await participante(deps, b);
  if (e.error) return e;
  const out = { reacoes: {}, votos: {}, palpites: {} };
  for (const m of (await deps.repo.lerMural()).marcas) {
    if (m.jogador_id !== e.jogadorId) continue;
    if (m.tipo === 'reacao') (out.reacoes[m.post_id] || (out.reacoes[m.post_id] = [])).push(m.chave);
    else if (m.tipo === 'voto') out.votos[m.post_id] = inteiro(m.valor);
    else if (m.tipo === 'palpite') out.palpites[texto(m.post_id).slice('palpite:'.length)] = inteiro(m.valor);
  }
  return { status: 'ok', meuMural: out };
}
