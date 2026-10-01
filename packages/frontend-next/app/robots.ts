import type { MetadataRoute } from 'next'

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      // Only non-HTML endpoints are disallowed here. App routes must stay
      // crawlable: robots.txt Disallow stops Google fetching the page, so it can
      // never read the X-Robots-Tag: noindex that proxy.ts sends. Blocking them
      // here left URLs in the index as "no information available" instead of
      // being actively dropped. Deindexing is handled entirely by proxy.ts,
      // which works off a path allowlist rather than a module-name list, since
      // the module list is permission-derived and known only to the client.
      disallow: ['/api/', '/uploads/'],
    },
    sitemap: 'https://bizforce-crm.online/sitemap.xml',
  }
}
