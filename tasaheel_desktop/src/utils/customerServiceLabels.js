/** تسميات عربية لـ module_key في فهرس المالية — لعرض سجل خدمات العميل */
export const CUSTOMER_SERVICE_MODULE_LABELS = {
  customers: 'العملاء',
  pharmacy_licenses: 'تراخيص واستشارات قانونية',
  pharmacy_license: 'تراخيص واستشارات قانونية',
  legal_consultation: 'تراخيص واستشارات قانونية',
  pharmacy_marketing_sale: 'تسويق صيدلية',
  preliminary_inspection_sale: 'معاينة أولية',
  licensed_warehouse_marketing: 'تسويق مخزن مرخص',
  place_warehouse_marketing: 'مكان يصلح مخزن',
  clinic_medical_center_marketing: 'تسويق عيادة / مركز طبي',
  pharmacist_registration: 'تسجيل صيدلي',
  engineering_drawing_request: 'رسم هندسي',
  facility_search_request: 'البحث عن منشأة',
  office_service: 'خدمات مكتبية',
  marketing_order: 'طلبات',
  certificate: 'شهادات + فواتير',
  manager_registration_pharmacy: 'تسجيل مدير',
}

export const labelForModuleKey = (moduleKey, fallbackTitle) => {
  if (!moduleKey) return fallbackTitle || 'خدمة'
  return CUSTOMER_SERVICE_MODULE_LABELS[moduleKey] || fallbackTitle || moduleKey
}

/** نص يبدو كمفتاح تقني module_key وليس عربيًا */
const looksLikeModuleSlug = (s) => /^[a-z][a-z0-9_]*$/i.test(String(s || '').trim())

const finalizeHistoryLabel = (moduleKey, candidate, base) => {
  const c = String(candidate || '').trim()
  if (!c) return base || 'خدمة'
  if (looksLikeModuleSlug(c)) return base || 'خدمة'
  if (moduleKey && c === moduleKey) return base || 'خدمة'
  return c
}

/** تسمية سطر واحد في سجل الخدمات: وصف + نوع الخدمة؛ فاصل " - " الأول فقط (UUID لا يُفصّل). */
export const formatHistoryDisplayLabel = (moduleKey, title) => {
  const base = labelForModuleKey(moduleKey, '')
  const t = String(title || '').trim()
  if (!t) return base || 'خدمة'
  // عناوين قديمة للفهرس: "تساهيل تسويق طلبات - صيدلية — ايجار"
  if (moduleKey === 'marketing_order' && t.includes('تساهيل تسويق طلبات')) {
    const rest = t.replace(/^[\s\S]*?تساهيل تسويق طلبات\s*[-–]\s*/u, '').trim()
    if (rest) {
      const inner = rest.replace(/\s*—\s*/g, '، ').replace(/\s+/g, ' ').trim()
      return finalizeHistoryLabel(moduleKey, `طلبات (${inner})`, base)
    }
  }
  if (t.includes(' — ')) {
    const head = t.split(' — ')[0].trim()
    if (head && head.length > 2) return finalizeHistoryLabel(moduleKey, head, base)
  }
  const dashIdx = t.indexOf(' - ')
  if (dashIdx !== -1) {
    const a = t.slice(0, dashIdx).trim()
    const b = t.slice(dashIdx + 3).trim()
    if (a && b) {
      if (b.length <= 64 && !(b.length > 28 && (b.match(/-/g) || []).length >= 4)) {
        return finalizeHistoryLabel(moduleKey, `${a} (${b})`, base)
      }
      return finalizeHistoryLabel(moduleKey, a.length > 2 ? a : base, base)
    }
  }
  if (moduleKey && t.toLowerCase().startsWith(String(moduleKey).toLowerCase())) {
    const rest = t.slice(String(moduleKey).length).replace(/^[-–:\s]+/u, '').trim()
    if (rest) return finalizeHistoryLabel(moduleKey, rest, base)
    return base || t
  }
  if (t.length < 120) return finalizeHistoryLabel(moduleKey, t, base)
  return base || t
}
