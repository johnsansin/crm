import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { authMiddleware } from '../middleware/auth'
import { whatsappScope } from '../lib/whatsapp-core'
import { connectWhatsApp, disconnectWhatsApp, whatsappStatus } from '../lib/whatsapp'

export const whatsappRouter = Router()
whatsappRouter.use(authMiddleware)
whatsappRouter.use('/:kind', (req, res, next) => {
  try { res.locals.whatsappScope = whatsappScope(req.user!, req.params.kind); res.set('Cache-Control', 'no-store'); next() } catch (error) { next(error) }
})
const limit = rateLimit({ windowMs: 60000, limit: 10, keyGenerator: (_req, res) => res.locals.whatsappScope, message: { error: 'Please wait a minute before trying again' } })

whatsappRouter.get('/:kind', async (_req, res, next) => {
  try { res.json({ data: await whatsappStatus(res.locals.whatsappScope) }) } catch (error) { next(error) }
})
whatsappRouter.post('/:kind/connect', limit, async (_req, res, next) => {
  try { res.json({ data: await connectWhatsApp(res.locals.whatsappScope) }) } catch (error) { next(error) }
})
whatsappRouter.delete('/:kind', limit, async (_req, res, next) => {
  try { await disconnectWhatsApp(res.locals.whatsappScope); res.json({ success: true }) } catch (error) { next(error) }
})
