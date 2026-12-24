#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
Partial treasury deposit delete: cancel one installment only, keep request with reduced paid.
Run: python test_partial_treasury_delete.py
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
    TreasuryTransaction,
)
from users.models import User

GROSS = 1000.0
EXPENSES = 200.0
NET = GROSS - EXPENSES
PARTIAL_A = 300.0
PARTIAL_B = 200.0

factory = APIRequestFactory()
_errors = []
_passed = 0


def _user():
    u = User.objects.filter(role='admin').first() or User.objects.filter(is_active=True).first()
    if not u:
        print('FAIL: no user in database')
        sys.exit(1)
    return u


def _call(view_fn, method, path, data=None, pk=None, user=None, query=None):
    user = user or _user()
    if method == 'GET':
        req = factory.get(path, query or {})
    elif method == 'POST':
        req = factory.post(path, data or {}, format='json')
    elif method == 'DELETE':
        req = factory.delete(path, data or {}, format='json')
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


def _upsert_and_pending(order_id, paid, already_approved=0.0):
    extra = {
        'service_gross': GROSS,
        'service_expenses': EXPENSES,
        'net_amount': NET,
        'submitted_paid_amount': paid,
    }
    data = {
        'module_key': 'office_service',
        'request_id': order_id,
        'title': 'تيست حذف جزئي',
        'customer_name': 'عميل تيست',
        'price': GROSS,
        'paid_amount': already_approved,
        'extra_payload': json.dumps(extra, ensure_ascii=False),
    }
    resp = _call(core_views.finance_request_upsert, 'POST', '/finance/requests/upsert/', data)
    _assert(resp.status_code == 200 and resp.data.get('success') is not False, f'upsert {order_id[:8]}')
    delta = max(0.0, round(paid - already_approved, 2))
    if delta <= 0.001:
        return None
    pend = {
        'type': 'deposit',
        'amount': delta,
        'payment_method': 'cash',
        'from_page': 'خدمات مكتبية',
        'linked_module_key': 'office_service',
        'linked_request_id': order_id,
        'category': 'تيست',
        'notes': f'عميل | office_service/{order_id}',
        'transaction_date': timezone.now().date().isoformat(),
    }
    resp2 = _call(core_views.pending_treasury_create, 'POST', '/treasury/pending/create/', pend)
    _assert(resp2.status_code in (200, 201) and resp2.data.get('success'), f'pending {delta}')
    return resp2.data.get('id')


def _idx(order_id):
    return FinanceRequestIndex.objects.filter(module_key='office_service', request_id=order_id).first()


def _treasury_for(order_id):
    return TreasuryTransaction.objects.filter(
        transaction_type='deposit',
        notes__icontains=f'office_service/{order_id}',
    ).exclude(status='cancelled').exclude(amount=0)


def test_partial_delete_keeps_request_and_reduces_paid():
    print('\n=== حذف جزء من سداد جزئي — الطلب يبقى والمدفوع ينقص ===')
    order_id = str(uuid.uuid4())

    pid_a = _upsert_and_pending(order_id, PARTIAL_A)
    _assert(pid_a is not None, 'pending A')
    resp_a = _call(core_views.pending_treasury_approve, 'POST', f'/approve/{pid_a}/', {}, pk=pid_a)
    _assert(resp_a.status_code == 200 and resp_a.data.get('success'), 'approve A')
    idx = _idx(order_id)
    _assert(idx is not None, 'index after A')
    _assert(float(idx.paid_amount) == PARTIAL_A, f'paid after A={idx.paid_amount}')

    pid_b = _upsert_and_pending(order_id, PARTIAL_A + PARTIAL_B, already_approved=PARTIAL_A)
    _assert(pid_b is not None, 'pending B')
    resp_b = _call(core_views.pending_treasury_approve, 'POST', f'/approve/{pid_b}/', {}, pk=pid_b)
    _assert(resp_b.status_code == 200 and resp_b.data.get('success'), 'approve B')
    idx = _idx(order_id)
    _assert(float(idx.paid_amount) == round(PARTIAL_A + PARTIAL_B, 2), f'paid after B={idx.paid_amount}')
    _assert(idx.status == 'partial', f'status partial got {idx.status}')

    tx_b = _treasury_for(order_id).order_by('-created_at').first()
    _assert(tx_b is not None, 'treasury B exists')
    tx_b_id = tx_b.id

    del_resp = _call(
        core_views.treasury_transaction_detail,
        'DELETE',
        f'/treasury/{tx_b_id}/',
        {},
        pk=tx_b_id,
        query={'purge_scope': 'partial'},
    )
    _assert(del_resp.status_code == 200 and del_resp.data.get('success'), 'partial delete treasury B')

    idx = _idx(order_id)
    _assert(idx is not None, 'index still exists after partial delete')
    _assert(float(idx.paid_amount) == PARTIAL_A, f'paid reduced to A={idx.paid_amount}')
    _assert(float(idx.remaining_amount) == round(GROSS - PARTIAL_A, 2), f'remaining={idx.remaining_amount}')
    _assert(idx.status == 'partial', f'status still partial')

    ep = json.loads(idx.extra_payload or '{}')
    _assert(float(ep.get('submitted_paid_amount', -1)) == PARTIAL_A, 'submitted_paid_amount synced')

    active_pays = FinancePaymentTransaction.objects.filter(
        module_key='office_service',
        request_id=order_id,
    ).exclude(status='cancelled')
    _assert(active_pays.count() == 1, 'one active payment left')

    pay_sum = sum(float(p.amount) for p in active_pays)
    _assert(abs(pay_sum - PARTIAL_A) < 0.02, f'active pay sum={pay_sum}')

    req_resp = _call(core_views.finance_requests, 'GET', '/finance/requests/', query={'skip_sync': '1'})
    rows = [r for r in req_resp.data if str(r.get('request_id')) == order_id]
    _assert(len(rows) == 1, 'request in finance list')
    _assert(float(rows[0].get('paid_amount', 0)) == PARTIAL_A, 'list paid_amount correct')
    _assert(rows[0].get('status') != 'cancelled', 'not cancelled in list')

    # cleanup
    for tx in TreasuryTransaction.objects.filter(notes__icontains=order_id):
        core_views._cascade_delete_treasury_transaction(tx, _user(), purge_scope='full')
    FinanceRequestIndex.objects.filter(request_id=order_id).delete()
    FinancePaymentTransaction.objects.filter(request_id=order_id).delete()
    PendingTreasuryRequest.objects.filter(linked_request_id=order_id).delete()


def main():
    print('Partial treasury delete tests')
    test_partial_delete_keeps_request_and_reduces_paid()
    print(f'\nPassed: {_passed}, Failed: {len(_errors)}')
    if _errors:
        for e in _errors:
            print(f'  - {e}')
        sys.exit(1)
    print('All tests passed.')


if __name__ == '__main__':
    main()
