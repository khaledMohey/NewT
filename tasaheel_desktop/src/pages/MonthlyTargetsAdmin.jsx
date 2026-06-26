import { useEffect, useState } from 'react'
import LogoImg from '../components/LogoImg'
import { getMonthlyTargetsSettings, updateMonthlyTargetsSettings } from '../api/dataApi'
import { useToast } from '../contexts/ToastContext'

const DEFAULT = {
  licenses_legal: { enabled: false, target_amount: '', target_count: '' },
  orders: { enabled: false, target_amount: '', target_count: '' },
  offers: { enabled: false, target_amount: '', target_count: '' },
  efficiency: { enabled: false, target_amount: '', target_count: '' },
  office_services: { enabled: false, target_amount: '', target_count: '' },
  manager_registration: { enabled: false, target_amount: '', target_count: '' },
}

const LABELS = {
  licenses_legal: 'التراخيص والاستشارات القانونية',
  orders: 'الطلبات',
  offers: 'العروض',
  efficiency: 'رفع كفاءة',
  office_services: 'خدمات مكتبية',
  manager_registration: 'تسجيل مدير',
}

export default function MonthlyTargetsAdmin() {
  const { showToast } = useToast()
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [periodStart, setPeriodStart] = useState('')
  const [periodEnd, setPeriodEnd] = useState('')
  const [targets, setTargets] = useState({ ...DEFAULT })

  useEffect(() => {
    let off = false
    setLoading(true)
    getMonthlyTargetsSettings().then((res) => {
      if (off) return
      const incoming = res?.monthly_targets && typeof res.monthly_targets === 'object' ? res.monthly_targets : {}
      setPeriodStart(typeof incoming.period_start === 'string' ? incoming.period_start.slice(0, 10) : '')
      setPeriodEnd(typeof incoming.period_end === 'string' ? incoming.period_end.slice(0, 10) : '')
      const merged = Object.keys(DEFAULT).reduce((acc, k) => {
        const r = incoming[k] || {}
        acc[k] = { enabled: !!r.enabled, target_amount: r.target_amount ?? '', target_count: r.target_count ?? '' }
        return acc
      }, {})
      setTargets(merged)
      setLoading(false)
    })
    return () => { off = true }
  }, [])

  const save = async () => {
    setSaving(true)
    const payload = { period_start: periodStart || '', period_end: periodEnd || '', ...targets }
    const res = await updateMonthlyTargetsSettings(payload)
    setSaving(false)
    if (!res?.success) {
      showToast(res?.error || 'فشل الحفظ', 'error')
      return
    }
    showToast('تم حفظ التارجت والفترة بنجاح', 'success')
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900">
      <div className="bg-blue-900/80 border-b border-white/10 py-5 px-6">
        <div className="max-w-4xl mx-auto flex items-center gap-4">
          <LogoImg className="h-14 w-auto object-contain" alt="تساهيل" />
          <div>
            <h1 className="text-2xl font-bold text-white">التارجت والفترة</h1>
            <p className="text-slate-400 text-sm">حدد فترة الاحتساب (من — إلى) أو اتركها فارغة لاستخدام الشهر الحالي تلقائياً</p>
          </div>
        </div>
      </div>

      <div className="max-w-4xl mx-auto p-6">
        <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-5">
          {loading ? (
            <div className="text-slate-300">جاري التحميل...</div>
          ) : (
            <div className="space-y-3">
              <div className="rounded-xl border border-cyan-500/30 bg-slate-900/40 p-4 mb-4">
                <p className="text-slate-200 font-semibold mb-3">فترة التارجت (اختياري)</p>
                <p className="text-slate-500 text-xs mb-3">إذا حددت تاريخ البداية والنهاية، يُحسب التقدم على الطلبات والمدفوعات ضمن هذه الفقط. إذا تركت الحقلين فارغين يُستخدم الشهر التقويمي الحالي.</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-sm text-slate-400 mb-1">من تاريخ</label>
                    <input
                      type="date"
                      value={periodStart}
                      onChange={(e) => setPeriodStart(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-xl bg-slate-800/50 border border-slate-600/50 text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-sm text-slate-400 mb-1">إلى تاريخ</label>
                    <input
                      type="date"
                      value={periodEnd}
                      onChange={(e) => setPeriodEnd(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-xl bg-slate-800/50 border border-slate-600/50 text-white"
                    />
                  </div>
                </div>
              </div>
              {Object.keys(LABELS).map((k) => {
                const row = targets[k] || DEFAULT[k]
                return (
                  <div key={k} className="rounded-xl border border-slate-700/40 p-3 bg-slate-900/40">
                    <div className="flex items-center justify-between mb-2">
                      <p className="text-slate-100 font-semibold">{LABELS[k]}</p>
                      <label className="flex items-center gap-2 text-sm text-slate-300">
                        <input
                          type="checkbox"
                          checked={!!row.enabled}
                          onChange={(e) => setTargets((p) => ({ ...p, [k]: { ...row, enabled: e.target.checked } }))}
                          className="rounded text-cyan-500"
                        />
                        تفعيل
                      </label>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={row.target_amount}
                        onChange={(e) => setTargets((p) => ({ ...p, [k]: { ...row, target_amount: e.target.value } }))}
                        placeholder="تارجت الفلوس الشهري"
                        className="w-full px-4 py-2.5 rounded-xl bg-slate-800/50 border border-slate-600/50 text-white"
                      />
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={row.target_count}
                        onChange={(e) => setTargets((p) => ({ ...p, [k]: { ...row, target_count: e.target.value } }))}
                        placeholder="تارجت عدد الطلبات الشهري"
                        className="w-full px-4 py-2.5 rounded-xl bg-slate-800/50 border border-slate-600/50 text-white"
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          <div className="mt-5">
            <button
              type="button"
              onClick={save}
              disabled={saving || loading}
              className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-medium disabled:opacity-60"
            >
              {saving ? 'جاري الحفظ...' : 'حفظ التارجت'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
