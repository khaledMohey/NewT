"""
المخزن المكتبي: أصناف، إدخال بكميات وتكلفة الوحدة، وخصم FIFO عند بيع الخدمة المكتبية.
"""
import logging
import re
import uuid
from decimal import Decimal, InvalidOperation

from django.db import connection, transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from . import accounts
from .models import (
    FinanceRequestIndex,
    OfficeServiceType,
    OfficeWarehouseIssue,
    OfficeWarehouseItem,
    OfficeWarehouseLot,
    OfficeWarehouseMovement,
    PendingTreasuryRequest,
)

logger = logging.getLogger(__name__)

_TABLES_READY = False


def _dec(value, default='0'):
    try:
        if value is None or value == '':
            return Decimal(default)
        return Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError):
        return Decimal(default)


def _qty(value):
    return _dec(value).quantize(Decimal('0.0001'))


def _money(value):
    return _dec(value).quantize(Decimal('0.0001'))


def _num(value):
    n = _dec(value)
    if n == n.to_integral_value():
        return int(n)
    return float(n)


def _ensure_sale_price_column():
    with connection.cursor() as cursor:
        cursor.execute(
            """
            SELECT 1
            FROM information_schema.columns
            WHERE table_name = 'office_warehouse_items' AND column_name = 'sale_price'
            """
        )
        if cursor.fetchone():
            return
        cursor.execute(
            "ALTER TABLE office_warehouse_items ADD COLUMN sale_price NUMERIC(18, 4) NOT NULL DEFAULT 0"
        )


def ensure_office_warehouse_tables():
    global _TABLES_READY
    if _TABLES_READY:
        _ensure_sale_price_column()
        return
    statements = [
        """
        CREATE TABLE IF NOT EXISTS office_warehouse_items (
            id VARCHAR(36) PRIMARY KEY,
            name VARCHAR(255) NOT NULL UNIQUE,
            sale_price NUMERIC(18, 4) NOT NULL DEFAULT 0,
            created_at TIMESTAMP NULL,
            created_by_username VARCHAR(255) NULL
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS office_warehouse_lots (
            id VARCHAR(36) PRIMARY KEY,
            item_id VARCHAR(36) NOT NULL,
            qty_in NUMERIC(18, 4) NOT NULL DEFAULT 0,
            qty_remaining NUMERIC(18, 4) NOT NULL DEFAULT 0,
            unit_cost NUMERIC(18, 4) NOT NULL DEFAULT 0,
            received_at VARCHAR(20) NULL,
            notes TEXT NULL,
            created_by_user_id VARCHAR(36) NULL,
            created_by_username VARCHAR(255) NULL,
            created_at TIMESTAMP NULL
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS office_warehouse_issues (
            id VARCHAR(36) PRIMARY KEY,
            request_id VARCHAR(36) NOT NULL,
            item_id VARCHAR(36) NOT NULL,
            lot_id VARCHAR(36) NOT NULL,
            qty NUMERIC(18, 4) NOT NULL DEFAULT 0,
            unit_cost NUMERIC(18, 4) NOT NULL DEFAULT 0,
            created_at TIMESTAMP NULL
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS office_warehouse_movements (
            id VARCHAR(36) PRIMARY KEY,
            item_id VARCHAR(36) NULL,
            movement_type VARCHAR(12) NOT NULL,
            qty NUMERIC(18, 4) NOT NULL DEFAULT 0,
            unit_cost NUMERIC(18, 4) NOT NULL DEFAULT 0,
            total_cost NUMERIC(18, 4) NOT NULL DEFAULT 0,
            request_id VARCHAR(36) NULL,
            notes TEXT NULL,
            created_by_username VARCHAR(255) NULL,
            created_at TIMESTAMP NULL
        )
        """,
        "CREATE INDEX IF NOT EXISTS office_warehouse_lots_item_idx ON office_warehouse_lots (item_id)",
        "CREATE INDEX IF NOT EXISTS office_warehouse_issues_request_idx ON office_warehouse_issues (request_id)",
        "CREATE INDEX IF NOT EXISTS office_warehouse_movements_created_idx ON office_warehouse_movements (created_at)",
    ]
    with connection.cursor() as cursor:
        for sql in statements:
            cursor.execute(sql)
    _ensure_sale_price_column()
    _TABLES_READY = True


def _service_name_from_title(title):
    text = (title or '').strip()
    match = re.match(r'^(.*)\s+\(([^)]+)\)\s*$', text)
    if match and match.group(1).strip():
        return match.group(1).strip()
    return text


def _extra_obj(extra_payload):
    if not extra_payload:
        return {}
    if isinstance(extra_payload, dict):
        return extra_payload
    try:
        import json
        obj = json.loads(extra_payload) if isinstance(extra_payload, str) else {}
        return obj if isinstance(obj, dict) else {}
    except Exception:
        return {}


def _desired_sale(title, extra_payload):
    extra = _extra_obj(extra_payload)
    name = (extra.get('service_name') or '').strip() or _service_name_from_title(title)
    try:
        count = int(extra.get('service_count') or 1)
    except (TypeError, ValueError):
        count = 1
    if count < 1:
        count = 1
    return name, Decimal(count)


def _item_by_name(name):
    key = (name or '').strip()
    if not key:
        return None
    return OfficeWarehouseItem.objects.filter(name=key).first()


def _movement(item_id, movement_type, qty, unit_cost, request_id, notes, username):
    OfficeWarehouseMovement.objects.create(
        id=str(uuid.uuid4()),
        item_id=item_id,
        movement_type=movement_type,
        qty=qty,
        unit_cost=unit_cost,
        total_cost=(qty * unit_cost),
        request_id=request_id or None,
        notes=notes or '',
        created_by_username=username or None,
        created_at=timezone.now(),
    )


def _issued_for_request(request_id):
    rows = list(OfficeWarehouseIssue.objects.filter(request_id=request_id))
    if not rows:
        return None, Decimal('0')
    item_ids = {row.item_id for row in rows}
    qty = sum((_qty(row.qty) for row in rows), Decimal('0'))
    if len(item_ids) != 1:
        return '__mixed__', qty
    return next(iter(item_ids)), qty


def _available_qty(item_id):
    total = Decimal('0')
    for lot in OfficeWarehouseLot.objects.filter(item_id=item_id, qty_remaining__gt=0):
        total += _qty(lot.qty_remaining)
    return total


def _restore_request(request_id, username=None):
    issues = list(OfficeWarehouseIssue.objects.select_for_update().filter(request_id=request_id))
    for issue in issues:
        lot = OfficeWarehouseLot.objects.select_for_update().filter(id=issue.lot_id).first()
        qty = _qty(issue.qty)
        if lot and qty > 0:
            lot.qty_remaining = _qty(lot.qty_remaining) + qty
            lot.save(update_fields=['qty_remaining'])
        _movement(
            issue.item_id,
            'return',
            qty,
            _money(issue.unit_cost),
            request_id,
            'إرجاع كمية طلب خدمة مكتبية',
            username,
        )
        issue.delete()


def _consume(item, qty_need, request_id, username=None):
    remaining = _qty(qty_need)
    lots = list(
        OfficeWarehouseLot.objects.select_for_update()
        .filter(item_id=item.id, qty_remaining__gt=0)
        .order_by('received_at', 'created_at', 'id')
    )
    available = sum((_qty(lot.qty_remaining) for lot in lots), Decimal('0'))
    if available < remaining:
        return f'الكمية غير كافية في المخزن للصنف «{item.name}». المتاح {_num(available)}'
    for lot in lots:
        if remaining <= 0:
            break
        have = _qty(lot.qty_remaining)
        if have <= 0:
            continue
        take = min(remaining, have)
        lot.qty_remaining = have - take
        lot.save(update_fields=['qty_remaining'])
        unit = _money(lot.unit_cost)
        OfficeWarehouseIssue.objects.create(
            id=str(uuid.uuid4()),
            request_id=request_id,
            item_id=item.id,
            lot_id=lot.id,
            qty=take,
            unit_cost=unit,
            created_at=timezone.now(),
        )
        _movement(item.id, 'out', take, unit, request_id, 'بيع خدمة مكتبية', username)
        remaining -= take
    return None


def sync_office_service_warehouse(request_id, title, extra_payload, username=None):
    """
    يطابق كمية طلب الخدمة مع المخزن.
    يرجع رسالة خطأ أو None عند النجاح.
    """
    rid = str(request_id or '').strip()
    if not rid:
        return None
    ensure_office_warehouse_tables()
    name, qty_need = _desired_sale(title, extra_payload)
    item = _item_by_name(name)
    with transaction.atomic():
        current_item_id, current_qty = _issued_for_request(rid)
        if item is None:
            if current_item_id:
                _restore_request(rid, username)
            return None
        if current_item_id == item.id and current_qty == qty_need:
            return None
        held_same = current_qty if current_item_id == item.id else Decimal('0')
        available = _available_qty(item.id) + held_same
        if available < qty_need:
            return f'الكمية غير كافية في المخزن للصنف «{item.name}». المتاح {_num(available)} والمطلوب {_num(qty_need)}'
        previous_item_id = current_item_id
        previous_qty = current_qty
        if current_item_id:
            _restore_request(rid, username)
        err = _consume(item, qty_need, rid, username)
        if err and previous_item_id and previous_item_id != '__mixed__':
            previous_item = OfficeWarehouseItem.objects.filter(id=previous_item_id).first()
            if previous_item and previous_qty > 0:
                _consume(previous_item, previous_qty, rid, username)
        return err


def restore_office_service_warehouse(request_id, username=None):
    rid = str(request_id or '').strip()
    if not rid:
        return
    ensure_office_warehouse_tables()
    with transaction.atomic():
        if OfficeWarehouseIssue.objects.filter(request_id=rid).exists():
            _restore_request(rid, username)


def _purchase_total(qty, unit_cost):
    return (_qty(qty) * _money(unit_cost)).quantize(Decimal('0.01'))


def _payment_method(value):
    raw = (value or 'cash').strip().lower()
    if accounts.is_account_code(raw):
        if raw not in accounts.active_codes():
            raise ValueError('الحساب غير موجود')
        return raw
    if raw in ('bank', 'انستاباى', 'انستاباي', 'visa', 'فيزا'):
        return 'bank'
    return 'cash'


def _create_lot(item, qty, unit_cost, received_at, notes, user_id, username):
    lot = OfficeWarehouseLot.objects.create(
        id=str(uuid.uuid4()),
        item_id=item.id,
        qty_in=qty,
        qty_remaining=qty,
        unit_cost=unit_cost,
        received_at=received_at or timezone.now().date().isoformat(),
        notes=notes,
        created_by_user_id=(user_id or '')[:36] or None,
        created_by_username=username or None,
        created_at=timezone.now(),
    )
    _movement(item.id, 'in', qty, unit_cost, None, notes or 'إدخال مخزن', username)
    return lot


def _create_purchase_expense(lot, item, qty, unit_cost, payment_method, branch, user_id, username):
    total = _purchase_total(qty, unit_cost)
    if total <= 0:
        return None
    PendingTreasuryRequest.objects.create(
        id=str(uuid.uuid4()),
        request_type='withdrawal',
        amount=total,
        category=f'شراء مخزن - {item.name}'[:255],
        payment_method=_payment_method(payment_method),
        notes=f'شراء { _num(qty) } × { _num(unit_cost) } = { _num(total) } | office_warehouse/{lot.id}',
        transaction_date=lot.received_at or timezone.now().date().isoformat(),
        from_page='المخزن',
        linked_module_key='office_warehouse',
        linked_request_id=lot.id,
        expense_item=f'شراء مخزن - {item.name}'[:255],
        expense_date=lot.received_at or timezone.now().date().isoformat(),
        branch=branch or None,
        created_by_user_id=(user_id or '')[:36] or None,
        created_by_username=username or None,
        created_at=timezone.now(),
    )
    return total


def reject_office_warehouse_purchase(lot_id, username=None):
    """إرجاع كمية إدخال المخزن إذا رُفض مصروف الشراء ولم يُبع منها شيء."""
    lot_id = str(lot_id or '').strip()
    if not lot_id:
        return None
    ensure_office_warehouse_tables()
    with transaction.atomic():
        lot = OfficeWarehouseLot.objects.select_for_update().filter(id=lot_id).first()
        if not lot:
            return None
        if _qty(lot.qty_remaining) != _qty(lot.qty_in):
            return 'لا يمكن رفض المصروف لأن جزء من هذه الكمية اتباع من المخزن'
        qty = _qty(lot.qty_in)
        unit = _money(lot.unit_cost)
        item_id = lot.item_id
        lot.delete()
        _movement(item_id, 'return', qty, unit, None, 'رفض مصروف شراء المخزن', username)
    return None


def _ensure_office_service_type(name):
    existing = OfficeServiceType.objects.filter(name=name).first()
    if existing:
        return existing
    code = ''
    try:
        from .views import _next_office_service_code
        code = _next_office_service_code()
    except Exception:
        code = ''
    try:
        return OfficeServiceType.objects.create(name=name, code=code or None, sort_order=9999)
    except Exception:
        return OfficeServiceType.objects.filter(name=name).first()


def _item_payload(item):
    lots = list(OfficeWarehouseLot.objects.filter(item_id=item.id).order_by('received_at', 'created_at', 'id'))
    remaining = Decimal('0')
    value = Decimal('0')
    fifo_cost = None
    for lot in lots:
        left = _qty(lot.qty_remaining)
        if left <= 0:
            continue
        remaining += left
        value += left * _money(lot.unit_cost)
        if fifo_cost is None:
            fifo_cost = _money(lot.unit_cost)
    return {
        'id': item.id,
        'name': item.name,
        'sale_price': _num(getattr(item, 'sale_price', 0) or 0),
        'qty': _num(remaining),
        'fifo_unit_cost': _num(fifo_cost or 0),
        'stock_value': _num(value),
        'created_at': item.created_at.isoformat() if item.created_at else '',
    }


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def office_warehouse_overview(request):
    try:
        ensure_office_warehouse_tables()
        items = [_item_payload(item) for item in OfficeWarehouseItem.objects.all().order_by('name')]
        lots = []
        names = {item['id']: item['name'] for item in items}
        for lot in OfficeWarehouseLot.objects.all().order_by('-created_at')[:200]:
            lots.append({
                'id': lot.id,
                'item_id': lot.item_id,
                'item_name': names.get(lot.item_id) or '',
                'qty_in': _num(lot.qty_in),
                'qty_remaining': _num(lot.qty_remaining),
                'unit_cost': _num(lot.unit_cost),
                'received_at': lot.received_at or '',
                'notes': lot.notes or '',
                'created_by_username': lot.created_by_username or '',
            })
        movements = []
        for mv in OfficeWarehouseMovement.objects.all().order_by('-created_at')[:200]:
            movements.append({
                'id': mv.id,
                'item_id': mv.item_id,
                'item_name': names.get(mv.item_id) or '',
                'movement_type': mv.movement_type,
                'qty': _num(mv.qty),
                'unit_cost': _num(mv.unit_cost),
                'total_cost': _num(mv.total_cost),
                'request_id': mv.request_id or '',
                'notes': mv.notes or '',
                'created_by_username': mv.created_by_username or '',
                'created_at': mv.created_at.isoformat() if mv.created_at else '',
            })
        return Response({'items': items, 'lots': lots, 'movements': movements})
    except Exception as exc:
        logger.exception('office_warehouse_overview: %s', exc)
        return Response({'success': False, 'error': str(exc)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def office_warehouse_stock(request):
    try:
        ensure_office_warehouse_tables()
        items = [_item_payload(item) for item in OfficeWarehouseItem.objects.all().order_by('name')]
        return Response({'items': items})
    except Exception as exc:
        logger.exception('office_warehouse_stock: %s', exc)
        return Response({'items': []})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def office_warehouse_item_add(request):
    name = (request.data.get('name') or '').strip()
    sale_price = _money(request.data.get('sale_price'))
    opening_qty = _qty(request.data.get('opening_qty'))
    opening_cost = _money(request.data.get('opening_unit_cost'))
    if not name:
        return Response({'success': False, 'error': 'اسم الصنف مطلوب'}, status=status.HTTP_400_BAD_REQUEST)
    if sale_price < 0:
        return Response({'success': False, 'error': 'سعر بيع الواحدة غير صحيح'}, status=status.HTTP_400_BAD_REQUEST)
    if opening_qty < 0:
        return Response({'success': False, 'error': 'الكمية الافتتاحية غير صحيحة'}, status=status.HTTP_400_BAD_REQUEST)
    if opening_qty > 0 and opening_cost < 0:
        return Response({'success': False, 'error': 'سعر شراء الكمية الافتتاحية غير صحيح'}, status=status.HTTP_400_BAD_REQUEST)
    if opening_qty > 0 and request.data.get('opening_unit_cost') in (None, ''):
        return Response({'success': False, 'error': 'اكتب سعر شراء الواحدة للكمية الافتتاحية'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        ensure_office_warehouse_tables()
        existing = OfficeWarehouseItem.objects.filter(name=name).first()
        if existing:
            existing.sale_price = sale_price
            existing.save(update_fields=['sale_price'])
            _ensure_office_service_type(name)
            return Response({'success': True, 'item': _item_payload(existing)})
        username = (request.data.get('created_by_username') or getattr(request.user, 'username', '') or '')[:255]
        with transaction.atomic():
            item = OfficeWarehouseItem.objects.create(
                id=str(uuid.uuid4()),
                name=name,
                sale_price=sale_price,
                created_at=timezone.now(),
                created_by_username=username,
            )
            if opening_qty > 0:
                _create_lot(
                    item,
                    opening_qty,
                    opening_cost,
                    timezone.now().date().isoformat(),
                    'كمية افتتاحية',
                    request.data.get('created_by_user_id'),
                    username,
                )
        _ensure_office_service_type(name)
        return Response({'success': True, 'item': _item_payload(item)})
    except Exception as exc:
        logger.exception('office_warehouse_item_add: %s', exc)
        return Response({'success': False, 'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def office_warehouse_receive(request):
    item_id = (request.data.get('item_id') or '').strip()
    qty = _qty(request.data.get('qty'))
    unit_cost = _money(request.data.get('unit_cost'))
    received_at = (request.data.get('received_at') or '').strip()[:20]
    notes = (request.data.get('notes') or '').strip()
    if not item_id:
        return Response({'success': False, 'error': 'اختر الصنف'}, status=status.HTTP_400_BAD_REQUEST)
    if qty <= 0:
        return Response({'success': False, 'error': 'الكمية يجب أن تكون أكبر من صفر'}, status=status.HTTP_400_BAD_REQUEST)
    if unit_cost < 0:
        return Response({'success': False, 'error': 'سعر شراء الواحدة غير صحيح'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        ensure_office_warehouse_tables()
        item = OfficeWarehouseItem.objects.filter(id=item_id).first()
        if not item:
            return Response({'success': False, 'error': 'الصنف غير موجود'}, status=status.HTTP_404_NOT_FOUND)
        username = (request.data.get('created_by_username') or getattr(request.user, 'username', '') or '')[:255]
        with transaction.atomic():
            lot = _create_lot(
                item,
                qty,
                unit_cost,
                received_at,
                notes or 'إدخال مخزن',
                request.data.get('created_by_user_id'),
                username,
            )
            expense_total = _create_purchase_expense(
                lot,
                item,
                qty,
                unit_cost,
                request.data.get('payment_method'),
                (request.data.get('branch') or '').strip() or None,
                request.data.get('created_by_user_id'),
                username,
            )
        return Response({
            'success': True,
            'lot_id': lot.id,
            'expense_amount': _num(expense_total or 0),
            'item': _item_payload(item),
        })
    except Exception as exc:
        logger.exception('office_warehouse_receive: %s', exc)
        return Response({'success': False, 'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def office_warehouse_item_update(request):
    item_id = (request.data.get('id') or '').strip()
    name = (request.data.get('name') or '').strip()
    if not item_id:
        return Response({'success': False, 'error': 'الصنف غير محدد'}, status=status.HTTP_400_BAD_REQUEST)
    if not name:
        return Response({'success': False, 'error': 'اسم الصنف مطلوب'}, status=status.HTTP_400_BAD_REQUEST)
    if 'sale_price' not in request.data:
        return Response({'success': False, 'error': 'سعر بيع الواحدة مطلوب'}, status=status.HTTP_400_BAD_REQUEST)
    sale_price = _money(request.data.get('sale_price'))
    if sale_price < 0:
        return Response({'success': False, 'error': 'سعر بيع الواحدة غير صحيح'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        ensure_office_warehouse_tables()
        item = OfficeWarehouseItem.objects.filter(id=item_id).first()
        if not item:
            return Response({'success': False, 'error': 'الصنف غير موجود'}, status=status.HTTP_404_NOT_FOUND)
        old_name = item.name
        clash = OfficeWarehouseItem.objects.filter(name=name).exclude(id=item.id).first()
        if clash:
            return Response({'success': False, 'error': 'يوجد صنف بنفس الاسم'}, status=status.HTTP_400_BAD_REQUEST)
        item.name = name
        item.sale_price = sale_price
        item.save(update_fields=['name', 'sale_price'])
        if old_name != name:
            service = OfficeServiceType.objects.filter(name=old_name).first()
            if service and not OfficeServiceType.objects.filter(name=name).exists():
                service.name = name
                service.save(update_fields=['name'])
            else:
                _ensure_office_service_type(name)
        else:
            _ensure_office_service_type(name)
        return Response({'success': True, 'item': _item_payload(item)})
    except Exception as exc:
        logger.exception('office_warehouse_item_update: %s', exc)
        return Response({'success': False, 'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def office_warehouse_lot_update(request):
    lot_id = (request.data.get('id') or '').strip()
    if not lot_id:
        return Response({'success': False, 'error': 'الإدخال غير محدد'}, status=status.HTTP_400_BAD_REQUEST)
    if 'unit_cost' not in request.data:
        return Response({'success': False, 'error': 'سعر شراء الواحدة مطلوب'}, status=status.HTTP_400_BAD_REQUEST)
    unit_cost = _money(request.data.get('unit_cost'))
    if unit_cost < 0:
        return Response({'success': False, 'error': 'سعر شراء الواحدة غير صحيح'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        ensure_office_warehouse_tables()
        lot = OfficeWarehouseLot.objects.filter(id=lot_id).first()
        if not lot:
            return Response({'success': False, 'error': 'الإدخال غير موجود'}, status=status.HTTP_404_NOT_FOUND)
        lot.unit_cost = unit_cost
        lot.save(update_fields=['unit_cost'])
        total = _purchase_total(lot.qty_in, unit_cost)
        PendingTreasuryRequest.objects.filter(
            linked_module_key='office_warehouse',
            linked_request_id=lot.id,
            request_type='withdrawal',
        ).update(amount=total)
        item = OfficeWarehouseItem.objects.filter(id=lot.item_id).first()
        return Response({'success': True, 'item': _item_payload(item) if item else None})
    except Exception as exc:
        logger.exception('office_warehouse_lot_update: %s', exc)
        return Response({'success': False, 'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)


def _sale_date_of(rec, fallback):
    extra = _extra_obj(getattr(rec, 'extra_payload', None) if rec else None)
    raw = str(extra.get('service_date') or extra.get('serviceDate') or '').strip()[:10]
    if raw:
        return raw
    if rec and rec.created_at:
        return rec.created_at.date().isoformat()
    if fallback:
        return fallback.date().isoformat() if hasattr(fallback, 'date') else str(fallback)[:10]
    return ''


def _sale_amount(rec):
    if not rec:
        return Decimal('0')
    extra = _extra_obj(rec.extra_payload)
    if extra.get('service_gross') not in (None, ''):
        return _money(extra.get('service_gross'))
    return _money(rec.price)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def office_warehouse_report(request):
    date_from = (request.query_params.get('from') or '').strip()[:10]
    date_to = (request.query_params.get('to') or '').strip()[:10]
    try:
        ensure_office_warehouse_tables()
        issues = list(OfficeWarehouseIssue.objects.all().order_by('created_at', 'id'))
        by_request = {}
        for issue in issues:
            by_request.setdefault(issue.request_id, []).append(issue)
        request_ids = list(by_request.keys())
        records = {
            rec.request_id: rec
            for rec in FinanceRequestIndex.objects.filter(module_key='office_service', request_id__in=request_ids)
        } if request_ids else {}
        names = {item.id: item.name for item in OfficeWarehouseItem.objects.all()}
        sales = []
        products = {}
        for request_id, rows in by_request.items():
            rec = records.get(request_id)
            if rec and (rec.status or '').strip().lower() == 'cancelled':
                continue
            item_id = rows[0].item_id
            qty = sum((_qty(row.qty) for row in rows), Decimal('0'))
            cost = sum((_qty(row.qty) * _money(row.unit_cost) for row in rows), Decimal('0'))
            sale_amount = _sale_amount(rec)
            profit = sale_amount - cost
            sale_date = _sale_date_of(rec, rows[0].created_at)
            if date_from and sale_date and sale_date < date_from:
                continue
            if date_to and sale_date and sale_date > date_to:
                continue
            name = names.get(item_id) or ''
            sales.append({
                'request_id': request_id,
                'date': sale_date,
                'customer_name': (rec.customer_name if rec else '') or '',
                'item_name': name,
                'qty': _num(qty),
                'sale_amount': _num(sale_amount),
                'cost_amount': _num(cost),
                'profit': _num(profit),
            })
            bucket = products.setdefault(name, {'item_name': name, 'qty': Decimal('0'), 'sale_amount': Decimal('0'), 'cost_amount': Decimal('0'), 'profit': Decimal('0')})
            bucket['qty'] += qty
            bucket['sale_amount'] += sale_amount
            bucket['cost_amount'] += cost
            bucket['profit'] += profit
        sales.sort(key=lambda row: (row.get('date') or '', row.get('item_name') or ''), reverse=True)
        product_rows = []
        totals = {'qty': Decimal('0'), 'sale_amount': Decimal('0'), 'cost_amount': Decimal('0'), 'profit': Decimal('0')}
        for bucket in products.values():
            product_rows.append({
                'item_name': bucket['item_name'],
                'qty': _num(bucket['qty']),
                'sale_amount': _num(bucket['sale_amount']),
                'cost_amount': _num(bucket['cost_amount']),
                'profit': _num(bucket['profit']),
            })
            totals['qty'] += bucket['qty']
            totals['sale_amount'] += bucket['sale_amount']
            totals['cost_amount'] += bucket['cost_amount']
            totals['profit'] += bucket['profit']
        product_rows.sort(key=lambda row: row['item_name'])
        return Response({
            'totals': {key: _num(value) for key, value in totals.items()},
            'products': product_rows,
            'sales': sales,
        })
    except Exception as exc:
        logger.exception('office_warehouse_report: %s', exc)
        return Response({'success': False, 'error': str(exc)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
