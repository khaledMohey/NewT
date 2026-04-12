import { useState, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import LogoImg from '../components/LogoImg'
import AutoCompleteInput from '../components/AutoCompleteInput'
import BranchFilter from '../components/BranchFilter'
import {
  getCustomers,
  getEstablishments,
  createManagerRegistrationPharmacy,
  updateManagerRegistrationPharmacy,
  syncFinanceRequestRecord,
} from '../api/dataApi'
import { useToast } from '../contexts/ToastContext'
import ManagerRegistrationRequestsList, { notifyManagerRegistrationChanged } from '../components/ManagerRegistrationRequestsList'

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
  establishment_id: '',
  registration_status: '',
  salary_requested: '',
  available_register_date: '',
  registration_kind: '',
}

function toDateInputValue(s) {
  if (s == null || s === '') return ''
  const str = String(s).replace(/\//g, '-').trim().slice(0, 10)
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str
  try {
    const d = new Date(s)
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10)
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
  const [establishmentSearch, setEstablishmentSearch] = useState('')
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const [selectedListRequestId, setSelectedListRequestId] = useState(null)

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
      establishment_id: (fd.establishment_id || '').trim(),
      registration_status: (fd.registration_status || '').trim(),
      salary_requested: fd.salary_requested != null && fd.salary_requested !== '' ? String(fd.salary_requested) : '',
      available_register_date: dateVal,
      registration_kind: (fd.registration_kind || '').trim(),
    })
    setEstablishmentSearch('')
    setErrors({})
  }, [])

  const setField = (name, value) => {
    setForm((prev) => ({ ...prev, [name]: value }))
    if (errors[name]) setErrors((e) => ({ ...e, [name]: null }))
  }

  const handlePharmacyEstablishmentSelect = (item) => {
    setField('pharmacy_name', item?.establishment_name ?? '')
    setField('establishment_id', item?.id != null ? String(item.id) : '')
  }

  const validate = () => {
    const e = {}
    if (!(form.pharmacist_name || '').trim()) e.pharmacist_name = 'مطلوب'
    if (!(form.pharmacist_phone || '').trim()) e.pharmacist_phone = 'مطلوب'
    const generalNo = String(form.pharmacist_general_syndicate_number || '').trim()
    if (generalNo && !/^\d+$/.test(generalNo)) e.pharmacist_general_syndicate_number = 'أرقام فقط'
    const professionalNo = String(form.pharmacist_professional_license_number || '').trim()
    if (professionalNo && !/^\d+$/.test(professionalNo)) e.pharmacist_professional_license_number = 'أرقام فقط'
    const sal = String(form.salary_requested || '').trim()
    if (sal && (Number.isNaN(Number(sal)) || Number(sal) < 0)) e.salary_requested = 'أدخل رقماً صحيحاً'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  const startNewRequest = () => {
    setForm(initialForm)
    setSelectedListRequestId(null)
    setEstablishmentSearch('')
    setErrors({})
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!validate()) return
    setSubmitting(true)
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
        establishment_id: (form.establishment_id || '').trim() || undefined,
        registration_status: (form.registration_status || '').trim(),
        salary_requested: salaryStr,
        available_register_date: availableDate,
        registration_kind: (form.registration_kind || '').trim(),
        manager_needed_date: availableDate,
      },
      manager_needed_date: availableDate || null,
    }
    const editingId = selectedListRequestId
    try {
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
        setEstablishmentSearch('')
      }
      if (requestId) {
        await syncFinanceRequestRecord({
          moduleKey: 'manager_registration_pharmacy',
          requestId,
          title: 'تسجيل مدير — مدير',
          payload: {
            price: 0,
            paid_amount: 0,
            client_data: { client_name: form.pharmacist_name.trim() },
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
        <div className="max-w-3xl mx-auto px-6 py-5">
          <div className="flex items-center gap-4">
            <button
              type="button"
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
                إلزامي: اسم المدير ورقم الهاتف — باقي الحقول اختيارية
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

      <main className="relative z-10 max-w-3xl mx-auto px-6 py-8">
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

            <div>
              <label className={labelClass}>اسم الصيدلية</label>
              <AutoCompleteInput
                value={form.pharmacy_name}
                onChange={(val) => {
                  setField('pharmacy_name', val)
                  if (!val) setField('establishment_id', '')
                }}
                onSearch={(q) => getEstablishments(q, true, branchFilter, { limit: 400 })}
                onSelect={handlePharmacyEstablishmentSelect}
                displayField="establishment_name"
                subField="address"
                placeholder="ابحث من قائمة المنشآت أو اكتب اسماً (اختياري)"
                className={inputClass}
                debounceMs={180}
              />
            </div>

            <div>
              <label className={labelClass}>العنوان <span className="text-slate-400 text-xs">(اختياري)</span></label>
              <input
                type="text"
                value={form.pharmacist_address}
                onChange={(e) => setField('pharmacist_address', e.target.value)}
                className={inputClass}
                placeholder="العنوان"
              />
            </div>

            <div>
              <label className={labelClass}>نسخ عنوان من قائمة المنشآت (اختياري)</label>
              <AutoCompleteInput
                value={establishmentSearch}
                onChange={setEstablishmentSearch}
                onSearch={(q) => getEstablishments(q, true, branchFilter, { limit: 400 })}
                onSelect={(est) => {
                  setField('pharmacist_address', est?.address || '')
                  setEstablishmentSearch('')
                }}
                displayField="establishment_name"
                subField="address"
                placeholder="ابحث باسم المنشأة لملء العنوان"
                className={inputClass}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label className={labelClass}>
                  رقم الهاتف <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={form.pharmacist_phone}
                  onChange={(e) => setField('pharmacist_phone', e.target.value)}
                  className={`${inputClass} ${errors.pharmacist_phone ? 'border-red-400 ring-red-200' : ''}`}
                  placeholder="رقم الهاتف"
                />
                {errors.pharmacist_phone && <p className="text-red-500 text-xs mt-1">{errors.pharmacist_phone}</p>}
              </div>
              <div>
                <label className={labelClass}>المحافظة (اختياري)</label>
                <select
                  value={form.pharmacist_governorate}
                  onChange={(e) => setField('pharmacist_governorate', e.target.value)}
                  className={inputClass}
                >
                  <option value="">اختر المحافظة</option>
                  {GOVERNORATE_OPTIONS.map((gov) => (
                    <option key={gov} value={gov}>
                      {gov}
                    </option>
                  ))}
                </select>
              </div>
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
        />
      </main>
    </div>
  )
}
