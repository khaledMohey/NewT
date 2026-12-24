"""Lives in `sync` because `core` has no migrations."""
from django.db import migrations

SQL = ('CREATE TABLE IF NOT EXISTS payment_accounts '
       '(code VARCHAR(10) PRIMARY KEY, name VARCHAR(100) NOT NULL, active BOOLEAN NOT NULL DEFAULT TRUE)')


class Migration(migrations.Migration):
    dependencies = [('sync', '0003_change_log')]
    operations = [migrations.RunSQL(SQL, 'DROP TABLE IF EXISTS payment_accounts')]
