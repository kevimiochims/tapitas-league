// =============================================================================
// CONFERÊNCIA DO PLACAR COM O SLEEPER (rede de segurança) E AUDITORIA
// -----------------------------------------------------------------------------
// A importação de terça já espera o placar final (AutoSub incluído): ver
// "PLACAR FINAL E AUTOSUB" no rotina-semanal-2026.gs. Este arquivo é a rede de
// segurança e a ferramenta para conferir o passado:
//
// AUTOMÁTICO (dentro da automação de IA, inclusive às 9h e às 15h, até a
// próxima importação): depois que o Sleeper fecha a semana, compara os pontos
// de cada time na planilha com o Sleeper. Se mudou (AutoSub anotado errado na
// aba AUTOSUB, semana importada no limite sem confirmação, correção de pontos):
//   - guarda uma cópia das linhas na aba _BACKUP_PLACAR, apaga a semana e
//     roda a rotina semanal de novo (se a importação falhar, as linhas voltam);
//   - mantém recaps e notas onde nada mudou de verdade (mesmo resultado e menos
//     de 1 ponto); o resto a automação reescreve;
//   - se algum confronto mudou, a matéria da rodada sai e é escrita de novo; o
//     meme em prévia é refeito; meme publicado fica (você recebe e-mail).
//
// NA MÃO (Executar):
//   corrigePlacarDaSemana()      → confere e corrige a última semana agora.
//   auditaPlacaresSleeper()      → confere TODAS as semanas do Sleeper que estão
//                                   na planilha, de 2025 em diante (só lê; resultado na aba
//                                   _AUDITORIA_PLACAR e no log).
//   corrigeSemanasDaAuditoria()  → corrige todas as semanas que a auditoria
//                                   apontou (aba _AUDITORIA_PLACAR).
//   corrigeSemanaAntiga(ano, semana) → corrige uma semana só (chamada por outra
//                                   função; o editor não passa parâmetros).
//   diagnosticoAutoSub()         → mostra no log os campos que o Sleeper manda.
// NÃO altera o rotina-semanal-2026.gs: só usa as funções dele.
// =============================================================================

const PLACAR_ABA_BACKUP = '_BACKUP_PLACAR'
const PLACAR_ABA_AUDITORIA = '_AUDITORIA_PLACAR'
// Temporadas jogadas de fato no Sleeper: de 2025 em diante (2024 e antes foram
// no NFL.com/ESPN, mesmo que o Sleeper liste uma liga de 2024 como "liga
// anterior"). Anos novos entram sozinhos.
const PLACAR_PRIMEIRA_TEMPORADA_SLEEPER = 2025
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

// O Sleeper já fechou a semana (AutoSubs aplicados)?
function sleeperFechouSemana_(leagueId, semana) {
  const liga = fetchSleeper2026(`/league/${leagueId}`)
  return Number(liga && liga.settings && liga.settings.last_scored_leg) >= Number(semana)
}

// Chamada pela automação. Devolve { ok } | { reimportou, texto }
function verificaPlacarDaSemana_() {
  if (!placarDisponivel_()) return { ok: true }
  const semana = ultimaSemanaEncerrada2026_(Date.now())
  if (semana < 1 || semana > CONFIG_2026.TOTAL_WEEKS) return { ok: true }
  const ano = CONFIG_2026.YEAR
  // Antes de o Sleeper fechar, o placar dele ainda não tem os AutoSubs: não
  // adianta comparar (e o anotado na aba AUTOSUB pareceria "diferente")
  if (!sleeperFechouSemana_(CONFIG_2026.SLEEPER_LEAGUE_ID, semana)) return { ok: true }
  if (typeof registraEventoSleeper2026_ === 'function') registraEventoSleeper2026_(semana, 'Sleeper fechou a semana (visto na conferência)')
  const c = conferePlacarSleeper_(ano, semana)
  if (c.erro) { Logger.log(`[PLACAR] ${c.erro}. Sigo com o placar da planilha.`); return { ok: true } }
  if (!c.diferencas.length) return { ok: true }
  Logger.log(`[PLACAR] A semana ${semana} mudou no Sleeper depois da importação:\n  ${c.diferencas.join('\n  ')}`)
  const r = reimportaSemana_(ano, semana)
  return r.ok ? { reimportou: true, texto: r.texto } : { ok: true }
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

// Compara a planilha com o Sleeper de agora (pontos de cada time)
function conferePlacarSleeper_(ano, semana, leagueId, playerDict) {
  const { linhas } = linhasDaSemana_(ano, semana)
  if (!linhas.length) return { erro: `Semana ${semana} de ${ano} não está na planilha` }
  let sleeper
  try {
    sleeper = scrapeSleeperWeekData2026(Number(semana), playerDict || getPlayerDict2026(), leagueId)
  } catch (e) {
    return { erro: `Sleeper não respondeu (${e.message})` }
  }
  if (!sleeper || !Object.keys(sleeper).length) return { erro: `Sleeper não devolveu os confrontos da semana ${semana} de ${ano}` }
  const times = {}
  Object.values(sleeper).forEach(m => [m.teamA, m.teamB].forEach(t => { times[t.teamName] = t }))

  const diferencas = [], detalhes = [], semPar = []
  linhas.forEach(l => {
    const s = times[l.time]
    if (!s) { semPar.push(l.time); return }
    if (Math.abs(l.pf - s.pf) <= 0.005) return
    const adversario = String(l.valores[3]).trim()
    const oppS = times[adversario], oppL = linhas.find(x => x.time === adversario)
    const viraResultado = Boolean(oppS && oppL && Math.sign(l.pf - oppL.pf) !== Math.sign(s.pf - oppS.pf))
    const trocas = []
    s.starters.forEach((p, k) => {
      const nome = String(p.name || '').trim(), antes = l.titulares[k] || ''
      if (nome !== antes && nome !== '--empty--') trocas.push(`${antes || '(vazio)'} → ${nome}`)
    })
    diferencas.push(`${l.time}: planilha ${l.pf.toFixed(2)} x Sleeper ${s.pf.toFixed(2)}${trocas.length ? ` (titulares: ${trocas.join(', ')})` : ''}`)
    detalhes.push({ time: l.time, adversario, planilha: l.pf, sleeper: s.pf, trocas: trocas.join(', '), viraResultado })
  })
  return { diferencas, detalhes, semPar, sleeper }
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
  if (!sleeperFechouSemana_(CONFIG_2026.SLEEPER_LEAGUE_ID, semana)) {
    Logger.log(`[PLACAR] O Sleeper ainda não fechou a semana ${semana}: o placar dele ainda pode mudar (AutoSub). Rode de novo mais tarde.`)
    return
  }
  const c = conferePlacarSleeper_(CONFIG_2026.YEAR, semana)
  if (c.erro) { Logger.log(`[PLACAR] ${c.erro}`); return }
  if (!c.diferencas.length) { Logger.log(`[PLACAR] Semana ${semana}: a planilha já bate com o Sleeper.`); return }
  Logger.log(`[PLACAR] Diferenças:\n  ${c.diferencas.join('\n  ')}`)
  const r = reimportaSemana_(CONFIG_2026.YEAR, semana)
  // Os textos ficam para uma execução nova (com os 6 min inteiros), daqui a ~1 min
  if (r.ok && typeof agendaAuto_ === 'function') {
    agendaAuto_(60 * 1000)
    Logger.log('[PLACAR] A automação de IA reescreve os textos numa execução nova, em 1 a 2 minutos.')
  }
}

// Ligas do Sleeper por temporada, seguindo a liga anterior (2026 → 2025 → ...)
function ligasDoSleeper_() {
  const mapa = {}
  let id = CONFIG_2026.SLEEPER_LEAGUE_ID
  for (let n = 0; id && id !== '0' && n < 8; n++) {
    const l = fetchSleeper2026(`/league/${id}`)
    if (!l) break
    if (Number(l.season) >= PLACAR_PRIMEIRA_TEMPORADA_SLEEPER) mapa[String(l.season)] = { id: String(id), fechada: Number(l.settings && l.settings.last_scored_leg) || 0 }
    id = l.previous_league_id
  }
  return mapa
}

// Confere todas as semanas do Sleeper que estão na planilha. Só lê: o
// resultado vai para a aba _AUDITORIA_PLACAR (refeita a cada execução)
function auditaPlacaresSleeper() {
  if (!placarDisponivel_()) throw new Error('Precisa do rotina-semanal-2026.gs no mesmo projeto.')
  const ligas = ligasDoSleeper_()
  Logger.log(`[AUDITORIA] Temporadas no Sleeper: ${Object.keys(ligas).sort().join(', ')}`)
  const values = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('GAME_FACTS_ALL').getDataRange().getValues()
  const semanas = new Set()
  const puladas = new Set()
  values.slice(1).forEach(r => {
    const season = String(parseInt(r[0]))
    if (!ligas[season]) return
    const rotulo = String(r[1]).replace(/^'/, '').trim()
    if (!/^\d+$/.test(rotulo)) { puladas.add(`${season} ${rotulo}`); return }
    if (Number(rotulo) > ligas[season].fechada) return // o Sleeper ainda não fechou
    semanas.add(`${season}|${rotulo}`)
  })
  const ordem = Array.from(semanas).sort((a, b) => { const [sa, wa] = a.split('|').map(Number), [sb, wb] = b.split('|').map(Number); return sa - sb || wa - wb })
  const dict = getPlayerDict2026()
  const linhas = [['Season', 'Week', 'Time', 'Adversário', 'PF planilha', 'PF Sleeper', 'Diferença', 'Titulares (planilha → Sleeper)', 'Muda o vencedor?']]
  const problemas = [], semPar = new Set()
  const inicio = Date.now()
  let conferidas = 0
  for (const k of ordem) {
    if (Date.now() - inicio > 4.5 * 60 * 1000) { problemas.push(`Parei por tempo depois de ${conferidas} semanas: rode de novo para continuar (as já conferidas são refeitas).`); break }
    const [season, week] = k.split('|')
    const c = conferePlacarSleeper_(Number(season), Number(week), ligas[season].id, dict)
    conferidas++
    if (c.erro) { problemas.push(c.erro); continue }
    c.semPar.forEach(t => semPar.add(`${season}: ${t}`))
    c.detalhes.forEach(d => linhas.push([season, week, d.time, d.adversario, d.planilha, d.sleeper, Number((d.sleeper - d.planilha).toFixed(2)), d.trocas, d.viraResultado ? 'SIM' : 'não']))
  }
  const ss = SpreadsheetApp.getActiveSpreadsheet()
  let sh = ss.getSheetByName(PLACAR_ABA_AUDITORIA)
  if (!sh) sh = ss.insertSheet(PLACAR_ABA_AUDITORIA)
  sh.clear()
  sh.getRange(1, 1, linhas.length, linhas[0].length).setValues(linhas)
  sh.getRange(1, 1, 1, linhas[0].length).setFontWeight('bold')
  const n = linhas.length - 1
  const confrontos = new Set(linhas.slice(1).map(r => `${r[0]}|${r[1]}|${[r[2], r[3]].sort().join('|')}`)).size
  const porTemporada = {}
  ordem.slice(0, conferidas).forEach(k => { const t = k.split('|')[0]; porTemporada[t] = (porTemporada[t] || 0) + 1 })
  Logger.log(`[AUDITORIA] Semanas conferidas por temporada: ${Object.keys(porTemporada).map(t => `${t}: ${porTemporada[t]}`).join(', ') || 'nenhuma'}.`)
  Logger.log(`[AUDITORIA] ${conferidas} semana(s) conferida(s). ${n ? `${confrontos} confronto(s) com placar diferente do Sleeper (detalhes na aba ${PLACAR_ABA_AUDITORIA}):\n  ` + linhas.slice(1).map(r => `${r[0]} W${r[1]} ${r[2]}: ${r[4]} x ${r[5]}${r[8] === 'SIM' ? ' (MUDA O VENCEDOR)' : ''}`).join('\n  ') : 'Tudo bate com o Sleeper.'}`)
  if (puladas.size) Logger.log(`[AUDITORIA] Semanas com rótulo duplo (não conferidas): ${Array.from(puladas).join(', ')}`)
  if (semPar.size) Logger.log(`[AUDITORIA] Times da planilha que não casaram com o Sleeper pelo nome (não conferidos): ${Array.from(semPar).join(', ')}`)
  problemas.forEach(p => Logger.log(`[AUDITORIA] ${p}`))
}

// Corrige todas as semanas listadas na aba _AUDITORIA_PLACAR (rode depois da
// auditoria). Semana que já bate com o Sleeper é pulada; se o tempo acabar,
// rode de novo para continuar.
function corrigeSemanasDaAuditoria() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PLACAR_ABA_AUDITORIA)
  if (!sh || sh.getLastRow() < 2) { Logger.log('[CORREÇÃO] A aba _AUDITORIA_PLACAR está vazia: rode auditaPlacaresSleeper() antes.'); return }
  const semanas = Array.from(new Set(sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().map(r => `${parseInt(r[0])}|${parseInt(r[1])}`)))
  const inicio = Date.now()
  for (const k of semanas) {
    if (Date.now() - inicio > 3.5 * 60 * 1000) { Logger.log('[CORREÇÃO] Tempo quase no limite: rode corrigeSemanasDaAuditoria() de novo para continuar.'); return }
    const [ano, semana] = k.split('|').map(Number)
    Logger.log(`[CORREÇÃO] ${ano} semana ${semana}...`)
    corrigeSemanaAntiga(ano, semana)
  }
  Logger.log('[CORREÇÃO] Semanas da auditoria corrigidas. Os textos apagados são reescritos pela automação em 1 a 2 minutos.')
}

// Corrige uma semana antiga apontada pela auditoria: atualiza, nas próprias
// linhas, placar, resultado, margem, titulares e reservas dos confrontos que
// mudaram, apaga recap e nota deles (a automação reescreve) e recalcula H2H e
// Power Ranking. Guarda cópia das linhas na aba _BACKUP_PLACAR.
function corrigeSemanaAntiga(ano, semana) {
  ano = Number(ano); semana = Number(semana)
  if (!ano || !semana) throw new Error('Use assim: corrigeSemanaAntiga(2026, 9)')
  if (!placarDisponivel_()) throw new Error('Precisa do rotina-semanal-2026.gs no mesmo projeto.')
  if (ano === CONFIG_2026.YEAR && semana === ultimaSemanaEncerrada2026_(Date.now())) return corrigePlacarDaSemana()
  const liga = ligasDoSleeper_()[String(ano)]
  if (!liga) throw new Error(`Não achei a liga de ${ano} no Sleeper.`)
  const c = conferePlacarSleeper_(ano, semana, liga.id, getPlayerDict2026())
  if (c.erro) { Logger.log(`[CORREÇÃO] ${c.erro}`); return }
  if (!c.diferencas.length) { Logger.log(`[CORREÇÃO] ${ano} semana ${semana}: já bate com o Sleeper.`); return }

  const { sheet, linhas, iRecap, iNote } = linhasDaSemana_(ano, semana)
  const times = {}
  Object.values(c.sleeper).forEach(m => [m.teamA, m.teamB].forEach(t => { times[t.teamName] = t }))
  const afetados = new Set()
  c.detalhes.forEach(d => { afetados.add(d.time); afetados.add(d.adversario) })
  const alvo = linhas.filter(l => afetados.has(l.time))

  const ss = SpreadsheetApp.getActiveSpreadsheet()
  let backup = ss.getSheetByName(PLACAR_ABA_BACKUP)
  if (!backup) { backup = ss.insertSheet(PLACAR_ABA_BACKUP); backup.hideSheet() }
  backup.getRange(backup.getLastRow() + 1, 1, alvo.length, alvo[0].valores.length).setValues(alvo.map(l => l.valores))

  const viradas = []
  alvo.forEach(l => {
    const v = l.valores
    const main = times[l.time], opp = times[String(v[3]).trim()]
    if (!main || !opp) return
    const recs = {}
    recs[main.teamName] = { regStreakNum: v[10], totStreakNum: v[11] }
    recs[opp.teamName] = { regStreakNum: v[13], totStreakNum: v[14] }
    const nova = buildHorizontalRow2026(ano, v[1], main, opp, v[8], v[9], recs)
    if (String(nova[6]) !== l.resultado) viradas.push(`${l.time}: ${l.resultado} → ${nova[6]}`)
    sheet.getRange(l.linha, 5, 1, 4).setValues([nova.slice(4, 8)])      // PF, PA, resultado, margem
    sheet.getRange(l.linha, 13).setValue(nova[12])                       // máximo possível do time
    sheet.getRange(l.linha, 16).setValue(nova[15])                       // máximo possível do adversário
    sheet.getRange(l.linha, 17, 1, 84).setValues([nova.slice(16, 100)])  // titulares e reservas dos dois
    if (iRecap >= 0) sheet.getRange(l.linha, iRecap + 1).setValue('')
    if (iNote >= 0) sheet.getRange(l.linha, iNote + 1).setValue('')
  })
  SpreadsheetApp.flush()
  // Mesmos recálculos da rotina semanal (as funções ficam em outros arquivos)
  if (typeof updateH2HColumns2026 === 'function') executaEtapa_('Colunas H2H da GAME_FACTS_ALL', updateH2HColumns2026)
  if (typeof updateHeadToHeadStats === 'function') executaEtapa_('Aba de Head-to-Head', updateHeadToHeadStats)
  if (typeof calculatePowerRankingsV2 === 'function') executaEtapa_('Power Rankings', calculatePowerRankingsV2)
  const msg = `${ano} semana ${semana} corrigida pelo Sleeper:\n  ${c.diferencas.join('\n  ')}` +
    (viradas.length ? `\n\nATENÇÃO, o vencedor mudou (${viradas.join('; ')}). As colunas de sequência (streak) desta semana e das seguintes não são recalculadas automaticamente: me avise para ajustarmos.` : '') +
    '\n\nRecap e nota desses confrontos foram apagados: a automação de IA reescreve. A matéria daquela rodada não é alterada.'
  Logger.log(`[CORREÇÃO] ${msg}`)
  avisaPlacar_(`Tapitas: ${ano} semana ${semana} corrigida`, msg)
  // Os textos apagados são reescritos numa execução nova, daqui a ~1 min
  if (typeof agendaAuto_ === 'function') agendaAuto_(60 * 1000)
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
