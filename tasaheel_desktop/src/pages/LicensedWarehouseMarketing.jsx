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

const initialEstablishmentData = {
  establishment_name: '',
  address: '',
  neighborhood: '',
  status_date: '',
  establishment_status: '',
  owner_name: '',
  license: '',
  location: '',
}

const initialMarketingDataRent = {
  listing_type: 'rent',
  order_class: '',
  warehouse_area: '',
  floors_count: '',
  warehouse_finishing: '',
  facade_width: '',
  warehouse_height: '',
  has_quality_certificate: false,
  street_width: '',
  avg_daily_sales: '',
  required_monthly_rent: '',
  rental_years: '',
  required_insurance: '',
  annual_increase: '',
  has_mezzanine: false,
  has_bathroom: false,
}

const initialMarketingDataSale = {
  listing_type: 'sale',
  order_class: '',
  warehouse_area: '',
  floors_count: '',
  warehouse_finishing: '',
  facade_width: '',
  warehouse_height: '',
  has_quality_certificate: false,
  street_width: '',
  avg_daily_sales: '',
  required_selling_price: '',
  leased_before: false,
  leased_to_chains_before: false,
  notes: '',
  has_mezzanine: false,
  has_bathroom: false,
}

const Input = ({ label, name, value, onChange, type = 'text', placeholder = '', required = false, formatNumber = false, ...rest }) => {
  if (formatNumber) {
    const handleChange = (e) => {
      onChange({ target: { name, value: applyMoneyFieldChange(name, e.target.value) } })
    }
    return (
      <div>
        <label className="block text-sm font-medium text-slate-400 mb-1">{label}{required && <span className="text-red-500 text-xs mr-0.5">*</span>}</label>
        <input
          name={name}
          inputMode="decimal"
          lang="en"
          autoComplete="off"
          value={value ?? ''}
          onChange={handleChange}
          placeholder={placeholder}
          className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
          required={required}
          {...rest}
        />
      </div>
    )
  }
  return (
  <div>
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
}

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

const buildMapsUrl = (address) => {
  const trimmed = (address || '').trim()
  if (!trimmed) return null
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(trimmed)}`
}

const LicensedWarehouseMarketing = () => {
  const navigate = useNavigate()
  const location = useLocation()
  const [savedRecords, setSavedRecords] = useState([])
  const [recordsSearch, setRecordsSearch] = useState('')
  const [branchFilter, setBranchFilter] = useState(null)
  const [selectedRecord, setSelectedRecord] = useState(null)
  const [fetchingRecords, setFetchingRecords] = useState(false)
  const [hasSearched, setHasSearched] = useState(false)
  const [listingType, setListingType] = useState('sale')
  const [clientData, setClientData] = useState(initialClientData)
  const [establishmentData, setEstablishmentData] = useState(initialEstablishmentData)
  const [marketingData, setMarketingData] = useState(initialMarketingDataSale)
  const [mediaVideo, setMediaVideo] = useState(null)
  const [mediaImages, setMediaImages] = useState([null, null, null, null, null, null])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  useFlashSuccess(success)
  const [sortOrder, setSortOrder] = useState('newest_first')
  const messageRef = useRef(null)
  const [clientNotesDraft, setClientNotesDraft] = useState('')
  const [classFilter, setClassFilter] = useState('')
  const [listingTypeFilter, setListingTypeFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')

  const sortedRecords = useMemo(() => {
    const dateKey = (r) => (r.updated_at || r.created_at || '').toString()
    const list = filterMarketingOfferRecords(savedRecords, {
      classFilter,
      listingTypeFilter,
      statusFilter,
    })
    const sorted = [...list].sort((a, b) => dateKey(b).localeCompare(dateKey(a)))
    return sortOrder === 'oldest_first' ? sorted.reverse() : sorted
  }, [savedRecords, sortOrder, classFilter, listingTypeFilter, statusFilter])

  const fetchSavedRecords = async (search) => {
    const q = (search !== undefined ? search : recordsSearch).trim()
    try {
      setFetchingRecords(true)
      setHasSearched(true)
      const result = await dataApi.getLicensedWarehouseMarketings(q, branchFilter)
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
      dataApi.getLicensedWarehouseMarketingById(openId).then((r) => {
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
      setEstablishmentData({ ...initialEstablishmentData, ...(selectedRecord.establishment_data || {}) })
      const md = selectedRecord.marketing_data || {}
      const type = md.listing_type || 'sale'
      setListingType(type)
      const initial = type === 'rent' ? initialMarketingDataRent : initialMarketingDataSale
      setMarketingData(formatMoneyFieldsInObject({
        ...initial,
        ...md,
        order_class: normalizeOrderClass(md.order_class || md.class || cd.offer_category),
      }))
    }
  }, [selectedRecord])

  const handleClientChange = (e) => {
    const { name, value } = e.target
    setClientData((prev) => ({ ...prev, [name]: value }))
  }

  const handleEstablishmentChange = (e) => {
    const { name, value } = e.target
    setEstablishmentData((prev) => ({ ...prev, [name]: value }))
  }

  const handleMarketingChange = (e) => {
    const { name, value, type, checked } = e.target
    setMarketingData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }))
  }

  const clearForm = () => {
    setSelectedRecord(null)
    setClientData(initialClientData)
    setClientNotesDraft('')
    setEstablishmentData(initialEstablishmentData)
    const initial = listingType === 'rent' ? initialMarketingDataRent : initialMarketingDataSale
    setMarketingData(initial)
    setError('')
    setSuccess('')
  }

  const switchListingType = (type) => {
    if (type === listingType) return
    setSelectedRecord(null)
    setSavedRecords([])
    setHasSearched(false)
    setRecordsSearch('')
    setListingType(type)
    setClientNotesDraft('')
    setMarketingData(type === 'rent' ? initialMarketingDataRent : initialMarketingDataSale)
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
      const res = await dataApi.updateLicensedWarehouseMarketing(selectedRecord.id, { client_data: next })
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
        customer_id: null,
        establishment_id: null,
        client_data: formatMoneyFieldsInObject({
          ...workingClient,
          registration_date: workingClient.registration_date || (!selectedRecord?.id ? new Date().toISOString().split('T')[0] : ''),
          is_done: !!workingClient.is_done,
          offer_category: normalizeOrderClass(marketingData.order_class),
        }),
        establishment_data: establishmentData,
        marketing_data: formatMoneyFieldsInObject({
          ...marketingData,
          listing_type: listingType,
          order_class: normalizeOrderClass(marketingData.order_class),
        }),
        price: 0,
        paid_amount: 0,
        media_json: { video: mediaVideo?.name || null, images: mediaImages.filter(Boolean).map((f) => f?.name).filter(Boolean) },
      }
      // تسجيل العميل والمنشأة تلقائياً في قوائم العملاء والمنشآت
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
      if ((establishmentData.establishment_name || '').trim()) {
        await ensureEstablishmentExists({
          name: establishmentData.establishment_name,
          address: establishmentData.address,
          neighborhood: establishmentData.neighborhood,
          status: establishmentData.establishment_status,
          ownerName: establishmentData.owner_name,
          licenseNumber: establishmentData.license,
          establishmentType: 'مخزن',
          branchFilter,
        })
      }
      if (selectedRecord?.id) {
        const res = await dataApi.updateLicensedWarehouseMarketing(selectedRecord.id, payload)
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
        const res = await dataApi.createLicensedWarehouseMarketing(payload)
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
              <h1 className="text-xl font-bold text-white">نموذج تسويق مخزن مرخص</h1>
              <p className="text-slate-400 text-sm">جميع البيانات في صفحة واحدة — حفظ واحد</p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => switchListingType('sale')}
                className={`px-4 py-2 rounded-xl font-medium transition-all ${listingType === 'sale' ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-400 hover:bg-slate-600/50'}`}
              >
                للبيع
              </button>
              <button
                type="button"
                onClick={() => switchListingType('rent')}
                className={`px-4 py-2 rounded-xl font-medium transition-all ${listingType === 'rent' ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-400 hover:bg-slate-600/50'}`}
              >
                للإيجار
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto p-6">
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
          <div className="lg:col-span-1 space-y-4">
            <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-4 overflow-hidden">
              <h3 className="text-sm font-bold text-slate-300 mb-2">السجلات المحفوظة</h3>
              <div className="mb-2">
                <BranchFilter value={branchFilter} onChange={setBranchFilter} />
              </div>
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
              <MarketingRecordsSidebarFilters
                variant="offers-warehouse"
                classFilter={classFilter}
                onClassFilterChange={setClassFilter}
                listingTypeFilter={listingTypeFilter}
                onListingTypeFilterChange={setListingTypeFilter}
                statusFilter={statusFilter}
                onStatusFilterChange={setStatusFilter}
                onClear={() => {
                  setClassFilter('')
                  setListingTypeFilter('')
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
                      {r.client_data?.client_name || r.establishment_data?.establishment_name || r.id?.slice(0, 8)}
                      <span className="text-slate-500 text-xs mr-1">
                        {r.marketing_data?.listing_type === 'rent' ? '(إيجار)' : '(بيع)'}
                      </span>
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

                {/* ٢ بيانات المنشأة */}
                <div>
                  <h2 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
                    <span className="w-1 h-6 rounded-full bg-cyan-500" />
                    ٢ — بيانات المنشأة
                  </h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <AutoCompleteInput
                      label="اسم المنشأة"
                      name="establishment_name"
                      value={establishmentData.establishment_name}
                      onChange={(val) => setEstablishmentData((p) => ({ ...p, establishment_name: val }))}
                      onSearch={(q) => dataApi.getEstablishments(q, true)}
                      onSelect={(e) => setEstablishmentData((p) => ({ ...p, establishment_name: e.establishment_name || '', address: e.address || '', neighborhood: e.neighborhood || '', establishment_status: e.establishment_status || '', owner_name: e.license_holder || '', license: e.license_number || '', location: e.location || '' }))}
                      displayField="establishment_name"
                      subField="address"
                    />
                    <div>
                      <Input label="العنوان" name="address" value={establishmentData.address} onChange={handleEstablishmentChange} />
                      {buildMapsUrl(establishmentData.address) && (
                        <div className="mt-1">
                          <a
                            href={buildMapsUrl(establishmentData.address)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-cyan-400 hover:text-cyan-300 underline"
                          >
                            فتح على خرائط جوجل
                          </a>
                        </div>
                      )}
                    </div>
                    <NeighborhoodSelect name="neighborhood" value={establishmentData.neighborhood} onChange={handleEstablishmentChange} />
                    <Input label="تاريخ الحالة" name="status_date" type="date" value={establishmentData.status_date} onChange={handleEstablishmentChange} />
                    <Input label="حالة المنشأة" name="establishment_status" value={establishmentData.establishment_status} onChange={handleEstablishmentChange} />
                    <Input label="اسم الصاحب" name="owner_name" value={establishmentData.owner_name} onChange={handleEstablishmentChange} />
                    <Input label="الترخيص" name="license" value={establishmentData.license} onChange={handleEstablishmentChange} />
                    <Input label="لوكيشن" name="location" value={establishmentData.location} onChange={handleEstablishmentChange} />
                  </div>
                </div>

                {/* ٣ بيانات التسويق */}
                <div>
                  <h2 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
                    <span className="w-1 h-6 rounded-full bg-cyan-500" />
                    ٣ — بيانات التسويق {listingType === 'sale' ? '(للبيع)' : '(للإيجار)'}
                  </h2>
                  <div className="mb-4 max-w-xs">
                    <OrderClassSelect
                      value={marketingData.order_class}
                      onChange={(v) => setMarketingData((p) => ({ ...p, order_class: v }))}
                    />
                  </div>
                  {listingType === 'rent' ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <Input label="مساحة المخزن" name="warehouse_area" value={marketingData.warehouse_area} onChange={handleMarketingChange} />
                      <Input label="عدد الأدوار" name="floors_count" value={marketingData.floors_count} onChange={handleMarketingChange} />
                      <Input label="تشطيب المخزن" name="warehouse_finishing" value={marketingData.warehouse_finishing} onChange={handleMarketingChange} />
                      <Input label="عرض واجهة المخزن" name="facade_width" value={marketingData.facade_width} onChange={handleMarketingChange} />
                      <Input label="ارتفاع المخزن" name="warehouse_height" value={marketingData.warehouse_height} onChange={handleMarketingChange} />
                      <Checkbox label="حاصل على شهادة جودة؟" name="has_quality_certificate" checked={marketingData.has_quality_certificate} onChange={handleMarketingChange} />
                      <Input label="عرض الشارع" name="street_width" value={marketingData.street_width} onChange={handleMarketingChange} />
                      <Input label="متوسط مبيعات يومية" name="avg_daily_sales" formatNumber value={marketingData.avg_daily_sales} onChange={handleMarketingChange} />
                      <Input label="الإيجار الشهري المطلوب" name="required_monthly_rent" formatNumber value={marketingData.required_monthly_rent} onChange={handleMarketingChange} />
                      <Input label="عدد سنوات الإيجار" name="rental_years" value={marketingData.rental_years} onChange={handleMarketingChange} />
                      <Input label="التأمين المطلوب" name="required_insurance" value={marketingData.required_insurance} onChange={handleMarketingChange} />
                      <Input label="الزيادة السنوية" name="annual_increase" value={marketingData.annual_increase} onChange={handleMarketingChange} />
                      <Checkbox label="سندرة" name="has_mezzanine" checked={marketingData.has_mezzanine} onChange={handleMarketingChange} />
                      <Checkbox label="حمام" name="has_bathroom" checked={marketingData.has_bathroom} onChange={handleMarketingChange} />
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <Input label="مساحة المخزن" name="warehouse_area" value={marketingData.warehouse_area} onChange={handleMarketingChange} />
                      <Input label="عدد الأدوار" name="floors_count" value={marketingData.floors_count} onChange={handleMarketingChange} />
                      <Input label="تشطيب المخزن" name="warehouse_finishing" value={marketingData.warehouse_finishing} onChange={handleMarketingChange} />
                      <Input label="عرض واجهة المخزن" name="facade_width" value={marketingData.facade_width} onChange={handleMarketingChange} />
                      <Input label="ارتفاع المخزن" name="warehouse_height" value={marketingData.warehouse_height} onChange={handleMarketingChange} />
                      <Checkbox label="حاصل على شهادة جودة؟" name="has_quality_certificate" checked={marketingData.has_quality_certificate} onChange={handleMarketingChange} />
                      <Input label="عرض الشارع" name="street_width" value={marketingData.street_width} onChange={handleMarketingChange} />
                      <Input label="متوسط مبيعات يومية" name="avg_daily_sales" formatNumber value={marketingData.avg_daily_sales} onChange={handleMarketingChange} />
                      <Input label="المبلغ المطلوب للبيع" name="required_selling_price" formatNumber value={marketingData.required_selling_price} onChange={handleMarketingChange} />
                      <p className="text-slate-400 text-sm mb-2">هل تم إيجاره من قبل؟</p>
                      <Checkbox label="تم إيجاره من قبل" name="leased_before" checked={marketingData.leased_before} onChange={handleMarketingChange} />
                      <Checkbox label="تم إيجاره لسلاسل من قبل" name="leased_to_chains_before" checked={marketingData.leased_to_chains_before} onChange={handleMarketingChange} />
                      <div className="md:col-span-2">
                        <Input label="ملاحظات" name="notes" value={marketingData.notes} onChange={handleMarketingChange} />
                      </div>
                      <Checkbox label="سندرة" name="has_mezzanine" checked={marketingData.has_mezzanine} onChange={handleMarketingChange} />
                      <Checkbox label="حمام" name="has_bathroom" checked={marketingData.has_bathroom} onChange={handleMarketingChange} />
                    </div>
                  )}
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

export default LicensedWarehouseMarketing
