import { useEffect, useMemo, useRef, useState } from 'react'
import { useToast } from '../contexts/ToastContext'
import LoadingSpinner from '../components/LoadingSpinner'
import DataTable from '../components/DataTable'
import BranchFilter from '../components/BranchFilter'
import {
  addFinanceExpense,
  addFinancePayment,
  approvePendingTreasuryRequest,
  createTreasuryTransaction,
  deleteFinanceExpense,
  deleteFinancePayment,
  deleteTreasuryTransaction,
  getFinanceExpensesTotalInPeriod,
  getFinancePaymentsTotalInPeriod,
  getFinanceRequestDetails,
  getFinanceRequests,
  getFinanceRequestTransactions,
  getFinanceSummary,
  getPendingTreasuryRequests,
  getTreasurySummary,
  getTreasuryTransactions,
  isElectron,
  getPreferApiForData,
  rejectPendingTreasuryRequest,
  setPreferApiForData,
  updateFinanceExpense,
  updateFinancePayment,
  updateTreasuryTransaction,
} from '../api/dataApi'

const SERVICE_CATEGORIES = [
  // التراخيص + الاستشارات القانونية (تاب الاستشارات داخل نفس الصفحة)
  { key: 'licenses_legal', label: 'تراخيص واستشارات قانونية', modules: ['pharmacy_license', 'pharmacy_licenses', 'legal_consultation'] },

  // التسويق
  { key: 'orders', label: 'طلبات', modules: ['marketing_order'], filterFn: (r) => !String(r?.title || '').includes('تشطيبات') },
  { key: 'offers', label: 'عروض', modules: ['pharmacy_marketing_sale', 'preliminary_inspection_sale', 'licensed_warehouse_marketing', 'place_warehouse_marketing', 'clinic_medical_center_marketing'] },
  { key: 'efficiency', label: 'رفع كفاءة', modules: [] }, // Coming soon (لا توجد طلبات مالية حالياً)
  { key: 'tashteebat', label: 'تشطيبات', modules: ['marketing_order'], filterFn: (r) => String(r?.title || '').includes('تشطيبات') },

  // خدمات أخرى
  { key: 'office_services', label: 'خدمات مكتبية', modules: ['office_service'] },
  { key: 'manager_registration', label: 'تسجيل مدير', modules: ['manager_registration_pharmacy'] },
]

const MODULE_NAMES = {
  customers: 'العملاء',
  pharmacy_licenses: 'تراخيص واستشارات قانونية',
  pharmacy_license: 'تراخيص واستشارات قانونية',
  pharmacy_marketing_sale: 'تسويق صيدلية',
  preliminary_inspection_sale: 'معاينة أولية',
  licensed_warehouse_marketing: 'تسويق مخزن مرخص',
  place_warehouse_marketing: 'مكان يصلح مخزن',
  clinic_medical_center_marketing: 'تسويق عيادة / مركز طبي',
  pharmacist_registration: 'تسجيل صيدلي',
  engineering_drawing_request: 'رسم هندسي',
  facility_search_request: 'البحث عن',
  office_service: 'خدمات مكتبية',
  marketing_order: 'طلبات',
  certificate: 'شهادات + فواتير',
  legal_consultation: 'تراخيص واستشارات قانونية',
  manager_registration_pharmacy: 'تسجيل مدير',
}

const toArabicTitle = (title, moduleKey) => {
  if (!title && moduleKey) return MODULE_NAMES[moduleKey] || moduleKey
  if (!title) return 'غير محدد'
  const parts = title.split(' - ')
  if (parts.length >= 2 && MODULE_NAMES[parts[0]]) return MODULE_NAMES[parts[0]]
  if (MODULE_NAMES[title]) return MODULE_NAMES[title]
  return title
}

const formatMoney = (v) => Number(v || 0).toFixed(2)

/** إصلاح احتباس التركيز بعد الحذف/التعديل في Electron */
const releaseFocus = () => {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      try {
        if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) {
          document.activeElement.blur()
        }
      } catch (_) {}
    })
  })
}

const FINANCE_REQUESTS_PAGE_SIZE = 50

const Finances = () => {
  const { showToast } = useToast()
  const [activeTab, setActiveTab] = useState('treasury')
  const [loading, setLoading] = useState(false)
  const [branchFilter, setBranchFilter] = useState(null)
  const [search, setSearch] = useState('')
  const [summary, setSummary] = useState({ current_balance: 0, total_deposits: 0, total_expenses: 0, total_cash: 0, total_bank: 0, transactions_count: 0 })
  const [transactions, setTransactions] = useState([])
  const [financeSummary, setFinanceSummary] = useState({ total_requests: 0, total_price: 0, total_paid: 0, total_remaining: 0, total_expenses: 0, total_client_money_remaining_with_us: 0 })
  const [financeRequests, setFinanceRequests] = useState([])
  const [financeSearch, setFinanceSearch] = useState('')
  const [selectedServiceCategory, setSelectedServiceCategory] = useState('')
  const [sortOrderTreasury, setSortOrderTreasury] = useState('newest_first') // newest_first | oldest_first
  const [sortOrderRequests, setSortOrderRequests] = useState('newest_first')
  const [selectedRequest, setSelectedRequest] = useState(null)
  const [selectedDetails, setSelectedDetails] = useState(null)
  const [selectedDebtorName, setSelectedDebtorName] = useState('')
  const [requestTransactions, setRequestTransactions] = useState({ payments: [], expenses: [], totals: { total_payments: 0, total_expenses: 0, client_money_remaining_with_us: 0 } })
  const [paymentForm, setPaymentForm] = useState({ amount: '', payment_date: new Date().toISOString().slice(0, 10), payment_method: 'cash', notes: '' })
  const [expenseForm, setExpenseForm] = useState({ amount: '', expense_item: '', expense_date: new Date().toISOString().slice(0, 10), notes: '' })
  const [formData, setFormData] = useState({
    transaction_type: 'deposit',
    amount: '',
    category: '',
    notes: '',
    transaction_date: new Date().toISOString().slice(0, 10),
    expense_from_amount: '',
    payment_method: 'cash',
  })
  const [treasuryPaymentMethodFilter, setTreasuryPaymentMethodFilter] = useState('') // '' | 'cash' | 'bank'
  const [preferApi, setPreferApi] = useState(() => (typeof getPreferApiForData === 'function' ? getPreferApiForData() : false))
  const [treasuryDateFrom, setTreasuryDateFrom] = useState('')
  const [treasuryDateTo, setTreasuryDateTo] = useState('')
  const [financePaymentsInPeriod, setFinancePaymentsInPeriod] = useState(0)
  const [financeExpensesInPeriod, setFinanceExpensesInPeriod] = useState(0)
  const [financeRequestsPage, setFinanceRequestsPage] = useState(1)
  const [editingPayment, setEditingPayment] = useState(null)
  const [editingExpense, setEditingExpense] = useState(null)
  const [editingTreasury, setEditingTreasury] = useState(null)
  const [pendingWithdrawals, setPendingWithdrawals] = useState([])
  const [pendingDeposits, setPendingDeposits] = useState([])

  const loadPendingRequests = async () => {
    const { deposits, withdrawals } = await getPendingTreasuryRequests(branchFilter)
    setPendingDeposits(deposits || [])
    setPendingWithdrawals(withdrawals || [])
  }

  const handleApproveWithdrawal = async (req) => {
    const res = await approvePendingTreasuryRequest(req, branchFilter)
    if (!res?.success) {
      showToast(res?.error || 'فشل في تنفيذ السحب', 'error')
      return
    }
    showToast('تم اعتماد السحب وتنفيذه', 'success')
    await loadPendingRequests()
    await loadData()
  }

  const handleRejectWithdrawal = async (req) => {
    const res = await rejectPendingTreasuryRequest(req)
    if (!res?.success) {
      showToast(res?.error || 'فشل في الرفض', 'error')
      return
    }
    showToast('تم رفض طلب السحب', 'info')
    await loadPendingRequests()
  }

  const handleApproveDeposit = async (req) => {
    const res = await approvePendingTreasuryRequest(req, branchFilter)
    if (!res?.success) {
      showToast(res?.error || 'فشل في تنفيذ الإيداع', 'error')
      return
    }
    showToast('تم اعتماد الإيداع وتنفيذه', 'success')
    await loadPendingRequests()
    await loadData()
  }

  const handleRejectDeposit = async (req) => {
    const res = await rejectPendingTreasuryRequest(req)
    if (!res?.success) {
      showToast(res?.error || 'فشل في الرفض', 'error')
      return
    }
    showToast('تم رفض طلب الإيداع', 'info')
    await loadPendingRequests()
  }

  const loadData = async () => {
    setLoading(true)
    const [s, t] = await Promise.all([
      getTreasurySummary(branchFilter),
      getTreasuryTransactions(search, branchFilter),
    ])
    setSummary(s || { current_balance: 0, total_deposits: 0, total_expenses: 0, total_cash: 0, total_bank: 0, transactions_count: 0 })
    setTransactions(Array.isArray(t) ? t : [])
    setLoading(false)
  }

  const loadFinanceData = async () => {
    const [sum, reqs] = await Promise.all([
      getFinanceSummary(branchFilter),
      getFinanceRequests(financeSearch, '', '', branchFilter),
    ])
    setFinanceSummary(sum || { total_requests: 0, total_price: 0, total_paid: 0, total_remaining: 0, total_expenses: 0, total_client_money_remaining_with_us: 0 })
    setFinanceRequests(Array.isArray(reqs) ? reqs : [])
    setFinanceRequestsPage(1)
  }

  const openRequestDetails = async (req) => {
    setSelectedRequest(req)
    const [details, tx] = await Promise.all([
      getFinanceRequestDetails(req.module_key, req.request_id),
      getFinanceRequestTransactions(req.module_key, req.request_id),
    ])
    setSelectedDetails(details)
    setRequestTransactions(tx || { payments: [], expenses: [], totals: { total_payments: 0, total_expenses: 0, client_money_remaining_with_us: 0 } })
  }

  useEffect(() => {
    loadData()
    loadFinanceData()
  }, [branchFilter])

  useEffect(() => {
    if (activeTab === 'requests') loadFinanceData()
  }, [activeTab])

  useEffect(() => {
    if (activeTab === 'treasury') {
      loadPendingRequests()
    }
  }, [activeTab, branchFilter])

  // Refresh treasury when sync completes (Electron)
  const loadDataRef = useRef(loadData)
  loadDataRef.current = loadData
  useEffect(() => {
    if (typeof window !== 'undefined' && window.electronAPI?.onTreasurySynced) {
      const unsub = window.electronAPI.onTreasurySynced(() => loadDataRef.current())
      return unsub
    }
  }, [])

  // مزامنة تلقائية كل 5 ثوانٍ (Electron + وضع محلي)
  useEffect(() => {
    if (!isElectron() || preferApi) return
    const runSync = async () => {
      try {
        const result = await window.electronAPI?.syncTreasuryNow?.()
        if (result?.success) await loadDataRef.current()
      } catch (_) {}
    }
    const id = setInterval(runSync, 5000)
    runSync()
    return () => clearInterval(id)
  }, [preferApi])

  useEffect(() => {
    if (treasuryDateFrom || treasuryDateTo) {
      Promise.all([
        getFinancePaymentsTotalInPeriod(treasuryDateFrom, treasuryDateTo, branchFilter),
        getFinanceExpensesTotalInPeriod(treasuryDateFrom, treasuryDateTo, branchFilter),
      ]).then(([payments, expenses]) => {
        setFinancePaymentsInPeriod(payments)
        setFinanceExpensesInPeriod(expenses)
      })
    } else {
      setFinancePaymentsInPeriod(0)
      setFinanceExpensesInPeriod(0)
    }
  }, [treasuryDateFrom, treasuryDateTo, branchFilter])

  const sortedTransactions = useMemo(() => {
    const dateKey = (t) => (t.transaction_date || t.created_at || '').toString()
    const sorted = [...transactions].sort((a, b) => dateKey(b).localeCompare(dateKey(a)))
    return sortOrderTreasury === 'oldest_first' ? sorted.reverse() : sorted
  }, [transactions, sortOrderTreasury])

  const filteredTransactions = useMemo(() => {
    let list = sortedTransactions
    if (treasuryDateFrom || treasuryDateTo) {
      list = list.filter((t) => {
        const d = (t.transaction_date || t.created_at || '').toString().slice(0, 10)
        if (!d) return false
        if (treasuryDateFrom && d < treasuryDateFrom) return false
        if (treasuryDateTo && d > treasuryDateTo) return false
        return true
      })
    }
    if (treasuryPaymentMethodFilter) {
      list = list.filter((t) => {
        const pm = (t.payment_method || 'cash').toString().toLowerCase()
        return pm === treasuryPaymentMethodFilter
      })
    }
    return list
  }, [sortedTransactions, treasuryDateFrom, treasuryDateTo, treasuryPaymentMethodFilter])

  const treasuryDisplaySummary = useMemo(() => {
    const hasFilter = treasuryDateFrom || treasuryDateTo
    if (!hasFilter) return summary
    const deposits = filteredTransactions
      .filter((t) => t.transaction_type === 'deposit')
      .reduce((s, t) => s + Number(t.amount || 0), 0)
    const expenses = filteredTransactions
      .filter((t) => t.transaction_type === 'expense')
      .reduce((s, t) => s + Number(t.amount || 0), 0)
    const depositsRounded = Math.round(deposits * 100) / 100
    const expensesRounded = Math.round(expenses * 100) / 100
    const paymentsRounded = Math.round(Number(financePaymentsInPeriod || 0) * 100) / 100
    const requestExpensesRounded = Math.round(Number(financeExpensesInPeriod || 0) * 100) / 100
    const isDateFiltered = !!(treasuryDateFrom || treasuryDateTo)
    const netWithPayments = isDateFiltered
      ? Math.round((depositsRounded + paymentsRounded - expensesRounded - requestExpensesRounded) * 100) / 100
      : depositsRounded - expensesRounded
    return {
      current_balance: netWithPayments,
      total_deposits: depositsRounded,
      total_expenses: expensesRounded,
      payments_in_period: paymentsRounded,
      request_expenses_in_period: requestExpensesRounded,
      transactions_count: filteredTransactions.length,
    }
  }, [treasuryDateFrom, treasuryDateTo, summary, filteredTransactions, financePaymentsInPeriod, financeExpensesInPeriod])

  const transactionsWithBalance = useMemo(() => {
    const treasuryCurrent = Number(treasuryDisplaySummary.current_balance || 0)
    const clientMoney = Number(financeSummary.total_client_money_remaining_with_us || 0)
    const isDateFiltered = !!(treasuryDateFrom || treasuryDateTo)
    let treasuryRunning = treasuryCurrent
    return filteredTransactions.map((tx) => {
      const balanceAfter = Math.round((treasuryRunning + (isDateFiltered ? 0 : clientMoney)) * 100) / 100
      const amount = Number(tx.amount || 0)
      if (tx.transaction_type === 'deposit') treasuryRunning -= amount
      else if (tx.transaction_type === 'expense') treasuryRunning += amount
      return { ...tx, balance_after: balanceAfter }
    })
  }, [filteredTransactions, treasuryDisplaySummary.current_balance, financeSummary.total_client_money_remaining_with_us, treasuryDateFrom, treasuryDateTo])

  const filteredRequests = useMemo(() => {
    const cat = SERVICE_CATEGORIES.find((c) => c.key === selectedServiceCategory)
    let list = cat
      ? financeRequests.filter((r) => (cat.modules || []).includes(r.module_key) && (typeof cat.filterFn !== 'function' || cat.filterFn(r)))
      : financeRequests
    if (treasuryDateFrom || treasuryDateTo) {
      list = list.filter((r) => {
        const d = ((r.updated_at || r.created_at || '').toString()).slice(0, 10)
        if (!d) return false
        if (treasuryDateFrom && d < treasuryDateFrom) return false
        if (treasuryDateTo && d > treasuryDateTo) return false
        return true
      })
    }
    const dateKey = (r) => (r.updated_at || r.created_at || '').toString()
    const idKey = (r) => (r.id || r.request_id || '').toString()
    list = [...list].sort((a, b) => {
      const cmp = dateKey(b).localeCompare(dateKey(a))
      if (cmp !== 0) return cmp
      return idKey(a).localeCompare(idKey(b))
    })
    return sortOrderRequests === 'oldest_first' ? list.reverse() : list
  }, [financeRequests, selectedServiceCategory, sortOrderRequests, treasuryDateFrom, treasuryDateTo])

  const totalPages = useMemo(() => Math.max(1, Math.ceil(filteredRequests.length / FINANCE_REQUESTS_PAGE_SIZE)), [filteredRequests.length])
  const paginatedFilteredRequests = useMemo(() => {
    const start = (financeRequestsPage - 1) * FINANCE_REQUESTS_PAGE_SIZE
    return filteredRequests.slice(start, start + FINANCE_REQUESTS_PAGE_SIZE)
  }, [filteredRequests, financeRequestsPage])

  useEffect(() => {
    setFinanceRequestsPage(1)
  }, [selectedServiceCategory, sortOrderRequests, treasuryDateFrom, treasuryDateTo])

  const debtors = useMemo(() => {
    const map = new Map()
    filteredRequests.forEach((r) => {
      const remaining = Number(r.remaining_amount || 0)
      const name = (r.customer_name || '').trim()
      if (!name || !(remaining > 0)) return
      const key = name.toLowerCase()
      const existing = map.get(key) || { customer_name: name, total_remaining: 0, requests: [] }
      existing.total_remaining += remaining
      existing.requests.push(r)
      map.set(key, existing)
    })

    return Array.from(map.values())
      .map((x) => {
        const firstReq = x.requests[0]
        return {
          ...x,
          requests_count: x.requests.length,
          phone: firstReq?.customer_phone || '',
          national_id: firstReq?.customer_national_id || '',
          address: firstReq?.customer_address || '',
        }
      })
      .sort((a, b) => Number(b.total_remaining || 0) - Number(a.total_remaining || 0))
  }, [filteredRequests])

  const selectedDebtor = useMemo(() => {
    if (!selectedDebtorName) return null
    const key = selectedDebtorName.trim().toLowerCase()
    return debtors.find((d) => (d.customer_name || '').trim().toLowerCase() === key) || null
  }, [debtors, selectedDebtorName])

  const categoryBreakdown = useMemo(() => {
    if (!selectedServiceCategory) return []
    const map = {}
    filteredRequests.forEach((r) => {
      const key = toArabicTitle(r.title, r.module_key)
      if (!map[key]) map[key] = { title: key, count: 0, total_price: 0, total_paid: 0, total_remaining: 0 }
      map[key].count += 1
      map[key].total_price += Number(r.price || 0)
      map[key].total_paid += Number(r.paid_amount || 0)
      map[key].total_remaining += Number(r.remaining_amount || 0)
    })
    return Object.values(map).sort((a, b) => b.count - a.count)
  }, [filteredRequests, selectedServiceCategory])

  const financeDisplaySummary = useMemo(() => {
    if (!(treasuryDateFrom || treasuryDateTo)) return financeSummary
    const list = financeRequests.filter((r) => {
      const d = ((r.updated_at || r.created_at || '').toString()).slice(0, 10)
      if (!d) return false
      if (treasuryDateFrom && d < treasuryDateFrom) return false
      if (treasuryDateTo && d > treasuryDateTo) return false
      return true
    })
    const total_price = list.reduce((s, r) => s + Number(r.price || 0), 0)
    const total_paid = list.reduce((s, r) => s + Number(r.paid_amount || 0), 0)
    const total_remaining = list.reduce((s, r) => s + Number(r.remaining_amount || 0), 0)
    return {
      ...financeSummary,
      total_requests: list.length,
      total_price,
      total_paid,
      total_remaining,
    }
  }, [treasuryDateFrom, treasuryDateTo, financeSummary, financeRequests])

  const categoryTotals = useMemo(() => {
    if (!selectedServiceCategory) return null
    return filteredRequests.reduce((acc, r) => {
      acc.count += 1
      acc.total_price += Number(r.price || 0)
      acc.total_paid += Number(r.paid_amount || 0)
      acc.total_remaining += Number(r.remaining_amount || 0)
      return acc
    }, { count: 0, total_price: 0, total_paid: 0, total_remaining: 0 })
  }, [filteredRequests, selectedServiceCategory])

  const handleTogglePreferApi = () => {
    const next = !preferApi
    setPreferApiForData(next)
    setPreferApi(next)
    loadData()
    loadFinanceData()
  }

  const handleSearch = async (e) => {
    e.preventDefault()
    const t = await getTreasuryTransactions(search, branchFilter)
    setTransactions(Array.isArray(t) ? t : [])
  }

  const handleFinanceSearch = async (e) => {
    e.preventDefault()
    const reqs = await getFinanceRequests(financeSearch, '', '', branchFilter)
    setFinanceRequests(Array.isArray(reqs) ? reqs : [])
    setFinanceRequestsPage(1)
  }

  const handleSave = async (e) => {
    e.preventDefault()
    const amount = Number(formData.amount || 0)
    if (!(amount > 0)) {
      showToast('يرجى إدخال مبلغ صحيح أكبر من صفر', 'error')
      return
    }
    const expenseFromAmount = formData.transaction_type === 'deposit' ? Number(formData.expense_from_amount || 0) : 0
    if (formData.transaction_type === 'deposit' && (expenseFromAmount < 0 || expenseFromAmount > amount)) {
      showToast('مصروف من المبلغ يجب أن يكون بين 0 والمبلغ المدخل', 'error')
      return
    }
    if (formData.transaction_type === 'expense' && !formData.category.trim()) {
      showToast('يرجى إدخال بند المصروف', 'error')
      return
    }
    if (formData.transaction_type === 'transfer') {
      const pm = formData.payment_method || 'cash_to_bank'
      if (!['cash_to_bank', 'bank_to_cash'].includes(pm)) {
        showToast('حدد اتجاه النقل', 'error')
        return
      }
    }
    if (formData.transaction_type === 'deposit' && !formData.category.trim()) {
      showToast('يرجى إدخال البند', 'error')
      return
    }

    const txDate = formData.transaction_date || new Date().toISOString().slice(0, 10)
    const category = formData.category.trim()
    const notes = formData.notes

    const txPayload = (overrides = {}) => ({
      transaction_type: formData.transaction_type,
      amount,
      category: formData.transaction_type === 'transfer' ? '' : category,
      notes,
      transaction_date: txDate,
      branchFilter,
      payment_method: formData.transaction_type === 'transfer' ? (formData.payment_method || 'cash_to_bank') : (formData.payment_method || 'cash'),
      ...overrides,
    })
    if (formData.transaction_type === 'deposit' && expenseFromAmount > 0) {
      const res1 = await createTreasuryTransaction(txPayload({
        transaction_type: 'deposit',
        amount,
        category,
        notes: notes ? `${notes} (إيداع ${amount} - مصروف من المبلغ: ${expenseFromAmount})` : `إيداع ${amount} - مصروف من المبلغ: ${expenseFromAmount}`,
      }))
      if (!res1?.success) {
        showToast(res1?.error || 'فشل حفظ الإيداع', 'error')
        return
      }
      const res2 = await createTreasuryTransaction(txPayload({
        transaction_type: 'expense',
        amount: expenseFromAmount,
        category: category ? `مصروف من الإيداع - ${category}` : 'مصروف من الإيداع',
      }))
      if (!res2?.success) {
        showToast(res2?.error || 'فشل حفظ المصروف', 'error')
        return
      }
      showToast('تم حفظ الحركة بنجاح (إيداع ومصروف)', 'success')
    } else {
      const res = await createTreasuryTransaction(txPayload({
        transaction_type: formData.transaction_type,
        amount,
      }))
      if (!res?.success) {
        showToast(res?.error || 'فشل حفظ حركة الخزنة', 'error')
        return
      }
      showToast('تم حفظ حركة الخزنة بنجاح', 'success')
    }
    setFormData((prev) => ({
      ...prev,
      amount: '',
      category: '',
      notes: '',
      expense_from_amount: '',
    }))
    await loadData()
  }

  const handleAddPayment = async (e) => {
    e.preventDefault()
    if (!selectedRequest) return
    const amount = Number(paymentForm.amount || 0)
    if (!(amount > 0)) {
      showToast('يرجى إدخال مبلغ سداد صحيح', 'error')
      return
    }
    const pm = (paymentForm.payment_method || 'cash').toString().toLowerCase()
    if (!['cash', 'bank'].includes(pm)) {
      showToast('يرجى اختيار طريقة الدفع: كاش أو فيزا', 'error')
      return
    }
    const res = await addFinancePayment(selectedRequest.module_key, selectedRequest.request_id, {
      amount,
      payment_date: paymentForm.payment_date,
      payment_method: pm,
      method: pm === 'bank' ? 'فيزا' : 'كاش',
      notes: paymentForm.notes,
    })
    if (!res?.success) {
      showToast(res?.error || 'فشل إضافة السداد', 'error')
      return
    }
    showToast('تم تسجيل السداد بنجاح', 'success')
    setPaymentForm((prev) => ({ ...prev, amount: '', notes: '' }))
    await loadFinanceData()
    await openRequestDetails(selectedRequest)
  }

  const handleAddExpense = async (e) => {
    e.preventDefault()
    if (!selectedRequest) return
    const amount = Number(expenseForm.amount || 0)
    if (!(amount > 0)) {
      showToast('يرجى إدخال مبلغ مصروف صحيح', 'error')
      return
    }
    if (!expenseForm.expense_item.trim()) {
      showToast('يرجى إدخال بند المصروف', 'error')
      return
    }
    const res = await addFinanceExpense(selectedRequest.module_key, selectedRequest.request_id, {
      amount,
      expense_item: expenseForm.expense_item.trim(),
      expense_date: expenseForm.expense_date,
      notes: expenseForm.notes,
    })
    if (!res?.success) {
      showToast(res?.error || 'فشل إضافة المصروف', 'error')
      return
    }
    showToast('تم تسجيل المصروف بنجاح', 'success')
    setExpenseForm((prev) => ({ ...prev, amount: '', expense_item: '', notes: '' }))
    await openRequestDetails(selectedRequest)
    await loadFinanceData()
  }

  const handleDeletePayment = async (p) => {
    if (!window.confirm(`حذف سداد ${Number(p.amount || 0).toFixed(2)}؟`)) return
    releaseFocus()
    const res = await deleteFinancePayment(p.id)
    if (!res?.success) {
      showToast(res?.error || 'فشل الحذف', 'error')
      releaseFocus()
      return
    }
    showToast('تم حذف السداد', 'success')
    if (selectedRequest) await openRequestDetails(selectedRequest)
    await loadFinanceData()
    await loadData()
    releaseFocus()
  }

  const handleEditPayment = async (p, payload) => {
    const res = await updateFinancePayment(p.id, payload)
    if (!res?.success) {
      showToast(res?.error || 'فشل التعديل', 'error')
      releaseFocus()
      return
    }
    showToast('تم تعديل السداد', 'success')
    setEditingPayment(null)
    if (selectedRequest) await openRequestDetails(selectedRequest)
    await loadFinanceData()
    await loadData()
    releaseFocus()
  }

  const handleDeleteExpense = async (x) => {
    if (!window.confirm(`حذف مصروف ${Number(x.amount || 0).toFixed(2)} - ${x.expense_item || ''}؟`)) return
    releaseFocus()
    const res = await deleteFinanceExpense(x.id)
    if (!res?.success) {
      showToast(res?.error || 'فشل الحذف', 'error')
      releaseFocus()
      return
    }
    showToast('تم حذف المصروف', 'success')
    if (selectedRequest) await openRequestDetails(selectedRequest)
    await loadFinanceData()
    releaseFocus()
  }

  const handleEditExpense = async (x, payload) => {
    const res = await updateFinanceExpense(x.id, payload)
    if (!res?.success) {
      showToast(res?.error || 'فشل التعديل', 'error')
      releaseFocus()
      return
    }
    showToast('تم تعديل المصروف', 'success')
    setEditingExpense(null)
    if (selectedRequest) await openRequestDetails(selectedRequest)
    await loadFinanceData()
    releaseFocus()
  }

  const handleDeleteTreasury = async (t) => {
    if (!window.confirm(`حذف حركة ${t.transaction_type === 'deposit' ? 'إيداع' : t.transaction_type === 'expense' ? 'مصروف' : 'نقل'} بمبلغ ${Number(t.amount || 0).toFixed(2)}؟`)) return
    releaseFocus()
    const res = await deleteTreasuryTransaction(t.id)
    if (!res?.success) {
      showToast(res?.error || 'فشل الحذف', 'error')
      releaseFocus()
      return
    }
    showToast('تم حذف الحركة', 'success')
    await loadData()
    releaseFocus()
  }

  const handleEditTreasury = async (t, payload) => {
    const res = await updateTreasuryTransaction(t.id, payload)
    if (!res?.success) {
      showToast(res?.error || 'فشل التعديل', 'error')
      releaseFocus()
      return
    }
    showToast('تم تعديل الحركة', 'success')
    setEditingTreasury(null)
    await loadData()
    releaseFocus()
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 p-6">
      <div className="max-w-7xl mx-auto">
        <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-6">
          <div className="flex justify-between items-center mb-6 flex-wrap gap-3">
            <h1 className="text-2xl font-bold text-white">الماليات</h1>
            <div className="flex items-center gap-3 flex-wrap">
              {isElectron() && (
                <>
                  <button
                    type="button"
                    onClick={handleTogglePreferApi}
                    className={`px-4 py-2.5 rounded-xl text-sm font-medium transition-colors shrink-0 ${preferApi ? 'bg-emerald-600 text-white' : 'bg-slate-700/50 text-slate-300 hover:bg-slate-600/50 border border-slate-600/50'}`}
                    title={preferApi ? 'البيانات من الباكند - اضغط للتبديل لمحلي' : 'البيانات محلية - اضغط لاستخدام الباكند'}
                  >
                    {preferApi ? 'من الباكند' : 'محلي'}
                  </button>
                  {!preferApi && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (window.electronAPI?.syncTreasuryNow) {
                          setLoading(true)
                          try {
                            const result = await window.electronAPI.syncTreasuryNow()
                            if (result?.success === false) {
                              showToast(result?.error || 'فشلت المزامنة', 'error')
                            } else if (result?.push?.lastError) {
                              showToast(`فشل إرسال بعض السجلات: ${result.push.lastError}`, 'error')
                            } else if (result?.push?.pushed > 0 || (result?.pull?.count ?? 0) > 0) {
                              showToast(`تمت المزامنة: ${result?.push?.pushed || 0} مرسلة، ${result?.pull?.count ?? 0} مستلمة`, 'success')
                            } else {
                              showToast('لا توجد حركات للمزامنة (المحلي متطابق مع السيرفر)', 'info')
                            }
                            await loadData()
                          } catch (e) {
                            showToast(e?.message || 'فشلت المزامنة', 'error')
                          } finally {
                            setLoading(false)
                          }
                        }
                      }}
                      className="px-4 py-2.5 rounded-xl text-sm font-medium bg-violet-600/80 hover:bg-violet-600 text-white shrink-0"
                      title="مزامنة الخزنة مع الباكند الآن"
                    >
                      مزامنة الآن
                    </button>
                  )}
                </>
              )}
              <BranchFilter value={branchFilter} onChange={setBranchFilter} />
              {branchFilter && Number(financeSummary?.total_requests || 0) === 0 && (preferApi || !isElectron()) && (
                <button
                  type="button"
                  onClick={() => setBranchFilter(null)}
                  className="px-3 py-2 rounded-lg text-sm bg-amber-500/20 text-amber-200 hover:bg-amber-500/30 border border-amber-500/40"
                  title="الطلبات المالية قد تكون بدون فرع أو في فرع آخر"
                >
                  عرض الكل (الطلبات قد تكون بدون فرع)
                </button>
              )}
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-slate-400 text-sm">من</span>
                <input
                  type="date"
                  value={treasuryDateFrom}
                  onChange={(e) => setTreasuryDateFrom(e.target.value)}
                  className="border border-slate-600/50 bg-slate-700/50 text-white rounded-xl px-3 py-2 text-sm w-[140px]"
                />
                <span className="text-slate-400 text-sm">إلى</span>
                <input
                  type="date"
                  value={treasuryDateTo}
                  onChange={(e) => setTreasuryDateTo(e.target.value)}
                  className="border border-slate-600/50 bg-slate-700/50 text-white rounded-xl px-3 py-2 text-sm w-[140px]"
                />
                {(treasuryDateFrom || treasuryDateTo) && (
                  <button
                    type="button"
                    onClick={() => { setTreasuryDateFrom(''); setTreasuryDateTo('') }}
                    className="text-slate-400 hover:text-white text-sm px-2"
                  >
                    مسح
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setTreasuryPaymentMethodFilter(treasuryPaymentMethodFilter === 'cash' ? '' : 'cash')}
                className={`px-4 py-2.5 rounded-xl text-sm font-medium transition-colors shrink-0 ${treasuryPaymentMethodFilter === 'cash' ? 'bg-amber-600 text-white' : 'bg-slate-700/50 text-slate-300 hover:bg-slate-600/50 border border-slate-600/50'}`}
              >
                كاش
              </button>
              <button
                type="button"
                onClick={() => setTreasuryPaymentMethodFilter(treasuryPaymentMethodFilter === 'bank' ? '' : 'bank')}
                className={`px-4 py-2.5 rounded-xl text-sm font-medium transition-colors shrink-0 ${treasuryPaymentMethodFilter === 'bank' ? 'bg-indigo-600 text-white' : 'bg-slate-700/50 text-slate-300 hover:bg-slate-600/50 border border-slate-600/50'}`}
              >
                حساب بنكي
              </button>
            </div>
          </div>

          <div className="flex gap-2 mb-6">
            <button
              type="button"
              onClick={() => setActiveTab('treasury')}
              className={`px-4 py-2 rounded-xl font-medium ${activeTab === 'treasury' ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-300'}`}
            >
              الخزنة
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('requests')}
              className={`px-4 py-2 rounded-xl font-medium ${activeTab === 'requests' ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-300'}`}
            >
              متابعة كل الطلبات المالية
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('debtors')}
              className={`px-4 py-2 rounded-xl font-medium ${activeTab === 'debtors' ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-300'}`}
            >
              العملاء اللي عليهم مبالغ مستحقة
            </button>
          </div>

          {activeTab === 'treasury' && (
            <>
          <div className="rounded-xl border-2 border-cyan-500/50 bg-cyan-500/10 p-5 mb-4">
            <p className="text-base font-bold text-cyan-200 mb-1">
              {(treasuryDateFrom || treasuryDateTo) ? 'صافي الحركات في الفترة المحددة' : 'رصيد الخزنة الحالي'}
            </p>
            <p className="text-3xl font-bold text-cyan-100">
              {(treasuryDateFrom || treasuryDateTo)
                ? Number(treasuryDisplaySummary.current_balance || 0).toFixed(2)
                : (
                    Number(treasuryDisplaySummary.current_balance || 0) +
                    Number(financeSummary.total_client_money_remaining_with_us || 0)
                  ).toFixed(2)}
            </p>
            <p className="text-sm text-cyan-300/90 mt-2">
              {(treasuryDateFrom || treasuryDateTo)
                ? `= إيداعات الخزنة (${Number(treasuryDisplaySummary.total_deposits || 0).toFixed(2)}) + مدفوعات الطلبات (${Number(treasuryDisplaySummary.payments_in_period || 0).toFixed(2)}) - مصروفات الخزنة (${Number(treasuryDisplaySummary.total_expenses || 0).toFixed(2)}) - مصروفات الطلبات (${Number(treasuryDisplaySummary.request_expenses_in_period || 0).toFixed(2)})`
                : `= حركات الخزنة (${Number(treasuryDisplaySummary.current_balance || 0).toFixed(2)}) + إجمالي المتبقي معاك من فلوس العملاء (${Number(financeSummary.total_client_money_remaining_with_us || 0).toFixed(2)})`}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-6">
            <div className="rounded-lg border border-blue-500/30 p-4 bg-blue-500/10">
              <p className="text-sm text-blue-300">إجمالي السعر (الطلبات المالية){(treasuryDateFrom || treasuryDateTo) && <span className="text-blue-400/80 text-xs mr-1">(فترة)</span>}</p>
              <p className="text-2xl font-bold text-blue-200">{formatMoney(financeDisplaySummary.total_price)}</p>
            </div>
            <div className="rounded-lg border border-emerald-500/30 p-4 bg-emerald-500/10">
              <p className="text-sm text-emerald-300">إجمالي الإيداعات</p>
              <p className="text-2xl font-bold text-emerald-200">{Number(treasuryDisplaySummary.total_deposits || 0).toFixed(2)}</p>
            </div>
            <div className="rounded-lg border border-rose-500/30 p-4 bg-rose-500/10">
              <p className="text-sm text-rose-300">إجمالي المصروفات</p>
              <p className="text-2xl font-bold text-rose-200">{Number(treasuryDisplaySummary.total_expenses || 0).toFixed(2)}</p>
            </div>
            <div className="rounded-lg border border-slate-500/30 p-4 bg-slate-700/20">
              <p className="text-sm text-slate-300">عدد الحركات</p>
              <p className="text-2xl font-bold text-slate-100">{Number(treasuryDisplaySummary.transactions_count || 0)}</p>
            </div>
          </div>

          {(treasuryDateFrom || treasuryDateTo) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-6">
              <div className="rounded-lg border border-violet-500/30 p-4 bg-violet-500/10">
                <p className="text-sm text-violet-300">إجمالي المدفوع للطلبات في الفترة</p>
                <p className="text-xl font-bold text-violet-200">{Number(treasuryDisplaySummary.payments_in_period || 0).toFixed(2)}</p>
              </div>
              <div className="rounded-lg border border-rose-500/30 p-4 bg-rose-500/10">
                <p className="text-sm text-rose-300">مصروفات الطلبات (من فلوس الطلبات) في الفترة</p>
                <p className="text-xl font-bold text-rose-200">{Number(treasuryDisplaySummary.request_expenses_in_period || 0).toFixed(2)}</p>
              </div>
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
            <div className="rounded-lg border border-amber-500/30 p-4 bg-amber-500/10">
              <p className="text-sm text-amber-300">إجمالي الكاش</p>
              <p className="text-xl font-bold text-amber-200">{Number(summary.total_cash || 0).toFixed(2)}</p>
            </div>
            <div className="rounded-lg border border-indigo-500/30 p-4 bg-indigo-500/10">
              <p className="text-sm text-indigo-300">إجمالي الحساب البنكي</p>
              <p className="text-xl font-bold text-indigo-200">{Number(summary.total_bank || 0).toFixed(2)}</p>
            </div>
            <div className="rounded-lg border border-cyan-500/30 p-4 bg-cyan-500/10">
              <p className="text-sm text-cyan-300">إجمالي المتبقي معاك من فلوس العملاء{(treasuryDateFrom || treasuryDateTo) && <span className="text-cyan-400/80 text-xs mr-1">(كلي)</span>}</p>
              <p className="text-xl font-bold text-cyan-200">{formatMoney(financeSummary.total_client_money_remaining_with_us)}</p>
            </div>
            <div className="rounded-lg border border-amber-500/30 p-4 bg-amber-500/10">
              <p className="text-sm text-amber-300">إجمالي المتبقي من الطلبات (مستحق من العملاء){(treasuryDateFrom || treasuryDateTo) && <span className="text-amber-400/80 text-xs mr-1">(فترة)</span>}</p>
              <p className="text-xl font-bold text-amber-200">{formatMoney(financeDisplaySummary.total_remaining)}</p>
            </div>
          </div>

          {((pendingDeposits?.length || 0) + (pendingWithdrawals?.length || 0)) > 0 && (
            <div className="rounded-lg border-2 border-amber-500/50 bg-amber-500/10 p-4 mb-6 space-y-4">
              <h2 className="font-bold text-lg text-amber-200 mb-2">طلبات في انتظار الموافقة</h2>

              {pendingDeposits.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-emerald-300 mb-2">طلبات إيداع</h3>
                  <div className="space-y-3">
                    {pendingDeposits.map((req) => (
                      <div key={req.id} className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-slate-800/50 border border-emerald-500/30">
                        <div>
                          <span className="text-emerald-400 font-semibold">+{Number(req.amount || 0).toFixed(2)}</span>
                          <span className="text-slate-400 text-sm mr-2">— {req.category || '-'}</span>
                          <span className="text-slate-500 text-xs">({req.payment_method === 'bank' ? 'حساب بنكي' : 'كاش'})</span>
                          {req.notes && <span className="text-slate-500 text-xs mr-1">— {req.notes}</span>}
                          {req.from_page && <span className="text-amber-400/80 text-xs mr-1">من {req.from_page}</span>}
                        </div>
                        <div className="flex gap-2">
                          <button type="button" onClick={() => handleApproveDeposit(req)} className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium">موافقة</button>
                          <button type="button" onClick={() => handleRejectDeposit(req)} className="px-3 py-1.5 rounded-lg bg-slate-600 hover:bg-slate-500 text-white text-sm">رفض</button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {pendingWithdrawals.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-amber-300 mb-2">طلبات سحب</h3>
                  <div className="space-y-3">
                    {pendingWithdrawals.map((req) => (
                  <div key={req.id} className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-slate-800/50 border border-amber-500/30">
                    <div>
                      <span className="font-semibold text-white">{Number(req.amount || 0).toFixed(2)}</span>
                      <span className="text-slate-400 text-sm mr-2">— {req.category || '-'}</span>
                      <span className="text-slate-500 text-xs">({req.payment_method === 'bank' ? 'حساب بنكي' : 'كاش'})</span>
                      {req.notes && <span className="text-slate-500 text-xs mr-1">— {req.notes}</span>}
                      {req.from_page && <span className="text-amber-400/80 text-xs mr-1">من {req.from_page}</span>}
                    </div>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => handleApproveWithdrawal(req)} className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium">
                        موافقة
                      </button>
                      <button type="button" onClick={() => handleRejectWithdrawal(req)} className="px-3 py-1.5 rounded-lg bg-slate-600 hover:bg-slate-500 text-white text-sm">
                        رفض
                      </button>
                    </div>
                  </div>
                ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="rounded-lg border border-white/10 bg-slate-900/30 p-4">
              <h2 className="font-bold text-lg text-white mb-3">إضافة حركة خزنة</h2>
              <form onSubmit={handleSave} className="space-y-3">
                <select
                  value={formData.transaction_type}
                  onChange={(e) => {
                  const v = e.target.value
                  setFormData((prev) => ({
                    ...prev,
                    transaction_type: v,
                    payment_method: v === 'transfer' ? 'cash_to_bank' : (prev.payment_method && ['cash_to_bank', 'bank_to_cash'].includes(prev.payment_method) ? 'cash' : prev.payment_method || 'cash'),
                  }))
                }}
                  className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2"
                >
                  <option value="deposit">إيداع (إضافة فلوس)</option>
                  <option value="expense">مصروف (سحب فلوس)</option>
                  <option value="transfer">نقل (من كاش لحساب بنكي أو العكس)</option>
                </select>

                {formData.transaction_type === 'transfer' ? (
                  <div className="flex gap-3 flex-wrap">
                    <span className="text-slate-300 text-sm">النقل:</span>
                    <label className="flex items-center gap-2 cursor-pointer text-slate-200 text-sm">
                      <input
                        type="radio"
                        name="transfer_direction"
                        checked={(formData.payment_method || 'cash_to_bank') === 'cash_to_bank'}
                        onChange={() => setFormData((prev) => ({ ...prev, payment_method: 'cash_to_bank' }))}
                        className="rounded"
                      />
                      من كاش → حساب بنكي
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer text-slate-200 text-sm">
                      <input
                        type="radio"
                        name="transfer_direction"
                        checked={formData.payment_method === 'bank_to_cash'}
                        onChange={() => setFormData((prev) => ({ ...prev, payment_method: 'bank_to_cash' }))}
                        className="rounded"
                      />
                      من حساب بنكي → كاش
                    </label>
                  </div>
                ) : (
                <div className="flex gap-3">
                  <span className="text-slate-300 text-sm">طريقة الدفع:</span>
                  <label className="flex items-center gap-2 cursor-pointer text-slate-200 text-sm">
                    <input
                      type="radio"
                      name="payment_method"
                      checked={(formData.payment_method || 'cash') === 'cash'}
                      onChange={() => setFormData((prev) => ({ ...prev, payment_method: 'cash' }))}
                      className="rounded"
                    />
                    كاش
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-slate-200 text-sm">
                    <input
                      type="radio"
                      name="payment_method"
                      checked={(formData.payment_method || 'cash') === 'bank'}
                      onChange={() => setFormData((prev) => ({ ...prev, payment_method: 'bank' }))}
                      className="rounded"
                    />
                    حساب بنكي / انستا باي
                  </label>
                </div>
                )}

                {formData.transaction_type === 'transfer' ? (
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={formData.amount}
                    onChange={(e) => setFormData((prev) => ({ ...prev, amount: e.target.value }))}
                    placeholder="المبلغ المنقول"
                    className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2"
                  />
                ) : (
                  <>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={formData.amount}
                      onChange={(e) => setFormData((prev) => ({ ...prev, amount: e.target.value }))}
                      placeholder="المبلغ"
                      className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2"
                    />
                    <input
                      value={formData.category}
                      onChange={(e) => setFormData((prev) => ({ ...prev, category: e.target.value }))}
                      placeholder={formData.transaction_type === 'expense' ? 'البند (مطلوب للمصروف)' : 'البند (مطلوب)'}
                      className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2"
                    />
                  </>
                )}

                {formData.transaction_type === 'deposit' && (
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={formData.expense_from_amount}
                    onChange={(e) => setFormData((prev) => ({ ...prev, expense_from_amount: e.target.value }))}
                    placeholder="مصروف من المبلغ دي (اختياري - يُطرح من الإيداع)"
                    className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2"
                  />
                )}

                <input
                  type="date"
                  value={formData.transaction_date}
                  onChange={(e) => setFormData((prev) => ({ ...prev, transaction_date: e.target.value }))}
                  className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2"
                />
                <textarea
                  value={formData.notes}
                  onChange={(e) => setFormData((prev) => ({ ...prev, notes: e.target.value }))}
                  rows={3}
                  placeholder="ملاحظات"
                  className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2"
                />
                <button className="w-full rounded-lg bg-blue-600 hover:bg-blue-700 text-white py-2 font-semibold">
                  حفظ الحركة
                </button>
              </form>
            </div>

            <div className="lg:col-span-2 rounded-lg border border-white/10 bg-slate-900/30 p-4 relative">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-bold text-lg text-white">تقرير الخزنة</h2>
                {loading && (
                  <div className="flex items-center gap-2 text-slate-400">
                    <LoadingSpinner size="sm" />
                    <span className="text-sm">جاري التحميل...</span>
                  </div>
                )}
              </div>
              <form onSubmit={handleSearch} className="mb-3 flex gap-2">
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="بحث (نوع الحركة، البند، التاريخ، الملاحظات، المبلغ...)"
                  className="flex-1 border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2"
                />
                <button className="rounded-lg bg-slate-700 hover:bg-slate-800 text-white px-4">بحث</button>
              </form>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <span className="text-slate-300 text-sm">ترتيب الحركات:</span>
                <select
                  value={sortOrderTreasury}
                  onChange={(e) => setSortOrderTreasury(e.target.value)}
                  className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm"
                >
                  <option value="newest_first">من الأحدث للأقدم</option>
                  <option value="oldest_first">من الأقدم للأحدث</option>
                </select>
              </div>

              <DataTable
                columns={[
                  { key: 'transaction_date', label: 'التاريخ', render: (v) => v || '-' },
                  { key: 'transaction_type', label: 'النوع', render: (v) => (
                    <span className={`px-2 py-1 rounded text-xs ${
                      v === 'deposit' ? 'bg-emerald-100 text-emerald-800' :
                      v === 'expense' ? 'bg-rose-100 text-rose-800' :
                      'bg-violet-100 text-violet-800'
                    }`}>
                      {v === 'deposit' ? 'إيداع' : v === 'expense' ? 'مصروف' : 'نقل'}
                    </span>
                  )},
                  { key: 'payment_method', label: 'طريقة الدفع / النقل', render: (v) => {
                    const pm = v || 'cash'
                    if (pm === 'cash_to_bank') return <span className="px-2 py-1 rounded text-xs bg-amber-100 text-amber-800">كاش → بنكي</span>
                    if (pm === 'bank_to_cash') return <span className="px-2 py-1 rounded text-xs bg-indigo-100 text-indigo-800">بنكي → كاش</span>
                    return <span className={`px-2 py-1 rounded text-xs ${pm === 'cash' ? 'bg-amber-100 text-amber-800' : 'bg-indigo-100 text-indigo-800'}`}>
                      {pm === 'cash' ? 'كاش' : 'حساب بنكي'}
                    </span>
                  }},
                  { key: 'amount', label: 'المبلغ', render: (v) => <span className="font-semibold">{Number(v || 0).toFixed(2)}</span> },
                  { key: 'category', label: 'البند', render: (v) => v || '-' },
                  { key: 'created_by_username', label: 'المستخدم', render: (v) => v || '-' },
                  { key: 'balance_after', label: 'الرصيد بعد الحركة', render: (v) => <span className="font-semibold text-cyan-300">{Number(v || 0).toFixed(2)}</span> },
                  { key: 'notes', label: 'ملاحظات', render: (v) => v || '-' },
                  { key: 'actions', label: 'إجراءات', render: (_, row) => (
                    <div className="flex gap-1">
                      <button type="button" onClick={() => setEditingTreasury(editingTreasury?.id === row.id ? null : row)} className="px-2 py-1 rounded bg-slate-600 hover:bg-slate-500 text-white text-xs">تعديل</button>
                      <button type="button" onClick={() => handleDeleteTreasury(row)} className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-xs">حذف</button>
                    </div>
                  ) },
                ]}
                data={transactionsWithBalance}
                emptyMessage="لا توجد حركات خزنة حتى الآن"
              />
              {editingTreasury && (
                <div className="mt-3 p-3 rounded-lg border border-slate-600 bg-slate-800/80 space-y-2">
                  <p className="text-slate-200 text-sm font-medium">تعديل حركة الخزنة</p>
                  <div className="flex flex-wrap gap-2 items-center">
                    <input type="number" step="0.01" min="0" defaultValue={editingTreasury.amount} id="edit-t-amount" placeholder="المبلغ" className="w-28 border border-slate-600 rounded px-2 py-1 text-sm bg-slate-700 text-white" />
                    <input type="text" defaultValue={editingTreasury.category || ''} id="edit-t-category" placeholder="البند" className="w-40 border border-slate-600 rounded px-2 py-1 text-sm bg-slate-700 text-white" />
                    <input type="date" defaultValue={(editingTreasury.transaction_date || '').slice(0, 10)} id="edit-t-date" className="border border-slate-600 rounded px-2 py-1 text-sm bg-slate-700 text-white" />
                    <input type="text" defaultValue={editingTreasury.notes || ''} id="edit-t-notes" placeholder="ملاحظات" className="w-48 border border-slate-600 rounded px-2 py-1 text-sm bg-slate-700 text-white" />
                    <button type="button" onClick={async () => {
                      const amount = Number(document.getElementById('edit-t-amount')?.value || 0)
                      const category = document.getElementById('edit-t-category')?.value?.trim() || ''
                      const date = document.getElementById('edit-t-date')?.value || ''
                      const notes = document.getElementById('edit-t-notes')?.value || ''
                      if (amount <= 0) { showToast('المبلغ يجب أن يكون أكبر من صفر', 'error'); return }
                      await handleEditTreasury(editingTreasury, { amount, category, transaction_date: date, notes })
                    }} className="px-3 py-1 rounded bg-emerald-600 text-white text-sm">حفظ</button>
                    <button type="button" onClick={() => setEditingTreasury(null)} className="px-3 py-1 rounded bg-slate-500 text-white text-sm">إلغاء</button>
                  </div>
                </div>
              )}
            </div>
          </div>
            </>
          )}

          {activeTab === 'requests' && (
            <>
              {(treasuryDateFrom || treasuryDateTo) && (
                <p className="text-cyan-300/90 text-sm mb-4">عرض الطلبات من {treasuryDateFrom || '...'} إلى {treasuryDateTo || '...'}</p>
              )}
              <div className="flex gap-2 flex-wrap mb-4 items-center">
                <select
                  value={selectedServiceCategory}
                  onChange={(e) => setSelectedServiceCategory(e.target.value)}
                  className="md:hidden w-full max-w-xs border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm"
                >
                  <option value="">كل الخدمات</option>
                  {SERVICE_CATEGORIES.map((c) => (
                    <option key={c.key} value={c.key}>{c.label}</option>
                  ))}
                </select>
                <div className="hidden md:flex gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setSelectedServiceCategory('')}
                  className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors ${!selectedServiceCategory ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-300 hover:bg-slate-600/50'}`}
                >
                  الكل
                </button>
                {SERVICE_CATEGORIES.map((cat) => (
                  <button
                    key={cat.key}
                    type="button"
                    onClick={() => setSelectedServiceCategory(selectedServiceCategory === cat.key ? '' : cat.key)}
                    className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors ${selectedServiceCategory === cat.key ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-300 hover:bg-slate-600/50'}`}
                  >
                    {cat.label}
                  </button>
                ))}
                </div>
              </div>

              {selectedServiceCategory && categoryTotals && (
                <div className="rounded-lg border border-cyan-500/30 bg-cyan-500/5 p-4 mb-6">
                  <h3 className="text-cyan-200 font-bold mb-3">
                    {SERVICE_CATEGORIES.find((c) => c.key === selectedServiceCategory)?.label} — إجمالي {categoryTotals.count} طلب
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
                        {categoryBreakdown.map((t) => (
                          <tr key={t.title} className="border-b border-slate-800">
                            <td className="p-2">{t.title}</td>
                            <td className="p-2">{t.count}</td>
                            <td className="p-2">{formatMoney(t.total_price)}</td>
                            <td className="p-2">{formatMoney(t.total_paid)}</td>
                            <td className="p-2">{formatMoney(t.total_remaining)}</td>
                          </tr>
                        ))}
                        {!categoryBreakdown.length && (
                          <tr><td colSpan={5} className="p-4 text-center text-slate-500">لا توجد طلبات في هذا التصنيف</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {!selectedServiceCategory && (
                <div className="grid grid-cols-1 md:grid-cols-6 gap-3 mb-6">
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
                    <p className="text-sm text-rose-300">إجمالي مصروفات الطلبات</p>
                    <p className="text-2xl font-bold text-rose-200">{formatMoney(financeSummary.total_expenses)}</p>
                  </div>
                  <div className="rounded-lg border border-cyan-500/30 p-4 bg-cyan-500/10">
                    <p className="text-sm text-cyan-300">إجمالي المتبقي معايا من فلوس العملاء</p>
                    <p className="text-2xl font-bold text-cyan-200">{formatMoney(financeSummary.total_client_money_remaining_with_us)}</p>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="rounded-lg border border-white/10 bg-slate-900/30 p-4">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="font-bold text-lg text-white">{selectedServiceCategory ? SERVICE_CATEGORIES.find((c) => c.key === selectedServiceCategory)?.label : 'كل الطلبات'}</h2>
                  </div>
                  <form onSubmit={handleFinanceSearch} className="mb-3 flex gap-2">
                    <input
                      value={financeSearch}
                      onChange={(e) => setFinanceSearch(e.target.value)}
                      placeholder="بحث (العميل، الخدمة، العنوان، رقم الطلب، الحالة...)"
                      className="flex-1 border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2"
                    />
                    <button type="submit" className="rounded-lg bg-slate-700 hover:bg-slate-800 text-white px-4">بحث</button>
                    <button
                      type="button"
                      onClick={() => loadFinanceData()}
                      className="rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white px-4"
                      title="تحديث القائمة"
                    >
                      تحديث
                    </button>
                  </form>
                  <div className="mb-3 flex items-center gap-2">
                    <span className="text-slate-300 text-sm">ترتيب الطلبات:</span>
                    <select
                      value={sortOrderRequests}
                      onChange={(e) => setSortOrderRequests(e.target.value)}
                      className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm"
                    >
                      <option value="newest_first">من الأحدث للأقدم</option>
                      <option value="oldest_first">من الأقدم للأحدث</option>
                    </select>
                  </div>
                  <div className="max-h-[520px] overflow-auto divide-y divide-slate-800">
                    {paginatedFilteredRequests.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => openRequestDetails(r)}
                        className={`w-full text-right p-3 hover:bg-slate-700/30 ${selectedRequest?.id === r.id ? 'bg-cyan-500/10 border border-cyan-500/30 rounded-lg' : ''}`}
                      >
                        <p className="text-white font-semibold">{toArabicTitle(r.title, r.module_key)}</p>
                        <p className="text-slate-400 text-xs">{r.customer_name || '-'}</p>
                        <p className="text-slate-300 text-xs mt-1">السعر: {formatMoney(r.price)} | المدفوع: {formatMoney(r.paid_amount)} | المتبقي: {formatMoney(r.remaining_amount)}</p>
                      </button>
                    ))}
                    {!loading && filteredRequests.length === 0 && <p className="text-center text-slate-500 py-8">لا توجد طلبات مالية مرتبطة بعد</p>}
                  </div>
                  {filteredRequests.length > 0 && (
                    <div className="mt-3 flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-slate-400 text-sm">
                        صفحة {financeRequestsPage} من {totalPages} — عرض {paginatedFilteredRequests.length} من {filteredRequests.length} طلب
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setFinanceRequestsPage((p) => Math.max(1, p - 1))}
                          disabled={financeRequestsPage <= 1}
                          className="px-4 py-2 rounded-lg text-sm font-medium bg-slate-700 hover:bg-slate-600 text-white disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-slate-700"
                        >
                          السابق
                        </button>
                        <button
                          type="button"
                          onClick={() => setFinanceRequestsPage((p) => Math.min(totalPages, p + 1))}
                          disabled={financeRequestsPage >= totalPages}
                          className="px-4 py-2 rounded-lg text-sm font-medium bg-slate-700 hover:bg-slate-600 text-white disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-slate-700"
                        >
                          التالي
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-white/10 bg-slate-900/30 p-4">
                  <h2 className="font-bold text-lg text-white mb-3">تفاصيل الطلب المالي</h2>
                  {!selectedRequest ? (
                    <p className="text-slate-500">اختر طلبًا من القائمة لعرض التفاصيل وإضافة السداد/المصروفات.</p>
                  ) : (
                    <div className="space-y-4">
                      <div className="rounded-lg bg-slate-800/50 p-3 border border-slate-700">
                        <p className="text-white font-semibold">{toArabicTitle(selectedDetails?.title || selectedRequest.title, selectedRequest.module_key)}</p>
                        <p className="text-slate-400 text-sm">العميل: {selectedDetails?.customer_name || '-'}</p>
                        <p className="text-slate-300 text-sm">السعر: {Number(selectedDetails?.price || 0).toFixed(2)} | المدفوع: {Number(selectedDetails?.paid_amount || 0).toFixed(2)} | المتبقي: {Number(selectedDetails?.remaining_amount || 0).toFixed(2)}</p>
                        <p className="text-cyan-300 text-sm mt-1">
                          إجمالي اللي متبقي معايا من فلوس العميل: {Number(selectedDetails?.client_money_remaining_with_us ?? requestTransactions?.totals?.client_money_remaining_with_us ?? 0).toFixed(2)}
                        </p>
                      </div>

                      <form onSubmit={handleAddPayment} className="space-y-2 border border-emerald-500/20 bg-emerald-500/5 rounded-lg p-3">
                        <p className="text-emerald-300 font-medium">إضافة سداد جديد</p>
                        <div className="grid grid-cols-2 gap-2">
                          <input type="number" min="0" step="1" value={paymentForm.amount} onChange={(e) => setPaymentForm((p) => ({ ...p, amount: e.target.value }))} placeholder="المبلغ" className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2" />
                          <input type="date" value={paymentForm.payment_date} onChange={(e) => setPaymentForm((p) => ({ ...p, payment_date: e.target.value }))} className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2" />
                        </div>
                        <div className="flex items-center gap-4">
                          <span className="text-slate-300 text-sm">طريقة الدفع <span className="text-rose-400">*</span></span>
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input type="radio" name="payment_method" checked={(paymentForm.payment_method || 'cash') === 'cash'} onChange={() => setPaymentForm((p) => ({ ...p, payment_method: 'cash' }))} className="w-4 h-4 accent-emerald-500" />
                            <span className="text-white">كاش</span>
                          </label>
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input type="radio" name="payment_method" checked={(paymentForm.payment_method || 'cash') === 'bank'} onChange={() => setPaymentForm((p) => ({ ...p, payment_method: 'bank' }))} className="w-4 h-4 accent-emerald-500" />
                            <span className="text-white">فيزا / حساب بنكي</span>
                          </label>
                        </div>
                        <input value={paymentForm.notes} onChange={(e) => setPaymentForm((p) => ({ ...p, notes: e.target.value }))} placeholder="ملاحظات" className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2" />
                        <button className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white py-2">تسجيل السداد</button>
                      </form>

                      <form onSubmit={handleAddExpense} className="space-y-2 border border-rose-500/20 bg-rose-500/5 rounded-lg p-3">
                        <p className="text-rose-300 font-medium">إضافة مصروف من أموال الطلب</p>
                        <div className="grid grid-cols-2 gap-2">
                          <input type="number" min="0" step="1" value={expenseForm.amount} onChange={(e) => setExpenseForm((p) => ({ ...p, amount: e.target.value }))} placeholder="المبلغ" className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2" />
                          <input type="date" value={expenseForm.expense_date} onChange={(e) => setExpenseForm((p) => ({ ...p, expense_date: e.target.value }))} className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2" />
                        </div>
                        <input value={expenseForm.expense_item} onChange={(e) => setExpenseForm((p) => ({ ...p, expense_item: e.target.value }))} placeholder="البند" className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2" />
                        <input value={expenseForm.notes} onChange={(e) => setExpenseForm((p) => ({ ...p, notes: e.target.value }))} placeholder="ملاحظات" className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2" />
                        <button className="w-full rounded-lg bg-rose-600 hover:bg-rose-700 text-white py-2">تسجيل المصروف</button>
                      </form>

                      <div className="border border-slate-700 rounded-lg p-3">
                        <p className="text-white font-medium mb-2">الخط الزمني للحركات</p>
                        <div className="space-y-2 max-h-52 overflow-auto">
                          {(requestTransactions.payments || []).map((p) => (
                            <div key={`p-${p.id}`} className="text-sm bg-emerald-500/10 border border-emerald-500/20 rounded p-2 text-emerald-200">
                              <div className="flex items-center justify-between gap-2">
                                <span>سداد: {Number(p.amount || 0).toFixed(2)} — {p.payment_date || '-'} — {p.method || 'كاش'}</span>
                                <div className="flex gap-1 shrink-0">
                                  <button type="button" onClick={() => setEditingPayment(editingPayment?.id === p.id ? null : p)} className="px-2 py-1 rounded bg-slate-600 hover:bg-slate-500 text-white text-xs">تعديل</button>
                                  <button type="button" onClick={() => handleDeletePayment(p)} className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-xs">حذف</button>
                                </div>
                              </div>
                              {editingPayment?.id === p.id && (
                                <div className="mt-2 flex flex-wrap gap-2 p-2 rounded bg-slate-800/80">
                                  <input type="number" step="0.01" min="0" defaultValue={p.amount} id={`edit-p-amt-${p.id}`} placeholder="المبلغ" className="w-24 border border-slate-600 rounded px-2 py-1 text-sm" />
                                  <input type="date" defaultValue={(p.payment_date || '').slice(0, 10)} id={`edit-p-date-${p.id}`} className="border border-slate-600 rounded px-2 py-1 text-sm" />
                                  <select defaultValue={(p.method || 'كاش').toLowerCase().includes('فيزا') ? 'bank' : 'cash'} id={`edit-p-method-${p.id}`} className="border border-slate-600 rounded px-2 py-1 text-sm">
                                    <option value="cash">كاش</option>
                                    <option value="bank">فيزا</option>
                                  </select>
                                  <button type="button" onClick={async () => {
                                    const amt = Number(document.getElementById(`edit-p-amt-${p.id}`)?.value || 0)
                                    const date = document.getElementById(`edit-p-date-${p.id}`)?.value || ''
                                    const method = document.getElementById(`edit-p-method-${p.id}`)?.value || 'cash'
                                    if (amt <= 0) { showToast('المبلغ يجب أن يكون أكبر من صفر', 'error'); return }
                                    await handleEditPayment(p, { amount: amt, payment_date: date, payment_method: method })
                                  }} className="px-2 py-1 rounded bg-emerald-600 text-white text-xs">حفظ</button>
                                  <button type="button" onClick={() => setEditingPayment(null)} className="px-2 py-1 rounded bg-slate-500 text-white text-xs">إلغاء</button>
                                </div>
                              )}
                            </div>
                          ))}
                          {(requestTransactions.expenses || []).map((x) => (
                            <div key={`e-${x.id}`} className="text-sm bg-rose-500/10 border border-rose-500/20 rounded p-2 text-rose-200">
                              <div className="flex items-center justify-between gap-2">
                                <span>مصروف: {Number(x.amount || 0).toFixed(2)} — {x.expense_item || '-'} — {x.expense_date || '-'}</span>
                                <div className="flex gap-1 shrink-0">
                                  <button type="button" onClick={() => setEditingExpense(editingExpense?.id === x.id ? null : x)} className="px-2 py-1 rounded bg-slate-600 hover:bg-slate-500 text-white text-xs">تعديل</button>
                                  <button type="button" onClick={() => handleDeleteExpense(x)} className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-xs">حذف</button>
                                </div>
                              </div>
                              {editingExpense?.id === x.id && (
                                <div className="mt-2 flex flex-wrap gap-2 p-2 rounded bg-slate-800/80">
                                  <input type="number" step="0.01" min="0" defaultValue={x.amount} id={`edit-e-amt-${x.id}`} placeholder="المبلغ" className="w-24 border border-slate-600 rounded px-2 py-1 text-sm" />
                                  <input type="text" defaultValue={x.expense_item || ''} id={`edit-e-item-${x.id}`} placeholder="البند" className="w-32 border border-slate-600 rounded px-2 py-1 text-sm" />
                                  <input type="date" defaultValue={(x.expense_date || '').slice(0, 10)} id={`edit-e-date-${x.id}`} className="border border-slate-600 rounded px-2 py-1 text-sm" />
                                  <button type="button" onClick={async () => {
                                    const amt = Number(document.getElementById(`edit-e-amt-${x.id}`)?.value || 0)
                                    const item = document.getElementById(`edit-e-item-${x.id}`)?.value?.trim() || ''
                                    const date = document.getElementById(`edit-e-date-${x.id}`)?.value || ''
                                    if (amt <= 0) { showToast('المبلغ يجب أن يكون أكبر من صفر', 'error'); return }
                                    if (!item) { showToast('البند مطلوب', 'error'); return }
                                    await handleEditExpense(x, { amount: amt, expense_item: item, expense_date: date })
                                  }} className="px-2 py-1 rounded bg-emerald-600 text-white text-xs">حفظ</button>
                                  <button type="button" onClick={() => setEditingExpense(null)} className="px-2 py-1 rounded bg-slate-500 text-white text-xs">إلغاء</button>
                                </div>
                              )}
                            </div>
                          ))}
                          {(!requestTransactions.payments?.length && !requestTransactions.expenses?.length) && (
                            <p className="text-slate-500 text-sm">لا توجد حركات لهذا الطلب بعد.</p>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          {activeTab === 'debtors' && (
            <div className="space-y-6">
              <div className="rounded-lg border border-white/10 bg-slate-900/30 p-4">
                <h2 className="font-bold text-lg text-white mb-3">العملاء اللي عليهم مبالغ مستحقة</h2>
                <p className="text-slate-400 text-sm mb-4">البيانات مبنية على المتبقي من الطلبات المالية (Remaining).</p>

                <DataTable
                  columns={[
                    { key: 'customer_name', label: 'اسم العميل', render: (v, row) => (
                      <button type="button" onClick={() => setSelectedDebtorName(row.customer_name)} className="text-cyan-300 hover:text-cyan-200 underline underline-offset-4">
                        {row.customer_name || '-'}
                      </button>
                    ) },
                    { key: 'phone', label: 'تليفون', render: (_, row) => row.phone || row.customer?.phone || '-' },
                    { key: 'national_id', label: 'رقم قومي', render: (_, row) => row.national_id || row.customer?.national_id || '-' },
                    { key: 'address', label: 'العنوان', render: (_, row) => row.address || row.customer?.address || '-' },
                    { key: 'requests_count', label: 'عدد الطلبات', render: (v) => Number(v || 0) },
                    { key: 'total_remaining', label: 'إجمالي المتبقي', render: (v) => <span className="font-semibold text-amber-300">{formatMoney(v)}</span> },
                  ]}
                  data={debtors.map((d) => ({ ...d, id: d.customer_name }))}
                  emptyMessage="لا يوجد عملاء عليهم مبالغ مستحقة حالياً"
                />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="rounded-lg border border-white/10 bg-slate-900/30 p-4">
                  <h3 className="text-white font-bold mb-3">بيانات العميل</h3>
                  {!selectedDebtor ? (
                    <p className="text-slate-500">اختر عميلًا من الجدول لعرض بياناته وطلباته.</p>
                  ) : (
                    <div className="space-y-2 text-sm">
                      <p className="text-white font-semibold">{selectedDebtor.customer_name}</p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-slate-300">
                        <div>تليفون: <span className="text-white">{selectedDebtor.phone || '-'}</span></div>
                        <div>رقم قومي: <span className="text-white">{selectedDebtor.national_id || '-'}</span></div>
                        <div className="md:col-span-2">العنوان: <span className="text-white">{selectedDebtor.address || '-'}</span></div>
                      </div>
                      <div className="pt-2 border-t border-white/10">
                        <div className="text-slate-400">إجمالي المتبقي</div>
                        <div className="text-2xl font-bold text-amber-300">{formatMoney(selectedDebtor.total_remaining)}</div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-white/10 bg-slate-900/30 p-4">
                  <h3 className="text-white font-bold mb-3">طلبات العميل المستحقة</h3>
                  {!selectedDebtor ? (
                    <p className="text-slate-500">اختر عميلًا لعرض طلباته.</p>
                  ) : (
                    <div className="max-h-[520px] overflow-auto divide-y divide-slate-800">
                      {selectedDebtor.requests
                        .slice()
                        .sort((a, b) => String(b.updated_at || b.created_at || '').localeCompare(String(a.updated_at || a.created_at || '')))
                        .map((r) => (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => openRequestDetails(r)}
                            className="w-full text-right p-3 hover:bg-slate-700/30"
                          >
                            <p className="text-white font-semibold">{toArabicTitle(r.title, r.module_key)}</p>
                            <p className="text-slate-400 text-xs">{r.updated_at || r.created_at || '-'}</p>
                            <p className="text-slate-300 text-xs mt-1">السعر: {formatMoney(r.price)} | المدفوع: {formatMoney(r.paid_amount)} | المتبقي: <span className="text-amber-300">{formatMoney(r.remaining_amount)}</span></p>
                          </button>
                        ))}
                      {!selectedDebtor.requests.length && <p className="text-center text-slate-500 py-8">لا توجد طلبات مستحقة لهذا العميل</p>}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default Finances
