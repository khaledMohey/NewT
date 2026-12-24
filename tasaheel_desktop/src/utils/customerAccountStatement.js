import { labelForModuleKey } from './customerServiceLabels'
import { resolveLogoUrl } from './logoUrl'
import { openHtmlDocument } from './openHtmlDocument'
import { akTechCreditHtml } from './akTechBrand'
import { financeRowMatchesCustomer } from './financeCustomerMatch'
import { formatMoneyDisplay } from './numberFormat'

export const formatStatementMoney = (n) => formatMoneyDisplay(n)

/** عناوين أعمدة حركة الحساب (بديل مدين/دائن) */
export const LEDGER_COL_CHARGE = 'عليه'
export const LEDGER_COL_PAYMENT = 'دفع'

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const isServiceBudgetExpense = (e) => {
  const id = String(e?.id || '')
  const item = String(e?.expense_item || '')
  return id.includes('service-expense-budget') || item.includes('مصاريف الخدمة (من تسجيل الطلب)')
}

const dateInRange = (d, from, to) => {
  if (!d) return !from && !to
  const ds = String(d).slice(0, 10)
  if (from && ds < from) return false
  if (to && ds > to) return false
  return true
}

/** بناء كشف حساب محلياً (أوفلاين) من صفوف المالية ومعاملات كل طلب. */
export async function buildCustomerStatementOffline(customer, {
  branchFilter = null,
  dateFrom = '',
  dateTo = '',
  getFinanceRequests,
  getFinanceRequestTransactions,
  getCustomerPayments,
}) {
  const financeRows = await getFinanceRequests('', '', '', branchFilter, false, { strict: true })
  const match = (row) => financeRowMatchesCustomer(row, customer)

  const matched = (financeRows || []).filter(match)
  const seen = new Set()
  const services = []
  const ledger = []

  for (const rec of matched) {
    const key = `${rec.module_key}:${rec.request_id}`
    if (seen.has(key)) continue
    seen.add(key)

    const mk = rec.module_key
    const rid = String(rec.request_id)
    const title = String(rec.title || '').trim()
    const label = labelForModuleKey(mk, title) === mk ? title : `${labelForModuleKey(mk, title)}${title ? ` — ${title}` : ''}`

    const tx = await getFinanceRequestTransactions(mk, rid).catch(() => ({
      payments: [],
      expenses: [],
      totals: { total_payments: 0, total_expenses: 0 },
    }))
    const paymentLines = tx?.payments || []
    const expenseLines = tx?.expenses || []
    const totalPayments = Math.round(paymentLines.reduce((s, p) => s + Number(p.amount || 0), 0) * 100) / 100
    const serviceExpenses = Math.round(expenseLines.filter(isServiceBudgetExpense).reduce((s, e) => s + Number(e.amount || 0), 0) * 100) / 100
    const totalRecorded = Math.round(expenseLines.filter((e) => !isServiceBudgetExpense(e)).reduce((s, e) => s + Number(e.amount || 0), 0) * 100) / 100
    const totalExpenses = Math.round(Math.max(serviceExpenses, totalRecorded) * 100) / 100
    const profit = Math.round((totalPayments - totalExpenses) * 100) / 100

    const price = Math.max(0, Number(rec.price || 0))
    const paid = Math.max(0, Number(rec.paid_amount || 0))
    const remaining = Math.max(0, price - paid)
    const serviceDate = String(rec.updated_at || rec.created_at || '').slice(0, 10)

    if (dateFrom || dateTo) {
      let inRange = dateInRange(serviceDate, dateFrom, dateTo)
      if (!inRange) inRange = paymentLines.some((p) => dateInRange(p.payment_date, dateFrom, dateTo))
      if (!inRange) inRange = expenseLines.some((e) => dateInRange(e.expense_date, dateFrom, dateTo))
      if (!inRange) continue
    }

    services.push({
      module_key: mk,
      request_id: rid,
      title,
      label,
      date: serviceDate,
      price,
      paid,
      remaining,
      service_expenses: serviceExpenses,
      recorded_expenses: totalRecorded,
      total_expenses: totalExpenses,
      profit,
      payments: paymentLines,
      expenses: expenseLines,
    })

    if (price > 0 && dateInRange(serviceDate, dateFrom, dateTo)) {
      ledger.push({ date: serviceDate, description: `مستحق — ${label}`, type: 'charge', debit: price, credit: 0, expense: 0, service_ref: label, sort_key: `${serviceDate}|0|${rid}` })
    }
    paymentLines.forEach((p) => {
      const pd = String(p.payment_date || '').slice(0, 10)
      if (!dateInRange(pd, dateFrom, dateTo)) return
      const amt = Number(p.amount || 0)
      if (!(amt > 0)) return
      ledger.push({ date: pd, description: `سداد — ${label}`, type: 'payment', debit: 0, credit: amt, expense: 0, service_ref: label, sort_key: `${pd}|1|${p.id}` })
    })
    expenseLines.forEach((e) => {
      const ed = String(e.expense_date || serviceDate).slice(0, 10)
      if (!dateInRange(ed, dateFrom, dateTo)) return
      const amt = Number(e.amount || 0)
      if (!(amt > 0)) return
      ledger.push({ date: ed, description: `مصروف — ${e.expense_item || 'مصروف'} — ${label}`, type: 'expense', debit: 0, credit: 0, expense: amt, service_ref: label, sort_key: `${ed}|2|${e.id}` })
    })
  }

  const customerPayments = await getCustomerPayments(customer.id).catch(() => [])
  const customerPaymentLines = []
  ;(customerPayments || []).forEach((p) => {
    const pd = String(p.payment_date || p.paymentDate || '').slice(0, 10)
    if (!dateInRange(pd, dateFrom, dateTo)) return
    const amt = Number(p.amount || 0)
    customerPaymentLines.push({ amount: amt, details: p.details || '', payment_date: pd })
    ledger.push({ date: pd, description: `سداد مباشر — ${p.details || 'دفعة على حساب العميل'}`, type: 'customer_payment', debit: 0, credit: amt, expense: 0, service_ref: '', sort_key: `${pd}|3|${p.id || amt}` })
  })

  ledger.sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.sort_key).localeCompare(String(b.sort_key)))
  let balance = 0
  ledger.forEach((line) => {
    if (line.type === 'charge') balance += Number(line.debit || 0)
    else if (line.type === 'payment' || line.type === 'customer_payment') balance -= Number(line.credit || 0)
    line.balance = Math.round(balance * 100) / 100
  })

  const totals = {
    total_price: Math.round(services.reduce((s, r) => s + r.price, 0) * 100) / 100,
    total_paid: Math.round(services.reduce((s, r) => s + r.paid, 0) * 100) / 100,
    total_remaining: Math.round(services.reduce((s, r) => s + r.remaining, 0) * 100) / 100,
    total_service_expenses: Math.round(services.reduce((s, r) => s + r.service_expenses, 0) * 100) / 100,
    total_recorded_expenses: Math.round(services.reduce((s, r) => s + r.recorded_expenses, 0) * 100) / 100,
    total_expenses: Math.round(services.reduce((s, r) => s + r.total_expenses, 0) * 100) / 100,
    net_profit: Math.round(services.reduce((s, r) => s + r.profit, 0) * 100) / 100,
    customer_payments_total: Math.round(customerPaymentLines.reduce((s, p) => s + p.amount, 0) * 100) / 100,
    services_count: services.length,
  }

  return {
    customer,
    period: { from: dateFrom || null, to: dateTo || null },
    services,
    customer_payments: customerPaymentLines,
    ledger,
    totals,
  }
}

export function buildCustomerStatementPrintHtml(statement) {
  const c = statement?.customer || {}
  const t = statement?.totals || {}
  const period = statement?.period || {}
  const periodLabel = period.from || period.to
    ? `${period.from || '…'} — ${period.to || '…'}`
    : 'كل الفترة'
  const logo = resolveLogoUrl(false)

  const serviceRows = (statement?.services || []).map((s) => `
    <tr>
      <td>${esc(s.label)}</td>
      <td>${esc(s.date || '')}</td>
      <td>${formatStatementMoney(s.price)}</td>
      <td>${formatStatementMoney(s.paid)}</td>
      <td>${formatStatementMoney(s.remaining)}</td>
      <td>${formatStatementMoney(s.service_expenses)}</td>
      <td>${formatStatementMoney(s.recorded_expenses)}</td>
      <td>${formatStatementMoney(s.total_expenses)}</td>
      <td><strong>${formatStatementMoney(s.profit)}</strong></td>
    </tr>`).join('')

  const ledgerRows = (statement?.ledger || []).map((l) => `
    <tr>
      <td>${esc(l.date || '')}</td>
      <td>${esc(l.description || '')}</td>
      <td>${l.debit > 0 ? formatStatementMoney(l.debit) : '—'}</td>
      <td>${l.credit > 0 ? formatStatementMoney(l.credit) : '—'}</td>
      <td>${l.expense > 0 ? formatStatementMoney(l.expense) : '—'}</td>
      <td>${formatStatementMoney(l.balance)}</td>
    </tr>`).join('')

  return `<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>كشف حساب — ${esc(c.client_name)}</title>
<style>
@page { size: A4; margin: 12mm; }
body { font-family: 'Segoe UI', Tahoma, Arial, sans-serif; direction: rtl; color: #111; font-size: 12px; }
.hdr { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 16px; border-bottom: 2px solid #0f766e; padding-bottom: 10px; }
.logo { max-height: 52px; }
h1 { margin: 0 0 4px; font-size: 20px; color: #0f766e; }
.meta { color: #555; font-size: 11px; line-height: 1.6; }
.cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 14px 0; }
.card { border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px; text-align: center; }
.card .lbl { font-size: 10px; color: #64748b; }
.card .val { font-size: 15px; font-weight: 700; color: #0f766e; margin-top: 4px; }
h2 { font-size: 14px; margin: 16px 0 8px; color: #0f766e; }
table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
th, td { border: 1px solid #cbd5e1; padding: 6px 5px; text-align: right; }
th { background: #f1f5f9; font-size: 11px; }
.profit-pos { color: #047857; }
.profit-neg { color: #b91c1c; }
</style></head><body>
<div class="hdr">
  <div>
    <h1>كشف حساب عميل</h1>
    <div class="meta">
      <div><strong>${esc(c.client_name)}</strong></div>
      <div>تليفون: ${esc(c.phone || '—')} | قومي: ${esc(c.national_id || '—')}</div>
      <div>الفترة: ${esc(periodLabel)} | تاريخ الطباعة: ${new Date().toLocaleDateString('ar-EG')}</div>
    </div>
  </div>
  ${logo ? `<img class="logo" src="${esc(logo)}" alt="" />` : ''}
</div>
<div class="cards">
  <div class="card"><div class="lbl">إجمالي الخدمات</div><div class="val">${formatStatementMoney(t.total_price)}</div></div>
  <div class="card"><div class="lbl">إجمالي السداد</div><div class="val">${formatStatementMoney(t.total_paid)}</div></div>
  <div class="card"><div class="lbl">المتبقي على العميل</div><div class="val">${formatStatementMoney(t.total_remaining)}</div></div>
  <div class="card"><div class="lbl">صافي الربح</div><div class="val ${Number(t.net_profit) >= 0 ? 'profit-pos' : 'profit-neg'}">${formatStatementMoney(t.net_profit)}</div></div>
</div>
<div class="cards">
  <div class="card"><div class="lbl">مصاريف الخدمات</div><div class="val">${formatStatementMoney(t.total_service_expenses)}</div></div>
  <div class="card"><div class="lbl">مصروفات مسجلة</div><div class="val">${formatStatementMoney(t.total_recorded_expenses)}</div></div>
  <div class="card"><div class="lbl">إجمالي التكاليف</div><div class="val">${formatStatementMoney(t.total_expenses)}</div></div>
  <div class="card"><div class="lbl">عدد الخدمات</div><div class="val">${t.services_count || 0}</div></div>
</div>
<h2>تفصيل الخدمات والربح</h2>
<table>
  <tr><th>الخدمة</th><th>التاريخ</th><th>المستحق</th><th>المدفوع</th><th>المتبقي</th><th>مصاريف خدمة</th><th>مصروفات</th><th>إجمالي تكلفة</th><th>الربح</th></tr>
  ${serviceRows || '<tr><td colspan="9">لا توجد خدمات</td></tr>'}
</table>
<h2>حركة الحساب</h2>
<table>
  <tr><th>التاريخ</th><th>البيان</th><th>${LEDGER_COL_CHARGE}</th><th>${LEDGER_COL_PAYMENT}</th><th>مصروف (تكلفة)</th><th>الرصيد</th></tr>
  ${ledgerRows || '<tr><td colspan="6">لا توجد حركات</td></tr>'}
</table>
${akTechCreditHtml({ logoHeight: 30, fontSize: 11, marginTop: 12 })}
</body></html>`
}

const statementFileSafeName = (name) =>
  String(name || 'عميل')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 80) || 'عميل'

const statementPeriodLabel = (period) => {
  const from = period?.from || ''
  const to = period?.to || ''
  if (from || to) return `${from || '…'} — ${to || '…'}`
  return 'كل الفترة'
}

const downloadBlob = (blob, filename) => {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

const EXCEL_COLS = 9

/** جدول Excel واحد منسّق بعرض ثابت لكل الأقسام */
function buildCustomerStatementExcelHtml(statement) {
  const c = statement.customer || {}
  const t = statement.totals || {}
  const period = statement.period || {}
  const services = statement.services || []
  const ledger = statement.ledger || []
  const direct = statement.customer_payments || []

  const htmlRows = []

  const rowTitle = (text) => htmlRows.push(`<tr class="doc-title"><td colspan="${EXCEL_COLS}">${esc(text)}</td></tr>`)
  const rowMeta = (text) => htmlRows.push(`<tr class="doc-meta"><td colspan="${EXCEL_COLS}">${esc(text)}</td></tr>`)
  const rowGap = () => htmlRows.push(`<tr class="spacer"><td colspan="${EXCEL_COLS}">&nbsp;</td></tr>`)
  const rowSection = (text) => htmlRows.push(`<tr class="section-title"><td colspan="${EXCEL_COLS}">${esc(text)}</td></tr>`)
  const rowHeaders = (cells) => {
    htmlRows.push(`<tr class="col-header">${cells.map((cell) => `<th>${esc(cell)}</th>`).join('')}</tr>`)
  }
  const rowData = (cells, { alt = false, summary = false } = {}) => {
    const cls = alt ? ' class="alt"' : ''
    const tds = cells.map((cell, ci) => {
      if (summary && ci % 2 === 0 && typeof cell === 'string') {
        return `<td class="summary-label">${esc(cell)}</td>`
      }
      if (typeof cell === 'number') return `<td class="num" x:num>${cell}</td>`
      if (cell === '') return '<td></td>'
      return `<td>${esc(cell)}</td>`
    })
    htmlRows.push(`<tr${cls}>${tds.join('')}</tr>`)
  }

  rowTitle(`كشف حساب عميل — ${c.client_name || '—'}`)
  rowMeta(`تليفون: ${c.phone || '—'}  |  قومي: ${c.national_id || '—'}  |  الفترة: ${statementPeriodLabel(period)}  |  تاريخ التصدير: ${new Date().toLocaleDateString('ar-EG')}`)
  rowGap()

  rowSection('الملخص المالي')
  rowData(['إجمالي الخدمات', Number(t.total_price) || 0, 'المدفوع', Number(t.total_paid) || 0, 'المتبقي', Number(t.total_remaining) || 0, 'صافي الربح', Number(t.net_profit) || 0, ''], { summary: true })
  rowData(['مصاريف الخدمات', Number(t.total_service_expenses) || 0, 'مصروفات مسجلة', Number(t.total_recorded_expenses) || 0, 'إجمالي التكاليف', Number(t.total_expenses) || 0, 'عدد الخدمات', Number(t.services_count) || 0, ''], { alt: true, summary: true })
  if (Number(t.customer_payments_total) > 0) {
    rowData(['سدادات مباشرة', Number(t.customer_payments_total) || 0, '', '', '', '', '', '', ''], { summary: true })
  }
  rowGap()

  rowSection('تفصيل الخدمات والربح')
  rowHeaders(['الخدمة', 'التاريخ', 'المستحق', 'المدفوع', 'المتبقي', 'مصاريف خدمة', 'مصروفات', 'إجمالي تكلفة', 'الربح'])
  if (!services.length) {
    rowData(['لا توجد خدمات', '', '', '', '', '', '', '', ''])
  } else {
    services.forEach((s, i) => {
      rowData([
        s.label || '', s.date || '',
        Number(s.price) || 0, Number(s.paid) || 0, Number(s.remaining) || 0,
        Number(s.service_expenses) || 0, Number(s.recorded_expenses) || 0,
        Number(s.total_expenses) || 0, Number(s.profit) || 0,
      ], { alt: i % 2 === 1 })
    })
  }
  rowGap()

  rowSection('تفاصيل السداد والمصروف لكل خدمة')
  rowHeaders(['الخدمة', 'النوع', 'التاريخ', 'البيان', 'المبلغ', '', '', '', ''])
  let detailIdx = 0
  let hasDetails = false
  for (const s of services) {
    for (const p of s.payments || []) {
      hasDetails = true
      rowData([s.label || '', 'سداد', String(p.payment_date || '').slice(0, 10), p.method || '—', Number(p.amount) || 0, '', '', '', ''], { alt: detailIdx % 2 === 1 })
      detailIdx += 1
    }
    for (const e of s.expenses || []) {
      hasDetails = true
      rowData([s.label || '', 'مصروف', String(e.expense_date || '').slice(0, 10), e.expense_item || 'مصروف', Number(e.amount) || 0, '', '', '', ''], { alt: detailIdx % 2 === 1 })
      detailIdx += 1
    }
  }
  if (!hasDetails) rowData(['لا توجد تفاصيل', '', '', '', '', '', '', '', ''])
  rowGap()

  rowSection('حركة الحساب')
  rowHeaders(['التاريخ', 'البيان', LEDGER_COL_CHARGE, LEDGER_COL_PAYMENT, 'مصروف (تكلفة)', 'الرصيد', '', '', ''])
  if (!ledger.length) {
    rowData(['لا توجد حركات', '', '', '', '', '', '', '', ''])
  } else {
    ledger.forEach((l, i) => {
      rowData([
        l.date || '', l.description || '',
        Number(l.debit) || 0, Number(l.credit) || 0, Number(l.expense) || 0, Number(l.balance) || 0,
        '', '', '',
      ], { alt: i % 2 === 1 })
    })
  }

  if (direct.length) {
    rowGap()
    rowSection('سدادات مباشرة على حساب العميل')
    rowHeaders(['التاريخ', 'البيان', 'المبلغ', '', '', '', '', '', ''])
    direct.forEach((p, i) => {
      rowData([p.payment_date || '', p.details || '—', Number(p.amount) || 0, '', '', '', '', '', ''], { alt: i % 2 === 1 })
    })
  }

  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" dir="rtl" lang="ar">
<head>
<meta charset="utf-8" />
<!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet>
<x:Name>كشف حساب</x:Name><x:WorksheetOptions><x:DisplayRightToLeft/></x:WorksheetOptions>
</x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]-->
<style>
body { font-family: 'Segoe UI', Tahoma, Arial, sans-serif; direction: rtl; margin: 0; padding: 8px; }
table.main { width: 100%; border-collapse: collapse; table-layout: fixed; }
col.c-wide { width: 180px; }
col.c-med { width: 95px; }
col.c-num { width: 88px; }
td, th { border: 1px solid #64748b; padding: 8px 6px; text-align: right; vertical-align: middle; font-size: 11px; word-wrap: break-word; }
tr.col-header th { background: #0f766e; color: #fff; font-weight: 700; text-align: center; }
tr.doc-title td { background: #134e4a; color: #fff; font-size: 16px; font-weight: 700; border: 1px solid #134e4a; padding: 12px 10px; }
tr.doc-meta td { background: #f0fdfa; color: #334155; font-size: 10px; border-color: #99f6e4; padding: 8px 10px; }
tr.section-title td { background: #e2e8f0; color: #0f766e; font-weight: 700; font-size: 12px; border-color: #94a3b8; padding: 10px 8px; }
tr.spacer td { border: none; background: #fff; height: 10px; padding: 4px; }
td.summary-label { background: #f8fafc; color: #475569; font-weight: 600; }
td.num { mso-number-format: "#,##0.00"; text-align: center; font-weight: 600; color: #0f172a; }
tr.alt td { background: #f8fafc; }
tr.alt td.summary-label { background: #f1f5f9; }
</style>
</head>
<body>
<table class="main" dir="rtl">
<colgroup>
  <col class="c-wide"/><col class="c-num"/><col class="c-med"/><col class="c-num"/>
  <col class="c-med"/><col class="c-num"/><col class="c-med"/><col class="c-num"/><col class="c-num"/>
</colgroup>
<tbody>
${htmlRows.join('\n')}
</tbody>
</table>
</body></html>`
}

/** تصدير كشف الحساب كملف Excel بجداول منسّقة */
export function exportCustomerStatementExcel(statement) {
  if (!statement || statement.error) {
    return { success: false, error: statement?.error || 'لا يوجد كشف حساب للتصدير' }
  }

  const clientName = statement.customer?.client_name || 'عميل'
  const filename = `كشف-حساب-${statementFileSafeName(clientName)}.xls`

  try {
    const html = buildCustomerStatementExcelHtml(statement)
    const blob = new Blob(['\ufeff', html], { type: 'application/vnd.ms-excel;charset=utf-8' })
    downloadBlob(blob, filename)
    return { success: true, filename }
  } catch (err) {
    return { success: false, error: err?.message || 'فشل تصدير Excel' }
  }
}

/** معاينة كشف الحساب وتصدير PDF (من نافذة الطباعة اختر Microsoft Print to PDF) */
export function exportCustomerStatementPdf(statement) {
  if (!statement || statement.error) return false
  const html = buildCustomerStatementPrintHtml(statement)
  const title = `كشف حساب — ${statement?.customer?.client_name || 'عميل'}`
  return openHtmlDocument(html, { title, autoPrint: false })
}
