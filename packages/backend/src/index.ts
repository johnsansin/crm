import './loadEnv'
import './lib/log-buffer'
import dns from 'node:dns'
import net from 'node:net'
// Prefer IPv4 and disable happy-eyeballs: on hosts without a working IPv6 route,
// Node 20's autoSelectFamily can abort otherwise-good IPv4 connects (observed as
// "connect ETIMEDOUT ... ; connect ENETUNREACH ..." to imap.gmail.com:993).
try {
  dns.setDefaultResultOrder('ipv4first')
  ;(net as any).setDefaultAutoSelectFamily?.(false)
} catch { /* older runtime */ }
import express from 'express'
import http from 'node:http'
import cors from 'cors'
import helmet from 'helmet'
import rateLimit, { ipKeyGenerator } from 'express-rate-limit'
import path from 'path'
import { authRouter } from './auth/auth.routes'
import { ssoRouter } from './auth/sso.routes'
import { socialAuthRouter } from './auth/social.routes'
import { entityRouter } from './modules/entity.routes'
import { userRouter } from './modules/users.routes'
import { companyRouter } from './modules/company.routes'
import { rbacRouter } from './modules/rbac.routes'
import { uploadRouter } from './modules/upload.routes'
import { adminRouter } from './modules/admin.routes'
import { agentsRouter } from './modules/agents.routes'
import { settingsRouter } from './modules/settings.routes'
import { webformRouter } from './modules/webform.routes'
import { quotationsRouter } from './modules/quotations.routes'
import { salesOrdersRouter } from './modules/salesorders.routes'
import { invoicesRouter } from './modules/invoices.routes'
import { purchaseOrdersRouter } from './modules/purchaseorders.routes'
import { calendarRouter } from './modules/calendar.routes'
import { recordRouter } from './modules/record.routes'
import { leadRouter } from './modules/lead.routes'
import { extrasRouter } from './modules/extras.routes'
import { pbxRouter } from './modules/pbx.routes'
import { presenceRouter } from './modules/presence.routes'
import { chatRouter } from './modules/chat.routes'
import { dashboardRouter } from './modules/dashboard.routes'
import { scorecardsRouter, reportSchedulesRouter, relatedListsRouter, adminDataRouter } from './modules/tools.routes'
import { reportEnhancedRouter } from './modules/report-enhanced.routes'
import { emailCampaignsRouter } from './modules/email-campaigns.routes'
import { emailAutomationRouter, emailWebhookRouter } from './modules/email-automation.routes'
import { smsRouter } from './modules/sms.routes'
import { chatWidgetRouter, chatWidgetAdminRouter } from './modules/chat-widget.routes'
import { landingPagesRouter } from './modules/landing-pages.routes'
import { socialRouter } from './modules/social.routes'
import { socialForceRouter } from './socialforce/routes'
import { webhooksRouter, incomingWebhookRouter } from './modules/webhooks.routes'
import { i18nRouter } from './modules/i18n.routes'
import { portalRouter } from './modules/portal.routes'
import { aiRouter } from './modules/ai.routes'
import { supportRouter, adminSupportRouter } from './modules/support.routes'
import { whatsappRouter } from './modules/whatsapp.routes'
import { errorHandler } from './middleware/errorHandler'
import { setupModules, getModuleConfig } from './modules/moduleSetup'
import { startCron } from './lib/cron'
import { restoreWhatsApp } from './lib/whatsapp'
import { prisma } from './lib/prisma'
import { sendMail, getSmtpConfig } from './lib/mailer'
import { resolveSocialForcePermissions } from './socialforce/module'
import { PERMISSION_MODULES } from './lib/module-permissions'
import { setupSupportWebSocket } from './lib/support-websocket'
import { authMiddleware } from './middleware/auth'
import { posRouter } from './modules/pos.routes'
import { glRouter } from './modules/gl.routes'

const app = express()
// Nginx is the single trusted reverse proxy. This keeps rate limiting keyed to
// the real client address without trusting arbitrary forwarded-hop chains.
app.set('trust proxy', 1)
const PORT = process.env.PORT || 3000
const corsOrigins = (process.env.CORS_ORIGIN || '').split(',').map(v => v.trim()).filter(Boolean)
const isProduction = process.env.NODE_ENV === 'production'

app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }))
app.use(cors({ origin: isProduction ? corsOrigins : true }))
app.use(express.json({ limit: '15mb' }))
app.use(express.urlencoded({ extended: true, limit: '15mb' }))
app.use('/api', rateLimit({
  windowMs: 15 * 60 * 1000,
  // The CRM performs background presence, notification and chat refreshes. A
  // modest IP-only limit incorrectly groups every user behind an office NAT.
  limit: 5000,
  // Authenticated CRM screens perform frequent read-only refreshes. Counting
  // those against one office/NAT IP can hide data for every signed-in user.
  // Authentication/authorization still runs normally for these requests;
  // mutations and anonymous traffic remain protected by this limiter.
  skip: req => req.path === '/health'
    || req.path.startsWith('/auth/login')
    || (Boolean(req.headers.authorization) && (req.method === 'GET' || req.method === 'HEAD')),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (req, res) => {
    console.warn('[RATE_LIMIT] general API limit reached', { ip: req.ip, path: req.path })
    res.status(429).json({ error: 'Request limit reached. Please retry shortly.', retryAfterSeconds: 60 })
  },
}))
// Authentication traffic can originate from many users behind the same office/NAT
// address. Scope login protection by client + account instead of blocking the
// entire organisation after twenty combined auth requests.
app.use('/api/auth/login', rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: req => `${ipKeyGenerator(req.ip || '')}:${String(req.body?.email || req.body?.challenge || 'unknown').trim().toLowerCase()}`,
  handler: (req, res) => {
    console.warn('[RATE_LIMIT] login protection triggered', { ip: req.ip, accountProvided: !!req.body?.email, twoFactor: !!req.body?.challenge })
    res.status(429).json({ error: 'Too many unsuccessful sign-in attempts for this account. Please wait a few minutes and try again.', retryAfterSeconds: 60 })
  },
}))
app.use('/api/auth', rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 120,
  // Login and 2FA already have the account-aware limiter above. Keeping them
  // in this IP-only bucket would couple unrelated users behind the same NAT.
  skip: req => req.path === '/login' || req.path === '/login/2fa',
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req, res) => res.status(429).json({ error: 'Too many unsuccessful authentication requests. Please wait a few minutes and try again.' }),
}))

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() })
})

app.post('/api/contact', async (req, res) => {
  const { name, email, subject, message } = req.body || {}
  if (!name || !email || !message) {
    res.status(400).json({ error: 'Name, email and message are required' })
    return
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email))) {
    res.status(400).json({ error: 'A valid email address is required' })
    return
  }
  const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket?.remoteAddress || null
  // Avoid writing customer messages and email addresses to process logs.
  console.info('[CONTACT] message received', { hasSubject: Boolean(subject), receivedAt: new Date().toISOString() })

  try {
    const enquiry = await prisma.websiteEnquiry.create({
      data: {
        name: String(name).slice(0, 200),
        email: String(email).slice(0, 200),
        subject: subject ? String(subject).slice(0, 300) : null,
        message: String(message),
        source: 'contact',
        ip: ip ? String(ip).slice(0, 64) : null,
      },
    })
    // Notify the site owner so leads are acted on, without failing the request
    // if outgoing email delivery is temporarily unavailable.
    const notifyTo = process.env.SITE_NOTIFY_EMAIL || 'sajjad@bizforce-crm.online'
    const notifyFrom = await getSmtpConfig(null)
    sendMail({
      to: notifyTo,
      subject: `New website enquiry: ${subject ? String(subject).slice(0, 120) : 'Website contact'}`,
      html: [
        '<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px">',
        '<h2 style="margin-top:0;color:#0f172a">New BizForce website enquiry</h2>',
        `<p><strong>Name:</strong> ${String(name)}</p>`,
        `<p><strong>Email:</strong> <a href="mailto:${String(email)}">${String(email)}</a></p>`,
        subject ? `<p><strong>Subject:</strong> ${String(subject)}</p>` : '',
        `<p><strong>Message:</strong><br/>${String(message).replace(/\n/g, '<br/>')}</p>`,
        '<p style="color:#94a3b8;font-size:12px">Received via the BizForce website contact form.</p>',
        '</div>',
      ].join(''),
      fromOverride: notifyFrom,
    }).catch(err => console.error('[CONTACT] notification email failed:', err?.message))

    res.status(200).json({ ok: true, id: enquiry.id })
  } catch (err) {
    console.error('[CONTACT] failed to store enquiry:', (err as Error)?.message)
    res.status(500).json({ error: 'Could not submit your message. Please try again.' })
  }
})

app.post('/api/newsletter/subscribe', async (req, res) => {
  const { email, name } = req.body || {}
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email))) {
    res.status(400).json({ error: 'A valid email address is required' })
    return
  }
  try {
    const normalized = String(email).toLowerCase().trim().slice(0, 200)
    const existing = await prisma.newsletterSubscriber.findUnique({ where: { email: normalized } })
    if (existing) {
      res.status(200).json({ ok: true, alreadySubscribed: true })
      return
    }
    await prisma.newsletterSubscriber.create({
      data: {
        email: normalized,
        name: name ? String(name).slice(0, 200) : null,
        source: 'blog',
      },
    })
    console.info('[NEWSLETTER] new subscriber', { receivedAt: new Date().toISOString() })
    const notifyTo = process.env.SITE_NOTIFY_EMAIL || 'sajjad@bizforce-crm.online'
    const notifyFrom = await getSmtpConfig(null)
    sendMail({
      to: notifyTo,
      subject: 'New blog newsletter subscriber',
      html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px"><h2 style="margin-top:0;color:#0f172a">New subscriber</h2><p><strong>Email:</strong> <a href="mailto:${normalized}">${normalized}</a></p></div>`,
      fromOverride: notifyFrom,
    }).catch(err => console.error('[NEWSLETTER] notification email failed:', err?.message))
    res.status(200).json({ ok: true })
  } catch (err) {
    console.error('[NEWSLETTER] failed to store subscriber:', (err as Error)?.message)
    res.status(500).json({ error: 'Could not subscribe. Please try again.' })
  }
})

app.use('/api/auth', authRouter)
app.use('/api/auth', ssoRouter)
app.use('/api/auth', socialAuthRouter)
// Support agents are platform staff, not CRM tenant users. Even if an agent was
// accidentally linked to a company, their token is restricted to support-only APIs.
app.use('/api', (req, res, next) => {
  if (req.path.startsWith('/portal')) return next()
  if (!req.headers.authorization) return next()
  authMiddleware(req, res, () => {
    if (!req.user?.isAgent || req.user.isSuperAdmin) return next()
    const allowed = ['/support', '/admin/support', '/presence', '/settings/notifications']
    if (allowed.some(prefix => req.path === prefix || req.path.startsWith(`${prefix}/`))) return next()
    return res.status(403).json({ error: 'Support agents can only access the Support Workspace' })
  })
})
app.use('/api/portal', portalRouter)
app.use('/api', extrasRouter)
app.use('/api/pbx', pbxRouter)
app.use('/api/users', userRouter)
app.use('/api/company', companyRouter)
// The invoices router must be mounted before the /api-wide rbacRouter gate —
// its router-level authMiddleware would otherwise reject the signed, tokenless
// PDF links emailed to customers (`/api/invoices/:id/pdf?key=…`) with 401.
app.use('/api/invoices', invoicesRouter)
app.use('/api', rbacRouter)
app.use('/api', uploadRouter)
// Mount the staff support inbox before the generic /api/admin router. Express
// matches middleware in declaration order and the generic router is restricted
// to super admins, while this inbox must also be accessible to support agents.
app.use('/api/admin/support', adminSupportRouter)
app.use('/api/admin', adminRouter)
app.use('/api/agents', agentsRouter)
app.use('/api/settings', settingsRouter)
app.use('/api/webforms', webformRouter)
app.use('/api/quotations', quotationsRouter)
app.use('/api/salesorders', salesOrdersRouter)
app.use('/api/purchaseorders', purchaseOrdersRouter)
app.use('/api/calendar', calendarRouter)
app.use('/api/records', recordRouter)
app.use('/api/leads', leadRouter)
app.use('/api/pos', posRouter)
app.use('/api/gl', glRouter)
app.use('/api/presence', presenceRouter)
app.use('/api/chat', chatRouter)
app.use('/api/dashboard', dashboardRouter)
app.use('/api/scorecards', scorecardsRouter)
app.use('/api/report-schedules', reportSchedulesRouter)
app.use('/api/related-lists', relatedListsRouter)
app.use('/api/admin-data', adminDataRouter)
app.use('/api/reports', reportEnhancedRouter)
app.use('/api/email-campaigns', emailCampaignsRouter)
app.use('/api/email-automation', emailAutomationRouter)
app.use('/api/sms', smsRouter)
app.use('/api/chat-widget', chatWidgetRouter)
app.use('/api/chat-widget', chatWidgetAdminRouter)
app.use('/api/landing-pages', landingPagesRouter)
app.use('/api/social', socialRouter)
app.use('/api/socialforce', socialForceRouter)
app.use('/api/webhooks', webhooksRouter)
app.use('/api/webhooks', incomingWebhookRouter)
app.use('/api/webhooks', emailWebhookRouter)
app.use('/api/i18n', i18nRouter)
app.use('/api/ai', aiRouter)
app.use('/api/support', supportRouter)
app.use('/api/whatsapp', whatsappRouter)
// Legacy backup files may exist under uploads/backups. Never expose database dumps publicly.
app.use('/uploads/backups', (_req, res) => res.status(404).json({ error: 'Not found' }))
app.use('/uploads', express.static(path.resolve(process.cwd(), 'uploads'), {
  setHeaders(res, filePath) {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (!/\.(png|jpe?g|gif|webp)$/i.test(filePath)) res.setHeader('Content-Disposition', 'attachment')
  },
}))

async function seedModules() {
  try {
    const names = setupModules()
    for (const name of names) {
      const cfg = getModuleConfig(name)
      if (!cfg) continue
      await prisma.module.upsert({
        where: { name },
        update: { label: cfg.label, parent: cfg.parent, sequence: cfg.sequence, icon: cfg.icon },
        create: { name, label: cfg.label, parent: cfg.parent, sequence: cfg.sequence, icon: cfg.icon, isEntity: !!cfg.modelName, isActive: cfg.defaultActive !== false },
      })
    }
    const roles = await prisma.role.findMany({ select: { id: true, name: true } })
    for (const role of roles) {
      const existing = await prisma.rolePermission.findMany({ where: { roleId: role.id } })
      const socialForceGrants = resolveSocialForcePermissions(existing)
      const configured = new Set(existing.map(permission => permission.moduleName))
      const fullAccess = role.name.toLowerCase() === 'ceo'
      const missing = PERMISSION_MODULES.filter(moduleName => !configured.has(moduleName))
      if (missing.length) {
        await prisma.rolePermission.createMany({
          data: missing.map(moduleName => ({
            roleId: role.id,
            moduleName,
            view: socialForceGrants[moduleName]?.view ?? true,
            create: socialForceGrants[moduleName]?.create ?? fullAccess,
            edit: socialForceGrants[moduleName]?.edit ?? fullAccess,
            delete: socialForceGrants[moduleName]?.delete ?? fullAccess,
            import: socialForceGrants[moduleName]?.import ?? fullAccess,
            export: socialForceGrants[moduleName]?.export ?? fullAccess,
          })),
          skipDuplicates: true,
        })
      }
    }
    console.log(`[MODULES] seeded ${names.length} modules`)
  } catch (err) {
    console.error('[MODULES] seed failed', err)
  }
}

const moduleNames = setupModules()
for (const mod of moduleNames) {
  app.use(`/api/${mod}`, entityRouter(mod))
}

app.use(errorHandler)

const server = http.createServer(app)
setupSupportWebSocket(server)
server.listen(PORT, () => {
  console.log(`BizForce CRM Backend running on port ${PORT}`)
  seedModules()
  startCron()
  restoreWhatsApp().catch(err => console.error('[WHATSAPP] restore failed', err?.message))
})

export default app
