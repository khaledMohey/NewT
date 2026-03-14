import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  getCertificates,
  getEmployeeAttendanceLogs,
  getEngineeringDrawingRequests,
  getEstablishments,
  getFacilitySearchRequests,
  getFinanceRequests,
  getLegalConsultations,
  getLicensedWarehouseMarketings,
  getMarketingOrders,
  getPharmacistRegistrations,
  getPharmacyLicenses,
  getPharmacyMarketingSales,
  getPlaceWarehouseMarketings,
  getClinicMedicalCenterMarketings,
  getPreliminaryInspections,
} from '../api/dataApi'
import BranchFilter from '../components/BranchFilter'

const PERIODS = [
  { id: 'today', label: 'اليوم' },
  { id: 'week', label: 'هذا الأسبوع' },
  { id: 'month', label: 'هذا الشهر' },
  { id: 'custom', label: 'فترة مخصصة' },
]

const MODULE_LABELS = {
  pharmacy_marketing_sale: 'تسويق صيدلية',
  preliminary_inspection_sale: 'معاينة أولية',
  licensed_warehouse_marketing: 'تسويق مخزن مرخص',
  place_warehouse_marketing: 'مكان يصلح مخزن',
  clinic_medical_center_marketing: 'تسويق عيادة / مركز طبي',
  pharmacist_registration: 'تسجيل صيدلي',
  engineering_drawing_request: 'رسم هندسي',
  facility_search_request: 'البحث عن',
  marketing_order: 'تسويق طلبات',
  certificate: 'شهادات',
  legal_consultation: 'استشارات قانونية',
  establishment: 'قوائم المنشآت',
  pharmacy_license: 'تراخيص الصيدليات/المخازن',
}

const toDateOnly = (v) => {
  if (!v) return ''
  try {
    return new Date(v).toISOString().slice(0, 10)
  } catch {
    return ''
  }
}

const toDateTime = (v) => {
  if (!v) return null
  const d = new Date(v)
  if (Number.isNaN(d.getTime())) return null
  return d
}

const isInRange = (dateValue, fromDate, toDate) => {
  const d = toDateOnly(dateValue)
  if (!d) return false
  if (fromDate && d < fromDate) return false
  if (toDate && d > toDate) return false
  return true
}

const ActivityData = () => {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(false)
  const [status, setStatus] = useState('')
  const [branchFilter, setBranchFilter] = useState(null)
  const [period, setPeriod] = useState('today')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [search, setSearch] = useState('')
  const [sortOrder, setSortOrder] = useState('newest_first') // newest_first | oldest_first

  const [requests, setRequests] = useState([])
  const [attendanceLogs, setAttendanceLogs] = useState([])

  const loadData = async () => {
    setLoading(true)
    setStatus('')
    try {
      const [
        pms,
        pis,
        lwm,
        pwm,
        cmcm,
        regs,
        drawings,
        facilities,
        attendance,
        financeReqs,
        certs,
        legal,
        marketingOrders,
        establishments,
        pharmacyLicenses,
      ] = await Promise.all([
        getPharmacyMarketingSales('', branchFilter),
        getPreliminaryInspections('', branchFilter),
        getLicensedWarehouseMarketings('', branchFilter),
        getPlaceWarehouseMarketings('', branchFilter),
        getClinicMedicalCenterMarketings('', branchFilter),
        getPharmacistRegistrations('', branchFilter),
        getEngineeringDrawingRequests('', branchFilter),
        getFacilitySearchRequests('', '', branchFilter),
        getEmployeeAttendanceLogs('', branchFilter),
        getFinanceRequests('', '', '', branchFilter),
        getCertificates('', branchFilter),
        getLegalConsultations('', branchFilter),
        getMarketingOrders('', branchFilter),
        getEstablishments('', false, branchFilter),
        getPharmacyLicenses('', branchFilter),
      ])

      const getDisplayName = (x) =>
        x?.client_data?.client_name ||
        (x?.client_data && typeof x.client_data === 'object' && x.client_data.client_name) ||
        x?.pharmacist_data?.pharmacist_name ||
        x?.pharmacist_data?.name ||
        x?.holder_data?.holder_name ||
        x?.store_data?.pharmacy_name ||
        x?.establishment_name ||
        x?.client_name ||
        ''

      const normalize = (items, moduleKey) =>
        (Array.isArray(items) ? items : []).map((x) => ({
          id: x.id,
          module_key: moduleKey,
          title: MODULE_LABELS[moduleKey] || moduleKey,
          customer_name: getDisplayName(x),
          created_at: x.created_at,
          updated_at: x.updated_at,
        }))

      const allRequests = [
        ...normalize(pms, 'pharmacy_marketing_sale'),
        ...normalize(pis, 'preliminary_inspection_sale'),
        ...normalize(lwm, 'licensed_warehouse_marketing'),
        ...normalize(pwm, 'place_warehouse_marketing'),
        ...normalize(cmcm, 'clinic_medical_center_marketing'),
        ...normalize(regs, 'pharmacist_registration'),
        ...normalize(drawings, 'engineering_drawing_request'),
        ...normalize(facilities, 'facility_search_request'),
        ...normalize(marketingOrders, 'marketing_order'),
        ...normalize(certs, 'certificate'),
        ...normalize(legal, 'legal_consultation'),
        ...normalize(establishments, 'establishment'),
        ...normalize(pharmacyLicenses, 'pharmacy_license'),
      ]

      const financeMap = new Map((Array.isArray(financeReqs) ? financeReqs : []).map((r) => [`${r.module_key}::${r.request_id}`, r]))
      const merged = allRequests.map((r) => {
        const f = financeMap.get(`${r.module_key}::${r.id}`)
        return {
          ...r,
          status: f?.status || '',
          price: Number(f?.price || 0),
          paid_amount: Number(f?.paid_amount || 0),
          remaining_amount: Number(f?.remaining_amount || 0),
        }
      })

      setRequests(merged)
      setAttendanceLogs(Array.isArray(attendance) ? attendance : [])
    } catch (err) {
      setStatus(err?.message || 'حدث خطأ أثناء تحميل بيانات النشاط')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [branchFilter])

  const s = search.trim().toLowerCase()
  useEffect(() => {
    const now = new Date()
    const end = now.toISOString().slice(0, 10)
    const start = new Date(now)
    if (period === 'today') {
      setFromDate(end)
      setToDate(end)
      return
    }
    if (period === 'week') {
      start.setDate(now.getDate() - 6)
      setFromDate(start.toISOString().slice(0, 10))
      setToDate(end)
      return
    }
    if (period === 'month') {
      start.setDate(now.getDate() - 29)
      setFromDate(start.toISOString().slice(0, 10))
      setToDate(end)
      return
    }
  }, [period])

  const filteredRequests = useMemo(() => {
    const dateFiltered = requests.filter((r) => isInRange(r.updated_at || r.created_at, fromDate, toDate))
    if (!s) return dateFiltered
    return dateFiltered.filter((r) => {
      const text = `${r.customer_name || ''} ${r.title || ''} ${r.module_key || ''} ${r.id || ''}`.toLowerCase()
      return text.includes(s)
    })
  }, [requests, fromDate, toDate, s])

  const filteredAttendance = useMemo(() => {
    const dateFiltered = attendanceLogs.filter((l) => isInRange(l.work_date || l.created_at, fromDate, toDate))
    if (!s) return dateFiltered
    return dateFiltered.filter((l) => {
      const text = `${l.employee_name || ''} ${l.employee_id || ''} ${l.work_date || ''}`.toLowerCase()
      return text.includes(s)
    })
  }, [attendanceLogs, fromDate, toDate, s])

  const timeline = useMemo(() => {
    const reqEvents = filteredRequests.flatMap((r) => {
      const events = []
      if (r.created_at) {
        events.push({
          key: `${r.module_key}-${r.id}-created`,
          time: r.created_at,
          text: `تم إنشاء طلب ${r.title}${r.customer_name ? ` - ${r.customer_name}` : ''}`,
          kind: 'create',
        })
      }
      if (r.updated_at && r.updated_at !== r.created_at) {
        events.push({
          key: `${r.module_key}-${r.id}-updated`,
          time: r.updated_at,
          text: `تم تحديث طلب ${r.title}${r.customer_name ? ` - ${r.customer_name}` : ''}`,
          kind: 'update',
        })
      }
      return events
    })
    const attEvents = filteredAttendance.map((l) => ({
      key: `attendance-${l.id}`,
      time: l.updated_at || l.created_at || l.work_date,
      text: `حضور/انصراف - ${l.employee_name || l.employee_id || 'موظف'} (${l.work_date || '-'})`,
      kind: 'attendance',
    }))
    const sorted = [...reqEvents, ...attEvents]
      .filter((e) => toDateTime(e.time))
      .sort((a, b) => toDateTime(b.time) - toDateTime(a.time))
    return (sortOrder === 'oldest_first' ? [...sorted].reverse() : sorted).slice(0, 50)
  }, [filteredRequests, filteredAttendance, sortOrder])

  const overdueRequests = useMemo(() => {
    const now = new Date()
    const threshold = new Date(now)
    threshold.setDate(now.getDate() - 7)
    let list = requests
      .filter((r) => ['partial', 'unpaid'].includes(r.status))
      .filter((r) => {
        const d = toDateTime(r.updated_at || r.created_at)
        return d && d < threshold
      })
    if (s) {
      list = list.filter((r) => {
        const text = `${r.customer_name || ''} ${r.title || ''} ${r.module_key || ''} ${r.id || ''}`.toLowerCase()
        return text.includes(s)
      })
    }
    return list.sort((a, b) => Number(b.remaining_amount || 0) - Number(a.remaining_amount || 0)).slice(0, 20)
  }, [requests, s])

  const openAttendance = useMemo(() => {
    let list = attendanceLogs.filter((l) => l.check_in_time && !l.check_out_time)
    if (s) {
      list = list.filter((l) => {
        const text = `${l.employee_name || ''} ${l.employee_id || ''} ${l.work_date || ''}`.toLowerCase()
        return text.includes(s)
      })
    }
    return list.sort((a, b) => String(b.work_date || '').localeCompare(String(a.work_date || ''))).slice(0, 20)
  }, [attendanceLogs, s])

  const dailySummary = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10)
    const todayRequests = requests.filter((r) => toDateOnly(r.created_at) === today)
    const completedToday = requests.filter((r) => toDateOnly(r.updated_at) === today && r.status === 'paid')
    const paidToday = requests.filter((r) => toDateOnly(r.updated_at) === today && Number(r.paid_amount || 0) > 0)
    const openTodayAttendance = attendanceLogs.filter((l) => l.work_date === today && l.check_in_time && !l.check_out_time)
    return {
      new_requests_today: todayRequests.length,
      completed_requests_today: completedToday.length,
      customers_paid_today: paidToday.length,
      open_attendance_today: openTodayAttendance.length,
    }
  }, [requests, attendanceLogs])

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 p-6">
      <div className="max-w-7xl mx-auto">
        <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-6">
          <div className="flex justify-between items-center mb-6 flex-wrap gap-3">
            <h1 className="text-2xl font-bold text-white">بيانات النشاط</h1>
            <div className="flex gap-3 items-center">
              <BranchFilter value={branchFilter} onChange={setBranchFilter} />
              <button
                type="button"
                onClick={() => navigate('/alerts')}
                className="px-4 py-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-amber-200"
              >
                التنبيهات
              </button>
              <button
                type="button"
                onClick={loadData}
                className="px-4 py-2 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 text-slate-200"
              >
                تحديث
              </button>
            </div>
          </div>

          <div className="mb-4">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث (اسم العميل، الخدمة، الموظف، التاريخ...)"
              className="w-full max-w-md border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 mb-3"
            />
          </div>
          <div className="flex flex-wrap gap-2 mb-4">
            {PERIODS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriod(p.id)}
                className={`px-4 py-2 rounded-xl font-medium ${period === p.id ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-300'}`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {period === 'custom' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-6">
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2"
              />
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2"
              />
            </div>
          )}

          {status && <p className="text-rose-300 mb-3">{status}</p>}
          {loading && <p className="text-slate-300 mb-3">جاري تحميل بيانات النشاط...</p>}

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-6">
            <div className="rounded-lg border border-blue-500/30 p-4 bg-blue-500/10">
              <p className="text-sm text-blue-300">طلبات جديدة اليوم</p>
              <p className="text-2xl font-bold text-blue-200">{dailySummary.new_requests_today}</p>
            </div>
            <div className="rounded-lg border border-emerald-500/30 p-4 bg-emerald-500/10">
              <p className="text-sm text-emerald-300">طلبات مكتملة اليوم</p>
              <p className="text-2xl font-bold text-emerald-200">{dailySummary.completed_requests_today}</p>
            </div>
            <div className="rounded-lg border border-cyan-500/30 p-4 bg-cyan-500/10">
              <p className="text-sm text-cyan-300">عملاء دفعوا اليوم</p>
              <p className="text-2xl font-bold text-cyan-200">{dailySummary.customers_paid_today}</p>
            </div>
            <div className="rounded-lg border border-amber-500/30 p-4 bg-amber-500/10">
              <p className="text-sm text-amber-300">حضور مفتوح اليوم</p>
              <p className="text-2xl font-bold text-amber-200">{dailySummary.open_attendance_today}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-lg border border-white/10 bg-slate-900/30 p-4">
              <div className="flex justify-between items-center flex-wrap gap-2 mb-3">
                <h2 className="font-bold text-lg text-white">آخر العمليات (Timeline)</h2>
                <div className="flex items-center gap-2">
                  <span className="text-slate-300 text-sm">ترتيب:</span>
                  <select
                    value={sortOrder}
                    onChange={(e) => setSortOrder(e.target.value)}
                    className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm"
                  >
                    <option value="newest_first">من الأحدث للأقدم</option>
                    <option value="oldest_first">من الأقدم للأحدث</option>
                  </select>
                </div>
              </div>
              <div className="max-h-[520px] overflow-auto space-y-2">
                {timeline.map((e) => (
                  <div key={e.key} className="rounded-lg border border-slate-700 bg-slate-800/50 p-3">
                    <p className="text-white text-sm">{e.text}</p>
                    <p className="text-slate-400 text-xs mt-1">{toDateTime(e.time)?.toLocaleString?.() || e.time}</p>
                  </div>
                ))}
                {!timeline.length && <p className="text-slate-500">لا توجد عمليات في الفترة المحددة.</p>}
              </div>
            </div>

            <div className="space-y-6">
              <div className="rounded-lg border border-white/10 bg-slate-900/30 p-4">
                <h2 className="font-bold text-lg text-white mb-3">تنبيهات الطلبات المتأخرة (7+ أيام)</h2>
                <div className="max-h-64 overflow-auto space-y-2">
                  {overdueRequests.map((r) => (
                    <div key={r.id} className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3">
                      <p className="text-amber-100 text-sm">{r.title} - {r.customer_name || 'عميل غير محدد'}</p>
                      <p className="text-amber-200 text-xs mt-1">المتبقي: {Number(r.remaining_amount || 0).toFixed(2)} | آخر تحديث: {toDateOnly(r.updated_at || r.created_at) || '-'}</p>
                    </div>
                  ))}
                  {!overdueRequests.length && <p className="text-slate-500">لا توجد طلبات متأخرة حاليًا.</p>}
                </div>
              </div>

              <div className="rounded-lg border border-white/10 bg-slate-900/30 p-4">
                <h2 className="font-bold text-lg text-white mb-3">تنبيهات الحضور المفتوح</h2>
                <div className="max-h-64 overflow-auto space-y-2">
                  {openAttendance.map((l) => (
                    <div key={l.id} className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3">
                      <p className="text-rose-100 text-sm">{l.employee_name || l.employee_id || 'موظف'} - {l.work_date || '-'}</p>
                      <p className="text-rose-200 text-xs mt-1">حضور: {l.check_in_time || '-'} | لا يوجد انصراف</p>
                    </div>
                  ))}
                  {!openAttendance.length && <p className="text-slate-500">لا توجد سجلات حضور مفتوحة.</p>}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default ActivityData
