'use client'

import { useState, useEffect } from 'react'
import { useParams } from 'react-router'
import { api } from '@/lib/api'
import { useAuthStore } from '@/lib/auth'
import { useToast } from '@/lib/toast'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { AlertTriangle, Loader2, Pencil, Trash2, FileDown, Eye, Check, Info } from 'lucide-react'
import { formatDate, formatDateTime, orgCurrency } from '@/lib/org-format'

export default function ReceiptDetailPage() {
  const { receiptId } = useParams()
  const { user } = useAuthStore()
  const [receipt, setReceipt] = useState<any>(null)
  const [loading, setLoading] = true

  const loadReceipt = async () => {
    setLoading(true)
    try {
      const companyId = user?.companyId || ''
      const resp = await api.getReceiptById(receiptId as string)
      setReceipt(resp.data || null)
    } catch (e) {
      setReceipt(null)
      showToast({ title: 'Error', description: 'Failed to load receipt details', variant: 'destructive' })
    }
    setLoading(false)
  }

  useEffect(() => {
    if (receiptId) {
      loadReceipt()
    }
  }, [receiptId])

  const showToast = (params: any) => {
    if (params.title) {
      alert(`${params.title}: ${params.description}`)
    }
  }

  if (loading || !receiptId) {
    return (
      <div className="p-8 text-center">
        <Loader2 className="animate-spin h-8 w-8 mx-auto" />
        <p className="mt-2">Loading receipt detail...</p>
      </div>
    )
  }

  if (!receipt) {
    return (
      <div className="p-8 text-center">
        <p>Receipt not found</p>
        <Button onClick={() => window.history.back()}>← Back to Receipts</Button>
      </div>
    )
  }

  // Resolve customer name from linked invoice
  const customerName = receipt.customerName || 
    receipt.invoice?.account?.accountName || 
    receipt.invoice?.contact?.firstName + ' ' + (receipt.invoice?.contact?.lastName || '') || '—'

  // Resolve created by
  const createdBy = receipt.createdBy || '—'

  // Resolve modified date and time
  const modifiedDate = receipt.updatedAt ? formatDateTime(receipt.updatedAt) : '—'
  const createdDate = receipt.createdAt ? formatDateTime(receipt.createdAt) : '—'

  // Status badge
  const statusBadge = receipt.status === 'posted' ? (
    <span className="bg-green-100 text-green-700 text-xs px-2 py-1 rounded">
      Posted
    </span>
  ) : (
    <span className="bg-yellow-100 text-yellow-700 text-xs px-2 py-1 rounded">
      Draft
    </span>
  )

  return (
    <div className="p-6 sm:p-8 max-w-4xl mx-auto">
      <Card>
        <CardHeader>
          <CardTitle>Receipt Details</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          
          {/* Receipt Date */}
          <div>
            <p className="text-sm text-muted-foreground mb-1">Receipt Date</p>
            <p className="font-medium">{createdDate}</p>
          </div>

          {/* Customer Name */}
          <div>
            <p className="text-sm text-muted-foreground mb-1">Customer</p>
            <p className="font-medium">{customerName}</p>
          </div>

          {/* Added By */}
          <div>
            <p className="text-sm text-muted-foreground mb-1">Added By</p>
            <p className="font-medium">{createdBy}</p>
          </div>

          {/* Modified */}
          <div>
            <p className="text-sm text-muted-foreground mb-1">Last Modified</p>
            <p className="font-medium">{modifiedDate}</p>
          </div>

          {/* Status */}
          <div>
            <p className="text-sm text-muted-foreground mb-1">Status</p>
            {statusBadge}
          </div>

          {/* Reference */}
          <div>
            <p className="text-sm text-muted-foreground mb-1">Reference</p>
            <p className="font-medium">{receipt.reference || '—'}</p>
          </div>

          {/* Amount */}
          <div>
            <p className="text-sm text-muted-foreground mb-1">Amount</p>
            <p className="font-medium">${Number(receipt.amount || 0).toFixed(2)}</p>
          </div>

          {/* Method */}
          <div>
            <p className="text-sm text-muted-foreground mb-1">Method</p>
            <p className="font-medium">{receipt.method || '—'}</p>
          </div>

          {/* Notes */}
          {receipt.notes && (
            <div>
              <p className="text-sm text-muted-foreground mb-1">Notes</p>
              <p className="font-medium break-all">{receipt.notes}</p>
            </div>
          )}

          {/* Invoice Info */}
          {receipt.invoice && (
            <div>
              <p className="text-sm text-muted-foreground mb-1">Linked Invoice</p>
              <p className="font-medium break-all">
                {receipt.invoice.invoiceId || '—'}
              </p>
            </div>
          )}

          {/* Actions */}
          <div className="pt-4 border-t">
            <p className="text-sm text-muted-foreground mb-2">Actions</p>
            <div className="flex gap-2">
              {receipt.status === 'draft' && (
                <Button size="sm" onClick={() => window.open(`/api/receipts/${receipt.id}/status?status=posted`, '_blank')}>
                  Post Receipt
                </Button>
              )}
              {receipt.status === 'draft' ? (
                <Button size="sm" onClick={() => window.open(`/api/receipts/${receipt.id}`, '_blank')}>
                  Edit Receipt
                </Button>
              ) : (
                <span className="text-xs text-muted-foreground">Locked</span>
              )}
              <Button size="sm" onClick={() => window.open(`/api/receipts/${receipt.id}/voucher`, '_blank')}>
                Print Voucher
              </Button>
            </div>
          </div>

        </CardContent>
      </Card>
    </div>
  )
}
