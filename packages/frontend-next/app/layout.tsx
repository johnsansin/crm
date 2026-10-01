import type { Metadata, Viewport } from 'next'
import { Suspense } from 'react'
import { headers } from 'next/headers'

import './globals.css'
import { Providers } from './providers'
import { CookieConsent } from '@/components/ui/cookie-consent'
import { ConsentScripts } from '@/components/ui/consent-scripts'

export const dynamic = 'force-dynamic'

const gaMeasurementId = process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID || ''

export const metadata: Metadata = {
  metadataBase: new URL('https://bizforce-crm.online'),
  title: {
    default: 'BizForce CRM — All-in-One CRM for Growing Businesses',
    template: '%s | BizForce CRM',
  },
  description: 'Manage contacts, track sales, automate workflows, and grow your business with BizForce CRM. 24+ modules, AI assistant, workflow automation, and real-time analytics. Start free — no credit card required.',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [{ url: '/bizforce-mark.svg', type: 'image/svg+xml', sizes: 'any' }],
    shortcut: '/bizforce-mark.svg',
    apple: [{ url: '/apple-touch-icon.png', type: 'image/png', sizes: '180x180' }],
  },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    siteName: 'BizForce CRM',
    title: 'BizForce CRM — All-in-One CRM for Growing Businesses',
    description: 'Manage contacts, track sales, automate workflows, and grow your business with BizForce CRM. 24+ modules, AI assistant, workflow automation.',
    url: 'https://bizforce-crm.online',
    images: [
      {
        url: '/og-image.png',
        secureUrl: 'https://bizforce-crm.online/og-image.png',
        width: 1200,
        height: 630,
        type: 'image/png',
        alt: 'BizForce CRM — All-in-One CRM for Growing Businesses',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'BizForce CRM — All-in-One CRM for Growing Businesses',
    description: 'Manage contacts, track sales, automate workflows, and grow your business with BizForce CRM.',
    images: ['/og-image.png'],
  },
  // Intentionally no `robots` block: the absence of a meta robots tag means
  // indexable, and proxy.ts sets X-Robots-Tag per request so authenticated
  // module pages are excluded. Declaring `index: true` here would emit a static
  // tag that contradicts that header, and resolving the directive from
  // headers() would force dynamic rendering for every route.
  // See proxy.ts for why the server cannot whitelist module names itself.
  alternates: {
    canonical: 'https://bizforce-crm.online',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const nonce = (await headers()).get('x-nonce') || undefined
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://static.cloudflareinsights.com" />
        <meta name="theme-color" content="#2563eb" />
        <meta name="geo.region" content="PK" />
        <meta name="geo.placename" content="Lahore" />
        <meta name="geo.position" content="31.5204;74.3587" />
        <meta name="ICBM" content="31.5204, 74.3587" />
      </head>
      <body>
        {gaMeasurementId && <Suspense fallback={null}><ConsentScripts measurementId={gaMeasurementId} nonce={nonce} /></Suspense>}
        <Suspense fallback={null}><Providers nonce={nonce}>{children}</Providers></Suspense>
        <Suspense fallback={null}><CookieConsent /></Suspense>
      </body>
    </html>
  )
}
