'use client'

import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, RotateCw } from 'lucide-react'
import { isEconomy } from '../../lib/economy'
import { TeamLogo, PositionBadge, getTeamAbbr } from '../ui'
import { useTeamFocus } from '../../context/TeamFocus'
import TeamFocusPicker from '../TeamFocusPicker'
import { WeatherIcon, weatherSummary } from './weatherUi'
import { nflLogo } from './shared'

const WEEKS = Array.from({ length: 18 }, (_, i) => String(i + 1))

function kickoffLabel(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const day = d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')
  const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  return `${day} ${time}`
}

// Ritmo da atualização: jogo rolando → a cada 30s; semana em andamento (ainda
// vai ter jogo) → a cada 10 min; semana fechada ou futura → não busca de novo.
// Cada atualização roda uma função na Vercel (CPU conta na cota): ritmo mais
// calmo e nada de atualizar com a aba escondida.
export function liveDelay(data) {
  if (!data) return 60000
  if (data.live) return 30000
  const pendingGames = Array.isArray(data.games) && data.games.some(g => !g.completed)
  const isCurrent = data.status === 'current' || (data.currentWeek && Number(data.week) === Number(data.currentWeek) && pendingGames)
  return isCurrent ? 600000 : null
}

// Busca os dados da semana e continua atualizando sozinho em horário de jogo.
// Uma falha não interrompe as atualizações, e voltar para a aba atualiza na hora.
function useWeekData(url) {
  const [state, setState] = useState({ url: null, data: null, error: null })
  const reloadRef = useRef(null)
  useEffect(() => {
    let cancelled = false
    let timer = null
    let last = null
    // Aba escondida não agenda nada; ao voltar para a aba, atualiza na hora.
    // Modo economia (até 05/11): não atualiza sozinho (fica o botão de atualizar)
    const economy = isEconomy()
    let loadedAt = 0
    const schedule = delay => { clearTimeout(timer); if (!economy && delay != null && !cancelled && document.visibilityState !== 'hidden') timer = setTimeout(load, delay) }
    function load() {
      clearTimeout(timer)
      loadedAt = Date.now()
      // Parâmetro que muda a cada 30s: resposta nova, e todo mundo nesses 30s
      // divide a mesma cópia do CDN (uma execução da função só)
      const fresh = `${url}${url.includes('?') ? '&' : '?'}_=${Math.floor(Date.now() / 30000)}`
      fetch(fresh, { cache: 'no-store' })
        .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json() })
        .then(data => {
          if (cancelled) return
          last = data
          setState({ url, data, error: null })
          schedule(liveDelay(data))
        })
        .catch(error => {
          if (cancelled) return
          setState(s => ({ url, data: s.url === url ? s.data : null, error }))
          schedule(last ? liveDelay(last) ?? 60000 : 60000)
        })
    }
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || (last && liveDelay(last) == null)) return
      // No modo economia, voltar para a aba só atualiza se a última busca tem mais de 10 min
      if (economy && Date.now() - loadedAt < 600000) return
      load()
    }
    reloadRef.current = load
    document.addEventListener('visibilitychange', onVisible)
    load()
    return () => { cancelled = true; clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible) }
  }, [url])
  const loading = state.url !== url
  return { data: loading ? null : state.data, loading, error: loading ? null : state.error, reload: () => reloadRef.current?.() }
}

// ── NFL ─────────────────────────────────────────────────────────────
function NflChip({ game, open, onToggle, focus }) {
  const { away, home, state } = game
  const showScore = state !== 'pre'
  const awayWon = game.completed && away.score > home.score
  const homeWon = game.completed && home.score > away.score
  const status = state === 'pre' ? kickoffLabel(game.date) : game.detail
  const count = (game.leaguePlayers || []).filter(p => !focus || p.fantasyTeam === focus).length
  const possessionTeam = game.possession ? [home, away].find(s => String(s.espnId) === String(game.possession))?.team : null

  return (
    <button type="button" onClick={onToggle} className={`w-[7.8rem] flex-shrink-0 rounded-lg px-2 py-1.5 text-left transition-colors ${open ? 'bg-[#EEF3FF] ring-1 ring-[#02275F]/20' : 'bg-[#F4F5F7] hover:bg-[#ECEEF1]'}`}>
      <div className="mb-0.5 flex items-center justify-between gap-1 text-[10px] font-medium">
        <span className={`truncate ${state === 'in' ? 'text-[#D01F2D]' : 'text-[#6B7280]'}`}>
          {state === 'in' && <span className="mr-1 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-[#D01F2D] align-middle" />}
          {status}
        </span>
        {game.weather && !game.completed && (
          <span className={`flex flex-shrink-0 items-center gap-0.5 ${game.weather.alert ? 'text-[#B3171F]' : 'text-[#6B7280]'}`} title={weatherSummary(game.weather)}>
            <WeatherIcon weather={game.weather} className="h-3 w-3" />
            {!game.weather.indoor && game.weather.tempC != null && <span className="tabular-nums">{Math.round(game.weather.tempC)}°</span>}
          </span>
        )}
      </div>
      {[[away, awayWon], [home, homeWon]].map(([side, won]) => (
        <div key={side.team} className="flex items-center gap-1.5 text-[13px] leading-5">
          <img src={side.logo || nflLogo(side.team)} alt="" className="h-4 w-4 flex-shrink-0 object-contain" />
          <span className={`min-w-0 flex-1 truncate ${won || !game.completed ? 'font-semibold text-[#111]' : 'text-[#6B7280]'}`}>
            {side.team}
            {state === 'in' && possessionTeam === side.team && <span className="ml-1 text-[#B8860B]">●</span>}
          </span>
          {showScore && <span className={`tabular-nums ${won || !game.completed ? 'font-semibold text-[#111]' : 'text-[#6B7280]'}`}>{side.score ?? '-'}</span>}
        </div>
      ))}
      <div className="mt-0.5 flex items-center gap-1 text-[10px] text-[#6B7280]">
        {count > 0 ? <span className="font-medium text-[#02275F]">{count} {focus ? getTeamAbbr(focus) : 'Tapitas'}</span> : <span>No Tapitas</span>}
        {count > 0 && <ChevronDown className={`h-3 w-3 transition-transform ${open ? 'rotate-180' : ''}`} />}
      </div>
    </button>
  )
}

function NflDetail({ game, focus }) {
  const weather = weatherSummary(game.weather)
  // Pontos do jogador só depois que o jogo começou
  const showPoints = game.state !== 'pre'
  // Jogadores agrupados por franquia da liga (titulares primeiro)
  const groups = new Map()
  // Com um time em foco, só os jogadores dele
  ;(game.leaguePlayers || []).filter(p => !focus || p.fantasyTeam === focus).forEach(p => {
    if (!groups.has(p.fantasyTeam)) groups.set(p.fantasyTeam, [])
    groups.get(p.fantasyTeam).push(p)
  })
  const byTeam = Array.from(groups.entries())
    .map(([team, players]) => [team, [...players].sort((a, b) => Number(b.starter) - Number(a.starter) || a.name.localeCompare(b.name))])
    .sort((a, b) => a[0].localeCompare(b[0]))

  return (
    <div className="border-t border-[#EEF0F2] px-3 py-2.5">
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[#6B7280]">
        <span className="font-semibold text-[#111]">{game.away.name} @ {game.home.name}</span>
        {game.venue && <span>{game.venue}</span>}
        {weather && <span className={`flex items-center gap-1 ${game.weather?.alert ? 'font-medium text-[#B3171F]' : ''}`}><WeatherIcon weather={game.weather} /> {weather}</span>}
        {game.downDistance && game.state === 'in' && <span className="text-[#D01F2D]">{game.downDistance}</span>}
      </div>
      {byTeam.length ? (
        <div className="flex flex-wrap gap-2">
          {byTeam.map(([team, players]) => (
            <div key={team} className="w-full rounded-lg bg-[#F7F8FA] px-2.5 py-2 sm:w-[15.5rem]">
              <div className="mb-1 flex items-center gap-1.5 text-[12px] font-semibold text-[#111]">
                <TeamLogo name={team} size={16} />
                <span className="truncate">{team}</span>
              </div>
              <div className="space-y-0.5">
                {players.map(p => (
                  <div key={p.id} className="flex min-w-0 items-center gap-1.5 text-[12px]">
                    <PositionBadge position={p.pos} />
                    <span className={`truncate ${p.starter ? 'font-semibold text-[#111]' : 'text-[#6B7280]'}`}>{p.name}</span>
                    {!p.starter && <span className="flex-shrink-0 text-[10px] text-[#9CA3AF]">BN</span>}
                    {showPoints && p.points != null && <span className={`ml-auto flex-shrink-0 tabular-nums ${p.starter ? 'font-semibold text-[#111]' : 'text-[#9CA3AF]'}`}>{p.points.toFixed(2)}</span>}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : <div className="text-[12px] text-[#6B7280]">{focus ? `No ${focus} players in this game.` : 'No Tapitas players in this game.'}</div>}
    </div>
  )
}

// ── Tapitas League ──────────────────────────────────────────────────
// Nome curto do jogo no chip (o nome inteiro fica no título, ao passar o mouse)
const SHORT_GAME_TYPE = { 'Consolation Bracket': 'Consolation' }

function matchupHref(season, m) {
  const [a, b] = m.teams
  return `/matchups?season=${encodeURIComponent(season)}&week=${encodeURIComponent(m.week)}&team=${encodeURIComponent(a.team)}&opp=${encodeURIComponent(b.team)}`
}

function TapitasChip({ season, status, m, focus }) {
  const [a, b] = m.teams
  const played = status !== 'upcoming' && (a.score > 0 || b.score > 0)
  const final = status === 'final'
  const aWon = final && a.score > b.score
  const bWon = final && b.score > a.score
  const label = m.live ? 'Live' : status === 'final' ? 'Final' : status === 'upcoming' ? 'Upcoming' : played ? 'In progress' : 'This week'
  return (
    <a href={matchupHref(season, m)} className={`w-[7.8rem] flex-shrink-0 rounded-lg px-2 py-1.5 transition-colors ${focus && m.teams.some(t => t.team === focus) ? 'bg-white ring-2 ring-inset ring-[#02275F]' : 'bg-[#F4F5F7] hover:bg-[#ECEEF1]'}`}>
      <div className="mb-0.5 flex items-center justify-between gap-1 text-[10px] font-medium">
        <span className={`flex-shrink-0 whitespace-nowrap ${m.live ? 'text-[#D01F2D]' : 'text-[#6B7280]'}`}>
          {m.live && <span className="mr-1 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-[#D01F2D] align-middle" />}
          {label}
        </span>
        {/* Ao vivo: titulares em campo agora (time de cima · de baixo) */}
        {m.live && a.playing != null && b.playing != null
          ? <span className="whitespace-nowrap font-bold tabular-nums text-[#D01F2D]" title={`Playing now: ${getTeamAbbr(a.team)} ${a.playing}, ${getTeamAbbr(b.team)} ${b.playing}`}>{a.playing}·{b.playing}</span>
          : m.gameType && <span className="min-w-0 truncate text-[#6B7280]" title={m.gameType}>{SHORT_GAME_TYPE[m.gameType] || m.gameType}</span>}
      </div>
      {[[a, aWon], [b, bWon]].map(([t, won]) => (
        <div key={t.team} className="flex items-center gap-1.5 text-[13px] leading-5" title={t.team}>
          <TeamLogo name={t.team} size={16} />
          <span className={`min-w-0 flex-1 truncate ${won || !final ? 'font-semibold text-[#111]' : 'text-[#6B7280]'}`}>{getTeamAbbr(t.team)}</span>
          <span className={`tabular-nums ${won || !final ? 'font-semibold text-[#111]' : 'text-[#6B7280]'}`}>{played ? t.score.toFixed(2) : '–'}</span>
        </div>
      ))}
      <div className="mt-0.5 flex items-center justify-between gap-1 text-[10px] font-medium">
        <span className="flex items-center gap-0.5 text-[#02275F]">Details<ChevronRight className="h-3 w-3" /></span>
        {/* Titulares que ainda vão jogar (time de cima · de baixo) */}
        {!final && a.toPlay != null && b.toPlay != null && (
          <span className="whitespace-nowrap tabular-nums text-[#6B7280]" title={`Yet to play: ${getTeamAbbr(a.team)} ${a.toPlay}, ${getTeamAbbr(b.team)} ${b.toPlay}`}>
            <span className="font-bold text-[#111]">{a.toPlay}·{b.toPlay}</span> to play
          </span>
        )}
      </div>
    </a>
  )
}

// Seletor de semana discreto: só o texto e uma seta leve (como os números da Home)
function WeekSelect({ week, onChange, maxWeek }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const close = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen(o => !o)} className="group flex items-center gap-0.5 text-[12px] font-medium text-[#3F4757] hover:text-[#111]">
        {week ? `Week ${week}` : 'Week'}
        <ChevronDown className={`h-3.5 w-3.5 text-[#9CA3AF] transition-transform group-hover:text-[#D01F2D] ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className={`absolute left-0 top-full z-50 mt-1 max-h-72 w-28 overflow-y-auto rounded-lg bg-white py-1 shadow-lg ring-1 ring-black/5`}>
          {WEEKS.filter(w => !maxWeek || Number(w) <= maxWeek).map(w => (
            <button
              key={w}
              type="button"
              onClick={() => { onChange(w); setOpen(false) }}
              className={`block w-full px-3 py-1.5 text-left text-[12px] hover:bg-[#F4F5F7] ${String(week) === w ? 'font-semibold text-[#D01F2D]' : 'text-[#3F4757]'}`}
            >
              Week {w}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// Modo economia: botão para atualizar o placar na mão (sem atualização automática)
function RefreshButton({ onClick }) {
  return (
    <button type="button" onClick={onClick} title="Atualizar placar" aria-label="Atualizar placar" className="flex h-5 w-5 items-center justify-center rounded-full text-[#6B7280] hover:bg-[#F4F5F7] hover:text-[#02275F]">
      <RotateCw className="h-3 w-3" />
    </button>
  )
}

function SectionLabel({ logo, name, week, onWeek, live, maxWeek, onRefresh }) {
  return (
    <div className={`flex w-[6.5rem] flex-shrink-0 flex-col justify-center gap-1 border-[#EEF0F2] py-1.5 items-start border-r pl-3 pr-2`}>
      <span className="flex items-center gap-1.5 text-[12px] font-bold text-[#111]">
        <img src={logo} alt="" className="h-4 w-4 object-contain" />{name}
        {live && <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-[#D01F2D]" title="Live" />}
        {onRefresh && <RefreshButton onClick={onRefresh} />}
      </span>
      <WeekSelect week={week} onChange={onWeek} maxWeek={maxWeek} />
    </div>
  )
}

const chipsRow = 'scroll-hide flex min-h-[84px] min-w-0 flex-1 items-stretch gap-1.5 overflow-x-auto p-2'
const skeleton = n => Array.from({ length: n }).map((_, i) => <div key={i} className="w-[7.8rem] flex-shrink-0 animate-pulse rounded-lg bg-[#F4F5F7]" />)

// Placares do topo da Home: NFL à esquerda (quantos jogos couberem, o resto rola) e
// Tapitas League à direita, cada liga com o seu seletor de semana.
export default function ScoreStrip({ onTapitasWeek }) {
  const [nflWeek, setNflWeek] = useState(null)
  const [tapWeek, setTapWeek] = useState(null)
  const [openId, setOpenId] = useState(null)
  const [mobileLeague, setMobileLeague] = useState('tapitas')
  const weeksRef = useRef(null)

  const nfl = useWeekData(`/api/nfl/scoreboard${nflWeek ? `?week=${nflWeek}` : ''}`)
  const tap = useWeekData(`/api/league/week${tapWeek ? `?week=${tapWeek}` : ''}`)

  // Time em foco: só os jogos da NFL com jogadores dele e o confronto dele primeiro
  const [focus] = useTeamFocus()
  // Sempre em ordem de kickoff (quinta, domingo, segunda). A ESPN devolve os
  // jogos encerrados no fim da lista, o que jogava o de quinta para depois
  // dos de domingo
  const allGames = [...(nfl.data?.games || [])].sort((a, b) => (Date.parse(a.date || '') || 0) - (Date.parse(b.date || '') || 0))
  const games = focus ? allGames.filter(g => (g.leaguePlayers || []).some(p => p.fantasyTeam === focus)) : allGames
  const allMatchups = tap.data?.matchups || []
  const matchups = focus ? [...allMatchups].sort((a, b) => Number(b.teams.some(t => t.team === focus)) - Number(a.teams.some(t => t.team === focus))) : allMatchups
  const open = games.find(g => g.id === openId)

  // Desktop: a faixa da NFL ocupa quantos jogos inteiros couberem, depois de
  // reservar o espaço para todos os confrontos da Tapitas aparecerem inteiros
  // (mínimo de 2 jogos da NFL). Larguras em rem, as mesmas das classes:
  // rótulo 6.5, chip 7.8, espaço entre chips 0.375, margens da linha 0.5+0.5
  const desktopRef = useRef(null)
  const [desktopWidth, setDesktopWidth] = useState(0)
  useEffect(() => {
    const el = desktopRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setDesktopWidth(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const rowRem = n => 6.5 + 1 + n * 7.8 + Math.max(0, n - 1) * 0.375
  const remPx = typeof window !== 'undefined' ? parseFloat(getComputedStyle(document.documentElement).fontSize) || 16 : 16
  const tapNeeded = rowRem(Math.max(matchups.length, tap.loading ? 5 : 1))
  const fitNfl = desktopWidth ? Math.floor((desktopWidth / remPx - tapNeeded - 7.5 + 0.375) / (7.8 + 0.375)) : 4
  const nflSlots = Math.max(2, Math.min(fitNfl, nfl.loading ? 4 : Math.max(games.length, 2)))
  const nflWidth = `calc(${rowRem(nflSlots)}rem + 1px)`

  // Jogo em evidência: só o primeiro jogo AO VIVO, e só se ele estiver fora da
  // área visível da faixa (ex.: domingo, com o de quinta já encerrado no
  // começo). Sem jogo ao vivo, ou com ele já à vista, a faixa não se mexe.
  // Rola uma vez por jogo, para não brigar com quem estiver rolando na mão.
  const nflTargetId = games.find(g => g.state === 'in')?.id || null
  const tapTarget = matchups.find(m => m.live) || null
  const tapTargetId = tapTarget ? `${tapTarget.week}-${tapTarget.teams[0].team}` : null
  const nflRowRef = useRef(null)
  const tapRowRef = useRef(null)
  const mobileRowRef = useRef(null)
  const scrolledTo = useRef({})
  useEffect(() => {
    const focusIn = (row, id, key) => {
      if (!row || !id || scrolledTo.current[key] === id) return
      const chip = row.querySelector(`[data-chip-id="${CSS.escape(String(id))}"]`)
      if (!chip) return
      scrolledTo.current[key] = id
      const r = row.getBoundingClientRect()
      const c = chip.getBoundingClientRect()
      if (c.left >= r.left - 1 && c.right <= r.right + 1) return // já está à vista
      row.scrollTo({ left: Math.max(0, row.scrollLeft + (c.left - r.left) - 8), behavior: 'smooth' })
    }
    focusIn(nflRowRef.current, nflTargetId, 'nfl')
    focusIn(tapRowRef.current, tapTargetId, 'tap')
    focusIn(mobileRowRef.current, mobileLeague === 'nfl' ? nflTargetId : tapTargetId, `m-${mobileLeague}`)
  })

  // Mantém a semana ativa visível na faixa de semanas do celular
  useEffect(() => {
    const el = weeksRef.current?.querySelector('[data-active]')
    if (el) weeksRef.current.scrollLeft = el.offsetLeft - weeksRef.current.clientWidth / 2 + el.clientWidth / 2
  })

  const nflChips = (
    <>
      {nfl.loading && skeleton(4)}
      {!nfl.loading && !games.length && <div className="flex items-center px-2 text-[12px] text-[#6B7280]">{focus && allGames.length ? `No ${focus} players in NFL games this week.` : 'No NFL games this week.'}</div>}
      {!nfl.loading && games.map(g => <div key={g.id} data-chip-id={g.id} className="flex flex-shrink-0"><NflChip game={g} focus={focus} open={g.id === openId} onToggle={() => setOpenId(id => (id === g.id ? null : g.id))} /></div>)}
    </>
  )
  const tapChips = (
    <>
      {tap.loading && skeleton(5)}
      {!tap.loading && !matchups.length && <div className="flex items-center px-2 text-[12px] text-[#6B7280]">No Tapitas matchups this week.</div>}
      {!tap.loading && matchups.map(m => <div key={`${m.week}-${m.teams[0].team}`} data-chip-id={`${m.week}-${m.teams[0].team}`} className="flex flex-shrink-0"><TapitasChip season={tap.data.season} status={tap.data.status} m={m} focus={focus} /></div>)}
    </>
  )
  // Botão de atualizar só no modo economia e com a semana ainda rolando
  const economyRefresh = src => (isEconomy() && src.data && (src.data.live || liveDelay(src.data) != null) ? src.reload : undefined)
  const pickNflWeek = w => { setNflWeek(Number(w)); setOpenId(null) }
  const pickTapWeek = w => { setTapWeek(Number(w)); onTapitasWeek?.(Number(w)) }

  // Celular: barra igual à da Matchups (liga no lugar do ano + semanas) e os jogos da liga escolhida
  const isNfl = mobileLeague === 'nfl'
  const mobileWeek = String(isNfl ? (nflWeek || nfl.data?.week || '') : (tapWeek || tap.data?.week || ''))
  const mobileMax = isNfl ? (nfl.data?.currentWeek || tap.data?.currentWeek) : (tap.data?.currentWeek || nfl.data?.currentWeek)
  const mobileWeeks = WEEKS.filter(w => !mobileMax || Number(w) <= mobileMax)

  return (
    <div className="relative z-20 border-b border-[#E6E8EB] bg-white">
      <div className="lg:hidden">
        <div className="flex items-stretch border-b border-[#EEF0F2]">
          {/* O <select> invisível cobre toda a área (logo, nome e seta): qualquer toque abre */}
          <label className="relative flex flex-shrink-0 cursor-pointer items-center gap-1.5 border-r border-[#EEF0F2] py-3 pl-3 pr-2.5">
            <img src={isNfl ? 'https://a.espncdn.com/i/teamlogos/leagues/500/nfl.png' : '/images/LogoFinalBlack.png'} alt="" className="h-4 w-4 object-contain" />
            <span className="text-[14px] font-bold text-[#111]">{isNfl ? 'NFL' : 'Tapitas'}</span>
            <ChevronDown className="h-3.5 w-3.5 text-[#6B7280]" />
            <select
              aria-label="League"
              value={mobileLeague}
              onChange={e => { setMobileLeague(e.target.value); setOpenId(null) }}
              className="absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0"
            >
              <option value="tapitas">Tapitas</option>
              <option value="nfl">NFL</option>
            </select>
          </label>
          <span className="flex flex-shrink-0 items-center gap-1 self-center pl-3 pr-1 text-[12px] text-[#6B7280]">
            Week
            {(isNfl ? nfl.data?.live : tap.data?.live) && <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-[#D01F2D]" title="Live" />}
            {economyRefresh(isNfl ? nfl : tap) && <RefreshButton onClick={economyRefresh(isNfl ? nfl : tap)} />}
          </span>
          <div ref={weeksRef} className="scroll-hide flex min-w-0 flex-1 overflow-x-auto">
            {mobileWeeks.map(w => {
              const active = mobileWeek === w
              return (
                <button
                  key={w}
                  type="button"
                  data-active={active || undefined}
                  onClick={() => (isNfl ? pickNflWeek(w) : pickTapWeek(w))}
                  className={`flex-shrink-0 border-b-2 px-2.5 py-3 text-[13px] tabular-nums transition-colors ${active ? 'border-[#D01F2D] font-semibold text-[#111]' : 'border-transparent text-[#6B7280] hover:text-[#111]'}`}
                >
                  {w}
                </button>
              )
            })}
          </div>
          {/* Time em foco (filtro geral), ao lado das semanas */}
          <div className="flex flex-shrink-0 items-center border-l border-[#EEF0F2] px-2"><TeamFocusPicker showName="hidden sm:inline" /></div>
        </div>
        <div ref={mobileRowRef} className={chipsRow}>{isNfl ? nflChips : tapChips}</div>
      </div>

      <div ref={desktopRef} className="hidden lg:flex lg:flex-row">
        <div className="flex min-w-0 lg:flex-none lg:border-r lg:border-[#EEF0F2]" style={{ width: nflWidth }}>
          <SectionLabel
            logo="https://a.espncdn.com/i/teamlogos/leagues/500/nfl.png"
            name="NFL"
            week={nflWeek || nfl.data?.week}
            onWeek={pickNflWeek}
            live={nfl.data?.live}
            maxWeek={nfl.data?.currentWeek || tap.data?.currentWeek}
            onRefresh={economyRefresh(nfl)}
          />
          <div ref={nflRowRef} className={chipsRow}>{nflChips}</div>
        </div>
        <div className="flex min-w-0 flex-1">
          <SectionLabel
            logo="/images/LogoFinalBlack.png"
            name="Tapitas"
            week={tapWeek || tap.data?.week}
            onWeek={pickTapWeek}
            live={tap.data?.live}
            maxWeek={tap.data?.currentWeek || nfl.data?.currentWeek}
            onRefresh={economyRefresh(tap)}
          />
          <div ref={tapRowRef} className={chipsRow}>{tapChips}</div>
        </div>
      </div>
      {open && <NflDetail game={open} focus={focus} />}
    </div>
  )
}
