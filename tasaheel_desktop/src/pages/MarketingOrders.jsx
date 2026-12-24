import { useState, useEffect, useMemo } from 'react'
import * as dataApi from '../api/dataApi'
import { ensureCustomerExists, ensureEstablishmentExists } from '../utils/ensureCustomerAndEstablishment'
import AutoCompleteInput from '../components/AutoCompleteInput'
import LogoImg from '../components/LogoImg'
import ConfirmDialog from '../components/ConfirmDialog'
import BranchFilter from '../components/BranchFilter'
import { useFlashSuccess } from '../contexts/ToastContext'
import NeighborhoodSelect from '../components/NeighborhoodSelect'
import { triggerPrint } from '../utils/print'
import {
  migrateLegacyNotes,
  mergeDraftIntoStoredNotes,
  removeNoteFromObject,
  getNoteAuthorFromWindow,
} from '../utils/timestampedNotes'
import TimestampedNotesBlock from '../components/TimestampedNotesBlock'
import MonthlyTargetProgress from '../components/MonthlyTargetProgress'
import OrderClassSelect from '../components/OrderClassSelect'
import MarketingRecordsSidebarFilters from '../components/MarketingRecordsSidebarFilters'
import WhatsAppSendButton from '../components/WhatsAppSendButton'
import ReceiptNumberField from '../components/ReceiptNumberField'
import { validateReceiptNumber } from '../utils/receiptNumber'
import { filterMarketingOrderRecords, getRecordOrderClass, normalizeOrderClass } from '../utils/orderClass'
import FormattedNumberInput from '../components/FormattedNumberInput'
import {
  applyMoneyFieldChange,
  formatMoneyDisplay,
  formatMoneyFieldsInObject,
  formatMoneyInputValue,
  parseFormattedNumber,
  sanitizeFormattedDecimalInput,
} from '../utils/numberFormat'

const getTodayDate = () => new Date().toISOString().split('T')[0]

const buildMapsUrl = (address) => {
  const trimmed = (address || '').trim()
  if (!trimmed) return null
  // لو المستخدم كتب لينك جاهز (http/https) نستخدمه كما هو
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(trimmed)}`
}

const parseMoney = parseFormattedNumber

/** تم اعتماد العمولة من الماليات (المتبقي على الصافي = صفر) */
const isCommissionFinanceApproved = (r) => {
  if (!r?.id) return false
  const gross = Number(r.price || 0)
  const exp = Math.max(0, Number(r.service_expenses || 0))
  const net =
    r.net_amount != null && r.net_amount !== ''
      ? Number(r.net_amount)
      : Math.max(0, Math.round((gross - exp) * 100) / 100)
  const paid = Number(r.paid_amount || 0)
  return net > 0 && paid >= net - 0.001
}

const newPendingTreasuryId = () =>
  typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `pt-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`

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
  requested_amount: '',
  commission: '',
  order_status: '',
  client_role: '',
  registration_date: '',
  tasaheel: false,
  notes: '',
  notes_log: [],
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

const ORDER_TYPE_PHARMACY = { id: 'pharmacy_rent_buy_sell', name: 'بيع / ايجار / استثمار' }

const FACILITY_TYPES = ['صيدلية', 'مخزن', 'مستشفي', 'عيادة']
const REQUEST_TYPES = ['ايجار', 'بيع', 'استثمار']

const initialHospitalData = {
  owner_name: '',
  address: '',
  license_number: '',
  area: '',
  phone: '',
  has_operations: false,
  has_care_pharmacy: false,
  requested_amount: '',
}

const initialClinicData = {
  owner_name: '',
  address: '',
  license_number: '',
  area: '',
  specialty: '',
  phone: '',
  rooms_count: '',
  requested_amount: '',
}

const getRecordTypeLabel = (r) => {
  const od = r?.order_data || {}
  const mainType = od.main_type || r?.order_type || ''
  if (mainType === 'tashteebat') return 'تشطيبات'
    if (mainType === 'pharmacy_rent_buy_sell' || od.facility_type || od.request_type) {
    const ft = od.facility_type || ''
    const rt = od.request_type || ''
    if (ft === 'مستشفي') return rt ? `مستشفي — ${rt}` : 'مستشفي'
    if (ft === 'عيادة') return rt ? `عيادة — ${rt}` : 'عيادة'
    if (ft && rt) return `${ft} — ${rt}`
    if (ft) return ft
    if (rt) return rt
    return 'بيع / ايجار / استثمار'
  }
  return 'تسويق طلبات'
}

const initialRentBuySellData = {
  // مشترك
  pharmacy_area_required: '',
  area_crowded: false,
  area_clinics: false,
  area_near_brands: false,
  strengths: '',
  required_area: '',
  main_or_branch_street: '',
  avg_daily_sales: '',
  floors_count: '',
  required_facade_width: '',
  area_level: '',
  rent_buy_sell_notes: '',
  // ايجار فقط
  pharmacy_finishing: '',
  monthly_rent_required: '',
  rental_period_required: '',
  deposit_for_payment: '',
  // شراء/بيع فقط
  shop_finishing: '',
  shop_possession: '',
  amount_available_purchase: '',
  down_payment_available: '',
  rent_after_purchase: false,
  rent_after_purchase_notes: '',
  accept_rented_pharmacy: false,
  accept_rented_pharmacy_notes: '',
  payment_system: '',
  installment_years: '',
}

const initialWarehousePurchaseData = {
  warehouse_area_required: '',
  shop_possession: '',
  required_area: '',
  warehouse_finishing: '',
  main_or_branch_street: '',
  avg_daily_sales: '',
  street_width: '',
  floors_count: '',
  required_facade_width: '',
  rent_after_purchase: false,
  rent_after_purchase_notes: '',
  accept_rented_warehouse: false,
  accept_rented_warehouse_notes: '',
  amount_available_purchase: '',
  down_payment_available: '',
  payment_system: '',
  installment_years: '',
  warehouse_notes: '',
}

const initialWarehouseRentData = {
  warehouse_rent_area: '',
  main_or_branch_street: '',
  required_area: '',
  warehouse_finishing: '',
  monthly_rent_required: '',
  avg_daily_sales: '',
  street_width: '',
  floors_count: '',
  required_facade_width: '',
  rental_period_required: '',
  deposit_for_payment: '',
  warehouse_rent_notes: '',
}

const MarketingOrders = () => {
  const [selectedOrderType] = useState(ORDER_TYPE_PHARMACY)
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
  const [clientNotesDraft, setClientNotesDraft] = useState('')

  // ايجار/شراء/بيع صيدليات
  const [facilityType, setFacilityType] = useState('') // صيدلية | مخزن | مستشفي | عيادة
  const [requestType, setRequestType] = useState('') // ايجار | بيع | استثمار
  const [hospitalData, setHospitalData] = useState(initialHospitalData)
  const [clinicData, setClinicData] = useState(initialClinicData)
  const [rentBuySellData, setRentBuySellData] = useState(initialRentBuySellData)
  const [warehousePurchaseData, setWarehousePurchaseData] = useState(initialWarehousePurchaseData)
  const [warehouseRentData, setWarehouseRentData] = useState(initialWarehouseRentData)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [confirmMessage, setConfirmMessage] = useState('')
  const [confirmAction, setConfirmAction] = useState(null)
  const [sortOrder, setSortOrder] = useState('newest_first') // newest_first | oldest_first
  const [orderClass, setOrderClass] = useState('')
  const [classFilter, setClassFilter] = useState('')
  const [facilityFilter, setFacilityFilter] = useState('')
  const [requestTypeFilter, setRequestTypeFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')

  const isTashteebatRecord = (r) => {
    const od = r?.order_data || {}
    return (od.main_type || r?.order_type || '') === 'tashteebat'
  }

  const sortedRecords = useMemo(() => {
    const list = filterMarketingOrderRecords(
      savedRecords.filter((r) => !isTashteebatRecord(r)),
      { classFilter, facilityFilter, requestTypeFilter, statusFilter },
    )
    const dateKey = (r) => (r.updated_at || r.created_at || '').toString()
    const sorted = [...list].sort((a, b) => dateKey(b).localeCompare(dateKey(a)))
    return sortOrder === 'oldest_first' ? sorted.reverse() : sorted
  }, [savedRecords, sortOrder, classFilter, facilityFilter, requestTypeFilter, statusFilter])

  const commissionApproved = isCommissionFinanceApproved(selectedRecord)
  const commissionRejectedReason =
    typeof selectedRecord?.client_data === 'object' && selectedRecord?.client_data?.commission_rejected_reason
      ? String(selectedRecord.client_data.commission_rejected_reason)
      : ''

  const showConfirm = (message, action) => {
    setConfirmMessage(message)
    setConfirmAction(() => action)
    setConfirmOpen(true)
  }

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
      const approved = isCommissionFinanceApproved(selectedRecord)
      const legacyPrice = Number(selectedRecord.price) > 0 ? String(selectedRecord.price) : ''
      const commissionFromCd = approved
        ? formatMoneyInputValue(legacyPrice)
        : cd.commission != null && String(cd.commission).trim() !== ''
          ? formatMoneyInputValue(cd.commission)
          : formatMoneyInputValue(legacyPrice)
      const svcExpRaw =
        selectedRecord.service_expenses != null && selectedRecord.service_expenses !== ''
          ? formatMoneyInputValue(String(selectedRecord.service_expenses))
          : cd.service_expenses != null && String(cd.service_expenses).trim() !== ''
            ? formatMoneyInputValue(String(cd.service_expenses))
            : ''
      const merged = migrateLegacyNotes(
        formatMoneyFieldsInObject({ ...initialClientData, ...cd, commission: commissionFromCd, service_expenses: svcExpRaw }),
        'notes',
        'notes_log',
        selectedRecord.updated_at || selectedRecord.created_at
      )
      setClientData({
        ...merged,
        registration_date: cd.registration_date || (selectedRecord.created_at ? String(selectedRecord.created_at).split('T')[0] : ''),
      })
      setClientNotesDraft('')
      setEstablishmentData({ ...initialEstablishmentData, ...(selectedRecord.establishment_data || {}) })
      const od = selectedRecord.order_data || {}
      const mainType = od.main_type || selectedRecord.order_type || ''
      if (mainType !== 'tashteebat') {
        const rt = od.request_type || ''
        const mappedRt = rt === 'شراء' ? 'بيع' : rt
        setOrderClass(normalizeOrderClass(od.order_class || od.class))
        if (od.facility_type === 'مستشفي' || mappedRt === 'مستشفي') {
          setFacilityType('مستشفي')
          setRequestType(REQUEST_TYPES.includes(mappedRt) ? mappedRt : '')
          setHospitalData((p) => formatMoneyFieldsInObject({ ...initialHospitalData, ...od }))
        } else if (od.facility_type === 'عيادة') {
          setFacilityType('عيادة')
          setRequestType(REQUEST_TYPES.includes(mappedRt) ? mappedRt : '')
          setClinicData((p) => formatMoneyFieldsInObject({ ...initialClinicData, ...od }))
        } else if (od.facility_type === 'مخزن') {
          setFacilityType('مخزن')
          setRequestType(REQUEST_TYPES.includes(mappedRt) ? mappedRt : '')
          if (mappedRt === 'ايجار') setWarehouseRentData((p) => formatMoneyFieldsInObject({ ...p, ...od }))
          else if (mappedRt === 'بيع' || mappedRt === 'شراء') setWarehousePurchaseData((p) => formatMoneyFieldsInObject({ ...p, ...od }))
          else setRentBuySellData((p) => formatMoneyFieldsInObject({ ...p, ...od }))
        } else {
          setFacilityType('صيدلية')
          setRequestType(REQUEST_TYPES.includes(mappedRt) ? mappedRt : '')
          setRentBuySellData((p) => formatMoneyFieldsInObject({ ...p, ...od }))
        }
      }
    }
  }, [selectedRecord])

  const clearForm = () => {
    setSelectedRecord(null)
    setFacilityType('')
    setRequestType('')
    setHospitalData(initialHospitalData)
    setClinicData(initialClinicData)
    setClientData(initialClientData)
    setEstablishmentData(initialEstablishmentData)
    setClientNotesDraft('')
    setOrderClass('')
    setError('')
    setSuccess('')
  }

  const handleRentBuySellChange = (e) => {
    const { name, value, type, checked } = e.target
    setRentBuySellData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : applyMoneyFieldChange(name, value),
    }))
  }

  const handleWarehousePurchaseChange = (e) => {
    const { name, value, type, checked } = e.target
    setWarehousePurchaseData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : applyMoneyFieldChange(name, value),
    }))
  }

  const handleWarehouseRentChange = (e) => {
    const { name, value, type, checked } = e.target
    setWarehouseRentData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : applyMoneyFieldChange(name, value),
    }))
  }

  const handleHospitalChange = (e) => {
    const { name, value, type, checked } = e.target
    setHospitalData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : applyMoneyFieldChange(name, value),
    }))
  }

  const handleClinicChange = (e) => {
    const { name, value } = e.target
    setClinicData((prev) => ({ ...prev, [name]: applyMoneyFieldChange(name, value) }))
  }

  const handleClientChange = (e) => {
    const { name, value, type, checked } = e.target
    setClientData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : applyMoneyFieldChange(name, value),
    }))
  }

  const handleEstablishmentChange = (e) => {
    const { name, value, type, checked } = e.target
    setEstablishmentData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }))
  }

  const getMarketingOrderSyncTitle = () => {
    const od = selectedRecord?.order_data || {}
    if ((od.main_type || '') === 'tashteebat') return 'طلبات (تشطيبات)'
    const ft = facilityType || od.facility_type || ''
    const rt = requestType || od.request_type || ''
    if (ft && rt) return `طلبات (${ft}، ${rt})`
    if (ft) return `طلبات (${ft})`
    if (rt) return `طلبات (${rt})`
    return 'طلبات'
  }

  const handleClientNoteRemove = async (noteId) => {
    const next = removeNoteFromObject(clientData, 'notes', 'notes_log', noteId)
    setClientData(next)
    if (!selectedRecord?.id) return
    setLoading(true)
    setError('')
    setSuccess('')
    try {
      const res = await dataApi.updateMarketingOrder(selectedRecord.id, { client_data: next })
      if (res?.success !== false) {
        setSuccess('تم حذف الملاحظة')
        fetchSavedRecords(recordsSearch)
      } else {
        setError(res?.error || 'فشل حفظ حذف الملاحظة')
      }
    } catch (err) {
      setError(err?.message || 'فشل حفظ حذف الملاحظة')
    } finally {
      setLoading(false)
    }
  }

  const handleRegister = async (e) => {
    e.preventDefault()
    setError('')
    setSuccess('')
    const receiptErr = validateReceiptNumber(clientData.receipt_number)
    if (receiptErr) { setError(receiptErr); return }
    setLoading(true)
    try {
      const author = getNoteAuthorFromWindow()
      const workingClient = mergeDraftIntoStoredNotes(clientData, 'notes', 'notes_log', clientNotesDraft, { by: author })
      const od = selectedRecord?.order_data || {}
      const isWhRent = facilityType === 'مخزن' && requestType === 'ايجار'
      const isWhPurchase = facilityType === 'مخزن' && (requestType === 'بيع' || requestType === 'استثمار')
      const isHospital = facilityType === 'مستشفي'
      const isClinic = facilityType === 'عيادة'
      const extraData = isHospital ? hospitalData : isClinic ? clinicData : isWhRent ? warehouseRentData : isWhPurchase ? warehousePurchaseData : rentBuySellData
      const orderData = formatMoneyFieldsInObject({
            main_type: 'pharmacy_rent_buy_sell',
            facility_type: facilityType,
            request_type: requestType,
            order_class: orderClass,
            ...extraData,
          })
      const orderType = facilityType || 'pharmacy_rent_buy_sell'
      const commissionVal = parseMoney(workingClient.commission)
      const approvedFin = isCommissionFinanceApproved(selectedRecord)
      const clientWithReg = formatMoneyFieldsInObject({
        ...workingClient,
        commission: formatMoneyInputValue(workingClient.commission),
        service_expenses: formatMoneyInputValue(workingClient.service_expenses),
        requested_amount: formatMoneyInputValue(workingClient.requested_amount),
        registration_date: workingClient.registration_date || (!selectedRecord?.id ? getTodayDate() : ''),
      })
      if (commissionVal > 0 && !approvedFin) {
        clientWithReg.commission_pending = true
        delete clientWithReg.commission_rejected_reason
      } else {
        delete clientWithReg.commission_pending
      }
      let priceRow = 0
      let paidRow = 0
      if (commissionVal > 0) {
        if (approvedFin) {
          priceRow = Math.round(Number(selectedRecord.price || 0) * 100) / 100
          paidRow = Math.round(Number(selectedRecord.paid_amount || 0) * 100) / 100
        }
      } else if (approvedFin) {
        paidRow = Math.round(Number(selectedRecord.paid_amount || 0) * 100) / 100
        priceRow = Math.round(Number(selectedRecord.price || 0) * 100) / 100
      }
      const svcExp = parseMoney(workingClient.service_expenses)
      const netForFinance = Math.max(0, Math.round((priceRow - svcExp) * 100) / 100)
      const payload = {
        id: selectedRecord?.id,
        order_type: orderType,
        client_data: clientWithReg,
        establishment_data: establishmentData,
        order_data: orderData,
        price: priceRow,
        service_expenses: svcExp,
        paid_amount: paidRow,
      }
      // تسجيل العميل والمنشأة تلقائياً في قوائم العملاء والمنشآت
      if ((clientWithReg.client_name || '').trim()) {
        await ensureCustomerExists({
          name: clientWithReg.client_name,
          phone: clientWithReg.client_phone,
          address: clientWithReg.client_address,
          nationalId: clientWithReg.national_id,
          email: clientWithReg.client_email,
          job: clientWithReg.client_job,
          clientClassification: clientWithReg.client_role,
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
          establishmentType: facilityType || 'صيدلية',
          branchFilter,
        })
      }
      const syncTitle = getMarketingOrderSyncTitle()
      if (selectedRecord?.id) {
        const res = await dataApi.updateMarketingOrder(selectedRecord.id, payload)
        if (res?.success) {
          const reqId = selectedRecord.id
          if (commissionVal > 0 && !approvedFin) {
            const pend = await dataApi.createPendingTreasuryRequest({
              id: newPendingTreasuryId(),
              type: 'deposit',
              amount: commissionVal,
              category: 'عمولة طلب تسويق',
              payment_method: 'cash',
              transaction_date: new Date().toISOString().slice(0, 10),
              notes: `${syncTitle} — ${(clientWithReg.client_name || '').trim() || reqId}`.trim(),
              from_page: 'marketing_orders',
              linked_module_key: 'marketing_order',
              linked_request_id: reqId,
            })
            if (pend?.success === false) {
              setError(pend?.error || 'تم حفظ الطلب لكن فشل إرسال طلب العمولة للماليات')
            } else {
              setSuccess('تم التحديث وإرسال طلب العمولة للماليات للموافقة')
            }
          } else if (approvedFin || commissionVal === 0) {
            const fin = await dataApi.syncFinanceRequestRecord({
              moduleKey: 'marketing_order',
              requestId: reqId,
              title: syncTitle,
              payload: { ...payload, price: netForFinance, paid_amount: paidRow },
            })
            if (fin?.success === false) {
              setError(fin?.error || 'تم الحفظ لكن فشل تحديث الماليات')
            } else {
              setSuccess('تم تحديث البيانات بنجاح')
            }
          }
          setClientData(clientWithReg)
          setClientNotesDraft('')
          fetchSavedRecords(recordsSearch)
        } else {
          setError(res?.error || 'فشل في التحديث')
        }
      } else {
        const res = await dataApi.createMarketingOrder(payload)
        if (res?.success) {
          const reqId = res.id
          if (commissionVal > 0) {
            const pend = await dataApi.createPendingTreasuryRequest({
              id: newPendingTreasuryId(),
              type: 'deposit',
              amount: commissionVal,
              category: 'عمولة طلب تسويق',
              payment_method: 'cash',
              transaction_date: new Date().toISOString().slice(0, 10),
              notes: `${syncTitle} — ${(clientWithReg.client_name || '').trim() || reqId}`.trim(),
              from_page: 'marketing_orders',
              linked_module_key: 'marketing_order',
              linked_request_id: reqId,
            })
            if (pend?.success === false) {
              setError(pend?.error || 'تم حفظ الطلب لكن فشل إرسال طلب العمولة للماليات')
            } else {
              setSuccess('تم الحفظ وإرسال طلب العمولة للماليات للموافقة')
            }
          } else {
            const fin = await dataApi.syncFinanceRequestRecord({
              moduleKey: 'marketing_order',
              requestId: reqId,
              title: syncTitle,
              payload: { ...payload, price: 0, paid_amount: 0, service_expenses: svcExp },
            })
            if (fin?.success === false) {
              setError(fin?.error || 'تم الحفظ لكن فشل ربط الماليات')
            } else {
              setSuccess('تم الحفظ بنجاح')
            }
          }
          setClientData(clientWithReg)
          setClientNotesDraft('')
          setSelectedRecord({ id: reqId })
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
      <div className="print-hide bg-blue-900/80 border-b border-white/10 py-5 px-6">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <LogoImg className="h-16 w-auto object-contain shrink-0" alt="تساهيل" />
            <div>
              <h1 className="text-2xl font-bold text-white">تساهيل تسويق الطلبات</h1>
              <p className="text-slate-400 text-sm">بيع / ايجار / استثمار</p>
            </div>
          </div>
          <div className="shrink-0 hidden sm:flex">
            <LogoImg className="h-16 w-auto object-contain" alt="تساهيل" />
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-6 py-8">
        <MonthlyTargetProgress sectionKey="orders" />
        {selectedRecord?.id ? (
          <div className="print-hide mb-4 flex justify-end">
            <button
              type="button"
              onClick={handlePrintCurrentView}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium"
            >
              طباعة A4
            </button>
            <WhatsAppSendButton
              phone={clientData.client_phone}
              filename="marketing-order.pdf"
              label="واتساب ملف الطلب"
              className="mr-2 px-4 py-2 rounded-xl bg-green-600 hover:bg-green-500 text-white text-sm font-medium disabled:opacity-50"
              printSelector=".print-main"
            />
          </div>
        ) : null}
        {/* بيع / ايجار / استثمار */}
        <div className="print-main grid grid-cols-1 lg:grid-cols-4 gap-6">
          <div className="print-hide lg:col-span-1 space-y-4">
            <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-4 overflow-hidden">
              <h3 className="text-sm font-bold text-slate-300 mb-2">السجلات المحفوظة</h3>
              <div className="mb-2"><BranchFilter value={branchFilter} onChange={setBranchFilter} /></div>
              <p className="text-slate-500 text-xs mb-2">ابحث بالاسم، التليفون، الرقم القومي، أو اسم المنشأة</p>
              <div className="flex gap-2 mb-2 min-w-0 overflow-hidden">
                <input type="text" value={recordsSearch} onChange={(e) => setRecordsSearch(e.target.value)} placeholder="بحث..." className="flex-1 min-w-0 w-0 px-3 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500 text-sm focus:outline-none focus:border-cyan-500" />
                <button type="button" onClick={handleRecordsSearch} className="px-3 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm shrink-0">بحث</button>
                <button type="button" onClick={() => fetchSavedRecords('')} className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm shrink-0">عرض الكل</button>
              </div>
              <MarketingRecordsSidebarFilters
                variant="orders"
                classFilter={classFilter}
                onClassFilterChange={setClassFilter}
                facilityFilter={facilityFilter}
                onFacilityFilterChange={setFacilityFilter}
                requestTypeFilter={requestTypeFilter}
                onRequestTypeFilterChange={setRequestTypeFilter}
                statusFilter={statusFilter}
                onStatusFilterChange={setStatusFilter}
                onClear={() => {
                  setClassFilter('')
                  setFacilityFilter('')
                  setRequestTypeFilter('')
                  setStatusFilter('')
                }}
              />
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
                      <span className="text-white font-medium">{r.client_data?.client_name || r.establishment_data?.establishment_name || r.id?.slice(0, 8)}</span>
                      <span className="text-cyan-400/90 text-xs mr-1"> — {getRecordTypeLabel(r)}</span>
                      {getRecordOrderClass(r) ? (
                        <span className="text-amber-300/90 text-xs mr-1"> · Class {getRecordOrderClass(r)}</span>
                      ) : null}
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
                {/* بيانات الطلب - أولاً */}
                <div className="space-y-6 border-t border-slate-600/50 pt-6">
                  <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">بيانات الطلب</h3>
                <div className="space-y-6">
                  {/* ١. نوع المنشأة */}
                  <div>
                    <label className="block text-sm font-medium text-slate-400 mb-1">نوع المنشأة</label>
                    <select value={facilityType} onChange={(e) => { setFacilityType(e.target.value); setRequestType('') }} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white">
                      <option value="">-- اختر نوع المنشأة --</option>
                      {FACILITY_TYPES.map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                  </div>
                  {/* ٢. نوع التعامل */}
                  {facilityType && (
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-1">نوع التعامل</label>
                      <select value={requestType} onChange={(e) => setRequestType(e.target.value)} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white">
                        <option value="">-- اختر --</option>
                        {REQUEST_TYPES.map((t) => (
                          <option key={t} value={t}>{t}</option>
                        ))}
                      </select>
                    </div>
                  )}
                  {facilityType && (
                    <OrderClassSelect value={orderClass} onChange={setOrderClass} />
                  )}
                  {!facilityType ? (
                    <div className="border-t border-slate-600/50 pt-6 py-8 text-center text-slate-500">اختر نوع المنشأة (صيدلية، مخزن، مستشفي، عيادة) لظهور بيانات الطلب</div>
                  ) : !requestType ? (
                    <div className="border-t border-slate-600/50 pt-6 py-8 text-center text-slate-500">اختر نوع التعامل (ايجار، بيع، استثمار) لظهور بيانات الطلب</div>
                  ) : facilityType === 'مستشفي' ? (
                    /* بيانات مستشفي */
                    <div className="border-t border-slate-600/50 pt-6 space-y-4">
                      <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">بيانات مستشفي</h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div><label className="block text-sm font-medium text-slate-400 mb-1">اسم صاحب المستشفي</label><input name="owner_name" value={hospitalData.owner_name} onChange={handleHospitalChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">العنوان</label>
                          <input name="address" value={hospitalData.address} onChange={handleHospitalChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          {buildMapsUrl(hospitalData.address) && (
                            <div className="mt-1">
                              <a
                                href={buildMapsUrl(hospitalData.address)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs text-cyan-400 hover:text-cyan-300 underline"
                              >
                                فتح على خرائط جوجل
                              </a>
                            </div>
                          )}
                        </div>
                        <div><label className="block text-sm font-medium text-slate-400 mb-1">رقم الترخيص<span className="text-red-500 text-xs mr-0.5">*</span></label><input name="license_number" value={hospitalData.license_number} onChange={handleHospitalChange} required className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                        <div><label className="block text-sm font-medium text-slate-400 mb-1">المساحة</label><input name="area" value={hospitalData.area} onChange={handleHospitalChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                        <div><label className="block text-sm font-medium text-slate-400 mb-1">رقم التليفون<span className="text-red-500 text-xs mr-0.5">*</span></label><input name="phone" value={hospitalData.phone} onChange={handleHospitalChange} required className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                        <FormattedNumberInput label="المبلغ المطلوب" name="requested_amount" value={hospitalData.requested_amount} onChange={handleHospitalChange} placeholder="رقم فقط — لا يظهر في الماليات" />
                        <div className="md:col-span-2 flex flex-wrap gap-4">
                          <label className="flex items-center gap-2 text-slate-400">
                            <input name="has_operations" type="checkbox" checked={hospitalData.has_operations} onChange={handleHospitalChange} className="rounded" />
                            عمليات
                          </label>
                          <label className="flex items-center gap-2 text-slate-400">
                            <input name="has_care_pharmacy" type="checkbox" checked={hospitalData.has_care_pharmacy} onChange={handleHospitalChange} className="rounded" />
                            رعاية وصيدلية
                          </label>
                        </div>
                      </div>
                    </div>
                  ) : facilityType === 'عيادة' ? (
                    /* بيانات عيادة */
                    <div className="border-t border-slate-600/50 pt-6 space-y-4">
                      <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">بيانات عيادة</h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div><label className="block text-sm font-medium text-slate-400 mb-1">اسم صاحب العيادة</label><input name="owner_name" value={clinicData.owner_name} onChange={handleClinicChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">العنوان</label>
                          <input name="address" value={clinicData.address} onChange={handleClinicChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          {buildMapsUrl(clinicData.address) && (
                            <div className="mt-1">
                              <a
                                href={buildMapsUrl(clinicData.address)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs text-cyan-400 hover:text-cyan-300 underline"
                              >
                                فتح على خرائط جوجل
                              </a>
                            </div>
                          )}
                        </div>
                        <div><label className="block text-sm font-medium text-slate-400 mb-1">رقم الترخيص</label><input name="license_number" value={clinicData.license_number} onChange={handleClinicChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                        <div><label className="block text-sm font-medium text-slate-400 mb-1">المساحة</label><input name="area" value={clinicData.area} onChange={handleClinicChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                        <div><label className="block text-sm font-medium text-slate-400 mb-1">التخصص</label><input name="specialty" value={clinicData.specialty} onChange={handleClinicChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="مثال: باطنة، أطفال" /></div>
                        <div><label className="block text-sm font-medium text-slate-400 mb-1">رقم التليفون</label><input name="phone" value={clinicData.phone} onChange={handleClinicChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                        <div><label className="block text-sm font-medium text-slate-400 mb-1">عدد الغرف</label><input name="rooms_count" value={clinicData.rooms_count} onChange={handleClinicChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                        <FormattedNumberInput label="المبلغ المطلوب" name="requested_amount" value={clinicData.requested_amount} onChange={handleClinicChange} placeholder="رقم فقط — لا يظهر في الماليات" />
                      </div>
                    </div>
                  ) : (() => {
                    const isWhRent = facilityType === 'مخزن' && requestType === 'ايجار'
                    const isWhPurchase = facilityType === 'مخزن' && (requestType === 'بيع' || requestType === 'استثمار')
                    if (isWhRent) return (
                    /* بيانات ايجار مخزن */
                    <div className="border-t border-slate-600/50 pt-6 space-y-4">
                      <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">بيانات ايجار مخزن</h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-4">
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">المنطقة المطلوب بها المخزن</label><input name="warehouse_rent_area" value={warehouseRentData.warehouse_rent_area} onChange={handleWarehouseRentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">شارع رئيسي او فرعي ؟</label><input name="main_or_branch_street" value={warehouseRentData.main_or_branch_street} onChange={handleWarehouseRentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">المساحة المطلوبة</label><input name="required_area" value={warehouseRentData.required_area} onChange={handleWarehouseRentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">تشطيب المخزن</label><input name="warehouse_finishing" value={warehouseRentData.warehouse_finishing} onChange={handleWarehouseRentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">مبلغ الايجار الشهري المطلوب</label><input name="monthly_rent_required" value={warehouseRentData.monthly_rent_required} onChange={handleWarehouseRentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">متوسط مبيعات يومية</label><input name="avg_daily_sales" value={warehouseRentData.avg_daily_sales} onChange={handleWarehouseRentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">عرض الشارع</label><input name="street_width" value={warehouseRentData.street_width} onChange={handleWarehouseRentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">عدد الادوار</label><input name="floors_count" value={warehouseRentData.floors_count} onChange={handleWarehouseRentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">عرض الواجهة المطلوب</label><input name="required_facade_width" value={warehouseRentData.required_facade_width} onChange={handleWarehouseRentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                        </div>
                        <div className="space-y-4">
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">مدة الايجار المطلوبة</label><input name="rental_period_required" value={warehouseRentData.rental_period_required} onChange={handleWarehouseRentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">التامين المتوفر للدفع</label><input name="deposit_for_payment" value={warehouseRentData.deposit_for_payment} onChange={handleWarehouseRentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                        </div>
                      </div>
                      <div><label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات</label><textarea name="warehouse_rent_notes" value={warehouseRentData.warehouse_rent_notes} onChange={handleWarehouseRentChange} rows={3} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                    </div>
                    )
                    if (isWhPurchase) return (
                    /* بيانات شراء مخزن - سجل قديم */
                    <div className="border-t border-slate-600/50 pt-6 space-y-4">
                      <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">بيانات شراء مخزن</h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-4">
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">المنطقة المطلوب بها المخزن</label><input name="warehouse_area_required" value={warehousePurchaseData.warehouse_area_required} onChange={handleWarehousePurchaseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">حيازة المحل</label><input name="shop_possession" value={warehousePurchaseData.shop_possession} onChange={handleWarehousePurchaseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">المساحة المطلوبة</label><input name="required_area" value={warehousePurchaseData.required_area} onChange={handleWarehousePurchaseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">تشطيب المخزن</label><input name="warehouse_finishing" value={warehousePurchaseData.warehouse_finishing} onChange={handleWarehousePurchaseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">شارع رئيسي او فرعي ؟</label><input name="main_or_branch_street" value={warehousePurchaseData.main_or_branch_street} onChange={handleWarehousePurchaseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">متوسط مبيعات يومية</label><input name="avg_daily_sales" value={warehousePurchaseData.avg_daily_sales} onChange={handleWarehousePurchaseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">عرض الشارع</label><input name="street_width" value={warehousePurchaseData.street_width} onChange={handleWarehousePurchaseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">عدد الادوار</label><input name="floors_count" value={warehousePurchaseData.floors_count} onChange={handleWarehousePurchaseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">عرض الواجهة المطلوب</label><input name="required_facade_width" value={warehousePurchaseData.required_facade_width} onChange={handleWarehousePurchaseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                        </div>
                        <div className="space-y-4">
                          <div className="flex items-center gap-2 flex-wrap">
                            <input name="rent_after_purchase" type="checkbox" checked={warehousePurchaseData.rent_after_purchase} onChange={handleWarehousePurchaseChange} className="rounded" />
                            <label className="text-sm text-slate-400">ترغب في التاجير بعد الشراء ؟</label>
                            <input name="rent_after_purchase_notes" value={warehousePurchaseData.rent_after_purchase_notes} onChange={handleWarehousePurchaseChange} className="flex-1 min-w-[120px] px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white text-sm" placeholder="تفاصيل" />
                          </div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <input name="accept_rented_warehouse" type="checkbox" checked={warehousePurchaseData.accept_rented_warehouse} onChange={handleWarehousePurchaseChange} className="rounded" />
                            <label className="text-sm text-slate-400">قبول مخزن مؤجر ؟</label>
                            <input name="accept_rented_warehouse_notes" value={warehousePurchaseData.accept_rented_warehouse_notes} onChange={handleWarehousePurchaseChange} className="flex-1 min-w-[120px] px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white text-sm" placeholder="تفاصيل" />
                          </div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">المبلغ المتوفر للشراء</label><input name="amount_available_purchase" value={warehousePurchaseData.amount_available_purchase} onChange={handleWarehousePurchaseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">المقدم المتوفر</label><input name="down_payment_available" value={warehousePurchaseData.down_payment_available} onChange={handleWarehousePurchaseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">نظام الدفع</label><input name="payment_system" value={warehousePurchaseData.payment_system} onChange={handleWarehousePurchaseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">سنوات القسط</label><input name="installment_years" value={warehousePurchaseData.installment_years} onChange={handleWarehousePurchaseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات</label><textarea name="warehouse_notes" value={warehousePurchaseData.warehouse_notes} onChange={handleWarehousePurchaseChange} rows={3} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                        </div>
                      </div>
                    </div>
                    )
                    if (facilityType === 'صيدلية' && requestType === 'ايجار') return (
                    /* نموذج ايجار صيدلية */
                    <div className="border-t border-slate-600/50 pt-6 space-y-4">
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">المنطقة المطلوب بها الصيدلية</label>
                        <div className="flex flex-wrap gap-4 items-center">
                          <input name="pharmacy_area_required" value={rentBuySellData.pharmacy_area_required} onChange={handleRentBuySellChange} className="flex-1 min-w-[200px] px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          <div className="flex gap-6">
                            <label className="flex items-center gap-2 text-slate-400 text-sm"><input name="area_crowded" type="checkbox" checked={rentBuySellData.area_crowded} onChange={handleRentBuySellChange} className="rounded" />مزدحمة</label>
                            <label className="flex items-center gap-2 text-slate-400 text-sm"><input name="area_clinics" type="checkbox" checked={rentBuySellData.area_clinics} onChange={handleRentBuySellChange} className="rounded" />منطقة عيادات</label>
                            <label className="flex items-center gap-2 text-slate-400 text-sm"><input name="area_near_brands" type="checkbox" checked={rentBuySellData.area_near_brands} onChange={handleRentBuySellChange} className="rounded" />بجوار براندات</label>
                          </div>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-4">
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">مواطن القوة</label><input name="strengths" value={rentBuySellData.strengths} onChange={handleRentBuySellChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">المساحة المطلوبة</label><input name="required_area" value={rentBuySellData.required_area} onChange={handleRentBuySellChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">تشطيب الصيدلية</label><input name="pharmacy_finishing" value={rentBuySellData.pharmacy_finishing} onChange={handleRentBuySellChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">شارع رئيسي او فرعي ؟</label><input name="main_or_branch_street" value={rentBuySellData.main_or_branch_street} onChange={handleRentBuySellChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">مبلغ الايجار الشهري المطلوب</label><input name="monthly_rent_required" value={rentBuySellData.monthly_rent_required} onChange={handleRentBuySellChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">متوسط مبيعات يومية</label><input name="avg_daily_sales" value={rentBuySellData.avg_daily_sales} onChange={handleRentBuySellChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات</label><textarea name="rent_buy_sell_notes" value={rentBuySellData.rent_buy_sell_notes} onChange={handleRentBuySellChange} rows={3} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                        </div>
                        <div className="space-y-4">
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">عدد الادوار</label><input name="floors_count" value={rentBuySellData.floors_count} onChange={handleRentBuySellChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">عرض الواجهة المطلوب</label><input name="required_facade_width" value={rentBuySellData.required_facade_width} onChange={handleRentBuySellChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">مستوى المنطقة</label><input name="area_level" value={rentBuySellData.area_level} onChange={handleRentBuySellChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">مدة الايجار المطلوبة</label><input name="rental_period_required" value={rentBuySellData.rental_period_required} onChange={handleRentBuySellChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">التامين المتوفر للدفع</label><input name="deposit_for_payment" value={rentBuySellData.deposit_for_payment} onChange={handleRentBuySellChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                        </div>
                      </div>
                    </div>
                    )
                    if (facilityType === 'صيدلية' && (requestType === 'بيع' || requestType === 'استثمار')) return (
                    /* نموذج شراء / بيع صيدلية */
                    <div className="border-t border-slate-600/50 pt-6 space-y-4">
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">المنطقة المطلوب بها الصيدلية</label>
                        <div className="flex flex-wrap gap-4 items-center">
                          <input name="pharmacy_area_required" value={rentBuySellData.pharmacy_area_required} onChange={handleRentBuySellChange} className="flex-1 min-w-[200px] px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          <div className="flex gap-6">
                            <label className="flex items-center gap-2 text-slate-400 text-sm"><input name="area_crowded" type="checkbox" checked={rentBuySellData.area_crowded} onChange={handleRentBuySellChange} className="rounded" />مزدحمة</label>
                            <label className="flex items-center gap-2 text-slate-400 text-sm"><input name="area_clinics" type="checkbox" checked={rentBuySellData.area_clinics} onChange={handleRentBuySellChange} className="rounded" />منطقة عيادات</label>
                            <label className="flex items-center gap-2 text-slate-400 text-sm"><input name="area_near_brands" type="checkbox" checked={rentBuySellData.area_near_brands} onChange={handleRentBuySellChange} className="rounded" />بجوار براندات</label>
                          </div>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-4">
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">مواطن القوة</label><input name="strengths" value={rentBuySellData.strengths} onChange={handleRentBuySellChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">المساحة المطلوبة</label><input name="required_area" value={rentBuySellData.required_area} onChange={handleRentBuySellChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">تشطيب المحل</label><input name="shop_finishing" value={rentBuySellData.shop_finishing} onChange={handleRentBuySellChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">حيازة المحل</label><input name="shop_possession" value={rentBuySellData.shop_possession} onChange={handleRentBuySellChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">شاع رئيسي او فرعي ؟</label><input name="main_or_branch_street" value={rentBuySellData.main_or_branch_street} onChange={handleRentBuySellChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">متوسط مبيعات يومية</label><input name="avg_daily_sales" value={rentBuySellData.avg_daily_sales} onChange={handleRentBuySellChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">المبلغ المتوفر للشراء</label><input name="amount_available_purchase" value={rentBuySellData.amount_available_purchase} onChange={handleRentBuySellChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">المقدم المتوفر</label><input name="down_payment_available" value={rentBuySellData.down_payment_available} onChange={handleRentBuySellChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                        </div>
                        <div className="space-y-4">
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">عدد الادوار</label><input name="floors_count" value={rentBuySellData.floors_count} onChange={handleRentBuySellChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">عرض الواجهة المطلوب</label><input name="required_facade_width" value={rentBuySellData.required_facade_width} onChange={handleRentBuySellChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">مستوى المنطقة</label><input name="area_level" value={rentBuySellData.area_level} onChange={handleRentBuySellChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <input name="rent_after_purchase" type="checkbox" checked={rentBuySellData.rent_after_purchase} onChange={handleRentBuySellChange} className="rounded" />
                            <label className="text-sm text-slate-400">ترغب في التاجير بعد الشراء ؟</label>
                            <input name="rent_after_purchase_notes" value={rentBuySellData.rent_after_purchase_notes} onChange={handleRentBuySellChange} className="flex-1 min-w-[120px] px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white text-sm" placeholder="تفاصيل" />
                          </div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <input name="accept_rented_pharmacy" type="checkbox" checked={rentBuySellData.accept_rented_pharmacy} onChange={handleRentBuySellChange} className="rounded" />
                            <label className="text-sm text-slate-400">قبول صيدلية مؤجرة ؟</label>
                            <input name="accept_rented_pharmacy_notes" value={rentBuySellData.accept_rented_pharmacy_notes} onChange={handleRentBuySellChange} className="flex-1 min-w-[120px] px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white text-sm" placeholder="تفاصيل" />
                          </div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">نظام الدفع</label><input name="payment_system" value={rentBuySellData.payment_system} onChange={handleRentBuySellChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                          <div><label className="block text-sm font-medium text-slate-400 mb-1">سنوات القسط</label><input name="installment_years" value={rentBuySellData.installment_years} onChange={handleRentBuySellChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                        </div>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات</label>
                        <textarea name="rent_buy_sell_notes" value={rentBuySellData.rent_buy_sell_notes} onChange={handleRentBuySellChange} rows={3} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                    </div>
                    )
                    return null
                  })()}
                </div>
                </div>

                {/* بيانات العميل - ثانياً */}
                <div className="space-y-4 border-t border-slate-600/50 pt-6">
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
                    <div><label className="block text-sm font-medium text-slate-400 mb-1">الرقم القومي للعميل</label><input name="national_id" value={clientData.national_id} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                    <div><label className="block text-sm font-medium text-slate-400 mb-1">رقم الموبايل<span className="text-red-500 text-xs mr-0.5">*</span></label><input name="client_phone" value={clientData.client_phone} onChange={handleClientChange} required className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                    <div><label className="block text-sm font-medium text-slate-400 mb-1">البريد الالكتروني</label><input name="client_email" type="email" value={clientData.client_email} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                    <div><label className="block text-sm font-medium text-slate-400 mb-1">وظيفة العميل</label><input name="client_job" value={clientData.client_job} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                    <div><label className="block text-sm font-medium text-slate-400 mb-1">صفة العميل</label><input name="client_role" value={clientData.client_role} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                    {(facilityType === 'مخزن' || facilityType === 'صيدلية') && (
                      <FormattedNumberInput label="المبلغ المطلوب" name="requested_amount" value={clientData.requested_amount} onChange={handleClientChange} placeholder="رقم فقط — لا يظهر في الماليات" />
                    )}
                    <div>
                      <FormattedNumberInput
                        label="العمولة"
                        name="commission"
                        value={clientData.commission}
                        disabled={commissionApproved}
                        onChange={(e) =>
                          setClientData((p) => ({ ...p, commission: sanitizeFormattedDecimalInput(e.target.value) }))
                        }
                        placeholder={
                          commissionApproved
                            ? 'معتمدة من الماليات'
                            : 'أرقام فقط — تُرسل كطلب موافقة للماليات'
                        }
                      />
                      {commissionApproved ? (
                        <p className="text-xs text-emerald-400/90 mt-1">تم اعتماد العمولة وتسجيلها في الماليات.</p>
                      ) : parseMoney(clientData.commission) > 0 ? (
                        <p className="text-xs text-amber-400/90 mt-1">
                          بعد الحفظ يُرسل طلب للماليات؛ لا يُسجَّل في الماليات إلا بعد الموافقة من صفحة الماليات (طلبات معلقة).
                        </p>
                      ) : null}
                      {commissionRejectedReason ? (
                        <p className="text-xs text-red-300/90 mt-1">رفض الماليات: {commissionRejectedReason}</p>
                      ) : null}
                    </div>
                    <FormattedNumberInput
                      label="مصاريف الخدمة"
                      name="service_expenses"
                      value={clientData.service_expenses}
                      onChange={(e) =>
                        setClientData((p) => ({ ...p, service_expenses: sanitizeFormattedDecimalInput(e.target.value) }))
                      }
                      placeholder="0"
                      hint="سعر الطلب في الماليات = الصافي (العمولة المعتمدة أو القيمة المعتمدة − المصاريف)."
                    />
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-1">صافي المبلغ في الماليات (تقديري)</label>
                      <div className="w-full px-4 py-2 rounded-xl bg-slate-900/50 border border-slate-600/40 text-cyan-200 font-medium">
                        {(() => {
                          const g = commissionApproved
                            ? Number(selectedRecord?.price || 0)
                            : parseMoney(clientData.commission)
                          const n = Math.max(0, Math.round((g - parseMoney(clientData.service_expenses)) * 100) / 100)
                          return formatMoneyDisplay(n)
                        })()}
                      </div>
                    </div>
                    <div><label className="block text-sm font-medium text-slate-400 mb-1">حالة الطلب</label><input name="order_status" value={clientData.order_status} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                    <div><label className="block text-sm font-medium text-slate-400 mb-1">تاريخ تسجيل الطلب</label><input name="registration_date" type="date" value={clientData.registration_date || ''} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
                    <div className="md:col-span-2">
                      <TimestampedNotesBlock
                        label="ملاحظات"
                        entries={clientData.notes_log}
                        draftValue={clientNotesDraft}
                        onDraftChange={setClientNotesDraft}
                        onRemoveNote={handleClientNoteRemove}
                        disabled={loading}
                      />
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
                </div>
              </form>
            </div>
          </div>
        </div>
      </div>
      <ConfirmDialog
        open={confirmOpen}
        message={confirmMessage}
        onConfirm={() => { setConfirmOpen(false); if (confirmAction) confirmAction() }}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  )
}

export default MarketingOrders
