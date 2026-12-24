import { createContext, useContext, useState, useCallback, useEffect } from 'react'

const ToastContext = createContext(null)

const isCompletionMessage = (message, type) => {
  if (type === 'error' || type === 'warning') return false
  const text = String(message || '').trim()
  return type === 'success' || text.startsWith('تم')
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])

  const showToast = useCallback((message, type = 'info') => {
    if (!message) return
    const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`
    const centered = isCompletionMessage(message, type)
    setToasts((prev) => [...prev, { id, message, type, centered }])
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id))
    }, centered ? 1000 : 4000)
  }, [])

  const cornerToasts = toasts.filter((t) => !t.centered)
  const centeredToasts = toasts.filter((t) => t.centered)

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div className="fixed bottom-4 left-4 right-4 z-[9999] flex flex-col gap-2 pointer-events-none" dir="rtl">
        {cornerToasts.map((t) => (
          <div
            key={t.id}
            className={`rounded-xl px-4 py-3 shadow-lg border pointer-events-auto ${
              t.type === 'success'
                ? 'bg-emerald-600/95 text-white border-emerald-500/50'
                : t.type === 'error'
                ? 'bg-rose-600/95 text-white border-rose-500/50'
                : 'bg-slate-700/95 text-slate-100 border-slate-500/50'
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>
      {centeredToasts.length > 0 && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center pointer-events-none px-4" dir="rtl">
          <div className="rounded-2xl px-8 py-5 shadow-2xl border bg-emerald-600 text-white border-emerald-400/60 text-lg font-bold text-center max-w-lg">
            {centeredToasts[centeredToasts.length - 1].message}
          </div>
        </div>
      )}
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) return { showToast: () => {} }
  return ctx
}

export function useFlashSuccess(message) {
  const { showToast } = useToast()
  useEffect(() => {
    const text = String(message || '').trim()
    if (text) showToast(text, 'success')
  }, [message, showToast])
}
