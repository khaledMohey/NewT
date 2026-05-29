"""
تصفير بيانات محددة من قاعدة البيانات (حذف صفوف فقط) — للمدير عبر API.
لا يُستدعى من الواجهة إلا بعد التحقق من role=Admin.
"""
from django.db import connection, transaction
from django.db.models import Q
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from core.models import (
    Certificate,
    ClinicMedicalCenterMarketing,
    EngineeringDrawingRequest,
    FacilitySearchRequest,
    FinanceExpenseTransaction,
    FinancePaymentTransaction,
    FinanceRequestIndex,
    LegalConsultation,
    LicensedWarehouseMarketing,
    ManagerRegistrationPharmacy,
    MarketingOrder,
    PendingTreasuryRequest,
    PharmacistRegistration,
    PharmacyLicense,
    PharmacyMarketingSale,
    PlaceWarehouseMarketing,
    PreliminaryInspectionSale,
    TreasuryRejectionLog,
    TreasuryTransaction,
    InventoryDailyClosing,
    InventoryLot,
    InventoryProduct,
    InventorySale,
    InventorySaleLine,
)


def _deny_if_not_admin(request):
    u = getattr(request, 'user', None)
    if not u or not u.is_authenticated:
        return Response({'success': False, 'error': 'غير مصرح'}, status=status.HTTP_401_UNAUTHORIZED)
    if (getattr(u, 'role', None) or '') != 'Admin':
        return Response({'success': False, 'error': 'هذه الصفحة للمدير فقط'}, status=status.HTTP_403_FORBIDDEN)
    return None


def _delete_finance_for_module_keys(keys):
    """حذف سدادات/مصروفات/فهرس ماليات لمفاتيح وحدات معيّنة."""
    if not keys:
        return {'finance_expense_transactions': 0, 'finance_payment_transactions': 0, 'finance_request_index': 0}
    q = Q(module_key__in=tuple(keys))
    de = FinanceExpenseTransaction.objects.filter(q).delete()[0]
    dp = FinancePaymentTransaction.objects.filter(q).delete()[0]
    di = FinanceRequestIndex.objects.filter(q).delete()[0]
    return {
        'finance_expense_transactions': de,
        'finance_payment_transactions': dp,
        'finance_request_index': di,
    }


def _reset_table_with_finance(*, finance_keys, model):
    fin = _delete_finance_for_module_keys(finance_keys)
    n = model.objects.all().delete()[0]
    fin['data_table_rows'] = n
    return {'success': True, 'deleted_counts': fin}


def run_finances_full():
    """خزنة كاملة + كل فهرس الماليات والسدادات/المصروفات (مثل clear_finances_page_data)."""
    with transaction.atomic():
        dr = TreasuryRejectionLog.objects.all().delete()[0]
        dt = TreasuryTransaction.objects.all().delete()[0]
        dp = PendingTreasuryRequest.objects.all().delete()[0]
        de = FinanceExpenseTransaction.objects.all().delete()[0]
        dpy = FinancePaymentTransaction.objects.all().delete()[0]
        di = FinanceRequestIndex.objects.all().delete()[0]
    return {
        'success': True,
        'deleted_counts': {
            'treasury_rejection_log': dr,
            'treasury_transactions': dt,
            'pending_treasury_requests': dp,
            'finance_expense_transactions': de,
            'finance_payment_transactions': dpy,
            'finance_request_index': di,
        },
    }


def run_treasury_only():
    with transaction.atomic():
        dr = TreasuryRejectionLog.objects.all().delete()[0]
        dt = TreasuryTransaction.objects.all().delete()[0]
        dp = PendingTreasuryRequest.objects.all().delete()[0]
    return {
        'success': True,
        'deleted_counts': {
            'treasury_rejection_log': dr,
            'treasury_transactions': dt,
            'pending_treasury_requests': dp,
        },
    }


def run_finance_index_only():
    with transaction.atomic():
        de = FinanceExpenseTransaction.objects.all().delete()[0]
        dpy = FinancePaymentTransaction.objects.all().delete()[0]
        di = FinanceRequestIndex.objects.all().delete()[0]
    return {
        'success': True,
        'deleted_counts': {
            'finance_expense_transactions': de,
            'finance_payment_transactions': dpy,
            'finance_request_index': di,
        },
    }


def run_licenses_legal_marketing_office_bundle():
    """نفس منطق أمر clear_licenses_legal_orders_offers_office."""
    keys = (
        'office_service',
        'pharmacy_license',
        'pharmacy_licenses',
        'legal_consultation',
        'marketing_order',
        'pharmacy_marketing_sale',
        'preliminary_inspection_sale',
        'licensed_warehouse_marketing',
        'place_warehouse_marketing',
        'clinic_medical_center_marketing',
    )
    with transaction.atomic():
        fin = _delete_finance_for_module_keys(keys)
        d_mo = MarketingOrder.objects.all().delete()[0]
        d_leg = LegalConsultation.objects.all().delete()[0]
        d_lic = PharmacyLicense.objects.all().delete()[0]
        d_pms = PharmacyMarketingSale.objects.all().delete()[0]
        d_pre = PreliminaryInspectionSale.objects.all().delete()[0]
        d_lwm = LicensedWarehouseMarketing.objects.all().delete()[0]
        d_pwm = PlaceWarehouseMarketing.objects.all().delete()[0]
        d_clm = ClinicMedicalCenterMarketing.objects.all().delete()[0]
    deleted_counts = {
        **fin,
        'marketing_orders': d_mo,
        'legal_consultations': d_leg,
        'pharmacy_licenses': d_lic,
        'pharmacy_marketing_sale': d_pms,
        'preliminary_inspection_sale': d_pre,
        'licensed_warehouse_marketing': d_lwm,
        'place_warehouse_marketing': d_pwm,
        'clinic_medical_center_marketing': d_clm,
    }
    return {'success': True, 'deleted_counts': deleted_counts}


def run_wipe_all_requests_keep_customers_establishments():
    """مثل wipe_requests_only: طلبات تشغيل + خزنة + ماليات (بدون عملاء/منشآت)."""
    with transaction.atomic():
        dr = TreasuryRejectionLog.objects.all().delete()[0]
        dt = TreasuryTransaction.objects.all().delete()[0]
        dp = PendingTreasuryRequest.objects.all().delete()[0]
        de = FinanceExpenseTransaction.objects.all().delete()[0]
        dpy = FinancePaymentTransaction.objects.all().delete()[0]
        di = FinanceRequestIndex.objects.all().delete()[0]
        d_mgr = ManagerRegistrationPharmacy.objects.all().delete()[0]
        d_leg = LegalConsultation.objects.all().delete()[0]
        d_cert = Certificate.objects.all().delete()[0]
        d_mo = MarketingOrder.objects.all().delete()[0]
        d_fs = FacilitySearchRequest.objects.all().delete()[0]
        d_eng = EngineeringDrawingRequest.objects.all().delete()[0]
        d_ph = PharmacistRegistration.objects.all().delete()[0]
        d_clm = ClinicMedicalCenterMarketing.objects.all().delete()[0]
        d_pwm = PlaceWarehouseMarketing.objects.all().delete()[0]
        d_lwm = LicensedWarehouseMarketing.objects.all().delete()[0]
        d_pre = PreliminaryInspectionSale.objects.all().delete()[0]
        d_pms = PharmacyMarketingSale.objects.all().delete()[0]
        d_lic = PharmacyLicense.objects.all().delete()[0]
    return {
        'success': True,
        'deleted_counts': {
            'treasury_rejection_log': dr,
            'treasury_transactions': dt,
            'pending_treasury_requests': dp,
            'finance_expense_transactions': de,
            'finance_payment_transactions': dpy,
            'finance_request_index': di,
            'manager_registration_pharmacy': d_mgr,
            'legal_consultations': d_leg,
            'certificates': d_cert,
            'marketing_orders': d_mo,
            'facility_search_request': d_fs,
            'engineering_drawing_request': d_eng,
            'pharmacist_registration': d_ph,
            'clinic_medical_center_marketing': d_clm,
            'place_warehouse_marketing': d_pwm,
            'licensed_warehouse_marketing': d_lwm,
            'preliminary_inspection_sale': d_pre,
            'pharmacy_marketing_sale': d_pms,
            'pharmacy_licenses': d_lic,
        },
    }


def run_admin_clear_requests_only():
    """مثل admin_clear_all_requests (لا يمس الخزنة)."""
    with transaction.atomic():
        d_lic = PharmacyLicense.objects.all().delete()[0]
        d_pms = PharmacyMarketingSale.objects.all().delete()[0]
        d_pre = PreliminaryInspectionSale.objects.all().delete()[0]
        d_lwm = LicensedWarehouseMarketing.objects.all().delete()[0]
        d_pwm = PlaceWarehouseMarketing.objects.all().delete()[0]
        d_clm = ClinicMedicalCenterMarketing.objects.all().delete()[0]
        d_ph = PharmacistRegistration.objects.all().delete()[0]
        d_eng = EngineeringDrawingRequest.objects.all().delete()[0]
        d_fs = FacilitySearchRequest.objects.all().delete()[0]
        d_mo = MarketingOrder.objects.all().delete()[0]
        d_cert = Certificate.objects.all().delete()[0]
        d_leg = LegalConsultation.objects.all().delete()[0]
        d_mgr = ManagerRegistrationPharmacy.objects.all().delete()[0]
        de = FinanceExpenseTransaction.objects.all().delete()[0]
        dpy = FinancePaymentTransaction.objects.all().delete()[0]
        di = FinanceRequestIndex.objects.all().delete()[0]
    return {
        'success': True,
        'deleted_counts': {
            'pharmacy_licenses': d_lic,
            'pharmacy_marketing_sale': d_pms,
            'preliminary_inspection_sale': d_pre,
            'licensed_warehouse_marketing': d_lwm,
            'place_warehouse_marketing': d_pwm,
            'clinic_medical_center_marketing': d_clm,
            'pharmacist_registration': d_ph,
            'engineering_drawing_request': d_eng,
            'facility_search_request': d_fs,
            'marketing_orders': d_mo,
            'certificates': d_cert,
            'legal_consultations': d_leg,
            'manager_registration_pharmacy': d_mgr,
            'finance_expense_transactions': de,
            'finance_payment_transactions': dpy,
            'finance_request_index': di,
        },
    }


def run_inventory_all():
    with transaction.atomic():
        d1 = InventorySaleLine.objects.all().delete()[0]
        d2 = InventorySale.objects.all().delete()[0]
        d3 = InventoryLot.objects.all().delete()[0]
        d4 = InventoryDailyClosing.objects.all().delete()[0]
        d5 = InventoryProduct.objects.all().delete()[0]
    return {
        'success': True,
        'deleted_counts': {
            'inventory_sale_lines': d1,
            'inventory_sales': d2,
            'inventory_lots': d3,
            'inventory_daily_closings': d4,
            'inventory_products': d5,
        },
    }


def run_alerts_dismissed_clear():
    try:
        with connection.cursor() as c:
            c.execute('DELETE FROM alerts_dismissed')
            # rowcount may be -1 on some backends
            n = getattr(c, 'rowcount', None)
        return {'success': True, 'deleted_counts': {'alerts_dismissed': n if n is not None and n >= 0 else 'all'}}
    except Exception as e:
        return {'success': False, 'error': str(e)}


ACTION_RUNNERS = {
    'finances_full': run_finances_full,
    'treasury_only': run_treasury_only,
    'finance_index_only': run_finance_index_only,
    'bundle_licenses_legal_marketing_office': run_licenses_legal_marketing_office_bundle,
    'wipe_all_requests_with_treasury': run_wipe_all_requests_keep_customers_establishments,
    'wipe_all_requests_no_treasury': run_admin_clear_requests_only,
    'inventory_all': run_inventory_all,
    'alerts_dismissed_clear': run_alerts_dismissed_clear,
    'table_pharmacy_licenses': lambda: _reset_table_with_finance(
        finance_keys=('pharmacy_license', 'pharmacy_licenses'), model=PharmacyLicense
    ),
    'table_legal_consultations': lambda: _reset_table_with_finance(
        finance_keys=('legal_consultation',), model=LegalConsultation
    ),
    'table_marketing_orders': lambda: _reset_table_with_finance(
        finance_keys=('marketing_order',), model=MarketingOrder
    ),
    'table_pharmacy_marketing_sale': lambda: _reset_table_with_finance(
        finance_keys=('pharmacy_marketing_sale',), model=PharmacyMarketingSale
    ),
    'table_preliminary_inspection_sale': lambda: _reset_table_with_finance(
        finance_keys=('preliminary_inspection_sale',), model=PreliminaryInspectionSale
    ),
    'table_licensed_warehouse_marketing': lambda: _reset_table_with_finance(
        finance_keys=('licensed_warehouse_marketing',), model=LicensedWarehouseMarketing
    ),
    'table_place_warehouse_marketing': lambda: _reset_table_with_finance(
        finance_keys=('place_warehouse_marketing',), model=PlaceWarehouseMarketing
    ),
    'table_clinic_medical_center_marketing': lambda: _reset_table_with_finance(
        finance_keys=('clinic_medical_center_marketing',), model=ClinicMedicalCenterMarketing
    ),
    'table_certificates': lambda: _reset_table_with_finance(
        finance_keys=('certificate',), model=Certificate
    ),
    'table_manager_registration_pharmacy': lambda: _reset_table_with_finance(
        finance_keys=('manager_registration_pharmacy',), model=ManagerRegistrationPharmacy
    ),
    'table_pharmacist_registration': lambda: _reset_table_with_finance(
        finance_keys=('pharmacist_registration',), model=PharmacistRegistration
    ),
    'table_engineering_drawing_request': lambda: _reset_table_with_finance(
        finance_keys=('engineering_drawing_request',), model=EngineeringDrawingRequest
    ),
    'table_facility_search_request': lambda: _reset_table_with_finance(
        finance_keys=('facility_search_request',), model=FacilitySearchRequest
    ),
    'office_services_finance_only': lambda: {
        'success': True,
        'deleted_counts': _delete_finance_for_module_keys(('office_service',)),
    },
}


ACTION_LABELS_AR = {
    'finances_full': 'تصفير الماليات بالكامل (خزنة + رفض + معلق + فهرس ماليات + سدادات + مصروفات)',
    'treasury_only': 'الخزنة فقط (حركات + معلق + سجل رفض)',
    'finance_index_only': 'فهرس الماليات والسدادات/المصروفات فقط (بدون الخزنة)',
    'bundle_licenses_legal_marketing_office': 'حزمة: تراخيص + قانوني + طلبات/عروض تسويق + خدمات مكتبية (مالي)',
    'wipe_all_requests_with_treasury': 'كل طلبات التشغيل + الخزنة + الماليات (يُبقى العملاء والمنشآت)',
    'wipe_all_requests_no_treasury': 'كل طلبات التشغيل + فهرس الماليات (بدون مسح الخزنة)',
    'inventory_all': 'المخزون بالكامل (منتجات + دفعات + مبيعات + أسطر + تقفيل يومي)',
    'alerts_dismissed_clear': 'مسح سجل التنبيهات المؤجلة (alerts_dismissed)',
    'table_pharmacy_licenses': 'جدول تراخيص الصيدليات',
    'table_legal_consultations': 'جدول الاستشارات القانونية',
    'table_marketing_orders': 'جدول طلبات التسويق',
    'table_pharmacy_marketing_sale': 'تسويق صيدلية (عروض)',
    'table_preliminary_inspection_sale': 'معاينة أولية (عروض)',
    'table_licensed_warehouse_marketing': 'مخزن مرخص (عروض)',
    'table_place_warehouse_marketing': 'مكان مخزن (عروض)',
    'table_clinic_medical_center_marketing': 'عيادة/مركز (عروض)',
    'table_certificates': 'الشهادات والفواتير',
    'table_manager_registration_pharmacy': 'تسجيل مدير صيدليات',
    'table_pharmacist_registration': 'تسجيل صيادلة',
    'table_engineering_drawing_request': 'طلبات الرسم الهندسي',
    'table_facility_search_request': 'طلبات البحث عن منشأة',
    'office_services_finance_only': 'خدمات مكتبية (سجلات الماليات فقط — office_service)',
}


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def admin_data_reset_view(request):
    deny = _deny_if_not_admin(request)
    if deny is not None:
        return deny

    if request.method == 'GET':
        high_risk = frozenset({
            'finances_full',
            'treasury_only',
            'finance_index_only',
            'bundle_licenses_legal_marketing_office',
            'wipe_all_requests_with_treasury',
            'wipe_all_requests_no_treasury',
            'inventory_all',
        })
        actions = [
            {
                'id': k,
                'label_ar': ACTION_LABELS_AR.get(k, k),
                'danger': k in high_risk or k.startswith('table_') or k == 'office_services_finance_only',
            }
            for k in ACTION_RUNNERS.keys()
        ]
        actions.sort(key=lambda x: (not x['danger'], x['label_ar']))
        return Response({'actions': actions})

    action = (request.data.get('action') or '').strip()
    if action not in ACTION_RUNNERS:
        return Response(
            {'success': False, 'error': f'إجراء غير معروف: {action}'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    try:
        out = ACTION_RUNNERS[action]()
        if not out.get('success'):
            return Response(out, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
        return Response(out)
    except Exception as e:
        return Response({'success': False, 'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
