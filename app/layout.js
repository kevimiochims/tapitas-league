import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import MobileDrawer from "./components/MobileDrawer";
import { DrawerProvider } from "./context/DrawerContext";
import StickyColumns from "./components/StickyColumns";
import DesktopScroll from "./components/DesktopScroll";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

// Endereço do site, para os links absolutos das prévias (Open Graph)
const SITE_URL = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  : 'https://tapitasleague.vercel.app'

export const metadata = {
  metadataBase: new URL(SITE_URL),
  title: "Tapitas League",
  description: "Fantasy football among friends since 2014: live scores, power rankings, matchups, history, records and the Tapitas News.",
  openGraph: {
    siteName: "Tapitas League",
    title: "Tapitas League",
    description: "Fantasy football among friends since 2014: live scores, power rankings, matchups, history, records and the Tapitas News.",
  },
};

// Cor da barra do navegador no celular (combina com o header branco)
export const viewport = {
  themeColor: '#FFFFFF',
}

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className="bg-white text-[#111]">
        <DrawerProvider>
          <MobileDrawer />
          <StickyColumns />
          {/* Setas e arrastar nas faixas com rolagem lateral (desktop com mouse) */}
          <DesktopScroll />
          {children}
        </DrawerProvider>
      </body>
    </html>
  )
}