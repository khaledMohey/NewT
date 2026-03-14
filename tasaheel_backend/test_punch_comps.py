"""
Test: Why compensations (خصم/مكافأة) are not applied for محمد درديري 206802
Run: python test_punch_comps.py
"""
import os
import sys
import io

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'tasaheel_backend.settings')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import django
django.setup()

from core.models import EmployeeAccountsProfile, EmployeeCompensation

# Target employee
PERSON_ID = '206802'
PERSON_NAME = 'محمد درديري'
EXCEL_PATH = r"C:\Users\khale\Downloads\Punch Time(20251201-20251229).xlsx"
PASSWORD = 'Tasaheal@1992'

def main():
    print("=== Test: Compensations for 206802 ===\n")

    # 1. Check profile
    profiles = list(EmployeeAccountsProfile.objects.filter(is_active=True))
    print(f"1. Total profiles: {len(profiles)}")
    profile = None
    for p in profiles:
        eid = str(p.employee_id or '').strip()
        ename = (p.employee_name or '').strip()
        if eid == PERSON_ID or ename == PERSON_NAME:
            profile = p
            print(f"   FOUND profile: id={p.id}, employee_id={p.employee_id!r}")
            break
    if not profile:
        print(f"   NO profile for {PERSON_ID} / {PERSON_NAME}")
        print("   First 5 profile employee_ids:", [str(p.employee_id) for p in profiles[:5]])
    else:
        print(f"   Profile ID (for comp match): {profile.id!r}")

    # 2. Check ALL compensations (any date)
    all_comps = list(EmployeeCompensation.objects.all().order_by('-comp_date'))
    print(f"\n2. Total compensations in DB: {len(all_comps)}")
    for c in all_comps[:15]:
        nm = (c.employee_name or '')[:20].encode('ascii','replace').decode()
        print(f"   id={c.id[:8]}.. profile_id={c.employee_profile_id!r} emp_id={c.employee_id!r} date={c.comp_date!r} type={c.comp_type!r} amount={c.amount}")

    # 3. Comps for our employee - use full month (fix: 12-01 to 12-31)
    period_start = "2025-12-01"
    comp_month_end = "2025-12-31"  # full month
    comps_in_period = EmployeeCompensation.objects.filter(
        comp_date__gte=period_start,
        comp_date__lte=comp_month_end
    )
    print(f"\n3. Comps in period {period_start} to {comp_month_end} (full month): {comps_in_period.count()}")

    from django.db.models import Q
    qs = comps_in_period.filter(
        Q(employee_profile_id=profile.id) if profile else Q(),
        Q(employee_id=PERSON_ID) | Q(employee_id='206802') | Q(employee_name=PERSON_NAME)
    )
    if profile:
        qs = comps_in_period.filter(
            Q(employee_profile_id=profile.id) |
            Q(employee_id=PERSON_ID) |
            Q(employee_id='206802') |
            Q(employee_name=PERSON_NAME)
        )
    else:
        qs = comps_in_period.filter(
            Q(employee_id=PERSON_ID) | Q(employee_id='206802') | Q(employee_name=PERSON_NAME)
        )

    matched = list(qs)
    print(f"   Matched comps for 206802: {len(matched)}")
    for c in matched:
        print(f"   - date={c.comp_date!r} type={c.comp_type!r} amount={c.amount} profile_id={c.employee_profile_id!r} emp_id={c.employee_id!r}")

    # 4. Try exact profile_id match only
    if profile:
        by_profile = list(comps_in_period.filter(employee_profile_id=profile.id))
        print(f"\n4. Comps by profile_id={profile.id}: {len(by_profile)}")
        for c in by_profile:
            print(f"   - date={c.comp_date} type={c.comp_type!r} amount={c.amount}")

    # 5. Raw DB check - any comp with emp_id 206802
    by_emp_id = list(EmployeeCompensation.objects.filter(employee_id='206802'))
    print(f"\n5. Comps with employee_id='206802': {len(by_emp_id)}")
    for c in by_emp_id:
        print(f"   - date={c.comp_date!r} type={c.comp_type!r} amount={c.amount} profile_id={c.employee_profile_id!r}")

    # 6. Check date format - sample comp dates
    print("\n6. Sample comp_date values in DB:")
    for c in EmployeeCompensation.objects.all()[:5]:
        print(f"   comp_date={c.comp_date!r} (repr) len={len(str(c.comp_date or ''))}")

    print("\n=== Done ===")

if __name__ == '__main__':
    main()
