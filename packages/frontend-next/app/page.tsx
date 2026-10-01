import type { Metadata } from 'next'
import { LandingPage } from '@/views/LandingPage'
import { OrganizationJsonLd, WebsiteJsonLd, LocalBusinessJsonLd } from '@/components/JsonLd'

export const metadata: Metadata = {
  title: 'BizForce CRM — All-in-One CRM for Growing Businesses',
  description: 'All-in-one CRM software to manage contacts, track leads, close more deals and automate follow-ups. 24+ modules, AI assistant and real-time analytics. Start free.',
  keywords: ['CRM', 'customer relationship management', 'sales pipeline', 'contact management', 'workflow automation', 'AI CRM', 'business CRM', 'free CRM', 'CRM software', 'sales automation', 'lead management', 'customer management', 'email automation', 'lead email sequences', 'email tracking'],
  alternates: {
    canonical: 'https://bizforce-crm.online',
  },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    siteName: 'BizForce CRM',
    title: 'BizForce CRM — All-in-One CRM for Growing Businesses',
    description: 'All-in-one CRM software to manage contacts, track leads, close more deals and automate follow-ups. 24+ modules, AI assistant and real-time analytics. Start free.',
    url: 'https://bizforce-crm.online',
    images: [{ url: '/og-image.png', width: 1200, height: 630, alt: 'BizForce CRM — All-in-One CRM for Growing Businesses' }],
  },
}

export default function Page() {
  return (
    <>
      <OrganizationJsonLd />
      <WebsiteJsonLd />
      <LocalBusinessJsonLd />
      <LandingPage />
    </>
  )
}
