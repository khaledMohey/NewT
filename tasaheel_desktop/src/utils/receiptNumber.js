export const RECEIPT_NUMBER_LABEL = 'رقم الايصال'

export function normalizeReceiptNumber(value) {
  return String(value ?? '').trim()
}

export function validateReceiptNumber(_value) {
  return null
}

export function extractReceiptNumber(payload = {}, moduleKey = '') {
  const top = normalizeReceiptNumber(payload?.receipt_number)
  if (top) return top
  const cd = payload?.client_data
  if (cd && typeof cd === 'object') {
    const v = normalizeReceiptNumber(cd.receipt_number)
    if (v) return v
  }
  const fd = payload?.form_data
  if (fd && typeof fd === 'object') {
    const v = normalizeReceiptNumber(fd.receipt_number)
    if (v) return v
  }
  const pd = payload?.pharmacist_data
  if (pd && typeof pd === 'object') {
    const v = normalizeReceiptNumber(pd.receipt_number)
    if (v) return v
  }
  if (moduleKey === 'pharmacy_licenses' || moduleKey === 'pharmacy_license') {
    try {
      const ld = typeof payload?.location_data === 'string'
        ? JSON.parse(payload.location_data || '{}')
        : (payload?.location_data || {})
      const v = normalizeReceiptNumber(ld?.receipt_number)
      if (v) return v
    } catch (_) {}
  }
  return ''
}

export function withReceiptInClientData(clientData, receiptNumber) {
  const n = normalizeReceiptNumber(receiptNumber)
  return { ...(clientData || {}), receipt_number: n }
}

export function parseReceiptFromLocationData(locationData) {
  try {
    const ld = typeof locationData === 'string' ? JSON.parse(locationData || '{}') : (locationData || {})
    return normalizeReceiptNumber(ld?.receipt_number)
  } catch {
    return ''
  }
}
