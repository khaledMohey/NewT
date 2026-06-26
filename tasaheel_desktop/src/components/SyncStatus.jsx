import { useState, useEffect } from 'react'

const SyncStatus = () => {
  const [isOnline, setIsOnline] = useState(true)
  const [pendingOffline, setPendingOffline] = useState(0)
  const [syncing, setSyncing] = useState(false)
  const [syncStep, setSyncStep] = useState(null)
  const [completedSteps, setCompletedSteps] = useState([])

  useEffect(() => {
    const refreshPending = async () => {
      if (window.electronAPI?.dbGetPendingOfflineCount) {
        setPendingOffline(await window.electronAPI.dbGetPendingOfflineCount())
      }
    }
    refreshPending()
    window.electronAPI?.syncIsOnline?.().then((o) => setIsOnline(!!o))

    const unsubConn = window.electronAPI?.onConnectionChanged?.((online) => {
      setIsOnline(!!online)
      refreshPending()
    })

    const unsubProgress = window.electronAPI?.onSyncProgress?.((p) => {
      if (p.phase === 'start' || p.phase === 'running') {
        setSyncing(true)
        if (p.phase === 'running') {
          setSyncStep({ label: p.label, current: p.current, total: p.total })
        }
      }
      if (p.phase === 'step_done') {
        setCompletedSteps((prev) => {
          const next = [...prev, { label: p.label, ok: p.ok !== false }]
          return next.length > 8 ? next.slice(-8) : next
        })
        setSyncStep({ label: p.label, current: p.current, total: p.total })
        refreshPending()
      }
      if (p.phase === 'done') {
        setSyncing(false)
        setSyncStep(null)
        refreshPending()
        window.setTimeout(() => setCompletedSteps([]), 4000)
      }
    })

    return () => {
      if (typeof unsubConn === 'function') unsubConn()
      if (typeof unsubProgress === 'function') unsubProgress()
    }
  }, [])

  return (
    <div className="fixed bottom-4 left-4 bg-white rounded-lg shadow-lg p-3 flex flex-col gap-2 z-50 print-hide max-w-xs">
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2">
          <div className={`w-3 h-3 rounded-full ${isOnline ? 'bg-green-500' : 'bg-amber-500'}`} />
          <span className="text-sm text-gray-600">
            {isOnline ? 'متصل بالسيرفر' : 'وضع أوفلاين — محلي'}
          </span>
        </div>
      </div>

      {syncing && syncStep && (
        <div className="text-xs text-cyan-700 border-t border-gray-100 pt-2">
          <div className="flex items-center gap-2 mb-1">
            <span className="inline-block w-3 h-3 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin shrink-0" />
            <span>مزامنة في الخلفية ({syncStep.current}/{syncStep.total})</span>
          </div>
          <p className="text-gray-600 truncate">{syncStep.label}</p>
        </div>
      )}

      {!syncing && completedSteps.length > 0 && (
        <div className="text-xs text-gray-500 border-t border-gray-100 pt-2 space-y-0.5">
          {completedSteps.slice(-3).map((s, i) => (
            <div key={`${s.label}-${i}`} className="truncate">
              {s.ok ? '✓' : '✗'} {s.label}
            </div>
          ))}
        </div>
      )}

      {pendingOffline > 0 && !syncing && (
        <span className="text-xs text-amber-600">
          {pendingOffline} سجلات بانتظار المزامنة
        </span>
      )}
    </div>
  )
}

export default SyncStatus
