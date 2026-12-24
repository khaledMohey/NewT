"""
Core datetime columns are naive and hold UTC. Invented data only; run with:
    python manage.py test core                      (local PostgreSQL via DB_* variables)
    DB_USE_SQLITE=true python manage.py test core
"""
import re
from datetime import datetime, timedelta, timezone
from io import StringIO

from django.apps import apps
from django.core.management import call_command
from django.db import connection, models
from django.test import TestCase
from rest_framework.test import APIClient

from core import models as m
from core import views as v
from users.models import User

from .test_sections_accounts import new_id, setUpModule  # noqa: F401  (local-database guard)

UTC = timezone.utc
H = timedelta(hours=1)


def when(hour, minute=0):
    return datetime(2026, 3, 10, hour, minute, tzinfo=UTC)


def raw_times(table, pk):
    """Stored values as the database holds them, bypassing Django's conversion."""
    with connection.cursor() as c:
        c.execute(f'SELECT created_at, updated_at FROM {table} WHERE id = %s', [pk])
        return tuple(str(x)[:19] for x in c.fetchone())


class Base(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command('init_core_tables', stdout=StringIO())
        cls.user = User.objects.create_user(username='utc-test', password=new_id(), role='Admin')

    def client_(self):
        client = APIClient()
        client.force_authenticate(self.user)
        return client

    def sale(self, price=100, at=None):
        rid = new_id()
        m.PharmacyMarketingSale.objects.create(id=rid, price=price, paid_amount=0, created_at=at or when(10),
                                               updated_at=at or when(10))
        return rid

    def index_of(self, rid):
        return m.FinanceRequestIndex.objects.get(request_id=rid)

    def index_snapshot(self):
        with connection.cursor() as c:
            c.execute('SELECT * FROM finance_request_index ORDER BY id')
            return c.fetchall()

    def writes_during(self, fn):
        """INSERT/UPDATE statements on the index, and rows removed by any DELETE."""
        seen = []

        def capture(execute, sql, params, many, context):
            result = execute(sql, params, many, context)
            match = re.match(r'\s*(INSERT|UPDATE|DELETE)\b', sql, re.I)
            if match and 'finance_request_index' in sql:
                verb = match.group(1).upper()
                if verb != 'DELETE' or context['cursor'].rowcount > 0:
                    seen.append(verb)
            return result

        with connection.execute_wrapper(capture):
            fn()
        return seen


class FieldTests(Base):
    def test_every_core_datetime_field_is_covered_and_no_other_app(self):
        def classes(label):
            return [type(f).__name__ for model in apps.get_app_config(label).get_models()
                    for f in model._meta.local_fields if isinstance(f, models.DateTimeField)]

        self.assertEqual(classes('core'), ['UTCDateTimeField'] * 71)
        for label in ('users', 'permissions', 'sync'):
            self.assertNotIn('UTCDateTimeField', classes(label))

    def test_naive_column_is_read_as_utc(self):
        if connection.vendor == 'postgresql':
            with connection.cursor() as c:
                c.execute("SELECT data_type FROM information_schema.columns WHERE table_name = "
                          "'finance_request_index' AND column_name = 'created_at'")
                self.assertEqual(c.fetchone()[0], 'timestamp without time zone')
        rid = self.sale()
        with connection.cursor() as c:
            c.execute("UPDATE pharmacy_marketing_sale SET created_at = '2026-03-10 20:45:00' WHERE id = %s", [rid])
        value = m.PharmacyMarketingSale.objects.get(id=rid).created_at
        self.assertEqual(value, when(20, 45))
        self.assertEqual(value.utcoffset(), timedelta(0))
        listed = m.PharmacyMarketingSale.objects.filter(id=rid).values_list('created_at', flat=True)[0]
        self.assertEqual(listed, when(20, 45))

    def test_save_twice_keeps_both_timestamps(self):
        rid = self.sale(at=when(20, 45))
        for _ in range(2):
            m.PharmacyMarketingSale.objects.get(id=rid).save()
        self.assertEqual(raw_times('pharmacy_marketing_sale', rid), ('2026-03-10 20:45:00',) * 2)

    def test_timestamp_with_time_zone_is_unchanged(self):
        before = User.objects.get(pk=self.user.pk).created_at
        self.assertIsNotNone(before.tzinfo)
        User.objects.get(pk=self.user.pk).save()
        self.assertEqual(User.objects.get(pk=self.user.pk).created_at, before)

    def test_aware_value_is_left_alone(self):
        field = m.FinanceRequestIndex._meta.get_field('created_at')
        value = datetime(2026, 3, 10, 12, tzinfo=timezone(3 * H))
        self.assertIs(field.from_db_value(value, None, connection), value)

    def test_api_sends_the_utc_offset(self):
        rid = self.sale(at=when(20, 45))
        response = self.client_().get('/api/core/finance/requests/')
        row = next(r for r in response.json() if r['request_id'] == rid)
        self.assertEqual(row['updated_at'], '2026-03-10T20:45:00Z')  # DRF's spelling of +00:00


class IndexSyncTests(Base):
    def test_old_three_hour_shift_is_not_rewritten_but_data_changes_are(self):
        rid = self.sale()
        v._sync_finance_index()
        row = self.index_of(rid)
        keys = ('title', 'customer_name', 'customer_phone', 'customer_national_id', 'customer_address',
                'receipt_number', 'price', 'paid_amount', 'remaining_amount', 'status', 'updated_at', 'extra_payload')
        base = {k: getattr(row, k) for k in keys}

        def rewrites(offset, **changes):
            return not v._finance_index_row_matches(row, {**base, 'updated_at': row.updated_at + offset, **changes}, None)

        shifted_is_legacy = connection.vendor == 'postgresql'  # SQLite never had the shift
        self.assertFalse(rewrites(0 * H))
        self.assertEqual(rewrites(3 * H), not shifted_is_legacy)
        for offset in (2 * H, 4 * H, 6 * H, 9 * H, -3 * H, 3 * H + timedelta(microseconds=1)):
            self.assertTrue(rewrites(offset), offset)
        for offset in (0 * H, 3 * H):
            self.assertTrue(rewrites(offset, price=999.0))
            self.assertTrue(rewrites(offset, paid_amount=1.0))

    def test_reads_and_sync_leave_a_legacy_row_untouched(self):
        rid = self.sale()
        v._sync_finance_index()
        if connection.vendor == 'postgresql':  # the value the old code left behind
            m.FinanceRequestIndex.objects.filter(request_id=rid).update(updated_at=when(7))
        before = self.index_snapshot()
        client = self.client_()
        urls = ('finance/requests/', 'finance/dashboard/summary/', f'finance/requests/pharmacy_marketing_sale/{rid}/',
                'finance/sections-accounts/', 'treasury/summary/', 'alerts/due/')

        def read_twice():
            for _ in range(2):
                for url in urls:
                    self.assertEqual(client.get('/api/core/' + url).status_code, 200, url)
                v._sync_finance_index()

        self.assertEqual(self.writes_during(read_twice), [])
        self.assertEqual(self.index_snapshot(), before)

    def test_financial_edit_updates_only_that_row_once(self):
        edited, other = self.sale(), self.sale()
        v._sync_finance_index()
        created = raw_times('finance_request_index', self.index_of(edited).id)[0]
        untouched = raw_times('finance_request_index', self.index_of(other).id)
        m.PharmacyMarketingSale.objects.filter(id=edited).update(price=600, updated_at=when(13))
        self.assertEqual(self.writes_during(v._sync_finance_index), ['UPDATE'])
        row = self.index_of(edited)
        self.assertEqual((float(row.price), row.updated_at), (600.0, when(13)))
        self.assertEqual(raw_times('finance_request_index', row.id)[0], created)
        self.assertEqual(raw_times('finance_request_index', self.index_of(other).id), untouched)
        self.assertEqual(self.writes_during(v._sync_finance_index), [])

    def test_new_record_appears_with_its_own_time(self):
        rid = self.sale(at=when(20, 45))
        v._sync_finance_index()
        self.assertEqual(raw_times('finance_request_index', self.index_of(rid).id), ('2026-03-10 20:45:00',) * 2)


class CustodyPurgeTests(Base):
    """Which movements a treasury deletion removes. Expected values are the behaviour before this change."""

    ROWS = [('issue1', 'issue', 8), ('settle1', 'settlement', 9), ('return1', 'return', 15),
            ('issue2', 'issue', 16), ('settle2', 'settlement', 17)]

    def deleted_by(self, target, linked):
        account, tx_id = new_id(), new_id()
        m.EmployeeCustodyAccount.objects.create(id=account, employee_name=f'emp-{account}', created_at=when(7),
                                                updated_at=when(7))
        ids = {}
        for i, (name, kind, hour) in enumerate(self.ROWS):
            ids[name] = new_id()
            m.EmployeeCustodyMovement.objects.create(
                id=ids[name], account_id=account, movement_type=kind, amount=100 + i, movement_date='2026-03-10',
                treasury_transaction_id=tx_id if linked and name == target else None,
                created_at=when(hour), updated_at=when(hour))
        amount = 100 + [r[0] for r in self.ROWS].index(target)
        v._purge_custody_for_treasury_transaction(m.TreasuryTransaction(
            id=tx_id, amount=amount, transaction_date='2026-03-10', notes=f'employee:emp-{account}',
            category=f'عهدة موظف — emp-{account}'))
        left = set(m.EmployeeCustodyMovement.objects.filter(account_id=account).values_list('id', flat=True))
        return [name for name, pk in ids.items() if pk not in left]

    def test_deleted_movements(self):
        cycle = connection.vendor != 'postgresql'  # PostgreSQL removes the issue only; SQLite the whole cycle
        issue1 = ['issue1', 'settle1', 'return1'] if cycle else ['issue1']
        issue2 = ['issue2', 'settle2'] if cycle else ['issue2']
        for linked in (True, False):
            self.assertEqual(self.deleted_by('issue1', linked), issue1, linked)
            self.assertEqual(self.deleted_by('issue2', linked), issue2, linked)
        self.assertEqual(self.deleted_by('settle1', True), ['settle1'])
        self.assertEqual(self.deleted_by('return1', True), ['return1'])
