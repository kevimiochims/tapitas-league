import { ogBanner } from '../lib/ogBanner'

// Prévia de link desta seção (ver app/lib/ogBanner.js)
export const alt = 'History · Tapitas League'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

export default function Image() {
  return ogBanner('History', 'Champions, finals and season recaps')
}
