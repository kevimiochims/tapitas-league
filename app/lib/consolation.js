// Consolação da Tapitas League (formato novo, desde 2026). O Sleeper só deixa
// duas semanas de consolação; a liga usa três, com os 4 times fora dos
// playoffs (seeds 7 a 10):
//
//   1ª semana de playoff (15): 7º x 8º → vencedor termina em 7º  ("7th Place")
//                              9º x 10º → perdedor vai pro Unicórnio Bowl
//                                         ("Consolation Bracket")
//   2ª semana (16): perdedor do 7x8 x vencedor do 9x10 → vencedor termina em
//                   8º ("8th Place"); o perdedor vai pro Unicórnio Bowl
//   3ª semana (17): perdedor do 9x10 x perdedor do jogo do 8º → perdedor é o
//                   Unicórnio (10º), vencedor o 9º ("Unicórnio")
//
// De onde vêm os jogos:
// - Semana 15: dos confrontos do Sleeper (o comissário ajusta no app). Se o
//   Sleeper ainda estiver com o bracket padrão dele (7º x 10º e 8º x 9º), vale
//   a campanha (vitórias, depois pontos feitos). A aba CONSOLACAO, se tiver
//   linhas da temporada, manda em tudo.
// - Semanas 16 e 17: pela regra, com os pontos de cada time no Sleeper (ele
//   pontua todo mundo, mesmo sem jogo). O jogo certo da semana 16 bate com o
//   que o comissário colocar no app; o outro jogo do Sleeper é ignorado.
// Empate: avança o time de seed melhor.
//
// Os playoffs não passam por aqui: os confrontos saem do chaveamento oficial do
// Sleeper (winners_bracket; ver getBracketGames em leagueSchedule.js), porque
// os matchup_id da 1ª semana de playoff ficam provisórios por um ou dois dias.
// playoffGameType (nome pelo matchup_id) só vale se o chaveamento faltar.
//
// A MESMA regra está no Apps Script (apps-script/rotina-semanal-2026.gs,
// "CONSOLAÇÃO"). Mudou aqui, mude lá. scripts/test-consolation.mjs confere as
// duas com os dados de 2025.

export const CONSOLATION_FORMAT_SINCE = 2026
export const CONSOLATION_TYPES = ['7th Place', 'Consolation Bracket', '8th Place', 'Unicórnio']

const num = v => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

// Times que começam no bracket principal (com jogo na 1ª rodada ou de folga)
export function winnersBracketTeams(bracket) {
  const ids = new Set()
  ;(Array.isArray(bracket) ? bracket : []).forEach(m => {
    if (m?.t1 != null && !m?.t1_from) ids.add(String(m.t1))
    if (m?.t2 != null && !m?.t2_from) ids.add(String(m.t2))
  })
  return ids
}

// Times fora do bracket principal pela campanha da temporada regular
// (vitórias, empate vale meia, depois pontos feitos), como o Sleeper ordena.
// Devolve 4 roster_id (texto), do melhor ao pior, ou null.
export function consolationByRecord(rosters, winnersBracket) {
  const inPlayoffs = winnersBracketTeams(winnersBracket)
  if (!inPlayoffs.size) return null
  const out = (Array.isArray(rosters) ? rosters : [])
    .filter(r => r?.roster_id != null && !inPlayoffs.has(String(r.roster_id)))
    .map(r => {
      const s = r.settings || {}
      return {
        id: String(r.roster_id),
        wins: num(s.wins) + num(s.ties) / 2,
        pf: num(s.fpts) + num(s.fpts_decimal) / 100,
      }
    })
    .sort((a, b) => b.wins - a.wins || b.pf - a.pf || Number(a.id) - Number(b.id))
    .map(r => r.id)
  return out.length === 4 ? out : null
}

// Seeds 7 a 10 [7º, 8º, 9º, 10º]. firstWeekEntries: confrontos do Sleeper da
// 1ª semana de playoff. Se o Sleeper tem dois jogos entre esses 4 times e não
// é o padrão dele (melhor x pior), os jogos dele valem: o jogo do melhor
// time é o 7x8. Devolve { seeds, source: 'sleeper' | 'record' } ou null.
export function consolationSeeds(rosters, winnersBracket, firstWeekEntries) {
  const byRecord = consolationByRecord(rosters, winnersBracket)
  if (!byRecord) return null
  const rank = id => byRecord.indexOf(id)
  const groups = new Map()
  ;(Array.isArray(firstWeekEntries) ? firstWeekEntries : []).forEach(e => {
    const id = String(e?.roster_id)
    if (e?.matchup_id == null || rank(id) < 0) return
    if (!groups.has(e.matchup_id)) groups.set(e.matchup_id, [])
    groups.get(e.matchup_id).push(id)
  })
  const pairs = Array.from(groups.values()).filter(p => p.length === 2)
  if (pairs.length === 2) {
    const [best, , , worst] = byRecord
    const top = pairs.find(p => p.includes(best))
    if (top && !top.includes(worst)) {
      const other = pairs.find(p => p !== top)
      const ord = p => [...p].sort((a, b) => rank(a) - rank(b))
      return { seeds: [...ord(top), ...ord(other)], source: 'sleeper' }
    }
  }
  return { seeds: byRecord, source: 'record' }
}

// Nome do jogo de playoff pelo matchup_id do Sleeper (rodada 0, 1, 2 =
// semanas 15, 16, 17), igual à importação. null = jogo que não vale.
export function playoffGameType(round, matchupId) {
  const names = {
    0: { 1: 'Wild Card', 2: 'Wild Card' },
    1: { 1: 'Conf Finals', 2: 'Conf Finals', 3: '5th Place' },
    2: { 1: 'Tapitas Bowl', 2: '3rd Place' },
  }[round] || {}
  return names[Number(matchupId)] || null
}

// Aba CONSOLACAO da planilha (Season | Seed | Time), preenchida pelo Apps
// Script e corrigível na mão. Time = nome da franquia ou sigla do site.
const TEAM_ABBR = {
  HOW: 'Howmuch', MEG: 'I am Megatron', MON: 'Moneyball', 'O&R': 'Ocupa e Resiste', OR: 'Ocupa e Resiste',
  OLD: 'OldBrady', PAT: 'Patrolao Squad', PEQ: 'Pequers Verde', PEY: 'Peytao da Massa',
  SET: 'Rincao Settlers', HLE: 'H-Lera do Mahl',
}
const teamKey = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')

// rows: linhas da aba; rosterByTeam: Map(nome da franquia → roster_id)
export function seedsFromSheet(rows, season, rosterByTeam) {
  const byKey = new Map(Array.from(rosterByTeam || []).map(([team, id]) => [teamKey(team), String(id)]))
  const seeds = []
  ;(Array.isArray(rows) ? rows : []).forEach(r => {
    if (Number(r?.Season) !== Number(season)) return
    const seed = Number(String(r?.Seed || '').replace(/[^0-9]/g, ''))
    const raw = String(r?.Time || '').trim()
    const id = byKey.get(teamKey(TEAM_ABBR[raw.toUpperCase()] || raw))
    if (seed >= 7 && seed <= 10 && id) seeds[seed - 7] = id
  })
  return seeds.filter(Boolean).length === 4 && new Set(seeds).size === 4 ? seeds : null
}

// Pontos de cada time numa semana do Sleeper (todos os times, com ou sem jogo)
export function pointsByRoster(entries) {
  const map = new Map()
  ;(Array.isArray(entries) ? entries : []).forEach(e => {
    if (e?.roster_id == null) return
    map.set(String(e.roster_id), e.custom_points != null ? num(e.custom_points) : num(e.points))
  })
  return map
}

// Jogos de uma rodada do chaveamento dos playoffs (1 = Wild Card, 2 = Conf
// Finals e 5th Place, 3 = Tapitas Bowl e 3rd Place). O Sleeper leva algumas
// horas, depois de fechar a semana, para pôr no chaveamento quem avançou
// (t1/t2 vazios, só com t1_from/t2_from): nesse intervalo, o vencedor sai dos
// pontos da semana anterior. pointsOfRound(r) → Map roster_id → pontos da
// rodada r, só de semana já fechada (ou null). Empate: espera o Sleeper.
// Devolve [{ teams: [id, id], gameType }].
export function bracketRoundGames(bracket, round, pointsOfRound = () => null) {
  const list = Array.isArray(bracket) ? bracket : []
  const byM = new Map(list.map(m => [Number(m?.m), m]))
  const result = (m, depth) => {
    if (m.w != null && m.l != null) return { w: String(m.w), l: String(m.l) }
    const [a, b] = teamsOf(m, depth)
    const pts = a && b ? pointsOfRound(Number(m.r)) : null
    if (!pts) return null
    const pa = pts.get(a), pb = pts.get(b)
    if (pa == null || pb == null || pa === pb) return null
    return pa > pb ? { w: a, l: b } : { w: b, l: a }
  }
  const side = (t, from, depth) => {
    if (t != null) return String(t)
    if (!from || depth > 4) return null
    const m = byM.get(Number(from.w ?? from.l))
    const r = m ? result(m, depth + 1) : null
    return r ? (from.w != null ? r.w : r.l) : null
  }
  const teamsOf = (m, depth = 0) => [side(m.t1, m.t1_from, depth), side(m.t2, m.t2_from, depth)]
  return list
    .filter(m => Number(m?.r) === round)
    .map(m => {
      const [a, b] = teamsOf(m)
      const p = Number(m.p) || 0
      const gameType = round === 1 ? 'Wild Card'
        : round === 2 ? (p === 5 ? '5th Place' : 'Conf Finals')
          : p === 1 ? 'Tapitas Bowl' : p === 3 ? '3rd Place' : p === 5 ? '5th Place' : null
      return a && b && gameType ? { teams: [a, b], gameType } : null
    })
    .filter(Boolean)
}

// Jogos da consolação numa rodada (0, 1 ou 2 = semanas 15, 16 e 17).
// seeds: [7º, 8º, 9º, 10º]; points: [pontos da rodada 0, pontos da rodada 1]
// (Map roster_id → pontos), só os das rodadas anteriores são usados.
// Devolve [{ teams: [id, id], gameType }] com o time de seed melhor primeiro,
// ou null se faltar algum resultado.
export function consolationGames(seeds, round, points = []) {
  if (!Array.isArray(seeds) || seeds.length !== 4 || ![0, 1, 2].includes(round)) return null
  const ids = seeds.map(String)
  const rank = id => ids.indexOf(String(id))
  const order = (a, b) => (rank(a) <= rank(b) ? [a, b] : [b, a])
  const decide = ([a, b], pts) => {
    if (!pts || !pts.has(a) || !pts.has(b)) return null
    const pa = pts.get(a), pb = pts.get(b)
    const aWins = pa > pb || (pa === pb && rank(a) < rank(b))
    return aWins ? { w: a, l: b } : { w: b, l: a }
  }
  const [s7, s8, s9, s10] = ids
  const g7 = [s7, s8], g9 = [s9, s10]
  if (round === 0) {
    return [
      { teams: g7, gameType: '7th Place' },
      { teams: g9, gameType: 'Consolation Bracket' },
    ]
  }
  const r7 = decide(g7, points[0]), r9 = decide(g9, points[0])
  if (!r7 || !r9) return null
  const g8 = order(r7.l, r9.w)
  if (round === 1) return [{ teams: g8, gameType: '8th Place' }]
  const r8 = decide(g8, points[1])
  if (!r8) return null
  return [{ teams: order(r9.l, r8.l), gameType: 'Unicórnio' }]
}
