"""
إدارة المنتجات / المخزن — نفس منطق الديسكتوب (FIFO) + REST للمزامنة.
"""
import logging
import uuid
from decimal import Decimal

from django.db import connection, transaction
from django.db.models import Q, Sum, Count
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from . import accounts
from .models import (
    InventoryProduct,
    InventoryLot,
    InventorySale,
    InventorySaleLine,
    InventoryDailyClosing,
)

logger = logging.getLogger(__name__)


def _round_money(x):
    try:
        return round(float(x or 0), 2)
    except (TypeError, ValueError):
        return 0.0


def approve_inventory_sale(sale_id):
    """
    اعتماد بيع مخزون: خصم FIFO من inventory_lots وتحديث inventory_sales / inventory_sale_lines.
    يُستدعى من pending_treasury_approve قبل إنشاء حركة الخزنة.
    """
    sale_id = (sale_id or '').strip()
    if not sale_id:
        return False, 'معرّف البيع غير صحيح'
    try:
        sale = InventorySale.objects.filter(id=sale_id).first()
    except Exception as e:
        logger.exception('approve_inventory_sale lookup: %s', e)
        return False, str(e)
    if not sale:
        return False, 'عملية البيع غير موجودة'
    if (sale.status or '').lower() != 'pending':
        return False, 'الطلب ليس قيد الانتظار'

    lines = InventorySaleLine.objects.filter(sale_id=sale_id).order_by('created_at')
    if not lines.exists():
        return False, 'لا توجد بنود للبيع'

    branch = sale.branch or None

    try:
        with transaction.atomic():
            total_fifo = Decimal('0')
            for line in lines:
                qty_need = Decimal(str(line.qty or 0))
                if qty_need <= 0:
                    continue
                qs = InventoryLot.objects.filter(product_id=line.product_id, qty_remaining__gt=0)
                if branch:
                    qs = qs.filter(Q(branch__isnull=True) | Q(branch=branch))
                lots = list(qs.order_by('lot_date', 'created_at', 'id'))
                remaining = qty_need
                line_fifo = Decimal('0')
                for lot in lots:
                    if remaining <= Decimal('0'):
                        break
                    qr = Decimal(str(lot.qty_remaining or 0))
                    if qr <= 0:
                        continue
                    take = min(remaining, qr)
                    unit = Decimal(str(lot.unit_purchase_price or 0))
                    line_fifo += take * unit
                    new_rem = qr - take
                    lot.qty_remaining = float(new_rem)
                    lot.updated_at = timezone.now()
                    lot.save(update_fields=['qty_remaining', 'updated_at'])
                    remaining -= take
                if remaining > Decimal('0.0001'):
                    raise ValueError('رصيد المخزون غير كافٍ عند الاعتماد (تغيّر بعد إنشاء الطلب)')
                line.fifo_cost_total = float(line_fifo)
                line.save(update_fields=['fifo_cost_total'])
                total_fifo += line_fifo

            total_sale = Decimal(str(sale.total_sale or 0))
            sale.total_fifo_cost = float(total_fifo)
            sale.profit = float(total_sale - total_fifo)
            sale.status = 'approved'
            sale.updated_at = timezone.now()
            sale.save(update_fields=['total_fifo_cost', 'profit', 'status', 'updated_at'])
    except ValueError as e:
        return False, str(e)
    except Exception as e:
        logger.exception('approve_inventory_sale: %s', e)
        return False, str(e)
    return True, None


def reject_inventory_sale(sale_id, reason=''):
    sale_id = (sale_id or '').strip()
    if not sale_id:
        return False, 'معرّف البيع غير صحيح'
    sale = InventorySale.objects.filter(id=sale_id).first()
    if not sale:
        return False, 'عملية البيع غير موجودة'
    if (sale.status or '').lower() != 'pending':
        return True, None
    sale.status = 'rejected'
    sale.rejection_reason = (reason or '').strip() or 'مرفوض من الماليات'
    sale.updated_at = timezone.now()
    sale.save(update_fields=['status', 'rejection_reason', 'updated_at'])
    return True, None


def _user_ctx(request):
    return {
        'created_by_user_id': str(getattr(request.user, 'id', '') or '') or None,
        'created_by_username': getattr(request.user, 'username', None),
    }


def _fetch_default_unit_sale_prices(product_ids):
    """
    يجلب default_unit_sale_price دون أن يفرض وجود العمود في SELECT من ORM.
    إذا كان العمود غير مُنشأ بعد على السيرفر، يُرجع {} ولا يُسقط الطلب.
    """
    if not product_ids:
        return {}
    out = {}
    ids = list(dict.fromkeys(product_ids))
    try:
        with connection.cursor() as cursor:
            placeholders = ','.join(['%s'] * len(ids))
            cursor.execute(
                f'SELECT id, COALESCE(default_unit_sale_price, 0) FROM inventory_products WHERE id IN ({placeholders})',
                ids,
            )
            for row in cursor.fetchall():
                out[row[0]] = float(row[1] or 0)
    except Exception as e:
        logger.warning('inventory_products: default_unit_sale_price unreadable (add column via init_core_tables): %s', e)
    return out


def _fifo_head_unit_purchase(product_id, branch):
    """سعر شراء أقدم دفعة لا تزال بها كمية (نفس ترتيب خصم FIFO)."""
    qs = InventoryLot.objects.filter(product_id=product_id, qty_remaining__gt=0)
    if branch:
        qs = qs.filter(Q(branch__isnull=True) | Q(branch=branch))
    lot = qs.order_by('lot_date', 'created_at', 'id').first()
    return _round_money(lot.unit_purchase_price) if lot else 0.0


def _fifo_cost_for_qty(product_id, qty, branch):
    """تكلفة شراء الكمية `qty` لو خُصمت بالأقدمية (FIFO)."""
    qty = _round_money(qty)
    if qty <= 0:
        return True, 0.0, None
    lots = InventoryLot.objects.filter(product_id=product_id, qty_remaining__gt=0)
    if branch:
        lots = lots.filter(Q(branch__isnull=True) | Q(branch=branch))
    lots = list(lots.order_by('lot_date', 'created_at', 'id'))
    remaining = Decimal(str(qty))
    total = Decimal('0')
    for lot in lots:
        if remaining <= Decimal('0'):
            break
        qr = Decimal(str(lot.qty_remaining or 0))
        if qr <= 0:
            continue
        take = min(remaining, qr)
        unit = Decimal(str(lot.unit_purchase_price or 0))
        total += take * unit
        remaining -= take
    if remaining > Decimal('0.0001'):
        avail = sum(_round_money(l.qty_remaining) for l in lots if _round_money(l.qty_remaining) > 0)
        return False, 0.0, f'الكمية أكبر من المتاح ({avail})'
    return True, float(round(total, 2)), None


def _product_stock_cost(product_id, branch):
    lots = InventoryLot.objects.filter(product_id=product_id, qty_remaining__gt=0)
    if branch:
        lots = lots.filter(Q(branch__isnull=True) | Q(branch=branch))
    qty_on_hand = 0.0
    total_cost = 0.0
    for l in lots:
        qr = _round_money(l.qty_remaining)
        if qr <= 0:
            continue
        qty_on_hand += qr
        total_cost += qr * _round_money(l.unit_purchase_price)
    fifo_head = _fifo_head_unit_purchase(product_id, branch)
    return round(qty_on_hand, 2), round(total_cost, 2), fifo_head


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def inventory_products_list(request):
    search = (request.GET.get('search') or '').strip()
    branch = (request.GET.get('branch') or '').strip() or None
    qs = InventoryProduct.objects.only(
        'id', 'name', 'sku', 'unit', 'branch',
        'created_at', 'updated_at', 'created_by_user_id', 'created_by_username',
    )
    if branch:
        qs = qs.filter(Q(branch__isnull=True) | Q(branch=branch))
    if search:
        qs = qs.filter(Q(name__icontains=search) | Q(sku__icontains=search))
    qs = qs.order_by('name')
    rows = list(qs)
    price_map = _fetch_default_unit_sale_prices([p.id for p in rows])
    out = []
    for p in rows:
        qty_on_hand, total_cost_value, fifo_head_unit_purchase = _product_stock_cost(p.id, branch)
        sale = float(price_map.get(p.id, 0))
        total_sale_value = round(qty_on_hand * sale, 2)
        profit_if_sold_at_list = round(total_sale_value - total_cost_value, 2)
        out.append({
            'id': p.id,
            'name': p.name,
            'sku': p.sku or '',
            'unit': p.unit or '',
            'default_unit_sale_price': sale,
            'branch': p.branch,
            'qty_on_hand': qty_on_hand,
            'fifo_head_unit_purchase': fifo_head_unit_purchase,
            'total_cost_value': total_cost_value,
            'total_sale_value': total_sale_value,
            'profit_if_sold_at_list': profit_if_sold_at_list,
            'created_at': p.created_at.isoformat() if p.created_at else None,
            'updated_at': p.updated_at.isoformat() if p.updated_at else None,
        })
    return Response(out)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def inventory_fifo_cost_estimate(request):
    """تقدير تكلفة شراء كمية بخصم FIFO (للعرض قبل اعتماد البيع)."""
    product_id = (request.GET.get('product_id') or '').strip()
    branch = (request.GET.get('branch') or '').strip() or None
    if not product_id:
        return Response({'ok': False, 'error': 'معرّف المنتج مطلوب'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        q = _round_money(request.GET.get('qty'))
    except (TypeError, ValueError):
        q = 0.0
    ok, fifo_cost, err = _fifo_cost_for_qty(product_id, q, branch)
    if not ok:
        return Response({'ok': False, 'fifo_cost': 0, 'error': err or 'خطأ'}, status=status.HTTP_400_BAD_REQUEST)
    return Response({'ok': True, 'fifo_cost': fifo_cost})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def inventory_product_create(request):
    data = request.data or {}
    name = (data.get('name') or '').strip()
    if not name:
        return Response({'success': False, 'error': 'اسم المنتج مطلوب'}, status=status.HTTP_400_BAD_REQUEST)
    pid = (data.get('id') or '').strip() or str(uuid.uuid4())
    uc = _user_ctx(request)
    now = timezone.now()
    branch = data.get('branch')
    def_sale = _round_money(data.get('default_unit_sale_price'))
    if def_sale < 0:
        return Response({'success': False, 'error': 'سعر البيع الافتراضي غير صحيح'}, status=status.HTTP_400_BAD_REQUEST)
    InventoryProduct.objects.update_or_create(
        id=pid,
        defaults={
            'name': name,
            'sku': (data.get('sku') or '').strip() or None,
            'unit': (data.get('unit') or '').strip() or None,
            'default_unit_sale_price': def_sale,
            'branch': branch,
            'created_by_user_id': data.get('created_by_user_id') or uc['created_by_user_id'],
            'created_by_username': data.get('created_by_username') or uc['created_by_username'],
            'updated_at': now,
        },
    )
    p = InventoryProduct.objects.get(id=pid)
    if not p.created_at:
        p.created_at = now
        p.save(update_fields=['created_at'])
    return Response({'success': True, 'id': pid}, status=status.HTTP_201_CREATED)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def inventory_product_update(request):
    data = request.data or {}
    pid = (data.get('id') or '').strip()
    if not pid or not InventoryProduct.objects.filter(id=pid).exists():
        return Response({'success': False, 'error': 'المنتج غير موجود'}, status=status.HTTP_400_BAD_REQUEST)
    name = (data.get('name') or '').strip()
    if not name:
        return Response({'success': False, 'error': 'اسم المنتج مطلوب'}, status=status.HTTP_400_BAD_REQUEST)
    uc = _user_ctx(request)
    now = timezone.now()
    branch = data.get('branch')
    def_sale = _round_money(data.get('default_unit_sale_price'))
    if def_sale < 0:
        return Response({'success': False, 'error': 'سعر البيع الافتراضي غير صحيح'}, status=status.HTTP_400_BAD_REQUEST)
    InventoryProduct.objects.filter(id=pid).update(
        name=name,
        sku=(data.get('sku') or '').strip() or None,
        unit=(data.get('unit') or '').strip() or None,
        default_unit_sale_price=def_sale,
        branch=branch,
        created_by_user_id=data.get('created_by_user_id') or uc['created_by_user_id'],
        created_by_username=data.get('created_by_username') or uc['created_by_username'],
        updated_at=now,
    )
    return Response({'success': True, 'id': pid})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def inventory_product_delete(request):
    data = request.data or {}
    pid = (data.get('id') or '').strip()
    if not pid:
        return Response({'success': False, 'error': 'معرّف المنتج مطلوب'}, status=status.HTTP_400_BAD_REQUEST)
    p = InventoryProduct.objects.filter(id=pid).first()
    if not p:
        return Response({'success': False, 'error': 'المنتج غير موجود'}, status=status.HTTP_400_BAD_REQUEST)
    lots = InventoryLot.objects.filter(product_id=pid, qty_remaining__gt=0)
    if lots.exists():
        return Response({'success': False, 'error': 'لا يمكن الحذف: يوجد رصيد في المخزن'}, status=status.HTTP_400_BAD_REQUEST)
    InventoryLot.objects.filter(product_id=pid).delete()
    p.delete()
    return Response({'success': True})


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def inventory_lots_list(request):
    product_id = (request.GET.get('product_id') or '').strip()
    branch = (request.GET.get('branch') or '').strip() or None
    if not product_id:
        return Response([])
    qs = InventoryLot.objects.filter(product_id=product_id)
    if branch:
        qs = qs.filter(Q(branch__isnull=True) | Q(branch=branch))
    qs = qs.order_by('-lot_date', '-created_at')
    out = []
    for l in qs:
        out.append({
            'id': l.id,
            'product_id': l.product_id,
            'qty_initial': float(l.qty_initial or 0),
            'qty_remaining': float(l.qty_remaining or 0),
            'unit_purchase_price': float(l.unit_purchase_price or 0),
            'lot_date': l.lot_date or '',
            'notes': l.notes or '',
            'branch': l.branch,
            'created_at': l.created_at.isoformat() if l.created_at else None,
        })
    return Response(out)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def inventory_lot_update(request):
    data = request.data or {}
    lid = (data.get('id') or '').strip()
    if not lid:
        return Response({'success': False, 'error': 'معرّف الدفعة مطلوب'}, status=status.HTTP_400_BAD_REQUEST)
    lot = InventoryLot.objects.filter(id=lid).first()
    if not lot:
        return Response({'success': False, 'error': 'الدفعة غير موجودة'}, status=status.HTTP_404_NOT_FOUND)
    qi = _round_money(lot.qty_initial)
    qr = _round_money(lot.qty_remaining)
    uc = _user_ctx(request)
    now = timezone.now()
    lot_date = lot.lot_date
    if data.get('lot_date') is not None:
        lot_date = (str(data.get('lot_date') or '')[:10]) or lot.lot_date
    notes = lot.notes
    if 'notes' in data:
        notes = (data.get('notes') or '').strip() or None
    unit_cost = _round_money(lot.unit_purchase_price)
    if 'unit_purchase_price' in data:
        if qr < qi - 1e-6:
            return Response({'success': False, 'error': 'لا يمكن تعديل سعر الشراء بعد بيع جزء من الدفعة'}, status=status.HTTP_400_BAD_REQUEST)
        unit_cost = _round_money(data.get('unit_purchase_price'))
        if unit_cost < 0:
            return Response({'success': False, 'error': 'سعر الشراء غير صحيح'}, status=status.HTTP_400_BAD_REQUEST)
    new_rem = qr
    if 'qty_remaining' in data:
        new_rem = _round_money(data.get('qty_remaining'))
        if new_rem < 0 or new_rem > qi + 1e-6:
            return Response({'success': False, 'error': 'الكمية المتبقية غير صحيحة'}, status=status.HTTP_400_BAD_REQUEST)
    lot.qty_remaining = new_rem
    lot.unit_purchase_price = unit_cost
    lot.lot_date = lot_date
    lot.notes = notes
    lot.updated_at = now
    lot.created_by_user_id = data.get('created_by_user_id') or uc['created_by_user_id']
    lot.created_by_username = data.get('created_by_username') or uc['created_by_username']
    lot.save()
    return Response({'success': True, 'id': lid})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def inventory_lot_delete(request):
    data = request.data or {}
    lid = (data.get('id') or '').strip()
    if not lid:
        return Response({'success': False, 'error': 'معرّف الدفعة مطلوب'}, status=status.HTTP_400_BAD_REQUEST)
    lot = InventoryLot.objects.filter(id=lid).first()
    if not lot:
        return Response({'success': False, 'error': 'الدفعة غير موجودة'}, status=status.HTTP_404_NOT_FOUND)
    qi = _round_money(lot.qty_initial)
    qr = _round_money(lot.qty_remaining)
    if qr > 1e-6 and qr < qi - 1e-6:
        return Response({'success': False, 'error': 'لا يمكن حذف دفعة تم البيع منها جزئياً'}, status=status.HTTP_400_BAD_REQUEST)
    lot.delete()
    return Response({'success': True})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def inventory_lot_create(request):
    data = request.data or {}
    product_id = (data.get('product_id') or '').strip()
    if not product_id or not InventoryProduct.objects.filter(id=product_id).exists():
        return Response({'success': False, 'error': 'المنتج غير موجود'}, status=status.HTTP_400_BAD_REQUEST)
    qty = _round_money(data.get('qty'))
    unit_cost = _round_money(data.get('unit_purchase_price'))
    if qty <= 0:
        return Response({'success': False, 'error': 'الكمية يجب أن تكون أكبر من صفر'}, status=status.HTTP_400_BAD_REQUEST)
    if unit_cost < 0:
        return Response({'success': False, 'error': 'سعر الشراء غير صحيح'}, status=status.HTTP_400_BAD_REQUEST)
    lid = (data.get('id') or '').strip() or str(uuid.uuid4())
    uc = _user_ctx(request)
    now = timezone.now()
    lot_date = (data.get('lot_date') or timezone.now().date().isoformat())[:10]
    branch = data.get('branch')
    InventoryLot.objects.update_or_create(
        id=lid,
        defaults={
            'product_id': product_id,
            'qty_initial': qty,
            'qty_remaining': qty,
            'unit_purchase_price': unit_cost,
            'lot_date': lot_date,
            'notes': (data.get('notes') or '').strip() or None,
            'branch': branch,
            'created_by_user_id': data.get('created_by_user_id') or uc['created_by_user_id'],
            'created_by_username': data.get('created_by_username') or uc['created_by_username'],
            'updated_at': now,
        },
    )
    lot = InventoryLot.objects.get(id=lid)
    if not lot.created_at:
        lot.created_at = now
        lot.save(update_fields=['created_at'])
    return Response({'success': True, 'id': lid}, status=status.HTTP_201_CREATED)


def _available_qty(product_id, branch):
    qs = InventoryLot.objects.filter(product_id=product_id, qty_remaining__gt=0)
    if branch:
        qs = qs.filter(Q(branch__isnull=True) | Q(branch=branch))
    return sum(_round_money(l.qty_remaining) for l in qs)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def inventory_sale_pending_create(request):
    data = request.data or {}
    lines = data.get('lines') or []
    if not isinstance(lines, list) or not lines:
        return Response({'success': False, 'error': 'أضف سطور للبيع'}, status=status.HTTP_400_BAD_REQUEST)
    sale_date = (data.get('sale_date') or timezone.now().date().isoformat())[:10]
    pm = (data.get('payment_method') or 'cash').lower()
    if accounts.is_account_code(pm):
        if pm not in accounts.active_codes():
            return Response({'success': False, 'error': 'الحساب غير موجود'}, status=status.HTTP_400_BAD_REQUEST)
    elif pm not in ('cash', 'bank'):
        pm = 'cash'
    notes = (data.get('notes') or '').strip()
    uc = _user_ctx(request)
    branch = data.get('branch')

    total_sale = Decimal('0')
    normalized = []
    for ln in lines:
        pid = (ln.get('product_id') or '').strip()
        if not pid or not InventoryProduct.objects.filter(id=pid).exists():
            return Response({'success': False, 'error': 'منتج غير موجود'}, status=status.HTTP_400_BAD_REQUEST)
        qty = _round_money(ln.get('qty'))
        unit_sale = _round_money(ln.get('unit_sale_price'))
        if qty <= 0:
            return Response({'success': False, 'error': 'كمية غير صحيحة'}, status=status.HTTP_400_BAD_REQUEST)
        if unit_sale < 0:
            return Response({'success': False, 'error': 'سعر البيع غير صحيح'}, status=status.HTTP_400_BAD_REQUEST)
        avail = _available_qty(pid, branch)
        if avail + 1e-6 < qty:
            return Response({'success': False, 'error': f'الكمية المتاحة غير كافية (المتاح: {avail})'}, status=status.HTTP_400_BAD_REQUEST)
        lt = Decimal(str(qty)) * Decimal(str(unit_sale))
        total_sale += lt
        normalized.append({'product_id': pid, 'qty': qty, 'unit_sale_price': unit_sale, 'line_total': float(round(lt, 2))})

    total_sale_f = float(round(total_sale, 2))
    if total_sale_f <= 0:
        return Response({'success': False, 'error': 'إجمالي البيع يجب أن يكون أكبر من صفر'}, status=status.HTTP_400_BAD_REQUEST)

    sale_id = (data.get('id') or '').strip() or str(uuid.uuid4())
    now = timezone.now()

    with transaction.atomic():
        InventorySale.objects.update_or_create(
            id=sale_id,
            defaults={
                'status': 'pending',
                'total_sale': total_sale_f,
                'total_fifo_cost': 0,
                'profit': 0,
                'payment_method': pm,
                'notes': notes,
                'sale_date': sale_date,
                'branch': branch,
                'created_by_user_id': data.get('created_by_user_id') or uc['created_by_user_id'],
                'created_by_username': data.get('created_by_username') or uc['created_by_username'],
                'updated_at': now,
            },
        )
        InventorySaleLine.objects.filter(sale_id=sale_id).delete()
        for ln in normalized:
            InventorySaleLine.objects.create(
                id=str(uuid.uuid4()),
                sale_id=sale_id,
                product_id=ln['product_id'],
                qty=ln['qty'],
                unit_sale_price=ln['unit_sale_price'],
                line_total=ln['line_total'],
                fifo_cost_total=0,
                created_at=now,
            )
        s = InventorySale.objects.get(id=sale_id)
        if not s.created_at:
            s.created_at = now
            s.save(update_fields=['created_at'])

    return Response({'success': True, 'id': sale_id, 'total_sale': total_sale_f}, status=status.HTTP_201_CREATED)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def inventory_sales_list(request):
    st = (request.GET.get('status') or '').strip()
    branch = (request.GET.get('branch') or '').strip() or None
    df = (request.GET.get('date_from') or '').strip()
    dt = (request.GET.get('date_to') or '').strip()
    qs = InventorySale.objects.all()
    if st in ('pending', 'approved', 'rejected'):
        qs = qs.filter(status=st)
    if branch:
        qs = qs.filter(Q(branch__isnull=True) | Q(branch=branch))
    if df:
        qs = qs.filter(sale_date__gte=df)
    if dt:
        qs = qs.filter(sale_date__lte=dt)
    qs = qs.order_by('-created_at')
    include_lines = (request.GET.get('include_lines') or '').strip() in ('1', 'true', 'yes')
    out = []
    for s in qs:
        row = {
            'id': s.id,
            'status': s.status,
            'total_sale': float(s.total_sale or 0),
            'total_fifo_cost': float(s.total_fifo_cost or 0),
            'profit': float(s.profit or 0),
            'payment_method': s.payment_method or 'cash',
            'notes': s.notes or '',
            'sale_date': s.sale_date or '',
            'branch': s.branch,
            'rejection_reason': s.rejection_reason or '',
            'created_at': s.created_at.isoformat() if s.created_at else None,
        }
        if include_lines:
            lines_out = []
            for sl in InventorySaleLine.objects.filter(sale_id=s.id).order_by('created_at'):
                pname = ''
                try:
                    p = InventoryProduct.objects.filter(id=sl.product_id).first()
                    pname = p.name if p else ''
                except Exception:
                    pass
                lines_out.append({
                    'id': sl.id,
                    'product_id': sl.product_id,
                    'product_name': pname,
                    'qty': float(sl.qty or 0),
                    'unit_sale_price': float(sl.unit_sale_price or 0),
                    'line_total': float(sl.line_total or 0),
                    'fifo_cost_total': float(sl.fifo_cost_total or 0),
                })
            row['lines'] = lines_out
        out.append(row)
    return Response(out)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def inventory_day_product_totals(request):
    """تجميع الأصناف والكميات ليوم معيّن (مبيعات معتمدة فقط) — للتقفيل والملخص."""
    day = (request.GET.get('date') or '').strip()[:10]
    if not day:
        return Response({'success': False, 'error': 'حدد التاريخ'}, status=status.HTTP_400_BAD_REQUEST)
    branch = (request.GET.get('branch') or '').strip() or None
    sq = InventorySale.objects.filter(status='approved', sale_date=day)
    if branch:
        sq = sq.filter(Q(branch__isnull=True) | Q(branch=branch))
    sale_ids = list(sq.values_list('id', flat=True))
    if not sale_ids:
        return Response({'items': []})
    grouped = (
        InventorySaleLine.objects.filter(sale_id__in=sale_ids)
        .values('product_id')
        .annotate(qty=Sum('qty'), line_total=Sum('line_total'), fifo_cost_total=Sum('fifo_cost_total'))
        .order_by('product_id')
    )
    items = []
    for g in grouped:
        pid = g['product_id']
        p = InventoryProduct.objects.filter(id=pid).first()
        items.append({
            'product_id': pid,
            'product_name': (p.name if p else '') or pid,
            'qty': float(g['qty'] or 0),
            'line_total': float(g['line_total'] or 0),
            'fifo_cost_total': float(g['fifo_cost_total'] or 0),
        })
    return Response({'items': items})


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def inventory_sale_lines_detail(request, pk):
    lines = InventorySaleLine.objects.filter(sale_id=pk)
    out = []
    for sl in lines:
        pname = ''
        try:
            p = InventoryProduct.objects.filter(id=sl.product_id).first()
            pname = p.name if p else ''
        except Exception:
            pass
        out.append({
            'id': sl.id,
            'sale_id': sl.sale_id,
            'product_id': sl.product_id,
            'product_name': pname,
            'qty': float(sl.qty or 0),
            'unit_sale_price': float(sl.unit_sale_price or 0),
            'line_total': float(sl.line_total or 0),
            'fifo_cost_total': float(sl.fifo_cost_total or 0),
        })
    return Response(out)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def inventory_daily_closing_create(request):
    data = request.data or {}
    closing_date = (data.get('closing_date') or '').strip()[:10]
    if not closing_date:
        return Response({'success': False, 'error': 'حدد تاريخ التقفيل'}, status=status.HTTP_400_BAD_REQUEST)
    branch = data.get('branch')
    dup = InventoryDailyClosing.objects.filter(closing_date=closing_date)
    if branch is None:
        dup = dup.filter(branch__isnull=True)
    else:
        dup = dup.filter(branch=branch)
    if dup.exists():
        return Response({'success': False, 'error': 'يوجد تقفيل لهذا اليوم مسبقاً'}, status=status.HTTP_400_BAD_REQUEST)

    qs = InventorySale.objects.filter(status='approved', sale_date=closing_date)
    if branch:
        qs = qs.filter(Q(branch__isnull=True) | Q(branch=branch))
    agg = qs.aggregate(
        total_sales=Sum('total_sale'),
        total_profit=Sum('profit'),
        total_cogs=Sum('total_fifo_cost'),
        c=Count('id'),
    )
    uid = str(uuid.uuid4())
    now = timezone.now()
    uc = _user_ctx(request)
    InventoryDailyClosing.objects.create(
        id=uid,
        closing_date=closing_date,
        branch=branch,
        total_sales=float(agg['total_sales'] or 0),
        total_profit=float(agg['total_profit'] or 0),
        total_cogs=float(agg['total_cogs'] or 0),
        sales_count=int(agg['c'] or 0),
        notes=(data.get('notes') or '').strip() or None,
        closed_at=now,
        created_by_username=uc.get('created_by_username'),
    )
    return Response({'success': True, 'id': uid}, status=status.HTTP_201_CREATED)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def inventory_daily_closings_list(request):
    branch = (request.GET.get('branch') or '').strip() or None
    qs = InventoryDailyClosing.objects.all()
    if branch:
        qs = qs.filter(Q(branch__isnull=True) | Q(branch=branch))
    qs = qs.order_by('-closing_date', '-closed_at')
    out = []
    for c in qs:
        out.append({
            'id': c.id,
            'closing_date': c.closing_date,
            'branch': c.branch,
            'total_sales': float(c.total_sales or 0),
            'total_profit': float(c.total_profit or 0),
            'total_cogs': float(c.total_cogs or 0),
            'sales_count': c.sales_count or 0,
            'notes': c.notes or '',
            'closed_at': c.closed_at.isoformat() if c.closed_at else None,
        })
    return Response(out)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def inventory_full_pull(request):
    """للمزامنة: جلب كل بيانات المخزن للفرع (أو الكل)."""
    branch = (request.GET.get('branch') or '').strip() or None
    pq = InventoryProduct.objects.only(
        'id', 'name', 'sku', 'unit', 'branch',
        'created_at', 'updated_at', 'created_by_user_id', 'created_by_username',
    )
    lq = InventoryLot.objects.all()
    sq = InventorySale.objects.all()
    cq = InventoryDailyClosing.objects.all()
    if branch:
        pq = pq.filter(Q(branch__isnull=True) | Q(branch=branch))
        lq = lq.filter(Q(branch__isnull=True) | Q(branch=branch))
        sq = sq.filter(Q(branch__isnull=True) | Q(branch=branch))
        cq = cq.filter(Q(branch__isnull=True) | Q(branch=branch))
    sale_ids = list(sq.values_list('id', flat=True))
    slq = InventorySaleLine.objects.filter(sale_id__in=sale_ids) if sale_ids else InventorySaleLine.objects.none()
    p_rows = list(pq)
    price_map = _fetch_default_unit_sale_prices([p.id for p in p_rows])
    products = []
    for p in p_rows:
        products.append({
            'id': p.id, 'name': p.name, 'sku': p.sku, 'unit': p.unit,
            'default_unit_sale_price': float(price_map.get(p.id, 0)),
            'branch': p.branch,
            'created_at': p.created_at.isoformat() if p.created_at else None,
            'updated_at': p.updated_at.isoformat() if p.updated_at else None,
            'created_by_user_id': p.created_by_user_id, 'created_by_username': p.created_by_username,
        })
    lots = []
    for l in lq:
        lots.append({
            'id': l.id, 'product_id': l.product_id, 'qty_initial': float(l.qty_initial or 0),
            'qty_remaining': float(l.qty_remaining or 0), 'unit_purchase_price': float(l.unit_purchase_price or 0),
            'lot_date': l.lot_date or '', 'notes': l.notes, 'branch': l.branch,
            'created_at': l.created_at.isoformat() if l.created_at else None,
            'updated_at': l.updated_at.isoformat() if l.updated_at else None,
        })
    sales = []
    for s in sq:
        sales.append({
            'id': s.id, 'status': s.status, 'total_sale': float(s.total_sale or 0),
            'total_fifo_cost': float(s.total_fifo_cost or 0), 'profit': float(s.profit or 0),
            'payment_method': s.payment_method, 'notes': s.notes, 'sale_date': s.sale_date or '',
            'branch': s.branch, 'rejection_reason': s.rejection_reason or '',
            'created_at': s.created_at.isoformat() if s.created_at else None,
            'updated_at': s.updated_at.isoformat() if s.updated_at else None,
        })
    sale_lines = []
    for sl in slq:
        sale_lines.append({
            'id': sl.id, 'sale_id': sl.sale_id, 'product_id': sl.product_id,
            'qty': float(sl.qty or 0), 'unit_sale_price': float(sl.unit_sale_price or 0),
            'line_total': float(sl.line_total or 0), 'fifo_cost_total': float(sl.fifo_cost_total or 0),
            'created_at': sl.created_at.isoformat() if sl.created_at else None,
        })
    closings = []
    for c in cq:
        closings.append({
            'id': c.id, 'closing_date': c.closing_date, 'branch': c.branch,
            'total_sales': float(c.total_sales or 0), 'total_profit': float(c.total_profit or 0),
            'total_cogs': float(c.total_cogs or 0), 'sales_count': c.sales_count or 0,
            'notes': c.notes, 'closed_at': c.closed_at.isoformat() if c.closed_at else None,
        })
    return Response({
        'products': products,
        'lots': lots,
        'sales': sales,
        'sale_lines': sale_lines,
        'daily_closings': closings,
    })
