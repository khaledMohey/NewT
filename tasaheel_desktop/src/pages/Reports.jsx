import { useEffect, useMemo, useState, useCallback } from 'react'
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
  LineChart,
  Line,
  Area,
  ComposedChart,
} from 'recharts'
import {
  getFinanceRequests,
  getFinanceSummary,
  getTreasurySummary,
  getTreasuryTransactions,
  getCustomers,
  getEstablishments,
  getPharmacyLicenses,
  getMarketingOrders,
  getCertificates,
  getLegalConsultations,
  getEmployeeAccountProfiles,
  getManagerRegistrationPharmacies,
} from '../api/dataApi'
import { useToast } from '../contexts/ToastContext'
import LoadingSpinner from '../components/LoadingSpinner'
import BranchFilter from '../components/BranchFilter'
import { triggerPrint } from '../utils/print'
import MonthlyTargetProgress from '../components/MonthlyTargetProgress'

const CHART_COLORS = ['#22d3ee', '#818cf8', '#34d399', '#fbbf24', '#fb7185', '#a78bfa', '#2dd4bf', '#f472b6']

const MODULE_NAMES = {
  customers: 'العملاء',
  pharmacy_licenses: 'تراخيص الصيدليات/المخازن',
  pharmacy_license: 'تراخيص الصيدليات/المخازن',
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
  manager_registration_pharmacy: 'تسجيل مدير',
}

const SERVICE_CATEGORIES = [
  { key: 'pharmacy_licenses', label: 'تراخيص صيدليات ومخازن', modules: ['pharmacy_license', 'pharmacy_licenses'] },
  { key: 'marketing_orders', label: 'تساهيل تسويق طلبات', modules: ['marketing_order'] },
  { key: 'marketing_offers', label: 'تساهيل تسويق عروض', modules: ['pharmacy_marketing_sale', 'preliminary_inspection_sale', 'licensed_warehouse_marketing', 'place_warehouse_marketing', 'clinic_medical_center_marketing'] },
  { key: 'certificates', label: 'شهادات + فواتير', modules: ['certificate'] },
  { key: 'legal', label: 'استشارات قانونية', modules: ['legal_consultation'] },
  { key: 'manager_registration', label: 'تسجيل مدير', modules: ['manager_registration_pharmacy'] },
]

const toArabicTitle = (title, moduleKey) => {
  if (!title && moduleKey) return MODULE_NAMES[moduleKey] || moduleKey
  if (!title) return 'غير محدد'
  const parts = title.split(' - ')
  if (parts.length >= 2 && MODULE_NAMES[parts[0]]) return MODULE_NAMES[parts[0]]
  if (MODULE_NAMES[title]) return MODULE_NAMES[title]
  return title
}

const formatMoney = (v) => Number(v || 0).toFixed(2)

const parseDateOnly = (value) => {
  if (!value) return ''
  try {
    return new Date(value).toISOString().slice(0, 10)
  } catch {
    return ''
  }
}

const dateInRange = (value, fromDate, toDate) => {
  if (!fromDate && !toDate) return true
  const d = parseDateOnly(value)
  if (!d) return false
  if (fromDate && d < fromDate) return false
  if (toDate && d > toDate) return false
  return true
}

const exportCsv = (filename, rows) => {
  if (!rows?.length) return
  const headers = Object.keys(rows[0])
  const escapeCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const content = [
    headers.join(','),
    ...rows.map((row) => headers.map((h) => escapeCell(row[h])).join(',')),
  ].join('\n')
  const blob = new Blob(['\ufeff' + content], { type: 'text/csv;charset=utf-8;' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.setAttribute('download', filename)
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
}

const tooltipStyle = {
  backgroundColor: 'rgba(15, 23, 42, 0.95)',
  border: '1px solid rgba(148, 163, 184, 0.35)',
  borderRadius: '12px',
  color: '#e2e8f0',
}

function ChartShell({ title, subtitle, height = 280, children }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-slate-900/50 p-4 md:p-5 print:break-inside-avoid print:bg-white print:border-slate-300">
      <div className="mb-2">
        <h3 className="text-base md:text-lg font-bold text-white print:text-slate-900">{title}</h3>
        {subtitle ? <p className="text-xs text-slate-400 print:text-slate-600 mt-0.5">{subtitle}</p> : null}
      </div>
      <div style={{ height }} className="w-full min-h-[200px] print:h-[220px]">
        {children}
      </div>
    </div>
  )
}

function EmptyChart({ message }) {
  return (
    <div className="h-full flex items-center justify-center text-slate-500 text-sm border border-dashed border-slate-600/50 rounded-xl print:text-slate-600">
      {message}
    </div>
  )
}

const Reports = () => {
  const { showToast } = useToast()
  const [loading, setLoading] = useState(false)
  const [branchFilter, setBranchFilter] = useState(null)
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [search, setSearch] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('')
  const [sortOrderRequests, setSortOrderRequests] = useState('newest_first')
  const [sortOrderTreasury, setSortOrderTreasury] = useState('newest_first')
  const [financeSummary, setFinanceSummary] = useState({
    total_requests: 0,
    total_price: 0,
    total_paid: 0,
    total_remaining: 0,
    total_expenses: 0,
    total_client_money_remaining_with_us: 0,
  })
  const [financeRequests, setFinanceRequests] = useState([])
  const [treasurySummary, setTreasurySummary] = useState({
    current_balance: 0,
    total_deposits: 0,
    total_expenses: 0,
    total_cash: 0,
    total_bank: 0,
    transactions_count: 0,
  })
  const [treasuryTransactions, setTreasuryTransactions] = useState([])
  const [ops, setOps] = useState({
    customers: [],
    establishments: [],
    licenses: [],
    marketingOrders: [],
    certificates: [],
    legal: [],
    employees: [],
    managerRegistrations: [],
  })

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const lim = { limit: 8000 }
      const [
        fSummary,
        fRequests,
        tSummary,
        tTransactions,
        customers,
        establishments,
        licenses,
        mktOrders,
        certs,
        legalList,
        employees,
        mgrReg,
      ] = await Promise.all([
        getFinanceSummary(branchFilter),
        getFinanceRequests('', '', '', branchFilter),
        getTreasurySummary(branchFilter),
        getTreasuryTransactions('', branchFilter),
        getCustomers('', false, branchFilter, lim).catch(() => []),
        getEstablishments('', false, branchFilter, lim).catch(() => []),
        getPharmacyLicenses('', branchFilter).catch(() => []),
        getMarketingOrders('', branchFilter).catch(() => []),
        getCertificates('', branchFilter).catch(() => []),
        getLegalConsultations('', branchFilter).catch(() => []),
        getEmployeeAccountProfiles('', branchFilter).catch(() => []),
        getManagerRegistrationPharmacies(branchFilter).catch(() => []),
      ])
      setFinanceSummary(
        fSummary || {
          total_requests: 0,
          total_price: 0,
          total_paid: 0,
          total_remaining: 0,
          total_expenses: 0,
          total_client_money_remaining_with_us: 0,
        }
      )
      setFinanceRequests(Array.isArray(fRequests) ? fRequests : [])
      setTreasurySummary(
        tSummary || {
          current_balance: 0,
          total_deposits: 0,
          total_expenses: 0,
          total_cash: 0,
          total_bank: 0,
          transactions_count: 0,
        }
      )
      setTreasuryTransactions(Array.isArray(tTransactions) ? tTransactions : [])
      setOps({
        customers: Array.isArray(customers) ? customers : [],
        establishments: Array.isArray(establishments) ? establishments : [],
        licenses: Array.isArray(licenses) ? licenses : [],
        marketingOrders: Array.isArray(mktOrders) ? mktOrders : [],
        certificates: Array.isArray(certs) ? certs : [],
        legal: Array.isArray(legalList) ? legalList : [],
        employees: Array.isArray(employees) ? employees : [],
        managerRegistrations: Array.isArray(mgrReg) ? mgrReg : [],
      })
    } catch (err) {
      showToast(err?.message || 'حدث خطأ أثناء تحميل التقارير', 'error')
    } finally {
      setLoading(false)
    }
  }, [branchFilter, showToast])

  useEffect(() => {
    loadData()
  }, [loadData])

  const filteredRequests = useMemo(() => {
    const cat = SERVICE_CATEGORIES.find((c) => c.key === selectedCategory)
    return financeRequests.filter((r) => {
      const text = `${r.title || ''} ${r.customer_name || ''} ${r.module_key || ''} ${r.request_id || ''} ${r.id || ''}`.toLowerCase()
      const s = search.trim().toLowerCase()
      const dateValue = r.updated_at || r.created_at
      const matchCategory = !cat || cat.modules.includes(r.module_key)
      return matchCategory && (!s || text.includes(s)) && dateInRange(dateValue, fromDate, toDate)
    })
  }, [financeRequests, search, fromDate, toDate, selectedCategory])

  const filteredTreasury = useMemo(() => {
    return treasuryTransactions.filter((t) => {
      const text = `${t.transaction_type || ''} ${t.category || ''} ${t.notes || ''} ${t.transaction_date || ''} ${String(t.amount || '')}`.toLowerCase()
      const s = search.trim().toLowerCase()
      return (!s || text.includes(s)) && dateInRange(t.transaction_date, fromDate, toDate)
    })
  }, [treasuryTransactions, search, fromDate, toDate])

  const sortedFilteredRequests = useMemo(() => {
    const dateKey = (r) => (r.updated_at || r.created_at || '').toString()
    const sorted = [...filteredRequests].sort((a, b) => dateKey(b).localeCompare(dateKey(a)))
    return sortOrderRequests === 'oldest_first' ? sorted.reverse() : sorted
  }, [filteredRequests, sortOrderRequests])

  const sortedFilteredTreasury = useMemo(() => {
    const dateKey = (t) => (t.transaction_date || t.created_at || '').toString()
    const sorted = [...filteredTreasury].sort((a, b) => dateKey(b).localeCompare(dateKey(a)))
    return sortOrderTreasury === 'oldest_first' ? sorted.reverse() : sorted
  }, [filteredTreasury, sortOrderTreasury])

  const requestsByModule = useMemo(() => {
    const map = {}
    sortedFilteredRequests.forEach((r) => {
      const key = r.module_key || 'unknown'
      if (!map[key]) map[key] = { module: toArabicTitle(null, key), count: 0, total_price: 0, total_paid: 0, total_remaining: 0 }
      map[key].count += 1
      map[key].total_price += Number(r.price || 0)
      map[key].total_paid += Number(r.paid_amount || 0)
      map[key].total_remaining += Number(r.remaining_amount || 0)
    })
    return Object.values(map).sort((a, b) => b.count - a.count)
  }, [sortedFilteredRequests])

  const requestsByStatus = useMemo(() => {
    const map = { paid: 0, partial: 0, unpaid: 0 }
    sortedFilteredRequests.forEach((r) => {
      map[r.status] = (map[r.status] || 0) + 1
    })
    return map
  }, [sortedFilteredRequests])

  const requestsByTitle = useMemo(() => {
    if (!selectedCategory) return []
    const map = {}
    sortedFilteredRequests.forEach((r) => {
      const key = toArabicTitle(r.title, r.module_key)
      if (!map[key]) map[key] = { title: key, count: 0, total_price: 0, total_paid: 0, total_remaining: 0 }
      map[key].count += 1
      map[key].total_price += Number(r.price || 0)
      map[key].total_paid += Number(r.paid_amount || 0)
      map[key].total_remaining += Number(r.remaining_amount || 0)
    })
    return Object.values(map).sort((a, b) => b.count - a.count)
  }, [sortedFilteredRequests, selectedCategory])

  const categoryTotals = useMemo(() => {
    if (!selectedCategory) return null
    return sortedFilteredRequests.reduce(
      (acc, r) => {
        acc.count += 1
        acc.total_price += Number(r.price || 0)
        acc.total_paid += Number(r.paid_amount || 0)
        acc.total_remaining += Number(r.remaining_amount || 0)
        return acc
      },
      { count: 0, total_price: 0, total_paid: 0, total_remaining: 0 }
    )
  }, [sortedFilteredRequests, selectedCategory])

  const topDebtors = useMemo(() => {
    return [...sortedFilteredRequests]
      .sort((a, b) => Number(b.remaining_amount || 0) - Number(a.remaining_amount || 0))
      .slice(0, 10)
  }, [sortedFilteredRequests])

  const treasuryByCategory = useMemo(() => {
    const map = {}
    sortedFilteredTreasury
      .filter((t) => t.transaction_type === 'expense')
      .forEach((t) => {
        const key = t.category || 'غير محدد'
        map[key] = (map[key] || 0) + Number(t.amount || 0)
      })
    return Object.entries(map)
      .map(([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 12)
  }, [sortedFilteredTreasury])

  const filteredTreasuryTotals = useMemo(() => {
    return sortedFilteredTreasury.reduce(
      (acc, t) => {
        const amount = Number(t.amount || 0)
        if (t.transaction_type === 'deposit') acc.deposits += amount
        else acc.expenses += amount
        return acc
      },
      { deposits: 0, expenses: 0 }
    )
  }, [sortedFilteredTreasury])

  const treasuryByMonth = useMemo(() => {
    const map = {}
    sortedFilteredTreasury.forEach((t) => {
      const d = (t.transaction_date || '').toString().slice(0, 7)
      if (!d || d.length < 7) return
      if (!map[d]) map[d] = { month: d, deposits: 0, expenses: 0 }
      const amt = Number(t.amount || 0)
      if (t.transaction_type === 'deposit') map[d].deposits += amt
      else map[d].expenses += amt
    })
    return Object.values(map).sort((a, b) => a.month.localeCompare(b.month))
  }, [sortedFilteredTreasury])

  const requestsByMonth = useMemo(() => {
    const map = {}
    sortedFilteredRequests.forEach((r) => {
      const d = (parseDateOnly(r.updated_at || r.created_at) || '').slice(0, 7)
      if (!d || d.length < 7) return
      if (!map[d]) map[d] = { month: d, count: 0, paid: 0, remaining: 0 }
      map[d].count += 1
      map[d].paid += Number(r.paid_amount || 0)
      map[d].remaining += Number(r.remaining_amount || 0)
    })
    return Object.values(map).sort((a, b) => a.month.localeCompare(b.month))
  }, [sortedFilteredRequests])

  const financeKpiPie = useMemo(
    () => [
      { name: 'مدفوع', value: Number(financeSummary.total_paid || 0), fill: CHART_COLORS[2] },
      { name: 'متبقي', value: Number(financeSummary.total_remaining || 0), fill: CHART_COLORS[3] },
    ],
    [financeSummary]
  )

  const statusPieData = useMemo(
    () => [
      { name: 'مدفوع كامل', value: requestsByStatus.paid || 0, fill: CHART_COLORS[2] },
      { name: 'جزئي', value: requestsByStatus.partial || 0, fill: CHART_COLORS[3] },
      { name: 'غير مدفوع', value: requestsByStatus.unpaid || 0, fill: CHART_COLORS[4] },
    ],
    [requestsByStatus]
  )

  const moduleBarData = useMemo(
    () =>
      requestsByModule.slice(0, 14).map((m) => ({
        name: m.module.length > 22 ? `${m.module.slice(0, 20)}…` : m.module,
        fullName: m.module,
        count: m.count,
        paid: Math.round(m.total_paid * 100) / 100,
        remaining: Math.round(m.total_remaining * 100) / 100,
      })),
    [requestsByModule]
  )

  const cashBankData = useMemo(
    () => [
      { name: 'كاش', value: Math.round(Number(treasurySummary.total_cash || 0) * 100) / 100 },
      { name: 'بنك', value: Math.round(Number(treasurySummary.total_bank || 0) * 100) / 100 },
    ],
    [treasurySummary]
  )

  const periodBounds = useMemo(() => {
    const ds = []
    sortedFilteredTreasury.forEach((t) => {
      const d = (t.transaction_date || '').slice(0, 10)
      if (d && d.length === 10) ds.push(d)
    })
    sortedFilteredRequests.forEach((r) => {
      const d = parseDateOnly(r.updated_at || r.created_at)
      if (d) ds.push(d)
    })
    if (!ds.length) return { min: '', max: '' }
    const sorted = [...new Set(ds)].sort()
    return { min: sorted[0], max: sorted[sorted.length - 1] }
  }, [sortedFilteredTreasury, sortedFilteredRequests])

  const STATUS_NAMES = { paid: 'مدفوع كامل', partial: 'مدفوع جزئي', unpaid: 'غير مدفوع' }

  const exportFinancialSummary = () => {
    exportCsv('financial-summary.csv', [
      {
        'عدد الطلبات': financeSummary.total_requests,
        'إجمالي السعر': formatMoney(financeSummary.total_price),
        'إجمالي المدفوع': formatMoney(financeSummary.total_paid),
        'إجمالي المتبقي': formatMoney(financeSummary.total_remaining),
        'إجمالي المصروفات': formatMoney(financeSummary.total_expenses),
        'المتبقي معايا من فلوس العملاء': formatMoney(financeSummary.total_client_money_remaining_with_us),
      },
    ])
  }

  const exportRequestsReport = () => {
    exportCsv(
      'requests-report.csv',
      sortedFilteredRequests.map((r) => ({
        الخدمة: toArabicTitle(null, r.module_key),
        العنوان: r.title || '',
        'اسم العميل': r.customer_name || '',
        الحالة: STATUS_NAMES[r.status] || r.status || '',
        السعر: formatMoney(r.price),
        المدفوع: formatMoney(r.paid_amount),
        المتبقي: formatMoney(r.remaining_amount),
        التاريخ: r.updated_at || '',
      }))
    )
  }

  const exportTreasuryReport = () => {
    exportCsv(
      'treasury-report.csv',
      sortedFilteredTreasury.map((t) => ({
        التاريخ: t.transaction_date || '',
        النوع: t.transaction_type === 'deposit' ? 'إيداع' : 'مصروف',
        المبلغ: formatMoney(t.amount),
        البند: t.category || '',
        ملاحظات: t.notes || '',
        'الرصيد بعد الحركة': formatMoney(t.balance_after),
      }))
    )
  }

  const exportOperationsSnapshot = () => {
    exportCsv('operations-snapshot.csv', [
      {
        العملاء: ops.customers.length,
        المنشآت: ops.establishments.length,
        'تراخيص صيدلية': ops.licenses.length,
        'طلبات تسويق': ops.marketingOrders.length,
        شهادات: ops.certificates.length,
        'استشارات قانونية': ops.legal.length,
        موظفين: ops.employees.length,
        'تسجيل مدير': ops.managerRegistrations.length,
      },
    ])
  }

  const scrollTo = (id) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950/90 pb-16">
      <style>{`
        @page { size: A4; margin: 10mm; }
        @media print {
          .print-hide { display: none !important; }
          .reports-print-root {
            background: white !important;
            color: #0f172a !important;
          }
          .reports-print-root .print-main,
          .reports-print-root .print-main * {
            color: #0f172a !important;
          }
          .reports-print-root .print-card {
            background: #f8fafc !important;
            border-color: #cbd5e1 !important;
            box-shadow: none !important;
          }
          .reports-print-root .print-section-title {
            color: #0f172a !important;
            border-color: #94a3b8 !important;
          }
          .reports-section {
            break-inside: avoid;
            page-break-inside: avoid;
          }
          * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        }
      `}</style>

      <div id="reports-dashboard" className="reports-print-root max-w-[1600px] mx-auto px-4 md:px-6 pt-6">
        <div className="print-hide flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h1 className="text-2xl md:text-3xl font-bold text-white tracking-tight">لوحة التقارير</h1>
            <p className="text-slate-400 text-sm mt-1">
              ملخصات مالية، طلبات، خزنة، وأعداد تشغيلية — مع رسوم بيانية. الطباعة تشمل كل الأقسام الظاهرة أدناه.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => triggerPrint()}
              className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold shadow-lg shadow-emerald-900/30"
            >
              طباعة التقارير (A4)
            </button>
            <button
              type="button"
              onClick={loadData}
              className="px-4 py-2.5 rounded-xl bg-slate-700 hover:bg-slate-600 text-white text-sm font-medium border border-slate-600/60"
            >
              تحديث البيانات
            </button>
          </div>
        </div>

        <div className="print-hide flex flex-wrap gap-2 mb-4 sticky top-0 z-20 bg-slate-950/90 backdrop-blur-md py-2 -mx-2 px-2 rounded-xl border border-white/5">
          {[
            { id: 'section-overview', label: 'نظرة عامة' },
            { id: 'section-finance', label: 'المالية' },
            { id: 'section-requests', label: 'الطلبات' },
            { id: 'section-treasury', label: 'الخزنة' },
            { id: 'section-operations', label: 'التشغيل والأعداد' },
          ].map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => scrollTo(l.id)}
              className="px-3 py-1.5 rounded-lg text-sm font-medium bg-slate-800/80 text-slate-200 border border-slate-600/50 hover:bg-cyan-900/40 hover:border-cyan-500/40 hover:text-white transition-colors"
            >
              {l.label}
            </button>
          ))}
        </div>

        <div className="print-hide mb-4">
          <MonthlyTargetProgress />
        </div>

        <div className="print-hide print-main grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 mb-6">
          <BranchFilter value={branchFilter} onChange={setBranchFilter} />
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="border border-slate-600/50 bg-slate-800/60 text-white rounded-xl px-3 py-2.5"
            placeholder="من"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="border border-slate-600/50 bg-slate-800/60 text-white rounded-xl px-3 py-2.5"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث في الطلبات والخزنة…"
            className="border border-slate-600/50 bg-slate-800/60 text-white rounded-xl px-3 py-2.5"
          />
        </div>

        {loading && (
          <div className="flex items-center justify-center gap-3 py-10 print-hide">
            <LoadingSpinner size="lg" />
            <span className="text-slate-300">جاري تحميل البيانات…</span>
          </div>
        )}

        <div className="print-main space-y-10">
          {/* ——— نظرة عامة ——— */}
          <section id="section-overview" className="reports-section scroll-mt-24">
            <h2 className="print-section-title text-xl font-bold text-white border-b border-cyan-500/30 pb-2 mb-4 print:text-slate-900 print:border-slate-400">
              نظرة عامة
            </h2>
            <p className="text-slate-500 text-xs mb-4 print:text-slate-600">
              نطاق التواريخ في الجداول المفلترة (إن وُجدت حركات/طلبات): {periodBounds.min || '—'} → {periodBounds.max || '—'}
            </p>
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 mb-6">
              {[
                { label: 'طلبات مالية', v: financeSummary.total_requests, c: 'text-cyan-200' },
                { label: 'إجمالي سعر', v: formatMoney(financeSummary.total_price), c: 'text-blue-200' },
                { label: 'مدفوع', v: formatMoney(financeSummary.total_paid), c: 'text-emerald-200' },
                { label: 'متبقي', v: formatMoney(financeSummary.total_remaining), c: 'text-amber-200' },
                { label: 'رصيد خزنة', v: formatMoney(treasurySummary.current_balance), c: 'text-teal-200' },
                { label: 'حركات خزنة', v: treasurySummary.transactions_count, c: 'text-slate-200' },
              ].map((k) => (
                <div key={k.label} className="print-card rounded-xl border border-white/10 bg-slate-900/40 p-3">
                  <p className="text-xs text-slate-400 print:text-slate-600">{k.label}</p>
                  <p className={`text-lg font-bold ${k.c} print:text-slate-900`}>{k.v}</p>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <ChartShell title="توزيع المدفوع / المتبقي (إجمالي المالية)" subtitle="من ملخص الفهرس المالي">
                {financeKpiPie.some((d) => d.value > 0) ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={financeKpiPie}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={58}
                        outerRadius={88}
                        paddingAngle={2}
                        isAnimationActive={false}
                        label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                      >
                        {financeKpiPie.map((_, i) => (
                          <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip contentStyle={tooltipStyle} formatter={(v) => formatMoney(v)} />
                      <Legend wrapperStyle={{ color: '#94a3b8' }} />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <EmptyChart message="لا توجد أرقام كافية للرسم" />
                )}
              </ChartShell>
              <ChartShell title="الطلبات المالية حسب الشهر" subtitle="عدد الطلبات والمدفوع والمتبقي (حسب الفلتر)">
                {requestsByMonth.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={requestsByMonth} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="colorReqCount" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#22d3ee" stopOpacity={0.35} />
                          <stop offset="95%" stopColor="#22d3ee" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                      <XAxis dataKey="month" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                      <YAxis yAxisId="left" tick={{ fill: '#94a3b8', fontSize: 11 }} label={{ value: 'عدد', angle: -90, position: 'insideLeft', fill: '#64748b', fontSize: 10 }} />
                      <YAxis yAxisId="right" orientation="right" tick={{ fill: '#94a3b8', fontSize: 11 }} label={{ value: 'جنيه', angle: 90, position: 'insideRight', fill: '#64748b', fontSize: 10 }} />
                      <Tooltip contentStyle={tooltipStyle} formatter={(v, name) => (name === 'مدفوع' ? [formatMoney(v), name] : [v, name])} />
                      <Legend wrapperStyle={{ color: '#94a3b8' }} />
                      <Area
                        yAxisId="left"
                        type="monotone"
                        dataKey="count"
                        name="عدد الطلبات"
                        stroke="#22d3ee"
                        fillOpacity={1}
                        fill="url(#colorReqCount)"
                        isAnimationActive={false}
                      />
                      <Line
                        yAxisId="right"
                        type="monotone"
                        dataKey="paid"
                        name="مدفوع"
                        stroke="#34d399"
                        strokeWidth={2}
                        dot={false}
                        isAnimationActive={false}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                ) : (
                  <EmptyChart message="لا توجد طلبات ضمن الفلتر لعرضها بالشهر" />
                )}
              </ChartShell>
            </div>
          </section>

          {/* ——— المالية ——— */}
          <section id="section-finance" className="reports-section scroll-mt-24">
            <h2 className="print-section-title text-xl font-bold text-white border-b border-indigo-500/30 pb-2 mb-4 print:text-slate-900">
              الملخص المالي
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-3 mb-4 print-card">
              <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/10 p-3 print:border-slate-300 print:bg-slate-50">
                <p className="text-xs text-slate-400 print:text-slate-600">عدد الطلبات</p>
                <p className="text-xl font-bold text-white print:text-slate-900">{financeSummary.total_requests}</p>
              </div>
              <div className="rounded-xl border border-blue-500/25 bg-blue-500/10 p-3 print:border-slate-300 print:bg-slate-50">
                <p className="text-xs text-slate-400 print:text-slate-600">إجمالي السعر</p>
                <p className="text-xl font-bold text-white print:text-slate-900">{formatMoney(financeSummary.total_price)}</p>
              </div>
              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3 print:border-slate-300 print:bg-slate-50">
                <p className="text-xs text-slate-400 print:text-slate-600">إجمالي المدفوع</p>
                <p className="text-xl font-bold text-white print:text-slate-900">{formatMoney(financeSummary.total_paid)}</p>
              </div>
              <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 print:border-slate-300 print:bg-slate-50">
                <p className="text-xs text-slate-400 print:text-slate-600">إجمالي المتبقي</p>
                <p className="text-xl font-bold text-white print:text-slate-900">{formatMoney(financeSummary.total_remaining)}</p>
              </div>
              <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 p-3 print:border-slate-300 print:bg-slate-50">
                <p className="text-xs text-slate-400 print:text-slate-600">مصروفات مسجلة</p>
                <p className="text-xl font-bold text-white print:text-slate-900">{formatMoney(financeSummary.total_expenses)}</p>
              </div>
              <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/10 p-3 print:border-slate-300 print:bg-slate-50">
                <p className="text-xs text-slate-400 print:text-slate-600">فلوس عملاء عندنا</p>
                <p className="text-xl font-bold text-white print:text-slate-900">
                  {formatMoney(financeSummary.total_client_money_remaining_with_us)}
                </p>
              </div>
            </div>
            <div className="print-hide mb-3">
              <button
                type="button"
                onClick={exportFinancialSummary}
                className="px-4 py-2 rounded-lg bg-cyan-700 hover:bg-cyan-600 text-white text-sm"
              >
                تصدير CSV — ملخص مالي
              </button>
            </div>
          </section>

          {/* ——— الطلبات ——— */}
          <section id="section-requests" className="reports-section scroll-mt-24">
            <h2 className="print-section-title text-xl font-bold text-white border-b border-emerald-500/30 pb-2 mb-4 print:text-slate-900">
              تقارير الطلبات (الفهرس المالي)
            </h2>
            <div className="print-hide flex flex-wrap gap-2 items-center mb-4">
              <span className="text-slate-400 text-sm">ترتيب:</span>
              <select
                value={sortOrderRequests}
                onChange={(e) => setSortOrderRequests(e.target.value)}
                className="border border-slate-600/50 bg-slate-800/60 text-white rounded-lg px-3 py-2 text-sm"
              >
                <option value="newest_first">الأحدث أولاً</option>
                <option value="oldest_first">الأقدم أولاً</option>
              </select>
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="border border-slate-600/50 bg-slate-800/60 text-white rounded-lg px-3 py-2 text-sm max-w-xs"
              >
                <option value="">كل التصنيفات</option>
                {SERVICE_CATEGORIES.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </select>
              <div className="hidden lg:flex gap-1 flex-wrap">
                <button
                  type="button"
                  onClick={() => setSelectedCategory('')}
                  className={`px-2 py-1 rounded-lg text-xs ${!selectedCategory ? 'bg-cyan-600 text-white' : 'bg-slate-800 text-slate-300'}`}
                >
                  الكل
                </button>
                {SERVICE_CATEGORIES.map((cat) => (
                  <button
                    key={cat.key}
                    type="button"
                    onClick={() => setSelectedCategory(selectedCategory === cat.key ? '' : cat.key)}
                    className={`px-2 py-1 rounded-lg text-xs ${selectedCategory === cat.key ? 'bg-cyan-600 text-white' : 'bg-slate-800 text-slate-300'}`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
              <button type="button" onClick={exportRequestsReport} className="px-3 py-2 rounded-lg bg-emerald-800 text-white text-sm">
                تصدير CSV — الطلبات
              </button>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 mb-6">
              <ChartShell title="حالات سداد الطلبات" subtitle="حسب الطلبات بعد تطبيق الفلاتر">
                {statusPieData.some((d) => d.value > 0) ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={statusPieData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        outerRadius={100}
                        isAnimationActive={false}
                        label
                      >
                        {statusPieData.map((e, i) => (
                          <Cell key={e.name} fill={e.fill || CHART_COLORS[i % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip contentStyle={tooltipStyle} />
                      <Legend />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <EmptyChart message="لا توجد طلبات" />
                )}
              </ChartShell>
              <ChartShell title="أعلى الخدمات — عدد الطلبات" subtitle="حتى 14 خدمة">
                {moduleBarData.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={moduleBarData} layout="vertical" margin={{ left: 8, right: 16 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                      <XAxis type="number" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                      <YAxis type="category" dataKey="name" width={120} tick={{ fill: '#94a3b8', fontSize: 10 }} />
                      <Tooltip contentStyle={tooltipStyle} formatter={(v, n) => [n === 'paid' || n === 'remaining' ? formatMoney(v) : v, n === 'count' ? 'عدد' : n]} />
                      <Legend />
                      <Bar dataKey="count" name="العدد" fill="#22d3ee" isAnimationActive={false} radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <EmptyChart message="لا بيانات" />
                )}
              </ChartShell>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-6">
              <div className="print-card rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3 text-emerald-100">
                مدفوع كامل: {requestsByStatus.paid || 0}
              </div>
              <div className="print-card rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-amber-100">
                جزئي: {requestsByStatus.partial || 0}
              </div>
              <div className="print-card rounded-xl border border-rose-500/25 bg-rose-500/10 p-3 text-rose-100">
                غير مدفوع: {requestsByStatus.unpaid || 0}
              </div>
            </div>

            {selectedCategory && categoryTotals && (
              <div className="print-card rounded-xl border border-cyan-500/25 bg-cyan-950/20 p-4 mb-6">
                <h3 className="text-cyan-200 font-bold mb-2">
                  {SERVICE_CATEGORIES.find((c) => c.key === selectedCategory)?.label} — {categoryTotals.count} طلب
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-slate-200 print:text-slate-800">
                    <thead>
                      <tr className="border-b border-slate-600">
                        <th className="text-right p-2">الخدمة</th>
                        <th className="text-right p-2">العدد</th>
                        <th className="text-right p-2">السعر</th>
                        <th className="text-right p-2">المدفوع</th>
                        <th className="text-right p-2">المتبقي</th>
                      </tr>
                    </thead>
                    <tbody>
                      {requestsByTitle.map((t) => (
                        <tr key={t.title} className="border-b border-slate-800/80">
                          <td className="p-2">{t.title}</td>
                          <td className="p-2">{t.count}</td>
                          <td className="p-2">{formatMoney(t.total_price)}</td>
                          <td className="p-2">{formatMoney(t.total_paid)}</td>
                          <td className="p-2">{formatMoney(t.total_remaining)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {!selectedCategory && (
              <div className="print-card rounded-xl border border-white/10 bg-slate-900/30 p-4 mb-6">
                <h3 className="text-white font-bold mb-2 print:text-slate-900">الطلبات حسب نوع الخدمة</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-slate-200 print:text-slate-800">
                    <thead>
                      <tr className="border-b border-slate-600">
                        <th className="text-right p-2">الخدمة</th>
                        <th className="text-right p-2">العدد</th>
                        <th className="text-right p-2">السعر</th>
                        <th className="text-right p-2">المدفوع</th>
                        <th className="text-right p-2">المتبقي</th>
                      </tr>
                    </thead>
                    <tbody>
                      {requestsByModule.map((m) => (
                        <tr key={m.module} className="border-b border-slate-800/80">
                          <td className="p-2">{m.module}</td>
                          <td className="p-2">{m.count}</td>
                          <td className="p-2">{formatMoney(m.total_price)}</td>
                          <td className="p-2">{formatMoney(m.total_paid)}</td>
                          <td className="p-2">{formatMoney(m.total_remaining)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="print-card rounded-xl border border-white/10 bg-slate-900/30 p-4">
              <h3 className="text-white font-bold mb-2 print:text-slate-900">أعلى 10 عملاء — مديونية</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-slate-200 print:text-slate-800">
                  <thead>
                    <tr className="border-b border-slate-600">
                      <th className="text-right p-2">العميل</th>
                      <th className="text-right p-2">العنوان</th>
                      <th className="text-right p-2">الخدمة</th>
                      <th className="text-right p-2">المتبقي</th>
                    </tr>
                  </thead>
                  <tbody>
                    {topDebtors.map((r) => (
                      <tr key={r.id} className="border-b border-slate-800/80">
                        <td className="p-2">{r.customer_name || '—'}</td>
                        <td className="p-2">{r.title || '—'}</td>
                        <td className="p-2">{toArabicTitle(null, r.module_key)}</td>
                        <td className="p-2 text-amber-300 print:text-amber-800">{formatMoney(r.remaining_amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* ——— الخزنة ——— */}
          <section id="section-treasury" className="reports-section scroll-mt-24">
            <h2 className="print-section-title text-xl font-bold text-white border-b border-amber-500/30 pb-2 mb-4 print:text-slate-900">
              الخزنة والحركات
            </h2>
            <div className="print-hide flex flex-wrap gap-2 mb-4 items-center">
              <span className="text-slate-400 text-sm">ترتيب الحركات:</span>
              <select
                value={sortOrderTreasury}
                onChange={(e) => setSortOrderTreasury(e.target.value)}
                className="border border-slate-600/50 bg-slate-800/60 text-white rounded-lg px-3 py-2 text-sm"
              >
                <option value="newest_first">الأحدث</option>
                <option value="oldest_first">الأقدم</option>
              </select>
              <button type="button" onClick={exportTreasuryReport} className="px-3 py-2 rounded-lg bg-amber-800 text-white text-sm">
                تصدير CSV — الخزنة
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 mb-4">
              <div className="print-card rounded-xl border border-emerald-500/25 p-3 bg-emerald-500/10">
                <p className="text-xs text-emerald-300/90">رصيد الخزنة</p>
                <p className="text-2xl font-bold text-emerald-100 print:text-slate-900">{formatMoney(treasurySummary.current_balance)}</p>
              </div>
              <div className="print-card rounded-xl border border-blue-500/25 p-3 bg-blue-500/10">
                <p className="text-xs text-blue-300/90">إيداعات الفترة (بعد الفلتر)</p>
                <p className="text-2xl font-bold text-blue-100 print:text-slate-900">{formatMoney(filteredTreasuryTotals.deposits)}</p>
              </div>
              <div className="print-card rounded-xl border border-rose-500/25 p-3 bg-rose-500/10">
                <p className="text-xs text-rose-300/90">مصروفات الفترة</p>
                <p className="text-2xl font-bold text-rose-100 print:text-slate-900">{formatMoney(filteredTreasuryTotals.expenses)}</p>
              </div>
              <div className="print-card rounded-xl border border-slate-500/25 p-3 bg-slate-800/40">
                <p className="text-xs text-slate-400">كاش / بنك (ملخص)</p>
                <p className="text-sm text-slate-200 print:text-slate-800">
                  كاش: {formatMoney(treasurySummary.total_cash)} — بنك: {formatMoney(treasurySummary.total_bank)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 mb-6">
              <ChartShell title="إيداعات ومصروفات حسب الشهر" subtitle="من حركات الخزنة المفلترة">
                {treasuryByMonth.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={treasuryByMonth} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                      <XAxis dataKey="month" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                      <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} />
                      <Tooltip contentStyle={tooltipStyle} formatter={(v) => formatMoney(v)} />
                      <Legend />
                      <Bar dataKey="deposits" name="إيداعات" fill="#34d399" isAnimationActive={false} radius={[4, 4, 0, 0]} />
                      <Bar dataKey="expenses" name="مصروفات" fill="#fb7185" isAnimationActive={false} radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <EmptyChart message="لا حركات خزنة ضمن الفلتر" />
                )}
              </ChartShell>
              <ChartShell title="رصيد كاش مقابل بنك (ملخص الخزنة)" subtitle="من واجهة الملخص — ليس حسب الفلتر الزمني فقط">
                {cashBankData.some((d) => d.value !== 0) ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={cashBankData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={50}
                        outerRadius={90}
                        isAnimationActive={false}
                        label={({ name, value }) => `${name}: ${formatMoney(value)}`}
                      >
                        {cashBankData.map((_, i) => (
                          <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip contentStyle={tooltipStyle} formatter={(v) => formatMoney(v)} />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <EmptyChart message="لا أرصدة كاش/بنك مسجلة" />
                )}
              </ChartShell>
            </div>

            <div className="print-card rounded-xl border border-white/10 bg-slate-900/30 p-4 mb-4">
              <h3 className="text-white font-bold mb-2 print:text-slate-900">أكثر بنود الصرف</h3>
              <div className="overflow-x-auto mb-4">
                <table className="w-full text-sm text-slate-200 print:text-slate-800">
                  <thead>
                    <tr className="border-b border-slate-600">
                      <th className="text-right p-2">البند</th>
                      <th className="text-right p-2">المبلغ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {treasuryByCategory.map((r) => (
                      <tr key={r.category} className="border-b border-slate-800/80">
                        <td className="p-2">{r.category}</td>
                        <td className="p-2">{formatMoney(r.amount)}</td>
                      </tr>
                    ))}
                    {!treasuryByCategory.length && (
                      <tr>
                        <td colSpan={2} className="p-4 text-center text-slate-500">
                          لا بيانات صرف للفترة
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {treasuryByCategory.length ? (
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={treasuryByCategory} layout="vertical" margin={{ left: 8, right: 12 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                      <XAxis type="number" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                      <YAxis type="category" dataKey="category" width={100} tick={{ fill: '#94a3b8', fontSize: 10 }} />
                      <Tooltip contentStyle={tooltipStyle} formatter={(v) => formatMoney(v)} />
                      <Bar dataKey="amount" name="المبلغ" fill="#fbbf24" isAnimationActive={false} radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : null}
            </div>
          </section>

          {/* ——— التشغيل ——— */}
          <section id="section-operations" className="reports-section scroll-mt-24">
            <h2 className="print-section-title text-xl font-bold text-white border-b border-violet-500/30 pb-2 mb-4 print:text-slate-900">
              أعداد تشغيلية (حسب الفرع إن وُجد)
            </h2>
            <p className="text-slate-500 text-xs mb-4 print:text-slate-600">
              أعداد من قوائم النظام — مفيدة كنظرة سريعة؛ التفاصيل الكاملة في شاشات كل قسم.
            </p>
            <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-3 mb-4">
              {[
                ['عملاء', ops.customers.length],
                ['منشآت', ops.establishments.length],
                ['تراخيص', ops.licenses.length],
                ['تسويق', ops.marketingOrders.length],
                ['شهادات', ops.certificates.length],
                ['قانوني', ops.legal.length],
                ['موظفين', ops.employees.length],
                ['تسجيل مدير', ops.managerRegistrations.length],
              ].map(([label, n]) => (
                <div key={label} className="print-card rounded-xl border border-violet-500/20 bg-violet-950/20 p-3 text-center">
                  <p className="text-2xl font-bold text-violet-200 print:text-slate-900">{n}</p>
                  <p className="text-xs text-slate-400 print:text-slate-600">{label}</p>
                </div>
              ))}
            </div>
            <div className="print-hide">
              <button type="button" onClick={exportOperationsSnapshot} className="px-3 py-2 rounded-lg bg-violet-800 text-white text-sm">
                تصدير CSV — لقطة الأعداد
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}

export default Reports
