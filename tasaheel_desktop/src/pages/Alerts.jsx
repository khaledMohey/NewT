import { useEffect, useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { getAlertsDue, dismissAlert, updatePharmacyLicense } from '../api/dataApi'
import BranchFilter from '../components/BranchFilter'
import { todayLocal } from '../utils/localDate'

const FIELD_LABELS = {
  client_name: 'اسم العميل',
  client_address: 'العنوان',
  client_national_id: 'الرقم القومي',
  client_mobile: 'الجوال',
  client_email: 'البريد الإلكتروني',
  client_job: 'الوظيفة',
  client_role: 'الدور',
  license_type: 'نوع الترخيص',
  service_value: 'قيمة الخدمة',
  amount_paid: 'المبلغ المدفوع',
  proposed_end_date: 'الموعد المقترح لإنهاء الخدمة',
  establishment_id: 'رقم المنشأة',
}

const LOCATION_LABELS = {
  establishment_name: 'اسم المنشأة',
  pharmacy_owner: 'صاحب الصيدلية',
  pharmacy_address: 'عنوان الصيدلية',
  pharmacy_neighborhood: 'حي الصيدلية',
  governorate: 'المحافظة',
  license_number: 'رقم الرخصة',
  license_date: 'تاريخ الرخصة',
  pharmacy_status: 'حالة الصيدلية',
  shop_address: 'عنوان المحل',
  neighborhood: 'الحي',
  property_owner: 'مالك العقار',
  shop_finishing: 'تشطيب المحل',
  has_bathroom: 'يوجد حمام',
  has_water_meter: 'عداد مياه',
  has_electricity_meter: 'عداد كهرباء',
  has_engineering_drawing: 'رسم هندسي',
  shop_area: 'مساحة المحل',
  floors_count: 'عدد الطوابق',
  property_license: 'ترخيص العقار',
  shop_height: 'ارتفاع المحل',
  shop_possession: 'حائز المحل',
  location_link: 'رابط الموقع',
  location_notes: 'ملاحظات الموقع',
  owner_name: 'اسم صاحب الرخصة',
  owner_address: 'عنوان صاحب الرخصة',
  owner_national_id: 'الرقم القومي لصاحب الرخصة',
  general_registration_number: 'رقم القيد العام',
  sub_registration_number: 'رقم القيد الفرعي',
  professional_license: 'الرخصة المهنية',
  owner_mobile: 'جوال صاحب الرخصة',
  other_properties: 'عقارات أخرى',
  graduation_year: 'سنة التخرج',
  owner_email: 'بريد صاحب الرخصة',
  hospital_name: 'اسم المستشفى',
  hospital_manager: 'مدير المستشفى',
  authorized_person_name: 'اسم الشخص المفوض',
  hospital_address: 'عنوان المستشفى',
  hospital_neighborhood: 'حي المستشفى',
  hospital_governorate: 'محافظة المستشفى',
  hospital_license_number: 'رقم ترخيص المستشفى',
  hospital_beds_count: 'عدد الأسرة',
  hospital_location: 'موقع المستشفى',
  license_applicant: 'مقدم طلب الرخصة',
  warehouse_name: 'اسم المخزن',
  shop_condition: 'حالة المحل',
  request_status: 'حالة الطلب',
  envelope_send_date: 'تاريخ إرسال المظروف',
  has_license_request: 'يوجد طلب ترخيص',
  has_criminal_record: 'يوجد صحيفة حسن سير',
  has_postal_order: 'يوجد حوالة بريدية',
  has_birth_certificate: 'يوجد شهادة ميلاد',
  has_national_id_copy: 'يوجد صورة بطاقة',
  first_inspection_date: 'تاريخ المعاينة الأولى',
  first_inspection_notes: 'ملاحظات المعاينة الأولى',
  second_inspection_date: 'تاريخ المعاينة الثانية',
  second_inspection_notes: 'ملاحظات المعاينة الثانية',
  entry_committee: 'لجنة الدخول',
}

const DAYS_OPTIONS = [
  { value: 7, label: '7 أيام قادمة' },
  { value: 30, label: '30 يوم قادمة' },
  { value: 90, label: '90 يوم قادمة' },
]

const MANAGER_PHARMACY_FORM_LABELS = {
  registration_type: 'نوع التسجيل',
  owner_name: 'اسم الصاحب',
  pharmacist_name: 'اسم المدير',
  pharmacist_address: 'عنوان المدير',
  pharmacist_phone: 'هاتف المدير',
  pharmacist_governorate: 'محافظة المدير',
  pharmacist_general_syndicate_number: 'رقم قيد النقابة',
  pharmacist_professional_license_number: 'رقم ترخيص مزاولة المهنة',
  pharmacy_name: 'اسم الصيدلية',
  pharmacy_address: 'عنوان الصيدلية',
  pharmacy_owner_phone: 'هاتف صاحب الصيدلية',
  source_pharmacy_request_id: 'مرجع طلب الصيدلية',
  source_pharmacist_request_id: 'مرجع طلب المدير',
  service_type: 'نوع الخدمة',
  manager_needed_date: 'التاريخ المطلوب للمدير',
  available_register_date: 'متاح التسجيل إمتى',
  registration_status: 'حالة التسجيل',
  salary_requested: 'الراتب المطلوب',
  registration_kind: 'نوع التسجيل (دائم/موقت/فتح وغلق)',
  salary: 'المرتب المعروض',
  notes: 'ملاحظات',
  establishment_id: 'رقم المنشأة',
}
const MANAGER_PHARMACY_SERVICE_LABELS = { temporary: 'مدير مؤقت', permanent: 'مدير دائم' }
const MANAGER_REGISTRATION_TYPE_LABELS = { pharmacy: 'صيدليات', owner: 'صاحب', pharmacist: 'مدير' }
const MANAGER_REGISTRATION_STATUS_LABELS = {
  first_time: 'أول مرة يسجل',
  registered_before: 'سجّل قبل كده',
}
const MANAGER_REGISTRATION_KIND_LABELS = {
  permanent: 'دائم',
  temporary: 'موقت',
  open_close: 'فتح / غلق',
  open: 'فتح',
  close: 'غلق',
}

const MODULE_CONFIG = {
  pharmacy_licenses: { title: 'تراخيص الصيدليات والمخازن', path: '/pharmacy-licenses' },
  marketing_orders: { title: 'تساهيل تسويق طلبات', path: '/marketing-orders' },
  marketing_offers: { title: 'تساهيل تسويق عروض', path: '/marketing-offers' },
  certificates: { title: 'الشهادات والفواتير', path: '/certificates' },
  legal_consultations: { title: 'استشارات قانونية', path: '/legal-consultations' },
  manager_registration_pharmacy: { title: 'تسجيل مدير', path: '/manager-registration/alerts' },
}

const formatDate = (s) => {
  if (!s) return ''
  try {
    const d = new Date(s.replace(/\//g, '-'))
    if (Number.isNaN(d.getTime())) return s
    return d.toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' })
  } catch {
    return s
  }
}

const toDateKey = (s) => {
  if (!s) return ''
  return String(s).replace(/\//g, '-').slice(0, 10)
}

const isLicenseIssueAlert = (item) => item?.sectionKey === 'pharmacy_licenses' && item?.alert_kind === 'license_issue'

const getDisplayName = (item) => {
  if (item?.sectionKey === 'manager_registration_pharmacy' || item?.module_key === 'manager_registration_pharmacy') {
    try {
      const fd = typeof item?.form_data === 'string' ? JSON.parse(item?.form_data || '{}') : item?.form_data || {}
      return fd.owner_name || fd.pharmacist_name || fd.pharmacy_name || item?.client_name || ''
    } catch {
      return item?.client_name || ''
    }
  }
  if (item?.module_key === 'pharmacy_licenses') {
    try {
      const ld = typeof item?.location_data === 'string' ? JSON.parse(item?.location_data || '{}') : item?.location_data || {}
      return ld.owner_name || item?.client_name || ld.pharmacy_owner || ld.license_applicant || ''
    } catch {
      return item?.client_name || ''
    }
  }
  return item?.client_name || item?.sub_label || 'بدون اسم'
}

const Alerts = () => {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [branchFilter, setBranchFilter] = useState(null)
  const [daysAhead, setDaysAhead] = useState(90)
  const [viewMode, setViewMode] = useState('list') // list | calendar
  const [calendarMonth, setCalendarMonth] = useState(new Date())
  const [data, setData] = useState({
    pharmacy_licenses: [], marketing_orders: [], marketing_offers: [],
    certificates: [], legal_consultations: [], manager_registration_pharmacy: [],
  })
  const [selectedItem, setSelectedItem] = useState(null) // item عند الضغط على عرض
  const [calendarDateFilter, setCalendarDateFilter] = useState(null) // YYYY-MM-DD عند النقر على تاريخ

  const loadAlerts = async () => {
    setLoading(true)
    try {
      const res = await getAlertsDue({ days: daysAhead, branch: branchFilter || '' })
      setData(res || {
        pharmacy_licenses: [], marketing_orders: [], marketing_offers: [],
        certificates: [], legal_consultations: [], manager_registration_pharmacy: [],
      })
    } catch {
      setData({
        pharmacy_licenses: [], marketing_orders: [], marketing_offers: [],
        certificates: [], legal_consultations: [], manager_registration_pharmacy: [],
      })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadAlerts()
  }, [branchFilter, daysAhead])

  useEffect(() => {
    const id = setInterval(() => {
      loadAlerts()
    }, 60000)
    return () => clearInterval(id)
  }, [branchFilter, daysAhead])

  const handleDismiss = async (moduleKey, recordId) => {
    try {
      await dismissAlert(moduleKey, recordId)
      await loadAlerts()
    } catch (e) {
      console.error(e)
    }
  }

  const handleMarkLicenseIssued = async (item) => {
    try {
      const recordId = item?.record_id || (typeof item?.id === 'string' ? item.id.split('__')[0] : item?.id)
      if (!recordId) return
      let ld = {}
      try {
        ld = typeof item?.location_data === 'string' ? JSON.parse(item.location_data || '{}') : (item?.location_data || {})
      } catch {
        ld = {}
      }
      const payloadLocation = {
        ...ld,
        license_issued_done: true,
        license_issued_done_at: todayLocal(),
      }
      const res = await updatePharmacyLicense(recordId, { location_data: JSON.stringify(payloadLocation) })
      if (res?.success === false) return
      await loadAlerts()
      if (selectedItem?.id === item?.id) setSelectedItem(null)
    } catch (e) {
      console.error(e)
    }
  }

  const SECTIONS = ['pharmacy_licenses', 'marketing_orders', 'marketing_offers', 'certificates', 'legal_consultations', 'manager_registration_pharmacy']

  const allItems = useMemo(() => {
    const items = []
    SECTIONS.forEach((sectionKey) => {
      let list = data[sectionKey] || []
      if (calendarDateFilter) {
        list = list.filter((r) => toDateKey(r.proposed_end_date) === calendarDateFilter)
      }
      list.forEach((r) => {
        const mk = r.module_key || sectionKey
        items.push({
          ...r,
          sectionKey,
          dismiss_module_key: mk,
          dateKey: toDateKey(r.proposed_end_date),
        })
      })
    })
    return items.sort((a, b) => (a.dateKey || '').localeCompare(b.dateKey || ''))
  }, [data, calendarDateFilter])

  const getSectionItems = (sectionKey) => {
    let list = data[sectionKey] || []
    if (calendarDateFilter) {
      list = list.filter((r) => toDateKey(r.proposed_end_date) === calendarDateFilter)
    }
    return list
  }

  const handleCalendarDateClick = (cell) => {
    if (cell.events?.length) {
      setViewMode('list')
      setCalendarDateFilter(cell.dateKey)
    }
  }

  const clearDateFilter = () => {
    setCalendarDateFilter(null)
  }

  const calendarEvents = useMemo(() => {
    const byDate = {}
    allItems.forEach((item) => {
      const k = item.dateKey
      if (!k) return
      if (!byDate[k]) byDate[k] = []
      byDate[k].push(item)
    })
    return byDate
  }, [allItems])

  const totalCount = allItems.length

  const year = calendarMonth.getFullYear()
  const month = calendarMonth.getMonth()
  const firstDay = new Date(year, month, 1).getDay()
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const startOffset = (firstDay + 6) % 7
  const cells = []
  for (let i = 0; i < startOffset; i++) cells.push(null)
  for (let d = 1; d <= daysInMonth; d++) {
    const dKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    cells.push({ day: d, dateKey: dKey, events: calendarEvents[dKey] || [] })
  }

  const goPrevMonth = () => setCalendarMonth(new Date(year, month - 1))
  const goNextMonth = () => setCalendarMonth(new Date(year, month + 1))

  return (
    <div className="min-h-screen relative overflow-hidden">
      <div
        className="absolute inset-0 bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900"
        style={{ backgroundSize: '400% 400%', animation: 'gradient-shift 20s ease infinite' }}
      />
      <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-cyan-500/15 rounded-full blur-3xl" />
      <div className="absolute bottom-0 left-0 w-[400px] h-[400px] bg-amber-600/10 rounded-full blur-3xl" />

      <div className="relative z-10 max-w-6xl mx-auto px-6 py-8">
        {/* Header */}
        <div
          className="mb-6 p-6 rounded-2xl border border-white/10"
          style={{
            background: 'linear-gradient(135deg, rgba(15, 23, 42, 0.85) 0%, rgba(30, 41, 59, 0.6) 100%)',
            backdropFilter: 'blur(20px)',
            boxShadow: '0 8px 32px -8px rgba(0, 0, 0, 0.4)',
          }}
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-white">التنبيهات</h1>
              <p className="text-slate-400 text-sm mt-1">
                الطلبات التي موعد انتهائها/تنفيذها قريب
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <BranchFilter value={branchFilter} onChange={setBranchFilter} inline />
              <div className="flex items-center gap-2">
                <label className="text-sm font-medium text-slate-300">الفترة</label>
                <select
                  value={daysAhead}
                  onChange={(e) => setDaysAhead(Number(e.target.value))}
                  className="px-3 py-2.5 bg-slate-800/50 border border-slate-600/50 rounded-xl text-white text-sm focus:outline-none focus:border-cyan-500"
                >
                  {DAYS_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex rounded-xl overflow-hidden border border-slate-600/50">
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  className={`px-4 py-2.5 text-sm font-medium transition-colors ${viewMode === 'list'
                    ? 'bg-cyan-500/30 text-cyan-200 border-cyan-400/50'
                    : 'bg-slate-800/50 text-slate-400 hover:text-white'}`}
                >
                  قائمة
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('calendar')}
                  className={`px-4 py-2.5 text-sm font-medium transition-colors ${viewMode === 'calendar'
                    ? 'bg-cyan-500/30 text-cyan-200 border-cyan-400/50'
                    : 'bg-slate-800/50 text-slate-400 hover:text-white'}`}
                >
                  تقويم
                </button>
              </div>
            </div>
          </div>
            {totalCount > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <div className="px-4 py-2 rounded-xl bg-amber-500/10 border border-amber-500/20 inline-flex items-center gap-2">
                <span className="text-amber-200 font-medium">{totalCount}</span>
                <span className="text-slate-400 text-sm">طلب بانتظار الإنجاز</span>
              </div>
              {calendarDateFilter && (
                <button
                  type="button"
                  onClick={clearDateFilter}
                  className="px-3 py-1.5 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 text-slate-300 text-sm flex items-center gap-2"
                >
                  إلغاء فلتر التاريخ: {formatDate(calendarDateFilter)}
                  <span>×</span>
                </button>
              )}
            </div>
          )}
        </div>

        {loading ? (
          <div className="text-center py-12 text-slate-400">جاري التحميل...</div>
        ) : viewMode === 'list' ? (
          <div className="space-y-8 flex flex-col lg:flex-row lg:gap-6">
            <div className="flex-1 min-w-0 space-y-6">
              {SECTIONS.map((sectionKey) => {
                const items = getSectionItems(sectionKey)
                if (items.length === 0) return null
                const cfg = MODULE_CONFIG[sectionKey]
                return (
                  <div
                    key={sectionKey}
                    className="rounded-2xl border border-white/10 overflow-hidden"
                    style={{
                      background: 'linear-gradient(135deg, rgba(30, 41, 59, 0.6) 0%, rgba(15, 23, 42, 0.8) 100%)',
                      backdropFilter: 'blur(12px)',
                    }}
                  >
                    <div className="px-5 py-4 border-b border-slate-600/30 flex items-center justify-between">
                      <h2 className="text-lg font-bold text-white flex items-center gap-2">
                        <span className="w-1 h-6 rounded-full bg-gradient-to-b from-cyan-500 to-blue-600" />
                        {cfg?.title || sectionKey}
                      </h2>
                      <button
                        type="button"
                        data-app-route={cfg?.path || '/'}
                        onClick={() => navigate(cfg?.path || '/')}
                        className="text-sm text-cyan-400 hover:text-cyan-300"
                      >
                        فتح الصفحة
                      </button>
                    </div>
                    <ul className="divide-y divide-slate-600/30">
                      {items.map((item) => {
                        const dismissKey = item.module_key || sectionKey
                        const subTitle = item.sub_label || item.license_type || item.order_type || item.certificate_type || item.consultation_type || ''
                        const issueAlert = isLicenseIssueAlert(item)
                        return (
                          <li
                            key={`${sectionKey}-${item.id}`}
                            className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 hover:bg-slate-700/20 transition-colors ${selectedItem?.id === item.id && selectedItem?.sectionKey === sectionKey ? 'bg-cyan-500/10 border-r-2 border-cyan-500' : ''}`}
                          >
                            <div className="flex-1 min-w-0">
                              <p className="font-medium text-white truncate">{getDisplayName(item) || 'بدون اسم'}</p>
                              <p className="text-slate-400 text-sm mt-0.5">
                                {subTitle && <span>{subTitle} · </span>}
                                {sectionKey === 'manager_registration_pharmacy' && item.created_at ? (
                                  <>
                                    من <span className="text-slate-300">{formatDate(item.created_at)}</span>
                                    {' '}حتى نهاية{' '}
                                    <span className="text-amber-300">{formatDate(item.proposed_end_date)}</span>
                                  </>
                                ) : (
                                  <>
                                    {issueAlert ? 'موعد تنبيه الصدور:' : 'الموعد المقترح:'}{' '}
                                    <span className="text-amber-300">{formatDate(item.proposed_end_date)}</span>
                                  </>
                                )}
                              </p>
                            </div>
                            <div className="flex items-center gap-3 shrink-0">
                              <button
                                type="button"
                                onClick={() => setSelectedItem({ ...item, sectionKey, dismiss_module_key: item.module_key || sectionKey })}
                                className="px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-slate-300 text-sm hover:bg-slate-600/50 hover:text-white transition-colors"
                              >
                                عرض
                              </button>
                              {issueAlert ? (
                                <button
                                  type="button"
                                  onClick={() => handleMarkLicenseIssued(item)}
                                  className="px-4 py-2 rounded-xl bg-emerald-600/30 border border-emerald-500/40 text-emerald-200 text-sm hover:bg-emerald-500/40 hover:text-white transition-colors"
                                >
                                  تم الصدور
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleDismiss(dismissKey, item.id)}
                                  className="px-4 py-2 rounded-xl bg-emerald-600/30 border border-emerald-500/40 text-emerald-200 text-sm hover:bg-emerald-500/40 hover:text-white transition-colors"
                                >
                                  {sectionKey === 'manager_registration_pharmacy' ? 'حذف التنبيه' : 'تم'}
                                </button>
                              )}
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                )
              })}

              {totalCount === 0 && (
                <div
                  className="rounded-2xl border border-slate-600/30 p-12 text-center"
                  style={{
                    background: 'linear-gradient(135deg, rgba(30, 41, 59, 0.6) 0%, rgba(15, 23, 42, 0.8) 100%)',
                  }}
                >
                  <p className="text-slate-400">لا توجد تنبيهات لهذه الفترة</p>
                  <p className="text-slate-500 text-sm mt-1">ستظهر هنا الطلبات التي موعد انتهائها قريب</p>
                </div>
              )}
            </div>

            {/* لوحة تفاصيل الطلب */}
            {selectedItem && (
              <div
                className="lg:w-[420px] shrink-0 rounded-2xl border border-white/10 overflow-hidden"
                style={{
                  background: 'linear-gradient(135deg, rgba(30, 41, 59, 0.8) 0%, rgba(15, 23, 42, 0.9) 100%)',
                  backdropFilter: 'blur(12px)',
                }}
              >
                <div className="px-5 py-4 border-b border-slate-600/30 flex items-center justify-between">
                  <h3 className="text-lg font-bold text-white">بيانات الطلب</h3>
                  <button
                    type="button"
                    onClick={() => setSelectedItem(null)}
                    className="p-2 rounded-lg text-slate-400 hover:bg-slate-700/50 hover:text-white"
                  >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>
                <div className="p-5 max-h-[70vh] overflow-y-auto space-y-3">
                  {selectedItem.sectionKey === 'pharmacy_licenses' ? (
                    <>
                      {Object.entries(FIELD_LABELS).map(([key, label]) => {
                        if (key === 'location_data') return null
                        const val = selectedItem[key]
                        if (val === undefined || val === null || val === '') return null
                        return (
                          <div key={key} className="border-b border-slate-600/20 pb-2">
                            <p className="text-xs text-slate-500 mb-0.5">{label}</p>
                            <p className="text-white text-sm break-words">{String(val)}</p>
                          </div>
                        )
                      })}
                      {selectedItem.location_data && (() => {
                        try {
                          const ld = typeof selectedItem.location_data === 'string' ? JSON.parse(selectedItem.location_data) : selectedItem.location_data
                          if (!ld || typeof ld !== 'object') return null
                          const entries = Object.entries(ld).filter(([, v]) => v !== undefined && v !== null && (typeof v !== 'boolean' || v) && (typeof v !== 'string' || v.trim() !== ''))
                          if (entries.length === 0) return null
                          return (
                            <div className="mt-4 pt-4 border-t border-slate-600/30">
                              <p className="text-sm font-medium text-cyan-300 mb-2">بيانات الموقع والاستيفاء</p>
                              {entries.map(([k, v]) => (
                                <div key={k} className="border-b border-slate-600/20 pb-2 mb-2">
                                  <p className="text-xs text-slate-500 mb-0.5">{LOCATION_LABELS[k] || k}</p>
                                  <p className="text-white text-sm break-words">{typeof v === 'boolean' ? (v ? 'نعم' : 'لا') : String(v)}</p>
                                </div>
                              ))}
                            </div>
                          )
                        } catch { return null }
                      })()}
                    </>
                  ) : (
                    (() => {
                      const blocks = [
                        ['client_data', 'بيانات العميل'],
                        ['establishment_data', 'بيانات المنشأة'],
                        ['order_data', 'بيانات الطلب'],
                        ['store_data', 'بيانات المحل'],
                        ['holder_data', 'بيانات الحائز'],
                        ['pharmacist_data', 'بيانات الصيدلي'],
                        ['request_data', 'بيانات الطلب'],
                        ['form_data', 'بيانات النموذج'],
                      ]
                      const formLabels = selectedItem.sectionKey === 'manager_registration_pharmacy' ? MANAGER_PHARMACY_FORM_LABELS : {}
                      return blocks.map(([key, title]) => {
                        const raw = selectedItem[key]
                        if (!raw) return null
                        try {
                          const obj = typeof raw === 'string' ? JSON.parse(raw) : raw
                          if (!obj || typeof obj !== 'object') return null
                          const entries = Object.entries(obj).filter(([, v]) => v !== undefined && v !== null && (typeof v !== 'boolean' || v) && (typeof v !== 'string' || v.trim() !== ''))
                          if (entries.length === 0) return null
                          return (
                            <div key={key} className="border-t border-slate-600/30 pt-3 mt-3">
                              <p className="text-sm font-medium text-cyan-300 mb-2">{title}</p>
                              {entries.map(([k, v]) => (
                                <div key={k} className="border-b border-slate-600/20 pb-2 mb-2">
                                  <p className="text-xs text-slate-500 mb-0.5">{formLabels[k] || k}</p>
                                  <p className="text-white text-sm break-words">
                                    {typeof v === 'boolean' ? (v ? 'نعم' : 'لا') : (selectedItem.sectionKey === 'manager_registration_pharmacy' && k === 'service_type' ? (MANAGER_PHARMACY_SERVICE_LABELS[v] || v) : selectedItem.sectionKey === 'manager_registration_pharmacy' && k === 'registration_type' ? (MANAGER_REGISTRATION_TYPE_LABELS[v] || v) : selectedItem.sectionKey === 'manager_registration_pharmacy' && k === 'registration_status' ? (MANAGER_REGISTRATION_STATUS_LABELS[v] || v) : selectedItem.sectionKey === 'manager_registration_pharmacy' && k === 'registration_kind' ? (MANAGER_REGISTRATION_KIND_LABELS[v] || v) : String(v))}
                                  </p>
                                </div>
                              ))}
                            </div>
                          )
                        } catch { return null }
                      }).filter(Boolean)
                    })()
                  )}
                </div>
                <div className="px-5 py-4 border-t border-slate-600/30 flex gap-3">
                  {isLicenseIssueAlert(selectedItem) ? (
                    <button
                      type="button"
                      onClick={() => handleMarkLicenseIssued(selectedItem)}
                      className="flex-1 px-4 py-2.5 rounded-xl bg-emerald-600/30 border border-emerald-500/40 text-emerald-200 text-sm hover:bg-emerald-500/40 font-medium"
                    >
                      تم الصدور
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleDismiss(selectedItem.dismiss_module_key || selectedItem.module_key || selectedItem.sectionKey, selectedItem.id)}
                      className="flex-1 px-4 py-2.5 rounded-xl bg-emerald-600/30 border border-emerald-500/40 text-emerald-200 text-sm hover:bg-emerald-500/40 font-medium"
                    >
                      {selectedItem.sectionKey === 'manager_registration_pharmacy' ? 'حذف التنبيه' : 'تم'}
                    </button>
                  )}
                  <button
                    type="button"
                    data-app-route={MODULE_CONFIG[selectedItem.sectionKey]?.path || '/'}
                    onClick={() => navigate(MODULE_CONFIG[selectedItem.sectionKey]?.path || '/')}
                    className="px-4 py-2.5 rounded-xl bg-slate-700/50 border border-slate-600/50 text-slate-300 text-sm hover:bg-slate-600/50"
                  >
                    فتح الصفحة
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          /* Calendar View */
          <div
            className="rounded-2xl border border-white/10 overflow-hidden"
            style={{
              background: 'linear-gradient(135deg, rgba(30, 41, 59, 0.6) 0%, rgba(15, 23, 42, 0.8) 100%)',
              backdropFilter: 'blur(12px)',
            }}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-600/30">
              <button
                type="button"
                onClick={goPrevMonth}
                className="p-2 rounded-lg text-slate-400 hover:bg-slate-700/50 hover:text-white"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                </svg>
              </button>
              <h2 className="text-lg font-bold text-white">
                {calendarMonth.toLocaleDateString('ar-EG', { year: 'numeric', month: 'long' })}
              </h2>
              <button
                type="button"
                onClick={goNextMonth}
                className="p-2 rounded-lg text-slate-400 hover:bg-slate-700/50 hover:text-white"
              >
                <svg className="w-5 h-5 rotate-180" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                </svg>
              </button>
            </div>
            <div className="p-4">
              <div className="grid grid-cols-7 gap-1 text-center text-slate-400 text-xs mb-2">
                {['الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت', 'الأحد'].map((d) => (
                  <div key={d} className="py-2 font-medium">{d}</div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1">
                {cells.map((cell, i) =>
                  cell === null ? (
                    <div key={`e-${i}`} className="aspect-square" />
                  ) : (
                    <div
                      key={cell.dateKey}
                      role="button"
                      tabIndex={0}
                      onClick={() => handleCalendarDateClick(cell)}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') handleCalendarDateClick(cell) }}
                      className={`aspect-square rounded-xl flex flex-col items-center justify-center text-sm transition-colors ${
                        cell.events.length
                          ? 'bg-amber-500/20 border border-amber-500/40 text-amber-200 cursor-pointer hover:bg-amber-500/30'
                          : 'text-slate-500'
                      }`}
                      title={cell.events.length ? `انقر لعرض ${cell.events.length} طلب` : ''}
                    >
                      <span>{cell.day}</span>
                      {cell.events.length > 0 && (
                        <span className="text-xs mt-0.5 font-medium">{cell.events.length}</span>
                      )}
                    </div>
                  )
                )}
              </div>
            </div>
            {totalCount > 0 && (
              <div className="px-5 py-4 border-t border-slate-600/30">
                <p className="text-slate-400 text-sm">
                  انقر على التاريخ لفتح القائمة وعرض الطلبات، ثم اضغط &quot;عرض&quot; لرؤية التفاصيل و&quot;تم&quot; عند الإنجاز.
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export default Alerts
