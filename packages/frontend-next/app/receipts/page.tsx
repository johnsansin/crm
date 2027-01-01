'use client'

import { useState, useEffect, useMemo, Fragment } from 'react'
import { useParams, useNavigate, Link } from '@/lib/navigation'
import { api } from '@/lib/api'
import { useAuthStore } from '@/lib/auth'
import { useToast } from '@/lib/toast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { DateField } from '@/components/ui/date-field'
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select'
import { TabsRoot, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { ArchiveRestore, Loader2, Search, MoreHorizontal, Eye, Pencil, Trash2, FileDown, Mail } from 'lucide-react'
import { cn } from '@/lib/utils'
import { MobileActionMenu } from '@/components/ui/mobile-action-menu'
import { formatDate, formatDateTime, orgCurrency, useOrgSettings } from '@/lib/org-format'
import { VendorSearchSelect } from '@/components/vendor-search-select'

// Column definitions for the receipts table
const COLUMNS = [
  // Receipt Date (not payment date) - when the receipt was created
  { name: 'Receipt Date', key: 'createdAt', render: (val: any) => val ? formatDate(new Date(val)) : '—' },
  // Customer name from linked invoice
  { name: 'Customer', key: 'customerName', render: (val: any) => val || '—' },
  // Receipt added by (created by)
  { name: 'Added By', key: 'createdBy', render: (val: any) => val || '—' },
  // Modify by date and time - when receipt was last updated
  { name: 'Modified', key: 'updatedAt', render: (val: any) => val ? `${formatDate(new Date(val))} ${new Date(val).toLocaleTimeString()}` : '—' },
  { name: 'Status', key: 'status', render: (val: any) => val === 'posted' ? (<span className="bg-green-100 text-green-700 text-xs px-2 py-1 rounded">Posted</span>) : (<span className="bg-yellow-100 text-yellow-700 text-xs px-2 py-1 rounded">Draft</span>) },
  { name: 'Reference', key: 'reference', render: (val: any) => val || '—' },
  { name: 'Amount', key: 'amount', render: (val: any) => `$${Number(val || 0).toFixed(2)}` },
  { name: 'Actions', key: 'actions', render: (val: any, row: any) => {
    const isDraft = row.status === 'draft'
    return (
      <Fragment>
        {isDraft ? (
          <Button size="sm" className="text-xs text-primary hover:underline" onClick={() => window.open(`/api/receipts/${row.id}`, '_blank')}>
            Edit
          </Button>
        ) : (
          <span className="text-xs text-muted-foreground">Locked</span>
        )}
        {isDraft ? (
          <Button size="sm" className="ml-1 text-xs text-secondary hover:underline" onClick={() => window.open(`/api/receipts/${row.id}/voucher`, '_blank')}>
            Voucher
          </Button>
        ) : (
          <span className="text-xs text-muted-foreground">Voucher</span>
        )}
      </Fragment>
    )
  }},
]

const STATUS_OPTIONS = ['--None--', 'Draft', 'Posted']

export default function ReceiptsPage() {
  const { user } = useAuthStore()
  const [receipts, setReceipts] = useState<any[]>([])
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('All')
  const [loading, setLoading] = useState(true)

  const loadReceipts = async () => {
    setLoading(true)
    try {
      const companyId = user?.companyId || ''
      const resp = await api.getAllReceipts(companyId)
      let data = resp.data || []
      
      // Filter by status if needed
      if (statusFilter !== 'All') {
        data = data.filter((r: any) => r.status === statusFilter)
      }
      
      // Sort by createdAt descending (newest first)
      data.sort((a: any, b: any) => new Date(b.createdAt) - new Date(a.createdAt))
      setReceipts(data)
    } catch (e) {
      setReceipts([])
      showToast({ title: 'Error', description: 'Failed to load receipts', variant: 'destructive' })
    }
    setLoading(false)
  }

  useEffect(() => { loadReceipts() }, [user?.companyId])

  const handleCreateReceipt = async () => {
    showToast({ title: 'Info', description: 'Use invoice page to create receipts', variant: 'info' })
  }

  return (
    <div className="p-4 sm:p-6 max-w-2xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-semibold">Receipts</h1>
        <Button size="sm" onClick={handleCreateReceipt} className="text-primary">
          <FileDown className="mr-1 h-4 w-4" /> New Receipt
        </Button>
      </div>

      <div className="flex items-center gap-4 mb-4">
        <Input
          placeholder="Search by reference, invoice ID..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="h-9 rounded-md border border-input bg-background px-3 text-sm"
        />
        <Select
          value={statusFilter}
          onValueChange={(val: string) => setStatusFilter(val)}
          className="h-9 rounded-md border border-input bg-background px-2 text-sm">
          <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="--None--" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="All">All</SelectItem>
            <SelectItem value="Draft">Draft</SelectItem>
            <SelectItem value="Posted">Posted</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <div className="py-8 text-center">
          <Loader2 className="animate-spin h-8 w-8 mx-auto" />
          <p className="mt-2">Loading receipts...</p>
        </div>
      ) : receipts.length === 0 ? (
        <div className="py-8 text-center">
          <p>No receipts found.</p>
          <p className="mt-1 text-sm text-muted-foreground">Use the invoice page to create receipts.</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-muted-foreground text-xs">
                {COLUMNS.map((col) => (
                  <th key={col.name} className="p-2 text-left">
                    {col.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {receipts.map((receipt: any) => {
                // Get customer name from linked invoice
                const customerName = receipt.customerName || receipt.invoice?.account?.accountName || receipt.invoice?.contact?.firstName + ' ' + (receipt.invoice?.contact?.lastName || '') || '—'
                // Get modified date
                const modifiedDate = receipt.updatedAt ? `${formatDate(new Date(receipt.updatedAt))} ${new Date(receipt.updatedAt).toLocaleTimeString()}` : '—'
                // Get created by
                const createdBy = receipt.createdBy || '—'
                
                return (
                  <tr key={receipt.id} className="border-b">
                    <td className="p-2">{COLUMNS[0]?.render ? COLUMNS[0].render(receipt.createdAt) : '—'}</td>
                    <td className="p-2">{COLUMNS[1]?.render ? COLUMNS[1].render(receipt.customerName) : '—'}</td>
                    <td className="p-2">{COLUMNS[2]?.render ? COLUMNS[2].render(receipt.createdBy) : '—'}</td>
                    <td className="p-2">{COLUMNS[3]?.render ? COLUMNS[3].render(receipt.updatedAt) : '—'}</td>
                    <td className="p-2">{COLUMNS[4]?.render ? COLUMNS[4].render(receipt.status) : '—'}</td>
                    <td className="p-2">{COLUMNS[5]?.render ? COLUMNS[5].render(receipt.reference) : '—'}</td>
                    <td className="p-2 text-right">{COLUMNS[6]?.render ? COLUMNS[6].render(receipt.amount) : '—'}</td>
                    <td className="p-2">{COLUMNS[7]?.render ? COLUMNS[7].render(receipt, receipt) : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
