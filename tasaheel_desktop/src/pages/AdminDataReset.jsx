import { useCallback, useEffect, useMemo, useState } from 'react'
import LogoImg from '../components/LogoImg'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { getAdminDataResetActions, postAdminDataReset, isElectron, useApiForData } from '../api/dataApi'

const sectionForAction = (id) => {
  if (['finances_full', 'treasury_only', 'finance_index_only'].includes(id)) return 'الماليات والخزنة'
  if (id.startsWith('wipe_') || id === 'bundle_licenses_legal_marketing_office') return 'حزم واسعة'
  if (id === 'inventory_all') return 'المخزون'
  if (id === 'alerts_dismissed_clear') return 'التنبيهات'
  if (id === 'office_services_finance_only') return 'خدمات مكتبية'
  if (id.startsWith('table_')) return 'جداول الطلبات (صفحة بصفحة)'
  return 'أخرى'
}

export default function AdminDataReset() {
  const { user } = useAuth()
  const { showToast } = useToast()
  const [actions, setActions] = useState([])
  const [loadingList, setLoadingList] = useState(true)
  const [runningId, setRunningId] = useState(null)
  const [apiMode, setApiMode] = useState(true)

  useEffect(() => {
    ;(async () => {
      if (isElectron()) {
        const api = await useApiForData()
        setApiMode(api)
      } else setApiMode(true)
    })()
  }, [])

  const loadActions = useCallback(async () => {
    setLoadingList(true)
    const list = await getAdminDataResetActions()
    setActions(list)
    setLoadingList(false)
  }, [])

  useEffect(() => {
    if (user?.role === 'Admin') loadActions()
  }, [user?.role, loadActions])

  const grouped = useMemo(() => {
    const m = new Map()
    for (const a of actions) {
      const sec = sectionForAction(a.id)
      if (!m.has(sec)) m.set(sec, [])
      m.get(sec).push(a)
    }
    return Array.from(m.entries())
  }, [actions])

  const runAction = async (a) => {
    const msg = `تأكيد تنفيذ:\n\n${a.label_ar}\n\n(سيتم حذف الصفوف من قاعدة البيانات — لا يمكن التراجع)`
    if (!window.confirm(msg)) return
    setRunningId(a.id)
    try {
      const res = await postAdminDataReset(a.id)
      if (!res?.success) {
        showToast(res?.error || 'فشل التنفيذ', 'error')
        return
      }
      showToast('تم التنفيذ بنجاح', 'success')
      if (res?.deleted_counts && typeof res.deleted_counts === 'object') {
        console.info('[admin data reset]', a.id, res.deleted_counts)
      }
      await loadActions()
    } finally {
      setRunningId(null)
    }
  }

  if (user?.role !== 'Admin') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-900 text-red-300 p-6">
        هذه الصفحة للمدير فقط.
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-950 to-slate-900 pb-16">
      <div className="border-b border-white/10 bg-slate-900/80 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-6 py-5 flex items-center gap-4">
          <LogoImg className="h-14 w-auto object-contain" alt="" />
          <div>
            <h1 className="text-2xl font-bold text-white">تصفير البيانات</h1>
            <p className="text-slate-400 text-sm mt-1">
              كل زر ينفّذ على السيرفر نفس عمليات مسح الصفوف (مثل أوامر manage.py). الجداول لا تُحذف — يُحذف المحتوى فقط.
            </p>
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-6 py-8 space-y-6">
        {isElectron() && !apiMode && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-200 px-4 py-3 text-sm">
            التطبيق يقرأ قاعدة البيانات المحلية. لتصفير السيرفر فعّل الاتصال بالـ API من إعدادات البيانات، أو نفّذ الأوامر على السيرفر مباشرة.
          </div>
        )}

        <div className="rounded-xl border border-red-500/30 bg-red-500/5 text-red-200/95 px-4 py-3 text-sm">
          تحذير: العمليات لا رجعة فيها. يُنصح بأخذ نسخة احتياطية من قاعدة البيانات قبل الاستخدام.
        </div>

        {loadingList ? (
          <p className="text-slate-400">جاري تحميل قائمة الإجراءات...</p>
        ) : actions.length === 0 ? (
          <div className="rounded-xl border border-white/10 bg-slate-800/40 p-6 text-slate-300">
            لم تُحمَّل أي إجراءات. تأكد من تشغيل الباكند وتسجيل الدخول كمدير، وأن المسار{' '}
            <code className="text-cyan-300 text-xs">/api/core/admin/data-reset/</code> متاح.
          </div>
        ) : (
          grouped.map(([sectionTitle, rows]) => (
            <div key={sectionTitle} className="rounded-2xl border border-white/10 bg-slate-800/30 overflow-hidden">
              <div className="px-4 py-3 border-b border-white/10 bg-slate-800/60">
                <h2 className="text-lg font-bold text-white">{sectionTitle}</h2>
              </div>
              <ul className="divide-y divide-white/5">
                {rows.map((a) => (
                  <li key={a.id} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-4 py-4">
                    <div className="min-w-0 flex-1">
                      <p className="text-white font-medium">{a.label_ar}</p>
                      <p className="text-slate-500 text-xs font-mono mt-1 break-all">{a.id}</p>
                      {a.danger && (
                        <span className="inline-block mt-2 text-xs px-2 py-0.5 rounded bg-red-500/20 text-red-300 border border-red-500/30">
                          عالي الخطورة
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={!!runningId || (isElectron() && !apiMode)}
                      onClick={() => runAction(a)}
                      className="shrink-0 px-4 py-2.5 rounded-xl text-sm font-semibold bg-red-600 hover:bg-red-500 disabled:opacity-40 disabled:cursor-not-allowed text-white border border-red-500/40"
                    >
                      {runningId === a.id ? 'جاري التنفيذ...' : 'تنفيذ'}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
