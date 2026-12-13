// Consolação da Tapitas League (formato novo, desde 2026). O Sleeper só deixa
// duas semanas de consolação, então os jogos são montados por esta regra, a
// partir dos 4 times fora dos playoffs (seeds 7 a 10) e dos pontos de cada
// time no Sleeper (ele pontua todo mundo, mesmo quem está sem jogo):
//
//   1ª semana de playoff (15): 7º x 8º → vencedor termina em 7º  ("7th Place")
//                              9º x 10º → perdedor vai pro Unicórnio Bowl
//                                         ("Consolation Bracket")
//   2ª semana (16): perdedor do 7x8 x vencedor do 9x10 → vencedor termina em
//                   8º ("8th Place"); o perdedor vai pro Unicórnio Bowl
//   3ª semana (17): perdedor do 9x10 x perdedor do jogo do 8º → perdedor é o
//                   Unicórnio (10º), vencedor o 9º ("Unicórnio")
//
// Empate: avança o time de seed melhor.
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

// Seeds 7 a 10: os times fora do bracket principal, pela campanha da
// temporada regular (vitórias, empate vale meia, depois pontos feitos), como o
// Sleeper ordena. Devolve 4 roster_id (texto) do 7º ao 10º, ou null.
export function consolationSeeds(rosters, winnersBracket) {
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
