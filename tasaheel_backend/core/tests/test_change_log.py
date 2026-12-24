"""The change endpoint must answer "pull everything" whenever it cannot be sure."""
import uuid
from io import StringIO
from unittest import SkipTest, skipUnless

from django.core.management import call_command
from django.db import connection
from django.test import TransactionTestCase

from core import models as m
from sync import change_log


def setUpModule():
    host = connection.settings_dict.get('HOST') or ''
    if connection.vendor != 'sqlite' and host not in ('127.0.0.1', 'localhost'):
        raise SkipTest(f'refusing to run against non-local database host {host!r}')


class ChangeLogTests(TransactionTestCase):
    """TransactionTestCase: each write needs its own committed transaction id."""

    def setUp(self):
        call_command('init_core_tables', stdout=StringIO())

    @skipUnless(connection.vendor == 'sqlite', 'SQLite only')
    def test_sqlite_server_always_pulls_everything(self):
        self.assertTrue(change_log.changes_since(5)['full'])

    @skipUnless(connection.vendor == 'postgresql', 'triggers are PostgreSQL only')
    def test_only_changed_groups_are_reported(self):
        first = change_log.changes_since(None)
        self.assertTrue(first['full'])
        self.assertEqual(change_log.changes_since(first['cursor'])['changed'], [])
        row = m.TreasuryTransaction.objects.create(id=str(uuid.uuid4()), amount=1)
        after = change_log.changes_since(first['cursor'])
        self.assertEqual((after['full'], after['changed']), (False, ['treasury']))
        row.delete()
        self.assertEqual(change_log.changes_since(after['cursor'])['changed'], ['treasury'])
        self.assertTrue(change_log.changes_since(10 ** 15)['full'], 'cursor from before a restore')
