import type { Metadata, Viewport } from 'next'
import localFont from 'next/font/local'
import { ThemeProvider, themeBootstrapScript } from '@/components/theme-provider'
import { SwrProvider } from '@/components/swr-provider'
import { ChunkReloadWatch } from '@/components/app-error'
import { ImgLoadWatch } from '@/components/ui/loading'
import { ToastHost } from '@/components/ui/feedback'
import './globals.css'

const inter = localFont({
  src: './fonts/InterVariable.woff2',
  display: 'swap',
  variable: '--font-inter',
})

const jetbrainsMono = localFont({
  src: './fonts/JetBrainsMono-Variable.woff2',
  display: 'swap',
  variable: '--font-jetbrains',
})

const manrope = localFont({
  src: './fonts/Manrope-Variable-latin.woff2',
  display: 'swap',
  preload: false,
  variable: '--font-manrope',
})

export const metadata: Metadata = {
  title: 'SkillHub UI Scaffold',
  description: '可共享的纯 UI 平台脚手架，支持离线 Mock 与本地 SkillHub Open API 只读数据联调',
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" className={`${inter.variable} ${jetbrainsMono.variable} ${manrope.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootstrapScript }} />
      </head>
      <body>
        <ThemeProvider>
          <SwrProvider>
            <ChunkReloadWatch />
            <ImgLoadWatch />
            {children}
            <ToastHost />
          </SwrProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
