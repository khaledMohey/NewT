"""
جداول تُمسح عند تصفير التشغيل مع الإبقاء على:
- العملاء (customers)
- المنشآت وأنواعها (establishments, establishment_types)
- أنواع الخدمات المكتبية (office_service_types)
- قائمة الموظفين (employee_accounts_profiles + حضور/رواتب/إجازات/تعويضات)
- حسابات الدخول (users, permissions, …)
"""

# ترتيب الحذف: الجداول التابعة أولاً.
TABLES_DELETE_ORDER = [
    'employee_custody_movements',
    'employee_custody_accounts',
    'employee_custody_records',
    'inventory_sale_lines',
    'inventory_sales',
    'inventory_lots',
    'inventory_daily_closings',
    'inventory_products',
    'finance_payment_transactions',
    'finance_expense_transactions',
    'finance_request_index',
    'treasury_rejection_log',
    'pending_treasury_requests',
    'treasury_transactions',
    'pharmacy_licenses',
    'pharmacy_marketing_sale',
    'preliminary_inspection_sale',
    'licensed_warehouse_marketing',
    'place_warehouse_marketing',
    'clinic_medical_center_marketing',
    'pharmacist_registration',
    'engineering_drawing_request',
    'facility_search_request',
    'marketing_orders',
    'certificates',
    'legal_consultations',
    'manager_registration_pharmacy',
    'customer_payments',
    'alerts_dismissed',
    'sync_logs',
    'sync_queue',
]

FORBIDDEN_IN_DELETE = frozenset({
    'customers',
    'establishments',
    'establishment_types',
    'office_service_types',
    'pharmacy_license_types',
    'users',
    'user_permissions',
    'permissions',
    'system_settings',
    'active_sessions',
    'employee_accounts_profiles',
    'employee_attendance_logs',
    'employee_compensations',
    'employee_holidays',
    'employee_payroll_cycles',
    'employee_payroll_lines',
    'django_migrations',
})

PRESERVED_SUMMARY_AR = (
    'customers, establishments, establishment_types, office_service_types, '
    'pharmacy_license_types, users, user_permissions, permissions, '
    'system_settings, active_sessions, employee_* (بيانات قائمة الموظفين)'
)

# تصفير أرصدة العملاء بعد مسح المدفوعات والطلبات.
CUSTOMER_FINANCIAL_RESET_SQL = (
    'UPDATE customers SET total_amount = 0, paid_amount = 0 '
    'WHERE total_amount IS NOT NULL OR paid_amount IS NOT NULL'
)
