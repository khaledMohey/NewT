/**
 * Unified data API: uses Electron IPC when available, otherwise REST API.
 * Both Desktop and Web share the same PostgreSQL via Backend when configured.
 */
import { rememberAccountNames } from '../utils/paymentMethods'
import axios from 'axios'
import { formatHistoryDisplayLabel } from '../utils/customerServiceLabels'
import { inferTreasurySection } from '../utils/treasurySectionInfer'
import { isDataBranchSlug } from '../utils/branchLabels'
import { extractReceiptNumber, parseReceiptFromLocationData } from '../utils/receiptNumber'
import { touchAuthActivity, triggerAuthLogout } from '../utils/authSession'
import { formatMoneyDisplay } from '../utils/numberFormat'
import { todayLocal } from '../utils/localDate'

// In dev with Vite, use relative URL so /api is proxied to backend (avoids CORS + wrong host)
const getApiUrl = () => {
  if (import.meta.env.VITE_API_URL) return import.meta.env.VITE_API_URL
  if (import.meta.env.DEV) return '' // use proxy: Vite proxies /api to localhost:8000
  return 'http://localhost:8000'
}

let _apiInstance = null
const api = () => {
  const base = getApiUrl()
  const token = localStorage.getItem('access_token')
  const instance = axios.create({
    baseURL: base,
    timeout: 90000,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  })
  // معالجة 401: تجديد التوكن أو تسجيل خروج تلقائي
  instance.interceptors.response.use(
    (res) => {
      touchAuthActivity()
      return res
    },
    async (err) => {
      const orig = err.config
      if (err?.response?.status === 401 && !orig._retry) {
        orig._retry = true
        const t = localStorage.getItem('access_token')
        if (t === 'demo-offline') {
          await triggerAuthLogout('السيرفر يعمل الآن. سجّل الدخول مرة أخرى لتحديث الجلسة.')
          return Promise.reject(Object.assign(new Error('السيرفر يعمل الآن. سجّل الخروج ثم سجّل الدخول مرة أخرى لتحديث الجلسة.'), { response: err.response }))
        }
        const refresh = localStorage.getItem('refresh_token')
        if (!refresh) {
          await triggerAuthLogout('انتهت الجلسة. سجّل الدخول مرة أخرى.')
          return Promise.reject(Object.assign(new Error('انتهت الجلسة. سجّل الدخول مرة أخرى.'), { response: err.response }))
        }
        try {
          const { data } = await axios.post(`${base || ''}/api/auth/refresh/`, { refresh }, { headers: { 'Content-Type': 'application/json' } })
          localStorage.setItem('access_token', data.access)
          if (data.refresh) localStorage.setItem('refresh_token', data.refresh)
          touchAuthActivity()
          if (typeof window !== 'undefined' && window.electronAPI) window.electronAPI.authSetToken(data.access)
          orig.headers.Authorization = `Bearer ${data.access}`
          return instance.request(orig)
        } catch (e) {
          await triggerAuthLogout('انتهت الجلسة. سجّل الدخول مرة أخرى.')
          return Promise.reject(Object.assign(new Error('انتهت الجلسة. سجّل الدخول مرة أخرى.'), { response: err.response }))
        }
      }
      return Promise.reject(err)
    }
  )
  return instance
}

const _inflight = new Map()
const dedupeRequest = (key, factory) => {
  if (_inflight.has(key)) return _inflight.get(key)
  const pending = Promise.resolve()
    .then(factory)
    .finally(() => {
      if (_inflight.get(key) === pending) _inflight.delete(key)
    })
  _inflight.set(key, pending)
  return pending
}

const getNetworkErrorMessage = (err) => {
  if (err?.message === 'Network Error' || err?.code === 'ECONNABORTED' || err?.code === 'ERR_NETWORK') {
    return 'لا يمكن الاتصال بالخادم. تأكد من تشغيل الباكند: cd tasaheel_backend && python manage.py runserver'
  }
  return err?.response?.data?.error || err?.message || 'خطأ في الاتصال'
}

const withUserContext = (payload = {}) => {
  const u = typeof window !== 'undefined' && window.__currentUser
  if (!u) return payload
  return {
    ...payload,
    created_by_user_id: u.id ?? null,
    created_by_username: u.username ?? null,
    branch: u.branch === 'both' ? null : (u.branch ?? null),
  }
}

export const isElectron = () => !!window.electronAPI

const appendProfileFormData = (payload = {}) => {
  const fd = new FormData()
  Object.entries(payload || {}).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return
    fd.append(key, value)
  })
  return fd
}

export const getMyProfile = async () => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetAppCache?.('my_profile') || null
  }
  try {
    const { data } = await api().get('/api/profile/')
    if (isElectron() && window.electronAPI?.dbSetAppCache && data) {
      await window.electronAPI.dbSetAppCache('my_profile', data)
    }
    return data || null
  } catch (err) {
    if (isElectron() && window.electronAPI?.dbGetAppCache) {
      return await window.electronAPI.dbGetAppCache('my_profile')
    }
    return null
  }
}

export const updateMyProfile = async (payload = {}) => {
  try {
    const { data } = await api().patch('/api/profile/', appendProfileFormData(payload), {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    return data || { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const deleteMyProfileFile = async (field) => {
  try {
    const { data } = await api().delete('/api/profile/', { data: { field } })
    return data || { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const getEmployeeProfileAdmin = async (employeeId) => {
  try {
    const { data } = await api().get(`/api/employees/${employeeId}/profile/`)
    return data || null
  } catch (err) {
    return null
  }
}

export const updateEmployeeProfileAdmin = async (employeeId, payload = {}) => {
  try {
    const { data } = await api().patch(`/api/employees/${employeeId}/profile/`, appendProfileFormData(payload), {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    return data || { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const deleteEmployeeProfileFileAdmin = async (employeeId, field) => {
  try {
    const { data } = await api().delete(`/api/employees/${employeeId}/profile/`, { data: { field } })
    return data || { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

/** يوحّد شكل النص (NFC) ليطابق أسماء مخزّنة بشكل مختلف في قاعدة البيانات — مهم للعربية في البحث الجزئي. */
export const normalizeSearchQuery = (s) => {
  if (s == null || typeof s !== 'string') return ''
  const t = s.trim()
  if (!t) return ''
  try {
    return t.normalize('NFC')
  } catch {
    return t
  }
}

const PREFER_API_KEY = 'prefer_api_for_data'
let _useApiCache = null
let _apiOnlineCache = true
const _connectionListeners = new Set()

/** تحديث حالة اتصال API (الديسكتوب: أونلاين افتراضياً، أوفلاين عند انقطاع الشبكة). */
export const refreshApiConnectionState = async () => {
  if (!isElectron()) {
    _apiOnlineCache = true
    return true
  }
  try {
    const online = !!(await window.electronAPI.syncIsOnline?.())
    const prev = _apiOnlineCache
    _apiOnlineCache = online
    if (prev !== online) {
      _useApiCache = null
      _connectionListeners.forEach((fn) => { try { fn(online) } catch (_) {} })
    }
    return online
  } catch {
    _apiOnlineCache = false
    return false
  }
}

export const onApiConnectionChange = (fn) => {
  _connectionListeners.add(fn)
  return () => _connectionListeners.delete(fn)
}

export const isApiOnline = () => _apiOnlineCache

/** للواجهات التي تحتاج معرفة مصدر البيانات (محلي مقابل API). */
export const useApiForData = async () => {
  if (!isElectron()) return true
  if (typeof localStorage !== 'undefined' && localStorage.getItem(PREFER_API_KEY) === '1') return true
  if (await window.electronAPI.dbInitFailed()) return true
  await refreshApiConnectionState()
  return _apiOnlineCache
}
export const setPreferApiForData = (v) => {
  if (typeof localStorage === 'undefined') return
  if (v) localStorage.setItem(PREFER_API_KEY, '1')
  else localStorage.removeItem(PREFER_API_KEY)
  _useApiCache = null
}
export const getPreferApiForData = () => typeof localStorage !== 'undefined' && localStorage.getItem(PREFER_API_KEY) === '1'

const extractFinanceCustomerName = (payload = {}, moduleKey = '') => {
  if (moduleKey === 'pharmacist_registration') {
    return payload?.pharmacist_data?.name || payload?.pharmacist_data?.pharmacist_name || ''
  }
  if (moduleKey === 'customers') {
    return payload?.client_name || ''
  }
  if (moduleKey === 'pharmacy_licenses' || moduleKey === 'pharmacy_license') {
    return payload?.client_name || payload?.client_data?.client_name || ''
  }
  return payload?.client_data?.client_name || payload?.client_data?.name || ''
}

/**
 * حمولة مزامنة فهرس الماليات لسجل ترخيص/مخزن — تملأ الاسم والتليفون والرقم القومي
 * حتى يظهر الطلب في «الخدمات السابقة للعميل» عند البحث بأي منها.
 */
export const legalConsultationFinanceSyncPayload = (netAmount, paidAmount, clientPayload = {}, options = {}) => {
  const gross = Math.round(Number(options.service_gross ?? options.price ?? netAmount ?? 0) * 100) / 100
  const expenses = Math.max(0, Math.round(Number(options.service_expenses ?? 0) * 100) / 100)
  const net = Math.max(0, Math.round(Number(netAmount ?? gross - expenses) * 100) / 100)
  return {
    price: net,
    net_amount: net,
    service_gross: gross,
    service_expenses: expenses,
    paid_amount: paidAmount,
    receipt_number: clientPayload.receipt_number || '',
    client_data: {
      client_name: clientPayload.client_name || '',
      client_phone: clientPayload.client_phone || clientPayload.phone || '',
      national_id: clientPayload.national_id || '',
      client_address: clientPayload.client_address || '',
      receipt_number: clientPayload.receipt_number || '',
    },
  }
}

export const pharmacyLicenseFinanceSyncPayload = (row = {}, extra = {}) => {
  const resolved = resolvePharmacyLicenseClientFields(row)
  const receiptNumber = row.receipt_number || parseReceiptFromLocationData(row.location_data) || ''
  const serviceGross = Math.round(Number(row.service_value ?? 0) * 100) / 100
  const serviceExpenses = Math.max(0, Math.round(Number(row.service_expenses ?? 0) * 100) / 100)
  const net =
    row.net_amount != null && String(row.net_amount).trim() !== ''
      ? Math.max(0, Math.round(Number(row.net_amount) * 100) / 100)
      : Math.max(0, Math.round((serviceGross - serviceExpenses) * 100) / 100)
  const base = {
    price: net,
    net_amount: net,
    service_gross: serviceGross,
    service_value: serviceGross,
    service_expenses: serviceExpenses,
    paid_amount: row.amount_paid,
    receipt_number: receiptNumber,
    client_name: resolved.client_name || '',
    client_mobile: resolved.client_mobile || '',
    client_national_id: resolved.client_national_id || '',
    client_address: resolved.client_address || '',
    location_data: row.location_data,
    client_data: {
      client_name: resolved.client_name || '',
      client_phone: resolved.client_mobile || '',
      national_id: resolved.client_national_id || '',
      client_address: resolved.client_address || '',
      receipt_number: receiptNumber,
    },
  }
  return { ...base, ...extra }
}

export const parsePharmacyLocationData = (raw) => {
  if (!raw) return {}
  if (typeof raw === 'object') return raw
  try {
    return JSON.parse(String(raw))
  } catch {
    return {}
  }
}

/** يملأ client_* من owner_name في location_data (مخازن / صاحب رخصة). */
export const resolvePharmacyLicenseClientFields = (row = {}) => {
  const ld = parsePharmacyLocationData(row.location_data)
  const pick = (...vals) => {
    for (const v of vals) {
      const s = String(v ?? '').trim()
      if (s) return s
    }
    return ''
  }
  return {
    client_name: pick(row.client_name, ld.owner_name, ld.pharmacy_owner, ld.license_applicant) || null,
    client_mobile: pick(row.client_mobile, ld.owner_mobile, ld.client_phone) || null,
    client_national_id: pick(row.client_national_id, ld.owner_national_id, ld.national_id) || null,
    client_address: pick(row.client_address, ld.owner_address, ld.shop_address) || null,
    client_email: pick(row.client_email, ld.owner_email) || null,
  }
}

export { financeRowMatchesCustomer } from '../utils/financeCustomerMatch'

const extractFinanceContact = (payload = {}, moduleKey = '') => {
  const cd = payload?.client_data || {}
  const pd = payload?.pharmacist_data || {}
  if (moduleKey === 'pharmacy_licenses' || moduleKey === 'pharmacy_license') {
    return {
      phone: payload?.client_mobile || cd?.client_phone || '',
      national_id: payload?.client_national_id || cd?.national_id || '',
      address: payload?.client_address || cd?.client_address || '',
    }
  }
  if (moduleKey === 'pharmacist_registration') {
    return {
      phone: pd?.phone || pd?.mobile || '',
      national_id: pd?.national_id || pd?.national_id_number || '',
      address: pd?.address || '',
    }
  }
  return {
    phone: cd?.client_phone || cd?.phone || cd?.mobile || '',
    national_id: cd?.national_id || cd?.client_national_id || '',
    address: cd?.client_address || cd?.address || '',
  }
}

export const syncFinanceRequestRecord = async ({ moduleKey, requestId, title = '', payload = {} }) => {
  let price = Math.round(Number(payload?.price || 0) * 100) / 100
  let paidAmount = Math.round(Number(payload?.paid_amount || 0) * 100) / 100
  const customerName = extractFinanceCustomerName(payload, moduleKey)
  const contact = extractFinanceContact(payload, moduleKey)
  const receiptNumber = extractReceiptNumber(payload, moduleKey)
  const upsertPayload = {
    module_key: moduleKey,
    request_id: requestId,
    title,
    customer_name: customerName,
    customer_phone: contact.phone || '',
    customer_national_id: contact.national_id || '',
    customer_address: contact.address || '',
    receipt_number: receiptNumber,
    price,
    paid_amount: paidAmount,
  }
  if (moduleKey === 'office_service') {
    const gross = Math.round(Number(payload?.service_gross ?? payload?.price ?? 0) * 100) / 100
    const expenses = Math.max(0, Math.round(Number(payload?.service_expenses ?? 0) * 100) / 100)
    const net = Math.max(0, Math.round((gross - expenses) * 100) / 100)
    upsertPayload.price = gross
    paidAmount = Math.round(Number(payload?.paid_amount ?? 0) * 100) / 100
    upsertPayload.paid_amount = paidAmount
    const ep = {
      service_gross: gross,
      service_expenses: expenses,
      net_amount: net,
    }
    if (payload.service_date) {
      ep.service_date = String(payload.service_date).slice(0, 10)
    }
    if (payload.submitted_paid_amount != null && String(payload.submitted_paid_amount).trim() !== '') {
      ep.submitted_paid_amount = Math.round(Number(payload.submitted_paid_amount) * 100) / 100
    }
    const serviceCount = Math.max(1, Math.round(Number(payload?.service_count ?? 1)))
    if (!Number.isNaN(serviceCount) && serviceCount >= 1) {
      ep.service_count = serviceCount
    }
    if (payload.service_name) {
      ep.service_name = String(payload.service_name).trim()
    }
    if (Object.prototype.hasOwnProperty.call(payload, 'daily_withholding')) {
      const raw = payload.daily_withholding
      if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
        const n = Number(raw)
        if (!Number.isNaN(n) && n >= 0) {
          const withholdingKey = payload.daily_withholding_pending ? 'pending_daily_withholding' : 'daily_withholding'
          const reasonKey = payload.daily_withholding_pending ? 'pending_daily_withholding_reason' : 'daily_withholding_reason'
          ep[withholdingKey] = Math.round(n * 100) / 100
          const reason = String(payload.daily_withholding_reason || '').trim()
          if (reason) ep[reasonKey] = reason
        }
      }
    }
    if (payload.client_data && typeof payload.client_data === 'object') {
      ep.client_data = payload.client_data
    }
    upsertPayload.extra_payload = JSON.stringify(ep)
  } else if (
    moduleKey === 'pharmacy_license' ||
    moduleKey === 'pharmacy_licenses' ||
    moduleKey === 'legal_consultation'
  ) {
    const gross = Math.round(
      Number(payload?.service_gross ?? payload?.service_value ?? payload?.price ?? 0) * 100,
    ) / 100
    const expenses = Math.max(0, Math.round(Number(payload?.service_expenses ?? 0) * 100) / 100)
    const net = Math.max(
      0,
      Math.round(
        Number(
          payload?.net_amount != null && String(payload.net_amount).trim() !== ''
            ? payload.net_amount
            : gross - expenses,
        ) * 100,
      ) / 100,
    )
    upsertPayload.price = gross
    paidAmount = Math.round(Number(payload?.paid_amount ?? 0) * 100) / 100
    upsertPayload.paid_amount = paidAmount
    const ep = {
      service_gross: gross,
      service_expenses: expenses,
      net_amount: net,
    }
    if (payload?.submitted_paid_amount != null && String(payload.submitted_paid_amount).trim() !== '') {
      const sp = Number(payload.submitted_paid_amount)
      if (!Number.isNaN(sp)) ep.submitted_paid_amount = Math.round(sp * 100) / 100
    }
    if (Object.prototype.hasOwnProperty.call(payload, 'daily_withholding')) {
      const raw = payload.daily_withholding
      if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
        const n = Number(raw)
        if (!Number.isNaN(n) && n >= 0) {
          ep.daily_withholding = Math.round(n * 100) / 100
          const reason = String(payload.daily_withholding_reason || '').trim()
          if (reason) ep.daily_withholding_reason = reason
        }
      }
    }
    upsertPayload.extra_payload = JSON.stringify(ep)
  } else if (Object.prototype.hasOwnProperty.call(payload, 'daily_withholding')) {
    const raw = payload.daily_withholding
    if (raw === undefined || raw === null || String(raw).trim() === '') {
      upsertPayload.extra_payload = null
    } else {
      const n = Number(raw)
      if (!Number.isNaN(n) && n >= 0) {
        const reason = String(payload.daily_withholding_reason || '').trim()
        const obj = { daily_withholding: Math.round(n * 100) / 100 }
        if (reason) obj.daily_withholding_reason = reason
        upsertPayload.extra_payload = JSON.stringify(obj)
      }
    }
  }
  return await upsertFinanceRequest(upsertPayload)
}

/**
 * ترخيص صيدلية / استشارة قانونية: يحدّث فهرس الماليات (المبلغ المدفوع المعتمد = ما وافقت عليه الماليات سابقاً)
 * ويرسل فرق المدفوع الجديد كطلب إيداع معلّق للخزنة حتى الموافقة (مثل خدمات المكتب).
 */
export async function syncFinancePharmacyLegalAwaitingTreasury({
  moduleKey,
  requestId,
  title,
  syncPayload,
  treasuryFromPage = 'pharmacy_licenses',
  treasuryCategory = 'سداد عميل — ترخيص / استشارة',
}) {
  const canonModuleKey = moduleKey === 'pharmacy_license' ? 'pharmacy_licenses' : moduleKey
  const rid = String(requestId || '').trim()
  const targetPaid = Math.round(Number(syncPayload?.paid_amount ?? 0) * 100) / 100
  const net = Math.round(
    Number(syncPayload?.net_amount ?? syncPayload?.price ?? 0) * 100,
  ) / 100
  let alreadyApproved = 0
  try {
    const d = await getFinanceRequestDetails(canonModuleKey, rid)
    alreadyApproved = Math.round(Number(d?.paid_amount ?? 0) * 100) / 100
  } catch (_) {}
  const delta = Math.max(0, Math.round((targetPaid - alreadyApproved) * 100) / 100)
  const payload = {
    ...syncPayload,
    price: net,
    net_amount: net,
    paid_amount: alreadyApproved,
    submitted_paid_amount: targetPaid,
  }
  const syncRes = await syncFinanceRequestRecord({ moduleKey: canonModuleKey, requestId: rid, title, payload })
  let pendRes = null
  if (delta > 0.001 && syncRes?.success !== false) {
    const pendingId =
      typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `pt-${Date.now()}`
    const nameHint =
      syncPayload?.client_data?.client_name ||
      syncPayload?.client_name ||
      syncPayload?.client_mobile ||
      rid
    pendRes = await createPendingTreasuryRequest({
      id: pendingId,
      type: 'deposit',
      amount: delta,
      category: treasuryCategory,
      payment_method: syncPayload?.payment_method || 'cash',
      transaction_date: todayLocal(),
      notes: `${(title || '').trim()} — ${String(nameHint).trim()} | سداد طلب ${canonModuleKey}/${rid}`.trim(),
      from_page: treasuryFromPage,
      linked_module_key: canonModuleKey,
      linked_request_id: rid,
    })
  }
  return { syncRes, pendRes, delta, targetPaid, alreadyApproved }
}

/** خدمات مكتبية: تحديث طلب موجود — يُحدّث فهرس الماليات ويرسل فرق الإيداع للخزنة إن زاد المدفوع. */
export async function syncFinanceOfficeServiceAwaitingTreasury({
  requestId,
  title,
  syncPayload,
  paymentMethod = 'cash',
  serviceDate = '',
  selectedService = '',
  selectedServiceCode = '',
  clientName = '',
}) {
  const rid = String(requestId || '').trim()
  const targetSubmitted = Math.round(Number(syncPayload?.submitted_paid_amount ?? 0) * 100) / 100
  let alreadyApproved = 0
  let extra = {}
  try {
    const d = await getFinanceRequestDetails('office_service', rid)
    alreadyApproved = Math.round(Number(d?.paid_amount ?? 0) * 100) / 100
    if (d?.extra_payload) {
      try {
        extra = typeof d.extra_payload === 'string' ? JSON.parse(d.extra_payload) : (d.extra_payload || {})
      } catch (_) {}
    }
  } catch (_) {}
  const oldSubmitted = Math.round(Number(extra?.submitted_paid_amount ?? alreadyApproved) * 100) / 100
  const newWh = Math.max(0, Number(syncPayload?.daily_withholding ?? 0) || 0)
  const oldWh = Math.max(0, Number(extra?.pending_daily_withholding ?? extra?.daily_withholding ?? 0))
  const payload = {
    ...syncPayload,
    paid_amount: alreadyApproved,
    submitted_paid_amount: targetSubmitted,
  }
  const syncRes = await syncFinanceRequestRecord({ moduleKey: 'office_service', requestId: rid, title, payload })
  let pendRes = null
  let treasuryDelta = 0
  if (syncRes?.success !== false) {
    const oldTreasuryTarget = Math.max(0, Math.round((oldSubmitted - oldWh) * 100) / 100)
    const newTreasuryTarget = Math.max(0, Math.round((targetSubmitted - newWh) * 100) / 100)
    treasuryDelta = Math.max(0, Math.round((newTreasuryTarget - oldTreasuryTarget) * 100) / 100)
    if (treasuryDelta > 0.001) {
      const financeLinkNote = ` | office_service/${rid}`
      const baseNote = `${String(clientName || '').trim()} - ${selectedService || title || 'خدمات مكتبية'}`
      const dateNote = serviceDate ? ` | تاريخ الخدمة: ${serviceDate}` : ''
      const whNote = newWh > 0 ? ` | صافٍ خزنة بعد خصم مستقطعات يومية (${formatMoneyDisplay(newWh)})` : ''
      const serviceCount = Math.max(1, Math.round(Number(syncPayload?.service_count ?? extra?.service_count ?? 1)))
      const countNote = serviceCount > 1 ? ` | (${serviceCount})` : ''
      const notes = `${baseNote}${dateNote}${whNote}${countNote}${financeLinkNote} | تعديل طلب`
      pendRes = await createPendingTreasuryRequest({
        type: 'deposit',
        amount: treasuryDelta,
        payment_method: /^a\d+$/.test(paymentMethod) ? paymentMethod : paymentMethod === 'انستاباى' || paymentMethod === 'bank' ? 'bank' : 'cash',
        from_page: 'خدمات مكتبية',
        linked_module_key: 'office_service',
        linked_request_id: rid,
        category: selectedServiceCode ? `${selectedService} (${selectedServiceCode})` : (selectedService || title),
        notes,
        transaction_date: serviceDate || todayLocal(),
      })
    }
  }
  return { syncRes, pendRes, treasuryDelta, targetSubmitted, alreadyApproved, oldSubmitted }
}

/** تحديث أو إلغاء مستقطعات يومية على طلب مالي موجود (يُحدّث extra_payload عبر نفس مسار التسجيل). */
export const setFinanceRequestDailyWithholding = async (moduleKey, requestId, amount, reason = '') => {
  const d = await getFinanceRequestDetails(moduleKey, requestId)
  if (!d) return { success: false, error: 'الطلب غير موجود' }
  let extra = {}
  try {
    if (d.extra_payload && String(d.extra_payload).trim()) extra = JSON.parse(String(d.extra_payload))
  } catch (_) {}
  const payload = {
    price: d.price ?? 0,
    paid_amount: d.paid_amount ?? 0,
    client_data: {
      client_name: d.customer_name || '',
      client_phone: d.customer_phone || '',
      national_id: d.customer_national_id || '',
      client_address: d.customer_address || '',
    },
  }
  if (moduleKey === 'office_service') {
    payload.service_gross = extra.service_gross ?? d.price ?? 0
    payload.service_expenses = extra.service_expenses ?? 0
    if (extra.service_date) payload.service_date = extra.service_date
    if (extra.submitted_paid_amount != null) payload.submitted_paid_amount = extra.submitted_paid_amount
  }
  const n = amount == null || amount === '' ? NaN : Number(amount)
  if (Number.isNaN(n) || n <= 0) {
    payload.daily_withholding = ''
    payload.daily_withholding_reason = ''
  } else {
    payload.daily_withholding = n
    payload.daily_withholding_reason = String(reason || '').trim()
  }
  return syncFinanceRequestRecord({
    moduleKey,
    requestId,
    title: d.title || '',
    payload,
  })
}

// --- Customers ---
// opts: { limit, offset, paginated } - when paginated, returns { items, total }. Otherwise returns items[] for autocomplete.
export const getCustomers = async (search = '', byName = false, branchFilter = null, opts = {}) => {
  const limit = opts?.limit ?? 150
  const offset = opts?.offset ?? 0
  const wantPaginated = opts?.paginated === true
  const q = normalizeSearchQuery(String(search ?? ''))
  try {
    if (isElectron() && !(await useApiForData())) {
      const res = await window.electronAPI.dbGetCustomers(q, byName, branchFilter, limit, offset)
      const r = res || { items: [], total: 0 }
      return wantPaginated ? r : (r.items || [])
    }
    const { data } = await api().get('/api/core/customers/', {
      params: { search: q, byName: byName.toString(), branch: branchFilter || '', limit, offset },
    })
    if (wantPaginated) return { items: data?.items || [], total: data?.total ?? 0 }
    return data?.items ?? data ?? []
  } catch {
    return wantPaginated ? { items: [], total: 0 } : []
  }
}

/** ملخص خدمات سابقة للعميل من فهرس المالية (ويب أو سطح المكتب المحلي). */
export const getCustomerServiceHistory = async ({ name, phone, nationalId, branch } = {}) => {
  const n = normalizeSearchQuery((name || '').trim())
  const p = (phone || '').trim()
  const nid = normalizeSearchQuery((nationalId || '').trim())
  const pDigits = p.replace(/\D/g, '')
  if (n.length < 2 && pDigits.length < 5 && nid.length < 3) {
    return { has_prior_services: false, items: [], summary: [] }
  }

  const shapeLocalRows = (rows) => {
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase()
    const normPhone = (s) => String(s || '').replace(/\D/g, '')
    const nNorm = norm(n)
    const pNorm = normPhone(p)
    const nidNorm = nid.trim()
    // OR: يكفي أن يطابق صف الماليات أيّاً من المعرفات المُدخلة (ليس AND)،
    // حتى تظهر طلبات قديمة كانت مُفهرسة بالاسم فقط دون تليفون/قومي في الفهرس.
    const filtered = rows.filter((r) => {
      let hit = false
      if (n.length >= 2 && norm(normalizeSearchQuery(r.customer_name || '')).includes(nNorm)) hit = true
      if (pNorm.length >= 5 && normPhone(r.customer_phone || '').includes(pNorm)) hit = true
      if (nidNorm.length >= 3 && norm(normalizeSearchQuery(String(r.customer_national_id || ''))).includes(nidNorm)) hit = true
      return hit
    })
    const seen = new Set()
    const items = []
    for (const r of filtered.sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')))) {
      const k = `${r.module_key}:${r.request_id}`
      if (seen.has(k)) continue
      seen.add(k)
      const mk = r.module_key || ''
      items.push({
        module_key: mk,
        request_id: r.request_id,
        title: (r.title || '').trim(),
        label: formatHistoryDisplayLabel(mk, r.title),
        updated_at: r.updated_at || null,
      })
      if (items.length >= 45) break
    }
    const summaryMap = {}
    for (const it of items) {
      const lbl = it.label || 'unknown'
      if (!summaryMap[lbl]) {
        summaryMap[lbl] = { label: lbl, module_key: it.module_key, count: 0 }
      }
      summaryMap[lbl].count += 1
    }
    return {
      has_prior_services: items.length > 0,
      items,
      summary: Object.values(summaryMap),
    }
  }

  if (isElectron() && !(await useApiForData())) {
    try {
      // نجلب كل صفوف فهرس المالية محلياً ثم نفلترها هنا
      // لتفادي سقوط تطابقات عربية بسبب بحث SQL الجزئي.
      const rows = await window.electronAPI.dbGetFinanceRequests('', '', '', branch || null)
      return shapeLocalRows(Array.isArray(rows) ? rows : [])
    } catch {
      return { has_prior_services: false, items: [], summary: [] }
    }
  }

  try {
    const { data } = await api().get('/api/core/customers/service-history/', {
      params: {
        name: n,
        phone: p,
        national_id: nid,
        branch: branch || '',
      },
    })
    return data || { has_prior_services: false, items: [], summary: [] }
  } catch {
    return { has_prior_services: false, items: [], summary: [] }
  }
}

// حقول العميل المسموح بها فقط - تجنب خطأ "30 values for 29 columns"
const CUSTOMER_FIELDS = ['id', 'client_name', 'national_id', 'phone', 'email', 'job', 'address', 'neighborhood', 'region', 'area1', 'area2', 'professional_license', 'general_syndicate_registration', 'branch_syndicate', 'branch_syndicate_registration', 'client_classification', 'graduation_year', 'appointment_position', 'manager_record_before', 'tasaheel_client', 'intrusion_committee', 'notes', 'total_amount', 'paid_amount', 'created_by_user_id', 'created_by_username', 'branch']

const sanitizeCustomerForApi = (payload) => {
  const out = {}
  for (const k of CUSTOMER_FIELDS) {
    if (payload[k] !== undefined) out[k] = payload[k]
  }
  return out
}

// استخدم الـ API عند الإضافة (مثل الويب) عند الاتصال بالسيرفر - لتجنب مشاكل قاعدة البيانات المحلية
const shouldUseApiForCustomerCreate = () => {
  if (!isElectron()) return true
  const token = typeof localStorage !== 'undefined' ? localStorage.getItem('access_token') : null
  return !!token && token !== 'demo-offline'
}

export const createCustomer = async (customerData) => {
  const raw = withUserContext(customerData)
  const data = sanitizeCustomerForApi(raw)
  if (shouldUseApiForCustomerCreate()) {
    try {
      const { data: res } = await api().post('/api/core/customers/create/', data)
      return res
    } catch (err) {
      return {
        success: false,
        error: getNetworkErrorMessage(err),
      }
    }
  }
  if (isElectron()) {
    return await window.electronAPI.dbCreateCustomer(data)
  }
  return { success: false, error: 'غير متصل' }
}

export const updateCustomer = async (id, data) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbUpdateCustomer(id, data)
  }
  const res = await api().patch(`/api/core/customers/${id}/`, data)
  return { success: res.data?.success !== false }
}

export const deleteCustomer = async (id) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbDeleteCustomer(id)
  }
  const res = await api().delete(`/api/core/customers/${id}/delete/`)
  return { success: res.data?.success !== false }
}

export const getCustomerPayments = async (customerId) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetCustomerPayments(customerId) || []
  }
  const { data } = await api().get(`/api/core/customers/${customerId}/payments/`)
  return data || []
}

export const getCustomerAccountStatement = async (customerId, { from = '', to = '', branch = null } = {}) => {
  const params = {}
  if (from) params.from = from
  if (to) params.to = to
  if (branch) params.branch = branch
  if (isElectron() && !(await useApiForData())) {
    const customers = await window.electronAPI.dbGetCustomers('', false, branch, 5000, 0)
    const list = Array.isArray(customers) ? customers : (customers?.items || [])
    const customer = list.find((c) => c.id === customerId)
    if (!customer) return { error: 'العميل غير موجود', services: [], ledger: [], totals: {} }
    const { buildCustomerStatementOffline } = await import('../utils/customerAccountStatement')
    return buildCustomerStatementOffline(customer, {
      branchFilter: branch,
      dateFrom: from,
      dateTo: to,
      getFinanceRequests: (s, mk, st, br, skip) => getFinanceRequests(s, mk, st, br, skip),
      getFinanceRequestTransactions: (mk, rid) => getFinanceRequestTransactions(mk, rid),
      getCustomerPayments: (id) => getCustomerPayments(id),
    })
  }
  try {
    const { data } = await api().get(`/api/core/customers/${customerId}/account-statement/`, { params })
    return data || { services: [], ledger: [], totals: {} }
  } catch (err) {
    return { error: err?.response?.data?.error || getNetworkErrorMessage(err), services: [], ledger: [], totals: {} }
  }
}

export const addCustomerPayment = async (customerId, amount, details = '') => {
  const userContext = withUserContext({})
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbAddCustomerPayment(customerId, amount, details, userContext)
  }
  const { data } = await api().post(`/api/core/customers/${customerId}/payments/add/`, {
    amount,
    details,
  })
  return data
}

// Normalize types: API may return string[] or { name }[] — always return string[]
const normalizeTypeNames = (raw) => {
  if (!Array.isArray(raw)) return []
  return raw.map((t) => (typeof t === 'string' ? t : t?.name ?? '')).filter(Boolean)
}
const normalizeOfficeServiceTypes = (raw) => {
  if (!Array.isArray(raw)) return []
  return raw
    .map((t) => {
      if (!t) return null
      if (typeof t === 'string') return { name: t, code: '', sort_order: 0 }
      return {
        name: String(t.name || '').trim(),
        code: String(t.code || '').trim(),
        sort_order: Number(t.sort_order || 0),
      }
    })
    .filter((x) => x && x.name)
}

// --- Establishments ---
export const getEstablishmentTypes = async () => {
  let raw = []
  if (isElectron() && !(await useApiForData())) {
    raw = await window.electronAPI.dbGetEstablishmentTypes() || []
  } else {
    const { data } = await api().get('/api/core/establishment-types/')
    raw = data || []
  }
  return normalizeTypeNames(raw)
}

export const getEstablishments = async (search = '', byName = false, branchFilter = null, opts = {}) => {
  const q = normalizeSearchQuery(String(search ?? ''))
  const lim = opts?.limit
  const limitParam = typeof lim === 'number' && lim > 0 ? Math.min(lim, 2000) : null
  try {
    if (isElectron() && !(await useApiForData())) {
      let rows = (await window.electronAPI.dbGetEstablishments(q, byName, branchFilter)) || []
      if (limitParam != null && rows.length > limitParam) rows = rows.slice(0, limitParam)
      return rows
    }
    const { data } = await api().get('/api/core/establishments/', {
      params: {
        search: q,
        byName: byName.toString(),
        branch: branchFilter || '',
        ...(limitParam != null ? { limit: String(limitParam) } : {}),
      },
    })
    return data || []
  } catch {
    return []
  }
}

export const createEstablishment = async (establishmentData) => {
  const data = withUserContext(establishmentData)
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbCreateEstablishment(data)
  }
  const { data: res } = await api().post('/api/core/establishments/create/', data)
  return res
}

export const updateEstablishment = async (id, data) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbUpdateEstablishment(id, data)
  }
  const res = await api().patch(`/api/core/establishments/${id}/`, data)
  return { success: res.data?.success !== false }
}

export const deleteEstablishment = async (id) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbDeleteEstablishment(id)
  }
  const res = await api().delete(`/api/core/establishments/${id}/delete/`)
  return { success: res.data?.success !== false }
}

export const addEstablishmentType = async (name) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbAddEstablishmentType(name)
  }
  const { data } = await api().post('/api/core/establishment-types/add/', { name })
  return data
}

export const deleteEstablishmentType = async (name) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbDeleteEstablishmentType(name)
  }
  const { data } = await api().delete(`/api/core/establishment-types/${encodeURIComponent(name)}/delete/`)
  return data
}

export const updateEstablishmentTypesOrder = async (order) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbUpdateEstablishmentTypesOrder(order)
  }
  const { data } = await api().post('/api/core/establishment-types/order/', { order })
  return data
}

export const getOfficeServiceTypes = async () => {
  if (isElectron() && !(await useApiForData())) {
    const raw = await window.electronAPI.dbGetOfficeServiceTypesLocal?.() || []
    return normalizeOfficeServiceTypes(raw)
  }
  try {
    const { data } = await api().get('/api/core/office-service-types/')
    if (isElectron() && window.electronAPI?.dbSetAppCache) {
      await window.electronAPI.dbSetAppCache('office_service_types', data || [])
    }
    return normalizeOfficeServiceTypes(data || [])
  } catch {
    if (isElectron() && window.electronAPI?.dbGetOfficeServiceTypesLocal) {
      const raw = await window.electronAPI.dbGetOfficeServiceTypesLocal() || []
      return normalizeOfficeServiceTypes(raw)
    }
    return []
  }
}

export const addOfficeServiceType = async ({ name, code = '' }) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbAddOfficeServiceTypeLocal(name, code)
  }
  try {
    const { data } = await api().post('/api/core/office-service-types/add/', { name, code })
    return data || { success: false, error: 'فشل إضافة الخدمة' }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const deleteOfficeServiceType = async (name) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbDeleteOfficeServiceTypeLocal(name)
  }
  try {
    const { data } = await api().delete(`/api/core/office-service-types/${encodeURIComponent(name)}/delete/`)
    return data || { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

// --- Pharmacy Licenses ---
export const getPharmacyLicenseTypes = async () => {
  let raw = []
  if (isElectron() && !(await useApiForData())) {
    raw = await window.electronAPI.dbGetPharmacyLicenseTypes() || []
  } else {
    const { data } = await api().get('/api/core/pharmacy-license-types/')
    raw = data || []
  }
  return normalizeTypeNames(raw)
}

export const getPharmacyLicenseByEstablishment = async (establishmentId) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetPharmacyLicenseByEstablishmentId(establishmentId)
  }
  const { data } = await api().get(`/api/core/pharmacy-licenses/by-establishment/${establishmentId}/`)
  return data
}

export const createPharmacyLicense = async (licenseData) => {
  const resolved = resolvePharmacyLicenseClientFields(licenseData || {})
  const data = withUserContext({ ...(licenseData || {}), ...resolved })
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbCreatePharmacyLicense(data)
  }
  const { data: res } = await api().post('/api/core/pharmacy-licenses/create/', data)
  return res
}

export const updatePharmacyLicense = async (id, data) => {
  const resolved = resolvePharmacyLicenseClientFields(data || {})
  const payload = { ...(data || {}), ...resolved }
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbUpdatePharmacyLicense(id, payload)
  }
  try {
    const res = await api().patch(`/api/core/pharmacy-licenses/${id}/`, payload)
    return { success: res.data?.success !== false, error: res.data?.error }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const getPharmacyLicense = async (id) => {
  const { data } = await api().get(`/api/core/pharmacy-licenses/${encodeURIComponent(id)}/detail/`)
  return data
}

export const getPharmacyLicenseDashboard = async (branchFilter = null) => {
  const { data } = await api().get('/api/core/pharmacy-licenses/dashboard/', { params: { branch: branchFilter || '' } })
  return data
}

export const getPharmacyLicenseDashboardRecords = async ({ branch = null, status = 'all', licenseType = '', paperKey = '', limit = 20, offset = 0 } = {}) => {
  const { data } = await api().get('/api/core/pharmacy-licenses/dashboard/records/', {
    params: {
      branch: branch || '',
      status,
      license_type: licenseType || '',
      paper_key: paperKey || '',
      limit,
      offset,
    },
  })
  return data
}

export const cancelPharmacyLicense = async (id) => {
  try {
    const { data } = await api().post(`/api/core/pharmacy-licenses/${encodeURIComponent(id)}/cancel/`, {})
    return data
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const setPharmacyLicenseLock = async (id, locked) => {
  try {
    const { data } = await api().post(`/api/core/pharmacy-licenses/${encodeURIComponent(id)}/lock/`, { locked })
    return data
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

/** حذف نهائي لطلب ترخيص + مالياته؛ المدفوعات تُعكس على الخزنة (للمدير فقط على السيرفر). */
export const deletePharmacyLicensePermanent = async (id) => {
  if (isElectron() && !(await useApiForData())) {
    return (await window.electronAPI.dbDeletePharmacyLicensePermanent?.(id)) ?? { success: false, error: 'غير متاح' }
  }
  try {
    const { data } = await api().delete(`/api/core/pharmacy-licenses/${encodeURIComponent(id)}/permanent-delete/`)
    return data || { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const addPharmacyLicenseType = async (name) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbAddPharmacyLicenseType(name)
  }
  const { data } = await api().post('/api/core/pharmacy-license-types/add/', { name })
  return data
}

export const deletePharmacyLicenseType = async (name) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbDeletePharmacyLicenseType(name)
  }
  const { data } = await api().delete(`/api/core/pharmacy-license-types/${encodeURIComponent(name)}/delete/`)
  return data
}

export const updatePharmacyLicenseTypesOrder = async (order) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbUpdatePharmacyLicenseTypesOrder(order)
  }
  const { data } = await api().post('/api/core/pharmacy-license-types/order/', { order })
  return data
}

// --- Alerts (التنبيهات) - دائماً من الـ API ---
export const getAlertsDue = async (params = {}) => {
  try {
    const days = params.days ?? 90
    const branch = params.branch ?? ''
    const data = await dedupeRequest(`alerts:${days}:${branch}`, async () => {
      const res = await api().get('/api/core/alerts/due/', { params: { days, branch } })
      return res.data
    })
    return data || { pharmacy_licenses: [] }
  } catch {
    return { pharmacy_licenses: [] }
  }
}

export const dismissAlert = async (moduleKey, recordId) => {
  const { data } = await api().post('/api/core/alerts/dismiss/', { module_key: moduleKey, record_id: recordId })
  return data
}

// --- Manager Registration Pharmacy (تسجيل مدير للصيدليات) ---
export const getManagerRegistrationPharmacies = async (branchFilter = null) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetManagerRegistrationPharmacies(branchFilter) || []
  }
  try {
    const { data } = await api().get('/api/core/manager-registration-pharmacy/', {
      params: { branch: branchFilter || '' },
    })
    return data || []
  } catch {
    if (isElectron() && window.electronAPI?.dbGetManagerRegistrationPharmacies) {
      return await window.electronAPI.dbGetManagerRegistrationPharmacies(branchFilter) || []
    }
    return []
  }
}

export const createManagerRegistrationPharmacy = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbCreateManagerRegistrationPharmacy(data)
  }
  const { data: res } = await api().post('/api/core/manager-registration-pharmacy/create/', data)
  return res
}

export const updateManagerRegistrationPharmacy = async (id, payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbUpdateManagerRegistrationPharmacy(id, data)
  }
  try {
    const { data: res } = await api().patch(`/api/core/manager-registration-pharmacy/${encodeURIComponent(id)}/`, data)
    return res || { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const deleteManagerRegistrationPharmacy = async (id) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbDeleteManagerRegistrationPharmacy(id)
  }
  try {
    const { data: res } = await api().delete(`/api/core/manager-registration-pharmacy/${encodeURIComponent(id)}/`)
    return res || { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

// --- Pharmacy Marketing Sale (يعمل على الويب والديسكتوب) ---
export const getPharmacyMarketingSales = async (search = '', branchFilter = null) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetPharmacyMarketingSales(search, branchFilter)
  }
  try {
    const { data } = await api().get('/api/core/pharmacy-marketing-sale/', {
      params: { search, branch: branchFilter || '' },
    })
    return data || []
  } catch (err) {
    return []
  }
}

export const getPharmacyMarketingSaleById = async (id) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetPharmacyMarketingSaleById(id)
  }
  try {
    const { data } = await api().get(`/api/core/pharmacy-marketing-sale/${id}/`)
    return data
  } catch (err) {
    return null
  }
}

export const createPharmacyMarketingSale = async (data) => {
  const payload = withUserContext(data)
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbCreatePharmacyMarketingSale(payload)
  }
  try {
    const { data: res } = await api().post('/api/core/pharmacy-marketing-sale/create/', payload)
    return res
  } catch (err) {
    return {
      success: false,
      error: err?.response?.data?.error || getNetworkErrorMessage(err),
    }
  }
}

export const updatePharmacyMarketingSale = async (id, data) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbUpdatePharmacyMarketingSale(id, data)
  }
  try {
    await api().patch(`/api/core/pharmacy-marketing-sale/${id}/`, data)
    return { success: true }
  } catch (err) {
    return {
      success: false,
      error: err?.response?.data?.error || getNetworkErrorMessage(err),
    }
  }
}

// --- Preliminary Inspection Sale ---
export const getPreliminaryInspections = async (search = '', branchFilter = null) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetPreliminaryInspections(search, branchFilter)
  }
  try {
    const { data } = await api().get('/api/core/preliminary-inspection/', {
      params: { search, branch: branchFilter || '' },
    })
    return data || []
  } catch (err) {
    return []
  }
}

export const getPreliminaryInspectionById = async (id) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetPreliminaryInspectionById(id)
  }
  try {
    const { data } = await api().get(`/api/core/preliminary-inspection/${id}/`)
    return data
  } catch (err) {
    return null
  }
}

export const createPreliminaryInspection = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbCreatePreliminaryInspection(data)
  }
  try {
    const { data: res } = await api().post('/api/core/preliminary-inspection/create/', data)
    return res
  } catch (err) {
    return {
      success: false,
      error: err?.response?.data?.error || getNetworkErrorMessage(err),
    }
  }
}

export const updatePreliminaryInspection = async (id, data) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbUpdatePreliminaryInspection(id, data)
  }
  try {
    await api().patch(`/api/core/preliminary-inspection/${id}/`, data)
    return { success: true }
  } catch (err) {
    return {
      success: false,
      error: err?.response?.data?.error || getNetworkErrorMessage(err),
    }
  }
}

// --- Licensed Warehouse Marketing ---
export const getLicensedWarehouseMarketings = async (search = '', branchFilter = null) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetLicensedWarehouseMarketings(search, branchFilter)
  }
  try {
    const { data } = await api().get('/api/core/licensed-warehouse-marketing/', {
      params: { search, branch: branchFilter || '' },
    })
    return data || []
  } catch (err) {
    return []
  }
}

export const getLicensedWarehouseMarketingById = async (id) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetLicensedWarehouseMarketingById(id)
  }
  try {
    const { data } = await api().get(`/api/core/licensed-warehouse-marketing/${id}/`)
    return data
  } catch (err) {
    return null
  }
}

export const createLicensedWarehouseMarketing = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbCreateLicensedWarehouseMarketing(data)
  }
  try {
    const { data: res } = await api().post('/api/core/licensed-warehouse-marketing/create/', data)
    return res
  } catch (err) {
    return {
      success: false,
      error: err?.response?.data?.error || getNetworkErrorMessage(err),
    }
  }
}

export const updateLicensedWarehouseMarketing = async (id, data) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbUpdateLicensedWarehouseMarketing(id, data)
  }
  try {
    await api().patch(`/api/core/licensed-warehouse-marketing/${id}/`, data)
    return { success: true }
  } catch (err) {
    return {
      success: false,
      error: err?.response?.data?.error || getNetworkErrorMessage(err),
    }
  }
}

// --- Place Warehouse Marketing ---
export const getPlaceWarehouseMarketings = async (search = '', branchFilter = null) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetPlaceWarehouseMarketings(search, branchFilter)
  }
  try {
    const { data } = await api().get('/api/core/place-warehouse-marketing/', {
      params: { search, branch: branchFilter || '' },
    })
    return data || []
  } catch (err) {
    return []
  }
}

export const getPlaceWarehouseMarketingById = async (id) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetPlaceWarehouseMarketingById(id)
  }
  try {
    const { data } = await api().get(`/api/core/place-warehouse-marketing/${id}/`)
    return data
  } catch (err) {
    return null
  }
}

export const createPlaceWarehouseMarketing = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbCreatePlaceWarehouseMarketing(data)
  }
  try {
    const { data: res } = await api().post('/api/core/place-warehouse-marketing/create/', data)
    return res
  } catch (err) {
    return {
      success: false,
      error: err?.response?.data?.error || getNetworkErrorMessage(err),
    }
  }
}

export const updatePlaceWarehouseMarketing = async (id, data) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbUpdatePlaceWarehouseMarketing(id, data)
  }
  try {
    await api().patch(`/api/core/place-warehouse-marketing/${id}/`, data)
    return { success: true }
  } catch (err) {
    return {
      success: false,
      error: err?.response?.data?.error || getNetworkErrorMessage(err),
    }
  }
}

// --- Clinic Medical Center Marketing ---
export const getClinicMedicalCenterMarketings = async (search = '', branchFilter = null) => {
  if (isElectron() && !(await useApiForData())) {
    return (await window.electronAPI.dbGetClinicMedicalCenterMarketings(search, branchFilter)) || []
  }
  try {
    const { data } = await api().get('/api/core/clinic-medical-center-marketing/', { params: { search, branch: branchFilter || '' } })
    return data || []
  } catch { return [] }
}

export const getClinicMedicalCenterMarketingById = async (id) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetClinicMedicalCenterMarketingById(id)
  }
  try {
    const { data } = await api().get(`/api/core/clinic-medical-center-marketing/${id}/`)
    return data
  } catch { return null }
}

export const createClinicMedicalCenterMarketing = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbCreateClinicMedicalCenterMarketing(data)
  }
  try {
    const { data: res } = await api().post('/api/core/clinic-medical-center-marketing/create/', data)
    return res
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const updateClinicMedicalCenterMarketing = async (id, payload) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbUpdateClinicMedicalCenterMarketing(id, payload)
  }
  try {
    await api().patch(`/api/core/clinic-medical-center-marketing/${id}/`, payload)
    return { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

// --- Pharmacist Registration ---
export const getPharmacistRegistrations = async (search = '', branchFilter = null) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetPharmacistRegistrations(search, branchFilter)
  }
  try {
    const { data } = await api().get('/api/core/pharmacist-registration/', {
      params: { search, branch: branchFilter || '' },
    })
    return data || []
  } catch (err) {
    return []
  }
}

export const getPharmacistRegistrationById = async (id) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetPharmacistRegistrationById(id)
  }
  try {
    const { data } = await api().get(`/api/core/pharmacist-registration/${id}/`)
    return data
  } catch (err) {
    return null
  }
}

export const createPharmacistRegistration = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbCreatePharmacistRegistration(data)
  }
  try {
    const { data: res } = await api().post('/api/core/pharmacist-registration/create/', data)
    return res
  } catch (err) {
    return {
      success: false,
      error: err?.response?.data?.error || getNetworkErrorMessage(err),
    }
  }
}

export const updatePharmacistRegistration = async (id, data) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbUpdatePharmacistRegistration(id, data)
  }
  try {
    await api().patch(`/api/core/pharmacist-registration/${id}/`, data)
    return { success: true }
  } catch (err) {
    return {
      success: false,
      error: err?.response?.data?.error || getNetworkErrorMessage(err),
    }
  }
}

// --- Engineering Drawing Request ---
export const getEngineeringDrawingRequests = async (search = '', branchFilter = null) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetEngineeringDrawingRequests(search, branchFilter)
  }
  try {
    const { data } = await api().get('/api/core/engineering-drawing-request/', {
      params: { search, branch: branchFilter || '' },
    })
    return data || []
  } catch (err) {
    return []
  }
}

export const getEngineeringDrawingRequestById = async (id) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetEngineeringDrawingRequestById(id)
  }
  try {
    const { data } = await api().get(`/api/core/engineering-drawing-request/${id}/`)
    return data
  } catch (err) {
    return null
  }
}

export const createEngineeringDrawingRequest = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbCreateEngineeringDrawingRequest(data)
  }
  try {
    const { data: res } = await api().post('/api/core/engineering-drawing-request/create/', data)
    return res
  } catch (err) {
    return {
      success: false,
      error: err?.response?.data?.error || getNetworkErrorMessage(err),
    }
  }
}

export const updateEngineeringDrawingRequest = async (id, data) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbUpdateEngineeringDrawingRequest(id, data)
  }
  try {
    await api().patch(`/api/core/engineering-drawing-request/${id}/`, data)
    return { success: true }
  } catch (err) {
    return {
      success: false,
      error: err?.response?.data?.error || getNetworkErrorMessage(err),
    }
  }
}

// --- Facility Search Request ---
export const getFacilitySearchRequests = async (search = '', searchType = '', branchFilter = null) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetFacilitySearchRequests(search, searchType, branchFilter)
  }
  try {
    const { data } = await api().get('/api/core/facility-search-request/', {
      params: { search, search_type: searchType, branch: branchFilter || '' },
    })
    return data || []
  } catch (err) {
    return []
  }
}

export const getFacilitySearchRequestById = async (id) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetFacilitySearchRequestById(id)
  }
  try {
    const { data } = await api().get(`/api/core/facility-search-request/${id}/`)
    return data
  } catch (err) {
    return null
  }
}

export const createFacilitySearchRequest = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbCreateFacilitySearchRequest(data)
  }
  try {
    const { data: res } = await api().post('/api/core/facility-search-request/create/', data)
    return res
  } catch (err) {
    return {
      success: false,
      error: err?.response?.data?.error || getNetworkErrorMessage(err),
    }
  }
}

export const updateFacilitySearchRequest = async (id, data) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbUpdateFacilitySearchRequest(id, data)
  }
  try {
    await api().patch(`/api/core/facility-search-request/${id}/`, data)
    return { success: true }
  } catch (err) {
    return {
      success: false,
      error: err?.response?.data?.error || getNetworkErrorMessage(err),
    }
  }
}

// --- Employee Accounts ---
export const getEmployeeAccountProfiles = async (search = '', branchFilter = null) => {
  void branchFilter
  if (isElectron() && !(await useApiForData())) return await window.electronAPI.dbGetEmployeeAccountProfiles(search, branchFilter)
  try {
    const { data } = await api().get('/api/core/employee-accounts/profiles/', { params: { search, branch: '' } })
    return data || []
  } catch (err) {
    return []
  }
}

/** قائمة موظفين للعهدة: ملفات حسابات الموظفين + مستخدمي النظام (بدون تكرار بالاسم). */
export const getCustodyEmployeeOptions = async () => {
  const profiles = await getEmployeeAccountProfiles('', null)
  let users = []
  try {
    if (isElectron() && !(await useApiForData()) && window.electronAPI?.dbGetEmployees) {
      users = (await window.electronAPI.dbGetEmployees()) || []
    } else {
      const { data } = await api().get('/api/employees/')
      users = data?.results || data || []
    }
  } catch {
    users = []
  }

  const options = []
  const namesSeen = new Set()

  for (const p of profiles || []) {
    if (p.is_active === false || p.is_active === 0) continue
    const name = String(p.employee_name || '').trim()
    if (!name) continue
    const key = name.toLowerCase()
    if (namesSeen.has(key)) continue
    namesSeen.add(key)
    options.push({
      optionKey: `profile:${p.id}`,
      employee_profile_id: p.id,
      employee_id: p.employee_id || '',
      employee_name: name,
      label: name + (p.employee_id ? ` (${p.employee_id})` : ''),
      source: 'profile',
    })
  }

  for (const u of users || []) {
    if (u.is_active === false || u.is_active === 0) continue
    const name = String(u.username || '').trim()
    if (!name) continue
    const key = name.toLowerCase()
    if (namesSeen.has(key)) continue
    namesSeen.add(key)
    options.push({
      optionKey: `user:${u.id}`,
      employee_profile_id: '',
      employee_id: '',
      employee_name: name,
      label: `${name} (حساب نظام)`,
      source: 'user',
    })
  }

  return options.sort((a, b) => a.employee_name.localeCompare(b.employee_name, 'ar'))
}

export const createEmployeeAccountProfile = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) return await window.electronAPI.dbCreateEmployeeAccountProfile(data)
  try {
    const { data: res } = await api().post('/api/core/employee-accounts/profiles/', data)
    return res
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const updateEmployeeAccountProfile = async (id, payload) => {
  if (isElectron() && !(await useApiForData())) return await window.electronAPI.dbUpdateEmployeeAccountProfile(id, payload)
  try {
    await api().patch(`/api/core/employee-accounts/profiles/${id}/`, payload)
    return { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const deleteEmployeeAccountProfile = async (id) => {
  if (isElectron() && !(await useApiForData())) return await window.electronAPI.dbDeleteEmployeeAccountProfile(id)
  try {
    await api().delete(`/api/core/employee-accounts/profiles/${id}/`)
    return { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const getEmployeeAttendanceLogs = async (search = '', branchFilter = null) => {
  if (isElectron() && !(await useApiForData())) return await window.electronAPI.dbGetEmployeeAttendanceLogs(search, branchFilter)
  try {
    const { data } = await api().get('/api/core/employee-accounts/attendance/', { params: { search, branch: branchFilter || '' } })
    return data || []
  } catch (err) {
    return []
  }
}

export const createEmployeeAttendanceLog = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) return await window.electronAPI.dbCreateEmployeeAttendanceLog(data)
  try {
    const { data: res } = await api().post('/api/core/employee-accounts/attendance/', data)
    return res
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const updateEmployeeAttendanceLog = async (id, payload) => {
  if (isElectron() && !(await useApiForData())) return await window.electronAPI.dbUpdateEmployeeAttendanceLog(id, payload)
  try {
    await api().patch(`/api/core/employee-accounts/attendance/${id}/`, payload)
    return { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const getEmployeeCompensations = async (search = '', branchFilter = null) => {
  if (isElectron() && !(await useApiForData())) return await window.electronAPI.dbGetEmployeeCompensations(search, branchFilter)
  try {
    const { data } = await api().get('/api/core/employee-accounts/compensations/', { params: { search, branch: branchFilter || '' } })
    return data || []
  } catch (err) {
    return []
  }
}

export const createEmployeeCompensation = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) return await window.electronAPI.dbCreateEmployeeCompensation(data)
  try {
    const { data: res } = await api().post('/api/core/employee-accounts/compensations/', data)
    return res
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const updateEmployeeCompensation = async (id, payload) => {
  if (isElectron() && !(await useApiForData())) return await window.electronAPI.dbUpdateEmployeeCompensation(id, payload)
  try {
    await api().patch(`/api/core/employee-accounts/compensations/${id}/`, payload)
    return { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const deleteEmployeeCompensation = async (id) => {
  if (isElectron() && !(await useApiForData())) return await window.electronAPI.dbDeleteEmployeeCompensation(id)
  try {
    await api().delete(`/api/core/employee-accounts/compensations/${id}/`)
    return { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const getEmployeeHolidays = async () => {
  if (isElectron() && !(await useApiForData())) return await window.electronAPI.dbGetEmployeeHolidays()
  try {
    const { data } = await api().get('/api/core/employee-accounts/holidays/')
    return data || []
  } catch (err) {
    return []
  }
}

export const createEmployeeHoliday = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) return await window.electronAPI.dbCreateEmployeeHoliday(data)
  try {
    const { data: res } = await api().post('/api/core/employee-accounts/holidays/', data)
    return res
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const updateEmployeeHoliday = async (id, payload) => {
  if (isElectron() && !(await useApiForData())) return await window.electronAPI.dbUpdateEmployeeHoliday(id, payload)
  try {
    await api().patch(`/api/core/employee-accounts/holidays/${id}/`, payload)
    return { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const deleteEmployeeHoliday = async (id) => {
  if (isElectron() && !(await useApiForData())) return await window.electronAPI.dbDeleteEmployeeHoliday(id)
  try {
    await api().delete(`/api/core/employee-accounts/holidays/${id}/`)
    return { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const getEmployeeCustodyRecords = async ({ branchFilter = null, status = '' } = {}) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetEmployeeCustodyRecords(branchFilter, status)
  }
  try {
    const { data } = await api().get('/api/core/employee-custody/', {
      params: { branch: branchFilter || '', status: status || '' },
    })
    return data || []
  } catch (err) {
    return []
  }
}

export const createEmployeeCustodyRecord = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) return await window.electronAPI.dbCreateEmployeeCustodyRecord(data)
  try {
    const { data: res } = await api().post('/api/core/employee-custody/', data)
    return res
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const returnEmployeeCustodyRecord = async (id, payload = {}) => {
  const data = { ...payload, mark_returned: true }
  if (isElectron() && !(await useApiForData())) return await window.electronAPI.dbReturnEmployeeCustodyRecord(id, data)
  try {
    await api().patch(`/api/core/employee-custody/${id}/`, data)
    return { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const deleteEmployeeCustodyRecord = async (id) => {
  if (isElectron() && !(await useApiForData())) return await window.electronAPI.dbDeleteEmployeeCustodyRecord(id)
  try {
    await api().delete(`/api/core/employee-custody/${id}/`)
    return { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const getEmployeeCustodyAccounts = async ({ branchFilter = null, status = '' } = {}) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetEmployeeCustodyAccounts(branchFilter, status)
  }
  try {
    const { data } = await api().get('/api/core/employee-custody/accounts/', {
      params: { branch: branchFilter || '', status: status || '' },
    })
    return data || []
  } catch (err) {
    return []
  }
}

export const getEmployeeCustodyMovements = async (accountId) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetEmployeeCustodyMovements(accountId)
  }
  try {
    const { data } = await api().get(`/api/core/employee-custody/accounts/${encodeURIComponent(accountId)}/movements/`)
    return data || []
  } catch (err) {
    return []
  }
}

export const issueEmployeeCustody = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) return await window.electronAPI.dbIssueEmployeeCustody(data)
  try {
    const { data: res } = await api().post('/api/core/employee-custody/issue/', data)
    return res
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const settleEmployeeCustody = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) return await window.electronAPI.dbSettleEmployeeCustody(data)
  try {
    const { data: res } = await api().post('/api/core/employee-custody/settle/', data)
    return res
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const returnEmployeeCustody = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) return await window.electronAPI.dbReturnEmployeeCustody(data)
  try {
    const { data: res } = await api().post('/api/core/employee-custody/return/', data)
    return res
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const adjustCustodyRemainderToTreasury = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) return await window.electronAPI.dbAdjustCustodyRemainderToTreasury(data)
  try {
    const { data: res } = await api().post('/api/core/employee-custody/adjust-remainder/', data)
    return res
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const getEmployeePayrollCycles = async () => {
  if (isElectron() && !(await useApiForData())) return await window.electronAPI.dbGetEmployeePayrollCycles()
  try {
    const { data } = await api().get('/api/core/employee-accounts/payroll/cycles/')
    return data || []
  } catch (err) {
    return []
  }
}

export const getEmployeePayrollCycleLines = async (cycleId) => {
  if (isElectron() && !(await useApiForData())) return await window.electronAPI.dbGetEmployeePayrollCycleLines(cycleId)
  try {
    const { data } = await api().get(`/api/core/employee-accounts/payroll/cycles/${cycleId}/lines/`)
    return data || []
  } catch (err) {
    return []
  }
}

export const computeEmployeePayroll = async (payload) => {
  if (isElectron() && !(await useApiForData())) return await window.electronAPI.dbComputeEmployeePayroll(payload)
  try {
    const { data } = await api().post('/api/core/employee-accounts/payroll/compute/', payload)
    return data
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const finalizeEmployeePayrollCycle = async (cycleId) => {
  if (isElectron() && !(await useApiForData())) return await window.electronAPI.dbFinalizeEmployeePayrollCycle(cycleId)
  try {
    const { data } = await api().post(`/api/core/employee-accounts/payroll/cycles/${cycleId}/finalize/`)
    return data
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const reopenEmployeePayrollCycle = async (cycleId) => {
  if (isElectron() && !(await useApiForData())) return await window.electronAPI.dbReopenEmployeePayrollCycle(cycleId)
  try {
    const { data } = await api().post(`/api/core/employee-accounts/payroll/cycles/${cycleId}/reopen/`)
    return data
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const uploadPunchTimeFile = async (file, password = 'Tasaheal@1992', saveAttendance = false) => {
  const formData = new FormData()
  formData.append('file', file)
  formData.append('password', password)
  formData.append('save_attendance', saveAttendance ? '1' : '0')
  try {
    const base = getApiUrl()
    const token = localStorage.getItem('access_token')
    const headers = {}
    if (token) headers.Authorization = `Bearer ${token}`
    // Don't set Content-Type - browser sets multipart/form-data with boundary for FormData
    const { data } = await axios.post(
      `${base}/api/core/employee-accounts/punch-upload/`,
      formData,
      { timeout: 60000, headers }
    )
    return data
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

// --- Treasury ---
export const getTreasurySummary = async (branchFilter = null, options = {}) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetTreasurySummary(branchFilter)
  }
  try {
    const data = await dedupeRequest(`treasury-summary:${branchFilter || ''}`, async () => {
      const res = await api().get('/api/core/treasury/summary/', { params: { branch: branchFilter || '' } })
      return res.data
    })
    return data || { current_balance: 0, total_deposits: 0, total_expenses: 0, total_cash: 0, total_bank: 0, transactions_count: 0 }
  } catch (err) {
    if (options?.strict) throw err
    return { current_balance: 0, total_deposits: 0, total_expenses: 0, total_cash: 0, total_bank: 0, transactions_count: 0 }
  }
}

export const getTreasuryTransactions = async (search = '', branchFilter = null, options = {}) => {
  let rows = []
  if (isElectron() && !(await useApiForData())) {
    rows = await window.electronAPI.dbGetTreasuryTransactions(search, branchFilter)
  } else {
    try {
      rows = await dedupeRequest(`treasury-tx:${search || ''}:${branchFilter || ''}`, async () => {
        const { data } = await api().get('/api/core/treasury/transactions/', { params: { search, branch: branchFilter || '' } })
        return data || []
      })
    } catch (err) {
      if (options?.strict) throw err
      rows = []
    }
  }
  return (rows || []).map((r) => {
    const inferred = inferTreasurySection(r)
    const section = String(r?.section || '').trim() || inferred
    return { ...r, section }
  })
}

// Extra money accounts. Offline the desktop reads its synced copy; adding and renaming need the server.
export const getPaymentAccounts = async (branchFilter = null) => {
  if (isElectron() && !(await useApiForData())) {
    const rows = (await window.electronAPI.dbGetPaymentAccounts?.(branchFilter)) || []
    rememberAccountNames(rows)
    return rows
  }
  try {
    const { data } = await api().get('/api/core/payment-accounts/', { params: { branch: branchFilter || '' } })
    const rows = Array.isArray(data) ? data : []
    rememberAccountNames(rows)
    if (isElectron()) await window.electronAPI.dbSavePaymentAccounts?.(rows)
    return rows
  } catch {
    return []
  }
}

const paymentAccountRequest = async (request) => {
  try {
    const { data } = await request()
    return data
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const savePaymentAccount = (code, name) => paymentAccountRequest(() => (code
  ? api().patch(`/api/core/payment-accounts/${code}/`, { name })
  : api().post('/api/core/payment-accounts/', { name })))

export const deletePaymentAccount = (code) => paymentAccountRequest(() => api().delete(`/api/core/payment-accounts/${code}/`))

export const createTreasuryTransaction = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbCreateTreasuryTransaction(data)
  }
  try {
    const { data: res } = await api().post('/api/core/treasury/transactions/', data)
    return res
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

// --- إدارة المنتجات / المخزن: SQLite محلي (Electron) أو PostgreSQL عبر API ---
export const getInventoryProducts = async (search = '', branchFilter = null) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetInventoryProducts(search, branchFilter)
  }
  try {
    const { data } = await api().get('/api/core/inventory/products/', {
      params: { search: search || '', branch: branchFilter || '' },
    })
    return Array.isArray(data) ? data : []
  } catch (err) {
    return []
  }
}

/** تقدير تكلفة الشراء لكمية معيّنة بخصم FIFO (للعرض في شاشة البيع). */
export const getInventoryFifoCostEstimate = async (productId, qty, branchFilter = null) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetFifoCostForQuantity(productId, qty, branchFilter)
  }
  try {
    const { data } = await api().get('/api/core/inventory/fifo-cost/', {
      params: { product_id: productId || '', qty: qty ?? '', branch: branchFilter || '' },
    })
    return data && typeof data === 'object' ? data : { ok: false, fifo_cost: 0 }
  } catch (err) {
    const d = err?.response?.data
    const msg =
      (typeof d === 'object' && d && (d.error || d.detail)) ||
      getNetworkErrorMessage(err)
    return { ok: false, fifo_cost: 0, error: msg }
  }
}

export const createInventoryProduct = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbCreateInventoryProduct(data)
  }
  try {
    const { data: res } = await api().post('/api/core/inventory/products/create/', data)
    return res || { success: false }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const createInventoryLot = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbCreateInventoryLot(data)
  }
  try {
    const { data: res } = await api().post('/api/core/inventory/lots/create/', data)
    return res || { success: false }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const createInventorySalePending = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbCreateInventorySalePending(data)
  }
  try {
    const { data: res } = await api().post('/api/core/inventory/sales/pending/', data)
    return res || { success: false }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const getInventorySales = async (status = '', branchFilter = null, dateFrom = '', dateTo = '') => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetInventorySales(status, branchFilter, dateFrom, dateTo)
  }
  try {
    const { data } = await api().get('/api/core/inventory/sales/', {
      params: { status: status || '', branch: branchFilter || '', date_from: dateFrom || '', date_to: dateTo || '' },
    })
    return Array.isArray(data) ? data : []
  } catch (err) {
    return []
  }
}

/** مبيعات مع بنود كل عملية (لتقارير المبيعات). */
export const getInventorySalesWithLines = async (status = '', branchFilter = null, dateFrom = '', dateTo = '') => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetInventorySalesWithLines(status, branchFilter, dateFrom, dateTo)
  }
  try {
    const { data } = await api().get('/api/core/inventory/sales/', {
      params: {
        status: status || '',
        branch: branchFilter || '',
        date_from: dateFrom || '',
        date_to: dateTo || '',
        include_lines: '1',
      },
    })
    return Array.isArray(data) ? data : []
  } catch (err) {
    return []
  }
}

/** تجميع أصناف وكميات يوم معيّن (مبيعات معتمدة) — للتقفيل اليومي. */
export const getInventoryDayProductTotals = async (date, branchFilter = null) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetInventoryDayProductTotals(date, branchFilter)
  }
  try {
    const { data } = await api().get('/api/core/inventory/day-product-totals/', {
      params: { date: (date || '').slice(0, 10), branch: branchFilter || '' },
    })
    return Array.isArray(data?.items) ? data.items : []
  } catch (err) {
    return []
  }
}

export const getInventorySaleLines = async (saleId) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetInventorySaleLines(saleId)
  }
  try {
    const { data } = await api().get(`/api/core/inventory/sales/${saleId}/lines/`)
    return Array.isArray(data) ? data : []
  } catch (err) {
    return []
  }
}

export const createInventoryDailyClosing = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbCreateInventoryDailyClosing(data)
  }
  try {
    const { data: res } = await api().post('/api/core/inventory/daily-closing/', data)
    return res || { success: false }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const getInventoryDailyClosings = async (branchFilter = null) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetInventoryDailyClosings(branchFilter)
  }
  try {
    const { data } = await api().get('/api/core/inventory/daily-closings/', {
      params: { branch: branchFilter || '' },
    })
    return Array.isArray(data) ? data : []
  } catch (err) {
    return []
  }
}

export const updateInventoryProduct = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbUpdateInventoryProduct(data)
  }
  try {
    const { data: res } = await api().post('/api/core/inventory/products/update/', data)
    return res || { success: false }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const deleteInventoryProduct = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbDeleteInventoryProduct(data)
  }
  try {
    const { data: res } = await api().post('/api/core/inventory/products/delete/', data)
    return res || { success: false }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const getInventoryLots = async (productId, branchFilter = null) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetInventoryLots(productId, branchFilter)
  }
  try {
    const { data } = await api().get('/api/core/inventory/lots/', {
      params: { product_id: productId || '', branch: branchFilter || '' },
    })
    return Array.isArray(data) ? data : []
  } catch (err) {
    return []
  }
}

export const updateInventoryLot = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbUpdateInventoryLot(data)
  }
  try {
    const { data: res } = await api().post('/api/core/inventory/lots/update/', data)
    return res || { success: false }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const deleteInventoryLot = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbDeleteInventoryLot(data)
  }
  try {
    const { data: res } = await api().post('/api/core/inventory/lots/delete/', data)
    return res || { success: false }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

// --- Pending Treasury (طلبات إيداع/سحب معلقة - تظهر لكل الأجهزة عبر السيرفر) ---
export const getPendingTreasuryRequests = async (branchFilter = null) => {
  if (isElectron() && !(await useApiForData())) {
    const deposits = JSON.parse(localStorage.getItem('pending_treasury_deposits') || '[]')
    const withdrawals = JSON.parse(localStorage.getItem('pending_treasury_withdrawals') || '[]')
    return { deposits, withdrawals }
  }
  try {
    const data = await dedupeRequest(`treasury-pending:${branchFilter || ''}`, async () => {
      const res = await api().get('/api/core/treasury/pending/', { params: { branch: branchFilter || '' } })
      return res.data
    })
    return data || { deposits: [], withdrawals: [] }
  } catch (err) {
    return { deposits: [], withdrawals: [] }
  }
}

export const createPendingTreasuryRequest = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) {
    const type = (payload.type || payload.request_type || '').toLowerCase()
    const key = type === 'deposit' ? 'pending_treasury_deposits' : 'pending_treasury_withdrawals'
    const list = JSON.parse(localStorage.getItem(key) || '[]')
    const uctx = withUserContext({})
    const item = {
      id: payload.id || crypto.randomUUID?.() || `pt-${Date.now()}`,
      type,
      amount: Number(payload.amount),
      category: payload.category || '',
      payment_method: payload.payment_method || 'cash',
      notes: payload.notes || '',
      transaction_date: payload.transaction_date || '',
      from_page: payload.from_page || '',
      linked_module_key: payload.linked_module_key || '',
      linked_request_id: payload.linked_request_id || '',
      expense_item: payload.expense_item || '',
      expense_date: payload.expense_date || '',
      expense_notes: payload.expense_notes || '',
      created_at: new Date().toISOString(),
      created_by_user_id: payload.created_by_user_id ?? uctx.created_by_user_id ?? null,
      created_by_username: payload.created_by_username ?? uctx.created_by_username ?? null,
      branch: payload.branch ?? uctx.branch ?? '',
    }
    list.push(item)
    localStorage.setItem(key, JSON.stringify(list))
    return { success: true, id: item.id }
  }
  try {
    const { data: res } = await api().post('/api/core/treasury/pending/create/', data)
    return res
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

const parseFinanceExtraObject = (raw) => {
  try {
    if (!raw) return {}
    const obj = typeof raw === 'string' ? JSON.parse(raw) : raw
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? { ...obj } : {}
  } catch {
    return {}
  }
}

const updateFinanceExtraPayloadOnly = async (moduleKey, requestId, transformExtra) => {
  const detail = await getFinanceRequestDetails(moduleKey, requestId)
  if (!detail) return { success: false, error: 'الطلب غير موجود' }
  const current = parseFinanceExtraObject(detail.extra_payload)
  const next = transformExtra(current)
  if (next == null) return { success: true }
  const extraPayload = Object.keys(next).length ? JSON.stringify(next) : null
  return await upsertFinanceRequest({
    module_key: moduleKey,
    request_id: requestId,
    title: detail.title || '',
    customer_name: detail.customer_name || '',
    customer_phone: detail.customer_phone || '',
    customer_national_id: detail.customer_national_id || '',
    customer_address: detail.customer_address || '',
    price: detail.price || 0,
    paid_amount: detail.paid_amount || 0,
    branch: detail.branch,
    extra_payload: extraPayload,
  })
}

const promoteOfficePendingDailyWithholding = async (moduleKey, requestId) => {
  if (String(moduleKey || '').trim() !== 'office_service') return { success: true }
  return await updateFinanceExtraPayloadOnly(moduleKey, requestId, (extra) => {
    const pending = extra.pending_daily_withholding
    if (pending === undefined || pending === null || pending === '') return null
    extra.daily_withholding = pending
    if (extra.pending_daily_withholding_reason) {
      extra.daily_withholding_reason = extra.pending_daily_withholding_reason
    }
    delete extra.pending_daily_withholding
    delete extra.pending_daily_withholding_reason
    return extra
  })
}

const clearOfficePendingDailyWithholding = async (moduleKey, requestId, clearApproved = false) => {
  if (String(moduleKey || '').trim() !== 'office_service') return { success: true }
  return await updateFinanceExtraPayloadOnly(moduleKey, requestId, (extra) => {
    delete extra.pending_daily_withholding
    delete extra.pending_daily_withholding_reason
    if (clearApproved) {
      delete extra.daily_withholding
      delete extra.daily_withholding_reason
    }
    return extra
  })
}

export const approvePendingTreasuryRequest = async (req, branchFilter = null) => {
  const id = typeof req === 'string' ? req : req?.id
  if (isElectron() && !(await useApiForData())) {
    const r = typeof req === 'object' ? req : null
    if (!r) return { success: false, error: 'الطلب غير موجود' }
    let expenseRecorded = false
    if (r.type === 'withdrawal' && r.linked_module_key && r.linked_request_id && r.expense_item) {
      const expRes = await addFinanceExpense(r.linked_module_key, r.linked_request_id, {
        amount: r.amount,
        expense_item: r.expense_item,
        expense_date: r.expense_date || todayLocal(),
        notes: r.expense_notes || '',
        payment_method: r.payment_method || 'cash',
      })
      if (expRes?.success === false) return { success: false, error: expRes.error || 'فشل في إضافة المصروف' }
      // The expense above already took the money from the treasury; a second movement would take it twice.
      expenseRecorded = true
    }
    if (r.type === 'deposit' && String(r.linked_module_key || '').trim() === 'inventory_sale' && String(r.linked_request_id || '').trim()) {
      const inv = await window.electronAPI.dbApproveInventorySale(String(r.linked_request_id).trim())
      if (!inv?.success) return inv
    }
    if (r.type === 'deposit' && String(r.linked_module_key || '').trim() === 'marketing_order' && String(r.linked_request_id || '').trim() && window.electronAPI?.dbApproveMarketingCommissionPending) {
      const acc = await window.electronAPI.dbApproveMarketingCommissionPending(String(r.linked_request_id).trim(), Number(r.amount || 0), {
        transaction_date: r.transaction_date,
        notes: r.notes,
        branch: branchFilter || r.branch || null,
      })
      if (!acc?.success) return acc
    }
    const lkDep = String(r.linked_module_key || '').trim()
    const ridDep = String(r.linked_request_id || '').trim()
    if (
      r.type === 'deposit' &&
      ridDep &&
      (['pharmacy_license', 'pharmacy_licenses', 'legal_consultation', 'office_service'].includes(lkDep)) &&
      window.electronAPI?.dbAddFinancePayment
    ) {
      const payMk = lkDep === 'office_service' ? 'office_service' : lkDep
      const pendingAmt = Math.round(Number(r.amount || 0) * 100) / 100
      if (payMk === 'office_service' && pendingAmt <= 0.001) {
        let gross = 0
        try {
          const det = await getFinanceRequestDetails(payMk, ridDep)
          const extra = det?.extra_payload
            ? (typeof det.extra_payload === 'string' ? JSON.parse(det.extra_payload) : det.extra_payload)
            : {}
          gross = Math.max(
            0,
            Math.round(Number(extra?.submitted_paid_amount || extra?.pending_daily_withholding || 0) * 100) / 100,
          )
        } catch (_) {}
        if (gross > 0.001) {
          const linkNote = ` | office_service/${ridDep}`
          const baseNotes = String(r.notes || '').trim()
          const whNote = ` | مستقطعات يومية (${formatMoneyDisplay(gross)})`
          const fromPage = r.from_page ? ` (من صفحة ${r.from_page})` : ''
          const depRes = await createTreasuryTransaction({
            transaction_type: 'deposit',
            amount: gross,
            category: r.category || 'فواتير توفيق اوضاع',
            payment_method: r.payment_method || 'cash',
            notes: `${baseNotes}${whNote} | إيداع مدفوع — يُخصم بالمستقطعات (لا يُحسب في الرصيد/الربح)${fromPage}${linkNote}`,
            transaction_date: r.transaction_date || todayLocal(),
            branchFilter,
          })
          if (!depRes?.success) return depRes
          const payRes = await window.electronAPI.dbAddFinancePayment(payMk, ridDep, {
            amount: gross,
            payment_date: r.transaction_date || todayLocal(),
            payment_method: r.payment_method || 'cash',
            notes: `${r.notes || ''} (موافقة إيداع معلق — مستقطعات يومية)`.trim(),
            branch: branchFilter || r.branch || null,
            created_by_user_id: r.created_by_user_id ?? null,
            created_by_username: r.created_by_username ?? null,
            skip_treasury: true,
          })
          if (!payRes?.success) return payRes
        }
        await promoteOfficePendingDailyWithholding(payMk, ridDep)
      } else {
        const payRes = await window.electronAPI.dbAddFinancePayment(payMk, ridDep, {
          amount: pendingAmt,
          payment_date: r.transaction_date || todayLocal(),
          payment_method: r.payment_method || 'cash',
          notes: `${r.notes || ''} (موافقة إيداع معلق)`.trim(),
          branch: branchFilter || r.branch || null,
          created_by_user_id: r.created_by_user_id ?? null,
          created_by_username: r.created_by_username ?? null,
        })
        if (!payRes?.success) return payRes
        if (payMk === 'office_service') {
          await promoteOfficePendingDailyWithholding(payMk, ridDep)
        }
      }
    } else if (!expenseRecorded) {
      const txRes = await createTreasuryTransaction({
        transaction_type: r.type === 'deposit' ? 'deposit' : 'expense',
        amount: r.amount,
        category: r.category || (r.type === 'deposit' ? 'إيداع معتمد' : 'سحب معتمد'),
        payment_method: r.payment_method || 'cash',
        notes: (r.notes || '') + (r.from_page ? ` (من صفحة ${r.from_page})` : ''),
        transaction_date: r.transaction_date || todayLocal(),
        branchFilter,
      })
      if (!txRes?.success) return txRes
    }
    const key = r.type === 'deposit' ? 'pending_treasury_deposits' : 'pending_treasury_withdrawals'
    const list = JSON.parse(localStorage.getItem(key) || '[]').filter((x) => x.id !== id)
    localStorage.setItem(key, JSON.stringify(list))
    return { success: true }
  }
  try {
    const { data } = await api().post(`/api/core/treasury/pending/${id}/approve/`, { branch: branchFilter, branchFilter })
    return data || { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

const TREASURY_REJECTION_LOG_KEY = 'tasaheel.treasury_rejection_log.v1'
const TREASURY_REJECTION_DISMISSED_KEY = 'tasaheel.treasury_rejection.dismissedIds.v1'

/** رفض طلب خزنة معلق — يجب تمرير `reason` (نص سبب الرفض). */
export const rejectPendingTreasuryRequest = async (req, options = {}) => {
  const id = typeof req === 'string' ? req : req?.id
  const reason = (typeof options === 'string' ? options : options?.reason || '').trim()
  if (!reason) return { success: false, error: 'يجب إدخال سبب الرفض' }
  if (isElectron() && !(await useApiForData())) {
    const r = typeof req === 'object' ? req : null
    if (!r) return { success: false, error: 'الطلب غير موجود' }
    const pendKey = r.type === 'deposit' ? 'pending_treasury_deposits' : 'pending_treasury_withdrawals'
    const typ = String(r.type || r.request_type || '').toLowerCase()
    if (typ === 'deposit' && String(r.linked_module_key || '').trim() === 'inventory_sale' && String(r.linked_request_id || '').trim() && window.electronAPI?.dbRejectInventorySale) {
      try {
        await window.electronAPI.dbRejectInventorySale(String(r.linked_request_id).trim(), reason)
      } catch (_) {}
    }
    const list = JSON.parse(localStorage.getItem(pendKey) || '[]').filter((x) => x.id !== id)
    localStorage.setItem(pendKey, JSON.stringify(list))
    const logEntry = {
      id: (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `trj-${Date.now()}`,
      pending_request_id: id,
      request_type: r.type || r.request_type || '',
      amount: Number(r.amount || 0),
      category: r.category || '',
      payment_method: r.payment_method || 'cash',
      notes: r.notes || '',
      from_page: r.from_page || '',
      linked_module_key: r.linked_module_key || '',
      linked_request_id: r.linked_request_id || '',
      expense_item: r.expense_item || '',
      rejection_reason: reason,
      branch: r.branch || '',
      rejected_by_username: '',
      rejected_at: new Date().toISOString(),
    }
    const log = JSON.parse(localStorage.getItem(TREASURY_REJECTION_LOG_KEY) || '[]')
    log.unshift(logEntry)
    localStorage.setItem(TREASURY_REJECTION_LOG_KEY, JSON.stringify(log.slice(0, 250)))
    try {
      const typ = String(r.type || r.request_type || '').toLowerCase()
      const mk = (r.linked_module_key || '').trim()
      const rid = (r.linked_request_id || '').trim()
      if (typ === 'deposit' && mk && rid && mk !== 'inventory_sale') {
        await deleteFinanceRequest(mk, rid)
      }
    } catch (_) { /* فشل التعديل المحلي لا يمنع إتمام الرفض */ }
    return { success: true }
  }
  try {
    const { data } = await api().post(`/api/core/treasury/pending/${id}/reject/`, { reason })
    return data || { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

/** رفضات الخزنة المسجّلة — للعرض في صفحات المتابعة (`from_page` مثل pharmacy_licenses أو خدمات مكتبية). */
export const getTreasuryRejections = async (fromPage = '', branchFilter = null) => {
  if (isElectron() && !(await useApiForData())) {
    let list = JSON.parse(localStorage.getItem(TREASURY_REJECTION_LOG_KEY) || '[]')
    if (!Array.isArray(list)) list = []
    if (fromPage) list = list.filter((x) => (x.from_page || '') === fromPage)
    if (branchFilter && isDataBranchSlug(branchFilter)) {
      list = list.filter((x) => !x.branch || x.branch === branchFilter)
    }
    list.sort((a, b) => String(b.rejected_at || '').localeCompare(String(a.rejected_at || '')))
    return { items: list.slice(0, 100) }
  }
  try {
    const { data } = await api().get('/api/core/treasury/rejections/', {
      params: { from_page: fromPage || '', branch: branchFilter || '' },
    })
    return data || { items: [] }
  } catch {
    return { items: [] }
  }
}

export const getDismissedTreasuryRejectionIds = () => {
  try {
    const raw = localStorage.getItem(TREASURY_REJECTION_DISMISSED_KEY)
    const arr = raw ? JSON.parse(raw) : []
    return Array.isArray(arr) ? arr : []
  } catch {
    return []
  }
}

export const dismissTreasuryRejection = (rejectionId) => {
  if (!rejectionId) return
  try {
    const arr = getDismissedTreasuryRejectionIds()
    if (!arr.includes(rejectionId)) {
      arr.push(rejectionId)
      localStorage.setItem(TREASURY_REJECTION_DISMISSED_KEY, JSON.stringify(arr))
    }
  } catch (_) {}
}

export const filterUndismissedTreasuryRejections = (items) => {
  const dismissed = new Set(getDismissedTreasuryRejectionIds())
  return (items || []).filter((x) => x?.id && !dismissed.has(x.id))
}

// --- Central Finance ---
export const upsertFinanceRequest = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbUpsertFinanceRequest(data)
  }
  try {
    const { data: res } = await api().post('/api/core/finance/requests/upsert/', data)
    return res
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const getFinanceSummary = async (branchFilter = null, skipSync = false, options = {}) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetFinanceSummary(branchFilter)
  }
  try {
    const params = { branch: branchFilter || '' }
    if (skipSync) params.skip_sync = '1'
    const data = await dedupeRequest(`finance-summary:${branchFilter || ''}:${skipSync ? 1 : 0}`, async () => {
      const res = await api().get('/api/core/finance/dashboard/summary/', { params })
      return res.data
    })
    return data || { total_requests: 0, total_price: 0, total_paid: 0, total_remaining: 0, total_expenses: 0, total_service_expenses: 0, total_client_money_remaining_with_us: 0, net_profit: 0 }
  } catch (err) {
    if (options?.strict) throw err
    return { total_requests: 0, total_price: 0, total_paid: 0, total_remaining: 0, total_expenses: 0, total_service_expenses: 0, total_client_money_remaining_with_us: 0, net_profit: 0 }
  }
}

export const deleteFinanceRequest = async (moduleKey, requestId) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI?.dbDeleteFinanceRequest?.(moduleKey, requestId) ?? { success: false, error: 'غير متاح' }
  }
  try {
    await api().delete(`/api/core/finance/requests/${encodeURIComponent(moduleKey)}/${encodeURIComponent(requestId)}/`)
    return { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const getFinanceSectionsAccounts = async ({ section = 'الكل', dateFrom = '', dateTo = '', branchFilter = null } = {}) => {
  try {
    const params = {
      section: section || 'الكل',
      date_from: dateFrom || '',
      date_to: dateTo || '',
      branch: branchFilter || '',
    }
    const { data } = await api().get('/api/core/finance/sections-accounts/', { params })
    return data || { rows: [], totals: { requests_count: 0, paid_total: 0, expenses_total: 0, profit: 0 }, sections: [] }
  } catch (err) {
    return { rows: [], totals: { requests_count: 0, paid_total: 0, expenses_total: 0, profit: 0 }, sections: [] }
  }
}

export const getFinancePaymentsTotalInPeriod = async (dateFrom, dateTo, branchFilter = null) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetFinancePaymentsTotalInPeriod(dateFrom, dateTo, branchFilter)
  }
  try {
    const { data } = await api().get('/api/core/finance/payments-total-in-period/', {
      params: { date_from: dateFrom || '', date_to: dateTo || '', branch: branchFilter || '' },
    })
    return typeof data === 'number' ? data : 0
  } catch (err) {
    return 0
  }
}

export const getFinanceExpensesTotalInPeriod = async (dateFrom, dateTo, branchFilter = null) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetFinanceExpensesTotalInPeriod(dateFrom, dateTo, branchFilter)
  }
  try {
    const { data } = await api().get('/api/core/finance/expenses-total-in-period/', {
      params: { date_from: dateFrom || '', date_to: dateTo || '', branch: branchFilter || '' },
    })
    return typeof data === 'number' ? data : 0
  } catch (err) {
    return 0
  }
}

/** تقرير تقفيل الموظفين (سدادات/مصروفات الطلبات المالية حسب المستخدم والفترة). */
export const getFinanceProfitReport = async (dateFrom, dateTo, branchFilter = null) => {
  if (isElectron() && !(await useApiForData())) {
    if (typeof window.electronAPI?.dbGetFinanceProfitReport === 'function') {
      return await window.electronAPI.dbGetFinanceProfitReport(dateFrom, dateTo, branchFilter)
    }
  }
  try {
    const { data } = await api().get('/api/core/finance/profit-report/', {
      params: { date_from: dateFrom || '', date_to: dateTo || '', branch: branchFilter || '' },
    })
    return data || null
  } catch (err) {
    return null
  }
}

export const getEmployeeClosingReport = async ({ dateFrom, dateTo, username = '', branchFilter = null, lite = false } = {}) => {
  const payload = { dateFrom, dateTo, username, branchFilter, lite }
  if (isElectron() && !(await useApiForData())) {
    const r = await window.electronAPI?.dbGetEmployeeClosingReport?.(payload)
    return r && typeof r === 'object' ? r : null
  }
  try {
    const params = {
      date_from: (dateFrom || '').toString().slice(0, 10),
      date_to: (dateTo || '').toString().slice(0, 10),
      username: (username || '').trim(),
      branch: branchFilter || '',
    }
    if (lite) params.lite = '1'
    const { data } = await api().get('/api/core/finance/employee-closing/', { params })
    return data && typeof data === 'object' ? data : null
  } catch (_) {
    return null
  }
}

export const getMonthlyTargetsProgress = async (month = '', branchFilter = null) => {
  if (isElectron() && !(await useApiForData())) {
    const cached = await window.electronAPI.dbGetAppCache?.('monthly_targets_progress')
    return cached || { month: '', targets: {} }
  }
  try {
    const params = {}
    if (month) params.month = month
    if (branchFilter) params.branch = branchFilter
    const { data } = await api().get('/api/core/finance/monthly-targets/progress/', { params })
    if (isElectron() && window.electronAPI?.dbSetAppCache) {
      await window.electronAPI.dbSetAppCache('monthly_targets_progress', data || { month: '', targets: {} })
    }
    return data || { month: '', targets: {} }
  } catch (_) {
    if (isElectron() && window.electronAPI?.dbGetAppCache) {
      const cached = await window.electronAPI.dbGetAppCache('monthly_targets_progress')
      if (cached) return cached
    }
    return { month: '', targets: {} }
  }
}

export const getMonthlyTargetsSettings = async () => {
  if (isElectron() && !(await useApiForData())) {
    const cached = await window.electronAPI.dbGetAppCache?.('monthly_targets_settings')
    return cached || { monthly_targets: {} }
  }
  try {
    const { data } = await api().get('/api/manager/monthly-targets/')
    if (isElectron() && window.electronAPI?.dbSetAppCache) {
      await window.electronAPI.dbSetAppCache('monthly_targets_settings', data || { monthly_targets: {} })
    }
    return data || { monthly_targets: {} }
  } catch (err) {
    if (isElectron() && window.electronAPI?.dbGetAppCache) {
      const cached = await window.electronAPI.dbGetAppCache('monthly_targets_settings')
      if (cached) return cached
    }
    return { monthly_targets: {}, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const updateMonthlyTargetsSettings = async (monthlyTargets) => {
  try {
    const { data } = await api().post('/api/manager/monthly-targets/update/', { monthly_targets: monthlyTargets })
    return data || { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

/** قائمة إجراءات تصفير البيانات (مدير فقط) — يُملأ من السيرفر. */
export const getAdminDataResetActions = async () => {
  try {
    const { data } = await api().get('/api/core/admin/data-reset/')
    return Array.isArray(data?.actions) ? data.actions : []
  } catch {
    return []
  }
}

/** تنفيذ تصفير بيانات حسب معرّف الإجراء (مدير فقط). */
export const postAdminDataReset = async (action) => {
  try {
    const { data } = await api().post('/api/core/admin/data-reset/', { action })
    return data || { success: false, error: 'لا توجد استجابة من السيرفر' }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const getFinanceRequests = async (search = '', moduleKey = '', status = '', branchFilter = null, skipSync = false, options = {}) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetFinanceRequests(search, moduleKey, status, branchFilter)
  }
  try {
    const params = { search, module_key: moduleKey, status, branch: branchFilter || '' }
    if (skipSync) params.skip_sync = '1'
    const data = await dedupeRequest(
      `finance-reqs:${search || ''}:${moduleKey || ''}:${status || ''}:${branchFilter || ''}:${skipSync ? 1 : 0}`,
      async () => {
        const res = await api().get('/api/core/finance/requests/', { params })
        return res.data || []
      }
    )
    return (data || []).map((r) => {
      const s = String(r?.status || '').trim().toLowerCase()
      const cancelled = s === 'cancelled' || s === 'ملغي'
      if (!cancelled) return r
      return {
        ...r,
        status: 'cancelled',
        price: 0,
        paid_amount: 0,
        remaining_amount: 0,
        extra_payload: null,
      }
    })
  } catch (err) {
    if (options?.strict) throw err
    return []
  }
}

export const getFinanceRequestDetails = async (moduleKey, requestId) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetFinanceRequestDetails(moduleKey, requestId)
  }
  try {
    const { data } = await api().get(`/api/core/finance/requests/${moduleKey}/${requestId}/`)
    return data
  } catch (err) {
    return null
  }
}

export const addFinancePayment = async (moduleKey, requestId, payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbAddFinancePayment(moduleKey, requestId, data)
  }
  try {
    const { data: res } = await api().post(`/api/core/finance/requests/${moduleKey}/${requestId}/pay/`, data)
    return res
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const addFinanceExpense = async (moduleKey, requestId, payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbAddFinanceExpense(moduleKey, requestId, data)
  }
  try {
    const { data: res } = await api().post(`/api/core/finance/requests/${moduleKey}/${requestId}/expense/`, data)
    return res
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const deleteFinancePayment = async (paymentId) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI?.dbDeleteFinancePayment?.(paymentId) ?? { success: false, error: 'غير متاح' }
  }
  try {
    await api().delete(`/api/core/finance/payments/${paymentId}/`)
    return { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const updateFinancePayment = async (paymentId, payload) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI?.dbUpdateFinancePayment?.(paymentId, payload) ?? { success: false, error: 'غير متاح' }
  }
  try {
    await api().patch(`/api/core/finance/payments/${paymentId}/`, payload)
    return { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const deleteFinanceExpense = async (expenseId) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI?.dbDeleteFinanceExpense?.(expenseId) ?? { success: false, error: 'غير متاح' }
  }
  try {
    await api().delete(`/api/core/finance/expenses/${expenseId}/`)
    return { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const updateFinanceExpense = async (expenseId, payload) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI?.dbUpdateFinanceExpense?.(expenseId, payload) ?? { success: false, error: 'غير متاح' }
  }
  try {
    await api().patch(`/api/core/finance/expenses/${expenseId}/`, payload)
    return { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const clearFinanceRequests = async () => {
  // في Electron قد تكون القراءة من المحلي أو من الـ API حسب الحالة.
  // لازم نعتبر النجاح بناءً على المصدر النشِط فعلاً حتى لا ترجع الطلبات بعد الريفرش.
  if (isElectron()) {
    const readingFromApi = await useApiForData()
    let localRes = null
    let apiRes = null

    if (window.electronAPI?.dbClearFinanceRequests) {
      try {
        localRes = await window.electronAPI.dbClearFinanceRequests()
      } catch (err) {
        localRes = { success: false, error: err?.message || 'فشل المسح المحلي' }
      }
    }

    try {
      const { data } = await api().post('/api/core/finance/requests/clear/')
      apiRes = data || { success: true }
    } catch (err) {
      apiRes = { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
    }

    const hasRealBackendSession =
      !!(localStorage.getItem('access_token') || '').trim() &&
      (localStorage.getItem('access_token') !== 'demo-offline')

    // مهم: لو الجلسة متصلة بسيرفر، يجب نجاح مسح السيرفر أيضاً؛
    // وإلا سترجع الطلبات مرة أخرى بعد أي مزامنة/تحديث.
    const activeSuccess = readingFromApi ? !!apiRes?.success : !!localRes?.success
    const remoteRequiredButFailed = hasRealBackendSession && !apiRes?.success
    if (activeSuccess && !remoteRequiredButFailed) {
      return {
        success: true,
        deleted_counts: {
          ...(localRes?.deleted_counts || {}),
          ...(apiRes?.deleted_counts || {}),
        },
      }
    }
    if (activeSuccess && remoteRequiredButFailed) {
      return {
        success: false,
        error: apiRes?.error || 'تم المسح محليًا فقط، لكن فشل مسح السيرفر؛ ستعود الطلبات بعد المزامنة.',
      }
    }
    return {
      success: false,
      error: readingFromApi
        ? (apiRes?.error || 'فشل مسح الطلبات من السيرفر')
        : (localRes?.error || 'فشل مسح الطلبات من قاعدة البيانات المحلية'),
    }
  }

  try {
    const { data } = await api().post('/api/core/finance/requests/clear/')
    return data || { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const deleteTreasuryTransaction = async (txId, options = {}) => {
  const purgeScope = options.purgeScope || 'auto'
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI?.dbDeleteTreasuryTransaction?.(txId, purgeScope) ?? { success: false, error: 'غير متاح' }
  }
  try {
    await api().delete(`/api/core/treasury/transactions/${txId}/`, { params: { purge_scope: purgeScope } })
    if (isElectron()) {
      try {
        await window.electronAPI?.dbDeleteTreasuryTransaction?.(txId, purgeScope)
      } catch (_) { /* مزامنة نسخة sqlite المحلية */ }
    }
    return { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const updateTreasuryTransaction = async (txId, payload) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI?.dbUpdateTreasuryTransaction?.(txId, payload) ?? { success: false, error: 'غير متاح' }
  }
  try {
    await api().patch(`/api/core/treasury/transactions/${txId}/`, payload)
    return { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const clearTreasuryTransactions = async () => {
  if (isElectron() && !(await useApiForData())) {
    // In local Electron mode, pending treasury requests are kept in localStorage.
    try {
      localStorage.removeItem('pending_treasury_deposits')
      localStorage.removeItem('pending_treasury_withdrawals')
      localStorage.removeItem(TREASURY_REJECTION_LOG_KEY)
      localStorage.removeItem(TREASURY_REJECTION_DISMISSED_KEY)
    } catch (_) {}
    if (window.electronAPI?.dbClearTreasuryTransactions) {
      return await window.electronAPI.dbClearTreasuryTransactions()
    }
  }
  try {
    const { data } = await api().post('/api/core/treasury/transactions/clear/')
    return data || { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

// --- Pharmacy Licenses Search ---
const NON_LICENSE_RECORD_TYPES = new Set(['نقل ملكية', 'تجديد مدة سريان مخزن', 'استخراج بدل فاقد', 'رسم هندسي', 'إلغاء ترخيص', 'استشارات قانونية'])

const paginateLicenseList = (list, options = {}) => {
  let items = Array.isArray(list) ? list : []
  if (options?.licensesOnly) {
    items = items.filter((row) => {
      const type = String(row?.license_type || '').trim()
      return !NON_LICENSE_RECORD_TYPES.has(type) && !type.startsWith('تعديل رسم هندسي')
    })
  }
  if (!options?.limit) return items
  const limit = Math.min(Math.max(Number(options.limit) || 40, 1), 200)
  const offset = Math.max(Number(options.offset) || 0, 0)
  return { items: items.slice(offset, offset + limit), total: items.length, limit, offset }
}

export const getPharmacyLicenses = async (search = '', branchFilter = null, licenseType = null, options = {}) => {
  try {
    if (isElectron() && !(await useApiForData())) {
      const local = (await window.electronAPI.dbGetPharmacyLicenses(search, branchFilter, licenseType)) || []
      return paginateLicenseList(local, options)
    }
    const params = { search, branch: branchFilter || '' }
    if (licenseType) params.license_type = licenseType
    // Files come back as short references; open a record through getPharmacyLicense() before editing it.
    if (options?.lite) params.lite = '1'
    else params.view = 'summary'
    if (options?.licensesOnly) params.licenses_only = '1'
    if (options?.limit) {
      params.limit = String(options.limit)
      params.offset = String(options.offset || 0)
    }
    const { data } = await api().get('/api/core/pharmacy-licenses/', { params })
    if (options?.limit) {
      if (Array.isArray(data)) return paginateLicenseList(data, options)
      return {
        items: Array.isArray(data?.items) ? data.items : [],
        total: Number(data?.total || 0),
        limit: Number(data?.limit || options.limit),
        offset: Number(data?.offset || options.offset || 0),
      }
    }
    return data || []
  } catch (err) {
    if (options?.strict) throw err
    return options?.limit ? { items: [], total: 0, limit: Number(options.limit) || 40, offset: Number(options.offset) || 0 } : []
  }
}

// --- Marketing Orders ---
export const getMarketingOrders = async (search = '', branchFilter = null) => {
  try {
    if (isElectron() && !(await useApiForData())) {
      return (await window.electronAPI.dbGetMarketingOrders(search, branchFilter)) || []
    }
    const { data } = await api().get('/api/core/marketing-orders/', { params: { search, branch: branchFilter || '' } })
    return data || []
  } catch { return [] }
}

export const createMarketingOrder = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbCreateMarketingOrder(data)
  }
  try {
    const { data: res } = await api().post('/api/core/marketing-orders/create/', data)
    return res
  } catch (err) { return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) } }
}

export const updateMarketingOrder = async (id, payload) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbUpdateMarketingOrder(id, payload)
  }
  try {
    await api().patch(`/api/core/marketing-orders/${id}/`, payload)
    return { success: true }
  } catch (err) { return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) } }
}

// --- Certificates ---
export const getCertificates = async (search = '', branchFilter = null) => {
  try {
    if (isElectron() && !(await useApiForData())) {
      return (await window.electronAPI.dbGetCertificates(search, branchFilter)) || []
    }
    const { data } = await api().get('/api/core/certificates/', { params: { search, branch: branchFilter || '' } })
    return data || []
  } catch { return [] }
}

export const createCertificateRecord = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbCreateCertificate(data)
  }
  try {
    const { data: res } = await api().post('/api/core/certificates/create/', data)
    return res
  } catch (err) { return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) } }
}

export const updateCertificateRecord = async (id, payload) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbUpdateCertificate(id, payload)
  }
  try {
    await api().patch(`/api/core/certificates/${id}/`, payload)
    return { success: true }
  } catch (err) { return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) } }
}

// --- Legal Consultations ---
export const getLegalConsultations = async (search = '', branchFilter = null) => {
  try {
    if (isElectron() && !(await useApiForData())) {
      return (await window.electronAPI.dbGetLegalConsultations(search, branchFilter)) || []
    }
    const { data } = await api().get('/api/core/legal-consultations/', { params: { search, branch: branchFilter || '' } })
    return data || []
  } catch { return [] }
}

export const createLegalConsultation = async (payload) => {
  const data = withUserContext(payload)
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbCreateLegalConsultation(data)
  }
  try {
    const { data: res } = await api().post('/api/core/legal-consultations/create/', data)
    return res
  } catch (err) { return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) } }
}

export const updateLegalConsultation = async (id, payload) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbUpdateLegalConsultation(id, payload)
  }
  try {
    await api().patch(`/api/core/legal-consultations/${id}/`, payload)
    return { success: true }
  } catch (err) { return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) } }
}

export const getOfficeWarehouse = async () => {
  try {
    const { data } = await api().get('/api/core/office-warehouse/')
    return data || { items: [], lots: [], movements: [] }
  } catch (err) {
    return { items: [], lots: [], movements: [], error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const getOfficeWarehouseStock = async () => {
  try {
    const { data } = await api().get('/api/core/office-warehouse/stock/')
    return Array.isArray(data?.items) ? data.items : []
  } catch {
    return []
  }
}

export const addOfficeWarehouseItem = async (payload) => {
  try {
    const body = typeof payload === 'string' ? { name: payload } : (payload || {})
    const { data } = await api().post('/api/core/office-warehouse/items/', withUserContext(body))
    return data
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const updateOfficeWarehouseItem = async (payload) => {
  try {
    const { data } = await api().post('/api/core/office-warehouse/items/update/', withUserContext(payload))
    return data
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const updateOfficeWarehouseLot = async (payload) => {
  try {
    const { data } = await api().post('/api/core/office-warehouse/lots/update/', withUserContext(payload))
    return data
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const getOfficeWarehouseReport = async (dateFrom = '', dateTo = '') => {
  try {
    const { data } = await api().get('/api/core/office-warehouse/report/', {
      params: { from: dateFrom || '', to: dateTo || '' },
    })
    return data || { totals: {}, products: [], sales: [] }
  } catch (err) {
    return { totals: {}, products: [], sales: [], error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const receiveOfficeWarehouse = async (payload) => {
  try {
    const { data } = await api().post('/api/core/office-warehouse/receive/', withUserContext(payload))
    return data
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const getFinanceRequestTransactions = async (moduleKey, requestId) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetFinanceRequestTransactions(moduleKey, requestId)
  }
  try {
    const { data } = await api().get(`/api/core/finance/requests/${moduleKey}/${requestId}/transactions/`)
    return data || { payments: [], expenses: [], totals: { total_payments: 0, total_expenses: 0, client_money_remaining_with_us: 0 } }
  } catch (err) {
    return { payments: [], expenses: [], totals: { total_payments: 0, total_expenses: 0, client_money_remaining_with_us: 0 } }
  }
}
