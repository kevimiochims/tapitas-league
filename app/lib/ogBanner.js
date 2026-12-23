// Imagem de prévia de link (WhatsApp, Telegram, iMessage...) de cada seção do
// site: 1200x630, fundo azul da liga, logo pequeno e o nome da página. Gerada
// uma vez no build (opengraph-image.js de cada pasta), sem custo por acesso.

import { ImageResponse } from 'next/og'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

export const OG_SIZE = { width: 1200, height: 630 }

let logo = null
async function logoSrc() {
  if (!logo) logo = `data:image/png;base64,${(await readFile(join(process.cwd(), 'public/images/og-logo.png'))).toString('base64')}`
  return logo
}

export async function ogBanner(title, subtitle = '') {
  const src = await logoSrc()
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', padding: '0 90px', background: 'linear-gradient(135deg, #02275F 0%, #011B45 60%, #0B3A82 100%)', color: 'white', fontFamily: 'sans-serif' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 230, height: 230, borderRadius: 999, background: 'white', flexShrink: 0 }}>
          {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
          <img src={src} width={200} height={196} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', marginLeft: 70 }}>
          <div style={{ fontSize: 34, letterSpacing: 6, textTransform: 'uppercase', color: '#E8C766', fontWeight: 700 }}>Tapitas League</div>
          <div style={{ fontSize: 86, fontWeight: 800, lineHeight: 1.05, marginTop: 14 }}>{title}</div>
          {subtitle ? <div style={{ fontSize: 34, color: 'rgba(255,255,255,0.75)', marginTop: 20 }}>{subtitle}</div> : null}
        </div>
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 14, background: '#D01F2D' }} />
      </div>
    ),
    OG_SIZE,
  )
}
