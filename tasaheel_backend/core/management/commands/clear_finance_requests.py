"""
Delete all finance requests (finance_request_index + related payment/expense transactions).
Run: python manage.py clear_finance_requests
Add --confirm to skip confirmation.

للمسح الكامل لصفحة الماليات (الخزنة والطلبات المعلقة وسجل الرفض أيضاً):
  python manage.py clear_finances_page_data --confirm
"""
from django.core.management.base import BaseCommand
from core.models import FinanceRequestIndex, FinancePaymentTransaction, FinanceExpenseTransaction


class Command(BaseCommand):
    help = 'Delete ALL finance requests and related transactions'

    def add_arguments(self, parser):
        parser.add_argument('--confirm', action='store_true', help='Skip confirmation prompt')

    def handle(self, *args, **options):
        count_idx = FinanceRequestIndex.objects.count()
        count_pay = FinancePaymentTransaction.objects.count()
        count_exp = FinanceExpenseTransaction.objects.count()

        self.stdout.write(f'Finance requests: {count_idx}')
        self.stdout.write(f'Payment transactions: {count_pay}')
        self.stdout.write(f'Expense transactions: {count_exp}')

        if count_idx == 0 and count_pay == 0 and count_exp == 0:
            self.stdout.write(self.style.SUCCESS('Nothing to delete.'))
            return

        if not options.get('confirm'):
            confirm = input('Delete ALL? Type "yes" to confirm: ')
            if confirm.lower() != 'yes':
                self.stdout.write('Cancelled.')
                return

        deleted_idx = FinanceRequestIndex.objects.all().delete()[0]
        deleted_pay = FinancePaymentTransaction.objects.all().delete()[0]
        deleted_exp = FinanceExpenseTransaction.objects.all().delete()[0]

        self.stdout.write(self.style.SUCCESS(
            f'Deleted: {deleted_idx} requests, {deleted_pay} payments, {deleted_exp} expenses'
        ))
