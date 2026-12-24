import { accountMethodLabel } from './paymentMethods'
import {
  getEmployeeAccountProfiles,
  getEmployeeAttendanceLogs,
  getEmployeeClosingReport,
  getEmployeeCompensations,
  getEmployeeCustodyAccounts,
  getEmployeeCustodyMovements,
  getFinanceProfitReport,
  getFinanceRequests,
  getLegalConsultations,
  getPharmacyLicenses,
  getTreasuryTransactions,
  getOfficeWarehouseReport,
} from '../api/dataApi'
import { branchLabelShortAr } from './branchLabels'
import { buildFinanceReceiptMap, enrichTreasuryRowsWithReceipt, parseFinanceLinkFromTreasuryNotes, resolveTreasuryReceiptNumber } from './treasuryReceiptNumber'
import { formatMoneyDisplay } from './numberFormat'
import { localDate } from './localDate'

const fmt = (v) => formatMoneyDisplay(Number(v || 0))

/** حركة عهدة مرتبطة بخزنة محذوفة أو ملغاة — لا تُعرض في التقرير */
const treasuryTxIsLiveForCustody = (tid, treasuryById) => {
  if (!tid) return true
  const t = treasuryById[String(tid)]
  if (!t) return false
  const amt = Number(t.amount_value ?? t.amount ?? 0)
  if (amt <= 0.001) return false
  if (String(t.status || 'active').toLowerCase() === 'cancelled') return false
  if (String(t.notes || '').includes('[ملغي]')) return false
  return true
}

const filterCustodyMovesForReport = (moves, treasuryById) => {
  const list = (moves || []).filter((m) => Number(m.amount || 0) > 0)
  const issues = list
    .filter((m) => m.movement_type === 'issue')
    .sort((a, b) =>
      String(a.created_at || a.movement_date || '').localeCompare(String(b.created_at || b.movement_date || '')),
    )
  const voidedIssueIds = new Set()
  for (const issue of issues) {
    const tid = String(issue.treasury_transaction_id || '').trim()
    if (tid && !treasuryTxIsLiveForCustody(tid, treasuryById)) voidedIssueIds.add(issue.id)
  }
  const liveIssues = issues.filter((issue) => {
    const tid = String(issue.treasury_transaction_id || '').trim()
    if (!tid) return Number(issue.amount || 0) > 0
    return treasuryTxIsLiveForCustody(tid, treasuryById)
  })
  const inVoidedCycle = (mov) => {
    const mAt = String(mov.created_at || mov.movement_date || '')
    for (const issue of issues) {
      if (!voidedIssueIds.has(issue.id)) continue
      const start = String(issue.created_at || issue.movement_date || '')
      const next = issues.find(
        (i) => i.id !== issue.id && String(i.created_at || i.movement_date || '') > start,
      )
      const end = next ? String(next.created_at || next.movement_date || '') : null
      if (mAt >= start && (!end || mAt < end)) return true
    }
    return false
  }
  return list.filter((m) => {
    if (m.movement_type === 'issue') {
      const tid = String(m.treasury_transaction_id || '').trim()
      if (tid && !treasuryTxIsLiveForCustody(tid, treasuryById)) return false
      return true
    }
    if (!liveIssues.length) return false
    return !inVoidedCycle(m)
  })
}

export const PAYMENT_STATUS_FILTER_CHOICES = ['ملغي', 'مدفوع', 'جزئي', 'غير مدفوع']

const STATUS_COL = {
  key: 'status',
  label: 'الحالة',
  filterType: 'choice',
  filterChoices: PAYMENT_STATUS_FILTER_CHOICES,
  headerClassName: 'whitespace-nowrap',
  cellClassName: 'whitespace-nowrap',
}

const formatPaymentMethod = (method) => {
  const m = String(method || '').trim().toLowerCase()
  if (!m) return '—'
  const account = accountMethodLabel(m)
  if (account) return account
  if (m === 'bank' || m === 'فيزا' || m === 'visa' || m.includes('بنك') || m.includes('حساب') || m.includes('insta') || m === 'انستاباى') {
    return 'بنك'
  }
  if (m === 'cash' || m === 'كاش' || m.includes('نقد')) return 'كاش'
  return String(method).trim()
}

const buildFinancePaymentMethodMap = (payments = []) => {
  const map = {}
  ;(payments || []).forEach((p) => {
    const mk = String(p.module_key || '').trim()
    const rid = String(p.request_id || '').trim()
    if (!mk || !rid) return
    const method = formatPaymentMethod(p.method || p.payment_method)
    if (method !== '—') map[`${mk}|${rid}`] = method
  })
  return map
}

const loadFinancePaymentMethodMap = async (branchFilter) => {
  const closing = await getEmployeeClosingReport({
    dateFrom: '2000-01-01',
    dateTo: '2099-12-31',
    branchFilter,
    lite: true,
  })
  return buildFinancePaymentMethodMap(closing?.payments || [])
}

const METHOD_COL = { key: 'method', label: 'طريقة الدفع' }

const parseDate = (v) => {
  if (!v) return ''
  try {
    return localDate(v)
  } catch {
    return String(v).slice(0, 10)
  }
}

const inRange = (value, fromDate, toDate) => {
  const d = parseDate(value)
  if (!d) return !fromDate && !toDate
  if (fromDate && d < fromDate) return false
  if (toDate && d > toDate) return false
  return true
}

const isWithholdingAuditTx = (t) => {
  const note = String(t?.notes || '')
  return note.includes('office_service/') && note.includes('يُخصم بالمستقطعات')
}

/** إيداع خزنة مرتبط بسداد طلب مالي — لا يُحسب مرة ثانية مع صف «سداد طلب». */
const isFinanceLinkedTreasuryTx = (t) => {
  const cat = String(t?.category || '').trim()
  if (cat.startsWith('سداد طلب')) return true
  const [mk, rid] = parseFinanceLinkFromTreasuryNotes(t?.notes)
  return !!(mk && rid)
}

const STATUS_AR = { paid: 'مدفوع', partial: 'جزئي', unpaid: 'غير مدفوع', cancelled: 'ملغي' }

const isCancelledFinanceRow = (r) => {
  const s = String(r?.status || '').trim().toLowerCase()
  if (s === 'cancelled' || s === 'ملغي') return true
  if ((r?.module_key || '') === 'office_service') {
    if (indexAmountsAreZeroed(r) && !String(r?.extra_payload || '').trim()) return true
  }
  return false
}

const isTreasuryRowCancelled = (t) => {
  const s = String(t?.status || '').trim().toLowerCase()
  if (s === 'cancelled' || s === 'ملغي') return true
  return String(t?.notes || '').includes('[ملغي]')
}

const buildFinanceRequestLookup = (rows = []) => {
  const map = new Map()
  for (const r of rows || []) {
    const mk = String(r?.module_key || '').trim()
    const rid = String(r?.request_id || '').trim()
    if (!mk || !rid) continue
    map.set(`${mk}:${rid}`, r)
    if (mk === 'pharmacy_license') map.set(`pharmacy_licenses:${rid}`, r)
    if (mk === 'pharmacy_licenses') map.set(`pharmacy_license:${rid}`, r)
  }
  return map
}

const applyTreasuryCancelledToFinanceRequests = (reqs, transactions) => {
  const cancelledKeys = new Set()
  for (const tx of transactions || []) {
    if (!isTreasuryRowCancelled(tx)) continue
    const [mk, rid] = parseFinanceLinkFromTreasuryNotes(tx?.notes)
    if (mk && rid) cancelledKeys.add(`${mk}:${rid}`)
  }
  if (!cancelledKeys.size) return reqs || []
  return (reqs || []).map((r) => {
    const mk = String(r?.module_key || '').trim()
    const rid = String(r?.request_id || '').trim()
    if (!mk || !rid) return r
    if (!cancelledKeys.has(`${mk}:${rid}`)) return r
    if (isCancelledFinanceRow(r)) return r
    return {
      ...r,
      status: 'cancelled',
      price: 0,
      paid_amount: 0,
      remaining_amount: 0,
      extra_payload: null,
    }
  })
}

const resolveFinanceRequestPaymentStatus = (r, paymentMethodMap = {}) => {
  if (!r) return '—'
  if ((r?.module_key || '') === 'office_service') {
    return mapOfficeServiceRow(r, paymentMethodMap).status
  }
  return mapFinanceRow(r, paymentMethodMap).status
}

const lookupFinancePaymentStatus = (lookup, moduleKey, requestId, paymentMethodMap = {}) => {
  const mk = String(moduleKey || '').trim()
  const rid = String(requestId || '').trim()
  if (!mk || !rid) return '—'
  const row = lookup.get(`${mk}:${rid}`)
    || lookup.get(`${mk === 'pharmacy_license' ? 'pharmacy_licenses' : mk}:${rid}`)
    || lookup.get(`pharmacy_license:${rid}`)
  return resolveFinanceRequestPaymentStatus(row, paymentMethodMap)
}

const treasuryRowPaymentStatus = (t, financeLookup, paymentMethodMap = {}) => {
  if (isTreasuryRowCancelled(t)) return 'ملغي'
  const [mk, rid] = parseFinanceLinkFromTreasuryNotes(t?.notes)
  if (mk && rid) {
    const linked = lookupFinancePaymentStatus(financeLookup, mk, rid, paymentMethodMap)
    if (linked !== '—') return linked
  }
  if (t?.transaction_type === 'deposit') return 'مدفوع'
  return '—'
}

const parseOfficeExtraPayload = (row) => {
  try {
    const raw = row?.extra_payload
    if (!raw) return {}
    return typeof raw === 'string' ? JSON.parse(raw) : (raw || {})
  } catch {
    return {}
  }
}

/** حالة الدفع من المبالغ فقط: ملغي | مدفوع (كامل) | جزئي | غير مدفوع */
const deriveFinancePaymentStatus = (r, { paid, remaining, price } = {}) => {
  if (isCancelledFinanceRow(r)) return 'ملغي'
  let paidAmt = paid != null ? Number(paid) : Math.max(0, Number(r?.paid_amount || 0))
  let priceAmt = price != null ? Number(price) : Math.max(0, Number(r?.price || 0))
  if ((r?.module_key || '') === 'office_service') {
    const ep = parseOfficeExtraPayload(r)
    if (price == null) priceAmt = Math.max(0, Number(ep.net_amount ?? r?.price ?? 0))
    if (paid == null) {
      const submitted = Math.max(0, Number(ep?.submitted_paid_amount || 0))
      if (submitted > paidAmt) paidAmt = submitted
    }
  }
  const remainAmt = remaining != null
    ? Math.max(0, Number(remaining))
    : Math.max(0, priceAmt - paidAmt)
  if (paidAmt <= 0.001) return 'غير مدفوع'
  if (remainAmt <= 0.001 || (priceAmt > 0.001 && paidAmt >= priceAmt - 0.001)) return 'مدفوع'
  return 'جزئي'
}

const deriveStatusFromAmounts = (price, paid, remaining) => {
  const p = Math.max(0, Number(price || 0))
  const pd = Math.max(0, Number(paid || 0))
  const rem = remaining != null ? Math.max(0, Number(remaining)) : Math.max(0, p - pd)
  if (pd <= 0.001) return 'غير مدفوع'
  if (rem <= 0.001 || (p > 0.001 && pd >= p - 0.001)) return 'مدفوع'
  return 'جزئي'
}

const MODULE_AR = {
  pharmacy_licenses: 'ترخيص صيدلية',
  pharmacy_license: 'ترخيص صيدلية',
  legal_consultation: 'استشارة قانونية',
  marketing_order: 'طلب تسويق',
  office_service: 'خدمة مكتبية',
  pharmacy_marketing_sale: 'عرض — تسويق صيدلية',
  preliminary_inspection_sale: 'عرض — معاينة',
  licensed_warehouse_marketing: 'عرض — مخزن مرخص',
  place_warehouse_marketing: 'عرض — مكان مخزن',
  clinic_medical_center_marketing: 'عرض — عيادة/مركز',
  certificate: 'شهادة',
}

export const REPORT_TYPE_OPTIONS = [
  { id: 'profit', label: 'تقرير الأرباح' },
  { id: 'treasury', label: 'الخزنة' },
  { id: 'revenue', label: 'الإيرادات' },
  { id: 'customer_receivables', label: 'الفلوس المستحقة من العملاء' },
  { id: 'expenses', label: 'المصروفات' },
  { id: 'office_services', label: 'خدمات مكتبية' },
  { id: 'warehouse_sales', label: 'مبيعات المخزن وأرباحها' },
  { id: 'licenses', label: 'تراخيص' },
  { id: 'orders', label: 'طلبات' },
  { id: 'offers', label: 'عروض' },
  { id: 'employee', label: 'تقرير موظف' },
  { id: 'custody', label: 'عهد الموظفين' },
]

const OFFER_MODULES = [
  'pharmacy_marketing_sale',
  'preliminary_inspection_sale',
  'licensed_warehouse_marketing',
  'place_warehouse_marketing',
  'clinic_medical_center_marketing',
]

const LICENSE_MODULES = ['pharmacy_license', 'pharmacy_licenses', 'legal_consultation']

/** معرّفات طلبات التراخيص الموجودة في فهرس الماليات — لتجنّب تكرارها مع السجلات المصدرية. */
const financeLicenseRequestIds = (rows) => {
  const ids = new Set()
  for (const r of rows || []) {
    const mk = String(r?.module_key || '').trim()
    if (!LICENSE_MODULES.includes(mk)) continue
    const rid = String(r?.request_id || '').trim()
    if (rid) ids.add(rid)
  }
  return ids
}

/** صف واحد لكل request_id (أولوية: ملغي ثم pharmacy_licenses). */
const dedupeLicenseFinanceRows = (rows) => {
  const picked = new Map()
  const orphan = []
  for (const r of rows || []) {
    const rid = String(r?.request_id || '').trim()
    if (!rid) {
      orphan.push(r)
      continue
    }
    const cur = picked.get(rid)
    if (!cur) {
      picked.set(rid, r)
      continue
    }
    const rank = (x) => (
      (isCancelledFinanceRow(x) ? 4 : 0)
      + (x.module_key === 'pharmacy_licenses' ? 2 : 0)
      + (x.module_key === 'legal_consultation' ? 2 : 0)
    )
    if (rank(r) >= rank(cur)) picked.set(rid, r)
  }
  return [...picked.values(), ...orphan]
}

const isPharmacyLikeFinanceModule = (mk) =>
  mk === 'pharmacy_license' || mk === 'pharmacy_licenses' || mk === 'legal_consultation'

/** المتبقي على العميل (سعر الخدمة − المدفوع) — نفس منطق صفحة الماليات. */
const getFinanceRowReceivableRemaining = (r) => {
  if (isCancelledFinanceRow(r)) return 0
  const mk = String(r?.module_key || '').trim()
  if (mk === 'office_service' || isPharmacyLikeFinanceModule(mk)) {
    const ep = parseOfficeExtraPayload(r)
    const net = Math.max(0, Number(ep.net_amount ?? r?.price ?? 0))
    const serviceExpenses = Math.max(0, Number(ep.service_expenses ?? 0))
    const gross = ep.service_gross != null && String(ep.service_gross).trim() !== ''
      ? Math.max(0, Number(ep.service_gross))
      : Math.max(0, net + serviceExpenses)
    let approvedPaid = Math.max(0, Number(r?.paid_amount || 0))
    const submitted = Math.max(0, Number(ep?.submitted_paid_amount || 0))
    const paid = approvedPaid > 0.001 ? approvedPaid : Math.max(approvedPaid, submitted)
    return Math.round(Math.max(0, gross - paid) * 100) / 100
  }
  const gross = Math.max(0, Number(r?.price || 0))
  const paid = Math.max(0, Number(r?.paid_amount || 0))
  if (r?.remaining_amount != null && String(r.remaining_amount).trim() !== '') {
    return Math.round(Math.max(0, Number(r.remaining_amount)) * 100) / 100
  }
  return Math.round(Math.max(0, gross - paid) * 100) / 100
}

const financeRequestServiceTitle = (r) => {
  const t = String(r?.title || '').trim()
  if (t) return t
  return MODULE_AR[r?.module_key] || r?.module_key || 'طلب'
}

const customerReceivableGroupKey = (r) => {
  const name = String(r?.customer_name || '').trim().toLowerCase()
  const phone = String(r?.customer_phone || '').replace(/\D/g, '')
  if (name && phone) return `n:${name}|p:${phone}`
  if (name) return `n:${name}`
  if (phone) return `p:${phone}`
  return ''
}

const buildCustomerReceivablesReport = (mergedReqs, paymentMethodMap = {}) => {
  const licenseRows = dedupeLicenseFinanceRows(
    (mergedReqs || []).filter((r) => LICENSE_MODULES.includes(String(r?.module_key || '').trim())),
  )
  const otherRows = (mergedReqs || []).filter((r) => {
    const mk = String(r?.module_key || '').trim()
    return mk && mk !== 'customers' && !LICENSE_MODULES.includes(mk)
  })
  const allReqs = [...licenseRows, ...otherRows]

  const groups = new Map()
  for (const r of allReqs) {
    const remaining = getFinanceRowReceivableRemaining(r)
    if (!(remaining > 0.001)) continue
    const key = customerReceivableGroupKey(r)
    if (!key) continue
    const displayName = String(r?.customer_name || '').trim() || '—'
    const phone = String(r?.customer_phone || '').trim()
    const nationalId = String(r?.customer_national_id || '').trim()
    const status = (r?.module_key || '') === 'office_service'
      ? mapOfficeServiceRow(r, paymentMethodMap).status
      : deriveFinancePaymentStatus(r, {
        paid: r?.paid_amount,
        remaining: r?.remaining_amount,
        price: r?.price,
      })
    const serviceTitle = financeRequestServiceTitle(r)
    const line = `${serviceTitle} — ${fmt(remaining)} (${status})`
    const existing = groups.get(key) || {
      customer_name: displayName,
      phone: '',
      national_id: '',
      total_due: 0,
      services_count: 0,
      service_lines: [],
    }
    if (!existing.customer_name || existing.customer_name === '—') {
      existing.customer_name = displayName
    }
    if (phone && !existing.phone) existing.phone = phone
    if (nationalId && !existing.national_id) existing.national_id = nationalId
    existing.total_due = Math.round((existing.total_due + remaining) * 100) / 100
    existing.services_count += 1
    existing.service_lines.push(line)
    groups.set(key, existing)
  }

  const rows = Array.from(groups.values())
    .map((g) => ({
      customer_name: g.customer_name,
      phone: g.phone || '—',
      national_id: g.national_id || '—',
      total_due: fmt(g.total_due),
      services_count: String(g.services_count),
      services: g.service_lines.join('\n'),
    }))
    .sort((a, b) => Number(b.total_due) - Number(a.total_due))

  const totalDue = rows.reduce((s, r) => s + Number(r.total_due), 0)
  const totalServices = rows.reduce((s, r) => s + Number(r.services_count || 0), 0)

  return { rows, totalDue, totalServices }
}

const ORDER_MODULES = ['marketing_order']

const filterFinanceRows = (rows, modules, fromDate, toDate) => {
  return (rows || []).filter((r) => {
    if (modules?.length && !modules.includes(r.module_key)) return false
    const d = r.updated_at || r.created_at
    return inRange(d, fromDate, toDate)
  })
}

const mapFinanceRow = (r, paymentMethodMap = {}) => {
  if ((r?.module_key || '') === 'office_service') {
    return mapOfficeServiceRow(r, paymentMethodMap)
  }
  const cancelled = isCancelledFinanceRow(r)
  return {
    date: parseDate(r.updated_at || r.created_at),
    title: r.title || MODULE_AR[r.module_key] || r.module_key || '—',
    customer: r.customer_name || '—',
    receipt_number: r.receipt_number || '—',
    price: cancelled ? fmt(0) : fmt(r.price),
    paid: cancelled ? fmt(0) : fmt(r.paid_amount),
    method: paymentMethodMap[`${r.module_key}|${r.request_id}`] || '—',
    remaining: cancelled ? fmt(0) : fmt(r.remaining_amount),
    status: deriveFinancePaymentStatus(r, {
      paid: cancelled ? 0 : r.paid_amount,
      remaining: cancelled ? 0 : r.remaining_amount,
      price: cancelled ? 0 : r.price,
    }),
    employee: String(r.created_by_username || '').trim() || '—',
    branch: branchLabelShortAr(r.branch) || r.branch || '—',
  }
}

const indexAmountsAreZeroed = (r) => {
  const p = Math.max(0, Number(r?.price || 0))
  const pd = Math.max(0, Number(r?.paid_amount || 0))
  const rem = Math.max(0, Number(r?.remaining_amount ?? 0))
  return p <= 0.001 && pd <= 0.001 && rem <= 0.001
}

const mapOfficeServiceRow = (r, paymentMethodMap = {}) => {
  const cancelled = isCancelledFinanceRow(r)
  const ep = (cancelled || indexAmountsAreZeroed(r)) ? {} : parseOfficeExtraPayload(r)
  const net = cancelled ? 0 : Math.max(0, Number(ep.net_amount ?? r.price ?? 0))
  const serviceExpenses = cancelled ? 0 : Math.max(0, Number(ep.service_expenses ?? 0))
  const gross = cancelled ? 0 : (ep.service_gross != null && String(ep.service_gross).trim() !== ''
    ? Math.max(0, Number(ep.service_gross))
    : Math.max(0, net + serviceExpenses))
  let paid = cancelled ? 0 : Math.max(0, Number(r.paid_amount || 0))
  if (!cancelled) {
    const submitted = Math.max(0, Number(ep.submitted_paid_amount || 0))
    if (submitted > paid) paid = submitted
  }
  const remaining = cancelled ? 0 : Math.max(0, net - paid)
  return {
    date: parseDate(r.updated_at || r.created_at),
    title: r.title || MODULE_AR[r.module_key] || r.module_key || '—',
    customer: r.customer_name || '—',
    receipt_number: r.receipt_number || '—',
    price: fmt(gross),
    paid: fmt(paid),
    service_expenses: fmt(serviceExpenses),
    net: fmt(net),
    method: paymentMethodMap[`${r.module_key}|${r.request_id}`] || '—',
    remaining: fmt(remaining),
    status: deriveFinancePaymentStatus(r, { paid, remaining, price: net }),
    employee: String(r.created_by_username || '').trim() || '—',
    branch: branchLabelShortAr(r.branch) || r.branch || '—',
  }
}

export const loadDetailedReport = async ({
  reportType,
  branchFilter,
  fromDate,
  toDate,
  search = '',
  employeeUsername = '',
}) => {
  const metaLines = [
    fromDate || toDate ? `الفترة: ${fromDate || '…'} → ${toDate || '…'}` : 'الفترة: الكل',
    branchFilter ? `الفرع: ${branchLabelShortAr(branchFilter) || branchFilter}` : 'الفرع: الكل',
  ]

  if (reportType === 'treasury') {
    const [txs, financeReqs] = await Promise.all([
      getTreasuryTransactions('', branchFilter, { strict: true }),
      getFinanceRequests('', '', '', branchFilter, false, { strict: true }),
    ])
    const mergedReqs = applyTreasuryCancelledToFinanceRequests(financeReqs || [], txs || [])
    const financeLookup = buildFinanceRequestLookup(mergedReqs)
    const receiptMap = buildFinanceReceiptMap(mergedReqs)
    const rows = enrichTreasuryRowsWithReceipt(txs || [], receiptMap)
      .filter((t) => inRange(t.transaction_date || t.created_at, fromDate, toDate))
      .map((t) => {
        const cancelled = isTreasuryRowCancelled(t)
        return {
        date: parseDate(t.transaction_date || t.created_at),
        type: t.transaction_type === 'deposit' ? 'إيداع' : t.transaction_type === 'expense' ? 'مصروف' : t.transaction_type || '—',
        amount: cancelled ? fmt(0) : fmt(t.amount),
        section: String(t.section || '').trim() || '—',
        category: t.category || '—',
        method: formatPaymentMethod(t.payment_method),
        employee: t.created_by_username || '—',
        receipt_number: t.receipt_number || '—',
        notes: (t.notes || '').slice(0, 120),
        balance: cancelled ? fmt(0) : fmt(t.balance_after),
        status: treasuryRowPaymentStatus(t, financeLookup),
      }})
    const dep = rows.filter((r) => r.type === 'إيداع').reduce((s, r) => s + Number(r.amount), 0)
    const exp = rows.filter((r) => r.type === 'مصروف').reduce((s, r) => s + Number(r.amount), 0)
    return {
      subtitle: 'جميع حركات الخزنة (إيداعات ومصروفات) في الفترة',
      metaLines,
      summaryCards: [
        { label: 'عدد الحركات', value: String(rows.length), compute: { kind: 'count' } },
        {
          label: 'إجمالي الإيداعات',
          value: fmt(dep),
          compute: { kind: 'sumWhere', key: 'amount', where: { type: 'إيداع' } },
        },
        {
          label: 'إجمالي المصروفات',
          value: fmt(exp),
          compute: { kind: 'sumWhere', key: 'amount', where: { type: 'مصروف' } },
        },
        {
          label: 'الصافي',
          value: fmt(dep - exp),
          compute: {
            kind: 'sumDiff',
            key: 'amount',
            plus: { type: 'إيداع' },
            minus: { type: 'مصروف' },
          },
        },
      ],
      columns: [
        { key: 'date', label: 'التاريخ', headerClassName: 'whitespace-nowrap', cellClassName: 'whitespace-nowrap' },
        { key: 'type', label: 'النوع', headerClassName: 'whitespace-nowrap', cellClassName: 'whitespace-nowrap' },
        { key: 'amount', label: 'المبلغ', headerClassName: 'whitespace-nowrap', cellClassName: 'whitespace-nowrap' },
        { key: 'section', label: 'القسم', headerClassName: 'max-w-[8rem]', cellClassName: 'max-w-[8rem] truncate' },
        { key: 'category', label: 'البند', headerClassName: 'max-w-[9rem]', cellClassName: 'max-w-[9rem] truncate' },
        { key: 'method', label: 'طريقة الدفع', headerClassName: 'whitespace-nowrap', cellClassName: 'whitespace-nowrap' },
        STATUS_COL,
        { key: 'employee', label: 'الموظف', headerClassName: 'max-w-[7rem]', cellClassName: 'max-w-[7rem] truncate' },
        { key: 'receipt_number', label: 'رقم الايصال', headerClassName: 'whitespace-nowrap', cellClassName: 'whitespace-nowrap' },
        { key: 'notes', label: 'ملاحظات', headerClassName: 'min-w-[8rem] max-w-[12rem]', cellClassName: 'min-w-[8rem] max-w-[12rem] truncate' },
        { key: 'balance', label: 'الرصيد بعد', headerClassName: 'whitespace-nowrap', cellClassName: 'whitespace-nowrap' },
      ],
      rows,
    }
  }

  if (reportType === 'revenue' || reportType === 'expenses') {
    const [closing, treasury, financeReqs, paymentMethodMap] = await Promise.all([
      getEmployeeClosingReport({ dateFrom: fromDate, dateTo: toDate, branchFilter }),
      getTreasuryTransactions('', branchFilter, { strict: true }),
      getFinanceRequests('', '', '', branchFilter, false, { strict: true }),
      loadFinancePaymentMethodMap(branchFilter),
    ])
    const mergedReqs = applyTreasuryCancelledToFinanceRequests(financeReqs || [], treasury || [])
    const financeLookup = buildFinanceRequestLookup(mergedReqs)
    const receiptMap = buildFinanceReceiptMap(mergedReqs)
    const treasuryRows = (treasury || []).filter((t) => inRange(t.transaction_date, fromDate, toDate))

    if (reportType === 'revenue') {
      const cancelledReqRows = filterFinanceRows(mergedReqs, [], fromDate, toDate)
        .filter(isCancelledFinanceRow)
        .map((r) => ({
          date: parseDate(r.updated_at || r.created_at),
          source: 'طلب ملغي',
          title: r.title || MODULE_AR[r.module_key] || r.module_key || '—',
          customer: r.customer_name || '—',
          receipt_number: (r.receipt_number || '').trim() || '—',
          amount: fmt(0),
          method: '—',
          status: 'ملغي',
          employee: String(r.created_by_username || '').trim() || '—',
          notes: (r.notes || '').slice(0, 80),
        }))
      const payRows = (closing?.payments || [])
        .filter((p) => {
          const st = lookupFinancePaymentStatus(financeLookup, p.module_key, p.request_id, paymentMethodMap)
          return st !== 'ملغي'
        })
        .map((p) => ({
          date: parseDate(p.payment_date),
          source: 'سداد طلب',
          title: p.request_title || MODULE_AR[p.module_key] || p.module_key || '—',
          customer: p.customer_name || '—',
          receipt_number: (p.receipt_number || '').trim() || '—',
          amount: fmt(p.amount),
          method: formatPaymentMethod(p.method || p.payment_method),
          status: lookupFinancePaymentStatus(financeLookup, p.module_key, p.request_id, paymentMethodMap),
          employee: p.created_by_username || '—',
          notes: (p.notes || '').slice(0, 80),
        }))
      const treasDep = treasuryRows
        .filter(
          (t) =>
            t.transaction_type === 'deposit'
            && !isWithholdingAuditTx(t)
            && !isFinanceLinkedTreasuryTx(t),
        )
        .map((t) => ({
            date: parseDate(t.transaction_date),
            source: 'إيداع خزنة',
            title: t.category || '—',
            customer: '—',
            receipt_number: resolveTreasuryReceiptNumber(t, receiptMap),
            amount: isTreasuryRowCancelled(t) ? fmt(0) : fmt(t.amount),
            method: formatPaymentMethod(t.payment_method),
            status: treasuryRowPaymentStatus(t, financeLookup, paymentMethodMap),
            employee: t.created_by_username || '—',
            notes: (t.notes || '').slice(0, 80),
          }))
      const rows = [...payRows, ...treasDep, ...cancelledReqRows].sort((a, b) => String(b.date).localeCompare(String(a.date)))
      const total = rows.reduce((s, r) => s + (r.status === 'ملغي' ? 0 : Number(r.amount)), 0)
      const payTotal = payRows.reduce((s, r) => s + (r.status === 'ملغي' ? 0 : Number(r.amount)), 0)
      const treasDepTotal = treasDep.reduce(
        (s, r) => s + (r.status === 'ملغي' ? 0 : Number(r.amount)),
        0,
      )
      return {
        subtitle: 'إيرادات: سدادات الطلبات + إيداعات خزنة مستقلة (بدون تكرار)',
        metaLines: [
          ...metaLines,
          'إيداع الخزنة المرتبط بسداد طلب يظهر مرة واحدة كـ «سداد طلب» فقط',
        ],
        summaryCards: [
          { label: 'عدد السجلات', value: String(rows.length), compute: { kind: 'count' } },
          {
            label: 'إجمالي الإيرادات',
            value: fmt(total),
            compute: { kind: 'sum', key: 'amount', excludeStatus: 'ملغي' },
          },
          {
            label: 'سدادات طلبات',
            value: fmt(payTotal),
            compute: { kind: 'sumWhere', key: 'amount', where: { source: 'سداد طلب' } },
          },
          {
            label: 'إيداعات خزنة مستقلة',
            value: fmt(treasDepTotal),
            compute: { kind: 'sumWhere', key: 'amount', where: { source: 'إيداع خزنة' } },
          },
        ],
        columns: [
          { key: 'date', label: 'التاريخ' },
          { key: 'source', label: 'المصدر' },
          { key: 'title', label: 'البند / الطلب' },
          { key: 'customer', label: 'العميل' },
          { key: 'receipt_number', label: 'رقم الايصال' },
          { key: 'amount', label: 'المبلغ' },
          { key: 'method', label: 'طريقة الدفع' },
          STATUS_COL,
          { key: 'employee', label: 'الموظف' },
          { key: 'notes', label: 'ملاحظات' },
        ],
        rows,
      }
    }

    const expRows = (closing?.expenses || [])
      .filter((e) => {
        const status = lookupFinancePaymentStatus(financeLookup, e.module_key, e.request_id, paymentMethodMap)
        return status !== 'ملغي'
      })
      .map((e) => ({
        date: parseDate(e.expense_date),
        source: 'مصروف طلب',
        item: e.expense_item || '—',
        section: MODULE_AR[e.module_key] || e.module_key || '—',
        amount: fmt(e.amount),
        method: formatPaymentMethod(e.payment_method || e.method),
        status: lookupFinancePaymentStatus(financeLookup, e.module_key, e.request_id, paymentMethodMap),
        employee: e.created_by_username || '—',
        notes: (e.notes || '').slice(0, 80),
      }))
    const treasExp = treasuryRows
      .filter((t) => t.transaction_type === 'expense' && !isWithholdingAuditTx(t) && !isTreasuryRowCancelled(t))
      .map((t) => ({
          date: parseDate(t.transaction_date),
          source: 'مصروف خزنة',
          item: t.category || '—',
          section: String(t.section || '').trim() || '—',
          amount: fmt(t.amount),
          method: formatPaymentMethod(t.payment_method),
          status: treasuryRowPaymentStatus(t, financeLookup, paymentMethodMap),
          employee: t.created_by_username || '—',
          notes: (t.notes || '').slice(0, 80),
        }))
    const rows = [...expRows, ...treasExp].sort((a, b) => String(b.date).localeCompare(String(a.date)))
    const total = rows.reduce((s, r) => s + Number(r.amount), 0)
    return {
      subtitle: 'مصروفات: مصروفات الطلبات + مصروفات الخزنة',
      metaLines,
      summaryCards: [
        { label: 'عدد السجلات', value: String(rows.length), compute: { kind: 'count' } },
        {
          label: 'إجمالي المصروفات',
          value: fmt(total),
          compute: { kind: 'sum', key: 'amount' },
        },
      ],
      columns: [
        { key: 'date', label: 'التاريخ' },
        { key: 'source', label: 'المصدر' },
        { key: 'item', label: 'البند' },
        { key: 'section', label: 'القسم' },
        { key: 'amount', label: 'المبلغ' },
        METHOD_COL,
        STATUS_COL,
        { key: 'employee', label: 'الموظف' },
        { key: 'notes', label: 'ملاحظات' },
      ],
      rows,
    }
  }

  if (reportType === 'customer_receivables') {
    const [financeReqs, treasury, paymentMethodMap] = await Promise.all([
      getFinanceRequests('', '', '', branchFilter, false, { strict: true }),
      getTreasuryTransactions('', branchFilter, { strict: true }),
      loadFinancePaymentMethodMap(branchFilter),
    ])
    const mergedReqs = applyTreasuryCancelledToFinanceRequests(financeReqs || [], treasury || [])
    const { rows, totalDue, totalServices } = buildCustomerReceivablesReport(mergedReqs, paymentMethodMap)
    return {
      subtitle: 'مستحقات العملاء — المتبقي على كل عميل من قيمة الخدمات',
      metaLines: [
        ...metaLines,
        'يعرض كل المستحقات المفتوحة حالياً (لا يُقتصر على الفترة المختارة)',
        'كل سطر خدمة: اسم الخدمة — المبلغ المتبقي — حالة السداد',
      ],
      summaryCards: [
        { label: 'عدد العملاء', value: String(rows.length), compute: { kind: 'count' } },
        {
          label: 'إجمالي المستحقات',
          value: fmt(totalDue),
          compute: { kind: 'sum', key: 'total_due' },
        },
        {
          label: 'عدد الخدمات',
          value: String(totalServices),
          compute: { kind: 'sum', key: 'services_count' },
        },
      ],
      columns: [
        { key: 'customer_name', label: 'العميل', headerClassName: 'min-w-[8rem]', cellClassName: 'min-w-[8rem] font-medium' },
        { key: 'phone', label: 'التليفون', headerClassName: 'whitespace-nowrap', cellClassName: 'whitespace-nowrap' },
        { key: 'total_due', label: 'المبلغ المستحق', filterType: 'number', headerClassName: 'whitespace-nowrap', cellClassName: 'whitespace-nowrap text-amber-300 font-semibold' },
        { key: 'services_count', label: 'عدد الخدمات', filterType: 'number', headerClassName: 'whitespace-nowrap', cellClassName: 'whitespace-nowrap' },
        {
          key: 'services',
          label: 'الخدمات والمبالغ المتبقية',
          headerClassName: 'min-w-[14rem]',
          cellClassName: 'min-w-[14rem] max-w-[28rem] whitespace-pre-wrap text-xs leading-relaxed',
        },
        { key: 'national_id', label: 'الرقم القومي', headerClassName: 'whitespace-nowrap', cellClassName: 'whitespace-nowrap text-slate-400' },
      ],
      rows,
    }
  }

  if (reportType === 'warehouse_sales') {
    const data = await getOfficeWarehouseReport(fromDate, toDate)
    if (data?.error) throw new Error(data.error)
    const productRows = (data?.products || []).map((row) => ({
      item_name: row.item_name || '—',
      qty: row.qty ?? 0,
      sale_amount: fmt(row.sale_amount),
      cost_amount: fmt(row.cost_amount),
      profit: fmt(row.profit),
    }))
    const saleRows = (data?.sales || []).map((row) => ({
      date: row.date || '—',
      customer: row.customer_name || '—',
      item_name: row.item_name || '—',
      qty: row.qty ?? 0,
      sale_amount: fmt(row.sale_amount),
      cost_amount: fmt(row.cost_amount),
      profit: fmt(row.profit),
    }))
    const totals = data?.totals || {}
    return {
      subtitle: 'المنتجات المباعة من المخزن وأرباحها — الربح = سعر البيع − تكلفة الشراء بنظام الوارد أولاً يصرف أولاً',
      metaLines,
      summaryCards: [
        {
          label: 'الكمية المباعة',
          value: String(totals.qty ?? 0),
          compute: { kind: 'sumSection', key: 'qty', sectionTitle: 'تفاصيل البيع' },
        },
        {
          label: 'المبيعات',
          value: fmt(totals.sale_amount),
          tone: 'income',
          compute: { kind: 'sumSection', key: 'sale_amount', sectionTitle: 'تفاصيل البيع' },
        },
        {
          label: 'تكلفة الشراء',
          value: fmt(totals.cost_amount),
          tone: 'expense',
          compute: { kind: 'sumSection', key: 'cost_amount', sectionTitle: 'تفاصيل البيع' },
        },
        {
          label: 'الربح',
          value: fmt(totals.profit),
          highlight: true,
          compute: { kind: 'sumSection', key: 'profit', sectionTitle: 'تفاصيل البيع' },
        },
      ],
      sections: [
        {
          title: 'ملخص الأصناف',
          columns: [
            { key: 'item_name', label: 'الصنف' },
            { key: 'qty', label: 'الكمية المباعة', filterType: 'number' },
            { key: 'sale_amount', label: 'المبيعات', filterType: 'number' },
            { key: 'cost_amount', label: 'تكلفة الشراء', filterType: 'number' },
            { key: 'profit', label: 'الربح', filterType: 'number' },
          ],
          rows: productRows,
        },
        {
          title: 'تفاصيل البيع',
          columns: [
            { key: 'date', label: 'التاريخ' },
            { key: 'customer', label: 'العميل' },
            { key: 'item_name', label: 'الصنف' },
            { key: 'qty', label: 'الكمية', filterType: 'number' },
            { key: 'sale_amount', label: 'المبيعات', filterType: 'number' },
            { key: 'cost_amount', label: 'تكلفة الشراء', filterType: 'number' },
            { key: 'profit', label: 'الربح', filterType: 'number' },
          ],
          rows: saleRows,
        },
      ],
    }
  }

  if (reportType === 'office_services') {
    const [reqs, treasury, paymentMethodMap] = await Promise.all([
      getFinanceRequests('', 'office_service', '', branchFilter, false, { strict: true }),
      getTreasuryTransactions('', branchFilter, { strict: true }),
      loadFinancePaymentMethodMap(branchFilter),
    ])
    const mergedReqs = applyTreasuryCancelledToFinanceRequests(reqs || [], treasury || [])
    const rows = filterFinanceRows(mergedReqs, ['office_service'], fromDate, toDate).map((r) => mapOfficeServiceRow(r, paymentMethodMap))
    const activeRows = rows.filter((r) => r.status !== 'ملغي')
    const totalGross = activeRows.reduce((s, r) => s + Number(r.price), 0)
    const totalExpenses = activeRows.reduce((s, r) => s + Number(r.service_expenses), 0)
    const totalNet = activeRows.reduce((s, r) => s + Number(r.net), 0)
    const totalPaid = activeRows.reduce((s, r) => s + Number(r.paid), 0)
    return {
      subtitle: 'تفاصيل خدمات المكتب',
      metaLines,
      summaryCards: [
        { label: 'عدد الخدمات', value: String(rows.length), compute: { kind: 'count' } },
        {
          label: 'إجمالي القيمة',
          value: fmt(totalGross),
          compute: { kind: 'sum', key: 'price', excludeStatus: 'ملغي' },
        },
        {
          label: 'إجمالي مصاريف الخدمة',
          value: fmt(totalExpenses),
          compute: { kind: 'sum', key: 'service_expenses', excludeStatus: 'ملغي' },
        },
        {
          label: 'إجمالي الصافي',
          value: fmt(totalNet),
          compute: { kind: 'sum', key: 'net', excludeStatus: 'ملغي' },
        },
        {
          label: 'إجمالي المدفوع',
          value: fmt(totalPaid),
          compute: { kind: 'sum', key: 'paid', excludeStatus: 'ملغي' },
        },
      ],
      columns: [
        { key: 'date', label: 'التاريخ' },
        { key: 'title', label: 'الخدمة' },
        { key: 'customer', label: 'العميل' },
        { key: 'receipt_number', label: 'رقم الايصال' },
        { key: 'price', label: 'القيمة', filterType: 'number' },
        { key: 'paid', label: 'المدفوع', filterType: 'number' },
        { key: 'service_expenses', label: 'مصاريف الخدمة', filterType: 'number' },
        { key: 'net', label: 'الصافي', filterType: 'number' },
        METHOD_COL,
        { key: 'remaining', label: 'المتبقي', filterType: 'number' },
        STATUS_COL,
        { key: 'employee', label: 'الموظف' },
        { key: 'branch', label: 'الفرع' },
      ],
      rows,
    }
  }

  if (reportType === 'licenses') {
    const [financeReqs, treasury, phLic, legal, paymentMethodMap] = await Promise.all([
      getFinanceRequests('', '', '', branchFilter, false, { strict: true }),
      getTreasuryTransactions('', branchFilter, { strict: true }),
      getPharmacyLicenses('', branchFilter, null, { lite: true, strict: true }),
      getLegalConsultations('', branchFilter).catch(() => []),
      loadFinancePaymentMethodMap(branchFilter),
    ])
    const mergedReqs = applyTreasuryCancelledToFinanceRequests(financeReqs || [], treasury || [])
    const financeLicenseIds = financeLicenseRequestIds(mergedReqs)
    const financeRows = dedupeLicenseFinanceRows(
      filterFinanceRows(mergedReqs, LICENSE_MODULES, fromDate, toDate),
    ).map((r) => mapFinanceRow(r, paymentMethodMap))
    const legacyRows = [
      ...(phLic || []).filter((x) => {
        if (!inRange(x.created_at || x.updated_at, fromDate, toDate)) return false
        if (financeLicenseIds.has(String(x.id || ''))) return false
        return true
      }).map((x) => ({
        date: parseDate(x.created_at || x.updated_at),
        title: 'ترخيص صيدلية',
        customer: x.client_name || '—',
        receipt_number: '—',
        price: fmt(x.net_amount ?? x.service_value),
        paid: fmt(x.amount_paid),
        method: '—',
        remaining: fmt(Math.max(0, Number(x.net_amount ?? x.service_value ?? 0) - Number(x.amount_paid || 0))),
        status: deriveStatusFromAmounts(x.net_amount ?? x.service_value, x.amount_paid),
        employee: x.created_by_username || '—',
        branch: branchLabelShortAr(x.branch) || '—',
      })),
      ...(legal || []).filter((x) => {
        if (!inRange(x.created_at || x.updated_at, fromDate, toDate)) return false
        if (financeLicenseIds.has(String(x.id || ''))) return false
        return true
      }).map((x) => ({
        date: parseDate(x.created_at || x.updated_at),
        title: 'استشارة قانونية',
        customer: (() => {
          try {
            const cd = typeof x.client_data === 'string' ? JSON.parse(x.client_data) : x.client_data
            return cd?.client_name || '—'
          } catch {
            return '—'
          }
        })(),
        receipt_number: (() => {
          try {
            const cd = typeof x.client_data === 'string' ? JSON.parse(x.client_data) : x.client_data
            return cd?.receipt_number || '—'
          } catch {
            return '—'
          }
        })(),
        price: fmt(x.net_amount ?? x.price),
        paid: fmt(x.paid_amount),
        method: '—',
        remaining: fmt(Math.max(0, Number(x.net_amount ?? x.price ?? 0) - Number(x.paid_amount || 0))),
        status: deriveStatusFromAmounts(x.net_amount ?? x.price, x.paid_amount),
        employee: x.created_by_username || '—',
        branch: branchLabelShortAr(x.branch) || '—',
      })),
    ]
    const rows = [...financeRows, ...legacyRows].sort((a, b) => String(b.date).localeCompare(String(a.date)))
    return {
      subtitle: 'تراخيص واستشارات قانونية',
      metaLines,
      summaryCards: [{ label: 'عدد السجلات', value: String(rows.length), compute: { kind: 'count' } }],
      columns: [
        { key: 'date', label: 'التاريخ' },
        { key: 'title', label: 'النوع' },
        { key: 'customer', label: 'العميل' },
        { key: 'receipt_number', label: 'رقم الايصال' },
        { key: 'price', label: 'القيمة' },
        { key: 'paid', label: 'المدفوع' },
        METHOD_COL,
        { key: 'remaining', label: 'المتبقي' },
        STATUS_COL,
        { key: 'employee', label: 'الموظف' },
        { key: 'branch', label: 'الفرع' },
      ],
      rows,
    }
  }

  if (reportType === 'orders') {
    const [reqs, treasury, paymentMethodMap] = await Promise.all([
      getFinanceRequests('', '', '', branchFilter, false, { strict: true }),
      getTreasuryTransactions('', branchFilter, { strict: true }),
      loadFinancePaymentMethodMap(branchFilter),
    ])
    const mergedReqs = applyTreasuryCancelledToFinanceRequests(reqs || [], treasury || [])
    const rows = filterFinanceRows(mergedReqs, ORDER_MODULES, fromDate, toDate).map((r) => mapFinanceRow(r, paymentMethodMap))
    return {
      subtitle: 'طلبات التسويق',
      metaLines,
      summaryCards: [{ label: 'عدد الطلبات', value: String(rows.length), compute: { kind: 'count' } }],
      columns: [
        { key: 'date', label: 'التاريخ' },
        { key: 'title', label: 'الطلب' },
        { key: 'customer', label: 'العميل' },
        { key: 'receipt_number', label: 'رقم الايصال' },
        { key: 'price', label: 'القيمة' },
        { key: 'paid', label: 'المدفوع' },
        METHOD_COL,
        { key: 'remaining', label: 'المتبقي' },
        STATUS_COL,
        { key: 'employee', label: 'الموظف' },
        { key: 'branch', label: 'الفرع' },
      ],
      rows,
    }
  }

  if (reportType === 'offers') {
    const [reqs, treasury, paymentMethodMap] = await Promise.all([
      getFinanceRequests('', '', '', branchFilter, false, { strict: true }),
      getTreasuryTransactions('', branchFilter, { strict: true }),
      loadFinancePaymentMethodMap(branchFilter),
    ])
    const mergedReqs = applyTreasuryCancelledToFinanceRequests(reqs || [], treasury || [])
    const rows = filterFinanceRows(mergedReqs, OFFER_MODULES, fromDate, toDate).map((r) => mapFinanceRow(r, paymentMethodMap))
    return {
      subtitle: 'عروض التسويق',
      metaLines,
      summaryCards: [{ label: 'عدد العروض', value: String(rows.length), compute: { kind: 'count' } }],
      columns: [
        { key: 'date', label: 'التاريخ' },
        { key: 'title', label: 'العرض' },
        { key: 'customer', label: 'العميل' },
        { key: 'receipt_number', label: 'رقم الايصال' },
        { key: 'price', label: 'القيمة' },
        { key: 'paid', label: 'المدفوع' },
        METHOD_COL,
        { key: 'remaining', label: 'المتبقي' },
        STATUS_COL,
        { key: 'employee', label: 'الموظف' },
        { key: 'branch', label: 'الفرع' },
      ],
      rows,
    }
  }

  if (reportType === 'profit') {
    const report = await getFinanceProfitReport(fromDate, toDate, branchFilter)
    if (!report?.totals) {
      return {
        subtitle: 'تقرير الأرباح',
        metaLines,
        columns: [{ key: 'msg', label: 'تنبيه' }],
        rows: [{ msg: 'تعذر تحميل تقرير الأرباح — تحقق من الاتصال بالخادم' }],
        summaryCards: [],
      }
    }
    const t = report.totals
    const treasExpTotal = Number(t.treasury_expenses_total ?? (Number(t.treasury_expenses_cash || 0) + Number(t.treasury_expenses_bank || 0)))
    const svcExpTotal = Number(t.service_expenses_total || 0)
    const profitFormula =
      report.profit_formula ||
      `صافي الربح = إيداعات الخزنة (${fmt(t.gross_in_total)}) − مصروفات الخزنة (${fmt(treasExpTotal)}) − مصاريف الخدمات (${fmt(svcExpTotal)}) = ${fmt(t.net_profit_total)}`
    const profitFormulaNote =
      report.profit_formula_note ||
      'إيداعات الخزنة = المبلغ الفعلي بعد المستقطعات. مصاريف الخدمة تُخصم مرة واحدة فقط.'
    const lineCols = [
      { key: 'date', label: 'التاريخ' },
      { key: 'type', label: 'النوع' },
      { key: 'title', label: 'البند / الطلب' },
      { key: 'customer', label: 'العميل' },
      { key: 'amount', label: 'المبلغ' },
      METHOD_COL,
      { key: 'employee', label: 'الموظف' },
      { key: 'notes', label: 'ملاحظات' },
    ]
    const mapLine = (row) => ({
      date: row?.date || '—',
      type: row?.type || '—',
      title: row?.title || '—',
      customer: row?.customer || '—',
      amount: fmt(row?.amount),
      method: formatPaymentMethod(row?.method),
      employee: row?.employee || '—',
      notes: row?.notes || '—',
    })
    const calcRows = (report?.calculation_steps || []).map((s) => ({
      label: s.label || '—',
      cash: fmt(s.cash),
      bank: fmt(s.bank),
      total: fmt(s.total),
      _bold: s.bold,
    }))

    return {
      subtitle: 'تقرير الأرباح الفعلي — إيداعات الخزنة ناقص المصروفات',
      reportTotals: t,
      metaLines: [
        ...metaLines,
        'الإيرادات = إيداعات الخزنة الفعلية (المستقطعات اليومية مُستبعدة منها مسبقاً)',
        'مصاريف الخدمة = تكلفة الخدمة — تُخصم مرة واحدة وليست مخصومة من الإيرادات',
      ],
      summaryCards: [
        {
          label: 'إيداعات الخزنة (الإيرادات)',
          value: fmt(t.gross_in_total),
          tone: 'income',
          compute: { kind: 'profitIncome' },
        },
        {
          label: 'مصروفات الخزنة',
          value: fmt(treasExpTotal),
          tone: 'expense',
          compute: { kind: 'sumSection', key: 'amount', sectionTitle: 'مصروفات الخزنة' },
        },
        {
          label: 'مصاريف الخدمة',
          value: fmt(svcExpTotal),
          tone: 'expense',
          compute: { kind: 'sumSection', key: 'amount', sectionTitle: 'مصاريف الخدمات المعتمدة' },
        },
      ],
      profitExplanation: profitFormula,
      profitFormulaNote,
      profitCards: [
        {
          label: 'صافي الربح — كاش',
          value: fmt(t.net_profit_cash),
          compute: { kind: 'profitByMethod', method: 'كاش' },
        },
        {
          label: 'صافي الربح — فيزا',
          value: fmt(t.net_profit_bank),
          compute: { kind: 'profitByMethod', method: 'بنك' },
        },
        ...Object.values(t.accounts || {}).map((a) => ({
          label: `صافي — ${a.name}`,
          value: fmt(a.deposits - a.expenses),
        })),
        {
          label: 'صافي الربح الفعلي',
          value: fmt(t.net_profit_total),
          highlight: true,
          compute: { kind: 'profitTotal' },
        },
      ],
      sections: [
        {
          title: 'خطوات حساب الربح',
          columns: [
            { key: 'label', label: 'البند' },
            { key: 'cash', label: 'كاش' },
            { key: 'bank', label: 'فيزا' },
            { key: 'total', label: 'الإجمالي' },
          ],
          rows: calcRows,
        },
        {
          title: 'سدادات الطلبات',
          columns: lineCols,
          rows: (report?.payments || []).map(mapLine),
        },
        {
          title: 'إيداعات خزنة إضافية (غير مرتبطة بسداد)',
          columns: lineCols,
          rows: (report?.extra_treasury_deposits || []).map(mapLine),
        },
        {
          title: 'مصروفات الخزنة',
          columns: lineCols,
          rows: (report?.treasury_expenses || []).map(mapLine),
        },
        {
          title: 'مصاريف الخدمات المعتمدة',
          columns: lineCols,
          rows: (report?.service_expenses || []).map(mapLine),
        },
        {
          title: 'مستقطعات يومية (مُستبعدة من إيداع الخزنة — للعلم فقط)',
          columns: lineCols,
          rows: (report?.daily_withholding || []).map(mapLine),
        },
      ],
      columns: [],
      rows: [],
    }
  }

  if (reportType === 'custody') {
    const [accounts, treasury] = await Promise.all([
      getEmployeeCustodyAccounts({ branchFilter, status: '' }),
      getTreasuryTransactions('', branchFilter, { strict: true }),
    ])
    const treasuryById = {}
    ;(treasury || []).forEach((t) => {
      if (t?.id) treasuryById[String(t.id)] = t
    })
    const treasuryMethodMap = {}
    Object.entries(treasuryById).forEach(([id, t]) => {
      treasuryMethodMap[id] = formatPaymentMethod(t.payment_method)
    })
    const filteredAccounts = (accounts || []).filter((a) => {
      const d = a.opened_at || a.updated_at || a.created_at
      return inRange(d, fromDate, toDate) || Number(a.balance || 0) > 0
    })
    const movementRows = []
    const accountRows = []
    const custodyAccounts = filteredAccounts.slice(0, 200)
    const custodyMoves = await Promise.all(
      custodyAccounts.map((acc) => getEmployeeCustodyMovements(acc.id).catch(() => [])),
    )
    for (let i = 0; i < custodyAccounts.length; i += 1) {
      const acc = custodyAccounts[i]
      const rawMoves = custodyMoves[i] || []
      const moves = filterCustodyMovesForReport(rawMoves, treasuryById)
      if (!moves.length) continue
      let issued = 0
      let settled = 0
      let balance = 0
      moves.forEach((m) => {
        const amt = Number(m.amount || 0)
        if (m.movement_type === 'issue') {
          issued += amt
          balance += amt
        } else if (m.movement_type === 'return' || m.movement_type === 'settlement') {
          settled += amt
          balance -= amt
        }
      })
      accountRows.push({
        employee: acc.employee_name || '—',
        balance: fmt(Math.max(0, balance)),
        issued: fmt(issued),
        settled: fmt(settled),
        opened: acc.opened_at || '—',
        closed: acc.closed_at || '—',
        status: (acc.status || 'open') === 'open' ? 'قائمة' : 'مغلقة',
      })
      moves.forEach((m) => {
        if (!inRange(m.movement_date, fromDate, toDate)) return
        movementRows.push({
          employee: acc.employee_name || '—',
          type: m.movement_type === 'issue' ? 'صرف' : m.movement_type === 'return' ? 'رد عهدة' : m.movement_type === 'settlement' ? 'تسوية' : m.movement_type || '—',
          amount: fmt(m.amount),
          method: treasuryMethodMap[m.treasury_transaction_id] || '—',
          date: m.movement_date || '—',
          detail: m.purpose || m.settlement_notes || '—',
          balance_after: fmt(Math.max(0, balance)),
          status: (acc.status || 'open') === 'open' ? 'قائمة' : 'مغلقة',
        })
      })
    }
    const openBalance = accountRows
      .filter((a) => a.status === 'قائمة')
      .reduce((s, a) => s + Number(a.balance || 0), 0)
    return {
      subtitle: 'تقرير عهد الموظفين',
      metaLines,
      summaryCards: [
        {
          label: 'حسابات عهد',
          value: String(accountRows.length),
          compute: { kind: 'count', sectionIndex: 0 },
        },
        {
          label: 'رصيد قائم (إجمالي)',
          value: fmt(openBalance),
          compute: {
            kind: 'sum',
            key: 'balance',
            sectionIndex: 0,
            where: { status: 'قائمة' },
          },
        },
        {
          label: 'حركات في الفترة',
          value: String(movementRows.length),
          compute: { kind: 'count', sectionIndex: 1 },
        },
      ],
      sections: [
        {
          title: 'ملخص حسابات العهدة',
          columns: [
            { key: 'employee', label: 'الموظف' },
            { key: 'balance', label: 'الرصيد', filterType: 'number' },
            { key: 'issued', label: 'إجمالي مُصرف', filterType: 'number' },
            { key: 'settled', label: 'إجمالي مُسوّى', filterType: 'number' },
            { key: 'opened', label: 'تاريخ الفتح', filterType: 'date' },
            { key: 'closed', label: 'تاريخ الإغلاق', filterType: 'date' },
            { key: 'status', label: 'الحالة', filterType: 'choice' },
          ],
          rows: accountRows,
        },
        {
          title: 'حركات العهدة في الفترة',
          columns: [
            { key: 'employee', label: 'الموظف' },
            { key: 'type', label: 'النوع', filterType: 'choice' },
            { key: 'amount', label: 'المبلغ', filterType: 'number' },
            METHOD_COL,
            { key: 'date', label: 'التاريخ', filterType: 'date' },
            { key: 'detail', label: 'البيان' },
            { key: 'status', label: 'حالة الحساب', filterType: 'choice' },
          ],
          rows: movementRows,
        },
      ],
      columns: [],
      rows: [],
    }
  }

  if (reportType === 'employee') {
    const username = String(employeeUsername || '').trim()
    if (!username) {
      return {
        subtitle: 'اختر موظفاً لعرض التقرير',
        metaLines,
        columns: [{ key: 'msg', label: 'تنبيه' }],
        rows: [{ msg: 'يرجى اختيار موظف من القائمة' }],
        summaryCards: [],
      }
    }

    const [closing, profiles, attendance, compensations, financeReqs, treasury, paymentMethodMap] = await Promise.all([
      getEmployeeClosingReport({ dateFrom: fromDate, dateTo: toDate, username, branchFilter }),
      getEmployeeAccountProfiles('', branchFilter).catch(() => []),
      getEmployeeAttendanceLogs('', branchFilter).catch(() => []),
      getEmployeeCompensations('', branchFilter).catch(() => []),
      getFinanceRequests('', '', '', branchFilter, false, { strict: true }),
      getTreasuryTransactions('', branchFilter, { strict: true }),
      loadFinancePaymentMethodMap(branchFilter),
    ])

    const sel = closing?.selected
    const profile = (profiles || []).find(
      (p) =>
        String(p.employee_name || '').trim() === username ||
        String(p.employee_id || '').trim() === username
    )

    const mergedReqs = applyTreasuryCancelledToFinanceRequests(financeReqs || [], treasury || [])
    const activityRows = mergedReqs
      .filter(
        (r) =>
          String(r.created_by_username || '').trim() === username &&
          inRange(r.updated_at || r.created_at, fromDate, toDate)
      )
      .map((r) => mapFinanceRow(r, paymentMethodMap))

    const payRows = (sel?.payments || []).map((p) => ({
      date: parseDate(p.payment_date),
      title: p.request_title || '—',
      customer: p.customer_name || '—',
      amount: fmt(p.amount),
      method: formatPaymentMethod(p.method || p.payment_method),
      notes: (p.notes || '').slice(0, 80),
    }))

    const expRows = (sel?.expenses || []).map((e) => ({
      date: parseDate(e.expense_date),
      item: e.expense_item || '—',
      title: e.request_title || '—',
      amount: fmt(e.amount),
      method: '—',
      notes: (e.notes || '').slice(0, 80),
    }))

    const svcRows = (sel?.service_expense_breakdown || []).map((s) => ({
      title: s.request_title || '—',
      customer: s.customer_name || '—',
      amount: fmt(s.service_expenses),
    }))

    const attRows = (attendance || [])
      .filter(
        (a) =>
          (String(a.employee_name || '').includes(username) ||
            String(a.employee_id || '').includes(username)) &&
          inRange(a.work_date, fromDate, toDate)
      )
      .map((a) => ({
        date: parseDate(a.work_date),
        checkIn: a.check_in_time || '—',
        checkOut: a.check_out_time || '—',
        worked: a.worked_minutes != null ? `${a.worked_minutes} د` : '—',
        late: a.late_minutes != null ? `${a.late_minutes} د` : '—',
      }))

    const compRows = (compensations || [])
      .filter(
        (c) =>
          (String(c.employee_name || '').includes(username) ||
            String(c.employee_id || '').includes(username)) &&
          inRange(c.comp_date, fromDate, toDate)
      )
      .map((c) => ({
        date: parseDate(c.comp_date),
        type: c.comp_type || '—',
        amount: fmt(c.amount),
        notes: (c.notes || '').slice(0, 80),
      }))

    return {
      subtitle: `تقرير شامل للموظف: ${username}`,
      metaLines: [
        ...metaLines,
        profile ? `ملف الموظف: ${profile.employee_name || username}` : '',
        profile?.hourly_rate != null ? `سعر الساعة: ${fmt(profile.hourly_rate)}` : '',
      ].filter(Boolean),
      summaryCards: sel
        ? [
            {
              label: 'إجمالي السدادات',
              value: fmt(sel.payments_total),
              compute: { kind: 'sumSection', key: 'amount', sectionTitle: 'ملخص النشاط المالي (سدادات)' },
            },
            {
              label: 'مصاريف خدمات',
              value: fmt(sel.expenses_total),
              compute: { kind: 'sumSection', key: 'amount', sectionTitle: 'مصاريف الخدمات المعتمدة' },
            },
            {
              label: 'صافي التسليم',
              value: fmt(sel.net_handover),
              compute: {
                kind: 'netHandover',
                key: 'amount',
                plusTitles: ['ملخص النشاط المالي (سدادات)'],
                minusTitles: ['مصروفات الطلبات المسجلة', 'مصاريف الخدمات المعتمدة'],
              },
            },
            {
              label: 'طلبات منفذة',
              value: String(sel.distinct_requests_count || 0),
              compute: { kind: 'count', sectionTitle: 'الطلبات المالية' },
            },
          ]
        : [],
      sections: [
        { title: 'ملخص النشاط المالي (سدادات)', columns: [
          { key: 'date', label: 'التاريخ' }, { key: 'title', label: 'الطلب' }, { key: 'customer', label: 'العميل' },
          { key: 'amount', label: 'المبلغ' }, { key: 'method', label: 'طريقة الدفع' }, { key: 'notes', label: 'ملاحظات' },
        ], rows: payRows },
        { title: 'مصروفات الطلبات المسجلة', columns: [
          { key: 'date', label: 'التاريخ' }, { key: 'item', label: 'البند' }, { key: 'title', label: 'الطلب' },
          { key: 'amount', label: 'المبلغ' }, METHOD_COL, { key: 'notes', label: 'ملاحظات' },
        ], rows: expRows },
        { title: 'مصاريف الخدمات المعتمدة', columns: [
          { key: 'title', label: 'الطلب' }, { key: 'customer', label: 'العميل' }, { key: 'amount', label: 'المبلغ' },
        ], rows: svcRows },
        { title: 'الطلبات المالية', columns: [
          { key: 'date', label: 'التاريخ' }, { key: 'title', label: 'الطلب' }, { key: 'customer', label: 'العميل' },
          { key: 'receipt_number', label: 'رقم الايصال' },
          { key: 'price', label: 'القيمة' }, { key: 'paid', label: 'المدفوع' }, METHOD_COL,
          { key: 'remaining', label: 'المتبقي' }, STATUS_COL,
        ], rows: activityRows },
        { title: 'حضور وانصراف', columns: [
          { key: 'date', label: 'التاريخ' }, { key: 'checkIn', label: 'حضور' }, { key: 'checkOut', label: 'انصراف' },
          { key: 'worked', label: 'ساعات العمل' }, { key: 'late', label: 'تأخير' },
        ], rows: attRows },
        { title: 'مكافآت / خصومات', columns: [
          { key: 'date', label: 'التاريخ' }, { key: 'type', label: 'النوع' }, { key: 'amount', label: 'المبلغ' }, { key: 'notes', label: 'ملاحظات' },
        ], rows: compRows },
      ],
      columns: [],
      rows: [],
    }
  }

  return {
    subtitle: '',
    metaLines,
    columns: [{ key: 'msg', label: '—' }],
    rows: [{ msg: 'نوع تقرير غير معروف' }],
    summaryCards: [],
  }
}

export const loadEmployeeUsernames = async ({ branchFilter, fromDate, toDate } = {}) => {
  const closing = await getEmployeeClosingReport({ dateFrom: fromDate, dateTo: toDate, branchFilter })
  const names = new Set((closing?.account_names || []).filter(Boolean))
  ;(closing?.by_employee || []).forEach((e) => {
    if (e?.username) names.add(String(e.username).trim())
  })
  const profiles = await getEmployeeAccountProfiles('', branchFilter).catch(() => [])
  ;(profiles || []).forEach((p) => {
    if (p?.employee_name) names.add(String(p.employee_name).trim())
  })
  return Array.from(names).filter((n) => n && !n.includes('بدون اسم')).sort((a, b) => a.localeCompare(b, 'ar'))
}
