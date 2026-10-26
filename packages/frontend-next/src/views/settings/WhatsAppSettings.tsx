'use client'

import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import QRCode from 'qrcode'
import { Loader2, Link2, Unplug } from 'lucide-react'
import { WhatsAppIcon } from '@/components/icons/WhatsAppIcon'
import { api } from '@/lib/api'
import { useToast } from '@/lib/toast'
import { useAuthStore } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'

const labels: Record<string, string> = {
  disconnected: 'Not linked',
  connecting: 'Connecting…',
  qr: 'Scan QR code',
  connected: 'Connected',
  offline: 'Offline',
}

export function WhatsAppSettings({ scope }: { scope: 'platform' | 'organisation' }) {
  const user = useAuthStore(s => s.user)
  const allowed = scope === 'platform' ? !!user?.isSuperAdmin : !!user?.isAdmin && !!user?.companyId
  const cache = useQueryClient()
  const { addToast } = useToast()
  const [busy, setBusy] = useState('')
  const [qrImage, setQrImage] = useState('')
  const [disconnect, setDisconnect] = useState(false)
  const queryKey = ['whatsapp', scope, user?.id, user?.companyId]
  const status = useQuery({ queryKey, queryFn: () => api.whatsappStatus(scope), enabled: allowed, refetchInterval: 4000 })
  const data = status.data?.data
  const platform = scope === 'platform'

  useEffect(() => {
    let active = true
    setQrImage('')
    if (data?.qr) QRCode.toDataURL(data.qr, { width: 280, margin: 2 }).then(value => { if (active) setQrImage(value) }).catch(() => {})
    return () => { active = false }
  }, [data?.qr])

  async function run(name: string, work: () => Promise<unknown>, success: string) {
    if (busy) return
    setBusy(name)
    try {
      await work()
      await cache.invalidateQueries({ queryKey })
      addToast({ title: success, variant: 'success' })
    } catch (error) {
      addToast({ title: 'WhatsApp', description: error instanceof Error ? error.message : 'Please try again', variant: 'destructive' })
    } finally {
      setBusy('')
    }
  }

  if (!allowed) return <p className="text-sm text-muted-foreground">Only {platform ? 'superadmins' : 'organisation admins'} can manage this WhatsApp account.</p>
  if (status.isLoading) return <Loader2 className="animate-spin" aria-label="Loading WhatsApp settings" />
  if (status.isError) return <div role="alert" className="space-y-3"><p>{status.error.message}</p><Button onClick={() => status.refetch()}>Try again</Button></div>

  return (
    <div className="space-y-6">
      <section className="rounded-xl border bg-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <WhatsAppIcon size={24} className="text-emerald-600" />
            <div>
              <h2 className="font-semibold">{platform ? 'Platform WhatsApp' : 'Organisation WhatsApp'}</h2>
              <p className="text-sm text-muted-foreground">{data?.phone ? `+${data.phone}` : platform ? 'Link the number you want to use across the platform.' : 'Link the number you want to use for your organisation.'}</p>
            </div>
          </div>
          <span className={`rounded-full px-3 py-1 text-sm ${data?.status === 'connected' ? 'bg-emerald-500/10 text-emerald-600' : 'bg-muted text-muted-foreground'}`}>{labels[data?.status] || 'Not linked'}</span>
        </div>
        <p className="text-sm text-muted-foreground">{platform ? 'Connect a WhatsApp number for platform-level use. Each organisation links its own number separately.' : 'Use your own WhatsApp number to connect this organisation. This link stays private to your organisation.'}</p>
        {!data?.configured && <p role="alert" className="text-sm text-destructive">WhatsApp needs server configuration before linking. Contact your system administrator.</p>}
        {data?.error && <p role="alert" className="text-sm text-amber-600">{data.error}</p>}
        {data?.status === 'qr' && (
          <div className="flex flex-col items-start gap-5 sm:flex-row">
            {qrImage
              ? <img src={qrImage} alt="Scan this QR code with WhatsApp to link your account" width={280} height={280} className="rounded-lg bg-white" />
              : <Loader2 className="animate-spin" />}
            <ol className="list-decimal space-y-2 pl-5 text-sm">
              <li>Open WhatsApp on your phone.</li>
              <li>Open Settings or the menu, then Linked devices.</li>
              <li>Tap Link a device and scan this QR code.</li>
              <li>Wait for the status to show Connected.</li>
            </ol>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button disabled={!!busy || !data?.configured || ['connected', 'connecting', 'qr'].includes(data?.status)} onClick={() => run('connect', () => api.whatsappConnect(scope), 'WhatsApp linking started')}>
            <Link2 size={16} className="mr-2" />Link WhatsApp
          </Button>
          {data?.status !== 'disconnected' && (
            <Button variant="outline" disabled={!!busy} onClick={() => setDisconnect(true)}>
              <Unplug size={16} className="mr-2" />Disconnect
            </Button>
          )}
          {busy && <Loader2 className="animate-spin self-center" size={18} />}
        </div>
      </section>
      <ConfirmDialog
        open={disconnect}
        onOpenChange={setDisconnect}
        title="Disconnect WhatsApp?"
        description={platform ? 'This removes the linked platform session. You can link the number again later.' : 'This removes the linked session for your organisation. You can link your number again later.'}
        confirmLabel="Disconnect"
        onConfirm={() => { setDisconnect(false); void run('disconnect', () => api.whatsappDisconnect(scope), 'WhatsApp disconnected') }}
      />
    </div>
  )
}
