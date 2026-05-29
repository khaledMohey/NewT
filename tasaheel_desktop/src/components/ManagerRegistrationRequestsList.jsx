import { useEffect, useState, useCallback, useMemo } from 'react'
import { getManagerRegistrationPharmacies, deleteManagerRegistrationPharmacy } from '../api/dataApi'
import { useToast } from '../contexts/ToastContext'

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
  if (t === 'pharmacist') return 'مدير'
  if (t === 'owner') return 'صاحب'
  if (t === 'pharmacy') return 'صيدليات'
  if (fd.pharmacist_name && !fd.pharmacy_name) return 'مدير'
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

function isPharmacyRegistrationRow(fd) {
  const rt = (fd.registration_type || '').trim()
  if (rt === 'pharmacy') return true
  if (rt === 'owner' || rt === 'pharmacist') return false
  // سجلات قديمة: نموذج صيدلية بحقول الخدمة
  if (fd.pharmacy_name && (fd.service_type === 'temporary' || fd.service_type === 'permanent')) return true
  return false
}

function isOwnerRegistrationRow(fd) {
  return (fd.registration_type || '').trim() === 'owner'
}

function isPharmacistRegistrationRow(fd) {
  return (fd.registration_type || '').trim() === 'pharmacist'
}

/**
 * قائمة موحّدة لكل طلبات «تسجيل المدير» (صيدليات / صاحب / صيدلي) تُحدَّث تلقائياً عند أي تسجيل جديد.
 * listMode="pharmacy_only": صفوف تسجيل الصيدليات فقط + أعمدة صاحب الصيدلية / الصيدلية.
 * listMode="owner_only": صفوف تسجيل الصاحب فقط + أعمدة صاحب الصيدلية / الصيدلية.
 * listMode="pharmacist_only": صفوف نوع «مدير» فقط + أعمدة المدير / الصيدلية.
 */
export default function ManagerRegistrationRequestsList({
  branchFilter,
  variant = 'dark',
  listMode = 'unified',
  onRowSelect,
  selectedRequestId = null,
  /** عند true و listMode=pharmacist_only: زر حذف لكل صف (يعيد الصيدلية المرتبطة للجدول المتاح). */
  allowDelete = false,
}) {
  const { showToast } = useToast()
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [deletingId, setDeletingId] = useState(null)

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
  const badgeManager = isLight ? 'bg-amber-100 text-amber-900' : 'bg-amber-500/20 text-amber-100'

  const badgeClass = (label) => {
    if (label === 'مدير') return badgeManager
    if (label === 'صاحب') return badgeOwner
    return badgePharmacy
  }

  const displayRows = useMemo(() => {
    if (listMode === 'pharmacy_only') {
      return rows.filter((rec) => isPharmacyRegistrationRow(parseFormData(rec.form_data)))
    }
    if (listMode === 'owner_only') {
      return rows.filter((rec) => isOwnerRegistrationRow(parseFormData(rec.form_data)))
    }
    if (listMode === 'pharmacist_only') {
      return rows.filter((rec) => isPharmacistRegistrationRow(parseFormData(rec.form_data)))
    }
    return rows
  }, [rows, listMode])

  const pharmacyOnly = listMode === 'pharmacy_only'
  const ownerOnly = listMode === 'owner_only'
  const pharmacistOnly = listMode === 'pharmacist_only'
  const showDeleteColumn = allowDelete && pharmacistOnly
  const twoColumnLayout = pharmacyOnly || ownerOnly || pharmacistOnly
  const rowInteractive = typeof onRowSelect === 'function'
  const rowCursor = rowInteractive
    ? isLight
      ? 'cursor-pointer hover:bg-slate-50'
      : 'cursor-pointer hover:bg-white/5'
    : ''
  const rowSelected = (id) =>
    selectedRequestId && id === selectedRequestId
      ? isLight
        ? 'bg-cyan-50'
        : 'bg-cyan-500/15'
      : ''

  const handleDeleteRow = async (e, recId) => {
    e.stopPropagation()
    if (!recId || deletingId) return
    if (!window.confirm('حذف هذا الطلب؟ إن وُجدت صيدلية مرتبطة ستعود للظهور في «الصيدليات المتاحة».')) return
    setDeletingId(recId)
    try {
      const res = await deleteManagerRegistrationPharmacy(recId)
      if (res?.success === false) {
        showToast(res?.error || 'فشل الحذف', 'error')
        return
      }
      showToast('تم حذف الطلب.', 'success')
      notifyManagerRegistrationChanged()
      await load()
    } catch (err) {
      showToast(err?.message || 'فشل الحذف', 'error')
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <section className="mt-8" dir="rtl">
      <div className={boxClass} style={boxStyle}>
        <h2 className={titleClass}>
          {pharmacyOnly
            ? 'طلبات تسجيل مدير — الصيدليات'
            : ownerOnly
              ? 'طلبات تسجيل صاحب'
              : pharmacistOnly
                ? 'طلبات تسجيل المديرين'
                : 'طلبات تسجيل المدير (موحّدة)'}
        </h2>
        <p className={descClass}>
          {pharmacyOnly
            ? 'طلبات نموذج «تسجيل مدير للصيدليات» فقط. اضغط على صف لعرض بياناته في النموذج أعلاه.'
            : ownerOnly
              ? 'طلبات نموذج «تسجيل صاحب» فقط. اضغط على صف لعرض بياناته في النموذج أعلاه.'
              : pharmacistOnly
                ? 'طلبات نوع «مدير» فقط. اضغط على صف لعرض بياناته في النموذج أعلاه.'
                : 'أي طلب تُسجّله من «للصيدليات» أو «الصاحب» أو «المديرين» يظهر هنا موحّداً.'}
        </p>

        {loading && rows.length === 0 ? (
          <p className={`mt-4 text-sm ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>جاري التحميل...</p>
        ) : displayRows.length === 0 ? (
          <p className={`mt-4 text-sm ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
            {pharmacyOnly
              ? 'لا توجد طلبات صيدليات مسجّلة بعد.'
              : ownerOnly
                ? 'لا توجد طلبات صاحب مسجّلة بعد.'
                : pharmacistOnly
                  ? 'لا توجد طلبات مديرين مسجّلة بعد.'
                  : 'لا توجد طلبات مسجّلة بعد.'}
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200/20">
            <table className={`w-full text-sm text-right ${twoColumnLayout ? 'min-w-[640px]' : 'min-w-[520px]'} ${showDeleteColumn ? 'min-w-[720px]' : ''}`}>
              <thead>
                <tr className={`border-b ${isLight ? 'border-slate-200' : 'border-white/10'}`}>
                  {!twoColumnLayout && <th className={`py-3 px-3 font-medium ${thClass}`}>النوع</th>}
                  {twoColumnLayout ? (
                    <>
                      <th className={`py-3 px-3 font-medium ${thClass}`}>
                        {pharmacistOnly ? 'المدير' : 'صاحب الصيدلية'}
                      </th>
                      <th className={`py-3 px-3 font-medium ${thClass}`}>الصيدلية</th>
                    </>
                  ) : (
                    <th className={`py-3 px-3 font-medium ${thClass}`}>الاسم / الصيدلية</th>
                  )}
                  <th className={`py-3 px-3 font-medium ${thClass}`}>تاريخ الحاجة للمدير</th>
                  <th className={`py-3 px-3 font-medium ${thClass}`}>تاريخ التسجيل</th>
                  {showDeleteColumn ? (
                    <th className={`py-3 px-3 font-medium ${thClass} w-24`}>حذف</th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {displayRows.map((rec) => {
                  const fd = parseFormData(rec.form_data)
                  const typeLbl = registrationTypeLabel(fd)
                  const nameCol = pharmacistOnly
                    ? (fd.pharmacist_name || '').trim() || '—'
                    : (fd.owner_name || '').trim() || '—'
                  const pharmacyCol = (fd.pharmacy_name || '').trim() || '—'
                  return (
                    <tr
                      key={rec.id}
                      role={rowInteractive ? 'button' : undefined}
                      tabIndex={rowInteractive ? 0 : undefined}
                      onClick={rowInteractive ? () => onRowSelect(rec, fd) : undefined}
                      onKeyDown={
                        rowInteractive
                          ? (e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault()
                                onRowSelect(rec, fd)
                              }
                            }
                          : undefined
                      }
                      className={`border-b last:border-0 ${isLight ? 'border-slate-100' : 'border-white/5'} ${rowCursor} ${rowSelected(rec.id)}`}
                    >
                      {!twoColumnLayout && (
                        <td className="py-3 px-3">
                          <span className={`inline-flex px-2.5 py-1 rounded-lg text-xs font-medium ${badgeClass(typeLbl)}`}>
                            {typeLbl}
                          </span>
                        </td>
                      )}
                      {twoColumnLayout ? (
                        <>
                          <td className={`py-3 px-3 ${tdName}`}>{nameCol}</td>
                          <td className={`py-3 px-3 ${tdMuted}`}>{pharmacyCol}</td>
                        </>
                      ) : (
                        <td className={`py-3 px-3 ${tdName}`}>{rowTitle(fd)}</td>
                      )}
                      <td className={`py-3 px-3 ${tdMuted}`}>{formatDateShort(rec.manager_needed_date)}</td>
                      <td className={`py-3 px-3 ${tdMuted}`}>{formatDateShort(rec.created_at)}</td>
                      {showDeleteColumn ? (
                        <td className="py-3 px-3">
                          <button
                            type="button"
                            onClick={(e) => handleDeleteRow(e, rec.id)}
                            disabled={deletingId === rec.id}
                            className={`px-2 py-1 rounded-lg text-xs font-medium border transition-colors ${
                              isLight
                                ? 'border-red-200 text-red-700 hover:bg-red-50 disabled:opacity-50'
                                : 'border-red-500/40 text-red-200 hover:bg-red-500/10 disabled:opacity-50'
                            }`}
                          >
                            {deletingId === rec.id ? '…' : 'حذف'}
                          </button>
                        </td>
                      ) : null}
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
