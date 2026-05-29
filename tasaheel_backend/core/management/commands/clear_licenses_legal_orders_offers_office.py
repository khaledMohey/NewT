"""
مسح طلبات: التراخيص، الاستشارات القانونية، طلبات التسويق (صفحة الطلبات)،
عروض التسويق (نماذج العروض)، وخدمات المكتبية (سجلاتها في فهرس الماليات والحركات المرتبطة).

لا يمسح: العملاء، المنشآت، الشهادات، تسجيل مدير، صيادلة، رسوم هندسية، بحث منشأة، خزنة كاملة،
ولا باقي فهرس الماليات لغير المفاتيح المذكورة أدناه.

الاستخدام:
  python manage.py clear_licenses_legal_orders_offers_office --confirm

بدون --confirm يُطلب كتابة yes.
"""
from django.core.management.base import BaseCommand
from django.db import transaction
from django.db.models import Q

from core.models import (
    ClinicMedicalCenterMarketing,
    FinanceExpenseTransaction,
    FinancePaymentTransaction,
    FinanceRequestIndex,
    LegalConsultation,
    LicensedWarehouseMarketing,
    MarketingOrder,
    PharmacyLicense,
    PharmacyMarketingSale,
    PlaceWarehouseMarketing,
    PreliminaryInspectionSale,
)

# مفاتيح الفهرس المالية المرتبطة بهذه الصفحات فقط (لا نمسح customers وغيرها).
FINANCE_MODULE_KEYS = (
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


def _finance_q():
    q = Q(module_key__in=FINANCE_MODULE_KEYS)
    return q


class Command(BaseCommand):
    help = (
        'حذف صفوف التراخيص والاستشارات القانونية وطلبات/عروض التسويق وخدمات المكتبية '
        '(مع سدادات ومصروفات وفهرس ماليات لهذه الوحدات فقط).'
    )

    def add_arguments(self, parser):
        parser.add_argument('--confirm', action='store_true', help='تخطي التأكيد التفاعلي')

    def handle(self, *args, **options):
        fq = _finance_q()
        n_exp = FinanceExpenseTransaction.objects.filter(fq).count()
        n_pay = FinancePaymentTransaction.objects.filter(fq).count()
        n_idx = FinanceRequestIndex.objects.filter(fq).count()
        n_lic = PharmacyLicense.objects.count()
        n_leg = LegalConsultation.objects.count()
        n_mo = MarketingOrder.objects.count()
        n_pms = PharmacyMarketingSale.objects.count()
        n_pre = PreliminaryInspectionSale.objects.count()
        n_lwm = LicensedWarehouseMarketing.objects.count()
        n_pwm = PlaceWarehouseMarketing.objects.count()
        n_clm = ClinicMedicalCenterMarketing.objects.count()

        self.stdout.write('--- سيتم المسح ---')
        self.stdout.write(f'finance (مفاتيح محددة): index={n_idx}, payments={n_pay}, expenses={n_exp}')
        self.stdout.write(f'pharmacy_licenses: {n_lic}')
        self.stdout.write(f'legal_consultations: {n_leg}')
        self.stdout.write(f'marketing_orders: {n_mo}')
        self.stdout.write(
            f'عروض التسويق: pharmacy_marketing_sale={n_pms}, preliminary={n_pre}, '
            f'licensed_warehouse={n_lwm}, place_warehouse={n_pwm}, clinic={n_clm}'
        )

        total = (
            n_idx + n_pay + n_exp + n_lic + n_leg + n_mo + n_pms + n_pre + n_lwm + n_pwm + n_clm
        )
        if total == 0:
            self.stdout.write(self.style.SUCCESS('لا توجد بيانات مطابقة للمسح.'))
            return

        if not options.get('confirm'):
            confirm = input('تأكيد المسح؟ اكتب yes: ')
            if confirm.strip().lower() != 'yes':
                self.stdout.write('تم الإلغاء.')
                return

        with transaction.atomic():
            d_exp = FinanceExpenseTransaction.objects.filter(fq).delete()[0]
            d_pay = FinancePaymentTransaction.objects.filter(fq).delete()[0]
            d_idx = FinanceRequestIndex.objects.filter(fq).delete()[0]
            d_mo = MarketingOrder.objects.all().delete()[0]
            d_leg = LegalConsultation.objects.all().delete()[0]
            d_lic = PharmacyLicense.objects.all().delete()[0]
            d_pms = PharmacyMarketingSale.objects.all().delete()[0]
            d_pre = PreliminaryInspectionSale.objects.all().delete()[0]
            d_lwm = LicensedWarehouseMarketing.objects.all().delete()[0]
            d_pwm = PlaceWarehouseMarketing.objects.all().delete()[0]
            d_clm = ClinicMedicalCenterMarketing.objects.all().delete()[0]

        self.stdout.write(
            self.style.SUCCESS(
                f'تم: finance_exp={d_exp}, finance_pay={d_pay}, finance_idx={d_idx}, '
                f'orders={d_mo}, legal={d_leg}, licenses={d_lic}, '
                f'pms={d_pms}, prelim={d_pre}, lwm={d_lwm}, pwm={d_pwm}, clinic={d_clm}'
            )
        )
        self.stdout.write(
            self.style.WARNING(
                'تنبيه: إن وُجدت حركات خزنة قديمة مرتبطة بهذه الطلبات فلن تُمس تلقائياً '
                '(استخدم clear_finances_page_data أو تصفير الخزنة من التطبيق إن لزم).'
            )
        )
