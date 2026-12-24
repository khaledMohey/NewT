"""
Extra money accounts (e.g. a wallet or a second bank). Each has its own balance, outside cash and bank.
A treasury row belongs to one by storing its code in payment_method; a transfer is "<from>_to_<to>".
"""
import re

from .models import PaymentAccount

BUILTIN = {'cash': 'كاش', 'bank': 'حساب بنكي'}
_CODE = re.compile(r'^a\d+$')


def is_account_code(value):
    return bool(_CODE.match(value or ''))


def active_codes():
    return set(PaymentAccount.objects.filter(active=True).values_list('code', flat=True)) - set(BUILTIN)


def code_of(value):
    """The account code a payment method names, or None for cash/bank spellings."""
    value = (value or '').strip().lower()
    return value if is_account_code(value) else None


def names(codes):
    """{code: name} for the accounts a report met; no query when it met none."""
    if not codes:
        return {}
    found = dict(PaymentAccount.objects.filter(code__in=list(codes)).values_list('code', 'name'))
    return {c: found.get(c, c) for c in sorted(codes, key=lambda c: int(c[1:]))}


def split_transfer(method):
    """'a1_to_cash' -> ('a1', 'cash'); anything else -> None."""
    source, _, target = (method or '').strip().lower().partition('_to_')
    ends = (source, target)
    if source != target and all(e in BUILTIN or is_account_code(e) for e in ends):
        return ends
    return None


def list_accounts(balances):
    rows = {r.code: r for r in PaymentAccount.objects.all()}
    out = [{'code': code, 'name': rows[code].name if code in rows else name, 'builtin': True, 'active': True}
           for code, name in BUILTIN.items()]
    extra = sorted((r for r in rows.values() if is_account_code(r.code)), key=lambda r: int(r.code[1:]))
    out += [{'code': r.code, 'name': r.name, 'builtin': False, 'active': r.active,
             'balance': balances.get(r.code, 0.0)} for r in extra]
    return out


def save_name(code, name):
    """Create (code=None) or rename. Returns (code, error)."""
    name = (name or '').strip()[:100]
    if not name:
        return None, 'اكتب اسم الحساب'
    taken = {r.name: r.code for r in PaymentAccount.objects.filter(active=True)}
    taken.update({label: c for c, label in BUILTIN.items() if not PaymentAccount.objects.filter(code=c).exists()})
    if taken.get(name, code) != code:
        return None, 'فيه حساب بنفس الاسم'
    if code is None:
        numbers = [int(c[1:]) for c in PaymentAccount.objects.values_list('code', flat=True) if is_account_code(c)]
        code = f'a{max(numbers, default=0) + 1}'
        PaymentAccount.objects.create(code=code, name=name, active=True)
        return code, None
    if code in BUILTIN:
        PaymentAccount.objects.update_or_create(code=code, defaults={'name': name, 'active': True})
    elif not PaymentAccount.objects.filter(code=code, active=True).update(name=name):
        return None, 'الحساب غير موجود'
    return code, None


def hide(code):
    """Hidden, never deleted: old movements keep the name and the balance."""
    if code in BUILTIN:
        return 'لا يمكن حذف الحسابات الأساسية'
    if not PaymentAccount.objects.filter(code=code, active=True).update(active=False):
        return 'الحساب غير موجود'
    return None
