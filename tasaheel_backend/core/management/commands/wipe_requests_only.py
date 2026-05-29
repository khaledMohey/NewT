"""
Wipe "requests" data only (keep customers + establishments).

This deletes all operational request tables (licenses, marketing, certificates, legal consultations, etc)
and also clears treasury + finance index/transactions used by the finances page.

Run: python manage.py wipe_requests_only --confirm

لمسح جزئي (تراخيص + قانوني + طلبات/عروض تسويق + خدمات مكتبية فقط، دون باقي الطلبات ودون تصفير الخزنة بالكامل):
  python manage.py clear_licenses_legal_orders_offers_office --confirm

IMPORTANT: Close the backend server and desktop app first to avoid "too many clients" and locks.
"""

from django.core.management.base import BaseCommand

from core.models import (
    # Requests / operational pages
    PharmacyLicense,
    PharmacyMarketingSale,
    PreliminaryInspectionSale,
    LicensedWarehouseMarketing,
    PlaceWarehouseMarketing,
    ClinicMedicalCenterMarketing,
    PharmacistRegistration,
    EngineeringDrawingRequest,
    FacilitySearchRequest,
    MarketingOrder,
    Certificate,
    LegalConsultation,
    ManagerRegistrationPharmacy,
    # Finance + treasury
    FinanceRequestIndex,
    FinancePaymentTransaction,
    FinanceExpenseTransaction,
    TreasuryTransaction,
    PendingTreasuryRequest,
    TreasuryRejectionLog,
)


class Command(BaseCommand):
    help = 'Delete ALL requests data (keep customers + establishments)'

    def add_arguments(self, parser):
        parser.add_argument('--confirm', action='store_true', help='Skip confirmation prompt')

    def handle(self, *args, **options):
        if not options.get('confirm'):
            confirm = input('Delete ALL requests (keep customers + establishments)? Type "yes" to confirm: ')
            if confirm.lower() != 'yes':
                self.stdout.write('Cancelled.')
                return

        # Delete in a safe-ish order: finance/treasury first, then operational requests.
        # (No FK constraints are defined in these managed=False models, but we keep it logical.)
        targets = [
            ('treasury_rejection_log', TreasuryRejectionLog),
            ('pending_treasury_requests', PendingTreasuryRequest),
            ('treasury_transactions', TreasuryTransaction),
            ('finance_expense_transactions', FinanceExpenseTransaction),
            ('finance_payment_transactions', FinancePaymentTransaction),
            ('finance_request_index', FinanceRequestIndex),
            ('manager_registration_pharmacy', ManagerRegistrationPharmacy),
            ('legal_consultations', LegalConsultation),
            ('certificates', Certificate),
            ('marketing_orders', MarketingOrder),
            ('facility_search_request', FacilitySearchRequest),
            ('engineering_drawing_request', EngineeringDrawingRequest),
            ('pharmacist_registration', PharmacistRegistration),
            ('clinic_medical_center_marketing', ClinicMedicalCenterMarketing),
            ('place_warehouse_marketing', PlaceWarehouseMarketing),
            ('licensed_warehouse_marketing', LicensedWarehouseMarketing),
            ('preliminary_inspection_sale', PreliminaryInspectionSale),
            ('pharmacy_marketing_sale', PharmacyMarketingSale),
            ('pharmacy_licenses', PharmacyLicense),
        ]

        deleted_summary = []
        for label, model in targets:
            try:
                deleted = model.objects.all().delete()[0]
            except Exception as e:
                self.stdout.write(self.style.ERROR(f'Failed deleting {label}: {e}'))
                deleted = 0
            deleted_summary.append((label, deleted))

        self.stdout.write(self.style.SUCCESS('Done. Deleted counts:'))
        for label, n in deleted_summary:
            self.stdout.write(f' - {label}: {n}')

