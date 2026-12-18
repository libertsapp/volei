// 🏆 Campeões do ano (v22.1): o organizador/admin posta a foto do CAMPEÃO e a do VICE da temporada, e o Início mostra
// as duas em destaque pra todo mundo. Mesmo molde do logo (backend/logo.js): a imagem vai pro armazenamento das fotos
// com nome "destaque-<carimbo>-<aleatório>.jpg" e o endereço fica nas configurações (tabela chave/valor, sem SQL novo):
//   destaqueAno            o ano que aparece no título ("Campeões 2026")
//   destaqueCampeaoUrl     o que o app mostra              destaqueViceUrl
//   destaqueCampeaoArquivo o caminho, pra apagar o antigo  destaqueViceArquivo
//   destaqueCampeaoNome    legenda livre (pessoa ou time)  destaqueViceNome
// O destaque fica no ar até alguém tirar ("apagarTudo"): é o pódio do recesso, não tem prazo automático.
import { texto, mapearConfig } from './mapeadores.js';
import { LIMITE_BYTES, CAMINHO_VALIDO, ehJpeg, decodificar, novoCaminho } from './fotos.js';

export const POSICOES = { campeao: 'Campeao', vice: 'Vice' };
const LIMITE_NOME = 60;
const ANO_VALIDO = /^\d{4}$/;

// legenda: uma linha só, sem caractere de controle (vai pra tela, que escapa o HTML)
const limparNome = (v) => texto(v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, LIMITE_NOME);

async function apagarArquivo(deps, caminho) {
  try {
    // só apaga nome que NÓS geramos (o valor vem do banco, mas não custa desconfiar)
    if (CAMINHO_VALIDO.test(caminho) && caminho.startsWith('destaque-')) await deps.armazenamento.apagar(caminho);
  } catch { /* limpeza nunca derruba a troca da foto */ }
}

export async function salvarDestaqueAno(deps, body) {
  const b = body || {};
  const atuais = await deps.repo.lerConfig();
  const valor = (k) => texto((atuais.find((c) => c.chave === k) || {}).valor);

  if (b.apagarTudo) {
    const linhas = ['Ano', 'CampeaoUrl', 'CampeaoArquivo', 'CampeaoNome', 'ViceUrl', 'ViceArquivo', 'ViceNome']
      .map((k) => ({ chave: 'destaque' + k, valor: '' }));
    await deps.repo.gravarConfig(linhas);
    await apagarArquivo(deps, valor('destaqueCampeaoArquivo'));
    await apagarArquivo(deps, valor('destaqueViceArquivo'));
    return { status: 'ok', destaqueAno: null };
  }

  const linhas = [];
  const apagarDepois = [];
  if ('ano' in b) {
    const ano = texto(b.ano).trim();
    if (ano && !ANO_VALIDO.test(ano)) return { error: 'Ano inválido (use 4 dígitos, tipo 2026).' };
    linhas.push({ chave: 'destaqueAno', valor: ano });
  }
  if ('campeaoNome' in b) linhas.push({ chave: 'destaqueCampeaoNome', valor: limparNome(b.campeaoNome) });
  if ('viceNome' in b) linhas.push({ chave: 'destaqueViceNome', valor: limparNome(b.viceNome) });

  if (b.posicao !== undefined) {
    const sufixo = POSICOES[b.posicao];
    if (!sufixo) return { error: 'Posição inválida (campeão ou vice).' };
    const antigo = valor('destaque' + sufixo + 'Arquivo');
    if (b.removerFoto) {
      linhas.push({ chave: 'destaque' + sufixo + 'Url', valor: '' }, { chave: 'destaque' + sufixo + 'Arquivo', valor: '' });
      apagarDepois.push(antigo);
    } else {
      if (!deps.armazenamento) return { error: 'Envio de imagens não configurado neste servidor.' };
      const bytes = decodificar(b.base64);
      if (bytes === 'grande') return { error: 'Imagem grande demais (máximo 300 KB).' };
      if (!bytes) return { error: 'Imagem inválida: o conteúdo não está em base64.' };
      if (bytes.length === 0) return { error: 'Imagem vazia.' };
      if (bytes.length > LIMITE_BYTES) return { error: 'Imagem grande demais (máximo 300 KB).' };
      if (!ehJpeg(bytes)) return { error: 'A foto precisa ser uma imagem JPEG.' };
      const caminho = 'destaque-' + novoCaminho(deps.relogio());
      const url = await deps.armazenamento.enviar(caminho, bytes, 'image/jpeg');
      linhas.push({ chave: 'destaque' + sufixo + 'Url', valor: url }, { chave: 'destaque' + sufixo + 'Arquivo', valor: caminho });
      if (antigo !== caminho) apagarDepois.push(antigo);
    }
  }

  if (!linhas.length) return { error: 'Nada para salvar.' };
  await deps.repo.gravarConfig(linhas);
  for (const c of apagarDepois) await apagarArquivo(deps, c);
  return { status: 'ok', destaqueAno: mapearConfig(await deps.repo.lerConfig()).destaqueAno || null };
}
