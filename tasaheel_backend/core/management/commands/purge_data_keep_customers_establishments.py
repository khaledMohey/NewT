"""
يمسح بيانات جداول العمليات مع الإبقاء على:

- العملاء والمنشآت وأنواع الخدمات المكتبية
- قائمة الموظفين (employee_accounts_profiles + حضور/رواتب/إجازات)
- حسابات الدخول والصلاحيات

لا يحذف الجداول نفسها — فقط الصفوف (DELETE FROM).

الاستخدام:
  python manage.py purge_data_keep_customers_establishments --yes

معاينة:
  python manage.py purge_data_keep_customers_establishments --dry-run
"""
from django.core.management.base import BaseCommand
from django.db import connection, transaction
from django.db.utils import OperationalError, ProgrammingError

from core.data_purge_keep_masters import (
    CUSTOMER_FINANCIAL_RESET_SQL,
    FORBIDDEN_IN_DELETE,
    PRESERVED_SUMMARY_AR,
    TABLES_DELETE_ORDER,
)


class Command(BaseCommand):
    help = (
        'حذف كل الطلبات والماليات مع الإبقاء على العملاء والمنشآت '
        'وأنواع الخدمات المكتبية وقائمة الموظفين وحسابات الدخول. يتطلب --yes.'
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

        if dry:
            self.stdout.write(self.style.WARNING('وضع معاينة — لن يُنفَّذ أي حذف:'))
            for t in TABLES_DELETE_ORDER:
                self.stdout.write(f'  DELETE FROM {t};')
            self.stdout.write(f'  {CUSTOMER_FINANCIAL_RESET_SQL};')
            self.stdout.write(self.style.SUCCESS(f'لا يُمس: {PRESERVED_SUMMARY_AR}'))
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

        reset_ok = False
        try:
            with transaction.atomic():
                with connection.cursor() as cursor:
                    cursor.execute(CUSTOMER_FINANCIAL_RESET_SQL)
            reset_ok = True
        except (ProgrammingError, OperationalError) as e:
            skipped.append(('customers (reset amounts)', str(e)))

        self.stdout.write(self.style.SUCCESS(f'تم تنفيذ DELETE على {len(deleted)} جدولاً.'))
        for t in deleted:
            self.stdout.write(f'  ✓ {t}')
        if reset_ok:
            self.stdout.write(self.style.SUCCESS('  ✓ تصفير total_amount/paid_amount للعملاء'))
        if skipped:
            self.stdout.write(self.style.WARNING('تُجاهل (غير موجود أو خطأ):'))
            for t, err in skipped:
                self.stdout.write(f'  — {t}: {err[:120]}')
        self.stdout.write(self.style.SUCCESS(f'بُقي بدون مسح: {PRESERVED_SUMMARY_AR}'))
