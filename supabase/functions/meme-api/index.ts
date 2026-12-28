// Edge Function do backend do Vôlei Meme Brasil (Deno). Mesma casca da terca-api-teste, mas: schema "meme" do banco,
// bucket "fotos-meme" e segredos com prefixo MEME_ (os segredos das funções são do projeto inteiro, então não podem colidir com os do Terça).
// Os módulos de ./backend/ são gerados por "npm run preparar-edge -- meme-api" (cópia de backend/*.js).
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3';
import { criarHandler } from './backend/handler.js';
import { criarEdge } from './backend/edge.js';
import { criarRepoSupabase } from './backend/repo-supabase.js';
import { criarArmazenamentoSupabase } from './backend/armazenamento-supabase.js';
import { criarCofreSupabase, cofreComPrefixo } from './backend/cofre.js';
import { criarVerificadorGoogle } from './backend/auth.js';
import { criarLimitador } from './backend/limitador.js';
import { criarRepoLigaSupabase } from './backend/repo-liga-supabase.js';

const NOMES = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'GOOGLE_CLIENT_ID', 'MEME_ORIGENS_PERMITIDAS'];
const env = (nome: string): string => (Deno.env.get(nome) ?? '').trim();
const faltando = NOMES.filter((nome) => !env(nome));
if (faltando.length) console.error('Faltam variáveis de ambiente na função: ' + faltando.join(', '));

const recusar = (): Response => new Response(JSON.stringify({ error: 'Configuração incompleta no servidor.' }), {
  status: 500, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
});

if (faltando.length) {
  Deno.serve(recusar); // nunca sobe "meio configurada": toda requisição recebe 500
} else {
  const cliente = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false }, // função sem sessão: nada a guardar nem renovar
    db: { schema: 'meme' }
  });
  const registrar = (erro: unknown) => console.error('erro inesperado:', erro instanceof Error ? erro.message : 'desconhecido');
  const repo = criarRepoSupabase(cliente);
  // amistosos entre grupos: segundo cliente apontando pro schema COMPARTILHADO "liga" (o mesmo do Terça). Se o SQL da liga
  // ainda não rodou, o GET devolve o bloco vazio e o resto do app segue normal (nunca derrubar o app por uma peça nova).
  const clienteLiga = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
    db: { schema: 'liga' }
  });
  // notificações push (ajuste 11): chaves VAPID compartilhadas com o Terça (mesma ideia do GOOGLE_CLIENT_ID — só a
  // origem importa pro navegador, a chave em si não precisa ser por app). Opcional de propósito: sem configurar,
  // o resto da função continua funcionando normal, só "enviarNotificacao" fica indisponível.
  const vapidPub = env('VAPID_PUBLIC_KEY'), vapidPriv = env('VAPID_PRIVATE_KEY');
  if (vapidPub && vapidPriv) webpush.setVapidDetails(env('MEME_ORIGENS_PERMITIDAS').split(',')[0], vapidPub, vapidPriv);
  const enviarPush = (vapidPub && vapidPriv)
    ? async (insc: { endpoint: string; p256dh: string; auth: string }, payload: string) =>
        webpush.sendNotification({ endpoint: insc.endpoint, keys: { p256dh: insc.p256dh, auth: insc.auth } }, payload)
    : undefined;
  const handler = criarHandler({
    repo,
    armazenamento: criarArmazenamentoSupabase({ cliente, urlBase: env('SUPABASE_URL'), bucket: 'fotos-meme' }),
    cofre: cofreComPrefixo(criarCofreSupabase({ cliente }), 'meme'), // 📎 comprovantes de mensalidade: bucket privado, pasta do Meme
    // sem chave mestra (v16.0): adminPassword vazio faz o porteiro e o bootstrapAdmin recusarem qualquer senha, mesmo que sobre um
    // MEME_ADMIN_PASSWORD esquecido nos segredos. Admin de emergência = SQL no painel do Supabase (ver CLAUDE.md).
    config: { adminPassword: '' },
    verificarToken: criarVerificadorGoogle({ clientId: env('GOOGLE_CLIENT_ID') }),
    limitador: criarLimitador({ repo }),
    enviarPush,
    liga: { repo: criarRepoLigaSupabase(clienteLiga), grupoId: 'meme' },
    avisar: (...a: unknown[]) => console.error(...a),
    ocultarErrosInternos: true, // cliente anônimo nunca vê texto de banco; a mensagem real vai só para o log
    registrar
  });
  Deno.serve(criarEdge({
    handler,
    origensPermitidas: env('MEME_ORIGENS_PERMITIDAS').split(','),
    registrar
  }));
}
