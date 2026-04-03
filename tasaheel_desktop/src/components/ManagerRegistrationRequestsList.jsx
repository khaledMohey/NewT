import { useEffect, useState, useCallback } from 'react'
import { getManagerRegistrationPharmacies } from '../api/dataApi'

export const MANAGER_REGISTRATION_CHANGED_EVENT = 'manager-registration-changed'

export function notifyManagerRegistrationChanged() {
  window.dispatchEvent(new Event(MANAGER_REGISTRATION_CHANGED_EVENT))
}

function parseFormData(raw) {
  try {
    return typeof raw === 'string' ? JSON.parse(raw || '{}') : raw || {}
  } catch {
    return {}
  }
}

function registrationTypeLabel(fd) {
  const t = (fd.registration_type || '').trim()
  if (t === 'pharmacist') return 'صيدلي'
  if (t === 'owner') return 'صاحب'
  if (t === 'pharmacy') return 'صيدليات'
  if (fd.pharmacist_name && !fd.pharmacy_name) return 'صيدلي'
  if (fd.pharmacy_name || fd.service_type) return 'صيدليات'
  return 'صيدليات'
}

function rowTitle(fd) {
  const n = (fd.owner_name || fd.pharmacist_name || fd.pharmacy_name || '').trim()
  return n || '—'
}

function formatDateShort(s) {
  if (!s) return '—'
  try {
    const d = new Date(String(s).replace(/\//g, '-').slice(0, 10))
    if (Number.isNaN(d.getTime())) return s
    return d.toLocaleDateString('ar-EG', { year: 'numeric', month: 'short', day: 'numeric' })
  } catch {
    return s
  }
}

/**
 * قائمة موحّدة لكل طلبات «تسجيل المدير» (صيدليات / صاحب / صيدلي) تُحدَّث تلقائياً عند أي تسجيل جديد.
 */
export default function ManagerRegistrationRequestsList({ branchFilter, variant = 'dark' }) {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await getManagerRegistrationPharmacies(branchFilter)
      setRows(Array.isArray(data) ? data : [])
    } catch {
      setRows([])
    } finally {
      setLoading(false)
    }
  }, [branchFilter])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    const onChange = () => load()
    window.addEventListener(MANAGER_REGISTRATION_CHANGED_EVENT, onChange)
    return () => window.removeEventListener(MANAGER_REGISTRATION_CHANGED_EVENT, onChange)
  }, [load])

  const isLight = variant === 'light'
  const boxClass = isLight
    ? 'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm'
    : 'rounded-2xl border border-white/10 p-5'
  const boxStyle = isLight
    ? undefined
    : {
        background: 'linear-gradient(135deg, rgba(30, 41, 59, 0.5) 0%, rgba(15, 23, 42, 0.75) 100%)',
      }
  const titleClass = isLight ? 'text-lg font-bold text-slate-800' : 'text-lg font-bold text-white'
  const descClass = isLight ? 'text-sm text-slate-500 mt-1' : 'text-sm text-slate-400 mt-1'
  const thClass = isLight ? 'text-slate-600' : 'text-slate-400'
  const tdName = isLight ? 'text-slate-900 font-medium' : 'text-white font-medium'
  const tdMuted = isLight ? 'text-slate-600' : 'text-slate-300'
  const badgePharmacy = isLight ? 'bg-emerald-100 text-emerald-800' : 'bg-emerald-500/20 text-emerald-200'
  const badgeOwner = isLight ? 'bg-violet-100 text-violet-800' : 'bg-violet-500/20 text-violet-200'
  const badgePharmacist = isLight ? 'bg-amber-100 text-amber-900' : 'bg-amber-500/20 text-amber-100'

  const badgeClass = (label) => {
    if (label === 'صيدلي') return badgePharmacist
    if (label === 'صاحب') return badgeOwner
    return badgePharmacy
  }

  return (
    <section className="mt-8" dir="rtl">
      <div className={boxClass} style={boxStyle}>
        <h2 className={titleClass}>طلبات تسجيل المدير (موحّدة)</h2>
        <p className={descClass}>
          أي طلب تُسجّله من «للصيدليات» أو «الصاحب» أو «الصيادلة» يظهر هنا في الأقسام الثلاثة.
        </p>

        {loading && rows.length === 0 ? (
          <p className={`mt-4 text-sm ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>جاري التحميل...</p>
        ) : rows.length === 0 ? (
          <p className={`mt-4 text-sm ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>لا توجد طلبات مسجّلة بعد.</p>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200/20">
            <table className="w-full text-sm text-right min-w-[520px]">
              <thead>
                <tr className={`border-b ${isLight ? 'border-slate-200' : 'border-white/10'}`}>
                  <th className={`py-3 px-3 font-medium ${thClass}`}>النوع</th>
                  <th className={`py-3 px-3 font-medium ${thClass}`}>الاسم / الصيدلية</th>
                  <th className={`py-3 px-3 font-medium ${thClass}`}>تاريخ الحاجة للمدير</th>
                  <th className={`py-3 px-3 font-medium ${thClass}`}>تاريخ التسجيل</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((rec) => {
                  const fd = parseFormData(rec.form_data)
                  const typeLbl = registrationTypeLabel(fd)
                  return (
                    <tr
                      key={rec.id}
                      className={`border-b last:border-0 ${isLight ? 'border-slate-100' : 'border-white/5'}`}
                    >
                      <td className="py-3 px-3">
                        <span className={`inline-flex px-2.5 py-1 rounded-lg text-xs font-medium ${badgeClass(typeLbl)}`}>
                          {typeLbl}
                        </span>
                      </td>
                      <td className={`py-3 px-3 ${tdName}`}>{rowTitle(fd)}</td>
                      <td className={`py-3 px-3 ${tdMuted}`}>{formatDateShort(rec.manager_needed_date)}</td>
                      <td className={`py-3 px-3 ${tdMuted}`}>{formatDateShort(rec.created_at)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}
