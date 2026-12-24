import { formatMoneyDisplay } from './numberFormat'

const esc = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')

export function buildOfficeInvoiceHtml(invoice) {
  const name = invoice?.customer_name || invoice?.client_name || 'بدون اسم'
  const phone = invoice?.customer_phone || invoice?.phone || invoice?.client_phone || ''
  const title = invoice?.title || invoice?.service_name || 'خدمات مكتبية'
  const date = invoice?.service_date || invoice?.date || ''
  const price = Number(invoice?.price || invoice?.service_gross || 0)
  const paid = Number(invoice?.paid || invoice?.paid_amount || invoice?.submitted_paid_amount || 0)
  const remaining = Number(invoice?.remaining ?? Math.max(price - paid, 0))
  const count = invoice?.service_count || invoice?.count || 1
  const receipt = invoice?.receipt_number || ''
  return `<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>فاتورة ${esc(title)}</title>
  <style>
    body{font-family:Tahoma,Arial,sans-serif;color:#0f172a;padding:18px}
    h1{margin:0 0 8px;font-size:22px}
    table{width:100%;border-collapse:collapse;margin-top:14px}
    td,th{border:1px solid #cbd5e1;padding:8px;text-align:right}
    th{background:#f1f5f9}
  </style></head><body>
    <h1>فاتورة خدمات مكتبية</h1>
    <div>العميل: <strong>${esc(name)}</strong></div>
    <div>التليفون: ${esc(phone || '—')}</div>
    <div>الخدمة: ${esc(title)}</div>
    <div>تاريخ الخدمة: ${esc(date || '—')}</div>
    <div>العدد: ${esc(count)}</div>
    ${receipt ? `<div>رقم الإيصال: ${esc(receipt)}</div>` : ''}
    <table>
      <tr><th>البند</th><th>المبلغ</th></tr>
      <tr><td>السعر</td><td>${esc(formatMoneyDisplay(price))}</td></tr>
      <tr><td>المدفوع</td><td>${esc(formatMoneyDisplay(paid))}</td></tr>
      <tr><td>المتبقي</td><td>${esc(formatMoneyDisplay(remaining))}</td></tr>
    </table>
  </body></html>`
}
