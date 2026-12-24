import { useEffect, useRef, useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import * as dataApi from '../../api/dataApi'
import AutoCompleteInput from '../../components/AutoCompleteInput'
import LogoImg from '../../components/LogoImg'
import BranchFilter from '../../components/BranchFilter'
import { useFlashSuccess } from '../../contexts/ToastContext'
import NeighborhoodSelect from '../../components/NeighborhoodSelect'
import { GOVERNORATES } from '../../config/governorates'
import ReceiptNumberField from '../../components/ReceiptNumberField'
import { validateReceiptNumber } from '../../utils/receiptNumber'
import WhatsAppSendButton from '../../components/WhatsAppSendButton'

const SEARCH_TYPES = [
  { id: 'owner_pharmacist', title: 'صيدلي صاحب' },
  { id: 'permanent_manager', title: 'مدير دائم' },
  { id: 'open_close_manager', title: 'مدير فتح وغلق' },
]

const initialClientData = {
  client_name: '',
  client_job: '',
  client_address: '',
  client_phone: '',
  client_email: '',
  national_id: '',
  tasaheel: false,
  order_status: '',
  client_role: '',
  service_price: '',
  amount_paid: '',
  notes: '',
  receipt_number: '',
}

const initialStoreData = {
  owner_search_reason: '',
  establishment_name: '',
  address: '',
  neighborhood: '',
  neighborhood_2: '',
  governorate: '',
  establishment_status: '',
  owner_name: '',
  license: '',
  license_attempt: false,
  intruders_committee: false,
  commitment_period: '',
  offered_salary: '',
  annual_increase: '',
  last_manager_registration_date: '',
  last_opening_date: '',
  required_registration_date: '',
  location: '',
  operation_status: '',
}

const initialHolderData = {
  holder_name: '',
  holder_address: '',
  holder_national_id: '',
  general_registration_number: '',
  branch_registration_number: '',
  profession_license_number: '',
  mobile_number: '',
  pharmacy_ownerships: '',
  other_ownerships: '',
  assignment_status: '',
  graduation_year: '',
  email: '',
}

const Input = ({ label, name, value, onChange, type = 'text', className = '', required = false, ...rest }) => (
  <div className={className}>
    <label className="block text-sm font-medium text-slate-400 mb-1">{label}{required && <span className="text-red-500 text-xs mr-0.5">*</span>}</label>
    <input
      name={name}
      type={type}
      value={value ?? ''}
      onChange={onChange}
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

const FacilitySearchForm = () => {
  const navigate = useNavigate()
  const [activeType, setActiveType] = useState('owner_pharmacist')
  const [savedRecords, setSavedRecords] = useState([])
  const [recordsSearch, setRecordsSearch] = useState('')
  const [branchFilter, setBranchFilter] = useState(null)
  const [selectedRecord, setSelectedRecord] = useState(null)
  const [fetchingRecords, setFetchingRecords] = useState(false)
  const [hasSearched, setHasSearched] = useState(false)
  const [clientData, setClientData] = useState(initialClientData)
  const [storeData, setStoreData] = useState(initialStoreData)
  const [holderData, setHolderData] = useState(initialHolderData)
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

  const activeTitle = SEARCH_TYPES.find((t) => t.id === activeType)?.title || ''
  const isOwnerType = activeType === 'owner_pharmacist'
  const isPermanentType = activeType === 'permanent_manager'
  const isOpenCloseType = activeType === 'open_close_manager'
  const canEdit = isOwnerType || isPermanentType || isOpenCloseType

  const fetchSavedRecords = async (search) => {
    const q = (search !== undefined ? search : recordsSearch).trim()
    try {
      setFetchingRecords(true)
      setHasSearched(true)
      const result = await dataApi.getFacilitySearchRequests(q, activeType, branchFilter)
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
    setSelectedRecord(null)
    setClientData(initialClientData)
    setStoreData(initialStoreData)
    setHolderData(initialHolderData)
    setError('')
    setSuccess('')
  }, [activeType])

  useEffect(() => {
    setSavedRecords([])
    setHasSearched(false)
  }, [branchFilter])

  useEffect(() => {
    if (selectedRecord) {
      setClientData({ ...initialClientData, ...(selectedRecord.client_data || {}) })
      setStoreData({ ...initialStoreData, ...(selectedRecord.store_data || {}) })
      setHolderData({ ...initialHolderData, ...(selectedRecord.holder_data || {}) })
    }
  }, [selectedRecord])

  const clearForm = () => {
    setSelectedRecord(null)
    setClientData(initialClientData)
    setStoreData(initialStoreData)
    setHolderData(initialHolderData)
    setError('')
    setSuccess('')
  }

  const handleBack = () => {
    clearForm()
    setSavedRecords([])
    setHasSearched(false)
    setRecordsSearch('')
    navigate('/facilities')
  }

  const handleClientChange = (e) => {
    const { name, value, type, checked } = e.target
    setClientData((prev) => ({ ...prev, [name]: type === 'checkbox' ? checked : value }))
  }

  const handleStoreChange = (e) => {
    const { name, value, type, checked } = e.target
    setStoreData((prev) => ({ ...prev, [name]: type === 'checkbox' ? checked : value }))
  }

  const handleHolderChange = (e) => {
    const { name, value, type, checked } = e.target
    setHolderData((prev) => ({ ...prev, [name]: type === 'checkbox' ? checked : value }))
  }

  const handleSave = async (e) => {
    e.preventDefault()
    if (!canEdit) return
    setError('')
    setSuccess('')
    const receiptErr = validateReceiptNumber(clientData.receipt_number)
    if (receiptErr) { setError(receiptErr); return }
    setLoading(true)
    try {
      const payload = {
        id: selectedRecord?.id,
        search_type: activeType,
        client_data: clientData,
        store_data: storeData,
        holder_data: holderData,
        price: Number(clientData.service_price || 0),
        paid_amount: Number(clientData.amount_paid || 0),
      }
      if (selectedRecord?.id) {
        const res = await dataApi.updateFacilitySearchRequest(selectedRecord.id, payload)
        if (res?.success) {
          await dataApi.syncFinanceRequestRecord({ moduleKey: 'facility_search_request', requestId: selectedRecord.id, title: 'البحث عن', payload })
          setSuccess('تم تحديث البيانات بنجاح')
          fetchSavedRecords(recordsSearch)
          messageRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
        } else {
          setError(res?.error || 'فشل في التحديث')
        }
      } else {
        const res = await dataApi.createFacilitySearchRequest(payload)
        if (res?.success) {
          await dataApi.syncFinanceRequestRecord({ moduleKey: 'facility_search_request', requestId: res.id, title: 'البحث عن', payload })
          setSuccess('تم الحفظ بنجاح — تمت إضافة السجل إلى القائمة')
          setSelectedRecord({ id: res.id })
          fetchSavedRecords(recordsSearch)
          messageRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
        } else {
          setError(res?.error || 'فشل في الحفظ')
        }
      }
    } catch (err) {
      setError(err?.message || 'فشل في الحفظ')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900">
      <div className="bg-blue-900/80 border-b border-white/10 py-4 px-6">
        <div className="max-w-7xl mx-auto flex items-center justify-between flex-wrap gap-4">
          <div className="flex items-center gap-4">
            <button type="button" data-app-route="/facilities" onClick={handleBack} className="p-2 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 text-white">
              ← رجوع
            </button>
            <LogoImg className="h-12 w-auto object-contain" alt="تساهيل" />
            <div>
              <h1 className="text-xl font-bold text-white">نموذج البحث عن</h1>
              <p className="text-slate-400 text-sm">اختر النوع ثم ابدأ تعبئة البيانات</p>
            </div>
            <div className="flex gap-2 flex-wrap">
              {SEARCH_TYPES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveType(t.id)}
                  className={`px-4 py-2 rounded-xl font-medium transition-all ${activeType === t.id ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-400 hover:bg-slate-600/50'}`}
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
          <div className="lg:col-span-1">
            <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-4">
              <h3 className="text-sm font-bold text-slate-300 mb-2">السجلات المحفوظة</h3>
              <div className="mb-2"><BranchFilter value={branchFilter} onChange={setBranchFilter} /></div>
              <p className="text-slate-500 text-xs mb-2">ابحث حسب النوع المختار: {activeTitle}</p>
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
                      className={`p-2 rounded-lg cursor-pointer text-sm transition-all ${selectedRecord?.id === r.id ? 'bg-cyan-500/20 border border-cyan-500/40' : 'bg-slate-700/30 hover:bg-slate-700/50 border border-transparent'}`}
                    >
                      {r.client_data?.client_name || r.holder_data?.holder_name || r.id?.slice(0, 8)}
                    </div>
                  ))
                )}
              </div>
              <button type="button" onClick={clearForm} className="mt-2 w-full py-2 rounded-xl bg-slate-700/50 hover:bg-slate-600/50 text-slate-300 text-sm">
                تسجيل جديد
              </button>
            </div>
          </div>

          <div className="lg:col-span-3">
            <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-6">
              <div ref={messageRef} className="min-h-0" />
              {error && <div className="mb-4 p-4 rounded-xl bg-red-500/30 border-2 border-red-500/50 text-red-100 font-medium">{error}</div>}
              {null}

              {!canEdit ? (
                <div className="border border-dashed border-white/10 rounded-xl p-8 text-center text-slate-500">
                  بيانات <span className="text-slate-300">{activeTitle}</span> لسه ما اتبعتتش.
                </div>
              ) : (
                <form onSubmit={handleSave} className="space-y-8">
                  <div>
                    <h2 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
                      <span className="w-1 h-6 rounded-full bg-cyan-500" />
                      ١ — بيانات العميل
                    </h2>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <AutoCompleteInput
                        label="اسم العميل"
                        name="client_name"
                        value={clientData.client_name}
                        onChange={(val) => setClientData((p) => ({ ...p, client_name: val }))}
                        onSearch={(q) => dataApi.getCustomers(q, true)}
                        onSelect={(c) => setClientData((p) => ({ ...p, client_name: c.client_name || '', client_address: c.address || '', national_id: c.national_id || '', client_phone: c.phone || '', client_email: c.email || '', client_job: c.job || '', client_role: c.client_classification || '' }))}
                        displayField="client_name"
                        subField="phone"
                        required
                      />
                      <Input label="وظيفة العميل" name="client_job" value={clientData.client_job} onChange={handleClientChange} />
                      <Input label="عنوان العميل" name="client_address" value={clientData.client_address} onChange={handleClientChange} />
                      <Input label="تليفون العميل" name="client_phone" value={clientData.client_phone} onChange={handleClientChange} required />
                      <Input label="ايميل العميل" name="client_email" value={clientData.client_email} onChange={handleClientChange} />
                      <Input label="الرقم القومي" name="national_id" value={clientData.national_id} onChange={handleClientChange} />
                      <Checkbox label="تساهيل" name="tasaheel" checked={clientData.tasaheel} onChange={handleClientChange} />
                      <Input label="حالة الطلب" name="order_status" value={clientData.order_status} onChange={handleClientChange} />
                      <Input label="صفة العميل" name="client_role" value={clientData.client_role} onChange={handleClientChange} />
                      <Input label="سعر الخدمة" name="service_price" type="number" step="1" min="0" inputMode="numeric" value={clientData.service_price} onChange={handleClientChange} />
                      <Input label="المبلغ المدفوع" name="amount_paid" type="number" step="1" min="0" inputMode="numeric" value={clientData.amount_paid} onChange={handleClientChange} />
                      <div className="md:col-span-2">
                        <label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات</label>
                        <textarea name="notes" value={clientData.notes} onChange={handleClientChange} rows={3} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white focus:outline-none focus:border-cyan-500" />
                      </div>
                    </div>
                  </div>

                  <div>
                    <h2 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
                      <span className="w-1 h-6 rounded-full bg-cyan-500" />
                      ٢ — بيانات الصيدلية
                    </h2>
                    {isOwnerType ? (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <Input label="سبب البحث عن صاحب" name="owner_search_reason" value={storeData.owner_search_reason} onChange={handleStoreChange} />
                        <Input label="العنوان" name="address" value={storeData.address} onChange={handleStoreChange} />
                        <NeighborhoodSelect name="neighborhood" value={storeData.neighborhood} onChange={handleStoreChange} />
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">المحافظة</label>
                          <select name="governorate" value={storeData.governorate || ''} onChange={handleStoreChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white">
                            <option value="">-- اختر المحافظة --</option>
                            {GOVERNORATES.map((g) => (
                              <option key={g} value={g}>{g}</option>
                            ))}
                          </select>
                        </div>
                        <Checkbox label="محاولة ترخيص؟" name="license_attempt" checked={storeData.license_attempt} onChange={handleStoreChange} />
                        <Checkbox label="لجنة دخلاء؟" name="intruders_committee" checked={storeData.intruders_committee} onChange={handleStoreChange} />
                        <Input label="مدة الالتزام" name="commitment_period" value={storeData.commitment_period} onChange={handleStoreChange} />
                        <Input label="الراتب المعروض" name="offered_salary" type="number" step="1" min="0" inputMode="numeric" value={storeData.offered_salary} onChange={handleStoreChange} />
                        <Input label="الزيادة السنوية" name="annual_increase" value={storeData.annual_increase} onChange={handleStoreChange} />
                        <Input label="التشغيل؟" name="operation_status" value={storeData.operation_status} onChange={handleStoreChange} />
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <AutoCompleteInput
                          label="اسم المنشأة"
                          name="establishment_name"
                          value={storeData.establishment_name}
                          onChange={(val) => setStoreData((p) => ({ ...p, establishment_name: val }))}
                          onSearch={(q) => dataApi.getEstablishments(q, true)}
                          onSelect={(e) => setStoreData((p) => ({ ...p, establishment_name: e.establishment_name || '', address: e.address || '', neighborhood: e.neighborhood || '', establishment_status: e.establishment_status || '', owner_name: e.license_holder || '', license: e.license_number || '', location: e.location || '' }))}
                          displayField="establishment_name"
                          subField="address"
                        />
                        <Input label="العنوان" name="address" value={storeData.address} onChange={handleStoreChange} />
                        <div className="grid grid-cols-2 gap-4 md:col-span-2">
                          <NeighborhoodSelect name="neighborhood" value={storeData.neighborhood} onChange={handleStoreChange} />
                          <Input label="الحي السكني (تفصيل)" name="neighborhood_2" value={storeData.neighborhood_2} onChange={handleStoreChange} />
                        </div>
                        <Input label="حالة المنشأة" name="establishment_status" value={storeData.establishment_status} onChange={handleStoreChange} />
                        <Input label="اسم الصاحب" name="owner_name" value={storeData.owner_name} onChange={handleStoreChange} required />
                        <Input label="الترخيص" name="license" value={storeData.license} onChange={handleStoreChange} />
                        <Input label="المرتب المعروض" name="offered_salary" type="number" step="1" min="0" inputMode="numeric" value={storeData.offered_salary} onChange={handleStoreChange} />
                        <Input label="اخر تاريخ تسجيل مدير" name="last_manager_registration_date" type="date" value={storeData.last_manager_registration_date} onChange={handleStoreChange} />
                        <Input label={isOpenCloseType ? 'اخر تاريخ غلق' : 'اخر تاريخ فتح'} name="last_opening_date" type="date" value={storeData.last_opening_date} onChange={handleStoreChange} />
                        <Input label="موعد التسجيل المطلوب" name="required_registration_date" type="date" value={storeData.required_registration_date} onChange={handleStoreChange} />
                        <Input label="لوكيشن" name="location" value={storeData.location} onChange={handleStoreChange} />
                      </div>
                    )}
                  </div>

                  <div>
                    <h2 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
                      <span className="w-1 h-6 rounded-full bg-cyan-500" />
                      ٣ — بيانات {isPermanentType ? 'صاحب الصيدلية' : 'الصيدلي حائز المحل'}
                    </h2>
                    {isOwnerType ? (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <Input label="اسم الصاحب" name="holder_name" value={holderData.holder_name} onChange={handleHolderChange} required />
                        <Input label="عنوان الصاحب" name="holder_address" value={holderData.holder_address} onChange={handleHolderChange} />
                        <Input label="رقم قومي الصاحب" name="holder_national_id" value={holderData.holder_national_id} onChange={handleHolderChange} />
                        <div className="grid grid-cols-2 gap-4 md:col-span-2">
                          <Input label="رقم القيد العام" name="general_registration_number" value={holderData.general_registration_number} onChange={handleHolderChange} />
                          <Input label="رقم القيد الفرعي" name="branch_registration_number" value={holderData.branch_registration_number} onChange={handleHolderChange} />
                        </div>
                        <Input label="ترخيص مزاولة المهنة" name="profession_license_number" value={holderData.profession_license_number} onChange={handleHolderChange} />
                        <Input label="رقم الموبايل" name="mobile_number" value={holderData.mobile_number} onChange={handleHolderChange} />
                        <Input label="ملكيات الصيدلي" name="pharmacy_ownerships" value={holderData.pharmacy_ownerships} onChange={handleHolderChange} />
                        <Input label="الموقف من التكليف" name="assignment_status" value={holderData.assignment_status} onChange={handleHolderChange} />
                        <Input label="سنة التخرج" name="graduation_year" value={holderData.graduation_year} onChange={handleHolderChange} />
                        <Input label="البريد الالكتروني" name="email" type="email" value={holderData.email} onChange={handleHolderChange} />
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <Input label="اسم الصاحب" name="holder_name" value={holderData.holder_name} onChange={handleHolderChange} required />
                        <Input label="عنوان الصاحب" name="holder_address" value={holderData.holder_address} onChange={handleHolderChange} />
                        <Input label="رقم قومي للصاحب" name="holder_national_id" value={holderData.holder_national_id} onChange={handleHolderChange} />
                        <Input label="رقم القيد العام" name="general_registration_number" value={holderData.general_registration_number} onChange={handleHolderChange} />
                        <Input label="رقم القيد الفرعي" name="branch_registration_number" value={holderData.branch_registration_number} onChange={handleHolderChange} />
                        <Input label="رقم الموبايل" name="mobile_number" value={holderData.mobile_number} onChange={handleHolderChange} />
                        <Input label="ملكيات اخرى" name="other_ownerships" value={holderData.other_ownerships} onChange={handleHolderChange} />
                        <Input label="سنة التخرج" name="graduation_year" value={holderData.graduation_year} onChange={handleHolderChange} />
                        <Input label="البريد الالكتروني" name="email" type="email" value={holderData.email} onChange={handleHolderChange} />
                      </div>
                    )}
                  </div>

                  <ReceiptNumberField
                    className="pt-6 border-t border-white/10 md:col-span-2"
                    value={clientData.receipt_number}
                    onChange={(v) => setClientData((p) => ({ ...p, receipt_number: v }))}
                  />
                  <div className="pt-6 border-t border-white/10 md:col-span-2">
                    <button type="submit" disabled={loading} className="w-full py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold disabled:opacity-50">
                      {loading ? 'جاري الحفظ...' : selectedRecord?.id ? 'تحديث' : 'حفظ'}
                    </button>
                    {selectedRecord?.id ? (
                      <WhatsAppSendButton
                        phone={clientData.client_phone}
                        filename="customer-request.pdf"
                        label="واتساب ملف الطلب"
                        className="mt-2 w-full py-3 rounded-xl bg-green-600 hover:bg-green-500 text-white font-bold disabled:opacity-50"
                      />
                    ) : null}
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default FacilitySearchForm
