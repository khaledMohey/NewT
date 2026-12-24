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

const initialClientData = {
  client_name: '',
  client_job: '',
  client_address: '',
  client_email: '',
  national_id: '',
  client_phone: '',
  service_price: '',
  amount_paid: '',
  request_status: '',
  client_role: '',
  proposed_service_date: '',
  tasaheel: false,
  notes: '',
  receipt_number: '',
}

const initialStoreData = {
  pharmacy_name: '',
  address: '',
  neighborhood: '',
  neighborhood_2: '',
  location: '',
  location_2: '',
  area: '',
  pharmacy_height: '',
  upload_measurements: false,
  syndicate_approved: false,
  facade_projection: false,
  has_bathroom: false,
  notes: '',
}

const initialOwnerData = {
  pharmacist_name: '',
  pharmacist_address: '',
  national_id: '',
  general_registration_number: '',
  profession_license: '',
  mobile_number: '',
  other_properties: '',
  other_properties_2: '',
  graduation_year: '',
  email: '',
  tasaheel: false,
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
    <input name={name} type="checkbox" checked={!!checked} onChange={onChange} className="rounded border-slate-500 text-cyan-600 focus:ring-cyan-500" />
    <label className="text-sm font-medium text-slate-400">{label}</label>
  </div>
)

const EngineeringDrawingRequest = () => {
  const navigate = useNavigate()
  const [savedRecords, setSavedRecords] = useState([])
  const [recordsSearch, setRecordsSearch] = useState('')
  const [branchFilter, setBranchFilter] = useState(null)
  const [selectedRecord, setSelectedRecord] = useState(null)
  const [fetchingRecords, setFetchingRecords] = useState(false)
  const [hasSearched, setHasSearched] = useState(false)
  const [clientData, setClientData] = useState(initialClientData)
  const [storeData, setStoreData] = useState(initialStoreData)
  const [ownerData, setOwnerData] = useState(initialOwnerData)
  const [mediaVideo, setMediaVideo] = useState(null)
  const [mediaImages, setMediaImages] = useState([null, null, null, null, null, null])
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
      const result = await dataApi.getEngineeringDrawingRequests(q, branchFilter)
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
      setClientData({ ...initialClientData, ...(selectedRecord.client_data || {}) })
      setStoreData({ ...initialStoreData, ...(selectedRecord.store_data || {}) })
      setOwnerData({ ...initialOwnerData, ...(selectedRecord.owner_data || {}) })
    }
  }, [selectedRecord])

  const handleClientChange = (e) => {
    const { name, value, type, checked } = e.target
    setClientData((prev) => ({ ...prev, [name]: type === 'checkbox' ? checked : value }))
  }

  const handleStoreChange = (e) => {
    const { name, value, type, checked } = e.target
    setStoreData((prev) => ({ ...prev, [name]: type === 'checkbox' ? checked : value }))
  }

  const handleOwnerChange = (e) => {
    const { name, value, type, checked } = e.target
    setOwnerData((prev) => ({ ...prev, [name]: type === 'checkbox' ? checked : value }))
  }

  const clearForm = () => {
    setSelectedRecord(null)
    setClientData(initialClientData)
    setStoreData(initialStoreData)
    setOwnerData(initialOwnerData)
    setError('')
    setSuccess('')
  }

  const handleBack = () => {
    clearForm()
    setSavedRecords([])
    setHasSearched(false)
    setRecordsSearch('')
    navigate('/pharmacists')
  }

  const handleSave = async (e) => {
    e.preventDefault()
    setError('')
    setSuccess('')
    const receiptErr = validateReceiptNumber(clientData.receipt_number)
    if (receiptErr) { setError(receiptErr); return }
    setLoading(true)
    try {
      const payload = {
        id: selectedRecord?.id,
        client_data: clientData,
        store_data: storeData,
        owner_data: ownerData,
        price: Number(clientData.service_price || 0),
        paid_amount: Number(clientData.amount_paid || 0),
        media_json: { video: mediaVideo?.name || null, images: mediaImages.filter(Boolean).map((f) => f?.name).filter(Boolean) },
      }
      if (selectedRecord?.id) {
        const res = await dataApi.updateEngineeringDrawingRequest(selectedRecord.id, payload)
        if (res?.success) {
          await dataApi.syncFinanceRequestRecord({ moduleKey: 'engineering_drawing_request', requestId: selectedRecord.id, title: 'رسم هندسي', payload })
          setSuccess('تم تحديث البيانات بنجاح')
          fetchSavedRecords(recordsSearch)
          messageRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
        } else {
          setError(res?.error || 'فشل في التحديث')
        }
      } else {
        const res = await dataApi.createEngineeringDrawingRequest(payload)
        if (res?.success) {
          await dataApi.syncFinanceRequestRecord({ moduleKey: 'engineering_drawing_request', requestId: res.id, title: 'رسم هندسي', payload })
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

  const handleVideoChange = (e) => {
    const file = e.target.files?.[0]
    if (file) setMediaVideo(file)
  }

  const handleImageChange = (index, e) => {
    const file = e.target.files?.[0]
    if (file) setMediaImages((prev) => { const next = [...prev]; next[index] = file; return next })
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900">
      <div className="bg-blue-900/80 border-b border-white/10 py-4 px-6">
        <div className="max-w-7xl mx-auto flex items-center gap-4">
          <button type="button" data-app-route="/pharmacists" onClick={handleBack} className="p-2 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 text-white">
            ← رجوع
          </button>
          <LogoImg className="h-12 w-auto object-contain" alt="تساهيل" />
          <div>
            <h1 className="text-xl font-bold text-white">طلب رسم هندسي جديد</h1>
            <p className="text-slate-400 text-sm">بيانات العميل — بيانات المحل — بيانات الصاحب — وسائط</p>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto p-6">
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
          {/* يسار — بحث */}
          <div className="lg:col-span-1">
            <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-4 overflow-hidden">
              <h3 className="text-sm font-bold text-slate-300 mb-2">السجلات المحفوظة</h3>
              <div className="mb-2"><BranchFilter value={branchFilter} onChange={setBranchFilter} /></div>
              <p className="text-slate-500 text-xs mb-2">ابحث بالاسم، التليفون، الرقم القومي، أو المنشأة</p>
              <div className="flex gap-2 mb-2">
                <input
                  type="text"
                  value={recordsSearch}
                  onChange={(e) => setRecordsSearch(e.target.value)}
                  placeholder="بحث..."
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500 text-sm focus:outline-none focus:border-cyan-500"
                />
                <button type="button" onClick={handleSearch} className="px-3 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm shrink-0">بحث</button>
                <button type="button" onClick={() => fetchSavedRecords('')} className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm shrink-0">عرض الكل</button>
              </div>
              <div className="mb-2">
                <select value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm">
                  <option value="newest_first">من الأحدث للأقدم</option>
                  <option value="oldest_first">من الأقدم للأحدث</option>
                </select>
              </div>
              <div className="max-h-40 overflow-y-auto space-y-1">
                {fetchingRecords ? <p className="text-slate-500 text-sm py-2">جاري التحميل...</p> : !hasSearched ? <p className="text-slate-500 text-sm py-4 text-center">اكتب للبحث أو اضغط عرض الكل</p> : sortedRecords.length === 0 ? <p className="text-slate-500 text-sm py-2">لا توجد نتائج</p> : sortedRecords.map((r) => (
                  <div key={r.id} onClick={() => setSelectedRecord(r)} className={`p-2 rounded-lg cursor-pointer text-sm ${selectedRecord?.id === r.id ? 'bg-cyan-500/20 border border-cyan-500/40' : 'bg-slate-700/30 hover:bg-slate-700/50'}`}>
                    {r.client_data?.client_name || r.store_data?.pharmacy_name || r.owner_data?.pharmacist_name || r.id?.slice(0, 8)}
                  </div>
                ))}
              </div>
              <button type="button" onClick={clearForm} className="mt-2 w-full py-2 rounded-xl bg-slate-700/50 hover:bg-slate-600/50 text-slate-300 text-sm">تسجيل جديد</button>
            </div>
          </div>

          {/* يمين — النموذج */}
          <div className="lg:col-span-3">
            <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-6">
              <div ref={messageRef} />
              {error && <div className="mb-4 p-4 rounded-xl bg-red-500/30 border-2 border-red-500/50 text-red-100 font-medium">{error}</div>}
              {null}

              <form onSubmit={handleSave} className="space-y-8">
                {/* ١ بيانات العميل */}
                <div>
                  <h2 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
                    <span className="w-1 h-6 rounded-full bg-cyan-500" />١ — بيانات العميل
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
                    <Input label="ايميل العميل" name="client_email" type="email" value={clientData.client_email} onChange={handleClientChange} />
                    <Input label="الرقم القومي" name="national_id" value={clientData.national_id} onChange={handleClientChange} />
                    <Input label="تليفون العميل" name="client_phone" value={clientData.client_phone} onChange={handleClientChange} required />
                    <Input label="سعر الخدمة" name="service_price" type="number" step="1" value={clientData.service_price} onChange={handleClientChange} />
                    <Input label="المبلغ المدفوع" name="amount_paid" type="number" step="1" value={clientData.amount_paid} onChange={handleClientChange} />
                    <Input label="حالة الطلب" name="request_status" value={clientData.request_status} onChange={handleClientChange} />
                    <Input label="صفة العميل" name="client_role" value={clientData.client_role} onChange={handleClientChange} />
                    <Input label="الموعد المقترح لتنفيذ الخدمة" name="proposed_service_date" type="date" value={clientData.proposed_service_date} onChange={handleClientChange} />
                    <Checkbox label="تساهيل" name="tasaheel" checked={clientData.tasaheel} onChange={handleClientChange} />
                    <div className="md:col-span-2">
                      <label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات</label>
                      <textarea name="notes" value={clientData.notes} onChange={handleClientChange} rows={3} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500" />
                    </div>
                  </div>
                </div>

                {/* ٢ بيانات المحل */}
                <div>
                  <h2 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
                    <span className="w-1 h-6 rounded-full bg-cyan-500" />٢ — بيانات المحل
                  </h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <AutoCompleteInput
                      label="اسم الصيدلية"
                      name="pharmacy_name"
                      value={storeData.pharmacy_name}
                      onChange={(val) => setStoreData((p) => ({ ...p, pharmacy_name: val }))}
                      onSearch={(q) => dataApi.getEstablishments(q, true)}
                      onSelect={(e) => setStoreData((p) => ({ ...p, pharmacy_name: e.establishment_name || '', address: e.address || '', neighborhood: e.neighborhood || '' }))}
                      displayField="establishment_name"
                      subField="address"
                    />
                    <Input label="العنوان" name="address" value={storeData.address} onChange={handleStoreChange} />
                    <div className="grid grid-cols-2 gap-4">
                      <NeighborhoodSelect name="neighborhood" value={storeData.neighborhood} onChange={handleStoreChange} />
                      <Input label="الحي السكني (تفصيل)" name="neighborhood_2" value={storeData.neighborhood_2} onChange={handleStoreChange} />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <Input label="لوكيشن المحل" name="location" value={storeData.location} onChange={handleStoreChange} />
                      <Input label="لوكيشن (تفصيل)" name="location_2" value={storeData.location_2} onChange={handleStoreChange} />
                    </div>
                    <Input label="المساحة" name="area" value={storeData.area} onChange={handleStoreChange} />
                    <Input label="ارتفاع الصيدلية" name="pharmacy_height" value={storeData.pharmacy_height} onChange={handleStoreChange} />
                    <Checkbox label="رفع المقاسات" name="upload_measurements" checked={storeData.upload_measurements} onChange={handleStoreChange} />
                    <Checkbox label="هل تريد الرسم معتمد من النقابة؟" name="syndicate_approved" checked={storeData.syndicate_approved} onChange={handleStoreChange} />
                    <Checkbox label="هل يوجد بروز بالواجهة؟" name="facade_projection" checked={storeData.facade_projection} onChange={handleStoreChange} />
                    <Checkbox label="هل يوجد حمام بالمحل؟" name="has_bathroom" checked={storeData.has_bathroom} onChange={handleStoreChange} />
                    <div className="md:col-span-2">
                      <label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات</label>
                      <textarea name="notes" value={storeData.notes} onChange={handleStoreChange} rows={3} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500" />
                    </div>
                  </div>
                </div>

                {/* ٣ بيانات الصاحب */}
                <div>
                  <h2 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
                    <span className="w-1 h-6 rounded-full bg-cyan-500" />٣ — بيانات الصاحب
                  </h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <Input label="اسم الصيدلي" name="pharmacist_name" value={ownerData.pharmacist_name} onChange={handleOwnerChange} required />
                    <Input label="عنوان الصيدلي" name="pharmacist_address" value={ownerData.pharmacist_address} onChange={handleOwnerChange} />
                    <Input label="الرقم القومي" name="national_id" value={ownerData.national_id} onChange={handleOwnerChange} />
                    <Input label="رقم القيد العام" name="general_registration_number" value={ownerData.general_registration_number} onChange={handleOwnerChange} />
                    <Input label="ترخيص مزاولة مهنة" name="profession_license" value={ownerData.profession_license} onChange={handleOwnerChange} />
                    <Input label="رقم الموبايل" name="mobile_number" value={ownerData.mobile_number} onChange={handleOwnerChange} required />
                    <div className="grid grid-cols-2 gap-4">
                      <Input label="ملكيات اخرى" name="other_properties" value={ownerData.other_properties} onChange={handleOwnerChange} />
                      <Input label="ملكيات اخرى (تفصيل)" name="other_properties_2" value={ownerData.other_properties_2} onChange={handleOwnerChange} />
                    </div>
                    <Input label="سنة التخرج" name="graduation_year" value={ownerData.graduation_year} onChange={handleOwnerChange} />
                    <Input label="البريد الالكتروني" name="email" type="email" value={ownerData.email} onChange={handleOwnerChange} />
                    <Checkbox label="تساهيل" name="tasaheel" checked={ownerData.tasaheel} onChange={handleOwnerChange} />
                  </div>
                </div>

                {/* ٤ وسائط */}
                <div>
                  <h2 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
                    <span className="w-1 h-6 rounded-full bg-cyan-500" />٤ — وسائط
                  </h2>
                  <div className="space-y-4">
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-2">تحميل فيديو</label>
                      <div className="flex items-center gap-3">
                        <input type="file" accept="video/*" onChange={handleVideoChange} className="hidden" id="video-upload" />
                        <label htmlFor="video-upload" className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white cursor-pointer">تحميل</label>
                        <span className="text-slate-400 text-sm">{mediaVideo ? mediaVideo.name : 'لم يتم اختيار ملف'}</span>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                      {[0, 1, 2, 3, 4, 5].map((i) => (
                        <div key={i}>
                          <label className="block text-sm font-medium text-slate-400 mb-2">تحميل صورة {i + 1}</label>
                          <input type="file" accept="image/*" onChange={(e) => handleImageChange(i, e)} className="hidden" id={`img-${i}`} />
                          <label htmlFor={`img-${i}`} className="block px-3 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white cursor-pointer text-sm text-center">تحميل</label>
                          {mediaImages[i] && <span className="block text-cyan-400 text-xs mt-1 truncate">{mediaImages[i].name}</span>}
                        </div>
                      ))}
                    </div>
                  </div>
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
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default EngineeringDrawingRequest
