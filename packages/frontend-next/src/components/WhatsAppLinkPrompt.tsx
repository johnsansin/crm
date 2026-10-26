'use client'

import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import QRCode from 'qrcode'
import { CheckCircle2, Loader2, QrCode, ShieldCheck, Smartphone } from 'lucide-react'
import { api } from '@/lib/api'
import { useAuthStore } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { WhatsAppIcon } from '@/components/icons/WhatsAppIcon'

type Phase = 'idle' | 'starting' | 'qr' | 'linked'

export function WhatsAppLinkPrompt() {
  const { user, token } = useAuthStore()
  const queryClient = useQueryClient()
  const eligible = !!user?.isAdmin && !!user?.companyId
  const promptKey = eligible && user?.id && token ? `whatsapp-link-prompt:${user.id}:${token}` : ''
  const [check, setCheck] = useState(false)
  const [open, setOpen] = useState(false)
  const [phase, setPhase] = useState<Phase>('idle')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [qrImage, setQrImage] = useState('')
  const started = useRef(false)

  useEffect(() => {
    if (!promptKey) {
      setCheck(false)
      return
    }
    if (sessionStorage.getItem(promptKey)) return
    const timer = window.setTimeout(() => setCheck(true), 1200)
    return () => window.clearTimeout(timer)
  }, [promptKey])

  const statusQuery = useQuery({
    queryKey: ['whatsapp', 'organisation', user?.id, user?.companyId],
    queryFn: () => api.whatsappStatus('organisation'),
    enabled: eligible && (check || open),
    refetchInterval: open ? 3000 : false,
    refetchIntervalInBackground: true,
    refetchOnMount: 'always',
    retry: 1,
  })
  const status = statusQuery.data?.data

  useEffect(() => {
    if (!check || !status || !promptKey || !statusQuery.isFetchedAfterMount) return
    sessionStorage.setItem(promptKey, 'checked')
    setCheck(false)
    if (status.configured && status.status !== 'connected') setOpen(true)
  }, [check, status, promptKey, statusQuery.isFetchedAfterMount])

  useEffect(() => {
    if (statusQuery.isError && check) setCheck(false)
  }, [statusQuery.isError, check])

  useEffect(() => {
    if (!open || !started.current) return
    if (status?.status === 'qr') {
      setPhase('qr')
      setError('')
    } else if (status?.status === 'connected') {
      setPhase('linked')
      setError('')
    } else if (status?.status === 'offline') {
      setPhase('idle')
      setError(status.error || 'Could not connect to WhatsApp. Please try again.')
    }
  }, [open, status?.status, status?.error])

  useEffect(() => {
    if (!open || status?.status !== 'connected') return
    setPhase('linked')
    const timer = window.setTimeout(() => setOpen(false), 2600)
    return () => window.clearTimeout(timer)
  }, [open, status?.status])

  useEffect(() => {
    let active = true
    setQrImage('')
    if (open && status?.qr) {
      QRCode.toDataURL(status.qr, { width: 240, margin: 1, color: { dark: '#0f172a', light: '#ffffff' } })
        .then(value => { if (active) setQrImage(value) })
        .catch(() => {})
    }
    return () => { active = false }
  }, [open, status?.qr])

  function close() {
    const shouldDisconnect = started.current && status?.status !== 'connected'
    setOpen(false)
    setPhase('idle')
    setError('')
    setQrImage('')
    started.current = false
    if (shouldDisconnect) void api.whatsappDisconnect('organisation').catch(() => {})
  }

  async function link() {
    if (busy) return
    setBusy(true)
    setError('')
    started.current = true
    setPhase('starting')
    try {
      await api.whatsappConnect('organisation')
      await queryClient.invalidateQueries({ queryKey: ['whatsapp', 'organisation', user?.id, user?.companyId] })
      await statusQuery.refetch().catch(() => {})
    } catch (e) {
      started.current = false
      setPhase('idle')
      setError(e instanceof Error ? e.message : 'Could not start WhatsApp linking. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={next => { if (!next) close() }}>
      <DialogContent className="max-w-md gap-0 overflow-hidden border-0 bg-card p-0 shadow-2xl [&>button]:z-20 [&>button]:text-white/80 [&>button]:hover:text-white">
        <div className="relative overflow-hidden bg-gradient-to-br from-[#075E54] via-[#128C7E] to-[#25D366] px-6 pb-7 pt-6 text-white">
          <div className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-white/15 blur-2xl" />
          <div className="pointer-events-none absolute -bottom-20 left-1/3 h-40 w-40 rounded-full bg-[#34B7F1]/30 blur-2xl" />
          <div className="relative flex items-start gap-4">
            <div className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-white/20 shadow-lg ring-1 ring-white/30 backdrop-blur">
              <WhatsAppIcon size={32} />
            </div>
            <div className="min-w-0 pt-0.5">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider ring-1 ring-white/20">
                <span className={`h-1.5 w-1.5 rounded-full ${phase === 'linked' ? 'bg-white' : phase === 'qr' ? 'bg-emerald-300' : 'bg-lime-300'}`} />
                {phase === 'linked' ? 'Connected' : phase === 'qr' ? 'Scan QR code' : 'Action needed'}
              </span>
              <DialogTitle className="mt-2 text-xl font-bold tracking-tight text-white">
                {phase === 'linked' ? 'WhatsApp is connected' : phase === 'qr' ? 'Scan to link your WhatsApp' : 'Your WhatsApp is not linked'}
              </DialogTitle>
              <DialogDescription className="mt-1 text-sm text-white/80">
                {phase === 'linked' ? 'Your organisation is ready to use WhatsApp.' : phase === 'qr' ? 'Use your phone to scan the QR code below.' : "Connect your organisation's WhatsApp number to BizForce CRM."}
              </DialogDescription>
            </div>
          </div>
        </div>

        <div className="px-6 py-5">
          {phase === 'linked' ? (
            <div className="flex flex-col items-center py-3 text-center">
              <div className="grid h-16 w-16 place-items-center rounded-full bg-emerald-500/10 text-emerald-600">
                <CheckCircle2 size={36} />
              </div>
              <h3 className="mt-4 text-lg font-semibold">WhatsApp connected</h3>
              <p className="mt-1 text-sm text-muted-foreground">{status?.phone ? `+${status.phone} is now linked to your organisation.` : 'Your organisation WhatsApp is now linked.'}</p>
            </div>
          ) : phase === 'qr' || (started.current && status?.status === 'qr') ? (
            <div className="space-y-4">
              <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
                <div className="relative shrink-0 rounded-2xl border bg-white p-3 shadow-sm">
                  {qrImage ? <img src={qrImage} alt="WhatsApp linking QR code" width={200} height={200} className="h-[200px] w-[200px] rounded-lg" /> : <div className="grid h-[200px] w-[200px] place-items-center"><Loader2 className="animate-spin text-emerald-600" /></div>}
                  <span className="absolute -right-2 -top-2 grid h-7 w-7 place-items-center rounded-full bg-emerald-600 text-white shadow"><QrCode size={15} /></span>
                </div>
                <div className="min-w-0">
                  <h3 className="font-semibold">Scan with WhatsApp</h3>
                  <ol className="mt-2 space-y-2 text-sm text-muted-foreground">
                    <li className="flex gap-2"><span className="font-semibold text-foreground">1.</span> Open WhatsApp on your phone.</li>
                    <li className="flex gap-2"><span className="font-semibold text-foreground">2.</span> Go to Settings → Linked devices.</li>
                    <li className="flex gap-2"><span className="font-semibold text-foreground">3.</span> Tap Link a device and scan this code.</li>
                  </ol>
                  <p className="mt-3 flex items-center gap-2 text-xs font-medium text-emerald-600"><span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" /><span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" /></span> Waiting for your scan…</p>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">The QR code refreshes automatically. Keep this window open until the connection is confirmed.</p>
            </div>
          ) : phase === 'starting' || busy || status?.status === 'connecting' ? (
            <div className="flex flex-col items-center py-8 text-center">
              <div className="grid h-16 w-16 place-items-center rounded-full bg-emerald-500/10"><Loader2 size={30} className="animate-spin text-emerald-600" /></div>
              <h3 className="mt-4 text-lg font-semibold">Starting WhatsApp…</h3>
              <p className="mt-1 text-sm text-muted-foreground">Preparing a secure QR code for you.</p>
            </div>
          ) : (
            <div className="space-y-5">
              <p className="text-sm leading-relaxed text-muted-foreground">
                Stay reachable and keep your organisation&apos;s conversations in one place. Linking takes less than a minute.
              </p>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { icon: QrCode, label: 'Scan to link' },
                  { icon: ShieldCheck, label: 'Secure' },
                  { icon: Smartphone, label: 'Keep your number' },
                ].map(({ icon: Icon, label }) => (
                  <div key={label} className="rounded-xl border bg-muted/40 px-2 py-3 text-center">
                    <Icon size={18} className="mx-auto text-emerald-600" />
                    <p className="mt-1.5 text-[11px] font-medium text-muted-foreground">{label}</p>
                  </div>
                ))}
              </div>
              {error && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
              <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">You can also do this later from <span className="font-medium text-foreground">Settings → WhatsApp</span>.</p>
            </div>
          )}
        </div>

        <div className="border-t bg-muted/20 px-6 pb-5 pt-4">
          {phase === 'linked' ? (
            <Button className="w-full" onClick={() => setOpen(false)}>Done</Button>
          ) : phase === 'qr' || (started.current && status?.status === 'qr') ? (
            <Button variant="outline" className="w-full" onClick={close}>Cancel linking</Button>
          ) : phase === 'starting' || busy ? (
            <Button variant="outline" className="w-full" onClick={close}>Cancel</Button>
          ) : (
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" className="sm:flex-1" onClick={close}>Not now</Button>
              <Button className="bg-gradient-to-r from-[#128C7E] to-[#25D366] text-white shadow-md shadow-emerald-500/20 hover:from-[#0f7a6d] hover:to-[#1fbe5b] sm:flex-1" onClick={link}>
                <WhatsAppIcon size={17} className="mr-2" /> Link WhatsApp
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
