import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

export function whatsappScope(user: { isSuperAdmin?: boolean; isAdmin?: boolean; companyId?: string }, kind: string): string {
  if (kind === 'platform' && user.isSuperAdmin) return 'platform'
  if (kind === 'organisation' && user.isAdmin && user.companyId) return `org:${user.companyId}`
  throw Object.assign(new Error('Administrator access to this WhatsApp account is required'), { status: 403 })
}

export function authKey(): Buffer {
  const value = process.env.WHATSAPP_AUTH_KEY || ''
  if (!/^[a-f\d]{64}$/i.test(value)) throw Object.assign(new Error('WhatsApp encryption key is not configured on the server'), { status: 503 })
  return Buffer.from(value, 'hex')
}

export function encryptAuth(scope: string, name: string, value: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', authKey(), iv)
  cipher.setAAD(Buffer.from(JSON.stringify([scope, name])))
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64')
}

export function decryptAuth(scope: string, name: string, value: string): string {
  const data = Buffer.from(value, 'base64')
  const cipher = createDecipheriv('aes-256-gcm', authKey(), data.subarray(0, 12))
  cipher.setAAD(Buffer.from(JSON.stringify([scope, name])))
  cipher.setAuthTag(data.subarray(12, 28))
  return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString('utf8')
}
