/**
 * صلاحيات صفحات الداشبورد - تُستخدم عند إنشاء موظف وتحديد الصلاحيات
 */
export const DASHBOARD_PERMISSIONS = [
  { id: 'employees', code: 'employees', name: 'تسجيل الموظفين' },
  { id: 'customers', code: 'customers', name: 'قوائم العملاء' },
  { id: 'establishments', code: 'establishments', name: 'قوائم المنشآت' },
  { id: 'pharmacy-licenses', code: 'pharmacy-licenses', name: 'تراخيص الصيدليات/المخازن' },
  { id: 'marketing-orders', code: 'marketing-orders', name: 'تساهيل تسويق طلبات' },
  { id: 'efficiency-improvement', code: 'efficiency-improvement', name: 'رفع كفاءة' },
  { id: 'marketing-offers', code: 'marketing-offers', name: 'تساهيل تسويق عروض' },
  { id: 'pharmacists', code: 'pharmacists', name: 'تساهيل الصيادلة' },
  { id: 'facilities', code: 'facilities', name: 'تسهيل المنشآت' },
  { id: 'certificates', code: 'certificates', name: 'شهادات' },
  { id: 'invoices', code: 'invoices', name: 'فواتير' },
  { id: 'legal-consultations', code: 'legal-consultations', name: 'استشارات قانونية' },
  { id: 'reports', code: 'reports', name: 'تقارير' },
  { id: 'finances', code: 'finances', name: 'الماليات' },
  { id: 'employee-accounts', code: 'employee-accounts', name: 'حسابات الموظفين' },
  { id: 'activity-data', code: 'activity-data', name: 'بيانات النشاط' },
]
