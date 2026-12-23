// Dossiê para os recaps de IA (Apps Script + Gemini).
//
// A ideia: o código calcula, a IA escreve. Aqui juntamos tudo o que a liga
// sabe sobre um confronto (ou um time, no Power Ranking) — histórico do
// confronto, recordes, sequências, campanha, títulos, transações, recaps
// anteriores — e transformamos em "ganchos" prontos. As piadas internas
// (LORE) ficam numa planilha privada e são somadas pelo Apps Script, não aqui.
// A IA não precisa fazer conta nenhuma: só escolher a história e contar.
//
// Regra de cronologia: só entram jogos até a semana pedida (nada do futuro),
// para que recaps de temporadas antigas não "saibam" o que veio depois.

import { getSheetRows } from './sheets'
import { getLeagueChain, getLeagueTransactions } from './leagueTransactions'
import { fetchJson } from './cache'
import { getLeagueInfo, getSleeperWeek } from './leagueSchedule'
import { buildSeasonPhase, renderSeasonPhase } from './seasonPhase'
import { noGameStatus } from './noGameStatus'

const ROSTER_CONFIG = {
  2014: { qb: 1, rb: 2, wr: 2, te: 1, flex: 1, k: 1, def: 1 },
  2015: { qb: 1, rb: 2, wr: 2, te: 1, flex: 1, k: 1, def: 1 },
  2016: { qb: 1, rb: 2, wr: 2, te: 1, flex: 1, k: 1, def: 1 },
  2021: { qb: 2, rb: 3, wr: 3, te: 1, flex: 2, k: 1, def: 1 },
  2022: { qb: 2, rb: 3, wr: 3, te: 1, flex: 2, k: 1, def: 1 },
  2023: { qb: 2, rb: 2, wr: 2, te: 1, flex: 3, k: 1, def: 1 },
}

function rosterSlots(season) {
  const year = Number(season)
  const key = Object.keys(ROSTER_CONFIG).map(Number).filter(y => y <= year).sort((a, b) => b - a)[0] || 2023
  const c = ROSTER_CONFIG[key]
  const slots = []
  const add = (pos, n) => { for (let i = 0; i < n; i++) slots.push(pos) }
  add('QB', c.qb); add('RB', c.rb); add('WR', c.wr); add('TE', c.te); add('FLEX', c.flex); add('K', c.k); add('DEF', c.def)
  return slots
}

// Números da planilha vêm com vírgula decimal ("123,45")
export function num(value) {
  if (value === null || value === undefined || value === '') return 0
  const cleaned = String(value).replace(/\./g, '').replace(',', '.').replace(/[^0-9.-]/g, '')
  const n = Number(cleaned)
  return Number.isNaN(n) ? 0 : n
}

const str = v => String(v ?? '').trim()
const norm = v => str(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const f2 = n => (Math.round(n * 100) / 100).toFixed(2)
const isDouble = g => /[-&]/.test(str(g.Week))
const weekNum = g => parseFloat(str(g.Week)) || 0
const stage = g => norm(g.GameStage)
const gtype = g => norm(g.GameType)
const isFinal = g => gtype(g) === 'tapitas bowl'
const isUnicorn = g => ['unicornio', 'unicorn'].includes(gtype(g))
const order = g => Number(str(g.Season)) * 100 + weekNum(g)
const resultOf = g => {
  const r = str(g.Result).toUpperCase()
  if (r) return r[0]
  const pf = num(g.PF), pa = num(g.PA)
  return pf > pa ? 'W' : pf < pa ? 'L' : 'T'
}
const field = (g, ...names) => { for (const n of names) if (g?.[n] !== undefined && g?.[n] !== '') return g[n]; return '' }
const ordinal = n => `${n}º`
// Para palavras femininas (pontuação, vitória): "a maior" / "a 3ª maior"
const rankF = (n, word) => (n === 1 ? `a ${word}` : `a ${n}ª ${word}`)

// Vaga do titular no texto do dossiê. A vaga FLEX fica de fora: estar no FLEX
// é estratégia do time (e a ordem das vagas na planilha já veio errada), então
// a IA não deve comentar em que vaga o jogador atuou.
const slotLabel = p => (p.slot && p.slot !== 'FLEX' ? ` (${p.slot})` : '')

// Jogadores de uma linha (titulares com a vaga, banco)
function lineup(g) {
  const slots = rosterSlots(g.Season)
  const starters = []
  for (let i = 1; i <= 15; i++) {
    const name = str(g[`S${i}_Name`])
    if (!name || name === '--empty--') continue
    starters.push({ name, pts: num(g[`S${i}_Pts`]), slot: slots[i - 1] || '' })
  }
  const bench = []
  for (let i = 1; i <= 10; i++) {
    const name = str(g[`B${i}_Name`])
    if (!name || name === '--empty--') continue
    bench.push({ name, pts: num(g[`B${i}_Pts`]) })
  }
  return { starters, bench }
}

// Abreviação para casar nomes ("Josh Allen" ↔ "J. Allen")
const abbr = name => {
  const parts = norm(name).replace(/[.'’]/g, '').replace(/\b(jr|sr|ii|iii|iv)\b/g, '').split(/\s+/).filter(Boolean)
  return parts.length > 1 ? `${parts[0][0]} ${parts.slice(1).join(' ')}` : parts.join(' ')
}

// Uma linha por time/jogo (sem duplicar a mesma semana do mesmo time)
function teamGames(games) {
  const seen = new Set()
  return games.filter(g => {
    const key = `${norm(g.Team)}|${str(g.Season)}|${str(g.Week)}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

// Títulos, vices e unicórnios por temporada (decididos até o momento)
function honors(games) {
  const bySeason = {}
  games.forEach(g => {
    const s = str(g.Season)
    if (isFinal(g)) {
      bySeason[s] = bySeason[s] || {}
      if (resultOf(g) === 'W') bySeason[s].champion = str(g.Team)
      if (resultOf(g) === 'L') bySeason[s].vice = str(g.Team)
    }
    if (isUnicorn(g) && resultOf(g) === 'L') {
      bySeason[s] = bySeason[s] || {}
      bySeason[s].unicorn = str(g.Team)
    }
  })
  return bySeason
}

// Classificação da temporada regular até a semana (vitórias, depois PF)
function standings(rows, season) {
  const acc = {}
  rows.filter(g => str(g.Season) === season && stage(g) === 'reg season').forEach(g => {
    const t = str(g.Team)
    acc[t] = acc[t] || { team: t, w: 0, l: 0, t: 0, pf: 0, n: 0 }
    const r = resultOf(g)
    if (r === 'W') acc[t].w++
    else if (r === 'L') acc[t].l++
    else acc[t].t++
    acc[t].pf += num(g.PF)
    acc[t].n++
  })
  return Object.values(acc).sort((a, b) => b.w - a.w || b.pf - a.pf).map((r, i) => ({ ...r, rank: i + 1 }))
}

function recordStr(r) { return r ? `${r.w}-${r.l}${r.t ? `-${r.t}` : ''}` : '' }

// Sequência atual de um time antes de um jogo (W/L seguidas, todas as fases)
function streakBefore(rows, team, g) {
  const prev = rows.filter(x => norm(x.Team) === norm(team) && order(x) < order(g)).sort((a, b) => order(b) - order(a))
  if (!prev.length) return null
  const first = resultOf(prev[0])
  let n = 0
  for (const x of prev) { if (resultOf(x) === first) n++; else break }
  return { type: first, n }
}

function h2h(rows, a, b, g) {
  const meetings = rows
    .filter(x => norm(x.Team) === norm(a) && norm(x.Opponent) === norm(b) && order(x) <= order(g))
    .sort((x, y) => order(x) - order(y))
  let wa = 0, wb = 0
  meetings.forEach(x => { const r = resultOf(x); if (r === 'W') wa++; else if (r === 'L') wb++ })
  // Sequência atual no confronto (contando este jogo)
  let streakTeam = null, streakN = 0
  for (let i = meetings.length - 1; i >= 0; i--) {
    const r = resultOf(meetings[i])
    const winner = r === 'W' ? a : r === 'L' ? b : null
    if (!winner) break
    if (!streakTeam) { streakTeam = winner; streakN = 1 } else if (winner === streakTeam) streakN++
    else break
  }
  const before = meetings.filter(x => order(x) < order(g))
  const lastWinOf = team => [...before].reverse().find(x => (resultOf(x) === 'W' ? a : resultOf(x) === 'L' ? b : null) === team)
  const playoffs = meetings.filter(x => stage(x) === 'playoffs' || isFinal(x) || isUnicorn(x))
  return { meetings, before, wa, wb, streakTeam, streakN, lastWinOf, playoffs }
}

const gameLabel = g => `${str(g.Season)} W${str(g.Week)}${str(g.GameType) && stage(g) !== 'reg season' ? ` (${str(g.GameType)})` : ''}`

// ── Contexto de um confronto ────────────────────────────────────────────
// O dossiê é pedido pela automação logo depois da importação da semana: lê a
// planilha quase na hora (no máximo 60 s de memória), não o cache de 15 min do
// site, para não escrever sobre uma versão sem a semana nova ou sem o Power
// Ranking calculado.
const FRESH_MS = 60 * 1000
let freshGames = null
async function freshGameFacts() {
  if (freshGames && Date.now() - freshGames.at < FRESH_MS) return freshGames.rows
  const rows = await getSheetRows('GAME_FACTS_ALL', { fresh: true })
  freshGames = { rows, at: Date.now() }
  return rows
}

async function loadData() {
  const [games, tx] = await Promise.all([
    freshGameFacts(),
    getLeagueTransactions().catch(() => ({ transactions: [] })),
  ])
  return { games, transactions: tx?.transactions || [] }
}

// Ganchos de um time no jogo (recordes, sequência, jogadores...)
function teamAngles({ rows, team, opp, g, oppG, weekRows, seasonRows }) {
  const angles = []
  const pf = num(g.PF)
  const pa = num(g.PA)
  const r = resultOf(g)
  const margin = Math.abs(pf - pa)

  // Pontuação: semana, temporada, histórico
  const weekScores = weekRows.map(x => num(x.PF)).sort((a, b) => b - a)
  const wRank = weekScores.indexOf(pf) + 1
  if (wRank === 1 && weekScores.length > 2) angles.push({ w: 3, text: `${team} fez a maior pontuação da semana (${f2(pf)}).` })
  if (wRank === weekScores.length && weekScores.length > 2) angles.push({ w: 3, text: `${team} fez a menor pontuação da semana (${f2(pf)}).` })
  if (r === 'L' && wRank > 0 && wRank <= 3 && weekScores.length > 4) angles.push({ w: 3, text: `${team} perdeu mesmo com ${rankF(wRank, 'maior pontuação')} da semana (${f2(pf)}).` })
  if (r === 'W' && wRank >= weekScores.length - 2 && weekScores.length > 4) angles.push({ w: 3, text: `${team} venceu com uma das piores pontuações da semana (${wRank}ª de ${weekScores.length}, ${f2(pf)}).` })

  if (!isDouble(g)) {
    const single = rows.filter(x => !isDouble(x))
    const all = single.map(x => num(x.PF)).sort((a, b) => b - a)
    const rank = all.indexOf(pf) + 1
    if (rank > 0 && rank <= 15 && all.length >= 50) angles.push({ w: 5, text: `${f2(pf)} pontos é ${rankF(rank, 'maior pontuação')} da história da liga (semanas simples, ${all.length} pontuações).` })
    const low = [...all].reverse().indexOf(pf) + 1
    if (low > 0 && low <= 15 && all.length >= 50) angles.push({ w: 5, text: `${f2(pf)} pontos é ${rankF(low, 'MENOR pontuação')} da história da liga (semanas simples).` })
    const own = single.filter(x => norm(x.Team) === norm(team)).map(x => num(x.PF)).sort((a, b) => b - a)
    if (own.length > 5 && own[0] === pf) angles.push({ w: 4, text: `Maior pontuação de ${team} em toda a história da franquia.` })
    if (own.length > 5 && own[own.length - 1] === pf) angles.push({ w: 4, text: `Menor pontuação de ${team} em toda a história da franquia.` })
    const seasonOwn = seasonRows.filter(x => norm(x.Team) === norm(team) && !isDouble(x)).map(x => num(x.PF))
    if (seasonOwn.length > 2 && Math.max(...seasonOwn) === pf) angles.push({ w: 2, text: `Melhor pontuação de ${team} na temporada.` })
    if (seasonOwn.length > 2 && Math.min(...seasonOwn) === pf) angles.push({ w: 2, text: `Pior pontuação de ${team} na temporada.` })
    if (pf >= 200) {
      const n200 = single.filter(x => norm(x.Team) === norm(team) && num(x.PF) >= 200).length
      const total200 = single.filter(x => num(x.PF) >= 200).length
      angles.push({ w: 4, text: `${team} passou dos 200 pontos: é o ${ordinal(n200)} jogo de 200+ da franquia e o ${ordinal(total200)} da liga.` })
    }
  }

  // Sequência (antes deste jogo)
  const before = streakBefore(rows, team, g)
  if (before && before.n >= 3) {
    if (before.type === r) angles.push({ w: 3, text: `${team} chegou a ${before.n + 1} ${r === 'W' ? 'vitórias' : 'derrotas'} seguidas.` })
    else if (before.type === 'W') angles.push({ w: 4, text: `${team} tinha ${before.n} vitórias seguidas e a sequência acabou aqui.` })
    else if (before.type === 'L') angles.push({ w: 4, text: `${team} quebrou uma sequência de ${before.n} derrotas.` })
  }

  // Jogadores
  const { starters, bench } = lineup(g)
  const top = [...starters].sort((a, b) => b.pts - a.pts)[0]
  if (top) {
    const allPlayerPts = rows.flatMap(x => lineup(x).starters.map(p => p.pts)).sort((a, b) => b - a)
    const pr = allPlayerPts.indexOf(top.pts) + 1
    const weekPlayerPts = weekRows.flatMap(x => lineup(x).starters.map(p => p.pts)).sort((a, b) => b - a)
    let line = `Destaque de ${team}: ${top.name}${slotLabel(top)} com ${f2(top.pts)} pontos (${top.pts && pf ? Math.round((top.pts / pf) * 100) : 0}% do time).`
    if (weekPlayerPts[0] === top.pts) line += ' Maior pontuação de um jogador na semana.'
    const prOk = pr > 0 && pr <= 25 && allPlayerPts.length >= 500
    if (prOk) line += ` É ${rankF(pr, 'maior pontuação')} de um jogador TITULAR na história da liga.`
    angles.push({ w: prOk ? 4 : 2, text: line })
  }
  const flop = starters.filter(p => p.slot !== 'K' && p.slot !== 'DEF').sort((a, b) => a.pts - b.pts)[0]
  if (flop && flop.pts <= 3) angles.push({ w: 2, text: flop.pts === 0 ? `${flop.name}${slotLabel(flop)} zerou como titular de ${team}.` : `${flop.name}${slotLabel(flop)} fez só ${f2(flop.pts)} pontos como titular de ${team}.` })
  // Banco e escalação ideal ficam de fora dos ganchos de propósito: a IA tendia
  // a sugerir trocas impossíveis ("era só pôr o QB do banco"). O banco segue nas
  // ESCALAÇÕES para quem quiser olhar.

  // Margem
  if (r === 'W' && margin < 5) angles.push({ w: 3, text: `Vitória por apenas ${f2(margin)} pontos.` })
  return angles
}

// ── Livro de recordes e ganchos históricos ──────────────────────────────
// Tudo calculado só com os jogos até a semana pedida (cronologia). Pontuações
// e margens contam só semanas simples (semana dupla soma dois jogos).

const byOrder = (x, y) => order(x) - order(y)

// Cálculos pesados sobre o histórico inteiro (sequências, temporadas, todos os
// titulares) ficam guardados por 1 min: o dossiê da rodada monta 5 confrontos
// com 2 times cada sobre o mesmo histórico, e sem isso refazia tudo 10 vezes
// (CPU da Vercel). A chave é o recorte (quantos jogos e até qual semana)
const MEMO = new Map()
function memoRows(name, rows, fn) {
  const last = rows.length ? Math.max(...rows.map(order)) : 0
  const key = `${name}|${rows.length}|${last}`
  const hit = MEMO.get(key)
  if (hit && Date.now() - hit.at < 60000 && hit.rows[0] === rows[0]) return hit.value
  if (MEMO.size > 60) MEMO.clear()
  const value = fn(rows)
  MEMO.set(key, { value, at: Date.now(), rows })
  return value
}
const where = g => `${str(g.Team)} em ${str(g.Season)} W${str(g.Week)}`
const isReg = g => stage(g) === 'reg season'
const pct = r => (r.w + r.l + r.t ? (r.w + r.t / 2) / (r.w + r.l + r.t) : 0)

// Um jogo por confronto (sem o espelho), para somas e margens
function uniqueGames(rows) {
  const seen = new Set()
  return rows.filter(x => {
    const key = `${str(x.Season)}|${str(x.Week)}|${[norm(x.Team), norm(x.Opponent)].sort().join('|')}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

// Jogos da temporada regular de cada time em cada temporada, em ordem
function teamSeasons(rows) {
  const map = new Map()
  rows.filter(isReg).forEach(x => {
    const key = `${str(x.Season)}|${str(x.Team)}`
    if (!map.has(key)) map.set(key, { season: str(x.Season), team: str(x.Team), games: [] })
    map.get(key).games.push(x)
  })
  map.forEach(v => v.games.sort(byOrder))
  return Array.from(map.values())
}

function recordAfter(games, n) {
  const r = { w: 0, l: 0, t: 0, pf: 0 }
  games.slice(0, n).forEach(x => {
    const res = resultOf(x)
    if (res === 'W') r.w++
    else if (res === 'L') r.l++
    else r.t++
    r.pf += num(x.PF)
  })
  return r
}

// Como uma temporada já encerrada terminou para o time
// kind: champion | vice | unicorn | playoffs | out
function seasonOutcome(ts, rows, hon) {
  const fin = recordAfter(ts.games, ts.games.length)
  const h = hon[ts.season] || {}
  const own = rows.filter(x => str(x.Season) === ts.season && norm(x.Team) === norm(ts.team))
  const playoffs = own.some(x => stage(x) === 'playoffs' || isFinal(x))
  const kind = norm(h.champion) === norm(ts.team) ? 'champion'
    : norm(h.vice) === norm(ts.team) ? 'vice'
      : norm(h.unicorn) === norm(ts.team) ? 'unicorn'
        : playoffs ? 'playoffs' : 'out'
  const end = { champion: 'campeão', vice: 'vice-campeão', unicorn: 'levou o Unicórnio', playoffs: 'foi aos playoffs', out: 'ficou fora dos playoffs' }[kind]
  return { kind, text: `terminou ${recordStr(fin)}, ${end}` }
}

// Todas as sequências de vitórias/derrotas (todas as fases)
function allStreaks(rows) {
  const byTeam = new Map()
  rows.forEach(x => { const t = str(x.Team); if (!byTeam.has(t)) byTeam.set(t, []); byTeam.get(t).push(x) })
  const out = []
  byTeam.forEach((list, team) => {
    list.sort(byOrder)
    let type = null, n = 0, start = null, last = null
    const close = () => { if (type && (type === 'W' || type === 'L')) out.push({ team, type, n, start, end: last }) }
    list.forEach(x => {
      const r = resultOf(x)
      if (r === type) n++
      else { close(); type = r; n = 1; start = x }
      last = x
    })
    close()
  })
  return out
}

const streakWhere = s => `${s.team}, ${str(s.start.Season)} W${str(s.start.Week)} a ${str(s.end.Season)} W${str(s.end.Week)}`

// Posição de cada titular por vaga (sem FLEX: a vaga não diz a posição)
function starterEntries(rows) {
  return rows.flatMap(x => lineup(x).starters.map(p => ({ ...p, g: x })))
}

// Livro de recordes da liga (até esta semana)
export function recordBook(rows, hon) {
  const single = rows.filter(x => !isDouble(x))
  const games = uniqueGames(single)
  const top = (list, val, n, fmt) => [...list].sort((a, b) => val(b) - val(a)).slice(0, n).map(fmt)
  const low = (list, val, n, fmt) => [...list].sort((a, b) => val(a) - val(b)).slice(0, n).map(fmt)
  const lines = []
  const add = (label, items) => { if (items.length) lines.push(`${label}: ${items.join(' · ')}`) }
  add('Maiores pontuações', top(single, x => num(x.PF), 3, x => `${f2(num(x.PF))} (${where(x)})`))
  add('Menores pontuações', low(single, x => num(x.PF), 3, x => `${f2(num(x.PF))} (${where(x)})`))
  const wins = single.filter(x => resultOf(x) === 'W')
  add('Maiores vitórias (margem)', top(wins, x => num(x.PF) - num(x.PA), 3, x => `${f2(num(x.PF) - num(x.PA))} (${where(x)} vs ${str(x.Opponent)})`))
  add('Vitórias mais apertadas', low(wins.filter(x => num(x.PF) > num(x.PA)), x => num(x.PF) - num(x.PA), 3, x => `${f2(num(x.PF) - num(x.PA))} (${where(x)} vs ${str(x.Opponent)})`))
  add('Maior pontuação de um derrotado', top(single.filter(x => resultOf(x) === 'L'), x => num(x.PF), 2, x => `${f2(num(x.PF))} (${where(x)}, perdeu para ${str(x.Opponent)})`))
  add('Menor pontuação de um vencedor', low(wins, x => num(x.PF), 2, x => `${f2(num(x.PF))} (${where(x)}, venceu ${str(x.Opponent)})`))
  add('Jogos com mais pontos somados', top(games, x => num(x.PF) + num(x.PA), 2, x => `${f2(num(x.PF) + num(x.PA))} (${str(x.Team)} x ${str(x.Opponent)}, ${str(x.Season)} W${str(x.Week)})`))
  add('Jogos com menos pontos somados', low(games, x => num(x.PF) + num(x.PA), 2, x => `${f2(num(x.PF) + num(x.PA))} (${str(x.Team)} x ${str(x.Opponent)}, ${str(x.Season)} W${str(x.Week)})`))
  const streaks = memoRows('streaks', rows, allStreaks)
  add('Maiores sequências de vitórias', top(streaks.filter(s => s.type === 'W'), s => s.n, 3, s => `${s.n} (${streakWhere(s)})`))
  add('Maiores sequências de derrotas', top(streaks.filter(s => s.type === 'L'), s => s.n, 3, s => `${s.n} (${streakWhere(s)})`))
  // Temporadas regulares completas (as já encerradas)
  const current = rows.length ? str([...rows].sort(byOrder)[rows.length - 1].Season) : ''
  const done = teamSeasons(rows).filter(ts => ts.season !== current && ts.games.length >= 8).map(ts => ({ ...ts, r: recordAfter(ts.games, ts.games.length) }))
  add('Melhores campanhas na temporada regular', top(done, ts => pct(ts.r) * 1000 + ts.r.pf / 10000, 3, ts => `${recordStr(ts.r)} (${ts.team} ${ts.season})`))
  add('Piores campanhas na temporada regular', low(done, ts => pct(ts.r) * 1000 + ts.r.pf / 10000, 3, ts => `${recordStr(ts.r)} (${ts.team} ${ts.season})`))
  add('Maiores médias de pontos numa temporada regular', top(done, ts => ts.r.pf / ts.games.length, 2, ts => `${f2(ts.r.pf / ts.games.length)} por jogo (${ts.team} ${ts.season})`))
  add('Menores médias de pontos numa temporada regular', low(done, ts => ts.r.pf / ts.games.length, 2, ts => `${f2(ts.r.pf / ts.games.length)} por jogo (${ts.team} ${ts.season})`))
  const starters = starterEntries(single)
  add('Maiores pontuações de um jogador (titular)', top(starters, p => p.pts, 3, p => `${p.name} ${f2(p.pts)} (por ${where(p.g)})`))
  ;['QB', 'RB', 'WR', 'TE', 'K', 'DEF'].forEach(pos => {
    add(`Recorde de ${pos} (titular na vaga de ${pos})`, top(starters.filter(p => p.slot === pos), p => p.pts, 1, p => `${p.name} ${f2(p.pts)} (por ${where(p.g)})`))
  })
  const titles = {}, unis = {}
  Object.values(hon).forEach(h => {
    if (h.champion) titles[h.champion] = (titles[h.champion] || 0) + 1
    if (h.unicorn) unis[h.unicorn] = (unis[h.unicorn] || 0) + 1
  })
  const rank = obj => Object.entries(obj).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} ${n}`)
  add('Títulos', rank(titles))
  add('Unicórnios', rank(unis))
  return lines
}

// Ganchos históricos de um time neste jogo: início de campanha, total de
// pontos, sequências perto do recorde, pontuação perto dos recordes da liga e
// da franquia, recordes de posição e da carreira do jogador
function historyAngles({ rows, team, g, hon }) {
  const out = []
  const season = str(g.Season)
  const pf = num(g.PF)
  const r = resultOf(g)
  const before = rows.filter(x => order(x) < order(g))
  const seasons = memoRows('seasons', rows, teamSeasons)

  // Início de campanha (temporada regular, a partir do 3º jogo)
  if (isReg(g)) {
    const mine = seasons.find(ts => ts.season === season && norm(ts.team) === norm(team))
    const n = mine ? mine.games.filter(x => order(x) <= order(g)).length : 0
    if (n >= 3) {
      const now = recordAfter(mine.games, n)
      const others = seasons.filter(ts => !(ts.season === season && norm(ts.team) === norm(team)) && ts.games.length >= n && ts.season !== season)
        .map(ts => ({ ts, r: recordAfter(ts.games, n) }))
      const same = others.filter(o => o.r.w === now.w && o.r.l === now.l && o.r.t === now.t)
        .sort((a, b) => Number(b.ts.season) - Number(a.ts.season))
      const rec = recordStr(now)
      const prec = same.slice(0, 6).map(o => `${o.ts.team} ${o.ts.season} (${seasonOutcome(o.ts, rows, hon).text})`).join('; ')
      // Resumo de como terminaram os que começaram igual
      const ends = same.map(o => seasonOutcome(o.ts, rows, hon).kind)
      const count = (...kinds) => ends.filter(k => kinds.includes(k)).length
      const summary = same.length >= 2
        ? ` Desses ${same.length}: ${count('champion')} foram campeões, ${count('champion', 'vice', 'playoffs')} foram aos playoffs, ${count('unicorn')} levaram o Unicórnio.`
        : ''
      // Sempre dizendo o escopo: "na história da LIGA (todas as franquias)" ou
      // "na história da PRÓPRIA franquia" (sem isso a IA escrevia "igualou o
      // melhor início" sem dizer de quem)
      const extreme = now.w === 0 || now.l === 0
      if (extreme || same.length <= 3) {
        out.push({
          w: extreme ? 5 : 3,
          text: same.length
            ? `${team} está ${rec} depois de ${n} jogos. Na história da LIGA (todas as franquias, temporadas anteriores), ${same.length} ${same.length === 1 ? 'time já tinha começado' : 'times já tinham começado'} uma temporada ${rec}: ${prec}${same.length > 6 ? '; …' : ''}.${summary}`
            : `${team} está ${rec} depois de ${n} jogos: nenhuma franquia na história da LIGA tinha começado uma temporada ${rec}.`,
        })
      }
      const better = others.filter(o => pct(o.r) > pct(now)).length
      const worse = others.filter(o => pct(o.r) < pct(now)).length
      // Recorde da liga só quando é raro (ou inédito): 3-0 empatado com 15
      // times não é notícia
      if (others.length >= 10 && better === 0 && same.length <= 2) out.push({ w: 4, text: same.length
        ? `${rec} em ${n} jogos iguala o melhor início de temporada da história da LIGA (entre todas as franquias); só ${same.length === 1 ? '1 time tinha conseguido' : `${same.length} times tinham conseguido`} antes (veja acima).`
        : `${rec} em ${n} jogos é o MELHOR início de temporada da história da LIGA (entre todas as franquias): nenhum time tinha começado tão bem.` })
      if (others.length >= 10 && worse === 0 && same.length <= 2) out.push({ w: 4, text: same.length
        ? `${rec} em ${n} jogos iguala o pior início de temporada da história da LIGA (entre todas as franquias); só ${same.length === 1 ? '1 time tinha começado' : `${same.length} times tinham começado`} tão mal antes (veja acima).`
        : `${rec} em ${n} jogos é o PIOR início de temporada da história da LIGA (entre todas as franquias): nenhum time tinha começado tão mal.` })
      const own = others.filter(o => norm(o.ts.team) === norm(team))
      if (own.length >= 2) {
        const ownBest = [...own].sort((a, b) => pct(b.r) - pct(a.r))[0]
        const ownWorst = [...own].sort((a, b) => pct(a.r) - pct(b.r))[0]
        const yearsLike = r => own.filter(o => pct(o.r) === pct(r)).map(o => o.ts.season).sort().join(', ')
        if (pct(now) > pct(ownBest.r)) out.push({ w: 3, text: `Melhor início de temporada da história da PRÓPRIA franquia ${team} (${rec} em ${n} jogos; o melhor de ${team} até então era ${recordStr(ownBest.r)}, em ${yearsLike(ownBest.r)}).` })
        else if (pct(now) === pct(ownBest.r)) out.push({ w: 2, text: `${team} iguala o melhor início de temporada da história da PRÓPRIA franquia (${rec} em ${n} jogos, como em ${yearsLike(ownBest.r)}).` })
        if (pct(now) < pct(ownWorst.r)) out.push({ w: 3, text: `Pior início de temporada da história da PRÓPRIA franquia ${team} (${rec} em ${n} jogos; o pior de ${team} até então era ${recordStr(ownWorst.r)}, em ${yearsLike(ownWorst.r)}).` })
        else if (pct(now) === pct(ownWorst.r)) out.push({ w: 2, text: `${team} iguala o pior início de temporada da história da PRÓPRIA franquia (${rec} em ${n} jogos, como em ${yearsLike(ownWorst.r)}).` })
      }
      // Pontos somados até aqui, comparados com todos os times depois de n jogos
      const totals = [...others.map(o => o.r.pf), now.pf].sort((a, b) => b - a)
      const hi = totals.indexOf(now.pf) + 1
      const lo = [...totals].reverse().indexOf(now.pf) + 1
      if (totals.length >= 10 && hi <= 3) out.push({ w: 3, text: `${team} soma ${f2(now.pf)} pontos em ${n} jogos: ${rankF(hi, 'maior marca')} da história depois de ${n} jogos.` })
      if (totals.length >= 10 && lo <= 3) out.push({ w: 3, text: `${team} soma só ${f2(now.pf)} pontos em ${n} jogos: ${rankF(lo, 'menor marca')} da história depois de ${n} jogos.` })
    }
  }

  // Sequência atual perto (ou acima) do recorde da liga e da franquia
  const streaks = memoRows('streaks', rows, allStreaks)
  const cur = streaks.find(s => norm(s.team) === norm(team) && s.end === g)
  if (cur && cur.n >= 3) {
    const word = cur.type === 'W' ? 'vitórias' : 'derrotas'
    const prev = streaks.filter(s => s !== cur && s.type === cur.type)
    const best = prev.sort((a, b) => b.n - a.n)[0]
    if (best && cur.n > best.n) out.push({ w: 5, text: `${cur.n} ${word} seguidas: NOVO RECORDE da liga (o anterior era ${best.n}, ${streakWhere(best)}).` })
    else if (best && cur.n === best.n) out.push({ w: 5, text: `${cur.n} ${word} seguidas: igualou o recorde da liga (${streakWhere(best)}).` })
    else if (best && best.n - cur.n <= 2) out.push({ w: 3, text: `${cur.n} ${word} seguidas: o recorde da liga é ${best.n} (${streakWhere(best)}).` })
    const ownBest = prev.filter(s => norm(s.team) === norm(team)).sort((a, b) => b.n - a.n)[0]
    if (ownBest && cur.n > ownBest.n) out.push({ w: 3, text: `${cur.n} ${word} seguidas: maior sequência de ${word} da história da PRÓPRIA franquia ${team} (antes: ${ownBest.n}).` })
  }

  if (!isDouble(g)) {
    const single = before.filter(x => !isDouble(x))
    // Perto dos recordes de pontuação (sem bater: bater já aparece nos ganchos de pontuação)
    const hiRec = [...single].sort((a, b) => num(b.PF) - num(a.PF))[0]
    const loRec = [...single].sort((a, b) => num(a.PF) - num(b.PF))[0]
    if (hiRec && pf < num(hiRec.PF) && num(hiRec.PF) - pf <= 15) out.push({ w: 4, text: `${team} ficou a ${f2(num(hiRec.PF) - pf)} pontos do recorde de pontos da LIGA (${f2(num(hiRec.PF))}, ${where(hiRec)}).` })
    if (loRec && pf > num(loRec.PF) && pf - num(loRec.PF) <= 10) out.push({ w: 4, text: `${team} passou a só ${f2(pf - num(loRec.PF))} pontos da menor pontuação da história (${f2(num(loRec.PF))}, ${where(loRec)}).` })
    const own = single.filter(x => norm(x.Team) === norm(team))
    const ownHi = [...own].sort((a, b) => num(b.PF) - num(a.PF))[0]
    if (own.length > 5 && ownHi && pf < num(ownHi.PF) && num(ownHi.PF) - pf <= 10) out.push({ w: 3, text: `${team} ficou a ${f2(num(ownHi.PF) - pf)} pontos do recorde de pontos da PRÓPRIA franquia (${f2(num(ownHi.PF))}, ${str(ownHi.Season)} W${str(ownHi.Week)}).` })
    // Pontuação alta na derrota / baixa na vitória
    const all = rows.filter(x => !isDouble(x))
    if (r === 'L') {
      const ls = all.filter(x => resultOf(x) === 'L').map(x => num(x.PF)).sort((a, b) => b - a)
      const k = ls.indexOf(pf) + 1
      if (k > 0 && k <= 10 && ls.length >= 30) out.push({ w: 4, text: `${team} perdeu fazendo ${f2(pf)}: ${rankF(k, 'maior pontuação')} de um time derrotado na história da liga.` })
    }
    if (r === 'W') {
      const ws = all.filter(x => resultOf(x) === 'W').map(x => num(x.PF)).sort((a, b) => a - b)
      const k = ws.indexOf(pf) + 1
      if (k > 0 && k <= 10 && ws.length >= 30) out.push({ w: 4, text: `${team} venceu com só ${f2(pf)}: ${rankF(k, 'menor pontuação')} de um vencedor na história da liga.` })
    }
    // Soma do jogo (só no lado do time da casa da linha, para não repetir)
    if (norm(team) < norm(g.Opponent)) {
      const totals = uniqueGames(all).map(x => num(x.PF) + num(x.PA)).sort((a, b) => b - a)
      const sum = pf + num(g.PA)
      const k = totals.indexOf(sum) + 1
      const k2 = [...totals].reverse().indexOf(sum) + 1
      if (k > 0 && k <= 10 && totals.length >= 30) out.push({ w: 3, text: `${team} x ${str(g.Opponent)} somaram ${f2(sum)} pontos: ${ordinal(k)} jogo com mais pontos na história.` })
      if (k2 > 0 && k2 <= 10 && totals.length >= 30) out.push({ w: 3, text: `${team} x ${str(g.Opponent)} somaram só ${f2(sum)} pontos: ${ordinal(k2)} jogo com menos pontos na história.` })
    }
    // Jogadores: recorde da vaga e melhor jogo do jogador na liga
    const hist = memoRows('starters', all, starterEntries)
    const careerAll = memoRows('career', all, list => [...memoRows('starters', list, starterEntries), ...list.flatMap(x => lineup(x).bench.map(p => ({ ...p, g: x, bench: true })))])
    lineup(g).starters.forEach(p => {
      if (p.slot && p.slot !== 'FLEX' && p.pts > 0) {
        const bySlot = hist.filter(x => x.slot === p.slot).map(x => x.pts).sort((a, b) => b - a)
        const k = bySlot.indexOf(p.pts) + 1
        if (k > 0 && k <= 3 && bySlot.length > 50) out.push({ w: 4, text: `${p.name} fez ${f2(p.pts)}: ${rankF(k, 'maior pontuação')} de um ${p.slot} titular na história da liga.` })
      }
      // Carreira na liga: TODOS os jogos dele, titular ou banco (pontos no banco
      // também são uma pontuação dele; antes só os de titular entravam e o
      // recap chamou de "melhor jogo" uma marca já superada no banco).
      // Identidade = nome exato da planilha (abreviação juntava homônimos)
      const career = careerAll.filter(x => norm(x.name) === norm(p.name))
      const prevBest = career.filter(x => order(x.g) < order(g)).sort((a, b) => b.pts - a.pts)[0]
      if (career.length >= 8 && prevBest && p.pts > prevBest.pts && p.pts >= 20) {
        const where = `${prevBest.bench ? 'no banco, ' : ''}${str(prevBest.g.Season)} W${str(prevBest.g.Week)}`
        out.push({ w: 3, text: `${p.name} fez ${f2(p.pts)}: maior pontuação dele em toda a história da liga, contando titular e banco (${career.length} jogos; a melhor até então era ${f2(prevBest.pts)}, ${where}).` })
      }
    })
  }
  return out
}

function franchiseLine(team, hon, rows) {
  const titles = [], vices = [], unicorns = []
  Object.entries(hon).forEach(([s, h]) => {
    if (norm(h.champion) === norm(team)) titles.push(s)
    if (norm(h.vice) === norm(team)) vices.push(s)
    if (norm(h.unicorn) === norm(team)) unicorns.push(s)
  })
  const own = rows.filter(x => norm(x.Team) === norm(team))
  const w = own.filter(x => resultOf(x) === 'W').length
  const l = own.filter(x => resultOf(x) === 'L').length
  const seasons = [...new Set(own.map(x => str(x.Season)))]
  const parts = [`${team}: ${seasons.length} temporadas, ${w}-${l} na história`]
  parts.push(titles.length ? `títulos: ${titles.join(', ')}` : 'nenhum título')
  if (vices.length) parts.push(`vices: ${vices.join(', ')}`)
  if (unicorns.length) parts.push(`unicórnios: ${unicorns.join(', ')}`)
  const lastTitle = titles.map(Number).sort((a, b) => b - a)[0]
  const firstSeason = seasons.map(Number).sort((a, b) => a - b)[0]
  if (titles.length && lastTitle) parts.push(`último título em ${lastTitle}`)
  else if (firstSeason) parts.push(`na liga desde ${firstSeason}, ainda sem título`)
  // Recordes da franquia (semanas simples; campanhas só de temporadas encerradas)
  const single = own.filter(x => !isDouble(x))
  const hi = [...single].sort((x, y) => num(y.PF) - num(x.PF))[0]
  const lo = [...single].sort((x, y) => num(x.PF) - num(y.PF))[0]
  if (hi && single.length > 5) parts.push(`recorde de pontos da franquia ${f2(num(hi.PF))} (${str(hi.Season)} W${str(hi.Week)}), menor ${f2(num(lo.PF))} (${str(lo.Season)} W${str(lo.Week)})`)
  const current = rows.length ? str([...rows].sort(byOrder)[rows.length - 1].Season) : ''
  const done = teamSeasons(own).filter(ts => ts.season !== current && ts.games.length >= 8).map(ts => ({ ...ts, r: recordAfter(ts.games, ts.games.length) }))
  if (done.length >= 2) {
    const sorted = [...done].sort((x, y) => pct(y.r) - pct(x.r))
    parts.push(`melhor campanha ${recordStr(sorted[0].r)} (${sorted[0].season}), pior ${recordStr(sorted[sorted.length - 1].r)} (${sorted[sorted.length - 1].season})`)
  }
  const streaks = allStreaks(own)
  const bw = streaks.filter(x => x.type === 'W').sort((x, y) => y.n - x.n)[0]
  const bl = streaks.filter(x => x.type === 'L').sort((x, y) => y.n - x.n)[0]
  if (bw || bl) parts.push(`maiores sequências: ${bw ? `${bw.n} vitórias` : ''}${bw && bl ? ', ' : ''}${bl ? `${bl.n} derrotas` : ''}`)
  return parts.join(' · ')
}

// Trades / adições recentes envolvendo os times e quem jogou neste confronto.
// Diz sempre se é a estreia do jogador pelo time ou quantos jogos ele já fez
// desde a chegada (sem isso, a IA chamava de "estreia" uma troca de semanas atrás)
function transactionAngles(transactions, teams, g, players, rows = []) {
  const season = str(g.Season)
  const week = weekNum(g)
  const out = []
  // Jogos do jogador pelo time nesta temporada, depois da semana da transação e antes deste jogo
  const gamesSince = (name, team, fromWeek) => rows.filter(x =>
    str(x.Season) === season && norm(x.Team) === norm(team) && weekNum(x) >= fromWeek && order(x) < order(g)
    && [...lineup(x).starters, ...lineup(x).bench].some(p => abbr(p.name) === abbr(name))).length
  const recent = transactions.filter(t => str(t.season) === season && (Number(t.week) || 0) <= week && (Number(t.week) || 0) >= week - 3)
  recent.filter(t => t.type === 'trade' && t.teams.some(x => teams.map(norm).includes(norm(x)))).forEach(t => {
    const desc = t.moves.map(m => `${m.team} recebeu ${m.adds.map(p => p.name).join(', ') || 'nada'}`).join('; ')
    const tw = Number(t.week) || 0
    const when = tw >= week ? 'nesta semana, antes deste jogo' : `na week ${tw}, ${week - tw === 1 ? 'na semana passada' : `há ${week - tw} semanas`}`
    out.push({ w: 3, text: `Trade ${when}: ${desc}.` })
  })
  // Jogador deste jogo que chegou ao time por troca/waiver na temporada
  const byAbbr = new Map(players.map(p => [abbr(p.name), p]))
  transactions.filter(t => str(t.season) === season && (Number(t.week) || 0) <= week).forEach(t => {
    t.moves.forEach(m => m.adds.forEach(p => {
      const hit = byAbbr.get(abbr(p.name))
      if (!hit || norm(hit.team) !== norm(m.team) || hit.pts < 15) return
      const how = t.type === 'trade' ? `veio numa trade na week ${t.week}` : t.type === 'waiver' ? `foi pego no waiver na week ${t.week}` : `foi pego como free agent na week ${t.week}`
      const before = gamesSince(hit.name, m.team, Number(t.week) || 0)
      const debut = before === 0 ? 'ESTREIA dele pelo time' : `NÃO é estreia: é o ${ordinal(before + 1)} jogo dele pelo time desde que chegou`
      out.push({ w: 3, text: `${hit.name} (${f2(hit.pts)} pts por ${m.team}) ${how} — ${debut}.` })
    }))
  })
  return out
}

function trimRecap(text, max = 600) {
  const t = str(text).replace(/\s+/g, ' ')
  return t.length > max ? `${t.slice(0, max)}…` : t
}

export async function buildMatchupContext({ season, week, team, opp }) {
  const { games, transactions } = await loadData()
  const rowsAll = teamGames(games)
  const target = rowsAll.find(x => str(x.Season) === str(season) && str(x.Week) === str(week) && norm(x.Team) === norm(team) && (!opp || norm(x.Opponent) === norm(opp)))
  if (!target) return null
  const a = str(target.Team)
  const b = str(target.Opponent)
  const gB = rowsAll.find(x => str(x.Season) === str(season) && str(x.Week) === str(week) && norm(x.Team) === norm(b) && norm(x.Opponent) === norm(a))

  // Só o passado e a própria semana (cronologia)
  const rows = rowsAll.filter(x => order(x) <= order(target))
  const weekRows = rows.filter(x => str(x.Season) === str(season) && str(x.Week) === str(week))
  const seasonRows = rows.filter(x => str(x.Season) === str(season))
  const previousRows = rows.filter(x => order(x) < order(target))
  const hon = honors(previousRows)
  const table = standings(seasonRows, str(season))
  const tableBefore = standings(seasonRows.filter(x => order(x) < order(target)), str(season))

  const pfA = num(target.PF), pfB = num(target.PA)
  const winner = pfA > pfB ? a : pfB > pfA ? b : null
  const loser = winner === a ? b : winner === b ? a : null
  const margin = Math.abs(pfA - pfB)

  // Confronto: história entre os dois
  const hh = h2h(rows, a, b, target)
  const angles = []
  if (hh.before.length === 0) angles.push({ w: 3, text: `Primeiro confronto da história entre ${a} e ${b}.` })
  else {
    angles.push({ w: 2, text: `Série histórica (já com este jogo): ${a} ${hh.wa} x ${hh.wb} ${b} em ${hh.meetings.length} jogos.` })
    if (hh.streakTeam && hh.streakN >= 3) angles.push({ w: 3, text: `${hh.streakTeam} venceu os últimos ${hh.streakN} confrontos entre os dois.` })
    if (winner) {
      const last = hh.lastWinOf(winner)
      if (!last && hh.before.length >= 2) angles.push({ w: 5, text: `Primeira vitória de ${winner} sobre ${loser} na história (${hh.before.length} jogos antes sem vencer).` })
      else if (last && Number(str(season)) - Number(str(last.Season)) >= 2) angles.push({ w: 4, text: `${winner} não vencia ${loser} desde ${gameLabel(last)}.` })
    }
    if (hh.playoffs.filter(x => order(x) < order(target)).length) {
      const pl = hh.playoffs.filter(x => order(x) < order(target)).map(x => `${gameLabel(x)}: ${resultOf(x) === 'W' ? a : b} venceu`).join('; ')
      angles.push({ w: 3, text: `Já se cruzaram em jogos decisivos: ${pl}.` })
    }
    const lastMeet = hh.before[hh.before.length - 1]
    if (lastMeet) angles.push({ w: 1, text: `Último encontro antes deste: ${gameLabel(lastMeet)}, ${a} ${f2(num(lastMeet.PF))} x ${f2(num(lastMeet.PA))} ${b}.` })
  }

  // Margem na semana e na história
  const weekMargins = weekRows.map(x => Math.abs(num(x.PF) - num(x.PA)))
  if (weekRows.length > 4 && margin === Math.max(...weekMargins)) angles.push({ w: 2, text: `Maior margem da semana (${f2(margin)}).` })
  if (weekRows.length > 4 && margin === Math.min(...weekMargins)) angles.push({ w: 2, text: `Jogo mais apertado da semana (${f2(margin)}).` })
  if (!isDouble(target)) {
    const margins = rows.filter(x => !isDouble(x) && resultOf(x) === 'W').map(x => num(x.PF) - num(x.PA)).sort((x, y) => y - x)
    const big = margins.indexOf(margin) + 1
    if (big > 0 && big <= 10 && margins.length >= 30) angles.push({ w: 5, text: `Margem de ${f2(margin)}: ${rankF(big, 'maior vitória')} da história da liga.` })
    const close = [...margins].reverse().indexOf(margin) + 1
    if (close > 0 && close <= 10 && margins.length >= 30) angles.push({ w: 5, text: `Margem de ${f2(margin)}: ${rankF(close, 'vitória mais apertada')} da história da liga.` })
  }

  // Campanha / tabela
  ;[a, b].forEach(t => {
    const now = table.find(r => norm(r.team) === norm(t))
    const was = tableBefore.find(r => norm(r.team) === norm(t))
    if (stage(target) === 'reg season' && now) {
      let line = `${t}: ${recordStr(now)} na temporada regular, ${ordinal(now.rank)} de ${table.length} na classificação`
      if (was && was.rank !== now.rank) line += ` (era ${ordinal(was.rank)} antes desta semana)`
      angles.push({ w: now.rank === 1 || now.rank === table.length ? 2 : 1, text: `${line}.` })
    }
  })

  // Jogos decisivos
  if (isFinal(target)) angles.push({ w: 6, text: `FINAL (Tapitas Bowl) de ${season}: ${winner} é o campeão.` })
  if (isUnicorn(target)) angles.push({ w: 6, text: `Jogo do Unicórnio de ${season}: ${loser} fica com o Unicórnio (último colocado).` })
  if (stage(target) === 'playoffs' && !isFinal(target)) angles.push({ w: 4, text: `Playoffs: ${loser} está eliminado da briga pelo título.` })

  // Ganchos de cada time e transações
  angles.push(...teamAngles({ rows, team: a, opp: b, g: target, oppG: gB, weekRows, seasonRows }))
  if (gB) angles.push(...teamAngles({ rows, team: b, opp: a, g: gB, oppG: target, weekRows, seasonRows }))
  // Histórico: inícios de campanha, sequências e pontuações perto dos recordes
  angles.push(...historyAngles({ rows, team: a, g: target, hon }))
  if (gB) angles.push(...historyAngles({ rows, team: b, g: gB, hon }))
  const players = [
    ...lineup(target).starters.map(p => ({ ...p, team: a })),
    ...(gB ? lineup(gB).starters.map(p => ({ ...p, team: b })) : []),
  ]
  angles.push(...transactionAngles(transactions, [a, b], target, players, rowsAll))

  // Campeão atual (última temporada encerrada antes desta)
  const lastSeason = Object.keys(hon).filter(s => Number(s) < Number(season) && hon[s].champion).sort((x, y) => Number(y) - Number(x))[0]
  const currentChampion = lastSeason ? { team: hon[lastSeason].champion, season: lastSeason } : null
  const defending = currentChampion && [a, b].find(t => norm(t) === norm(currentChampion.team))
  if (defending) angles.push({ w: 1, text: `${defending} é o atual campeão (${lastSeason}).` })

  // Outros jogos da semana (contexto curto)
  const others = []
  const seen = new Set([[a, b].map(norm).sort().join('|')])
  weekRows.forEach(x => {
    const key = [norm(x.Team), norm(x.Opponent)].sort().join('|')
    if (seen.has(key)) return
    seen.add(key)
    others.push(`${str(x.Team)} ${f2(num(x.PF))} x ${f2(num(x.PA))} ${str(x.Opponent)}`)
  })

  // Recaps anteriores dos dois times (para dar continuidade e não repetir)
  const prevRecap = t => {
    const last = previousRows.filter(x => norm(x.Team) === norm(t) && str(x['Recap da Partida'])).sort((x, y) => order(y) - order(x))[0]
    return last ? `Último recap de ${t} (${gameLabel(last)} vs ${str(last.Opponent)}): ${trimRecap(last['Recap da Partida'])}` : ''
  }

  const phase = await buildSeasonPhase({ season, week, seasonRows, table }).catch(err => { console.error('[recap] season phase', err.message); return null })

  return {
    mode: 'matchup',
    phase,
    season: str(season),
    week: str(week),
    stage: str(target.GameStage),
    gameType: str(target.GameType),
    teams: [a, b],
    score: { [a]: f2(pfA), [b]: f2(pfB) },
    winner,
    lineups: { [a]: lineup(target), ...(gB ? { [b]: lineup(gB) } : {}) },
    angles: angles.sort((x, y) => y.w - x.w),
    franchises: [a, b].map(t => franchiseLine(t, hon, previousRows)),
    honors: hon,
    currentChampion,
    records: recordBook(rows, hon),
    otherGames: others,
    previousRecaps: [a, b].map(prevRecap).filter(Boolean),
  }
}

// ── Contexto de Power Ranking (um time na semana) ───────────────────────
export async function buildPowerRankingContext({ season, week, team }) {
  const base = await buildMatchupContext({ season, week, team })
  if (!base) return buildNoGamePowerRankingContext({ season, week, team })
  const { games } = await loadData()
  const rowsAll = teamGames(games)
  const weekRows = rowsAll.filter(x => str(x.Season) === str(season) && str(x.Week) === str(week))
  const me = weekRows.find(x => norm(x.Team) === norm(team))
  const semJogo = (await getSheetRows('PR_SEM_JOGO', { fresh: true }).catch(() => []))
    .filter(r => str(r.Season) === str(season) && str(r.Week).replace(/^'/, '') === str(week) && num(r['Power Ranking']) > 0)
  const ranking = [...weekRows.filter(x => num(x['Power Ranking']) > 0), ...semJogo.map(r => ({ ...r, semJogo: true }))]
    .sort((x, y) => num(x['Power Ranking']) - num(y['Power Ranking']))
    .map(x => `#${num(x['Power Ranking'])} ${str(x.Team)}${str(x['PR Delta']) ? ` (${str(x['PR Delta'])})` : ''}${x.semJogo ? ' [sem jogo nesta semana]' : ''}`)
  const prevNote = rowsAll
    .filter(x => norm(x.Team) === norm(team) && order(x) < order(me) && str(x.Note))
    .sort((x, y) => order(y) - order(x))[0]
  const focus = str(me?.Team || team)
  const rows = rowsAll.filter(x => order(x) <= order(me))
  const seasonReg = rows.filter(x => str(x.Season) === str(season) && stage(x) === 'reg season')

  // Todos contra todos: em cada semana, quantos times ele teria vencido
  const allPlay = {}
  ;[...new Set(seasonReg.map(x => str(x.Week)))].forEach(w => {
    const wk = seasonReg.filter(x => str(x.Week) === w)
    wk.forEach(x => {
      const t = str(x.Team)
      allPlay[t] = allPlay[t] || { w: 0, l: 0 }
      wk.forEach(y => { if (y !== x) { if (num(x.PF) > num(y.PF)) allPlay[t].w++; else if (num(x.PF) < num(y.PF)) allPlay[t].l++ } })
    })
  })
  const apPct = r => (r.w + r.l ? r.w / (r.w + r.l) : 0)
  const apRank = Object.entries(allPlay).sort((x, y) => apPct(y[1]) - apPct(x[1])).map(([t]) => t)
  const ap = allPlay[focus]

  // Pontos por jogo na temporada e posição entre os times
  const ppg = {}
  seasonReg.forEach(x => { const t = str(x.Team); ppg[t] = ppg[t] || { pf: 0, n: 0 }; ppg[t].pf += num(x.PF); ppg[t].n++ })
  const ppgRank = Object.entries(ppg).sort((x, y) => y[1].pf / y[1].n - x[1].pf / x[1].n).map(([t]) => t)

  // Próximo adversário: a próxima semana da planilha ou, na temporada atual, do Sleeper
  let nextOpp = ''
  let nextWeek = ''
  const later = rowsAll.filter(x => str(x.Season) === str(season) && norm(x.Team) === norm(focus) && order(x) > order(me)).sort((x, y) => order(x) - order(y))[0]
  if (later) { nextOpp = str(later.Opponent); nextWeek = str(later.Week) } else {
    const info = await getLeagueInfo().catch(() => null)
    if (info?.season === str(season)) {
      const n = Math.floor(weekNum(me)) + 1
      // A semana do texto já está na planilha com o placar final: vale como fechada
      const ms = await getSleeperWeek(n, { closedThrough: n - 1 }).catch(() => [])
      const m = ms.find(x => x.teams.some(t => norm(t.team) === norm(focus)))
      if (m) { nextOpp = m.teams.find(t => norm(t.team) !== norm(focus)).team; nextWeek = String(n) }
    }
  }
  let next = null
  if (nextOpp) {
    const hh = h2h(rows, focus, nextOpp, { ...me, Week: String(weekNum(me) + 0.5) })
    const table = standings(rows.filter(x => str(x.Season) === str(season)), str(season))
    const oppRec = table.find(r => norm(r.team) === norm(nextOpp))
    const last = hh.meetings[hh.meetings.length - 1]
    next = {
      week: nextWeek,
      opp: nextOpp,
      oppRecord: oppRec ? recordStr(oppRec) : '',
      series: hh.meetings.length ? `${focus} ${hh.wa} x ${hh.wb} ${nextOpp} em ${hh.meetings.length} jogos` : 'nunca se enfrentaram',
      streak: hh.streakTeam && hh.streakN >= 2 ? `${hh.streakTeam} venceu os últimos ${hh.streakN}` : '',
      last: last ? `${gameLabel(last)}: ${focus} ${f2(num(last.PF))} x ${f2(num(last.PA))} ${nextOpp}` : '',
    }
  }
  return {
    ...base,
    mode: 'pr',
    focus: str(me?.Team || team),
    powerRanking: {
      position: str(me?.['Power Ranking']),
      delta: str(me?.['PR Delta']),
      trend: str(me?.Trend),
      record: `${str(me?.Wins)}-${str(me?.Losses)}`,
      avgPF: str(me?.AVG_PF),
      overallWins: str(me?.OVW),
      table: ranking,
      allPlay: ap ? `${ap.w}-${ap.l} (${Math.round(apPct(ap) * 100)}% dos confrontos possíveis; ${ordinal(apRank.indexOf(focus) + 1)} melhor de ${apRank.length})` : '',
      ppg: ppg[focus] ? `${f2(ppg[focus].pf / ppg[focus].n)} pontos por jogo (${ordinal(ppgRank.indexOf(focus) + 1)} de ${ppgRank.length})` : '',
      next,
    },
    previousPrNote: prevNote ? `${gameLabel(prevNote)}: ${trimRecap(prevNote.Note, 400)}` : '',
  }
}

// ── Power Ranking de quem NÃO jogou na semana (aba PR_SEM_JOGO) ─────────
// Folga, quem já terminou a temporada, quem espera o Unicórnio Bowl. Só fatos
// até a semana pedida; nenhum jogo desta semana (não houve).
async function buildNoGamePowerRankingContext({ season, week, team }) {
  const [{ games }, semJogo] = await Promise.all([loadData(), getSheetRows('PR_SEM_JOGO', { fresh: true }).catch(() => [])])
  const same = (r, s, w) => str(r.Season) === str(s) && str(r.Week).replace(/^'/, '') === str(w)
  const me = semJogo.find(r => same(r, season, week) && norm(r.Team) === norm(team))
  if (!me) return null
  const rowsAll = teamGames(games)
  const ref = { Season: str(season), Week: str(week) }
  const rows = rowsAll.filter(x => order(x) <= order(ref))
  const seasonRows = rows.filter(x => str(x.Season) === str(season))
  const focus = str(me.Team)
  const mine = seasonRows.filter(x => norm(x.Team) === norm(focus)).sort(byOrder)
  const last = mine[mine.length - 1]
  const table = standings(seasonRows, str(season))
  const previousRows = rows.filter(x => order(x) < order(ref))
  const hon = honors(previousRows)
  const status = noGameStatus(mine, week)

  // Ranking da semana: quem jogou (GAME_FACTS_ALL) + quem não jogou (PR_SEM_JOGO)
  const ranking = [
    ...rowsAll.filter(x => same(x, season, week) && num(x['Power Ranking']) > 0).map(x => ({ team: str(x.Team), pos: num(x['Power Ranking']), delta: str(x['PR Delta']), sem: false })),
    ...semJogo.filter(r => same(r, season, week) && num(r['Power Ranking']) > 0).map(r => ({ team: str(r.Team), pos: num(r['Power Ranking']), delta: str(r['PR Delta']), sem: true })),
  ].sort((a, b) => a.pos - b.pos).map(x => `#${x.pos} ${x.team}${x.delta ? ` (${x.delta})` : ''}${x.sem ? ' [sem jogo]' : ''}`)

  // Ataque na temporada regular, entre todos os times
  const ppg = {}
  seasonRows.filter(x => stage(x) === 'reg season').forEach(x => { const t = str(x.Team); ppg[t] = ppg[t] || { pf: 0, n: 0 }; ppg[t].pf += num(x.PF); ppg[t].n++ })
  const ppgRank = Object.entries(ppg).sort((x, y) => y[1].pf / y[1].n - x[1].pf / x[1].n).map(([t]) => t)

  // Próximo jogo (Sleeper; a semana do texto já está fechada na planilha)
  let next = null
  const info = await getLeagueInfo().catch(() => null)
  if (info?.season === str(season)) {
    const n = Math.floor(weekNum(ref)) + 1
    const ms = await getSleeperWeek(n, { closedThrough: n - 1 }).catch(() => [])
    const m = ms.find(x => x.teams.some(t => norm(t.team) === norm(focus)))
    if (m) {
      const opp = m.teams.find(t => norm(t.team) !== norm(focus)).team
      const hh = h2h(rows, focus, opp, { ...ref, Week: String(weekNum(ref) + 0.5) })
      const oppRec = table.find(r => norm(r.team) === norm(opp))
      next = { week: String(n), opp, gameType: m.gameType || '', oppRecord: oppRec ? recordStr(oppRec) : '', series: hh.meetings.length ? `${focus} ${hh.wa} x ${hh.wb} ${opp} em ${hh.meetings.length} jogos` : 'nunca se enfrentaram' }
    }
  }
  const prevNote = [...semJogo.filter(r => norm(r.Team) === norm(focus) && str(r.Note) && order({ Season: str(r.Season), Week: str(r.Week).replace(/^'/, '') }) < order(ref)).map(r => ({ Season: r.Season, Week: str(r.Week).replace(/^'/, ''), Note: r.Note })),
    ...rowsAll.filter(x => norm(x.Team) === norm(focus) && order(x) < order(ref) && str(x.Note))]
    .sort((x, y) => order(y) - order(x))[0]
  const phase = await buildSeasonPhase({ season, week, seasonRows, table }).catch(() => null)
  const lastSeason = Object.keys(hon).filter(s => Number(s) < Number(season) && hon[s].champion).sort((x, y) => Number(y) - Number(x))[0]
  return {
    mode: 'pr-sem-jogo',
    season: str(season),
    week: str(week),
    focus,
    status: status.long,
    phase,
    powerRanking: {
      position: str(me['Power Ranking']),
      delta: str(me['PR Delta']),
      trend: str(me.Trend),
      record: `${str(me.Wins)}-${str(me.Losses)}`,
      avgPF: str(me.AVG_PF),
      overallWins: str(me.OVW),
      table: ranking,
      ppg: ppg[focus] ? `${f2(ppg[focus].pf / ppg[focus].n)} pontos por jogo na temporada regular (${ordinal(ppgRank.indexOf(focus) + 1)} de ${ppgRank.length})` : '',
      next,
    },
    lastGame: last ? `${gameLabel(last)}: ${focus} ${f2(num(last.PF))} x ${f2(num(last.PA))} ${str(last.Opponent)} → ${resultOf(last) === 'W' ? 'vitória' : resultOf(last) === 'L' ? 'derrota' : 'empate'} de ${focus}` : '',
    lastRecap: last && str(last['Recap da Partida']) ? trimRecap(last['Recap da Partida'], 600) : '',
    previousPrNote: prevNote ? `${gameLabel(prevNote)}: ${trimRecap(prevNote.Note, 400)}` : '',
    franchise: franchiseLine(focus, hon, previousRows),
    honors: hon,
    currentChampion: lastSeason ? { team: hon[lastSeason].champion, season: lastSeason } : null,
  }
}

export function renderNoGameContext(ctx) {
  const L = []
  const p = ctx.powerRanking
  L.push(`# DOSSIÊ — ${ctx.season} · Week ${ctx.week} · POWER RANKING DE ${ctx.focus} (SEM JOGO NESTA SEMANA)`)
  L.push('')
  L.push(`ATENÇÃO: ${ctx.focus} NÃO JOGOU nesta semana: ${ctx.status}. Não existe placar, adversário, pontuação nem atuação de jogador de ${ctx.focus} nesta semana: não invente nada disso. O verbete fala da posição no ranking, da campanha, da última partida (abaixo), da situação no mata-mata e do próximo jogo, se houver.`)
  const phaseLines = renderSeasonPhase(ctx.phase, ctx.focus)
  if (phaseLines.length) { L.push(''); L.push(...phaseLines) }
  L.push('')
  L.push(`## POWER RANKING — foco em ${ctx.focus}`)
  const facts = [
    p.position && `Posição: #${p.position}${num(p.delta) ? ` (variação ${p.delta}${p.trend ? `, ${p.trend}` : ''}: mudou só porque os outros jogaram)` : ' (mesma posição da semana anterior)'}`,
    p.record !== '-' && `Campanha ${p.record}`,
    p.avgPF && `Média ${p.avgPF}`,
    p.overallWins && `Overall wins ${p.overallWins}`,
  ].filter(Boolean)
  if (facts.length) L.push(facts.join(' · '))
  if (p.ppg) L.push(`Ataque: ${p.ppg}`)
  if (p.table.length) L.push(`Ranking da semana (todos os times; [sem jogo] = não jogou nesta semana): ${p.table.join(' · ')}`)
  if (ctx.lastGame) L.push(`ÚLTIMA PARTIDA (antes desta semana): ${ctx.lastGame}`)
  if (ctx.lastRecap) L.push(`Recap dessa partida (versão oficial; não repita frases): ${ctx.lastRecap}`)
  if (p.next) L.push(`PRÓXIMO JOGO (Week ${p.next.week}${p.next.gameType ? `, ${p.next.gameType}` : ''}): contra ${p.next.opp}${p.next.oppRecord ? ` (${p.next.oppRecord})` : ''} · série: ${p.next.series}. É o futuro: pode provocar e falar do que está em jogo, sem prever o resultado.`)
  else L.push(`PRÓXIMO JOGO: nenhum definido para ${ctx.focus} na próxima semana. Não invente adversário.`)
  if (ctx.previousPrNote) L.push(`Verbete anterior (não repita): ${ctx.previousPrNote}`)
  L.push('')
  L.push('## FRANQUIA (só até esta semana)')
  if (ctx.currentChampion) L.push(`ATUAL CAMPEÃO: ${ctx.currentChampion.team} (${ctx.currentChampion.season}). Só ele pode ser chamado de "atual campeão".`)
  if (ctx.franchise) L.push(`- ${ctx.franchise}`)
  return L.join('\n')
}

// ── Texto do dossiê (o que vai para o prompt) ───────────────────────────
export function renderContext(ctx) {
  const lines = []
  const [a, b] = ctx.teams
  lines.push(`# DOSSIÊ — ${ctx.season} · Week ${ctx.week} · ${ctx.stage}${ctx.gameType && ctx.gameType !== ctx.stage ? ` · ${ctx.gameType}` : ''}`)
  lines.push('')
  lines.push(`Placar: ${a} ${ctx.score[a]} x ${ctx.score[b]} ${b}${ctx.winner ? ` → vitória de ${ctx.winner}` : ' → empate'}`)
  const phaseLines = renderSeasonPhase(ctx.phase, ctx.mode === 'pr' ? ctx.focus : ctx.teams)
  if (phaseLines.length) { lines.push(''); lines.push(...phaseLines) }
  if (ctx.mode === 'pr') {
    const p = ctx.powerRanking
    lines.push('')
    lines.push(`## POWER RANKING — foco em ${ctx.focus}`)
    const facts = [
      p.position && `Posição: #${p.position}${p.delta ? ` (variação ${p.delta}${p.trend ? `, ${p.trend}` : ''})` : ''}`,
      p.record !== '-' && `Campanha ${p.record}`,
      p.avgPF && `Média ${p.avgPF}`,
      p.overallWins && `Overall wins ${p.overallWins}`,
    ].filter(Boolean)
    if (facts.length) lines.push(facts.join(' · '))
    if (p.ppg) lines.push(`Ataque na temporada: ${p.ppg}`)
    if (p.allPlay) lines.push(`Todos contra todos (se enfrentasse todos os times toda semana): ${p.allPlay}`)
    if (p.table.length) lines.push(`Ranking da semana: ${p.table.join(' · ')}`)
    if (p.next) lines.push(`PRÓXIMO JOGO (Week ${p.next.week}): contra ${p.next.opp}${p.next.oppRecord ? ` (${p.next.oppRecord})` : ''} · série: ${p.next.series}${p.next.streak ? ` · ${p.next.streak}` : ''}${p.next.last ? ` · último encontro: ${p.next.last}` : ''}. É o futuro: pode provocar e falar do que está em jogo, sem prever o resultado.`)
    if (ctx.previousPrNote) lines.push(`Verbete da semana anterior (não repita): ${ctx.previousPrNote}`)
  }
  lines.push('')
  lines.push('## GANCHOS (já calculados e verificados — os mais fortes primeiro; escolha 1 ou 2, ignore o resto)')
  ctx.angles.forEach(x => lines.push(`- ${x.text}`))
  lines.push('')
  lines.push('## ESCALAÇÕES')
  lines.push('(Não comente em que vaga cada jogador atuou nem cite FLEX: a escalação é estratégia do time e não demérito do jogador.)')
  Object.entries(ctx.lineups).forEach(([t, l]) => {
    lines.push(`${t} — titulares: ${l.starters.map(p => `${p.name}${slotLabel(p)} ${f2(p.pts)}`).join(', ')}`)
    if (l.bench.length) lines.push(`${t} — banco: ${l.bench.map(p => `${p.name} ${f2(p.pts)}`).join(', ')}`)
  })
  lines.push('')
  lines.push('## FRANQUIAS (só até esta semana)')
  if (ctx.currentChampion) {
    const cc = ctx.currentChampion
    lines.push(`ATUAL CAMPEÃO: ${cc.team} (campeão de ${cc.season}). Só ${cc.team} pode ser chamado de "atual campeão" ou "defensor do título"; qualquer outro campeão é apenas "campeão de [ano]".`)
    ctx.teams.filter(t => norm(t) !== norm(cc.team)).forEach(t => {
      const titles = Object.entries(ctx.honors).filter(([, h]) => norm(h.champion) === norm(t)).map(([y]) => y)
      if (titles.length) lines.push(`ATENÇÃO: ${t} NÃO é o atual campeão (foi campeão em ${titles.join(', ')}).`)
    })
  }
  ctx.franchises.forEach(f => lines.push(`- ${f}`))
  const hon = Object.entries(ctx.honors).sort((x, y) => Number(x[0]) - Number(y[0]))
  if (hon.length) {
    lines.push('')
    lines.push('## CAMPEÕES / VICES / UNICÓRNIOS (temporadas já decididas)')
    hon.forEach(([s, h]) => lines.push(`- ${s}: campeão ${h.champion || '—'}, vice ${h.vice || '—'}, unicórnio ${h.unicorn || '—'}`))
  }
  if (ctx.records?.length) {
    lines.push('')
    lines.push('## LIVRO DE RECORDES DA LIGA (até esta semana; pontuações em semanas simples) — consulta: cite só se tiver relação com este jogo')
    ctx.records.forEach(r => lines.push(`- ${r}`))
  }
  if (ctx.otherGames.length) {
    lines.push('')
    lines.push(`## OUTROS JOGOS DA SEMANA: ${ctx.otherGames.join(' · ')}`)
  }
  if (ctx.previousRecaps.length) {
    lines.push('')
    lines.push('## RECAPS ANTERIORES DESTES TIMES (dê continuidade às histórias se fizer sentido, mas NÃO repita aberturas, piadas nem estrutura)')
    ctx.previousRecaps.forEach(r => lines.push(`- ${r}`))
  }
  return lines.join('\n')
}

// ── Contexto da rodada inteira (matéria semanal da Tapitas News) ───────
// Todos os confrontos com os seus ganchos, os destaques da rodada, a
// classificação, o Power Ranking e a próxima rodada. Mesma regra de
// cronologia: nada do que aconteceu depois da semana pedida.
export async function buildWeekContext({ season, week }) {
  const { games } = await loadData()
  const rowsAll = teamGames(games)
  const weekRows = rowsAll.filter(x => str(x.Season) === str(season) && str(x.Week) === str(week))
  if (!weekRows.length) return null
  const ref = weekRows[0]
  const rows = rowsAll.filter(x => order(x) <= order(ref))
  const seasonRows = rows.filter(x => str(x.Season) === str(season))
  const previousRows = rows.filter(x => order(x) < order(ref))

  // Um contexto por confronto (sem repetir o espelho)
  const pairs = []
  const seen = new Set()
  weekRows.forEach(x => {
    const key = [norm(x.Team), norm(x.Opponent)].sort().join('|')
    if (seen.has(key)) return
    seen.add(key)
    pairs.push(x)
  })
  // Jogos que valem mais primeiro: final, playoffs, unicórnio, temporada regular, consolação
  const weight = x => (isFinal(x) ? 0 : stage(x) === 'playoffs' ? 1 : isUnicorn(x) ? 2 : stage(x) === 'reg season' ? 3 : 4)
  pairs.sort((x, y) => weight(x) - weight(y))
  const matchups = (await Promise.all(pairs.map(x => buildMatchupContext({ season, week, team: str(x.Team), opp: str(x.Opponent) })))).filter(Boolean)

  // Destaques da rodada
  const byScore = [...weekRows].sort((a, b) => num(b.PF) - num(a.PF))
  // (o placar do contexto já vem formatado "123.45": Number, não num)
  const margins = matchups.map(m => ({ m, margin: Math.abs(Number(m.score[m.teams[0]]) - Number(m.score[m.teams[1]])) })).sort((a, b) => b.margin - a.margin)
  const players = weekRows.flatMap(x => lineup(x).starters.filter(p => p.slot !== 'DEF').map(p => ({ ...p, team: str(x.Team) }))).sort((a, b) => b.pts - a.pts)
  const flops = players.filter(p => p.slot !== 'K').sort((a, b) => a.pts - b.pts).slice(0, 3)
  const table = standings(seasonRows, str(season))
  const tableBefore = standings(seasonRows.filter(x => order(x) < order(ref)), str(season))
  const semJogo = (await getSheetRows('PR_SEM_JOGO', { fresh: true }).catch(() => []))
    .filter(r => str(r.Season) === str(season) && str(r.Week).replace(/^'/, '') === str(week) && num(r['Power Ranking']) > 0)
  const pr = [...weekRows.filter(x => num(x['Power Ranking']) > 0), ...semJogo.map(r => ({ ...r, semJogo: true }))]
    .sort((x, y) => num(x['Power Ranking']) - num(y['Power Ranking']))
    .map(x => ({ team: str(x.Team), pos: num(x['Power Ranking']), delta: str(x['PR Delta']), semJogo: !!x.semJogo }))

  // Próxima rodada: os pares (sem placar) da planilha ou do Sleeper
  let nextWeek = null
  const later = rowsAll.filter(x => str(x.Season) === str(season) && order(x) > order(ref)).sort((a, b) => order(a) - order(b))
  if (later.length) {
    const w = str(later[0].Week)
    const ps = []
    const s2 = new Set()
    later.filter(x => str(x.Week) === w).forEach(x => {
      const key = [norm(x.Team), norm(x.Opponent)].sort().join('|')
      if (s2.has(key)) return
      s2.add(key)
      ps.push([str(x.Team), str(x.Opponent)])
    })
    nextWeek = { week: w, pairs: ps }
  } else {
    const info = await getLeagueInfo().catch(() => null)
    if (info?.season === str(season)) {
      const n = Math.floor(weekNum(ref)) + 1
      const ms = await getSleeperWeek(n, { closedThrough: n - 1 }).catch(() => [])
      if (ms.length) nextWeek = { week: String(n), pairs: ms.map(m => m.teams.map(t => t.team)) }
    }
  }
  if (nextWeek) {
    nextWeek.pairs = nextWeek.pairs.map(([a, b]) => {
      const hh = h2h(rows, a, b, { ...ref, Season: str(season), Week: String(Number(str(week)) + 0.5) })
      const ra = table.find(r => norm(r.team) === norm(a))
      const rb = table.find(r => norm(r.team) === norm(b))
      return { a, b, series: hh.meetings.length ? `${a} ${hh.wa} x ${hh.wb} ${b} em ${hh.meetings.length} jogos` : 'primeiro confronto', records: [ra && recordStr(ra), rb && recordStr(rb)] }
    })
  }

  const first = matchups[0]
  const phase = await buildSeasonPhase({ season, week, seasonRows, table }).catch(err => { console.error('[recap] season phase', err.message); return null })
  return {
    mode: 'week',
    phase,
    season: str(season),
    week: str(week),
    stage: str((pairs[0] || ref).GameStage),
    matchups,
    highs: {
      top: byScore[0] && { team: str(byScore[0].Team), pf: f2(num(byScore[0].PF)) },
      low: byScore[byScore.length - 1] && { team: str(byScore[byScore.length - 1].Team), pf: f2(num(byScore[byScore.length - 1].PF)) },
      biggest: margins[0] && { teams: margins[0].m.teams, winner: margins[0].m.winner, margin: f2(margins[0].margin) },
      closest: margins[margins.length - 1] && { teams: margins[margins.length - 1].m.teams, winner: margins[margins.length - 1].m.winner, margin: f2(margins[margins.length - 1].margin) },
      players: players.slice(0, 6),
      flops,
    },
    table: table.map(r => {
      const was = tableBefore.find(b => norm(b.team) === norm(r.team))
      return { ...r, was: was?.rank || null }
    }),
    powerRanking: pr,
    recaps: weekRows.filter(x => str(x['Recap da Partida'])).map(x => `${str(x.Team)} vs ${str(x.Opponent)}: ${trimRecap(x['Recap da Partida'], 700)}`),
    nextWeek,
    honors: first?.honors || honors(previousRows),
    currentChampion: first?.currentChampion || null,
    records: first?.records || recordBook(rows, honors(previousRows)),
  }
}

export function renderWeekContext(ctx) {
  const L = []
  L.push(`# DOSSIÊ DA RODADA — ${ctx.season} · Week ${ctx.week} · ${ctx.stage}`)
  L.push('')
  const phaseLines = renderSeasonPhase(ctx.phase)
  if (phaseLines.length) { L.push(...phaseLines); L.push('') }
  L.push('## CONFRONTOS (placar e os ganchos mais fortes de cada um — já calculados e verificados)')
  ctx.matchups.forEach(m => {
    const [a, b] = m.teams
    L.push(`### ${a} ${m.score[a]} x ${m.score[b]} ${b}${m.winner ? ` → vitória de ${m.winner}` : ' → empate'}${m.gameType && m.gameType !== m.stage ? ` (${m.gameType})` : ''}`)
    m.angles.filter(x => x.w >= 2).slice(0, 8).forEach(x => L.push(`- ${x.text}`))
    Object.entries(m.lineups).forEach(([t, l]) => {
      const top = [...l.starters].sort((x, y) => y.pts - x.pts).slice(0, 3).map(p => `${p.name} ${f2(p.pts)}`).join(', ')
      if (top) L.push(`- Melhores de ${t}: ${top}`)
    })
  })
  const h = ctx.highs
  L.push('')
  L.push('## DESTAQUES DA RODADA')
  if (h.top) L.push(`- Maior pontuação: ${h.top.team} (${h.top.pf})`)
  if (h.low) L.push(`- Menor pontuação: ${h.low.team} (${h.low.pf})`)
  if (h.biggest) L.push(`- Maior vitória: ${h.biggest.winner} (${h.biggest.teams.join(' x ')}, margem ${h.biggest.margin})`)
  if (h.closest) L.push(`- Jogo mais apertado: ${h.closest.teams.join(' x ')}, margem ${h.closest.margin}${h.closest.winner ? `, vitória de ${h.closest.winner}` : ''}`)
  if (h.players.length) L.push(`- Melhores jogadores (titulares): ${h.players.map(p => `${p.name} (${p.team}) ${f2(p.pts)}`).join(' · ')}`)
  if (h.flops.length) L.push(`- Decepções (titulares): ${h.flops.map(p => `${p.name} (${p.team}) ${f2(p.pts)}`).join(' · ')}`)
  if (ctx.table.length && /reg/i.test(ctx.stage)) {
    L.push('')
    L.push(`## CLASSIFICAÇÃO DA TEMPORADA REGULAR (${ctx.phase?.phase === 'fim da temporada regular' ? 'FINAL: a temporada regular acabou nesta rodada' : 'depois desta rodada'})`)
    ctx.table.forEach(r => L.push(`${r.rank}. ${r.team} ${recordStr(r)} · ${Math.round(r.pf)} pts${r.was && r.was !== r.rank ? ` (era ${r.was}º)` : ''}`))
  }
  if (ctx.powerRanking.length) {
    L.push('')
    L.push(`## POWER RANKINGS DA SEMANA: ${ctx.powerRanking.map(p => `#${p.pos} ${p.team}${p.delta ? ` (${p.delta})` : ''}${p.semJogo ? ' [sem jogo nesta semana]' : ''}`).join(' · ')}`)
  }
  if (ctx.nextWeek?.pairs?.length) {
    L.push('')
    L.push(`## PRÓXIMA RODADA (Week ${ctx.nextWeek.week}) — só os confrontos, ainda sem resultado`)
    ctx.nextWeek.pairs.forEach(p => L.push(`- ${p.a}${p.records[0] ? ` (${p.records[0]})` : ''} x ${p.b}${p.records[1] ? ` (${p.records[1]})` : ''} · série: ${p.series}`))
  }
  if (ctx.records?.length) {
    L.push('')
    L.push('## LIVRO DE RECORDES DA LIGA (até esta rodada; pontuações em semanas simples) — consulta: cite só quando tiver relação com a rodada')
    ctx.records.forEach(r => L.push(`- ${r}`))
  }
  L.push('')
  L.push('## CAMPEÕES / VICES / UNICÓRNIOS (temporadas já decididas)')
  if (ctx.currentChampion) L.push(`ATUAL CAMPEÃO: ${ctx.currentChampion.team} (${ctx.currentChampion.season}). Só ele pode ser chamado de "atual campeão".`)
  Object.entries(ctx.honors).sort((x, y) => Number(x[0]) - Number(y[0])).forEach(([s, hh]) => L.push(`- ${s}: campeão ${hh.champion || '—'}, vice ${hh.vice || '—'}, unicórnio ${hh.unicorn || '—'}`))
  if (ctx.recaps.length) {
    L.push('')
    L.push('## RECAPS JÁ PUBLICADOS DESTA RODADA (use como apoio e para manter a mesma versão dos fatos; não copie frases)')
    ctx.recaps.forEach(r => L.push(`- ${r}`))
  }
  return L.join('\n')
}


// =============================================================================
// DOSSIÊ DA TEMPORADA (Season Recap da página History)
// =============================================================================
// Posição final pelos jogos decisivos (formato com 3rd/5th/7th/8th Place e
// Unicórnio); nas temporadas antigas, só campeão, vice e unicórnio
function finalPlaces(seasonRows) {
  const place = { 'tapitas bowl': [1, 2], '3rd place': [3, 4], '5th place': [5, 6], '7th place': [7, null], '8th place': [8, null], unicornio: [9, 10], unicorn: [9, 10] }
  const out = {}
  seasonRows.forEach(g => {
    const p = place[gtype(g)]
    if (!p) return
    const r = resultOf(g)
    const pos = r === 'W' ? p[0] : r === 'L' ? p[1] : null
    if (pos) out[str(g.Team)] = pos
  })
  return out
}

export async function buildSeasonContext({ season }) {
  const { games, transactions } = await loadData()
  const rowsAll = teamGames(games)
  const seasonRows = rowsAll.filter(x => str(x.Season) === str(season))
  if (!seasonRows.length) return null
  const last = [...seasonRows].sort(byOrder)[seasonRows.length - 1]
  const rows = rowsAll.filter(x => order(x) <= order(last))
  const previousRows = rowsAll.filter(x => Number(str(x.Season)) < Number(season))
  const hon = honors(rows)
  const h = hon[str(season)] || {}
  const reg = seasonRows.filter(isReg)
  const table = standings(seasonRows, str(season)).map(r => {
    const pa = reg.filter(x => norm(x.Team) === norm(r.team)).reduce((t, x) => t + num(x.PA), 0)
    return { ...r, pa }
  })
  const places = finalPlaces(seasonRows)

  // Playoffs e consolação, em ordem
  const decisive = uniqueGames(seasonRows.filter(x => !isReg(x))).sort(byOrder).map(x => {
    const r = resultOf(x)
    const winner = r === 'W' ? str(x.Team) : r === 'L' ? str(x.Opponent) : null
    return { week: str(x.Week), stage: str(x.GameStage), type: str(x.GameType), a: str(x.Team), b: str(x.Opponent), pa: f2(num(x.PF)), pb: f2(num(x.PA)), winner }
  })

  // Campanha semana a semana de cada time (temporada regular)
  const runs = table.map(r => {
    const list = reg.filter(x => norm(x.Team) === norm(r.team)).sort(byOrder)
    return { team: r.team, seq: list.map(x => resultOf(x)).join('') }
  })

  // Destaques
  const single = seasonRows.filter(x => !isDouble(x))
  const byPF = [...single].sort((a, b) => num(b.PF) - num(a.PF))
  const wins = uniqueGames(single).map(x => (resultOf(x) === 'L' ? { ...x, Team: x.Opponent, Opponent: x.Team, PF: x.PA, PA: x.PF } : x)).filter(x => num(x.PF) !== num(x.PA))
  const byMargin = [...wins].sort((a, b) => (num(b.PF) - num(b.PA)) - (num(a.PF) - num(a.PA)))
  const starters = single.flatMap(x => lineup(x).starters.map(p => ({ ...p, team: str(x.Team), week: str(x.Week), stage: stage(x) })))
  const topGames = [...starters].filter(p => p.slot !== 'DEF').sort((a, b) => b.pts - a.pts).slice(0, 8)
  // Total de pontos como titular na temporada (jogador por time)
  const totals = {}
  starters.forEach(p => {
    const k = `${p.name}|${p.team}`
    totals[k] = totals[k] || { name: p.name, team: p.team, pts: 0, n: 0 }
    totals[k].pts += p.pts
    totals[k].n++
  })
  const totalList = Object.values(totals).sort((a, b) => b.pts - a.pts)
  const mvpByTeam = table.map(r => totalList.find(t => norm(t.team) === norm(r.team))).filter(Boolean)

  const weeklyHigh = {}
  const weeks = [...new Set(reg.map(x => str(x.Week)))]
  weeks.forEach(w => {
    const best = reg.filter(x => str(x.Week) === w).sort((a, b) => num(b.PF) - num(a.PF))[0]
    if (best) weeklyHigh[str(best.Team)] = (weeklyHigh[str(best.Team)] || 0) + 1
  })
  const pr1 = {}
  reg.filter(x => num(x['Power Ranking']) === 1).forEach(x => { pr1[str(x.Team)] = (pr1[str(x.Team)] || 0) + 1 })
  const streaks = allStreaks(seasonRows).filter(s => s.n >= 3).sort((a, b) => b.n - a.n).slice(0, 6)

  // Recordes da liga feitos nesta temporada (itens do livro com o ano)
  const book = recordBook(rows, hon)
  const seasonRecords = book.filter(line => line.includes(` ${str(season)} W`) || line.includes(` ${str(season)})`))

  const trades = (transactions || []).filter(t => String(t.season) === str(season) && t.type === 'trade').map(t =>
    t.moves.map(m => `${m.team} recebeu ${[...m.adds.map(p => p.name), ...m.picksIn.map(p => `pick R${p.round} ${p.season}`)].join(', ') || 'nada'}`).join(' · ') + ` (W${t.week})`)
  const moves = {}
  ;(transactions || []).filter(t => String(t.season) === str(season) && t.type !== 'trade').forEach(t => t.teams.forEach(tm => { moves[tm] = (moves[tm] || 0) + 1 }))

  const prevHon = honors(previousRows)
  const prevSeason = String(Number(season) - 1)
  return {
    mode: 'season',
    season: str(season),
    champion: h.champion || null,
    vice: h.vice || null,
    unicorn: h.unicorn || null,
    previous: prevHon[prevSeason] ? { season: prevSeason, ...prevHon[prevSeason] } : null,
    table,
    places,
    decisive,
    runs,
    highs: {
      topScores: byPF.slice(0, 5).map(x => `${str(x.Team)} ${f2(num(x.PF))} (W${str(x.Week)} vs ${str(x.Opponent)})`),
      lowScores: byPF.slice(-3).reverse().map(x => `${str(x.Team)} ${f2(num(x.PF))} (W${str(x.Week)} vs ${str(x.Opponent)})`),
      biggestWins: byMargin.slice(0, 3).map(x => `${str(x.Team)} ${f2(num(x.PF))} x ${f2(num(x.PA))} ${str(x.Opponent)} (W${str(x.Week)}, margem ${f2(num(x.PF) - num(x.PA))})`),
      closest: byMargin.slice(-3).reverse().map(x => `${str(x.Team)} ${f2(num(x.PF))} x ${f2(num(x.PA))} ${str(x.Opponent)} (W${str(x.Week)}, margem ${f2(num(x.PF) - num(x.PA))})`),
      topGames: topGames.map(p => `${p.name} (${p.team}) ${f2(p.pts)} na W${p.week}`),
      topTotals: totalList.slice(0, 10).map(t => `${t.name} (${t.team}) ${f2(t.pts)} em ${t.n} jogo(s) como titular`),
      mvpByTeam: mvpByTeam.map(t => `${t.team}: ${t.name} ${f2(t.pts)}`),
      weeklyHigh: Object.entries(weeklyHigh).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} ${n}`),
      pr1: Object.entries(pr1).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} ${n}`),
      streaks: streaks.map(s => `${s.type === 'W' ? 'vitórias' : 'derrotas'}: ${s.n} seguidas (${streakWhere(s)})`),
    },
    seasonRecords,
    trades,
    moves: Object.entries(moves).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} ${n}`),
    weekRecaps: [...new Set(seasonRows.filter(x => isFinal(x) || isUnicorn(x)).map(x => str(x['Recap da Partida'])).filter(Boolean))].map(r => trimRecap(r, 900)),
    honors: hon,
  }
}

export function renderSeasonContext(ctx) {
  const L = []
  const add = (title, items) => { if (items && items.length) { L.push(''); L.push(`## ${title}`); items.forEach(x => L.push(`- ${x}`)) } }
  L.push(`# DOSSIÊ DA TEMPORADA ${ctx.season} DA TAPITAS LEAGUE`)
  L.push('')
  L.push(`CAMPEÃO: ${ctx.champion || '—'} · VICE: ${ctx.vice || '—'} · UNICÓRNIO (último): ${ctx.unicorn || '—'}`)
  if (ctx.previous) L.push(`Temporada anterior (${ctx.previous.season}): campeão ${ctx.previous.champion || '—'}, vice ${ctx.previous.vice || '—'}, unicórnio ${ctx.previous.unicorn || '—'}.`)
  L.push('')
  L.push('## CLASSIFICAÇÃO FINAL DA TEMPORADA REGULAR')
  ctx.table.forEach(r => L.push(`${r.rank}. ${r.team} ${recordStr(r)} · ${f2(r.pf)} pontos feitos · ${f2(r.pa)} sofridos${ctx.places[r.team] ? ` · terminou a temporada em ${ctx.places[r.team]}º` : ''}`))
  add('PLAYOFFS E CONSOLAÇÃO (em ordem)', ctx.decisive.map(d => `W${d.week} ${d.type || d.stage}: ${d.a} ${d.pa} x ${d.pb} ${d.b}${d.winner ? ` → ${d.winner}` : ' → empate'}`))
  add('CAMPANHA DE CADA TIME SEMANA A SEMANA (temporada regular; W = vitória, L = derrota)', ctx.runs.map(r => `${r.team}: ${r.seq}`))
  const h = ctx.highs
  add('MAIORES PONTUAÇÕES DE TIME', h.topScores)
  add('MENORES PONTUAÇÕES DE TIME', h.lowScores)
  add('MAIORES VITÓRIAS', h.biggestWins)
  add('JOGOS MAIS APERTADOS', h.closest)
  add('MELHORES ATUAÇÕES INDIVIDUAIS (titular, um jogo)', h.topGames)
  add('JOGADORES QUE MAIS PONTUARAM NA TEMPORADA (como titular)', h.topTotals)
  add('MVP DE CADA TIME (mais pontos como titular)', h.mvpByTeam)
  add('MAIOR PONTUAÇÃO DA SEMANA (temporada regular): quantas vezes cada time', h.weeklyHigh)
  add('SEMANAS EM #1 DO POWER RANKING (temporada regular)', h.pr1)
  add('SEQUÊNCIAS DA TEMPORADA', h.streaks)
  add('RECORDES DA LIGA FEITOS NESTA TEMPORADA (já verificados)', ctx.seasonRecords)
  add('TRADES DA TEMPORADA', ctx.trades)
  add('MOVIMENTAÇÕES (waivers e free agents) POR TIME', ctx.moves)
  add('RECAPS JÁ PUBLICADOS DA FINAL E DO UNICÓRNIO (mantenha a mesma versão dos fatos; não copie frases)', ctx.weekRecaps)
  L.push('')
  L.push('## CAMPEÕES / VICES / UNICÓRNIOS DA HISTÓRIA')
  Object.entries(ctx.honors).sort((x, y) => Number(x[0]) - Number(y[0])).forEach(([s, hh]) => L.push(`- ${s}: campeão ${hh.champion || '—'}, vice ${hh.vice || '—'}, unicórnio ${hh.unicorn || '—'}`))
  return L.join('\n')
}

// =============================================================================
// DOSSIÊ DO DRAFT (Draft Recap da página Draft)
// =============================================================================
const TAGGED = ['tag', 'tagged', 'tageado', 'tageada']

export async function buildDraftContext({ season }) {
  const [board, { games }] = await Promise.all([getSheetRows('DRAFT_BOARD', { fresh: true }), loadData()])
  const picks = board.filter(r => str(r.Season) === str(season)).map(r => ({
    round: num(r.Round), pick: num(r.Pick), team: str(r.Team), player: str(r.Player), pos: str(r.Position).toUpperCase(),
    tag: TAGGED.includes(norm(r.Tag_Ok)),
  })).sort((a, b) => a.pick - b.pick)
  if (!picks.length) return null

  // Dados do Sleeper: anos de NFL, time da NFL e ADP/projeção da temporada
  let meta = new Map(), proj = {}
  try {
    const chain = await getLeagueChain()
    const league = chain.find(l => l.season === str(season))
    if (league) {
      const drafts = await fetchJson(`https://api.sleeper.app/v1/league/${league.leagueId}/drafts`)
      const d = (drafts || []).find(x => str(x.season) === str(season)) || (drafts || [])[0]
      if (d) {
        const sp = await fetchJson(`https://api.sleeper.app/v1/draft/${d.draft_id}/picks`)
        ;(sp || []).forEach(p => meta.set(Number(p.pick_no), { id: str(p.player_id), years: p.metadata?.years_exp, nfl: p.metadata?.team || '' }))
      }
      proj = await fetchJson(`https://api.sleeper.app/v1/projections/nfl/regular/${season}`).catch(() => ({}))
    }
  } catch (err) {
    console.error('[draft-context] sleeper', err.message)
  }
  const info = p => {
    const m = meta.get(p.pick) || {}
    const pr = m.id ? proj[m.id] : null
    const adp = pr && Number(pr.adp_2qb) < 900 ? Number(pr.adp_2qb) : null
    const pts = pr && Number(pr.pts_half_ppr) > 0 ? Number(pr.pts_half_ppr) : null
    return { ...p, rookie: String(m.years) === '0', nfl: m.nfl, adp, pts }
  }
  const all = picks.map(info)

  // Temporada anterior: classificação final e campeão (ordem do draft)
  const prev = String(Number(season) - 1)
  const prevRows = teamGames(games).filter(x => str(x.Season) === prev)
  const prevTable = standings(prevRows, prev)
  const prevPlaces = finalPlaces(prevRows)
  const prevHon = honors(teamGames(games).filter(x => Number(str(x.Season)) <= Number(prev)))[prev] || {}

  const teams = [...new Set(all.map(p => p.team))]
  const byTeam = teams.map(team => {
    const list = all.filter(p => p.team === team)
    const counts = {}
    list.forEach(p => { counts[p.pos] = (counts[p.pos] || 0) + 1 })
    const pr = prevTable.find(r => norm(r.team) === norm(team))
    return { team, list, counts, prev: pr ? `${recordStr(pr)} na temporada regular de ${prev}${prevPlaces[team] ? `, terminou em ${prevPlaces[team]}º` : ''}` : '' }
  })
  const firstAt = {}
  all.forEach(p => { if (!firstAt[p.pos]) firstAt[p.pos] = p })
  // Barganhas e apostas: só jogadores de linha com ADP de verdade (K e DEF
  // quase não têm ADP) e sem as tags, que custam uma pick fixa
  const withAdp = all.filter(p => p.adp && p.adp < 250 && !p.tag && !['K', 'DEF'].includes(p.pos))
  const steals = [...withAdp].sort((a, b) => (b.pick - b.adp) - (a.pick - a.adp)).slice(0, 5)
  const reaches = [...withAdp].sort((a, b) => (a.pick - a.adp) - (b.pick - b.adp)).slice(0, 5)
  return {
    mode: 'draft',
    season: str(season),
    rounds: Math.max(...all.map(p => p.round)),
    picks: all,
    byTeam,
    firstAt,
    steals: steals.filter(p => p.pick - p.adp >= 10),
    reaches: reaches.filter(p => p.adp - p.pick >= 10),
    rookies: all.filter(p => p.rookie),
    tags: all.filter(p => p.tag),
    previous: { season: prev, champion: prevHon.champion || null, vice: prevHon.vice || null, unicorn: prevHon.unicorn || null },
  }
}

export function renderDraftContext(ctx) {
  const L = []
  const fmt = p => `${p.round}.${String(((p.pick - 1) % ctx.byTeam.length) + 1).padStart(2, '0')} (#${p.pick}) ${p.player} ${p.pos}${p.nfl ? ` ${p.nfl}` : ''}${p.rookie ? ' · ROOKIE' : ''}${p.tag ? ' · TAG (mantido da temporada anterior)' : ''}${p.adp ? ` · ADP ${p.adp.toFixed(1)}` : ''}`
  L.push(`# DOSSIÊ DO DRAFT ${ctx.season} DA TAPITAS LEAGUE`)
  L.push(`${ctx.rounds} rodadas, ${ctx.byTeam.length} times, draft snake, liga com 2 QBs titulares. ADP = posição média no draft em ligas 2QB do Sleeper (referência de mercado; pick bem depois do ADP = barganha, bem antes = aposta).`)
  if (ctx.previous.champion) L.push(`Temporada anterior (${ctx.previous.season}): campeão ${ctx.previous.champion}, vice ${ctx.previous.vice || '—'}, unicórnio ${ctx.previous.unicorn || '—'}.`)
  ctx.byTeam.forEach(t => {
    L.push('')
    L.push(`## ${t.team}${t.prev ? ` (${t.prev})` : ''}`)
    L.push(`Por posição: ${Object.entries(t.counts).map(([k, v]) => `${k} ${v}`).join(', ')}`)
    t.list.forEach(p => L.push(`- ${fmt(p)}`))
  })
  L.push('')
  L.push('## PRIMEIRO JOGADOR DE CADA POSIÇÃO')
  Object.values(ctx.firstAt).forEach(p => L.push(`- ${p.pos}: ${p.player} (${p.team}, pick #${p.pick})`))
  const add = (title, items) => { if (items.length) { L.push(''); L.push(`## ${title}`); items.forEach(p => L.push(`- ${p.team}: ${fmt(p)}`)) } }
  add('TAGS (jogadores mantidos da temporada anterior)', ctx.tags)
  add('ROOKIES DRAFTADOS', ctx.rookies)
  add('BARGANHAS (pick bem depois do ADP)', ctx.steals)
  add('APOSTAS (pick bem antes do ADP)', ctx.reaches)
  return L.join('\n')
}
