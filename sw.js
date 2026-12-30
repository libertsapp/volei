// Service Worker do Volei de Terça — existe SÓ pra deixar o site instalável
// como app (PWA). De propósito, ele NÃO guarda nada em cache: só repassa
// toda requisição direto pra rede, sempre. Isso é intencional — já tivemos
// um problema sério de dados desatualizados por causa de cache de requisição,
// e a ideia aqui é nunca mais correr esse risco.
//
// Onde colocar este arquivo: na MESMA pasta do volei-dashboard.html no seu
// host (ex: se o site é seusite.com/volei-dashboard.html, este arquivo
// precisa estar em seusite.com/sw.js).

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  // sempre busca da rede — nunca responde com algo guardado localmente.
  // cache:'no-store' é essencial aqui: sem isso, fetch() simples ainda respeita o
  // Cache-Control do host (GitHub Pages manda max-age=600), e um app instalado que
  // "acorda" do segundo plano (sem fazer uma navegação nova de verdade) podia ficar
  // preso numa versão antiga da página mesmo com o SW dizendo que não guarda nada.
  event.respondWith(fetch(event.request, { cache: 'no-store' }));
});

// notificações push (ajuste 11): mostra a notificação mesmo com o app fechado. Se o corpo não vier
// (ou não for um JSON válido), ainda mostra algo em vez de falhar em silêncio.
self.addEventListener('push', (event) => {
  let dados = {};
  try { dados = event.data ? event.data.json() : {}; } catch (e) { /* não era JSON — segue com o padrão */ }
  const titulo = dados.titulo || 'Vôlei de Terça';
  // "chat" (v29.2): mensagem do bate-papo. Guarda qual conversa abrir no toque e usa uma etiqueta própria, pra não
  // apagar da tela um aviso de jogo (check-in aberto, times sorteados) que ainda não foi visto.
  const chat = typeof dados.chat === 'string' ? dados.chat : '';
  event.waitUntil(self.registration.showNotification(titulo, { body: dados.corpo || '', tag: chat ? 'volei-terca-chat' : 'volei-terca', data: { chat } }));
});

// toque na notificação: foca uma aba já aberta DESTE app, ou abre uma nova. Se a notificação era do bate-papo, a aba
// aberta recebe um recado pra mostrar a conversa, e a aba nova já abre com "?chat=<conversa>" (v29.2).
// Só contam as abas deste app (mesmo "scope"): outros apps podem morar no mesmo site.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const chat = (event.notification.data && event.notification.data.chat) || '';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((lista) => {
      for (const c of lista) {
        if (!('focus' in c) || String(c.url).indexOf(self.registration.scope) !== 0) continue;
        if (chat) c.postMessage({ abrirChat: chat });
        return c.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(chat ? './?chat=' + encodeURIComponent(chat) : '.');
    })
  );
});
