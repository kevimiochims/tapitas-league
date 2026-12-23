// Notícias vêm do Apps Script da planilha (aba MEMES). A resposta fica no
// cache de dados do Next por até 1 dia (etiqueta NEWS_TAG), então o Apps Script
// (doGet) só é chamado quando o cache vence ou quando o Apps Script avisa que
// entrou notícia nova (/api/news/refresh limpa a etiqueta).

import { fetchNewsPosts } from '@/app/lib/newsSource'

const NEWS_TTL = 60 // cache do CDN; o dado em si fica no cache do Next

let lastGood = null

export async function GET() {
  try {
    if (!lastGood || Date.now() - lastGood.at >= NEWS_TTL * 1000) {
      lastGood = { posts: await fetchNewsPosts(), at: Date.now() }
    }
  } catch (err) {
    console.error('[api/news]', err)
    if (!lastGood) return Response.json({ error: 'Failed to load news' }, { status: 502 })
  }

  return Response.json(lastGood.posts, {
    headers: {
      'Cache-Control': `public, s-maxage=${NEWS_TTL}, stale-while-revalidate=86400, stale-if-error=86400`,
    },
  })
}
