import uuid

from django.utils import timezone

from core import views as v
from core.tests import test_payment_accounts as base
from core.tests.test_payment_accounts import setUpModule  # noqa: F401  (local database only)


class RequestExpenseCountedOnceTests(base.TestCase):
    setUpTestData = classmethod(base.PaymentAccountTests.__dict__['setUpTestData'].__func__)
    call = base.PaymentAccountTests.call

    def test_marketing_request_expense_is_deducted_once(self):
        rid, today = str(uuid.uuid4()), '2026-06-15'
        v.FinanceRequestIndex.objects.create(
            id=str(uuid.uuid4()), module_key='marketing_order', request_id=rid, title='طلب', price=1000,
            paid_amount=0, remaining_amount=1000, status='unpaid', created_at=timezone.now(), updated_at=timezone.now())
        k = {'module_key': 'marketing_order', 'request_id': rid}
        self.call('post', v.finance_add_payment, {'amount': 600, 'payment_method': 'cash', 'payment_date': today}, **k)
        self.call('post', v.finance_add_expense,
                  {'amount': 100, 'payment_method': 'cash', 'expense_item': 'بند', 'expense_date': today}, **k)

        report = self.call('get', v.finance_profit_report, {'date_from': today, 'date_to': today}).data
        t = report['totals']
        self.assertEqual((t['treasury_expenses_total'], t['order_expenses_total'], t['net_profit_total']), (100, 0, 500))
        self.assertEqual([line['method'] for line in report['order_expenses']], ['كاش'])
        self.assertEqual(v._linked_request_withdrawals_by_pair()[('marketing_order', rid)]['total'], 100)
