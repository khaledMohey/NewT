import { useCallback, useEffect, useMemo, useState } from 'react'
import BranchFilter from '../BranchFilter'
import LoadingSpinner from '../LoadingSpinner'
import FilterableReportTable, {
  applyReportColumnFilters,
  applyReportTextSearch,
  countActiveColumnFilters,
  countSearchFilteredRows,
  countTotalReportRows,
} from './FilterableReportTable'
import { useToast } from '../../contexts/ToastContext'
import {
  REPORT_TYPE_OPTIONS,
  loadDetailedReport,
  loadEmployeeUsernames,
} from '../../utils/detailedReportData'
import { openReportDocument } from '../../utils/reportDocument'
import { recomputeSummaryCards } from '../../utils/reportSummaryCards'
import { todayLocal } from '../../utils/localDate'

const todayStr = () => todayLocal()

const monthStartStr = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
}

const DetailedReportsPanel = () => {
  const { showToast } = useToast()
  const [branchFilter, setBranchFilter] = useState(null)
  const [fromDate, setFromDate] = useState(monthStartStr())
  const [toDate, setToDate] = useState(todayStr())
  const [search, setSearch] = useState('')
  const [searchAllColumns, setSearchAllColumns] = useState(true)
  const [reportType, setReportType] = useState('profit')
  const [employeeUsername, setEmployeeUsername] = useState('')
  const [employeeOptions, setEmployeeOptions] = useState([])
  const [loading, setLoading] = useState(false)
  const [reportData, setReportData] = useState(null)
  const [columnFilters, setColumnFilters] = useState({})

  const activeFilterCount = useMemo(
    () => countActiveColumnFilters(columnFilters),
    [columnFilters],
  )

  const searchFilteredData = useMemo(
    () => applyReportTextSearch(reportData, search, searchAllColumns),
    [reportData, search, searchAllColumns],
  )

  const filteredReportData = useMemo(
    () => applyReportColumnFilters(searchFilteredData, columnFilters),
    [searchFilteredData, columnFilters],
  )

  const displayedSummaryCards = useMemo(
    () => recomputeSummaryCards(reportData?.summaryCards, filteredReportData),
    [reportData?.summaryCards, filteredReportData],
  )

  const displayedProfitCards = useMemo(
    () => recomputeSummaryCards(reportData?.profitCards, filteredReportData),
    [reportData?.profitCards, filteredReportData],
  )

  const hasSummaryFilter = useMemo(() => {
    if (!reportData) return false
    const searchActive = !!String(search || '').trim()
    const filtersActive = activeFilterCount > 0
    if (!searchActive && !filtersActive) return false
    const origSummary = JSON.stringify((reportData.summaryCards || []).map((c) => c.value))
    const nextSummary = JSON.stringify((displayedSummaryCards || []).map((c) => c.value))
    const origProfit = JSON.stringify((reportData.profitCards || []).map((c) => c.value))
    const nextProfit = JSON.stringify((displayedProfitCards || []).map((c) => c.value))
    return origSummary !== nextSummary || origProfit !== nextProfit
  }, [reportData, search, activeFilterCount, displayedSummaryCards, displayedProfitCards])

  const searchResultHint = useMemo(() => {
    if (!String(search || '').trim() || !reportData) return ''
    const shown = countSearchFilteredRows(searchFilteredData)
    const total = countTotalReportRows(reportData)
    if (shown === total) return `نتائج البحث: ${shown} سجل`
    return `نتائج البحث: ${shown} من ${total} سجل`
  }, [search, reportData, searchFilteredData])

  const handleColumnFilterChange = useCallback((tableId, colKey, value) => {
    const k = `${tableId}::${colKey}`
    setColumnFilters((prev) => {
      const next = { ...prev }
      if (value == null || value === '') delete next[k]
      else next[k] = value
      return next
    })
  }, [])

  const clearColumnFilters = useCallback(() => setColumnFilters({}), [])

  const reportTitle = useMemo(
    () => REPORT_TYPE_OPTIONS.find((r) => r.id === reportType)?.label || 'تقرير',
    [reportType]
  )

  const loadEmployees = useCallback(async () => {
    try {
      const names = await loadEmployeeUsernames({ branchFilter, fromDate, toDate })
      setEmployeeOptions(names)
    } catch {
      setEmployeeOptions([])
    }
  }, [branchFilter, fromDate, toDate])

  const generateReport = useCallback(async () => {
    if (reportType === 'employee' && !employeeUsername.trim()) {
      showToast('اختر موظفاً لتقرير الموظف', 'error')
      return
    }
    setLoading(true)
    try {
      const data = await loadDetailedReport({
        reportType,
        branchFilter,
        fromDate,
        toDate,
        employeeUsername,
      })
      setReportData(data)
    } catch (e) {
      showToast(e?.message || 'تعذر تحميل التقرير', 'error')
      setReportData(null)
    } finally {
      setLoading(false)
    }
  }, [reportType, branchFilter, fromDate, toDate, employeeUsername, showToast])

  useEffect(() => {
    loadEmployees()
  }, [loadEmployees])

  useEffect(() => {
    generateReport()
  }, [reportType, branchFilter, fromDate, toDate])

  useEffect(() => {
    setColumnFilters({})
  }, [reportType])

  const tableColumns = useMemo(() => {
    if (searchFilteredData?.sections?.length) return []
    return (searchFilteredData?.columns || []).map((c) => ({
      key: c.key,
      label: c.label,
      headerClassName: c.headerClassName,
      cellClassName: c.cellClassName,
      filterType: c.filterType,
      filterChoices: c.filterChoices,
      render: (v) => <span className="text-slate-200">{v ?? '—'}</span>,
    }))
  }, [searchFilteredData])

  const cardToneClass = (tone, highlight) => {
    if (highlight) return 'border-emerald-400/40 bg-emerald-950/30'
    if (tone === 'expense') return 'border-rose-500/30 bg-rose-950/25'
    if (tone === 'income') return 'border-cyan-500/30 bg-cyan-950/25'
    return 'border-teal-500/20 bg-teal-950/20'
  }

  const cardLabelClass = (tone, highlight) => {
    if (highlight) return 'text-emerald-300/90'
    if (tone === 'expense') return 'text-rose-300/80'
    if (tone === 'income') return 'text-cyan-300/80'
    return 'text-teal-300/80'
  }

  const cardValueClass = (tone, highlight) => {
    if (highlight) return 'text-emerald-100'
    if (tone === 'expense') return 'text-rose-100'
    if (tone === 'income') return 'text-cyan-100'
    return 'text-teal-100'
  }

  const buildPrintPayload = () => ({
    companyName: 'تساهيل',
    reportTitle: `تقرير ${reportTitle}`,
    subtitle: filteredReportData?.subtitle || '',
    metaLines: [
      ...(filteredReportData?.metaLines || []),
      ...(filteredReportData?.profitFormulaNote ? [filteredReportData.profitFormulaNote] : []),
      ...(filteredReportData?.profitExplanation ? [`طريقة حساب الربح: ${filteredReportData.profitExplanation}`] : []),
      ...(activeFilterCount > 0 ? [`فلاتر الأعمدة النشطة: ${activeFilterCount}`] : []),
      ...(String(search || '').trim()
        ? [`بحث: «${search.trim()}» — ${searchAllColumns ? 'كل الأعمدة' : 'أعمدة رئيسية فقط'}`]
        : []),
    ],
    summaryCards: [
      ...(displayedSummaryCards || []),
      ...(displayedProfitCards || []),
    ],
    sections: filteredReportData?.sections?.length
      ? filteredReportData.sections
      : undefined,
    columns: filteredReportData?.sections?.length ? undefined : filteredReportData?.columns,
    rows: filteredReportData?.sections?.length ? undefined : filteredReportData?.rows,
  })

  const handlePrint = () => {
    if (!reportData) {
      showToast('حمّل التقرير أولاً', 'error')
      return
    }
    if (!openReportDocument(buildPrintPayload())) {
      showToast('تعذر فتح معاينة التقرير للطباعة', 'error')
    }
  }

  const handlePdf = () => {
    handlePrint()
    showToast('من نافذة الطباعة اختر «Save as PDF» أو «Microsoft Print to PDF»', 'info')
  }

  return (
    <div className="rounded-2xl border border-cyan-500/25 bg-slate-900/60 p-4 md:p-6 mb-8 print-hide">
      <div className="flex flex-wrap items-start justify-between gap-4 mb-5">
        <div>
          <h2 className="text-xl md:text-2xl font-bold text-white">التقارير التفصيلية</h2>
          <p className="text-slate-400 text-sm mt-1">
            اختر نوع التقرير والفترة — اضغط عنوان العمود: اختيارات / نطاق مبلغ / تاريخ — طباعة وPDF
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={clearColumnFilters}
              className="px-4 py-2 rounded-xl bg-rose-600/80 hover:bg-rose-600 text-white text-sm font-semibold border border-rose-500/40"
            >
              مسح الفلاتر ({activeFilterCount})
            </button>
          )}
          <button
            type="button"
            onClick={generateReport}
            disabled={loading}
            className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-semibold disabled:opacity-50"
          >
            {loading ? 'جاري التحميل…' : 'تحديث التقرير'}
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold"
          >
            طباعة
          </button>
          <button
            type="button"
            onClick={handlePdf}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold"
          >
            PDF
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 mb-4">
        <label className="flex flex-col gap-1">
          <span className="text-xs text-slate-400">نوع التقرير</span>
          <select
            value={reportType}
            onChange={(e) => setReportType(e.target.value)}
            className="border border-slate-600 rounded-xl px-3 py-2 bg-slate-800 text-white text-sm"
          >
            {REPORT_TYPE_OPTIONS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-slate-400">من تاريخ</span>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="border border-slate-600 rounded-xl px-3 py-2 bg-slate-800 text-white text-sm"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-slate-400">إلى تاريخ</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="border border-slate-600 rounded-xl px-3 py-2 bg-slate-800 text-white text-sm"
          />
        </label>
        <div className="flex flex-col gap-1">
          <span className="text-xs text-slate-400">الفرع</span>
          <BranchFilter value={branchFilter} onChange={setBranchFilter} />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-4">
        <label className="flex flex-col gap-1 md:col-span-2">
          <span className="text-xs text-slate-400">بحث في البيانات (فوري — بدون إعادة تحميل)</span>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="اكتب أي كلمة — يبحث في الأعمدة المعروضة"
            className="border border-slate-600 rounded-xl px-3 py-2 bg-slate-800 text-white text-sm"
          />
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-300 cursor-pointer md:col-span-2">
          <input
            type="checkbox"
            checked={searchAllColumns}
            onChange={(e) => setSearchAllColumns(e.target.checked)}
            className="rounded border-slate-500"
          />
          <span>بحث في <strong className="text-cyan-300">كل الأعمدة</strong> (التاريخ، المبلغ، رقم الايصال، الملاحظات…)</span>
        </label>
        {!searchAllColumns && (
          <p className="text-xs text-slate-500 md:col-span-2">
            بدون هذا الخيار: البحث في العميل، العنوان/البند، الموظف، رقم الايصال، الملاحظات، المصدر، النوع، طريقة الدفع فقط.
          </p>
        )}
        {searchResultHint && (
          <p className="text-xs text-cyan-300/90 md:col-span-2">{searchResultHint}</p>
        )}
        {reportType === 'employee' && (
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-400">الموظف</span>
            <select
              value={employeeUsername}
              onChange={(e) => setEmployeeUsername(e.target.value)}
              className="border border-slate-600 rounded-xl px-3 py-2 bg-slate-800 text-white text-sm"
            >
              <option value="">— اختر موظف —</option>
              {employeeOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {loading && (
        <div className="py-8">
          <LoadingSpinner />
        </div>
      )}

      {!loading && reportData && (
        <>
          {displayedSummaryCards?.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
              {hasSummaryFilter && (
                <p className="text-xs text-cyan-300/90 sm:col-span-3 text-center">
                  الأرقام أدناه محسوبة من السجلات المعروضة بعد البحث والفلاتر
                </p>
              )}
              {displayedSummaryCards.map((c) => (
                <div
                  key={c.label}
                  data-tone={c.highlight ? 'highlight' : c.tone || 'default'}
                  className={`report-summary-card rounded-xl border p-3 text-center ${cardToneClass(c.tone, c.highlight)}`}
                >
                  <p className={`report-summary-card__label text-xs ${cardLabelClass(c.tone, c.highlight)}`}>{c.label}</p>
                  <p className={`report-summary-card__value text-lg font-bold ${cardValueClass(c.tone, c.highlight)}`}>{c.value}</p>
                </div>
              ))}
            </div>
          )}

          {reportData.profitExplanation && (
            <div className="rounded-xl border border-amber-500/25 bg-amber-950/20 p-4 mb-4 text-sm text-amber-100/90 leading-relaxed">
              <p className="text-xs font-semibold text-amber-300/90 mb-1">كيف يُحسب الربح؟</p>
              {reportData.profitFormulaNote && (
                <p className="text-xs text-amber-200/80 mb-2">{reportData.profitFormulaNote}</p>
              )}
              <p className="font-mono text-xs sm:text-sm break-words">{reportData.profitExplanation}</p>
            </div>
          )}

          {displayedProfitCards?.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-5">
              {displayedProfitCards.map((c) => (
                <div
                  key={c.label}
                  data-tone={c.highlight ? 'highlight' : c.tone || 'default'}
                  className={`report-summary-card rounded-xl border p-3 text-center ${cardToneClass(c.tone, c.highlight)}`}
                >
                  <p className={`report-summary-card__label text-xs ${cardLabelClass(c.tone, c.highlight)}`}>{c.label}</p>
                  <p className={`report-summary-card__value text-xl font-bold ${cardValueClass(c.tone, c.highlight)}`}>{c.value}</p>
                </div>
              ))}
            </div>
          )}

          {searchFilteredData?.sections?.length > 0 ? (
            <div className="space-y-6">
              {searchFilteredData.sections.map((sec, secIdx) => {
                const filteredSec = filteredReportData?.sections?.[secIdx]
                return (
                <div key={sec.title}>
                  <h3 className="text-base font-bold text-cyan-200 mb-2 border-b border-slate-700 pb-1">
                    {sec.title}
                    {filteredSec?.rows?.length != null && (
                      <span className="text-slate-400 text-sm font-normal mr-2">({filteredSec.rows.length})</span>
                    )}
                  </h3>
                  <FilterableReportTable
                    tableId={`sec-${secIdx}`}
                    columns={(sec.columns || []).map((c) => ({
                      key: c.key,
                      label: c.label,
                      headerClassName: c.headerClassName,
                      cellClassName: c.cellClassName,
                      filterType: c.filterType,
                      filterChoices: c.filterChoices,
                      render: (v) => <span>{v ?? '—'}</span>,
                    }))}
                    data={sec.rows || []}
                    columnFilters={columnFilters}
                    onColumnFilterChange={handleColumnFilterChange}
                    emptyMessage="لا بيانات مطابقة"
                  />
                </div>
                )
              })}
            </div>
          ) : (
            <FilterableReportTable
              tableId="main"
              columns={tableColumns}
              data={searchFilteredData?.rows || []}
              columnFilters={columnFilters}
              onColumnFilterChange={handleColumnFilterChange}
              emptyMessage={String(search || '').trim() ? 'لا نتائج مطابقة للبحث' : 'لا بيانات في الفترة'}
            />
          )}
        </>
      )}
    </div>
  )
}

export default DetailedReportsPanel
