// 📸 Foto oficial dos campeões (v30.0): organizador/admin posta UMA foto por rodada lançada; o app mostra no post dos
// campeões, num círculo dos stories e numa galeria por ano e mês. Sem tabela nova: a lista fica num JSON só, na chave
// "fotosCampeoes" das configurações (regravado inteiro, sempre sob a trava):
//   { fotos: [{ roundId, data, fotoUrl, fotoArquivo, por, em }] }
// A imagem vai pro armazenamento das fotos (JPEG até 300 KB), com nome "campeoes-<carimbo>-<aleatório>.jpg".
// Postar de novo pra mesma rodada TROCA a foto (a antiga é apagada do armazenamento).
import { texto } from './mapeadores.js';
import { enviarNotificacao } from './notificacoes.js';
import { decodificar, ehJpeg, novoCaminho, LIMITE_BYTES, CAMINHO_VALIDO } from './fotos.js';

export const CHAVE_FOTOS_CAMPEOES = 'fotosCampeoes';
export const MAX_FOTOS_CAMPEOES = 400; // passou disso, a mais antiga sai (com o arquivo)

const agoraDe = (deps) => (deps.relogio ? deps.relogio() : new Date());

export function lerFotosCampeoes(config) {
  const linha = (config || []).find((l) => l.chave === CHAVE_FOTOS_CAMPEOES);
  let f = null;
  try { f = linha ? JSON.parse(linha.valor) : null; } catch { f = null; } // chave estragada: começa de novo
  return (f && Array.isArray(f.fotos)) ? f.fotos.filter((x) => x && texto(x.roundId) && texto(x.fotoUrl)) : [];
}
async function gravar(deps, fotos) { await deps.repo.gravarConfig([{ chave: CHAVE_FOTOS_CAMPEOES, valor: JSON.stringify({ fotos }) }]); }

// o que vai pro app (da mais nova pra mais antiga). null = nunca postaram (GET idêntico ao de antes).
// O caminho do arquivo e quem postou nunca saem daqui.
export function blocoFotosCampeoes(t) {
  const fotos = lerFotosCampeoes(t.config);
  if (!fotos.length) return null;
  return fotos.map((f) => ({ roundId: texto(f.roundId), data: texto(f.data), fotoUrl: texto(f.fotoUrl) }))
    .sort((x, y) => y.data.localeCompare(x.data) || y.roundId.localeCompare(x.roundId));
}
async function ok(deps, extra) { return { status: 'ok', ...(extra || {}), fotosCampeoes: blocoFotosCampeoes(await deps.repo.lerTudo()) || [] }; }

async function apagarArquivo(deps, foto) {
  try {
    const caminho = texto(foto && foto.fotoArquivo);
    if (deps.armazenamento && CAMINHO_VALIDO.test(caminho) && caminho.startsWith('campeoes-')) await deps.armazenamento.apagar(caminho);
  } catch { /* a limpeza do arquivo nunca derruba a ação */ }
}

// b: { roundId, base64 (JPEG até 300 KB), avisar (true = manda no celular de todos) }
export async function postarFotoCampeoes(deps, b, auth) {
  if (!deps.armazenamento) return { error: 'Envio de fotos não configurado neste servidor.' };
  const roundId = texto(b.roundId);
  const rodada = ((await deps.repo.lerTudo()).rodadas || []).find((r) => texto(r.round_id) === roundId);
  if (!rodada) return { error: 'Essa rodada não existe mais.' };
  if (rodada.rascunho === true) return { error: 'Lance o placar da rodada antes de postar a foto dos campeões.' };
  const bytes = decodificar(b.base64);
  if (bytes === 'grande' || (bytes && bytes.length > LIMITE_BYTES)) return { error: 'Foto grande demais (máximo 300 KB).' };
  if (!bytes || bytes.length === 0) return { error: 'Escolha a foto.' };
  if (!ehJpeg(bytes)) return { error: 'A foto precisa ser uma imagem JPEG.' };
  const agora = agoraDe(deps);
  const fotoArquivo = 'campeoes-' + novoCaminho(agora);
  const fotoUrl = await deps.armazenamento.enviar(fotoArquivo, bytes, 'image/jpeg');
  let fotos = lerFotosCampeoes(await deps.repo.lerConfig());
  const antiga = fotos.find((f) => texto(f.roundId) === roundId);
  fotos = fotos.filter((f) => f !== antiga);
  fotos.push({ roundId, data: texto(rodada.data).slice(0, 10), fotoUrl, fotoArquivo, por: texto(auth && auth.email), em: agora.toISOString() });
  fotos.sort((x, y) => texto(x.data).localeCompare(texto(y.data)));
  const sobra = fotos.length > MAX_FOTOS_CAMPEOES ? fotos.splice(0, fotos.length - MAX_FOTOS_CAMPEOES) : [];
  await gravar(deps, fotos);
  if (antiga) await apagarArquivo(deps, antiga);
  for (const f of sobra) await apagarArquivo(deps, f);
  let push = null;
  if (b.avisar === true) {
    const [, mes, dia] = texto(rodada.data).slice(0, 10).split('-');
    try { push = await enviarNotificacao(deps, { titulo: '📸 Foto oficial dos campeões', corpo: 'Saiu a foto dos campeões de ' + dia + '/' + mes + '. Abra o app pra ver!' }, auth); } catch { /* o aviso no celular é bônus */ }
  }
  return ok(deps, { trocou: !!antiga, ...(push && push.status === 'ok' ? { enviados: push.enviados || 0 } : {}) });
}

// b: { roundId }
export async function removerFotoCampeoes(deps, b) {
  const roundId = texto(b.roundId);
  const fotos = lerFotosCampeoes(await deps.repo.lerConfig());
  const foto = fotos.find((f) => texto(f.roundId) === roundId);
  if (!foto) return { error: 'Essa foto não existe mais.' };
  await gravar(deps, fotos.filter((f) => f !== foto));
  await apagarArquivo(deps, foto);
  return ok(deps);
}
