'use client'

import { useState, useCallback, useEffect, useRef, createContext, useContext } from 'react'
import { CheckCircle2, XCircle, Info, X } from 'lucide-react'

export interface Toast {
  id: string
  title: string
  description?: string
  variant?: 'default' | 'destructive' | 'success'
  duration?: number
}

interface ToastContextType {
  toasts: Toast[]
  addToast: (t: Omit<Toast, 'id'>) => void
  removeToast: (id: string) => void
}

const ToastContext = createContext<ToastContextType>({
  toasts: [],
  addToast: () => {},
  removeToast: () => {},
})

export function useToast() {
  return useContext(ToastContext)
}

function ToastIcon({ variant }: { variant?: Toast['variant'] }) {
  if (variant === 'success') return <CheckCircle2 size={18} className="text-emerald-500" />
  if (variant === 'destructive') return <XCircle size={18} className="text-red-500" />
  return <Info size={18} className="text-blue-500" />
}

const ACCENTS: Record<string, { border: string; bar: string }> = {
  success: { border: 'border-l-emerald-500', bar: 'bg-emerald-500' },
  destructive: { border: 'border-l-red-500', bar: 'bg-red-500' },
  default: { border: 'border-l-blue-500', bar: 'bg-blue-500' },
}

function ToastCard({ toast, remove }: { toast: Toast; remove: (id: string) => void }) {
  const [leaving, setLeaving] = useState(false)
  const duration = toast.duration ?? (toast.variant === 'destructive' ? 12000 : 5000)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const dismiss = useCallback(() => {
    setLeaving(true)
    setTimeout(() => remove(toast.id), 220)
  }, [remove, toast.id])

  useEffect(() => {
    timer.current = setTimeout(dismiss, duration)
    return () => { if (timer.current) clearTimeout(timer.current) }
  }, [duration, dismiss])

  const accent = ACCENTS[toast.variant || 'default'] || ACCENTS.default

  return (
    <div
      role="status"
      className={`pointer-events-auto relative w-[350px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-slate-200/80 dark:border-slate-700/80 border-l-4 ${accent.border} bg-white/95 dark:bg-slate-900/95 shadow-2xl shadow-slate-900/10 backdrop-blur transition-all duration-200 ${
        leaving ? 'opacity-0 translate-x-6' : 'animate-in fade-in slide-in-from-right-8 zoom-in-95 duration-300'
      }`}
    >
      <div className="flex items-start gap-3 p-3.5 pr-2.5">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800">
          <ToastIcon variant={toast.variant} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold leading-snug text-slate-900 dark:text-slate-100">{toast.title}</p>
          {toast.description && <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{toast.description}</p>}
        </div>
        <button onClick={dismiss} aria-label="Dismiss" className="mt-0.5 shrink-0 rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200">
          <X size={14} />
        </button>
      </div>
      <div className="h-1 w-full bg-slate-100 dark:bg-slate-800">
        <div
          className={`h-full ${accent.bar} opacity-70`}
          style={{ animation: `toast-shrink ${duration}ms linear forwards` }}
        />
      </div>
    </div>
  )
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])

  const addToast = useCallback((t: Omit<Toast, 'id'>) => {
    const id = Math.random().toString(36).slice(2)
    setToasts(prev => [...prev.slice(-4), { ...t, id }])
  }, [])

  const removeToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id))
  }, [])

  return (
    <ToastContext.Provider value={{ toasts, addToast, removeToast }}>
      {children}
      <style>{`@keyframes toast-shrink{from{width:100%}to{width:0%}}`}</style>
      <div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex flex-col-reverse gap-2">
        {toasts.map(toast => (
          <ToastCard key={toast.id} toast={toast} remove={removeToast} />
        ))}
      </div>
    </ToastContext.Provider>
  )
}
