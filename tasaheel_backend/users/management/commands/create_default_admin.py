"""
إنشاء مستخدم مدير افتراضي إذا لم يوجد أي مستخدمين.
"""
from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = 'إنشاء مستخدم مدير افتراضي (admin/admin123) إذا لم يوجد مستخدمين'

    def handle(self, *args, **options):
        from django.apps import apps
        User = apps.get_model('users', 'User')

        if User.objects.filter(role='Admin').exists():
            self.stdout.write(self.style.WARNING('يوجد مدير بالفعل.'))
            return

        user = User.objects.create_user(
            username='admin',
            password='admin123',
            role='Admin',
            is_active=True,
        )
        self.stdout.write(self.style.SUCCESS('تم إنشاء المدير الافتراضي: admin / admin123'))
