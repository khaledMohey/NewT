#!/usr/bin/env python
"""
اختبار فلتر الفروع وحفظ الفرع/الموظف على كل صفحات النظام.
يشغّل: python test_branch_and_pages.py
"""
import os
import sys
import uuid
import json
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'tasaheel_backend.settings')
import django
django.setup()

BASE = 'http://127.0.0.1:8000'

def _req(method, url, data=None, token=None, params=None):
    if params:
        url = url + '?' + urlencode(params)
    h = {'Content-Type': 'application/json'}
    if token:
        h['Authorization'] = f'Bearer {token}'
    body = json.dumps(data).encode() if data else None
    req = Request(url, data=body, headers=h, method=method)
    try:
        with urlopen(req, timeout=15) as r:
            raw = r.read().decode()
            return r.status, json.loads(raw) if raw.strip() else None
    except HTTPError as e:
        raw = e.read().decode() if e.fp else ''
        try:
            return e.code, json.loads(raw) if raw.strip() else raw
        except Exception:
            return e.code, raw
    except URLError as e:
        return None, str(e.reason)

def get_token():
    """تسجيل دخول والحصول على JWT"""
    code, out = _req('POST', f'{BASE}/api/auth/login/', {'username': 'admin', 'password': 'admin123'})
    if code != 200 or not out:
        print('Login failed. Ensure user admin/admin123 exists.')
        return None
    return out.get('access')

def test_list_with_branch(token, name, url, params_with_branch):
    """GET قائمة مع branch=tagamoa"""
    code, data = _req('GET', url, token=token, params=params_with_branch)
    if code != 200:
        print(f'  [LIST] {name}: error {code}')
        return None
    if data is None:
        data = []
    if not isinstance(data, list):
        data = [data] if data else []
    n = len(data) if isinstance(data, list) else 'N/A'
    print(f'  [LIST] {name}: OK (count branch=tagamoa: {n})')
    return data

def test_create_with_branch(token, name, url, payload):
    """POST إنشاء سجل مع branch و created_by"""
    payload = dict(payload)
    payload['branch'] = 'tagamoa'
    payload['created_by_user_id'] = str(uuid.uuid4())
    payload['created_by_username'] = 'admin'
    code, out = _req('POST', url, data=payload, token=token)
    if code not in (200, 201):
        print(f'  [CREATE] {name}: error {code}' + (f' - {str(out)[:150]}' if out else ''))
        return None
    id_val = out.get('id', out.get('success')) if isinstance(out, dict) else out
    print(f'  [CREATE] {name}: OK (id={id_val})')
    return out

def main():
    print('=== Ensure server runs on port 8000 ===\n')
    token = get_token()
    if not token:
        return
    print('Login OK.\n')

    list_tests = [
        ('Customers', f'{BASE}/api/core/customers/', {'branch': 'tagamoa'}),
        ('Establishments', f'{BASE}/api/core/establishments/', {'branch': 'tagamoa'}),
        ('Pharmacy Licenses', f'{BASE}/api/core/pharmacy-licenses/', {'branch': 'tagamoa'}),
        ('Marketing Orders', f'{BASE}/api/core/marketing-orders/', {'branch': 'tagamoa'}),
        ('Pharmacy Marketing Sale', f'{BASE}/api/core/pharmacy-marketing-sale/', {'branch': 'tagamoa'}),
        ('Preliminary Inspection', f'{BASE}/api/core/preliminary-inspection/', {'branch': 'tagamoa'}),
        ('Licensed Warehouse', f'{BASE}/api/core/licensed-warehouse-marketing/', {'branch': 'tagamoa'}),
        ('Place Warehouse', f'{BASE}/api/core/place-warehouse-marketing/', {'branch': 'tagamoa'}),
        ('Ad Campaign', f'{BASE}/api/core/ad-campaign/', {'branch': 'tagamoa'}),
        ('Pharmacist Registration', f'{BASE}/api/core/pharmacist-registration/', {'branch': 'tagamoa'}),
        ('Engineering Drawing', f'{BASE}/api/core/engineering-drawing-request/', {'branch': 'tagamoa'}),
        ('Facility Search', f'{BASE}/api/core/facility-search-request/', {'branch': 'tagamoa'}),
        ('Finance Summary', f'{BASE}/api/core/finance/dashboard/summary/', {'branch': 'tagamoa'}),
        ('Finance Requests', f'{BASE}/api/core/finance/requests/', {'branch': 'tagamoa'}),
        ('Treasury Transactions', f'{BASE}/api/core/treasury/transactions/', {'branch': 'tagamoa'}),
    ]

    print('--- Branch filter (lists) ---')
    for name, url, params in list_tests:
        test_list_with_branch(token, name, url, params)

    print('\n--- Create with branch/created_by ---')
    test_create_with_branch(token, 'Customer', f'{BASE}/api/core/customers/create/', {
        'client_name': 'Test branch filter', 'phone': '000', 'total_amount': 0, 'paid_amount': 0,
    })
    test_create_with_branch(token, 'Establishment', f'{BASE}/api/core/establishments/create/', {
        'establishment_name': 'Test branch filter', 'address': 'Address',
    })
    test_create_with_branch(token, 'Pharmacy Marketing Sale', f'{BASE}/api/core/pharmacy-marketing-sale/create/', {
        'client_data': {'service_price': 100}, 'marketing_data': {}, 'price': 100, 'paid_amount': 0,
    })
    test_create_with_branch(token, 'معاينة أولية', f'{BASE}/api/core/preliminary-inspection/create/', {
        'client_data': {}, 'pharmacist_data': {}, 'marketing_data': {}, 'price': 50, 'paid_amount': 0,
    })

    # التحقق: قائمة العملاء بعد الإنشاء يجب أن تحتوي على السجل الجديد عند فلتر tagamoa
    print('\n--- التحقق: قائمة العملاء بعد الإنشاء (branch=tagamoa) ---')
    test_list_with_branch(token, 'العملاء بعد إنشاء', f'{BASE}/api/core/customers/', {'branch': 'tagamoa', 'search': 'تجربة فلتر'})

    print('\n=== انتهى الاختبار ===')

if __name__ == '__main__':
    main()
