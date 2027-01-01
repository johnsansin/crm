'use client'

import { useState, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { useToast } from '@/lib/toast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DataTable } from '@/components/ui/data-table'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Plus, Search, RefreshCw, Pencil, Trash2, BookOpen, BarChart3, CheckCircle2, Printer, CalendarRange } from 'lucide-react'
import { formatMoney } from '@/lib/org-format'

const ACCOUNT_TYPES = ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE']

const EMPTY_FORM = {
  id: '', code: '', name: '', accountType: 'EXPENSE', subType: '',
  normalBalance: 'DEBIT', description: '', parentId: '', isActive: true,
}

function todayIso() {
  return new Date().toISOString().slice(0, 10)
}

function monthStartIso() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
}

export function ChartOfAccountsPage() {
  const queryClient = useQueryClient()
  const { addToast } = useToast()
  const [tab, setTab] = useState<'accounts' | 'trial'>('accounts')
  const [rangeFrom, setRangeFrom] = useState(monthStartIso())
  const [rangeTo, setRangeTo] = useState(todayIso())
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [form, setForm] = useState<any>({ ...EMPTY_FORM })
  const [deleteTarget, setDeleteTarget] = useState<any>(null)

  const accountsQuery = useQuery({
    queryKey: ['gl', 'accounts'],
    queryFn: () => api.glAccounts(),
    refetchOnMount: 'always',
  })
  const reportQuery = useQuery({
    queryKey: ['gl', 'report', rangeFrom, rangeTo],
    queryFn: () => api.glReport({ from: rangeFrom, to: rangeTo }),
    enabled: tab === 'trial',
    refetchOnMount: 'always',
  })

  const accounts = accountsQuery.data?.data || []
  const filtered = useMemo(() => accounts.filter(a => {
    if (typeFilter && a.accountType !== typeFilter) return false
    if (statusFilter === 'active' && !a.isActive) return false
    if (statusFilter === 'inactive' && a.isActive) return false
    if (search) {
      const q = search.toLowerCase()
      if (!`${a.code} ${a.name} ${a.subType || ''}`.toLowerCase().includes(q)) return false
    }
    return true
  }), [accounts, typeFilter, statusFilter, search])

  const totals = useMemo(() => ({
    debit: accounts.reduce((s, a) => s + Number(a.debit || 0), 0),
    credit: accounts.reduce((s, a) => s + Number(a.credit || 0), 0),
  }), [accounts])

  const saveMutation = useMutation({
    mutationFn: (data: any) => form.id ? api.glUpdateAccount(form.id, data) : api.glCreateAccount(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['gl', 'accounts'] })
      queryClient.invalidateQueries({ queryKey: ['gl', 'report'] })
      addToast({ title: form.id ? 'GL account updated' : 'GL account created', variant: 'success' })
      setFormOpen(false)
    },
    onError: (e: Error) => addToast({ title: 'Error', description: e.message, variant: 'destructive' }),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.glDeleteAccount(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['gl', 'accounts'] })
      addToast({ title: 'GL account deleted', variant: 'success' })
      setDeleteTarget(null)
    },
    onError: (e: Error) => addToast({ title: 'Cannot delete', description: e.message, variant: 'destructive' }),
  })

  function openCreate() {
    const suggested = accounts.length ? `${1000 + accounts.length * 10}-New Account` : '6000-New Account'
    setForm({ ...EMPTY_FORM, code: suggested, normalBalance: 'DEBIT' })
    setFormOpen(true)
  }

  function openEdit(a: any) {
    setForm({
      id: a.id, code: a.code, name: a.name, accountType: a.accountType,
      subType: a.subType || '', normalBalance: a.normalBalance,
      description: a.description || '', parentId: a.parentId || '', isActive: a.isActive,
    })
    setFormOpen(true)
  }

  function printCurrentTab() {
    if (tab === 'trial') {
      const q = new URLSearchParams()
      if (rangeFrom) q.set('from', rangeFrom)
      if (rangeTo) q.set('to', rangeTo)
      q.set('format', 'pdf')
      void api.openAuthenticatedFile(`/gl/report/pdf?${q.toString()}`)
        .catch((e: Error) => addToast({ title: 'Could not open PDF', description: e.message, variant: 'destructive' }))
      return
    }
    void api.openAuthenticatedFile('/gl/accounts/pdf?format=pdf')
      .catch((e: Error) => addToast({ title: 'Could not open PDF', description: e.message, variant: 'destructive' }))
  }

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <BookOpen size={20} /> Chart of Accounts
          </h1>
          <p className="text-xs text-muted-foreground">Manage GL codes used by vouchers, customers, products, services and vendors.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={printCurrentTab}><Printer size={14} className="mr-1" /> Print / PDF</Button>
          <Button variant="outline" size="sm" onClick={() => { accountsQuery.refetch(); reportQuery.refetch() }}>
            <RefreshCw size={14} className="mr-1" /> Refresh
          </Button>
          <Button size="sm" onClick={openCreate}><Plus size={14} className="mr-1" /> New GL Account</Button>
        </div>
      </div>

      <div className="flex gap-1 border-b border-slate-200 dark:border-slate-700">
        <button onClick={() => setTab('accounts')} className={`px-4 py-2 text-sm font-medium border-b-2 ${tab === 'accounts' ? 'border-blue-500 text-blue-600' : 'border-transparent text-muted-foreground'}`}>
          GL Accounts ({accounts.length})
        </button>
        <button onClick={() => setTab('trial')} className={`px-4 py-2 text-sm font-medium border-b-2 flex items-center gap-1.5 ${tab === 'trial' ? 'border-blue-500 text-blue-600' : 'border-transparent text-muted-foreground'}`}>
          <BarChart3 size={14} /> Trial Balance
        </button>
      </div>

      {tab === 'accounts' ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-3">
              <div className="text-xs text-muted-foreground">Active GL Accounts</div>
              <div className="text-lg font-semibold">{accounts.filter(a => a.isActive).length}</div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-3">
              <div className="text-xs text-muted-foreground">Total Posted Debits</div>
              <div className="text-lg font-semibold">{formatMoney(totals.debit)}</div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-3">
              <div className="text-xs text-muted-foreground">Total Posted Credits</div>
              <div className="text-lg font-semibold">{formatMoney(totals.credit)}</div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input className="pl-8" placeholder="Search code or name..." value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            <Select value={typeFilter || 'ALL'} onValueChange={v => setTypeFilter(v === 'ALL' ? '' : v)}>
              <SelectTrigger className="w-[160px]"><SelectValue placeholder="Account type" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Types</SelectItem>
                {ACCOUNT_TYPES.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={statusFilter || 'ALL'} onValueChange={v => setStatusFilter(v === 'ALL' ? '' : v)}>
              <SelectTrigger className="w-[140px]"><SelectValue placeholder="Status" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Status</SelectItem>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="inactive">Inactive</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <DataTable
            loading={accountsQuery.isLoading}
            data={filtered}
            columns={[
              { key: 'code', label: 'GL Code', render: (v: any, a: any) => <span className="font-mono text-xs font-semibold">{v} {a.isSystem ? <span className="ml-1 text-[10px] text-slate-400">sys</span> : ''}</span> },
              { key: 'name', label: 'Account Name', render: (v: any, a: any) => <div><div className="font-medium">{v}</div>{a.subType && <div className="text-[11px] text-muted-foreground">{a.subType}</div>}</div> },
              { key: 'accountType', label: 'Type', render: (v: any) => <span className="text-xs px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">{v}</span> },
              { key: 'normalBalance', label: 'Normal', render: (v: any) => <span className="text-xs text-muted-foreground">{v}</span> },
              { key: 'debit', label: 'Debit', render: (v: any) => <span className="text-right text-xs">{formatMoney(v)}</span> },
              { key: 'credit', label: 'Credit', render: (v: any) => <span className="text-right text-xs">{formatMoney(v)}</span> },
              { key: 'balance', label: 'Balance', render: (v: any) => <span className="text-right text-xs font-semibold">{formatMoney(v)}</span> },
              { key: 'isActive', label: 'Status', render: (v: any) => v ? <CheckCircle2 size={15} className="text-emerald-500" /> : <span className="text-xs text-muted-foreground">Inactive</span> },
            ]}
            actions={(a: any) => (
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="icon" title="Edit" onClick={() => openEdit(a)}><Pencil size={13} /></Button>
                {!a.isSystem && <Button variant="ghost" size="icon" title="Delete" onClick={() => setDeleteTarget(a)}><Trash2 size={13} /></Button>}
              </div>
            )}
            emptyMessage="No GL accounts found."
          />
        </>
      ) : (
        <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-4">
          <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
            <div className="text-sm font-semibold">Trial Balance (Posted Vouchers Only)</div>
            <div className="flex flex-wrap items-end gap-2">
              <div>
                <label className="text-xs font-medium block mb-1 flex items-center gap-1"><CalendarRange size={12} /> From</label>
                <Input type="date" value={rangeFrom} onChange={e => setRangeFrom(e.target.value)} className="w-[150px]" />
              </div>
              <div>
                <label className="text-xs font-medium block mb-1">To</label>
                <Input type="date" value={rangeTo} onChange={e => setRangeTo(e.target.value)} className="w-[150px]" />
              </div>
              <Button variant="ghost" size="sm" onClick={() => { setRangeFrom(monthStartIso()); setRangeTo(todayIso()) }}>This month</Button>
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground -mt-2 mb-3">Showing posted vouchers from <span className="font-medium">{rangeFrom || 'beginning'}</span> to <span className="font-medium">{rangeTo || 'today'}</span> — these dates are included when you print / download the PDF.</p>
          <DataTable
            loading={reportQuery.isLoading}
            data={(reportQuery.data?.trialBalance || []).filter((a: any) => a.debit !== 0 || a.credit !== 0 || a.balance !== 0)}
            columns={[
              { key: 'code', label: 'GL Code', render: (v: any) => <span className="font-mono text-xs font-semibold">{v}</span> },
              { key: 'name', label: 'Account Name' },
              { key: 'accountType', label: 'Type' },
              { key: 'debit', label: 'Debit', render: (v: any) => <span className="text-right">{formatMoney(v)}</span> },
              { key: 'credit', label: 'Credit', render: (v: any) => <span className="text-right">{formatMoney(v)}</span> },
              { key: 'balance', label: 'Balance', render: (v: any) => <span className="text-right font-semibold">{formatMoney(v)}</span> },
            ]}
            emptyMessage="Post a GL voucher to see balances."
          />
          <div className="mt-3 flex justify-end gap-6 text-sm font-semibold">
            <span>Total Debit: {formatMoney(reportQuery.data?.totals?.debit || 0)}</span>
            <span>Total Credit: {formatMoney(reportQuery.data?.totals?.credit || 0)}</span>
          </div>
        </div>
      )}

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>{form.id ? 'Edit GL Account' : 'New GL Account'}</DialogTitle></DialogHeader>
          <form onSubmit={e => {
            e.preventDefault()
            saveMutation.mutate({
              code: form.code.trim(),
              name: form.name.trim(),
              accountType: form.accountType,
              subType: form.subType || null,
              normalBalance: form.normalBalance,
              description: form.description || null,
              parentId: form.parentId || null,
              isActive: form.isActive,
            })
          }} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium block mb-1">GL Code *</label>
                <Input required disabled={!!form.id} value={form.code} onChange={e => setForm({ ...form, code: e.target.value })} placeholder="e.g. 5500-Travel Expense" />
              </div>
              <div>
                <label className="text-xs font-medium block mb-1">Account Name *</label>
                <Input required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="e.g. Travel Expense" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium block mb-1">Account Type *</label>
                <Select value={form.accountType} onValueChange={v => setForm({ ...form, accountType: v, normalBalance: (v === 'ASSET' || v === 'EXPENSE') ? 'DEBIT' : 'CREDIT' })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{ACCOUNT_TYPES.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-xs font-medium block mb-1">Normal Balance</label>
                <Select value={form.normalBalance} onValueChange={v => setForm({ ...form, normalBalance: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="DEBIT">Debit</SelectItem><SelectItem value="CREDIT">Credit</SelectItem></SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium block mb-1">Sub Type</label>
                <Input value={form.subType} onChange={e => setForm({ ...form, subType: e.target.value })} placeholder="e.g. Operating Expense" />
              </div>
              <div>
                <label className="text-xs font-medium block mb-1">Parent Account</label>
                <Select value={form.parentId || 'NONE'} onValueChange={v => setForm({ ...form, parentId: v === 'NONE' ? '' : v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NONE">-- None --</SelectItem>
                    {accounts.filter(a => a.id !== form.id).map(a => <SelectItem key={a.id} value={a.id}>{a.code} - {a.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <label className="text-xs font-medium block mb-1">Description</label>
              <textarea className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm min-h-[60px]" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.isActive} onChange={e => setForm({ ...form, isActive: e.target.checked })} /> Active
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saveMutation.isPending}>{saveMutation.isPending ? 'Saving...' : 'Save GL Account'}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={o => { if (!o) setDeleteTarget(null) }}
        title="Delete GL Account"
        description={`Delete ${deleteTarget?.code} - ${deleteTarget?.name}? Accounts used in vouchers cannot be deleted; deactivate them instead.`}
        confirmLabel="Delete"
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
      />
    </div>
  )
}
