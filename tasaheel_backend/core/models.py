"""
Models that map to existing PostgreSQL tables created by the Desktop app.
Uses managed=False so Django does not create or alter these tables.
Both Desktop and Web must use the SAME PostgreSQL database.
"""
import uuid
from datetime import timezone
from django.db import models


class UTCDateTimeField(models.DateTimeField):
    """These columns are "timestamp without time zone" holding UTC; unmarked, Django saves them shifted by -3h."""

    def from_db_value(self, value, expression, connection):
        if value is not None and value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value


class Customer(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    client_name = models.CharField(max_length=255, blank=True, null=True)
    national_id = models.CharField(max_length=50, blank=True, null=True)
    phone = models.CharField(max_length=50, blank=True, null=True)
    email = models.CharField(max_length=255, blank=True, null=True)
    job = models.CharField(max_length=255, blank=True, null=True)
    address = models.CharField(max_length=500, blank=True, null=True)
    neighborhood = models.CharField(max_length=255, blank=True, null=True)
    region = models.CharField(max_length=255, blank=True, null=True)
    area1 = models.CharField(max_length=255, blank=True, null=True)
    area2 = models.CharField(max_length=255, blank=True, null=True)
    professional_license = models.CharField(max_length=255, blank=True, null=True)
    general_syndicate_registration = models.CharField(max_length=255, blank=True, null=True)
    branch_syndicate = models.CharField(max_length=255, blank=True, null=True)
    branch_syndicate_registration = models.CharField(max_length=255, blank=True, null=True)
    client_classification = models.CharField(max_length=255, blank=True, null=True)
    graduation_year = models.CharField(max_length=20, blank=True, null=True)
    appointment_position = models.CharField(max_length=255, blank=True, null=True)
    manager_record_before = models.BooleanField(default=False)
    tasaheel_client = models.BooleanField(default=False)
    intrusion_committee = models.BooleanField(default=False)
    notes = models.TextField(blank=True, null=True)
    total_amount = models.DecimalField(max_digits=15, decimal_places=2, default=0)
    paid_amount = models.DecimalField(max_digits=15, decimal_places=2, default=0)
    branch = models.CharField(max_length=20, blank=True, null=True)
    created_by_user_id = models.CharField(max_length=36, blank=True, null=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    updated_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'customers'
        ordering = ['-created_at']


class CustomerPayment(models.Model):
    id = models.AutoField(primary_key=True)
    customer_id = models.CharField(max_length=36, db_column='customer_id')
    amount = models.DecimalField(max_digits=15, decimal_places=2)
    payment_date = UTCDateTimeField()
    details = models.TextField(blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'customer_payments'


class EstablishmentType(models.Model):
    id = models.AutoField(primary_key=True)
    name = models.CharField(max_length=255, unique=True)
    sort_order = models.IntegerField(default=0, null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'establishment_types'


class Establishment(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    establishment_name = models.CharField(max_length=255, blank=True, null=True)
    address = models.CharField(max_length=500, blank=True, null=True)
    location = models.CharField(max_length=500, blank=True, null=True)
    establishment_type = models.CharField(max_length=255, blank=True, null=True)
    establishment_status = models.CharField(max_length=255, blank=True, null=True)
    status_date = models.CharField(max_length=50, blank=True, null=True)
    license_date = models.CharField(max_length=50, blank=True, null=True)
    license_number = models.CharField(max_length=255, blank=True, null=True)
    neighborhood = models.CharField(max_length=255, blank=True, null=True)
    property_owner = models.CharField(max_length=255, blank=True, null=True)
    shop_possession = models.CharField(max_length=255, blank=True, null=True)
    license_holder = models.CharField(max_length=255, blank=True, null=True)
    establishment_manager = models.CharField(max_length=255, blank=True, null=True)
    management_registration_date = models.CharField(max_length=50, blank=True, null=True)
    notes = models.TextField(blank=True, null=True)
    clients_count = models.IntegerField(default=0)
    tasaheel_client = models.BooleanField(default=False)
    branch = models.CharField(max_length=20, blank=True, null=True)
    created_by_user_id = models.CharField(max_length=36, blank=True, null=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    updated_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'establishments'
        ordering = ['-created_at']


class PharmacyLicenseType(models.Model):
    id = models.AutoField(primary_key=True)
    name = models.CharField(max_length=255, unique=True)
    sort_order = models.IntegerField(default=0, null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'pharmacy_license_types'


class OfficeServiceType(models.Model):
    id = models.AutoField(primary_key=True)
    name = models.CharField(max_length=255, unique=True)
    code = models.CharField(max_length=50, unique=True, blank=True, null=True)
    sort_order = models.IntegerField(default=0, null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'office_service_types'


class PharmacyLicense(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    establishment_id = models.CharField(max_length=36, blank=True, null=True)
    license_type = models.CharField(max_length=255, blank=True, null=True)
    client_name = models.CharField(max_length=255, blank=True, null=True)
    client_address = models.CharField(max_length=500, blank=True, null=True)
    client_national_id = models.CharField(max_length=50, blank=True, null=True)
    client_mobile = models.CharField(max_length=50, blank=True, null=True)
    client_email = models.CharField(max_length=255, blank=True, null=True)
    client_job = models.CharField(max_length=255, blank=True, null=True)
    client_role = models.CharField(max_length=255, blank=True, null=True)
    service_value = models.DecimalField(max_digits=15, decimal_places=2, default=0)
    service_expenses = models.DecimalField(max_digits=15, decimal_places=2, default=0)
    net_amount = models.DecimalField(max_digits=15, decimal_places=2, default=0)
    amount_paid = models.DecimalField(max_digits=15, decimal_places=2, default=0)
    proposed_end_date = models.CharField(max_length=50, blank=True, null=True)
    location_data = models.TextField(blank=True, null=True)
    branch = models.CharField(max_length=20, blank=True, null=True)
    created_by_user_id = models.CharField(max_length=36, blank=True, null=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    updated_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'pharmacy_licenses'


class PharmacyMarketingSale(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    customer_id = models.CharField(max_length=36, blank=True, null=True)
    establishment_id = models.CharField(max_length=36, blank=True, null=True)
    client_data = models.TextField(blank=True, null=True)
    establishment_data = models.TextField(blank=True, null=True)
    marketing_data = models.TextField(blank=True, null=True)
    media_json = models.TextField(blank=True, null=True)
    price = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    paid_amount = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    branch = models.CharField(max_length=20, blank=True, null=True)
    created_by_user_id = models.CharField(max_length=36, blank=True, null=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    updated_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'pharmacy_marketing_sale'
        ordering = ['-updated_at']


class PreliminaryInspectionSale(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    client_data = models.TextField(blank=True, null=True)
    pharmacist_data = models.TextField(blank=True, null=True)
    marketing_data = models.TextField(blank=True, null=True)
    media_json = models.TextField(blank=True, null=True)
    price = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    paid_amount = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    branch = models.CharField(max_length=20, blank=True, null=True)
    created_by_user_id = models.CharField(max_length=36, blank=True, null=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    updated_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'preliminary_inspection_sale'
        ordering = ['-updated_at']


class LicensedWarehouseMarketing(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    customer_id = models.CharField(max_length=36, blank=True, null=True)
    establishment_id = models.CharField(max_length=36, blank=True, null=True)
    client_data = models.TextField(blank=True, null=True)
    establishment_data = models.TextField(blank=True, null=True)
    marketing_data = models.TextField(blank=True, null=True)
    media_json = models.TextField(blank=True, null=True)
    price = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    paid_amount = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    branch = models.CharField(max_length=20, blank=True, null=True)
    created_by_user_id = models.CharField(max_length=36, blank=True, null=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    updated_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'licensed_warehouse_marketing'
        ordering = ['-updated_at']


class PlaceWarehouseMarketing(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    client_data = models.TextField(blank=True, null=True)
    marketing_data = models.TextField(blank=True, null=True)
    media_json = models.TextField(blank=True, null=True)
    price = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    paid_amount = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    branch = models.CharField(max_length=20, blank=True, null=True)
    created_by_user_id = models.CharField(max_length=36, blank=True, null=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    updated_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'place_warehouse_marketing'
        ordering = ['-updated_at']


class ClinicMedicalCenterMarketing(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    client_data = models.TextField(blank=True, null=True)
    marketing_data = models.TextField(blank=True, null=True)
    media_json = models.TextField(blank=True, null=True)
    price = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    paid_amount = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    branch = models.CharField(max_length=20, blank=True, null=True)
    created_by_user_id = models.CharField(max_length=36, blank=True, null=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    updated_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'clinic_medical_center_marketing'
        ordering = ['-updated_at']


class PharmacistRegistration(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    registration_type = models.CharField(max_length=50, blank=True, null=True)  # owner, permanent_manager, open_close_manager
    pharmacist_data = models.TextField(blank=True, null=True)
    request_data = models.TextField(blank=True, null=True)
    ownership_data = models.TextField(blank=True, null=True)
    price = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    paid_amount = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    branch = models.CharField(max_length=20, blank=True, null=True)
    created_by_user_id = models.CharField(max_length=36, blank=True, null=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    updated_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'pharmacist_registration'
        ordering = ['-updated_at']


class EngineeringDrawingRequest(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    client_data = models.TextField(blank=True, null=True)
    store_data = models.TextField(blank=True, null=True)
    owner_data = models.TextField(blank=True, null=True)
    media_json = models.TextField(blank=True, null=True)
    price = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    paid_amount = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    branch = models.CharField(max_length=20, blank=True, null=True)
    created_by_user_id = models.CharField(max_length=36, blank=True, null=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    updated_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'engineering_drawing_request'
        ordering = ['-updated_at']


class FacilitySearchRequest(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    search_type = models.CharField(max_length=50, blank=True, null=True)  # owner_pharmacist, permanent_manager, open_close_manager
    client_data = models.TextField(blank=True, null=True)
    store_data = models.TextField(blank=True, null=True)
    holder_data = models.TextField(blank=True, null=True)
    price = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    paid_amount = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    branch = models.CharField(max_length=20, blank=True, null=True)
    created_by_user_id = models.CharField(max_length=36, blank=True, null=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    updated_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'facility_search_request'
        ordering = ['-updated_at']


class EmployeeAccountsProfile(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    employee_id = models.CharField(max_length=50, blank=True, null=True)
    employee_name = models.CharField(max_length=255, blank=True, null=True)
    hourly_rate = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    monthly_hours = models.IntegerField(default=176)
    grace_minutes = models.IntegerField(default=15)
    overtime_normal_multiplier = models.DecimalField(max_digits=5, decimal_places=2, default=1.25)
    overtime_holiday_multiplier = models.DecimalField(max_digits=5, decimal_places=2, default=1.5)
    work_start_hour = models.CharField(max_length=10, blank=True, null=True)
    work_hours_per_day = models.DecimalField(max_digits=5, decimal_places=2, default=8)
    is_active = models.BooleanField(default=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    updated_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'employee_accounts_profiles'
        ordering = ['-updated_at']


class EmployeeAttendanceLog(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    employee_profile_id = models.CharField(max_length=36, blank=True, null=True)
    employee_id = models.CharField(max_length=50, blank=True, null=True)
    employee_name = models.CharField(max_length=255, blank=True, null=True)
    work_date = models.CharField(max_length=20, blank=True, null=True)
    check_in_time = models.CharField(max_length=10, blank=True, null=True)
    check_out_time = models.CharField(max_length=10, blank=True, null=True)
    worked_minutes = models.IntegerField(default=0)
    late_minutes = models.IntegerField(default=0)
    overtime_minutes_normal = models.IntegerField(default=0)
    overtime_minutes_holiday = models.IntegerField(default=0)
    absent_days = models.DecimalField(max_digits=6, decimal_places=2, default=0)
    notes = models.TextField(blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    updated_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'employee_attendance_logs'
        ordering = ['-updated_at']


class EmployeeCompensation(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    employee_profile_id = models.CharField(max_length=36, blank=True, null=True)
    employee_id = models.CharField(max_length=50, blank=True, null=True)
    employee_name = models.CharField(max_length=255, blank=True, null=True)
    comp_date = models.CharField(max_length=20, blank=True, null=True)
    comp_type = models.CharField(max_length=30, blank=True, null=True)  # bonus, addition, deduction, advance
    amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    notes = models.TextField(blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    updated_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'employee_compensations'
        ordering = ['-updated_at']


class EmployeeHoliday(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    holiday_date = models.CharField(max_length=20, blank=True, null=True)
    name = models.CharField(max_length=255, blank=True, null=True)
    is_weekly_off = models.BooleanField(default=False)
    weekday = models.IntegerField(null=True, blank=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    updated_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'employee_holidays'
        ordering = ['-updated_at']


class EmployeeCustodyRecord(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    employee_name = models.CharField(max_length=255, blank=True, null=True)
    amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    purpose = models.TextField(blank=True, null=True)
    custody_date = models.CharField(max_length=20, blank=True, null=True)
    return_date = models.CharField(max_length=20, blank=True, null=True)
    status = models.CharField(max_length=20, blank=True, null=True, default='active')
    branch = models.CharField(max_length=20, blank=True, null=True)
    created_by_user_id = models.CharField(max_length=36, blank=True, null=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    updated_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'employee_custody_records'
        ordering = ['-updated_at']


class EmployeeCustodyAccount(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    employee_profile_id = models.CharField(max_length=36, blank=True, null=True)
    employee_id = models.CharField(max_length=50, blank=True, null=True)
    employee_name = models.CharField(max_length=255, blank=True, null=True)
    branch = models.CharField(max_length=20, blank=True, null=True)
    status = models.CharField(max_length=20, blank=True, null=True, default='open')
    balance = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    total_issued = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    total_settled = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    opened_at = models.CharField(max_length=20, blank=True, null=True)
    closed_at = models.CharField(max_length=20, blank=True, null=True)
    created_by_user_id = models.CharField(max_length=36, blank=True, null=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    updated_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'employee_custody_accounts'
        ordering = ['-updated_at']


class EmployeeCustodyMovement(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    account_id = models.CharField(max_length=36, blank=True, null=True)
    movement_type = models.CharField(max_length=20, blank=True, null=True)
    amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    purpose = models.TextField(blank=True, null=True)
    settlement_notes = models.TextField(blank=True, null=True)
    treasury_transaction_id = models.CharField(max_length=36, blank=True, null=True)
    movement_date = models.CharField(max_length=20, blank=True, null=True)
    branch = models.CharField(max_length=20, blank=True, null=True)
    created_by_user_id = models.CharField(max_length=36, blank=True, null=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    updated_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'employee_custody_movements'
        ordering = ['-movement_date', '-updated_at']


class EmployeePayrollCycle(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    cycle_month = models.CharField(max_length=20, blank=True, null=True)
    period_start = models.CharField(max_length=20, blank=True, null=True)
    period_end = models.CharField(max_length=20, blank=True, null=True)
    is_finalized = models.BooleanField(default=False)
    total_net = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    computed_at = UTCDateTimeField(null=True, blank=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    updated_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'employee_payroll_cycles'
        ordering = ['-updated_at']


class EmployeePayrollLine(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    payroll_cycle_id = models.CharField(max_length=36, blank=True, null=True)
    employee_profile_id = models.CharField(max_length=36, blank=True, null=True)
    employee_id = models.CharField(max_length=50, blank=True, null=True)
    employee_name = models.CharField(max_length=255, blank=True, null=True)
    base_salary = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    overtime_normal = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    overtime_holiday = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    late_deduction = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    absence_deduction = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    manual_additions = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    manual_deductions = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    advances = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    net_salary = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    summary_json = models.TextField(blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    updated_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'employee_payroll_lines'
        ordering = ['-updated_at']


class PendingTreasuryRequest(models.Model):
    """طلبات إيداع/سحب معلقة تحتاج موافقة المحاسب - تظهر لكل الأجهزة عبر السيرفر"""
    id = models.CharField(primary_key=True, max_length=36)
    request_type = models.CharField(max_length=20)  # deposit, withdrawal
    amount = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    category = models.CharField(max_length=255, blank=True, null=True)
    payment_method = models.CharField(max_length=20, blank=True, null=True)  # cash, bank
    notes = models.TextField(blank=True, null=True)
    transaction_date = models.CharField(max_length=20, blank=True, null=True)  # للإيداع
    from_page = models.CharField(max_length=100, blank=True, null=True)  # pharmacy_licenses, etc
    # مصروف من فلوس عميل - نضيف المصروف عند الموافقة فقط (لا نسحب من حساب العميل قبل الموافقة)
    linked_module_key = models.CharField(max_length=100, blank=True, null=True)
    linked_request_id = models.CharField(max_length=36, blank=True, null=True)
    expense_item = models.CharField(max_length=255, blank=True, null=True)
    expense_date = models.CharField(max_length=20, blank=True, null=True)
    expense_notes = models.TextField(blank=True, null=True)
    branch = models.CharField(max_length=20, blank=True, null=True)
    created_by_user_id = models.CharField(max_length=36, blank=True, null=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'pending_treasury_requests'
        ordering = ['-created_at']


class TreasuryRejectionLog(models.Model):
    """سجل رفض طلب إيداع/سحب معلق (يُعرض في صفحة متابعة الطلبات الأصلية)."""
    id = models.CharField(primary_key=True, max_length=36)
    pending_request_id = models.CharField(max_length=36, blank=True, null=True)
    request_type = models.CharField(max_length=20, blank=True, null=True)
    amount = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    category = models.CharField(max_length=255, blank=True, null=True)
    payment_method = models.CharField(max_length=20, blank=True, null=True)
    notes = models.TextField(blank=True, null=True)
    from_page = models.CharField(max_length=100, blank=True, null=True)
    linked_module_key = models.CharField(max_length=100, blank=True, null=True)
    linked_request_id = models.CharField(max_length=36, blank=True, null=True)
    expense_item = models.CharField(max_length=255, blank=True, null=True)
    rejection_reason = models.TextField(blank=True, null=True)
    branch = models.CharField(max_length=20, blank=True, null=True)
    rejected_by_user_id = models.CharField(max_length=36, blank=True, null=True)
    rejected_by_username = models.CharField(max_length=255, blank=True, null=True)
    rejected_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'treasury_rejection_log'
        ordering = ['-rejected_at']


class PaymentAccount(models.Model):
    code = models.CharField(primary_key=True, max_length=10)
    name = models.CharField(max_length=100)
    active = models.BooleanField(default=True)

    class Meta:
        managed = False
        db_table = 'payment_accounts'


class TreasuryTransaction(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    transaction_type = models.CharField(max_length=20, blank=True, null=True)  # deposit, expense
    amount = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    payment_method = models.CharField(max_length=20, blank=True, null=True)  # cash, bank
    section = models.CharField(max_length=100, blank=True, null=True)
    category = models.CharField(max_length=255, blank=True, null=True)
    notes = models.TextField(blank=True, null=True)
    transaction_date = models.CharField(max_length=20, blank=True, null=True)
    balance_after = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    branch = models.CharField(max_length=20, blank=True, null=True)
    created_by_user_id = models.CharField(max_length=36, blank=True, null=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    updated_at = UTCDateTimeField(null=True, blank=True)
    receipt_number = models.CharField(max_length=100, blank=True, null=True)
    status = models.CharField(max_length=20, blank=True, null=True, default='active')

    class Meta:
        managed = False
        db_table = 'treasury_transactions'
        ordering = ['-transaction_date', '-updated_at']


class FinanceRequestIndex(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    module_key = models.CharField(max_length=100)
    request_id = models.CharField(max_length=36)
    title = models.CharField(max_length=255, blank=True, null=True)
    customer_name = models.CharField(max_length=255, blank=True, null=True)
    customer_phone = models.CharField(max_length=100, blank=True, null=True)
    customer_national_id = models.CharField(max_length=100, blank=True, null=True)
    customer_address = models.CharField(max_length=500, blank=True, null=True)
    price = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    paid_amount = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    remaining_amount = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    status = models.CharField(max_length=50, blank=True, null=True)
    branch = models.CharField(max_length=20, blank=True, null=True)
    created_by_user_id = models.CharField(max_length=36, blank=True, null=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    updated_at = UTCDateTimeField(null=True, blank=True)
    extra_payload = models.TextField(blank=True, null=True)
    receipt_number = models.CharField(max_length=100, blank=True, null=True)

    class Meta:
        managed = False
        db_table = 'finance_request_index'
        ordering = ['-updated_at']


class FinancePaymentTransaction(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    module_key = models.CharField(max_length=100)
    request_id = models.CharField(max_length=36)
    amount = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    payment_date = models.CharField(max_length=20, blank=True, null=True)
    method = models.CharField(max_length=100, blank=True, null=True)
    notes = models.TextField(blank=True, null=True)
    branch = models.CharField(max_length=20, blank=True, null=True)
    created_by_user_id = models.CharField(max_length=36, blank=True, null=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    status = models.CharField(max_length=20, blank=True, null=True, default='active')

    class Meta:
        managed = False
        db_table = 'finance_payment_transactions'
        ordering = ['-payment_date', '-created_at']


class MarketingOrder(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    order_type = models.CharField(max_length=50, blank=True, null=True)
    client_data = models.TextField(blank=True, null=True)
    establishment_data = models.TextField(blank=True, null=True)
    order_data = models.TextField(blank=True, null=True)
    price = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    service_expenses = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    net_amount = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    paid_amount = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    branch = models.CharField(max_length=20, blank=True, null=True)
    created_by_user_id = models.CharField(max_length=36, blank=True, null=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    updated_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'marketing_orders'
        ordering = ['-updated_at']


class FinanceExpenseTransaction(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    module_key = models.CharField(max_length=100)
    request_id = models.CharField(max_length=36)
    amount = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    expense_item = models.CharField(max_length=255, blank=True, null=True)
    notes = models.TextField(blank=True, null=True)
    expense_date = models.CharField(max_length=20, blank=True, null=True)
    branch = models.CharField(max_length=20, blank=True, null=True)
    created_by_user_id = models.CharField(max_length=36, blank=True, null=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    status = models.CharField(max_length=20, blank=True, null=True, default='active')

    class Meta:
        managed = False
        db_table = 'finance_expense_transactions'
        ordering = ['-expense_date', '-created_at']


class Certificate(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    certificate_type = models.CharField(max_length=50, blank=True, null=True)
    client_data = models.TextField(blank=True, null=True)
    establishment_data = models.TextField(blank=True, null=True)
    form_data = models.TextField(blank=True, null=True)
    price = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    paid_amount = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    branch = models.CharField(max_length=20, blank=True, null=True)
    created_by_user_id = models.CharField(max_length=36, blank=True, null=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    updated_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'certificates'
        ordering = ['-updated_at']


class LegalConsultation(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    consultation_type = models.CharField(max_length=50, blank=True, null=True)
    client_data = models.TextField(blank=True, null=True)
    establishment_data = models.TextField(blank=True, null=True)
    form_data = models.TextField(blank=True, null=True)
    price = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    service_expenses = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    net_amount = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    paid_amount = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    branch = models.CharField(max_length=20, blank=True, null=True)
    created_by_user_id = models.CharField(max_length=36, blank=True, null=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    updated_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'legal_consultations'
        ordering = ['-updated_at']


class ManagerRegistrationPharmacy(models.Model):
    """تسجيل مدير للصيدليات - يظهر في التنبيهات قبل التاريخ المطلوب بـ 5 أيام"""
    id = models.CharField(primary_key=True, max_length=36)
    form_data = models.TextField(blank=True, null=True)  # JSON: owner_name, pharmacy_name, pharmacy_address, service_type, salary, notes, establishment_id
    manager_needed_date = models.CharField(max_length=20, blank=True, null=True)  # YYYY-MM-DD
    branch = models.CharField(max_length=20, blank=True, null=True)
    created_by_user_id = models.CharField(max_length=36, blank=True, null=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    updated_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'manager_registration_pharmacy'
        ordering = ['-created_at']


class InventoryProduct(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    name = models.CharField(max_length=500)
    sku = models.CharField(max_length=255, blank=True, null=True)
    unit = models.CharField(max_length=50, blank=True, null=True)
    default_unit_sale_price = models.DecimalField(max_digits=18, decimal_places=4, default=0)
    branch = models.CharField(max_length=20, blank=True, null=True)
    created_by_user_id = models.CharField(max_length=36, blank=True, null=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    updated_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'inventory_products'


class InventoryLot(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    product_id = models.CharField(max_length=36)
    qty_initial = models.DecimalField(max_digits=18, decimal_places=4, default=0)
    qty_remaining = models.DecimalField(max_digits=18, decimal_places=4, default=0)
    unit_purchase_price = models.DecimalField(max_digits=18, decimal_places=4, default=0)
    lot_date = models.CharField(max_length=20, blank=True, null=True)
    notes = models.TextField(blank=True, null=True)
    branch = models.CharField(max_length=20, blank=True, null=True)
    created_by_user_id = models.CharField(max_length=36, blank=True, null=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    updated_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'inventory_lots'


class InventorySale(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    status = models.CharField(max_length=20, default='pending')
    total_sale = models.DecimalField(max_digits=18, decimal_places=4, default=0)
    total_fifo_cost = models.DecimalField(max_digits=18, decimal_places=4, default=0)
    profit = models.DecimalField(max_digits=18, decimal_places=4, default=0)
    payment_method = models.CharField(max_length=20, blank=True, null=True)
    notes = models.TextField(blank=True, null=True)
    sale_date = models.CharField(max_length=20, blank=True, null=True)
    branch = models.CharField(max_length=20, blank=True, null=True)
    rejection_reason = models.TextField(blank=True, null=True)
    created_by_user_id = models.CharField(max_length=36, blank=True, null=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)
    updated_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'inventory_sales'


class InventorySaleLine(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    sale_id = models.CharField(max_length=36)
    product_id = models.CharField(max_length=36)
    qty = models.DecimalField(max_digits=18, decimal_places=4, default=0)
    unit_sale_price = models.DecimalField(max_digits=18, decimal_places=4, default=0)
    line_total = models.DecimalField(max_digits=18, decimal_places=4, default=0)
    fifo_cost_total = models.DecimalField(max_digits=18, decimal_places=4, default=0)
    created_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'inventory_sale_lines'


class InventoryDailyClosing(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    closing_date = models.CharField(max_length=20)
    branch = models.CharField(max_length=20, blank=True, null=True)
    total_sales = models.DecimalField(max_digits=18, decimal_places=4, default=0)
    total_profit = models.DecimalField(max_digits=18, decimal_places=4, default=0)
    total_cogs = models.DecimalField(max_digits=18, decimal_places=4, default=0)
    sales_count = models.IntegerField(default=0)
    notes = models.TextField(blank=True, null=True)
    closed_at = UTCDateTimeField(null=True, blank=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)

    class Meta:
        managed = False
        db_table = 'inventory_daily_closings'


class OfficeWarehouseItem(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    name = models.CharField(max_length=255, unique=True)
    sale_price = models.DecimalField(max_digits=18, decimal_places=4, default=0)
    created_at = UTCDateTimeField(null=True, blank=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)

    class Meta:
        managed = False
        db_table = 'office_warehouse_items'


class OfficeWarehouseLot(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    item_id = models.CharField(max_length=36)
    qty_in = models.DecimalField(max_digits=18, decimal_places=4, default=0)
    qty_remaining = models.DecimalField(max_digits=18, decimal_places=4, default=0)
    unit_cost = models.DecimalField(max_digits=18, decimal_places=4, default=0)
    received_at = models.CharField(max_length=20, blank=True, null=True)
    notes = models.TextField(blank=True, null=True)
    created_by_user_id = models.CharField(max_length=36, blank=True, null=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'office_warehouse_lots'


class OfficeWarehouseIssue(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    request_id = models.CharField(max_length=36)
    item_id = models.CharField(max_length=36)
    lot_id = models.CharField(max_length=36)
    qty = models.DecimalField(max_digits=18, decimal_places=4, default=0)
    unit_cost = models.DecimalField(max_digits=18, decimal_places=4, default=0)
    created_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'office_warehouse_issues'


class OfficeWarehouseMovement(models.Model):
    id = models.CharField(primary_key=True, max_length=36)
    item_id = models.CharField(max_length=36, blank=True, null=True)
    movement_type = models.CharField(max_length=12)
    qty = models.DecimalField(max_digits=18, decimal_places=4, default=0)
    unit_cost = models.DecimalField(max_digits=18, decimal_places=4, default=0)
    total_cost = models.DecimalField(max_digits=18, decimal_places=4, default=0)
    request_id = models.CharField(max_length=36, blank=True, null=True)
    notes = models.TextField(blank=True, null=True)
    created_by_username = models.CharField(max_length=255, blank=True, null=True)
    created_at = UTCDateTimeField(null=True, blank=True)

    class Meta:
        managed = False
        db_table = 'office_warehouse_movements'
