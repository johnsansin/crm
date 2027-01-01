import { Router } from 'express'
import { Prisma } from '../generated/prisma-client'
import { prisma } from '../lib/prisma'
import { authMiddleware } from '../middleware/auth'
import { requireModulePermission, requireTenant } from '../lib/module-permissions'
import { writeAudit } from '../lib/audit'
import { escapeHtml, resolveReportLogo } from './report'
import { getOrgSetting } from '../lib/settings'
import { htmlToPdf, wantsPdf, sendPdfResponse } from '../lib/pdf'

const glRouter = Router()

glRouter.use(authMiddleware)
glRouter.use(requireTenant)

const ACCOUNT_TYPES = ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'] as const
const VOUCHER_TYPES = ['SALARY', 'EXPENSE', 'INCOME', 'JOURNAL', 'PAYMENT', 'RECEIPT', 'CONTRA'] as const
const VOUCHER_PREFIX: Record<string, string> = {
  SALARY: 'SAL', EXPENSE: 'EXP', INCOME: 'INC', JOURNAL: 'JV',
  PAYMENT: 'PMT', RECEIPT: 'RCP', CONTRA: 'CVA',
}

function normalBalanceFor(type: string): 'DEBIT' | 'CREDIT' {
  return type === 'ASSET' || type === 'EXPENSE' ? 'DEBIT' : 'CREDIT'
}

function money(value: any): number {
  const n = Number(value)
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0
}

async function userNamesMap(ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter(Boolean) as string[])]
  const users = unique.length
    ? await prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, firstName: true, lastName: true, userName: true, email: true } })
    : []
  return new Map(users.map(u => [u.id, [u.firstName, u.lastName].filter(Boolean).join(' ') || u.userName || u.email]))
}

async function attachUserNames(rows: any): Promise<any> {
  const list = Array.isArray(rows) ? rows : [rows]
  const map = await userNamesMap(list.flatMap((r: any) => [r.createdBy, r.updatedBy, r.postedBy]))
  const decorated = list.map((r: any) => ({
    ...r,
    createdByName: r.createdBy ? map.get(r.createdBy) || null : null,
    updatedByName: r.updatedBy ? map.get(r.updatedBy) || null : null,
    postedByName: r.postedBy ? map.get(r.postedBy) || null : null,
  }))
  return Array.isArray(rows) ? decorated : decorated[0]
}

const DEFAULT_ACCOUNTS = [
  { code: '1000-Cash', name: 'Cash', accountType: 'ASSET', subType: 'Current Asset' },
  { code: '1010-Bank', name: 'Bank Account', accountType: 'ASSET', subType: 'Current Asset' },
  { code: '1100-Accounts Receivable', name: 'Accounts Receivable', accountType: 'ASSET', subType: 'Receivable' },
  { code: '1200-Inventory', name: 'Inventory', accountType: 'ASSET', subType: 'Current Asset' },
  { code: '2000-Accounts Payable', name: 'Accounts Payable', accountType: 'LIABILITY', subType: 'Current Liability' },
  { code: '2100-Salary Payable', name: 'Salary Payable', accountType: 'LIABILITY', subType: 'Current Liability' },
  { code: '2200-Sales Tax Payable', name: 'Sales Tax Payable', accountType: 'LIABILITY', subType: 'Current Liability' },
  { code: '3000-Capital', name: 'Owner Capital', accountType: 'EQUITY', subType: 'Equity' },
  { code: '4000-Sales Income', name: 'Sales Income', accountType: 'INCOME', subType: 'Operating Income' },
  { code: '4010-Service Income', name: 'Service Income', accountType: 'INCOME', subType: 'Operating Income' },
  { code: '5000-Salary Expense', name: 'Salary Expense', accountType: 'EXPENSE', subType: 'Payroll' },
  { code: '5100-General Expense', name: 'General Expense', accountType: 'EXPENSE', subType: 'Operating Expense' },
  { code: '5200-Rent Expense', name: 'Rent Expense', accountType: 'EXPENSE', subType: 'Operating Expense' },
  { code: '5300-Utilities Expense', name: 'Utilities Expense', accountType: 'EXPENSE', subType: 'Operating Expense' },
  { code: '5400-Marketing Expense', name: 'Marketing Expense', accountType: 'EXPENSE', subType: 'Operating Expense' },
  { code: '300-Sales-Software', name: 'Sales - Software', accountType: 'INCOME', subType: 'Product Sales' },
  { code: '301-Sales-Hardware', name: 'Sales - Hardware', accountType: 'INCOME', subType: 'Product Sales' },
  { code: '302-Rental-Income', name: 'Rental Income', accountType: 'INCOME', subType: 'Rental' },
  { code: '303-Interest-Income', name: 'Interest Income', accountType: 'INCOME', subType: 'Other Income' },
  { code: '304-Sales-Software-Support', name: 'Sales - Software Support', accountType: 'INCOME', subType: 'Service Sales' },
  { code: '305-Sales Other', name: 'Sales - Other', accountType: 'INCOME', subType: 'Other Income' },
  { code: '306-Internet Sales', name: 'Internet Sales', accountType: 'INCOME', subType: 'Product Sales' },
  { code: '307-Service-Hardware Labor', name: 'Service - Hardware Labor', accountType: 'INCOME', subType: 'Service Sales' },
  { code: '308-Sales-Books', name: 'Sales - Books', accountType: 'INCOME', subType: 'Product Sales' },
]

async function ensureDefaultAccounts(companyId: string, userId?: string) {
  await prisma.chartOfAccount.createMany({
    data: DEFAULT_ACCOUNTS.map(a => ({
      code: a.code,
      name: a.name,
      accountType: a.accountType,
      subType: a.subType || null,
      normalBalance: normalBalanceFor(a.accountType),
      isSystem: true,
      isActive: true,
      companyId,
      createdBy: userId || null,
    })),
    skipDuplicates: true,
  })
}

async function nextVoucherNo(companyId: string, voucherType: string): Promise<string> {
  const prefix = VOUCHER_PREFIX[voucherType] || 'JV'
  const year = new Date().getFullYear()
  const start = `${prefix}-${year}-`
  const existing = await prisma.gLVoucher.findMany({
    where: { companyId, voucherNo: { startsWith: start } },
    select: { voucherNo: true },
  })
  let max = 0
  for (const row of existing) {
    const n = parseInt(row.voucherNo.slice(start.length), 10)
    if (Number.isFinite(n) && n > max) max = n
  }
  return `${start}${String(max + 1).padStart(4, '0')}`
}

interface ParsedLine {
  glAccountId: string
  lineNumber: number
  description: string | null
  debit: number
  credit: number
  accountId: string | null
  productId: string | null
}

async function parseLines(rawLines: any, companyId: string) {
  if (!Array.isArray(rawLines) || rawLines.length < 2) {
    throw Object.assign(new Error('A voucher needs at least two GL lines'), { status: 400 })
  }
  const ids = [...new Set(rawLines.map((l: any) => String(l?.glAccountId || '')).filter(Boolean))]
  const accounts = await prisma.chartOfAccount.findMany({
    where: { id: { in: ids }, companyId, isActive: true },
  })
  const accountMap = new Map(accounts.map(a => [a.id, a]))
  const lines: ParsedLine[] = []
  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i] || {}
    const glAccountId = String(raw.glAccountId || '')
    const glAccount = accountMap.get(glAccountId)
    if (!glAccount) throw Object.assign(new Error(`Line ${i + 1}: select an active GL account from your Chart of Accounts`), { status: 400 })
    const debit = money(raw.debit)
    const credit = money(raw.credit)
    if (debit < 0 || credit < 0) throw Object.assign(new Error(`Line ${i + 1}: amounts cannot be negative`), { status: 400 })
    if ((debit > 0) === (credit > 0)) throw Object.assign(new Error(`Line ${i + 1}: enter either a debit or a credit amount`), { status: 400 })
    lines.push({
      glAccountId,
      lineNumber: i + 1,
      description: raw.description ? String(raw.description).slice(0, 300) : null,
      debit,
      credit,
      accountId: raw.accountId ? String(raw.accountId).slice(0, 100) : null,
      productId: raw.productId ? String(raw.productId).slice(0, 100) : null,
    })
  }
  const totalDebit = money(lines.reduce((s, l) => s + l.debit, 0))
  const totalCredit = money(lines.reduce((s, l) => s + l.credit, 0))
  return { lines, totalDebit, totalCredit }
}

function voucherDateFrom(value: any): Date {
  if (!value) return new Date()
  const d = new Date(String(value).length === 10 ? `${value}T12:00:00` : value)
  return Number.isNaN(d.getTime()) ? new Date() : d
}

glRouter.get('/meta', requireModulePermission('glvouchers'), (_req, res) => {
  res.json({
    accountTypes: ACCOUNT_TYPES,
    voucherTypes: VOUCHER_TYPES,
    normalBalanceRules: Object.fromEntries(ACCOUNT_TYPES.map(t => [t, normalBalanceFor(t)])),
    voucherPrefixes: VOUCHER_PREFIX,
  })
})

glRouter.get('/accounts', requireModulePermission('chartofaccounts'), async (req, res, next) => {
  try {
    const companyId = req.user!.companyId!
    await ensureDefaultAccounts(companyId, req.user!.userId)
    const where: Prisma.ChartOfAccountWhereInput = { companyId }
    if (req.query.type) where.accountType = String(req.query.type)
    if (req.query.status === 'active') where.isActive = true
    if (req.query.status === 'inactive') where.isActive = false
    if (req.query.search) {
      const q = String(req.query.search)
      where.OR = [{ code: { contains: q, mode: 'insensitive' } }, { name: { contains: q, mode: 'insensitive' } }]
    }
    const accounts = await prisma.chartOfAccount.findMany({ where, orderBy: [{ code: 'asc' }] })
    const totals = await prisma.gLVoucherLine.groupBy({
      by: ['glAccountId'],
      where: { companyId, voucher: { status: 'POSTED' } },
      _sum: { debit: true, credit: true },
    })
    const totalMap = new Map(totals.map(t => [t.glAccountId, t]))
    const data = accounts.map(a => {
      const debit = money(totalMap.get(a.id)?._sum.debit)
      const credit = money(totalMap.get(a.id)?._sum.credit)
      const balance = a.normalBalance === 'DEBIT' ? money(debit - credit) : money(credit - debit)
      return { ...a, debit, credit, balance, label: `${a.code} - ${a.name}` }
    })
    res.json({ data })
  } catch (err) { next(err) }
})

glRouter.post('/accounts', requireModulePermission('chartofaccounts'), async (req, res, next) => {
  try {
    const companyId = req.user!.companyId!
    await ensureDefaultAccounts(companyId, req.user!.userId)
    const code = String(req.body.code || '').trim()
    const name = String(req.body.name || '').trim()
    const accountType = String(req.body.accountType || '').toUpperCase()
    if (!code || !name) return res.status(400).json({ error: 'GL code and account name are required' })
    if (!ACCOUNT_TYPES.includes(accountType as any)) return res.status(400).json({ error: 'Invalid account type' })
    const duplicate = await prisma.chartOfAccount.findUnique({ where: { companyId_code: { companyId, code } } })
    if (duplicate) return res.status(409).json({ error: `GL code "${code}" already exists` })
    const parentId = req.body.parentId ? String(req.body.parentId) : null
    if (parentId) {
      const parent = await prisma.chartOfAccount.findFirst({ where: { id: parentId, companyId } })
      if (!parent) return res.status(400).json({ error: 'Parent GL account not found' })
    }
    const account = await prisma.chartOfAccount.create({
      data: {
        code, name, accountType,
        subType: req.body.subType ? String(req.body.subType).slice(0, 100) : null,
        normalBalance: req.body.normalBalance === 'DEBIT' || req.body.normalBalance === 'CREDIT'
          ? req.body.normalBalance : normalBalanceFor(accountType),
        description: req.body.description ? String(req.body.description) : null,
        parentId,
        isActive: req.body.isActive !== false,
        companyId,
        createdBy: req.user!.userId,
      },
    })
    await writeAudit({ req, moduleName: 'chartofaccounts', recordId: account.id, action: 'CREATE', newValue: JSON.stringify({ code, name, accountType }) })
    res.status(201).json({ data: account })
  } catch (err) { next(err) }
})

glRouter.put('/accounts/:id', requireModulePermission('chartofaccounts'), async (req, res, next) => {
  try {
    const companyId = req.user!.companyId!
    const existing = await prisma.chartOfAccount.findFirst({ where: { id: req.params.id, companyId } })
    if (!existing) return res.status(404).json({ error: 'GL account not found' })
    const account = await prisma.chartOfAccount.update({
      where: { id: existing.id },
      data: {
        name: req.body.name != null ? String(req.body.name).trim() || existing.name : undefined,
        subType: req.body.subType !== undefined ? (req.body.subType ? String(req.body.subType).slice(0, 100) : null) : undefined,
        description: req.body.description !== undefined ? (req.body.description ? String(req.body.description) : null) : undefined,
        isActive: req.body.isActive !== undefined ? req.body.isActive !== false : undefined,
        normalBalance: req.body.normalBalance === 'DEBIT' || req.body.normalBalance === 'CREDIT' ? req.body.normalBalance : undefined,
      },
    })
    await writeAudit({ req, moduleName: 'chartofaccounts', recordId: account.id, action: 'UPDATE', newValue: JSON.stringify({ name: account.name, isActive: account.isActive }) })
    res.json({ data: account })
  } catch (err) { next(err) }
})

glRouter.delete('/accounts/:id', requireModulePermission('chartofaccounts'), async (req, res, next) => {
  try {
    const companyId = req.user!.companyId!
    const existing = await prisma.chartOfAccount.findFirst({ where: { id: req.params.id, companyId } })
    if (!existing) return res.status(404).json({ error: 'GL account not found' })
    if (existing.isSystem) return res.status(400).json({ error: 'System GL accounts cannot be deleted; deactivate instead' })
    const used = await prisma.gLVoucherLine.count({ where: { glAccountId: existing.id } })
    if (used > 0) return res.status(400).json({ error: 'This GL account has posted voucher entries; deactivate it instead of deleting' })
    await prisma.chartOfAccount.delete({ where: { id: existing.id } })
    await writeAudit({ req, moduleName: 'chartofaccounts', recordId: existing.id, action: 'DELETE', oldValue: JSON.stringify({ code: existing.code }) })
    res.json({ ok: true })
  } catch (err) { next(err) }
})

glRouter.get('/vouchers', requireModulePermission('glvouchers'), async (req, res, next) => {
  try {
    const companyId = req.user!.companyId!
    await ensureDefaultAccounts(companyId, req.user!.userId)
    const where: Prisma.GLVoucherWhereInput = { companyId }
    if (req.query.type) where.voucherType = String(req.query.type)
    if (req.query.status) where.status = String(req.query.status)
    if (req.query.from || req.query.to) {
      where.voucherDate = {}
      if (req.query.from) where.voucherDate.gte = voucherDateFrom(String(req.query.from))
      if (req.query.to) {
        const to = voucherDateFrom(String(req.query.to))
        to.setHours(23, 59, 59, 999)
        where.voucherDate.lte = to
      }
    }
    if (req.query.search) {
      const q = String(req.query.search)
      where.OR = [
        { voucherNo: { contains: q, mode: 'insensitive' } },
        { reference: { contains: q, mode: 'insensitive' } },
        { narration: { contains: q, mode: 'insensitive' } },
      ]
    }
    const page = Math.max(1, Number(req.query.page) || 1)
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 25))
    const [data, total] = await Promise.all([
      prisma.gLVoucher.findMany({
        where,
        include: { lines: { include: { glAccount: { select: { id: true, code: true, name: true, accountType: true } } }, orderBy: { lineNumber: 'asc' } } },
        orderBy: [{ voucherDate: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.gLVoucher.count({ where }),
    ])
    res.json({ data: await attachUserNames(data), total, pagination: { page, limit, total, pages: Math.ceil(total / limit) } })
  } catch (err) { next(err) }
})

glRouter.get('/vouchers/:id', requireModulePermission('glvouchers'), async (req, res, next) => {
  try {
    const voucher = await prisma.gLVoucher.findFirst({
      where: { id: req.params.id, companyId: req.user!.companyId },
      include: { lines: { include: { glAccount: { select: { id: true, code: true, name: true, accountType: true } } }, orderBy: { lineNumber: 'asc' } } },
    })
    if (!voucher) return res.status(404).json({ error: 'Voucher not found' })
    res.json({ data: await attachUserNames(voucher) })
  } catch (err) { next(err) }
})

async function resolveVoucherLinks(voucher: any): Promise<{ label: string; value: string }[]> {
  const links: { label: string; value: string }[] = []
  const safe = async (label: string, promise: Promise<{ name: string } | null>) => {
    try {
      const row = await promise
      if (row?.name) links.push({ label, value: row.name })
    } catch { /* optional link missing */ }
  }
  if (voucher.accountId) {
    await safe('Customer', prisma.account.findUnique({ where: { id: voucher.accountId }, select: { accountName: true } }).then(a => a && { name: a.accountName }))
  }
  if (voucher.employeeId) {
    await safe('Employee', prisma.user.findUnique({ where: { id: voucher.employeeId }, select: { firstName: true, lastName: true, userName: true } })
      .then(u => u && { name: [u.firstName, u.lastName].filter(Boolean).join(' ') || u.userName }))
  }
  if (voucher.productId) {
    await safe('Product', prisma.product.findUnique({ where: { id: voucher.productId }, select: { productName: true } }).then(p => p && { name: p.productName }))
  }
  if (voucher.vendorId) {
    await safe('Vendor', prisma.vendor.findUnique({ where: { id: voucher.vendorId }, select: { vendorName: true } }).then(v => v && { name: v.vendorName }))
  }
  return links
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function stdDate(value: any): string {
  if (!value) return '—'
  const d = new Date(value)
  if (isNaN(d.getTime())) return '—'
  return `${String(d.getDate()).padStart(2, '0')}-${MONTHS_SHORT[d.getMonth()]}-${d.getFullYear()}`
}

function stdDateTime(value: any): string {
  if (!value) return '—'
  const d = new Date(value)
  if (isNaN(d.getTime())) return '—'
  const h24 = d.getHours()
  const h12 = h24 % 12 || 12
  const ampm = h24 >= 12 ? 'PM' : 'AM'
  return `${stdDate(d)} ${h12}:${String(d.getMinutes()).padStart(2, '0')} ${ampm}`
}

const NUMBER_WORDS_ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
const NUMBER_WORDS_TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

function numberToWords(num: number): string {
  const n = Math.floor(Math.abs(num))
  if (n === 0) return 'Zero'
  const chunk = (v: number): string => {
    if (v < 20) return NUMBER_WORDS_ONES[v]
    if (v < 100) return NUMBER_WORDS_TENS[Math.floor(v / 10)] + (v % 10 ? ` ${NUMBER_WORDS_ONES[v % 10]}` : '')
    return NUMBER_WORDS_ONES[Math.floor(v / 100)] + ' Hundred' + (v % 100 ? ` ${chunk(v % 100)}` : '')
  }
  const scales = ['', ' Thousand', ' Million', ' Billion']
  const parts: string[] = []
  let remaining = n
  let scale = 0
  while (remaining > 0 && scale < scales.length) {
    const c = remaining % 1000
    if (c) parts.unshift(chunk(c) + scales[scale])
    remaining = Math.floor(remaining / 1000)
    scale++
  }
  return parts.join(' ')
}

function amountInWords(value: number): string {
  const whole = Math.floor(Math.abs(value))
  const cents = Math.round((Math.abs(value) - whole) * 100)
  return `${numberToWords(whole)}${cents ? ` and ${cents}/100` : ''} Only`
}

function renderVoucherDocument(opts: {
  voucher: any
  company: any
  template: any
  logoUrl: string | null
  links: { label: string; value: string }[]
  nameMap: Map<string, string>
}): string {
  const { voucher, company, template, logoUrl, links, nameMap } = opts
  const esc = escapeHtml
  const accent = /^#[0-9a-f]{6}$/i.test(template.accentColor || '') ? template.accentColor : '#1a1a2e'
  const fontChoices: Record<string, string> = {
    Arial: 'Arial, "Helvetica Neue", Helvetica, sans-serif',
    Georgia: 'Georgia, "Times New Roman", serif',
    Helvetica: 'Helvetica, Arial, sans-serif',
    Verdana: 'Verdana, Geneva, sans-serif',
  }
  const font = fontChoices[template.fontFamily || ''] || fontChoices.Arial
  const fmt = (v: any) => Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

  const totalDebit = money(voucher.lines.reduce((s: number, l: any) => s + Number(l.debit || 0), 0))
  const totalCredit = money(voucher.lines.reduce((s: number, l: any) => s + Number(l.credit || 0), 0))
  const difference = money(totalDebit - totalCredit)
  const balanced = Math.abs(difference) < 0.005
  const nameOf = (id: any) => (id ? nameMap.get(id) || '—' : '—')
  const createdByName = nameOf(voucher.createdBy)
  const updatedByName = nameOf(voucher.updatedBy)
  const postedByName = nameOf(voucher.postedBy)

  const companyAddress = [company?.addressStreet, [company?.addressCity, company?.addressState].filter(Boolean).join(', '), company?.addressCountry, company?.addressPostalCode]
    .filter(Boolean).map(esc).join('<br>')
  const logo = template.showLogo !== false && logoUrl ? `<img class="co-logo" src="${esc(logoUrl)}" alt="">` : ''
  const companyName = template.showCompanyName === false ? '' : `<div class="co-name">${esc(company?.name || 'BizForce CRM')}</div>`
  const headerText = template.headerText ? `<div class="co-note">${esc(template.headerText)}</div>` : ''
  const footerText = template.footerText || `Generated by BizForce CRM · ${new Date().toLocaleString()}`

  const linesHtml = voucher.lines.length
    ? voucher.lines.map((l: any, i: number) => {
        const isDebit = Number(l.debit || 0) > 0
        const isCredit = Number(l.credit || 0) > 0
        const tint = !balanced ? ' class="tint-red"' : ''
        return `<tr${tint}>
          <td class="c">${i + 1}</td>
          <td class="code">${esc(l.glAccount?.code || '—')}</td>
          <td>${esc(l.glAccount?.name || '—')}</td>
          <td>${esc(l.description || '—')}</td>
          <td class="num">${isDebit ? fmt(l.debit) : '—'}</td>
          <td class="num">${isCredit ? fmt(l.credit) : '—'}</td>
        </tr>`
      }).join('')
    : `<tr><td colspan="6" class="empty">No entries recorded on this voucher.</td></tr>`

  const narrationHtml = voucher.narration
    ? `<div class="notes"><span class="k">Narration</span><p>${esc(voucher.narration)}</p></div>`
    : ''
  const linksHtml = links.length
    ? `<div class="links"><b>Linked:</b> ${links.map(l => `${esc(l.label)}: ${esc(l.value)}`).join(' &nbsp;·&nbsp; ')}</div>`
    : ''

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(voucher.voucherNo)} · GL Voucher</title>
<style>
*{box-sizing:border-box}
body{font-family:${font};margin:0;padding:28px;background:#eef1f6;color:#1f2937;line-height:1.45}
.sheet{max-width:860px;margin:0 auto;background:#fff;border:1px solid #d7dee8;box-shadow:0 14px 40px rgba(23,32,51,.10);padding:34px 38px 30px}
.document-actions{position:sticky;top:0;z-index:20;display:flex;justify-content:flex-end;gap:8px;max-width:860px;margin:0 auto 16px;padding:10px;background:rgba(255,255,255,.96);border:1px solid #e5e7eb;border-radius:10px;box-shadow:0 4px 18px rgba(15,23,42,.08)}
.document-actions button{appearance:none;border:0;border-radius:7px;padding:9px 15px;background:${accent};color:#fff;font-size:13px;font-weight:600;font-family:${font};cursor:pointer}
.document-actions button.secondary{background:#fff;color:${accent};border:1px solid ${accent}}
.brandbar{display:flex;justify-content:space-between;align-items:flex-start;gap:18px;padding-bottom:14px;border-bottom:2px solid ${accent}}
.co-logo{display:block;max-width:150px;max-height:56px;object-fit:contain;margin-bottom:6px}
.co-name{font-size:20px;font-weight:800;color:#111827;letter-spacing:.01em;word-break:break-word}
.co-addr{font-size:11px;color:#4b5563;margin-top:3px}
.co-note{font-size:11px;color:#4b5563;margin-top:4px;white-space:pre-wrap}
.stamp{border:3px double;padding:6px 14px;font-size:12px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;white-space:nowrap}
.stamp.posted{border-color:#059669;color:#047857;background:#ecfdf5}
.stamp.draft{border-color:#b45309;color:#92400e;background:#fffbeb}
.titlebar{margin:18px 0 0;text-align:center}
.titlebox{display:inline-block;border:2px solid ${accent};padding:8px 34px;font-size:19px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:${accent};background:#fbfcfe}
.meta{width:100%;border-collapse:collapse;table-layout:fixed;margin-top:16px;border:1.5px solid #334155}
.meta td{border:1px solid #334155;padding:7px 10px;width:25%}
.meta .k{display:block;font-size:8.5px;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:#64748b;margin-bottom:2px}
.meta .v{font-size:12.5px;font-weight:700;color:#111827;word-break:break-word}
.audit{display:flex;flex-wrap:wrap;gap:4px 18px;margin-top:9px;font-size:10px;color:#64748b}
.audit b{color:#334155;font-weight:600}
.entries{width:100%;border-collapse:collapse;table-layout:fixed;margin-top:14px;border:1.5px solid #334155;font-size:12px}
.entries th{background:${accent};color:#fff;border:1px solid #334155;padding:8px 9px;font-size:9.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;text-align:left}
.entries td{border:1px solid #334155;padding:7px 9px;vertical-align:top;word-break:break-word;overflow-wrap:break-word}
.entries .c{text-align:center}
.entries .num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.entries th.num{text-align:right}
.entries .code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:700;color:${accent};white-space:normal;word-break:break-word;overflow-wrap:anywhere;font-size:11px;line-height:1.35}
.entries td.empty{text-align:center;color:#8a93a5;padding:20px}
.entries tr.tint-red td{background:#fef2f2}
.entries tfoot td{border:1px solid #334155;border-top:3px double #1f2937;font-weight:800;background:#f8fafc;padding:9px}
.entries tfoot .num{font-size:13px}
.words{border:1.5px solid #334155;border-top:0;padding:8px 10px;font-size:11.5px;display:flex;gap:8px;align-items:baseline}
.words .k{font-weight:800;letter-spacing:.06em;text-transform:uppercase;font-size:9px;color:#64748b;white-space:nowrap}
.balrow{border:1.5px solid #334155;border-top:0;padding:7px 10px;font-size:11px;font-weight:700}
.balrow.ok{color:#047857;background:#ecfdf5}
.balrow.bad{color:#b91c1c;background:#fef2f2}
.notes{margin-top:14px;border:1px solid #334155;padding:10px 12px;font-size:11.5px;background:#fbfcfe}
.notes .k{font-weight:800;letter-spacing:.06em;text-transform:uppercase;font-size:9px;color:#64748b}
.notes p{margin:3px 0 0;color:#334155;white-space:pre-wrap}
.links{margin-top:8px;font-size:10.5px;color:#475569}
.signatures{display:flex;justify-content:space-between;gap:36px;margin-top:46px}
.sig{flex:1;text-align:center}
.sig .line{border-top:1px solid #334155;margin-bottom:5px;padding-top:4px;font-size:10px;color:#334155;font-weight:700}
.sig small{display:block;font-size:9px;color:#8a93a5;margin-top:2px}
.footer{margin-top:28px;border-top:1px solid #d7dee8;padding-top:9px;font-size:9.5px;color:#8a93a5;display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px}
@media print{
@page{size:A4;margin:10mm}
*{-webkit-print-color-adjust:exact;print-color-adjust:exact}
html,body{width:auto;height:auto;overflow:visible}
body{margin:0;padding:0;background:#fff;font-size:11.5px;line-height:1.4}
.sheet{max-width:none;margin:0;border:0;box-shadow:none;padding:0;overflow:visible}
.document-actions{display:none!important}
.brandbar,.titlebar,.meta,.audit{page-break-inside:avoid;break-inside:avoid}
.co-logo{max-width:34mm;max-height:12mm;width:auto;height:auto}
.co-name{font-size:16px}
.titlebox{font-size:16px;padding:5mm 24px}
.stamp{padding:3mm 8px;font-size:10px}
.meta,.entries,.words,.balrow,.notes{border-width:1.2px}
.meta td,.entries th,.entries td{border-width:1px}
.meta td{padding:2mm 3mm}
.meta .v{font-size:11px}
.entries{font-size:10.5px}
.entries th{padding:2mm 1.6mm;font-size:8.5px}
.entries td{padding:1.6mm 1.6mm}
.entries tfoot td{padding:2mm 1.6mm;border-top-width:3.5px}
.entries tfoot .num{font-size:11px}
.entries thead{display:table-header-group}
.entries tr{page-break-inside:avoid;break-inside:avoid}
.words,.balrow,.notes,.links,.signatures,.footer{page-break-inside:avoid;break-inside:avoid}
.words{font-size:10.5px}.balrow{font-size:10px}
.signatures{margin-top:12mm}
.footer{margin-top:8mm;padding-top:3mm;font-size:8.5px}
}
</style></head>
<body>
<div class="document-actions" aria-label="Document actions">
  <button type="button" class="secondary" onclick="window.print()">Print</button>
  <button type="button" onclick="window.print()">Save as PDF</button>
</div>
<div class="sheet">
  <div class="brandbar">
    <div>${logo}${companyName}${companyAddress ? `<div class="co-addr">${companyAddress}</div>` : ''}${headerText}</div>
    <div class="stamp ${voucher.status === 'POSTED' ? 'posted' : 'draft'}">${esc(voucher.status)}</div>
  </div>

  <div class="titlebar"><div class="titlebox">GL ${esc(voucher.voucherType)} Voucher</div></div>

  <table class="meta">
    <tr>
      <td><span class="k">Voucher No.</span><span class="v">${esc(voucher.voucherNo)}</span></td>
      <td><span class="k">Voucher Date</span><span class="v">${esc(stdDate(voucher.voucherDate))}</span></td>
      <td><span class="k">Reference</span><span class="v">${esc(voucher.reference || '—')}</span></td>
      <td><span class="k">Voucher Type</span><span class="v">${esc(voucher.voucherType)}</span></td>
    </tr>
  </table>

  <div class="audit">
    <span>Created: <b>${esc(stdDateTime(voucher.createdAt))}</b> by <b>${esc(createdByName)}</b></span>
    <span>Last Modified: <b>${esc(stdDateTime(voucher.updatedAt))}</b> by <b>${esc(updatedByName)}</b></span>
    ${voucher.status === 'POSTED' ? `<span>Posted: <b>${esc(stdDateTime(voucher.postedAt))}</b> by <b>${esc(postedByName)}</b></span>` : ''}
  </div>

  <table class="entries">
    <colgroup><col style="width:32px"><col style="width:96px"><col style="width:26%"><col><col style="width:14%"><col style="width:14%"></colgroup>
    <thead><tr><th class="c">#</th><th>Code</th><th>Account Name</th><th>Description</th><th class="num">Debit</th><th class="num">Credit</th></tr></thead>
    <tbody>${linesHtml}</tbody>
    <tfoot>
      <tr><td colspan="4" class="c">TOTAL</td><td class="num">${fmt(totalDebit)}</td><td class="num">${fmt(totalCredit)}</td></tr>
    </tfoot>
  </table>

  <div class="words"><span class="k">Amount in Words</span><span>${esc(amountInWords(totalDebit))}</span></div>
  <div class="balrow ${balanced ? 'ok' : 'bad'}">${balanced ? 'Balance Check: Debit equals Credit ✓ (Difference 0.00)' : `Balance Check: UNBALANCED — Difference ${fmt(difference)}`}</div>

  ${narrationHtml}
  ${linksHtml}

  <div class="signatures">
    <div class="sig"><div class="line">Prepared By</div><small>${esc(createdByName)}</small></div>
    <div class="sig"><div class="line">Checked By</div><small>Name, Signature &amp; Date</small></div>
    <div class="sig"><div class="line">Approved By</div><small>Name, Signature &amp; Date</small></div>
  </div>

  <div class="footer"><span>${esc(footerText)}</span><span>${esc(voucher.voucherNo)}</span></div>
</div>
</body></html>`
}

glRouter.get('/vouchers/:id/pdf', requireModulePermission('glvouchers'), async (req, res, next) => {
  try {
    const companyId = req.user!.companyId
    const voucher = await prisma.gLVoucher.findFirst({
      where: { id: req.params.id, companyId },
      include: { lines: { include: { glAccount: true }, orderBy: { lineNumber: 'asc' } } },
    })
    if (!voucher) return res.status(404).json({ error: 'Voucher not found' })
    const [company, template, links, nameMap] = await Promise.all([
      companyId ? prisma.company.findUnique({ where: { id: companyId } }) : null,
      getOrgSetting(companyId, 'documentTemplate', {}),
      resolveVoucherLinks(voucher),
      userNamesMap([voucher.createdBy, voucher.updatedBy, voucher.postedBy]),
    ])
    const logoUrl = await resolveReportLogo(company?.logo)
    const html = renderVoucherDocument({ voucher, company, template, logoUrl, links, nameMap })
    res.setHeader('Content-Type', 'text/html')
    if (wantsPdf(req)) return sendPdfResponse(res, await htmlToPdf(html), `${voucher.voucherNo || 'gl-voucher'}.pdf`)
    res.setHeader('Content-Disposition', `inline; filename="${voucher.voucherNo || 'gl-voucher'}.html"`)
    res.send(html)
  } catch (err) { next(err) }
})

glRouter.post('/vouchers/:id/unlock', requireModulePermission('glvouchers'), async (req, res, next) => {
  try {
    const companyId = req.user!.companyId
    const existing = await prisma.gLVoucher.findFirst({ where: { id: req.params.id, companyId } })
    if (!existing) return res.status(404).json({ error: 'Voucher not found' })
    if (existing.sourceInvoiceId) return res.status(400).json({ error: `Voucher ${existing.voucherNo} was generated automatically from invoice ${existing.reference || ''} — revert the invoice to draft to modify it` })
    if (existing.status !== 'POSTED') return res.status(400).json({ error: 'Only posted vouchers can be unlocked' })
    const voucher = await prisma.gLVoucher.update({
      where: { id: existing.id },
      data: { status: 'DRAFT', postedAt: null, postedBy: null, updatedBy: req.user!.userId },
      include: { lines: { include: { glAccount: { select: { id: true, code: true, name: true, accountType: true } } }, orderBy: { lineNumber: 'asc' } } },
    })
    await writeAudit({
      req,
      moduleName: 'glvouchers',
      recordId: voucher.id,
      action: 'UPDATE',
      fieldName: 'status',
      oldValue: 'POSTED',
      newValue: 'DRAFT (unlocked for modification)',
    })
    res.json({ data: await attachUserNames(voucher) })
  } catch (err) { next(err) }
})

glRouter.post('/vouchers', requireModulePermission('glvouchers'), async (req, res, next) => {
  try {
    const companyId = req.user!.companyId!
    const voucherType = String(req.body.voucherType || 'JOURNAL').toUpperCase()
    if (!VOUCHER_TYPES.includes(voucherType as any)) return res.status(400).json({ error: 'Invalid voucher type' })
    const status = req.body.status === 'POSTED' ? 'POSTED' : 'DRAFT'
    const { lines, totalDebit, totalCredit } = await parseLines(req.body.lines, companyId)
    if (status === 'POSTED' && Math.abs(totalDebit - totalCredit) > 0.005) {
      return res.status(400).json({ error: `Voucher must balance: total debit ${totalDebit.toFixed(2)} vs total credit ${totalCredit.toFixed(2)}` })
    }
    const voucherNo = String(req.body.voucherNo || '').trim() || await nextVoucherNo(companyId, voucherType)
    const duplicate = await prisma.gLVoucher.findUnique({ where: { companyId_voucherNo: { companyId, voucherNo } } })
    if (duplicate) return res.status(409).json({ error: `Voucher number "${voucherNo}" already exists` })
    const user = req.user!
    const voucher = await prisma.gLVoucher.create({
      data: {
        voucherNo, voucherType,
        voucherDate: voucherDateFrom(req.body.voucherDate),
        reference: req.body.reference ? String(req.body.reference).slice(0, 200) : null,
        narration: req.body.narration ? String(req.body.narration) : null,
        status,
        totalDebit, totalCredit,
        accountId: req.body.accountId ? String(req.body.accountId).slice(0, 100) : null,
        contactId: req.body.contactId ? String(req.body.contactId).slice(0, 100) : null,
        productId: req.body.productId ? String(req.body.productId).slice(0, 100) : null,
        vendorId: req.body.vendorId ? String(req.body.vendorId).slice(0, 100) : null,
        employeeId: req.body.employeeId ? String(req.body.employeeId).slice(0, 100) : null,
        postedAt: status === 'POSTED' ? new Date() : null,
        postedBy: status === 'POSTED' ? user.userId : null,
        companyId,
        createdBy: user.userId,
        updatedBy: user.userId,
        lines: { create: lines.map(l => ({ ...l, companyId })) },
      },
      include: { lines: { include: { glAccount: { select: { id: true, code: true, name: true, accountType: true } } }, orderBy: { lineNumber: 'asc' } } },
    })
    await writeAudit({ req, moduleName: 'glvouchers', recordId: voucher.id, action: 'CREATE', newValue: JSON.stringify({ voucherNo, voucherType, status }) })
    res.status(201).json({ data: await attachUserNames(voucher) })
  } catch (err) { next(err) }
})

glRouter.put('/vouchers/:id', requireModulePermission('glvouchers'), async (req, res, next) => {
  try {
    const companyId = req.user!.companyId!
    const existing = await prisma.gLVoucher.findFirst({ where: { id: req.params.id, companyId } })
    if (!existing) return res.status(404).json({ error: 'Voucher not found' })
    if (existing.sourceInvoiceId) return res.status(400).json({ error: `Voucher ${existing.voucherNo} was generated automatically from invoice ${existing.reference || ''} — modify the invoice instead; its voucher is updated with it` })
    if (existing.status === 'POSTED') return res.status(400).json({ error: 'Posted vouchers are immutable; create a reversing voucher instead' })
    const voucherType = String(req.body.voucherType || existing.voucherType).toUpperCase()
    if (!VOUCHER_TYPES.includes(voucherType as any)) return res.status(400).json({ error: 'Invalid voucher type' })
    const { lines, totalDebit, totalCredit } = await parseLines(req.body.lines, companyId)
    const status = req.body.status === 'POSTED' ? 'POSTED' : 'DRAFT'
    if (status === 'POSTED' && Math.abs(totalDebit - totalCredit) > 0.005) {
      return res.status(400).json({ error: `Voucher must balance: total debit ${totalDebit.toFixed(2)} vs total credit ${totalCredit.toFixed(2)}` })
    }
    const voucherNo = String(req.body.voucherNo || '').trim() || existing.voucherNo
    if (voucherNo !== existing.voucherNo) {
      const duplicate = await prisma.gLVoucher.findUnique({ where: { companyId_voucherNo: { companyId, voucherNo } } })
      if (duplicate) return res.status(409).json({ error: `Voucher number "${voucherNo}" already exists` })
    }
    const voucher = await prisma.$transaction(async tx => {
      await tx.gLVoucherLine.deleteMany({ where: { voucherId: existing.id } })
      return tx.gLVoucher.update({
        where: { id: existing.id },
        data: {
          voucherNo, voucherType,
          voucherDate: req.body.voucherDate ? voucherDateFrom(req.body.voucherDate) : undefined,
          reference: req.body.reference !== undefined ? (req.body.reference ? String(req.body.reference).slice(0, 200) : null) : undefined,
          narration: req.body.narration !== undefined ? (req.body.narration ? String(req.body.narration) : null) : undefined,
          status,
          totalDebit, totalCredit,
          accountId: req.body.accountId !== undefined ? (req.body.accountId ? String(req.body.accountId).slice(0, 100) : null) : undefined,
          contactId: req.body.contactId !== undefined ? (req.body.contactId ? String(req.body.contactId).slice(0, 100) : null) : undefined,
          productId: req.body.productId !== undefined ? (req.body.productId ? String(req.body.productId).slice(0, 100) : null) : undefined,
          vendorId: req.body.vendorId !== undefined ? (req.body.vendorId ? String(req.body.vendorId).slice(0, 100) : null) : undefined,
          employeeId: req.body.employeeId !== undefined ? (req.body.employeeId ? String(req.body.employeeId).slice(0, 100) : null) : undefined,
          postedAt: status === 'POSTED' ? new Date() : null,
          postedBy: status === 'POSTED' ? req.user!.userId : null,
          updatedBy: req.user!.userId,
          lines: { create: lines.map(l => ({ ...l, companyId })) },
        },
        include: { lines: { include: { glAccount: { select: { id: true, code: true, name: true, accountType: true } } }, orderBy: { lineNumber: 'asc' } } },
      })
    })
    await writeAudit({ req, moduleName: 'glvouchers', recordId: voucher.id, action: 'UPDATE', newValue: JSON.stringify({ voucherNo, status }) })
    res.json({ data: await attachUserNames(voucher) })
  } catch (err) { next(err) }
})

glRouter.post('/vouchers/:id/post', requireModulePermission('glvouchers'), async (req, res, next) => {
  try {
    const companyId = req.user!.companyId!
    const existing = await prisma.gLVoucher.findFirst({
      where: { id: req.params.id, companyId },
      include: { lines: true },
    })
    if (!existing) return res.status(404).json({ error: 'Voucher not found' })
    if (existing.sourceInvoiceId) return res.status(400).json({ error: `Voucher ${existing.voucherNo} belongs to invoice ${existing.reference || ''} — post it from the invoice page` })
    if (existing.status === 'POSTED') return res.json({ data: existing })
    const totalDebit = money(existing.lines.reduce((s, l) => s + Number(l.debit || 0), 0))
    const totalCredit = money(existing.lines.reduce((s, l) => s + Number(l.credit || 0), 0))
    if (Math.abs(totalDebit - totalCredit) > 0.005) {
      return res.status(400).json({ error: `Voucher must balance before posting: debit ${totalDebit.toFixed(2)} vs credit ${totalCredit.toFixed(2)}` })
    }
    const voucher = await prisma.gLVoucher.update({
      where: { id: existing.id },
      data: { status: 'POSTED', totalDebit, totalCredit, postedAt: new Date(), postedBy: req.user!.userId, updatedBy: req.user!.userId },
      include: { lines: { include: { glAccount: { select: { id: true, code: true, name: true, accountType: true } } }, orderBy: { lineNumber: 'asc' } } },
    })
    await writeAudit({ req, moduleName: 'glvouchers', recordId: voucher.id, action: 'UPDATE', fieldName: 'status', newValue: 'POSTED' })
    res.json({ data: await attachUserNames(voucher) })
  } catch (err) { next(err) }
})

glRouter.delete('/vouchers/:id', requireModulePermission('glvouchers'), async (req, res, next) => {
  try {
    const companyId = req.user!.companyId!
    const existing = await prisma.gLVoucher.findFirst({ where: { id: req.params.id, companyId } })
    if (!existing) return res.status(404).json({ error: 'Voucher not found' })
    if (existing.sourceInvoiceId) return res.status(400).json({ error: `Voucher ${existing.voucherNo} was generated from invoice ${existing.reference || ''} — delete the invoice instead (its voucher is removed with it)` })
    if (existing.status === 'POSTED') return res.status(400).json({ error: 'Posted vouchers cannot be deleted; create a reversing voucher instead' })
    await prisma.gLVoucher.delete({ where: { id: existing.id } })
    await writeAudit({ req, moduleName: 'glvouchers', recordId: existing.id, action: 'DELETE', oldValue: JSON.stringify({ voucherNo: existing.voucherNo }) })
    res.json({ ok: true })
  } catch (err) { next(err) }
})

glRouter.get('/report', requireModulePermission('glvouchers'), async (req, res, next) => {
  try {
    const companyId = req.user!.companyId!
    await ensureDefaultAccounts(companyId, req.user!.userId)
    const accounts = await prisma.chartOfAccount.findMany({ where: { companyId }, orderBy: [{ code: 'asc' }] })
    const voucherWhere: Prisma.GLVoucherWhereInput = { status: 'POSTED' }
    if (req.query.from || req.query.to) {
      voucherWhere.voucherDate = {}
      if (req.query.from) voucherWhere.voucherDate.gte = voucherDateFrom(String(req.query.from))
      if (req.query.to) {
        const to = voucherDateFrom(String(req.query.to))
        to.setHours(23, 59, 59, 999)
        voucherWhere.voucherDate.lte = to
      }
    }
    const lines = await prisma.gLVoucherLine.findMany({
      where: { companyId, voucher: voucherWhere },
      include: { voucher: { select: { voucherNo: true, voucherDate: true, voucherType: true, narration: true } }, glAccount: { select: { code: true, name: true } } },
      orderBy: [{ voucher: { voucherDate: 'asc' } }, { lineNumber: 'asc' }],
    })
    const byAccount = new Map<string, { debit: number; credit: number; entries: any[] }>()
    for (const line of lines) {
      const entry = byAccount.get(line.glAccountId) || { debit: 0, credit: 0, entries: [] }
      entry.debit = money(entry.debit + Number(line.debit || 0))
      entry.credit = money(entry.credit + Number(line.credit || 0))
      entry.entries.push({
        id: line.id,
        voucherId: line.voucherId,
        voucherNo: line.voucher.voucherNo,
        voucherDate: line.voucher.voucherDate,
        voucherType: line.voucher.voucherType,
        narration: line.voucher.narration,
        description: line.description,
        debit: money(line.debit),
        credit: money(line.credit),
        accountId: line.accountId,
        productId: line.productId,
      })
      byAccount.set(line.glAccountId, entry)
    }
    const trialBalance = accounts.map(a => {
      const agg = byAccount.get(a.id) || { debit: 0, credit: 0, entries: [] }
      const balance = a.normalBalance === 'DEBIT' ? money(agg.debit - agg.credit) : money(agg.credit - agg.debit)
      return {
        id: a.id, code: a.code, name: a.name, accountType: a.accountType,
        normalBalance: a.normalBalance, debit: agg.debit, credit: agg.credit, balance,
        entryCount: agg.entries.length,
      }
    })
    const byType = VOUCHER_TYPES.map(type => {
      const vouchers = lines.filter(l => l.voucher.voucherType === type)
      return {
        type,
        voucherCount: new Set(vouchers.map(l => l.voucherId)).size,
        debit: money(vouchers.reduce((s, l) => s + Number(l.debit || 0), 0)),
        credit: money(vouchers.reduce((s, l) => s + Number(l.credit || 0), 0)),
      }
    })
    const selectedAccountId = req.query.accountId ? String(req.query.accountId) : null
    const ledger = selectedAccountId ? (byAccount.get(selectedAccountId)?.entries || []) : []
    res.json({
      trialBalance,
      byType,
      ledger,
      totals: {
        debit: money(trialBalance.reduce((s, a) => s + a.debit, 0)),
        credit: money(trialBalance.reduce((s, a) => s + a.credit, 0)),
      },
    })
  } catch (err) { next(err) }
})

function renderGlTableDocument(opts: {
  title: string
  subtitle: string
  columnLabels: string[]
  alignRight: number[]
  rows: { cells: string[]; danger?: boolean }[]
  summaryRows: { label: string; value: string; danger?: boolean; ok?: boolean }[]
  company: any
  template: any
  logoUrl: string | null
  fileName: string
}): string {
  const esc = escapeHtml
  const accent = /^#[0-9a-f]{6}$/i.test(opts.template.accentColor || '') ? opts.template.accentColor : '#1a1a2e'
  const fontChoices: Record<string, string> = {
    Arial: 'Arial, "Helvetica Neue", Helvetica, sans-serif',
    Georgia: 'Georgia, "Times New Roman", serif',
    Helvetica: 'Helvetica, Arial, sans-serif',
    Verdana: 'Verdana, Geneva, sans-serif',
  }
  const font = fontChoices[opts.template.fontFamily || ''] || fontChoices.Arial
  const companyAddress = [opts.company?.addressStreet, [opts.company?.addressCity, opts.company?.addressState].filter(Boolean).join(', '), opts.company?.addressCountry, opts.company?.addressPostalCode]
    .filter(Boolean).map(esc).join('<br>')
  const logo = opts.template.showLogo !== false && opts.logoUrl ? `<img class="co-logo" src="${esc(opts.logoUrl)}" alt="">` : ''
  const companyName = opts.template.showCompanyName === false ? '' : `<div class="co-name">${esc(opts.company?.name || 'BizForce CRM')}</div>`
  const headerText = opts.template.headerText ? `<div class="co-note">${esc(opts.template.headerText)}</div>` : ''
  const footerText = opts.template.footerText || `Generated by BizForce CRM · ${new Date().toLocaleString()}`
  const th = opts.columnLabels.map((l, i) => `<th${opts.alignRight.includes(i) ? ' class="num"' : ''}>${esc(l)}</th>`).join('')
  const body = opts.rows.length
    ? opts.rows.map(r => `<tr${r.danger ? ' class="tint-red"' : ''}>${r.cells.map((c, i) => `<td${opts.alignRight.includes(i) ? ' class="num"' : ''}>${c}</td>`).join('')}</tr>`).join('')
    : `<tr><td colspan="${opts.columnLabels.length}" class="empty">No records to display.</td></tr>`
  const summary = opts.summaryRows.map(s => `<tr class="${s.danger ? 'bal-bad' : s.ok ? 'bal-ok' : ''}"><td>${esc(s.label)}</td><td class="num">${esc(s.value)}</td></tr>`).join('')
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(opts.fileName)} · ${esc(opts.title)}</title>
<style>
*{box-sizing:border-box}
body{font-family:${font};margin:0;padding:28px;background:#eef1f6;color:#1e2633;line-height:1.5}
.sheet{max-width:920px;margin:0 auto;background:#fff;border:1px solid #e3e8f0;border-radius:18px;padding:0 40px 40px;box-shadow:0 18px 50px rgba(23,32,51,.12);overflow:hidden}
.document-actions{position:sticky;top:0;z-index:20;display:flex;justify-content:flex-end;gap:8px;max-width:920px;margin:0 auto 16px;padding:10px;background:rgba(255,255,255,.96);border:1px solid #e5e7eb;border-radius:10px;box-shadow:0 4px 18px rgba(15,23,42,.08)}
.document-actions button{appearance:none;border:0;border-radius:7px;padding:9px 15px;background:${accent};color:#fff;font-size:13px;font-weight:600;font-family:${font};cursor:pointer}
.document-actions button.secondary{background:#fff;color:${accent};border:1px solid ${accent}}
.head{display:flex;flex-wrap:wrap;justify-content:space-between;gap:24px;margin:0 -40px;padding:30px 40px 22px;border-top:7px solid ${accent};border-bottom:1px solid #e7ebf1;background:linear-gradient(135deg,#ffffff 0%,#f6f8fc 100%)}
.co-logo{display:block;max-width:170px;max-height:64px;object-fit:contain;margin-bottom:8px}
.co-name{font-size:21px;font-weight:800;color:#172033;letter-spacing:-.02em;word-break:break-word}
.co-addr{font-size:11.5px;color:#667;margin-top:4px}
.co-note{font-size:11.5px;color:#667;white-space:pre-wrap;margin-top:6px}
.doc-title{text-align:right}
.doc-title h1{margin:0;font-size:23px;font-weight:800;letter-spacing:.05em;color:${accent};text-transform:uppercase}
.doc-sub{font-size:12.5px;color:#445;margin-top:3px}
table.doc{width:100%;border-collapse:collapse;margin-top:24px;font-size:12.5px}
table.doc th{background:${accent};color:#fff;padding:11px 10px;text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:.07em}
table.doc th:first-child{border-radius:8px 0 0 0}
table.doc th:last-child{border-radius:0 8px 0 0}
table.doc td{padding:9px 10px;border-bottom:1px solid #edf0f5;vertical-align:top}
table.doc td.empty{text-align:center;color:#8a93a5;padding:22px}
table.doc tr.tint-red td{background:#fef2f2}
.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.totals{width:360px;margin:14px 0 0 auto;border-collapse:collapse;font-size:12.5px}
.totals td{padding:9px 10px;border-bottom:1px solid #edf0f5}
.totals td:first-child{color:#5b6478;font-weight:600}
.totals .num{font-weight:700}
.totals tr.bal-ok td{background:#ecfdf5;color:#065f46;font-weight:700;border-bottom:0;border-radius:8px 0 0 8px}
.totals tr.bal-bad td{background:#fef2f2;color:#b91c1c;font-weight:800;border-bottom:0;border-radius:8px 0 0 8px}
.totals tr.bal-ok td:last-child,.totals tr.bal-bad td:last-child{border-radius:0 8px 8px 0}
.footer{margin-top:32px;border-top:2px solid ${accent};padding-top:12px;font-size:10.5px;color:#758095}
@media print{
@page{size:A4;margin:10mm}
*{-webkit-print-color-adjust:exact;print-color-adjust:exact}
html,body{width:auto;height:auto;overflow:visible}
body{margin:0;padding:0;background:#fff;font-size:11.5px;line-height:1.4}
.sheet{max-width:none;margin:0;border:0;border-radius:0;box-shadow:none;padding:0;overflow:visible}
.document-actions{display:none!important}
.head{margin:0 0 5mm;padding:5mm 5mm 4mm;border-top-width:2mm;page-break-inside:avoid;break-inside:avoid}
.co-logo{max-width:38mm;max-height:13mm;width:auto;height:auto}
.co-name{font-size:17px}.doc-title h1{font-size:19px}
.info-grid,.card,.signatures,.totals,.footer,.badge{page-break-inside:avoid;break-inside:avoid}
.lines-table,table.doc{width:100%!important}
.lines-table thead,table.doc thead{display:table-header-group}
.lines-table th,table.doc th{padding:2mm 1.5mm;font-size:9px}
.lines-table td,table.doc td{padding:1.8mm 1.5mm;font-size:10.5px}
.lines-table tr,table.doc tr{page-break-inside:avoid;break-inside:avoid}
.totals{width:84mm;margin:4mm 0 0 auto}
.totals td{padding:2mm 3mm;font-size:11px}
.totals tr.total-row td,.totals tr.bal-ok td,.totals tr.bal-bad td{padding-top:2.5mm;padding-bottom:2.5mm}
.signatures{margin-top:10mm}
.footer{margin-top:6mm;padding-top:3mm;font-size:9px}
}
</style></head>
<body>
<div class="document-actions" aria-label="Document actions">
  <button type="button" class="secondary" onclick="window.print()">Print</button>
  <button type="button" onclick="window.print()">Save as PDF</button>
</div>
<div class="sheet">
  <div class="head">
    <div>${logo}${companyName}${companyAddress ? `<div class="co-addr">${companyAddress}</div>` : ''}${headerText}</div>
    <div class="doc-title"><h1>${esc(opts.title)}</h1><div class="doc-sub">${esc(opts.subtitle)}</div></div>
  </div>
  <table class="doc"><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table>
  <table class="totals">${summary}</table>
  <div class="footer">${esc(footerText)}</div>
</div>
</body></html>`
}

async function trialBalanceFor(companyId: string, from?: string, to?: string) {
  const accounts = await prisma.chartOfAccount.findMany({ where: { companyId }, orderBy: [{ code: 'asc' }] })
  const voucherWhere: Prisma.GLVoucherWhereInput = { status: 'POSTED' }
  if (from || to) {
    voucherWhere.voucherDate = {}
    if (from) voucherWhere.voucherDate.gte = voucherDateFrom(from)
    if (to) {
      const toDate = voucherDateFrom(to)
      toDate.setHours(23, 59, 59, 999)
      voucherWhere.voucherDate.lte = toDate
    }
  }
  const lines = await prisma.gLVoucherLine.findMany({
    where: { companyId, voucher: voucherWhere },
    select: { glAccountId: true, debit: true, credit: true },
  })
  const agg = new Map<string, { debit: number; credit: number }>()
  for (const line of lines) {
    const entry = agg.get(line.glAccountId) || { debit: 0, credit: 0 }
    entry.debit = money(entry.debit + Number(line.debit || 0))
    entry.credit = money(entry.credit + Number(line.credit || 0))
    agg.set(line.glAccountId, entry)
  }
  const rows = accounts
    .map(a => {
      const e = agg.get(a.id) || { debit: 0, credit: 0 }
      const balance = a.normalBalance === 'DEBIT' ? money(e.debit - e.credit) : money(e.credit - e.debit)
      return { ...a, debit: e.debit, credit: e.credit, balance }
    })
    .filter(a => a.debit !== 0 || a.credit !== 0 || a.balance !== 0)
  const totalDebit = money(rows.reduce((s, a) => s + a.debit, 0))
  const totalCredit = money(rows.reduce((s, a) => s + a.credit, 0))
  return { rows, totalDebit, totalCredit, difference: money(totalDebit - totalCredit) }
}

function dateRangeLabel(from?: string, to?: string): string {
  const f = from ? new Date(voucherDateFrom(from)).toLocaleDateString() : ''
  const t = to ? new Date(voucherDateFrom(to)).toLocaleDateString() : ''
  if (f && t) return `For the period ${f} to ${t}`
  if (f) return `From ${f} onwards`
  if (t) return `Up to ${t}`
  return 'All posted entries to date'
}

glRouter.get('/accounts/pdf', requireModulePermission('chartofaccounts'), async (req, res, next) => {
  try {
    const companyId = req.user!.companyId!
    await ensureDefaultAccounts(companyId, req.user!.userId)
    const [accounts, company, template, logoUrl] = await Promise.all([
      prisma.chartOfAccount.findMany({ where: { companyId }, orderBy: [{ code: 'asc' }] }),
      companyId ? prisma.company.findUnique({ where: { id: companyId } }) : null,
      getOrgSetting(companyId, 'documentTemplate', {}),
      companyId ? prisma.company.findUnique({ where: { id: companyId } }).then(c => resolveReportLogo(c?.logo)) : Promise.resolve(null),
    ])
    const html = renderGlTableDocument({
      title: 'Chart of Accounts',
      subtitle: `${accounts.length} accounts · as of ${new Date().toLocaleDateString()}`,
      columnLabels: ['Code', 'Account Name', 'Type', 'Sub-Type', 'Normal Balance', 'Status'],
      alignRight: [],
      rows: accounts.map(a => ({
        cells: [
          `<b>${escapeHtml(a.code)}</b>`,
          escapeHtml(a.name),
          escapeHtml(a.accountType),
          escapeHtml(a.subType || '—'),
          escapeHtml(a.normalBalance || '—'),
          a.isActive ? '<span style="color:#059669;font-weight:700">Active</span>' : '<span style="color:#b91c1c;font-weight:700">Inactive</span>',
        ],
      })),
      summaryRows: [
        { label: 'Total Accounts', value: String(accounts.length) },
        { label: 'Active Accounts', value: String(accounts.filter(a => a.isActive).length), ok: true },
      ],
      company, template, logoUrl,
      fileName: 'chart-of-accounts',
    })
    res.setHeader('Content-Type', 'text/html')
    if (wantsPdf(req)) return sendPdfResponse(res, await htmlToPdf(html), 'chart-of-accounts.pdf')
    res.setHeader('Content-Disposition', 'inline; filename="chart-of-accounts.html"')
    res.send(html)
  } catch (err) { next(err) }
})

glRouter.get('/report/pdf', requireModulePermission('glvouchers'), async (req, res, next) => {
  try {
    const companyId = req.user!.companyId!
    await ensureDefaultAccounts(companyId, req.user!.userId)
    const from = req.query.from ? String(req.query.from) : undefined
    const to = req.query.to ? String(req.query.to) : undefined
    const [tb, company, template, logoUrl] = await Promise.all([
      trialBalanceFor(companyId, from, to),
      companyId ? prisma.company.findUnique({ where: { id: companyId } }) : null,
      getOrgSetting(companyId, 'documentTemplate', {}),
      companyId ? prisma.company.findUnique({ where: { id: companyId } }).then(c => resolveReportLogo(c?.logo)) : Promise.resolve(null),
    ])
    const fmt = (v: any) => Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    const html = renderGlTableDocument({
      title: 'Trial Balance',
      subtitle: dateRangeLabel(from, to),
      columnLabels: ['Code', 'Account Name', 'Type', 'Debit', 'Credit', 'Balance'],
      alignRight: [3, 4, 5],
      rows: tb.rows.map(a => ({
        cells: [
          `<b>${escapeHtml(a.code)}</b>`,
          escapeHtml(a.name),
          escapeHtml(a.accountType),
          fmt(a.debit),
          fmt(a.credit),
          fmt(a.balance),
        ],
      })),
      summaryRows: [
        { label: 'Total Debit', value: fmt(tb.totalDebit) },
        { label: 'Total Credit', value: fmt(tb.totalCredit) },
        tb.difference === 0
          ? { label: 'Balance Check', value: `Balanced ✓ (Difference ${fmt(tb.difference)})`, ok: true }
          : { label: 'Balance Check', value: `UNBALANCED — Difference ${fmt(tb.difference)}`, danger: true },
      ],
      company, template, logoUrl,
      fileName: 'trial-balance',
    })
    res.setHeader('Content-Type', 'text/html')
    if (wantsPdf(req)) return sendPdfResponse(res, await htmlToPdf(html), 'trial-balance.pdf')
    res.setHeader('Content-Disposition', 'inline; filename="trial-balance.html"')
    res.send(html)
  } catch (err) { next(err) }
})

glRouter.get('/receivables', requireModulePermission('glvouchers'), async (req, res, next) => {
  try {
    const companyId = req.user!.companyId!
    const invoices = await prisma.invoice.findMany({
      where: { companyId, isActive: true },
      select: { accountId: true, grandTotal: true, paidAmount: true },
    })
    const agg = new Map<string, { invoiced: number; received: number; count: number }>()
    for (const inv of invoices) {
      const key = inv.accountId || '__none__'
      const entry = agg.get(key) || { invoiced: 0, received: 0, count: 0 }
      entry.invoiced = money(entry.invoiced + Number(inv.grandTotal || 0))
      entry.received = money(entry.received + Number(inv.paidAmount || 0))
      entry.count += 1
      agg.set(key, entry)
    }
    const ids = [...agg.keys()].filter(k => k !== '__none__')
    const accounts = ids.length
      ? await prisma.account.findMany({ where: { id: { in: ids } }, select: { id: true, accountName: true } })
      : []
    const nameMap = new Map(accounts.map(a => [a.id, a.accountName]))
    nameMap.set('__none__', 'Unassigned (no customer)')
    const rows = ids.concat(agg.has('__none__') ? ['__none__'] : [])
      .map(id => {
        const entry = agg.get(id)!
        return {
          accountId: id === '__none__' ? null : id,
          accountName: nameMap.get(id) || 'Unknown customer',
          invoiceCount: entry.count,
          invoiced: entry.invoiced,
          received: entry.received,
          outstanding: money(entry.invoiced - entry.received),
        }
      })
      .filter(r => r.invoiced !== 0 || r.outstanding !== 0)
      .sort((a, b) => b.outstanding - a.outstanding)
    const totals = {
      invoiced: money(rows.reduce((s, r) => s + r.invoiced, 0)),
      received: money(rows.reduce((s, r) => s + r.received, 0)),
      outstanding: money(rows.reduce((s, r) => s + r.outstanding, 0)),
      customersWithBalance: rows.filter(r => r.outstanding > 0.005).length,
    }
    res.json({ rows, totals })
  } catch (err) { next(err) }
})

glRouter.get('/receivables/pdf', requireModulePermission('glvouchers'), async (req, res, next) => {
  try {
    const companyId = req.user!.companyId!
    const [company, template, logoUrl] = await Promise.all([
      companyId ? prisma.company.findUnique({ where: { id: companyId } }) : null,
      getOrgSetting(companyId, 'documentTemplate', {}),
      companyId ? prisma.company.findUnique({ where: { id: companyId } }).then(c => resolveReportLogo(c?.logo)) : Promise.resolve(null),
    ])
    const invoices = await prisma.invoice.findMany({
      where: { companyId, isActive: true },
      select: { accountId: true, grandTotal: true, paidAmount: true },
    })
    const agg = new Map<string, { invoiced: number; received: number; count: number }>()
    for (const inv of invoices) {
      const key = inv.accountId || '__none__'
      const entry = agg.get(key) || { invoiced: 0, received: 0, count: 0 }
      entry.invoiced = money(entry.invoiced + Number(inv.grandTotal || 0))
      entry.received = money(entry.received + Number(inv.paidAmount || 0))
      entry.count += 1
      agg.set(key, entry)
    }
    const ids = [...agg.keys()].filter(k => k !== '__none__')
    const accounts = ids.length
      ? await prisma.account.findMany({ where: { id: { in: ids } }, select: { id: true, accountName: true } })
      : []
    const nameMap = new Map(accounts.map(a => [a.id, a.accountName]))
    nameMap.set('__none__', 'Unassigned (no customer)')
    const fmt = (v: any) => Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    const rows = ids.concat(agg.has('__none__') ? ['__none__'] : [])
      .map(id => {
        const entry = agg.get(id)!
        return {
          accountName: nameMap.get(id) || 'Unknown customer',
          invoiceCount: entry.count,
          invoiced: entry.invoiced,
          received: entry.received,
          outstanding: money(entry.invoiced - entry.received),
        }
      })
      .filter(r => r.invoiced !== 0 || r.outstanding !== 0)
      .sort((a, b) => b.outstanding - a.outstanding)
    const totalInvoiced = money(rows.reduce((s, r) => s + r.invoiced, 0))
    const totalReceived = money(rows.reduce((s, r) => s + r.received, 0))
    const totalOutstanding = money(rows.reduce((s, r) => s + r.outstanding, 0))
    const html = renderGlTableDocument({
      title: 'Customer Receivables',
      subtitle: `As of ${new Date().toLocaleString()} · ${rows.filter(r => r.outstanding > 0.005).length} customers with outstanding balance`,
      columnLabels: ['Customer', 'Invoices', 'Invoiced', 'Received', 'Outstanding'],
      alignRight: [1, 2, 3, 4],
      rows: rows.map(r => ({
        cells: [
          `<b>${escapeHtml(r.accountName)}</b>`,
          String(r.invoiceCount),
          fmt(r.invoiced),
          fmt(r.received),
          r.outstanding > 0.005 ? `<span style="color:#b91c1c;font-weight:800">${fmt(r.outstanding)}</span>` : fmt(r.outstanding),
        ],
        danger: r.outstanding > 0.005,
      })),
      summaryRows: [
        { label: 'Total Invoiced', value: fmt(totalInvoiced) },
        { label: 'Total Received', value: fmt(totalReceived) },
        totalOutstanding > 0.005
          ? { label: 'Total Outstanding', value: fmt(totalOutstanding), danger: true }
          : { label: 'Total Outstanding', value: fmt(totalOutstanding), ok: true },
      ],
      company, template, logoUrl,
      fileName: 'customer-receivables',
    })
    res.setHeader('Content-Type', 'text/html')
    if (wantsPdf(req)) return sendPdfResponse(res, await htmlToPdf(html), 'customer-receivables.pdf')
    res.setHeader('Content-Disposition', 'inline; filename="customer-receivables.html"')
    res.send(html)
  } catch (err) { next(err) }
})

export async function createSalesVoucherForInvoice(invoice: any, companyId: string, userId: string): Promise<string | null> {
  try {
    if (!companyId) return null
    const amount = money(Number(invoice.grandTotal ?? invoice.total ?? 0))
    if (amount <= 0) return null
    await ensureDefaultAccounts(companyId, userId)
    const defaultSales = await prisma.chartOfAccount.findFirst({ where: { companyId, code: '4000-Sales Income' } })
    const ar = await prisma.chartOfAccount.findFirst({ where: { companyId, code: '1100-Accounts Receivable' } })
    if (!ar || !defaultSales) return null

    // Customer name goes into the narration so it is visible on the voucher
    // list, voucher view and the printed voucher PDF.
    let customerName: string | null = null
    if (invoice.accountId) {
      const acc = await prisma.account.findFirst({ where: { id: invoice.accountId }, select: { accountName: true } })
      customerName = acc?.accountName || null
    }
    const narration = `Sales income from invoice ${invoice.invoiceNo || invoice.subject}${customerName ? ` — customer: ${customerName}` : ''}`

    // Standard practice: credit each product's own GL income account when one is
    // mapped on the product (Product.glAccount stores the COA code). Anything not
    // mapped (services, adjustments, tax, shipping…) goes to the default Sales Income.
    const lineItems: any[] = invoice.lineItems || []
    const productIds = [...new Set(lineItems.map((i: any) => i.productId).filter(Boolean))] as string[]
    const products = productIds.length
      ? await prisma.product.findMany({ where: { id: { in: productIds } }, select: { id: true, glAccount: true } })
      : []
    const productAccount = new Map(products.map(p => [p.id, p.glAccount || null]))

    type Credit = { account: any; amount: number; productIds: string[] }
    const credits = new Map<string, Credit>()
    const addCredit = (account: any, value: number, productId: string | null) => {
      if (value <= 0) return
      const key = account?.id || 'none'
      const existing = credits.get(key) || { account, amount: 0, productIds: [] }
      existing.amount = money(existing.amount + value)
      if (productId && !existing.productIds.includes(productId)) existing.productIds.push(productId)
      credits.set(key, existing)
    }

    const accountCodeCache = new Map<string, any>()
    const resolveByCode = async (code: string) => {
      if (accountCodeCache.has(code)) return accountCodeCache.get(code)
      const account = await prisma.chartOfAccount.findFirst({ where: { companyId, code } })
      accountCodeCache.set(code, account)
      return account
    }

    let allocated = 0
    for (const item of lineItems) {
      const lineAmount = money(Number(item.lineTotal || item.netPrice || 0))
      if (lineAmount <= 0) continue
      const code = item.productId ? productAccount.get(item.productId) : null
      if (code) {
        const account = await resolveByCode(code)
        if (account && account.accountType === 'INCOME') {
          addCredit(account, lineAmount, item.productId)
          allocated = money(allocated + lineAmount)
          continue
        }
      }
    }

    // Standard practice: the tax portion of the invoice is a liability owed to the
    // tax authority, not income — credit it to Sales Tax Payable. When the tax is
    // remitted, record a payment voucher (Debit 2200-Sales Tax Payable / Credit Bank).
    const taxAccount = await prisma.chartOfAccount.findFirst({ where: { companyId, code: '2200-Sales Tax Payable' } })
    let taxPortion = 0
    if (taxAccount) {
      taxPortion = Math.min(money(Number(invoice.taxAmount || 0)), Math.max(0, money(amount - allocated)))
      addCredit(taxAccount, taxPortion, null)
    }

    const creditRows = [...credits.values()]
    const remainder = money(amount - allocated - taxPortion)
    if (remainder > 0) {
      creditRows.push({ account: defaultSales, amount: remainder, productIds: [] })
    }
    if (!creditRows.length) return null

    const voucherNo = await nextVoucherNo(companyId, 'INCOME')
    const voucher = await prisma.gLVoucher.create({
      data: {
        voucherNo,
        voucherType: 'INCOME',
        status: 'DRAFT',
        voucherDate: invoice.invoiceDate ? new Date(invoice.invoiceDate) : new Date(),
        reference: invoice.invoiceNo || invoice.subject || null,
        narration,
        totalDebit: amount,
        totalCredit: amount,
        accountId: invoice.accountId || null,
        contactId: invoice.contactId || null,
        companyId,
        createdBy: userId,
        updatedBy: userId,
        sourceInvoiceId: invoice.id || null,
        lines: {
          create: [
            { lineNumber: 1, glAccountId: ar.id, description: 'Accounts receivable — sales invoice', debit: amount, credit: 0, companyId },
            ...creditRows.map((row, idx) => ({
              lineNumber: idx + 2,
              glAccountId: row.account.id,
              description: row.account.code === '2200-Sales Tax Payable'
                ? 'Sales tax payable — owed to tax authority'
                : row.productIds.length === 1
                  ? 'Sales income — sales invoice (product mapped account)'
                  : 'Sales income — sales invoice',
              debit: 0,
              credit: row.amount,
              productId: row.productIds.length === 1 ? row.productIds[0] : null,
              companyId,
            })),
          ],
        },
      },
    })
    return voucher.id
  } catch (err) {
    console.error('[gl] failed to create sales voucher for invoice', (err as Error).message)
    return null
  }
}

export async function removeSalesVoucherForInvoice(voucherId: string | null | undefined, companyId: string): Promise<void> {
  try {
    if (!voucherId || !companyId) return
    const voucher = await prisma.gLVoucher.findFirst({ where: { id: voucherId, companyId } })
    if (!voucher) return
    if (voucher.status === 'POSTED') {
      await prisma.gLVoucher.update({ where: { id: voucher.id }, data: { status: 'DRAFT', postedAt: null, postedBy: null } })
    }
    await prisma.gLVoucher.delete({ where: { id: voucher.id } })
  } catch (err) {
    console.error('[gl] failed to remove sales voucher for invoice', (err as Error).message)
  }
}

export { glRouter }
