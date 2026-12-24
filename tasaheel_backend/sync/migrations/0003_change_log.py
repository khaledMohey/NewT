from django.db import migrations

from sync import change_log


def forward(apps, schema_editor):
    if schema_editor.connection.vendor == 'postgresql':
        with schema_editor.connection.cursor() as cursor:
            change_log.install(cursor)


def backward(apps, schema_editor):
    if schema_editor.connection.vendor == 'postgresql':
        with schema_editor.connection.cursor() as cursor:
            change_log.uninstall(cursor)


class Migration(migrations.Migration):
    dependencies = [('sync', '0002_finance_lookup_indexes')]
    operations = [migrations.RunPython(forward, backward)]
