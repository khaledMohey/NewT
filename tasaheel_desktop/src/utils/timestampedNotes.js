/** @typedef {{ id: string, text: string, at: string, by?: string }} TimestampedNote */

export function genNoteId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
  return `n-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

/** @param {unknown} raw */
export function normalizeNotesLog(raw) {
  if (!raw) return []
  if (!Array.isArray(raw)) return []
  return raw
    .filter((x) => x && typeof x === 'object')
    .map((x) => ({
      id: String(x.id || genNoteId()),
      text: String(x.text || '').trim(),
      at: typeof x.at === 'string' && x.at.trim() ? x.at : new Date().toISOString(),
      by: x.by != null && String(x.by).trim() ? String(x.by).trim() : undefined,
    }))
    .filter((x) => x.text)
}

/** @param {unknown} log */
export function joinNotesPlain(log) {
  return normalizeNotesLog(log)
    .map((n) => n.text)
    .join('\n\n')
}

/**
 * يضمن وجود notes_log ويُرحّل النص القديم من الحقل النصي إلى أول سجل بتاريخ احتياطي.
 * @param {Record<string, unknown>} obj
 * @param {string} legacyKey
 * @param {string} logKey
 * @param {string | undefined} fallbackDateIso
 */
export function migrateLegacyNotes(obj, legacyKey, logKey, fallbackDateIso) {
  const o = { ...obj }
  const existing = normalizeNotesLog(o[logKey])
  if (existing.length > 0) {
    o[logKey] = existing
    o[legacyKey] = joinNotesPlain(existing)
    return o
  }
  const legacy = String(o[legacyKey] ?? '').trim()
  if (!legacy) {
    o[logKey] = []
    o[legacyKey] = ''
    return o
  }
  let at = new Date().toISOString()
  if (fallbackDateIso) {
    const d = new Date(fallbackDateIso)
    if (!Number.isNaN(d.getTime())) at = d.toISOString()
  }
  o[logKey] = [{ id: genNoteId(), text: legacy, at, by: undefined }]
  o[legacyKey] = legacy
  return o
}

/** @param {unknown} log @param {string} text @param {{ by?: string }} [opts] */
export function appendNote(log, text, opts = {}) {
  const t = String(text || '').trim()
  if (!t) return normalizeNotesLog(log)
  const by = opts.by != null && String(opts.by).trim() ? String(opts.by).trim() : undefined
  return [...normalizeNotesLog(log), { id: genNoteId(), text: t, at: new Date().toISOString(), by }]
}

/** @param {unknown} log @param {string} id */
export function removeNoteById(log, id) {
  return normalizeNotesLog(log).filter((n) => n.id !== id)
}

/**
 * يدمج مسودة ملاحظة جديدة في السجل ويُحدّث الحقل النصي القديم للتوافق.
 * @param {Record<string, unknown>} obj
 * @param {string} legacyKey
 * @param {string} logKey
 * @param {string} draft
 * @param {{ by?: string }} [opts]
 */
export function mergeDraftIntoStoredNotes(obj, legacyKey, logKey, draft, opts = {}) {
  const t = String(draft || '').trim()
  let log = normalizeNotesLog(obj[logKey])
  if (t) log = appendNote(log, t, opts)
  return {
    ...obj,
    [logKey]: log,
    [legacyKey]: joinNotesPlain(log),
  }
}

/**
 * @param {Record<string, unknown>} obj
 * @param {string} legacyKey
 * @param {string} logKey
 * @param {string} id
 */
export function removeNoteFromObject(obj, legacyKey, logKey, id) {
  const log = removeNoteById(obj[logKey], id)
  return {
    ...obj,
    [logKey]: log,
    [legacyKey]: joinNotesPlain(log),
  }
}

export function getNoteAuthorFromWindow() {
  if (typeof window === 'undefined') return ''
  const u = window.__currentUser
  if (!u || typeof u !== 'object') return ''
  return String(u.username || u.full_name || u.name || '').trim()
}
