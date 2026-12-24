"""Grouped database sums must give exactly what summing row by row in Python gives."""
import itertools
import uuid
from decimal import Decimal
from io import StringIO
from unittest import SkipTest

from django.core.management import call_command
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext

from core import models as m
from core import views as v


def setUpModule():
    host = connection.settings_dict.get('HOST') or ''
    if connection.vendor != 'sqlite' and host not in ('127.0.0.1', 'localhost'):
        raise SkipTest(f'refusing to run against non-local database host {host!r}')


def row_by_row(rows):
    """Reference: the loop _treasury_aggregate_totals used before."""
    t = dict.fromkeys(('total_deposits', 'total_expenses', 'total_cash_d', 'total_cash_e', 'total_cash_t_out',
                       'total_cash_t_in', 'total_bank_d', 'total_bank_e', 'total_bank_t_in', 'total_bank_t_out'), 0.0)
    count = 0
    for tx in rows:
        count += 1
        amt = v._treasury_effective_amount(tx)
        pm = (tx.payment_method or 'cash').strip().lower()
        kind = (tx.transaction_type or '').strip()
        way = 'cash' if pm in ('', 'cash') else 'bank' if pm == 'bank' else None
        if kind in ('deposit', 'expense'):
            t['total_deposits' if kind == 'deposit' else 'total_expenses'] += amt
            if way:
                t[f'total_{way}_{"d" if kind == "deposit" else "e"}'] += amt
        elif kind == 'transfer':
            if pm == 'cash_to_bank':
                t['total_cash_t_out'] += amt
                t['total_bank_t_in'] += amt
            elif pm == 'bank_to_cash':
                t['total_bank_t_out'] += amt
                t['total_cash_t_in'] += amt
    return {**{k: round(x, 2) for k, x in t.items()}, 'transactions_count': count}


class TreasuryTotalsTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command('init_core_tables', stdout=StringIO())
        types = ['deposit', 'expense', 'transfer', ' deposit\t', '', None, 'other']
        methods = ['cash', 'bank', 'BANK ', '', None, 'cash_to_bank', 'bank_to_cash', 'visa']
        statuses = ['active', 'cancelled', ' Cancelled\n', None]
        notes = [None, 'plain', 'office_service/x يُخصم بالمستقطعات', 'office_service/x خصم مستقطعات من الإيداع',
                 'office_service/x', 'يُخصم بالمستقطعات']
        categories = [None, ' مستقطعات يومية ', 'other']
        rows = []
        for i, (kind, pm, status) in enumerate(itertools.product(types, methods, statuses)):
            rows.append(m.TreasuryTransaction(
                id=str(uuid.uuid4()), transaction_type=kind, payment_method=pm, status=status,
                notes=notes[i % len(notes)], category=categories[i % len(categories)],
                amount=Decimal('0.10') * (i % 97) + Decimal('0.01') * (i % 3),
                branch=('giza', 'tagamoa', None)[i % 3],
            ))
        for kind, note, category in itertools.product(['deposit', 'expense'], notes, categories):
            rows.append(m.TreasuryTransaction(id=str(uuid.uuid4()), transaction_type=kind, notes=note,
                                              category=category, amount=Decimal('1234567.89'), payment_method='cash'))
        m.TreasuryTransaction.objects.bulk_create(rows)

    def test_matches_row_by_row_for_every_branch(self):
        for branch in (None, 'giza', 'tagamoa', 'syndicate_giza'):
            qs = v._treasury_qs_by_branch(branch)
            self.assertEqual(v._treasury_aggregate_totals(qs), row_by_row(qs), branch)

    def test_empty(self):
        qs = m.TreasuryTransaction.objects.none()
        self.assertEqual(v._treasury_aggregate_totals(qs), row_by_row(qs))

    def test_one_query(self):
        with CaptureQueriesContext(connection) as q:
            v._treasury_aggregate_totals(v._treasury_qs_by_branch(None))
        self.assertEqual(len(q), 1)
