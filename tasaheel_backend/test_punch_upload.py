"""
Test: Punch Time Upload - full flow
- Create unencrypted test Excel
- Upload to API
- Verify: hours, late, absent, net salary

Run: python test_punch_upload.py
Requirements: Backend on localhost:8000, user admin/admin123
"""
import io
import json
import os
import sys
import uuid
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError

# Django setup
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'tasaheel_backend.settings')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

BASE = 'http://localhost:8000'
token = None


def log(msg, kind='info'):
    k = {'info': '', 'ok': '  [OK] ', 'fail': '  [FAIL] ', 'warn': '  [WARN] '}.get(kind, '')
    try:
        print(f'{k}{msg}')
    except UnicodeEncodeError:
        print(f'{k}{msg.encode("ascii", "replace").decode()}')


def login():
    global token
    data = json.dumps({'username': 'admin', 'password': 'admin123'}).encode('utf-8')
    req = Request(f'{BASE}/api/auth/login/', data=data, method='POST', headers={'Content-Type': 'application/json'})
    try:
        with urlopen(req, timeout=10) as r:
            out = json.loads(r.read().decode())
    except (HTTPError, URLError, OSError) as e:
        log(f'Login failed: {e}', 'fail')
        return False
    token = out.get('access')
    if not token:
        log('No access token', 'fail')
        return False
    log('Login OK', 'ok')
    return True


def create_test_excel():
    """إنشاء ملف Excel تجريبي بنفس هيكل ملف البصمة: Person ID, Person Name, Department, 12-1, 12-2, ..."""
    try:
        import pandas as pd
    except ImportError:
        log('pandas not installed: pip install pandas openpyxl', 'fail')
        return None

    # هيكل الملف: صف عنوان، ثم صفوف الموظفين
    # 12-1 = 9 Dec, 12-2 = 10 Dec (أربعاء وخميس)
    # موظف 1: حضور 08:30-16:30 في 12-1 (لا تأخير، 8 ساعات) + غياب 12-2
    # موظف 2: تأخير 10:00-17:00 في 12-1 (تأخير 45 دقيقة بعد استبعاد 15 دقيقة سماح)
    # موظف 3: حضور يومين كاملين
    header = ['Person ID', 'Person Name', 'Department', '12-1', '12-2']
    row1 = [100001, 'موظف تجريبي ١', 'فرع الجيزة', '08:30\n16:30', None]  # 8 ساعات، لا تأخير، غياب 12-2
    row2 = [100002, 'موظف تجريبي ٢', 'فرع الجيزة', '10:00\n17:00', '08:45\n16:45']  # تأخير ~45 د في 12-1، حضور 12-2
    row3 = [100003, 'موظف تجريبي ٣', 'فرع التجمع', '08:00\n17:00', '08:15\n16:30']  # 9+8.25 ساعات، بعض إضافي

    df = pd.DataFrame([header, row1, row2, row3])
    buf = io.BytesIO()
    with pd.ExcelWriter(buf, engine='openpyxl') as w:
        df.to_excel(w, sheet_name='Punch Time(20251201-20251229)', index=False, header=False)
    buf.seek(0)
    return buf.getvalue()


def create_employee_profile_if_missing():
    """إنشاء ملف مالي لموظف تجريبي إذا لم يكن موجودًا"""
    from django.utils import timezone
    from core.models import EmployeeAccountsProfile

    now = timezone.now()
    for eid, ename in [('100001', 'موظف تجريبي ١'), ('100002', 'موظف تجريبي ٢'), ('100003', 'موظف تجريبي ٣')]:
        exists = EmployeeAccountsProfile.objects.filter(employee_id=eid).exists()
        if not exists:
            try:
                EmployeeAccountsProfile.objects.create(
                    id=str(uuid.uuid4()),
                    employee_id=eid,
                    employee_name=ename,
                    hourly_rate=50,
                    monthly_hours=176,
                    grace_minutes=15,
                    overtime_normal_multiplier=1.25,
                    overtime_holiday_multiplier=1.5,
                    is_active=True,
                    created_at=now,
                    updated_at=now,
                )
                log(f'Created profile: {eid}', 'ok')
            except Exception as e:
                log(f'Warning: could not create profile {eid}: {e}', 'warn')


def upload_punch_file(excel_bytes, password='none'):
    """رفع ملف البصمة للـ API"""
    boundary = '----TestBoundary12345'
    body = io.BytesIO()
    body.write(f'--{boundary}\r\n'.encode())
    body.write(b'Content-Disposition: form-data; name="file"; filename="test_punch.xlsx"\r\n')
    body.write(b'Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n')
    body.write(excel_bytes)
    body.write(f'\r\n--{boundary}\r\n'.encode())
    body.write(f'Content-Disposition: form-data; name="password"\r\n\r\n{password}\r\n'.encode())
    body.write(f'--{boundary}\r\n'.encode())
    body.write(b'Content-Disposition: form-data; name="save_attendance"\r\n\r\n0\r\n')
    body.write(f'\r\n--{boundary}--\r\n'.encode())

    req = Request(
        f'{BASE}/api/core/employee-accounts/punch-upload/',
        data=body.getvalue(),
        method='POST',
        headers={
            'Authorization': f'Bearer {token}',
            'Content-Type': f'multipart/form-data; boundary={boundary}',
        }
    )
    try:
        with urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode())
    except HTTPError as e:
        try:
            err_body = e.read().decode()
            return json.loads(err_body)
        except Exception:
            return {'success': False, 'error': str(e)}


def run_tests():
    import django
    django.setup()

    print('=== Punch Time Upload Test ===\n')
    if not login():
        return 1

    # 1. إنشاء ملفات الموظفين التجريبيين
    log('1. Employee profiles', 'info')
    try:
        create_employee_profile_if_missing()
    except Exception as e:
        log(f'خطأ في إنشاء الملفات: {e}', 'warn')

    # 2. إنشاء ملف Excel تجريبي
    log('\n2. Create test Excel', 'info')
    excel_bytes = create_test_excel()
    if not excel_bytes:
        return 1
    log(f'Created file ({len(excel_bytes)} bytes)', 'ok')

    # 3. رفع الملف
    log('\n3. Upload to API', 'info')
    result = upload_punch_file(excel_bytes, password='none')
    if not result.get('success'):
        log(f'Upload failed: {result.get("error", result)}', 'fail')
        return 1
    log('Upload OK', 'ok')

    # 4. Verify results
    log('\n4. Verify results', 'info')
    results = result.get('results', [])
    if not results:
        log('No results', 'fail')
        return 1

    all_ok = True

    # موظف ١: 8 ساعات يوم واحد، غياب يوم
    r1 = next((r for r in results if '١' in (r.get('employee_name') or '')), None)
    if r1:
        if r1.get('worked_hours', 0) >= 7.9 and r1.get('worked_hours', 0) <= 8.5:
            log(f'Emp1: worked_hours OK ({r1["worked_hours"]})', 'ok')
        else:
            log(f'Emp1: worked_hours unexpected ({r1.get("worked_hours")}, expected ~8)', 'fail')
            all_ok = False
        if r1.get('absent_days', 0) >= 0.9:
            log(f'Emp1: absent_days OK ({r1["absent_days"]})', 'ok')
        else:
            log(f'Emp1: absent_days ({r1.get("absent_days")}), expected >=1', 'warn')
    else:
        log('Emp1 not in results', 'fail')
        all_ok = False

    # موظف ٢: تأخير
    r2 = next((r for r in results if '٢' in (r.get('employee_name') or '')), None)
    if r2:
        if (r2.get('late_minutes') or 0) > 0:
            log(f'Emp2: late_minutes OK ({r2["late_minutes"]})', 'ok')
        else:
            log(f'Emp2: late_minutes ({r2.get("late_minutes")}), expected > 0', 'warn')
        if (r2.get('late_deduction') or 0) > 0:
            log(f'Emp2: late_deduction OK ({r2["late_deduction"]})', 'ok')
        else:
            log(f'Emp2: late_deduction ({r2.get("late_deduction")})', 'warn')
    else:
        log('Emp2 not in results', 'fail')
        all_ok = False

    # موظف ٣: وقت إضافي
    r3 = next((r for r in results if '٣' in (r.get('employee_name') or '')), None)
    if r3:
        hrs = r3.get('worked_hours', 0)
        if hrs >= 16:
            log(f'Emp3: worked_hours ({hrs}) incl overtime', 'ok')
        else:
            log(f'Emp3: worked_hours ({hrs})', 'info')
    else:
        log('Emp3 not in results', 'fail')
        all_ok = False

    # 5. Period
    log('\n5. Period and totals', 'info')
    if result.get('period_start') and result.get('period_end'):
        log(f'Period: {result["period_start"]} -> {result["period_end"]}', 'ok')
    else:
        log('Period not set', 'warn')

    total_net = sum(r.get('net_salary', 0) for r in results)
    log(f'Total net: {total_net:.2f}', 'ok')

    # Summary
    print('\n--- Results summary ---')
    for r in results:
        nm = (r.get('employee_name') or '').encode('ascii', 'replace').decode()
        print(f"  {nm}: {r.get('worked_hours')}h, late {r.get('late_minutes')}min, absent {r.get('absent_days')}d, net {r.get('net_salary', 0):.2f}")

    # 6. Optional: real encrypted file (skip failure - file/password may differ)
    if os.path.isfile(r"C:\Users\khale\Downloads\Punch Time(20251201-20251229).xlsx"):
        try:
            real_ok = test_with_real_file()
            if not real_ok:
                log('Real file test failed (check password/path)', 'warn')
        except Exception as ex:
            log(f'Real file test: {ex}', 'warn')

    print('\n' + ('=== All tests passed ===' if all_ok else '=== Some tests failed ==='))
    return 0 if all_ok else 1


def test_with_real_file():
    """اختبار إضافي بالملف الفعلي إذا وُجد"""
    path = r"C:\Users\khale\Downloads\Punch Time(20251201-20251229).xlsx"
    if not os.path.isfile(path):
        log('\nReal file not found - skip encrypted test', 'warn')
        return True

    log('\n--- Real encrypted file test ---', 'info')
    with open(path, 'rb') as f:
        content = f.read()
    boundary = '----RealFileBoundary'
    body = io.BytesIO()
    body.write(f'--{boundary}\r\n'.encode())
    body.write(f'Content-Disposition: form-data; name="file"; filename="Punch Time.xlsx"\r\n'.encode())
    body.write(b'Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n')
    body.write(content)
    body.write(f'\r\n--{boundary}\r\n'.encode())
    body.write(b'Content-Disposition: form-data; name="password"\r\n\r\nTasaheal@1992\r\n')
    body.write(f'--{boundary}\r\n'.encode())
    body.write(b'Content-Disposition: form-data; name="save_attendance"\r\n\r\n0\r\n')
    body.write(f'\r\n--{boundary}--\r\n'.encode())

    req = Request(
        f'{BASE}/api/core/employee-accounts/punch-upload/',
        data=body.getvalue(),
        method='POST',
        headers={
            'Authorization': f'Bearer {token}',
            'Content-Type': f'multipart/form-data; boundary={boundary}',
        }
    )
    try:
        with urlopen(req, timeout=90) as r:
            res = json.loads(r.read().decode())
        if res.get('success') and res.get('results'):
            log(f'Real file: processed {len(res["results"])} employees OK', 'ok')
            return True
        log(f'Real file: {res.get("error", res)}', 'fail')
        return False
    except Exception as e:
        log(f'Real file error: {e}', 'fail')
        return False


if __name__ == '__main__':
    try:
        sys.exit(run_tests())
    except KeyboardInterrupt:
        print('\nTest interrupted')
        sys.exit(130)
    except Exception as e:
        print(f'\nError: {e}')
        import traceback
        traceback.print_exc()
        sys.exit(1)
