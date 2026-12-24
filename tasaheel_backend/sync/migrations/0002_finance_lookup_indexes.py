"""(module_key, request_id) lookups. Lives in `sync` because `core` has no migrations."""
from django.db import migrations

INDEXES = [
    ('idx_fpt_module_request', 'finance_payment_transactions'),
    ('idx_fri_module_request', 'finance_request_index'),
]


def forward(apps, schema_editor):
    if schema_editor.connection.vendor != 'postgresql':
        return
    with schema_editor.connection.cursor() as c:
        for name, table in INDEXES:
            c.execute('SELECT to_regclass(%s)', [table])
            if not c.fetchone()[0]:
                continue
            # A failed concurrent build leaves an invalid index that IF NOT EXISTS would keep.
            c.execute('SELECT 1 FROM pg_index WHERE indexrelid = to_regclass(%s) AND NOT indisvalid', [name])
            if c.fetchone():
                c.execute(f'DROP INDEX CONCURRENTLY {name}')
            c.execute(f'CREATE INDEX CONCURRENTLY IF NOT EXISTS {name} ON {table} (module_key, request_id)')


def backward(apps, schema_editor):
    if schema_editor.connection.vendor != 'postgresql':
        return
    with schema_editor.connection.cursor() as c:
        for name, _ in INDEXES:
            c.execute(f'DROP INDEX CONCURRENTLY IF EXISTS {name}')


class Migration(migrations.Migration):
    atomic = False
    dependencies = [('sync', '0001_initial')]
    operations = [migrations.RunPython(forward, backward)]
