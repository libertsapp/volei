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

// Imagens da notificação (v30.9.2): sem elas o Android mostrava só a inicial do site ("M") e um sino. Vão embutidas
// aqui pra valerem em qualquer endereço (Terça, Vercel e grupos) sem depender de arquivo ao lado.
// ICONE_AVISO = a bola do app, à direita do aviso; SELO_AVISO = bola branca de uma cor só, na barra do celular.
const ICONE_AVISO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMAAAADACAYAAABS3GwHAAAFkklEQVR42u3dQW4TWRSF4aqn7AExzg4YMUEMWIUltpFVsI1IXgUDxIQRO8g4YhUwISKA4yq7yq733vn+WdNSOlTOf8+9jq0eh8p4dfv+54Bu+fHwZazp+xmFHclSjEKPZBlGwUeyCKPgI1mEUfCRLMIo+EgWoQg/WmLtjI2Cj+Q2KMKP5DYowo9kCYrwI1mCIvxIlqAIP5IlKMKPZAmK8CNZgiL8SJagCD+SJSgeE5Ippj+SW6AIP5IlsALBCmT6I7UFNAA0gOmP1BbQAIhmNP0vy8P3/eKvcftm50GuyPNPkt14HPUE/dSvTYwVG8D0ryfwmuJ6LaABGg/9S98fGeZBgEuH/tvHo/969/Xz5JfY3z2S4ZIrkPVnhdBPBH2JAGuKQYa/1yANcG7wzwz8muw+vT5ZiKe/IxGsQKcHv4LQzxViSgYiEGBe8CsP/VIZ0kW4Efy+gn9MBiIcOILTDuDJ8F85+EuO4Esdz0kSxAhQW/C3FIAIYQIcDf/Gq86WAswRoXcJuhag5uDXJECyCN0K8GL4KztuaxJgSoQeJSjCj/+k/OcXbLPvKA1g5emhAZJWom4EaHXq1yxAwkpUhB/JK1ERfiRL0PQKdPDhNxb8FlagOStRq+tQEX6s0QatNkERfiRLUIQfyRIU4UeyBEX4kSxBuy+DCn/1EhDgktMffm4JAlh9rEKxAgg/CaxAwu8eSBTA3u8eiBXA6mMVsgIJv1UoUYD/poTwdyVBbS1Qqg4/3APRK5DpbxVKEcD01wIawPTXAokCmP5aQAOY/logUQDTXwtoANNfCyQKYPpj6xzU1QCmvxZwBAMBAnjPjxaoYQ3SANAAAAGsPwhcgzQANABAAOsPAtcgDQANABAAIID9H1l3gAaABgAIABAAIABAgLXxChCOsdUrQRoAGgAgAEAAgAAAAQACAAQA+uVmq//w7utnT/83+3cfPIRhGIbhXgMABAAIABAAIABAAIAAQKMC3L7Z/fXP+7tHTx9/eHt/NC8aACAAQACAAAABgJYE8EoQDrLRK0AaABrAIwABAAK4A5C1/2sAaACPAASwBiFw/dEA0AAeAQhgDULg+qMBoAFq+ma0QOb0jxVgq9pDXWyZg+pWIC1g+kcJoAVMfzeAFjD9kwXQAqa/BtACpn+yAFrA9NcAWsD0TxZAC5j+8Q3gPUJ9T//ahlwT7wUigdUnSoBDU4IE7Ye/xhW32gZwD9j7rUBawOqTLIBVyOoT3wAkEP74Fcg9YO93A2gBe3+yAFYhq098A5BA+ONXIBIIf/wNQALhjz+CSSD8azC+un3/s+WfxcP3/cE/33163czfYf/uQ7PBbzn8TTfA1MPXBsIfIQAJhD96BZqzDtW+ElW7Ah355VYvv53vSoBW74IqBeh46ne3AlmJhF8DNLwSVdMAAStPlACtiLC5AIHBjxJgSoKtRdhMgIl3cCa8DX0chmFIkaBWEa4ugOAPwzAMPx6+jHH/i6SpH+7+7rHfY/ntvfD/w80QyNMP+VgbPEnQ0lsqzp34icGPFuAcEZqTYeYntNI/bhotwCkiNCHDCR9L9DnrZ0dw2iG89FBe+3g++wg+43O4gv/nANYAM0IyV4aXDudVmmLhB86FXgNs1gw1SIyXG2B8/ockaFsGoT8t/FagFcO2hRACv+IKpAXqbQpBv8z01wCmdDxlyhCg1+l/UAAgugG0AFKmvwaABjjVGKCX6T/ZACRAz+G3AsEKtNQgoNXpP7sBSIAew3/SCkQC9Bb+k28AEqCn8J91BJMAvYT/LAFIgF7Cf7YAJEAP4V8kAAnQevgXC0ACtBz+YTjwibAl+DQZWgn+ag2gDdBq+FdvAG2AVoJ/cQGIgBa2iqutLERAjev01Xd2IqCmO3LTo5UM2CL01QhACmHfml+yjt42mFGoLgAAAABJRU5ErkJggg==';
const SELO_AVISO = 'data:image/png;base64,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';

// notificações push (ajuste 11): mostra a notificação mesmo com o app fechado. Se o corpo não vier
// (ou não for um JSON válido), ainda mostra algo em vez de falhar em silêncio.
self.addEventListener('push', (event) => {
  let dados = {};
  try { dados = event.data ? event.data.json() : {}; } catch (e) { /* não era JSON — segue com o padrão */ }
  const titulo = dados.titulo || 'Vôlei de Terça';
  // "chat" (v29.2): mensagem do bate-papo. Guarda qual conversa abrir no toque e usa uma etiqueta própria, pra não
  // apagar da tela um aviso de jogo (check-in aberto, times sorteados) que ainda não foi visto.
  const chat = typeof dados.chat === 'string' ? dados.chat : '';
  event.waitUntil(self.registration.showNotification(titulo, { body: dados.corpo || '', icon: ICONE_AVISO, badge: SELO_AVISO, tag: chat ? 'volei-terca-chat' : 'volei-terca', data: { chat } }));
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
