"""
API views for core data - customers, establishments, pharmacy licenses.
Uses the same PostgreSQL database as the Desktop app for real-time sync.
"""
import json
import logging
import re
import threading
import unicodedata
import uuid
from types import SimpleNamespace
from datetime import datetime, timedelta
from decimal import Decimal
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from django.db import connection, IntegrityError, transaction
from django.db.models import BooleanField, Case, CharField, Count, F, Q, Sum, Value, When
from django.db.utils import OperationalError, ProgrammingError
from users.models import SystemSetting, User

from . import accounts

logger = logging.getLogger(__name__)


def _normalize_search_text(s):
    if s is None:
        return ''
    if not isinstance(s, str):
        s = str(s)
    t = s.strip()
    if not t:
        return ''
    try:
        return unicodedata.normalize('NFC', t)
    except Exception:
        return t


def _text_contains_unicode(haystack, needle):
    """
    مطابقة «يحتوي» للنصوص العربية/Unicode خارج محرك LIKE في SQLite
    (الذي غالباً لا يطابق UTF-8 متعدد البايت كما يتوقع المستخدم).
    """
    if not needle:
        return True
    if haystack is None:
        h = ''
    elif not isinstance(haystack, str):
        h = str(haystack)
    else:
        h = haystack
    try:
        h_nfc = unicodedata.normalize('NFC', h)
        n_nfc = unicodedata.normalize('NFC', needle)
        if n_nfc in h_nfc:
            return True
        h_nfd = unicodedata.normalize('NFD', h)
        n_nfd = unicodedata.normalize('NFD', needle)
        return n_nfd in h_nfd
    except Exception:
        return needle in h


# أقصى عدد صفوف نفحصها في الذاكرة عند البحث مع SQLite (أداء مقابل اكتمال النتائج)
_SQLITE_TEXT_SEARCH_SCAN = 15000

from .branch_constants import VALID_DATA_BRANCH_SLUGS
from .models import Customer, CustomerPayment, Establishment, EstablishmentType, PharmacyLicense, PharmacyLicenseType, OfficeServiceType, PharmacyMarketingSale, PreliminaryInspectionSale, LicensedWarehouseMarketing, PlaceWarehouseMarketing, ClinicMedicalCenterMarketing, PharmacistRegistration, EngineeringDrawingRequest, FacilitySearchRequest, MarketingOrder, Certificate, LegalConsultation, ManagerRegistrationPharmacy, EmployeeAccountsProfile, EmployeeAttendanceLog, EmployeeCompensation, EmployeeHoliday, EmployeeCustodyRecord, EmployeeCustodyAccount, EmployeeCustodyMovement, EmployeePayrollCycle, EmployeePayrollLine, TreasuryTransaction, PendingTreasuryRequest, TreasuryRejectionLog, FinanceRequestIndex, FinancePaymentTransaction, FinanceExpenseTransaction


def _ensure_treasury_rejection_log_table():
    """ينشئ جدول سجل الرفض إن لم يكن موجوداً (للنشرات التي لم تشغّل init_core_tables)."""
    sql = '''
        CREATE TABLE IF NOT EXISTS treasury_rejection_log (
            id VARCHAR(36) PRIMARY KEY,
            pending_request_id VARCHAR(36),
            request_type VARCHAR(20),
            amount DECIMAL(14,2) DEFAULT 0,
            category VARCHAR(255),
            payment_method VARCHAR(20),
            notes TEXT,
            from_page VARCHAR(100),
            linked_module_key VARCHAR(100),
            linked_request_id VARCHAR(36),
            expense_item VARCHAR(255),
            rejection_reason TEXT,
            branch VARCHAR(20),
            rejected_by_user_id VARCHAR(36),
            rejected_by_username VARCHAR(255),
            rejected_at TIMESTAMP
        )
    '''
    with connection.cursor() as cursor:
        cursor.execute(sql)


# ============ Customers ============

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def customer_list(request):
    search = _normalize_search_text(request.query_params.get('search', ''))
    by_name = request.query_params.get('byName', 'false').lower() == 'true'
    branch = request.query_params.get('branch', '').strip() or None
    limitParam = request.query_params.get('limit', '150')
    limit = min(max(int(limitParam or 150), 1), 100000)
    offset = max(0, int(request.query_params.get('offset', 0) or 0))
    qs = Customer.objects.all().order_by('-created_at')
    if branch and branch in VALID_DATA_BRANCH_SLUGS:
        qs = qs.filter(branch=branch)
    if search and connection.vendor == 'sqlite':
        rows = list(qs.values()[:_SQLITE_TEXT_SEARCH_SCAN])
        filtered = []
        for c in rows:
            if by_name:
                ok = _text_contains_unicode(c.get('client_name'), search)
            else:
                ok = (
                    _text_contains_unicode(c.get('client_name'), search)
                    or _text_contains_unicode(c.get('national_id'), search)
                    or _text_contains_unicode(c.get('phone'), search)
                    or _text_contains_unicode(c.get('email'), search)
                    or _text_contains_unicode(c.get('address'), search)
                    or _text_contains_unicode(c.get('job'), search)
                    or _text_contains_unicode(c.get('neighborhood'), search)
                )
            if ok:
                filtered.append(c)
        total = len(filtered)
        data = filtered[offset : offset + limit]
    else:
        if search:
            if by_name:
                qs = qs.filter(client_name__icontains=search)
            else:
                qs = qs.filter(
                    Q(client_name__icontains=search) |
                    Q(national_id__icontains=search) |
                    Q(phone__icontains=search) |
                    Q(email__icontains=search) |
                    Q(address__icontains=search) |
                    Q(job__icontains=search) |
                    Q(neighborhood__icontains=search)
                )
        total = qs.count()
        data = list(qs[offset:offset + limit].values())
    for c in data:
        c['paid_amount'] = float(c['paid_amount'] or 0)
        c['total_amount'] = float(c['total_amount'] or 0)
    return Response({'items': data, 'total': total})


_CUSTOMER_SERVICE_MODULE_LABELS = {
    'customers': 'العملاء',
    'pharmacy_licenses': 'تراخيص واستشارات قانونية',
    'pharmacy_license': 'تراخيص واستشارات قانونية',
    'legal_consultation': 'تراخيص واستشارات قانونية',
    'pharmacy_marketing_sale': 'تسويق صيدلية',
    'preliminary_inspection_sale': 'معاينة أولية',
    'licensed_warehouse_marketing': 'تسويق مخزن مرخص',
    'place_warehouse_marketing': 'مكان يصلح مخزن',
    'clinic_medical_center_marketing': 'تسويق عيادة / مركز طبي',
    'pharmacist_registration': 'تسجيل صيدلي',
    'engineering_drawing_request': 'رسم هندسي',
    'facility_search_request': 'البحث عن منشأة',
    'office_service': 'خدمات مكتبية',
    'marketing_order': 'طلبات',
    'certificate': 'شهادات + فواتير',
    'manager_registration_pharmacy': 'تسجيل مدير',
}


def _norm_digits(s):
    if not s:
        return ''
    return ''.join(c for c in str(s) if c.isdigit())


def _safe_iso_datetime(val):
    """Serialize updated_at/created_at for JSON; never raises."""
    if val is None:
        return None
    if isinstance(val, str):
        return val.strip()[:40] or None
    if hasattr(val, 'isoformat'):
        try:
            return val.isoformat()
        except Exception:
            return str(val)[:40] if val is not None else None
    return str(val)[:40] if val is not None else None


def _str_user_id_for_db(uid):
    """CharField(max_length=36) user ids — coerce UUID/int to string."""
    if uid is None:
        return None
    s = str(uid).strip()
    return s[:36] if s else None


def _str_username_for_db(name):
    if name is None:
        return None
    s = str(name).strip()
    return s[:255] if s else None


def _finalize_history_label(module_key, candidate, base):
    c = (candidate or '').strip()
    if not c:
        return base or 'خدمة'
    if re.match(r'^[a-z][a-z0-9_]*$', c, re.I):
        return base or 'خدمة'
    if module_key and c == module_key:
        return base or 'خدمة'
    return c


def _history_display_label(module_key, title):
    """عنوان مختصر للعرض: يفضّل وصف الطلب؛ أول فاصل ' - ' فقط (لا يُفصّل UUID)."""
    base = _CUSTOMER_SERVICE_MODULE_LABELS.get(module_key, module_key or '')
    t = (title or '').strip()
    if not t:
        return base
    if module_key == 'marketing_order' and 'تساهيل تسويق طلبات' in t:
        rest = re.sub(r'^.*?تساهيل تسويق طلبات\s*[-–]\s*', '', t, count=1, flags=re.U).strip()
        if rest:
            inner = rest.replace(' — ', '، ').strip()
            return _finalize_history_label(module_key, f'طلبات ({inner})', base)
    if ' — ' in t:
        head = t.split(' — ', 1)[0].strip()
        if head and len(head) > 2:
            return _finalize_history_label(module_key, head, base)
    idx = t.find(' - ')
    if idx != -1:
        a = t[:idx].strip()
        b = t[idx + 3:].strip()
        if a and b:
            if len(b) <= 64 and not (len(b) > 28 and b.count('-') >= 4):
                return _finalize_history_label(module_key, f"{a} ({b})", base)
            return _finalize_history_label(module_key, a if len(a) > 2 else base, base)
    mk = str(module_key or '')
    if mk and t.lower().startswith(mk.lower()):
        rest = re.sub(r'^[-–:\s]+', '', t[len(mk):], flags=re.U).strip()
        if rest:
            return _finalize_history_label(module_key, rest, base)
        return base
    if len(t) < 120:
        return _finalize_history_label(module_key, t, base)
    return base


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def customer_service_history(request):
    """
    ملخص خدمات سابقة للعميل من فهرس المالية المركزي (أسماء طلبات / أنواع الخدمات).
    """
    empty = {'has_prior_services': False, 'items': [], 'summary': []}
    try:
        name = _normalize_search_text(request.query_params.get('name') or '')
        phone = (request.query_params.get('phone') or '').strip()
        national_id = _normalize_search_text(request.query_params.get('national_id') or '')
        branch = (request.query_params.get('branch') or '').strip() or None

        pn = _norm_digits(phone)
        if len(name) < 2 and len(pn) < 5 and len(national_id) < 3:
            return Response(empty)

        qs = FinanceRequestIndex.objects.exclude(module_key='customers')
        if branch:
            qs = qs.filter(Q(branch=branch) | Q(branch__isnull=True) | Q(branch=''))

        conditions = []
        if len(name) >= 2:
            conditions.append(Q(customer_name__icontains=name))
        if len(pn) >= 5:
            conditions.append(Q(customer_phone__icontains=pn))
        if len(national_id) >= 3:
            conditions.append(Q(customer_national_id__icontains=national_id))

        if not conditions:
            return Response(empty)

        # OR: أي معرّف يكفي (الاسم أو التليفون أو الرقم القومي).
        # AND كان يخفي كل الخدمات السابقة عندما يُملأ الحقول من اختيار عميل
        # بينما فهرس الماليات القديم لا يحتوي كل الحقول معاً.
        combined = conditions[0]
        for c in conditions[1:]:
            combined |= c
        qs = qs.filter(combined).order_by('-updated_at')[:120]
        rows = list(qs)

        # تحسين عرض السجلات القديمة: إن كان عنوان فهرس التراخيص عامًا،
        # نستبدله بنوع الترخيص الفعلي من جدول التراخيص.
        lic_ids = [
            str(getattr(r, 'request_id', '')).strip()
            for r in rows
            if (getattr(r, 'module_key', '') or '') in ('pharmacy_license', 'pharmacy_licenses')
        ]
        lic_map = {}
        if lic_ids:
            try:
                for rec in PharmacyLicense.objects.filter(id__in=lic_ids).values('id', 'license_type'):
                    lid = str(rec.get('id') or '').strip()
                    ltyp = (rec.get('license_type') or '').strip()
                    if lid and ltyp:
                        lic_map[lid] = ltyp
            except Exception:
                lic_map = {}

        seen = set()
        items = []
        for r in rows:
            key = (r.module_key, r.request_id)
            if key in seen:
                continue
            seen.add(key)
            mk = r.module_key or ''
            title = (r.title or '').strip()
            if mk in ('pharmacy_license', 'pharmacy_licenses'):
                if not title or title in ('ترخيص', 'تراخيص', 'pharmacy_license', 'pharmacy_licenses'):
                    title = (lic_map.get(str(r.request_id).strip()) or title or '').strip()
            label = _history_display_label(mk, title)
            items.append({
                'module_key': mk,
                'request_id': r.request_id,
                'title': title,
                'label': label,
                'updated_at': _safe_iso_datetime(getattr(r, 'updated_at', None)),
            })
            if len(items) >= 45:
                break

        summary_map = {}
        for it in items:
            lbl = it['label'] or 'unknown'
            if lbl not in summary_map:
                summary_map[lbl] = {'label': lbl, 'count': 0, 'module_key': it.get('module_key')}
            summary_map[lbl]['count'] += 1

        return Response({
            'has_prior_services': len(items) > 0,
            'items': items,
            'summary': list(summary_map.values()),
        })
    except (OperationalError, ProgrammingError) as e:
        logger.exception('customer_service_history: database error: %s', e)
        return Response(empty)
    except Exception as e:
        logger.exception('customer_service_history: %s', e)
        return Response(empty)


def _branch_from_data(data):
    b = (data.get('branch') or '').strip() or None
    return b if b in VALID_DATA_BRANCH_SLUGS else None

def _user_context_from_data(data):
    return {
        'branch': _branch_from_data(data),
        'created_by_user_id': (data.get('created_by_user_id') or '').strip() or None,
        'created_by_username': (data.get('created_by_username') or '').strip() or None,
    }

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def customer_create(request):
    data = dict(request.data)
    data['id'] = data.get('id') or str(uuid.uuid4())
    now = timezone.now()
    data['created_at'] = now
    data['updated_at'] = now
    ctx = _user_context_from_data(data)
    allowed = ['id', 'client_name', 'national_id', 'phone', 'email', 'job', 'address', 'neighborhood',
               'region', 'area1', 'area2',
               'professional_license', 'general_syndicate_registration', 'branch_syndicate', 'branch_syndicate_registration',
               'client_classification', 'graduation_year', 'appointment_position', 'manager_record_before', 'tasaheel_client',
               'intrusion_committee', 'notes', 'total_amount', 'paid_amount', 'created_at', 'updated_at']
    row = {k: data[k] for k in allowed if k in data and data[k] is not None}
    row['branch'] = ctx['branch']
    row['created_by_user_id'] = ctx['created_by_user_id']
    row['created_by_username'] = ctx['created_by_username']
    # Ensure only model fields - avoid "30 values for 29 columns" from extra keys
    model_fields = {f.name for f in Customer._meta.fields}
    row = {k: v for k, v in row.items() if k in model_fields}
    try:
        Customer.objects.create(**row)
        return Response({'success': True, 'id': row['id']}, status=status.HTTP_201_CREATED)
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['PUT', 'PATCH'])
@permission_classes([IsAuthenticated])
def customer_update(request, pk):
    data = dict(request.data)
    allowed = ['client_name', 'national_id', 'phone', 'email', 'job', 'address', 'neighborhood',
               'region', 'area1', 'area2',
               'professional_license', 'general_syndicate_registration', 'branch_syndicate', 'branch_syndicate_registration',
               'client_classification', 'graduation_year', 'appointment_position', 'manager_record_before', 'tasaheel_client',
               'intrusion_committee', 'notes', 'total_amount', 'paid_amount']
    updates = {k: data[k] for k in allowed if k in data}
    if not updates:
        return Response({'success': True})
    updates['updated_at'] = timezone.now()
    try:
        Customer.objects.filter(id=pk).update(**updates)
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def customer_delete(request, pk):
    try:
        Customer.objects.filter(id=pk).delete()
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def customer_add_payment(request, pk):
    amount = request.data.get('amount')
    details = request.data.get('details', '')
    if amount is None:
        return Response({'success': False, 'error': 'المبلغ مطلوب'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        now = timezone.now()
        CustomerPayment.objects.create(customer_id=pk, amount=amount, payment_date=now, details=details, created_at=now)
        cust = Customer.objects.get(id=pk)
        new_paid = float(cust.paid_amount or 0) + float(amount)
        Customer.objects.filter(id=pk).update(paid_amount=new_paid, updated_at=now)
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def customer_payments(request, pk):
    payments = list(CustomerPayment.objects.filter(customer_id=pk).order_by('-payment_date').values())
    for p in payments:
        p['amount'] = float(p['amount'] or 0)
    return Response(payments)


def _finance_customer_names_match(customer_name, row_name):
    """مطابقة أسماء العميل (ثنائية الاتجاه + تجاهل المسافات الزائدة)."""
    n = _normalize_search_text(customer_name).lower()
    rn = _normalize_search_text(row_name).lower()
    if len(n) >= 2 and len(rn) >= 2:
        if _text_contains_unicode(rn, n) or _text_contains_unicode(n, rn):
            return True
        nc = n.replace(' ', '')
        rnc = rn.replace(' ', '')
        if len(nc) >= 3 and len(rnc) >= 3 and (nc in rnc or rnc in nc):
            return True
    return False


def _finance_row_matches_customer(row, customer):
    n = (getattr(customer, 'client_name', '') or '').strip()
    p = _norm_digits(getattr(customer, 'phone', '') or '')
    nid = (getattr(customer, 'national_id', '') or '').strip()
    rn = (getattr(row, 'customer_name', '') or '').strip()
    rp = _norm_digits(getattr(row, 'customer_phone', '') or '')
    rid = (getattr(row, 'customer_national_id', '') or '').strip()
    if _finance_customer_names_match(n, rn):
        return True
    if len(p) >= 5 and len(rp) >= 5 and (p in rp or rp in p):
        return True
    if len(nid) >= 3 and len(rid) >= 3 and (nid.lower() in rid.lower() or rid.lower() in nid.lower()):
        return True
    return False


def _statement_date_in_range(d, date_from, date_to):
    if not d:
        return not date_from and not date_to
    ds = str(d)[:10]
    if date_from and ds < date_from:
        return False
    if date_to and ds > date_to:
        return False
    return True


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def customer_account_statement(request, pk):
    """كشف حساب عميل: خدمات، سدادات، مصاريف خدمة، مصروفات مسجلة، وربح لكل خدمة."""
    try:
        customer = Customer.objects.get(id=pk)
    except Customer.DoesNotExist:
        return Response({'error': 'العميل غير موجود'}, status=status.HTTP_404_NOT_FOUND)

    date_from = (request.query_params.get('from') or '').strip()[:10] or None
    date_to = (request.query_params.get('to') or '').strip()[:10] or None
    branch = (request.query_params.get('branch') or '').strip() or None

    try:
        _sync_finance_index()
    except Exception:
        pass

    qs = FinanceRequestIndex.objects.exclude(module_key='customers').exclude(status=FINANCE_STATUS_CANCELLED)
    if branch and branch in VALID_DATA_BRANCH_SLUGS:
        qs = qs.filter(Q(branch=branch) | Q(branch__isnull=True) | Q(branch=''))

    matched_rows = [r for r in qs.order_by('-updated_at') if _finance_row_matches_customer(r, customer)]

    seen = set()
    services = []
    ledger = []

    for rec in matched_rows:
        pair = (rec.module_key, str(rec.request_id))
        if pair in seen:
            continue
        seen.add(pair)

        mk = rec.module_key
        rid = str(rec.request_id)
        title = (rec.title or '').strip()
        label = _history_display_label(mk, title)

        pay_qs = FinancePaymentTransaction.objects.filter(module_key__in=_finance_payment_module_keys(mk), request_id=rid).exclude(status=FINANCE_STATUS_CANCELLED).order_by('payment_date', 'created_at')
        exp_qs = FinanceExpenseTransaction.objects.filter(module_key__in=_finance_payment_module_keys(mk), request_id=rid).exclude(status=FINANCE_STATUS_CANCELLED).order_by('expense_date', 'created_at')
        payment_lines = [_finance_payment_to_dict(x) for x in pay_qs]
        expense_lines = [_finance_expense_to_dict(x) for x in exp_qs]
        total_payments = round(sum(_safe_float(p.get('amount')) for p in payment_lines), 2)
        total_recorded_expenses = round(sum(_safe_float(e.get('amount')) for e in expense_lines), 2)
        service_expenses = _approved_service_expenses_on_request_row(mk, rid)
        if service_expenses > 0.001 and not _finance_has_recorded_expenses(expense_lines):
            ed = ''
            if getattr(rec, 'updated_at', None):
                u = rec.updated_at
                ed = u.date().isoformat() if hasattr(u, 'date') else str(u)[:10]
            expense_lines.insert(0, {
                'id': f'service-expense-budget:{mk}:{rid}',
                'module_key': mk,
                'request_id': rid,
                'amount': service_expenses,
                'expense_item': 'مصاريف الخدمة (من تسجيل الطلب)',
                'notes': '',
                'expense_date': ed,
                'created_at': None,
                'is_service_budget': True,
            })
        total_cost = _finance_effective_total_cost(service_expenses, total_recorded_expenses)
        profit = round(total_payments - total_cost, 2)

        price = round(_safe_float(rec.price), 2)
        paid = round(_safe_float(rec.paid_amount), 2)
        remaining = round(max(0, price - paid), 2)
        service_date = _safe_iso_datetime(getattr(rec, 'updated_at', None))[:10] if getattr(rec, 'updated_at', None) else ''

        if date_from or date_to:
            in_range = _statement_date_in_range(service_date, date_from, date_to)
            if not in_range:
                in_range = any(_statement_date_in_range(p.get('payment_date'), date_from, date_to) for p in payment_lines)
            if not in_range:
                in_range = any(_statement_date_in_range(e.get('expense_date'), date_from, date_to) for e in expense_lines)
            if not in_range:
                continue

        services.append({
            'module_key': mk,
            'request_id': rid,
            'title': title,
            'label': label,
            'date': service_date,
            'price': price,
            'paid': paid,
            'paid_from_transactions': total_payments,
            'remaining': remaining,
            'service_expenses': service_expenses,
            'recorded_expenses': total_recorded_expenses,
            'total_expenses': total_cost,
            'profit': profit,
            'payments': payment_lines,
            'expenses': expense_lines,
        })

        if price > 0 and _statement_date_in_range(service_date, date_from, date_to):
            ledger.append({
                'date': service_date,
                'description': f'مستحق — {label}',
                'type': 'charge',
                'debit': price,
                'credit': 0,
                'expense': 0,
                'service_ref': label,
                'sort_key': f'{service_date}|0|{rid}',
            })
        for p in payment_lines:
            pd = (p.get('payment_date') or '')[:10]
            if not _statement_date_in_range(pd, date_from, date_to):
                continue
            amt = round(_safe_float(p.get('amount')), 2)
            if amt <= 0:
                continue
            ledger.append({
                'date': pd,
                'description': f'سداد — {label}' + (f' ({p.get("method")})' if p.get('method') else ''),
                'type': 'payment',
                'debit': 0,
                'credit': amt,
                'expense': 0,
                'service_ref': label,
                'sort_key': f'{pd}|1|{p.get("id")}',
            })
        for e in expense_lines:
            ed = (e.get('expense_date') or service_date or '')[:10]
            if not _statement_date_in_range(ed, date_from, date_to):
                continue
            amt = round(_safe_float(e.get('amount')), 2)
            if amt <= 0:
                continue
            ledger.append({
                'date': ed,
                'description': f'مصروف — {e.get("expense_item") or "مصروف"} — {label}',
                'type': 'expense',
                'debit': 0,
                'credit': 0,
                'expense': amt,
                'service_ref': label,
                'sort_key': f'{ed}|2|{e.get("id")}',
            })

    customer_payment_lines = []
    for p in CustomerPayment.objects.filter(customer_id=pk).order_by('payment_date'):
        pd = p.payment_date
        pd_str = pd.date().isoformat() if hasattr(pd, 'date') else str(pd)[:10]
        if not _statement_date_in_range(pd_str, date_from, date_to):
            continue
        amt = round(float(p.amount or 0), 2)
        customer_payment_lines.append({
            'amount': amt,
            'details': p.details or '',
            'payment_date': pd_str,
        })
        ledger.append({
            'date': pd_str,
            'description': f'سداد مباشر — {p.details or "دفعة على حساب العميل"}',
            'type': 'customer_payment',
            'debit': 0,
            'credit': amt,
            'expense': 0,
            'service_ref': '',
            'sort_key': f'{pd_str}|3|{p.id}',
        })

    ledger.sort(key=lambda x: (x.get('date') or '', x.get('sort_key') or ''))
    balance = 0.0
    for line in ledger:
        if line.get('type') == 'charge':
            balance += _safe_float(line.get('debit'))
        elif line.get('type') in ('payment', 'customer_payment'):
            balance -= _safe_float(line.get('credit'))
        line['balance'] = round(balance, 2)

    totals = {
        'total_price': round(sum(s['price'] for s in services), 2),
        'total_paid': round(sum(s['paid'] for s in services), 2),
        'total_remaining': round(sum(s['remaining'] for s in services), 2),
        'total_service_expenses': round(sum(s['service_expenses'] for s in services), 2),
        'total_recorded_expenses': round(sum(s['recorded_expenses'] for s in services), 2),
        'total_expenses': round(sum(s['total_expenses'] for s in services), 2),
        'net_profit': round(sum(s['profit'] for s in services), 2),
        'customer_payments_total': round(sum(p['amount'] for p in customer_payment_lines), 2),
        'services_count': len(services),
    }

    cust_out = {
        'id': customer.id,
        'client_name': customer.client_name or '',
        'national_id': customer.national_id or '',
        'phone': customer.phone or '',
        'email': customer.email or '',
        'address': customer.address or '',
        'client_classification': getattr(customer, 'client_classification', '') or '',
        'total_amount': float(customer.total_amount or 0),
        'paid_amount': float(customer.paid_amount or 0),
    }

    return Response({
        'customer': cust_out,
        'period': {'from': date_from, 'to': date_to},
        'services': services,
        'customer_payments': customer_payment_lines,
        'ledger': ledger,
        'totals': totals,
    })


# ============ Establishments ============

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def establishment_types_list(request):
    types = list(EstablishmentType.objects.order_by('sort_order', 'id').values_list('name', flat=True))
    return Response(types)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def establishment_list(request):
    search = _normalize_search_text(request.query_params.get('search', ''))
    by_name = request.query_params.get('byName', 'false').lower() == 'true'
    branch = request.query_params.get('branch', '').strip() or None
    limit_raw = (request.query_params.get('limit') or '').strip()
    qs = Establishment.objects.all().order_by('-created_at')
    if branch and branch in VALID_DATA_BRANCH_SLUGS:
        qs = qs.filter(branch=branch)
    if search and connection.vendor == 'sqlite':
        rows = list(qs.values()[:_SQLITE_TEXT_SEARCH_SCAN])
        filtered = []
        for e in rows:
            if by_name:
                ok = _text_contains_unicode(e.get('establishment_name'), search)
            else:
                ok = (
                    _text_contains_unicode(e.get('establishment_name'), search)
                    or _text_contains_unicode(e.get('address'), search)
                    or _text_contains_unicode(e.get('license_number'), search)
                    or _text_contains_unicode(e.get('establishment_type'), search)
                    or _text_contains_unicode(e.get('neighborhood'), search)
                    or _text_contains_unicode(e.get('license_holder'), search)
                    or _text_contains_unicode(e.get('establishment_manager'), search)
                    or _text_contains_unicode(e.get('establishment_status'), search)
                )
            if ok:
                filtered.append(e)
        if limit_raw:
            try:
                lim = min(max(int(limit_raw), 1), 2000)
                filtered = filtered[:lim]
            except ValueError:
                pass
        return Response(filtered)
    if search:
        if by_name:
            qs = qs.filter(establishment_name__icontains=search)
        else:
            qs = qs.filter(
                Q(establishment_name__icontains=search) |
                Q(address__icontains=search) |
                Q(license_number__icontains=search) |
                Q(establishment_type__icontains=search) |
                Q(neighborhood__icontains=search) |
                Q(license_holder__icontains=search) |
                Q(establishment_manager__icontains=search) |
                Q(establishment_status__icontains=search)
            )
    if limit_raw:
        try:
            lim = min(max(int(limit_raw), 1), 2000)
            qs = qs[:lim]
        except ValueError:
            pass
    return Response(list(qs.values()))


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def establishment_create(request):
    data = dict(request.data)
    data['id'] = data.get('id') or str(uuid.uuid4())
    now = timezone.now()
    data['created_at'] = now
    data['updated_at'] = now
    ctx = _user_context_from_data(data)
    allowed = ['id', 'establishment_name', 'address', 'location', 'establishment_type', 'establishment_status', 'status_date',
               'license_date', 'license_number', 'neighborhood', 'property_owner', 'shop_possession', 'license_holder',
               'establishment_manager', 'management_registration_date', 'notes', 'clients_count', 'tasaheel_client', 'created_at', 'updated_at']
    row = {k: data[k] for k in allowed if k in data and data[k] is not None}
    row['branch'] = ctx['branch']
    row['created_by_user_id'] = ctx['created_by_user_id']
    row['created_by_username'] = ctx['created_by_username']
    try:
        Establishment.objects.create(**row)
        return Response({'success': True, 'id': row['id']}, status=status.HTTP_201_CREATED)
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['PUT', 'PATCH'])
@permission_classes([IsAuthenticated])
def establishment_update(request, pk):
    data = dict(request.data)
    allowed = ['establishment_name', 'address', 'location', 'establishment_type', 'establishment_status', 'status_date',
               'license_date', 'license_number', 'neighborhood', 'property_owner', 'shop_possession', 'license_holder',
               'establishment_manager', 'management_registration_date', 'notes', 'clients_count', 'tasaheel_client']
    updates = {k: data[k] for k in allowed if k in data}
    if not updates:
        return Response({'success': True})
    updates['updated_at'] = timezone.now()
    try:
        Establishment.objects.filter(id=pk).update(**updates)
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def establishment_delete(request, pk):
    try:
        Establishment.objects.filter(id=pk).delete()
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def establishment_type_add(request):
    name = request.data.get('name', '').strip()
    if not name:
        return Response({'success': False, 'error': 'الاسم مطلوب'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        EstablishmentType.objects.create(name=name, sort_order=9999)
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def establishment_type_delete(request, name):
    try:
        EstablishmentType.objects.filter(name=name).delete()
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def establishment_types_order(request):
    names = request.data.get('order', [])
    if not isinstance(names, list):
        return Response({'success': False, 'error': 'ترتيب غير صالح'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        for i, n in enumerate(names):
            EstablishmentType.objects.filter(name=n).update(sort_order=i)
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


# ============ Office Services Types ============
def _office_service_type_to_dict(rec):
    return {
        'name': rec.name,
        'code': (getattr(rec, 'code', None) or '').strip(),
        'sort_order': int(getattr(rec, 'sort_order', 0) or 0),
    }


def _next_office_service_code():
    max_num = 0
    for c in OfficeServiceType.objects.all().values_list('code', flat=True):
        s = (c or '').strip().upper()
        m = re.match(r'^OFF-?(\d+)$', s)
        if not m:
            continue
        try:
            max_num = max(max_num, int(m.group(1)))
        except Exception:
            continue
    return f'OFF-{max_num + 1:03d}'


def _is_admin_user(u):
    if not u:
        return False
    if bool(getattr(u, 'is_superuser', False)) or bool(getattr(u, 'is_staff', False)):
        return True
    return (getattr(u, 'role', None) or '') == 'Admin'


def _ensure_office_service_codes():
    rows = list(OfficeServiceType.objects.order_by('sort_order', 'id'))
    changed = False
    seen = set()
    next_num = 1
    for r in rows:
        code = (getattr(r, 'code', None) or '').strip().upper()
        m = re.match(r'^OFF-?(\d+)$', code)
        if m:
            n = int(m.group(1))
            seen.add(n)
            if n >= next_num:
                next_num = n + 1
    for r in rows:
        code = (getattr(r, 'code', None) or '').strip().upper()
        if re.match(r'^OFF-?(\d+)$', code):
            continue
        while next_num in seen:
            next_num += 1
        r.code = f'OFF-{next_num:03d}'
        seen.add(next_num)
        next_num += 1
        r.save(update_fields=['code'])
        changed = True
    if changed:
        rows = list(OfficeServiceType.objects.order_by('sort_order', 'id'))
    return rows


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def office_service_types_list(request):
    rows = _ensure_office_service_codes()
    return Response([_office_service_type_to_dict(r) for r in rows])


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def office_service_type_add(request):
    name = (request.data.get('name') or '').strip()
    code = (request.data.get('code') or '').strip().upper()
    if not name:
        return Response({'success': False, 'error': 'الاسم مطلوب'}, status=status.HTTP_400_BAD_REQUEST)
    existing = OfficeServiceType.objects.filter(name=name).first()
    if existing:
        return Response({'success': True, 'item': _office_service_type_to_dict(existing)})
    if not code:
        code = _next_office_service_code()
    if OfficeServiceType.objects.filter(code=code).exists():
        code = _next_office_service_code()
    try:
        rec = OfficeServiceType.objects.create(name=name, code=code, sort_order=9999)
        return Response({'success': True, 'item': _office_service_type_to_dict(rec)})
    except IntegrityError:
        dup = OfficeServiceType.objects.filter(name=name).first()
        if dup:
            return Response({'success': True, 'item': _office_service_type_to_dict(dup)})
        return Response({'success': False, 'error': 'الخدمة موجودة بالفعل'}, status=status.HTTP_400_BAD_REQUEST)
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def office_service_type_delete(request, name):
    if not _is_admin_user(getattr(request, 'user', None)):
        return Response({'success': False, 'error': 'غير مسموح إلا للأدمن'}, status=status.HTTP_403_FORBIDDEN)
    n = (name or '').strip()
    if not n:
        return Response({'success': False, 'error': 'الاسم مطلوب'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        OfficeServiceType.objects.filter(name=n).delete()
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


# ============ Pharmacy Licenses ============

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def pharmacy_license_types_list(request):
    types = list(PharmacyLicenseType.objects.order_by('sort_order', 'id').values_list('name', flat=True))
    return Response(types)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def pharmacy_license_type_add(request):
    name = request.data.get('name', '').strip()
    if not name:
        return Response({'success': False, 'error': 'الاسم مطلوب'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        PharmacyLicenseType.objects.create(name=name, sort_order=9999)
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def pharmacy_license_type_delete(request, name):
    try:
        PharmacyLicenseType.objects.filter(name=name).delete()
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def pharmacy_license_types_order(request):
    names = request.data.get('order', [])
    if not isinstance(names, list):
        return Response({'success': False, 'error': 'ترتيب غير صالح'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        for i, n in enumerate(names):
            PharmacyLicenseType.objects.filter(name=n).update(sort_order=i)
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


def _license_dashboard_rows(branch):
    from .license_dashboard import is_license_record
    qs = PharmacyLicense.objects.all().order_by('-updated_at')
    if branch and branch in VALID_DATA_BRANCH_SLUGS:
        qs = qs.filter(branch=branch)
    from .license_dashboard import is_cancelled
    return [lic for lic in qs.iterator() if is_license_record(lic.license_type) and not is_cancelled(lic.location_data)]


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def pharmacy_license_dashboard(request):
    from .license_dashboard import DEFAULT_LICENSE_TYPES, is_issued, is_locked, is_license_record, paper_uploaded, papers_for_type, record_has_alerts
    branch = request.query_params.get('branch', '').strip() or None
    rows = _license_dashboard_rows(branch)
    types = {}

    def ensure_type(type_name):
        name = (type_name or '').strip() or 'بدون نوع'
        if name not in types:
            types[name] = {
                'license_type': name,
                'total': 0,
                'active': 0,
                'issued': 0,
                'locked': 0,
                'papers': {key: 0 for key, _label in papers_for_type(name)},
            }
        return types[name]

    configured = list(PharmacyLicenseType.objects.order_by('sort_order', 'id').values_list('name', flat=True))
    for name in [*configured, *DEFAULT_LICENSE_TYPES]:
        if is_license_record(name):
            ensure_type(name)
    total = active = issued = locked = alerts = 0
    for lic in rows:
        if record_has_alerts(lic.license_type, lic.location_data):
            alerts += 1
        total += 1
        issued_flag = is_issued(lic.location_data)
        locked_flag = is_locked(lic.location_data)
        if issued_flag:
            issued += 1
        else:
            active += 1
        if locked_flag:
            locked += 1
        bucket = ensure_type(lic.license_type)
        bucket['total'] += 1
        if issued_flag:
            bucket['issued'] += 1
        else:
            bucket['active'] += 1
        if locked_flag:
            bucket['locked'] += 1
        for key, _label in papers_for_type(bucket['license_type']):
            if paper_uploaded(lic.location_data, key):
                bucket['papers'][key] += 1
    type_list = []
    for bucket in types.values():
        papers = [
            {'key': key, 'label': label, 'uploaded': bucket['papers'].get(key, 0)}
            for key, label in papers_for_type(bucket['license_type'])
        ]
        type_list.append({**bucket, 'papers': papers})
    return Response({
        'total': total,
        'active': active,
        'issued': issued,
        'locked': locked,
        'alerts': alerts,
        'types': type_list,
    })


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def pharmacy_license_dashboard_records(request):
    from .license_dashboard import is_issued, is_locked, paper_uploaded
    branch = request.query_params.get('branch', '').strip() or None
    status_filter = (request.query_params.get('status') or 'all').strip()
    license_type = (request.query_params.get('license_type') or '').strip()
    paper_key = (request.query_params.get('paper_key') or '').strip()
    try:
        limit = min(max(int(request.query_params.get('limit') or 20), 1), 100)
    except ValueError:
        limit = 20
    try:
        offset = max(int(request.query_params.get('offset') or 0), 0)
    except ValueError:
        offset = 0
    matched = []
    for lic in _license_dashboard_rows(branch):
        if license_type and (lic.license_type or '').strip() != license_type:
            continue
        issued_flag = is_issued(lic.location_data)
        locked_flag = is_locked(lic.location_data)
        if status_filter == 'active' and issued_flag:
            continue
        if status_filter == 'issued' and not issued_flag:
            continue
        if status_filter == 'locked' and not locked_flag:
            continue
        if paper_key and not paper_uploaded(lic.location_data, paper_key):
            continue
        matched.append({
            'id': lic.id,
            'client_name': lic.client_name,
            'license_type': lic.license_type,
            'client_mobile': lic.client_mobile,
            'client_national_id': lic.client_national_id,
            'issued': issued_flag,
            'locked': locked_flag,
        })
    total = len(matched)
    return Response({'items': matched[offset:offset + limit], 'total': total, 'limit': limit, 'offset': offset})


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def pharmacy_license_detail(request, pk):
    from .license_dashboard import is_issued, is_locked
    lic = PharmacyLicense.objects.filter(id=pk).first()
    if not lic:
        return Response({'success': False, 'error': 'الترخيص غير موجود'}, status=status.HTTP_404_NOT_FOUND)
    return Response({
        'id': lic.id, 'establishment_id': lic.establishment_id, 'license_type': lic.license_type,
        'client_name': lic.client_name, 'client_address': lic.client_address, 'client_national_id': lic.client_national_id,
        'client_mobile': lic.client_mobile, 'client_email': lic.client_email, 'client_job': lic.client_job, 'client_role': lic.client_role,
        'service_value': float(lic.service_value or 0),
        'service_expenses': float(getattr(lic, 'service_expenses', 0) or 0),
        'net_amount': float(getattr(lic, 'net_amount', 0) or 0),
        'amount_paid': float(lic.amount_paid or 0),
        'proposed_end_date': lic.proposed_end_date, 'location_data': lic.location_data,
        'branch': getattr(lic, 'branch', None),
        'created_at': lic.created_at, 'updated_at': lic.updated_at,
        'issued': is_issued(lic.location_data),
        'locked': is_locked(lic.location_data),
    })


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def pharmacy_license_lock(request, pk):
    from .license_dashboard import LOCK_AT_KEY, LOCK_KEY, parse_location
    lic = PharmacyLicense.objects.filter(id=pk).first()
    if not lic:
        return Response({'success': False, 'error': 'الترخيص غير موجود'}, status=status.HTTP_404_NOT_FOUND)
    locked = bool(request.data.get('locked', True))
    if not locked and not _is_admin_user(request.user):
        return Response({'success': False, 'error': 'فك القفل للمدير فقط'}, status=status.HTTP_403_FORBIDDEN)
    location = parse_location(lic.location_data)
    location[LOCK_KEY] = locked
    location[LOCK_AT_KEY] = timezone.now().date().isoformat() if locked else ''
    lic.location_data = json.dumps(location, ensure_ascii=False)
    lic.updated_at = timezone.now()
    lic.save(update_fields=['location_data', 'updated_at'])
    return Response({'success': True, 'locked': locked})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def pharmacy_license_cancel(request, pk):
    """إلغاء ترخيص وإلغاء كل معاملاته المالية المرتبطة."""
    from .license_dashboard import CANCEL_AT_KEY, CANCEL_KEY, is_cancelled, parse_location
    lic = PharmacyLicense.objects.filter(id=pk).first()
    if not lic:
        return Response({'success': False, 'error': 'الترخيص غير موجود'}, status=status.HTTP_404_NOT_FOUND)
    if is_cancelled(lic.location_data):
        return Response({'success': True, 'cancelled': True})
    try:
        with transaction.atomic():
            location = parse_location(lic.location_data)
            location[CANCEL_KEY] = True
            location[CANCEL_AT_KEY] = timezone.now().date().isoformat()
            lic.location_data = json.dumps(location, ensure_ascii=False)
            lic.amount_paid = 0
            lic.updated_at = timezone.now()
            lic.save(update_fields=['location_data', 'amount_paid', 'updated_at'])
            _cancel_finance_request_cascade('pharmacy_licenses', pk, request.user)
            _cancel_finance_request_cascade('pharmacy_license', pk, request.user)
        return Response({'success': True, 'cancelled': True})
    except Exception as exc:
        return Response({'success': False, 'error': str(exc)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


FILE_REF_ERROR = 'تعذر حفظ المرفقات. أعد فتح الملف ثم احفظ مرة أخرى.'


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def pharmacy_license_list(request):
    search = request.query_params.get('search', '').strip()
    branch = request.query_params.get('branch', '').strip() or None
    license_type = request.query_params.get('license_type', '').strip() or None
    lite = request.query_params.get('lite', '').strip().lower() in ('1', 'true', 'yes')
    licenses_only = request.query_params.get('licenses_only', '').strip().lower() in ('1', 'true', 'yes')
    limit_raw = (request.query_params.get('limit') or '').strip()
    qs = PharmacyLicense.objects.all().order_by('-updated_at')
    qs = qs.exclude(location_data__contains='"license_cancelled": true').exclude(location_data__contains='"license_cancelled":true')
    summary = request.query_params.get('view', '').strip() == 'summary'
    if branch and branch in VALID_DATA_BRANCH_SLUGS:
        qs = qs.filter(branch=branch)
    if license_type:
        qs = qs.filter(license_type=license_type)
    if licenses_only:
        qs = qs.exclude(license_type__in=[
            'نقل ملكية', 'تجديد مدة سريان مخزن', 'استخراج بدل فاقد',
            'رسم هندسي', 'إلغاء ترخيص', 'استشارات قانونية',
        ]).exclude(license_type__startswith='تعديل رسم هندسي')
    if search:
        qs = qs.filter(
            Q(client_name__icontains=search) |
            Q(establishment_id__icontains=search) |
            Q(license_type__icontains=search) |
            Q(client_national_id__icontains=search) |
            Q(client_mobile__icontains=search) |
            Q(client_address__icontains=search) |
            Q(location_data__icontains=search)
        )
    from .license_dashboard import is_cancelled, summarize_location
    paged = bool(limit_raw)
    total = None
    limit = None
    offset = 0
    if paged:
        try:
            limit = min(max(int(limit_raw), 1), 200)
        except ValueError:
            limit = 40
        try:
            offset = max(int(request.query_params.get('offset') or 0), 0)
        except ValueError:
            offset = 0
        total = qs.count()
        qs = qs[offset:offset + limit]
    out = []
    for lic in qs:
        out.append({
            'id': lic.id, 'establishment_id': lic.establishment_id, 'license_type': lic.license_type,
            'client_name': lic.client_name, 'client_address': lic.client_address, 'client_national_id': lic.client_national_id,
            'client_mobile': lic.client_mobile, 'client_email': lic.client_email, 'client_job': lic.client_job, 'client_role': lic.client_role,
            'service_value': float(lic.service_value or 0),
            'service_expenses': float(getattr(lic, 'service_expenses', 0) or 0),
            'net_amount': float(getattr(lic, 'net_amount', 0) or 0),
            'amount_paid': float(lic.amount_paid or 0),
            'proposed_end_date': lic.proposed_end_date, 'location_data': None if lite else (summarize_location(lic.location_data) if summary else lic.location_data),
            'branch': getattr(lic, 'branch', None), 'created_by_user_id': getattr(lic, 'created_by_user_id', None), 'created_by_username': getattr(lic, 'created_by_username', None),
            'created_at': lic.created_at, 'updated_at': lic.updated_at,
            'cancelled': is_cancelled(lic.location_data),
        })
    if paged:
        return Response({'items': out, 'total': total, 'limit': limit, 'offset': offset})
    return Response(out)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def pharmacy_license_by_establishment(request, establishment_id):
    lic = PharmacyLicense.objects.filter(establishment_id=establishment_id).order_by('-created_at').first()
    if not lic:
        return Response(None)
    d = {
        'id': lic.id, 'establishment_id': lic.establishment_id, 'license_type': lic.license_type,
        'client_name': lic.client_name, 'client_address': lic.client_address, 'client_national_id': lic.client_national_id,
        'client_mobile': lic.client_mobile, 'client_email': lic.client_email, 'client_job': lic.client_job, 'client_role': lic.client_role,
        'service_value': float(lic.service_value or 0),
        'service_expenses': float(getattr(lic, 'service_expenses', 0) or 0),
        'net_amount': float(getattr(lic, 'net_amount', 0) or 0),
        'amount_paid': float(lic.amount_paid or 0),
        'proposed_end_date': lic.proposed_end_date, 'location_data': lic.location_data,
        'created_at': lic.created_at, 'updated_at': lic.updated_at,
    }
    return Response(d)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def pharmacy_license_create(request):
    data = dict(request.data)
    data['id'] = data.get('id') or str(uuid.uuid4())
    now = timezone.now()
    data['created_at'] = now
    data['updated_at'] = now
    ctx = _user_context_from_data(data)
    allowed = ['id', 'establishment_id', 'license_type', 'client_name', 'client_address', 'client_national_id', 'client_mobile',
               'client_email', 'client_job', 'client_role', 'service_value', 'service_expenses', 'net_amount', 'amount_paid', 'proposed_end_date', 'location_data', 'created_at', 'updated_at']
    row = {k: data[k] for k in allowed if k in data and data[k] is not None}
    if 'location_data' in row:
        from .license_dashboard import restore_stored_files
        row['location_data'], ok = restore_stored_files(row['location_data'], None)
        if not ok:
            return Response({'success': False, 'error': FILE_REF_ERROR}, status=status.HTTP_400_BAD_REQUEST)
    service_value = _safe_float(row.get('service_value', 0))
    service_expenses = max(0, _safe_float(row.get('service_expenses', 0)))
    row['service_value'] = service_value
    row['service_expenses'] = service_expenses
    if 'net_amount' in row:
        row['net_amount'] = max(0, _safe_float(row.get('net_amount', 0)))
    else:
        row['net_amount'] = max(0, service_value - service_expenses)
    row['branch'] = ctx['branch']
    row['created_by_user_id'] = ctx['created_by_user_id']
    row['created_by_username'] = ctx['created_by_username']
    plc = _pharmacy_license_client_from_record(type('R', (), row)())
    if plc.get('name'):
        row['client_name'] = plc['name']
    if plc.get('phone'):
        row['client_mobile'] = plc['phone']
    if plc.get('national_id'):
        row['client_national_id'] = plc['national_id']
    if plc.get('address'):
        row['client_address'] = plc['address']
    try:
        PharmacyLicense.objects.create(**row)
        rec_new = PharmacyLicense.objects.filter(id=row['id']).first()
        if rec_new:
            _upsert_finance_index_for_record('pharmacy_licenses', rec_new)
        return Response({'success': True, 'id': row['id']}, status=status.HTTP_201_CREATED)
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['PUT', 'PATCH'])
@permission_classes([IsAuthenticated])
def pharmacy_license_update(request, pk):
    from .license_dashboard import reject_if_license_locked
    locked_error = reject_if_license_locked(pk)
    if locked_error:
        return Response({'success': False, 'error': locked_error}, status=status.HTTP_400_BAD_REQUEST)
    data = dict(request.data)
    allowed = ['establishment_id', 'license_type', 'client_name', 'client_address', 'client_national_id', 'client_mobile',
               'client_email', 'client_job', 'client_role', 'service_value', 'service_expenses', 'net_amount', 'amount_paid', 'proposed_end_date', 'location_data']
    updates = {k: data[k] for k in allowed if k in data}
    if 'location_data' in updates:
        from .license_dashboard import restore_stored_files
        stored = PharmacyLicense.objects.filter(id=pk).values_list('location_data', flat=True).first()
        updates['location_data'], ok = restore_stored_files(updates['location_data'], stored)
        if not ok:
            return Response({'success': False, 'error': FILE_REF_ERROR}, status=status.HTTP_400_BAD_REQUEST)
    if 'service_value' in updates:
        updates['service_value'] = _safe_float(updates.get('service_value', 0))
    if 'service_expenses' in updates:
        updates['service_expenses'] = max(0, _safe_float(updates.get('service_expenses', 0)))
    if 'net_amount' in updates:
        updates['net_amount'] = max(0, _safe_float(updates.get('net_amount', 0)))
    if 'service_value' in updates or 'service_expenses' in updates:
        if 'net_amount' not in updates:
            current = PharmacyLicense.objects.filter(id=pk).first()
            cur_service = _safe_float(getattr(current, 'service_value', 0)) if current else 0
            cur_expenses = _safe_float(getattr(current, 'service_expenses', 0)) if current else 0
            sv = updates['service_value'] if 'service_value' in updates else cur_service
            se = updates['service_expenses'] if 'service_expenses' in updates else cur_expenses
            updates['net_amount'] = max(0, _safe_float(sv) - _safe_float(se))
    if not updates:
        return Response({'success': True})
    updates['updated_at'] = timezone.now()
    try:
        current = PharmacyLicense.objects.filter(id=pk).first()
        merged = {k: getattr(current, k, None) for k in allowed} if current else {}
        merged.update(updates)
        if 'location_data' not in updates and current:
            merged['location_data'] = getattr(current, 'location_data', None)
        plc = _pharmacy_license_client_from_record(type('R', (), merged)())
        if plc.get('name'):
            updates['client_name'] = plc['name']
        if plc.get('phone'):
            updates['client_mobile'] = plc['phone']
        if plc.get('national_id'):
            updates['client_national_id'] = plc['national_id']
        if plc.get('address'):
            updates['client_address'] = plc['address']
        PharmacyLicense.objects.filter(id=pk).update(**updates)
        rec_upd = PharmacyLicense.objects.filter(id=pk).first()
        if rec_upd:
            _upsert_finance_index_for_record('pharmacy_licenses', rec_upd)
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def pharmacy_license_permanent_delete(request, pk):
    """
    حذف نهائي لطلب ترخيص: السجل + فهرس الماليات + السدادات والمصروفات المرتبطة.
    كل سداد يُحذف مع حركات الخزنة المرتبطة به كما في حذف السداد من صفحة الماليات.
    """
    if not getattr(request.user, 'is_admin', False):
        return Response({'success': False, 'error': 'غير مصرح — المدير فقط'}, status=status.HTTP_403_FORBIDDEN)
    if not PharmacyLicense.objects.filter(id=pk).exists():
        return Response({'success': False, 'error': 'الترخيص غير موجود'}, status=status.HTTP_404_NOT_FOUND)
    keys = ('pharmacy_licenses', 'pharmacy_license')
    try:
        with transaction.atomic():
            pays = list(FinancePaymentTransaction.objects.filter(request_id=pk, module_key__in=keys).order_by('created_at'))
            for pay in pays:
                _delete_finance_payment_row(pay, request.user)
            FinanceExpenseTransaction.objects.filter(request_id=pk, module_key__in=keys).delete()
            FinanceRequestIndex.objects.filter(request_id=pk, module_key__in=keys).delete()
            PendingTreasuryRequest.objects.filter(linked_request_id=pk, linked_module_key__in=keys).delete()
            PharmacyLicense.objects.filter(id=pk).delete()
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


# ============ Alerts (التنبيهات) ============

def _parse_date_safe(s):
    """Parse date string (YYYY-MM-DD or DD/MM/YYYY) to date object or None."""
    if not s or not isinstance(s, str):
        return None
    s = s.strip()
    for fmt in ('%Y-%m-%d', '%d/%m/%Y', '%d-%m-%Y'):
        try:
            return datetime.strptime(s, fmt).date()
        except ValueError:
            continue
    return None


def _json_get(obj, *keys):
    """Get nested value from dict/JSON. obj can be str or dict."""
    if obj is None:
        return None
    if isinstance(obj, str):
        try:
            obj = json.loads(obj) if obj.strip() else {}
        except Exception:
            return None
    if not isinstance(obj, dict):
        return None
    for k in keys:
        obj = obj.get(k) if isinstance(obj, dict) else None
        if obj is None:
            return None
    return obj


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def alerts_due(request):
    """Return due items (proposed_end_date / proposed_service_date) within days_ahead, excluding dismissed."""
    days_ahead = int(request.query_params.get('days', 90))
    branch = request.query_params.get('branch', '').strip() or None
    today = timezone.now().date()
    end_date = today + timedelta(days=days_ahead)
    out = {
        'pharmacy_licenses': [],
        'marketing_orders': [],
        'marketing_offers': [],
        'pharmacists': [],
        'facilities': [],
        'certificates': [],
        'legal_consultations': [],
        'manager_registration_pharmacy': [],
    }
    dismissed = set()
    try:
        with connection.cursor() as cursor:
            cursor.execute('SELECT module_key, record_id FROM alerts_dismissed')
            dismissed = {(r[0], r[1]) for r in cursor.fetchall()}
    except Exception:
        pass

    try:
        def _branch_filter(qs):
            if branch and branch in VALID_DATA_BRANCH_SLUGS:
                return qs.filter(branch=branch)
            return qs

        # 1. Pharmacy Licenses
        issue_fulfillment_keys = {
            'صيدلية عامة': [
                'fulfillment_electricity',
                'fulfillment_water',
                'fulfillment_possession_document',
                'fulfillment_district_reply',
                'fulfillment_central_certificates',
                'fulfillment_sub_syndicate_approval',
                'fulfillment_general_syndicate_registration',
                'fulfillment_engineering_drawing',
            ],
            'محل خزن تابع صيدلية': [
                'fulfillment_electricity',
                'fulfillment_possession_document',
                'fulfillment_district_reply',
                'fulfillment_engineering_drawing',
            ],
        }
        issue_prefix_by_type = {
            'صيدلية خاصة بمستشفى': 'pharmacy_in_hospital_fulfillment_',
            'مخازن': 'warehouse_fulfillment_',
            'ملحق تابع مخزن ادوية': 'warehouse_fulfillment_',
            'مستشفى': 'hospital_fulfillment_',
            'عيادة خاصة': 'clinic_fulfillment_',
            'عيادة تخصصية': 'specialist_clinic_fulfillment_',
            'مركز طبي متخصص': 'specialist_clinic_fulfillment_',
        }
        from .license_dashboard import is_cancelled
        for lic in _branch_filter(PharmacyLicense.objects.all()):
            if ('pharmacy_licenses', lic.id) in dismissed:
                continue
            if is_cancelled(lic.location_data):
                continue
            d = _parse_date_safe(lic.proposed_end_date)
            if not d or d < today or d > end_date:
                continue
            out['pharmacy_licenses'].append({
                'id': lic.id, 'establishment_id': lic.establishment_id, 'license_type': lic.license_type,
                'client_name': lic.client_name or '', 'client_address': lic.client_address or '',
                'client_national_id': lic.client_national_id or '', 'client_mobile': lic.client_mobile or '',
                'client_email': lic.client_email or '', 'client_job': lic.client_job or '',
                'client_role': lic.client_role or '', 'service_value': float(lic.service_value or 0),
                'amount_paid': float(lic.amount_paid or 0), 'proposed_end_date': lic.proposed_end_date,
                'location_data': lic.location_data, 'branch': getattr(lic, 'branch', None),
                'created_at': lic.created_at, 'updated_at': lic.updated_at,
            })

            # تنبيه صدور الرخصة: بعد أسبوع من اكتمال استيفاء أنواع التراخيص المحددة
            try:
                ld = json.loads(lic.location_data) if lic.location_data else {}
            except Exception:
                ld = {}
            is_complete = False
            keys = issue_fulfillment_keys.get(lic.license_type or '')
            if keys and isinstance(ld, dict):
                is_complete = all(bool(ld.get(k)) and bool(str(ld.get(f'{k}_image') or '').strip()) for k in keys)
            else:
                prefix = issue_prefix_by_type.get(lic.license_type or '')
                if prefix and isinstance(ld, dict):
                    bool_keys = [k for k, v in ld.items() if k.startswith(prefix) and isinstance(v, bool)]
                    if bool_keys:
                        is_complete = all(
                            bool(ld.get(k)) and (
                                bool(str(ld.get(f'{k}_image') or '').strip()) or
                                (isinstance(ld.get(f'{k}_images'), list) and len(ld.get(f'{k}_images')) > 0)
                            )
                            for k in bool_keys
                        )

            started_at = _parse_date_safe(ld.get('license_issue_followup_started_at'))
            issued_done = bool(ld.get('license_issued_done'))
            if is_complete and started_at and not issued_done:
                due_issue_date = started_at + timedelta(days=7)
                if today <= due_issue_date <= end_date:
                    out['pharmacy_licenses'].append({
                        'id': f'{lic.id}__license_issue',
                        'record_id': lic.id,
                        'alert_kind': 'license_issue',
                        'establishment_id': lic.establishment_id,
                        'license_type': lic.license_type,
                        'client_name': lic.client_name or '',
                        'client_address': lic.client_address or '',
                        'client_national_id': lic.client_national_id or '',
                        'client_mobile': lic.client_mobile or '',
                        'client_email': lic.client_email or '',
                        'client_job': lic.client_job or '',
                        'client_role': lic.client_role or '',
                        'service_value': float(lic.service_value or 0),
                        'amount_paid': float(lic.amount_paid or 0),
                        'proposed_end_date': due_issue_date.isoformat(),
                        'location_data': lic.location_data,
                        'branch': getattr(lic, 'branch', None),
                        'created_at': lic.created_at,
                        'updated_at': lic.updated_at,
                        'sub_label': 'تنبيه صدور الرخصة',
                    })
        out['pharmacy_licenses'].sort(key=lambda x: x['proposed_end_date'] or '')

        # 2. Marketing Orders
        for rec in _branch_filter(MarketingOrder.objects.all()):
            if ('marketing_orders', rec.id) in dismissed:
                continue
            dt = _json_get(rec.client_data, 'proposed_end_date')
            d = _parse_date_safe(dt)
            if not d or d < today or d > end_date:
                continue
            cd = _json_get(rec.client_data) or {}
            out['marketing_orders'].append({
                'id': rec.id, 'order_type': rec.order_type, 'client_data': rec.client_data,
                'establishment_data': rec.establishment_data, 'order_data': rec.order_data,
                'client_name': cd.get('client_name') or '', 'proposed_end_date': dt,
                'branch': getattr(rec, 'branch', None),
            })
        out['marketing_orders'].sort(key=lambda x: x['proposed_end_date'] or '')

        # 3. Marketing Offers (pharmacy_marketing, preliminary_inspection, licensed_warehouse, place_warehouse)
        for model, module_key, label in [
            (PharmacyMarketingSale, 'pharmacy_marketing_sale', 'تسويق صيدلية'),
            (PreliminaryInspectionSale, 'preliminary_inspection_sale', 'معاينة أولية'),
            (LicensedWarehouseMarketing, 'licensed_warehouse_marketing', 'تسويق مخزن مرخص'),
            (PlaceWarehouseMarketing, 'place_warehouse_marketing', 'مكان يصلح مخزن'),
            (ClinicMedicalCenterMarketing, 'clinic_medical_center_marketing', 'تسويق عيادة / مركز طبي'),
        ]:
            for rec in _branch_filter(model.objects.all()):
                if (module_key, rec.id) in dismissed:
                    continue
                dt = _json_get(rec.client_data, 'proposed_service_date')
                d = _parse_date_safe(dt)
                if not d or d < today or d > end_date:
                    continue
                cd = _json_get(rec.client_data) or {}
                out['marketing_offers'].append({
                    'id': rec.id, 'module_key': module_key, 'sub_label': label,
                    'client_data': rec.client_data, 'client_name': cd.get('client_name') or '',
                    'proposed_end_date': dt, 'branch': getattr(rec, 'branch', None),
                })
        out['marketing_offers'].sort(key=lambda x: x['proposed_end_date'] or '')

        # 4. Pharmacists (engineering_drawing_request has proposed_service_date; pharmacist_registration - try request_data)
        for rec in _branch_filter(EngineeringDrawingRequest.objects.all()):
            if ('engineering_drawing_request', rec.id) in dismissed:
                continue
            dt = _json_get(rec.client_data, 'proposed_service_date')
            d = _parse_date_safe(dt)
            if not d or d < today or d > end_date:
                continue
            cd = _json_get(rec.client_data) or {}
            out['pharmacists'].append({
                'id': rec.id, 'module_key': 'engineering_drawing_request', 'sub_label': 'رسم هندسي',
                'client_data': rec.client_data, 'store_data': rec.store_data, 'owner_data': rec.owner_data,
                'client_name': cd.get('client_name') or '', 'proposed_end_date': dt,
                'branch': getattr(rec, 'branch', None),
            })
        for rec in _branch_filter(PharmacistRegistration.objects.all()):
            if ('pharmacist_registration', rec.id) in dismissed:
                continue
            dt = _json_get(rec.request_data, 'proposed_service_date') or _json_get(rec.pharmacist_data, 'proposed_service_date')
            d = _parse_date_safe(dt)
            if not d or d < today or d > end_date:
                continue
            pd = _json_get(rec.pharmacist_data) or {}
            out['pharmacists'].append({
                'id': rec.id, 'module_key': 'pharmacist_registration', 'sub_label': 'تسجيل صيدلي',
                'pharmacist_data': rec.pharmacist_data, 'request_data': rec.request_data,
                'client_name': pd.get('name') or pd.get('pharmacist_name') or '',
                'proposed_end_date': dt, 'branch': getattr(rec, 'branch', None),
            })
        out['pharmacists'].sort(key=lambda x: x['proposed_end_date'] or '')

        # 5. Facilities (facility_search_request - store_data.required_registration_date)
        for rec in _branch_filter(FacilitySearchRequest.objects.all()):
            if ('facility_search_request', rec.id) in dismissed:
                continue
            dt = _json_get(rec.client_data, 'required_registration_date') or _json_get(rec.store_data, 'required_registration_date') or _json_get(rec.store_data, 'last_opening_date')
            d = _parse_date_safe(dt)
            if not d or d < today or d > end_date:
                continue
            cd = _json_get(rec.client_data) or {}
            sd = _json_get(rec.store_data) or {}
            out['facilities'].append({
                'id': rec.id, 'module_key': 'facility_search_request', 'search_type': rec.search_type,
                'client_data': rec.client_data, 'store_data': rec.store_data, 'holder_data': rec.holder_data,
                'client_name': cd.get('client_name') or sd.get('owner_name') or sd.get('establishment_name') or '',
                'proposed_end_date': dt, 'branch': getattr(rec, 'branch', None),
            })
        out['facilities'].sort(key=lambda x: x['proposed_end_date'] or '')

        # 6. Certificates (client_data.proposed_end_date)
        for rec in _branch_filter(Certificate.objects.all()):
            if ('certificates', rec.id) in dismissed:
                continue
            dt = _json_get(rec.client_data, 'proposed_end_date') or _json_get(rec.form_data, 'proposed_end_date')
            d = _parse_date_safe(dt)
            if not d or d < today or d > end_date:
                continue
            cd = _json_get(rec.client_data) or {}
            out['certificates'].append({
                'id': rec.id, 'module_key': 'certificates', 'certificate_type': rec.certificate_type,
                'client_data': rec.client_data, 'establishment_data': rec.establishment_data, 'form_data': rec.form_data,
                'client_name': cd.get('client_name') or '', 'proposed_end_date': dt,
                'branch': getattr(rec, 'branch', None),
            })
        out['certificates'].sort(key=lambda x: x['proposed_end_date'] or '')

        # 7. Legal Consultations (client_data.proposed_end_date)
        for rec in _branch_filter(LegalConsultation.objects.all()):
            if ('legal_consultations', rec.id) in dismissed:
                continue
            dt = _json_get(rec.client_data, 'proposed_end_date') or _json_get(rec.form_data, 'proposed_end_date')
            d = _parse_date_safe(dt)
            if not d or d < today or d > end_date:
                continue
            cd = _json_get(rec.client_data) or {}
            out['legal_consultations'].append({
                'id': rec.id, 'module_key': 'legal_consultations', 'consultation_type': rec.consultation_type,
                'client_data': rec.client_data, 'establishment_data': rec.establishment_data, 'form_data': rec.form_data,
                'client_name': cd.get('client_name') or '', 'proposed_end_date': dt,
                'branch': getattr(rec, 'branch', None),
            })
        out['legal_consultations'].sort(key=lambda x: x['proposed_end_date'] or '')

        # 8. تسجيل مدير: يظهر من تاريخ إنشاء السجل حتى نهاية يوم «التاريخ المطلوب للمدير» (شامل)
        for rec in _branch_filter(ManagerRegistrationPharmacy.objects.all()):
            if ('manager_registration_pharmacy', rec.id) in dismissed:
                continue
            d_need = _parse_date_safe(rec.manager_needed_date)
            if not d_need:
                continue
            c_at = getattr(rec, 'created_at', None)
            if c_at is not None and hasattr(c_at, 'date'):
                c_date = c_at.date()
            elif isinstance(c_at, str) and c_at.strip():
                c_date = _parse_date_safe(c_at[:10]) or today
            else:
                c_date = today
            if today < c_date or today > d_need:
                continue
            try:
                fd = json.loads(rec.form_data) if rec.form_data else {}
            except Exception:
                fd = {}
            reg_type = (fd.get('registration_type') or '').strip()
            if reg_type == 'pharmacist':
                sub_label = 'تسجيل مدير — مدير'
            elif reg_type == 'owner':
                sub_label = 'تسجيل مدير — صاحب'
            else:
                sub_label = 'تسجيل مدير — صيدليات'
            display_name = (
                fd.get('owner_name') or fd.get('pharmacist_name') or fd.get('pharmacy_name') or ''
            )
            created_iso = None
            if c_at is not None and hasattr(c_at, 'isoformat'):
                try:
                    created_iso = c_at.isoformat()
                except Exception:
                    created_iso = str(c_at)[:19]
            elif isinstance(c_at, str):
                created_iso = c_at
            out['manager_registration_pharmacy'].append({
                'id': rec.id,
                'module_key': 'manager_registration_pharmacy',
                'sub_label': sub_label,
                'form_data': rec.form_data,
                'client_name': display_name,
                'proposed_end_date': rec.manager_needed_date,
                'created_at': created_iso,
                'branch': getattr(rec, 'branch', None),
            })
        out['manager_registration_pharmacy'].sort(key=lambda x: x['proposed_end_date'] or '')

        return Response(out)
    except Exception:
        return Response(out)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def alerts_dismiss(request):
    """Mark an alert as done (dismissed)."""
    module_key = (request.data.get('module_key') or '').strip()
    record_id = (request.data.get('record_id') or '').strip()
    if not module_key or not record_id:
        return Response({'success': False, 'error': 'module_key and record_id required'}, status=status.HTTP_400_BAD_REQUEST)
    allowed = {
        'pharmacy_licenses', 'marketing_orders', 'pharmacy_marketing_sale', 'preliminary_inspection_sale',
        'licensed_warehouse_marketing', 'place_warehouse_marketing', 'clinic_medical_center_marketing',
        'engineering_drawing_request', 'pharmacist_registration', 'facility_search_request',
        'certificates', 'legal_consultations', 'manager_registration_pharmacy',
    }
    if module_key not in allowed:
        return Response({'success': False, 'error': f'Invalid module_key: {module_key}'}, status=status.HTTP_400_BAD_REQUEST)
    now = timezone.now()
    with connection.cursor() as cursor:
        try:
            if connection.vendor == 'sqlite':
                cursor.execute(
                    'INSERT OR IGNORE INTO alerts_dismissed (module_key, record_id, dismissed_at) VALUES (?, ?, ?)',
                    [module_key, record_id, now]
                )
            else:
                cursor.execute(
                    'INSERT INTO alerts_dismissed (module_key, record_id, dismissed_at) VALUES (%s, %s, %s) ON CONFLICT (module_key, record_id) DO NOTHING',
                    [module_key, record_id, now]
                )
        except Exception as e:
            return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    return Response({'success': True})


# ============ Manager Registration Pharmacy (تسجيل مدير للصيدليات) ============

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def manager_registration_pharmacy_list(request):
    branch = request.query_params.get('branch', '').strip() or None
    qs = ManagerRegistrationPharmacy.objects.all().order_by('-created_at')
    if branch and branch in VALID_DATA_BRANCH_SLUGS:
        qs = qs.filter(branch=branch)
    out = []
    for rec in qs:
        try:
            fd = json.loads(rec.form_data) if rec.form_data else {}
        except Exception:
            fd = {}
        out.append({
            'id': rec.id, 'form_data': fd, 'manager_needed_date': rec.manager_needed_date,
            'branch': getattr(rec, 'branch', None), 'created_at': rec.created_at, 'updated_at': rec.updated_at,
        })
    return Response(out)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def manager_registration_pharmacy_create(request):
    data = dict(request.data)
    data['id'] = data.get('id') or str(uuid.uuid4())
    now = timezone.now()
    ctx = _user_context_from_data(data)
    form_data = data.get('form_data')
    if isinstance(form_data, dict):
        form_data = json.dumps(form_data, ensure_ascii=False)
    manager_needed_date = (data.get('manager_needed_date') or '').strip() or None
    row = {
        'id': data['id'],
        'form_data': form_data or '{}',
        'manager_needed_date': manager_needed_date,
        'branch': ctx['branch'],
        'created_by_user_id': ctx['created_by_user_id'],
        'created_by_username': ctx['created_by_username'],
        'created_at': now,
        'updated_at': now,
    }
    try:
        ManagerRegistrationPharmacy.objects.create(**row)
        return Response({'success': True, 'id': row['id']}, status=status.HTTP_201_CREATED)
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['PUT', 'PATCH', 'DELETE'])
@permission_classes([IsAuthenticated])
def manager_registration_pharmacy_update(request, pk):
    """تحديث أو حذف طلب في جدول تسجيل المدير (صيدليات / صاحب / صيدلي حسب form_data)."""
    rec = ManagerRegistrationPharmacy.objects.filter(id=pk).first()
    if not rec:
        return Response({'success': False, 'error': 'الطلب غير موجود'}, status=status.HTTP_404_NOT_FOUND)
    if request.method == 'DELETE':
        try:
            rec.delete()
            return Response({'success': True})
        except Exception as e:
            return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    data = dict(request.data)
    form_data = data.get('form_data')
    if isinstance(form_data, dict):
        form_data = json.dumps(form_data, ensure_ascii=False)
    elif form_data is None:
        form_data = rec.form_data or '{}'
    else:
        form_data = str(form_data)
    manager_needed_date = (data.get('manager_needed_date') or '').strip() or None
    try:
        ManagerRegistrationPharmacy.objects.filter(id=pk).update(
            form_data=form_data,
            manager_needed_date=manager_needed_date,
            updated_at=timezone.now(),
        )
        return Response({'success': True, 'id': pk})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


# ============ Marketing Orders ============

def _mo_to_dict(rec):
    d = {
        'id': rec.id,
        'order_type': rec.order_type,
        'price': float(rec.price or 0),
        'service_expenses': float(getattr(rec, 'service_expenses', 0) or 0),
        'net_amount': float(getattr(rec, 'net_amount', 0) or 0),
        'paid_amount': float(rec.paid_amount or 0),
        'created_at': rec.created_at,
        'updated_at': rec.updated_at,
    }
    for key in ['client_data', 'establishment_data', 'order_data']:
        val = getattr(rec, key, None)
        if isinstance(val, str) and val:
            try:
                d[key] = json.loads(val)
            except Exception:
                d[key] = {}
        else:
            d[key] = val if val else {}
    return d


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def marketing_orders_list(request):
    search = request.query_params.get('search', '').strip()
    branch = request.query_params.get('branch', '').strip() or None
    qs = MarketingOrder.objects.all().order_by('-updated_at')
    if branch and branch in VALID_DATA_BRANCH_SLUGS:
        qs = qs.filter(branch=branch)
    if search:
        search_escaped = _search_escape_ascii(search)
        q = Q(client_data__icontains=search) | Q(establishment_data__icontains=search) | Q(order_data__icontains=search)
        if search_escaped and search_escaped != search:
            q |= Q(client_data__icontains=search_escaped) | Q(establishment_data__icontains=search_escaped) | Q(order_data__icontains=search_escaped)
        qs = qs.filter(q)
    return Response([_mo_to_dict(r) for r in qs])


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def marketing_orders_create(request):
    data = dict(request.data)
    data['id'] = data.get('id') or str(uuid.uuid4())
    now = timezone.now()
    data['created_at'] = now
    data['updated_at'] = now
    ctx = _user_context_from_data(data)
    client_data = data.get('client_data') or {}
    establishment_data = data.get('establishment_data') or {}
    order_data = data.get('order_data') or {}
    price_gross = _safe_float(data.get('price', 0))
    service_expenses = max(0, _safe_float(data.get('service_expenses', 0)))
    net_amt = max(0, price_gross - service_expenses)
    row = {
        'id': data['id'],
        'order_type': data.get('order_type', ''),
        'client_data': json.dumps(client_data, ensure_ascii=False) if isinstance(client_data, dict) else json.dumps({}, ensure_ascii=False),
        'establishment_data': json.dumps(establishment_data, ensure_ascii=False) if isinstance(establishment_data, dict) else json.dumps({}, ensure_ascii=False),
        'order_data': json.dumps(order_data, ensure_ascii=False) if isinstance(order_data, dict) else json.dumps({}, ensure_ascii=False),
        'price': price_gross,
        'service_expenses': service_expenses,
        'net_amount': net_amt,
        'paid_amount': _safe_float(data.get('paid_amount', 0)),
        'branch': ctx['branch'],
        'created_by_user_id': ctx['created_by_user_id'],
        'created_by_username': ctx['created_by_username'],
        'created_at': now,
        'updated_at': now,
    }
    try:
        MarketingOrder.objects.create(**row)
        return Response({'success': True, 'id': row['id']}, status=status.HTTP_201_CREATED)
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['GET', 'PUT', 'PATCH'])
@permission_classes([IsAuthenticated])
def marketing_orders_detail(request, pk):
    if request.method == 'GET':
        try:
            rec = MarketingOrder.objects.get(id=pk)
            return Response(_mo_to_dict(rec))
        except MarketingOrder.DoesNotExist:
            return Response(None)
    # PUT, PATCH
    data = dict(request.data)
    updates = {}
    if 'order_type' in data:
        updates['order_type'] = data['order_type']
    if 'client_data' in data:
        cd = data['client_data']
        updates['client_data'] = json.dumps(cd, ensure_ascii=False) if isinstance(cd, dict) else json.dumps({}, ensure_ascii=False)
    if 'establishment_data' in data:
        ed = data['establishment_data']
        updates['establishment_data'] = json.dumps(ed, ensure_ascii=False) if isinstance(ed, dict) else json.dumps({}, ensure_ascii=False)
    if 'order_data' in data:
        od = data['order_data']
        updates['order_data'] = json.dumps(od, ensure_ascii=False) if isinstance(od, dict) else json.dumps({}, ensure_ascii=False)
    if 'price' in data:
        updates['price'] = _safe_float(data.get('price', 0))
    if 'service_expenses' in data:
        updates['service_expenses'] = max(0, _safe_float(data.get('service_expenses', 0)))
    if 'paid_amount' in data:
        updates['paid_amount'] = _safe_float(data.get('paid_amount', 0))
    if not updates:
        return Response({'success': True})
    updates['updated_at'] = timezone.now()
    try:
        if 'price' in updates or 'service_expenses' in updates:
            rec_cur = MarketingOrder.objects.filter(id=pk).first()
            if rec_cur:
                gross = _safe_float(updates.get('price', rec_cur.price))
                exp = max(0, _safe_float(updates.get('service_expenses', getattr(rec_cur, 'service_expenses', 0) or 0)))
                if 'service_expenses' in updates and 'price' not in updates:
                    gross = _safe_float(rec_cur.price)
                if 'price' in updates and 'service_expenses' not in updates:
                    exp = max(0, _safe_float(getattr(rec_cur, 'service_expenses', 0) or 0))
                updates['net_amount'] = max(0, gross - exp)
        MarketingOrder.objects.filter(id=pk).update(**updates)
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


# ============ Certificates ============

def _cert_to_dict(rec):
    d = {'id': rec.id, 'certificate_type': getattr(rec, 'certificate_type', None), 'price': _safe_float(getattr(rec, 'price', 0)), 'paid_amount': _safe_float(getattr(rec, 'paid_amount', 0)), 'created_at': rec.created_at, 'updated_at': rec.updated_at}
    for key in ['client_data', 'establishment_data', 'form_data']:
        val = getattr(rec, key, None)
        if isinstance(val, str) and val:
            try:
                d[key] = json.loads(val)
            except Exception:
                d[key] = {}
        else:
            d[key] = val if val else {}
    return d


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def certificates_list(request):
    search = request.query_params.get('search', '').strip()
    branch = request.query_params.get('branch', '').strip() or None
    qs = Certificate.objects.all().order_by('-updated_at')
    if branch and branch in VALID_DATA_BRANCH_SLUGS:
        qs = qs.filter(branch=branch)
    if search:
        qs = qs.filter(Q(client_data__icontains=search) | Q(establishment_data__icontains=search) | Q(form_data__icontains=search) | Q(certificate_type__icontains=search))
    return Response([_cert_to_dict(r) for r in qs])


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def certificates_create(request):
    data = dict(request.data)
    data['id'] = data.get('id') or str(uuid.uuid4())
    now = timezone.now()
    data['created_at'] = now
    data['updated_at'] = now
    ctx = _user_context_from_data(data)
    client_data = data.get('client_data') or {}
    establishment_data = data.get('establishment_data') or {}
    form_data = data.get('form_data') or {}
    row = {
        'id': data['id'],
        'certificate_type': (data.get('certificate_type') or '').strip(),
        'client_data': json.dumps(client_data, ensure_ascii=False) if isinstance(client_data, dict) else json.dumps({}, ensure_ascii=False),
        'establishment_data': json.dumps(establishment_data, ensure_ascii=False) if isinstance(establishment_data, dict) else json.dumps({}, ensure_ascii=False),
        'form_data': json.dumps(form_data, ensure_ascii=False) if isinstance(form_data, dict) else json.dumps({}, ensure_ascii=False),
        'price': _safe_float(data.get('price', 0)),
        'paid_amount': _safe_float(data.get('paid_amount', 0)),
        'branch': ctx['branch'],
        'created_by_user_id': ctx['created_by_user_id'],
        'created_by_username': ctx['created_by_username'],
        'created_at': now,
        'updated_at': now,
    }
    try:
        Certificate.objects.create(**row)
        return Response({'success': True, 'id': row['id']}, status=status.HTTP_201_CREATED)
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['GET', 'PUT', 'PATCH'])
@permission_classes([IsAuthenticated])
def certificate_detail(request, pk):
    if request.method == 'GET':
        try:
            rec = Certificate.objects.get(id=pk)
            return Response(_cert_to_dict(rec))
        except Certificate.DoesNotExist:
            return Response(None)
    data = dict(request.data)
    updates = {}
    if 'certificate_type' in data:
        updates['certificate_type'] = (data.get('certificate_type') or '').strip()
    for key in ['client_data', 'establishment_data', 'form_data']:
        if key in data:
            val = data[key]
            updates[key] = json.dumps(val, ensure_ascii=False) if isinstance(val, dict) else json.dumps({}, ensure_ascii=False)
    if 'price' in data:
        updates['price'] = _safe_float(data.get('price', 0))
    if 'paid_amount' in data:
        updates['paid_amount'] = _safe_float(data.get('paid_amount', 0))
    if not updates:
        return Response({'success': True})
    updates['updated_at'] = timezone.now()
    try:
        Certificate.objects.filter(id=pk).update(**updates)
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


# ============ Legal Consultations ============

def _legal_to_dict(rec):
    d = {
        'id': rec.id,
        'consultation_type': getattr(rec, 'consultation_type', None),
        'price': _safe_float(getattr(rec, 'price', 0)),
        'service_expenses': _safe_float(getattr(rec, 'service_expenses', 0)),
        'net_amount': _safe_float(getattr(rec, 'net_amount', 0)),
        'paid_amount': _safe_float(getattr(rec, 'paid_amount', 0)),
        'created_at': rec.created_at,
        'updated_at': rec.updated_at,
    }
    for key in ['client_data', 'establishment_data', 'form_data']:
        val = getattr(rec, key, None)
        if isinstance(val, str) and val:
            try:
                d[key] = json.loads(val)
            except Exception:
                d[key] = {}
        else:
            d[key] = val if val else {}
    return d


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def legal_consultations_list(request):
    search = request.query_params.get('search', '').strip()
    branch = request.query_params.get('branch', '').strip() or None
    qs = LegalConsultation.objects.all().order_by('-updated_at')
    if branch and branch in VALID_DATA_BRANCH_SLUGS:
        qs = qs.filter(branch=branch)
    if search:
        qs = qs.filter(Q(client_data__icontains=search) | Q(establishment_data__icontains=search) | Q(form_data__icontains=search) | Q(consultation_type__icontains=search))
    return Response([_legal_to_dict(r) for r in qs])


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def legal_consultations_create(request):
    data = dict(request.data)
    data['id'] = data.get('id') or str(uuid.uuid4())
    now = timezone.now()
    data['created_at'] = now
    data['updated_at'] = now
    ctx = _user_context_from_data(data)
    client_data = data.get('client_data') or {}
    establishment_data = data.get('establishment_data') or {}
    form_data = data.get('form_data') or {}
    price_val = _safe_float(data.get('price', 0))
    service_expenses = max(0, _safe_float(data.get('service_expenses', 0)))
    net_amount = data.get('net_amount')
    net_val = max(0, _safe_float(net_amount if net_amount is not None else (price_val - service_expenses)))
    row = {
        'id': data['id'],
        'consultation_type': (data.get('consultation_type') or '').strip(),
        'client_data': json.dumps(client_data, ensure_ascii=False) if isinstance(client_data, dict) else json.dumps({}, ensure_ascii=False),
        'establishment_data': json.dumps(establishment_data, ensure_ascii=False) if isinstance(establishment_data, dict) else json.dumps({}, ensure_ascii=False),
        'form_data': json.dumps(form_data, ensure_ascii=False) if isinstance(form_data, dict) else json.dumps({}, ensure_ascii=False),
        'price': price_val,
        'service_expenses': service_expenses,
        'net_amount': net_val,
        'paid_amount': _safe_float(data.get('paid_amount', 0)),
        'branch': ctx['branch'],
        'created_by_user_id': ctx['created_by_user_id'],
        'created_by_username': ctx['created_by_username'],
        'created_at': now,
        'updated_at': now,
    }
    try:
        LegalConsultation.objects.create(**row)
        return Response({'success': True, 'id': row['id']}, status=status.HTTP_201_CREATED)
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['GET', 'PUT', 'PATCH'])
@permission_classes([IsAuthenticated])
def legal_consultation_detail(request, pk):
    if request.method == 'GET':
        try:
            rec = LegalConsultation.objects.get(id=pk)
            return Response(_legal_to_dict(rec))
        except LegalConsultation.DoesNotExist:
            return Response(None)
    data = dict(request.data)
    updates = {}
    if 'consultation_type' in data:
        updates['consultation_type'] = (data.get('consultation_type') or '').strip()
    for key in ['client_data', 'establishment_data', 'form_data']:
        if key in data:
            val = data[key]
            updates[key] = json.dumps(val, ensure_ascii=False) if isinstance(val, dict) else json.dumps({}, ensure_ascii=False)
    if 'price' in data:
        updates['price'] = _safe_float(data.get('price', 0))
    if 'service_expenses' in data:
        updates['service_expenses'] = max(0, _safe_float(data.get('service_expenses', 0)))
    if 'net_amount' in data:
        updates['net_amount'] = max(0, _safe_float(data.get('net_amount', 0)))
    if ('price' in updates or 'service_expenses' in updates) and 'net_amount' not in updates:
        current = LegalConsultation.objects.filter(id=pk).first()
        cur_price = _safe_float(getattr(current, 'price', 0)) if current else 0
        cur_exp = _safe_float(getattr(current, 'service_expenses', 0)) if current else 0
        p = updates['price'] if 'price' in updates else cur_price
        e = updates['service_expenses'] if 'service_expenses' in updates else cur_exp
        updates['net_amount'] = max(0, _safe_float(p) - _safe_float(e))
    if 'paid_amount' in data:
        updates['paid_amount'] = _safe_float(data.get('paid_amount', 0))
    if not updates:
        return Response({'success': True})
    updates['updated_at'] = timezone.now()
    try:
        LegalConsultation.objects.filter(id=pk).update(**updates)
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


# ============ Pharmacy Marketing Sale ============

def _pms_to_dict(rec):
    d = {'id': rec.id, 'customer_id': rec.customer_id, 'establishment_id': rec.establishment_id, 'price': _safe_float(getattr(rec, 'price', 0)), 'paid_amount': _safe_float(getattr(rec, 'paid_amount', 0)), 'created_at': rec.created_at, 'updated_at': rec.updated_at}
    for key in ['client_data', 'establishment_data', 'marketing_data', 'media_json']:
        val = getattr(rec, key, None)
        if isinstance(val, str) and val:
            try:
                d[key] = json.loads(val)
            except Exception:
                d[key] = {}
        else:
            d[key] = val if val else {}
    return d


def _search_escape_ascii(s):
    """Return ASCII-escaped form for Unicode (matches json.dumps with ensure_ascii=True)."""
    if not s:
        return ''
    return ''.join(c if ord(c) < 128 else '\\u%04x' % ord(c) for c in s)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def pharmacy_marketing_sale_list(request):
    search = request.query_params.get('search', '').strip()
    branch = request.query_params.get('branch', '').strip() or None
    qs = PharmacyMarketingSale.objects.all().order_by('-updated_at')
    if branch and branch in VALID_DATA_BRANCH_SLUGS:
        qs = qs.filter(branch=branch)
    if search:
        # Match both raw UTF-8 and ASCII-escaped (legacy) encoding
        search_escaped = _search_escape_ascii(search)
        q = Q(client_data__icontains=search) | Q(establishment_data__icontains=search)
        if search_escaped and search_escaped != search:
            q |= Q(client_data__icontains=search_escaped) | Q(establishment_data__icontains=search_escaped)
        qs = qs.filter(q)
    return Response([_pms_to_dict(r) for r in qs])


@api_view(['GET', 'PUT', 'PATCH'])
@permission_classes([IsAuthenticated])
def pharmacy_marketing_sale_detail(request, pk):
    if request.method == 'GET':
        try:
            rec = PharmacyMarketingSale.objects.get(id=pk)
            return Response(_pms_to_dict(rec))
        except PharmacyMarketingSale.DoesNotExist:
            return Response(None)
    # PUT, PATCH
    data = dict(request.data)
    updates = {}
    if 'customer_id' in data:
        updates['customer_id'] = data['customer_id']
    if 'establishment_id' in data:
        updates['establishment_id'] = data['establishment_id']
    if 'client_data' in data:
        cd = data['client_data']
        updates['client_data'] = json.dumps(cd, ensure_ascii=False) if isinstance(cd, dict) else json.dumps({}, ensure_ascii=False)
    if 'establishment_data' in data:
        ed = data['establishment_data']
        updates['establishment_data'] = json.dumps(ed, ensure_ascii=False) if isinstance(ed, dict) else json.dumps({}, ensure_ascii=False)
    if 'marketing_data' in data:
        md = data['marketing_data']
        updates['marketing_data'] = json.dumps(md, ensure_ascii=False) if isinstance(md, dict) else json.dumps({}, ensure_ascii=False)
    if 'media_json' in data:
        mj = data['media_json']
        updates['media_json'] = json.dumps(mj, ensure_ascii=False) if isinstance(mj, dict) else json.dumps({}, ensure_ascii=False)
    if 'price' in data:
        updates['price'] = _safe_float(data.get('price', 0))
    if 'paid_amount' in data:
        updates['paid_amount'] = _safe_float(data.get('paid_amount', 0))
    if not updates:
        return Response({'success': True})
    updates['updated_at'] = timezone.now()
    try:
        PharmacyMarketingSale.objects.filter(id=pk).update(**updates)
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def pharmacy_marketing_sale_create(request):
    data = dict(request.data)
    data['id'] = data.get('id') or str(uuid.uuid4())
    now = timezone.now()
    data['created_at'] = now
    data['updated_at'] = now
    ctx = _user_context_from_data(data)
    client_data = data.get('client_data') or {}
    establishment_data = data.get('establishment_data') or {}
    marketing_data = data.get('marketing_data') or {}
    media_json = data.get('media_json') or {}
    row = {
        'id': data['id'],
        'customer_id': data.get('customer_id'),
        'establishment_id': data.get('establishment_id'),
        'client_data': json.dumps(client_data, ensure_ascii=False) if isinstance(client_data, dict) else json.dumps({}, ensure_ascii=False),
        'establishment_data': json.dumps(establishment_data, ensure_ascii=False) if isinstance(establishment_data, dict) else json.dumps({}, ensure_ascii=False),
        'marketing_data': json.dumps(marketing_data, ensure_ascii=False) if isinstance(marketing_data, dict) else json.dumps({}, ensure_ascii=False),
        'media_json': json.dumps(media_json, ensure_ascii=False) if isinstance(media_json, dict) else json.dumps({}, ensure_ascii=False),
        'price': _safe_float(data.get('price', 0)),
        'paid_amount': _safe_float(data.get('paid_amount', 0)),
        'branch': ctx['branch'],
        'created_by_user_id': ctx['created_by_user_id'],
        'created_by_username': ctx['created_by_username'],
        'created_at': now,
        'updated_at': now,
    }
    try:
        PharmacyMarketingSale.objects.create(**row)
        return Response({'success': True, 'id': row['id']}, status=status.HTTP_201_CREATED)
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


# ============ Preliminary Inspection Sale ============

def _pis_to_dict(rec):
    d = {'id': rec.id, 'price': _safe_float(getattr(rec, 'price', 0)), 'paid_amount': _safe_float(getattr(rec, 'paid_amount', 0)), 'created_at': rec.created_at, 'updated_at': rec.updated_at}
    for key in ['client_data', 'pharmacist_data', 'marketing_data', 'media_json']:
        val = getattr(rec, key, None)
        if isinstance(val, str) and val:
            try:
                d[key] = json.loads(val)
            except Exception:
                d[key] = {}
        else:
            d[key] = val if val else {}
    return d


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def preliminary_inspection_list(request):
    search = request.query_params.get('search', '').strip()
    branch = request.query_params.get('branch', '').strip() or None
    qs = PreliminaryInspectionSale.objects.all().order_by('-updated_at')
    if branch and branch in VALID_DATA_BRANCH_SLUGS:
        qs = qs.filter(branch=branch)
    if search:
        search_escaped = _search_escape_ascii(search)
        q = Q(client_data__icontains=search) | Q(pharmacist_data__icontains=search) | Q(marketing_data__icontains=search)
        if search_escaped and search_escaped != search:
            q |= Q(client_data__icontains=search_escaped) | Q(pharmacist_data__icontains=search_escaped) | Q(marketing_data__icontains=search_escaped)
        qs = qs.filter(q)
    return Response([_pis_to_dict(r) for r in qs])


@api_view(['GET', 'PUT', 'PATCH'])
@permission_classes([IsAuthenticated])
def preliminary_inspection_detail(request, pk):
    if request.method == 'GET':
        try:
            rec = PreliminaryInspectionSale.objects.get(id=pk)
            return Response(_pis_to_dict(rec))
        except PreliminaryInspectionSale.DoesNotExist:
            return Response(None)
    data = dict(request.data)
    updates = {}
    for key in ['client_data', 'pharmacist_data', 'marketing_data', 'media_json']:
        if key in data:
            val = data[key]
            updates[key] = json.dumps(val, ensure_ascii=False) if isinstance(val, dict) else json.dumps({}, ensure_ascii=False)
    if 'price' in data:
        updates['price'] = _safe_float(data.get('price', 0))
    if 'paid_amount' in data:
        updates['paid_amount'] = _safe_float(data.get('paid_amount', 0))
    if not updates:
        return Response({'success': True})
    updates['updated_at'] = timezone.now()
    try:
        PreliminaryInspectionSale.objects.filter(id=pk).update(**updates)
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def preliminary_inspection_create(request):
    data = dict(request.data)
    data['id'] = data.get('id') or str(uuid.uuid4())
    now = timezone.now()
    ctx = _user_context_from_data(data)
    row = {
        'id': data['id'],
        'client_data': json.dumps(data.get('client_data') or {}, ensure_ascii=False),
        'pharmacist_data': json.dumps(data.get('pharmacist_data') or {}, ensure_ascii=False),
        'marketing_data': json.dumps(data.get('marketing_data') or {}, ensure_ascii=False),
        'media_json': json.dumps(data.get('media_json') or {}, ensure_ascii=False),
        'price': _safe_float(data.get('price', 0)),
        'paid_amount': _safe_float(data.get('paid_amount', 0)),
        'branch': ctx['branch'],
        'created_by_user_id': ctx['created_by_user_id'],
        'created_by_username': ctx['created_by_username'],
        'created_at': now,
        'updated_at': now,
    }
    try:
        PreliminaryInspectionSale.objects.create(**row)
        return Response({'success': True, 'id': row['id']}, status=status.HTTP_201_CREATED)
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


# ============ Licensed Warehouse Marketing ============

def _lwm_to_dict(rec):
    d = {'id': rec.id, 'customer_id': rec.customer_id, 'establishment_id': rec.establishment_id, 'price': _safe_float(getattr(rec, 'price', 0)), 'paid_amount': _safe_float(getattr(rec, 'paid_amount', 0)), 'created_at': rec.created_at, 'updated_at': rec.updated_at}
    for key in ['client_data', 'establishment_data', 'marketing_data', 'media_json']:
        val = getattr(rec, key, None)
        if isinstance(val, str) and val:
            try:
                d[key] = json.loads(val)
            except Exception:
                d[key] = {}
        else:
            d[key] = val if val else {}
    return d


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def licensed_warehouse_marketing_list(request):
    search = request.query_params.get('search', '').strip()
    branch = request.query_params.get('branch', '').strip() or None
    qs = LicensedWarehouseMarketing.objects.all().order_by('-updated_at')
    if branch and branch in VALID_DATA_BRANCH_SLUGS:
        qs = qs.filter(branch=branch)
    if search:
        search_escaped = _search_escape_ascii(search)
        q = Q(client_data__icontains=search) | Q(establishment_data__icontains=search)
        if search_escaped and search_escaped != search:
            q |= Q(client_data__icontains=search_escaped) | Q(establishment_data__icontains=search_escaped)
        qs = qs.filter(q)
    return Response([_lwm_to_dict(r) for r in qs])


@api_view(['GET', 'PUT', 'PATCH'])
@permission_classes([IsAuthenticated])
def licensed_warehouse_marketing_detail(request, pk):
    if request.method == 'GET':
        try:
            rec = LicensedWarehouseMarketing.objects.get(id=pk)
            return Response(_lwm_to_dict(rec))
        except LicensedWarehouseMarketing.DoesNotExist:
            return Response(None)
    data = dict(request.data)
    updates = {}
    for key in ['customer_id', 'establishment_id', 'client_data', 'establishment_data', 'marketing_data', 'media_json']:
        if key in data:
            val = data[key]
            if key in ['client_data', 'establishment_data', 'marketing_data', 'media_json']:
                updates[key] = json.dumps(val, ensure_ascii=False) if isinstance(val, dict) else json.dumps({}, ensure_ascii=False)
            else:
                updates[key] = val
    if 'price' in data:
        updates['price'] = _safe_float(data.get('price', 0))
    if 'paid_amount' in data:
        updates['paid_amount'] = _safe_float(data.get('paid_amount', 0))
    if not updates:
        return Response({'success': True})
    updates['updated_at'] = timezone.now()
    try:
        LicensedWarehouseMarketing.objects.filter(id=pk).update(**updates)
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def licensed_warehouse_marketing_create(request):
    data = dict(request.data)
    data['id'] = data.get('id') or str(uuid.uuid4())
    now = timezone.now()
    ctx = _user_context_from_data(data)
    client_data = data.get('client_data') or {}
    establishment_data = data.get('establishment_data') or {}
    marketing_data = data.get('marketing_data') or {}
    media_json = data.get('media_json') or {}
    row = {
        'id': data['id'],
        'customer_id': data.get('customer_id'),
        'establishment_id': data.get('establishment_id'),
        'client_data': json.dumps(client_data, ensure_ascii=False) if isinstance(client_data, dict) else json.dumps({}, ensure_ascii=False),
        'establishment_data': json.dumps(establishment_data, ensure_ascii=False) if isinstance(establishment_data, dict) else json.dumps({}, ensure_ascii=False),
        'marketing_data': json.dumps(marketing_data, ensure_ascii=False) if isinstance(marketing_data, dict) else json.dumps({}, ensure_ascii=False),
        'media_json': json.dumps(media_json, ensure_ascii=False) if isinstance(media_json, dict) else json.dumps({}, ensure_ascii=False),
        'price': _safe_float(data.get('price', 0)),
        'paid_amount': _safe_float(data.get('paid_amount', 0)),
        'branch': ctx['branch'],
        'created_by_user_id': ctx['created_by_user_id'],
        'created_by_username': ctx['created_by_username'],
        'created_at': now,
        'updated_at': now,
    }
    try:
        LicensedWarehouseMarketing.objects.create(**row)
        return Response({'success': True, 'id': row['id']}, status=status.HTTP_201_CREATED)
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


# ============ Place Warehouse Marketing ============

def _pwm_to_dict(rec):
    d = {'id': rec.id, 'price': _safe_float(getattr(rec, 'price', 0)), 'paid_amount': _safe_float(getattr(rec, 'paid_amount', 0)), 'created_at': rec.created_at, 'updated_at': rec.updated_at}
    for key in ['client_data', 'marketing_data', 'media_json']:
        val = getattr(rec, key, None)
        if isinstance(val, str) and val:
            try:
                d[key] = json.loads(val)
            except Exception:
                d[key] = {}
        else:
            d[key] = val if val else {}
    return d


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def place_warehouse_marketing_list(request):
    search = request.query_params.get('search', '').strip()
    branch = request.query_params.get('branch', '').strip() or None
    qs = PlaceWarehouseMarketing.objects.all().order_by('-updated_at')
    if branch and branch in VALID_DATA_BRANCH_SLUGS:
        qs = qs.filter(branch=branch)
    if search:
        search_escaped = _search_escape_ascii(search)
        q = Q(client_data__icontains=search) | Q(marketing_data__icontains=search)
        if search_escaped and search_escaped != search:
            q |= Q(client_data__icontains=search_escaped) | Q(marketing_data__icontains=search_escaped)
        qs = qs.filter(q)
    return Response([_pwm_to_dict(r) for r in qs])


@api_view(['GET', 'PUT', 'PATCH'])
@permission_classes([IsAuthenticated])
def place_warehouse_marketing_detail(request, pk):
    if request.method == 'GET':
        try:
            rec = PlaceWarehouseMarketing.objects.get(id=pk)
            return Response(_pwm_to_dict(rec))
        except PlaceWarehouseMarketing.DoesNotExist:
            return Response(None)
    data = dict(request.data)
    updates = {}
    for key in ['client_data', 'marketing_data', 'media_json']:
        if key in data:
            val = data[key]
            updates[key] = json.dumps(val, ensure_ascii=False) if isinstance(val, dict) else json.dumps({}, ensure_ascii=False)
    if 'price' in data:
        updates['price'] = _safe_float(data.get('price', 0))
    if 'paid_amount' in data:
        updates['paid_amount'] = _safe_float(data.get('paid_amount', 0))
    if not updates:
        return Response({'success': True})
    updates['updated_at'] = timezone.now()
    try:
        PlaceWarehouseMarketing.objects.filter(id=pk).update(**updates)
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def place_warehouse_marketing_create(request):
    data = dict(request.data)
    data['id'] = data.get('id') or str(uuid.uuid4())
    now = timezone.now()
    ctx = _user_context_from_data(data)
    row = {
        'id': data['id'],
        'client_data': json.dumps(data.get('client_data') or {}, ensure_ascii=False),
        'marketing_data': json.dumps(data.get('marketing_data') or {}, ensure_ascii=False),
        'media_json': json.dumps(data.get('media_json') or {}, ensure_ascii=False),
        'price': _safe_float(data.get('price', 0)),
        'paid_amount': _safe_float(data.get('paid_amount', 0)),
        'branch': ctx['branch'],
        'created_by_user_id': ctx['created_by_user_id'],
        'created_by_username': ctx['created_by_username'],
        'created_at': now,
        'updated_at': now,
    }
    try:
        PlaceWarehouseMarketing.objects.create(**row)
        return Response({'success': True, 'id': row['id']}, status=status.HTTP_201_CREATED)
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


# ============ Clinic Medical Center Marketing ============

def _cmcm_to_dict(rec):
    d = {'id': rec.id, 'price': _safe_float(getattr(rec, 'price', 0)), 'paid_amount': _safe_float(getattr(rec, 'paid_amount', 0)), 'created_at': rec.created_at, 'updated_at': rec.updated_at}
    for key in ['client_data', 'marketing_data', 'media_json']:
        val = getattr(rec, key, None)
        if isinstance(val, str) and val:
            try:
                d[key] = json.loads(val)
            except Exception:
                d[key] = {}
        else:
            d[key] = val if val else {}
    return d


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def clinic_medical_center_marketing_list(request):
    search = request.query_params.get('search', '').strip()
    branch = request.query_params.get('branch', '').strip() or None
    qs = ClinicMedicalCenterMarketing.objects.all().order_by('-updated_at')
    if branch and branch in VALID_DATA_BRANCH_SLUGS:
        qs = qs.filter(branch=branch)
    if search:
        search_escaped = _search_escape_ascii(search)
        q = Q(client_data__icontains=search) | Q(marketing_data__icontains=search)
        if search_escaped and search_escaped != search:
            q |= Q(client_data__icontains=search_escaped) | Q(marketing_data__icontains=search_escaped)
        qs = qs.filter(q)
    return Response([_cmcm_to_dict(r) for r in qs])


@api_view(['GET', 'PUT', 'PATCH'])
@permission_classes([IsAuthenticated])
def clinic_medical_center_marketing_detail(request, pk):
    if request.method == 'GET':
        try:
            rec = ClinicMedicalCenterMarketing.objects.get(id=pk)
            return Response(_cmcm_to_dict(rec))
        except ClinicMedicalCenterMarketing.DoesNotExist:
            return Response(None)
    data = dict(request.data)
    updates = {}
    for key in ['client_data', 'marketing_data', 'media_json']:
        if key in data:
            val = data[key]
            updates[key] = json.dumps(val, ensure_ascii=False) if isinstance(val, (dict, list)) else json.dumps({}, ensure_ascii=False)
    if 'price' in data:
        updates['price'] = _safe_float(data.get('price', 0))
    if 'paid_amount' in data:
        updates['paid_amount'] = _safe_float(data.get('paid_amount', 0))
    if not updates:
        return Response({'success': True})
    updates['updated_at'] = timezone.now()
    try:
        ClinicMedicalCenterMarketing.objects.filter(id=pk).update(**updates)
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def clinic_medical_center_marketing_create(request):
    data = dict(request.data)
    data['id'] = data.get('id') or str(uuid.uuid4())
    now = timezone.now()
    ctx = _user_context_from_data(data)
    row = {
        'id': data['id'],
        'client_data': json.dumps(data.get('client_data') or {}, ensure_ascii=False),
        'marketing_data': json.dumps(data.get('marketing_data') or {}, ensure_ascii=False),
        'media_json': json.dumps(data.get('media_json') or {}, ensure_ascii=False),
        'price': _safe_float(data.get('price', 0)),
        'paid_amount': _safe_float(data.get('paid_amount', 0)),
        'branch': ctx['branch'],
        'created_by_user_id': ctx['created_by_user_id'],
        'created_by_username': ctx['created_by_username'],
        'created_at': now,
        'updated_at': now,
    }
    try:
        ClinicMedicalCenterMarketing.objects.create(**row)
        return Response({'success': True, 'id': row['id']}, status=status.HTTP_201_CREATED)
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


# ============ Pharmacist Registration ============

def _pr_to_dict(rec):
    d = {'id': rec.id, 'registration_type': rec.registration_type, 'price': _safe_float(getattr(rec, 'price', 0)), 'paid_amount': _safe_float(getattr(rec, 'paid_amount', 0)), 'created_at': rec.created_at, 'updated_at': rec.updated_at}
    for key in ['pharmacist_data', 'request_data', 'ownership_data']:
        val = getattr(rec, key, None)
        if isinstance(val, str) and val:
            try:
                d[key] = json.loads(val)
            except Exception:
                d[key] = {}
        else:
            d[key] = val if val else {}
    return d


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def pharmacist_registration_list(request):
    search = request.query_params.get('search', '').strip()
    branch = request.query_params.get('branch', '').strip() or None
    qs = PharmacistRegistration.objects.all().order_by('-updated_at')
    if branch and branch in VALID_DATA_BRANCH_SLUGS:
        qs = qs.filter(branch=branch)
    if search:
        search_escaped = _search_escape_ascii(search)
        q = Q(pharmacist_data__icontains=search) | Q(request_data__icontains=search) | Q(ownership_data__icontains=search)
        if search_escaped and search_escaped != search:
            q |= Q(pharmacist_data__icontains=search_escaped) | Q(request_data__icontains=search_escaped) | Q(ownership_data__icontains=search_escaped)
        qs = qs.filter(q)
    return Response([_pr_to_dict(r) for r in qs])


@api_view(['GET', 'PUT', 'PATCH'])
@permission_classes([IsAuthenticated])
def pharmacist_registration_detail(request, pk):
    if request.method == 'GET':
        try:
            rec = PharmacistRegistration.objects.get(id=pk)
            return Response(_pr_to_dict(rec))
        except PharmacistRegistration.DoesNotExist:
            return Response(None)
    data = dict(request.data)
    updates = {}
    for key in ['pharmacist_data', 'request_data', 'ownership_data']:
        if key in data:
            val = data[key]
            updates[key] = json.dumps(val, ensure_ascii=False) if isinstance(val, dict) else json.dumps({}, ensure_ascii=False)
    if 'registration_type' in data:
        updates['registration_type'] = data['registration_type']
    if 'price' in data:
        updates['price'] = _safe_float(data.get('price', 0))
    if 'paid_amount' in data:
        updates['paid_amount'] = _safe_float(data.get('paid_amount', 0))
    if not updates:
        return Response({'success': True})
    updates['updated_at'] = timezone.now()
    try:
        PharmacistRegistration.objects.filter(id=pk).update(**updates)
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def pharmacist_registration_create(request):
    data = dict(request.data)
    data['id'] = data.get('id') or str(uuid.uuid4())
    now = timezone.now()
    ctx = _user_context_from_data(data)
    row = {
        'id': data['id'],
        'registration_type': data.get('registration_type', ''),
        'pharmacist_data': json.dumps(data.get('pharmacist_data') or {}, ensure_ascii=False),
        'request_data': json.dumps(data.get('request_data') or {}, ensure_ascii=False),
        'ownership_data': json.dumps(data.get('ownership_data') or {}, ensure_ascii=False),
        'price': _safe_float(data.get('price', 0)),
        'paid_amount': _safe_float(data.get('paid_amount', 0)),
        'branch': ctx['branch'],
        'created_by_user_id': ctx['created_by_user_id'],
        'created_by_username': ctx['created_by_username'],
        'created_at': now,
        'updated_at': now,
    }
    try:
        PharmacistRegistration.objects.create(**row)
        return Response({'success': True, 'id': row['id']}, status=status.HTTP_201_CREATED)
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


# ============ Engineering Drawing Request ============

def _edr_to_dict(rec):
    d = {'id': rec.id, 'price': _safe_float(getattr(rec, 'price', 0)), 'paid_amount': _safe_float(getattr(rec, 'paid_amount', 0)), 'created_at': rec.created_at, 'updated_at': rec.updated_at}
    for key in ['client_data', 'store_data', 'owner_data', 'media_json']:
        val = getattr(rec, key, None)
        if isinstance(val, str) and val:
            try:
                d[key] = json.loads(val)
            except Exception:
                d[key] = {}
        else:
            d[key] = val if val else {}
    return d


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def engineering_drawing_request_list(request):
    search = request.query_params.get('search', '').strip()
    branch = request.query_params.get('branch', '').strip() or None
    qs = EngineeringDrawingRequest.objects.all().order_by('-updated_at')
    if branch and branch in VALID_DATA_BRANCH_SLUGS:
        qs = qs.filter(branch=branch)
    if search:
        search_escaped = _search_escape_ascii(search)
        q = Q(client_data__icontains=search) | Q(store_data__icontains=search) | Q(owner_data__icontains=search)
        if search_escaped and search_escaped != search:
            q |= Q(client_data__icontains=search_escaped) | Q(store_data__icontains=search_escaped) | Q(owner_data__icontains=search_escaped)
        qs = qs.filter(q)
    return Response([_edr_to_dict(r) for r in qs])


@api_view(['GET', 'PUT', 'PATCH'])
@permission_classes([IsAuthenticated])
def engineering_drawing_request_detail(request, pk):
    if request.method == 'GET':
        try:
            rec = EngineeringDrawingRequest.objects.get(id=pk)
            return Response(_edr_to_dict(rec))
        except EngineeringDrawingRequest.DoesNotExist:
            return Response(None)
    data = dict(request.data)
    updates = {}
    for key in ['client_data', 'store_data', 'owner_data', 'media_json']:
        if key in data:
            val = data[key]
            updates[key] = json.dumps(val, ensure_ascii=False) if isinstance(val, dict) else json.dumps({}, ensure_ascii=False)
    if 'price' in data:
        updates['price'] = _safe_float(data.get('price', 0))
    if 'paid_amount' in data:
        updates['paid_amount'] = _safe_float(data.get('paid_amount', 0))
    if not updates:
        return Response({'success': True})
    updates['updated_at'] = timezone.now()
    try:
        EngineeringDrawingRequest.objects.filter(id=pk).update(**updates)
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def engineering_drawing_request_create(request):
    data = dict(request.data)
    data['id'] = data.get('id') or str(uuid.uuid4())
    now = timezone.now()
    ctx = _user_context_from_data(data)
    row = {
        'id': data['id'],
        'client_data': json.dumps(data.get('client_data') or {}, ensure_ascii=False),
        'store_data': json.dumps(data.get('store_data') or {}, ensure_ascii=False),
        'owner_data': json.dumps(data.get('owner_data') or {}, ensure_ascii=False),
        'media_json': json.dumps(data.get('media_json') or {}, ensure_ascii=False),
        'price': _safe_float(data.get('price', 0)),
        'paid_amount': _safe_float(data.get('paid_amount', 0)),
        'branch': ctx['branch'],
        'created_by_user_id': ctx['created_by_user_id'],
        'created_by_username': ctx['created_by_username'],
        'created_at': now,
        'updated_at': now,
    }
    try:
        EngineeringDrawingRequest.objects.create(**row)
        return Response({'success': True, 'id': row['id']}, status=status.HTTP_201_CREATED)
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


# ============ Facility Search Request ============

def _fsr_to_dict(rec):
    d = {'id': rec.id, 'search_type': rec.search_type, 'price': _safe_float(getattr(rec, 'price', 0)), 'paid_amount': _safe_float(getattr(rec, 'paid_amount', 0)), 'created_at': rec.created_at, 'updated_at': rec.updated_at}
    for key in ['client_data', 'store_data', 'holder_data']:
        val = getattr(rec, key, None)
        if isinstance(val, str) and val:
            try:
                d[key] = json.loads(val)
            except Exception:
                d[key] = {}
        else:
            d[key] = val if val else {}
    return d


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def facility_search_request_list(request):
    search = request.query_params.get('search', '').strip()
    search_type = request.query_params.get('search_type', '').strip()
    branch = request.query_params.get('branch', '').strip() or None
    qs = FacilitySearchRequest.objects.all().order_by('-updated_at')
    if branch and branch in VALID_DATA_BRANCH_SLUGS:
        qs = qs.filter(branch=branch)
    if search_type:
        qs = qs.filter(search_type=search_type)
    if search:
        search_escaped = _search_escape_ascii(search)
        q = Q(client_data__icontains=search) | Q(store_data__icontains=search) | Q(holder_data__icontains=search)
        if search_escaped and search_escaped != search:
            q |= Q(client_data__icontains=search_escaped) | Q(store_data__icontains=search_escaped) | Q(holder_data__icontains=search_escaped)
        qs = qs.filter(q)
    return Response([_fsr_to_dict(r) for r in qs])


@api_view(['GET', 'PUT', 'PATCH'])
@permission_classes([IsAuthenticated])
def facility_search_request_detail(request, pk):
    if request.method == 'GET':
        try:
            rec = FacilitySearchRequest.objects.get(id=pk)
            return Response(_fsr_to_dict(rec))
        except FacilitySearchRequest.DoesNotExist:
            return Response(None)
    data = dict(request.data)
    updates = {}
    for key in ['client_data', 'store_data', 'holder_data']:
        if key in data:
            val = data[key]
            updates[key] = json.dumps(val, ensure_ascii=False) if isinstance(val, dict) else json.dumps({}, ensure_ascii=False)
    if 'search_type' in data:
        updates['search_type'] = data['search_type']
    if 'price' in data:
        updates['price'] = _safe_float(data.get('price', 0))
    if 'paid_amount' in data:
        updates['paid_amount'] = _safe_float(data.get('paid_amount', 0))
    if not updates:
        return Response({'success': True})
    updates['updated_at'] = timezone.now()
    try:
        FacilitySearchRequest.objects.filter(id=pk).update(**updates)
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def facility_search_request_create(request):
    data = dict(request.data)
    data['id'] = data.get('id') or str(uuid.uuid4())
    now = timezone.now()
    ctx = _user_context_from_data(data)
    row = {
        'id': data['id'],
        'search_type': data.get('search_type', ''),
        'client_data': json.dumps(data.get('client_data') or {}, ensure_ascii=False),
        'store_data': json.dumps(data.get('store_data') or {}, ensure_ascii=False),
        'holder_data': json.dumps(data.get('holder_data') or {}, ensure_ascii=False),
        'price': _safe_float(data.get('price', 0)),
        'paid_amount': _safe_float(data.get('paid_amount', 0)),
        'branch': ctx['branch'],
        'created_by_user_id': ctx['created_by_user_id'],
        'created_by_username': ctx['created_by_username'],
        'created_at': now,
        'updated_at': now,
    }
    try:
        FacilitySearchRequest.objects.create(**row)
        return Response({'success': True, 'id': row['id']}, status=status.HTTP_201_CREATED)
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


# ============ Employee Accounts ============

DEFAULT_SHIFT_START_MINUTES = 9 * 60
DEFAULT_DAY_MINUTES = 8 * 60


def _safe_float(v, default=0.0):
    try:
        return float(v)
    except Exception:
        return default


def _daily_withholding_from_extra_payload(extra_payload):
    """جزء المستقطعات اليومية من extra_payload (JSON) — لا يُودَع في الخزنة."""
    if not extra_payload:
        return 0.0
    try:
        o = json.loads(extra_payload) if isinstance(extra_payload, str) else extra_payload
        if not isinstance(o, dict):
            return 0.0
        return max(0.0, _safe_float(o.get('daily_withholding'), 0))
    except Exception:
        return 0.0


def _finance_extra_payload_obj(extra_payload):
    if not extra_payload:
        return {}
    try:
        obj = json.loads(extra_payload) if isinstance(extra_payload, str) else extra_payload
        return obj if isinstance(obj, dict) else {}
    except Exception:
        return {}


def _finance_customer_gross_price(extra_payload, fallback_price=0):
    """سعر العميل (الإجمالي) وليس الصافي الداخلي."""
    ep = extra_payload if isinstance(extra_payload, dict) else _finance_extra_payload_obj(extra_payload)
    if ep:
        gross = _safe_float(ep.get('service_gross'), 0)
        if gross > 0.001:
            return round(gross, 2)
        net = _safe_float(ep.get('net_amount', 0), 0)
        se = _safe_float(ep.get('service_expenses', 0), 0)
        if net > 0.001 or se > 0.001:
            return round(net + se, 2)
    return round(_safe_float(fallback_price, 0), 2)


def _finance_customer_price_from_index(idx):
    if not idx:
        return 0.0
    ep = _finance_extra_payload_obj(getattr(idx, 'extra_payload', None))
    return _finance_customer_gross_price(ep, _safe_float(idx.price, 0))


def _save_finance_extra_payload(idx, obj):
    idx.extra_payload = json.dumps(obj, ensure_ascii=False) if obj else None
    idx.updated_at = timezone.now()
    idx.save()


def _promote_office_service_pending_daily_withholding(idx):
    if not idx or (idx.module_key or '').strip() != 'office_service':
        return
    obj = _finance_extra_payload_obj(getattr(idx, 'extra_payload', None))
    if 'pending_daily_withholding' not in obj:
        return
    obj['daily_withholding'] = obj.get('pending_daily_withholding')
    if obj.get('pending_daily_withholding_reason'):
        obj['daily_withholding_reason'] = obj.get('pending_daily_withholding_reason')
    obj.pop('pending_daily_withholding', None)
    obj.pop('pending_daily_withholding_reason', None)
    _save_finance_extra_payload(idx, obj)


def _clear_office_service_daily_withholding_on_pending_cancel(idx):
    if not idx or (idx.module_key or '').strip() != 'office_service':
        return
    obj = _finance_extra_payload_obj(getattr(idx, 'extra_payload', None))
    changed = False
    for key in (
        'pending_daily_withholding',
        'pending_daily_withholding_reason',
        'daily_withholding',
        'daily_withholding_reason',
    ):
        if key in obj:
            obj.pop(key, None)
            changed = True
    if changed:
        _save_finance_extra_payload(idx, obj)


def _office_service_gross_from_pending_withholding(idx):
    """المبلغ الإجمالي المدفوع عندما يكون كله مستقطعات يومية (صافي الخزنة = 0)."""
    obj = _finance_extra_payload_obj(getattr(idx, 'extra_payload', None))
    gross = _safe_float(obj.get('submitted_paid_amount'), 0)
    wh = _safe_float(obj.get('pending_daily_withholding'), 0)
    if gross <= 0.001:
        gross = wh
    return gross, obj


def _is_office_withholding_settlement_treasury_tx(tx):
    """
    حركة خزنة توثيقية لمستقطعات يومية (المدفوع = المستقطعات):
    تظهر في قائمة الحركات لكن لا تدخل إجماليات الإيداع/المصروف/الرصيد/الربح.
    """
    note = (getattr(tx, 'notes', None) or '').strip()
    if 'office_service/' not in note:
        return False
    cat = (getattr(tx, 'category', None) or '').strip()
    tx_type = (getattr(tx, 'transaction_type', None) or '').strip()
    if tx_type == 'deposit' and 'يُخصم بالمستقطعات' in note:
        return True
    if tx_type == 'expense' and cat == 'مستقطعات يومية' and 'خصم مستقطعات من الإيداع' in note:
        return True
    return False


def _expense_tx_request(notes):
    """(module_key, request_id) of a request expense row, for reports only.

    The shared parser is left alone: deleting treasury rows cascades on what it matches.
    """
    mk, rid = _parse_finance_link_from_treasury_notes(notes)
    if rid:
        return mk, rid
    m = re.search(r'مصروف طلب\s+(\S+?)/([a-f0-9-]{36})', notes or '', re.IGNORECASE)
    if not m:
        return None, None
    return MODULE_KEY_ALIASES.get(m.group(1), m.group(1)), m.group(2)


def _is_request_service_expense_treasury_tx(tx):
    """مصروف طلب من متابعة الماليات — يخصم من مصاريف الخدمة فقط وليس من مصروفات الخزنة العامة."""
    if _is_record_cancelled(tx):
        return False
    tx_type = (getattr(tx, 'transaction_type', None) or '').strip()
    if tx_type != 'expense':
        return False
    notes = (getattr(tx, 'notes', None) or '').strip()
    if 'مصروف طلب' in notes:
        return True
    mk, rid = _parse_finance_link_from_treasury_notes(notes)
    return bool(mk and rid)


def _treasury_effective_amount(tx):
    if _is_record_cancelled(tx):
        return 0.0
    if _is_office_withholding_settlement_treasury_tx(tx):
        return 0.0
    return _safe_float(getattr(tx, 'amount', 0))


def _treasury_aggregate_totals(qs):
    """مجاميع الخزنة مع استثناء حركات مستقطعات التوثيقية."""
    total_deposits = 0.0
    total_expenses = 0.0
    total_cash_d = 0.0
    total_cash_e = 0.0
    total_cash_t_out = 0.0
    total_cash_t_in = 0.0
    total_bank_d = 0.0
    total_bank_e = 0.0
    total_bank_t_in = 0.0
    total_bank_t_out = 0.0
    count = 0
    account_balances = {}

    def move(code, value):
        account_balances[code] = account_balances.get(code, 0.0) + value

    # The database sums rows that the rules below cannot tell apart; the rules stay here, in one place.
    withheld_note = Q(notes__contains='office_service/')
    flag = lambda q: Case(When(q, then=Value(True)), default=Value(False), output_field=BooleanField())
    groups = qs.order_by().values(
        'transaction_type', 'payment_method', 'status',
        os_note=flag(withheld_note),
        dep_note=flag(withheld_note & Q(notes__contains='يُخصم بالمستقطعات')),
        exp_note=flag(withheld_note & Q(notes__contains='خصم مستقطعات من الإيداع')),
        os_category=Case(When(withheld_note, then=F('category')), default=Value(''), output_field=CharField()),
    ).annotate(total=Sum('amount'), rows=Count('pk'))
    for g in groups:
        count += g['rows']
        notes = ' '.join(text for on, text in (
            (g['os_note'], 'office_service/'),
            (g['dep_note'], 'يُخصم بالمستقطعات'),
            (g['exp_note'], 'خصم مستقطعات من الإيداع'),
        ) if on)
        tx = SimpleNamespace(status=g['status'], transaction_type=g['transaction_type'],
                             payment_method=g['payment_method'], category=g['os_category'],
                             notes=notes, amount=g['total'])
        amt = _treasury_effective_amount(tx)
        pm = (getattr(tx, 'payment_method', None) or 'cash').strip().lower()
        is_cash = pm in ('', 'cash')
        tx_type = (getattr(tx, 'transaction_type', None) or '').strip()
        ends = accounts.split_transfer(pm) if tx_type == 'transfer' else None
        if accounts.is_account_code(pm) and tx_type in ('deposit', 'expense'):
            move(pm, amt if tx_type == 'deposit' else -amt)
        elif ends and any(map(accounts.is_account_code, ends)):
            source, target = ends
            if accounts.is_account_code(source):
                move(source, -amt)
            elif source == 'cash':
                total_cash_t_out += amt
            else:
                total_bank_t_out += amt
            if accounts.is_account_code(target):
                move(target, amt)
            elif target == 'cash':
                total_cash_t_in += amt
            else:
                total_bank_t_in += amt
        if tx_type == 'deposit':
            total_deposits += amt
            if is_cash:
                total_cash_d += amt
            elif pm == 'bank':
                total_bank_d += amt
        elif tx_type == 'expense':
            total_expenses += amt
            if is_cash:
                total_cash_e += amt
            elif pm == 'bank':
                total_bank_e += amt
        elif tx_type == 'transfer':
            if pm == 'cash_to_bank':
                total_cash_t_out += amt
                total_bank_t_in += amt
            elif pm == 'bank_to_cash':
                total_bank_t_out += amt
                total_cash_t_in += amt
    return {
        'total_deposits': round(total_deposits, 2),
        'total_expenses': round(total_expenses, 2),
        'total_cash_d': round(total_cash_d, 2),
        'total_cash_e': round(total_cash_e, 2),
        'total_cash_t_out': round(total_cash_t_out, 2),
        'total_cash_t_in': round(total_cash_t_in, 2),
        'total_bank_d': round(total_bank_d, 2),
        'total_bank_e': round(total_bank_e, 2),
        'total_bank_t_in': round(total_bank_t_in, 2),
        'total_bank_t_out': round(total_bank_t_out, 2),
        'transactions_count': count,
        **({'accounts': {k: round(x, 2) for k, x in account_balances.items()}} if account_balances else {}),
    }


def _record_office_service_withholding_only_approval(idx_os, req, pk, uid, uname, branch_filter):
    """
    اعتماد طلب بإيداع خزنة صفر: تسجيل المدفوع + حركة توثيقية في الخزنة (لا تؤثر على الرصيد أو الربح).
    """
    if not idx_os or _is_record_cancelled(idx_os):
        return
    gross, obj = _office_service_gross_from_pending_withholding(idx_os)
    if gross <= 0.001:
        return
    rid = str(idx_os.request_id)
    pm_os = (req.payment_method or 'cash').strip().lower()
    pm = accounts.code_of(pm_os) or ('bank' if pm_os in ('bank', 'فيزا', 'visa') else 'cash')
    method_os = accounts.code_of(pm) or ('فيزا' if pm == 'bank' else 'كاش')
    pay_date = req.transaction_date or timezone.now().date().isoformat()
    if hasattr(pay_date, 'isoformat'):
        pay_date = pay_date.isoformat()
    pay_date = str(pay_date)[:20]
    now = timezone.now()

    new_paid_os = round(_safe_float(idx_os.paid_amount) + gross, 2)
    price_os = _safe_float(idx_os.price, 0)
    remaining_os = max(0.0, round(price_os - new_paid_os, 2))
    idx_os.paid_amount = new_paid_os
    idx_os.remaining_amount = remaining_os
    idx_os.status = 'paid' if remaining_os <= 0.001 else ('partial' if new_paid_os > 0.001 else 'unpaid')
    if not (idx_os.created_by_username or '').strip() and (req.created_by_username or '').strip():
        idx_os.created_by_username = (req.created_by_username or '').strip()
        idx_os.created_by_user_id = req.created_by_user_id
    idx_os.updated_at = now
    idx_os.save()

    FinancePaymentTransaction.objects.create(
        id=str(uuid.uuid4()),
        module_key='office_service',
        request_id=rid,
        amount=gross,
        payment_date=pay_date,
        method=method_os,
        notes=f'موافقة إيداع معلّق — كامل المبلغ مستقطعات يومية (طلب معلق {pk})',
        branch=branch_filter,
        created_by_user_id=uid,
        created_by_username=uname,
        created_at=now,
    )

    link_note = f'office_service/{rid}'
    base_notes = (req.notes or '').strip()
    wh_reason = str(obj.get('pending_daily_withholding_reason') or '').strip()
    wh_note = f' | مستقطعات يومية ({gross:.2f})'
    if wh_reason:
        wh_note += f' — {wh_reason}'
    from_page = f' (من صفحة {req.from_page})' if req.from_page else ''
    category = (req.category or idx_os.title or 'فواتير توفيق اوضاع')[:255]

    tb = _treasury_current_balance(branch_filter or None)
    TreasuryTransaction.objects.create(
        id=str(uuid.uuid4()),
        transaction_type='deposit',
        amount=gross,
        payment_method=pm,
        category=category,
        notes=f'{base_notes}{wh_note} | إيداع مدفوع — يُخصم بالمستقطعات (لا يُحسب في الرصيد/الربح){from_page} | {link_note}',
        transaction_date=pay_date,
        balance_after=round(tb, 2),
        branch=branch_filter or None,
        created_by_user_id=uid,
        created_by_username=uname,
        created_at=now,
        updated_at=now,
    )


def _treasury_net_from_paid_and_extra(paid_amount, extra_payload_str):
    """صافي ما يُحسب على الخزنة = المدفوع − مستقطعات يومية."""
    w = _daily_withholding_from_extra_payload(extra_payload_str)
    return max(0.0, round(_safe_float(paid_amount) - w, 2))


def _parse_hhmm_to_minutes(s):
    if not s:
        return None
    try:
        h, m = str(s).strip().split(':')
        return int(h) * 60 + int(m)
    except Exception:
        return None


def _date_range_from_payload(cycle_month, period_start, period_end):
    if period_start and period_end:
        return period_start, period_end
    if cycle_month:
        first = datetime.strptime(f"{cycle_month}-01", "%Y-%m-%d").date()
        if first.month == 12:
            next_month = datetime(first.year + 1, 1, 1).date()
        else:
            next_month = datetime(first.year, first.month + 1, 1).date()
        last = next_month - timedelta(days=1)
        return first.isoformat(), last.isoformat()
    today = timezone.now().date()
    first = today.replace(day=1)
    return first.isoformat(), today.isoformat()


def _profile_to_dict(rec):
    return {
        'id': rec.id,
        'employee_id': rec.employee_id,
        'employee_name': rec.employee_name,
        'hourly_rate': _safe_float(rec.hourly_rate),
        'monthly_hours': rec.monthly_hours or 176,
        'grace_minutes': rec.grace_minutes or 15,
        'overtime_normal_multiplier': _safe_float(rec.overtime_normal_multiplier, 1.25),
        'overtime_holiday_multiplier': _safe_float(rec.overtime_holiday_multiplier, 1.5),
        'work_start_hour': rec.work_start_hour or '09:00',
        'work_hours_per_day': _safe_float(rec.work_hours_per_day, 8),
        'is_active': bool(rec.is_active),
        'created_at': rec.created_at,
        'updated_at': rec.updated_at,
    }


def _attendance_to_dict(rec):
    return {
        'id': rec.id,
        'employee_profile_id': rec.employee_profile_id,
        'employee_id': rec.employee_id,
        'employee_name': rec.employee_name,
        'work_date': rec.work_date,
        'check_in_time': rec.check_in_time,
        'check_out_time': rec.check_out_time,
        'worked_minutes': rec.worked_minutes or 0,
        'late_minutes': rec.late_minutes or 0,
        'overtime_minutes_normal': rec.overtime_minutes_normal or 0,
        'overtime_minutes_holiday': rec.overtime_minutes_holiday or 0,
        'absent_days': _safe_float(rec.absent_days),
        'notes': rec.notes or '',
        'created_at': rec.created_at,
        'updated_at': rec.updated_at,
    }


def _comp_to_dict(rec):
    return {
        'id': rec.id,
        'employee_profile_id': rec.employee_profile_id,
        'employee_id': rec.employee_id,
        'employee_name': rec.employee_name,
        'comp_date': rec.comp_date,
        'comp_type': rec.comp_type,
        'amount': _safe_float(rec.amount),
        'notes': rec.notes or '',
        'created_at': rec.created_at,
        'updated_at': rec.updated_at,
    }


def _holiday_to_dict(rec):
    return {
        'id': rec.id,
        'holiday_date': rec.holiday_date,
        'name': rec.name,
        'is_weekly_off': bool(rec.is_weekly_off),
        'weekday': rec.weekday,
        'created_at': rec.created_at,
        'updated_at': rec.updated_at,
    }


def _payroll_line_to_dict(rec):
    summary = {}
    if rec.summary_json:
        try:
            summary = json.loads(rec.summary_json)
        except Exception:
            summary = {}
    return {
        'id': rec.id,
        'payroll_cycle_id': rec.payroll_cycle_id,
        'employee_profile_id': rec.employee_profile_id,
        'employee_id': rec.employee_id,
        'employee_name': rec.employee_name,
        'base_salary': _safe_float(rec.base_salary),
        'overtime_normal': _safe_float(rec.overtime_normal),
        'overtime_holiday': _safe_float(rec.overtime_holiday),
        'late_deduction': _safe_float(rec.late_deduction),
        'absence_deduction': _safe_float(rec.absence_deduction),
        'manual_additions': _safe_float(rec.manual_additions),
        'manual_deductions': _safe_float(rec.manual_deductions),
        'advances': _safe_float(rec.advances),
        'net_salary': _safe_float(rec.net_salary),
        'summary': summary,
        'created_at': rec.created_at,
        'updated_at': rec.updated_at,
    }


def _payroll_cycle_to_dict(rec):
    return {
        'id': rec.id,
        'cycle_month': rec.cycle_month,
        'period_start': rec.period_start,
        'period_end': rec.period_end,
        'is_finalized': bool(rec.is_finalized),
        'total_net': _safe_float(rec.total_net),
        'computed_at': rec.computed_at,
        'created_at': rec.created_at,
        'updated_at': rec.updated_at,
    }


def _compute_attendance_metrics(profile, work_date, check_in_time, check_out_time, holiday_dates, weekly_off_days):
    in_min = _parse_hhmm_to_minutes(check_in_time)
    out_min = _parse_hhmm_to_minutes(check_out_time)
    if in_min is not None and out_min is None:
        # Check-in only: pending checkout, no absence yet.
        grace = int(profile.get('grace_minutes') or 15)
        late = max(0, in_min - DEFAULT_SHIFT_START_MINUTES - grace)
        return {'worked_minutes': 0, 'late_minutes': late, 'overtime_minutes_normal': 0, 'overtime_minutes_holiday': 0, 'absent_days': 0}
    if in_min is None or out_min is None or out_min <= in_min:
        return {'worked_minutes': 0, 'late_minutes': 0, 'overtime_minutes_normal': 0, 'overtime_minutes_holiday': 0, 'absent_days': 1}

    worked = max(0, out_min - in_min)
    grace = int(profile.get('grace_minutes') or 15)
    late = max(0, in_min - DEFAULT_SHIFT_START_MINUTES - grace)
    overtime_minutes = max(0, worked - DEFAULT_DAY_MINUTES)

    weekday = None
    try:
        weekday = datetime.strptime(work_date, "%Y-%m-%d").weekday()
    except Exception:
        pass
    is_holiday = (work_date in holiday_dates) or (weekday is not None and weekday in weekly_off_days)
    overtime_normal = 0 if is_holiday else overtime_minutes
    overtime_holiday = overtime_minutes if is_holiday else 0

    absent_days = 0
    if worked == 0:
        absent_days = 1
    elif worked < (DEFAULT_DAY_MINUTES // 2):
        absent_days = 0.5

    return {
        'worked_minutes': worked,
        'late_minutes': late,
        'overtime_minutes_normal': overtime_normal,
        'overtime_minutes_holiday': overtime_holiday,
        'absent_days': absent_days,
    }


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def employee_profiles(request):
    if request.method == 'GET':
        search = request.query_params.get('search', '').strip()
        qs = EmployeeAccountsProfile.objects.all().order_by('-updated_at')
        if search:
            qs = qs.filter(Q(employee_name__icontains=search) | Q(employee_id__icontains=search))
        return Response([_profile_to_dict(r) for r in qs])

    data = dict(request.data)
    data_id = data.get('id') or str(uuid.uuid4())
    now = timezone.now()
    employee_id = str(data.get('employee_id', '') or '').strip()
    employee_name = str(data.get('employee_name', '') or '').strip()
    if not employee_id and not employee_name:
        return Response({'success': False, 'error': 'أدخل رقم الموظف أو اسم الموظف'}, status=status.HTTP_400_BAD_REQUEST)
    duplicate_qs = EmployeeAccountsProfile.objects.all()
    if employee_id:
        duplicate_qs = duplicate_qs.filter(employee_id=employee_id)
    else:
        duplicate_qs = duplicate_qs.filter(employee_name__iexact=employee_name)
    if duplicate_qs.exists():
        return Response({'success': False, 'error': 'هذا الموظف موجود بالفعل، استخدم تعديل بدلاً من إضافة سجل جديد'}, status=status.HTTP_400_BAD_REQUEST)
    row = {
        'id': data_id,
        'employee_id': employee_id,
        'employee_name': employee_name,
        'hourly_rate': _safe_float(data.get('hourly_rate', 0)),
        'monthly_hours': int(data.get('monthly_hours') or 176),
        'grace_minutes': int(data.get('grace_minutes') or 15),
        'overtime_normal_multiplier': _safe_float(data.get('overtime_normal_multiplier', 1.25), 1.25),
        'overtime_holiday_multiplier': _safe_float(data.get('overtime_holiday_multiplier', 1.5), 1.5),
        'work_start_hour': data.get('work_start_hour') or '09:00',
        'work_hours_per_day': _safe_float(data.get('work_hours_per_day', 8), 8),
        'is_active': bool(data.get('is_active', True)),
        'created_at': now,
        'updated_at': now,
    }
    try:
        EmployeeAccountsProfile.objects.create(**row)
        return Response({'success': True, 'id': data_id}, status=status.HTTP_201_CREATED)
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['GET', 'PATCH', 'PUT', 'DELETE'])
@permission_classes([IsAuthenticated])
def employee_profile_detail(request, pk):
    if request.method == 'GET':
        try:
            return Response(_profile_to_dict(EmployeeAccountsProfile.objects.get(id=pk)))
        except EmployeeAccountsProfile.DoesNotExist:
            return Response(None)
    if request.method == 'DELETE':
        try:
            EmployeeAttendanceLog.objects.filter(employee_profile_id=pk).delete()
            EmployeeCompensation.objects.filter(employee_profile_id=pk).delete()
            EmployeePayrollLine.objects.filter(employee_profile_id=pk).delete()
            EmployeeAccountsProfile.objects.filter(id=pk).delete()
            return Response({'success': True})
        except Exception as e:
            return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    data = dict(request.data)
    updates = {'updated_at': timezone.now()}
    if 'employee_id' in data: updates['employee_id'] = str(data.get('employee_id', '') or '').strip()
    if 'employee_name' in data: updates['employee_name'] = str(data.get('employee_name', '') or '').strip()
    if 'hourly_rate' in data: updates['hourly_rate'] = _safe_float(data.get('hourly_rate', 0))
    if 'monthly_hours' in data: updates['monthly_hours'] = int(data.get('monthly_hours') or 176)
    if 'grace_minutes' in data: updates['grace_minutes'] = int(data.get('grace_minutes') or 15)
    if 'overtime_normal_multiplier' in data: updates['overtime_normal_multiplier'] = _safe_float(data.get('overtime_normal_multiplier', 1.25), 1.25)
    if 'overtime_holiday_multiplier' in data: updates['overtime_holiday_multiplier'] = _safe_float(data.get('overtime_holiday_multiplier', 1.5), 1.5)
    if 'work_start_hour' in data: updates['work_start_hour'] = data.get('work_start_hour') or '09:00'
    if 'work_hours_per_day' in data: updates['work_hours_per_day'] = _safe_float(data.get('work_hours_per_day', 8), 8)
    if 'is_active' in data: updates['is_active'] = bool(data.get('is_active'))
    try:
        check_id = (updates.get('employee_id') or '').strip()
        check_name = (updates.get('employee_name') or '').strip()
        if check_id:
            if EmployeeAccountsProfile.objects.exclude(id=pk).filter(employee_id=check_id).exists():
                return Response({'success': False, 'error': 'رقم الموظف مستخدم بالفعل'}, status=status.HTTP_400_BAD_REQUEST)
        elif check_name:
            if EmployeeAccountsProfile.objects.exclude(id=pk).filter(employee_name__iexact=check_name).exists():
                return Response({'success': False, 'error': 'اسم الموظف موجود بالفعل'}, status=status.HTTP_400_BAD_REQUEST)
        EmployeeAccountsProfile.objects.filter(id=pk).update(**updates)
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def employee_attendance_logs(request):
    if request.method == 'GET':
        search = request.query_params.get('search', '').strip()
        qs = EmployeeAttendanceLog.objects.all().order_by('-work_date', '-updated_at')
        if search:
            qs = qs.filter(Q(employee_name__icontains=search) | Q(employee_id__icontains=search) | Q(work_date__icontains=search))
        return Response([_attendance_to_dict(r) for r in qs])

    data = dict(request.data)
    data_id = data.get('id') or str(uuid.uuid4())
    profile_id = data.get('employee_profile_id')
    employee_id = data.get('employee_id', '')
    work_date = data.get('work_date', '')
    if work_date and (profile_id or employee_id):
        duplicate_qs = EmployeeAttendanceLog.objects.filter(work_date=work_date)
        if profile_id:
            duplicate_qs = duplicate_qs.filter(employee_profile_id=profile_id)
        else:
            duplicate_qs = duplicate_qs.filter(employee_id=employee_id)
        if duplicate_qs.exists():
            return Response({'success': False, 'error': 'يوجد سجل حضور بنفس التاريخ لهذا الموظف بالفعل'}, status=status.HTTP_400_BAD_REQUEST)

    in_min = _parse_hhmm_to_minutes(data.get('check_in_time', ''))
    out_min = _parse_hhmm_to_minutes(data.get('check_out_time', ''))
    if out_min is not None and in_min is None:
        return Response({'success': False, 'error': 'لا يمكن إدخال وقت الانصراف بدون وقت حضور'}, status=status.HTTP_400_BAD_REQUEST)
    if in_min is not None and out_min is not None and out_min <= in_min:
        return Response({'success': False, 'error': 'وقت الانصراف يجب أن يكون بعد وقت الحضور'}, status=status.HTTP_400_BAD_REQUEST)

    profile = None
    if profile_id:
        try:
            p = EmployeeAccountsProfile.objects.get(id=profile_id)
            profile = _profile_to_dict(p)
        except Exception:
            profile = None
    if not profile:
        profile = {'grace_minutes': 15}
    holiday_dates = set(EmployeeHoliday.objects.filter(is_weekly_off=False).values_list('holiday_date', flat=True))
    weekly_off_days = set(EmployeeHoliday.objects.filter(is_weekly_off=True).values_list('weekday', flat=True))
    metrics = _compute_attendance_metrics(profile, data.get('work_date', ''), data.get('check_in_time', ''), data.get('check_out_time', ''), holiday_dates, weekly_off_days)
    now = timezone.now()
    row = {
        'id': data_id,
        'employee_profile_id': profile_id or '',
        'employee_id': data.get('employee_id', ''),
        'employee_name': data.get('employee_name', ''),
        'work_date': data.get('work_date', ''),
        'check_in_time': data.get('check_in_time', ''),
        'check_out_time': data.get('check_out_time', ''),
        'worked_minutes': metrics['worked_minutes'],
        'late_minutes': metrics['late_minutes'],
        'overtime_minutes_normal': metrics['overtime_minutes_normal'],
        'overtime_minutes_holiday': metrics['overtime_minutes_holiday'],
        'absent_days': metrics['absent_days'],
        'notes': data.get('notes', ''),
        'created_at': now,
        'updated_at': now,
    }
    try:
        EmployeeAttendanceLog.objects.create(**row)
        return Response({'success': True, 'id': data_id}, status=status.HTTP_201_CREATED)
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['GET', 'PATCH', 'PUT'])
@permission_classes([IsAuthenticated])
def employee_attendance_log_detail(request, pk):
    if request.method == 'GET':
        try:
            return Response(_attendance_to_dict(EmployeeAttendanceLog.objects.get(id=pk)))
        except EmployeeAttendanceLog.DoesNotExist:
            return Response(None)
    data = dict(request.data)
    updates = {'updated_at': timezone.now()}
    editable = ['employee_profile_id', 'employee_id', 'employee_name', 'work_date', 'check_in_time', 'check_out_time', 'notes']
    for k in editable:
        if k in data:
            updates[k] = data.get(k, '')
    profile = {'grace_minutes': 15}
    if updates.get('employee_profile_id'):
        try:
            profile = _profile_to_dict(EmployeeAccountsProfile.objects.get(id=updates.get('employee_profile_id')))
        except Exception:
            pass
    work_date = updates.get('work_date')
    check_in = updates.get('check_in_time')
    check_out = updates.get('check_out_time')
    existing = EmployeeAttendanceLog.objects.filter(id=pk).first()
    if existing:
        in_min = _parse_hhmm_to_minutes(check_in if check_in is not None else existing.check_in_time)
        out_min = _parse_hhmm_to_minutes(check_out if check_out is not None else existing.check_out_time)
        if out_min is not None and in_min is None:
            return Response({'success': False, 'error': 'لا يمكن إدخال وقت الانصراف بدون وقت حضور'}, status=status.HTTP_400_BAD_REQUEST)
        if in_min is not None and out_min is not None and out_min <= in_min:
            return Response({'success': False, 'error': 'وقت الانصراف يجب أن يكون بعد وقت الحضور'}, status=status.HTTP_400_BAD_REQUEST)
        metrics = _compute_attendance_metrics(
            profile,
            work_date if work_date is not None else existing.work_date,
            check_in if check_in is not None else existing.check_in_time,
            check_out if check_out is not None else existing.check_out_time,
            set(EmployeeHoliday.objects.filter(is_weekly_off=False).values_list('holiday_date', flat=True)),
            set(EmployeeHoliday.objects.filter(is_weekly_off=True).values_list('weekday', flat=True)),
        )
        updates['worked_minutes'] = metrics['worked_minutes']
        updates['late_minutes'] = metrics['late_minutes']
        updates['overtime_minutes_normal'] = metrics['overtime_minutes_normal']
        updates['overtime_minutes_holiday'] = metrics['overtime_minutes_holiday']
        updates['absent_days'] = metrics['absent_days']
    try:
        EmployeeAttendanceLog.objects.filter(id=pk).update(**updates)
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def employee_compensations(request):
    if request.method == 'GET':
        search = request.query_params.get('search', '').strip()
        qs = EmployeeCompensation.objects.all().order_by('-comp_date', '-updated_at')
        if search:
            qs = qs.filter(Q(employee_name__icontains=search) | Q(employee_id__icontains=search) | Q(comp_type__icontains=search))
        return Response([_comp_to_dict(r) for r in qs])
    data = dict(request.data)
    data_id = data.get('id') or str(uuid.uuid4())
    now = timezone.now()
    row = {
        'id': data_id,
        'employee_profile_id': data.get('employee_profile_id', ''),
        'employee_id': data.get('employee_id', ''),
        'employee_name': data.get('employee_name', ''),
        'comp_date': data.get('comp_date', ''),
        'comp_type': data.get('comp_type', ''),
        'amount': _safe_float(data.get('amount', 0)),
        'notes': data.get('notes', ''),
        'created_at': now,
        'updated_at': now,
    }
    try:
        EmployeeCompensation.objects.create(**row)
        return Response({'success': True, 'id': data_id}, status=status.HTTP_201_CREATED)
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['GET', 'PATCH', 'PUT', 'DELETE'])
@permission_classes([IsAuthenticated])
def employee_compensation_detail(request, pk):
    if request.method == 'GET':
        try:
            return Response(_comp_to_dict(EmployeeCompensation.objects.get(id=pk)))
        except EmployeeCompensation.DoesNotExist:
            return Response(None)
    if request.method == 'DELETE':
        try:
            EmployeeCompensation.objects.filter(id=pk).delete()
            return Response({'success': True})
        except Exception as e:
            return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    data = dict(request.data)
    updates = {'updated_at': timezone.now()}
    for k in ['employee_profile_id', 'employee_id', 'employee_name', 'comp_date', 'comp_type', 'notes']:
        if k in data:
            updates[k] = data.get(k, '')
    if 'amount' in data:
        updates['amount'] = _safe_float(data.get('amount', 0))
    try:
        EmployeeCompensation.objects.filter(id=pk).update(**updates)
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def employee_holidays(request):
    if request.method == 'GET':
        return Response([_holiday_to_dict(r) for r in EmployeeHoliday.objects.all().order_by('-holiday_date', '-updated_at')])
    data = dict(request.data)
    data_id = data.get('id') or str(uuid.uuid4())
    now = timezone.now()
    row = {
        'id': data_id,
        'holiday_date': data.get('holiday_date', ''),
        'name': data.get('name', ''),
        'is_weekly_off': bool(data.get('is_weekly_off', False)),
        'weekday': data.get('weekday'),
        'created_at': now,
        'updated_at': now,
    }
    try:
        EmployeeHoliday.objects.create(**row)
        return Response({'success': True, 'id': data_id}, status=status.HTTP_201_CREATED)
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['GET', 'PATCH', 'PUT', 'DELETE'])
@permission_classes([IsAuthenticated])
def employee_holiday_detail(request, pk):
    if request.method == 'GET':
        try:
            return Response(_holiday_to_dict(EmployeeHoliday.objects.get(id=pk)))
        except EmployeeHoliday.DoesNotExist:
            return Response(None)
    if request.method == 'DELETE':
        try:
            EmployeeHoliday.objects.filter(id=pk).delete()
            return Response({'success': True})
        except Exception as e:
            return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    data = dict(request.data)
    updates = {'updated_at': timezone.now()}
    for k in ['holiday_date', 'name', 'weekday']:
        if k in data:
            updates[k] = data.get(k)
    if 'is_weekly_off' in data:
        updates['is_weekly_off'] = bool(data.get('is_weekly_off'))
    try:
        EmployeeHoliday.objects.filter(id=pk).update(**updates)
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


def _custody_to_dict(rec):
    return {
        'id': rec.id,
        'employee_name': rec.employee_name or '',
        'amount': _safe_float(rec.amount),
        'purpose': rec.purpose or '',
        'custody_date': rec.custody_date or '',
        'return_date': rec.return_date or '',
        'status': rec.status or 'active',
        'branch': rec.branch or '',
        'created_by_username': rec.created_by_username or '',
        'created_at': rec.created_at,
        'updated_at': rec.updated_at,
    }


def _ensure_employee_custody_table():
    """ينشئ جدول عهد الموظف إن لم يكن موجوداً."""
    sql = '''
        CREATE TABLE IF NOT EXISTS employee_custody_records (
            id VARCHAR(36) PRIMARY KEY,
            employee_name VARCHAR(255),
            amount DECIMAL(12,2) DEFAULT 0,
            purpose TEXT,
            custody_date VARCHAR(20),
            return_date VARCHAR(20),
            status VARCHAR(20) DEFAULT 'active',
            branch VARCHAR(20),
            created_by_user_id VARCHAR(36),
            created_by_username VARCHAR(255),
            created_at TIMESTAMP,
            updated_at TIMESTAMP
        )
    '''
    with connection.cursor() as cursor:
        cursor.execute(sql)


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def employee_custody_records(request):
    try:
        _ensure_employee_custody_table()
    except Exception:
        pass
    if request.method == 'GET':
        branch = request.query_params.get('branch', '').strip() or None
        custody_status = request.query_params.get('status', '').strip().lower()
        qs = EmployeeCustodyRecord.objects.all().order_by('-custody_date', '-updated_at')
        if branch and branch in VALID_DATA_BRANCH_SLUGS:
            qs = qs.filter(branch=branch)
        if custody_status in ('active', 'returned'):
            qs = qs.filter(status=custody_status)
        return Response([_custody_to_dict(r) for r in qs])
    data = dict(request.data)
    ctx = _user_context_from_data(data)
    data_id = data.get('id') or str(uuid.uuid4())
    now = timezone.now()
    row = {
        'id': data_id,
        'employee_name': (data.get('employee_name') or '').strip(),
        'amount': _safe_float(data.get('amount', 0)),
        'purpose': (data.get('purpose') or '').strip(),
        'custody_date': (data.get('custody_date') or now.date().isoformat()),
        'return_date': '',
        'status': 'active',
        'branch': ctx.get('branch') or '',
        'created_by_user_id': ctx.get('created_by_user_id') or '',
        'created_by_username': ctx.get('created_by_username') or '',
        'created_at': now,
        'updated_at': now,
    }
    if not row['employee_name']:
        return Response({'success': False, 'error': 'اسم الموظف مطلوب'}, status=status.HTTP_400_BAD_REQUEST)
    if row['amount'] <= 0:
        return Response({'success': False, 'error': 'المبلغ يجب أن يكون أكبر من صفر'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        EmployeeCustodyRecord.objects.create(**row)
        return Response({'success': True, 'id': data_id}, status=status.HTTP_201_CREATED)
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['GET', 'PATCH', 'PUT', 'DELETE'])
@permission_classes([IsAuthenticated])
def employee_custody_record_detail(request, pk):
    try:
        _ensure_employee_custody_table()
    except Exception:
        pass
    if request.method == 'GET':
        try:
            return Response(_custody_to_dict(EmployeeCustodyRecord.objects.get(id=pk)))
        except EmployeeCustodyRecord.DoesNotExist:
            return Response(None)
    if request.method == 'DELETE':
        try:
            EmployeeCustodyRecord.objects.filter(id=pk).delete()
            return Response({'success': True})
        except Exception as e:
            return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    data = dict(request.data)
    updates = {'updated_at': timezone.now()}
    for k in ['employee_name', 'purpose', 'custody_date', 'return_date', 'status']:
        if k in data:
            updates[k] = data.get(k, '')
    if 'amount' in data:
        updates['amount'] = _safe_float(data.get('amount', 0))
    if data.get('mark_returned'):
        updates['status'] = 'returned'
        updates['return_date'] = data.get('return_date') or timezone.now().date().isoformat()
    try:
        EmployeeCustodyRecord.objects.filter(id=pk).update(**updates)
        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


def _custody_account_to_dict(rec):
    return {
        'id': rec.id,
        'employee_profile_id': rec.employee_profile_id or '',
        'employee_id': rec.employee_id or '',
        'employee_name': rec.employee_name or '',
        'branch': rec.branch or '',
        'status': rec.status or 'open',
        'balance': _safe_float(rec.balance),
        'total_issued': _safe_float(rec.total_issued),
        'total_settled': _safe_float(rec.total_settled),
        'opened_at': rec.opened_at or '',
        'closed_at': rec.closed_at or '',
        'created_by_username': rec.created_by_username or '',
        'created_at': rec.created_at,
        'updated_at': rec.updated_at,
    }


def _custody_movement_to_dict(rec):
    return {
        'id': rec.id,
        'account_id': rec.account_id or '',
        'movement_type': rec.movement_type or '',
        'amount': _safe_float(rec.amount),
        'purpose': rec.purpose or '',
        'settlement_notes': rec.settlement_notes or '',
        'treasury_transaction_id': rec.treasury_transaction_id or '',
        'movement_date': rec.movement_date or '',
        'branch': rec.branch or '',
        'created_by_username': rec.created_by_username or '',
        'created_at': rec.created_at,
        'updated_at': rec.updated_at,
    }


def _ensure_employee_custody_v2_tables():
    with connection.cursor() as cursor:
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS employee_custody_accounts (
                id VARCHAR(36) PRIMARY KEY,
                employee_profile_id VARCHAR(36),
                employee_id VARCHAR(50),
                employee_name VARCHAR(255),
                branch VARCHAR(20),
                status VARCHAR(20) DEFAULT 'open',
                balance DECIMAL(12,2) DEFAULT 0,
                total_issued DECIMAL(12,2) DEFAULT 0,
                total_settled DECIMAL(12,2) DEFAULT 0,
                opened_at VARCHAR(20),
                closed_at VARCHAR(20),
                created_by_user_id VARCHAR(36),
                created_by_username VARCHAR(255),
                created_at TIMESTAMP,
                updated_at TIMESTAMP
            )
        ''')
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS employee_custody_movements (
                id VARCHAR(36) PRIMARY KEY,
                account_id VARCHAR(36),
                movement_type VARCHAR(20),
                amount DECIMAL(12,2) DEFAULT 0,
                purpose TEXT,
                settlement_notes TEXT,
                treasury_transaction_id VARCHAR(36),
                movement_date VARCHAR(20),
                branch VARCHAR(20),
                created_by_user_id VARCHAR(36),
                created_by_username VARCHAR(255),
                created_at TIMESTAMP,
                updated_at TIMESTAMP
            )
        ''')


def _resolve_custody_employee(data):
    profile_id = (data.get('employee_profile_id') or '').strip() or None
    employee_id = (data.get('employee_id') or '').strip() or None
    employee_name = (data.get('employee_name') or '').strip()
    if profile_id:
        profile = EmployeeAccountsProfile.objects.filter(id=profile_id).first()
        if profile:
            employee_name = (profile.employee_name or employee_name or '').strip()
            employee_id = profile.employee_id or employee_id
    return employee_name, employee_id, profile_id


def _find_open_custody_account(employee_name, profile_id, branch):
    qs = EmployeeCustodyAccount.objects.filter(status='open')
    if branch and branch in VALID_DATA_BRANCH_SLUGS:
        qs = qs.filter(branch=branch)
    if profile_id:
        account = qs.filter(employee_profile_id=profile_id).order_by('-updated_at').first()
        if account:
            return account
    if employee_name:
        return qs.filter(employee_name__iexact=employee_name.strip()).order_by('-updated_at').first()
    return None


def _create_custody_treasury_expense(data, ctx, amount, employee_name, purpose, movement_date):
    branch_filter = (data.get('branchFilter') or data.get('branch') or ctx.get('branch') or '').strip() or None
    treasury_balance = _treasury_current_balance(branch_filter)
    pm_raw = (data.get('payment_method') or 'cash').strip().lower()
    if accounts.is_account_code(pm_raw):
        error = _account_spend_error(pm_raw, amount, branch_filter)
        if error:
            return None, error
        pm = pm_raw
    else:
        client_money = _finance_client_money_remaining(branch_filter)
        if amount > round(treasury_balance + client_money, 2):
            return None, 'الرصيد الحالي في الخزنة لا يكفي لتنفيذ المصروف'
        pm = 'bank' if pm_raw == 'bank' else 'cash'
    category = (data.get('category') or '').strip() or f'عهدة موظف — {employee_name}'
    section = (data.get('section') or '').strip() or 'قسم العهدة'
    receipt_number = (data.get('receipt_number') or '').strip() or None
    notes_parts = [f'custody_issue|employee:{employee_name}']
    if purpose:
        notes_parts.append(f'purpose:{purpose}')
    notes = (data.get('notes') or '').strip() or ' | '.join(notes_parts)
    tx_id = data.get('treasury_transaction_id') or str(uuid.uuid4())
    now = timezone.now()
    balance_after = round(treasury_balance - amount, 2)
    row = {
        'id': tx_id,
        'transaction_type': 'expense',
        'amount': amount,
        'payment_method': pm,
        'section': section,
        'category': category,
        'notes': notes,
        'transaction_date': movement_date,
        'balance_after': balance_after,
        'receipt_number': receipt_number,
        'branch': ctx.get('branch') or '',
        'created_by_user_id': ctx.get('created_by_user_id') or '',
        'created_by_username': ctx.get('created_by_username') or '',
        'created_at': now,
        'updated_at': now,
    }
    TreasuryTransaction.objects.create(**row)
    return tx_id, None


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def employee_custody_accounts_list(request):
    try:
        _ensure_employee_custody_v2_tables()
        _cleanup_orphan_custody_accounts()
    except Exception:
        pass
    branch = request.query_params.get('branch', '').strip() or None
    custody_status = request.query_params.get('status', '').strip().lower()
    qs = EmployeeCustodyAccount.objects.all().order_by('-updated_at', '-opened_at')
    if branch and branch in VALID_DATA_BRANCH_SLUGS:
        qs = qs.filter(branch=branch)
    if custody_status in ('open', 'closed'):
        qs = qs.filter(status=custody_status)
    accounts = list(qs)
    account_ids = [a.id for a in accounts]
    settled_map = {}
    if account_ids:
        from django.db.models import Sum
        for row in EmployeeCustodyMovement.objects.filter(
            account_id__in=account_ids,
            movement_type__in=['return', 'settlement'],
        ).values('account_id').annotate(total=Sum('amount')):
            settled_map[row['account_id']] = round(_safe_float(row['total']), 2)

    def _account_dict(rec):
        d = _custody_account_to_dict(rec)
        from_moves = settled_map.get(rec.id)
        if from_moves is not None:
            d['total_settled'] = max(d['total_settled'], from_moves)
        return d

    return Response([_account_dict(r) for r in accounts])


def _treasury_tx_is_live_for_custody(tx):
    if not tx:
        return False
    if _is_record_cancelled(tx):
        return False
    if _safe_float(tx.amount) <= 0.001:
        return False
    return True


def _filter_custody_movements_for_display(movements):
    movements = list(movements or [])
    if not movements:
        return []
    treasury_ids = {
        (m.treasury_transaction_id or '').strip()
        for m in movements
        if (m.treasury_transaction_id or '').strip()
    }
    live_treasury = set()
    if treasury_ids:
        live_treasury = {
            str(tx.id)
            for tx in TreasuryTransaction.objects.filter(id__in=treasury_ids)
            if _treasury_tx_is_live_for_custody(tx)
        }
    issues = sorted(
        [m for m in movements if (m.movement_type or '').strip() == 'issue'],
        key=lambda m: (m.created_at, str(m.id)),
    )
    voided_issue_ids = set()
    for issue in issues:
        tid = (issue.treasury_transaction_id or '').strip()
        if tid and tid not in live_treasury:
            voided_issue_ids.add(issue.id)

    def _in_voided_cycle(mov):
        for issue in issues:
            if issue.id not in voided_issue_ids:
                continue
            next_issue = next((i for i in issues if i.created_at > issue.created_at), None)
            if mov.created_at >= issue.created_at:
                if not next_issue or mov.created_at < next_issue.created_at:
                    return True
        return False

    live_issues = [
        m for m in issues
        if _safe_float(m.amount) > 0
        and (
            not (m.treasury_transaction_id or '').strip()
            or str(m.treasury_transaction_id).strip() in live_treasury
        )
    ]

    visible = []
    for mov in movements:
        if _safe_float(mov.amount) <= 0:
            continue
        mtype = (mov.movement_type or '').strip()
        if mtype == 'issue':
            tid = (mov.treasury_transaction_id or '').strip()
            if tid and tid not in live_treasury:
                continue
        elif not live_issues or _in_voided_cycle(mov):
            continue
        visible.append(mov)
    return visible


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def employee_custody_account_movements(request, pk):
    try:
        _ensure_employee_custody_v2_tables()
    except Exception:
        pass
    qs = EmployeeCustodyMovement.objects.filter(account_id=pk, amount__gt=0).order_by('-movement_date', '-updated_at')
    visible = _filter_custody_movements_for_display(list(qs))
    return Response([_custody_movement_to_dict(r) for r in visible])


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def employee_custody_issue(request):
    try:
        _ensure_employee_custody_v2_tables()
    except Exception:
        pass
    data = dict(request.data)
    ctx = _user_context_from_data(data)
    employee_name, employee_id, profile_id = _resolve_custody_employee(data)
    amount = round(_safe_float(data.get('amount', 0)), 2)
    purpose = (data.get('purpose') or '').strip()
    movement_date = (data.get('movement_date') or timezone.now().date().isoformat()).strip()
    if not employee_name:
        return Response({'success': False, 'error': 'اسم الموظف مطلوب'}, status=status.HTTP_400_BAD_REQUEST)
    if amount <= 0:
        return Response({'success': False, 'error': 'المبلغ يجب أن يكون أكبر من صفر'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        with transaction.atomic():
            tx_id, tx_err = _create_custody_treasury_expense(data, ctx, amount, employee_name, purpose, movement_date)
            if tx_err:
                return Response({'success': False, 'error': tx_err}, status=status.HTTP_400_BAD_REQUEST)
            now = timezone.now()
            account = _find_open_custody_account(employee_name, profile_id, ctx.get('branch'))
            if not account:
                account = EmployeeCustodyAccount.objects.create(
                    id=str(uuid.uuid4()),
                    employee_profile_id=profile_id or '',
                    employee_id=employee_id or '',
                    employee_name=employee_name,
                    branch=ctx.get('branch') or '',
                    status='open',
                    balance=amount,
                    total_issued=amount,
                    total_settled=0,
                    opened_at=movement_date,
                    closed_at='',
                    created_by_user_id=ctx.get('created_by_user_id') or '',
                    created_by_username=ctx.get('created_by_username') or '',
                    created_at=now,
                    updated_at=now,
                )
            else:
                account.balance = round(_safe_float(account.balance) + amount, 2)
                account.total_issued = round(_safe_float(account.total_issued) + amount, 2)
                account.updated_at = now
                if profile_id and not account.employee_profile_id:
                    account.employee_profile_id = profile_id
                if employee_id and not account.employee_id:
                    account.employee_id = employee_id
                account.save(update_fields=['balance', 'total_issued', 'employee_profile_id', 'employee_id', 'updated_at'])
            movement_id = str(uuid.uuid4())
            EmployeeCustodyMovement.objects.create(
                id=movement_id,
                account_id=account.id,
                movement_type='issue',
                amount=amount,
                purpose=purpose,
                settlement_notes='',
                treasury_transaction_id=tx_id,
                movement_date=movement_date,
                branch=ctx.get('branch') or '',
                created_by_user_id=ctx.get('created_by_user_id') or '',
                created_by_username=ctx.get('created_by_username') or '',
                created_at=now,
                updated_at=now,
            )
            return Response({
                'success': True,
                'account_id': account.id,
                'movement_id': movement_id,
                'treasury_transaction_id': tx_id,
                'balance': _safe_float(account.balance),
            }, status=status.HTTP_201_CREATED)
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def employee_custody_settle(request):
    try:
        _ensure_employee_custody_v2_tables()
    except Exception:
        pass
    data = dict(request.data)
    ctx = _user_context_from_data(data)
    account_id = (data.get('account_id') or '').strip()
    settlement_type = (data.get('settlement_type') or 'full').strip().lower()
    settlement_notes = (data.get('settlement_notes') or '').strip()
    settlement_date = (data.get('settlement_date') or timezone.now().date().isoformat()).strip()
    if not account_id:
        return Response({'success': False, 'error': 'حساب العهدة مطلوب'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        account = EmployeeCustodyAccount.objects.get(id=account_id)
    except EmployeeCustodyAccount.DoesNotExist:
        return Response({'success': False, 'error': 'حساب العهدة غير موجود'}, status=status.HTTP_404_NOT_FOUND)
    if (account.status or 'open') != 'open':
        return Response({'success': False, 'error': 'حساب العهدة مغلق بالفعل'}, status=status.HTTP_400_BAD_REQUEST)
    balance = round(_safe_float(account.balance), 2)
    if balance <= 0:
        return Response({'success': False, 'error': 'لا يوجد رصيد عهدة للتسوية'}, status=status.HTTP_400_BAD_REQUEST)
    if settlement_type == 'full':
        settle_amount = balance
    else:
        settle_amount = round(_safe_float(data.get('amount', 0)), 2)
    if settle_amount <= 0:
        return Response({'success': False, 'error': 'مبلغ التسوية يجب أن يكون أكبر من صفر'}, status=status.HTTP_400_BAD_REQUEST)
    if settle_amount > balance:
        return Response({'success': False, 'error': 'مبلغ التسوية أكبر من رصيد العهدة'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        with transaction.atomic():
            now = timezone.now()
            new_balance = round(balance - settle_amount, 2)
            new_settled = round(_safe_float(account.total_settled) + settle_amount, 2)
            account.balance = new_balance
            account.total_settled = new_settled
            account.updated_at = now
            if new_balance <= 0:
                account.status = 'closed'
                account.closed_at = settlement_date
                account.balance = 0
            account.save(update_fields=['balance', 'total_settled', 'status', 'closed_at', 'updated_at'])
            movement_id = str(uuid.uuid4())
            EmployeeCustodyMovement.objects.create(
                id=movement_id,
                account_id=account.id,
                movement_type='settlement',
                amount=settle_amount,
                purpose='',
                settlement_notes=settlement_notes,
                treasury_transaction_id='',
                movement_date=settlement_date,
                branch=ctx.get('branch') or account.branch or '',
                created_by_user_id=ctx.get('created_by_user_id') or '',
                created_by_username=ctx.get('created_by_username') or '',
                created_at=now,
                updated_at=now,
            )
            return Response({
                'success': True,
                'movement_id': movement_id,
                'balance': _safe_float(account.balance),
                'status': account.status or 'open',
            })
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


def _reduce_custody_treasury_issue_amounts(account_id, reduce_by):
    remaining = round(_safe_float(reduce_by), 2)
    if remaining <= 0:
        return 0
    issues = EmployeeCustodyMovement.objects.filter(
        account_id=account_id,
        movement_type='issue',
    ).exclude(treasury_transaction_id='').order_by('-movement_date', '-updated_at')
    reduced_total = 0
    now = timezone.now()
    for mov in issues:
        if remaining <= 0:
            break
        mov_amt = round(_safe_float(mov.amount), 2)
        if mov_amt <= 0:
            continue
        cut = min(remaining, mov_amt)
        new_mov_amt = round(mov_amt - cut, 2)
        tx_id = (mov.treasury_transaction_id or '').strip()
        if tx_id:
            try:
                tx = TreasuryTransaction.objects.get(id=tx_id)
                new_tx_amt = round(max(0, _safe_float(tx.amount) - cut), 2)
                if new_tx_amt > 0:
                    tx.amount = new_tx_amt
                    tx.updated_at = now
                    tx.save(update_fields=['amount', 'updated_at'])
            except TreasuryTransaction.DoesNotExist:
                pass
        mov.amount = new_mov_amt
        mov.updated_at = now
        mov.save(update_fields=['amount', 'updated_at'])
        remaining = round(remaining - cut, 2)
        reduced_total = round(reduced_total + cut, 2)
    return reduced_total


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def employee_custody_return(request):
    try:
        _ensure_employee_custody_v2_tables()
    except Exception:
        pass
    data = dict(request.data)
    ctx = _user_context_from_data(data)
    employee_name, employee_id, profile_id = _resolve_custody_employee(data)
    amount = round(_safe_float(data.get('amount', 0)), 2)
    purpose = (data.get('purpose') or data.get('notes') or '').strip()
    movement_date = (data.get('movement_date') or timezone.now().date().isoformat()).strip()
    if not employee_name:
        return Response({'success': False, 'error': 'اسم الموظف مطلوب'}, status=status.HTTP_400_BAD_REQUEST)
    if amount <= 0:
        return Response({'success': False, 'error': 'المبلغ يجب أن يكون أكبر من صفر'}, status=status.HTTP_400_BAD_REQUEST)
    account = _find_open_custody_account(employee_name, profile_id, ctx.get('branch'))
    if not account:
        return Response({'success': False, 'error': 'لا يوجد حساب عهدة مفتوح لهذا الموظف'}, status=status.HTTP_400_BAD_REQUEST)
    balance = round(_safe_float(account.balance), 2)
    if amount > balance:
        return Response({'success': False, 'error': 'مبلغ رد العهدة أكبر من رصيد العهدة القائم'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        with transaction.atomic():
            now = timezone.now()
            new_balance = round(balance - amount, 2)
            new_settled = round(_safe_float(account.total_settled) + amount, 2)
            account.balance = new_balance
            account.total_settled = new_settled
            account.updated_at = now
            account.save(update_fields=['balance', 'total_settled', 'updated_at'])
            movement_id = str(uuid.uuid4())
            EmployeeCustodyMovement.objects.create(
                id=movement_id,
                account_id=account.id,
                movement_type='return',
                amount=amount,
                purpose=purpose,
                settlement_notes='',
                treasury_transaction_id='',
                movement_date=movement_date,
                branch=ctx.get('branch') or account.branch or '',
                created_by_user_id=ctx.get('created_by_user_id') or '',
                created_by_username=ctx.get('created_by_username') or '',
                created_at=now,
                updated_at=now,
            )
            return Response({
                'success': True,
                'account_id': account.id,
                'movement_id': movement_id,
                'balance': new_balance,
                'balance_before': balance,
                'returned_amount': amount,
                'remainder': new_balance,
                'total_settled': new_settled,
            }, status=status.HTTP_201_CREATED)
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def employee_custody_adjust_remainder(request):
    try:
        _ensure_employee_custody_v2_tables()
    except Exception:
        pass
    data = dict(request.data)
    account_id = (data.get('account_id') or '').strip()
    if not account_id:
        return Response({'success': False, 'error': 'حساب العهدة مطلوب'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        account = EmployeeCustodyAccount.objects.get(id=account_id)
    except EmployeeCustodyAccount.DoesNotExist:
        return Response({'success': False, 'error': 'حساب العهدة غير موجود'}, status=status.HTTP_404_NOT_FOUND)
    remainder = round(_safe_float(data.get('amount', account.balance)), 2)
    balance = round(_safe_float(account.balance), 2)
    if remainder <= 0:
        return Response({'success': False, 'error': 'لا يوجد مبلغ متبقي للرد للخزنة'}, status=status.HTTP_400_BAD_REQUEST)
    if remainder > balance:
        return Response({'success': False, 'error': 'المبلغ المتبقي أكبر من رصيد العهدة'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        with transaction.atomic():
            reduced = _reduce_custody_treasury_issue_amounts(account_id, remainder)
            if reduced <= 0:
                return Response({'success': False, 'error': 'تعذر تعديل حركة صرف العهدة في الخزنة'}, status=status.HTTP_400_BAD_REQUEST)
            now = timezone.now()
            new_balance = round(balance - reduced, 2)
            new_issued = round(max(0, _safe_float(account.total_issued) - reduced), 2)
            account.total_issued = new_issued
            account.updated_at = now
            if new_balance <= 0:
                account.balance = 0
                account.status = 'closed'
                account.closed_at = (data.get('settlement_date') or timezone.now().date().isoformat()).strip()
            account.save(update_fields=['balance', 'total_issued', 'status', 'closed_at', 'updated_at'])
            return Response({
                'success': True,
                'balance': _safe_float(account.balance),
                'total_issued': new_issued,
                'treasury_adjusted': reduced,
                'status': account.status or 'open',
            })
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def employee_payroll_cycles(request):
    return Response([_payroll_cycle_to_dict(r) for r in EmployeePayrollCycle.objects.all().order_by('-cycle_month', '-updated_at')])


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def employee_payroll_cycle_lines(request, pk):
    lines = EmployeePayrollLine.objects.filter(payroll_cycle_id=pk).order_by('employee_name')
    return Response([_payroll_line_to_dict(r) for r in lines])


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def employee_payroll_compute(request):
    data = dict(request.data)
    cycle_month = data.get('cycle_month', '')
    period_start, period_end = _date_range_from_payload(cycle_month, data.get('period_start'), data.get('period_end'))
    cycle_month = cycle_month or period_start[:7]
    now = timezone.now()

    cycle = EmployeePayrollCycle.objects.filter(cycle_month=cycle_month).first()
    if cycle and cycle.is_finalized:
        return Response({'success': False, 'error': 'تم تثبيت الدورة ولا يمكن إعادة الحساب'}, status=status.HTTP_400_BAD_REQUEST)
    if not cycle:
        cycle = EmployeePayrollCycle.objects.create(
            id=str(uuid.uuid4()),
            cycle_month=cycle_month,
            period_start=period_start,
            period_end=period_end,
            is_finalized=False,
            total_net=0,
            computed_at=now,
            created_at=now,
            updated_at=now,
        )
    else:
        EmployeePayrollLine.objects.filter(payroll_cycle_id=cycle.id).delete()
        cycle.period_start = period_start
        cycle.period_end = period_end
        cycle.computed_at = now
        cycle.updated_at = now
        cycle.save()

    holiday_dates_set = set(EmployeeHoliday.objects.filter(is_weekly_off=False).values_list('holiday_date', flat=True))
    weekly_off_weekdays = set(EmployeeHoliday.objects.filter(is_weekly_off=True).values_list('weekday', flat=True))

    def _count_work_days(start_str, end_str):
        try:
            d = datetime.strptime(start_str, "%Y-%m-%d").date()
            end = datetime.strptime(end_str, "%Y-%m-%d").date()
        except Exception:
            return 0
        count = 0
        while d <= end:
            is_off = (d.isoformat() in holiday_dates_set) or (d.weekday() in weekly_off_weekdays)
            if not is_off:
                count += 1
            d += timedelta(days=1)
        return count

    total_work_days = _count_work_days(period_start, period_end)

    try:
        month_first = datetime.strptime(period_start, "%Y-%m-%d").date().replace(day=1)
        if month_first.month == 12:
            month_last = datetime(month_first.year + 1, 1, 1).date() - timedelta(days=1)
        else:
            month_last = datetime(month_first.year, month_first.month + 1, 1).date() - timedelta(days=1)
        full_month_work_days = _count_work_days(month_first.isoformat(), month_last.isoformat())
    except Exception:
        full_month_work_days = total_work_days

    if full_month_work_days <= 0:
        full_month_work_days = total_work_days or 1
    proration = total_work_days / full_month_work_days

    profiles = EmployeeAccountsProfile.objects.filter(is_active=True)
    total_net = 0.0
    for p in profiles:
        profile = _profile_to_dict(p)
        hourly = _safe_float(profile.get('hourly_rate'), 0)
        month_hours = int(profile.get('monthly_hours') or 176)
        day_rate = hourly * 8
        mult_normal = _safe_float(profile.get('overtime_normal_multiplier'), 1.25)
        mult_holiday = _safe_float(profile.get('overtime_holiday_multiplier'), 1.5)

        attendances = EmployeeAttendanceLog.objects.filter(
            employee_profile_id=p.id,
            work_date__gte=period_start,
            work_date__lte=period_end,
        )
        late_minutes = sum([a.late_minutes or 0 for a in attendances])
        overtime_normal_mins = sum([a.overtime_minutes_normal or 0 for a in attendances])
        overtime_holiday_mins = sum([a.overtime_minutes_holiday or 0 for a in attendances])
        partial_absent = sum([_safe_float(a.absent_days) for a in attendances])
        attended_dates = set(a.work_date for a in attendances if a.check_in_time)
        unrecorded_absent = max(0, total_work_days - len(attended_dates))
        absent_days = partial_absent + unrecorded_absent

        comps = EmployeeCompensation.objects.filter(
            employee_profile_id=p.id,
            comp_date__gte=period_start,
            comp_date__lte=period_end,
        )
        bonuses = sum([_safe_float(c.amount) for c in comps if c.comp_type in ['bonus', 'addition']])
        deductions = sum([_safe_float(c.amount) for c in comps if c.comp_type == 'deduction'])
        advances = sum([_safe_float(c.amount) for c in comps if c.comp_type == 'advance'])

        full_base = hourly * month_hours
        base_salary = round(full_base * proration, 2)
        overtime_normal = (overtime_normal_mins / 60.0) * hourly * mult_normal
        overtime_holiday = (overtime_holiday_mins / 60.0) * hourly * mult_holiday
        late_deduction = (late_minutes / 60.0) * hourly
        absence_deduction = absent_days * day_rate
        manual_additions = bonuses
        manual_deductions = deductions
        net_salary = base_salary + overtime_normal + overtime_holiday + manual_additions - (late_deduction + absence_deduction + manual_deductions + advances)
        total_net += net_salary

        EmployeePayrollLine.objects.create(
            id=str(uuid.uuid4()),
            payroll_cycle_id=cycle.id,
            employee_profile_id=p.id,
            employee_id=p.employee_id,
            employee_name=p.employee_name,
            base_salary=base_salary,
            overtime_normal=overtime_normal,
            overtime_holiday=overtime_holiday,
            late_deduction=late_deduction,
            absence_deduction=absence_deduction,
            manual_additions=manual_additions,
            manual_deductions=manual_deductions,
            advances=advances,
            net_salary=net_salary,
            summary_json=json.dumps({
                'period_start': period_start,
                'period_end': period_end,
                'full_month_work_days': full_month_work_days,
                'total_work_days': total_work_days,
                'proration': round(proration, 4),
                'worked_days': len(attended_dates),
                'late_minutes': late_minutes,
                'overtime_minutes_normal': overtime_normal_mins,
                'overtime_minutes_holiday': overtime_holiday_mins,
                'absent_days': absent_days,
                'unrecorded_absent': unrecorded_absent,
                'partial_absent': partial_absent,
            }, ensure_ascii=False),
            created_at=now,
            updated_at=now,
        )

    cycle.total_net = total_net
    cycle.computed_at = now
    cycle.updated_at = now
    cycle.save()
    lines = EmployeePayrollLine.objects.filter(payroll_cycle_id=cycle.id).order_by('employee_name')
    return Response({'success': True, 'cycle': _payroll_cycle_to_dict(cycle), 'lines': [_payroll_line_to_dict(r) for r in lines]})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def employee_payroll_finalize(request, pk):
    try:
        cycle = EmployeePayrollCycle.objects.get(id=pk)
    except EmployeePayrollCycle.DoesNotExist:
        return Response({'success': False, 'error': 'الدورة غير موجودة'}, status=status.HTTP_404_NOT_FOUND)
    cycle.is_finalized = True
    cycle.updated_at = timezone.now()
    cycle.save()
    return Response({'success': True})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def employee_payroll_reopen(request, pk):
    try:
        cycle = EmployeePayrollCycle.objects.get(id=pk)
    except EmployeePayrollCycle.DoesNotExist:
        return Response({'success': False, 'error': 'الدورة غير موجودة'}, status=status.HTTP_404_NOT_FOUND)
    cycle.is_finalized = False
    cycle.updated_at = timezone.now()
    cycle.save()
    return Response({'success': True})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def employee_punch_upload(request):
    """رفع ملف البصمة (Punch Time Excel) - يحسب الساعات والتأخير والخصم والراتب"""
    import io
    try:
        import msoffcrypto
        import pandas as pd
    except ImportError:
        return Response({'success': False, 'error': 'تثبيت المكتبات: pip install msoffcrypto-tool openpyxl pandas'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    try:
        __import__('_cffi_backend')
    except ImportError:
        return Response({
            'success': False,
            'error': (
                'الخادم يفتقد امتداد cffi (_cffi_backend) المطلوب لفك تشفير Excel. '
                'نفّذ: pip install --upgrade "cffi>=1.15.1" "cryptography>=42" ثم أعد تشغيل التطبيق.'
            ),
        }, status=status.HTTP_503_SERVICE_UNAVAILABLE)

    if 'file' not in request.FILES:
        return Response({'success': False, 'error': 'يرجى رفع ملف Excel'}, status=status.HTTP_400_BAD_REQUEST)

    uploaded = request.FILES['file']
    pw_raw = (request.POST.get('password') or '').strip()
    password = pw_raw or 'Tasaheal@1992'
    save_attendance = (request.POST.get('save_attendance') or '').lower() in ('1', 'true', 'yes')
    skip_decrypt = (pw_raw or '').lower() == 'none'  # password=none = ملف غير مشفر (للاختبار)

    try:
        content = uploaded.read()
        decrypted = io.BytesIO()
        if skip_decrypt:
            decrypted.write(content)
            decrypted.seek(0)
        else:
            try:
                bio = io.BytesIO(content)
                office = msoffcrypto.OfficeFile(bio)
                office.load_key(password=password)
                office.decrypt(decrypted)
                decrypted.seek(0)
            except Exception as e:
                err_msg = str(e)
                if '_cffi_backend' in err_msg or 'No module named' in err_msg and 'cffi' in err_msg.lower():
                    return Response({
                        'success': False,
                        'error': (
                            'الخادم يفتقد مكتبة فك التشفير (cffi/cryptography). '
                            'على السيرفر داخل بيئة المشروع نفّذ: pip install --upgrade cffi cryptography '
                            'ثم أعد تشغيل gunicorn/uwsgi. (لملف غير مشفر أرسل password=none في الطلب.)'
                        ),
                    }, status=status.HTTP_503_SERVICE_UNAVAILABLE)
                return Response({'success': False, 'error': f'فشل فك تشفير الملف. تأكد من كلمة المرور: {e}'}, status=status.HTTP_400_BAD_REQUEST)

        xl = pd.ExcelFile(decrypted)
        sheet_name = xl.sheet_names[0] if xl.sheet_names else None
        if not sheet_name:
            return Response({'success': False, 'error': 'الملف فارغ'}, status=status.HTTP_400_BAD_REQUEST)

        decrypted.seek(0)
        df = pd.read_excel(decrypted, sheet_name=sheet_name, header=None)

        from collections import defaultdict

        year = 2025
        m = re.search(r'20\d{2}', str(sheet_name))
        if m:
            year = int(m.group(0)[:4])

        if df.shape[0] < 2:
            return Response({'success': False, 'error': 'الملف لا يحتوي على بيانات كافية'}, status=status.HTTP_400_BAD_REQUEST)

        # شكل (أ): أعمدة تواريخ بصيغة شهر-يوم في الصف مثل 12-1, 12-2 …
        header_row_idx = None
        date_cols = []
        for row_idx in range(min(5, df.shape[0])):
            header_row = df.iloc[row_idx]
            date_cols = []
            for c in range(3, min(df.shape[1], 35)):
                val = header_row.iloc[c]
                if pd.isna(val):
                    continue
                s = str(val).strip()
                if re.match(r'\d{1,2}-\d{1,2}', s):
                    parts = s.split('-')
                    if len(parts) == 2:
                        try:
                            month, day = int(parts[0]), int(parts[1])
                            if 1 <= month <= 12 and 1 <= day <= 31:
                                date_cols.append((c, f"{year}-{month:02d}-{day:02d}"))
                        except (ValueError, TypeError):
                            pass
            if date_cols:
                header_row_idx = row_idx
                break

        def _norm_punch_hdr_cell(v):
            if pd.isna(v):
                return ''
            return re.sub(r'\s+', ' ', str(v).strip().lower())

        def _detect_long_punch_sheet(dfm):
            """شكل (ب): Total Punches — عمود Date + Punch Records (14:08, 17:32, …)."""
            ncols = dfm.shape[1]
            for row_idx in range(min(30, dfm.shape[0])):
                hdrs = [_norm_punch_hdr_cell(dfm.iloc[row_idx, c]) for c in range(ncols)]
                if not any(('person' in h and 'id' in h) for h in hdrs):
                    continue
                col_pid = next((c for c, h in enumerate(hdrs) if 'person' in h and 'id' in h), None)
                col_pname = next((c for c, h in enumerate(hdrs) if 'person' in h and 'name' in h), None)
                col_dept = next((c for c, h in enumerate(hdrs) if 'department' in h), None)
                col_date = None
                for c in range(ncols):
                    raw = str(dfm.iloc[row_idx, c]).strip()
                    hl = raw.lower()
                    if hl == 'date' or 'التاريخ' in raw:
                        col_date = c
                        break
                col_records = next(
                    (c for c, h in enumerate(hdrs) if ('punch' in h and 'record' in h)),
                    None,
                )
                if col_pid is None or col_date is None or col_records is None:
                    continue
                if col_pname is None:
                    col_pname = min(col_pid + 1, ncols - 1)
                if col_dept is None:
                    col_dept = min(col_pname + 1, ncols - 1)
                return {
                    'data_start': row_idx + 1,
                    'col_pid': col_pid,
                    'col_pname': col_pname,
                    'col_dept': col_dept,
                    'col_date': col_date,
                    'col_records': col_records,
                }
            return None

        def _parse_punch_sheet_work_date(val):
            if val is None or (isinstance(val, float) and pd.isna(val)):
                return None
            if hasattr(val, 'strftime'):
                try:
                    return val.strftime('%Y-%m-%d')
                except Exception:
                    pass
            ts = pd.to_datetime(val, errors='coerce')
            if pd.notna(ts):
                try:
                    return pd.Timestamp(ts).strftime('%Y-%m-%d')
                except Exception:
                    pass
            s = str(val).strip()
            mm = re.search(r'(20\d{2}-\d{2}-\d{2})', s)
            if mm:
                return mm.group(1)
            return None

        long_meta = None
        if not date_cols:
            long_meta = _detect_long_punch_sheet(df)

        if not date_cols and not long_meta:
            return Response({
                'success': False,
                'error': (
                    'لم يتم التعرف على شكل الملف. يدعم النظام: (1) أعمدة تواريخ مثل 12-1 و12-2، أو '
                    '(2) جدول بأعمدة Date و Punch Records (مثل Total Punches).'
                ),
            }, status=status.HTTP_400_BAD_REQUEST)

        data_start_row = (header_row_idx + 1) if date_cols else None

        person_date_cells = defaultdict(lambda: defaultdict(list))

        if date_cols:
            for row_idx in range(data_start_row, df.shape[0]):
                person_id = str(df.iloc[row_idx, 0]).strip() if not pd.isna(df.iloc[row_idx, 0]) else ''
                person_name = str(df.iloc[row_idx, 1]).strip() if not pd.isna(df.iloc[row_idx, 1]) else ''
                department = str(df.iloc[row_idx, 2]).strip() if not pd.isna(df.iloc[row_idx, 2]) else ''
                if not person_name or str(person_name).lower() in ('person name', 'nan'):
                    continue
                key = (str(person_id).strip(), str(person_name).strip(), str(department).strip())
                for col_idx, work_date in date_cols:
                    person_date_cells[key][work_date].append(df.iloc[row_idx, col_idx])
        else:
            lm = long_meta
            for row_idx in range(lm['data_start'], df.shape[0]):
                person_id = str(df.iloc[row_idx, lm['col_pid']]).strip() if not pd.isna(df.iloc[row_idx, lm['col_pid']]) else ''
                person_name = str(df.iloc[row_idx, lm['col_pname']]).strip() if not pd.isna(df.iloc[row_idx, lm['col_pname']]) else ''
                department = str(df.iloc[row_idx, lm['col_dept']]).strip() if not pd.isna(df.iloc[row_idx, lm['col_dept']]) else ''
                if not person_name or str(person_name).lower() in ('person name', 'nan', ''):
                    continue
                work_date = _parse_punch_sheet_work_date(df.iloc[row_idx, lm['col_date']])
                if not work_date:
                    continue
                raw = df.iloc[row_idx, lm['col_records']]
                key = (str(person_id).strip(), str(person_name).strip(), str(department).strip())
                person_date_cells[key][work_date].append(raw)

        all_period_dates = sorted({d for dm in person_date_cells.values() for d in dm})
        if not all_period_dates:
            return Response({'success': False, 'error': 'لا توجد أيام عمل في الملف'}, status=status.HTTP_400_BAD_REQUEST)
        period_start = all_period_dates[0]
        period_end = all_period_dates[-1]

        holiday_dates = set(EmployeeHoliday.objects.filter(is_weekly_off=False).values_list('holiday_date', flat=True))
        weekly_off_days = set(EmployeeHoliday.objects.filter(is_weekly_off=True).values_list('weekday', flat=True))
        all_profiles = list(EmployeeAccountsProfile.objects.filter(is_active=True))
        profiles = {}
        profiles_by_name = {}
        for p in all_profiles:
            d = _profile_to_dict(p)
            if (p.employee_id or '').strip():
                profiles[str(p.employee_id).strip()] = d
            if (p.employee_name or '').strip():
                profiles_by_name[(p.employee_name or '').strip()] = d

        def parse_punch_cell(val):
            if pd.isna(val) or val is None:
                return None, None
            s = str(val).strip()
            if not s:
                return None, None
            parts = []
            for chunk in re.split(r'[\n\r,;]+', s):
                chunk = chunk.strip()
                if chunk:
                    parts.append(chunk)
            times = []
            for part in parts:
                if ':' in part:
                    t = part.split(':')
                    if len(t) >= 2:
                        try:
                            hh, mm = int(t[0]), int(t[1])
                            times.append(hh * 60 + mm)
                        except (ValueError, IndexError):
                            pass
            if not times:
                return None, None
            return times[0], times[-1] if len(times) > 1 else None

        def minutes_to_hhmm(m):
            if m is None:
                return None
            h, mm = int(m) // 60, int(m) % 60
            return f"{h:02d}:{mm:02d}"

        results = []
        created_logs = []

        for key, date_map in person_date_cells.items():
            person_id, person_name, department = key

            if not person_name or str(person_name).lower() in ('person name', 'nan'):
                continue

            pid = str(person_id).strip() if person_id else ''
            pname = str(person_name).strip() if person_name else ''
            profile = profiles.get(pid) or profiles_by_name.get(pname)
            if not profile and pname:
                for k, v in profiles_by_name.items():
                    if k and pname and (k in pname or pname in k):
                        profile = v
                        break
            if not profile:
                profile = {'grace_minutes': 15, 'hourly_rate': 0, 'overtime_normal_multiplier': 1.25, 'overtime_holiday_multiplier': 1.5}

            total_worked = 0
            total_late = 0
            total_overtime_normal = 0
            total_overtime_holiday = 0
            absent_days = 0.0

            for work_date in sorted(date_map.keys()):
                cells = date_map[work_date]
                merged = ', '.join(
                    str(c).strip() for c in cells
                    if c is not None and not (isinstance(c, float) and pd.isna(c)) and str(c).strip()
                )
                in_min, out_min = parse_punch_cell(merged)
                check_in = minutes_to_hhmm(in_min) if in_min is not None else None
                check_out = minutes_to_hhmm(out_min) if out_min is not None else None

                metrics = _compute_attendance_metrics(
                    profile, work_date, check_in, check_out,
                    holiday_dates, weekly_off_days
                )
                total_worked += metrics['worked_minutes']
                total_late += metrics['late_minutes']
                total_overtime_normal += metrics['overtime_minutes_normal']
                total_overtime_holiday += metrics['overtime_minutes_holiday']
                absent_days += metrics['absent_days']

                if save_attendance and (check_in or check_out):
                    existing = EmployeeAttendanceLog.objects.filter(
                        work_date=work_date
                    ).filter(
                        Q(employee_id=person_id) | Q(employee_name=person_name)
                    ).first()
                    if not existing:
                        log_id = str(uuid.uuid4())
                        now = timezone.now()
                        EmployeeAttendanceLog.objects.create(
                            id=log_id,
                            employee_profile_id=profile.get('id') or '',
                            employee_id=person_id,
                            employee_name=person_name,
                            work_date=work_date,
                            check_in_time=check_in or '',
                            check_out_time=check_out or '',
                            worked_minutes=metrics['worked_minutes'],
                            late_minutes=metrics['late_minutes'],
                            overtime_minutes_normal=metrics['overtime_minutes_normal'],
                            overtime_minutes_holiday=metrics['overtime_minutes_holiday'],
                            absent_days=metrics['absent_days'],
                            created_at=now,
                            updated_at=now,
                        )
                        created_logs.append({'employee_name': person_name, 'work_date': work_date})

            hourly = _safe_float(profile.get('hourly_rate'), 0)
            late_deduction = (total_late / 60.0) * hourly
            day_rate = hourly * 8
            absence_deduction = absent_days * day_rate
            overtime_normal_pay = (total_overtime_normal / 60.0) * hourly * _safe_float(profile.get('overtime_normal_multiplier'), 1.25)
            overtime_holiday_pay = (total_overtime_holiday / 60.0) * hourly * _safe_float(profile.get('overtime_holiday_multiplier'), 1.5)

            base_earned = (total_worked / 60.0) * hourly
            # For comps: use full month (e.g. 12-01 to 12-31) so bonuses/deductions dated month-end are included
            try:
                ps = datetime.strptime(period_start, "%Y-%m-%d").date()
                if ps.month == 12:
                    next_first = datetime(ps.year + 1, 1, 1).date()
                else:
                    next_first = datetime(ps.year, ps.month + 1, 1).date()
                comp_month_end = (next_first - timedelta(days=1)).strftime("%Y-%m-%d")
            except Exception:
                comp_month_end = period_end
            comps = EmployeeCompensation.objects.filter(comp_date__gte=period_start, comp_date__lte=comp_month_end)
            if profile.get('id'):
                comps = comps.filter(
                    Q(employee_profile_id=profile.get('id')) |
                    Q(employee_id=pid) | Q(employee_id=person_id) |
                    Q(employee_name=pname) | Q(employee_name=person_name)
                )
            else:
                comps = comps.filter(Q(employee_id=pid) | Q(employee_name=pname) | Q(employee_id=person_id) | Q(employee_name=person_name))
            def _ct(v):
                return (str(v or '').strip().lower())
            bonuses = sum(_safe_float(c.amount) for c in comps if _ct(c.comp_type) in ['bonus', 'addition'])
            deductions = sum(_safe_float(c.amount) for c in comps if _ct(c.comp_type) == 'deduction')
            advances = sum(_safe_float(c.amount) for c in comps if _ct(c.comp_type) == 'advance')

            net_salary = base_earned + overtime_normal_pay + overtime_holiday_pay + bonuses - late_deduction - absence_deduction - deductions - advances

            results.append({
                'employee_id': person_id,
                'employee_name': person_name,
                'branch': department,
                'worked_hours': round(total_worked / 60.0, 2),
                'late_minutes': total_late,
                'absent_days': round(absent_days, 2),
                'base_earned': round(base_earned, 2),
                'overtime_normal': round(overtime_normal_pay, 2),
                'overtime_holiday': round(overtime_holiday_pay, 2),
                'late_deduction': round(late_deduction, 2),
                'absence_deduction': round(absence_deduction, 2),
                'bonuses': round(bonuses, 2),
                'deductions': round(deductions, 2),
                'advances': round(advances, 2),
                'net_salary': round(net_salary, 2),
                'hourly_rate': hourly,
                'profile_matched': bool(profile.get('id')),
            })

        return Response({
            'success': True,
            'results': results,
            'period_start': period_start,
            'period_end': period_end,
            'saved_attendance_count': len(created_logs) if save_attendance else 0,
            'saved_logs': created_logs[:50] if save_attendance else [],
        })

    except Exception as e:
        import traceback
        traceback.print_exc()
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


# ============ Treasury ============

def _finance_receipt_index():
    idx = {}
    for i in FinanceRequestIndex.objects.all().values('module_key', 'request_id', 'receipt_number'):
        rn = (i.get('receipt_number') or '').strip()
        if rn:
            idx[(i['module_key'], i['request_id'])] = rn
    return idx


def _resolve_treasury_receipt_number(rec, receipt_idx=None):
    direct = (getattr(rec, 'receipt_number', None) or '').strip()
    if direct:
        return direct
    if receipt_idx is None:
        receipt_idx = _finance_receipt_index()
    mk, rid = _parse_finance_link_from_treasury_notes(getattr(rec, 'notes', None))
    if not mk or not rid:
        return ''
    canon = MODULE_KEY_ALIASES.get(mk, mk)
    return receipt_idx.get((mk, rid)) or receipt_idx.get((canon, rid)) or ''


def _treasury_tx_to_dict(rec, receipt_idx=None, status_idx=None, pay_index=None):
    pm = (rec.payment_method or 'cash') if hasattr(rec, 'payment_method') else 'cash'
    sec = (getattr(rec, 'section', None) or '').strip()
    if not sec:
        sec = _infer_treasury_section(getattr(rec, 'category', None), getattr(rec, 'notes', None), getattr(rec, 'transaction_type', None))
    return {
        'id': rec.id,
        'transaction_type': rec.transaction_type,
        'amount': 0 if _is_record_cancelled(rec) else _safe_float(rec.amount),
        'payment_method': pm,
        'section': sec,
        'category': rec.category or '',
        'notes': rec.notes or '',
        'transaction_date': rec.transaction_date or '',
        'balance_after': _safe_float(rec.balance_after),
        'receipt_number': _resolve_treasury_receipt_number(rec, receipt_idx),
        'payment_status': _treasury_payment_status_for_tx(rec, status_idx=status_idx, pay_index=pay_index),
        'status': getattr(rec, 'status', None) or 'active',
        'created_by_username': getattr(rec, 'created_by_username', None) or '',
        'created_at': rec.created_at,
        'updated_at': rec.updated_at,
    }


def _build_treasury_list_context():
    """فهارس مجمّعة لقائمة حركات الخزنة بدون استعلام لكل صف."""
    receipt_idx = _finance_receipt_index()
    status_idx = {}
    for r in FinanceRequestIndex.objects.all().only(
        'module_key', 'request_id', 'status', 'price', 'paid_amount', 'remaining_amount'
    ):
        label = _finance_request_payment_status_label(r)
        rid = str(r.request_id or '')
        status_idx[(r.module_key, rid)] = label
        canon = MODULE_KEY_ALIASES.get(r.module_key, r.module_key)
        status_idx[(canon, rid)] = label
    pay_index = {}
    pay_rows = (
        FinancePaymentTransaction.objects.exclude(status=FINANCE_STATUS_CANCELLED)
        .filter(module_key__in=('pharmacy_licenses', 'pharmacy_license', 'legal_consultation', 'office_service'))
        .order_by('-created_at')
        .values('module_key', 'request_id', 'amount', 'payment_date')
    )
    for p in pay_rows:
        key = (round(_safe_float(p.get('amount')), 2), str(p.get('payment_date') or '')[:10])
        pay_index.setdefault(key, []).append(p)
    return receipt_idx, status_idx, pay_index


def _normalize_treasury_transfer_payment_method(pm_raw):
    """
    الواجهة ترسل أحياناً transfer:cash->bank / transfer:bank->cash بينما النموذج يخزن cash_to_bank / bank_to_cash.
    """
    s = (pm_raw or '').strip().lower()
    ends = accounts.split_transfer(s.replace('transfer:', '').replace('->', '_to_'))
    if ends and any(map(accounts.is_account_code, ends)):
        usable = accounts.active_codes() | set(accounts.BUILTIN)
        return '_to_'.join(ends) if all(e in usable for e in ends) else None
    if s in ('cash_to_bank', 'bank_to_cash'):
        return s
    if s.startswith('transfer:'):
        pair = s[len('transfer:'):]
        if '->' in pair:
            fr, to = pair.split('->', 1)
            fr, to = fr.strip(), to.strip()
            if fr == 'cash' and to == 'bank':
                return 'cash_to_bank'
            if fr == 'bank' and to == 'cash':
                return 'bank_to_cash'
    return None


def _treasury_current_balance(branch=None):
    qs = _treasury_qs_by_branch(branch)
    totals = _treasury_aggregate_totals(qs)
    return round(totals['total_deposits'] - totals['total_expenses'], 2)


def _client_money_remaining_on_request_row(rec):
    """فلوس العميل المتبقية عندنا = المدفوع المعتمد − تكلفة الخدمة (مصاريف الخدمة + المصروفات المسجّلة)."""
    if not rec or _is_record_cancelled(rec):
        return 0.0
    mk = rec.module_key
    rid = str(rec.request_id or '').strip()
    paid = _safe_float(rec.paid_amount)
    if paid <= 0.001 or not rid:
        return 0.0
    recorded = _finance_request_total_expenses(mk, rid)
    se = _approved_service_expenses_on_request_row(mk, rid)
    cost = _finance_effective_total_cost(se, recorded)
    return max(0.0, round(paid - cost, 2))


def _build_finance_agg_cache(branch=None):
    """تحميل مجمّع للمدفوعات/المصروفات/مصاريف الخدمة بدل استعلام لكل طلب."""
    payments = {}
    payments_active = {}
    for p in FinancePaymentTransaction.objects.values(
        'module_key', 'request_id', 'amount', 'method', 'status'
    ):
        mk = (p.get('module_key') or '').strip()
        rid = str(p.get('request_id') or '').strip()
        if not rid:
            continue
        canon = MODULE_KEY_ALIASES.get(mk, mk)
        payments.setdefault((canon, rid), []).append(p)
        if mk != canon:
            payments.setdefault((mk, rid), payments[(canon, rid)])
        if (p.get('status') or '').strip().lower() != FINANCE_STATUS_CANCELLED:
            payments_active.setdefault((canon, rid), []).append(p)
            if mk != canon:
                payments_active.setdefault((mk, rid), payments_active[(canon, rid)])

    expenses_all = {}
    for e in FinanceExpenseTransaction.objects.values('module_key', 'request_id', 'amount'):
        mk = (e.get('module_key') or '').strip()
        rid = str(e.get('request_id') or '').strip()
        if not rid:
            continue
        canon = MODULE_KEY_ALIASES.get(mk, mk)
        amount = _safe_float(e.get('amount'))
        expenses_all[(canon, rid)] = round(expenses_all.get((canon, rid), 0.0) + amount, 2)
        if mk != canon:
            expenses_all[(mk, rid)] = expenses_all[(canon, rid)]

    expenses_branch = expenses_all
    if branch:
        expenses_branch = {}
        exp_qs = FinanceExpenseTransaction.objects.exclude(status=FINANCE_STATUS_CANCELLED).filter(
            Q(branch=branch) | Q(branch__isnull=True) | Q(branch='')
        )
        for e in exp_qs.values('module_key', 'request_id', 'amount'):
            mk = (e.get('module_key') or '').strip()
            rid = str(e.get('request_id') or '').strip()
            if not rid:
                continue
            canon = MODULE_KEY_ALIASES.get(mk, mk)
            amount = _safe_float(e.get('amount'))
            expenses_branch[(canon, rid)] = round(expenses_branch.get((canon, rid), 0.0) + amount, 2)
            if mk != canon:
                expenses_branch[(mk, rid)] = expenses_branch[(canon, rid)]

    service = {}
    for rid, se in PharmacyLicense.objects.values_list('id', 'service_expenses'):
        val = round(_safe_float(se), 2)
        service[('pharmacy_licenses', str(rid))] = val
        service[('pharmacy_license', str(rid))] = val
    for rid, se in MarketingOrder.objects.values_list('id', 'service_expenses'):
        service[('marketing_order', str(rid))] = round(_safe_float(se), 2)
    for rid, se in LegalConsultation.objects.values_list('id', 'service_expenses'):
        service[('legal_consultation', str(rid))] = round(_safe_float(se), 2)
    for row in FinanceRequestIndex.objects.exclude(
        module_key__in=('pharmacy_licenses', 'pharmacy_license', 'marketing_order', 'legal_consultation')
    ).values('module_key', 'request_id', 'extra_payload'):
        mk = (row.get('module_key') or '').strip()
        rid = str(row.get('request_id') or '').strip()
        raw = row.get('extra_payload')
        val = 0.0
        if raw:
            try:
                o = json.loads(raw) if isinstance(raw, str) else raw
                if isinstance(o, dict):
                    val = round(_safe_float(o.get('service_expenses', o.get('serviceExpenses', 0))), 2)
            except Exception:
                val = 0.0
        service[(mk, rid)] = val

    approved = set()

    def _mark_finance_approved(module_key, request_id):
        mk = (module_key or '').strip()
        rid = str(request_id or '').strip()
        if not mk or not rid:
            return
        canon = MODULE_KEY_ALIASES.get(mk, mk)
        approved.add((mk, rid))
        approved.add((canon, rid))
        for alias, target in MODULE_KEY_ALIASES.items():
            if target == canon:
                approved.add((alias, rid))

    # نفس شرط الاعتماد الأصلي: أي سجل سداد، حتى لو ملغي، يكفي لاعتبار الطلب معتمداً.
    for mk, rid in payments.keys():
        _mark_finance_approved(mk, rid)

    # نفس notes__icontains للرابط canon/request_id، من غير الاعتماد على محلل الملاحظات.
    link_by_lower = {}
    for row in FinanceRequestIndex.objects.exclude(module_key='customers').values('module_key', 'request_id'):
        mk = (row.get('module_key') or '').strip()
        rid = str(row.get('request_id') or '').strip()
        if not mk or not rid:
            continue
        canon = MODULE_KEY_ALIASES.get(mk, mk)
        link_by_lower[f'{canon}/{rid}'.lower()] = (canon, rid)
    for mk, rid in payments.keys():
        canon = MODULE_KEY_ALIASES.get(mk, mk)
        link_by_lower.setdefault(f'{canon}/{rid}'.lower(), (canon, rid))
    if link_by_lower:
        links_by_rid = {}
        for link_lower, pair in link_by_lower.items():
            links_by_rid.setdefault(str(pair[1]).lower(), []).append((link_lower, pair))
        id_re = re.compile(r'/([0-9a-fA-F-]{36})')
        for notes in TreasuryTransaction.objects.filter(transaction_type='deposit').values_list('notes', flat=True):
            note = notes or ''
            if not note:
                continue
            note_l = note.lower()
            seen_rids = set()
            for match in id_re.finditer(note):
                rid_l = match.group(1).lower()
                if rid_l in seen_rids:
                    continue
                seen_rids.add(rid_l)
                for link_lower, pair in links_by_rid.get(rid_l, ()):
                    if link_lower in note_l:
                        _mark_finance_approved(pair[0], pair[1])

    return {
        'payments': payments,
        'payments_active': payments_active,
        'expenses_all': expenses_all,
        'expenses_branch': expenses_branch,
        'service': service,
        'approved': approved,
    }


def _cache_pair(module_key, request_id):
    mk = (module_key or '').strip()
    rid = str(request_id or '').strip()
    canon = MODULE_KEY_ALIASES.get(mk, mk)
    return mk, canon, rid


def _cache_service_expenses(cache, module_key, request_id):
    mk, canon, rid = _cache_pair(module_key, request_id)
    if not rid:
        return 0.0
    return cache['service'].get((mk, rid), cache['service'].get((canon, rid), 0.0))


def _cache_is_approved(cache, module_key, request_id):
    mk, canon, rid = _cache_pair(module_key, request_id)
    return bool(rid) and ((mk, rid) in cache['approved'] or (canon, rid) in cache['approved'])


def _total_client_money_remaining_for_index_qs(qs, cache=None):
    cache = cache or _build_finance_agg_cache()
    total = 0.0
    for rec in qs.exclude(status=FINANCE_STATUS_CANCELLED).only('module_key', 'request_id', 'paid_amount', 'status'):
        if _is_record_cancelled(rec):
            continue
        mk = rec.module_key
        rid = str(rec.request_id or '').strip()
        paid = _safe_float(rec.paid_amount)
        if paid <= 0.001 or not rid:
            continue
        recorded = cache['expenses_all'].get((mk, rid), 0.0)
        se = _cache_service_expenses(cache, mk, rid) if _cache_is_approved(cache, mk, rid) else 0.0
        cost = _finance_effective_total_cost(se, recorded)
        total += max(0.0, round(paid - cost, 2))
    return round(total, 2)


def _finance_client_money_remaining(branch=None):
    qs = FinanceRequestIndex.objects.all().exclude(status=FINANCE_STATUS_CANCELLED)
    if branch:
        qs = qs.filter(Q(branch=branch) | Q(branch__isnull=True) | Q(branch=''))
    return _total_client_money_remaining_for_index_qs(qs)


def _treasury_qs_by_branch(branch):
    qs = TreasuryTransaction.objects.all()
    if branch:
        qs = qs.filter(branch=branch)
    return qs


def _account_transfer_net(qs, side):
    """Effect on cash or bank of transfers to and from extra accounts."""
    total = lambda **f: _safe_float(qs.filter(transaction_type='transfer', **f).aggregate(v=Sum('amount'))['v'] or 0)
    return (total(payment_method__startswith='a', payment_method__endswith=f'_to_{side}')
            - total(payment_method__startswith=f'{side}_to_a'))


def _account_spend_error(code, amount, branch):
    """Why `amount` cannot leave this account, or None."""
    if code not in accounts.active_codes():
        return 'الحساب غير موجود'
    balances = _treasury_aggregate_totals(_treasury_qs_by_branch(branch or None)).get('accounts', {})
    if amount > balances.get(code, 0.0):
        return 'رصيد الحساب لا يكفي'
    return None


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def payment_accounts(request):
    if request.method == 'POST':
        if not _is_admin_user(request.user):
            return Response({'success': False, 'error': 'للمدير فقط'}, status=status.HTTP_403_FORBIDDEN)
        code, error = accounts.save_name(None, request.data.get('name'))
        if error:
            return Response({'success': False, 'error': error}, status=status.HTTP_400_BAD_REQUEST)
        return Response({'success': True, 'code': code}, status=status.HTTP_201_CREATED)
    branch = request.query_params.get('branch', '').strip() or None
    balances = _treasury_aggregate_totals(_treasury_qs_by_branch(branch)).get('accounts', {})
    if balances:
        held = _service_expense_deductions_cash_bank(branch)[2]
        balances = {c: round(x - held.get(c, 0.0), 2) for c, x in balances.items()}
    return Response(accounts.list_accounts(balances))


@api_view(['PATCH', 'DELETE'])
@permission_classes([IsAuthenticated])
def payment_account_detail(request, code):
    if not _is_admin_user(request.user):
        return Response({'success': False, 'error': 'للمدير فقط'}, status=status.HTTP_403_FORBIDDEN)
    if request.method == 'DELETE':
        error = accounts.hide(code)
    else:
        _, error = accounts.save_name(code, request.data.get('name'))
    if error:
        return Response({'success': False, 'error': error}, status=status.HTTP_400_BAD_REQUEST)
    return Response({'success': True})


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def treasury_summary(request):
    branch = request.query_params.get('branch', '').strip() or None
    qs = _treasury_qs_by_branch(branch)
    totals = _treasury_aggregate_totals(qs)
    total_deposits = totals['total_deposits']
    total_expenses = totals['total_expenses']
    total_cash = round(
        totals['total_cash_d'] - totals['total_cash_e'] - totals['total_cash_t_out'] + totals['total_cash_t_in'],
        2,
    )
    total_bank = round(
        totals['total_bank_d'] - totals['total_bank_e'] + totals['total_bank_t_in'] - totals['total_bank_t_out'],
        2,
    )
    se_cash, se_bank, se_accounts = _service_expense_deductions_cash_bank(branch)
    account_net = {c: round(x - se_accounts.get(c, 0.0), 2) for c, x in totals.get('accounts', {}).items()}
    net_cash = round(total_cash - se_cash, 2)
    net_bank = round(total_bank - se_bank, 2)
    return Response({
        'current_balance': round(net_cash + net_bank + sum(account_net.values()), 2),
        'accounts': account_net,
        'total_deposits': total_deposits,
        'total_expenses': total_expenses,
        'total_cash': net_cash,
        'total_bank': net_bank,
        'transactions_count': totals['transactions_count'],
    })


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def treasury_transactions(request):
    if request.method == 'GET':
        search = request.query_params.get('search', '').strip()
        branch = request.query_params.get('branch', '').strip() or None
        payment_method = request.query_params.get('payment_method', '').strip().lower()
        limit_param = request.query_params.get('limit', '').strip()
        offset_param = request.query_params.get('offset', '').strip()
        qs = _treasury_qs_by_branch(branch).order_by('-transaction_date', '-updated_at')
        if accounts.is_account_code(payment_method):
            qs = qs.filter(payment_method=payment_method)
        if payment_method in ('cash', 'bank'):
            if payment_method == 'cash':
                qs = qs.filter(Q(payment_method='cash') | Q(payment_method__isnull=True) | Q(payment_method=''))
            else:
                qs = qs.filter(payment_method='bank')
        if search:
            qs = qs.filter(
                Q(transaction_type__icontains=search) |
                Q(section__icontains=search) |
                Q(category__icontains=search) |
                Q(notes__icontains=search) |
                Q(receipt_number__icontains=search) |
                Q(created_by_username__icontains=search) |
                Q(transaction_date__icontains=search)
            )
        if limit_param.isdigit():
            limit = min(int(limit_param), 50000)
            offset = int(offset_param) if offset_param.isdigit() else 0
            qs = qs[offset:offset + limit]
        receipt_idx, status_idx, pay_index = _build_treasury_list_context()
        return Response([
            _treasury_tx_to_dict(r, receipt_idx, status_idx, pay_index)
            for r in qs.iterator(chunk_size=500)
        ])

    data = dict(request.data)
    tx_type = (data.get('transaction_type') or '').strip()
    amount = _safe_float(data.get('amount'), 0)
    category = (data.get('category') or '').strip()
    section = (data.get('section') or '').strip()
    notes = data.get('notes', '')
    tx_date = (data.get('transaction_date') or timezone.now().date().isoformat()).strip()
    branch = _branch_from_data(data)

    if tx_type not in ['deposit', 'expense', 'transfer']:
        return Response({'success': False, 'error': 'نوع الحركة غير صحيح'}, status=status.HTTP_400_BAD_REQUEST)
    if amount <= 0:
        return Response({'success': False, 'error': 'المبلغ يجب أن يكون أكبر من صفر'}, status=status.HTTP_400_BAD_REQUEST)

    branch_filter = (data.get('branchFilter') or data.get('branch') or '').strip() or branch
    treasury_balance = _treasury_current_balance(branch_filter)
    client_money = _finance_client_money_remaining(branch_filter)
    account_balances = _treasury_aggregate_totals(_treasury_qs_by_branch(branch_filter)).get('accounts', {})
    # Money held in an extra account must not fund a cash or bank expense.
    available_balance = treasury_balance - sum(account_balances.values()) + client_money
    qs = _treasury_qs_by_branch(branch_filter)
    qs_cash = qs.filter(Q(payment_method='cash') | Q(payment_method__isnull=True) | Q(payment_method=''))
    total_cash_d = _safe_float(qs_cash.filter(transaction_type='deposit').aggregate(v=Sum('amount'))['v'] or 0)
    total_cash_e = _safe_float(qs_cash.filter(transaction_type='expense').aggregate(v=Sum('amount'))['v'] or 0)
    total_cash_t_out = _safe_float(qs.filter(transaction_type='transfer', payment_method='cash_to_bank').aggregate(v=Sum('amount'))['v'] or 0)
    total_cash_t_in = _safe_float(qs.filter(transaction_type='transfer', payment_method='bank_to_cash').aggregate(v=Sum('amount'))['v'] or 0)
    total_cash = round(total_cash_d - total_cash_e - total_cash_t_out + total_cash_t_in, 2)
    total_bank_d = _safe_float(qs.filter(payment_method='bank', transaction_type='deposit').aggregate(v=Sum('amount'))['v'] or 0)
    total_bank_e = _safe_float(qs.filter(payment_method='bank', transaction_type='expense').aggregate(v=Sum('amount'))['v'] or 0)
    total_bank_t_in = _safe_float(qs.filter(transaction_type='transfer', payment_method='cash_to_bank').aggregate(v=Sum('amount'))['v'] or 0)
    total_bank_t_out = _safe_float(qs.filter(transaction_type='transfer', payment_method='bank_to_cash').aggregate(v=Sum('amount'))['v'] or 0)
    total_bank = round(total_bank_d - total_bank_e + total_bank_t_in - total_bank_t_out, 2)
    total_cash = round(total_cash + _account_transfer_net(qs, 'cash'), 2)
    total_bank = round(total_bank + _account_transfer_net(qs, 'bank'), 2)
    pm_raw = (data.get('payment_method') or 'cash').strip().lower()
    if accounts.is_account_code(pm_raw) and tx_type != 'transfer':
        if pm_raw not in accounts.active_codes():
            return Response({'success': False, 'error': 'الحساب غير موجود'}, status=status.HTTP_400_BAD_REQUEST)
        if tx_type == 'expense' and amount > account_balances.get(pm_raw, 0.0):
            return Response({'success': False, 'error': 'رصيد الحساب لا يكفي'}, status=status.HTTP_400_BAD_REQUEST)
    elif tx_type == 'expense' and amount > available_balance:
        return Response({'success': False, 'error': 'الرصيد الحالي في الخزنة لا يكفي لتنفيذ المصروف'}, status=status.HTTP_400_BAD_REQUEST)
    category = (data.get('category') or '').strip()
    if tx_type == 'transfer':
        pm = _normalize_treasury_transfer_payment_method(pm_raw)
        if not pm:
            return Response({'success': False, 'error': 'حدد اتجاه النقل: من كاش إلى بنك أو العكس'}, status=status.HTTP_400_BAD_REQUEST)
        if pm == 'cash_to_bank' and amount > total_cash:
            return Response({'success': False, 'error': 'رصيد الكاش لا يكفي للنقل'}, status=status.HTTP_400_BAD_REQUEST)
        if pm == 'bank_to_cash' and amount > total_bank:
            return Response({'success': False, 'error': 'رصيد الحساب البنكي لا يكفي للنقل'}, status=status.HTTP_400_BAD_REQUEST)
        source, target = accounts.split_transfer(pm)
        if accounts.is_account_code(source) and amount > account_balances.get(source, 0.0):
            return Response({'success': False, 'error': 'رصيد الحساب لا يكفي للنقل'}, status=status.HTTP_400_BAD_REQUEST)
        if accounts.is_account_code(target):
            if source == 'cash' and amount > total_cash:
                return Response({'success': False, 'error': 'رصيد الكاش لا يكفي للنقل'}, status=status.HTTP_400_BAD_REQUEST)
            if source == 'bank' and amount > total_bank:
                return Response({'success': False, 'error': 'رصيد الحساب البنكي لا يكفي للنقل'}, status=status.HTTP_400_BAD_REQUEST)
        names = {a['code']: a['name'] for a in accounts.list_accounts({})}
        category = category or f'نقل من {names.get(source, source)} إلى {names.get(target, target)}'
    elif accounts.is_account_code(pm_raw):
        pm = pm_raw
    else:
        pm = 'bank' if pm_raw == 'bank' else 'cash'
    balance_after = treasury_balance if tx_type == 'transfer' else (treasury_balance + amount if tx_type == 'deposit' else treasury_balance - amount)
    now = timezone.now()
    receipt_number = (data.get('receipt_number') or '').strip() or None
    row = {
        'id': data.get('id') or str(uuid.uuid4()),
        'transaction_type': tx_type,
        'amount': amount,
        'payment_method': pm,
        'section': section,
        'category': category,
        'notes': notes,
        'transaction_date': tx_date,
        'balance_after': balance_after,
        'receipt_number': receipt_number,
        'branch': branch,
        'created_by_user_id': (data.get('created_by_user_id') or '').strip() or None,
        'created_by_username': (data.get('created_by_username') or '').strip() or None,
        'created_at': now,
        'updated_at': now,
    }
    try:
        TreasuryTransaction.objects.create(**row)
        return Response({'success': True, 'id': row['id']}, status=status.HTTP_201_CREATED)
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def treasury_clear_transactions(request):
    """
    Delete ALL treasury transactions + pending treasury requests + rejection log rows.
    Used for testing to reset the finances page. Tables remain; only rows are removed.
    """
    try:
        deleted_rej, _ = TreasuryRejectionLog.objects.all().delete()
        deleted_t, _ = TreasuryTransaction.objects.all().delete()
        deleted_pending, _ = PendingTreasuryRequest.objects.all().delete()
        return Response({
            'success': True,
            'deleted_counts': {
                'treasury_rejection_log': deleted_rej,
                'treasury_transactions': deleted_t,
                'pending_treasury_requests': deleted_pending,
            },
        })
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


# ============ Pending Treasury Requests (إيداع/سحب معلق - تظهر لكل الأجهزة) ============

def _pending_treasury_qs(branch_filter):
    qs = PendingTreasuryRequest.objects.all()
    if branch_filter and branch_filter in VALID_DATA_BRANCH_SLUGS:
        qs = qs.filter(branch=branch_filter)
    return qs


def _pending_to_dict(r):
    return {
        'id': r.id,
        'type': r.request_type,
        'request_type': r.request_type,
        'amount': float(r.amount or 0),
        'category': r.category or '',
        'payment_method': r.payment_method or 'cash',
        'notes': r.notes or '',
        'transaction_date': r.transaction_date or '',
        'from_page': r.from_page or '',
        'linked_module_key': getattr(r, 'linked_module_key', None) or '',
        'linked_request_id': getattr(r, 'linked_request_id', None) or '',
        'expense_item': getattr(r, 'expense_item', None) or '',
        'expense_date': getattr(r, 'expense_date', None) or '',
        'expense_notes': getattr(r, 'expense_notes', None) or '',
        'branch': r.branch or '',
        'created_by_username': r.created_by_username or '',
        'created_at': r.created_at.isoformat() if r.created_at else '',
    }


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def pending_treasury_list(request):
    """قائمة طلبات الإيداع والسحب المعلقة"""
    branch = request.query_params.get('branch', '').strip() or None
    qs = _pending_treasury_qs(branch).order_by('-created_at')
    deposits = [_pending_to_dict(r) for r in qs.filter(request_type='deposit')]
    withdrawals = [_pending_to_dict(r) for r in qs.filter(request_type='withdrawal')]
    return Response({'deposits': deposits, 'withdrawals': withdrawals})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def pending_treasury_create(request):
    """إنشاء طلب إيداع أو سحب معلق"""
    data = dict(request.data)
    req_type = (data.get('type') or data.get('request_type') or '').strip().lower()
    if req_type not in ('deposit', 'withdrawal'):
        return Response({'success': False, 'error': 'نوع الطلب يجب أن يكون deposit أو withdrawal'}, status=status.HTTP_400_BAD_REQUEST)
    amount = _safe_float(data.get('amount'), 0)
    lk = (data.get('linked_module_key') or '').strip()
    rid = (data.get('linked_request_id') or '').strip()
    lk_canon = MODULE_KEY_ALIASES.get(lk, lk) if lk else ''
    if amount <= 0 and not (lk and rid and lk_canon == 'office_service'):
        return Response({'success': False, 'error': 'المبلغ يجب أن يكون أكبر من صفر'}, status=status.HTTP_400_BAD_REQUEST)
    category = (data.get('category') or '').strip() or ('إيداع معتمد' if req_type == 'deposit' else 'سحب معتمد')
    pm = (data.get('payment_method') or 'cash').strip().lower()
    if accounts.is_account_code(pm):
        if pm not in accounts.active_codes():
            return Response({'success': False, 'error': 'الحساب غير موجود'}, status=status.HTTP_400_BAD_REQUEST)
    else:
        pm = 'bank' if pm == 'bank' else 'cash'
    ctx = _user_context_from_data(data)
    branch = ctx['branch'] or _branch_from_data(data)
    row = {
        'id': data.get('id') or str(uuid.uuid4()),
        'request_type': req_type,
        'amount': amount,
        'category': category,
        'payment_method': pm,
        'notes': (data.get('notes') or '').strip(),
        'transaction_date': (data.get('transaction_date') or timezone.now().date().isoformat()).strip() if req_type == 'deposit' else None,
        'from_page': (data.get('from_page') or '').strip() or None,
        'branch': branch,
        'created_by_user_id': ctx.get('created_by_user_id'),
        'created_by_username': ctx.get('created_by_username'),
        'created_at': timezone.now(),
        'linked_module_key': (data.get('linked_module_key') or '').strip() or None,
        'linked_request_id': (data.get('linked_request_id') or '').strip() or None,
        'expense_item': (data.get('expense_item') or '').strip() or None,
        'expense_date': (data.get('expense_date') or '').strip() or None,
        'expense_notes': (data.get('expense_notes') or '').strip() or None,
    }
    try:
        lk_dup = (row.get('linked_module_key') or '').strip()
        rid_dup = (row.get('linked_request_id') or '').strip()
        if lk_dup and rid_dup and req_type == 'deposit':
            PendingTreasuryRequest.objects.filter(
                linked_module_key=lk_dup, linked_request_id=rid_dup, request_type='deposit'
            ).delete()
        PendingTreasuryRequest.objects.create(**row)
        return Response({'success': True, 'id': row['id']}, status=status.HTTP_201_CREATED)
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def pending_treasury_approve(request, pk):
    """الموافقة على الطلب وتنفيذه ثم حذفه. لو مصروف من فلوس عميل: نضيف المصروف أولاً عند الموافقة فقط."""
    try:
        req = PendingTreasuryRequest.objects.get(id=pk)
    except PendingTreasuryRequest.DoesNotExist:
        return Response({'success': False, 'error': 'الطلب غير موجود'}, status=status.HTTP_404_NOT_FOUND)
    try:
        approver_uid = _str_user_id_for_db(getattr(request.user, 'id', None))
        approver_uname = _str_username_for_db(getattr(request.user, 'username', None))
        # اسم/معرّف منفّذ الحركة في السجل:
        # نعرض صاحب الطلب الأصلي (مرسل الطلب إلى الماليات) إن وُجد،
        # وإلا نرجع لموظف الماليات الذي قام بالاعتماد.
        uid = _str_user_id_for_db(getattr(req, 'created_by_user_id', None)) or approver_uid
        uname = _str_username_for_db(getattr(req, 'created_by_username', None)) or approver_uname
        tx_type = 'deposit' if req.request_type == 'deposit' else 'expense'
        data = getattr(request, 'data', None) or {}
        branch_filter = (data.get('branch') or data.get('branchFilter') or (req.branch or '')).strip() or None

        # مصروف من فلوس عميل: نضيف المصروف لحساب العميل عند الموافقة فقط (لم يكن مضافاً من قبل)
        if tx_type == 'expense' and req.linked_module_key and req.linked_request_id and req.expense_item:
            lookup_key = MODULE_KEY_ALIASES.get(req.linked_module_key, req.linked_module_key)
            idx = FinanceRequestIndex.objects.filter(module_key=lookup_key, request_id=str(req.linked_request_id)).first()
            if not idx:
                _sync_finance_index()
                idx = FinanceRequestIndex.objects.filter(module_key=lookup_key, request_id=str(req.linked_request_id)).first()
            if idx:
                expense_date = req.expense_date or timezone.now().date().isoformat()
                if hasattr(expense_date, 'isoformat'):
                    expense_date = expense_date.isoformat()
                expense_date = (str(expense_date).strip() or timezone.now().date().isoformat())[:20]
                FinanceExpenseTransaction.objects.create(
                    id=str(uuid.uuid4()),
                    module_key=req.linked_module_key,
                    request_id=str(req.linked_request_id),
                    amount=req.amount,
                    expense_item=req.expense_item,
                    notes=req.expense_notes or '',
                    expense_date=expense_date,
                    branch=branch_filter,
                    created_by_user_id=uid,
                    created_by_username=uname,
                    created_at=timezone.now(),
                )
        if tx_type == 'deposit' and (req.linked_module_key or '').strip() == 'inventory_sale' and (req.linked_request_id or '').strip():
            from .inventory_views import approve_inventory_sale
            inv_ok, inv_err = approve_inventory_sale(str(req.linked_request_id).strip())
            if not inv_ok:
                return Response({'success': False, 'error': inv_err or 'فشل اعتماد بيع المخزن'}, status=status.HTTP_400_BAD_REQUEST)
        if tx_type == 'deposit' and (req.linked_module_key or '').strip() == 'marketing_order' and (req.linked_request_id or '').strip():
            rid_mo = str(req.linked_request_id).strip()
            try:
                mo = MarketingOrder.objects.get(id=rid_mo)
            except MarketingOrder.DoesNotExist:
                return Response({'success': False, 'error': 'طلب التسويق غير موجود'}, status=status.HTTP_400_BAD_REQUEST)
            approved_amt = _safe_float(req.amount, 0)
            if approved_amt <= 0:
                return Response({'success': False, 'error': 'المبلغ غير صالح'}, status=status.HTTP_400_BAD_REQUEST)
            mo.price = approved_amt
            mo.paid_amount = approved_amt
            raw_cd = getattr(mo, 'client_data', None) or ''
            cd = json.loads(raw_cd) if isinstance(raw_cd, str) and raw_cd.strip() else (raw_cd if isinstance(raw_cd, dict) else {})
            cd['commission'] = str(approved_amt)
            cd.pop('commission_pending', None)
            cd['commission_approved_at'] = timezone.now().isoformat()
            cd.pop('commission_rejected_reason', None)
            mo.client_data = json.dumps(cd, ensure_ascii=False)
            mo.updated_at = timezone.now()
            mo.save()
            _upsert_finance_index_for_record('marketing_order', mo)
            pm_req = (req.payment_method or 'cash').strip().lower()
            method_display = accounts.code_of(pm_req) or ('فيزا' if pm_req in ('bank', 'فيزا', 'visa') else 'كاش')
            pay_date = req.transaction_date or timezone.now().date().isoformat()
            if hasattr(pay_date, 'isoformat'):
                pay_date = pay_date.isoformat()
            pay_date = str(pay_date)[:20]
            FinancePaymentTransaction.objects.create(
                id=str(uuid.uuid4()),
                module_key='marketing_order',
                request_id=rid_mo,
                amount=approved_amt,
                payment_date=pay_date,
                method=method_display,
                notes=f'موافقة عمولة طلب تسويق (طلب معلق {pk})',
                branch=branch_filter,
                created_by_user_id=uid,
                created_by_username=uname,
                created_at=timezone.now(),
            )
            _update_source_paid_amount('marketing_order', rid_mo, approved_amt)
        if tx_type == 'deposit':
            lk_ph = (req.linked_module_key or '').strip()
            rid_ph = str(req.linked_request_id or '').strip()
            lookup_fin = MODULE_KEY_ALIASES.get(lk_ph, lk_ph)
            if rid_ph and lookup_fin in ('pharmacy_licenses', 'legal_consultation'):
                approved_amt = _safe_float(req.amount, 0)
                if approved_amt <= 0:
                    return Response({'success': False, 'error': 'المبلغ غير صالح'}, status=status.HTTP_400_BAD_REQUEST)
                idx = FinanceRequestIndex.objects.filter(module_key=lookup_fin, request_id=rid_ph).first()
                if not idx:
                    _sync_finance_index()
                    idx = FinanceRequestIndex.objects.filter(module_key=lookup_fin, request_id=rid_ph).first()
                if not idx:
                    return Response({'success': False, 'error': 'الطلب غير موجود في فهرس الماليات'}, status=status.HTTP_400_BAD_REQUEST)
                new_paid = round(_safe_float(idx.paid_amount) + approved_amt, 2)
                price = _finance_customer_price_from_index(idx)
                idx_paid = min(new_paid, price) if price > 0.001 else new_paid
                remaining = max(0.0, round(price - idx_paid, 2))
                idx.paid_amount = idx_paid
                idx.remaining_amount = remaining
                idx.status = 'paid' if remaining <= 0.001 else ('partial' if idx_paid > 0.001 else 'unpaid')
                idx.updated_at = timezone.now()
                idx.save()
                pm_req = (req.payment_method or 'cash').strip().lower()
                method_display = accounts.code_of(pm_req) or ('فيزا' if pm_req in ('bank', 'فيزا', 'visa') else 'كاش')
                pay_date = req.transaction_date or timezone.now().date().isoformat()
                if hasattr(pay_date, 'isoformat'):
                    pay_date = pay_date.isoformat()
                pay_date = str(pay_date)[:20]
                FinancePaymentTransaction.objects.create(
                    id=str(uuid.uuid4()),
                    module_key=lookup_fin,
                    request_id=rid_ph,
                    amount=approved_amt,
                    payment_date=pay_date,
                    method=method_display,
                    notes=f'موافقة إيداع معلّق ترخيص/استشارة (طلب معلق {pk})',
                    branch=branch_filter,
                    created_by_user_id=uid,
                    created_by_username=uname,
                    created_at=timezone.now(),
                )
                _update_source_paid_amount(lookup_fin, rid_ph, new_paid)
            lk_os = (req.linked_module_key or '').strip()
            rid_os = str(req.linked_request_id or '').strip()
            if rid_os and MODULE_KEY_ALIASES.get(lk_os, lk_os) == 'office_service':
                approved_os = _safe_float(req.amount, 0)
                idx_os = FinanceRequestIndex.objects.filter(module_key='office_service', request_id=rid_os).first()
                if not idx_os:
                    idx_os = FinanceRequestIndex.objects.filter(module_key=lk_os, request_id=rid_os).first()
                if not idx_os:
                    return Response({'success': False, 'error': 'الطلب غير موجود في فهرس الماليات'}, status=status.HTTP_404_NOT_FOUND)
                if _is_record_cancelled(idx_os):
                    return Response({'success': False, 'error': 'الطلب ملغي ولا يمكن اعتماد إيداع له'}, status=status.HTTP_400_BAD_REQUEST)
                if approved_os > 0.001:
                    new_paid_os = round(_safe_float(idx_os.paid_amount) + approved_os, 2)
                    price_os = _finance_customer_price_from_index(idx_os)
                    remaining_os = max(0.0, round(price_os - new_paid_os, 2))
                    idx_os.paid_amount = new_paid_os
                    idx_os.remaining_amount = remaining_os
                    idx_os.status = 'paid' if remaining_os <= 0.001 else ('partial' if new_paid_os > 0.001 else 'unpaid')
                    if not (idx_os.created_by_username or '').strip() and (req.created_by_username or '').strip():
                        idx_os.created_by_username = (req.created_by_username or '').strip()
                        idx_os.created_by_user_id = req.created_by_user_id
                    idx_os.updated_at = timezone.now()
                    idx_os.save()
                    pm_os = (req.payment_method or 'cash').strip().lower()
                    method_os = accounts.code_of(pm_os) or ('فيزا' if pm_os in ('bank', 'فيزا', 'visa') else 'كاش')
                    pay_date_os = req.transaction_date or timezone.now().date().isoformat()
                    if hasattr(pay_date_os, 'isoformat'):
                        pay_date_os = pay_date_os.isoformat()
                    pay_date_os = str(pay_date_os)[:20]
                    FinancePaymentTransaction.objects.create(
                        id=str(uuid.uuid4()),
                        module_key='office_service',
                        request_id=rid_os,
                        amount=approved_os,
                        payment_date=pay_date_os,
                        method=method_os,
                        notes=f'موافقة إيداع معلّق خدمة مكتبية (طلب معلق {pk})',
                        branch=branch_filter,
                        created_by_user_id=uid,
                        created_by_username=uname,
                        created_at=timezone.now(),
                    )
                else:
                    _record_office_service_withholding_only_approval(idx_os, req, pk, uid, uname, branch_filter)
                _promote_office_service_pending_daily_withholding(idx_os)
        amt = _safe_float(req.amount, 0)
        tx_date = req.transaction_date or timezone.now().date().isoformat()
        if hasattr(tx_date, 'isoformat'):
            tx_date = tx_date.isoformat()
        tx_date = str(tx_date)[:20] if tx_date else timezone.now().date().isoformat()
        data = {
            'transaction_type': tx_type,
            'amount': amt,
            'category': req.category or ('إيداع معتمد' if tx_type == 'deposit' else 'سحب معتمد'),
            'payment_method': (req.payment_method or 'cash').strip() or 'cash',
            'notes': (req.notes or '') + (f' (من صفحة {req.from_page})' if req.from_page else ''),
            'transaction_date': tx_date,
            'branch': branch_filter,
        }
        lk_note = (req.linked_module_key or '').strip()
        rid_note = str(req.linked_request_id or '').strip()
        if lk_note and rid_note:
            lookup_note = MODULE_KEY_ALIASES.get(lk_note, lk_note)
            link_bit = f'سداد طلب {lookup_note}/{rid_note}'
            if link_bit not in (data['notes'] or ''):
                data['notes'] = f"{(data['notes'] or '').strip()} | {link_bit}".strip(' |')
        if amt > 0.001:
            if tx_type == 'expense':
                qs = _treasury_qs_by_branch(branch_filter or None)
                qs_cash = qs.filter(Q(payment_method='cash') | Q(payment_method__isnull=True) | Q(payment_method__exact=''))
                total_cash_d = _safe_float(qs_cash.filter(transaction_type='deposit').aggregate(v=Sum('amount'))['v'] or 0)
                total_cash_e = _safe_float(qs_cash.filter(transaction_type='expense').aggregate(v=Sum('amount'))['v'] or 0)
                total_cash_t_out = _safe_float(qs.filter(transaction_type='transfer', payment_method='cash_to_bank').aggregate(v=Sum('amount'))['v'] or 0)
                total_cash_t_in = _safe_float(qs.filter(transaction_type='transfer', payment_method='bank_to_cash').aggregate(v=Sum('amount'))['v'] or 0)
                total_cash = round(total_cash_d - total_cash_e - total_cash_t_out + total_cash_t_in, 2)
                total_bank_d = _safe_float(qs.filter(payment_method='bank', transaction_type='deposit').aggregate(v=Sum('amount'))['v'] or 0)
                total_bank_e = _safe_float(qs.filter(payment_method='bank', transaction_type='expense').aggregate(v=Sum('amount'))['v'] or 0)
                total_bank_t_in = _safe_float(qs.filter(transaction_type='transfer', payment_method='cash_to_bank').aggregate(v=Sum('amount'))['v'] or 0)
                total_bank_t_out = _safe_float(qs.filter(transaction_type='transfer', payment_method='bank_to_cash').aggregate(v=Sum('amount'))['v'] or 0)
                total_bank = round(total_bank_d - total_bank_e + total_bank_t_in - total_bank_t_out, 2)
                available = total_cash if (data['payment_method'] == 'cash') else total_bank
                if accounts.is_account_code(data['payment_method']):
                    error = _account_spend_error(data['payment_method'], amt, branch_filter)
                    if error:
                        return Response({'success': False, 'error': error}, status=status.HTTP_400_BAD_REQUEST)
                elif amt > available:
                    return Response({'success': False, 'error': 'الرصيد لا يكفي لتنفيذ السحب'}, status=status.HTTP_400_BAD_REQUEST)
            tb = _treasury_current_balance(branch_filter or None)
            balance_after = round(tb + amt, 2) if tx_type == 'deposit' else round(tb - amt, 2)
            receipt_number = None
            lk = (req.linked_module_key or '').strip()
            rid = str(req.linked_request_id or '').strip()
            if lk and rid:
                lookup = MODULE_KEY_ALIASES.get(lk, lk)
                idx_rec = FinanceRequestIndex.objects.filter(module_key=lookup, request_id=rid).first()
                if not idx_rec:
                    idx_rec = FinanceRequestIndex.objects.filter(module_key=lk, request_id=rid).first()
                if idx_rec and (idx_rec.receipt_number or '').strip():
                    receipt_number = (idx_rec.receipt_number or '').strip()
            TreasuryTransaction.objects.create(
                id=str(uuid.uuid4()),
                transaction_type=tx_type,
                amount=req.amount,
                payment_method=data['payment_method'],
                category=data['category'],
                notes=data['notes'],
                transaction_date=data['transaction_date'],
                balance_after=balance_after,
                receipt_number=receipt_number,
                branch=branch_filter or None,
                created_by_user_id=uid,
                created_by_username=uname,
                created_at=timezone.now(),
                updated_at=timezone.now(),
            )
        req.delete()
        return Response({'success': True})
    except IntegrityError as e:
        logger.exception('pending_treasury_approve integrity pk=%s', pk)
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception as e:
        logger.exception('pending_treasury_approve pk=%s: %s', pk, e)
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


def _reject_office_service_zero_pending(req):
    """رفض طلب خدمة مكتبية: إلغاء الطلب في الفهرس مع تصفير المبالغ."""
    _cancel_linked_finance_on_pending_reject(req)


def _reverse_linked_finance_on_pending_deposit_reject(req):
    """رفض إيداع معلّق مربوط بطلب مالي: إلغاء الطلب مع الإبقاء على السجل."""
    _cancel_linked_finance_on_pending_reject(req)


def _cancel_linked_finance_on_pending_reject(req):
    if (req.request_type or '').lower() != 'deposit':
        return
    lk = (req.linked_module_key or '').strip()
    rid = str(req.linked_request_id or '').strip()
    if not lk or not rid:
        return
    lookup_key = MODULE_KEY_ALIASES.get(lk, lk)
    idx = FinanceRequestIndex.objects.filter(module_key__in=[lk, lookup_key], request_id=rid).first()
    if idx and lookup_key == 'office_service':
        _clear_office_service_daily_withholding_on_pending_cancel(idx)
    _cancel_finance_request_cascade(lk, rid)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def pending_treasury_reject(request, pk):
    """رفض الطلب مع تسجيل السبب ثم حذفه من المعلقة."""
    try:
        req = PendingTreasuryRequest.objects.get(id=pk)
    except PendingTreasuryRequest.DoesNotExist:
        return Response({'success': False, 'error': 'الطلب غير موجود'}, status=status.HTTP_404_NOT_FOUND)
    data = dict(getattr(request, 'data', None) or {})
    reason = (data.get('reason') or data.get('rejection_reason') or '').strip()
    if not reason:
        return Response({'success': False, 'error': 'يجب إدخال سبب الرفض'}, status=status.HTTP_400_BAD_REQUEST)
    now = timezone.now()
    uid = getattr(request.user, 'id', None)
    rejected_uid = str(uid) if uid is not None and str(uid) else None
    if rejected_uid and len(rejected_uid) > 36:
        rejected_uid = rejected_uid[:36]
    try:
        _ensure_treasury_rejection_log_table()
    except (OperationalError, ProgrammingError) as e:
        logger.exception('ensure treasury_rejection_log: %s', e)
        return Response(
            {'success': False, 'error': 'قاعدة البيانات غير مهيأة لسجل الرفض. شغّل: python manage.py init_core_tables'},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )
    try:
        _reverse_linked_finance_on_pending_deposit_reject(req)
        _reject_office_service_zero_pending(req)
        if (req.request_type or '').lower() == 'withdrawal' and (req.linked_module_key or '').strip() == 'office_warehouse':
            from .office_warehouse import reject_office_warehouse_purchase
            wh_error = reject_office_warehouse_purchase(
                req.linked_request_id,
                getattr(request.user, 'username', None),
            )
            if wh_error:
                return Response({'success': False, 'error': wh_error}, status=status.HTTP_400_BAD_REQUEST)
    except Exception as e:
        logger.exception('reverse linked finance on deposit reject: %s', e)
        return Response(
            {'success': False, 'error': f'فشل تحديث المدفوع المرتبط بالطلب: {e}'},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )
    if (req.request_type or '').lower() == 'deposit' and (req.linked_module_key or '').strip() == 'marketing_order' and (req.linked_request_id or '').strip():
        mo = MarketingOrder.objects.filter(id=str(req.linked_request_id).strip()).first()
        if mo:
            try:
                raw_cd = getattr(mo, 'client_data', None) or ''
                cd = json.loads(raw_cd) if isinstance(raw_cd, str) and raw_cd.strip() else (raw_cd if isinstance(raw_cd, dict) else {})
                cd['commission_pending'] = False
                cd['commission_rejected_reason'] = reason
                mo.client_data = json.dumps(cd, ensure_ascii=False)
                mo.updated_at = timezone.now()
                mo.save()
            except Exception:
                pass
    if (req.request_type or '').lower() == 'deposit' and (req.linked_module_key or '').strip() == 'inventory_sale' and (req.linked_request_id or '').strip():
        from .inventory_views import reject_inventory_sale
        reject_inventory_sale(str(req.linked_request_id).strip(), reason)
    try:
        TreasuryRejectionLog.objects.create(
            id=str(uuid.uuid4()),
            pending_request_id=str(pk),
            request_type=req.request_type or '',
            amount=req.amount or 0,
            category=req.category or '',
            payment_method=req.payment_method or '',
            notes=req.notes or '',
            from_page=req.from_page or '',
            linked_module_key=req.linked_module_key or '',
            linked_request_id=req.linked_request_id or '',
            expense_item=req.expense_item or '',
            rejection_reason=reason,
            branch=req.branch or '',
            rejected_by_user_id=rejected_uid,
            rejected_by_username=(getattr(request.user, 'username', None) or '')[:255],
            rejected_at=now,
        )
        req.delete()
    except (OperationalError, ProgrammingError) as e:
        logger.exception('pending_treasury_reject: %s', e)
        err_msg = str(e)
        if 'treasury_rejection_log' in err_msg.lower() or 'does not exist' in err_msg.lower():
            return Response(
                {'success': False, 'error': 'جدول سجل الرفض غير موجود. من مجلد السيرفر شغّل: python manage.py init_core_tables'},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        return Response({'success': False, 'error': err_msg}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
    except Exception as e:
        logger.exception('pending_treasury_reject: %s', e)
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
    return Response({'success': True})


def _rejection_log_to_dict(r):
    return {
        'id': r.id,
        'pending_request_id': r.pending_request_id or '',
        'request_type': r.request_type or '',
        'amount': float(r.amount or 0),
        'category': r.category or '',
        'payment_method': r.payment_method or 'cash',
        'notes': r.notes or '',
        'from_page': r.from_page or '',
        'linked_module_key': r.linked_module_key or '',
        'linked_request_id': r.linked_request_id or '',
        'expense_item': r.expense_item or '',
        'rejection_reason': r.rejection_reason or '',
        'branch': r.branch or '',
        'rejected_by_username': r.rejected_by_username or '',
        'rejected_at': r.rejected_at.isoformat() if r.rejected_at else '',
    }


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def treasury_rejections_list(request):
    """رفضات الخزنة المعلقة — للعرض في صفحات المتابعة (from_page، فرع)."""
    try:
        _ensure_treasury_rejection_log_table()
    except Exception:
        pass
    from_page = (request.query_params.get('from_page') or '').strip()
    branch = (request.query_params.get('branch') or '').strip() or None
    qs = TreasuryRejectionLog.objects.all().order_by('-rejected_at')
    if from_page:
        qs = qs.filter(from_page=from_page)
    if branch and branch in VALID_DATA_BRANCH_SLUGS:
        qs = qs.filter(Q(branch=branch) | Q(branch__isnull=True) | Q(branch=''))
    limit = min(max(int(request.query_params.get('limit') or 80), 1), 200)
    return Response({'items': [_rejection_log_to_dict(r) for r in qs[:limit]]})


# ============ Central Finance ============

def _safe_json_obj(v):
    if isinstance(v, dict):
        return v
    if isinstance(v, str) and v:
        try:
            return json.loads(v)
        except Exception:
            return {}
    return {}


def _extract_receipt_number(module_key, rec):
    if module_key == 'pharmacy_licenses':
        ld = _safe_json_obj(getattr(rec, 'location_data', None))
        return str(ld.get('receipt_number') or '').strip()
    if module_key == 'pharmacist_registration':
        pd = _safe_json_obj(getattr(rec, 'pharmacist_data', None))
        return str(pd.get('receipt_number') or '').strip()
    fd = _safe_json_obj(getattr(rec, 'form_data', None))
    if fd.get('receipt_number'):
        return str(fd.get('receipt_number') or '').strip()
    cd = _safe_json_obj(getattr(rec, 'client_data', None))
    return str(cd.get('receipt_number') or '').strip()


def _pharmacy_license_client_from_record(rec):
    """اسم/تواصل العميل من أعمدة الترخيص أو من بيانات صاحب الرخصة في location_data."""
    name = (getattr(rec, 'client_name', None) or '').strip()
    phone = (getattr(rec, 'client_mobile', None) or '').strip()
    national_id = (getattr(rec, 'client_national_id', None) or '').strip()
    address = (getattr(rec, 'client_address', None) or '').strip()
    ld = _safe_json_obj(getattr(rec, 'location_data', None))
    if not name:
        name = (
            (ld.get('owner_name') or '').strip()
            or (ld.get('pharmacy_owner') or '').strip()
            or (ld.get('license_applicant') or '').strip()
        )
    if not phone:
        phone = (ld.get('owner_mobile') or ld.get('client_phone') or '').strip()
    if not national_id:
        national_id = (ld.get('owner_national_id') or ld.get('national_id') or '').strip()
    if not address:
        address = (ld.get('owner_address') or ld.get('shop_address') or '').strip()
    return {
        'name': name,
        'phone': phone,
        'national_id': national_id,
        'address': address,
    }


def _extract_customer_name(module_key, rec):
    if module_key == 'customers':
        return rec.client_name or ''
    if module_key == 'pharmacy_licenses':
        return _pharmacy_license_client_from_record(rec).get('name') or ''
    if module_key in ['pharmacy_marketing_sale', 'licensed_warehouse_marketing', 'place_warehouse_marketing', 'clinic_medical_center_marketing', 'preliminary_inspection_sale', 'engineering_drawing_request', 'facility_search_request']:
        cd = _safe_json_obj(getattr(rec, 'client_data', None))
        return cd.get('client_name') or cd.get('name') or ''
    if module_key == 'pharmacist_registration':
        pd = _safe_json_obj(getattr(rec, 'pharmacist_data', None))
        return pd.get('name') or pd.get('pharmacist_name') or ''
    if module_key in ['certificate', 'legal_consultation']:
        cd = _safe_json_obj(getattr(rec, 'client_data', None))
        return cd.get('client_name') or cd.get('name') or ''
    if module_key == 'marketing_order':
        cd = _safe_json_obj(getattr(rec, 'client_data', None))
        return cd.get('client_name') or cd.get('name') or ''
    return ''


def _extract_customer_contact(module_key, rec):
    out = {'phone': '', 'national_id': '', 'address': ''}
    if module_key == 'customers':
        out['phone'] = rec.phone or ''
        out['national_id'] = rec.national_id or ''
        out['address'] = rec.address or ''
        return out
    if module_key == 'pharmacy_licenses':
        plc = _pharmacy_license_client_from_record(rec)
        out['phone'] = plc.get('phone') or ''
        out['national_id'] = plc.get('national_id') or ''
        out['address'] = plc.get('address') or ''
        return out
    cd = _safe_json_obj(getattr(rec, 'client_data', None))
    pd = _safe_json_obj(getattr(rec, 'pharmacist_data', None))
    if module_key == 'pharmacist_registration':
        out['phone'] = pd.get('phone') or pd.get('mobile') or ''
        out['national_id'] = pd.get('national_id') or pd.get('national_id_number') or ''
        out['address'] = pd.get('address') or ''
    else:
        out['phone'] = cd.get('client_phone') or cd.get('phone') or cd.get('mobile') or ''
        out['national_id'] = cd.get('national_id') or cd.get('client_national_id') or ''
        out['address'] = cd.get('client_address') or cd.get('address') or ''
    return out


def _listing_type_label_pharmacy_sale(marketing_data):
    md = _safe_json_obj(marketing_data)
    lt = (md.get('listing_type') or 'sale').strip()
    return {
        'sale': 'صيدلية للبيع',
        'rent': 'إيجار صيدلية',
        'license_sale': 'بيع رخصة',
    }.get(lt, lt)


def _marketing_order_title_detail(rec):
    """نوع المنشأة ونوع المعاملة من order_data (طلبات تسويق)."""
    od = _safe_json_obj(getattr(rec, 'order_data', None))
    main = (od.get('main_type') or '').strip()
    if main == 'tashteebat':
        return 'تشطيبات'
    ft = (od.get('facility_type') or '').strip()
    rt = (od.get('request_type') or '').strip()
    if ft and rt:
        return f"{ft}، {rt}"
    if ft:
        return ft
    if rt:
        return rt
    ot = (getattr(rec, 'order_type', None) or '').strip()
    if ot and ot not in ('pharmacy_rent_buy_sell', 'tashteebat'):
        return ot
    return ''


def _extract_title(module_key, rec):
    default = f"{module_key} - {rec.id}"
    cname = _extract_customer_name(module_key, rec) or getattr(rec, 'client_name', None) or rec.id
    if module_key == 'pharmacy_licenses':
        lt = (getattr(rec, 'license_type', None) or '').strip()
        if lt:
            return f"ترخيص ({lt}) — {cname}"
        return f"ترخيص صيدلية — {cname}"
    if module_key == 'customers':
        return f"عميل — {cname}"
    if module_key == 'certificate':
        ct = (getattr(rec, 'certificate_type', None) or '').strip()
        return f"شهادات ({ct}) — {cname}" if ct else f"شهادات — {cname}"
    if module_key == 'legal_consultation':
        ct = (getattr(rec, 'consultation_type', None) or '').strip()
        return f"استشارات قانونية ({ct}) — {cname}" if ct else f"استشارات قانونية — {cname}"
    if module_key == 'pharmacy_marketing_sale':
        detail = _listing_type_label_pharmacy_sale(getattr(rec, 'marketing_data', None))
        return f"تسويق صيدلية ({detail}) — {cname}"
    if module_key == 'marketing_order':
        detail = _marketing_order_title_detail(rec)
        if detail:
            return f"طلبات ({detail}) — {cname}"
        return f"طلبات — {cname}"
    return default


# تحويل pharmacy_license (من الفرونت) إلى pharmacy_licenses (المستخدم في الـ sync)
MODULE_KEY_ALIASES = {'pharmacy_license': 'pharmacy_licenses'}
FINANCE_STATUS_CANCELLED = 'cancelled'


def _is_record_cancelled(rec):
    return (getattr(rec, 'status', None) or '').strip().lower() == FINANCE_STATUS_CANCELLED

# العملاء (قائمة العملاء) غير مرتبطين بالماليات/التقارير/بيانات النشاط
FINANCE_MODULES = {
    'pharmacy_licenses': {'model': PharmacyLicense, 'price_field': 'net_amount', 'paid_field': 'amount_paid'},
    'pharmacy_marketing_sale': {'model': PharmacyMarketingSale, 'price_field': 'price', 'paid_field': 'paid_amount'},
    'preliminary_inspection_sale': {'model': PreliminaryInspectionSale, 'price_field': 'price', 'paid_field': 'paid_amount'},
    'licensed_warehouse_marketing': {'model': LicensedWarehouseMarketing, 'price_field': 'price', 'paid_field': 'paid_amount'},
    'place_warehouse_marketing': {'model': PlaceWarehouseMarketing, 'price_field': 'price', 'paid_field': 'paid_amount'},
    'clinic_medical_center_marketing': {'model': ClinicMedicalCenterMarketing, 'price_field': 'price', 'paid_field': 'paid_amount'},
    'pharmacist_registration': {'model': PharmacistRegistration, 'price_field': 'price', 'paid_field': 'paid_amount'},
    'engineering_drawing_request': {'model': EngineeringDrawingRequest, 'price_field': 'price', 'paid_field': 'paid_amount'},
    'facility_search_request': {'model': FacilitySearchRequest, 'price_field': 'price', 'paid_field': 'paid_amount'},
    'certificate': {'model': Certificate, 'price_field': 'price', 'paid_field': 'paid_amount'},
    'legal_consultation': {'model': LegalConsultation, 'price_field': 'net_amount', 'paid_field': 'paid_amount'},
    'marketing_order': {'model': MarketingOrder, 'price_field': 'net_amount', 'paid_field': 'paid_amount'},
}


_FINANCE_SYNC_LOCK = threading.Lock()


def _approved_payment_paid_map():
    """مجموع السداد المعتمد لكل ترخيص/استشارة، بنفس فلتر الدالة الفردية."""
    paid = {}
    rows = (
        FinancePaymentTransaction.objects.exclude(status=FINANCE_STATUS_CANCELLED)
        .filter(module_key__in=('pharmacy_licenses', 'pharmacy_license', 'legal_consultation'))
        .values('module_key', 'request_id')
        .annotate(total=Sum('amount'))
    )
    for row in rows:
        rid = str(row.get('request_id') or '')
        if not rid:
            continue
        mk = (row.get('module_key') or '').strip()
        amount = _safe_float(row.get('total'), 0)
        if mk in ('pharmacy_licenses', 'pharmacy_license'):
            key = ('pharmacy_licenses', rid)
            paid[key] = paid.get(key, 0.0) + amount
        elif mk == 'legal_consultation':
            paid[('legal_consultation', rid)] = amount
    return paid


def _finance_index_paid_from_approved_payments(module_key, request_id):
    """
    لترخيص الصيدلية والاستشارة القانونية: المدفوع في فهرس الماليات = مجموع سجلات السداد المعتمدة فقط.
    لا نستخدم عمود المصدر (amount_paid / paid_amount) لأنه يعكس «ما تم إدخاله» قبل اعتماد الماليات فيُصفر فرق الإيداع المعلّق.
    """
    rid = str(request_id)
    if module_key == 'pharmacy_licenses':
        qs = FinancePaymentTransaction.objects.filter(
            request_id=rid,
            module_key__in=('pharmacy_licenses', 'pharmacy_license'),
        ).exclude(status=FINANCE_STATUS_CANCELLED)
    elif module_key == 'legal_consultation':
        qs = FinancePaymentTransaction.objects.filter(
            request_id=rid, module_key='legal_consultation',
        ).exclude(status=FINANCE_STATUS_CANCELLED)
    else:
        return 0.0
    return _safe_float(qs.aggregate(v=Sum('amount'))['v'] or 0, 0)


def _finance_extra_from_pharmacy_record(rec):
    gross = _safe_float(getattr(rec, 'service_value', 0))
    expenses = max(0.0, _safe_float(getattr(rec, 'service_expenses', 0)))
    net = max(0.0, _safe_float(getattr(rec, 'net_amount', 0)))
    if net <= 0.001 and gross > 0.001:
        net = max(0.0, round(gross - expenses, 2))
    ep = {
        'service_gross': round(gross, 2),
        'service_expenses': round(expenses, 2),
        'net_amount': round(net, 2),
    }
    amount_paid = _safe_float(getattr(rec, 'amount_paid', 0))
    if amount_paid > 0.001:
        ep['submitted_paid_amount'] = round(amount_paid, 2)
    return ep


def _finance_extra_from_legal_record(rec):
    gross = _safe_float(getattr(rec, 'price', 0))
    expenses = max(0.0, _safe_float(getattr(rec, 'service_expenses', 0)))
    net = max(0.0, _safe_float(getattr(rec, 'net_amount', 0)))
    if net <= 0.001 and gross > 0.001:
        net = max(0.0, round(gross - expenses, 2))
    ep = {
        'service_gross': round(gross, 2),
        'service_expenses': round(expenses, 2),
        'net_amount': round(net, 2),
    }
    paid = _safe_float(getattr(rec, 'paid_amount', 0))
    if paid > 0.001:
        ep['submitted_paid_amount'] = round(paid, 2)
    return ep


def _merge_finance_extra_payload(idx, new_obj):
    if not new_obj:
        return
    existing = _finance_extra_payload_obj(getattr(idx, 'extra_payload', None)) or {}
    merged = {**existing, **new_obj}
    _save_finance_extra_payload(idx, merged)


def _finance_index_stamp(value):
    if value is None:
        return ''
    if hasattr(value, 'isoformat'):
        return value.isoformat()
    return str(value)


def _merged_finance_extra_payload_text(idx, new_obj):
    if not new_obj:
        return getattr(idx, 'extra_payload', None)
    existing = _finance_extra_payload_obj(getattr(idx, 'extra_payload', None)) or {}
    merged = {**existing, **new_obj}
    return json.dumps(merged, ensure_ascii=False)


def _finance_index_row_matches(idx, values, branch_val):
    if (idx.title or '') != (values['title'] or ''):
        return False
    if (idx.customer_name or '') != (values['customer_name'] or ''):
        return False
    if (getattr(idx, 'customer_phone', None) or '') != (values['customer_phone'] or ''):
        return False
    if (getattr(idx, 'customer_national_id', None) or '') != (values['customer_national_id'] or ''):
        return False
    if (getattr(idx, 'customer_address', None) or '') != (values['customer_address'] or ''):
        return False
    if (getattr(idx, 'receipt_number', None) or '') != (values['receipt_number'] or ''):
        return False
    if round(_safe_float(idx.price), 2) != round(_safe_float(values['price']), 2):
        return False
    if round(_safe_float(idx.paid_amount), 2) != round(_safe_float(values['paid_amount']), 2):
        return False
    if round(_safe_float(idx.remaining_amount), 2) != round(_safe_float(values['remaining_amount']), 2):
        return False
    if (idx.status or '') != (values['status'] or ''):
        return False
    # Rows synced before UTCDateTimeField sit exactly 3h behind their source; leave those as they are.
    source_at, index_at = values['updated_at'], idx.updated_at
    legacy_shift = bool(connection.vendor == 'postgresql' and source_at and index_at
                        and source_at - index_at == timedelta(hours=3))
    if not legacy_shift and _finance_index_stamp(index_at) != _finance_index_stamp(source_at):
        return False
    if branch_val is not None and (idx.branch or None) != branch_val:
        return False
    if (idx.extra_payload or None) != (values['extra_payload'] or None):
        return False
    return True


def _upsert_finance_index_for_record(module_key, rec, index_map=None, paid_map=None):
    """تحديث أو إنشاء صف في فهرس الماليات لسجل مصدر واحد (مثلاً بعد حفظ طلب تسويق)."""
    cfg = FINANCE_MODULES.get(module_key)
    if not cfg or not rec:
        return
    rid = str(rec.id)
    if index_map is not None:
        existing = index_map.get((module_key, rid))
    else:
        existing = FinanceRequestIndex.objects.filter(module_key=module_key, request_id=rec.id).first()
    if existing and _is_record_cancelled(existing):
        return
    now = timezone.now()
    price_field = cfg['price_field']
    paid_field = cfg['paid_field']
    price_val = _safe_float(getattr(rec, price_field, 0), 0)
    paid_val = _safe_float(getattr(rec, paid_field, 0), 0)
    if module_key in ('pharmacy_licenses', 'legal_consultation'):
        if paid_map is not None:
            paid_val = _safe_float(paid_map.get((module_key, rid), 0), 0)
        else:
            paid_val = _finance_index_paid_from_approved_payments(module_key, rec.id)
    extra_ep = None
    if module_key == 'pharmacy_licenses':
        extra_ep = _finance_extra_from_pharmacy_record(rec)
    elif module_key == 'legal_consultation':
        extra_ep = _finance_extra_from_legal_record(rec)
    if extra_ep:
        gross_price = _finance_customer_gross_price(extra_ep, price_val)
        if gross_price > 0.001:
            price_val = gross_price
    if module_key == 'marketing_order' and price_val <= 0 and paid_val <= 0:
        FinanceRequestIndex.objects.filter(module_key=module_key, request_id=rec.id).delete()
        if index_map is not None:
            index_map.pop((module_key, rid), None)
        return
    if price_val > 0.001:
        paid_val = min(paid_val, price_val)
    remaining = max(price_val - paid_val, 0)
    status = 'paid' if remaining <= 0 else ('partial' if paid_val > 0 else 'unpaid')
    idx = existing
    branch_val = getattr(rec, 'branch', None) if hasattr(rec, 'branch') else None
    contact = _extract_customer_contact(module_key, rec)
    title = _extract_title(module_key, rec)
    customer_name = _extract_customer_name(module_key, rec)
    receipt_number = _extract_receipt_number(module_key, rec)
    updated_at = getattr(rec, 'updated_at', now) or now
    if idx:
        extra_text = idx.extra_payload
        if module_key == 'pharmacy_licenses':
            extra_text = _merged_finance_extra_payload_text(idx, extra_ep or _finance_extra_from_pharmacy_record(rec))
        elif module_key == 'legal_consultation':
            extra_text = _merged_finance_extra_payload_text(idx, extra_ep or _finance_extra_from_legal_record(rec))
        values = {
            'title': title,
            'customer_name': customer_name,
            'customer_phone': contact.get('phone') or '',
            'customer_national_id': contact.get('national_id') or '',
            'customer_address': contact.get('address') or '',
            'receipt_number': receipt_number,
            'price': price_val,
            'paid_amount': paid_val,
            'remaining_amount': remaining,
            'status': status,
            'updated_at': updated_at,
            'extra_payload': extra_text,
        }
        if index_map is not None and _finance_index_row_matches(idx, values, branch_val):
            return
        idx.title = title
        idx.customer_name = customer_name
        idx.customer_phone = values['customer_phone']
        idx.customer_national_id = values['customer_national_id']
        idx.customer_address = values['customer_address']
        idx.receipt_number = receipt_number
        idx.price = price_val
        idx.paid_amount = paid_val
        idx.remaining_amount = remaining
        idx.status = status
        idx.updated_at = updated_at
        if branch_val is not None:
            idx.branch = branch_val
        if extra_text != idx.extra_payload:
            idx.extra_payload = extra_text
        idx.save()
    else:
        extra_ep_create = extra_ep
        if module_key == 'pharmacy_licenses':
            extra_ep_create = extra_ep or _finance_extra_from_pharmacy_record(rec)
        elif module_key == 'legal_consultation':
            extra_ep_create = extra_ep or _finance_extra_from_legal_record(rec)
        idx = FinanceRequestIndex.objects.create(
            id=str(uuid.uuid4()),
            module_key=module_key,
            request_id=rec.id,
            title=title,
            customer_name=customer_name,
            customer_phone=contact.get('phone') or '',
            customer_national_id=contact.get('national_id') or '',
            customer_address=contact.get('address') or '',
            receipt_number=receipt_number,
            price=price_val,
            paid_amount=paid_val,
            remaining_amount=remaining,
            status=status,
            branch=branch_val,
            created_at=getattr(rec, 'created_at', now) or now,
            updated_at=updated_at,
            extra_payload=json.dumps(extra_ep_create, ensure_ascii=False) if extra_ep_create else None,
        )
        if index_map is not None:
            index_map[(module_key, rid)] = idx


def _sync_finance_index():
    with _FINANCE_SYNC_LOCK:
        index_map = {
            (row.module_key, str(row.request_id)): row
            for row in FinanceRequestIndex.objects.all()
        }
        paid_map = _approved_payment_paid_map()
        for module_key, cfg in FINANCE_MODULES.items():
            for rec in cfg['model'].objects.all().iterator(chunk_size=500):
                _upsert_finance_index_for_record(module_key, rec, index_map=index_map, paid_map=paid_map)


def _finance_idx_to_dict(rec):
    cancelled = _is_record_cancelled(rec)
    return {
        'id': rec.id,
        'module_key': rec.module_key,
        'request_id': rec.request_id,
        'title': rec.title or '',
        'customer_name': rec.customer_name or '',
        'customer_phone': getattr(rec, 'customer_phone', None) or '',
        'customer_national_id': getattr(rec, 'customer_national_id', None) or '',
        'customer_address': getattr(rec, 'customer_address', None) or '',
        'price': 0 if cancelled else _safe_float(rec.price),
        'paid_amount': 0 if cancelled else _safe_float(rec.paid_amount),
        'remaining_amount': 0 if cancelled else _safe_float(rec.remaining_amount),
        'status': rec.status or '',
        'branch': getattr(rec, 'branch', None),
        'created_by_user_id': getattr(rec, 'created_by_user_id', None) or '',
        'created_by_username': getattr(rec, 'created_by_username', None) or '',
        'created_at': rec.created_at,
        'updated_at': rec.updated_at,
        'extra_payload': getattr(rec, 'extra_payload', None) or '',
        'receipt_number': getattr(rec, 'receipt_number', None) or '',
    }


def _finance_request_total_expenses(module_key, request_id):
    rid = str(request_id or '').strip()
    keys = _finance_payment_module_keys(module_key)
    db_sum = _safe_float(
        FinanceExpenseTransaction.objects.filter(module_key__in=keys, request_id=rid).exclude(status=FINANCE_STATUS_CANCELLED).aggregate(v=Sum('amount'))['v'] or 0
    )
    return round(db_sum, 2)


def _finance_payment_to_dict(rec):
    m = (rec.method or '').strip().lower()
    pm = accounts.code_of(m) or ('bank' if m in ('bank', 'فيزا', 'visa') or 'بنك' in m or 'حساب' in m else 'cash')
    return {
        'id': rec.id,
        'module_key': rec.module_key,
        'request_id': rec.request_id,
        'amount': 0 if _is_record_cancelled(rec) else _safe_float(rec.amount),
        'payment_date': rec.payment_date or '',
        'method': rec.method or '',
        'payment_method': pm,
        'notes': rec.notes or '',
        'status': getattr(rec, 'status', None) or 'active',
        'created_by_user_id': getattr(rec, 'created_by_user_id', None) or '',
        'created_by_username': getattr(rec, 'created_by_username', None) or '',
        'created_at': rec.created_at,
    }


def _finance_expense_to_dict(rec, payment_method=None):
    pm = (payment_method or '').strip().lower()
    if pm in ('bank', 'فيزا', 'visa', 'بنك', 'حساب بنكي'):
        pm = 'bank'
    elif pm in ('cash', 'كاش', 'نقدي', 'نقدا', 'نقداً'):
        pm = 'cash'
    elif pm and not accounts.is_account_code(pm):
        pm = 'bank' if not _treasury_payment_is_cash(pm) else 'cash'
    return {
        'id': rec.id,
        'module_key': rec.module_key,
        'request_id': rec.request_id,
        'amount': 0 if _is_record_cancelled(rec) else _safe_float(rec.amount),
        'expense_item': rec.expense_item or '',
        'notes': rec.notes or '',
        'expense_date': rec.expense_date or '',
        'status': getattr(rec, 'status', None) or 'active',
        'created_at': rec.created_at,
        'payment_method': pm or '',
        'method': 'بنك' if pm == 'bank' else ('كاش' if pm == 'cash' else (pm if accounts.is_account_code(pm) else '')),
    }


def _expense_notes_with_method(notes, payment_method):
    code = accounts.code_of(str(payment_method or ''))
    if code:
        # the code in brackets survives a rename
        method_label = f'{accounts.names([code])[code]} ({code})'
    else:
        method_label = 'بنك' if str(payment_method or '').strip().lower() == 'bank' else 'كاش'
    base = str(notes or '').strip()
    marker = f'الطريقة: {method_label}'
    if marker in base:
        return base
    return f'{base} — {marker}' if base else marker


def _payment_method_from_expense_notes(notes):
    text = str(notes or '')
    account = re.search(r'الطريقة: [^—]*\((a\d+)\)', text)
    if account:
        return account.group(1)
    if 'الطريقة: بنك' in text or 'الطريقة: فيزا' in text or 'طريقة السحب: بنك' in text:
        return 'bank'
    if 'الطريقة: كاش' in text or 'طريقة السحب: كاش' in text:
        return 'cash'
    return ''


def _attach_expense_payment_methods(module_key, request_id, expenses):
    """يربط كل مصروف مسجّل بحركة الخزنة المقابلة عشان تظهر طريقة السحب."""
    rid = str(request_id or '').strip()
    keys = set(_finance_payment_module_keys(module_key))
    treasury_rows = []
    if rid:
        for tx in TreasuryTransaction.objects.filter(transaction_type='expense', notes__icontains=rid).order_by('created_at'):
            if _is_record_cancelled(tx):
                continue
            mk, parsed = _parse_finance_link_from_treasury_notes(tx.notes or '')
            if parsed and parsed != rid:
                continue
            if mk and MODULE_KEY_ALIASES.get(mk, mk) not in keys and mk not in keys:
                continue
            treasury_rows.append(tx)
    used = set()
    attached = []
    for exp in expenses:
        row = _finance_expense_to_dict(exp)
        method = _payment_method_from_expense_notes(getattr(exp, 'notes', None))
        match = None
        exp_amount = _safe_float(getattr(exp, 'amount', 0))
        exp_date = str(getattr(exp, 'expense_date', '') or '')[:10]
        for tx in treasury_rows:
            if tx.id in used:
                continue
            if abs(_safe_float(tx.amount) - exp_amount) > 0.02:
                continue
            if exp_date and str(tx.transaction_date or '')[:10] == exp_date:
                match = tx
                break
        if match is None:
            for tx in treasury_rows:
                if tx.id in used:
                    continue
                if abs(_safe_float(tx.amount) - exp_amount) <= 0.02:
                    match = tx
                    break
        if match is not None:
            used.add(match.id)
            method = accounts.code_of(match.payment_method) or ('cash' if _treasury_payment_is_cash(match.payment_method) else 'bank')
        if method:
            row['payment_method'] = method
            row['method'] = accounts.code_of(method) or ('بنك' if method == 'bank' else 'كاش')
        attached.append(row)
    return attached


def _update_source_paid_amount(module_key, request_id, paid_amount):
    cfg = FINANCE_MODULES.get(module_key)
    if not cfg:
        return
    model = cfg['model']
    paid_field = cfg['paid_field']
    update_data = {paid_field: paid_amount, 'updated_at': timezone.now()}
    try:
        model.objects.filter(id=request_id).update(**update_data)
    except Exception:
        pass


def _parse_finance_link_from_treasury_notes(notes):
    note = (notes or '').strip()
    m = re.search(r'office_service/([a-f0-9-]{36})', note, re.IGNORECASE)
    if m:
        return 'office_service', m.group(1)
    bare = re.search(
        r'(pharmacy_license|pharmacy_licenses|legal_consultation|office_service)/([a-f0-9-]{36})',
        note,
        re.IGNORECASE,
    )
    if bare:
        mk_raw = bare.group(1)
        mk = MODULE_KEY_ALIASES.get(mk_raw, mk_raw)
        return mk, bare.group(2)
    patterns = (
        r'صاف[ٍي]\s*خزنة\s+(\S+?)/([a-f0-9-]{36})',
        r'سداد\s+طلب\s+(\S+?)/([a-f0-9-]{36})',
        r'إلغاء\s+سداد\s+طلب\s+(\S+?)/([a-f0-9-]{36})',
        r'تعديل\s+سداد\s+طلب\s+(\S+?)/([a-f0-9-]{36})',
    )
    for pat in patterns:
        m = re.search(pat, note, re.IGNORECASE)
        if m:
            mk_raw, rid = m.group(1), m.group(2)
            mk = MODULE_KEY_ALIASES.get(mk_raw, mk_raw)
            return mk, rid
    return None, None


def _resolve_finance_link_for_treasury_tx(rec, pay_index=None):
    """ربط حركة الخزنة بالطلب المالي — من الملاحظات أو من سجل السداد المطابق."""
    mk, rid = _parse_finance_link_from_treasury_notes(getattr(rec, 'notes', None))
    if mk and rid:
        return mk, rid
    if str(getattr(rec, 'transaction_type', '') or '') != 'deposit':
        return None, None
    cat = str(getattr(rec, 'category', None) or '')
    if 'سداد عميل' not in cat and not cat.strip().startswith('سداد طلب'):
        return None, None
    amt = round(_safe_float(getattr(rec, 'amount', 0)), 2)
    d = str(getattr(rec, 'transaction_date', None) or '')[:10]
    if amt <= 0.001 or not d:
        return None, None
    if pay_index is not None:
        matches = pay_index.get((amt, d)) or []
        if matches:
            pay = matches[0]
            return pay.get('module_key'), str(pay.get('request_id'))
        return None, None
    pay_qs = FinancePaymentTransaction.objects.filter(amount=amt).exclude(status=FINANCE_STATUS_CANCELLED)
    pay_qs = pay_qs.filter(payment_date__startswith=d)
    pay = pay_qs.filter(
        module_key__in=('pharmacy_licenses', 'pharmacy_license', 'legal_consultation', 'office_service')
    ).order_by('-created_at').first()
    if pay:
        return pay.module_key, str(pay.request_id)
    return None, None


def _finance_request_payment_status_label(idx):
    if not idx or _is_record_cancelled(idx):
        return 'ملغي'
    price = _safe_float(getattr(idx, 'price', 0))
    paid = _safe_float(getattr(idx, 'paid_amount', 0))
    remaining = _safe_float(getattr(idx, 'remaining_amount', 0))
    if remaining <= 0.001 and price > 0.001:
        remaining = max(0.0, round(price - paid, 2))
    if paid <= 0.001:
        return 'غير مدفوع'
    if remaining <= 0.001 or (price > 0.001 and paid >= price - 0.01):
        return 'مدفوع'
    return 'جزئي'


def _treasury_payment_status_for_tx(rec, status_idx=None, pay_index=None):
    if _is_record_cancelled(rec):
        return 'ملغي'
    mk, rid = _resolve_finance_link_for_treasury_tx(rec, pay_index=pay_index)
    if not mk or not rid:
        return None
    canon = MODULE_KEY_ALIASES.get(mk, mk)
    if status_idx is not None:
        return status_idx.get((mk, str(rid))) or status_idx.get((canon, str(rid)))
    idx = FinanceRequestIndex.objects.filter(module_key__in=[canon, mk], request_id=str(rid)).first()
    if not idx:
        return None
    return _finance_request_payment_status_label(idx)


def _treasury_tx_field(tx, key, default=''):
    if isinstance(tx, dict):
        return tx.get(key, default)
    return getattr(tx, key, default)


def _is_office_withholding_settlement_treasury_tx(tx):
    note = str(_treasury_tx_field(tx, 'notes', '') or '')
    tx_type = str(_treasury_tx_field(tx, 'transaction_type', '') or '')
    cat = str(_treasury_tx_field(tx, 'category', '') or '')
    if 'office_service/' not in note:
        return False
    if tx_type == 'deposit' and 'يُخصم بالمستقطعات' in note:
        return True
    if tx_type == 'expense' and 'مستقطعات' in cat and 'خصم مستقطعات من الإيداع' in note:
        return True
    return False


def _is_request_service_expense_treasury_tx_dict(tx):
    if _is_record_cancelled(tx):
        return False
    tx_type = str(_treasury_tx_field(tx, 'transaction_type', '') or '').strip()
    if tx_type != 'expense':
        return False
    notes = str(_treasury_tx_field(tx, 'notes', '') or '')
    if 'مصروف طلب' in notes:
        return True
    mk, rid = _parse_finance_link_from_treasury_notes(notes)
    return bool(mk and rid)


def _is_finance_linked_treasury_tx(tx):
    cat = str(_treasury_tx_field(tx, 'category', '') or '').strip()
    notes = str(_treasury_tx_field(tx, 'notes', '') or '')
    if cat.startswith('سداد طلب'):
        return True
    mk, rid = _parse_finance_link_from_treasury_notes(notes)
    return bool(mk and rid)


def _is_standalone_treasury_closing_tx(tx):
    """حركة خزنة مباشرة (إيداع/مصروف من شاشة الخزنة) — ليست مرآة لسداد طلب مالي."""
    tx_type = str(_treasury_tx_field(tx, 'transaction_type', '') or '')
    if tx_type not in ('deposit', 'expense'):
        return False
    if _is_office_withholding_settlement_treasury_tx(tx):
        return False
    if _is_finance_linked_treasury_tx(tx):
        return False
    return True


def _treasury_payment_bucket(pm):
    m = str(pm or '').strip().lower()
    if accounts.is_account_code(m):
        return m
    if m == 'bank':
        return 'bank'
    return 'cash'


def _treasury_row_to_closing_dict(r):
    return {
        'id': r.get('id') if isinstance(r, dict) else r.id,
        'transaction_type': _treasury_tx_field(r, 'transaction_type'),
        'amount': _safe_float(_treasury_tx_field(r, 'amount')),
        'transaction_date': str(_treasury_tx_field(r, 'transaction_date', '') or '')[:10],
        'payment_method': _treasury_tx_field(r, 'payment_method'),
        'section': _treasury_tx_field(r, 'section'),
        'category': _treasury_tx_field(r, 'category'),
        'notes': _treasury_tx_field(r, 'notes'),
        'receipt_number': _treasury_tx_field(r, 'receipt_number'),
        'created_by_username': _treasury_tx_field(r, 'created_by_username'),
        'branch': _treasury_tx_field(r, 'branch'),
    }


def _finance_payment_module_keys(module_key):
    canon = MODULE_KEY_ALIASES.get(module_key, module_key)
    keys = {module_key, canon}
    for alias, target in MODULE_KEY_ALIASES.items():
        if target == canon:
            keys.add(alias)
    return list(keys)


def _apply_finance_payment_deletion_index(pay):
    amount = _safe_float(pay.amount)
    module_key, request_id = pay.module_key, pay.request_id
    idx = FinanceRequestIndex.objects.filter(module_key=module_key, request_id=request_id).first()
    if not idx:
        canon = MODULE_KEY_ALIASES.get(module_key, module_key)
        idx = FinanceRequestIndex.objects.filter(module_key=canon, request_id=request_id).first()
    if idx:
        new_paid = max(0, _safe_float(idx.paid_amount) - amount)
        idx.paid_amount = new_paid
        idx.remaining_amount = max(0, _safe_float(idx.price) - new_paid)
        idx.status = 'paid' if idx.remaining_amount <= 0 else ('partial' if new_paid > 0 else 'unpaid')
        idx.updated_at = timezone.now()
        ep_obj = _finance_extra_payload_obj(getattr(idx, 'extra_payload', None)) or {}
        if ep_obj and 'submitted_paid_amount' in ep_obj:
            ep_obj['submitted_paid_amount'] = round(new_paid, 2)
            _save_finance_extra_payload(idx, ep_obj)
        idx.save()
        canon = MODULE_KEY_ALIASES.get(module_key, module_key)
        _update_source_paid_amount(canon, request_id, new_paid)


def _office_service_customer_from_treasury_notes(notes):
    note = (notes or '').strip()
    if ' - ' not in note:
        return ''
    return note.split(' - ', 1)[0].strip()


def _treasury_match_amount_key(amount):
    try:
        return str(Decimal(str(amount)).quantize(Decimal('0.01')))
    except Exception:
        return '0.00'


def _treasury_rows_linked_to_payment(pay, transaction_type=None, treasury_candidates=None):
    amount = _safe_float(pay.amount)
    payment_date = (pay.payment_date or '')[:10]
    module_key, request_id = pay.module_key, pay.request_id
    link_token = f'{module_key}/{request_id}'
    canon = MODULE_KEY_ALIASES.get(module_key, module_key)
    canon_token = f'{canon}/{request_id}'
    office_token = f'office_service/{request_id}'
    if treasury_candidates is None:
        qs = TreasuryTransaction.objects.filter(amount=amount, transaction_date=payment_date)
        if transaction_type:
            qs = qs.filter(transaction_type=transaction_type)
        if pay.created_by_username:
            qs = qs.filter(created_by_username=pay.created_by_username)
        candidates = list(qs)
    else:
        amount_key = _treasury_match_amount_key(pay.amount)
        if isinstance(treasury_candidates, dict):
            pool = treasury_candidates.get((amount_key, payment_date), [])
        else:
            pool = treasury_candidates
        candidates = []
        for tx in pool:
            if not isinstance(treasury_candidates, dict):
                if _treasury_match_amount_key(getattr(tx, 'amount', 0)) != amount_key:
                    continue
                if str(getattr(tx, 'transaction_date', '') or '') != payment_date:
                    continue
            if transaction_type and str(getattr(tx, 'transaction_type', '') or '') != transaction_type:
                continue
            if pay.created_by_username and str(getattr(tx, 'created_by_username', '') or '') != str(pay.created_by_username):
                continue
            candidates.append(tx)
    qs = candidates
    matched = []
    seen = set()

    def _add(tx):
        if tx.id not in seen:
            seen.add(tx.id)
            matched.append(tx)

    for tx in qs:
        if _is_record_cancelled(tx):
            continue
        note = (tx.notes or '').strip()
        cat = (tx.category or '').strip()
        linked = link_token in note or canon_token in note or office_token in note
        if linked:
            if transaction_type == 'deposit':
                if (
                    office_token in note
                    or 'سداد' in cat
                    or 'سداد' in note
                    or 'صاف' in note
                    or 'موافقة' in note
                    or 'إيداع' in note
                ):
                    _add(tx)
            elif transaction_type == 'expense':
                if (
                    office_token in note
                    or 'مستقطعات' in cat
                    or 'إلغاء سداد' in note
                    or 'تعديل سداد' in note
                    or 'إلغاء جزء' in cat
                    or 'تصحيح سداد' in cat
                ):
                    _add(tx)
            else:
                _add(tx)
            continue
    # حركات قديمة بلا رقم طلب: تُربط باسم العميل فقط، ولا تُلغى لمجرد تطابق المبلغ.
    if transaction_type == 'deposit' and not matched:
        idx = FinanceRequestIndex.objects.filter(
            module_key__in=_finance_payment_module_keys(module_key),
            request_id=request_id,
        ).first()
        customer = ((getattr(idx, 'customer_name', None) or '') if idx else '').strip()
        legacy = []
        if len(customer) >= 3:
            for tx in qs:
                if tx.id in seen or _is_record_cancelled(tx):
                    continue
                note = (tx.notes or '').strip()
                cat = (tx.category or '').strip()
                _other_mk, other_rid = _parse_finance_link_from_treasury_notes(note)
                if other_rid and str(other_rid) != str(request_id):
                    continue
                if customer in note or customer in cat:
                    legacy.append(tx)
        if len(legacy) == 1:
            _add(legacy[0])
    return matched


def _find_finance_payment_for_treasury_deposit(tx):
    mk, rid = _parse_finance_link_from_treasury_notes(tx.notes or '')
    amount = _safe_float(tx.amount)
    tx_date = (tx.transaction_date or '')[:10]
    if mk and rid:
        keys = _finance_payment_module_keys(mk)
        pay = FinancePaymentTransaction.objects.filter(
            module_key__in=keys,
            request_id=rid,
            amount=amount,
            payment_date=tx_date,
        ).order_by('-created_at').first()
        if pay:
            return pay
        pay = FinancePaymentTransaction.objects.filter(
            module_key__in=keys,
            request_id=rid,
        ).order_by('-created_at').first()
        if pay:
            return pay
        return None
    qs = FinancePaymentTransaction.objects.filter(amount=amount, payment_date=tx_date).exclude(status=FINANCE_STATUS_CANCELLED)
    if tx.created_by_username:
        qs = qs.filter(created_by_username=tx.created_by_username)
    candidates = list(qs.order_by('-created_at'))
    if not candidates:
        return None
    note = (tx.notes or '').strip()
    cat = (tx.category or '').strip()
    customer_guess = _office_service_customer_from_treasury_notes(note)
    named = []
    for pay in candidates:
        idx = FinanceRequestIndex.objects.filter(module_key=pay.module_key, request_id=pay.request_id).first()
        if not idx:
            idx = FinanceRequestIndex.objects.filter(
                module_key=MODULE_KEY_ALIASES.get(pay.module_key, pay.module_key),
                request_id=pay.request_id,
            ).first()
        if not idx:
            continue
        customer = (idx.customer_name or '').strip()
        if len(customer) < 3:
            continue
        if customer in note or customer in cat or (customer_guess and customer == customer_guess):
            named.append(pay)
    return named[0] if len(named) == 1 else None


def _payment_method_storage_key(method_display_or_raw):
    m = (method_display_or_raw or '').strip().lower()
    if accounts.is_account_code(m):
        return m
    if m in ('bank', 'فيزا', 'visa') or 'بنك' in m or 'حساب' in m:
        return 'bank'
    return 'cash'


def _sync_linked_treasury_deposits_for_payment(pay, payment_method=None):
    """تحديث طريقة الدفع على إيداعات الخزنة المرتبطة بسداد (كاش/فيزا)."""
    pm = payment_method if payment_method is not None else _payment_method_storage_key(pay.method)
    now = timezone.now()
    for tx in _treasury_rows_linked_to_payment(pay, 'deposit'):
        if _is_office_withholding_settlement_treasury_tx(tx):
            continue
        if (tx.payment_method or 'cash') != pm:
            tx.payment_method = pm
            tx.updated_at = now
            tx.save(update_fields=['payment_method', 'updated_at'])


def _sync_finance_payment_method_for_treasury_deposit(tx, payment_method=None):
    """عند تعديل حركة خزنة — حدّث طريقة السداد المرتبطة إن وُجدت."""
    if (tx.transaction_type or '').strip() != 'deposit':
        return
    pay = _find_finance_payment_for_treasury_deposit(tx)
    if not pay:
        return
    pm = payment_method if payment_method is not None else (tx.payment_method or 'cash')
    method_display = accounts.code_of(pm) or ('فيزا' if _payment_method_storage_key(pm) == 'bank' else 'كاش')
    if (pay.method or '') != method_display:
        pay.method = method_display
        pay.save(update_fields=['method'])


def _cancel_treasury_row(tx, user=None):
    if not tx or _is_record_cancelled(tx):
        return
    note = (tx.notes or '').strip()
    if '[ملغي]' not in note:
        tx.notes = f'{note} [ملغي]'.strip() if note else '[ملغي]'
    tx.amount = 0
    tx.status = FINANCE_STATUS_CANCELLED
    tx.updated_at = timezone.now()
    tx.save()


def _cancel_finance_payment_row(pay, user=None, skip_treasury_ids=None, skip_index_update=False):
    if not pay or _is_record_cancelled(pay):
        return
    skip = set(skip_treasury_ids or [])
    old_amount = _safe_float(pay.amount)
    if old_amount > 0 and not skip_index_update:
        idx = FinanceRequestIndex.objects.filter(module_key=pay.module_key, request_id=pay.request_id).first()
        if not idx:
            canon = MODULE_KEY_ALIASES.get(pay.module_key, pay.module_key)
            idx = FinanceRequestIndex.objects.filter(module_key=canon, request_id=pay.request_id).first()
        if idx and not _is_record_cancelled(idx):
            _apply_finance_payment_deletion_index(pay)
    for tx in _treasury_rows_linked_to_payment(pay, 'deposit'):
        if tx.id not in skip:
            _cancel_treasury_row(tx, user)
    for tx in _treasury_rows_linked_to_payment(pay, 'expense'):
        if tx.id not in skip:
            _cancel_treasury_row(tx, user)
    pay.amount = 0
    pay.status = FINANCE_STATUS_CANCELLED
    pay.save()


def _cancel_finance_expense_row(exp, user=None):
    if not exp or _is_record_cancelled(exp):
        return
    linked_tx = _find_treasury_expense_for_finance_expense(exp)
    if linked_tx and not _is_record_cancelled(linked_tx):
        linked_note = (linked_tx.notes or '')
        if 'custody_issue|' not in linked_note:
            _cancel_treasury_row(linked_tx, user)
    exp.amount = 0
    exp.status = FINANCE_STATUS_CANCELLED
    exp.save()


def _cancel_finance_request_index(row, user=None):
    if not row or _is_record_cancelled(row):
        return
    row.price = 0
    row.paid_amount = 0
    row.remaining_amount = 0
    row.status = FINANCE_STATUS_CANCELLED
    row.extra_payload = None
    row.updated_at = timezone.now()
    row.save()


def _delete_finance_payment_row(pay, user=None, skip_treasury_ids=None):
    """
    إلغاء سجل سداد (يبقى في السجل بحالة ملغي ومبلغ 0) مع إلغاء حركات الخزنة المرتبطة.
    """
    _cancel_finance_payment_row(pay, user, skip_treasury_ids, skip_index_update=False)


def _treasury_notes_belong_to_request(notes, module_key, request_id):
    rid = str(request_id or '').strip()
    if not rid:
        return False
    note = notes or ''
    if rid not in note:
        return False
    parsed_mk, parsed_rid = _parse_finance_link_from_treasury_notes(note)
    if parsed_rid and str(parsed_rid) != rid:
        return False
    if not parsed_rid:
        return True
    keys = set(_finance_payment_module_keys(module_key))
    canon = MODULE_KEY_ALIASES.get(module_key, module_key)
    return (not parsed_mk) or parsed_mk in keys or MODULE_KEY_ALIASES.get(parsed_mk, parsed_mk) == canon


def _find_finance_expense_for_treasury_expense(tx):
    mk, rid = _parse_finance_link_from_treasury_notes(getattr(tx, 'notes', None) or '')
    if not mk or not rid:
        return None
    amount = _safe_float(tx.amount)
    tx_date = (tx.transaction_date or '')[:10]
    cat = (tx.category or '').strip()
    note = (tx.notes or '').strip()
    keys = _finance_payment_module_keys(mk)
    qs = FinanceExpenseTransaction.objects.filter(
        module_key__in=keys,
        request_id=rid,
        amount=amount,
    ).exclude(status=FINANCE_STATUS_CANCELLED)
    dated = list(qs.filter(expense_date=tx_date).order_by('-created_at'))
    candidates = dated or list(qs.order_by('-created_at'))
    if not candidates:
        return None
    item_matches = []
    for exp in candidates:
        item = (exp.expense_item or '').strip()
        if item and (item == cat or item in note):
            item_matches.append(exp)
    pool = item_matches or candidates
    return pool[0] if len(pool) == 1 else None


def _find_treasury_expense_for_finance_expense(exp):
    amount = _safe_float(getattr(exp, 'amount', 0))
    rid = str(getattr(exp, 'request_id', '') or '').strip()
    if not rid or amount <= 0.001:
        return None
    exp_date = (getattr(exp, 'expense_date', None) or '')[:10]
    item = (getattr(exp, 'expense_item', None) or '').strip()
    qs = TreasuryTransaction.objects.filter(
        transaction_type='expense',
        amount=amount,
        notes__icontains=rid,
    )
    if exp_date:
        dated = qs.filter(transaction_date=exp_date)
        if dated.exists():
            qs = dated
    candidates = []
    for tx in qs.order_by('-created_at'):
        if _is_record_cancelled(tx):
            continue
        if 'custody_issue|' in (tx.notes or ''):
            continue
        if _treasury_notes_belong_to_request(tx.notes, getattr(exp, 'module_key', ''), rid):
            candidates.append(tx)
    if not candidates:
        return None
    item_matches = []
    for tx in candidates:
        cat = (tx.category or '').strip()
        note = (tx.notes or '').strip()
        if item and (item == cat or item in note):
            item_matches.append(tx)
    pool = item_matches or candidates
    if len(pool) == 1:
        return pool[0]
    exp_created = getattr(exp, 'created_at', None)
    if exp_created:
        def _created_distance(tx):
            if not getattr(tx, 'created_at', None):
                return 10**18
            try:
                return abs((tx.created_at - exp_created).total_seconds())
            except Exception:
                return 10**18
        pool = sorted(pool, key=_created_distance)
    return pool[0]


def _treasury_deposit_still_linked_to_finance_request(module_key, request_id, skip_tx_id=None):
    """هل ما زال هناك إيداع خزنة نشط مرتبط بهذا الطلب المالي؟"""
    mk = (module_key or '').strip()
    rid = str(request_id or '').strip()
    if not mk or not rid:
        return False
    canon = MODULE_KEY_ALIASES.get(mk, mk)
    link_token = f'{mk}/{rid}'
    canon_token = f'{canon}/{rid}'
    office_token = f'office_service/{rid}'
    for rem_tx in TreasuryTransaction.objects.filter(transaction_type='deposit'):
        if skip_tx_id and rem_tx.id == skip_tx_id:
            continue
        if _is_record_cancelled(rem_tx) or _safe_float(rem_tx.amount) <= 0.001:
            continue
        note = (rem_tx.notes or '').strip()
        if link_token in note or canon_token in note or office_token in note:
            return True
    return False


def _has_active_finance_payments_for_request(module_key, request_id):
    keys = _finance_payment_module_keys(module_key)
    rid = str(request_id or '').strip()
    for pay in FinancePaymentTransaction.objects.filter(module_key__in=keys, request_id=rid):
        if not _is_record_cancelled(pay) and _safe_float(pay.amount) > 0.001:
            return True
    return False


def _finance_module_syncs_from_source_record(module_key):
    canon = MODULE_KEY_ALIASES.get((module_key or '').strip(), (module_key or '').strip())
    return canon in FINANCE_MODULES or (module_key or '').strip() in FINANCE_MODULES


def _resolve_finance_request_from_treasury_deposit(tx, pay=None):
    if pay:
        return pay.module_key, str(pay.request_id)
    mk, rid = _parse_finance_link_from_treasury_notes(tx.notes or '')
    if mk and rid:
        return mk, str(rid)
    return None, None


def _maybe_purge_finance_request_after_treasury_deposit(tx, pay=None, user=None):
    """
    عند حذف/إلغاء إيداع خزنة مربوط بطلب: إلغاء الطلب من فهرس الماليات
    إذا لم يبقَ سداد أو إيداع نشط. طلبات بدون سجل مصدر (مثل خدمات مكتبية) تُحذف من الفهرس.
    """
    if (getattr(tx, 'transaction_type', None) or '').strip() != 'deposit':
        return
    mk, rid = _resolve_finance_request_from_treasury_deposit(tx, pay)
    if not mk or not rid:
        return
    if _treasury_deposit_still_linked_to_finance_request(mk, rid, skip_tx_id=tx.id):
        return
    if _has_active_finance_payments_for_request(mk, rid):
        return
    keys = _finance_payment_module_keys(mk)
    idx = FinanceRequestIndex.objects.filter(module_key__in=keys, request_id=rid).first()
    if not idx or _is_record_cancelled(idx):
        return
    _cancel_finance_request_cascade(mk, rid, user)
    if not _finance_module_syncs_from_source_record(mk):
        FinanceRequestIndex.objects.filter(module_key__in=keys, request_id=rid).delete()


def _purge_finance_request_after_treasury_full_delete(mk, rid, user=None):
    if not mk or not rid:
        return
    keys = _finance_payment_module_keys(mk)
    idx = FinanceRequestIndex.objects.filter(module_key__in=keys, request_id=rid).first()
    if not idx or _is_record_cancelled(idx):
        return
    _cancel_finance_request_cascade(mk, rid, user)
    if not _finance_module_syncs_from_source_record(mk):
        FinanceRequestIndex.objects.filter(module_key__in=keys, request_id=rid).delete()


def _is_custody_treasury_tx(tx):
    if not tx:
        return False
    notes = (getattr(tx, 'notes', None) or '').strip()
    if 'custody_issue|' in notes or notes.startswith('custody_issue|'):
        return True
    if 'custody_return|' in notes or notes.startswith('custody_return|'):
        return True
    category = (getattr(tx, 'category', None) or '').strip()
    if 'عهدة موظف' in category:
        return True
    section = (getattr(tx, 'section', None) or '').strip()
    if section == 'قسم العهدة':
        return True
    try:
        _ensure_employee_custody_v2_tables()
        tx_id = str(getattr(tx, 'id', '') or '').strip()
        if tx_id:
            return EmployeeCustodyMovement.objects.filter(treasury_transaction_id=tx_id).exists()
    except Exception:
        pass
    return False


def _parse_custody_employee_from_treasury(tx):
    notes = (getattr(tx, 'notes', None) or '').strip()
    category = (getattr(tx, 'category', None) or '').strip()
    m = re.search(r'employee:([^|]+)', notes, re.I)
    if m:
        return m.group(1).strip()
    if 'عهدة موظف' in category:
        for sep in ('—', '-', '–'):
            if sep in category:
                return category.split(sep, 1)[-1].strip()
    return ''


def _custody_query_time(value):
    # The purge below has always received naive values on PostgreSQL (so it removes the issue only).
    # Keep it that way: aware values would widen what gets deleted.
    if value is not None and connection.vendor == 'postgresql':
        return value.replace(tzinfo=None)
    return value


def _custody_cycle_movements_for_issue(issue_mov):
    """صرف العهدة + التسويات/الردود التابعة له حتى الصرف التالي."""
    account_id = issue_mov.account_id
    issue_created = _custody_query_time(issue_mov.created_at)
    next_issue = EmployeeCustodyMovement.objects.filter(
        account_id=account_id,
        movement_type='issue',
        created_at__gt=issue_created,
    ).order_by('created_at').first()
    qs = EmployeeCustodyMovement.objects.filter(account_id=account_id, created_at__gte=issue_created)
    if next_issue:
        qs = qs.filter(created_at__lt=_custody_query_time(next_issue.created_at))
    result = list(qs)
    if issue_mov.id not in {m.id for m in result}:
        result.insert(0, issue_mov)
    return result


def _fallback_custody_movements_for_treasury_purge(tx):
    """إذا لم يُربَط treasury_transaction_id — مطابقة بالموظف والمبلغ والتاريخ."""
    employee = _parse_custody_employee_from_treasury(tx)
    amount = round(_safe_float(tx.amount), 2)
    tx_date = (getattr(tx, 'transaction_date', None) or '')[:10]
    qs = EmployeeCustodyMovement.objects.filter(movement_type='issue')
    if amount > 0:
        qs = qs.filter(amount=amount)
    if tx_date:
        qs = qs.filter(movement_date=tx_date)
    if employee:
        account_ids = list(
            EmployeeCustodyAccount.objects.filter(employee_name__iexact=employee).values_list('id', flat=True)
        )
        if not account_ids:
            return []
        qs = qs.filter(account_id__in=account_ids)
    candidates = list(qs.order_by('-created_at'))
    if not candidates:
        return []
    tx_id = str(getattr(tx, 'id', '') or '').strip()
    for cand in candidates:
        tid = (cand.treasury_transaction_id or '').strip()
        if tx_id and tid == tx_id:
            return _custody_cycle_movements_for_issue(cand)
        if not tid:
            return _custody_cycle_movements_for_issue(cand)
    if len(candidates) == 1:
        return _custody_cycle_movements_for_issue(candidates[0])
    return []


def _collect_custody_movements_for_treasury_purge(tx):
    tx_id = str(getattr(tx, 'id', '') or '').strip()
    linked = list(EmployeeCustodyMovement.objects.filter(treasury_transaction_id=tx_id))
    to_delete = {}
    for mov in linked:
        to_delete[mov.id] = mov
        if (mov.movement_type or '').strip() == 'issue':
            for related in _custody_cycle_movements_for_issue(mov):
                to_delete[related.id] = related
    if not to_delete:
        for mov in _fallback_custody_movements_for_treasury_purge(tx):
            to_delete[mov.id] = mov
    return list(to_delete.values())


def _recalculate_custody_account_from_movements(account_id):
    account = EmployeeCustodyAccount.objects.filter(id=account_id).first()
    if not account:
        return
    EmployeeCustodyMovement.objects.filter(account_id=account_id, amount__lte=0).delete()
    movements = list(
        EmployeeCustodyMovement.objects.filter(account_id=account_id).order_by('created_at', 'id')
    )
    if not movements:
        account.delete()
        return
    issues_with_amount = [
        m for m in movements
        if (m.movement_type or '').strip() == 'issue' and _safe_float(m.amount) > 0
    ]
    if not issues_with_amount:
        EmployeeCustodyMovement.objects.filter(account_id=account_id).delete()
        account.delete()
        return
    balance = 0
    total_issued = 0
    total_settled = 0
    for mov in movements:
        amt = round(_safe_float(mov.amount), 2)
        mtype = (mov.movement_type or '').strip()
        if mtype == 'issue':
            balance = round(balance + amt, 2)
            total_issued = round(total_issued + amt, 2)
        elif mtype in ('return', 'settlement'):
            balance = round(balance - amt, 2)
            total_settled = round(total_settled + amt, 2)
    now = timezone.now()
    account.balance = round(max(0, balance), 2)
    account.total_issued = round(total_issued, 2)
    account.total_settled = round(total_settled, 2)
    if account.balance <= 0:
        account.balance = 0
        account.status = 'closed'
        if not (account.closed_at or '').strip():
            account.closed_at = timezone.now().date().isoformat()
    else:
        account.status = 'open'
        account.closed_at = ''
    account.updated_at = now
    account.save()


def _cleanup_orphan_custody_accounts():
    """حذف حسابات/تسويات يتيمة بعد إلغاء صرف العهدة من الخزنة."""
    try:
        _ensure_employee_custody_v2_tables()
    except Exception:
        return
    for account in list(EmployeeCustodyAccount.objects.all()):
        movements = list(EmployeeCustodyMovement.objects.filter(account_id=account.id))
        if not movements:
            account.delete()
            continue
        has_issue = any(
            (m.movement_type or '').strip() == 'issue' and _safe_float(m.amount) > 0
            for m in movements
        )
        if not has_issue:
            EmployeeCustodyMovement.objects.filter(account_id=account.id).delete()
            account.delete()


def _purge_custody_for_treasury_transaction(tx):
    """
    عند إلغاء/حذف حركة خزنة مرتبطة بعهدة موظف:
    - حذف صرف العهدة والتسويات/الردود التابعة له
    - إعادة حساب حساب العهدة أو حذفه إن لم يبقَ حركات
    - حذف حركة الخزنة نهائياً
    """
    if not tx:
        return False
    if not _is_custody_treasury_tx(tx):
        return False
    tx_id = str(tx.id)
    try:
        _ensure_employee_custody_v2_tables()
    except Exception:
        pass

    movements = _collect_custody_movements_for_treasury_purge(tx)
    account_ids = {m.account_id for m in movements if m.account_id}
    if movements:
        movement_ids = [m.id for m in movements]
        EmployeeCustodyMovement.objects.filter(id__in=movement_ids).delete()
        for account_id in account_ids:
            _recalculate_custody_account_from_movements(account_id)
    _cleanup_orphan_custody_accounts()

    TreasuryTransaction.objects.filter(id=tx_id).delete()
    return True


def _cascade_delete_treasury_transaction(tx, user=None, purge_scope='auto'):
    if _purge_custody_for_treasury_transaction(tx):
        return
    if _is_record_cancelled(tx):
        return
    purge_scope = (purge_scope or 'auto').strip().lower()
    if tx.transaction_type == 'deposit':
        pay = _find_finance_payment_for_treasury_deposit(tx)
        mk, rid = _resolve_finance_request_from_treasury_deposit(tx, pay)
        if purge_scope == 'full' and mk and rid:
            if pay and not _is_record_cancelled(pay):
                _cancel_finance_payment_row(pay, user, skip_treasury_ids=[tx.id])
            if TreasuryTransaction.objects.filter(id=tx.id).exists():
                _cancel_treasury_row(tx, user)
            _purge_finance_request_after_treasury_full_delete(mk, rid, user)
            return
        if pay and not _is_record_cancelled(pay):
            _cancel_finance_payment_row(pay, user, skip_treasury_ids=[tx.id])
            if TreasuryTransaction.objects.filter(id=tx.id).exists():
                _cancel_treasury_row(tx, user)
            if purge_scope != 'partial':
                _maybe_purge_finance_request_after_treasury_deposit(tx, pay, user)
            return
        _cancel_treasury_row(tx, user)
        if purge_scope != 'partial':
            _maybe_purge_finance_request_after_treasury_deposit(tx, None, user)
        return
    mk, rid = _parse_finance_link_from_treasury_notes(tx.notes or '')
    if mk and rid and tx.transaction_type == 'expense':
        amount = _safe_float(tx.amount)
        tx_date = (tx.transaction_date or '')[:10]
        pay = FinancePaymentTransaction.objects.filter(
            module_key__in=_finance_payment_module_keys(mk),
            request_id=rid,
            amount=amount,
            payment_date=tx_date,
        ).order_by('-created_at').first()
        if pay and not _is_record_cancelled(pay):
            _cancel_finance_payment_row(pay, user, skip_treasury_ids=[tx.id])
            if TreasuryTransaction.objects.filter(id=tx.id).exists():
                _cancel_treasury_row(tx, user)
            return
    if tx.transaction_type == 'expense':
        exp = _find_finance_expense_for_treasury_expense(tx)
        if exp:
            _cancel_finance_expense_row(exp, user)
    _cancel_treasury_row(tx, user)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def finance_requests(request):
    try:
        _sync_finance_index()
        search = request.query_params.get('search', '').strip()
        module_key = request.query_params.get('module_key', '').strip()
        status_filter = request.query_params.get('status', '').strip()
        branch = request.query_params.get('branch', '').strip() or None
        qs = FinanceRequestIndex.objects.all().exclude(module_key='customers').order_by('-updated_at')
        if branch:
            qs = qs.filter(Q(branch=branch) | Q(branch__isnull=True) | Q(branch=''))
        if module_key:
            qs = qs.filter(module_key=module_key)
        if status_filter:
            qs = qs.filter(status=status_filter)
        if search:
            qs = qs.filter(Q(title__icontains=search) | Q(customer_name__icontains=search) | Q(receipt_number__icontains=search) | Q(module_key__icontains=search) | Q(request_id__icontains=search) | Q(id__icontains=search) | Q(status__icontains=search))
        return Response([_finance_idx_to_dict(r) for r in qs.iterator(chunk_size=500)])
    except Exception:
        logger.exception('finance_requests failed')
        return Response({'error': 'تعذر تحميل الطلبات المالية'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def finance_clear_requests(request):
    """
    Delete ALL finance request index + related payment/expense transactions.
    Used for testing to reset the finances page.
    """
    try:
        deleted_idx, _ = FinanceRequestIndex.objects.all().delete()
        deleted_pay, _ = FinancePaymentTransaction.objects.all().delete()
        deleted_exp, _ = FinanceExpenseTransaction.objects.all().delete()
        return Response({
            'success': True,
            'deleted_counts': {
                'finance_request_index': deleted_idx,
                'finance_payment_transactions': deleted_pay,
                'finance_expense_transactions': deleted_exp,
            },
        })
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def admin_clear_all_requests(request):
    """
    DANGEROUS: Delete ALL requests across all modules (but keep Customers + Establishments).
    Also clears central finance index + related finance payment/expense transactions.
    Intended for test environments / resetting the system for clean testing.
    """
    # basic guard: allow only staff/superuser when available
    try:
        u = getattr(request, 'user', None)
        is_staff = bool(getattr(u, 'is_staff', False))
        is_super = bool(getattr(u, 'is_superuser', False))
        if (hasattr(u, 'is_staff') or hasattr(u, 'is_superuser')) and not (is_staff or is_super):
            return Response({'success': False, 'error': 'غير مصرح'}, status=status.HTTP_403_FORBIDDEN)
    except Exception:
        pass

    try:
        # Core requests across pages (DO NOT delete customers/establishments)
        PharmacyLicense.objects.all().delete()
        PharmacyMarketingSale.objects.all().delete()
        PreliminaryInspectionSale.objects.all().delete()
        LicensedWarehouseMarketing.objects.all().delete()
        PlaceWarehouseMarketing.objects.all().delete()
        ClinicMedicalCenterMarketing.objects.all().delete()
        PharmacistRegistration.objects.all().delete()
        EngineeringDrawingRequest.objects.all().delete()
        FacilitySearchRequest.objects.all().delete()
        MarketingOrder.objects.all().delete()
        Certificate.objects.all().delete()
        LegalConsultation.objects.all().delete()
        ManagerRegistrationPharmacy.objects.all().delete()

        # Finance artifacts tied to requests
        FinanceRequestIndex.objects.all().delete()
        FinancePaymentTransaction.objects.all().delete()
        FinanceExpenseTransaction.objects.all().delete()

        return Response({'success': True})
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def finance_request_upsert(request):
    data = dict(request.data)
    module_key = (data.get('module_key') or '').strip()
    module_key = MODULE_KEY_ALIASES.get(module_key, module_key)
    request_id = (data.get('request_id') or '').strip()
    if module_key == 'customers':
        return Response({'success': False, 'error': 'لا يمكن ربط قائمة العملاء بالماليات'}, status=status.HTTP_400_BAD_REQUEST)
    if not module_key or not request_id:
        return Response({'success': False, 'error': 'module_key and request_id are required'}, status=status.HTTP_400_BAD_REQUEST)
    now = timezone.now()
    price = _safe_float(data.get('price', 0), 0)
    paid_amount = _safe_float(data.get('paid_amount', 0), 0)
    if module_key in ('pharmacy_licenses', 'legal_consultation'):
        paid_amount = _finance_index_paid_from_approved_payments(module_key, request_id)
    extra_payload_val = None
    if 'extra_payload' in data:
        ep = data.get('extra_payload')
        extra_payload_val = None if ep in (None, '') else (ep if isinstance(ep, str) else str(ep))
    ep_for_price = _finance_extra_payload_obj(extra_payload_val) if extra_payload_val else {}
    rec = FinanceRequestIndex.objects.filter(module_key=module_key, request_id=request_id).first()
    if not ep_for_price and rec and rec.extra_payload:
        ep_for_price = _finance_extra_payload_obj(rec.extra_payload)
    if module_key in ('pharmacy_licenses', 'legal_consultation', 'office_service'):
        gross_p = _finance_customer_gross_price(ep_for_price, price)
        if gross_p > 0.001:
            price = gross_p
    if price > 0.001:
        paid_amount = min(paid_amount, price)
    remaining = max(price - paid_amount, 0)
    branch = _branch_from_data(data)
    created_by_user_id = (data.get('created_by_user_id') or '').strip() or None
    created_by_username = (data.get('created_by_username') or '').strip() or None

    cust_phone = (data.get('customer_phone') or '').strip() or None
    cust_national_id = (data.get('customer_national_id') or '').strip() or None
    cust_address = (data.get('customer_address') or '').strip() or None
    receipt_number = (data.get('receipt_number') or '').strip() or None
    if rec and _is_record_cancelled(rec):
        return Response({'success': False, 'error': 'الطلب ملغي ولا يمكن تحديثه'}, status=status.HTTP_400_BAD_REQUEST)
    warehouse_existing = rec
    warehouse_snapshot = None
    if rec:
        warehouse_snapshot = {
            'title': rec.title,
            'customer_name': rec.customer_name,
            'customer_phone': rec.customer_phone,
            'customer_national_id': rec.customer_national_id,
            'customer_address': rec.customer_address,
            'receipt_number': rec.receipt_number,
            'price': rec.price,
            'paid_amount': rec.paid_amount,
            'remaining_amount': rec.remaining_amount,
            'status': rec.status,
            'extra_payload': rec.extra_payload,
            'branch': rec.branch,
        }
    if rec:
        old_paid = _safe_float(rec.paid_amount)
        old_extra_str = rec.extra_payload or ''
        rec.title = data.get('title', rec.title)
        rec.customer_name = data.get('customer_name', rec.customer_name)
        if cust_phone is not None:
            rec.customer_phone = cust_phone
        if cust_national_id is not None:
            rec.customer_national_id = cust_national_id
        if cust_address is not None:
            rec.customer_address = cust_address
        if receipt_number is not None:
            rec.receipt_number = receipt_number
        rec.price = price
        rec.paid_amount = paid_amount
        rec.remaining_amount = remaining
        rec.status = 'paid' if remaining <= 0 else ('partial' if paid_amount > 0 else 'unpaid')
        if branch is not None:
            rec.branch = branch
        if created_by_user_id is not None:
            rec.created_by_user_id = created_by_user_id
        if created_by_username is not None:
            rec.created_by_username = created_by_username
        if 'extra_payload' in data:
            rec.extra_payload = extra_payload_val
        rec.updated_at = now
        rec.save()
        if module_key not in ('pharmacy_licenses', 'legal_consultation'):
            _update_source_paid_amount(module_key, request_id, paid_amount)
        final_extra_str = (extra_payload_val if 'extra_payload' in data else old_extra_str) or ''
        new_net = _treasury_net_from_paid_and_extra(paid_amount, final_extra_str)
        old_net = _treasury_net_from_paid_and_extra(old_paid, old_extra_str)
        treasury_delta = round(new_net - old_net, 2)
        if treasury_delta > 0.001:
            pm = 'cash'
            method_display = 'كاش'
            branch_filter = branch or ''
            treasury_balance = _treasury_current_balance(branch_filter)
            balance_after = round(treasury_balance + treasury_delta, 2)
            FinancePaymentTransaction.objects.create(
                id=str(uuid.uuid4()),
                module_key=module_key,
                request_id=request_id,
                amount=treasury_delta,
                payment_date=now.date().isoformat(),
                method=method_display,
                notes='مدفوع من صفحة الطلب (صافٍ الخزنة بعد خصم مستقطعات يومية إن وُجدت)',
                branch=branch_filter or branch,
                created_by_user_id=created_by_user_id,
                created_by_username=created_by_username,
                created_at=now,
            )
            TreasuryTransaction.objects.create(
                id=str(uuid.uuid4()),
                transaction_type='deposit',
                amount=treasury_delta,
                payment_method=pm,
                category=f"سداد طلب - {rec.title or ''}"[:255],
                notes=f"صافٍ خزنة {module_key}/{request_id} (بعد خصم مستقطعات يومية)",
                transaction_date=now.date().isoformat(),
                balance_after=balance_after,
                branch=branch_filter or branch,
                created_by_user_id=created_by_user_id,
                created_by_username=created_by_username,
                created_at=now,
                updated_at=now,
            )
    else:
        rec = FinanceRequestIndex.objects.create(
            id=data.get('id') or str(uuid.uuid4()),
            module_key=module_key,
            request_id=request_id,
            title=data.get('title', ''),
            customer_name=data.get('customer_name', ''),
            customer_phone=cust_phone or '',
            customer_national_id=cust_national_id or '',
            customer_address=cust_address or '',
            receipt_number=receipt_number or '',
            price=price,
            paid_amount=paid_amount,
            remaining_amount=remaining,
            status='paid' if remaining <= 0 else ('partial' if paid_amount > 0 else 'unpaid'),
            branch=branch,
            created_by_user_id=created_by_user_id,
            created_by_username=created_by_username,
            created_at=now,
            updated_at=now,
            extra_payload=extra_payload_val,
        )
        if module_key not in ('pharmacy_licenses', 'legal_consultation'):
            _update_source_paid_amount(module_key, request_id, paid_amount)
        td = _treasury_net_from_paid_and_extra(paid_amount, (extra_payload_val or '') or '')
        if td > 0.001:
            pm = 'cash'
            method_display = 'كاش'
            branch_filter = branch or ''
            treasury_balance = _treasury_current_balance(branch_filter)
            balance_after = round(treasury_balance + td, 2)
            FinancePaymentTransaction.objects.create(
                id=str(uuid.uuid4()),
                module_key=module_key,
                request_id=request_id,
                amount=td,
                payment_date=now.date().isoformat(),
                method=method_display,
                notes='مدفوع من صفحة الطلب (صافٍ الخزنة بعد خصم مستقطعات يومية إن وُجدت)',
                branch=branch_filter or branch,
                created_by_user_id=created_by_user_id,
                created_by_username=created_by_username,
                created_at=now,
            )
            TreasuryTransaction.objects.create(
                id=str(uuid.uuid4()),
                transaction_type='deposit',
                amount=td,
                payment_method=pm,
                category=f"سداد طلب - {rec.title or ''}"[:255],
                notes=f"صافٍ خزنة {module_key}/{request_id} (بعد خصم مستقطعات يومية)",
                transaction_date=now.date().isoformat(),
                balance_after=balance_after,
                branch=branch_filter or branch,
                created_by_user_id=created_by_user_id,
                created_by_username=created_by_username,
                created_at=now,
                updated_at=now,
            )
    if module_key == 'office_service':
        from .office_warehouse import sync_office_service_warehouse
        wh_error = sync_office_service_warehouse(
            request_id,
            rec.title,
            rec.extra_payload,
            created_by_username,
        )
        if wh_error:
            if warehouse_existing is None:
                FinanceRequestIndex.objects.filter(id=rec.id).delete()
            elif warehouse_snapshot:
                for field, value in warehouse_snapshot.items():
                    setattr(rec, field, value)
                rec.save()
            return Response({'success': False, 'error': wh_error}, status=status.HTTP_400_BAD_REQUEST)
    return Response({'success': True, 'id': rec.id})


def _cancel_treasury_deposits_for_finance_request(module_key, request_id, skip_ids=None):
    """إلغاء حركات الخزنة المرتبطة بطلب مالي (تبقى في السجل بحالة ملغي)."""
    skip = set(skip_ids or [])
    canon = MODULE_KEY_ALIASES.get(module_key, module_key)
    rid = str(request_id or '').strip()
    link_token = f'{module_key}/{rid}'
    canon_token = f'{canon}/{rid}'
    office_token = f'office_service/{rid}'
    for tx in TreasuryTransaction.objects.filter(transaction_type__in=('deposit', 'expense')):
        if tx.id in skip or _is_record_cancelled(tx):
            continue
        note = (tx.notes or '').strip()
        if link_token in note or canon_token in note or office_token in note:
            _cancel_treasury_row(tx)


def _cancel_finance_request_cascade(module_key, request_id, user=None):
    """
    إلغاء طلب مالي: يبقى في الفهرس بحالة ملغي ومبالغ 0، مع إلغاء السدادات والمصروفات وحركات الخزنة المرتبطة.
    """
    canon = MODULE_KEY_ALIASES.get(module_key, module_key)
    keys = _finance_payment_module_keys(module_key)
    rid = str(request_id or '').strip()
    pays = list(
        FinancePaymentTransaction.objects.filter(module_key__in=keys, request_id=rid).order_by('created_at')
    )
    for pay in pays:
        _cancel_finance_payment_row(pay, user, skip_index_update=True)
    _cancel_treasury_deposits_for_finance_request(module_key, rid)
    for exp in list(FinanceExpenseTransaction.objects.filter(module_key__in=keys, request_id=rid)):
        _cancel_finance_expense_row(exp, user)
    PendingTreasuryRequest.objects.filter(linked_request_id=rid, linked_module_key__in=keys).delete()
    idx = FinanceRequestIndex.objects.filter(module_key__in=keys, request_id=rid).first()
    if idx:
        _cancel_finance_request_index(idx, user)
        canon_mk = MODULE_KEY_ALIASES.get(module_key, module_key)
        _update_source_paid_amount(canon_mk, rid, 0)
    if canon == 'office_service' or module_key == 'office_service':
        from .office_warehouse import restore_office_service_warehouse
        restore_office_service_warehouse(rid, getattr(user, 'username', None) if user is not None else None)


def _delete_treasury_deposits_for_finance_request(module_key, request_id, skip_ids=None):
    _cancel_treasury_deposits_for_finance_request(module_key, request_id, skip_ids)


def _delete_finance_request_source_record(module_key, request_id):
    """حذف السجل الأصلي للطلب من صفحته (قائمة العملاء / التراخيص / …)."""
    canon = MODULE_KEY_ALIASES.get(module_key, module_key)
    rid = str(request_id or '').strip()
    if not rid:
        return
    if canon == 'office_service':
        return
    if canon == 'manager_registration_pharmacy':
        ManagerRegistrationPharmacy.objects.filter(id=rid).delete()
        return
    if canon == 'certificates':
        Certificate.objects.filter(id=rid).delete()
        return
    cfg = FINANCE_MODULES.get(canon) or FINANCE_MODULES.get(module_key)
    if cfg:
        cfg['model'].objects.filter(id=rid).delete()


def _delete_finance_request_cascade(module_key, request_id, user=None):
    """إلغاء طلب مالي بالكامل — يبقى السجل للمراجعة."""
    _cancel_finance_request_cascade(module_key, request_id, user)


@api_view(['GET', 'DELETE'])
@permission_classes([IsAuthenticated])
def finance_request_detail(request, module_key, request_id):
    lookup_key = MODULE_KEY_ALIASES.get(module_key, module_key)
    if request.method == 'DELETE':
        rec = FinanceRequestIndex.objects.filter(module_key=lookup_key, request_id=request_id).first()
        if not rec:
            rec = FinanceRequestIndex.objects.filter(module_key=module_key, request_id=request_id).first()
        if not rec:
            return Response({'success': False, 'error': 'الطلب غير موجود'}, status=status.HTTP_404_NOT_FOUND)
        try:
            with transaction.atomic():
                _delete_finance_request_cascade(module_key, request_id, request.user)
            return Response({'success': True})
        except Exception as e:
            return Response({'success': False, 'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
    _sync_finance_index()
    rec = FinanceRequestIndex.objects.filter(module_key=lookup_key, request_id=request_id).first()
    if not rec:
        return Response(None)
    out = _finance_idx_to_dict(rec)
    out['request_total_expenses'] = _finance_request_total_expenses(module_key, request_id)
    out['client_money_remaining_with_us'] = _client_money_remaining_on_request_row(rec)
    return Response(out)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def finance_add_payment(request, module_key, request_id):
    lookup_key = MODULE_KEY_ALIASES.get(module_key, module_key)
    idx = FinanceRequestIndex.objects.filter(module_key=lookup_key, request_id=request_id).first()
    if not idx:
        _sync_finance_index()
        idx = FinanceRequestIndex.objects.filter(module_key=lookup_key, request_id=request_id).first()
    if not idx:
        return Response({'success': False, 'error': 'الطلب غير موجود'}, status=status.HTTP_404_NOT_FOUND)
    if lookup_key in ('pharmacy_licenses', 'pharmacy_license'):
        from .license_dashboard import reject_if_license_locked
        locked_error = reject_if_license_locked(request_id)
        if locked_error:
            return Response({'success': False, 'error': locked_error}, status=status.HTTP_400_BAD_REQUEST)

    data = dict(request.data)
    amount = _safe_float(data.get('amount', 0), 0)
    if amount <= 0:
        return Response({'success': False, 'error': 'المبلغ يجب أن يكون أكبر من صفر'}, status=status.HTTP_400_BAD_REQUEST)

    pm_raw = (data.get('payment_method') or data.get('method') or '').strip().lower()
    pm = 'bank' if pm_raw in ('bank', 'فيزا', 'visa') else 'cash'
    if pm_raw and pm_raw not in ('cash', 'كاش', 'bank', 'فيزا', 'visa'):
        pm = 'cash'
    if accounts.is_account_code(pm_raw):
        if pm_raw not in accounts.active_codes():
            return Response({'success': False, 'error': 'الحساب غير موجود'}, status=status.HTTP_400_BAD_REQUEST)
        pm = pm_raw

    now = timezone.now()
    payment_date = data.get('payment_date') or now.date().isoformat()
    branch = _branch_from_data(data)
    method_display = accounts.code_of(pm) or ('فيزا' if pm == 'bank' else 'كاش')

    FinancePaymentTransaction.objects.create(
        id=str(uuid.uuid4()),
        module_key=module_key,
        request_id=request_id,
        amount=amount,
        payment_date=payment_date,
        method=method_display,
        notes=data.get('notes', ''),
        branch=branch,
        created_by_user_id=(data.get('created_by_user_id') or '').strip() or None,
        created_by_username=(data.get('created_by_username') or '').strip() or None,
        created_at=now,
    )

    idx.paid_amount = round(_safe_float(idx.paid_amount) + amount, 2)
    price_cap = _finance_customer_price_from_index(idx)
    if price_cap > 0.001:
        idx.paid_amount = min(idx.paid_amount, price_cap)
    idx.remaining_amount = max(price_cap - _safe_float(idx.paid_amount), 0) if price_cap > 0.001 else max(_safe_float(idx.price) - _safe_float(idx.paid_amount), 0)
    idx.status = 'paid' if idx.remaining_amount <= 0 else 'partial'
    idx.updated_at = now
    idx.save()
    _update_source_paid_amount(module_key, request_id, _safe_float(idx.paid_amount))

    branch_filter = branch or (data.get('branchFilter') or data.get('branch') or '').strip()
    treasury_balance = _treasury_current_balance(branch_filter)
    balance_after = round(treasury_balance + amount, 2)
    category = f"سداد طلب - {idx.title or ''}"[:255]
    TreasuryTransaction.objects.create(
        id=str(uuid.uuid4()),
        transaction_type='deposit',
        amount=amount,
        payment_method=pm,
        category=category,
        notes=data.get('notes', '') or f"سداد طلب {module_key}/{request_id}",
        transaction_date=payment_date[:10] if payment_date else now.date().isoformat(),
        balance_after=balance_after,
        branch=branch_filter or branch,
        created_by_user_id=(data.get('created_by_user_id') or '').strip() or None,
        created_by_username=(data.get('created_by_username') or '').strip() or None,
        created_at=now,
        updated_at=now,
    )

    return Response({'success': True})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def finance_add_expense(request, module_key, request_id):
    lookup_key = MODULE_KEY_ALIASES.get(module_key, module_key)
    idx = FinanceRequestIndex.objects.filter(module_key=lookup_key, request_id=request_id).first()
    if not idx:
        _sync_finance_index()
        idx = FinanceRequestIndex.objects.filter(module_key=lookup_key, request_id=request_id).first()
    if not idx:
        return Response({'success': False, 'error': 'الطلب غير موجود'}, status=status.HTTP_404_NOT_FOUND)
    if lookup_key in ('pharmacy_licenses', 'pharmacy_license'):
        from .license_dashboard import reject_if_license_locked
        locked_error = reject_if_license_locked(request_id)
        if locked_error:
            return Response({'success': False, 'error': locked_error}, status=status.HTTP_400_BAD_REQUEST)

    data = dict(request.data)
    amount = _safe_float(data.get('amount', 0), 0)
    if amount <= 0:
        return Response({'success': False, 'error': 'المبلغ يجب أن يكون أكبر من صفر'}, status=status.HTTP_400_BAD_REQUEST)
    expense_item = (data.get('expense_item') or '').strip()
    if not expense_item:
        return Response({'success': False, 'error': 'يرجى إدخال بند المصروف'}, status=status.HTTP_400_BAD_REQUEST)

    pm_raw = (data.get('payment_method') or data.get('method') or '').strip().lower()
    pm = 'bank' if pm_raw in ('bank', 'فيزا', 'visa', 'بنك', 'حساب بنكي') else 'cash'
    if pm_raw and pm_raw not in ('cash', 'كاش', 'bank', 'فيزا', 'visa', 'بنك', 'حساب بنكي'):
        pm = 'cash'
    if accounts.is_account_code(pm_raw):
        branch_of_row = _branch_from_data(data) or (data.get('branchFilter') or data.get('branch') or '').strip()
        error = _account_spend_error(pm_raw, amount, branch_of_row)
        if error:
            return Response({'success': False, 'error': error}, status=status.HTTP_400_BAD_REQUEST)
        pm = pm_raw

    remaining_with_us = _client_money_remaining_on_request_row(idx)
    if amount - remaining_with_us > 0.001:
        return Response(
            {'success': False, 'error': f'المبلغ أكبر من فلوس العميل المتبقية عندنا ({remaining_with_us:.2f})'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    now = timezone.now()
    expense_date = data.get('expense_date') or now.date().isoformat()
    if hasattr(expense_date, 'isoformat'):
        expense_date = expense_date.isoformat()
    expense_date = (str(expense_date).strip() or now.date().isoformat())[:20]
    branch = _branch_from_data(data)

    branch_filter = branch or (data.get('branchFilter') or data.get('branch') or '').strip()
    treasury_balance = _treasury_current_balance(branch_filter)
    balance_after = round(treasury_balance - amount, 2)
    note_bits = [
        f'مصروف طلب {lookup_key}/{request_id}',
        expense_item,
        (data.get('notes') or '').strip(),
    ]
    TreasuryTransaction.objects.create(
        id=str(uuid.uuid4()),
        transaction_type='expense',
        amount=amount,
        payment_method=pm,
        category=expense_item[:255],
        notes=' — '.join([bit for bit in note_bits if bit]),
        transaction_date=expense_date[:10],
        balance_after=balance_after,
        branch=branch_filter or branch,
        created_by_user_id=(data.get('created_by_user_id') or '').strip() or None,
        created_by_username=(data.get('created_by_username') or '').strip() or None,
        created_at=now,
        updated_at=now,
    )
    FinanceExpenseTransaction.objects.create(
        id=str(uuid.uuid4()),
        module_key=lookup_key,
        request_id=str(request_id),
        amount=amount,
        expense_item=expense_item,
        notes=_expense_notes_with_method(data.get('notes'), pm),
        expense_date=expense_date,
        branch=branch_filter or branch,
        created_by_user_id=(data.get('created_by_user_id') or '').strip() or None,
        created_by_username=(data.get('created_by_username') or '').strip() or None,
        created_at=now,
    )

    return Response({'success': True})


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def finance_request_transactions(request, module_key, request_id):
    lookup_key = MODULE_KEY_ALIASES.get(module_key, module_key)
    rid = str(request_id or '').strip()
    keys = _finance_payment_module_keys(module_key)
    payments = FinancePaymentTransaction.objects.filter(module_key__in=keys, request_id=rid).exclude(status=FINANCE_STATUS_CANCELLED).order_by('-payment_date', '-created_at')
    expenses = FinanceExpenseTransaction.objects.filter(module_key__in=keys, request_id=rid).exclude(status=FINANCE_STATUS_CANCELLED).order_by('-expense_date', '-created_at')
    total_payments = _safe_float(payments.aggregate(v=Sum('amount'))['v'] or 0)
    recorded_total = _safe_float(expenses.aggregate(v=Sum('amount'))['v'] or 0)
    expense_list = _attach_expense_payment_methods(module_key, rid, expenses)
    se = _approved_service_expenses_on_request_row(module_key, rid)
    if se > 0.001 and not _finance_has_recorded_expenses(expense_list):
        idx0 = FinanceRequestIndex.objects.filter(module_key=lookup_key, request_id=rid).first()
        ed = ''
        if idx0 and getattr(idx0, 'updated_at', None):
            u = idx0.updated_at
            ed = u.date().isoformat() if hasattr(u, 'date') else str(u)[:10]
        expense_list.insert(0, {
            'id': f'service-expense-budget:{lookup_key}:{rid}',
            'module_key': module_key,
            'request_id': rid,
            'amount': round(_safe_float(se), 2),
            'expense_item': 'مصاريف الخدمة (من تسجيل الطلب)',
            'notes': '',
            'expense_date': ed,
            'created_at': None,
            'is_service_budget': True,
        })
    effective_cost = _finance_effective_total_cost(se, recorded_total)
    idx = FinanceRequestIndex.objects.filter(module_key=lookup_key, request_id=rid).first()
    paid_for_remaining = _safe_float(getattr(idx, 'paid_amount', 0)) if idx else total_payments
    return Response({
        'payments': [_finance_payment_to_dict(x) for x in payments],
        'expenses': expense_list,
        'totals': {
            'total_payments': total_payments,
            'total_recorded_expenses': round(recorded_total, 2),
            'total_service_expenses': round(_safe_float(se), 2),
            'total_expenses': round(recorded_total, 2),
            'client_money_remaining_with_us': round(max(0.0, paid_for_remaining - effective_cost), 2),
        },
    })


def _total_service_expenses_for_index_qs(qs, cache=None):
    cache = cache or _build_finance_agg_cache()
    total = 0.0
    for rec in qs.only('module_key', 'request_id'):
        if _cache_is_approved(cache, rec.module_key, rec.request_id):
            total += _cache_service_expenses(cache, rec.module_key, rec.request_id)
    return round(total, 2)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def finance_dashboard_summary(request):
    default_summary = {
        'total_requests': 0,
        'total_price': 0,
        'total_paid': 0,
        'total_remaining': 0,
        'total_expenses': 0,
        'total_service_expenses': 0,
        'total_service_expenses_unspent': 0,
        'total_client_money_remaining_with_us': 0,
        'net_profit': 0,
    }
    try:
        _sync_finance_index()
        branch = request.query_params.get('branch', '').strip() or None
        qs = FinanceRequestIndex.objects.all().exclude(module_key='customers').exclude(status=FINANCE_STATUS_CANCELLED)
        exp_qs = FinanceExpenseTransaction.objects.exclude(status=FINANCE_STATUS_CANCELLED)
        if branch:
            qs = qs.filter(Q(branch=branch) | Q(branch__isnull=True) | Q(branch=''))
            exp_qs = exp_qs.filter(Q(branch=branch) | Q(branch__isnull=True) | Q(branch=''))
        total_price = _safe_float(qs.aggregate(v=Sum('price'))['v'] or 0)
        total_paid = _safe_float(qs.aggregate(v=Sum('paid_amount'))['v'] or 0)
        total_remaining = _safe_float(qs.aggregate(v=Sum('remaining_amount'))['v'] or 0)
        total_expenses = _safe_float(exp_qs.aggregate(v=Sum('amount'))['v'] or 0)
        agg_cache = _build_finance_agg_cache(branch)
        total_service_expenses = _total_service_expenses_for_index_qs(qs, agg_cache)
        total_service_expenses_unspent = _unspent_service_expenses_for_index_qs(qs, agg_cache, branch)
        total_client_money_remaining_with_us = _total_client_money_remaining_for_index_qs(qs, agg_cache)
        effective_cost = _total_effective_cost_for_index_qs(qs, branch, agg_cache)
        net_profit = round(total_paid - effective_cost, 2)
        return Response({
            'total_requests': qs.count(),
            'total_price': total_price,
            'total_paid': total_paid,
            'total_remaining': total_remaining,
            'total_expenses': total_expenses,
            'total_service_expenses': total_service_expenses,
            'total_service_expenses_unspent': total_service_expenses_unspent,
            'total_client_money_remaining_with_us': total_client_money_remaining_with_us,
            'net_profit': net_profit,
        })
    except Exception:
        logger.exception('finance_dashboard_summary failed')
        return Response({'error': 'تعذر تحميل ملخص الماليات'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


SECTION_LABELS = [
    'تراخيص واستشارات قانونية',
    'طلبات',
    'عروض',
    'رفع كفاءة',
    'تشطيبات',
    'خدمات مكتبية',
    'تسجيل مدير',
    'ادارة المنتجات',
]


def _section_for_request(module_key, title):
    mk = (module_key or '').strip()
    t = (title or '').strip()
    if mk in ('pharmacy_license', 'pharmacy_licenses', 'legal_consultation'):
        return 'تراخيص واستشارات قانونية'
    if mk == 'office_service':
        return 'خدمات مكتبية'
    if mk == 'manager_registration_pharmacy':
        return 'تسجيل مدير'
    if mk.startswith('inventory_'):
        return 'ادارة المنتجات'
    if mk == 'marketing_order':
        if 'تشطيبات' in t:
            return 'تشطيبات'
        if 'رفع كفاءة' in t:
            return 'رفع كفاءة'
        if 'عرض' in t or 'عروض' in t:
            return 'عروض'
        return 'طلبات'
    return 'طلبات'


def _infer_treasury_section(category, notes, transaction_type):
    """
    يملأ عمود القسم للعرض عندما يكون section فارغاً في قاعدة البيانات:
    يستخرج module_key من notes (سداد طلب / صافي خزنة / إلغاء سداد) أو من (من صفحة ...).
    """
    cat = (category or '').strip()
    note = (notes or '').strip()
    tx = (transaction_type or '').strip().lower()
    patterns = (
        r'صاف[ٍي]\s*خزنة\s+(\S+?)/([a-f0-9-]{36})',
        r'سداد\s+طلب\s+(\S+?)/([a-f0-9-]{36})',
        r'إلغاء\s+سداد\s+طلب\s+(\S+?)/([a-f0-9-]{36})',
    )
    for pat in patterns:
        m = re.search(pat, note, re.IGNORECASE)
        if m:
            mk_raw, _rid = m.group(1), m.group(2)
            mk = MODULE_KEY_ALIASES.get(mk_raw, mk_raw)
            title_guess = ''
            if mk == 'marketing_order':
                title_guess = re.sub(r'^\s*سداد\s+طلب\s*[-–]\s*', '', cat, flags=re.IGNORECASE).strip()
                title_guess = re.sub(r'^\s*إلغاء\s+سداد\s*[-–]\s*', '', title_guess, flags=re.IGNORECASE).strip()
                title_guess = re.sub(r'^\s*تصحيح\s+سداد\s*[-–]\s*', '', title_guess, flags=re.IGNORECASE).strip()
                title_guess = re.sub(r'^\s*إلغاء\s+جزء\s+من\s+سداد\s*[-–]\s*', '', title_guess, flags=re.IGNORECASE).strip()
            return _section_for_request(mk, title_guess or cat)
    mfp = re.search(r'\(\s*من\s+صفحة\s+([^)]+)\)', note)
    if mfp:
        fp = (mfp.group(1) or '').strip()
        low = fp.lower()
        if 'خدمات' in fp and 'مكتب' in fp:
            return 'خدمات مكتبية'
        if 'منتج' in fp or 'مخزن' in fp or fp == 'إدارة المنتجات':
            return 'ادارة المنتجات'
        if 'تسويق' in fp or 'marketing' in low or 'order' in low:
            return 'طلبات'
        if 'pharmacy' in low or 'ترخيص' in fp or 'صيدل' in fp:
            return 'تراخيص واستشارات قانونية'
        if 'قانون' in fp or 'استشارة' in fp or 'legal' in low:
            return 'تراخيص واستشارات قانونية'
        if 'ماليات' in fp or 'finance' in low:
            return 'الشركة'
    if tx == 'transfer':
        return 'الشركة'
    if 'موافقة إيداع معل' in note or 'موافقة إيداع معلّق' in note:
        if 'ترخيص' in note or 'استشارة' in note:
            return 'تراخيص واستشارات قانونية'
        if 'مكتبية' in note or 'خدمة مكتبية' in note:
            return 'خدمات مكتبية'
        if 'تسويق' in note or 'طلب تسويق' in note:
            return 'طلبات'
    cat_low = cat.lower()
    if 'بيع مخزن' in cat or 'inventory' in cat_low:
        return 'ادارة المنتجات'
    return ''


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def finance_sections_accounts(request):
    branch = request.query_params.get('branch', '').strip() or None
    section_filter = (request.query_params.get('section') or '').strip()
    date_from = (request.query_params.get('date_from') or '').strip()[:10]
    date_to = (request.query_params.get('date_to') or '').strip()[:10]
    today = timezone.localdate().isoformat()
    if not date_from:
        date_from = today
    if not date_to:
        date_to = date_from
    all_sections = SECTION_LABELS[:]
    selected_sections = all_sections if (not section_filter or section_filter == 'الكل') else [section_filter]

    req_qs = FinanceRequestIndex.objects.all().exclude(module_key='customers').exclude(status=FINANCE_STATUS_CANCELLED)
    pay_qs = FinancePaymentTransaction.objects.exclude(status=FINANCE_STATUS_CANCELLED)
    exp_qs = FinanceExpenseTransaction.objects.exclude(status=FINANCE_STATUS_CANCELLED)
    if branch:
        req_qs = req_qs.filter(Q(branch=branch) | Q(branch__isnull=True) | Q(branch=''))
        pay_qs = pay_qs.filter(Q(branch=branch) | Q(branch__isnull=True) | Q(branch=''))
        exp_qs = exp_qs.filter(Q(branch=branch) | Q(branch__isnull=True) | Q(branch=''))

    req_ids_by_section = {s: set() for s in all_sections}
    req_types_by_section = {s: {} for s in all_sections}
    for r in req_qs:
        sec = _section_for_request(getattr(r, 'module_key', ''), getattr(r, 'title', ''))
        created = (r.created_at.date().isoformat() if getattr(r, 'created_at', None) else '')
        if created and (created < date_from or created > date_to):
            continue
        req_ids_by_section.setdefault(sec, set()).add((r.module_key, r.request_id))
        t = (getattr(r, 'title', None) or '').strip() or (getattr(r, 'module_key', None) or '').strip() or 'طلب'
        tt = req_types_by_section.setdefault(sec, {})
        tt[t] = int(tt.get(t, 0) or 0) + 1

    paid_map = {s: 0.0 for s in all_sections}
    paid_cash_map = {s: 0.0 for s in all_sections}
    paid_bank_map = {s: 0.0 for s in all_sections}
    dep_account_map = {}  # section -> account -> payments and deposits
    def _finance_method_bucket(method):
        m = (method or '').strip().lower()
        if accounts.is_account_code(m):
            return m
        if (not m) or 'cash' in m or 'كاش' in m or 'نقد' in m:
            return 'cash'
        return 'bank'
    for p in pay_qs:
        d = (p.payment_date or '')[:10]
        if d and (d < date_from or d > date_to):
            continue
        sec = _section_for_request(getattr(p, 'module_key', ''), '')
        amt = _safe_float(p.amount)
        paid_map[sec] = paid_map.get(sec, 0.0) + amt
        bucket = _finance_method_bucket(getattr(p, 'method', ''))
        if accounts.is_account_code(bucket):
            by_code = dep_account_map.setdefault(sec, {})
            by_code[bucket] = by_code.get(bucket, 0.0) + amt
        elif bucket == 'bank':
            paid_bank_map[sec] = paid_bank_map.get(sec, 0.0) + amt
        else:
            paid_cash_map[sec] = paid_cash_map.get(sec, 0.0) + amt

    exp_map = {s: 0.0 for s in all_sections}
    for x in exp_qs:
        d = (x.expense_date or '')[:10]
        if d and (d < date_from or d > date_to):
            continue
        sec = _section_for_request(getattr(x, 'module_key', ''), '')
        if sec in exp_map:
            exp_map[sec] = exp_map.get(sec, 0.0) + _safe_float(x.amount)

    # مصاريف الخدمة من حقول الطلب (وليس فقط من finance_expense_transactions)
    service_exp_map = {s: 0.0 for s in all_sections}
    cache = _build_finance_agg_cache()
    # The bulk cache differs from the per-row helpers for two shapes of data; those stay per-row.
    duplicated = set(
        FinanceRequestIndex.objects.values('module_key', 'request_id')
        .annotate(n=Count('pk')).filter(n__gt=1).values_list('module_key', 'request_id')
    )  # cache keeps the oldest payload, the helper reads the newest
    for s in all_sections:
        for mk, rid in req_ids_by_section.get(s, set()):
            approved = _cache_is_approved(cache, mk, rid)
            # the cache only finds treasury-note links for UUID-shaped ids
            if (mk, rid) in duplicated or (not approved and not re.fullmatch(r'[0-9a-fA-F-]{36}', rid or '')):
                service_exp_map[s] += _approved_service_expenses_on_request_row(mk, rid)
            elif approved:
                service_exp_map[s] += _cache_service_expenses(cache, mk, rid)

    # مصروفات الخزنة (حركات expense) — توزيع القسم من section أو من استنتاج الملاحظات
    treasury_exp_map = {s: 0.0 for s in all_sections}
    trexp_qs = TreasuryTransaction.objects.filter(transaction_type='expense')
    if branch:
        trexp_qs = trexp_qs.filter(Q(branch=branch) | Q(branch__isnull=True) | Q(branch=''))
    if date_from:
        trexp_qs = trexp_qs.filter(transaction_date__gte=date_from)
    if date_to:
        trexp_qs = trexp_qs.filter(transaction_date__lte=date_to)
    for tx in trexp_qs:
        sec_tx = (getattr(tx, 'section', None) or '').strip()
        if not sec_tx:
            sec_tx = _infer_treasury_section(
                getattr(tx, 'category', None),
                getattr(tx, 'notes', None),
                getattr(tx, 'transaction_type', None),
            )
        if sec_tx in treasury_exp_map:
            treasury_exp_map[sec_tx] += _safe_float(tx.amount)

    dep_map = {s: 0.0 for s in all_sections}
    dep_cash_map = {s: 0.0 for s in all_sections}
    dep_bank_map = {s: 0.0 for s in all_sections}
    dep_qs = TreasuryTransaction.objects.filter(transaction_type='deposit')
    if branch:
        dep_qs = dep_qs.filter(Q(branch=branch) | Q(branch__isnull=True) | Q(branch=''))
    if date_from:
        dep_qs = dep_qs.filter(transaction_date__gte=date_from)
    if date_to:
        dep_qs = dep_qs.filter(transaction_date__lte=date_to)
    for d in dep_qs:
        sec = (getattr(d, 'section', None) or '').strip()
        if sec in dep_map:
            amt = _safe_float(d.amount)
            dep_map[sec] = dep_map.get(sec, 0.0) + amt
            pm = (getattr(d, 'payment_method', None) or 'cash').strip().lower()
            if accounts.is_account_code(pm):
                by_code = dep_account_map.setdefault(sec, {})
                by_code[pm] = by_code.get(pm, 0.0) + amt
            elif pm == 'bank':
                dep_bank_map[sec] = dep_bank_map.get(sec, 0.0) + amt
            else:
                dep_cash_map[sec] = dep_cash_map.get(sec, 0.0) + amt

    rows = []
    for s in selected_sections:
        requests_count = len(req_ids_by_section.get(s, set()))
        paid_total = round(_safe_float(paid_map.get(s, 0)), 2)
        deposits_total = round(_safe_float(dep_map.get(s, 0)), 2)
        cash_total = round(_safe_float(paid_cash_map.get(s, 0)) + _safe_float(dep_cash_map.get(s, 0)), 2)
        bank_total = round(_safe_float(paid_bank_map.get(s, 0)) + _safe_float(dep_bank_map.get(s, 0)), 2)
        paid_plus_deposits = round(paid_total + deposits_total, 2)
        expenses_total = round(
            _safe_float(exp_map.get(s, 0))
            + _safe_float(service_exp_map.get(s, 0))
            + _safe_float(treasury_exp_map.get(s, 0)),
            2,
        )
        types_dict = req_types_by_section.get(s, {}) or {}
        top_types = sorted(types_dict.items(), key=lambda x: (-int(x[1] or 0), x[0]))[:3]
        types_summary = ' | '.join([f'{name} ({count})' for name, count in top_types])
        rows.append({
            'section': s,
            'requests_count': requests_count,
            'paid_total': paid_total,
            'deposits_total': deposits_total,
            'cash_total': cash_total,
            'bank_total': bank_total,
            'paid_plus_deposits': paid_plus_deposits,
            'expenses_total': expenses_total,
            'request_types_summary': types_summary,
            'profit': round(paid_plus_deposits - expenses_total, 2),
            **({'accounts': {c: round(x, 2) for c, x in dep_account_map[s].items()}} if s in dep_account_map else {}),
        })

    totals = {
        'requests_count': sum(r['requests_count'] for r in rows),
        'paid_total': round(sum(r['paid_total'] for r in rows), 2),
        'deposits_total': round(sum(r.get('deposits_total', 0) for r in rows), 2),
        'cash_total': round(sum(r.get('cash_total', 0) for r in rows), 2),
        'bank_total': round(sum(r.get('bank_total', 0) for r in rows), 2),
        'paid_plus_deposits': round(sum(r.get('paid_plus_deposits', 0) for r in rows), 2),
        'expenses_total': round(sum(r['expenses_total'] for r in rows), 2),
    }
    totals['profit'] = round(totals['paid_plus_deposits'] - totals['expenses_total'], 2)
    account_totals = {}
    for r in rows:
        for c, x in r.get('accounts', {}).items():
            account_totals[c] = round(account_totals.get(c, 0.0) + x, 2)
    if account_totals:
        totals['accounts'] = account_totals
    account_names = accounts.names(account_totals)

    return Response({
        **({'account_names': account_names} if account_names else {}),
        'date_from': date_from,
        'date_to': date_to,
        'sections': all_sections,
        'selected_section': section_filter or 'الكل',
        'rows': rows,
        'totals': totals,
    })


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def finance_payments_total_in_period(request):
    date_from = request.query_params.get('date_from', '').strip()[:10] or None
    date_to = request.query_params.get('date_to', '').strip()[:10] or None
    branch = request.query_params.get('branch', '').strip() or None
    if not date_from and not date_to:
        return Response(0)
    qs = FinancePaymentTransaction.objects.all()
    if branch:
        qs = qs.filter(branch=branch)
    if date_from:
        qs = qs.filter(payment_date__gte=date_from)
    if date_to:
        qs = qs.filter(payment_date__lte=date_to)
    total = _safe_float(qs.aggregate(v=Sum('amount'))['v'] or 0)
    return Response(round(total, 2))


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def finance_expenses_total_in_period(request):
    date_from = request.query_params.get('date_from', '').strip()[:10] or None
    date_to = request.query_params.get('date_to', '').strip()[:10] or None
    branch = request.query_params.get('branch', '').strip() or None
    if not date_from and not date_to:
        return Response(0)
    qs = FinanceExpenseTransaction.objects.all()
    if branch:
        qs = qs.filter(branch=branch)
    if date_from:
        qs = qs.filter(expense_date__gte=date_from)
    if date_to:
        qs = qs.filter(expense_date__lte=date_to)
    total = _safe_float(qs.aggregate(v=Sum('amount'))['v'] or 0)
    return Response(round(total, 2))


def _treasury_payment_is_cash(method):
    m = (method or '').strip().lower()
    return (not m) or 'cash' in m or 'كاش' in m or 'نقد' in m


def _finance_request_has_approved_payment(module_key, request_id):
    """يوجد سداد معتمد (بعد موافقة الماليات) وليس مجرد تسجيل الطلب."""
    keys = _finance_payment_module_keys(module_key)
    rid = str(request_id or '').strip()
    if not rid:
        return False
    if FinancePaymentTransaction.objects.filter(module_key__in=keys, request_id=rid).exists():
        return True
    canon = MODULE_KEY_ALIASES.get((module_key or '').strip(), (module_key or '').strip())
    link = f'{canon}/{rid}'
    return TreasuryTransaction.objects.filter(
        transaction_type='deposit',
        notes__icontains=link,
    ).exists()


def _approved_service_expenses_on_request_row(module_key, request_id):
    """مصاريف الخدمة تُحسب في الماليات فقط بعد اعتماد إيداع/سداد للطلب."""
    if not _finance_request_has_approved_payment(module_key, request_id):
        return 0.0
    return _service_expenses_on_request_row(module_key, request_id)


def _finance_has_recorded_expenses(expense_rows):
    """هل وُجدت مصروفات مسجّلة فعلياً (غير سطر الميزانية الافتراضي)؟"""
    for e in expense_rows or []:
        if isinstance(e, dict):
            eid = str(e.get('id') or '')
        else:
            eid = str(getattr(e, 'id', '') or '')
        if not eid.startswith('service-expense-budget'):
            return True
    return False


def _recorded_expenses_cover_service_budget(expense_rows, service_budget):
    """هل المصروفات المسجّلة تغطي مصاريف الخدمة (لتجنب عرضها/حسابها مرتين)؟"""
    sb = _safe_float(service_budget)
    if sb <= 0.001:
        return True
    recorded_sum = 0.0
    for e in expense_rows or []:
        if isinstance(e, dict):
            item = (e.get('expense_item') or '').strip()
            amt = _safe_float(e.get('amount'))
            eid = str(e.get('id') or '')
        else:
            item = (getattr(e, 'expense_item', None) or '').strip()
            amt = _safe_float(getattr(e, 'amount', 0))
            eid = str(getattr(e, 'id', '') or '')
        if eid.startswith('service-expense-budget'):
            continue
        if 'مصاريف الخدمة' in item and '(من تسجيل الطلب)' in item:
            continue
        recorded_sum += amt
        if 'مصاريف الخدمة' in item:
            return True
    return recorded_sum >= sb - 0.01


def _finance_effective_total_cost(service_budget, recorded_sum):
    """تكلفة فعلية للطلب دون تضاعف مصاريف الخدمة مع المصروفات المسجّلة."""
    sb = _safe_float(service_budget)
    rs = _safe_float(recorded_sum)
    if sb <= 0.001:
        return round(rs, 2)
    return round(max(sb, rs), 2)


def _total_effective_cost_for_index_qs(qs, branch=None, cache=None):
    cache = cache or _build_finance_agg_cache(branch)
    total = 0.0
    for rec in qs.only('module_key', 'request_id'):
        mk = rec.module_key
        rid = str(rec.request_id or '').strip()
        if not rid:
            continue
        se = _cache_service_expenses(cache, mk, rid) if _cache_is_approved(cache, mk, rid) else 0.0
        rec_sum = cache['expenses_branch'].get((mk, rid), 0.0)
        total += _finance_effective_total_cost(se, rec_sum)
    return round(total, 2)


def _linked_request_withdrawals_by_pair(branch_filter=None):
    """سحوبات فلوس العميل اللي خرجت فعلاً من الخزنة، مجمّعة حسب الطلب."""
    by_pair = {}
    for tx in _treasury_qs_by_branch(branch_filter).filter(transaction_type='expense'):
        if not _is_request_service_expense_treasury_tx(tx):
            continue
        mk, rid = _expense_tx_request(getattr(tx, 'notes', None) or '')
        if not rid:
            continue
        canon = MODULE_KEY_ALIASES.get((mk or '').strip(), (mk or '').strip())
        pair = (canon, str(rid))
        bucket = by_pair.setdefault(pair, {'cash': 0.0, 'bank': 0.0, 'total': 0.0})
        amt = _safe_float(getattr(tx, 'amount', 0))
        if amt <= 0.001:
            continue
        if _treasury_payment_is_cash(getattr(tx, 'payment_method', None)):
            bucket['cash'] = round(bucket['cash'] + amt, 2)
        else:
            bucket['bank'] = round(bucket['bank'] + amt, 2)
        bucket['total'] = round(bucket['total'] + amt, 2)
    return by_pair


def _unspent_service_expenses_for_index_qs(qs, cache=None, branch_filter=None):
    cache = cache or _build_finance_agg_cache(branch_filter)
    withdrawals = _linked_request_withdrawals_by_pair(branch_filter)
    total = 0.0
    seen = set()
    for rec in qs.only('module_key', 'request_id'):
        canon = MODULE_KEY_ALIASES.get(rec.module_key, rec.module_key)
        rid = str(rec.request_id or '').strip()
        pair = (canon, rid)
        if not rid or pair in seen:
            continue
        seen.add(pair)
        if not _cache_is_approved(cache, rec.module_key, rid):
            continue
        se = _cache_service_expenses(cache, rec.module_key, rid)
        withdrawn = _safe_float((withdrawals.get(pair) or {}).get('total'))
        total += max(0.0, se - withdrawn)
    return round(total, 2)


def _service_expense_deductions_cash_bank(branch_filter):
    """
    خصم الجزء غير المصروف من مصاريف الخدمة المعتمدة.
    السحب الفعلي من فلوس العميل بيتخصم من الخزنة بحركة المصروف وطريقتها.
    """
    cash = 0.0
    bank = 0.0
    by_account = {}
    seen = set()
    cache = _build_finance_agg_cache(branch_filter)
    withdrawals = _linked_request_withdrawals_by_pair(branch_filter)
    index_qs = FinanceRequestIndex.objects.all().exclude(module_key='customers')
    if branch_filter:
        index_qs = index_qs.filter(Q(branch=branch_filter) | Q(branch__isnull=True) | Q(branch=''))
    for idx in index_qs.only('module_key', 'request_id'):
        canon = MODULE_KEY_ALIASES.get(idx.module_key, idx.module_key)
        rid = str(idx.request_id or '').strip()
        pair = (canon, rid)
        if not rid or pair in seen:
            continue
        pays = cache['payments'].get(pair) or cache['payments'].get((idx.module_key, rid)) or []
        if not pays:
            continue
        se = _cache_service_expenses(cache, idx.module_key, rid)
        withdrawn = _safe_float((withdrawals.get(pair) or {}).get('total'))
        remainder = max(0.0, round(se - withdrawn, 2))
        if remainder <= 0.001:
            continue
        seen.add(pair)
        cash_paid = sum(_safe_float(p.get('amount')) for p in pays if _treasury_payment_is_cash(p.get('method')))
        account_paid = {}
        for p in pays:
            code = accounts.code_of(p.get('method'))
            if code:
                account_paid[code] = account_paid.get(code, 0.0) + _safe_float(p.get('amount'))
        bank_paid = sum(_safe_float(p.get('amount')) for p in pays if not _treasury_payment_is_cash(p.get('method')))
        bank_paid -= sum(account_paid.values())
        total_paid = cash_paid + bank_paid + sum(account_paid.values())
        if total_paid <= 0.001:
            continue
        cash += remainder * (cash_paid / total_paid)
        bank += remainder * (bank_paid / total_paid)
        for code, paid in account_paid.items():
            by_account[code] = by_account.get(code, 0.0) + remainder * (paid / total_paid)
    return round(cash, 2), round(bank, 2), {c: round(x, 2) for c, x in by_account.items()}


def _increment_request_service_expenses(module_key, request_id, amount):
    """إضافة مبلغ مصروف إلى مصاريف الخدمة على الطلب عند صرف من أموال الطلب."""
    mk = MODULE_KEY_ALIASES.get((module_key or '').strip(), (module_key or '').strip())
    rid = str(request_id or '').strip()
    amt = _safe_float(amount)
    if not rid or amt <= 0:
        return
    now = timezone.now()

    if mk in ('pharmacy_licenses', 'pharmacy_license'):
        rec = PharmacyLicense.objects.filter(pk=rid).first()
        if not rec:
            return
        new_se = round(_safe_float(getattr(rec, 'service_expenses', 0)) + amt, 2)
        sv = _safe_float(getattr(rec, 'service_value', 0))
        PharmacyLicense.objects.filter(pk=rid).update(
            service_expenses=new_se,
            net_amount=round(max(0, sv - new_se), 2),
            updated_at=now,
        )
        _upsert_finance_index_for_record('pharmacy_licenses', PharmacyLicense.objects.filter(pk=rid).first())
        return

    if mk == 'marketing_order':
        rec = MarketingOrder.objects.filter(pk=rid).first()
        if not rec:
            return
        new_se = round(_safe_float(getattr(rec, 'service_expenses', 0)) + amt, 2)
        price = _safe_float(getattr(rec, 'price', 0))
        MarketingOrder.objects.filter(pk=rid).update(
            service_expenses=new_se,
            net_amount=round(max(0, price - new_se), 2),
            updated_at=now,
        )
        _upsert_finance_index_for_record('marketing_order', MarketingOrder.objects.filter(pk=rid).first())
        return

    if mk == 'legal_consultation':
        rec = LegalConsultation.objects.filter(pk=rid).first()
        if not rec:
            return
        new_se = round(_safe_float(getattr(rec, 'service_expenses', 0)) + amt, 2)
        price = _safe_float(getattr(rec, 'price', 0))
        LegalConsultation.objects.filter(pk=rid).update(
            service_expenses=new_se,
            net_amount=round(max(0, price - new_se), 2),
            updated_at=now,
        )
        _upsert_finance_index_for_record('legal_consultation', LegalConsultation.objects.filter(pk=rid).first())
        return

    lookup_keys = list({mk, (module_key or '').strip()} - {''})
    idx = FinanceRequestIndex.objects.filter(module_key__in=lookup_keys, request_id=rid).first()
    if idx:
        obj = _finance_extra_payload_obj(getattr(idx, 'extra_payload', None)) or {}
        cur = _safe_float(obj.get('service_expenses', obj.get('serviceExpenses', 0)))
        obj['service_expenses'] = round(cur + amt, 2)
        _save_finance_extra_payload(idx, obj)


def _service_expenses_on_request_row(module_key, request_id):
    """مصاريف الخدمة من سجل الطلب (ترخيص / تسويق / استشارة …) وليس من جدول مصروفات الماليات."""
    mk = (module_key or '').strip()
    rid = (request_id or '').strip()
    if not rid:
        return 0.0
    try:
        if mk in ('pharmacy_licenses', 'pharmacy_license'):
            rec = PharmacyLicense.objects.filter(pk=rid).first()
            return round(_safe_float(getattr(rec, 'service_expenses', 0) if rec else 0), 2)
        if mk == 'marketing_order':
            rec = MarketingOrder.objects.filter(pk=rid).first()
            return round(_safe_float(getattr(rec, 'service_expenses', 0) if rec else 0), 2)
        if mk == 'legal_consultation':
            rec = LegalConsultation.objects.filter(pk=rid).first()
            return round(_safe_float(getattr(rec, 'service_expenses', 0) if rec else 0), 2)
        row = FinanceRequestIndex.objects.filter(module_key=mk, request_id=rid).values('extra_payload').first()
        raw = row.get('extra_payload') if row else None
        if raw:
            o = json.loads(raw) if isinstance(raw, str) else raw
            if isinstance(o, dict):
                return round(_safe_float(o.get('service_expenses', o.get('serviceExpenses', 0))), 2)
    except Exception:
        return 0.0
    return 0.0


def _payment_is_bank(method):
    return not _treasury_payment_is_cash(method)


def _request_service_expense_spending_from_treasury(treasury_rows, idx_map):
    """مصروفات خدمة مُسجَّلة من متابعة الماليات — بالمبلغ وطريقة الدفع الفعلية."""
    by_pair = {}
    for tx in treasury_rows:
        if not _is_request_service_expense_treasury_tx(tx):
            continue
        amt = _safe_float(getattr(tx, 'amount', 0))
        if amt <= 0.001:
            continue
        mk, rid = _expense_tx_request(getattr(tx, 'notes', None) or '')
        if not rid:
            continue
        canon = MODULE_KEY_ALIASES.get((mk or '').strip(), (mk or '').strip())
        pair = (canon, str(rid))
        bucket = by_pair.setdefault(pair, {'cash': 0.0, 'bank': 0.0, 'lines': []})
        is_cash = _treasury_payment_is_cash(getattr(tx, 'payment_method', None))
        if is_cash:
            bucket['cash'] = round(bucket['cash'] + amt, 2)
        else:
            bucket['bank'] = round(bucket['bank'] + amt, 2)
        meta = idx_map.get((mk, rid)) or idx_map.get((canon, rid)) or {}
        method_label = 'كاش' if is_cash else 'فيزا'
        bucket['lines'].append({
            'date': (getattr(tx, 'transaction_date', None) or '')[:10],
            'type': 'مصروف خدمة (طلب)',
            'title': (getattr(tx, 'category', None) or meta.get('title') or '') or canon,
            'customer': (meta.get('customer_name') or '') or '',
            'amount': round(amt, 2),
            'method': method_label,
            'employee': (getattr(tx, 'created_by_username', None) or '') or '',
            'notes': (getattr(tx, 'notes', None) or '')[:100],
        })
    return by_pair


def _compute_finance_profit_report(date_from, date_to, branch=None):
    """
    تقرير أرباح مفصّل للفترة (مطابق لمنطق صفحة الماليات):
    إيرادات = إيداعات الخزنة الفعلية (بعد استثناء المستقطعات التوثيقية)
    − مصروفات الخزنة − مصاريف الخدمات [− مصروفات طلبات يدوية إن وُجدت]
    المستقطعات اليومية لا تُخصم مرة ثانية — مُستبعدة مسبقاً من صافي الإيداع.
    """
    if date_to < date_from:
        date_from, date_to = date_to, date_from

    def branch_qs(qs):
        if not branch:
            return qs
        return qs.filter(Q(branch=branch) | Q(branch__isnull=True) | Q(branch=''))

    idx_map = {}
    for i in FinanceRequestIndex.objects.all().exclude(module_key='customers').values(
        'module_key', 'request_id', 'title', 'customer_name', 'extra_payload'
    ):
        idx_map[(i['module_key'], i['request_id'])] = i

    pay_qs = branch_qs(
        FinancePaymentTransaction.objects.filter(payment_date__gte=date_from, payment_date__lte=date_to).exclude(status=FINANCE_STATUS_CANCELLED)
    )
    payments = list(pay_qs.order_by('payment_date', 'created_at'))
    exp_qs = branch_qs(
        FinanceExpenseTransaction.objects.filter(expense_date__gte=date_from, expense_date__lte=date_to).exclude(status=FINANCE_STATUS_CANCELLED)
    )
    order_expenses = list(exp_qs.order_by('expense_date', 'created_at'))

    treas_qs = branch_qs(TreasuryTransaction.objects.all())
    treas_qs = treas_qs.filter(transaction_date__gte=date_from, transaction_date__lte=date_to)
    treasury_rows = list(treas_qs.order_by('transaction_date', 'created_at'))
    match_treasury_rows = {}
    for tx in TreasuryTransaction.objects.all().iterator(chunk_size=500):
        key = (_treasury_match_amount_key(tx.amount), str(tx.transaction_date or ''))
        match_treasury_rows.setdefault(key, []).append(tx)
    agg_cache = _build_finance_agg_cache(branch)
    pays_by_key = {}
    for pay in payments:
        pays_by_key.setdefault((pay.module_key, str(pay.request_id)), []).append(pay)

    account_names = accounts.names(
        {t.payment_method for t in treasury_rows if accounts.is_account_code(t.payment_method)}
        | {p.method for p in payments if accounts.is_account_code(p.method)}
    )
    account_pay, account_svc = {}, {}
    linked_treasury_ids = set()
    pay_cash = pay_bank = 0.0
    pay_lines = []
    request_keys_in_period = set()

    for pay in payments:
        amt = _safe_float(pay.amount)
        is_cash = _treasury_payment_is_cash(pay.method)
        code = accounts.code_of(pay.method)
        if code:
            account_pay[code] = account_pay.get(code, 0.0) + amt
        elif is_cash:
            pay_cash += amt
        else:
            pay_bank += amt
        mk, rid = pay.module_key, str(pay.request_id)
        request_keys_in_period.add((mk, rid))
        meta = idx_map.get((mk, rid)) or idx_map.get((MODULE_KEY_ALIASES.get(mk, mk), rid)) or {}
        for tx in _treasury_rows_linked_to_payment(pay, 'deposit', match_treasury_rows):
            linked_treasury_ids.add(tx.id)
        pay_lines.append({
            'date': (pay.payment_date or '')[:10],
            'type': 'سداد طلب',
            'title': (meta.get('title') or '') or mk,
            'customer': (meta.get('customer_name') or '') or '',
            'amount': round(amt, 2),
            'method': account_names.get(code) or ('كاش' if is_cash else 'فيزا'),
            'employee': (pay.created_by_username or '') or '',
            'notes': (pay.notes or '')[:100],
        })

    extra_treas_cash = extra_treas_bank = 0.0
    treas_dep_cash = treas_dep_bank = 0.0
    treas_exp_cash = treas_exp_bank = 0.0
    treasury_deposit_lines = []
    treasury_expense_lines = []
    account_dep, account_exp = {}, {}

    for tx in treasury_rows:
        eff = _treasury_effective_amount(tx)
        amt = _safe_float(tx.amount)
        is_cash = _treasury_payment_is_cash(tx.payment_method)
        tx_type = (tx.transaction_type or '').strip()
        code = tx.payment_method if tx.payment_method in account_names else None
        if code and tx_type in ('deposit', 'expense'):
            sums = account_dep if tx_type == 'deposit' else account_exp
            sums[code] = sums.get(code, 0.0) + eff
            if eff > 0.001:
                (treasury_deposit_lines if tx_type == 'deposit' else treasury_expense_lines).append({
                    'date': (tx.transaction_date or '')[:10],
                    'type': 'إيداع خزنة إضافي' if tx_type == 'deposit' else 'مصروف خزنة',
                    'title': (tx.category or '') or ('إيداع' if tx_type == 'deposit' else 'مصروف'),
                    'customer': '—',
                    'amount': round(eff, 2),
                    'method': account_names[code],
                    'employee': (tx.created_by_username or '') or '',
                    'notes': (tx.notes or '')[:100],
                })
        elif tx_type == 'deposit':
            if is_cash:
                treas_dep_cash += eff
            else:
                treas_dep_bank += eff
            if tx.id not in linked_treasury_ids and eff > 0.001:
                if is_cash:
                    extra_treas_cash += eff
                else:
                    extra_treas_bank += eff
                treasury_deposit_lines.append({
                    'date': (tx.transaction_date or '')[:10],
                    'type': 'إيداع خزنة إضافي',
                    'title': (tx.category or '') or 'إيداع',
                    'customer': '—',
                    'amount': round(eff, 2),
                    'method': 'كاش' if is_cash else 'فيزا',
                    'employee': (tx.created_by_username or '') or '',
                    'notes': (tx.notes or '')[:100],
                })
        elif tx_type == 'expense':
            if is_cash:
                treas_exp_cash += eff
            else:
                treas_exp_bank += eff
            if eff > 0.001:
                treasury_expense_lines.append({
                    'date': (tx.transaction_date or '')[:10],
                    'type': 'مصروف خزنة',
                    'title': (tx.category or '') or 'مصروف',
                    'customer': '—',
                    'amount': round(eff, 2),
                    'method': 'كاش' if is_cash else 'فيزا',
                    'employee': (tx.created_by_username or '') or '',
                    'notes': (tx.notes or '')[:100],
                })

    linked_expense_rows = [
        tx for tx in treasury_rows
        if _is_request_service_expense_treasury_tx(tx)
    ]
    used_linked_ids = set()
    order_exp_total = 0.0
    order_exp_lines = []
    for exp in order_expenses:
        amt = _safe_float(exp.amount)
        mk, rid = exp.module_key, str(exp.request_id)
        keys = set(_finance_payment_module_keys(mk))
        match = None
        for tx in linked_expense_rows:
            if tx.id in used_linked_ids:
                continue
            tx_mk, tx_rid = _expense_tx_request(tx.notes or '')
            if str(tx_rid or '') != rid:
                continue
            if tx_mk and MODULE_KEY_ALIASES.get(tx_mk, tx_mk) not in keys and tx_mk not in keys:
                continue
            if abs(_safe_float(tx.amount) - amt) <= 0.02:
                match = tx
                break
        method_label = '—'
        if match is not None:
            used_linked_ids.add(match.id)
            code = accounts.code_of(match.payment_method)
            method_label = account_names.get(code, code) if code else ('كاش' if _treasury_payment_is_cash(match.payment_method) else 'فيزا')
        else:
            noted = _payment_method_from_expense_notes(exp.notes)
            if noted:
                method_label = account_names.get(noted, noted) if accounts.code_of(noted) else ('كاش' if noted == 'cash' else 'فيزا')
            order_exp_total += amt
        meta = idx_map.get((mk, rid)) or {}
        order_exp_lines.append({
            'date': (exp.expense_date or '')[:10],
            'type': 'مصروف طلب',
            'title': (exp.expense_item or meta.get('title') or '') or mk,
            'customer': (meta.get('customer_name') or '') or '',
            'amount': round(amt, 2),
            'method': method_label,
            'employee': (exp.created_by_username or '') or '',
            'notes': (exp.notes or '')[:100],
        })

    svc_cash = svc_bank = 0.0
    svc_total = 0.0
    withholding_total = 0.0
    wh_cash = wh_bank = 0.0
    service_lines = []
    withholding_lines = []

    svc_spent = _request_service_expense_spending_from_treasury(treasury_rows, idx_map)
    # السحب الفعلي داخل مصروفات الخزنة، لذلك الربح يخصم المتبقي غير المصروف فقط.

    seen_svc = set(svc_spent.keys())
    for mk, rid in request_keys_in_period:
        canon = MODULE_KEY_ALIASES.get(mk, mk)
        pair = (canon, str(rid))
        keys = set(_finance_payment_module_keys(mk))
        pays = []
        for key_mk, key_rid in list(pays_by_key.keys()):
            if key_rid == str(rid) and key_mk in keys:
                pays.extend(pays_by_key.get((key_mk, key_rid)) or [])
        if not pays:
            continue
        se = _cache_service_expenses(agg_cache, mk, rid)
        wh = 0.0
        meta = idx_map.get((mk, rid)) or idx_map.get((canon, rid)) or {}
        if meta.get('extra_payload'):
            wh = _daily_withholding_from_extra_payload(meta.get('extra_payload'))
        cash_p = sum(_safe_float(p.amount) for p in pays if _treasury_payment_is_cash(p.method))
        acc_p = {}
        for p in pays:
            code = accounts.code_of(p.method)
            if code:
                acc_p[code] = acc_p.get(code, 0.0) + _safe_float(p.amount)
        bank_p = sum(_safe_float(p.amount) for p in pays if not _treasury_payment_is_cash(p.method)) - sum(acc_p.values())
        total_p = cash_p + bank_p + sum(acc_p.values())
        if wh > 0.001:
            withholding_total += wh
            if total_p > 0.001:
                wh_cash += wh * (cash_p / total_p)
                wh_bank += wh * (bank_p / total_p)
            else:
                wh_cash += wh
            withholding_lines.append({
                'date': (pays[0].payment_date or '')[:10],
                'type': 'مستقطعات يومية',
                'title': (meta.get('title') or '') or mk,
                'customer': (meta.get('customer_name') or '') or '',
                'amount': round(wh, 2),
                'method': 'كاش' if cash_p >= bank_p else 'فيزا',
                'employee': (pays[0].created_by_username or '') or '',
                'notes': 'مُستبعدة من إيداع الخزنة — لا تُخصم من الربح مرة ثانية',
            })
        spent_bucket = svc_spent.get(pair) or {}
        spent_total = _safe_float(spent_bucket.get('cash', 0)) + _safe_float(spent_bucket.get('bank', 0))
        remainder = max(0.0, round(se - spent_total, 2))
        if remainder > 0.001 and acc_p and total_p > 0.001:
            # take the accounts' share out first; cash and bank split what is left
            for code, paid in acc_p.items():
                share = round(remainder * (paid / total_p), 2)
                account_svc[code] = account_svc.get(code, 0.0) + share
                service_lines.append({
                    'date': (pays[0].payment_date or '')[:10],
                    'type': 'مصاريف خدمة',
                    'title': (meta.get('title') or '') or mk,
                    'customer': (meta.get('customer_name') or '') or '',
                    'amount': share,
                    'method': account_names.get(code, code),
                    'employee': (pays[0].created_by_username or '') or '',
                    'notes': 'مصاريف خدمة (من تسجيل الطلب — غير مُصروفة بعد)',
                })
            remainder = round(remainder * ((cash_p + bank_p) / total_p), 2)
            total_p = cash_p + bank_p
        if remainder > 0.001:
            svc_total = round(svc_total + remainder, 2)
            if total_p > 0.001:
                r_cash = round(remainder * (cash_p / total_p), 2)
                r_bank = round(remainder * (bank_p / total_p), 2)
                svc_cash = round(svc_cash + r_cash, 2)
                svc_bank = round(svc_bank + r_bank, 2)
                if r_cash > 0.001:
                    service_lines.append({
                        'date': (pays[0].payment_date or '')[:10],
                        'type': 'مصاريف خدمة',
                        'title': (meta.get('title') or '') or mk,
                        'customer': (meta.get('customer_name') or '') or '',
                        'amount': r_cash,
                        'method': 'كاش',
                        'employee': (pays[0].created_by_username or '') or '',
                        'notes': 'مصاريف خدمة (من تسجيل الطلب — غير مُصروفة بعد)',
                    })
                if r_bank > 0.001:
                    service_lines.append({
                        'date': (pays[0].payment_date or '')[:10],
                        'type': 'مصاريف خدمة',
                        'title': (meta.get('title') or '') or mk,
                        'customer': (meta.get('customer_name') or '') or '',
                        'amount': r_bank,
                        'method': 'فيزا',
                        'employee': (pays[0].created_by_username or '') or '',
                        'notes': 'مصاريف خدمة (من تسجيل الطلب — غير مُصروفة بعد)',
                    })
            else:
                svc_cash = round(svc_cash + remainder, 2)
                service_lines.append({
                    'date': (pays[0].payment_date or '')[:10],
                    'type': 'مصاريف خدمة',
                    'title': (meta.get('title') or '') or mk,
                    'customer': (meta.get('customer_name') or '') or '',
                    'amount': remainder,
                    'method': 'كاش',
                    'employee': (pays[0].created_by_username or '') or '',
                    'notes': 'مصاريف خدمة (من تسجيل الطلب — غير مُصروفة بعد)',
                })
        seen_svc.add(pair)

    account_svc_total = round(sum(account_svc.values()), 2)
    svc_total = round(svc_cash + svc_bank + account_svc_total, 2)

    # الإيرادات = إيداعات الخزنة الفعلية (المستقطعات مُستبعدة مسبقاً من _treasury_effective_amount)
    gross_in_cash = round(treas_dep_cash, 2)
    gross_in_bank = round(treas_dep_bank, 2)
    account_dep_total = round(sum(account_dep.values()), 2)
    account_exp_total = round(sum(account_exp.values()), 2)
    gross_in_total = round(gross_in_cash + gross_in_bank + account_dep_total, 2)

    out_cash = round(treas_exp_cash + svc_cash, 2)
    out_bank = round(treas_exp_bank + svc_bank, 2)
    out_total = round(out_cash + out_bank + account_exp_total + order_exp_total, 2)

    net_cash = round(gross_in_cash - out_cash, 2)
    net_bank = round(gross_in_bank - out_bank, 2)
    net_total = round(net_cash + net_bank + account_dep_total - account_exp_total - account_svc_total - order_exp_total, 2)

    treas_exp_total = round(treas_exp_cash + treas_exp_bank + account_exp_total, 2)

    calc_steps = [
        {'label': '(+) إيداعات الخزنة — كاش', 'cash': gross_in_cash, 'bank': 0.0, 'total': gross_in_cash},
        {'label': '(+) إيداعات الخزنة — فيزا', 'cash': 0.0, 'bank': gross_in_bank, 'total': gross_in_bank},
        {'label': '(=) إجمالي الإيرادات (صافي الخزنة)', 'cash': gross_in_cash, 'bank': gross_in_bank, 'total': gross_in_total, 'bold': True},
        {'label': '(−) مصروفات الخزنة — كاش', 'cash': round(-treas_exp_cash, 2), 'bank': 0.0, 'total': round(-treas_exp_cash, 2)},
        {'label': '(−) مصروفات الخزنة — فيزا', 'cash': 0.0, 'bank': round(-treas_exp_bank, 2), 'total': round(-treas_exp_bank, 2)},
        {'label': '(−) مصاريف الخدمات', 'cash': round(-svc_cash, 2), 'bank': round(-svc_bank, 2), 'total': round(-svc_total, 2)},
        {'label': '(=) صافي الربح الفعلي', 'cash': net_cash, 'bank': net_bank, 'total': net_total, 'bold': True},
    ]
    if order_exp_total > 0.001:
        calc_steps.insert(-1, {
            'label': '(−) مصروفات طلبات يدوية',
            'cash': round(-order_exp_total, 2),
            'bank': 0.0,
            'total': round(-order_exp_total, 2),
        })

    for sums, sign, label in ((account_dep, 1, '(+) إيداعات الخزنة'), (account_exp, -1, '(−) مصروفات الخزنة')):
        at = 2 if sign > 0 else next(i for i, s in enumerate(calc_steps) if s['label'] == '(−) مصاريف الخدمات')
        calc_steps[at:at] = [
            {'label': f'{label} — {account_names[c]}', 'cash': 0.0, 'bank': 0.0, 'total': round(sign * x, 2)}
            for c, x in sorted(sums.items())
        ]

    profit_formula = (
        f'صافي الربح = إيداعات الخزنة ({gross_in_total}) '
        f'− مصروفات الخزنة ({treas_exp_total}) '
        f'− مصاريف الخدمات ({round(svc_total, 2)})'
    )
    if order_exp_total > 0.001:
        profit_formula += f' − مصروفات طلبات يدوية ({round(order_exp_total, 2)})'
    profit_formula += f' = {net_total}'
    profit_formula_note = (
        'إيداعات الخزنة = المبلغ الفعلي الذي دخل الخزنة (بعد خصم المستقطعات اليومية). '
        'مصاريف الخدمة = تكلفة الخدمة وليست مخصومة مسبقاً من الإيرادات. '
        'المستقطعات لا تُخصم مرة ثانية في الربح.'
    )

    return {
        'date_from': date_from,
        'date_to': date_to,
        'branch': branch or '',
        'totals': {
            'payments_cash': round(pay_cash, 2),
            'payments_bank': round(pay_bank, 2),
            'payments_total': round(pay_cash + pay_bank + sum(account_pay.values()), 2),
            'extra_treasury_cash': round(extra_treas_cash, 2),
            'extra_treasury_bank': round(extra_treas_bank, 2),
            'treasury_deposits_cash': round(treas_dep_cash, 2),
            'treasury_deposits_bank': round(treas_dep_bank, 2),
            'treasury_deposits_total': gross_in_total,
            'gross_in_cash': gross_in_cash,
            'gross_in_bank': gross_in_bank,
            'gross_in_total': gross_in_total,
            'treasury_expenses_cash': round(treas_exp_cash, 2),
            'treasury_expenses_bank': round(treas_exp_bank, 2),
            'treasury_expenses_total': treas_exp_total,
            'order_expenses_total': round(order_exp_total, 2),
            'service_expenses_total': round(svc_total, 2),
            'service_expenses_cash': round(svc_cash, 2),
            'service_expenses_bank': round(svc_bank, 2),
            'daily_withholding_total': round(withholding_total, 2),
            'daily_withholding_cash': round(wh_cash, 2),
            'daily_withholding_bank': round(wh_bank, 2),
            'net_profit_cash': net_cash,
            'net_profit_bank': net_bank,
            'net_profit_total': net_total,
            **({'accounts': {c: {'name': n, 'deposits': round(account_dep.get(c, 0.0), 2),
                                 'expenses': round(account_exp.get(c, 0.0), 2),
                                 'service': round(account_svc.get(c, 0.0), 2)}
                             for c, n in account_names.items()}} if account_names else {}),
        },
        'calculation_steps': calc_steps,
        'profit_formula': profit_formula,
        'profit_formula_note': profit_formula_note,
        'payments': pay_lines,
        'extra_treasury_deposits': treasury_deposit_lines,
        'treasury_expenses': treasury_expense_lines,
        'order_expenses': order_exp_lines,
        'service_expenses': service_lines,
        'daily_withholding': withholding_lines,
    }


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def finance_profit_report(request):
    """تقرير أرباح مفصّل للفترة مع تقسيم كاش/فيزا."""
    today = timezone.now().strftime('%Y-%m-%d')
    date_from = (request.query_params.get('date_from', '') or '')[:10] or today
    date_to = (request.query_params.get('date_to', '') or '')[:10] or today
    branch = (request.query_params.get('branch', '') or '').strip() or None
    return Response(_compute_finance_profit_report(date_from, date_to, branch))


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def finance_employee_closing_report(request):
    """تقفيل موظفين: سدادات ومصروفات الطلبات المالية حسب المستخدم والفترة."""
    from collections import defaultdict

    today = timezone.now().strftime('%Y-%m-%d')
    date_from = (request.query_params.get('date_from', '') or '')[:10] or today
    date_to = (request.query_params.get('date_to', '') or '')[:10] or today
    if date_to < date_from:
        date_from, date_to = date_to, date_from
    branch = (request.query_params.get('branch', '') or '').strip() or None
    username_filter = (request.query_params.get('username', '') or '').strip() or None
    lite = (request.query_params.get('lite', '') or '').strip().lower() in ('1', 'true', 'yes')

    def branch_qs(qs):
        if not branch:
            return qs
        return qs.filter(Q(branch=branch) | Q(branch__isnull=True) | Q(branch=''))

    pay_qs = branch_qs(
        FinancePaymentTransaction.objects.filter(
            payment_date__gte=date_from,
            payment_date__lte=date_to,
        ).exclude(status=FINANCE_STATUS_CANCELLED)
    )
    exp_qs = branch_qs(
        FinanceExpenseTransaction.objects.filter(
            expense_date__gte=date_from,
            expense_date__lte=date_to,
        ).exclude(status=FINANCE_STATUS_CANCELLED)
    )

    payments = list(
        pay_qs.values(
            'id', 'module_key', 'request_id', 'amount', 'payment_date', 'method', 'notes',
            'created_by_username', 'branch',
        )
    )
    expenses = list(
        exp_qs.values(
            'id', 'module_key', 'request_id', 'amount', 'expense_item', 'expense_date', 'notes',
            'created_by_username', 'branch',
        )
    )

    idx = {}
    for i in FinanceRequestIndex.objects.all().values('module_key', 'request_id', 'title', 'customer_name', 'extra_payload', 'receipt_number'):
        idx[(i['module_key'], i['request_id'])] = i

    def enrich_pay(rows):
        out = []
        for r in rows:
            meta = idx.get((r['module_key'], r['request_id'])) or {}
            out.append({
                **r,
                'request_title': (meta.get('title') or '') or '',
                'customer_name': (meta.get('customer_name') or '') or '',
                'receipt_number': (meta.get('receipt_number') or '') or '',
                'amount': _safe_float(r.get('amount')),
            })
        return out

    def enrich_exp(rows):
        out = []
        for r in rows:
            meta = idx.get((r['module_key'], r['request_id'])) or {}
            out.append({
                **r,
                'request_title': (meta.get('title') or '') or '',
                'customer_name': (meta.get('customer_name') or '') or '',
                'amount': _safe_float(r.get('amount')),
            })
        return out

    payments_e = enrich_pay(payments)
    expenses_e = enrich_exp(expenses)

    treasury_qs = branch_qs(
        TreasuryTransaction.objects.filter(
            transaction_date__gte=date_from,
            transaction_date__lte=date_to,
            transaction_type__in=['deposit', 'expense'],
        )
    )
    treasury_standalone = [
        _treasury_row_to_closing_dict(r)
        for r in treasury_qs
        if _is_standalone_treasury_closing_tx(r)
    ]

    pay_keys = {(p['module_key'], p['request_id']) for p in payments_e}
    service_map = {}
    if not lite:
        agg_cache = _build_finance_agg_cache(branch)
        for mk, rid in pay_keys:
            service_map[(mk, rid)] = (
                _cache_service_expenses(agg_cache, mk, rid)
                if _cache_is_approved(agg_cache, mk, rid)
                else 0.0
            )

    def norm_user(u):
        s = (u or '').strip()
        return s if s else '— بدون اسم مستخدم —'

    by_pay = defaultdict(float)
    by_pay_cash = defaultdict(float)
    by_pay_bank = defaultdict(float)
    by_treasury_dep = defaultdict(float)
    by_treasury_dep_cash = defaultdict(float)
    by_treasury_dep_bank = defaultdict(float)
    by_treasury_exp = defaultdict(float)
    by_treasury_exp_cash = defaultdict(float)
    by_treasury_exp_bank = defaultdict(float)
    by_exp = defaultdict(float)
    by_req = defaultdict(set)
    by_account = defaultdict(lambda: defaultdict(float))  # user -> account -> deposits
    account_labels = accounts.names({
        t.get('payment_method') for t in treasury_standalone if accounts.is_account_code(t.get('payment_method'))
    } | {p.get('method') for p in payments_e if accounts.is_account_code(p.get('method'))})

    def account_fields(sums):
        # keyed by name for the screen; absent when there is nothing, so old payloads are unchanged
        found = {account_labels[c]: round(x, 2) for c, x in sums.items() if c in account_labels}
        return {'accounts': found} if found else {}

    def payment_bucket(method):
        m = (method or '').strip().lower()
        if accounts.is_account_code(m):
            return m
        if (not m) or 'cash' in m or 'كاش' in m or 'نقد' in m:
            return 'cash'
        return 'bank'
    for p in payments_e:
        u = norm_user(p.get('created_by_username'))
        amt = float(p['amount'] or 0)
        by_pay[u] += amt
        if payment_bucket(p.get('method')) in account_labels:
            by_account[u][p.get('method')] += amt
        elif payment_bucket(p.get('method')) == 'bank':
            by_pay_bank[u] += amt
        else:
            by_pay_cash[u] += amt
        by_req[u].add((p['module_key'], p['request_id']))
    for t in treasury_standalone:
        u = norm_user(t.get('created_by_username'))
        amt = float(t.get('amount') or 0)
        bucket = _treasury_payment_bucket(t.get('payment_method'))
        if t.get('transaction_type') == 'deposit':
            by_treasury_dep[u] += amt
            if bucket in account_labels:
                by_account[u][bucket] += amt
            elif bucket == 'bank':
                by_treasury_dep_bank[u] += amt
            else:
                by_treasury_dep_cash[u] += amt
        elif t.get('transaction_type') == 'expense':
            by_treasury_exp[u] += amt
            if bucket in account_labels:
                pass  # inside treasury_expenses_total, outside cash and bank
            elif bucket == 'bank':
                by_treasury_exp_bank[u] += amt
            else:
                by_treasury_exp_cash[u] += amt
    for e in expenses_e:
        u = norm_user(e.get('created_by_username'))
        by_exp[u] += float(e['amount'] or 0)

    by_svc = defaultdict(float)
    for u, keys in by_req.items():
        for key in keys:
            by_svc[u] += float(service_map.get(key, 0) or 0)
        by_svc[u] = round(float(by_svc[u]), 2)

    all_users = set(by_pay.keys()) | set(by_exp.keys()) | set(by_req.keys()) | set(by_treasury_dep.keys()) | set(by_treasury_exp.keys())
    try:
        for un in User.objects.filter(is_active=True).values_list('username', flat=True):
            if un:
                all_users.add(str(un).strip())
    except Exception:
        pass

    account_names = sorted(all_users, key=lambda x: x)

    by_employee = []
    for u in sorted(all_users, key=lambda x: x):
        pt_fin = round(float(by_pay[u]), 2)
        pt_tdep = round(float(by_treasury_dep[u]), 2)
        pt = round(pt_fin + pt_tdep, 2)
        pt_cash = round(float(by_pay_cash[u]) + float(by_treasury_dep_cash[u]), 2)
        pt_bank = round(float(by_pay_bank[u]) + float(by_treasury_dep_bank[u]), 2)
        et = round(float(by_svc.get(u, 0)), 2)
        texp = round(float(by_treasury_exp[u]), 2)
        by_employee.append({
            'username': u,
            'distinct_requests_count': len(by_req[u]),
            'payments_total': pt,
            'payments_finance_total': pt_fin,
            'treasury_deposits_total': pt_tdep,
            'payments_cash_total': pt_cash,
            'payments_bank_total': pt_bank,
            'expenses_total': et,
            'treasury_expenses_total': texp,
            'net_handover': round(pt - et - texp, 2),
            **account_fields(by_account.get(u, {})),
        })

    total_pay_fin = round(sum(by_pay.values()), 2)
    total_tdep = round(sum(by_treasury_dep.values()), 2)
    total_pay = round(total_pay_fin + total_tdep, 2)
    total_pay_cash = round(sum(by_pay_cash.values()) + sum(by_treasury_dep_cash.values()), 2)
    total_pay_bank = round(sum(by_pay_bank.values()) + sum(by_treasury_dep_bank.values()), 2)
    total_exp = round(sum(float(service_map.get(k, 0) or 0) for k in pay_keys), 2)
    total_treasury_exp = round(sum(by_treasury_exp.values()), 2)

    selected = None
    if username_filter:
        uf = norm_user(username_filter)
        sel_p = [x for x in payments_e if norm_user(x.get('created_by_username')) == uf]
        sel_e = [x for x in expenses_e if norm_user(x.get('created_by_username')) == uf]
        sel_tdep = [x for x in treasury_standalone if norm_user(x.get('created_by_username')) == uf and x.get('transaction_type') == 'deposit']
        sel_texp = [x for x in treasury_standalone if norm_user(x.get('created_by_username')) == uf and x.get('transaction_type') == 'expense']
        req_set = {(x['module_key'], x['request_id']) for x in sel_p}
        pt_fin = round(sum(float(x['amount'] or 0) for x in sel_p), 2)
        pt_tdep = round(sum(float(x['amount'] or 0) for x in sel_tdep), 2)
        pt = round(pt_fin + pt_tdep, 2)
        pt_cash = round(
            sum(float(x['amount'] or 0) for x in sel_p if payment_bucket(x.get('method')) == 'cash')
            + sum(float(x['amount'] or 0) for x in sel_tdep if _treasury_payment_bucket(x.get('payment_method')) == 'cash'),
            2,
        )
        pt_bank = round(
            sum(float(x['amount'] or 0) for x in sel_p if payment_bucket(x.get('method')) == 'bank')
            + sum(float(x['amount'] or 0) for x in sel_tdep if _treasury_payment_bucket(x.get('payment_method')) == 'bank'),
            2,
        )
        svc_rows = []
        svc_sum = 0.0
        for mk, rid in sorted(req_set, key=lambda t: (t[0] or '', t[1] or '')):
            v = float(service_map.get((mk, rid), 0) or 0)
            svc_sum += v
            meta = idx.get((mk, rid)) or {}
            svc_rows.append({
                'module_key': mk,
                'request_id': rid,
                'request_title': (meta.get('title') or '') or '',
                'customer_name': (meta.get('customer_name') or '') or '',
                'service_expenses': round(v, 2),
            })
        et = round(svc_sum, 2)
        texp = round(sum(float(x['amount'] or 0) for x in sel_texp), 2)
        finance_logged = round(sum(float(x['amount'] or 0) for x in sel_e), 2)
        selected = {
            'username': username_filter,
            'payments': sel_p,
            'treasury_deposits': sel_tdep,
            'treasury_expenses': sel_texp,
            'expenses': sel_e,
            'service_expense_breakdown': svc_rows,
            'distinct_requests_count': len(req_set),
            'payments_total': pt,
            'payments_finance_total': pt_fin,
            'treasury_deposits_total': pt_tdep,
            'payments_cash_total': pt_cash,
            'payments_bank_total': pt_bank,
            'expenses_total': et,
            'treasury_expenses_total': texp,
            'finance_expenses_logged_total': finance_logged,
            'net_handover': round(pt - et - texp, 2),
            **account_fields(by_account.get(uf, {})),
        }

    account_totals = defaultdict(float)
    for sums in by_account.values():
        for c, x in sums.items():
            account_totals[c] += x

    return Response({
        'date_from': date_from,
        'date_to': date_to,
        'branch': branch or '',
        'account_names': account_names,
        **({'money_accounts': account_labels} if account_labels else {}),
        'by_employee': by_employee,
        'payments': payments_e,
        'expenses': expenses_e,
        'treasury_transactions': treasury_standalone,
        'totals': {
            'payments_total': total_pay,
            'payments_finance_total': total_pay_fin,
            'treasury_deposits_total': total_tdep,
            'payments_cash_total': total_pay_cash,
            'payments_bank_total': total_pay_bank,
            'expenses_total': total_exp,
            'treasury_expenses_total': total_treasury_exp,
            'net_profit': round(total_pay - total_exp - total_treasury_exp, 2),
            **account_fields(account_totals),
        },
        'selected': selected,
    })


def _read_monthly_targets_setting():
    try:
        s = SystemSetting.objects.filter(key='monthly_targets').first()
        raw = (s.value or '').strip() if s else ''
        if not raw:
            return {}
        obj = json.loads(raw)
        return obj if isinstance(obj, dict) else {}
    except Exception:
        return {}


def _parse_targets_period_dates(targets_raw):
    if not isinstance(targets_raw, dict):
        return None, None
    s = (targets_raw.get('period_start') or '').strip()[:10]
    e = (targets_raw.get('period_end') or '').strip()[:10]
    if len(s) != 10 or len(e) != 10:
        return None, None
    try:
        d0 = datetime.strptime(s, '%Y-%m-%d').date()
        d1 = datetime.strptime(e, '%Y-%m-%d').date()
    except ValueError:
        return None, None
    if d1 < d0:
        d0, d1 = d1, d0
    return d0, d1


def _target_group_module_keys():
    return {
        'licenses_legal': ['pharmacy_licenses', 'legal_consultation'],
        'orders': ['marketing_order'],
        'offers': [
            'pharmacy_marketing_sale',
            'preliminary_inspection_sale',
            'licensed_warehouse_marketing',
            'place_warehouse_marketing',
            'clinic_medical_center_marketing',
        ],
        'efficiency': ['marketing_order'],  # تُحسب من طلبات التشطيبات داخل marketing_order
        'office_services': ['office_service'],
        'manager_registration': ['manager_registration_pharmacy'],
    }


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def monthly_targets_progress(request):
    month = (request.query_params.get('month', '') or '').strip()[:7]
    if not re.match(r'^\d{4}-\d{2}$', month):
        month = timezone.now().strftime('%Y-%m')

    targets_raw = _read_monthly_targets_setting()
    period_start, period_end = _parse_targets_period_dates(targets_raw)
    if period_start and period_end:
        date_from = period_start
        date_to = period_end
        calendar_month = ''
    else:
        date_from = datetime.strptime(f'{month}-01', '%Y-%m-%d').date()
        if date_from.month == 12:
            next_month = datetime(date_from.year + 1, 1, 1).date()
        else:
            next_month = datetime(date_from.year, date_from.month + 1, 1).date()
        date_to = next_month - timedelta(days=1)
        calendar_month = month

    branch = request.query_params.get('branch', '').strip() or None
    groups = _target_group_module_keys()
    result = {}

    idx_qs = FinanceRequestIndex.objects.all()
    pay_qs = FinancePaymentTransaction.objects.all()
    if branch:
        idx_qs = idx_qs.filter(Q(branch=branch) | Q(branch__isnull=True) | Q(branch=''))
        pay_qs = pay_qs.filter(Q(branch=branch) | Q(branch__isnull=True) | Q(branch=''))

    for key, module_keys in groups.items():
        t = targets_raw.get(key) if isinstance(targets_raw.get(key), dict) else {}
        enabled = bool(t.get('enabled', False))
        target_amount = max(0.0, round(_safe_float(t.get('target_amount', 0), 0), 2))
        target_count = max(0, int(_safe_float(t.get('target_count', 0), 0)))

        reqs = idx_qs.filter(module_key__in=module_keys, created_at__date__gte=date_from, created_at__date__lte=date_to)
        pays = pay_qs.filter(
            module_key__in=module_keys,
            payment_date__gte=date_from.isoformat(),
            payment_date__lte=date_to.isoformat()
        )

        # رفع كفاءة: نعتمد على «تشطيبات» داخل marketing_order.
        if key == 'efficiency':
            reqs = reqs.filter(title__icontains='تشطيبات')
            allowed_ids = set(reqs.values_list('request_id', flat=True))
            pays = pays.filter(request_id__in=allowed_ids)

        done_count = reqs.count()
        done_amount = round(_safe_float(pays.aggregate(v=Sum('amount'))['v'] or 0), 2)

        rem_count = max(0, target_count - done_count)
        rem_amount = max(0.0, round(target_amount - done_amount, 2))
        pct_count = 100.0 if target_count <= 0 else min(100.0, round((done_count / target_count) * 100.0, 2))
        pct_amount = 100.0 if target_amount <= 0 else min(100.0, round((done_amount / target_amount) * 100.0, 2))

        result[key] = {
            'enabled': enabled,
            'target_count': target_count,
            'target_amount': target_amount,
            'done_count': done_count,
            'done_amount': done_amount,
            'remaining_count': rem_count,
            'remaining_amount': rem_amount,
            'percent_count': pct_count,
            'percent_amount': pct_amount,
        }

    return Response({
        'month': calendar_month,
        'period_start': date_from.isoformat(),
        'period_end': date_to.isoformat(),
        'targets': result,
    })


@api_view(['DELETE', 'PATCH'])
@permission_classes([IsAuthenticated])
def finance_payment_detail(request, pk):
    pay = FinancePaymentTransaction.objects.filter(id=pk).first()
    if not pay:
        return Response({'success': False, 'error': 'السداد غير موجود'}, status=status.HTTP_404_NOT_FOUND)
    if request.method == 'DELETE':
        _delete_finance_payment_row(pay, request.user)
        return Response({'success': True})
    data = dict(request.data)
    old_amount = _safe_float(pay.amount)
    new_amount = _safe_float(data.get('amount'), old_amount)
    if new_amount <= 0:
        return Response({'success': False, 'error': 'المبلغ يجب أن يكون أكبر من صفر'}, status=status.HTTP_400_BAD_REQUEST)
    pm_raw = (data.get('payment_method') or data.get('method') or pay.method or 'cash').strip().lower()
    pm = 'bank' if pm_raw in ('bank', 'فيزا', 'visa') else 'cash'
    if accounts.is_account_code(pm_raw):
        if pm_raw != (pay.method or '') and pm_raw not in accounts.active_codes():
            return Response({'success': False, 'error': 'الحساب غير موجود'}, status=status.HTTP_400_BAD_REQUEST)
        pm = pm_raw
    pay.amount = new_amount
    pay.payment_date = (data.get('payment_date') or pay.payment_date or '')[:10]
    pay.method = accounts.code_of(pm) or ('فيزا' if pm == 'bank' else 'كاش')
    pay.notes = data.get('notes', pay.notes) or ''
    pay.save()
    _sync_linked_treasury_deposits_for_payment(pay, pm)
    idx = FinanceRequestIndex.objects.filter(module_key=pay.module_key, request_id=pay.request_id).first()
    if idx:
        diff = new_amount - old_amount
        new_paid = max(0, _safe_float(idx.paid_amount) + diff)
        idx.paid_amount = new_paid
        idx.remaining_amount = max(0, _safe_float(idx.price) - new_paid)
        idx.status = 'paid' if idx.remaining_amount <= 0 else ('partial' if new_paid > 0 else 'unpaid')
        idx.updated_at = timezone.now()
        idx.save()
        _update_source_paid_amount(pay.module_key, pay.request_id, new_paid)
    branch = getattr(pay, 'branch', None) or ''
    treasury_balance = _treasury_current_balance(branch)
    diff = new_amount - old_amount
    if idx and abs(diff) > 0.001:
        TreasuryTransaction.objects.create(
            id=str(uuid.uuid4()),
            transaction_type='deposit' if diff > 0 else 'expense',
            amount=abs(diff),
            payment_method=pm,
            category=f"{'تصحيح سداد' if diff > 0 else 'إلغاء جزء من سداد'} - {idx.title or ''}"[:255],
            notes=f"تعديل سداد طلب {pay.module_key}/{pay.request_id}",
            transaction_date=(pay.payment_date or '')[:10] or timezone.now().date().isoformat(),
            balance_after=round(treasury_balance + diff, 2),
            branch=branch,
            created_by_user_id=getattr(request.user, 'id', None),
            created_by_username=getattr(request.user, 'username', None),
            created_at=timezone.now(),
            updated_at=timezone.now(),
        )
    return Response({'success': True})


@api_view(['DELETE', 'PATCH'])
@permission_classes([IsAuthenticated])
def finance_expense_detail(request, pk):
    exp = FinanceExpenseTransaction.objects.filter(id=pk).first()
    if not exp:
        return Response({'success': False, 'error': 'المصروف غير موجود'}, status=status.HTTP_404_NOT_FOUND)
    if request.method == 'DELETE':
        linked_tx = _find_treasury_expense_for_finance_expense(exp)
        if linked_tx:
            linked_tx.delete()
        exp.delete()
        return Response({'success': True})
    data = dict(request.data)
    if 'amount' in data:
        amt = _safe_float(data['amount'], 0)
        if amt <= 0:
            return Response({'success': False, 'error': 'المبلغ يجب أن يكون أكبر من صفر'}, status=status.HTTP_400_BAD_REQUEST)
        exp.amount = amt
    if 'expense_item' in data:
        exp.expense_item = (data['expense_item'] or '').strip() or exp.expense_item
    if 'expense_date' in data:
        exp.expense_date = (data['expense_date'] or '')[:10]
    if 'notes' in data:
        exp.notes = data.get('notes', '')
    exp.save()
    return Response({'success': True})


@api_view(['DELETE', 'PATCH'])
@permission_classes([IsAuthenticated])
def treasury_transaction_detail(request, pk):
    tx = TreasuryTransaction.objects.filter(id=pk).first()
    if not tx:
        return Response({'success': False, 'error': 'الحركة غير موجودة'}, status=status.HTTP_404_NOT_FOUND)
    if request.method == 'DELETE':
        purge_scope = (
            (request.query_params.get('purge_scope') or '')
            or (getattr(request, 'data', None) or {}).get('purge_scope')
            or 'auto'
        )
        _cascade_delete_treasury_transaction(tx, request.user, purge_scope=purge_scope)
        return Response({'success': True})
    data = dict(request.data)
    amount = _safe_float(data.get('amount'), _safe_float(tx.amount))
    if amount <= 0:
        return Response({'success': False, 'error': 'المبلغ يجب أن يكون أكبر من صفر'}, status=status.HTTP_400_BAD_REQUEST)
    tx_type = (data.get('transaction_type') or tx.transaction_type or 'deposit').strip()
    if tx_type not in ('deposit', 'expense', 'transfer'):
        tx_type = tx.transaction_type
    tx.amount = amount
    tx.transaction_type = tx_type
    tx.section = (data.get('section') or tx.section or '')[:100]
    tx.category = (data.get('category') or tx.category or '')[:255]
    tx.notes = data.get('notes', tx.notes) or ''
    tx.transaction_date = (data.get('transaction_date') or tx.transaction_date or '')[:10]
    if 'payment_method' in data:
        pm_in = (data.get('payment_method') or 'cash').strip().lower()
        if tx_type == 'transfer':
            pm_norm = _normalize_treasury_transfer_payment_method(pm_in)
            if not pm_norm:
                return Response({'success': False, 'error': 'اتجاه النقل غير صالح'}, status=status.HTTP_400_BAD_REQUEST)
            tx.payment_method = pm_norm
        elif accounts.is_account_code(pm_in):
            if pm_in != tx.payment_method and pm_in not in accounts.active_codes():
                return Response({'success': False, 'error': 'الحساب غير موجود'}, status=status.HTTP_400_BAD_REQUEST)
            tx.payment_method = pm_in
        else:
            tx.payment_method = 'bank' if pm_in == 'bank' else 'cash'
    tx.updated_at = timezone.now()
    tx.save()
    if 'payment_method' in data and tx.transaction_type == 'deposit':
        _sync_finance_payment_method_for_treasury_deposit(tx, tx.payment_method)
    return Response({'success': True})
