import { useState, useEffect, useMemo } from 'react'
import * as dataApi from '../api/dataApi'
import AutoCompleteInput from '../components/AutoCompleteInput'
import BranchFilter from '../components/BranchFilter'
import NeighborhoodSelect from '../components/NeighborhoodSelect'

const OPTIONS = [
  { id: 'minutes-violations', name: 'نموذج محاضر و مخالفات' },
  { id: 'legal-consultations-form', name: 'استشارات قانونيه' },
  { id: 'syndicate-problems', name: 'نموذج مشاكل النقابه' },
]

const getDefaultProposedDate = () => {
  const d = new Date()
  d.setMonth(d.getMonth() + 1)
  return d.toISOString().split('T')[0]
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
}

const getDefaultDate = () => new Date().toISOString().split('T')[0]

const initialMinutesEstablishmentData = {
  establishment_name: '',
  address: '',
  neighborhood: '',
  establishment_status: '',
  owner_name: '',
  license_number: '',
  director_leave_date: getDefaultDate(),
  register_tasaheel_manager: false,
  violation_report_date: getDefaultDate(),
  violation_report_details: '',
}

const initialLegalEstablishmentData = {
  establishment_name: '',
  address: '',
  neighborhood: '',
  establishment_status: '',
  owner_name: '',
  license_number: '',
  consultation_details: '',
}

const initialSyndicateShopData = {
  pharmacy_name: '',
  address: '',
  neighborhood: '',
  shop_possession: '',
  shop_area: '',
  shop_height: '',
  floors_count: '',
  nearest_pharmacy: '',
  location: '',
  violation_editor: '',
  license_attempt: false,
  license_attempt_notes: '',
  intruder_committee_shop: false,
  intruder_committee_shop_notes: '',
  application_status: '',
  notes: '',
}

const initialSyndicatePharmacistData = {
  owner_name: '',
  owner_address: '',
  owner_national_id: '',
  general_registration_number: '',
  sub_registration_number: '',
  branch_syndicate: '',
  branch_syndicate_number: '',
  mobile_number: '',
  other_properties: '',
  intruder_committee: false,
  intruder_committee_notes: '',
  graduation_year: '',
  email: '',
}

const LegalConsultations = ({ embedded = false }) => {
  const [selectedOption, setSelectedOption] = useState(null)
  const [savedRecords, setSavedRecords] = useState([])
  const [recordsSearch, setRecordsSearch] = useState('')
  const [branchFilter, setBranchFilter] = useState(null)
  const [selectedRecord, setSelectedRecord] = useState(null)
  const [fetchingRecords, setFetchingRecords] = useState(false)
  const [hasSearched, setHasSearched] = useState(false)
  const [clientData, setClientData] = useState(initialClientData)
  const [minutesEstablishmentData, setMinutesEstablishmentData] = useState(initialMinutesEstablishmentData)
  const [legalEstablishmentData, setLegalEstablishmentData] = useState(initialLegalEstablishmentData)
  const [syndicateShopData, setSyndicateShopData] = useState(initialSyndicateShopData)
  const [syndicatePharmacistData, setSyndicatePharmacistData] = useState(initialSyndicatePharmacistData)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [sortOrder, setSortOrder] = useState('newest_first') // newest_first | oldest_first

  const sortedRecords = useMemo(() => {
    let list = savedRecords
    if (selectedOption?.id) {
      list = list.filter((r) => r.consultation_type === selectedOption.id)
    }
    const dateKey = (r) => (r.updated_at || r.created_at || '').toString()
    const sorted = [...list].sort((a, b) => dateKey(b).localeCompare(dateKey(a)))
    return sortOrder === 'oldest_first' ? sorted.reverse() : sorted
  }, [savedRecords, sortOrder, selectedOption])

  const fetchSavedRecords = async (search) => {
    const q = (search !== undefined ? search : recordsSearch).trim()
    try {
      setFetchingRecords(true)
      setHasSearched(true)
      const result = await dataApi.getLegalConsultations(q, branchFilter)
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

  const clearForm = () => {
    setSelectedRecord(null)
    setSelectedOption(null)
    setClientData(initialClientData)
    setMinutesEstablishmentData(initialMinutesEstablishmentData)
    setLegalEstablishmentData(initialLegalEstablishmentData)
    setSyndicateShopData(initialSyndicateShopData)
    setSyndicatePharmacistData(initialSyndicatePharmacistData)
    setError('')
    setSuccess('')
  }

  const handleBack = () => {
    clearForm()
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
      if (selectedRecord.consultation_type) {
        const opt = OPTIONS.find(o => o.id === selectedRecord.consultation_type)
        if (opt) setSelectedOption(opt)
      }
      setClientData({ ...initialClientData, ...(selectedRecord.client_data || {}) })
      if (selectedRecord.form_data) {
        const fd = selectedRecord.form_data
        if (fd.syndicateShopData) setSyndicateShopData({ ...initialSyndicateShopData, ...fd.syndicateShopData })
        if (fd.legalEstablishmentData) setLegalEstablishmentData({ ...initialLegalEstablishmentData, ...fd.legalEstablishmentData })
        if (fd.minutesEstablishmentData) setMinutesEstablishmentData({ ...initialMinutesEstablishmentData, ...fd.minutesEstablishmentData })
      }
    }
  }, [selectedRecord])

  useEffect(() => {
    if (selectedOption && !selectedRecord) {
      setClientData(initialClientData)
      if (selectedOption.id === 'minutes-violations') setMinutesEstablishmentData(initialMinutesEstablishmentData)
      if (selectedOption.id === 'legal-consultations-form') setLegalEstablishmentData(initialLegalEstablishmentData)
      if (selectedOption.id === 'syndicate-problems') {
        setSyndicateShopData(initialSyndicateShopData)
        setSyndicatePharmacistData(initialSyndicatePharmacistData)
      }
    }
  }, [selectedOption])

  const handleClientChange = (e) => {
    const { name, value, type, checked } = e.target
    setClientData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }))
  }

  const handleRegister = async (e) => {
    e.preventDefault()
    setError('')
    setSuccess('')
    setLoading(true)
    try {
      const payload = {
        id: selectedRecord?.id,
        consultation_type: selectedOption?.id || '',
        client_data: clientData,
        establishment_data: {},
        form_data: { syndicateShopData, legalEstablishmentData, minutesEstablishmentData },
        price: Number(clientData.service_price || 0),
        paid_amount: Number(clientData.amount_paid || 0),
      }
      if (selectedRecord?.id) {
        const res = await dataApi.updateLegalConsultation(selectedRecord.id, payload)
        if (res?.success) {
          await dataApi.syncFinanceRequestRecord({ moduleKey: 'legal_consultation', requestId: selectedRecord.id, title: 'استشارات قانونية', payload })
          setSuccess('تم تحديث البيانات بنجاح')
          fetchSavedRecords(recordsSearch)
        } else { setError(res?.error || 'فشل في التحديث') }
      } else {
        const res = await dataApi.createLegalConsultation(payload)
        if (res?.success) {
          await dataApi.syncFinanceRequestRecord({ moduleKey: 'legal_consultation', requestId: res.id, title: 'استشارات قانونية', payload })
          setSuccess('تم الحفظ بنجاح')
          setSelectedRecord({ id: res.id })
          fetchSavedRecords(recordsSearch)
        } else { setError(res?.error || 'فشل في الحفظ') }
      }
    } catch (err) { setError(err?.message || 'فشل في الحفظ') }
    finally { setLoading(false) }
  }


  const handleMinutesEstablishmentChange = (e) => {
    const { name, value, type, checked } = e.target
    setMinutesEstablishmentData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }))
  }

  const handleLegalEstablishmentChange = (e) => {
    const { name, value } = e.target
    setLegalEstablishmentData((prev) => ({ ...prev, [name]: value }))
  }

  const handleSyndicateShopChange = (e) => {
    const { name, value, type, checked } = e.target
    setSyndicateShopData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }))
  }

  const handleSyndicatePharmacistChange = (e) => {
    const { name, value, type, checked } = e.target
    setSyndicatePharmacistData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }))
  }

  const renderSyndicateProblemsForm = () => (
    <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-6">
      {error && (
        <div className="mb-4 p-3 rounded-xl bg-red-500/20 border border-red-500/30 text-red-200 text-sm">{error}</div>
      )}
      {success && (
        <div className="mb-4 p-3 rounded-xl bg-green-500/20 border border-green-500/30 text-green-200 text-sm">{success}</div>
      )}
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
                onSearch={(q) => dataApi.getCustomers(q, true)}
                onSelect={(c) => setClientData((p) => ({ ...p, client_name: c.client_name || '', client_address: c.address || '', national_id: c.national_id || '', client_phone: c.phone || '', client_email: c.email || '', client_job: c.job || '', client_role: c.client_classification || '' }))}
                displayField="client_name"
                subField="phone"
                required
              />
            </div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">وظيفة العميل</label><input name="client_job" value={clientData.client_job} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">عنوان العميل</label><input name="client_address" value={clientData.client_address} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">ايميل العميل</label><input name="client_email" type="email" value={clientData.client_email} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">الرقم القومي</label><input name="national_id" value={clientData.national_id} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">تليفون العميل<span className="text-red-500 text-xs mr-0.5">*</span></label><input name="client_phone" value={clientData.client_phone} onChange={handleClientChange} required className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">سعر الخدمة</label><input name="service_price" type="number" step="1" value={clientData.service_price} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="." /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">المبلغ المدفوع</label><input name="amount_paid" type="number" step="1" value={clientData.amount_paid} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="." /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">حالة الطلب</label><input name="order_status" value={clientData.order_status} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">صفة العميل</label><input name="client_role" value={clientData.client_role} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">الموعد المقترح لتنفيذ الخدمة</label><input name="proposed_end_date" type="date" value={clientData.proposed_end_date || ''} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div className="flex items-center gap-2"><input name="tasaheel" type="checkbox" checked={clientData.tasaheel} onChange={handleClientChange} className="rounded" /><label className="text-sm text-slate-400">تساهيل</label></div>
          </div>
          <div><label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات</label><textarea name="notes" value={clientData.notes} onChange={handleClientChange} rows={2} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
        </div>

        <div className="space-y-4 border-t border-slate-600/50 pt-6">
          <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">بيانات المحل</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <AutoCompleteInput
                label="اسم الصيدلية"
                name="pharmacy_name"
                value={syndicateShopData.pharmacy_name}
                onChange={(val) => setSyndicateShopData((p) => ({ ...p, pharmacy_name: val }))}
                onSearch={(q) => dataApi.getEstablishments(q, true)}
                onSelect={(e) => setSyndicateShopData((p) => ({ ...p, pharmacy_name: e.establishment_name || '', address: e.address || '', neighborhood: e.neighborhood || '' }))}
                displayField="establishment_name"
                subField="address"
              />
            </div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">العنوان</label><input name="address" value={syndicateShopData.address} onChange={handleSyndicateShopChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><NeighborhoodSelect name="neighborhood" value={syndicateShopData.neighborhood} onChange={handleSyndicateShopChange} /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">حيازة المحل</label><input name="shop_possession" value={syndicateShopData.shop_possession} onChange={handleSyndicateShopChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">مساحة المحل</label><input name="shop_area" value={syndicateShopData.shop_area} onChange={handleSyndicateShopChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">ارتفاع المحل</label><input name="shop_height" value={syndicateShopData.shop_height} onChange={handleSyndicateShopChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">عدد الادوار</label><input name="floors_count" value={syndicateShopData.floors_count} onChange={handleSyndicateShopChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">اقرب صيدلية</label><input name="nearest_pharmacy" value={syndicateShopData.nearest_pharmacy} onChange={handleSyndicateShopChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">لوكيشن</label><input name="location" value={syndicateShopData.location} onChange={handleSyndicateShopChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">محرر المخالفة</label><input name="violation_editor" value={syndicateShopData.violation_editor} onChange={handleSyndicateShopChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div className="flex items-center gap-2"><input name="license_attempt" type="checkbox" checked={syndicateShopData.license_attempt} onChange={handleSyndicateShopChange} className="rounded" /><label className="text-sm text-slate-400">محاولة ترخيص ؟</label></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">محاولة ترخيص - ملاحظات</label><input name="license_attempt_notes" value={syndicateShopData.license_attempt_notes} onChange={handleSyndicateShopChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div className="flex items-center gap-2"><input name="intruder_committee_shop" type="checkbox" checked={syndicateShopData.intruder_committee_shop} onChange={handleSyndicateShopChange} className="rounded" /><label className="text-sm text-slate-400">لجنة دخلاء؟</label></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">لجنة دخلاء - ملاحظات</label><input name="intruder_committee_shop_notes" value={syndicateShopData.intruder_committee_shop_notes} onChange={handleSyndicateShopChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">حالة الطلب</label><input name="application_status" value={syndicateShopData.application_status} onChange={handleSyndicateShopChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
          </div>
          <div><label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات</label><textarea name="notes" value={syndicateShopData.notes} onChange={handleSyndicateShopChange} rows={3} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
        </div>

        <div className="space-y-4 border-t border-slate-600/50 pt-6">
          <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">بيانات الصيدلى</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div><label className="block text-sm font-medium text-slate-400 mb-1">طالب الترخيص / اسم الصاحب</label><input name="owner_name" value={syndicatePharmacistData.owner_name} onChange={handleSyndicatePharmacistChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">عنوان الصاحب</label><input name="owner_address" value={syndicatePharmacistData.owner_address} onChange={handleSyndicatePharmacistChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">رقم قومي للصاحب</label><input name="owner_national_id" value={syndicatePharmacistData.owner_national_id} onChange={handleSyndicatePharmacistChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">رقم القيد العام</label><input name="general_registration_number" value={syndicatePharmacistData.general_registration_number} onChange={handleSyndicatePharmacistChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">رقم القيد الفرعي</label><input name="sub_registration_number" value={syndicatePharmacistData.sub_registration_number} onChange={handleSyndicatePharmacistChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">النقابة الفرعية</label><div className="flex gap-2"><input name="branch_syndicate" value={syndicatePharmacistData.branch_syndicate} onChange={handleSyndicatePharmacistChange} className="flex-1 px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="اسم" /><input name="branch_syndicate_number" value={syndicatePharmacistData.branch_syndicate_number} onChange={handleSyndicatePharmacistChange} className="w-24 px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="رقم" /></div></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">رقم الموبايل</label><input name="mobile_number" value={syndicatePharmacistData.mobile_number} onChange={handleSyndicatePharmacistChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">ملكيات اخرى</label><input name="other_properties" value={syndicatePharmacistData.other_properties} onChange={handleSyndicatePharmacistChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div className="flex items-center gap-2"><input name="intruder_committee" type="checkbox" checked={syndicatePharmacistData.intruder_committee} onChange={handleSyndicatePharmacistChange} className="rounded" /><label className="text-sm text-slate-400">لجنة دخلاء</label></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">لجنة دخلاء - ملاحظات</label><input name="intruder_committee_notes" value={syndicatePharmacistData.intruder_committee_notes} onChange={handleSyndicatePharmacistChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">سنة التخرج</label><input name="graduation_year" value={syndicatePharmacistData.graduation_year} onChange={handleSyndicatePharmacistChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">البريد الالكتروني</label><input name="email" type="email" value={syndicatePharmacistData.email} onChange={handleSyndicatePharmacistChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
          </div>
        </div>

        <div className="border-t border-slate-600/50 pt-6">
          <button type="submit" disabled={loading} className="w-full py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold disabled:opacity-50">
            التسجيل
          </button>
        </div>
      </form>
    </div>
  )

  const renderLegalConsultationsForm = () => (
    <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-6">
      {error && (
        <div className="mb-4 p-3 rounded-xl bg-red-500/20 border border-red-500/30 text-red-200 text-sm">{error}</div>
      )}
      {success && (
        <div className="mb-4 p-3 rounded-xl bg-green-500/20 border border-green-500/30 text-green-200 text-sm">{success}</div>
      )}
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
                onSearch={(q) => dataApi.getCustomers(q, true)}
                onSelect={(c) => setClientData((p) => ({ ...p, client_name: c.client_name || '', client_address: c.address || '', national_id: c.national_id || '', client_phone: c.phone || '', client_email: c.email || '', client_job: c.job || '', client_role: c.client_classification || '' }))}
                displayField="client_name"
                subField="phone"
                required
              />
            </div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">وظيفة العميل</label><input name="client_job" value={clientData.client_job} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">عنوان العميل</label><input name="client_address" value={clientData.client_address} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">ايميل العميل</label><input name="client_email" type="email" value={clientData.client_email} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">الرقم القومي</label><input name="national_id" value={clientData.national_id} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">تليفون العميل<span className="text-red-500 text-xs mr-0.5">*</span></label><input name="client_phone" value={clientData.client_phone} onChange={handleClientChange} required className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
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
          <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">بيانات المنشأة</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <AutoCompleteInput
                label="اسم المنشأة"
                name="establishment_name"
                value={legalEstablishmentData.establishment_name}
                onChange={(val) => setLegalEstablishmentData((p) => ({ ...p, establishment_name: val }))}
                onSearch={(q) => dataApi.getEstablishments(q, true)}
                onSelect={(e) => setLegalEstablishmentData((p) => ({ ...p, establishment_name: e.establishment_name || '', address: e.address || '', neighborhood: e.neighborhood || '', establishment_status: e.establishment_status || '', owner_name: e.license_holder || '', license_number: e.license_number || '' }))}
                displayField="establishment_name"
                subField="address"
              />
            </div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">العنوان</label><input name="address" value={legalEstablishmentData.address} onChange={handleLegalEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><NeighborhoodSelect name="neighborhood" value={legalEstablishmentData.neighborhood} onChange={handleLegalEstablishmentChange} /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">حالة المنشأة</label><input name="establishment_status" value={legalEstablishmentData.establishment_status} onChange={handleLegalEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">اسم الصاحب</label><input name="owner_name" value={legalEstablishmentData.owner_name} onChange={handleLegalEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">الترخيص</label><input name="license_number" value={legalEstablishmentData.license_number} onChange={handleLegalEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
          </div>
          <div><label className="block text-sm font-medium text-slate-400 mb-1">تفاصيل الاستشارة</label><textarea name="consultation_details" value={legalEstablishmentData.consultation_details} onChange={handleLegalEstablishmentChange} rows={4} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
        </div>

        <div className="border-t border-slate-600/50 pt-6">
          <button type="submit" disabled={loading} className="w-full py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold disabled:opacity-50">
            التسجيل
          </button>
        </div>
      </form>
    </div>
  )

  const renderMinutesViolationsForm = () => (
    <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-6">
      {error && (
        <div className="mb-4 p-3 rounded-xl bg-red-500/20 border border-red-500/30 text-red-200 text-sm">{error}</div>
      )}
      {success && (
        <div className="mb-4 p-3 rounded-xl bg-green-500/20 border border-green-500/30 text-green-200 text-sm">{success}</div>
      )}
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
                onSearch={(q) => dataApi.getCustomers(q, true)}
                onSelect={(c) => setClientData((p) => ({ ...p, client_name: c.client_name || '', client_address: c.address || '', national_id: c.national_id || '', client_phone: c.phone || '', client_email: c.email || '', client_job: c.job || '', client_role: c.client_classification || '' }))}
                displayField="client_name"
                subField="phone"
                required
              />
            </div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">وظيفة العميل</label><input name="client_job" value={clientData.client_job} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">عنوان العميل</label><input name="client_address" value={clientData.client_address} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">ايميل العميل</label><input name="client_email" type="email" value={clientData.client_email} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">الرقم القومي</label><input name="national_id" value={clientData.national_id} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">تليفون العميل<span className="text-red-500 text-xs mr-0.5">*</span></label><input name="client_phone" value={clientData.client_phone} onChange={handleClientChange} required className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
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
          <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">بيانات المنشأة</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <AutoCompleteInput
                label="اسم المنشأة"
                name="establishment_name"
                value={minutesEstablishmentData.establishment_name}
                onChange={(val) => setMinutesEstablishmentData((p) => ({ ...p, establishment_name: val }))}
                onSearch={(q) => dataApi.getEstablishments(q, true)}
                onSelect={(e) => setMinutesEstablishmentData((p) => ({ ...p, establishment_name: e.establishment_name || '', address: e.address || '', neighborhood: e.neighborhood || '', establishment_status: e.establishment_status || '', owner_name: e.license_holder || '', license_number: e.license_number || '' }))}
                displayField="establishment_name"
                subField="address"
              />
            </div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">العنوان</label><input name="address" value={minutesEstablishmentData.address} onChange={handleMinutesEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><NeighborhoodSelect name="neighborhood" value={minutesEstablishmentData.neighborhood} onChange={handleMinutesEstablishmentChange} /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">حالة المنشأة</label><input name="establishment_status" value={minutesEstablishmentData.establishment_status} onChange={handleMinutesEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">اسم الصاحب</label><input name="owner_name" value={minutesEstablishmentData.owner_name} onChange={handleMinutesEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">الترخيص</label><input name="license_number" value={minutesEstablishmentData.license_number} onChange={handleMinutesEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">تاريخ ترك المدير في حالة الغلق</label><input name="director_leave_date" type="date" value={minutesEstablishmentData.director_leave_date || ''} onChange={handleMinutesEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div className="flex items-center gap-2"><input name="register_tasaheel_manager" type="checkbox" checked={minutesEstablishmentData.register_tasaheel_manager} onChange={handleMinutesEstablishmentChange} className="rounded" /><label className="text-sm text-slate-400">هل ترغب في تسجيل مدير تساهيل ؟</label></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">تاريخ المخالفة او المحضر</label><input name="violation_report_date" type="date" value={minutesEstablishmentData.violation_report_date || ''} onChange={handleMinutesEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
          </div>
          <div><label className="block text-sm font-medium text-slate-400 mb-1">تفاصيل المخالفة او المحضر</label><textarea name="violation_report_details" value={minutesEstablishmentData.violation_report_details} onChange={handleMinutesEstablishmentChange} rows={4} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
        </div>

        <div className="border-t border-slate-600/50 pt-6">
          <button type="submit" disabled={loading} className="w-full py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold disabled:opacity-50">
            التسجيل
          </button>
        </div>
      </form>
    </div>
  )

  const renderClientDataForm = () => (
    <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-6">
      {error && (
        <div className="mb-4 p-3 rounded-xl bg-red-500/20 border border-red-500/30 text-red-200 text-sm">{error}</div>
      )}
      {success && (
        <div className="mb-4 p-3 rounded-xl bg-green-500/20 border border-green-500/30 text-green-200 text-sm">{success}</div>
      )}
      <form onSubmit={handleRegister} className="space-y-6">
        <div className="space-y-4">
          <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">بيانات العميل</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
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
              <label className="block text-sm font-medium text-slate-400 mb-1">الرقم القومي</label>
              <input name="national_id" value={clientData.national_id} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-400 mb-1">تليفون العميل<span className="text-red-500 text-xs mr-0.5">*</span></label>
              <input name="client_phone" value={clientData.client_phone} onChange={handleClientChange} required className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-400 mb-1">سعر الخدمة</label>
              <input name="service_price" type="number" step="1" value={clientData.service_price} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="." />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-400 mb-1">المبلغ المدفوع</label>
              <input name="amount_paid" type="number" step="1" value={clientData.amount_paid} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="." />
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
      </form>
    </div>
  )

  const innerContent = (
    <>
        <div className="flex items-center gap-4 mb-6">
          {selectedOption ? (
            <button
              type="button"
              onClick={handleBack}
              className="px-3 py-2 rounded-xl bg-slate-700/70 hover:bg-slate-600 text-slate-300 text-sm font-medium flex items-center gap-2"
            >
              <span aria-hidden>←</span>
              رجوع
            </button>
          ) : null}
          <h1 className="text-2xl font-bold text-white">استشارات قانونية</h1>
        </div>

        {!selectedOption ? (
          <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-8 max-w-2xl">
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
        ) : (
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
                  ) : sortedRecords.length === 0 ? (
                    <p className="text-slate-500 text-sm py-2">لا توجد نتائج للبحث</p>
                  ) : (
                    sortedRecords.map((r) => (
                      <div key={r.id} onClick={() => setSelectedRecord(r)} className={`p-2 rounded-lg cursor-pointer text-sm transition-all ${selectedRecord?.id === r.id ? 'bg-cyan-500/20 border border-cyan-500/40' : 'bg-slate-700/30 hover:bg-slate-700/50 border border-transparent'}`}>
                        {r.client_data?.client_name || r.id?.slice(0, 8)}
                        <span className="text-slate-500 text-xs mr-1">({r.consultation_type || '-'})</span>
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
              {selectedOption?.id === 'minutes-violations'
                ? renderMinutesViolationsForm()
                : selectedOption?.id === 'legal-consultations-form'
                  ? renderLegalConsultationsForm()
                  : selectedOption?.id === 'syndicate-problems'
                    ? renderSyndicateProblemsForm()
                    : renderClientDataForm()}
            </div>
          </div>
        )}
    </>
  )
  if (embedded) {
    return <div className="py-2">{innerContent}</div>
  }
  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900">
      <div className="max-w-7xl mx-auto px-6 py-6">
        {innerContent}
      </div>
    </div>
  )
}

export default LegalConsultations
