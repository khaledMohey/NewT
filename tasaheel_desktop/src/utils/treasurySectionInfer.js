/**
 * استنتاج قسم الماليات لحركة خزنة من النصوص المخزّنة (category / notes)
 * يطابق منطق tasaheel_backend/core/views.py — _infer_treasury_section
 */

const MODULE_KEY_ALIASES = { pharmacy_license: 'pharmacy_licenses' }

export function sectionForRequest(moduleKey, title) {
  const mk = String(moduleKey || '').trim()
  const t = String(title || '').trim()
  const canon = MODULE_KEY_ALIASES[mk] || mk
  if (canon === 'pharmacy_licenses' || mk === 'pharmacy_license') return 'تراخيص واستشارات قانونية'
  if (canon === 'legal_consultation') return 'تراخيص واستشارات قانونية'
  if (canon === 'office_service') return 'خدمات مكتبية'
  if (canon === 'manager_registration_pharmacy') return 'تسجيل مدير'
  if (String(canon || '').startsWith('inventory_')) return 'ادارة المنتجات'
  if (canon === 'marketing_order') {
    if (t.includes('تشطيبات')) return 'تشطيبات'
    if (t.includes('رفع كفاءة')) return 'رفع كفاءة'
    if (t.includes('عرض') || t.includes('عروض')) return 'عروض'
    return 'طلبات'
  }
  return 'طلبات'
}

function titleFromCategoryForMarketing(category) {
  const c = String(category || '').trim()
  let x = c.replace(/^\s*سداد\s+طلب\s*[-–]\s*/i, '').trim()
  x = x.replace(/^\s*إلغاء\s+سداد\s*[-–]\s*/i, '').trim()
  x = x.replace(/^\s*تصحيح\s+سداد\s*[-–]\s*/i, '').trim()
  x = x.replace(/^\s*إلغاء\s+جزء\s+من\s+سداد\s*[-–]\s*/i, '').trim()
  return x
}

/**
 * @param {{ section?: string, category?: string, notes?: string, transaction_type?: string }} row
 * @returns {string}
 */
export function inferTreasurySection(row) {
  const stored = String(row?.section || '').trim()
  if (stored) return stored

  const category = String(row?.category || '').trim()
  const notes = String(row?.notes || '').trim()
  const txType = String(row?.transaction_type || '').trim().toLowerCase()

  const patterns = [
    /صاف[ٍي]\s*خزنة\s+(\S+?)\/([a-f0-9-]{36})/i,
    /سداد\s+طلب\s+(\S+?)\/([a-f0-9-]{36})/i,
    /إلغاء\s+سداد\s+طلب\s+(\S+?)\/([a-f0-9-]{36})/i,
  ]
  for (const re of patterns) {
    const m = notes.match(re)
    if (m) {
      const mkRaw = m[1]
      const canon = MODULE_KEY_ALIASES[mkRaw] || mkRaw
      let titleGuess = ''
      if (canon === 'marketing_order' || mkRaw === 'marketing_order') {
        titleGuess = titleFromCategoryForMarketing(category) || category
      }
      return sectionForRequest(canon, titleGuess || category)
    }
  }

  const fromPage = notes.match(/\(\s*من\s+صفحة\s+([^)]+)\)/)
  if (fromPage) {
    const fp = String(fromPage[1] || '').trim()
    const low = fp.toLowerCase()
    if (fp.includes('خدمات') && fp.includes('مكتب')) return 'خدمات مكتبية'
    if (fp.includes('منتج') || fp.includes('مخزن') || fp === 'إدارة المنتجات') return 'ادارة المنتجات'
    if (fp.includes('تسويق') || low.includes('marketing') || low.includes('order')) return 'طلبات'
    if (low.includes('pharmacy') || fp.includes('ترخيص') || fp.includes('صيدل')) return 'تراخيص واستشارات قانونية'
    if (fp.includes('قانون') || fp.includes('استشارة') || low.includes('legal')) return 'تراخيص واستشارات قانونية'
    if (fp.includes('ماليات') || low.includes('finance')) return 'الشركة'
  }

  if (txType === 'transfer') return 'الشركة'

  if (notes.includes('موافقة إيداع معل') || notes.includes('موافقة إيداع معلّق')) {
    if (notes.includes('ترخيص') || notes.includes('استشارة')) return 'تراخيص واستشارات قانونية'
    if (notes.includes('مكتبية') || notes.includes('خدمة مكتبية')) return 'خدمات مكتبية'
    if (notes.includes('تسويق') || notes.includes('طلب تسويق')) return 'طلبات'
  }

  const catLow = category.toLowerCase()
  if (category.includes('بيع مخزن') || catLow.includes('inventory')) return 'ادارة المنتجات'

  return ''
}
