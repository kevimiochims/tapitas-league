// =============================================================================
// ROTINA SEMANAL — é esta função que o gatilho (e você, no botão Executar)
// deve chamar. No editor do Apps Script, confira se "executaRotinaSemanal"
// está selecionada na lista de funções antes de clicar em Executar.
// =============================================================================
function executaRotinaSemanal() {
  const inicio = Date.now();
  Logger.log('======================================================');
  Logger.log(`ROTINA SEMANAL — início em ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`);
  Logger.log('======================================================');

  // 1) Importa a última semana encerrada. As etapas seguintes só rodam se uma
  //    semana nova foi gravada agora (rodar duas vezes não faz nada na 2ª vez).
  const importou = executaAutomacaoSemanal2026();

  if (!importou) {
    Logger.log('[ROTINA] Nenhuma semana nova foi gravada → H2H, Head-to-Head e Power Rankings NÃO foram executados (não há nada novo para recalcular).');
    Logger.log(`[ROTINA] Fim (${((Date.now() - inicio) / 1000).toFixed(1)}s).`);
    return;
  }

  // 2) Recalcula o que depende da GAME_FACTS_ALL, registrando cada etapa
  executaEtapa_('Colunas H2H da GAME_FACTS_ALL (updateH2HColumns2026)', updateH2HColumns2026);
  executaEtapa_('Aba de Head-to-Head (updateHeadToHeadStats)', updateHeadToHeadStats);
  executaEtapa_('Power Rankings (calculatePowerRankingsV2)', calculatePowerRankingsV2);
  // CALENDAR na hora: nos playoffs, a semana importada define os jogos da
  // seguinte (antes dos textos de IA, que usam a CALENDAR e o "próximo jogo")
  executaEtapa_('Calendário (atualizaCalendario)', atualizaCalendario);

  Logger.log(`[ROTINA] Concluída com sucesso (${((Date.now() - inicio) / 1000).toFixed(1)}s).`);
}

// Roda uma etapa registrando início, fim, duração e erro (sem parar as demais)
function executaEtapa_(nome, fn) {
  const t0 = Date.now();
  Logger.log(`[ETAPA] ▶ ${nome}...`);
  try {
    fn();
    Logger.log(`[ETAPA] ✔ ${nome} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  } catch (err) {
    Logger.log(`[ETAPA] ✖ ${nome} falhou: ${err && err.message ? err.message : err}`);
  }
}

// =============================================================================
// TAPITAS LEAGUE — AUTOMATIZAÇÃO SEMANAL (vale para 2026 e os anos seguintes)
// Importa a ÚLTIMA SEMANA ENCERRADA da NFL e adiciona as linhas no fim
// -----------------------------------------------------------------------------
// TEMPORADA E LIGA SÃO AUTOMÁTICAS: quando você renova a liga no Sleeper, a liga
// nova é encontrada sozinha (ver LIGA DO SLEEPER, logo abaixo) e passa a valer
// assim que o draft dela começa. Até lá, continua valendo a temporada anterior.
// CONFIG_2026.YEAR e CONFIG_2026.SLEEPER_LEAGUE_ID dão sempre a temporada e a
// liga atuais (o "2026" nos nomes ficou só por compatibilidade).
// =============================================================================

const CONFIG_2026 = {
  get YEAR() { return this._year || ligaAtualSleeper2026_().season; },
  set YEAR(v) { this._year = Number(v) || null; },
  get SLEEPER_LEAGUE_ID() { return this._leagueId || ligaAtualSleeper2026_().id; },
  set SLEEPER_LEAGUE_ID(v) { this._leagueId = v ? String(v) : null; },
  LAST_REG_SEASON_WEEK: 14,
  TOTAL_WEEKS: 17
};

// =============================================================================
// LIGA DO SLEEPER (automático)
// -----------------------------------------------------------------------------
// O Sleeper cria uma liga nova a cada temporada (renovação), ligada à anterior
// por previous_league_id. A partir da última liga conhecida, procuramos nas
// ligas dos donos a da temporada seguinte. Ela só passa a valer quando o draft
// começa (antes disso a liga nova está vazia). Conferido no máximo a cada 6 h
// e guardado em Propriedades do script (SLEEPER_LIGA_ATUAL). Quando muda, você
// recebe um e-mail.
// Para forçar uma liga: crie a propriedade SLEEPER_LEAGUE_ID_FIXO com o id.
// =============================================================================
const LIGA_BASE_SLEEPER_2026 = { id: '1361545167261138944', season: 2026 };
const PROP_LIGA_SLEEPER_2026 = 'SLEEPER_LIGA_ATUAL';
let LIGA_ATUAL_MEMO_2026_ = null;

function ligaAtualSleeper2026_() {
  if (LIGA_ATUAL_MEMO_2026_) return LIGA_ATUAL_MEMO_2026_;
  const props = PropertiesService.getScriptProperties();
  const fixo = String(props.getProperty('SLEEPER_LEAGUE_ID_FIXO') || '').trim();
  if (fixo) {
    const l = fetchSleeper2026(`/league/${fixo}`);
    LIGA_ATUAL_MEMO_2026_ = { id: fixo, season: Number(l && l.season) || LIGA_BASE_SLEEPER_2026.season };
    return LIGA_ATUAL_MEMO_2026_;
  }
  let salvo = null;
  try { salvo = JSON.parse(props.getProperty(PROP_LIGA_SLEEPER_2026) || 'null'); } catch (e) {}
  const conhecida = salvo && salvo.id && Number(salvo.season) >= LIGA_BASE_SLEEPER_2026.season ? { id: String(salvo.id), season: Number(salvo.season) } : LIGA_BASE_SLEEPER_2026;
  if (salvo && salvo.id && Date.now() - Number(salvo.em || 0) < 6 * 3600 * 1000) {
    LIGA_ATUAL_MEMO_2026_ = conhecida;
    return conhecida;
  }
  let atual = conhecida;
  try {
    for (let i = 0; i < 3; i++) {
      const prox = proximaLigaSleeper2026_(atual);
      if (!prox || prox.status === 'pre_draft') break;
      atual = { id: prox.id, season: prox.season };
    }
  } catch (e) {
    Logger.log(`[LIGA] Não consegui procurar a liga nova no Sleeper (${e}). Sigo com ${conhecida.season}.`);
  }
  props.setProperty(PROP_LIGA_SLEEPER_2026, JSON.stringify({ id: atual.id, season: atual.season, em: Date.now() }));
  if (atual.id !== conhecida.id) {
    Logger.log(`[LIGA] Liga nova do Sleeper: temporada ${atual.season} (id ${atual.id}).`);
    try {
      MailApp.sendEmail(Session.getEffectiveUser().getEmail(), `Tapitas: temporada ${atual.season} detectada no Sleeper`,
        `A liga renovada de ${atual.season} foi encontrada no Sleeper (id ${atual.id}) e já vale para a importação, o placar e o draft. Nada para editar.`);
    } catch (e) {}
  }
  LIGA_ATUAL_MEMO_2026_ = atual;
  return atual;
}

// Liga da temporada seguinte a `liga` ({ id, season }), ou null
function proximaLigaSleeper2026_(liga) {
  const users = fetchSleeper2026(`/league/${liga.id}/users`) || [];
  const ordem = users.filter(u => u.is_owner).concat(users.filter(u => !u.is_owner)).slice(0, 4);
  for (let i = 0; i < ordem.length; i++) {
    const ligas = fetchSleeper2026(`/user/${ordem[i].user_id}/leagues/nfl/${liga.season + 1}`) || [];
    const l = ligas.find(x => String(x.previous_league_id) === String(liga.id));
    if (l) return { id: String(l.league_id), season: Number(l.season), status: l.status };
  }
  return null;
}

// Liga do Sleeper de uma temporada qualquer (2025 em diante), ou null. Anda
// para trás (previous_league_id) ou para a frente (renovação, mesmo antes do
// draft) a partir da liga atual.
function ligaDoSleeperPorAno2026_(ano) {
  ano = Number(ano);
  let liga = ligaAtualSleeper2026_();
  for (let i = 0; i < 10 && liga && liga.season > ano; i++) {
    const l = fetchSleeper2026(`/league/${liga.id}`);
    const prev = l && l.previous_league_id;
    if (!prev || prev === '0') return null;
    const p = fetchSleeper2026(`/league/${prev}`);
    liga = p ? { id: String(prev), season: Number(p.season) } : null;
  }
  for (let i = 0; i < 3 && liga && liga.season < ano; i++) liga = proximaLigaSleeper2026_(liga);
  return liga && liga.season === ano ? liga.id : null;
}

// =============================================================================
// TAREFAS DA TEMPORADA (sozinhas, a cada execução da automação de IA)
// -----------------------------------------------------------------------------
// A automação de IA (automacaoIADaSemana) roda todo dia às 9h e às 15h e
// chama esta função antes de tudo. Ela:
//   1. confere se a liga renovada do Sleeper já vale (draft começou);
//   2. importa o draft da temporada sozinha quando ele TERMINA no Sleeper (uma
//      vez; você recebe um e-mail), em até 10 min se o draft estiver marcado
//      no Sleeper (ver DRAFT NA HORA EM QUE TERMINA). importDraftBoard()
//      continua valendo na mão;
//   3. atualiza a _PLAYER_CACHE com todos os jogadores novos do Sleeper uma vez
//      por semana (de quarta a domingo, para não pesar na terça dos recaps);
//   4. refaz a aba CALENDAR da temporada com os confrontos do Sleeper (a cada
//      12 h, durante a temporada; playoffs e consolação entram quando definidos);
//   5. quando a final (Tapitas Bowl) é importada, grava a classificação final
//      (Standing) na TEAM_HISTORY_RAW;
//   5b. assim que a temporada regular fecha, gera a tabela da temporada
//      seguinte na CALENDAR (ver CALENDÁRIO DA TEMPORADA SEGUINTE);
//   5c. Season Recap (quando a final é importada) e Draft Recap (quando o
//      draft é importado), com o Gemini (recap-temporada.gs);
//   5d. fotos novas na pasta do Drive do draft vão para a aba DRAFT_FOTOS
//      (DraftImport.gs, "FOTOS DO DRAFT DAY");
//   6. quando a temporada acaba no Sleeper, preenche o Tag_Ok (sim/não) da
//      DRAFT_BOARD: "sim" = terminou a temporada no elenco do time que o
//      draftou. Células já preenchidas (ex.: "tag") não mudam.
// Não precisa de gatilho novo.
// =============================================================================
function tarefasDaTemporada2026_() {
  const liga = ligaAtualSleeper2026_();
  const props = PropertiesService.getScriptProperties();
  // Draft marcado ou rolando no Sleeper: confere a cada 10 min até terminar
  try { agendaAcompanhamentoDoDraft_(liga); } catch (e) { Logger.log(`[DRAFT] ✖ ${e.message}`); }

  if (typeof importDraftBoard === 'function' && !draftJaImportado2026_(liga.season)) {
    const drafts = fetchSleeper2026(`/league/${liga.id}/drafts`) || [];
    const d = drafts.find(x => String(x.season) === String(liga.season));
    if (d && d.status === 'complete') {
      Logger.log(`[TEMPORADA] O draft de ${liga.season} terminou no Sleeper: importando para a DRAFT_BOARD.`);
      importDraftBoard();
      if (draftJaImportado2026_(liga.season)) {
        avisaImportacao2026_(`Tapitas: draft de ${liga.season} importado`, `O draft de ${liga.season} terminou no Sleeper e foi gravado na aba DRAFT_BOARD sozinho. Os rookies entraram na _PLAYER_CACHE.`);
      }
    }
  }

  const ultima = Number(props.getProperty('PLAYER_CACHE_ATUALIZADA_EM') || 0);
  const dia = Number(Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'u'));   // 1 = segunda ... 7 = domingo
  if (Date.now() - ultima > 6 * 24 * 3600 * 1000 && dia >= 3) atualizaPlayerCache();

  const l = fetchSleeper2026(`/league/${liga.id}`) || {};
  const ativa = l.status && l.status !== 'pre_draft' && l.status !== 'complete';
  const calendario = Number(props.getProperty('CALENDARIO_ATUALIZADO_EM') || 0);
  // A cada 12 h, e também logo que o Sleeper fecha uma semana nova (nos
  // playoffs, é quando os jogos da semana seguinte ficam definidos)
  const fechouSemana = Math.max(Number(l.settings && l.settings.last_scored_leg) || 0, ultimaSemanaImportada2026_(liga.season)) > Number(props.getProperty('CALENDARIO_SEMANA_FECHADA') || 0);
  if (ativa && (fechouSemana || Date.now() - calendario > 12 * 3600 * 1000)) atualizaCalendario();

  // Tabela da temporada seguinte: assim que a temporada regular fecha
  const fechada = Number(l.settings && l.settings.last_scored_leg) || 0;
  if (fechada >= CONFIG_2026.LAST_REG_SEASON_WEEK && !props.getProperty(`CALENDARIO_GERADO_${liga.season + 1}`)) {
    const r = geraCalendarioProximaTemporada2026_();
    Logger.log(`[CALENDÁRIO] ${r.ok ? '✔' : '✖'} ${r.texto}`);
    if (r.ok) avisaImportacao2026_(`Tapitas: calendário de ${liga.season + 1}`, `A tabela da temporada regular de ${liga.season + 1} foi gerada e está na aba CALENDAR.\n\n${r.texto}\n\nDepois do draft de ${liga.season + 1}, ajuste os confrontos no Sleeper (um e-mail avisa as diferenças).`);
  }

  if (!props.getProperty(`CLASSIFICACAO_${liga.season}`) && temFinalImportada2026_(liga.season)) {
    const r = preencheClassificacao2026_(liga.season);
    if (r.ok) {
      props.setProperty(`CLASSIFICACAO_${liga.season}`, '1');
      avisaImportacao2026_(`Tapitas: classificação final de ${liga.season}`, `A final foi importada e a classificação de ${liga.season} foi gravada na TEAM_HISTORY_RAW:\n\n${r.texto}`);
    } else if (!props.getProperty(`CLASSIFICACAO_AVISO_${liga.season}`)) {
      props.setProperty(`CLASSIFICACAO_AVISO_${liga.season}`, '1');
      avisaImportacao2026_(`Tapitas: classificação de ${liga.season} não gravada`, `Não consegui gravar a classificação final de ${liga.season} sozinho: ${r.texto}\n\nA automação tenta de novo a cada execução.`);
    }
  }

  // Season Recap e Draft Recap (recap-temporada.gs): textos longos do Gemini,
  // só no começo da execução (cada um leva até ~2,5 min)
  const cedo = () => typeof EXECUCAO_INICIO_ === 'undefined' || Date.now() - EXECUCAO_INICIO_ < 90 * 1000;
  if (typeof geraSeasonRecap_ === 'function' && cedo() && seasonRecapPendente_(liga.season)) {
    try { const r = geraSeasonRecap_(liga.season); Logger.log(`[SEASON RECAP] ${r.ok ? '✔' : '✖'} ${r.texto}`); } catch (e) { Logger.log(`[SEASON RECAP] ✖ ${e.message} (tenta de novo na próxima execução)`); }
  }
  if (typeof geraDraftRecap_ === 'function' && cedo() && draftRecapPendente_(liga.season)) {
    try { const r = geraDraftRecap_(liga.season); Logger.log(`[DRAFT RECAP] ${r.ok ? '✔' : '✖'} ${r.texto}`); } catch (e) { Logger.log(`[DRAFT RECAP] ✖ ${e.message} (tenta de novo na próxima execução)`); }
  }

  if (typeof sincronizaFotosDoDraft_ === 'function') {
    try { const r = sincronizaFotosDoDraft_(); if (r.novas || r.removidas) Logger.log(`[FOTOS DO DRAFT] ${r.novas} nova(s), ${r.removidas} removida(s).`); } catch (e) { Logger.log(`[FOTOS DO DRAFT] ✖ ${e.message}`); }
  }

  if (l.status === 'complete' && !props.getProperty(`TAG_OK_${liga.season}`)) {
    const r = preencheTagOk2026_(liga.season);
    if (r.ok) props.setProperty(`TAG_OK_${liga.season}`, '1');
  }
}

// =============================================================================
// CALENDAR (confrontos da temporada, para o "próximo adversário" do site)
// -----------------------------------------------------------------------------
// Refaz as linhas da temporada atual na aba CALENDAR (Season | Week | Team A |
// Team B) com os confrontos do Sleeper. Linhas de outras temporadas não mudam.
// Playoffs: os jogos do Sleeper. Consolação: a regra da liga. Semanas 15 a 17
// só entram depois que o Sleeper fecha a semana anterior (antes disso ainda não
// se sabe quem joga).
// Sozinha a cada 12 h na temporada; na mão: atualizaCalendario().
// =============================================================================
// Aba CALENDAR com as colunas Season | Week | Team A | Team B | GameStage |
// GameType (as duas últimas entram sozinhas se faltarem). GameStage: Reg
// Season, Playoffs ou Consolation. GameType: Reg Season, Wild Card, Conf
// Finals, 5th Place, 3rd Place, Tapitas Bowl, 7th Place, Consolation Bracket,
// 8th Place ou Unicórnio.
function abaCalendario2026_(ss) {
  let sh = ss.getSheetByName('CALENDAR');
  if (!sh) { sh = ss.insertSheet('CALENDAR'); sh.getRange(1, 1, 1, 4).setValues([['Season', 'Week', 'Team A', 'Team B']]); }
  const header = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].map(h => String(h || '').trim().toLowerCase());
  const faltam = ['GameStage', 'GameType'].filter(k => header.indexOf(k.toLowerCase()) < 0);
  if (faltam.length) {
    const ultima = header.reduce((n, h, i) => (h ? i + 1 : n), 0);
    sh.getRange(1, ultima + 1, 1, faltam.length).setValues([faltam]).setFontWeight('bold');
  }
  return sh;
}

function faseDoJogo2026_(week, tipo) {
  if (Number(week) <= CONFIG_2026.LAST_REG_SEASON_WEEK || !tipo || tipo === 'Reg Season') return 'Reg Season';
  return ['7th Place', 'Consolation Bracket', '8th Place', 'Unicórnio'].indexOf(tipo) >= 0 ? 'Consolation' : 'Playoffs';
}

function atualizaCalendario() {
  const ano = CONFIG_2026.YEAR;
  // Antes de o Sleeper fechar a semana anterior, os confrontos de playoff que
  // ele mostra são provisórios (a tabela da temporada regular), e a consolação
  // ainda não tem resultado: essas semanas ficam de fora até lá
  const liga = fetchSleeper2026(`/league/${CONFIG_2026.SLEEPER_LEAGUE_ID}`) || {};
  // Semana fechada: a do Sleeper ou a última já importada na planilha (a
  // importação só grava com o placar final, às vezes antes de o Sleeper fechar)
  const fechada = Math.max(Number(liga.settings && liga.settings.last_scored_leg) || 0, ultimaSemanaImportada2026_(ano));
  const linhas = [];
  for (let w = 1; w <= CONFIG_2026.TOTAL_WEEKS; w++) {
    if (w > CONFIG_2026.LAST_REG_SEASON_WEEK && fechada < w - 1) break;
    const data = fetchSleeper2026(`/league/${CONFIG_2026.SLEEPER_LEAGUE_ID}/matchups/${w}`) || [];
    if (!data.length) continue;
    let plano = null;
    if (w > CONFIG_2026.LAST_REG_SEASON_WEEK) {
      plano = planoConsolacao2026_(w);
      if (plano && plano.erro) plano = null;
    }
    jogosDaSemana2026_(data, plano).forEach(({ game, gameType }) => {
      if (game.length !== 2) return;
      // Jogo de playoff pelo matchup_id; os de consolação do Sleeper não valem
      // (sem plano, a consolação daquela semana ainda não está definida)
      const rotulo = gameType ? { gameType } : rotuloDoJogo2026_(w, { matchupId: game[0].matchup_id });
      if (!rotulo) return;
      linhas.push({ ano, w, a: nomeDoRoster2026_(game[0].roster_id), b: nomeDoRoster2026_(game[1].roster_id), tipo: rotulo.gameType });
    });
  }
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = abaCalendario2026_(ss);
  const values = sh.getDataRange().getValues();
  const header = values[0].map(h => String(h || '').trim());
  const col = k => header.findIndex(h => h.toLowerCase() === k.toLowerCase());
  const iS = col('Season'), iW = col('Week'), iA = col('Team A'), iB = col('Team B'), iT = col('GameType'), iG = col('GameStage');
  if (iS < 0 || iW < 0 || iA < 0 || iB < 0) { Logger.log('[CALENDAR] ✖ A aba CALENDAR precisa das colunas Season, Week, Team A e Team B.'); return; }

  // Temporada regular com tabela gerada pela regra da liga (geraCalendarioProximaTemporada):
  // a tabela da planilha vale; o Sleeper só é comparado (você ajusta lá na mão)
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty(`CALENDARIO_GERADO_${ano}`)) {
    const nossa = values.slice(1).filter(r => parseInt(r[iS]) === ano && Number(r[iW]) <= CONFIG_2026.LAST_REG_SEASON_WEEK && r[iA] && r[iB])
      .map(r => ({ ano, w: Number(r[iW]), a: String(r[iA]).trim(), b: String(r[iB]).trim(), tipo: 'Reg Season' }));
    const doSleeper = linhas.filter(x => x.w <= CONFIG_2026.LAST_REG_SEASON_WEEK);
    const chave = x => [x.a, x.b].sort().join(' x ');
    const diferencas = [];
    for (let w = 1; w <= CONFIG_2026.LAST_REG_SEASON_WEEK; w++) {
      const sl = doSleeper.filter(x => x.w === w).map(chave).sort();
      if (!sl.length) continue;
      const nos = nossa.filter(x => x.w === w).map(chave).sort();
      if (sl.join('|') !== nos.join('|')) diferencas.push(`Semana ${w}: no Sleeper ${sl.join('; ')} · na tabela da liga ${nos.join('; ')}`);
    }
    const assinatura = diferencas.join('\n');
    if (assinatura !== (props.getProperty(`CALENDARIO_DIFERENCAS_${ano}`) || '')) {
      props.setProperty(`CALENDARIO_DIFERENCAS_${ano}`, assinatura);
      if (diferencas.length) {
        Logger.log(`[CALENDAR] O Sleeper ainda não segue a tabela de ${ano} em ${diferencas.length} semana(s).`);
        avisaImportacao2026_(`Tapitas: ajustar os confrontos de ${ano} no Sleeper`, `Os confrontos do Sleeper ainda não seguem a tabela da liga (aba CALENDAR) em ${diferencas.length} semana(s):\n\n${diferencas.join('\n')}\n\nQuando você ajustar no Sleeper, chega um e-mail confirmando.`);
      } else if (doSleeper.length) {
        avisaImportacao2026_(`Tapitas: Sleeper com a tabela de ${ano}`, `Os confrontos da temporada regular de ${ano} no Sleeper agora são iguais aos da tabela da liga.`);
      }
    }
    linhas.splice(0, linhas.length, ...nossa.concat(linhas.filter(x => x.w > CONFIG_2026.LAST_REG_SEASON_WEEK)));
  }
  if (!linhas.length) { Logger.log(`[CALENDAR] O Sleeper não devolveu confrontos de ${ano}.`); return; }
  const outras = values.slice(1).filter(r => parseInt(r[iS]) !== ano && r.some(c => c !== '')).map(r => {
    // Linhas antigas sem a fase: temporada regular
    if (Number(r[iW]) <= CONFIG_2026.LAST_REG_SEASON_WEEK) {
      if (iG >= 0 && !r[iG]) r[iG] = 'Reg Season';
      if (iT >= 0 && !r[iT]) r[iT] = 'Reg Season';
    }
    return r;
  });
  const novas = linhas.map(x => {
    const r = header.map(() => '');
    r[iS] = x.ano; r[iW] = x.w; r[iA] = x.a; r[iB] = x.b;
    if (iT >= 0) r[iT] = x.tipo;
    if (iG >= 0) r[iG] = faseDoJogo2026_(x.w, x.tipo);
    return r;
  });
  // Sempre em ordem de temporada e semana (a tabela do ano seguinte é gravada
  // antes das semanas 15 a 17 do ano atual)
  const tudo = [header].concat(ordenaCalendario2026_(outras.concat(novas), iS, iW));
  sh.getRange(1, 1, Math.max(values.length, tudo.length), header.length).clearContent();
  sh.getRange(1, 1, tudo.length, header.length).setValues(tudo);
  PropertiesService.getScriptProperties().setProperty('CALENDARIO_ATUALIZADO_EM', String(Date.now()));
  PropertiesService.getScriptProperties().setProperty('CALENDARIO_SEMANA_FECHADA', String(fechada));
  Logger.log(`[CALENDAR] ${novas.length} confronto(s) de ${ano} gravados (semanas ${linhas[0].w} a ${linhas[linhas.length - 1].w}).`);
}

// =============================================================================
// CALENDÁRIO DA TEMPORADA SEGUINTE (regra da liga)
// -----------------------------------------------------------------------------
// Assim que a temporada regular termina (o Sleeper fecha a semana 14), a
// tabela da temporada seguinte é gerada e gravada na aba CALENDAR (Season =
// ano seguinte, semanas 1 a 14). Você recebe um e-mail com ela. Regra:
//   - 2 jogos contra cada adversário da própria divisão (NFC/AFC);
//   - 1 jogo contra cada time da outra divisão;
//   - uma rodada com 1º x 1º, 2º x 2º... das duas divisões, pela classificação
//     final da temporada regular que acabou (a do Sleeper, por divisão), em
//     qualquer semana (sorteada como as outras).
// A ordem das semanas é sorteada evitando repetir o mesmo confronto na mesma
// semana dos últimos 3 anos, revanche em semanas seguidas e a revanche da
// divisão muito perto do primeiro jogo.
// Divisões e classificação vêm do Sleeper; sem ele, DIVISOES_PADRAO_2026.
// Depois do draft o Sleeper sorteia outros confrontos: você ajusta lá na mão.
// A tabela da planilha continua valendo, e um e-mail lista as semanas em que o
// Sleeper ainda está diferente (e avisa quando ficar igual).
// Na mão: geraCalendarioProximaTemporada() (refaz a tabela do ano seguinte).
// =============================================================================
const DIVISOES_PADRAO_2026 = {
  NFC: ['OldBrady', 'Pequers Verde', 'Rincao Settlers', 'Patrolao Squad', 'Peytao da Massa'],
  AFC: ['Howmuch', 'I am Megatron', 'Ocupa e Resiste', 'H-Lera do Mahl', 'Moneyball'],
};

function ordenaCalendario2026_(linhas, iS, iW) {
  const n = v => parseInt(String(v).replace(/[^0-9]/g, '')) || 0;
  return linhas.map((r, k) => ({ r, k })).sort((a, b) => n(a.r[iS]) - n(b.r[iS]) || n(a.r[iW]) - n(b.r[iW]) || a.k - b.k).map(x => x.r);
}

function geraCalendarioProximaTemporada() {
  const r = geraCalendarioProximaTemporada2026_();
  Logger.log(`[CALENDÁRIO] ${r.ok ? '✔' : '✖'} ${r.texto}`);
}

// Divisões com os times na ordem da classificação final da temporada regular
function divisoesComClassificacao2026_() {
  const liga = fetchSleeper2026(`/league/${CONFIG_2026.SLEEPER_LEAGUE_ID}`) || {};
  const rosters = fetchSleeper2026(`/league/${CONFIG_2026.SLEEPER_LEAGUE_ID}/rosters`) || [];
  const meta = liga.metadata || {};
  const n = v => Number(v) || 0;
  const porDiv = {};
  rosters.forEach(r => {
    const s = r.settings || {};
    const d = n(s.division);
    if (!d) return;
    const nome = meta[`division_${d}`] || `Divisão ${d}`;
    (porDiv[nome] = porDiv[nome] || []).push({ time: nomeDoRoster2026_(r.roster_id), v: n(s.wins) + n(s.ties) / 2, pf: n(s.fpts) + n(s.fpts_decimal) / 100 });
  });
  const nomes = Object.keys(porDiv);
  if (nomes.length === 2 && nomes.every(k => porDiv[k].length === 5)) {
    const out = {};
    nomes.forEach(k => { out[k] = porDiv[k].sort((a, b) => b.v - a.v || b.pf - a.pf).map(x => x.time); });
    return { divisoes: out, origem: 'Sleeper' };
  }
  // Sem divisões no Sleeper: as padrão, ordenadas pela campanha na planilha
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('GAME_FACTS_ALL');
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, 9).getValues().filter(r => parseInt(r[0]) === CONFIG_2026.YEAR && String(r[8]).trim() === 'Reg Season');
  const camp = {};
  rows.forEach(r => { const t = String(r[2]).trim(); camp[t] = camp[t] || { v: 0, pf: 0 }; if (r[6] === 'W') camp[t].v++; if (r[6] === 'T') camp[t].v += 0.5; camp[t].pf += Number(r[4]) || 0; });
  const out = {};
  Object.keys(DIVISOES_PADRAO_2026).forEach(k => { out[k] = DIVISOES_PADRAO_2026[k].slice().sort((a, b) => ((camp[b] || {}).v || 0) - ((camp[a] || {}).v || 0) || ((camp[b] || {}).pf || 0) - ((camp[a] || {}).pf || 0)); });
  return { divisoes: out, origem: 'planilha' };
}

// Confrontos da temporada regular dos últimos anos: "semana|A x B" → ano
function historicoDeConfrontos2026_(anos) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('GAME_FACTS_ALL');
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, 9).getValues();
  const mapa = {};
  rows.forEach(r => {
    const ano = parseInt(r[0]);
    if (anos.indexOf(ano) < 0 || String(r[8]).trim() !== 'Reg Season') return;
    const w = parseInt(String(r[1]).replace(/[^0-9]/g, ''));
    mapa[`${w}|${[String(r[2]).trim(), String(r[3]).trim()].sort().join(' x ')}`] = ano;
  });
  return mapa;
}

function geraCalendarioProximaTemporada2026_() {
  const proximo = CONFIG_2026.YEAR + 1;
  const d = divisoesComClassificacao2026_();
  const nomes = Object.keys(d.divisoes);
  const historico = historicoDeConfrontos2026_([CONFIG_2026.YEAR, CONFIG_2026.YEAR - 1, CONFIG_2026.YEAR - 2]);
  const tabela = sorteiaTabela2026_(d.divisoes[nomes[0]], d.divisoes[nomes[1]], historico, CONFIG_2026.YEAR, proximo);
  if (!tabela) return { ok: false, texto: 'não consegui montar a tabela (regra impossível com essas divisões)' };

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = abaCalendario2026_(ss);
  const values = sh.getDataRange().getValues();
  const header = values[0].map(h => String(h || '').trim());
  const col = k => header.findIndex(h => h.toLowerCase() === k.toLowerCase());
  const iS = col('Season'), iW = col('Week'), iA = col('Team A'), iB = col('Team B'), iT = col('GameType'), iG = col('GameStage');
  if (iS < 0 || iW < 0 || iA < 0 || iB < 0) return { ok: false, texto: 'a aba CALENDAR precisa das colunas Season, Week, Team A e Team B' };
  const outras = values.slice(1).filter(r => parseInt(r[iS]) !== proximo && r.some(c => c !== ''));
  const novas = [];
  tabela.semanas.forEach((jogos, k) => jogos.forEach(([a, b]) => {
    const r = header.map(() => '');
    r[iS] = proximo; r[iW] = k + 1; r[iA] = a; r[iB] = b;
    if (iT >= 0) r[iT] = 'Reg Season';
    if (iG >= 0) r[iG] = 'Reg Season';
    novas.push(r);
  }));
  // Sempre em ordem de temporada e semana (a tabela do ano seguinte é gravada
  // antes das semanas 15 a 17 do ano atual)
  const tudo = [header].concat(ordenaCalendario2026_(outras.concat(novas), iS, iW));
  sh.getRange(1, 1, Math.max(values.length, tudo.length), header.length).clearContent();
  sh.getRange(1, 1, tudo.length, header.length).setValues(tudo);
  const props = PropertiesService.getScriptProperties();
  props.setProperty(`CALENDARIO_GERADO_${proximo}`, '1');
  props.deleteProperty(`CALENDARIO_DIFERENCAS_${proximo}`);

  const texto = `Tabela da temporada regular de ${proximo} (divisões e classificação: ${d.origem}):\n` +
    nomes.map(k => `${k}: ${d.divisoes[k].map((t, i) => `${i + 1}º ${t}`).join(', ')}`).join('\n') + '\n\n' +
    tabela.semanas.map((jogos, k) => `Semana ${k + 1}: ${jogos.map(j => j.join(' x ')).join(' · ')}`).join('\n') +
    `\n\nConfrontos repetidos na mesma semana dos últimos 3 anos: ${tabela.repetidos}.`;
  return { ok: true, texto };
}

// Sorteio da tabela: 14 rodadas (divisão em turno e returno, um jogo contra
// cada time da outra divisão e a rodada da mesma posição na divisão), em
// qualquer ordem
function sorteiaTabela2026_(divA, divB, historico, ultimoAno, ano) {
  let seed = ano * 7919;
  const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const embaralha = arr => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const x = a[i]; a[i] = a[j]; a[j] = x; } return a; };
  const chave = (a, b) => [a, b].sort().join(' x ');
  // Turno de 5 times (método do círculo): 5 rodadas de 2 jogos + 1 de folga
  const turno = times => {
    const arr = times.concat([null]);
    const rodadas = [];
    for (let r = 0; r < 5; r++) {
      const jogos = [];
      let folga = null;
      for (let i = 0; i < 3; i++) {
        const x = arr[i], y = arr[5 - i];
        if (x === null) folga = y; else if (y === null) folga = x; else jogos.push([x, y]);
      }
      rodadas.push({ jogos, folga });
      arr.splice(1, 0, arr.pop());
    }
    return rodadas;
  };
  const final = divA.map((t, i) => [t, divB[i]]);
  const finalChaves = new Set(final.map(j => chave(j[0], j[1])));
  let melhor = null;
  for (let tentativa = 0; tentativa < 600; tentativa++) {
    const ra = turno(embaralha(divA)), rb = turno(embaralha(divB));
    const p1 = embaralha([0, 1, 2, 3, 4]), p2 = embaralha([0, 1, 2, 3, 4]), p3 = embaralha([0, 1, 2, 3, 4]);
    // Rodadas com folga: os dois times de folga (um de cada divisão) se enfrentam
    const usados = new Set();
    let ok = true;
    const rodadas = [];
    for (let k = 0; k < 5 && ok; k++) {
      const a1 = ra[k], b1 = rb[p1[k]];
      const a2 = ra[p2[k]], b2 = rb[p3[k]];
      const c1 = chave(a1.folga, b1.folga), c2 = chave(a2.folga, b2.folga);
      if (usados.has(c1) || usados.has(c2) || c1 === c2) { ok = false; break; }
      usados.add(c1); usados.add(c2);
      rodadas.push(a1.jogos.concat(b1.jogos, [[a1.folga, b1.folga]]));
      rodadas.push(a2.jogos.concat(b2.jogos, [[a2.folga, b2.folga]]));
    }
    if (!ok) continue;
    // Os 15 confrontos entre divisões que sobraram viram 3 rodadas completas
    const resto = [];
    divA.forEach(a => divB.forEach(b => { if (!usados.has(chave(a, b))) resto.push([a, b]); }));
    const cheias = decompoe2026_(resto, divA, divB);
    if (!cheias) continue;
    const todas = rodadas.concat(cheias);
    // Várias ordens das mesmas rodadas. Pontuação: quanto menor, melhor
    for (let ordem = 0; ordem < 60; ordem++) {
      const semanas = embaralha(todas.concat([final]));
      let pontos = 0, repetidos = 0;
      const ultimaVez = {};
      semanas.forEach((jogos, w) => jogos.forEach(([a, b]) => {
        const c = chave(a, b);
        const ano0 = historico[`${w + 1}|${c}`];
        if (ano0) { repetidos++; pontos += ano0 === ultimoAno ? 30 : ano0 === ultimoAno - 1 ? 15 : 8; }
        if (ultimaVez[c] !== undefined) {
          const gap = w - ultimaVez[c];
          if (gap === 1) pontos += 1000;
          else if (gap < 4) pontos += 60 / gap;
        }
        ultimaVez[c] = w;
      }));
      if (!melhor || pontos < melhor.pontos) melhor = { pontos, repetidos, semanas };
      if (melhor.pontos === 0) break;
    }
    if (melhor && melhor.pontos === 0) break;
  }
  if (!melhor || melhor.pontos >= 1000) return null;
  return melhor;
}

// 3 rodadas completas (5 jogos cada) com os confrontos que sobraram entre divisões
function decompoe2026_(pares, divA, divB) {
  const rodadas = [];
  let restantes = pares.slice();
  for (let r = 0; r < 3; r++) {
    const escolha = [];
    const usadosB = new Set();
    const busca = i => {
      if (i === divA.length) return true;
      const opcoes = restantes.filter(p => p[0] === divA[i] && !usadosB.has(p[1]));
      for (let k = 0; k < opcoes.length; k++) {
        escolha.push(opcoes[k]); usadosB.add(opcoes[k][1]);
        if (busca(i + 1)) return true;
        escolha.pop(); usadosB.delete(opcoes[k][1]);
      }
      return false;
    };
    if (!busca(0)) return null;
    rodadas.push(escolha.slice());
    const tirados = new Set(escolha.map(p => p.join('|')));
    restantes = restantes.filter(p => !tirados.has(p.join('|')));
  }
  return rodadas;
}

// =============================================================================
// CLASSIFICAÇÃO FINAL (coluna Standing da TEAM_HISTORY_RAW)
// -----------------------------------------------------------------------------
// Sai dos jogos decisivos gravados na GAME_FACTS_ALL:
//   Tapitas Bowl → 1º/2º · 3rd Place → 3º/4º · 5th Place → 5º/6º
//   7th Place (vencedor) → 7º · 8th Place (vencedor) → 8º
//   Unicórnio → 9º (vencedor) / 10º (perdedor)
// Escreve só nas linhas da temporada que já existem na TEAM_HISTORY_RAW e só
// onde a célula está vazia (nunca por cima de fórmula ou de valor seu). Na
// mão: preencheClassificacao(ano) por outra função, ex. function x() {
// preencheClassificacao(2026) }.
// =============================================================================
function temFinalImportada2026_(ano) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('GAME_FACTS_ALL');
  if (!sh || sh.getLastRow() < 2) return false;
  return sh.getRange(2, 1, sh.getLastRow() - 1, 10).getValues().some(r => parseInt(r[0]) === Number(ano) && String(r[9]).trim() === 'Tapitas Bowl');
}

function classificacaoFinal2026_(ano) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('GAME_FACTS_ALL');
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, 10).getValues().filter(r => parseInt(r[0]) === Number(ano));
  const lugar = { 'Tapitas Bowl': [1, 2], '3rd Place': [3, 4], '5th Place': [5, 6], '7th Place': [7, null], '8th Place': [8, null], 'Unicórnio': [9, 10] };
  const pos = {};
  rows.forEach(r => {
    const tipo = String(r[9]).trim(), time = String(r[2]).trim(), res = String(r[6]).trim();
    if (!lugar[tipo] || !time) return;
    const p = res === 'W' ? lugar[tipo][0] : res === 'L' ? lugar[tipo][1] : null;
    if (p) pos[time] = p;
  });
  return pos;
}

function preencheClassificacao(ano) {
  const r = preencheClassificacao2026_(Number(ano) || CONFIG_2026.YEAR);
  Logger.log(`[CLASSIFICAÇÃO] ${r.ok ? '✔' : '✖'} ${r.texto}`);
}

function preencheClassificacao2026_(ano) {
  const pos = classificacaoFinal2026_(ano);
  const times = Object.keys(pos);
  const usados = new Set(times.map(t => pos[t]));
  if (times.length !== 10 || usados.size !== 10) {
    return { ok: false, texto: `${ano}: só consegui a posição de ${times.length} time(s) pelos jogos decisivos (${times.map(t => `${pos[t]}º ${t}`).join(', ')}).` };
  }
  const lista = times.sort((a, b) => pos[a] - pos[b]).map(t => `${pos[t]}º ${t}`).join('\n');
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('TEAM_HISTORY_RAW');
  if (!sh) return { ok: false, texto: `aba TEAM_HISTORY_RAW não encontrada. Classificação de ${ano}:\n${lista}` };
  const range = sh.getDataRange();
  const values = range.getValues();
  const formulas = range.getFormulas();
  const header = values[0].map(h => String(h || '').trim().toLowerCase());
  const iS = header.indexOf('season'), iT = header.indexOf('team'), iP = header.indexOf('standing');
  if (iS < 0 || iT < 0 || iP < 0) return { ok: false, texto: `a TEAM_HISTORY_RAW precisa das colunas Season, Team e Standing. Classificação de ${ano}:\n${lista}` };
  const achados = new Set(), mudou = [], diferentes = [];
  values.forEach((r, i) => {
    if (i === 0 || parseInt(r[iS]) !== Number(ano)) return;
    const time = String(r[iT]).trim();
    if (!(time in pos)) return;
    achados.add(time);
    if (formulas[i][iP]) return;
    if (r[iP] === '' || r[iP] === null) { sh.getRange(i + 1, iP + 1).setValue(pos[time]); mudou.push(time); }
    else if (Number(r[iP]) !== pos[time]) diferentes.push(`${time} (planilha ${r[iP]}, jogos ${pos[time]})`);
  });
  const faltam = times.filter(t => !achados.has(t));
  if (faltam.length) return { ok: false, texto: `a TEAM_HISTORY_RAW não tem linha de ${ano} para: ${faltam.join(', ')}. Crie as linhas e rode de novo. Classificação:\n${lista}` };
  return { ok: true, texto: `${lista}${diferentes.length ? `\n\nJá estava diferente na planilha (não mexi): ${diferentes.join('; ')}` : ''}` };
}

// =============================================================================
// TAG_OK DA DRAFT_BOARD
// -----------------------------------------------------------------------------
// "sim" = o jogador terminou a temporada no elenco do time que o draftou (pode
// receber a tag no ano seguinte); "não" = não terminou. Pelo Sleeper (picks do
// draft e elencos no fim da temporada), sem comparar nomes. Só preenche células
// vazias: a "tag" que você escreve (tag do ano anterior) não muda. Sozinho
// quando a temporada acaba no Sleeper; na mão: preencheTagOk(ano) por outra
// função, ex. function x() { preencheTagOk(2025) }.
// =============================================================================
function preencheTagOk(ano) {
  const r = preencheTagOk2026_(Number(ano) || CONFIG_2026.YEAR);
  Logger.log(`[TAG_OK] ${r.ok ? '✔' : '✖'} ${r.texto}`);
}

// Preenche o Tag_Ok vazio de TODAS as temporadas da DRAFT_BOARD que já
// acabaram (rode uma vez, Executar). Células preenchidas não mudam.
//   - 2025 em diante: pelo Sleeper (exato).
//   - Até 2024 (NFL.com): pela última escalação de cada time na GAME_FACTS_ALL
//     (titulares e reservas do último jogo do time na temporada), comparando
//     o nome do jogador. É uma aproximação: confira os anos antigos.
function preencheTagOkHistorico() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('DRAFT_BOARD');
  if (!sh || sh.getLastRow() < 2) { Logger.log('[TAG_OK] ✖ aba DRAFT_BOARD vazia'); return; }
  const anos = Array.from(new Set(sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(r => parseInt(r[0])).filter(Boolean))).sort();
  anos.forEach(ano => {
    if (ano >= CONFIG_2026.YEAR) {
      const liga = fetchSleeper2026(`/league/${CONFIG_2026.SLEEPER_LEAGUE_ID}`) || {};
      if (ano > CONFIG_2026.YEAR || liga.status !== 'complete') { Logger.log(`[TAG_OK] ${ano}: temporada em andamento, fica para quando ela acabar.`); return; }
    }
    const r = ano >= DRAFT_PRIMEIRO_ANO_SLEEPER_2026 ? preencheTagOk2026_(ano) : preencheTagOkPelaPlanilha2026_(ano);
    Logger.log(`[TAG_OK] ${r.ok ? '✔' : '✖'} ${r.texto}`);
  });
}
const DRAFT_PRIMEIRO_ANO_SLEEPER_2026 = 2025;

// Anos do NFL.com: o jogador está na última escalação (S e B) do time que o
// draftou naquela temporada?
function preencheTagOkPelaPlanilha2026_(ano) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const gf = ss.getSheetByName('GAME_FACTS_ALL').getDataRange().getValues();
  const h = gf[0].map(x => String(x || '').trim());
  const iS = h.indexOf('Season'), iW = h.indexOf('Week'), iT = h.indexOf('Team');
  const cols = h.map((x, i) => (/^(S|B)\d+_Name$/.test(x) ? i : -1)).filter(i => i >= 0);
  const semana = v => Math.max(0, ...(String(v || '').match(/\d+/g) || []).map(Number));
  const ultimo = {};
  gf.slice(1).forEach(r => {
    if (parseInt(r[iS]) !== Number(ano)) return;
    const time = String(r[iT]).trim();
    const w = semana(r[iW]);
    if (!ultimo[time] || w > ultimo[time].w) ultimo[time] = { w, r };
  });
  if (!Object.keys(ultimo).length) return { ok: false, texto: `${ano}: não há jogos dessa temporada na GAME_FACTS_ALL` };
  const norm = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\b(jr|sr|ii|iii|iv|v)\b/g, '').replace(/[^a-z0-9]/g, '');
  const ultimaPalavra = v => norm(String(v || '').trim().split(/\s+/).pop());
  const elenco = {};
  Object.keys(ultimo).forEach(t => { elenco[t] = cols.map(i => String(ultimo[t].r[i] || '').trim()).filter(n => n && n !== '--empty--'); });

  const sh = ss.getSheetByName('DRAFT_BOARD');
  const values = sh.getDataRange().getValues();
  const header = values[0].map(x => String(x || '').trim());
  const dS = header.indexOf('Season'), dT = header.indexOf('Team'), dP = header.indexOf('Player'), dPos = header.indexOf('Position');
  let iTag = header.indexOf('Tag_Ok');
  if (dS < 0 || dT < 0 || dP < 0) return { ok: false, texto: 'a DRAFT_BOARD precisa das colunas Season, Team e Player' };
  if (iTag < 0) { iTag = header.length; sh.getRange(1, iTag + 1).setValue('Tag_Ok'); }
  let sim = 0, nao = 0, mantidas = 0, semTime = 0;
  values.forEach((r, i) => {
    if (i === 0 || parseInt(r[dS]) !== Number(ano)) return;
    if (String(r[iTag] == null ? '' : r[iTag]).trim()) { mantidas++; return; }
    const lista = elenco[String(r[dT]).trim()];
    if (!lista) { semTime++; return; }
    const jogador = String(r[dP]).trim();
    const def = String(dPos >= 0 ? r[dPos] : '').toUpperCase() === 'DEF';
    const ficou = lista.some(n => norm(n) === norm(jogador) || (def && ultimaPalavra(n) === ultimaPalavra(jogador)));
    sh.getRange(i + 1, iTag + 1).setValue(ficou ? 'sim' : 'não');
    if (ficou) sim++; else nao++;
  });
  return { ok: true, texto: `Tag_Ok de ${ano} (pela GAME_FACTS_ALL): ${sim} "sim", ${nao} "não"${mantidas ? `, ${mantidas} já preenchida(s) mantida(s)` : ''}${semTime ? `, ${semTime} de time sem jogos na planilha (ficaram vazias)` : ''}.` };
}

function preencheTagOk2026_(ano) {
  const leagueId = ligaDoSleeperPorAno2026_(ano);
  if (!leagueId) return { ok: false, texto: `não achei a liga de ${ano} no Sleeper` };
  const drafts = fetchSleeper2026(`/league/${leagueId}/drafts`) || [];
  const d = drafts.find(x => String(x.season) === String(ano)) || drafts[0];
  const picks = d ? fetchSleeper2026(`/draft/${d.draft_id}/picks`) : null;
  const rosters = fetchSleeper2026(`/league/${leagueId}/rosters`);
  if (!picks || !rosters) return { ok: false, texto: `não consegui ler o draft ou os elencos de ${ano} no Sleeper` };
  const elenco = {};
  rosters.forEach(r => { elenco[String(r.roster_id)] = new Set((r.players || []).map(String)); });
  const porPick = {};
  picks.forEach(p => { porPick[Number(p.pick_no)] = elenco[String(p.roster_id)] && elenco[String(p.roster_id)].has(String(p.player_id)) ? 'sim' : 'não'; });

  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('DRAFT_BOARD');
  if (!sh || sh.getLastRow() < 2) return { ok: false, texto: 'aba DRAFT_BOARD vazia' };
  const values = sh.getDataRange().getValues();
  const header = values[0].map(h => String(h || '').trim());
  const iS = header.indexOf('Season'), iP = header.indexOf('Pick');
  let iTag = header.indexOf('Tag_Ok');
  if (iS < 0 || iP < 0) return { ok: false, texto: 'a DRAFT_BOARD precisa das colunas Season e Pick' };
  if (iTag < 0) { iTag = header.length; sh.getRange(1, iTag + 1).setValue('Tag_Ok'); }
  let sim = 0, nao = 0, mantidas = 0;
  values.forEach((r, i) => {
    if (i === 0 || parseInt(r[iS]) !== Number(ano)) return;
    const atual = String(r[iTag] == null ? '' : r[iTag]).trim();
    if (atual) { mantidas++; return; }
    const v = porPick[Number(r[iP])];
    if (!v) return;
    sh.getRange(i + 1, iTag + 1).setValue(v);
    if (v === 'sim') sim++; else nao++;
  });
  return { ok: true, texto: `Tag_Ok de ${ano}: ${sim} "sim", ${nao} "não"${mantidas ? `, ${mantidas} já preenchida(s) mantida(s)` : ''}.` };
}

// =============================================================================
// DRAFT NA HORA EM QUE TERMINA
// -----------------------------------------------------------------------------
// Sem isso o draft só entraria na execução das 9h ou das 15h seguinte. Quando a
// automação vê um draft MARCADO (data e hora definidas no Sleeper) ou ROLANDO,
// ela cria um gatilho de uma vez só (acompanhaDraft) para a hora do início e,
// enquanto o draft não termina, confere de novo a cada 10 min. Quando termina:
// importa a DRAFT_BOARD, atualiza a _PLAYER_CACHE com os rookies e escreve o
// Draft Recap. Depois apaga o próprio gatilho. Desiste depois de 16 h rolando.
// Dica: marque a data e a hora do draft no Sleeper (Draft → Settings).
// =============================================================================
const DRAFT_ACOMPANHA_HANDLER = 'acompanhaDraft';
const DRAFT_ACOMPANHA_MS = 10 * 60 * 1000;

// O draft da temporada que está para começar (liga renovada) ou da atual
function draftDaVez2026_(liga) {
  const prox = proximaLigaSleeper2026_(liga);
  const alvo = prox || liga;
  const drafts = fetchSleeper2026(`/league/${alvo.id}/drafts`) || [];
  const d = drafts.find(x => String(x.season) === String(alvo.season)) || drafts[0];
  return d ? { liga: alvo, draft: d } : null;
}

function agendaAcompanhaDraft_(quando) {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === DRAFT_ACOMPANHA_HANDLER).forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger(DRAFT_ACOMPANHA_HANDLER).timeBased().at(new Date(quando)).create();
}

function agendaAcompanhamentoDoDraft_(liga) {
  const x = draftDaVez2026_(liga);
  if (!x || draftJaImportado2026_(x.liga.season)) return;
  const jaTem = ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === DRAFT_ACOMPANHA_HANDLER);
  if (jaTem) return;
  const inicio = Number(x.draft.start_time) || 0;
  if (x.draft.status === 'drafting' || x.draft.status === 'paused') {
    agendaAcompanhaDraft_(Date.now() + DRAFT_ACOMPANHA_MS);
    Logger.log(`[DRAFT] Draft de ${x.liga.season} rolando: confiro de novo a cada 10 min.`);
  } else if (inicio > Date.now() && inicio - Date.now() < 7 * 24 * 3600 * 1000) {
    agendaAcompanhaDraft_(inicio + 30 * 60 * 1000);
    Logger.log(`[DRAFT] Draft de ${x.liga.season} marcado para ${Utilities.formatDate(new Date(inicio), 'America/Sao_Paulo', 'dd/MM HH:mm')}: começo a conferir meia hora depois.`);
  }
}

// Gatilho de uma vez só (criado acima). Não precisa rodar na mão.
function acompanhaDraft() {
  const props = PropertiesService.getScriptProperties();
  const liga = ligaAtualSleeper2026_();
  const x = draftDaVez2026_(liga);
  if (!x || draftJaImportado2026_(x.liga.season)) { agendaLimpa2026_(); return; }
  if (x.draft.status === 'complete') {
    agendaLimpa2026_();
    // A liga nova já vale (o draft aconteceu): esquece a liga guardada
    props.deleteProperty(PROP_LIGA_SLEEPER_2026);
    LIGA_ATUAL_MEMO_2026_ = null;
    Logger.log(`[DRAFT] O draft de ${x.liga.season} terminou: importando agora.`);
    tarefasDaTemporada2026_();
    return;
  }
  const desde = Number(props.getProperty('DRAFT_ACOMPANHA_DESDE') || 0) || Date.now();
  props.setProperty('DRAFT_ACOMPANHA_DESDE', String(desde));
  if (Date.now() - desde > 16 * 3600 * 1000) {
    agendaLimpa2026_();
    Logger.log('[DRAFT] Draft rolando há mais de 16 h: paro de conferir a cada 10 min (a automação das 9h/15h continua).');
    return;
  }
  agendaAcompanhaDraft_(Date.now() + DRAFT_ACOMPANHA_MS);
}

function agendaLimpa2026_() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === DRAFT_ACOMPANHA_HANDLER).forEach(t => ScriptApp.deleteTrigger(t));
  PropertiesService.getScriptProperties().deleteProperty('DRAFT_ACOMPANHA_DESDE');
}

function draftJaImportado2026_(ano) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('DRAFT_BOARD');
  if (!sh || sh.getLastRow() < 2) return false;
  return sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().some(r => parseInt(r[0]) === Number(ano));
}

// Para conferir (Executar): mostra no log a temporada e a liga que estão valendo
function mostraLigaAtual() {
  PropertiesService.getScriptProperties().deleteProperty(PROP_LIGA_SLEEPER_2026);
  LIGA_ATUAL_MEMO_2026_ = null;
  const l = ligaAtualSleeper2026_();
  const prox = proximaLigaSleeper2026_(l);
  Logger.log(`[LIGA] Valendo: temporada ${l.season}, liga ${l.id}.` +
    (prox ? ` Já existe a liga de ${prox.season} (${prox.id}, status ${prox.status}): ela passa a valer quando o draft começar.` : ` Ainda não existe liga de ${l.season + 1} no Sleeper.`));
}

const SLEEPER_TEAM_MAP_2026 = {
  1: 'Peytao da Massa',
  2: 'Ocupa e Resiste',
  3: 'Patrolao Squad',
  4: 'Howmuch',
  5: 'Rincao Settlers',
  6: 'H-Lera do Mahl',
  7: 'Pequers Verde',
  8: 'I am Megatron',
  9: 'OldBrady',
  10: 'Moneyball'
};

const ROSTER_RULE_2026 = { qb: 2, rb: 2, wr: 2, te: 1, flex: 3, k: 1, def: 1 };

// =============================================================================
// QUAL SEMANA IMPORTAR
// -----------------------------------------------------------------------------
// Última semana da NFL que JÁ TERMINOU, pelo calendário (não pelo Sleeper, que
// já mostra a semana seguinte na madrugada de terça).
// - A temporada começa na quinta depois do Labor Day (1ª segunda de setembro).
// - A semana N começa na quarta anterior e termina na terça seguinte às
//   06:00 UTC (03:00 em Brasília), depois do Monday Night.
// Exemplo 2026: até 03:00 de terça 06/10 → 3; a partir daí → 4.
// =============================================================================
function ultimaSemanaEncerrada2026_(agora) {
  const DIA = 24 * 3600 * 1000, HORA = 3600 * 1000, SEMANA = 7 * DIA;
  const ano = CONFIG_2026.YEAR;
  const primeiroSetembro = new Date(Date.UTC(ano, 8, 1));
  const laborDay = 1 + ((8 - primeiroSetembro.getUTCDay()) % 7);   // 1ª segunda de setembro
  const inicioSemana1 = Date.UTC(ano, 8, laborDay + 2, 9, 0, 0);   // quarta antes do kickoff
  const fimSemana1 = inicioSemana1 + 6 * DIA - 3 * HORA;           // terça 06:00 UTC
  if (agora < fimSemana1) return 0;
  return Math.floor((agora - fimSemana1) / SEMANA) + 1;
}

// Algum time pontuou? (evita gravar uma semana que ainda não aconteceu)
function semanaTemPontos2026_(finalMatchups) {
  return Object.values(finalMatchups).some(m => (m.teamA.pf || 0) > 0 || (m.teamB.pf || 0) > 0);
}

// =============================================================================
// NOMES DOS JOGADORES
// -----------------------------------------------------------------------------
// A GAME_FACTS_ALL grava o NOME COMPLETO do jogador, exatamente como está na
// _PLAYER_CACHE (coluna full_name) — ex.: "Russell Wilson" e "Roman Wilson"
// ficam separados. Defesas continuam pelo apelido ("Broncos"). O site abrevia
// ("R. Wilson") só na hora de exibir, onde o espaço é curto.
// =============================================================================

// Retorna true se uma semana nova foi gravada; false em qualquer outro caso.
function executaAutomacaoSemanal2026() {
  Logger.log(`[IMPORTAÇÃO] Verificando se há semana encerrada para importar (${CONFIG_2026.YEAR})...`);

  // Antes da semana 1 (quarta depois do Labor Day) não há semana para importar
  const hoje = new Date();
  const ano = CONFIG_2026.YEAR;
  const primeiroSetembro = new Date(ano, 8, 1);
  const dataInicioTemporada = new Date(ano, 8, 1 + ((8 - primeiroSetembro.getDay()) % 7) + 2);

  if (hoje < dataInicioTemporada) {
    Logger.log(`[TRAVA CALENDÁRIO] Hoje é ${hoje.toLocaleDateString('pt-BR')}. A automação está suspensa até ${dataInicioTemporada.toLocaleDateString('pt-BR')} (Offseason/Pré-temporada).`);
    return false;
  }

  // Trava: se o script já estiver rodando (duas execuções ao mesmo tempo), sai
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) {
    Logger.log('[IMPORTAÇÃO] Outra execução do script está em andamento. Esta foi cancelada para não gravar a semana duas vezes.');
    return false;
  }

  try {
    // Importa a última semana ENCERRADA, não a semana atual do Sleeper
    const currentWeek = ultimaSemanaEncerrada2026_(Date.now());
    const estadoSleeper = fetchSleeper2026('/state/nfl');
    Logger.log(`[IMPORTAÇÃO] Última semana encerrada pelo calendário: Semana ${currentWeek}` +
      (estadoSleeper && estadoSleeper.week ? ` (o Sleeper está mostrando a Semana ${estadoSleeper.week}, que é a semana em andamento ou a próxima)` : ''));

    if (currentWeek < 1 || currentWeek > CONFIG_2026.TOTAL_WEEKS) {
      Logger.log(`[IMPORTAÇÃO] Nenhuma semana a importar (resultado do calendário: ${currentWeek}; a temporada tem ${CONFIG_2026.TOTAL_WEEKS} semanas).`);
      return false;
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const gamesSheet = ss.getSheetByName("GAME_FACTS_ALL");
    if (!gamesSheet) {
      Logger.log('[ERRO] Aba GAME_FACTS_ALL não encontrada.');
      return false;
    }

    // Verifica se já existe linha completa (com PF) para essa semana — se sim, aborta
    if (checkWeekAlreadyImported(gamesSheet, CONFIG_2026.YEAR, currentWeek)) {
      Logger.log(`[IMPORTAÇÃO] A Semana ${currentWeek} de ${CONFIG_2026.YEAR} já está na GAME_FACTS_ALL. Nada a fazer — a próxima semana só termina na madrugada de terça (03:00).`);
      return false;
    }

    const playerDict = getPlayerDict2026();
    // Jogador novo no Sleeper (rookie, contratado) que ainda não está na
    // _PLAYER_CACHE: atualiza a aba antes de gravar, para não sair "ID:1234"
    const daSemana = fetchSleeper2026(`/league/${CONFIG_2026.SLEEPER_LEAGUE_ID}/matchups/${currentWeek}`) || [];
    garanteJogadoresNoCache2026_(daSemana.reduce((ids, m) => ids.concat(m.players || []), []), playerDict);

    // A semana só entra quando o placar é final (AutoSub incluído). Ver
    // semanaProntaParaImportar2026_ logo abaixo desta função.
    const prontidao = semanaProntaParaImportar2026_(currentWeek, playerDict);
    if (!prontidao.pronta) {
      Logger.log(`[IMPORTAÇÃO] Semana ${currentWeek} ainda NÃO importada: ${prontidao.motivo}. A automação confere de novo a cada 20 min.`);
      return false;
    }
    Logger.log(`[IMPORTAÇÃO] Semana ${currentWeek} pronta: ${prontidao.motivo}.`);

    Logger.log(`[IMPORTAÇÃO] Semana ${currentWeek} ainda não está na planilha. Buscando confrontos no Sleeper...`);
    const finalMatchups = scrapeSleeperWeekData2026(currentWeek, playerDict, null, prontidao.trocas);
    Logger.log(`[IMPORTAÇÃO] ${Object.keys(finalMatchups).length} confrontos encontrados no Sleeper.`);

    if (Object.keys(finalMatchups).length === 0) {
      Logger.log(`[IMPORTAÇÃO] O Sleeper não devolveu confrontos para a Semana ${currentWeek}. Nada foi gravado.`);
      return false;
    }

    // Nunca grava uma semana zerada
    if (!semanaTemPontos2026_(finalMatchups)) {
      Logger.log(`[IMPORTAÇÃO] A Semana ${currentWeek} veio com todos os times zerados no Sleeper. Nada foi gravado (proteção contra semana zerada).`);
      return false;
    }

    const historicalRecords = fetchHistoricalRecordsFromSheet2026(gamesSheet);
    const seasonRecords = {};

    const rowsToWrite = [];
    Object.keys(finalMatchups).forEach(key => {
      const match = finalMatchups[key];

      [match.teamA, match.teamB].forEach(t => {
        if (!seasonRecords[t.teamName]) {
          let hist = historicalRecords[t.teamName] || { regNum: 0, totNum: 0 };
          seasonRecords[t.teamName] = { regStreakNum: hist.regNum, totStreakNum: hist.totNum };
        }
      });

      // Jogo que não vale (ex.: o que o Sleeper inventa na consolação) não
      // é gravado nem mexe nas sequências
      const rotulo = rotuloDoJogo2026_(currentWeek, match);
      if (!rotulo) return;
      const gameStage = rotulo.gameStage;
      const gameType = rotulo.gameType;

      updateLiveRecords2026(match.teamA, match.teamB, seasonRecords, currentWeek);

      const weekLabel = `'${currentWeek}`;
      rowsToWrite.push(buildHorizontalRow2026(CONFIG_2026.YEAR, weekLabel, match.teamA, match.teamB, gameStage, gameType, seasonRecords));
      rowsToWrite.push(buildHorizontalRow2026(CONFIG_2026.YEAR, weekLabel, match.teamB, match.teamA, gameStage, gameType, seasonRecords));
    });

    // Deleta linhas incompletas dessa semana antes de escrever os dados reais
    const apagadas = deleteIncompleteWeekRows(gamesSheet, CONFIG_2026.YEAR, currentWeek);
    if (apagadas) Logger.log(`[IMPORTAÇÃO] ${apagadas} linha(s) incompleta(s) da Semana ${currentWeek} apagada(s) antes de gravar.`);

    if (rowsToWrite.length > 0) {
      const lastRow = gamesSheet.getLastRow();
      gamesSheet.getRange(lastRow + 1, 1, rowsToWrite.length, rowsToWrite[0].length).setValues(rowsToWrite);
      Logger.log(`[IMPORTAÇÃO] ✔ SUCESSO: Semana ${currentWeek} de ${CONFIG_2026.YEAR} gravada (${rowsToWrite.length} linhas, ${rowsToWrite.length / 2} confrontos) no fim da GAME_FACTS_ALL.`);
      registraEventoSleeper2026_(currentWeek, `importada: ${prontidao.motivo}`);
      delete SEMANA_IMPORTADA_2026_[CONFIG_2026.YEAR];
      Object.keys(PLANOS_CONSOLACAO_2026_).forEach(k => delete PLANOS_CONSOLACAO_2026_[k]);
      if (prontidao.aviso) avisaImportacao2026_(`Tapitas: semana ${currentWeek} importada sem confirmar AutoSub`, prontidao.aviso);
      return true;
    }
    Logger.log('[IMPORTAÇÃO] Nenhuma linha montada para gravar.');
    return false;
  } catch (err) {
    Logger.log(`[IMPORTAÇÃO] ✖ Erro: ${err && err.message ? err.message : err}`);
    return false;
  } finally {
    lock.releaseLock();
  }
}

// =============================================================================
// PLACAR FINAL E AUTOSUB
// -----------------------------------------------------------------------------
// O AutoSub do Sleeper troca o titular que não jogou pelo reserva escolhido
// pelo GM, mas o Sleeper só aplica a troca quando FECHA a semana (horas depois
// do Monday Night), e a API pública não informa antes qual reserva foi marcado.
// Por isso a semana só é importada quando uma destas vale:
//   1. o Sleeper já fechou a semana (league.settings.last_scored_leg >= semana):
//      as trocas já estão aplicadas;
//   2. nenhum titular deixou de jogar (a maioria das semanas): o placar já é
//      final;
//   3. todo titular que não jogou está na aba AUTOSUB (preenchida por você no
//      app, na segunda à noite): a troca é aplicada aqui, com os pontos que o
//      Sleeper deu ao reserva. "nenhum" em Entra = o GM não marcou reserva.
// Senão, espera (a automação de IA chama a rotina de novo a cada 20 min). Se
// passar de IMPORTACAO_LIMITE_* sem fechar, importa assim mesmo e manda e-mail.
// Cada fechamento de semana pelo Sleeper fica anotado na aba _SLEEPER_LOG.
// =============================================================================
const ABA_AUTOSUB_2026 = 'AUTOSUB';
const ABA_SLEEPER_LOG_2026 = '_SLEEPER_LOG';
const IMPORTACAO_LIMITE_DIA_2026 = 3;   // quarta (1 = segunda ... 7 = domingo)
const IMPORTACAO_LIMITE_HORA_2026 = 9;  // 9h de Brasília

const normNome2026_ = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
// "Tee Higgins", "T. Higgins" e "T Higgins" casam entre si
function mesmoNome2026_(a, b) {
  if (normNome2026_(a) === normNome2026_(b)) return true;
  const curto = v => { const p = String(v || '').trim().split(/\s+/); return p.length < 2 ? normNome2026_(v) : normNome2026_(p[0]).charAt(0) + normNome2026_(p.slice(1).join('')); };
  return curto(a) === curto(b);
}

// Na coluna Time da aba AUTOSUB vale o nome completo ou a sigla do site
const SIGLAS_TIMES_2026 = {
  'HOW': 'Howmuch', 'MEG': 'I am Megatron', 'MON': 'Moneyball', 'O&R': 'Ocupa e Resiste', 'OR': 'Ocupa e Resiste',
  'OLD': 'OldBrady', 'PAT': 'Patrolao Squad', 'PEQ': 'Pequers Verde', 'PEY': 'Peytao da Massa',
  'SET': 'Rincao Settlers', 'HLE': 'H-Lera do Mahl',
};
function mesmoTime2026_(celula, time) {
  const v = String(celula || '').trim();
  const nome = SIGLAS_TIMES_2026[v.toUpperCase()] || v;
  return normNome2026_(nome) === normNome2026_(time);
}

// Cria a aba AUTOSUB (rode uma vez; se ela já existe, não faz nada)
function criaAbaAutoSub() {
  leAbaAutoSub2026_(CONFIG_2026.YEAR, 0);
  Logger.log(`[AUTOSUB] Aba ${ABA_AUTOSUB_2026} pronta. Preencha só quando um titular não jogar: Season, Week, Time (nome ou sigla: MON, PEY, O&R...), Sai, Entra ("nenhum" se o GM não marcou reserva).`);
}

function semanaProntaParaImportar2026_(week, playerDict) {
  const liga = fetchSleeper2026(`/league/${CONFIG_2026.SLEEPER_LEAGUE_ID}`);
  const fechada = Number(liga && liga.settings && liga.settings.last_scored_leg);
  if (fechada >= week) {
    registraEventoSleeper2026_(week, `Sleeper fechou a semana (last_scored_leg = ${fechada})`);
    return { pronta: true, trocas: {}, motivo: 'o Sleeper já fechou a semana (AutoSubs aplicados)' };
  }

  const plano = week > CONFIG_2026.LAST_REG_SEASON_WEEK ? planoConsolacao2026_(week) : null;
  if (plano && plano.erro) return { pronta: false, trocas: {}, motivo: `não consegui montar os jogos da consolação (${plano.erro})` };
  // Só contam os times que têm jogo gravado nesta semana: nos playoffs, quem
  // está de folga ou já terminou a temporada não segura a importação
  const todos = fetchSleeper2026(`/league/${CONFIG_2026.SLEEPER_LEAGUE_ID}/matchups/${week}`) || [];
  const contam = rostersComJogo2026_(todos, plano, week);
  const matchups = todos.filter(m => contam.has(String(m.roster_id)));
  const stats = fetchSleeper2026(`/stats/nfl/regular/${CONFIG_2026.YEAR}/${week}`);
  if (!stats) return limiteOuEspera2026_({ pronta: false, trocas: {}, motivo: 'não consegui ler as estatísticas da semana no Sleeper' });
  // Defesa (id = sigla do time) sempre conta como "jogou"
  const jogou = pid => !/^\d+$/.test(String(pid)) || Boolean(stats[pid] && (Number(stats[pid].gp) > 0 || Number(stats[pid].gms_active) > 0));
  const nome = pid => (playerDict[pid] && (playerDict[pid].fullName || playerDict[pid].name)) || `ID:${pid}`;
  const anotadas = leAbaAutoSub2026_(CONFIG_2026.YEAR, week);
  const trocas = {}, pendentes = [], aplicadas = [];

  matchups.forEach(m => {
    const time = SLEEPER_TEAM_MAP_2026[m.roster_id] || `Team_${m.roster_id}`;
    const titulares = m.starters || [];
    titulares.forEach((pid, idx) => {
      if (!pid || pid === '0' || jogou(pid)) return;
      const sai = nome(pid);
      const linha = anotadas.find(a => mesmoTime2026_(a.time, time) && mesmoNome2026_(a.sai, sai));
      if (!linha) { pendentes.push(`${time}: ${sai} não jogou`); return; }
      if (/^(nenhum|nenhuma|nao|não|-|—)$/i.test(String(linha.entra).trim())) { aplicadas.push(`${time}: ${sai} sem reserva`); return; }
      const entraId = (m.players || []).find(p => titulares.indexOf(p) < 0 && mesmoNome2026_(linha.entra, nome(p)));
      if (!entraId) { pendentes.push(`${time}: reserva "${linha.entra}" (da aba AUTOSUB) não está no banco`); return; }
      if (!jogou(entraId)) { pendentes.push(`${time}: reserva ${nome(entraId)} também não jogou`); return; }
      (trocas[m.roster_id] = trocas[m.roster_id] || []).push({ idx, saiId: pid, entraId });
      aplicadas.push(`${time}: ${sai} → ${nome(entraId)}`);
    });
  });

  if (pendentes.length) {
    return limiteOuEspera2026_({ pronta: false, trocas, motivo: `o Sleeper ainda não fechou a semana e há titular(es) que não jogaram sem AutoSub anotado na aba ${ABA_AUTOSUB_2026} (${pendentes.join('; ')})` });
  }
  return { pronta: true, trocas, motivo: aplicadas.length ? `AutoSub pela aba ${ABA_AUTOSUB_2026}: ${aplicadas.join('; ')}` : 'todos os titulares jogaram (placar já é final)' };
}

// Passou do limite: importa como está (avisando); senão, espera
function limiteOuEspera2026_(r) {
  const agora = new Date();
  const dia = Number(Utilities.formatDate(agora, 'America/Sao_Paulo', 'u'));
  const hora = Number(Utilities.formatDate(agora, 'America/Sao_Paulo', 'H'));
  const passou = dia > IMPORTACAO_LIMITE_DIA_2026 || (dia === IMPORTACAO_LIMITE_DIA_2026 && hora >= IMPORTACAO_LIMITE_HORA_2026);
  if (dia >= 2 && passou) {
    return { pronta: true, trocas: r.trocas, motivo: `limite de espera atingido; importado como está (${r.motivo})`,
      aviso: `A semana foi importada sem a confirmação do Sleeper: ${r.motivo}.\n\nQuando o Sleeper fechar a semana, a conferência das 9h/15h corrige o placar sozinha se ele mudar.` };
  }
  return r;
}

function leAbaAutoSub2026_(year, week) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(ABA_AUTOSUB_2026);
  if (!sh) {
    sh = ss.insertSheet(ABA_AUTOSUB_2026);
    sh.getRange(1, 1, 1, 5).setValues([['Season', 'Week', 'Time', 'Sai', 'Entra']]).setFontWeight('bold');
    sh.setFrozenRows(1);
    return [];
  }
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues()
    .filter(r => parseInt(r[0]) === Number(year) && parseInt(String(r[1]).replace(/[^0-9]/g, '')) === Number(week) && String(r[2]).trim() && String(r[3]).trim())
    .map(r => ({ time: String(r[2]).trim(), sai: String(r[3]).trim(), entra: String(r[4]).trim() }));
}

// Uma linha por evento (só a 1ª vez de cada um), para sabermos a que horas
// o Sleeper costuma fechar a semana
function registraEventoSleeper2026_(week, evento) {
  const props = PropertiesService.getScriptProperties();
  const chave = `SLEEPER_EVT_${CONFIG_2026.YEAR}_${week}_${evento.replace(/[^a-z]/gi, '').slice(0, 40)}`;
  if (props.getProperty(chave)) return;
  props.setProperty(chave, '1');
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(ABA_SLEEPER_LOG_2026);
  if (!sh) { sh = ss.insertSheet(ABA_SLEEPER_LOG_2026); sh.appendRow(['Quando (Brasília)', 'Season', 'Week', 'Evento']); }
  sh.appendRow([Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm'), CONFIG_2026.YEAR, week, evento]);
  Logger.log(`[IMPORTAÇÃO] ${evento}.`);
}

function avisaImportacao2026_(assunto, texto) {
  try { MailApp.sendEmail(Session.getEffectiveUser().getEmail(), assunto, texto); } catch (e) { Logger.log(`[IMPORTAÇÃO] Não consegui mandar o e-mail: ${e}`); }
}

// =============================================================================
// CORREÇÃO ÚNICA — ORDEM DOS TITULARES DAS SEMANAS JÁ IMPORTADAS
// -----------------------------------------------------------------------------
// Até a correção do scrapeSleeperWeekData2026, os titulares eram gravados pela
// ordem do elenco e não pela vaga escalada (ex.: um WR1 aparecia no FLEX).
// Rode UMA VEZ cada função (Executar):
//   corrigeOrdemTitulares2026  → temporada 2026
//   corrigeOrdemTitulares2025  → temporada 2025
// Ela só REORDENA os titulares que já estão na planilha (colunas S1..S13 e
// OS1..OS13), seguindo a ordem das vagas no Sleeper. Nomes e pontos continuam
// os mesmos, só mudam de coluna; placar, resultado e o resto não são tocados.
// =============================================================================
function corrigeOrdemTitulares2026() {
  corrigeOrdemTitulares_(2026, CONFIG_2026.SLEEPER_LEAGUE_ID)
}

function corrigeOrdemTitulares2025() {
  // Liga de 2025 no Sleeper (mesmos times com os mesmos números de roster)
  corrigeOrdemTitulares_(2025, '1249936175641149440')
}

function corrigeOrdemTitulares_(year, leagueId) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('GAME_FACTS_ALL');
  const values = sheet.getDataRange().getValues();
  const header = values[0].map(h => String(h).trim());
  const col = name => header.indexOf(name);
  const iSeason = col('Season'), iWeek = col('Week'), iTeam = col('Team'), iOpp = col('Opponent');
  const playerDict = getPlayerDict2026();
  const weeksCache = {};
  const norm = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  // "Roman Wilson" e "R. Wilson" → "rwilson" (casa nome completo com abreviado)
  const shortKey = v => {
    const parts = String(v || '').trim().split(/\s+/);
    return parts.length < 2 ? norm(v) : norm(parts[0]).charAt(0) + norm(parts.slice(1).join(''));
  };
  let fixedRows = 0;

  // Reordena um bloco (S ou OS): a ordem vem do Sleeper; nome e pontos vêm da planilha
  const reorder = (row, prefix, sleeperStarters) => {
    const c0 = col(`${prefix}1_Name`);
    if (c0 === -1) return false;
    const current = [];
    for (let i = 0; i < 13; i++) {
      const name = String(row[c0 + i * 2] || '').trim();
      if (name && name !== '--empty--') current.push({ name, pts: row[c0 + i * 2 + 1] });
    }
    const pool = current.slice();
    const ordered = sleeperStarters.map(p => {
      if (!p || p.name === '--empty--') return null;
      let k = pool.findIndex(x => x.name === p.name);
      if (k === -1) k = pool.findIndex(x => norm(x.name) === norm(p.name));
      if (k === -1) k = pool.findIndex(x => shortKey(x.name) === shortKey(p.name));
      return k === -1 ? undefined : pool.splice(k, 1)[0];
    });
    // Quem não casou pelo nome ocupa as vagas que sobraram, na ordem antiga
    const filled = ordered.map(x => (x === undefined ? pool.shift() || null : x));
    pool.forEach(x => filled.push(x));
    const out = [];
    for (let i = 0; i < 13; i++) {
      const x = filled[i];
      out.push(x ? x.name : '', x ? x.pts : '');
    }
    const before = [];
    for (let i = 0; i < 26; i++) before.push(row[c0 + i]);
    if (before.join('|') === out.join('|')) return false;
    sheet.getRange(row.__r + 1, c0 + 1, 1, 26).setValues([out]);
    return true;
  };

  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    row.__r = r;
    if (Number(row[iSeason]) !== year) continue;
    const week = parseInt(String(row[iWeek]), 10);
    if (!week) continue;
    if (!weeksCache[week]) weeksCache[week] = scrapeSleeperWeekData2026(week, playerDict, leagueId);
    const team = String(row[iTeam]).trim();
    const opp = String(row[iOpp]).trim();
    const match = Object.values(weeksCache[week]).find(m => [m.teamA.teamName, m.teamB.teamName].includes(team) && [m.teamA.teamName, m.teamB.teamName].includes(opp));
    if (!match) continue;
    const main = match.teamA.teamName === team ? match.teamA : match.teamB;
    const other = match.teamA.teamName === team ? match.teamB : match.teamA;
    const a = reorder(row, 'S', main.starters);
    const b = reorder(row, 'OS', other.starters);
    if (a || b) fixedRows++;
  }
  Logger.log(`[CORREÇÃO] Ordem dos titulares ajustada em ${fixedRows} linhas de ${year}.`);
}

// =============================================================================
// FUNÇÕES AUXILIARES E INTEGRAÇÃO SLEEPER
// =============================================================================

// =============================================================================
// HEAD-TO-HEAD POR PARTIDA — GAME_FACTS_ALL
// -----------------------------------------------------------------------------
// Preenche as quatro colunas H2H da GAME_FACTS_ALL:
//   H2H_A            = vitórias históricas de Team contra Opponent
//   H2H_B            = vitórias históricas de Opponent contra Team
//   H2H_Streak_A     = sequência H2H atual de Team contra Opponent
//   H2H_Streak_B     = sequência H2H atual de Opponent contra Team
//
// O cálculo é feito cronologicamente e considera a partida da própria linha.
// Como cada partida existe duas vezes na GAME_FACTS_ALL (A x B e B x A),
// os jogos são deduplicados antes do cálculo.
// =============================================================================
function updateH2HColumns2026() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('GAME_FACTS_ALL');
  if (!sheet || sheet.getLastRow() <= 1) return;

  const range = sheet.getDataRange();
  const values = range.getValues();
  if (values.length <= 1) return;

  const headers = values[0].map(h => String(h || '').trim());
  const findCol = (name) => headers.findIndex(h => h.toLowerCase() === name.toLowerCase());

  const colSeason = findCol('Season');
  const colWeek = findCol('Week');
  const colTeam = findCol('Team');
  const colOpponent = findCol('Opponent');
  const colResult = findCol('Result');
  const colH2HA = findCol('H2H_A');
  const colH2HB = findCol('H2H_B');
  const colH2HStreakA = findCol('H2H_Streak_A');
  const colH2HStreakB = findCol('H2H_Streak_B');

  const required = [
    colSeason, colWeek, colTeam, colOpponent, colResult,
    colH2HA, colH2HB, colH2HStreakA, colH2HStreakB
  ];

  if (required.some(i => i === -1)) {
    Logger.log('[ERRO H2H] Não encontrei todas as colunas necessárias na GAME_FACTS_ALL.');
    return;
  }

  const parseWeekH2H = (value) => {
    const match = String(value || '').match(/\d+/);
    return match ? Number(match[0]) : NaN;
  };

  const gamesByKey = new Map();

  // Cada jogo aparece duas vezes. Guarda apenas uma representação do confronto.
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    const season = Number(String(row[colSeason] || '').replace(/[^0-9]/g, ''));
    const week = parseWeekH2H(row[colWeek]);
    const team = String(row[colTeam] || '').trim();
    const opponent = String(row[colOpponent] || '').trim();
    const result = String(row[colResult] || '').trim().toUpperCase();

    if (!team || !opponent || !Number.isFinite(season) || !Number.isFinite(week)) continue;
    if (!['W', 'L', 'T'].includes(result)) continue;

    const pair = [team, opponent].sort((a, b) => a.localeCompare(b));
    const gameKey = `${season}|||${week}|||${pair[0]}|||${pair[1]}`;

    // Prefere a primeira linha encontrada. As duas linhas espelhadas representam
    // o mesmo jogo e têm resultados opostos, então não devem ser contadas duas vezes.
    if (!gamesByKey.has(gameKey)) {
      const winner = result === 'W' ? team : result === 'L' ? opponent : 'Tie';
      gamesByKey.set(gameKey, {
        key: gameKey,
        season,
        week,
        teamA: pair[0],
        teamB: pair[1],
        winner
      });
    }
  }

  const games = Array.from(gamesByKey.values()).sort((a, b) => {
    if (a.season !== b.season) return a.season - b.season;
    if (a.week !== b.week) return a.week - b.week;
    return a.key.localeCompare(b.key);
  });

  // Para cada par de times, mantém o histórico acumulado até cada jogo.
  const pairStates = new Map();
  const statsByGameKey = new Map();

  games.forEach(game => {
    const pairKey = `${game.teamA}|||${game.teamB}`;
    let state = pairStates.get(pairKey);

    if (!state) {
      state = {
        winsA: 0,
        winsB: 0,
        streakWinner: null,
        streakCount: 0
      };
      pairStates.set(pairKey, state);
    }

    if (game.winner === game.teamA) {
      state.winsA++;
      if (state.streakWinner === game.teamA) state.streakCount++;
      else {
        state.streakWinner = game.teamA;
        state.streakCount = 1;
      }
    } else if (game.winner === game.teamB) {
      state.winsB++;
      if (state.streakWinner === game.teamB) state.streakCount++;
      else {
        state.streakWinner = game.teamB;
        state.streakCount = 1;
      }
    } else {
      state.streakWinner = 'Tie';
      state.streakCount = 1;
    }

    let streakA = 'T1';
    let streakB = 'T1';

    if (state.streakWinner === game.teamA) {
      streakA = `W${state.streakCount}`;
      streakB = `L${state.streakCount}`;
    } else if (state.streakWinner === game.teamB) {
      streakA = `L${state.streakCount}`;
      streakB = `W${state.streakCount}`;
    }

    statsByGameKey.set(game.key, {
      winsA: state.winsA,
      winsB: state.winsB,
      streakA: streakA,
      streakB: streakB
    });
  });

  const outputA = [];
  const outputB = [];
  const outputStreakA = [];
  const outputStreakB = [];

  // Calcula novamente a chave de cada linha para aplicar o estado histórico
  // correspondente àquela partida, respeitando Team/Opponent da própria linha.
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    const season = Number(String(row[colSeason] || '').replace(/[^0-9]/g, ''));
    const week = parseWeekH2H(row[colWeek]);
    const team = String(row[colTeam] || '').trim();
    const opponent = String(row[colOpponent] || '').trim();

    if (!team || !opponent || !Number.isFinite(season) || !Number.isFinite(week)) {
      outputA.push(['']);
      outputB.push(['']);
      outputStreakA.push(['']);
      outputStreakB.push(['']);
      continue;
    }

    const pair = [team, opponent].sort((a, b) => a.localeCompare(b));
    const gameKey = `${season}|||${week}|||${pair[0]}|||${pair[1]}`;
    const stats = statsByGameKey.get(gameKey);

    if (!stats) {
      outputA.push(['']);
      outputB.push(['']);
      outputStreakA.push(['']);
      outputStreakB.push(['']);
      continue;
    }

    const teamIsA = team === pair[0];

    outputA.push([teamIsA ? stats.winsA : stats.winsB]);
    outputB.push([teamIsA ? stats.winsB : stats.winsA]);
    outputStreakA.push([teamIsA ? stats.streakA : stats.streakB]);
    outputStreakB.push([teamIsA ? stats.streakB : stats.streakA]);
  }

  sheet.getRange(2, colH2HA + 1, outputA.length, 1).setValues(outputA);
  sheet.getRange(2, colH2HB + 1, outputB.length, 1).setValues(outputB);
  sheet.getRange(2, colH2HStreakA + 1, outputStreakA.length, 1).setValues(outputStreakA);
  sheet.getRange(2, colH2HStreakB + 1, outputStreakB.length, 1).setValues(outputStreakB);

  Logger.log(`[H2H] ${games.length} confrontos únicos processados e quatro colunas H2H atualizadas.`);
}


function fetchSleeper2026(endpoint) {
  const base = 'https://api.sleeper.app/v1';
  const response = UrlFetchApp.fetch(base + endpoint, { muteHttpExceptions: true });
  if (response.getResponseCode() !== 200) return null;
  return JSON.parse(response.getContentText());
}

function checkWeekAlreadyImported(sheet, year, week) {
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return false;
  const data = sheet.getRange(2, 1, lastRow - 1, 7).getValues();
  for (let i = 0; i < data.length; i++) {
    const rowYear = parseInt(data[i][0]);
    const rowWeek = parseInt(String(data[i][1]).replace(/[^0-9]/g, ""));
    const pf = data[i][4];
    if (rowYear === year && rowWeek === week && pf !== '' && pf !== 0) {
      return true; // linha completa, aborta
    }
  }
  return false;
}

function deleteIncompleteWeekRows(sheet, year, week) {
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return 0;
  let apagadas = 0;
  const data = sheet.getRange(2, 1, lastRow - 1, 7).getValues();

  // percorre de baixo pra cima para não bagunçar os índices ao deletar
  for (let i = data.length - 1; i >= 0; i--) {
    const rowYear = parseInt(data[i][0]);
    const rowWeek = parseInt(String(data[i][1]).replace(/[^0-9]/g, ""));
    const pf = data[i][4];
    if (rowYear === year && rowWeek === week && (pf === '' || pf === 0)) {
      sheet.deleteRow(i + 2);
      apagadas++;
    }
  }
  return apagadas;
}

// =============================================================================
// _PLAYER_CACHE AUTOMÁTICA
// -----------------------------------------------------------------------------
// A aba _PLAYER_CACHE (um jogador por linha: player_id, full_name, position,
// name) é usada pela importação, pelo draft e por várias páginas do site
// (nomes, fotos, homônimos). Cada atualização inclui TODOS os jogadores do
// Sleeper que ainda não estão nela (rookies draftados ou não, contratados).
// Quando atualiza:
//   - toda semana, sozinha (tarefasDaTemporada2026_, de quarta a domingo);
//   - na hora, se a importação da semana ou do draft achar algum jogador dos
//     elencos (titulares e reservas) que ainda não está na aba;
//   - na mão: atualizaPlayerCache().
// Quem já está na aba não muda (a GAME_FACTS_ALL usa esses nomes); jogadores
// antigos que o Sleeper não tem mais continuam. As colunas são as que a aba
// já tem. Se um dia ela tiver colunas como team/status/injury_status, essas
// passam a ser atualizadas também.
// =============================================================================
const CACHE_COLUNAS_PADRAO_2026 = ['player_id', 'name', 'full_name', 'first_name', 'last_name', 'position', 'team', 'status', 'injury_status', 'years_exp', 'age', 'search_rank', 'search_full_name'];
const CACHE_COLUNAS_QUE_MUDAM_2026 = ['team', 'status', 'injury_status', 'years_exp', 'age', 'search_rank'];

function atualizaPlayerCache() {
  const r = atualizaPlayerCache2026_();
  Logger.log(r.erro ? `[CACHE] ✖ ${r.erro}` : `[CACHE] _PLAYER_CACHE atualizada: ${r.novos} jogador(es) novo(s), ${r.atualizados} com time/status atualizado (${r.total} no total).`);
}

// Se faltar algum dos ids na _PLAYER_CACHE, atualiza a aba e completa o
// playerDict (o mesmo objeto). Devolve true se atualizou.
function garanteJogadoresNoCache2026_(ids, playerDict) {
  const faltam = Array.from(new Set((ids || []).map(String))).filter(id => id && id !== '0' && !playerDict[id]);
  if (!faltam.length) return false;
  Logger.log(`[CACHE] ${faltam.length} jogador(es) fora da _PLAYER_CACHE (${faltam.slice(0, 8).join(', ')}${faltam.length > 8 ? '...' : ''}): atualizando a aba.`);
  const r = atualizaPlayerCache2026_();
  if (r.erro) { Logger.log(`[CACHE] ✖ ${r.erro}`); return false; }
  Logger.log(`[CACHE] _PLAYER_CACHE atualizada: ${r.novos} jogador(es) novo(s).`);
  const novo = getPlayerDict2026();
  Object.keys(novo).forEach(k => { playerDict[k] = novo[k]; });
  return true;
}

function atualizaPlayerCache2026_() {
  const players = fetchSleeper2026('/players/nfl');
  if (!players || typeof players !== 'object') return { erro: 'não consegui baixar os jogadores do Sleeper' };
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName('_PLAYER_CACHE');
  if (!sh) sh = ss.insertSheet('_PLAYER_CACHE');
  const values = sh.getLastRow() ? sh.getDataRange().getValues() : [];
  let header = values.length ? values[0].map(h => String(h || '').trim()) : [];
  if (!header.filter(Boolean).length) header = CACHE_COLUNAS_PADRAO_2026.slice();
  const keys = header.map(h => h.toLowerCase());
  const iId = keys.indexOf('player_id') >= 0 ? keys.indexOf('player_id') : 0;

  const valor = (p, id, k) => {
    const nome = String(p.full_name || `${p.first_name || ''} ${p.last_name || ''}`).trim();
    const pos = String(p.position || '').toUpperCase();
    if (k === 'player_id') return id;
    if (k === 'full_name') return nome;
    if (k === 'name') {
      // Forma curta, como a do site: "J. Allen" (defesa: "Denver Broncos")
      const partes = nome.split(/\s+/);
      return pos === 'DEF' || partes.length < 2 ? nome : `${partes[0].charAt(0)}. ${partes.slice(1).join(' ')}`;
    }
    if (k === 'pos') return p.position || '';
    const v = p[k];
    if (v == null) return '';
    return Array.isArray(v) ? v.join(',') : (typeof v === 'object' ? '' : v);
  };

  const linhas = values.slice(1);
  const porId = {};
  linhas.forEach((r, i) => { porId[String(r[iId])] = i; });
  let novos = 0, atualizados = 0;
  Object.keys(players).forEach(id => {
    const p = players[id] || {};
    if (id in porId) {
      const r = linhas[porId[id]];
      let mudou = false;
      keys.forEach((k, j) => {
        if (CACHE_COLUNAS_QUE_MUDAM_2026.indexOf(k) < 0) return;
        const v = valor(p, id, k);
        if (String(r[j]) !== String(v)) { r[j] = v; mudou = true; }
      });
      if (mudou) atualizados++;
    } else {
      linhas.push(keys.map(k => valor(p, id, k)));
      novos++;
    }
  });
  const tudo = [header].concat(linhas.map(r => { const x = r.slice(0, header.length); while (x.length < header.length) x.push(''); return x; }));
  sh.getRange(1, 1, tudo.length, header.length).setValues(tudo);
  PropertiesService.getScriptProperties().setProperty('PLAYER_CACHE_ATUALIZADA_EM', String(Date.now()));
  return { novos, atualizados, total: tudo.length - 1 };
}

// Lê a _PLAYER_CACHE dinamicamente pelo cabeçalho (em vez de índice fixo de
// coluna), então funciona não importa a ordem exata das colunas na planilha.
// Precisa achar: player_id, name (abreviado) e full_name. "position"/"pos" é
// opcional.
function getPlayerDict2026() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const cacheSheet = ss.getSheetByName('_PLAYER_CACHE');
  if (!cacheSheet || cacheSheet.getLastRow() < 2) return {};

  const data = cacheSheet.getDataRange().getValues();
  const header = data[0].map(h => String(h || '').trim().toLowerCase());

  const idxId = header.indexOf('player_id');
  const idxName = header.indexOf('name');
  const idxFullName = header.indexOf('full_name');
  const idxPos = header.indexOf('position') !== -1 ? header.indexOf('position') : header.indexOf('pos');

  const dict = {};
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    const id = idxId !== -1 ? row[idxId] : row[0];
    if (!id) continue;
    dict[String(id)] = {
      name: idxName !== -1 ? row[idxName] : row[1],
      fullName: idxFullName !== -1 ? row[idxFullName] : (idxName !== -1 ? row[idxName] : row[1]),
      pos: idxPos !== -1 ? row[idxPos] : row[2],
    };
  }
  return dict;
}

// trocas (opcional): { roster_id: [{ idx, saiId, entraId }] } — AutoSub anotado
// na aba AUTOSUB, aplicado antes de o Sleeper fechar a semana
function scrapeSleeperWeekData2026(week, playerDict, leagueId, trocas) {
  const matchupsInWeek = {};
  const data = fetchSleeper2026(`/league/${leagueId || CONFIG_2026.SLEEPER_LEAGUE_ID}/matchups/${week}`);
  if (!data || data.length === 0) return matchupsInWeek;

  // Jogos da semana: pares pelo matchup_id do Sleeper; nas semanas 15 a 17,
  // os jogos da consolação saem da regra da liga (ver CONSOLAÇÃO, abaixo)
  const plano = week > CONFIG_2026.LAST_REG_SEASON_WEEK ? planoConsolacao2026_(week, leagueId) : null;
  if (plano && plano.erro) throw new Error(`consolação da semana ${week}: ${plano.erro}`);
  const jogos = jogosDaSemana2026_(data, plano);

  jogos.forEach(({ game, gameType, gameStage }) => {
    if (game.length !== 2) return;

    const buildTeam = (original) => {
      const entry = aplicaTrocas2026_(original, (trocas || {})[original.roster_id]);
      const teamName = SLEEPER_TEAM_MAP_2026[entry.roster_id] || `Team_${entry.roster_id}`;
      const ptsMap = entry.players_points || {};
      const starterIds = new Set(entry.starters || []);
      const allIds = entry.players || [];

      let starters = [];
      let bench = [];
      let allPlayers = [];
      const byId = {};

      allIds.forEach(pid => {
        const pInfo = playerDict[pid] || { name: `ID:${pid}`, fullName: `ID:${pid}`, pos: '' };
        const pts = Number((ptsMap[pid] || 0).toFixed(2));
        let pos = (pInfo.pos || 'FLEX').toUpperCase();
        if (pos === 'DST') pos = 'DEF';

        const fullName = String(pInfo.fullName || pInfo.name || '').trim();
        let formattedName = fullName;
        if (pos === 'DEF') {
          // Defesa: só o apelido ("Denver Broncos" → "Broncos")
          const parts = String(pInfo.name || fullName).trim().split(/\s+/);
          formattedName = parts[parts.length - 1];
        }

        const pObj = { name: formattedName, pts: pts, pos: pos };
        allPlayers.push(pObj);
        byId[pid] = pObj;
        if (!starterIds.has(pid)) bench.push(pObj);
      });

      // Titulares na ORDEM DAS VAGAS em que o time escalou: o Sleeper devolve
      // `starters` já nessa ordem (QB, QB, RB, RB, WR, WR, TE, FLEX x3, K, DEF —
      // a mesma das colunas S1..S12). Antes os titulares eram montados pela
      // ordem do elenco (`players`) e redistribuídos por posição, e um WR
      // escalado como WR1 podia cair no FLEX. Vaga vazia ("0") vira "--empty--"
      // para não deslocar as colunas seguintes.
      starters = (entry.starters || []).map(pid => (pid && pid !== '0' && byId[pid]) ? byId[pid] : { name: '--empty--', pts: 0, pos: '' });

      bench.sort((a, b) => b.pts - a.pts);

      const pf = Number((entry.points || 0).toFixed(2));
      let maxPf = calculateOptimal2026(allPlayers);
      if (maxPf < pf) maxPf = pf;

      return { teamName, starters, bench, pf, maxPf, matchupId: entry.matchup_id };
    };

    const tA = buildTeam(game[0]);
    const tB = buildTeam(game[1]);
    const matchKey = [tA.teamName, tB.teamName].sort().join("_vs_");
    matchupsInWeek[matchKey] = gameType
      ? { teamA: tA, teamB: tB, matchupId: null, gameStage: gameStage || 'Consolation', gameType }
      : { teamA: tA, teamB: tB, matchupId: game[0].matchup_id };
  });

  return matchupsInWeek;
}

// Agrupa as entradas do Sleeper em jogos. Sem plano: pelo matchup_id. Com o
// plano da consolação: os jogos do Sleeper com algum dos 4 times da consolação
// saem e entram os da regra (o Sleeper pontua todo mundo, mesmo sem jogo).
function jogosDaSemana2026_(data, plano) {
  const naConsolacao = new Set(plano ? plano.seeds : []);
  const porRoster = {};
  data.forEach(e => { porRoster[String(e.roster_id)] = e; });
  // Playoffs pelo chaveamento oficial (o matchup_id pode estar provisório)
  if (plano && plano.playoffs && plano.playoffs.length) {
    const jogos = plano.playoffs.map(j => ({ game: j.teams.map(id => porRoster[id]).filter(Boolean), gameType: j.gameType, gameStage: 'Playoffs' }));
    plano.jogos.forEach(j => jogos.push({ game: j.teams.map(id => porRoster[id]).filter(Boolean), gameType: j.gameType }));
    return jogos;
  }
  const porMid = {};
  data.forEach(entry => {
    const mid = entry.matchup_id;
    if (!mid) return;
    if (!porMid[mid]) porMid[mid] = [];
    porMid[mid].push(entry);
  });
  const jogos = Object.values(porMid)
    .filter(game => !game.some(e => naConsolacao.has(String(e.roster_id))))
    .map(game => ({ game, gameType: null }));
  if (plano) {
    plano.jogos.forEach(j => {
      const game = j.teams.map(id => porRoster[id]).filter(Boolean);
      jogos.push({ game, gameType: j.gameType });
    });
  }
  return jogos;
}

// Times que têm jogo gravado na semana (para a espera do AutoSub)
function rostersComJogo2026_(data, plano, week) {
  if (week <= CONFIG_2026.LAST_REG_SEASON_WEEK) return new Set(data.map(e => String(e.roster_id)));
  const ids = new Set();
  jogosDaSemana2026_(data, plano).forEach(({ game, gameType }) => {
    if (game.length !== 2) return;
    if (!gameType && !rotuloDoJogo2026_(week, { matchupId: game[0].matchup_id })) return;
    game.forEach(e => ids.add(String(e.roster_id)));
  });
  return ids;
}

// GameStage e GameType de cada jogo (colunas I e J da GAME_FACTS_ALL). null =
// jogo do Sleeper que não vale (não é gravado).
function rotuloDoJogo2026_(week, match) {
  if (week <= CONFIG_2026.LAST_REG_SEASON_WEEK) return { gameStage: 'Reg Season', gameType: 'Reg Season' };
  if (match.gameType) return { gameStage: match.gameStage || 'Consolation', gameType: match.gameType };
  const mid = Number(match.matchupId);
  const rodada = week - CONFIG_2026.LAST_REG_SEASON_WEEK;
  const playoffs = {
    1: { 1: 'Wild Card', 2: 'Wild Card' },
    2: { 1: 'Conf Finals', 2: 'Conf Finals', 3: '5th Place' },
    3: { 1: 'Tapitas Bowl', 2: '3rd Place' },
  }[rodada] || {};
  return playoffs[mid] ? { gameStage: 'Playoffs', gameType: playoffs[mid] } : null;
}

// =============================================================================
// CONSOLAÇÃO (formato novo, desde 2026)
// -----------------------------------------------------------------------------
// O Sleeper só deixa duas semanas de consolação; a liga usa três. Os jogos são
// montados aqui a partir dos 4 times fora dos playoffs (seeds 7 a 10):
//   semana 15: 7º x 8º  → vencedor termina em 7º              ("7th Place")
//              9º x 10º → perdedor vai pro Unicórnio Bowl     ("Consolation Bracket")
//   semana 16: perdedor do 7x8 x vencedor do 9x10 → vencedor termina em 8º ("8th Place")
//   semana 17: perdedor do 9x10 x perdedor do jogo do 8º → perdedor é o
//              Unicórnio (10º), vencedor o 9º                 ("Unicórnio")
// Empate: avança o time de seed melhor. O que o Sleeper mostrar na consolação
// é ignorado (inclusive o jogo extra da semana 16).
//
// De onde vêm os jogos:
//   - semana 15: dos confrontos do Sleeper entre esses 4 times (você ajusta
//     como comissário). Se o Sleeper ainda estiver no padrão dele (7º x 10º e
//     8º x 9º), vale a campanha (vitórias, depois pontos feitos);
//   - semanas 16 e 17: pela regra, com os pontos do Sleeper (ele pontua todo
//     mundo, mesmo sem jogo). Na 16 o jogo certo é o que você colocar no app;
//     o outro jogo do Sleeper é ignorado. Na 17 não há jogo no app.
//   - a aba CONSOLACAO (Season | Seed | Time), se tiver linhas da temporada,
//     manda em tudo (Time = nome da franquia ou sigla: MON, PEY, O&R...). Ela
//     fica vazia: só preencha para corrigir algo. Para criá-la antes dos
//     playoffs, rode criaAbaConsolacao() uma vez.
// Os playoffs não mudam: confrontos e folgas são os do Sleeper.
//
// A mesma regra está no site (app/lib/consolation.js). Teste com os dados de
// 2025: node scripts/test-consolation.mjs
// =============================================================================
const CONSOLACAO_NOVA_DESDE_2026 = 2026;
const ABA_CONSOLACAO_2026 = 'CONSOLACAO';
const PLANOS_CONSOLACAO_2026_ = {};   // memória da execução (evita buscar duas vezes)

// Rode uma vez (Executar) para criar a aba CONSOLACAO já, antes dos playoffs.
// Se ela já existe, não muda nada. Mostra no log os seeds 7 a 10 que valeriam
// agora (sem gravar nada na aba).
function criaAbaConsolacao() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const existia = Boolean(ss.getSheetByName(ABA_CONSOLACAO_2026));
  abaConsolacao2026_();
  Logger.log(`[CONSOLAÇÃO] Aba ${ABA_CONSOLACAO_2026} ${existia ? 'já existia' : 'criada'}. Deixe vazia para usar os jogos da semana 15 do Sleeper (ou a campanha). ` +
    `Para forçar, preencha 4 linhas: Season (${CONFIG_2026.YEAR}), Seed (7, 8, 9, 10) e Time (nome ou sigla: MON, PEY, O&R...).`);
  const liga = fetchSleeper2026(`/league/${CONFIG_2026.SLEEPER_LEAGUE_ID}`);
  const s = liga && liga.settings ? sementesConsolacao2026_(CONFIG_2026.YEAR, CONFIG_2026.SLEEPER_LEAGUE_ID, liga) : { erro: 'não consegui ler a liga no Sleeper' };
  Logger.log(s.erro ? `[CONSOLAÇÃO] Seeds agora: ${s.erro}` : `[CONSOLAÇÃO] Seeds 7–10 agora (${s.origem}): ${s.seeds.map(nomeDoRoster2026_).join(', ')}.` +
    (Number(liga.settings.last_scored_leg) < CONFIG_2026.LAST_REG_SEASON_WEEK ? ' Ainda provisório: a temporada regular não acabou.' : ''));
}

function abaConsolacao2026_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(ABA_CONSOLACAO_2026);
  if (!sh) {
    sh = ss.insertSheet(ABA_CONSOLACAO_2026);
    sh.getRange(1, 1, 1, 3).setValues([['Season', 'Seed', 'Time']]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

// null fora das semanas 15 a 17 ou em temporada do formato antigo;
// { erro } se não deu para montar; senão { ano, seeds, jogos }
function planoConsolacao2026_(week, leagueId) {
  const id = String(leagueId || CONFIG_2026.SLEEPER_LEAGUE_ID);
  const chave = `${id}|${week}`;
  if (!(chave in PLANOS_CONSOLACAO_2026_)) PLANOS_CONSOLACAO_2026_[chave] = montaPlanoConsolacao2026_(Number(week), id);
  return PLANOS_CONSOLACAO_2026_[chave];
}

function montaPlanoConsolacao2026_(week, leagueId) {
  const liga = fetchSleeper2026(`/league/${leagueId}`);
  if (!liga || !liga.settings) return { erro: 'não consegui ler a liga no Sleeper' };
  const ano = Number(liga.season);
  if (!ano || ano < CONSOLACAO_NOVA_DESDE_2026) return null;
  const inicio = Number(liga.settings.playoff_week_start) || CONFIG_2026.LAST_REG_SEASON_WEEK + 1;
  const rodada = week - inicio;
  if (rodada < 0 || rodada > 2) return null;

  const s = sementesConsolacao2026_(ano, leagueId, liga);
  if (s.erro) return avisaErroConsolacao2026_(ano, week, s.erro);
  const pontos = [];
  for (let k = 0; k < rodada; k++) {
    const entradas = fetchSleeper2026(`/league/${leagueId}/matchups/${inicio + k}`);
    if (!entradas) return avisaErroConsolacao2026_(ano, week, `não consegui ler os confrontos da semana ${inicio + k} no Sleeper`);
    pontos.push(pontosPorRoster2026_(entradas));
  }
  const jogos = jogosConsolacao2026_(s.seeds, rodada, pontos);
  if (!jogos) return avisaErroConsolacao2026_(ano, week, 'faltou o resultado de algum jogo anterior da consolação');
  // Playoffs: os jogos do chaveamento oficial do Sleeper (winners_bracket). Os
  // confrontos da semana (matchups) podem continuar com a tabela provisória
  // por um ou dois dias depois do fim da temporada regular.
  const playoffs = jogosDoChaveamento2026_(leagueId, rodada + 1);
  Logger.log(`[CONSOLAÇÃO] ${ano} semana ${week} (seeds 7–10: ${s.seeds.map(nomeDoRoster2026_).join(', ')}; ${s.origem}): ` +
    jogos.map(j => `${j.gameType}: ${j.teams.map(nomeDoRoster2026_).join(' x ')}`).join('; '));
  return { ano, seeds: s.seeds, jogos, playoffs };
}

// Última semana simples da temporada já gravada na GAME_FACTS_ALL (0 se nenhuma).
// Lê só as colunas Season e Week; guardada durante a execução.
const SEMANA_IMPORTADA_2026_ = {};
function ultimaSemanaImportada2026_(ano) {
  if (ano in SEMANA_IMPORTADA_2026_) return SEMANA_IMPORTADA_2026_[ano];
  let ultima = 0;
  try {
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('GAME_FACTS_ALL');
    const n = sh ? sh.getLastRow() - 1 : 0;
    if (n > 0) {
      const h = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(v => String(v).trim());
      const iS = h.indexOf('Season'), iW = h.indexOf('Week');
      if (iS >= 0 && iW >= 0) {
        const seasons = sh.getRange(2, iS + 1, n, 1).getValues();
        const weeks = sh.getRange(2, iW + 1, n, 1).getValues();
        seasons.forEach((r, k) => {
          const w = String(weeks[k][0]).replace(/^'/, '').trim();
          if (Number(r[0]) === Number(ano) && /^\d+$/.test(w)) ultima = Math.max(ultima, Number(w));
        });
      }
    }
  } catch (e) {
    Logger.log(`[CALENDAR] Não consegui ler as semanas importadas: ${e.message}`);
  }
  SEMANA_IMPORTADA_2026_[ano] = ultima;
  return ultima;
}

// Jogos de uma rodada do chaveamento dos playoffs (1 = Wild Card, 2 = Conf
// Finals e 5th Place, 3 = Tapitas Bowl e 3rd Place), só os com os dois times
// definidos (pelo Sleeper ou pelos pontos da rodada anterior). [] se o
// Sleeper não responder.
function jogosDoChaveamento2026_(leagueId, rodada) {
  const bracket = fetchSleeper2026(`/league/${leagueId}/winners_bracket`) || [];
  // O Sleeper leva algumas horas, depois de fechar a semana, para pôr no
  // chaveamento quem avançou (t1/t2 vazios, só t1_from/t2_from): nesse
  // intervalo o vencedor sai dos pontos da semana anterior (já fechada).
  // Empate: espera o Sleeper. A mesma regra está no site (bracketRoundGames,
  // app/lib/consolation.js).
  const liga = fetchSleeper2026(`/league/${leagueId}`) || {};
  const inicio = Number(liga.settings && liga.settings.playoff_week_start) || CONFIG_2026.LAST_REG_SEASON_WEEK + 1;
  const fechada = Math.max(Number(liga.settings && liga.settings.last_scored_leg) || 0, ultimaSemanaImportada2026_(Number(liga.season)));
  const pontosCache = {};
  const pontosDaRodada = r => {
    const semana = inicio + r - 1;
    if (fechada < semana) return null;
    if (!(r in pontosCache)) pontosCache[r] = pontosPorRoster2026_(fetchSleeper2026(`/league/${leagueId}/matchups/${semana}`) || []);
    return pontosCache[r];
  };
  const porM = {};
  bracket.forEach(m => { porM[Number(m.m)] = m; });
  const resultado = (m, prof) => {
    if (m.w != null && m.l != null) return { w: String(m.w), l: String(m.l) };
    const [a, b] = timesDoJogo(m, prof);
    const p = a && b ? pontosDaRodada(Number(m.r)) : null;
    if (!p || p[a] == null || p[b] == null || p[a] === p[b]) return null;
    return p[a] > p[b] ? { w: a, l: b } : { w: b, l: a };
  };
  const lado = (t, de, prof) => {
    if (t != null) return String(t);
    if (!de || prof > 4) return null;
    const jogo = porM[Number(de.w != null ? de.w : de.l)];
    const r = jogo ? resultado(jogo, prof + 1) : null;
    return r ? (de.w != null ? r.w : r.l) : null;
  };
  const timesDoJogo = (m, prof) => [lado(m.t1, m.t1_from, prof || 0), lado(m.t2, m.t2_from, prof || 0)];
  return bracket
    .filter(m => Number(m.r) === rodada)
    .map(m => {
      const [a, b] = timesDoJogo(m, 0);
      const p = Number(m.p) || 0;
      const gameType = rodada === 1 ? 'Wild Card'
        : rodada === 2 ? (p === 5 ? '5th Place' : 'Conf Finals')
        : (p === 1 ? 'Tapitas Bowl' : p === 3 ? '3rd Place' : p === 5 ? '5th Place' : null);
      return a && b && gameType ? { teams: [a, b], gameType, gameStage: 'Playoffs' } : null;
    })
    .filter(Boolean);
}

const nomeDoRoster2026_ = id => SLEEPER_TEAM_MAP_2026[id] || `Team_${id}`;

function avisaErroConsolacao2026_(ano, week, erro) {
  Logger.log(`[CONSOLAÇÃO] ✖ ${ano} semana ${week}: ${erro}`);
  const props = PropertiesService.getScriptProperties();
  const chave = `CONSOLACAO_ERRO_${ano}_${week}`;
  if (!props.getProperty(chave)) {
    props.setProperty(chave, '1');
    avisaImportacao2026_(`Tapitas: consolação da semana ${week} travada`,
      `Não consegui montar os jogos da consolação da semana ${week} de ${ano}: ${erro}.\n\nA semana NÃO é importada enquanto isso não for resolvido (a automação tenta de novo sozinha). Confira a aba ${ABA_CONSOLACAO_2026} (Season | Seed | Time, seeds 7 a 10).`);
  }
  return { erro };
}

// { seeds: [7º, 8º, 9º, 10º] (roster_id em texto), origem } ou { erro }
function sementesConsolacao2026_(ano, leagueId, liga) {
  const sh = abaConsolacao2026_();
  const linhas = sh.getLastRow() < 2 ? [] : sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues()
    .filter(r => parseInt(r[0]) === ano && String(r[2]).trim());
  if (linhas.length) {
    const seeds = [];
    const ruins = [];
    linhas.forEach(r => {
      const seed = parseInt(String(r[1]).replace(/[^0-9]/g, ''));
      const id = Object.keys(SLEEPER_TEAM_MAP_2026).find(k => mesmoTime2026_(r[2], SLEEPER_TEAM_MAP_2026[k]));
      if (seed >= 7 && seed <= 10 && id) seeds[seed - 7] = String(id);
      else ruins.push(`${r[1]} ${r[2]}`);
    });
    if (ruins.length || seeds.filter(Boolean).length !== 4 || new Set(seeds).size !== 4) {
      return { erro: `a aba ${ABA_CONSOLACAO_2026} tem linhas de ${ano}, mas não exatamente os seeds 7, 8, 9 e 10 com times diferentes${ruins.length ? ` (não entendi: ${ruins.join('; ')})` : ''}` };
    }
    return { seeds, origem: `aba ${ABA_CONSOLACAO_2026}` };
  }

  const rosters = fetchSleeper2026(`/league/${leagueId}/rosters`);
  const bracket = fetchSleeper2026(`/league/${leagueId}/winners_bracket`);
  const inicio = Number(liga.settings.playoff_week_start) || CONFIG_2026.LAST_REG_SEASON_WEEK + 1;
  const primeira = fetchSleeper2026(`/league/${leagueId}/matchups/${inicio}`);
  if (!rosters || !bracket || !primeira) return { erro: 'não consegui ler os elencos, o bracket ou os confrontos da semana 15 no Sleeper' };
  const campanha = consolacaoPelaCampanha2026_(rosters, bracket);
  if (!campanha) return { erro: 'o Sleeper não tem exatamente 4 times fora do bracket principal' };

  // Jogos da semana 15 no Sleeper entre esses 4 times (o comissário ajusta no
  // app). Se for o padrão do Sleeper (melhor x pior), vale a campanha.
  const rank = id => campanha.indexOf(id);
  const porMid = {};
  primeira.forEach(e => {
    const id = String(e.roster_id);
    if (!e.matchup_id || rank(id) < 0) return;
    (porMid[e.matchup_id] = porMid[e.matchup_id] || []).push(id);
  });
  const pares = Object.keys(porMid).map(k => porMid[k]).filter(p => p.length === 2);
  if (pares.length === 2) {
    const topo = pares.find(p => p.indexOf(campanha[0]) >= 0);
    if (topo && topo.indexOf(campanha[3]) < 0) {
      const outro = pares.find(p => p !== topo);
      const ordena = p => p.slice().sort((a, b) => rank(a) - rank(b));
      return { seeds: ordena(topo).concat(ordena(outro)), origem: 'jogos da semana 15 no Sleeper' };
    }
    Logger.log(`[CONSOLAÇÃO] Semana ${inicio} no Sleeper ainda está no padrão dele (${pares.map(p => p.map(nomeDoRoster2026_).join(' x ')).join('; ')}): uso a campanha.`);
  }
  return { seeds: campanha, origem: 'campanha da temporada regular' };
}

// Fora do bracket principal, ordenados por vitórias (empate vale meia) e
// pontos feitos, como o Sleeper faz
function consolacaoPelaCampanha2026_(rosters, bracket) {
  const noBracket = new Set();
  bracket.forEach(m => {
    if (m.t1 != null && !m.t1_from) noBracket.add(String(m.t1));
    if (m.t2 != null && !m.t2_from) noBracket.add(String(m.t2));
  });
  if (!noBracket.size) return null;
  const n = v => Number(v) || 0;
  const fora = rosters
    .filter(r => r.roster_id != null && !noBracket.has(String(r.roster_id)))
    .map(r => { const s = r.settings || {}; return { id: String(r.roster_id), v: n(s.wins) + n(s.ties) / 2, pf: n(s.fpts) + n(s.fpts_decimal) / 100 }; })
    .sort((a, b) => b.v - a.v || b.pf - a.pf || Number(a.id) - Number(b.id))
    .map(r => r.id);
  return fora.length === 4 ? fora : null;
}

function pontosPorRoster2026_(entradas) {
  const p = {};
  entradas.forEach(e => { p[String(e.roster_id)] = e.custom_points != null ? Number(e.custom_points) : Number(e.points || 0); });
  return p;
}

// Jogos da rodada (0, 1, 2 = semanas 15, 16, 17), time de seed melhor primeiro.
// pontos: [pontos da rodada 0, pontos da rodada 1] ({ roster_id: pontos })
function jogosConsolacao2026_(seeds, rodada, pontos) {
  const rank = id => seeds.indexOf(String(id));
  const ordena = (a, b) => (rank(a) <= rank(b) ? [a, b] : [b, a]);
  const decide = (par, p) => {
    const a = par[0], b = par[1];
    if (!p || !(a in p) || !(b in p)) return null;
    const aVence = p[a] > p[b] || (p[a] === p[b] && rank(a) < rank(b));
    return aVence ? { w: a, l: b } : { w: b, l: a };
  };
  const g7 = [seeds[0], seeds[1]], g9 = [seeds[2], seeds[3]];
  if (rodada === 0) return [{ teams: g7, gameType: '7th Place' }, { teams: g9, gameType: 'Consolation Bracket' }];
  const r7 = decide(g7, pontos[0]), r9 = decide(g9, pontos[0]);
  if (!r7 || !r9) return null;
  const g8 = ordena(r7.l, r9.w);
  if (rodada === 1) return [{ teams: g8, gameType: '8th Place' }];
  const r8 = decide(g8, pontos[1]);
  if (!r8) return null;
  return [{ teams: ordena(r9.l, r8.l), gameType: 'Unicórnio' }];
}

// Coloca o reserva na vaga do titular e acerta o total do time com os pontos
// que o Sleeper deu a cada um
function aplicaTrocas2026_(entry, lista) {
  if (!lista || !lista.length) return entry;
  const e = Object.assign({}, entry, { starters: (entry.starters || []).slice() });
  const pts = entry.players_points || {};
  let total = Number(entry.points || 0);
  lista.forEach(t => {
    if (e.starters[t.idx] !== t.saiId) return;
    e.starters[t.idx] = t.entraId;
    total += Number(pts[t.entraId] || 0) - Number(pts[t.saiId] || 0);
  });
  e.points = Number(total.toFixed(2));
  return e;
}

function calculateOptimal2026(roster) {
  if (roster.length === 0) return 0;
  let pool = [...roster].sort((a, b) => b.pts - a.pts);
  let qbCount = 0, rbCount = 0, wrCount = 0, teCount = 0, kCount = 0, defCount = 0;
  let qbPoints = 0, rbPoints = 0, wrPoints = 0, tePoints = 0, kPoints = 0, defPoints = 0;
  let flexPool = [];

  for (let i = 0; i < pool.length; i++) {
    let p = pool[i]; let pos = p.pos;
    if (pos === "QB" && qbCount < ROSTER_RULE_2026.qb) { qbPoints += p.pts; qbCount++; continue; }
    if (pos === "RB" && rbCount < ROSTER_RULE_2026.rb) { rbPoints += p.pts; rbCount++; continue; }
    if (pos === "WR" && wrCount < ROSTER_RULE_2026.wr) { wrPoints += p.pts; wrCount++; continue; }
    if (pos === "TE" && teCount < ROSTER_RULE_2026.te) { tePoints += p.pts; teCount++; continue; }
    if (pos === "K" && kCount < ROSTER_RULE_2026.k) { kPoints += p.pts; kCount++; continue; }
    if (pos === "DEF" && defCount < ROSTER_RULE_2026.def) { defPoints += p.pts; defCount++; continue; }
    if (["RB", "WR", "TE"].includes(pos)) flexPool.push(p);
  }
  flexPool.sort((a, b) => b.pts - a.pts);
  let flexPoints = 0;
  for (let i = 0; i < Math.min(ROSTER_RULE_2026.flex, flexPool.length); i++) flexPoints += flexPool[i].pts;
  return qbPoints + rbPoints + wrPoints + tePoints + flexPoints + kPoints + defPoints;
}

function fetchHistoricalRecordsFromSheet2026(sheet) {
  const records = {};
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return records;
  const data = sheet.getRange(2, 1, lastRow - 1, 16).getValues();
  for (let i = data.length - 1; i >= 0; i--) {
    const team = data[i][2]; const opp = data[i][3]; const stage = data[i][8];
    const teamRegRaw = data[i][10]; const teamTotRaw = data[i][11];
    if (team) {
      if (!records[team]) records[team] = { regNum: 0, totNum: 0, foundReg: false, foundTot: false };
      if (!records[team].foundTot && teamTotRaw !== "") {
        let num = parseInt(teamTotRaw) || 0; if (typeof teamTotRaw === 'string' && teamTotRaw.includes("L")) num = -num;
        records[team].totNum = num; records[team].foundTot = true;
      }
      if (!records[team].foundReg && stage === "Reg Season" && teamRegRaw !== "") {
        let num = parseInt(teamRegRaw) || 0; if (typeof teamRegRaw === 'string' && teamRegRaw.includes("L")) num = -num;
        records[team].regNum = num; records[team].foundReg = true;
      }
    }
  }
  return records;
}

function updateLiveRecords2026(tA, tB, records, week) {
  const recA = records[tA.teamName]; const recB = records[tB.teamName];
  const isRegSeason = week <= CONFIG_2026.LAST_REG_SEASON_WEEK;
  const resA = tA.pf > tB.pf ? 'W' : tA.pf < tB.pf ? 'L' : 'T';
  const resB = tB.pf > tA.pf ? 'W' : tB.pf < tA.pf ? 'L' : 'T';

  if (resA === 'W') recA.totStreakNum = recA.totStreakNum >= 0 ? recA.totStreakNum + 1 : 1;
  else if (resA === 'L') recA.totStreakNum = recA.totStreakNum <= 0 ? recA.totStreakNum - 1 : -1;
  else recA.totStreakNum = 0;

  if (resB === 'W') recB.totStreakNum = recB.totStreakNum >= 0 ? recB.totStreakNum + 1 : 1;
  else if (resB === 'L') recB.totStreakNum = recB.totStreakNum <= 0 ? recB.totStreakNum - 1 : -1;
  else recB.totStreakNum = 0;

  if (isRegSeason) {
    if (resA === 'W') recA.regStreakNum = recA.regStreakNum >= 0 ? recA.regStreakNum + 1 : 1;
    else if (resA === 'L') recA.regStreakNum = recA.regStreakNum <= 0 ? recA.regStreakNum - 1 : -1;
    else recA.regStreakNum = 0;

    if (resB === 'W') recB.regStreakNum = recB.regStreakNum >= 0 ? recB.regStreakNum + 1 : 1;
    else if (resB === 'L') recB.regStreakNum = recB.regStreakNum <= 0 ? recB.regStreakNum - 1 : -1;
    else recB.regStreakNum = 0;
  }
}

function buildHorizontalRow2026(year, weekLabel, mainTeam, oppTeam, stage, type, records) {
  const pf = mainTeam.pf; const pa = oppTeam.pf; const margin = Number((pf - pa).toFixed(2));
  const res = pf > pa ? 'W' : pf < pa ? 'L' : 'T';
  const mainRec = records[mainTeam.teamName]; const oppRec = records[oppTeam.teamName];

  const baseData = [
    year, weekLabel, mainTeam.teamName, oppTeam.teamName, pf, pa, res, margin,
    stage, type, mainRec.regStreakNum, mainRec.totStreakNum, mainTeam.maxPf,
    oppRec.regStreakNum, oppRec.totStreakNum, oppTeam.maxPf
  ];

  for (let i = 0; i < 13; i++) {
    if (mainTeam.starters[i]) baseData.push(mainTeam.starters[i].name, mainTeam.starters[i].pts);
    else baseData.push("", "");
  }
  for (let i = 0; i < 8; i++) {
    if (mainTeam.bench[i]) baseData.push(mainTeam.bench[i].name, mainTeam.bench[i].pts);
    else baseData.push("", "");
  }
  for (let i = 0; i < 13; i++) {
    if (oppTeam.starters[i]) baseData.push(oppTeam.starters[i].name, oppTeam.starters[i].pts);
    else baseData.push("", "");
  }
  for (let i = 0; i < 8; i++) {
    if (oppTeam.bench[i]) baseData.push(oppTeam.bench[i].name, oppTeam.bench[i].pts);
    else baseData.push("", "");
  }
  return baseData;
}

// =============================================================================
// ALTURA DE LINHA — evita que os recaps de IA (texto longo) deixem linhas
// gigantes na planilha depois de rodar a rotina semanal.
// -----------------------------------------------------------------------------
// Só sei o nome de uma aba com certeza (GAME_FACTS_ALL, que está no código
// que você me mandou). Se os recaps de IA escrevem em outras abas (tipo uma
// aba de "RECAPS" ou "POWER_RANKINGS"), adiciona o nome delas aqui também —
// não precisa mexer em mais nada.
// =============================================================================
const ROW_HEIGHT_PX_2026 = 21; // altura padrão do Google Sheets
const SHEETS_TO_RESET_ROW_HEIGHT_2026 = [
  'GAME_FACTS_ALL',
  // 'NOME_DA_ABA_DE_RECAPS_AQUI',
  // 'NOME_DA_ABA_DE_POWER_RANKINGS_AQUI',
];

function resetRowHeights() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  SHEETS_TO_RESET_ROW_HEIGHT_2026.forEach(name => {
    const sheet = ss.getSheetByName(name);
    if (!sheet) return;
    const maxRows = sheet.getMaxRows();
    if (maxRows > 0) {
      sheet.setRowHeightsForced(1, maxRows, ROW_HEIGHT_PX_2026);
    }
  });
}
