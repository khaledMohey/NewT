import { useState, useEffect, useRef, useMemo } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import * as dataApi from '../api/dataApi'
import { ensureCustomerExists, ensureEstablishmentExists } from '../utils/ensureCustomerAndEstablishment'
import AutoCompleteInput from '../components/AutoCompleteInput'
import LogoImg from '../components/LogoImg'
import BranchFilter from '../components/BranchFilter'
import { useFlashSuccess } from '../contexts/ToastContext'
import NeighborhoodSelect from '../components/NeighborhoodSelect'
import ReceiptNumberField from '../components/ReceiptNumberField'
import { validateReceiptNumber } from '../utils/receiptNumber'
import WhatsAppSendButton from '../components/WhatsAppSendButton'
import {
  migrateLegacyNotes,
  mergeDraftIntoStoredNotes,
  removeNoteFromObject,
  getNoteAuthorFromWindow,
} from '../utils/timestampedNotes'
import TimestampedNotesBlock from '../components/TimestampedNotesBlock'
import OrderClassSelect from '../components/OrderClassSelect'
import MarketingRecordsSidebarFilters from '../components/MarketingRecordsSidebarFilters'
import { filterMarketingOfferRecords, getRecordOrderClass, normalizeOrderClass } from '../utils/orderClass'
import { applyMoneyFieldChange, formatMoneyFieldsInObject } from '../utils/numberFormat'

const initialClientData = {
  client_name: '',
  client_job: '',
  client_address: '',
  client_email: '',
  national_id: '',
  client_phone: '',
  requested_amount: '',
  order_status: '',
  client_role: '',
  tasaheel: '',
  notes: '',
  notes_log: [],
  registration_date: '',
  is_done: false,
  receipt_number: '',
}

const initialPharmacistData = {
  owner_name: '',
  owner_address: '',
  owner_national_id: '',
  general_registration_number: '',
  professional_license: '',
  mobile: '',
  email: '',
  tasaheel: '',
}

const initialMarketingData = {
  order_class: '',
  address: '',
  shop_area: '',
  shop_finishing: '',
  offer_type: '',
  rent_details: '',
  required_selling_price: '',
  main_or_secondary_street: '',
  floors_count: '',
  avg_sales_nearest_pharmacy: '',
  facade_width: '',
  neighborhood: '',
  shop_height: '',
  area_level: '',
  location: '',
}

const Input = ({ label, name, value, onChange, type = 'text', placeholder = '', required = false, formatNumber = false, ...rest }) => {
  if (formatNumber) {
    const handleChange = (e) => {
      onChange({ target: { name, value: applyMoneyFieldChange(name, e.target.value) } })
    }
    return (
      <div>
        <label className="block text-sm font-medium text-slate-400 mb-1">{label}{required && <span className="text-red-500 text-xs mr-0.5">*</span>}</label>
        <input name={name} inputMode="decimal" lang="en" autoComplete="off" value={value ?? ''} onChange={handleChange} placeholder={placeholder} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500" required={required} {...rest} />
      </div>
    )
  }
  return (
  <div>
    <label className="block text-sm font-medium text-slate-400 mb-1">{label}{required && <span className="text-red-500 text-xs mr-0.5">*</span>}</label>
    <input name={name} value={value ?? ''} onChange={onChange} type={type} placeholder={placeholder} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500" required={required} {...rest} />
  </div>
  )
}

const buildMapsUrl = (address) => {
  const trimmed = (address || '').trim()
  if (!trimmed) return null
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(trimmed)}`
}

const PreliminaryInspectionSale = () => {
  const navigate = useNavigate()
  const location = useLocation()
  const [savedRecords, setSavedRecords] = useState([])
  const [recordsSearch, setRecordsSearch] = useState('')
  const [branchFilter, setBranchFilter] = useState(null)
  const [selectedRecord, setSelectedRecord] = useState(null)
  const [fetchingRecords, setFetchingRecords] = useState(false)
  const [hasSearched, setHasSearched] = useState(false)
  const [clientData, setClientData] = useState(initialClientData)
  const [pharmacistData, setPharmacistData] = useState(initialPharmacistData)
  const [marketingData, setMarketingData] = useState(initialMarketingData)
  const [mediaVideo, setMediaVideo] = useState(null)
  const [mediaImages, setMediaImages] = useState([null, null, null, null, null, null])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  useFlashSuccess(success)
  const messageRef = useRef(null)
  const [sortOrder, setSortOrder] = useState('newest_first')
  const [clientNotesDraft, setClientNotesDraft] = useState('')
  const [classFilter, setClassFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')

  const sortedRecords = useMemo(() => {
    const dateKey = (r) => (r.updated_at || r.created_at || '').toString()
    const list = filterMarketingOfferRecords(savedRecords, { classFilter, statusFilter })
    const sorted = [...list].sort((a, b) => dateKey(b).localeCompare(dateKey(a)))
    return sortOrder === 'oldest_first' ? sorted.reverse() : sorted
  }, [savedRecords, sortOrder, classFilter, statusFilter])

  const fetchSavedRecords = async (search) => {
    const q = (search !== undefined ? search : recordsSearch).trim()
    try {
      setFetchingRecords(true)
      setHasSearched(true)
      const result = await dataApi.getPreliminaryInspections(q, branchFilter)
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
    const openId = location.state?.openId
    if (openId && openId !== selectedRecord?.id) {
      dataApi.getPreliminaryInspectionById(openId).then((r) => {
        if (r) setSelectedRecord(r)
      })
      if (window.history.replaceState) window.history.replaceState({}, '', location.pathname)
    }
  }, [location.state?.openId])

  useEffect(() => {
    if (selectedRecord) {
      const cd = selectedRecord.client_data || {}
      const merged = migrateLegacyNotes(
        formatMoneyFieldsInObject({ ...initialClientData, ...cd }),
        'notes',
        'notes_log',
        selectedRecord.updated_at || selectedRecord.created_at
      )
      setClientData({
        ...merged,
        registration_date: cd.registration_date || (selectedRecord.created_at ? selectedRecord.created_at.toString().split('T')[0] : ''),
        is_done: !!cd.is_done,
      })
      setClientNotesDraft('')
      setPharmacistData({ ...initialPharmacistData, ...(selectedRecord.pharmacist_data || {}) })
      const md = selectedRecord.marketing_data || {}
      setMarketingData(formatMoneyFieldsInObject({
        ...initialMarketingData,
        ...md,
        order_class: normalizeOrderClass(md.order_class || md.class || cd.offer_category),
      }))
    }
  }, [selectedRecord])

  const handleClientChange = (e) => {
    const { name, value } = e.target
    setClientData((prev) => ({ ...prev, [name]: value }))
  }

  const handlePharmacistChange = (e) => {
    const { name, value } = e.target
    setPharmacistData((prev) => ({ ...prev, [name]: value }))
  }

  const handleMarketingChange = (e) => {
    const { name, value } = e.target
    setMarketingData((prev) => ({ ...prev, [name]: value }))
  }

  const clearForm = () => {
    setSelectedRecord(null)
    setClientData(initialClientData)
    setClientNotesDraft('')
    setPharmacistData(initialPharmacistData)
    setMarketingData(initialMarketingData)
    setMediaVideo(null)
    setMediaImages([null, null, null, null, null, null])
    setError('')
    setSuccess('')
  }

  const handleBack = () => {
    clearForm()
    setSavedRecords([])
    setHasSearched(false)
    setRecordsSearch('')
    navigate('/marketing-offers')
  }

  const handleClientNoteRemove = async (noteId) => {
    const next = removeNoteFromObject(clientData, 'notes', 'notes_log', noteId)
    setClientData(next)
    if (!selectedRecord?.id) return
    setLoading(true)
    setError('')
    setSuccess('')
    try {
      const res = await dataApi.updatePreliminaryInspection(selectedRecord.id, { client_data: next })
      if (res?.success !== false) {
        setSuccess('تم حذف الملاحظة')
        fetchSavedRecords(recordsSearch)
      } else {
        setError(res?.error || 'فشل حفظ حذف الملاحظة')
      }
    } catch (err) {
      setError(err?.message || 'فشل حفظ حذف الملاحظة')
    } finally {
      setLoading(false)
    }
  }

  const handleSave = async (e) => {
    e.preventDefault()
    setError('')
    setSuccess('')
    const receiptErr = validateReceiptNumber(clientData.receipt_number)
    if (receiptErr) { setError(receiptErr); return }
    setLoading(true)
    try {
      const author = getNoteAuthorFromWindow()
      const workingClient = mergeDraftIntoStoredNotes(clientData, 'notes', 'notes_log', clientNotesDraft, { by: author })
      const payload = {
        id: selectedRecord?.id,
        client_data: formatMoneyFieldsInObject({
          ...workingClient,
          registration_date: workingClient.registration_date || (!selectedRecord?.id ? new Date().toISOString().split('T')[0] : ''),
          is_done: !!workingClient.is_done,
          offer_category: normalizeOrderClass(marketingData.order_class),
        }),
        pharmacist_data: pharmacistData,
        marketing_data: formatMoneyFieldsInObject({
          ...marketingData,
          order_class: normalizeOrderClass(marketingData.order_class),
        }),
        price: 0,
        paid_amount: 0,
        media_json: { video: mediaVideo?.name || null, images: mediaImages.filter(Boolean).map((f) => f?.name).filter(Boolean) },
      }
      // تسجيل العميل وصاحب المعاينة تلقائياً في قائمة العملاء
      if ((workingClient.client_name || '').trim()) {
        await ensureCustomerExists({
          name: workingClient.client_name,
          phone: workingClient.client_phone,
          address: workingClient.client_address,
          nationalId: workingClient.national_id,
          email: workingClient.client_email,
          job: workingClient.client_job,
          clientClassification: workingClient.client_role,
          branchFilter,
        })
      }
      if ((pharmacistData.owner_name || '').trim()) {
        await ensureCustomerExists({
          name: pharmacistData.owner_name,
          phone: pharmacistData.mobile,
          address: pharmacistData.owner_address,
          nationalId: pharmacistData.owner_national_id,
          email: pharmacistData.email,
          job: '',
          clientClassification: '',
          branchFilter,
        })
      }
      // تسجيل المنشأة (بيانات التسويق) باسم صاحب المعاينة تلقائياً في قائمة المنشآت
      if ((pharmacistData.owner_name || '').trim()) {
        await ensureEstablishmentExists({
          name: pharmacistData.owner_name,
          address: marketingData.address,
          neighborhood: marketingData.neighborhood,
          status: '',
          ownerName: pharmacistData.owner_name,
          licenseNumber: pharmacistData.professional_license || '',
          establishmentType: 'صيدلية',
          branchFilter,
          location: marketingData.location || marketingData.address,
        })
      }
      if (selectedRecord?.id) {
        const res = await dataApi.updatePreliminaryInspection(selectedRecord.id, payload)
        if (res?.success) {
          setError('')
          setSuccess('تم تحديث البيانات بنجاح')
          setClientData(workingClient)
          setClientNotesDraft('')
          fetchSavedRecords(recordsSearch)
          messageRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
        } else {
          setSuccess('')
          setError(res?.error || 'فشل في التحديث')
          messageRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
        }
      } else {
        const res = await dataApi.createPreliminaryInspection(payload)
        if (res?.success) {
          setError('')
          setSuccess('تم الحفظ بنجاح — تمت إضافة السجل إلى القائمة')
          setClientData(workingClient)
          setClientNotesDraft('')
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

  const handleVideoChange = (e) => {
    const file = e.target.files?.[0]
    if (file) setMediaVideo(file)
  }

  const handleImageChange = (index, e) => {
    const file = e.target.files?.[0]
    if (file) {
      setMediaImages((prev) => {
        const next = [...prev]
        next[index] = file
        return next
      })
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900">
      <div className="bg-blue-900/80 border-b border-white/10 py-4 px-6">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-4">
            <button type="button" data-app-route="/marketing-offers" onClick={handleBack} className="p-2 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 text-white">
              ← رجوع
            </button>
            <LogoImg className="h-12 w-auto object-contain" alt="تساهيل" />
            <div>
              <h1 className="text-xl font-bold text-white">نموذج تسويق بيع معاينة أولي</h1>
              <p className="text-slate-400 text-sm">جميع البيانات في صفحة واحدة — حفظ واحد</p>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto p-6">
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
          {/* Left - بحث السجلات */}
          <div className="lg:col-span-1 space-y-4">
            <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-4 overflow-hidden">
              <h3 className="text-sm font-bold text-slate-300 mb-2">السجلات المحفوظة</h3>
              <div className="mb-2">
                <BranchFilter value={branchFilter} onChange={setBranchFilter} />
              </div>
              <p className="text-slate-500 text-xs mb-2">ابحث بالاسم، التليفون، الرقم القومي</p>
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
              <MarketingRecordsSidebarFilters
                classFilter={classFilter}
                onClassFilterChange={setClassFilter}
                statusFilter={statusFilter}
                onStatusFilterChange={setStatusFilter}
                onClear={() => {
                  setClassFilter('')
                  setStatusFilter('')
                }}
              />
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
                      {r.client_data?.client_name || r.pharmacist_data?.owner_name || r.id?.slice(0, 8)}
                      {getRecordOrderClass(r) ? (
                        <span className="text-amber-300/90 text-xs mr-1"> · Class {getRecordOrderClass(r)}</span>
                      ) : null}
                    </div>
                  ))
                )}
              </div>
              <button type="button" onClick={clearForm} className="mt-2 w-full py-2 rounded-xl bg-slate-700/50 hover:bg-slate-600/50 text-slate-300 text-sm">
                تسجيل جديد
              </button>
            </div>
          </div>

          {/* Right - النموذج */}
          <div className="lg:col-span-3">
            <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-6">
              <div ref={messageRef} className="min-h-0" />
              {error && <div className="mb-4 p-4 rounded-xl bg-red-500/30 border-2 border-red-500/50 text-red-100 font-medium">{error}</div>}
              {null}

              <form onSubmit={handleSave} className="space-y-8">
                {/* ١ بيانات العميل */}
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
                      onSearch={(q) => dataApi.getCustomers(q, true, branchFilter)}
                      onSelect={(c) => setClientData((p) => ({ ...p, client_name: c.client_name || '', client_phone: c.phone || '', client_job: c.job || '', client_role: c.client_classification || '' }))}
                      displayField="client_name"
                      subField="phone"
                      customerServiceHistory={{ phone: clientData.client_phone, nationalId: clientData.national_id, branch: branchFilter }}
                      required
                    />
                    <Input label="وظيفة العميل" name="client_job" value={clientData.client_job} onChange={handleClientChange} />
                    <Input label="تليفون العميل" name="client_phone" value={clientData.client_phone} onChange={handleClientChange} required />
                    <Input label="المبلغ المطلوب" name="requested_amount" formatNumber value={clientData.requested_amount} onChange={handleClientChange} placeholder="رقم العميل — لا يظهر في الماليات" />
                    <Input label="حالة الطلب" name="order_status" value={clientData.order_status} onChange={handleClientChange} />
                    <Input label="صفة العميل" name="client_role" value={clientData.client_role} onChange={handleClientChange} />
                    <Input label="تاريخ تسجيل الطلب" name="registration_date" type="date" value={clientData.registration_date || (!selectedRecord?.id ? new Date().toISOString().split('T')[0] : '')} onChange={handleClientChange} />
                    <Input label="تساهيل" name="tasaheel" value={clientData.tasaheel} onChange={handleClientChange} />
                    <div className="md:col-span-2">
                      <TimestampedNotesBlock
                        label="ملاحظات"
                        entries={clientData.notes_log}
                        draftValue={clientNotesDraft}
                        onDraftChange={setClientNotesDraft}
                        onRemoveNote={handleClientNoteRemove}
                        disabled={loading}
                      />
                    </div>
                  </div>
                </div>

                {/* ٢ بيانات الصيدلي */}
                <div>
                  <h2 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
                    <span className="w-1 h-6 rounded-full bg-cyan-500" />
                    ٢ — بيانات الصيدلي
                  </h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <Input label="اسم صاحب المعاينة" name="owner_name" value={pharmacistData.owner_name} onChange={handlePharmacistChange} required />
                    <div>
                      <Input label="عنوان الصاحب" name="owner_address" value={pharmacistData.owner_address} onChange={handlePharmacistChange} />
                      {buildMapsUrl(pharmacistData.owner_address) && (
                        <div className="mt-1">
                          <a
                            href={buildMapsUrl(pharmacistData.owner_address)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-cyan-400 hover:text-cyan-300 underline"
                          >
                            فتح على خرائط جوجل
                          </a>
                        </div>
                      )}
                    </div>
                    <Input label="الرقم القومي للصاحب" name="owner_national_id" value={pharmacistData.owner_national_id} onChange={handlePharmacistChange} />
                    <Input label="رقم القيد العام" name="general_registration_number" value={pharmacistData.general_registration_number} onChange={handlePharmacistChange} />
                    <Input label="ترخيص مزاولة مهنة" name="professional_license" value={pharmacistData.professional_license} onChange={handlePharmacistChange} />
                    <Input label="رقم الموبايل" name="mobile" value={pharmacistData.mobile} onChange={handlePharmacistChange} required />
                    <Input label="البريد الإلكتروني" name="email" type="email" value={pharmacistData.email} onChange={handlePharmacistChange} />
                    <Input label="تساهيل" name="tasaheel" value={pharmacistData.tasaheel} onChange={handlePharmacistChange} />
                  </div>
                </div>

                {/* ٣ بيانات التسويق */}
                <div>
                  <h2 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
                    <span className="w-1 h-6 rounded-full bg-cyan-500" />
                    ٣ — بيانات التسويق
                  </h2>
                  <div className="mb-4 max-w-xs">
                    <OrderClassSelect
                      value={marketingData.order_class}
                      onChange={(v) => setMarketingData((p) => ({ ...p, order_class: v }))}
                    />
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="md:col-span-2">
                      <Input label="العنوان" name="address" value={marketingData.address} onChange={handleMarketingChange} />
                      {buildMapsUrl(marketingData.address) && (
                        <div className="mt-1">
                          <a
                            href={buildMapsUrl(marketingData.address)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-cyan-400 hover:text-cyan-300 underline"
                          >
                            فتح على خرائط جوجل
                          </a>
                        </div>
                      )}
                    </div>
                    <Input label="مساحة المحل" name="shop_area" value={marketingData.shop_area} onChange={handleMarketingChange} />
                    <Input label="تشطيب المحل" name="shop_finishing" value={marketingData.shop_finishing} onChange={handleMarketingChange} />
                    <Input label="نوع العرض" name="offer_type" value={marketingData.offer_type} onChange={handleMarketingChange} />
                    <Input label="تفاصيل الإيجار" name="rent_details" value={marketingData.rent_details} onChange={handleMarketingChange} />
                    <Input label="المبلغ المطلوب للبيع" name="required_selling_price" formatNumber value={marketingData.required_selling_price} onChange={handleMarketingChange} />
                    <Input label="شارع رئيسي أو فرعي؟" name="main_or_secondary_street" value={marketingData.main_or_secondary_street} onChange={handleMarketingChange} />
                    <Input label="عدد الأدوار" name="floors_count" value={marketingData.floors_count} onChange={handleMarketingChange} />
                    <Input label="متوسط مبيعات أقرب صيدلية" name="avg_sales_nearest_pharmacy" value={marketingData.avg_sales_nearest_pharmacy} onChange={handleMarketingChange} />
                    <Input label="عرض واجهة المحل" name="facade_width" value={marketingData.facade_width} onChange={handleMarketingChange} />
                    <NeighborhoodSelect name="neighborhood" value={marketingData.neighborhood} onChange={handleMarketingChange} />
                    <Input label="ارتفاع المحل" name="shop_height" value={marketingData.shop_height} onChange={handleMarketingChange} />
                    <Input label="مستوى المنطقة" name="area_level" value={marketingData.area_level} onChange={handleMarketingChange} />
                    <Input label="لوكيشن" name="location" value={marketingData.location} onChange={handleMarketingChange} />
                  </div>
                </div>

                {/* ٤ وسائط */}
                <div>
                  <h2 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
                    <span className="w-1 h-6 rounded-full bg-cyan-500" />
                    ٤ — وسائط
                  </h2>
                  <div className="space-y-4">
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-2">تحميل فيديو</label>
                      <div className="flex items-center gap-3">
                        <input type="file" accept="video/*" onChange={handleVideoChange} className="hidden" id="video-upload" />
                        <label htmlFor="video-upload" className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white cursor-pointer">
                          تحميل
                        </label>
                        <span className="text-slate-400 text-sm">{mediaVideo ? mediaVideo.name : 'لم يتم اختيار ملف'}</span>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                      {[0, 1, 2, 3, 4, 5].map((i) => (
                        <div key={i}>
                          <label className="block text-sm font-medium text-slate-400 mb-2">تحميل صورة {i + 1}</label>
                          <input type="file" accept="image/*" onChange={(e) => handleImageChange(i, e)} className="hidden" id={`img-${i}`} />
                          <label htmlFor={`img-${i}`} className="block px-3 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white cursor-pointer text-sm text-center">
                            تحميل
                          </label>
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
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold disabled:opacity-50"
                  >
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

export default PreliminaryInspectionSale
