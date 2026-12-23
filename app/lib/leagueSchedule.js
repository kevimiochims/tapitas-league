import { cached, fetchJson } from './cache'
import { getSheetRows } from './sheets'
import { getLeagueRosters, getSheetNames, getSleeperLeagueId } from './leagueRosters'
import { getNflState, getSleeperPlayers } from './sleeper'
import { getScoreboard } from './espn'
import { isWeekFinal } from './nflCalendar'
import { getLivePoints, getProjectedPoints } from './liveStats'
import { CONSOLATION_FORMAT_SINCE, bracketRoundGames, consolationGames, consolationSeeds, playoffGameType, pointsByRoster, seedsFromSheet } from './consolation'

// Calendário e placares da Tapitas League por semana.
// - Semanas já registradas na planilha (GAME_FACTS_ALL): placar final da planilha.
// - Semana em andamento e semanas futuras: confrontos e pontos ao vivo do Sleeper.

// Endereço da liga da temporada atual no Sleeper (achada sozinha a cada ano)
const leagueBase = async () => `https://api.sleeper.app/v1/league/${await getSleeperLeagueId()}`

export function getLeagueInfo() {
  return cached('sleeper:league-info', 3600, async () => {
    const l = await fetchJson(await leagueBase())
    return {
      season: String(l?.season || ''),
      status: l?.status || null,
      playoffWeekStart: Number(l?.settings?.playoff_week_start) || null,
      lastWeek: Number(l?.settings?.last_scored_leg) || null,
    }
  })
}

const num = v => {
  const n = Number(String(v ?? '').replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}

function weekNumbers(label) {
  return (String(label || '').match(/\d+/g) || []).map(Number)
}

function sheetGameType(row) {
  const raw = String(row?.GameType || row?.gameType || row?.GameStage || '').trim()
  return raw && !/^reg/i.test(raw) ? raw : null
}

// Confrontos de uma semana na planilha (uma linha por time; juntamos os pares)
async function getSheetWeek(season, week) {
  const rows = await getSheetRows('GAME_FACTS_ALL')
  const pairs = new Map()
  rows.forEach(r => {
    if (Number(r?.Season) !== Number(season) || !weekNumbers(r?.Week).includes(week)) return
    const team = String(r?.Team || '').trim()
    const opp = String(r?.Opponent || '').trim()
    if (!team || !opp) return
    const key = [team, opp].sort().join('|')
    if (pairs.has(key)) return
    pairs.set(key, {
      week: String(r?.Week || week).trim(),
      gameType: sheetGameType(r),
      teams: [
        { team, score: num(r?.PF ?? r?.Score) },
        { team: opp, score: num(r?.PA ?? r?.OpponentScore) },
      ],
    })
  })
  return Array.from(pairs.values()).filter(p => p.teams.some(t => t.score > 0))
}

// Confrontos de uma semana no Sleeper (pares pelo matchup_id)
// closedThrough (opcional): a última semana que já se sabe que está fechada
// (ex.: importada na planilha com o placar final), mesmo que o Sleeper ainda
// não tenha fechado. Os textos de IA usam isso logo depois da importação.
export function getSleeperWeek(week, { closedThrough = 0 } = {}) {
  // Pontos ao vivo: guarda 30s. Os pontos de cada jogador vêm das
  // estatísticas ao vivo (mais rápidas que o endpoint de confrontos), com a
  // projeção da semana junto.
  return cached(`sleeper:matchups:${week}:${closedThrough || 0}`, 30, async () => {
    const BASE = await leagueBase()
    const info = await getLeagueInfo().catch(() => null)
    const season = info?.season
    const [entries, rosters, live, proj] = await Promise.all([
      fetchJson(`${BASE}/matchups/${week}`),
      getLeagueRosters(),
      season ? getLivePoints(season, week).catch(() => new Map()) : new Map(),
      season ? getProjectedPoints(season, week).catch(() => new Map()) : new Map(),
    ])
    const teamByRoster = new Map(rosters.filter(r => r.rosterId != null).map(r => [String(r.rosterId), r.team]))
    const groups = new Map()
    // Todos os times da semana, com ou sem jogo no Sleeper (a consolação usa
    // times que o Sleeper deixa sem jogo)
    const byRoster = new Map()
    ;(Array.isArray(entries) ? entries : []).forEach(e => {
      if (e?.roster_id == null) return
      const starters = (e.starters || []).map(String)
      const players = (e.players || []).map(String)
      // Pontos de cada jogador: estatística ao vivo quando existir
      const playersPoints = { ...(e.players_points || {}) }
      players.forEach(id => { if (live.has(id)) playersPoints[id] = live.get(id) })
      const startersPoints = starters.map((id, k) => (live.has(id) ? live.get(id) : (e.starters_points || [])[k] ?? 0))
      const liveScore = Math.round(startersPoints.reduce((sum, p) => sum + (Number(p) || 0), 0) * 100) / 100
      const projections = {}
      players.forEach(id => { if (proj.has(id)) projections[id] = proj.get(id) })
      const side = {
        team: teamByRoster.get(String(e.roster_id)) || `Team ${e.roster_id}`,
        rosterId: e.roster_id,
        // Ajuste manual do comissário (custom_points) continua valendo
        score: e.custom_points != null ? num(e.custom_points) : (live.size ? liveScore : num(e.points)),
        projected: Math.round(starters.reduce((sum, id) => sum + (proj.get(id) || 0), 0) * 100) / 100,
        starters,
        players,
        startersPoints,
        playersPoints,
        projections,
      }
      byRoster.set(String(e.roster_id), side)
      if (e.matchup_id == null) return
      if (!groups.has(e.matchup_id)) groups.set(e.matchup_id, [])
      groups.get(e.matchup_id).push(side)
    })
    // Playoffs e consolação antes de o Sleeper fechar a semana anterior: os
    // confrontos dele ainda são provisórios (tabela da temporada regular)
    const lastRegular = info?.playoffWeekStart ? info.playoffWeekStart - 1 : 17
    const lastClosed = Math.max(Number(info?.lastWeek) || 0, Number(closedThrough) || 0)
    if (week > lastRegular && lastClosed < week - 1) return []
    let games = Array.from(groups.entries())
      .filter(([, teams]) => teams.length === 2)
      .map(([matchupId, teams]) => ({ matchupId, week: String(week), gameType: null, teams }))
    // Consolação do formato novo: os jogos do Sleeper com esses 4 times saem e
    // entram os da regra (app/lib/consolation.js). Os de playoff ficam como o
    // Sleeper mandou, só ganham o nome (Wild Card, Conf Finals...).
    const plan = await getConsolationPlan(info, week, teamByRoster).catch(err => { console.error('[consolation]', err.message); return null })
    // Playoffs pelo chaveamento oficial do Sleeper: logo depois da temporada
    // regular, os confrontos (matchup_id) da semana ainda são os provisórios
    const bracketGames = week > lastRegular ? await getBracketGames(week - lastRegular, lastClosed).catch(() => []) : []
    if (bracketGames.length) {
      const inConsolation = new Set(plan ? plan.seeds : [])
      games = bracketGames
        .filter(g => !g.teams.some(id => inConsolation.has(id)))
        .map((g, k) => ({ matchupId: `P${k + 1}`, week: String(week), gameType: g.gameType, gameStage: 'Playoffs', teams: g.teams.map(id => byRoster.get(id)) }))
        .filter(g => g.teams.every(Boolean))
    }
    if (plan) {
      const inConsolation = new Set(plan.seeds)
      if (!bracketGames.length) games = games
        .filter(g => !g.teams.some(t => inConsolation.has(String(t.rosterId))))
        .map(g => ({ ...g, gameType: playoffGameType(plan.round, g.matchupId), gameStage: 'Playoffs' }))
      plan.games.forEach((g, k) => {
        const teams = g.teams.map(id => byRoster.get(id))
        if (teams.every(Boolean)) games.push({ matchupId: `C${k + 1}`, week: String(week), gameType: g.gameType, gameStage: 'Consolation', teams })
      })
    }
    return games
  })
}

// Jogos de uma rodada do chaveamento dos playoffs (1 = Wild Card, 2 = Conf
// Finals e 5th Place, 3 = Tapitas Bowl e 3rd Place), só com os dois times
// definidos: [{ teams: [roster_id, roster_id], gameType }]
async function getBracketGames(round, lastClosed) {
  const BASE = await leagueBase()
  const info = await getLeagueInfo().catch(() => null)
  const start = Number(info?.playoffWeekStart) || 15
  const bracket = await cached('sleeper:winners-bracket', 300, () => fetchJson(`${BASE}/winners_bracket`))
  // Pontos das rodadas anteriores já fechadas (para quem avançou, se o
  // Sleeper ainda não preencheu o chaveamento)
  const points = {}
  for (let r = 1; r < round; r++) {
    const week = start + r - 1
    if (lastClosed >= week) {
      points[r] = pointsByRoster(await cached(`sleeper:matchups-raw:${week}`, 600, () => fetchJson(`${BASE}/matchups/${week}`)))
    }
  }
  return bracketRoundGames(bracket, round, r => points[r] || null)
}

// Jogos da consolação (semanas 15 a 17) da temporada atual, ou null.
// Seeds: aba CONSOLACAO (se preenchida) ou a campanha no Sleeper.
async function getConsolationPlan(info, week, teamByRoster) {
  const season = Number(info?.season)
  const start = Number(info?.playoffWeekStart)
  if (!season || season < CONSOLATION_FORMAT_SINCE || !start) return null
  const round = week - start
  if (round < 0 || round > 2) return null
  const BASE = await leagueBase()
  const seeds = await getConsolationSeeds(season, teamByRoster, start)
  if (!seeds) return null
  const earlier = await Promise.all(Array.from({ length: round }, (_, k) =>
    cached(`sleeper:matchups-raw:${start + k}`, 600, () => fetchJson(`${BASE}/matchups/${start + k}`))))
  const games = consolationGames(seeds, round, earlier.map(pointsByRoster))
  return games ? { seeds, games, round } : null
}

// Seeds 7 a 10: aba CONSOLACAO (se tiver linhas da temporada) ou os jogos da
// semana 15 no Sleeper (ajustados pelo comissário), ou a campanha
function getConsolationSeeds(season, teamByRoster, start) {
  return cached(`league:consolation-seeds:${season}`, 600, async () => {
    // Aba que talvez não exista: falha vira "sem aba" (e fica guardada)
    const rows = await getSheetRows('CONSOLACAO').catch(() => [])
    const rosterByTeam = new Map(Array.from(teamByRoster).map(([id, team]) => [team, id]))
    const fromSheet = seedsFromSheet(rows, season, rosterByTeam)
    if (fromSheet) return fromSheet
    const BASE = await leagueBase()
    const [rosters, bracket, firstWeek] = await Promise.all([
      fetchJson(`${BASE}/rosters`),
      fetchJson(`${BASE}/winners_bracket`),
      fetchJson(`${BASE}/matchups/${start}`),
    ])
    return consolationSeeds(rosters, bracket, firstWeek)?.seeds || null
  })
}

// Estado do jogo da NFL de um jogador (ID do Sleeper) na rodada atual:
// 'pre' (ainda vai jogar) · 'in' (em campo) · 'post' (já jogou) · 'bye'
async function getStarterGameState() {
  const [board, players] = await Promise.all([getScoreboard().catch(() => ({ games: [] })), getSleeperPlayers().catch(() => new Map())])
  const byTeam = new Map()
  board.games.forEach(g => [g.home.team, g.away.team].filter(Boolean).forEach(t => byTeam.set(t, g.state)))
  if (!byTeam.size) return () => null
  return id => byTeam.get(players.get(String(id))?.team) || 'bye'
}

// Função que diz se um jogador (ID do Sleeper) está num jogo da NFL em andamento
async function getLiveStarterCheck() {
  const stateOf = await getStarterGameState()
  return id => stateOf(id) === 'in'
}

// Ainda tem jogo da NFL por jogar (ou rolando) nesta semana? Só olhamos a
// semana em destaque: é ela que pode ter o Monday Night pendente. Serve de
// trava para o calendário e para uma semana que entrou na planilha antes da
// hora: enquanto houver jogo pendente, o confronto não é Final.
async function nflWeekPending(season, week, currentWeek) {
  if (!season || !week || week !== currentWeek) return false
  const board = await getScoreboard({ week, season }).catch(() => null)
  const games = board?.games || []
  return games.length > 0 && games.some(g => g.state !== 'post')
}

// Semana da liga: status (final / current / upcoming) + confrontos
export async function getLeagueWeek(requestedWeek) {
  const [info, state] = await Promise.all([getLeagueInfo().catch(() => null), getNflState().catch(() => null)])
  const season = info?.season || state?.season
  const currentWeek = state?.seasonType === 'regular' || state?.seasonType === 'post' ? state.week : null
  const week = Number(requestedWeek) || currentWeek || 1

  const [sheet, pending] = await Promise.all([
    season ? getSheetWeek(season, week).catch(() => []) : [],
    nflWeekPending(season, week, currentWeek),
  ])
  if (sheet.length && !pending) {
    return { season, week, currentWeek, source: 'sheet', status: 'final', matchups: sheet }
  }

  const sleeper = await getSleeperWeek(week).catch(err => { console.error('[league-week]', err.message); return [] })
  // final: semana encerrada · current: semana em andamento · upcoming: futura
  const final = !pending && (state?.seasonStartDate ? isWeekFinal(state.seasonStartDate, week) : !currentWeek || week < currentWeek)
  const status = final ? 'final' : week === currentWeek ? 'current' : 'upcoming'
  const stateOf = status === 'current' ? await getStarterGameState() : null
  const starterIds = t => t.starters.filter(id => id && id !== '0')
  const matchups = sleeper.map(m => ({
    ...m,
    // "Live" só quando há jogo da NFL rolando com algum titular do confronto
    live: Boolean(stateOf && m.teams.some(t => starterIds(t).some(id => stateOf(id) === 'in'))),
    // Na lista resumida não mandamos a escalação completa; só quantos
    // titulares ainda vão jogar e quantos estão em campo
    teams: m.teams.map(({ starters, startersPoints, playersPoints, players, projections, ...t }) => (stateOf
      ? { ...t, toPlay: starterIds({ starters }).filter(id => stateOf(id) === 'pre').length, playing: starterIds({ starters }).filter(id => stateOf(id) === 'in').length }
      : t)),
  }))
  return { season, week, currentWeek, source: 'sleeper', status, live: matchups.some(m => m.live), matchups }
}

// Confronto completo do Sleeper (escalação e pontos por jogador) para a página Matchups
export async function getSleeperMatchup(week, team) {
  const list = await getSleeperWeek(week)
  const key = String(team || '').toLowerCase()
  return list.find(m => m.teams.some(t => t.team.toLowerCase() === key)) || null
}

// Números no formato da planilha (vírgula decimal), como a página Matchups espera
const br = n => (Number(n) || 0).toFixed(2).replace('.', ',')

// Nome no formato do GAME_FACTS_ALL: completo ("Alvin Kamara"); defesa pelo
// apelido ("Broncos")
function sheetStyleName(name, pos) {
  const parts = String(name || '').trim().split(/\s+/)
  if (pos === 'DEF' && parts.length >= 2) return parts[parts.length - 1]
  return String(name || '').trim()
}

// Linhas no formato da aba GAME_FACTS_ALL para a semana em andamento (e alguma
// semana já encerrada que ainda não foi para a planilha), montadas com as
// escalações do Sleeper. A página Matchups junta essas linhas às da planilha só
// para exibir o confronto; elas não entram em estatísticas.
export function getSleeperSeasonRows() {
  return cached('league:sleeper-rows', 30, async () => {
    const [info, state, sheetRows, sheetNames, players] = await Promise.all([
      getLeagueInfo(),
      getNflState().catch(() => null),
      getSheetRows('GAME_FACTS_ALL'),
      getSheetNames(),
      getSleeperPlayers(),
    ])
    const season = info.season
    if (!season) return []
    const lastRegular = info.playoffWeekStart ? info.playoffWeekStart - 1 : 17
    // Playoffs e consolação (3 semanas depois da temporada regular) também
    // aparecem ao vivo, como as outras semanas
    const lastSeasonWeek = info.playoffWeekStart ? info.playoffWeekStart + 2 : 17
    const currentWeek = state?.seasonType === 'regular' ? state.week : state?.seasonType === 'pre' ? 1 : null
    // Semana em destaque com jogo da NFL ainda por jogar: segue ao vivo pelo
    // Sleeper mesmo que já tenha linhas na planilha (a página Matchups dá
    // preferência a estas linhas enquanto o confronto não termina)
    const pending = await nflWeekPending(season, currentWeek, currentWeek)
    const inSheet = new Set(sheetRows
      .filter(r => Number(r?.Season) === Number(season) && num(r?.PF) > 0)
      .flatMap(r => weekNumbers(r?.Week)))
    if (pending) inSheet.delete(currentWeek)
    // Todas as semanas da temporada que ainda não estão (terminadas) na planilha
    const startWeek = 1

    const name = id => {
      const info = players.get(id)
      return sheetNames.get(id) || sheetStyleName(info?.name || id, info?.pos)
    }
    const rows = []
    const weeks = []
    // Só até a semana em andamento: semanas futuras não entram (nada de 0 a 0
    // no game log nem confrontos que ainda não aconteceram)
    const lastWeek = Math.min(lastSeasonWeek, currentWeek || 0)
    for (let week = startWeek; week <= lastWeek; week++) if (!inSheet.has(week)) weeks.push(week)
    const allMatchups = await Promise.all(weeks.map(w => getSleeperWeek(w).catch(() => [])))
    const isLive = currentWeek && weeks.includes(currentWeek) ? await getLiveStarterCheck() : () => false
    // Jogo da NFL de cada time na semana em andamento: estado (pre/in/post) e
    // rótulo (horário do kickoff ou relógio do jogo), para a página Matchups
    // mostrar quem está em campo, quem já jogou e quem ainda vai jogar
    const gameByNflTeam = new Map()
    if (currentWeek && weeks.includes(currentWeek)) {
      const board = await getScoreboard().catch(() => ({ games: [] }))
      ;(board.games || []).forEach(g => [g.home?.team, g.away?.team].filter(Boolean).forEach(t => gameByNflTeam.set(t, g)))
    }
    const gameState = (id, week) => {
      if (week !== currentWeek) return null
      const g = gameByNflTeam.get(players.get(String(id))?.team)
      if (!g) return { st: 'bye', label: 'Bye' }
      return g.state === 'in' ? { st: 'in', label: g.detail || 'Live' } : g.state === 'post' ? { st: 'post', label: 'Final' } : { st: 'pre', label: g.date || '' }
    }
    weeks.forEach((week, wi) => {
      const matchups = allMatchups[wi]
      const weekFinal = !(pending && week === currentWeek) && (state?.seasonStartDate ? isWeekFinal(state.seasonStartDate, week) : week < (currentWeek || 0))
      const weekStatus = weekFinal ? 'final' : week === currentWeek ? 'current' : 'upcoming'
      matchups.forEach(m => {
        const status = weekStatus === 'current' && m.teams.some(t => t.starters.some(isLive)) ? 'live' : weekStatus
        m.teams.forEach((t, i) => {
          const opp = m.teams[1 - i]
          const row = {
            Season: season,
            Week: String(week),
            Team: t.team,
            Opponent: opp.team,
            PF: br(t.score),
            PA: br(opp.score),
            Result: status === 'final' && (t.score || opp.score) ? (t.score > opp.score ? 'W' : t.score < opp.score ? 'L' : 'T') : '',
            GameType: week > lastRegular ? m.gameType || 'Playoffs Matchup' : 'Regular Season',
            GameStage: week > lastRegular ? m.gameStage || 'Playoffs' : 'Regular Season',
            Status: status,
            Source: 'sleeper',
            ProjPF: br(t.projected),
            ProjPA: br(opp.projected),
          }
          // Escalação do time (S/B) e do adversário (OS/OB), como na planilha
          const lineup = (side, starterPrefix, benchPrefix) => {
            const starters = side.starters.filter(id => id && id !== '0')
            // ID do Sleeper e estado do jogo de cada jogador (nomes abreviados repetem)
            const extra = (prefix, id) => {
              row[`${prefix}_Id`] = id
              const gs = gameState(id, week)
              if (gs) { row[`${prefix}_GS`] = gs.st; row[`${prefix}_GT`] = gs.label }
            }
            starters.forEach((id, k) => {
              extra(`${starterPrefix}${k + 1}`, id)
              row[`${starterPrefix}${k + 1}_Name`] = name(id)
              row[`${starterPrefix}${k + 1}_Pts`] = br(side.startersPoints?.[side.starters.indexOf(id)] ?? side.playersPoints?.[id])
              if (side.projections?.[id] != null) row[`${starterPrefix}${k + 1}_Proj`] = br(side.projections[id])
            })
            side.players.filter(id => !starters.includes(id)).forEach((id, k) => {
              extra(`${benchPrefix}${k + 1}`, id)
              row[`${benchPrefix}${k + 1}_Name`] = name(id)
              row[`${benchPrefix}${k + 1}_Pts`] = br(side.playersPoints?.[id])
              if (side.projections?.[id] != null) row[`${benchPrefix}${k + 1}_Proj`] = br(side.projections[id])
            })
          }
          lineup(t, 'S', 'B')
          lineup(opp, 'OS', 'OB')
          rows.push(row)
        })
      })
    })
    return rows
  })
}
