// Prévia do link da notícia (WhatsApp, Telegram, iMessage...): esses apps
// leem só o HTML que chega do servidor, e a página da notícia é montada no
// navegador. Aqui o servidor já põe o título, a linha fina e a foto de capa
// da notícia nas etiquetas Open Graph. A página em si não muda.

import { fetchNewsPosts } from '@/app/lib/newsSource'
import { getSheetRows } from '@/app/lib/sheets'
import { mediaThumb } from '@/app/lib/media'

const str = v => String(v ?? '').trim()

// Texto puro a partir do Markdown (para a descrição da prévia)
function plain(md) {
  return str(md)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[\[[^\]]*\]\]/g, ' ')
    .replace(/[#>*_`~|-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// Imagem da prévia: a capa (1ª imagem) ou a primeira foto do texto. As fotos
// do Drive vão menores (o WhatsApp não mostra imagem grande).
function previewImage(post) {
  const fromText = (str(post.content).match(/!\[[^\]]*\]\(([^)\s]+)\)/) || [])[1]
  const thumb = mediaThumb(post.imageUrl) || mediaThumb(fromText)
  if (!thumb) return null
  return /\/api\/pr-photo\//.test(thumb) ? `${thumb.replace(/\?.*$/, '')}?w=800` : thumb
}

async function findPost(slug) {
  if (slug.startsWith('teste-')) {
    const rows = await getSheetRows('MATERIAS_TESTE', { fresh: true }).catch(() => [])
    return rows.find(r => str(r.slug) === slug) || null
  }
  const posts = await fetchNewsPosts().catch(() => [])
  return posts.find(p => str(p.slug) === slug) || null
}

export async function generateMetadata({ params }) {
  const { slug } = await params
  const post = await findPost(decodeURIComponent(String(slug || '')))
  if (!post) return { title: 'Tapitas News · Tapitas League' }
  const title = str(post.title) || 'Tapitas News'
  const description = (str(post.subtitle) || plain(post.content)).slice(0, 200)
  const image = previewImage(post)
  return {
    title: `${title} · Tapitas News`,
    description,
    openGraph: {
      type: 'article',
      siteName: 'Tapitas League',
      title,
      description,
      url: `/news/${encodeURIComponent(str(post.slug))}`,
      ...(image ? { images: [{ url: image, alt: title }] } : {}),
    },
    twitter: {
      card: image ? 'summary_large_image' : 'summary',
      title,
      description,
      ...(image ? { images: [image] } : {}),
    },
    // Prévias de teste não aparecem em buscadores
    ...(str(post.slug).startsWith('teste-') ? { robots: { index: false, follow: false } } : {}),
  }
}

export default function NewsArticleLayout({ children }) {
  return children
}
