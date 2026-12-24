import { formatReportColumnTotal } from '../components/reports/FilterableReportTable'

const parseNum = (value) => {
  const s = String(value ?? '').replace(/,/g, '').trim()
  if (!s || s === '—' || s === '-') return NaN
  const n = Number(s)
  return Number.isNaN(n) ? NaN : n
}

const sumRows = (rows, key, { excludeStatus, where, method } = {}) => {
  let total = 0
  for (const row of rows || []) {
    if (excludeStatus && String(row?.status ?? '') === excludeStatus) continue
    if (where && !Object.entries(where).every(([k, v]) => String(row?.[k] ?? '') === String(v))) continue
    if (method) {
      const m = String(row?.method ?? '').trim()
      if (m !== method) continue
    }
    const n = parseNum(row?.[key])
    if (!Number.isNaN(n)) total += n
  }
  return Math.round(total * 100) / 100
}

const sectionRows = (reportData, { sectionIndex, sectionTitle } = {}) => {
  const sections = reportData?.sections || []
  if (!sections.length) return reportData?.rows || []
  if (sectionIndex != null) return sections[sectionIndex]?.rows || []
  if (sectionTitle) return sections.find((s) => s.title === sectionTitle)?.rows || []
  return sections.flatMap((s) => s.rows || [])
}

const resolveRows = (reportData, compute) =>
  sectionRows(reportData, {
    sectionIndex: compute?.sectionIndex,
    sectionTitle: compute?.sectionTitle,
  })

const PROFIT_INCOME_SECTIONS = ['سدادات الطلبات', 'إيداعات خزنة إضافية (غير مرتبطة بسداد)']
const PROFIT_EXPENSE_SECTIONS = ['مصروفات الخزنة', 'مصاريف الخدمات المعتمدة']

const sumSectionTitles = (reportData, titles, key, options = {}) => {
  let total = 0
  for (const title of titles) {
    total += sumRows(sectionRows(reportData, { sectionTitle: title }), key, options)
  }
  return Math.round(total * 100) / 100
}

const evaluateCompute = (compute, reportData) => {
  if (!compute?.kind || compute.kind === 'fixed') return null

  switch (compute.kind) {
    case 'count':
      return String(resolveRows(reportData, compute).length)

    case 'sum':
      return formatReportColumnTotal(
        sumRows(resolveRows(reportData, compute), compute.key, {
          excludeStatus: compute.excludeStatus,
          where: compute.where,
        }),
      )

    case 'sumWhere':
      return formatReportColumnTotal(
        sumRows(resolveRows(reportData, compute), compute.key, { where: compute.where }),
      )

    case 'sumDiff':
      return formatReportColumnTotal(
        sumRows(resolveRows(reportData, compute), compute.key, { where: compute.plus }) -
          sumRows(resolveRows(reportData, compute), compute.key, { where: compute.minus }),
      )

    case 'sumSection':
      return formatReportColumnTotal(
        sumRows(resolveRows(reportData, compute), compute.key, {
          excludeStatus: compute.excludeStatus,
          where: compute.where,
        }),
      )

    case 'sumSections':
      return formatReportColumnTotal(
        sumSectionTitles(reportData, compute.sectionTitles || [], compute.key, {
          excludeStatus: compute.excludeStatus,
        }),
      )

    case 'netHandover':
      return formatReportColumnTotal(
        sumSectionTitles(reportData, compute.plusTitles || [], compute.key) -
          sumSectionTitles(reportData, compute.minusTitles || [], compute.key),
      )

    case 'profitIncome':
      return formatReportColumnTotal(
        sumSectionTitles(reportData, PROFIT_INCOME_SECTIONS, 'amount'),
      )

    case 'profitExpense':
      return formatReportColumnTotal(
        sumSectionTitles(reportData, PROFIT_EXPENSE_SECTIONS, 'amount'),
      )

    case 'profitByMethod': {
      const totals = reportData?.reportTotals
      const method = compute.method
      if (totals && method === 'كاش' && totals.net_profit_cash != null) {
        return formatReportColumnTotal(Number(totals.net_profit_cash))
      }
      if (totals && (method === 'بنك' || method === 'فيزا') && totals.net_profit_bank != null) {
        return formatReportColumnTotal(Number(totals.net_profit_bank))
      }
      const income = sumSectionTitles(reportData, PROFIT_INCOME_SECTIONS, 'amount', {
        method: compute.method,
      })
      const expense = sumSectionTitles(reportData, PROFIT_EXPENSE_SECTIONS, 'amount', {
        method: compute.method,
      })
      return formatReportColumnTotal(income - expense)
    }

    case 'profitTotal': {
      const totals = reportData?.reportTotals
      if (totals?.net_profit_total != null) {
        return formatReportColumnTotal(Number(totals.net_profit_total))
      }
      const income = sumSectionTitles(reportData, PROFIT_INCOME_SECTIONS, 'amount')
      const expense = sumSectionTitles(reportData, PROFIT_EXPENSE_SECTIONS, 'amount')
      return formatReportColumnTotal(income - expense)
    }

    default:
      return null
  }
}

/** يعيد البوكسات مع أرقام محسوبة من الصفوف بعد البحث والفلاتر */
export const recomputeSummaryCards = (originalCards, filteredReportData) => {
  if (!originalCards?.length) return []
  if (!filteredReportData) return originalCards

  return originalCards.map((card) => {
    if (!card?.compute) return card
    const value = evaluateCompute(card.compute, filteredReportData)
    if (value == null) return card
    return { ...card, value }
  })
}
