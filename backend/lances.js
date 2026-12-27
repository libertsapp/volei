// Lances do jogo ao vivo (v23.0): durante a transmissão, o organizador escolhe os DOIS times que estão em quadra
// (ex.: Time 1 × Time 3) e marca o que cada jogador fez — ponto de saque, cortada, bola salva, levou bolada...
//   - lance de PONTO (saque, cortada, bloqueio, largadinha) soma +1 no placar do jogo pro time do jogador;
//   - lance de ERRO (errou o saque, bola na rede) dá +1 pro adversário;
//   - os outros (bola salva, levantada e os de zoeira) só ficam registrados;
//   - "ponto" e "menos" são o toque direto no número (+1 sem dono e a correção −1): nem todo ponto tem um ícone;
//   - "fim" encerra o jogo: o vencedor ganha +1 VITÓRIA no Ao Vivo (o placar de vitórias por time de sempre) e o
//     placar de pontos zera pro próximo jogo.
// Uma tabela só ("lances", ajuste 20), no estilo livro-caixa: cada toque é uma linha e o placar do jogo é a soma delas.
// Fora de TABELAS: se a tabela não existir neste schema, o bloco vem nulo e o resto do app segue igual.
// Os totais por jogador vão pro cartão dele; quem marca é organizador/admin (matriz em permissoes.js).
import { texto } from './mapeadores.js';

// efeito: 'ponto' = +1 pro time do jogador; 'erro' = +1 pro adversário; '' = só registra
export const TIPOS = {
  saque: 'ponto', cortada: 'ponto', bloqueio: 'ponto', largada: 'ponto',
  salvou: '', levantou: '', errou_saque: 'erro', rede: 'erro',
  bolada: '', furou: '', lua: '', deixa: '',
  centavos: '', nao_move: '', isolou: '', roubar: '' // zoeira nova (v23.3): nenhuma mexe no placar
};
export const DIAS_NO_GET = 30;
// quantos jogos encerrados (os mais recentes) vão no GET, pra área "Jogos e destaques salvos" (v23.1)
export const JOGOS_NO_GET = 300;

const INDISPONIVEL = { error: 'Os lances do jogo ainda não estão ligados neste grupo.' };
const NAO_ACHOU_TRANSMISSAO = 'Essa transmissão não foi encontrada (pode já ter sido encerrada).';
const semTabela = (deps) => typeof deps.repo.lerLances !== 'function';
const agoraDe = (deps) => (deps.relogio ? deps.relogio() : new Date());
const iso = (v) => (v instanceof Date ? v.toISOString() : new Date(v).toISOString());
const novoId = (deps) => texto(deps.gerarId ? deps.gerarId() : globalThis.crypto.randomUUID()).replace(/[^A-Za-z0-9._-]/g, '');
const inteiro = (v) => (Number.isInteger(v) ? v : (/^\d+$/.test(texto(v)) ? Number(texto(v)) : NaN));

function avisar(deps, onde, erro) {
  try { if (typeof deps.avisar === 'function') deps.avisar(onde + ': ' + (erro && erro.message ? erro.message : erro)); } catch { /* nada */ }
}

// ordem em que aconteceram: a coluna "ordem" (sequência do banco) e, na falta, o horário
const naOrdem = (a, b) => {
  const x = Number(a.ordem), y = Number(b.ordem);
  if (Number.isFinite(x) && Number.isFinite(y) && x !== y) return x - y;
  return iso(a.criado_em).localeCompare(iso(b.criado_em));
};

// placar de pontos de UM jogo (linhas já na ordem): { a, b } na ordem time_a × time_b
export function placarDoJogo(linhas) {
  const p = { a: 0, b: 0 };
  for (const l of linhas) {
    const lado = Number(l.time_index) === Number(l.time_a) ? 'a' : 'b';
    const outro = lado === 'a' ? 'b' : 'a';
    if (l.tipo === 'ponto' || TIPOS[l.tipo] === 'ponto') p[lado]++;
    else if (TIPOS[l.tipo] === 'erro') p[outro]++;
    else if (l.tipo === 'menos') p[lado] = Math.max(0, p[lado] - 1);
  }
  return p;
}

// o jogo em andamento da rodada (o de número mais alto, se ainda não tem "fim") e o número do próximo
export function jogoAberto(linhasDaRodada) {
  const linhas = linhasDaRodada.slice().sort(naOrdem);
  const maior = linhas.reduce((m, l) => Math.max(m, Number(l.jogo) || 0), 0);
  const doUltimo = linhas.filter((l) => (Number(l.jogo) || 0) === maior);
  if (!doUltimo.length || doUltimo.some((l) => l.tipo === 'fim')) return { aberto: null, proximo: maior + 1 };
  return { aberto: { jogo: maior, timeA: Number(doUltimo[0].time_a), timeB: Number(doUltimo[0].time_b), linhas: doUltimo }, proximo: maior + 1 };
}

// o que o app recebe de cada linha (sem o e-mail de quem marcou)
const paraOApp = (l) => ({
  id: texto(l.id), roundId: texto(l.round_id), jogo: Number(l.jogo) || 0, timeA: Number(l.time_a), timeB: Number(l.time_b),
  time: Number(l.time_index), jogadorId: texto(l.jogador_id), tipo: texto(l.tipo), em: iso(l.criado_em)
});

function somar(mapa, jogadorId, tipo) {
  const j = mapa[jogadorId] || (mapa[jogadorId] = {});
  j[tipo] = (j[tipo] || 0) + 1;
}

// bloco público do GET: os lances das rodadas que estão ao vivo (linha a linha, pro placar e o "lance a lance") e os
// totais por jogador (do ano corrente e de sempre, pro cartão), mais os totais por dia dos últimos DIAS_NO_GET dias (mural).
// Lance de rodada que não existe mais (removida) não conta.
// "jogos" (v23.1): cada jogo encerrado (tem "fim") fica guardado com placar, vencedor e o que cada jogador marcou nele,
// do mais recente pro mais antigo — é o que o app mostra depois que a transmissão acaba.
export function mapearLances(linhas, idsDeRodadas, idsAoVivo, agora) {
  const validas = new Set(idsDeRodadas.map(String));
  const aoVivo = new Set(idsAoVivo.map(String));
  const hoje = new Date(agora.getTime() - 3 * 3600000).toISOString().slice(0, 10); // dia no Brasil (-03:00)
  const ano = hoje.slice(0, 4);
  const desde = new Date(agora.getTime() - 3 * 3600000 - DIAS_NO_GET * 86400000).toISOString().slice(0, 10);
  const porJogador = {}, geral = {}, porDia = {};
  const porAno = {}; // { '2026': { jogadorId: { tipo: n } } } — o Ranking mostra os destaques do ano escolhido (v23.3)
  const linhasAoVivo = [];
  const porJogo = new Map();
  for (const l of linhas.slice().sort(naOrdem)) {
    const rid = texto(l.round_id);
    if (!validas.has(rid)) continue;
    if (aoVivo.has(rid)) linhasAoVivo.push(paraOApp(l));
    const chave = rid + '|' + (Number(l.jogo) || 0);
    if (!porJogo.has(chave)) porJogo.set(chave, []);
    porJogo.get(chave).push(l);
    if (!Object.hasOwn(TIPOS, texto(l.tipo)) || !l.jogador_id) continue; // toque no número e fim de jogo não são de ninguém
    const data = texto(l.data).slice(0, 10);
    somar(geral, l.jogador_id, l.tipo);
    if (/^\d{4}$/.test(data.slice(0, 4))) somar(porAno[data.slice(0, 4)] || (porAno[data.slice(0, 4)] = {}), l.jogador_id, l.tipo);
    if (data.slice(0, 4) === ano) somar(porJogador, l.jogador_id, l.tipo);
    if (data >= desde) somar(porDia[data] || (porDia[data] = {}), l.jogador_id, l.tipo);
  }
  const dias = Object.keys(porDia).sort().reverse().map((data) => ({ data, porJogador: porDia[data] }));
  const jogos = [];
  for (const doJogo of porJogo.values()) {
    const fim = doJogo.find((l) => l.tipo === 'fim');
    if (!fim) continue; // jogo em andamento (ou largado sem encerrar) não é resultado
    const p = placarDoJogo(doJogo), marcas = {};
    for (const l of doJogo) if (Object.hasOwn(TIPOS, texto(l.tipo)) && l.jogador_id) somar(marcas, l.jogador_id, l.tipo);
    jogos.push({
      roundId: texto(fim.round_id), data: texto(fim.data).slice(0, 10), jogo: Number(fim.jogo) || 0, timeA: Number(fim.time_a), timeB: Number(fim.time_b),
      placar: [p.a, p.b], vencedor: Number(fim.time_index), em: iso(fim.criado_em), porJogador: marcas
    });
  }
  jogos.sort((x, y) => y.data.localeCompare(x.data) || y.em.localeCompare(x.em));
  return { ano, aoVivo: linhasAoVivo, porJogador, geral, porAno, dias, jogos: jogos.slice(0, JOGOS_NO_GET) };
}

export async function lerBlocoLances(deps, tudo) {
  if (semTabela(deps)) return null;
  try {
    const linhas = await deps.repo.lerLances();
    return mapearLances(linhas, tudo.rodadas.map((r) => r.round_id), tudo.ao_vivo.map((a) => a.round_id), agoraDe(deps));
  } catch (erro) {
    avisar(deps, 'lances indisponíveis', erro);
    return null;
  }
}

// pro polling do Ao Vivo: só as linhas das rodadas que estão sendo transmitidas (null = grupo sem a tabela)
export async function lerLancesAoVivo(deps, idsAoVivo) {
  if (semTabela(deps)) return null;
  try {
    const saida = [];
    for (const rid of idsAoVivo) saida.push(...(await deps.repo.lerLancesDaRodada(String(rid))).sort(naOrdem).map(paraOApp));
    return saida;
  } catch (erro) {
    avisar(deps, 'lances indisponíveis', erro);
    return null;
  }
}

const daRodada = async (deps, rid) => (await deps.repo.lerLancesDaRodada(rid)).sort(naOrdem);
const resposta = async (deps, rid, extra = {}) => ({ status: 'ok', ...extra, lances: (await daRodada(deps, rid)).map(paraOApp) });

// Marca um lance (ou um toque no número). b: { roundId, timeA, timeB, time, jogadorId, tipo }
export async function marcarLance(deps, b, auth) {
  if (semTabela(deps)) return INDISPONIVEL;
  const rid = texto(b && b.roundId);
  const timeA = inteiro(b && b.timeA), timeB = inteiro(b && b.timeB), time = inteiro(b && b.time);
  const tipo = texto(b && b.tipo);
  const jogadorId = texto(b && b.jogadorId);
  const times = await deps.repo.lerAoVivoDaRodada(rid);
  if (times.length === 0) return { error: NAO_ACHOU_TRANSMISSAO };
  const doTime = (i) => times.find((t) => Number(t.time_index) === i);
  if (!doTime(timeA) || !doTime(timeB) || timeA === timeB) return { error: 'Escolha os dois times que estão em quadra.' };
  if (time !== timeA && time !== timeB) return { error: 'Esse time não está em quadra agora.' };
  const ehToque = tipo === 'ponto' || tipo === 'menos';
  if (!ehToque && !Object.hasOwn(TIPOS, tipo)) return { error: 'Lance desconhecido.' };
  if (!ehToque) {
    const jogadores = texto(doTime(time).jogadores).split(',').filter(Boolean);
    if (!jogadorId || !jogadores.includes(jogadorId)) return { error: 'Esse jogador não está nesse time.' };
  }
  const { aberto, proximo } = jogoAberto(await daRodada(deps, rid));
  if (aberto && !((aberto.timeA === timeA && aberto.timeB === timeB) || (aberto.timeA === timeB && aberto.timeB === timeA))) {
    return { error: 'Encerre o jogo que está em andamento antes de trocar os times em quadra.' };
  }
  // dentro do mesmo jogo a ordem dos lados não muda (senão o placar "a × b" trocaria de lado no meio)
  const a = aberto ? aberto.timeA : timeA, bb = aberto ? aberto.timeB : timeB;
  if (tipo === 'menos') {
    const p = placarDoJogo(aberto ? aberto.linhas : []);
    if ((time === a ? p.a : p.b) <= 0) return { error: 'O placar desse time já está em zero.' };
  }
  await deps.repo.inserirLance({
    id: novoId(deps), round_id: rid, data: texto(times[0].data).slice(0, 10), jogo: aberto ? aberto.jogo : proximo, time_a: a, time_b: bb,
    time_index: time, jogador_id: ehToque ? '' : jogadorId, tipo, autor_email: texto(auth && auth.email), criado_em: agoraDe(deps).toISOString()
  });
  return resposta(deps, rid);
}

// Desfaz o último toque do jogo em andamento (jogo já encerrado não volta: aí o ajuste é nas vitórias, à mão)
export async function desfazerLance(deps, b) {
  if (semTabela(deps)) return INDISPONIVEL;
  const rid = texto(b && b.roundId);
  const { aberto } = jogoAberto(await daRodada(deps, rid));
  if (!aberto) return { error: 'Não há lance pra desfazer.' };
  await deps.repo.removerLance(aberto.linhas[aberto.linhas.length - 1].id);
  return resposta(deps, rid);
}

// Encerra o jogo em andamento: grava o "fim" e dá +1 vitória pro vencedor no Ao Vivo (com o registro no log de sempre)
export async function encerrarJogo(deps, b, auth) {
  if (semTabela(deps)) return INDISPONIVEL;
  const rid = texto(b && b.roundId);
  const times = await deps.repo.lerAoVivoDaRodada(rid);
  if (times.length === 0) return { error: NAO_ACHOU_TRANSMISSAO };
  const { aberto } = jogoAberto(await daRodada(deps, rid));
  if (!aberto) return { error: 'Não há jogo em andamento.' };
  const p = placarDoJogo(aberto.linhas);
  if (p.a === p.b) return { error: 'O placar está empatado: ajuste antes de encerrar o jogo.' };
  const vencedor = p.a > p.b ? aberto.timeA : aberto.timeB;
  const linha = times.find((t) => Number(t.time_index) === vencedor);
  if (!linha) return { error: 'O time vencedor não está mais nessa transmissão.' };
  const agora = agoraDe(deps).toISOString();
  await deps.repo.inserirLance({
    id: novoId(deps), round_id: rid, data: texto(times[0].data).slice(0, 10), jogo: aberto.jogo, time_a: aberto.timeA, time_b: aberto.timeB,
    time_index: vencedor, jogador_id: '', tipo: 'fim', autor_email: texto(auth && auth.email), criado_em: agora
  });
  // o log primeiro, como no salvarParcialAoVivo: se algo falhar depois, a vitória não muda sem rastro
  await deps.repo.inserirAoVivoLog([{ round_id: rid, time_index: vencedor, time_nome: texto(linha.time_nome), delta: 1, timestamp: agora }]);
  await deps.repo.atualizarVitoriasAoVivo(linha.id, (Number(linha.vitorias) || 0) + 1);
  return resposta(deps, rid, { vencedor, placar: [p.a, p.b] });
}
