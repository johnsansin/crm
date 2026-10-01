import { randomBytes } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'

/**
 * Routes that are meant to appear in search results. Everything else belongs to
 * the authenticated application (module lists, admin, portal, settings) or is a
 * utility route, so it must never be indexed.
 *
 * This matters because module pages sit behind a dynamic [module] segment: any
 * single path segment renders the module shell with a 200 response, which would
 * otherwise let crawlers index an unlimited number of empty URLs. Module names
 * are resolved from the signed-in user's permissions (a Bearer token in
 * localStorage), so the server cannot tell a real module from a typo and must
 * not try - it noindexes them all instead.
 */
const INDEXABLE = ['/', '/features', '/pricing', '/integrations', '/contact', '/faq', '/blog']

function isIndexable(pathname: string): boolean {
  return INDEXABLE.includes(pathname) || pathname.startsWith('/blog/')
}

export function proxy(request: NextRequest) {
  const nonce = randomBytes(32).toString('base64')
  const development = process.env.NODE_ENV === 'development'
  // Nginx terminates TLS and overwrites X-Forwarded-Proto. HTTP LAN
  // deployments must not upgrade asset requests to an unavailable TLS listener.
  const forwardedProtocol = request.headers.get('x-forwarded-proto')?.split(',')[0].trim()
  const secureRequest = forwardedProtocol ? forwardedProtocol === 'https' : request.nextUrl.protocol === 'https:'
  const policy = [
    "default-src 'none'",
    `script-src 'nonce-${nonce}' 'strict-dynamic' https://static.cloudflareinsights.com${development ? " 'self' 'unsafe-eval'" : ''}`,
    "script-src-attr 'none'",
    `style-src 'self' 'nonce-${nonce}'`,
    "style-src-attr 'none'",
    "img-src 'self' data: blob: https:",
    "font-src 'self'",
    `connect-src 'self' https://www.google-analytics.com https://region1.google-analytics.com https://www.googletagmanager.com https://cloudflareinsights.com${development ? ' ws: wss:' : ''}`,
    "media-src 'self' blob: https:",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "frame-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'self'",
    ...(!development && secureRequest ? ['upgrade-insecure-requests'] : []),
  ].join('; ')
  const requestHeaders = new Headers(request.headers)
  // Overwrite incoming values: clients must never choose a trusted nonce.
  requestHeaders.set('x-nonce', nonce)
  requestHeaders.set('Content-Security-Policy', policy)
  const response = NextResponse.next({ request: { headers: requestHeaders } })
  response.headers.set('Content-Security-Policy', policy)
  response.headers.set('Cache-Control', 'private, no-store')
  if (!isIndexable(request.nextUrl.pathname)) {
    response.headers.set('X-Robots-Tag', 'noindex, nofollow')
  }
  return response
}

export const config = {
  matcher: ['/((?!api(?:/|$)|uploads(?:/|$)|_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|manifest.webmanifest|sw.js|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico|woff2?|css|js)$).*)'],
}
