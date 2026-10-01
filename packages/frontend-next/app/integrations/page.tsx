import type { Metadata } from 'next'
import { IntegrationsPage } from '@/views/IntegrationsPage'
import { BreadcrumbJsonLd } from '@/components/JsonLd'

export const metadata: Metadata = {
  title: 'CRM Integrations — Gmail, Calendar, SMS, Voice & REST API',
  description: 'Connect your CRM to the tools you already use: Gmail, Google Calendar, Twilio SMS and voice, plus a full REST API and webhooks for custom integrations.',
  keywords: ['CRM integrations', 'CRM API', 'webhooks', 'email integration', 'Gmail integration', 'Twilio SMS', 'BizForce integrations'],
  alternates: {
    canonical: 'https://bizforce-crm.online/integrations',
  },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    siteName: 'BizForce CRM',
    title: 'CRM Integrations — Gmail, Calendar, SMS, Voice & REST API | BizForce CRM',
    description: 'Connect your CRM to the tools you already use: Gmail, Google Calendar, Twilio SMS and voice, plus a full REST API and webhooks for custom integrations.',
    url: 'https://bizforce-crm.online/integrations',
    images: [{ url: '/og-image.png', width: 1200, height: 630, alt: 'BizForce CRM Integrations' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'CRM Integrations — Gmail, Calendar, SMS, Voice & REST API | BizForce CRM',
    description: 'Native capabilities and integrations for email, calendars, voice, SMS, and web, plus a full REST API and webhooks.',
    images: ['/og-image.png'],
  },
}

export default function Page() {
  return (
    <>
      <BreadcrumbJsonLd items={[
        { name: 'Home', url: 'https://bizforce-crm.online' },
        { name: 'Integrations', url: 'https://bizforce-crm.online/integrations' },
      ]} />
      <IntegrationsPage />
    </>
  )
}
