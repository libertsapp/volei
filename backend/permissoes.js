// MATRIZ DE PERMISSÕES — qual perfil pode fazer qual ação (cópia fiel de PERMISSOES + PERMISSOES_FIN_ do .gs).
// Lista branca: ação que não estiver aqui é recusada. Quem não logou é tratado como 'jogador'.
// 'updatePlayer' não lista 'jogador' de propósito: a exceção "jogador troca a PRÓPRIA foto" chega na etapa 3.
export const PERMISSOES = {
  ping:             ['jogador', 'organizador', 'admin'],
  uploadPhoto:      ['jogador', 'organizador', 'admin'],
  addPlayer:        ['organizador', 'admin'],
  updatePlayer:     ['organizador', 'admin'],
  addRound:         ['organizador', 'admin'],
  updateRound:      ['organizador', 'admin'],
  removePlayer:     ['admin'],
  restorePlayer:    ['organizador', 'admin'], // só existe no backend novo: o .gs apaga a linha e não tem como restaurar
  removeRound:      ['admin'],
  saveSettings:       ['admin'],
  salvarLogo:         ['admin'], // logo do grupo (v18.3): só admin troca
  salvarReplays:      ['admin'], // 🎥 replays do RegistraAí (v20.2): só admin escolhe arena e quadra
  salvarQuadraDoDia:  ['organizador', 'admin'], // v20.3: em qual quadra foi o jogo de cada dia
  salvarFrasesAniversario: ['organizador', 'admin'], // v21.0: frases sorteadas no cartão de parabéns
  salvarSorteio: ['organizador', 'admin'], // v23.4: os 3 últimos sorteios de times ficam guardados
  listarSorteios: ['organizador', 'admin'],
  salvarDestaqueAno:  ['organizador', 'admin'], // 🏆 v22.1: fotos do campeão e do vice do ano no Início
  saveCheckinSettings: ['organizador', 'admin'],
  listarUsuarios:   ['organizador', 'admin'],
  salvarUsuario:    ['admin'],
  removerUsuario:   ['admin'],
  solicitarVinculo: ['jogador', 'organizador', 'admin'],
  aceitarTermos:    ['jogador', 'organizador', 'admin'], // termos de uso (v18.2): cada um aceita pela própria conta
  aprovarVinculo:   ['organizador', 'admin'],
  rejeitarVinculo:  ['organizador', 'admin'],
  solicitarEntrada: ['jogador', 'organizador', 'admin'], // 🙋 Quero jogar (v20.0): só pede, não cria nada
  aprovarEntrada:   ['organizador', 'admin'],
  salvarEstrelasAjustadas: ['organizador', 'admin'],
  salvarFaltas:       ['organizador', 'admin'], // v18.8: quem confirmou e não apareceu
  cobrarPagamento:    ['organizador', 'admin'], // v19.2: aviso no celular de quem não pagou
  iniciarTransmissaoAoVivo:  ['organizador', 'admin'],
  salvarParcialAoVivo:       ['organizador', 'admin'],
  cancelarTransmissaoAoVivo: ['organizador', 'admin'],
  // dois jogos no mesmo dia (2026-10-03)
  moverCheckin:       ['organizador', 'admin'],
  salvarJogo2:        ['organizador', 'admin'],
  removerJogo2:       ['organizador', 'admin'],
  // controle financeiro
  salvarFinDia:       ['organizador', 'admin'],
  marcarPagamento:    ['organizador', 'admin'],
  estornarPagamento:  ['organizador', 'admin'],
  marcarTodosPagamentos:    ['organizador', 'admin'],
  estornarTodosPagamentos:  ['organizador', 'admin'],
  addLancamento:      ['organizador', 'admin'],
  estornarLancamento: ['admin'],
  marcarDiaSemJogo:   ['organizador', 'admin'],
  reabrirDia:         ['organizador', 'admin'],
  aplicarCreditosDoDia: ['organizador', 'admin'],
  devolverCredito:    ['admin'],
  addPendencia:       ['organizador', 'admin'],
  baixarPendencia:    ['organizador', 'admin'],
  // 🗓️ mensalistas (v25.0): valor, dia, quem é mensalista e o pagamento do mês — só admin (decisão do grupo, 2026-12-28)
  salvarMensalistasConfig: ['admin'],
  definirMensalista:       ['admin'],
  filaMensalista:          ['admin'], // fila de espera de mensalista (v25.1)
  pedirMensalista:         ['jogador', 'organizador', 'admin'], // 🙋 quero ser mensalista (v25.2): só entra na fila, pela própria conta
  avisarPagamentoMensalidade: ['jogador', 'organizador', 'admin'], // 💬 "já paguei" (v25.3): só avisa; a baixa segue do admin
  // 📎 comprovante da mensalidade (v27.0): qualquer conta chama, mas lá dentro só vale pra PRÓPRIA pessoa (e, ver/apagar, pro admin)
  enviarComprovanteMensalidade:  ['jogador', 'organizador', 'admin'],
  verComprovanteMensalidade:     ['jogador', 'organizador', 'admin'],
  removerComprovanteMensalidade: ['jogador', 'organizador', 'admin'],
  ausenciaMensalista:      ['jogador', 'organizador', 'admin'], // 🙅 "não vou no próximo jogo", pela própria conta
  removerReajusteMensalidade: ['admin'],
  trazerMensalistas:       ['organizador', 'admin'], // 🕗 traz pro check-in os mensalistas do 2º horário em dia de um jogo só (v27.8)
  // 🏆 campeonatos internos (v26.0): quem organiza cria, lança placar e transmite; sumir com um campeonato é só do admin
  criarCampeonato:             ['organizador', 'admin'],
  editarTimeCampeonato:        ['organizador', 'admin'],
  substituirJogadorCampeonato: ['organizador', 'admin'],
  agendarJogoCampeonato:       ['organizador', 'admin'],
  lancarJogoCampeonato:        ['organizador', 'admin'],
  reabrirJogoCampeonato:       ['organizador', 'admin'],
  iniciarJogoCampeonato:       ['organizador', 'admin'],
  lanceCampeonato:             ['organizador', 'admin'],
  desfazerLanceCampeonato:     ['organizador', 'admin'],
  fecharSetCampeonato:         ['organizador', 'admin'],
  removerCampeonato:           ['admin'],
  marcarMensalidade:       ['admin'],
  // amistosos entre grupos (2026-10-12). entrarAmistoso/sairAmistoso ficam FORA da matriz de propósito: são como o
  // check-in (só pedem login, qualquer perfil) e o handler trata antes do porteiro
  convidarGrupo:        ['organizador', 'admin'],
  responderConvite:     ['organizador', 'admin'],
  cancelarAmistoso:     ['organizador', 'admin'],
  recadoAmistoso:       ['organizador', 'admin'],
  confirmarEscalado:    ['organizador', 'admin'],
  desconfirmarEscalado: ['organizador', 'admin'],
  travarEscalacao:      ['organizador', 'admin'],
  destravarEscalacao:   ['organizador', 'admin'],
  lancarPlacar:         ['organizador', 'admin'],
  confirmarPlacar:      ['organizador', 'admin'],
  contestarPlacar:      ['organizador', 'admin'],
  enviarNotificacao:  ['organizador', 'admin'],
  postarAviso:        ['organizador', 'admin'], // 📢 aviso no Início (v28.0); comentar e curtir só pedem login
  removerAviso:       ['organizador', 'admin'],
  postarFotoCampeoes: ['organizador', 'admin'], // 📸 foto oficial dos campeões (v30.0)
  removerFotoCampeoes: ['organizador', 'admin'],
  criarEnquete:       ['organizador', 'admin'], // 📊 enquete rápida no mural (v22.7); as outras ações do mural só pedem login
  // 🏐 lances do jogo ao vivo (v23.0): mesmos perfis que já controlam o placar ao vivo
  marcarLance:        ['organizador', 'admin'],
  desfazerLance:      ['organizador', 'admin'],
  encerrarJogoAoVivo: ['organizador', 'admin']
};
