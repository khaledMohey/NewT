/**
 * أقسام الماليات / الخزنة — قائمة قابلة للتوسيع، تُحفظ في localStorage (مشتركة بين الأجهزة عند المزامنة اليدوية للتخزين فقط على الجهاز الحالي).
 */

const STORAGE_KEY = 'tasaheel_finance_sections_v1'

export function getDefaultFinanceSections() {
  return [
    'تراخيص واستشارات قانونية',
    'طلبات',
    'عروض',
    'رفع كفاءة',
    'تشطيبات',
    'خدمات مكتبية',
    'تسجيل مدير',
    'ادارة المنتجات',
    'الشركة',
  ]
}

export function normalizeFinanceSectionLabel(s) {
  return String(s || '').replace(/\s+/g, ' ').trim()
}

export function loadFinanceSections() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      const initial = [...getDefaultFinanceSections()]
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(initial))
      } catch {
        /* ignore */
      }
      return initial
    }
    const arr = JSON.parse(raw)
    if (!Array.isArray(arr)) return [...getDefaultFinanceSections()]
    const cleaned = arr.map((x) => normalizeFinanceSectionLabel(x)).filter(Boolean)
    if (!cleaned.length) return [...getDefaultFinanceSections()]
    return cleaned
  } catch {
    return [...getDefaultFinanceSections()]
  }
}

export function saveFinanceSections(sections) {
  const list = Array.isArray(sections)
    ? sections.map((x) => normalizeFinanceSectionLabel(x)).filter(Boolean)
    : []
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list))
}

/**
 * @param {string} label
 * @param {string[]} prevList
 */
export function addFinanceSection(label, prevList) {
  const L = normalizeFinanceSectionLabel(label)
  if (!L) return { ok: false, error: 'أدخل اسم القسم' }
  const base = Array.isArray(prevList) && prevList.length ? [...prevList] : loadFinanceSections()
  if (base.some((x) => String(x).toLowerCase() === L.toLowerCase())) {
    return { ok: false, error: 'هذا القسم موجود مسبقاً' }
  }
  const next = [...base, L]
  saveFinanceSections(next)
  return { ok: true, sections: next, label: L }
}

/**
 * @param {string} label
 * @param {string[]} prevList
 */
export function removeFinanceSection(label, prevList) {
  const L = normalizeFinanceSectionLabel(label)
  if (!L) return { ok: false, error: 'اختر قسمًا للحذف' }
  const base = Array.isArray(prevList) && prevList.length ? [...prevList] : loadFinanceSections()
  const next = base.filter((x) => normalizeFinanceSectionLabel(x) !== L)
  if (next.length === base.length) return { ok: false, error: 'القسم غير موجود في القائمة' }
  saveFinanceSections(next)
  return { ok: true, sections: next }
}
