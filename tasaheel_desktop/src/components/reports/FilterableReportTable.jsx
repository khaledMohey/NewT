import { useEffect, useMemo, useRef, useState } from 'react'
import { formatMoneyDisplay } from '../../utils/numberFormat'
import { localDate } from '../../utils/localDate'

export const filterKey = (tableId, colKey) => `${tableId}::${colKey}`

const NUMBER_COLUMN_KEYS = new Set([
  'amount', 'price', 'paid', 'remaining', 'balance', 'cash', 'bank', 'total', 'worked', 'late',
  'net', 'service_expenses',
])

const TOTAL_EXCLUDE_COLUMN_KEYS = new Set(['balance', 'worked', 'late'])

const DATE_COLUMN_KEYS = new Set(['date'])

const emptyChoiceFilter = () => ({ type: 'choice', values: [] })
const emptyNumberFilter = () => ({ type: 'number', min: '', max: '' })
const emptyDateFilter = () => ({ type: 'date', mode: 'exact', date: '', from: '', to: '' })

export const inferColumnFilterType = (colKey) => {
  const k = String(colKey || '').toLowerCase()
  if (DATE_COLUMN_KEYS.has(k)) return 'date'
  if (NUMBER_COLUMN_KEYS.has(k)) return 'number'
  return 'choice'
}

export const isNumericReportColumn = (col) => {
  const key = col?.key
  if (!key) return false
  if (col?.filterType === 'number') return true
  if (col?.filterType && col.filterType !== 'number') return false
  return inferColumnFilterType(key) === 'number'
}

export const isSummableReportColumn = (col) => {
  if (col?.summable === false) return false
  if (!isNumericReportColumn(col)) return false
  return !TOTAL_EXCLUDE_COLUMN_KEYS.has(String(col.key || '').toLowerCase())
}

export const formatReportColumnTotal = (sum) => {
  if (sum == null || Number.isNaN(sum)) return '—'
  return formatMoneyDisplay((Math.round(sum * 100) / 100))
}

export const computeColumnTotals = (rows, columns) => {
  const totals = {}
  const cols = (columns || []).filter(isSummableReportColumn)
  for (const col of cols) totals[col.key] = 0
  for (const row of rows || []) {
    for (const col of cols) {
      const n = parseNumberCell(row?.[col.key])
      if (!Number.isNaN(n)) totals[col.key] += n
    }
  }
  for (const col of cols) {
    totals[col.key] = Math.round(totals[col.key] * 100) / 100
  }
  return totals
}

const parseDateCell = (value) => {
  if (!value) return ''
  const s = String(value).trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  try {
    const d = new Date(s)
    if (!Number.isNaN(d.getTime())) return localDate(d)
  } catch (_) {}
  return ''
}

const parseNumberCell = (value) => {
  const s = String(value ?? '').replace(/,/g, '').trim()
  if (!s || s === '—' || s === '-') return NaN
  const n = Number(s)
  return Number.isNaN(n) ? NaN : n
}

const cellDisplayValue = (value) => {
  const s = String(value ?? '').trim()
  return s || '—'
}

export const getColumnUniqueValues = (rows, colKey, filterChoices = null) => {
  const seen = new Set()
  if (Array.isArray(filterChoices) && filterChoices.length) {
    filterChoices.forEach((v) => seen.add(String(v)))
  }
  for (const row of rows || []) {
    seen.add(cellDisplayValue(row?.[colKey]))
  }
  return [...seen].sort((a, b) => a.localeCompare(b, 'ar'))
}

export const isColumnFilterActive = (filter) => {
  if (!filter) return false
  if (typeof filter === 'string') return !!String(filter).trim()
  if (filter.type === 'choice') return Array.isArray(filter.values) && filter.values.length > 0
  if (filter.type === 'number') {
    return String(filter.min ?? '').trim() !== '' || String(filter.max ?? '').trim() !== ''
  }
  if (filter.type === 'date') {
    if (filter.mode === 'range') return !!(filter.from || filter.to)
    return !!filter.date
  }
  return false
}

export const columnFilterSummary = (filter) => {
  if (!isColumnFilterActive(filter)) return ''
  if (typeof filter === 'string') return filter
  if (filter.type === 'choice') {
    const n = filter.values?.length || 0
    return n === 1 ? filter.values[0] : `${n} اختيارات`
  }
  if (filter.type === 'number') {
    const min = String(filter.min ?? '').trim()
    const max = String(filter.max ?? '').trim()
    if (min && max) return `${min} — ${max}`
    if (min) return `من ${min}`
    if (max) return `حتى ${max}`
  }
  if (filter.type === 'date') {
    if (filter.mode === 'range') {
      const from = filter.from || '…'
      const to = filter.to || '…'
      return `${from} → ${to}`
    }
    return filter.date || ''
  }
  return ''
}

const rowMatchesFilter = (row, colKey, filter, filterType) => {
  if (!isColumnFilterActive(filter)) return true
  const raw = row?.[colKey]

  if (filterType === 'choice' || filter.type === 'choice') {
    const values = filter.values || []
    return values.includes(cellDisplayValue(raw))
  }

  if (filterType === 'number' || filter.type === 'number') {
    const n = parseNumberCell(raw)
    if (Number.isNaN(n)) return false
    const minStr = String(filter.min ?? '').trim()
    const maxStr = String(filter.max ?? '').trim()
    if (minStr !== '') {
      const min = Number(minStr)
      if (!Number.isNaN(min) && n < min) return false
    }
    if (maxStr !== '') {
      const max = Number(maxStr)
      if (!Number.isNaN(max) && n > max) return false
    }
    return true
  }

  if (filterType === 'date' || filter.type === 'date') {
    const d = parseDateCell(raw)
    if (!d) return false
    if (filter.mode === 'exact') {
      return !!filter.date && d === filter.date
    }
    if (filter.from && d < filter.from) return false
    if (filter.to && d > filter.to) return false
    return true
  }

  return true
}

export const filterReportRows = (rows, tableId, columns, columnFilters = {}) => {
  const list = Array.isArray(rows) ? rows : []
  const cols = Array.isArray(columns) ? columns : []
  const activeCols = cols.filter((c) => isColumnFilterActive(columnFilters[filterKey(tableId, c.key)]))
  if (!activeCols.length) return list
  return list.filter((row) =>
    activeCols.every((c) => {
      const fk = filterKey(tableId, c.key)
      const filter = columnFilters[fk]
      const filterType = c.filterType || inferColumnFilterType(c.key)
      return rowMatchesFilter(row, c.key, filter, filterType)
    }),
  )
}

export const applyReportColumnFilters = (reportData, columnFilters = {}) => {
  if (!reportData) return reportData
  if (reportData.sections?.length) {
    return {
      ...reportData,
      sections: reportData.sections.map((sec, i) => ({
        ...sec,
        rows: filterReportRows(sec.rows, `sec-${i}`, sec.columns, columnFilters),
      })),
    }
  }
  return {
    ...reportData,
    rows: filterReportRows(reportData.rows, 'main', reportData.columns, columnFilters),
  }
}

export const countActiveColumnFilters = (columnFilters = {}) =>
  Object.values(columnFilters).filter((f) => isColumnFilterActive(f)).length

const LIMITED_SEARCH_KEYS = new Set([
  'customer', 'title', 'employee', 'receipt_number', 'category', 'notes', 'status',
  'customer_name', 'label', 'item', 'source', 'type', 'method', 'name', 'section',
])

export const rowMatchesReportSearch = (row, columns, search, searchAllColumns = true) => {
  const s = String(search || '').trim().toLowerCase()
  if (!s || !row) return true
  if (searchAllColumns) {
    const keys = columns?.length ? columns.map((c) => c.key) : Object.keys(row)
    return keys.some((key) => String(row[key] ?? '').toLowerCase().includes(s))
  }
  const keys = columns?.length ? columns.map((c) => c.key) : Object.keys(row)
  return keys.some((key) => {
    if (!LIMITED_SEARCH_KEYS.has(key)) return false
    return String(row[key] ?? '').toLowerCase().includes(s)
  })
}

export const applyReportTextSearch = (reportData, search, searchAllColumns = true) => {
  if (!reportData) return reportData
  if (!String(search || '').trim()) return reportData
  if (reportData.sections?.length) {
    return {
      ...reportData,
      sections: reportData.sections.map((sec) => ({
        ...sec,
        rows: (sec.rows || []).filter((row) => rowMatchesReportSearch(row, sec.columns, search, searchAllColumns)),
      })),
    }
  }
  return {
    ...reportData,
    rows: (reportData.rows || []).filter((row) => rowMatchesReportSearch(row, reportData.columns, search, searchAllColumns)),
  }
}

export const countSearchFilteredRows = (reportData) => {
  if (!reportData) return 0
  if (reportData.sections?.length) {
    return reportData.sections.reduce((n, sec) => n + (sec.rows?.length || 0), 0)
  }
  return (reportData.rows || []).length
}

export const countTotalReportRows = (reportData) => {
  if (!reportData) return 0
  if (reportData.sections?.length) {
    return reportData.sections.reduce((n, sec) => n + (sec.rows?.length || 0), 0)
  }
  return (reportData.rows || []).length
}

const FilterableReportTable = ({
  tableId = 'main',
  columns = [],
  data = [],
  filterSourceData = null,
  preFiltered = false,
  columnFilters = {},
  onColumnFilterChange,
  emptyMessage = 'لا توجد بيانات',
  getRowTitle,
}) => {
  const [openCol, setOpenCol] = useState(null)
  const [draft, setDraft] = useState(null)
  const popoverRef = useRef(null)

  const tableColumns = useMemo(
    () =>
      (columns || []).map((c) => ({
        key: c.key,
        label: c.label,
        headerClassName: c.headerClassName,
        cellClassName: c.cellClassName,
        filterType: c.filterType || inferColumnFilterType(c.key),
        filterChoices: c.filterChoices,
        filterable: c.filterable !== false,
        render: c.render || ((v) => <span className="text-slate-200">{v ?? '—'}</span>),
      })),
    [columns],
  )

  const sourceRows = filterSourceData ?? data

  const filteredData = useMemo(
    () => (preFiltered ? data : filterReportRows(data, tableId, tableColumns, columnFilters)),
    [data, tableId, tableColumns, columnFilters, preFiltered],
  )

  const fullyFilteredCount = useMemo(
    () => filterReportRows(sourceRows, tableId, tableColumns, columnFilters).length,
    [sourceRows, tableId, tableColumns, columnFilters],
  )

  const columnTotals = useMemo(
    () => computeColumnTotals(filteredData, tableColumns),
    [filteredData, tableColumns],
  )

  const hasAnyColumnTotal = useMemo(
    () => tableColumns.some((col) => isSummableReportColumn(col) && filteredData.length > 0),
    [tableColumns, filteredData.length],
  )

  const openFilter = (col) => {
    const fk = filterKey(tableId, col.key)
    const existing = columnFilters[fk]
    const type = col.filterType
    if (existing && typeof existing === 'object' && existing.type) {
      setDraft({ ...existing })
    } else if (type === 'number') {
      setDraft(emptyNumberFilter())
    } else if (type === 'date') {
      setDraft(emptyDateFilter())
    } else {
      setDraft(emptyChoiceFilter())
    }
    setOpenCol(col.key)
  }

  const applyFilter = (colKey, filterType) => {
    onColumnFilterChange?.(tableId, colKey, isColumnFilterActive(draft) ? draft : null)
    setOpenCol(null)
  }

  const clearColFilter = (colKey) => {
    onColumnFilterChange?.(tableId, colKey, null)
    setOpenCol(null)
    setDraft(null)
  }

  useEffect(() => {
    if (!openCol) return undefined
    const onDoc = (e) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target)) setOpenCol(null)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [openCol])

  const renderFilterPanel = (col) => {
    const fk = filterKey(tableId, col.key)
    const active = isColumnFilterActive(columnFilters[fk])
    const type = col.filterType
    const uniqueValues = type === 'choice' ? getColumnUniqueValues(sourceRows, col.key, col.filterChoices) : []

    if (type === 'number') {
      const d = draft?.type === 'number' ? draft : emptyNumberFilter()
      return (
        <>
          <p className="text-[11px] text-slate-400 mb-2">نطاق مبلغ — من / إلى</p>
          <div className="grid grid-cols-2 gap-2 mb-3">
            <label className="flex flex-col gap-1 text-xs text-slate-400">
              من
              <input
                type="number"
                step="0.01"
                value={d.min}
                onChange={(e) => setDraft({ ...d, type: 'number', min: e.target.value })}
                className="border border-slate-600 rounded-lg px-2 py-1.5 bg-slate-800 text-white text-sm"
                placeholder="0"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-slate-400">
              إلى
              <input
                type="number"
                step="0.01"
                value={d.max}
                onChange={(e) => setDraft({ ...d, type: 'number', max: e.target.value })}
                className="border border-slate-600 rounded-lg px-2 py-1.5 bg-slate-800 text-white text-sm"
                placeholder="∞"
              />
            </label>
          </div>
        </>
      )
    }

    if (type === 'date') {
      const d = draft?.type === 'date' ? draft : emptyDateFilter()
      return (
        <>
          <div className="flex gap-2 mb-3 text-xs">
            <label className="flex items-center gap-1 text-slate-300 cursor-pointer">
              <input
                type="radio"
                name={`date-mode-${tableId}-${col.key}`}
                checked={d.mode !== 'range'}
                onChange={() => setDraft({ ...d, type: 'date', mode: 'exact', from: '', to: '' })}
              />
              يوم محدد
            </label>
            <label className="flex items-center gap-1 text-slate-300 cursor-pointer">
              <input
                type="radio"
                name={`date-mode-${tableId}-${col.key}`}
                checked={d.mode === 'range'}
                onChange={() => setDraft({ ...d, type: 'date', mode: 'range', date: '' })}
              />
              من — إلى
            </label>
          </div>
          {d.mode === 'range' ? (
            <div className="grid grid-cols-1 gap-2 mb-3">
              <label className="flex flex-col gap-1 text-xs text-slate-400">
                من تاريخ
                <input
                  type="date"
                  value={d.from || ''}
                  onChange={(e) => setDraft({ ...d, type: 'date', mode: 'range', from: e.target.value })}
                  className="border border-slate-600 rounded-lg px-2 py-1.5 bg-slate-800 text-white text-sm"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-slate-400">
                إلى تاريخ
                <input
                  type="date"
                  value={d.to || ''}
                  onChange={(e) => setDraft({ ...d, type: 'date', mode: 'range', to: e.target.value })}
                  className="border border-slate-600 rounded-lg px-2 py-1.5 bg-slate-800 text-white text-sm"
                />
              </label>
            </div>
          ) : (
            <label className="flex flex-col gap-1 text-xs text-slate-400 mb-3">
              التاريخ
              <input
                type="date"
                value={d.date || ''}
                onChange={(e) => setDraft({ ...d, type: 'date', mode: 'exact', date: e.target.value })}
                className="border border-slate-600 rounded-lg px-2 py-1.5 bg-slate-800 text-white text-sm"
              />
            </label>
          )}
        </>
      )
    }

    const d = draft?.type === 'choice' ? draft : emptyChoiceFilter()
    const selected = new Set(d.values || [])
    return (
      <>
        <div className="flex items-center justify-between gap-2 mb-2">
          <p className="text-[11px] text-slate-400">اختر قيمة أو أكثر</p>
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => setDraft({ type: 'choice', values: [...uniqueValues] })}
              className="text-[10px] px-1.5 py-0.5 rounded bg-slate-700 text-slate-300"
            >
              الكل
            </button>
            <button
              type="button"
              onClick={() => setDraft({ type: 'choice', values: [] })}
              className="text-[10px] px-1.5 py-0.5 rounded bg-slate-700 text-slate-300"
            >
              لا شيء
            </button>
          </div>
        </div>
        <div className="max-h-48 overflow-y-auto space-y-1 mb-2 border border-slate-700 rounded-lg p-2">
          {uniqueValues.length === 0 ? (
            <p className="text-xs text-slate-500">لا قيم</p>
          ) : (
            uniqueValues.map((val) => (
              <label key={val} className="flex items-center gap-2 text-sm text-slate-200 cursor-pointer hover:bg-slate-800/60 rounded px-1 py-0.5">
                <input
                  type="checkbox"
                  checked={selected.has(val)}
                  onChange={(e) => {
                    const next = new Set(selected)
                    if (e.target.checked) next.add(val)
                    else next.delete(val)
                    setDraft({ type: 'choice', values: [...next] })
                  }}
                  className="rounded border-slate-500"
                />
                <span className="truncate">{val}</span>
              </label>
            ))
          )}
        </div>
      </>
    )
  }

  return (
    <div>
      {(preFiltered
        ? fullyFilteredCount !== (sourceRows || []).length
        : filteredData.length !== (data || []).length) && (
        <p className="text-xs text-cyan-300/80 mb-2">
          عرض{' '}
          {preFiltered ? fullyFilteredCount : filteredData.length} من {(sourceRows || []).length} سجل بعد
          الفلاتر
        </p>
      )}
      <div className="overflow-x-auto max-w-full overscroll-x-contain rounded-xl border border-slate-700/50">
        <table className="w-max min-w-full text-sm text-slate-200 border-collapse">
          <thead>
            {hasAnyColumnTotal && (
              <tr className="border-b border-slate-700/80 bg-slate-800/40">
                {tableColumns.map((col) => (
                  <th
                    key={`total-${col.key}`}
                    className={`text-right p-2 font-semibold text-cyan-300 align-top tabular-nums ${col.headerClassName || ''}`}
                  >
                    {isSummableReportColumn(col) ? (
                      <span className="block whitespace-nowrap text-xs" title={`إجمالي ${col.label}`}>
                        {formatReportColumnTotal(columnTotals[col.key])}
                      </span>
                    ) : (
                      <span className="block text-slate-600 text-xs">—</span>
                    )}
                  </th>
                ))}
              </tr>
            )}
            <tr className="border-b border-slate-700 bg-slate-800/60">
              {tableColumns.map((col) => {
                const fk = filterKey(tableId, col.key)
                const active = col.filterable && isColumnFilterActive(columnFilters[fk])
                const isOpen = openCol === col.key
                const summary = columnFilterSummary(columnFilters[fk])
                return (
                  <th
                    key={col.key}
                    className={`text-right p-3 font-medium text-slate-300 relative align-top ${col.headerClassName || ''}`}
                  >
                    {col.filterable === false ? (
                      <span className="whitespace-nowrap">{col.label}</span>
                    ) : (
                    <button
                      type="button"
                      onClick={() => (isOpen ? setOpenCol(null) : openFilter(col))}
                      className={`inline-flex items-center gap-1.5 max-w-full text-right hover:text-cyan-200 transition-colors ${
                        active ? 'text-cyan-200' : ''
                      } ${active ? 'underline decoration-cyan-500/50 underline-offset-4' : ''}`}
                      title={active ? `فلتر: ${summary}` : 'اضغط للفلترة — اختيارات من بيانات العمود'}
                    >
                      <span className="whitespace-nowrap">{col.label}</span>
                      {active && <span className="inline-block w-2 h-2 shrink-0 rounded-full bg-cyan-400" aria-hidden />}
                      <span className={`text-[10px] shrink-0 leading-none ${active || isOpen ? 'text-cyan-400' : 'text-slate-500'}`}>▼</span>
                    </button>
                    )}
                    {col.filterable !== false && isOpen && (
                      <div
                        ref={popoverRef}
                        className="absolute top-full right-0 z-30 mt-1 w-[min(280px,calc(100vw-2rem))] rounded-xl border border-slate-600 bg-slate-900 shadow-xl p-3 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <p className="text-[11px] text-slate-400 mb-2 font-medium">فلتر: {col.label}</p>
                        {renderFilterPanel(col)}
                        <div className="flex gap-2 justify-end pt-1 border-t border-slate-700/80">
                          {active && (
                            <button
                              type="button"
                              onClick={() => clearColFilter(col.key)}
                              className="px-2 py-1 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200 text-xs"
                            >
                              مسح
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => applyFilter(col.key, col.filterType)}
                            className="px-2 py-1 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium"
                          >
                            تطبيق
                          </button>
                        </div>
                      </div>
                    )}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {filteredData.map((row, i) => (
              <tr
                key={row.id ?? i}
                className="border-b border-slate-800 hover:bg-slate-800/30 transition-colors"
                title={typeof getRowTitle === 'function' ? getRowTitle(row) || '' : undefined}
              >
                {tableColumns.map((col) => (
                  <td key={col.key} className={`p-3 align-top ${col.cellClassName || ''}`}>
                    {col.render(row[col.key], row)}
                  </td>
                ))}
              </tr>
            ))}
            {filteredData.length === 0 && (
              <tr>
                <td colSpan={tableColumns.length} className="p-8 text-center text-slate-400">
                  {(preFiltered ? (sourceRows || []).length : (data || []).length) > 0
                    ? 'لا نتائج مطابقة للفلاتر'
                    : emptyMessage}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export default FilterableReportTable
