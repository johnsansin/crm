'use client'

import { useState, useMemo, useEffect } from 'react'
import { useParams, useNavigate, useSearchParams } from '@/lib/navigation'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { useToast } from '@/lib/toast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select'
import { DataTable } from '@/components/ui/data-table'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Plus, Search, RefreshCw, Pencil, Trash2, Eye, CheckCircle2, Receipt, BarChart3, FileText, X, ArrowLeft, Printer, AlertTriangle, CalendarRange } from 'lucide-react'
import { formatMoney, formatDate, formatDateTime } from '@/lib/org-format'

const VOUCHER_TYPES = ['SALARY', 'EXPENSE', 'INCOME', 'JOURNAL', 'PAYMENT', 'RECEIPT', 'CONTRA']

const TYPE_TEMPLATES: Record<string, { debitCode: string; creditCode: string }> = {
  SALARY: { debitCode: '5000-Salary Expense', creditCode: '1010-Bank' },
  EXPENSE: { debitCode: '5100-General Expense', creditCode: '1010-Bank' },
  INCOME: { debitCode: '1010-Bank', creditCode: '4000-Sales Income' },
  PAYMENT: { debitCode: '2000-Accounts Payable', creditCode: '1010-Bank' },
  RECEIPT: { debitCode: '1010-Bank', creditCode: '1100-Accounts Receivable' },
  CONTRA: { debitCode: '1000-Cash', creditCode: '1010-Bank' },
  JOURNAL: { debitCode: '', creditCode: '' },
}

const EMPTY_LINE = { glAccountId: '', description: '', debit: '', credit: '', accountId: '', productId: '' }

function todayIso() {
  return new Date().toISOString().slice(0, 10)
}

function monthStartIso() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
}

export function GLVouchersPage() {
  const { id } = useParams()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { addToast } = useToast()

  const [tab, setTab] = useState<'vouchers' | 'report'>('vouchers')
  const editingExisting = !!id && id !== 'new' && searchParams.get('edit') === 'true'
  const mode: 'list' | 'form' | 'view' = !id ? 'list' : id === 'new' ? 'form' : editingExisting ? 'form' : 'view'
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [page, setPage] = useState(1)
  const [rangeFrom, setRangeFrom] = useState(monthStartIso())
  const [rangeTo, setRangeTo] = useState(todayIso())
  const [deleteTarget, setDeleteTarget] = useState<any>(null)
  const [modifyTarget, setModifyTarget] = useState<any>(null)
  const [form, setForm] = useState<any>({
    id: '', voucherType: 'EXPENSE', voucherNo: '', voucherDate: todayIso(),
    reference: '', narration: '', accountId: '', productId: '', employeeId: '', vendorId: '', contactId: '',
  })
  const [lines, setLines] = useState<any[]>([{ ...EMPTY_LINE }, { ...EMPTY_LINE }])
  const [saving, setSaving] = useState(false)
  const [viewVoucher, setViewVoucher] = useState<any>(null)
  const [ledgerAccountId, setLedgerAccountId] = useState('')

  const accountsQuery = useQuery({ queryKey: ['gl', 'accounts'], queryFn: () => api.glAccounts(), refetchOnMount: 'always' })
  const glAccounts = accountsQuery.data?.data || []
  const activeAccounts = useMemo(() => glAccounts.filter(a => a.isActive), [glAccounts])

  const optionsQuery = useQuery({
    queryKey: ['gl', 'options'],
    queryFn: async () => {
      const [accounts, products, users, vendors] = await Promise.all([
        api.list('accounts', { limit: '1000' }).catch(() => ({ data: [] })),
        api.list('products', { limit: '1000' }).catch(() => ({ data: [] })),
        api.request<any>('/users').catch(() => ({ data: [] })),
        api.list('vendors', { limit: '1000' }).catch(() => ({ data: [] })),
      ])
      return {
        accounts: accounts.data || [],
        products: products.data || [],
        users: users.data || users || [],
        vendors: vendors.data || [],
      }
    },
    enabled: mode === 'form' || mode === 'view',
  })

  const vouchersQuery = useQuery({
    queryKey: ['gl', 'vouchers', page, typeFilter, statusFilter, search],
    queryFn: () => api.glVouchers({
      page: String(page), limit: '25',
      ...(typeFilter ? { type: typeFilter } : {}),
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(search ? { search } : {}),
    }),
    enabled: mode === 'list',
    refetchOnMount: 'always',
  })

  const reportQuery = useQuery({
    queryKey: ['gl', 'report', ledgerAccountId, rangeFrom, rangeTo],
    queryFn: () => api.glReport({
      ...(ledgerAccountId ? { accountId: ledgerAccountId } : {}),
      ...(rangeFrom ? { from: rangeFrom } : {}),
      ...(rangeTo ? { to: rangeTo } : {}),
    }),
    enabled: tab === 'report',
    refetchOnMount: 'always',
  })

  const receivablesQuery = useQuery({
    queryKey: ['gl', 'receivables'],
    queryFn: () => api.glReceivables(),
    enabled: tab === 'report',
    refetchOnMount: 'always',
  })

  useEffect(() => {
    if (mode !== 'view' || !id || id === 'new') return
    let cancelled = false
    api.glVoucher(id).then(res => {
      if (!cancelled) setViewVoucher(res.data)
    }).catch((e: Error) => {
      if (cancelled) return
      addToast({ title: 'Could not load voucher', description: e.message, variant: 'destructive' })
      navigate('/glvouchers')
    })
    return () => { cancelled = true }
  }, [id, mode])

  useEffect(() => {
    if (mode === 'list') setViewVoucher(null)
  }, [mode])

  useEffect(() => {
    if (mode !== 'form' || !id || id === 'new') return
    if (form.id === id) return
    let cancelled = false
    api.glVoucher(id).then(res => {
      if (!cancelled) populateForm(res.data)
    }).catch((e: Error) => {
      if (cancelled) return
      addToast({ title: 'Could not load voucher', description: e.message, variant: 'destructive' })
      navigate('/glvouchers')
    })
    return () => { cancelled = true }
  }, [id, mode, form.id])

  function findAccountByCode(code: string) {
    return activeAccounts.find((a: any) => a.code === code)?.id || ''
  }

  function applyVoucherType(type: string) {
    const tpl = TYPE_TEMPLATES[type] || TYPE_TEMPLATES.JOURNAL
    setForm((prev: any) => ({ ...prev, voucherType: type }))
    setLines([
      { ...EMPTY_LINE, glAccountId: findAccountByCode(tpl.debitCode), debit: '' },
      { ...EMPTY_LINE, glAccountId: findAccountByCode(tpl.creditCode), credit: '' },
    ])
  }

  function openNew() {
    setForm({
      id: '', voucherType: 'EXPENSE', voucherNo: '', voucherDate: todayIso(),
      reference: '', narration: '', accountId: '', productId: '', employeeId: '', vendorId: '', contactId: '',
    })
    const tpl = TYPE_TEMPLATES.EXPENSE
    setLines([
      { ...EMPTY_LINE, glAccountId: findAccountByCode(tpl.debitCode) },
      { ...EMPTY_LINE, glAccountId: findAccountByCode(tpl.creditCode) },
    ])
    setViewVoucher(null)
    navigate('/glvouchers/new')
  }

  function populateForm(v: any) {
    setForm({
      id: v.id, voucherType: v.voucherType, voucherNo: v.voucherNo,
      voucherDate: v.voucherDate ? String(v.voucherDate).slice(0, 10) : todayIso(),
      reference: v.reference || '', narration: v.narration || '',
      accountId: v.accountId || '', productId: v.productId || '', employeeId: v.employeeId || '',
      vendorId: v.vendorId || '', contactId: v.contactId || '',
    })
    setLines((v.lines || []).map((l: any) => ({
      glAccountId: l.glAccountId,
      description: l.description || '',
      debit: Number(l.debit) ? String(l.debit) : '',
      credit: Number(l.credit) ? String(l.credit) : '',
      accountId: l.accountId || '',
      productId: l.productId || '',
    })))
  }

  function openEdit(v: any) {
    populateForm(v)
    navigate(`/glvouchers/${v.id}?edit=true`)
  }

  const totalDebit = useMemo(() => lines.reduce((s, l) => s + (Number(l.debit) || 0), 0), [lines])
  const totalCredit = useMemo(() => lines.reduce((s, l) => s + (Number(l.credit) || 0), 0), [lines])
  const difference = Math.round((totalDebit - totalCredit) * 100) / 100
  const isBalanced = lines.length >= 2 && Math.abs(difference) < 0.005 && lines.every(l => l.glAccountId && (Number(l.debit) > 0) !== (Number(l.credit) > 0))
  const hasLineContent = totalDebit > 0 || totalCredit > 0 || lines.some(l => l.glAccountId)
  const showUnbalanced = !isBalanced && hasLineContent
  const viewDifference = viewVoucher ? Math.round((Number(viewVoucher.totalDebit) - Number(viewVoucher.totalCredit)) * 100) / 100 : 0
  const viewUnbalanced = !!viewVoucher && Math.abs(viewDifference) >= 0.005

  const saveMutation = useMutation({
    mutationFn: (post: boolean) => {
      const payload = {
        voucherType: form.voucherType,
        voucherNo: form.voucherNo || undefined,
        voucherDate: form.voucherDate,
        reference: form.reference || null,
        narration: form.narration || null,
        status: post ? 'POSTED' : 'DRAFT',
        accountId: form.accountId || null,
        productId: form.productId || null,
        employeeId: form.employeeId || null,
        vendorId: form.vendorId || null,
        contactId: form.contactId || null,
        lines: lines.map(l => ({
          glAccountId: l.glAccountId,
          description: l.description || null,
          debit: l.debit === '' ? 0 : Number(l.debit),
          credit: l.credit === '' ? 0 : Number(l.credit),
          accountId: l.accountId || null,
          productId: l.productId || null,
        })),
      }
      return mode === 'form' && form.id ? api.glUpdateVoucher(form.id, payload) : api.glCreateVoucher(payload)
    },
    onSuccess: (res: any) => {
      queryClient.invalidateQueries({ queryKey: ['gl', 'vouchers'] })
      queryClient.invalidateQueries({ queryKey: ['gl', 'accounts'] })
      queryClient.invalidateQueries({ queryKey: ['gl', 'report'] })
      addToast({ title: res.data?.status === 'POSTED' ? 'Voucher posted to GL' : 'Voucher saved as draft', variant: 'success' })
      setViewVoucher(res.data)
      navigate(`/glvouchers/${res.data.id}`)
    },
    onError: (e: Error) => addToast({ title: 'Could not save voucher', description: e.message, variant: 'destructive' }),
    onSettled: () => setSaving(false),
  })

  const postMutation = useMutation({
    mutationFn: (voucherId: string) => api.glPostVoucher(voucherId),
    onSuccess: (res: any) => {
      queryClient.invalidateQueries({ queryKey: ['gl', 'vouchers'] })
      queryClient.invalidateQueries({ queryKey: ['gl', 'accounts'] })
      queryClient.invalidateQueries({ queryKey: ['gl', 'report'] })
      setViewVoucher(res.data)
      addToast({ title: 'Voucher posted to GL accounts', variant: 'success' })
    },
    onError: (e: Error) => addToast({ title: 'Could not post voucher', description: e.message, variant: 'destructive' }),
  })

  const deleteMutation = useMutation({
    mutationFn: (voucherId: string) => api.glDeleteVoucher(voucherId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['gl', 'vouchers'] })
      addToast({ title: 'Draft voucher deleted', variant: 'success' })
      setDeleteTarget(null)
      if (mode !== 'list') { setViewVoucher(null); navigate('/glvouchers') }
    },
    onError: (e: Error) => addToast({ title: 'Cannot delete', description: e.message, variant: 'destructive' }),
  })

  const unlockMutation = useMutation({
    mutationFn: (voucherId: string) => api.glUnlockVoucher(voucherId),
    onSuccess: (res: any) => {
      queryClient.invalidateQueries({ queryKey: ['gl', 'vouchers'] })
      addToast({ title: 'Posted voucher reopened as draft — edit it, then post again', variant: 'success' })
      setModifyTarget(null)
      openEdit(res.data)
    },
    onError: (e: Error) => addToast({ title: 'Could not unlock voucher', description: e.message, variant: 'destructive' }),
  })

  function printVoucher(voucherId: string) {
    void api.openAuthenticatedFile(`/gl/vouchers/${voucherId}/pdf?format=pdf`)
      .catch((e: Error) => addToast({ title: 'Could not open PDF', description: e.message, variant: 'destructive' }))
  }

  function printTrialBalance() {
    const q = new URLSearchParams()
    if (rangeFrom) q.set('from', rangeFrom)
    if (rangeTo) q.set('to', rangeTo)
    q.set('format', 'pdf')
    void api.openAuthenticatedFile(`/gl/report/pdf?${q.toString()}`)
      .catch((e: Error) => addToast({ title: 'Could not open PDF', description: e.message, variant: 'destructive' }))
  }

  function printReceivables() {
    void api.openAuthenticatedFile('/gl/receivables/pdf?format=pdf')
      .catch((e: Error) => addToast({ title: 'Could not open PDF', description: e.message, variant: 'destructive' }))
  }

  function openView(v: any) {
    setViewVoucher(v)
    navigate(`/glvouchers/${v.id}`)
  }

  function updateLine(index: number, field: string, value: any) {
    setLines(prev => prev.map((l, i) => {
      if (i !== index) return l
      const updated = { ...l, [field]: value }
      if (field === 'debit' && Number(value) > 0) updated.credit = ''
      if (field === 'credit' && Number(value) > 0) updated.debit = ''
      return updated
    }))
  }

  function accountLabel(id: string) {
    const a = glAccounts.find((g: any) => g.id === id)
    return a ? `${a.code} - ${a.name}` : '—'
  }

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Receipt size={20} /> GL Vouchers
          </h1>
          <p className="text-xs text-muted-foreground">Book salaries, expenses, income, receipts, payments and journal entries directly to GL accounts.</p>
        </div>
        <div className="flex items-center gap-2">
          {mode !== 'list' && <Button variant="outline" size="sm" onClick={() => { setViewVoucher(null); navigate('/glvouchers') }}><ArrowLeft size={14} className="mr-1" /> Back to List</Button>}
          <Button variant="outline" size="sm" onClick={() => { vouchersQuery.refetch(); reportQuery.refetch(); accountsQuery.refetch() }}>
            <RefreshCw size={14} className="mr-1" /> Refresh
          </Button>
          <Button size="sm" onClick={openNew}><Plus size={14} className="mr-1" /> New Voucher</Button>
        </div>
      </div>

      <div className="flex gap-1 border-b border-slate-200 dark:border-slate-700">
        <button onClick={() => setTab('vouchers')} className={`px-4 py-2 text-sm font-medium border-b-2 ${tab === 'vouchers' ? 'border-blue-500 text-blue-600' : 'border-transparent text-muted-foreground'}`}>
          Vouchers
        </button>
        <button onClick={() => setTab('report')} className={`px-4 py-2 text-sm font-medium border-b-2 flex items-center gap-1.5 ${tab === 'report' ? 'border-blue-500 text-blue-600' : 'border-transparent text-muted-foreground'}`}>
          <BarChart3 size={14} /> GL Reports
        </button>
      </div>

      {tab === 'report' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-3 rounded-lg border p-3">
            <div>
              <label className="text-xs font-medium block mb-1 flex items-center gap-1"><CalendarRange size={12} /> From date</label>
              <Input type="date" value={rangeFrom} onChange={e => setRangeFrom(e.target.value)} className="w-[160px]" />
            </div>
            <div>
              <label className="text-xs font-medium block mb-1">To date</label>
              <Input type="date" value={rangeTo} onChange={e => setRangeTo(e.target.value)} className="w-[160px]" />
            </div>
            {(rangeFrom || rangeTo) && (
              <Button variant="ghost" size="sm" onClick={() => { setRangeFrom(''); setRangeTo('') }}>Clear dates</Button>
            )}
            <div className="flex-1" />
            <Button variant="outline" size="sm" onClick={printTrialBalance}><Printer size={13} className="mr-1" /> Print / PDF</Button>
            <p className="text-[11px] text-muted-foreground w-full">Filters apply to posted vouchers by voucher date — used for the totals, trial balance and ledger below, and included in the printed / PDF report.</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-lg border p-3">
              <div className="text-xs text-muted-foreground">Posted Debits</div>
              <div className="text-lg font-semibold">{formatMoney(reportQuery.data?.totals?.debit || 0)}</div>
            </div>
            <div className="rounded-lg border p-3">
              <div className="text-xs text-muted-foreground">Posted Credits</div>
              <div className="text-lg font-semibold">{formatMoney(reportQuery.data?.totals?.credit || 0)}</div>
            </div>
            <div className="rounded-lg border p-3">
              <div className="text-xs text-muted-foreground">Balance Difference</div>
              <div className={`text-lg font-semibold ${Math.abs((reportQuery.data?.totals?.debit || 0) - (reportQuery.data?.totals?.credit || 0)) < 0.005 ? 'text-emerald-600' : 'text-rose-600'}`}>
                {formatMoney(Math.abs((reportQuery.data?.totals?.debit || 0) - (reportQuery.data?.totals?.credit || 0)))}
              </div>
            </div>
          </div>

          <div className="rounded-lg border p-4">
            <div className="text-sm font-semibold mb-3">Summary by Voucher Type</div>
            <DataTable
              loading={reportQuery.isLoading}
              data={reportQuery.data?.byType || []}
              columns={[
                { key: 'type', label: 'Voucher Type' },
                { key: 'voucherCount', label: 'Posted Vouchers', render: (v: any) => <span className="text-right">{v}</span> },
                { key: 'debit', label: 'Debit', render: (v: any) => <span className="text-right">{formatMoney(v)}</span> },
                { key: 'credit', label: 'Credit', render: (v: any) => <span className="text-right">{formatMoney(v)}</span> },
              ]}
              hidePagination
            />
          </div>

          <div className="rounded-lg border p-4">
            <div className="text-sm font-semibold mb-3">Trial Balance</div>
            <DataTable
              loading={reportQuery.isLoading}
              data={(reportQuery.data?.trialBalance || []).filter((a: any) => a.entryCount > 0)}
              columns={[
                { key: 'code', label: 'GL Code', render: (v: any) => <span className="font-mono text-xs font-semibold">{v}</span> },
                { key: 'name', label: 'Account Name' },
                { key: 'accountType', label: 'Type' },
                { key: 'debit', label: 'Debit', render: (v: any) => <span className="text-right">{formatMoney(v)}</span> },
                { key: 'credit', label: 'Credit', render: (v: any) => <span className="text-right">{formatMoney(v)}</span> },
                { key: 'balance', label: 'Balance', render: (v: any) => <span className="text-right font-semibold">{formatMoney(v)}</span> },
              ]}
              hidePagination
              emptyMessage="No posted vouchers yet."
            />
          </div>

          <div className="rounded-lg border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="text-sm font-semibold">Account Ledger</div>
              <Select value={ledgerAccountId || 'NONE'} onValueChange={v => setLedgerAccountId(v === 'NONE' ? '' : v)}>
                <SelectTrigger className="w-[280px]"><SelectValue placeholder="Select GL account" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">-- Select GL Account --</SelectItem>
                  {glAccounts.map(a => <SelectItem key={a.id} value={a.id}>{a.code} - {a.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {ledgerAccountId && (
              <DataTable
                loading={reportQuery.isLoading}
                data={reportQuery.data?.ledger || []}
                columns={[
                  { key: 'voucherNo', label: 'Voucher No', render: (v: any, r: any) => <button className="text-blue-600 hover:underline text-xs font-medium" onClick={() => { setTab('vouchers'); navigate(`/glvouchers/${r.voucherId}`) }}>{v}</button> },
                  { key: 'voucherDate', label: 'Date', render: (v: any) => formatDate(v) },
                  { key: 'voucherType', label: 'Type' },
                  { key: 'description', label: 'Description' },
                  { key: 'debit', label: 'Debit', render: (v: any) => <span className="text-right">{Number(v) ? formatMoney(v) : '—'}</span> },
                  { key: 'credit', label: 'Credit', render: (v: any) => <span className="text-right">{Number(v) ? formatMoney(v) : '—'}</span> },
                ]}
                emptyMessage="No posted entries for this account."
              />
            )}
          </div>

          <div className="rounded-lg border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <div className="text-sm font-semibold">Customer Receivables</div>
                <p className="text-[11px] text-muted-foreground">Who owes you — invoiced minus received per customer.</p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">{receivablesQuery.data?.totals?.customersWithBalance ?? 0} customers with balance</span>
                <Button variant="outline" size="sm" onClick={printReceivables}><Printer size={13} className="mr-1" /> Print / PDF</Button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
              <div className="rounded-lg border p-3">
                <div className="text-xs text-muted-foreground">Total Invoiced</div>
                <div className="text-lg font-semibold">{formatMoney(receivablesQuery.data?.totals?.invoiced || 0)}</div>
              </div>
              <div className="rounded-lg border p-3">
                <div className="text-xs text-muted-foreground">Total Received</div>
                <div className="text-lg font-semibold text-emerald-600 dark:text-emerald-400">{formatMoney(receivablesQuery.data?.totals?.received || 0)}</div>
              </div>
              <div className="rounded-lg border p-3">
                <div className="text-xs text-muted-foreground">Outstanding</div>
                <div className={`text-lg font-semibold ${(receivablesQuery.data?.totals?.outstanding || 0) > 0.005 ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}`}>{formatMoney(receivablesQuery.data?.totals?.outstanding || 0)}</div>
              </div>
            </div>
            <DataTable
              loading={receivablesQuery.isLoading}
              data={receivablesQuery.data?.rows || []}
              columns={[
                { key: 'accountName', label: 'Customer', render: (v: any, r: any) => r.accountId
                  ? <button className="text-blue-600 hover:underline text-xs font-medium" onClick={() => navigate(`/accounts/${r.accountId}`)}>{v}</button>
                  : <span className="text-xs text-muted-foreground italic">{v}</span> },
                { key: 'invoiceCount', label: 'Invoices', render: (v: any) => <span className="text-right">{v}</span> },
                { key: 'invoiced', label: 'Invoiced', render: (v: any) => <span className="text-right">{formatMoney(v)}</span> },
                { key: 'received', label: 'Received', render: (v: any) => <span className="text-right">{formatMoney(v)}</span> },
                { key: 'outstanding', label: 'Outstanding', render: (v: any, r: any) => (
                  <span className={`text-right font-semibold ${r.outstanding > 0.005 ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}`}>{formatMoney(v)}</span>
                ) },
              ]}
              rowClassName={(r: any) => (r.outstanding > 0.005 ? '!bg-red-50/60 dark:!bg-red-950/20' : undefined)}
              emptyMessage="No customer invoices yet."
            />
          </div>
        </div>
      ) : mode === 'form' ? (
        <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">{form.id ? `Edit Voucher ${form.voucherNo}` : 'New GL Voucher'}</h2>
            {isBalanced ? (
              <span className="text-xs px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900">
                Balanced — ready to post
              </span>
            ) : showUnbalanced ? (
              <span className="text-xs px-2.5 py-1 rounded-full bg-red-50 text-red-600 border border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-900 flex items-center gap-1.5">
                <AlertTriangle size={12} /> Unbalanced — difference {formatMoney(difference)}
              </span>
            ) : (
              <span className="text-xs px-2.5 py-1 rounded-full bg-slate-100 text-slate-500 border border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700">
                Enter debit & credit lines
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="text-xs font-medium block mb-1">Voucher Type *</label>
              <Select value={form.voucherType} onValueChange={applyVoucherType}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{VOUCHER_TYPES.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium block mb-1">Voucher Date *</label>
              <Input type="date" value={form.voucherDate} onChange={e => setForm({ ...form, voucherDate: e.target.value })} />
            </div>
            <div>
              <label className="text-xs font-medium block mb-1">Voucher No (auto if blank)</label>
              <Input disabled={!!form.id} value={form.voucherNo} onChange={e => setForm({ ...form, voucherNo: e.target.value })} placeholder="Auto-generated" />
            </div>
            <div>
              <label className="text-xs font-medium block mb-1">Reference</label>
              <Input value={form.reference} onChange={e => setForm({ ...form, reference: e.target.value })} placeholder="Bill / slip / month" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="text-xs font-medium block mb-1">Customer (Account)</label>
              <Select value={form.accountId || 'NONE'} onValueChange={v => setForm({ ...form, accountId: v === 'NONE' ? '' : v })}>
                <SelectTrigger><SelectValue placeholder="Optional" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">-- None --</SelectItem>
                  {(optionsQuery.data?.accounts || []).map((a: any) => <SelectItem key={a.id} value={a.id}>{a.accountName}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium block mb-1">Product</label>
              <Select value={form.productId || 'NONE'} onValueChange={v => setForm({ ...form, productId: v === 'NONE' ? '' : v })}>
                <SelectTrigger><SelectValue placeholder="Optional" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">-- None --</SelectItem>
                  {(optionsQuery.data?.products || []).map((p: any) => <SelectItem key={p.id} value={p.id}>{p.productName}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium block mb-1">Employee (Salary)</label>
              <Select value={form.employeeId || 'NONE'} onValueChange={v => setForm({ ...form, employeeId: v === 'NONE' ? '' : v })}>
                <SelectTrigger><SelectValue placeholder="Optional" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">-- None --</SelectItem>
                  {(optionsQuery.data?.users || []).map((u: any) => <SelectItem key={u.id} value={u.id}>{[u.firstName, u.lastName].filter(Boolean).join(' ') || u.userName || u.email}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium block mb-1">Vendor / Payee</label>
              <Select value={form.vendorId || 'NONE'} onValueChange={v => setForm({ ...form, vendorId: v === 'NONE' ? '' : v })}>
                <SelectTrigger><SelectValue placeholder="Optional" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">-- None --</SelectItem>
                  {(optionsQuery.data?.vendors || []).map((v: any) => <SelectItem key={v.id} value={v.id}>{v.vendorName}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div>
            <label className="text-xs font-medium block mb-1">Narration</label>
            <Input value={form.narration} onChange={e => setForm({ ...form, narration: e.target.value })} placeholder="e.g. December 2027 staff salaries" />
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-3 space-y-2">
            <div className="flex items-center justify-between mb-2">
              <div className="text-sm font-semibold flex items-center gap-2"><FileText size={15} /> GL Entry Lines (Debit must equal Credit)</div>
              <Button type="button" variant="outline" size="sm" onClick={() => setLines(prev => [...prev, { ...EMPTY_LINE }])}>
                <Plus size={13} className="mr-1" /> Add Line
              </Button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-2 w-[32%]">GL Account *</th>
                    <th className="py-2 pr-2 w-[22%]">Line Description</th>
                    <th className="py-2 pr-2 w-[12%]">Customer</th>
                    <th className="py-2 pr-2 w-[12%]">Product</th>
                    <th className="py-2 pr-2 w-[9%] text-right">Debit</th>
                    <th className="py-2 pr-2 w-[9%] text-right">Credit</th>
                    <th className="py-2 w-8"></th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line, idx) => (
                    <tr key={idx} className={`border-b border-slate-100 dark:border-slate-800 ${showUnbalanced ? 'bg-red-50/70 dark:bg-red-950/20' : ''}`}>
                      <td className="py-2 pr-2">
                        <Select value={line.glAccountId || 'NONE'} onValueChange={v => updateLine(idx, 'glAccountId', v === 'NONE' ? '' : v)}>
                          <SelectTrigger className={`h-8 text-xs ${showUnbalanced && !line.glAccountId ? 'border-red-300 dark:border-red-900' : ''}`}><SelectValue placeholder="Select GL account" /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="NONE">-- Select GL Account --</SelectItem>
                            {activeAccounts.map(a => <SelectItem key={a.id} value={a.id}>{a.code} - {a.name}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </td>
                      <td className="py-2 pr-2"><Input className="h-8 text-xs" value={line.description} onChange={e => updateLine(idx, 'description', e.target.value)} placeholder="Optional" /></td>
                      <td className="py-2 pr-2">
                        <Select value={line.accountId || 'NONE'} onValueChange={v => updateLine(idx, 'accountId', v === 'NONE' ? '' : v)}>
                          <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="—" /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="NONE">—</SelectItem>
                            {(optionsQuery.data?.accounts || []).map((a: any) => <SelectItem key={a.id} value={a.id}>{a.accountName}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </td>
                      <td className="py-2 pr-2">
                        <Select value={line.productId || 'NONE'} onValueChange={v => updateLine(idx, 'productId', v === 'NONE' ? '' : v)}>
                          <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="—" /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="NONE">—</SelectItem>
                            {(optionsQuery.data?.products || []).map((p: any) => <SelectItem key={p.id} value={p.id}>{p.productName}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </td>
                      <td className="py-2 pr-2"><Input type="number" step="0.01" min="0" className="h-8 text-xs text-right" value={line.debit} onChange={e => updateLine(idx, 'debit', e.target.value)} placeholder="0.00" /></td>
                      <td className="py-2 pr-2"><Input type="number" step="0.01" min="0" className="h-8 text-xs text-right" value={line.credit} onChange={e => updateLine(idx, 'credit', e.target.value)} placeholder="0.00" /></td>
                      <td className="py-2 text-center">
                        {lines.length > 2 && <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => setLines(prev => prev.filter((_, i) => i !== idx))}><X size={13} /></Button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className={`border-t-2 font-semibold ${showUnbalanced ? 'bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-300' : ''}`}>
                    <td colSpan={4} className="py-2">
                      Totals
                      {showUnbalanced && <span className="ml-2 font-bold flex items-center gap-1 inline-flex"><AlertTriangle size={12} /> Unbalanced by {formatMoney(Math.abs(difference))}</span>}
                    </td>
                    <td className="py-2 text-right">{formatMoney(totalDebit)}</td>
                    <td className="py-2 text-right">{formatMoney(totalCredit)}</td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => { setViewVoucher(null); navigate('/glvouchers') }}>Cancel</Button>
            <Button variant="secondary" disabled={saving} onClick={() => { setSaving(true); saveMutation.mutate(false) }}>Save Draft</Button>
            <Button disabled={saving} onClick={() => {
              if (!isBalanced) {
                addToast({ title: 'Voucher is not balanced', description: `Debit and credit totals must match (difference ${formatMoney(difference)})`, variant: 'destructive' })
                return
              }
              setSaving(true)
              saveMutation.mutate(true)
            }}><CheckCircle2 size={14} className="mr-1" /> Save & Post to GL</Button>
          </div>
        </div>
      ) : mode === 'view' && viewVoucher ? (
        <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold">{viewVoucher.voucherNo} <span className="ml-2 text-xs px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">{viewVoucher.voucherType}</span></h2>
              <p className="text-xs text-muted-foreground">{formatDate(viewVoucher.voucherDate)} · {viewVoucher.status}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => printVoucher(viewVoucher.id)}><Printer size={13} className="mr-1" /> Print / PDF</Button>
              {viewVoucher.sourceInvoiceId ? (
                <Button size="sm" variant="outline" onClick={() => navigate(`/invoices/${viewVoucher.sourceInvoiceId}`)}><Receipt size={13} className="mr-1" /> Open Invoice</Button>
              ) : viewVoucher.status === 'DRAFT' ? (
                <>
                  <Button size="sm" variant="outline" onClick={() => openEdit(viewVoucher)}><Pencil size={13} className="mr-1" /> Edit</Button>
                  <Button size="sm" onClick={() => postMutation.mutate(viewVoucher.id)} disabled={postMutation.isPending}><CheckCircle2 size={13} className="mr-1" /> Post to GL</Button>
                  <Button size="sm" variant="destructive" onClick={() => setDeleteTarget(viewVoucher)}><Trash2 size={13} className="mr-1" /> Delete</Button>
                </>
              ) : (
                <Button size="sm" variant="outline" onClick={() => setModifyTarget(viewVoucher)}><Pencil size={13} className="mr-1" /> Modify Posted</Button>
              )}
            </div>
          </div>

          {viewVoucher.sourceInvoiceId && (
            <div className="rounded-lg bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 px-3 py-2.5 text-xs text-blue-800 dark:text-blue-200 flex flex-wrap items-center gap-2">
              <Receipt size={14} />
              <span>This voucher was generated automatically from invoice <b>{viewVoucher.reference}</b> — it cannot be edited here. Modify the invoice instead; its voucher updates with it, and posting / reverting is done from the invoice page.</span>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div><span className="text-muted-foreground">Reference:</span> <span className="font-medium">{viewVoucher.reference || '—'}</span></div>
            <div><span className="text-muted-foreground">Customer:</span> <span className="font-medium">{optionsQuery.data?.accounts?.find((a: any) => a.id === viewVoucher.accountId)?.accountName || '—'}</span></div>
            <div><span className="text-muted-foreground">Employee:</span> <span className="font-medium">{optionsQuery.data?.users?.find((u: any) => u.id === viewVoucher.employeeId) ? [optionsQuery.data.users.find((u: any) => u.id === viewVoucher.employeeId).firstName, optionsQuery.data.users.find((u: any) => u.id === viewVoucher.employeeId).lastName].filter(Boolean).join(' ') : '—'}</span></div>
            <div><span className="text-muted-foreground">Product:</span> <span className="font-medium">{optionsQuery.data?.products?.find((p: any) => p.id === viewVoucher.productId)?.productName || '—'}</span></div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div><span className="text-muted-foreground">Created:</span> <span className="font-medium">{formatDateTime(viewVoucher.createdAt)}</span>{viewVoucher.createdByName && <span className="text-muted-foreground"> · by {viewVoucher.createdByName}</span>}</div>
            <div><span className="text-muted-foreground">Last Modified:</span> <span className="font-medium">{formatDateTime(viewVoucher.updatedAt)}</span>{viewVoucher.updatedByName && <span className="text-muted-foreground"> · by {viewVoucher.updatedByName}</span>}</div>
            <div><span className="text-muted-foreground">Posted:</span> <span className="font-medium">{viewVoucher.postedAt ? formatDateTime(viewVoucher.postedAt) : '—'}</span>{viewVoucher.postedByName && <span className="text-muted-foreground"> · by {viewVoucher.postedByName}</span>}</div>
            <div><span className="text-muted-foreground">Balance:</span>{' '}
              {viewUnbalanced
                ? <span className="font-semibold text-red-600 dark:text-red-400">Unbalanced by {formatMoney(Math.abs(viewDifference))}</span>
                : <span className="font-semibold text-emerald-600 dark:text-emerald-400">Balanced ✓</span>}
            </div>
          </div>
          {viewUnbalanced && (
            <div className="rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 px-3 py-2.5 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
              <AlertTriangle size={14} />
              <span>This voucher is unbalanced — total debit {formatMoney(viewVoucher.totalDebit)} vs total credit {formatMoney(viewVoucher.totalCredit)}. It must balance before it can be posted.</span>
            </div>
          )}
          {viewVoucher.narration && <div className="text-xs"><span className="text-muted-foreground">Narration:</span> {viewVoucher.narration}</div>}

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-2">GL Account</th>
                  <th className="py-2">Description</th>
                  <th className="py-2 text-right">Debit</th>
                  <th className="py-2 text-right">Credit</th>
                </tr>
              </thead>
              <tbody>
                {(viewVoucher.lines || []).map((l: any) => (
                  <tr key={l.id} className={`border-b border-slate-100 dark:border-slate-800 ${viewUnbalanced ? 'bg-red-50/70 dark:bg-red-950/20' : ''}`}>
                    <td className="py-2 font-mono">{l.glAccount ? `${l.glAccount.code} - ${l.glAccount.name}` : accountLabel(l.glAccountId)}</td>
                    <td className="py-2">{l.description || '—'}</td>
                    <td className="py-2 text-right">{Number(l.debit) ? formatMoney(l.debit) : '—'}</td>
                    <td className="py-2 text-right">{Number(l.credit) ? formatMoney(l.credit) : '—'}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className={`border-t-2 font-semibold ${viewUnbalanced ? 'bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-300' : ''}`}>
                  <td colSpan={2} className="py-2">
                    Total
                    {viewUnbalanced && <span className="ml-2 font-bold">· Unbalanced by {formatMoney(Math.abs(viewDifference))}</span>}
                  </td>
                  <td className="py-2 text-right">{formatMoney(viewVoucher.totalDebit)}</td>
                  <td className="py-2 text-right">{formatMoney(viewVoucher.totalCredit)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input className="pl-8" placeholder="Search voucher no, reference, narration..." value={search} onChange={e => { setSearch(e.target.value); setPage(1) }} />
            </div>
            <Select value={typeFilter || 'ALL'} onValueChange={v => { setTypeFilter(v === 'ALL' ? '' : v); setPage(1) }}>
              <SelectTrigger className="w-[150px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Types</SelectItem>
                {VOUCHER_TYPES.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={statusFilter || 'ALL'} onValueChange={v => { setStatusFilter(v === 'ALL' ? '' : v); setPage(1) }}>
              <SelectTrigger className="w-[140px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Status</SelectItem>
                <SelectItem value="POSTED">Posted</SelectItem>
                <SelectItem value="DRAFT">Draft</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <DataTable
            loading={vouchersQuery.isLoading}
            data={vouchersQuery.data?.data || []}
            pagination={vouchersQuery.data?.pagination ? { page, limit: vouchersQuery.data.pagination.limit, total: vouchersQuery.data.pagination.total, totalPages: vouchersQuery.data.pagination.pages } : undefined}
            onPageChange={setPage}
            onRowClick={openView}
            rowClassName={(v: any) => (Math.abs(Number(v.totalDebit) - Number(v.totalCredit)) >= 0.005 ? '!bg-red-50/70 dark:!bg-red-950/20' : undefined)}
            columns={[
              { key: 'voucherNo', label: 'Voucher No', render: (v: any) => <span className="font-mono text-xs font-semibold">{v}</span> },
              { key: 'voucherType', label: 'Type', render: (v: any) => <span className="text-xs px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">{v}</span> },
              { key: 'voucherDate', label: 'Date', render: (v: any) => formatDate(v) },
              { key: 'narration', label: 'Narration / Reference', render: (v: any, r: any) => (
                <div className="text-xs leading-tight">
                  {r.sourceInvoiceId && <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 rounded-full px-2 py-0.5 mb-0.5">From invoice {r.reference}</span>}
                  <span>{v || r.reference || '—'}</span>
                </div>
              ) },
              {
                key: 'totalDebit', label: 'Amount',
                render: (v: any, r: any) => {
                  const diff = Math.round((Number(r.totalDebit) - Number(r.totalCredit)) * 100) / 100
                  const unbalanced = Math.abs(diff) >= 0.005
                  return (
                    <div className="text-right">
                      <span className="font-medium">{formatMoney(v)}</span>
                      {unbalanced && <div className="text-[11px] font-semibold text-red-600 dark:text-red-400 flex items-center justify-end gap-1"><AlertTriangle size={11} /> Unbalanced {formatMoney(Math.abs(diff))}</div>}
                    </div>
                  )
                },
              },
              {
                key: 'createdAt', label: 'Created',
                render: (v: any, r: any) => (
                  <div className="text-xs leading-tight">
                    <div>{formatDateTime(v)}</div>
                    {r.createdByName && <div className="text-muted-foreground text-[11px]">by {r.createdByName}</div>}
                  </div>
                ),
              },
              {
                key: 'updatedAt', label: 'Last Modified',
                render: (v: any, r: any) => (
                  <div className="text-xs leading-tight">
                    <div>{formatDateTime(v)}</div>
                    {r.updatedByName && <div className="text-muted-foreground text-[11px]">by {r.updatedByName}</div>}
                  </div>
                ),
              },
              { key: 'status', label: 'Status', render: (v: any) => v === 'POSTED' ? <span className="text-xs px-2 py-0.5 rounded bg-emerald-50 text-emerald-700">POSTED</span> : <span className="text-xs px-2 py-0.5 rounded bg-amber-50 text-amber-700">DRAFT</span> },
            ]}
            actions={(v: any) => (
              <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
                <Button variant="ghost" size="icon" title="View" onClick={() => openView(v)}><Eye size={13} /></Button>
                <Button variant="ghost" size="icon" title="Print / PDF" onClick={() => printVoucher(v.id)}><Printer size={13} /></Button>
                {!v.sourceInvoiceId && v.status === 'DRAFT' && (
                  <>
                    <Button variant="ghost" size="icon" title="Edit" onClick={() => openEdit(v)}><Pencil size={13} /></Button>
                    <Button variant="ghost" size="icon" title="Post to GL" onClick={() => postMutation.mutate(v.id)}><CheckCircle2 size={13} className="text-emerald-600" /></Button>
                    <Button variant="ghost" size="icon" title="Delete draft" onClick={() => setDeleteTarget(v)}><Trash2 size={13} /></Button>
                  </>
                )}
                {!v.sourceInvoiceId && v.status === 'POSTED' && (
                  <Button variant="ghost" size="icon" title="Modify posted voucher (reopens as draft)" onClick={() => setModifyTarget(v)}><Pencil size={13} /></Button>
                )}
                {v.sourceInvoiceId && (
                  <Button variant="ghost" size="icon" title="Open the invoice this voucher was generated from" onClick={() => navigate(`/invoices/${v.sourceInvoiceId}`)}><Receipt size={13} /></Button>
                )}
              </div>
            )}
            emptyMessage="No GL vouchers yet. Create your first salary, expense or income voucher."
          />
        </>
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={o => { if (!o) setDeleteTarget(null) }}
        title="Delete Draft Voucher"
        description={`Delete ${deleteTarget?.voucherNo}? Posted vouchers are immutable and cannot be deleted.`}
        confirmLabel="Delete"
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
      />

      <ConfirmDialog
        open={!!modifyTarget}
        onOpenChange={o => { if (!o) setModifyTarget(null) }}
        title="Modify Posted Voucher"
        description={`${modifyTarget?.voucherNo} will be reopened as a DRAFT so you can edit it. The unlock is recorded in the audit log — re-post it when done.`}
        confirmLabel="Reopen & Edit"
        onConfirm={() => modifyTarget && unlockMutation.mutate(modifyTarget.id)}
      />
    </div>
  )
}
