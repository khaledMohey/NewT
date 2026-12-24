/**
 * مزامنة الجداول الموسّعة (طلبات تسويق، شهادات، موظفين، …) عبر REST API.
 * تُستخدم عند دفع/سحب sync_queue وعند المزامنة الكاملة.
 */

const EXTENDED_TABLES = new Set([
  'marketing_orders', 'certificates', 'legal_consultations',
  'pharmacy_marketing_sale', 'preliminary_inspection_sale',
  'licensed_warehouse_marketing', 'place_warehouse_marketing',
  'clinic_medical_center_marketing', 'pharmacist_registration',
  'engineering_drawing_request', 'facility_search_request',
  'manager_registration_pharmacy', 'office_service_types',
  'employee_accounts_profiles', 'employee_attendance_logs',
  'employee_compensations', 'employee_holidays',
  'employee_custody_records', 'employee_custody_accounts',
  'employee_custody_movements', 'employee_custody_issue',
  'employee_custody_settle', 'employee_custody_return', 'employee_custody_adjust',
  'finance_payment_transactions', 'finance_expense_transactions',
])

const PULL_ENDPOINTS = [
  { key: 'marketing_orders', url: '/api/core/marketing-orders/', apply: 'marketing_orders' },
  { key: 'certificates', url: '/api/core/certificates/', apply: 'certificates' },
  { key: 'legal_consultations', url: '/api/core/legal-consultations/', apply: 'legal_consultations' },
  { key: 'pharmacy_marketing_sale', url: '/api/core/pharmacy-marketing-sale/', apply: 'pharmacy_marketing_sale' },
  { key: 'preliminary_inspection_sale', url: '/api/core/preliminary-inspection/', apply: 'preliminary_inspection_sale' },
  { key: 'licensed_warehouse_marketing', url: '/api/core/licensed-warehouse-marketing/', apply: 'licensed_warehouse_marketing' },
  { key: 'place_warehouse_marketing', url: '/api/core/place-warehouse-marketing/', apply: 'place_warehouse_marketing' },
  { key: 'clinic_medical_center_marketing', url: '/api/core/clinic-medical-center-marketing/', apply: 'clinic_medical_center_marketing' },
  { key: 'pharmacist_registration', url: '/api/core/pharmacist-registration/', apply: 'pharmacist_registration' },
  { key: 'engineering_drawing_request', url: '/api/core/engineering-drawing-request/', apply: 'engineering_drawing_request' },
  { key: 'facility_search_request', url: '/api/core/facility-search-request/', apply: 'facility_search_request' },
  { key: 'manager_registration_pharmacy', url: '/api/core/manager-registration-pharmacy/', apply: 'manager_registration_pharmacy' },
  { key: 'office_service_types', url: '/api/core/office-service-types/', apply: 'office_service_types' },
  { key: 'employee_profiles', url: '/api/core/employee-accounts/profiles/', apply: 'employee_accounts_profiles' },
  { key: 'employee_attendance', url: '/api/core/employee-accounts/attendance/', apply: 'employee_attendance_logs' },
  { key: 'employee_compensations', url: '/api/core/employee-accounts/compensations/', apply: 'employee_compensations' },
  { key: 'employee_holidays', url: '/api/core/employee-accounts/holidays/', apply: 'employee_holidays' },
  { key: 'employee_custody_accounts', url: '/api/core/employee-custody/accounts/', apply: 'employee_custody_accounts' },
]

function pushRoute(tbl, op, payload) {
  const p = payload || {}
  const id = p.id || p.record_id
  switch (tbl) {
    case 'marketing_orders':
      if (op === 'insert') return { method: 'post', url: '/api/core/marketing-orders/create/', body: p }
      if (op === 'update') return { method: 'patch', url: `/api/core/marketing-orders/${encodeURIComponent(id)}/`, body: p }
      return null
    case 'certificates':
      if (op === 'insert') return { method: 'post', url: '/api/core/certificates/create/', body: p }
      if (op === 'update') return { method: 'patch', url: `/api/core/certificates/${encodeURIComponent(id)}/`, body: p }
      return null
    case 'legal_consultations':
      if (op === 'insert') return { method: 'post', url: '/api/core/legal-consultations/create/', body: p }
      if (op === 'update') return { method: 'patch', url: `/api/core/legal-consultations/${encodeURIComponent(id)}/`, body: p }
      return null
    case 'pharmacy_marketing_sale':
      if (op === 'insert') return { method: 'post', url: '/api/core/pharmacy-marketing-sale/create/', body: p }
      if (op === 'update') return { method: 'patch', url: `/api/core/pharmacy-marketing-sale/${encodeURIComponent(id)}/`, body: p }
      return null
    case 'preliminary_inspection_sale':
      if (op === 'insert') return { method: 'post', url: '/api/core/preliminary-inspection/create/', body: p }
      if (op === 'update') return { method: 'patch', url: `/api/core/preliminary-inspection/${encodeURIComponent(id)}/`, body: p }
      return null
    case 'licensed_warehouse_marketing':
      if (op === 'insert') return { method: 'post', url: '/api/core/licensed-warehouse-marketing/create/', body: p }
      if (op === 'update') return { method: 'patch', url: `/api/core/licensed-warehouse-marketing/${encodeURIComponent(id)}/`, body: p }
      return null
    case 'place_warehouse_marketing':
      if (op === 'insert') return { method: 'post', url: '/api/core/place-warehouse-marketing/create/', body: p }
      if (op === 'update') return { method: 'patch', url: `/api/core/place-warehouse-marketing/${encodeURIComponent(id)}/`, body: p }
      return null
    case 'clinic_medical_center_marketing':
      if (op === 'insert') return { method: 'post', url: '/api/core/clinic-medical-center-marketing/create/', body: p }
      if (op === 'update') return { method: 'patch', url: `/api/core/clinic-medical-center-marketing/${encodeURIComponent(id)}/`, body: p }
      return null
    case 'pharmacist_registration':
      if (op === 'insert') return { method: 'post', url: '/api/core/pharmacist-registration/create/', body: p }
      if (op === 'update') return { method: 'patch', url: `/api/core/pharmacist-registration/${encodeURIComponent(id)}/`, body: p }
      return null
    case 'engineering_drawing_request':
      if (op === 'insert') return { method: 'post', url: '/api/core/engineering-drawing-request/create/', body: p }
      if (op === 'update') return { method: 'patch', url: `/api/core/engineering-drawing-request/${encodeURIComponent(id)}/`, body: p }
      return null
    case 'facility_search_request':
      if (op === 'insert') return { method: 'post', url: '/api/core/facility-search-request/create/', body: p }
      if (op === 'update') return { method: 'patch', url: `/api/core/facility-search-request/${encodeURIComponent(id)}/`, body: p }
      return null
    case 'manager_registration_pharmacy':
      if (op === 'insert') return { method: 'post', url: '/api/core/manager-registration-pharmacy/create/', body: p }
      if (op === 'update') return { method: 'patch', url: `/api/core/manager-registration-pharmacy/${encodeURIComponent(id)}/`, body: p }
      if (op === 'delete') return { method: 'delete', url: `/api/core/manager-registration-pharmacy/${encodeURIComponent(id)}/`, body: null }
      return null
    case 'office_service_types':
      if (op === 'insert') return { method: 'post', url: '/api/core/office-service-types/add/', body: { name: p.name, code: p.code || '' } }
      if (op === 'delete') return { method: 'delete', url: `/api/core/office-service-types/${encodeURIComponent(p.name)}/delete/`, body: null }
      return null
    case 'employee_accounts_profiles':
      if (op === 'insert') return { method: 'post', url: '/api/core/employee-accounts/profiles/', body: p }
      if (op === 'update') return { method: 'patch', url: `/api/core/employee-accounts/profiles/${encodeURIComponent(id)}/`, body: p }
      if (op === 'delete') return { method: 'delete', url: `/api/core/employee-accounts/profiles/${encodeURIComponent(id)}/`, body: null }
      return null
    case 'employee_attendance_logs':
      if (op === 'insert') return { method: 'post', url: '/api/core/employee-accounts/attendance/', body: p }
      if (op === 'update') return { method: 'patch', url: `/api/core/employee-accounts/attendance/${encodeURIComponent(id)}/`, body: p }
      return null
    case 'employee_compensations':
      if (op === 'insert') return { method: 'post', url: '/api/core/employee-accounts/compensations/', body: p }
      if (op === 'update') return { method: 'patch', url: `/api/core/employee-accounts/compensations/${encodeURIComponent(id)}/`, body: p }
      if (op === 'delete') return { method: 'delete', url: `/api/core/employee-accounts/compensations/${encodeURIComponent(id)}/`, body: null }
      return null
    case 'employee_holidays':
      if (op === 'insert') return { method: 'post', url: '/api/core/employee-accounts/holidays/', body: p }
      if (op === 'update') return { method: 'patch', url: `/api/core/employee-accounts/holidays/${encodeURIComponent(id)}/`, body: p }
      if (op === 'delete') return { method: 'delete', url: `/api/core/employee-accounts/holidays/${encodeURIComponent(id)}/`, body: null }
      return null
    case 'finance_payment_transactions': {
      const mk = p.module_key
      const rid = p.request_id
      if (!mk || !rid) return null
      return {
        method: 'post',
        url: `/api/core/finance/requests/${encodeURIComponent(mk)}/${encodeURIComponent(rid)}/pay/`,
        body: { amount: p.amount, payment_date: p.payment_date, method: p.method, notes: p.notes, skip_treasury: p.skip_treasury },
      }
    }
    case 'finance_expense_transactions': {
      const mk = p.module_key
      const rid = p.request_id
      if (!mk || !rid) return null
      return {
        method: 'post',
        url: `/api/core/finance/requests/${encodeURIComponent(mk)}/${encodeURIComponent(rid)}/expense/`,
        body: { amount: p.amount, expense_item: p.expense_item, notes: p.notes, expense_date: p.expense_date },
      }
    }
    case 'employee_custody_issue':
      return { method: 'post', url: '/api/core/employee-custody/issue/', body: p }
    case 'employee_custody_settle':
      return { method: 'post', url: '/api/core/employee-custody/settle/', body: p }
    case 'employee_custody_return':
      return { method: 'post', url: '/api/core/employee-custody/return/', body: p }
    case 'employee_custody_adjust':
      return { method: 'post', url: '/api/core/employee-custody/adjust-remainder/', body: p }
    default:
      return null
  }
}

async function pushExtendedSync(axios, apiUrl, authToken, db) {
  if (!authToken || !db?.getExtendedPendingSync) return { success: true, pushed: 0 }
  const pending = db.getExtendedPendingSync()
  if (!pending.length) return { success: true, pushed: 0 }
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` }
  let pushed = 0
  let lastError = null
  for (const row of pending) {
    try {
      const payload = row.payload ? JSON.parse(row.payload) : {}
      const route = pushRoute(row.tbl, row.op, payload)
      if (!route) {
        db.removeFromSyncQueue(row.id)
        pushed++
        continue
      }
      const url = `${apiUrl}${route.url}`
      let res
      if (route.method === 'post') res = await axios.post(url, route.body, { headers, timeout: 60000 })
      else if (route.method === 'patch') res = await axios.patch(url, route.body, { headers, timeout: 60000 })
      else if (route.method === 'delete') res = await axios.delete(url, { headers, timeout: 30000 })
      if (res && (res.status < 400 || res.data?.success !== false)) {
        db.removeFromSyncQueue(row.id)
        pushed++
      }
    } catch (err) {
      lastError = err?.response?.data?.error || err?.message || 'خطأ في المزامنة الموسّعة'
      if (err?.response?.status === 400 && /موجود|duplicate|already/i.test(String(err?.response?.data?.error || ''))) {
        db.removeFromSyncQueue(row.id)
        pushed++
      }
      if (row.op === 'delete' && err?.response?.status === 404) {
        db.removeFromSyncQueue(row.id)
        pushed++
      }
    }
  }
  return { success: true, pushed, lastError: pushed < pending.length ? lastError : null }
}

async function pullExtendedSync(axios, apiUrl, authToken, db) {
  if (!authToken || !db?.applyFromServerExtended) return { success: false, error: 'لم يتم تسجيل الدخول' }
  const opts = { headers: { Authorization: `Bearer ${authToken}` }, timeout: 120000 }
  let total = 0
  try {
    const results = await Promise.allSettled(
      PULL_ENDPOINTS.map(async (ep) => {
        const res = await axios.get(`${apiUrl}${ep.url}`, { params: { branch: '' }, ...opts })
        const data = Array.isArray(res?.data) ? res.data : (res?.data?.items || [])
        db.applyFromServerExtended(ep.apply, data)
        return data.length
      }),
    )
    for (const r of results) {
      if (r.status === 'fulfilled') total += r.value || 0
    }
    // مدفوعات ومصروفات المالية تُسحب ضمن تفاصيل الطلبات عند الحاجة
    // complete=false keeps the change cursor where it is, so the failed endpoint is fetched again.
    // A 403 is this user's permissions, not a failure: waiting on it would mean a full pull forever.
    return { success: true, count: total, complete: results.every((r) => r.status === 'fulfilled' || r.reason?.response?.status === 403) }
  } catch (error) {
    return { success: false, error: error?.response?.data?.error || error?.message || 'فشل جلب البيانات الموسّعة' }
  }
}

module.exports = {
  EXTENDED_TABLES,
  pushExtendedSync,
  pullExtendedSync,
}
