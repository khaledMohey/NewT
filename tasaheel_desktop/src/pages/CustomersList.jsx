import useMoneyAccounts from '../components/useMoneyAccounts'
import { useState, useEffect, useRef, useMemo, memo, Fragment } from 'react'
import * as dataApi from '../api/dataApi'
import { useAuth } from '../contexts/AuthContext'
import ConfirmDialog from '../components/ConfirmDialog'
import LogoImg from '../components/LogoImg'
import NeighborhoodSelect from '../components/NeighborhoodSelect'
import BranchFilter from '../components/BranchFilter'
import AutoCompleteInput from '../components/AutoCompleteInput'
import { GOVERNORATES } from '../config/governorates'
import { triggerPrint } from '../utils/print'
import { printHtmlDocument } from '../utils/openHtmlDocument'
import { buildCustomerStatementPrintHtml, formatStatementMoney, exportCustomerStatementExcel, exportCustomerStatementPdf, LEDGER_COL_CHARGE, LEDGER_COL_PAYMENT } from '../utils/customerAccountStatement'
import MonthlyTargetProgress from '../components/MonthlyTargetProgress'
import ReceiptNumberField from '../components/ReceiptNumberField'
import { validateReceiptNumber, withReceiptInClientData } from '../utils/receiptNumber'
import { akTechCreditHtml } from '../utils/akTechBrand'
import { formatMoneyDisplay } from '../utils/numberFormat'
import { useFlashSuccess } from '../contexts/ToastContext'
import WhatsAppSendButton from '../components/WhatsAppSendButton'
import { buildOfficeInvoiceHtml } from '../utils/officeInvoiceHtml'
import { localDate, todayLocal } from '../utils/localDate'

const CustomerRow = memo(({ c, isSelected, onSelect, onDetails, onPrint, onWhatsApp, onDelete }) => (
  <div
    onClick={() => onSelect(c)}
    className={`p-3 rounded-xl cursor-pointer transition-all ${
      isSelected ? 'bg-cyan-500/20 border border-cyan-500/40' : 'bg-slate-700/30 hover:bg-slate-700/50 border border-transparent'
    }`}
  >
    <p className="font-medium text-white">{c.client_name || 'بدون اسم'}</p>
    <p className="text-sm text-slate-400">{c.phone || c.national_id || '-'}</p>
    <div className="flex gap-2 mt-2 flex-wrap">
      <button onClick={(e) => { e.stopPropagation(); onDetails(c) }} className="px-2 py-1 rounded-lg bg-cyan-600/50 hover:bg-cyan-600/70 text-cyan-200 text-xs font-medium">كشف حساب</button>
      <button onClick={(e) => { e.stopPropagation(); onPrint(c) }} className="px-2 py-1 rounded-lg bg-slate-500/50 hover:bg-slate-500/70 text-slate-200 text-xs font-medium">اطبع</button>
      <button onClick={(e) => { e.stopPropagation(); onWhatsApp(c) }} className="px-2 py-1 rounded-lg bg-green-600/70 hover:bg-green-600 text-green-50 text-xs font-medium">واتساب</button>
      <button onClick={(e) => { e.stopPropagation(); onDelete(c) }} className="px-2 py-1 rounded-lg bg-red-600/50 hover:bg-red-600/70 text-red-200 text-xs font-medium">حذف</button>
    </div>
  </div>
))
CustomerRow.displayName = 'CustomerRow'

const generateUUID = () => {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

const todayIsoDate = () => todayLocal()

const initialFormData = {
  client_name: '',
  national_id: '',
  phone: '',
  email: '',
  job: '',
  address: '',
  neighborhood: '',
  region: '',
  area1: '',
  area2: '',
  professional_license: '',
  general_syndicate_registration: '',
  branch_syndicate: '',
  branch_syndicate_registration: '',
  client_classification: '',
  graduation_year: '',
  appointment_position: '',
  manager_record_before: false,
  tasaheel_client: false,
  intrusion_committee: false,
  notes: '',
  total_amount: 0,
  paid_amount: 0,
  pharmacy_name: '',
  pharmacy_address: '',
  pharmacy_location_link: '',
  receipt_number: '',
}

const OFFICE_SERVICES = [
  { value: '', label: '-- اختر الخدمة --' },
  { value: 'حجز مواعيد', label: 'حجز مواعيد' },
  { value: 'عمل اكونت', label: 'عمل اكونت' },
  { value: 'شهاده خبره', label: 'شهاده خبره' },
  { value: 'فواتير توفيق اوضاع', label: 'فواتير توفيق اوضاع' },
  { value: 'اعتماد الرسم', label: 'اعتماد الرسم' },
  { value: 'رسم هندسى', label: 'رسم هندسى' },
  { value: 'معاينه رسم هندسى', label: 'معاينه رسم هندسى' },
  { value: 'خدمه قياس 100م', label: 'خدمه قياس 100م' },
  { value: 'تصوير', label: 'تصوير' },
  { value: 'دفاتر', label: 'دفاتر' },
  { value: 'ترمومتر', label: 'ترمومتر' },
  { value: 'تجهيز النظام الالكترونى', label: 'تجهيز النظام الالكترونى' },
]

const SERVICES_NEEDING_PHARMACY_FIELDS = ['خدمه قياس 100م', 'معاينه رسم هندسى', 'تجهيز النظام الالكترونى']
/** خدمة مكتبية: يُسجّل «خصم مستقطعات يومية» في فهرس الماليات */
const OFFICE_SERVICE_DAILY_WITHHOLDING = 'فواتير توفيق اوضاع'

const parseOfficeExtraPayload = (row) => {
  try {
    const raw = row?.extra_payload
    if (!raw) return {}
    return typeof raw === 'string' ? JSON.parse(raw) : (raw || {})
  } catch {
    return {}
  }
}

const getOfficeServiceDate = (row) => {
  const ep = parseOfficeExtraPayload(row)
  return String(ep?.service_date || ep?.serviceDate || row?.service_date || '').slice(0, 10)
}

const getOfficeFinanceDisplayAmounts = (row) => {
  const price = Math.max(0, Number(row?.price || 0))
  let paid = Math.max(0, Number(row?.paid_amount || 0))
  if ((row?.module_key || '') === 'office_service') {
    const ep = parseOfficeExtraPayload(row)
    const submitted = Math.max(0, Number(ep?.submitted_paid_amount || 0))
    if (submitted > paid) paid = submitted
  }
  const remaining = Math.max(0, price - paid)
  return { price, paid, remaining }
}

const getFinanceRowDisplayAmounts = (row) => {
  const price = Math.max(0, Number(row?.price || 0))
  let paid = Math.max(0, Number(row?.paid_amount || 0))
  if ((row?.module_key || '') === 'office_service') {
    const ep = parseOfficeExtraPayload(row)
    const submitted = Math.max(0, Number(ep?.submitted_paid_amount || 0))
    if (submitted > paid) paid = submitted
  }
  const remaining = Math.max(0, price - paid)
  const status = remaining <= 0 ? 'تم التحصيل' : (paid > 0 ? 'مدفوع جزئي' : 'غير مدفوع')
  return { price, paid, remaining, status }
}

const getCustomerFinanceMatch = (row, customer) => {
  const n = String(customer?.client_name || '').trim().toLowerCase()
  const p = String(customer?.phone || '').replace(/\D/g, '')
  const nid = String(customer?.national_id || '').trim()
  const rn = String(row?.customer_name || '').trim().toLowerCase()
  const rp = String(row?.customer_phone || '').replace(/\D/g, '')
  const rid = String(row?.customer_national_id || '').trim()
  if (n.length >= 2 && rn.includes(n)) return true
  if (p.length >= 5 && rp.includes(p)) return true
  if (nid.length >= 3 && rid.includes(nid)) return true
  return false
}

const parseOfficeServiceTitle = (title) => {
  const t = String(title || '').trim()
  const m = t.match(/^(.+?)\s*\(([^)]+)\)\s*$/)
  if (m) return { serviceName: m[1].trim(), serviceCode: m[2].trim() }
  return { serviceName: t, serviceCode: '' }
}

const normalizeOfficeServiceCount = (value) => {
  const n = Math.round(Number(value))
  if (Number.isNaN(n) || n < 1) return 1
  return n
}

const buildOfficeServiceCountNote = (count) => {
  const c = normalizeOfficeServiceCount(count)
  return c > 1 ? ` | (${c})` : ''
}

const CustomersList = ({ officeServicesMode = false }) => {
  const { logout, user } = useAuth()
  const [customers, setCustomers] = useState([])
  const [formData, setFormData] = useState(initialFormData)
  const [selectedCustomer, setSelectedCustomer] = useState(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchByName, setSearchByName] = useState(false)
  const [branchFilter, setBranchFilter] = useState(null)
  const [loading, setLoading] = useState(false)
  const [fetching, setFetching] = useState(true)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  useFlashSuccess(success)
  const [showDetailsModal, setShowDetailsModal] = useState(false)
  const [detailsCustomer, setDetailsCustomer] = useState(null)
  const [accountStatement, setAccountStatement] = useState(null)
  const [showAccountsModal, setShowAccountsModal] = useState(false)
  const [accountsList, setAccountsList] = useState([])
  const [accountsTotal, setAccountsTotal] = useState(0)
  const [showTotalModal, setShowTotalModal] = useState(false)
  const [totalModalPage, setTotalModalPage] = useState(0)
  const [totalModalTotalCount, setTotalModalTotalCount] = useState(0)
  const [totalModalItems, setTotalModalItems] = useState([])
  const [importing, setImporting] = useState(false)
  const fileInputRef = useRef(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [confirmMessage, setConfirmMessage] = useState('')
  const [confirmAction, setConfirmAction] = useState(null)
  const [sortOrder, setSortOrder] = useState('newest_first') // newest_first | oldest_first
  const [hasSearched, setHasSearched] = useState(false)
  const [page, setPage] = useState(0)
  const [totalCount, setTotalCount] = useState(0)
  const [selectedService, setSelectedService] = useState('')
  const [serviceCost, setServiceCost] = useState('')
  const [serviceOfficeExpenses, setServiceOfficeExpenses] = useState('')
  const [servicePaidAmount, setServicePaidAmount] = useState('')
  const [serviceCount, setServiceCount] = useState('1')
  const [paymentMethod, setPaymentMethod] = useState('كاش')
  const moneyAccounts = useMoneyAccounts()
  const [serviceDate, setServiceDate] = useState(todayIsoDate)
  const [officeDailyWithholding, setOfficeDailyWithholding] = useState('')
  const [officeWithholdingReason, setOfficeWithholdingReason] = useState('')
  const [isNewCustomer, setIsNewCustomer] = useState(false)
  const [officeServiceTypes, setOfficeServiceTypes] = useState([])
  const [newOfficeServiceName, setNewOfficeServiceName] = useState('')
  const [addingOfficeService, setAddingOfficeService] = useState(false)
  const [selectedServiceCode, setSelectedServiceCode] = useState('')
  const [warehouseStock, setWarehouseStock] = useState([])
  const isAdminUser = (user?.role || '') === 'Admin'
  const warehouseByName = useMemo(() => {
    const map = new Map()
    for (const item of warehouseStock || []) {
      const key = String(item?.name || '').trim()
      if (key) map.set(key, item)
    }
    return map
  }, [warehouseStock])
  const officeServicesOptions = useMemo(() => {
    const apiOptions = (officeServiceTypes || [])
      .filter((x) => (x?.name || '').trim())
      .map((x) => ({
        value: x.name,
        label: x.code ? `${x.name} (${x.code})` : x.name,
        code: x.code || '',
      }))
    const warehouseOptions = (warehouseStock || [])
      .filter((x) => (x?.name || '').trim())
      .map((x) => ({
        value: x.name,
        label: x.name,
        code: '',
      }))
    const merged = []
    const seen = new Set()
    for (const item of [...OFFICE_SERVICES, ...apiOptions, ...warehouseOptions]) {
      const key = String(item.value || '').trim()
      if (!key && item.value !== '') continue
      if (item.value !== '' && seen.has(key)) continue
      if (item.value !== '') seen.add(key)
      const stock = warehouseByName.get(key)
      merged.push(stock ? { ...item, label: `${item.label} — المتاح ${stock.qty}`, warehouseQty: stock.qty } : item)
    }
    return merged
  }, [officeServiceTypes, warehouseStock, warehouseByName])
  const PAGE_SIZE = officeServicesMode ? 30 : 100
  const TOTAL_MODAL_PAGE_SIZE = 30

  // متابعة كل طلبات خدمات مكتبية (من الماليات)
  const [showOfficeOrdersModal, setShowOfficeOrdersModal] = useState(false)
  const [officeOrdersFetching, setOfficeOrdersFetching] = useState(false)
  const [officeOrders, setOfficeOrders] = useState([])
  const [officeOrdersSearch, setOfficeOrdersSearch] = useState('')
  const [officeOrdersPage, setOfficeOrdersPage] = useState(1)
  const OFFICE_ORDERS_PAGE_SIZE = 30
  const [selectedOfficeOrder, setSelectedOfficeOrder] = useState(null)
  const [officeOrderDetails, setOfficeOrderDetails] = useState(null)
  const [officeOrderTx, setOfficeOrderTx] = useState({ payments: [], expenses: [], totals: { total_payments: 0, total_expenses: 0, client_money_remaining_with_us: 0 } })
  const [officeTreasuryRejections, setOfficeTreasuryRejections] = useState([])
  const [showOfficeRejections, setShowOfficeRejections] = useState(false)
  const [editingOfficeOrderId, setEditingOfficeOrderId] = useState(null)
  const [editingOfficeOrderLabel, setEditingOfficeOrderLabel] = useState('')
  const officeFormRef = useRef(null)
  const [statementLoading, setStatementLoading] = useState(false)
  const [statementFrom, setStatementFrom] = useState('')
  const [statementTo, setStatementTo] = useState('')
  const [expandedServiceKey, setExpandedServiceKey] = useState(null)
  const officeFinanceNetAmount = useMemo(() => {
    const g = parseFloat(String(serviceCost || '0').replace(/,/g, '')) || 0
    const x = Math.max(0, parseFloat(String(serviceOfficeExpenses || '0').replace(/,/g, '')) || 0)
    return Math.max(0, Math.round((g - x) * 100) / 100)
  }, [serviceCost, serviceOfficeExpenses])

  const officeFinanceRemainingAmount = useMemo(() => {
    const paid = Math.max(0, parseFloat(String(servicePaidAmount || '0').replace(/,/g, '')) || 0)
    return Math.round((officeFinanceNetAmount - paid) * 100) / 100
  }, [officeFinanceNetAmount, servicePaidAmount])

  const sortedCustomers = useMemo(() => {
    const dateKey = (c) => (c.updated_at || c.created_at || c.id || '').toString()
    const sorted = [...customers].sort((a, b) => dateKey(b).localeCompare(dateKey(a)))
    return sortOrder === 'oldest_first' ? sorted.reverse() : sorted
  }, [customers, sortOrder])

  const showConfirm = (message, action) => {
    setConfirmMessage(message)
    setConfirmAction(() => action)
    setConfirmOpen(true)
  }

  const fetchCustomers = async (opts = {}) => {
    const q = opts.searchQuery !== undefined ? opts.searchQuery : searchQuery
    const byName = opts.searchByName !== undefined ? opts.searchByName : searchByName
    const branch = opts.branchFilter !== undefined ? opts.branchFilter : branchFilter
    const pageNum = opts.page !== undefined ? opts.page : page
    const offset = pageNum * PAGE_SIZE
    try {
      setFetching(true)
      setHasSearched(true)
      const result = await dataApi.getCustomers(q, byName, branch, { limit: PAGE_SIZE, offset, paginated: true })
      const items = result?.items || []
      setCustomers(items)
      setTotalCount(result?.total ?? 0)
      setPage(pageNum)
      setError('')
    } catch (err) {
      if (err?.response?.status === 401) {
        logout()
        setError('انتهت الجلسة. يرجى تسجيل الدخول مرة أخرى')
      } else if (err?.message === 'Network Error' || err?.code === 'ERR_NETWORK') {
        setError('لا يمكن الاتصال بالخادم. تأكد من تشغيل الباكند ثم أعد تحميل الصفحة')
      } else {
        setError(err?.response?.data?.error || 'فشل في جلب قائمة العملاء')
      }
      setCustomers([])
    } finally {
      setFetching(false)
    }
  }

  const loadOfficeOrders = async () => {
    setOfficeOrdersFetching(true)
    try {
      const q = (officeOrdersSearch || '').trim()
      const list = await dataApi.getFinanceRequests(q, 'office_service', '', branchFilter)
      const sorted = [...(list || [])].sort((a, b) => String(b.updated_at || b.created_at || '').localeCompare(String(a.updated_at || a.created_at || '')))
      setOfficeOrders(sorted)
      setOfficeOrdersPage(1)
    } catch {
      setOfficeOrders([])
      setOfficeOrdersPage(1)
    } finally {
      setOfficeOrdersFetching(false)
    }
  }

  const loadOfficeServiceTypes = async () => {
    try {
      const rows = await dataApi.getOfficeServiceTypes()
      setOfficeServiceTypes(Array.isArray(rows) ? rows : [])
    } catch {
      setOfficeServiceTypes([])
    }
  }

  const loadWarehouseStock = async () => {
    try {
      const rows = await dataApi.getOfficeWarehouseStock()
      setWarehouseStock(Array.isArray(rows) ? rows : [])
    } catch {
      setWarehouseStock([])
    }
  }

  const handleAddOfficeServiceType = async () => {
    const name = (newOfficeServiceName || '').trim()
    if (!name) return
    setAddingOfficeService(true)
    setError('')
    try {
      const res = await dataApi.addOfficeServiceType({ name })
      if (res?.success === false) {
        setError(res?.error || 'فشل إضافة الخدمة')
      } else {
        const item = res?.item
        if (item?.name) {
          setOfficeServiceTypes((prev) => {
            const arr = Array.isArray(prev) ? [...prev] : []
            if (!arr.some((x) => (x?.name || '').trim() === item.name)) arr.push(item)
            return arr
          })
          setSelectedService(item.name)
          setSelectedServiceCode(item.code || '')
          setNewOfficeServiceName('')
          setSuccess(`تمت إضافة الخدمة ${item.code ? `(${item.code}) ` : ''}بنجاح`)
        } else {
          await loadOfficeServiceTypes()
          setSuccess('تمت إضافة الخدمة بنجاح')
        }
      }
    } catch (err) {
      setError(err?.message || 'فشل إضافة الخدمة')
    } finally {
      setAddingOfficeService(false)
    }
  }

  const handleDeleteSelectedOfficeServiceType = async () => {
    const name = (selectedService || '').trim()
    if (!name) {
      setError('اختر خدمة أولاً')
      return
    }
    setError('')
    setLoading(true)
    try {
      const res = await dataApi.deleteOfficeServiceType(name)
      if (res?.success === false) {
        setError(res?.error || 'فشل حذف الخدمة')
      } else {
        setOfficeServiceTypes((prev) => (prev || []).filter((x) => (x?.name || '').trim() !== name))
        setSelectedService('')
        setSelectedServiceCode('')
        setSuccess('تم حذف الخدمة بنجاح')
      }
    } catch (err) {
      setError(err?.message || 'فشل حذف الخدمة')
    } finally {
      setLoading(false)
    }
  }

  const openOfficeOrdersModal = async () => {
    setSelectedOfficeOrder(null)
    setOfficeOrderDetails(null)
    setOfficeOrderTx({ payments: [], expenses: [], totals: { total_payments: 0, total_expenses: 0, client_money_remaining_with_us: 0 } })
    setShowOfficeOrdersModal(true)
    setOfficeOrdersSearch('')
    setOfficeOrders([])
    setOfficeOrdersPage(1)
    await loadOfficeOrders()
  }

  const openOfficeOrderDetails = async (req) => {
    setSelectedOfficeOrder(req)
    try {
      const [details, tx] = await Promise.all([
        dataApi.getFinanceRequestDetails(req.module_key, req.request_id),
        dataApi.getFinanceRequestTransactions(req.module_key, req.request_id),
      ])
      setOfficeOrderDetails(details)
      setOfficeOrderTx(tx || { payments: [], expenses: [], totals: { total_payments: 0, total_expenses: 0, client_money_remaining_with_us: 0 } })
    } catch {
      setOfficeOrderDetails(null)
      setOfficeOrderTx({ payments: [], expenses: [], totals: { total_payments: 0, total_expenses: 0, client_money_remaining_with_us: 0 } })
    }
  }

  const clearOfficeOrderEdit = () => {
    setEditingOfficeOrderId(null)
    setEditingOfficeOrderLabel('')
    setSelectedService('')
    setSelectedServiceCode('')
    setServiceCost('')
    setServiceOfficeExpenses('')
    setServicePaidAmount('')
    setServiceCount('1')
    setServiceDate(todayIsoDate())
    setOfficeDailyWithholding('')
    setOfficeWithholdingReason('')
    setSelectedCustomer(null)
    setIsNewCustomer(false)
    setFormData(initialFormData)
    setPaymentMethod('كاش')
  }

  const findCustomerForOfficeOrder = async (details) => {
    const phone = String(details?.customer_phone || '').trim()
    const name = String(details?.customer_name || '').trim()
    const nationalId = String(details?.customer_national_id || '').trim()
    const tryMatch = (items) => {
      const list = Array.isArray(items) ? items : []
      return list.find((c) => {
        const cp = String(c?.phone || '').replace(/\D/g, '')
        const rp = phone.replace(/\D/g, '')
        if (rp.length >= 5 && cp.includes(rp)) return true
        const cn = String(c?.client_name || '').trim().toLowerCase()
        const rn = name.toLowerCase()
        if (rn.length >= 2 && cn === rn) return true
        const cnid = String(c?.national_id || '').trim()
        if (nationalId.length >= 3 && cnid === nationalId) return true
        return false
      }) || null
    }
    if (phone.length >= 5) {
      try {
        const res = await dataApi.getCustomers(phone, true, branchFilter, { limit: 20, offset: 0, paginated: true })
        const matched = tryMatch(res?.items || res)
        if (matched) return matched
      } catch (_) {}
    }
    if (name.length >= 2) {
      try {
        const res = await dataApi.getCustomers(name, true, branchFilter, { limit: 20, offset: 0, paginated: true })
        const matched = tryMatch(res?.items || res)
        if (matched) return matched
      } catch (_) {}
    }
    return null
  }

  const openOfficeOrderInForm = async (req) => {
    setError('')
    setSuccess('')
    setLoading(true)
    try {
      const details = await dataApi.getFinanceRequestDetails(req.module_key, req.request_id)
      if (!details) throw new Error('تعذر تحميل تفاصيل الطلب')
      const extra = parseOfficeExtraPayload(details)
      const cd = extra.client_data && typeof extra.client_data === 'object' ? extra.client_data : {}
      const { serviceName, serviceCode } = parseOfficeServiceTitle(details.title || req.title)
      setEditingOfficeOrderId(details.request_id || req.request_id)
      setEditingOfficeOrderLabel(details.title || req.title || details.request_id)
      setSelectedService(serviceName)
      setSelectedServiceCode(serviceCode)
      setServiceCost(String(extra.service_gross ?? details.price ?? ''))
      setServiceOfficeExpenses(String(extra.service_expenses ?? '0'))
      const paidDisplay = extra.submitted_paid_amount ?? details.paid_amount ?? 0
      setServicePaidAmount(String(paidDisplay))
      setServiceCount(String(extra.service_count ?? 1))
      setServiceDate(getOfficeServiceDate(details) || todayIsoDate())
      const wh = extra.pending_daily_withholding ?? extra.daily_withholding ?? ''
      setOfficeDailyWithholding(wh !== '' && wh != null ? String(wh) : '')
      setOfficeWithholdingReason(String(extra.pending_daily_withholding_reason ?? extra.daily_withholding_reason ?? ''))
      setFormData({
        ...initialFormData,
        client_name: details.customer_name || cd.client_name || '',
        national_id: details.customer_national_id || cd.national_id || '',
        phone: details.customer_phone || cd.client_phone || cd.phone || '',
        address: details.customer_address || cd.client_address || cd.address || '',
        notes: cd.notes || '',
        pharmacy_name: cd.pharmacy_name || '',
        pharmacy_address: cd.pharmacy_address || '',
        pharmacy_location_link: cd.pharmacy_location_link || '',
        receipt_number: cd.receipt_number || '',
      })
      const matched = await findCustomerForOfficeOrder(details)
      setSelectedCustomer(matched)
      setIsNewCustomer(false)
      setShowOfficeOrdersModal(false)
      setSelectedOfficeOrder(null)
      setOfficeOrderDetails(null)
      setSuccess(`تم تحميل الطلب للتعديل — ${details.title || req.request_id}`)
      setTimeout(() => {
        officeFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 120)
    } catch (err) {
      setError(err?.message || 'فشل تحميل الطلب')
    } finally {
      setLoading(false)
    }
  }

  const handleDeleteOfficeOrder = (req) => {
    const rid = String(req?.request_id || '').trim()
    if (!rid) return
    const label = req?.title || editingOfficeOrderLabel || rid
    showConfirm(`حذف الطلب «${label}» نهائياً؟\nسيتم حذفه من الماليات ومتابعة الطلبات.`, async () => {
      setLoading(true)
      setError('')
      try {
        const res = await dataApi.deleteFinanceRequest('office_service', rid)
        if (!res?.success) {
          setError(res?.error || 'فشل حذف الطلب')
          return
        }
        if (editingOfficeOrderId === rid) clearOfficeOrderEdit()
        setSelectedOfficeOrder(null)
        setOfficeOrderDetails(null)
        if (showOfficeOrdersModal) await loadOfficeOrders()
        if (officeServicesMode) await loadWarehouseStock()
        window.dispatchEvent(new CustomEvent('tasahel:finance-request-deleted', {
          detail: { module_key: 'office_service', request_id: rid },
        }))
        setSuccess('تم حذف الطلب')
      } catch (err) {
        setError(err?.message || 'فشل حذف الطلب')
      } finally {
        setLoading(false)
      }
    })
  }

  useEffect(() => {
    setCustomers([])
    setHasSearched(false)
    setPage(0)
  }, [branchFilter])

  useEffect(() => {
    if (officeServicesMode) {
      loadOfficeServiceTypes()
      loadWarehouseStock()
      fetchCustomers({ searchQuery: '', searchByName: false, page: 0 })
    }
  }, [officeServicesMode, branchFilter])

  useEffect(() => {
    if (!officeServicesMode) {
      setOfficeTreasuryRejections([])
      return
    }
    let cancelled = false
    ;(async () => {
      try {
        const rej = await dataApi.getTreasuryRejections('خدمات مكتبية', branchFilter)
        const visible = dataApi.filterUndismissedTreasuryRejections(rej.items || [])
        if (!cancelled) setOfficeTreasuryRejections(visible)
      } catch {
        if (!cancelled) setOfficeTreasuryRejections([])
      }
    })()
    return () => { cancelled = true }
  }, [officeServicesMode, branchFilter])

  useEffect(() => {
    const onFinanceRequestDeleted = (ev) => {
      const mk = ev?.detail?.module_key || ''
      if (mk === 'office_service' && showOfficeOrdersModal) loadOfficeOrders()
    }
    window.addEventListener('tasahel:finance-request-deleted', onFinanceRequestDeleted)
    return () => window.removeEventListener('tasahel:finance-request-deleted', onFinanceRequestDeleted)
  }, [showOfficeOrdersModal, branchFilter, officeOrdersSearch])

  const searchDebounceRef = useRef(null)
  useEffect(() => {
    if (!officeServicesMode) return
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current)
    searchDebounceRef.current = setTimeout(() => {
      const q = (searchQuery || '').trim()
      fetchCustomers({
        searchQuery: q,
        searchByName: !!q,
        page: 0,
      })
    }, 350)
    return () => {
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current)
    }
  }, [searchQuery, officeServicesMode])

  useEffect(() => {
    if (officeServicesMode && selectedService !== OFFICE_SERVICE_DAILY_WITHHOLDING) {
      setOfficeDailyWithholding('')
      setOfficeWithholdingReason('')
    }
  }, [officeServicesMode, selectedService])

  useEffect(() => {
    if (!officeServicesMode) return
    const found = officeServicesOptions.find((x) => x.value === selectedService)
    setSelectedServiceCode(found?.code || '')
  }, [officeServicesMode, selectedService, officeServicesOptions])

  useEffect(() => {
    if (!officeServicesMode || editingOfficeOrderId) return
    const item = warehouseByName.get((selectedService || '').trim())
    if (!item) return
    const unit = Number(item.sale_price || 0)
    if (!(unit > 0)) return
    const count = normalizeOfficeServiceCount(serviceCount)
    setServiceCost(String(Math.round(unit * count * 100) / 100))
  }, [officeServicesMode, selectedService, serviceCount, warehouseByName, editingOfficeOrderId])

  useEffect(() => {
    if (editingOfficeOrderId) return
    if (selectedCustomer) {
      setFormData({
        client_name: selectedCustomer.client_name || '',
        national_id: selectedCustomer.national_id || '',
        phone: selectedCustomer.phone || '',
        email: selectedCustomer.email || '',
        job: selectedCustomer.job || '',
        address: selectedCustomer.address || '',
        neighborhood: selectedCustomer.neighborhood || '',
        region: selectedCustomer.region || '',
        area1: selectedCustomer.area1 || '',
        area2: selectedCustomer.area2 || '',
        professional_license: selectedCustomer.professional_license || '',
        general_syndicate_registration: selectedCustomer.general_syndicate_registration || '',
        branch_syndicate: selectedCustomer.branch_syndicate || '',
        branch_syndicate_registration: selectedCustomer.branch_syndicate_registration || '',
        client_classification: selectedCustomer.client_classification || '',
        graduation_year: selectedCustomer.graduation_year || '',
        appointment_position: selectedCustomer.appointment_position || '',
        manager_record_before: selectedCustomer.manager_record_before || false,
        tasaheel_client: selectedCustomer.tasaheel_client || false,
        intrusion_committee: selectedCustomer.intrusion_committee || false,
        notes: selectedCustomer.notes || '',
        total_amount: selectedCustomer.total_amount || 0,
        paid_amount: selectedCustomer.paid_amount || 0,
      })
    } else {
      setFormData(initialFormData)
    }
  }, [selectedCustomer, editingOfficeOrderId])

  const handleSearch = () => {
    setPage(0)
    fetchCustomers({ page: 0 })
  }

  const validateRequired = () => {
    if (!(formData.client_name || '').trim()) {
      setError('اسم العميل مطلوب')
      return false
    }
    if (!(formData.phone || '').trim()) {
      setError('تليفون العميل مطلوب')
      return false
    }
    return true
  }

  const handleOfficeServiceSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setSuccess('')
    if (!validateRequired()) return
    if (officeServicesMode && !editingOfficeOrderId && !isNewCustomer && !selectedCustomer?.id) {
      setError('اختر العميل من القائمة المنسدلة بجانب الاسم (أو فعّل «عميل جديد» لإدخال اسم جديد يدويًا)')
      return
    }
    if (!(selectedService || '').trim()) {
      setError('يرجى اختيار الخدمة')
      return
    }
    const serviceDateValue = serviceDate || todayIsoDate()
    if (SERVICES_NEEDING_PHARMACY_FIELDS.includes(selectedService)) {
      if (!(formData.pharmacy_name || '').trim()) {
        setError('اسم الصيدلية مطلوب')
        return
      }
      if (!(formData.pharmacy_address || '').trim()) {
        setError('العنوان مطلوب')
        return
      }
      if (!(formData.pharmacy_location_link || '').trim()) {
        setError('اللوكيشن (الرابط) مطلوب')
        return
      }
    }
    const cost = parseFloat(String(serviceCost || '0').replace(/,/g, ''))
    if (!(cost > 0)) {
      setError('يرجى إدخال تكلفة الخدمة (أرقام فقط)')
      return
    }
    const officeExp = Math.max(0, parseFloat(String(serviceOfficeExpenses || '0').replace(/,/g, '')) || 0)
    if (officeExp > cost) {
      setError('مصاريف الخدمة لا يمكن أن تتجاوز تكلفة الخدمة')
      return
    }
    const paid = parseFloat(String(servicePaidAmount || '0').replace(/,/g, ''))
    if (Number.isNaN(paid) || paid < 0) {
      setError('يرجى إدخال مبلغ مدفوع صحيح')
      return
    }
    const units = normalizeOfficeServiceCount(serviceCount)
    if (units < 1) {
      setError('عدد الخدمات يجب أن يكون 1 أو أكثر')
      return
    }
    const warehouseItem = warehouseByName.get((selectedService || '').trim())
    if (warehouseItem && !editingOfficeOrderId && units > Number(warehouseItem.qty || 0)) {
      setError(`الكمية غير كافية في المخزن. المتاح ${warehouseItem.qty}`)
      return
    }
    const receiptErr = validateReceiptNumber(formData.receipt_number)
    if (receiptErr) { setError(receiptErr); return }
    const netFinanceAmount = Math.max(0, Math.round((cost - officeExp) * 100) / 100)
    if (selectedService === OFFICE_SERVICE_DAILY_WITHHOLDING) {
      const wh = parseFloat(String(officeDailyWithholding || '0').replace(/,/g, ''))
      if (!Number.isNaN(wh) && wh > paid) {
        setError('مستقطعات يومية لا يمكن أن تتجاوز المبلغ المدفوع')
        return
      }
    }
    setLoading(true)
    try {
      if (isNewCustomer) {
        const customerData = {
          id: generateUUID(),
          client_name: (formData.client_name || '').trim(),
          national_id: (formData.national_id || '').trim(),
          phone: (formData.phone || '').trim(),
          email: (formData.email || '').trim(),
          job: (formData.job || '').trim(),
          address: (formData.address || '').trim(),
          neighborhood: (formData.neighborhood || '').trim(),
          region: (formData.region || '').trim(),
          area1: (formData.area1 || '').trim(),
          area2: (formData.area2 || '').trim(),
          professional_license: (formData.professional_license || '').trim(),
          general_syndicate_registration: (formData.general_syndicate_registration || '').trim(),
          branch_syndicate: (formData.branch_syndicate || '').trim(),
          branch_syndicate_registration: (formData.branch_syndicate_registration || '').trim(),
          client_classification: (formData.client_classification || '').trim(),
          graduation_year: (formData.graduation_year || '').trim(),
          appointment_position: (formData.appointment_position || '').trim(),
          manager_record_before: !!formData.manager_record_before,
          tasaheel_client: !!formData.tasaheel_client,
          intrusion_committee: !!formData.intrusion_committee,
          notes: (formData.notes || '').trim(),
          total_amount: parseFloat(formData.total_amount) || 0,
          paid_amount: parseFloat(formData.paid_amount) || 0,
        }
        const createResult = await dataApi.createCustomer(customerData)
        if (!createResult?.success) {
          setError(createResult?.error || 'فشل في حفظ بيانات العميل في قوائم العملاء')
          setLoading(false)
          return
        }
      }
      const orderId = editingOfficeOrderId || generateUUID()
      const clientData = withReceiptInClientData({
        client_name: (formData.client_name || '').trim(),
        client_phone: (formData.phone || '').trim(),
        national_id: (formData.national_id || '').trim(),
        client_address: (formData.address || '').trim(),
        notes: (formData.notes || '').trim(),
      }, formData.receipt_number)
      if (SERVICES_NEEDING_PHARMACY_FIELDS.includes(selectedService)) {
        clientData.pharmacy_name = (formData.pharmacy_name || '').trim()
        clientData.pharmacy_address = (formData.pharmacy_address || '').trim()
        clientData.pharmacy_location_link = (formData.pharmacy_location_link || '').trim()
      }
      const payload = {
        service_gross: cost,
        service_expenses: officeExp,
        service_date: serviceDateValue,
        service_count: units,
        service_name: selectedService,
        paid_amount: 0,
        client_data: clientData,
        submitted_paid_amount: paid || 0,
      }
      if (selectedService === OFFICE_SERVICE_DAILY_WITHHOLDING) {
        payload.daily_withholding = officeDailyWithholding
        payload.daily_withholding_reason = officeWithholdingReason
        payload.daily_withholding_pending = true
      }
      const orderTitle = selectedServiceCode ? `${selectedService} (${selectedServiceCode})` : selectedService
      if (editingOfficeOrderId) {
        const editRes = await dataApi.syncFinanceOfficeServiceAwaitingTreasury({
          requestId: orderId,
          title: orderTitle,
          syncPayload: payload,
          paymentMethod,
          serviceDate: serviceDateValue,
          selectedService,
          selectedServiceCode,
          clientName: (formData.client_name || '').trim(),
        })
        if (!editRes?.syncRes?.success) {
          throw new Error(editRes?.syncRes?.error || 'فشل تحديث الطلب في الماليات')
        }
        if (editRes?.pendRes && editRes.pendRes.success === false) {
          throw new Error(editRes.pendRes.error || 'فشل إرسال فرق المدفوع للماليات')
        }
        setSuccess(editRes?.treasuryDelta > 0.001
          ? 'تم حفظ التعديلات — تم تحديث الماليات وإرسال فرق المدفوع للموافقة في الخزنة'
          : 'تم حفظ التعديلات — تم تحديث الطلب في الماليات')
        clearOfficeOrderEdit()
        await loadWarehouseStock()
      } else {
      const syncRes = await dataApi.syncFinanceRequestRecord({
        moduleKey: 'office_service',
        requestId: orderId,
        title: orderTitle,
        payload,
      })
      if (!syncRes?.success) {
        throw new Error(syncRes?.error || 'فشل مزامنة الطلب مع الماليات')
      }
      const withholdingAmt =
        selectedService === OFFICE_SERVICE_DAILY_WITHHOLDING
          ? Math.max(0, parseFloat(String(officeDailyWithholding || '0').replace(/,/g, '')) || 0)
          : 0
      const treasuryDeposit = Math.max(0, Math.round((paid - withholdingAmt) * 100) / 100)
      const financeLinkNote = ` | office_service/${orderId}`
      const baseNote = `${(formData.client_name || '').trim()} - ${selectedService}`
      const dateNote = serviceDateValue ? ` | تاريخ الخدمة: ${serviceDateValue}` : ''
      const whNote = withholdingAmt > 0 ? ` | صافٍ خزنة بعد خصم مستقطعات يومية (${formatMoneyDisplay(withholdingAmt)})` : ''
      const countNote = buildOfficeServiceCountNote(units)
      const notes = baseNote + dateNote + whNote + countNote + financeLinkNote
      const pendRes = await dataApi.createPendingTreasuryRequest({
        type: 'deposit',
        amount: treasuryDeposit,
        payment_method: /^a\d+$/.test(paymentMethod) ? paymentMethod : paymentMethod === 'انستاباى' ? 'bank' : 'cash',
        from_page: 'خدمات مكتبية',
        linked_module_key: 'office_service',
        linked_request_id: orderId,
        category: selectedServiceCode ? `${selectedService} (${selectedServiceCode})` : selectedService,
        notes,
        transaction_date: serviceDateValue,
      })
      if (!pendRes?.success) {
        throw new Error(pendRes?.error || 'فشل إرسال الطلب للماليات للموافقة')
      }
      setLastOfficeInvoice({
        customer_name: (formData.client_name || '').trim(),
        customer_phone: (formData.phone || '').trim(),
        title: orderTitle,
        service_date: serviceDateValue,
        price: cost,
        paid,
        remaining: Math.max(0, Math.round((cost - paid) * 100) / 100),
        service_count: units,
        receipt_number: formData.receipt_number || '',
      })
      setSuccess(isNewCustomer
        ? 'تم التسجيل بنجاح — تم حفظ بيانات العميل في قوائم العملاء والطلب مسجل في معاينة كل الطلبات المالية (خدمات مكتبية)'
        : 'تم التسجيل بنجاح — الطلب مسجل في معاينة كل الطلبات المالية (خدمات مكتبية) بكل التفاصيل')
      setServiceCost('')
      setServiceOfficeExpenses('')
      setServicePaidAmount('')
      setServiceCount('1')
      setServiceDate(todayIsoDate())
      setOfficeDailyWithholding('')
      setOfficeWithholdingReason('')
      setIsNewCustomer(false)
      await loadWarehouseStock()
      }
    } catch (err) {
      setError(err?.response?.data?.error || err?.message || 'فشل في حفظ الطلب')
    } finally {
      setLoading(false)
    }
  }

  const handleRegister = async (e) => {
    e.preventDefault()
    setError('')
    setSuccess('')
    if (!validateRequired()) return
    setLoading(true)

    try {
      const trimmedName = (formData.client_name || '').trim()
      try {
        const result = await dataApi.getCustomers(trimmedName, true, branchFilter, { limit: 5, offset: 0, paginated: true })
        const items = result?.items || result || []
        const existsExact = items.some((c) => (c.client_name || '').trim() === trimmedName)
        if (existsExact) {
          setError('العميل موجود بالفعل')
          setLoading(false)
          return
        }
      } catch {
        // تجاهل أخطاء البحث عن العملاء
      }

      const customerData = {
        id: generateUUID(),
        client_name: trimmedName,
        national_id: (formData.national_id || '').trim(),
        phone: (formData.phone || '').trim(),
        email: (formData.email || '').trim(),
        job: (formData.job || '').trim(),
        address: (formData.address || '').trim(),
        neighborhood: (formData.neighborhood || '').trim(),
        region: (formData.region || '').trim(),
        area1: (formData.area1 || '').trim(),
        area2: (formData.area2 || '').trim(),
        professional_license: (formData.professional_license || '').trim(),
        general_syndicate_registration: (formData.general_syndicate_registration || '').trim(),
        branch_syndicate: (formData.branch_syndicate || '').trim(),
        branch_syndicate_registration: (formData.branch_syndicate_registration || '').trim(),
        client_classification: (formData.client_classification || '').trim(),
        graduation_year: (formData.graduation_year || '').trim(),
        appointment_position: (formData.appointment_position || '').trim(),
        manager_record_before: !!formData.manager_record_before,
        tasaheel_client: !!formData.tasaheel_client,
        intrusion_committee: !!formData.intrusion_committee,
        notes: (formData.notes || '').trim(),
        total_amount: parseFloat(formData.total_amount) || 0,
        paid_amount: parseFloat(formData.paid_amount) || 0,
      }

      const result = await dataApi.createCustomer(customerData)
      if (result?.success) {
        setSuccess('تم تسجيل العميل بنجاح')
        setFormData(initialFormData)
        setSelectedCustomer(null)
        if (hasSearched) fetchCustomers()
      } else {
        setError(result?.error || 'فشل في التسجيل')
      }
    } catch (err) {
      const msg = err?.response?.data?.error || err?.message || 'فشل في تسجيل العميل'
      setError(msg)
    } finally {
      setLoading(false)
    }
  }

  const SKIP_HEADERS = new Set(['id', 'whatsapp', 'mobile', 'facebook', 'email'].map((h) => h.toLowerCase().trim()))
  const HEADER_MAP = {
    'الاسم': 'client_name',
    'اسم العميل': 'client_name',
    'اسم': 'client_name',
    'name': 'client_name',
    'رقم قومي': 'national_id',
    'الرقم القومي': 'national_id',
    'قومي': 'national_id',
    'national_id': 'national_id',
    'تليفون': 'phone',
    'تلفون': 'phone',
    'هاتف': 'phone',
    'موبايل': 'phone',
    'phone': 'phone',
    'telephone': 'phone',
    'بريد': 'email',
    'وظيفة': 'job',
    'عنوان': 'address',
    'address': 'address',
    'حي': 'neighborhood',
    'neighborhood': 'neighborhood',
    'المحافظة': 'region',
    'محافظة': 'region',
    'region': 'region',
    'area1': 'area1',
    'area2': 'area2',
    'منطقة 1': 'area1',
    'منطقة 2': 'area2',
    'تصنيف': 'client_classification',
    'سنة تخرج': 'graduation_year',
    'ترخيص مزاولة': 'professional_license',
    'قيد نقابة عامة': 'general_syndicate_registration',
    'قيد نقابة فرعي': 'branch_syndicate_registration',
    'موقف تكليف': 'appointment_position',
    'إجمالي': 'total_amount',
    'مدفوع': 'paid_amount',
    'ملاحظات': 'notes',
  }

  const DEFAULT_INDEX_MAP = { 0: 'client_name', 1: 'phone', 2: 'national_id', 3: 'email', 4: 'address', 5: 'notes' }
  const rowToCustomer = (row, headers) => {
    const c = { ...initialFormData, id: generateUUID(), payments: [] }
    headers.forEach((h, i) => {
      const hStr = String(h || '').trim().toLowerCase()
      if (SKIP_HEADERS.has(hStr)) return
      let key = HEADER_MAP[hStr] || HEADER_MAP[Object.keys(HEADER_MAP).find((k) => hStr.includes(k))]
      if (!key && DEFAULT_INDEX_MAP[i]) key = DEFAULT_INDEX_MAP[i]
      if (key && row[i] !== undefined && row[i] !== null) {
        const raw = String(row[i]).trim()
        if (raw === '' || raw === '\\N') return
        if (key === 'total_amount' || key === 'paid_amount') c[key] = parseFloat(String(raw).replace(/,/g, '')) || 0
        else c[key] = raw
      }
    })
    return c
  }

  const handleImportExcel = async (e) => {
    const file = e?.target?.files?.[0]
    if (!file) return
    const name = (file.name || '').toLowerCase()
    const isXlsx = name.endsWith('.xlsx') || name.endsWith('.xls')
    const isCsv = name.endsWith('.csv')
    if (!isXlsx && !isCsv) {
      setError('يرجى اختيار ملف Excel (.xlsx) أو CSV')
      return
    }
    setImporting(true)
    setError('')
    setSuccess('')
    try {
      let rows = []
      if (isXlsx && typeof window.XLSX !== 'undefined') {
        const buf = await new Promise((resolve, reject) => {
          const r = new FileReader()
          r.onload = () => resolve(r.result)
          r.onerror = reject
          r.readAsArrayBuffer(file)
        })
        const wb = window.XLSX.read(buf, { type: 'array' })
        const ws = wb.Sheets[wb.SheetNames[0]]
        rows = window.XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' })
      } else if (isCsv) {
        const text = await new Promise((resolve, reject) => {
          const r = new FileReader()
          r.onload = () => resolve(r.result)
          r.onerror = reject
          r.readAsText(file, 'UTF-8')
        })
        const lines = String(text).split(/\r?\n/).filter((l) => l.trim())
        if (lines.length < 2) throw new Error('الملف فارغ أو غير صالح')
        rows = lines.map((line) => {
          const out = []
          let cur = ''
          let inQ = false
          for (let i = 0; i < line.length; i++) {
            const ch = line[i]
            if (ch === '"') inQ = !inQ
            else if ((ch === ',' || ch === ';' || ch === '\t') && !inQ) {
              out.push(cur.replace(/^"|"$/g, '').trim())
              cur = ''
            } else cur += ch
          }
          out.push(cur.replace(/^"|"$/g, '').trim())
          return out
        })
      } else {
        setError('للاستيراد من Excel حمّل الصفحة مع الاتصال بالإنترنت أولاً')
        setImporting(false)
        return
      }
      if (rows.length < 2) throw new Error('لا توجد بيانات في الملف')
      const headers = rows[0].map((h) => String(h || '').trim())
      const dataRows = rows.slice(1).filter((r) => Array.isArray(r) && r.some((c) => c !== '' && c != null))
      const DB_COLUMNS = ['id', 'client_name', 'national_id', 'phone', 'email', 'job', 'address', 'neighborhood',
        'region', 'area1', 'area2',
        'professional_license', 'general_syndicate_registration', 'branch_syndicate', 'branch_syndicate_registration',
        'client_classification', 'graduation_year', 'appointment_position', 'manager_record_before', 'tasaheel_client',
        'intrusion_committee', 'notes', 'total_amount', 'paid_amount']
      const toDbCustomer = (c) => {
        const out = {}
        DB_COLUMNS.forEach((k) => { if (c[k] !== undefined && c[k] !== null) out[k] = c[k] })
        return out
      }
      let saved = 0
      let failed = 0
      let lastError = ''
      let skipped = 0
      for (const row of dataRows) {
        const customer = rowToCustomer(row, headers)
        if (!(customer.client_name || '').trim() && !(customer.phone || '').trim()) { skipped++; continue }
          const dbData = toDbCustomer(customer)
        if (!dbData.client_name && !dbData.phone) { skipped++; continue }
        const result = await dataApi.createCustomer(dbData)
        if (result?.success) saved++
        else { failed++; lastError = result?.error || '' }
      }
      if (hasSearched) fetchCustomers()
      const all = await fetchAllCustomersForExport()
      setAllCustomersTotal(all)
      if (saved === 0 && failed === 0 && (skipped > 0 || dataRows.length > 0)) {
        setError(`لم يُستورد أي عميل. تأكد أن الملف يحتوي على عمود "الاسم" أو "التليفون" في الصف الأول.${skipped ? ` تم تخطي ${skipped} صف.` : ''}`)
      } else if (saved === 0 && failed > 0) {
        setError(`فشل الاستيراد: ${lastError || `فشل ${failed} سجل`}`)
      } else {
        setSuccess(`تم استيراد ${saved} عميل بنجاح${failed ? ` (فشل ${failed}${lastError ? `: ${lastError}` : ''})` : ''}`)
      }
      if (fileInputRef.current) fileInputRef.current.value = ''
    } catch (err) {
      setError(err?.message || 'فشل في استيراد الملف')
    } finally {
      setImporting(false)
    }
  }

  const fetchAllCustomersForExport = async () => {
    try {
      const all = []
      const chunk = 2000
      let offset = 0
      let hasMore = true
      while (hasMore) {
        const res = await dataApi.getCustomers('', false, branchFilter, { limit: chunk, offset, paginated: true })
        const items = res?.items || []
        all.push(...items)
        hasMore = items.length === chunk && (offset + chunk) < (res?.total ?? 0)
        offset += chunk
      }
      return all
    } catch {
      return []
    }
  }

  const handleDelete = (customer) => {
    const c = customer || selectedCustomer
    if (!c) return
    showConfirm(`هل أنت متأكد من حذف العميل "${c.client_name || 'بدون اسم'}"؟`, async () => {
      setError('')
      setSuccess('')
      setLoading(true)
      try {
        const result = await dataApi.deleteCustomer(c.id)
        if (result?.success) {
          setSuccess('تم حذف العميل بنجاح')
          setFormData(initialFormData)
          setSelectedCustomer(null)
          fetchCustomers()
        } else {
          setError(result?.error || 'فشل في الحذف')
        }
      } catch (err) {
        setError('فشل في حذف العميل')
      } finally {
        setLoading(false)
      }
    })
  }

  const handleUpdate = async (e) => {
    e.preventDefault()
    if (!selectedCustomer) return
    setError('')
    setSuccess('')
    if (!validateRequired()) return
    setLoading(true)
    try {
      const result = await dataApi.updateCustomer(selectedCustomer.id, formData)
      if (result?.success) {
        setSuccess('تم تحديث البيانات بنجاح')
        setFormData(initialFormData)
        setSelectedCustomer(null)
        fetchCustomers()
      } else {
        setError(result?.error || 'فشل في التحديث')
      }
    } catch (err) {
      setError('فشل في التحديث')
    } finally {
      setLoading(false)
    }
  }

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target
    setFormData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : type === 'number' ? (value === '' ? 0 : parseFloat(value)) : value,
    }))
  }

  const loadAccountStatement = async (customer, { from = statementFrom, to = statementTo } = {}) => {
    setStatementLoading(true)
    setAccountStatement(null)
    try {
      const data = await dataApi.getCustomerAccountStatement(customer.id, { from, to, branch: branchFilter })
      setAccountStatement(data)
    } catch {
      setAccountStatement({ error: 'تعذر تحميل كشف الحساب', services: [], ledger: [], totals: {} })
    } finally {
      setStatementLoading(false)
    }
  }

  const openDetailsModal = async (customer) => {
    setDetailsCustomer(customer)
    setExpandedServiceKey(null)
    setShowDetailsModal(true)
    await loadAccountStatement(customer)
  }

  const printCustomerDetails = async (customer) => {
    setDetailsCustomer(customer)
    const data = await dataApi.getCustomerAccountStatement(customer.id, { branch: branchFilter })
    const html = buildCustomerStatementPrintHtml(data)
    printHtmlDocument(html, { title: 'كشف حساب عميل', autoPrint: true })
  }

  const customerStatementHtml = async (customer) => {
    const data = await dataApi.getCustomerAccountStatement(customer.id, { from: statementFrom, to: statementTo, branch: branchFilter })
    if (!data || data.error) throw new Error(data?.error || 'تعذر تحميل كشف الحساب')
    return buildCustomerStatementPrintHtml(data)
  }

  const [lastOfficeInvoice, setLastOfficeInvoice] = useState(null)

  const printAccountStatement = () => {
    if (!accountStatement) return
    const html = buildCustomerStatementPrintHtml(accountStatement)
    printHtmlDocument(html, { title: 'كشف حساب عميل', autoPrint: true })
  }

  const handleExportStatementExcel = () => {
    if (!accountStatement || accountStatement.error) {
      setError('لا يوجد كشف حساب للتصدير')
      return
    }
    const result = exportCustomerStatementExcel(accountStatement)
    if (!result.success) setError(result.error || 'فشل تصدير Excel')
    else setSuccess(`تم تصدير ${result.filename}`)
  }

  const handleExportStatementPdf = () => {
    if (!accountStatement || accountStatement.error) {
      setError('لا يوجد كشف حساب للتصدير')
      return
    }
    if (!exportCustomerStatementPdf(accountStatement)) {
      setError('تعذر فتح معاينة PDF')
    }
  }

  const openAccountsModal = async () => {
    const all = await fetchAllCustomersForExport()
    const withBalance = all.filter((c) => getRemainingAmount(c) > 0)
    const total = withBalance.reduce((sum, c) => sum + getRemainingAmount(c), 0)
    setAccountsList(withBalance)
    setAccountsTotal(total)
    setShowAccountsModal(true)
  }

  const openTotalModal = async () => {
    setShowTotalModal(true)
    try {
      const res = await dataApi.getCustomers('', false, branchFilter, { limit: TOTAL_MODAL_PAGE_SIZE, offset: 0, paginated: true })
      setTotalModalItems(res?.items || [])
      setTotalModalTotalCount(res?.total ?? 0)
      setTotalModalPage(0)
    } catch {
      setTotalModalItems([])
      setTotalModalTotalCount(0)
      setTotalModalPage(0)
    }
  }

  const getRemainingAmount = (c) => {
    const total = parseFloat(c.total_amount) || 0
    const paid = parseFloat(c.paid_amount) || 0
    return total - paid
  }

  const isFullyPaid = (c) => getRemainingAmount(c) <= 0

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE))
  const fromItem = totalCount === 0 ? 0 : page * PAGE_SIZE + 1
  const toItem = Math.min((page + 1) * PAGE_SIZE, totalCount)

  const officeOrdersTotalPages = useMemo(() => Math.max(1, Math.ceil((officeOrders || []).length / OFFICE_ORDERS_PAGE_SIZE)), [officeOrders.length])
  const paginatedOfficeOrders = useMemo(() => {
    const p = Math.min(Math.max(1, officeOrdersPage), officeOrdersTotalPages)
    const start = (p - 1) * OFFICE_ORDERS_PAGE_SIZE
    return (officeOrders || []).slice(start, start + OFFICE_ORDERS_PAGE_SIZE)
  }, [officeOrders, officeOrdersPage, officeOrdersTotalPages])

  const handlePrintCurrentView = () => {
    triggerPrint()
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900">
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
      {/* Header */}
      <div className="print-hide bg-blue-900/80 border-b border-white/10 py-4 px-6">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-4">
            <LogoImg className="h-16 w-auto object-contain" alt="تساهيل" />
            <div>
              <h1 className="text-2xl font-bold text-white">{officeServicesMode ? 'خدمات مكتبية' : 'شاشة العملاء'}</h1>
              <p className="text-slate-400 text-sm">{officeServicesMode ? 'اختر الخدمة وبيانات العميل' : 'للصيدليات ومخازن الأدوية'}</p>
            </div>
          </div>
          <LogoImg className="h-16 w-auto object-contain" alt="تساهيل" />
        </div>
      </div>

      <div className="max-w-7xl mx-auto p-6">
        {officeServicesMode && <MonthlyTargetProgress sectionKey="office_services" />}
        {selectedCustomer?.id ? (
          <div className="print-hide mb-4 flex justify-end">
            <button
              type="button"
              onClick={handlePrintCurrentView}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium"
            >
              طباعة A4
            </button>
            <WhatsAppSendButton
              phone={selectedCustomer?.phone}
              filename="customer-statement.pdf"
              label="واتساب كشف الحساب"
              className="mr-2 px-4 py-2 rounded-xl bg-green-600 hover:bg-green-500 text-white text-sm font-medium disabled:opacity-50"
              getHtml={() => customerStatementHtml(selectedCustomer)}
              onResult={(result) => { if (!result?.ok) setError(result?.error || 'تعذر تجهيز واتساب'); else setSuccess('الملف اتجهز في واتساب. الإرسال يدوي.') }}
            />
          </div>
        ) : null}
        {officeServicesMode && lastOfficeInvoice ? (
          <div className="print-hide mb-4 flex justify-end">
            <WhatsAppSendButton
              phone={lastOfficeInvoice.customer_phone}
              filename="office-invoice.pdf"
              label="واتساب فاتورة آخر طلب"
              className="px-4 py-2 rounded-xl bg-green-600 hover:bg-green-500 text-white text-sm font-medium disabled:opacity-50"
              getHtml={() => buildOfficeInvoiceHtml(lastOfficeInvoice)}
              onResult={(result) => { if (!result?.ok) setError(result?.error || 'تعذر تجهيز واتساب'); else setSuccess('الفاتورة اتجهزت في واتساب. الإرسال يدوي.') }}
            />
          </div>
        ) : null}
        {officeServicesMode && officeTreasuryRejections.length > 0 && (
          <div className="print-hide mb-6 space-y-2">
            <div className="flex items-center gap-2">
              <h3 className="office-rejection-heading text-sm font-bold text-rose-300">طلبات مالية رُفضت من الماليات (متابعة الطلبات)</h3>
              <button
                type="button"
                onClick={() => setShowOfficeRejections((open) => !open)}
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-slate-700/70 hover:bg-slate-600 text-rose-200"
                title={showOfficeRejections ? 'إخفاء المرفوض' : 'إظهار المرفوض'}
                aria-label={showOfficeRejections ? 'إخفاء المرفوض' : 'إظهار المرفوض'}
              >
                {showOfficeRejections ? (
                  <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M3 3l18 18" />
                    <path d="M10.6 10.6A2 2 0 0012 14a2 2 0 001.4-.6" />
                    <path d="M9.9 5.1A10.8 10.8 0 0112 5c5 0 9.3 3.1 11 7-.5 1.2-1.2 2.3-2.1 3.2" />
                    <path d="M6.1 6.1C4.2 7.4 2.7 9.1 2 12c1.7 3.9 6 7 11 7 1.4 0 2.7-.3 3.9-.8" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                )}
              </button>
              <span className="text-xs text-rose-300/80">{officeTreasuryRejections.length}</span>
            </div>
            {showOfficeRejections && officeTreasuryRejections.map((rj) => (
              <div key={rj.id} className="office-rejection-card rounded-xl border border-rose-500/40 bg-rose-950/20 p-3 text-sm text-slate-200">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <span className="office-rejection-type text-rose-200 font-medium">
                      {(rj.request_type || rj.type) === 'deposit' ? 'إيداع' : 'سحب'} — {formatMoneyDisplay(Number(rj.amount || 0))}
                    </span>
                    {rj.category ? <span className="office-rejection-category text-slate-400 mr-2"> — {rj.category}</span> : null}
                    {rj.notes ? <p className="office-rejection-notes text-slate-500 text-xs mt-1 whitespace-pre-wrap break-words">{rj.notes}</p> : null}
                    <p className="office-rejection-reason text-rose-100/90 mt-2 whitespace-pre-wrap break-words" dir="rtl">
                      <span className="office-rejection-label text-slate-400">سبب الرفض: </span>
                      <span className="whitespace-pre-wrap break-words">{String(rj.rejection_reason || '').trim() || '—'}</span>
                    </p>
                    {rj.rejected_at ? <p className="office-rejection-date text-slate-500 text-xs mt-1">{new Date(rj.rejected_at).toLocaleString('ar-EG')}</p> : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      dataApi.dismissTreasuryRejection(rj.id)
                      setOfficeTreasuryRejections((prev) => prev.filter((x) => x.id !== rj.id))
                    }}
                    className="office-rejection-hide shrink-0 px-2 py-1 rounded-lg bg-slate-600/80 hover:bg-slate-500 text-xs text-white"
                  >
                    إخفاء
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        {officeServicesMode && (
          <div className="print-hide mb-6 rounded-2xl bg-slate-800/50 border border-white/10 p-4">
            <label className="block text-sm font-bold text-slate-300 mb-2">اختار خدمه</label>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="md:col-span-2">
                <select
                  value={selectedService}
                  onChange={(e) => setSelectedService(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white focus:outline-none focus:border-cyan-500"
                >
                  {officeServicesOptions.map((opt) => (
                    <option key={opt.value || 'empty'} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
                {selectedServiceCode ? (
                  <p className="text-xs text-cyan-300 mt-1">كود الخدمة: {selectedServiceCode}</p>
                ) : null}
                {warehouseByName.get((selectedService || '').trim()) ? (
                  <p className="text-xs text-amber-200 mt-1">
                    صنف مخزن — المتاح {warehouseByName.get((selectedService || '').trim()).qty}
                    {' — '}سعر بيع الواحدة {formatMoneyDisplay(warehouseByName.get((selectedService || '').trim()).sale_price)}
                    {editingOfficeOrderId ? ' — عند التعديل تُحسب كمية هذا الطلب ضمن المتاح' : ''}
                  </p>
                ) : null}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newOfficeServiceName}
                  onChange={(e) => setNewOfficeServiceName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      handleAddOfficeServiceType()
                    }
                  }}
                  placeholder="إضافة خدمة جديدة..."
                  className="flex-1 px-3 py-3 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-400"
                />
                <button
                  type="button"
                  disabled={addingOfficeService || !(newOfficeServiceName || '').trim()}
                  onClick={handleAddOfficeServiceType}
                  className="px-3 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm disabled:opacity-50"
                >
                  {addingOfficeService ? '...' : 'إضافة'}
                </button>
                {isAdminUser ? (
                  <button
                    type="button"
                    disabled={loading || !(selectedService || '').trim()}
                    onClick={() =>
                      showConfirm(
                        `هل تريد حذف الخدمة "${selectedService}"؟`,
                        handleDeleteSelectedOfficeServiceType
                      )
                    }
                    className="px-3 py-3 rounded-xl bg-rose-700 hover:bg-rose-600 text-white text-sm disabled:opacity-50"
                    title="متاح للأدمن فقط"
                  >
                    حذف
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        )}
        <div className="print-main grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left Panel - Search & List */}
          <div className="print-hide lg:col-span-1 space-y-4">
            <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-4">
              <p className="text-slate-400 text-xs mb-3">
                {officeServicesMode ? 'ابحث بالاسم - اكتب مباشرة تظهر النتائج، اختر عميل ليملأ بياناته تلقائياً' : 'ابحث بالاسم، التليفون، الرقم القومي، البريد، العنوان، أو المهنة'}
              </p>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:flex-wrap">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                  placeholder="نص البحث..."
                  className="flex-1 min-w-[180px] px-4 py-2.5 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500 text-sm"
                />
                <div className="flex items-center gap-2 flex-wrap">
                  <BranchFilter value={branchFilter} onChange={setBranchFilter} inline className="shrink-0" />
                  <button
                    type="button"
                    onClick={handleSearch}
                    className="px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-medium text-sm shrink-0"
                  >
                    بحث
                  </button>
                  <button
                    type="button"
                    onClick={() => { setPage(0); fetchCustomers({ searchQuery: '', searchByName: false, page: 0 }) }}
                    className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm shrink-0 font-medium"
                  >
                    عرض الكل
                  </button>
                </div>
              </div>
              <div className="mt-2">
                <select value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm">
                  <option value="newest_first">من الأحدث للأقدم</option>
                  <option value="oldest_first">من الأقدم للأحدث</option>
                </select>
              </div>
            </div>
            <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-4 min-h-[400px] max-h-[500px] overflow-y-auto">
              {fetching ? (
                <div className="text-center py-12 text-slate-400">جاري التحميل...</div>
              ) : !hasSearched ? (
                <div className="text-center py-12 text-slate-500">
                  <p className="mb-2">{officeServicesMode ? 'جاري تحميل العملاء...' : 'لا يتم تحميل العملاء تلقائياً'}</p>
                  <p className="text-sm">{officeServicesMode ? 'اكتب للبحث عن عميل' : 'ابحث عن عميل معيّن أو اضغط &quot;عرض الكل&quot; لرؤية القائمة'}</p>
                </div>
              ) : sortedCustomers.length === 0 ? (
                <div className="text-center py-12 text-slate-500">لا توجد نتائج</div>
              ) : (
                <div className="space-y-2">
                  {sortedCustomers.map((c) => (
                    <CustomerRow
                      key={c.id}
                      c={c}
                      isSelected={selectedCustomer?.id === c.id}
                      onSelect={setSelectedCustomer}
                      onDetails={openDetailsModal}
                      onPrint={printCustomerDetails}
                      onWhatsApp={async (customer) => {
                        try {
                          const html = await customerStatementHtml(customer)
                          const { sendHtmlPdfOnWhatsApp } = await import('../utils/whatsapp')
                          const result = await sendHtmlPdfOnWhatsApp({ phone: customer.phone, filename: 'customer-statement.pdf', html })
                          if (!result?.ok) setError(result?.error || 'تعذر تجهيز واتساب')
                          else setSuccess('كشف الحساب اتجهز في واتساب. الإرسال يدوي.')
                        } catch (err) {
                          setError(err?.message || 'تعذر تجهيز كشف الحساب')
                        }
                      }}
                      onDelete={handleDelete}
                    />
                  ))}
                </div>
              )}
              {hasSearched && totalCount > PAGE_SIZE && (
                <div className="flex items-center justify-between gap-2 pt-3 mt-3 border-t border-white/10">
                  <span className="text-slate-400 text-xs">
                    {fromItem}-{toItem} من {totalCount}
                  </span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => { setPage((p) => Math.max(0, p - 1)); fetchCustomers({ page: Math.max(0, page - 1) }) }}
                      disabled={page === 0 || fetching}
                      className="px-2 py-1 rounded-lg bg-slate-600 hover:bg-slate-500 disabled:opacity-50 text-white text-xs"
                    >
                      السابق
                    </button>
                    <button
                      type="button"
                      onClick={() => { setPage((p) => p + 1); fetchCustomers({ page: page + 1 }) }}
                      disabled={page >= totalPages - 1 || fetching}
                      className="px-2 py-1 rounded-lg bg-slate-600 hover:bg-slate-500 disabled:opacity-50 text-white text-xs"
                    >
                      التالي
                    </button>
                  </div>
                </div>
              )}
            </div>

            {officeServicesMode ? (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={openOfficeOrdersModal}
                  className="flex-1 py-2 rounded-xl bg-indigo-600/70 hover:bg-indigo-600 text-indigo-100 text-sm font-medium"
                >
                  متابعة كل الطلبات
                </button>
              </div>
            ) : (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={openTotalModal}
                  className="flex-1 py-2 rounded-xl bg-cyan-600/70 hover:bg-cyan-600 text-cyan-200 text-sm font-medium"
                >
                  إجمالي العملاء
                </button>
              </div>
            )}
          </div>

          {/* Right Panel - Form */}
          <div className="lg:col-span-2" ref={officeFormRef}>
            <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-6">
              {officeServicesMode && editingOfficeOrderId && (
                <div className="mb-4 p-3 rounded-xl bg-amber-500/20 border border-amber-500/30 text-amber-100 text-sm flex flex-wrap items-center justify-between gap-2">
                  <span>تعديل طلب: <span className="font-bold">{editingOfficeOrderLabel || editingOfficeOrderId}</span></span>
                  <div className="flex gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => handleDeleteOfficeOrder({ request_id: editingOfficeOrderId, title: editingOfficeOrderLabel })}
                      className="px-3 py-1.5 rounded-lg bg-red-600/60 hover:bg-red-600 text-red-100 text-xs font-medium"
                    >
                      حذف الطلب
                    </button>
                    <button
                      type="button"
                      onClick={clearOfficeOrderEdit}
                      className="px-3 py-1.5 rounded-lg bg-slate-600/60 hover:bg-slate-600 text-slate-100 text-xs font-medium"
                    >
                      إلغاء التعديل
                    </button>
                  </div>
                </div>
              )}
              {error && (
                <div className="mb-4 p-3 rounded-xl bg-red-500/20 border border-red-500/30 text-red-200 text-sm">
                  {error}
                </div>
              )}
              {null}

              <form onSubmit={officeServicesMode ? handleOfficeServiceSubmit : (selectedCustomer ? handleUpdate : handleRegister)} className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  {officeServicesMode ? (
                    isNewCustomer ? (
                      <>
                        <label className="block text-sm font-medium text-slate-400 mb-1">اسم العميل<span className="inline-block text-red-500 text-base font-bold leading-none mr-1 align-middle">*</span></label>
                        <input
                          name="client_name"
                          value={formData.client_name}
                          onChange={(e) => { setFormData((p) => ({ ...p, client_name: e.target.value })); setSelectedCustomer(null) }}
                          className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white"
                          placeholder="اكتب اسم العميل الجديد"
                          required
                        />
                      </>
                    ) : (
                    <AutoCompleteInput
                      label="اسم العميل"
                      name="client_name"
                      value={formData.client_name}
                      onChange={(val) => { setFormData((p) => ({ ...p, client_name: val })); setSelectedCustomer(null) }}
                      onSearch={(q) => dataApi.getCustomers(q, true, branchFilter)}
                      onSelect={(c) => {
                        setSelectedCustomer(c)
                        setIsNewCustomer(false)
                        setFormData({
                          client_name: c.client_name || '',
                          national_id: c.national_id || '',
                          phone: c.phone || '',
                          email: c.email || '',
                          job: c.job || '',
                          address: c.address || '',
                          neighborhood: c.neighborhood || '',
                          region: c.region || '',
                          area1: c.area1 || '',
                          area2: c.area2 || '',
                          professional_license: c.professional_license || '',
                          general_syndicate_registration: c.general_syndicate_registration || '',
                          branch_syndicate: c.branch_syndicate || '',
                          branch_syndicate_registration: c.branch_syndicate_registration || '',
                          client_classification: c.client_classification || '',
                          graduation_year: c.graduation_year || '',
                          appointment_position: c.appointment_position || '',
                          manager_record_before: c.manager_record_before || false,
                          tasaheel_client: c.tasaheel_client || false,
                          intrusion_committee: c.intrusion_committee || false,
                          notes: c.notes || '',
                          total_amount: c.total_amount || 0,
                          paid_amount: c.paid_amount || 0,
                          pharmacy_name: '',
                          pharmacy_address: '',
                          pharmacy_location_link: '',
                        })
                      }}
                      displayField="client_name"
                      subField="phone"
                      customerServiceHistory={{ branch: branchFilter }}
                      required
                    />
                    )
                  ) : (
                    <AutoCompleteInput
                      label="اسم العميل"
                      name="client_name"
                      value={formData.client_name}
                      onChange={(val) => { setFormData((p) => ({ ...p, client_name: val })); setSelectedCustomer(null) }}
                      onSearch={(q) => dataApi.getCustomers(q, true, branchFilter)}
                      onSelect={(c) => {
                        setSelectedCustomer(c)
                        setFormData({
                          client_name: c.client_name || '',
                          national_id: c.national_id || '',
                          phone: c.phone || '',
                          email: c.email || '',
                          job: c.job || '',
                          address: c.address || '',
                          neighborhood: c.neighborhood || '',
                          region: c.region || '',
                          area1: c.area1 || '',
                          area2: c.area2 || '',
                          professional_license: c.professional_license || '',
                          general_syndicate_registration: c.general_syndicate_registration || '',
                          branch_syndicate: c.branch_syndicate || '',
                          branch_syndicate_registration: c.branch_syndicate_registration || '',
                          client_classification: c.client_classification || '',
                          graduation_year: c.graduation_year || '',
                          appointment_position: c.appointment_position || '',
                          manager_record_before: c.manager_record_before || false,
                          tasaheel_client: c.tasaheel_client || false,
                          intrusion_committee: c.intrusion_committee || false,
                          notes: c.notes || '',
                          total_amount: c.total_amount || 0,
                          paid_amount: c.paid_amount || 0,
                          pharmacy_name: '',
                          pharmacy_address: '',
                          pharmacy_location_link: '',
                        })
                      }}
                      displayField="client_name"
                      subField="phone"
                      customerServiceHistory={{ branch: branchFilter }}
                      required
                    />
                  )}
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">رقم قومي</label>
                  <input name="national_id" value={formData.national_id} onChange={handleChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">تليفون العميل<span className="inline-block text-red-500 text-base font-bold leading-none mr-1 align-middle">*</span></label>
                  <input name="phone" value={formData.phone} onChange={handleChange} required className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500" placeholder="أدخل رقم التليفون" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">البريد الالكتروني</label>
                  <input name="email" type="email" value={formData.email} onChange={handleChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">وظيفة العميل</label>
                  <input name="job" value={formData.job} onChange={handleChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">تصنيف العميل</label>
                  <input name="client_classification" value={formData.client_classification} onChange={handleChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">عنوان العميل</label>
                  <input name="address" value={formData.address} onChange={handleChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">المحافظة</label>
                  <select name="region" value={formData.region} onChange={handleChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white">
                    <option value="">-- اختر المحافظة --</option>
                    {GOVERNORATES.map((g) => (
                      <option key={g} value={g}>{g}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">المنطقة 1</label>
                  <input name="area1" value={formData.area1} onChange={handleChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">المنطقة 2</label>
                  <input name="area2" value={formData.area2} onChange={handleChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">سنة التخرج</label>
                  <input name="graduation_year" value={formData.graduation_year} onChange={handleChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                </div>
                <div>
                  <NeighborhoodSelect name="neighborhood" value={formData.neighborhood} onChange={handleChange} />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">قيد نقابة فرعي</label>
                  <input name="branch_syndicate_registration" value={formData.branch_syndicate_registration} onChange={handleChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">ترخيص مزاولة مهنة</label>
                  <input name="professional_license" value={formData.professional_license} onChange={handleChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">قيد نقابة عامة</label>
                  <input name="general_syndicate_registration" value={formData.general_syndicate_registration} onChange={handleChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">الموقف من التكليف</label>
                  <input name="appointment_position" value={formData.appointment_position} onChange={handleChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                </div>
                <div className="flex flex-wrap items-end gap-6">
                  <div>
                    <label className="block text-sm font-medium text-slate-400 mb-1">سجل مدير من قبل ؟</label>
                    <input name="manager_record_before" type="checkbox" checked={formData.manager_record_before} onChange={handleChange} className="mr-2" />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-400 mb-1">لجنة دخلاء</label>
                    <input name="intrusion_committee" type="checkbox" checked={formData.intrusion_committee} onChange={handleChange} className="mr-2" />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">النقابة الفرعية</label>
                  <input name="branch_syndicate" value={formData.branch_syndicate} onChange={handleChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">عميل تساهيل</label>
                  <input name="tasaheel_client" type="checkbox" checked={formData.tasaheel_client} onChange={handleChange} className="mr-2" />
                </div>
                {officeServicesMode && SERVICES_NEEDING_PHARMACY_FIELDS.includes(selectedService) && (
                  <>
                    <div className="md:col-span-2">
                      <label className="block text-sm font-medium text-slate-400 mb-1">اسم الصيدليه<span className="text-red-500 text-xs mr-0.5">*</span></label>
                      <input name="pharmacy_name" value={formData.pharmacy_name} onChange={handleChange} required className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="اسم الصيدلية" />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-sm font-medium text-slate-400 mb-1">العنوان<span className="text-red-500 text-xs mr-0.5">*</span></label>
                      <input name="pharmacy_address" value={formData.pharmacy_address} onChange={handleChange} required className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="عنوان الصيدلية" />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-sm font-medium text-slate-400 mb-1">اللوكيشن<span className="text-red-500 text-xs mr-0.5">*</span></label>
                      <input name="pharmacy_location_link" type="url" value={formData.pharmacy_location_link} onChange={handleChange} required className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="رابط اللوكيشن (مثال: https://maps.google.com/...)" />
                    </div>
                  </>
                )}
                {officeServicesMode && (
                  <div className="md:col-span-2 flex items-center gap-2">
                    <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isNewCustomer}
                        onChange={(e) => {
                          const checked = e.target.checked
                          setIsNewCustomer(checked)
                          if (checked) {
                            // إيقاف أي اختيار تلقائي من قائمة البحث عند التحويل لعميل جديد.
                            setSelectedCustomer(null)
                          }
                        }}
                        className="rounded border-slate-500 text-cyan-600 focus:ring-cyan-500"
                      />
                      <span className="font-medium">عميل جديد</span>
                    </label>
                  </div>
                )}
                <div className="md:col-span-2">
                  <label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات</label>
                  <textarea name="notes" value={formData.notes} onChange={handleChange} rows={3} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                </div>
                {officeServicesMode && (
                  <>
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-1">تاريخ الخدمة<span className="text-red-500 text-xs mr-0.5">*</span></label>
                      <input
                        type="date"
                        value={serviceDate}
                        onChange={(e) => setServiceDate(e.target.value)}
                        className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white"
                        required
                      />
                      <p className="text-xs text-slate-500 mt-1">افتراضي بتاريخ اليوم ويمكن تغييره لخدمة اتعملت قبل التسجيل.</p>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-1">عدد الخدمات</label>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        value={serviceCount}
                        onChange={(e) => setServiceCount(e.target.value.replace(/[^0-9]/g, '') || '1')}
                        className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white"
                        placeholder="1"
                      />
                      <p className="text-xs text-slate-500 mt-1">افتراضي 1 — لو نفس الخدمة اتكررت (مثلاً 5 دوسيهات) اكتب 5 والمبلغ الإجمالي في تكلفة الخدمة.</p>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-1">تكلفة الخدمة — إجمالي (أرقام فقط)<span className="text-red-500 text-xs mr-0.5">*</span></label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={serviceCost}
                        onChange={(e) => setServiceCost(e.target.value.replace(/[^0-9.]/g, ''))}
                        className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white"
                        placeholder="0"
                        required
                      />
                      {officeServicesMode && warehouseByName.get((selectedService || '').trim()) ? (
                        <p className="text-xs text-slate-500 mt-1">
                          الإجمالي = سعر بيع الواحدة × عدد الخدمات، ويمكن تعديله.
                        </p>
                      ) : null}
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-1">مصاريف الخدمة</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={serviceOfficeExpenses}
                        onChange={(e) => setServiceOfficeExpenses(e.target.value.replace(/[^0-9.]/g, ''))}
                        className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white"
                        placeholder="0"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-sm font-medium text-slate-400 mb-1">صافي المبلغ في الماليات</label>
                      <div className="w-full px-4 py-2 rounded-xl bg-slate-900/50 border border-slate-600/40 text-cyan-200 font-medium">
                        {formatMoneyDisplay(officeFinanceNetAmount)}
                      </div>
                      <p className="text-xs text-slate-500 mt-1">الصافي = تكلفة الخدمة − مصاريف الخدمة؛ يُسجَّل في الماليات كسعر الطلب.</p>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-1">المبلغ المدفوع</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={servicePaidAmount}
                        onChange={(e) => setServicePaidAmount(e.target.value.replace(/[^0-9.]/g, ''))}
                        className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white"
                        placeholder="0"
                      />
                      <p className="text-xs text-slate-500 mt-1">ممكن تسيبها 0 لو العميل مش هيدفع دلوقتي</p>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-1">المتبقي أو الزيادة</label>
                      <div
                        className={`w-full px-4 py-2 rounded-xl bg-slate-900/50 border border-slate-600/40 font-medium ${
                          officeFinanceRemainingAmount < 0 ? 'text-cyan-300' : 'text-amber-300'
                        }`}
                      >
                        {officeFinanceRemainingAmount < 0
                          ? `+${formatMoneyDisplay(Math.abs(officeFinanceRemainingAmount))} (زيادة عن الصافي)`
                          : formatMoneyDisplay(officeFinanceRemainingAmount)}
                      </div>
                      <p className="text-xs text-slate-500 mt-1">صافي الماليات − المدفوع؛ القيمة السالبة تعني دفعاً أكبر من الصافي (مسموح).</p>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-1">طريقة الدفع</label>
                      <select
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value)}
                        className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white"
                      >
                        <option value="كاش">كاش</option>
                        <option value="انستاباى">انستاباى</option>
                        {moneyAccounts.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}
                      </select>
                    </div>
                    {selectedService === OFFICE_SERVICE_DAILY_WITHHOLDING && (
                      <>
                        <div className="md:col-span-2">
                          <label className="block text-sm font-medium text-slate-400 mb-1">مستقطعات يومية (مبلغ)</label>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={officeDailyWithholding}
                            onChange={(e) => setOfficeDailyWithholding(e.target.value.replace(/[^0-9.]/g, ''))}
                            className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white"
                            placeholder="0"
                          />
                          <p className="text-xs text-slate-500 mt-1">يُسجَّل في الماليات ولا يُحسب كإيداع خزنة</p>
                        </div>
                        <div className="md:col-span-2">
                          <label className="block text-sm font-medium text-slate-400 mb-1">سبب المستقطعات</label>
                          <textarea
                            value={officeWithholdingReason}
                            onChange={(e) => setOfficeWithholdingReason(e.target.value)}
                            rows={2}
                            className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white"
                            placeholder="اكتب سبب الخصم..."
                          />
                        </div>
                      </>
                    )}
                  </>
                )}
                {officeServicesMode && (
                  <ReceiptNumberField
                    className="md:col-span-2"
                    value={formData.receipt_number}
                    onChange={(v) => setFormData((p) => ({ ...p, receipt_number: v }))}
                  />
                )}
                <div className="md:col-span-2">
                  <button type="submit" disabled={loading} className="w-full py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold disabled:opacity-50">
                    {loading ? 'جاري الحفظ...' : officeServicesMode ? (editingOfficeOrderId ? 'حفظ التعديلات' : 'تسجيل') : (selectedCustomer ? 'حفظ التعديلات' : 'التسجيل')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      </div>

      {/* كشف حساب العميل */}
      {showDetailsModal && detailsCustomer && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="bg-slate-800 rounded-2xl border border-white/10 p-6 max-w-5xl w-full max-h-[92vh] overflow-y-auto statement-account-panel">
            <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
              <div>
                <h3 className="text-xl font-bold text-white">كشف حساب — {detailsCustomer.client_name}</h3>
                <p className="text-slate-400 text-sm mt-1">{detailsCustomer.phone || '—'} · {detailsCustomer.national_id || '—'}</p>
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">من</label>
                  <input type="date" value={statementFrom} onChange={(e) => setStatementFrom(e.target.value)} className="bg-slate-700 border border-white/10 rounded-lg px-2 py-1.5 text-sm text-white" />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">إلى</label>
                  <input type="date" value={statementTo} onChange={(e) => setStatementTo(e.target.value)} className="bg-slate-700 border border-white/10 rounded-lg px-2 py-1.5 text-sm text-white" />
                </div>
                <button type="button" onClick={() => loadAccountStatement(detailsCustomer)} className="px-3 py-2 rounded-lg bg-slate-600 hover:bg-slate-500 text-white text-sm">تطبيق</button>
              </div>
            </div>

            {statementLoading ? (
              <p className="text-slate-400 py-8 text-center">جاري تحميل كشف الحساب...</p>
            ) : accountStatement?.error ? (
              <p className="text-red-400 py-6 text-center">{accountStatement.error}</p>
            ) : (
              <>
                {(() => {
                  const t = accountStatement?.totals || {}
                  const cards = [
                    { label: 'إجمالي الخدمات', value: formatStatementMoney(t.total_price), tone: 'default', unit: true },
                    { label: 'المدفوع', value: formatStatementMoney(t.total_paid), tone: 'income', unit: true },
                    { label: 'المتبقي', value: formatStatementMoney(t.total_remaining), tone: 'warning', unit: true },
                    { label: 'صافي الربح', value: formatStatementMoney(t.net_profit), tone: Number(t.net_profit) >= 0 ? 'profit' : 'loss', unit: true },
                    { label: 'مصاريف الخدمات', value: formatStatementMoney(t.total_service_expenses), tone: 'expense', unit: true },
                    { label: 'مصروفات مسجلة', value: formatStatementMoney(t.total_recorded_expenses), tone: 'expense', unit: true },
                    { label: 'إجمالي التكاليف', value: formatStatementMoney(t.total_expenses), tone: 'expense', unit: true },
                    { label: 'عدد الخدمات', value: String(t.services_count || 0), tone: 'count', unit: false },
                  ]
                  return (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
                      {cards.map((card) => (
                        <div key={card.label} className="statement-summary-card rounded-xl border p-3 text-center" data-tone={card.tone}>
                          <p className="statement-summary-card__label text-[11px]">{card.label}</p>
                          <p className="statement-summary-card__value text-lg font-bold mt-1">
                            {card.value}
                            {card.unit ? <span className="statement-summary-card__unit text-xs font-normal mr-1">ج.م</span> : null}
                          </p>
                        </div>
                      ))}
                    </div>
                  )
                })()}

                <h4 className="font-bold text-white mb-2 statement-section-title">تفصيل الخدمات والربح</h4>
                <div className="overflow-x-auto rounded-xl border border-white/10 mb-4 statement-table-wrap">
                  <table className="w-full text-xs text-right statement-table">
                    <thead className="bg-slate-700/60 text-slate-300">
                      <tr>
                        <th className="p-2">الخدمة</th>
                        <th className="p-2">التاريخ</th>
                        <th className="p-2">المستحق</th>
                        <th className="p-2">المدفوع</th>
                        <th className="p-2">المتبقي</th>
                        <th className="p-2">مصاريف خدمة</th>
                        <th className="p-2">مصروفات</th>
                        <th className="p-2">الربح</th>
                        <th className="p-2 w-8"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {(accountStatement?.services || []).length === 0 ? (
                        <tr><td colSpan={9} className="p-4 text-center text-slate-500">لا توجد خدمات مسجلة لهذا العميل</td></tr>
                      ) : (
                        (accountStatement.services || []).map((s) => {
                          const sk = `${s.module_key}-${s.request_id}`
                          const open = expandedServiceKey === sk
                          return (
                            <Fragment key={sk}>
                              <tr className="border-t border-white/5 hover:bg-slate-700/30">
                                <td className="p-2 statement-service-name">{s.label}</td>
                                <td className="p-2 statement-text-muted">{s.date || '—'}</td>
                                <td className="p-2 statement-amt">{formatStatementMoney(s.price)}</td>
                                <td className="p-2 statement-amt statement-amt--paid">{formatStatementMoney(s.paid)}</td>
                                <td className="p-2 statement-amt statement-amt--remaining">{formatStatementMoney(s.remaining)}</td>
                                <td className="p-2 statement-amt statement-amt--expense">{formatStatementMoney(s.service_expenses)}</td>
                                <td className="p-2 statement-amt statement-amt--expense">{formatStatementMoney(s.recorded_expenses)}</td>
                                <td className={`p-2 font-semibold statement-amt ${Number(s.profit) >= 0 ? 'statement-amt--profit' : 'statement-amt--loss'}`}>{formatStatementMoney(s.profit)}</td>
                                <td className="p-2">
                                  <button type="button" onClick={() => setExpandedServiceKey(open ? null : sk)} className="text-cyan-400 hover:text-cyan-300">{open ? '▲' : '▼'}</button>
                                </td>
                              </tr>
                              {open && (
                                <tr className="bg-slate-900/40">
                                  <td colSpan={9} className="p-3">
                                    <div className="grid md:grid-cols-2 gap-3">
                                      <div>
                                        <p className="text-slate-400 mb-1 font-medium">سدادات</p>
                                        {(s.payments || []).length === 0 ? <p className="text-slate-600 text-xs">لا يوجد</p> : (s.payments || []).map((p) => (
                                          <div key={p.id} className="text-xs text-slate-300 flex justify-between border-b border-white/5 py-1">
                                            <span>{localDate(p.payment_date)} — {p.method || '—'}</span>
                                            <span className="statement-amt statement-amt--paid">{formatStatementMoney(p.amount)}</span>
                                          </div>
                                        ))}
                                      </div>
                                      <div>
                                        <p className="text-slate-400 mb-1 font-medium">مصروفات</p>
                                        {(s.expenses || []).length === 0 ? <p className="text-slate-600 text-xs">لا يوجد</p> : (s.expenses || []).map((e) => (
                                          <div key={e.id} className="text-xs text-slate-300 flex justify-between border-b border-white/5 py-1">
                                            <span>{String(e.expense_date || '').slice(0, 10)} — {e.expense_item || 'مصروف'}</span>
                                            <span className="statement-amt statement-amt--expense">{formatStatementMoney(e.amount)}</span>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          )
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                <h4 className="font-bold text-white mb-2 statement-section-title">حركة الحساب</h4>
                <div className="overflow-x-auto rounded-xl border border-white/10 mb-4 max-h-56 overflow-y-auto statement-table-wrap">
                  <table className="w-full text-xs text-right statement-table">
                    <thead className="bg-slate-700/60 text-slate-300 sticky top-0">
                      <tr>
                        <th className="p-2">التاريخ</th>
                        <th className="p-2">البيان</th>
                        <th className="p-2">{LEDGER_COL_CHARGE}</th>
                        <th className="p-2">{LEDGER_COL_PAYMENT}</th>
                        <th className="p-2">مصروف</th>
                        <th className="p-2">الرصيد</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(accountStatement?.ledger || []).length === 0 ? (
                        <tr><td colSpan={6} className="p-4 text-center text-slate-500">لا توجد حركات</td></tr>
                      ) : (
                        (accountStatement.ledger || []).map((l, i) => (
                          <tr key={`${l.sort_key || i}`} className="border-t border-white/5">
                            <td className="p-2 statement-text-muted">{l.date || '—'}</td>
                            <td className="p-2 statement-desc">{l.description}</td>
                            <td className="p-2 statement-amt statement-amt--charge">{l.debit > 0 ? formatStatementMoney(l.debit) : '—'}</td>
                            <td className="p-2 statement-amt statement-amt--paid">{l.credit > 0 ? formatStatementMoney(l.credit) : '—'}</td>
                            <td className="p-2 statement-amt statement-amt--expense">{l.expense > 0 ? formatStatementMoney(l.expense) : '—'}</td>
                            <td className="p-2 font-medium statement-amt statement-amt--balance">{formatStatementMoney(l.balance)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {(accountStatement?.customer_payments || []).length > 0 && (
                  <>
                    <h4 className="font-bold text-white mb-2">سدادات مباشرة على حساب العميل</h4>
                    <div className="space-y-2 mb-4">
                      {accountStatement.customer_payments.map((p, i) => (
                        <div key={i} className="p-2 rounded-lg bg-slate-700/40 flex justify-between text-sm">
                          <span className="text-emerald-400">{formatStatementMoney(p.amount)} ج.م</span>
                          <span className="text-slate-400">{p.details || '—'}</span>
                          <span className="text-slate-500">{localDate(p.payment_date)}</span>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </>
            )}

            <div className="flex flex-wrap gap-2 mt-4 print-hide">
              <button type="button" onClick={printAccountStatement} disabled={!accountStatement || statementLoading || accountStatement?.error} className="flex-1 min-w-[120px] py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-medium">
                طباعة
              </button>
              <WhatsAppSendButton
                phone={detailsCustomer?.phone || accountStatement?.customer?.phone}
                filename="customer-statement.pdf"
                label="واتساب"
                className="flex-1 min-w-[120px] py-2 rounded-xl bg-green-600 hover:bg-green-500 disabled:opacity-50 text-white font-medium"
                disabled={!accountStatement || statementLoading || accountStatement?.error}
                getHtml={() => buildCustomerStatementPrintHtml(accountStatement)}
                onResult={(result) => { if (!result?.ok) setError(result?.error || 'تعذر تجهيز واتساب'); else setSuccess('كشف الحساب اتجهز في واتساب. الإرسال يدوي.') }}
              />
              <button type="button" onClick={handleExportStatementPdf} disabled={!accountStatement || statementLoading || accountStatement?.error} className="flex-1 min-w-[120px] py-2 rounded-xl bg-blue-700 hover:bg-blue-600 disabled:opacity-50 text-white font-medium">
                تصدير PDF
              </button>
              <button type="button" onClick={handleExportStatementExcel} disabled={!accountStatement || statementLoading || accountStatement?.error} className="flex-1 min-w-[120px] py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white font-medium">
                تصدير Excel
              </button>
              <button type="button" onClick={() => { setShowDetailsModal(false); setAccountStatement(null) }} className="flex-1 min-w-[120px] py-2 rounded-xl bg-slate-600 hover:bg-slate-500 text-white">
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Accounts Modal - العملاء الذين عليهم دفعة متبقية */}
      {showAccountsModal && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="bg-slate-800 rounded-2xl border border-white/10 p-6 max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <h3 className="text-xl font-bold text-white mb-4">الحسابات - العملاء الذين عليهم دفعة متبقية</h3>
            <div className="rounded-xl bg-amber-500/20 border border-amber-500/40 p-4 mb-4">
              <p className="text-slate-400 text-sm">إجمالي المبالغ المتبقية للتحصيل</p>
              <p className="text-2xl font-bold text-amber-300 mt-1">{formatMoneyDisplay(accountsTotal)} جنيه</p>
            </div>
            <div className="space-y-2 max-h-[50vh] overflow-y-auto">
              {accountsList.length === 0 ? (
                <p className="text-slate-500 text-center py-6">لا يوجد عملاء عليهم دفعة متبقية</p>
              ) : (
                accountsList.map((c) => (
                  <div key={c.id} className="p-3 rounded-xl bg-slate-700/50 flex justify-between items-center gap-2">
                    <div className="flex-1">
                      <p className="font-medium text-white">{c.client_name || 'بدون اسم'}</p>
                      <p className="text-slate-400 text-xs">{c.phone || c.national_id || '-'}</p>
                    </div>
                    <span className="text-amber-400 font-bold">{formatMoneyDisplay(getRemainingAmount(c))} جنيه</span>
                  </div>
                ))
              )}
            </div>
            <button onClick={() => setShowAccountsModal(false)} className="mt-4 w-full py-2 rounded-xl bg-slate-600 hover:bg-slate-500 text-white">
              إغلاق
            </button>
          </div>
        </div>
      )}

      {/* إجمالي العملاء - عدد كل العملاء وكل البيانات */}
      {showTotalModal && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="bg-slate-800 rounded-2xl border border-white/10 p-6 max-w-4xl w-full max-h-[90vh] overflow-y-auto">
            <h3 className="text-xl font-bold text-white mb-4">إجمالي العملاء</h3>
            <div className="space-y-2 mb-4">
              <div className="flex gap-2 items-center">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv,*/*"
                  className="hidden"
                  onChange={handleImportExcel}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={importing}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-medium text-sm"
                >
                  {importing ? 'جاري الاستيراد...' : 'إضافة بيانات'}
                </button>
                <p className="text-slate-500 text-xs">اختر ملف Excel (.xlsx) - تُضاف كل البيانات وتُخزن في قاعدة البيانات</p>
              </div>
            </div>
            <div className="rounded-xl bg-cyan-500/20 border border-cyan-500/40 p-4 mb-4">
              <p className="font-bold text-cyan-300 text-xl">عدد كل العملاء: {totalModalTotalCount}</p>
              <p className="text-slate-400 text-sm mt-1">كل البيانات المسجلة في الفورم</p>
            </div>
            <div id="total-print-area" className="overflow-x-auto max-h-[50vh] overflow-y-auto">
              {totalModalItems.length === 0 ? (
                <p className="text-slate-500 text-center py-6">لا يوجد عملاء</p>
              ) : (
                <div className="space-y-3">
                  {totalModalItems.map((c, idx) => (
                    <div key={c.id} className="p-4 rounded-xl bg-slate-700/50 border border-slate-600/50 text-sm">
                      <p className="font-bold text-cyan-300 mb-2">#{totalModalPage * TOTAL_MODAL_PAGE_SIZE + idx + 1} - {c.client_name || 'بدون اسم'}</p>
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-slate-300">
                        {[
                          ['رقم قومي', c.national_id], ['تليفون', c.phone], ['بريد', c.email], ['وظيفة', c.job],
                          ['عنوان', c.address], ['حي', c.neighborhood], ['تصنيف', c.client_classification],
                          ['سنة تخرج', c.graduation_year], ['ترخيص مزاولة', c.professional_license],
                          ['قيد نقابة عامة', c.general_syndicate_registration], ['قيد نقابة فرعي', c.branch_syndicate_registration],
                          ['إجمالي', formatMoneyDisplay(parseFloat(c.total_amount || 0))], ['مدفوع', formatMoneyDisplay(parseFloat(c.paid_amount || 0))],
                          ['ملاحظات', (c.notes || '').slice(0, 50)],
                        ].map(([l, v]) => (
                          <div key={l}><span className="text-slate-500">{l}:</span> {v || '-'}</div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            {totalModalTotalCount > TOTAL_MODAL_PAGE_SIZE && (
              <div className="mt-3 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const next = Math.max(0, totalModalPage - 1)
                    const res = await dataApi.getCustomers('', false, branchFilter, { limit: TOTAL_MODAL_PAGE_SIZE, offset: next * TOTAL_MODAL_PAGE_SIZE, paginated: true })
                    setTotalModalItems(res?.items || [])
                    setTotalModalTotalCount(res?.total ?? 0)
                    setTotalModalPage(next)
                  }}
                  disabled={totalModalPage <= 0}
                  className="px-3 py-1.5 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 text-slate-200 text-xs disabled:opacity-40"
                >
                  السابق
                </button>
                <span className="text-slate-400 text-xs">
                  صفحة {totalModalPage + 1} من {Math.max(1, Math.ceil(totalModalTotalCount / TOTAL_MODAL_PAGE_SIZE))}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    const totalPages = Math.max(1, Math.ceil(totalModalTotalCount / TOTAL_MODAL_PAGE_SIZE))
                    const next = Math.min(totalPages - 1, totalModalPage + 1)
                    const res = await dataApi.getCustomers('', false, branchFilter, { limit: TOTAL_MODAL_PAGE_SIZE, offset: next * TOTAL_MODAL_PAGE_SIZE, paginated: true })
                    setTotalModalItems(res?.items || [])
                    setTotalModalTotalCount(res?.total ?? 0)
                    setTotalModalPage(next)
                  }}
                  disabled={totalModalPage >= Math.max(1, Math.ceil(totalModalTotalCount / TOTAL_MODAL_PAGE_SIZE)) - 1}
                  className="px-3 py-1.5 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 text-slate-200 text-xs disabled:opacity-40"
                >
                  التالي
                </button>
              </div>
            )}
            <div className="flex gap-2 mt-4">
              <button
                onClick={async () => {
                  const c = await fetchAllCustomersForExport()
                  const rows = c.map((cust, i) => `
                    <tr><td>${i + 1}</td><td>${(cust.client_name || '-').replace(/</g, '&lt;')}</td><td>${(cust.national_id || '-').replace(/</g, '&lt;')}</td>
                    <td>${(cust.phone || '-').replace(/</g, '&lt;')}</td><td>${(cust.email || '-').replace(/</g, '&lt;')}</td><td>${(cust.job || '-').replace(/</g, '&lt;')}</td>
                    <td>${(cust.address || '-').replace(/</g, '&lt;')}</td><td>${formatMoneyDisplay(cust.total_amount || 0)}</td><td>${formatMoneyDisplay(cust.paid_amount || 0)}</td></tr>`).join('')
                  const html = `<!DOCTYPE html><html dir="rtl"><head><meta charset="utf-8"><title>إجمالي العملاء</title>
<style>body{font-family:Arial;padding:20px;direction:rtl}table{width:100%;border-collapse:collapse}td,th{border:1px solid #ccc;padding:8px}th{background:#f0f0f0}</style></head>
<body><h2>إجمالي العملاء - العدد: ${c.length}</h2>
<table><tr><th>#</th><th>الاسم</th><th>رقم قومي</th><th>تليفون</th><th>بريد</th><th>وظيفة</th><th>عنوان</th><th>إجمالي</th><th>مدفوع</th></tr>${rows}</table>
${akTechCreditHtml({ logoHeight: 30, fontSize: 11, marginTop: 12 })}
</body></html>`
                  printHtmlDocument(html, { title: 'طباعة', autoPrint: true })
                }}
                className="flex-1 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-medium"
              >
                اطبع
              </button>
              <button
                onClick={async () => {
                  const c = await fetchAllCustomersForExport()
                  const rows = c.map((cust, i) => `
                    <tr><td>${i + 1}</td><td>${(cust.client_name || '-').replace(/</g, '&lt;')}</td><td>${(cust.national_id || '-').replace(/</g, '&lt;')}</td>
                    <td>${(cust.phone || '-').replace(/</g, '&lt;')}</td><td>${(cust.email || '-').replace(/</g, '&lt;')}</td><td>${(cust.job || '-').replace(/</g, '&lt;')}</td>
                    <td>${(cust.address || '-').replace(/</g, '&lt;')}</td><td>${formatMoneyDisplay(cust.total_amount || 0)}</td><td>${formatMoneyDisplay(cust.paid_amount || 0)}</td></tr>`).join('')
                  const html = `<!DOCTYPE html><html dir="rtl"><head><meta charset="utf-8"><title>إجمالي العملاء</title>
<style>body{font-family:Arial;padding:20px;direction:rtl}table{width:100%;border-collapse:collapse}td,th{border:1px solid #ccc;padding:8px}th{background:#f0f0f0}</style></head>
<body><h2>إجمالي العملاء - العدد: ${c.length}</h2>
<table><tr><th>#</th><th>الاسم</th><th>رقم قومي</th><th>تليفون</th><th>بريد</th><th>وظيفة</th><th>عنوان</th><th>إجمالي</th><th>مدفوع</th></tr>${rows}</table>
${akTechCreditHtml({ logoHeight: 30, fontSize: 11, marginTop: 12 })}
</body></html>`
                  printHtmlDocument(html, { title: 'طباعة', autoPrint: true })
                }}
                className="flex-1 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white font-medium"
              >
                تصدير PDF
              </button>
              <button onClick={() => setShowTotalModal(false)} className="flex-1 py-2 rounded-xl bg-slate-600 hover:bg-slate-500 text-white">
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* متابعة كل الطلبات - خدمات مكتبية */}
      {officeServicesMode && showOfficeOrdersModal && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="bg-slate-800 rounded-2xl border border-white/10 p-6 max-w-5xl w-full max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="text-xl font-bold text-white">متابعة كل الطلبات — خدمات مكتبية</h3>
                <p className="text-slate-400 text-xs mt-1">انقر مرة لعرض التفاصيل — انقر مرتين لفتح الطلب في النموذج للتعديل</p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={loadOfficeOrders}
                  className="px-3 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm"
                >
                  تحديث
                </button>
                <button
                  type="button"
                  onClick={() => { setShowOfficeOrdersModal(false); setSelectedOfficeOrder(null) }}
                  className="px-3 py-2 rounded-xl bg-slate-600 hover:bg-slate-500 text-white text-sm"
                >
                  إغلاق
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-xl bg-slate-900/40 border border-white/10 p-4">
                <div className="flex gap-2 mb-3">
                  <input
                    type="text"
                    value={officeOrdersSearch}
                    onChange={(e) => setOfficeOrdersSearch(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && loadOfficeOrders()}
                    placeholder="بحث بالاسم / التليفون / النوع..."
                    className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500 text-sm focus:outline-none focus:border-cyan-500"
                  />
                  <button
                    type="button"
                    onClick={loadOfficeOrders}
                    className="px-3 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm shrink-0"
                  >
                    بحث
                  </button>
                </div>
                {officeOrdersFetching ? (
                  <p className="text-slate-400">جاري التحميل...</p>
                ) : officeOrders.length === 0 ? (
                  <p className="text-slate-500">لا توجد طلبات</p>
                ) : (
                  <div className="space-y-2">
                    {paginatedOfficeOrders.map((r) => (
                      (() => {
                        const amounts = getOfficeFinanceDisplayAmounts(r)
                        const serviceDateLabel = getOfficeServiceDate(r)
                        const units = normalizeOfficeServiceCount(parseOfficeExtraPayload(r).service_count)
                        return (
                      <div
                        key={`${r.module_key}-${r.request_id}`}
                        onClick={() => openOfficeOrderDetails(r)}
                        onDoubleClick={() => openOfficeOrderInForm(r)}
                        title="انقر مرتين لفتح الطلب للتعديل"
                        className={`p-3 rounded-xl cursor-pointer transition-all ${
                          selectedOfficeOrder?.request_id === r.request_id ? 'bg-cyan-500/20 border border-cyan-500/40' : 'bg-slate-700/30 hover:bg-slate-700/50 border border-transparent'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="font-medium text-white">{r.customer_name || 'بدون اسم'}</span>
                          <span className="text-cyan-300 text-xs font-bold">
                            {r.title || 'خدمات مكتبية'}
                            {units > 1 && (
                              <span className="mr-1 px-1.5 py-0.5 rounded bg-amber-500/25 text-amber-200 border border-amber-400/40">({units})</span>
                            )}
                          </span>
                        </div>
                        <p className="text-xs text-slate-400 mt-1">{r.customer_phone || r.customer_national_id || ''}</p>
                        <p className="text-xs text-slate-400 mt-1">تاريخ الخدمة: <span className="text-slate-200">{serviceDateLabel || '-'}</span></p>
                        <div className="grid grid-cols-3 gap-2 mt-2 text-xs">
                          <span className="text-slate-400">السعر: <span className="text-white">{formatMoneyDisplay(amounts.price)}</span></span>
                          <span className="text-slate-400">المدفوع: <span className="text-emerald-400">{formatMoneyDisplay(amounts.paid)}</span></span>
                          <span className="text-slate-400">المتبقي: <span className="text-amber-400">{formatMoneyDisplay(amounts.remaining)}</span></span>
                        </div>
                      </div>
                        )
                      })()
                    ))}
                    {officeOrders.length > OFFICE_ORDERS_PAGE_SIZE && (
                      <div className="flex items-center justify-between gap-2 pt-3 mt-3 border-t border-white/10">
                        <button
                          type="button"
                          onClick={() => setOfficeOrdersPage((p) => Math.max(1, p - 1))}
                          disabled={officeOrdersPage <= 1}
                          className="px-3 py-1.5 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 text-slate-200 text-xs disabled:opacity-40"
                        >
                          السابق
                        </button>
                        <span className="text-slate-400 text-xs">
                          صفحة {Math.min(Math.max(1, officeOrdersPage), officeOrdersTotalPages)} من {officeOrdersTotalPages} — إجمالي {officeOrders.length}
                        </span>
                        <button
                          type="button"
                          onClick={() => setOfficeOrdersPage((p) => Math.min(officeOrdersTotalPages, p + 1))}
                          disabled={officeOrdersPage >= officeOrdersTotalPages}
                          className="px-3 py-1.5 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 text-slate-200 text-xs disabled:opacity-40"
                        >
                          التالي
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="rounded-xl bg-slate-900/40 border border-white/10 p-4">
                {!selectedOfficeOrder ? (
                  <p className="text-slate-500">اختر طلب من القائمة لعرض التفاصيل.</p>
                ) : (
                  <div className="space-y-3">
                    {(() => {
                      const detailsRow = officeOrderDetails || selectedOfficeOrder || {}
                      const amounts = getOfficeFinanceDisplayAmounts(detailsRow)
                      const serviceDateLabel = getOfficeServiceDate(detailsRow)
                      return (
                    <div className="rounded-xl bg-slate-800/50 border border-white/10 p-4">
                      <h4 className="font-bold text-white mb-1">{officeOrderDetails?.customer_name || selectedOfficeOrder.customer_name || 'بدون اسم'}</h4>
                      <p className="text-slate-400 text-sm">{officeOrderDetails?.title || selectedOfficeOrder.title || '-'}</p>
                      <div className="flex flex-wrap gap-2 mt-3">
                        <button
                          type="button"
                          onClick={() => openOfficeOrderInForm(selectedOfficeOrder)}
                          className="px-3 py-1.5 rounded-lg bg-cyan-600/60 hover:bg-cyan-600 text-cyan-100 text-xs font-medium"
                        >
                          فتح للتعديل
                        </button>
                        <WhatsAppSendButton
                          phone={officeOrderDetails?.customer_phone || selectedOfficeOrder.customer_phone}
                          filename="office-invoice.pdf"
                          label="واتساب الفاتورة"
                          className="px-3 py-1.5 rounded-lg bg-green-600 hover:bg-green-500 text-white text-xs font-medium disabled:opacity-50"
                          getHtml={() => buildOfficeInvoiceHtml({
                            ...(officeOrderDetails || selectedOfficeOrder),
                            price: amounts.price,
                            paid: amounts.paid,
                            remaining: amounts.remaining,
                            service_date: serviceDateLabel,
                            service_count: normalizeOfficeServiceCount(parseOfficeExtraPayload(officeOrderDetails || selectedOfficeOrder).service_count),
                          })}
                          onResult={(result) => { if (!result?.ok) setError(result?.error || 'تعذر تجهيز واتساب'); else setSuccess('الفاتورة اتجهزت في واتساب. الإرسال يدوي.') }}
                        />
                        <button
                          type="button"
                          onClick={() => handleDeleteOfficeOrder(selectedOfficeOrder)}
                          className="px-3 py-1.5 rounded-lg bg-red-600/60 hover:bg-red-600 text-red-100 text-xs font-medium"
                        >
                          حذف الطلب
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-2 mt-3 text-sm">
                        <span className="text-slate-400">تاريخ الخدمة:</span>
                        <span className="text-white">{serviceDateLabel || '-'}</span>
                        <span className="text-slate-400">السعر:</span>
                        <span className="text-white">{formatMoneyDisplay(amounts.price)}</span>
                        <span className="text-slate-400">المدفوع:</span>
                        <span className="text-emerald-400">{formatMoneyDisplay(amounts.paid)}</span>
                        <span className="text-slate-400">المتبقي:</span>
                        <span className="text-amber-400">{formatMoneyDisplay(amounts.remaining)}</span>
                        <span className="text-slate-400">فلوس العميل المتبقية عندنا:</span>
                        <span className="text-cyan-400">{formatMoneyDisplay(Number(officeOrderDetails?.client_money_remaining_with_us ?? officeOrderTx?.totals?.client_money_remaining_with_us ?? 0))}</span>
                      </div>
                    </div>
                      )
                    })()}

                    <div className="rounded-xl bg-slate-800/50 border border-white/10 p-4">
                      <h5 className="text-sm font-bold text-slate-200 mb-2">المدفوعات</h5>
                      {officeOrderTx?.payments?.length ? (
                        <div className="space-y-2">
                          {officeOrderTx.payments.map((p) => (
                            <div key={p.id} className="p-2 rounded-lg bg-slate-700/40 border border-slate-600/40 text-sm text-slate-200 flex items-center justify-between">
                              <span>{formatMoneyDisplay(Number(p.amount || 0))}</span>
                              <span className="text-xs text-slate-400">{localDate(p.payment_date)} — {p.method || ''}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-slate-500 text-sm">لا توجد مدفوعات</p>
                      )}
                    </div>

                    <div className="rounded-xl bg-slate-800/50 border border-white/10 p-4">
                      <h5 className="text-sm font-bold text-slate-200 mb-2">المصروفات</h5>
                      {officeOrderTx?.expenses?.length ? (
                        <div className="space-y-2">
                          {officeOrderTx.expenses.map((x) => (
                            <div key={x.id} className="p-2 rounded-lg bg-slate-700/40 border border-slate-600/40 text-sm text-slate-200 flex items-center justify-between">
                              <span>{formatMoneyDisplay(Number(x.amount || 0))}</span>
                              <span className="text-xs text-slate-400">{x.expense_item || ''} {x.expense_date ? `— ${x.expense_date}` : ''}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-slate-500 text-sm">لا توجد مصروفات</p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        message={confirmMessage}
        onConfirm={() => { setConfirmOpen(false); if (confirmAction) confirmAction() }}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  )
}

export default CustomersList
