/**
 * Form validation & sanitization utilities
 * - Phone: digits only
 * - Numeric: numbers only (no letters/symbols)
 */

/** Strip to digits only - for phone numbers. Supports Arabic-Indic (٠١٢٣٤٥٦٧٨٩) and Persian (۰۱۲۳۴۵۶۷۸۹). */
export const sanitizePhone = (value) => {
  const s = String(value ?? '')
  const arabicToWestern = s.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
  const persianToWestern = arabicToWestern.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
  return persianToWestern.replace(/\D/g, '')
}

/** Strip to digits + optional one decimal - for amounts */
export const sanitizeDecimal = (value) => {
  const s = String(value ?? '').replace(/[^\d.]/g, '')
  const parts = s.split('.')
  if (parts.length > 2) return parts[0] + '.' + parts.slice(1).join('')
  return s
}

/** Strip to digits only - for integer amounts */
export const sanitizeInteger = (value) => String(value ?? '').replace(/\D/g, '')
