const PAYMENT_METHODS_STORAGE_KEY = 'tasaheel.paymentMethods.v1'
const PAYMENT_METHODS_UPDATED_EVENT = 'tasaheel:payment-methods-updated'

const DEFAULT_PAYMENT_METHODS = [
  { value: 'cash', label: 'كاش' },
  { value: 'bank', label: 'حساب بنكي' },
]

const LEGACY_LABELS = {
  cash: 'كاش',
  bank: 'حساب بنكي',
  cash_to_bank: 'كاش -> حساب بنكي',
  bank_to_cash: 'حساب بنكي -> كاش',
}

const sanitizeValue = (value) => String(value || '')
  .trim()
  .toLowerCase()
  .replace(/\s+/g, '_')
  .replace(/[^a-z0-9_-]/g, '')

const normalizeMethods = (methods) => {
  const source = Array.isArray(methods) ? methods : []
  const map = new Map()
  ;[...DEFAULT_PAYMENT_METHODS, ...source].forEach((m) => {
    const value = sanitizeValue(m?.value)
    const label = String(m?.label || '').trim()
    if (!value || !label) return
    if (!map.has(value)) map.set(value, label)
  })
  return Array.from(map.entries()).map(([value, label]) => ({ value, label }))
}

const emitUpdated = () => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(PAYMENT_METHODS_UPDATED_EVENT))
  }
}

const loadPaymentMethods = () => {
  try {
    if (typeof window === 'undefined') return DEFAULT_PAYMENT_METHODS
    const raw = localStorage.getItem(PAYMENT_METHODS_STORAGE_KEY)
    if (!raw) return DEFAULT_PAYMENT_METHODS
    return normalizeMethods(JSON.parse(raw))
  } catch {
    return DEFAULT_PAYMENT_METHODS
  }
}

const savePaymentMethods = (methods) => {
  const normalized = normalizeMethods(methods)
  try {
    if (typeof window !== 'undefined') {
      localStorage.setItem(PAYMENT_METHODS_STORAGE_KEY, JSON.stringify(normalized))
      emitUpdated()
    }
  } catch {
    // ignore localStorage failures
  }
  return normalized
}

const removePaymentMethod = (value) => {
  const next = loadPaymentMethods().filter((m) => m.value !== value)
  return savePaymentMethods(next)
}

const addPaymentMethod = ({ value, label }) => {
  const v = sanitizeValue(value)
  const l = String(label || '').trim()
  if (!v || !l) return loadPaymentMethods()
  return savePaymentMethods([...loadPaymentMethods(), { value: v, label: l }])
}

const getPaymentMethodLabel = (methodValue, methods = loadPaymentMethods()) => {
  const value = String(methodValue || '').trim()
  if (!value) return '-'
  const list = normalizeMethods(methods)
  const found = list.find((m) => m.value === value)
  if (found) return found.label
  if (value.startsWith('transfer:')) {
    const pair = value.replace('transfer:', '')
    const [from, to] = pair.split('->')
    const fromLabel = getPaymentMethodLabel(from, list)
    const toLabel = getPaymentMethodLabel(to, list)
    if (from && to) return `${fromLabel} -> ${toLabel}`
  }
  return LEGACY_LABELS[value] || value
}

const getTransferDirections = (methods = loadPaymentMethods()) => {
  const list = normalizeMethods(methods)
  const dirs = []
  for (let i = 0; i < list.length; i += 1) {
    for (let j = 0; j < list.length; j += 1) {
      if (i === j) continue
      const from = list[i]
      const to = list[j]
      dirs.push({
        value: `transfer:${from.value}->${to.value}`,
        label: `${from.label} -> ${to.label}`,
      })
    }
  }
  return dirs
}

export {
  PAYMENT_METHODS_UPDATED_EVENT,
  DEFAULT_PAYMENT_METHODS,
  loadPaymentMethods,
  savePaymentMethods,
  addPaymentMethod,
  removePaymentMethod,
  getPaymentMethodLabel,
  getTransferDirections,
}
