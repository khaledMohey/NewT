from django.core.management.base import BaseCommand
from permissions.models import Permission


class Command(BaseCommand):
    help = 'إنشاء الصلاحيات الأساسية'

    def handle(self, *args, **options):
        permissions = [
            {'name': 'إنشاء موظف', 'code': 'employee.create'},
            {'name': 'عرض الموظفين', 'code': 'employee.view'},
            {'name': 'تعديل موظف', 'code': 'employee.edit'},
            {'name': 'حذف موظف', 'code': 'employee.delete'},
            # صلاحيات صفحات الداشبورد
            {'name': 'تسجيل الموظفين', 'code': 'employees'},
            {'name': 'قوائم العملاء', 'code': 'customers'},
            {'name': 'قوائم المنشآت', 'code': 'establishments'},
            {'name': 'تراخيص و استشارات قانونيه', 'code': 'pharmacy-licenses'},
            {'name': 'طلبات', 'code': 'marketing-orders'},
            {'name': 'رفع كفاءة', 'code': 'efficiency-improvement'},
            {'name': 'خدمات مكتبية', 'code': 'office-services'},
            {'name': 'تسجيل مدير', 'code': 'manager-registration'},
            {'name': 'عروض', 'code': 'marketing-offers'},
            {'name': 'تشطيبات', 'code': 'tashteebat'},
            {'name': 'التنبيهات', 'code': 'alerts'},
            # أكواد قديمة/صفحات تمت إزالتها (نتركها للتوافق مع بيانات قديمة إن وجدت)
            {'name': 'تساهيل الصيادلة', 'code': 'pharmacists'},
            {'name': 'تسهيل المنشآت', 'code': 'facilities'},
            {'name': 'شهادات', 'code': 'certificates'},
            {'name': 'فواتير', 'code': 'invoices'},
            {'name': 'استشارات قانونية', 'code': 'legal-consultations'},
            {'name': 'تقارير', 'code': 'reports'},
            {'name': 'الماليات', 'code': 'finances'},
            {'name': 'حسابات الموظفين', 'code': 'employee-accounts'},
            {'name': 'بيانات النشاط', 'code': 'activity-data'},
        ]

        created_count = 0
        for perm_data in permissions:
            permission, created = Permission.objects.get_or_create(
                code=perm_data['code'],
                defaults={'name': perm_data['name']}
            )
            if created:
                created_count += 1
                self.stdout.write(
                    self.style.SUCCESS(f'Created permission: {permission.code}')
                )
            else:
                self.stdout.write(
                    self.style.WARNING(f'Permission exists: {permission.code}')
                )

        self.stdout.write(
            self.style.SUCCESS(f'Done. Created {created_count} new permission(s).')
        )
