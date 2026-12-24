import { useState, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import LogoImg from '../components/LogoImg'
import AutoCompleteInput from '../components/AutoCompleteInput'
import BranchFilter from '../components/BranchFilter'
import ManagerRegistrationRequestsList, { notifyManagerRegistrationChanged } from '../components/ManagerRegistrationRequestsList'
import {
  getCustomers,
  getEstablishments,
  createManagerRegistrationPharmacy,
  updateManagerRegistrationPharmacy,
  syncFinanceRequestRecord,
} from '../api/dataApi'
import { useToast } from '../contexts/ToastContext'
import ReceiptNumberField from '../components/ReceiptNumberField'
import { validateReceiptNumber, normalizeReceiptNumber } from '../utils/receiptNumber'
import { localDate } from '../utils/localDate'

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
  establishment_id: '',
  manager_needed_date: '',
  receipt_number: '',
}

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

const cardStyle = {
  background: 'linear-gradient(135deg, rgba(30, 41, 59, 0.75) 0%, rgba(15, 23, 42, 0.9) 100%)',
  backdropFilter: 'blur(16px)',
  boxShadow: '0 8px 32px rgba(0,0,0,0.25), inset 0 1px 0 rgba(255,255,255,0.06)',
}

export default function ManagerRegistrationOwnerForm() {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const [form, setForm] = useState(initialForm)
  const [branchFilter, setBranchFilter] = useState(null)
  const [establishmentSearch, setEstablishmentSearch] = useState('')
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const [selectedListRequestId, setSelectedListRequestId] = useState(null)

  const inputClass = 'w-full px-4 py-2.5 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500'
  const labelClass = 'block text-sm font-medium text-slate-300 mb-1'

  const applyRowToForm = useCallback((rec, fd) => {
    setSelectedListRequestId(rec?.id || null)
    setForm({
      owner_name: (fd.owner_name || '').trim(),
      owner_address: (fd.owner_address || '').trim(),
      owner_phone: (fd.owner_phone || '').trim(),
      owner_governorate: (fd.owner_governorate || '').trim(),
      owner_general_syndicate_number:
        fd.owner_general_syndicate_number != null ? String(fd.owner_general_syndicate_number).replace(/\D/g, '') : '',
      owner_professional_license_number:
        fd.owner_professional_license_number != null ? String(fd.owner_professional_license_number).replace(/\D/g, '') : '',
      pharmacy_name: (fd.pharmacy_name || '').trim(),
      establishment_id: (fd.establishment_id || '').trim(),
      manager_needed_date: toDateInputValue(rec?.manager_needed_date ?? fd.manager_needed_date),
      receipt_number: (fd.receipt_number || '').trim(),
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
    if (!(form.owner_name || '').trim()) e.owner_name = 'مطلوب'
    if (!(form.owner_phone || '').trim()) e.owner_phone = 'مطلوب'
    const generalNo = String(form.owner_general_syndicate_number || '').trim()
    if (generalNo && !/^\d+$/.test(generalNo)) e.owner_general_syndicate_number = 'أرقام فقط'
    const professionalNo = String(form.owner_professional_license_number || '').trim()
    if (professionalNo && !/^\d+$/.test(professionalNo)) e.owner_professional_license_number = 'أرقام فقط'
    const receiptErr = validateReceiptNumber(form.receipt_number)
    if (receiptErr) e.receipt_number = receiptErr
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
    const managerNeededDate = (form.manager_needed_date || '').trim()
    const payload = {
      form_data: {
        registration_type: 'owner',
        owner_name: form.owner_name.trim(),
        owner_address: (form.owner_address || '').trim(),
        owner_phone: form.owner_phone.trim(),
        owner_governorate: (form.owner_governorate || '').trim(),
        owner_general_syndicate_number: (form.owner_general_syndicate_number || '').trim(),
        owner_professional_license_number: (form.owner_professional_license_number || '').trim(),
        pharmacy_name: (form.pharmacy_name || '').trim(),
        establishment_id: (form.establishment_id || '').trim() || undefined,
        manager_needed_date: managerNeededDate,
        receipt_number: normalizeReceiptNumber(form.receipt_number),
      },
      manager_needed_date: managerNeededDate || null,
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
        showToast('تم تسجيل بيانات الصاحب بنجاح', 'success')
        setForm(initialForm)
        setSelectedListRequestId(null)
        setEstablishmentSearch('')
      }
      if (requestId) {
        await syncFinanceRequestRecord({
          moduleKey: 'manager_registration_pharmacy',
          requestId,
          title: 'تسجيل صاحب',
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

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-indigo-950/40 to-slate-900">
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-0 right-0 w-[600px] h-[600px] bg-violet-500/10 rounded-full blur-3xl" />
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
            <div className="flex-1">
              <h1 className="text-xl font-bold text-white">تسجيل صاحب</h1>
              <p className="text-slate-400 text-sm">
                إلزامي: اسم صاحب الصيدلية ورقم الهاتف — العنوان وباقي الحقول اختيارية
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

      <main className="relative z-10 max-w-3xl mx-auto px-6 py-8">
        <form onSubmit={handleSubmit} className="rounded-2xl border border-white/10 p-6 md:p-8" style={cardStyle}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="md:col-span-2">
              <label className={labelClass}>
                اسم صاحب الصيدلية <span className="text-red-400">*</span>
              </label>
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

            <div className="md:col-span-2">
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

            <div className="md:col-span-2">
              <label className={labelClass}>العنوان</label>
              <input
                type="text"
                value={form.owner_address}
                onChange={(e) => setField('owner_address', e.target.value)}
                className={inputClass}
                placeholder="العنوان (اختياري)"
              />
            </div>

            <div className="md:col-span-2">
              <label className={labelClass}>نسخ عنوان من قائمة المنشآت (اختياري)</label>
              <AutoCompleteInput
                value={establishmentSearch}
                onChange={setEstablishmentSearch}
                onSearch={(q) => getEstablishments(q, true, branchFilter, { limit: 400 })}
                onSelect={(est) => {
                  setField('owner_address', est?.address || '')
                  setEstablishmentSearch('')
                }}
                displayField="establishment_name"
                subField="address"
                placeholder="ابحث باسم المنشأة لملء عنوان الصاحب"
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>
                رقم الهاتف <span className="text-red-400">*</span>
              </label>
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
              <label className={labelClass}>المحافظة (اختياري)</label>
              <select
                value={form.owner_governorate}
                onChange={(e) => setField('owner_governorate', e.target.value)}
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

            <div>
              <label className={labelClass}>
                رقم قيد النقابة العامة <span className="text-slate-400 text-xs">(اختياري)</span>
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={form.owner_general_syndicate_number}
                onChange={(e) => setField('owner_general_syndicate_number', e.target.value.replace(/\D/g, ''))}
                className={`${inputClass} ${errors.owner_general_syndicate_number ? 'border-red-500' : ''}`}
                placeholder="أرقام فقط"
              />
              {errors.owner_general_syndicate_number && (
                <p className="text-red-400 text-xs mt-1">{errors.owner_general_syndicate_number}</p>
              )}
            </div>

            <div>
              <label className={labelClass}>
                رقم ترخيص مزاولة المهنة <span className="text-slate-400 text-xs">(اختياري)</span>
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={form.owner_professional_license_number}
                onChange={(e) => setField('owner_professional_license_number', e.target.value.replace(/\D/g, ''))}
                className={`${inputClass} ${errors.owner_professional_license_number ? 'border-red-500' : ''}`}
                placeholder="أرقام فقط"
              />
              {errors.owner_professional_license_number && (
                <p className="text-red-400 text-xs mt-1">{errors.owner_professional_license_number}</p>
              )}
            </div>

            <div className="md:col-span-2">
              <label className={labelClass}>التاريخ الذي يُحتاج فيه المدير</label>
              <input
                type="date"
                value={form.manager_needed_date}
                onChange={(e) => setField('manager_needed_date', e.target.value)}
                className={inputClass}
              />
              <p className="text-slate-500 text-xs mt-1">
                يظهر التنبيه من تاريخ التسجيل حتى نهاية هذا اليوم (يمكن حذف التنبيه من قسم التنبيهات)
              </p>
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

        <ManagerRegistrationRequestsList
          branchFilter={branchFilter}
          variant="dark"
          listMode="owner_only"
          onRowSelect={applyRowToForm}
          selectedRequestId={selectedListRequestId}
        />
      </main>
    </div>
  )
}
