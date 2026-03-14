# -*- coding: utf-8 -*-
"""
يقرأ Excel وينشئ:
1. seed/customers.json للديسكتوب (مضمّن في السيتاب)
2. يستورد للـ Backend DB إن وُجد
"""
import os
import sys
import json
import uuid

# Add backend to path
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'tasaheel_backend'))
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'tasaheel_backend.settings')

try:
    import pandas as pd
except ImportError:
    print('pip install pandas openpyxl')
    sys.exit(1)

EXCEL_PATH = r'c:\Users\khale\OneDrive\Desktop\أصحاب صيدليات مصر متصنفة (2).xlsx'
SEED_OUTPUT = os.path.join(os.path.dirname(__file__), '..', 'tasaheel_desktop', 'electron', 'seed', 'customers.json')


def clean_val(v):
    if v is None or (isinstance(v, float) and pd.isna(v)):
        return ''
    s = str(v).strip()
    if s.upper() in ('\\N', 'NAN', 'N/A', 'NULL', 'NONE'):
        return ''
    return s


def main():
    if not os.path.exists(EXCEL_PATH):
        print('File not found:', EXCEL_PATH)
        sys.exit(1)

    print('Reading Excel...')
    df = pd.read_excel(EXCEL_PATH)

    col_map = {'region': 'region', 'area1': 'area1', 'area2': 'area2', 'name': 'client_name', 'telephone': 'phone', 'address': 'address'}
    cols_lower = {str(c).strip().lower(): c for c in df.columns}
    customers = []
    skipped = 0

    for _, row in df.iterrows():
        data = {}
        for excel_col, db_field in col_map.items():
            if excel_col in cols_lower:
                val = clean_val(row.get(cols_lower[excel_col]))
                if val:
                    data[db_field] = val[:255] if db_field != 'address' else val[:500]
        name = data.get('client_name', '')
        phone = data.get('phone', '')
        if not name and not phone:
            skipped += 1
            continue
        data['id'] = str(uuid.uuid4())
        customers.append(data)

    print('Customers:', len(customers), 'Skipped:', skipped)

    os.makedirs(os.path.dirname(SEED_OUTPUT), exist_ok=True)
    with open(SEED_OUTPUT, 'w', encoding='utf-8') as f:
        json.dump(customers, f, ensure_ascii=False)
    print('Seed saved:', SEED_OUTPUT)

    try:
        import django
        django.setup()
        from core.models import Customer
        from django.utils import timezone

        existing = Customer.objects.count()
        print('Importing to Backend...')
        created = 0
        batch = 1000
        for i in range(0, len(customers), batch):
            batch_data = customers[i:i+batch]
            to_create = []
            for d in batch_data:
                to_create.append(Customer(
                    id=d['id'],
                    client_name=d.get('client_name', ''),
                    phone=d.get('phone', ''),
                    address=d.get('address', ''),
                    region=d.get('region', ''),
                    area1=d.get('area1', ''),
                    area2=d.get('area2', ''),
                    total_amount=0,
                    paid_amount=0,
                    created_at=timezone.now(),
                    updated_at=timezone.now(),
                ))
            Customer.objects.bulk_create(to_create)
            created += len(to_create)
            print(f'  {created}...')
        print('Backend import done:', created)
    except Exception as e:
        print('Backend import error:', e)

    print('Done.')


if __name__ == '__main__':
    main()
