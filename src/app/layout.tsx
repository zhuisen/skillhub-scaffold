import type { Metadata, Viewport } from 'next'
import localFont from 'next/font/local'
import { ThemeProvider, themeBootstrapScript } from '@/components/theme-provider'
import { SwrProvider } from '@/components/swr-provider'
import './globals.css'

/* v2.6.40 — 从 next/font/google 切换到 next/font/local。
   Build 时不再 fetch Google Fonts → 在国内 VPS（GFW）能稳定构建，
   不依赖瞬时 fonts.googleapis.com 可达性。
   字体文件来自 ./fonts/，repo 直接 commit（~640KB）。 */
const inter = localFont({
  src: './fonts/InterVariable.woff2',
  display: 'swap',
  variable: '--font-inter',
})

const jetbrainsMono = localFont({
  src: './fonts/JetBrainsMono-Variable.ttf',
  display: 'swap',
  variable: '--font-jetbrains',
})

export const metadata: Metadata = {
  title: 'Skill Hub',
  description: '公司内部 Amazon 运营 Skill 管理平台',
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" className={`${inter.variable} ${jetbrainsMono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootstrapScript }} />
      </head>
      <body>
        <ThemeProvider>
          <SwrProvider>{children}</SwrProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
