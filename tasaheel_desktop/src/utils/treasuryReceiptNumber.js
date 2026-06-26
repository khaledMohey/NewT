const LINK_PATTERNS = [
  /office_service\/([a-f0-9-]{36})/i,
  /(pharmacy_license|pharmacy_licenses|legal_consultation|office_service)\/([a-f0-9-]{36})/i,
  /صاف[ٍي]\s*خزنة\s+(\S+?)\/([a-f0-9-]{36})/i,
  /سداد\s+طلب\s+(\S+?)\/([a-f0-9-]{36})/i,
  /إلغاء\s+سداد\s+طلب\s+(\S+?)\/([a-f0-9-]{36})/i,
  /تعديل\s+سداد\s+طلب\s+(\S+?)\/([a-f0-9-]{36})/i,
]

function normalizeFinanceModuleKey(mk) {
  const k = String(mk || '').trim()
  if (k === 'pharmacy_license') return 'pharmacy_licenses'
  return k
}

export function parseFinanceLinkFromTreasuryNotes(notes) {
  const note = String(notes || '').trim()
  if (!note) return [null, null]
  const office = note.match(LINK_PATTERNS[0])
  if (office) return ['office_service', office[1]]
  const bare = note.match(LINK_PATTERNS[1])
  if (bare) return [normalizeFinanceModuleKey(bare[1]), bare[2]]
  for (let i = 2; i < LINK_PATTERNS.length; i += 1) {
    const m = note.match(LINK_PATTERNS[i])
    if (m) return [normalizeFinanceModuleKey(m[1]), m[2]]
  }
  return [null, null]
}

export function buildFinanceReceiptMap(financeRequests = []) {
  const map = new Map()
  for (const r of financeRequests) {
    const rn = String(r?.receipt_number || '').trim()
    if (!rn) continue
    const mk = String(r?.module_key || '').trim()
    const rid = String(r?.request_id || '').trim()
    if (mk && rid) map.set(`${mk}:${rid}`, rn)
  }
  return map
}

export function resolveTreasuryReceiptNumber(tx, financeReceiptMap = null) {
  const direct = String(tx?.receipt_number || '').trim()
  if (direct) return direct
  if (!financeReceiptMap) return '—'
  const [mk, rid] = parseFinanceLinkFromTreasuryNotes(tx?.notes)
  if (!mk || !rid) return '—'
  return financeReceiptMap.get(`${mk}:${rid}`) || '—'
}

export function enrichTreasuryRowsWithReceipt(rows, financeReceiptMap = null) {
  return (rows || []).map((tx) => ({
    ...tx,
    receipt_number: resolveTreasuryReceiptNumber(tx, financeReceiptMap),
  }))
}
