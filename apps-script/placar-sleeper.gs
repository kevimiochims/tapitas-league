// =============================================================================
// CONFERÊNCIA DO PLACAR COM O SLEEPER (AutoSub e correções de pontos)
// -----------------------------------------------------------------------------
// O AutoSub do Sleeper troca um titular que não jogou pelo reserva escolhido
// pelo GM, mas o Sleeper pode aplicar essa troca DEPOIS da madrugada de terça,
// quando a rotina semanal já gravou a semana. Aí a planilha fica com o titular
// zerado, o placar errado (às vezes até o vencedor errado) e os recaps contam
// essa versão.
//
// Esta conferência roda dentro da automação de IA (automacaoIADaSemana, no
// recaps-ia.gs), antes dos recaps, e de novo toda vez que a automação roda até
// a próxima importação (inclusive no gatilho diário das 9h):
//   1. Compara a última semana importada com o Sleeper de agora: pontos de
//      cada time e titulares.
//   2. Se mudou: guarda uma cópia das linhas na aba _BACKUP_PLACAR, apaga a
//      semana da GAME_FACTS_ALL e roda a rotina semanal de novo (importação +
//      H2H + Power Ranking). Se a importação falhar, as linhas antigas voltam.
//      Recaps e notas são mantidos onde nada mudou de verdade; o resto é
//      reescrito pela automação. Se a matéria já tinha saído e algum
//      confronto mudou, ela é retirada e escrita de novo; o meme em prévia é
//      refeito; meme já publicado fica (você recebe um e-mail).
//   3. Na terça de manhã, se algum titular está com 0,00 ponto (pode ser um
//      AutoSub ainda não aplicado), a automação segura os textos até
//      PLACAR_ESPERA_AUTOSUB_ATE_HORA, conferindo o Sleeper a cada 20 min. Se o
//      AutoSub aparecer, corrige antes de escrever; se não, segue com o placar
//      que está. Para não esperar nunca, use 0.
//
// NÃO altera o rotina-semanal-2026.gs: só usa as funções dele.
//
// Para investigar: diagnosticoAutoSub() mostra no log, para a última semana,
// os titulares zerados e todos os campos que o Sleeper manda no confronto e no
// elenco de cada time (para ver se ele já informa o AutoSub antes da troca).
// =============================================================================

const PLACAR_ESPERA_AUTOSUB_ATE_HORA = 8   // terça, horário de Brasília
const PLACAR_ABA_BACKUP = '_BACKUP_PLACAR'
// Posições fixas das colunas gravadas pela rotina (buildHorizontalRow2026)
const PLACAR_COL_TIME = 2
const PLACAR_COL_PF = 4
const PLACAR_COL_RESULTADO = 6
const PLACAR_COL_TITULARES = 16            // nome, pontos, nome, pontos... (13 vagas)

function placarDisponivel_() {
  return typeof ultimaSemanaEncerrada2026_ === 'function' && typeof CONFIG_2026 !== 'undefined' &&
    typeof scrapeSleeperWeekData2026 === 'function' && typeof getPlayerDict2026 === 'function' &&
    typeof executaRotinaSemanal === 'function'
}

// Chamada pela automação. Devolve { ok } | { esperar, texto } | { reimportou, texto }
function verificaPlacarDaSemana_() {
  if (!placarDisponivel_()) return { ok: true }
  const semana = ultimaSemanaEncerrada2026_(Date.now())
  if (semana < 1 || semana > CONFIG_2026.TOTAL_WEEKS) return { ok: true }
  const ano = CONFIG_2026.YEAR
  const c = conferePlacarSleeper_(ano, semana)
  if (c.erro) { Logger.log(`[PLACAR] ${c.erro}. Sigo com o placar da planilha.`); return { ok: true } }

  if (c.diferencas.length) {
    Logger.log(`[PLACAR] A semana ${semana} mudou no Sleeper depois da importação:\n  ${c.diferencas.join('\n  ')}`)
    const r = reimportaSemana_(ano, semana)
    return r.ok ? { reimportou: true, texto: r.texto } : { ok: true }
  }

  if (c.zerados.length && esperandoAutoSub_() && !recapsDaSemanaEscritos_(ano, semana)) {
    const props = PropertiesService.getScriptProperties()
    const chave = `${ano}-${semana}`
    if (props.getProperty('PLACAR_DIAGNOSTICO') !== chave) {
      props.setProperty('PLACAR_DIAGNOSTICO', chave)
      try { diagnosticoAutoSub() } catch (e) { Logger.log(`[PLACAR] Diagnóstico falhou: ${e.message}`) }
    }
    return { esperar: true, texto: `titular(es) com 0,00 na semana ${semana} (${c.zerados.join('; ')}): esperando um possível AutoSub no Sleeper até ${PLACAR_ESPERA_AUTOSUB_ATE_HORA}h` }
  }
  return { ok: true }
}

// Terça, antes da hora limite (horário de Brasília)
function esperandoAutoSub_() {
  if (!(PLACAR_ESPERA_AUTOSUB_ATE_HORA > 0)) return false
  const agora = new Date()
  const diaSemana = Number(Utilities.formatDate(agora, 'America/Sao_Paulo', 'u')) // 1 = segunda ... 7 = domingo
  const hora = Number(Utilities.formatDate(agora, 'America/Sao_Paulo', 'H'))
  return diaSemana === 2 && hora < PLACAR_ESPERA_AUTOSUB_ATE_HORA
}

function recapsDaSemanaEscritos_(ano, semana) {
  const { linhas } = linhasDaSemana_(ano, semana)
  return linhas.some(l => String(l.recap || '').trim())
}

// Linhas da semana na GAME_FACTS_ALL (com o número da linha na planilha)
function linhasDaSemana_(ano, semana) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('GAME_FACTS_ALL')
  const values = sheet.getDataRange().getValues()
  const h = values[0].map(v => String(v).trim())
  const iRecap = h.indexOf('Recap da Partida'), iNote = h.indexOf('Note')
  const linhas = []
  values.forEach((r, i) => {
    if (i === 0) return
    if (parseInt(r[0]) !== Number(ano) || parseInt(String(r[1]).replace(/[^0-9]/g, '')) !== Number(semana)) return
    const titulares = []
    for (let k = 0; k < 13; k++) titulares.push(String(r[PLACAR_COL_TITULARES + 2 * k] || '').trim())
    linhas.push({
      linha: i + 1,
      valores: r,
      time: String(r[PLACAR_COL_TIME]).trim(),
      pf: Number(r[PLACAR_COL_PF]),
      resultado: String(r[PLACAR_COL_RESULTADO]).trim(),
      titulares,
      recap: iRecap >= 0 ? r[iRecap] : '',
      note: iNote >= 0 ? r[iNote] : '',
    })
  })
  return { sheet, linhas, iRecap, iNote, largura: h.length }
}

// Compara a planilha com o Sleeper de agora
function conferePlacarSleeper_(ano, semana) {
  const { linhas } = linhasDaSemana_(ano, semana)
  if (!linhas.length) return { erro: `Semana ${semana} ainda não está na planilha` }
  let sleeper
  try {
    sleeper = scrapeSleeperWeekData2026(semana, getPlayerDict2026())
  } catch (e) {
    return { erro: `Sleeper não respondeu (${e.message})` }
  }
  if (!sleeper || !Object.keys(sleeper).length) return { erro: 'Sleeper não devolveu os confrontos' }
  const times = {}
  Object.values(sleeper).forEach(m => [m.teamA, m.teamB].forEach(t => { times[t.teamName] = t }))

  const diferencas = [], zerados = []
  linhas.forEach(l => {
    const s = times[l.time]
    if (!s) return
    const nomesSleeper = s.starters.map(p => String(p.name || '').trim())
    const trocas = []
    nomesSleeper.forEach((nome, k) => {
      const antes = l.titulares[k] || ''
      if (nome !== antes && nome !== '--empty--') trocas.push(`${antes || '(vazio)'} → ${nome}`)
    })
    // Só os pontos decidem (nome diferente no cache de jogadores não é troca)
    if (Math.abs(l.pf - s.pf) > 0.005) {
      diferencas.push(`${l.time}: planilha ${l.pf.toFixed(2)} x Sleeper ${s.pf.toFixed(2)}${trocas.length ? ` (titulares: ${trocas.join(', ')})` : ''}`)
    }
    s.starters.forEach(p => {
      if (p.name && p.name !== '--empty--' && Number(p.pts) === 0) zerados.push(`${l.time}: ${p.name}`)
    })
  })
  return { diferencas, zerados }
}

// Apaga a semana e importa de novo, mantendo os textos onde nada mudou
function reimportaSemana_(ano, semana) {
  if (ultimaSemanaEncerrada2026_(Date.now()) !== Number(semana)) {
    Logger.log(`[PLACAR] A semana ${semana} não é mais a última encerrada: não reimporto automaticamente.`)
    avisaPlacar_(`Tapitas: placar da semana ${semana} mudou no Sleeper`,
      `A semana ${semana} de ${ano} mudou no Sleeper, mas já não é a última encerrada, então não foi corrigida automaticamente. Veja o log da automação.`)
    return { ok: false }
  }
  const antes = linhasDaSemana_(ano, semana)
  const { sheet } = antes
  const ss = SpreadsheetApp.getActiveSpreadsheet()

  // 1) Cópia de segurança
  let backup = ss.getSheetByName(PLACAR_ABA_BACKUP)
  if (!backup) { backup = ss.insertSheet(PLACAR_ABA_BACKUP); backup.hideSheet() }
  const linhasValores = antes.linhas.map(l => l.valores)
  backup.getRange(backup.getLastRow() + 1, 1, linhasValores.length, linhasValores[0].length).setValues(linhasValores)

  // 2) Apaga de baixo para cima e importa de novo
  antes.linhas.map(l => l.linha).sort((a, b) => b - a).forEach(n => sheet.deleteRow(n))
  SpreadsheetApp.flush()
  Logger.log(`[PLACAR] ${antes.linhas.length} linha(s) da semana ${semana} apagada(s) (cópia na aba ${PLACAR_ABA_BACKUP}). Importando de novo...`)
  executaRotinaSemanal()
  SpreadsheetApp.flush()

  const depois = linhasDaSemana_(ano, semana)
  if (!depois.linhas.length) {
    sheet.getRange(sheet.getLastRow() + 1, 1, linhasValores.length, linhasValores[0].length).setValues(linhasValores)
    Logger.log('[PLACAR] A nova importação falhou: as linhas antigas voltaram para a planilha.')
    avisaPlacar_(`Tapitas: falha ao corrigir a semana ${semana}`,
      `O placar da semana ${semana} mudou no Sleeper, mas a nova importação falhou. As linhas antigas foram devolvidas. Veja o log.`)
    return { ok: false }
  }

  // 3) Textos: recap fica se o confronto não mudou de verdade (mesmo
  //    resultado e menos de 1 ponto de diferença dos dois lados, ex.: correção
  //    de estatística); notas ficam se nenhum resultado virou.
  const velho = {}
  antes.linhas.forEach(l => { velho[l.time] = l })
  const mudou = time => {
    const a = velho[time], b = depois.linhas.find(l => l.time === time)
    return !a || !b || a.resultado !== b.resultado || Math.abs(a.pf - b.pf) >= 1
  }
  const confrontoMudou = l => mudou(l.time) || mudou(String(l.valores[3]).trim())
  const algumResultadoVirou = depois.linhas.some(l => velho[l.time] && velho[l.time].resultado !== l.resultado)
  const mudados = depois.linhas.filter(confrontoMudou)
  depois.linhas.forEach(l => {
    const a = velho[l.time]
    if (!a) return
    if (depois.iRecap >= 0 && a.recap && !confrontoMudou(l)) sheet.getRange(l.linha, depois.iRecap + 1).setValue(a.recap)
    if (depois.iNote >= 0 && a.note && !algumResultadoVirou && !confrontoMudou(l)) sheet.getRange(l.linha, depois.iNote + 1).setValue(a.note)
  })
  SpreadsheetApp.flush()

  // 4) Matéria e meme da semana, se algum confronto mudou
  const avisos = []
  if (mudados.length && typeof slugMateria_ === 'function' && typeof MATERIA_ABA !== 'undefined') {
    if (apagaLinhaPorSlug_(MATERIA_ABA, slugMateria_(String(ano), String(semana), false))) avisos.push('a matéria da rodada foi retirada e será escrita de novo com o placar certo')
    if (typeof slugMeme_ === 'function') {
      if (apagaLinhaPorSlug_(MATERIA_ABA_TESTE, slugMeme_(String(ano), String(semana), true))) avisos.push('o meme em prévia foi descartado e será refeito')
      else if (slugsDaAba_(MATERIA_ABA).has(slugMeme_(String(ano), String(semana), false))) avisos.push('o meme já publicado foi mantido: confira se ele cita o placar antigo')
    }
    if (avisos.length && typeof avisaSiteNovaNoticia_ === 'function') { try { avisaSiteNovaNoticia_() } catch (e) {} }
  }

  const texto = `semana ${semana} corrigida pelo Sleeper (${mudados.length / 2} confronto(s) mudaram)`
  Logger.log(`[PLACAR] ${texto}.${avisos.length ? ' ' + avisos.join('; ') + '.' : ''}`)
  avisaPlacar_(`Tapitas: placar da semana ${semana} corrigido`,
    `O Sleeper mudou o placar da semana ${semana} depois da importação (AutoSub ou correção de pontos). A semana foi importada de novo.\n\n` +
    `Confrontos que mudaram: ${Array.from(new Set(mudados.map(l => [l.time, String(l.valores[3]).trim()].sort().join(' x ')))).join('; ') || 'só pontos'}.\n` +
    `Recaps desses confrontos${algumResultadoVirou ? ' e as notas do Power Ranking' : ''} serão reescritos pela automação.` +
    (avisos.length ? `\nAlém disso: ${avisos.join('; ')}.` : ''))
  return { ok: true, texto }
}

function apagaLinhaPorSlug_(nomeAba, slug) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nomeAba)
  if (!sh || sh.getLastRow() < 2) return false
  const values = sh.getDataRange().getValues()
  const iSlug = values[0].map(v => String(v).trim().toLowerCase()).indexOf('slug')
  if (iSlug < 0) return false
  let apagou = false
  for (let i = values.length - 1; i >= 1; i--) {
    if (String(values[i][iSlug]).trim() === slug) { sh.deleteRow(i + 1); apagou = true }
  }
  return apagou
}

function avisaPlacar_(assunto, texto) {
  try {
    MailApp.sendEmail(Session.getEffectiveUser().getEmail(), assunto, texto)
  } catch (e) {
    Logger.log(`[PLACAR] Não consegui mandar o e-mail: ${e}`)
  }
}

// Para rodar na mão (Executar): confere a última semana agora e corrige se o
// Sleeper mudou. Depois a automação reescreve o que for preciso.
function corrigePlacarDaSemana() {
  if (!placarDisponivel_()) throw new Error('Precisa do rotina-semanal-2026.gs no mesmo projeto.')
  const semana = ultimaSemanaEncerrada2026_(Date.now())
  const c = conferePlacarSleeper_(CONFIG_2026.YEAR, semana)
  if (c.erro) { Logger.log(`[PLACAR] ${c.erro}`); return }
  if (!c.diferencas.length) {
    Logger.log(`[PLACAR] Semana ${semana}: a planilha já bate com o Sleeper.${c.zerados.length ? ` Titulares com 0,00: ${c.zerados.join('; ')}.` : ''}`)
    return
  }
  Logger.log(`[PLACAR] Diferenças:\n  ${c.diferencas.join('\n  ')}`)
  const r = reimportaSemana_(CONFIG_2026.YEAR, semana)
  if (r.ok && typeof automacaoIADaSemana === 'function') automacaoIADaSemana()
}

// Mostra no log o que o Sleeper informa sobre os titulares zerados e todos os
// campos do confronto e do elenco (para descobrir se o AutoSub aparece antes)
function diagnosticoAutoSub() {
  const semana = ultimaSemanaEncerrada2026_(Date.now())
  const liga = CONFIG_2026.SLEEPER_LEAGUE_ID
  const dict = getPlayerDict2026()
  const nome = id => (dict[id] && (dict[id].fullName || dict[id].name)) || id
  const matchups = fetchSleeper2026(`/league/${liga}/matchups/${semana}`) || []
  const rosters = fetchSleeper2026(`/league/${liga}/rosters`) || []
  const league = fetchSleeper2026(`/league/${liga}`) || {}
  const padrao = ['roster_id', 'matchup_id', 'points', 'custom_points', 'starters', 'starters_points', 'players', 'players_points']
  Logger.log(`[DIAG] Semana ${semana}. Configurações da liga com "sub": ${JSON.stringify(Object.keys(league.settings || {}).filter(k => /sub/i.test(k)).reduce((o, k) => (o[k] = league.settings[k], o), {}))}`)
  matchups.forEach(m => {
    const time = SLEEPER_TEAM_MAP_2026[m.roster_id] || m.roster_id
    const pts = m.players_points || {}
    const zerados = (m.starters || []).filter(id => id && id !== '0' && !pts[id]).map(nome)
    const extras = Object.keys(m).filter(k => !padrao.includes(k))
    Logger.log(`[DIAG] ${time}: ${m.points} pts; titulares zerados: ${zerados.join(', ') || 'nenhum'}; outros campos do confronto: ${extras.length ? JSON.stringify(extras.reduce((o, k) => (o[k] = m[k], o), {})).slice(0, 1500) : 'nenhum'}`)
  })
  rosters.forEach(r => {
    const time = SLEEPER_TEAM_MAP_2026[r.roster_id] || r.roster_id
    const meta = r.metadata || {}
    const comSub = Object.keys(meta).filter(k => /sub/i.test(k))
    Logger.log(`[DIAG] Elenco ${time}: campos ${Object.keys(r).join(', ')}; metadata: ${Object.keys(meta).join(', ') || '-'}${comSub.length ? `; com "sub": ${JSON.stringify(comSub.reduce((o, k) => (o[k] = meta[k], o), {})).slice(0, 1500)}` : ''}`)
  })
}
