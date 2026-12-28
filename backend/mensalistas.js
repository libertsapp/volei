// 🗓️ Mensalistas (v25.0). Jogador que paga por mês em vez de pagar por jogo.
//   - o admin define o VALOR da mensalidade e o DIA do pagamento, e diz quem é mensalista (no máximo o número de vagas
//     do jogo, pra nunca sobrar mensalista sem vaga);
//   - o admin marca a mensalidade de cada mês como paga: o dinheiro entra no caixa como um lançamento de entrada;
//   - o mensalista "em dia" entra sozinho no check-in quando ele abre, e o jogo já fica coberto (não paga o valor do dia);
//   - se preferir não jogar, é só tirar o nome: a fila de espera sobe, como sempre.
// "Em dia" numa data de jogo = era mensalista nessa data E (a mensalidade do mês do jogo está paga OU o jogo é até o
// dia do pagamento — tolerância). Depois do vencimento, quem não pagou vira avulso: não entra sozinho e paga o dia.
//
// Tudo fica numa chave só das configurações ("mensalistas", JSON), sem tabela nova:
//   { valor, dia, lista: [{ id, desde, ate }], pagos: { 'aaaa-mm': { <jogadorId>: { em, por, valor, lancamentoId } } } }
// "lista" guarda também quem JÁ FOI mensalista (com "ate"), pra o financeiro dos dias antigos não mudar quando alguém sai.
// As contas puras daqui têm uma cópia no app (bloco <mensalistas-puro> do volei-dashboard.html): mexeu numa, mexa na outra.
import { texto, mapearConfig, mapearFinanceiro, mapearCheckins } from './mapeadores.js';

export const CHAVE = 'mensalistas';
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
    .map((x) => ({ id: texto(x.id), desde: String(x.desde), ate: ehData(x.ate) ? String(x.ate) : null }));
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
  return {
    valor: Number.isFinite(valor) && valor >= 0 ? Math.round(valor * 100) / 100 : 0,
    dia: dia >= 1 && dia <= 28 ? dia : 10,
    limite: limite >= 1 && limite <= 999 ? limite : 0, // máximo de mensalistas que o admin definiu; 0 = igual às vagas do jogo
    lista, pagos
  };
}
// quantos mensalistas cabem: o número que o admin definiu, nunca acima das vagas do jogo (sem número definido = as vagas)
export const mensLimite = (m, vagas) => {
  const v = Math.max(0, Math.trunc(Number(vagas)) || 0);
  return m && m.limite > 0 ? Math.min(m.limite, v) : v;
};
export const mensMesDe = (data) => String(data || '').slice(0, 7);
// era mensalista nessa data? (entre "desde" e "ate", os dois inclusive; sem "ate" = ainda é)
export function mensEhMensalista(m, id, data) {
  return (m.lista || []).some((x) => x.id === String(id) && x.desde <= data && (!x.ate || data <= x.ate));
}
export function mensPago(m, mes, id) {
  return !!(m.pagos && m.pagos[mes] && m.pagos[mes][String(id)]);
}
// o jogo dessa data está coberto pela mensalidade dessa pessoa? (é o "em dia" do cabeçalho)
export function mensCoberto(m, data, id) {
  if (!m || !ehData(data) || !id || !mensEhMensalista(m, id, data)) return false;
  return mensPago(m, mensMesDe(data), id) || Number(String(data).slice(8, 10)) <= m.dia;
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
  return { valor: m.valor, dia: m.dia, limite: m.limite, lista: m.lista, pagos };
}

// ---------- gravação ----------
const agora = (deps) => deps.relogio().toISOString();
const gerarId = (deps) => (deps.gerarId ? deps.gerarId() : globalThis.crypto.randomUUID());
const nomeDe = (auth) => (auth && (auth.nome || auth.email)) || 'Desconhecido';
async function gravar(deps, m) {
  // só os meses mais recentes ficam guardados (a chave não cresce pra sempre)
  const meses = Object.keys(m.pagos).sort().reverse().slice(0, MESES_GUARDADOS);
  const pagos = {};
  for (const mes of meses) pagos[mes] = m.pagos[mes];
  await deps.repo.gravarConfig([{ chave: CHAVE, valor: JSON.stringify({ valor: m.valor, dia: m.dia, limite: m.limite, lista: m.lista, pagos }) }]);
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
  if (!Number.isInteger(dia) || dia < 1 || dia > 28) return { error: 'O dia do pagamento precisa ser de 1 a 28.' };
  const t = await deps.repo.lerTudo();
  const m = lerMensalistas(t);
  const antes = { valor: m.valor, dia: m.dia, limite: m.limite };
  if (b && b.limite !== undefined) {
    const limite = b.limite === null || b.limite === '' ? 0 : Number(b.limite);
    if (!Number.isInteger(limite) || limite < 0) return { error: 'O número de mensalistas precisa ser um número inteiro (ou vazio, pra valer o número de vagas).' };
    const vagas = mapearConfig(t.config).checkinVagas || 16;
    if (limite > vagas) return { error: 'O número de mensalistas não pode passar das vagas do jogo (' + vagas + ').' };
    const ativos = mensAtivos(m).length;
    if (limite > 0 && limite < ativos) return { error: 'Já existem ' + ativos + ' mensalistas. Tire alguém antes de baixar o número para ' + limite + '.' };
    m.limite = limite;
  }
  m.valor = Math.round(valor * 100) / 100;
  m.dia = dia;
  await gravar(deps, m);
  await log(deps, auth, 'salvarMensalistasConfig', { antes, depois: { valor: m.valor, dia: m.dia, limite: m.limite } });
  return ok(deps);
}

// lança (ativo = true) ou tira (ativo = false) um jogador como mensalista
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
    if (atual) return ok(deps);
    const vagas = mapearConfig(t.config).checkinVagas || 16;
    if (m.limite > 0 && m.limite <= vagas && mensAtivos(m).length >= m.limite) {
      return { error: 'O número de mensalistas definido pelo admin já foi atingido (' + m.limite + '). Tire um mensalista ou aumente esse número antes.' };
    }
    if (mensAtivos(m).length >= vagas) {
      return { error: 'O limite de mensalistas é o número de vagas do jogo (' + vagas + '). Tire um mensalista ou aumente as vagas antes.' };
    }
    m.lista.push({ id, desde: hoje, ate: null });
    await gravar(deps, m);
    await log(deps, auth, 'definirMensalista', { jogadorId: id, jogadorNome: nomeDoJogador(jogador), ativo: true });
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

// marca (pago = true) ou desmarca a mensalidade de um mês. Marcar põe o dinheiro no caixa (lançamento de entrada, na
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
    let lancamentoId = '';
    if (m.valor > 0) {
      lancamentoId = gerarId(deps);
      await deps.repo.inserirFinLancamento({ id: lancamentoId, data: hojeBrasil(deps.relogio()), tipo: 'entrada',
        descricao: ('Mensalidade ' + rotuloMes + ' — ' + nome).slice(0, 120), valor: m.valor,
        criado_por: nomeDe(auth), criado_em: agora(deps), estornado: false, estornado_por: null, estornado_em: null });
    }
    if (!m.pagos[mes]) m.pagos[mes] = {};
    m.pagos[mes][id] = { em: agora(deps), por: nomeDe(auth), valor: m.valor, lancamentoId };
    await gravar(deps, m);
    await log(deps, auth, 'marcarMensalidade', { jogadorId: id, jogadorNome: nome, mes, valor: m.valor });
    return ok(deps);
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

// Check-in aberto numa data: os mensalistas em dia entram sozinhos na lista do jogo 1, UMA vez por data (a marca é gravada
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
  const emDia = mensAtivos(m).filter((x) => mensCoberto(m, data, x.id));
  const quando = (x) => (mensPago(m, mes, x.id) ? m.pagos[mes][x.id].em || '0' : '9999');
  emDia.sort((a, b) => (quando(a) < quando(b) ? -1 : quando(a) > quando(b) ? 1 : 0)); // sort estável: empate mantém a ordem da lista
  const jaNaLista = new Set(mapearCheckins(t.checkins).filter((c) => c.data === data && c.jogo === 1).map((c) => c.jogadorId));
  const idsUsados = new Set((t.checkins || []).map((c) => texto(c.id)));
  let lancados = 0;
  for (const x of emDia) {
    const jogador = jogadorDoGrupo(t, x.id);
    const idCheckin = 'mens-' + data + '-' + x.id;
    if (!jogador || jaNaLista.has(x.id) || idsUsados.has(idCheckin)) continue;
    await deps.repo.inserirCheckin({ id: idCheckin, data, jogador_id: x.id, jogador_nome: nomeDoJogador(jogador) || null,
      estrelas: Number(jogador.estrelas) || 0, sexo: texto(jogador.sexo) || null, estrelas_ajustadas: null, jogo: 1 });
    lancados++;
  }
  return lancados;
}
