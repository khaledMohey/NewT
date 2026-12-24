import { useState, useEffect, useMemo } from 'react'
import * as dataApi from '../api/dataApi'
import AutoCompleteInput from '../components/AutoCompleteInput'
import LogoImg from '../components/LogoImg'
import BranchFilter from '../components/BranchFilter'
import NeighborhoodSelect from '../components/NeighborhoodSelect'
import ReceiptNumberField from '../components/ReceiptNumberField'
import { validateReceiptNumber } from '../utils/receiptNumber'
import { useFlashSuccess } from '../contexts/ToastContext'
import WhatsAppSendButton from '../components/WhatsAppSendButton'
import { localDate } from '../utils/localDate'

const OPTIONS = [
  { id: 'invoice-compliance', name: 'نموذج فواتير توافق اوضاع' },
  { id: 'experience-certificate', name: 'نموذج شهاده خبره' },
]

const getDefaultProposedDate = () => {
  const d = new Date()
  d.setMonth(d.getMonth() + 1)
  return localDate(d)
}

const initialClientData = {
  client_name: '',
  client_job: '',
  client_address: '',
  client_email: '',
  national_id: '',
  client_phone: '',
  service_price: '',
  amount_paid: '',
  order_status: '',
  client_role: '',
  proposed_end_date: getDefaultProposedDate(),
  tasaheel: false,
  notes: '',
  receipt_number: '',
}

const initialEstablishmentData = {
  establishment_name: '',
  address: '',
  neighborhood: '',
  establishment_status: '',
  owner_name: '',
  license_number: '',
  license_date: '',
  director_leave_date: '',
  required_invoices_count: '',
}

const initialExperienceRequestData = {
  experience_type: '',
  years_of_experience_required: '',
}

const Certificates = () => {
  const [selectedOption, setSelectedOption] = useState(null)
  const [clientData, setClientData] = useState(initialClientData)
  const [establishmentData, setEstablishmentData] = useState(initialEstablishmentData)
  const [experienceRequestData, setExperienceRequestData] = useState(initialExperienceRequestData)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  useFlashSuccess(success)

  const [savedRecords, setSavedRecords] = useState([])
  const [sortOrder, setSortOrder] = useState('newest_first') // newest_first | oldest_first
  const [recordsSearch, setRecordsSearch] = useState('')
  const [branchFilter, setBranchFilter] = useState(null)
  const [selectedRecord, setSelectedRecord] = useState(null)
  const [fetchingRecords, setFetchingRecords] = useState(false)
  const [hasSearched, setHasSearched] = useState(false)

  const fetchSavedRecords = async (search) => {
    const q = (search !== undefined ? search : recordsSearch).trim()
    try {
      setFetchingRecords(true)
      setHasSearched(true)
      const result = await dataApi.getCertificates(q, branchFilter)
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

  const sortedRecords = useMemo(() => {
    let list = savedRecords
    if (selectedOption?.id) {
      list = list.filter((r) => r.certificate_type === selectedOption.id)
    }
    const dateKey = (r) => (r.updated_at || r.created_at || '').toString()
    const sorted = [...list].sort((a, b) => dateKey(b).localeCompare(dateKey(a)))
    return sortOrder === 'oldest_first' ? sorted.reverse() : sorted
  }, [savedRecords, sortOrder, selectedOption])

  const clearForm = () => {
    setSelectedRecord(null)
    setSelectedOption(null)
    setClientData(initialClientData)
    setEstablishmentData(initialEstablishmentData)
    setError('')
    setSuccess('')
  }

  const handleBack = () => {
    clearForm()
    setExperienceRequestData(initialExperienceRequestData)
    setSavedRecords([])
    setHasSearched(false)
    setRecordsSearch('')
  }

  useEffect(() => {
    setSavedRecords([])
    setHasSearched(false)
  }, [branchFilter])

  useEffect(() => {
    if (selectedRecord) {
      if (selectedRecord.certificate_type) {
        const opt = OPTIONS.find(o => o.id === selectedRecord.certificate_type)
        if (opt) setSelectedOption(opt)
      }
      setClientData({ ...initialClientData, ...(selectedRecord.client_data || {}) })
      setEstablishmentData({ ...initialEstablishmentData, ...(selectedRecord.establishment_data || {}) })
    }
  }, [selectedRecord])

  const handleExperienceRequestChange = (e) => {
    const { name, value } = e.target
    setExperienceRequestData((prev) => ({ ...prev, [name]: value }))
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
      const payload = {
        id: selectedRecord?.id,
        certificate_type: selectedOption?.id || '',
        client_data: clientData,
        establishment_data: establishmentData,
        form_data: {},
        price: Number(clientData.service_price || 0),
        paid_amount: Number(clientData.amount_paid || 0),
      }
      if (selectedRecord?.id) {
        const res = await dataApi.updateCertificateRecord(selectedRecord.id, payload)
        if (res?.success) {
          await dataApi.syncFinanceRequestRecord({ moduleKey: 'certificate', requestId: selectedRecord.id, title: 'شهادات', payload })
          setSuccess('تم تحديث البيانات بنجاح')
          fetchSavedRecords(recordsSearch)
        } else { setError(res?.error || 'فشل في التحديث') }
      } else {
        const res = await dataApi.createCertificateRecord(payload)
        if (res?.success) {
          await dataApi.syncFinanceRequestRecord({ moduleKey: 'certificate', requestId: res.id, title: 'شهادات', payload })
          setSuccess('تم الحفظ بنجاح')
          setSelectedRecord({ id: res.id })
          fetchSavedRecords(recordsSearch)
        } else { setError(res?.error || 'فشل في الحفظ') }
      }
    } catch (err) { setError(err?.message || 'فشل في الحفظ') }
    finally { setLoading(false) }
  }

  const savedRecordsPanel = (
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
        <div className="mb-2 flex items-center gap-2">
          <span className="text-slate-400 text-xs">ترتيب:</span>
          <select value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-2 py-1 text-xs">
            <option value="newest_first">من الأحدث للأقدم</option>
            <option value="oldest_first">من الأقدم للأحدث</option>
          </select>
        </div>
        <div className="max-h-64 overflow-y-auto space-y-1">
          {fetchingRecords ? (
            <p className="text-slate-500 text-sm py-2">جاري التحميل...</p>
          ) : !hasSearched ? (
            <p className="text-slate-500 text-sm py-4 text-center">اكتب للبحث أو اضغط عرض الكل</p>
          ) : sortedRecords.length === 0 ? (
            <p className="text-slate-500 text-sm py-2">لا توجد نتائج للبحث</p>
          ) : (
            sortedRecords.map((r) => (
              <div key={r.id} onClick={() => setSelectedRecord(r)} className={`p-2 rounded-lg cursor-pointer text-sm transition-all ${selectedRecord?.id === r.id ? 'bg-cyan-500/20 border border-cyan-500/40' : 'bg-slate-700/30 hover:bg-slate-700/50 border border-transparent'}`}>
                {r.client_data?.client_name || r.establishment_data?.establishment_name || r.id?.slice(0, 8)}
                <span className="text-slate-500 text-xs mr-1">({OPTIONS.find(o => o.id === r.certificate_type)?.name || r.certificate_type || '-'})</span>
              </div>
            ))
          )}
        </div>
        <button type="button" onClick={clearForm} className="mt-2 w-full py-2 rounded-xl bg-slate-700/50 hover:bg-slate-600/50 text-slate-300 text-sm">تسجيل جديد</button>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900">
      {/* Header */}
      <div className="bg-blue-900/80 border-b border-white/10 py-5 px-6">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            {selectedOption ? (
              <button
                type="button"
                onClick={handleBack}
                className="px-4 py-2 rounded-xl bg-slate-700/70 hover:bg-slate-600 text-slate-300 text-sm font-medium flex items-center gap-2 shrink-0"
              >
                <span aria-hidden>←</span>
                رجوع
              </button>
            ) : null}
            <LogoImg className="h-16 w-auto object-contain shrink-0" alt="تساهيل" />
            <div>
              <h1 className="text-2xl font-bold text-white">شهادات وفواتير</h1>
              <p className="text-slate-400 text-sm">نماذج فواتير توافق أوضاع وشهادات خبرة</p>
            </div>
          </div>
          <div className="shrink-0 hidden sm:flex">
            <LogoImg className="h-16 w-auto object-contain" alt="تساهيل" />
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-6 py-8">
        {!selectedOption ? (
          <div className="flex justify-center">
          <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-10 w-full max-w-2xl">
            <h2 className="text-lg font-bold text-cyan-200 mb-4">اختر النموذج</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSelectedOption(opt)}
                  className="p-6 rounded-2xl border border-white/10 bg-slate-700/30 hover:bg-cyan-500/20 hover:border-cyan-500/40 text-white text-right font-medium transition-all"
                >
                  {opt.name}
                </button>
              ))}
            </div>
          </div>
          </div>
        ) : selectedOption?.id === 'invoice-compliance' ? (
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
            {savedRecordsPanel}

            {/* Right Panel - بيانات العميل + بيانات المنشأة */}
            <div className="lg:col-span-3">
              <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-6">
                {error && (
                  <div className="mb-4 p-3 rounded-xl bg-red-500/20 border border-red-500/30 text-red-200 text-sm">
                    {error}
                  </div>
                )}
                {null}

                <form onSubmit={handleRegister} className="space-y-8">
                  {/* بيانات العميل */}
                  <div className="space-y-4">
                    <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">بيانات العميل</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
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
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">وظيفة العميل</label>
                        <input name="client_job" value={clientData.client_job} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">عنوان العميل</label>
                        <input name="client_address" value={clientData.client_address} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">ايميل العميل</label>
                        <input name="client_email" type="email" value={clientData.client_email} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">الرقم القومى</label>
                        <input name="national_id" value={clientData.national_id} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">تليفون العميل<span className="text-red-500 text-xs mr-0.5">*</span></label>
                        <input name="client_phone" value={clientData.client_phone} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" required />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">سعر الخدمة</label>
                        <input name="service_price" type="number" step="1" value={clientData.service_price} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">المبلغ المدفوع</label>
                        <input name="amount_paid" type="number" step="1" value={clientData.amount_paid} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">حالة الطلب</label>
                        <input name="order_status" value={clientData.order_status} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">صفة العميل</label>
                        <input name="client_role" value={clientData.client_role} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">الموعد المقترح لتنفيذ الخدمة</label>
                        <input name="proposed_end_date" type="date" value={clientData.proposed_end_date || ''} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div className="flex items-center gap-2">
                        <input name="tasaheel" type="checkbox" checked={clientData.tasaheel} onChange={handleClientChange} className="rounded" />
                        <label className="text-sm text-slate-400">تساهيل</label>
                      </div>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات</label>
                      <textarea name="notes" value={clientData.notes} onChange={handleClientChange} rows={3} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                    </div>
                  </div>

                  {/* بيانات المنشأة */}
                  <div className="space-y-4 border-t border-slate-600/50 pt-6">
                    <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">بيانات المنشأة</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <AutoCompleteInput
                          label="اسم المنشأة"
                          name="establishment_name"
                          value={establishmentData.establishment_name}
                          onChange={(val) => setEstablishmentData((p) => ({ ...p, establishment_name: val }))}
                          onSearch={(q) => dataApi.getEstablishments(q, true)}
                          onSelect={(e) => setEstablishmentData((p) => ({ ...p, establishment_name: e.establishment_name || '', address: e.address || '', neighborhood: e.neighborhood || '', establishment_status: e.establishment_status || '', owner_name: e.license_holder || '', license_number: e.license_number || '', license_date: e.license_date || '' }))}
                          displayField="establishment_name"
                          subField="address"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">العنوان</label>
                        <input name="address" value={establishmentData.address} onChange={handleEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <NeighborhoodSelect name="neighborhood" value={establishmentData.neighborhood} onChange={handleEstablishmentChange} />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">حالة المنشأة</label>
                        <input name="establishment_status" value={establishmentData.establishment_status} onChange={handleEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">اسم الصاحب</label>
                        <input name="owner_name" value={establishmentData.owner_name} onChange={handleEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">الترخيص</label>
                        <div className="flex gap-2">
                          <input name="license_number" value={establishmentData.license_number} onChange={handleEstablishmentChange} placeholder="رقم" className="flex-1 px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          <input name="license_date" type="date" value={establishmentData.license_date || ''} onChange={handleEstablishmentChange} className="flex-1 px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">تاريخ الفواتير</label>
                        <input name="director_leave_date" type="date" value={establishmentData.director_leave_date || ''} onChange={handleEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">عدد الفواتير المطلوبة</label>
                        <input name="required_invoices_count" value={establishmentData.required_invoices_count} onChange={handleEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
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
        ) : selectedOption?.id === 'experience-certificate' ? (
          /* نموذج شهادة خبرة: بيانات العميل + بيانات الطلب */
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
            {savedRecordsPanel}

            <div className="lg:col-span-3">
              <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-6">
                {error && <div className="mb-4 p-3 rounded-xl bg-red-500/20 border border-red-500/30 text-red-200 text-sm">{error}</div>}
                {null}
                <form onSubmit={handleRegister} className="space-y-8">
                  <div className="space-y-4">
                    <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">بيانات العميل</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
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
                      </div>
                      <div><label className="block text-sm font-medium text-slate-400 mb-1">وظيفة العميل</label><input name="client_job" value={clientData.client_job} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                      <div><label className="block text-sm font-medium text-slate-400 mb-1">عنوان العميل</label><input name="client_address" value={clientData.client_address} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                      <div><label className="block text-sm font-medium text-slate-400 mb-1">ايميل العميل</label><input name="client_email" type="email" value={clientData.client_email} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                      <div><label className="block text-sm font-medium text-slate-400 mb-1">الرقم القومي</label><input name="national_id" value={clientData.national_id} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                      <div><label className="block text-sm font-medium text-slate-400 mb-1">تليفون العميل<span className="text-red-500 text-xs mr-0.5">*</span></label><input name="client_phone" value={clientData.client_phone} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" required /></div>
                      <div><label className="block text-sm font-medium text-slate-400 mb-1">سعر الخدمة</label><input name="service_price" type="number" step="1" value={clientData.service_price} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="." /></div>
                      <div><label className="block text-sm font-medium text-slate-400 mb-1">المبلغ المدفوع</label><input name="amount_paid" type="number" step="1" value={clientData.amount_paid} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="." /></div>
                      <div><label className="block text-sm font-medium text-slate-400 mb-1">حالة الطلب</label><input name="order_status" value={clientData.order_status} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                      <div><label className="block text-sm font-medium text-slate-400 mb-1">صفة العميل</label><input name="client_role" value={clientData.client_role} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                      <div><label className="block text-sm font-medium text-slate-400 mb-1">الموعد المقترح لتنفيذ الخدمة</label><input name="proposed_end_date" type="date" value={clientData.proposed_end_date || ''} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                      <div className="flex items-center gap-2"><input name="tasaheel" type="checkbox" checked={clientData.tasaheel} onChange={handleClientChange} className="rounded" /><label className="text-sm text-slate-400">تساهيل</label></div>
                    </div>
                    <div><label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات</label><textarea name="notes" value={clientData.notes} onChange={handleClientChange} rows={3} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                  </div>
                  <div className="space-y-4 border-t border-slate-600/50 pt-6">
                    <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">بيانات الطلب</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div><label className="block text-sm font-medium text-slate-400 mb-1">نوع الخبرة</label><input name="experience_type" value={experienceRequestData.experience_type} onChange={handleExperienceRequestChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                      <div><label className="block text-sm font-medium text-slate-400 mb-1">عدد سنوات الخبرة المطلوبة</label><input name="years_of_experience_required" value={experienceRequestData.years_of_experience_required} onChange={handleExperienceRequestChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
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
        ) : null}
      </div>
    </div>
  )
}

export default Certificates
