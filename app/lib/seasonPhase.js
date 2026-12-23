// Momento da temporada para os textos de IA (recaps, Power Ranking, matéria e
// meme da rodada): quantas semanas faltam na temporada regular, quem estaria
// nos playoffs e na consolação se a temporada acabasse hoje, o fim da
// temporada regular (seeds e jogos da semana 15) e, nos playoffs, quem segue
// vivo e o que vem na próxima semana.
//
// Formato atual (desde 2026; ver app/lib/consolation.js):
//   Temporada regular: semanas 1 a 14 (o Sleeper diz: playoff_week_start - 1).
//   Playoffs (6 times): os campeões das divisões são os seeds 1 e 2 e folgam
//     na semana 15; os seeds 3 a 6 são as melhores campanhas restantes.
//     15: Wild Card 3x6 e 4x5 · 16: Conf Finals (1 x vencedor do 4x5, 2 x
//     vencedor do 3x6) e 5th Place (perdedores do Wild Card) · 17: Tapitas
//     Bowl e 3rd Place.
//   Consolação (seeds 7 a 10): 15: 7x8 (vencedor termina em 7º) e 9x10
//     (perdedor vai pro Unicórnio Bowl) · 16: perdedor do 7x8 x vencedor do
//     9x10 (vencedor termina em 8º, perdedor vai pro Unicórnio Bowl) · 17:
//     Unicórnio Bowl (perdedor é o Unicórnio).
// Cronologia: só usa o que já tinha acontecido até a semana do texto. Do
// Sleeper vêm só as divisões e o chaveamento (quem joga com quem), nunca
// resultados.

import { cached, fetchJson } from './cache'
import { getLeagueRosters, getSleeperLeagueId } from './leagueRosters'
import { CONSOLATION_FORMAT_SINCE } from './consolation'

const str = v => String(v ?? '').trim()
const norm = v => str(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const num = v => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0 }
const weekNum = w => { const n = (str(w).match(/\d+/g) || []).map(Number); return n.length ? Math.max(...n) : 0 }
const stageOf = g => norm(g.GameStage)
const typeOf = g => norm(g.GameType)
const resultOf = g => {
  const r = str(g.Result).toUpperCase()
  if (r) return r[0]
  const pf = num(g.PF), pa = num(g.PA)
  return pf > pa ? 'W' : pf < pa ? 'L' : 'T'
}
const rec = r => `${r.w}-${r.l}${r.t ? `-${r.t}` : ''}`
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`

const PLAYOFF_SPOTS = 6
const CONSOLATION_TYPES = ['7th place', 'consolation bracket', '8th place', 'unicornio', 'unicorn']

// Divisões e chaveamento da temporada atual no Sleeper (nomes da planilha)
function sleeperSeason() {
  return cached('sleeper:season-phase', 600, async () => {
    const id = await getSleeperLeagueId()
    const base = `https://api.sleeper.app/v1/league/${id}`
    const [league, rosters, bracket, teams] = await Promise.all([
      fetchJson(base),
      fetchJson(`${base}/rosters`),
      fetchJson(`${base}/winners_bracket`).catch(() => []),
      getLeagueRosters(),
    ])
    const nameOf = new Map((teams || []).filter(t => t.rosterId != null).map(t => [String(t.rosterId), t.team]))
    const divName = k => str(league?.metadata?.[`division_${k}`]) || `Divisão ${k}`
    const division = {}
    ;(Array.isArray(rosters) ? rosters : []).forEach(r => {
      const team = nameOf.get(String(r.roster_id))
      if (team && r.settings?.division) division[norm(team)] = divName(r.settings.division)
    })
    const team = v => (v == null ? null : nameOf.get(String(v)) || null)
    return {
      season: str(league?.season),
      regWeeks: (Number(league?.settings?.playoff_week_start) || 15) - 1,
      division,
      divisionNames: [divName(1), divName(2)],
      bracket: (Array.isArray(bracket) ? bracket : []).map(m => ({ r: Number(m.r), m: Number(m.m), p: Number(m.p) || 0, t1: team(m.t1), t2: team(m.t2), t1From: m.t1_from || null, t2From: m.t2_from || null })),
    }
  })
}

// Seeds pela regra: líderes das divisões em 1 e 2, depois a campanha
// (a tabela já vem ordenada por vitórias e pontos feitos)
function seedsByRule(table, division) {
  const leaders = []
  const seen = new Set()
  table.forEach(r => {
    const d = division[norm(r.team)]
    if (d && !seen.has(d)) { seen.add(d); leaders.push(r) }
  })
  if (leaders.length < 2) return table.map((r, i) => ({ ...r, seed: i + 1 }))
  const rest = table.filter(r => !leaders.includes(r))
  return [...leaders, ...rest].map((r, i) => ({ ...r, seed: i + 1, leader: i < 2 ? division[norm(r.team)] : '' }))
}

// Seeds finais pelo chaveamento do Sleeper: folgas (1 e 2), os 4 do Wild
// Card pela campanha (3 a 6) e o resto pela campanha (7 a 10)
function seedsFromBracket(table, bracket, division) {
  const r2 = bracket.filter(m => m.r === 2 && !m.p)
  const bye = k => r2.find(m => m.t2From?.w === k)?.t1
  const byes = [bye(1), bye(2)]
  const wc = bracket.filter(m => m.r === 1).flatMap(m => [m.t1, m.t2]).filter(Boolean)
  if (byes.some(b => !b) || wc.length !== 4) return null
  const row = t => table.find(r => norm(r.team) === norm(t))
  const inPlayoffs = new Set([...byes, ...wc].map(norm))
  const ordered = [...byes.map(row), ...wc.map(row).sort((a, b) => a.rank - b.rank), ...table.filter(r => !inPlayoffs.has(norm(r.team)))]
  if (ordered.some(r => !r)) return null
  return ordered.map((r, i) => ({ ...r, seed: i + 1, leader: i < 2 ? division[norm(r.team)] || '' : '' }))
}

// Garantido nos playoffs / eliminado (contas seguras, sem depender de
// desempate): cada time joga 1 vez por semana
function clinchStatus(table, remaining, division) {
  const max = r => r.w + r.t / 2 + remaining
  const wins = r => r.w + r.t / 2
  const out = {}
  table.forEach(x => {
    const others = table.filter(y => y !== x)
    // Eliminado: 6 times já têm mais vitórias do que ele pode chegar e ele não
    // alcança o líder da divisão
    const above = others.filter(y => wins(y) > max(x)).length
    const d = division[norm(x.team)]
    const divLeader = d ? Math.max(...others.filter(y => division[norm(y.team)] === d).map(wins)) : Infinity
    if (above >= PLAYOFF_SPOTS && max(x) < divLeader) out[norm(x.team)] = 'eliminado dos playoffs (já não alcança a 6ª vaga), vai para a consolação'
    // Garantido: no máximo 4 times ainda podem terminar com tantas vitórias
    else if (others.filter(y => max(y) >= wins(x)).length <= PLAYOFF_SPOTS - 2) out[norm(x.team)] = 'vaga nos playoffs garantida'
  })
  return out
}

// Resultado de cada jogo decisivo já jogado na temporada: { 'wild card': [{ winner, loser }] }
function decidedGames(seasonRows) {
  const games = {}
  const seen = new Set()
  seasonRows.filter(g => stageOf(g) !== 'reg season').forEach(g => {
    const key = `${weekNum(g.Week)}|${[norm(g.Team), norm(g.Opponent)].sort().join('|')}`
    if (seen.has(key)) return
    seen.add(key)
    const r = resultOf(g)
    const winner = r === 'L' ? str(g.Opponent) : str(g.Team)
    const loser = r === 'L' ? str(g.Team) : str(g.Opponent)
    ;(games[typeOf(g)] = games[typeOf(g)] || []).push({ winner, loser, week: weekNum(g.Week) })
  })
  return games
}

export async function buildSeasonPhase({ season, week, seasonRows, table }) {
  const w = weekNum(week)
  const sl = await sleeperSeason().catch(() => null)
  const live = sl && sl.season === str(season) ? sl : null
  const regRows = seasonRows.filter(g => stageOf(g) === 'reg season')
  const hasPost = seasonRows.some(g => stageOf(g) !== 'reg season')
  const regWeeks = live ? live.regWeeks : hasPost || w > 14 ? Math.max(14, ...regRows.map(g => weekNum(g.Week))) : 14
  const format = Number(season) >= CONSOLATION_FORMAT_SINCE
  const division = live?.division || {}
  const divisions = live?.divisionNames?.join(' e ') || 'NFC e AFC'
  const phase = w < regWeeks ? 'regular' : w === regWeeks ? 'fim da temporada regular' : 'playoffs'
  const lines = []
  const teamNotes = {}
  const note = (team, text) => { teamNotes[norm(team)] = [...(teamNotes[norm(team)] || []), text] }

  if (phase === 'regular') {
    const left = regWeeks - w
    lines.push(`Semana ${w} de ${regWeeks} da temporada regular: ${left === 1 ? 'falta só 1 rodada (a próxima é a ÚLTIMA da temporada regular)' : `faltam ${left} rodadas`} até os playoffs e a consolação (semanas ${regWeeks + 1} a ${regWeeks + 3}). A temporada regular continua: não escreva como se ela tivesse acabado.`)
  } else if (phase === 'fim da temporada regular') {
    lines.push(`ESTA FOI A ÚLTIMA RODADA DA TEMPORADA REGULAR (semana ${regWeeks} de ${regWeeks}). A classificação desta semana é a FINAL: ela define os playoffs e a consolação, que começam na semana ${regWeeks + 1}. Não escreva como se a temporada regular continuasse nas próximas semanas: trate como o fim de uma etapa, com balanço da campanha e o que vem no mata-mata.`)
  } else {
    lines.push(`A temporada regular (semanas 1 a ${regWeeks}) já acabou. Semana ${w}: ${w - regWeeks}ª de 3 semanas de mata-mata (playoffs e consolação)${w - regWeeks >= 3 ? ', a ÚLTIMA da temporada' : ''}.`)
  }

  if (format) {
    lines.push(`COMO FUNCIONA O MATA-MATA: 6 times vão aos playoffs. Os campeões das divisões (${divisions}) são os seeds 1 e 2 e folgam na semana ${regWeeks + 1}; os seeds 3 a 6 são as melhores campanhas restantes (vitórias, depois pontos feitos). Semana ${regWeeks + 1}: Wild Card (3º x 6º e 4º x 5º). Semana ${regWeeks + 2}: Conf Finals (seed 1 x vencedor do 4x5, seed 2 x vencedor do 3x6) e 5th Place entre os perdedores do Wild Card. Semana ${regWeeks + 3}: Tapitas Bowl (a final) e 3rd Place.`)
    lines.push(`CONSOLAÇÃO (os 4 de fora, seeds 7 a 10), para fugir do Unicórnio (o último lugar, a vergonha da liga): semana ${regWeeks + 1}: 7º x 8º (o vencedor termina em 7º e está salvo) e 9º x 10º (o perdedor cai direto no Unicórnio Bowl); semana ${regWeeks + 2}: perdedor do 7x8 x vencedor do 9x10 (o vencedor termina em 8º, o perdedor vai pro Unicórnio Bowl); semana ${regWeeks + 3}: Unicórnio Bowl, e quem perde é o Unicórnio da temporada. Por isso terminar em 7º ou 8º é bem melhor que 9º ou 10º: o 7º e o 8º precisam de 1 vitória em 2 chances para escapar do Unicórnio Bowl; o 9º e o 10º precisam de 2 vitórias seguidas (perder a primeira já manda pro Unicórnio Bowl).`)
  }

  // Projeção de seeds: da 5ª semana em diante (antes disso é ruído)
  if (format && phase !== 'playoffs' && table.length >= 8 && w >= 5) {
    const final = phase === 'fim da temporada regular'
    const seeds = (final && live && seedsFromBracket(table, live.bracket, division)) || seedsByRule(table, division)
    const label = s => `${s.seed}º ${s.team} (${rec(s)}${s.leader ? `, líder da ${s.leader}` : ''})`
    lines.push(`${final ? 'SEEDS FINAIS' : 'SE A TEMPORADA ACABASSE HOJE'}: playoffs: ${seeds.slice(0, PLAYOFF_SPOTS).map(label).join(' · ')} | consolação: ${seeds.slice(PLAYOFF_SPOTS).map(label).join(' · ')}`)
    const s = k => seeds[k - 1]
    if (final) {
      lines.push(`SEMANA ${regWeeks + 1}: Wild Card ${s(3).team} x ${s(6).team} e ${s(4).team} x ${s(5).team} · folgam ${s(1).team} e ${s(2).team} (já esperam nas Conf Finals) · consolação: ${s(7).team} x ${s(8).team} (7th Place) e ${s(9).team} x ${s(10).team} (o perdedor vai pro Unicórnio Bowl).`)
      seeds.forEach(x => note(x.team, x.seed <= 2
        ? `terminou como seed ${x.seed}${x.leader ? ` (campeão da ${x.leader})` : ''}: folga na semana ${regWeeks + 1} e já está nas Conf Finals`
        : x.seed <= PLAYOFF_SPOTS ? `terminou como seed ${x.seed}: joga o Wild Card na semana ${regWeeks + 1} contra ${s(9 - x.seed).team}`
          : x.seed <= 8 ? `terminou em ${x.seed}º, fora dos playoffs: na consolação joga contra ${s(15 - x.seed).team} (7th Place); se perder, ainda tem outra chance antes do Unicórnio Bowl`
            : `terminou em ${x.seed}º, fora dos playoffs: na consolação joga contra ${s(19 - x.seed).team} e, se perder, vai direto pro Unicórnio Bowl`))
    } else {
      const remaining = regWeeks - w
      const st = clinchStatus(table, remaining, division)
      const six = s(PLAYOFF_SPOTS), seven = s(PLAYOFF_SPOTS + 1)
      lines.push(`Linha dos playoffs hoje: 6º ${six.team} (${rec(six)}) x 7º ${seven.team} (${rec(seven)}). Linha do perigo da consolação: 8º ${s(8).team} (${rec(s(8))}) x 9º ${s(9).team} (${rec(s(9))}).`)
      Object.entries(st).forEach(([k, v]) => { const t = table.find(r => norm(r.team) === k); if (t) lines.push(`- ${t.team}: ${v}.`) })
      seeds.forEach(x => note(x.team, `${st[norm(x.team)] ? `${st[norm(x.team)]}; ` : ''}hoje seria seed ${x.seed}${x.seed <= 2 ? ' (folga no Wild Card)' : x.seed <= PLAYOFF_SPOTS ? ' (Wild Card)' : x.seed <= 8 ? ' (fora dos playoffs, na metade "segura" da consolação)' : ' (fora dos playoffs, na metade perigosa da consolação, perto do Unicórnio)'}`))
    }
  }

  if (format && phase === 'playoffs') {
    const d = decidedGames(seasonRows)
    const one = k => (d[k] || [])
    const done = []
    one('wild card').forEach(g => done.push(`Wild Card: ${g.winner} eliminou ${g.loser}`))
    one('conf finals').forEach(g => done.push(`Conf Finals: ${g.winner} venceu ${g.loser} e está no Tapitas Bowl`))
    one('tapitas bowl').forEach(g => done.push(`Tapitas Bowl: ${g.winner} é o CAMPEÃO; ${g.loser} é o vice`))
    one('3rd place').forEach(g => done.push(`3rd Place: ${g.winner} terminou em 3º, ${g.loser} em 4º`))
    one('5th place').forEach(g => done.push(`5th Place: ${g.winner} terminou em 5º, ${g.loser} em 6º`))
    one('7th place').forEach(g => done.push(`7th Place: ${g.winner} terminou em 7º e está salvo; ${g.loser} joga mais uma pela sobrevivência`))
    one('consolation bracket').forEach(g => done.push(`Consolação (9x10): ${g.winner} sobreviveu; ${g.loser} já está no Unicórnio Bowl`))
    one('8th place').forEach(g => done.push(`8th Place: ${g.winner} terminou em 8º e escapou; ${g.loser} vai pro Unicórnio Bowl`))
    const uni = one('unicornio').concat(one('unicorn'))
    uni.forEach(g => done.push(`Unicórnio Bowl: ${g.loser} é o UNICÓRNIO da temporada; ${g.winner} terminou em 9º`))
    if (done.length) lines.push(`JÁ DECIDIDO NO MATA-MATA: ${done.join(' · ')}.`)
    const round = w - regWeeks
    const next = []
    if (round === 1) {
      // Seed 1 e 2 já estão no chaveamento; o adversário é quem venceu o Wild
      // Card ligado a ele (pela planilha, se o Sleeper ainda não preencheu)
      const wcWinner = k => {
        const m = live?.bracket.find(x => x.r === 1 && x.m === k)
        const g = m && one('wild card').find(x => [x.winner, x.loser].some(t => norm(t) === norm(m.t1) || norm(t) === norm(m.t2)))
        return g ? g.winner : null
      }
      const conf = live ? live.bracket.filter(m => m.r === 2 && !m.p).map(m => [m.t1, m.t2 || (m.t2From?.w ? wcWinner(m.t2From.w) : null)]).filter(([x, y]) => x && y) : []
      if (conf.length) next.push(`Conf Finals: ${conf.map(([x, y]) => `${x} x ${y}`).join(' e ')}`)
      if (one('wild card').length === 2) next.push(`5th Place: ${one('wild card').map(g => g.loser).join(' x ')}`)
      const c7 = one('7th place')[0], c9 = one('consolation bracket')[0]
      if (c7 && c9) next.push(`8th Place: ${c7.loser} x ${c9.winner} (o perdedor vai pro Unicórnio Bowl, contra ${c9.loser})`)
    } else if (round === 2) {
      const cf = one('conf finals')
      if (cf.length === 2) next.push(`Tapitas Bowl (a final): ${cf.map(g => g.winner).join(' x ')} · 3rd Place: ${cf.map(g => g.loser).join(' x ')}`)
      const c9 = one('consolation bracket')[0], c8 = one('8th place')[0]
      if (c9 && c8) next.push(`Unicórnio Bowl: ${c9.loser} x ${c8.loser} (quem perder é o Unicórnio)`)
    }
    if (next.length) lines.push(`PRÓXIMA SEMANA (${w + 1}): ${next.join(' · ')}.`)
    if (round >= 3) lines.push('A temporada acabou nesta semana.')
  }

  return { phase, regWeeks, week: w, lines, teamNotes }
}

export function renderSeasonPhase(p, focus) {
  if (!p?.lines?.length) return []
  const L = ['## MOMENTO DA TEMPORADA (leia antes de escrever: diz em que ponto da temporada estamos e o que está em jogo; o texto tem que respeitar isto)']
  p.lines.forEach(l => L.push(l.startsWith('- ') ? l : `- ${l}`))
  ;(Array.isArray(focus) ? focus : [focus]).filter(Boolean).forEach(t => {
    const n = p.teamNotes?.[norm(t)]
    if (n?.length) L.push(`- ${t}: ${n.join('; ')}.`)
  })
  return L
}
