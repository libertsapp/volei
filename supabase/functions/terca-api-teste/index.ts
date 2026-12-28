// Edge Function do backend do Terça (Deno). Casca fina: lê o ambiente, monta as peças e entrega ao adaptador (criarEdge).
// Os módulos de ./backend/ são gerados por "npm run preparar-edge" (cópia de backend/*.js); deploy: ver docs/superpowers/terca-supabase-deploy.md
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

const NOMES = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'GOOGLE_CLIENT_ID', 'ORIGENS_PERMITIDAS'];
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
    auth: { persistSession: false, autoRefreshToken: false } // função sem sessão: nada a guardar nem renovar
  });
  const registrar = (erro: unknown) => console.error('erro inesperado:', erro instanceof Error ? erro.message : 'desconhecido');
  const repo = criarRepoSupabase(cliente);
  // amistosos entre grupos: segundo cliente apontando pro schema compartilhado "liga". Se o SQL da liga ainda não rodou,
  // o GET devolve o bloco vazio e o resto do app segue normal (nunca derrubar o app por uma peça nova).
  const clienteLiga = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
    db: { schema: 'liga' }
  });
  // notificações push (ajuste 11): opcional de propósito — sem as chaves VAPID, a função sobe normal (GET, check-in,
  // financeiro, tudo funciona) e só "enviarNotificacao" devolve erro. Nunca travar o resto do app por causa disso
  // (lição do deploy de fin_pendencias antes do SQL rodar: nunca derrubar o app todo por uma peça opcional).
  const vapidPub = env('VAPID_PUBLIC_KEY'), vapidPriv = env('VAPID_PRIVATE_KEY');
  if (vapidPub && vapidPriv) webpush.setVapidDetails(env('ORIGENS_PERMITIDAS').split(',')[0], vapidPub, vapidPriv);
  const enviarPush = (vapidPub && vapidPriv)
    ? async (insc: { endpoint: string; p256dh: string; auth: string }, payload: string) =>
        webpush.sendNotification({ endpoint: insc.endpoint, keys: { p256dh: insc.p256dh, auth: insc.auth } }, payload)
    : undefined;
  const handler = criarHandler({
    repo,
    armazenamento: criarArmazenamentoSupabase({ cliente, urlBase: env('SUPABASE_URL') }),
    cofre: cofreComPrefixo(criarCofreSupabase({ cliente }), 'terca'), // 📎 comprovantes de mensalidade: bucket privado, pasta do Terça
    // sem chave mestra (v16.0): adminPassword vazio faz o porteiro e o bootstrapAdmin recusarem qualquer senha, mesmo que sobre um
    // ADMIN_PASSWORD esquecido nos segredos. Admin de emergência = SQL no painel do Supabase (ver CLAUDE.md).
    config: { adminPassword: '' },
    verificarToken: criarVerificadorGoogle({ clientId: env('GOOGLE_CLIENT_ID') }),
    limitador: criarLimitador({ repo }),
    enviarPush,
    liga: { repo: criarRepoLigaSupabase(clienteLiga), grupoId: 'terca' },
    avisar: (...a: unknown[]) => console.error(...a),
    ocultarErrosInternos: true, // cliente anônimo nunca vê texto de banco; a mensagem real vai só para o log
    registrar
  });
  Deno.serve(criarEdge({
    handler,
    origensPermitidas: env('ORIGENS_PERMITIDAS').split(','),
    registrar
  }));
}
