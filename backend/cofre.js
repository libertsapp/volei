// 🔒 Cofre de arquivos PRIVADOS (v27.0): comprovantes de pagamento. Diferente das fotos (bucket público), aqui nada tem
// endereço aberto: o arquivo só sai por um link temporário, que o servidor dá a quem pode ver (a própria pessoa e o admin).
// Módulo puro (sem node:*), pra rodar igual no Node e na Edge Function. Interface: { enviar, link, apagar }.

// Supabase Storage, bucket privado. O bucket é criado sozinho no primeiro envio (privado, só JPEG e PDF, 1 MB por arquivo):
// assim publicar a função já basta, sem passo manual no painel. `cliente` precisa ser o da service_role.
export function criarCofreSupabase({ cliente, bucket = 'comprovantes' }) {
  const erro = (e) => new Error('Cofre (bucket ' + bucket + '): ' + ((e && e.message) || 'falha'));
  async function criarBucket() {
    const { error } = await cliente.storage.createBucket(bucket, { public: false, fileSizeLimit: 1048576, allowedMimeTypes: ['image/jpeg', 'application/pdf'] });
    if (error && !/exist/i.test(error.message || '')) throw erro(error);
  }
  const subir = (caminho, bytes, contentType) => cliente.storage.from(bucket).upload(caminho, bytes, { contentType, upsert: false });
  return {
    async enviar(caminho, bytes, contentType) {
      let { error } = await subir(caminho, bytes, contentType);
      if (error && /not found/i.test(error.message || '')) { await criarBucket(); ({ error } = await subir(caminho, bytes, contentType)); }
      if (error) throw erro(error);
    },
    // endereço que vale por poucos segundos; null se o arquivo não existe mais
    async link(caminho, segundos = 120) {
      const { data, error } = await cliente.storage.from(bucket).createSignedUrl(caminho, segundos);
      if (error || !data || !data.signedUrl) return null;
      return data.signedUrl;
    },
    async apagar(caminho) {
      const { error } = await cliente.storage.from(bucket).remove([caminho]);
      if (error) throw erro(error);
    }
  };
}

// Um bucket só para todos os grupos: cada um enxerga apenas a própria pasta. O caminho que o grupo conhece nunca tem
// "..", nem começa com barra — então um grupo não alcança o arquivo de outro.
export function cofreComPrefixo(base, prefixo) {
  if (!prefixo || !/^[0-9a-z-]+$/.test(prefixo)) throw new Error('cofreComPrefixo: prefixo inválido');
  const dentro = (caminho) => {
    const c = String(caminho || '');
    if (!CAMINHO_DO_COFRE.test(c) || c.includes('..')) throw new Error('cofre: caminho inválido');
    return prefixo + '/' + c;
  };
  return {
    // async de propósito: caminho inválido vira promessa rejeitada (quem chama usa await/try como em qualquer falha do cofre)
    enviar: async (caminho, bytes, tipo) => base.enviar(dentro(caminho), bytes, tipo),
    link: async (caminho, segundos) => base.link(dentro(caminho), segundos),
    apagar: async (caminho) => base.apagar(dentro(caminho))
  };
}
// só nomes que NÓS geramos: "aaaa-mm/<jogador>-<carimbo>-<aleatório>.jpg|pdf"
export const CAMINHO_DO_COFRE = /^\d{4}-\d{2}\/[0-9A-Za-z_-]+\.(jpg|pdf)$/;

// em memória, para os testes e o servidor local: o "link" é o próprio arquivo em data:
export function criarCofreMemoria() {
  const arquivos = new Map(); // caminho -> { bytes, contentType }
  const chamadas = { enviar: [], link: [], apagar: [] };
  return {
    arquivos, chamadas,
    async enviar(caminho, bytes, contentType) { chamadas.enviar.push(caminho); arquivos.set(caminho, { bytes, contentType }); },
    async link(caminho) {
      chamadas.link.push(caminho);
      const a = arquivos.get(caminho);
      if (!a) return null;
      let bin = ''; for (const b of a.bytes) bin += String.fromCharCode(b);
      return 'data:' + a.contentType + ';base64,' + btoa(bin);
    },
    async apagar(caminho) { chamadas.apagar.push(caminho); arquivos.delete(caminho); }
  };
}
