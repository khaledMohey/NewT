#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
Pharmacy license finance flow tests (service_value 1000, expenses 200, net 800).
Run: python test_pharmacy_license_finance_flow.py
"""
import json
import os
import sys
import uuid

if hasattr(sys.stdout, 'reconfigure'):
    try:
        sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    except Exception:
        pass

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'tasaheel_backend.settings')
import django

django.setup()

from django.utils import timezone
from rest_framework.test import APIRequestFactory, force_authenticate

from core import views as core_views
from core.models import (
    FinancePaymentTransaction,
    FinanceRequestIndex,
    PendingTreasuryRequest,
    PharmacyLicense,
    TreasuryTransaction,
)
from users.models import User

GROSS = 1000.0
EXPENSES = 200.0
NET = GROSS - EXPENSES
CUSTOMER = 'عميل تيست ترخيص'

factory = APIRequestFactory()
_errors = []
_passed = 0


def _user():
    u = User.objects.filter(role='admin').first() or User.objects.filter(is_active=True).first()
    if not u:
        print('FAIL: no user in database — create admin first')
        sys.exit(1)
    return u


def _call(view_fn, method, path, data=None, pk=None, user=None):
    user = user or _user()
    if method == 'GET':
        req = factory.get(path)
    elif method == 'POST':
        req = factory.post(path, data or {}, format='json')
    else:
        raise ValueError(method)
    force_authenticate(req, user=user)
    if pk is not None:
        return view_fn(req, pk=pk)
    return view_fn(req)


def _assert(cond, msg):
    global _passed
    if cond:
        _passed += 1
        print(f'  OK: {msg}')
    else:
        _errors.append(msg)
        print(f'  FAIL: {msg}')


def _upsert_pharmacy_index(order_id, amount_paid):
    extra = {
        'service_gross': GROSS,
        'service_expenses': EXPENSES,
        'net_amount': NET,
        'submitted_paid_amount': amount_paid,
    }
    data = {
        'module_key': 'pharmacy_licenses',
        'request_id': order_id,
        'title': 'صيدلية عامة',
        'customer_name': CUSTOMER,
        'customer_phone': '01000000000',
        'price': GROSS,
        'paid_amount': 0,
        'extra_payload': json.dumps(extra, ensure_ascii=False),
    }
    resp = _call(core_views.finance_request_upsert, 'POST', '/finance/requests/upsert/', data)
    _assert(resp.status_code == 200 and resp.data.get('success') is not False, f'upsert index {order_id[:8]}')
    pend = {
        'type': 'deposit',
        'amount': amount_paid,
        'payment_method': 'cash',
        'from_page': 'pharmacy_licenses',
        'linked_module_key': 'pharmacy_licenses',
        'linked_request_id': order_id,
        'category': 'سداد عميل — ترخيص',
        'notes': f'{CUSTOMER} | سداد طلب pharmacy_licenses/{order_id}',
        'transaction_date': timezone.now().date().isoformat(),
    }
    resp2 = _call(core_views.pending_treasury_create, 'POST', '/treasury/pending/create/', pend)
    ok = resp2.status_code in (200, 201) and resp2.data.get('success')
    _assert(ok, f'pending create amount={amount_paid}')
    return resp2.data.get('id') if ok else None


def _idx(order_id):
    return FinanceRequestIndex.objects.filter(module_key='pharmacy_licenses', request_id=order_id).first()


def test_full_payment_net_balance():
    print('\n=== ترخيص: دفع كامل 1000 — صافي 800 — مصاريف خدمة 200 ===')
    order_id = str(uuid.uuid4())
    PharmacyLicense.objects.create(
        id=order_id,
        license_type='صيدلية عامة',
        client_name=CUSTOMER,
        service_value=GROSS,
        service_expenses=EXPENSES,
        net_amount=NET,
        amount_paid=GROSS,
        created_at=timezone.now(),
        updated_at=timezone.now(),
    )
    pending_id = _upsert_pharmacy_index(order_id, GROSS)
    _assert(pending_id is not None, 'pending id returned')
    req_before = factory.get('/treasury/summary/')
    force_authenticate(req_before, user=_user())
    bal_before = float(core_views.treasury_summary(req_before).data.get('current_balance', 0))
    resp = _call(core_views.pending_treasury_approve, 'POST', f'/treasury/pending/{pending_id}/approve/', {}, pk=pending_id)
    _assert(resp.status_code == 200 and resp.data.get('success'), 'approve deposit')
    idx = _idx(order_id)
    _assert(idx is not None, 'index exists')
    _assert(float(idx.price) == GROSS, f'price(gross)={idx.price}')
    _assert(float(idx.paid_amount) == GROSS, f'paid_amount={idx.paid_amount}')
    _assert(float(idx.remaining_amount) <= 0.001, f'remaining={idx.remaining_amount}')
    ep = json.loads(idx.extra_payload or '{}')
    _assert(float(ep.get('service_expenses', 0)) == EXPENSES, 'extra_payload service_expenses')
    pays = FinancePaymentTransaction.objects.filter(module_key='pharmacy_licenses', request_id=order_id).count()
    _assert(pays == 1, 'one payment record')
    req = factory.get('/treasury/summary/')
    force_authenticate(req, user=_user())
    summ = core_views.treasury_summary(req)
    bal_after = float(summ.data.get('current_balance', 0))
    _assert(round(bal_after - bal_before, 2) == NET, f'balance delta={round(bal_after - bal_before, 2)} expected {NET}')
    se_before = core_views._total_service_expenses_for_index_qs(
        FinanceRequestIndex.objects.filter(request_id=order_id)
    )
    _assert(float(se_before) == EXPENSES, f'service_expenses for order={se_before}')
    # cleanup
    TreasuryTransaction.objects.filter(notes__icontains=order_id).delete()
    FinancePaymentTransaction.objects.filter(request_id=order_id).delete()
    FinanceRequestIndex.objects.filter(request_id=order_id).delete()
    PharmacyLicense.objects.filter(id=order_id).delete()


def main():
    print('Pharmacy license finance flow tests')
    test_full_payment_net_balance()
    print(f'\nPassed: {_passed}, Failed: {len(_errors)}')
    if _errors:
        for e in _errors:
            print(f'  - {e}')
        sys.exit(1)
    print('All tests passed.')


if __name__ == '__main__':
    main()
