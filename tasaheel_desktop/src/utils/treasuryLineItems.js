/**
 * بنود خزنة مخصّصة (إيداع / مصروف) — تُحفظ في localStorage لكل فرع.
 * المعرّف id للتمييز؛ النص label يُخزَّن في حقل category في حركات الخزنة.
 */

export function treasuryLineItemsStorageKey(branchFilter) {
  const b = branchFilter == null || branchFilter === '' ? 'all' : String(branchFilter)
  return `tasaheel_treasury_line_items_v1_${b}`
}

export function loadTreasuryLineItems(branchFilter) {
  try {
    const raw = localStorage.getItem(treasuryLineItemsStorageKey(branchFilter))
    if (!raw) return { deposit: [], expense: [] }
    const p = JSON.parse(raw)
    return {
      deposit: Array.isArray(p.deposit) ? p.deposit.filter((x) => x && x.id && x.label) : [],
      expense: Array.isArray(p.expense) ? p.expense.filter((x) => x && x.id && x.label) : [],
    }
  } catch {
    return { deposit: [], expense: [] }
  }
}

export function saveTreasuryLineItems(branchFilter, data) {
  const payload = {
    deposit: Array.isArray(data.deposit) ? data.deposit : [],
    expense: Array.isArray(data.expense) ? data.expense : [],
  }
  localStorage.setItem(treasuryLineItemsStorageKey(branchFilter), JSON.stringify(payload))
}

export function normalizeTreasuryLineLabel(s) {
  return String(s || '').replace(/\s+/g, ' ').trim()
}

function newLineId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `li_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`
}

/**
 * @param {'deposit'|'expense'} kind
 * @returns {{ ok: true, data: object, label: string } | { ok: false, error: string }}
 */
export function addTreasuryLineItem(branchFilter, kind, label, prev) {
  const L = normalizeTreasuryLineLabel(label)
  if (!L) return { ok: false, error: 'أدخل اسم البند' }
  if (kind !== 'deposit' && kind !== 'expense') return { ok: false, error: 'نوع غير صالح' }
  const base = {
    deposit: [...(prev.deposit || [])],
    expense: [...(prev.expense || [])],
  }
  const list = base[kind]
  if (list.some((x) => (x.label || '').trim().toLowerCase() === L.toLowerCase())) {
    return { ok: false, error: 'هذا البند موجود مسبقاً' }
  }
  list.push({ id: newLineId(), label: L })
  const next = { ...base, [kind]: list }
  saveTreasuryLineItems(branchFilter, next)
  return { ok: true, data: next, label: L }
}
