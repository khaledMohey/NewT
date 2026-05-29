import { useEffect, useState, useMemo, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import LogoImg from '../components/LogoImg'
import BranchFilter from '../components/BranchFilter'
import { getAlertsDue, dismissAlert } from '../api/dataApi'
import { isDataBranchSlug } from '../utils/branchLabels'

const formatDate = (s) => {
  if (!s) return ''
  try {
    const d = new Date(String(s).replace(/\//g, '-').slice(0, 10))
    if (Number.isNaN(d.getTime())) return s
    return d.toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' })
  } catch {
    return s
  }
}

const getDisplayName = (item) => {
  try {
    const fd = typeof item?.form_data === 'string' ? JSON.parse(item.form_data || '{}') : item?.form_data || {}
    return fd.owner_name || fd.pharmacist_name || fd.pharmacy_name || item?.client_name || ''
  } catch {
    return item?.client_name || ''
  }
}

export default function ManagerRegistrationAlertsPage() {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [branchFilter, setBranchFilter] = useState(null)
  const [items, setItems] = useState([])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await getAlertsDue({ days: 366, branch: branchFilter || '' })
      let list = res?.manager_registration_pharmacy || []
      if (branchFilter && isDataBranchSlug(branchFilter)) {
        list = list.filter((r) => !r.branch || r.branch === branchFilter)
      }
      setItems(list)
    } catch {
      setItems([])
    } finally {
      setLoading(false)
    }
  }, [branchFilter])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    const id = setInterval(() => {
      load()
    }, 60000)
    return () => clearInterval(id)
  }, [load])

  const sorted = useMemo(
    () => [...items].sort((a, b) => String(a.proposed_end_date || '').localeCompare(String(b.proposed_end_date || ''))),
    [items],
  )

  const handleDismiss = async (id) => {
    try {
      await dismissAlert('manager_registration_pharmacy', id)
      await load()
    } catch (e) {
      console.error(e)
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-indigo-950/40 to-slate-900">
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-0 right-0 w-[600px] h-[600px] bg-amber-500/10 rounded-full blur-3xl" />
        <div className="absolute bottom-0 left-0 w-[500px] h-[500px] bg-cyan-500/10 rounded-full blur-3xl" />
      </div>

      <header className="relative z-10 border-b border-white/10 bg-slate-900/70 backdrop-blur-xl">
        <div className="max-w-3xl mx-auto px-6 py-5">
          <div className="flex items-center gap-4">
            <button
              type="button"
              data-app-route="/manager-registration"
              onClick={() => navigate('/manager-registration')}
              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white transition-colors"
              aria-label="رجوع"
            >
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <LogoImg className="h-12 w-auto object-contain shrink-0" alt="تساهيل" />
            <div className="flex-1 text-right">
              <h1 className="text-xl font-bold text-white">تنبيهات تسجيل المدير</h1>
              <p className="text-slate-400 text-sm">
                تظهر من تاريخ التسجيل حتى نهاية يوم «التاريخ الذي يُحتاج فيه المدير»
              </p>
            </div>
            <BranchFilter value={branchFilter} onChange={setBranchFilter} inline />
          </div>
        </div>
      </header>

      <main className="relative z-10 max-w-3xl mx-auto px-6 py-8" dir="rtl">
        <div
          className="rounded-2xl border border-amber-500/20 bg-amber-500/5 px-4 py-3 text-amber-100/90 text-sm mb-6"
        >
          بعد انتهاء موعد الحاجة للمدير يختفي التنبيه تلقائياً. يمكنك أيضاً الضغط على «حذف التنبيه» لإخفائه قبل ذلك
          (لن يُحذف سجل الطلب من القائمة الموحّدة في صفحات التسجيل).
        </div>

        {loading ? (
          <p className="text-slate-400 text-center py-12">جاري التحميل...</p>
        ) : sorted.length === 0 ? (
          <div
            className="rounded-2xl border border-white/10 p-10 text-center"
            style={{
              background: 'linear-gradient(135deg, rgba(30, 41, 59, 0.6) 0%, rgba(15, 23, 42, 0.85) 100%)',
            }}
          >
            <p className="text-slate-300">لا توجد تنبيهات نشطة حالياً لهذا الفرع.</p>
          </div>
        ) : (
          <ul className="space-y-3">
            {sorted.map((item) => (
              <li
                key={item.id}
                className="rounded-2xl border border-white/10 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                style={{
                  background: 'linear-gradient(135deg, rgba(30, 41, 59, 0.75) 0%, rgba(15, 23, 42, 0.9) 100%)',
                }}
              >
                <div className="min-w-0 text-right">
                  <p className="font-semibold text-white truncate">{getDisplayName(item) || 'بدون اسم'}</p>
                  <p className="text-slate-400 text-sm mt-1">{item.sub_label || 'تسجيل مدير'}</p>
                  <p className="text-slate-500 text-xs mt-2">
                    تسجيل:{' '}
                    <span className="text-slate-300">{item.created_at ? formatDate(item.created_at) : '—'}</span>
                    {' · '}
                    موعد الحاجة للمدير:{' '}
                    <span className="text-amber-300">{formatDate(item.proposed_end_date)}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDismiss(item.id)}
                  className="shrink-0 px-4 py-2 rounded-xl bg-red-500/20 border border-red-500/40 text-red-200 text-sm hover:bg-red-500/30 transition-colors"
                >
                  حذف التنبيه
                </button>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  )
}
