import type { Metadata } from 'next'
import { ContactUsPage } from '@/views/ContactUsPage'
import { ContactPageJsonLd, BreadcrumbJsonLd, LocalBusinessJsonLd } from '@/components/JsonLd'

export const metadata: Metadata = {
  title: 'Contact Us — Sales, Support & Feedback',
  description: 'Talk to the BizForce CRM team about pricing, demos or support. Call +92-345-4452741, send us a message, or visit us in Lahore. We reply within 24 hours.',
  keywords: ['contact BizForce', 'CRM support', 'CRM help', 'BizForce email', 'BizForce phone', 'CRM contact'],
  alternates: {
    canonical: 'https://bizforce-crm.online/contact',
  },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    siteName: 'BizForce CRM',
    title: 'Contact Us — Sales, Support & Feedback | BizForce CRM',
    description: 'Talk to the BizForce CRM team about pricing, demos or support. Call +92-345-4452741, send us a message, or visit us in Lahore. We reply within 24 hours.',
    url: 'https://bizforce-crm.online/contact',
    images: [{ url: '/og-image.png', width: 1200, height: 630, alt: 'Contact BizForce CRM' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Contact Us — Sales, Support & Feedback | BizForce CRM',
    description: 'Get in touch with the BizForce CRM team. We respond within 24 hours.',
    images: ['/og-image.png'],
  },
}

export default function Page() {
  return (
    <>
      <ContactPageJsonLd />
      <LocalBusinessJsonLd />
      <BreadcrumbJsonLd items={[
        { name: 'Home', url: 'https://bizforce-crm.online' },
        { name: 'Contact', url: 'https://bizforce-crm.online/contact' },
      ]} />
      <ContactUsPage />
    </>
  )
}
