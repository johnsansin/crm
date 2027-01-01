'use client'

import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { setNonce } from 'get-nonce'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { ThemeProvider } from '@/lib/theme'
import { ToastProvider } from '@/lib/toast'
import { useAuthStore } from '@/lib/auth'

/**
 * Clears the React Query cache whenever the auth token changes (login,
 * logout, account switch). Without this, cached rows from a previous
 * session/organisation can briefly appear for the next user before the
 * refetch completes, or a stale empty list can be shown until a manual
 * refresh. Organisation data must never leak between sessions.
 */
function AuthCacheBridge() {
  const queryClient = useQueryClient()
  const token = useAuthStore(s => s.token)
  const firstRun = useRef(true)

  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false
      return
    }
    void queryClient.cancelQueries()
    queryClient.removeQueries()
    queryClient.clear()
  }, [token, queryClient])

  return null
}

export function Providers({ children, nonce }: { children: React.ReactNode; nonce?: string }) {
  // Radix scroll-lock styles must carry the current document nonce.
  if (typeof window !== 'undefined' && nonce) setNonce(nonce)
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: {
    retry: 1,
    staleTime: 30_000,
    gcTime: 15 * 60_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  } } }))
  useEffect(() => {
    const observer = new IntersectionObserver(entries => entries.forEach(entry => {
      if (entry.isIntersecting) { entry.target.classList.add('revealed'); observer.unobserve(entry.target) }
    }), { threshold: 0.1 })
    let frame = 0
    const observe = () => {
      frame = 0
      document.querySelectorAll('.reveal:not(.revealed)').forEach(element => observer.observe(element))
    }
    const scheduleObserve = () => { if (!frame) frame = window.requestAnimationFrame(observe) }
    const mutations = new MutationObserver(scheduleObserve)
    observe(); mutations.observe(document.body, { childList: true, subtree: true })
    return () => { if (frame) window.cancelAnimationFrame(frame); mutations.disconnect(); observer.disconnect() }
  }, [])
  return <ErrorBoundary><QueryClientProvider client={queryClient}><AuthCacheBridge /><ThemeProvider><ToastProvider>{children}</ToastProvider></ThemeProvider></QueryClientProvider></ErrorBoundary>
}
