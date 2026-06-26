#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Finance payment/expense from request tracking: treasury sync + no service expense double count."""
import os
import sys
import uuid
import json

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
    FinanceExpenseTransaction,
    FinancePaymentTransaction,
    FinanceRequestIndex,
    TreasuryTransaction,
)
from users.models import User

factory = APIRequestFactory()
_errors = []
_passed = 0


def _user():
    u = User.objects.filter(role='admin').first() or User.objects.filter(is_active=True).first()
    if not u:
        print('FAIL: no user in database')
        sys.exit(1)
    return u


def _assert(cond, msg):
    global _passed
    if cond:
        _passed += 1
        print(f'  OK: {msg}')
    else:
        _errors.append(msg)
        print(f'  FAIL: {msg}')


def _call(view_fn, method, path, data=None, pk=None, user=None, **url_kwargs):
    user = user or _user()
    if method == 'PATCH':
        req = factory.patch(path, data or {}, format='json')
    elif method == 'POST':
        req = factory.post(path, data or {}, format='json')
    elif method == 'GET':
        req = factory.get(path)
    else:
        raise ValueError(method)
    force_authenticate(req, user=user)
    if pk is not None:
        return view_fn(req, pk=pk)
    if url_kwargs:
        return view_fn(req, **url_kwargs)
    return view_fn(req)


def _treasury_balance():
    bal = 0.0
    for tx in TreasuryTransaction.objects.order_by('created_at', 'id'):
        eff = core_views._treasury_effective_amount(tx)
        if tx.transaction_type == 'deposit':
            bal += eff
        elif tx.transaction_type == 'expense':
            bal -= eff
    return round(bal, 2)


def _cleanup(order_id):
    FinancePaymentTransaction.objects.filter(request_id=order_id).delete()
    FinanceExpenseTransaction.objects.filter(request_id=order_id).delete()
    TreasuryTransaction.objects.filter(notes__contains=order_id).delete()
    FinanceRequestIndex.objects.filter(request_id=order_id).delete()


def test_payment_and_expense_treasury():
    print('\n=== Payment + expense treasury + totals ===')
    user = _user()
    order_id = str(uuid.uuid4())
    today = timezone.now().date().isoformat()
    pay_amount = 1000.0
    exp_amount = 200.0
    service_budget = 200.0

    bal_before = _treasury_balance()

    upsert = {
        'module_key': 'office_service',
        'request_id': order_id,
        'title': 'طلب تيست سداد ومصروف',
        'customer_name': 'عميل تيست',
        'price': 1200,
        'paid_amount': 0,
        'extra_payload': json.dumps({'service_expenses': service_budget}),
    }
    resp = _call(core_views.finance_request_upsert, 'POST', '/finance/requests/upsert/', upsert)
    _assert(resp.status_code == 200, 'upsert finance index')

    add_pay = _call(
        core_views.finance_add_payment,
        'POST',
        f'/finance/requests/office_service/{order_id}/pay/',
        {
            'amount': pay_amount,
            'payment_method': 'cash',
            'payment_date': today,
            'created_by_username': user.username,
        },
        module_key='office_service',
        request_id=order_id,
    )
    _assert(add_pay.status_code == 200 and add_pay.data.get('success') is not False, 'add payment')

    bal_after_pay = _treasury_balance()
    _assert(abs(bal_after_pay - (bal_before + pay_amount)) < 0.02, 'treasury increased by payment')

    tx_resp = _call(
        core_views.finance_request_transactions,
        'GET',
        f'/finance/requests/office_service/{order_id}/transactions/',
        module_key='office_service',
        request_id=order_id,
    )
    _assert(tx_resp.status_code == 200, 'get request transactions after payment')
    totals1 = tx_resp.data.get('totals') or {}
    _assert(float(totals1.get('total_payments') or 0) >= pay_amount - 0.02, 'total payments recorded')
    _assert(float(totals1.get('total_expenses') or 0) < 0.02, 'no recorded expenses yet')
    expenses1 = tx_resp.data.get('expenses') or []
    virtual = [e for e in expenses1 if str(e.get('id', '')).startswith('service-expense-budget')]
    _assert(len(virtual) == 1, 'virtual service budget line shown before any expense')
    _assert(abs(float(virtual[0].get('amount') or 0) - service_budget) < 0.02, 'virtual budget amount')

    add_exp = _call(
        core_views.finance_add_expense,
        'POST',
        f'/finance/requests/office_service/{order_id}/expense/',
        {
            'amount': exp_amount,
            'expense_item': 'رسوم خدمة',
            'expense_date': today,
            'created_by_username': user.username,
        },
        module_key='office_service',
        request_id=order_id,
    )
    _assert(add_exp.status_code == 200 and add_exp.data.get('success') is not False, 'add expense')

    bal_after_exp = _treasury_balance()
    _assert(abs(bal_after_exp - (bal_after_pay - exp_amount)) < 0.02, 'treasury decreased by expense')

    treas_exp = TreasuryTransaction.objects.filter(
        transaction_type='expense', amount=exp_amount, transaction_date=today,
    ).order_by('-created_at').first()
    _assert(treas_exp is not None, 'treasury expense row created')

    tx_resp2 = _call(
        core_views.finance_request_transactions,
        'GET',
        f'/finance/requests/office_service/{order_id}/transactions/',
        module_key='office_service',
        request_id=order_id,
    )
    totals2 = tx_resp2.data.get('totals') or {}
    _assert(abs(float(totals2.get('total_expenses') or 0) - exp_amount) < 0.02, 'total_expenses = recorded only')
    _assert(
        abs(float(totals2.get('total_service_expenses') or 0) - (service_budget + exp_amount)) < 0.02,
        'service_expenses on order includes expense amount',
    )
    _assert(
        abs(float(totals2.get('client_money_remaining_with_us') or 0) - (pay_amount - exp_amount)) < 0.02,
        'client money remaining = paid - recorded',
    )
    expenses2 = tx_resp2.data.get('expenses') or []
    virtual2 = [e for e in expenses2 if str(e.get('id', '')).startswith('service-expense-budget')]
    _assert(len(virtual2) == 0, 'no virtual service budget after recorded expense')

    idx = FinanceRequestIndex.objects.filter(module_key='office_service', request_id=order_id).first()
    ep_obj = json.loads(idx.extra_payload or '{}') if idx else {}
    _assert(
        abs(float(ep_obj.get('service_expenses') or 0) - (service_budget + exp_amount)) < 0.02,
        'extra_payload service_expenses updated on order',
    )

    _cleanup(order_id)


def test_treasury_payment_status_for_pharmacy_link():
    print('\nTreasury payment status (pharmacy/legal links)')
    rid = str(uuid.uuid4())
    today = timezone.now().date().isoformat()
    mk, mk_canon = 'pharmacy_licenses', 'pharmacy_licenses'

    mk_parsed, rid_parsed = core_views._parse_finance_link_from_treasury_notes(
        f'مخازن — عميل | سداد طلب {mk}/{rid}'
    )
    _assert(mk_parsed == mk_canon and rid_parsed == rid, 'parse سداد طلب pharmacy link')

    mk_bare, rid_bare = core_views._parse_finance_link_from_treasury_notes(f'notes | {mk}/{rid}')
    _assert(mk_bare == mk_canon and rid_bare == rid, 'parse bare pharmacy_licenses/uuid')

    FinanceRequestIndex.objects.filter(module_key=mk_canon, request_id=rid).delete()
    FinancePaymentTransaction.objects.filter(module_key=mk_canon, request_id=rid).delete()
    TreasuryTransaction.objects.filter(notes__icontains=rid).delete()

    FinanceRequestIndex.objects.create(
        id=str(uuid.uuid4()),
        module_key=mk_canon,
        request_id=rid,
        title='ترخيص مخازن',
        price=20000,
        paid_amount=15000,
        remaining_amount=5000,
        status='active',
    )
    FinancePaymentTransaction.objects.create(
        id=str(uuid.uuid4()),
        module_key=mk_canon,
        request_id=rid,
        amount=15000,
        payment_date=today,
        method='cash',
        status='active',
    )
    tx = TreasuryTransaction.objects.create(
        transaction_type='deposit',
        amount=15000,
        category='سداد عميل — ترخيص / استشارة',
        payment_method='cash',
        notes='مخازن — عميل (من صفحة pharmacy_licenses)',
        transaction_date=today,
        balance_after=15000,
        status='active',
    )
    status = core_views._treasury_payment_status_for_tx(tx)
    _assert(status == 'جزئي', 'legacy treasury without link resolves to partial via payment match')

    tx_dict = core_views._treasury_tx_to_dict(tx, receipt_idx={})
    _assert(tx_dict.get('payment_status') == 'جزئي', 'treasury dict includes payment_status')

    TreasuryTransaction.objects.filter(id=tx.id).delete()
    FinancePaymentTransaction.objects.filter(module_key=mk_canon, request_id=rid).delete()
    FinanceRequestIndex.objects.filter(module_key=mk_canon, request_id=rid).delete()


def main():
    print('Finance payment/expense treasury tests')
    test_payment_and_expense_treasury()
    test_treasury_payment_status_for_pharmacy_link()
    print(f'\nResult: {_passed} passed, {len(_errors)} failed')
    if _errors:
        for e in _errors:
            print(' -', e)
        sys.exit(1)
    print('ALL OK')


if __name__ == '__main__':
    main()
