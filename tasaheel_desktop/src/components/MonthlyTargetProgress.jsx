import { useEffect, useMemo, useState } from 'react'
import { getMonthlyTargetsProgress } from '../api/dataApi'

const TITLES = {
  licenses_legal: 'تارجت التراخيص والاستشارات القانونية',
  orders: 'تارجت الطلبات',
  offers: 'تارجت العروض',
  efficiency: 'تارجت رفع كفاءة',
  office_services: 'تارجت الخدمات المكتبية',
  manager_registration: 'تارجت تسجيل مدير',
}

const fmt = (n) => Number(n || 0).toFixed(2)

export default function MonthlyTargetProgress({ sectionKey, compact = false }) {
  const [data, setData] = useState({ month: '', targets: {} })

  useEffect(() => {
    let off = false
    getMonthlyTargetsProgress().then((res) => {
      if (!off) setData(res || { month: '', targets: {} })
    })
    return () => { off = true }
  }, [])

  const periodLabel = useMemo(() => {
    if (data?.month) return data.month
    if (data?.period_start && data?.period_end) return `من ${data.period_start} إلى ${data.period_end}`
    return ''
  }, [data])

  const rows = useMemo(() => {
    const t = data?.targets || {}
    const keys = sectionKey ? [sectionKey] : Object.keys(TITLES)
    return keys
      .map((k) => ({ key: k, title: TITLES[k], ...(t[k] || {}) }))
      .filter((r) => r.enabled)
  }, [data, sectionKey])

  if (!rows.length) return null

  return (
    <div className={`rounded-2xl border border-cyan-500/30 bg-slate-800/50 ${compact ? 'p-4' : 'p-5'} mb-4`}>
      {!sectionKey && (
        <h3 className="text-white font-bold mb-3">
          التارجت {periodLabel ? `(${periodLabel})` : ''}
        </h3>
      )}
      <div className="space-y-4">
        {rows.map((r) => (
          <div key={r.key} className="rounded-xl border border-slate-600/40 bg-slate-900/40 p-3">
            <div className="flex items-center justify-between mb-2">
              <p className="text-slate-100 font-semibold text-sm">{r.title}</p>
              <p className="text-slate-400 text-xs">{periodLabel}</p>
            </div>

            <p className="text-slate-300 text-xs mb-1">
              الفلوس المدفوعة: {fmt(r.done_amount)} / {fmt(r.target_amount)} - المتبقي: {fmt(r.remaining_amount)}
            </p>
            <div className="w-full h-2 rounded-full bg-slate-700 overflow-hidden mb-2">
              <div className="h-full bg-emerald-500" style={{ width: `${Math.max(0, Math.min(100, Number(r.percent_amount || 0)))}%` }} />
            </div>

            <p className="text-slate-300 text-xs mb-1">
              عدد الطلبات: {Number(r.done_count || 0)} / {Number(r.target_count || 0)} - المتبقي: {Number(r.remaining_count || 0)}
            </p>
            <div className="w-full h-2 rounded-full bg-slate-700 overflow-hidden">
              <div className="h-full bg-cyan-500" style={{ width: `${Math.max(0, Math.min(100, Number(r.percent_count || 0)))}%` }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
