import { cached, cdnHeaders, fetchJson } from '@/app/lib/cache'

// Jogos disputados por jogador (ID do Sleeper) numa temporada regular da NFL:
// ?season=2025 → { "4984": 17, ... }. A página do Draft usa para não chamar de
// "Biggest bust" quem perdeu boa parte da temporada (lesão).
export async function GET(request) {
  const season = Number(new URL(request.url).searchParams.get('season'))
  if (!season || season < 2009 || season > 2100) return Response.json({}, { headers: cdnHeaders(86400) })
  try {
    const out = await cached(`sleeper:games-played:${season}`, 12 * 3600, async () => {
      const stats = await fetchJson(`https://api.sleeper.app/v1/stats/nfl/regular/${season}`, { timeoutMs: 20000 })
      const map = {}
      Object.entries(stats || {}).forEach(([id, s]) => {
        const gp = Number(s?.gp)
        if (gp > 0) map[id] = gp
      })
      return map
    })
    return Response.json(out, { headers: cdnHeaders(43200) })
  } catch (err) {
    console.error('[api/league/games-played]', err.message)
    return Response.json({}, { status: 200, headers: { 'Cache-Control': 'no-store' } })
  }
}
