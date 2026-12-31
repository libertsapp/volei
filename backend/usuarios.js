// Regras de login, perfis e vínculos entre conta e jogador. Port de loginGoogle, bootstrapAdmin, listarUsuarios,
// salvarUsuario, removerUsuario, solicitarVinculo, aprovarVinculo, rejeitarVinculo e acharJogadorPorNome_ de
// apps-script-codigo.gs. As mensagens de erro são as mesmas do .gs (o app reconhece várias delas).
import { mapearJogadores, texto, porOrdem } from './mapeadores.js';
import { conferirChaveMestra, MSG_MUITAS_TENTATIVAS } from './limitador.js';
import { criarSessao, validarSessao, encerrarSessao, MSG_SESSAO_EXPIRADA } from './sessoes.js';
import { enviarParaOrganizadores } from './notificacoes.js';
import { registrarAparelho, esquecerAparelho, lerAparelhos } from './aparelhos.js';

const PERFIS = ['admin', 'organizador', 'jogador'];
export const normalizarEmail = (v) => texto(v).trim().toLowerCase();

// "yyyy-MM-dd" no fuso de São Paulo (o .gs mostra a data de criação assim); en-CA já vem nesse formato
const formatoData = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' });
function dataSaoPaulo(v) {
  if (!v) return '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? texto(v) : formatoData.format(d);
}

// usuários no formato do app (equivale a readUsuarios do .gs), na ordem da planilha
export async function lerUsuarios(repo) {
  const linhas = (await repo.lerUsuarios()).slice().sort(porOrdem);
  return linhas.filter((u) => u.email).map((u) => ({
    email: normalizarEmail(u.email),
    nome: texto(u.nome),
    perfil: (texto(u.perfil) || 'jogador').trim().toLowerCase(),
    jogadorId: texto(u.jogador_id),
    criadoEm: dataSaoPaulo(u.criado_em),
    jogadorIdPendente: texto(u.jogador_id_pendente),
    termosVersao: texto(u.termos_versao),
    ultimoAcesso: u.ultimo_acesso ? new Date(u.ultimo_acesso).toISOString() : '',
    // 🙋 pedido de entrada (v20.0): nome de quem ainda não tem cadastro e pediu pra jogar; só aparece quando existe
    ...(texto(u.pedido_entrada) ? { pedidoEntrada: texto(u.pedido_entrada) } : {})
  }));
}

// Último acesso (v18.4): login e minhaConta (abrir/voltar ao app) registram, no máximo uma gravação a cada 5 min por
// conta. Grava só a coluna ultimo_acesso (perfil, vínculo e termos ficam como estão). É informação de apoio: se falhar
// (banco piscou, coluna ainda não criada), o motivo vai para o log e o login segue normal.
const ACESSO_A_CADA_MS = 5 * 60 * 1000;
export async function registrarAcesso({ repo, relogio, avisar = () => {} }, email) {
  try {
    const alvo = normalizarEmail(email);
    const atual = (await repo.lerUsuarios()).find((x) => normalizarEmail(x.email) === alvo);
    if (!atual) return;
    const agora = relogio();
    if (atual.ultimo_acesso && agora.getTime() - new Date(atual.ultimo_acesso).getTime() < ACESSO_A_CADA_MS) return;
    await repo.gravarUsuario({ email: atual.email, ultimo_acesso: agora.toISOString() });
  } catch (e) {
    avisar('último acesso não registrado: ' + (e && e.message ? e.message : e));
  }
}

// Mesma regra do upsertUsuario_ do .gs: mexe só em nome, perfil e jogadorId (a data de criação nunca é
// reescrita); "jogadorIdPendente" só é sobrescrito se o chamador passar essa chave (mesmo vazia).
// ATENÇÃO (herdado do .gs): se o chamador não passar jogadorId, o vínculo aprovado é zerado.
async function gravar(repo, relogio, u) {
  const email = normalizarEmail(u.email);
  const perfil = (texto(u.perfil) || 'jogador').trim().toLowerCase();
  const brutos = await repo.lerUsuarios();
  const atual = brutos.find((x) => normalizarEmail(x.email) === email);
  const pendente = ('jogadorIdPendente' in u) ? texto(u.jogadorIdPendente) : (atual ? texto(atual.jogador_id_pendente) : '');
  const linha = { nome: texto(u.nome), perfil, jogador_id: texto(u.jogadorId) || null, jogador_id_pendente: pendente || null };
  if (atual && texto(atual.pedido_entrada) && texto(u.jogadorId)) linha.pedido_entrada = null; // virou jogador: pedido resolvido
  if (atual) {
    await repo.gravarUsuario({ ...linha, email: atual.email });
  } else {
    // a "ordem" da linha nova vem do banco (sequência); no repositório em memória é máximo + 1
    await repo.gravarUsuario({ ...linha, email, criado_em: relogio().toISOString() });
  }
}

// Compara nomes sem tropeçar em acento, maiúscula, ponto ou espaço duplo
function normalizarNome(s) {
  return texto(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}

// Palpite de qual jogador cadastrado é o dono da conta, pelo nome; no máximo UM, e na dúvida não palpita.
export function acharJogadorPorNome(players, nomeConta) {
  const alvo = normalizarNome(nomeConta);
  if (!alvo) return null;
  let achado = players.filter((p) => normalizarNome(p.nome) === alvo || (p.apelido && normalizarNome(p.apelido) === alvo))[0];
  if (achado) return { id: achado.id, nome: achado.nome, motivo: 'exato' };

  const partesAlvo = alvo.split(' ');
  if (partesAlvo.length >= 2) {
    const chaveAlvo = partesAlvo[0] + ' ' + partesAlvo[partesAlvo.length - 1];
    achado = players.filter((p) => {
      const partes = normalizarNome(p.nome).split(' ');
      return partes.length >= 2 && (partes[0] + ' ' + partes[partes.length - 1]) === chaveAlvo;
    })[0];
    if (achado) return { id: achado.id, nome: achado.nome, motivo: 'parecido' };
  }

  const comMesmoPrimeiro = players.filter((p) => normalizarNome(p.nome).split(' ')[0] === partesAlvo[0]);
  if (comMesmoPrimeiro.length === 1) return { id: comMesmoPrimeiro[0].id, nome: comMesmoPrimeiro[0].nome, motivo: 'parecido' };
  return null;
}

async function sugerirJogador(repo, nomeConta) {
  return acharJogadorPorNome(mapearJogadores(await repo.lerJogadores()), nomeConta);
}

// A sessão do app é um BÔNUS sobre o login: se ela não puder ser criada (tabela "sessoes" ainda não existe porque a
// função foi publicada antes do SQL, ou o banco piscou agora), o login segue sem sessão — o app continua no caminho
// antigo do token do Google — em vez de falhar inteiro. O motivo vai para o log (avisar) para dar para diagnosticar.
async function sessaoOuNada({ repo, relogio, avisar }, email) {
  try {
    return await criarSessao({ repo, relogio }, email);
  } catch (e) {
    avisar('sessão do app não criada no login: ' + (e && e.message ? e.message : e));
    return {};
  }
}

export async function loginGoogle({ repo, relogio, verificarToken, avisar = () => {} }, body) {
  const token = await verificarToken(body.idToken);
  if (!token.ok) return { error: token.erro };

  const usuarios = await lerUsuarios(repo);
  const existente = usuarios.find((u) => u.email === token.email);

  if (existente) {
    await registrarAcesso({ repo, relogio, avisar }, existente.email);
    await registrarAparelho({ repo, relogio, avisar }, existente.email, body.aparelho);
    // o nome da conta Google pode ter mudado: mantém a planilha atualizada, sem tocar no perfil
    if (existente.nome !== token.nome && token.nome) {
      await gravar(repo, relogio, { email: existente.email, nome: token.nome, perfil: existente.perfil, jogadorId: existente.jogadorId });
    }
    return {
      status: 'ok', email: existente.email, nome: token.nome || existente.nome,
      perfil: existente.perfil || 'jogador', jogadorId: existente.jogadorId, jogadorIdPendente: existente.jogadorIdPendente,
      ...(existente.pedidoEntrada ? { pedidoEntrada: existente.pedidoEntrada } : {}),
      // já vinculado OU já com pedido em análise: não repete a sugestão de vínculo
      sugestao: (existente.jogadorId || existente.jogadorIdPendente || existente.pedidoEntrada) ? null : await sugerirJogador(repo, token.nome),
      primeiroLogin: false, totalUsuarios: usuarios.length, termosVersao: existente.termosVersao,
      ...(await sessaoOuNada({ repo, relogio, avisar }, existente.email)) // o Google provou quem é: a partir daqui vale a sessão do app
    };
  }

  await gravar(repo, relogio, { email: token.email, nome: token.nome, perfil: 'jogador', jogadorId: '' });
  await registrarAcesso({ repo, relogio, avisar }, token.email);
  await registrarAparelho({ repo, relogio, avisar }, token.email, body.aparelho);
  return {
    status: 'ok', email: token.email, nome: token.nome, perfil: 'jogador', jogadorId: '', jogadorIdPendente: '',
    sugestao: await sugerirJogador(repo, token.nome), primeiroLogin: true, totalUsuarios: usuarios.length + 1, termosVersao: '',
    ...(await sessaoOuNada({ repo, relogio, avisar }, token.email))
  };
}

// Promove a admin quem está logado com Google E informou a chave mestra (idempotente; nunca perde o vínculo)
export async function bootstrapAdmin({ repo, relogio, config, verificarToken, limitador }, body, contexto = {}) {
  const conferencia = await conferirChaveMestra({ config, limitador }, contexto, body.senha);
  if (conferencia.bloqueado) return { error: MSG_MUITAS_TENTATIVAS };
  if (!conferencia.igual) return { error: 'Chave mestra incorreta.' };
  const token = await verificarToken(body.idToken);
  if (!token.ok) return { error: token.erro };
  const existente = (await lerUsuarios(repo)).find((u) => u.email === token.email);
  const jogadorId = existente ? existente.jogadorId : '';
  await gravar(repo, relogio, { email: token.email, nome: token.nome, perfil: 'admin', jogadorId });
  return { status: 'ok', email: token.email, nome: token.nome, perfil: 'admin', jogadorId };
}

// Organizador recebe a lista SEM o "perfil" de ninguém (defesa em profundidade: nunca sai do backend)
export async function listarUsuarios({ repo, avisar }, perfilDeQuemPediu) {
  // o aceite dos termos é assunto de cada conta: não vai na lista (nem para o admin)
  const contas = (await lerUsuarios(repo)).map(({ termosVersao, ...u }) => u);
  // 📱 v30.9: app instalado e notificações de cada conta (null = não deu para ler: a lista sai sem isso)
  const ap = await lerAparelhos({ repo, avisar }, contas.map((u) => u.email));
  const usuarios = ap ? contas.map((u) => ({ ...u, aparelho: ap.porEmail.get(u.email) })) : contas;
  const extra = ap ? { avisosSemConta: ap.semConta } : {};
  if (perfilDeQuemPediu === 'admin') return { usuarios, ...extra };
  return { ...extra, usuarios: usuarios.map((u) => ({ ...(u.aparelho ? { aparelho: u.aparelho } : {}), email: u.email, nome: u.nome, jogadorId: u.jogadorId, criadoEm: u.criadoEm, jogadorIdPendente: u.jogadorIdPendente, ultimoAcesso: u.ultimoAcesso, ...(u.pedidoEntrada ? { pedidoEntrada: u.pedidoEntrada } : {}) })) };
}

export async function salvarUsuario({ repo, relogio }, u) {
  if (!u || !u.email) return { error: 'E-mail do usuário é obrigatório.' };
  const perfil = texto(u.perfil || 'jogador').trim().toLowerCase();
  if (!PERFIS.includes(perfil)) return { error: 'Perfil inválido: ' + u.perfil };
  const email = normalizarEmail(u.email);
  const usuarios = await lerUsuarios(repo);
  const atual = usuarios.find((x) => x.email === email);

  // sem admin nenhum ninguém mais gerencia nada (só sobra a chave mestra): o último admin não pode se rebaixar
  if (atual && atual.perfil === 'admin' && perfil !== 'admin') {
    if (usuarios.filter((x) => x.perfil === 'admin').length <= 1) {
      return { error: 'Não é possível rebaixar o último administrador. Promova outro admin primeiro.' };
    }
  }

  const jogadorId = texto(u.jogadorId);
  if (jogadorId) {
    const jogadores = mapearJogadores(await repo.lerJogadores());
    if (!jogadores.some((p) => p.id === jogadorId)) return { error: 'O jogador escolhido não existe mais na aba Jogadores.' };
    const jaUsado = usuarios.find((x) => x.jogadorId === jogadorId && x.email !== email);
    if (jaUsado) return { error: 'Esse jogador já está vinculado ao e-mail ' + jaUsado.email + '.' };
  }

  // quem decide o jogadorId (aprovando um pedido ou editando à mão) resolve qualquer pedido pendente
  await gravar(repo, relogio, { email, nome: texto(u.nome || (atual && atual.nome)), perfil, jogadorId, jogadorIdPendente: '' });
  return { status: 'ok' };
}

export async function removerUsuario({ repo, avisar }, email) {
  const alvo = normalizarEmail(email);
  const usuarios = await lerUsuarios(repo);
  const atual = usuarios.find((x) => x.email === alvo);
  if (!atual) return { error: 'Usuário não encontrado (pode já ter sido removido).' };
  if (atual.perfil === 'admin' && usuarios.filter((x) => x.perfil === 'admin').length <= 1) {
    return { error: 'Não é possível remover o último administrador. Promova outro admin primeiro.' };
  }
  const bruto = (await repo.lerUsuarios()).find((x) => normalizarEmail(x.email) === alvo);
  if (!bruto) return { error: 'Usuário não encontrado (pode já ter sido removido).' };
  await repo.removerUsuario(bruto.email);
  await repo.apagarSessoesDe(alvo); // sem isso a pessoa removida seguiria usando o app até a sessão vencer
  await esquecerAparelho({ repo, avisar }, alvo);
  return { status: 'ok' };
}

// Pedido de vínculo entre a conta logada e um jogador: NÃO vincula na hora, fica pendente até alguém aprovar.
// Só mexe na linha do PRÓPRIO e-mail autenticado (por isso recebe o "auth" do porteiro, nunca um e-mail do cliente).
export async function solicitarVinculo(deps, auth, jogadorId) {
  const { repo, relogio } = deps;
  if (!auth.email) return { error: 'Essa ação precisa de login com conta Google (a chave mestra não identifica uma pessoa).' };
  const alvo = texto(jogadorId);

  if (!alvo) {
    await gravar(repo, relogio, { email: auth.email, nome: auth.nome, perfil: auth.perfil, jogadorIdPendente: '' });
    return { status: 'ok', jogadorIdPendente: '' };
  }

  const jogadores = mapearJogadores(await repo.lerJogadores());
  if (!jogadores.some((p) => p.id === alvo)) return { error: 'O jogador escolhido não existe mais na aba Jogadores.' };

  const usuarios = await lerUsuarios(repo);
  const jaAprovado = usuarios.find((x) => x.jogadorId === alvo && x.email !== auth.email);
  if (jaAprovado) return { error: 'Esse jogador já está vinculado ao e-mail ' + jaAprovado.email + '.' };
  const jaPendente = usuarios.find((x) => x.jogadorIdPendente === alvo && x.email !== auth.email);
  if (jaPendente) return { error: 'Já existe outro pedido de vínculo pendente pra esse jogador. Fale com o administrador.' };

  await gravar(repo, relogio, { email: auth.email, nome: auth.nome, perfil: auth.perfil, jogadorIdPendente: alvo });
  const pj = jogadores.find((p) => p.id === alvo);
  await avisarOrganizadores(deps, '🔗 Pedido de vínculo', (auth.nome || auth.email) + ' pediu pra ligar a conta a ' + (pj ? pj.nome : 'um jogador') + '. Aprove em Contas.');
  return { status: 'ok', jogadorIdPendente: alvo };
}

// bônus: o aviso nunca quebra o pedido
async function avisarOrganizadores(deps, titulo, corpo) {
  try { if (typeof deps.enviarPush === 'function') await enviarParaOrganizadores(deps, { titulo, corpo }); }
  catch (e) { try { if (typeof deps.avisar === 'function') deps.avisar('avisarOrganizadores: ' + (e && e.message ? e.message : e)); } catch { /* nada */ } }
}

// 🙋 "Quero jogar" (v20.0): quem entrou com Google e ainda NÃO tem cadastro de jogador pede pra entrar no grupo com o
// nome que quer usar. Fica na conta (coluna pedido_entrada) até um organizador aprovar (aprovarEntrada cria o jogador e
// já vincula) ou recusar (rejeitarVinculo). Nome vazio = desistir do pedido.
const NOME_ENTRADA = { min: 2, max: 60 };
export async function solicitarEntrada(deps, auth, nome) {
  const { repo } = deps;
  if (!auth.email) return { error: 'Essa ação precisa de login com conta Google.' };
  const n = texto(nome).replace(/\s+/g, ' ').trim();
  const atual = (await repo.lerUsuarios()).find((x) => normalizarEmail(x.email) === normalizarEmail(auth.email));
  if (!atual) return { error: 'Usuário não encontrado. Entre de novo com sua conta Google.' };
  if (texto(atual.jogador_id)) return { error: 'Sua conta já está ligada a um jogador.' };
  if (n && (n.length < NOME_ENTRADA.min || n.length > NOME_ENTRADA.max)) return { error: 'Escreva seu nome (de 2 a 60 letras).' };
  await repo.gravarUsuario({ email: atual.email, pedido_entrada: n || null });
  if (n) await avisarOrganizadores(deps, '🙋 Pedido pra jogar', n + ' quer entrar no grupo. Aprove em Contas.');
  return { status: 'ok', pedidoEntrada: n };
}

// organizador/admin aprova o pedido de entrada: cria o jogador com o nome pedido (dá pra corrigir) e já vincula a conta
export async function aprovarEntrada(deps, email, nomeCorrigido) {
  const { repo, relogio } = deps;
  const alvo = normalizarEmail(email);
  const atual = (await lerUsuarios(repo)).find((u) => u.email === alvo);
  if (!atual) return { error: 'Usuário não encontrado.' };
  if (!atual.pedidoEntrada) return { error: 'Essa conta não tem pedido de entrada.' };
  if (atual.jogadorId) return { error: 'Essa conta já está ligada a um jogador.' };
  const nome = texto(nomeCorrigido).replace(/\s+/g, ' ').trim() || atual.pedidoEntrada;
  const id = (deps.gerarId ? deps.gerarId() : Date.now().toString(36) + Math.random().toString(36).slice(2, 7));
  await repo.inserirJogador({ id, nome: nome.slice(0, 60), apelido: null, foto: null, estrelas: 0, sexo: null, porte: null });
  await gravar(repo, relogio, { email: atual.email, nome: atual.nome, perfil: atual.perfil, jogadorId: id, jogadorIdPendente: '' });
  return { status: 'ok', jogadorId: id };
}

// Admin ou organizador confirma um pedido pendente (pode corrigir para outro jogador). Nunca mexe no cargo.
export async function aprovarVinculo(deps, email, jogadorIdEscolhido) {
  const alvo = normalizarEmail(email);
  const atual = (await lerUsuarios(deps.repo)).find((u) => u.email === alvo);
  if (!atual) return { error: 'Usuário não encontrado.' };
  if (!atual.jogadorIdPendente) return { error: 'Esse usuário não tem nenhum pedido de vínculo pendente.' };
  const jogadorId = jogadorIdEscolhido ? texto(jogadorIdEscolhido) : atual.jogadorIdPendente;
  return salvarUsuario(deps, { email: atual.email, nome: atual.nome, perfil: atual.perfil, jogadorId });
}

// Recusa um pedido pendente: só apaga o pedido (mas veja o aviso em gravar: o vínculo aprovado também é zerado)
export async function rejeitarVinculo({ repo, relogio }, email) {
  const alvo = normalizarEmail(email);
  const atual = (await lerUsuarios(repo)).find((u) => u.email === alvo);
  if (!atual) return { error: 'Usuário não encontrado.' };
  await gravar(repo, relogio, { email: atual.email, nome: atual.nome, perfil: atual.perfil, jogadorIdPendente: '' });
  if (atual.pedidoEntrada) await repo.gravarUsuario({ email: atual.email, pedido_entrada: null }); // recusa o 🙋 também
  return { status: 'ok' };
}

// Termos de uso: grava QUAL versão a pessoa aceitou e QUANDO (registro do consentimento, LGPD), só na linha do
// PRÓPRIO e-mail autenticado. Grava só as colunas do termo — perfil, vínculo e nome ficam como estão; e como o gravar()
// acima nunca manda essas colunas, nenhum outro salvamento da conta apaga o aceite. A versão vem do app (o texto do
// termo mora lá); aqui só se confere o formato.
const VERSAO_TERMOS_VALIDA = /^[A-Za-z0-9._-]{1,20}$/;
export async function aceitarTermos({ repo, relogio }, auth, versao) {
  if (!auth.email) return { error: 'Essa ação precisa de login com conta Google (a chave mestra não identifica uma pessoa).' };
  const v = texto(versao).trim();
  if (!VERSAO_TERMOS_VALIDA.test(v)) return { error: 'Versão do termo inválida.' };
  const atual = (await repo.lerUsuarios()).find((x) => normalizarEmail(x.email) === normalizarEmail(auth.email));
  if (!atual) return { error: 'Usuário não encontrado. Entre de novo com sua conta Google.' };
  await repo.gravarUsuario({ email: atual.email, termos_versao: v, termos_aceitos_em: relogio().toISOString() });
  return { status: 'ok', termosVersao: v };
}

// Ações da própria conta (sessão do app obrigatória; a chave mestra não identifica uma pessoa).
export async function minhaConta({ repo, relogio, avisar }, body) {
  const s = await validarSessao({ repo, relogio }, body.sessao);
  if (!s.ok) return { error: s.erro };
  await registrarAcesso({ repo, relogio, avisar }, s.email);
  await registrarAparelho({ repo, relogio, avisar }, s.email, body.aparelho); // 📱 v30.9: só vem quando o app instalado foi aberto
  const u = (await lerUsuarios(repo)).find((x) => x.email === s.email);
  if (!u) return { error: MSG_SESSAO_EXPIRADA };
  return { status: 'ok', email: u.email, nome: u.nome, perfil: u.perfil || 'jogador', jogadorId: u.jogadorId, jogadorIdPendente: u.jogadorIdPendente, ...(u.pedidoEntrada ? { pedidoEntrada: u.pedidoEntrada } : {}), termosVersao: u.termosVersao, sessaoExpiraEm: s.expiraEm };
}
// sair nunca "falha" para quem chama: se a sessão já não existe, o objetivo (não estar logado) já foi atingido
export async function sair({ repo }, body) {
  await encerrarSessao({ repo }, body.sessao);
  return { status: 'ok' };
}
// derruba a sessão em todos os aparelhos daquela conta (celular perdido, computador emprestado)
export async function sairDeTodosOsAparelhos({ repo, relogio }, body) {
  const s = await validarSessao({ repo, relogio }, body.sessao);
  if (!s.ok) return { error: s.erro };
  await repo.apagarSessoesDe(s.email);
  return { status: 'ok' };
}
