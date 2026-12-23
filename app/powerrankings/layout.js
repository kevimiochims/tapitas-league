// Título e descrição do Power Rankings na prévia de link (WhatsApp etc.):
// a semana mais recente e o top 3. O WhatsApp desiste se a página demora:
// a leitura da planilha (GAME_FACTS_ALL é grande) tem no máximo 1,5 s; se
// passar, a prévia sai na hora com a descrição genérica. O top 3 fica
// guardado 1 h (cabe em poucos bytes).

import { getSheetRows } from '@/app/lib/sheets'
import { cached } from '@/app/lib/cache'

const LIMITE_MS = 1500
const semEsperar = (promise, ms) => Promise.race([promise, new Promise(resolve => setTimeout(() => resolve(null), ms))])

const str = v => String(v ?? '').trim()
const num = v => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0 }
const weekNum = w => parseFloat(str(w).replace(/^'/, '')) || 0

function topDaSemana() {
  return cached('og:powerrankings-top3', 3600, async () => {
    const [games, semJogo] = await Promise.all([getSheetRows('GAME_FACTS_ALL'), getSheetRows('PR_SEM_JOGO').catch(() => [])])
    const ranked = [...games, ...semJogo].filter(r => num(r['Power Ranking']) > 0)
    if (!ranked.length) return null
    const season = Math.max(...ranked.map(r => num(r.Season)))
    const week = Math.max(...ranked.filter(r => num(r.Season) === season).map(r => weekNum(r.Week)))
    const top = ranked
      .filter(r => num(r.Season) === season && weekNum(r.Week) === week)
      .sort((a, b) => num(a['Power Ranking']) - num(b['Power Ranking']))
      .slice(0, 3)
      .map(r => `#${num(r['Power Ranking'])} ${str(r.Team)}`)
    return `${season} · Week ${week}: ${top.join(' · ')}`
  })
}

export async function generateMetadata() {
  const title = 'Power Rankings · Tapitas League'
  const description = (await semEsperar(topDaSemana().catch(() => null), LIMITE_MS)) || 'Weekly power rankings of the Tapitas League.'
  return { title, description, openGraph: { title, description, siteName: 'Tapitas League' } }
}

export default function PowerRankingsLayout({ children }) {
  return children
}
