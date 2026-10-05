'use client'

import { useState, useEffect, useMemo } from 'react'
import { useParams, useNavigate } from '@/lib/navigation'
import { api } from '@/lib/api'
import { useAuthStore } from '@/lib/auth'
import { useToast } from '@/lib/toast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select'
import { TabsRoot, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { DataTable } from '@/components/ui/data-table'
import { MobileActionMenu } from '@/components/ui/mobile-action-menu'
import { ArrowLeft, Save, Loader2, Trash2, Plus, FileText, Mail, FileDown, Printer, Search, Copy, ShoppingCart, History, MessageSquare, Building2, Users, DollarSign, Clock3, CheckCircle2, Eye, Pencil, MoreVertical, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, SlidersHorizontal } from 'lucide-react'
import { FormField } from '@/components/form-field'
import { ProductSearchSelect } from '@/components/product-search-select'
import { ServiceSearchSelect } from '@/components/service-search-select'
import { UserRoleSelect } from '@/components/user-role-select'
import { cn } from '@/lib/utils'
import { formatDate, formatDateTime, orgCurrency, useOrgSettings } from '@/lib/org-format'

const EMPTY_LINE = { productId: '', serviceId: '', itemName: '', qty: 1, listPrice: 0, unitPrice: 0, discount: 0, discountPercent: 0, tax: 0, taxPercent: 0, netPrice: 0, lineTotal: 0, description: '', kind: 'product' }
const STAGES = ['--None--', 'Created', 'Draft', 'Reviewed', 'Delivered', 'Accepted', 'Rejected']
const TAX_TYPES = ['--None--', 'Individual', 'Group', 'VAT', 'GST', 'Sales Tax']

const ITEM_LABEL = 'block text-[11px] font-semibold text-slate-900 dark:text-slate-100 mb-1'
const ITEM_INPUT = 'h-8 text-xs'
const ITEM_VALUE = 'h-8 flex items-center justify-end rounded-md border border-slate-200 bg-slate-50 px-2 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-100'

function calcItem(item: any) {
  const qty = Number(item.qty) || 0
  const unitPrice = Number(item.unitPrice) || 0
  const discountPercent = Number(item.discountPercent) || 0
  const manualDiscount = Number(item.discount) || 0
  const discount = discountPercent > 0 ? (unitPrice * discountPercent / 100) : manualDiscount
  const taxPercent = Number(item.taxPercent) || 0
  const netPrice = unitPrice - discount
  const lineTotal = netPrice * qty
  const tax = lineTotal * taxPercent / 100
  return { ...item, qty, unitPrice, discountPercent, discount, netPrice: Math.max(0, netPrice), lineTotal: Math.max(0, lineTotal), tax: Math.max(0, tax) }
}

function calcTotals(items: any[]) {
  const subTotal = items.reduce((s, i) => s + i.lineTotal, 0)
  const totalTax = items.reduce((s, i) => s + i.tax, 0)
  return { subTotal, taxAmount: totalTax }
}

export function QuotationsPage() {
  const { user } = useAuthStore()
  const { id } = useParams()
  const navigate = useNavigate()
  const { addToast } = useToast()
  const orgSettings = useOrgSettings()
  const isNew = !id || id === 'new'
  const draftKey = `crm:draft:${user?.companyId || 'company'}:${user?.id || 'user'}:quotes:new`

  const [mode, setMode] = useState<'list' | 'form' | 'view'>(id === 'new' ? 'form' : id ? 'view' : 'list')
  const [records, setRecords] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [search, setSearch] = useState('')
  const [stageFilter, setStageFilter] = useState('All')
  const [page, setPage] = useState(1)
  const [pagination, setPagination] = useState<any>(null)
  const [activeTab, setActiveTab] = useState('details')

  const [form, setForm] = useState<any>({
    subject: '', quoteNo: '', validUntil: '', quoteStage: '', carrier: '', inventoryManager: '',
    taxType: '', total: 0, subTotal: 0, discount: 0, discountPercent: 0, adjustment: 0,
    shipping: 0, shippingHandling: 0, taxAmount: 0, grandTotal: 0,
    currency: '', conversionRate: 1,
    accountId: '', contactId: '', potentialId: '',
    billingStreet: '', billingCity: '', billingState: '', billingCountry: '', billingPostalCode: '', billingPoBox: '',
    shippingStreet: '', shippingCity: '', shippingState: '', shippingCountry: '', shippingPostalCode: '', shippingPoBox: '',
    terms: '', description: '',
  })
  const [lineItems, setLineItems] = useState<any[]>([{ ...EMPTY_LINE, lineTotal: 0 }])

  const [accounts, setAccounts] = useState<any[]>([])
  const [contacts, setContacts] = useState<any[]>([])
  const [potentials, setPotentials] = useState<any[]>([])
  const [products, setProducts] = useState<any[]>([])
  const [services, setServices] = useState<any[]>([])
  const [team, setTeam] = useState<any[]>([])
  const [roles, setRoles] = useState<any[]>([])
  const [currencies, setCurrencies] = useState<any[]>([])
  const quoteCurrencies = useMemo(() => {
    return currencies.filter((currency: any) => currency.isActive !== false)
  }, [currencies])

  const [related, setRelated] = useState<any>({ stageHistory: [], salesOrders: [], invoices: [], comments: [] })
  const [comment, setComment] = useState('')
  const [addingComment, setAddingComment] = useState(false)
  const [attachPdf, setAttachPdf] = useState(true)

  useEffect(() => {
    Promise.all([
      api.list('accounts').then(r => setAccounts(r.data || [])).catch(() => {}),
      api.list('contacts').then(r => setContacts(r.data || [])).catch(() => {}),
      api.list('potentials').then(r => setPotentials(r.data || [])).catch(() => {}),
      api.list('products').then(r => setProducts(r.data || [])).catch(() => {}),
      api.list('services').then(r => setServices(r.data || [])).catch(() => {}),
      api.listAll('currencies').then(r => setCurrencies(r.data || r || [])).catch(() => {}),
      api.request<any>('/quotations/users').then(r => { setTeam(r.data || []); setRoles(r.roles || []) }).catch(() => {}),
    ])
  }, [])

  async function loadList() {
    setLoading(true)
    try {
      const params = new URLSearchParams({ page: String(page), limit: '25' })
      if (search) params.set('search', search)
      const res = await api.request<any>('/quotations?' + params.toString())
      setRecords(res.data || [])
      setPagination(res.pagination)
    } catch {}
    setLoading(false)
  }

  useEffect(() => { if (mode === 'list' || (!id && mode !== 'form')) loadList() }, [page, mode])

  async function loadRecord(recordId: string) {
    setLoading(true)
    try {
      const res = await api.request<any>(`/quotations/${recordId}`)
      const r = res
      setForm({
        subject: r.subject || '', quoteNo: r.quoteNo || '', validUntil: r.validUntil ? r.validUntil.split('T')[0] : '',
        quoteStage: r.quoteStage || '', carrier: r.carrier || '', inventoryManager: r.inventoryManager || '',
        taxType: r.taxType || '', total: r.total || 0, subTotal: r.subTotal || 0, discount: r.discount || 0,
        discountPercent: r.discountPercent || 0, adjustment: r.adjustment || 0, shipping: r.shipping || 0,
        shippingHandling: r.shippingHandling || 0, taxAmount: r.taxAmount || 0, grandTotal: r.grandTotal || 0,
        accountId: r.accountId || '', contactId: r.contactId || '', potentialId: r.potentialId || '',
        billingStreet: r.billingStreet || '', billingCity: r.billingCity || '', billingState: r.billingState || '',
        billingCountry: r.billingCountry || '', billingPostalCode: r.billingPostalCode || '', billingPoBox: r.billingPoBox || '',
        shippingStreet: r.shippingStreet || '', shippingCity: r.shippingCity || '', shippingState: r.shippingState || '',
        shippingCountry: r.shippingCountry || '', shippingPostalCode: r.shippingPostalCode || '', shippingPoBox: r.shippingPoBox || '',
        terms: r.terms || '', description: r.description || '',
        currency: r.currency || '', conversionRate: Number(r.conversionRate) || 1,
      })
      setLineItems((r.lineItems || []).map((i: any) => ({
        productId: i.productId || '', serviceId: i.serviceId || '', itemName: i.itemName || '',
        qty: Number(i.qty || 1), listPrice: Number(i.listPrice || 0), unitPrice: Number(i.unitPrice || 0),
        discount: Number(i.discount || 0), discountPercent: Number(i.discountPercent || 0),
        tax: Number(i.tax || 0), taxPercent: Number(i.taxPercent || 0),
        netPrice: Number(i.netPrice || 0), lineTotal: Number(i.lineTotal || 0), description: i.description || '',
        kind: i.serviceId ? 'service' : 'product',
      })))
      setRelated({
        stageHistory: r.stageHistory || [],
        salesOrders: r.salesOrders || [],
        invoices: r.invoices || [],
        comments: r.comments || [],
      })
      setMode(new URLSearchParams(window.location.search).get('edit') === 'true' ? 'form' : 'view')
    } catch (e: any) { addToast({ title: 'Could not load quotation', description: e?.message || 'Refresh the page and try again.', variant: 'destructive' }) }
    setLoading(false)
  }

  useEffect(() => {
    api.getOrgSettings().then((s: any) => {
      const t = s?.terms?.quote || ''
      const defaultCurrency = s?.defaultCurrency || orgSettings.defaultCurrency || 'USD'
      if (id === 'new') setForm((prev: any) => ({
        ...prev,
        terms: prev.terms || t,
        currency: prev.currency || defaultCurrency,
      }))
    }).catch(() => {})
  }, [id, orgSettings.defaultCurrency])

  useEffect(() => {
    if (id && id !== 'new') loadRecord(id)
    else if (id === 'new') {
      setMode('form')
      const saved = localStorage.getItem(draftKey)
      if (saved) try { const draft = JSON.parse(saved); setForm(draft.form); setLineItems(draft.lineItems); return } catch {}
      setForm((prev: any) => ({ ...prev, quoteNo: prev.quoteNo || 'QUO-' + Date.now(), currency: prev.currency || orgSettings.defaultCurrency || orgCurrency() }))
    }
  }, [id])

  useEffect(() => { if (isNew && mode === 'form') localStorage.setItem(draftKey, JSON.stringify({ form, lineItems })) }, [form, lineItems, isNew, mode])

  useEffect(() => {
    if (!isNew || form.currency) return
    setForm((prev: any) => ({ ...prev, currency: orgSettings.defaultCurrency || 'USD' }))
  }, [isNew, form.currency, orgSettings.defaultCurrency])

  useEffect(() => {
    if (!isNew || !form.currency) return
    const configured = currencies.find((currency: any) => currency.code === form.currency)
    if (configured && Number(configured.rate) > 0 && Number(form.conversionRate) === 1) {
      setForm((prev: any) => ({ ...prev, conversionRate: Number(configured.rate) }))
    }
  }, [currencies, form.currency, isNew])

  function updateForm(field: string, value: any) {
    setForm((prev: any) => ({ ...prev, [field]: value }))
  }

  function handleCurrencyChange(code: string) {
    const cur = quoteCurrencies.find(c => (c.code || c.name) === code)
    const rate = cur && Number(cur.rate) > 0 ? Number(cur.rate) : 1
    setForm((prev: any) => ({ ...prev, currency: code, conversionRate: rate }))
  }

  function updateLineItem(idx: number, field: string, value: any) {
    setLineItems((prev: any[]) => {
      const next = prev.map((item, i) => {
        if (i !== idx) return item
        if (field === 'discountPercent' && (value === 0 || value === '')) return { ...item, discountPercent: 0, discount: 0 }
        return { ...item, [field]: value }
      })
      const computed = next.map(i => calcItem(i))
      const totals = calcTotals(computed)
      setForm((f: any) => ({
        ...f,
        subTotal: totals.subTotal,
        taxAmount: totals.taxAmount,
        grandTotal: totals.subTotal + totals.taxAmount + Number(f.shipping || 0) + Number(f.shippingHandling || 0) + Number(f.adjustment || 0) - Number(f.discount || 0),
      }))
      return computed
    })
  }

  function addLineItem() {
    setLineItems((prev: any[]) => [...prev, { ...EMPTY_LINE, kind: 'product' }])
  }

  function addServiceLineItem() {
    setLineItems((prev: any[]) => [...prev, { ...EMPTY_LINE, kind: 'service' }])
  }

  function removeLineItem(idx: number) {
    setLineItems((prev: any[]) => {
      const next = prev.filter((_, i) => i !== idx)
      if (next.length === 0) next.push({ ...EMPTY_LINE })
      const computed = next.map(i => calcItem(i))
      const totals = calcTotals(computed)
      setForm((f: any) => ({
        ...f, subTotal: totals.subTotal, taxAmount: totals.taxAmount,
        grandTotal: totals.subTotal + totals.taxAmount + Number(f.shipping || 0) + Number(f.shippingHandling || 0) + Number(f.adjustment || 0) - Number(f.discount || 0),
      }))
      return computed
    })
  }

  function handleProductSelect(idx: number, productId: string) {
    const product = products.find(p => p.id === productId)
    if (product) {
      setLineItems((prev: any[]) => {
        const next = [...prev]
        next[idx] = calcItem({
          ...next[idx],
          productId, serviceId: '', kind: 'product',
          itemName: product.productName || product.productCode || '',
          listPrice: Number(product.unitPrice || product.listPrice || 0),
          unitPrice: Number(product.unitPrice || product.listPrice || 0),
        })
        const computed = next.map(i => calcItem(i))
        const totals = calcTotals(computed)
        setForm((f: any) => ({
          ...f, subTotal: totals.subTotal, taxAmount: totals.taxAmount,
          grandTotal: totals.subTotal + totals.taxAmount + Number(f.shipping || 0) + Number(f.shippingHandling || 0) + Number(f.adjustment || 0) - Number(f.discount || 0),
        }))
        return computed
      })
    }
  }

  function handleServiceSelect(idx: number, serviceId: string) {
    const service = services.find(s => s.id === serviceId)
    if (service) {
      setLineItems((prev: any[]) => {
        const next = [...prev]
        next[idx] = calcItem({
          ...next[idx],
          productId: '', serviceId, kind: 'service',
          itemName: service.serviceName || service.serviceNo || '',
          listPrice: Number(service.unitPrice || 0),
          unitPrice: Number(service.unitPrice || 0),
        })
        const computed = next.map(i => calcItem(i))
        const totals = calcTotals(computed)
        setForm((f: any) => ({
          ...f, subTotal: totals.subTotal, taxAmount: totals.taxAmount,
          grandTotal: totals.subTotal + totals.taxAmount + Number(f.shipping || 0) + Number(f.shippingHandling || 0) + Number(f.adjustment || 0) - Number(f.discount || 0),
        }))
        return computed
      })
    }
  }

  function toggleItemKind(idx: number, kind: 'product' | 'service') {
    setLineItems((prev: any[]) => {
      const next = [...prev]
      next[idx] = { ...next[idx], kind, productId: '', serviceId: '' }
      const computed = next.map(i => calcItem(i))
      const totals = calcTotals(computed)
      setForm((f: any) => ({
        ...f, subTotal: totals.subTotal, taxAmount: totals.taxAmount,
        grandTotal: totals.subTotal + totals.taxAmount + Number(f.shipping || 0) + Number(f.shippingHandling || 0) + Number(f.adjustment || 0) - Number(f.discount || 0),
      }))
      return computed
    })
  }

  async function handleSave() {
    if (!form.subject?.trim()) {
      addToast({ title: 'Subject required', description: 'Please enter a subject', variant: 'destructive' })
      return
    }
    setSaving(true)
    try {
      const payload = JSON.stringify({ ...form, lineItems: lineItems.map((i: any) => ({ ...i, id: undefined, kind: undefined })) })
      if (isNew) {
        await api.request('/quotations', { method: 'POST', body: payload })
        localStorage.removeItem(draftKey)
        addToast({ title: 'Created', description: 'Quotation created successfully', variant: 'success' })
      } else {
        await api.request(`/quotations/${id}`, { method: 'PUT', body: payload })
        addToast({ title: 'Saved', description: 'Quotation updated successfully', variant: 'success' })
      }
      navigate('/quotes')
    } catch (e: any) {
      addToast({ title: 'Error', description: e?.message || 'Failed to save quotation', variant: 'destructive' })
    }
    setSaving(false)
  }

  async function handleDelete() {
    if (!confirm('Delete this quotation?')) return
    try {
      await api.request(`/quotations/${id}`, { method: 'DELETE' })
      addToast({ title: 'Deleted', description: 'Quotation deleted' })
      navigate('/quotes')
    } catch (e: any) { addToast({ title: 'Could not delete quotation', description: e?.message || 'It may be referenced by another record.', variant: 'destructive' }) }
  }

  async function handleConvertInvoice() {
    if (!confirm('Convert this quotation to an Invoice?')) return
    try {
      const inv = await api.request(`/quotations/${id}/convert-invoice`, { method: 'POST' })
      addToast({ title: 'Invoice Created', description: `Invoice ${inv.invoiceNo || ''} created` })
      loadRecord(id!)
    } catch (e: any) { addToast({ title: 'Could not convert quotation', description: e?.message || 'Check that the quotation has complete customer and line-item information.', variant: 'destructive' }) }
  }

  async function handleConvertSalesOrder() {
    if (!confirm('Convert this quotation to a Sales Order?')) return
    try {
      const so = await api.request(`/quotations/${id}/convert-salesorder`, { method: 'POST' })
      addToast({ title: 'Sales Order Created', description: `Sales Order ${so.salesOrderNo || ''} created` })
      loadRecord(id!)
    } catch (e: any) { addToast({ title: 'Could not convert quotation', description: e?.message || 'Check that the quotation has complete customer and line-item information.', variant: 'destructive' }) }
  }

  async function handleAddComment() {
    if (!comment.trim()) return
    setAddingComment(true)
    try {
      const created = await api.request(`/quotations/${id}/comments`, { method: 'POST', body: JSON.stringify({ comment }) })
      setRelated((prev: any) => ({ ...prev, comments: [created, ...prev.comments] }))
      setComment('')
      addToast({ title: 'Comment added' })
    } catch (e: any) { addToast({ title: 'Could not add comment', description: e?.message || 'Enter a comment and try again.', variant: 'destructive' }) }
    setAddingComment(false)
  }

  function copyAddress(from: 'billing' | 'shipping', to: 'billing' | 'shipping') {
    const suffix = from.charAt(0).toUpperCase() + from.slice(1)
    const keys = ['street', 'city', 'state', 'country', 'postalCode', 'poBox'] as const
    const patch: any = {}
    keys.forEach(k => { patch[`${to}${k.charAt(0).toUpperCase() + k.slice(1)}`] = form[`${from}${k.charAt(0).toUpperCase() + k.slice(1)}`] || '' })
    setForm((prev: any) => ({ ...prev, ...patch }))
  }

  function pullAddressFrom(source: 'account' | 'contact') {
    const record = source === 'account' ? accounts.find(a => a.id === form.accountId) : contacts.find(c => c.id === form.contactId)
    if (!record) { addToast({ title: 'Info', description: source === 'account' ? 'Select an account first' : 'Select a contact first' }); return }
    const patch: any = {}
    if (source === 'account') {
      ;(['street', 'city', 'state', 'country', 'postalCode', 'poBox'] as const).forEach(k => {
        patch[`billing${k.charAt(0).toUpperCase() + k.slice(1)}`] = record[`billing${k.charAt(0).toUpperCase() + k.slice(1)}`] || ''
        patch[`shipping${k.charAt(0).toUpperCase() + k.slice(1)}`] = record[`shipping${k.charAt(0).toUpperCase() + k.slice(1)}`] || ''
      })
    } else {
      ;(['street', 'city', 'state', 'country', 'postalCode'] as const).forEach(k => {
        const v = record[`mailing${k.charAt(0).toUpperCase() + k.slice(1)}`] || ''
        patch[`billing${k.charAt(0).toUpperCase() + k.slice(1)}`] = v
        patch[`shipping${k.charAt(0).toUpperCase() + k.slice(1)}`] = v
      })
      patch['billingPoBox'] = record.mailingPoBox || ''
      patch['shippingPoBox'] = record.mailingPoBox || ''
    }
    setForm((prev: any) => ({ ...prev, ...patch }))
    addToast({ title: 'Address copied', description: `Copied from ${source === 'account' ? 'account' : 'contact'}` })
  }

  async function handleEmail() {
    const to = prompt('Send to email:')
    if (!to) return
    try {
      await api.request(`/quotations/${id}/email`, { method: 'POST', body: JSON.stringify({ to, attachPdf }) })
      addToast({ title: 'Sent', description: `Email logged to console for ${to}` })
    } catch (e: any) { addToast({ title: 'Could not send email', description: e?.message || 'Check the recipient and outgoing mail settings, then try again.', variant: 'destructive' }) }
  }

  async function handlePdf() {
    try { await api.openAuthenticatedFile(`/quotations/${id}/pdf?format=pdf`) }
    catch (e: any) { addToast({ title: 'PDF preview failed', description: e.message, variant: 'destructive' }) }
  }

  const selectedRecord = records.find(r => r.id === id)

  const fieldProps = { form, updateForm, accounts, contacts, potentials, products, team }

  const grandTotal = useMemo(() => {
    const st = lineItems.reduce((s, i) => s + i.lineTotal, 0)
    const tx = lineItems.reduce((s, i) => s + i.tax, 0)
    return st + tx + Number(form.shipping || 0) + Number(form.shippingHandling || 0) + Number(form.adjustment || 0) - Number(form.discount || 0)
  }, [lineItems, form.shipping, form.shippingHandling, form.adjustment, form.discount])

  if (loading && id && id !== 'new' && mode !== 'list') {
    return <div className="flex justify-center py-12"><Loader2 className="animate-spin h-8 w-8 text-primary" /></div>
  }

  if (mode === 'form') {
    return (
      <div className="p-4 md:p-6 max-w-5xl mx-auto space-y-6 pb-28 md:pb-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <button onClick={() => navigate('/quotes')} className="p-2 rounded-lg hover:bg-muted"><ArrowLeft size={20} /></button>
            <h1 className="text-xl md:text-2xl font-bold">{isNew ? 'New Quotation' : 'Edit Quotation'}</h1>
          </div>
          <div className="hidden md:flex items-center gap-2 flex-wrap">
            <Button variant="outline" onClick={() => navigate('/quotes')}>Cancel</Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? <Loader2 className="animate-spin mr-1 h-4 w-4" /> : <Save className="mr-1 h-4 w-4" />}
              Save
            </Button>
          </div>
        </div>
        <div className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-2 border-t bg-background/95 px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur md:hidden shadow-[0_-5px_20px_rgba(15,23,42,0.10)]">
          <Button className="min-w-[7rem] flex-1" variant="outline" onClick={() => navigate('/quotes')}>Cancel</Button>
          <Button className="min-w-[7rem] flex-1" onClick={handleSave} disabled={saving}>
            {saving ? <Loader2 className="animate-spin mr-1 h-4 w-4" /> : <Save className="mr-1 h-4 w-4" />}
            Save
          </Button>
        </div>

        <TabsRoot value={activeTab} onValueChange={setActiveTab}>
          <TabsList>
            <TabsTrigger value="details" className="data-[state=active]:border-blue-500 data-[state=active]:text-blue-600 dark:data-[state=active]:text-blue-400">
              <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-blue-500" />Details
            </TabsTrigger>
            <TabsTrigger value="items" className="data-[state=active]:border-violet-500 data-[state=active]:text-violet-600 dark:data-[state=active]:text-violet-400">
              <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-violet-500" />Line Items
            </TabsTrigger>
            <TabsTrigger value="address" className="data-[state=active]:border-emerald-500 data-[state=active]:text-emerald-600 dark:data-[state=active]:text-emerald-400">
              <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-emerald-500" />Address
            </TabsTrigger>
            <TabsTrigger value="terms" className="data-[state=active]:border-amber-500 data-[state=active]:text-amber-600 dark:data-[state=active]:text-amber-400">
              <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-amber-500" />Terms
            </TabsTrigger>
          </TabsList>

          <TabsContent value="details" className="space-y-6 mt-4">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              <FormField {...fieldProps} field="subject" type="text" />
              <FormField {...fieldProps} field="quoteNo" type="text" />
              <FormField {...fieldProps} field="validUntil" type="date" />
              <FormField {...fieldProps} field="quoteStage" type="select" options={STAGES} />
              <FormField {...fieldProps} field="carrier" type="text" />
              <FormField {...fieldProps} field="inventoryManager" type="text" />
              <FormField {...fieldProps} field="taxType" type="select" options={TAX_TYPES} />
              <FormField {...fieldProps} field="currency" type="select" options={quoteCurrencies.map((c: any) => c.code)} onSelect={handleCurrencyChange} />
              <FormField {...fieldProps} field="conversionRate" type="number" />
              <FormField {...fieldProps} field="accountId" type="lookup" />
              <FormField {...fieldProps} field="contactId" type="lookup" />
              <FormField {...fieldProps} field="potentialId" type="lookup" />
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1 block">Assigned To</label>
                <UserRoleSelect
                  value={form.assignedTo || ''}
                  users={team}
                  roles={roles}
                  onSelect={(v) => updateForm('assignedTo', v)}
                />
              </div>
            </div>
          </TabsContent>

          <TabsContent value="items" className="mt-4 space-y-4">
            <p className="text-sm text-muted-foreground">Each line item is split across two rows so all fields stay readable.</p>

            {lineItems.map((item, idx) => (
              <div key={idx} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-gradient-to-br from-slate-100 via-slate-50 to-slate-200 dark:from-slate-900 dark:via-slate-900/80 dark:to-slate-800 p-4 space-y-3 shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">Item #{idx + 1}</span>
                  <button onClick={() => removeLineItem(idx)} className="p-1.5 rounded-lg hover:bg-red-100 text-red-500 dark:hover:bg-red-900/40" title="Remove item">
                    <Trash2 size={15} />
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                  <div className="md:col-span-5">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[11px] font-semibold text-slate-900 dark:text-slate-100">Product / Service</span>
                      <div className="inline-flex rounded-md border border-slate-300 dark:border-slate-700 text-[11px] overflow-hidden">
                        <button
                          type="button"
                          onClick={() => toggleItemKind(idx, 'product')}
                          className={cn('px-2 py-0.5', item.kind === 'product' ? 'bg-violet-600 text-white' : 'bg-slate-100 hover:bg-slate-200 text-slate-700')}
                        >Product</button>
                        <button
                          type="button"
                          onClick={() => toggleItemKind(idx, 'service')}
                          className={cn('px-2 py-0.5', item.kind === 'service' ? 'bg-violet-600 text-white' : 'bg-slate-100 hover:bg-slate-200 text-slate-700')}
                        >Service</button>
                      </div>
                    </div>
                    {item.kind === 'service'
                      ? <ServiceSearchSelect value={item.serviceId} services={services} onSelect={(v) => handleServiceSelect(idx, v)} inputClassName={ITEM_INPUT} />
                      : <ProductSearchSelect value={item.productId} products={products} onSelect={(v) => handleProductSelect(idx, v)} inputClassName={ITEM_INPUT} />}
                  </div>
                  <div className="md:col-span-3">
                    <label className={ITEM_LABEL}>Item Name</label>
                    <Input className={ITEM_INPUT} value={item.itemName} onChange={e => updateLineItem(idx, 'itemName', e.target.value)} placeholder="Item name" />
                  </div>
                  <div className="md:col-span-4">
                    <label className={ITEM_LABEL}>Description</label>
                    <Input className={ITEM_INPUT} value={item.description || ''} onChange={e => updateLineItem(idx, 'description', e.target.value)} placeholder="Description" />
                  </div>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-3">
                  <div>
                    <label className={ITEM_LABEL}>Qty</label>
                    <Input type="number" min="0" step="1" className={ITEM_INPUT} value={item.qty} onChange={e => updateLineItem(idx, 'qty', parseInt(e.target.value) || 0)} />
                  </div>
                  <div>
                    <label className={ITEM_LABEL}>Rate</label>
                    <Input type="number" step="0.01" className={ITEM_INPUT} value={item.unitPrice} onChange={e => updateLineItem(idx, 'unitPrice', parseFloat(e.target.value) || 0)} />
                  </div>
                  <div>
                    <label className={ITEM_LABEL}>Disc %</label>
                    <Input type="number" step="0.01" min="0" max="100" className={ITEM_INPUT} value={item.discountPercent} onChange={e => updateLineItem(idx, 'discountPercent', parseFloat(e.target.value) || 0)} />
                  </div>
                  <div>
                    <label className={ITEM_LABEL}>Disc</label>
                    <Input type="number" step="0.01" min="0" className={ITEM_INPUT} value={item.discount} onChange={e => updateLineItem(idx, 'discount', parseFloat(e.target.value) || 0)} />
                  </div>
                  <div>
                    <label className={ITEM_LABEL}>Tax %</label>
                    <Input type="number" step="0.01" min="0" max="100" className={ITEM_INPUT} value={item.taxPercent} onChange={e => updateLineItem(idx, 'taxPercent', parseFloat(e.target.value) || 0)} />
                  </div>
                  <div>
                    <label className={ITEM_LABEL}>Tax</label>
                    <div className={ITEM_VALUE}>{item.tax.toFixed(2)}</div>
                  </div>
                  <div>
                    <label className={ITEM_LABEL}>Net Price</label>
                    <div className={ITEM_VALUE}>{item.netPrice.toFixed(2)}</div>
                  </div>
                  <div>
                    <label className={ITEM_LABEL}>Total</label>
                    <div className={cn(ITEM_VALUE, 'font-semibold text-indigo-600 bg-indigo-50 border-indigo-200 dark:text-indigo-300 dark:bg-indigo-900/30 dark:border-indigo-800')}>{item.lineTotal.toFixed(2)}</div>
                  </div>
                </div>
              </div>
            ))}

            {lineItems.length === 0 && (
              <div className="text-sm text-muted-foreground border border-dashed rounded-xl p-6 text-center">No line items yet. Click "Add Item" or "Add Service" to start.</div>
            )}

            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={addLineItem}><Plus className="mr-1 h-4 w-4" />Add Item</Button>
              <Button variant="outline" size="sm" onClick={addServiceLineItem}><Plus className="mr-1 h-4 w-4" />Add Service</Button>
            </div>

            <div className="flex justify-end">
              <div className="w-72 space-y-1 text-sm">
                <div className="flex justify-between py-1"><span>Sub Total:</span><span className="font-medium">{lineItems.reduce((s, i) => s + i.lineTotal, 0).toFixed(2)}</span></div>
                <div className="flex justify-between py-1">
                  <span>Discount:</span>
                  <Input type="number" step="0.01" className="h-7 w-24 text-xs text-right inline-block" value={form.discount} onChange={e => updateForm('discount', parseFloat(e.target.value) || 0)} />
                </div>
                <div className="flex justify-between py-1"><span>Tax:</span><span className="font-medium">{lineItems.reduce((s, i) => s + i.tax, 0).toFixed(2)}</span></div>
                <div className="flex justify-between py-1">
                  <span>Shipping:</span>
                  <Input type="number" step="0.01" className="h-7 w-24 text-xs text-right inline-block" value={form.shipping} onChange={e => updateForm('shipping', parseFloat(e.target.value) || 0)} />
                </div>
                <div className="flex justify-between py-1">
                  <span>Adjustment:</span>
                  <Input type="number" step="0.01" className="h-7 w-24 text-xs text-right inline-block" value={form.adjustment} onChange={e => updateForm('adjustment', parseFloat(e.target.value) || 0)} />
                </div>
                <div className="flex justify-between py-2 border-t text-lg font-bold">{'Grand Total:'}<span>{grandTotal.toFixed(2)}</span></div>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="address" className="mt-4">
            <div className="flex flex-wrap gap-2 mb-4">
              <Button variant="outline" size="sm" onClick={() => copyAddress('billing', 'shipping')}><Copy className="mr-1 h-3.5 w-3.5" />Copy Billing → Shipping</Button>
              <Button variant="outline" size="sm" onClick={() => copyAddress('shipping', 'billing')}><Copy className="mr-1 h-3.5 w-3.5" />Copy Shipping → Billing</Button>
              <Button variant="outline" size="sm" onClick={() => pullAddressFrom('account')}><Building2 className="mr-1 h-3.5 w-3.5" />From Account</Button>
              <Button variant="outline" size="sm" onClick={() => pullAddressFrom('contact')}><Users className="mr-1 h-3.5 w-3.5" />From Contact</Button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-4">
                <h3 className="font-semibold text-sm">Billing Address</h3>
                <FormField {...fieldProps} field="billingStreet" type="textarea" label="Street" />
                <div className="grid grid-cols-2 gap-2">
                  <FormField {...fieldProps} field="billingCity" type="text" label="City" />
                  <FormField {...fieldProps} field="billingState" type="text" label="State" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <FormField {...fieldProps} field="billingPostalCode" type="text" label="Postal Code" />
                  <FormField {...fieldProps} field="billingCountry" type="text" label="Country" />
                </div>
                <FormField {...fieldProps} field="billingPoBox" type="text" label="PO Box" />
              </div>
              <div className="space-y-4">
                <h3 className="font-semibold text-sm">Shipping Address</h3>
                <FormField {...fieldProps} field="shippingStreet" type="textarea" label="Street" />
                <div className="grid grid-cols-2 gap-2">
                  <FormField {...fieldProps} field="shippingCity" type="text" label="City" />
                  <FormField {...fieldProps} field="shippingState" type="text" label="State" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <FormField {...fieldProps} field="shippingPostalCode" type="text" label="Postal Code" />
                  <FormField {...fieldProps} field="shippingCountry" type="text" label="Country" />
                </div>
                <FormField {...fieldProps} field="shippingPoBox" type="text" label="PO Box" />
              </div>
            </div>
          </TabsContent>

          <TabsContent value="terms" className="mt-4 space-y-4">
            <FormField {...fieldProps} field="terms" type="textarea" label="Terms & Conditions" />
            <FormField {...fieldProps} field="description" type="textarea" label="Description" />
          </TabsContent>
        </TabsRoot>
      </div>
    )
  }

  if (mode === 'view' && id) {
    const r = form
    return (
      <div className="p-4 md:p-6 max-w-5xl mx-auto space-y-6">
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div className="flex items-center gap-4">
            <button onClick={() => navigate('/quotes')} className="p-2 rounded-lg hover:bg-muted"><ArrowLeft size={20} /></button>
            <div>
              <h1 className="text-2xl font-bold">{r.subject || 'Quotation'}</h1>
              <p className="text-sm text-muted-foreground">{r.quoteNo}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className={`text-xs px-2 py-1 rounded-full font-medium ${r.quoteStage === 'Accepted' ? 'bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300' : r.quoteStage === 'Rejected' ? 'bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-300' : 'bg-blue-100 text-blue-700 dark:bg-blue-900 dark:text-blue-300'}`}>
              {r.quoteStage || 'Draft'}
            </span>
            <div className="hidden md:flex items-center gap-2 flex-wrap">
              <Button variant="outline" size="sm" onClick={() => setMode('form')}><FileText className="mr-1 h-4 w-4" />Edit</Button>
              <Button variant="outline" size="sm" onClick={handlePdf}><FileDown className="mr-1 h-4 w-4" />PDF</Button>
              <Button variant="outline" size="sm" onClick={handleEmail}><Mail className="mr-1 h-4 w-4" />Email</Button>
              <label className="inline-flex h-9 items-center gap-1.5 rounded-md border px-2 text-xs font-medium"><input type="checkbox" checked={attachPdf} onChange={e => setAttachPdf(e.target.checked)} /> Attach PDF</label>
              <Button variant="outline" size="sm" onClick={handleConvertSalesOrder}><ShoppingCart className="mr-1 h-4 w-4" />Sales Order</Button>
              <Button variant="outline" size="sm" onClick={handleConvertInvoice}><Printer className="mr-1 h-4 w-4" />Invoice</Button>
              <Button variant="outline" size="sm" className="text-red-500" onClick={handleDelete}><Trash2 className="mr-1 h-4 w-4" />Delete</Button>
            </div>
            <MobileActionMenu
              className="md:hidden"
              items={[
                { key: 'edit', label: 'Edit', icon: FileText, onClick: () => setMode('form') },
                { key: 'pdf', label: 'PDF', icon: FileDown, onClick: handlePdf },
                { key: 'email', label: 'Email', icon: Mail, onClick: handleEmail },
                { key: 'attach', label: attachPdf ? 'Remove PDF attach' : 'Attach PDF', icon: FileDown, onClick: () => setAttachPdf(v => !v) },
                { key: 'so', label: 'Sales Order', icon: ShoppingCart, onClick: handleConvertSalesOrder },
                { key: 'invoice', label: 'Invoice', icon: Printer, onClick: handleConvertInvoice },
                { key: 'delete', label: 'Delete', icon: Trash2, onClick: handleDelete, destructive: true, separatorBefore: true },
              ]}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 space-y-4">
            <div className="rounded-xl border bg-card p-4">
              <h3 className="font-semibold mb-3">Line Items</h3>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-muted-foreground">
                    <th className="p-2 text-left">#</th>
                    <th className="p-2 text-left">Item</th>
                    <th className="p-2 text-right">Qty</th>
                    <th className="p-2 text-right">Rate</th>
                    <th className="p-2 text-right">Disc</th>
                    <th className="p-2 text-right">Tax</th>
                    <th className="p-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {lineItems.map((item, idx) => (
                    <tr key={idx} className="border-b">
                      <td className="p-2 text-muted-foreground">{idx + 1}</td>
                      <td className="p-2 font-medium">{item.itemName}</td>
                      <td className="p-2 text-right">{item.qty}</td>
                      <td className="p-2 text-right">{Number(item.unitPrice).toFixed(2)}</td>
                      <td className="p-2 text-right">{Number(item.discount || 0).toFixed(2)}</td>
                      <td className="p-2 text-right">{Number(item.tax || 0).toFixed(2)}</td>
                      <td className="p-2 text-right font-medium">{Number(item.lineTotal).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="space-y-4">
            <div className="rounded-xl border bg-card p-4 space-y-2 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">Sub Total</span><span>{Number(r.subTotal || 0).toFixed(2)}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Discount</span><span>{Number(r.discount || 0).toFixed(2)}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Tax</span><span>{Number(r.taxAmount || 0).toFixed(2)}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Shipping</span><span>{Number(r.shipping || 0).toFixed(2)}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Adjustment</span><span>{Number(r.adjustment || 0).toFixed(2)}</span></div>
              <div className="flex justify-between border-t pt-2 text-lg font-bold">Grand Total<span>{Number(r.grandTotal || 0).toFixed(2)} {r.currency || ''}</span></div>
            </div>
            <div className="rounded-xl border bg-card p-4 text-sm space-y-1">
              <h4 className="font-semibold mb-2">Details</h4>
              <p><span className="text-muted-foreground">Stage:</span> {r.quoteStage || 'N/A'}</p>
              <p><span className="text-muted-foreground">Valid Until:</span> {r.validUntil ? formatDate(r.validUntil) : 'N/A'}</p>
              <p><span className="text-muted-foreground">Carrier:</span> {r.carrier || 'N/A'}</p>
              <p><span className="text-muted-foreground">Currency:</span> {r.currency || 'N/A'}{r.conversionRate && Number(r.conversionRate) !== 1 ? ` (rate ${r.conversionRate})` : ''}</p>
              <p><span className="text-muted-foreground">Tax Type:</span> {r.taxType || 'N/A'}</p>
            </div>
            {r.terms && <div className="rounded-xl border bg-card p-4 text-sm"><h4 className="font-semibold mb-1">Terms</h4><p className="text-muted-foreground">{r.terms}</p></div>}
            {r.description && <div className="rounded-xl border bg-card p-4 text-sm"><h4 className="font-semibold mb-1">Description</h4><p className="text-muted-foreground">{r.description}</p></div>}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="rounded-xl border bg-card p-4">
            <h3 className="font-semibold mb-3 flex items-center gap-2"><History size={16} />Quote Stage History</h3>
            {related.stageHistory.length === 0 ? (
              <p className="text-sm text-muted-foreground">No stage changes recorded.</p>
            ) : (
              <ol className="relative border-l border-muted ml-2 space-y-4">
                {related.stageHistory.map((h: any, idx: number) => (
                  <li key={idx} className="ml-4">
                    <div className="absolute -left-[5px] mt-1.5 w-2 h-2 rounded-full bg-blue-500" />
                    <p className="text-sm font-medium">{h.stage}</p>
                    <p className="text-xs text-muted-foreground">{h.changedByName || 'Unknown'} · {formatDateTime(h.createdAt)}</p>
                  </li>
                ))}
              </ol>
            )}
          </div>

          <div className="rounded-xl border bg-card p-4">
            <h3 className="font-semibold mb-3 flex items-center gap-2"><ShoppingCart size={16} />Related Sales Orders</h3>
            {related.salesOrders.length === 0 ? (
              <p className="text-sm text-muted-foreground">No sales orders from this quote.</p>
            ) : (
              <div className="space-y-2">
                {related.salesOrders.map((so: any) => (
                  <div key={so.id} className="flex items-center justify-between text-sm border rounded-lg px-3 py-2">
                    <div>
                      <p className="font-medium">{so.salesOrderNo || so.subject}</p>
                      <p className="text-xs text-muted-foreground">{so.soStatus || 'Created'} · {formatDate(so.createdAt)}</p>
                    </div>
                    <span className="font-semibold">${Number(so.grandTotal || 0).toFixed(2)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border bg-card p-4">
            <h3 className="font-semibold mb-3 flex items-center gap-2"><Printer size={16} />Related Invoices</h3>
            {related.invoices.length === 0 ? (
              <p className="text-sm text-muted-foreground">No invoices from this quote.</p>
            ) : (
              <div className="space-y-2">
                {related.invoices.map((inv: any) => (
                  <div key={inv.id} className="flex items-center justify-between text-sm border rounded-lg px-3 py-2">
                    <div>
                      <p className="font-medium">{inv.invoiceNo || inv.subject}</p>
                      <p className="text-xs text-muted-foreground">{inv.invoiceStatus || 'Created'} · {formatDate(inv.createdAt)}</p>
                    </div>
                    <span className="font-semibold">${Number(inv.grandTotal || 0).toFixed(2)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="rounded-xl border bg-card p-4">
          <h3 className="font-semibold mb-3 flex items-center gap-2"><MessageSquare size={16} />Comments</h3>
          <div className="flex gap-2 mb-4">
            <Input
              placeholder="Add a comment..."
              value={comment}
              onChange={e => setComment(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleAddComment()}
              className="h-9"
            />
            <Button variant="outline" size="sm" onClick={handleAddComment} disabled={addingComment || !comment.trim()}>
              {addingComment ? <Loader2 className="animate-spin h-3.5 w-3.5" /> : 'Post'}
            </Button>
          </div>
          {related.comments.length === 0 ? (
            <p className="text-sm text-muted-foreground">No comments yet.</p>
          ) : (
            <div className="space-y-3">
              {related.comments.map((c: any) => (
                <div key={c.id} className="border rounded-lg px-3 py-2">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-semibold">{c.userName || 'Unknown'}</span>
                    <span className="text-xs text-muted-foreground">{formatDateTime(c.createdAt)}</span>
                  </div>
                  <p className="text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap">{c.comment}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    )
  }

  const handleSearch = () => { setPage(1); loadList() }
  const stageCounts = records.reduce((counts: Record<string, number>, record: any) => {
    const stage = record.quoteStage || 'Draft'
    counts[stage] = (counts[stage] || 0) + 1
    return counts
  }, {})
  const visibleRecords = stageFilter === 'All' ? records : records.filter(record => (record.quoteStage || 'Draft') === stageFilter)
  const totalQuotes = pagination?.total ?? records.length
  const pipelineValue = records.reduce((sum, record) => sum + (Number(record.grandTotal) || 0), 0)
  const draftCount = stageCounts.Draft || 0
  const now = Date.now()
  const weekFromNow = now + 7 * 86400000
  const expiringCount = records.filter(record => {
    const due = record.validUntil ? new Date(record.validUntil).getTime() : NaN
    return Number.isFinite(due) && due >= now && due <= weekFromNow
  }).length
  const currencyLabel = records.find(record => record.currency)?.currency || orgSettings.defaultCurrency || orgCurrency()
  const currentPage = pagination?.page || page
  const totalPages = Math.max(1, pagination?.totalPages || 1)
  const pageLimit = pagination?.limit || 25
  const firstRecord = totalQuotes === 0 ? 0 : (currentPage - 1) * pageLimit + 1
  const lastRecord = Math.min(currentPage * pageLimit, totalQuotes)

  const standardColumns = [
    { key: 'quoteNo', label: 'Quote No', sortable: true, render: (value: any) => <span className="font-semibold">{value || '—'}</span> },
    { key: 'subject', label: 'Subject', sortable: true },
    { key: 'grandTotal', label: 'Amount', sortable: true, className: 'text-right', render: (value: any, row: any) => <span className="font-semibold tabular-nums">{Number(value || 0).toFixed(2)} {row.currency || ''}</span> },
    { key: 'quoteStage', label: 'Stage', sortable: true, render: (value: any) => <span className="inline-flex rounded-full bg-blue-100 px-2.5 py-1 text-xs font-semibold text-blue-700 dark:bg-blue-900/40 dark:text-blue-300">{value || 'Draft'}</span> },
    { key: 'validUntil', label: 'Valid Until', sortable: true, render: (value: any) => <span className="text-muted-foreground">{value ? formatDate(value) : '—'}</span> },
    { key: 'createdAt', label: 'Created', sortable: true, render: (value: any) => <span className="text-muted-foreground">{value ? formatDate(value) : '—'}</span> },
  ]

  return (
    <div className="w-full min-w-0 space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-xl font-bold tracking-tight md:text-2xl">Quotations</h1><p className="mt-1 text-sm text-muted-foreground">Manage quotations</p></div>
        <Button size="sm" onClick={() => navigate('/quotes/new')}><Plus className="mr-1.5 h-4 w-4" />New Quotation</Button>
      </div>
      <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3 shadow-sm">
        <div className="relative min-w-[220px] max-w-sm flex-1"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"/><Input value={search} onChange={event => setSearch(event.target.value)} onKeyDown={event => event.key === 'Enter' && handleSearch()} placeholder="Search quote number or subject…" className="h-9 pl-9"/></div>
        <Button variant="outline" size="sm" onClick={handleSearch}>Search</Button>
      </div>
      <DataTable columns={standardColumns} data={records} loading={loading} pagination={pagination} onPageChange={setPage} onRowClick={record => navigate(`/quotes/${record.id}`)} emptyMessage="No quotations found" />
    </div>
  )

  /* Legacy presentation retained below for reference while all modules use the standard table above. */

  const stageStyle = (stage: string) => {
    if (stage === 'Accepted') return 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
    if (stage === 'Rejected') return 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
    if (stage === 'Draft') return 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
    if (stage === 'Delivered') return 'bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300'
    return 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
  }

  const avatarStyle = (index: number) => [
    'from-indigo-500 to-indigo-700', 'from-amber-400 to-orange-600', 'from-emerald-400 to-teal-600', 'from-violet-500 to-purple-700',
  ][index % 4]

  return (
    <div className="mx-auto w-full max-w-[1320px] space-y-5 p-4 md:p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Quotations</h1>
          <p className="mt-1 text-sm text-muted-foreground">Track every quote from first draft to signed deal.</p>
        </div>
        <Button onClick={() => navigate('/quotes/new')} className="h-10 rounded-lg bg-gradient-to-b from-indigo-600 to-indigo-700 px-4 shadow-lg shadow-indigo-500/20 hover:from-indigo-700 hover:to-indigo-800"><Plus className="mr-1.5 h-4 w-4" />New Quotation</Button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: 'Total quotations', value: totalQuotes.toLocaleString(), note: 'All time', icon: FileText, iconClass: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300' },
          { label: 'Pipeline value', value: `${pipelineValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currencyLabel}`, note: 'Current page', icon: DollarSign, iconClass: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' },
          { label: 'Still in draft', value: draftCount.toLocaleString(), note: draftCount ? 'Needs action' : 'Up to date', icon: Clock3, iconClass: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300' },
          { label: 'Expiring this week', value: expiringCount ? expiringCount.toLocaleString() : '—', note: expiringCount ? 'Review soon' : 'No due dates', icon: CheckCircle2, iconClass: 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300' },
        ].map(({ label, value, note, icon: Icon, iconClass }) => <div key={label} className="rounded-xl border bg-card p-4 shadow-sm"><div className="mb-3 flex items-center justify-between"><span className={cn('grid h-8 w-8 place-items-center rounded-lg', iconClass)}><Icon size={16} /></span><span className="rounded-md bg-muted px-2 py-1 text-[10px] font-bold text-muted-foreground">{note}</span></div><p className="text-xl font-extrabold tracking-tight">{value}</p><p className="mt-0.5 text-xs font-medium text-muted-foreground">{label}</p></div>)}
      </div>

      <div className="overflow-hidden rounded-2xl border bg-card shadow-sm">
        <div className="flex flex-wrap items-center gap-3 border-b p-4">
          <div className="relative min-w-[240px] flex-1">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="Search by quote no. or subject…" value={search} onChange={e => setSearch(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleSearch()} className="h-10 rounded-lg bg-muted/40 pl-9 shadow-none" />
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto">
            {['All', 'Created', 'Draft'].map(filter => <button key={filter} type="button" onClick={() => setStageFilter(filter)} className={cn('whitespace-nowrap rounded-lg border px-3 py-2 text-xs font-semibold text-muted-foreground transition hover:border-indigo-500 hover:text-indigo-700', stageFilter === filter && 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300')} >{filter} <span className="ml-1 opacity-60">{filter === 'All' ? records.length : stageCounts[filter] || 0}</span></button>)}
          </div>
          <button type="button" title="Apply search" onClick={handleSearch} className="grid h-10 w-10 place-items-center rounded-lg border text-muted-foreground transition hover:border-indigo-500 hover:text-indigo-700"><SlidersHorizontal size={16} /></button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px]">
            <thead><tr className="border-b bg-muted/40 text-left text-[10px] font-bold uppercase tracking-[0.07em] text-muted-foreground"><th className="px-5 py-3.5">Quote No.</th><th className="px-5 py-3.5">Subject</th><th className="px-5 py-3.5 text-right">Amount</th><th className="px-5 py-3.5">Stage</th><th className="px-5 py-3.5">Valid Until</th><th className="px-5 py-3.5">Created</th><th className="w-32 px-5 py-3.5" /></tr></thead>
            <tbody>
              {loading ? <tr><td colSpan={7} className="py-16 text-center"><span className="inline-flex items-center gap-2 text-sm text-muted-foreground"><Loader2 size={18} className="animate-spin" />Loading quotations…</span></td></tr> : visibleRecords.length === 0 ? <tr><td colSpan={7} className="py-16 text-center text-sm text-muted-foreground">No quotations found</td></tr> : visibleRecords.map((record, index) => {
                const stage = record.quoteStage || 'Draft'
                const initials = String(record.subject || 'Quotation').split(/\s+/).slice(0, 2).map((word: string) => word[0]).join('').toUpperCase()
                return <tr key={record.id} onClick={() => navigate(`/quotes/${record.id}`)} className="group cursor-pointer border-b last:border-0 transition hover:bg-indigo-50/30 dark:hover:bg-indigo-500/5">
                  <td className="px-5 py-3.5"><span className="rounded-md bg-indigo-50 px-2.5 py-1.5 font-mono text-xs font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">{record.quoteNo || '—'}</span></td>
                  <td className="px-5 py-3.5"><div className="flex items-center gap-3"><span className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-gradient-to-br text-xs font-bold text-white', avatarStyle(index))}>{initials || 'Q'}</span><div><p className="text-sm font-semibold">{record.subject || 'Untitled quotation'}</p><p className="mt-0.5 text-xs text-muted-foreground">{record.accountName || record.contactName || 'Direct quote'}</p></div></div></td>
                  <td className="px-5 py-3.5 text-right font-mono text-sm font-semibold">{Number(record.grandTotal || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} <span className="text-[10px] font-medium text-muted-foreground">{record.currency || ''}</span></td>
                  <td className="px-5 py-3.5"><span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold', stageStyle(stage))}><span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />{stage}</span></td>
                  <td className="px-5 py-3.5 text-sm text-muted-foreground">{record.validUntil ? formatDate(record.validUntil) : '—'}</td>
                  <td className="px-5 py-3.5 text-sm text-muted-foreground">{record.createdAt ? formatDate(record.createdAt) : '—'}</td>
                  <td className="px-5 py-3.5" onClick={event => event.stopPropagation()}><div className="flex justify-end gap-1 opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100"><button title="View" onClick={() => navigate(`/quotes/${record.id}`)} className="grid h-8 w-8 place-items-center rounded-lg border text-muted-foreground hover:border-indigo-500 hover:bg-indigo-50 hover:text-indigo-700"><Eye size={14} /></button><button title="Edit" onClick={() => navigate(`/quotes/${record.id}?edit=true`)} className="grid h-8 w-8 place-items-center rounded-lg border text-muted-foreground hover:border-indigo-500 hover:bg-indigo-50 hover:text-indigo-700"><Pencil size={14} /></button><button title="More" className="grid h-8 w-8 place-items-center rounded-lg border text-muted-foreground hover:border-indigo-500 hover:bg-indigo-50 hover:text-indigo-700"><MoreVertical size={14} /></button></div></td>
                </tr>
              })}
            </tbody>
          </table>
        </div>

        {totalQuotes > 0 && <div className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3.5"><p className="text-xs text-muted-foreground">Showing <b className="text-foreground">{firstRecord}–{lastRecord}</b> of <b className="text-foreground">{totalQuotes}</b> records</p><div className="flex items-center gap-1">{[{ icon: ChevronsLeft, page: 1, label: 'First' }, { icon: ChevronLeft, page: currentPage - 1, label: 'Previous' }].map(({ icon: Icon, page: target, label }) => <button key={label} type="button" title={label} disabled={currentPage <= 1} onClick={() => setPage(target)} className="grid h-8 w-8 place-items-center rounded-lg border text-muted-foreground disabled:opacity-40"><Icon size={14} /></button>)}<span className="grid h-8 min-w-8 place-items-center rounded-lg bg-indigo-700 px-2 text-xs font-bold text-white">{currentPage}</span>{[{ icon: ChevronRight, page: currentPage + 1, label: 'Next' }, { icon: ChevronsRight, page: totalPages, label: 'Last' }].map(({ icon: Icon, page: target, label }) => <button key={label} type="button" title={label} disabled={currentPage >= totalPages} onClick={() => setPage(target)} className="grid h-8 w-8 place-items-center rounded-lg border text-muted-foreground disabled:opacity-40"><Icon size={14} /></button>)}</div></div>}
      </div>
    </div>
  )
}
