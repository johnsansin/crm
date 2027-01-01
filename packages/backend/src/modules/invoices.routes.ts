import { Router } from 'express'
import { prisma } from '../lib/prisma'
import { authMiddleware } from '../middleware/auth'
import { renderReport, escapeHtml, resolveReportLogo } from './report'
import { getOrgSetting } from '../lib/settings'
import { sendMail, getSmtpConfig } from '../lib/mailer'
import { requireModulePermission } from '../lib/module-permissions'
import { pdfAttachmentFromRoute, htmlToPdf, wantsPdf, sendPdfResponse } from '../lib/pdf'
import { createSalesVoucherForInvoice, removeSalesVoucherForInvoice } from './gl.routes'
import { writeAudit } from '../lib/audit'

export const invoicesRouter = Router()

// ---------------------------------------------------------------------------
// Signed, expiring PDF links (used in invoice emails).
// A customer opening the emailed link has no login token, so these links
// carry their own HMAC signature and expire after 30 days. The public route
// below is registered before the auth middleware on purpose; requests without
// a key fall through to the normal authenticated route.
// ---------------------------------------------------------------------------
import { createHmac } from 'node:crypto'
import { signingSecret } from '../lib/secrets'

const DOC_LINK_TTL_MS = 1000 * 60 * 60 * 24 * 30 // 30 days

function signInvoiceLink(invoiceId: string, companyId: string | null | undefined): string {
  const expires = Date.now() + DOC_LINK_TTL_MS
  const sig = createHmac('sha256', signingSecret('JWT_SECRET', 'bizforce-jwt-secret-dev-2026'))
    .update(`${invoiceId}:${companyId || ''}:${expires}`)
    .digest('hex')
  return `${expires}.${sig}`
}

function verifyInvoiceLink(invoiceId: string, companyId: string | null | undefined, key: string): boolean {
  const [expStr, sig] = String(key || '').split('.')
  const expires = Number(expStr)
  if (!Number.isFinite(expires) || !sig || expires < Date.now()) return false
  const expected = createHmac('sha256', signingSecret('JWT_SECRET', 'bizforce-jwt-secret-dev-2026'))
    .update(`${invoiceId}:${companyId || ''}:${expires}`)
    .digest('hex')
  return expected === sig
}

async function buildInvoicePdfHtml(inv: any, companyId: string | null | undefined, preparedBy: string | null): Promise<string> {
  const [company, template] = await Promise.all([
    companyId ? prisma.company.findUnique({ where: { id: companyId } }) : null,
    getOrgSetting(companyId, 'documentTemplate', {}),
  ])
  const companyName = company?.name || 'BizForce CRM'
  const logoUrl = await resolveReportLogo(company?.logo)
  const companyAddress = [company?.addressStreet, [company?.addressCity, company?.addressState].filter(Boolean).join(', '), company?.addressCountry, company?.addressPostalCode].filter(Boolean).map(escapeHtml).join('<br>')
  let accountNameLine = ''
  if (inv.accountId) {
    const acc = await prisma.account.findFirst({
      where: { id: inv.accountId, companyId: companyId || undefined },
      select: { accountName: true, accountNo: true },
    })
    if (acc) accountNameLine = `<b>${escapeHtml(acc.accountName)}</b>${acc.accountNo ? ` <span class="item-desc">(${escapeHtml(acc.accountNo)})</span>` : ''}<br>`
  }
  const addressHtml = buildAddressHtml(inv)
  const billTo = `${accountNameLine}${addressHtml || (accountNameLine ? '' : '—')}`
  const cur = inv.currency ? ` (${inv.currency})` : ''
  const preparedByLine = preparedBy ? `<span class="label">Prepared By:</span> ${escapeHtml(preparedBy)}` : ''
  return renderReport({
    title: 'INVOICE',
    docNo: inv.invoiceNo || '',
    fileNamePrefix: 'invoice',
    companyName,
    companyAddress,
    billToLabel: 'Bill To:',
    billTo,
    metaLines: [
      `<span class="label">Invoice Date:</span> ${inv.invoiceDate ? escapeHtml(new Date(inv.invoiceDate).toLocaleDateString()) : 'N/A'}`,
      `<span class="label">Due Date:</span> ${inv.dueDate ? escapeHtml(new Date(inv.dueDate).toLocaleDateString()) : 'N/A'}`,
      `<span class="label">Status:</span> ${escapeHtml(inv.invoiceStatus || 'N/A')}`,
      inv.paymentTerms ? `<span class="label">Payment Terms:</span> ${escapeHtml(inv.paymentTerms)}` : '',
      `<span class="label">Currency:</span> ${escapeHtml(inv.currency || 'N/A')}${inv.conversionRate && Number(inv.conversionRate) !== 1 ? ` <span class="item-desc">(rate ${escapeHtml(String(inv.conversionRate))})</span>` : ''}`,
      preparedByLine,
    ].filter(Boolean),
    items: inv.lineItems.map((item: any) => ({
      name: item.itemName,
      description: item.description,
      qty: item.qty,
      rate: item.unitPrice,
      discount: item.discount,
      tax: item.tax,
      total: item.lineTotal,
    })),
    totals: [
      { label: `Sub Total${cur}`, value: inv.subTotal },
      { label: 'Discount', value: inv.discount },
      { label: 'Tax', value: inv.taxAmount },
      { label: 'Shipping', value: inv.shipping },
      { label: 'Adjustment', value: inv.adjustment },
      { label: `Grand Total${cur}`, value: inv.grandTotal, grand: true },
    ],
    sections: [
      inv.notes ? `<div class="section"><span class="label">Notes:</span><p>${escapeHtml(inv.notes)}</p></div>` : '',
      inv.terms ? `<div class="section"><span class="label">Terms &amp; Conditions:</span><p>${escapeHtml(inv.terms)}</p></div>` : '',
      inv.description ? `<div class="section"><span class="label">Description:</span><p>${escapeHtml(inv.description)}</p></div>` : '',
    ],
    logoUrl,
    template,
  })
}

invoicesRouter.get('/:id/pdf', async (req, res, next) => {
  const key = String(req.query.key || '')
  if (!key) return next() // authenticated flow continues below
  try {
    const inv = await prisma.invoice.findFirst({
      where: { id: req.params.id },
      include,
    })
    if (!inv || !verifyInvoiceLink(inv.id, inv.companyId, key)) {
      return res.status(403).json({ error: 'This link has expired or is invalid — ask the sender to email the invoice again' })
    }
    const html = await buildInvoicePdfHtml(inv, inv.companyId, null)
    return sendPdfResponse(res, await htmlToPdf(html), `${inv.invoiceNo || inv.id}.pdf`)
  } catch (err) { next(err) }
})

invoicesRouter.use(authMiddleware)
invoicesRouter.use(requireModulePermission('invoices'))

const include = {
  lineItems: { orderBy: { sequence: 'asc' as const } },
}

function fixDates(data: any) {
  for (const k of ['invoiceDate', 'dueDate']) {
    if (data[k] && typeof data[k] === 'string') data[k] = new Date(data[k] + 'T12:00:00')
  }
  for (const k of Object.keys(data)) {
    if (data[k] === '') data[k] = null
  }
  if (data.conversionRate == null || data.conversionRate === '') data.conversionRate = 1
}

const INV_FIELDS = [
  'invoiceNo', 'subject', 'invoiceDate', 'dueDate', 'total', 'subTotal', 'discount', 'discountPercent',
  'adjustment', 'shipping', 'shippingHandling', 'taxAmount', 'taxType', 'grandTotal',
  'customerNo', 'purchaseOrderNo', 'salesCommission', 'exciseDuty', 'invoiceStatus', 'terms', 'notes', 'paymentTerms',
  'currency', 'conversionRate',
  'description', 'companyId', 'isActive', 'accountId', 'contactId', 'salesOrderId', 'quoteId',
  'billingStreet', 'billingCity', 'billingState', 'billingCountry', 'billingPostalCode', 'billingPoBox',
  'shippingStreet', 'shippingCity', 'shippingState', 'shippingCountry', 'shippingPostalCode', 'shippingPoBox',
  'assignedTo', 'createdBy',
]

function pickHeader(header: any, allowed: string[]) {
  const out: any = {}
  for (const k of allowed) if (header[k] !== undefined) out[k] = header[k]
  return out
}

function buildAddressHtml(a: any) {
  if (!a) return ''
  return [a.billingStreet, a.billingCity, a.billingState, a.billingPostalCode, a.billingCountry].filter(Boolean).map(escapeHtml).join('<br>')
}

async function relatedData(invoiceId: string, companyId: string) {
  const [comments] = await Promise.all([
    prisma.comment.findMany({ where: { moduleName: 'invoices', recordId: invoiceId }, orderBy: { createdAt: 'desc' } }),
  ])
  const userIds = new Set<string>()
  comments.forEach(c => c.userId && userIds.add(c.userId))
  const users = await prisma.user.findMany({
    where: { id: { in: [...userIds] } },
    select: { id: true, firstName: true, lastName: true, email: true, userName: true },
  })
  const nameMap = new Map(users.map(u => [u.id, [u.firstName, u.lastName].filter(Boolean).join(' ') || u.userName || u.email]))
  return {
    comments: comments.map(c => ({ ...c, userName: c.userId ? nameMap.get(c.userId) || c.userId : null })),
  }
}

async function resolveNames(record: any, companyId: string) {
  if (!record) return record
  const ids = new Set<string>()
  if (record.assignedTo) ids.add(record.assignedTo)
  if (record.createdBy) ids.add(record.createdBy)
  if (record.updatedBy) ids.add(record.updatedBy)
  if (record.salesOrderId) ids.add(record.salesOrderId)
  const so = record.salesOrderId ? await prisma.salesOrder.findUnique({ where: { id: record.salesOrderId }, select: { salesOrderNo: true } }) : null
  if (!ids.size) return { ...record, salesOrderNo: so?.salesOrderNo || null }
  const users = await prisma.user.findMany({
    where: { id: { in: [...ids] } },
    select: { id: true, firstName: true, lastName: true, email: true, userName: true },
  })
  const map = new Map(users.map(u => [u.id, [u.firstName, u.lastName].filter(Boolean).join(' ') || u.userName || u.email]))
  return {
    ...record,
    assignedToName: record.assignedTo ? map.get(record.assignedTo) || null : null,
    createdByName: record.createdBy ? map.get(record.createdBy) || null : null,
    updatedByName: record.updatedBy ? map.get(record.updatedBy) || null : null,
    salesOrderNo: so?.salesOrderNo || null,
  }
}

invoicesRouter.get('/', async (req, res, next) => {
  try {
    const { search, page = '1', limit = '25', sortBy, sortOrder } = req.query
    const pageNum = parseInt(page as string)
    const limitNum = parseInt(limit as string)
    const skip = (pageNum - 1) * limitNum
    let where: any = { isActive: true, companyId: req.user!.companyId }

    if (search) {
      where.OR = [
        { invoiceNo: { contains: search as string, mode: 'insensitive' } },
        { subject: { contains: search as string, mode: 'insensitive' } },
      ]
    }

    let orderBy: any = { createdAt: 'desc' }
    if (sortBy) orderBy = { [sortBy as string]: sortOrder === 'asc' ? 'asc' : 'desc' }

    const [data, total] = await Promise.all([
      prisma.invoice.findMany({ where, include, skip, take: limitNum, orderBy }),
      prisma.invoice.count({ where }),
    ])

    const userIds = new Set<string>()
    const accountIds = new Set<string>()
    data.forEach((r: any) => {
      if (r.createdBy) userIds.add(r.createdBy)
      if (r.updatedBy) userIds.add(r.updatedBy)
      if (r.accountId) accountIds.add(r.accountId)
    })
    const voucherIds = data.map((r: any) => r.glVoucherId).filter(Boolean) as string[]
    const [users, vouchers, linkedAccounts] = await Promise.all([
      userIds.size
        ? prisma.user.findMany({ where: { id: { in: [...userIds] } }, select: { id: true, firstName: true, lastName: true, email: true, userName: true } })
        : Promise.resolve([] as any[]),
      voucherIds.length
        ? prisma.gLVoucher.findMany({ where: { id: { in: voucherIds } }, select: { id: true, voucherNo: true, status: true } })
        : Promise.resolve([] as any[]),
      accountIds.size
        ? prisma.account.findMany({ where: { id: { in: [...accountIds] } }, select: { id: true, accountName: true } })
        : Promise.resolve([] as any[]),
    ])
    const nameMap = new Map(users.map(u => [u.id, [u.firstName, u.lastName].filter(Boolean).join(' ') || u.userName || u.email]))
    const voucherMap = new Map(vouchers.map(v => [v.id, v]))
    const accountNameMap = new Map(linkedAccounts.map(a => [a.id, a.accountName]))
    const enriched = data.map((r: any) => ({
      ...r,
      createdByName: r.createdBy ? nameMap.get(r.createdBy) || null : null,
      updatedByName: r.updatedBy ? nameMap.get(r.updatedBy) || null : null,
      accountName: r.accountId ? accountNameMap.get(r.accountId) || null : null,
      glVoucherNo: r.glVoucherId ? voucherMap.get(r.glVoucherId)?.voucherNo || null : null,
      glVoucherStatus: r.glVoucherId ? voucherMap.get(r.glVoucherId)?.status || null : null,
    }))

    res.json({ data: enriched, pagination: { page: pageNum, limit: limitNum, total, totalPages: Math.ceil(total / limitNum) } })
  } catch (err) { next(err) }
})

invoicesRouter.get('/all', async (req, res, next) => {
  try {
    const { search } = req.query
    let where: any = { isActive: true, companyId: req.user!.companyId }
    if (search) {
      where.OR = [
        { invoiceNo: { contains: search as string, mode: 'insensitive' } },
        { subject: { contains: search as string, mode: 'insensitive' } },
      ]
    }
    const data = await prisma.invoice.findMany({ where, include, orderBy: { createdAt: 'desc' } })
    res.json({ data })
  } catch (err) { next(err) }
})

invoicesRouter.get('/users', async (req, res, next) => {
  try {
    if (!req.user!.companyId) return res.json({ data: [] })
    const users = await prisma.user.findMany({
      where: { companyId: req.user!.companyId, isActive: true, isAgent: false },
      select: { id: true, firstName: true, lastName: true, email: true, userName: true },
      orderBy: { firstName: 'asc' },
    })
    res.json({ data: users })
  } catch (err) { next(err) }
})

invoicesRouter.get('/:id', async (req, res, next) => {
  try {
    const record = await prisma.invoice.findFirst({
      where: { id: req.params.id, companyId: req.user!.companyId },
      include,
    })
    if (!record) return res.status(404).json({ error: 'Not found' })
    const related = await relatedData(record.id, req.user!.companyId!)
    const named = await resolveNames(record, req.user!.companyId!)
    let glVoucherInfo: any = null
    if (record.glVoucherId) {
      glVoucherInfo = await prisma.gLVoucher.findFirst({
        where: { id: record.glVoucherId, companyId: req.user!.companyId },
        select: { id: true, voucherNo: true, status: true, totalDebit: true },
      })
    }
    let accountInfo: any = null
    if (record.accountId) {
      const acc = await prisma.account.findFirst({
        where: { id: record.accountId, companyId: req.user!.companyId },
        select: {
          id: true, accountNo: true, accountName: true, phone: true, email: true, website: true,
          billingStreet: true, billingCity: true, billingState: true, billingCountry: true, billingPostalCode: true,
        },
      })
      if (acc) accountInfo = acc
    }
    res.json({
      ...named,
      ...related,
      ...(accountInfo ? { accountInfo } : {}),
      ...(glVoucherInfo
        ? { glVoucherNo: glVoucherInfo.voucherNo, glVoucherStatus: glVoucherInfo.status, glVoucherAmount: glVoucherInfo.totalDebit }
        : {}),
    })
  } catch (err) { next(err) }
})

invoicesRouter.post('/', async (req, res, next) => {
  try {
    const { lineItems, ...header } = req.body
    fixDates(header)
    header.companyId = req.user!.companyId
    header.createdBy = req.user!.userId
    if (!header.assignedTo) header.assignedTo = req.user!.userId
    const clean = pickHeader(header, INV_FIELDS)
    const record = await prisma.invoice.create({
      data: {
        ...clean,
        lineItems: lineItems?.length ? {
          create: lineItems.map((item: any, idx: number) => ({
            productId: item.productId || null,
            serviceId: item.serviceId || null,
            itemName: item.itemName,
            qty: item.qty || 1,
            listPrice: item.listPrice || 0,
            unitPrice: item.unitPrice || 0,
            discount: item.discount || 0,
            discountPercent: item.discountPercent || 0,
            tax: item.tax || 0,
            taxPercent: item.taxPercent || 0,
            netPrice: item.netPrice || 0,
            lineTotal: item.lineTotal || 0,
            sequence: idx,
            description: item.description || null,
          }))
        } : undefined,
      },
      include,
    })
    let glVoucherId: string | null = null
    if (record.isActive !== false) {
      glVoucherId = await createSalesVoucherForInvoice(record, req.user!.companyId!, req.user!.userId)
      if (glVoucherId) {
        await prisma.invoice.update({ where: { id: record.id }, data: { glVoucherId } })
      }
    }
    res.status(201).json(glVoucherId ? { ...record, glVoucherId } : record)
  } catch (err) { next(err) }
})

invoicesRouter.put('/:id', async (req, res, next) => {
  try {
    const { lineItems, ...header } = req.body
    fixDates(header)
    const existing = await prisma.invoice.findFirst({
      where: { id: req.params.id, companyId: req.user!.companyId },
    })
    if (!existing) return res.status(404).json({ error: 'Not found' })
    if (existing.glVoucherId) {
      const glVoucher = await prisma.gLVoucher.findFirst({ where: { id: existing.glVoucherId, companyId: req.user!.companyId } })
      if (glVoucher?.status === 'POSTED') {
        return res.status(400).json({ error: `Invoice is posted to GL (voucher ${glVoucher.voucherNo}). Revert it to draft before editing.` })
      }
    }
    const clean = pickHeader(header, INV_FIELDS)

    const record = await prisma.$transaction(async (tx) => {
      await tx.invoiceLineItem.deleteMany({ where: { invoiceId: req.params.id } })
      return tx.invoice.update({
        where: { id: req.params.id },
        data: {
          ...clean,
          updatedBy: req.user!.userId,
          lineItems: lineItems?.length ? {
            create: lineItems.map((item: any, idx: number) => ({
              productId: item.productId || null,
              serviceId: item.serviceId || null,
              itemName: item.itemName,
              qty: item.qty || 1,
              listPrice: item.listPrice || 0,
              unitPrice: item.unitPrice || 0,
              discount: item.discount || 0,
              discountPercent: item.discountPercent || 0,
              tax: item.tax || 0,
              taxPercent: item.taxPercent || 0,
              netPrice: item.netPrice || 0,
              lineTotal: item.lineTotal || 0,
              sequence: idx,
              description: item.description || null,
            }))
          } : undefined,
        },
        include,
      })
    })
    let glVoucherId = record.glVoucherId || null
    if (record.isActive === false) {
      if (glVoucherId) {
        await removeSalesVoucherForInvoice(glVoucherId, req.user!.companyId!)
        await prisma.invoice.update({ where: { id: record.id }, data: { glVoucherId: null } })
        glVoucherId = null
      }
    } else {
      await removeSalesVoucherForInvoice(glVoucherId, req.user!.companyId!)
      const newVoucherId = await createSalesVoucherForInvoice(record, req.user!.companyId!, req.user!.userId)
      await prisma.invoice.update({ where: { id: record.id }, data: { glVoucherId: newVoucherId } })
      glVoucherId = newVoucherId
    }
    res.json(glVoucherId !== (record.glVoucherId || null) ? { ...record, glVoucherId } : record)
  } catch (err) { next(err) }
})

invoicesRouter.delete('/:id', async (req, res, next) => {
  try {
    const existing = await prisma.invoice.findFirst({
      where: { id: req.params.id, companyId: req.user!.companyId },
      include: { lineItems: true },
    })
    if (!existing) return res.status(404).json({ error: 'Not found' })
    if (!existing.isActive) return res.json({ success: true, stockRestored: false })
    if (existing.glVoucherId) {
      const glVoucher = await prisma.gLVoucher.findFirst({ where: { id: existing.glVoucherId, companyId: req.user!.companyId } })
      if (glVoucher?.status === 'POSTED') {
        return res.status(400).json({ error: `Invoice is posted to GL (voucher ${glVoucher.voucherNo}). Revert it to draft before deleting.` })
      }
    }
    const isPosInvoice = existing.subject.startsWith('POS Sale ') || Boolean(existing.notes?.startsWith('POS payment:'))
    await prisma.$transaction(async tx => {
      await tx.invoice.update({ where: { id: req.params.id }, data: { isActive: false, glVoucherId: null } })
      if (isPosInvoice) {
        for (const item of existing.lineItems) {
          if (item.productId && Number(item.qty) > 0) {
            await tx.product.updateMany({
              where: { id: item.productId, companyId: req.user!.companyId },
              data: { qtyInStock: { increment: item.qty } },
            })
          }
        }
        await tx.receipt.updateMany({
          where: { invoiceId: existing.id, companyId: req.user!.companyId, isActive: true },
          data: { isActive: false },
        })
      }
    })
    if (existing.glVoucherId) {
      await removeSalesVoucherForInvoice(existing.glVoucherId, req.user!.companyId!)
    }
    res.json({ success: true, stockRestored: isPosInvoice })
  } catch (err) { next(err) }
})

// Post this invoice's auto-generated GL voucher to the general ledger.
invoicesRouter.post('/:id/gl-post', async (req, res, next) => {
  try {
    const companyId = req.user!.companyId
    const invoice = await prisma.invoice.findFirst({ where: { id: req.params.id, companyId } })
    if (!invoice) return res.status(404).json({ error: 'Not found' })
    if (!invoice.glVoucherId) return res.status(400).json({ error: 'This invoice has no GL voucher — save the invoice first' })
    const voucher = await prisma.gLVoucher.findFirst({ where: { id: invoice.glVoucherId, companyId } })
    if (!voucher) return res.status(404).json({ error: 'GL voucher not found — edit and save the invoice to regenerate it' })
    if (voucher.status === 'POSTED') {
      return res.json({ data: { status: 'POSTED', voucherNo: voucher.voucherNo, voucherId: voucher.id } })
    }
    const posted = await prisma.gLVoucher.update({
      where: { id: voucher.id },
      data: { status: 'POSTED', postedAt: new Date(), postedBy: req.user!.userId, updatedBy: req.user!.userId },
    })
    await writeAudit({ req, moduleName: 'invoices', recordId: invoice.id, action: 'UPDATE', fieldName: 'glStatus', oldValue: 'DRAFT', newValue: `POSTED (${posted.voucherNo})` })
    res.json({ data: { status: posted.status, voucherNo: posted.voucherNo, voucherId: posted.id } })
  } catch (err) { next(err) }
})

// Revert this invoice's posted GL voucher back to draft so the invoice can be edited again.
invoicesRouter.post('/:id/gl-revert', async (req, res, next) => {
  try {
    const companyId = req.user!.companyId
    const invoice = await prisma.invoice.findFirst({ where: { id: req.params.id, companyId } })
    if (!invoice) return res.status(404).json({ error: 'Not found' })
    if (!invoice.glVoucherId) return res.status(400).json({ error: 'This invoice has no GL voucher' })
    const voucher = await prisma.gLVoucher.findFirst({ where: { id: invoice.glVoucherId, companyId } })
    if (!voucher) return res.status(404).json({ error: 'GL voucher not found' })
    if (voucher.status !== 'POSTED') return res.status(400).json({ error: `Voucher ${voucher.voucherNo} is already a draft` })
    const reverted = await prisma.gLVoucher.update({
      where: { id: voucher.id },
      data: { status: 'DRAFT', postedAt: null, postedBy: null, updatedBy: req.user!.userId },
    })
    await writeAudit({ req, moduleName: 'invoices', recordId: invoice.id, action: 'UPDATE', fieldName: 'glStatus', oldValue: `POSTED (${reverted.voucherNo})`, newValue: 'DRAFT (reverted from invoice)' })
    res.json({ data: { status: reverted.status, voucherNo: reverted.voucherNo, voucherId: reverted.id } })
  } catch (err) { next(err) }
})

invoicesRouter.post('/:id/comments', async (req, res, next) => {
  try {
    const inv = await prisma.invoice.findFirst({
      where: { id: req.params.id, companyId: req.user!.companyId },
    })
    if (!inv) return res.status(404).json({ error: 'Not found' })
    const comment = req.body.comment || ''
    if (!comment.trim()) return res.status(400).json({ error: 'Comment is required' })
    const created = await prisma.comment.create({
      data: { moduleName: 'invoices', recordId: req.params.id, comment: comment.trim(), userId: req.user!.userId, isPrivate: req.body.isPrivate || false },
    })
    const user = await prisma.user.findUnique({ where: { id: req.user!.userId }, select: { firstName: true, lastName: true, userName: true, email: true } })
    res.status(201).json({ ...created, userName: user ? [user.firstName, user.lastName].filter(Boolean).join(' ') || user.userName || user.email : null })
  } catch (err) { next(err) }
})

invoicesRouter.get('/:id/payments', async (req, res, next) => {
  try {
    const inv = await prisma.invoice.findFirst({
      where: { id: req.params.id, companyId: req.user!.companyId },
    })
    if (!inv) return res.status(404).json({ error: 'Not found' })
    const data = await prisma.receipt.findMany({
      where: { invoiceId: req.params.id },
      orderBy: { paymentDate: 'desc' },
    })
    const total = data.reduce((s, p) => s + Number(p.amount || 0), 0)
    res.json({ data, total: Number(total.toFixed(2)) })
  } catch (err) { next(err) }
})

invoicesRouter.post('/:id/payments', async (req, res, next) => {
  try {
    const inv = await prisma.invoice.findFirst({
      where: { id: req.params.id, companyId: req.user!.companyId },
    })
    if (!inv) return res.status(404).json({ error: 'Not found' })
    const { amount, paymentDate, method, reference, notes } = req.body
    if (amount == null || Number(amount) <= 0) return res.status(400).json({ error: 'Valid amount is required' })
    const receipt = await prisma.receipt.create({
      data: {
        invoiceId: req.params.id,
        amount: Number(amount),
        paymentDate: paymentDate ? new Date(paymentDate + 'T12:00:00') : new Date(),
        method: method || 'Other',
        reference: reference || null,
        notes: notes || null,
        companyId: req.user!.companyId,
        createdBy: req.user!.userId,
      },
    })
    const payments = await prisma.receipt.findMany({ where: { invoiceId: req.params.id } })
    const totalPaid = payments.reduce((s, p) => s + Number(p.amount || 0), 0)
    let invoiceStatus = inv.invoiceStatus
    if (totalPaid >= Number(inv.grandTotal || 0) - 0.005) {
      invoiceStatus = 'Paid'
    } else if (totalPaid > 0) {
      invoiceStatus = 'Partially Paid'
    }
    await prisma.invoice.update({ where: { id: req.params.id }, data: { invoiceStatus, paidAmount: Number(totalPaid.toFixed(2)) } })
    res.status(201).json({ data: receipt, totalPaid: Number(totalPaid.toFixed(2)), invoiceStatus })
  } catch (err) { next(err) }
})

invoicesRouter.get('/:id/balance', async (req, res, next) => {
  try {
    const inv = await prisma.invoice.findFirst({
      where: { id: req.params.id, companyId: req.user!.companyId },
    })
    if (!inv) return res.status(404).json({ error: 'Not found' })
    const payments = await prisma.receipt.findMany({ where: { invoiceId: req.params.id } })
    const totalPaid = payments.reduce((s, p) => s + Number(p.amount || 0), 0)
    res.json({ grandTotal: Number(inv.grandTotal || 0), totalPaid: Number(totalPaid.toFixed(2)), balance: Number((Number(inv.grandTotal || 0) - totalPaid).toFixed(2)) })
  } catch (err) { next(err) }
})

invoicesRouter.get('/:id/pdf', async (req, res, next) => {
  try {
    const inv = await prisma.invoice.findFirst({
      where: { id: req.params.id, companyId: req.user!.companyId },
      include,
    })
    if (!inv) return res.status(404).json({ error: 'Not found' })

    const user = await prisma.user.findUnique({ where: { id: req.user!.userId } })
    const preparedBy = user ? [user.firstName, user.lastName].filter(Boolean).join(' ') || user.userName || user.email : req.user!.email
    const html = await buildInvoicePdfHtml(inv, req.user!.companyId, preparedBy)

    res.setHeader('Content-Type', 'text/html')
    if (wantsPdf(req)) return sendPdfResponse(res, await htmlToPdf(html), `${inv.invoiceNo || inv.id}.pdf`)
    res.setHeader('Content-Disposition', `inline; filename="${inv.invoiceNo || inv.id}.html"`)
    res.send(html)
  } catch (err) { next(err) }
})

invoicesRouter.post('/:id/email', async (req, res, next) => {
  try {
    const inv = await prisma.invoice.findFirst({
      where: { id: req.params.id, companyId: req.user!.companyId },
      include: { lineItems: true },
    })
    if (!inv) return res.status(404).json({ error: 'Not found' })
    const to = String(req.body.to || '').trim()
    if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return res.status(400).json({ error: 'A valid recipient email is required' })

    const companyId = req.user!.companyId
    const [company, template] = await Promise.all([
      companyId ? prisma.company.findUnique({ where: { id: companyId } }) : null,
      getOrgSetting(companyId, 'documentTemplate', {}),
    ])
    const companyName = company?.name || 'BizForce CRM'
    const accent = /^#[0-9a-f]{6}$/i.test(template.accentColor || '') ? template.accentColor : '#1a1a2e'
    const companyAddressLine = [company?.addressCity, company?.addressState, company?.addressCountry].filter(Boolean).join(', ')

    let customerName = ''
    if (inv.accountId) {
      const acc = await prisma.account.findFirst({ where: { id: inv.accountId }, select: { accountName: true } })
      customerName = acc?.accountName || ''
    }

    const key = signInvoiceLink(inv.id, inv.companyId)
    const pdfLink = `${req.protocol}://${req.get('host')}/api/invoices/${inv.id}/pdf?key=${encodeURIComponent(key)}`
    const subject = `Invoice ${inv.invoiceNo || ''} from ${companyName}`

    const amount = Number(inv.grandTotal || 0).toFixed(2)
    const currency = inv.currency || ''
    const balanceDue = Math.max(0, Number(inv.grandTotal || 0) - Number(inv.paidAmount || 0)).toFixed(2)
    const fmtDate = (v: any) => (v ? new Date(v).toLocaleDateString() : '—')
    const dueDate = inv.dueDate ? new Date(inv.dueDate) : null
    const overdue = dueDate && dueDate.getTime() < Date.now() && Number(balanceDue) > 0

    const items = (inv.lineItems || []).slice(0, 6)
    const moreCount = (inv.lineItems || []).length - items.length
    const rowsHtml = items.map((it: any) => `<tr>
          <td style="padding:9px 10px;border-bottom:1px solid #eef2f7;font-size:13px;color:#1f2937;">${escapeHtml(it.itemName || '')}</td>
          <td style="padding:9px 10px;border-bottom:1px solid #eef2f7;font-size:13px;color:#64748b;text-align:right;white-space:nowrap;">${Number(it.qty || 0)}</td>
          <td style="padding:9px 10px;border-bottom:1px solid #eef2f7;font-size:13px;color:#64748b;text-align:right;white-space:nowrap;">${Number(it.unitPrice || 0).toFixed(2)}</td>
          <td style="padding:9px 10px;border-bottom:1px solid #eef2f7;font-size:13px;font-weight:bold;color:#1f2937;text-align:right;white-space:nowrap;">${Number(it.lineTotal || 0).toFixed(2)}</td>
        </tr>`).join('')

    const infoCell = (label: string, value: string, valueColor = '#1f2937') =>
      `<td style="padding:10px 12px;border:1px solid #eef2f7;width:50%;"><div style="font-size:10px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:#94a3b8;">${label}</div><div style="font-size:13px;font-weight:600;color:${valueColor};margin-top:3px;">${value}</div></td>`

    const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#f2f5f9;font-family:Arial,Helvetica,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f2f5f9;padding:24px 8px;"><tr><td align="center">
<table width="640" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e5e9f0;">
  <tr><td style="background:${accent};padding:26px 34px;">
    <div style="color:#ffffff;font-size:21px;font-weight:bold;">${escapeHtml(companyName)}</div>
    ${companyAddressLine ? `<div style="color:rgba(255,255,255,.75);font-size:12px;margin-top:4px;">${escapeHtml(companyAddressLine)}</div>` : ''}
  </td></tr>
  <tr><td style="padding:26px 34px 6px;">
    <div style="font-size:11px;color:#94a3b8;letter-spacing:3px;text-transform:uppercase;font-weight:bold;">Invoice</div>
    <div style="font-size:25px;font-weight:bold;color:#1f2937;margin-top:3px;">${escapeHtml(inv.invoiceNo || inv.subject || '')}</div>
    ${inv.subject && inv.invoiceNo ? `<div style="font-size:13px;color:#64748b;margin-top:2px;">${escapeHtml(inv.subject)}</div>` : ''}
  </td></tr>
  <tr><td style="padding:10px 34px 18px;">
    <table width="100%" cellpadding="0" cellspacing="0"><tr>
      <td style="font-size:32px;font-weight:bold;color:${accent};">${amount} <span style="font-size:15px;color:#64748b;">${escapeHtml(currency)}</span></td>
      <td align="right" style="vertical-align:middle;">
        <span style="display:inline-block;padding:5px 14px;border-radius:99px;font-size:11px;font-weight:bold;text-transform:uppercase;letter-spacing:1px;background:${overdue ? '#fef2f2' : '#ecfdf5'};color:${overdue ? '#b91c1c' : '#047857'};border:1px solid ${overdue ? '#fecaca' : '#a7f3d0'};">${overdue ? 'Overdue' : escapeHtml(inv.invoiceStatus || 'Issued')}</span>
      </td>
    </tr></table>
  </td></tr>
  <tr><td style="padding:0 34px 18px;">
    <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border:1px solid #eef2f7;border-radius:8px;">
      <tr>
        ${infoCell('Bill To', escapeHtml(customerName || inv.billingStreet || 'Customer'))}
        ${infoCell('Invoice Date', escapeHtml(fmtDate(inv.invoiceDate)))}
      </tr>
      <tr>
        ${infoCell('Payment Terms', escapeHtml(inv.paymentTerms || '—'))}
        ${infoCell('Due Date', escapeHtml(fmtDate(inv.dueDate)), overdue ? '#b91c1c' : '#1f2937')}
      </tr>
      <tr>
        ${infoCell('Total', `${amount} ${escapeHtml(currency)}`)}
        ${infoCell('Balance Due', `${balanceDue} ${escapeHtml(currency)}`, Number(balanceDue) > 0 ? '#b91c1c' : '#047857')}
      </tr>
    </table>
  </td></tr>
  ${items.length ? `<tr><td style="padding:0 34px 18px;">
    <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border:1px solid #eef2f7;">
      <tr style="background:${accent};">
        <td style="padding:9px 10px;color:#ffffff;font-size:10px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;">Item</td>
        <td style="padding:9px 10px;color:#ffffff;font-size:10px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;text-align:right;">Qty</td>
        <td style="padding:9px 10px;color:#ffffff;font-size:10px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;text-align:right;">Rate</td>
        <td style="padding:9px 10px;color:#ffffff;font-size:10px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;text-align:right;">Amount</td>
      </tr>
      ${rowsHtml}
      ${moreCount > 0 ? `<tr><td colspan="4" style="padding:8px 10px;font-size:12px;color:#94a3b8;font-style:italic;">…and ${moreCount} more item${moreCount > 1 ? 's' : ''} — see the attached PDF for the full invoice</td></tr>` : ''}
      <tr style="background:#f8fafc;">
        <td colspan="3" style="padding:10px;font-size:13px;font-weight:bold;color:#1f2937;text-align:right;">Grand Total&nbsp;</td>
        <td style="padding:10px;font-size:15px;font-weight:bold;color:${accent};text-align:right;white-space:nowrap;">${amount} ${escapeHtml(currency)}</td>
      </tr>
    </table>
  </td></tr>` : ''}
  <tr><td style="padding:0 34px 8px;">
    <div style="padding:14px 16px;background:#f8fafc;border:1px solid #e5e9f0;border-radius:10px;font-size:12.5px;color:#334155;">
      &#128206; <b>The PDF invoice is attached to this email</b> — open or save ${escapeHtml((inv.invoiceNo || 'invoice') + '.pdf')} at any time.
    </div>
  </td></tr>
  <tr><td align="center" style="padding:16px 34px 8px;">
    <a href="${pdfLink}" style="display:inline-block;background:${accent};color:#ffffff;text-decoration:none;padding:12px 28px;border-radius:8px;font-size:14px;font-weight:bold;">View invoice online</a>
    <div style="font-size:11px;color:#94a3b8;margin-top:8px;">Secure link — valid for 30 days, no login needed</div>
  </td></tr>
  ${inv.notes ? `<tr><td style="padding:12px 34px 4px;font-size:12.5px;color:#475569;"><b>Notes:</b> ${escapeHtml(inv.notes)}</td></tr>` : ''}
  <tr><td style="padding:20px 34px;border-top:1px solid #eef2f7;background:#fafbfc;">
    <div style="font-size:12px;color:#475569;">Thank you for your business.</div>
    <div style="font-size:11px;color:#94a3b8;margin-top:4px;">${escapeHtml(companyName)} · Sent via BizForce CRM</div>
  </td></tr>
</table>
</td></tr></table>
</body></html>`

    const text = `Dear ${customerName || 'Customer'},

Invoice ${inv.invoiceNo || ''}${inv.subject ? ` — ${inv.subject}` : ''}
Total: ${amount} ${currency}
Invoice date: ${fmtDate(inv.invoiceDate)}
Due date: ${fmtDate(inv.dueDate)}
Payment terms: ${inv.paymentTerms || '—'}
Balance due: ${balanceDue} ${currency}

The PDF invoice is attached to this email.
View online (valid 30 days): ${pdfLink}

Thank you,
${companyName}`

    const attachments = [await pdfAttachmentFromRoute(req, `/invoices/${inv.id}/pdf`, `${inv.invoiceNo || 'invoice'}.pdf`)]
    const result = await sendMail({ to, subject, html, text, attachments, fromOverride: await getSmtpConfig(companyId) })
    if (!result.delivered) return res.status(502).json({ error: result.error || 'Email could not be delivered' })
    res.json({ message: 'Email sent successfully with PDF attached', to, subject })
  } catch (err) { next(err) }
})
