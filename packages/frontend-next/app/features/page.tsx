import type { Metadata } from 'next'
import { FeaturesPage } from '@/views/FeaturesPage'
import { BreadcrumbJsonLd } from '@/components/JsonLd'

export const metadata: Metadata = {
  title: 'CRM Features — Sales, Marketing, Automation & Analytics',
  description: 'Explore 24+ CRM features: sales pipeline, lead management, workflow automation, email campaigns, invoicing and an AI assistant. One platform for your business.',
  keywords: ['CRM features', 'CRM modules', 'sales pipeline software', 'workflow automation CRM', 'AI CRM assistant', 'contact management', 'invoice software', 'help desk ticks', 'CRM for small business', 'free CRM features'],
  alternates: {
    canonical: 'https://bizforce-crm.online/features',
  },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    siteName: 'BizForce CRM',
    title: 'CRM Features — Sales, Marketing, Automation & Analytics | BizForce CRM',
    description: 'Explore 24+ CRM features: sales pipeline, lead management, workflow automation, email campaigns, invoicing and an AI assistant. One platform for your business.',
    url: 'https://bizforce-crm.online/features',
    images: [{ url: '/og-image.png', width: 1200, height: 630, alt: 'BizForce CRM Features' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'CRM Features — Sales, Marketing, Automation & Analytics | BizForce CRM',
    description: '24+ modules for sales, marketing, support, operations, and finance.',
    images: ['/og-image.png'],
  },
}

export default function Page() {
  return (
    <>
      <BreadcrumbJsonLd items={[
        { name: 'Home', url: 'https://bizforce-crm.online' },
        { name: 'Features', url: 'https://bizforce-crm.online/features' },
      ]} />
      <FeaturesPage />
    </>
  )
}