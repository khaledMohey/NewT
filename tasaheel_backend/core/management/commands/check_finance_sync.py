"""
Diagnose why finance requests don't show in Finances/Reports pages.
Run: python manage.py check_finance_sync
"""
from django.core.management.base import BaseCommand
from django.db import connection
from core.models import (
    Customer, PharmacyLicense, PharmacyMarketingSale, PreliminaryInspectionSale,
    LicensedWarehouseMarketing, PlaceWarehouseMarketing, ClinicMedicalCenterMarketing,
    PharmacistRegistration, EngineeringDrawingRequest, FacilitySearchRequest,
    Certificate, LegalConsultation, MarketingOrder, FinanceRequestIndex,
)
from core.views import _sync_finance_index

SOURCE_COUNTS = [
    ('customers', Customer),
    ('pharmacy_licenses', PharmacyLicense),
    ('pharmacy_marketing_sale', PharmacyMarketingSale),
    ('preliminary_inspection_sale', PreliminaryInspectionSale),
    ('licensed_warehouse_marketing', LicensedWarehouseMarketing),
    ('place_warehouse_marketing', PlaceWarehouseMarketing),
    ('clinic_medical_center_marketing', ClinicMedicalCenterMarketing),
    ('pharmacist_registration', PharmacistRegistration),
    ('engineering_drawing_request', EngineeringDrawingRequest),
    ('facility_search_request', FacilitySearchRequest),
    ('certificate', Certificate),
    ('legal_consultation', LegalConsultation),
    ('marketing_order', MarketingOrder),
]


class Command(BaseCommand):
    help = 'Diagnose finance requests not showing'

    def handle(self, *args, **options):
        self.stdout.write('=' * 50)
        self.stdout.write('Finance sync diagnostic')
        self.stdout.write('=' * 50)

        # 1. Check finance_request_index table
        try:
            count = FinanceRequestIndex.objects.count()
            self.stdout.write(self.style.SUCCESS(f'1. finance_request_index table: OK, records before sync = {count}'))
        except Exception as e:
            self.stdout.write(self.style.ERROR(f'1. finance_request_index table: ERROR - {e}'))
            self.stdout.write(self.style.WARNING('   Fix: run python manage.py init_core_tables'))
            return

        # 2. Source table counts
        total_source = 0
        self.stdout.write('\n2. Source tables (where finance data comes from):')
        for name, model in SOURCE_COUNTS:
            try:
                c = model.objects.count()
                total_source += c
                self.stdout.write(f'   - {name}: {c} records')
            except Exception as e:
                self.stdout.write(self.style.ERROR(f'   - {name}: ERROR - {e}'))

        self.stdout.write(f'\n   Total source records: {total_source}')

        if total_source == 0:
            self.stdout.write(self.style.WARNING('\n   No data in source tables. Data shown in other pages may come from different source.'))
            return

        # 3. Run sync
        self.stdout.write('\n3. Running _sync_finance_index...')
        try:
            _sync_finance_index()
            self.stdout.write(self.style.SUCCESS('   Sync completed OK'))
        except Exception as e:
            self.stdout.write(self.style.ERROR(f'   Sync FAILED: {e}'))
            import traceback
            traceback.print_exc()
            return

        # 4. Count after sync
        count_after = FinanceRequestIndex.objects.count()
        self.stdout.write(f'\n4. finance_request_index after sync: {count_after} records')

        if count_after == 0 and total_source > 0:
            self.stdout.write(self.style.ERROR('\n   PROBLEM: Sync added no records despite source data!'))
            self.stdout.write('   Check FINANCE_MODULES field names (service_value, amount_paid, etc).')
        elif count_after > 0:
            self.stdout.write(self.style.SUCCESS(f'\n   Finance requests ready. If not showing in web, check:'))
            self.stdout.write('   - Branch filter: try "All" (Alkol)')
            self.stdout.write('   - API connection: ensure VITE_API_URL points to backend')
            self.stdout.write('   - Browser console (F12) for errors on /api/core/finance/ requests')
