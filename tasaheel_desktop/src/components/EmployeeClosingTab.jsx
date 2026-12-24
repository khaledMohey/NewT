import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getEmployeeClosingReport } from '../api/dataApi'
import { branchLabelShortAr } from '../utils/branchLabels'
import { printHtmlDocument } from '../utils/openHtmlDocument'
import { akTechCreditHtml } from '../utils/akTechBrand'
import DataTable from './DataTable'
import LoadingSpinner from './LoadingSpinner'
import { formatMoneyDisplay } from '../utils/numberFormat'
import { localDate, todayLocal } from '../utils/localDate'

const todayStr = () => todayLocal()

const esc = (s) => String(s)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')

const MODULE_AR = {
  pharmacy_licenses: 'تراخيص',
  pharmacy_license: 'تراخيص',
  legal_consultation: 'استشارة',
  marketing_order: 'طلب تسويق',
  office_service: 'خدمة مكتبية',
  manager_registration_pharmacy: 'تسجيل مدير',
  pharmacy_marketing_sale: 'تسويق صيدلية',
  preliminary_inspection_sale: 'معاينة',
  licensed_warehouse_marketing: 'مخزن مرخص',
  place_warehouse_marketing: 'مكان مخزن',
  clinic_medical_center_marketing: 'عيادة/مركز',
  certificate: 'شهادة',
}

const moduleLabel = (k) => MODULE_AR[k] || k || '—'

const treasuryMethodLabel = (pm, accountNames = {}) => {
  const m = String(pm || '').trim().toLowerCase()
  if (accountNames[m]) return accountNames[m]
  if (m === 'bank') return 'بنك / فيزا'
  if (m === 'cash_to_bank' || m === 'bank_to_cash') return 'نقل'
  return 'كاش'
}

const branchLabelAr = (b) => {
  const s = String(b || '').trim()
  if (!s) return '—'
  return branchLabelShortAr(s) || s
}

const buildPrintCss = (thermal) => {
  if (thermal) {
    return `@page { size: 80mm auto; margin: 4mm; }
      body { font-family: 'Segoe UI', Tahoma, sans-serif; direction: rtl; font-size: 11px; color: #111; }
      h1 { font-size: 13px; margin: 0 0 6px; }
      .meta { font-size: 10px; color: #444; margin-bottom: 8px; }
      table { width: 100%; border-collapse: collapse; font-size: 10px; margin-top: 6px; }
      th, td { border: 1px solid #999; padding: 3px 4px; text-align: right; }
      th { background: #eee; }
      .tot { font-weight: bold; margin-top: 8px; }
      .sig { margin-top: 16px; padding-top: 10px; border-top: 1px dashed #888; min-height: 36px; }
      .footer { margin-top: 10px; font-size: 9px; color: #666; }`
  }
  return `@page { size: A4; margin: 14mm; }
    body { font-family: 'Segoe UI', Tahoma, sans-serif; direction: rtl; font-size: 13px; color: #111; }
    h1 { font-size: 20px; margin: 0 0 8px; }
    .meta { font-size: 12px; color: #444; margin-bottom: 12px; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; }
    th, td { border: 1px solid #ccc; padding: 6px 8px; text-align: right; }
    th { background: #f0f4f8; }
    .tot { font-weight: bold; margin-top: 12px; font-size: 14px; }
    .sig { margin-top: 28px; padding-top: 16px; border-top: 1px dashed #888; min-height: 48px; font-size: 13px; }
    .footer { margin-top: 16px; font-size: 11px; color: #666; }`
}

const openPrint = (title, innerBodyHtml, thermal) => {
  const html = `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"/><title>${esc(title)}</title>
    <style>${buildPrintCss(thermal)}</style></head><body>${innerBodyHtml}<script>window.onload=function(){setTimeout(function(){window.print();},200);};<\/script></body></html>`
  return printHtmlDocument(html, { title, delayPrintMs: 200 })
}

/**
 * تبويب «تقفيل الموظفين» داخل صفحة الماليات.
 */
const EmployeeClosingTab = ({ branchFilter, showToast }) => {
  const [dateFrom, setDateFrom] = useState(todayStr)
  const [dateTo, setDateTo] = useState(todayStr)
  const [selectedUsername, setSelectedUsername] = useState('')
  const [signatureLine, setSignatureLine] = useState('توقيع الموظف: ________________________________')
  const [paperDetail, setPaperDetail] = useState('a4')
  const [paperSummary, setPaperSummary] = useState('a4')
  const [loading, setLoading] = useState(false)
  const [report, setReport] = useState(null)
  const detailsSectionRef = useRef(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await getEmployeeClosingReport({
        dateFrom,
        dateTo,
        username: selectedUsername,
        branchFilter,
      })
      setReport(r)
      if (!r) showToast?.('تعذر تحميل تقرير التقفيل', 'error')
    } catch (e) {
      setReport(null)
      showToast?.(e?.message || 'خطأ في التحميل', 'error')
    } finally {
      setLoading(false)
    }
  }, [dateFrom, dateTo, selectedUsername, branchFilter, showToast])

  useEffect(() => {
    load()
  }, [load])

  const accountOptions = useMemo(() => report?.account_names || [], [report])

  const selected = report?.selected
  const moneyAccounts = report?.money_accounts || {} // {code: name}, only accounts used in the period
  const accountNames = Object.values(moneyAccounts)
  const accountLines = (row) => accountNames
    .map((name) => `<div class="tot">تحصيل ${name.replace(/</g, '&lt;')}: ${formatMoneyDisplay(Number(row?.accounts?.[name] || 0))} ج.م</div>`)
    .join('')
  const periodCash = Number(report?.totals?.payments_cash_total || 0)
  const periodBank = Number(report?.totals?.payments_bank_total || 0)
  const periodTotal = Number(report?.totals?.payments_total || 0)
  const periodTreasuryExp = Number(report?.totals?.treasury_expenses_total || 0)

  const openEmployeeTransactions = (username) => {
    const u = String(username || '').trim()
    if (!u) return
    setSelectedUsername(u)
    setTimeout(() => {
      detailsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 50)
  }

  const printEmployeeDetail = () => {
    if (!selected) {
      showToast?.('اختر موظفاً من القائمة لطباعة التفاصيل', 'error')
      return
    }
    const thermal = paperDetail === 'thermal'
    const df = esc(report?.date_from || '')
    const dt = esc(report?.date_to || '')
    const un = esc(selected.username || '')
    const br = esc(branchLabelAr(report?.branch))
    const payRows = (selected.payments || []).map((p) => `<tr>
      <td>${esc(localDate(p.payment_date))}</td>
      <td>${esc(moduleLabel(p.module_key))}</td>
      <td>${esc((p.request_title || '').slice(0, 80))}</td>
      <td>${esc(p.customer_name || '')}</td>
      <td>${formatMoneyDisplay(Number(p.amount || 0))}</td>
      <td>${esc(p.method || '')}</td>
    </tr>`).join('')
    const expRows = (selected.expenses || []).map((e) => `<tr>
      <td>${esc((e.expense_date || '').toString().slice(0, 10))}</td>
      <td>${esc(moduleLabel(e.module_key))}</td>
      <td>${esc((e.request_title || '').slice(0, 80))}</td>
      <td>${esc(e.expense_item || '')}</td>
      <td>${formatMoneyDisplay(Number(e.amount || 0))}</td>
    </tr>`).join('')
    const body = `
      <h1>تقفيل موظف — ${un}</h1>
      <div class="meta">الفترة: من ${df} إلى ${dt} — الفرع: ${br}</div>
      <div class="tot">عدد الطلبات التي سجّل عليها سدادات: ${selected.distinct_requests_count || 0}</div>
      <div class="tot">إجمالي المدفوعات المحصّلة: ${formatMoneyDisplay(Number(selected.payments_total || 0))} ج.م</div>
      <div class="tot">منها سدادات طلبات: ${formatMoneyDisplay(Number(selected.payments_finance_total || 0))} ج.م — إيداعات خزنة: ${formatMoneyDisplay(Number(selected.treasury_deposits_total || 0))} ج.م</div>
      <div class="tot">تحصيل كاش الفترة: ${formatMoneyDisplay(Number(selected.payments_cash_total || 0))} ج.م</div>
      <div class="tot">تحصيل بنك / فيزا الفترة: ${formatMoneyDisplay(Number(selected.payments_bank_total || 0))} ج.م</div>
      ${accountLines(selected)}
      <div class="tot">إجمالي مصاريف الخدمة (من بيانات الطلب): ${formatMoneyDisplay(Number(selected.expenses_total || 0))} ج.م</div>
      <div class="tot">مصروفات من الخزنة: ${formatMoneyDisplay(Number(selected.treasury_expenses_total || 0))} ج.م</div>
      ${Number(selected.finance_expenses_logged_total || 0) > 0 ? `<div class="tot">مصروفات إضافية مسجّلة من الماليات: ${formatMoneyDisplay(Number(selected.finance_expenses_logged_total || 0))} ج.م (لا تُخصم من الصافي هنا)</div>` : ''}
      <div class="tot">صافي يُسلَّم (تحصيل − مصاريف الخدمة − مصروفات الخزنة): ${formatMoneyDisplay(Number(selected.net_handover || 0))} ج.م</div>
      <h2 style="font-size:${thermal ? 11 : 15}px;margin:12px 0 4px">سدادات طلبات</h2>
      <table><thead><tr><th>تاريخ</th><th>نوع</th><th>الطلب</th><th>العميل</th><th>مبلغ</th><th>طريقة</th></tr></thead><tbody>${payRows || '<tr><td colspan="6">لا توجد سدادات</td></tr>'}</tbody></table>
      <h2 style="font-size:${thermal ? 11 : 15}px;margin:12px 0 4px">إيداعات من الخزنة</h2>
      <table><thead><tr><th>تاريخ</th><th>قسم</th><th>البند</th><th>مبلغ</th><th>طريقة</th></tr></thead><tbody>${(selected.treasury_deposits || []).map((t) => `<tr>
        <td>${esc((t.transaction_date || '').toString().slice(0, 10))}</td>
        <td>${esc(t.section || '')}</td>
        <td>${esc((t.category || '').slice(0, 80))}</td>
        <td>${formatMoneyDisplay(Number(t.amount || 0))}</td>
        <td>${esc(treasuryMethodLabel(t.payment_method, moneyAccounts))}</td>
      </tr>`).join('') || '<tr><td colspan="5">لا توجد</td></tr>'}</tbody></table>
      <h2 style="font-size:${thermal ? 11 : 15}px;margin:12px 0 4px">مصاريف الخدمة (من الطلب)</h2>
      <table><thead><tr><th>نوع</th><th>الطلب</th><th>العميل</th><th>مصاريف الخدمة</th></tr></thead><tbody>${(selected.service_expense_breakdown || []).map((r) => `<tr>
        <td>${esc(moduleLabel(r.module_key))}</td>
        <td>${esc((r.request_title || '').slice(0, 80))}</td>
        <td>${esc(r.customer_name || '')}</td>
        <td>${formatMoneyDisplay(Number(r.service_expenses || 0))}</td>
      </tr>`).join('') || '<tr><td colspan="4">لا بيانات</td></tr>'}</tbody></table>
      <h2 style="font-size:${thermal ? 11 : 15}px;margin:12px 0 4px">مصروفات من الخزنة</h2>
      <table><thead><tr><th>تاريخ</th><th>قسم</th><th>البند</th><th>مبلغ</th><th>طريقة</th></tr></thead><tbody>${(selected.treasury_expenses || []).map((t) => `<tr>
        <td>${esc((t.transaction_date || '').toString().slice(0, 10))}</td>
        <td>${esc(t.section || '')}</td>
        <td>${esc((t.category || '').slice(0, 80))}</td>
        <td>${formatMoneyDisplay(Number(t.amount || 0))}</td>
        <td>${esc(treasuryMethodLabel(t.payment_method, moneyAccounts))}</td>
      </tr>`).join('') || '<tr><td colspan="5">لا توجد</td></tr>'}</tbody></table>
      <h2 style="font-size:${thermal ? 11 : 15}px;margin:12px 0 4px">مصروفات مسجّلة من الماليات (طلبات)</h2>
      <table><thead><tr><th>تاريخ</th><th>نوع</th><th>الطلب</th><th>البند</th><th>مبلغ</th></tr></thead><tbody>${expRows || '<tr><td colspan="5">لا توجد</td></tr>'}</tbody></table>
      <div class="sig">${esc(signatureLine || 'توقيع الموظف')}</div>
      <div class="footer">تساهيل — وثيقة تقفيل</div>
      ${akTechCreditHtml({ logoHeight: thermal ? 22 : 30, fontSize: thermal ? 9 : 11, marginTop: thermal ? 4 : 8 })}`
    if (!openPrint(`تقفيل ${selected.username}`, body, thermal)) {
      showToast?.('تعذر فتح معاينة الطباعة', 'error')
    }
  }

  const printDaySummary = () => {
    const thermal = paperSummary === 'thermal'
    const df = esc(report?.date_from || '')
    const dt = esc(report?.date_to || '')
    const br = esc(branchLabelAr(report?.branch))
    const rows = (report?.by_employee || []).map((r) => `<tr>
      <td>${esc(r.username)}</td>
      <td>${r.distinct_requests_count ?? 0}</td>
      <td>${formatMoneyDisplay(Number(r.payments_total || 0))}</td>
      <td>${formatMoneyDisplay(Number(r.expenses_total || 0))}</td>
      <td>${formatMoneyDisplay(Number(r.treasury_expenses_total || 0))}</td>
      <td>${formatMoneyDisplay(Number(r.net_handover || 0))}</td>
    </tr>`).join('')
    const t = report?.totals || {}
    const body = `
      <h1>صافي اليوم — جميع الحسابات</h1>
      <div class="meta">من ${df} إلى ${dt} — الفرع: ${br}</div>
      <p class="tot">إجمالي التحصيلات (سدادات + إيداعات خزنة): ${formatMoneyDisplay(Number(t.payments_total || 0))} ج.م</p>
      <p class="tot">تحصيل كاش الفترة: ${formatMoneyDisplay(Number(t.payments_cash_total || 0))} ج.م</p>
      <p class="tot">تحصيل بنك / فيزا الفترة: ${formatMoneyDisplay(Number(t.payments_bank_total || 0))} ج.م</p>
      ${accountLines(t)}
      <p class="tot">إجمالي مصاريف الخدمة (من الطلبات التي حصل عليها سداد): ${formatMoneyDisplay(Number(t.expenses_total || 0))} ج.م</p>
      <p class="tot">مصروفات من الخزنة: ${formatMoneyDisplay(Number(t.treasury_expenses_total || 0))} ج.م</p>
      <p class="tot">صافي الربح (تحصيل − مصاريف الخدمة − مصروفات الخزنة): ${formatMoneyDisplay(Number(t.net_profit || 0))} ج.م</p>
      <table><thead><tr><th>اسم الحساب</th><th>طلبات (بها سداد)</th><th>التحصيل</th><th>مصاريف الخدمة</th><th>مصروفات الخزنة</th><th>صافي التسليم</th></tr></thead><tbody>
      ${rows || '<tr><td colspan="6">لا بيانات</td></tr>'}
      </tbody></table>
      <div class="sig">${esc(signatureLine || '')}</div>
      <div class="footer">تساهيل — ملخص تقفيل يومي</div>
      ${akTechCreditHtml({ logoHeight: thermal ? 22 : 30, fontSize: thermal ? 9 : 11, marginTop: thermal ? 4 : 8 })}`
    if (!openPrint('صافي اليوم — تقفيل موظفين', body, thermal)) {
      showToast?.('تعذر فتح معاينة الطباعة', 'error')
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-cyan-500/30 bg-slate-900/40 p-4 flex flex-wrap gap-3 items-end">
        <div>
          <label className="block text-xs text-slate-400 mb-1">من تاريخ</label>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-400 mb-1">إلى تاريخ</label>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm"
          />
        </div>
        <div className="min-w-[12rem] flex-1 max-w-md">
          <label className="block text-xs text-slate-400 mb-1">حساب / موظف (للتفاصيل)</label>
          <select
            value={selectedUsername}
            onChange={(e) => setSelectedUsername(e.target.value)}
            className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm"
          >
            <option value="">— اختر حساباً —</option>
            {accountOptions.map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </div>
        <button
          type="button"
          onClick={() => { setDateFrom(todayStr()); setDateTo(todayStr()) }}
          className="px-3 py-2 rounded-lg text-sm bg-slate-700 text-white border border-slate-600"
        >
          اليوم
        </button>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="px-4 py-2 rounded-lg text-sm bg-cyan-600 hover:bg-cyan-500 text-white disabled:opacity-50"
        >
          تحديث
        </button>
        {loading && <LoadingSpinner size="sm" />}
      </div>

      <div className="rounded-xl border border-white/10 bg-slate-800/30 p-4">
        <label className="block text-xs text-slate-400 mb-1">سطر التوقيع في المطبوعة (يظهر في أسفل الورقة)</label>
        <input
          value={signatureLine}
          onChange={(e) => setSignatureLine(e.target.value)}
          placeholder="مثال: توقيع الموظف: ________________"
          className="w-full max-w-2xl border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm"
        />
      </div>

      <PeriodPaymentCards cash={periodCash} bank={periodBank} total={periodTotal} titlePrefix="تحصيل الفترة" />
      {accountNames.length > 0 && (
        <p className="text-sm text-emerald-300">
          {accountNames.map((name) => `${name}: ${formatMoneyDisplay(Number(report?.totals?.accounts?.[name] || 0))}`).join(' — ')}
        </p>
      )}

      <div className="rounded-xl border border-rose-500/40 bg-rose-100/90 p-4 max-w-md">
        <p className="text-xs font-semibold text-rose-800">مصروفات من الخزنة (الفترة)</p>
        <p className="text-2xl font-bold text-rose-900">{formatMoneyDisplay(periodTreasuryExp)}</p>
        <p className="text-[11px] text-rose-700/80 mt-1">إيداعات ومصروفات مباشرة من شاشة الخزنة — تُخصم من صافي التسليم</p>
      </div>

      <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/20 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <h2 className="text-lg font-bold text-emerald-200">صافي اليوم (كل الحسابات)</h2>
          <div className="flex flex-wrap gap-2 items-center">
            <label className="text-slate-300 text-sm flex items-center gap-1">
              <input type="radio" checked={paperSummary === 'a4'} onChange={() => setPaperSummary('a4')} />
              A4
            </label>
            <label className="text-slate-300 text-sm flex items-center gap-1">
              <input type="radio" checked={paperSummary === 'thermal'} onChange={() => setPaperSummary('thermal')} />
              حراري
            </label>
            <button
              type="button"
              onClick={printDaySummary}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium"
            >
              طباعة صافي اليوم
            </button>
          </div>
        </div>
        {report?.totals && (
          <div className="flex flex-wrap gap-4 text-sm text-slate-200 mb-3">
            <span>إجمالي التحصيلات: <strong className="text-emerald-300">{formatMoneyDisplay(Number(report.totals.payments_total || 0))}</strong> ج.م</span>
            <span>مصاريف الخدمة (من الطلبات): <strong className="text-rose-300">{formatMoneyDisplay(Number(report.totals.expenses_total || 0))}</strong> ج.م</span>
            <span>مصروفات الخزنة: <strong className="text-orange-300">{formatMoneyDisplay(Number(report.totals.treasury_expenses_total || 0))}</strong> ج.م</span>
            <span>صافي الربح: <strong className="text-cyan-300">{formatMoneyDisplay(Number(report.totals.net_profit || 0))}</strong> ج.م</span>
          </div>
        )}
        <DataTable
          columns={[
            { key: 'username', label: 'الحساب', render: (v) => v || '—' },
            { key: 'distinct_requests_count', label: 'طلبات (سداد)', render: (v) => v ?? 0 },
            { key: 'payments_total', label: 'التحصيل', render: (v) => formatMoneyDisplay(Number(v || 0)) },
            { key: 'payments_cash_total', label: 'كاش الفترة', render: (v) => formatMoneyDisplay(Number(v || 0)) },
            { key: 'payments_bank_total', label: 'بنك / فيزا الفترة', render: (v) => formatMoneyDisplay(Number(v || 0)) },
            ...accountNames.map((name) => ({ key: `account:${name}`, label: name, render: (_v, row) => formatMoneyDisplay(Number(row?.accounts?.[name] || 0)) })),
            { key: 'expenses_total', label: 'مصاريف الخدمة', render: (v) => formatMoneyDisplay(Number(v || 0)) },
            { key: 'treasury_expenses_total', label: 'مصروفات الخزنة', render: (v) => formatMoneyDisplay(Number(v || 0)) },
            { key: 'net_handover', label: 'صافي التسليم', render: (v) => <span className="font-semibold text-cyan-200">{formatMoneyDisplay(Number(v || 0))}</span> },
            {
              key: 'tx_actions',
              label: 'تفاصيل المعاملات',
              render: (_, row) => (
                <button
                  type="button"
                  onClick={() => openEmployeeTransactions(row?.username)}
                  className="px-2 py-1 rounded-md bg-indigo-600/90 hover:bg-indigo-500 text-white text-xs"
                >
                  عرض
                </button>
              ),
            },
          ]}
          data={report?.by_employee || []}
          emptyMessage={loading ? 'جاري التحميل...' : 'لا بيانات في هذه الفترة'}
        />
      </div>

      <div ref={detailsSectionRef} className="rounded-xl border border-indigo-500/35 bg-slate-900/40 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <h2 className="text-lg font-bold text-indigo-200">تفاصيل الموظف المختار</h2>
          <div className="flex flex-wrap gap-2 items-center">
            <label className="text-slate-300 text-sm flex items-center gap-1">
              <input type="radio" checked={paperDetail === 'a4'} onChange={() => setPaperDetail('a4')} />
              A4
            </label>
            <label className="text-slate-300 text-sm flex items-center gap-1">
              <input type="radio" checked={paperDetail === 'thermal'} onChange={() => setPaperDetail('thermal')} />
              حراري
            </label>
            <button
              type="button"
              onClick={printEmployeeDetail}
              disabled={!selected}
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium disabled:opacity-40"
            >
              طباعة تفاصيل الموظف
            </button>
          </div>
        </div>
        {!selected ? (
          <p className="text-slate-400 text-sm">اختر حساباً من القائمة أعلاه لعرض السدادات والمصروفات المسجّلة باسمه في الفترة.</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-4 text-sm text-slate-200 mb-4">
              <span>طلبات (فيها سداد مسجّل): <strong>{selected.distinct_requests_count ?? 0}</strong></span>
              <span>التحصيل: <strong className="text-emerald-300">{formatMoneyDisplay(Number(selected.payments_total || 0))}</strong> ج.م</span>
              {Number(selected.treasury_deposits_total || 0) > 0 ? (
                <span className="text-slate-400">إيداعات خزنة: <strong className="text-emerald-200">{formatMoneyDisplay(Number(selected.treasury_deposits_total || 0))}</strong> ج.م</span>
              ) : null}
              <span>مصاريف الخدمة (من الطلب): <strong className="text-rose-300">{formatMoneyDisplay(Number(selected.expenses_total || 0))}</strong> ج.م</span>
              <span>مصروفات الخزنة: <strong className="text-orange-300">{formatMoneyDisplay(Number(selected.treasury_expenses_total || 0))}</strong> ج.م</span>
              {Number(selected.finance_expenses_logged_total || 0) > 0 ? (
                <span className="text-slate-400">مصروفات مالية مسجّلة (منفصلة): <strong>{formatMoneyDisplay(Number(selected.finance_expenses_logged_total || 0))}</strong> ج.م</span>
              ) : null}
              <span>صافي يُتوقّع تسليمه: <strong className="text-cyan-300">{formatMoneyDisplay(Number(selected.net_handover || 0))}</strong> ج.م</span>
            </div>
            <PeriodPaymentCards
              cash={Number(selected.payments_cash_total || 0)}
              bank={Number(selected.payments_bank_total || 0)}
              total={Number(selected.payments_total || 0)}
              titlePrefix="تحصيل الموظف في الفترة"
              compact
            />
            {accountNames.length > 0 && (
              <p className="mb-3 text-sm text-emerald-300">
                {accountNames.map((name) => `${name}: ${formatMoneyDisplay(Number(selected.accounts?.[name] || 0))}`).join(' — ')}
              </p>
            )}
            <h3 className="text-slate-300 font-medium mb-2">سدادات طلبات</h3>
            <DataTable
              columns={[
                { key: 'payment_date', label: 'التاريخ', render: (v) => localDate(v) },
                { key: 'module_key', label: 'النوع', render: (v) => moduleLabel(v) },
                { key: 'request_title', label: 'الطلب', render: (v) => v || '—' },
                { key: 'customer_name', label: 'العميل', render: (v) => v || '—' },
                { key: 'amount', label: 'المبلغ', render: (v) => formatMoneyDisplay(Number(v || 0)) },
                { key: 'method', label: 'طريقة', render: (v) => v || '—' },
              ]}
              data={selected.payments || []}
              emptyMessage="لا سدادات في الفترة"
            />
            <h3 className="text-slate-300 font-medium mb-2 mt-6">مصاريف الخدمة (من بيانات الطلب)</h3>
            <DataTable
              columns={[
                { key: 'module_key', label: 'النوع', render: (v) => moduleLabel(v) },
                { key: 'request_title', label: 'الطلب', render: (v) => v || '—' },
                { key: 'customer_name', label: 'العميل', render: (v) => v || '—' },
                { key: 'service_expenses', label: 'مصاريف الخدمة', render: (v) => formatMoneyDisplay(Number(v || 0)) },
              ]}
              data={selected.service_expense_breakdown || []}
              emptyMessage="لا توجد طلبات بمصاريف خدمة في السدادات لهذا الحساب"
            />
            <h3 className="text-slate-300 font-medium mb-2 mt-6">إيداعات من الخزنة</h3>
            <DataTable
              columns={[
                { key: 'transaction_date', label: 'التاريخ', render: (v) => (v || '').toString().slice(0, 10) },
                { key: 'section', label: 'القسم', render: (v) => v || '—' },
                { key: 'category', label: 'البند', render: (v) => v || '—' },
                { key: 'amount', label: 'المبلغ', render: (v) => formatMoneyDisplay(Number(v || 0)) },
                { key: 'payment_method', label: 'طريقة', render: (v) => treasuryMethodLabel(v, moneyAccounts) },
              ]}
              data={selected.treasury_deposits || []}
              emptyMessage="لا إيداعات خزنة في الفترة"
            />
            <h3 className="text-slate-300 font-medium mb-2 mt-6">مصروفات من الخزنة</h3>
            <DataTable
              columns={[
                { key: 'transaction_date', label: 'التاريخ', render: (v) => (v || '').toString().slice(0, 10) },
                { key: 'section', label: 'القسم', render: (v) => v || '—' },
                { key: 'category', label: 'البند', render: (v) => v || '—' },
                { key: 'amount', label: 'المبلغ', render: (v) => formatMoneyDisplay(Number(v || 0)) },
                { key: 'payment_method', label: 'طريقة', render: (v) => treasuryMethodLabel(v, moneyAccounts) },
              ]}
              data={selected.treasury_expenses || []}
              emptyMessage="لا مصروفات خزنة في الفترة"
            />
            <h3 className="text-slate-300 font-medium mb-2 mt-6">مصروفات مسجّلة من الماليات (طلبات)</h3>
            <DataTable
              columns={[
                { key: 'expense_date', label: 'التاريخ', render: (v) => (v || '').toString().slice(0, 10) },
                { key: 'module_key', label: 'النوع', render: (v) => moduleLabel(v) },
                { key: 'request_title', label: 'الطلب', render: (v) => v || '—' },
                { key: 'expense_item', label: 'البند', render: (v) => v || '—' },
                { key: 'amount', label: 'المبلغ', render: (v) => formatMoneyDisplay(Number(v || 0)) },
              ]}
              data={selected.expenses || []}
              emptyMessage="لا مصروفات مالية مسجّلة في الفترة"
            />
          </>
        )}
      </div>

      <p className="text-slate-500 text-xs">
        التحصيل يشمل سدادات الطلبات + إيداعات الخزنة المباشرة (بدون تكرار سدادات الطلبات المرتبطة تلقائياً بالخزنة).
        عمود «مصاريف الخدمة» من بيانات الطلب. «مصروفات الخزنة» تُخصم من صافي التسليم.
        جدول «مصروفات مسجّلة من الماليات» للطلبات فقط ولا يُخصم من الصافي في الأعلى.
      </p>
    </div>
  )
}

function PeriodPaymentCards({ cash, bank, total, titlePrefix, compact = false }) {
  return (
    <div className={`grid grid-cols-1 md:grid-cols-3 gap-3 ${compact ? 'mb-4' : ''}`}>
      <div className="rounded-xl border border-emerald-500/40 bg-emerald-100/90 p-4">
        <p className="text-xs font-semibold text-emerald-800">{titlePrefix} كاش</p>
        <p className="text-2xl font-bold text-emerald-900">{formatMoneyDisplay(Number(cash || 0))}</p>
      </div>
      <div className="rounded-xl border border-sky-500/40 bg-sky-100/90 p-4">
        <p className="text-xs font-semibold text-sky-800">{titlePrefix} بنك / فيزا</p>
        <p className="text-2xl font-bold text-sky-900">{formatMoneyDisplay(Number(bank || 0))}</p>
      </div>
      <div className="rounded-xl border border-violet-500/40 bg-violet-100/90 p-4">
        <p className="text-xs font-semibold text-violet-800">{titlePrefix} الإجمالي</p>
        <p className="text-2xl font-bold text-violet-900">{formatMoneyDisplay(Number(total || 0))}</p>
      </div>
    </div>
  )
}

export default EmployeeClosingTab
