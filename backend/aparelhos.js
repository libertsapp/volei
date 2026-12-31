// 📱 Quem usa o app instalado e quem recebe notificações (v30.9): área na página Contas, só para organizador e admin.
// Notificações: já moram em push_inscricoes, ligadas à conta (v18.7); aqui só se conta. App instalado: o servidor não tem como
// adivinhar, então o próprio app avisa quando é aberto pelo ícone da tela inicial (nunca pelo navegador). Cada conta tem a
// PRÓPRIA chave na config (aparelho:<email>), e não um JSON só: quando o check-in abre, dezenas de pessoas entram no mesmo
// segundo e uma gravação apagaria a da outra. Nenhuma dessas chaves sai no GET público.
const PREFIXO = 'aparelho:';
const minusculo = (v) => String(v || '').trim().toLowerCase();

// informação de apoio: se falhar, o motivo vai para o log e o login segue normal (como o último acesso)
export async function registrarAparelho({ repo, relogio, avisar = () => {} }, email, aparelho) {
  if (!aparelho || aparelho.app !== true || !minusculo(email)) return;
  try {
    const valor = { app: relogio().toISOString(), ...(aparelho.bloqueado === true ? { bloqueado: true } : {}) };
    await repo.gravarConfig([{ chave: PREFIXO + minusculo(email), valor: JSON.stringify(valor) }]);
  } catch (e) {
    avisar('aparelho não registrado: ' + (e && e.message ? e.message : e));
  }
}

// a conta foi removida do app: o registro do aparelho dela não pode ficar para trás
export async function esquecerAparelho({ repo, avisar = () => {} }, email) {
  try { await repo.removerConfig(PREFIXO + minusculo(email)); } catch (e) { avisar('aparelho não apagado: ' + (e && e.message ? e.message : e)); }
}

// { porEmail: Map(email -> { app, avisos, bloqueado }), semConta } — "app": última vez que abriu pelo app instalado ('' = nunca visto);
// "avisos": quantos aparelhos da conta recebem notificação; "semConta": aparelhos inscritos que não dá para saber de quem são.
// null se não deu para ler (a lista de contas sai do mesmo jeito, sem esta parte)
export async function lerAparelhos({ repo, avisar = () => {} }, emails) {
  try {
    const [config, inscricoes] = await Promise.all([repo.lerConfig(), repo.lerPushInscricoes()]);
    const porEmail = new Map(emails.map((e) => [minusculo(e), { app: '', avisos: 0, bloqueado: false }]));
    for (const { chave, valor } of config) {
      if (!String(chave).startsWith(PREFIXO)) continue;
      const alvo = porEmail.get(String(chave).slice(PREFIXO.length));
      if (!alvo) continue;
      try {
        const v = JSON.parse(valor);
        alvo.app = Number.isFinite(Date.parse(v.app)) ? v.app : '';
        alvo.bloqueado = v.bloqueado === true;
      } catch { /* registro estragado: conta como nunca visto */ }
    }
    let semConta = 0;
    for (const i of inscricoes) {
      const alvo = porEmail.get(minusculo(i.email));
      if (alvo) alvo.avisos++; else semConta++;
    }
    return { porEmail, semConta };
  } catch (e) {
    avisar('aparelhos não lidos: ' + (e && e.message ? e.message : e));
    return null;
  }
}
