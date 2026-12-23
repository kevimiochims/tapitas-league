// Notícias da Tapitas News (aba MEMES), vindas do Apps Script da planilha
// (doGet). Ficam no cache de dados do Next por até 1 dia (etiqueta NEWS_TAG),
// limpo por /api/news/refresh quando entra notícia nova. Usado pela rota
// /api/news e pelas prévias de link (WhatsApp etc.) de /news/[slug].

import { NEWS_TAG } from './newsTag'

const NEWS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbwQ0H5cbeMhSM8OXKTkoNoqEwZkMG93EiUcJNyNOsK6e-JoRRhQ13OuqhUDpJMq8zB0/exec'

export async function fetchNewsPosts() {
  const res = await fetch(NEWS_SCRIPT_URL, { next: { revalidate: 86400, tags: [NEWS_TAG] }, signal: AbortSignal.timeout(20000) })
  if (!res.ok) throw new Error(`Apps Script ${res.status}`)
  const json = await res.json()
  if (!Array.isArray(json)) throw new Error('Apps Script returned a non-array')
  return json
    // Ignora linhas vazias da planilha
    .filter(post => post && (post.title || post.slug))
}
