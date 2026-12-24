import { useState, useCallback, useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import LogoImg from '../components/LogoImg'
import AutoCompleteInput from '../components/AutoCompleteInput'
import BranchFilter from '../components/BranchFilter'
import {
  getCustomers,
  getEstablishments,
  getManagerRegistrationPharmacies,
  createManagerRegistrationPharmacy,
  updateManagerRegistrationPharmacy,
  syncFinanceRequestRecord,
} from '../api/dataApi'
import { useToast } from '../contexts/ToastContext'
import ManagerRegistrationRequestsList, {
  notifyManagerRegistrationChanged,
  MANAGER_REGISTRATION_CHANGED_EVENT,
} from '../components/ManagerRegistrationRequestsList'
import ReceiptNumberField from '../components/ReceiptNumberField'
import { validateReceiptNumber, normalizeReceiptNumber } from '../utils/receiptNumber'
import { formatMoneyDisplay } from '../utils/numberFormat'
import { localDate } from '../utils/localDate'

const SERVICE_TYPES = [
  { value: 'temporary', label: 'مدير مؤقت' },
  { value: 'permanent', label: 'مدير دائم' },
]

const GOVERNORATE_OPTIONS = [
  'القاهرة', 'الجيزة', 'القليوبية', 'الإسكندرية', 'البحيرة', 'كفر الشيخ', 'الدقهلية',
  'الغربية', 'الشرقية', 'المنوفية', 'دمياط', 'الإسماعيلية', 'السويس', 'بورسعيد',
  'شمال سيناء', 'جنوب سيناء', 'مطروح', 'البحر الأحمر', 'الوادي الجديد', 'الفيوم',
  'بني سويف', 'المنيا', 'أسيوط', 'سوهاج', 'قنا', 'الأقصر', 'أسوان',
]

const initialForm = {
  owner_name: '',
  owner_address: '',
  owner_phone: '',
  owner_governorate: '',
  owner_general_syndicate_number: '',
  owner_professional_license_number: '',
  pharmacy_name: '',
  pharmacy_address: '',
  service_type: '',
  manager_needed_date: '',
  salary: '',
  notes: '',
  establishment_id: '',
  /** طلب «مدير» من صفحة المديرين بدون بيانات صيدلية بعد — يربط تسجيل الصيدلية به */
  source_pharmacist_request_id: '',
  receipt_number: '',
}

function parseRegistryFormData(raw) {
  try {
    return typeof raw === 'string' ? JSON.parse(raw || '{}') : raw || {}
  } catch {
    return {}
  }
}

function isPharmacyRegistrationRowData(fd) {
  const rt = (fd.registration_type || '').trim()
  if (rt === 'pharmacy') return true
  if (rt === 'owner' || rt === 'pharmacist') return false
  if (fd.pharmacy_name && (fd.service_type === 'temporary' || fd.service_type === 'permanent')) return true
  return false
}

function isPharmacistRegistrationRowData(fd) {
  return (fd.registration_type || '').trim() === 'pharmacist'
}

const REG_KIND_LABEL = { permanent: 'دائم', temporary: 'موقت', open_close: 'فتح / غلق' }
const REG_STATUS_LABEL = { first_time: 'أول مرة يسجل', registered_before: 'سجّل قبل كده' }

function toDateInputValue(s) {
  if (s == null || s === '') return ''
  const str = String(s).replace(/\//g, '-').trim().slice(0, 10)
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str
  try {
    const d = new Date(s)
    if (!Number.isNaN(d.getTime())) return localDate(d)
  } catch {
    /* ignore */
  }
  return ''
}

export default function ManagerRegistrationPharmacyForm() {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const [form, setForm] = useState(initialForm)
  const [branchFilter, setBranchFilter] = useState(null)
  const [establishmentSearchOwner, setEstablishmentSearchOwner] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [errors, setErrors] = useState({})
  const [selectedListRequestId, setSelectedListRequestId] = useState(null)
  const [registryRows, setRegistryRows] = useState([])
  const [registryLoading, setRegistryLoading] = useState(true)
  const [managerPreview, setManagerPreview] = useState(null)

  const reloadRegistry = useCallback(async () => {
    setRegistryLoading(true)
    try {
      const data = await getManagerRegistrationPharmacies(branchFilter)
      setRegistryRows(Array.isArray(data) ? data : [])
    } catch {
      setRegistryRows([])
    } finally {
      setRegistryLoading(false)
    }
  }, [branchFilter])

  useEffect(() => {
    reloadRegistry()
  }, [reloadRegistry])

  useEffect(() => {
    const on = () => reloadRegistry()
    window.addEventListener(MANAGER_REGISTRATION_CHANGED_EVENT, on)
    return () => window.removeEventListener(MANAGER_REGISTRATION_CHANGED_EVENT, on)
  }, [reloadRegistry])

  const pharmacistIdsLinkedToPharmacy = useMemo(() => {
    const set = new Set()
    for (const row of registryRows) {
      const fd = parseRegistryFormData(row.form_data)
      if (!isPharmacyRegistrationRowData(fd)) continue
      const sid = (fd.source_pharmacist_request_id || '').trim()
      if (sid) set.add(sid)
    }
    return set
  }, [registryRows])

  const availableManagersForPharmacy = useMemo(() => {
    const gov = (form.owner_governorate || '').trim()
    return registryRows
      .map((rec) => ({ rec, fd: parseRegistryFormData(rec.form_data) }))
      .filter(({ fd }) => isPharmacistRegistrationRowData(fd))
      .filter(({ fd }) => !(fd.pharmacy_name || '').trim())
      .filter(({ rec }) => !pharmacistIdsLinkedToPharmacy.has(rec.id))
      .filter(({ fd }) => !gov || (fd.pharmacist_governorate || '').trim() === gov)
  }, [registryRows, pharmacistIdsLinkedToPharmacy, form.owner_governorate])

  const handleSelectManagerFromTable = useCallback((rec, mfd) => {
    /* الإبقاء على selectedListRequestId عند التعديل: اختيار مدير من الجدول يكمّل نفس طلب الصيدلية المفتوح للتعديل. */
    const dateVal = toDateInputValue(rec?.manager_needed_date ?? mfd.available_register_date ?? mfd.manager_needed_date)
    setForm((prev) => ({
      ...prev,
      source_pharmacist_request_id: rec.id,
      manager_needed_date: dateVal || prev.manager_needed_date,
      service_type:
        (mfd.registration_kind === 'temporary' || mfd.registration_kind === 'permanent'
          ? mfd.registration_kind
          : prev.service_type) || prev.service_type,
      salary:
        mfd.salary_requested != null && mfd.salary_requested !== ''
          ? String(mfd.salary_requested)
          : prev.salary,
    }))
    setErrors({})
  }, [])

  const applyRowToForm = useCallback((rec, fd) => {
    setSelectedListRequestId(rec?.id || null)
    setForm({
      owner_name: (fd.owner_name || '').trim(),
      owner_address: (fd.owner_address || '').trim(),
      owner_phone: (fd.owner_phone || '').trim(),
      owner_governorate: (fd.owner_governorate || '').trim(),
      owner_general_syndicate_number: fd.owner_general_syndicate_number != null ? String(fd.owner_general_syndicate_number).replace(/\D/g, '') : '',
      owner_professional_license_number: fd.owner_professional_license_number != null ? String(fd.owner_professional_license_number).replace(/\D/g, '') : '',
      pharmacy_name: (fd.pharmacy_name || '').trim(),
      pharmacy_address: (fd.pharmacy_address || '').trim(),
      service_type: (fd.service_type || '').trim(),
      manager_needed_date: toDateInputValue(rec?.manager_needed_date ?? fd.manager_needed_date),
      salary: fd.salary != null && fd.salary !== '' ? String(fd.salary) : '',
      notes: (fd.notes || '').trim(),
      establishment_id: (fd.establishment_id || '').trim(),
      source_pharmacist_request_id: (fd.source_pharmacist_request_id || '').trim(),
      receipt_number: (fd.receipt_number || '').trim(),
    })
    setEstablishmentSearchOwner('')
    setErrors({})
  }, [])

  const setField = (name, value) => {
    setForm((prev) => ({ ...prev, [name]: value }))
    if (errors[name]) setErrors((e) => ({ ...e, [name]: null }))
  }

  const validate = () => {
    const e = {}
    if (!(form.owner_name || '').trim()) e.owner_name = 'مطلوب'
    if (!(form.owner_phone || '').trim()) e.owner_phone = 'مطلوب'
    const sal = String(form.salary || '').trim()
    if (sal && (Number.isNaN(Number(sal)) || Number(sal) < 0)) e.salary = 'أدخل رقماً صحيحاً'
    const syndicateNo = String(form.owner_general_syndicate_number || '').trim()
    if (syndicateNo && !/^\d+$/.test(syndicateNo)) e.owner_general_syndicate_number = 'أرقام فقط'
    const professionalLicenseNo = String(form.owner_professional_license_number || '').trim()
    if (professionalLicenseNo && !/^\d+$/.test(professionalLicenseNo)) e.owner_professional_license_number = 'أرقام فقط'
    const receiptErr = validateReceiptNumber(form.receipt_number)
    if (receiptErr) e.receipt_number = receiptErr
    setErrors(e)
    return Object.keys(e).length === 0
  }

  const handleEstablishmentSelect = (item) => {
    setField('pharmacy_name', item?.establishment_name ?? '')
    setField('pharmacy_address', item?.address ?? '')
    setField('establishment_id', item?.id ?? '')
  }

  const startNewRequest = () => {
    setForm(initialForm)
    setSelectedListRequestId(null)
    setEstablishmentSearchOwner('')
    setManagerPreview(null)
    setErrors({})
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!validate()) return
    setSubmitting(true)
    const formDataPayload = {
      registration_type: 'pharmacy',
      owner_name: form.owner_name.trim(),
      owner_address: (form.owner_address || '').trim(),
      owner_phone: (form.owner_phone || '').trim(),
      owner_governorate: (form.owner_governorate || '').trim(),
      owner_general_syndicate_number: (form.owner_general_syndicate_number || '').trim(),
      owner_professional_license_number: (form.owner_professional_license_number || '').trim(),
      pharmacy_name: form.pharmacy_name.trim(),
      pharmacy_address: form.pharmacy_address.trim(),
      service_type: form.service_type,
      manager_needed_date: form.manager_needed_date.trim(),
      salary: String(form.salary).trim(),
      notes: form.notes.trim(),
      establishment_id: form.establishment_id || undefined,
      source_pharmacist_request_id: (form.source_pharmacist_request_id || '').trim() || undefined,
      receipt_number: normalizeReceiptNumber(form.receipt_number),
    }
    const body = {
      form_data: formDataPayload,
      manager_needed_date: form.manager_needed_date.trim(),
    }
    const editingId = selectedListRequestId
    try {
      let requestId = null
      if (editingId) {
        const res = await updateManagerRegistrationPharmacy(editingId, body)
        if (res?.success === false) {
          showToast(res?.error || 'فشل حفظ التعديلات', 'error')
          return
        }
        requestId = editingId
        showToast('تم حفظ التعديلات بنجاح.', 'success')
      } else {
        const res = await createManagerRegistrationPharmacy(body)
        if (res?.success === false) {
          showToast(res?.error || 'فشل التسجيل', 'error')
          return
        }
        requestId = res?.id || res?.request_id || res?.uuid || res?.data?.id || null
        showToast('تم تسجيل الطلب بنجاح. سيظهر في التنبيهات من تاريخ التسجيل حتى موعد الحاجة للمدير.', 'success')
        setForm(initialForm)
        setSelectedListRequestId(null)
      }
      if (requestId) {
        await syncFinanceRequestRecord({
          moduleKey: 'manager_registration_pharmacy',
          requestId,
          title: 'تسجيل مدير',
          payload: {
            price: 0,
            paid_amount: 0,
            client_data: {
              client_name: form.owner_name.trim(),
              receipt_number: normalizeReceiptNumber(form.receipt_number),
            },
          },
        })
      }
      notifyManagerRegistrationChanged()
      setErrors({})
    } catch (err) {
      showToast(err?.response?.data?.error || err?.message || 'حدث خطأ', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  const cardStyle = {
    background: 'linear-gradient(135deg, rgba(30, 41, 59, 0.75) 0%, rgba(15, 23, 42, 0.9) 100%)',
    backdropFilter: 'blur(16px)',
    boxShadow: '0 8px 32px rgba(0,0,0,0.25), inset 0 1px 0 rgba(255,255,255,0.06)',
  }

  const inputClass = 'w-full px-4 py-2.5 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500'
  const labelClass = 'block text-sm font-medium text-slate-300 mb-1'

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-indigo-950/40 to-slate-900">
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-0 right-0 w-[600px] h-[600px] bg-emerald-500/10 rounded-full blur-3xl" />
        <div className="absolute bottom-0 left-0 w-[500px] h-[500px] bg-cyan-500/10 rounded-full blur-3xl" />
      </div>

      <header className="relative z-10 border-b border-white/10 bg-slate-900/70 backdrop-blur-xl">
        <div className="max-w-6xl mx-auto px-6 py-5">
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
            <div className="flex-1">
              <h1 className="text-xl font-bold text-white">تسجيل مدير للصيدليات</h1>
              <p className="text-slate-400 text-sm">
                إلزامي: اسم الصاحب ورقم هاتف الصاحب فقط — باقي الحقول اختيارية
                {selectedListRequestId ? (
                  <span className="block text-amber-300/95 mt-1">
                    وضع التعديل: يُحفظ على نفس الطلب. «طلب جديد» يفرّغ النموذج لتسجيل طلب آخر.
                  </span>
                ) : null}
              </p>
            </div>
            <BranchFilter value={branchFilter} onChange={setBranchFilter} inline />
          </div>
        </div>
      </header>

      <main className="relative z-10 max-w-6xl mx-auto px-6 py-8 space-y-8">
        <section dir="rtl" className="rounded-2xl border border-cyan-500/25 p-5 md:p-6" style={cardStyle}>
          <h2 className="text-lg font-bold text-white">المديرون المتاحون (بلا بيانات صيدلية في طلبهم)</h2>
          <p className="text-sm text-slate-400 mt-1">
            طلبات من صفحة «تسجيل مدير — الصيادلة» لم يُسجَّل لها اسم صيدلية بعد. اختر محافظة الصاحب لتصفية الجدول
            حسب محافظة المدير. عند حفظ طلب صيدلية مرتبط بأحد هؤلاء يختفي اسمه من القائمة. اضغط على الاسم لعرض
            التفاصيل.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <span className="text-sm font-medium text-slate-300 shrink-0">تصفية بمحافظة المدير (حسب محافظة الصاحب):</span>
            <select
              value={form.owner_governorate}
              onChange={(e) => setField('owner_governorate', e.target.value)}
              className="max-w-xs rounded-xl bg-slate-700/50 border border-slate-600/50 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
            >
              <option value="">الكل</option>
              {GOVERNORATE_OPTIONS.map((gov) => (
                <option key={gov} value={gov}>
                  {gov}
                </option>
              ))}
            </select>
          </div>
          {registryLoading && availableManagersForPharmacy.length === 0 ? (
            <p className="text-sm text-slate-500 mt-4">جاري التحميل...</p>
          ) : availableManagersForPharmacy.length === 0 ? (
            <p className="text-sm text-slate-500 mt-4">
              {form.owner_governorate
                ? 'لا يوجد مديرون مطابقون لهذه المحافظة أو تم ربطهم بطلبات صيدليات.'
                : 'لا يوجد مديرون متاحون حالياً — أو اختر محافظة الصاحب أعلاه لتصفية القائمة.'}
            </p>
          ) : (
            <div className="mt-4 overflow-x-auto rounded-xl border border-white/10">
              <table className="w-full text-sm text-right min-w-[880px]">
                <thead>
                  <tr className="border-b border-white/10 text-slate-400">
                    <th className="py-2.5 px-2 font-medium">المدير</th>
                    <th className="py-2.5 px-2 font-medium">الهاتف</th>
                    <th className="py-2.5 px-2 font-medium">المحافظة</th>
                    <th className="py-2.5 px-2 font-medium">متاح التسجيل</th>
                    <th className="py-2.5 px-2 font-medium">الراتب المطلوب</th>
                    <th className="py-2.5 px-2 font-medium">نوع التسجيل</th>
                  </tr>
                </thead>
                <tbody>
                  {availableManagersForPharmacy.map(({ rec, fd }) => {
                    const sel = (form.source_pharmacist_request_id || '').trim() === rec.id
                    return (
                      <tr
                        key={rec.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => handleSelectManagerFromTable(rec, fd)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            handleSelectManagerFromTable(rec, fd)
                          }
                        }}
                        className={`border-b border-white/5 cursor-pointer transition-colors last:border-0 ${
                          sel ? 'bg-cyan-500/15' : 'hover:bg-white/5'
                        }`}
                      >
                        <td className="py-2.5 px-2">
                          <button
                            type="button"
                            className="text-cyan-200 hover:text-cyan-100 underline text-right font-medium"
                            onClick={(e) => {
                              e.stopPropagation()
                              setManagerPreview({ rec, fd })
                            }}
                          >
                            {(fd.pharmacist_name || '').trim() || '—'}
                          </button>
                        </td>
                        <td className="py-2.5 px-2 text-slate-300">{(fd.pharmacist_phone || '').trim() || '—'}</td>
                        <td className="py-2.5 px-2 text-slate-400">{(fd.pharmacist_governorate || '').trim() || '—'}</td>
                        <td className="py-2.5 px-2 text-slate-400 whitespace-nowrap">
                          {toDateInputValue(fd.available_register_date ?? rec.manager_needed_date) || '—'}
                        </td>
                        <td className="py-2.5 px-2 text-slate-300">
                          {fd.salary_requested != null && fd.salary_requested !== '' ? formatMoneyDisplay(fd.salary_requested) : '—'}
                        </td>
                        <td className="py-2.5 px-2 text-slate-400">
                          {REG_KIND_LABEL[fd.registration_kind] || (fd.registration_kind || '—')}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <form onSubmit={handleSubmit} className="rounded-2xl border border-white/10 p-6 md:p-8" style={cardStyle}>
          <div className="space-y-5">
            {(form.source_pharmacist_request_id || '').trim() ? (
              <p className="text-sm text-cyan-200/90 bg-cyan-500/10 border border-cyan-500/25 rounded-xl px-3 py-2">
                مرتبط بطلب مدير من الجدول أعلاه — سيُحفظ الربط مع تسجيل الصيدلية.
              </p>
            ) : null}
            <div>
              <label className={labelClass}>اسم الصاحب <span className="text-red-400">*</span></label>
              <AutoCompleteInput
                value={form.owner_name}
                onChange={(val) => setField('owner_name', val)}
                onSearch={(q) => getCustomers(q, true, branchFilter, { limit: 400 })}
                onSelect={(c) => {
                  setField('owner_name', c?.client_name || '')
                  setField('owner_phone', c?.phone || '')
                  setField('owner_address', c?.address || '')
                }}
                displayField="client_name"
                subField="phone"
                placeholder="ابحث من قائمة العملاء أو اكتب اسماً جديداً"
                className={`${inputClass} ${errors.owner_name ? 'border-red-500' : ''}`}
                debounceMs={180}
              />
              {errors.owner_name && <p className="text-red-400 text-xs mt-1">{errors.owner_name}</p>}
            </div>
            <div>
              <label className={labelClass}>عنوان الصاحب</label>
              <input
                type="text"
                value={form.owner_address}
                onChange={(e) => setField('owner_address', e.target.value)}
                className={inputClass}
                placeholder="عنوان الصاحب"
              />
            </div>
            <div>
              <label className={labelClass}>نسخ عنوان الصاحب من قائمة المنشآت (اختياري)</label>
              <AutoCompleteInput
                value={establishmentSearchOwner}
                onChange={setEstablishmentSearchOwner}
                onSearch={(q) => getEstablishments(q, true, branchFilter, { limit: 400 })}
                onSelect={(e) => {
                  setField('owner_address', e?.address || '')
                  setEstablishmentSearchOwner('')
                }}
                displayField="establishment_name"
                subField="address"
                placeholder="ابحث باسم المنشأة لملء عنوان الصاحب"
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>رقم هاتف الصاحب <span className="text-red-400">*</span></label>
              <input
                type="text"
                value={form.owner_phone}
                onChange={(e) => setField('owner_phone', e.target.value)}
                className={`${inputClass} ${errors.owner_phone ? 'border-red-500' : ''}`}
                placeholder="رقم الهاتف"
              />
              {errors.owner_phone && <p className="text-red-400 text-xs mt-1">{errors.owner_phone}</p>}
            </div>
            <div>
              <label className={labelClass}>المحافظة</label>
              <select
                value={form.owner_governorate}
                onChange={(e) => setField('owner_governorate', e.target.value)}
                className={inputClass}
              >
                <option value="">اختر المحافظة (اختياري)</option>
                {GOVERNORATE_OPTIONS.map((gov) => (
                  <option key={gov} value={gov}>{gov}</option>
                ))}
              </select>
              <p className="text-slate-500 text-xs mt-1">يُستخدم أيضاً لتصفية جدول «المديرون المتاحون» أعلاه.</p>
            </div>
            <div>
              <label className={labelClass}>رقم قيد النقابة العامة</label>
              <input
                type="text"
                inputMode="numeric"
                value={form.owner_general_syndicate_number}
                onChange={(e) => setField('owner_general_syndicate_number', e.target.value.replace(/\D/g, ''))}
                className={`${inputClass} ${errors.owner_general_syndicate_number ? 'border-red-500' : ''}`}
                placeholder="أرقام فقط"
              />
              {errors.owner_general_syndicate_number && <p className="text-red-400 text-xs mt-1">{errors.owner_general_syndicate_number}</p>}
            </div>
            <div>
              <label className={labelClass}>رقم ترخيص مزاولة المهنة</label>
              <input
                type="text"
                inputMode="numeric"
                value={form.owner_professional_license_number}
                onChange={(e) => setField('owner_professional_license_number', e.target.value.replace(/\D/g, ''))}
                className={`${inputClass} ${errors.owner_professional_license_number ? 'border-red-500' : ''}`}
                placeholder="أرقام فقط"
              />
              {errors.owner_professional_license_number && <p className="text-red-400 text-xs mt-1">{errors.owner_professional_license_number}</p>}
            </div>

            <div>
              <label className={labelClass}>اسم الصيدلية</label>
              <AutoCompleteInput
                value={form.pharmacy_name}
                onChange={(val) => setField('pharmacy_name', val)}
                onSearch={(q) => getEstablishments(q, true, branchFilter, { limit: 400 })}
                onSelect={handleEstablishmentSelect}
                displayField="establishment_name"
                subField="address"
                placeholder="ابحث من قائمة المنشآت..."
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>عنوان الصيدلية</label>
              <input
                type="text"
                value={form.pharmacy_address}
                onChange={(e) => setField('pharmacy_address', e.target.value)}
                className={inputClass}
                placeholder="العنوان الكامل"
              />
            </div>

            <div>
              <label className={labelClass}>نوع الخدمة</label>
              <select
                value={form.service_type}
                onChange={(e) => setField('service_type', e.target.value)}
                className={inputClass}
              >
                <option value="">اختياري</option>
                {SERVICE_TYPES.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </div>

            <div>
              <label className={labelClass}>التاريخ الذي يُحتاج فيه المدير</label>
              <input
                type="date"
                value={form.manager_needed_date}
                onChange={(e) => setField('manager_needed_date', e.target.value)}
                className={inputClass}
              />
              <p className="text-slate-500 text-xs mt-1">يظهر التنبيه من تاريخ التسجيل حتى نهاية هذا اليوم (يمكن حذف التنبيه من قسم التنبيهات)</p>
            </div>

            <div>
              <label className={labelClass}>المرتب المعروض</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.salary}
                onChange={(e) => setField('salary', e.target.value)}
                className={`${inputClass} ${errors.salary ? 'border-red-500' : ''}`}
                placeholder="اختياري"
              />
              {errors.salary && <p className="text-red-400 text-xs mt-1">{errors.salary}</p>}
            </div>

            <div>
              <label className={labelClass}>ملاحظات <span className="text-slate-500 text-xs">(اختياري)</span></label>
              <textarea
                value={form.notes}
                onChange={(e) => setField('notes', e.target.value)}
                rows={3}
                className={inputClass}
                placeholder="أي ملاحظات إضافية"
              />
            </div>
          </div>

          <ReceiptNumberField
            className="md:col-span-2 mt-6"
            value={form.receipt_number}
            onChange={(v) => setField('receipt_number', v)}
            inputClassName={inputClass}
          />
          {errors.receipt_number && <p className="text-red-400 text-xs mt-1 md:col-span-2">{errors.receipt_number}</p>}

          <div className="mt-8 flex flex-wrap gap-3">
            {selectedListRequestId ? (
              <button
                type="button"
                onClick={startNewRequest}
                className="px-6 py-2.5 rounded-xl bg-slate-600/70 hover:bg-slate-500/60 text-white font-medium transition-colors"
              >
                طلب جديد
              </button>
            ) : null}
            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-medium disabled:opacity-60 transition-colors"
            >
              {submitting ? 'جاري الحفظ...' : selectedListRequestId ? 'حفظ التعديلات' : 'تسجيل'}
            </button>
            <button
              type="button"
              data-app-route="/manager-registration"
              onClick={() => navigate('/manager-registration')}
              className="px-6 py-2.5 rounded-xl bg-slate-600/50 hover:bg-slate-500/50 text-white font-medium transition-colors"
            >
              إلغاء
            </button>
          </div>
        </form>

        {managerPreview ? (
          <div
            className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="mgr-preview-title"
            onClick={() => setManagerPreview(null)}
          >
            <div
              className="max-w-md w-full rounded-2xl border border-white/15 p-5 text-right shadow-2xl"
              style={cardStyle}
              onClick={(e) => e.stopPropagation()}
              dir="rtl"
            >
              <h3 id="mgr-preview-title" className="text-lg font-bold text-white">
                بيانات المدير
              </h3>
              <p className="text-slate-400 text-sm mt-1">{(managerPreview.fd.pharmacist_name || '').trim() || '—'}</p>
              <dl className="mt-4 space-y-2 text-sm text-slate-300">
                <div className="flex justify-between gap-2 border-b border-white/10 pb-2">
                  <dt className="text-slate-500">الهاتف</dt>
                  <dd>{(managerPreview.fd.pharmacist_phone || '').trim() || '—'}</dd>
                </div>
                <div className="flex justify-between gap-2 border-b border-white/10 pb-2">
                  <dt className="text-slate-500">المحافظة</dt>
                  <dd>{(managerPreview.fd.pharmacist_governorate || '').trim() || '—'}</dd>
                </div>
                <div className="flex justify-between gap-2 border-b border-white/10 pb-2">
                  <dt className="text-slate-500">العنوان</dt>
                  <dd className="text-left max-w-[55%]">{(managerPreview.fd.pharmacist_address || '').trim() || '—'}</dd>
                </div>
                <div className="flex justify-between gap-2 border-b border-white/10 pb-2">
                  <dt className="text-slate-500">قيد النقابة</dt>
                  <dd>{(managerPreview.fd.pharmacist_general_syndicate_number || '').trim() || '—'}</dd>
                </div>
                <div className="flex justify-between gap-2 border-b border-white/10 pb-2">
                  <dt className="text-slate-500">ترخيص المزاولة</dt>
                  <dd>{(managerPreview.fd.pharmacist_professional_license_number || '').trim() || '—'}</dd>
                </div>
                <div className="flex justify-between gap-2 border-b border-white/10 pb-2">
                  <dt className="text-slate-500">حالة التسجيل</dt>
                  <dd>{REG_STATUS_LABEL[managerPreview.fd.registration_status] || managerPreview.fd.registration_status || '—'}</dd>
                </div>
                <div className="flex justify-between gap-2 border-b border-white/10 pb-2">
                  <dt className="text-slate-500">نوع التسجيل</dt>
                  <dd>{REG_KIND_LABEL[managerPreview.fd.registration_kind] || managerPreview.fd.registration_kind || '—'}</dd>
                </div>
                <div className="flex justify-between gap-2 border-b border-white/10 pb-2">
                  <dt className="text-slate-500">الراتب المطلوب</dt>
                  <dd>
                    {managerPreview.fd.salary_requested != null && managerPreview.fd.salary_requested !== ''
                      ? formatMoneyDisplay(managerPreview.fd.salary_requested)
                      : '—'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">متاح التسجيل</dt>
                  <dd>
                    {toDateInputValue(
                      managerPreview.fd.available_register_date ?? managerPreview.rec.manager_needed_date
                    ) || '—'}
                  </dd>
                </div>
              </dl>
              <button
                type="button"
                onClick={() => setManagerPreview(null)}
                className="mt-5 w-full py-2.5 rounded-xl bg-slate-600/70 hover:bg-slate-500/60 text-white font-medium"
              >
                إغلاق
              </button>
            </div>
          </div>
        ) : null}

        <ManagerRegistrationRequestsList
          branchFilter={branchFilter}
          variant="dark"
          listMode="pharmacy_only"
          onRowSelect={applyRowToForm}
          selectedRequestId={selectedListRequestId}
        />
      </main>
    </div>
  )
}
