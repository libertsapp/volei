// Configurações do app. Port de saveSettingsAction/writeSettings de apps-script-codigo.gs: as 7 chaves, com a mesma
// formatação (TRUE/FALSE, valores padrão). O contador de acessos nunca é tocado por uma gravação de configuração
// (o navegador do admin pode ter um valor desatualizado): desde a etapa 5 ele pertence só à função incrementar_acesso do banco,
// e reler-e-regravar o contador aqui, sob a trava, disputaria com a soma atômica que não usa trava.
// Dois jogos no mesmo dia (2026-10-03): esta função NUNCA toca nas chaves checkinJogo2* pra ABRIR/FECHAR o check-in
// (só salvarJogo2/removerJogo2 mexem nelas de verdade — ver backend/jogos2.js) e recusa deixar o horário do jogo 1
// igual ao do 2º jogo já configurado. A ÚNICA exceção é "Trocar a data" com o check-in JÁ aberto (spec: "é correção
// de data, leva o 2º jogo junto") — corrigida na revisão final: antes disso, trocar a data deixava o 2º jogo preso
// na data antiga, sumindo em silêncio da tela.
import { texto, CHECKIN_MENSAGEM_PADRAO, mapearConfig } from './mapeadores.js';
import { dentroPorJogo, avisarQuemEntrouNaLista, avisarCheckinAberto } from './avisos-push.js';
import { lancarMensalistasNoCheckin } from './mensalistas.js';
import { aposAdicionarCheckin } from './financeiro.js';
import { comTrava } from './trava.js';

// avisos por push (v18.7): abrir o check-in avisa todo mundo (uma vez por data); aumentar as vagas do dia já aberto
// avisa quem saiu da reserva. Ver backend/avisos-push.js
export async function saveSettings(deps, settings) {
  const { repo } = deps;
  const s = settings || {};
  const horario = String(s.checkinHorario || '20:00');
  const dataAberta = texto(s.checkinDataAberta);
  const atual = mapearConfig(await repo.lerConfig());
  if (dataAberta && atual.checkinJogo2 && texto(atual.checkinJogo2.data) === dataAberta && atual.checkinJogo2.horario === horario) {
    return { error: 'Os dois jogos não podem ter o mesmo horário.' };
  }
  const linhas = [
    { chave: 'estrelasVisiveis', valor: s.estrelasVisiveis ? 'TRUE' : 'FALSE' },
    { chave: 'checkinDataAberta', valor: dataAberta },
    { chave: 'checkinTravado', valor: s.checkinTravado ? 'TRUE' : 'FALSE' },
    { chave: 'checkinVagas', valor: String(s.checkinVagas || 16) },
    { chave: 'checkinHorario', valor: horario },
    { chave: 'checkinMensagemTemplate', valor: String(s.checkinMensagemTemplate || CHECKIN_MENSAGEM_PADRAO) }
  ];
  // "trocar data": o check-in já estava aberto (atual.checkinDataAberta não vazio) numa data DIFERENTE da nova, e o
  // jogo 2 estava configurado pra essa data antiga — leva o jogo 2 junto pra nova data, sem mexer em mais nada dele
  if (dataAberta && atual.checkinDataAberta && atual.checkinDataAberta !== dataAberta &&
      atual.checkinJogo2 && texto(atual.checkinJogo2.data) === atual.checkinDataAberta) {
    linhas.push({ chave: 'checkinJogo2Data', valor: dataAberta });
  }
  const vagasNovas = Number(s.checkinVagas || 16);
  const ganhouVagas = dataAberta && atual.checkinDataAberta === dataAberta && vagasNovas > atual.checkinVagas;
  const antes = ganhouVagas ? dentroPorJogo(await repo.lerTudo(), dataAberta) : null;
  await repo.gravarConfig(linhas);
  // 🗓️ mensalistas (v25.0): com o check-in aberto, quem está em dia entra sozinho na lista (uma vez por data). Sob a
  // mesma trava do check-in, pra não se misturar com alguém colocando o nome na mesma hora. É um extra: se falhar, o
  // check-in abre do mesmo jeito.
  if (dataAberta) {
    try {
      await comTrava(deps, 'gravacao', async () => {
        if (await lancarMensalistasNoCheckin(deps, dataAberta)) await aposAdicionarCheckin(deps, dataAberta);
        return { status: 'ok' };
      });
    } catch (e) { try { if (typeof deps.avisar === 'function') deps.avisar('lancarMensalistasNoCheckin: ' + (e && e.message ? e.message : e)); } catch { /* nada */ } }
  }
  if (antes) await avisarQuemEntrouNaLista(deps, dataAberta, antes);
  await avisarCheckinAberto(deps);
  return { status: 'ok' };
}
