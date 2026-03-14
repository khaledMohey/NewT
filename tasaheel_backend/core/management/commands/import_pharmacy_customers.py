# -*- coding: utf-8 -*-
"""
استيراد العملاء من ملف Excel (أصحاب صيدليات مصر)
البيانات تُخزَّن في قاعدة البيانات وتصبح ثابتة أينما شغّلت النظام.

الاستخدام:
  python manage.py import_pharmacy_customers "مسار/الملف.xlsx"
  python manage.py import_pharmacy_customers "C:/Users/.../أصحاب صيدليات مصر متصنفة (2).xlsx"

  --dry-run      عرض ما سيتم استيراده دون الحفظ
  --limit 100    استيراد أول 100 صف فقط (للاختبار)
  --batch 500    حجم الدفعة (default: 1000)

الأعمدة المستخدمة: region, area1, area2, name, telephone, address
الأعمدة المتخطاة: id, whatsapp, mobile, facebook, email
"""
import uuid
from django.core.management.base import BaseCommand
from django.utils import timezone
from django.db import transaction

try:
    import pandas as pd
except ImportError:
    pd = None


def clean_val(v):
    if v is None or (isinstance(v, float) and pd is not None and pd.isna(v)):
        return ''
    s = str(v).strip()
    if s.upper() in ('\\N', 'NAN', 'N/A', 'NULL', 'NONE'):
        return ''
    return s


class Command(BaseCommand):
    help = 'استيراد العملاء من Excel إلى قاعدة البيانات بشكل دائم'

    def add_arguments(self, parser):
        parser.add_argument('file', type=str, help='مسار ملف Excel')
        parser.add_argument('--dry-run', action='store_true', help='عرض ما سيتم استيراده دون الحفظ')
        parser.add_argument('--batch', type=int, default=1000, help='حجم الدفعة (default: 1000)')
        parser.add_argument('--limit', type=int, default=0, help='حد أقصى لعدد الصفوف (0 = الكل، للاختبار)')

    def handle(self, *args, **options):
        if pd is None:
            self.stderr.write(self.style.ERROR('ثبّت pandas و openpyxl: pip install pandas openpyxl'))
            return

        path = options['file']
        dry_run = options['dry_run']
        batch_size = options['batch']
        limit = options['limit']

        try:
            df = pd.read_excel(path)
            if limit > 0:
                df = df.head(limit)
        except Exception as e:
            self.stderr.write(self.style.ERROR(f'فشل قراءة الملف: {e}'))
            return

        col_map = {
            'region': 'region',
            'area1': 'area1',
            'area2': 'area2',
            'name': 'client_name',
            'telephone': 'phone',
            'address': 'address',
        }
        cols_lower = {str(c).strip().lower(): c for c in df.columns}
        rows = []
        skipped = 0

        for _, row in df.iterrows():
            data = {}
            for excel_col, db_field in col_map.items():
                if excel_col in cols_lower:
                    orig_col = cols_lower[excel_col]
                    val = clean_val(row.get(orig_col))
                    if val:
                        data[db_field] = val[:255] if db_field != 'address' else val[:500]

            name = data.get('client_name', '')
            phone = data.get('phone', '')
            if not name and not phone:
                skipped += 1
                continue

            rows.append(data)

        self.stdout.write(f'عدد الصفوف في الملف: {len(df)}')
        self.stdout.write(f'سيتم استيراد: {len(rows)} عميل')
        self.stdout.write(f'تم تخطي: {skipped} صف')

        if dry_run:
            self.stdout.write(self.style.WARNING('وضع التجربة - لم يتم الحفظ'))
            if rows:
                self.stdout.write('عينة: ' + str(rows[0]))
            return

        from core.models import Customer

        created = 0
        errors = 0

        with transaction.atomic():
            for i in range(0, len(rows), batch_size):
                batch = rows[i:i + batch_size]
                to_create = []
                for data in batch:
                    try:
                        cust = Customer(
                            id=str(uuid.uuid4()),
                            client_name=data.get('client_name', ''),
                            phone=data.get('phone', ''),
                            address=data.get('address', ''),
                            region=data.get('region', ''),
                            area1=data.get('area1', ''),
                            area2=data.get('area2', ''),
                            total_amount=0,
                            paid_amount=0,
                            created_at=timezone.now(),
                            updated_at=timezone.now(),
                        )
                        to_create.append(cust)
                    except Exception as e:
                        errors += 1

                if to_create:
                    Customer.objects.bulk_create(to_create)
                    created += len(to_create)
                    self.stdout.write(f'  تم حفظ {created} عميل...')

        self.stdout.write(self.style.SUCCESS(f'تم استيراد {created} عميل بنجاح'))
        if errors:
            self.stdout.write(self.style.WARNING(f'أخطاء: {errors}'))
