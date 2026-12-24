from django.test import TestCase

from core import office_warehouse


class OfficeWarehouseSetupTests(TestCase):
    def test_table_setup_runs_on_this_database(self):
        # second call takes the "already ready" path that checks for the sale_price column
        office_warehouse._TABLES_READY = False
        office_warehouse.ensure_office_warehouse_tables()
        office_warehouse.ensure_office_warehouse_tables()
