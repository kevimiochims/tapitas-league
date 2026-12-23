'use client'

import Link from 'next/link'
import ReactMarkdown from 'react-markdown'
import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useTeamFocus } from '../context/TeamFocus'
import {
  TrendingUp,
  TrendingDown,
  Minus,
  ChevronRight,
  ChevronDown,
  Star,
} from 'lucide-react'
import { BrandBackdrop, Podium, SummaryButton, PageShell, CardShell, CardGroup, StatRow, ResultBadge, StreakBadge, TeamLogo, getTeamAbbr } from '../components/ui'
import SummaryDrawer from '../components/SummaryDrawer'
import PowerCard from '../components/PowerCard'
import { noGameStatus } from '../lib/noGameStatus'
import PlayerProfileModal from '../components/PlayerProfileModal'
import { useDrawer } from '../context/DrawerContext'

const BASE_URL = '/api/sheet'

function normalizeString(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

const TEAM_AVATARS = {
  'howmuch': '/images/howmuch.png',
  'i am megatron': '/images/megatron.png',
  'moneyball': '/images/moneyball.png',
  'ocupa e resiste': '/images/ocupa.png',
  'oldbrady': '/images/oldbrady.png',
  'patrolao squad': '/images/patrolao.png',
  'pequers verde': '/images/pequers.png',
  'peytao da massa': '/images/peytao.png',
  'rincao settlers': '/images/rincao.png',
  'h-lera do mahl': '/images/hlera.png',
}

function getTeamAvatar(name) {
  return TEAM_AVATARS[normalizeString(name)] || null
}

function TeamAvatar({ team, size = 'md' }) {
  const px = { sm: 28, md: 36, lg: 48 }[size] || 36
  return <TeamLogo name={team} size={px} />
}

function parseNumber(value) {
  if (value === null || value === undefined || value === '') return 0

  const cleaned = String(value)
    .replace(/\./g, '')
    .replace(',', '.')
    .replace(/[^0-9.-]/g, '')

  const parsed = Number(cleaned)

  return Number.isNaN(parsed) ? 0 : parsed
}

async function safeFetch(url) {
  try {
    const res = await fetch(url)

    if (!res.ok) return []

    const json = await res.json()

    return Array.isArray(json) ? json : []
  } catch {
    return []
  }
}

// Faixas do ranking (6 vagas de playoff)
const TIERS = [
  { max: 3, label: 'Contenders', color: '#B8860B' },
  { max: 6, label: 'Playoff hunt', color: '#02275F' },
  { max: 8, label: 'On the bubble', color: '#9CA3AF' },
  { max: 99, label: 'Rebuilding', color: '#C8102E' },
]
const tierOf = rank => TIERS.find(t => rank <= t.max) || TIERS[TIERS.length - 1]

// "Season race": posição de cada time semana a semana (bump chart).
// Linhas cinza; o top 3 da semana em cores e o time destacado em azul forte.
function BumpChart({ weeks, series, active, onPick }) {
  const [hover, setHover] = useState(null)
  const W = 320, H = 300, padL = 22, padR = 34, padT = 12, padB = 22
  const n = weeks.length
  const maxRank = Math.max(10, ...series.flatMap(s => s.ranks.filter(Boolean)))
  const x = i => (n > 1 ? padL + (i * (W - padL - padR)) / (n - 1) : (padL + W - padR) / 2)
  const y = r => padT + ((r - 1) * (H - padT - padB)) / (maxRank - 1)
  const focus = hover || active
  const colorOf = s => s.team === focus ? '#02275F' : s.final === 1 ? '#B8860B' : s.final === 2 ? '#3B5B9A' : s.final === 3 ? '#C8102E' : '#C9CED6'
  const ordered = [...series].sort((a, b) => (a.team === focus) - (b.team === focus) || (b.final > 3) - (a.final > 3))
  const step = n > 8 ? Math.ceil(n / 8) : 1
  return (
    <div className="relative aspect-[320/300] w-full" onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 h-full w-full">
        {Array.from({ length: maxRank }, (_, r) => (
          <g key={r}>
            <line x1={padL} x2={W - padR} y1={y(r + 1)} y2={y(r + 1)} stroke="#EEF0F2" strokeWidth="1" />
            <text x={padL - 8} y={y(r + 1) + 3.5} textAnchor="end" fontSize="10" fill="#9CA3AF">{r + 1}</text>
          </g>
        ))}
        {weeks.map((w, i) => (i % step === 0 || i === n - 1) && (
          <text key={w} x={x(i)} y={H - 6} textAnchor="middle" fontSize="10" fill="#9CA3AF">W{w}</text>
        ))}
        {ordered.map(s => {
          const pts = s.ranks.map((r, i) => r ? [x(i), y(r)] : null).filter(Boolean)
          const isFocus = s.team === focus
          const c = colorOf(s)
          return (
            <g key={s.team} onMouseEnter={() => setHover(s.team)} onClick={() => onPick?.(s.team)} className="cursor-pointer">
              <polyline points={pts.map(p => p.join(',')).join(' ')} fill="none" stroke="transparent" strokeWidth="12" />
              <polyline points={pts.map(p => p.join(',')).join(' ')} fill="none" stroke={c} strokeWidth={isFocus ? 3.5 : s.final <= 3 ? 2.5 : 1.5} strokeLinejoin="round" strokeLinecap="round" opacity={focus && !isFocus ? 0.55 : 1} />
              {pts.map(([cx, cy], i) => <circle key={i} cx={cx} cy={cy} r={isFocus ? 3.5 : 2.5} fill="#fff" stroke={c} strokeWidth="1.5" />)}
            </g>
          )
        })}
      </svg>
      {/* Logos no fim de cada linha */}
      {series.map(s => s.final && (
        <button
          key={s.team}
          type="button"
          onMouseEnter={() => setHover(s.team)}
          onClick={() => onPick?.(s.team)}
          title={s.team}
          className={`absolute -translate-y-1/2 rounded-full bg-white p-0.5 transition-transform hover:scale-110 ${s.team === focus ? 'ring-2 ring-[#02275F]' : 'ring-1 ring-[#E6E8EB]'}`}
          style={{ left: `${((W - padR + 6) / W) * 100}%`, top: `${(y(s.final) / H) * 100}%` }}
        >
          <TeamLogo name={s.team} size={18} />
        </button>
      ))}
    </div>
  )
}

function TrendIcon({ delta }) {
  if (delta > 0) return <span className="flex items-center gap-0.5 text-[11px] font-semibold text-[#1E8E3E]"><TrendingUp className="h-3 w-3" />{Math.abs(delta)}</span>
  if (delta < 0) return <span className="flex items-center gap-0.5 text-[11px] font-semibold text-[#D01F2D]"><TrendingDown className="h-3 w-3" />{Math.abs(delta)}</span>
  return <span className="text-[#9CA3AF]"><Minus className="h-3 w-3" /></span>
}

function getTierColor(rank, total) {

  const pct = rank / total

  if (rank === 1) return 'text-[#B8860B]'

  if (pct <= 0.25) return 'text-[#16274F]'

  if (pct <= 0.5) return 'text-[#1E8E3E]'

  if (pct <= 0.75) return 'text-[#6B7280]'

  return 'text-[#D01F2D]'
}

function getHistoryColor(rank, total) {
  const numericRank = Number(rank)

  if (numericRank === 1) return 'bg-[#F5C518]'
  if (numericRank >= 2 && numericRank <= 3) return 'bg-[#1E8E3E]'
  if (numericRank >= 4 && numericRank <= 6) return 'bg-[#16274F]'
  if (numericRank >= 7 && numericRank <= 10) return 'bg-[#D01F2D]'

  return 'bg-[#16274F]'
}

function matchupHref(row, allGames = []) {
  if (!row) return '/matchups'

  const season = String(row?.Season || '').trim()
  const week = String(row?.Week || '').trim()
  const team = String(row?.Team || '').trim()
  const opponent = String(row?.Opponent || '').trim()

  // O matchup canônico é SEMPRE a primeira linha daquele confronto
  // específico (mesma Season + Week + dupla de times), e não a primeira
  // linha da semana inteira. GAME_FACTS_ALL possui as duas linhas espelhadas.
  const canonicalRow = allGames.find(g => {
    const gSeason = String(g?.Season || '').trim()
    const gWeek = String(g?.Week || '').trim()
    const gTeam = String(g?.Team || '').trim()
    const gOpponent = String(g?.Opponent || '').trim()

    if (gSeason !== season || gWeek !== week) return false

    return (
      (gTeam === team && gOpponent === opponent) ||
      (gTeam === opponent && gOpponent === team)
    )
  }) || row

  return `/matchups?season=${encodeURIComponent(String(canonicalRow?.Season || '').trim())}&week=${encodeURIComponent(String(canonicalRow?.Week || '').trim())}&team=${encodeURIComponent(String(canonicalRow?.Team || '').trim())}&opp=${encodeURIComponent(String(canonicalRow?.Opponent || '').trim())}`
}

function PowerRankingsPageContent() {

  const searchParams = useSearchParams()
  const urlSeason = searchParams.get('season')
  const [teamFocus] = useTeamFocus()
  const urlWeek = searchParams.get('week')

  const [games, setGames] = useState([])
  const [loading, setLoading] = useState(true)
  const [season, setSeason] = useState('')
  const [week, setWeek] = useState('')
  const [expanded, setExpanded] = useState(null)
  // Celular: uma aba por vez (no desktop os três cards aparecem juntos)
  const [mobileTab, setMobileTab] = useState('rankings')
  // Rankings em cards (estilo dos posts do Instagram) ou em lista
  const [view, setView] = useState('cards')
  const [playerLookup, setPlayerLookup] = useState(new Map())
  const [customPhotos, setCustomPhotos] = useState(new Map())
  // Fotos automáticas (foto de jogo do destaque do time, das notícias da ESPN)
  const [autoPhotos, setAutoPhotos] = useState({})
  const fetchedPhotoWeeks = useRef(new Set())
  useEffect(() => {
    if (!season || !week || !games.length) return
    const key = `${season}|${week}`
    const fetched = fetchedPhotoWeeks.current
    if (fetched.has(key)) return
    // A busca ao vivo é pesada no servidor (ESPN, Wikimedia): só na semana mais
    // recente do Power Rankings. Semanas antigas usam só a foto guardada no
    // Drive (aba PR_FOTOS) e, sem ela, a foto de perfil do jogador
    const ranked = games.filter(g => parseNumber(g?.['Power Ranking']) > 0)
    const order = g => Number(g?.Season) * 100 + (parseFloat(String(g?.Week || '')) || 0)
    const latest = Math.max(0, ...ranked.map(order))
    const isLatest = ranked.some(g => String(g?.Season || '').trim() === season && String(g?.Week || '').trim() === week && order(g) === latest)
    if (!isLatest) return
    fetched.add(key)
    let cancelled = false
    let done = false
    fetch(`/api/league/pr-photos?season=${encodeURIComponent(season)}&week=${encodeURIComponent(week)}`)
      .then(r => (r.ok ? r.json() : {}))
      .then(d => { done = true; if (!cancelled) setAutoPhotos(prev => ({ ...prev, [key]: d || {} })) })
      .catch(() => { fetched.delete(key) })
    // Interrompida antes de terminar: pode buscar de novo
    return () => { cancelled = true; if (!done) fetched.delete(key) }
  }, [season, week, games])
  const cardsRef = useRef(null)
  // Read more / Show less abre ou fecha o texto de todos os cards juntos
  const [notesOpen, setNotesOpen] = useState(false)
  // Cards que estão na tela (destacados na fileira de logos acima)
  const [visibleCards, setVisibleCards] = useState([])
  // Hero: arrastar para o lado troca de semana, com o card acompanhando o dedo,
  // saindo da tela e o da outra semana entrando (como no carrossel dos cards)
  const heroTouch = useRef(null)
  const heroRef = useRef(null)
  const [heroX, setHeroX] = useState(0)
  const [heroAnim, setHeroAnim] = useState(false)
  // Destaque do card aberto no Player Profile (já na semana do ranking)
  const [starProfile, setStarProfile] = useState(null)
  // Celular (um card por vez): quando a rolagem termina, a faixa fica da altura
  // do card que está na tela (sem sobrar espaço embaixo dos mais curtos com o
  // texto aberto) e o card é recentralizado se tiver parado torto. A altura só
  // muda depois de parar: mudar durante o arraste atrapalhava o encaixe.
  useEffect(() => {
    const el = cardsRef.current
    if (!el) return
    let timer = null
    const settle = () => {
      timer = null
      const cards = Array.from(el.children)
      if (!cards.length) return
      if (window.innerWidth >= 640) { el.style.height = ''; return }
      const box = el.getBoundingClientRect()
      const middle = box.left + box.width / 2
      const current = cards.reduce((best, c) => {
        const r = c.getBoundingClientRect()
        const rb = best.getBoundingClientRect()
        return Math.abs(r.left + r.width / 2 - middle) < Math.abs(rb.left + rb.width / 2 - middle) ? c : best
      }, cards[0])
      el.style.height = `${current.offsetHeight + 4}px`
      const r = current.getBoundingClientRect()
      const offset = r.left + r.width / 2 - middle
      if (Math.abs(offset) > 2) el.scrollTo({ left: el.scrollLeft + offset, behavior: 'smooth' })
    }
    const schedule = () => { if (timer) clearTimeout(timer); timer = setTimeout(settle, 150) }
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null
    Array.from(el.children).forEach(c => ro?.observe(c))
    el.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    schedule()
    return () => {
      ro?.disconnect()
      el.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      if (timer) clearTimeout(timer)
    }
  }, [notesOpen, view, season, week, games.length])
  const seasonsRef = useRef(null)
  const weeksRef = useRef(null)
  const historyRefs = useRef({})
  const formRefs = useRef({})
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [allSeasons, setAllSeasons] = useState([])
  const [calendar, setCalendar] = useState([])
  const { setLeftSlot } = useDrawer()



  useEffect(() => {

    if (!expanded) return

    const container =
      historyRefs.current[expanded]

    if (!container) return

    container.scrollTo({
      left: container.scrollWidth,
      behavior: 'smooth',
    })

  }, [expanded])

  useEffect(() => {

    async function load() {

      const [factRows, calendarData, cacheRows, photoRows, semJogoRows] = await Promise.all([
        safeFetch(`${BASE_URL}/GAME_FACTS_ALL`),
        safeFetch(`${BASE_URL}/CALENDAR`),
        safeFetch(`${BASE_URL}/_PLAYER_CACHE`),
        safeFetch(`${BASE_URL}/PR_FOTOS`),
        safeFetch(`${BASE_URL}/PR_SEM_JOGO`),
      ])
      // Times sem jogo na semana (folga, já terminou, espera o Unicórnio Bowl):
      // a aba PR_SEM_JOGO tem a posição deles no ranking. Entram como linhas
      // sem adversário e sem resultado (não contam como jogo em lugar nenhum
      // desta página: campanha, H2H e próximo jogo só usam jogos de verdade).
      const gameData = factRows.concat((semJogoRows || [])
        .filter(r => parseNumber(r?.['Power Ranking']) > 0)
        .map(r => ({
          Season: String(r?.Season || '').trim(),
          Week: String(r?.Week || '').replace(/^'/, '').trim(),
          Team: String(r?.Team || '').trim(),
          Opponent: '',
          Result: '',
          PF: '',
          PA: '',
          Wins: r?.Wins,
          Losses: r?.Losses,
          AVG_PF: r?.AVG_PF,
          OVW: r?.OVW,
          'Power Ranking': r?.['Power Ranking'],
          'PR Delta': r?.['PR Delta'],
          Trend: r?.Trend,
          Note: r?.Note,
          noGame: true,
        })))
      // Fotos dos cards guardadas na aba PR_FOTOS: as do Google Form (prioridade)
      // e as automáticas copiadas para o Drive (Fonte = auto). Vale a última de cada tipo.
      const photos = new Map()
      ;(photoRows || []).forEach(r => {
        const key = `${String(r?.Season || '').trim()}|${String(r?.Week || '').trim()}|${String(r?.Team || '').trim()}`
        const fileId = String(r?.FileId || '').trim()
        const url = String(r?.Url || '').trim()
        const auto = String(r?.Fonte || '').trim().toLowerCase() === 'auto'
        const src = fileId ? `/api/pr-photo/${encodeURIComponent(fileId)}` : /^https?:\/\//.test(url) ? url : ''
        if (!src) return
        const prev = photos.get(key)
        if (auto && prev && !prev.auto) return // foto do Form não é trocada pela automática
        photos.set(key, { src, auto, player: String(r?.Jogador || '').trim(), playerId: String(r?.PlayerId || '').trim(), pts: parseNumber(r?.Pts), credit: String(r?.Credito || '').trim() })
      })
      setCustomPhotos(photos)

      setCalendar(calendarData)
      // Nome do jogador (completo ou abreviado) → ID do Sleeper e nome curto, para a foto dos cards
      const lookup = new Map()
      ;(cacheRows || []).forEach(r => {
        const id = String(r?.player_id || '').trim()
        if (!id) return
        const entry = { id, short: String(r?.name || r?.full_name || '').trim(), pos: String(r?.position || '').toUpperCase() }
        ;[r?.full_name, r?.name].forEach(v => {
          const k = String(v || '').trim().toLowerCase()
          // Homônimos ("Kenneth Walker" RB e um WR antigo): fica o mais recente
          // (IDs do Sleeper crescem com o tempo); o servidor confirma pelo elenco
          if (k && (!lookup.has(k) || Number(id) > Number(lookup.get(k).id))) lookup.set(k, entry)
        })
      })
      setPlayerLookup(lookup)

      // OPCIONAL:
      // criar uma aba POWER_RANKING_NOTES
      // com colunas:
      // Season | Week | Team | Note


      setGames(gameData)

      const allSeasonsArr = [
        ...new Set(
          gameData
            .filter(g => parseNumber(g?.['Power Ranking']) > 0)
            .map(g => String(g?.Season || '').trim())
            .filter(Boolean)
        )
      ].sort((a, b) => Number(a) - Number(b))

      if (allSeasonsArr.length > 0) {

        const latestSeason =
          allSeasonsArr[allSeasonsArr.length - 1]

        // Se veio da página de Matchups (?season=X&week=Y), respeita a seleção
        // em vez de sempre cair na temporada/semana mais recente.
        const chosenSeason =
          urlSeason && allSeasonsArr.includes(urlSeason) ? urlSeason : latestSeason

        setSeason(chosenSeason)
        setAllSeasons(allSeasonsArr.map(s => Number(s)))


        const ws = [
          ...new Set(
            gameData
              .filter(g =>
                String(g?.Season || '').trim() === chosenSeason &&
                parseNumber(g?.['Power Ranking']) > 0
              )
              .map(g => String(g?.Week || '').trim())
              .filter(Boolean)
          )
        ].sort((a, b) => parseFloat(a) - parseFloat(b))

        if (ws.length > 0) {
          const chosenWeek =
            urlWeek && ws.includes(urlWeek) ? urlWeek : ws[ws.length - 1]
          setWeek(chosenWeek)
        }
      }

      setLoading(false)
    }

    load()

  }, [])

  useEffect(() => {
    setLeftSlot(
      <SummaryButton onClick={() => setDrawerOpen(true)} compact />
    )
    return () => setLeftSlot(null)
  }, [])

  const seasons = useMemo(() => {
    return [
      ...new Set(
        games
          .filter(g => parseNumber(g?.['Power Ranking']) > 0)
          .map(g => String(g?.Season || '').trim())
          .filter(Boolean)
      )
    ].sort((a, b) => Number(a) - Number(b))
  }, [games])

  // Quais cards estão visíveis no carrossel (para destacar os logos)
  useEffect(() => {
    const el = cardsRef.current
    if (!el) return undefined
    let frame = null
    const measure = () => {
      frame = null
      const box = el.getBoundingClientRect()
      const seen = Array.from(el.children).filter(c => {
        const r = c.getBoundingClientRect()
        const inside = Math.min(r.right, box.right) - Math.max(r.left, box.left)
        return inside > r.width * 0.6
      }).map(c => c.getAttribute('data-card'))
      setVisibleCards(prev => (prev.join('|') === seen.join('|') ? prev : seen))
    }
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(measure) }
    measure()
    el.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => { el.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); if (frame) cancelAnimationFrame(frame) }
  }, [view, season, week, games])

  // A fileira de logos acompanha o carrossel: o logo destacado fica à vista
  useEffect(() => {
    const team = visibleCards[0]
    if (!team) return
    const chip = document.querySelector(`[data-chip="${CSS.escape(team)}"]`)
    const strip = chip?.parentElement
    if (!chip || !strip) return
    const left = chip.offsetLeft - strip.offsetLeft
    if (left < strip.scrollLeft || left + chip.offsetWidth > strip.scrollLeft + strip.clientWidth) {
      strip.scrollTo({ left: Math.max(0, left - 12), behavior: 'smooth' })
    }
  }, [visibleCards])

  const weeks = useMemo(() => {

    if (!season) return []

    return [
      ...new Set(
        games
          .filter(g =>
            String(g?.Season || '').trim() === season &&
            parseNumber(g?.['Power Ranking']) > 0
          )
          .map(g => String(g?.Week || '').trim())
          .filter(Boolean)
      )
    ].sort((a, b) => getWeekStart(a) - getWeekStart(b))

  }, [games, season])

  useEffect(() => {

    if (!season || !seasonsRef.current) return

    const activeBtn =
      seasonsRef.current.querySelector(
        '[data-active="true"]'
      )

    if (activeBtn) {
      activeBtn.scrollIntoView({
        behavior: 'smooth',
        inline: 'center',
        block: 'nearest'
      })
    }

  }, [season])

  useEffect(() => {

    if (!week || !weeksRef.current) return

    const activeBtn =
      weeksRef.current.querySelector(
        '[data-active="true"]'
      )

    if (activeBtn) {
      activeBtn.scrollIntoView({
        behavior: 'smooth',
        inline: 'center',
        block: 'nearest'
      })
    }

  }, [week])

  const rankings = useMemo(() => {

    if (!season || !week) return []

    const filtered = games.filter(g =>
      String(g?.Season || '').trim() === season &&
      String(g?.Week || '').trim() === week &&
      parseNumber(g?.['Power Ranking']) > 0
    )

    // Build a lookup from CALENDAR for the next week after `week`
    // CALENDAR columns expected: Season | Week | Team A | Team B
    const currentWeekStart = getWeekStart(week)
    const nextWeekFromCalendar = (teamName) => {
      // Find calendar rows for this season, weeks strictly after current week
      const futureRows = calendar.filter(r => {
        const calSeason = String(r?.Season || r?.season || '').trim()
        const calWeek = String(r?.Week || r?.week || '').trim()
        return calSeason === season && getWeekStart(calWeek) > currentWeekStart
      }).sort((a, b) =>
        getWeekStart(String(a?.Week || '')) - getWeekStart(String(b?.Week || ''))
      )

      for (const r of futureRows) {
        const teamA = String(r?.['Team A'] || r?.TeamA || r?.team_a || r?.Home || '').trim()
        const teamB = String(r?.['Team B'] || r?.TeamB || r?.team_b || r?.Away || '').trim()
        const calWeek = String(r?.Week || r?.week || '').trim()
        if (teamA.toLowerCase() === teamName.toLowerCase()) {
          return `${teamB} (Week ${calWeek})`
        }
        if (teamB.toLowerCase() === teamName.toLowerCase()) {
          return `${teamA} (Week ${calWeek})`
        }
      }
      return ''
    }

    const mapped = filtered.map(g => {

      const teamName = String(g?.Team || '').trim()
      const nextFromGame = String(g?.Next || '').trim()
      // Fall back to CALENDAR when Next column is empty
      const next = nextFromGame || nextWeekFromCalendar(teamName)

      return {

        team: teamName,

        owner: String(g?.Owner || '').trim(),

        rank: parseNumber(g?.['Power Ranking']),

        delta: parseNumber(g?.['PR Delta']),

        wins: parseNumber(g?.Wins),

        losses: parseNumber(g?.Losses),

        avgPF: parseNumber(g?.AVG_PF),

        ovw: parseNumber(g?.OVW),

        streak: String(
          g?.Streak_Total ||
          g?.Streak ||
          ''
        ).trim(),

        opponent: String(g?.Opponent || '').trim(),

        result: String(g?.Result || '')
          .trim()
          .toUpperCase(),

        pf: parseNumber(g?.PF),

        pa: parseNumber(g?.PA),

        next,

        note: String(g?.Note || '').trim(),

        // Sem jogo nesta semana: o motivo (Bye, Finished 7th, Awaits Unicorn Bowl...)
        noGame: g?.noGame ? noGameStatus(games.filter(x => String(x?.Season || '').trim() === season && String(x?.Team || '').trim() === teamName && !x?.noGame), week).short : '',

        matchupRow: {
          Season: g?.Season,
          Week: g?.Week,
          Team: g?.Team,
          Opponent: g?.Opponent,
        },
      }
    })

    return mapped
      .sort((a, b) => a.rank - b.rank)
      .map(team => {

        const avgRank =
          [...mapped]
            .sort((a, b) => b.avgPF - a.avgPF)
            .findIndex(t => t.team === team.team) + 1

        const ovwRank =
          [...mapped]
            .sort((a, b) => b.ovw - a.ovw)
            .findIndex(t => t.team === team.team) + 1

        return {
          ...team,
          avgRank,
          ovwRank,
        }
      })

  }, [games, season, week, calendar])

  const totalTeams = rankings.length

  useEffect(() => {

    if (!rankings.length) return

    requestAnimationFrame(() => {

      Object.values(formRefs.current).forEach(el => {

        if (!el) return

        el.scrollLeft = el.scrollWidth

      })

    })

  }, [rankings])

  function getWeekStart(w) {
    return parseFloat(String(w || '').split('-')[0])
  }

  function getSeasonResults(teamName) {

    return games
      .filter(g => {

        const sameSeason =
          String(g?.Season || '').trim() === season

        const sameTeam =
          String(g?.Team || '').trim() === teamName

        const gameWeek =
          getWeekStart(g?.Week)

        return (
          sameSeason &&
          sameTeam &&
          gameWeek <= getWeekStart(week)
        )
      })
      .sort((a, b) =>
        parseFloat(a?.Week || 0) -
        parseFloat(b?.Week || 0)
      )
      .filter(g => !g?.noGame)
      .map(g =>
        String(g?.Result || '')
          .trim()
          .toUpperCase()
      )
  }

  function getNextOpponentData(teamName) {

    const currentSeason = parseNumber(season)
    const currentWeekStart = getWeekStart(week)

    // First: look in GAME_FACTS_ALL for future games
    const futureGames = games
      .filter(g => {
        const t = String(g?.Team || '').trim()
        const gameSeason = parseNumber(g?.Season)
        const gameWeek = getWeekStart(g?.Week)

        return (
          t === teamName &&
          gameSeason === currentSeason &&
          gameWeek > currentWeekStart &&
          String(g?.Opponent || '').trim() !== ''
        )
      })
      .sort((a, b) => getWeekStart(a?.Week) - getWeekStart(b?.Week))

    if (futureGames.length > 0) {
      const nextGame = futureGames[0]
      const opponent = String(nextGame?.Opponent || '').trim()
      if (opponent) {
        const opponentCurrent = games.find(g =>
          String(g?.Season || '').trim() === season &&
          String(g?.Week || '').trim() === week &&
          String(g?.Team || '').trim() === opponent
        )
        return {
          week: nextGame?.Week,
          team: opponent,
          wins: parseNumber(opponentCurrent?.Wins),
          losses: parseNumber(opponentCurrent?.Losses),
        }
      }
    }

    // Fallback: look in CALENDAR for next matchup
    const futureCalendar = calendar
      .filter(r => {
        const calSeason = String(r?.Season || r?.season || '').trim()
        const calWeek = String(r?.Week || r?.week || '').trim()
        return (
          parseNumber(calSeason) === currentSeason &&
          getWeekStart(calWeek) > currentWeekStart
        )
      })
      .sort((a, b) =>
        getWeekStart(String(a?.Week || a?.week || '')) -
        getWeekStart(String(b?.Week || b?.week || ''))
      )

    for (const r of futureCalendar) {
      const teamA = String(r?.['Team A'] || r?.TeamA || r?.team_a || r?.Home || r?.['Team_A'] || '').trim()
      const teamB = String(r?.['Team B'] || r?.TeamB || r?.team_b || r?.Away || r?.['Team_B'] || '').trim()
      const calWeek = String(r?.Week || r?.week || '').trim()

      let opponent = ''
      if (teamA.toLowerCase() === teamName.toLowerCase()) opponent = teamB
      else if (teamB.toLowerCase() === teamName.toLowerCase()) opponent = teamA

      if (opponent) {
        const opponentCurrent = games.find(g =>
          String(g?.Season || '').trim() === season &&
          String(g?.Week || '').trim() === week &&
          String(g?.Team || '').trim() === opponent
        )
        return {
          week: calWeek,
          team: opponent,
          wins: parseNumber(opponentCurrent?.Wins),
          losses: parseNumber(opponentCurrent?.Losses),
        }
      }
    }

    return null
  }

  function getAllTimeRecord(teamName) {

    let wins = 0
    let losses = 0

    games.forEach(g => {

      const team =
        String(g?.Team || '').trim()

      if (team !== teamName) return

      const gameSeason =
        parseNumber(g?.Season)

      const gameWeek =
        getWeekStart(g?.Week)

      const currentWeek =
        getWeekStart(week)

      const currentSeason =
        parseNumber(season)

      const validGame =
        gameSeason < currentSeason ||
        (
          gameSeason === currentSeason &&
          gameWeek <= currentWeek
        )

      if (!validGame) return

      const result =
        String(g?.Result || '')
          .trim()
          .toUpperCase()

      if (result === 'W') wins++
      if (result === 'L') losses++
    })

    return {
      wins,
      losses,
    }
  }

  function getH2H(teamA, teamB) {

    if (!teamA || !teamB) return null

    const gamesAsA = games.filter(g => {
      const t = String(g?.Team || '').trim()
      const o = String(g?.Opponent || '').trim()
      if (!(t === teamA && o === teamB)) return false
      const gameSeason = parseNumber(g?.Season)
      const gameWeek = getWeekStart(g?.Week)
      const currentSeason = parseNumber(season)
      const currentWeek = getWeekStart(week)
      return (
        gameSeason < currentSeason ||
        (gameSeason === currentSeason && gameWeek <= currentWeek)
      )
    })

    const gamesAsB = games.filter(g => {
      const t = String(g?.Team || '').trim()
      const o = String(g?.Opponent || '').trim()
      if (!(t === teamB && o === teamA)) return false
      const gameSeason = parseNumber(g?.Season)
      const gameWeek = getWeekStart(g?.Week)
      const currentSeason = parseNumber(season)
      const currentWeek = getWeekStart(week)
      return (
        gameSeason < currentSeason ||
        (gameSeason === currentSeason && gameWeek <= currentWeek)
      )
    })

    const aWins = gamesAsA.filter(g =>
      String(g?.Result || '').trim().toUpperCase() === 'W'
    ).length

    const bWins = gamesAsB.filter(g =>
      String(g?.Result || '').trim().toUpperCase() === 'W'
    ).length

    const orderedGames = gamesAsA.sort((a, b) => {
      const sa = parseNumber(a.Season)
      const sb = parseNumber(b.Season)
      if (sa !== sb) return sa - sb
      return getWeekStart(a.Week) - getWeekStart(b.Week)
    })

    let streakWinner = null
    let streakCount = 0

    orderedGames.forEach(g => {
      const result = String(g?.Result || '').trim().toUpperCase()
      const winner = result === 'W' ? teamA : teamB

      if (winner === streakWinner) {
        streakCount++
      } else {
        streakWinner = winner
        streakCount = 1
      }
    })

    return {
      aWins,
      bWins,
      streak:
        streakWinner === teamA
          ? `W${streakCount}`
          : `L${streakCount}`
    }
  }

  function getTeamHistory(teamName) {

    return games
      .filter(g => {

        const sameSeason =
          String(g?.Season || '').trim() === season

        const sameTeam =
          String(g?.Team || '').trim() === teamName

        const validRank =
          parseNumber(g?.['Power Ranking']) > 0

        const gameWeek = getWeekStart(g?.Week)
        const currentWeekStart = getWeekStart(week)

        return (
          sameSeason &&
          sameTeam &&
          validRank &&
          gameWeek <= currentWeekStart
        )
      })
      .sort((a, b) =>
        getWeekStart(a?.Week) -
        getWeekStart(b?.Week)
      )
  }

  function getOpponentRecord(opponentName) {

    const opponentGame = games.find(g => {

      return (
        String(g?.Season || '').trim() === season &&
        String(g?.Week || '').trim() === week &&
        String(g?.Team || '').trim() === opponentName
      )
    })

    if (!opponentGame) {
      return null
    }

    return {
      wins: parseNumber(opponentGame?.Wins),
      losses: parseNumber(opponentGame?.Losses),
    }
  }

  const handleSeasonChange = (s) => {
    setSeason(s)
    const ws = [...new Set(games.filter(g => String(g?.Season || '').trim() === s && parseNumber(g?.['Power Ranking']) > 0).map(g => String(g?.Week || '').trim()).filter(Boolean))]
      .sort((a, b) => parseFloat(a) - parseFloat(b))
    if (ws.length > 0) setWeek(ws[ws.length - 1])
  }

  // Posição de cada time em todas as semanas até a semana escolhida
  const raceWeeks = weeks.filter(w => getWeekStart(w) <= getWeekStart(week))
  // Todos os times da temporada (nos playoffs só alguns seguem ranqueados)
  const raceTeams = [...new Set(games
    .filter(x => String(x?.Season || '').trim() === season && parseNumber(x?.['Power Ranking']) > 0 && raceWeeks.includes(String(x?.Week || '').trim()))
    .map(x => String(x?.Team || '').trim()))]
  const raceSeries = raceTeams.map(team => {
    const ranks = raceWeeks.map(w => {
      const g = games.find(x => String(x?.Season || '').trim() === season && String(x?.Week || '').trim() === w && String(x?.Team || '').trim() === team)
      const r = parseNumber(g?.['Power Ranking'])
      return r > 0 ? r : null
    })
    const final = [...ranks].reverse().find(Boolean) || null
    return { team, final, ranks }
  })

  const risers = [...rankings].filter(t => t.delta > 0).sort((a, b) => b.delta - a.delta).slice(0, 3)
  const fallers = [...rankings].filter(t => t.delta < 0).sort((a, b) => a.delta - b.delta).slice(0, 3)
  const topScorer = [...rankings].sort((a, b) => b.pf - a.pf)[0]
  const bestAvg = [...rankings].sort((a, b) => b.avgPF - a.avgPF)[0]

  const markdownComponents = {
    h1: ({ children }) => <h3 className="mb-2 mt-3 text-[16px] font-bold text-[#111]">{children}</h3>,
    h2: ({ children }) => <h3 className="mb-2 mt-3 text-[15px] font-bold text-[#111]">{children}</h3>,
    h3: ({ children }) => <h3 className="mb-2 mt-3 text-[14px] font-bold text-[#111]">{children}</h3>,
    p: ({ children }) => <p className="mb-2 leading-[1.65] text-[#2F3542] last:mb-0">{children}</p>,
    strong: ({ children }) => <strong className="font-semibold text-[#111]">{children}</strong>,
    em: ({ children }) => <em className="font-semibold not-italic text-[#02275F]">{children}</em>,
    ul: ({ children }) => <ul className="mb-2 list-disc space-y-1 pl-5 text-[#2F3542]">{children}</ul>,
    ol: ({ children }) => <ol className="mb-2 list-decimal space-y-1 pl-5 text-[#2F3542]">{children}</ol>,
    li: ({ children }) => <li>{children}</li>,
    hr: () => <hr className="my-3 border-[#E6E8EB]" />,
    blockquote: ({ children }) => <blockquote className="my-2 border-l-4 border-[#02275F] pl-3 text-[#3F4757]">{children}</blockquote>,
  }

  const moversCard = rankings.length > 0 && (
    <CardShell title="This week" subtitle={`${season} · Week ${week}`} sidebar className={mobileTab === 'highlights' ? '' : 'hidden lg:block'}>
      {risers.length > 0 && (
        <CardGroup label="Biggest risers" first>
          {risers.map(t => (
            <StatRow key={t.team} onClick={() => setExpanded(t.team)} left={<TeamAvatar team={t.team} size="sm" />} title={t.team} subtitle={`#${t.rank} · ${t.wins}–${t.losses}`} value={`▲ ${t.delta}`} valueClass="text-[#1E8E3E]" />
          ))}
        </CardGroup>
      )}
      {fallers.length > 0 && (
        <CardGroup label="Biggest fallers" first={risers.length === 0}>
          {fallers.map(t => (
            <StatRow key={t.team} onClick={() => setExpanded(t.team)} left={<TeamAvatar team={t.team} size="sm" />} title={t.team} subtitle={`#${t.rank} · ${t.wins}–${t.losses}`} value={`▼ ${Math.abs(t.delta)}`} valueClass="text-[#D01F2D]" />
          ))}
        </CardGroup>
      )}
      <CardGroup label="Scoring" first={risers.length === 0 && fallers.length === 0}>
        {topScorer && <StatRow href={matchupHref(topScorer.matchupRow, games)} left={<TeamAvatar team={topScorer.team} size="sm" />} eyebrow="Week high" title={topScorer.team} subtitle={`vs ${topScorer.opponent}`} value={topScorer.pf.toFixed(2)} />}
        {bestAvg && <StatRow onClick={() => setExpanded(bestAvg.team)} left={<TeamAvatar team={bestAvg.team} size="sm" />} eyebrow="Best average" title={bestAvg.team} subtitle="Season points per week" value={bestAvg.avgPF.toFixed(1)} />}
      </CardGroup>
      <div className="h-2 lg:h-3" />
    </CardShell>
  )

  return (
    <PageShell loading={loading} headerProps={{ onSummaryOpen: () => setDrawerOpen(true) }}>
      {/* Temporada + semana (mesmo padrão da Matchups) */}
      <div className="mb-2 flex items-stretch overflow-hidden rounded-xl bg-white">
        <label className="relative flex flex-shrink-0 items-center border-r border-[#EEF0F2] pl-3 pr-7">
          <span className="sr-only">Season</span>
          <select value={season} onChange={e => handleSeasonChange(e.target.value)} className="cursor-pointer appearance-none bg-transparent py-3 text-[14px] font-bold text-[#111] outline-none">
            {[...seasons].reverse().map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-[#6B7280]" />
        </label>
        <span className="flex-shrink-0 self-center pl-3 pr-1 text-[12px] text-[#6B7280]">Week</span>
        <div ref={weeksRef} className="scroll-hide flex min-w-0 flex-1 overflow-x-auto">
          {weeks.map(w => (
            <button
              key={w}
              data-active={week === w}
              onClick={() => setWeek(w)}
              className={`flex-shrink-0 border-b-2 px-2.5 py-3 text-[13px] tabular-nums transition-colors ${week === w ? 'border-[#D01F2D] font-semibold text-[#111]' : 'border-transparent text-[#6B7280] hover:text-[#111]'}`}
            >
              {w}
            </button>
          ))}
        </div>
      </div>

      {/* Hero da semana: o líder, os destaques e o pódio do top 3 */}
      {rankings.length >= 3 && (() => {
        const leader = rankings[0]
        const riser = risers[0]
        return (
          // Arrastar para o lado troca de semana (anterior / próxima)
          <div className="mb-2 overflow-hidden rounded-xl">
          <div
            ref={heroRef}
            className="relative overflow-hidden rounded-xl text-white"
            style={{ transform: `translateX(${heroX}px)`, transition: heroAnim ? 'transform 220ms ease-out' : 'none', touchAction: 'pan-y' }}
            onTouchStart={e => { heroTouch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, lock: null } }}
            onTouchMove={e => {
              const t = heroTouch.current
              if (!t) return
              const dx = e.touches[0].clientX - t.x
              const dy = e.touches[0].clientY - t.y
              if (!t.lock && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) t.lock = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
              if (t.lock !== 'x') return
              const i = weeks.indexOf(week)
              const hasNext = Boolean(weeks[i + (dx < 0 ? 1 : -1)])
              setHeroAnim(false)
              setHeroX(hasNext ? dx : dx * 0.25) // sem semana daquele lado: só "elástico"
            }}
            onTouchEnd={e => {
              const t = heroTouch.current
              heroTouch.current = null
              if (!t || t.lock !== 'x') return
              const dx = e.changedTouches[0].clientX - t.x
              const dir = dx < 0 ? 1 : -1
              const next = weeks[weeks.indexOf(week) + dir]
              const w = heroRef.current?.offsetWidth || 360
              setHeroAnim(true)
              if (Math.abs(dx) < 60 || !next) { setHeroX(0); return }
              // Sai pela lateral, troca a semana e a nova entra pelo outro lado
              setHeroX(-dir * w)
              setTimeout(() => {
                setHeroAnim(false)
                setWeek(next)
                setHeroX(dir * w)
                requestAnimationFrame(() => requestAnimationFrame(() => { setHeroAnim(true); setHeroX(0) }))
              }, 220)
            }}
          >
            <BrandBackdrop />
            <div className="relative flex min-h-[176px] items-stretch gap-3 px-4 pt-4 sm:gap-4 sm:px-6 sm:pt-5">
              <div className="min-w-0 flex-1 pb-4 sm:pb-5">
                <div className="text-[12px] font-medium text-white/70">{season} · Week {week} · Power Rankings</div>
                <div className="mt-2 flex min-w-0 items-center gap-3">
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#E8C766]">#1 this week</div>
                    <h1 className="truncate text-[26px] font-bold leading-tight tracking-tight sm:text-[34px]">{leader.team}</h1>
                  </div>
                </div>
                <div className="mt-1 text-[13px] text-white/80">
                  <span className="font-semibold tabular-nums text-white">{leader.wins}–{leader.losses}</span> · {leader.avgPF.toFixed(1)} pts per week
                  {leader.delta > 0 ? ` · ▲ ${leader.delta}` : leader.delta < 0 ? ` · ▼ ${Math.abs(leader.delta)}` : ' · –'}
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {riser && <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[12px]"><span className="text-white/70"><span className="sm:hidden">Riser</span><span className="hidden sm:inline">Biggest riser</span></span><TeamLogo name={riser.team} size={14} /><span className="font-semibold"><span className="sm:hidden">{getTeamAbbr(riser.team)}</span><span className="hidden sm:inline">{riser.team}</span></span><span className="text-[#7FD18A]">▲ {riser.delta}</span></span>}
                  {topScorer && <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[12px]"><span className="text-white/70">Week high</span><TeamLogo name={topScorer.team} size={14} /><span className="font-semibold"><span className="sm:hidden">{getTeamAbbr(topScorer.team)}</span><span className="hidden sm:inline">{topScorer.team}</span></span><span className="tabular-nums text-[#E8C766]">{topScorer.pf.toFixed(2)}</span></span>}
                </div>
              </div>
              {/* Pódio do top 3 à direita: menor no celular, para caber ao lado do texto */}
              <div className="flex-shrink-0 self-end sm:hidden"><Podium rows={rankings.slice(0, 3)} mini /></div>
              <div className="hidden flex-shrink-0 self-end sm:block"><Podium rows={rankings.slice(0, 3)} /></div>
            </div>
          </div>
          </div>
        )
      })()}

      {/* Abas no celular: Rankings, Highlights (This week) e Season (Season race) */}
      {rankings.length > 0 && (
        <div className="mb-2 flex overflow-hidden rounded-xl bg-white lg:hidden">
          {[['rankings', 'Rankings'], ['highlights', 'Highlights'], raceSeries.length > 0 && ['season', 'Season']].filter(Boolean).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setMobileTab(key)}
              className={`flex-1 border-b-2 px-2 py-2.5 text-[13px] transition-colors ${mobileTab === key ? 'border-[#D01F2D] font-semibold text-[#111]' : 'border-transparent text-[#6B7280]'}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      <div data-sticky-cols className="lg:grid lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start lg:gap-4 xl:grid-cols-[minmax(0,1fr)_340px] xl:gap-5">
        <div className="min-w-0">
          <CardShell
            title="Power Rankings"
            subtitle={view === 'cards' ? `${season} · Week ${week} · swipe through the teams` : `${season} · Week ${week} · tap a team for details`}
            className={mobileTab === 'rankings' ? '' : 'hidden lg:block'}
            action={
              <div className="flex flex-shrink-0 rounded-lg bg-[#F1F2F4] p-0.5 text-[12px] font-medium">
                {[['cards', 'Cards'], ['list', 'List']].map(([key, label]) => (
                  <button key={key} type="button" onClick={() => setView(key)} className={`rounded-md px-2.5 py-1 transition-colors ${view === key ? 'bg-white text-[#111] shadow-sm' : 'text-[#6B7280] hover:text-[#111]'}`}>{label}</button>
                ))}
              </div>
            }
          >
            {view === 'cards' && (
              <div className="pb-3 pt-3">
                {/* Atalho: logos na ordem do ranking, toque para ir ao card */}
                <div className="scroll-hide flex gap-1.5 overflow-x-auto px-3 pb-3 lg:px-4">
                  {rankings.map(t => (
                    <button
                      key={t.team}
                      type="button"
                      data-chip={t.team}
                      onClick={() => cardsRef.current?.querySelector(`[data-card="${CSS.escape(t.team)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'start' })}
                      // Destaque: o(s) card(s) que estão na tela agora
                      className={`flex flex-shrink-0 items-center gap-1 rounded-full py-1 pl-1 pr-2 text-[12px] font-semibold tabular-nums transition-colors ${visibleCards.includes(t.team) ? 'bg-[#02275F] text-white' : 'bg-[#F4F5F7] text-[#111] hover:bg-[#ECEEF1]'}`}
                    >
                      <TeamLogo name={t.team} size={20} />{t.rank}
                    </button>
                  ))}
                </div>
                {/* Celular: um card por vez (carrossel, sem pedaço do próximo);
                    telas maiores: vários lado a lado */}
                <div ref={cardsRef} className="scroll-hide flex snap-x snap-mandatory items-start gap-3 overflow-x-auto overflow-y-hidden scroll-px-3 px-3 pb-1 lg:scroll-px-4 lg:px-4">
                  {rankings.map(t => {
                    const tier = tierOf(t.rank)
                    const nextOpp = getNextOpponentData(t.team)
                    const weekRow = games.find(g => String(g?.Season || '').trim() === season && String(g?.Week || '').trim() === week && String(g?.Team || '').trim() === t.team)
                    // Sem jogo nesta semana: destaque e foto da última partida do time
                    const lastPlayed = t.noGame
                      ? games.filter(g => String(g?.Season || '').trim() === season && String(g?.Team || '').trim() === t.team && !g?.noGame && String(g?.Opponent || '').trim() && getWeekStart(g?.Week) < getWeekStart(week)).sort((a, b) => getWeekStart(a?.Week) - getWeekStart(b?.Week)).pop()
                      : null
                    const row = lastPlayed || weekRow
                    const photoWeek = lastPlayed ? String(lastPlayed.Week).trim() : week
                    // Destaque do time na semana: maior pontuador entre os titulares (sem defesa)
                    let star = null
                    for (let i = 1; i <= 13; i++) {
                      const name = String(row?.[`S${i}_Name`] || '').trim()
                      if (!name || name === '--empty--') continue
                      const info = playerLookup.get(name.toLowerCase())
                      if (!info || info.pos === 'DEF') continue
                      const pts = parseNumber(row?.[`S${i}_Pts`])
                      if (!star || pts > star.pts) star = { id: info.id, name, label: info.short || name, pts, pos: info.pos, when: lastPlayed ? `in week ${photoWeek}` : '' }
                    }
                    // Foto: a guardada na PR_FOTOS (Form ou automática já copiada para o
                    // Drive) ou, se ainda não houver, a busca automática ao vivo
                    const saved = customPhotos.get(`${season}|${week}|${t.team}`) || (lastPlayed ? customPhotos.get(`${season}|${photoWeek}|${t.team}`) : null)
                    const live = lastPlayed ? null : autoPhotos[`${season}|${week}`]?.[t.team]
                    // Automática guardada perde para a busca ao vivo se esta achou foto de
                    // quem pontuou mais (o Apps Script troca a guardada no dia seguinte)
                    const liveBetter = saved?.auto && live?.url && live.pts > (saved.pts || 0) + 0.001
                    const auto = saved && !liveBetter ? (saved.auto && saved.playerId ? { playerId: saved.playerId, player: saved.player, pts: saved.pts } : null) : live
                    if (auto && (!star || star.id !== auto.playerId)) {
                      const info = playerLookup.get(String(auto.player || '').toLowerCase())
                      star = { id: auto.playerId, name: auto.player, label: info?.short || auto.player, pts: auto.pts, pos: info?.pos, when: lastPlayed ? `in week ${photoWeek}` : '' }
                    }
                    return (
                      <div key={t.team} data-card={t.team} className="w-full flex-shrink-0 snap-center snap-always sm:w-[340px] sm:snap-start">
                        <PowerCard
                          team={t}
                          next={nextOpp}
                          h2h={nextOpp ? getH2H(t.team, nextOpp.team) : null}
                          star={star}
                          prevRank={games.some(g => String(g?.Season || '').trim() === season && String(g?.Team || '').trim() === t.team && getWeekStart(g?.Week) < getWeekStart(week) && parseNumber(g?.['Power Ranking']) > 0) ? t.rank + t.delta : null}
                          tierColor={tier.color === '#9CA3AF' ? '#4B5563' : tier.color}
                          markdownComponents={markdownComponents}
                          history={getTeamHistory(t.team).map(h => ({ week: String(h?.Week || '').trim(), rank: parseNumber(h?.['Power Ranking']) }))}
                          totalTeams={rankings.length}
                          photo={(!liveBetter && saved?.src) || auto?.url || null}
                          credit={(!liveBetter && saved?.src) ? (saved.credit || '') : (auto?.credit || '')}
                          season={season}
                          week={week}
                          expanded={notesOpen}
                          onToggleExpanded={() => setNotesOpen(o => !o)}
                          onOpenStar={star && row && !lastPlayed ? () => setStarProfile({ ...star, team: t.team, opponent: String(row?.Opponent || '').trim() }) : undefined}
                        />
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
            <div className={view === 'cards' ? 'hidden' : ''}>
              {rankings.map((team, ti) => {
                const tier = tierOf(team.rank)
                const isFocus = team.team === teamFocus
                const newTier = ti === 0 || tierOf(rankings[ti - 1].rank).label !== tier.label
                const expandedOpen = expanded === team.team
                const seasonResults = getSeasonResults(team.team)
                const nextOpponent = expandedOpen ? getNextOpponentData(team.team) : null
                const h2h = nextOpponent ? getH2H(team.team, nextOpponent.team) : null
                const history = expandedOpen ? getTeamHistory(team.team) : []
                const opponentRecord = expandedOpen ? getOpponentRecord(team.opponent) : null

                return (
                  <React.Fragment key={team.team}>
                  {newTier && (
                    <div className="flex items-center gap-2 border-b border-[#F1F2F4] bg-[#FAFBFC] px-3 py-1.5 lg:px-4">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: tier.color }} />
                      <span className="text-[11px] font-semibold uppercase tracking-[0.12em]" style={{ color: tier.color === '#9CA3AF' ? '#6B7280' : tier.color }}>{tier.label}</span>
                    </div>
                  )}
                  <div className={`relative border-b border-[#F1F2F4] last:border-b-0 ${expandedOpen ? 'bg-[#F9FAFB]' : team.team === teamFocus ? 'bg-[#FFF8E1]' : ''}`}>
                    <span className="absolute inset-y-0 left-0 w-[3px]" style={{ background: tier.color }} />
                    <button onClick={() => setExpanded(expandedOpen ? null : team.team)} className="group flex w-full items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-[#F7F8FA] lg:gap-4 lg:px-4">
                      <div className="w-9 flex-shrink-0 text-center">
                        <div className="text-[26px] font-bold leading-none tabular-nums" style={{ color: tier.color === '#9CA3AF' ? '#6B7280' : tier.color }}>{team.rank}</div>
                        <div className="mt-1 flex justify-center"><TrendIcon delta={team.delta} /></div>
                      </div>
                      <TeamAvatar team={team.team} size="md" />
                      <div className="min-w-0 flex-1">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-[14px] font-semibold text-[#111] group-hover:text-[#D01F2D] sm:text-[15px]">{team.team}</span>
                          {isFocus && <span className="flex-shrink-0 rounded bg-[#B8860B] px-1.5 py-0.5 text-[10px] font-semibold text-white">Your team</span>}
                          {team.rank === 1 && <Star className="h-3.5 w-3.5 flex-shrink-0 fill-[#F5C518] text-[#F5C518]" />}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[#6B7280]">
                          {team.owner && <span className="truncate">{team.owner}</span>}
                          {team.owner && <span>·</span>}
                          <span className="font-semibold tabular-nums text-[#111]">{team.wins}–{team.losses}</span>
                          <StreakBadge streak={team.streak} />
                          {team.noGame && <span className="rounded bg-[#EEF0F2] px-1.5 py-0.5 text-[10px] font-semibold text-[#4B5563]">{team.noGame}</span>}
                        </div>
                        <div
                          ref={(el) => { if (el) formRefs.current[team.team] = el }}
                          className="scroll-hide mt-1.5 overflow-x-auto"
                        >
                          <div className="flex min-w-max items-center gap-0.5">
                            {seasonResults.map((r, idx) => (
                              <span key={idx} title={`Week ${idx + 1}`} className={`h-1.5 w-4 rounded-full ${r === 'W' ? 'bg-[#1E8E3E]' : r === 'L' ? 'bg-[#D01F2D]' : 'bg-[#C4C7CC]'}`} />
                            ))}
                          </div>
                        </div>
                      </div>
                      <div className="hidden flex-shrink-0 gap-5 text-right sm:flex">
                        <div>
                          <div className="text-[11px] text-[#6B7280]">Avg</div>
                          <div className="text-[14px] font-semibold tabular-nums text-[#111]">{team.avgPF.toFixed(1)}</div>
                          <div className="text-[11px] text-[#9CA3AF]">#{team.avgRank}</div>
                        </div>
                        <div>
                          <div className="text-[11px] text-[#6B7280]">OVW</div>
                          <div className="text-[14px] font-semibold tabular-nums text-[#111]">{team.ovw.toFixed(0)}</div>
                          <div className="text-[11px] text-[#9CA3AF]">#{team.ovwRank}</div>
                        </div>
                      </div>
                      <ChevronDown className={`h-4 w-4 flex-shrink-0 text-[#A0A5AD] transition-transform ${expandedOpen ? 'rotate-180' : ''}`} />
                    </button>

                    {expandedOpen && (
                      <div className="space-y-3 px-3 pb-4 lg:px-4">
                        {/* Números no mobile */}
                        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-[#EEF0F2] sm:hidden">
                          <div className="bg-white px-3 py-2"><div className="text-[11px] text-[#6B7280]">Avg pts</div><div className="text-[15px] font-semibold tabular-nums text-[#111]">{team.avgPF.toFixed(1)} <span className="text-[11px] font-normal text-[#9CA3AF]">#{team.avgRank}</span></div></div>
                          <div className="bg-white px-3 py-2"><div className="text-[11px] text-[#6B7280]">OVW</div><div className="text-[15px] font-semibold tabular-nums text-[#111]">{team.ovw.toFixed(0)} <span className="text-[11px] font-normal text-[#9CA3AF]">#{team.ovwRank}</span></div></div>
                        </div>

                        <div className="grid gap-2 md:grid-cols-2">
                          {team.noGame ? (
                            <div className="flex min-w-0 items-center gap-3 rounded-lg bg-white px-3 py-2.5 ring-1 ring-[#EEF0F2]">
                              <div className="min-w-0 flex-1">
                                <div className="text-[11px] text-[#6B7280]">This week</div>
                                <div className="truncate text-[13px] font-medium text-[#111]">No game · {team.noGame}</div>
                              </div>
                            </div>
                          ) : (
                          <Link href={matchupHref(team.matchupRow, games)} className="group/card flex min-w-0 items-center gap-3 rounded-lg bg-white px-3 py-2.5 ring-1 ring-[#EEF0F2] hover:ring-[#D6D9DE]">
                            <TeamAvatar team={team.opponent} size="sm" />
                            <div className="min-w-0 flex-1">
                              <div className="text-[11px] text-[#6B7280]">This week</div>
                              <div className="truncate text-[13px] font-medium text-[#111] group-hover/card:text-[#D01F2D]">vs {team.opponent} {opponentRecord && <span className="text-[#6B7280]">({opponentRecord.wins}–{opponentRecord.losses})</span>}</div>
                            </div>
                            <div className="flex flex-shrink-0 items-center gap-2">
                              <ResultBadge result={team.result} />
                              <span className="text-[13px] font-semibold tabular-nums text-[#111]">{team.pf.toFixed(1)}<span className="font-normal text-[#9CA3AF]"> – {team.pa.toFixed(1)}</span></span>
                            </div>
                          </Link>
                          )}
                          <div className="flex min-w-0 items-center gap-3 rounded-lg bg-white px-3 py-2.5 ring-1 ring-[#EEF0F2]">
                            {nextOpponent && h2h ? (
                              <>
                                <TeamAvatar team={nextOpponent.team} size="sm" />
                                <div className="min-w-0 flex-1">
                                  <div className="text-[11px] text-[#6B7280]">Next · Week {nextOpponent.week}</div>
                                  <div className="truncate text-[13px] font-medium text-[#111]">vs {nextOpponent.team} <span className="text-[#6B7280]">({nextOpponent.wins}–{nextOpponent.losses})</span></div>
                                </div>
                                <div className="flex flex-shrink-0 items-center gap-2 text-[12px] text-[#6B7280]">
                                  H2H <span className="font-semibold tabular-nums text-[#111]">{h2h.aWins}–{h2h.bWins}</span>
                                  <StreakBadge streak={h2h.streak} />
                                </div>
                              </>
                            ) : (
                              <div className="text-[13px] text-[#6B7280]">No upcoming matchup available</div>
                            )}
                          </div>
                        </div>

                        {team.note && (
                          <div className="rounded-lg bg-white px-3 py-3 text-[14px] ring-1 ring-[#EEF0F2] sm:px-4">
                            <div className="mb-1 text-[12px] font-semibold text-[#02275F]">Power take</div>
                            <ReactMarkdown components={markdownComponents}>{team.note}</ReactMarkdown>
                          </div>
                        )}

                        <div className="rounded-lg bg-white px-3 py-3 ring-1 ring-[#EEF0F2] sm:px-4">
                          <div className="mb-2 text-[12px] font-semibold text-[#111]">Ranking history</div>
                          <div ref={(el) => { if (el) historyRefs.current[team.team] = el }} className="scroll-hide flex items-end gap-1.5 overflow-x-auto">
                            {history.map((h, idx) => {
                              const r = parseNumber(h?.['Power Ranking'])
                              const height = ((totalTeams - r + 1) / totalTeams) * 70 + 12
                              const current = String(h?.Week || '').trim() === week
                              return (
                                <div key={idx} className="flex flex-shrink-0 flex-col items-center gap-1">
                                  <div className={`text-[11px] tabular-nums ${current ? 'font-bold text-[#111]' : 'text-[#6B7280]'}`}>{r}</div>
                                  <div className={`w-7 rounded-t ${getHistoryColor(r, totalTeams)} ${current ? '' : 'opacity-70'}`} style={{ height: `${height}px` }} />
                                  <div className={`text-[11px] tabular-nums ${current ? 'font-bold text-[#111]' : 'text-[#6B7280]'}`}>W{h?.Week}</div>
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                  </React.Fragment>
                )
              })}
            </div>
          </CardShell>
        </div>
        <aside className="lg:[&>section]:!bg-[#F6F7F9] lg:[&>section:nth-of-type(even)]:!bg-[#FBFBFC]">
          {raceSeries.length > 0 && (
            <CardShell title="Season race" subtitle={`${season} · rank week by week · tap a line`} sidebar className={mobileTab === 'season' ? '' : 'hidden lg:block'}>
              <div className="px-2 pb-3 pt-3 lg:px-3">
                <BumpChart weeks={raceWeeks} series={raceSeries} active={expanded || teamFocus} onPick={team => setExpanded(team)} />
              </div>
            </CardShell>
          )}
          {moversCard}
        </aside>
      </div>

      <SummaryDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} allSeasons={allSeasons} />
      {starProfile && (
        <PlayerProfileModal
          key={`${starProfile.name}|${starProfile.team}|${season}|${week}`}
          rawName={starProfile.name}
          displayName={starProfile.label}
          position={starProfile.pos}
          playerId={starProfile.id}
          games={games}
          initialTeams={[starProfile.team]}
          initialSeasons={[season]}
          matchup={{ season, week, team: starProfile.team, opponent: starProfile.opponent }}
          onClose={() => setStarProfile(null)}
        />
      )}
    </PageShell>
  )
}

export default function PowerRankingsPage() {
  return (
    <Suspense fallback={<PageShell loading />}>
      <PowerRankingsPageContent />
    </Suspense>
  )
}
