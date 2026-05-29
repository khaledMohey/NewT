"""
اختبار فلتر الفروع وحفظ الفرع/الموظف على كل واجهات الـ API.
تشغيل: python test_branch_filter.py
"""
import os
import sys
import django
import json
import uuid
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'tasaheel_backend.settings')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
django.setup()

BASE = 'http://localhost:8000'
token = None


def login():
    global token
    data = json.dumps({'username': 'admin', 'password': 'admin123'}).encode('utf-8')
    req = Request(f'{BASE}/api/auth/login/', data=data, method='POST', headers={'Content-Type': 'application/json'})
    try:
        with urlopen(req, timeout=10) as r:
            out = json.loads(r.read().decode())
    except HTTPError as e:
        print('Login failed:', e.code, e.read().decode()[:200])
        return False
    token = out.get('access')
    if not token:
        print('No access token in response')
        return False
    print('Login OK')
    return True


def headers():
    return {'Authorization': f'Bearer {token}', 'Content-Type': 'application/json'}


def test_list_with_branch(name, url, params=None):
    ok = True
    for branch in ('tagamoa', 'giza', 'syndicate_giza'):
        q = (params or {}).copy()
        q['branch'] = branch
        qs = '&'.join(f'{k}={v}' for k, v in q.items())
        full = f'{url}?{qs}' if qs else url
        req = Request(full, headers=headers(), method='GET')
        try:
            with urlopen(req, timeout=10) as r:
                if r.status != 200:
                    print(f'  [FAIL] {name} branch={branch} -> {r.status}')
                    ok = False
                else:
                    print(f'  [OK]   {name} branch={branch} -> 200')
        except HTTPError as e:
            print(f'  [FAIL] {name} branch={branch} -> {e.code}')
            ok = False
    return ok


def test_create_with_branch(name, url, payload):
    payload = dict(payload)
    payload.setdefault('branch', 'tagamoa')
    payload.setdefault('created_by_user_id', str(uuid.uuid4()))
    payload.setdefault('created_by_username', 'test_user')
    data = json.dumps(payload).encode('utf-8')
    req = Request(url, data=data, method='POST', headers=headers())
    try:
        with urlopen(req, timeout=10) as r:
            if r.status not in (200, 201):
                print(f'  [FAIL] {name} create -> {r.status}')
                return False
            print(f'  [OK]   {name} create -> {r.status}')
            return True
    except HTTPError as e:
        body = e.read().decode()[:150]
        print(f'  [FAIL] {name} create -> {e.code} {body}')
        return False


def main():
    print('=== Branch filter + created_by API test ===\n')
    if not login():
        return 1

    all_ok = True

    lists = [
        ('customers', f'{BASE}/api/core/customers/'),
        ('establishments', f'{BASE}/api/core/establishments/'),
        ('pharmacy-licenses', f'{BASE}/api/core/pharmacy-licenses/'),
        ('marketing-orders', f'{BASE}/api/core/marketing-orders/'),
        ('pharmacy-marketing-sale', f'{BASE}/api/core/pharmacy-marketing-sale/'),
        ('preliminary-inspection', f'{BASE}/api/core/preliminary-inspection/'),
        ('licensed-warehouse-marketing', f'{BASE}/api/core/licensed-warehouse-marketing/'),
        ('place-warehouse-marketing', f'{BASE}/api/core/place-warehouse-marketing/'),
        ('ad-campaign', f'{BASE}/api/core/ad-campaign/'),
        ('pharmacist-registration', f'{BASE}/api/core/pharmacist-registration/'),
        ('engineering-drawing-request', f'{BASE}/api/core/engineering-drawing-request/'),
        ('facility-search-request', f'{BASE}/api/core/facility-search-request/'),
        ('certificates', f'{BASE}/api/core/certificates/'),
        ('legal-consultations', f'{BASE}/api/core/legal-consultations/'),
        ('finance-summary', f'{BASE}/api/core/finance/dashboard/summary/'),
        ('finance-requests', f'{BASE}/api/core/finance/requests/'),
        ('treasury-summary', f'{BASE}/api/core/treasury/summary/'),
        ('treasury-transactions', f'{BASE}/api/core/treasury/transactions/'),
        ('employee-profiles', f'{BASE}/api/core/employee-accounts/profiles/'),
        ('employee-attendance', f'{BASE}/api/core/employee-accounts/attendance/'),
        ('employee-compensations', f'{BASE}/api/core/employee-accounts/compensations/'),
    ]
    print('--- List endpoints (branch filter) ---')
    for name, url in lists:
        if not test_list_with_branch(name, url):
            all_ok = False

    print('\n--- Create endpoints (branch + created_by) ---')
    creates = [
        ('customer', f'{BASE}/api/core/customers/create/', {'client_name': 'Test', 'total_amount': 0, 'paid_amount': 0}),
        ('establishment', f'{BASE}/api/core/establishments/create/', {'establishment_name': 'Test', 'establishment_type': 'Test'}),
        ('pharmacy-marketing-sale', f'{BASE}/api/core/pharmacy-marketing-sale/create/', {'price': 0, 'paid_amount': 0, 'client_data': {}, 'establishment_data': {}, 'marketing_data': {}, 'media_json': {}}),
        ('preliminary-inspection', f'{BASE}/api/core/preliminary-inspection/create/', {'price': 0, 'paid_amount': 0, 'client_data': {}, 'pharmacist_data': {}, 'marketing_data': {}, 'media_json': {}}),
        ('marketing-order', f'{BASE}/api/core/marketing-orders/create/', {'order_type': 'test', 'price': 0, 'paid_amount': 0, 'client_data': {}, 'establishment_data': {}, 'order_data': {}}),
        ('certificate', f'{BASE}/api/core/certificates/create/', {'certificate_type': 'experience-certificate', 'price': 0, 'paid_amount': 0, 'client_data': {}, 'establishment_data': {}, 'form_data': {}}),
        ('legal-consultation', f'{BASE}/api/core/legal-consultations/create/', {'consultation_type': 'legal-consultations-form', 'price': 0, 'paid_amount': 0, 'client_data': {}, 'establishment_data': {}, 'form_data': {}}),
    ]
    for name, url, payload in creates:
        if not test_create_with_branch(name, url, payload):
            all_ok = False

    print('\n' + ('=== All tests passed ===' if all_ok else '=== Some tests failed ==='))
    return 0 if all_ok else 1


if __name__ == '__main__':
    sys.exit(main())
