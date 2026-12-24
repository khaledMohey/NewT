/** AK Tech branding — logo + credit line used across UI, print, and reports. */

export const AK_TECH_CREDIT_TEXT = 'created by AK Tech'
export const AK_TECH_PHONE = '01010380701'

export function getAkTechLogoSrc() {
  const base = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || './'
  const normalized = base.endsWith('/') ? base : `${base}/`
  return `${normalized}ak-tech-logo.png`
}

export function resolveAkTechLogoUrl() {
  if (typeof window === 'undefined') return getAkTechLogoSrc()
  try {
    return new URL(getAkTechLogoSrc(), window.location.href).href
  } catch {
    return getAkTechLogoSrc()
  }
}

/** HTML snippet for receipts / print documents */
export function akTechCreditHtml() {
  return ''
}
