import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import LogoImg from '../components/LogoImg'
import { createManagerRegistrationPharmacy, syncFinanceRequestRecord } from '../api/dataApi'
import { useToast } from '../contexts/ToastContext'
import CustomerServiceHistoryHint from '../components/CustomerServiceHistoryHint'

const GOVERNORATE_OPTIONS = [
  'القاهرة', 'الجيزة', 'القليوبية', 'الإسكندرية', 'البحيرة', 'كفر الشيخ', 'الدقهلية',
  'الغربية', 'الشرقية', 'المنوفية', 'دمياط', 'الإسماعيلية', 'السويس', 'بورسعيد',
  'شمال سيناء', 'جنوب سيناء', 'مطروح', 'البحر الأحمر', 'الوادي الجديد', 'الفيوم',
  'بني سويف', 'المنيا', 'أسيوط', 'سوهاج', 'قنا', 'الأقصر', 'أسوان',
]

const initialForm = {
  pharmacist_name: '',
  pharmacist_address: '',
  pharmacist_phone: '',
  pharmacist_governorate: '',
  pharmacist_general_syndicate_number: '',
  pharmacist_professional_license_number: '',
}

const cardStyle = {
  background: 'linear-gradient(135deg, rgba(30, 41, 59, 0.75) 0%, rgba(15, 23, 42, 0.9) 100%)',
  backdropFilter: 'blur(16px)',
  boxShadow: '0 8px 32px rgba(0,0,0,0.25), inset 0 1px 0 rgba(255,255,255,0.06)',
}

export default function ManagerRegistrationPharmacistForm() {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const [form, setForm] = useState(initialForm)
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)

  const inputClass = 'w-full px-4 py-2.5 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500'
  const labelClass = 'block text-sm font-medium text-slate-300 mb-1'

  const setField = (name, value) => {
    setForm((prev) => ({ ...prev, [name]: value }))
    if (errors[name]) setErrors((e) => ({ ...e, [name]: null }))
  }

  const validate = () => {
    const e = {}
    if (!(form.pharmacist_name || '').trim()) e.pharmacist_name = 'مطلوب'
    if (!(form.pharmacist_address || '').trim()) e.pharmacist_address = 'مطلوب'
    if (!(form.pharmacist_phone || '').trim()) e.pharmacist_phone = 'مطلوب'
    const generalNo = String(form.pharmacist_general_syndicate_number || '').trim()
    if (!generalNo) e.pharmacist_general_syndicate_number = 'مطلوب'
    else if (!/^\d+$/.test(generalNo)) e.pharmacist_general_syndicate_number = 'أرقام فقط'
    const professionalNo = String(form.pharmacist_professional_license_number || '').trim()
    if (!professionalNo) e.pharmacist_professional_license_number = 'مطلوب'
    else if (!/^\d+$/.test(professionalNo)) e.pharmacist_professional_license_number = 'أرقام فقط'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!validate()) return
    setSubmitting(true)
    try {
      const managerNeededDate = new Date().toISOString().slice(0, 10)
      const payload = {
        form_data: {
          registration_type: 'pharmacist',
          pharmacist_name: form.pharmacist_name.trim(),
          pharmacist_address: form.pharmacist_address.trim(),
          pharmacist_phone: form.pharmacist_phone.trim(),
          pharmacist_governorate: (form.pharmacist_governorate || '').trim(),
          pharmacist_general_syndicate_number: form.pharmacist_general_syndicate_number.trim(),
          pharmacist_professional_license_number: form.pharmacist_professional_license_number.trim(),
        },
        manager_needed_date: managerNeededDate,
      }
      const res = await createManagerRegistrationPharmacy(payload)
      const requestId = res?.id || res?.request_id || res?.uuid || res?.data?.id || null
      if (requestId) {
        await syncFinanceRequestRecord({
          moduleKey: 'manager_registration_pharmacy',
          requestId,
          title: 'تسجيل صيدلي',
          payload: {
            price: 0,
            paid_amount: 0,
            client_data: { client_name: form.pharmacist_name.trim() },
          },
        })
      }
      showToast('تم تسجيل بيانات الصيدلي بنجاح', 'success')
      setForm(initialForm)
      setErrors({})
    } catch (err) {
      showToast(err?.response?.data?.error || err?.message || 'حدث خطأ', 'error')
    } finally {
      setSubmitting(false)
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
              <h1 className="text-xl font-bold text-white">تسجيل صيدلي</h1>
              <p className="text-slate-400 text-sm">بيانات الصيدلي</p>
            </div>
          </div>
        </div>
      </header>

      <main className="relative z-10 max-w-3xl mx-auto px-6 py-8">
        <form onSubmit={handleSubmit} className="rounded-2xl border border-white/10 p-6 md:p-8" style={cardStyle}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="md:col-span-2">
              <label className={labelClass}>الاسم <span className="text-red-400">*</span></label>
              <input
                type="text"
                value={form.pharmacist_name}
                onChange={(e) => setField('pharmacist_name', e.target.value)}
                className={`${inputClass} ${errors.pharmacist_name ? 'border-red-500' : ''}`}
                placeholder="اسم الصيدلي"
              />
              {errors.pharmacist_name && <p className="text-red-400 text-xs mt-1">{errors.pharmacist_name}</p>}
              <CustomerServiceHistoryHint
                clientName={form.pharmacist_name}
                phone={form.pharmacist_phone}
                nationalId=""
                branch={null}
              />
            </div>

            <div className="md:col-span-2">
              <label className={labelClass}>العنوان <span className="text-red-400">*</span></label>
              <input
                type="text"
                value={form.pharmacist_address}
                onChange={(e) => setField('pharmacist_address', e.target.value)}
                className={`${inputClass} ${errors.pharmacist_address ? 'border-red-500' : ''}`}
                placeholder="العنوان"
              />
              {errors.pharmacist_address && <p className="text-red-400 text-xs mt-1">{errors.pharmacist_address}</p>}
            </div>

            <div>
              <label className={labelClass}>رقم الهاتف <span className="text-red-400">*</span></label>
              <input
                type="text"
                value={form.pharmacist_phone}
                onChange={(e) => setField('pharmacist_phone', e.target.value)}
                className={`${inputClass} ${errors.pharmacist_phone ? 'border-red-500' : ''}`}
                placeholder="رقم الهاتف"
              />
              {errors.pharmacist_phone && <p className="text-red-400 text-xs mt-1">{errors.pharmacist_phone}</p>}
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
                  <option key={gov} value={gov}>{gov}</option>
                ))}
              </select>
            </div>

            <div>
              <label className={labelClass}>رقم قيد النقابة العامة <span className="text-red-400">*</span></label>
              <input
                type="text"
                inputMode="numeric"
                value={form.pharmacist_general_syndicate_number}
                onChange={(e) => setField('pharmacist_general_syndicate_number', e.target.value.replace(/\D/g, ''))}
                className={`${inputClass} ${errors.pharmacist_general_syndicate_number ? 'border-red-500' : ''}`}
                placeholder="أرقام فقط"
              />
              {errors.pharmacist_general_syndicate_number && <p className="text-red-400 text-xs mt-1">{errors.pharmacist_general_syndicate_number}</p>}
            </div>

            <div>
              <label className={labelClass}>رقم ترخيص مزاولة المهنة <span className="text-red-400">*</span></label>
              <input
                type="text"
                inputMode="numeric"
                value={form.pharmacist_professional_license_number}
                onChange={(e) => setField('pharmacist_professional_license_number', e.target.value.replace(/\D/g, ''))}
                className={`${inputClass} ${errors.pharmacist_professional_license_number ? 'border-red-500' : ''}`}
                placeholder="أرقام فقط"
              />
              {errors.pharmacist_professional_license_number && <p className="text-red-400 text-xs mt-1">{errors.pharmacist_professional_license_number}</p>}
            </div>
          </div>

          <div className="mt-8 flex flex-wrap gap-3">
            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-medium disabled:opacity-60 transition-colors"
            >
              {submitting ? 'جاري التسجيل...' : 'تسجيل'}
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
      </main>
    </div>
  )
}
