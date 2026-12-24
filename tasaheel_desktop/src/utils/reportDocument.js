/** بناء وطباعة/PDF لتقارير شركة تساهيل الرسمية */

import { openHtmlDocument } from './openHtmlDocument'
import { akTechCreditHtml } from './akTechBrand'
import {
  computeColumnTotals,
  formatReportColumnTotal,
  isSummableReportColumn,
} from '../components/reports/FilterableReportTable'

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

export const resolveReportLogoUrl = () => {
  try {
    const base = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || './'
    const normalized = base.endsWith('/') ? base : `${base}/`
    return new URL(`${normalized}lightmode.png`, window.location.href).href
  } catch {
    return './lightmode.png'
  }
}

const reportStyles = () => `
@page { size: A4; margin: 12mm 14mm; }
* { box-sizing: border-box; }
body {
  font-family: 'Segoe UI', Tahoma, 'Arial', sans-serif;
  direction: rtl;
  color: #0f172a;
  margin: 0;
  padding: 0;
  background: #fff;
  font-size: 12px;
  line-height: 1.45;
}
.report-wrap { max-width: 210mm; margin: 0 auto; padding: 8mm 0 16mm; }
.report-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  border-bottom: 3px solid #0d9488;
  padding-bottom: 12px;
  margin-bottom: 16px;
}
.report-brand { display: flex; align-items: center; gap: 14px; }
.report-brand img { height: 52px; width: auto; object-fit: contain; }
.report-brand h1 { margin: 0; font-size: 22px; color: #0f766e; letter-spacing: -0.02em; }
.report-brand p { margin: 4px 0 0; font-size: 11px; color: #64748b; }
.report-meta { text-align: left; font-size: 11px; color: #475569; min-width: 140px; }
.report-meta div { margin-bottom: 4px; }
.report-title { font-size: 18px; font-weight: 700; margin: 0 0 6px; color: #0f172a; }
.report-subtitle { font-size: 12px; color: #64748b; margin: 0 0 14px; }
.summary-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 10px;
  margin-bottom: 16px;
}
.summary-card {
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  padding: 10px 12px;
  background: #f8fafc;
}
.summary-card .lbl { font-size: 10px; color: #64748b; margin-bottom: 4px; }
.summary-card .val { font-size: 16px; font-weight: 700; color: #0f766e; font-variant-numeric: tabular-nums; }
.section-title {
  font-size: 14px;
  font-weight: 700;
  margin: 18px 0 8px;
  padding-bottom: 4px;
  border-bottom: 1px solid #e2e8f0;
  color: #134e4a;
}
table.report-table {
  width: 100%;
  border-collapse: collapse;
  margin-bottom: 12px;
  font-size: 11px;
}
table.report-table th.totals-head {
  background: #ccfbf1;
  color: #0f766e;
  font-weight: 700;
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}
table.report-table th {
  background: #ecfdf5;
  color: #134e4a;
  font-weight: 700;
  border: 1px solid #cbd5e1;
  padding: 7px 8px;
  text-align: right;
}
table.report-table td {
  border: 1px solid #e2e8f0;
  padding: 6px 8px;
  text-align: right;
  vertical-align: top;
}
table.report-table tr:nth-child(even) td { background: #f8fafc; }
.empty-row td { text-align: center; color: #94a3b8; padding: 16px; }
.report-footer {
  margin-top: 24px;
  padding-top: 12px;
  border-top: 1px dashed #cbd5e1;
  font-size: 10px;
  color: #64748b;
  display: flex;
  justify-content: space-between;
  gap: 12px;
}
.toolbar {
  position: sticky;
  top: 0;
  background: #f1f5f9;
  border-bottom: 1px solid #cbd5e1;
  padding: 10px 16px;
  display: flex;
  gap: 10px;
  justify-content: center;
  z-index: 10;
}
.toolbar button {
  border: none;
  border-radius: 8px;
  padding: 8px 18px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.btn-print { background: #0d9488; color: #fff; }
.btn-pdf { background: #1e40af; color: #fff; }
.btn-close { background: #64748b; color: #fff; }
@media print {
  .toolbar { display: none !important; }
  .report-wrap { padding: 0; }
}
`

const buildTableHtml = (columns, rows) => {
  if (!columns?.length) return ''
  const cols = (columns || []).map((c) => ({
    key: c.key,
    label: c.label,
    filterType: c.filterType,
  }))
  const totals = computeColumnTotals(rows, cols)
  const hasTotals = cols.some(isSummableReportColumn) && rows?.length > 0
  const totalsRow = hasTotals
    ? `<tr>${cols
        .map((c) =>
          isSummableReportColumn(c)
            ? `<th class="totals-head">${esc(formatReportColumnTotal(totals[c.key]))}</th>`
            : `<th class="totals-head">—</th>`
        )
        .join('')}</tr>`
    : ''
  const head = cols.map((c) => `<th>${esc(c.label)}</th>`).join('')
  const body =
    rows?.length > 0
      ? rows
          .map(
            (row) =>
              `<tr>${cols.map((c) => `<td>${esc(row[c.key])}</td>`).join('')}</tr>`
          )
          .join('')
      : `<tr class="empty-row"><td colspan="${cols.length}">لا توجد بيانات في الفترة المحددة</td></tr>`
  return `<table class="report-table"><thead>${totalsRow}<tr>${head}</tr></thead><tbody>${body}</tbody></table>`
}

/**
 * @param {object} opts
 * @param {string} opts.companyName
 * @param {string} opts.reportTitle
 * @param {string} [opts.subtitle]
 * @param {string[]} [opts.metaLines]
 * @param {{label:string,value:string}[]} [opts.summaryCards]
 * @param {{title?:string,columns:{key:string,label:string}[],rows:object[]}[]} [opts.sections]
 * @param {{key:string,label:string}[]} [opts.columns] - single table fallback
 * @param {object[]} [opts.rows]
 */
export const buildReportHtmlDocument = (opts) => {
  const now = new Date()
  const generatedAt = now.toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' })
  const logo = resolveReportLogoUrl()
  const companyName = opts.companyName || 'تساهيل'
  const metaLines = opts.metaLines || []
  const summaryCards = opts.summaryCards || []
  const sections =
    opts.sections?.length > 0
      ? opts.sections
      : opts.columns
        ? [{ title: '', columns: opts.columns, rows: opts.rows || [] }]
        : []

  const summaryHtml = summaryCards.length
    ? `<div class="summary-grid">${summaryCards
        .map(
          (c) =>
            `<div class="summary-card"><div class="lbl">${esc(c.label)}</div><div class="val">${esc(c.value)}</div></div>`
        )
        .join('')}</div>`
    : ''

  const sectionsHtml = sections
    .map((sec) => {
      const title = sec.title ? `<h3 class="section-title">${esc(sec.title)}</h3>` : ''
      return `${title}${buildTableHtml(sec.columns, sec.rows)}`
    })
    .join('')

  const body = `
<div class="report-wrap">
  <header class="report-header">
    <div class="report-brand">
      <img src="${esc(logo)}" alt="${esc(companyName)}" />
      <div>
        <h1>${esc(companyName)}</h1>
        <p>نظام إدارة تساهيل — تقرير رسمي</p>
      </div>
    </div>
    <div class="report-meta">
      <div><strong>تاريخ التقرير:</strong> ${esc(generatedAt)}</div>
      ${metaLines.map((l) => `<div>${esc(l)}</div>`).join('')}
    </div>
  </header>
  <h2 class="report-title">${esc(opts.reportTitle || 'تقرير')}</h2>
  ${opts.subtitle ? `<p class="report-subtitle">${esc(opts.subtitle)}</p>` : ''}
  ${summaryHtml}
  ${sectionsHtml}
  <footer class="report-footer">
    <span>${esc(companyName)} — جميع الحقوق محفوظة</span>
    <span>تم إنشاء التقرير آلياً من نظام تساهيل</span>
  </footer>
  ${akTechCreditHtml({ logoHeight: 30, fontSize: 11, marginTop: 10 })}
</div>`

  return `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"/>
<title>${esc(opts.reportTitle || 'تقرير')} — ${esc(companyName)}</title>
<style>${reportStyles()}</style></head><body>${body}
</body></html>`
}

export const openReportDocument = (opts) => {
  const html = buildReportHtmlDocument(opts)
  return openHtmlDocument(html, { title: opts.reportTitle || 'تقرير' })
}

export const printReportDocument = (opts) => {
  if (openReportDocument(opts)) return true
  return false
}
