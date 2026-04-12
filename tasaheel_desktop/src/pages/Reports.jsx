import { useEffect, useMemo, useState } from 'react'
import {
  getFinanceRequests,
  getFinanceSummary,
  getTreasurySummary,
  getTreasuryTransactions,
} from '../api/dataApi'
import { useToast } from '../contexts/ToastContext'
import LoadingSpinner from '../components/LoadingSpinner'
import BranchFilter from '../components/BranchFilter'
import { triggerPrint } from '../utils/print'
import MonthlyTargetProgress from '../components/MonthlyTargetProgress'

const TAB_KEYS = {
  FINANCIAL: 'financial',
  REQUESTS: 'requests',
  TREASURY: 'treasury',
}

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
}

const SERVICE_CATEGORIES = [
  { key: 'pharmacy_licenses', label: 'تراخيص صيدليات ومخازن', modules: ['pharmacy_license', 'pharmacy_licenses'] },
  { key: 'marketing_orders', label: 'تساهيل تسويق طلبات', modules: ['marketing_order'] },
  { key: 'marketing_offers', label: 'تساهيل تسويق عروض', modules: ['pharmacy_marketing_sale', 'preliminary_inspection_sale', 'licensed_warehouse_marketing', 'place_warehouse_marketing', 'clinic_medical_center_marketing'] },
  { key: 'certificates', label: 'شهادات + فواتير', modules: ['certificate'] },
  { key: 'legal', label: 'استشارات قانونية', modules: ['legal_consultation'] },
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

const Reports = () => {
  const { showToast } = useToast()
  const [activeTab, setActiveTab] = useState(TAB_KEYS.FINANCIAL)
  const [loading, setLoading] = useState(false)
  const [branchFilter, setBranchFilter] = useState(null)
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [search, setSearch] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('')
  const [sortOrderRequests, setSortOrderRequests] = useState('newest_first') // newest_first | oldest_first
  const [sortOrderTreasury, setSortOrderTreasury] = useState('newest_first')
  const [financeSummary, setFinanceSummary] = useState({ total_requests: 0, total_price: 0, total_paid: 0, total_remaining: 0, total_expenses: 0, total_client_money_remaining_with_us: 0 })
  const [financeRequests, setFinanceRequests] = useState([])
  const [treasurySummary, setTreasurySummary] = useState({ current_balance: 0, total_deposits: 0, total_expenses: 0, transactions_count: 0 })
  const [treasuryTransactions, setTreasuryTransactions] = useState([])
  const handlePrintCurrentView = () => {
    triggerPrint()
  }

  const loadData = async () => {
    setLoading(true)
    try {
      const [fSummary, fRequests, tSummary, tTransactions] = await Promise.all([
        getFinanceSummary(branchFilter),
        getFinanceRequests('', '', '', branchFilter),
        getTreasurySummary(branchFilter),
        getTreasuryTransactions('', branchFilter),
      ])
      setFinanceSummary(fSummary || { total_requests: 0, total_price: 0, total_paid: 0, total_remaining: 0, total_expenses: 0, total_client_money_remaining_with_us: 0 })
      setFinanceRequests(Array.isArray(fRequests) ? fRequests : [])
      setTreasurySummary(tSummary || { current_balance: 0, total_deposits: 0, total_expenses: 0, transactions_count: 0 })
      setTreasuryTransactions(Array.isArray(tTransactions) ? tTransactions : [])
    } catch (err) {
      showToast(err?.message || 'حدث خطأ أثناء تحميل التقارير', 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [branchFilter])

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
    return sortedFilteredRequests.reduce((acc, r) => {
      acc.count += 1
      acc.total_price += Number(r.price || 0)
      acc.total_paid += Number(r.paid_amount || 0)
      acc.total_remaining += Number(r.remaining_amount || 0)
      return acc
    }, { count: 0, total_price: 0, total_paid: 0, total_remaining: 0 })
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
      .slice(0, 10)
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

  const STATUS_NAMES = { paid: 'مدفوع كامل', partial: 'مدفوع جزئي', unpaid: 'غير مدفوع' }

  const exportRequestsReport = () => {
    exportCsv(
      'requests-report.csv',
      sortedFilteredRequests.map((r) => ({
        'الخدمة': toArabicTitle(null, r.module_key),
        'العنوان': r.title || '',
        'اسم العميل': r.customer_name || '',
        'الحالة': STATUS_NAMES[r.status] || r.status || '',
        'السعر': formatMoney(r.price),
        'المدفوع': formatMoney(r.paid_amount),
        'المتبقي': formatMoney(r.remaining_amount),
        'التاريخ': r.updated_at || '',
      }))
    )
  }

  const exportTreasuryReport = () => {
    exportCsv(
      'treasury-report.csv',
      sortedFilteredTreasury.map((t) => ({
        'التاريخ': t.transaction_date || '',
        'النوع': t.transaction_type === 'deposit' ? 'إيداع' : 'مصروف',
        'المبلغ': formatMoney(t.amount),
        'البند': t.category || '',
        'ملاحظات': t.notes || '',
        'الرصيد بعد الحركة': formatMoney(t.balance_after),
      }))
    )
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 p-6">
      <style>{`
        @page { size: A4; margin: 12mm; }
        @media print {
          .print-hide { display: none !important; }
          .print-main, .print-main * {
            color: #111827 !important;
            background: transparent !important;
            border-color: #d1d5db !important;
            box-shadow: none !important;
          }
        }
      `}</style>
      <div className="max-w-7xl mx-auto">
        <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-6">
          <div className="print-hide mb-4 flex justify-end">
            <button
              type="button"
              onClick={handlePrintCurrentView}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium"
            >
              طباعة A4
            </button>
          </div>
          <div className="print-hide flex justify-between items-center mb-6 flex-wrap gap-3">
            <h1 className="text-2xl font-bold text-white">التقارير</h1>
            <div className="flex gap-3 items-center">
              <BranchFilter value={branchFilter} onChange={setBranchFilter} />
              <button
              type="button"
              onClick={loadData}
              className="px-4 py-2 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 text-slate-200"
            >
              تحديث البيانات
            </button>
            </div>
          </div>
          <div className="print-hide mb-4">
            <MonthlyTargetProgress />
          </div>

          <div className="print-hide grid grid-cols-1 md:grid-cols-4 gap-3 mb-6">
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
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث (عميل، عنوان، خدمة، تاريخ...)"
              className="md:col-span-2 border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2"
            />
          </div>
          <div className="print-hide flex flex-wrap gap-3 mb-4 items-center">
            <span className="text-slate-300 text-sm">ترتيب الطلبات:</span>
            <select
              value={sortOrderRequests}
              onChange={(e) => setSortOrderRequests(e.target.value)}
              className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm"
            >
              <option value="newest_first">من الأحدث للأقدم</option>
              <option value="oldest_first">من الأقدم للأحدث</option>
            </select>
            <span className="text-slate-400 text-xs">(يطبّق على تقارير الطلبات وتصدير Excel)</span>
          </div>

          <div className="print-hide flex gap-2 mb-6">
            <button
              type="button"
              onClick={() => setActiveTab(TAB_KEYS.FINANCIAL)}
              className={`px-4 py-2 rounded-xl font-medium ${activeTab === TAB_KEYS.FINANCIAL ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-300'}`}
            >
              ملخص مالي
            </button>
            <button
              type="button"
              onClick={() => setActiveTab(TAB_KEYS.REQUESTS)}
              className={`px-4 py-2 rounded-xl font-medium ${activeTab === TAB_KEYS.REQUESTS ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-300'}`}
            >
              تقارير الطلبات
            </button>
            <button
              type="button"
              onClick={() => setActiveTab(TAB_KEYS.TREASURY)}
              className={`px-4 py-2 rounded-xl font-medium ${activeTab === TAB_KEYS.TREASURY ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-300'}`}
            >
              تقارير الخزنة
            </button>
          </div>

          {loading && (
            <div className="flex items-center justify-center gap-3 py-8 mb-4">
              <LoadingSpinner size="lg" />
              <span className="text-slate-300">جاري تحميل التقارير...</span>
            </div>
          )}

          {activeTab === TAB_KEYS.FINANCIAL && (
            <div className="print-main">
              <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-3 mb-4">
                <div className="rounded-lg border border-indigo-500/30 p-4 bg-indigo-500/10">
                  <p className="text-sm text-indigo-300">عدد الطلبات</p>
                  <p className="text-2xl font-bold text-indigo-200">{Number(financeSummary.total_requests || 0)}</p>
                </div>
                <div className="rounded-lg border border-blue-500/30 p-4 bg-blue-500/10">
                  <p className="text-sm text-blue-300">إجمالي السعر</p>
                  <p className="text-2xl font-bold text-blue-200">{formatMoney(financeSummary.total_price)}</p>
                </div>
                <div className="rounded-lg border border-emerald-500/30 p-4 bg-emerald-500/10">
                  <p className="text-sm text-emerald-300">إجمالي المدفوع</p>
                  <p className="text-2xl font-bold text-emerald-200">{formatMoney(financeSummary.total_paid)}</p>
                </div>
                <div className="rounded-lg border border-amber-500/30 p-4 bg-amber-500/10">
                  <p className="text-sm text-amber-300">إجمالي المتبقي</p>
                  <p className="text-2xl font-bold text-amber-200">{formatMoney(financeSummary.total_remaining)}</p>
                </div>
                <div className="rounded-lg border border-rose-500/30 p-4 bg-rose-500/10">
                  <p className="text-sm text-rose-300">إجمالي المصروفات</p>
                  <p className="text-2xl font-bold text-rose-200">{formatMoney(financeSummary.total_expenses)}</p>
                </div>
                <div className="rounded-lg border border-cyan-500/30 p-4 bg-cyan-500/10">
                  <p className="text-sm text-cyan-300">المتبقي معايا من فلوس العملاء</p>
                  <p className="text-2xl font-bold text-cyan-200">{formatMoney(financeSummary.total_client_money_remaining_with_us)}</p>
                </div>
              </div>

              <button
                type="button"
                onClick={exportFinancialSummary}
                className="px-4 py-2 rounded-lg bg-cyan-700 hover:bg-cyan-600 text-white"
              >
                تصدير Excel (CSV)
              </button>
            </div>
          )}

          {activeTab === TAB_KEYS.REQUESTS && (
            <div className="print-main space-y-6">
              <div className="flex justify-between items-center flex-wrap gap-2">
                <div className="flex gap-2 flex-wrap items-center">
                  <select
                    value={sortOrderRequests}
                    onChange={(e) => setSortOrderRequests(e.target.value)}
                    className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm"
                    title="ترتيب الطلبات"
                  >
                    <option value="newest_first">من الأحدث للأقدم</option>
                    <option value="oldest_first">من الأقدم للأحدث</option>
                  </select>
                  <select
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                    className="md:hidden w-full max-w-xs border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm"
                  >
                    <option value="">كل التصنيفات</option>
                    {SERVICE_CATEGORIES.map((c) => (
                      <option key={c.key} value={c.key}>{c.label}</option>
                    ))}
                  </select>
                  <div className="hidden md:flex gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setSelectedCategory('')}
                    className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors ${!selectedCategory ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-300 hover:bg-slate-600/50'}`}
                  >
                    الكل
                  </button>
                  {SERVICE_CATEGORIES.map((cat) => (
                    <button
                      key={cat.key}
                      type="button"
                      onClick={() => setSelectedCategory(selectedCategory === cat.key ? '' : cat.key)}
                      className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors ${selectedCategory === cat.key ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-300 hover:bg-slate-600/50'}`}
                    >
                      {cat.label}
                    </button>
                  ))}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={exportRequestsReport}
                  className="px-4 py-2 rounded-lg bg-cyan-700 hover:bg-cyan-600 text-white text-sm"
                >
                  تصدير Excel (CSV)
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="rounded-lg border border-emerald-500/30 p-4 bg-emerald-500/10 text-emerald-200">
                  مدفوع كامل: {requestsByStatus.paid || 0}
                </div>
                <div className="rounded-lg border border-amber-500/30 p-4 bg-amber-500/10 text-amber-200">
                  مدفوع جزئي: {requestsByStatus.partial || 0}
                </div>
                <div className="rounded-lg border border-rose-500/30 p-4 bg-rose-500/10 text-rose-200">
                  غير مدفوع: {requestsByStatus.unpaid || 0}
                </div>
              </div>

              {selectedCategory && categoryTotals && (
                <div className="rounded-lg border border-cyan-500/30 bg-cyan-500/5 p-4">
                  <h3 className="text-cyan-200 font-bold mb-3">
                    {SERVICE_CATEGORIES.find((c) => c.key === selectedCategory)?.label} — إجمالي {categoryTotals.count} طلب
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-4">
                    <div className="rounded-lg border border-indigo-500/30 p-3 bg-indigo-500/10">
                      <p className="text-xs text-indigo-300">عدد الطلبات</p>
                      <p className="text-xl font-bold text-indigo-200">{categoryTotals.count}</p>
                    </div>
                    <div className="rounded-lg border border-blue-500/30 p-3 bg-blue-500/10">
                      <p className="text-xs text-blue-300">إجمالي السعر</p>
                      <p className="text-xl font-bold text-blue-200">{formatMoney(categoryTotals.total_price)}</p>
                    </div>
                    <div className="rounded-lg border border-emerald-500/30 p-3 bg-emerald-500/10">
                      <p className="text-xs text-emerald-300">إجمالي المدفوع</p>
                      <p className="text-xl font-bold text-emerald-200">{formatMoney(categoryTotals.total_paid)}</p>
                    </div>
                    <div className="rounded-lg border border-amber-500/30 p-3 bg-amber-500/10">
                      <p className="text-xs text-amber-300">إجمالي المتبقي</p>
                      <p className="text-xl font-bold text-amber-200">{formatMoney(categoryTotals.total_remaining)}</p>
                    </div>
                  </div>
                  <h4 className="text-white font-semibold mb-2">تفصيل الخدمات</h4>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-slate-200">
                      <thead>
                        <tr className="border-b border-slate-700">
                          <th className="text-right p-2">الخدمة</th>
                          <th className="text-right p-2">عدد الطلبات</th>
                          <th className="text-right p-2">إجمالي السعر</th>
                          <th className="text-right p-2">إجمالي المدفوع</th>
                          <th className="text-right p-2">إجمالي المتبقي</th>
                        </tr>
                      </thead>
                      <tbody>
                        {requestsByTitle.map((t) => (
                          <tr key={t.title} className="border-b border-slate-800">
                            <td className="p-2">{t.title}</td>
                            <td className="p-2">{t.count}</td>
                            <td className="p-2">{formatMoney(t.total_price)}</td>
                            <td className="p-2">{formatMoney(t.total_paid)}</td>
                            <td className="p-2">{formatMoney(t.total_remaining)}</td>
                          </tr>
                        ))}
                        {!requestsByTitle.length && (
                          <tr><td colSpan={5} className="p-4 text-center text-slate-500">لا توجد طلبات في هذا التصنيف</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {!selectedCategory && (
                <div className="rounded-lg border border-white/10 bg-slate-900/30 p-4">
                  <h3 className="text-white font-bold mb-3">الطلبات حسب الخدمة</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-slate-200">
                      <thead>
                        <tr className="border-b border-slate-700">
                          <th className="text-right p-2">الخدمة</th>
                          <th className="text-right p-2">عدد الطلبات</th>
                          <th className="text-right p-2">إجمالي السعر</th>
                          <th className="text-right p-2">إجمالي المدفوع</th>
                          <th className="text-right p-2">إجمالي المتبقي</th>
                        </tr>
                      </thead>
                      <tbody>
                        {requestsByModule.map((m) => (
                          <tr key={m.module} className="border-b border-slate-800">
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

              <div className="rounded-lg border border-white/10 bg-slate-900/30 p-4">
                <h3 className="text-white font-bold mb-3">أعلى 10 عملاء مديونية</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-slate-200">
                    <thead>
                      <tr className="border-b border-slate-700">
                        <th className="text-right p-2">العميل</th>
                        <th className="text-right p-2">العنوان</th>
                        <th className="text-right p-2">الخدمة</th>
                        <th className="text-right p-2">المتبقي</th>
                      </tr>
                    </thead>
                    <tbody>
                      {topDebtors.map((r) => (
                        <tr key={r.id} className="border-b border-slate-800">
                          <td className="p-2">{r.customer_name || '-'}</td>
                          <td className="p-2">{r.title || '-'}</td>
                          <td className="p-2">{toArabicTitle(null, r.module_key)}</td>
                          <td className="p-2 text-amber-300">{formatMoney(r.remaining_amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {activeTab === TAB_KEYS.TREASURY && (
            <div className="print-main space-y-6">
              <div className="flex justify-between items-center flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-slate-300 text-sm">ترتيب حركات الخزنة:</span>
                  <select
                    value={sortOrderTreasury}
                    onChange={(e) => setSortOrderTreasury(e.target.value)}
                    className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm"
                  >
                    <option value="newest_first">من الأحدث للأقدم</option>
                    <option value="oldest_first">من الأقدم للأحدث</option>
                  </select>
                </div>
                <button
                  type="button"
                  onClick={exportTreasuryReport}
                  className="px-4 py-2 rounded-lg bg-cyan-700 hover:bg-cyan-600 text-white"
                >
                  تصدير Excel (CSV)
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div className="rounded-lg border border-emerald-500/30 p-4 bg-emerald-500/10">
                  <p className="text-sm text-emerald-300">رصيد الخزنة الحالي</p>
                  <p className="text-2xl font-bold text-emerald-200">{formatMoney(treasurySummary.current_balance)}</p>
                </div>
                <div className="rounded-lg border border-blue-500/30 p-4 bg-blue-500/10">
                  <p className="text-sm text-blue-300">إيداعات الفترة</p>
                  <p className="text-2xl font-bold text-blue-200">{formatMoney(filteredTreasuryTotals.deposits)}</p>
                </div>
                <div className="rounded-lg border border-rose-500/30 p-4 bg-rose-500/10">
                  <p className="text-sm text-rose-300">مصروفات الفترة</p>
                  <p className="text-2xl font-bold text-rose-200">{formatMoney(filteredTreasuryTotals.expenses)}</p>
                </div>
                <div className="rounded-lg border border-slate-500/30 p-4 bg-slate-700/20">
                  <p className="text-sm text-slate-300">عدد الحركات (بعد الفلترة)</p>
                  <p className="text-2xl font-bold text-slate-100">{sortedFilteredTreasury.length}</p>
                </div>
              </div>

              <div className="rounded-lg border border-white/10 bg-slate-900/30 p-4">
                <h3 className="text-white font-bold mb-3">أكثر بنود الصرف</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-slate-200">
                    <thead>
                      <tr className="border-b border-slate-700">
                        <th className="text-right p-2">البند</th>
                        <th className="text-right p-2">إجمالي المصروف</th>
                      </tr>
                    </thead>
                    <tbody>
                      {treasuryByCategory.map((r) => (
                        <tr key={r.category} className="border-b border-slate-800">
                          <td className="p-2">{r.category}</td>
                          <td className="p-2">{formatMoney(r.amount)}</td>
                        </tr>
                      ))}
                      {!treasuryByCategory.length && (
                        <tr>
                          <td colSpan={2} className="p-4 text-center text-slate-500">لا توجد بيانات صرف للفترة المحددة</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default Reports
