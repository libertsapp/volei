// 🗓️ Mensalistas (v25.0). Jogador que paga por mês em vez de pagar por jogo.
//   - o admin define o VALOR da mensalidade e o DIA do pagamento, e diz quem é mensalista (no máximo o número de vagas
//     do jogo; v26.1: o admin pode subir esse número até o dobro, pra dia com dois horários);
//   - o admin marca a mensalidade de cada mês como paga: o dinheiro entra no caixa como um lançamento de entrada;
//   - o mensalista "em dia" entra sozinho no check-in quando ele abre, e o jogo já fica coberto (não paga o valor do dia);
//   - se preferir não jogar, é só tirar o nome: a fila de espera sobe, como sempre.
// "Em dia" numa data de jogo = era mensalista nessa data E (a mensalidade do mês do jogo está paga OU o jogo é até o
// dia do pagamento — tolerância). Depois do vencimento, quem não pagou vira avulso: não entra sozinho e paga o dia.
//
// Tudo fica numa chave só das configurações ("mensalistas", JSON), sem tabela nova:
//   { valor, dia, limite, pix, lista: [{ id, desde, ate, jogo }], espera: [{ id, desde }],
//     pagos: { 'aaaa-mm': { <jogadorId>: { em, por, valor, lancamentoId } } } }
// v25.1: "jogo" = horário preferido do mensalista em dia com dois jogos (1 ou 2; é nele que entra sozinho, e pode ser
// movido no check-in); "espera" = fila de quem quer virar mensalista quando abrir vaga; "pix" = chave pra mensagem de cobrança.
// "lista" guarda também quem JÁ FOI mensalista (com "ate"), pra o financeiro dos dias antigos não mudar quando alguém sai.
// As contas puras daqui têm uma cópia no app (bloco <mensalistas-puro> do volei-dashboard.html): mexeu numa, mexa na outra.
import { texto, mapearConfig, mapearFinanceiro, mapearCheckins } from './mapeadores.js';
import { aposAdicionarCheckin } from './financeiro.js'; // (financeiro.js também importa daqui: só funções, usadas depois de carregar)
import { enviarParaOrganizadores, enviarParaJogadores } from './notificacoes.js';
import { decodificar, ehJpeg } from './fotos.js';
import { CAMINHO_DO_COFRE } from './cofre.js';
// v25.2: "valores" = reajustes com data ([{ desde: 'aaaa-mm', valor }]): cada mês usa o último reajuste que já vale nele
// (mês atrasado continua com o valor antigo); "pedido: true" na fila = foi o próprio jogador que pediu pelo Meu Perfil.
// v25.3: "avisos" = { 'aaaa-mm': { <jogadorId>: quando } }, quem avisou "já paguei" e espera a baixa do admin; "ausentes" =
// [jogadorId], mensalistas que avisaram que não vão no PRÓXIMO jogo (não entram sozinhos; a lista zera ao lançar); "desde"
// no futuro = mensalista que só começa num mês que vem (já guarda a vaga, mas ainda não é cobrado nem entra sozinho).
// v27.1: "antecipado" = true faz a mensalidade vencer no MÊS ANTERIOR (janeiro vence no dia `dia` de dezembro; aí o dia vai
// até 31 e, em mês mais curto, vale o último dia). Use SEMPRE mensVencimento(m, mes); nunca monte a data com m.dia direto.
// v27.0: "comprovantes" = { 'aaaa-mm': { <jogadorId>: { caminho, tipo: 'jpg'|'pdf', em } } }: o arquivo que o PRÓPRIO
// mensalista anexou (mês atual ou o próximo, pra pagar adiantado). O arquivo mora no cofre privado (deps.cofre); só a
// própria pessoa e o admin abrem. Enviar marca também o "já paguei"; a baixa segue só do admin. Guardado por 12 meses.

export const CHAVE = 'mensalistas';
export const CHAVE_PENDENTES = 'mensalistasPendentes'; // { data, ids }: mensalistas do 2º horário que não entraram porque o dia só tem um jogo (v27.8)
export const CHAVE_LANCADO = 'mensalistasLancadosEm'; // data do check-in em que os mensalistas já foram lançados (uma vez por data)
export const MESES_GUARDADOS = 24;
const MAXIMO = 99999999.99;
const ehData = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const ehMes = (s) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(s || ''));
const hojeBrasil = (agora) => new Date(agora.getTime() - 3 * 3600000).toISOString().slice(0, 10);
const diaAnterior = (data) => new Date(Date.parse(data + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10);

// ---------- contas puras (cópia no app) ----------
// Aceita o JSON guardado (texto ou objeto) e devolve sempre o formato completo; o que estiver fora do formato é descartado.
export function mensNormalizar(bruto) {
  let o = bruto;
  if (typeof o === 'string') { try { o = JSON.parse(o || '{}'); } catch { o = {}; } }
  if (!o || typeof o !== 'object' || Array.isArray(o)) o = {};
  const valor = Number(o.valor);
  const dia = Math.trunc(Number(o.dia));
  const limite = Math.trunc(Number(o.limite));
  const lista = (Array.isArray(o.lista) ? o.lista : [])
    .filter((x) => x && typeof x === 'object' && texto(x.id) && ehData(x.desde))
    .map((x) => ({ id: texto(x.id), desde: String(x.desde), ate: ehData(x.ate) ? String(x.ate) : null, jogo: Number(x.jogo) === 2 ? 2 : 1 }));
  // fila de espera: sem repetir ninguém e sem quem já é mensalista
  const espera = [];
  for (const x of (Array.isArray(o.espera) ? o.espera : [])) {
    if (!x || typeof x !== 'object' || !texto(x.id) || !ehData(x.desde)) continue;
    const id = texto(x.id);
    if (espera.some((e) => e.id === id) || lista.some((l) => l.id === id && !l.ate)) continue;
    // jogo (v27.2) = fila do 1º ou do 2º horário; quem entrou antes disso fica sem horário escolhido
    const jogoFila = Number(x.jogo) === 1 || Number(x.jogo) === 2 ? Number(x.jogo) : 0;
    espera.push({ id, desde: String(x.desde), ...(x.pedido === true ? { pedido: true } : {}), ...(jogoFila ? { jogo: jogoFila } : {}) });
  }
  // reajustes: um por mês (o último vence), em ordem, no máximo 24
  const porMes = {};
  for (const x of (Array.isArray(o.valores) ? o.valores : [])) {
    const v = x && typeof x === 'object' ? Number(x.valor) : NaN;
    if (!x || typeof x !== 'object' || !ehMes(x.desde) || !Number.isFinite(v) || v < 0) continue;
    porMes[String(x.desde)] = Math.round(v * 100) / 100;
  }
  const valores = Object.keys(porMes).sort().slice(-24).map((desde) => ({ desde, valor: porMes[desde] }));
  const pagos = {};
  if (o.pagos && typeof o.pagos === 'object' && !Array.isArray(o.pagos)) {
    for (const mes of Object.keys(o.pagos)) {
      if (!ehMes(mes) || !o.pagos[mes] || typeof o.pagos[mes] !== 'object') continue;
      const doMes = {};
      for (const id of Object.keys(o.pagos[mes])) {
        const p = o.pagos[mes][id];
        if (!p || typeof p !== 'object') continue;
        doMes[id] = { em: texto(p.em), por: texto(p.por), valor: Number(p.valor) || 0, lancamentoId: texto(p.lancamentoId) };
      }
      if (Object.keys(doMes).length) pagos[mes] = doMes;
    }
  }
  // 💬 "já paguei": só de mês ainda não pago
  const avisos = {};
  if (o.avisos && typeof o.avisos === 'object' && !Array.isArray(o.avisos)) {
    for (const mes of Object.keys(o.avisos)) {
      if (!ehMes(mes) || !o.avisos[mes] || typeof o.avisos[mes] !== 'object') continue;
      const doMes = {};
      for (const id of Object.keys(o.avisos[mes])) if (texto(o.avisos[mes][id]) && !(pagos[mes] && pagos[mes][id])) doMes[id] = texto(o.avisos[mes][id]);
      if (Object.keys(doMes).length) avisos[mes] = doMes;
    }
  }
  // 📎 comprovantes anexados pelo próprio mensalista
  const comprovantes = {};
  if (o.comprovantes && typeof o.comprovantes === 'object' && !Array.isArray(o.comprovantes)) {
    for (const mes of Object.keys(o.comprovantes)) {
      if (!ehMes(mes) || !o.comprovantes[mes] || typeof o.comprovantes[mes] !== 'object') continue;
      const doMes = {};
      for (const id of Object.keys(o.comprovantes[mes])) {
        const c = o.comprovantes[mes][id];
        if (!c || typeof c !== 'object' || !texto(c.em) || (c.tipo !== 'jpg' && c.tipo !== 'pdf')) continue;
        doMes[id] = { caminho: texto(c.caminho), tipo: c.tipo, em: texto(c.em) };
      }
      if (Object.keys(doMes).length) comprovantes[mes] = doMes;
    }
  }
  // 🙅 "não vou no próximo jogo": só quem é mensalista, sem repetir
  const ausentes = [];
  for (const x of (Array.isArray(o.ausentes) ? o.ausentes : [])) {
    const id = texto(x);
    if (id && !ausentes.includes(id) && lista.some((l) => l.id === id && !l.ate)) ausentes.push(id);
  }
  return {
    valor: Number.isFinite(valor) && valor >= 0 ? Math.round(valor * 100) / 100 : 0,
    dia: dia >= 1 && dia <= (o.antecipado === true ? 31 : 28) ? dia : 10,
    antecipado: o.antecipado === true, // vence no mês anterior (cobrança antes do mês começar)
    limite: limite >= 1 && limite <= 999 ? limite : 0, // máximo de mensalistas que o admin definiu; 0 = igual às vagas do jogo
    pix: texto(o.pix).trim().slice(0, 80),
    valores, lista, espera, pagos, avisos, ausentes, comprovantes
  };
}
// quantos mensalistas cabem: o número que o admin definiu, até o DOBRO das vagas do jogo (v26.1: o dia pode ter dois
// horários, cada um com as suas vagas); sem número definido = as vagas de um jogo
export const mensLimite = (m, vagas) => {
  const v = Math.max(0, Math.trunc(Number(vagas)) || 0);
  return m && m.limite > 0 ? Math.min(m.limite, v * 2) : v;
};
// lugar de alguém na fila de espera (v27.2): cada horário tem a sua fila, então conta só quem está na frente NA MESMA
// fila (1º horário, 2º horário ou "sem horário escolhido"). Grupo de um horário só = todos sem horário = a fila inteira.
export function mensFilaPosicao(m, id) {
  const i = m.espera.findIndex((e) => e.id === id);
  if (i < 0) return { posicao: 0, jogo: 0 };
  const jogo = m.espera[i].jogo || 0;
  return { posicao: 1 + m.espera.slice(0, i).filter((e) => (e.jogo || 0) === jogo).length, jogo };
}
export const MENS_AVISO_DIAS = 5;
// ⏰ aviso de vencimento (v27.4): a mensalidade ainda sem pagar que vence de hoje até daqui a MENS_AVISO_DIAS dias.
// Olha o mês atual e o próximo (com vencimento antecipado, a do mês que vem vence neste). null = nada vencendo por agora.
export function mensAVencer(m, id, hojeIso) {
  const hoje = String(hojeIso || ''), mesHoje = hoje.slice(0, 7);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(hoje)) return null;
  const total = Number(mesHoje.slice(0, 4)) * 12 + Number(mesHoje.slice(5, 7)); // já aponta para o mês seguinte
  const proximo = Math.floor(total / 12) + '-' + String(total % 12 + 1).padStart(2, '0');
  for (const mes of [mesHoje, proximo]) {
    const era = m.lista.some((x) => x.id === String(id) && x.desde.slice(0, 7) <= mes && (!x.ate || x.ate.slice(0, 7) >= mes));
    if (!era || mensPago(m, mes, id)) continue;
    const vencimento = mensVencimento(m, mes);
    const dias = Math.round((Date.parse(vencimento + 'T12:00:00Z') - Date.parse(hoje + 'T12:00:00Z')) / 86400000);
    if (dias >= 0 && dias <= MENS_AVISO_DIAS) return { mes, vencimento, dias };
  }
  return null;
}
export const mensMesDe = (data) => String(data || '').slice(0, 7);
// quanto custa a mensalidade de um mês: o último reajuste que já vale nele; sem reajuste, o valor base
export function mensValorDoMes(m, mes) {
  let valor = m.valor;
  for (const v of (m.valores || [])) if (v.desde <= mes) valor = v.valor;
  return valor;
}
// era mensalista nessa data? (entre "desde" e "ate", os dois inclusive; sem "ate" = ainda é)
export function mensEhMensalista(m, id, data) {
  return (m.lista || []).some((x) => x.id === String(id) && x.desde <= data && (!x.ate || data <= x.ate));
}
export function mensPago(m, mes, id) {
  return !!(m.pagos && m.pagos[mes] && m.pagos[mes][String(id)]);
}
// dia em que vence a mensalidade de um mês ('aaaa-mm-dd'): no próprio mês ou, com "antecipado", no mês anterior.
// Dia que o mês não tem (30 de fevereiro) vira o último dia dele.
export function mensVencimento(m, mes) {
  let ano = Number(String(mes).slice(0, 4)), n = Number(String(mes).slice(5, 7));
  if (m && m.antecipado) { n -= 1; if (n < 1) { n = 12; ano -= 1; } }
  const ultimo = new Date(Date.UTC(ano, n, 0)).getUTCDate();
  return ano + '-' + String(n).padStart(2, '0') + '-' + String(Math.min(Number(m && m.dia) || 10, ultimo)).padStart(2, '0');
}
// o jogo dessa data está coberto pela mensalidade dessa pessoa? (é o "em dia" do cabeçalho)
export function mensCoberto(m, data, id) {
  if (!m || !ehData(data) || !id || !mensEhMensalista(m, id, data)) return false;
  return mensPago(m, mensMesDe(data), id) || String(data) <= mensVencimento(m, mensMesDe(data));
}
// quem é mensalista HOJE (sem "ate"), na ordem em que foi lançado
export const mensAtivos = (m) => (m.lista || []).filter((x) => !x.ate);

// ---------- leitura ----------
// t = repo.lerTudo(). Pagamento cujo lançamento foi estornado direto no Financeiro deixa de valer (a marca some sozinha).
export function lerMensalistas(t) {
  const linha = (t.config || []).find((c) => c.chave === CHAVE);
  const m = mensNormalizar(linha ? linha.valor : null);
  const estornados = new Set((t.fin_lancamentos || []).filter((l) => l.estornado === true).map((l) => texto(l.id)));
  for (const mes of Object.keys(m.pagos)) {
    for (const id of Object.keys(m.pagos[mes])) {
      const lanc = m.pagos[mes][id].lancamentoId;
      if (lanc && estornados.has(lanc)) delete m.pagos[mes][id];
    }
    if (!Object.keys(m.pagos[mes]).length) delete m.pagos[mes];
  }
  return m;
}
// o que vai pro app (leitura pública, como os pagamentos do dia): sem o id do lançamento. null = o grupo não usa mensalistas
// (a resposta do GET fica idêntica à de antes)
export function blocoMensalistas(t) {
  if (!(t.config || []).some((c) => c.chave === CHAVE)) return null;
  const m = lerMensalistas(t);
  const pagos = {};
  for (const mes of Object.keys(m.pagos)) {
    pagos[mes] = {};
    for (const id of Object.keys(m.pagos[mes])) { const p = m.pagos[mes][id]; pagos[mes][id] = { em: p.em, por: p.por, valor: p.valor }; }
  }
  // 📎 do comprovante só sai QUE existe, o tipo e quando: o caminho do arquivo nunca vai pro app
  const comprovantes = {};
  for (const mes of Object.keys(m.comprovantes)) {
    comprovantes[mes] = {};
    for (const id of Object.keys(m.comprovantes[mes])) { const c = m.comprovantes[mes][id]; comprovantes[mes][id] = { caminho: '', tipo: c.tipo, em: c.em }; }
  }
  // 🕗 quem ficou de fora do check-in ABERTO por ser do 2º horário num dia de um jogo só (o app mostra o botão "trazer todos")
  const pend = lerPendentes(t);
  const pendentes = pend.data && pend.data === texto(mapearConfig(t.config).checkinDataAberta) ? pend.ids : [];
  return { valor: m.valor, dia: m.dia, antecipado: m.antecipado, limite: m.limite, pix: m.pix, valores: m.valores, lista: m.lista, espera: m.espera, pagos, avisos: m.avisos, ausentes: m.ausentes, comprovantes, pendentes };
}
function lerPendentes(t) {
  const linha = (t.config || []).find((c) => c.chave === CHAVE_PENDENTES);
  try {
    const v = JSON.parse(texto(linha && linha.valor) || '{}') || {};
    return { data: /^\d{4}-\d{2}-\d{2}$/.test(texto(v.data)) ? texto(v.data) : '', ids: Array.isArray(v.ids) ? v.ids.map(String) : [] };
  } catch { return { data: '', ids: [] }; }
}
const gravarPendentes = (deps, data, ids) => deps.repo.gravarConfig([{ chave: CHAVE_PENDENTES, valor: JSON.stringify({ data, ids }) }]);
const temDoisJogos = (t, data) => { const j2 = mapearConfig(t.config).checkinJogo2; return !!(j2 && texto(j2.data) === data); };

// ---------- gravação ----------
const agora = (deps) => deps.relogio().toISOString();
const gerarId = (deps) => (deps.gerarId ? deps.gerarId() : globalThis.crypto.randomUUID());
const nomeDe = (auth) => (auth && (auth.nome || auth.email)) || 'Desconhecido';
async function gravar(deps, m) {
  // só os meses mais recentes ficam guardados (a chave não cresce pra sempre)
  const meses = Object.keys(m.pagos).sort().reverse().slice(0, MESES_GUARDADOS);
  const pagos = {};
  for (const mes of meses) pagos[mes] = m.pagos[mes];
  // "já paguei" só interessa enquanto o mês é recente: ficam os 3 últimos meses avisados
  const avisos = {};
  for (const mes of Object.keys(m.avisos || {}).sort().slice(-3)) avisos[mes] = m.avisos[mes];
  await deps.repo.gravarConfig([{ chave: CHAVE, valor: JSON.stringify({ valor: m.valor, dia: m.dia, antecipado: m.antecipado === true, limite: m.limite, pix: m.pix, valores: m.valores, lista: m.lista, espera: m.espera, pagos, avisos, ausentes: m.ausentes || [], comprovantes: m.comprovantes || {} }) }]);
}
async function log(deps, auth, acao, detalhe) {
  await deps.repo.inserirFinLog({ timestamp: agora(deps), nome: nomeDe(auth), email: (auth && auth.email) || '', acao, detalhe: { texto: JSON.stringify(detalhe) } });
}
async function ok(deps) {
  const t = await deps.repo.lerTudo();
  return { status: 'ok', mensalistas: blocoMensalistas(t), financeiro: mapearFinanceiro(t) };
}
const jogadorDoGrupo = (t, id) => (t.jogadores || []).find((j) => j.id === String(id) && !j.convidado && !j.removido) || null;
const nomeDoJogador = (j) => (j ? (texto(j.apelido) || texto(j.nome)) : '');

// valor da mensalidade, dia do pagamento (1 a 28, pra existir em todo mês) e número máximo de mensalistas
// (b.limite: vazio ou 0 = igual às vagas do jogo; sem o campo = não mexe)
export async function salvarMensalistasConfig(deps, b, auth) {
  const bruto = b && b.valor;
  const valor = Number(String(bruto === undefined || bruto === null || bruto === '' ? 0 : bruto).replace(',', '.'));
  if (!Number.isFinite(valor) || valor < 0) return { error: 'O valor da mensalidade precisa ser um número maior ou igual a zero.' };
  if (valor > MAXIMO) return { error: 'Valor alto demais (máximo 99.999.999,99).' };
  const dia = Number(b && b.dia);
  const t = await deps.repo.lerTudo();
  const m = lerMensalistas(t);
  // b.antecipado (v27.1): true = vence no mês anterior; sem o campo, fica como está. Só no antecipado o dia vai até 31.
  const antecipado = b && b.antecipado !== undefined ? b.antecipado === true : m.antecipado;
  if (!Number.isInteger(dia) || dia < 1 || dia > (antecipado ? 31 : 28)) return { error: 'O dia do pagamento precisa ser de 1 a ' + (antecipado ? 31 : 28) + '.' };
  const antes = { valor: m.valor, dia: m.dia, antecipado: m.antecipado, limite: m.limite, valores: m.valores.slice() };
  // b.aPartirDe ('aaaa-mm', opcional) = reajuste com data: o valor novo só vale desse mês em diante (os meses anteriores,
  // inclusive os atrasados, continuam com o valor de antes). Sem ele, o valor troca pra todos os meses ainda não pagos.
  const mesHoje = hojeBrasil(deps.relogio()).slice(0, 7);
  const novoValor = Math.round(valor * 100) / 100;
  const aPartirDe = texto(b && b.aPartirDe);
  if (aPartirDe && !ehMes(aPartirDe)) return { error: 'Mês do reajuste inválido.' };
  if (aPartirDe && aPartirDe < mesHoje) return { error: 'O reajuste só pode valer deste mês em diante.' };
  if (b && b.limite !== undefined) {
    const limite = b.limite === null || b.limite === '' ? 0 : Number(b.limite);
    if (!Number.isInteger(limite) || limite < 0) return { error: 'O número de mensalistas precisa ser um número inteiro (ou vazio, pra valer o número de vagas).' };
    const vagas = mapearConfig(t.config).checkinVagas || 16;
    if (limite > vagas * 2) return { error: 'O número de mensalistas não pode passar de ' + (vagas * 2) + ': são ' + vagas + ' vagas do jogo, contando os dois horários.' };
    const ativos = mensAtivos(m).length;
    if (limite > 0 && limite < ativos) return { error: 'Já existem ' + ativos + ' mensalistas. Tire alguém antes de baixar o número para ' + limite + '.' };
    m.limite = limite;
  }
  if (b && b.pix !== undefined) m.pix = texto(b.pix).trim().slice(0, 80);
  if (aPartirDe) {
    m.valores = m.valores.filter((v) => v.desde < aPartirDe); // reajuste marcado pra depois desse mês é substituído
    if (novoValor !== mensValorDoMes(m, aPartirDe)) m.valores.push({ desde: aPartirDe, valor: novoValor });
  } else if (novoValor !== mensValorDoMes(m, mesHoje)) {
    m.valor = novoValor; // mudou sem data: vale pra tudo que está em aberto, e os reajustes marcados deixam de existir
    m.valores = [];
  }
  m.dia = dia;
  m.antecipado = antecipado;
  await gravar(deps, m);
  await log(deps, auth, 'salvarMensalistasConfig', { antes, depois: { valor: m.valor, dia: m.dia, antecipado: m.antecipado, limite: m.limite, valores: m.valores } });
  return ok(deps);
}

// lança (ativo = true) ou tira (ativo = false) um jogador como mensalista. b.jogo (1 ou 2) = horário preferido em dia com
// dois jogos; mandar ativo = true com outro "jogo" pra quem já é mensalista só troca a preferência.
export async function definirMensalista(deps, b, auth) {
  const id = texto(b && b.jogadorId);
  if (!id) return { error: 'Jogador inválido.' };
  const t = await deps.repo.lerTudo();
  const m = lerMensalistas(t);
  const hoje = hojeBrasil(deps.relogio());
  const atual = m.lista.find((x) => x.id === id && !x.ate);
  if (b.ativo) {
    const jogador = jogadorDoGrupo(t, id);
    if (!jogador) return { error: 'Jogador não encontrado no cadastro.' };
    const jogoPedido = b.jogo === undefined || b.jogo === null || b.jogo === '' ? 0 : (Number(b.jogo) === 2 ? 2 : 1);
    // b.desdeMes ('aaaa-mm', opcional; v25.3) = começa só nesse mês: até lá guarda a vaga, sem cobrança nem entrada automática
    const mesHoje = hoje.slice(0, 7), desdeMes = texto(b.desdeMes);
    if (desdeMes && !ehMes(desdeMes)) return { error: 'Mês de início inválido.' };
    if (desdeMes && desdeMes < mesHoje) return { error: 'O início só pode ser deste mês em diante.' };
    const desde = desdeMes && desdeMes > mesHoje ? desdeMes + '-01' : hoje;
    if (atual) {
      const mudou = {};
      if (jogoPedido && atual.jogo !== jogoPedido) { atual.jogo = jogoPedido; mudou.jogo = jogoPedido; }
      // o mês de início é sempre editável (v27.7): quem ainda não começou troca à vontade; quem já começou pode ser adiado
      // para um mês que vem, desde que não exista mensalidade paga nos meses que deixariam de valer
      if (desdeMes && atual.desde !== desde && (atual.desde > hoje || desde > hoje)) {
        if (atual.desde <= hoje) {
          const pago = Object.keys(m.pagos).filter((k) => k >= atual.desde.slice(0, 7) && k < desdeMes && m.pagos[k] && m.pagos[k][id]).sort()[0];
          if (pago) return { error: 'A mensalidade de ' + pago.slice(5, 7) + '/' + pago.slice(0, 4) + ' já está paga. Desfaça esse pagamento antes de adiar o início.' };
        }
        atual.desde = desde; mudou.desde = desde;
      }
      if (Object.keys(mudou).length) {
        await gravar(deps, m);
        await log(deps, auth, 'definirMensalista', { jogadorId: id, jogadorNome: nomeDoJogador(jogador), ativo: true, ...mudou });
      }
      return ok(deps);
    }
    const vagas = mapearConfig(t.config).checkinVagas || 16;
    const cabem = mensLimite(m, vagas);
    if (m.limite > 0 && mensAtivos(m).length >= cabem) {
      return { error: 'O número de mensalistas definido pelo admin já foi atingido (' + cabem + '). Tire um mensalista ou aumente esse número antes.' };
    }
    if (mensAtivos(m).length >= cabem) {
      return { error: 'O limite de mensalistas é o número de vagas do jogo (' + vagas + '). Tire um mensalista ou aumente as vagas antes.' };
    }
    // sem horário dito na hora de lançar, vale o da fila em que a pessoa esperava (v27.2)
    const daFila = m.espera.find((e) => e.id === id);
    m.lista.push({ id, desde, ate: null, jogo: jogoPedido || (daFila && daFila.jogo) || 1 });
    m.espera = m.espera.filter((e) => e.id !== id); // saiu da fila: virou mensalista
    await gravar(deps, m);
    await log(deps, auth, 'definirMensalista', { jogadorId: id, jogadorNome: nomeDoJogador(jogador), ativo: true, desde });
    // quem foi lançado fica sabendo (v25.3) — principalmente quem estava na fila de espera
    try {
      const doMes = mensValorDoMes(m, desde.slice(0, 7));
      await enviarParaJogadores(deps, [id], { titulo: '🗓️ Você agora é mensalista',
        corpo: (desde > hoje ? 'A partir de ' + desde.slice(5, 7) + '/' + desde.slice(0, 4) + '. ' : '')
          + 'Mensalidade' + (doMes > 0 ? ' de R$ ' + doMes.toFixed(2).replace('.', ',') : '') + ' até o dia ' + m.dia + (m.antecipado ? ' do mês anterior' : ' de cada mês') + '. Em dia, você entra sozinho no check-in.' });
    } catch { /* o aviso é bônus: nunca derruba o lançamento */ }
    return ok(deps);
  }
  if (!atual) return ok(deps);
  // sai a partir de hoje: o último dia como mensalista foi ontem. Lançado e tirado no mesmo dia = nunca foi (a linha some)
  const ate = diaAnterior(hoje);
  if (ate < atual.desde) m.lista = m.lista.filter((x) => x !== atual);
  else atual.ate = ate;
  await gravar(deps, m);
  await log(deps, auth, 'definirMensalista', { jogadorId: id, jogadorNome: nomeDoJogador((t.jogadores || []).find((j) => j.id === id)), ativo: false });
  return ok(deps);
}

// 📋 fila de espera de mensalista (v25.1): quem quer a próxima vaga. Entrar na fila não muda nada no check-in nem no
// financeiro; quando abre vaga, o admin lança a pessoa pela fila (não é automático: virar mensalista é assumir um pagamento).
export async function filaMensalista(deps, b, auth) {
  const id = texto(b && b.jogadorId);
  if (!id) return { error: 'Jogador inválido.' };
  const t = await deps.repo.lerTudo();
  const m = lerMensalistas(t);
  const naFila = m.espera.some((e) => e.id === id);
  if (b.ativo) {
    const jogador = jogadorDoGrupo(t, id);
    if (!jogador) return { error: 'Jogador não encontrado no cadastro.' };
    if (mensAtivos(m).some((x) => x.id === id)) return { error: 'Essa pessoa já é mensalista.' };
    // b.jogo (1|2, opcional; v27.2) = fila do 1º ou do 2º horário. Quem já está na fila só troca de horário, sem perder o lugar
    const jogo = Number(b.jogo) === 1 || Number(b.jogo) === 2 ? Number(b.jogo) : 0;
    if (naFila) {
      const e = m.espera.find((x) => x.id === id);
      if (!jogo || e.jogo === jogo) return ok(deps);
      e.jogo = jogo;
    } else m.espera.push({ id, desde: hojeBrasil(deps.relogio()), ...(jogo ? { jogo } : {}) });
    await gravar(deps, m);
    await log(deps, auth, 'filaMensalista', { jogadorId: id, jogadorNome: nomeDoJogador(jogador), ativo: true, ...(jogo ? { jogo } : {}) });
    return ok(deps);
  }
  if (!naFila) return ok(deps);
  m.espera = m.espera.filter((e) => e.id !== id);
  await gravar(deps, m);
  await log(deps, auth, 'filaMensalista', { jogadorId: id, jogadorNome: nomeDoJogador((t.jogadores || []).find((j) => j.id === id)), ativo: false });
  return ok(deps);
}

// 🙋 "Quero ser mensalista" (v25.2): o PRÓPRIO jogador (conta vinculada) entra ou sai da fila de espera. Só pede: quem
// lança é o admin. Avisa quem organiza. A resposta não leva o financeiro (quem pede pode ser um jogador comum).
export async function pedirMensalista(deps, b, auth) {
  const id = texto(auth && auth.jogadorId);
  if (!id) return { error: 'Vincule sua conta a um jogador antes de pedir.' };
  const t = await deps.repo.lerTudo();
  if (!(t.config || []).some((c) => c.chave === CHAVE)) return { error: 'Este grupo ainda não tem mensalistas.' };
  const m = lerMensalistas(t);
  const jogador = jogadorDoGrupo(t, id);
  if (!jogador) return { error: 'Jogador não encontrado no cadastro.' };
  const naFila = m.espera.some((e) => e.id === id);
  if (b && b.ativo) {
    if (mensAtivos(m).some((x) => x.id === id)) return { error: 'Você já é mensalista.' };
    // b.jogo (1|2, opcional; v27.2) = a pessoa escolhe a fila do 1º ou do 2º horário
    const jogo = Number(b.jogo) === 1 || Number(b.jogo) === 2 ? Number(b.jogo) : 0;
    if (!naFila) {
      m.espera.push({ id, desde: hojeBrasil(deps.relogio()), pedido: true, ...(jogo ? { jogo } : {}) });
      await gravar(deps, m);
      await log(deps, auth, 'filaMensalista', { jogadorId: id, jogadorNome: nomeDoJogador(jogador), ativo: true, pedido: true, ...(jogo ? { jogo } : {}) });
      try {
        await enviarParaOrganizadores(deps, { titulo: '🗓️ ' + nomeDoJogador(jogador) + ' quer ser mensalista',
          corpo: 'Entrou na fila de espera' + (jogo ? ' do ' + jogo + 'º horário' : '') + '. O admin lança em Jogadores > Mensalistas quando houver vaga.' });
      } catch { /* o aviso é bônus: nunca derruba o pedido */ }
    } else if (jogo) {
      const e = m.espera.find((x) => x.id === id);
      if (e.jogo !== jogo) {
        // quem ainda não tinha escolhido só marca o horário (guarda o lugar); trocar de uma fila pra outra é entrar no fim dela
        if (!e.jogo) e.jogo = jogo;
        else {
          m.espera = m.espera.filter((x) => x.id !== id);
          m.espera.push({ id, desde: hojeBrasil(deps.relogio()), pedido: true, jogo });
        }
        await gravar(deps, m);
        await log(deps, auth, 'filaMensalista', { jogadorId: id, jogadorNome: nomeDoJogador(jogador), ativo: true, pedido: true, jogo });
      }
    }
  } else if (naFila) {
    m.espera = m.espera.filter((e) => e.id !== id);
    await gravar(deps, m);
    await log(deps, auth, 'filaMensalista', { jogadorId: id, jogadorNome: nomeDoJogador(jogador), ativo: false, pedido: true });
  }
  return { status: 'ok', mensalistas: blocoMensalistas(await deps.repo.lerTudo()) };
}

// 💬 "Já paguei" (v25.3): o PRÓPRIO mensalista avisa que pagou um mês. Não dá baixa (isso é só do admin): deixa a marca
// na lista e avisa quem organiza. b.ativo = false desfaz o aviso.
export async function avisarPagamentoMensalidade(deps, b, auth) {
  const id = texto(auth && auth.jogadorId), mes = texto(b && b.mes);
  if (!id) return { error: 'Vincule sua conta a um jogador antes.' };
  if (!ehMes(mes)) return { error: 'Mês inválido.' };
  const t = await deps.repo.lerTudo();
  const m = lerMensalistas(t);
  const noMes = m.lista.some((x) => x.id === id && mensMesDe(x.desde) <= mes && (!x.ate || mensMesDe(x.ate) >= mes));
  if (!noMes) return { error: 'Você não é mensalista nesse mês.' };
  if (mensPago(m, mes, id)) return { error: 'Essa mensalidade já está marcada como paga.' };
  const ja = !!(m.avisos[mes] && m.avisos[mes][id]);
  if (b.ativo === false) {
    if (ja) { delete m.avisos[mes][id]; if (!Object.keys(m.avisos[mes]).length) delete m.avisos[mes]; await gravar(deps, m); }
  } else if (!ja) {
    if (!m.avisos[mes]) m.avisos[mes] = {};
    m.avisos[mes][id] = agora(deps);
    await gravar(deps, m);
    const nome = nomeDoJogador(jogadorDoGrupo(t, id));
    await log(deps, auth, 'avisarPagamentoMensalidade', { jogadorId: id, jogadorNome: nome, mes });
    try {
      await enviarParaOrganizadores(deps, { titulo: '💬 ' + nome + ' avisou que pagou a mensalidade',
        corpo: 'Mensalidade de ' + mes.slice(5) + '/' + mes.slice(0, 4) + '. Confira o pagamento; o admin dá baixa em Jogadores > Mensalistas.' });
    } catch { /* o aviso é bônus */ }
  }
  return { status: 'ok', mensalistas: blocoMensalistas(await deps.repo.lerTudo()) };
}

// 🙅 "Não vou no próximo jogo" (v25.3): o PRÓPRIO mensalista avisa antes de o check-in abrir, e a vaga dele já nasce
// livre pros avulsos. Vale só pro próximo lançamento automático. Com o check-in já aberto não serve: é só tirar o nome.
export async function ausenciaMensalista(deps, b, auth) {
  const id = texto(auth && auth.jogadorId);
  if (!id) return { error: 'Vincule sua conta a um jogador antes.' };
  const t = await deps.repo.lerTudo();
  const m = lerMensalistas(t);
  if (!mensAtivos(m).some((x) => x.id === id)) return { error: 'Só mensalista usa este aviso.' };
  const aberta = texto(mapearConfig(t.config).checkinDataAberta);
  const marca = (t.config || []).find((c) => c.chave === CHAVE_LANCADO);
  const jaLancou = ehData(aberta) && aberta >= hojeBrasil(deps.relogio()) && marca && texto(marca.valor) === aberta;
  const esta = m.ausentes.includes(id);
  if (b && b.ativo === false) {
    if (esta) { m.ausentes = m.ausentes.filter((x) => x !== id); await gravar(deps, m); }
  } else if (!esta) {
    if (jaLancou) return { error: 'O check-in já está aberto: é só tirar seu nome da lista.' };
    m.ausentes.push(id);
    await gravar(deps, m);
    await log(deps, auth, 'ausenciaMensalista', { jogadorId: id, jogadorNome: nomeDoJogador(jogadorDoGrupo(t, id)) });
  }
  return { status: 'ok', mensalistas: blocoMensalistas(await deps.repo.lerTudo()) };
}

// ✕ desfaz um reajuste marcado pra um mês que ainda não chegou (v25.3). Reajuste que já vale não sai por aqui.
export async function removerReajusteMensalidade(deps, b, auth) {
  const desde = texto(b && b.desde);
  if (!ehMes(desde)) return { error: 'Mês do reajuste inválido.' };
  const t = await deps.repo.lerTudo();
  const m = lerMensalistas(t);
  if (desde <= hojeBrasil(deps.relogio()).slice(0, 7)) return { error: 'Esse reajuste já está valendo. Para mudar o valor, salve um valor novo.' };
  const alvo = m.valores.find((v) => v.desde === desde);
  if (!alvo) return ok(deps);
  m.valores = m.valores.filter((v) => v !== alvo);
  await gravar(deps, m);
  await log(deps, auth, 'removerReajusteMensalidade', { desde, valor: alvo.valor });
  return ok(deps);
}

// 2º jogo criado DEPOIS de o check-in abrir (v25.2; v27.8). Duas coisas acontecem:
// 1) quem entrou pelo lançamento automático (id "mens-...") e ainda está no jogo 1, mas cujo horário agora é o jogo 2,
//    vai pra ele — quem se moveu ou entrou à mão fica;
// 2) os mensalistas do 2º horário que tinham ficado de fora (dia de um jogo só) entram agora, cada um no seu jogo.
export async function moverMensalistasParaJogo2(deps, data) {
  const t = await deps.repo.lerTudo();
  if (!(t.config || []).some((c) => c.chave === CHAVE)) return 0;
  const m = lerMensalistas(t), ativos = mensAtivos(m);
  let movidos = 0;
  for (const c of (t.checkins || [])) {
    if (texto(c.data) !== data || (Number(c.jogo) || 1) !== 1 || !texto(c.id).startsWith('mens-' + data + '-')) continue;
    const x = ativos.find((a) => a.id === texto(c.jogador_id));
    if (!x || jogoDoMensalista(t, data, x) !== 2) continue;
    if (await deps.repo.moverCheckinDeJogo(c.id, 2)) movidos++;
  }
  return movidos + await lancarPendentes(deps, t, m, data);
}
// põe na lista quem estava esperando (pendentes) e zera a espera. Devolve quantos entraram.
async function lancarPendentes(deps, t, m, data) {
  const pend = lerPendentes(t);
  if (pend.data !== data || !pend.ids.length) return 0;
  await gravarPendentes(deps, data, []);
  const ativos = mensAtivos(m);
  let lancados = 0;
  for (const id of pend.ids) {
    const x = ativos.find((a) => a.id === id);
    if (x && mensCoberto(m, data, id) && await lancarUmNoCheckin(deps, t, data, x)) lancados++;
  }
  if (lancados) await aposAdicionarCheckin(deps, data);
  return lancados;
}
// 🕗 "Trazer todos os mensalistas" (v27.8): em dia de um jogo só, quem é do 2º horário não entra sozinho; quem organiza
// decide trazer todos pra lista do único jogo (quem passar das vagas fica na espera do dia).
export async function trazerMensalistas(deps, b, auth) {
  const t = await deps.repo.lerTudo();
  const data = texto(mapearConfig(t.config).checkinDataAberta);
  if (!ehData(data) || lerPendentes(t).data !== data || !lerPendentes(t).ids.length) return { error: 'Não há mensalistas esperando para entrar neste check-in.' };
  const trazidos = await lancarPendentes(deps, t, lerMensalistas(t), data);
  await log(deps, auth, 'trazerMensalistas', { data, trazidos });
  return { ...(await ok(deps)), trazidos };
}

// em qual jogo o mensalista entra sozinho, se o dia tem mesmo dois jogos: o do 1º horário no jogo que começa MAIS CEDO e
// o do 2º no mais tarde (o "jogo 2" do dia pode ter sido marcado pra antes do jogo 1; v27.8). Com um jogo só, nele.
function jogoDoMensalista(t, data, x) {
  const cfg = mapearConfig(t.config), j2 = cfg.checkinJogo2;
  if (!j2 || texto(j2.data) !== data) return 1;
  const cedo = texto(j2.horario) < texto(cfg.checkinHorario) ? 2 : 1;
  return x && x.jogo === 2 ? (cedo === 1 ? 2 : 1) : cedo;
}
// põe UM mensalista na lista do dia (se ainda não está em nenhum jogo dele). true = entrou.
async function lancarUmNoCheckin(deps, t, data, x) {
  const jogador = jogadorDoGrupo(t, x.id);
  const idCheckin = 'mens-' + data + '-' + x.id;
  if (!jogador) return false;
  if ((t.checkins || []).some((c) => texto(c.id) === idCheckin || (texto(c.data) === data && texto(c.jogador_id) === x.id))) return false;
  await deps.repo.inserirCheckin({ id: idCheckin, data, jogador_id: x.id, jogador_nome: nomeDoJogador(jogador) || null,
    estrelas: Number(jogador.estrelas) || 0, sexo: texto(jogador.sexo) || null, estrelas_ajustadas: null, jogo: jogoDoMensalista(t, data, x) });
  return true;
}

// marca (pago = true) ou desmarca a mensalidade de um mês. b.valor (opcional) = valor recebido NESTE pagamento, quando o
// admin combinou outro valor (proporcional de quem entrou no meio do mês, desconto); sem ele vale o valor mensal.
// Se o check-in do mês está aberto e a pessoa só não tinha entrado por estar atrasada, ela entra na lista agora. Marcar põe o dinheiro no caixa (lançamento de entrada, na
// data de hoje); desmarcar estorna esse lançamento. Só vale pra quem foi mensalista em algum dia daquele mês.
export async function marcarMensalidade(deps, b, auth) {
  const id = texto(b && b.jogadorId), mes = texto(b && b.mes);
  if (!id) return { error: 'Jogador inválido.' };
  if (!ehMes(mes)) return { error: 'Mês inválido.' };
  const t = await deps.repo.lerTudo();
  const m = lerMensalistas(t);
  const noMes = m.lista.some((x) => x.id === id && mensMesDe(x.desde) <= mes && (!x.ate || mensMesDe(x.ate) >= mes));
  if (!noMes) return { error: 'Essa pessoa não é mensalista nesse mês.' };
  const jogador = (t.jogadores || []).find((j) => j.id === id);
  const nome = nomeDoJogador(jogador);
  const rotuloMes = mes.slice(5) + '/' + mes.slice(0, 4);
  const jaPago = mensPago(m, mes, id);
  if (b.pago) {
    if (jaPago) return ok(deps);
    let valor = mensValorDoMes(m, mes);
    if (b.valor !== undefined && b.valor !== null && b.valor !== '') {
      valor = Number(String(b.valor).replace(',', '.'));
      if (!Number.isFinite(valor) || valor < 0) return { error: 'O valor recebido precisa ser um número maior ou igual a zero.' };
      if (valor > MAXIMO) return { error: 'Valor alto demais (máximo 99.999.999,99).' };
      valor = Math.round(valor * 100) / 100;
    }
    const dataAberta = texto(mapearConfig(t.config).checkinDataAberta);
    const cobertoAntes = mensCoberto(m, dataAberta, id);
    let lancamentoId = '';
    if (valor > 0) {
      lancamentoId = gerarId(deps);
      await deps.repo.inserirFinLancamento({ id: lancamentoId, data: hojeBrasil(deps.relogio()), tipo: 'entrada',
        descricao: ('Mensalidade ' + rotuloMes + ' — ' + nome).slice(0, 120), valor,
        criado_por: nomeDe(auth), criado_em: agora(deps), estornado: false, estornado_por: null, estornado_em: null });
    }
    if (!m.pagos[mes]) m.pagos[mes] = {};
    m.pagos[mes][id] = { em: agora(deps), por: nomeDe(auth), valor, lancamentoId };
    if (m.avisos[mes] && m.avisos[mes][id]) { delete m.avisos[mes][id]; if (!Object.keys(m.avisos[mes]).length) delete m.avisos[mes]; } // o "já paguei" foi atendido
    await gravar(deps, m);
    await log(deps, auth, 'marcarMensalidade', { jogadorId: id, jogadorNome: nome, mes, valor });
    // pagou com o check-in do mês já aberto: se não estava coberto (atrasado) e agora está, entra na lista (fim da fila do dia)
    let entrou = '';
    const ativo = mensAtivos(m).find((x) => x.id === id);
    if (ativo && ehData(dataAberta) && dataAberta >= hojeBrasil(deps.relogio()) && mensMesDe(dataAberta) === mes
        && !cobertoAntes && mensCoberto(m, dataAberta, id)) {
      if (!temDoisJogos(t, dataAberta) && ativo.jogo === 2) {
        // dia de um jogo só e a pessoa é do 2º horário: fica esperando o "trazer todos" (ou o 2º jogo), como os outros
        const pend = lerPendentes(t);
        const naLista = (t.checkins || []).some((c) => texto(c.data) === dataAberta && texto(c.jogador_id) === id);
        if (!naLista) await gravarPendentes(deps, dataAberta, [...new Set([...(pend.data === dataAberta ? pend.ids : []), id])]);
      } else if (await lancarUmNoCheckin(deps, t, dataAberta, ativo)) {
        entrou = dataAberta;
        await aposAdicionarCheckin(deps, dataAberta);
      }
    }
    const r = await ok(deps);
    return entrou ? { ...r, entrouNoCheckin: entrou } : r;
  }
  if (!jaPago) return ok(deps);
  const pago = m.pagos[mes][id];
  if (pago.lancamentoId) await deps.repo.estornarFinLancamento(pago.lancamentoId, { por: nomeDe(auth), em: agora(deps) });
  delete m.pagos[mes][id];
  if (!Object.keys(m.pagos[mes]).length) delete m.pagos[mes];
  await gravar(deps, m);
  await log(deps, auth, 'desmarcarMensalidade', { jogadorId: id, jogadorNome: nome, mes, valor: pago.valor });
  return ok(deps);
}

// Check-in aberto numa data: os mensalistas em dia entram sozinhos na lista. Com dois jogos no dia, os do 1º horário no
// jogo mais cedo e os do 2º no mais tarde; com um jogo só, entram os do 1º horário e os do 2º ficam esperando (pendentes)
// até quem organiza tocar em "trazer todos" ou criar o 2º jogo (v27.8). UMA vez por data (a marca é gravada
// antes — quem tirou o nome pra ceder a vaga não volta se o check-in for salvo de novo). Primeiro quem já pagou o mês, na
// ordem em que pagou; depois quem ainda está na tolerância, na ordem da lista. Data antiga (correção) não lança ninguém.
// Devolve quantos entraram. Quem chama (configuracoes.js) roda depois o gancho do financeiro.
export async function lancarMensalistasNoCheckin(deps, data) {
  if (!ehData(data)) return 0;
  const t = await deps.repo.lerTudo();
  if (!(t.config || []).some((c) => c.chave === CHAVE)) return 0;
  const marca = (t.config || []).find((c) => c.chave === CHAVE_LANCADO);
  if (marca && texto(marca.valor) === data) return 0;
  await deps.repo.gravarConfig([{ chave: CHAVE_LANCADO, valor: data }]);
  if (data < diaAnterior(hojeBrasil(deps.relogio()))) return 0;
  const m = lerMensalistas(t);
  const mes = mensMesDe(data);
  // 🙅 quem avisou "não vou no próximo jogo" fica de fora desta vez, e o aviso se gasta aqui
  const ausentes = new Set(m.ausentes);
  if (m.ausentes.length) { m.ausentes = []; await gravar(deps, m); }
  const emDia = mensAtivos(m).filter((x) => mensCoberto(m, data, x.id) && !ausentes.has(x.id));
  const quando = (x) => (mensPago(m, mes, x.id) ? m.pagos[mes][x.id].em || '0' : '9999');
  emDia.sort((a, b) => (quando(a) < quando(b) ? -1 : quando(a) > quando(b) ? 1 : 0)); // sort estável: empate mantém a ordem da lista
  const dois = temDoisJogos(t, data);
  await gravarPendentes(deps, data, dois ? [] : emDia.filter((x) => x.jogo === 2).map((x) => x.id));
  let lancados = 0;
  for (const x of emDia) if ((dois || x.jogo !== 2) && await lancarUmNoCheckin(deps, t, data, x)) lancados++;
  return lancados;
}

// ---------- 📎 comprovante de pagamento (v27.0) ----------
export const COMPROVANTE_LIMITE_BYTES = 400 * 1024; // o corpo da requisição vai até 600 KB (edge.js); em base64 isso dá ~440 KB de arquivo
export const COMPROVANTE_MESES_GUARDADOS = 12;
const ehPdf = (b) => b.length >= 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d; // "%PDF-"
const mesSeguinte = (mes) => { const a = Number(mes.slice(0, 4)), m = Number(mes.slice(5)); return m === 12 ? (a + 1) + '-01' : a + '-' + String(m + 1).padStart(2, '0'); };
const rotuloMes = (mes) => mes.slice(5) + '/' + mes.slice(0, 4);
const ehMensalistaNoMes = (m, id, mes) => m.lista.some((x) => x.id === id && mensMesDe(x.desde) <= mes && (!x.ate || mensMesDe(x.ate) >= mes));
async function apagarDoCofre(deps, caminho) {
  try { if (deps.cofre && CAMINHO_DO_COFRE.test(texto(caminho))) await deps.cofre.apagar(caminho); } catch { /* limpeza nunca derruba a ação */ }
}
function tirarComprovante(m, mes, id) {
  if (!m.comprovantes[mes] || !m.comprovantes[mes][id]) return null;
  const c = m.comprovantes[mes][id];
  delete m.comprovantes[mes][id];
  if (!Object.keys(m.comprovantes[mes]).length) delete m.comprovantes[mes];
  return c;
}

// O PRÓPRIO mensalista anexa o comprovante (foto JPEG ou PDF) do mês atual ou do PRÓXIMO (pagamento adiantado). Não dá
// baixa: marca o "já paguei", guarda o arquivo no cofre privado e avisa quem organiza. Enviar de novo troca o arquivo.
export async function enviarComprovanteMensalidade(deps, b, auth) {
  if (!deps.cofre) return { error: 'Envio de comprovante não configurado neste servidor.' };
  const id = texto(auth && auth.jogadorId), mes = texto(b && b.mes);
  if (!id) return { error: 'Vincule sua conta a um jogador antes.' };
  if (!ehMes(mes)) return { error: 'Mês inválido.' };
  const mesHoje = mensMesDe(hojeBrasil(deps.relogio()));
  if (mes !== mesHoje && mes !== mesSeguinte(mesHoje)) return { error: 'O comprovante vale para o mês atual ou para o próximo.' };
  const bytes = decodificar(b && b.base64, COMPROVANTE_LIMITE_BYTES);
  if (bytes === 'grande' || (bytes && bytes.length > COMPROVANTE_LIMITE_BYTES)) return { error: 'Arquivo grande demais (máximo 400 KB).' };
  if (!bytes || !bytes.length) return { error: 'Arquivo inválido.' };
  const tipo = ehJpeg(bytes) ? 'jpg' : ehPdf(bytes) ? 'pdf' : '';
  if (!tipo) return { error: 'O comprovante precisa ser uma foto (JPEG) ou um PDF.' };
  const t = await deps.repo.lerTudo();
  const m = lerMensalistas(t);
  if (!ehMensalistaNoMes(m, id, mes)) return { error: 'Você não é mensalista nesse mês.' };
  if (mensPago(m, mes, id)) return { error: 'Essa mensalidade já está marcada como paga.' };
  const rnd = crypto.getRandomValues(new Uint8Array(8));
  const caminho = mes + '/' + id.replace(/[^0-9A-Za-z_-]/g, '') + '-' + deps.relogio().getTime() + '-' + Array.from(rnd, (n) => n.toString(16).padStart(2, '0')).join('') + '.' + tipo;
  await deps.cofre.enviar(caminho, bytes, tipo === 'pdf' ? 'application/pdf' : 'image/jpeg');
  const antigo = tirarComprovante(m, mes, id);
  if (!m.comprovantes[mes]) m.comprovantes[mes] = {};
  m.comprovantes[mes][id] = { caminho, tipo, em: agora(deps) };
  const jaAvisou = !!(m.avisos[mes] && m.avisos[mes][id]);
  if (!jaAvisou) { if (!m.avisos[mes]) m.avisos[mes] = {}; m.avisos[mes][id] = agora(deps); }
  await gravar(deps, m);
  if (antigo) await apagarDoCofre(deps, antigo.caminho);
  const nome = nomeDoJogador(jogadorDoGrupo(t, id));
  await log(deps, auth, 'enviarComprovanteMensalidade', { jogadorId: id, jogadorNome: nome, mes, tipo, troca: !!antigo });
  if (!antigo) {
    try {
      await enviarParaOrganizadores(deps, { titulo: '📎 ' + nome + ' enviou o comprovante da mensalidade',
        corpo: 'Mensalidade de ' + rotuloMes(mes) + '. O admin abre o comprovante e dá baixa em Jogadores > Mensalistas.' });
    } catch { /* o aviso é bônus */ }
  }
  return { status: 'ok', mensalistas: blocoMensalistas(await deps.repo.lerTudo()) };
}

// Abre o comprovante: só a PRÓPRIA pessoa e o admin. Devolve um link que vale por 2 minutos (o arquivo não tem endereço fixo).
export async function verComprovanteMensalidade(deps, b, auth) {
  if (!deps.cofre) return { error: 'Envio de comprovante não configurado neste servidor.' };
  const id = texto(b && b.jogadorId), mes = texto(b && b.mes);
  if (!id || !ehMes(mes)) return { error: 'Comprovante inválido.' };
  if (!(auth && (auth.perfil === 'admin' || (auth.jogadorId && texto(auth.jogadorId) === id)))) return { error: 'Só a própria pessoa e o admin podem abrir o comprovante.' };
  const m = lerMensalistas(await deps.repo.lerTudo());
  const c = m.comprovantes[mes] && m.comprovantes[mes][id];
  if (!c || !CAMINHO_DO_COFRE.test(c.caminho)) return { error: 'Não há comprovante desse mês.' };
  const url = await deps.cofre.link(c.caminho, 120);
  if (!url) return { error: 'O arquivo do comprovante não está mais disponível.' };
  return { status: 'ok', url, tipo: c.tipo, em: c.em };
}

// Apaga o comprovante. A própria pessoa só enquanto o mês não foi pago (desfaz também o "já paguei"); o admin a qualquer
// hora — antes da baixa é a "recusa": o aviso some da lista e a pessoa é avisada pra mandar de novo.
export async function removerComprovanteMensalidade(deps, b, auth) {
  const id = texto(b && b.jogadorId), mes = texto(b && b.mes);
  if (!id || !ehMes(mes)) return { error: 'Comprovante inválido.' };
  const admin = !!(auth && auth.perfil === 'admin'), dono = !!(auth && auth.jogadorId && texto(auth.jogadorId) === id);
  if (!admin && !dono) return { error: 'Só a própria pessoa e o admin podem apagar o comprovante.' };
  const t = await deps.repo.lerTudo();
  const m = lerMensalistas(t);
  const pago = mensPago(m, mes, id);
  if (!admin && pago) return { error: 'Essa mensalidade já foi paga: o comprovante fica guardado.' };
  const c = tirarComprovante(m, mes, id);
  if (!c) return { error: 'Não há comprovante desse mês.' };
  if (!pago && m.avisos[mes] && m.avisos[mes][id]) { delete m.avisos[mes][id]; if (!Object.keys(m.avisos[mes]).length) delete m.avisos[mes]; }
  await gravar(deps, m);
  await apagarDoCofre(deps, c.caminho);
  const nome = nomeDoJogador(jogadorDoGrupo(t, id));
  await log(deps, auth, 'removerComprovanteMensalidade', { jogadorId: id, jogadorNome: nome, mes, peloAdmin: !dono });
  if (!dono && !pago) {
    try {
      await enviarParaJogadores(deps, [id], { titulo: '📎 Comprovante não aceito',
        corpo: 'O comprovante da mensalidade de ' + rotuloMes(mes) + ' não foi aceito. Envie de novo pelo Meu Perfil ou fale com quem organiza.' });
    } catch { /* o aviso é bônus */ }
  }
  return { status: 'ok', mensalistas: blocoMensalistas(await deps.repo.lerTudo()) };
}

// Limpeza diária (lembreteDoDia): comprovante de mês com mais de 12 meses é apagado do cofre e da lista. Devolve quantos.
export async function limparComprovantesAntigos(deps, t) {
  if (!(t.config || []).some((c) => c.chave === CHAVE)) return 0;
  const m = lerMensalistas(t);
  const hoje = hojeBrasil(deps.relogio());
  const corte = (Number(hoje.slice(0, 4)) - 1) + hoje.slice(4, 7); // mesmo mês do ano passado: dele pra trás, sai
  const velhos = Object.keys(m.comprovantes).filter((mes) => mes <= corte);
  if (!velhos.length) return 0;
  let n = 0;
  const caminhos = [];
  for (const mes of velhos) { for (const id of Object.keys(m.comprovantes[mes])) { caminhos.push(m.comprovantes[mes][id].caminho); n++; } delete m.comprovantes[mes]; }
  await gravar(deps, m);
  for (const c of caminhos) await apagarDoCofre(deps, c);
  return n;
}
