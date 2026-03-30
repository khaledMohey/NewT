import { useEffect, useMemo, useRef, useState } from 'react'
import { useToast } from '../contexts/ToastContext'
import { useAuth } from '../contexts/AuthContext'
import LoadingSpinner from '../components/LoadingSpinner'
import DataTable from '../components/DataTable'
import BranchFilter from '../components/BranchFilter'
import {
  addFinanceExpense,
  addFinancePayment,
  approvePendingTreasuryRequest,
  clearFinanceRequests,
  clearTreasuryTransactions,
  createTreasuryTransaction,
  deleteFinanceExpense,
  deleteFinancePayment,
  deleteTreasuryTransaction,
  getFinanceExpensesTotalInPeriod,
  getFinancePaymentsTotalInPeriod,
  getFinanceRequestDetails,
  getFinanceRequests,
  getFinanceRequestTransactions,
  getFinanceSummary,
  getPendingTreasuryRequests,
  getTreasurySummary,
  getTreasuryTransactions,
  isElectron,
  getPreferApiForData,
  rejectPendingTreasuryRequest,
  setPreferApiForData,
  updateFinanceExpense,
  updateFinancePayment,
  updateTreasuryTransaction,
} from '../api/dataApi'
import {
  getPaymentMethodLabel,
  getTransferDirections,
  loadPaymentMethods,
  PAYMENT_METHODS_UPDATED_EVENT,
  removePaymentMethod,
} from '../utils/paymentMethods'

const SERVICE_CATEGORIES = [
  // التراخيص + الاستشارات القانونية (تاب الاستشارات داخل نفس الصفحة)
  { key: 'licenses_legal', label: 'تراخيص واستشارات قانونية', modules: ['pharmacy_license', 'pharmacy_licenses', 'legal_consultation'] },

  // التسويق
  { key: 'orders', label: 'طلبات', modules: ['marketing_order'], filterFn: (r) => !String(r?.title || '').includes('تشطيبات') },
  { key: 'offers', label: 'عروض', modules: ['pharmacy_marketing_sale', 'preliminary_inspection_sale', 'licensed_warehouse_marketing', 'place_warehouse_marketing', 'clinic_medical_center_marketing'] },
  { key: 'efficiency', label: 'رفع كفاءة', modules: [] }, // Coming soon (لا توجد طلبات مالية حالياً)
  { key: 'tashteebat', label: 'تشطيبات', modules: ['marketing_order'], filterFn: (r) => String(r?.title || '').includes('تشطيبات') },

  // خدمات أخرى
  { key: 'office_services', label: 'خدمات مكتبية', modules: ['office_service'] },
  { key: 'manager_registration', label: 'تسجيل مدير', modules: ['manager_registration_pharmacy'] },
]

const MODULE_NAMES = {
  customers: 'العملاء',
  pharmacy_licenses: 'تراخيص واستشارات قانونية',
  pharmacy_license: 'تراخيص واستشارات قانونية',
  pharmacy_marketing_sale: 'تسويق صيدلية',
  preliminary_inspection_sale: 'معاينة أولية',
  licensed_warehouse_marketing: 'تسويق مخزن مرخص',
  place_warehouse_marketing: 'مكان يصلح مخزن',
  clinic_medical_center_marketing: 'تسويق عيادة / مركز طبي',
  pharmacist_registration: 'تسجيل صيدلي',
  engineering_drawing_request: 'رسم هندسي',
  facility_search_request: 'البحث عن',
  office_service: 'خدمات مكتبية',
  marketing_order: 'طلبات',
  certificate: 'شهادات + فواتير',
  legal_consultation: 'تراخيص واستشارات قانونية',
  manager_registration_pharmacy: 'تسجيل مدير',
}

const toArabicTitle = (title, moduleKey) => {
  if (!title && moduleKey) return MODULE_NAMES[moduleKey] || moduleKey
  if (!title) return 'غير محدد'
  const parts = title.split(' - ')
  if (parts.length >= 2 && MODULE_NAMES[parts[0]]) return MODULE_NAMES[parts[0]]
  if (MODULE_NAMES[title]) return MODULE_NAMES[title]
  return title
}

const formatMoney = (v) => Number(v || 0).toFixed(2)

/** إصلاح احتباس التركيز بعد الحذف/التعديل في Electron */
const releaseFocus = () => {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      try {
        if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) {
          document.activeElement.blur()
        }
      } catch (_) {}
    })
  })
}

const FINANCE_REQUESTS_PAGE_SIZE = 50
const TREASURY_TRANSACTIONS_PAGE_SIZE = 20

const RECEIPT_COMPANY = 'تساهيل'
const RECEIPT_PHONE = '01034568277'

const escReceipt = (s) => String(s)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')

/** رابط مطلق لشعار الإيصال (نافذة الطباعة تحتاج URL كامل). نفس ملفات الواجهة: lightmode ثم tasheel-logo. */
const resolveReceiptLogoUrl = () => {
  if (typeof window === 'undefined') return ''
  try {
    const base = String(import.meta.env.BASE_URL || './').replace(/\/?$/, '/')
    return new URL(`${base}lightmode.png`, window.location.href).href
  } catch {
    return ''
  }
}

const receiptLogoMarkup = (logoUrl) => {
  if (!logoUrl) return ''
  return `<div class="logo-wrap"><img class="logo-img" src="${escReceipt(logoUrl)}" alt="" decoding="async" /></div>`
}

const buildReceiptHtmlDocument = (thermal, { amountDisplay, dateStr, customerName, nizairHtml, logoUrl }) => {
  const pageRule = thermal
    ? '@page { size: 80mm auto; margin: 3mm; }'
    : '@page { size: A4 portrait; margin: 16mm; }'
  const css = `${pageRule}
* { box-sizing: border-box; }
body { margin: 0; padding: 0; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
${thermal ? `
body { font-family: 'Consolas', 'Courier New', 'Segoe UI', Tahoma, sans-serif; direction: rtl; color: #111; }
.sheet { width: 72mm; max-width: 100%; margin: 0 auto; padding: 6mm 4mm 8mm; background: #fff; }
.rule { border: none; border-top: 1px dashed #333; margin: 8px 0; opacity: 0.85; }
.rule-thick { border-top: 2px solid #111; margin: 10px 0 8px; }
.logo-wrap { text-align: center; margin: 0 0 8px; }
.logo-img { display: block; margin: 0 auto; max-width: 100%; height: auto; max-height: 42px; object-fit: contain; }
.brand { text-align: center; font-size: 17px; font-weight: 800; letter-spacing: 0.02em; margin: 0 0 4px; }
.phone { text-align: center; font-size: 11px; direction: ltr; unicode-bidi: embed; color: #222; margin: 0 0 8px; font-weight: 600; }
.tag { text-align: center; font-size: 10px; letter-spacing: 0.08em; color: #444; margin: 6px 0 2px; }
.amount-wrap { text-align: center; margin: 10px 0 8px; padding: 10px 6px; border: 2px double #111; background: #fafafa; }
.amount { font-size: 22px; font-weight: 800; font-variant-numeric: tabular-nums; letter-spacing: 0.02em; }
.curr { font-size: 11px; font-weight: 700; margin-top: 4px; }
.customer { margin: 8px 0 4px; text-align: center; font-size: 10px; color: #222; font-weight: 600; }
.meta { text-align: center; font-size: 9px; color: #333; margin: 8px 0 6px; line-height: 1.4; }
.nizair { font-size: 10px; line-height: 1.45; margin-top: 6px; padding-top: 6px; border-top: 1px dashed #333; text-align: right; word-break: break-word; }
.nizair .nh { font-weight: 800; margin-bottom: 4px; font-size: 10px; }
.footer { text-align: center; font-size: 9px; color: #555; margin-top: 10px; padding-top: 6px; border-top: 1px dashed #999; }
` : `
body { font-family: 'Segoe UI', 'Traditional Arabic', Tahoma, Arial, sans-serif; direction: rtl; color: #0f172a; margin: 0; display: flex; justify-content: center; align-items: flex-start; min-height: 100vh; padding: 12mm 10mm; box-sizing: border-box; background: #fff; }
.sheet { width: 100%; max-width: 92mm; margin: 0; padding: 0; background: transparent; }
.head-band { height: 5px; background: linear-gradient(90deg, #0d9488, #115e59); border-radius: 4px; margin-bottom: 16px; }
.card { border: 1px solid #cbd5e1; border-radius: 14px; padding: 18px 26px 26px; background: #fff; box-shadow: 0 1px 0 rgba(15,23,42,0.06); }
.logo-wrap { text-align: center; margin: 0 0 14px; }
.logo-img { display: block; margin: 0 auto; max-width: 92%; height: auto; max-height: 68px; object-fit: contain; }
.brand { text-align: center; font-size: 26px; font-weight: 800; color: #0f172a; margin: 0 0 6px; letter-spacing: 0.03em; }
.phone { text-align: center; font-size: 14px; direction: ltr; unicode-bidi: embed; color: #475569; margin: 0 0 16px; font-weight: 600; }
.divider { height: 1px; background: linear-gradient(90deg, transparent, #94a3b8, transparent); margin: 0 0 14px; }
.badge { display: inline-block; width: 100%; text-align: center; font-size: 12px; font-weight: 700; color: #0f766e; background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 999px; padding: 6px 12px; margin-bottom: 14px; }
.amount-wrap { text-align: center; padding: 18px 16px; margin: 0 0 14px; border: 3px double #0f766e; border-radius: 12px; background: linear-gradient(180deg, #f8fffc 0%, #fff 100%); }
.amount { font-size: 34px; font-weight: 800; font-variant-numeric: tabular-nums; color: #0f766e; letter-spacing: 0.02em; }
.curr { font-size: 13px; font-weight: 700; color: #334155; margin-top: 6px; }
.customer { margin: 10px 0 8px; text-align: center; font-size: 13px; color: #334155; font-weight: 700; }
.meta { text-align: center; font-size: 12px; color: #64748b; margin: 0 0 16px; }
.nizair { text-align: right; padding: 14px 16px; background: #f8fafc; border-radius: 10px; border-right: 4px solid #14b8a6; font-size: 14px; line-height: 1.55; color: #1e293b; word-break: break-word; }
.nizair .nh { font-size: 11px; font-weight: 800; color: #64748b; margin-bottom: 8px; letter-spacing: 0.04em; }
.footer { text-align: center; margin-top: 18px; font-size: 11px; color: #94a3b8; }
`}
@media print { body { background: #fff !important; } }
`
  const inner = thermal
    ? `<div class="sheet">
<hr class="rule-thick" />
${receiptLogoMarkup(logoUrl)}
<div class="brand">${escReceipt(RECEIPT_COMPANY)}</div>
<div class="phone">${escReceipt(RECEIPT_PHONE)}</div>
<hr class="rule" />
<div class="tag">إيصال استلام</div>
<div class="amount-wrap"><div class="amount">${escReceipt(amountDisplay)}</div><div class="curr">جنيه مصري</div></div>
${customerName ? `<div class="customer">اسم العميل: ${escReceipt(customerName)}</div>` : ''}
<hr class="rule" />
<div class="meta">${escReceipt(dateStr)}</div>
<div class="nizair"><div class="nh">نظير</div>${nizairHtml}</div>
<hr class="rule" />
<p class="footer">شكراً لتعاملكم معنا</p>
</div>`
    : `<div class="sheet"><div class="card">
${receiptLogoMarkup(logoUrl)}
<div class="head-band"></div>
<div class="brand">${escReceipt(RECEIPT_COMPANY)}</div>
<div class="phone">${escReceipt(RECEIPT_PHONE)}</div>
<div class="divider"></div>
<div class="badge">إيصال استلام</div>
<div class="amount-wrap"><div class="amount">${escReceipt(amountDisplay)}</div><div class="curr">جنيه مصري</div></div>
${customerName ? `<div class="customer">اسم العميل: ${escReceipt(customerName)}</div>` : ''}
<div class="meta">${escReceipt(dateStr)}</div>
<div class="nizair"><div class="nh">نظير</div>${nizairHtml}</div>
<p class="footer">شكراً لتعاملكم معنا</p>
</div></div>`
  return `<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>إيصال — ${escReceipt(RECEIPT_COMPANY)}</title><style>${css}</style></head><body>${inner}<script>window.onload=function(){setTimeout(function(){window.print();},120);};<\/script></body></html>`
}

const buildReceiptPreviewScopedCss = (thermal) => {
  const r = '.tasaheel-receipt-preview'
  const base = `
${r} * { box-sizing: border-box; }
${r} { font-family: ${thermal ? "'Consolas', 'Courier New', 'Segoe UI', Tahoma, sans-serif" : "'Segoe UI', 'Traditional Arabic', Tahoma, Arial, sans-serif"}; direction: rtl; color: ${thermal ? '#111' : '#0f172a'}; background: ${thermal ? '#e5e5e5' : '#cbd5e1'}; padding: ${thermal ? '12px' : '16px'}; border-radius: 12px; }
${r} .sheet { margin: 0 auto; background: #fff; box-shadow: 0 4px 24px rgba(0,0,0,0.12); }
`
  const thermalCss = `
${r} .sheet { width: 72mm; max-width: 100%; padding: 6mm 4mm 8mm; }
${r} .rule { border: none; border-top: 1px dashed #333; margin: 8px 0; opacity: 0.85; }
${r} .rule-thick { border-top: 2px solid #111; margin: 10px 0 8px; }
${r} .logo-wrap { text-align: center; margin: 0 0 8px; }
${r} .logo-img { display: block; margin: 0 auto; max-width: 100%; height: auto; max-height: 42px; object-fit: contain; }
${r} .brand { text-align: center; font-size: 17px; font-weight: 800; letter-spacing: 0.02em; margin: 0 0 4px; }
${r} .phone { text-align: center; font-size: 11px; direction: ltr; unicode-bidi: embed; color: #222; margin: 0 0 8px; font-weight: 600; }
${r} .tag { text-align: center; font-size: 10px; letter-spacing: 0.12em; color: #444; margin: 6px 0 2px; }
${r} .amount-wrap { text-align: center; margin: 10px 0 8px; padding: 10px 6px; border: 2px double #111; background: #fafafa; }
${r} .amount { font-size: 22px; font-weight: 800; font-variant-numeric: tabular-nums; }
${r} .curr { font-size: 11px; font-weight: 700; margin-top: 4px; }
${r} .customer { margin: 8px 0 4px; text-align: center; font-size: 10px; color: #222; font-weight: 600; }
${r} .meta { text-align: center; font-size: 9px; color: #333; margin: 8px 0 6px; line-height: 1.4; }
${r} .nizair { font-size: 10px; line-height: 1.45; margin-top: 6px; padding-top: 6px; border-top: 1px dashed #333; text-align: right; word-break: break-word; }
${r} .nizair .nh { font-weight: 800; margin-bottom: 4px; font-size: 10px; }
${r} .footer { text-align: center; font-size: 9px; color: #555; margin-top: 10px; padding-top: 6px; border-top: 1px dashed #999; }
`
  const a4Css = `
${r} .sheet { max-width: 340px; }
${r} .head-band { height: 5px; background: linear-gradient(90deg, #0d9488, #115e59); border-radius: 4px; margin-bottom: 14px; }
${r} .card { border: 1px solid #cbd5e1; border-radius: 14px; padding: 18px 26px 26px; background: #fff; }
${r} .logo-wrap { text-align: center; margin: 0 0 12px; }
${r} .logo-img { display: block; margin: 0 auto; max-width: 92%; height: auto; max-height: 56px; object-fit: contain; }
${r} .brand { text-align: center; font-size: 22px; font-weight: 800; color: #0f172a; margin: 0 0 6px; letter-spacing: 0.03em; }
${r} .phone { text-align: center; font-size: 13px; direction: ltr; unicode-bidi: embed; color: #475569; margin: 0 0 16px; font-weight: 600; }
${r} .divider { height: 1px; background: linear-gradient(90deg, transparent, #94a3b8, transparent); margin: 0 0 14px; }
${r} .badge { display: inline-block; width: 100%; text-align: center; font-size: 11px; font-weight: 700; color: #0f766e; background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 999px; padding: 6px 12px; margin-bottom: 14px; }
${r} .amount-wrap { text-align: center; padding: 16px 14px; margin: 0 0 14px; border: 3px double #0f766e; border-radius: 12px; background: linear-gradient(180deg, #f8fffc 0%, #fff 100%); }
${r} .amount { font-size: 28px; font-weight: 800; font-variant-numeric: tabular-nums; color: #0f766e; }
${r} .curr { font-size: 12px; font-weight: 700; color: #334155; margin-top: 6px; }
${r} .customer { margin: 10px 0 8px; text-align: center; font-size: 12px; color: #334155; font-weight: 700; }
${r} .meta { text-align: center; font-size: 11px; color: #64748b; margin: 0 0 16px; }
${r} .nizair { text-align: right; padding: 12px 14px; background: #f8fafc; border-radius: 10px; border-right: 4px solid #14b8a6; font-size: 13px; line-height: 1.55; color: #1e293b; word-break: break-word; }
${r} .nizair .nh { font-size: 10px; font-weight: 800; color: #64748b; margin-bottom: 8px; letter-spacing: 0.04em; }
${r} .footer { text-align: center; margin-top: 16px; font-size: 10px; color: #94a3b8; }
`
  return base + (thermal ? thermalCss : a4Css)
}

const getReceiptPreviewInnerHtml = (thermal, amountDisplay, dateStr, customerName, nizairHtml, logoUrl) => {
  if (thermal) {
    return `<div class="sheet">
<hr class="rule-thick" />
${receiptLogoMarkup(logoUrl)}
<div class="brand">${escReceipt(RECEIPT_COMPANY)}</div>
<div class="phone">${escReceipt(RECEIPT_PHONE)}</div>
<hr class="rule" />
<div class="tag">إيصال استلام</div>
<div class="amount-wrap"><div class="amount">${escReceipt(amountDisplay)}</div><div class="curr">جنيه مصري</div></div>
${customerName ? `<div class="customer">اسم العميل: ${escReceipt(customerName)}</div>` : ''}
<hr class="rule" />
<div class="meta">${escReceipt(dateStr)}</div>
<div class="nizair"><div class="nh">نظير</div>${nizairHtml}</div>
<hr class="rule" />
<p class="footer">شكراً لتعاملكم معنا</p>
</div>`
  }
  return `<div class="sheet"><div class="card">
${receiptLogoMarkup(logoUrl)}
<div class="head-band"></div>
<div class="brand">${escReceipt(RECEIPT_COMPANY)}</div>
<div class="phone">${escReceipt(RECEIPT_PHONE)}</div>
<div class="divider"></div>
<div class="badge">إيصال استلام</div>
<div class="amount-wrap"><div class="amount">${escReceipt(amountDisplay)}</div><div class="curr">جنيه مصري</div></div>
${customerName ? `<div class="customer">اسم العميل: ${escReceipt(customerName)}</div>` : ''}
<div class="meta">${escReceipt(dateStr)}</div>
<div class="nizair"><div class="nh">نظير</div>${nizairHtml}</div>
<p class="footer">شكراً لتعاملكم معنا</p>
</div></div>`
}

const treasuryTypeLabelAr = (v) => {
  if (v === 'deposit') return 'إيداع'
  if (v === 'expense') return 'مصروف'
  if (v === 'transfer') return 'نقل بين وسائل الدفع'
  return String(v || '').trim() || '—'
}

const branchLabelArTreasury = (b) => {
  const s = String(b || '').trim()
  if (!s) return '—'
  if (s === 'tagamoa') return 'التجمع'
  if (s === 'giza') return 'الجيزة'
  return s
}

const formatTreasuryDateTime = (v) => {
  if (v == null || v === '') return '—'
  const d = new Date(typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T12:00:00` : v)
  if (Number.isNaN(d.getTime())) return String(v)
  return d.toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' })
}

/** محتوى مطبوعة حركة الخزنة (يُستخدم في نافذة الطباعة والمعاينة). */
const buildTreasuryMovementInnerHtml = (thermal, row, paymentMethodLabel) => {
  const logoUrl = resolveReceiptLogoUrl()
  const amountDisplay = Number(row.amount || 0).toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const balanceDisplay = Number(row.balance_after || 0).toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const txDate = escReceipt(String(row.transaction_date || '').slice(0, 10) || '—')
  const typeAr = escReceipt(treasuryTypeLabelAr(row.transaction_type))
  const pm = escReceipt(paymentMethodLabel || row.payment_method || '—')
  const category = escReceipt(String(row.category || '').trim() || '—')
  const userLab = escReceipt(String(row.created_by_username || '').trim() || '—')
  const branchLab = escReceipt(branchLabelArTreasury(row.branch))
  const idShort = escReceipt(String(row.id || '').slice(0, 8))
  const idFull = escReceipt(String(row.id || ''))
  const notesRaw = String(row.notes || '').trim()
  const notesHtml = notesRaw ? escReceipt(notesRaw).replace(/\n/g, '<br/>') : '—'
  const createdAt = escReceipt(formatTreasuryDateTime(row.created_at))
  const updatedAt = escReceipt(formatTreasuryDateTime(row.updated_at))
  const printedAt = escReceipt(new Date().toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }))
  const expFrom = row.expense_from_amount != null && row.expense_from_amount !== ''
    ? Number(row.expense_from_amount).toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : ''
  const expFromRow = expFrom
    ? (thermal
      ? `<div class="dline"><span class="dk">مخصوم من طلبات (إن وُجد)</span><span class="dv">${escReceipt(expFrom)} ج.م</span></div>`
      : `<tr><th>مخصوم من مبلغ الطلبات</th><td>${escReceipt(expFrom)} ج.م</td></tr>`)
    : ''

  if (thermal) {
    return `<div class="sheet">
<hr class="rule-thick" />
${receiptLogoMarkup(logoUrl)}
<div class="brand">${escReceipt(RECEIPT_COMPANY)}</div>
<div class="phone">${escReceipt(RECEIPT_PHONE)}</div>
<hr class="rule" />
<div class="tag">تفاصيل حركة خزنة</div>
<div class="amount-wrap"><div class="amount">${amountDisplay}</div><div class="curr">جنيه مصري — ${typeAr}</div></div>
<hr class="rule" />
<div class="dline"><span class="dk">تاريخ الحركة</span><span class="dv">${txDate}</span></div>
<div class="dline"><span class="dk">طريقة الدفع / النقل</span><span class="dv">${pm}</span></div>
<div class="dline"><span class="dk">البند</span><span class="dv">${category}</span></div>
<div class="dline"><span class="dk">المستخدم</span><span class="dv">${userLab}</span></div>
<div class="dline"><span class="dk">الرصيد بعد الحركة</span><span class="dv">${balanceDisplay}</span></div>
<div class="dline"><span class="dk">الفرع</span><span class="dv">${branchLab}</span></div>
<div class="dline"><span class="dk">رقم الحركة</span><span class="dv mono">${idShort}…</span></div>
${expFromRow}
<hr class="rule" />
<div class="notes"><div class="nh">ملاحظات</div>${notesHtml}</div>
<hr class="rule" />
<div class="meta">أُنشئت: ${createdAt}<br/>آخر تحديث: ${updatedAt}<br/>طباعة: ${printedAt}</div>
<p class="footer">مطابقة للسجل — ${idFull}</p>
</div>`
  }

  return `<div class="sheet"><div class="card">
${receiptLogoMarkup(logoUrl)}
<div class="head-band"></div>
<div class="brand">${escReceipt(RECEIPT_COMPANY)}</div>
<div class="phone">${escReceipt(RECEIPT_PHONE)}</div>
<div class="divider"></div>
<div class="badge">تفاصيل حركة خزنة</div>
<div class="amount-wrap"><div class="amount">${amountDisplay}</div><div class="curr">جنيه مصري — ${typeAr}</div></div>
<table class="details">
<tr><th>تاريخ الحركة</th><td>${txDate}</td></tr>
<tr><th>نوع الحركة</th><td>${typeAr}</td></tr>
<tr><th>طريقة الدفع / النقل</th><td>${pm}</td></tr>
<tr><th>البند / التصنيف</th><td>${category}</td></tr>
<tr><th>المبلغ</th><td><strong>${amountDisplay}</strong> ج.م</td></tr>
<tr><th>الرصيد بعد الحركة</th><td><strong>${balanceDisplay}</strong> ج.م</td></tr>
<tr><th>المستخدم</th><td>${userLab}</td></tr>
<tr><th>الفرع</th><td>${branchLab}</td></tr>
<tr><th>معرف الحركة (كامل)</th><td class="mono">${idFull}</td></tr>
${expFromRow}
</table>
<div class="notes-block"><div class="nh">ملاحظات</div><div class="nb">${notesHtml}</div></div>
<div class="meta-grid">
<span><em>تاريخ الإنشاء:</em> ${createdAt}</span>
<span><em>آخر تحديث:</em> ${updatedAt}</span>
<span><em>وقت الطباعة:</em> ${printedAt}</span>
</div>
<p class="footer">وثيقة مرجعية لحركة مسجلة في الخزنة — تساهيل</p>
</div></div>`
}

const buildTreasuryMovementPrintCss = (thermal) => {
  const pageRule = thermal
    ? '@page { size: 80mm auto; margin: 3mm; }'
    : '@page { size: A4 portrait; margin: 14mm; }'
  if (thermal) {
    return `${pageRule}
* { box-sizing: border-box; }
body { margin: 0; padding: 0; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; font-family: 'Consolas', 'Courier New', 'Segoe UI', Tahoma, sans-serif; direction: rtl; color: #111; }
.sheet { width: 72mm; max-width: 100%; margin: 0 auto; padding: 6mm 4mm 8mm; background: #fff; }
.rule { border: none; border-top: 1px dashed #333; margin: 8px 0; opacity: 0.85; }
.rule-thick { border-top: 2px solid #111; margin: 10px 0 8px; }
.logo-wrap { text-align: center; margin: 0 0 8px; }
.logo-img { display: block; margin: 0 auto; max-width: 100%; max-height: 42px; object-fit: contain; }
.brand { text-align: center; font-size: 17px; font-weight: 800; margin: 0 0 4px; }
.phone { text-align: center; font-size: 11px; direction: ltr; unicode-bidi: embed; margin: 0 0 8px; font-weight: 600; }
.tag { text-align: center; font-size: 10px; letter-spacing: 0.06em; color: #444; margin: 6px 0 2px; }
.amount-wrap { text-align: center; margin: 10px 0 8px; padding: 10px 6px; border: 2px double #111; background: #fafafa; }
.amount { font-size: 20px; font-weight: 800; font-variant-numeric: tabular-nums; }
.curr { font-size: 10px; font-weight: 700; margin-top: 4px; line-height: 1.35; }
.dline { display: flex; justify-content: space-between; gap: 8px; font-size: 10px; margin: 5px 0; line-height: 1.35; }
.dk { color: #333; font-weight: 700; flex: 0 0 auto; }
.dv { text-align: left; font-weight: 600; word-break: break-word; }
.notes { font-size: 10px; line-height: 1.45; margin-top: 4px; text-align: right; word-break: break-word; }
.notes .nh { font-weight: 800; margin-bottom: 4px; }
.meta { text-align: center; font-size: 8px; color: #333; margin: 8px 0 4px; line-height: 1.5; }
.mono { font-family: ui-monospace, monospace; font-size: 9px; }
.footer { text-align: center; font-size: 8px; color: #555; margin-top: 8px; padding-top: 6px; border-top: 1px dashed #999; word-break: break-all; }
@media print { body { background: #fff !important; } }`
  }
  return `${pageRule}
* { box-sizing: border-box; }
body { margin: 0; padding: 0; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; font-family: 'Segoe UI', 'Traditional Arabic', Tahoma, Arial, sans-serif; direction: rtl; color: #0f172a; display: flex; justify-content: center; align-items: flex-start; min-height: 100vh; padding: 10mm 8mm; }
.sheet { width: 100%; max-width: 720px; margin: 0; }
.head-band { height: 5px; background: linear-gradient(90deg, #0d9488, #115e59); border-radius: 4px; margin-bottom: 14px; }
.card { border: 1px solid #cbd5e1; border-radius: 14px; padding: 20px 28px 28px; background: #fff; box-shadow: 0 1px 0 rgba(15,23,42,0.06); }
.logo-wrap { text-align: center; margin: 0 0 12px; }
.logo-img { display: block; margin: 0 auto; max-width: 92%; max-height: 64px; object-fit: contain; }
.brand { text-align: center; font-size: 24px; font-weight: 800; margin: 0 0 6px; }
.phone { text-align: center; font-size: 14px; direction: ltr; unicode-bidi: embed; color: #475569; margin: 0 0 14px; font-weight: 600; }
.divider { height: 1px; background: linear-gradient(90deg, transparent, #94a3b8, transparent); margin: 0 0 12px; }
.badge { display: block; text-align: center; font-size: 13px; font-weight: 700; color: #0f766e; background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 999px; padding: 8px 14px; margin-bottom: 14px; }
.amount-wrap { text-align: center; padding: 16px 14px; margin: 0 0 18px; border: 3px double #0f766e; border-radius: 12px; background: linear-gradient(180deg, #f8fffc 0%, #fff 100%); }
.amount { font-size: 32px; font-weight: 800; font-variant-numeric: tabular-nums; color: #0f766e; }
.curr { font-size: 13px; font-weight: 700; color: #334155; margin-top: 6px; }
table.details { width: 100%; border-collapse: collapse; font-size: 14px; margin-bottom: 16px; }
table.details th { text-align: right; padding: 10px 12px; width: 38%; background: #f1f5f9; border: 1px solid #e2e8f0; font-weight: 700; color: #334155; vertical-align: top; }
table.details td { text-align: right; padding: 10px 12px; border: 1px solid #e2e8f0; vertical-align: top; word-break: break-word; }
.notes-block { margin: 14px 0; padding: 14px 16px; background: #f8fafc; border-radius: 10px; border-right: 4px solid #14b8a6; }
.notes-block .nh { font-size: 11px; font-weight: 800; color: #64748b; margin-bottom: 8px; }
.notes-block .nb { font-size: 14px; line-height: 1.55; color: #1e293b; }
.meta-grid { display: flex; flex-direction: column; gap: 6px; font-size: 12px; color: #64748b; margin-top: 12px; padding-top: 12px; border-top: 1px dashed #cbd5e1; }
.meta-grid em { font-style: normal; font-weight: 700; color: #475569; }
.footer { text-align: center; margin-top: 18px; font-size: 11px; color: #94a3b8; }
.mono { font-family: ui-monospace, monospace; font-size: 12px; }
@media print { body { background: #fff !important; } }`
}

const buildTreasuryMovementHtmlDocument = (thermal, row, paymentMethodLabel) => {
  const css = buildTreasuryMovementPrintCss(thermal)
  const inner = buildTreasuryMovementInnerHtml(thermal, row, paymentMethodLabel)
  return `<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>حركة خزنة — ${escReceipt(RECEIPT_COMPANY)}</title><style>${css}</style></head><body>${inner}<script>window.onload=function(){setTimeout(function(){window.print();},120);};<\/script></body></html>`
}

const buildTreasuryMovementPreviewScopedCss = (thermal) => {
  const r = '.tasaheel-treasury-movement-preview'
  const base = `
${r} * { box-sizing: border-box; }
${r} { font-family: ${thermal ? "'Consolas', 'Courier New', 'Segoe UI', Tahoma, sans-serif" : "'Segoe UI', 'Traditional Arabic', Tahoma, Arial, sans-serif"}; direction: rtl; color: ${thermal ? '#111' : '#0f172a'}; background: ${thermal ? '#e5e5e5' : '#cbd5e1'}; padding: ${thermal ? '12px' : '16px'}; border-radius: 12px; overflow: auto; max-height: min(70vh, 520px); }
${r} .sheet { margin: 0 auto; background: #fff; box-shadow: 0 4px 24px rgba(0,0,0,0.12); }
`
  const thermalCss = `
${r} .sheet { width: 72mm; max-width: 100%; padding: 6mm 4mm 8mm; }
${r} .rule { border: none; border-top: 1px dashed #333; margin: 8px 0; opacity: 0.85; }
${r} .rule-thick { border-top: 2px solid #111; margin: 10px 0 8px; }
${r} .logo-wrap { text-align: center; margin: 0 0 8px; }
${r} .logo-img { display: block; margin: 0 auto; max-width: 100%; max-height: 42px; object-fit: contain; }
${r} .brand { text-align: center; font-size: 17px; font-weight: 800; margin: 0 0 4px; }
${r} .phone { text-align: center; font-size: 11px; direction: ltr; unicode-bidi: embed; margin: 0 0 8px; font-weight: 600; }
${r} .tag { text-align: center; font-size: 10px; letter-spacing: 0.06em; color: #444; margin: 6px 0 2px; }
${r} .amount-wrap { text-align: center; margin: 10px 0 8px; padding: 10px 6px; border: 2px double #111; background: #fafafa; }
${r} .amount { font-size: 20px; font-weight: 800; font-variant-numeric: tabular-nums; }
${r} .curr { font-size: 10px; font-weight: 700; margin-top: 4px; line-height: 1.35; }
${r} .dline { display: flex; justify-content: space-between; gap: 8px; font-size: 10px; margin: 5px 0; line-height: 1.35; }
${r} .dk { color: #333; font-weight: 700; flex: 0 0 auto; }
${r} .dv { text-align: left; font-weight: 600; word-break: break-word; }
${r} .notes { font-size: 10px; line-height: 1.45; margin-top: 4px; text-align: right; word-break: break-word; }
${r} .notes .nh { font-weight: 800; margin-bottom: 4px; }
${r} .meta { text-align: center; font-size: 8px; color: #333; margin: 8px 0 4px; line-height: 1.5; }
${r} .mono { font-family: ui-monospace, monospace; font-size: 9px; }
${r} .footer { text-align: center; font-size: 8px; color: #555; margin-top: 8px; padding-top: 6px; border-top: 1px dashed #999; word-break: break-all; }
`
  const a4Css = `
${r} .sheet { max-width: 380px; }
${r} .head-band { height: 5px; background: linear-gradient(90deg, #0d9488, #115e59); border-radius: 4px; margin-bottom: 14px; }
${r} .card { border: 1px solid #cbd5e1; border-radius: 14px; padding: 18px 22px 22px; background: #fff; }
${r} .logo-wrap { text-align: center; margin: 0 0 12px; }
${r} .logo-img { display: block; margin: 0 auto; max-width: 92%; max-height: 56px; object-fit: contain; }
${r} .brand { text-align: center; font-size: 22px; font-weight: 800; margin: 0 0 6px; }
${r} .phone { text-align: center; font-size: 13px; direction: ltr; unicode-bidi: embed; color: #475569; margin: 0 0 14px; font-weight: 600; }
${r} .divider { height: 1px; background: linear-gradient(90deg, transparent, #94a3b8, transparent); margin: 0 0 12px; }
${r} .badge { display: block; text-align: center; font-size: 11px; font-weight: 700; color: #0f766e; background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 999px; padding: 6px 12px; margin-bottom: 14px; }
${r} .amount-wrap { text-align: center; padding: 14px 12px; margin: 0 0 14px; border: 3px double #0f766e; border-radius: 12px; background: linear-gradient(180deg, #f8fffc 0%, #fff 100%); }
${r} .amount { font-size: 26px; font-weight: 800; font-variant-numeric: tabular-nums; color: #0f766e; }
${r} .curr { font-size: 12px; font-weight: 700; color: #334155; margin-top: 6px; }
${r} table.details { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 12px; }
${r} table.details th { text-align: right; padding: 8px 10px; width: 38%; background: #f1f5f9; border: 1px solid #e2e8f0; font-weight: 700; color: #334155; vertical-align: top; }
${r} table.details td { text-align: right; padding: 8px 10px; border: 1px solid #e2e8f0; vertical-align: top; word-break: break-word; }
${r} .notes-block { margin: 12px 0; padding: 12px 14px; background: #f8fafc; border-radius: 10px; border-right: 4px solid #14b8a6; }
${r} .notes-block .nh { font-size: 10px; font-weight: 800; color: #64748b; margin-bottom: 6px; }
${r} .notes-block .nb { font-size: 12px; line-height: 1.5; color: #1e293b; }
${r} .meta-grid { display: flex; flex-direction: column; gap: 4px; font-size: 11px; color: #64748b; margin-top: 10px; padding-top: 10px; border-top: 1px dashed #cbd5e1; }
${r} .meta-grid em { font-style: normal; font-weight: 700; color: #475569; }
${r} .footer { text-align: center; margin-top: 14px; font-size: 10px; color: #94a3b8; }
${r} .mono { font-family: ui-monospace, monospace; font-size: 11px; }
`
  return base + (thermal ? thermalCss : a4Css)
}

const Finances = () => {
  const { user } = useAuth()
  const { showToast } = useToast()
  const [activeTab, setActiveTab] = useState('treasury')
  const [loading, setLoading] = useState(false)
  const [branchFilter, setBranchFilter] = useState(null)
  const [search, setSearch] = useState('')
  const [summary, setSummary] = useState({ current_balance: 0, total_deposits: 0, total_expenses: 0, total_cash: 0, total_bank: 0, transactions_count: 0 })
  const [transactions, setTransactions] = useState([])
  const [financeSummary, setFinanceSummary] = useState({ total_requests: 0, total_price: 0, total_paid: 0, total_remaining: 0, total_expenses: 0, total_client_money_remaining_with_us: 0 })
  const [financeRequests, setFinanceRequests] = useState([])
  const [financeSearch, setFinanceSearch] = useState('')
  const [selectedServiceCategory, setSelectedServiceCategory] = useState('')
  const [sortOrderTreasury, setSortOrderTreasury] = useState('newest_first') // newest_first | oldest_first
  const [sortOrderRequests, setSortOrderRequests] = useState('newest_first')
  const [selectedRequest, setSelectedRequest] = useState(null)
  const [selectedDetails, setSelectedDetails] = useState(null)
  const [selectedDebtorName, setSelectedDebtorName] = useState('')
  const [requestTransactions, setRequestTransactions] = useState({ payments: [], expenses: [], totals: { total_payments: 0, total_expenses: 0, client_money_remaining_with_us: 0 } })
  const [paymentForm, setPaymentForm] = useState({ amount: '', payment_date: new Date().toISOString().slice(0, 10), payment_method: 'cash', notes: '' })
  const [expenseForm, setExpenseForm] = useState({ amount: '', expense_item: '', expense_date: new Date().toISOString().slice(0, 10), notes: '' })
  const [formData, setFormData] = useState({
    transaction_type: 'deposit',
    amount: '',
    category: '',
    notes: '',
    transaction_date: new Date().toISOString().slice(0, 10),
    expense_from_amount: '',
    payment_method: 'cash',
  })
  const [treasuryPaymentMethodFilter, setTreasuryPaymentMethodFilter] = useState('') // '' | 'cash' | 'bank'
  const [preferApi, setPreferApi] = useState(() => (typeof getPreferApiForData === 'function' ? getPreferApiForData() : false))
  const [treasuryDateFrom, setTreasuryDateFrom] = useState('')
  const [treasuryDateTo, setTreasuryDateTo] = useState('')
  const [treasuryAmountFrom, setTreasuryAmountFrom] = useState('')
  const [treasuryAmountTo, setTreasuryAmountTo] = useState('')
  const [financePaymentsInPeriod, setFinancePaymentsInPeriod] = useState(0)
  const [financeExpensesInPeriod, setFinanceExpensesInPeriod] = useState(0)
  const [financeRequestsPage, setFinanceRequestsPage] = useState(1)
  const [treasuryTransactionsPage, setTreasuryTransactionsPage] = useState(1)
  const [editingPayment, setEditingPayment] = useState(null)
  const [editingExpense, setEditingExpense] = useState(null)
  const [editingTreasury, setEditingTreasury] = useState(null)
  const [pendingWithdrawals, setPendingWithdrawals] = useState([])
  const [pendingDeposits, setPendingDeposits] = useState([])
  const [rejectTreasuryModal, setRejectTreasuryModal] = useState({ open: false, req: null, reason: '' })
  const [showReceiptModal, setShowReceiptModal] = useState(false)
  const [receiptAmount, setReceiptAmount] = useState('')
  const [receiptCustomerName, setReceiptCustomerName] = useState('')
  const [receiptNizair, setReceiptNizair] = useState('')
  const [receiptPaper, setReceiptPaper] = useState('a4') // 'a4' | 'thermal'
  const [treasuryPrintModal, setTreasuryPrintModal] = useState({ open: false, row: null, paper: 'a4' })
  const [paymentMethods, setPaymentMethods] = useState(() => loadPaymentMethods())

  const loadPendingRequests = async () => {
    const { deposits, withdrawals } = await getPendingTreasuryRequests(branchFilter)
    setPendingDeposits(deposits || [])
    setPendingWithdrawals(withdrawals || [])
  }

  useEffect(() => {
    const syncMethods = () => setPaymentMethods(loadPaymentMethods())
    syncMethods()
    if (typeof window !== 'undefined') {
      const onStorage = (e) => {
        if (!e || e.key === 'tasaheel.paymentMethods.v1') syncMethods()
      }
      window.addEventListener('storage', onStorage)
      window.addEventListener(PAYMENT_METHODS_UPDATED_EVENT, syncMethods)
      return () => {
        window.removeEventListener('storage', onStorage)
        window.removeEventListener(PAYMENT_METHODS_UPDATED_EVENT, syncMethods)
      }
    }
    return undefined
  }, [])

  const selectablePaymentMethods = useMemo(() => (Array.isArray(paymentMethods) && paymentMethods.length ? paymentMethods : [{ value: 'cash', label: 'كاش' }]), [paymentMethods])
  const transferDirections = useMemo(() => getTransferDirections(selectablePaymentMethods), [selectablePaymentMethods])

  useEffect(() => {
    const firstMethod = selectablePaymentMethods[0]?.value || 'cash'
    setFormData((prev) => {
      if (prev.transaction_type === 'transfer') {
        const validTransfer = transferDirections.some((d) => d.value === prev.payment_method)
        return validTransfer ? prev : { ...prev, payment_method: transferDirections[0]?.value || `transfer:${firstMethod}->${firstMethod}` }
      }
      const valid = selectablePaymentMethods.some((m) => m.value === prev.payment_method)
      return valid ? prev : { ...prev, payment_method: firstMethod }
    })
    setPaymentForm((prev) => {
      const valid = selectablePaymentMethods.some((m) => m.value === prev.payment_method)
      return valid ? prev : { ...prev, payment_method: firstMethod }
    })
  }, [selectablePaymentMethods, transferDirections])

  const handleApproveWithdrawal = async (req) => {
    const res = await approvePendingTreasuryRequest(req, branchFilter)
    if (!res?.success) {
      showToast(res?.error || 'فشل في تنفيذ السحب', 'error')
      return
    }
    showToast('تم اعتماد السحب وتنفيذه', 'success')
    await loadPendingRequests()
    await loadData()
  }

  const handleRejectWithdrawal = (req) => {
    setRejectTreasuryModal({ open: true, req, reason: '' })
  }

  const handleApproveDeposit = async (req) => {
    const res = await approvePendingTreasuryRequest(req, branchFilter)
    if (!res?.success) {
      showToast(res?.error || 'فشل في تنفيذ الإيداع', 'error')
      return
    }
    showToast('تم اعتماد الإيداع وتنفيذه', 'success')
    await loadPendingRequests()
    await loadData()
  }

  const handleRejectDeposit = (req) => {
    setRejectTreasuryModal({ open: true, req, reason: '' })
  }

  const confirmRejectTreasuryRequest = async () => {
    const req = rejectTreasuryModal.req
    const reason = (rejectTreasuryModal.reason || '').trim()
    if (!req) {
      setRejectTreasuryModal({ open: false, req: null, reason: '' })
      return
    }
    if (!reason) {
      showToast('اكتب سبب الرفض', 'error')
      return
    }
    const res = await rejectPendingTreasuryRequest(req, { reason })
    if (!res?.success) {
      showToast(res?.error || 'فشل في الرفض', 'error')
      return
    }
    showToast('تم رفض الطلب وتسجيل السبب', 'info')
    setRejectTreasuryModal({ open: false, req: null, reason: '' })
    await loadPendingRequests()
  }

  const loadData = async () => {
    setLoading(true)
    const [s, t] = await Promise.all([
      getTreasurySummary(branchFilter),
      getTreasuryTransactions(search, branchFilter),
    ])
    setSummary(s || { current_balance: 0, total_deposits: 0, total_expenses: 0, total_cash: 0, total_bank: 0, transactions_count: 0 })
    setTransactions(Array.isArray(t) ? t : [])
    setLoading(false)
  }

  const loadFinanceData = async () => {
    const [sum, reqs] = await Promise.all([
      getFinanceSummary(branchFilter),
      getFinanceRequests(financeSearch, '', '', branchFilter),
    ])
    setFinanceSummary(sum || { total_requests: 0, total_price: 0, total_paid: 0, total_remaining: 0, total_expenses: 0, total_client_money_remaining_with_us: 0 })
    setFinanceRequests(Array.isArray(reqs) ? reqs : [])
    setFinanceRequestsPage(1)
  }

  const openRequestDetails = async (req) => {
    setSelectedRequest(req)
    const [details, tx] = await Promise.all([
      getFinanceRequestDetails(req.module_key, req.request_id),
      getFinanceRequestTransactions(req.module_key, req.request_id),
    ])
    setSelectedDetails(details)
    setRequestTransactions(tx || { payments: [], expenses: [], totals: { total_payments: 0, total_expenses: 0, client_money_remaining_with_us: 0 } })
  }

  useEffect(() => {
    if (isResettingFinancesRef.current) return
    loadData()
    loadFinanceData()
  }, [branchFilter])

  const handleResetFinancesPage = async () => {
    const b = null
    if (!window.confirm('هل أنت متأكد؟ سيتم مسح كل الحركات والطلبات من قاعدة البيانات الخاصة بصفحة الماليات نهائياً.')) return
    isResettingFinancesRef.current = true
    setActiveTab('treasury')
    setBranchFilter(b)
    setSearch('')
    setFinanceSearch('')
    setSelectedServiceCategory('')
    setSortOrderTreasury('newest_first')
    setSortOrderRequests('newest_first')

    setSelectedRequest(null)
    setSelectedDetails(null)
    setSelectedDebtorName('')
    setRequestTransactions({ payments: [], expenses: [], totals: { total_payments: 0, total_expenses: 0, client_money_remaining_with_us: 0 } })

    const todayStr = new Date().toISOString().slice(0, 10)
    setPaymentForm({ amount: '', payment_date: todayStr, payment_method: 'cash', notes: '' })
    setExpenseForm({ amount: '', expense_item: '', expense_date: todayStr, notes: '' })
    setFormData({
      transaction_type: 'deposit',
      amount: '',
      category: '',
      notes: '',
      transaction_date: todayStr,
      expense_from_amount: '',
      payment_method: 'cash',
    })

    setTreasuryPaymentMethodFilter('')
    setTreasuryDateFrom('')
    setTreasuryDateTo('')
    setTreasuryAmountFrom('')
    setTreasuryAmountTo('')

    setFinancePaymentsInPeriod(0)
    setFinanceExpensesInPeriod(0)

    setFinanceRequestsPage(1)
    setTreasuryTransactionsPage(1)
    setTransactions([])
    setSummary({ current_balance: 0, total_deposits: 0, total_expenses: 0, total_cash: 0, total_bank: 0, transactions_count: 0 })
    setFinanceSummary({ total_requests: 0, total_price: 0, total_paid: 0, total_remaining: 0, total_expenses: 0, total_client_money_remaining_with_us: 0 })
    setFinanceRequests([])

    setEditingPayment(null)
    setEditingExpense(null)
    setEditingTreasury(null)
    setPendingWithdrawals([])
    setPendingDeposits([])

    setShowReceiptModal(false)
    setReceiptAmount('')
    setReceiptCustomerName('')
    setReceiptNizair('')
    setReceiptPaper('a4')

    let ok = false
    let clearedSummary = null
    try {
      setLoading(true)
      const [trRes, finRes] = await Promise.all([clearTreasuryTransactions(), clearFinanceRequests()])
      if (!trRes?.success || !finRes?.success) {
        throw new Error(trRes?.error || finRes?.error || 'فشل تصفير البيانات')
      }
      clearedSummary = { trRes, finRes }
      const [s, t] = await Promise.all([
        getTreasurySummary(b),
        getTreasuryTransactions('', b),
      ])
      setSummary(s || { current_balance: 0, total_deposits: 0, total_expenses: 0, total_cash: 0, total_bank: 0, transactions_count: 0 })
      setTransactions(Array.isArray(t) ? t : [])

      const [sum, reqs] = await Promise.all([
        getFinanceSummary(b, true),
        getFinanceRequests('', '', '', b, true),
      ])
      setFinanceSummary(sum || { total_requests: 0, total_price: 0, total_paid: 0, total_remaining: 0, total_expenses: 0, total_client_money_remaining_with_us: 0 })
      setFinanceRequests(Array.isArray(reqs) ? reqs : [])
      setFinanceRequestsPage(1)

      const { deposits, withdrawals } = await getPendingTreasuryRequests(b)
      setPendingDeposits(deposits || [])
      setPendingWithdrawals(withdrawals || [])
      ok = true
    } catch (err) {
      // ignore, UI already reset; user can refresh/sync
      showToast(err?.response?.data?.error || err?.message || 'فشل تصفير صفحة الماليات من الداتا بيز', 'error')
    } finally {
      setLoading(false)
      isResettingFinancesRef.current = false
    }

    if (ok) {
      const trCount = clearedSummary?.trRes?.deleted_counts?.treasury_transactions
      const finCount = clearedSummary?.finRes?.deleted_counts?.finance_request_index
      const msg = [trCount != null ? `تم حذف ${trCount} حركة` : null, finCount != null ? `تم حذف ${finCount} طلب` : null]
        .filter(Boolean)
        .join(' - ') || 'تم تصفير صفحة الماليات (من الداتا بيز)'
      showToast(msg, 'success')
    }
  }

  useEffect(() => {
    if (isResettingFinancesRef.current) return
    if (activeTab === 'requests') loadFinanceData()
  }, [activeTab])

  useEffect(() => {
    if (isResettingFinancesRef.current) return
    if (activeTab === 'treasury') {
      loadPendingRequests()
    }
  }, [activeTab, branchFilter])

  // Refresh treasury when sync completes (Electron)
  const isResettingFinancesRef = useRef(false)
  const loadDataRef = useRef(loadData)
  loadDataRef.current = loadData
  useEffect(() => {
    if (typeof window !== 'undefined' && window.electronAPI?.onTreasurySynced) {
      const unsub = window.electronAPI.onTreasurySynced(() => {
        if (isResettingFinancesRef.current) return
        loadDataRef.current()
      })
      return unsub
    }
  }, [])

  // مزامنة تلقائية كل 5 ثوانٍ (Electron + وضع محلي)
  useEffect(() => {
    if (!isElectron() || preferApi) return
    const runSync = async () => {
      try {
        if (isResettingFinancesRef.current) return
        const result = await window.electronAPI?.syncTreasuryNow?.()
        if (result?.success) await loadDataRef.current()
      } catch (_) {}
    }
    const id = setInterval(runSync, 5000)
    runSync()
    return () => clearInterval(id)
  }, [preferApi])

  useEffect(() => {
    if (treasuryDateFrom || treasuryDateTo) {
      Promise.all([
        getFinancePaymentsTotalInPeriod(treasuryDateFrom, treasuryDateTo, branchFilter),
        getFinanceExpensesTotalInPeriod(treasuryDateFrom, treasuryDateTo, branchFilter),
      ]).then(([payments, expenses]) => {
        setFinancePaymentsInPeriod(payments)
        setFinanceExpensesInPeriod(expenses)
      })
    } else {
      setFinancePaymentsInPeriod(0)
      setFinanceExpensesInPeriod(0)
    }
  }, [treasuryDateFrom, treasuryDateTo, branchFilter])

  const sortedTransactions = useMemo(() => {
    const dateKey = (t) => (t.transaction_date || t.created_at || '').toString()
    const sorted = [...transactions].sort((a, b) => dateKey(b).localeCompare(dateKey(a)))
    return sortOrderTreasury === 'oldest_first' ? sorted.reverse() : sorted
  }, [transactions, sortOrderTreasury])

  const filteredTransactions = useMemo(() => {
    let list = sortedTransactions
    if (treasuryDateFrom || treasuryDateTo) {
      list = list.filter((t) => {
        const d = (t.transaction_date || t.created_at || '').toString().slice(0, 10)
        if (!d) return false
        if (treasuryDateFrom && d < treasuryDateFrom) return false
        if (treasuryDateTo && d > treasuryDateTo) return false
        return true
      })
    }
    if (treasuryPaymentMethodFilter) {
      list = list.filter((t) => {
        const pm = (t.payment_method || 'cash').toString().toLowerCase()
        return pm === treasuryPaymentMethodFilter
      })
    }
    if (treasuryAmountFrom !== '' || treasuryAmountTo !== '') {
      const min = treasuryAmountFrom === '' ? null : Number(treasuryAmountFrom)
      const max = treasuryAmountTo === '' ? null : Number(treasuryAmountTo)
      list = list.filter((t) => {
        const amount = Number(t.amount || 0)
        if (min !== null && !Number.isNaN(min) && amount < min) return false
        if (max !== null && !Number.isNaN(max) && amount > max) return false
        return true
      })
    }
    return list
  }, [sortedTransactions, treasuryDateFrom, treasuryDateTo, treasuryPaymentMethodFilter, treasuryAmountFrom, treasuryAmountTo])

  const treasuryDisplaySummary = useMemo(() => {
    const hasFilter = treasuryDateFrom || treasuryDateTo
    if (!hasFilter) return summary
    const deposits = filteredTransactions
      .filter((t) => t.transaction_type === 'deposit')
      .reduce((s, t) => s + Number(t.amount || 0), 0)
    const expenses = filteredTransactions
      .filter((t) => t.transaction_type === 'expense')
      .reduce((s, t) => s + Number(t.amount || 0), 0)
    const depositsRounded = Math.round(deposits * 100) / 100
    const expensesRounded = Math.round(expenses * 100) / 100
    const paymentsRounded = Math.round(Number(financePaymentsInPeriod || 0) * 100) / 100
    const requestExpensesRounded = Math.round(Number(financeExpensesInPeriod || 0) * 100) / 100
    const isDateFiltered = !!(treasuryDateFrom || treasuryDateTo)
    const netWithPayments = isDateFiltered
      ? Math.round((depositsRounded + paymentsRounded - expensesRounded - requestExpensesRounded) * 100) / 100
      : depositsRounded - expensesRounded
    return {
      current_balance: netWithPayments,
      total_deposits: depositsRounded,
      total_expenses: expensesRounded,
      payments_in_period: paymentsRounded,
      request_expenses_in_period: requestExpensesRounded,
      transactions_count: filteredTransactions.length,
    }
  }, [treasuryDateFrom, treasuryDateTo, summary, filteredTransactions, financePaymentsInPeriod, financeExpensesInPeriod])

  const transactionsWithBalance = useMemo(() => {
    const treasuryCurrent = Number(treasuryDisplaySummary.current_balance || 0)
    let treasuryRunning = treasuryCurrent
    return filteredTransactions.map((tx) => {
      const balanceAfter = Math.round(treasuryRunning * 100) / 100
      const amount = Number(tx.amount || 0)
      if (tx.transaction_type === 'deposit') treasuryRunning -= amount
      else if (tx.transaction_type === 'expense') treasuryRunning += amount
      return { ...tx, balance_after: balanceAfter }
    })
  }, [filteredTransactions, treasuryDisplaySummary.current_balance])

  const treasuryTransactionsTotalPages = useMemo(
    () => Math.max(1, Math.ceil(transactionsWithBalance.length / TREASURY_TRANSACTIONS_PAGE_SIZE)),
    [transactionsWithBalance.length]
  )
  const paginatedTransactionsWithBalance = useMemo(() => {
    const start = (treasuryTransactionsPage - 1) * TREASURY_TRANSACTIONS_PAGE_SIZE
    return transactionsWithBalance.slice(start, start + TREASURY_TRANSACTIONS_PAGE_SIZE)
  }, [transactionsWithBalance, treasuryTransactionsPage])

  useEffect(() => {
    setTreasuryTransactionsPage(1)
  }, [search, sortOrderTreasury, treasuryDateFrom, treasuryDateTo, treasuryPaymentMethodFilter, treasuryAmountFrom, treasuryAmountTo, branchFilter])

  const filteredRequests = useMemo(() => {
    const cat = SERVICE_CATEGORIES.find((c) => c.key === selectedServiceCategory)
    let list = cat
      ? financeRequests.filter((r) => (cat.modules || []).includes(r.module_key) && (typeof cat.filterFn !== 'function' || cat.filterFn(r)))
      : financeRequests
    if (treasuryDateFrom || treasuryDateTo) {
      list = list.filter((r) => {
        const d = ((r.updated_at || r.created_at || '').toString()).slice(0, 10)
        if (!d) return false
        if (treasuryDateFrom && d < treasuryDateFrom) return false
        if (treasuryDateTo && d > treasuryDateTo) return false
        return true
      })
    }
    const dateKey = (r) => (r.updated_at || r.created_at || '').toString()
    const idKey = (r) => (r.id || r.request_id || '').toString()
    list = [...list].sort((a, b) => {
      const cmp = dateKey(b).localeCompare(dateKey(a))
      if (cmp !== 0) return cmp
      return idKey(a).localeCompare(idKey(b))
    })
    return sortOrderRequests === 'oldest_first' ? list.reverse() : list
  }, [financeRequests, selectedServiceCategory, sortOrderRequests, treasuryDateFrom, treasuryDateTo])

  const totalPages = useMemo(() => Math.max(1, Math.ceil(filteredRequests.length / FINANCE_REQUESTS_PAGE_SIZE)), [filteredRequests.length])
  const paginatedFilteredRequests = useMemo(() => {
    const start = (financeRequestsPage - 1) * FINANCE_REQUESTS_PAGE_SIZE
    return filteredRequests.slice(start, start + FINANCE_REQUESTS_PAGE_SIZE)
  }, [filteredRequests, financeRequestsPage])

  useEffect(() => {
    setFinanceRequestsPage(1)
  }, [selectedServiceCategory, sortOrderRequests, treasuryDateFrom, treasuryDateTo])

  const debtors = useMemo(() => {
    const map = new Map()
    filteredRequests.forEach((r) => {
      const remaining = Number(r.remaining_amount || 0)
      const name = (r.customer_name || '').trim()
      if (!name || !(remaining > 0)) return
      const key = name.toLowerCase()
      const existing = map.get(key) || { customer_name: name, total_remaining: 0, requests: [] }
      existing.total_remaining += remaining
      existing.requests.push(r)
      map.set(key, existing)
    })

    return Array.from(map.values())
      .map((x) => {
        const firstReq = x.requests[0]
        return {
          ...x,
          requests_count: x.requests.length,
          phone: firstReq?.customer_phone || '',
          national_id: firstReq?.customer_national_id || '',
          address: firstReq?.customer_address || '',
        }
      })
      .sort((a, b) => Number(b.total_remaining || 0) - Number(a.total_remaining || 0))
  }, [filteredRequests])

  const selectedDebtor = useMemo(() => {
    if (!selectedDebtorName) return null
    const key = selectedDebtorName.trim().toLowerCase()
    return debtors.find((d) => (d.customer_name || '').trim().toLowerCase() === key) || null
  }, [debtors, selectedDebtorName])

  const categoryBreakdown = useMemo(() => {
    if (!selectedServiceCategory) return []
    const map = {}
    filteredRequests.forEach((r) => {
      const key = toArabicTitle(r.title, r.module_key)
      if (!map[key]) map[key] = { title: key, count: 0, total_price: 0, total_paid: 0, total_remaining: 0 }
      map[key].count += 1
      map[key].total_price += Number(r.price || 0)
      map[key].total_paid += Number(r.paid_amount || 0)
      map[key].total_remaining += Number(r.remaining_amount || 0)
    })
    return Object.values(map).sort((a, b) => b.count - a.count)
  }, [filteredRequests, selectedServiceCategory])

  const financeDisplaySummary = useMemo(() => {
    if (!(treasuryDateFrom || treasuryDateTo)) return financeSummary
    const list = financeRequests.filter((r) => {
      const d = ((r.updated_at || r.created_at || '').toString()).slice(0, 10)
      if (!d) return false
      if (treasuryDateFrom && d < treasuryDateFrom) return false
      if (treasuryDateTo && d > treasuryDateTo) return false
      return true
    })
    const total_price = list.reduce((s, r) => s + Number(r.price || 0), 0)
    const total_paid = list.reduce((s, r) => s + Number(r.paid_amount || 0), 0)
    const total_remaining = list.reduce((s, r) => s + Number(r.remaining_amount || 0), 0)
    return {
      ...financeSummary,
      total_requests: list.length,
      total_price,
      total_paid,
      total_remaining,
    }
  }, [treasuryDateFrom, treasuryDateTo, financeSummary, financeRequests])

  const categoryTotals = useMemo(() => {
    if (!selectedServiceCategory) return null
    return filteredRequests.reduce((acc, r) => {
      acc.count += 1
      acc.total_price += Number(r.price || 0)
      acc.total_paid += Number(r.paid_amount || 0)
      acc.total_remaining += Number(r.remaining_amount || 0)
      return acc
    }, { count: 0, total_price: 0, total_paid: 0, total_remaining: 0 })
  }, [filteredRequests, selectedServiceCategory])

  const handleTogglePreferApi = () => {
    const next = !preferApi
    setPreferApiForData(next)
    setPreferApi(next)
    loadData()
    loadFinanceData()
  }

  const handleRemovePaymentMethod = (value) => {
    if (value === 'cash' || value === 'bank') {
      showToast('لا يمكن حذف الطرق الأساسية', 'error')
      return
    }
    const next = removePaymentMethod(value)
    setPaymentMethods(next)
    showToast('تم حذف طريقة الدفع', 'info')
  }

  const handleSearch = async (e) => {
    e.preventDefault()
    const t = await getTreasuryTransactions(search, branchFilter)
    setTransactions(Array.isArray(t) ? t : [])
  }

  const handleFinanceSearch = async (e) => {
    e.preventDefault()
    const reqs = await getFinanceRequests(financeSearch, '', '', branchFilter)
    setFinanceRequests(Array.isArray(reqs) ? reqs : [])
    setFinanceRequestsPage(1)
  }

  const handleSave = async (e) => {
    e.preventDefault()
    const amount = Number(formData.amount || 0)
    if (!(amount > 0)) {
      showToast('يرجى إدخال مبلغ صحيح أكبر من صفر', 'error')
      return
    }
    const expenseFromAmount = formData.transaction_type === 'deposit' ? Number(formData.expense_from_amount || 0) : 0
    if (formData.transaction_type === 'deposit' && (expenseFromAmount < 0 || expenseFromAmount > amount)) {
      showToast('مصروف من المبلغ يجب أن يكون بين 0 والمبلغ المدخل', 'error')
      return
    }
    if (formData.transaction_type === 'expense' && !formData.category.trim()) {
      showToast('يرجى إدخال بند المصروف', 'error')
      return
    }
    if (formData.transaction_type === 'transfer') {
      const pm = formData.payment_method || transferDirections[0]?.value
      if (!transferDirections.some((d) => d.value === pm)) {
        showToast('حدد اتجاه النقل', 'error')
        return
      }
    }
    if (formData.transaction_type === 'deposit' && !formData.category.trim()) {
      showToast('يرجى إدخال البند', 'error')
      return
    }

    const txDate = formData.transaction_date || new Date().toISOString().slice(0, 10)
    const category = formData.category.trim()
    const notes = formData.notes

    const txPayload = (overrides = {}) => ({
      transaction_type: formData.transaction_type,
      amount,
      category: formData.transaction_type === 'transfer' ? '' : category,
      notes,
      transaction_date: txDate,
      branchFilter,
      payment_method: formData.transaction_type === 'transfer'
        ? (formData.payment_method || transferDirections[0]?.value)
        : (formData.payment_method || selectablePaymentMethods[0]?.value || 'cash'),
      ...overrides,
    })
    if (formData.transaction_type === 'deposit' && expenseFromAmount > 0) {
      const res1 = await createTreasuryTransaction(txPayload({
        transaction_type: 'deposit',
        amount,
        category,
        notes: notes ? `${notes} (إيداع ${amount} - مصروف من المبلغ: ${expenseFromAmount})` : `إيداع ${amount} - مصروف من المبلغ: ${expenseFromAmount}`,
      }))
      if (!res1?.success) {
        showToast(res1?.error || 'فشل حفظ الإيداع', 'error')
        return
      }
      const res2 = await createTreasuryTransaction(txPayload({
        transaction_type: 'expense',
        amount: expenseFromAmount,
        category: category ? `مصروف من الإيداع - ${category}` : 'مصروف من الإيداع',
      }))
      if (!res2?.success) {
        showToast(res2?.error || 'فشل حفظ المصروف', 'error')
        return
      }
      showToast('تم حفظ الحركة بنجاح (إيداع ومصروف)', 'success')
    } else {
      const res = await createTreasuryTransaction(txPayload({
        transaction_type: formData.transaction_type,
        amount,
      }))
      if (!res?.success) {
        showToast(res?.error || 'فشل حفظ حركة الخزنة', 'error')
        return
      }
      showToast('تم حفظ حركة الخزنة بنجاح', 'success')
    }
    setFormData((prev) => ({
      ...prev,
      amount: '',
      category: '',
      notes: '',
      expense_from_amount: '',
    }))
    await loadData()
  }

  const handleAddPayment = async (e) => {
    e.preventDefault()
    if (!selectedRequest) return
    const amount = Number(paymentForm.amount || 0)
    if (!(amount > 0)) {
      showToast('يرجى إدخال مبلغ سداد صحيح', 'error')
      return
    }
    const pm = (paymentForm.payment_method || selectablePaymentMethods[0]?.value || 'cash').toString().toLowerCase()
    if (!selectablePaymentMethods.some((m) => m.value === pm)) {
      showToast('يرجى اختيار طريقة دفع صحيحة', 'error')
      return
    }
    const res = await addFinancePayment(selectedRequest.module_key, selectedRequest.request_id, {
      amount,
      payment_date: paymentForm.payment_date,
      payment_method: pm,
      method: getPaymentMethodLabel(pm, selectablePaymentMethods),
      notes: paymentForm.notes,
    })
    if (!res?.success) {
      showToast(res?.error || 'فشل إضافة السداد', 'error')
      return
    }
    showToast('تم تسجيل السداد بنجاح', 'success')
    setPaymentForm((prev) => ({ ...prev, amount: '', notes: '' }))
    await loadFinanceData()
    await openRequestDetails(selectedRequest)
  }

  const handleAddExpense = async (e) => {
    e.preventDefault()
    if (!selectedRequest) return
    const amount = Number(expenseForm.amount || 0)
    if (!(amount > 0)) {
      showToast('يرجى إدخال مبلغ مصروف صحيح', 'error')
      return
    }
    if (!expenseForm.expense_item.trim()) {
      showToast('يرجى إدخال بند المصروف', 'error')
      return
    }
    const res = await addFinanceExpense(selectedRequest.module_key, selectedRequest.request_id, {
      amount,
      expense_item: expenseForm.expense_item.trim(),
      expense_date: expenseForm.expense_date,
      notes: expenseForm.notes,
    })
    if (!res?.success) {
      showToast(res?.error || 'فشل إضافة المصروف', 'error')
      return
    }
    showToast('تم تسجيل المصروف بنجاح', 'success')
    setExpenseForm((prev) => ({ ...prev, amount: '', expense_item: '', notes: '' }))
    await openRequestDetails(selectedRequest)
    await loadFinanceData()
  }

  const handleDeletePayment = async (p) => {
    if (!window.confirm(`حذف سداد ${Number(p.amount || 0).toFixed(2)}؟`)) return
    releaseFocus()
    const res = await deleteFinancePayment(p.id)
    if (!res?.success) {
      showToast(res?.error || 'فشل الحذف', 'error')
      releaseFocus()
      return
    }
    showToast('تم حذف السداد', 'success')
    if (selectedRequest) await openRequestDetails(selectedRequest)
    await loadFinanceData()
    await loadData()
    releaseFocus()
  }

  const handleEditPayment = async (p, payload) => {
    const res = await updateFinancePayment(p.id, payload)
    if (!res?.success) {
      showToast(res?.error || 'فشل التعديل', 'error')
      releaseFocus()
      return
    }
    showToast('تم تعديل السداد', 'success')
    setEditingPayment(null)
    if (selectedRequest) await openRequestDetails(selectedRequest)
    await loadFinanceData()
    await loadData()
    releaseFocus()
  }

  const handleDeleteExpense = async (x) => {
    if (!window.confirm(`حذف مصروف ${Number(x.amount || 0).toFixed(2)} - ${x.expense_item || ''}؟`)) return
    releaseFocus()
    const res = await deleteFinanceExpense(x.id)
    if (!res?.success) {
      showToast(res?.error || 'فشل الحذف', 'error')
      releaseFocus()
      return
    }
    showToast('تم حذف المصروف', 'success')
    if (selectedRequest) await openRequestDetails(selectedRequest)
    await loadFinanceData()
    releaseFocus()
  }

  const handleEditExpense = async (x, payload) => {
    const res = await updateFinanceExpense(x.id, payload)
    if (!res?.success) {
      showToast(res?.error || 'فشل التعديل', 'error')
      releaseFocus()
      return
    }
    showToast('تم تعديل المصروف', 'success')
    setEditingExpense(null)
    if (selectedRequest) await openRequestDetails(selectedRequest)
    await loadFinanceData()
    releaseFocus()
  }

  const handleDeleteTreasury = async (t) => {
    if (!window.confirm(`حذف حركة ${t.transaction_type === 'deposit' ? 'إيداع' : t.transaction_type === 'expense' ? 'مصروف' : 'نقل'} بمبلغ ${Number(t.amount || 0).toFixed(2)}؟`)) return
    releaseFocus()
    const res = await deleteTreasuryTransaction(t.id)
    if (!res?.success) {
      showToast(res?.error || 'فشل الحذف', 'error')
      releaseFocus()
      return
    }
    showToast('تم حذف الحركة', 'success')
    await loadData()
    releaseFocus()
  }

  const handleEditTreasury = async (t, payload) => {
    const res = await updateTreasuryTransaction(t.id, payload)
    if (!res?.success) {
      showToast(res?.error || 'فشل التعديل', 'error')
      releaseFocus()
      return
    }
    showToast('تم تعديل الحركة', 'success')
    setEditingTreasury(null)
    await loadData()
    releaseFocus()
  }

  const handlePrintReceipt = () => {
    const amt = Number(String(receiptAmount || '').replace(/,/g, '').trim())
    if (!Number.isFinite(amt) || amt <= 0) {
      showToast('أدخل مبلغًا صحيحًا أكبر من صفر', 'error')
      return
    }
    const nizair = String(receiptNizair || '').trim()
    if (!nizair) {
      showToast('حقل «نظير» مطلوب', 'error')
      return
    }
    const thermal = receiptPaper === 'thermal'
    const dateStr = new Date().toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' })
    const amountDisplay = amt.toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    const customerName = String(receiptCustomerName || '').trim()
    const nizairHtml = escReceipt(nizair).replace(/\n/g, '<br/>')
    const logoUrl = resolveReceiptLogoUrl()
    const html = buildReceiptHtmlDocument(thermal, { amountDisplay, dateStr, customerName, nizairHtml, logoUrl })
    const w = window.open('', '_blank', 'noopener,noreferrer,width=420,height=640')
    if (!w) {
      showToast('السماح بالنوافذ المنبثقة لطباعة الإيصال', 'error')
      return
    }
    w.document.open()
    w.document.write(html)
    w.document.close()
    w.addEventListener('afterprint', () => { try { w.close() } catch (_) {} })
    setTimeout(() => { try { if (!w.closed) w.close() } catch (_) {} }, 120000)
  }

  const handlePrintTreasuryMovement = () => {
    const row = treasuryPrintModal.row
    if (!row) return
    const thermal = treasuryPrintModal.paper === 'thermal'
    const pmLabel = getPaymentMethodLabel(row.payment_method || 'cash', selectablePaymentMethods)
    const html = buildTreasuryMovementHtmlDocument(thermal, row, pmLabel)
    const w = window.open('', '_blank', 'noopener,noreferrer,width=520,height=720')
    if (!w) {
      showToast('السماح بالنوافذ المنبثقة للطباعة', 'error')
      return
    }
    w.document.open()
    w.document.write(html)
    w.document.close()
    w.addEventListener('afterprint', () => { try { w.close() } catch (_) {} })
    setTimeout(() => { try { if (!w.closed) w.close() } catch (_) {} }, 120000)
    setTreasuryPrintModal({ open: false, row: null, paper: 'a4' })
  }

  const receiptPreview = useMemo(() => {
    const amt = Number(String(receiptAmount || '').replace(/,/g, '').trim())
    const okAmount = Number.isFinite(amt) && amt > 0
    const amountDisplay = okAmount
      ? amt.toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : '—٫——'
    const dateStr = new Date().toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' })
    const customerName = String(receiptCustomerName || '').trim()
    const nizair = String(receiptNizair || '').trim()
    const nizairHtml = nizair
      ? escReceipt(nizair).replace(/\n/g, '<br/>')
      : '<span style="opacity:0.4">اكتب النظير هنا</span>'
    const thermal = receiptPaper === 'thermal'
    const logoUrl = resolveReceiptLogoUrl()
    return {
      innerHtml: getReceiptPreviewInnerHtml(thermal, amountDisplay, dateStr, customerName, nizairHtml, logoUrl),
      scopedCss: buildReceiptPreviewScopedCss(thermal),
      thermal,
    }
  }, [receiptAmount, receiptCustomerName, receiptNizair, receiptPaper])

  const treasuryPrintPreview = useMemo(() => {
    const row = treasuryPrintModal.row
    if (!row) {
      return { innerHtml: '', scopedCss: '', thermal: false }
    }
    const thermal = treasuryPrintModal.paper === 'thermal'
    const pmLabel = getPaymentMethodLabel(row.payment_method || 'cash', selectablePaymentMethods)
    return {
      innerHtml: buildTreasuryMovementInnerHtml(thermal, row, pmLabel),
      scopedCss: buildTreasuryMovementPreviewScopedCss(thermal),
      thermal,
    }
  }, [treasuryPrintModal.row, treasuryPrintModal.paper, selectablePaymentMethods])

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 p-6">
      <div className="max-w-7xl mx-auto">
        <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-6">
          <div className="flex justify-between items-center mb-6 flex-wrap gap-3">
            <h1 className="text-2xl font-bold text-white">الماليات</h1>
            <div className="flex items-center gap-3 flex-wrap">
              {isElectron() && (
                <>
                  <button
                    type="button"
                    onClick={handleTogglePreferApi}
                    className={`px-4 py-2.5 rounded-xl text-sm font-medium transition-colors shrink-0 ${preferApi ? 'bg-emerald-600 text-white' : 'bg-slate-700/50 text-slate-300 hover:bg-slate-600/50 border border-slate-600/50'}`}
                    title={preferApi ? 'البيانات من الباكند - اضغط للتبديل لمحلي' : 'البيانات محلية - اضغط لاستخدام الباكند'}
                  >
                    {preferApi ? 'من الباكند' : 'محلي'}
                  </button>
                  {!preferApi && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (window.electronAPI?.syncTreasuryNow) {
                          setLoading(true)
                          try {
                            const result = await window.electronAPI.syncTreasuryNow()
                            if (result?.success === false) {
                              showToast(result?.error || 'فشلت المزامنة', 'error')
                            } else if (result?.push?.lastError) {
                              showToast(`فشل إرسال بعض السجلات: ${result.push.lastError}`, 'error')
                            } else if (result?.push?.pushed > 0 || (result?.pull?.count ?? 0) > 0) {
                              showToast(`تمت المزامنة: ${result?.push?.pushed || 0} مرسلة، ${result?.pull?.count ?? 0} مستلمة`, 'success')
                            } else {
                              showToast('لا توجد حركات للمزامنة (المحلي متطابق مع السيرفر)', 'info')
                            }
                            await loadData()
                          } catch (e) {
                            showToast(e?.message || 'فشلت المزامنة', 'error')
                          } finally {
                            setLoading(false)
                          }
                        }
                      }}
                      className="px-4 py-2.5 rounded-xl text-sm font-medium bg-violet-600/80 hover:bg-violet-600 text-white shrink-0"
                      title="مزامنة الخزنة مع الباكند الآن"
                    >
                      مزامنة الآن
                    </button>
                  )}
                </>
              )}
              <button
                type="button"
                onClick={() => setShowReceiptModal(true)}
                className="px-4 py-2.5 rounded-xl text-sm font-medium bg-teal-600/90 hover:bg-teal-600 text-white shrink-0 border border-teal-500/50"
                title="طباعة إيصال بمبلغ ونظير يدويين"
              >
                طباعة إيصال
              </button>
              <button
                type="button"
                onClick={handleResetFinancesPage}
                className="px-4 py-2.5 rounded-xl text-sm font-medium bg-slate-700/50 hover:bg-slate-600 text-white shrink-0 border border-slate-600/50"
                title="تصفير فلاتر وتصفير الواجهات داخل صفحة الماليات"
              >
                تصفير بيانات الماليات
              </button>
              <BranchFilter value={branchFilter} onChange={setBranchFilter} />
              {branchFilter && Number(financeSummary?.total_requests || 0) === 0 && (preferApi || !isElectron()) && (
                <button
                  type="button"
                  onClick={() => setBranchFilter(null)}
                  className="px-3 py-2 rounded-lg text-sm bg-amber-500/20 text-amber-200 hover:bg-amber-500/30 border border-amber-500/40"
                  title="الطلبات المالية قد تكون بدون فرع أو في فرع آخر"
                >
                  عرض الكل (الطلبات قد تكون بدون فرع)
                </button>
              )}
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-slate-400 text-sm">من</span>
                <input
                  type="date"
                  value={treasuryDateFrom}
                  onChange={(e) => setTreasuryDateFrom(e.target.value)}
                  className="border border-slate-600/50 bg-slate-700/50 text-white rounded-xl px-3 py-2 text-sm w-[140px]"
                />
                <span className="text-slate-400 text-sm">إلى</span>
                <input
                  type="date"
                  value={treasuryDateTo}
                  onChange={(e) => setTreasuryDateTo(e.target.value)}
                  className="border border-slate-600/50 bg-slate-700/50 text-white rounded-xl px-3 py-2 text-sm w-[140px]"
                />
                {(treasuryDateFrom || treasuryDateTo) && (
                  <button
                    type="button"
                    onClick={() => { setTreasuryDateFrom(''); setTreasuryDateTo('') }}
                    className="text-slate-400 hover:text-white text-sm px-2"
                  >
                    مسح
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="flex gap-2 mb-6">
            <button
              type="button"
              onClick={() => setActiveTab('treasury')}
              className={`px-4 py-2 rounded-xl font-medium ${activeTab === 'treasury' ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-300'}`}
            >
              الخزنة
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('requests')}
              className={`px-4 py-2 rounded-xl font-medium ${activeTab === 'requests' ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-300'}`}
            >
              متابعة كل الطلبات المالية
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('debtors')}
              className={`px-4 py-2 rounded-xl font-medium ${activeTab === 'debtors' ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-300'}`}
            >
              العملاء اللي عليهم مبالغ مستحقة
            </button>
          </div>

          {activeTab === 'treasury' && (
            <>
          <div className="rounded-xl border-2 border-cyan-500/50 bg-cyan-500/10 p-5 mb-4">
            <p className="text-base font-bold text-cyan-200 mb-1">
              {(treasuryDateFrom || treasuryDateTo) ? 'صافي الحركات في الفترة المحددة' : 'رصيد الخزنة الحالي'}
            </p>
            <p className="text-3xl font-bold text-cyan-100">
              {Number(treasuryDisplaySummary.current_balance || 0).toFixed(2)}
            </p>
            {(treasuryDateFrom || treasuryDateTo) && (
              <p className="text-sm text-cyan-300/90 mt-2">
                {`= إيداعات الخزنة (${Number(treasuryDisplaySummary.total_deposits || 0).toFixed(2)}) + مدفوعات الطلبات (${Number(treasuryDisplaySummary.payments_in_period || 0).toFixed(2)}) - مصروفات الخزنة (${Number(treasuryDisplaySummary.total_expenses || 0).toFixed(2)}) - مصروفات الطلبات (${Number(treasuryDisplaySummary.request_expenses_in_period || 0).toFixed(2)})`}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-6">
            <div className="rounded-lg border border-blue-500/30 p-4 bg-blue-500/10">
              <p className="text-sm text-blue-300">إجمالي السعر (الطلبات المالية){(treasuryDateFrom || treasuryDateTo) && <span className="text-blue-400/80 text-xs mr-1">(فترة)</span>}</p>
              <p className="text-2xl font-bold text-blue-200">{formatMoney(financeDisplaySummary.total_price)}</p>
            </div>
            <div className="rounded-lg border border-emerald-500/30 p-4 bg-emerald-500/10">
              <p className="text-sm text-emerald-300">إجمالي الإيداعات</p>
              <p className="text-2xl font-bold text-emerald-200">{Number(treasuryDisplaySummary.total_deposits || 0).toFixed(2)}</p>
            </div>
            <div className="rounded-lg border border-rose-500/30 p-4 bg-rose-500/10">
              <p className="text-sm text-rose-300">إجمالي المصروفات</p>
              <p className="text-2xl font-bold text-rose-200">{Number(treasuryDisplaySummary.total_expenses || 0).toFixed(2)}</p>
            </div>
            <div className="rounded-lg border border-slate-500/30 p-4 bg-slate-700/20">
              <p className="text-sm text-slate-300">عدد الحركات</p>
              <p className="text-2xl font-bold text-slate-100">{Number(treasuryDisplaySummary.transactions_count || 0)}</p>
            </div>
          </div>

          {(treasuryDateFrom || treasuryDateTo) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-6">
              <div className="rounded-lg border border-violet-500/30 p-4 bg-violet-500/10">
                <p className="text-sm text-violet-300">إجمالي المدفوع للطلبات في الفترة</p>
                <p className="text-xl font-bold text-violet-200">{Number(treasuryDisplaySummary.payments_in_period || 0).toFixed(2)}</p>
              </div>
              <div className="rounded-lg border border-rose-500/30 p-4 bg-rose-500/10">
                <p className="text-sm text-rose-300">مصروفات الطلبات (من فلوس الطلبات) في الفترة</p>
                <p className="text-xl font-bold text-rose-200">{Number(treasuryDisplaySummary.request_expenses_in_period || 0).toFixed(2)}</p>
              </div>
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
            <div className="rounded-lg border border-amber-500/30 p-4 bg-amber-500/10">
              <p className="text-sm text-amber-300">إجمالي الكاش</p>
              <p className="text-xl font-bold text-amber-200">{Number(summary.total_cash || 0).toFixed(2)}</p>
            </div>
            <div className="rounded-lg border border-indigo-500/30 p-4 bg-indigo-500/10">
              <p className="text-sm text-indigo-300">إجمالي الحساب البنكي</p>
              <p className="text-xl font-bold text-indigo-200">{Number(summary.total_bank || 0).toFixed(2)}</p>
            </div>
            <div className="rounded-lg border border-cyan-500/30 p-4 bg-cyan-500/10">
              <p className="text-sm text-cyan-300">إجمالي المتبقي معاك من فلوس العملاء{(treasuryDateFrom || treasuryDateTo) && <span className="text-cyan-400/80 text-xs mr-1">(كلي)</span>}</p>
              <p className="text-xl font-bold text-cyan-200">{formatMoney(financeSummary.total_client_money_remaining_with_us)}</p>
            </div>
            <div className="rounded-lg border border-amber-500/30 p-4 bg-amber-500/10">
              <p className="text-sm text-amber-300">إجمالي المتبقي من الطلبات (مستحق من العملاء){(treasuryDateFrom || treasuryDateTo) && <span className="text-amber-400/80 text-xs mr-1">(فترة)</span>}</p>
              <p className="text-xl font-bold text-amber-200">{formatMoney(financeDisplaySummary.total_remaining)}</p>
            </div>
          </div>

          {((pendingDeposits?.length || 0) + (pendingWithdrawals?.length || 0)) > 0 && (
            <div className="rounded-lg border-2 border-amber-500/50 bg-amber-500/10 p-4 mb-6 space-y-4">
              <h2 className="font-bold text-lg text-amber-200 mb-2">طلبات في انتظار الموافقة</h2>

              {pendingDeposits.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-emerald-300 mb-2">طلبات إيداع</h3>
                  <div className="space-y-3">
                    {pendingDeposits.map((req) => (
                      <div key={req.id} className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-slate-800/50 border border-emerald-500/30">
                        <div>
                          <span className="text-emerald-400 font-semibold">+{Number(req.amount || 0).toFixed(2)}</span>
                          <span className="text-slate-400 text-sm mr-2">— {req.category || '-'}</span>
                          <span className="text-slate-500 text-xs">({req.payment_method === 'bank' ? 'حساب بنكي' : 'كاش'})</span>
                          {req.notes && <span className="text-slate-500 text-xs mr-1">— {req.notes}</span>}
                          {req.from_page && <span className="text-amber-400/80 text-xs mr-1">من {req.from_page}</span>}
                        </div>
                        <div className="flex gap-2">
                          <button type="button" onClick={() => handleApproveDeposit(req)} className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium">موافقة</button>
                          <button type="button" onClick={() => handleRejectDeposit(req)} className="px-3 py-1.5 rounded-lg bg-slate-600 hover:bg-slate-500 text-white text-sm">رفض</button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {pendingWithdrawals.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-amber-300 mb-2">طلبات سحب</h3>
                  <div className="space-y-3">
                    {pendingWithdrawals.map((req) => (
                  <div key={req.id} className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-slate-800/50 border border-amber-500/30">
                    <div>
                      <span className="font-semibold text-white">{Number(req.amount || 0).toFixed(2)}</span>
                      <span className="text-slate-400 text-sm mr-2">— {req.category || '-'}</span>
                      <span className="text-slate-500 text-xs">({req.payment_method === 'bank' ? 'حساب بنكي' : 'كاش'})</span>
                      {req.notes && <span className="text-slate-500 text-xs mr-1">— {req.notes}</span>}
                      {req.from_page && <span className="text-amber-400/80 text-xs mr-1">من {req.from_page}</span>}
                    </div>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => handleApproveWithdrawal(req)} className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium">
                        موافقة
                      </button>
                      <button type="button" onClick={() => handleRejectWithdrawal(req)} className="px-3 py-1.5 rounded-lg bg-slate-600 hover:bg-slate-500 text-white text-sm">
                        رفض
                      </button>
                    </div>
                  </div>
                ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {rejectTreasuryModal.open && (
            <div
              role="dialog"
              aria-modal="true"
              className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/60 p-4"
              onClick={() => setRejectTreasuryModal({ open: false, req: null, reason: '' })}
            >
              <div
                className="bg-slate-800 border border-red-500/40 rounded-2xl p-6 max-w-lg w-full shadow-xl"
                onClick={(e) => e.stopPropagation()}
              >
                <h3 className="text-lg font-bold text-red-300 mb-2">رفض طلب الخزنة</h3>
                <p className="text-slate-400 text-sm mb-3">
                  {(rejectTreasuryModal.req?.type || rejectTreasuryModal.req?.request_type) === 'deposit' ? 'طلب إيداع' : 'طلب سحب'}
                  {' — '}
                  <span className="text-white font-semibold">{Number(rejectTreasuryModal.req?.amount || 0).toFixed(2)}</span>
                  {rejectTreasuryModal.req?.from_page ? (
                    <span className="text-amber-300 mr-2"> — من {rejectTreasuryModal.req.from_page}</span>
                  ) : null}
                </p>
                <label className="block text-sm text-slate-300 mb-1">سبب الرفض <span className="text-red-400">*</span></label>
                <textarea
                  value={rejectTreasuryModal.reason}
                  onChange={(e) => setRejectTreasuryModal((m) => ({ ...m, reason: e.target.value }))}
                  rows={4}
                  className="w-full px-3 py-2 rounded-xl bg-slate-700/50 border border-slate-600 text-white text-sm mb-4"
                  placeholder="سيظهر هذا السبب في صفحة متابعة الطلبات (التراخيص / خدمات مكتبية …)"
                />
                <div className="flex gap-2 justify-end">
                  <button
                    type="button"
                    onClick={() => setRejectTreasuryModal({ open: false, req: null, reason: '' })}
                    className="px-4 py-2 rounded-xl bg-slate-600 text-white text-sm"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    onClick={confirmRejectTreasuryRequest}
                    className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-medium"
                  >
                    تأكيد الرفض
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
            <div className="rounded-lg border border-white/10 bg-slate-900/30 p-4 lg:col-span-1">
              <h2 className="font-bold text-lg text-white mb-3">إضافة حركة خزنة</h2>
              <form onSubmit={handleSave} className="space-y-3">
                <select
                  value={formData.transaction_type}
                  onChange={(e) => {
                  const v = e.target.value
                  setFormData((prev) => ({
                    ...prev,
                    transaction_type: v,
                    payment_method: v === 'transfer'
                      ? (transferDirections[0]?.value || prev.payment_method)
                      : (selectablePaymentMethods.some((m) => m.value === prev.payment_method) ? prev.payment_method : (selectablePaymentMethods[0]?.value || 'cash')),
                  }))
                }}
                  className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2"
                >
                  <option value="deposit">إيداع (إضافة فلوس)</option>
                  <option value="expense">مصروف (سحب فلوس)</option>
                  <option value="transfer">نقل (من كاش لحساب بنكي أو العكس)</option>
                </select>

                {formData.transaction_type === 'transfer' ? (
                  <div className="flex gap-3 flex-wrap">
                    <span className="text-slate-300 text-sm">النقل:</span>
                    {transferDirections.map((dir) => (
                      <label key={dir.value} className="flex items-center gap-2 cursor-pointer text-slate-200 text-sm">
                        <input
                          type="radio"
                          name="transfer_direction"
                          checked={formData.payment_method === dir.value}
                          onChange={() => setFormData((prev) => ({ ...prev, payment_method: dir.value }))}
                          className="rounded"
                        />
                        {dir.label}
                      </label>
                    ))}
                  </div>
                ) : (
                <div className="flex gap-3">
                  <span className="text-slate-300 text-sm">طريقة الدفع:</span>
                  {selectablePaymentMethods.map((method) => (
                    <label key={method.value} className="flex items-center gap-2 cursor-pointer text-slate-200 text-sm">
                      <input
                        type="radio"
                        name="payment_method"
                        checked={formData.payment_method === method.value}
                        onChange={() => setFormData((prev) => ({ ...prev, payment_method: method.value }))}
                        className="rounded"
                      />
                      {method.label}
                    </label>
                  ))}
                </div>
                )}

                {formData.transaction_type === 'transfer' ? (
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={formData.amount}
                    onChange={(e) => setFormData((prev) => ({ ...prev, amount: e.target.value }))}
                    placeholder="المبلغ المنقول"
                    className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2"
                  />
                ) : (
                  <>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={formData.amount}
                      onChange={(e) => setFormData((prev) => ({ ...prev, amount: e.target.value }))}
                      placeholder="المبلغ"
                      className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2"
                    />
                    <input
                      value={formData.category}
                      onChange={(e) => setFormData((prev) => ({ ...prev, category: e.target.value }))}
                      placeholder={formData.transaction_type === 'expense' ? 'البند (مطلوب للمصروف)' : 'البند (مطلوب)'}
                      className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2"
                    />
                  </>
                )}

                {formData.transaction_type === 'deposit' && (
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={formData.expense_from_amount}
                    onChange={(e) => setFormData((prev) => ({ ...prev, expense_from_amount: e.target.value }))}
                    placeholder="مصروف من المبلغ دي (اختياري - يُطرح من الإيداع)"
                    className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2"
                  />
                )}

                <input
                  type="date"
                  value={formData.transaction_date}
                  onChange={(e) => setFormData((prev) => ({ ...prev, transaction_date: e.target.value }))}
                  className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2"
                />
                <textarea
                  value={formData.notes}
                  onChange={(e) => setFormData((prev) => ({ ...prev, notes: e.target.value }))}
                  rows={3}
                  placeholder="ملاحظات"
                  className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2"
                />
                <button className="w-full rounded-lg bg-blue-600 hover:bg-blue-700 text-white py-2 font-semibold">
                  حفظ الحركة
                </button>
              </form>
            </div>

            <div className="lg:col-span-3 rounded-lg border border-white/10 bg-slate-900/30 p-4 relative">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-bold text-lg text-white">تقرير الخزنة</h2>
                {loading && (
                  <div className="flex items-center gap-2 text-slate-400">
                    <LoadingSpinner size="sm" />
                    <span className="text-sm">جاري التحميل...</span>
                  </div>
                )}
              </div>
              <form onSubmit={handleSearch} className="mb-3 flex gap-2">
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="بحث (نوع الحركة، البند، التاريخ، الملاحظات، المبلغ...)"
                  className="flex-1 border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2"
                />
                <button className="rounded-lg bg-slate-700 hover:bg-slate-800 text-white px-4">بحث</button>
              </form>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <span className="text-slate-300 text-sm">ترتيب الحركات:</span>
                <select
                  value={sortOrderTreasury}
                  onChange={(e) => setSortOrderTreasury(e.target.value)}
                  className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm"
                >
                  <option value="newest_first">من الأحدث للأقدم</option>
                  <option value="oldest_first">من الأقدم للأحدث</option>
                </select>
                <span className="text-slate-300 text-sm mr-2">التاريخ:</span>
                <input
                  type="date"
                  value={treasuryDateFrom}
                  onChange={(e) => setTreasuryDateFrom(e.target.value)}
                  className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm"
                />
                <span className="text-slate-400 text-xs">إلى</span>
                <input
                  type="date"
                  value={treasuryDateTo}
                  onChange={(e) => setTreasuryDateTo(e.target.value)}
                  className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm"
                />
                <span className="text-slate-300 text-sm mr-2">السعر:</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={treasuryAmountFrom}
                  onChange={(e) => setTreasuryAmountFrom(e.target.value)}
                  placeholder="من"
                  className="w-24 border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm"
                />
                <span className="text-slate-400 text-xs">إلى</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={treasuryAmountTo}
                  onChange={(e) => setTreasuryAmountTo(e.target.value)}
                  placeholder="إلى"
                  className="w-24 border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm"
                />
                {(treasuryDateFrom || treasuryDateTo || treasuryAmountFrom !== '' || treasuryAmountTo !== '') && (
                  <button
                    type="button"
                    onClick={() => {
                      setTreasuryDateFrom('')
                      setTreasuryDateTo('')
                      setTreasuryAmountFrom('')
                      setTreasuryAmountTo('')
                    }}
                    className="px-3 py-2 rounded-lg text-sm bg-slate-700 hover:bg-slate-600 text-white"
                  >
                    مسح فلاتر التقرير
                  </button>
                )}
              </div>

              <DataTable
                columns={[
                  { key: 'transaction_date', label: 'التاريخ', render: (v) => v || '-' },
                  { key: 'transaction_type', label: 'النوع', render: (v) => (
                    <span className={`px-2 py-1 rounded text-xs ${
                      v === 'deposit' ? 'bg-emerald-100 text-emerald-800' :
                      v === 'expense' ? 'bg-rose-100 text-rose-800' :
                      'bg-violet-100 text-violet-800'
                    }`}>
                      {v === 'deposit' ? 'إيداع' : v === 'expense' ? 'مصروف' : 'نقل'}
                    </span>
                  )},
                  { key: 'payment_method', label: <span className="whitespace-nowrap">طريقة الدفع / النقل</span>, headerClassName: 'min-w-[190px]', cellClassName: 'min-w-[190px] whitespace-nowrap', render: (v) => {
                    const pm = v || 'cash'
                    const label = getPaymentMethodLabel(pm, selectablePaymentMethods)
                    const isTransfer = String(pm).startsWith('transfer:') || pm === 'cash_to_bank' || pm === 'bank_to_cash'
                    return <span className={`inline-flex min-w-[140px] justify-center whitespace-nowrap px-2 py-1 rounded text-xs ${isTransfer ? 'bg-violet-100 text-violet-800' : 'bg-indigo-100 text-indigo-800'}`}>
                      {label}
                    </span>
                  }},
                  { key: 'amount', label: 'المبلغ', render: (v) => <span className="font-semibold">{Number(v || 0).toFixed(2)}</span> },
                  { key: 'category', label: 'البند', render: (v) => v || '-' },
                  { key: 'created_by_username', label: 'المستخدم', render: (v) => v || '-' },
                  { key: 'balance_after', label: 'الرصيد بعد الحركة', render: (v) => <span className="font-semibold text-cyan-300">{Number(v || 0).toFixed(2)}</span> },
                  { key: 'notes', label: 'ملاحظات', render: (v) => v || '-' },
                  { key: 'actions', label: 'إجراءات', render: (_, row) => (
                    <div className="flex flex-wrap gap-1">
                      <button type="button" onClick={() => setTreasuryPrintModal({ open: true, row, paper: 'a4' })} className="px-2 py-1 rounded bg-teal-600 hover:bg-teal-500 text-white text-xs">طباعة</button>
                      <button type="button" onClick={() => setEditingTreasury(editingTreasury?.id === row.id ? null : row)} className="px-2 py-1 rounded bg-slate-600 hover:bg-slate-500 text-white text-xs">تعديل</button>
                      <button type="button" onClick={() => handleDeleteTreasury(row)} className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-xs">حذف</button>
                    </div>
                  ) },
                ]}
                data={paginatedTransactionsWithBalance}
                getRowTitle={(row) => {
                  const txType = row.transaction_type === 'deposit' ? 'إيداع' : row.transaction_type === 'expense' ? 'مصروف' : 'نقل'
                  const pm = row.payment_method || 'cash'
                  const pmLabel = getPaymentMethodLabel(pm, selectablePaymentMethods)
                  return [
                    `التاريخ: ${row.transaction_date || '-'}`,
                    `النوع: ${txType}`,
                    `طريقة الدفع / النقل: ${pmLabel}`,
                    `المبلغ: ${Number(row.amount || 0).toFixed(2)}`,
                    `البند: ${row.category || '-'}`,
                    `المستخدم: ${row.created_by_username || '-'}`,
                    `الرصيد بعد الحركة: ${Number(row.balance_after || 0).toFixed(2)}`,
                    `ملاحظات: ${row.notes || '-'}`,
                  ].join('\n')
                }}
                emptyMessage="لا توجد حركات خزنة حتى الآن"
              />
              {transactionsWithBalance.length > 0 && (
                <div className="mt-3 flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-slate-400 text-sm">
                    صفحة {treasuryTransactionsPage} من {treasuryTransactionsTotalPages} — عرض {paginatedTransactionsWithBalance.length} من {transactionsWithBalance.length} حركة
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setTreasuryTransactionsPage((p) => Math.max(1, p - 1))}
                      disabled={treasuryTransactionsPage <= 1}
                      className="px-4 py-2 rounded-lg text-sm font-medium bg-slate-700 hover:bg-slate-600 text-white disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-slate-700"
                    >
                      السابق
                    </button>
                    <button
                      type="button"
                      onClick={() => setTreasuryTransactionsPage((p) => Math.min(treasuryTransactionsTotalPages, p + 1))}
                      disabled={treasuryTransactionsPage >= treasuryTransactionsTotalPages}
                      className="px-4 py-2 rounded-lg text-sm font-medium bg-slate-700 hover:bg-slate-600 text-white disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-slate-700"
                    >
                      التالي
                    </button>
                  </div>
                </div>
              )}
              {editingTreasury && (
                <div className="mt-3 p-3 rounded-lg border border-slate-600 bg-slate-800/80 space-y-2">
                  <p className="text-slate-200 text-sm font-medium">تعديل حركة الخزنة</p>
                  <div className="flex flex-wrap gap-2 items-center">
                    <input type="number" step="0.01" min="0" defaultValue={editingTreasury.amount} id="edit-t-amount" placeholder="المبلغ" className="w-28 border border-slate-600 rounded px-2 py-1 text-sm bg-slate-700 text-white" />
                    <input type="text" defaultValue={editingTreasury.category || ''} id="edit-t-category" placeholder="البند" className="w-40 border border-slate-600 rounded px-2 py-1 text-sm bg-slate-700 text-white" />
                    <input type="date" defaultValue={(editingTreasury.transaction_date || '').slice(0, 10)} id="edit-t-date" className="border border-slate-600 rounded px-2 py-1 text-sm bg-slate-700 text-white" />
                    <input type="text" defaultValue={editingTreasury.notes || ''} id="edit-t-notes" placeholder="ملاحظات" className="w-48 border border-slate-600 rounded px-2 py-1 text-sm bg-slate-700 text-white" />
                    <button type="button" onClick={async () => {
                      const amount = Number(document.getElementById('edit-t-amount')?.value || 0)
                      const category = document.getElementById('edit-t-category')?.value?.trim() || ''
                      const date = document.getElementById('edit-t-date')?.value || ''
                      const notes = document.getElementById('edit-t-notes')?.value || ''
                      if (amount <= 0) { showToast('المبلغ يجب أن يكون أكبر من صفر', 'error'); return }
                      await handleEditTreasury(editingTreasury, { amount, category, transaction_date: date, notes })
                    }} className="px-3 py-1 rounded bg-emerald-600 text-white text-sm">حفظ</button>
                    <button type="button" onClick={() => setEditingTreasury(null)} className="px-3 py-1 rounded bg-slate-500 text-white text-sm">إلغاء</button>
                  </div>
                </div>
              )}
            </div>
          </div>
            </>
          )}

          {activeTab === 'requests' && (
            <>
              {(treasuryDateFrom || treasuryDateTo) && (
                <p className="text-cyan-300/90 text-sm mb-4">عرض الطلبات من {treasuryDateFrom || '...'} إلى {treasuryDateTo || '...'}</p>
              )}
              <div className="flex gap-2 flex-wrap mb-4 items-center">
                <select
                  value={selectedServiceCategory}
                  onChange={(e) => setSelectedServiceCategory(e.target.value)}
                  className="md:hidden w-full max-w-xs border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm"
                >
                  <option value="">كل الخدمات</option>
                  {SERVICE_CATEGORIES.map((c) => (
                    <option key={c.key} value={c.key}>{c.label}</option>
                  ))}
                </select>
                <div className="hidden md:flex gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setSelectedServiceCategory('')}
                  className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors ${!selectedServiceCategory ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-300 hover:bg-slate-600/50'}`}
                >
                  الكل
                </button>
                {SERVICE_CATEGORIES.map((cat) => (
                  <button
                    key={cat.key}
                    type="button"
                    onClick={() => setSelectedServiceCategory(selectedServiceCategory === cat.key ? '' : cat.key)}
                    className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors ${selectedServiceCategory === cat.key ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-300 hover:bg-slate-600/50'}`}
                  >
                    {cat.label}
                  </button>
                ))}
                </div>
              </div>

              {selectedServiceCategory && categoryTotals && (
                <div className="rounded-lg border border-cyan-500/30 bg-cyan-500/5 p-4 mb-6">
                  <h3 className="text-cyan-200 font-bold mb-3">
                    {SERVICE_CATEGORIES.find((c) => c.key === selectedServiceCategory)?.label} — إجمالي {categoryTotals.count} طلب
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-4">
                    <div className="rounded-lg border border-indigo-500/30 p-3 bg-indigo-500/10">
                      <p className="text-xs text-indigo-300">عدد الطلبات</p>
                      <p className="text-xl font-bold text-indigo-200">{categoryTotals.count}</p>
                    </div>
                    <div className="rounded-lg border border-blue-500/30 p-3 bg-blue-500/10">
                      <p className="text-xs text-blue-300">إجمالي السعر</p>
                      <p className="text-xl font-bold text-blue-200">{formatMoney(categoryTotals.total_price)}</p>
                    </div>
                    <div className="rounded-lg border border-emerald-500/30 p-3 bg-emerald-500/10">
                      <p className="text-xs text-emerald-300">إجمالي المدفوع</p>
                      <p className="text-xl font-bold text-emerald-200">{formatMoney(categoryTotals.total_paid)}</p>
                    </div>
                    <div className="rounded-lg border border-amber-500/30 p-3 bg-amber-500/10">
                      <p className="text-xs text-amber-300">إجمالي المتبقي</p>
                      <p className="text-xl font-bold text-amber-200">{formatMoney(categoryTotals.total_remaining)}</p>
                    </div>
                  </div>
                  <h4 className="text-white font-semibold mb-2">تفصيل الخدمات</h4>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-slate-200">
                      <thead>
                        <tr className="border-b border-slate-700">
                          <th className="text-right p-2">الخدمة</th>
                          <th className="text-right p-2">عدد الطلبات</th>
                          <th className="text-right p-2">إجمالي السعر</th>
                          <th className="text-right p-2">إجمالي المدفوع</th>
                          <th className="text-right p-2">إجمالي المتبقي</th>
                        </tr>
                      </thead>
                      <tbody>
                        {categoryBreakdown.map((t) => (
                          <tr key={t.title} className="border-b border-slate-800">
                            <td className="p-2">{t.title}</td>
                            <td className="p-2">{t.count}</td>
                            <td className="p-2">{formatMoney(t.total_price)}</td>
                            <td className="p-2">{formatMoney(t.total_paid)}</td>
                            <td className="p-2">{formatMoney(t.total_remaining)}</td>
                          </tr>
                        ))}
                        {!categoryBreakdown.length && (
                          <tr><td colSpan={5} className="p-4 text-center text-slate-500">لا توجد طلبات في هذا التصنيف</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {!selectedServiceCategory && (
                <div className="grid grid-cols-1 md:grid-cols-6 gap-3 mb-6">
                  <div className="rounded-lg border border-indigo-500/30 p-4 bg-indigo-500/10">
                    <p className="text-sm text-indigo-300">عدد الطلبات</p>
                    <p className="text-2xl font-bold text-indigo-200">{Number(financeSummary.total_requests || 0)}</p>
                  </div>
                  <div className="rounded-lg border border-blue-500/30 p-4 bg-blue-500/10">
                    <p className="text-sm text-blue-300">إجمالي السعر</p>
                    <p className="text-2xl font-bold text-blue-200">{formatMoney(financeSummary.total_price)}</p>
                  </div>
                  <div className="rounded-lg border border-emerald-500/30 p-4 bg-emerald-500/10">
                    <p className="text-sm text-emerald-300">إجمالي المدفوع</p>
                    <p className="text-2xl font-bold text-emerald-200">{formatMoney(financeSummary.total_paid)}</p>
                  </div>
                  <div className="rounded-lg border border-amber-500/30 p-4 bg-amber-500/10">
                    <p className="text-sm text-amber-300">إجمالي المتبقي</p>
                    <p className="text-2xl font-bold text-amber-200">{formatMoney(financeSummary.total_remaining)}</p>
                  </div>
                  <div className="rounded-lg border border-rose-500/30 p-4 bg-rose-500/10">
                    <p className="text-sm text-rose-300">إجمالي مصروفات الطلبات</p>
                    <p className="text-2xl font-bold text-rose-200">{formatMoney(financeSummary.total_expenses)}</p>
                  </div>
                  <div className="rounded-lg border border-cyan-500/30 p-4 bg-cyan-500/10">
                    <p className="text-sm text-cyan-300">إجمالي المتبقي معايا من فلوس العملاء</p>
                    <p className="text-2xl font-bold text-cyan-200">{formatMoney(financeSummary.total_client_money_remaining_with_us)}</p>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="rounded-lg border border-white/10 bg-slate-900/30 p-4">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="font-bold text-lg text-white">{selectedServiceCategory ? SERVICE_CATEGORIES.find((c) => c.key === selectedServiceCategory)?.label : 'كل الطلبات'}</h2>
                  </div>
                  <form onSubmit={handleFinanceSearch} className="mb-3 flex gap-2">
                    <input
                      value={financeSearch}
                      onChange={(e) => setFinanceSearch(e.target.value)}
                      placeholder="بحث (العميل، الخدمة، العنوان، رقم الطلب، الحالة...)"
                      className="flex-1 border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2"
                    />
                    <button type="submit" className="rounded-lg bg-slate-700 hover:bg-slate-800 text-white px-4">بحث</button>
                    <button
                      type="button"
                      onClick={() => loadFinanceData()}
                      className="rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white px-4"
                      title="تحديث القائمة"
                    >
                      تحديث
                    </button>
                  </form>
                  <div className="mb-3 flex items-center gap-2">
                    <span className="text-slate-300 text-sm">ترتيب الطلبات:</span>
                    <select
                      value={sortOrderRequests}
                      onChange={(e) => setSortOrderRequests(e.target.value)}
                      className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm"
                    >
                      <option value="newest_first">من الأحدث للأقدم</option>
                      <option value="oldest_first">من الأقدم للأحدث</option>
                    </select>
                  </div>
                  <div className="max-h-[520px] overflow-auto divide-y divide-slate-800">
                    {paginatedFilteredRequests.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => openRequestDetails(r)}
                        className={`w-full text-right p-3 hover:bg-slate-700/30 ${selectedRequest?.id === r.id ? 'bg-cyan-500/10 border border-cyan-500/30 rounded-lg' : ''}`}
                      >
                        <p className="text-white font-semibold">{toArabicTitle(r.title, r.module_key)}</p>
                        <p className="text-slate-400 text-xs">{r.customer_name || '-'}</p>
                        <p className="text-slate-300 text-xs mt-1">السعر: {formatMoney(r.price)} | المدفوع: {formatMoney(r.paid_amount)} | المتبقي: {formatMoney(r.remaining_amount)}</p>
                      </button>
                    ))}
                    {!loading && filteredRequests.length === 0 && <p className="text-center text-slate-500 py-8">لا توجد طلبات مالية مرتبطة بعد</p>}
                  </div>
                  {filteredRequests.length > 0 && (
                    <div className="mt-3 flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-slate-400 text-sm">
                        صفحة {financeRequestsPage} من {totalPages} — عرض {paginatedFilteredRequests.length} من {filteredRequests.length} طلب
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setFinanceRequestsPage((p) => Math.max(1, p - 1))}
                          disabled={financeRequestsPage <= 1}
                          className="px-4 py-2 rounded-lg text-sm font-medium bg-slate-700 hover:bg-slate-600 text-white disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-slate-700"
                        >
                          السابق
                        </button>
                        <button
                          type="button"
                          onClick={() => setFinanceRequestsPage((p) => Math.min(totalPages, p + 1))}
                          disabled={financeRequestsPage >= totalPages}
                          className="px-4 py-2 rounded-lg text-sm font-medium bg-slate-700 hover:bg-slate-600 text-white disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-slate-700"
                        >
                          التالي
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-white/10 bg-slate-900/30 p-4">
                  <h2 className="font-bold text-lg text-white mb-3">تفاصيل الطلب المالي</h2>
                  {!selectedRequest ? (
                    <p className="text-slate-500">اختر طلبًا من القائمة لعرض التفاصيل وإضافة السداد/المصروفات.</p>
                  ) : (
                    <div className="space-y-4">
                      <div className="rounded-lg bg-slate-800/50 p-3 border border-slate-700">
                        <p className="text-white font-semibold">{toArabicTitle(selectedDetails?.title || selectedRequest.title, selectedRequest.module_key)}</p>
                        <p className="text-slate-400 text-sm">العميل: {selectedDetails?.customer_name || '-'}</p>
                        <p className="text-slate-300 text-sm">السعر: {Number(selectedDetails?.price || 0).toFixed(2)} | المدفوع: {Number(selectedDetails?.paid_amount || 0).toFixed(2)} | المتبقي: {Number(selectedDetails?.remaining_amount || 0).toFixed(2)}</p>
                        <p className="text-cyan-300 text-sm mt-1">
                          إجمالي اللي متبقي معايا من فلوس العميل: {Number(selectedDetails?.client_money_remaining_with_us ?? requestTransactions?.totals?.client_money_remaining_with_us ?? 0).toFixed(2)}
                        </p>
                      </div>

                      <form onSubmit={handleAddPayment} className="space-y-2 border border-emerald-500/20 bg-emerald-500/5 rounded-lg p-3">
                        <p className="text-emerald-300 font-medium">إضافة سداد جديد</p>
                        <div className="grid grid-cols-2 gap-2">
                          <input type="number" min="0" step="1" value={paymentForm.amount} onChange={(e) => setPaymentForm((p) => ({ ...p, amount: e.target.value }))} placeholder="المبلغ" className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2" />
                          <input type="date" value={paymentForm.payment_date} onChange={(e) => setPaymentForm((p) => ({ ...p, payment_date: e.target.value }))} className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2" />
                        </div>
                        <div className="flex items-center gap-4">
                          <span className="text-slate-300 text-sm">طريقة الدفع <span className="text-rose-400">*</span></span>
                          {selectablePaymentMethods.map((method) => (
                            <label key={method.value} className="flex items-center gap-2 cursor-pointer">
                              <input type="radio" name="payment_method" checked={(paymentForm.payment_method || selectablePaymentMethods[0]?.value) === method.value} onChange={() => setPaymentForm((p) => ({ ...p, payment_method: method.value }))} className="w-4 h-4 accent-emerald-500" />
                              <span className="text-white">{method.label}</span>
                            </label>
                          ))}
                        </div>
                        <input value={paymentForm.notes} onChange={(e) => setPaymentForm((p) => ({ ...p, notes: e.target.value }))} placeholder="ملاحظات" className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2" />
                        <button className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white py-2">تسجيل السداد</button>
                      </form>

                      <form onSubmit={handleAddExpense} className="space-y-2 border border-rose-500/20 bg-rose-500/5 rounded-lg p-3">
                        <p className="text-rose-300 font-medium">إضافة مصروف من أموال الطلب</p>
                        <div className="grid grid-cols-2 gap-2">
                          <input type="number" min="0" step="1" value={expenseForm.amount} onChange={(e) => setExpenseForm((p) => ({ ...p, amount: e.target.value }))} placeholder="المبلغ" className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2" />
                          <input type="date" value={expenseForm.expense_date} onChange={(e) => setExpenseForm((p) => ({ ...p, expense_date: e.target.value }))} className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2" />
                        </div>
                        <input value={expenseForm.expense_item} onChange={(e) => setExpenseForm((p) => ({ ...p, expense_item: e.target.value }))} placeholder="البند" className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2" />
                        <input value={expenseForm.notes} onChange={(e) => setExpenseForm((p) => ({ ...p, notes: e.target.value }))} placeholder="ملاحظات" className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2" />
                        <button className="w-full rounded-lg bg-rose-600 hover:bg-rose-700 text-white py-2">تسجيل المصروف</button>
                      </form>

                      <div className="border border-slate-700 rounded-lg p-3">
                        <p className="text-white font-medium mb-2">الخط الزمني للحركات</p>
                        <div className="space-y-2 max-h-52 overflow-auto">
                          {(requestTransactions.payments || []).map((p) => (
                            <div key={`p-${p.id}`} className="text-sm bg-emerald-500/10 border border-emerald-500/20 rounded p-2 text-emerald-200">
                              <div className="flex items-center justify-between gap-2">
                                <span>سداد: {Number(p.amount || 0).toFixed(2)} — {p.payment_date || '-'} — {getPaymentMethodLabel(p.payment_method || p.method, selectablePaymentMethods)}</span>
                                <div className="flex gap-1 shrink-0">
                                  <button type="button" onClick={() => setEditingPayment(editingPayment?.id === p.id ? null : p)} className="px-2 py-1 rounded bg-slate-600 hover:bg-slate-500 text-white text-xs">تعديل</button>
                                  <button type="button" onClick={() => handleDeletePayment(p)} className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-xs">حذف</button>
                                </div>
                              </div>
                              {editingPayment?.id === p.id && (
                                <div className="mt-2 flex flex-wrap gap-2 p-2 rounded bg-slate-800/80">
                                  <input type="number" step="0.01" min="0" defaultValue={p.amount} id={`edit-p-amt-${p.id}`} placeholder="المبلغ" className="w-24 border border-slate-600 rounded px-2 py-1 text-sm" />
                                  <input type="date" defaultValue={(p.payment_date || '').slice(0, 10)} id={`edit-p-date-${p.id}`} className="border border-slate-600 rounded px-2 py-1 text-sm" />
                                  <select defaultValue={p.payment_method || selectablePaymentMethods[0]?.value || 'cash'} id={`edit-p-method-${p.id}`} className="border border-slate-600 rounded px-2 py-1 text-sm">
                                    {selectablePaymentMethods.map((method) => (
                                      <option key={method.value} value={method.value}>{method.label}</option>
                                    ))}
                                  </select>
                                  <button type="button" onClick={async () => {
                                    const amt = Number(document.getElementById(`edit-p-amt-${p.id}`)?.value || 0)
                                    const date = document.getElementById(`edit-p-date-${p.id}`)?.value || ''
                                    const method = document.getElementById(`edit-p-method-${p.id}`)?.value || 'cash'
                                    if (amt <= 0) { showToast('المبلغ يجب أن يكون أكبر من صفر', 'error'); return }
                                    await handleEditPayment(p, { amount: amt, payment_date: date, payment_method: method })
                                  }} className="px-2 py-1 rounded bg-emerald-600 text-white text-xs">حفظ</button>
                                  <button type="button" onClick={() => setEditingPayment(null)} className="px-2 py-1 rounded bg-slate-500 text-white text-xs">إلغاء</button>
                                </div>
                              )}
                            </div>
                          ))}
                          {(requestTransactions.expenses || []).map((x) => (
                            <div key={`e-${x.id}`} className="text-sm bg-rose-500/10 border border-rose-500/20 rounded p-2 text-rose-200">
                              <div className="flex items-center justify-between gap-2">
                                <span>مصروف: {Number(x.amount || 0).toFixed(2)} — {x.expense_item || '-'} — {x.expense_date || '-'}</span>
                                <div className="flex gap-1 shrink-0">
                                  <button type="button" onClick={() => setEditingExpense(editingExpense?.id === x.id ? null : x)} className="px-2 py-1 rounded bg-slate-600 hover:bg-slate-500 text-white text-xs">تعديل</button>
                                  <button type="button" onClick={() => handleDeleteExpense(x)} className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-xs">حذف</button>
                                </div>
                              </div>
                              {editingExpense?.id === x.id && (
                                <div className="mt-2 flex flex-wrap gap-2 p-2 rounded bg-slate-800/80">
                                  <input type="number" step="0.01" min="0" defaultValue={x.amount} id={`edit-e-amt-${x.id}`} placeholder="المبلغ" className="w-24 border border-slate-600 rounded px-2 py-1 text-sm" />
                                  <input type="text" defaultValue={x.expense_item || ''} id={`edit-e-item-${x.id}`} placeholder="البند" className="w-32 border border-slate-600 rounded px-2 py-1 text-sm" />
                                  <input type="date" defaultValue={(x.expense_date || '').slice(0, 10)} id={`edit-e-date-${x.id}`} className="border border-slate-600 rounded px-2 py-1 text-sm" />
                                  <button type="button" onClick={async () => {
                                    const amt = Number(document.getElementById(`edit-e-amt-${x.id}`)?.value || 0)
                                    const item = document.getElementById(`edit-e-item-${x.id}`)?.value?.trim() || ''
                                    const date = document.getElementById(`edit-e-date-${x.id}`)?.value || ''
                                    if (amt <= 0) { showToast('المبلغ يجب أن يكون أكبر من صفر', 'error'); return }
                                    if (!item) { showToast('البند مطلوب', 'error'); return }
                                    await handleEditExpense(x, { amount: amt, expense_item: item, expense_date: date })
                                  }} className="px-2 py-1 rounded bg-emerald-600 text-white text-xs">حفظ</button>
                                  <button type="button" onClick={() => setEditingExpense(null)} className="px-2 py-1 rounded bg-slate-500 text-white text-xs">إلغاء</button>
                                </div>
                              )}
                            </div>
                          ))}
                          {(!requestTransactions.payments?.length && !requestTransactions.expenses?.length) && (
                            <p className="text-slate-500 text-sm">لا توجد حركات لهذا الطلب بعد.</p>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          {activeTab === 'debtors' && (
            <div className="space-y-6">
              <div className="rounded-lg border border-white/10 bg-slate-900/30 p-4">
                <h2 className="font-bold text-lg text-white mb-3">العملاء اللي عليهم مبالغ مستحقة</h2>
                <p className="text-slate-400 text-sm mb-4">البيانات مبنية على المتبقي من الطلبات المالية (Remaining).</p>

                <DataTable
                  columns={[
                    { key: 'customer_name', label: 'اسم العميل', render: (v, row) => (
                      <button type="button" onClick={() => setSelectedDebtorName(row.customer_name)} className="text-cyan-300 hover:text-cyan-200 underline underline-offset-4">
                        {row.customer_name || '-'}
                      </button>
                    ) },
                    { key: 'phone', label: 'تليفون', render: (_, row) => row.phone || row.customer?.phone || '-' },
                    { key: 'national_id', label: 'رقم قومي', render: (_, row) => row.national_id || row.customer?.national_id || '-' },
                    { key: 'address', label: 'العنوان', render: (_, row) => row.address || row.customer?.address || '-' },
                    { key: 'requests_count', label: 'عدد الطلبات', render: (v) => Number(v || 0) },
                    { key: 'total_remaining', label: 'إجمالي المتبقي', render: (v) => <span className="font-semibold text-amber-300">{formatMoney(v)}</span> },
                  ]}
                  data={debtors.map((d) => ({ ...d, id: d.customer_name }))}
                  emptyMessage="لا يوجد عملاء عليهم مبالغ مستحقة حالياً"
                />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="rounded-lg border border-white/10 bg-slate-900/30 p-4">
                  <h3 className="text-white font-bold mb-3">بيانات العميل</h3>
                  {!selectedDebtor ? (
                    <p className="text-slate-500">اختر عميلًا من الجدول لعرض بياناته وطلباته.</p>
                  ) : (
                    <div className="space-y-2 text-sm">
                      <p className="text-white font-semibold">{selectedDebtor.customer_name}</p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-slate-300">
                        <div>تليفون: <span className="text-white">{selectedDebtor.phone || '-'}</span></div>
                        <div>رقم قومي: <span className="text-white">{selectedDebtor.national_id || '-'}</span></div>
                        <div className="md:col-span-2">العنوان: <span className="text-white">{selectedDebtor.address || '-'}</span></div>
                      </div>
                      <div className="pt-2 border-t border-white/10">
                        <div className="text-slate-400">إجمالي المتبقي</div>
                        <div className="text-2xl font-bold text-amber-300">{formatMoney(selectedDebtor.total_remaining)}</div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-white/10 bg-slate-900/30 p-4">
                  <h3 className="text-white font-bold mb-3">طلبات العميل المستحقة</h3>
                  {!selectedDebtor ? (
                    <p className="text-slate-500">اختر عميلًا لعرض طلباته.</p>
                  ) : (
                    <div className="max-h-[520px] overflow-auto divide-y divide-slate-800">
                      {selectedDebtor.requests
                        .slice()
                        .sort((a, b) => String(b.updated_at || b.created_at || '').localeCompare(String(a.updated_at || a.created_at || '')))
                        .map((r) => (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => openRequestDetails(r)}
                            className="w-full text-right p-3 hover:bg-slate-700/30"
                          >
                            <p className="text-white font-semibold">{toArabicTitle(r.title, r.module_key)}</p>
                            <p className="text-slate-400 text-xs">{r.updated_at || r.created_at || '-'}</p>
                            <p className="text-slate-300 text-xs mt-1">السعر: {formatMoney(r.price)} | المدفوع: {formatMoney(r.paid_amount)} | المتبقي: <span className="text-amber-300">{formatMoney(r.remaining_amount)}</span></p>
                          </button>
                        ))}
                      {!selectedDebtor.requests.length && <p className="text-center text-slate-500 py-8">لا توجد طلبات مستحقة لهذا العميل</p>}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {showReceiptModal && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="receipt-modal-title"
          onClick={(e) => { if (e.target === e.currentTarget) setShowReceiptModal(false) }}
        >
          <div className="w-full max-w-5xl max-h-[92vh] overflow-y-auto rounded-2xl border border-white/10 bg-slate-800 p-5 md:p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h2 id="receipt-modal-title" className="text-lg font-bold text-white mb-1">طباعة إيصال</h2>
            <p className="text-slate-500 text-xs mb-4">المعاينة تتغير فورًا عند اختيار A4 أو حراري وبعد إدخال المبلغ والنظير.</p>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 lg:gap-6">
              <div className="space-y-3">
                <div className="rounded-xl border border-white/10 bg-slate-900/40 p-3 text-center">
                  <p className="text-white font-bold text-lg tracking-wide">{RECEIPT_COMPANY}</p>
                  <p className="text-teal-300/90 text-sm font-semibold mt-0.5" dir="ltr">{RECEIPT_PHONE}</p>
                </div>
                <div>
                  <label className="block text-slate-300 text-sm mb-1">المبلغ (ج.م)</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={receiptAmount}
                    onChange={(e) => setReceiptAmount(e.target.value)}
                    placeholder="مثال: 150 أو 150.50"
                    className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-xl px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 text-sm mb-1">اسم العميل</label>
                  <input
                    type="text"
                    value={receiptCustomerName}
                    onChange={(e) => setReceiptCustomerName(e.target.value)}
                    placeholder="اختياري"
                    className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-xl px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 text-sm mb-1">نظير</label>
                  <textarea
                    value={receiptNizair}
                    onChange={(e) => setReceiptNizair(e.target.value)}
                    rows={3}
                    placeholder="اكتب وصف النظير..."
                    className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-xl px-3 py-2 text-sm resize-y min-h-[72px]"
                  />
                </div>
                <div>
                  <span className="block text-slate-300 text-sm mb-2">شكل الطباعة</span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setReceiptPaper('a4')}
                      className={`px-3 py-2 rounded-lg text-sm font-medium ${receiptPaper === 'a4' ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-300 border border-slate-600/50'}`}
                    >
                      A4
                    </button>
                    <button
                      type="button"
                      onClick={() => setReceiptPaper('thermal')}
                      className={`px-3 py-2 rounded-lg text-sm font-medium ${receiptPaper === 'thermal' ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-300 border border-slate-600/50'}`}
                    >
                      إيصال حراري (~80mm)
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 justify-end pt-2 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => setShowReceiptModal(false)}
                    className="px-4 py-2 rounded-xl text-sm bg-slate-600 text-white hover:bg-slate-500"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    onClick={handlePrintReceipt}
                    className="px-4 py-2 rounded-xl text-sm bg-teal-600 text-white hover:bg-teal-500 font-medium"
                  >
                    طباعة
                  </button>
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-slate-300 text-sm font-medium">معاينة الإيصال</span>
                  <span className="text-xs text-slate-500">{receiptPreview.thermal ? 'عرض حراري ضيق' : 'عرض A4 / نسخة رسمية'}</span>
                </div>
                <div
                  className={`rounded-xl overflow-hidden border border-slate-600/50 ${receiptPreview.thermal ? 'flex justify-center' : ''}`}
                  style={{ minHeight: receiptPreview.thermal ? 320 : 280 }}
                >
                  <div
                    className={`tasaheel-receipt-preview ${receiptPreview.thermal ? 'w-full max-w-[220px] py-3' : 'w-full py-4'}`}
                  >
                    <style dangerouslySetInnerHTML={{ __html: receiptPreview.scopedCss }} />
                    <div dangerouslySetInnerHTML={{ __html: receiptPreview.innerHtml }} />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {treasuryPrintModal.open && treasuryPrintModal.row && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="treasury-print-modal-title"
          onClick={(e) => { if (e.target === e.currentTarget) setTreasuryPrintModal({ open: false, row: null, paper: 'a4' }) }}
        >
          <div className="w-full max-w-5xl max-h-[92vh] overflow-y-auto rounded-2xl border border-white/10 bg-slate-800 p-5 md:p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h2 id="treasury-print-modal-title" className="text-lg font-bold text-white mb-1">طباعة حركة خزنة</h2>
            <p className="text-slate-500 text-xs mb-4">المعاينة تتغير فورًا عند اختيار A4 أو حراري — ثم «طباعة» تفتح نافذة الطابعة.</p>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 lg:gap-6">
              <div className="space-y-3">
                <div className="rounded-lg border border-white/10 bg-slate-900/50 p-3 text-sm text-slate-200 space-y-1">
                  <p><span className="text-slate-500">التاريخ:</span> {String(treasuryPrintModal.row.transaction_date || '').slice(0, 10) || '—'}</p>
                  <p><span className="text-slate-500">النوع:</span> {treasuryTypeLabelAr(treasuryPrintModal.row.transaction_type)}</p>
                  <p><span className="text-slate-500">المبلغ:</span> <span className="font-semibold text-cyan-200">{Number(treasuryPrintModal.row.amount || 0).toFixed(2)}</span> ج.م</p>
                  <p><span className="text-slate-500">البند:</span> {treasuryPrintModal.row.category || '—'}</p>
                </div>
                <div>
                  <span className="block text-slate-300 text-sm mb-2">شكل الطباعة</span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setTreasuryPrintModal((p) => ({ ...p, paper: 'a4' }))}
                      className={`px-3 py-2 rounded-lg text-sm font-medium ${treasuryPrintModal.paper === 'a4' ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-300 border border-slate-600/50'}`}
                    >
                      A4
                    </button>
                    <button
                      type="button"
                      onClick={() => setTreasuryPrintModal((p) => ({ ...p, paper: 'thermal' }))}
                      className={`px-3 py-2 rounded-lg text-sm font-medium ${treasuryPrintModal.paper === 'thermal' ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-300 border border-slate-600/50'}`}
                    >
                      حراري (~80mm)
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 justify-end pt-2 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => setTreasuryPrintModal({ open: false, row: null, paper: 'a4' })}
                    className="px-4 py-2 rounded-xl text-sm bg-slate-600 text-white hover:bg-slate-500"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    onClick={handlePrintTreasuryMovement}
                    className="px-4 py-2 rounded-xl text-sm bg-teal-600 text-white hover:bg-teal-500 font-medium"
                  >
                    طباعة
                  </button>
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-slate-300 text-sm font-medium">معاينة المطبوعة</span>
                  <span className="text-xs text-slate-500">{treasuryPrintPreview.thermal ? 'عرض حراري ضيق' : 'عرض A4 / نسخة رسمية'}</span>
                </div>
                <div
                  className={`rounded-xl overflow-auto border border-slate-600/50 ${treasuryPrintPreview.thermal ? 'flex justify-center' : ''}`}
                  style={{ minHeight: treasuryPrintPreview.thermal ? 340 : 300 }}
                >
                  <div
                    className={`tasaheel-treasury-movement-preview ${treasuryPrintPreview.thermal ? 'w-full max-w-[240px] py-3' : 'w-full py-4'}`}
                  >
                    <style dangerouslySetInnerHTML={{ __html: treasuryPrintPreview.scopedCss }} />
                    <div dangerouslySetInnerHTML={{ __html: treasuryPrintPreview.innerHtml }} />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default Finances
