#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
Office service finance flow tests (fawateer tawfiq awda3).
Run: python test_office_service_finance_flow.py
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

SERVICE_TITLE = 'فواتير توفيق اوضاع'
CUSTOMER = 'عميل تيست فواتير توفيق'
GROSS = 1000.0
EXPENSES = 200.0
NET = GROSS - EXPENSES  # 800

factory = APIRequestFactory()
_errors = []
_passed = 0


def _user():
    u = User.objects.filter(role='admin').first() or User.objects.filter(is_active=True).first()
    if not u:
        print('FAIL: no user in database — create admin first')
        sys.exit(1)
    return u


def _counts():
    return {
        'idx': FinanceRequestIndex.objects.filter(module_key='office_service').count(),
        'pending': PendingTreasuryRequest.objects.filter(linked_module_key='office_service').count(),
        'treasury': TreasuryTransaction.objects.filter(transaction_type='deposit').count(),
        'payments': FinancePaymentTransaction.objects.filter(module_key='office_service').count(),
    }


def _call(view_fn, method, path, data=None, pk=None, user=None):
    user = user or _user()
    if method == 'GET':
        req = factory.get(path)
    elif method == 'POST':
        req = factory.post(path, data or {}, format='json')
    elif method == 'DELETE':
        req = factory.delete(path)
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


def _upsert_office_order(order_id, paid, withholding=0.0, withholding_pending=False):
    extra = {
        'service_gross': GROSS,
        'service_expenses': EXPENSES,
        'net_amount': NET,
        'submitted_paid_amount': paid,
        'service_date': timezone.now().date().isoformat(),
    }
    if withholding_pending and withholding > 0:
        extra['pending_daily_withholding'] = withholding
        extra['pending_daily_withholding_reason'] = 'اختبار'
    data = {
        'module_key': 'office_service',
        'request_id': order_id,
        'title': SERVICE_TITLE,
        'customer_name': CUSTOMER,
        'customer_phone': '01000000000',
        'price': NET,
        'paid_amount': 0,
        'extra_payload': json.dumps(extra, ensure_ascii=False),
    }
    resp = _call(core_views.finance_request_upsert, 'POST', '/finance/requests/upsert/', data)
    _assert(resp.status_code == 200 and resp.data.get('success') is not False, f'upsert index {order_id[:8]}')
    treasury_deposit = max(0.0, round(paid - withholding, 2))
    notes = f'{CUSTOMER} - {SERVICE_TITLE} | office_service/{order_id}'
    pend = {
        'type': 'deposit',
        'amount': treasury_deposit,
        'payment_method': 'cash',
        'from_page': 'خدمات مكتبية',
        'linked_module_key': 'office_service',
        'linked_request_id': order_id,
        'category': SERVICE_TITLE,
        'notes': notes,
        'transaction_date': timezone.now().date().isoformat(),
    }
    resp2 = _call(core_views.pending_treasury_create, 'POST', '/treasury/pending/create/', pend)
    ok = resp2.status_code in (200, 201) and resp2.data.get('success')
    _assert(ok, f'pending create amount={treasury_deposit} for {order_id[:8]}')
    pending_id = resp2.data.get('id') if ok else None
    return pending_id, treasury_deposit


def _pending_for(order_id):
    return PendingTreasuryRequest.objects.filter(
        linked_module_key='office_service',
        linked_request_id=order_id,
        request_type='deposit',
    ).first()


def _idx(order_id):
    return FinanceRequestIndex.objects.filter(module_key='office_service', request_id=order_id).first()


def _approve(pending_id):
    return _call(core_views.pending_treasury_approve, 'POST', f'/treasury/pending/{pending_id}/approve/', {}, pk=pending_id)


def _reject(pending_id, reason='اختبار رفض'):
    return _call(
        core_views.pending_treasury_reject,
        'POST',
        f'/treasury/pending/{pending_id}/reject/',
        {'reason': reason},
        pk=pending_id,
    )


def _delete_treasury_for_order(order_id):
    tx = TreasuryTransaction.objects.filter(
        transaction_type='deposit',
        notes__icontains=f'office_service/{order_id}',
    ).first()
    if not tx:
        return None
    resp = _call(core_views.treasury_transaction_detail, 'DELETE', f'/treasury/{tx.id}/', pk=tx.id)
    _assert(resp.status_code == 200 and resp.data.get('success'), f'delete treasury for {order_id[:8]}')
    return tx.id


def test_full_payment():
    print('\n=== 1) دفع كامل بدون مستقطعات ===')
    before = _counts()
    order_id = str(uuid.uuid4())
    pending_id, dep = _upsert_office_order(order_id, paid=NET, withholding=0)
    _assert(dep == NET, f'treasury deposit should be {NET}, got {dep}')
    pend = _pending_for(order_id)
    _assert(pend is not None, 'pending appears in finances queue')
    _assert(float(pend.amount) == NET, f'pending amount={pend.amount}')
    resp = _approve(pending_id)
    _assert(resp.status_code == 200 and resp.data.get('success'), 'approve full payment')
    idx = _idx(order_id)
    _assert(idx is not None, 'index still exists after approve')
    _assert(float(idx.paid_amount) == NET, f'paid_amount={idx.paid_amount}')
    _assert(idx.status == 'paid', f'status={idx.status}')
    pays = FinancePaymentTransaction.objects.filter(module_key='office_service', request_id=order_id).count()
    _assert(pays == 1, 'one payment record')
    treas = TreasuryTransaction.objects.filter(notes__icontains=f'office_service/{order_id}').count()
    _assert(treas >= 1, 'treasury deposit created')
    after = _counts()
    _assert(after['pending'] == before['pending'], 'pending removed after approve')
    # cleanup
    _delete_treasury_for_order(order_id)
    _assert(_idx(order_id) is None, 'order purged after treasury delete')
    print(f'  counts before/after idx: {before["idx"]} -> {_counts()["idx"]}')


def test_partial_payment():
    print('\n=== 2) دفع جزئي ===')
    order_id = str(uuid.uuid4())
    partial = 300.0
    pending_id, dep = _upsert_office_order(order_id, paid=partial)
    _assert(dep == partial, f'deposit={dep}')
    _assert(_pending_for(order_id) is not None, 'partial pending visible')
    resp = _approve(pending_id)
    _assert(resp.status_code == 200 and resp.data.get('success'), 'approve partial')
    idx = _idx(order_id)
    _assert(float(idx.paid_amount) == partial, f'paid={idx.paid_amount}')
    _assert(idx.status == 'partial', f'status={idx.status}')
    _assert(float(idx.remaining_amount) == round(NET - partial, 2), 'remaining correct')
    _delete_treasury_for_order(order_id)
    _assert(_idx(order_id) is None, 'partial order purged on treasury delete')


def test_withholding_only():
    print('\n=== 3) مستقطعات يومية = المدفوع (إيداع خزنة صفر) ===')
    order_id = str(uuid.uuid4())
    wh = 500.0
    pending_id, dep = _upsert_office_order(order_id, paid=wh, withholding=wh, withholding_pending=True)
    _assert(dep == 0, f'treasury deposit should be 0, got {dep}')
    pend = _pending_for(order_id)
    _assert(pend is not None, 'zero-amount pending must appear for approval')
    _assert(float(pend.amount) == 0, f'pending amount={pend.amount}')
    resp = _approve(pending_id)
    _assert(resp.status_code == 200 and resp.data.get('success'), 'approve withholding-only')
    idx = _idx(order_id)
    _assert(idx is not None, 'index remains after withholding approve')
    _assert(float(idx.paid_amount) == wh, f'paid_amount={idx.paid_amount} expected {wh}')
    extra = json.loads(idx.extra_payload or '{}')
    _assert('pending_daily_withholding' not in extra, 'pending withholding promoted')
    _assert(float(extra.get('daily_withholding', 0)) == wh, 'daily_withholding set')
    pays = FinancePaymentTransaction.objects.filter(module_key='office_service', request_id=order_id).count()
    _assert(pays == 1, 'one payment record for withholding-only')
    treas_dep = TreasuryTransaction.objects.filter(
        transaction_type='deposit', notes__icontains=f'office_service/{order_id}'
    ).count()
    _assert(treas_dep >= 1, 'treasury audit line visible after approve')
    treas_exp = TreasuryTransaction.objects.filter(
        transaction_type='expense', notes__icontains=f'office_service/{order_id}'
    ).count()
    _assert(treas_exp == 0, 'no withholding expense line (does not affect profit)')
    # reject path on another order
    order_id2 = str(uuid.uuid4())
    pid2, _ = _upsert_office_order(order_id2, paid=wh, withholding=wh, withholding_pending=True)
    resp_r = _reject(pid2)
    _assert(resp_r.status_code == 200 and resp_r.data.get('success'), 'reject zero pending')
    _assert(_idx(order_id2) is None, 'index removed on reject zero pending')
    # cleanup first order via cascade delete
    from core.views import _delete_finance_request_cascade
    _delete_finance_request_cascade('office_service', order_id)
    _assert(_idx(order_id) is None, 'withholding order deleted')


def test_partial_with_withholding():
    print('\n=== 4) دفع جزئي + مستقطعات ===')
    order_id = str(uuid.uuid4())
    paid = 600.0
    wh = 200.0
    expected_dep = 400.0
    pending_id, dep = _upsert_office_order(
        order_id, paid=paid, withholding=wh, withholding_pending=True
    )
    _assert(dep == expected_dep, f'deposit={dep} expected {expected_dep}')
    resp = _approve(pending_id)
    _assert(resp.status_code == 200 and resp.data.get('success'), 'approve partial+withholding')
    idx = _idx(order_id)
    _assert(float(idx.paid_amount) == expected_dep, f'approved paid={idx.paid_amount}')
    extra = json.loads(idx.extra_payload or '{}')
    _assert(float(extra.get('daily_withholding', 0)) == wh, 'withholding promoted')
    tx = TreasuryTransaction.objects.filter(notes__icontains=f'office_service/{order_id}').first()
    _assert(tx is not None and float(tx.amount) == expected_dep, 'treasury amount correct')
    _delete_treasury_for_order(order_id)
    _assert(_idx(order_id) is None, 'purged after delete')


def test_delete_does_not_wipe_sibling():
    print('\n=== 5) حذف خزنة لا يمسح طلبات أخرى بنفس اسم العميل ===')
    before = _counts()
    id_a = str(uuid.uuid4())
    id_b = str(uuid.uuid4())
    pa, _ = _upsert_office_order(id_a, paid=NET)
    pb, _ = _upsert_office_order(id_b, paid=NET)
    _approve(pa)
    _approve(pb)
    _assert(_idx(id_a) and _idx(id_b), 'both orders exist')
    _delete_treasury_for_order(id_a)
    _assert(_idx(id_a) is None, 'order A purged')
    _assert(_idx(id_b) is not None, 'order B still exists (same customer name)')
    after = _counts()
    _assert(after['idx'] >= before['idx'], 'index count did not collapse incorrectly')
    _delete_treasury_for_order(id_b)


def main():
    print('=== Office service finance flow tests ===')
    print(f'Net price={NET}, customer={CUSTOMER!r}')
    try:
        test_full_payment()
        test_partial_payment()
        test_withholding_only()
        test_partial_with_withholding()
        test_delete_does_not_wipe_sibling()
    except Exception as e:
        print(f'\nEXCEPTION: {e}')
        import traceback
        traceback.print_exc()
        sys.exit(1)

    print(f'\n=== Results: {_passed} checks passed, {len(_errors)} failed ===')
    if _errors:
        for e in _errors:
            print(f'  - {e}')
        sys.exit(1)
    print('ALL TESTS PASSED')
    sys.exit(0)


if __name__ == '__main__':
    main()
