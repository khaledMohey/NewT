"""
Golden master and benchmark for finance/sections-accounts/ on a LOCAL restored copy.

    python core/tests/golden_sections.py capture   # before a change
    python core/tests/golden_sections.py compare   # after it
    python core/tests/golden_sections.py bench

Needs the usual DB_* variables. Every request runs in a READ ONLY transaction.
Snapshots hold business data: they are written to TASAHEEL_SNAPSHOT_DIR
(default ~/.tasaheel-regression) and never inside the repository.
"""
import json
import os
import statistics
import sys
import time
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(BACKEND))
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'tasaheel_backend.settings')
import django  # noqa: E402

django.setup()

from django.db import connection, transaction  # noqa: E402
from rest_framework.test import APIRequestFactory, force_authenticate  # noqa: E402

from core.branch_constants import VALID_DATA_BRANCH_SLUGS  # noqa: E402
from core.views import SECTION_LABELS, finance_sections_accounts  # noqa: E402
from users.models import User  # noqa: E402

YEAR = ('2026-01-01', '2026-12-31')
MONTH = ('2026-11-24', '2026-12-24')
SNAPSHOT = Path(os.getenv('TASAHEEL_SNAPSHOT_DIR') or Path.home() / '.tasaheel-regression') / 'sections_accounts.json'


def guard():
    db = connection.settings_dict
    if connection.vendor != 'postgresql' or db['HOST'] not in ('127.0.0.1', 'localhost') \
            or 'audit' not in str(db['NAME']).lower():
        sys.exit(f"Refusing: need a local PostgreSQL audit copy, got {connection.vendor} "
                 f"{db.get('HOST')}/{db.get('NAME')}")
    if BACKEND.parent in SNAPSHOT.resolve().parents:
        sys.exit('Refusing to write snapshots inside the repository')


def cases():
    months = [(f'2026-{n:02d}-01', f'2026-{n:02d}-31') for n in range(1, 13)]
    ranges = [('', ''), ('2000-01-01', '2099-12-31'), YEAR, MONTH, ('2026-12-23', '2026-12-23'),
              ('2026-12-01', '2026-11-01'), *months]
    branches = ['', *VALID_DATA_BRANCH_SLUGS]
    out = []
    for start, end in ranges[1:]:  # ('', '') means "today": not reproducible across days
        out += [{'date_from': start, 'date_to': end, 'branch': b} for b in branches]
    for start, end in (YEAR, MONTH):
        out += [{'date_from': start, 'date_to': end, 'branch': b, 'section': s}
                for b in branches for s in SECTION_LABELS]
    return out


def run(user, params):
    """Returns (response data, query count, seconds)."""
    count = [0]

    def counter(execute, sql, sql_params, many, context):
        count[0] += 1
        return execute(sql, sql_params, many, context)

    request = APIRequestFactory().get('/api/core/finance/sections-accounts/',
                                      {k: v for k, v in params.items() if v})
    force_authenticate(request, user=user)
    with transaction.atomic():
        with connection.cursor() as cursor:
            cursor.execute('SET TRANSACTION READ ONLY')
        with connection.execute_wrapper(counter):
            start = time.perf_counter()
            response = finance_sections_accounts(request)
            elapsed = time.perf_counter() - start
    if response.status_code != 200:
        sys.exit(f'HTTP {response.status_code} for {params}')
    return response.data, count[0], elapsed


def main(mode):
    guard()
    user = User.objects.filter(role__iexact='admin').first()
    if mode == 'bench':
        for name, (start, end) in (('month', MONTH), ('year', YEAR)):
            runs = [run(user, {'date_from': start, 'date_to': end}) for _ in range(5)]
            print(f'{name}: queries={runs[0][1]} median={statistics.median(r[2] for r in runs):.3f}s '
                  f'min={min(r[2] for r in runs):.3f}s max={max(r[2] for r in runs):.3f}s')
        return
    if mode not in ('capture', 'compare'):
        sys.exit(__doc__)
    results, most_queries = {}, 0
    for params in cases():
        data, queries, _ = run(user, params)
        results[json.dumps(params, ensure_ascii=False, sort_keys=True)] = json.loads(json.dumps(data))
        most_queries = max(most_queries, queries)
    if mode == 'capture':
        SNAPSHOT.parent.mkdir(parents=True, exist_ok=True)
        SNAPSHOT.write_text(json.dumps(results, ensure_ascii=False, sort_keys=True, indent=1), encoding='utf-8')
        print(f'captured {len(results)} cases, max queries {most_queries}, to {SNAPSHOT}')
        return
    before = json.loads(SNAPSHOT.read_text(encoding='utf-8'))
    different = [k for k in results if results[k] != before.get(k)]
    for key in different[:10]:
        print('DIFF', key)
    if set(before) != set(results):
        sys.exit('case list changed since capture')
    print(f'identical {len(results) - len(different)}/{len(results)}, max queries {most_queries}')
    sys.exit(1 if different else 0)


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else '')
