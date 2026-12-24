import { printHtmlDocument } from './openHtmlDocument'
import { akTechCreditHtml } from './akTechBrand'
import { formatMoneyDisplay } from './numberFormat'

const RECEIPT_COMPANY = 'تساهيل'
const RECEIPT_PHONE = '01034568277'

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const resolveReceiptLogoUrl = () => {
  if (typeof window === 'undefined') return ''
  try {
    return new URL('../assets/logo.png', window.location.href).href
  } catch {
    return ''
  }
}

const receiptLogoMarkup = (logoUrl) => {
  if (!logoUrl) return ''
  return `<div style="text-align:center;margin-bottom:6px"><img src="${esc(logoUrl)}" alt="" style="max-height:48px;max-width:120px" /></div>`
}

const formatMoney = (v) => formatMoneyDisplay(v)

/** إيصال صرف عهدة للموظف. */
export function buildCustodyIssueReceiptHtml({
  thermal = false,
  employeeName = '',
  amount = 0,
  purpose = '',
  movementDate = '',
  receiptNumber = '',
  paymentMethodLabel = 'كاش',
  category = '',
  createdBy = '',
} = {}) {
  const logoUrl = resolveReceiptLogoUrl()
  const amt = formatMoney(amount)
  const dateLab = esc(String(movementDate || '').slice(0, 10) || '—')
  const emp = esc(employeeName || '—')
  const purposeLab = esc(purpose || '—')
  const cat = esc(category || 'عهدة موظف')
  const pm = esc(paymentMethodLabel || '—')
  const by = esc(createdBy || '—')
  const receiptNum = String(receiptNumber || '').trim()
  const receiptBlock = receiptNum
    ? (thermal
      ? `<div class="dline"><span class="dk">رقم الإيصال</span><span class="dv">${esc(receiptNum)}</span></div>`
      : `<tr><th>رقم الإيصال</th><td><strong>${esc(receiptNum)}</strong></td></tr>`)
    : ''

  const css = thermal
    ? `@page{size:80mm auto;margin:3mm}body{margin:0;font-family:Tahoma,sans-serif;direction:rtl;color:#111}.sheet{width:72mm;margin:0 auto;padding:4mm}.brand{text-align:center;font-weight:800;font-size:16px}.phone{text-align:center;font-size:10px;margin:4px 0}.tag{text-align:center;font-size:11px;margin:8px 0}.amount{text-align:center;font-size:22px;font-weight:800}.curr{text-align:center;font-size:10px}.dline{display:flex;justify-content:space-between;font-size:10px;margin:4px 0;gap:6px}.dk{color:#555}.dv{font-weight:600;text-align:left}.footer{text-align:center;font-size:9px;margin-top:8px;color:#666}hr{border:none;border-top:1px dashed #999;margin:6px 0}`
    : `@page{size:A4 portrait;margin:12mm}body{margin:0;font-family:'Segoe UI',Tahoma,sans-serif;direction:rtl;color:#111}.card{max-width:520px;margin:0 auto;border:1px solid #ddd;border-radius:12px;padding:24px}table{width:100%;border-collapse:collapse;margin-top:12px;font-size:14px}th,td{border:1px solid #ccc;padding:8px;text-align:right}th{background:#f5f5f5;width:38%}.brand{text-align:center;font-size:22px;font-weight:800}.badge{text-align:center;background:#eef2ff;padding:8px;border-radius:8px;margin:12px 0;font-weight:700}.amount{text-align:center;font-size:28px;font-weight:800;color:#1e40af}.phone{text-align:center;font-size:12px;color:#666;margin-bottom:8px}`

  if (thermal) {
    const inner = `<div class="sheet">
${receiptLogoMarkup(logoUrl)}
<div class="brand">${esc(RECEIPT_COMPANY)}</div>
<div class="phone">${esc(RECEIPT_PHONE)}</div>
<hr />
<div class="tag">إيصال صرف عهدة</div>
<div class="amount">${amt}</div>
<div class="curr">جنيه مصري</div>
<hr />
<div class="dline"><span class="dk">الموظف</span><span class="dv">${emp}</span></div>
<div class="dline"><span class="dk">التاريخ</span><span class="dv">${dateLab}</span></div>
<div class="dline"><span class="dk">القسم</span><span class="dv">العهدة</span></div>
<div class="dline"><span class="dk">البند</span><span class="dv">${cat}</span></div>
${receiptBlock}
<div class="dline"><span class="dk">طريقة الدفع</span><span class="dv">${pm}</span></div>
<div class="dline"><span class="dk">الغرض</span><span class="dv">${purposeLab}</span></div>
<div class="dline"><span class="dk">صرف بواسطة</span><span class="dv">${by}</span></div>
<p class="footer">تم صرف العهدة — يُخصم من الخزنة</p>
${akTechCreditHtml({ logoHeight: 22, fontSize: 9, marginTop: 4 })}
</div>`
    return `<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>إيصال عهدة</title><style>${css}</style></head><body>${inner}<script>window.onload=function(){setTimeout(function(){window.print();},120);};<\/script></body></html>`
  }

  const inner = `<div class="card">
${receiptLogoMarkup(logoUrl)}
<div class="brand">${esc(RECEIPT_COMPANY)}</div>
<div class="phone">${esc(RECEIPT_PHONE)}</div>
<div class="badge">إيصال صرف عهدة</div>
<div class="amount">${amt} ج.م</div>
<table>
<tr><th>الموظف</th><td>${emp}</td></tr>
<tr><th>التاريخ</th><td>${dateLab}</td></tr>
<tr><th>القسم</th><td>العهدة</td></tr>
<tr><th>البند</th><td>${cat}</td></tr>
${receiptBlock}
<tr><th>طريقة الدفع</th><td>${pm}</td></tr>
<tr><th>الغرض</th><td>${purposeLab}</td></tr>
<tr><th>صرف بواسطة</th><td>${by}</td></tr>
</table>
<p style="text-align:center;font-size:12px;color:#666;margin-top:16px">تم صرف العهدة — يُخصم من الخزنة</p>
${akTechCreditHtml({ logoHeight: 30, fontSize: 11, marginTop: 8 })}
</div>`
  return `<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>إيصال عهدة</title><style>${css}</style></head><body>${inner}<script>window.onload=function(){setTimeout(function(){window.print();},120);};<\/script></body></html>`
}

export function printCustodyIssueReceipt(payload, thermal = false) {
  const html = buildCustodyIssueReceiptHtml({ ...payload, thermal })
  return printHtmlDocument(html, { autoPrint: true, title: 'إيصال صرف عهدة' })
}
