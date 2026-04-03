/**
 * Unified data API: uses Electron IPC when available, otherwise REST API.
 * Both Desktop and Web share the same PostgreSQL via Backend when configured.
 */
import axios from 'axios'
import { formatHistoryDisplayLabel } from '../utils/customerServiceLabels'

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
    timeout: 15000,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  })
  // معالجة 401: تجديد التوكن أو رسالة واضحة
  instance.interceptors.response.use(
    (res) => res,
    async (err) => {
      const orig = err.config
      if (err?.response?.status === 401 && !orig._retry) {
        orig._retry = true
        const t = localStorage.getItem('access_token')
        if (t === 'demo-offline') {
          return Promise.reject(Object.assign(new Error('السيرفر يعمل الآن. سجّل الخروج ثم سجّل الدخول مرة أخرى لتحديث الجلسة.'), { response: err.response }))
        }
        const refresh = localStorage.getItem('refresh_token')
        if (!refresh) {
          return Promise.reject(Object.assign(new Error('انتهت الجلسة. سجّل الدخول مرة أخرى.'), { response: err.response }))
        }
        try {
          const { data } = await axios.post(`${base || ''}/api/auth/refresh/`, { refresh }, { headers: { 'Content-Type': 'application/json' } })
          localStorage.setItem('access_token', data.access)
          if (typeof window !== 'undefined' && window.electronAPI) window.electronAPI.authSetToken(data.access)
          orig.headers.Authorization = `Bearer ${data.access}`
          return instance.request(orig)
        } catch (e) {
          return Promise.reject(Object.assign(new Error('انتهت الجلسة. سجّل الدخول مرة أخرى.'), { response: err.response }))
        }
      }
      return Promise.reject(err)
    }
  )
  return instance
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
const useApiForData = async () => {
  if (!isElectron()) return true
  if (typeof localStorage !== 'undefined' && localStorage.getItem(PREFER_API_KEY) === '1') return true
  if (_useApiCache !== null) return _useApiCache
  _useApiCache = await window.electronAPI.dbInitFailed()
  return _useApiCache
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
  const price = Math.round(Number(payload?.price || 0) * 100) / 100
  const paidAmount = Math.round(Number(payload?.paid_amount || 0) * 100) / 100
  const customerName = extractFinanceCustomerName(payload, moduleKey)
  const contact = extractFinanceContact(payload, moduleKey)
  return await upsertFinanceRequest({
    module_key: moduleKey,
    request_id: requestId,
    title,
    customer_name: customerName,
    customer_phone: contact.phone || '',
    customer_national_id: contact.national_id || '',
    customer_address: contact.address || '',
    price,
    paid_amount: paidAmount,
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
  const n = (name || '').trim()
  const p = (phone || '').trim()
  const nid = (nationalId || '').trim()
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
    const filtered = rows.filter((r) => {
      let ok = true
      if (n.length >= 2) ok = ok && norm(r.customer_name || '').includes(nNorm)
      if (pNorm.length >= 5) ok = ok && normPhone(r.customer_phone || '').includes(pNorm)
      if (nidNorm.length >= 3) ok = ok && String(r.customer_national_id || '').includes(nidNorm)
      return ok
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
    const searchToken =
      n.length >= 2 ? n : pDigits.length >= 5 ? pDigits : nid.length >= 3 ? nid : ''
    if (!searchToken) return { has_prior_services: false, items: [], summary: [] }
    try {
      const rows = await window.electronAPI.dbGetFinanceRequests(searchToken, '', '', branch || null)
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
  const data = withUserContext(licenseData)
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbCreatePharmacyLicense(data)
  }
  const { data: res } = await api().post('/api/core/pharmacy-licenses/create/', data)
  return res
}

export const updatePharmacyLicense = async (id, data) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbUpdatePharmacyLicense(id, data)
  }
  const res = await api().patch(`/api/core/pharmacy-licenses/${id}/`, data)
  return { success: res.data?.success !== false }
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
    const { data } = await api().get('/api/core/alerts/due/', { params: { days: params.days ?? 90, branch: params.branch ?? '' } })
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
  try {
    const { data } = await api().get('/api/core/manager-registration-pharmacy/', {
      params: { branch: branchFilter || '' },
    })
    return data || []
  } catch {
    return []
  }
}

export const createManagerRegistrationPharmacy = async (payload) => {
  const data = withUserContext(payload)
  const { data: res } = await api().post('/api/core/manager-registration-pharmacy/create/', data)
  return res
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
  if (isElectron() && !(await useApiForData())) return await window.electronAPI.dbGetEmployeeAccountProfiles(search, branchFilter)
  try {
    const { data } = await api().get('/api/core/employee-accounts/profiles/', { params: { search, branch: branchFilter || '' } })
    return data || []
  } catch (err) {
    return []
  }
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
export const getTreasurySummary = async (branchFilter = null) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetTreasurySummary(branchFilter)
  }
  try {
    const { data } = await api().get('/api/core/treasury/summary/', { params: { branch: branchFilter || '' } })
    return data || { current_balance: 0, total_deposits: 0, total_expenses: 0, total_cash: 0, total_bank: 0, transactions_count: 0 }
  } catch (err) {
    return { current_balance: 0, total_deposits: 0, total_expenses: 0, total_cash: 0, total_bank: 0, transactions_count: 0 }
  }
}

export const getTreasuryTransactions = async (search = '', branchFilter = null) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetTreasuryTransactions(search, branchFilter)
  }
  try {
    const { data } = await api().get('/api/core/treasury/transactions/', { params: { search, branch: branchFilter || '' } })
    return data || []
  } catch (err) {
    return []
  }
}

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

// --- Pending Treasury (طلبات إيداع/سحب معلقة - تظهر لكل الأجهزة عبر السيرفر) ---
export const getPendingTreasuryRequests = async (branchFilter = null) => {
  if (isElectron() && !(await useApiForData())) {
    const deposits = JSON.parse(localStorage.getItem('pending_treasury_deposits') || '[]')
    const withdrawals = JSON.parse(localStorage.getItem('pending_treasury_withdrawals') || '[]')
    return { deposits, withdrawals }
  }
  try {
    const { data } = await api().get('/api/core/treasury/pending/', { params: { branch: branchFilter || '' } })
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

export const approvePendingTreasuryRequest = async (req, branchFilter = null) => {
  const id = typeof req === 'string' ? req : req?.id
  if (isElectron() && !(await useApiForData())) {
    const r = typeof req === 'object' ? req : null
    if (!r) return { success: false, error: 'الطلب غير موجود' }
    if (r.type === 'withdrawal' && r.linked_module_key && r.linked_request_id && r.expense_item) {
      const expRes = await addFinanceExpense(r.linked_module_key, r.linked_request_id, {
        amount: r.amount,
        expense_item: r.expense_item,
        expense_date: r.expense_date || new Date().toISOString().slice(0, 10),
        notes: r.expense_notes || '',
      })
      if (expRes?.success === false) return { success: false, error: expRes.error || 'فشل في إضافة المصروف' }
    }
    const txRes = await createTreasuryTransaction({
      transaction_type: r.type === 'deposit' ? 'deposit' : 'expense',
      amount: r.amount,
      category: r.category || (r.type === 'deposit' ? 'إيداع معتمد' : 'سحب معتمد'),
      payment_method: r.payment_method || 'cash',
      notes: (r.notes || '') + (r.from_page ? ` (من صفحة ${r.from_page})` : ''),
      transaction_date: r.transaction_date || new Date().toISOString().slice(0, 10),
      branchFilter,
    })
    if (!txRes?.success) return txRes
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
      if (typ === 'deposit' && mk && rid) {
        const amt = Number(r.amount || 0)
        if (amt > 0) {
          const detail = await getFinanceRequestDetails(mk, rid)
          if (detail && detail.paid_amount != null) {
            const newPaid = Math.max(0, Math.round((Number(detail.paid_amount) - amt) * 100) / 100)
            const price = Number(detail.price || 0)
            await upsertFinanceRequest({
              module_key: mk,
              request_id: rid,
              title: detail.title || '',
              customer_name: detail.customer_name || '',
              customer_phone: detail.customer_phone || '',
              customer_national_id: detail.customer_national_id || '',
              customer_address: detail.customer_address || '',
              price,
              paid_amount: newPaid,
              branch: detail.branch,
            })
          }
        }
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
    if (branchFilter && ['tagamoa', 'giza'].includes(branchFilter)) {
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

export const getFinanceSummary = async (branchFilter = null, skipSync = false) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetFinanceSummary(branchFilter)
  }
  try {
    const params = { branch: branchFilter || '' }
    if (skipSync) params.skip_sync = '1'
    const { data } = await api().get('/api/core/finance/dashboard/summary/', { params })
    return data || { total_requests: 0, total_price: 0, total_paid: 0, total_remaining: 0, total_expenses: 0, total_client_money_remaining_with_us: 0 }
  } catch (err) {
    return { total_requests: 0, total_price: 0, total_paid: 0, total_remaining: 0, total_expenses: 0, total_client_money_remaining_with_us: 0 }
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

export const getFinanceRequests = async (search = '', moduleKey = '', status = '', branchFilter = null, skipSync = false) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI.dbGetFinanceRequests(search, moduleKey, status, branchFilter)
  }
  try {
    const params = { search, module_key: moduleKey, status, branch: branchFilter || '' }
    if (skipSync) params.skip_sync = '1'
    const { data } = await api().get('/api/core/finance/requests/', { params })
    return data || []
  } catch (err) {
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
  if (isElectron() && !(await useApiForData()) && window.electronAPI?.dbClearFinanceRequests) {
    return await window.electronAPI.dbClearFinanceRequests()
  }
  try {
    const { data } = await api().post('/api/core/finance/requests/clear/')
    return data || { success: true }
  } catch (err) {
    return { success: false, error: err?.response?.data?.error || getNetworkErrorMessage(err) }
  }
}

export const deleteTreasuryTransaction = async (txId) => {
  if (isElectron() && !(await useApiForData())) {
    return await window.electronAPI?.dbDeleteTreasuryTransaction?.(txId) ?? { success: false, error: 'غير متاح' }
  }
  try {
    await api().delete(`/api/core/treasury/transactions/${txId}/`)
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
export const getPharmacyLicenses = async (search = '', branchFilter = null, licenseType = null) => {
  try {
    if (isElectron() && !(await useApiForData())) {
      return (await window.electronAPI.dbGetPharmacyLicenses(search, branchFilter, licenseType)) || []
    }
    const params = { search, branch: branchFilter || '' }
    if (licenseType) params.license_type = licenseType
    const { data } = await api().get('/api/core/pharmacy-licenses/', { params })
    return data || []
  } catch { return [] }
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
