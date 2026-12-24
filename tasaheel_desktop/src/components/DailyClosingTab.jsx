import { useCallback, useEffect, useMemo, useState } from 'react'
import DataTable from './DataTable'
import LoadingSpinner from './LoadingSpinner'
import { getEmployeeClosingReport, getPaymentAccounts, getTreasurySummary, getTreasuryTransactions } from '../api/dataApi'
import { branchLabelShortAr } from '../utils/branchLabels'
import { accountMethodLabel } from '../utils/paymentMethods'
import { excludeRequestExpenseRows } from '../utils/requestExpenseRows'
import { formatMoneyDisplay } from '../utils/numberFormat'
import { localDate, todayLocal } from '../utils/localDate'
const todayStr = () => todayLocal()
const money = (v) => formatMoneyDisplay(Number(v || 0))
const normDate = localDate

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
const paymentMethodLabel = (m) => accountMethodLabel(m) || (m === 'cash' ? 'كاش' : m === 'bank' ? 'بنك' : 'غير محدد')
const branchLabelAr = (b) => {
  if (!b) return 'كل الفروع'
  return branchLabelShortAr(b) || b
}

const DailyClosingTab = ({ branchFilter, showToast }) => {
  const [dateFrom, setDateFrom] = useState(todayStr)
  const [dateTo, setDateTo] = useState(todayStr)
  const [loading, setLoading] = useState(false)
  const [treasurySummary, setTreasurySummary] = useState(null)
  const [treasuryTransactions, setTreasuryTransactions] = useState([])
  const [requestPayments, setRequestPayments] = useState([])
  const [requestExpenses, setRequestExpenses] = useState([])
  const [closingReport, setClosingReport] = useState(null)
  const [accounts, setAccounts] = useState([])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [trx, summary, reportBase, accountRows] = await Promise.all([
        getTreasuryTransactions('', branchFilter),
        getTreasurySummary(branchFilter),
        getEmployeeClosingReport({ dateFrom, dateTo, username: '', branchFilter }),
        getPaymentAccounts(branchFilter),
      ])
      setAccounts(accountRows.filter((a) => !a.builtin))

      const usersWithActivity = (reportBase?.by_employee || [])
        .filter((x) => Number(x?.payments_total || 0) > 0 || Number(x?.expenses_total || 0) > 0)
        .map((x) => x.username)

      const details = await Promise.all(
        usersWithActivity.map((u) =>
          getEmployeeClosingReport({ dateFrom, dateTo, username: u, branchFilter }).catch(() => null)
        )
      )

      const payMap = new Map()
      details.forEach((r) => {
        const selected = r?.selected
        if (!selected) return
        ;(selected.payments || []).forEach((p) => {
          const key = String(p.id || `${p.module_key}-${p.request_id}-${p.payment_date}-${p.amount}`)
          if (!payMap.has(key)) payMap.set(key, p)
        })
      })

      setTreasuryTransactions(Array.isArray(trx) ? trx : [])
      setTreasurySummary(summary || null)
      setClosingReport(reportBase || null)
      setRequestPayments(Array.from(payMap.values()))
      // every expense in the period, including ones by users with no collections
      setRequestExpenses(reportBase?.expenses || [])
    } catch (err) {
      showToast?.(err?.message || 'تعذر تحميل تقفيل اليوم', 'error')
    } finally {
      setLoading(false)
    }
  }, [branchFilter, dateFrom, dateTo, showToast])

  useEffect(() => { load() }, [load])

  const inRange = useCallback((v) => {
    const d = normDate(v)
    if (!d) return false
    if (dateFrom && d < dateFrom) return false
    if (dateTo && d > dateTo) return false
    return true
  }, [dateFrom, dateTo])

  const treasuryIn = useMemo(
    () => treasuryTransactions.filter((t) => t.transaction_type === 'deposit' && inRange(t.transaction_date || t.created_at)),
    [treasuryTransactions, inRange]
  )
  const treasuryOut = useMemo(
    () => treasuryTransactions.filter((t) => t.transaction_type === 'expense' && inRange(t.transaction_date || t.created_at)),
    [treasuryTransactions, inRange]
  )

  // A request expense also has a treasury row; count that money once, under request expenses.
  const otherTreasuryOut = useMemo(() => excludeRequestExpenseRows(treasuryOut, requestExpenses), [treasuryOut, requestExpenses])

  const totals = useMemo(() => {
    const reqIn = requestPayments.reduce((s, r) => s + Number(r.amount || 0), 0)
    const trIn = treasuryIn.reduce((s, r) => s + Number(r.amount || 0), 0)
    const reqOut = requestExpenses.reduce((s, r) => s + Number(r.amount || 0), 0)
    const trOut = otherTreasuryOut.rows.reduce((s, r) => s + Number(r.amount || 0), 0)
    const cashTrIn = treasuryIn.filter((r) => r.payment_method === 'cash').reduce((s, r) => s + Number(r.amount || 0), 0)
    const bankTrIn = treasuryIn.filter((r) => r.payment_method === 'bank').reduce((s, r) => s + Number(r.amount || 0), 0)
    const cashTrOut = treasuryOut.filter((r) => r.payment_method === 'cash').reduce((s, r) => s + Number(r.amount || 0), 0)
    const bankTrOut = treasuryOut.filter((r) => r.payment_method === 'bank').reduce((s, r) => s + Number(r.amount || 0), 0)
    // only expenses with no treasury row: the others are already in cashTrOut / bankTrOut
    const unknownReqOut = otherTreasuryOut.unmatched.reduce((s, r) => s + Number(r.amount || 0), 0)
    const sumFor = (rows, code) => rows.filter((r) => r.payment_method === code).reduce((s, r) => s + Number(r.amount || 0), 0)
    const accountRows = accounts
      .map((a) => ({ code: a.code, name: a.name, in: sumFor(treasuryIn, a.code), out: sumFor(treasuryOut, a.code), now: Number(a.balance || 0) }))
      .filter((a) => a.in || a.out || a.now)
    const cashDelta = cashTrIn - cashTrOut - unknownReqOut
    const bankDelta = bankTrIn - bankTrOut
    return {
      reqIn, trIn, reqOut, trOut,
      totalIn: trIn,
      totalOut: reqOut + trOut,
      net: trIn - (reqOut + trOut),
      cashPeriodIn: cashTrIn,
      bankPeriodIn: bankTrIn,
      cashDelta, bankDelta,
      accountRows,
      accountPeriodIn: accountRows.reduce((s, a) => s + a.in, 0),
      expectedCashNow: Number(treasurySummary?.total_cash || 0),
      expectedBankNow: Number(treasurySummary?.total_bank || 0),
    }
  }, [requestPayments, treasuryIn, requestExpenses, treasuryOut, otherTreasuryOut, treasurySummary, accounts])

  const printA4 = () => {
    const payload = document.getElementById('daily-closing-print-root')
    if (!payload) return
    window.print()
  }

  return (
    <div className="space-y-6">
      <style>{`
        @page { size: A4; margin: 10mm; }
        @media print {
          .daily-closing-no-print { display: none !important; }
          #daily-closing-print-root, #daily-closing-print-root * { color: #0f172a !important; }
          #daily-closing-print-root .daily-print-card { background: #f8fafc !important; border-color: #cbd5e1 !important; }
          #daily-closing-print-root .daily-print-avoid { break-inside: avoid; page-break-inside: avoid; }
          * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        }
      `}</style>

      <div className="daily-closing-no-print rounded-xl border border-cyan-500/30 bg-slate-900/40 p-4 flex flex-wrap gap-3 items-end">
        <div>
          <label className="block text-xs text-slate-400 mb-1">من تاريخ</label>
          <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm" />
        </div>
        <div>
          <label className="block text-xs text-slate-400 mb-1">إلى تاريخ</label>
          <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm" />
        </div>
        <button type="button" onClick={() => { setDateFrom(todayStr()); setDateTo(todayStr()) }} className="px-3 py-2 rounded-lg text-sm bg-slate-700 text-white border border-slate-600">اليوم</button>
        <button type="button" onClick={load} disabled={loading} className="px-4 py-2 rounded-lg text-sm bg-cyan-600 hover:bg-cyan-500 text-white disabled:opacity-50">تحديث</button>
        <button type="button" onClick={printA4} className="px-4 py-2 rounded-lg text-sm bg-emerald-600 hover:bg-emerald-500 text-white">طباعة تقرير A4</button>
        {loading && <LoadingSpinner size="sm" />}
      </div>

      <div id="daily-closing-print-root" className="space-y-4">
        <div className="daily-print-card daily-print-avoid rounded-xl border border-emerald-500/35 bg-emerald-50/90 p-4">
          <h2 className="text-lg font-bold text-emerald-800 mb-2">تقفيل اليوم</h2>
          <p className="text-sm text-slate-700">الفترة: {dateFrom} إلى {dateTo} — الفرع: {branchLabelAr(branchFilter)}</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-3">
            <div className="rounded-lg border border-cyan-500/40 bg-cyan-100/90 p-3">
              <p className="text-xs font-semibold text-cyan-800">إجمالي الداخل اليوم</p>
              <p className="text-2xl font-bold text-cyan-900">{money(totals.totalIn)}</p>
            </div>
            <div className="rounded-lg border border-rose-500/40 bg-rose-100/90 p-3">
              <p className="text-xs font-semibold text-rose-800">إجمالي الخارج اليوم</p>
              <p className="text-2xl font-bold text-rose-900">{money(totals.totalOut)}</p>
            </div>
            <div className="rounded-lg border border-violet-500/40 bg-violet-100/90 p-3">
              <p className="text-xs font-semibold text-violet-800">صافي إيراد اليوم</p>
              <p className="text-2xl font-bold text-violet-900">{money(totals.net)}</p>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-3">
            <div className="rounded-lg border border-emerald-500/40 bg-emerald-100/90 p-3">
              <p className="text-xs font-semibold text-emerald-800">تحصيل كاش الفترة</p>
              <p className="text-2xl font-bold text-emerald-900">{money(totals.cashPeriodIn)}</p>
            </div>
            <div className="rounded-lg border border-sky-500/40 bg-sky-100/90 p-3">
              <p className="text-xs font-semibold text-sky-800">تحصيل بنك / فيزا الفترة</p>
              <p className="text-2xl font-bold text-sky-900">{money(totals.bankPeriodIn)}</p>
            </div>
            <div className="rounded-lg border border-violet-500/40 bg-violet-100/90 p-3">
              <p className="text-xs font-semibold text-violet-800">إجمالي تحصيل الفترة</p>
              <p className="text-2xl font-bold text-violet-900">{money(Number(totals.cashPeriodIn || 0) + Number(totals.bankPeriodIn || 0) + totals.accountPeriodIn)}</p>
            </div>
          </div>
          {totals.accountRows.map((a) => (
            <p key={a.code} className="mt-2 text-sm text-slate-700">
              <strong>{a.name}</strong> — داخل: {money(a.in)} | خارج: {money(a.out)} | الرصيد الحالي: {money(a.now)}
            </p>
          ))}
        </div>

        <div className="daily-print-card daily-print-avoid rounded-xl border border-emerald-500/30 bg-slate-900/40 p-4">
          <h3 className="text-base font-bold text-emerald-200 mb-2">الداخل — حركات إيداع الخزنة</h3>
          <DataTable
            columns={[
              { key: 'transaction_date', label: 'التاريخ', render: (v) => normDate(v) },
              { key: 'category', label: 'البند', render: (v) => v || '—' },
              { key: 'payment_method', label: 'الوسيلة', render: (v) => paymentMethodLabel(v) },
              { key: 'notes', label: 'ملاحظات', render: (v) => v || '—' },
              { key: 'amount', label: 'المبلغ', render: (v) => money(v) },
            ]}
            data={treasuryIn}
            emptyMessage={loading ? 'جاري التحميل...' : 'لا توجد إيداعات خزنة في الفترة'}
          />
          <p className="text-sm text-emerald-300 mt-2">إجمالي إيداعات الخزنة: <strong>{money(totals.trIn)}</strong></p>
        </div>

        <div className="daily-print-card daily-print-avoid rounded-xl border border-amber-500/30 bg-slate-900/40 p-4">
          <h3 className="text-base font-bold text-amber-200 mb-2">الخارج — مصروفات الطلبات</h3>
          <DataTable
            columns={[
              { key: 'expense_date', label: 'التاريخ', render: (v) => normDate(v) },
              { key: 'module_key', label: 'النوع', render: (v) => moduleLabel(v) },
              { key: 'request_title', label: 'الطلب', render: (v) => v || '—' },
              { key: 'expense_item', label: 'البند', render: (v) => v || '—' },
              { key: 'amount', label: 'المبلغ', render: (v) => money(v) },
            ]}
            data={requestExpenses}
            emptyMessage={loading ? 'جاري التحميل...' : 'لا توجد مصروفات طلبات في الفترة'}
          />
          <p className="text-sm text-amber-300 mt-2">إجمالي مصروفات الطلبات: <strong>{money(totals.reqOut)}</strong></p>
        </div>

        <div className="daily-print-card daily-print-avoid rounded-xl border border-rose-500/30 bg-slate-900/40 p-4">
          <h3 className="text-base font-bold text-rose-200 mb-2">الخارج — حركات مصروف الخزنة (بدون مصروفات الطلبات)</h3>
          <DataTable
            columns={[
              { key: 'transaction_date', label: 'التاريخ', render: (v) => normDate(v) },
              { key: 'category', label: 'البند', render: (v) => v || '—' },
              { key: 'payment_method', label: 'الوسيلة', render: (v) => paymentMethodLabel(v) },
              { key: 'notes', label: 'ملاحظات', render: (v) => v || '—' },
              { key: 'amount', label: 'المبلغ', render: (v) => money(v) },
            ]}
            data={otherTreasuryOut.rows}
            emptyMessage={loading ? 'جاري التحميل...' : 'لا توجد مصروفات خزنة في الفترة'}
          />
          <p className="text-sm text-rose-300 mt-2">إجمالي مصروفات الخزنة: <strong>{money(totals.trOut)}</strong></p>
        </div>

        <div className="daily-print-card daily-print-avoid rounded-xl border border-violet-500/40 bg-violet-950/20 p-4">
          <h3 className="text-base font-bold text-violet-200 mb-3">ريسيت تقفيل اليوم (ملخص نهائي)</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
            <div className="rounded-lg border border-slate-500/30 p-3 bg-slate-800/30">
              <p>داخل اليوم = إيداعات الخزنة فقط ({money(totals.trIn)})</p>
              <p className="mt-1">خارج اليوم = مصروفات الطلبات ({money(totals.reqOut)}) + مصروفات الخزنة ({money(totals.trOut)})</p>
              <p className="mt-1 font-bold">صافي اليوم = {money(totals.net)}</p>
            </div>
            <div className="rounded-lg border border-slate-500/30 p-3 bg-slate-800/30">
              <p>صافي حركة كاش (تقريبي) اليوم: <strong>{money(totals.cashDelta)}</strong></p>
              <p className="mt-1">صافي حركة بنك اليوم: <strong>{money(totals.bankDelta)}</strong></p>
              <p className="mt-2">تحصيل كاش الفترة: <strong>{money(totals.cashPeriodIn)}</strong></p>
              <p>تحصيل بنك / فيزا الفترة: <strong>{money(totals.bankPeriodIn)}</strong></p>
            </div>
          </div>
          <p className="text-xs text-slate-400 mt-3">
            ملاحظة: كاش/بنك الفترة هنا من حركات إيداع الخزنة داخل الفترة المختارة، وليس رصيد الخزنة الحالي.
          </p>
        </div>
      </div>
    </div>
  )
}

export default DailyClosingTab
