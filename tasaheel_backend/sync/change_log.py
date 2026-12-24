"""
Which tables changed since a client last looked, so idle desktops stop re-downloading everything.

Triggers (PostgreSQL) note (table, transaction id); the client keeps the oldest transaction id that
was still open when it asked, so a slow commit is never skipped.
"""
from django.db import connection

_FINANCE = ('finance_request_index', 'finance_payment_transactions', 'finance_expense_transactions')
_REQUESTS = (
    'pharmacy_licenses', 'marketing_orders', 'certificates', 'legal_consultations', 'pharmacy_marketing_sale',
    'preliminary_inspection_sale', 'licensed_warehouse_marketing', 'place_warehouse_marketing',
    'clinic_medical_center_marketing', 'pharmacist_registration', 'engineering_drawing_request',
    'facility_search_request', 'manager_registration_pharmacy',
)

# One entry per desktop pull, listing every table its response can depend on.
GROUPS = {
    'customers': ('customers', 'customer_payments'),
    'establishments': ('establishments',),
    'licenses': ('pharmacy_licenses',),
    'finance': _FINANCE + _REQUESTS + ('customers', 'establishments'),
    'treasury': ('treasury_transactions',) + _FINANCE,
    'inventory': ('inventory_products', 'inventory_lots', 'inventory_sales', 'inventory_sale_lines',
                  'inventory_daily_closings'),
    'extended': _REQUESTS + (
        'office_service_types', 'employee_accounts_profiles', 'employee_attendance_logs',
        'employee_compensations', 'employee_holidays', 'employee_custody_accounts', 'employee_custody_movements',
    ),
}
TABLES = sorted({t for tables in GROUPS.values() for t in tables})


def _existing(cursor):
    cursor.execute('SELECT t FROM unnest(%s) AS t WHERE to_regclass(t) IS NOT NULL', [TABLES])
    return [row[0] for row in cursor.fetchall()]


def install(cursor):
    """Idempotent; safe to run again after new tables appear."""
    cursor.execute('''CREATE TABLE IF NOT EXISTS sync_change_log (
        txid bigint NOT NULL, tbl text NOT NULL, changed_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (txid, tbl))''')
    # SECURITY DEFINER: logging must never make a business write fail on permissions.
    cursor.execute('''CREATE OR REPLACE FUNCTION sync_log_change() RETURNS trigger
        LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
        BEGIN
            INSERT INTO sync_change_log (txid, tbl) VALUES (txid_current(), TG_TABLE_NAME) ON CONFLICT DO NOTHING;
            RETURN NULL;
        END $$''')
    for table in _existing(cursor):
        for suffix, event in (
            ('rows', 'AFTER INSERT OR DELETE ON {t} FOR EACH ROW'),
            ('upd', 'AFTER UPDATE ON {t} FOR EACH ROW WHEN (OLD.*::text IS DISTINCT FROM NEW.*::text)'),
            ('trunc', 'AFTER TRUNCATE ON {t} FOR EACH STATEMENT'),
        ):
            name = f'sync_log_{suffix}'
            cursor.execute(f'DROP TRIGGER IF EXISTS {name} ON {table}')
            cursor.execute(f'CREATE TRIGGER {name} {event.format(t=table)} EXECUTE PROCEDURE sync_log_change()')


def uninstall(cursor):
    for table in _existing(cursor):
        for suffix in ('rows', 'upd', 'trunc'):
            cursor.execute(f'DROP TRIGGER IF EXISTS sync_log_{suffix} ON {table}')
    cursor.execute('DROP FUNCTION IF EXISTS sync_log_change()')
    cursor.execute('DROP TABLE IF EXISTS sync_change_log')


def changes_since(since):
    """{'full': True} means "pull everything"; it is the answer whenever completeness is not certain."""
    if connection.vendor != 'postgresql':
        return {'full': True, 'cursor': None, 'changed': []}
    with connection.cursor() as c:
        c.execute("SELECT to_regclass('sync_change_log') IS NOT NULL")
        if not c.fetchone()[0]:
            return {'full': True, 'cursor': None, 'changed': []}
        existing = _existing(c)
        c.execute("SELECT count(*) FROM pg_trigger WHERE tgname = 'sync_log_rows' AND tgrelid = ANY(%s::regclass[])",
                  [existing])
        covered = c.fetchone()[0] == len(existing)
        c.execute('SELECT txid_snapshot_xmin(s), txid_snapshot_xmax(s) FROM txid_current_snapshot() AS s')
        xmin, xmax = c.fetchone()
        # A cursor ahead of the database means it was restored from a backup.
        if not covered or since is None or since > xmax:
            c.execute("DELETE FROM sync_change_log WHERE changed_at < now() - interval '7 days'")
            return {'full': True, 'cursor': xmin if covered else None, 'changed': []}
        c.execute('SELECT DISTINCT tbl FROM sync_change_log WHERE txid >= %s', [since])
        tables = {row[0] for row in c.fetchall()}
    return {'full': False, 'cursor': xmin,
            'changed': [group for group, members in GROUPS.items() if tables.intersection(members)]}
