#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Finance edit flow: payment/treasury method sync + employee closing buckets."""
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
from core.models import FinancePaymentTransaction, FinanceRequestIndex, TreasuryTransaction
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


def _treasury_cash_bank():
    qs = TreasuryTransaction.objects.filter(transaction_type='deposit')
    cash = bank = 0.0
    for tx in qs:
        eff = core_views._treasury_effective_amount(tx)
        pm = (tx.payment_method or 'cash').strip().lower()
        if pm == 'bank':
            bank += eff
        else:
            cash += eff
    return round(cash, 2), round(bank, 2)


def test_payment_method_sync():
    print('\n=== Payment method cash -> bank sync ===')
    user = _user()
    order_id = str(uuid.uuid4())
    today = timezone.now().date().isoformat()
    amount = 500.0

    upsert = {
        'module_key': 'marketing_order',
        'request_id': order_id,
        'title': 'طلب تسويق تيست تعديل',
        'customer_name': 'عميل تعديل',
        'price': amount,
        'paid_amount': 0,
    }
    resp = _call(core_views.finance_request_upsert, 'POST', '/finance/requests/upsert/', upsert)
    _assert(resp.status_code == 200, 'upsert finance index')

    add_pay = _call(
        core_views.finance_add_payment,
        'POST',
        f'/finance/requests/marketing_order/{order_id}/pay/',
        {
            'amount': amount,
            'payment_method': 'cash',
            'payment_date': today,
            'created_by_username': user.username,
        },
        module_key='marketing_order',
        request_id=order_id,
    )
    _assert(add_pay.status_code == 200 and add_pay.data.get('success') is not False, 'add payment cash')

    pay = FinancePaymentTransaction.objects.filter(module_key='marketing_order', request_id=order_id).first()
    _assert(pay is not None, 'payment row exists')
    treas = TreasuryTransaction.objects.filter(transaction_type='deposit', amount=amount, transaction_date=today).order_by('-created_at').first()
    _assert(treas is not None, 'treasury deposit created')
    _assert((treas.payment_method or 'cash') == 'cash', 'treasury starts cash')

    cash_before, bank_before = _treasury_cash_bank()

    patch = _call(
        core_views.finance_payment_detail,
        'PATCH',
        f'/finance/payments/{pay.id}/',
        {'payment_method': 'bank', 'amount': amount, 'payment_date': today},
        pk=pay.id,
    )
    _assert(patch.status_code == 200 and patch.data.get('success'), 'patch payment to bank')

    pay.refresh_from_db()
    treas.refresh_from_db()
    _assert(pay.method == 'فيزا', 'payment method updated to visa')
    _assert(treas.payment_method == 'bank', 'linked treasury deposit updated to bank')

    cash_after, bank_after = _treasury_cash_bank()
    _assert(abs(cash_after - (cash_before - amount)) < 0.02, 'cash total decreased by amount')
    _assert(abs(bank_after - (bank_before + amount)) < 0.02, 'bank total increased by amount')

    closing_resp = _call(
        core_views.finance_employee_closing_report,
        'GET',
        f'/finance/employee-closing/?date_from={today}&date_to={today}&username={user.username}',
    )
    _assert(closing_resp.status_code == 200, 'employee closing report')
    sel = closing_resp.data.get('selected') or {}
    _assert(float(sel.get('payments_bank_total') or 0) >= amount - 0.02, 'employee closing bank includes payment')
    _assert(float(sel.get('payments_cash_total') or 0) < amount, 'employee closing cash excludes moved payment')

    # cleanup
    FinancePaymentTransaction.objects.filter(request_id=order_id).delete()
    TreasuryTransaction.objects.filter(notes__contains=order_id).delete()
    FinanceRequestIndex.objects.filter(request_id=order_id).delete()


def test_treasury_method_sync_to_payment():
    print('\n=== Treasury deposit bank -> cash sync to payment ===')
    user = _user()
    order_id = str(uuid.uuid4())
    today = timezone.now().date().isoformat()
    amount = 300.0

    _call(core_views.finance_request_upsert, 'POST', '/finance/requests/upsert/', {
        'module_key': 'marketing_order',
        'request_id': order_id,
        'title': 'طلب تيست خزنة',
        'customer_name': 'عميل خزنة',
        'price': amount,
        'paid_amount': 0,
    })
    _call(
        core_views.finance_add_payment,
        'POST',
        f'/finance/requests/marketing_order/{order_id}/pay/',
        {'amount': amount, 'payment_method': 'bank', 'payment_date': today, 'created_by_username': user.username},
        module_key='marketing_order',
        request_id=order_id,
    )
    pay = FinancePaymentTransaction.objects.filter(module_key='marketing_order', request_id=order_id).first()
    treas = TreasuryTransaction.objects.filter(transaction_type='deposit', amount=amount).order_by('-created_at').first()
    _assert(pay and treas, 'payment and treasury exist')
    _assert(treas.payment_method == 'bank', 'treasury starts bank')

    patch = _call(
        core_views.treasury_transaction_detail,
        'PATCH',
        f'/treasury/transactions/{treas.id}/',
        {'payment_method': 'cash', 'amount': amount, 'transaction_date': today},
        pk=treas.id,
    )
    _assert(patch.status_code == 200 and patch.data.get('success'), 'patch treasury to cash')

    pay.refresh_from_db()
    treas.refresh_from_db()
    _assert(treas.payment_method == 'cash', 'treasury now cash')
    _assert(pay.method == 'كاش', 'linked payment synced to cash')

    FinancePaymentTransaction.objects.filter(request_id=order_id).delete()
    TreasuryTransaction.objects.filter(id=treas.id).delete()
    FinanceRequestIndex.objects.filter(request_id=order_id).delete()


def main():
    print('Finance edit flow tests')
    test_payment_method_sync()
    test_treasury_method_sync_to_payment()
    print(f'\nResult: {_passed} passed, {len(_errors)} failed')
    if _errors:
        for e in _errors:
            print(' -', e)
        sys.exit(1)
    print('ALL OK')


if __name__ == '__main__':
    main()
