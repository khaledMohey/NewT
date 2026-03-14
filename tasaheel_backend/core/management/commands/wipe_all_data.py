"""
Wipe ALL data: PostgreSQL (via Django flush) and optionally backend SQLite.
Run: python manage.py wipe_all_data --confirm

IMPORTANT: Close the backend server and desktop app first to avoid "too many clients" and file locks.
"""
from pathlib import Path

from django.core.management import call_command
from django.core.management.base import BaseCommand
from django.conf import settings


class Command(BaseCommand):
    help = 'Wipe ALL data from PostgreSQL and backend SQLite'

    def add_arguments(self, parser):
        parser.add_argument('--confirm', action='store_true', help='Skip confirmation prompt')

    def handle(self, *args, **options):
        if not options.get('confirm'):
            confirm = input('Delete ALL data? Type "yes" to confirm: ')
            if confirm.lower() != 'yes':
                self.stdout.write('Cancelled.')
                return

        # Flush database (PostgreSQL or SQLite)
        self.stdout.write('Flushing database...')
        try:
            call_command('flush', '--no-input')
            self.stdout.write(self.style.SUCCESS('Database flushed.'))
        except Exception as e:
            self.stdout.write(self.style.ERROR(f'Flush failed: {e}'))
            self.stdout.write('Tip: Close backend and desktop, then retry. Or restart PostgreSQL service.')

        # Delete backend SQLite if it exists
        db_settings = settings.DATABASES.get('default', {})
        if db_settings.get('ENGINE') == 'django.db.backends.sqlite3':
            path = Path(db_settings.get('NAME', ''))
            if path.exists():
                try:
                    path.unlink()
                    self.stdout.write(self.style.SUCCESS(f'Deleted {path}'))
                except Exception as e:
                    self.stdout.write(self.style.ERROR(f'Could not delete SQLite: {e}'))
        else:
            # Check if db.sqlite3 exists anyway (leftover)
            base = Path(settings.BASE_DIR) / 'db.sqlite3'
            if base.exists():
                try:
                    base.unlink()
                    self.stdout.write(self.style.SUCCESS(f'Deleted leftover {base}'))
                except Exception as e:
                    self.stdout.write(self.style.ERROR(f'Could not delete: {e}'))

        self.stdout.write(self.style.SUCCESS('Backend data wiped.'))
