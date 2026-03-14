import { useState, useEffect, useRef } from 'react'

const SyncStatus = () => {
  const [isOnline, setIsOnline] = useState(true)
  const autoSyncRef = useRef(false)
  const [isDbConnected, setIsDbConnected] = useState(true)
  const [pendingOffline, setPendingOffline] = useState(0)
  const [lastSync, setLastSync] = useState(null)
  const [syncing, setSyncing] = useState(false)

  useEffect(() => {
    checkStatus()
    const interval = setInterval(checkStatus, 5000)
    return () => clearInterval(interval)
  }, [])

  // مزامنة كاملة تلقائية كل 30 ثانية (عند الاتصال)
  useEffect(() => {
    if (!window.electronAPI?.syncFull) return
    const runAutoSync = async () => {
      if (autoSyncRef.current) return
      try {
        const online = await window.electronAPI.syncIsOnline?.()
        if (!online) return
        autoSyncRef.current = true
        const res = await window.electronAPI.syncFull()
        if (res?.success) {
          setLastSync(new Date().toLocaleTimeString('ar-SA'))
          setPendingOffline(await (window.electronAPI.dbGetPendingOfflineCount?.() ?? 0))
        }
      } catch (_) {}
      finally { autoSyncRef.current = false }
    }
    const interval = setInterval(runAutoSync, 30000)
    runAutoSync() // تشغيل أول مزامنة فوراً
    return () => clearInterval(interval)
  }, [])

  const checkStatus = async () => {
    if (window.electronAPI) {
      const [online, dbConnected, pending] = await Promise.all([
        window.electronAPI.syncIsOnline(),
        window.electronAPI.dbIsDbConnected?.() ?? true,
        window.electronAPI.dbGetPendingOfflineCount?.() ?? 0
      ])
      setIsOnline(online)
      setIsDbConnected(dbConnected)
      setPendingOffline(pending)
    }
  }

  const handleSync = async () => {
    if (!window.electronAPI?.syncFull || syncing) return

    setSyncing(true)
    try {
      const res = await window.electronAPI.syncFull()
      if (res?.success) {
        setLastSync(new Date().toLocaleTimeString('ar-SA'))
        setPendingOffline(await (window.electronAPI.dbGetPendingOfflineCount?.() ?? 0))
      }
    } catch (error) {
      console.error('Sync error:', error)
    } finally {
      setSyncing(false)
    }
  }

  // متصل = قاعدة البيانات متصلة (أو الـ API يعمل)
  const connected = isDbConnected || isOnline

  return (
    <div className="fixed bottom-4 left-4 bg-white rounded-lg shadow-lg p-3 flex flex-col gap-2 z-50">
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2">
          <div className={`w-3 h-3 rounded-full ${connected ? 'bg-green-500' : 'bg-red-500'}`} />
          <span className="text-sm text-gray-600">
            {connected ? 'متصل' : 'غير متصل'}
          </span>
        </div>
        <button
          onClick={handleSync}
          disabled={syncing}
          className="text-xs bg-primary text-white px-3 py-1 rounded hover:bg-primary-light disabled:opacity-50"
        >
          {syncing ? 'جاري المزامنة...' : 'مزامنة'}
        </button>
        {lastSync && <span className="text-xs text-gray-500">آخر مزامنة: {lastSync}</span>}
      </div>
      {pendingOffline > 0 && (
        <span className="text-xs text-amber-600">
          {pendingOffline} سجلات بانتظار المزامنة — ستُرفع تلقائياً عند عودة الاتصال
        </span>
      )}
    </div>
  )
}

export default SyncStatus
