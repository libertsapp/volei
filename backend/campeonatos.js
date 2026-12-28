// 🏆 Campeonatos internos (v26.0). Torneio dentro do próprio grupo: N times de M jogadores, por MATA-MATA (chave) ou por
// PONTOS (todos contra todos, com final opcional entre os dois primeiros). Tem nome, chave/tabela visível pra todos,
// transmissão ao vivo ponto a ponto e estatísticas SEPARADAS (não entram no ranking, no aproveitamento nem no financeiro).
//
// Sem tabela nova: cada campeonato é um JSON numa chave própria das configurações ("campeonato:<id>"):
//   { id, nome, formato: 'mata' | 'pontos', porTime, melhorDe, finalMelhorDe, terceiro, finalPontos, status, criadoEm, criadoPor,
//     times: [{ id, nome, cor, jogadores: [{ id, nome }], ex: [{ id, nome }] }],
//     jogos: [{ id, fase, rodada, ordem, a, b, deA, deB, perdedores, final, parciais: [[a, b]], status, vencedor, quando,
//               vivo: { a, b }, lances: [{ id, set, t, j, tipo, em }] }],
//     campeao, vice, terceiroLugar, encerradoEm, removido }
// status do campeonato: 'andamento' | 'encerrado'. status do jogo: 'aguardando' | 'folga' | 'aovivo' | 'encerrado'.
// O app recebe o bloco já calculado (tabela, estatísticas, pódio) e sem a lista inteira de lances: não há conta duplicada lá.
import { texto } from './mapeadores.js';
import { enviarNotificacao } from './notificacoes.js';

export const PREFIXO = 'campeonato:';
export const CORES = ['#00f3ff', '#ffd700', '#9d4edd', '#4dffa6', '#e0664f', '#4d7cff', '#ff8fd0', '#ff9f1c', '#b8f2e6', '#c0c0c0', '#8ac926', '#ff595e', '#6a4c93', '#1982c4', '#f4a261', '#2a9d8f'];
export const TIPOS_LANCE = ['ponto', 'ace', 'bloqueio', 'ataque', 'erro']; // 'erro' = ponto do time por erro do adversário (sem jogador)
export const MAX_TIMES = 16;
export const MAX_POR_TIME = 12;
const LANCES_NO_APP = 12; // quantos lances do jogo ao vivo vão pro app (os mais recentes)

// ---------- contas puras ----------
// ordem clássica da chave: 1º cabeça contra o último, e os dois melhores só se encontram na final
export function ordemDaChave(tam) {
  let o = [1, 2];
  while (o.length < tam) { const n = o.length * 2; o = o.flatMap((s) => [s, n + 1 - s]); }
  return o;
}
const nomeDaFase = (jogosNaFase) => ({ 1: 'Final', 2: 'Semifinal', 4: 'Quartas de final', 8: 'Oitavas de final' }[jogosNaFase] || 'Fase de ' + jogosNaFase * 2);
const jogoNovo = (extra) => ({ a: null, b: null, deA: null, deB: null, parciais: [], status: 'aguardando', vencedor: null, quando: '', ...extra });

// ids dos times na ordem de cabeça de chave. Número que não fecha a chave (5, 6, 7...) = os primeiros folgam na 1ª fase.
export function gerarMataMata(ids, terceiro) {
  const n = ids.length;
  let tam = 2; while (tam < n) tam *= 2;
  const ordem = ordemDaChave(tam), jogos = [];
  let k = 0;
  const fases = Math.log2(tam);
  let anterior = [];
  for (let r = 1; r <= fases; r++) {
    const qtd = tam / Math.pow(2, r), atual = [];
    for (let i = 0; i < qtd; i++) {
      const j = jogoNovo({ id: 'j' + (++k), fase: nomeDaFase(qtd), rodada: r, ordem: i });
      if (r === 1) {
        j.a = ordem[2 * i] <= n ? ids[ordem[2 * i] - 1] : null;
        j.b = ordem[2 * i + 1] <= n ? ids[ordem[2 * i + 1] - 1] : null;
        if (!j.a || !j.b) { j.status = 'folga'; j.vencedor = j.a || j.b; }
      } else { j.deA = anterior[2 * i].id; j.deB = anterior[2 * i + 1].id; }
      jogos.push(j); atual.push(j);
    }
    if (r === fases - 1 && terceiro && n >= 4) {
      // disputa de 3º lugar: os dois que perderam as semifinais (só existe com 4+ times, quando as duas semis são jogos de verdade)
      var semis = atual.slice();
    }
    anterior = atual;
  }
  if (typeof semis !== 'undefined' && semis.length === 2) {
    jogos.push(jogoNovo({ id: 'j' + (++k), fase: '3º lugar', rodada: fases, ordem: 1, deA: semis[0].id, deB: semis[1].id, perdedores: true }));
  }
  return jogos;
}

// todos contra todos em turno único (método do círculo). Número ímpar de times = um folga por rodada.
export function gerarPontos(ids, comFinal) {
  const lista = ids.slice();
  if (lista.length % 2) lista.push(null);
  const n = lista.length, jogos = [];
  let k = 0;
  for (let r = 0; r < n - 1; r++) {
    for (let i = 0; i < n / 2; i++) {
      const a = lista[i], b = lista[n - 1 - i];
      if (a && b) jogos.push(jogoNovo({ id: 'j' + (++k), fase: 'Rodada ' + (r + 1), rodada: r + 1, ordem: i, a: r % 2 ? b : a, b: r % 2 ? a : b }));
    }
    lista.splice(1, 0, lista.pop()); // gira todo mundo menos o primeiro
  }
  if (comFinal && ids.length >= 3) jogos.push(jogoNovo({ id: 'j' + (++k), fase: 'Final', rodada: n, ordem: 0, final: true }));
  return jogos;
}

// quantos sets cada jogo vale: a final pode valer mais (melhor de 3)
export const melhorDeDoJogo = (c, j) => ((j.fase === 'Final' ? c.finalMelhorDe : c.melhorDe) === 3 ? 3 : 1);

// confere as parciais ([[a, b], ...]) de um jogo "melhor de N". Devolve { sets: [a, b], vencedor: 'a' | 'b' } ou { erro }.
export function resultadoDasParciais(parciais, melhorDe) {
  if (!Array.isArray(parciais) || !parciais.length) return { erro: 'Informe o placar.' };
  const precisa = melhorDe === 3 ? 2 : 1;
  let a = 0, b = 0;
  for (let i = 0; i < parciais.length; i++) {
    const s = parciais[i];
    if (a === precisa || b === precisa) return { erro: 'Sobrou set: o jogo já estava decidido.' };
    if (!Array.isArray(s) || s.length !== 2 || !s.every((v) => Number.isInteger(v) && v >= 0 && v <= 99)) return { erro: 'Placar inválido: use números inteiros de 0 a 99.' };
    if (s[0] === s[1]) return { erro: 'Set não pode terminar empatado.' };
    if (s[0] > s[1]) a++; else b++;
  }
  if (a !== precisa && b !== precisa) return { erro: melhorDe === 3 ? 'Em melhor de 3, alguém precisa ganhar 2 sets.' : 'Informe o placar do set.' };
  return { sets: [a, b], vencedor: a > b ? 'a' : 'b' };
}

const somaPontos = (j) => (j.parciais || []).reduce((s, p) => [s[0] + p[0], s[1] + p[1]], [0, 0]);
const setsDoJogo = (j) => (j.parciais || []).reduce((s, p) => (p[0] > p[1] ? [s[0] + 1, s[1]] : [s[0], s[1] + 1]), [0, 0]);

// classificação do campeonato por pontos (a final, se houver, não entra). Vitória 3; em melhor de 3, 2×1 dá 2 ao vencedor e
// 1 ao perdedor. Desempate: vitórias, saldo de pontos, confronto direto, pontos feitos, ordem dos times.
export function classificacao(c) {
  const linha = {};
  c.times.forEach((t, i) => { linha[t.id] = { timeId: t.id, ordem: i, j: 0, v: 0, d: 0, pts: 0, setsPro: 0, setsContra: 0, pontosPro: 0, pontosContra: 0, saldo: 0 }; });
  const feitos = c.jogos.filter((j) => !j.final && j.status === 'encerrado' && linha[j.a] && linha[j.b]);
  for (const j of feitos) {
    const [sa, sb] = setsDoJogo(j), [pa, pb] = somaPontos(j);
    const apertado = sa + sb === 3; // 2×1
    const A = linha[j.a], B = linha[j.b], venceuA = j.vencedor === j.a;
    A.j++; B.j++;
    A.setsPro += sa; A.setsContra += sb; B.setsPro += sb; B.setsContra += sa;
    A.pontosPro += pa; A.pontosContra += pb; B.pontosPro += pb; B.pontosContra += pa;
    (venceuA ? A : B).v++; (venceuA ? B : A).d++;
    (venceuA ? A : B).pts += apertado ? 2 : 3;
    if (apertado) (venceuA ? B : A).pts += 1;
  }
  const direto = (x, y) => {
    const j = feitos.find((g) => (g.a === x.timeId && g.b === y.timeId) || (g.a === y.timeId && g.b === x.timeId));
    return !j ? 0 : (j.vencedor === x.timeId ? -1 : 1);
  };
  const lista = Object.values(linha);
  lista.forEach((l) => { l.saldo = l.pontosPro - l.pontosContra; });
  return lista.sort((x, y) => y.pts - x.pts || y.v - x.v || y.saldo - x.saldo || direto(x, y) || y.pontosPro - x.pontosPro || x.ordem - y.ordem);
}

// leva vencedores (ou perdedores, no 3º lugar) pros jogos seguintes, define os finalistas do campeonato por pontos e,
// quando tudo acabou, fecha o campeonato com o pódio. Muda "c" no lugar.
export function avancar(c, agoraIso) {
  const porId = Object.fromEntries(c.jogos.map((j) => [j.id, j]));
  const saida = (origem, perdedor) => {
    const o = porId[origem];
    if (!o || (o.status !== 'encerrado' && o.status !== 'folga')) return null;
    return perdedor ? (o.vencedor === o.a ? o.b : o.a) : o.vencedor;
  };
  for (const j of c.jogos) {
    if (!j.deA && !j.deB) continue;
    if (j.status === 'encerrado' || j.status === 'aovivo') continue; // jogo que já aconteceu não troca de time
    j.a = saida(j.deA, j.perdedores); j.b = saida(j.deB, j.perdedores);
  }
  const deGrupo = c.jogos.filter((j) => !j.final && !j.perdedores && j.status !== 'folga');
  const todosFeitos = (lista) => lista.length > 0 && lista.every((j) => j.status === 'encerrado');
  let podio = null;
  if (c.formato === 'pontos') {
    const tab = classificacao(c), final = c.jogos.find((j) => j.final);
    if (final && final.status !== 'encerrado' && final.status !== 'aovivo') {
      const ok = todosFeitos(deGrupo);
      final.a = ok ? tab[0].timeId : null; final.b = ok ? tab[1].timeId : null;
    }
    if (final && final.status === 'encerrado') {
      const vice = final.vencedor === final.a ? final.b : final.a;
      podio = [final.vencedor, vice, (tab.find((l) => l.timeId !== final.vencedor && l.timeId !== vice) || {}).timeId || null];
    } else if (!final && todosFeitos(deGrupo)) podio = [tab[0].timeId, (tab[1] || {}).timeId || null, (tab[2] || {}).timeId || null];
  } else {
    const final = c.jogos.find((j) => j.fase === 'Final'), terceiro = c.jogos.find((j) => j.perdedores);
    if (final && final.status === 'encerrado' && (!terceiro || terceiro.status === 'encerrado')) {
      podio = [final.vencedor, final.vencedor === final.a ? final.b : final.a, terceiro ? terceiro.vencedor : null];
    }
  }
  if (podio) {
    if (c.status !== 'encerrado') c.encerradoEm = agoraIso;
    c.status = 'encerrado'; c.campeao = podio[0]; c.vice = podio[1]; c.terceiroLugar = podio[2];
  } else { c.status = 'andamento'; c.campeao = null; c.vice = null; c.terceiroLugar = null; c.encerradoEm = ''; }
  return c;
}

// números de cada jogador NO campeonato: jogos e vitórias do time dele, e os lances marcados na transmissão
export function estatisticas(c) {
  const e = {};
  const de = (id, nome, timeId) => (e[id] || (e[id] = { jogadorId: id, nome, timeId, jogos: 0, vitorias: 0, pontos: 0, aces: 0, bloqueios: 0, ataques: 0 }));
  c.times.forEach((t) => (t.jogadores || []).concat(t.ex || []).forEach((p) => de(p.id, p.nome, t.id)));
  const timeDe = Object.fromEntries(c.times.map((t) => [t.id, t]));
  for (const j of c.jogos) {
    if (j.status === 'encerrado') {
      for (const lado of [j.a, j.b]) ((timeDe[lado] || {}).jogadores || []).forEach((p) => { const x = de(p.id, p.nome, lado); x.jogos++; if (j.vencedor === lado) x.vitorias++; });
    }
    for (const l of (j.lances || [])) {
      if (!l.j || !e[l.j] || l.tipo === 'erro') continue;
      e[l.j].pontos++;
      if (l.tipo === 'ace') e[l.j].aces++;
      if (l.tipo === 'bloqueio') e[l.j].bloqueios++;
      if (l.tipo === 'ataque') e[l.j].ataques++;
    }
  }
  return Object.values(e).sort((x, y) => y.pontos - x.pontos || y.vitorias - x.vitorias || x.nome.localeCompare(y.nome, 'pt-BR'));
}

// ---------- leitura ----------
export function lerCampeonatos(t) {
  const lista = [];
  for (const l of (t.config || [])) {
    if (!String(l.chave).startsWith(PREFIXO)) continue;
    try { const c = JSON.parse(l.valor); if (c && c.id && !c.removido && Array.isArray(c.times) && Array.isArray(c.jogos)) lista.push(c); } catch { /* chave estragada: ignora */ }
  }
  return lista;
}
// o que vai pro app: em andamento primeiro, depois os encerrados (mais novo antes). null = o grupo nunca criou campeonato.
export function blocoCampeonatos(t) {
  const lista = lerCampeonatos(t);
  if (!lista.length) return null;
  const quando = (c) => texto(c.encerradoEm) || texto(c.criadoEm);
  lista.sort((x, y) => (x.status === y.status ? (quando(x) < quando(y) ? 1 : -1) : (x.status === 'andamento' ? -1 : 1)));
  return lista.map((c) => ({
    id: c.id, nome: c.nome, formato: c.formato, porTime: c.porTime, melhorDe: c.melhorDe, finalMelhorDe: c.finalMelhorDe,
    terceiro: !!c.terceiro, finalPontos: !!c.finalPontos, status: c.status, criadoEm: texto(c.criadoEm), encerradoEm: texto(c.encerradoEm),
    campeao: c.campeao || null, vice: c.vice || null, terceiroLugar: c.terceiroLugar || null,
    times: c.times.map((x) => ({ id: x.id, nome: x.nome, cor: x.cor, jogadores: x.jogadores })),
    jogos: c.jogos.map((j) => ({
      id: j.id, fase: j.fase, rodada: j.rodada, ordem: j.ordem, a: j.a, b: j.b, final: !!j.final, perdedores: !!j.perdedores,
      parciais: j.parciais || [], status: j.status, vencedor: j.vencedor, quando: texto(j.quando), melhorDe: melhorDeDoJogo(c, j),
      ...(j.status === 'aovivo' ? { vivo: j.vivo || { a: 0, b: 0 }, lances: (j.lances || []).slice(-LANCES_NO_APP).reverse() } : {})
    })),
    tabela: c.formato === 'pontos' ? classificacao(c).map((l, i) => ({ pos: i + 1, ...l })) : null,
    estatisticas: estatisticas(c),
    temLances: c.jogos.some((j) => (j.lances || []).length > 0)
  }));
}

// ---------- gravação ----------
const agora = (deps) => deps.relogio().toISOString();
const gerarId = (deps) => (deps.gerarId ? deps.gerarId() : globalThis.crypto.randomUUID());
const nomeDe = (auth) => (auth && (auth.nome || auth.email)) || 'Desconhecido';
const nomeDoJogador = (j) => texto(j.apelido) || texto(j.nome);
const limpo = (v, max) => texto(v).replace(/\s+/g, ' ').trim().slice(0, max);
const corValida = (v) => /^#[0-9a-fA-F]{6}$/.test(texto(v));
async function gravar(deps, c) { await deps.repo.gravarConfig([{ chave: PREFIXO + c.id, valor: JSON.stringify(c) }]); }
async function ok(deps) { return { status: 'ok', campeonatos: blocoCampeonatos(await deps.repo.lerTudo()) }; }
async function carregar(deps, id) {
  const t = await deps.repo.lerTudo();
  const c = lerCampeonatos(t).find((x) => x.id === texto(id));
  return { t, c };
}
const NAO_ACHEI = { error: 'Campeonato não encontrado.' };
const jogoDe = (c, id) => c.jogos.find((j) => j.id === texto(id));
const nomeDoTime = (c, id) => (c.times.find((x) => x.id === id) || {}).nome || '';
async function avisarTodos(deps, msg) { try { await enviarNotificacao(deps, msg); } catch { /* aviso é bônus */ } }

// cria o campeonato já com os times montados (o sorteio/montagem é feito no app, antes de mandar)
export async function criarCampeonato(deps, b, auth) {
  const d = (b && b.campeonato) || {};
  const nome = limpo(d.nome, 60);
  if (!nome) return { error: 'Dê um nome ao campeonato.' };
  const formato = d.formato === 'pontos' ? 'pontos' : (d.formato === 'mata' ? 'mata' : '');
  if (!formato) return { error: 'Escolha o formato: mata-mata ou por pontos.' };
  const porTime = Number(d.porTime);
  if (!Number.isInteger(porTime) || porTime < 1 || porTime > MAX_POR_TIME) return { error: 'Jogadores por time: de 1 a ' + MAX_POR_TIME + '.' };
  const brutos = Array.isArray(d.times) ? d.times : [];
  const minimo = formato === 'pontos' ? 3 : 2;
  if (brutos.length < minimo || brutos.length > MAX_TIMES) return { error: 'Número de times: de ' + minimo + ' a ' + MAX_TIMES + '.' };
  const t = await deps.repo.lerTudo();
  if (lerCampeonatos(t).some((c) => c.status === 'andamento' && c.nome.toLowerCase() === nome.toLowerCase())) return { error: 'Já existe um campeonato em andamento com esse nome.' };
  const cadastro = new Map((t.jogadores || []).filter((j) => !j.removido).map((j) => [String(j.id), j]));
  const usados = new Set(), nomes = new Set(), times = [];
  for (let i = 0; i < brutos.length; i++) {
    const x = brutos[i] || {};
    const nomeTime = limpo(x.nome, 30) || 'Time ' + (i + 1);
    if (nomes.has(nomeTime.toLowerCase())) return { error: 'Dois times com o mesmo nome: ' + nomeTime + '.' };
    nomes.add(nomeTime.toLowerCase());
    const ids = (Array.isArray(x.jogadores) ? x.jogadores : []).map(String);
    if (!ids.length) return { error: nomeTime + ' está sem jogador.' };
    if (ids.length > porTime) return { error: nomeTime + ' tem mais de ' + porTime + ' jogadores.' };
    const jogadores = [];
    for (const id of ids) {
      const j = cadastro.get(id);
      if (!j) return { error: 'Jogador não encontrado no cadastro.' };
      if (usados.has(id)) return { error: nomeDoJogador(j) + ' está em dois times.' };
      usados.add(id);
      jogadores.push({ id, nome: nomeDoJogador(j) });
    }
    times.push({ id: 't' + (i + 1), nome: nomeTime, cor: corValida(x.cor) ? texto(x.cor) : CORES[i % CORES.length], jogadores, ex: [] });
  }
  const c = {
    id: gerarId(deps), nome, formato, porTime, melhorDe: Number(d.melhorDe) === 3 ? 3 : 1, finalMelhorDe: Number(d.finalMelhorDe) === 3 ? 3 : 1,
    terceiro: formato === 'mata' && d.terceiro === true && times.length >= 4, finalPontos: formato === 'pontos' && d.finalPontos === true,
    status: 'andamento', criadoEm: agora(deps), criadoPor: nomeDe(auth), times, jogos: [], campeao: null, vice: null, terceiroLugar: null, encerradoEm: ''
  };
  const idsTimes = times.map((x) => x.id);
  c.jogos = formato === 'mata' ? gerarMataMata(idsTimes, c.terceiro) : gerarPontos(idsTimes, c.finalPontos);
  avancar(c, agora(deps));
  await gravar(deps, c);
  await avisarTodos(deps, { titulo: '🏆 Novo campeonato: ' + nome, corpo: times.length + ' times, ' + (formato === 'mata' ? 'mata-mata' : 'por pontos') + '. Veja seu time e a tabela em Campeonatos.' });
  return { ...(await ok(deps)), id: c.id };
}

// nome e cor de um time (a qualquer momento)
export async function editarTimeCampeonato(deps, b) {
  const { c } = await carregar(deps, b && b.id);
  if (!c) return NAO_ACHEI;
  const time = c.times.find((x) => x.id === texto(b.timeId));
  if (!time) return { error: 'Time não encontrado.' };
  const nome = limpo(b.nome, 30);
  if (nome) {
    if (c.times.some((x) => x !== time && x.nome.toLowerCase() === nome.toLowerCase())) return { error: 'Já existe um time com esse nome.' };
    time.nome = nome;
  }
  if (corValida(b.cor)) time.cor = texto(b.cor);
  await gravar(deps, c);
  return ok(deps);
}

// troca um jogador do time por outro do cadastro que não esteja em time nenhum (machucou, não pôde vir)
export async function substituirJogadorCampeonato(deps, b) {
  const { t, c } = await carregar(deps, b && b.id);
  if (!c) return NAO_ACHEI;
  if (c.status === 'encerrado') return { error: 'Esse campeonato já acabou.' };
  const time = c.times.find((x) => x.id === texto(b.timeId));
  if (!time) return { error: 'Time não encontrado.' };
  const sai = texto(b.sai), entra = texto(b.entra);
  const i = time.jogadores.findIndex((p) => p.id === sai);
  if (i < 0) return { error: 'Esse jogador não está no time.' };
  const novo = (t.jogadores || []).find((j) => String(j.id) === entra && !j.removido);
  if (!novo) return { error: 'Jogador não encontrado no cadastro.' };
  if (c.times.some((x) => x.jogadores.some((p) => p.id === entra))) return { error: nomeDoJogador(novo) + ' já está em um time deste campeonato.' };
  const antigo = time.jogadores[i];
  time.ex = (time.ex || []).filter((p) => p.id !== entra);
  if (!time.ex.some((p) => p.id === antigo.id)) time.ex.push(antigo); // o nome fica guardado pras estatísticas do que ele já fez
  time.jogadores[i] = { id: entra, nome: nomeDoJogador(novo) };
  await gravar(deps, c);
  return ok(deps);
}

// dia e hora de um jogo (texto livre curto, ex.: "ter 12/01 · 21h"), só pra aparecer na chave
export async function agendarJogoCampeonato(deps, b) {
  const { c } = await carregar(deps, b && b.id);
  if (!c) return NAO_ACHEI;
  const j = jogoDe(c, b.jogoId);
  if (!j) return { error: 'Jogo não encontrado.' };
  j.quando = limpo(b.quando, 40);
  await gravar(deps, c);
  return ok(deps);
}

// algum jogo que depende deste já começou? (aí o resultado não pode mais mudar de vencedor)
const dependenteJogado = (c, j) => c.jogos.some((x) => (x.deA === j.id || x.deB === j.id || (x.final && !j.final && c.formato === 'pontos')) && (x.status === 'encerrado' || x.status === 'aovivo'));

async function fecharJogo(deps, c, j, parciais) {
  const r = resultadoDasParciais(parciais, melhorDeDoJogo(c, j));
  if (r.erro) return { error: r.erro };
  const vencedor = r.vencedor === 'a' ? j.a : j.b;
  if (j.status === 'encerrado' && j.vencedor !== vencedor && dependenteJogado(c, j)) return { error: 'O jogo seguinte já foi jogado: não dá mais para trocar o vencedor deste.' };
  if (j.status === 'encerrado' && c.formato === 'pontos' && !j.final && dependenteJogado(c, j)) return { error: 'A final já foi jogada: a fase de pontos não pode mais mudar.' };
  const eraEncerrado = c.status === 'encerrado';
  j.parciais = parciais.map((p) => [p[0], p[1]]); j.status = 'encerrado'; j.vencedor = vencedor; delete j.vivo;
  avancar(c, agora(deps));
  await gravar(deps, c);
  if (c.status === 'encerrado' && !eraEncerrado) {
    await avisarTodos(deps, { titulo: '🏆 ' + nomeDoTime(c, c.campeao) + ' é campeão!', corpo: c.nome + ' terminou. Veja o pódio e os destaques em Campeonatos.' });
  }
  return ok(deps);
}

// lança (ou corrige) o resultado de um jogo: parciais = [[a, b], ...], um par por set
export async function lancarJogoCampeonato(deps, b) {
  const { c } = await carregar(deps, b && b.id);
  if (!c) return NAO_ACHEI;
  const j = jogoDe(c, b.jogoId);
  if (!j || j.status === 'folga') return { error: 'Jogo não encontrado.' };
  if (!j.a || !j.b) return { error: 'Esse jogo ainda não tem os dois times definidos.' };
  return fecharJogo(deps, c, j, b.parciais);
}

// desfaz o resultado de um jogo (volta a "aguardando"), se nada depois dele foi jogado
export async function reabrirJogoCampeonato(deps, b) {
  const { c } = await carregar(deps, b && b.id);
  if (!c) return NAO_ACHEI;
  const j = jogoDe(c, b.jogoId);
  if (!j || (j.status !== 'encerrado' && j.status !== 'aovivo')) return { error: 'Esse jogo não tem resultado para desfazer.' };
  if (dependenteJogado(c, j)) return { error: 'O jogo seguinte já foi jogado: desfaça ele primeiro.' };
  j.parciais = []; j.status = 'aguardando'; j.vencedor = null; j.lances = []; delete j.vivo;
  avancar(c, agora(deps));
  await gravar(deps, c);
  return ok(deps);
}

// ---------- transmissão ao vivo ----------
export async function iniciarJogoCampeonato(deps, b) {
  const { c } = await carregar(deps, b && b.id);
  if (!c) return NAO_ACHEI;
  const j = jogoDe(c, b.jogoId);
  if (!j || !j.a || !j.b) return { error: 'Esse jogo ainda não tem os dois times definidos.' };
  if (j.status === 'aovivo') return ok(deps);
  if (j.status !== 'aguardando') return { error: 'Esse jogo já tem resultado.' };
  if (c.jogos.some((x) => x.status === 'aovivo')) return { error: 'Já há um jogo deste campeonato ao vivo. Encerre ele antes.' };
  j.status = 'aovivo'; j.vivo = { a: 0, b: 0 }; j.parciais = []; j.lances = [];
  await gravar(deps, c);
  await avisarTodos(deps, { titulo: '🔴 Ao vivo: ' + nomeDoTime(c, j.a) + ' × ' + nomeDoTime(c, j.b), corpo: c.nome + ' · ' + j.fase + '. Acompanhe ponto a ponto em Campeonatos.' });
  return ok(deps);
}

// um ponto pro time (b.timeId), com o jogador e o tipo do lance quando souber
export async function lanceCampeonato(deps, b) {
  const { c } = await carregar(deps, b && b.id);
  if (!c) return NAO_ACHEI;
  const j = jogoDe(c, b.jogoId);
  if (!j || j.status !== 'aovivo') return { error: 'Esse jogo não está ao vivo.' };
  const timeId = texto(b.timeId);
  if (timeId !== j.a && timeId !== j.b) return { error: 'Time inválido.' };
  const tipo = TIPOS_LANCE.includes(b.tipo) ? b.tipo : 'ponto';
  const jogadorId = tipo === 'erro' ? '' : texto(b.jogadorId);
  if (jogadorId && !(c.times.find((x) => x.id === timeId).jogadores || []).some((p) => p.id === jogadorId)) return { error: 'Esse jogador não é desse time.' };
  const lado = timeId === j.a ? 'a' : 'b';
  if (j.vivo[lado] >= 99) return { error: 'Placar no limite.' };
  j.vivo[lado]++;
  j.lances.push({ id: gerarId(deps), set: j.parciais.length + 1, t: timeId, j: jogadorId, tipo, em: agora(deps), placar: [j.vivo.a, j.vivo.b] });
  await gravar(deps, c);
  return ok(deps);
}

// tira o último ponto do set em andamento
export async function desfazerLanceCampeonato(deps, b) {
  const { c } = await carregar(deps, b && b.id);
  if (!c) return NAO_ACHEI;
  const j = jogoDe(c, b.jogoId);
  if (!j || j.status !== 'aovivo') return { error: 'Esse jogo não está ao vivo.' };
  const ultimo = j.lances[j.lances.length - 1];
  if (!ultimo || ultimo.set !== j.parciais.length + 1) return { error: 'Não há ponto para desfazer neste set.' };
  j.lances.pop();
  const lado = ultimo.t === j.a ? 'a' : 'b';
  j.vivo[lado] = Math.max(0, j.vivo[lado] - 1);
  await gravar(deps, c);
  return ok(deps);
}

// fecha o set em andamento com o placar que está no ar; se o jogo ficou decidido, encerra o jogo
export async function fecharSetCampeonato(deps, b) {
  const { c } = await carregar(deps, b && b.id);
  if (!c) return NAO_ACHEI;
  const j = jogoDe(c, b.jogoId);
  if (!j || j.status !== 'aovivo') return { error: 'Esse jogo não está ao vivo.' };
  if (j.vivo.a === j.vivo.b) return { error: 'O set não pode terminar empatado.' };
  const parciais = j.parciais.concat([[j.vivo.a, j.vivo.b]]);
  const r = resultadoDasParciais(parciais, melhorDeDoJogo(c, j));
  if (!r.erro) return fecharJogo(deps, c, j, parciais); // decidiu
  j.parciais = parciais; j.vivo = { a: 0, b: 0 }; // ainda tem set pela frente
  await gravar(deps, c);
  return ok(deps);
}

// some com o campeonato (só admin). Nada é apagado do banco: fica marcado e deixa de aparecer.
export async function removerCampeonato(deps, b) {
  const { c } = await carregar(deps, b && b.id);
  if (!c) return NAO_ACHEI;
  c.removido = true;
  await gravar(deps, c);
  return ok(deps);
}
