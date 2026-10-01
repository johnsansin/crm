import type { Metadata } from 'next'
import { BlogPage } from '@/views/BlogPage'
import { BreadcrumbJsonLd } from '@/components/JsonLd'

export const metadata: Metadata = {
  title: 'CRM Blog — Sales, Pipeline & Automation Guides',
  description: 'CRM guides on lead management, sales pipelines, workflow automation and growth strategy. Practical advice from BizForce CRM to help you close more deals.',
  keywords: ['CRM blog', 'sales tips', 'CRM guides', 'business growth', 'workflow automation tips', 'CRM best practices'],
  alternates: {
    canonical: 'https://bizforce-crm.online/blog',
  },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    siteName: 'BizForce CRM',
    title: 'CRM Blog — Sales, Pipeline & Automation Guides | BizForce CRM',
    description: 'CRM guides on lead management, sales pipelines, workflow automation and growth strategy. Practical advice from BizForce CRM to help you close more deals.',
    url: 'https://bizforce-crm.online/blog',
    images: [{ url: '/og-image.png', width: 1200, height: 630, alt: 'BizForce CRM Blog' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'CRM Blog — Sales, Pipeline & Automation Guides | BizForce CRM',
    description: 'CRM insights, sales tips, and business growth strategies.',
    images: ['/og-image.png'],
  },
}

export default function Page() {
  return (
    <>
      <BreadcrumbJsonLd items={[
        { name: 'Home', url: 'https://bizforce-crm.online' },
        { name: 'Blog', url: 'https://bizforce-crm.online/blog' },
      ]} />
      <BlogPage />
    </>
  )
}
