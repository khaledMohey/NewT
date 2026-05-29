/** فروع البيانات (قيم branch على السجلات) — يجب أن تبقى متوافقة مع الباكند `VALID_DATA_BRANCH_SLUGS`. */
export const DATA_BRANCH_SLUGS = ['tagamoa', 'giza', 'syndicate_giza']

export const BRANCH_FILTER_OPTIONS = [
  { value: '', label: 'الكل' },
  { value: 'tagamoa', label: 'فرع التجمع' },
  { value: 'giza', label: 'فرع الجيزة' },
  { value: 'syndicate_giza', label: 'نقابة الجيزة' },
]

export function isDataBranchSlug(s) {
  return DATA_BRANCH_SLUGS.includes(String(s || '').trim())
}

/** تسمية قصيرة للفرع (تقارير، خزنة، إغلاق). */
export function branchLabelShortAr(b) {
  const s = String(b || '').trim()
  if (s === 'tagamoa') return 'التجمع'
  if (s === 'giza') return 'الجيزة'
  if (s === 'syndicate_giza') return 'نقابة الجيزة'
  return s
}

/** تسمية فرع المستخدم (قائمة موظفين، خيارات). */
export function branchUserLabelAr(b) {
  const s = String(b || '').trim()
  if (s === 'tagamoa') return 'فرع التجمع'
  if (s === 'giza') return 'فرع الجيزة'
  if (s === 'syndicate_giza') return 'نقابة الجيزة'
  if (s === 'both') return 'فرع التجمع + الجيزة'
  return s
}
