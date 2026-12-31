import pino from 'pino'
import { prisma } from './prisma'
import { authKey, encryptAuth, decryptAuth } from './whatsapp-core'

// Preserve native ESM loading in the CommonJS backend (Baileys v7 is ESM).
const loadBaileys = new Function('return import("@whiskeysockets/baileys")') as () => Promise<any>
type Session = { socket?: any; status: string; qr?: string; phone?: string; error?: string; active: boolean; timer?: NodeJS.Timeout; attempts: number; writes: Promise<void> }
const sessions = new Map<string, Session>()
const locks = new Map<string, Promise<unknown>>()

async function exclusive<T>(scope: string, run: () => Promise<T>): Promise<T> {
  const previous = locks.get(scope) || Promise.resolve()
  const task = previous.catch(() => {}).then(run)
  locks.set(scope, task)
  try { return await task } finally { if (locks.get(scope) === task) locks.delete(scope) }
}

export async function ensureWhatsApp(scope: string) {
  return prisma.whatsAppConnection.upsert({ where: { scope }, create: { scope }, update: {} })
}

export async function whatsappStatus(scope: string) {
  const row = await prisma.whatsAppConnection.findUnique({ where: { scope } })
  const s = sessions.get(scope)
  return {
    status: s?.status || (row?.enabled ? 'offline' : 'disconnected'),
    qr: s?.qr || null,
    phone: s?.phone || row?.phone || null,
    error: s?.error || null,
    configured: /^[a-f\d]{64}$/i.test(process.env.WHATSAPP_AUTH_KEY || ''),
  }
}

async function openSocket(scope: string, s: Session) {
  const ba = await loadBaileys()
  const { version } = await ba.fetchLatestBaileysVersion().catch(() => ({ version: undefined as any }))
  const read = async (name: string) => {
    const row = await prisma.whatsAppAuth.findUnique({ where: { scope_name: { scope, name } } })
    return row ? JSON.parse(decryptAuth(scope, name, row.encrypted), ba.BufferJSON.reviver) : null
  }
  const write = (entries: Array<[string, any]>) => {
    const task = s.writes.then(async () => {
      if (!s.active) return
      await prisma.$transaction(entries.map(([name, value]) => value == null
        ? prisma.whatsAppAuth.deleteMany({ where: { scope, name } })
        : prisma.whatsAppAuth.upsert({ where: { scope_name: { scope, name } },
          create: { scope, name, encrypted: encryptAuth(scope, name, JSON.stringify(value, ba.BufferJSON.replacer)) },
          update: { encrypted: encryptAuth(scope, name, JSON.stringify(value, ba.BufferJSON.replacer)) } })))
    })
    s.writes = task.catch(() => { s.error = 'Could not save WhatsApp session. Reconnect to try again.' })
    return task
  }
  const creds = await read('creds') || ba.initAuthCreds()
  if (!s.active) return
  const socket = ba.default({
    version,
    auth: { creds, keys: {
      get: async (type: string, ids: string[]) => {
        const result: Record<string, any> = {}
        await Promise.all(ids.map(async id => {
          let value = await read(`${type}:${id}`)
          if (value && type === 'app-state-sync-key') value = ba.proto.Message.AppStateSyncKeyData.fromObject(value)
          result[id] = value
        }))
        return result
      },
      set: async (data: Record<string, Record<string, any>>) => {
        await write(Object.entries(data).flatMap(([type, values]) => Object.entries(values).map(([id, value]): [string, any] => [`${type}:${id}`, value])))
      },
    } },
    logger: pino({ level: 'silent' }), browser: ba.Browsers.ubuntu('BizForce CRM'),
    markOnlineOnConnect: false, syncFullHistory: false, shouldSyncHistoryMessage: () => false,
    connectTimeoutMs: 30000, qrTimeout: 60000,
  })
  s.socket = socket
  socket.ev.on('creds.update', () => { if (s.active && s.socket === socket) void write([['creds', creds]]).catch(() => {}) })
  let events = Promise.resolve()
  socket.ev.on('connection.update', (update: any) => {
    events = events.then(async () => {
      if (!s.active || s.socket !== socket) return
      if (update.qr) { s.qr = update.qr; s.status = 'qr'; s.error = undefined }
      if (update.connection === 'open') {
        s.status = 'connected'; s.qr = undefined; s.error = undefined; s.attempts = 0
        s.phone = socket.user?.id?.split(':')[0]?.split('@')[0]
        await write([['creds', creds]])
        await prisma.whatsAppConnection.update({ where: { scope }, data: { phone: s.phone, enabled: true } })
      }
      if (update.connection === 'close') {
        s.qr = undefined; s.socket = undefined
        const code = update.lastDisconnect?.error?.output?.statusCode
        if (code === ba.DisconnectReason.loggedOut || code === ba.DisconnectReason.badSession) {
          s.status = 'disconnected'; s.error = 'Session ended. Link WhatsApp again.'; s.active = false
          await s.writes
          await prisma.whatsAppAuth.deleteMany({ where: { scope } })
          await prisma.whatsAppConnection.update({ where: { scope }, data: { enabled: false, phone: null } })
        } else if ((!creds.registered && code !== ba.DisconnectReason.restartRequired) || s.attempts >= 8 || code === ba.DisconnectReason.connectionReplaced) {
          s.status = 'offline'; s.error = 'Connection ended. Click Link WhatsApp to reconnect.'
        } else {
          s.status = 'connecting'
          s.timer = setTimeout(() => {
            if (s.active) void openSocket(scope, s).catch(() => { s.status = 'offline'; s.error = 'Connection failed. Please reconnect.' })
          }, Math.min(30000, 1000 * 2 ** s.attempts++))
          s.timer.unref()
        }
      }
    }).catch(() => { s.status = 'offline'; s.error = 'WhatsApp session could not be updated. Please reconnect.' })
  })
}

export async function connectWhatsApp(scope: string) {
  return exclusive(scope, async () => {
    authKey()
    const current = sessions.get(scope)
    if (current?.active && ['connected', 'connecting', 'qr'].includes(current.status)) return whatsappStatus(scope)
    if (current) { current.active = false; clearTimeout(current.timer); current.socket?.end(undefined); await current.writes }
    await ensureWhatsApp(scope)
    await prisma.whatsAppConnection.update({ where: { scope }, data: { enabled: true } })
    const s: Session = { status: 'connecting', active: true, attempts: 0, writes: Promise.resolve() }
    sessions.set(scope, s)
    try { await openSocket(scope, s) } catch { s.status = 'offline'; s.error = 'Connection failed. Please try again.' }
    return whatsappStatus(scope)
  })
}

export async function disconnectWhatsApp(scope: string) {
  return exclusive(scope, async () => {
    const s = sessions.get(scope)
    if (s) {
      s.active = false; clearTimeout(s.timer)
      try { await s.socket?.logout() } catch { /* local removal still completes */ }
      s.socket?.end(undefined); await s.writes; sessions.delete(scope)
    }
    await prisma.whatsAppAuth.deleteMany({ where: { scope } })
    await prisma.whatsAppConnection.updateMany({ where: { scope }, data: { enabled: false, phone: null } })
  })
}

export async function restoreWhatsApp() {
  if (!/^[a-f\d]{64}$/i.test(process.env.WHATSAPP_AUTH_KEY || '')) return
  const rows = await prisma.whatsAppConnection.findMany({ where: { enabled: true } })
  for (const row of rows) {
    // Only registered sessions are restored; abandoned QR requests never restart on boot.
    const auth = await prisma.whatsAppAuth.findUnique({ where: { scope_name: { scope: row.scope, name: 'creds' } } })
    if (auth) await connectWhatsApp(row.scope).catch(() => {})
  }
}
