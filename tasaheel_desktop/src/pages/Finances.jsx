import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useToast } from '../contexts/ToastContext'
import { useAuth } from '../contexts/AuthContext'
import LoadingSpinner from '../components/LoadingSpinner'
import DataTable from '../components/DataTable'
import FilterableReportTable, {
  countActiveColumnFilters,
  filterReportRows,
} from '../components/reports/FilterableReportTable'
import BranchFilter from '../components/BranchFilter'
import { branchLabelShortAr } from '../utils/branchLabels'
import { buildFinanceReceiptMap, enrichTreasuryRowsWithReceipt, parseFinanceLinkFromTreasuryNotes } from '../utils/treasuryReceiptNumber'
import { formatMoneyDisplay } from '../utils/numberFormat'
import EmployeeClosingTab from '../components/EmployeeClosingTab'
import DailyClosingTab from '../components/DailyClosingTab'
import CustodyEmployeeFields from '../components/custody/CustodyEmployeeFields'
import CustodyReturnRemainderModal from '../components/custody/CustodyReturnRemainderModal'
import {
  addFinanceExpense,
  addFinancePayment,
  approvePendingTreasuryRequest,
  clearFinanceRequests,
  clearTreasuryTransactions,
  createTreasuryTransaction,
  deleteFinanceExpense,
  deleteFinancePayment,
  deleteFinanceRequest,
  deleteTreasuryTransaction,
  getCustodyEmployeeOptions,
  getFinanceExpensesTotalInPeriod,
  getFinancePaymentsTotalInPeriod,
  getFinanceRequestDetails,
  getFinanceRequests,
  getFinanceRequestTransactions,
  getFinanceSectionsAccounts,
  getFinanceSummary,
  getPendingTreasuryRequests,
  getTreasurySummary,
  getTreasuryTransactions,
  isElectron,
  getPaymentAccounts,
  getPreferApiForData,
  issueEmployeeCustody,
  rejectPendingTreasuryRequest,
  returnEmployeeCustody,
  setFinanceRequestDailyWithholding,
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
import PaymentAccounts, { AccountCards } from '../components/PaymentAccounts'
import {
  addTreasuryLineItem,
  loadTreasuryLineItems,
} from '../utils/treasuryLineItems'
import {
  addFinanceSection,
  loadFinanceSections,
  removeFinanceSection,
} from '../utils/financeSections'
import { printHtmlDocument } from '../utils/openHtmlDocument'
import { CUSTODY_TREASURY_SECTION } from '../utils/custodyConstants'
import { printCustodyIssueReceipt } from '../utils/custodyIssuePrint'
import { normalizeReceiptNumber } from '../utils/receiptNumber'
import { akTechCreditHtml } from '../utils/akTechBrand'
import { localDate, todayLocal } from '../utils/localDate'

const receiptAkTechCredit = (thermal) =>
  akTechCreditHtml({ logoHeight: thermal ? 22 : 30, fontSize: thermal ? 9 : 11, marginTop: thermal ? 4 : 8 })

const isCustodyTreasuryType = (type) => type === 'custody_issue' || type === 'custody_return'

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

const formatMoney = (v) => formatMoneyDisplay(v)

const paymentMethodValueFromRow = (p) => {
  const raw = String(p?.payment_method || p?.method || 'cash').trim().toLowerCase()
  if (/^a\d+$/.test(raw)) return raw
  if (raw === 'bank' || raw === 'فيزا' || raw === 'visa' || raw.includes('بنك') || raw.includes('حساب')) return 'bank'
  return 'cash'
}

const treasuryPaymentMethodValue = (row) => {
  const pm = String(row?.payment_method || 'cash').trim().toLowerCase()
  // extra accounts ("a1") and every transfer direction stay as stored
  if (/^a\d+$/.test(pm) || pm.includes('_to_')) return pm
  if (pm === 'bank' || pm === 'فيزا' || pm === 'visa' || pm.includes('بنك') || pm.includes('حساب')) return 'bank'
  return 'cash'
}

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
${receiptAkTechCredit(thermal)}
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
${receiptAkTechCredit(thermal)}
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
${receiptAkTechCredit(thermal)}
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
${receiptAkTechCredit(thermal)}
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
  return branchLabelShortAr(s) || s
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
  const amountDisplay = formatMoneyDisplay(row.amount || 0)
  const txDate = escReceipt(String(row.transaction_date || '').slice(0, 10) || '—')
  const typeAr = escReceipt(treasuryTypeLabelAr(row.transaction_type))
  const pm = escReceipt(paymentMethodLabel || row.payment_method || '—')
  const category = escReceipt(String(row.category || '').trim() || '—')
  const sectionLab = escReceipt(String(row.section || '').trim() || '—')
  const receiptNumRaw = String(row.receipt_number || '').trim()
  const receiptNum = receiptNumRaw ? escReceipt(receiptNumRaw) : ''
  const receiptRowThermal = receiptNum
    ? `<div class="dline"><span class="dk">رقم الإيصال</span><span class="dv">${receiptNum}</span></div>`
    : ''
  const receiptRowA4 = receiptNum
    ? `<tr><th>رقم الإيصال</th><td><strong>${receiptNum}</strong></td></tr>`
    : ''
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
    ? formatMoneyDisplay(row.expense_from_amount)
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
<div class="dline"><span class="dk">القسم</span><span class="dv">${sectionLab}</span></div>
<div class="dline"><span class="dk">البند</span><span class="dv">${category}</span></div>
${receiptRowThermal}
<div class="dline"><span class="dk">المستخدم</span><span class="dv">${userLab}</span></div>
<div class="dline"><span class="dk">الفرع</span><span class="dv">${branchLab}</span></div>
<div class="dline"><span class="dk">رقم الحركة</span><span class="dv mono">${idShort}…</span></div>
${expFromRow}
<hr class="rule" />
<div class="notes"><div class="nh">ملاحظات</div>${notesHtml}</div>
<hr class="rule" />
<div class="meta">أُنشئت: ${createdAt}<br/>آخر تحديث: ${updatedAt}<br/>طباعة: ${printedAt}</div>
<p class="footer">مطابقة للسجل — ${idFull}</p>
${receiptAkTechCredit(true)}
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
<tr><th>القسم</th><td>${sectionLab}</td></tr>
<tr><th>البند / التصنيف</th><td>${category}</td></tr>
${receiptRowA4}
<tr><th>المبلغ</th><td><strong>${amountDisplay}</strong> ج.م</td></tr>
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
${receiptAkTechCredit(false)}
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

const buildSectionsAccountsHtmlDocument = (thermal, filter, data) => {
  const pageRule = thermal ? '@page { size: 80mm auto; margin: 3mm; }' : '@page { size: A4 portrait; margin: 12mm; }'
  const css = `${pageRule}
*{box-sizing:border-box}body{margin:0;padding:0;background:#fff;font-family:${thermal ? "'Consolas','Courier New',Tahoma,sans-serif" : "'Segoe UI','Tahoma',sans-serif"};direction:rtl;color:#111}
.sheet{width:${thermal ? '72mm' : '100%'};max-width:${thermal ? '100%' : '980px'};margin:0 auto;padding:${thermal ? '6mm 4mm' : '0'}}
.brand{text-align:center;font-size:${thermal ? '16px' : '24px'};font-weight:800}.meta{text-align:center;font-size:${thermal ? '10px' : '13px'};margin:6px 0 10px}
.cashbank{display:grid;grid-template-columns:${thermal ? '1fr' : 'repeat(3,1fr)'};gap:${thermal ? '4px' : '8px'};margin:8px 0 12px}.cashbank div{border:1px solid #aaa;background:#f8fafc;padding:${thermal ? '4px' : '8px'};font-weight:700}.cashbank span{display:block;color:#475569;font-size:${thermal ? '8px' : '11px'};font-weight:600;margin-bottom:2px}
table{width:100%;border-collapse:collapse;font-size:${thermal ? '10px' : '13px'}}th,td{border:1px solid #aaa;padding:${thermal ? '4px 3px' : '8px 6px'};text-align:right;vertical-align:top}
thead th{background:#f1f5f9}tfoot td{font-weight:700;background:#f8fafc}
.foot{text-align:center;font-size:${thermal ? '8px' : '11px'};margin-top:8px;color:#555}
`
  const rows = Array.isArray(data?.rows) ? data.rows : []
  const rowsHtml = rows.map((r) => `
    <tr>
      <td>${escReceipt(r.section || '')}</td>
      <td>${Number(r.requests_count || 0)}</td>
      <td>${formatMoney(r.paid_total || 0)}</td>
      <td>${formatMoney(r.deposits_total || 0)}</td>
      <td>${formatMoney(r.paid_plus_deposits || 0)}</td>
      <td>${formatMoney(r.expenses_total || 0)}</td>
      <td>${formatMoney(r.profit || 0)}</td>
      <td>${escReceipt(r.request_types_summary || '—')}</td>
    </tr>
  `).join('')
  const t = data?.totals || {}
  const cash = Number(t.cash_total || 0)
  const bank = Number(t.bank_total || 0)
  const totalPeriod = Number(t.paid_plus_deposits ?? (cash + bank) ?? 0)
  const printedAt = escReceipt(new Date().toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }))
  const inner = `
<div class="sheet">
  <div class="brand">${escReceipt(RECEIPT_COMPANY)} - حسابات الأقسام</div>
  <div class="meta">القسم: ${escReceipt(filter?.section || 'الكل')} | من: ${escReceipt(filter?.date_from || '')} | إلى: ${escReceipt(filter?.date_to || '')}</div>
  <div class="cashbank">
    <div><span>تحصيل كاش الفترة</span>${formatMoney(cash)}</div>
    <div><span>تحصيل بنك / فيزا الفترة</span>${formatMoney(bank)}</div>
    ${Object.entries(data?.account_names || {}).map(([code, name]) => `<div><span>تحصيل ${escReceipt(name)}</span>${formatMoney(t.accounts?.[code] || 0)}</div>`).join('')}
    <div><span>إجمالي تحصيل الفترة</span>${formatMoney(totalPeriod)}</div>
  </div>
  <table>
    <thead><tr><th>القسم</th><th>عدد الطلبات</th><th>المدفوع فعليًا</th><th>الإيداعات للقسم</th><th>المدفوع + الإيداعات</th><th>المصاريف</th><th>الربح</th><th>أنواع الطلبات (مختصر)</th></tr></thead>
    <tbody>${rowsHtml || '<tr><td colspan="8">لا توجد بيانات</td></tr>'}</tbody>
    <tfoot><tr><td>الإجمالي</td><td>${Number(t.requests_count || 0)}</td><td>${formatMoney(t.paid_total || 0)}</td><td>${formatMoney(t.deposits_total || 0)}</td><td>${formatMoney(t.paid_plus_deposits || 0)}</td><td>${formatMoney(t.expenses_total || 0)}</td><td>${formatMoney(t.profit || 0)}</td><td>—</td></tr></tfoot>
  </table>
  <div class="foot">وقت الطباعة: ${printedAt}</div>
  ${receiptAkTechCredit(thermal)}
</div>`
  return `<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>حسابات الأقسام — ${escReceipt(RECEIPT_COMPANY)}</title><style>${css}</style></head><body>${inner}<script>window.onload=function(){setTimeout(function(){window.print();},120);};<\/script></body></html>`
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

const extraPayloadCache = new WeakMap()

const getParsedExtraPayload = (row) => {
  if (!row || typeof row !== 'object') return {}
  if (extraPayloadCache.has(row)) return extraPayloadCache.get(row)
  let parsed = {}
  try {
    const raw = row.extra_payload
    if (raw) parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
    if (!parsed || typeof parsed !== 'object') parsed = {}
  } catch {
    parsed = {}
  }
  extraPayloadCache.set(row, parsed)
  return parsed
}

/** مستقطعات يومية من extra_payload (لا تمر على الخزنة) */
const parseFinanceExtraPayload = (row) => {
  const o = getParsedExtraPayload(row)
  const v = o?.daily_withholding
  const reason = String(o?.daily_withholding_reason || '').trim()
  if (v === undefined || v === null || v === '') return { amount: null, reason }
  const n = Number(v)
  return {
    amount: Number.isNaN(n) || n < 0 ? null : n,
    reason,
  }
}

const getOfficeServiceExpenseBudget = (row) => {
  const mk = String(row?.module_key || '').trim()
  if (!['office_service', 'pharmacy_license', 'pharmacy_licenses', 'legal_consultation'].includes(mk)) return 0
  const o = getParsedExtraPayload(row)
  const v = Number(o?.service_expenses || 0)
  return Number.isNaN(v) || v < 0 ? 0 : v
}

const isPharmacyLikeFinanceModule = (mk) =>
  mk === 'pharmacy_license' || mk === 'pharmacy_licenses' || mk === 'legal_consultation'

const indexAmountsAreZeroed = (row) => {
  const p = Math.max(0, Number(row?.price || 0))
  const pd = Math.max(0, Number(row?.paid_amount || 0))
  const rem = Math.max(0, Number(row?.remaining_amount ?? 0))
  return p <= 0.001 && pd <= 0.001 && rem <= 0.001
}

const isFinanceRequestCancelled = (row) => {
  const s = String(row?.status || '').trim().toLowerCase()
  if (s === 'cancelled' || s === 'ملغي') return true
  if ((row?.module_key || '') === 'office_service') {
    if (indexAmountsAreZeroed(row) && !String(row?.extra_payload || '').trim()) return true
  }
  return false
}

const parseOfficeExtraPayload = (row) => {
  if (isFinanceRequestCancelled(row) || indexAmountsAreZeroed(row)) return {}
  return getParsedExtraPayload(row)
}

const derivePaymentStatus = (price, paid, remaining) => {
  const p = Math.max(0, Number(price || 0))
  const pd = Math.max(0, Number(paid || 0))
  const rem = remaining != null && remaining !== ''
    ? Math.max(0, Number(remaining))
    : Math.max(0, p - pd)
  if (pd <= 0.001) return 'غير مدفوع'
  if (rem <= 0.001 || (p > 0.001 && pd >= p - 0.001)) return 'مدفوع'
  return 'جزئي'
}

const getFinanceDisplayAmounts = (row) => {
  if (isFinanceRequestCancelled(row)) {
    return { gross: 0, service_expenses: 0, net: 0, price: 0, paid: 0, remaining: 0, status: 'ملغي' }
  }
  const mk = String(row?.module_key || '').trim()
  if (mk === 'office_service' || isPharmacyLikeFinanceModule(mk)) {
    const ep = parseOfficeExtraPayload(row)
    const net = Math.max(0, Number(ep.net_amount ?? row?.price ?? 0))
    const serviceExpenses = Math.max(0, Number(ep.service_expenses ?? 0))
    const gross = ep.service_gross != null && String(ep.service_gross).trim() !== ''
      ? Math.max(0, Number(ep.service_gross))
      : Math.max(0, net + serviceExpenses)
    let approvedPaid = Math.max(0, Number(row?.paid_amount || 0))
    const submitted = Math.max(0, Number(ep?.submitted_paid_amount || 0))
    const paid = approvedPaid > 0.001 ? approvedPaid : Math.max(approvedPaid, submitted)
    const remaining = Math.max(0, gross - paid)
    return {
      gross,
      service_expenses: serviceExpenses,
      net,
      price: gross,
      paid,
      remaining,
      status: derivePaymentStatus(gross, paid, remaining),
    }
  }
  const gross = Math.max(0, Number(row?.price || 0))
  const paid = Math.max(0, Number(row?.paid_amount || 0))
  const remaining = row?.remaining_amount != null && String(row.remaining_amount).trim() !== ''
    ? Math.max(0, Number(row.remaining_amount))
    : Math.max(0, gross - paid)
  return {
    gross,
    service_expenses: 0,
    net: gross,
    price: gross,
    paid,
    remaining,
    status: derivePaymentStatus(gross, paid, remaining),
  }
}

const getClientMoneyRemainingFromRow = (row) => {
  if (isFinanceRequestCancelled(row)) return 0
  const approvedPaid = Math.max(0, Number(row?.paid_amount || 0))
  if (approvedPaid <= 0.001) return 0
  const mk = String(row?.module_key || '').trim()
  let serviceBudget = 0
  if (mk === 'office_service' || isPharmacyLikeFinanceModule(mk)) {
    serviceBudget = getOfficeServiceExpenseBudget(row)
  }
  if (serviceBudget > 0.001) {
    return Math.max(0, Math.round((approvedPaid - serviceBudget) * 100) / 100)
  }
  return Math.round(approvedPaid * 100) / 100
}

const isSubsequentPartialTreasuryDeposit = (tx, financeLookup, allTxs) => {
  if ((tx?.transaction_type || '') !== 'deposit' || isTreasuryRowCancelled(tx)) return false
  const [mk, rid] = parseFinanceLinkFromTreasuryNotes(tx?.notes)
  if (!mk || !rid) return false
  const canon = mk === 'pharmacy_license' ? 'pharmacy_licenses' : mk
  const req = financeLookup.get(`${canon}:${rid}`) || financeLookup.get(`${mk}:${rid}`)
  if (!req || isFinanceRequestCancelled(req)) return false
  const amt = Number(tx.amount_value ?? tx.amount ?? 0)
  if (!(amt > 0.001)) return false
  const paidApproved = Number(req.paid_amount || 0)
  if (paidApproved > amt + 0.001) return true
  const linkTokens = [
    `${mk}/${rid}`,
    `${canon}/${rid}`,
    `pharmacy_licenses/${rid}`,
    `pharmacy_license/${rid}`,
    `office_service/${rid}`,
  ]
  return (allTxs || []).some((t) => {
    if (t.id === tx.id || isTreasuryRowCancelled(t) || t.transaction_type !== 'deposit') return false
    if (!(Number(t.amount_value ?? t.amount ?? 0) > 0.001)) return false
    const note = String(t.notes || '')
    return linkTokens.some((tok) => note.includes(tok))
  })
}

const resolveFinanceRequestPaymentStatus = (row) => getFinanceDisplayAmounts(row).status

const enrichFinanceRequestForDisplay = (row) => {
  const { gross, service_expenses, net, paid, remaining, status } = getFinanceDisplayAmounts(row)
  const cancelled = status === 'ملغي'
  return {
    ...row,
    payment_status: status,
    display_gross: cancelled ? 0 : gross,
    display_service_expenses: cancelled ? 0 : service_expenses,
    display_net: cancelled ? 0 : net,
    display_price: cancelled ? 0 : gross,
    display_paid: cancelled ? 0 : paid,
    display_remaining: cancelled ? 0 : remaining,
  }
}

const isTreasuryRowCancelled = (row) => {
  const s = String(row?.status || '').trim().toLowerCase()
  if (s === 'cancelled' || s === 'ملغي') return true
  const note = String(row?.notes || '')
  return note.includes('[ملغي]')
}

const REQUEST_ID_IN_NOTE_RE = /\/([0-9a-fA-F-]{36})/g

const financeLinkKeys = (mk, rid) => {
  const canon = mk === 'pharmacy_license' ? 'pharmacy_licenses' : mk
  return [`${mk}:${rid}`, `${canon}:${rid}`, `pharmacy_licenses:${rid}`, `pharmacy_license:${rid}`]
}

const financeLinkTokens = (mk, rid) => financeLinkKeys(mk, rid).map((key) => key.replace(':', '/'))

const indexTreasuryNotesByRequestId = (notes) => {
  const map = new Map()
  for (const note of notes || []) {
    const text = String(note || '')
    if (!text) continue
    REQUEST_ID_IN_NOTE_RE.lastIndex = 0
    const seen = new Set()
    let match
    while ((match = REQUEST_ID_IN_NOTE_RE.exec(text))) {
      const rid = match[1]
      if (!rid || seen.has(rid)) continue
      seen.add(rid)
      const list = map.get(rid)
      if (list) list.push(text)
      else map.set(rid, [text])
    }
  }
  return map
}

const notesContainFinanceLink = (notes, mk, rid) => {
  const tokens = financeLinkTokens(mk, rid)
  return (notes || []).some((note) => tokens.some((tok) => String(note || '').includes(tok)))
}

const buildTreasuryFinanceLinkIndex = (transactions) => {
  const activeNotes = []
  const cancelledNotes = []
  for (const tx of transactions || []) {
    const note = String(tx?.notes || '')
    if (!note) continue
    if (isTreasuryRowCancelled(tx)) {
      cancelledNotes.push(note)
      continue
    }
    if ((tx?.transaction_type || '') === 'deposit' && Number(tx.amount_value ?? tx.amount ?? 0) > 0.001) {
      activeNotes.push(note)
    }
  }
  return {
    activeByRid: indexTreasuryNotesByRequestId(activeNotes),
    cancelledByRid: indexTreasuryNotesByRequestId(cancelledNotes),
  }
}

const requestHasActiveLinkedTreasuryDeposit = (mk, rid, transactions, linkIndex = null) => {
  if (linkIndex?.activeByRid) {
    return notesContainFinanceLink(linkIndex.activeByRid.get(String(rid || '')) || [], mk, rid)
  }
  const tokens = financeLinkTokens(mk, rid)
  return (transactions || []).some((tx) => {
    if (isTreasuryRowCancelled(tx) || (tx?.transaction_type || '') !== 'deposit') return false
    if (!(Number(tx.amount_value ?? tx.amount ?? 0) > 0.001)) return false
    const note = String(tx.notes || '')
    return tokens.some((tok) => note.includes(tok))
  })
}

/** لا نُلغي الطلب في الواجهة بسبب إيداع خزنة ملغي واحد — نعتمد على فهرس الماليات (مدفوع/حالة) من السيرفر. */
const applyTreasuryCancelledToFinanceRequests = (reqs, transactions) => {
  const linkIndex = buildTreasuryFinanceLinkIndex(transactions)
  return (reqs || []).map((r) => {
    if (isFinanceRequestCancelled(r)) return r
    const mk = String(r?.module_key || '').trim()
    const rid = String(r?.request_id || '').trim()
    if (!mk || !rid) return r
    if (requestHasActiveLinkedTreasuryDeposit(mk, rid, transactions, linkIndex)) return r
    if (Number(r.paid_amount || 0) > 0.001) return r
    if (!notesContainFinanceLink(linkIndex.cancelledByRid.get(rid) || [], mk, rid)) return r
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

const renderFinancePaymentStatusBadge = (status) => {
  const s = String(status || 'غير مدفوع').trim() || 'غير مدفوع'
  if (s === 'ملغي') {
    return <span className="inline-flex whitespace-nowrap px-2 py-1 rounded text-xs font-bold bg-rose-600/35 text-rose-100 ring-1 ring-rose-400/60">{s}</span>
  }
  if (s === 'مدفوع') {
    return <span className="inline-flex whitespace-nowrap px-2 py-1 rounded text-xs font-bold bg-emerald-600/35 text-emerald-100 ring-1 ring-emerald-400/60">{s}</span>
  }
  if (s === 'جزئي') {
    return <span className="inline-flex whitespace-nowrap px-2 py-1 rounded text-xs font-bold bg-amber-600/35 text-amber-100 ring-1 ring-amber-400/60">{s}</span>
  }
  return <span className="inline-flex whitespace-nowrap px-2 py-1 rounded text-xs font-bold bg-slate-600/45 text-slate-100 ring-1 ring-slate-400/50">{s}</span>
}

const buildFinanceRequestLookup = (rows = []) => {
  const map = new Map()
  for (const r of rows) {
    const mk = String(r?.module_key || '').trim()
    const rid = String(r?.request_id || '').trim()
    if (!mk || !rid) continue
    map.set(`${mk}:${rid}`, r)
    if (mk === 'pharmacy_license') map.set(`pharmacy_licenses:${rid}`, r)
    if (mk === 'pharmacy_licenses') map.set(`pharmacy_license:${rid}`, r)
  }
  return map
}

const resolveTreasuryPaymentStatus = (tx, financeLookup) => {
  if (isTreasuryRowCancelled(tx)) return 'ملغي'
  const preset = String(tx?.payment_status || '').trim()
  if (preset) return preset
  const [mk, rid] = parseFinanceLinkFromTreasuryNotes(tx?.notes)
  if (!mk || !rid) return null
  const canon = mk === 'pharmacy_license' ? 'pharmacy_licenses' : mk
  const req = financeLookup.get(`${canon}:${rid}`) || financeLookup.get(`${mk}:${rid}`)
  if (!req) return null
  return resolveFinanceRequestPaymentStatus(req)
}

/** حركة خزنة توثيقية: المدفوع = مستقطعات — تظهر في القائمة ولا تدخل الإجماليات/الربح. */
const isOfficeWithholdingSettlementTx = (t) => {
  const note = String(t?.notes || '')
  if (!note.includes('office_service/')) return false
  if (t?.transaction_type === 'deposit' && note.includes('يُخصم بالمستقطعات')) return true
  if (
    t?.transaction_type === 'expense' &&
    String(t?.category || '').includes('مستقطعات') &&
    note.includes('خصم مستقطعات من الإيداع')
  ) {
    return true
  }
  return false
}

const treasuryAmountForTotals = (t) =>
  isOfficeWithholdingSettlementTx(t) ? 0 : Number(t?.amount || 0)

const getRequestClientMoneyRemaining = (merged, requestTransactions) => {
  const paid = Number(getFinanceDisplayAmounts(merged).paid || 0)
  if (paid <= 0.001) return 0
  const serviceExp = Math.max(
    getOfficeServiceExpenseBudget(merged),
    Number(requestTransactions?.totals?.total_service_expenses || 0),
  )
  return Math.max(0, Math.round((paid - serviceExp) * 100) / 100)
}

/** ميزانية مصروفات الخدمة من extra_payload — نأخذ الأعلى بين صف القائمة وصف التفاصيل إن وُجد فرق (نقص حقل في أحد الاستجابات). */
const getOfficeServiceExpenseBudgetMerged = (detailsRow, listRow) =>
  Math.max(
    getOfficeServiceExpenseBudget(detailsRow || {}),
    getOfficeServiceExpenseBudget(listRow || {}),
  )

const normArTitle = (s) => {
  try {
    return String(s || '').normalize('NFC')
  } catch {
    return String(s || '')
  }
}

const isTawfeeqOfficeFinanceRow = (r) => {
  if (!r || r.module_key !== 'office_service') return false
  const t = normArTitle(r.title)
  return t.includes('فواتير توفيق اوضاع') || t.includes('فواتير توفيق أوضاع')
}

const isEngineeringDrawingFinanceRow = (r) => {
  if (!r) return false
  const mk = r.module_key || ''
  if (mk !== 'pharmacy_license' && mk !== 'pharmacy_licenses') return false
  return normArTitle(r.title).startsWith('تعديل رسم هندسي')
}

const getOfficeServiceCountFromRow = (row) => {
  if ((row?.module_key || '') !== 'office_service') return 1
  try {
    const raw = row?.extra_payload
    const ep = typeof raw === 'string' ? JSON.parse(raw) : (raw || {})
    return Math.max(1, Math.round(Number(ep?.service_count ?? 1)))
  } catch {
    return 1
  }
}

const renderOfficeServiceCountBadge = (count) => {
  const c = Math.max(1, Math.round(Number(count || 1)))
  if (c <= 1) return null
  return (
    <span className="inline-flex mx-1 px-1.5 py-0.5 rounded-md bg-amber-500/25 text-amber-200 font-bold text-xs border border-amber-400/45 align-middle">
      ({c})
    </span>
  )
}

const renderNotesWithServiceCountHighlight = (notesText) => {
  const s = String(notesText || '').trim()
  if (!s) return '-'
  return s.split(/(\(\d+\))/g).map((part, i) => {
    const m = part.match(/^\((\d+)\)$/)
    if (m && Number(m[1]) > 1) {
      return (
        <span
          key={`count-${i}-${m[1]}`}
          className="inline-flex mx-0.5 px-1.5 py-0.5 rounded-md bg-amber-500/30 text-amber-200 font-bold border border-amber-400/50"
        >
          {part}
        </span>
      )
    }
    return <span key={`txt-${i}`}>{part}</span>
  })
}

const MANUAL_DH_LS = 'tasaheel.finance.manualDailyWithholding.v1'
const DH_WITHDRAWALS_LS = 'tasaheel.finance.dailyWithholdingWithdrawals.v1'

const Finances = () => {
  const { user } = useAuth()
  const isAdminUser = (user?.role || '') === 'Admin'
  const { showToast } = useToast()
  const navigate = useNavigate()
  const [activeTab, setActiveTab] = useState('treasury')
  const [loading, setLoading] = useState(false)
  const [branchFilter, setBranchFilter] = useState(null)
  const [search, setSearch] = useState('')
  const [summary, setSummary] = useState({ current_balance: 0, total_deposits: 0, total_expenses: 0, total_cash: 0, total_bank: 0, transactions_count: 0 })
  const [transactions, setTransactions] = useState([])
  const [financeSummary, setFinanceSummary] = useState({ total_requests: 0, total_price: 0, total_paid: 0, total_remaining: 0, total_expenses: 0, total_service_expenses: 0, total_service_expenses_unspent: 0, total_client_money_remaining_with_us: 0, net_profit: 0 })
  const [financeRequests, setFinanceRequests] = useState([])
  const [financeSearch, setFinanceSearch] = useState('')
  const [selectedServiceCategory, setSelectedServiceCategory] = useState('')
  const [sortOrderTreasury, setSortOrderTreasury] = useState('newest_first') // newest_first | oldest_first
  const [sortOrderRequests, setSortOrderRequests] = useState('newest_first')
  const [selectedRequest, setSelectedRequest] = useState(null)
  const [selectedDetails, setSelectedDetails] = useState(null)
  const [selectedDebtorName, setSelectedDebtorName] = useState('')
  const [requestTransactions, setRequestTransactions] = useState({ payments: [], expenses: [], totals: { total_payments: 0, total_expenses: 0, client_money_remaining_with_us: 0 } })
  const [paymentForm, setPaymentForm] = useState({ amount: '', payment_date: todayLocal(), payment_method: 'cash', notes: '' })
  const [expenseForm, setExpenseForm] = useState({ amount: '', expense_item: '', expense_date: todayLocal(), payment_method: 'cash', notes: '' })
  const [formData, setFormData] = useState({
    transaction_type: 'deposit',
    amount: '',
    section: '',
    category: '',
    notes: '',
    transaction_date: todayLocal(),
    expense_from_amount: '',
    payment_method: 'cash',
    custody_employee_mode: 'list',
    custody_selected_option_key: '',
    custody_employee_name: '',
    custody_purpose: '',
    custody_receipt_number: '',
    custody_print_receipt: true,
  })
  const [custodyProfiles, setCustodyProfiles] = useState([])
  const [custodyReturnRemainder, setCustodyReturnRemainder] = useState(null)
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
  const [treasuryEditForm, setTreasuryEditForm] = useState(null)
  const [pendingWithdrawals, setPendingWithdrawals] = useState([])
  const [pendingDeposits, setPendingDeposits] = useState([])
  const [rejectTreasuryModal, setRejectTreasuryModal] = useState({ open: false, req: null, reason: '' })
  const [showReceiptModal, setShowReceiptModal] = useState(false)
  const [receiptAmount, setReceiptAmount] = useState('')
  const [receiptCustomerName, setReceiptCustomerName] = useState('')
  const [receiptNizair, setReceiptNizair] = useState('')
  const [receiptPaper, setReceiptPaper] = useState('a4') // 'a4' | 'thermal'
  const [treasuryPrintModal, setTreasuryPrintModal] = useState({ open: false, row: null, paper: 'a4' })
  const [treasuryLineItems, setTreasuryLineItems] = useState({ deposit: [], expense: [] })
  const [treasuryCategoryFilter, setTreasuryCategoryFilter] = useState('')
  const [treasurySectionFilter, setTreasurySectionFilter] = useState('')
  const [treasuryColumnFilters, setTreasuryColumnFilters] = useState({})
  const [financeSections, setFinanceSections] = useState(() => loadFinanceSections())
  const [financeSectionAddModal, setFinanceSectionAddModal] = useState({ open: false, label: '' })
  const [financeSectionDeleteModal, setFinanceSectionDeleteModal] = useState({ open: false, sectionToDelete: '' })
  const [treasuryAddLineModal, setTreasuryAddLineModal] = useState({ open: false, label: '', kind: 'deposit' })
  const [paymentMethods, setPaymentMethods] = useState(() => loadPaymentMethods())
  const [treasuryDeletePrompt, setTreasuryDeletePrompt] = useState(null)
  const [showDailyWithholdingModal, setShowDailyWithholdingModal] = useState(false)
  const [showSectionsAccountsModal, setShowSectionsAccountsModal] = useState(false)
  const [sectionsAccountsLoading, setSectionsAccountsLoading] = useState(false)
  const [sectionsAccountsFilter, setSectionsAccountsFilter] = useState({
    section: 'الكل',
    date_from: todayLocal(),
    date_to: todayLocal(),
  })
  const [sectionsAccountsData, setSectionsAccountsData] = useState({
    rows: [],
    totals: { requests_count: 0, paid_total: 0, deposits_total: 0, paid_plus_deposits: 0, expenses_total: 0, profit: 0 },
    sections: loadFinanceSections(),
  })
  const [sectionsAccountsPrintPaper, setSectionsAccountsPrintPaper] = useState('a4')
  const [manualDhEntries, setManualDhEntries] = useState([])
  const [manualDhForm, setManualDhForm] = useState({ bucket: 'tawfeeq', amount: '', reason: '' })
  const [dhEditingKey, setDhEditingKey] = useState('')
  const [dhWithdrawals, setDhWithdrawals] = useState([])
  const [showDhWithdrawModal, setShowDhWithdrawModal] = useState(false)
  const [dhWithdrawForm, setDhWithdrawForm] = useState({
    amount: '',
    reason: '',
    date: todayLocal(),
  })

  const persistManualDhEntries = (next) => {
    setManualDhEntries(next)
    try {
      localStorage.setItem(MANUAL_DH_LS, JSON.stringify(next))
    } catch {
      /* ignore */
    }
  }

  const persistDhWithdrawals = (next) => {
    setDhWithdrawals(next)
    try {
      localStorage.setItem(DH_WITHDRAWALS_LS, JSON.stringify(next))
    } catch {
      /* ignore */
    }
  }

  useEffect(() => {
    try {
      const raw = localStorage.getItem(MANUAL_DH_LS)
      if (raw) {
        const arr = JSON.parse(raw)
        if (Array.isArray(arr)) setManualDhEntries(arr)
      }
    } catch {
      /* ignore */
    }
    try {
      const raw = localStorage.getItem(DH_WITHDRAWALS_LS)
      if (raw) {
        const arr = JSON.parse(raw)
        if (Array.isArray(arr)) setDhWithdrawals(arr)
      }
    } catch {
      /* ignore */
    }
  }, [])

  const loadPendingRequests = async () => {
    const { deposits, withdrawals } = await getPendingTreasuryRequests(branchFilter)
    setPendingDeposits(deposits || [])
    setPendingWithdrawals(withdrawals || [])
  }

  useEffect(() => {
    getCustodyEmployeeOptions().then((list) => setCustodyProfiles(Array.isArray(list) ? list : []))
  }, [])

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

  const [accounts, setAccounts] = useState([])
  // Cash and bank (with their saved names): everything that can take a request payment.
  const selectablePaymentMethods = useMemo(() => {
    const base = Array.isArray(paymentMethods) && paymentMethods.length ? paymentMethods : [{ value: 'cash', label: 'كاش' }]
    return base.map((m) => ({ ...m, label: accounts.find((a) => a.code === m.value)?.name || m.label }))
  }, [paymentMethods, accounts])
  const extraMethods = useMemo(() => accounts.filter((a) => !a.builtin).map((a) => ({ value: a.code, label: a.name, active: a.active })), [accounts])
  // Treasury deposits, expenses and transfers can also use the extra accounts.
  const treasuryMethods = useMemo(() => [...selectablePaymentMethods, ...extraMethods.filter((m) => m.active)], [selectablePaymentMethods, extraMethods])
  const labelMethods = useMemo(() => [...selectablePaymentMethods, ...extraMethods], [selectablePaymentMethods, extraMethods])
  const transferDirections = useMemo(() => getTransferDirections(treasuryMethods), [treasuryMethods])
  const loadAccounts = async () => setAccounts(await getPaymentAccounts(branchFilter))

  useEffect(() => {
    const firstMethod = selectablePaymentMethods[0]?.value || 'cash'
    setFormData((prev) => {
      if (prev.transaction_type === 'transfer') {
        const validTransfer = transferDirections.some((d) => d.value === prev.payment_method)
        return validTransfer ? prev : { ...prev, payment_method: transferDirections[0]?.value || `transfer:${firstMethod}->${firstMethod}` }
      }
      const allowed = ['deposit', 'expense'].includes(prev.transaction_type) ? treasuryMethods : selectablePaymentMethods
      const valid = allowed.some((m) => m.value === prev.payment_method)
      return valid ? prev : { ...prev, payment_method: firstMethod }
    })
    setPaymentForm((prev) => {
      const valid = selectablePaymentMethods.some((m) => m.value === prev.payment_method)
      return valid ? prev : { ...prev, payment_method: firstMethod }
    })
  }, [selectablePaymentMethods, treasuryMethods, transferDirections])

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

  const fetchWithRetry = async (fn) => {
    try {
      return await fn()
    } catch {
      return await fn()
    }
  }

  const loadData = async ({ silent = false } = {}) => {
    if (!silent) setLoading(true)
    try {
      const s = await fetchWithRetry(() => getTreasurySummary(branchFilter, { strict: true }))
      setSummary(s || { current_balance: 0, total_deposits: 0, total_expenses: 0, total_cash: 0, total_bank: 0, transactions_count: 0 })
      if (!silent) setLoading(false)
      await loadAccounts()
      const [t, reqs] = await Promise.all([
        fetchWithRetry(() => getTreasuryTransactions(search, branchFilter, { strict: true })),
        fetchWithRetry(() => getFinanceRequests('', '', '', branchFilter, false, { strict: true })),
      ])
      const mergedReqs = applyTreasuryCancelledToFinanceRequests(Array.isArray(reqs) ? reqs : [], Array.isArray(t) ? t : [])
      const receiptMap = buildFinanceReceiptMap(mergedReqs)
      const nextTransactions = enrichTreasuryRowsWithReceipt(Array.isArray(t) ? t : [], receiptMap)
      startTransition(() => {
        setTransactions(nextTransactions)
        setFinanceRequests(mergedReqs)
      })
    } catch {
      if (!silent) setLoading(false)
      if (!silent) showToast('تعذر تحميل بيانات الماليات. حدّث الصفحة وحاول مرة أخرى.', 'error')
      try {
        await loadFinanceData({ refreshLists: true, silent: true })
      } catch {
        // الرسالة ظهرت بالفعل، والقوائم تفضل زي ما هي لحد إعادة المحاولة
      }
    }
  }

  const loadFinanceData = async ({ refreshLists = true, silent = false } = {}) => {
    try {
      const summaryPromise = fetchWithRetry(() => getFinanceSummary(branchFilter, false, { strict: true }))
      if (!refreshLists) {
        const sum = await summaryPromise
        setFinanceSummary(sum || { total_requests: 0, total_price: 0, total_paid: 0, total_remaining: 0, total_expenses: 0, total_client_money_remaining_with_us: 0 })
        return
      }
      const reqsPromise = fetchWithRetry(() => getFinanceRequests(financeSearch, '', '', branchFilter, false, { strict: true }))
      const txPromise = fetchWithRetry(() => getTreasuryTransactions('', branchFilter, { strict: true }))
      const sum = await summaryPromise
      setFinanceSummary(sum || { total_requests: 0, total_price: 0, total_paid: 0, total_remaining: 0, total_expenses: 0, total_client_money_remaining_with_us: 0 })
      const [reqs, t] = await Promise.all([reqsPromise, txPromise])
      const mergedReqs = applyTreasuryCancelledToFinanceRequests(Array.isArray(reqs) ? reqs : [], Array.isArray(t) ? t : [])
      startTransition(() => {
        setFinanceRequests(mergedReqs)
        setFinanceRequestsPage(1)
      })
    } catch (err) {
      if (!silent) showToast('تعذر تحميل الطلبات المالية. حدّث الصفحة وحاول مرة أخرى.', 'error')
      if (silent) throw err
    }
  }

  const loadSectionsAccounts = async (next = sectionsAccountsFilter) => {
    setSectionsAccountsLoading(true)
    try {
      const res = await getFinanceSectionsAccounts({
        section: next.section || 'الكل',
        dateFrom: next.date_from || '',
        dateTo: next.date_to || '',
        branchFilter,
      })
      setSectionsAccountsData({
        rows: Array.isArray(res?.rows) ? res.rows : [],
        totals: res?.totals || { requests_count: 0, paid_total: 0, deposits_total: 0, paid_plus_deposits: 0, expenses_total: 0, profit: 0 },
        sections: Array.isArray(res?.sections) && res.sections.length ? res.sections : loadFinanceSections(),
        account_names: res?.account_names,
      })
    } finally {
      setSectionsAccountsLoading(false)
    }
  }

  const openSectionsAccountsModal = async () => {
    setShowSectionsAccountsModal(true)
    await loadSectionsAccounts()
  }

  const handlePrintSectionsAccounts = () => {
    const thermal = sectionsAccountsPrintPaper === 'thermal'
    const html = buildSectionsAccountsHtmlDocument(thermal, sectionsAccountsFilter, sectionsAccountsData)
    if (!printHtmlDocument(html, { title: 'حسابات الأقسام' })) {
      showToast('تعذر فتح معاينة الطباعة', 'error')
    }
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
    loadFinanceData({ refreshLists: false }).catch(() => {})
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
    setTreasuryColumnFilters({})

    setSelectedRequest(null)
    setSelectedDetails(null)
    setSelectedDebtorName('')
    setRequestTransactions({ payments: [], expenses: [], totals: { total_payments: 0, total_expenses: 0, client_money_remaining_with_us: 0 } })

    const todayStr = todayLocal()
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
    setTreasuryEditForm(null)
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

  const handleClearFinanceRequestsOnly = async () => {
    if (!window.confirm('هل أنت متأكد؟ سيتم حذف كل الطلبات المالية فقط (بدون حذف حركات الخزنة).')) return
    try {
      setLoading(true)
      // دائماً عبر dataApi: يمسح المحلي + السيرفر معاً؛ وإلا المزامنة تعيد الطلبات من PostgreSQL.
      const res = await clearFinanceRequests()
      if (!res?.success) throw new Error(res?.error || 'فشل حذف الطلبات المالية')
      const [sum, reqs] = await Promise.all([
        getFinanceSummary(branchFilter, true),
        getFinanceRequests(financeSearch, '', '', branchFilter, true),
      ])
      setFinanceSummary(sum || { total_requests: 0, total_price: 0, total_paid: 0, total_remaining: 0, total_expenses: 0, total_client_money_remaining_with_us: 0 })
      setFinanceRequests(Array.isArray(reqs) ? reqs : [])
      setFinanceRequestsPage(1)
      setSelectedRequest(null)
      setSelectedDetails(null)
      setRequestTransactions({ payments: [], expenses: [], totals: { total_payments: 0, total_expenses: 0, client_money_remaining_with_us: 0 } })
      const finCount = res?.deleted_counts?.finance_request_index
      showToast(finCount != null ? `تم حذف ${finCount} طلب مالي` : 'تم حذف الطلبات المالية', 'success')
    } catch (err) {
      showToast(err?.message || 'فشل حذف الطلبات المالية', 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (isResettingFinancesRef.current) return
    if (activeTab === 'requests' || activeTab === 'debtors') loadFinanceData()
  }, [activeTab])

  useEffect(() => {
    if (isResettingFinancesRef.current) return
    if (activeTab === 'treasury') {
      loadPendingRequests()
    }
  }, [activeTab, branchFilter])

  useEffect(() => {
    setTreasuryLineItems(loadTreasuryLineItems(branchFilter))
  }, [branchFilter])

  const isResettingFinancesRef = useRef(false)
  const loadDataRef = useRef(loadData)
  loadDataRef.current = loadData

  useEffect(() => {
    const onFinanceDeleted = () => {
      if (isResettingFinancesRef.current) return
      loadDataRef.current()
      loadFinanceData()
    }
    window.addEventListener('tasahel:finance-request-deleted', onFinanceDeleted)
    return () => window.removeEventListener('tasahel:finance-request-deleted', onFinanceDeleted)
  }, [])

  // تحديث صامت عند اكتمال مزامنة الخزنة في الخلفية (وضع محلي فقط)
  useEffect(() => {
    if (typeof window === 'undefined' || !window.electronAPI?.onTreasurySynced) return
    const unsub = window.electronAPI.onTreasurySynced(async () => {
      if (isResettingFinancesRef.current || preferApi) return
      await loadDataRef.current({ silent: true })
    })
    return unsub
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

  const treasuryCategoryFilterOptions = useMemo(() => {
    const set = new Set()
    treasuryLineItems.deposit.forEach((x) => {
      const L = (x.label || '').trim()
      if (L) set.add(L)
    })
    treasuryLineItems.expense.forEach((x) => {
      const L = (x.label || '').trim()
      if (L) set.add(L)
    })
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'))
  }, [treasuryLineItems])

  useEffect(() => {
    const f = (treasuryCategoryFilter || '').trim()
    if (!f) return
    if (!treasuryCategoryFilterOptions.includes(f)) setTreasuryCategoryFilter('')
  }, [treasuryCategoryFilter, treasuryCategoryFilterOptions])

  useEffect(() => {
    const f = (treasurySectionFilter || '').trim()
    if (!f) return
    if (!financeSections.includes(f)) setTreasurySectionFilter('')
  }, [treasurySectionFilter, financeSections])

  useEffect(() => {
    const s = (formData.section || '').trim()
    if (!s) return
    if (!financeSections.includes(s)) setFormData((p) => ({ ...p, section: '' }))
  }, [financeSections, formData.section])

  const sectionsForAccountsDropdown = useMemo(() => {
    const fromApi = sectionsAccountsData.sections || []
    const local = financeSections || []
    if (fromApi.length) {
      const uniq = new Set([...fromApi, ...local])
      return Array.from(uniq).sort((a, b) => a.localeCompare(b, 'ar'))
    }
    return [...local].sort((a, b) => a.localeCompare(b, 'ar'))
  }, [sectionsAccountsData.sections, financeSections])

  const filteredTransactions = useMemo(() => {
    let list = sortedTransactions
    if (treasuryDateFrom || treasuryDateTo) {
      list = list.filter((t) => {
        const d = localDate(t.transaction_date || t.created_at)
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
    if (treasuryCategoryFilter.trim()) {
      const needle = treasuryCategoryFilter.trim()
      list = list.filter((t) => (t.category || '').trim() === needle)
    }
    if (treasurySectionFilter.trim()) {
      const sec = treasurySectionFilter.trim()
      list = list.filter((t) => (t.section || '').trim() === sec)
    }
    return list
  }, [
    sortedTransactions,
    treasuryDateFrom,
    treasuryDateTo,
    treasuryPaymentMethodFilter,
    treasuryAmountFrom,
    treasuryAmountTo,
    treasuryCategoryFilter,
    treasurySectionFilter,
  ])

  const treasuryDisplaySummary = useMemo(() => {
    const hasFilter = treasuryDateFrom || treasuryDateTo
    if (!hasFilter) return summary
    const deposits = filteredTransactions
      .filter((t) => t.transaction_type === 'deposit')
      .reduce((s, t) => s + treasuryAmountForTotals(t), 0)
    const expenses = filteredTransactions
      .filter((t) => t.transaction_type === 'expense')
      .reduce((s, t) => s + treasuryAmountForTotals(t), 0)
    const depositsRounded = Math.round(deposits * 100) / 100
    const expensesRounded = Math.round(expenses * 100) / 100
    const paymentsRounded = Math.round(Number(financePaymentsInPeriod || 0) * 100) / 100
    const requestExpensesRounded = Math.round(Number(financeExpensesInPeriod || 0) * 100) / 100
    const isDateFiltered = !!(treasuryDateFrom || treasuryDateTo)
    const netWithPayments = isDateFiltered
      ? Math.round((depositsRounded + paymentsRounded - expensesRounded) * 100) / 100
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

  const treasuryProfitSummary = useMemo(() => {
    const deposits = Number(treasuryDisplaySummary.total_deposits || 0)
    const treasuryExpenses = Number(treasuryDisplaySummary.total_expenses || 0)
    const serviceExpenses = Number(
      financeSummary.total_service_expenses_unspent ?? financeSummary.total_service_expenses ?? 0,
    )
    const depositsAfterService = Math.round((deposits - serviceExpenses) * 100) / 100
    const netProfit = Math.round((depositsAfterService - treasuryExpenses) * 100) / 100
    return { deposits, serviceExpenses, depositsAfterService, treasuryExpenses, netProfit }
  }, [treasuryDisplaySummary, financeSummary.total_service_expenses])

  const financeRequestLookup = useMemo(() => buildFinanceRequestLookup(financeRequests), [financeRequests])

  const handleTreasuryColumnFilterChange = useCallback((tableId, colKey, value) => {
    const k = `${tableId}::${colKey}`
    setTreasuryColumnFilters((prev) => {
      const next = { ...prev }
      if (value == null || value === '') delete next[k]
      else next[k] = value
      return next
    })
  }, [])

  const transactionsWithBalance = useMemo(() => {
    const treasuryCurrent = Number(treasuryDisplaySummary.current_balance || 0)
    let treasuryRunning = treasuryCurrent
    return filteredTransactions.map((tx) => {
      const balanceAfter = Math.round(treasuryRunning * 100) / 100
      const amount = treasuryAmountForTotals(tx)
      if (tx.transaction_type === 'deposit') treasuryRunning -= amount
      else if (tx.transaction_type === 'expense') treasuryRunning += amount
      return { ...tx, balance_after: balanceAfter, payment_status: resolveTreasuryPaymentStatus(tx, financeRequestLookup) }
    })
  }, [filteredTransactions, treasuryDisplaySummary.current_balance, financeRequestLookup])

  const treasuryTableRows = useMemo(
    () =>
      transactionsWithBalance.map((row) => {
        const cancelled = isTreasuryRowCancelled(row)
        const status = row.payment_status || resolveTreasuryPaymentStatus(row, financeRequestLookup)
        return {
          ...row,
          type_label: treasuryTypeLabelAr(row.transaction_type),
          payment_method_label: getPaymentMethodLabel(row.payment_method || 'cash', labelMethods),
          amount_value: cancelled ? 0 : Number(row.amount || 0),
          payment_status_label: status || '—',
          section_label: (row.section || '').trim() || '—',
          category_label: (row.category || '').trim() || '—',
          receipt_number_label: (row.receipt_number || '').trim() || '—',
          user_label: (row.created_by_username || '').trim() || '—',
          notes_label: (row.notes || '').trim() || '—',
        }
      }),
    [transactionsWithBalance, financeRequestLookup, labelMethods],
  )

  const treasuryTableColumns = useMemo(
    () => [
      {
        key: 'transaction_date',
        label: 'التاريخ',
        filterType: 'date',
        headerClassName: 'whitespace-nowrap',
        cellClassName: 'whitespace-nowrap',
        render: (v) => v || '—',
      },
      {
        key: 'type_label',
        label: 'النوع',
        filterType: 'choice',
        headerClassName: 'whitespace-nowrap',
        cellClassName: 'whitespace-nowrap',
        render: (_, row) => (
          <span
            className={`px-2 py-1 rounded text-xs ${
              row.transaction_type === 'deposit'
                ? 'bg-emerald-100 text-emerald-800'
                : row.transaction_type === 'expense'
                  ? 'bg-rose-100 text-rose-800'
                  : 'bg-violet-100 text-violet-800'
            }`}
          >
            {row.type_label}
          </span>
        ),
      },
      {
        key: 'payment_method_label',
        label: 'طريقة الدفع',
        filterType: 'choice',
        headerClassName: 'whitespace-nowrap',
        cellClassName: 'whitespace-nowrap',
        render: (_, row) => {
          const pm = row.payment_method || 'cash'
          const isTransfer =
            String(pm).startsWith('transfer:') || pm === 'cash_to_bank' || pm === 'bank_to_cash'
          return (
            <span
              className={`inline-flex whitespace-nowrap px-2 py-1 rounded text-xs ${
                isTransfer ? 'bg-violet-100 text-violet-800' : 'bg-indigo-100 text-indigo-800'
              }`}
            >
              {row.payment_method_label}
            </span>
          )
        },
      },
      {
        key: 'amount_value',
        label: 'المبلغ',
        filterType: 'number',
        headerClassName: 'whitespace-nowrap',
        cellClassName: 'whitespace-nowrap',
        render: (v) => <span className="font-semibold">{formatMoney(v)}</span>,
      },
      {
        key: 'payment_status_label',
        label: 'الحالة',
        filterType: 'choice',
        headerClassName: 'whitespace-nowrap',
        cellClassName: 'whitespace-nowrap',
        render: (v, row) => {
          const status = v && v !== '—' ? v : resolveTreasuryPaymentStatus(row, financeRequestLookup)
          if (!status || status === '—') return <span className="text-slate-500">—</span>
          return renderFinancePaymentStatusBadge(status)
        },
      },
      {
        key: 'section_label',
        label: 'القسم',
        filterType: 'choice',
        headerClassName: 'max-w-[8rem]',
        cellClassName: 'max-w-[8rem] truncate',
        render: (v) => <span title={v || ''}>{v}</span>,
      },
      {
        key: 'category_label',
        label: 'البند',
        filterType: 'choice',
        headerClassName: 'max-w-[9rem]',
        cellClassName: 'max-w-[9rem] truncate',
        render: (v) => <span title={v || ''}>{v}</span>,
      },
      {
        key: 'receipt_number_label',
        label: 'رقم الايصال',
        filterType: 'choice',
        headerClassName: 'whitespace-nowrap',
        cellClassName: 'whitespace-nowrap',
        render: (v) => v,
      },
      {
        key: 'user_label',
        label: 'المستخدم',
        filterType: 'choice',
        headerClassName: 'max-w-[7rem]',
        cellClassName: 'max-w-[7rem] truncate',
        render: (v) => <span title={v || ''}>{v}</span>,
      },
      {
        key: 'balance_after',
        label: 'الرصيد بعد',
        filterType: 'number',
        summable: false,
        headerClassName: 'whitespace-nowrap',
        cellClassName: 'whitespace-nowrap',
        render: (v) => <span className="font-semibold text-cyan-300">{formatMoney(v)}</span>,
      },
      {
        key: 'notes_label',
        label: 'ملاحظات',
        filterType: 'choice',
        headerClassName: 'min-w-[10rem] max-w-[14rem]',
        cellClassName: 'min-w-[10rem] max-w-[14rem]',
        render: (v) => {
          const s = String(v || '').trim()
          if (!s || s === '—') return '—'
          return (
            <span className="block truncate" title={s}>
              {s}
            </span>
          )
        },
      },
      {
        key: 'actions',
        label: 'إجراءات',
        filterable: false,
        headerClassName: 'whitespace-nowrap sticky left-0 z-10 bg-slate-800/95',
        cellClassName: 'whitespace-nowrap sticky left-0 z-10 bg-slate-900/95 group-hover:bg-slate-800/30',
        render: (_, row) => (
          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => setTreasuryPrintModal({ open: true, row, paper: 'a4' })}
              className="px-2 py-1 rounded bg-teal-600 hover:bg-teal-500 text-white text-xs"
            >
              طباعة
            </button>
            <button
              type="button"
              onClick={() => openTreasuryEdit(row)}
              className="px-2 py-1 rounded bg-slate-600 hover:bg-slate-500 text-white text-xs"
            >
              تعديل
            </button>
            <button
              type="button"
              onClick={() => handleDeleteTreasury(row)}
              className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-xs"
            >
              حذف
            </button>
          </div>
        ),
      },
    ],
    [financeRequestLookup],
  )

  const treasuryColumnFilteredRows = useMemo(
    () => filterReportRows(treasuryTableRows, 'treasury-movements', treasuryTableColumns, treasuryColumnFilters),
    [treasuryTableRows, treasuryTableColumns, treasuryColumnFilters],
  )

  const treasuryActiveColumnFilterCount = useMemo(
    () => countActiveColumnFilters(treasuryColumnFilters),
    [treasuryColumnFilters],
  )

  const treasuryTransactionsTotalPages = useMemo(
    () => Math.max(1, Math.ceil(treasuryColumnFilteredRows.length / TREASURY_TRANSACTIONS_PAGE_SIZE)),
    [treasuryColumnFilteredRows.length]
  )
  const paginatedTransactionsWithBalance = useMemo(() => {
    const start = (treasuryTransactionsPage - 1) * TREASURY_TRANSACTIONS_PAGE_SIZE
    return treasuryColumnFilteredRows.slice(start, start + TREASURY_TRANSACTIONS_PAGE_SIZE)
  }, [treasuryColumnFilteredRows, treasuryTransactionsPage])

  useEffect(() => {
    setTreasuryTransactionsPage(1)
  }, [
    search,
    sortOrderTreasury,
    treasuryDateFrom,
    treasuryDateTo,
    treasuryPaymentMethodFilter,
    treasuryAmountFrom,
    treasuryAmountTo,
    treasuryCategoryFilter,
    treasurySectionFilter,
    treasuryColumnFilters,
    branchFilter,
  ])

  const filteredRequests = useMemo(() => {
    const cat = SERVICE_CATEGORIES.find((c) => c.key === selectedServiceCategory)
    let list = cat
      ? financeRequests.filter((r) => (cat.modules || []).includes(r.module_key) && (typeof cat.filterFn !== 'function' || cat.filterFn(r)))
      : financeRequests
    list = list.filter((r) => !isFinanceRequestCancelled(r))
    if (financeSearch.trim()) {
      const q = financeSearch.trim().toLowerCase()
      list = list.filter((r) => {
        const a = getFinanceDisplayAmounts(r)
        const hay = [
          r.title, r.customer_name, r.receipt_number, r.request_id, r.id, r.module_key, r.status,
          a.status, r.customer_phone, r.customer_national_id, r.customer_address,
        ].map((x) => String(x || '').toLowerCase()).join(' ')
        return hay.includes(q)
      })
    }
    if (treasuryDateFrom || treasuryDateTo) {
      list = list.filter((r) => {
        const d = localDate(r.updated_at || r.created_at)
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
  }, [financeRequests, selectedServiceCategory, sortOrderRequests, treasuryDateFrom, treasuryDateTo, financeSearch])

  const totalPages = useMemo(() => Math.max(1, Math.ceil(filteredRequests.length / FINANCE_REQUESTS_PAGE_SIZE)), [filteredRequests.length])
  const paginatedFilteredRequests = useMemo(() => {
    const start = (financeRequestsPage - 1) * FINANCE_REQUESTS_PAGE_SIZE
    return filteredRequests.slice(start, start + FINANCE_REQUESTS_PAGE_SIZE).map(enrichFinanceRequestForDisplay)
  }, [filteredRequests, financeRequestsPage])

  useEffect(() => {
    setFinanceRequestsPage(1)
  }, [selectedServiceCategory, sortOrderRequests, treasuryDateFrom, treasuryDateTo])

  const debtors = useMemo(() => {
    const map = new Map()
    filteredRequests.forEach((r) => {
      const { remaining } = getFinanceDisplayAmounts(r)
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

  /** إجماليات مستقطعات يومية: توافيق أوضاع + رسم هندسي (من كل الطلبات المحمّلة) + إدخالات يدوية */
  const dailyWithholdingStats = useMemo(() => {
    const agg = (pred) => {
      let withholding = 0
      let price = 0
      const lines = []
      for (const r of financeRequests) {
        if (!pred(r)) continue
        price += Number(r.price || 0)
        const { amount, reason } = parseFinanceExtraPayload(r)
        if (amount != null && amount > 0) {
          withholding += amount
          lines.push({
            id: r.id,
            module_key: r.module_key,
            request_id: r.request_id,
            title: r.title,
            customer_name: r.customer_name,
            amount,
            reason,
            manual: false,
          })
        }
      }
      return { withholding, price, net: Math.max(0, price - withholding), lines }
    }
    const tawfeeq = agg(isTawfeeqOfficeFinanceRow)
    const eng = agg(isEngineeringDrawingFinanceRow)
    const unc = { withholding: 0, price: 0, lines: [], net: 0 }
    for (const r of financeRequests) {
      if (isTawfeeqOfficeFinanceRow(r) || isEngineeringDrawingFinanceRow(r)) continue
      const { amount, reason } = parseFinanceExtraPayload(r)
      if (amount == null || amount <= 0) continue
      unc.price += Number(r.price || 0)
      unc.withholding += amount
      unc.lines.push({
        id: r.id,
        module_key: r.module_key,
        request_id: r.request_id,
        title: r.title || '(طلب)',
        customer_name: r.customer_name,
        amount,
        reason,
        manual: false,
        uncategorized: true,
      })
    }
    unc.net = Math.max(0, unc.price - unc.withholding)
    for (const m of manualDhEntries) {
      const amt = Math.round(Number(m?.amount || 0) * 100) / 100
      if (!(amt > 0)) continue
      const reason = String(m?.reason || '').trim()
      const bucket = m?.bucket === 'eng' ? 'eng' : 'tawfeeq'
      const line = {
        id: `manual-${m.id}`,
        manual: true,
        manualId: m.id,
        title: 'إدخال يدوي',
        customer_name: bucket === 'tawfeeq' ? 'توافيق أوضاع' : 'تعديل رسم هندسي',
        amount: amt,
        reason,
      }
      if (bucket === 'tawfeeq') {
        tawfeeq.withholding += amt
        tawfeeq.lines.push(line)
        tawfeeq.net = Math.max(0, tawfeeq.price - tawfeeq.withholding)
      } else {
        eng.withholding += amt
        eng.lines.push(line)
        eng.net = Math.max(0, eng.price - eng.withholding)
      }
    }
    const totalWithholding = tawfeeq.withholding + eng.withholding + unc.withholding
    const totalPrice = tawfeeq.price + eng.price + unc.price
    return {
      tawfeeq,
      eng,
      unc,
      totalWithholding,
      totalPrice,
      grandNet: Math.max(0, totalPrice - totalWithholding),
    }
  }, [financeRequests, manualDhEntries])

  const dhWithdrawalsTotal = useMemo(
    () =>
      dhWithdrawals.reduce((s, w) => s + Math.round(Number(w?.amount || 0) * 100) / 100, 0),
    [dhWithdrawals]
  )

  const netWithholdingAfterWithdrawals = Math.max(0, dailyWithholdingStats.totalWithholding - dhWithdrawalsTotal)

  /** داخل تبويب الطلبات عند اختيار تصنيف خدمات مكتبية أو تراخيص */
  const categoryWithholdingBlock = useMemo(() => {
    if (selectedServiceCategory !== 'office_services' && selectedServiceCategory !== 'licenses_legal') return null
    const pred = selectedServiceCategory === 'office_services' ? isTawfeeqOfficeFinanceRow : isEngineeringDrawingFinanceRow
    const label = selectedServiceCategory === 'office_services' ? 'فواتير توفيق أوضاع' : 'تعديل رسم هندسي'
    let withholding = 0
    let price = 0
    for (const r of filteredRequests) {
      if (!pred(r)) continue
      price += Number(r.price || 0)
      const { amount } = parseFinanceExtraPayload(r)
      if (amount != null && amount > 0) withholding += amount
    }
    return { label, price, withholding, net: Math.max(0, price - withholding) }
  }, [filteredRequests, selectedServiceCategory])

  const categoryBreakdown = useMemo(() => {
    if (!selectedServiceCategory) return []
    const map = {}
    filteredRequests.forEach((r) => {
      const key = toArabicTitle(r.title, r.module_key)
      if (!map[key]) map[key] = { title: key, count: 0, total_price: 0, total_paid: 0, total_remaining: 0 }
      const { price, paid, remaining } = getFinanceDisplayAmounts(r)
      map[key].count += 1
      map[key].total_price += price
      map[key].total_paid += paid
      map[key].total_remaining += remaining
    })
    return Object.values(map).sort((a, b) => b.count - a.count)
  }, [filteredRequests, selectedServiceCategory])

  const financeDisplaySummary = useMemo(() => {
    const list = (treasuryDateFrom || treasuryDateTo)
      ? financeRequests.filter((r) => {
          const d = localDate(r.updated_at || r.created_at)
          if (!d) return false
          if (treasuryDateFrom && d < treasuryDateFrom) return false
          if (treasuryDateTo && d > treasuryDateTo) return false
          return true
        })
      : financeRequests
    let total_price = 0
    let total_paid = 0
    let total_remaining = 0
    for (const r of list) {
      const amounts = getFinanceDisplayAmounts(r)
      total_price += amounts.price
      total_paid += amounts.paid
      total_remaining += amounts.remaining
    }
    if (!(treasuryDateFrom || treasuryDateTo)) {
      return { ...financeSummary, total_remaining }
    }
    return {
      ...financeSummary,
      total_requests: list.length,
      total_price,
      total_paid,
      total_remaining,
    }
  }, [treasuryDateFrom, treasuryDateTo, financeSummary, financeRequests])

  const financeFollowUpDisplaySummary = useMemo(() => {
    const list = filteredRequests
    let total_price = 0
    let total_paid = 0
    let total_remaining = 0
    let total_service_expenses = 0
    let total_client_money_remaining_with_us = 0
    for (const r of list) {
      const amounts = getFinanceDisplayAmounts(r)
      total_price += amounts.price
      total_paid += amounts.paid
      total_remaining += amounts.remaining
      total_service_expenses += amounts.service_expenses
      total_client_money_remaining_with_us += getClientMoneyRemainingFromRow(r)
    }
    return {
      ...financeSummary,
      total_requests: list.length,
      total_price,
      total_paid,
      total_remaining,
      total_service_expenses,
      total_client_money_remaining_with_us,
    }
  }, [filteredRequests, financeSummary])

  const categoryTotals = useMemo(() => {
    if (!selectedServiceCategory) return null
    return filteredRequests.reduce((acc, r) => {
      const { price, paid, remaining } = getFinanceDisplayAmounts(r)
      acc.count += 1
      acc.total_price += price
      acc.total_paid += paid
      acc.total_remaining += remaining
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

  const genManualDhId = () =>
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `m-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`

  const handleAddManualWithholding = () => {
    const amount = Math.round(Number(String(manualDhForm.amount || '').replace(/,/g, '')) * 100) / 100
    if (!(amount > 0)) {
      showToast('أدخل مبلغاً صحيحاً أكبر من صفر', 'error')
      return
    }
    persistManualDhEntries([
      ...manualDhEntries,
      {
        id: genManualDhId(),
        amount,
        reason: String(manualDhForm.reason || '').trim(),
        bucket: manualDhForm.bucket === 'eng' ? 'eng' : 'tawfeeq',
      },
    ])
    setManualDhForm((f) => ({ ...f, amount: '', reason: '' }))
    showToast('تمت إضافة السطر اليدوي', 'success')
  }

  const handleRemoveManualWithholding = (id) => {
    persistManualDhEntries(manualDhEntries.filter((x) => x.id !== id))
    showToast('تم حذف السطر اليدوي', 'info')
  }

  const handleRecordDhWithdrawal = () => {
    const amount = Math.round(Number(String(dhWithdrawForm.amount || '').replace(/,/g, '')) * 100) / 100
    if (!(amount > 0)) {
      showToast('أدخل مبلغ سحب صحيحاً أكبر من صفر', 'error')
      return
    }
    const gross = dailyWithholdingStats.totalWithholding
    const cap = Math.max(0, gross - dhWithdrawalsTotal)
    if (amount > cap + 0.001) {
      showToast(`الحد الأقصى للسحب حالياً ${formatMoney(cap)} (إجمالي المستقطعات ناقص السحوبات السابقة)`, 'error')
      return
    }
    const dateStr = (dhWithdrawForm.date || '').trim().slice(0, 10) || todayLocal()
    persistDhWithdrawals([
      ...dhWithdrawals,
      {
        id: genManualDhId(),
        amount,
        reason: String(dhWithdrawForm.reason || '').trim(),
        date: dateStr,
      },
    ])
    setDhWithdrawForm({ amount: '', reason: '', date: todayLocal() })
    setShowDhWithdrawModal(false)
    showToast('تم تسجيل عملية السحب من المستقطعات', 'success')
  }

  const handleRemoveDhWithdrawal = (id) => {
    persistDhWithdrawals(dhWithdrawals.filter((x) => x.id !== id))
    showToast('تم حذف سجل السحب', 'info')
  }

  const handleDeleteFinanceWithholding = async (moduleKey, requestId) => {
    if (!window.confirm('إزالة المستقطعات المسجّلة لهذا الطلب؟ (لا يغيّر سعر الطلب أو المدفوع)')) return
    setLoading(true)
    try {
      const res = await setFinanceRequestDailyWithholding(moduleKey, requestId, null, '')
      if (!res?.success) {
        showToast(res?.error || 'فشل التحديث', 'error')
        return
      }
      showToast('تم حذف المستقطعات من الطلب', 'success')
      await loadFinanceData()
    } finally {
      setLoading(false)
    }
  }

  const handleSaveDhEdit = async (moduleKey, requestId, lineId) => {
    const sid = String(lineId).replace(/[^a-zA-Z0-9_-]/g, '_')
    const amtEl = typeof document !== 'undefined' ? document.getElementById(`dh-amt-${sid}`) : null
    const reasonEl = typeof document !== 'undefined' ? document.getElementById(`dh-reason-${sid}`) : null
    const amount = Math.round(Number(String(amtEl?.value || '').replace(/,/g, '')) * 100) / 100
    const reason = String(reasonEl?.value || '').trim()
    if (!(amount > 0)) {
      showToast('المبلغ يجب أن يكون أكبر من صفر أو احذف السطر', 'error')
      return
    }
    setLoading(true)
    try {
      const res = await setFinanceRequestDailyWithholding(moduleKey, requestId, amount, reason)
      if (!res?.success) {
        showToast(res?.error || 'فشل التحديث', 'error')
        return
      }
      showToast('تم حفظ المستقطعات', 'success')
      setDhEditingKey('')
      await loadFinanceData()
    } finally {
      setLoading(false)
    }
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
    const [reqs, t] = await Promise.all([
      getFinanceRequests(financeSearch, '', '', branchFilter, true),
      getTreasuryTransactions('', branchFilter),
    ])
    setFinanceRequests(applyTreasuryCancelledToFinanceRequests(Array.isArray(reqs) ? reqs : [], Array.isArray(t) ? t : []))
    setFinanceRequestsPage(1)
  }

  const resolveCustodyEmployeeFromForm = () => {
    if (formData.custody_employee_mode === 'list') {
      const selected = custodyProfiles.find((p) => p.optionKey === formData.custody_selected_option_key)
      return {
        employee_name: (selected?.employee_name || '').trim(),
        employee_profile_id: selected?.employee_profile_id || '',
        employee_id: selected?.employee_id || '',
      }
    }
    return {
      employee_name: (formData.custody_employee_name || '').trim(),
      employee_profile_id: '',
      employee_id: '',
    }
  }

  const handleSave = async (e) => {
    e.preventDefault()
    const amount = Number(formData.amount || 0)
    if (!(amount > 0)) {
      showToast('يرجى إدخال مبلغ صحيح أكبر من صفر', 'error')
      return
    }

    const txDate = formData.transaction_date || todayLocal()
    const custodyEmployee = resolveCustodyEmployeeFromForm()

    if (formData.transaction_type === 'custody_issue') {
      if (!custodyEmployee.employee_name) {
        showToast('اختر موظفاً أو أدخل اسمه', 'error')
        return
      }
      const res = await issueEmployeeCustody({
        ...custodyEmployee,
        amount,
        purpose: (formData.custody_purpose || formData.notes || '').trim(),
        movement_date: txDate,
        payment_method: formData.payment_method || 'cash',
        section: CUSTODY_TREASURY_SECTION,
        category: `عهدة موظف — ${custodyEmployee.employee_name}`,
        receipt_number: normalizeReceiptNumber(formData.custody_receipt_number) || undefined,
        notes: (formData.notes || '').trim(),
        branch: branchFilter,
        branchFilter,
      })
      if (!res?.success) {
        showToast(res?.error || 'فشل صرف العهدة', 'error')
        return
      }
      showToast('تم صرف العهدة وتسجيل مصروف الخزنة', 'success')
      if (formData.custody_print_receipt) {
        printCustodyIssueReceipt({
          employeeName: custodyEmployee.employee_name,
          amount,
          purpose: (formData.custody_purpose || '').trim(),
          movementDate: txDate,
          receiptNumber: normalizeReceiptNumber(formData.custody_receipt_number),
          paymentMethodLabel: getPaymentMethodLabel(formData.payment_method, labelMethods),
          category: `عهدة موظف — ${custodyEmployee.employee_name}`,
          createdBy: user?.username || '',
        }, false)
      }
      setFormData((prev) => ({
        ...prev,
        amount: '',
        notes: '',
        custody_purpose: '',
        custody_receipt_number: '',
        custody_employee_name: '',
        custody_selected_option_key: '',
      }))
      await loadData()
      return
    }

    if (formData.transaction_type === 'custody_return') {
      if (!custodyEmployee.employee_name) {
        showToast('اختر موظفاً أو أدخل اسمه', 'error')
        return
      }
      const res = await returnEmployeeCustody({
        ...custodyEmployee,
        amount,
        purpose: (formData.custody_purpose || formData.notes || '').trim(),
        movement_date: txDate,
        notes: (formData.notes || '').trim(),
        branch: branchFilter,
        branchFilter,
      })
      if (!res?.success) {
        showToast(res?.error || 'فشل تسجيل رد العهدة', 'error')
        return
      }
      const remainder = Number(res.remainder ?? res.balance ?? 0)
      const balanceBefore = Number(res.balance_before ?? 0)
      const returnedAmount = Number(res.returned_amount ?? amount)
      showToast('تم تسجيل رد العهدة وخصم المبلغ من عهدة الموظف', 'success')
      setFormData((prev) => ({
        ...prev,
        amount: '',
        notes: '',
        custody_purpose: '',
        custody_employee_name: '',
        custody_selected_option_key: '',
      }))
      await loadData()
      if (remainder > 0.001 && res.account_id) {
        setCustodyReturnRemainder({
          account_id: res.account_id,
          employee_name: custodyEmployee.employee_name,
          balance_before: balanceBefore,
          returned_amount: returnedAmount,
          remainder,
        })
      }
      return
    }

    const expenseFromAmount = formData.transaction_type === 'deposit' ? Number(formData.expense_from_amount || 0) : 0
    if (formData.transaction_type === 'deposit' && (expenseFromAmount < 0 || expenseFromAmount > amount)) {
      showToast('مصروف من المبلغ يجب أن يكون بين 0 والمبلغ المدخل', 'error')
      return
    }
    if (formData.transaction_type === 'transfer') {
      const pm = formData.payment_method || transferDirections[0]?.value
      if (!transferDirections.some((d) => d.value === pm)) {
        showToast('حدد اتجاه النقل', 'error')
        return
      }
    }
    const hasTreasurySection = !!(formData.section || '').trim()
    if (
      (formData.transaction_type === 'deposit' || formData.transaction_type === 'expense') &&
      !formData.category.trim() &&
      !hasTreasurySection
    ) {
      const isDep = formData.transaction_type === 'deposit'
      const n = isDep ? treasuryLineItems.deposit.length : treasuryLineItems.expense.length
      showToast(
        n === 0
          ? `لا توجد بنود ${isDep ? 'إيداع' : 'مصروف'} بعد — اضغط + بجانب البند لإضافة أول بند، أو اختر قسمًا`
          : 'اختر البند من القائمة، أو اختر قسمًا لجعل البند اختياريًا',
        'error',
      )
      return
    }

    const category = formData.category.trim()
    const notes = formData.notes

    const txPayload = (overrides = {}) => ({
      transaction_type: formData.transaction_type,
      amount,
      section: formData.section || '',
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
      section: '',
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
    const pm = (paymentForm.payment_method || treasuryMethods[0]?.value || 'cash').toString().toLowerCase()
    if (!treasuryMethods.some((m) => m.value === pm)) {
      showToast('يرجى اختيار طريقة دفع صحيحة', 'error')
      return
    }
    const res = await addFinancePayment(selectedRequest.module_key, selectedRequest.request_id, {
      amount,
      payment_date: paymentForm.payment_date,
      payment_method: pm,
      method: getPaymentMethodLabel(pm, labelMethods),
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
    const pm = (expenseForm.payment_method || treasuryMethods[0]?.value || 'cash').toString().toLowerCase()
    if (!treasuryMethods.some((m) => m.value === pm)) {
      showToast('يرجى اختيار طريقة المصروف', 'error')
      return
    }
    const res = await addFinanceExpense(selectedRequest.module_key, selectedRequest.request_id, {
      amount,
      expense_item: expenseForm.expense_item.trim(),
      expense_date: expenseForm.expense_date,
      payment_method: pm,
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
    if (!window.confirm(`حذف سداد ${formatMoney(p.amount)}؟`)) return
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

  const handleDeleteFinanceRequest = async () => {
    if (!selectedRequest) return
    const title = toArabicTitle(selectedDetails?.title || selectedRequest.title, selectedRequest.module_key)
    if (!window.confirm(`حذف الطلب «${title}» نهائياً؟\nسيتم حذفه من الماليات ومتابعة الطلبات والصفحة الأصلية.`)) return
    releaseFocus()
    setLoading(true)
    const mk = selectedRequest.module_key
    const rid = selectedRequest.request_id
    try {
      const res = await deleteFinanceRequest(mk, rid)
      if (!res?.success) {
        showToast(res?.error || 'فشل حذف الطلب', 'error')
        return
      }
      setSelectedRequest(null)
      setSelectedDetails(null)
      setRequestTransactions({ payments: [], expenses: [], totals: { total_payments: 0, total_expenses: 0, client_money_remaining_with_us: 0 } })
      setFinanceRequests((prev) => (prev || []).map((r) => {
        if (String(r.module_key) !== String(mk) || String(r.request_id) !== String(rid)) return r
        return { ...r, status: 'cancelled', price: 0, paid_amount: 0, remaining_amount: 0, extra_payload: null }
      }))
      await Promise.all([loadFinanceData(), loadData()])
      window.dispatchEvent(new CustomEvent('tasahel:finance-request-deleted', {
        detail: { module_key: mk, request_id: rid },
      }))
      showToast('تم حذف الطلب', 'success')
    } finally {
      setLoading(false)
      releaseFocus()
    }
  }

  const handleDeleteExpense = async (x) => {
    if (!window.confirm(`حذف مصروف ${formatMoney(x.amount)} - ${x.expense_item || ''}؟`)) return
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

  const executeTreasuryDelete = async (t, purgeScope = 'auto') => {
    releaseFocus()
    const res = await deleteTreasuryTransaction(t.id, { purgeScope })
    if (!res?.success) {
      showToast(res?.error || 'فشل الحذف', 'error')
      releaseFocus()
      return
    }
    showToast('تم حذف الحركة', 'success')
    setTreasuryDeletePrompt(null)
    await Promise.all([loadData(), loadFinanceData()])
    if (t.transaction_type === 'deposit') {
      const [mk, rid] = parseFinanceLinkFromTreasuryNotes(t.notes)
      if (purgeScope === 'full' && mk && rid) {
        setSelectedRequest(null)
        setSelectedDetails(null)
        setRequestTransactions({ payments: [], expenses: [], totals: { total_payments: 0, total_expenses: 0, client_money_remaining_with_us: 0 } })
        setFinanceRequests((prev) => (prev || []).filter((r) => {
          const sameId = String(r.request_id) === String(rid)
          const sameMk = String(r.module_key) === String(mk)
            || (mk === 'pharmacy_license' && r.module_key === 'pharmacy_licenses')
            || (mk === 'pharmacy_licenses' && r.module_key === 'pharmacy_license')
          return !(sameId && sameMk)
        }))
        window.dispatchEvent(new CustomEvent('tasahel:finance-request-deleted', {
          detail: { module_key: mk, request_id: rid },
        }))
      } else if (purgeScope === 'auto' && mk && rid) {
        setSelectedRequest(null)
        setSelectedDetails(null)
        setRequestTransactions({ payments: [], expenses: [], totals: { total_payments: 0, total_expenses: 0, client_money_remaining_with_us: 0 } })
        window.dispatchEvent(new CustomEvent('tasahel:finance-request-deleted', {
          detail: { module_key: mk, request_id: rid },
        }))
      }
    }
    releaseFocus()
  }

  const handleDeleteTreasury = async (t) => {
    if (isSubsequentPartialTreasuryDeposit(t, financeRequestLookup, transactions)) {
      setTreasuryDeletePrompt(t)
      return
    }
    if (!window.confirm(`حذف حركة ${t.transaction_type === 'deposit' ? 'إيداع' : t.transaction_type === 'expense' ? 'مصروف' : 'نقل'} بمبلغ ${formatMoney(t.amount_value ?? t.amount)}؟`)) return
    await executeTreasuryDelete(t, 'auto')
  }

  const openTreasuryEdit = (row) => {
    setEditingTreasury(row)
    setTreasuryEditForm({
      amount: String(row.amount ?? ''),
      category: row.category || '',
      section: row.section || '',
      transaction_date: (row.transaction_date || '').slice(0, 10),
      notes: row.notes || '',
      payment_method: treasuryPaymentMethodValue(row),
    })
  }

  const closeTreasuryEdit = () => {
    setEditingTreasury(null)
    setTreasuryEditForm(null)
  }

  const handleEditTreasury = async (t, payload) => {
    const res = await updateTreasuryTransaction(t.id, payload)
    if (!res?.success) {
      showToast(res?.error || 'فشل التعديل', 'error')
      releaseFocus()
      return
    }
    showToast('تم تعديل الحركة', 'success')
    closeTreasuryEdit()
    await Promise.all([loadData(), loadFinanceData()])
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
    const amountDisplay = formatMoneyDisplay(amt)
    const customerName = String(receiptCustomerName || '').trim()
    const nizairHtml = escReceipt(nizair).replace(/\n/g, '<br/>')
    const logoUrl = resolveReceiptLogoUrl()
    const html = buildReceiptHtmlDocument(thermal, { amountDisplay, dateStr, customerName, nizairHtml, logoUrl })
    if (!printHtmlDocument(html, { title: 'إيصال', delayPrintMs: 120 })) {
      showToast('تعذر فتح معاينة الطباعة', 'error')
    }
  }

  const handlePrintTreasuryMovement = () => {
    const row = treasuryPrintModal.row
    if (!row) return
    const thermal = treasuryPrintModal.paper === 'thermal'
    const pmLabel = getPaymentMethodLabel(row.payment_method || 'cash', labelMethods)
    const html = buildTreasuryMovementHtmlDocument(thermal, row, pmLabel)
    if (!printHtmlDocument(html, { title: 'حركة خزنة', delayPrintMs: 120 })) {
      showToast('تعذر فتح معاينة الطباعة', 'error')
      return
    }
    setTreasuryPrintModal({ open: false, row: null, paper: 'a4' })
  }

  const receiptPreview = useMemo(() => {
    const amt = Number(String(receiptAmount || '').replace(/,/g, '').trim())
    const okAmount = Number.isFinite(amt) && amt > 0
    const amountDisplay = okAmount
      ? formatMoneyDisplay(amt)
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
    const pmLabel = getPaymentMethodLabel(row.payment_method || 'cash', labelMethods)
    return {
      innerHtml: buildTreasuryMovementInnerHtml(thermal, row, pmLabel),
      scopedCss: buildTreasuryMovementPreviewScopedCss(thermal),
      thermal,
    }
  }, [treasuryPrintModal.row, treasuryPrintModal.paper, labelMethods])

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
                onClick={() => navigate('/employee-custody')}
                className="px-4 py-2.5 rounded-xl text-sm font-medium bg-indigo-600/90 hover:bg-indigo-600 text-white shrink-0 border border-indigo-500/50"
                title="متابعة وتسوية عهد الموظفين — الصرف من هنا أو من صفحة العهدة"
              >
                عهد الموظف
              </button>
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
              <button
                type="button"
                onClick={handleClearFinanceRequestsOnly}
                className="px-4 py-2.5 rounded-xl text-sm font-medium bg-rose-700/60 hover:bg-rose-600 text-white shrink-0 border border-rose-500/40"
                title="حذف كل الطلبات المالية فقط بدون التأثير على حركات الخزنة"
              >
                حذف الطلبات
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
            <button
              type="button"
              onClick={openSectionsAccountsModal}
              className="px-4 py-2 rounded-xl font-medium bg-indigo-700/70 hover:bg-indigo-600 text-white"
            >
              حسابات الأقسام
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('employee_closing')}
              className={`px-4 py-2 rounded-xl font-medium ${activeTab === 'employee_closing' ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-300'}`}
            >
              تقفيل الموظفين
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('daily_closing')}
              className={`px-4 py-2 rounded-xl font-medium ${activeTab === 'daily_closing' ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-300'}`}
            >
              تقفيل اليوم
            </button>
          </div>

          {activeTab === 'employee_closing' && (
            <EmployeeClosingTab branchFilter={branchFilter} showToast={showToast} />
          )}

          {activeTab === 'daily_closing' && (
            <DailyClosingTab branchFilter={branchFilter} showToast={showToast} />
          )}

          {activeTab === 'treasury' && (
            <>
          <div className="rounded-xl border-2 border-cyan-500/50 bg-cyan-500/10 p-5 mb-4">
            <p className="text-base font-bold text-cyan-200 mb-1">
              {(treasuryDateFrom || treasuryDateTo) ? 'صافي الحركات في الفترة المحددة' : 'رصيد الخزنة الحالي'}
            </p>
            <p className="text-3xl font-bold text-cyan-100">
              {formatMoney(treasuryDisplaySummary.current_balance)}
            </p>
            {(treasuryDateFrom || treasuryDateTo) && (
              <p className="text-sm text-cyan-300/90 mt-2">
                {`= إيداعات الخزنة (${formatMoney(treasuryDisplaySummary.total_deposits)}) + مدفوعات الطلبات (${formatMoney(treasuryDisplaySummary.payments_in_period)}) - مصروفات الخزنة (${formatMoney(treasuryDisplaySummary.total_expenses)})`}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3 mb-6">
            <div className="rounded-lg border border-emerald-500/30 p-4 bg-emerald-500/10">
              <p className="text-sm text-emerald-300">إجمالي الإيداعات</p>
              <p className="text-2xl font-bold text-emerald-200">{formatMoney(treasuryProfitSummary.deposits)}</p>
            </div>
            <div className="rounded-lg border border-orange-500/30 p-4 bg-orange-500/10">
              <p className="text-sm text-orange-300">إجمالي مصروفات الخدمات{(treasuryDateFrom || treasuryDateTo) && <span className="text-orange-400/80 text-xs mr-1">(كلي)</span>}</p>
              <p className="text-2xl font-bold text-orange-200">{formatMoney(treasuryProfitSummary.serviceExpenses)}</p>
            </div>
            <div className="rounded-lg border border-teal-500/30 p-4 bg-teal-500/10">
              <p className="text-sm text-teal-300">إجمالي الإيداعات بعد خصم مصاريف الخدمات</p>
              <p className="text-2xl font-bold text-teal-200">{formatMoney(treasuryProfitSummary.depositsAfterService)}</p>
            </div>
            <div className="rounded-lg border border-rose-500/30 p-4 bg-rose-500/10">
              <p className="text-sm text-rose-300">إجمالي المصروفات</p>
              <p className="text-2xl font-bold text-rose-200">{formatMoney(treasuryProfitSummary.treasuryExpenses)}</p>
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
                <p className="text-xl font-bold text-violet-200">{formatMoney(treasuryDisplaySummary.payments_in_period)}</p>
              </div>
              <div className="rounded-lg border border-rose-500/30 p-4 bg-rose-500/10">
                <p className="text-sm text-rose-300">مصروفات الطلبات (من فلوس الطلبات) في الفترة</p>
                <p className="text-xl font-bold text-rose-200">{formatMoney(treasuryDisplaySummary.request_expenses_in_period)}</p>
              </div>
            </div>
          )}
          <PaymentAccounts accounts={accounts} canManage={isAdminUser} onChanged={loadAccounts} showToast={showToast} />
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
            <div className="rounded-lg border border-amber-500/30 p-4 bg-amber-500/10">
              <p className="text-sm text-amber-300">إجمالي الكاش</p>
              <p className="text-xl font-bold text-amber-200">{formatMoney(summary.total_cash)}</p>
            </div>
            <div className="rounded-lg border border-indigo-500/30 p-4 bg-indigo-500/10">
              <p className="text-sm text-indigo-300">إجمالي الحساب البنكي</p>
              <p className="text-xl font-bold text-indigo-200">{formatMoney(summary.total_bank)}</p>
            </div>
            <AccountCards accounts={accounts} />
            <div className="rounded-lg border border-cyan-500/30 p-4 bg-cyan-500/10">
              <p className="text-sm text-cyan-300">صافي الربح</p>
              <p className="text-xl font-bold text-cyan-200">{formatMoney(treasuryProfitSummary.netProfit)}</p>
              <p className="text-xs text-cyan-400/80 mt-1">= إيداعات بعد خصم مصاريف الخدمات − إجمالي المصروفات</p>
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
                          <span className="text-emerald-400 font-semibold">+{formatMoney(req.amount)}</span>
                          <span className="text-slate-400 text-sm mr-2">— {req.category || '-'}</span>
                          <span className="text-slate-500 text-xs">({getPaymentMethodLabel(req.payment_method || 'cash', labelMethods)})</span>
                          {req.notes && <span className="text-slate-500 text-xs mr-1">— {renderNotesWithServiceCountHighlight(req.notes)}</span>}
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
                      <span className="font-semibold text-white">{formatMoney(req.amount)}</span>
                      <span className="text-slate-400 text-sm mr-2">— {req.category || '-'}</span>
                      <span className="text-slate-500 text-xs">({getPaymentMethodLabel(req.payment_method || 'cash', labelMethods)})</span>
                      {req.notes && <span className="text-slate-500 text-xs mr-1">— {renderNotesWithServiceCountHighlight(req.notes)}</span>}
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
                  <span className="text-white font-semibold">{formatMoney(rejectTreasuryModal.req?.amount)}</span>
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

          {treasuryAddLineModal.open && (
            <div
              role="dialog"
              aria-modal="true"
              className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/60 p-4"
              onClick={() => setTreasuryAddLineModal({ open: false, label: '', kind: 'deposit' })}
            >
              <div
                className="bg-slate-800 border border-emerald-500/40 rounded-2xl p-6 max-w-md w-full shadow-xl"
                onClick={(e) => e.stopPropagation()}
              >
                <h3 className="text-lg font-bold text-white mb-1">
                  إضافة بند {treasuryAddLineModal.kind === 'expense' ? 'مصروف' : 'إيداع'}
                </h3>
                <p className="text-slate-400 text-sm mb-4">
                  يُحفظ البند لهذا الفرع ويظهر في القائمة وفلتر حركات الخزنة.
                </p>
                <input
                  autoFocus
                  value={treasuryAddLineModal.label}
                  onChange={(e) => setTreasuryAddLineModal((m) => ({ ...m, label: e.target.value }))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      const res = addTreasuryLineItem(branchFilter, treasuryAddLineModal.kind, treasuryAddLineModal.label, treasuryLineItems)
                      if (!res.ok) {
                        showToast(res.error, 'error')
                        return
                      }
                      setTreasuryLineItems(res.data)
                      setFormData((p) => ({ ...p, category: res.label }))
                      setTreasuryAddLineModal({ open: false, label: '', kind: 'deposit' })
                      showToast('تمت إضافة البند', 'success')
                    }
                  }}
                  placeholder="اسم البند"
                  className="w-full px-3 py-2 rounded-xl bg-slate-700/50 border border-slate-600 text-white mb-4"
                />
                <div className="flex gap-2 justify-end">
                  <button
                    type="button"
                    onClick={() => setTreasuryAddLineModal({ open: false, label: '', kind: 'deposit' })}
                    className="px-4 py-2 rounded-xl bg-slate-600 text-white text-sm"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const res = addTreasuryLineItem(
                        branchFilter,
                        treasuryAddLineModal.kind,
                        treasuryAddLineModal.label,
                        treasuryLineItems,
                      )
                      if (!res.ok) {
                        showToast(res.error, 'error')
                        return
                      }
                      setTreasuryLineItems(res.data)
                      setFormData((p) => ({ ...p, category: res.label }))
                      setTreasuryAddLineModal({ open: false, label: '', kind: 'deposit' })
                      showToast('تمت إضافة البند', 'success')
                    }}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium"
                  >
                    إضافة
                  </button>
                </div>
              </div>
            </div>
          )}

          {financeSectionAddModal.open && (
            <div
              role="dialog"
              aria-modal="true"
              className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/60 p-4"
              onClick={() => setFinanceSectionAddModal({ open: false, label: '' })}
            >
              <div
                className="bg-slate-800 border border-indigo-500/40 rounded-2xl p-6 max-w-md w-full shadow-xl"
                onClick={(e) => e.stopPropagation()}
              >
                <h3 className="text-lg font-bold text-white mb-1">إضافة قسم جديد</h3>
                <p className="text-slate-400 text-sm mb-4">
                  يُحفظ القسم في هذا الجهاز ويظهر في قائمة «القسم» وفلتر تقرير الخزنة.
                </p>
                <input
                  autoFocus
                  value={financeSectionAddModal.label}
                  onChange={(e) => setFinanceSectionAddModal((m) => ({ ...m, label: e.target.value }))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      const res = addFinanceSection(financeSectionAddModal.label, financeSections)
                      if (!res.ok) {
                        showToast(res.error, 'error')
                        return
                      }
                      setFinanceSections(res.sections)
                      setFormData((p) => ({ ...p, section: res.label }))
                      setFinanceSectionAddModal({ open: false, label: '' })
                      showToast('تمت إضافة القسم', 'success')
                    }
                  }}
                  placeholder="اسم القسم"
                  className="w-full px-3 py-2 rounded-xl bg-slate-700/50 border border-slate-600 text-white mb-4"
                />
                <div className="flex gap-2 justify-end">
                  <button
                    type="button"
                    onClick={() => setFinanceSectionAddModal({ open: false, label: '' })}
                    className="px-4 py-2 rounded-xl bg-slate-600 text-white text-sm"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const res = addFinanceSection(financeSectionAddModal.label, financeSections)
                      if (!res.ok) {
                        showToast(res.error, 'error')
                        return
                      }
                      setFinanceSections(res.sections)
                      setFormData((p) => ({ ...p, section: res.label }))
                      setFinanceSectionAddModal({ open: false, label: '' })
                      showToast('تمت إضافة القسم', 'success')
                    }}
                    className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium"
                  >
                    إضافة
                  </button>
                </div>
              </div>
            </div>
          )}

          {financeSectionDeleteModal.open && isAdminUser && (
            <div
              role="dialog"
              aria-modal="true"
              className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/60 p-4"
              onClick={() => setFinanceSectionDeleteModal({ open: false, sectionToDelete: '' })}
            >
              <div
                className="bg-slate-800 border border-rose-500/40 rounded-2xl p-6 max-w-md w-full shadow-xl"
                onClick={(e) => e.stopPropagation()}
              >
                <h3 className="text-lg font-bold text-white mb-1">حذف قسم من القائمة</h3>
                <p className="text-slate-400 text-sm mb-4">
                  للمسؤولين فقط. يُزال الاسم من القائمة فقط؛ حركات الخزنة المسجّلة بهذا القسم تبقى كما هي.
                </p>
                <select
                  value={financeSectionDeleteModal.sectionToDelete}
                  onChange={(e) => setFinanceSectionDeleteModal((m) => ({ ...m, sectionToDelete: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl bg-slate-700/50 border border-slate-600 text-white mb-4"
                >
                  <option value="">— اختر قسمًا للحذف —</option>
                  {financeSections.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
                <div className="flex gap-2 justify-end">
                  <button
                    type="button"
                    onClick={() => setFinanceSectionDeleteModal({ open: false, sectionToDelete: '' })}
                    className="px-4 py-2 rounded-xl bg-slate-600 text-white text-sm"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const del = (financeSectionDeleteModal.sectionToDelete || '').trim()
                      if (!del) {
                        showToast('اختر قسمًا للحذف', 'error')
                        return
                      }
                      if (!window.confirm(`حذف «${del}» من قائمة الأقسام؟`)) return
                      const res = removeFinanceSection(del, financeSections)
                      if (!res.ok) {
                        showToast(res.error, 'error')
                        return
                      }
                      setFinanceSections(res.sections)
                      if ((formData.section || '').trim() === del) setFormData((p) => ({ ...p, section: '' }))
                      if ((treasurySectionFilter || '').trim() === del) setTreasurySectionFilter('')
                      if ((sectionsAccountsFilter.section || '').trim() === del) {
                        setSectionsAccountsFilter((p) => ({ ...p, section: 'الكل' }))
                      }
                      setFinanceSectionDeleteModal({ open: false, sectionToDelete: '' })
                      showToast('تم حذف القسم من القائمة', 'success')
                    }}
                    className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-medium"
                  >
                    حذف
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 min-w-0">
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
                    category: v === prev.transaction_type ? prev.category : '',
                    payment_method: v === 'transfer'
                      ? (transferDirections[0]?.value || prev.payment_method)
                      : ((['deposit', 'expense'].includes(v) ? treasuryMethods : selectablePaymentMethods).some((m) => m.value === prev.payment_method) ? prev.payment_method : (selectablePaymentMethods[0]?.value || 'cash')),
                  }))
                }}
                  className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2"
                >
                  <option value="deposit">إيداع (إضافة فلوس)</option>
                  <option value="expense">مصروف (سحب فلوس)</option>
                  <option value="transfer">نقل (من كاش لحساب بنكي أو العكس)</option>
                  <option value="custody_issue">صرف عهدة (خصم من الخزنة)</option>
                  <option value="custody_return">رد عهدة (تسجيل مشتريات الموظف)</option>
                </select>
                {isCustodyTreasuryType(formData.transaction_type) && (
                  <CustodyEmployeeFields
                    employeeMode={formData.custody_employee_mode}
                    onEmployeeModeChange={(mode) => setFormData((prev) => ({ ...prev, custody_employee_mode: mode }))}
                    selectedOptionKey={formData.custody_selected_option_key}
                    onSelectedOptionKeyChange={(key) => setFormData((prev) => ({ ...prev, custody_selected_option_key: key }))}
                    employeeName={formData.custody_employee_name}
                    onEmployeeNameChange={(name) => setFormData((prev) => ({ ...prev, custody_employee_name: name }))}
                    purpose={formData.custody_purpose}
                    onPurposeChange={(purpose) => setFormData((prev) => ({ ...prev, custody_purpose: purpose }))}
                    purposeLabel={formData.transaction_type === 'custody_return' ? 'ماذا جاب / البيان' : 'طلع ليه / الغرض'}
                    purposePlaceholder={formData.transaction_type === 'custody_return' ? 'مثال: أدوات مكتب — فاتورة ٣٠٠ ج' : 'مثال: شراء مستلزمات مكتب'}
                    receiptNumber={formData.custody_receipt_number}
                    onReceiptNumberChange={(v) => setFormData((prev) => ({ ...prev, custody_receipt_number: v }))}
                    showReceipt={formData.transaction_type === 'custody_issue'}
                  />
                )}
                {!isCustodyTreasuryType(formData.transaction_type) && (
                <div className="space-y-1">
                  <label className="block text-xs text-slate-400">القسم (اختياري)</label>
                  <div className="flex flex-wrap gap-2 items-stretch">
                    <select
                      value={formData.section || ''}
                      onChange={(e) => setFormData((prev) => ({ ...prev, section: e.target.value }))}
                      className="flex-1 min-w-[10rem] border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2"
                    >
                      <option value="">— بدون قسم —</option>
                      {financeSections.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      title="إضافة قسم للقائمة"
                      onClick={() => setFinanceSectionAddModal({ open: true, label: '' })}
                      className="shrink-0 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium whitespace-nowrap"
                    >
                      + قسم
                    </button>
                    {isAdminUser ? (
                      <button
                        type="button"
                        title="حذف قسم من القائمة (الأدمن فقط)"
                        onClick={() => setFinanceSectionDeleteModal({ open: true, sectionToDelete: '' })}
                        className="shrink-0 px-3 rounded-lg bg-rose-700/90 hover:bg-rose-600 text-white text-sm font-medium whitespace-nowrap"
                      >
                        حذف قسم
                      </button>
                    ) : null}
                  </div>
                </div>
                )}

                {formData.transaction_type === 'transfer' ? (
                  <div className="flex gap-3 flex-wrap">
                    <span className="text-slate-300 text-sm">النقل:</span>
                    {transferDirections.map((dir) => (
                      <label key={dir.value} className="flex items-center gap-2 cursor-pointer text-slate-200 text-sm whitespace-nowrap">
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
                ) : formData.transaction_type !== 'custody_return' ? (
                <div className="flex flex-wrap gap-x-4 gap-y-2">
                  <span className="text-slate-300 text-sm">طريقة الدفع:</span>
                  {(['deposit', 'expense'].includes(formData.transaction_type) ? treasuryMethods : selectablePaymentMethods).map((method) => (
                    <label key={method.value} className="flex items-center gap-2 cursor-pointer text-slate-200 text-sm whitespace-nowrap">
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
                ) : null}

                {formData.transaction_type === 'custody_issue' && (
                  <p className="text-[11px] text-indigo-200/80">
                    يُخصم من الخزنة فوراً تحت قسم «{CUSTODY_TREASURY_SECTION}» ويُضاف المبلغ على رصيد عهدة الموظف.
                  </p>
                )}
                {formData.transaction_type === 'custody_return' && (
                  <p className="text-[11px] text-indigo-200/80">
                    لا تُنشئ حركة خزنة — يُسجّل فقط في عهدة الموظف (مشتريات/فواتير).
                  </p>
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
                    {!isCustodyTreasuryType(formData.transaction_type) && (
                    <div className="space-y-1">
                      <label className="block text-xs text-slate-400">البند</label>
                      <div className="flex gap-2 items-stretch">
                        <select
                          value={formData.category}
                          onChange={(e) => setFormData((prev) => ({ ...prev, category: e.target.value }))}
                          className="flex-1 min-w-0 border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2"
                        >
                          <option value="">
                            {formData.transaction_type === 'expense' ? '— اختر بند المصروف —' : '— اختر بند الإيداع —'}
                          </option>
                          {(formData.transaction_type === 'deposit'
                            ? treasuryLineItems.deposit
                            : treasuryLineItems.expense
                          ).map((x) => (
                            <option key={x.id} value={x.label}>
                              {x.label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          title="إضافة بند جديد"
                          onClick={() => {
                            if (formData.transaction_type !== 'deposit' && formData.transaction_type !== 'expense') return
                            setTreasuryAddLineModal({ open: true, label: '', kind: formData.transaction_type })
                          }}
                          className="shrink-0 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-lg leading-none"
                        >
                          +
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        البنود تُحفظ لكل فرع؛ تظهر تلقائياً في فلتر «البند» بالتقرير عند الإضافة.
                        {(formData.section || '').trim() ? ' عند اختيار قسم أعلاه، البند اختياري.' : ''}
                      </p>
                    </div>
                    )}
                  </>
                )}

                {formData.transaction_type === 'custody_issue' && (
                  <label className="flex items-center gap-2 text-xs text-slate-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formData.custody_print_receipt}
                      onChange={(e) => setFormData((prev) => ({ ...prev, custody_print_receipt: e.target.checked }))}
                      className="rounded border-slate-600"
                    />
                    طباعة إيصال للموظف بعد الصرف
                  </label>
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
                  {formData.transaction_type === 'custody_issue'
                    ? 'صرف العهدة'
                    : formData.transaction_type === 'custody_return'
                      ? 'تسجيل رد العهدة'
                      : 'حفظ الحركة'}
                </button>
              </form>
            </div>

            <div className="lg:col-span-3 rounded-lg border border-white/10 bg-slate-900/30 p-4 relative min-w-0">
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
                  placeholder="بحث (نوع الحركة، القسم، البند، اسم الموظف، التاريخ، الملاحظات، المبلغ...)"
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
                <span className="text-slate-300 text-sm mr-2">القسم:</span>
                <select
                  value={treasurySectionFilter}
                  onChange={(e) => setTreasurySectionFilter(e.target.value)}
                  className="min-w-[10rem] max-w-[14rem] border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm"
                >
                  <option value="">كل الأقسام</option>
                  {financeSections.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
                <span className="text-slate-300 text-sm mr-2">البند:</span>
                <select
                  value={treasuryCategoryFilter}
                  onChange={(e) => setTreasuryCategoryFilter(e.target.value)}
                  className="min-w-[10rem] max-w-[14rem] border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm"
                >
                  <option value="">كل البنود</option>
                  {treasuryCategoryFilterOptions.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
                {(treasuryDateFrom ||
                  treasuryDateTo ||
                  treasuryAmountFrom !== '' ||
                  treasuryAmountTo !== '' ||
                  treasuryCategoryFilter ||
                  treasurySectionFilter) && (
                  <button
                    type="button"
                    onClick={() => {
                      setTreasuryDateFrom('')
                      setTreasuryDateTo('')
                      setTreasuryAmountFrom('')
                      setTreasuryAmountTo('')
                      setTreasuryCategoryFilter('')
                      setTreasurySectionFilter('')
                    }}
                    className="px-3 py-2 rounded-lg text-sm bg-slate-700 hover:bg-slate-600 text-white"
                  >
                    مسح فلاتر التقرير
                  </button>
                )}
                {treasuryActiveColumnFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setTreasuryColumnFilters({})}
                    className="px-3 py-2 rounded-lg text-sm bg-cyan-700/80 hover:bg-cyan-600 text-white"
                  >
                    مسح فلاتر الأعمدة ({treasuryActiveColumnFilterCount})
                  </button>
                )}
              </div>

              <FilterableReportTable
                tableId="treasury-movements"
                columns={treasuryTableColumns}
                data={paginatedTransactionsWithBalance}
                filterSourceData={treasuryTableRows}
                preFiltered
                columnFilters={treasuryColumnFilters}
                onColumnFilterChange={handleTreasuryColumnFilterChange}
                getRowTitle={(row) => {
                  const txType = row.transaction_type === 'deposit' ? 'إيداع' : row.transaction_type === 'expense' ? 'مصروف' : 'نقل'
                  const pm = row.payment_method || 'cash'
                  const pmLabel = getPaymentMethodLabel(pm, labelMethods)
                  return [
                    `التاريخ: ${row.transaction_date || '-'}`,
                    `النوع: ${txType}`,
                    `طريقة الدفع / النقل: ${pmLabel}`,
                    `المبلغ: ${formatMoney(row.amount)}`,
                    `الحالة: ${row.payment_status || resolveTreasuryPaymentStatus(row, financeRequestLookup) || '—'}`,
                    `القسم: ${row.section || '-'}`,
                    `البند: ${row.category || '-'}`,
                    `رقم الايصال: ${row.receipt_number || '—'}`,
                    `المستخدم: ${row.created_by_username || '-'}`,
                    `الرصيد بعد الحركة: ${formatMoney(row.balance_after)}`,
                    `ملاحظات: ${row.notes || '-'}`,
                  ].join('\n')
                }}
                emptyMessage={
                  treasuryTableRows.length > 0
                    ? 'لا نتائج مطابقة لفلاتر الأعمدة'
                    : 'لا توجد حركات خزنة حتى الآن'
                }
              />
              {treasuryColumnFilteredRows.length > 0 && (
                <div className="mt-3 flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-slate-400 text-sm">
                    صفحة {treasuryTransactionsPage} من {treasuryTransactionsTotalPages} — عرض {paginatedTransactionsWithBalance.length} من {treasuryColumnFilteredRows.length} حركة
                    {treasuryColumnFilteredRows.length !== transactionsWithBalance.length && (
                      <span className="text-cyan-300/80 mr-1"> (من إجمالي {transactionsWithBalance.length})</span>
                    )}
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
                  {categoryWithholdingBlock && (
                    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 mb-4">
                      <p className="text-amber-100 font-bold text-sm mb-1">{categoryWithholdingBlock.label} — مستقطعات يومية</p>
                      <p className="text-xs text-slate-400 mb-3">لا تُسجَّل كحركة خزنة؛ تُخصم من إجمالي السعر لهذا البند فقط.</p>
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
                        <div>
                          <span className="text-slate-400 block text-xs">إجمالي سعر الطلبات (هذا البند)</span>
                          <span className="text-white font-semibold">{formatMoney(categoryWithholdingBlock.price)}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-xs">مستقطعات يومية</span>
                          <span className="text-amber-200 font-semibold">{formatMoney(categoryWithholdingBlock.withholding)}</span>
                        </div>
                        <div className="md:col-span-2">
                          <span className="text-slate-400 block text-xs">الصافي بعد خصم المستقطعات</span>
                          <span className="text-cyan-200 font-bold text-lg">{formatMoney(categoryWithholdingBlock.net)}</span>
                        </div>
                      </div>
                    </div>
                  )}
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
                    <p className="text-2xl font-bold text-indigo-200">{Number(financeFollowUpDisplaySummary.total_requests || 0)}</p>
                  </div>
                  <div className="rounded-lg border border-blue-500/30 p-4 bg-blue-500/10">
                    <p className="text-sm text-blue-300">إجمالي السعر</p>
                    <p className="text-2xl font-bold text-blue-200">{formatMoney(financeFollowUpDisplaySummary.total_price)}</p>
                  </div>
                  <div className="rounded-lg border border-emerald-500/30 p-4 bg-emerald-500/10">
                    <p className="text-sm text-emerald-300">إجمالي المدفوع</p>
                    <p className="text-2xl font-bold text-emerald-200">{formatMoney(financeFollowUpDisplaySummary.total_paid)}</p>
                  </div>
                  <div className="rounded-lg border border-amber-500/30 p-4 bg-amber-500/10">
                    <p className="text-sm text-amber-300">إجمالي المتبقي</p>
                    <p className="text-2xl font-bold text-amber-200">{formatMoney(financeFollowUpDisplaySummary.total_remaining)}</p>
                  </div>
                  <div className="rounded-lg border border-rose-500/30 p-4 bg-rose-500/10">
                    <p className="text-sm text-rose-300">إجمالي مصاريف الخدمة</p>
                    <p className="text-2xl font-bold text-rose-200">{formatMoney(financeFollowUpDisplaySummary.total_service_expenses)}</p>
                  </div>
                  <div className="rounded-lg border border-cyan-500/30 p-4 bg-cyan-500/10">
                    <p className="text-sm text-cyan-300">إجمالي المتبقي معايا من فلوس العملاء</p>
                    <p className="text-xs text-cyan-400/80 mt-1">= المدفوع المعتمد − مصاريف الخدمة</p>
                    <p className="text-2xl font-bold text-cyan-200">{formatMoney(financeFollowUpDisplaySummary.total_client_money_remaining_with_us)}</p>
                  </div>
                </div>
              )}

              {!selectedServiceCategory && (
                <button
                  type="button"
                  onClick={() => setShowDailyWithholdingModal(true)}
                  className="w-full rounded-lg border border-amber-500/35 bg-gradient-to-br from-amber-500/10 to-slate-900/40 p-4 mb-6 text-right hover:border-amber-400/50 transition-colors"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-amber-100 font-bold">مستقطعات يومية (توافيق أوضاع + رسم هندسي)</h3>
                      <p className="text-xs text-slate-400 mt-1">المبلغ المخصوم من صافي الخزنة يظهر هنا؛ اضغط للتفصيل أو تعديل السطور.</p>
                    </div>
                    <div className="text-left min-w-[160px] space-y-1">
                      <p className="text-xs text-slate-400">إجمالي المستقطعات المسجّلة</p>
                      <p className="text-2xl font-bold text-amber-100">{formatMoney(dailyWithholdingStats.totalWithholding)}</p>
                      {dhWithdrawalsTotal > 0 && (
                        <p className="text-xs text-rose-300/90">سحوبات: −{formatMoney(dhWithdrawalsTotal)}</p>
                      )}
                      <p className="text-xs text-cyan-200/90">المتبقي بعد السحوبات: {formatMoney(netWithholdingAfterWithdrawals)}</p>
                    </div>
                  </div>
                </button>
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
                      placeholder="بحث (العميل، رقم الايصال، الخدمة، العنوان، رقم الطلب، الحالة...)"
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
                  <div className="max-h-[520px] overflow-auto">
                    <table className="w-full text-sm text-slate-200">
                      <thead>
                        <tr className="border-b border-slate-700 text-slate-400">
                          <th className="text-right p-2">الطلب</th>
                          <th className="text-right p-2">العميل</th>
                          <th className="text-right p-2 whitespace-nowrap">رقم الإيصال</th>
                          <th className="text-right p-2 whitespace-nowrap">السعر</th>
                          <th className="text-right p-2 whitespace-nowrap">مصاريف الخدمة</th>
                          <th className="text-right p-2 whitespace-nowrap">الصافي</th>
                          <th className="text-right p-2 whitespace-nowrap">المدفوع</th>
                          <th className="text-right p-2 whitespace-nowrap">المتبقي</th>
                          <th className="text-right p-2 whitespace-nowrap">الحالة</th>
                        </tr>
                      </thead>
                      <tbody>
                        {paginatedFilteredRequests.map((r) => {
                          const status = r.payment_status || resolveFinanceRequestPaymentStatus(r)
                          const cancelled = status === 'ملغي'
                          const gross = cancelled ? 0 : Number(r.display_gross ?? r.display_price ?? 0)
                          const serviceExp = cancelled ? 0 : Number(r.display_service_expenses ?? 0)
                          const net = cancelled ? 0 : Number(r.display_net ?? 0)
                          const paid = cancelled ? 0 : Number(r.display_paid ?? 0)
                          const remaining = cancelled ? 0 : Number(r.display_remaining ?? 0)
                          const isOffice = (r.module_key || '') === 'office_service'
                          return (
                            <tr
                              key={r.id}
                              onClick={() => openRequestDetails(r)}
                              className={`border-b border-slate-800 cursor-pointer hover:bg-slate-700/30 ${selectedRequest?.id === r.id ? 'bg-cyan-500/10' : ''} ${cancelled ? 'opacity-80' : ''}`}
                            >
                              <td className="p-2 text-white font-medium">
                                {toArabicTitle(r.title, r.module_key)}
                                {renderOfficeServiceCountBadge(getOfficeServiceCountFromRow(r))}
                              </td>
                              <td className="p-2 text-slate-400">{r.customer_name || '—'}</td>
                              <td className="p-2 text-slate-500 whitespace-nowrap">{r.receipt_number || '—'}</td>
                              <td className="p-2 whitespace-nowrap">{formatMoney(gross)}</td>
                              <td className="p-2 whitespace-nowrap text-slate-300">
                                {isOffice || serviceExp > 0 ? formatMoney(serviceExp) : '—'}
                              </td>
                              <td className="p-2 whitespace-nowrap">{formatMoney(net)}</td>
                              <td className="p-2 whitespace-nowrap">{formatMoney(paid)}</td>
                              <td className="p-2 whitespace-nowrap">{formatMoney(remaining)}</td>
                              <td className="p-2 whitespace-nowrap">
                                {renderFinancePaymentStatusBadge(status)}
                              </td>
                            </tr>
                          )
                        })}
                        {!loading && filteredRequests.length === 0 && (
                          <tr><td colSpan={9} className="p-8 text-center text-slate-500">لا توجد طلبات مالية مرتبطة بعد</td></tr>
                        )}
                      </tbody>
                    </table>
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
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <h2 className="font-bold text-lg text-white">تفاصيل الطلب المالي</h2>
                    {selectedRequest ? (
                      <button
                        type="button"
                        onClick={handleDeleteFinanceRequest}
                        className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-medium"
                      >
                        حذف الطلب
                      </button>
                    ) : null}
                  </div>
                  {!selectedRequest ? (
                    <p className="text-slate-500">اختر طلبًا من القائمة لعرض التفاصيل وإضافة السداد/المصروفات.</p>
                  ) : (
                    <div className="space-y-4">
                      <div className="rounded-lg bg-slate-800/50 p-3 border border-slate-700">
                        <p className="text-white font-semibold">
                          {toArabicTitle(selectedDetails?.title || selectedRequest.title, selectedRequest.module_key)}
                          {renderOfficeServiceCountBadge(getOfficeServiceCountFromRow({ ...(selectedRequest || {}), ...(selectedDetails || {}) }))}
                        </p>
                        <p className="text-slate-400 text-sm">العميل: {selectedDetails?.customer_name || '-'}</p>
                        <p className="text-slate-400 text-sm">رقم الايصال: {selectedDetails?.receipt_number || selectedRequest?.receipt_number || '—'}</p>
                        <p className="text-slate-300 text-sm flex flex-wrap items-center gap-2">
                          {(() => {
                            const merged = { ...(selectedRequest || {}), ...(selectedDetails || {}) }
                            const a = getFinanceDisplayAmounts(merged)
                            const mk = String(merged.module_key || '').trim()
                            const showServiceBreakdown = mk === 'office_service' || isPharmacyLikeFinanceModule(mk)
                            return (
                              <>
                                <span>
                                  السعر: {formatMoney(a.gross)}
                                  {showServiceBreakdown ? ` | مصاريف الخدمة: ${formatMoney(a.service_expenses)} | الصافي: ${formatMoney(a.net)}` : ''}
                                  {' '}| المدفوع: {formatMoney(a.paid)} | المتبقي: {formatMoney(a.remaining)}
                                </span>
                                <span className="inline-flex items-center gap-1">الحالة: {renderFinancePaymentStatusBadge(a.status)}</span>
                              </>
                            )
                          })()}
                        </p>
                        <p className="text-cyan-300 text-sm mt-1">
                          إجمالي المتبقي معايا من فلوس تكلفة الخدمة للعميل (المدفوع − مصاريف الخدمة):{' '}
                          {formatMoney(getRequestClientMoneyRemaining(
                            { ...(selectedRequest || {}), ...(selectedDetails || {}) },
                            requestTransactions,
                          ))}
                        </p>
                        {(() => {
                          const merged = { ...(selectedRequest || {}), ...(selectedDetails || {}) }
                          const mk = String(merged.module_key || '').trim()
                          if (mk !== 'office_service' && !isPharmacyLikeFinanceModule(mk)) return null
                          const serviceExp = getOfficeServiceExpenseBudgetMerged(selectedDetails, selectedRequest)
                          const clientRem = getRequestClientMoneyRemaining(merged, requestTransactions)
                          return (
                            <p className="text-slate-400 text-xs mt-1">
                              مصاريف الخدمة على الطلب: {formatMoney(serviceExp)} — المتبقي معايا من مدفوع العميل: {formatMoney(clientRem)}
                            </p>
                          )
                        })()}
                        {(() => {
                          const merged = { ...(selectedRequest || {}), ...(selectedDetails || {}) }
                          const { amount, reason } = parseFinanceExtraPayload(merged)
                          if (amount == null) return null
                          return (
                            <div className="mt-2 space-y-1">
                              <p className="text-amber-200/90 text-sm">مستقطعات يومية: {formatMoney(amount)} <span className="text-slate-500 text-xs">(لا تُحسب في الخزنة)</span></p>
                              {reason ? <p className="text-slate-400 text-xs">السبب: {reason}</p> : null}
                            </div>
                          )
                        })()}
                      </div>

                      {isFinanceRequestCancelled({ ...(selectedRequest || {}), ...(selectedDetails || {}) }) ? (
                        <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-200 text-sm p-3">
                          هذا الطلب ملغي — المبالغ صفر ولا يمكن إضافة سداد أو مصروف.
                        </p>
                      ) : (
                      <>
                      <form onSubmit={handleAddPayment} className="space-y-2 border border-emerald-500/20 bg-emerald-500/5 rounded-lg p-3">
                        <p className="text-emerald-300 font-medium">إضافة سداد جديد</p>
                        <div className="grid grid-cols-2 gap-2">
                          <input type="number" min="0" step="1" value={paymentForm.amount} onChange={(e) => setPaymentForm((p) => ({ ...p, amount: e.target.value }))} placeholder="المبلغ" className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2" />
                          <input type="date" value={paymentForm.payment_date} onChange={(e) => setPaymentForm((p) => ({ ...p, payment_date: e.target.value }))} className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2" />
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                          <span className="text-slate-300 text-sm">طريقة الدفع <span className="text-rose-400">*</span></span>
                          {treasuryMethods.map((method) => (
                            <label key={method.value} className="flex items-center gap-2 cursor-pointer whitespace-nowrap">
                              <input type="radio" name="payment_method" checked={(paymentForm.payment_method || treasuryMethods[0]?.value) === method.value} onChange={() => setPaymentForm((p) => ({ ...p, payment_method: method.value }))} className="w-4 h-4 accent-emerald-500" />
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
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                          <span className="text-slate-300 text-sm">طريقة المصروف <span className="text-rose-400">*</span></span>
                          {treasuryMethods.map((method) => (
                            <label key={`exp-${method.value}`} className="flex items-center gap-2 cursor-pointer whitespace-nowrap">
                              <input type="radio" name="expense_payment_method" checked={(expenseForm.payment_method || treasuryMethods[0]?.value) === method.value} onChange={() => setExpenseForm((p) => ({ ...p, payment_method: method.value }))} className="w-4 h-4 accent-rose-500" />
                              <span className="text-white">{method.label}</span>
                            </label>
                          ))}
                        </div>
                        <input value={expenseForm.notes} onChange={(e) => setExpenseForm((p) => ({ ...p, notes: e.target.value }))} placeholder="ملاحظات" className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2" />
                        <button className="w-full rounded-lg bg-rose-600 hover:bg-rose-700 text-white py-2">تسجيل المصروف</button>
                      </form>
                      </>
                      )}

                      <div className="border border-slate-700 rounded-lg p-3">
                        <p className="text-white font-medium mb-2">الخط الزمني للحركات</p>
                        <div className="space-y-2 max-h-52 overflow-auto">
                          {(requestTransactions.payments || []).map((p) => {
                            const payCancelled = String(p.status || '').toLowerCase() === 'cancelled'
                            return (
                            <div key={`p-${p.id}`} className={`text-sm rounded p-2 ${payCancelled ? 'bg-slate-700/40 border border-slate-600 text-slate-400' : 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-200'}`}>
                              <div className="flex items-center justify-between gap-2">
                                <span>
                                  سداد: {formatMoney(payCancelled ? 0 : p.amount)} — {p.payment_date || '-'} — {getPaymentMethodLabel(p.payment_method || p.method, labelMethods)}
                                  {payCancelled ? ' — ملغي' : ''}
                                </span>
                                <div className="flex gap-1 shrink-0">
                                  <button type="button" onClick={() => setEditingPayment(editingPayment?.id === p.id ? null : p)} className="px-2 py-1 rounded bg-slate-600 hover:bg-slate-500 text-white text-xs">تعديل</button>
                                  <button type="button" onClick={() => handleDeletePayment(p)} className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-xs">حذف</button>
                                </div>
                              </div>
                              {editingPayment?.id === p.id && (
                                <div className="mt-2 flex flex-wrap gap-2 p-2 rounded bg-slate-800/80">
                                  <input type="number" step="0.01" min="0" defaultValue={p.amount} id={`edit-p-amt-${p.id}`} placeholder="المبلغ" className="w-24 border border-slate-600 rounded px-2 py-1 text-sm" />
                                  <input type="date" defaultValue={localDate(p.payment_date)} id={`edit-p-date-${p.id}`} className="border border-slate-600 rounded px-2 py-1 text-sm" />
                                  <select defaultValue={paymentMethodValueFromRow(p)} id={`edit-p-method-${p.id}`} className="border border-slate-600 rounded px-2 py-1 text-sm">
                                    {labelMethods.filter((m) => m.active !== false || m.value === paymentMethodValueFromRow(p)).map((method) => (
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
                            )
                          })}
                          {(requestTransactions.expenses || []).map((x) => {
                            const expCancelled = String(x.status || '').toLowerCase() === 'cancelled'
                            return (
                            <div key={`e-${x.id}`} className={`text-sm rounded p-2 ${expCancelled ? 'bg-slate-700/40 border border-slate-600 text-slate-400' : 'bg-rose-500/10 border border-rose-500/20 text-rose-200'}`}>
                              <div className="flex items-center justify-between gap-2">
                                <span>
                                  مصروف: {formatMoney(expCancelled ? 0 : x.amount)} — {x.expense_item || '-'} — {x.expense_date || '-'}
                                  {expCancelled ? ' — ملغي' : ''}
                                </span>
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
                            )
                          })}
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
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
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

                <div className="rounded-lg border border-amber-500/40 bg-gradient-to-br from-amber-500/10 to-slate-900/50 p-5 text-right min-h-[200px] flex flex-col justify-between">
                  <div>
                    <h2 className="font-bold text-lg text-amber-100 mb-2">مستقطعات يومية</h2>
                    <p className="text-slate-400 text-sm mb-4 leading-relaxed">
                      المبالغ المدخلة في خانة «مستقطعات يومية» على الطلبات (توفيق أوضاع / رسم هندسي) تُجمع هنا؛ يمكنك تسجيل سحبًا من هذا الإجمالي.
                    </p>
                    <div className="space-y-2">
                      <div>
                        <p className="text-xs text-slate-500">إجمالي المستقطعات المسجّلة</p>
                        <p className="text-3xl font-bold text-amber-100">{formatMoney(dailyWithholdingStats.totalWithholding)}</p>
                      </div>
                      {dhWithdrawalsTotal > 0 && (
                        <div>
                          <p className="text-xs text-rose-300/80">إجمالي السحوبات المسجّلة</p>
                          <p className="text-xl font-semibold text-rose-200/95">{formatMoney(dhWithdrawalsTotal)}</p>
                        </div>
                      )}
                      <div>
                        <p className="text-xs text-cyan-200/90">الصافي المتاح بعد السحوبات</p>
                        <p className="text-2xl font-bold text-cyan-100">{formatMoney(netWithholdingAfterWithdrawals)}</p>
                      </div>
                      <p className="text-xs text-slate-500">صافي أسعار الطلبات بعد خصم المستقطعات: {formatMoney(dailyWithholdingStats.grandNet)}</p>
                    </div>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2 justify-end">
                    <button
                      type="button"
                      onClick={() => setShowDailyWithholdingModal(true)}
                      className="px-4 py-2 rounded-xl bg-amber-600/80 hover:bg-amber-600 text-white text-sm font-medium"
                    >
                      فتح التفصيل
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDhWithdrawForm((f) => ({ ...f, date: todayLocal() }))
                        setShowDhWithdrawModal(true)
                      }}
                      className="px-4 py-2 rounded-xl border border-rose-500/50 bg-rose-500/15 hover:bg-rose-500/25 text-rose-100 text-sm font-medium"
                    >
                      سحب من المستقطعات
                    </button>
                  </div>
                </div>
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
                            <p className="text-white font-semibold">
                              {toArabicTitle(r.title, r.module_key)}
                              {renderOfficeServiceCountBadge(getOfficeServiceCountFromRow(r))}
                            </p>
                            <p className="text-slate-400 text-xs">{formatTreasuryDateTime(r.updated_at || r.created_at)}</p>
                            <p className="text-slate-300 text-xs mt-1">
                              {(() => {
                                const a = getFinanceDisplayAmounts(r)
                                return (
                                  <>
                                    السعر: {formatMoney(a.price)} | المدفوع: {formatMoney(a.paid)} | المتبقي:{' '}
                                    <span className="text-amber-300">{formatMoney(a.remaining)}</span>
                                  </>
                                )
                              })()}
                            </p>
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

      {editingTreasury && treasuryEditForm && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="treasury-edit-modal-title"
          onClick={(e) => { if (e.target === e.currentTarget) closeTreasuryEdit() }}
        >
          <div className="w-full max-w-lg rounded-2xl border border-white/10 bg-slate-800 p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h2 id="treasury-edit-modal-title" className="text-lg font-bold text-white mb-1">تعديل حركة الخزنة</h2>
            <p className="text-slate-400 text-xs mb-4">
              {editingTreasury.transaction_type === 'deposit' ? 'إيداع' : editingTreasury.transaction_type === 'expense' ? 'مصروف' : 'نقل'}
              {' — '}
              {String(editingTreasury.transaction_date || '').slice(0, 10) || '—'}
            </p>
            <div className="space-y-3">
              <label className="block">
                <span className="text-xs text-slate-400">المبلغ</span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={treasuryEditForm.amount}
                  onChange={(e) => setTreasuryEditForm((f) => ({ ...f, amount: e.target.value }))}
                  className="mt-1 w-full border border-slate-600 rounded-lg px-3 py-2 text-sm bg-slate-700 text-white"
                />
              </label>
              {(editingTreasury.transaction_type === 'deposit' || editingTreasury.transaction_type === 'expense') && (
                <label className="block">
                  <span className="text-xs text-slate-400">البند</span>
                  <select
                    value={treasuryEditForm.category}
                    onChange={(e) => setTreasuryEditForm((f) => ({ ...f, category: e.target.value }))}
                    className="mt-1 w-full border border-slate-600 rounded-lg px-3 py-2 text-sm bg-slate-700 text-white"
                  >
                    <option value="">— البند —</option>
                    {(editingTreasury.transaction_type === 'deposit' ? treasuryLineItems.deposit : treasuryLineItems.expense).map((x) => (
                      <option key={x.id} value={x.label}>{x.label}</option>
                    ))}
                    {treasuryEditForm.category &&
                      !(editingTreasury.transaction_type === 'deposit' ? treasuryLineItems.deposit : treasuryLineItems.expense)
                        .some((x) => (x.label || '').trim() === treasuryEditForm.category.trim()) ? (
                        <option value={treasuryEditForm.category}>{treasuryEditForm.category}</option>
                      ) : null}
                  </select>
                </label>
              )}
              {editingTreasury.transaction_type === 'transfer' && (
                <label className="block">
                  <span className="text-xs text-slate-400">البند</span>
                  <input
                    type="text"
                    value={treasuryEditForm.category}
                    onChange={(e) => setTreasuryEditForm((f) => ({ ...f, category: e.target.value }))}
                    className="mt-1 w-full border border-slate-600 rounded-lg px-3 py-2 text-sm bg-slate-700 text-white"
                  />
                </label>
              )}
              <label className="block">
                <span className="text-xs text-slate-400">
                  {editingTreasury.transaction_type === 'transfer' ? 'اتجاه النقل' : 'طريقة الدفع (كاش / فيزا)'}
                </span>
                <select
                  value={treasuryEditForm.payment_method}
                  onChange={(e) => setTreasuryEditForm((f) => ({ ...f, payment_method: e.target.value }))}
                  className="mt-1 w-full border border-slate-600 rounded-lg px-3 py-2 text-sm bg-slate-700 text-white"
                >
                  {editingTreasury.transaction_type === 'transfer' ? (
                    <>
                      {transferDirections.map((d) => {
                        const value = d.value.replace('transfer:', '').replace('->', '_to_')
                        return <option key={value} value={value}>{d.label}</option>
                      })}
                    </>
                  ) : (
                    <>
                      {treasuryMethods.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                    </>
                  )}
                </select>
              </label>
              <label className="block">
                <span className="text-xs text-slate-400">التاريخ</span>
                <input
                  type="date"
                  value={treasuryEditForm.transaction_date}
                  onChange={(e) => setTreasuryEditForm((f) => ({ ...f, transaction_date: e.target.value }))}
                  className="mt-1 w-full border border-slate-600 rounded-lg px-3 py-2 text-sm bg-slate-700 text-white"
                />
              </label>
              <label className="block">
                <span className="text-xs text-slate-400">ملاحظات</span>
                <input
                  type="text"
                  value={treasuryEditForm.notes}
                  onChange={(e) => setTreasuryEditForm((f) => ({ ...f, notes: e.target.value }))}
                  className="mt-1 w-full border border-slate-600 rounded-lg px-3 py-2 text-sm bg-slate-700 text-white"
                />
              </label>
            </div>
            <div className="flex flex-wrap gap-2 justify-end mt-5 pt-4 border-t border-white/10">
              <button type="button" onClick={closeTreasuryEdit} className="px-4 py-2 rounded-xl text-sm bg-slate-600 text-white hover:bg-slate-500">إلغاء</button>
              <button
                type="button"
                onClick={async () => {
                  const amount = Number(treasuryEditForm.amount || 0)
                  const category = (treasuryEditForm.category || '').trim()
                  const date = treasuryEditForm.transaction_date || ''
                  const notes = treasuryEditForm.notes || ''
                  const payment_method = treasuryEditForm.payment_method || 'cash'
                  if (amount <= 0) { showToast('المبلغ يجب أن يكون أكبر من صفر', 'error'); return }
                  const editHasSection = !!(editingTreasury.section || treasuryEditForm.section || '').trim()
                  if (
                    (editingTreasury.transaction_type === 'deposit' || editingTreasury.transaction_type === 'expense') &&
                    !category &&
                    !editHasSection
                  ) {
                    showToast('اختر البند، أو سجّل قسمًا للحركة', 'error')
                    return
                  }
                  let pm = payment_method
                  if (editingTreasury.transaction_type === 'transfer') {
                    if (!String(pm).includes('_to_')) pm = 'cash_to_bank'
                  }
                  await handleEditTreasury(editingTreasury, {
                    amount,
                    category,
                    transaction_date: date,
                    notes,
                    payment_method: pm,
                  })
                }}
                className="px-4 py-2 rounded-xl text-sm bg-emerald-600 text-white hover:bg-emerald-500 font-medium"
              >
                حفظ التعديل
              </button>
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
                  <p><span className="text-slate-500">المبلغ:</span> <span className="font-semibold text-cyan-200">{formatMoney(treasuryPrintModal.row.amount)}</span> ج.م</p>
                  <p><span className="text-slate-500">القسم:</span> {treasuryPrintModal.row.section || '—'}</p>
                  <p><span className="text-slate-500">البند:</span> {treasuryPrintModal.row.category || '—'}</p>
                  {treasuryPrintModal.row.receipt_number ? (
                    <p><span className="text-slate-500">رقم الإيصال:</span> {treasuryPrintModal.row.receipt_number}</p>
                  ) : null}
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

      {treasuryDeletePrompt && (
        <div
          className="fixed inset-0 z-[140] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
          onClick={() => setTreasuryDeletePrompt(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-amber-500/40 bg-slate-900 p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold text-amber-200 mb-2">حذف إيداع جزء من سداد جزئي</h3>
            <p className="text-slate-300 text-sm mb-1">
              المبلغ: <span className="text-white font-semibold">{formatMoney(treasuryDeletePrompt.amount_value ?? treasuryDeletePrompt.amount)}</span>
            </p>
            <p className="text-slate-400 text-sm mb-5">
              هذا الطلب كان مدفوعاً جزئياً من قبل. هل تريد إلغاء هذا الجزء فقط (ويُخصم من المدفوع في المتابعة)، أم مسح الطلب بالكامل مع كل أجزاء السداد السابقة؟
            </p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => executeTreasuryDelete(treasuryDeletePrompt, 'partial')}
                className="w-full px-4 py-2.5 rounded-xl text-sm font-medium bg-amber-600 hover:bg-amber-500 text-white"
              >
                إلغاء هذا الجزء فقط
              </button>
              <button
                type="button"
                onClick={() => executeTreasuryDelete(treasuryDeletePrompt, 'full')}
                className="w-full px-4 py-2.5 rounded-xl text-sm font-medium bg-rose-600 hover:bg-rose-500 text-white"
              >
                مسح الطلب كاملاً بكل أجزاء السداد
              </button>
              <button
                type="button"
                onClick={() => setTreasuryDeletePrompt(null)}
                className="w-full px-4 py-2.5 rounded-xl text-sm bg-slate-700 hover:bg-slate-600 text-white"
              >
                تراجع
              </button>
            </div>
          </div>
        </div>
      )}

      {showDailyWithholdingModal && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="daily-withholding-modal-title"
          onClick={() => {
            setShowDailyWithholdingModal(false)
            setDhEditingKey('')
          }}
        >
          <div
            className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl border border-amber-500/35 bg-slate-900 p-5 md:p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h2 id="daily-withholding-modal-title" className="text-lg font-bold text-amber-100">
                  مستقطعات يومية — تفصيل وإدارة
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  المبالغ المسجّلة على الطلبات (توافيق / رسم هندسي) والسطور اليدوية المحلية. تعديل سطر طلب يحدّث بيانات الطلب في فهرس المالية.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowDailyWithholdingModal(false)
                  setDhEditingKey('')
                }}
                className="text-slate-400 hover:text-white text-sm px-2 py-1 rounded-lg hover:bg-slate-800"
              >
                إغلاق
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mb-4">
              <div className="rounded-lg border border-blue-500/25 bg-slate-800/50 p-3 text-sm">
                <p className="text-blue-300 text-xs mb-1">توافيق أوضاع</p>
                <p className="text-slate-400 text-xs">مستقطعات: <span className="text-amber-200 font-semibold">{formatMoney(dailyWithholdingStats.tawfeeq.withholding)}</span></p>
                <p className="text-slate-400 text-xs">صافي بعد الخصم: <span className="text-cyan-200">{formatMoney(dailyWithholdingStats.tawfeeq.net)}</span></p>
              </div>
              <div className="rounded-lg border border-violet-500/25 bg-slate-800/50 p-3 text-sm">
                <p className="text-violet-300 text-xs mb-1">تعديل رسم هندسي</p>
                <p className="text-slate-400 text-xs">مستقطعات: <span className="text-amber-200 font-semibold">{formatMoney(dailyWithholdingStats.eng.withholding)}</span></p>
                <p className="text-slate-400 text-xs">صافي بعد الخصم: <span className="text-cyan-200">{formatMoney(dailyWithholdingStats.eng.net)}</span></p>
              </div>
              {(dailyWithholdingStats.unc?.withholding || 0) > 0 && (
                <div className="rounded-lg border border-slate-500/30 bg-slate-800/50 p-3 text-sm sm:col-span-2 lg:col-span-1">
                  <p className="text-slate-300 text-xs mb-1">طلبات أخرى (مستقطعات مسجّلة)</p>
                  <p className="text-slate-400 text-xs">مستقطعات: <span className="text-amber-200 font-semibold">{formatMoney(dailyWithholdingStats.unc.withholding)}</span></p>
                  <p className="text-slate-400 text-xs">صافي: <span className="text-cyan-200">{formatMoney(dailyWithholdingStats.unc.net)}</span></p>
                </div>
              )}
            </div>
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 mb-4 text-sm space-y-2">
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                <span className="text-slate-400">إجمالي المستقطعات: </span>
                <span className="text-amber-100 font-bold text-lg">{formatMoney(dailyWithholdingStats.totalWithholding)}</span>
                <span className="text-slate-500">|</span>
                <span className="text-slate-400">الصافي من أسعار الطلبات: </span>
                <span className="text-cyan-200 font-bold">{formatMoney(dailyWithholdingStats.grandNet)}</span>
              </div>
              <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-amber-500/20">
                <span className="text-slate-400">سحوبات مسجّلة:</span>
                <span className="text-rose-200 font-semibold">{formatMoney(dhWithdrawalsTotal)}</span>
                <span className="text-slate-500">|</span>
                <span className="text-slate-400">المتبقي بعد السحوبات:</span>
                <span className="text-cyan-100 font-bold text-lg">{formatMoney(netWithholdingAfterWithdrawals)}</span>
                <button
                  type="button"
                  onClick={() => setShowDhWithdrawModal(true)}
                  className="mr-auto px-3 py-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-100 text-xs font-medium hover:bg-rose-500/20"
                >
                  سحب من المستقطعات
                </button>
              </div>
            </div>

            <div className="rounded-lg border border-white/10 bg-slate-800/40 p-4 mb-4">
              <p className="text-white font-medium text-sm mb-3">إضافة سطر يدوي (محلي فقط — للتذكير أو تصحيح العرض)</p>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
                <label className="text-xs text-slate-400 sm:col-span-1">
                  النوع
                  <select
                    value={manualDhForm.bucket}
                    onChange={(e) => setManualDhForm((f) => ({ ...f, bucket: e.target.value }))}
                    className="mt-1 w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-2 py-2 text-sm"
                  >
                    <option value="tawfeeq">توافيق أوضاع</option>
                    <option value="eng">رسم هندسي</option>
                  </select>
                </label>
                <label className="text-xs text-slate-400 sm:col-span-1">
                  المبلغ
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={manualDhForm.amount}
                    onChange={(e) => setManualDhForm((f) => ({ ...f, amount: e.target.value }))}
                    className="mt-1 w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-2 py-2 text-sm"
                    placeholder="0"
                  />
                </label>
                <label className="text-xs text-slate-400 sm:col-span-2">
                  ملاحظة / سبب
                  <input
                    value={manualDhForm.reason}
                    onChange={(e) => setManualDhForm((f) => ({ ...f, reason: e.target.value }))}
                    className="mt-1 w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-2 py-2 text-sm"
                    placeholder="اختياري"
                  />
                </label>
              </div>
              <button
                type="button"
                onClick={handleAddManualWithholding}
                className="mt-3 w-full sm:w-auto px-4 py-2 rounded-lg bg-amber-600/90 hover:bg-amber-600 text-white text-sm font-medium"
              >
                إضافة للقائمة
              </button>
            </div>

            {dhWithdrawals.length > 0 && (
              <div className="rounded-lg border border-rose-500/25 bg-rose-500/5 p-3 mb-4">
                <p className="text-rose-200/90 text-sm font-medium mb-2">سجل السحوبات من المستقطعات</p>
                <ul className="space-y-2 text-xs max-h-40 overflow-y-auto">
                  {dhWithdrawals.map((w) => (
                    <li key={w.id} className="flex flex-wrap justify-between gap-2 border-b border-white/5 pb-2">
                      <span className="text-slate-300">
                        {w.date || '—'} — {formatMoney(w.amount)}
                        {w.reason ? <span className="text-slate-500 block">{w.reason}</span> : null}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveDhWithdrawal(w.id)}
                        className="text-rose-400 hover:text-rose-300 text-xs shrink-0"
                      >
                        حذف السجل
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <p className="text-slate-500 text-xs mb-2">سطور المستقطعات:</p>
            <ul className="space-y-3 text-sm max-h-[min(360px,50vh)] overflow-y-auto pr-1">
              {[...dailyWithholdingStats.tawfeeq.lines, ...dailyWithholdingStats.eng.lines, ...(dailyWithholdingStats.unc?.lines || [])].length === 0 && (
                <li className="text-slate-500">لا توجد مستقطعات بعد.</li>
              )}
              {[...dailyWithholdingStats.tawfeeq.lines, ...dailyWithholdingStats.eng.lines, ...(dailyWithholdingStats.unc?.lines || [])].map((line, idx) => {
                const sid = String(line.id).replace(/[^a-zA-Z0-9_-]/g, '_')
                const editKey = line.manual ? '' : `${line.module_key}|${line.request_id}`
                const isEditing = !line.manual && dhEditingKey === editKey
                return (
                  <li key={`${line.id}-${idx}`} className="rounded-lg border border-white/10 bg-slate-800/60 p-3">
                    <div className="flex flex-wrap justify-between gap-2">
                      <div>
                        <span className="text-white font-medium">{line.customer_name || '—'}</span>
                        {line.title ? <span className="text-slate-500 text-xs block mt-0.5">{line.title}</span> : null}
                        <span className="text-amber-200 font-semibold"> {formatMoney(line.amount)} ج.م</span>
                        {line.reason ? <span className="block text-slate-400 text-xs mt-1">السبب: {line.reason}</span> : null}
                        {line.manual ? <span className="inline-block mt-1 text-[10px] text-slate-500 border border-slate-600 rounded px-1">يدوي</span> : null}
                        {line.uncategorized ? <span className="inline-block mt-1 mr-1 text-[10px] text-amber-500/90 border border-amber-600/40 rounded px-1">غير مصنّف</span> : null}
                      </div>
                      <div className="flex flex-wrap gap-2 shrink-0">
                        {line.manual ? (
                          <button
                            type="button"
                            onClick={() => line.manualId && handleRemoveManualWithholding(line.manualId)}
                            className="px-2 py-1 rounded bg-rose-600/80 hover:bg-rose-600 text-white text-xs"
                          >
                            حذف
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => setDhEditingKey(isEditing ? '' : editKey)}
                              className="px-2 py-1 rounded bg-slate-600 hover:bg-slate-500 text-white text-xs"
                            >
                              {isEditing ? 'إلغاء' : 'تعديل'}
                            </button>
                            <button
                              type="button"
                              onClick={() => line.module_key && line.request_id && handleDeleteFinanceWithholding(line.module_key, line.request_id)}
                              className="px-2 py-1 rounded bg-rose-600/80 hover:bg-rose-600 text-white text-xs"
                            >
                              حذف من الطلب
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    {isEditing && line.module_key && line.request_id ? (
                      <div className="mt-3 flex flex-wrap gap-2 items-center border-t border-white/10 pt-3">
                        <input
                          id={`dh-amt-${sid}`}
                          type="number"
                          min="0"
                          step="0.01"
                          defaultValue={line.amount}
                          className="w-28 border border-slate-600 rounded px-2 py-1 text-sm bg-slate-700 text-white"
                        />
                        <input
                          id={`dh-reason-${sid}`}
                          type="text"
                          defaultValue={line.reason || ''}
                          placeholder="السبب"
                          className="flex-1 min-w-[120px] border border-slate-600 rounded px-2 py-1 text-sm bg-slate-700 text-white"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveDhEdit(line.module_key, line.request_id, line.id)}
                          className="px-3 py-1 rounded bg-emerald-600 text-white text-xs"
                        >
                          حفظ
                        </button>
                      </div>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          </div>
        </div>
      )}

      {showDhWithdrawModal && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dh-withdraw-modal-title"
          onClick={() => setShowDhWithdrawModal(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-rose-500/35 bg-slate-900 p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="dh-withdraw-modal-title" className="text-lg font-bold text-rose-100 mb-1">
              سحب من إجمالي المستقطعات
            </h3>
            <p className="text-xs text-slate-400 mb-4">
              تسجيل محلي للمبالغ التي تم سحبها من رصيد المستقطعات. الحد الأقصى للسحب الآن:{' '}
              <span className="text-amber-200 font-semibold">
                {formatMoney(Math.max(0, dailyWithholdingStats.totalWithholding - dhWithdrawalsTotal))}
              </span>
            </p>
            <div className="space-y-3">
              <label className="block text-xs text-slate-400">
                المبلغ
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={dhWithdrawForm.amount}
                  onChange={(e) => setDhWithdrawForm((f) => ({ ...f, amount: e.target.value }))}
                  className="mt-1 w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-xs text-slate-400">
                التاريخ
                <input
                  type="date"
                  value={dhWithdrawForm.date}
                  onChange={(e) => setDhWithdrawForm((f) => ({ ...f, date: e.target.value }))}
                  className="mt-1 w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-xs text-slate-400">
                ملاحظة (اختياري)
                <input
                  value={dhWithdrawForm.reason}
                  onChange={(e) => setDhWithdrawForm((f) => ({ ...f, reason: e.target.value }))}
                  className="mt-1 w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm"
                  placeholder="مثلاً: سحب نقدي"
                />
              </label>
            </div>
            <div className="mt-5 flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setShowDhWithdrawModal(false)}
                className="px-4 py-2 rounded-lg bg-slate-600 text-white text-sm"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleRecordDhWithdrawal}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-medium"
              >
                تسجيل السحب
              </button>
            </div>
          </div>
        </div>
      )}
      {showSectionsAccountsModal && (
        <div
          className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowSectionsAccountsModal(false)}
        >
          <div
            className="w-full max-w-5xl rounded-2xl border border-indigo-500/35 bg-slate-900 p-5 shadow-xl max-h-[85vh] overflow-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 mb-4">
              <h3 className="text-lg font-bold text-indigo-100">حسابات الأقسام</h3>
              <button type="button" onClick={() => setShowSectionsAccountsModal(false)} className="px-3 py-1 rounded-lg bg-slate-700 text-white text-sm">إغلاق</button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-4">
              <select
                value={sectionsAccountsFilter.section}
                onChange={(e) => setSectionsAccountsFilter((p) => ({ ...p, section: e.target.value }))}
                className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2"
              >
                <option value="الكل">الكل</option>
                {sectionsForAccountsDropdown.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <input
                type="date"
                value={sectionsAccountsFilter.date_from}
                onChange={(e) => setSectionsAccountsFilter((p) => ({ ...p, date_from: e.target.value }))}
                className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2"
              />
              <input
                type="date"
                value={sectionsAccountsFilter.date_to}
                onChange={(e) => setSectionsAccountsFilter((p) => ({ ...p, date_to: e.target.value }))}
                className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2"
              />
              <button
                type="button"
                onClick={() => loadSectionsAccounts(sectionsAccountsFilter)}
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white"
              >
                عرض
              </button>
            </div>
            <div className="flex items-center gap-2 mb-4">
              <span className="text-slate-400 text-sm">طباعة:</span>
              <label className="text-sm text-slate-200 flex items-center gap-1">
                <input type="radio" name="sections_print_paper" checked={sectionsAccountsPrintPaper === 'a4'} onChange={() => setSectionsAccountsPrintPaper('a4')} />
                A4
              </label>
              <label className="text-sm text-slate-200 flex items-center gap-1">
                <input type="radio" name="sections_print_paper" checked={sectionsAccountsPrintPaper === 'thermal'} onChange={() => setSectionsAccountsPrintPaper('thermal')} />
                حراري
              </label>
              <button type="button" onClick={handlePrintSectionsAccounts} className="mr-auto px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm">
                طباعة تقرير القسم
              </button>
            </div>
            {sectionsAccountsLoading ? (
              <div className="text-slate-300 text-sm">جاري التحميل...</div>
            ) : (
              <>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
                  <div className="rounded-xl border border-emerald-500/40 bg-emerald-100/90 p-4">
                    <p className="text-xs font-semibold text-emerald-800">تحصيل كاش الفترة</p>
                    <p className="text-2xl font-bold text-emerald-900">{formatMoney(sectionsAccountsData.totals?.cash_total || 0)}</p>
                  </div>
                  <div className="rounded-xl border border-sky-500/40 bg-sky-100/90 p-4">
                    <p className="text-xs font-semibold text-sky-800">تحصيل بنك / فيزا الفترة</p>
                    <p className="text-2xl font-bold text-sky-900">{formatMoney(sectionsAccountsData.totals?.bank_total || 0)}</p>
                  </div>
                  <div className="rounded-xl border border-violet-500/40 bg-violet-100/90 p-4">
                    <p className="text-xs font-semibold text-violet-800">إجمالي تحصيل الفترة</p>
                    <p className="text-2xl font-bold text-violet-900">{formatMoney(sectionsAccountsData.totals?.paid_plus_deposits || 0)}</p>
                  </div>
                </div>
                <div className="overflow-x-auto border border-slate-700 rounded-xl">
                  <table className="w-full text-sm text-slate-200">
                    <thead className="bg-slate-800 text-slate-300">
                      <tr>
                        <th className="text-right px-3 py-2">القسم</th>
                        <th className="text-right px-3 py-2">عدد الطلبات</th>
                        <th className="text-right px-3 py-2">أنواع الطلبات (مختصر)</th>
                        <th className="text-right px-3 py-2">المدفوع فعليًا</th>
                        <th className="text-right px-3 py-2">الإيداعات للقسم</th>
                        <th className="text-right px-3 py-2">كاش الفترة</th>
                        <th className="text-right px-3 py-2">بنك / فيزا الفترة</th>
                        {Object.entries(sectionsAccountsData.account_names || {}).map(([code, name]) => <th key={code} className="text-right px-3 py-2">{name}</th>)}
                        <th className="text-right px-3 py-2">المدفوع + الإيداعات</th>
                        <th className="text-right px-3 py-2">المصاريف</th>
                        <th className="text-right px-3 py-2">الربح</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(sectionsAccountsData.rows || []).map((r) => (
                        <tr key={r.section} className="border-t border-slate-700/70">
                          <td className="px-3 py-2">{r.section}</td>
                          <td className="px-3 py-2">{Number(r.requests_count || 0)}</td>
                          <td className="px-3 py-2 text-xs text-slate-300">{r.request_types_summary || '—'}</td>
                          <td className="px-3 py-2">{formatMoney(r.paid_total || 0)}</td>
                          <td className="px-3 py-2">{formatMoney(r.deposits_total || 0)}</td>
                          <td className="px-3 py-2">{formatMoney(r.cash_total || 0)}</td>
                          <td className="px-3 py-2">{formatMoney(r.bank_total || 0)}</td>
                          {Object.keys(sectionsAccountsData.account_names || {}).map((code) => <td key={code} className="px-3 py-2">{formatMoney(r.accounts?.[code] || 0)}</td>)}
                          <td className="px-3 py-2">{formatMoney(r.paid_plus_deposits || 0)}</td>
                          <td className="px-3 py-2">{formatMoney(r.expenses_total || 0)}</td>
                          <td className="px-3 py-2 font-semibold">{formatMoney(r.profit || 0)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-slate-800/70 border-t border-slate-600">
                      <tr>
                        <td className="px-3 py-2 font-bold">الإجمالي</td>
                        <td className="px-3 py-2 font-bold">{Number(sectionsAccountsData.totals?.requests_count || 0)}</td>
                        <td className="px-3 py-2 font-bold">—</td>
                        <td className="px-3 py-2 font-bold">{formatMoney(sectionsAccountsData.totals?.paid_total || 0)}</td>
                        <td className="px-3 py-2 font-bold">{formatMoney(sectionsAccountsData.totals?.deposits_total || 0)}</td>
                        <td className="px-3 py-2 font-bold">{formatMoney(sectionsAccountsData.totals?.cash_total || 0)}</td>
                        <td className="px-3 py-2 font-bold">{formatMoney(sectionsAccountsData.totals?.bank_total || 0)}</td>
                        {Object.keys(sectionsAccountsData.account_names || {}).map((code) => <td key={code} className="px-3 py-2 font-bold">{formatMoney(sectionsAccountsData.totals?.accounts?.[code] || 0)}</td>)}
                        <td className="px-3 py-2 font-bold">{formatMoney(sectionsAccountsData.totals?.paid_plus_deposits || 0)}</td>
                        <td className="px-3 py-2 font-bold">{formatMoney(sectionsAccountsData.totals?.expenses_total || 0)}</td>
                        <td className="px-3 py-2 font-bold">{formatMoney(sectionsAccountsData.totals?.profit || 0)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}
      <CustodyReturnRemainderModal
        open={!!custodyReturnRemainder}
        data={custodyReturnRemainder}
        branchFilter={branchFilter}
        onClose={() => setCustodyReturnRemainder(null)}
        onDone={async () => {
          await loadData()
        }}
      />
    </div>
  )
}

export default Finances
