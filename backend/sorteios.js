// 🎲 Últimos sorteios (v23.4). Todo sorteio de times feito por organizador/admin fica guardado no servidor (os 3 mais
// recentes), pra quem sorteou e saiu da tela sem salvar a rodada — ou pra outro organizador abrir no aparelho dele.
// Fica nas configurações, numa chave só ("ultimosSorteios", JSON). NÃO entra na leitura pública do app: o convidado
// guardado aqui leva a nota dele, que o público pode não ver — só organizador e admin leem (ação listarSorteios).
import { texto } from './mapeadores.js';

export const LIMITE_SORTEIOS = 3;
const LIMITE_TIMES = 12;
const LIMITE_POR_TIME = 30;
const CHAVE = 'ultimosSorteios';
const limparId = (v) => texto(v).replace(/[^A-Za-z0-9._:#@ -]/g, '').slice(0, 80);

// jogador do grupo: só o id. Convidado (não existe no cadastro): id + nome, sexo e nota, pra dar pra remontar o time.
function limparJogador(j) {
  if (!j || typeof j !== 'object') return null;
  const id = limparId(j.id);
  if (!id) return null;
  if (!j.convidado) return { id };
  const estrelas = Number(j.estrelas);
  return {
    id, convidado: true, nome: texto(j.nome).replace(/\s+/g, ' ').trim().slice(0, 60) || 'Convidado',
    sexo: j.sexo === 'F' || j.sexo === 'M' ? j.sexo : '', estrelas: Number.isFinite(estrelas) ? Math.max(0, Math.min(5, estrelas)) : 0
  };
}

function limparSorteio(s) {
  if (!s || typeof s !== 'object' || !Array.isArray(s.times)) return null;
  const id = texto(s.id).replace(/[^A-Za-z0-9._-]/g, '').slice(0, 40);
  if (!id) return null;
  const times = s.times.slice(0, LIMITE_TIMES)
    .map((t) => (Array.isArray(t) ? t : []).slice(0, LIMITE_POR_TIME).map(limparJogador).filter(Boolean));
  if (times.length < 2 || !times.some((t) => t.length)) return null;
  const em = Number.isNaN(Date.parse(texto(s.em))) ? '' : new Date(texto(s.em)).toISOString();
  return { id, em, por: texto(s.por).replace(/\s+/g, ' ').trim().slice(0, 60), times };
}

// o JSON vem do banco: qualquer coisa fora do formato é descartada (nunca derruba a leitura)
export function lerSorteios(json) {
  let bruto;
  try { bruto = JSON.parse(json || '[]'); } catch { return []; }
  if (!Array.isArray(bruto)) return [];
  return bruto.map(limparSorteio).filter(Boolean).slice(0, LIMITE_SORTEIOS);
}

async function guardados(deps) {
  const linha = (await deps.repo.lerConfig()).find((c) => c.chave === CHAVE);
  return lerSorteios(texto(linha && linha.valor));
}

export async function listarSorteios(deps) {
  return { status: 'ok', sorteios: await guardados(deps) };
}

// guarda um sorteio no topo da lista. Mesmo id = o mesmo sorteio ajustado (arrastaram um jogador): troca, não duplica.
// A hora e o nome de quem sorteou são os do servidor, não os que o app mandou.
export async function salvarSorteio(deps, body, auth) {
  const agora = deps.relogio ? deps.relogio() : new Date();
  const novo = limparSorteio({ ...((body && body.sorteio) || {}), em: agora.toISOString(), por: (auth && auth.nome) || '' });
  if (!novo) return { error: 'Sorteio inválido.' };
  const lista = [novo, ...(await guardados(deps)).filter((s) => s.id !== novo.id)].slice(0, LIMITE_SORTEIOS);
  await deps.repo.gravarConfig([{ chave: CHAVE, valor: JSON.stringify(lista) }]);
  return { status: 'ok', sorteios: lista };
}
