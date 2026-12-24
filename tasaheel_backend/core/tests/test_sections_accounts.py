"""
Fixture tests for finance/sections-accounts/. All data here is invented.

Run against a LOCAL PostgreSQL (Django creates and drops its own test_<name> database):
    DB_HOST=127.0.0.1 DB_PORT=55432 DB_USER=... DB_PASSWORD=... DB_NAME=Tasaheel_Audit \
    python manage.py test core
"""
import json
import uuid
from datetime import datetime, timezone
from io import StringIO
from unittest import SkipTest

from django.core.management import call_command
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIRequestFactory, force_authenticate

from core import models as m
from core.views import SECTION_LABELS, finance_sections_accounts
from users.models import User

LICENSES, ORDERS_SECTION, OFFICE = SECTION_LABELS[0], SECTION_LABELS[1], SECTION_LABELS[5]
MARCH = {'date_from': '2026-03-01', 'date_to': '2026-03-31'}


def setUpModule():
    host = connection.settings_dict.get('HOST') or ''
    if connection.vendor != 'sqlite' and host not in ('127.0.0.1', 'localhost'):
        raise SkipTest(f'refusing to run against non-local database host {host!r}')


def new_id():
    return str(uuid.uuid4())


def at(day):
    return datetime.fromisoformat(f'{day}T12:00:00').replace(tzinfo=timezone.utc)


class SectionsAccountsTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command('init_core_tables', stdout=StringIO())
        cls.user = User.objects.create_user(username='sections-test', password=new_id(), role='Admin')

    # --- helpers ---------------------------------------------------------
    def request_row(self, module_key, rid=None, day='2026-03-10', status='paid', branch=None,
                    extra=None, updated='2026-03-10'):
        rid = rid or new_id()
        m.FinanceRequestIndex.objects.create(
            id=new_id(), module_key=module_key, request_id=rid, title='', status=status, branch=branch,
            extra_payload=extra if isinstance(extra, (str, type(None))) else json.dumps(extra),
            created_at=at(day) if day else None, updated_at=at(updated),
        )
        return rid

    def office(self, service, **kwargs):
        return self.request_row('office_service', extra={'service_expenses': service}, **kwargs)

    def pay(self, module_key, rid, amount=1000, status='active', day='2026-03-10', branch=None, method='cash'):
        m.FinancePaymentTransaction.objects.create(
            id=new_id(), module_key=module_key, request_id=rid, amount=amount, status=status,
            payment_date=day, branch=branch, method=method, created_at=at('2026-03-10'),
        )

    def treasury(self, tx_type, amount, notes='', day='2026-03-10', branch=None, status='active',
                 section=None, category=''):
        m.TreasuryTransaction.objects.create(
            id=new_id(), transaction_type=tx_type, amount=amount, notes=notes, transaction_date=day,
            branch=branch, status=status, section=section, category=category, payment_method='cash',
            created_at=at('2026-03-10'), updated_at=at('2026-03-10'),
        )

    def license(self, rid, service):
        m.PharmacyLicense.objects.create(
            id=rid, license_type='x', service_expenses=service, created_at=at('2026-03-10'),
            updated_at=at('2026-03-10'),
        )

    def report(self, **params):
        request = APIRequestFactory().get('/api/core/finance/sections-accounts/', {**MARCH, **params})
        force_authenticate(request, user=self.user)
        response = finance_sections_accounts(request)
        self.assertEqual(response.status_code, 200)
        return response.data

    def row(self, section, **params):
        return next(r for r in self.report(**params)['rows'] if r['section'] == section)

    # --- approval --------------------------------------------------------
    def test_unpaid_request_has_no_service_expense(self):
        self.office(50)
        row = self.row(OFFICE)
        self.assertEqual((row['requests_count'], row['expenses_total']), (1, 0))

    def test_cancelled_payment_still_approves(self):
        rid = self.office(50)
        self.pay('office_service', rid, status='cancelled')
        row = self.row(OFFICE)
        self.assertEqual((row['expenses_total'], row['paid_total']), (50, 0))

    def test_treasury_note_alone_approves_ignoring_branch_date_and_status(self):
        rid = self.office(50, branch='giza')
        self.treasury('deposit', 10, notes=f'سداد طلب office_service/{rid.upper()}', day='2025-01-01',
                      branch='tagamoa', status='cancelled')
        self.assertEqual(self.row(OFFICE, branch='giza')['expenses_total'], 50)

    def test_note_on_an_expense_does_not_approve(self):
        rid = self.office(50)
        self.treasury('expense', 10, notes=f'office_service/{rid}', day='2025-01-01')
        self.assertEqual(self.row(OFFICE)['expenses_total'], 0)

    def test_request_id_that_is_not_a_uuid_approved_by_note(self):
        rid = self.office(50, rid='OFFLINE-17')
        self.treasury('deposit', 10, notes=f'office_service/{rid}', day='2025-01-01')
        self.assertEqual(self.row(OFFICE)['expenses_total'], 50)

    def test_license_alias_in_both_directions(self):
        a, b = new_id(), new_id()
        self.license(a, 30)
        self.license(b, 12)
        self.request_row('pharmacy_license', rid=a)
        self.request_row('pharmacy_licenses', rid=b)
        self.pay('pharmacy_licenses', a)
        self.pay('pharmacy_license', b)
        self.assertEqual(self.row(LICENSES)['expenses_total'], 42)

    # --- service expense sources -----------------------------------------
    def test_service_expense_sources(self):
        lic, order, legal = new_id(), new_id(), new_id()
        self.license(lic, 1)
        m.MarketingOrder.objects.create(id=order, service_expenses=2, created_at=at('2026-03-10'),
                                        updated_at=at('2026-03-10'))
        m.LegalConsultation.objects.create(id=legal, service_expenses=4, created_at=at('2026-03-10'),
                                           updated_at=at('2026-03-10'))
        for mk, rid in (('pharmacy_licenses', lic), ('marketing_order', order), ('legal_consultation', legal)):
            # the source record wins over whatever the index payload says
            self.request_row(mk, rid=rid, extra={'service_expenses': 999})
            self.pay(mk, rid)
        sale = self.request_row('pharmacy_marketing_sale', extra={'serviceExpenses': '8'})
        bad = self.request_row('office_service', extra='{not json')
        missing = self.request_row('marketing_order', extra={'service_expenses': 999})  # no source record
        for mk, rid in (('pharmacy_marketing_sale', sale), ('office_service', bad), ('marketing_order', missing)):
            self.pay(mk, rid)
        self.assertEqual(self.row(LICENSES)['expenses_total'], 5)
        self.assertEqual(self.row(ORDERS_SECTION)['expenses_total'], 10)
        self.assertEqual(self.row(OFFICE)['expenses_total'], 0)

    def test_duplicate_index_rows_use_the_newest_payload(self):
        rid = new_id()
        self.office(7, rid=rid, updated='2026-03-20')
        self.office(3, rid=rid, updated='2026-03-01')
        self.pay('office_service', rid)
        row = self.row(OFFICE)
        self.assertEqual((row['requests_count'], row['expenses_total']), (1, 7))

    # --- dates, branches, exclusions -------------------------------------
    def test_empty_dates_are_included_and_out_of_range_excluded(self):
        rid = self.office(5, day=None)
        self.pay('office_service', rid, amount=100, day='')
        self.pay('office_service', rid, amount=999, day='2026-04-01')
        other = self.office(50, day='2026-04-01')
        self.pay('office_service', other, amount=1, day='2026-04-01')
        m.FinanceExpenseTransaction.objects.create(id=new_id(), module_key='office_service', request_id=rid,
                                                   amount=2, expense_date='', created_at=at('2026-03-10'))
        row = self.row(OFFICE)
        self.assertEqual((row['requests_count'], row['paid_total'], row['expenses_total']), (1, 100, 7))

    def test_branch_includes_null_and_empty(self):
        for branch, amount in (('giza', 1), (None, 2), ('', 4), ('tagamoa', 8)):
            rid = self.office(amount, branch=branch)
            self.pay('office_service', rid, amount=amount * 100, branch=branch)
            self.treasury('expense', amount * 10, branch=branch, section=OFFICE)
        row = self.row(OFFICE, branch='giza')
        self.assertEqual((row['requests_count'], row['paid_total'], row['expenses_total']), (3, 700, 77))

    def test_cancelled_requests_and_customers_are_excluded(self):
        gone = self.office(50, status='cancelled')
        self.pay('office_service', gone, status='cancelled')
        cust = self.request_row('customers', extra={'service_expenses': 9})
        self.pay('customers', cust, amount=0)
        report = self.report()
        self.assertEqual(report['totals']['requests_count'], 0)
        self.assertEqual(report['totals']['expenses_total'], 0)

    def test_treasury_rows_are_summed_as_stored(self):
        """Current behaviour: no cancellation or documentation-deduction filter on treasury rows."""
        self.treasury('expense', 10, section=OFFICE, status='cancelled')
        self.treasury('expense', 20, section=OFFICE, category='مستقطعات يومية',
                      notes=f'خصم مستقطعات من الإيداع office_service/{new_id()}')
        self.treasury('deposit', 40, section=OFFICE, status='cancelled')
        row = self.row(OFFICE)
        self.assertEqual((row['expenses_total'], row['deposits_total']), (30, 40))

    def test_section_filter_returns_one_row(self):
        rid = self.office(5)
        self.pay('office_service', rid)
        data = self.report(section=OFFICE)
        self.assertEqual([r['section'] for r in data['rows']], [OFFICE])
        self.assertEqual(data['totals']['expenses_total'], 5)

    # --- performance -----------------------------------------------------
    def test_query_count_does_not_grow_with_requests(self):
        for _ in range(30):
            rid = self.office(1)
            self.pay('office_service', rid)
            self.office(1)  # unpaid: the old code also scanned treasury notes for these
        with CaptureQueriesContext(connection) as queries:
            row = self.row(OFFICE)
        self.assertEqual(row['expenses_total'], 30)
        self.assertLessEqual(len(queries), 20, f'{len(queries)} queries')
