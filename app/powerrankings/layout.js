// Título e descrição do Power Rankings na prévia de link (WhatsApp etc.):
// a semana mais recente e o top 3. Lê as abas pelo cache do site (15 min).

import { getSheetRows } from '@/app/lib/sheets'

const str = v => String(v ?? '').trim()
const num = v => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0 }
const weekNum = w => parseFloat(str(w).replace(/^'/, '')) || 0

export async function generateMetadata() {
  const base = { title: 'Power Rankings · Tapitas League', description: 'Weekly power rankings of the Tapitas League.' }
  try {
    const [games, semJogo] = await Promise.all([getSheetRows('GAME_FACTS_ALL'), getSheetRows('PR_SEM_JOGO').catch(() => [])])
    const ranked = [...games, ...semJogo].filter(r => num(r['Power Ranking']) > 0)
    if (!ranked.length) return { ...base, openGraph: { ...base, siteName: 'Tapitas League' } }
    const season = Math.max(...ranked.map(r => num(r.Season)))
    const week = Math.max(...ranked.filter(r => num(r.Season) === season).map(r => weekNum(r.Week)))
    const top = ranked
      .filter(r => num(r.Season) === season && weekNum(r.Week) === week)
      .sort((a, b) => num(a['Power Ranking']) - num(b['Power Ranking']))
      .slice(0, 3)
      .map(r => `#${num(r['Power Ranking'])} ${str(r.Team)}`)
    const description = `${season} · Week ${week}: ${top.join(' · ')}`
    return { ...base, description, openGraph: { title: base.title, description, siteName: 'Tapitas League' } }
  } catch {
    return { ...base, openGraph: { ...base, siteName: 'Tapitas League' } }
  }
}

export default function PowerRankingsLayout({ children }) {
  return children
}
