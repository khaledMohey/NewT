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
  createCustomer,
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

const GOVERNORATE_OPTIONS = [
  'القاهرة', 'الجيزة', 'القليوبية', 'الإسكندرية', 'البحيرة', 'كفر الشيخ', 'الدقهلية',
  'الغربية', 'الشرقية', 'المنوفية', 'دمياط', 'الإسماعيلية', 'السويس', 'بورسعيد',
  'شمال سيناء', 'جنوب سيناء', 'مطروح', 'البحر الأحمر', 'الوادي الجديد', 'الفيوم',
  'بني سويف', 'المنيا', 'أسيوط', 'سوهاج', 'قنا', 'الأقصر', 'أسوان',
]

/** حالة التسجيل (اختياري) */
const REGISTRATION_STATUS_OPTIONS = [
  { value: '', label: '— لا يُحدَّد' },
  { value: 'first_time', label: 'أول مرة يسجل' },
  { value: 'registered_before', label: 'سجّل قبل كده' },
]

/** نوع التسجيل: دائم / موقت / فتح وغلق (خيار واحد) */
const REGISTRATION_KIND_OPTIONS = [
  { value: '', label: '— لا يُحدَّد' },
  { value: 'permanent', label: 'دائم' },
  { value: 'temporary', label: 'موقت' },
  { value: 'open_close', label: 'فتح / غلق' },
]

const initialForm = {
  pharmacist_name: '',
  pharmacist_address: '',
  pharmacist_phone: '',
  pharmacist_governorate: '',
  pharmacist_general_syndicate_number: '',
  pharmacist_professional_license_number: '',
  pharmacy_name: '',
  pharmacy_address: '',
  pharmacy_owner_phone: '',
  /** معرّف طلب «تسجيل مدير — الصيدليات» المختار من الجدول */
  source_pharmacy_request_id: '',
  establishment_id: '',
  registration_status: '',
  salary_requested: '',
  available_register_date: '',
  registration_kind: '',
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

const PHARMACY_SERVICE_LABEL = { temporary: 'مدير مؤقت', permanent: 'مدير دائم' }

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

export default function ManagerRegistrationPharmacistForm() {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const [form, setForm] = useState(initialForm)
  const [branchFilter, setBranchFilter] = useState(null)
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const [selectedListRequestId, setSelectedListRequestId] = useState(null)
  const [registryRows, setRegistryRows] = useState([])
  const [registryLoading, setRegistryLoading] = useState(true)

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

  const assignedPharmacyRequestIds = useMemo(() => {
    const set = new Set()
    for (const rec of registryRows) {
      const fd = parseRegistryFormData(rec.form_data)
      if (!isPharmacistRegistrationRowData(fd)) continue
      const src = (fd.source_pharmacy_request_id || '').trim()
      if (src) set.add(src)
    }
    return set
  }, [registryRows])

  const availablePharmacyRows = useMemo(() => {
    const gov = (form.pharmacist_governorate || '').trim()
    return registryRows
      .map((rec) => ({ rec, fd: parseRegistryFormData(rec.form_data) }))
      .filter(({ fd }) => isPharmacyRegistrationRowData(fd))
      .filter(({ rec }) => !assignedPharmacyRequestIds.has(rec.id))
      .filter(({ fd }) => !gov || (fd.owner_governorate || '').trim() === gov)
  }, [registryRows, assignedPharmacyRequestIds, form.pharmacist_governorate])

  const inputClass =
    'w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500'
  const labelClass = 'block text-sm font-medium text-slate-700 mb-1.5'

  const applyRowToForm = useCallback((rec, fd) => {
    setSelectedListRequestId(rec?.id || null)
    const dateVal = toDateInputValue(fd.available_register_date ?? rec?.manager_needed_date ?? fd.manager_needed_date)
    setForm({
      pharmacist_name: (fd.pharmacist_name || '').trim(),
      pharmacist_address: (fd.pharmacist_address || '').trim(),
      pharmacist_phone: (fd.pharmacist_phone || '').trim(),
      pharmacist_governorate: (fd.pharmacist_governorate || '').trim(),
      pharmacist_general_syndicate_number:
        fd.pharmacist_general_syndicate_number != null
          ? String(fd.pharmacist_general_syndicate_number).replace(/\D/g, '')
          : '',
      pharmacist_professional_license_number:
        fd.pharmacist_professional_license_number != null
          ? String(fd.pharmacist_professional_license_number).replace(/\D/g, '')
          : '',
      pharmacy_name: (fd.pharmacy_name || '').trim(),
      pharmacy_address: (fd.pharmacy_address || '').trim(),
      pharmacy_owner_phone: (fd.pharmacy_owner_phone || '').trim() || (fd.owner_phone || '').trim(),
      source_pharmacy_request_id: (fd.source_pharmacy_request_id || '').trim(),
      establishment_id: (fd.establishment_id || '').trim(),
      registration_status: (fd.registration_status || '').trim(),
      salary_requested: fd.salary_requested != null && fd.salary_requested !== '' ? String(fd.salary_requested) : '',
      available_register_date: dateVal,
      registration_kind: (fd.registration_kind || '').trim(),
      receipt_number: (fd.receipt_number || '').trim(),
    })
    setErrors({})
  }, [])

  const handleSelectAvailablePharmacy = useCallback((rec, pfd) => {
    /* لا نمسح selectedListRequestId: إن كان المستخدم فاتح طلب مدير من القائمة للتعديل ثم اختار صيدلية من الجدول يجب أن يبقى التحديث على نفس الطلب وليس إنشاء طلب جديد. */
    const dateVal = toDateInputValue(rec?.manager_needed_date ?? pfd.manager_needed_date)
    const svc = (pfd.service_type || '').trim()
    const kindFromSvc = svc === 'temporary' || svc === 'permanent' ? svc : ''
    setForm((prev) => ({
      ...prev,
      pharmacy_name: (pfd.pharmacy_name || '').trim(),
      pharmacy_address: (pfd.pharmacy_address || '').trim(),
      establishment_id: (pfd.establishment_id || '').toString().trim(),
      pharmacy_owner_phone: (pfd.owner_phone || '').trim(),
      source_pharmacy_request_id: rec.id,
      available_register_date: dateVal || prev.available_register_date,
      salary_requested:
        pfd.salary != null && pfd.salary !== '' ? String(pfd.salary) : prev.salary_requested,
      registration_kind: kindFromSvc || prev.registration_kind,
    }))
    setErrors({})
  }, [])

  const setField = (name, value) => {
    setForm((prev) => ({ ...prev, [name]: value }))
    if (errors[name]) setErrors((e) => ({ ...e, [name]: null }))
  }

  const handlePharmacyEstablishmentSelect = (item) => {
    setField('pharmacy_name', item?.establishment_name ?? '')
    setField('establishment_id', item?.id != null ? String(item.id) : '')
    setField('source_pharmacy_request_id', '')
  }

  const validate = () => {
    const e = {}
    if (!(form.pharmacist_name || '').trim()) e.pharmacist_name = 'مطلوب'
    if (!(form.pharmacist_phone || '').trim()) e.pharmacist_phone = 'رقم هاتف المدير مطلوب'
    const generalNo = String(form.pharmacist_general_syndicate_number || '').trim()
    if (generalNo && !/^\d+$/.test(generalNo)) e.pharmacist_general_syndicate_number = 'أرقام فقط'
    const professionalNo = String(form.pharmacist_professional_license_number || '').trim()
    if (professionalNo && !/^\d+$/.test(professionalNo)) e.pharmacist_professional_license_number = 'أرقام فقط'
    const sal = String(form.salary_requested || '').trim()
    if (sal && (Number.isNaN(Number(sal)) || Number(sal) < 0)) e.salary_requested = 'أدخل رقماً صحيحاً'
    const receiptErr = validateReceiptNumber(form.receipt_number)
    if (receiptErr) e.receipt_number = receiptErr
    setErrors(e)
    return Object.keys(e).length === 0
  }

  const startNewRequest = () => {
    setForm(initialForm)
    setSelectedListRequestId(null)
    setErrors({})
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!validate()) return
    setSubmitting(true)
    try {
      const nameRaw = (form.pharmacist_name || '').trim().replace(/\s+/g, ' ')
      const phoneRaw = (form.pharmacist_phone || '').trim()
      const normName = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase()
      const target = normName(nameRaw)
      if (nameRaw) {
        const items = await getCustomers(nameRaw, true, branchFilter, { limit: 120 })
        const list = Array.isArray(items) ? items : []
        const existsExact = list.some((c) => normName(c?.client_name) === target)
        if (!existsExact && phoneRaw) {
          const cre = await createCustomer({
            client_name: nameRaw,
            phone: phoneRaw,
            address: (form.pharmacist_address || '').trim(),
            region: (form.pharmacist_governorate || '').trim(),
          })
          if (cre?.success === false && !cre?.id) {
            showToast(cre?.error || 'تعذر إضافة المدير كعميل جديد في القائمة', 'error')
            return
          }
        }
      }

      const availableDate = (form.available_register_date || '').trim()
      const salaryStr = String(form.salary_requested || '').trim()
      const payload = {
        form_data: {
          registration_type: 'pharmacist',
          pharmacist_name: form.pharmacist_name.trim(),
          pharmacist_address: (form.pharmacist_address || '').trim(),
          pharmacist_phone: form.pharmacist_phone.trim(),
          pharmacist_governorate: (form.pharmacist_governorate || '').trim(),
          pharmacist_general_syndicate_number: (form.pharmacist_general_syndicate_number || '').trim(),
          pharmacist_professional_license_number: (form.pharmacist_professional_license_number || '').trim(),
          pharmacy_name: (form.pharmacy_name || '').trim(),
          pharmacy_address: (form.pharmacy_address || '').trim(),
          pharmacy_owner_phone: (form.pharmacy_owner_phone || '').trim(),
          source_pharmacy_request_id: (form.source_pharmacy_request_id || '').trim() || undefined,
          establishment_id: (form.establishment_id || '').trim() || undefined,
          registration_status: (form.registration_status || '').trim(),
          salary_requested: salaryStr,
          available_register_date: availableDate,
          registration_kind: (form.registration_kind || '').trim(),
          manager_needed_date: availableDate,
          receipt_number: normalizeReceiptNumber(form.receipt_number),
        },
        manager_needed_date: availableDate || null,
      }
      const editingId = selectedListRequestId
      let requestId = null
      if (editingId) {
        const res = await updateManagerRegistrationPharmacy(editingId, payload)
        if (res?.success === false) {
          showToast(res?.error || 'فشل حفظ التعديلات', 'error')
          return
        }
        requestId = editingId
        showToast('تم حفظ التعديلات بنجاح.', 'success')
      } else {
        const res = await createManagerRegistrationPharmacy(payload)
        if (res?.success === false) {
          showToast(res?.error || 'فشل التسجيل', 'error')
          return
        }
        requestId = res?.id || res?.request_id || res?.uuid || res?.data?.id || null
        showToast('تم تسجيل بيانات المدير بنجاح', 'success')
        setForm(initialForm)
        setSelectedListRequestId(null)
      }
      if (requestId) {
        await syncFinanceRequestRecord({
          moduleKey: 'manager_registration_pharmacy',
          requestId,
          title: 'تسجيل مدير — مدير',
          payload: {
            price: 0,
            paid_amount: 0,
            client_data: {
              client_name: form.pharmacist_name.trim(),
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

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-100 via-slate-50 to-emerald-50/40">
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-0 right-0 w-[600px] h-[600px] bg-emerald-200/30 rounded-full blur-3xl" />
        <div className="absolute bottom-0 left-0 w-[500px] h-[500px] bg-amber-200/25 rounded-full blur-3xl" />
      </div>

      <header className="relative z-10 border-b border-white/20 bg-slate-900/85 backdrop-blur-xl">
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
            <div className="flex-1 text-right">
              <h1 className="text-xl font-bold text-white">تسجيل مدير — الصيادلة</h1>
              <p className="text-slate-400 text-sm">
                إلزامي: اسم المدير ورقم هاتف المدير — باقي الحقول اختيارية
                {selectedListRequestId ? (
                  <span className="block text-amber-200/95 mt-1">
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
        <section
          dir="rtl"
          className="rounded-2xl border border-emerald-200/80 bg-white p-5 md:p-6 shadow-lg shadow-emerald-900/5"
        >
          <h2 className="text-lg font-bold text-slate-800">الصيدليات المتاحة لتعيين مدير</h2>
          <p className="text-sm text-slate-600 mt-1">
            من طلبات «تسجيل مدير — الصيدليات». اختر محافظة المدير لتصفية الجدول حسب محافظة صاحب الصيدلية (نفس قيمة
            حقل المحافظة في النموذج).             بعد حفظ طلب مدير مرتبط بصيدلية تختفي من الجدول نهائياً (يبقى المعروض من يحتاج مديراً فقط) حتى يُحذف طلب
            المدير من القائمة أدناه.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <label htmlFor="mr-pharm-filter-gov" className="text-sm font-medium text-slate-700 shrink-0">
              محافظة المدير (فلتر الجدول):
            </label>
            <select
              id="mr-pharm-filter-gov"
              value={form.pharmacist_governorate}
              onChange={(e) => setField('pharmacist_governorate', e.target.value)}
              className="max-w-xs rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            >
              <option value="">الكل — بدون تصفية بالمحافظة</option>
              {GOVERNORATE_OPTIONS.map((gov) => (
                <option key={gov} value={gov}>
                  {gov}
                </option>
              ))}
            </select>
          </div>
          {registryLoading && availablePharmacyRows.length === 0 ? (
            <p className="text-sm text-slate-500 mt-4">جاري تحميل الصيدليات...</p>
          ) : availablePharmacyRows.length === 0 ? (
            <p className="text-sm text-slate-500 mt-4">
              {form.pharmacist_governorate
                ? 'لا توجد صيدليات مطابقة لهذه المحافظة أو كلها مرتبطة بطلبات مديرين حالياً.'
                : 'لا توجد صيدليات متاحة حالياً (سجّل طلبات من صفحة الصيدليات، أو اختر محافظة المدير لتصفية القائمة).'}
            </p>
          ) : (
            <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-sm text-right min-w-[960px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50">
                    <th className="py-2.5 px-2 font-medium text-slate-600">صاحب الصيدلية</th>
                    <th className="py-2.5 px-2 font-medium text-slate-600">هاتف الصاحب</th>
                    <th className="py-2.5 px-2 font-medium text-slate-600">المحافظة</th>
                    <th className="py-2.5 px-2 font-medium text-slate-600">الصيدلية</th>
                    <th className="py-2.5 px-2 font-medium text-slate-600">عنوان الصيدلية</th>
                    <th className="py-2.5 px-2 font-medium text-slate-600">نوع الخدمة</th>
                    <th className="py-2.5 px-2 font-medium text-slate-600">المرتب</th>
                    <th className="py-2.5 px-2 font-medium text-slate-600">تاريخ الحاجة</th>
                    <th className="py-2.5 px-2 font-medium text-slate-600">ملاحظات</th>
                  </tr>
                </thead>
                <tbody>
                  {availablePharmacyRows.map(({ rec, fd }) => {
                    const selected = (form.source_pharmacy_request_id || '').trim() === rec.id
                    return (
                      <tr
                        key={rec.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => handleSelectAvailablePharmacy(rec, fd)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            handleSelectAvailablePharmacy(rec, fd)
                          }
                        }}
                        className={`border-b border-slate-100 cursor-pointer transition-colors last:border-0 ${
                          selected ? 'bg-emerald-50' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-2.5 px-2 text-slate-900 font-medium">{(fd.owner_name || '').trim() || '—'}</td>
                        <td className="py-2.5 px-2 text-slate-700">{(fd.owner_phone || '').trim() || '—'}</td>
                        <td className="py-2.5 px-2 text-slate-600">{(fd.owner_governorate || '').trim() || '—'}</td>
                        <td className="py-2.5 px-2 text-slate-800">{(fd.pharmacy_name || '').trim() || '—'}</td>
                        <td className="py-2.5 px-2 text-slate-600 max-w-[200px] truncate" title={(fd.pharmacy_address || '').trim()}>
                          {(fd.pharmacy_address || '').trim() || '—'}
                        </td>
                        <td className="py-2.5 px-2 text-slate-600">
                          {PHARMACY_SERVICE_LABEL[fd.service_type] || (fd.service_type || '—')}
                        </td>
                        <td className="py-2.5 px-2 text-slate-700">{fd.salary != null && fd.salary !== '' ? formatMoneyDisplay(fd.salary) : '—'}</td>
                        <td className="py-2.5 px-2 text-slate-600 whitespace-nowrap">
                          {rec.manager_needed_date || fd.manager_needed_date || '—'}
                        </td>
                        <td className="py-2.5 px-2 text-slate-500 max-w-[180px] truncate" title={(fd.notes || '').trim()}>
                          {(fd.notes || '').trim() || '—'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <form
          onSubmit={handleSubmit}
          dir="rtl"
          className="rounded-2xl bg-white p-6 md:p-8 text-right shadow-xl shadow-slate-200/80 border border-slate-100"
          style={{ boxShadow: '0 8px 40px rgba(15, 23, 42, 0.08), 0 2px 12px rgba(15, 23, 42, 0.04)' }}
        >
          <div className="space-y-5">
            <div>
              <label className={labelClass}>
                اسم المدير <span className="text-red-500">*</span>
              </label>
              <AutoCompleteInput
                value={form.pharmacist_name}
                onChange={(val) => setField('pharmacist_name', val)}
                onSearch={(q) => getCustomers(q, true, branchFilter, { limit: 400 })}
                onSelect={(c) => {
                  setField('pharmacist_name', c?.client_name || '')
                  setField('pharmacist_phone', c?.phone || '')
                  setField('pharmacist_address', c?.address || '')
                }}
                displayField="client_name"
                subField="phone"
                placeholder="ابحث من قائمة العملاء أو اكتب اسماً جديداً"
                className={`${inputClass} ${errors.pharmacist_name ? 'border-red-400 ring-red-200' : ''}`}
                debounceMs={180}
              />
              {errors.pharmacist_name && <p className="text-red-500 text-xs mt-1">{errors.pharmacist_name}</p>}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label className={labelClass}>
                  رقم هاتف المدير <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={form.pharmacist_phone}
                  onChange={(e) => setField('pharmacist_phone', e.target.value)}
                  className={`${inputClass} ${errors.pharmacist_phone ? 'border-red-400 ring-red-200' : ''}`}
                  placeholder="رقم هاتف المدير"
                />
                {errors.pharmacist_phone && <p className="text-red-500 text-xs mt-1">{errors.pharmacist_phone}</p>}
              </div>
              <div>
                <label className={labelClass}>محافظة المدير (اختياري)</label>
                <select
                  value={form.pharmacist_governorate}
                  onChange={(e) => setField('pharmacist_governorate', e.target.value)}
                  className={inputClass}
                >
                  <option value="">— بدون تصفية / غير محدد</option>
                  {GOVERNORATE_OPTIONS.map((gov) => (
                    <option key={gov} value={gov}>
                      {gov}
                    </option>
                  ))}
                </select>
                <p className="text-slate-500 text-xs mt-1">نفس الخيار يصفّي جدول «الصيدليات المتاحة» أعلاه.</p>
              </div>
            </div>

            <div>
              <label className={labelClass}>
                عنوان المدير <span className="text-slate-400 text-xs">(اختياري)</span>
              </label>
              <input
                type="text"
                value={form.pharmacist_address}
                onChange={(e) => setField('pharmacist_address', e.target.value)}
                className={inputClass}
                placeholder="يُقترَح تلقائياً عند اختيار مدير من قائمة العملاء فقط"
              />
            </div>

            <div>
              <label className={labelClass}>اسم الصيدلية</label>
              <AutoCompleteInput
                value={form.pharmacy_name}
                onChange={(val) => {
                  setField('pharmacy_name', val)
                  if (!val) setField('establishment_id', '')
                  setField('source_pharmacy_request_id', '')
                }}
                onSearch={(q) => getEstablishments(q, true, branchFilter, { limit: 400 })}
                onSelect={handlePharmacyEstablishmentSelect}
                displayField="establishment_name"
                subField="address"
                placeholder="ابحث من قائمة المنشآت أو اكتب اسماً (اختياري)"
                className={inputClass}
                debounceMs={180}
              />
              {(form.source_pharmacy_request_id || '').trim() ? (
                <p className="text-xs text-emerald-700 mt-1.5">مرتبط بطلب صيدلية من الجدول أعلاه.</p>
              ) : null}
            </div>

            <div>
              <label className={labelClass}>عنوان الصيدلية <span className="text-slate-400 text-xs">(اختياري)</span></label>
              <input
                type="text"
                value={form.pharmacy_address}
                onChange={(e) => setField('pharmacy_address', e.target.value)}
                className={inputClass}
                placeholder="يُقترَح من جدول الصيدليات عند اختيار صف"
              />
            </div>

            <div>
              <label className={labelClass}>
                رقم هاتف صاحب الصيدلية <span className="text-slate-400 text-xs">(اختياري)</span>
              </label>
              <input
                type="text"
                value={form.pharmacy_owner_phone}
                onChange={(e) => setField('pharmacy_owner_phone', e.target.value)}
                className={inputClass}
                placeholder="يُقترَح من جدول الصيدليات عند اختيار صف"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label className={labelClass}>
                  رقم قيد النقابة العامة <span className="text-slate-400 text-xs">(اختياري)</span>
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={form.pharmacist_general_syndicate_number}
                  onChange={(e) => setField('pharmacist_general_syndicate_number', e.target.value.replace(/\D/g, ''))}
                  className={`${inputClass} ${errors.pharmacist_general_syndicate_number ? 'border-red-400 ring-red-200' : ''}`}
                  placeholder="أرقام فقط"
                />
                {errors.pharmacist_general_syndicate_number && (
                  <p className="text-red-500 text-xs mt-1">{errors.pharmacist_general_syndicate_number}</p>
                )}
              </div>
              <div>
                <label className={labelClass}>
                  رقم ترخيص مزاولة المهنة <span className="text-slate-400 text-xs">(اختياري)</span>
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={form.pharmacist_professional_license_number}
                  onChange={(e) =>
                    setField('pharmacist_professional_license_number', e.target.value.replace(/\D/g, ''))
                  }
                  className={`${inputClass} ${errors.pharmacist_professional_license_number ? 'border-red-400 ring-red-200' : ''}`}
                  placeholder="أرقام فقط"
                />
                {errors.pharmacist_professional_license_number && (
                  <p className="text-red-500 text-xs mt-1">{errors.pharmacist_professional_license_number}</p>
                )}
              </div>
            </div>

            <div>
              <label className={labelClass}>حالة التسجيل <span className="text-slate-400 text-xs">(اختياري)</span></label>
              <select
                value={form.registration_status}
                onChange={(e) => setField('registration_status', e.target.value)}
                className={inputClass}
              >
                {REGISTRATION_STATUS_OPTIONS.map((o) => (
                  <option key={o.value || 'empty'} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label className={labelClass}>الراتب المطلوب <span className="text-slate-400 text-xs">(اختياري)</span></label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.salary_requested}
                  onChange={(e) => setField('salary_requested', e.target.value)}
                  className={`${inputClass} ${errors.salary_requested ? 'border-red-400 ring-red-200' : ''}`}
                  placeholder="0"
                />
                {errors.salary_requested && <p className="text-red-500 text-xs mt-1">{errors.salary_requested}</p>}
              </div>
              <div>
                <label className={labelClass}>متاح التسجيل إمتى <span className="text-slate-400 text-xs">(اختياري)</span></label>
                <input
                  type="date"
                  value={form.available_register_date}
                  onChange={(e) => setField('available_register_date', e.target.value)}
                  className={inputClass}
                />
                <p className="text-slate-500 text-xs mt-1">
                  إن وُجد تاريخ، يظهر التنبيه من تاريخ التسجيل حتى نهاية هذا اليوم
                </p>
              </div>
            </div>

            <div>
              <label className={labelClass}>نوع التسجيل <span className="text-slate-400 text-xs">(اختياري)</span></label>
              <select
                value={form.registration_kind}
                onChange={(e) => setField('registration_kind', e.target.value)}
                className={inputClass}
              >
                {REGISTRATION_KIND_OPTIONS.map((o) => (
                  <option key={o.value || 'empty'} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <ReceiptNumberField
            className="md:col-span-2 mt-6"
            value={form.receipt_number}
            onChange={(v) => setField('receipt_number', v)}
            inputClassName={inputClass}
          />
          {errors.receipt_number && <p className="text-red-400 text-xs mt-1 md:col-span-2">{errors.receipt_number}</p>}

          <div className="mt-8 flex flex-wrap gap-3 justify-start">
            {selectedListRequestId ? (
              <button
                type="button"
                onClick={startNewRequest}
                className="px-8 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium border border-slate-200 transition-colors"
              >
                طلب جديد
              </button>
            ) : null}
            <button
              type="submit"
              disabled={submitting}
              className="px-8 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold shadow-md shadow-emerald-600/25 disabled:opacity-60 transition-colors"
            >
              {submitting ? 'جاري الحفظ...' : selectedListRequestId ? 'حفظ التعديلات' : 'تسجيل'}
            </button>
            <button
              type="button"
              data-app-route="/manager-registration"
              onClick={() => navigate('/manager-registration')}
              className="px-8 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium border border-slate-200 transition-colors"
            >
              إلغاء
            </button>
          </div>
        </form>

        <ManagerRegistrationRequestsList
          branchFilter={branchFilter}
          variant="light"
          listMode="pharmacist_only"
          onRowSelect={applyRowToForm}
          selectedRequestId={selectedListRequestId}
          allowDelete
        />
      </main>
    </div>
  )
}
