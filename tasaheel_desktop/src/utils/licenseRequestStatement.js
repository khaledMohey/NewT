import { accountMethodLabel } from './paymentMethods'
import { formatMoneyDisplay } from './numberFormat'
import { localDate } from './localDate'

const statementLogoUrl = () => {
  const base = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || './'
  const normalized = base.endsWith('/') ? base : `${base}/`
  const src = `${normalized}tasheel-logo.png`
  if (typeof window === 'undefined') return src
  try {
    return new URL(src, window.location.href).href
  } catch {
    return src
  }
}

const esc = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const money = (value) => formatMoneyDisplay(Number(value) || 0)

const movementDate = (item) => localDate(item?.payment_date || item?.expense_date || item?.created_at)

const methodLabel = (item) => {
  const raw = String(item?.payment_method || item?.method || '').trim().toLowerCase()
  const account = accountMethodLabel(raw)
  if (account) return account
  if (!raw) return '—'
  if (raw === 'bank' || raw.includes('بنك') || raw.includes('فيزا') || raw.includes('visa')) return 'بنك'
  if (raw === 'cash' || raw.includes('كاش') || raw.includes('نقد')) return 'كاش'
  return item?.method || item?.payment_method || '—'
}

export function buildLicenseRequestStatementHtml({ details, request, transactions, progress = null }) {
  const customer = details?.customer_name || request?.customer_name || 'بدون اسم'
  const title = details?.title || request?.title || 'طلب ترخيص'
  const phone = details?.phone || details?.customer_phone || request?.phone || request?.customer_phone || ''
  const price = Number(details?.price || request?.price || 0)
  const paid = Number(details?.paid_amount || request?.paid_amount || 0)
  const remainingToPay = Number(details?.remaining_amount ?? request?.remaining_amount ?? Math.max(price - paid, 0))
  const spent = Number(transactions?.totals?.total_expenses || 0)
  const remainingWithUs = Number(
    details?.client_money_remaining_with_us ?? transactions?.totals?.client_money_remaining_with_us ?? Math.max(paid - spent, 0),
  )
  const logo = statementLogoUrl()
  const printedAt = new Date().toLocaleDateString('ar-EG')
  const movements = [
    ...(transactions?.payments || []).map((p) => ({
      date: movementDate(p),
      type: 'سداد',
      tone: 'pay',
      amount: Number(p.amount || 0),
      reason: p.notes || (accountMethodLabel(p.payment_method || p.method) ? `سداد - ${accountMethodLabel(p.payment_method || p.method)}` : p.payment_method === 'bank' || p.method === 'bank' ? 'سداد بنكي' : 'سداد نقدي'),
      method: methodLabel(p),
    })),
    ...(transactions?.expenses || [])
      .filter((e) => !String(e?.id || '').includes('service-expense-budget'))
      .map((e) => ({
        date: movementDate(e),
        type: 'صرف من فلوس العميل',
        tone: 'out',
        amount: Number(e.amount || 0),
        reason: [e.expense_item, e.notes].filter(Boolean).join(' — ') || 'مصروف',
        method: methodLabel(e),
      })),
  ].sort((a, b) => String(a.date).localeCompare(String(b.date)))

  const rows = movements.length
    ? movements.map((m) => `
        <tr>
          <td>${esc(m.date || '—')}</td>
          <td><span class="pill ${m.tone}">${esc(m.type)}</span></td>
          <td class="num">${money(m.amount)}</td>
          <td>${esc(m.method)}</td>
          <td>${esc(m.reason)}</td>
        </tr>`).join('')
    : '<tr><td colspan="5" class="empty">لا توجد حركات مسجلة على هذا الطلب</td></tr>'

  const stages = progress ? `
    <h2>مراحل الطلب — خلص ${progress.done} من ${progress.papers.length}${progress.issued ? ' — تم صدور الرخصة' : ''}</h2>
    <table>
      <thead><tr><th>الورقة</th><th>الحالة</th><th>تاريخ الحصول عليها</th></tr></thead>
      <tbody>${progress.papers.map((p) => `
        <tr>
          <td>${esc(p.label)}</td>
          <td><span class="pill ${p.done ? 'pay' : 'wait'}">${p.done ? 'تم' : 'لسه'}</span></td>
          <td>${esc(p.date || '—')}</td>
        </tr>`).join('')}
      </tbody>
    </table>` : ''

  return `<!DOCTYPE html>
<html dir="rtl" lang="ar">
<head>
  <meta charset="utf-8" />
  <title>كشف حساب الطلب — ${esc(customer)}</title>
  <style>
    @page { size: A4; margin: 10mm; }
    * { box-sizing: border-box; }
    html, body { margin: 0; background: #fff; }
    body { font-family: Tahoma, "Segoe UI", Arial, sans-serif; color: #0f172a; }
    .sheet { padding: 4px; }
    .hdr {
      background: #bfdbfe; color: #0f172a; border-radius: 14px; padding: 14px 16px;
      -webkit-print-color-adjust: exact; print-color-adjust: exact;
    }
    .hdr-top { display: flex; justify-content: space-between; align-items: center; gap: 16px; }
    .hdr img { height: 64px; width: auto; object-fit: contain; display: block; mix-blend-mode: multiply; }
    .eyebrow { margin: 0 0 2px; color: #1e3a8a; font-size: 12px; }
    .hdr h1 { font-size: 22px; margin: 0; font-weight: 800; color: #0f2744; }
    .who {
      display: grid; grid-template-columns: 0.8fr 1.5fr 0.8fr; gap: 8px 14px;
      margin-top: 12px; padding-top: 10px; border-top: 1px solid #93c5fd;
    }
    .who .label { color: #1e40af; font-size: 12px; margin-bottom: 2px; }
    .who .value { font-weight: 800; font-size: 15px; color: #0f172a; }
    h2 { font-size: 15px; margin: 14px 0 8px; color: #0f3d4c; }
    table { width: 100%; border-collapse: collapse; }
    th, td { padding: 8px 10px; text-align: right; font-size: 13px; border-bottom: 1px solid #e2e8f0; }
    th { background: #eff6ff; color: #1e3a8a; font-weight: 700; border-bottom: 2px solid #93c5fd; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .sum { margin-top: 12px; }
    .sum td:last-child, .sum th:last-child { text-align: left; }
    .sum tr.total td { background: #eff6ff; font-weight: 800; }
    .num { font-weight: 800; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .pill { display: inline-block; border-radius: 999px; padding: 2px 8px; font-size: 12px; font-weight: 700; }
    .pill.pay { background: #d1fae5; color: #065f46; }
    .pill.out { background: #ffe4e6; color: #9f1239; }
    .pill.wait { background: #fef3c7; color: #92400e; }
    .empty { text-align: center; color: #64748b; padding: 16px; }
    .foot {
      margin-top: 14px; padding-top: 8px; border-top: 1px solid #e2e8f0;
      display: flex; justify-content: space-between; color: #64748b; font-size: 12px;
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="hdr">
      <div class="hdr-top">
        <div>
          <p class="eyebrow">تساهيل للاستشارات الصيدلية والطبية</p>
          <h1>كشف حساب الطلب</h1>
        </div>
        <img src="${esc(logo)}" alt="تساهيل" />
      </div>
      <div class="who">
        <div><div class="label">العميل</div><div class="value">${esc(customer)}</div></div>
        <div><div class="label">الطلب</div><div class="value">${esc(title)}</div></div>
        <div><div class="label">التليفون</div><div class="value">${esc(phone || '—')}</div></div>
      </div>
    </div>
    <table class="sum">
      <thead><tr><th>البند</th><th>المبلغ</th></tr></thead>
      <tbody>
        <tr><td>سعر الطلب</td><td class="num">${money(price)}</td></tr>
        <tr><td>المدفوع</td><td class="num">${money(paid)}</td></tr>
        <tr><td>المتبقي للدفع</td><td class="num">${money(remainingToPay)}</td></tr>
        <tr><td>اتصرف من فلوس العميل</td><td class="num">${money(spent)}</td></tr>
        <tr class="total"><td>الباقي من فلوس العميل عندنا</td><td class="num">${money(remainingWithUs)}</td></tr>
      </tbody>
    </table>
    ${stages}
    <h2>الحركات المسجلة</h2>
    <table>
      <thead>
        <tr><th>التاريخ</th><th>نوع الحركة</th><th>المبلغ</th><th>الطريقة</th><th>السبب</th></tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="foot">
      <span>تاريخ الطباعة: ${esc(printedAt)}</span>
      <span>تساهيل</span>
    </div>
  </div>
</body>
</html>`
}
