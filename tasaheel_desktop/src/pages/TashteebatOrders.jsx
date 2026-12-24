import { useState, useEffect, useMemo } from 'react'
import * as dataApi from '../api/dataApi'
import { ensureCustomerExists, ensureEstablishmentExists } from '../utils/ensureCustomerAndEstablishment'
import AutoCompleteInput from '../components/AutoCompleteInput'
import LogoImg from '../components/LogoImg'
import BranchFilter from '../components/BranchFilter'
import NeighborhoodSelect from '../components/NeighborhoodSelect'
import ReceiptNumberField from '../components/ReceiptNumberField'
import { validateReceiptNumber } from '../utils/receiptNumber'
import { formatMoneyDisplay } from '../utils/numberFormat'
import { useFlashSuccess } from '../contexts/ToastContext'
import WhatsAppSendButton from '../components/WhatsAppSendButton'

const getTodayDate = () => new Date().toISOString().split('T')[0]

const toMoneyNumber = (v) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
const calcNetAmount = (gross, expenses) => Math.max(0, toMoneyNumber(gross) - Math.max(0, toMoneyNumber(expenses)))

const initialClientData = {
  client_name: '',
  client_job: '',
  national_id: '',
  client_address: '',
  client_email: '',
  client_phone: '',
  service_price: '',
  service_expenses: '',
  amount_paid: '',
  order_status: '',
  client_role: '',
  registration_date: '',
  tasaheel: false,
  notes: '',
  receipt_number: '',
}

const initialEstablishmentData = {
  establishment_name: '',
  address: '',
  establishment_neighborhood: '',
  establishment_status: '',
  owner_name: '',
  license_number: '',
  license_date: '',
  area: '',
  pharmacy_height: '',
  has_mezzanine: false,
  facade_protrusion: false,
  location_link: '',
}

const buildMapsUrl = (address) => {
  const trimmed = (address || '').trim()
  if (!trimmed) return null
  // لو المستخدم كتب لينك جاهز (http/https) نستخدمه كما هو
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(trimmed)}`
}

const TashteebatOrders = () => {
  const [savedRecords, setSavedRecords] = useState([])
  const [recordsSearch, setRecordsSearch] = useState('')
  const [branchFilter, setBranchFilter] = useState(null)
  const [selectedRecord, setSelectedRecord] = useState(null)
  const [fetchingRecords, setFetchingRecords] = useState(false)
  const [hasSearched, setHasSearched] = useState(false)
  const [clientData, setClientData] = useState(initialClientData)
  const [establishmentData, setEstablishmentData] = useState(initialEstablishmentData)
  const [mediaVideo, setMediaVideo] = useState(null)
  const [mediaImages, setMediaImages] = useState([null, null, null, null, null, null])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  useFlashSuccess(success)
  const [sortOrder, setSortOrder] = useState('newest_first')

  const tashteebatRecords = useMemo(() => {
    const list = savedRecords.filter((r) => {
      const od = r?.order_data || {}
      return (od.main_type || r?.order_type || '') === 'tashteebat'
    })
    const dateKey = (r) => (r.updated_at || r.created_at || '').toString()
    const sorted = [...list].sort((a, b) => dateKey(b).localeCompare(dateKey(a)))
    return sortOrder === 'oldest_first' ? sorted.reverse() : sorted
  }, [savedRecords, sortOrder])

  const fetchSavedRecords = async (search) => {
    const q = (search !== undefined ? search : recordsSearch).trim()
    try {
      setFetchingRecords(true)
      setHasSearched(true)
      const result = await dataApi.getMarketingOrders(q, branchFilter)
      setSavedRecords(result || [])
    } catch {
      setSavedRecords([])
    } finally {
      setFetchingRecords(false)
    }
  }

  const handleRecordsSearch = () => {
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
      const cd = selectedRecord.client_data || {}
      setClientData({
        ...initialClientData,
        ...cd,
        service_expenses:
          selectedRecord.service_expenses != null && selectedRecord.service_expenses !== ''
            ? String(selectedRecord.service_expenses)
            : cd.service_expenses != null
              ? String(cd.service_expenses)
              : '',
        registration_date: cd.registration_date || (selectedRecord.created_at ? String(selectedRecord.created_at).split('T')[0] : ''),
      })
      setEstablishmentData({ ...initialEstablishmentData, ...(selectedRecord.establishment_data || {}) })
    }
  }, [selectedRecord])

  useEffect(() => {
    let cancelled = false
    const id = selectedRecord?.id
    if (!id) return undefined
    ;(async () => {
      try {
        const d = await dataApi.getFinanceRequestDetails('marketing_order', id)
        if (cancelled || !d) return
        setClientData((p) => ({
          ...p,
          amount_paid: d.paid_amount != null ? String(d.paid_amount) : p.amount_paid,
        }))
      } catch (_) {}
    })()
    return () => {
      cancelled = true
    }
  }, [selectedRecord?.id])

  const clearForm = () => {
    setSelectedRecord(null)
    setClientData(initialClientData)
    setEstablishmentData(initialEstablishmentData)
    setError('')
    setSuccess('')
  }

  const handleClientChange = (e) => {
    const { name, value, type, checked } = e.target
    setClientData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }))
  }

  const handleEstablishmentChange = (e) => {
    const { name, value, type, checked } = e.target
    setEstablishmentData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }))
  }

  const handleRegister = async (e) => {
    e.preventDefault()
    setError('')
    setSuccess('')
    const receiptErr = validateReceiptNumber(clientData.receipt_number)
    if (receiptErr) { setError(receiptErr); return }
    setLoading(true)
    try {
      const clientWithReg = {
        ...clientData,
        registration_date: clientData.registration_date || (!selectedRecord?.id ? getTodayDate() : ''),
      }
      const gross = toMoneyNumber(clientData.service_price)
      const svcExp = Math.max(0, toMoneyNumber(clientData.service_expenses))
      const netForFinance = calcNetAmount(gross, svcExp)
      const payload = {
        id: selectedRecord?.id,
        order_type: 'tashteebat',
        client_data: clientWithReg,
        establishment_data: establishmentData,
        order_data: { main_type: 'tashteebat' },
        price: gross,
        service_expenses: svcExp,
        paid_amount: Number(clientData.amount_paid || 0),
      }
      // تسجيل العميل والمنشأة تلقائياً في قوائم العملاء والمنشآت
      if ((clientData.client_name || '').trim()) {
        await ensureCustomerExists({
          name: clientData.client_name,
          phone: clientData.client_phone,
          address: clientData.client_address,
          nationalId: clientData.national_id,
          email: clientData.client_email,
          job: clientData.client_job,
          clientClassification: clientData.client_role,
          branchFilter,
        })
      }
      if ((establishmentData.establishment_name || '').trim()) {
        await ensureEstablishmentExists({
          name: establishmentData.establishment_name,
          address: establishmentData.address,
          neighborhood: establishmentData.establishment_neighborhood,
          status: establishmentData.establishment_status,
          ownerName: establishmentData.owner_name,
          licenseNumber: establishmentData.license_number,
          establishmentType: 'صيدلية',
          branchFilter,
        })
      }
      const syncTitle = 'طلبات (تشطيبات)'
      if (selectedRecord?.id) {
        const res = await dataApi.updateMarketingOrder(selectedRecord.id, payload)
        if (res?.success) {
          await dataApi.syncFinanceRequestRecord({
            moduleKey: 'marketing_order',
            requestId: selectedRecord.id,
            title: syncTitle,
            payload: { ...payload, price: netForFinance },
          })
          setSuccess('تم تحديث البيانات بنجاح')
          fetchSavedRecords(recordsSearch)
        } else {
          setError(res?.error || 'فشل في التحديث')
        }
      } else {
        const res = await dataApi.createMarketingOrder(payload)
        if (res?.success) {
          await dataApi.syncFinanceRequestRecord({
            moduleKey: 'marketing_order',
            requestId: res.id,
            title: syncTitle,
            payload: { ...payload, price: netForFinance },
          })
          setSuccess('تم الحفظ بنجاح')
          setSelectedRecord({ id: res.id })
          fetchSavedRecords(recordsSearch)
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

  const handleVideoUpload = (e) => {
    const file = e.target.files?.[0]
    if (file) setMediaVideo(URL.createObjectURL(file))
  }

  const handleImageUpload = (index, e) => {
    const file = e.target.files?.[0]
    if (file) {
      setMediaImages((prev) => {
        const next = [...prev]
        next[index] = URL.createObjectURL(file)
        return next
      })
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900">
      <div className="bg-blue-900/80 border-b border-white/10 py-5 px-6">
        <div className="max-w-7xl mx-auto flex items-center gap-4">
          <LogoImg className="h-16 w-auto object-contain shrink-0" alt="تساهيل" />
          <div>
            <h1 className="text-2xl font-bold text-white">تشطيبات</h1>
            <p className="text-slate-400 text-sm">طلبات التشطيبات</p>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-6 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
          <div className="lg:col-span-1 space-y-4">
            <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-4 overflow-hidden">
              <h3 className="text-sm font-bold text-slate-300 mb-2">السجلات المحفوظة</h3>
              <div className="mb-2"><BranchFilter value={branchFilter} onChange={setBranchFilter} /></div>
              <p className="text-slate-500 text-xs mb-2">ابحث بالاسم، التليفون، الرقم القومي، أو اسم المنشأة</p>
              <div className="flex gap-2 mb-2 min-w-0 overflow-hidden">
                <input type="text" value={recordsSearch} onChange={(e) => setRecordsSearch(e.target.value)} placeholder="بحث..." className="flex-1 min-w-0 w-0 px-3 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500 text-sm focus:outline-none focus:border-cyan-500" />
                <button type="button" onClick={handleRecordsSearch} className="px-3 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm shrink-0">بحث</button>
                <button type="button" onClick={() => fetchSavedRecords('')} className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm shrink-0">عرض الكل</button>
              </div>
              <div className="max-h-64 overflow-y-auto space-y-1">
                {fetchingRecords ? (
                  <p className="text-slate-500 text-sm py-2">جاري التحميل...</p>
                ) : !hasSearched ? (
                  <p className="text-slate-500 text-sm py-4 text-center">اكتب للبحث أو اضغط عرض الكل</p>
                ) : tashteebatRecords.length === 0 ? (
                  <p className="text-slate-500 text-sm py-2">لا توجد نتائج للبحث</p>
                ) : (
                  tashteebatRecords.map((r) => (
                    <div key={r.id} onClick={() => setSelectedRecord(r)} className={`p-2 rounded-lg cursor-pointer text-sm transition-all ${selectedRecord?.id === r.id ? 'bg-cyan-500/20 border border-cyan-500/40' : 'bg-slate-700/30 hover:bg-slate-700/50 border border-transparent'}`}>
                      <span className="text-white font-medium">{r.client_data?.client_name || r.establishment_data?.establishment_name || r.id?.slice(0, 8)}</span>
                      <span className="text-cyan-400/90 text-xs mr-1"> — تشطيبات</span>
                    </div>
                  ))
                )}
              </div>
              <div className="mb-2 mt-2">
                <select value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm">
                  <option value="newest_first">من الأحدث للأقدم</option>
                  <option value="oldest_first">من الأقدم للأحدث</option>
                </select>
              </div>
              <button type="button" onClick={clearForm} className="mt-2 w-full py-2 rounded-xl bg-slate-700/50 hover:bg-slate-600/50 text-slate-300 text-sm">تسجيل جديد</button>
            </div>
          </div>

          <div className="lg:col-span-3">
            <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-6">
              {error && <div className="mb-4 p-3 rounded-xl bg-red-500/20 border border-red-500/30 text-red-200 text-sm">{error}</div>}
              {null}
              <form onSubmit={handleRegister} className="space-y-8">
                <div className="space-y-4">
                  <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">بيانات العميل</h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <AutoCompleteInput
                      label="اسم العميل"
                      name="client_name"
                      value={clientData.client_name}
                      onChange={(val) => setClientData((p) => ({ ...p, client_name: val }))}
                      onSearch={(q) => dataApi.getCustomers(q, true, branchFilter)}
                      onSelect={(c) => setClientData((p) => ({ ...p, client_name: c.client_name || '', client_address: c.address || '', national_id: c.national_id || '', client_phone: c.phone || '', client_email: c.email || '', client_job: c.job || '', client_role: c.client_classification || '' }))}
                      displayField="client_name"
                      subField="phone"
                      customerServiceHistory={{ phone: clientData.client_phone, nationalId: clientData.national_id, branch: branchFilter }}
                      required
                    />
                    <div><label className="block text-sm font-medium text-slate-400 mb-1">وظيفة العميل</label><input name="client_job" value={clientData.client_job} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                    <div><label className="block text-sm font-medium text-slate-400 mb-1">الرقم القومي</label><input name="national_id" value={clientData.national_id} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-1">عنوان العميل</label>
                      <input name="client_address" value={clientData.client_address} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      {buildMapsUrl(clientData.client_address) && (
                        <div className="mt-1">
                          <a
                            href={buildMapsUrl(clientData.client_address)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-cyan-400 hover:text-cyan-300 underline"
                          >
                            فتح على خرائط جوجل
                          </a>
                        </div>
                      )}
                    </div>
                    <div><label className="block text-sm font-medium text-slate-400 mb-1">ايميل العميل</label><input name="client_email" type="email" value={clientData.client_email} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                    <div><label className="block text-sm font-medium text-slate-400 mb-1">تليفون العميل<span className="text-red-500 text-xs mr-0.5">*</span></label><input name="client_phone" value={clientData.client_phone} onChange={handleClientChange} required className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                    <div><label className="block text-sm font-medium text-slate-400 mb-1">قيمة الخدمة (إجمالي)</label><input name="service_price" type="number" step="0.01" min="0" value={clientData.service_price} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="0.00" /></div>
                    <div><label className="block text-sm font-medium text-slate-400 mb-1">مصاريف الخدمة</label><input name="service_expenses" type="number" step="0.01" min="0" value={clientData.service_expenses} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="0.00" /></div>
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-1">صافي المبلغ في الماليات</label>
                      <div className="w-full px-4 py-2 rounded-xl bg-slate-900/50 border border-slate-600/40 text-cyan-200 font-medium">
                        {formatMoneyDisplay(calcNetAmount(clientData.service_price, clientData.service_expenses))}
                      </div>
                      <p className="text-xs text-slate-500 mt-1">الصافي = قيمة الخدمة − مصاريف الخدمة (لا يقل عن صفر)</p>
                    </div>
                    <div><label className="block text-sm font-medium text-slate-400 mb-1">المبلغ المدفوع</label><input name="amount_paid" type="number" step="0.01" min="0" value={clientData.amount_paid} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="0.00" /></div>
                    <div><label className="block text-sm font-medium text-slate-400 mb-1">حالة الطلب</label><input name="order_status" value={clientData.order_status} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                    <div><label className="block text-sm font-medium text-slate-400 mb-1">صفة العميل</label><input name="client_role" value={clientData.client_role} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                    <div><label className="block text-sm font-medium text-slate-400 mb-1">تاريخ تسجيل الطلب</label><input name="registration_date" type="date" value={clientData.registration_date || ''} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                    <div className="flex items-center gap-2">
                      <input name="tasaheel" type="checkbox" checked={clientData.tasaheel} onChange={handleClientChange} className="rounded" />
                      <label className="text-sm text-slate-400">تساهيل</label>
                    </div>
                  </div>
                  <div><label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات</label><textarea name="notes" value={clientData.notes} onChange={handleClientChange} rows={3} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                </div>

                <div className="space-y-4 border-t border-slate-600/50 pt-6">
                  <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">بيانات المنشأة</h3>
                  <div className="space-y-4">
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
                      <label className="block text-sm font-medium text-slate-400 mb-1">العنوان</label>
                      <input name="address" value={establishmentData.address} onChange={handleEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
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
                    <div><NeighborhoodSelect name="establishment_neighborhood" value={establishmentData.establishment_neighborhood} onChange={handleEstablishmentChange} /></div>
                    <div><label className="block text-sm font-medium text-slate-400 mb-1">حالة المنشأة</label><input name="establishment_status" value={establishmentData.establishment_status} onChange={handleEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                    <div><label className="block text-sm font-medium text-slate-400 mb-1">اسم الصاحب</label><input name="owner_name" value={establishmentData.owner_name} onChange={handleEstablishmentChange} required className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-1">الترخيص</label>
                      <div className="flex gap-2">
                        <input name="license_number" value={establishmentData.license_number} onChange={handleEstablishmentChange} placeholder="رقم الترخيص" className="flex-1 px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        <input name="license_date" type="date" value={establishmentData.license_date || ''} onChange={handleEstablishmentChange} className="flex-1 px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div><label className="block text-sm font-medium text-slate-400 mb-1">المساحة</label><input name="area" value={establishmentData.area} onChange={handleEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                      <div><label className="block text-sm font-medium text-slate-400 mb-1">ارتفاع الصيدلية</label><input name="pharmacy_height" value={establishmentData.pharmacy_height} onChange={handleEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                    </div>
                    <div className="flex items-center gap-2">
                      <input name="has_mezzanine" type="checkbox" checked={establishmentData.has_mezzanine} onChange={handleEstablishmentChange} className="rounded" />
                      <label className="text-sm text-slate-400">وجود سندرة ؟</label>
                    </div>
                    <div className="flex items-center gap-2">
                      <input name="facade_protrusion" type="checkbox" checked={establishmentData.facade_protrusion} onChange={handleEstablishmentChange} className="rounded" />
                      <label className="text-sm text-slate-400">بروز بالواجهة ؟</label>
                    </div>
                    <div><label className="block text-sm font-medium text-slate-400 mb-1">لوكيشن</label><input name="location_link" value={establishmentData.location_link} onChange={handleEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="رابط أو إحداثيات" /></div>
                  </div>
                </div>

                <div className="space-y-6 border-t border-slate-600/50 pt-6">
                  <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">الوسائط</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-1">تحميل فيديو</label>
                      <label className="flex gap-2 items-center cursor-pointer">
                        <input type="file" accept="video/*" onChange={handleVideoUpload} className="hidden" />
                        <span className="px-4 py-2 rounded-xl bg-slate-600/70 hover:bg-slate-600 text-slate-200 text-sm font-medium">تحميل</span>
                      </label>
                    </div>
                    <div className="space-y-2">
                      <label className="block text-sm font-medium text-slate-400">تحميل صورة</label>
                      {[0, 1, 2, 3, 4, 5].map((i) => (
                        <div key={i} className="flex items-center gap-2">
                          <input type="file" accept="image/*" onChange={(e) => handleImageUpload(i, e)} className="hidden" id={`img-${i}`} />
                          <label htmlFor={`img-${i}`} className="px-4 py-2 rounded-xl bg-slate-600/70 hover:bg-slate-600 text-slate-200 text-sm font-medium cursor-pointer">تحميل</label>
                        </div>
                      ))}
                    </div>
                  </div>
                  {mediaVideo && (
                    <div className="rounded-xl bg-slate-900/50 border border-slate-600/50 p-4">
                      <video src={mediaVideo} controls className="w-full max-h-[240px] rounded-lg" />
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {[0, 1, 2, 3, 4, 5].map((i) => (
                      <button key={i} type="button" onClick={() => mediaImages[i] && window.open(mediaImages[i])} disabled={!mediaImages[i]} className="px-4 py-2 rounded-xl bg-slate-600/70 hover:bg-slate-600 disabled:opacity-50 text-slate-200 text-sm font-medium">عرض</button>
                    ))}
                  </div>
                </div>
                <ReceiptNumberField
                  className="border-t border-slate-600/50 pt-6 mt-6 md:col-span-2"
                  value={clientData.receipt_number}
                  onChange={(v) => setClientData((p) => ({ ...p, receipt_number: v }))}
                />
                <div className="border-t border-slate-600/50 pt-6 mt-6 md:col-span-2">
                  <button type="submit" disabled={loading} className="w-full py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold disabled:opacity-50">
                    {loading ? 'جاري الحفظ...' : 'التسجيل'}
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

export default TashteebatOrders
