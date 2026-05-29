"""
مسح كل بيانات صفحة الماليات من قاعدة البيانات (حذف الصفوف فقط — الجداول تبقى).

يشمل:
- finance_request_index، finance_payment_transactions، finance_expense_transactions
- treasury_transactions، pending_treasury_requests، treasury_rejection_log

الاستخدام:
  python manage.py clear_finances_page_data --confirm

بدون --confirm يُطلب منك كتابة yes للتأكيد.
"""
from django.core.management.base import BaseCommand
from django.db import transaction

from core.models import (
    FinanceExpenseTransaction,
    FinancePaymentTransaction,
    FinanceRequestIndex,
    PendingTreasuryRequest,
    TreasuryRejectionLog,
    TreasuryTransaction,
)


class Command(BaseCommand):
    help = 'حذف كل صفوف جداول الماليات والخزنة (بدون إسقاط الجداول)'

    def add_arguments(self, parser):
        parser.add_argument('--confirm', action='store_true', help='تخطي التأكيد التفاعلي')

    def handle(self, *args, **options):
        n_idx = FinanceRequestIndex.objects.count()
        n_pay = FinancePaymentTransaction.objects.count()
        n_exp = FinanceExpenseTransaction.objects.count()
        n_tr = TreasuryTransaction.objects.count()
        n_pend = PendingTreasuryRequest.objects.count()
        n_rej = TreasuryRejectionLog.objects.count()

        self.stdout.write(f'finance_request_index: {n_idx}')
        self.stdout.write(f'finance_payment_transactions: {n_pay}')
        self.stdout.write(f'finance_expense_transactions: {n_exp}')
        self.stdout.write(f'treasury_transactions: {n_tr}')
        self.stdout.write(f'pending_treasury_requests: {n_pend}')
        self.stdout.write(f'treasury_rejection_log: {n_rej}')

        total = n_idx + n_pay + n_exp + n_tr + n_pend + n_rej
        if total == 0:
            self.stdout.write(self.style.SUCCESS('لا توجد بيانات للمسح.'))
            return

        if not options.get('confirm'):
            confirm = input('حذف كل الصفوف أعلاه؟ اكتب yes للتأكيد: ')
            if confirm.strip().lower() != 'yes':
                self.stdout.write('تم الإلغاء.')
                return

        with transaction.atomic():
            d_rej = TreasuryRejectionLog.objects.all().delete()[0]
            d_tr = TreasuryTransaction.objects.all().delete()[0]
            d_pend = PendingTreasuryRequest.objects.all().delete()[0]
            d_exp = FinanceExpenseTransaction.objects.all().delete()[0]
            d_pay = FinancePaymentTransaction.objects.all().delete()[0]
            d_idx = FinanceRequestIndex.objects.all().delete()[0]

        self.stdout.write(
            self.style.SUCCESS(
                f'تم الحذف: index={d_idx}, payments={d_pay}, expenses={d_exp}, '
                f'treasury={d_tr}, pending={d_pend}, rejections={d_rej}'
            )
        )
