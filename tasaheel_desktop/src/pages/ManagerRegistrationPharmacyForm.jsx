import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import LogoImg from '../components/LogoImg'
import AutoCompleteInput from '../components/AutoCompleteInput'
import BranchFilter from '../components/BranchFilter'
import {
  getCustomers,
  getEstablishments,
  createManagerRegistrationPharmacy,
  syncFinanceRequestRecord,
} from '../api/dataApi'
import { useToast } from '../contexts/ToastContext'
import ManagerRegistrationRequestsList, { notifyManagerRegistrationChanged } from '../components/ManagerRegistrationRequestsList'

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
}

export default function ManagerRegistrationPharmacyForm() {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const [form, setForm] = useState(initialForm)
  const [branchFilter, setBranchFilter] = useState(null)
  const [establishmentSearchOwner, setEstablishmentSearchOwner] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [errors, setErrors] = useState({})

  const setField = (name, value) => {
    setForm((prev) => ({ ...prev, [name]: value }))
    if (errors[name]) setErrors((e) => ({ ...e, [name]: null }))
  }

  const validate = () => {
    const e = {}
    if (!(form.owner_name || '').trim()) e.owner_name = 'مطلوب'
    if (!(form.pharmacy_name || '').trim()) e.pharmacy_name = 'مطلوب'
    if (!(form.pharmacy_address || '').trim()) e.pharmacy_address = 'مطلوب'
    if (!(form.service_type || '').trim()) e.service_type = 'مطلوب'
    if (!(form.manager_needed_date || '').trim()) e.manager_needed_date = 'مطلوب'
    const sal = String(form.salary || '').trim()
    if (!sal) e.salary = 'مطلوب'
    else if (Number.isNaN(Number(sal)) || Number(sal) < 0) e.salary = 'أدخل رقماً صحيحاً'
    const syndicateNo = String(form.owner_general_syndicate_number || '').trim()
    if (syndicateNo && !/^\d+$/.test(syndicateNo)) e.owner_general_syndicate_number = 'أرقام فقط'
    const professionalLicenseNo = String(form.owner_professional_license_number || '').trim()
    if (professionalLicenseNo && !/^\d+$/.test(professionalLicenseNo)) e.owner_professional_license_number = 'أرقام فقط'
    if (!(form.notes || '').trim()) e.notes = 'مطلوب'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  const handleEstablishmentSelect = (item) => {
    setField('pharmacy_name', item?.establishment_name ?? '')
    setField('pharmacy_address', item?.address ?? '')
    setField('establishment_id', item?.id ?? '')
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!validate()) return
    setSubmitting(true)
    try {
      const res = await createManagerRegistrationPharmacy({
        form_data: {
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
        },
        manager_needed_date: form.manager_needed_date.trim(),
      })
      const requestId = res?.id || res?.request_id || res?.uuid || res?.data?.id || null
      if (requestId) {
        await syncFinanceRequestRecord({
          moduleKey: 'manager_registration_pharmacy',
          requestId,
          title: 'تسجيل مدير',
          payload: {
            price: 0,
            paid_amount: 0,
            client_data: { client_name: form.owner_name.trim() },
          },
        })
      }
      showToast('تم تسجيل الطلب بنجاح. سيظهر في التنبيهات من تاريخ التسجيل حتى موعد الحاجة للمدير.', 'success')
      notifyManagerRegistrationChanged()
      setForm(initialForm)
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
            <div className="flex-1">
              <h1 className="text-xl font-bold text-white">تسجيل مدير للصيدليات</h1>
              <p className="text-slate-400 text-sm">جميع الحقول إلزامية</p>
            </div>
            <BranchFilter value={branchFilter} onChange={setBranchFilter} inline />
          </div>
        </div>
      </header>

      <main className="relative z-10 max-w-3xl mx-auto px-6 py-8">
        <form onSubmit={handleSubmit} className="rounded-2xl border border-white/10 p-6 md:p-8" style={cardStyle}>
          <div className="space-y-5">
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
              <label className={labelClass}>رقم هاتف الصاحب</label>
              <input
                type="text"
                value={form.owner_phone}
                onChange={(e) => setField('owner_phone', e.target.value)}
                className={inputClass}
                placeholder="رقم الهاتف"
              />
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
              <label className={labelClass}>اسم الصيدلية <span className="text-red-400">*</span></label>
              <AutoCompleteInput
                value={form.pharmacy_name}
                onChange={(val) => setField('pharmacy_name', val)}
                onSearch={(q) => getEstablishments(q, true, branchFilter, { limit: 400 })}
                onSelect={handleEstablishmentSelect}
                displayField="establishment_name"
                subField="address"
                placeholder="ابحث من قائمة المنشآت..."
                className={`${inputClass} ${errors.pharmacy_name ? 'border-red-500' : ''}`}
                required
              />
              {errors.pharmacy_name && <p className="text-red-400 text-xs mt-1">{errors.pharmacy_name}</p>}
            </div>

            <div>
              <label className={labelClass}>عنوان الصيدلية <span className="text-red-400">*</span></label>
              <input
                type="text"
                value={form.pharmacy_address}
                onChange={(e) => setField('pharmacy_address', e.target.value)}
                className={`${inputClass} ${errors.pharmacy_address ? 'border-red-500' : ''}`}
                placeholder="العنوان الكامل"
              />
              {errors.pharmacy_address && <p className="text-red-400 text-xs mt-1">{errors.pharmacy_address}</p>}
            </div>

            <div>
              <label className={labelClass}>نوع الخدمة <span className="text-red-400">*</span></label>
              <select
                value={form.service_type}
                onChange={(e) => setField('service_type', e.target.value)}
                className={`${inputClass} ${errors.service_type ? 'border-red-500' : ''}`}
              >
                <option value="">اختر نوع الخدمة</option>
                {SERVICE_TYPES.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
              {errors.service_type && <p className="text-red-400 text-xs mt-1">{errors.service_type}</p>}
            </div>

            <div>
              <label className={labelClass}>التاريخ الذي يُحتاج فيه المدير <span className="text-red-400">*</span></label>
              <input
                type="date"
                value={form.manager_needed_date}
                onChange={(e) => setField('manager_needed_date', e.target.value)}
                className={`${inputClass} ${errors.manager_needed_date ? 'border-red-500' : ''}`}
              />
              <p className="text-slate-500 text-xs mt-1">يظهر التنبيه من تاريخ التسجيل حتى نهاية هذا اليوم (يمكن حذف التنبيه من قسم التنبيهات)</p>
              {errors.manager_needed_date && <p className="text-red-400 text-xs mt-1">{errors.manager_needed_date}</p>}
            </div>

            <div>
              <label className={labelClass}>المرتب المعروض <span className="text-red-400">*</span></label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.salary}
                onChange={(e) => setField('salary', e.target.value)}
                className={`${inputClass} ${errors.salary ? 'border-red-500' : ''}`}
                placeholder="0"
              />
              {errors.salary && <p className="text-red-400 text-xs mt-1">{errors.salary}</p>}
            </div>

            <div>
              <label className={labelClass}>ملاحظات <span className="text-red-400">*</span></label>
              <textarea
                value={form.notes}
                onChange={(e) => setField('notes', e.target.value)}
                rows={3}
                className={`${inputClass} ${errors.notes ? 'border-red-500' : ''}`}
                placeholder="أي ملاحظات إضافية"
              />
              {errors.notes && <p className="text-red-400 text-xs mt-1">{errors.notes}</p>}
            </div>
          </div>

          <div className="mt-8 flex flex-wrap gap-3">
            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-medium disabled:opacity-60 transition-colors"
            >
              {submitting ? 'جاري الحفظ...' : 'تسجيل'}
            </button>
            <button
              type="button"
              onClick={() => navigate('/manager-registration')}
              className="px-6 py-2.5 rounded-xl bg-slate-600/50 hover:bg-slate-500/50 text-white font-medium transition-colors"
            >
              إلغاء
            </button>
          </div>
        </form>

        <ManagerRegistrationRequestsList branchFilter={branchFilter} variant="dark" />
      </main>
    </div>
  )
}
