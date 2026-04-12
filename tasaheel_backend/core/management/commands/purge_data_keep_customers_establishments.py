"""
يمسح بيانات جداول العمليات مع الإبقاء على:

- العملاء والمنشآت: customers, establishments
- الحسابات والصلاحيات: users, user_permissions, permissions, system_settings, active_sessions
- بيانات الموظفين (الرواتب/الحضور/الإجازات): employee_*

لا يحذف الجداول نفسها — فقط الصفوف (DELETE FROM).

الاستخدام:
  python manage.py purge_data_keep_customers_establishments --yes

معاينة:
  python manage.py purge_data_keep_customers_establishments --dry-run
"""
from django.core.management.base import BaseCommand
from django.db import connection, transaction
from django.db.utils import OperationalError, ProgrammingError

# ترتيب الحذف: الجداول التابعة أولاً.
TABLES_DELETE_ORDER = [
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
    'establishment_types',
    'pharmacy_license_types',
    'sync_logs',
]

# لا يُمس أبداً عبر هذا الأمر (تحقق أمان).
FORBIDDEN_IN_DELETE = frozenset({
    'customers',
    'establishments',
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


class Command(BaseCommand):
    help = (
        'حذف صفوف جداول التشغيل مع الإبقاء على العملاء والمنشآت والموظفين (جداول employee_*) '
        'وحسابات الدخول (users والصلاحيات وإعدادات النظام). يتطلب --yes.'
    )

    def add_arguments(self, parser):
        parser.add_argument(
            '--yes',
            action='store_true',
            help='تأكيد تنفيذ المسح (إلزامي ما عدا وضع dry-run)',
        )
        parser.add_argument(
            '--dry-run',
            action='store_true',
            help='طباعة أوامر DELETE دون تنفيذ',
        )

    def handle(self, *args, **options):
        dry = options['dry_run']
        yes = options['yes']

        if not dry and not yes:
            self.stderr.write(
                self.style.ERROR(
                    'أضف --yes لتنفيذ المسح، أو --dry-run للمعاينة. '
                    'مثال: python manage.py purge_data_keep_customers_establishments --yes'
                )
            )
            return

        for t in TABLES_DELETE_ORDER:
            if t in FORBIDDEN_IN_DELETE:
                raise RuntimeError(f'جدول محظور في قائمة المسح: {t}')

        preserved = (
            'customers, establishments, users, user_permissions, permissions, '
            'system_settings, active_sessions, employee_* (كل جداول الموظفين)'
        )

        if dry:
            self.stdout.write(self.style.WARNING('وضع معاينة — لن يُنفَّذ أي حذف:'))
            for t in TABLES_DELETE_ORDER:
                self.stdout.write(f'  DELETE FROM {t};')
            self.stdout.write(self.style.SUCCESS(f'لا يُمس: {preserved}'))
            return

        deleted = []
        skipped = []

        for table in TABLES_DELETE_ORDER:
            try:
                with transaction.atomic():
                    with connection.cursor() as cursor:
                        cursor.execute(f'DELETE FROM {table}')
                deleted.append(table)
            except (ProgrammingError, OperationalError) as e:
                skipped.append((table, str(e)))

        self.stdout.write(self.style.SUCCESS(f'تم تنفيذ DELETE على {len(deleted)} جدولاً.'))
        for t in deleted:
            self.stdout.write(f'  ✓ {t}')
        if skipped:
            self.stdout.write(self.style.WARNING('تُجاهل (غير موجود أو خطأ):'))
            for t, err in skipped:
                self.stdout.write(f'  — {t}: {err[:120]}')
        self.stdout.write(self.style.SUCCESS(f'بُقي بدون مسح: {preserved}'))
