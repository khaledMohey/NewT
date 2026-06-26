const normalizeFinanceMatchText = (s) => {
  try {
    return String(s || '').trim().normalize('NFC').toLowerCase()
  } catch {
    return String(s || '').trim().toLowerCase()
  }
}

const financeTextContains = (haystack, needle) => {
  const n = normalizeFinanceMatchText(needle)
  if (!n) return false
  const h = normalizeFinanceMatchText(haystack)
  return h.includes(n)
}

/** مطابقة صف مالي / طلب مع سجل عميل (كشف حساب + أوفلاين). */
export const financeRowMatchesCustomer = (row, customer) => {
  const n = String(customer?.client_name || '').trim()
  const rn = String(row?.customer_name || '').trim()
  const p = String(customer?.phone || '').replace(/\D/g, '')
  const rp = String(row?.customer_phone || '').replace(/\D/g, '')
  const nid = String(customer?.national_id || '').trim()
  const rid = String(row?.customer_national_id || '').trim()
  if (financeTextContains(rn, n) || financeTextContains(n, rn)) return true
  const nc = normalizeFinanceMatchText(n).replace(/\s+/g, '')
  const rnc = normalizeFinanceMatchText(rn).replace(/\s+/g, '')
  if (nc.length >= 3 && rnc.length >= 3 && (nc.includes(rnc) || rnc.includes(nc))) return true
  if (p.length >= 5 && rp.length >= 5 && (rp.includes(p) || p.includes(rp))) return true
  if (nid.length >= 3 && rid.length >= 3 && (rid.includes(nid) || nid.includes(rid))) return true
  return false
}
