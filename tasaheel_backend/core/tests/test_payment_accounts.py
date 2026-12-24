"""Extra accounts keep their own balance; cash and bank are untouched by them."""
import uuid
from io import StringIO
from unittest import SkipTest

from django.core.management import call_command
from django.db import connection
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIRequestFactory, force_authenticate

from core import models as m
from core import views as v
from users.models import User

RID = str(uuid.uuid4())


def setUpModule():
    host = connection.settings_dict.get('HOST') or ''
    if connection.vendor != 'sqlite' and host not in ('127.0.0.1', 'localhost'):
        raise SkipTest(f'refusing to run against non-local database host {host!r}')


class PaymentAccountTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command('init_core_tables', stdout=StringIO())
        m.TreasuryTransaction.objects.all().delete()
        cls.admin = User.objects.create_user(username='acc-admin', password=str(uuid.uuid4()), role='Admin')
        cls.employee = User.objects.create_user(username='acc-emp', password=str(uuid.uuid4()), role='Employee')

    def call(self, method, view, data=None, user=None, **kwargs):
        req = getattr(APIRequestFactory(), method)('/x/', data, format=None if method == 'get' else 'json')
        force_authenticate(req, user=user or self.admin)
        return view(req, **kwargs)

    def new(self, name):
        return self.call('post', v.payment_accounts, {'name': name}).data['code']

    def tx(self, kind, amount, method, **extra):
        return self.call('post', v.treasury_transactions,
                         {'transaction_type': kind, 'amount': amount, 'payment_method': method, **extra})

    def summary(self):
        return self.call('get', v.treasury_summary).data

    def balances(self):
        s = self.summary()
        return s['total_cash'], s['total_bank'], s['accounts'], s['current_balance']

    def test_money_stays_in_its_account(self):
        a, b = self.new('فودافون كاش'), self.new('بنك مصر')
        self.tx('deposit', 1000, 'cash')
        self.tx('deposit', 500, a)
        self.assertEqual(self.balances(), (1000, 0, {a: 500}, 1500))
        self.assertEqual(self.tx('expense', 501, a).status_code, 400)
        self.assertEqual(self.tx('expense', 1001, 'cash').status_code, 400, 'account money must not fund cash')
        self.assertEqual(self.tx('expense', 200, a).status_code, 201)
        for source, target, amount in ((a, b, 100), (a, 'cash', 50), ('cash', a, 30), (a, 'bank', 20), ('bank', b, 5)):
            res = self.tx('transfer', amount, f'transfer:{source}->{target}')
            self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(self.balances(), (1020, 15, {a: 160, b: 105}, 1300))
        for source, amount in ((a, 161), ('cash', 1021), ('bank', 16)):
            self.assertEqual(self.tx('transfer', amount, f'transfer:{source}->{b}').status_code, 400, source)
        # a cash <-> bank transfer still sees the effect of account transfers
        self.assertEqual(self.tx('transfer', 1021, 'transfer:cash->bank').status_code, 400)
        self.assertEqual(self.tx('transfer', 1020, 'transfer:cash->bank').status_code, 201)

    def test_without_accounts_nothing_changes(self):
        self.tx('deposit', 100, 'cash')
        self.tx('deposit', 40, 'bank')
        self.tx('deposit', 1, 'something-old')
        self.assertEqual(self.balances(), (101, 40, {}, 141))

    def test_rename_hide_and_permissions(self):
        a = self.new('محفظة')
        self.tx('deposit', 10, a)
        self.assertEqual(self.call('post', v.payment_accounts, {'name': 'محفظة'}).status_code, 400)
        self.assertEqual(self.call('patch', v.payment_account_detail, {'name': 'محفظة ٢'}, code=a).status_code, 200)
        self.assertEqual(self.call('patch', v.payment_account_detail, {'name': 'خزنة'}, code='cash').status_code, 200)
        self.assertEqual(self.call('delete', v.payment_account_detail, code='cash').status_code, 400)
        self.assertEqual(self.call('delete', v.payment_account_detail, code=a).status_code, 200)
        self.assertEqual(self.tx('deposit', 5, a).status_code, 400, 'hidden account takes no new money')
        rows = {r['code']: r for r in self.call('get', v.payment_accounts).data}
        self.assertEqual((rows['cash']['name'], rows[a]['name'], rows[a]['active'], rows[a]['balance']),
                         ('خزنة', 'محفظة ٢', False, 10))
        self.assertNotEqual(self.new('جديد'), a, 'codes are never reused')
        for method, view, kwargs in (('post', v.payment_accounts, {}), ('delete', v.payment_account_detail, {'code': a})):
            self.assertEqual(self.call(method, view, {'name': 'x'}, user=self.employee, **kwargs).status_code, 403)


    def test_reports_show_account_money_on_its_own(self):
        a = self.new('محفظة')
        today = '2026-06-15'
        base = {'transaction_date': today, 'section': 'طلبات', 'created_by_username': 'acc-admin'}
        self.tx('deposit', 1000, 'cash', **base)
        self.tx('deposit', 200, 'bank', **base)
        self.tx('deposit', 500, a, **base)
        self.tx('expense', 50, a, **base)
        self.tx('expense', 10, 'cash', **base)
        period = {'date_from': today, 'date_to': today}

        sections = self.call('get', v.finance_sections_accounts, period).data
        self.assertEqual((sections['totals']['cash_total'], sections['totals']['bank_total'],
                          sections['totals']['accounts'], sections['totals']['deposits_total'],
                          sections['account_names']), (1000, 200, {a: 500}, 1700, {a: 'محفظة'}))

        profit = self.call('get', v.finance_profit_report, period).data
        t = profit['totals']
        self.assertEqual((t['treasury_deposits_cash'], t['treasury_deposits_bank'], t['treasury_deposits_total'],
                          t['net_profit_cash'], t['net_profit_bank'], t['net_profit_total']),
                         (1000, 200, 1700, 990, 200, 1640))
        self.assertEqual(t['accounts'], {a: {'name': 'محفظة', 'deposits': 500, 'expenses': 50, 'service': 0}})
        steps = {s['label']: s['total'] for s in profit['calculation_steps']}
        self.assertEqual((steps['(+) إيداعات الخزنة — محفظة'], steps['(−) مصروفات الخزنة — محفظة']), (500, -50))

        closing = self.call('get', v.finance_employee_closing_report, period).data
        t = closing['totals']
        self.assertEqual((t['payments_cash_total'], t['payments_bank_total'], t['accounts'],
                          t['payments_total'], t['treasury_expenses_total']), (1000, 200, {'محفظة': 500}, 1700, 60))
        mine = next(r for r in closing['by_employee'] if r['username'] == 'acc-admin')
        self.assertEqual(mine['accounts'], {'محفظة': 500})


    def test_request_payments_and_expenses_use_accounts(self):
        a = self.new('محفظة')
        today = '2026-06-15'
        v.FinanceRequestIndex.objects.create(
            id='idx1', module_key='office_service', request_id=RID, title='طلب', price=1000,
            paid_amount=0, remaining_amount=1000, status='unpaid', created_at=timezone.now(), updated_at=timezone.now())
        pay = {'payment_method': a, 'payment_date': today, 'created_by_username': 'acc-admin'}
        self.assertTrue(self.call('post', v.finance_add_payment, {**pay, 'amount': 600}, module_key='office_service', request_id=RID).data['success'])
        self.assertEqual(self.call('post', v.finance_add_payment, {**pay, 'amount': 1, 'payment_method': 'a99'},
                                   module_key='office_service', request_id=RID).status_code, 400)

        expense = {'payment_method': a, 'expense_item': 'بند', 'expense_date': today, 'created_by_username': 'acc-admin'}
        self.assertEqual(self.call('post', v.finance_add_expense, {**expense, 'amount': 601}, module_key='office_service', request_id=RID).status_code, 400)
        self.assertLess(self.call('post', v.finance_add_expense, {**expense, 'amount': 100}, module_key='office_service', request_id=RID).status_code, 300)

        self.assertEqual(v.FinancePaymentTransaction.objects.get().method, a)
        summary = self.call('get', v.treasury_summary).data
        self.assertEqual((summary['total_cash'], summary['total_bank'], summary['accounts']), (0, 0, {a: 500}))

        period = {'date_from': today, 'date_to': today}
        t = self.call('get', v.finance_profit_report, period).data['totals']
        self.assertEqual((t['payments_cash'], t['payments_bank'], t['payments_total'], t['net_profit_cash'],
                          t['net_profit_bank'], t['net_profit_total']), (0, 0, 600, 0, 0, 500))
        t = self.call('get', v.finance_employee_closing_report, period).data['totals']
        self.assertEqual((t['payments_cash_total'], t['payments_bank_total'], t['accounts']), (0, 0, {'محفظة': 600}))
        t = self.call('get', v.finance_sections_accounts, period).data['totals']
        self.assertEqual((t['cash_total'], t['bank_total'], t['accounts']), (0, 0, {a: 600}))

        row = v.FinancePaymentTransaction.objects.get()
        self.assertTrue(self.call('patch', v.finance_payment_detail, {'amount': 650}, pk=row.id).data['success'])
        self.assertEqual(self.call('get', v.treasury_summary).data['accounts'], {a: 550})


    def test_custody_sales_and_warehouse_accept_accounts(self):
        from core import office_warehouse
        a = self.new('محفظة')
        self.tx('deposit', 500, a, transaction_date='2026-06-15')
        issue = {'employee_name': 'موظف', 'payment_method': a, 'movement_date': '2026-06-15'}
        self.assertEqual(self.call('post', v.employee_custody_issue, {**issue, 'amount': 501}).status_code, 400)
        self.assertLess(self.call('post', v.employee_custody_issue, {**issue, 'amount': 200}).status_code, 300)
        self.assertEqual(self.summary()['accounts'], {a: 300})
        self.assertEqual(self.summary()['total_cash'], 0)

        self.assertEqual(office_warehouse._payment_method(a), a)
        with self.assertRaises(ValueError):
            office_warehouse._payment_method('a99')
        from core import inventory_views as inv
        self.assertEqual(self.call('post', inv.inventory_sale_pending_create,
                                   {'lines': [{'product_id': 'x'}], 'payment_method': 'a99'}).status_code, 400)
