import { useState, useEffect, useRef, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import * as dataApi from '../../api/dataApi'
import AutoCompleteInput from '../../components/AutoCompleteInput'
import LogoImg from '../../components/LogoImg'
import BranchFilter from '../../components/BranchFilter'
import { useFlashSuccess } from '../../contexts/ToastContext'
import NeighborhoodSelect from '../../components/NeighborhoodSelect'
import ReceiptNumberField from '../../components/ReceiptNumberField'
import { validateReceiptNumber } from '../../utils/receiptNumber'
import WhatsAppSendButton from '../../components/WhatsAppSendButton'

const REGISTRATION_TYPES = {
  owner: { id: 'owner', title: 'صاحب', label: 'صاحب' },
  permanent_manager: { id: 'permanent_manager', title: 'مدير دائم', label: 'مدير دائم' },
  open_close_manager: { id: 'open_close_manager', title: 'مدير فتح وغلق', label: 'مدير فتح وغلق' },
}

const initialPharmacistData = {
  pharmacist_name: '',
  pharmacist_phone: '',
  national_id: '',
  syndicate_general: '',
  syndicate_branch: '',
  email: '',
  profession_license_number: '',
  address: '',
  neighborhood: '',
  graduation_year: '',
  intruders_committee: false,
  manager_registered_before: false,
  receipt_number: '',
}

const initialRequestData = {
  registration_chains_individuals: '',
  request_status: '',
  required_salary: '',
  service_price: '',
  amount_paid: '',
  notes: '',
}

const initialOwnershipData = {
  establishment_name_owner: '',
  license_number_owner: '',
  address_owner: '',
  status_owner: '',
  tasaheel_client_owner: false,
  establishment_name_manager: '',
  license_number_manager: '',
  address_manager: '',
  status_manager: '',
  tasaheel_client_manager: false,
}

const Input = ({ label, name, value, onChange, type = 'text', placeholder = '', className = '', required = false, ...rest }) => (
  <div className={className}>
    <label className="block text-sm font-medium text-slate-400 mb-1">{label}{required && <span className="text-red-500 text-xs mr-0.5">*</span>}</label>
    <input
      name={name}
      value={value ?? ''}
      onChange={onChange}
      type={type}
      placeholder={placeholder}
      className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
      required={required}
      {...rest}
    />
  </div>
)

const Checkbox = ({ label, name, checked, onChange }) => (
  <div className="flex items-center gap-2">
    <input
      name={name}
      type="checkbox"
      checked={!!checked}
      onChange={onChange}
      className="rounded border-slate-500 text-cyan-600 focus:ring-cyan-500"
    />
    <label className="text-sm font-medium text-slate-400">{label}</label>
  </div>
)

const PharmacistRegistration = ({ pageTitle = 'تسجيل صيدلي', pageSubtitle = 'صاحب — مدير دائم — مدير فتح وغلق' }) => {
  const navigate = useNavigate()
  const [savedRecords, setSavedRecords] = useState([])
  const [recordsSearch, setRecordsSearch] = useState('')
  const [branchFilter, setBranchFilter] = useState(null)
  const [selectedRecord, setSelectedRecord] = useState(null)
  const [fetchingRecords, setFetchingRecords] = useState(false)
  const [hasSearched, setHasSearched] = useState(false)
  const [registrationType, setRegistrationType] = useState('owner')
  const [pharmacistData, setPharmacistData] = useState(initialPharmacistData)
  const [requestData, setRequestData] = useState(initialRequestData)
  const [ownershipData, setOwnershipData] = useState(initialOwnershipData)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  useFlashSuccess(success)
  const messageRef = useRef(null)
  const [sortOrder, setSortOrder] = useState('newest_first')

  const sortedRecords = useMemo(() => {
    const dateKey = (r) => (r.updated_at || r.created_at || '').toString()
    const sorted = [...savedRecords].sort((a, b) => dateKey(b).localeCompare(dateKey(a)))
    return sortOrder === 'oldest_first' ? sorted.reverse() : sorted
  }, [savedRecords, sortOrder])

  const fetchSavedRecords = async (search) => {
    const q = (search !== undefined ? search : recordsSearch).trim()
    try {
      setFetchingRecords(true)
      setHasSearched(true)
      const result = await dataApi.getPharmacistRegistrations(q, branchFilter)
      setSavedRecords(result || [])
    } catch {
      setSavedRecords([])
    } finally {
      setFetchingRecords(false)
    }
  }

  const handleSearch = () => {
    if (!recordsSearch.trim()) {
      setSavedRecords([])
      setHasSearched(true)
      return
    }
    fetchSavedRecords(recordsSearch)
  }

  useEffect(() => {
    setSavedRecords([])
    setHasSearched(false)
  }, [branchFilter])

  useEffect(() => {
    if (selectedRecord) {
      setPharmacistData({ ...initialPharmacistData, ...(selectedRecord.pharmacist_data || {}) })
      setRequestData({ ...initialRequestData, ...(selectedRecord.request_data || {}) })
      setOwnershipData({ ...initialOwnershipData, ...(selectedRecord.ownership_data || {}) })
      setRegistrationType(selectedRecord.registration_type || 'owner')
    }
  }, [selectedRecord])

  const handlePharmacistChange = (e) => {
    const { name, value, type, checked } = e.target
    setPharmacistData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }))
  }

  const handleRequestChange = (e) => {
    const { name, value } = e.target
    setRequestData((prev) => ({ ...prev, [name]: value }))
  }

  const handleOwnershipChange = (e) => {
    const { name, value, type, checked } = e.target
    setOwnershipData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }))
  }

  const clearForm = () => {
    setSelectedRecord(null)
    setPharmacistData(initialPharmacistData)
    setRequestData(initialRequestData)
    setOwnershipData(initialOwnershipData)
    setError('')
    setSuccess('')
  }

  const switchRegistrationType = (type) => {
    if (type === registrationType) return
    setSelectedRecord(null)
    setSavedRecords([])
    setHasSearched(false)
    setRecordsSearch('')
    setPharmacistData(initialPharmacistData)
    setRequestData(initialRequestData)
    setOwnershipData(initialOwnershipData)
    setRegistrationType(type)
  }

  const handleBack = () => {
    setSelectedRecord(null)
    setSavedRecords([])
    setHasSearched(false)
    setRecordsSearch('')
    setPharmacistData(initialPharmacistData)
    setRequestData(initialRequestData)
    setOwnershipData(initialOwnershipData)
    setError('')
    setSuccess('')
    navigate('/pharmacists')
  }

  const handleSave = async (e) => {
    e.preventDefault()
    setError('')
    setSuccess('')
    const receiptErr = validateReceiptNumber(pharmacistData.receipt_number)
    if (receiptErr) { setError(receiptErr); return }
    setLoading(true)
    try {
      const payload = {
        id: selectedRecord?.id,
        registration_type: registrationType,
        pharmacist_data: pharmacistData,
        request_data: requestData,
        ownership_data: ownershipData,
        price: Number(requestData.service_price || 0),
        paid_amount: Number(requestData.amount_paid || 0),
      }
      if (selectedRecord?.id) {
        const res = await dataApi.updatePharmacistRegistration(selectedRecord.id, payload)
        if (res?.success) {
          await dataApi.syncFinanceRequestRecord({ moduleKey: 'pharmacist_registration', requestId: selectedRecord.id, title: 'تسجيل صيدلي', payload })
          setError('')
          setSuccess('تم تحديث البيانات بنجاح')
          fetchSavedRecords(recordsSearch)
          messageRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
        } else {
          setSuccess('')
          setError(res?.error || 'فشل في التحديث')
          messageRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
        }
      } else {
        const res = await dataApi.createPharmacistRegistration(payload)
        if (res?.success) {
          await dataApi.syncFinanceRequestRecord({ moduleKey: 'pharmacist_registration', requestId: res.id, title: 'تسجيل صيدلي', payload })
          setError('')
          setSuccess('تم الحفظ بنجاح — تمت إضافة السجل إلى القائمة')
          setSelectedRecord({ id: res.id })
          fetchSavedRecords(recordsSearch)
          messageRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
        } else {
          setSuccess('')
          setError(res?.error || 'فشل في الحفظ')
          messageRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
        }
      }
    } catch (err) {
      setError(err?.message || 'فشل في الحفظ')
    } finally {
      setLoading(false)
    }
  }

  const getTypeLabel = (t) => REGISTRATION_TYPES[t]?.title || t

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900">
      <div className="bg-blue-900/80 border-b border-white/10 py-4 px-6">
        <div className="max-w-7xl mx-auto flex items-center justify-between flex-wrap gap-4">
          <div className="flex items-center gap-4">
            <button type="button" data-app-route="/pharmacists" onClick={handleBack} className="p-2 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 text-white">
              ← رجوع
            </button>
            <LogoImg className="h-12 w-auto object-contain" alt="تساهيل" />
            <div>
              <h1 className="text-xl font-bold text-white">{pageTitle}</h1>
              <p className="text-slate-400 text-sm">{pageSubtitle}</p>
            </div>
            <div className="flex gap-2 flex-wrap">
              {Object.values(REGISTRATION_TYPES).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => switchRegistrationType(t.id)}
                  className={`px-4 py-2 rounded-xl font-medium transition-all ${registrationType === t.id ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-400 hover:bg-slate-600/50'}`}
                >
                  {t.title}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto p-6">
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
          {/* يسار — بحث السجلات */}
          <div className="lg:col-span-1 space-y-4">
            <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-4 overflow-hidden">
              <h3 className="text-sm font-bold text-slate-300 mb-2">السجلات المحفوظة</h3>
              <div className="mb-2"><BranchFilter value={branchFilter} onChange={setBranchFilter} /></div>
              <p className="text-slate-500 text-xs mb-2">ابحث بالاسم، التليفون، الرقم القومي، أو المنشأة</p>
              <div className="flex gap-2 mb-2 min-w-0 overflow-hidden">
                <input
                  type="text"
                  value={recordsSearch}
                  onChange={(e) => setRecordsSearch(e.target.value)}
                  placeholder="بحث..."
                  className="flex-1 min-w-0 w-0 px-3 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500 text-sm focus:outline-none focus:border-cyan-500"
                />
                <button type="button" onClick={handleSearch} className="px-3 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm shrink-0">
                  بحث
                </button>
                <button type="button" onClick={() => fetchSavedRecords('')} className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm shrink-0">عرض الكل</button>
              </div>
              <div className="mb-2">
                <select value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm">
                  <option value="newest_first">من الأحدث للأقدم</option>
                  <option value="oldest_first">من الأقدم للأحدث</option>
                </select>
              </div>
              <div className="max-h-40 overflow-y-auto space-y-1">
                {fetchingRecords ? (
                  <p className="text-slate-500 text-sm py-2">جاري التحميل...</p>
                ) : !hasSearched ? (
                  <p className="text-slate-500 text-sm py-4 text-center">اكتب للبحث أو اضغط عرض الكل</p>
                ) : sortedRecords.length === 0 ? (
                  <p className="text-slate-500 text-sm py-2">لا توجد نتائج للبحث</p>
                ) : (
                  sortedRecords.map((r) => (
                    <div
                      key={r.id}
                      onClick={() => setSelectedRecord(r)}
                      className={`p-2 rounded-lg cursor-pointer text-sm transition-all ${
                        selectedRecord?.id === r.id ? 'bg-cyan-500/20 border border-cyan-500/40' : 'bg-slate-700/30 hover:bg-slate-700/50 border border-transparent'
                      }`}
                    >
                      {r.pharmacist_data?.pharmacist_name || r.ownership_data?.establishment_name_owner || r.ownership_data?.establishment_name_manager || r.id?.slice(0, 8)}
                      <span className="text-slate-500 text-xs mr-1">({getTypeLabel(r.registration_type)})</span>
                    </div>
                  ))
                )}
              </div>
              <button type="button" onClick={clearForm} className="mt-2 w-full py-2 rounded-xl bg-slate-700/50 hover:bg-slate-600/50 text-slate-300 text-sm">
                تسجيل جديد
              </button>
            </div>
          </div>

          {/* يمين — النموذج الكامل */}
          <div className="lg:col-span-3">
            <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-6">
              <div ref={messageRef} className="min-h-0" />
              {error && <div className="mb-4 p-4 rounded-xl bg-red-500/30 border-2 border-red-500/50 text-red-100 font-medium">{error}</div>}
              {null}

              <form onSubmit={handleSave} className="space-y-8">
                {/* ١ بيانات الصيدلي */}
                <div>
                  <h2 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
                    <span className="w-1 h-6 rounded-full bg-cyan-500" />
                    ١ — بيانات الصيدلي
                  </h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <AutoCompleteInput
                      label="اسم الصيدلي"
                      name="pharmacist_name"
                      value={pharmacistData.pharmacist_name}
                      onChange={(val) => setPharmacistData((p) => ({ ...p, pharmacist_name: val }))}
                      onSearch={(q) => dataApi.getCustomers(q, true)}
                      onSelect={(c) => setPharmacistData((p) => ({ ...p, pharmacist_name: c.client_name || '', pharmacist_phone: c.phone || '', national_id: c.national_id || '', email: c.email || '', address: c.address || '' }))}
                      displayField="client_name"
                      subField="phone"
                      required
                    />
                    <Input label="تليفون الصيدلي" name="pharmacist_phone" value={pharmacistData.pharmacist_phone} onChange={handlePharmacistChange} required />
                    <Input label="رقم قومي" name="national_id" value={pharmacistData.national_id} onChange={handlePharmacistChange} />
                    <div className="md:col-span-2 grid grid-cols-2 gap-4">
                      <Input label="قيد نقابة عامة" name="syndicate_general" value={pharmacistData.syndicate_general} onChange={handlePharmacistChange} />
                      <Input label="قيد فرعي" name="syndicate_branch" value={pharmacistData.syndicate_branch} onChange={handlePharmacistChange} />
                    </div>
                    <Input label="البريد الالكتروني" name="email" type="email" value={pharmacistData.email} onChange={handlePharmacistChange} />
                    <Input label="رقم ترخيص مزاولة مهنة" name="profession_license_number" value={pharmacistData.profession_license_number} onChange={handlePharmacistChange} />
                    <Input label="العنوان" name="address" value={pharmacistData.address} onChange={handlePharmacistChange} />
                    <NeighborhoodSelect name="neighborhood" value={pharmacistData.neighborhood} onChange={handlePharmacistChange} />
                    <Input label="سنة التخرج" name="graduation_year" value={pharmacistData.graduation_year} onChange={handlePharmacistChange} />
                    <Checkbox label="لجنة دخلاء ؟" name="intruders_committee" checked={pharmacistData.intruders_committee} onChange={handlePharmacistChange} />
                    <Checkbox label="سجل مدير من قبل ؟" name="manager_registered_before" checked={pharmacistData.manager_registered_before} onChange={handlePharmacistChange} />
                  </div>
                </div>

                {/* ٢ تفاصيل الطلب */}
                <div>
                  <h2 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
                    <span className="w-1 h-6 rounded-full bg-cyan-500" />
                    ٢ — تفاصيل الطلب
                  </h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <Input label="التسجيل سلاسل / افراد ؟" name="registration_chains_individuals" value={requestData.registration_chains_individuals} onChange={handleRequestChange} />
                    <Input label="حالة الطلب" name="request_status" value={requestData.request_status} onChange={handleRequestChange} />
                    <Input label="الراتب المطلوب" name="required_salary" type="number" step="1" value={requestData.required_salary} onChange={handleRequestChange} />
                    <Input label="سعر الخدمة" name="service_price" type="number" step="1" value={requestData.service_price} onChange={handleRequestChange} />
                    <Input label="المبلغ المدفوع" name="amount_paid" type="number" step="1" value={requestData.amount_paid} onChange={handleRequestChange} />
                    <div className="md:col-span-2">
                      <label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات</label>
                      <textarea name="notes" value={requestData.notes} onChange={handleRequestChange} rows={3} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500" />
                    </div>
                  </div>
                </div>

                {/* ٣ بيان ملكيات */}
                <div>
                  <h2 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
                    <span className="w-1 h-6 rounded-full bg-cyan-500" />
                    ٣ — بيان ملكيات
                  </h2>
                  <div className="space-y-6">
                    <div>
                      <p className="text-slate-400 text-sm font-medium mb-3">المنشأة (صاحب)</p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <AutoCompleteInput
                          label="اسم المنشأة (صاحب)"
                          name="establishment_name_owner"
                          value={ownershipData.establishment_name_owner}
                          onChange={(val) => setOwnershipData((p) => ({ ...p, establishment_name_owner: val }))}
                          onSearch={(q) => dataApi.getEstablishments(q, true)}
                          onSelect={(e) => setOwnershipData((p) => ({ ...p, establishment_name_owner: e.establishment_name || '', address_owner: e.address || '', license_number_owner: e.license_number || '', status_owner: e.establishment_status || '' }))}
                          displayField="establishment_name"
                          subField="address"
                        />
                        <Input label="رقم الترخيص" name="license_number_owner" value={ownershipData.license_number_owner} onChange={handleOwnershipChange} />
                        <Input label="العنوان" name="address_owner" value={ownershipData.address_owner} onChange={handleOwnershipChange} />
                        <Input label="الحالة" name="status_owner" value={ownershipData.status_owner} onChange={handleOwnershipChange} />
                        <Checkbox label="عميل تساهيل" name="tasaheel_client_owner" checked={ownershipData.tasaheel_client_owner} onChange={handleOwnershipChange} />
                      </div>
                    </div>
                    <div>
                      <p className="text-slate-400 text-sm font-medium mb-3">المنشأة (مدير)</p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <AutoCompleteInput
                          label="اسم المنشأة (مدير)"
                          name="establishment_name_manager"
                          value={ownershipData.establishment_name_manager}
                          onChange={(val) => setOwnershipData((p) => ({ ...p, establishment_name_manager: val }))}
                          onSearch={(q) => dataApi.getEstablishments(q, true)}
                          onSelect={(e) => setOwnershipData((p) => ({ ...p, establishment_name_manager: e.establishment_name || '', address_manager: e.address || '', license_number_manager: e.license_number || '', status_manager: e.establishment_status || '' }))}
                          displayField="establishment_name"
                          subField="address"
                        />
                        <Input label="رقم الترخيص" name="license_number_manager" value={ownershipData.license_number_manager} onChange={handleOwnershipChange} />
                        <Input label="العنوان" name="address_manager" value={ownershipData.address_manager} onChange={handleOwnershipChange} />
                        <Input label="الحالة" name="status_manager" value={ownershipData.status_manager} onChange={handleOwnershipChange} />
                        <Checkbox label="عميل تساهيل" name="tasaheel_client_manager" checked={ownershipData.tasaheel_client_manager} onChange={handleOwnershipChange} />
                      </div>
                    </div>
                  </div>
                </div>

                <ReceiptNumberField
                  className="pt-6 border-t border-white/10 md:col-span-2"
                  value={pharmacistData.receipt_number}
                  onChange={(v) => setPharmacistData((p) => ({ ...p, receipt_number: v }))}
                />
                <div className="pt-6 border-t border-white/10 md:col-span-2">
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold disabled:opacity-50"
                  >
                    {loading ? 'جاري الحفظ...' : selectedRecord?.id ? 'تحديث' : 'حفظ'}
                  </button>
                  {selectedRecord?.id ? (
                    <WhatsAppSendButton
                      phone={pharmacistData.pharmacist_phone}
                      filename="customer-request.pdf"
                      label="واتساب ملف الطلب"
                      className="mt-2 w-full py-3 rounded-xl bg-green-600 hover:bg-green-500 text-white font-bold disabled:opacity-50"
                    />
                  ) : null}
                </div>
              </form>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default PharmacistRegistration
