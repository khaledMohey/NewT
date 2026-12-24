/**
 * صلاحيات صفحات الداشبورد - تُستخدم عند إنشاء موظف وتحديد الصلاحيات
 */
export const DASHBOARD_PERMISSIONS = [
  { id: 'employees', code: 'employees', name: 'تسجيل الموظفين' },
  { id: 'customers', code: 'customers', name: 'قوائم العملاء' },
  { id: 'establishments', code: 'establishments', name: 'قوائم المنشآت' },
  { id: 'pharmacy-licenses', code: 'pharmacy-licenses', name: 'تراخيص و استشارات قانونيه' },
  { id: 'marketing-orders', code: 'marketing-orders', name: 'طلبات' },
  { id: 'efficiency-improvement', code: 'efficiency-improvement', name: 'رفع كفاءة' },
  { id: 'office-services', code: 'office-services', name: 'خدمات مكتبية' },
  { id: 'office-warehouse', code: 'office-warehouse', name: 'المخزن' },
  { id: 'manager-registration', code: 'manager-registration', name: 'تسجيل مدير' },
  { id: 'marketing-offers', code: 'marketing-offers', name: 'عروض' },
  { id: 'tashteebat', code: 'tashteebat', name: 'تشطيبات' },
  { id: 'alerts', code: 'alerts', name: 'التنبيهات' },
  { id: 'reports', code: 'reports', name: 'تقارير' },
  { id: 'finances', code: 'finances', name: 'الماليات' },
  { id: 'product-management', code: 'product-management', name: 'إدارة المنتجات' },
  { id: 'employee-accounts', code: 'employee-accounts', name: 'حسابات الموظفين' },
  { id: 'activity-data', code: 'activity-data', name: 'بيانات النشاط' },
]

export const PHARMACY_LICENSE_PARENT = 'pharmacy-licenses'

export const PHARMACY_LICENSE_SECTIONS = [
  { code: 'pharmacy-licenses.licenses', tab: 'التراخيص', name: 'التراخيص' },
  { code: 'pharmacy-licenses.client-accounts', tab: 'حسابات عملاء التراخيص', name: 'حسابات عملاء التراخيص' },
  { code: 'pharmacy-licenses.ownership-transfer', tab: 'نقل الملكية', name: 'نقل الملكية' },
  { code: 'pharmacy-licenses.engineering-drawing', tab: 'تعديل رسم هندسي', name: 'تعديل رسم هندسي' },
  { code: 'pharmacy-licenses.warehouse-renewal', tab: 'تجديد مدة سريان مخزن', name: 'تجديد مدة سريان مخزن' },
  { code: 'pharmacy-licenses.legal', tab: 'استشارات قانونية', name: 'استشارات قانونية' },
]

export const LEGAL_CONSULTATION_SECTIONS = [
  { code: 'pharmacy-licenses.legal.minutes-violations', optionId: 'minutes-violations', name: 'نموذج محاضر و مخالفات' },
  { code: 'pharmacy-licenses.legal.consultations-form', optionId: 'legal-consultations-form', name: 'استشارات قانونيه' },
  { code: 'pharmacy-licenses.legal.syndicate-problems', optionId: 'syndicate-problems', name: 'نموذج مشاكل النقابه' },
  { code: 'pharmacy-licenses.legal.company-formation', optionId: 'company-formation', name: 'تأسيس شركات' },
]

export const PHARMACY_LICENSE_SECTION_CODES = PHARMACY_LICENSE_SECTIONS.map((item) => item.code)
export const LEGAL_CONSULTATION_SECTION_CODES = LEGAL_CONSULTATION_SECTIONS.map((item) => item.code)
export const PHARMACY_LICENSE_CHILD_CODES = [...PHARMACY_LICENSE_SECTION_CODES, ...LEGAL_CONSULTATION_SECTION_CODES]
export const PHARMACY_LICENSE_ACCESS_CODES = [PHARMACY_LICENSE_PARENT, ...PHARMACY_LICENSE_CHILD_CODES]

const asList = (permissions) => (Array.isArray(permissions) ? permissions : [])

export const hasAnyPharmacyLicenseSection = (permissions) =>
  PHARMACY_LICENSE_CHILD_CODES.some((code) => asList(permissions).includes(code))

export const canAccessPharmacyLicenses = (permissions, role) => {
  if (role === 'Admin') return true
  return PHARMACY_LICENSE_ACCESS_CODES.some((code) => asList(permissions).includes(code))
}

export const canSeePharmacyLicenseTab = (permissions, role, tab) => {
  if (role === 'Admin') return true
  const list = asList(permissions)
  const section = PHARMACY_LICENSE_SECTIONS.find((item) => item.tab === tab)
  if (!section) return false
  if (!hasAnyPharmacyLicenseSection(list)) return list.includes(PHARMACY_LICENSE_PARENT)
  if (tab === 'استشارات قانونية') {
    return list.includes(section.code) || LEGAL_CONSULTATION_SECTION_CODES.some((code) => list.includes(code))
  }
  return list.includes(section.code)
}

export const canSeeLegalConsultationOption = (permissions, role, optionId) => {
  if (role === 'Admin') return true
  if (!canSeePharmacyLicenseTab(permissions, role, 'استشارات قانونية')) return false
  const list = asList(permissions)
  const hasSpecificLegal = LEGAL_CONSULTATION_SECTION_CODES.some((code) => list.includes(code))
  if (!hasSpecificLegal) return true
  const section = LEGAL_CONSULTATION_SECTIONS.find((item) => item.optionId === optionId)
  return !!section && list.includes(section.code)
}

export const permissionLabel = (code) => {
  const page = DASHBOARD_PERMISSIONS.find((item) => item.code === code)
  if (page) return page.name
  const section = PHARMACY_LICENSE_SECTIONS.find((item) => item.code === code)
  if (section) return section.name
  const legal = LEGAL_CONSULTATION_SECTIONS.find((item) => item.code === code)
  if (legal) return legal.name
  return code
}

export const expandLegacyPharmacyPermissions = (permissions) => {
  const list = asList(permissions)
  if (!list.includes(PHARMACY_LICENSE_PARENT) || hasAnyPharmacyLicenseSection(list)) return list
  return [...list, ...PHARMACY_LICENSE_CHILD_CODES]
}

export const togglePharmacyLicensePermission = (permissions, code) => {
  const list = expandLegacyPharmacyPermissions(permissions)
  const checked = list.includes(code)
  let next = checked ? list.filter((item) => item !== code) : [...list, code]

  if (code === PHARMACY_LICENSE_PARENT) {
    next = checked
      ? next.filter((item) => item !== PHARMACY_LICENSE_PARENT && !PHARMACY_LICENSE_CHILD_CODES.includes(item))
      : [...new Set([...next, PHARMACY_LICENSE_PARENT, ...PHARMACY_LICENSE_CHILD_CODES])]
    return next
  }

  const legalSection = PHARMACY_LICENSE_SECTIONS.find((item) => item.tab === 'استشارات قانونية')
  if (code === legalSection.code) {
    next = checked
      ? next.filter((item) => item !== legalSection.code && !LEGAL_CONSULTATION_SECTION_CODES.includes(item))
      : [...new Set([...next, legalSection.code, ...LEGAL_CONSULTATION_SECTION_CODES])]
  }

  if (LEGAL_CONSULTATION_SECTION_CODES.includes(code) && !checked) {
    next = [...new Set([...next, legalSection.code, PHARMACY_LICENSE_PARENT])]
  }

  if (PHARMACY_LICENSE_SECTION_CODES.includes(code) && !checked) {
    next = [...new Set([...next, PHARMACY_LICENSE_PARENT])]
  }

  const legalStillOn = LEGAL_CONSULTATION_SECTION_CODES.some((item) => next.includes(item))
  if (!legalStillOn) next = next.filter((item) => item !== legalSection.code)
  else next = [...new Set([...next, legalSection.code, PHARMACY_LICENSE_PARENT])]

  const anyChild = PHARMACY_LICENSE_CHILD_CODES.some((item) => next.includes(item))
  if (!anyChild) next = next.filter((item) => item !== PHARMACY_LICENSE_PARENT)
  return next
}
