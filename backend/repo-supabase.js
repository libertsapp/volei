import { TABELAS } from './repo-memoria.js';

const PAGINA = 1000; // limite de linhas por consulta do Supabase; as tabelas de hoje têm menos que isso (a maior, time_jogadores, ~540)

// colunas-chave de cada tabela, usadas no ORDER BY da paginação
const CHAVES = {
  jogadores: ['id'], rodadas: ['round_id'], times_rodada: ['id'], time_jogadores: ['time_rodada_id', 'jogador_id'],
  checkins: ['id'], config: ['chave'], usuarios: ['email'], fin_dias: ['data'], fin_pagamentos: ['id'],
  fin_creditos: ['id'], fin_lancamentos: ['id'], fin_pendencias: ['id'], fin_jogos: ['data', 'jogo'], ao_vivo: ['id'], ao_vivo_log: ['id']
};

const DICA_AJUSTE_6 = ' (rode sql/schema-terca-supabase-ajuste-6.sql no SQL Editor do Supabase)';

// LEITURAS tentam de novo: o GET lê 13 tabelas em paralelo e, sem isso, UMA falha passageira (conexão que cai,
// função "acordando") derrubava a tela inteira com "Erro interno no servidor" (visto em produção, 2026-09-30).
// Só leitura: repetir uma gravação poderia gravar duas vezes. esperar é injetável (os testes não dormem).
const TENTATIVAS_LEITURA = 3;
const esperarDeVerdade = (ms) => new Promise((r) => setTimeout(r, ms));
async function comNovasTentativas(fn, esperar) {
  for (let tentativa = 1; ; tentativa++) {
    try {
      return await fn();
    } catch (erro) {
      if (tentativa >= TENTATIVAS_LEITURA) throw erro;
      await esperar(200 * tentativa); // 200 ms, depois 400 ms
    }
  }
}

async function lerTabela(cliente, tabela, esperar = esperarDeVerdade) {
  let saida = [];
  for (let de = 0; ; de += PAGINA) {
    const data = await comNovasTentativas(async () => {
      // sem ORDER BY estável, páginas seguidas podem repetir ou pular linhas
      let consulta = cliente.from(tabela).select('*');
      for (const coluna of CHAVES[tabela] || []) consulta = consulta.order(coluna);
      const r = await consulta.range(de, de + PAGINA - 1);
      if (r.error) throw new Error(tabela + ': ' + r.error.message);
      return r.data;
    }, esperar);
    saida = saida.concat(data);
    if (data.length < PAGINA) break;
  }
  return saida;
}

// Repositório de verdade: lê todas as tabelas (em paralelo). O cliente recebido deve usar a
// service_role, porque o RLS está ligado sem políticas (o navegador nunca acessa o banco direto).
export function criarRepoSupabase(cliente, { esperar = esperarDeVerdade } = {}) {
  return {
    async lerTudo() {
      const pares = await Promise.all(TABELAS.map(async (tabela) => {
        if (tabela === 'fin_log') {
          // o app só usa os 100 mais recentes
          return [tabela, await comNovasTentativas(async () => {
            const { data, error } = await cliente.from(tabela).select('*').order('id', { ascending: false }).limit(100);
            if (error) throw new Error(tabela + ': ' + error.message);
            return data;
          }, esperar)];
        }
        return [tabela, await lerTabela(cliente, tabela, esperar)];
      }));
      return Object.fromEntries(pares);
    },
    async lerUsuarios() { return lerTabela(cliente, 'usuarios', esperar); },
    async lerJogadores() { return lerTabela(cliente, 'jogadores', esperar); },
    // upsert pela chave email (a linha já vem completa do domínio: com criado_em/ordem quando é novo)
    async gravarUsuario(linha) {
      const { error } = await cliente.from('usuarios').upsert(linha);
      if (error) throw new Error('usuarios: ' + error.message);
    },
    async removerUsuario(email) {
      const { error } = await cliente.from('usuarios').delete().eq('email', email);
      if (error) throw new Error('usuarios: ' + error.message);
    },
    // sessões do app (ajuste 8). lerSessao é leitura: tenta de novo numa falha passageira (sem isso, uma queda de um
    // instante viraria "não consegui conferir sua sessão" em qualquer clique). Gravações não repetem.
    async lerSessao(tokenHash) {
      return comNovasTentativas(async () => {
        const { data, error } = await cliente.from('sessoes').select('*').eq('token_hash', tokenHash).maybeSingle();
        if (error) throw new Error('sessoes: ' + error.message);
        return data || null;
      }, esperar);
    },
    async inserirSessao(linha) {
      const { error } = await cliente.from('sessoes').insert(linha);
      if (error) throw new Error('sessoes: ' + error.message);
    },
    async renovarSessao(tokenHash, campos) {
      const { error } = await cliente.from('sessoes').update(campos).eq('token_hash', tokenHash);
      if (error) throw new Error('sessoes: ' + error.message);
    },
    async apagarSessao(tokenHash) {
      const { error } = await cliente.from('sessoes').delete().eq('token_hash', tokenHash);
      if (error) throw new Error('sessoes: ' + error.message);
    },
    async apagarSessoesDe(email) {
      const { error } = await cliente.from('sessoes').delete().eq('email', email);
      if (error) throw new Error('sessoes: ' + error.message);
    },
    async apagarSessoesVencidas(email, agoraIso) {
      const { error } = await cliente.from('sessoes').delete().eq('email', email).lte('expira_em', agoraIso);
      if (error) throw new Error('sessoes: ' + error.message);
    },
    // notificações push (ajuste 11): upsert por endpoint, fora de TABELAS (mesma razão das sessões)
    async lerPushInscricoes() {
      return comNovasTentativas(async () => {
        const { data, error } = await cliente.from('push_inscricoes').select('*');
        if (error) throw new Error('push_inscricoes: ' + error.message);
        return data;
      }, esperar);
    },
    async gravarPushInscricao(linha) {
      let { error } = await cliente.from('push_inscricoes').upsert(linha, { onConflict: 'endpoint' });
      // coluna "email" (v18.7) ainda não criada neste schema (função publicada antes do SQL): grava sem ela, para a
      // inscrição nunca quebrar — o aparelho só fica sem o aviso pessoal até o SQL rodar
      if (error && 'email' in linha && /email/i.test(error.message || '')) {
        const { email, ...semEmail } = linha;
        ({ error } = await cliente.from('push_inscricoes').upsert(semEmail, { onConflict: 'endpoint' }));
      }
      if (error) throw new Error('push_inscricoes: ' + error.message);
    },
    async removerPushInscricao(endpoint) {
      const { error } = await cliente.from('push_inscricoes').delete().eq('endpoint', endpoint);
      if (error) throw new Error('push_inscricoes: ' + error.message);
    },
    // votação do Craque/Bola Murcha (ajuste 17): fora de TABELAS — tabela ausente derruba só a votação, nunca o GET
    async lerVotacoes() {
      return comNovasTentativas(async () => {
        const [v, o] = await Promise.all([cliente.from('votacoes').select('*'), cliente.from('votos').select('*')]);
        if (v.error) throw new Error('votacoes: ' + v.error.message);
        if (o.error) throw new Error('votos: ' + o.error.message);
        return { votacoes: v.data, votos: o.data };
      }, esperar);
    },
    async criarVotacao(linha) {
      const { data, error } = await cliente.from('votacoes').upsert(linha, { onConflict: 'data', ignoreDuplicates: true }).select('data');
      if (error) throw new Error('votacoes: ' + error.message);
      return (data || []).length > 0;
    },
    async gravarVoto(linha) {
      const { error } = await cliente.from('votos').upsert(linha, { onConflict: 'data,categoria,eleitor_jogador_id' });
      if (error) throw new Error('votos: ' + error.message);
    },
    async removerVoto(data, categoria, eleitorJogadorId) {
      const { error } = await cliente.from('votos').delete().eq('data', data).eq('categoria', categoria).eq('eleitor_jogador_id', eleitorJogadorId);
      if (error) throw new Error('votos: ' + error.message);
    },
    // lances do jogo ao vivo (ajuste 20): fora de TABELAS — tabela ausente derruba só os lances, nunca o GET.
    // Lê em páginas (a tabela cresce a cada jogo) na ordem em que os lances aconteceram.
    async lerLances() {
      let saida = [];
      for (let de = 0; ; de += PAGINA) {
        const { data, error } = await cliente.from('lances').select('*').order('ordem').range(de, de + PAGINA - 1);
        if (error) throw new Error('lances: ' + error.message);
        saida = saida.concat(data);
        if (data.length < PAGINA) break;
      }
      return saida;
    },
    async lerLancesDaRodada(roundId) {
      const { data, error } = await cliente.from('lances').select('*').eq('round_id', roundId).order('ordem');
      if (error) throw new Error('lances: ' + error.message);
      return data;
    },
    async inserirLance(linha) {
      const { error } = await cliente.from('lances').insert(linha);
      if (error) throw new Error('lances: ' + error.message);
    },
    async removerLance(id) {
      const { error } = await cliente.from('lances').delete().eq('id', id);
      if (error) throw new Error('lances: ' + error.message);
    },
    // mural da galera (ajuste 19): fora de TABELAS — tabela ausente derruba só o mural, nunca o GET
    async lerMural() {
      return comNovasTentativas(async () => {
        const [p, m] = await Promise.all([cliente.from('mural_posts').select('*'), cliente.from('mural_marcas').select('*')]);
        if (p.error) throw new Error('mural_posts: ' + p.error.message);
        if (m.error) throw new Error('mural_marcas: ' + m.error.message);
        return { posts: p.data, marcas: m.data };
      }, esperar);
    },
    async inserirPostMural(linha) {
      const { error } = await cliente.from('mural_posts').insert(linha);
      if (error) throw new Error('mural_posts: ' + error.message);
    },
    // as marcas vão primeiro: se a segunda parte falhar, sobra um post sem reações (e não reações de um post que sumiu)
    async removerPostMural(id) {
      const m = await cliente.from('mural_marcas').delete().eq('post_id', id);
      if (m.error) throw new Error('mural_marcas: ' + m.error.message);
      const p = await cliente.from('mural_posts').delete().eq('id', id);
      if (p.error) throw new Error('mural_posts: ' + p.error.message);
    },
    async gravarMarcaMural(linha) {
      const { error } = await cliente.from('mural_marcas').upsert(linha, { onConflict: 'post_id,jogador_id,tipo,chave' });
      if (error) throw new Error('mural_marcas: ' + error.message);
    },
    async removerMarcaMural(postId, jogadorId, tipo, chave) {
      const { error } = await cliente.from('mural_marcas').delete().eq('post_id', postId).eq('jogador_id', jogadorId).eq('tipo', tipo).eq('chave', chave);
      if (error) throw new Error('mural_marcas: ' + error.message);
    },
    async inserirJogador(linha) {
      const { error } = await cliente.from('jogadores').insert(linha);
      if (error) throw new Error('jogadores: ' + error.message);
    },
    async atualizarJogador(id, campos) {
      const { error } = await cliente.from('jogadores').update(campos).eq('id', id);
      if (error) throw new Error('jogadores: ' + error.message);
    },
    // check-ins: "ordem" não é enviada, vem do padrão (sequência) do banco; a chave estrangeira também é do banco
    async inserirCheckin(linha) {
      const { error } = await cliente.from('checkins').insert(linha);
      if (error) throw new Error('checkins: ' + error.message);
    },
    async removerCheckin(id) {
      const { data, error } = await cliente.from('checkins').delete().eq('id', id).select('id');
      if (error) throw new Error('checkins: ' + error.message);
      return data.length > 0;
    },
    async atualizarCheckin(id, campos) {
      const { data, error } = await cliente.from('checkins').update(campos).eq('id', id).select('id');
      if (error) throw new Error('checkins: ' + error.message);
      return data.length > 0;
    },
    // ---- financeiro (etapa 4a). "ordem" (sequências) e o id do log (identity) vêm do banco: nunca são enviados ----
    // upsert pela data: numa atualização só as colunas enviadas mudam (status e ordem ficam como estavam)
    async gravarFinDia(linha) {
      const { error } = await cliente.from('fin_dias').upsert(linha, { onConflict: 'data' });
      if (error) throw new Error('fin_dias: ' + error.message);
    },
    // false = já existe pagamento válido desse jogador no dia (índice único parcial do ajuste 4); o resto propaga
    async inserirFinPagamento(linha) {
      const { error } = await cliente.from('fin_pagamentos').insert(linha);
      if (error) {
        if (error.code === '23505' && /fin_pagamentos_valido_uniq/.test(String(error.message) + String(error.details || ''))) return false;
        throw new Error('fin_pagamentos: ' + error.message);
      }
      return true;
    },
    // só estorna se ainda não estava estornado (um único UPDATE condicional: sem corrida entre dois toques)
    async estornarFinPagamento(id, { por, em }) {
      const { data, error } = await cliente.from('fin_pagamentos')
        .update({ estornado: true, estornado_por: por, estornado_em: em }).eq('id', id).eq('estornado', false).select('id');
      if (error) throw new Error('fin_pagamentos: ' + error.message);
      return data.length > 0;
    },
    async encerrarFinCredito(id, status, { por, em }) {
      const { data, error } = await cliente.from('fin_creditos')
        .update({ status, encerrado_por: por, encerrado_em: em }).eq('id', id).eq('status', 'ativo').select('id');
      if (error) throw new Error('fin_creditos: ' + error.message);
      return data.length > 0;
    },
    async inserirFinLancamento(linha) {
      const { error } = await cliente.from('fin_lancamentos').insert(linha);
      if (error) throw new Error('fin_lancamentos: ' + error.message);
    },
    async estornarFinLancamento(id, { por, em }) {
      const { data, error } = await cliente.from('fin_lancamentos')
        .update({ estornado: true, estornado_por: por, estornado_em: em }).eq('id', id).eq('estornado', false).select('id');
      if (error) throw new Error('fin_lancamentos: ' + error.message);
      return data.length > 0;
    },
    async inserirFinLog(linha) {
      const { error } = await cliente.from('fin_log').insert(linha);
      if (error) throw new Error('fin_log: ' + error.message);
    },
    async inserirFinPendencia(linha) {
      const { error } = await cliente.from('fin_pendencias').insert(linha);
      if (error) throw new Error('fin_pendencias: ' + error.message);
    },
    async baixarFinPendencia(id, { por, em }) {
      const { data, error } = await cliente.from('fin_pendencias')
        .update({ status: 'paga', baixado_por: por, baixado_em: em }).eq('id', id).neq('status', 'paga').select('id');
      if (error) throw new Error('fin_pendencias: ' + error.message);
      return data.length > 0;
    },
    // muda só o status de um dia existente ('normal' | 'semjogo'); false se o dia não existe
    async definirStatusFinDia(data, status) {
      const { data: linhas, error } = await cliente.from('fin_dias').update({ status }).eq('data', data).select('data');
      if (error) throw new Error('fin_dias: ' + error.message);
      return linhas.length > 0;
    },
    async inserirFinCredito(linha) {
      const { error } = await cliente.from('fin_creditos').insert(linha);
      if (error) throw new Error('fin_creditos: ' + error.message);
    },
    async gravarFinJogo(linha) {
      const { error } = await cliente.from('fin_jogos').upsert(linha, { onConflict: 'data,jogo' });
      if (error) throw new Error('fin_jogos: ' + error.message);
    },
    async definirStatusFinJogo(data, jogo, status) {
      const { data: linhas, error } = await cliente.from('fin_jogos').update({ status }).eq('data', data).eq('jogo', jogo).select('data');
      if (error) throw new Error('fin_jogos: ' + error.message);
      return linhas.length > 0;
    },
    // botão ⇄ (ajuste 9); se a função não existir ainda, o erro cita o arquivo certo
    async moverCheckinDeJogo(id, paraJogo) {
      const { data, error } = await cliente.rpc('mover_checkin_de_jogo', { p_id: id, p_para_jogo: paraJogo });
      if (error) throw new Error('mover_checkin_de_jogo: ' + error.message + ' (rode sql/schema-terca-supabase-ajuste-9.sql no SQL Editor do Supabase)');
      return data === true;
    },
    async moverJogo2ParaJogo1(data) {
      const { data: n, error } = await cliente.rpc('mover_jogo2_para_jogo1', { p_data: data });
      if (error) throw new Error('mover_jogo2_para_jogo1: ' + error.message + ' (rode sql/schema-terca-supabase-ajuste-9.sql no SQL Editor do Supabase)');
      return Number(n);
    },
    // generaliza o mesmo algoritmo pra qualquer par (de, para) — ver repo-memoria.js para o porquê (troca de papéis)
    async moverFilaParaJogo(data, deJogo, paraJogo) {
      const { data: n, error } = await cliente.rpc('mover_fila_para_jogo', { p_data: data, p_de: deJogo, p_para: paraJogo });
      if (error) throw new Error('mover_fila_para_jogo: ' + error.message + ' (rode sql/schema-terca-supabase-ajuste-9.sql no SQL Editor do Supabase)');
      return Number(n);
    },
    async reunificarChaveFinanceira(data) {
      const { error: e1 } = await cliente.from('fin_pagamentos').update({ jogo: null }).eq('data', data);
      if (e1) throw new Error('fin_pagamentos: ' + e1.message);
      const { error: e2 } = await cliente.from('fin_creditos').update({ jogo_origem: null }).eq('data_origem', data);
      if (e2) throw new Error('fin_creditos: ' + e2.message);
      const { error: e3 } = await cliente.from('fin_jogos').delete().eq('data', data).eq('jogo', 2);
      if (e3) throw new Error('fin_jogos: ' + e3.message);
    },
    // ---- trava de gravação (etapa 4b; funções do sql/schema-terca-supabase-ajuste-5.sql). Se o SQL ainda não foi rodado, o erro
    // cita pegar_trava e a gravação NÃO segue sem trava ----
    async pegarTrava(nome, dono, ttlSeg) {
      const { data, error } = await cliente.rpc('pegar_trava', { p_nome: nome, p_dono: dono, p_ttl_seg: ttlSeg });
      if (error) throw new Error('pegar_trava: ' + error.message + ' (rode sql/schema-terca-supabase-ajuste-5.sql no SQL Editor do Supabase)');
      return data === true;
    },
    async soltarTrava(nome, dono) {
      const { error } = await cliente.rpc('soltar_trava', { p_nome: nome, p_dono: dono });
      if (error) throw new Error('soltar_trava: ' + error.message);
    },
    // ---- limite de tentativas da chave mestra (funções do sql/schema-terca-supabase-ajuste-7.sql). Erro aqui NÃO libera a senha:
    // sobe e o handler responde com erro (falha fechada) ----
    async registrarTentativa(chave, max, janelaSeg, bloqueioSeg) {
      const { data, error } = await cliente.rpc('registrar_tentativa', { p_chave: chave, p_max: max, p_janela_seg: janelaSeg, p_bloqueio_seg: bloqueioSeg });
      if (error) throw new Error('registrar_tentativa: ' + error.message + ' (rode sql/schema-terca-supabase-ajuste-7.sql no SQL Editor do Supabase)');
      return data === true;
    },
    async limparFalhas(chave) {
      const { error } = await cliente.rpc('limpar_falhas', { p_chave: chave });
      if (error) throw new Error('limpar_falhas: ' + error.message);
    },
    async lerConfig() { return lerTabela(cliente, 'config'); },
    async removerConfig(chave) {
      const { error } = await cliente.from('config').delete().eq('chave', chave);
      if (error) throw new Error('config: ' + error.message);
    },
    async gravarConfig(pares) {
      const { error } = await cliente.from('config').upsert(pares);
      if (error) throw new Error('config: ' + error.message);
    },
    // a rodada inteira é gravada por uma função do banco (uma transação só); ver sql/schema-terca-supabase-ajuste-3.sql
    async gravarRodada(r) {
      const { error } = await cliente.rpc('gravar_rodada', { p: r });
      if (error) throw new Error('gravar_rodada: ' + error.message);
    },
    async removerRodada(id) {
      const { data, error } = await cliente.rpc('remover_rodada', { p_id: id });
      if (error) throw new Error('remover_rodada: ' + error.message);
      return data === true;
    },

    // ---- Ao Vivo e contador de acessos (etapa 5; colunas e função do sql/schema-terca-supabase-ajuste-6.sql) ----
    async lerAoVivo() {
      const [ao_vivo, ao_vivo_log] = await Promise.all([lerTabela(cliente, 'ao_vivo'), lerTabela(cliente, 'ao_vivo_log')]);
      return { ao_vivo, ao_vivo_log };
    },
    async lerAoVivoDaRodada(roundId) {
      const { data, error } = await cliente.from('ao_vivo').select('*').eq('round_id', roundId).order('id');
      if (error) throw new Error('ao_vivo: ' + error.message);
      return data;
    },
    // o lote vai num único INSERT (entra inteiro ou não entra); id é identity do banco
    async inserirAoVivo(linhas) {
      const { error } = await cliente.from('ao_vivo').insert(linhas);
      if (error) throw new Error('ao_vivo: ' + error.message + DICA_AJUSTE_6);
    },
    async atualizarVitoriasAoVivo(id, vitorias) {
      const { data, error } = await cliente.from('ao_vivo').update({ vitorias }).eq('id', id).select('id');
      if (error) throw new Error('ao_vivo: ' + error.message);
      return data.length > 0;
    },
    async inserirAoVivoLog(linhas) {
      const { error } = await cliente.from('ao_vivo_log').insert(linhas);
      if (error) throw new Error('ao_vivo_log: ' + error.message);
    },
    async apagarAoVivo(roundId) {
      const a = await cliente.from('ao_vivo').delete().eq('round_id', roundId);
      if (a.error) throw new Error('ao_vivo: ' + a.error.message);
      const b = await cliente.from('ao_vivo_log').delete().eq('round_id', roundId);
      if (b.error) throw new Error('ao_vivo_log: ' + b.error.message);
    },
    // soma 1 ao contador num único comando atômico do banco (upsert com UPDATE ... valor + 1); devolve o novo valor
    async incrementarAcesso() {
      const { data, error } = await cliente.rpc('incrementar_acesso');
      if (error) throw new Error('incrementar_acesso: ' + error.message + DICA_AJUSTE_6);
      return Number(data);
    }
  };
}
