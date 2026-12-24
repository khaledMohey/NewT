import { useState, useEffect, useRef, useMemo } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import * as dataApi from '../api/dataApi'
import { ensureCustomerExists } from '../utils/ensureCustomerAndEstablishment'
import AutoCompleteInput from '../components/AutoCompleteInput'
import LogoImg from '../components/LogoImg'
import BranchFilter from '../components/BranchFilter'
import { useFlashSuccess } from '../contexts/ToastContext'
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
import ReceiptNumberField from '../components/ReceiptNumberField'
import { validateReceiptNumber } from '../utils/receiptNumber'
import { applyMoneyFieldChange, formatMoneyFieldsInObject } from '../utils/numberFormat'

const FACILITY_TYPES = ['عيادة', 'مركز طبي']

const buildMapsUrl = (address) => {
  const trimmed = (address || '').trim()
  if (!trimmed) return null
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(trimmed)}`
}

const initialClientData = {
  client_name: '',
  client_phone: '',
  client_address: '',
  notes: '',
  notes_log: [],
  registration_date: '',
  is_done: false,
  receipt_number: '',
}

const initialMarketingData = {
  order_class: '',
  facility_type: '', // عيادة أو مركز طبي
  specialty: '',    // للتخصص - يظهر فقط عند مركز طبي
  area: '',
  rooms_count: '',
  requested_amount: '',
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

export default function ClinicMedicalCenterMarketing() {
  const navigate = useNavigate()
  const location = useLocation()
  const [savedRecords, setSavedRecords] = useState([])
  const [recordsSearch, setRecordsSearch] = useState('')
  const [branchFilter, setBranchFilter] = useState(null)
  const [selectedRecord, setSelectedRecord] = useState(null)
  const [fetchingRecords, setFetchingRecords] = useState(false)
  const [hasSearched, setHasSearched] = useState(false)
  const [clientData, setClientData] = useState(initialClientData)
  const [marketingData, setMarketingData] = useState(initialMarketingData)
  const [mediaImages, setMediaImages] = useState([])
  const [mediaVideos, setMediaVideos] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  useFlashSuccess(success)
  const [sortOrder, setSortOrder] = useState('newest_first')
  const [classFilter, setClassFilter] = useState('')
  const [facilityTypeFilter, setFacilityTypeFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const messageRef = useRef(null)
  const imagesInputRef = useRef(null)
  const videosInputRef = useRef(null)
  const [clientNotesDraft, setClientNotesDraft] = useState('')

  const sortedRecords = useMemo(() => {
    const list = filterMarketingOfferRecords(savedRecords, {
      classFilter,
      facilityTypeFilter,
      statusFilter,
    })
    const dateKey = (r) => (r.updated_at || r.created_at || '').toString()
    const sorted = [...list].sort((a, b) => dateKey(b).localeCompare(dateKey(a)))
    return sortOrder === 'oldest_first' ? sorted.reverse() : sorted
  }, [savedRecords, sortOrder, classFilter, facilityTypeFilter, statusFilter])

  const fetchSavedRecords = async (search) => {
    const q = (search !== undefined ? search : recordsSearch).trim()
    try {
      setFetchingRecords(true)
      setHasSearched(true)
      const result = await dataApi.getClinicMedicalCenterMarketings(q, branchFilter)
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
      dataApi.getClinicMedicalCenterMarketingById(openId).then((r) => {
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
      const md = selectedRecord.marketing_data || {}
      setMarketingData(formatMoneyFieldsInObject({
        ...initialMarketingData,
        ...md,
        order_class: normalizeOrderClass(md.order_class || md.class || cd.offer_category),
      }))
      const mj = selectedRecord.media_json || {}
      setMediaImages(Array.isArray(mj.images) ? mj.images : [])
      setMediaVideos(Array.isArray(mj.videos) ? mj.videos : [])
    } else {
      setMediaImages([])
      setMediaVideos([])
    }
  }, [selectedRecord])

  const handleClientChange = (e) => {
    const { name, value } = e.target
    setClientData((prev) => ({ ...prev, [name]: value }))
  }

  const handleMarketingChange = (e) => {
    const { name, value } = e.target
    setMarketingData((prev) => ({ ...prev, [name]: value }))
  }

  const clearForm = () => {
    setSelectedRecord(null)
    setClientData(initialClientData)
    setClientNotesDraft('')
    setMarketingData(initialMarketingData)
    setMediaImages([])
    setMediaVideos([])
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
      const res = await dataApi.updateClinicMedicalCenterMarketing(selectedRecord.id, { client_data: next })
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

  const readFileAsBase64 = (file) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = reject
      reader.readAsDataURL(file)
    })

  const handleImagesChange = (e) => {
    const files = Array.from(e.target.files || [])
    if (!files.length) return
    Promise.all(files.map((f) => readFileAsBase64(f))).then((results) => {
      setMediaImages((prev) => [...prev, ...results])
    })
    e.target.value = ''
  }

  const handleVideosChange = (e) => {
    const files = Array.from(e.target.files || [])
    if (!files.length) return
    Promise.all(files.map((f) => readFileAsBase64(f))).then((results) => {
      setMediaVideos((prev) => [...prev, ...results])
    })
    e.target.value = ''
  }

  const removeImage = (idx) => {
    setMediaImages((prev) => prev.filter((_, i) => i !== idx))
  }

  const removeVideo = (idx) => {
    setMediaVideos((prev) => prev.filter((_, i) => i !== idx))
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
        marketing_data: formatMoneyFieldsInObject({
          ...marketingData,
          order_class: normalizeOrderClass(marketingData.order_class),
        }),
        price: 0,
        paid_amount: 0,
        media_json: { images: mediaImages, videos: mediaVideos },
      }
      // تسجيل العميل تلقائياً في قائمة العملاء
      if ((workingClient.client_name || '').trim()) {
        await ensureCustomerExists({
          name: workingClient.client_name,
          phone: workingClient.client_phone,
          address: workingClient.client_address,
          nationalId: '',
          email: '',
          job: '',
          clientClassification: '',
          branchFilter,
        })
      }
      if (selectedRecord?.id) {
        const res = await dataApi.updateClinicMedicalCenterMarketing(selectedRecord.id, payload)
        if (res?.success !== false) {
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
        const res = await dataApi.createClinicMedicalCenterMarketing(payload)
        if (res?.success !== false && res?.id) {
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
              <h1 className="text-xl font-bold text-white">نموذج تسويق عيادة / مركز طبي</h1>
              <p className="text-slate-400 text-sm">عروض العيادات والمراكز الطبية</p>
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
              <MarketingRecordsSidebarFilters
                variant="offers-clinic"
                classFilter={classFilter}
                onClassFilterChange={setClassFilter}
                facilityTypeFilter={facilityTypeFilter}
                onFacilityTypeFilterChange={setFacilityTypeFilter}
                statusFilter={statusFilter}
                onStatusFilterChange={setStatusFilter}
                onClear={() => {
                  setClassFilter('')
                  setFacilityTypeFilter('')
                  setStatusFilter('')
                }}
              />
              <p className="text-slate-500 text-xs mb-2">ابحث بالاسم، التليفون، العنوان</p>
              <div className="flex gap-2 mb-2 min-w-0 overflow-hidden">
                <input
                  type="text"
                  value={recordsSearch}
                  onChange={(e) => setRecordsSearch(e.target.value)}
                  placeholder="بحث..."
                  className="flex-1 min-w-0 w-0 px-3 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500 text-sm focus:outline-none focus:border-cyan-500"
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
                      {r.client_data?.client_name || r.id?.slice(0, 8)}
                      <span className="text-slate-500 text-xs mr-1">({r.marketing_data?.facility_type || '—'})</span>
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
                <div className="flex gap-3 flex-wrap">
                  {FACILITY_TYPES.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setMarketingData((p) => ({ ...p, facility_type: t, specialty: t === 'عيادة' ? '' : p.specialty }))}
                      className={`px-6 py-3 rounded-xl font-medium transition-all ${marketingData.facility_type === t ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-400 hover:bg-slate-600/50'}`}
                    >
                      {t}
                    </button>
                  ))}
                </div>

                <div>
                  <h2 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
                    <span className="w-1 h-6 rounded-full bg-cyan-500" />
                    ١ — بيانات العميل والعرض
                  </h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {marketingData.facility_type === 'مركز طبي' && (
                      <Input label="التخصص" name="specialty" value={marketingData.specialty} onChange={handleMarketingChange} />
                    )}
                    <AutoCompleteInput
                      label="الاسم"
                      name="client_name"
                      value={clientData.client_name}
                      onChange={(val) => setClientData((p) => ({ ...p, client_name: val }))}
                      onSearch={(q) => dataApi.getCustomers(q, true, branchFilter)}
                      onSelect={(c) => setClientData((p) => ({ ...p, client_name: c.client_name || '', client_phone: c.phone || '' }))}
                      displayField="client_name"
                      subField="phone"
                      customerServiceHistory={{ phone: clientData.client_phone, nationalId: '', branch: branchFilter }}
                      required
                    />
                    <Input label="رقم التليفون" name="client_phone" value={clientData.client_phone} onChange={handleClientChange} required />
                    <Input label="المساحة" name="area" value={marketingData.area} onChange={handleMarketingChange} placeholder="متر مربع" />
                    <Input label="عدد الغرف" name="rooms_count" value={marketingData.rooms_count} onChange={handleMarketingChange} type="number" min="0" />
                    <Input label="المبلغ المطلوب" name="requested_amount" formatNumber value={marketingData.requested_amount} onChange={handleMarketingChange} placeholder="رقم العميل — لا يظهر في الماليات" />
                    <OrderClassSelect
                      value={marketingData.order_class}
                      onChange={(v) => setMarketingData((p) => ({ ...p, order_class: v }))}
                    />
                    <Input label="تاريخ تسجيل الطلب" name="registration_date" type="date" value={clientData.registration_date || (!selectedRecord?.id ? new Date().toISOString().split('T')[0] : '')} onChange={handleClientChange} />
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

                <div>
                  <h2 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
                    <span className="w-1 h-6 rounded-full bg-cyan-500" />
                    ٢ — الوسائط
                  </h2>
                  <div className="space-y-6">
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-2">رفع صور</label>
                      <input ref={imagesInputRef} type="file" accept="image/*" multiple onChange={handleImagesChange} className="hidden" />
                      <button type="button" onClick={() => imagesInputRef.current?.click()} className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white">
                        ارفع صور
                      </button>
                      {mediaImages.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {mediaImages.map((src, idx) => (
                            <div key={idx} className="relative">
                              <a href={src} target="_blank" rel="noopener noreferrer" className="block cursor-pointer" title="اضغط لفتح الصورة">
                                <img src={src} alt={`صورة ${idx + 1}`} className="rounded-lg max-h-20 object-cover border border-slate-600/50 hover:opacity-90" />
                              </a>
                              <button type="button" onClick={() => removeImage(idx)} className="absolute -top-1 -right-1 bg-rose-500 text-white rounded-full w-5 h-5 text-xs leading-none hover:bg-rose-600">×</button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-2">رفع فيديوهات</label>
                      <input ref={videosInputRef} type="file" accept="video/*" multiple onChange={handleVideosChange} className="hidden" />
                      <button type="button" onClick={() => videosInputRef.current?.click()} className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white">
                        ارفع فيديوهات
                      </button>
                      {mediaVideos.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {mediaVideos.map((src, idx) => (
                            <div key={idx} className="relative">
                              <video src={src} className="rounded-lg max-h-24 object-cover border border-slate-600/50" controls />
                              <button type="button" onClick={() => removeVideo(idx)} className="absolute -top-1 -right-1 bg-rose-500 text-white rounded-full w-5 h-5 text-xs leading-none hover:bg-rose-600">×</button>
                            </div>
                          ))}
                        </div>
                      )}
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
