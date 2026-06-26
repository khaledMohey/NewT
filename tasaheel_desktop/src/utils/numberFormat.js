/** حقول المبالغ في نماذج التسويق */
export const MONEY_INPUT_FIELDS = new Set([
  'requested_amount',
  'commission',
  'service_expenses',
  'service_price',
  'amount_paid',
  'monthly_rent_required',
  'avg_daily_sales',
  'deposit_for_payment',
  'amount_available_purchase',
  'required_selling_price',
  'required_monthly_rent',
  'required_rent',
])

export function stripNumberFormatting(s) {
  return String(s ?? '').replace(/,/g, '').trim()
}

export function parseFormattedNumber(v) {
  const n = parseFloat(stripNumberFormatting(v).replace(/[^\d.-]/g, ''))
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0
}

export function formatNumberDisplay(v, { minFractionDigits = 0, maxFractionDigits = 2 } = {}) {
  if (v === '' || v === null || v === undefined) return ''
  const n = typeof v === 'number' ? v : parseFormattedNumber(v)
  if (!Number.isFinite(n)) return ''
  return n.toLocaleString('en-US', {
    minimumFractionDigits: minFractionDigits,
    maximumFractionDigits: maxFractionDigits,
  })
}

export function formatMoneyDisplay(v) {
  return formatNumberDisplay(v, { minFractionDigits: 2, maxFractionDigits: 2 })
}

/** تنسيق أثناء الكتابة: أرقام + نقطة عشرية واحدة + فواصل آلاف */
export function sanitizeFormattedDecimalInput(raw) {
  let s = String(raw ?? '').replace(/[^\d.,]/g, '')
  s = s.replace(/,/g, '')
  const dot = s.indexOf('.')
  if (dot !== -1) {
    s = s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, '')
  }
  if (!s) return ''
  const endsWithDot = s.endsWith('.')
  const [intRaw, decPart] = s.split('.')
  const intPart = intRaw.replace(/^0+(?=\d)/, '') || (intRaw === '0' ? '0' : '')
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  if (decPart !== undefined) return `${formattedInt}.${decPart}`
  if (endsWithDot) return `${formattedInt}.`
  return formattedInt
}

export function formatMoneyInputValue(v) {
  if (v == null || v === '') return ''
  return sanitizeFormattedDecimalInput(stripNumberFormatting(v))
}

export function formatMoneyFieldsInObject(obj, extraKeys = []) {
  if (!obj || typeof obj !== 'object') return obj
  const keys = new Set([...MONEY_INPUT_FIELDS, ...extraKeys])
  const out = { ...obj }
  for (const k of keys) {
    if (out[k] != null && String(out[k]).trim() !== '') {
      out[k] = formatMoneyInputValue(out[k])
    }
  }
  return out
}

export function applyMoneyFieldChange(name, value) {
  return MONEY_INPUT_FIELDS.has(name) ? sanitizeFormattedDecimalInput(value) : value
}
