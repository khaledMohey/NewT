import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  getCertificates,
  getCustomers,
  getEngineeringDrawingRequests,
  getEstablishments,
  getFacilitySearchRequests,
  getFinanceRequests,
  getInventorySales,
  getLegalConsultations,
  getLicensedWarehouseMarketings,
  getManagerRegistrationPharmacies,
  getMarketingOrders,
  getPharmacistRegistrations,
  getPharmacyLicenses,
  getPharmacyMarketingSales,
  getPlaceWarehouseMarketings,
  getClinicMedicalCenterMarketings,
  getPreliminaryInspections,
  getTreasuryTransactions,
} from '../api/dataApi'
import BranchFilter from '../components/BranchFilter'
import { formatMoneyDisplay } from '../utils/numberFormat'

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
  facility_search_request: 'البحث عن منشأة',
  marketing_order: 'تسويق طلبات',
  certificate: 'شهادات',
  legal_consultation: 'استشارات قانونية',
  establishment: 'قوائم المنشآت',
  pharmacy_license: 'تراخيص الصيدليات/المخازن',
  customer: 'عملاء',
  treasury_transaction: 'خزنة',
  inventory_sale: 'بيع مخزن',
  manager_registration_pharmacy: 'تسجيل مدير صيدلية',
}

/** تاريخ تقويمي بالتوقيت المحلي (مهم حتى تتطابق «اليوم» مع مصر وليس UTC). */
const toLocalDateOnly = (v) => {
  if (!v) return ''
  const d = new Date(v)
  if (Number.isNaN(d.getTime())) return ''
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

const toDateTime = (v) => {
  if (!v) return null
  const d = new Date(v)
  if (Number.isNaN(d.getTime())) return null
  return d
}

const isInRange = (dateValue, fromDate, toDate) => {
  const d = toLocalDateOnly(dateValue)
  if (!d) return false
  if (fromDate && d < fromDate) return false
  if (toDate && d > toDate) return false
  return true
}

/** اسم المستخدم من الصف أو من JSON داخل client_data */
const extractRecordUser = (x) => {
  const u = x?.created_by_username
  if (u != null && String(u).trim()) return String(u).trim()
  let cd = x?.client_data
  if (typeof cd === 'string') {
    try {
      cd = JSON.parse(cd)
    } catch {
      cd = null
    }
  }
  if (cd && typeof cd === 'object' && cd.created_by_username) {
    return String(cd.created_by_username).trim()
  }
  return ''
}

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

const parseFormData = (raw) => {
  if (!raw) return {}
  if (typeof raw === 'object') return raw
  try {
    return JSON.parse(raw)
  } catch {
    return {}
  }
}

const managerDisplayName = (m) => {
  const fd = parseFormData(m?.form_data)
  return (fd.owner_name || fd.pharmacist_name || fd.pharmacy_name || '').trim() || ''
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
  const [sortOrder, setSortOrder] = useState('newest_first')

  const [requests, setRequests] = useState([])
  const [treasuryTxs, setTreasuryTxs] = useState([])
  const [inventorySales, setInventorySales] = useState([])
  const [customerRows, setCustomerRows] = useState([])
  const [managerRegs, setManagerRegs] = useState([])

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
        financeReqs,
        certs,
        legal,
        marketingOrders,
        establishments,
        pharmacyLicenses,
        treasury,
        invSales,
        customersRes,
        managers,
      ] = await Promise.all([
        getPharmacyMarketingSales('', branchFilter),
        getPreliminaryInspections('', branchFilter),
        getLicensedWarehouseMarketings('', branchFilter),
        getPlaceWarehouseMarketings('', branchFilter),
        getClinicMedicalCenterMarketings('', branchFilter),
        getPharmacistRegistrations('', branchFilter),
        getEngineeringDrawingRequests('', branchFilter),
        getFacilitySearchRequests('', '', branchFilter),
        getFinanceRequests('', '', '', branchFilter),
        getCertificates('', branchFilter),
        getLegalConsultations('', branchFilter),
        getMarketingOrders('', branchFilter),
        getEstablishments('', false, branchFilter),
        getPharmacyLicenses('', branchFilter),
        getTreasuryTransactions('', branchFilter),
        getInventorySales('', branchFilter),
        getCustomers('', false, branchFilter, { limit: 500, offset: 0, paginated: true }),
        getManagerRegistrationPharmacies(branchFilter),
      ])

      const customersList = customersRes?.items ?? customersRes ?? []

      const normalize = (items, moduleKey) =>
        (Array.isArray(items) ? items : []).map((x) => ({
          id: x.id,
          module_key: moduleKey,
          title: MODULE_LABELS[moduleKey] || moduleKey,
          customer_name: getDisplayName(x),
          created_at: x.created_at,
          updated_at: x.updated_at,
          created_by_username: extractRecordUser(x),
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
      setTreasuryTxs(Array.isArray(treasury) ? treasury : [])
      setInventorySales(Array.isArray(invSales) ? invSales : [])
      setCustomerRows(
        (Array.isArray(customersList) ? customersList : []).map((c) => ({
          id: c.id,
          module_key: 'customer',
          title: MODULE_LABELS.customer,
          customer_name: c.client_name || '',
          created_at: c.created_at,
          updated_at: c.updated_at,
          created_by_username: extractRecordUser(c),
        }))
      )
      setManagerRegs(
        (Array.isArray(managers) ? managers : []).map((m) => ({
          id: m.id,
          module_key: 'manager_registration_pharmacy',
          title: MODULE_LABELS.manager_registration_pharmacy,
          customer_name: managerDisplayName(m),
          created_at: m.created_at,
          updated_at: m.updated_at,
          created_by_username: extractRecordUser(m),
        }))
      )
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
    const end = toLocalDateOnly(now)
    const start = new Date(now)
    if (period === 'today') {
      setFromDate(end)
      setToDate(end)
      return
    }
    if (period === 'week') {
      start.setDate(now.getDate() - 6)
      setFromDate(toLocalDateOnly(start))
      setToDate(end)
      return
    }
    if (period === 'month') {
      start.setDate(now.getDate() - 29)
      setFromDate(toLocalDateOnly(start))
      setToDate(end)
      return
    }
  }, [period])

  const filteredRequests = useMemo(() => {
    const dateFiltered = requests.filter((r) => isInRange(r.updated_at || r.created_at, fromDate, toDate))
    if (!s) return dateFiltered
    return dateFiltered.filter((r) => {
      const text = `${r.customer_name || ''} ${r.title || ''} ${r.module_key || ''} ${r.id || ''} ${r.created_by_username || ''}`.toLowerCase()
      return text.includes(s)
    })
  }, [requests, fromDate, toDate, s])

  const filteredTreasury = useMemo(() => {
    const dateFiltered = treasuryTxs.filter((t) => isInRange(t.updated_at || t.created_at || t.transaction_date, fromDate, toDate))
    if (!s) return dateFiltered
    return dateFiltered.filter((t) => {
      const text = `${t.notes || ''} ${t.category || ''} ${t.transaction_type || ''} ${t.created_by_username || ''}`.toLowerCase()
      return text.includes(s)
    })
  }, [treasuryTxs, fromDate, toDate, s])

  const filteredInventory = useMemo(() => {
    const dateFiltered = inventorySales.filter((x) => isInRange(x.updated_at || x.created_at, fromDate, toDate))
    if (!s) return dateFiltered
    return dateFiltered.filter((x) => {
      const text = `${x.notes || ''} ${x.status || ''} ${x.id || ''} ${x.created_by_username || ''}`.toLowerCase()
      return text.includes(s)
    })
  }, [inventorySales, fromDate, toDate, s])

  const filteredCustomers = useMemo(() => {
    const dateFiltered = customerRows.filter((r) => isInRange(r.updated_at || r.created_at, fromDate, toDate))
    if (!s) return dateFiltered
    return dateFiltered.filter((r) => {
      const text = `${r.customer_name || ''} ${r.id || ''} ${r.created_by_username || ''}`.toLowerCase()
      return text.includes(s)
    })
  }, [customerRows, fromDate, toDate, s])

  const filteredManagers = useMemo(() => {
    const dateFiltered = managerRegs.filter((r) => isInRange(r.updated_at || r.created_at, fromDate, toDate))
    if (!s) return dateFiltered
    return dateFiltered.filter((r) => {
      const text = `${r.customer_name || ''} ${r.id || ''} ${r.created_by_username || ''}`.toLowerCase()
      return text.includes(s)
    })
  }, [managerRegs, fromDate, toDate, s])

  const formatUser = (name) => (name && String(name).trim() ? String(name).trim() : 'غير محدد')

  const timeline = useMemo(() => {
    const reqEvents = filteredRequests.flatMap((r) => {
      const user = formatUser(r.created_by_username)
      const events = []
      if (r.created_at) {
        events.push({
          key: `${r.module_key}-${r.id}-created`,
          time: r.created_at,
          text: `إنشاء: ${r.title}${r.customer_name ? ` — ${r.customer_name}` : ''} — المستخدم: ${user}`,
          kind: 'create',
        })
      }
      if (r.updated_at && r.updated_at !== r.created_at) {
        events.push({
          key: `${r.module_key}-${r.id}-updated`,
          time: r.updated_at,
          text: `تحديث: ${r.title}${r.customer_name ? ` — ${r.customer_name}` : ''} — آخر نشاط (المستخدم عند الإنشاء: ${user})`,
          kind: 'update',
        })
      }
      return events
    })

    const treasuryEvents = filteredTreasury.map((t) => {
      const typ = (t.transaction_type || '').toLowerCase()
      const label = typ === 'deposit' ? 'إيداع' : typ === 'expense' ? 'مصروف' : typ === 'transfer' ? 'تحويل' : (t.transaction_type || 'حركة')
      const amt = Number(t.amount || 0)
      const user = formatUser(t.created_by_username)
      return {
        key: `treasury-${t.id}`,
        time: t.updated_at || t.created_at || t.transaction_date,
        text: `خزنة — ${label} ${formatMoneyDisplay(amt)} ج.م — ${t.category || ''}${t.notes ? ` — ${t.notes}` : ''} — المستخدم: ${user}`,
        kind: 'treasury',
      }
    })

    const invEvents = filteredInventory.flatMap((x) => {
      const user = formatUser(x.created_by_username)
      const ev = []
      if (x.created_at) {
        ev.push({
          key: `inv-${x.id}-c`,
          time: x.created_at,
          text: `مخزن — بيع جديد رقم ${String(x.id).slice(0, 8)}… — ${formatMoneyDisplay(Number(x.total_sale || 0))} ج.م — ${x.status || ''} — المستخدم: ${user}`,
          kind: 'inventory',
        })
      }
      if (x.updated_at && x.updated_at !== x.created_at) {
        ev.push({
          key: `inv-${x.id}-u`,
          time: x.updated_at,
          text: `مخزن — تحديث بيع ${String(x.id).slice(0, 8)}… — الحالة: ${x.status || ''} — المستخدم: ${user}`,
          kind: 'inventory',
        })
      }
      return ev
    })

    const custEvents = filteredCustomers.flatMap((r) => {
      const user = formatUser(r.created_by_username)
      const ev = []
      if (r.created_at) {
        ev.push({
          key: `cust-${r.id}-c`,
          time: r.created_at,
          text: `عملاء — إضافة ${r.customer_name || r.id} — المستخدم: ${user}`,
          kind: 'customer',
        })
      }
      if (r.updated_at && r.updated_at !== r.created_at) {
        ev.push({
          key: `cust-${r.id}-u`,
          time: r.updated_at,
          text: `عملاء — تحديث ${r.customer_name || r.id} — المستخدم: ${user}`,
          kind: 'customer',
        })
      }
      return ev
    })

    const mgrEvents = filteredManagers.flatMap((r) => {
      const user = formatUser(r.created_by_username)
      const ev = []
      if (r.created_at) {
        ev.push({
          key: `mgr-${r.id}-c`,
          time: r.created_at,
          text: `تسجيل مدير صيدلية — جديد${r.customer_name ? ` — ${r.customer_name}` : ''} — المستخدم: ${user}`,
          kind: 'manager',
        })
      }
      if (r.updated_at && r.updated_at !== r.created_at) {
        ev.push({
          key: `mgr-${r.id}-u`,
          time: r.updated_at,
          text: `تسجيل مدير صيدلية — تحديث${r.customer_name ? ` — ${r.customer_name}` : ''} — المستخدم: ${user}`,
          kind: 'manager',
        })
      }
      return ev
    })

    const sorted = [...reqEvents, ...treasuryEvents, ...invEvents, ...custEvents, ...mgrEvents]
      .filter((e) => toDateTime(e.time))
      .sort((a, b) => toDateTime(b.time) - toDateTime(a.time))
    return (sortOrder === 'oldest_first' ? [...sorted].reverse() : sorted).slice(0, 500)
  }, [filteredRequests, filteredTreasury, filteredInventory, filteredCustomers, filteredManagers, sortOrder])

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

  const dailySummary = useMemo(() => {
    const todayStr = toLocalDateOnly(new Date())
    const todayRequests = requests.filter((r) => toLocalDateOnly(r.created_at) === todayStr)
    const completedToday = requests.filter((r) => {
      const u = toLocalDateOnly(r.updated_at || r.created_at)
      if (u !== todayStr) return false
      const st = (r.status || '').toLowerCase()
      const rem = Number(r.remaining_amount || 0)
      const paid = Number(r.paid_amount || 0)
      return st === 'paid' || (paid > 0 && rem <= 0.01)
    })
    const paidKeys = new Set()
    requests.forEach((r) => {
      if (toLocalDateOnly(r.updated_at || r.created_at) !== todayStr) return
      if (Number(r.paid_amount || 0) <= 0) return
      const key = (r.customer_name || '').trim() || `${r.module_key}::${r.id}`
      paidKeys.add(key)
    })
    return {
      new_requests_today: todayRequests.length,
      completed_requests_today: completedToday.length,
      customers_paid_today: paidKeys.size,
    }
  }, [requests])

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
                data-app-route="/alerts"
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

          <p className="text-slate-400 text-sm mb-4">
            عرض حركات النظام (طلبات، خزنة، مخزن، عملاء، تسجيل مدير…) مع اسم المستخدم المسجّل عند الإنشاء حيث يتوفر في البيانات.
          </p>

          <div className="mb-4">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث (اسم العميل، الخدمة، المستخدم، ملاحظات الخزنة…)"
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

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-6">
            <div className="rounded-lg border border-blue-500/30 p-4 bg-blue-500/10">
              <p className="text-sm text-blue-300">طلبات جديدة اليوم</p>
              <p className="text-2xl font-bold text-blue-200">{dailySummary.new_requests_today}</p>
              <p className="text-xs text-blue-400/80 mt-1">حسب تاريخ الإنشاء (توقيت الجهاز)</p>
            </div>
            <div className="rounded-lg border border-emerald-500/30 p-4 bg-emerald-500/10">
              <p className="text-sm text-emerald-300">طلبات مكتملة اليوم</p>
              <p className="text-2xl font-bold text-emerald-200">{dailySummary.completed_requests_today}</p>
              <p className="text-xs text-emerald-400/80 mt-1">محدّثة اليوم وحالتها مدفوع بالكامل أو متبقي ≤ 0.01</p>
            </div>
            <div className="rounded-lg border border-cyan-500/30 p-4 bg-cyan-500/10">
              <p className="text-sm text-cyan-300">عملاء دفعوا اليوم</p>
              <p className="text-2xl font-bold text-cyan-200">{dailySummary.customers_paid_today}</p>
              <p className="text-xs text-cyan-400/80 mt-1">عدد العملاء المميزين (باسم العميل) لهم مدفوعات اليوم</p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-lg border border-white/10 bg-slate-900/30 p-4 lg:col-span-2">
              <div className="flex justify-between items-center flex-wrap gap-2 mb-3">
                <h2 className="font-bold text-lg text-white">سجل النشاط (آخر العمليات)</h2>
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
              <div className="max-h-[560px] overflow-auto space-y-2">
                {timeline.map((e) => (
                  <div key={e.key} className="rounded-lg border border-slate-700 bg-slate-800/50 p-3">
                    <p className="text-white text-sm whitespace-pre-wrap">{e.text}</p>
                    <p className="text-slate-400 text-xs mt-1">{toDateTime(e.time)?.toLocaleString?.('ar-EG') || e.time}</p>
                  </div>
                ))}
                {!timeline.length && <p className="text-slate-500">لا توجد عمليات في الفترة المحددة.</p>}
              </div>
            </div>

            <div className="rounded-lg border border-white/10 bg-slate-900/30 p-4 lg:col-span-2">
              <h2 className="font-bold text-lg text-white mb-3">تنبيهات الطلبات المتأخرة (7+ أيام)</h2>
              <div className="max-h-64 overflow-auto space-y-2">
                {overdueRequests.map((r) => (
                  <div key={r.id} className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3">
                    <p className="text-amber-100 text-sm">{r.title} - {r.customer_name || 'عميل غير محدد'}</p>
                    <p className="text-amber-200 text-xs mt-1">المتبقي: {formatMoneyDisplay(Number(r.remaining_amount || 0))} | آخر تحديث: {toLocalDateOnly(r.updated_at || r.created_at) || '-'}</p>
                  </div>
                ))}
                {!overdueRequests.length && <p className="text-slate-500">لا توجد طلبات متأخرة حاليًا.</p>}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default ActivityData
