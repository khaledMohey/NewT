"""
إنشاء جداول core إذا لم تكن موجودة (للعمل مع SQLite أو PostgreSQL).
"""
from django.core.management.base import BaseCommand
from django.db import connection

from sync import change_log


def run_sql(cursor, sql, params=None):
    try:
        cursor.execute(sql, params or [])
    except Exception as e:
        if 'already exists' not in str(e).lower() and 'duplicate' not in str(e).lower():
            print(f'Warning: {e}')


class Command(BaseCommand):
    help = 'إنشاء جداول core إذا لم تكن موجودة'

    def handle(self, *args, **options):
        vendor = connection.vendor
        with connection.cursor() as cursor:
            if vendor == 'sqlite':
                self._create_sqlite(cursor)
            else:
                self._create_postgres(cursor)
                change_log.install(cursor)
            run_sql(cursor, 'CREATE TABLE IF NOT EXISTS payment_accounts (code VARCHAR(10) PRIMARY KEY, name VARCHAR(100) NOT NULL, active BOOLEAN NOT NULL DEFAULT TRUE)')
        self.stdout.write(self.style.SUCCESS('Done. Tables created.'))

    def _create_sqlite(self, cursor):
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS customers (
                id VARCHAR(36) PRIMARY KEY,
                client_name VARCHAR(255),
                national_id VARCHAR(50),
                phone VARCHAR(50),
                email VARCHAR(255),
                job VARCHAR(255),
                address VARCHAR(500),
                neighborhood VARCHAR(255),
                region VARCHAR(255),
                area1 VARCHAR(255),
                area2 VARCHAR(255),
                professional_license VARCHAR(255),
                general_syndicate_registration VARCHAR(255),
                branch_syndicate VARCHAR(255),
                branch_syndicate_registration VARCHAR(255),
                client_classification VARCHAR(255),
                graduation_year VARCHAR(20),
                appointment_position VARCHAR(255),
                manager_record_before INTEGER DEFAULT 0,
                tasaheel_client INTEGER DEFAULT 0,
                intrusion_committee INTEGER DEFAULT 0,
                notes TEXT,
                total_amount REAL DEFAULT 0,
                paid_amount REAL DEFAULT 0,
                created_at DATETIME,
                updated_at DATETIME
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS customer_payments (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                customer_id VARCHAR(36) NOT NULL,
                amount REAL NOT NULL,
                payment_date DATETIME NOT NULL,
                details TEXT,
                created_at DATETIME,
                FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS establishment_types (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name VARCHAR(255) UNIQUE NOT NULL,
                sort_order INTEGER DEFAULT 0
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS establishments (
                id VARCHAR(36) PRIMARY KEY,
                establishment_name VARCHAR(255),
                address VARCHAR(500),
                location VARCHAR(500),
                establishment_type VARCHAR(255),
                establishment_status VARCHAR(255),
                status_date VARCHAR(50),
                license_date VARCHAR(50),
                license_number VARCHAR(255),
                neighborhood VARCHAR(255),
                property_owner VARCHAR(255),
                shop_possession VARCHAR(255),
                license_holder VARCHAR(255),
                establishment_manager VARCHAR(255),
                management_registration_date VARCHAR(50),
                notes TEXT,
                clients_count INTEGER DEFAULT 0,
                tasaheel_client INTEGER DEFAULT 0,
                created_at DATETIME,
                updated_at DATETIME
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS pharmacy_license_types (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name VARCHAR(255) UNIQUE NOT NULL,
                sort_order INTEGER DEFAULT 0
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS office_service_types (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name VARCHAR(255) UNIQUE NOT NULL,
                code VARCHAR(50) UNIQUE,
                sort_order INTEGER DEFAULT 0
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS pharmacy_licenses (
                id VARCHAR(36) PRIMARY KEY,
                establishment_id VARCHAR(36),
                license_type VARCHAR(255),
                client_name VARCHAR(255),
                client_address VARCHAR(500),
                client_national_id VARCHAR(50),
                client_mobile VARCHAR(50),
                client_email VARCHAR(255),
                client_job VARCHAR(255),
                client_role VARCHAR(255),
                service_value REAL DEFAULT 0,
                service_expenses REAL DEFAULT 0,
                net_amount REAL DEFAULT 0,
                amount_paid REAL DEFAULT 0,
                proposed_end_date VARCHAR(50),
                location_data TEXT,
                created_at DATETIME,
                updated_at DATETIME
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS pharmacy_marketing_sale (
                id VARCHAR(36) PRIMARY KEY,
                customer_id VARCHAR(36),
                establishment_id VARCHAR(36),
                client_data TEXT,
                establishment_data TEXT,
                marketing_data TEXT,
                media_json TEXT,
                price REAL DEFAULT 0,
                paid_amount REAL DEFAULT 0,
                created_at DATETIME,
                updated_at DATETIME
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS preliminary_inspection_sale (
                id VARCHAR(36) PRIMARY KEY,
                client_data TEXT,
                pharmacist_data TEXT,
                marketing_data TEXT,
                media_json TEXT,
                price REAL DEFAULT 0,
                paid_amount REAL DEFAULT 0,
                created_at DATETIME,
                updated_at DATETIME
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS licensed_warehouse_marketing (
                id VARCHAR(36) PRIMARY KEY,
                customer_id VARCHAR(36),
                establishment_id VARCHAR(36),
                client_data TEXT,
                establishment_data TEXT,
                marketing_data TEXT,
                media_json TEXT,
                price REAL DEFAULT 0,
                paid_amount REAL DEFAULT 0,
                created_at DATETIME,
                updated_at DATETIME
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS place_warehouse_marketing (
                id VARCHAR(36) PRIMARY KEY,
                client_data TEXT,
                marketing_data TEXT,
                media_json TEXT,
                price REAL DEFAULT 0,
                paid_amount REAL DEFAULT 0,
                created_at DATETIME,
                updated_at DATETIME
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS clinic_medical_center_marketing (
                id VARCHAR(36) PRIMARY KEY,
                client_data TEXT,
                marketing_data TEXT,
                media_json TEXT,
                price REAL DEFAULT 0,
                paid_amount REAL DEFAULT 0,
                created_at DATETIME,
                updated_at DATETIME
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS pharmacist_registration (
                id VARCHAR(36) PRIMARY KEY,
                registration_type VARCHAR(50),
                pharmacist_data TEXT,
                request_data TEXT,
                ownership_data TEXT,
                price REAL DEFAULT 0,
                paid_amount REAL DEFAULT 0,
                created_at DATETIME,
                updated_at DATETIME
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS engineering_drawing_request (
                id VARCHAR(36) PRIMARY KEY,
                client_data TEXT,
                store_data TEXT,
                owner_data TEXT,
                media_json TEXT,
                price REAL DEFAULT 0,
                paid_amount REAL DEFAULT 0,
                created_at DATETIME,
                updated_at DATETIME
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS marketing_orders (
                id VARCHAR(36) PRIMARY KEY,
                order_type VARCHAR(50),
                client_data TEXT,
                establishment_data TEXT,
                order_data TEXT,
                price REAL DEFAULT 0,
                service_expenses REAL DEFAULT 0,
                net_amount REAL DEFAULT 0,
                paid_amount REAL DEFAULT 0,
                created_at DATETIME,
                updated_at DATETIME
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS certificates (
                id VARCHAR(36) PRIMARY KEY,
                certificate_type VARCHAR(50),
                client_data TEXT,
                establishment_data TEXT,
                form_data TEXT,
                price REAL DEFAULT 0,
                paid_amount REAL DEFAULT 0,
                created_at DATETIME,
                updated_at DATETIME
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS legal_consultations (
                id VARCHAR(36) PRIMARY KEY,
                consultation_type VARCHAR(50),
                client_data TEXT,
                establishment_data TEXT,
                form_data TEXT,
                price REAL DEFAULT 0,
                service_expenses REAL DEFAULT 0,
                net_amount REAL DEFAULT 0,
                paid_amount REAL DEFAULT 0,
                created_at DATETIME,
                updated_at DATETIME
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS facility_search_request (
                id VARCHAR(36) PRIMARY KEY,
                search_type VARCHAR(50),
                client_data TEXT,
                store_data TEXT,
                holder_data TEXT,
                price REAL DEFAULT 0,
                paid_amount REAL DEFAULT 0,
                created_at DATETIME,
                updated_at DATETIME
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS employee_accounts_profiles (
                id VARCHAR(36) PRIMARY KEY,
                employee_id VARCHAR(50),
                employee_name VARCHAR(255),
                hourly_rate DECIMAL(12,2) DEFAULT 0,
                monthly_hours INTEGER DEFAULT 176,
                grace_minutes INTEGER DEFAULT 15,
                overtime_normal_multiplier DECIMAL(5,2) DEFAULT 1.25,
                overtime_holiday_multiplier DECIMAL(5,2) DEFAULT 1.5,
                work_start_hour VARCHAR(10),
                work_hours_per_day DECIMAL(5,2) DEFAULT 8,
                is_active BOOLEAN DEFAULT true,
                created_at DATETIME,
                updated_at DATETIME
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS employee_attendance_logs (
                id VARCHAR(36) PRIMARY KEY,
                employee_profile_id VARCHAR(36),
                employee_id VARCHAR(50),
                employee_name VARCHAR(255),
                work_date VARCHAR(20),
                check_in_time VARCHAR(10),
                check_out_time VARCHAR(10),
                worked_minutes INTEGER DEFAULT 0,
                late_minutes INTEGER DEFAULT 0,
                overtime_minutes_normal INTEGER DEFAULT 0,
                overtime_minutes_holiday INTEGER DEFAULT 0,
                absent_days DECIMAL(6,2) DEFAULT 0,
                notes TEXT,
                created_at DATETIME,
                updated_at DATETIME
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS employee_compensations (
                id VARCHAR(36) PRIMARY KEY,
                employee_profile_id VARCHAR(36),
                employee_id VARCHAR(50),
                employee_name VARCHAR(255),
                comp_date VARCHAR(20),
                comp_type VARCHAR(30),
                amount DECIMAL(12,2) DEFAULT 0,
                notes TEXT,
                created_at DATETIME,
                updated_at DATETIME
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS employee_holidays (
                id VARCHAR(36) PRIMARY KEY,
                holiday_date VARCHAR(20),
                name VARCHAR(255),
                is_weekly_off BOOLEAN DEFAULT false,
                weekday INTEGER,
                created_at DATETIME,
                updated_at DATETIME
            )
        ''')
        run_sql(cursor, '''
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
                created_at DATETIME,
                updated_at DATETIME
            )
        ''')
        run_sql(cursor, '''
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
                created_at DATETIME,
                updated_at DATETIME
            )
        ''')
        run_sql(cursor, '''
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
                created_at DATETIME,
                updated_at DATETIME
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS employee_payroll_cycles (
                id VARCHAR(36) PRIMARY KEY,
                cycle_month VARCHAR(20),
                period_start VARCHAR(20),
                period_end VARCHAR(20),
                is_finalized BOOLEAN DEFAULT false,
                total_net DECIMAL(14,2) DEFAULT 0,
                computed_at DATETIME,
                created_at DATETIME,
                updated_at DATETIME
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS employee_payroll_lines (
                id VARCHAR(36) PRIMARY KEY,
                payroll_cycle_id VARCHAR(36),
                employee_profile_id VARCHAR(36),
                employee_id VARCHAR(50),
                employee_name VARCHAR(255),
                base_salary DECIMAL(14,2) DEFAULT 0,
                overtime_normal DECIMAL(14,2) DEFAULT 0,
                overtime_holiday DECIMAL(14,2) DEFAULT 0,
                late_deduction DECIMAL(14,2) DEFAULT 0,
                absence_deduction DECIMAL(14,2) DEFAULT 0,
                manual_additions DECIMAL(14,2) DEFAULT 0,
                manual_deductions DECIMAL(14,2) DEFAULT 0,
                advances DECIMAL(14,2) DEFAULT 0,
                net_salary DECIMAL(14,2) DEFAULT 0,
                summary_json TEXT,
                created_at DATETIME,
                updated_at DATETIME
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS treasury_transactions (
                id VARCHAR(36) PRIMARY KEY,
                transaction_type VARCHAR(20),
                amount DECIMAL(14,2) DEFAULT 0,
                section VARCHAR(100),
                category VARCHAR(255),
                notes TEXT,
                transaction_date VARCHAR(20),
                balance_after DECIMAL(14,2) DEFAULT 0,
                created_at DATETIME,
                updated_at DATETIME
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS pending_treasury_requests (
                id VARCHAR(36) PRIMARY KEY,
                request_type VARCHAR(20) NOT NULL,
                amount DECIMAL(14,2) DEFAULT 0,
                category VARCHAR(255),
                payment_method VARCHAR(20),
                notes TEXT,
                transaction_date VARCHAR(20),
                from_page VARCHAR(100),
                branch VARCHAR(20),
                created_by_user_id VARCHAR(36),
                created_by_username VARCHAR(255),
                created_at DATETIME
            )
        ''')
        run_sql(cursor, '''CREATE TABLE IF NOT EXISTS finance_request_index (
            id VARCHAR(36) PRIMARY KEY,
            module_key VARCHAR(100),
            request_id VARCHAR(36),
            title VARCHAR(255),
            customer_name VARCHAR(255),
            customer_phone VARCHAR(100),
            customer_national_id VARCHAR(100),
            customer_address VARCHAR(500),
            price REAL DEFAULT 0,
            paid_amount REAL DEFAULT 0,
            remaining_amount REAL DEFAULT 0,
            status VARCHAR(50),
            created_at DATETIME,
            updated_at DATETIME
        )''')
        run_sql(cursor, '''CREATE TABLE IF NOT EXISTS finance_payment_transactions (
            id VARCHAR(36) PRIMARY KEY,
            module_key VARCHAR(100),
            request_id VARCHAR(36),
            amount REAL DEFAULT 0,
            payment_date VARCHAR(20),
            method VARCHAR(100),
            notes TEXT,
            created_at DATETIME
        )''')
        run_sql(cursor, '''CREATE TABLE IF NOT EXISTS finance_expense_transactions (
            id VARCHAR(36) PRIMARY KEY,
            module_key VARCHAR(100),
            request_id VARCHAR(36),
            amount REAL DEFAULT 0,
            expense_item VARCHAR(255),
            notes TEXT,
            expense_date VARCHAR(20),
            created_at DATETIME
        )''')
        run_sql(cursor, '''CREATE TABLE IF NOT EXISTS alerts_dismissed (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            module_key VARCHAR(100) NOT NULL,
            record_id VARCHAR(36) NOT NULL,
            dismissed_at DATETIME,
            UNIQUE(module_key, record_id)
        )''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS manager_registration_pharmacy (
                id VARCHAR(36) PRIMARY KEY,
                form_data TEXT,
                manager_needed_date VARCHAR(20),
                branch VARCHAR(20),
                created_by_user_id VARCHAR(36),
                created_by_username VARCHAR(255),
                created_at DATETIME,
                updated_at DATETIME
            )
        ''')
        # Backward compatibility for existing DBs
        for table in ['pharmacy_marketing_sale', 'preliminary_inspection_sale', 'licensed_warehouse_marketing', 'place_warehouse_marketing', 'clinic_medical_center_marketing', 'pharmacist_registration', 'engineering_drawing_request', 'facility_search_request']:
            run_sql(cursor, f'ALTER TABLE {table} ADD COLUMN price REAL DEFAULT 0')
            run_sql(cursor, f'ALTER TABLE {table} ADD COLUMN paid_amount REAL DEFAULT 0')
        run_sql(cursor, 'ALTER TABLE pharmacy_licenses ADD COLUMN service_expenses REAL DEFAULT 0')
        run_sql(cursor, 'ALTER TABLE pharmacy_licenses ADD COLUMN net_amount REAL DEFAULT 0')
        run_sql(cursor, 'ALTER TABLE legal_consultations ADD COLUMN service_expenses REAL DEFAULT 0')
        run_sql(cursor, 'ALTER TABLE legal_consultations ADD COLUMN net_amount REAL DEFAULT 0')
        for mo_col in ['service_expenses', 'net_amount']:
            try:
                run_sql(cursor, f'ALTER TABLE marketing_orders ADD COLUMN {mo_col} REAL DEFAULT 0')
            except Exception:
                pass
        try:
            run_sql(cursor, '''UPDATE marketing_orders SET net_amount =
                (CASE WHEN IFNULL(price,0) - IFNULL(service_expenses,0) > 0 THEN IFNULL(price,0) - IFNULL(service_expenses,0) ELSE 0 END)
                WHERE IFNULL(net_amount,0) = 0''')
        except Exception:
            pass
        for col, typ in [('customer_phone', 'VARCHAR(100)'), ('customer_national_id', 'VARCHAR(100)'), ('customer_address', 'VARCHAR(500)'), ('receipt_number', 'VARCHAR(100)')]:
            try:
                run_sql(cursor, f'ALTER TABLE finance_request_index ADD COLUMN {col} {typ}')
            except Exception:
                pass
        try:
            run_sql(cursor, 'ALTER TABLE finance_request_index ADD COLUMN extra_payload TEXT')
        except Exception:
            pass
        for table in ['finance_request_index', 'finance_payment_transactions', 'finance_expense_transactions', 'treasury_transactions']:
            run_sql(cursor, f'ALTER TABLE {table} ADD COLUMN branch VARCHAR(20)')
            run_sql(cursor, f'ALTER TABLE {table} ADD COLUMN created_by_user_id VARCHAR(36)')
            run_sql(cursor, f'ALTER TABLE {table} ADD COLUMN created_by_username VARCHAR(255)')
        try:
            run_sql(cursor, 'ALTER TABLE treasury_transactions ADD COLUMN payment_method VARCHAR(20)')
        except Exception:
            pass
        try:
            run_sql(cursor, 'ALTER TABLE treasury_transactions ADD COLUMN section VARCHAR(100)')
        except Exception:
            pass
        try:
            run_sql(cursor, 'ALTER TABLE treasury_transactions ADD COLUMN receipt_number VARCHAR(100)')
        except Exception:
            pass
        for table in ['treasury_transactions', 'finance_payment_transactions', 'finance_expense_transactions']:
            try:
                run_sql(cursor, f"ALTER TABLE {table} ADD COLUMN status VARCHAR(20) DEFAULT 'active'")
            except Exception:
                pass
        for name, table in [('idx_fpt_module_request', 'finance_payment_transactions'), ('idx_fri_module_request', 'finance_request_index')]:
            run_sql(cursor, f'CREATE INDEX IF NOT EXISTS {name} ON {table} (module_key, request_id)')
        for col, typ in [('linked_module_key', 'VARCHAR(100)'), ('linked_request_id', 'VARCHAR(36)'), ('expense_item', 'VARCHAR(255)'), ('expense_date', 'VARCHAR(20)'), ('expense_notes', 'TEXT')]:
            try:
                run_sql(cursor, f'ALTER TABLE pending_treasury_requests ADD COLUMN {col} {typ}')
            except Exception:
                pass
        run_sql(cursor, '''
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
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS inventory_products (
                id VARCHAR(36) PRIMARY KEY,
                name TEXT NOT NULL,
                sku VARCHAR(255),
                unit VARCHAR(50),
                default_unit_sale_price REAL DEFAULT 0,
                branch VARCHAR(20),
                created_at TIMESTAMP,
                updated_at TIMESTAMP,
                created_by_user_id VARCHAR(36),
                created_by_username VARCHAR(255)
            )
        ''')
        try:
            run_sql(cursor, 'ALTER TABLE inventory_products ADD COLUMN default_unit_sale_price REAL DEFAULT 0')
        except Exception:
            pass
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS inventory_lots (
                id VARCHAR(36) PRIMARY KEY,
                product_id VARCHAR(36) NOT NULL,
                qty_initial REAL NOT NULL,
                qty_remaining REAL NOT NULL,
                unit_purchase_price REAL NOT NULL,
                lot_date VARCHAR(20),
                notes TEXT,
                branch VARCHAR(20),
                created_at TIMESTAMP,
                updated_at TIMESTAMP,
                created_by_user_id VARCHAR(36),
                created_by_username VARCHAR(255)
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS inventory_sales (
                id VARCHAR(36) PRIMARY KEY,
                status VARCHAR(20) NOT NULL DEFAULT 'pending',
                total_sale REAL DEFAULT 0,
                total_fifo_cost REAL DEFAULT 0,
                profit REAL DEFAULT 0,
                payment_method VARCHAR(20),
                notes TEXT,
                sale_date VARCHAR(20),
                branch VARCHAR(20),
                rejection_reason TEXT,
                created_at TIMESTAMP,
                updated_at TIMESTAMP,
                created_by_user_id VARCHAR(36),
                created_by_username VARCHAR(255)
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS inventory_sale_lines (
                id VARCHAR(36) PRIMARY KEY,
                sale_id VARCHAR(36) NOT NULL,
                product_id VARCHAR(36) NOT NULL,
                qty REAL NOT NULL,
                unit_sale_price REAL NOT NULL,
                line_total REAL DEFAULT 0,
                fifo_cost_total REAL DEFAULT 0,
                created_at TIMESTAMP
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS inventory_daily_closings (
                id VARCHAR(36) PRIMARY KEY,
                closing_date VARCHAR(20) NOT NULL,
                branch VARCHAR(20),
                total_sales REAL DEFAULT 0,
                total_profit REAL DEFAULT 0,
                total_cogs REAL DEFAULT 0,
                sales_count INTEGER DEFAULT 0,
                notes TEXT,
                closed_at TIMESTAMP,
                created_by_username VARCHAR(255)
            )
        ''')
        for table in ['pharmacy_marketing_sale', 'preliminary_inspection_sale', 'licensed_warehouse_marketing', 'place_warehouse_marketing', 'clinic_medical_center_marketing', 'pharmacist_registration', 'engineering_drawing_request', 'facility_search_request', 'marketing_orders', 'certificates', 'legal_consultations']:
            try:
                run_sql(cursor, f'ALTER TABLE {table} ADD COLUMN branch VARCHAR(20)')
            except Exception:
                pass
            try:
                run_sql(cursor, f'ALTER TABLE {table} ADD COLUMN created_by_user_id VARCHAR(36)')
            except Exception:
                pass
            try:
                run_sql(cursor, f'ALTER TABLE {table} ADD COLUMN created_by_username VARCHAR(255)')
            except Exception:
                pass
        for table in ['customers', 'establishments', 'pharmacy_licenses']:
            try:
                run_sql(cursor, f'ALTER TABLE {table} ADD COLUMN branch VARCHAR(20)')
            except Exception:
                pass
            try:
                run_sql(cursor, f'ALTER TABLE {table} ADD COLUMN created_by_user_id VARCHAR(36)')
            except Exception:
                pass
            try:
                run_sql(cursor, f'ALTER TABLE {table} ADD COLUMN created_by_username VARCHAR(255)')
            except Exception:
                pass
        for col in ['region', 'area1', 'area2']:
            try:
                run_sql(cursor, f'ALTER TABLE customers ADD COLUMN {col} VARCHAR(255)')
            except Exception:
                pass
        try:
            run_sql(cursor, 'ALTER TABLE office_service_types ADD COLUMN code VARCHAR(50)')
        except Exception:
            pass
        # Migration: rename pharmacy license types
        try:
            run_sql(cursor, "UPDATE pharmacy_license_types SET name='صيدلية عامة' WHERE name='صيدليات عامة'")
            run_sql(cursor, "UPDATE pharmacy_license_types SET name='عيادة تخصصية' WHERE name='عيادة البولي'")
            run_sql(cursor, "UPDATE pharmacy_license_types SET name='مركز طبي متخصص' WHERE name='مركز طبي'")
            for name, so in [('صيدلية عامة', 0), ('محل خزن تابع صيدلية', 1), ('صيدلية خاصة بمستشفى', 2), ('مخازن', 3), ('ملحق تابع مخزن ادوية', 4), ('عيادة خاصة', 5), ('عيادة تخصصية', 6), ('مركز طبي متخصص', 7), ('مستشفى', 8)]:
                run_sql(cursor, "UPDATE pharmacy_license_types SET sort_order=? WHERE name=?", [so, name])
            for name in ['محل خزن تابع صيدلية', 'ملحق تابع مخزن ادوية']:
                run_sql(cursor, "INSERT OR IGNORE INTO pharmacy_license_types (name, sort_order) VALUES (?, 99)", [name])
            run_sql(cursor, "UPDATE pharmacy_licenses SET license_type='صيدلية عامة' WHERE license_type='صيدليات عامة'")
            run_sql(cursor, "UPDATE pharmacy_licenses SET license_type='عيادة تخصصية' WHERE license_type='عيادة البولي'")
            run_sql(cursor, "UPDATE pharmacy_licenses SET license_type='مركز طبي متخصص' WHERE license_type='مركز طبي'")
        except Exception:
            pass
        office_defaults = [
            ('حجز مواعيد', 'OFF-001', 0), ('عمل اكونت', 'OFF-002', 1), ('شهاده خبره', 'OFF-003', 2),
            ('فواتير توفيق اوضاع', 'OFF-004', 3), ('اعتماد الرسم', 'OFF-005', 4), ('رسم هندسى', 'OFF-006', 5),
            ('معاينه رسم هندسى', 'OFF-007', 6), ('خدمه قياس 100م', 'OFF-008', 7), ('تصوير', 'OFF-009', 8),
            ('دفاتر', 'OFF-010', 9), ('ترمومتر', 'OFF-011', 10), ('تجهيز النظام الالكترونى', 'OFF-012', 11),
        ]
        for name, code, so in office_defaults:
            try:
                run_sql(cursor, "INSERT OR IGNORE INTO office_service_types (name, code, sort_order) VALUES (?, ?, ?)", [name, code, so])
            except Exception:
                pass

    def _create_postgres(self, cursor):
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS customers (
                id VARCHAR(36) PRIMARY KEY,
                client_name VARCHAR(255),
                national_id VARCHAR(50),
                phone VARCHAR(50),
                email VARCHAR(255),
                job VARCHAR(255),
                address VARCHAR(500),
                neighborhood VARCHAR(255),
                region VARCHAR(255),
                area1 VARCHAR(255),
                area2 VARCHAR(255),
                professional_license VARCHAR(255),
                general_syndicate_registration VARCHAR(255),
                branch_syndicate VARCHAR(255),
                branch_syndicate_registration VARCHAR(255),
                client_classification VARCHAR(255),
                graduation_year VARCHAR(20),
                appointment_position VARCHAR(255),
                manager_record_before BOOLEAN DEFAULT false,
                tasaheel_client BOOLEAN DEFAULT false,
                intrusion_committee BOOLEAN DEFAULT false,
                notes TEXT,
                total_amount DECIMAL(15,2) DEFAULT 0,
                paid_amount DECIMAL(15,2) DEFAULT 0,
                created_at TIMESTAMP,
                updated_at TIMESTAMP
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS customer_payments (
                id SERIAL PRIMARY KEY,
                customer_id VARCHAR(36) NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
                amount DECIMAL(15,2) NOT NULL,
                payment_date TIMESTAMP NOT NULL,
                details TEXT,
                created_at TIMESTAMP
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS establishment_types (
                id SERIAL PRIMARY KEY,
                name VARCHAR(255) UNIQUE NOT NULL,
                sort_order INTEGER DEFAULT 0
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS establishments (
                id VARCHAR(36) PRIMARY KEY,
                establishment_name VARCHAR(255),
                address VARCHAR(500),
                location VARCHAR(500),
                establishment_type VARCHAR(255),
                establishment_status VARCHAR(255),
                status_date VARCHAR(50),
                license_date VARCHAR(50),
                license_number VARCHAR(255),
                neighborhood VARCHAR(255),
                property_owner VARCHAR(255),
                shop_possession VARCHAR(255),
                license_holder VARCHAR(255),
                establishment_manager VARCHAR(255),
                management_registration_date VARCHAR(50),
                notes TEXT,
                clients_count INTEGER DEFAULT 0,
                tasaheel_client BOOLEAN DEFAULT false,
                created_at TIMESTAMP,
                updated_at TIMESTAMP
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS pharmacy_license_types (
                id SERIAL PRIMARY KEY,
                name VARCHAR(255) UNIQUE NOT NULL,
                sort_order INTEGER DEFAULT 0
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS office_service_types (
                id SERIAL PRIMARY KEY,
                name VARCHAR(255) UNIQUE NOT NULL,
                code VARCHAR(50) UNIQUE,
                sort_order INTEGER DEFAULT 0
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS pharmacy_licenses (
                id VARCHAR(36) PRIMARY KEY,
                establishment_id VARCHAR(36),
                license_type VARCHAR(255),
                client_name VARCHAR(255),
                client_address VARCHAR(500),
                client_national_id VARCHAR(50),
                client_mobile VARCHAR(50),
                client_email VARCHAR(255),
                client_job VARCHAR(255),
                client_role VARCHAR(255),
                service_value DECIMAL(15,2) DEFAULT 0,
                service_expenses DECIMAL(15,2) DEFAULT 0,
                net_amount DECIMAL(15,2) DEFAULT 0,
                amount_paid DECIMAL(15,2) DEFAULT 0,
                proposed_end_date VARCHAR(50),
                location_data TEXT,
                created_at TIMESTAMP,
                updated_at TIMESTAMP
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS pharmacy_marketing_sale (
                id VARCHAR(36) PRIMARY KEY,
                customer_id VARCHAR(36),
                establishment_id VARCHAR(36),
                client_data TEXT,
                establishment_data TEXT,
                marketing_data TEXT,
                media_json TEXT,
                price DECIMAL(14,2) DEFAULT 0,
                paid_amount DECIMAL(14,2) DEFAULT 0,
                created_at TIMESTAMP,
                updated_at TIMESTAMP
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS preliminary_inspection_sale (
                id VARCHAR(36) PRIMARY KEY,
                client_data TEXT,
                pharmacist_data TEXT,
                marketing_data TEXT,
                media_json TEXT,
                price DECIMAL(14,2) DEFAULT 0,
                paid_amount DECIMAL(14,2) DEFAULT 0,
                created_at TIMESTAMP,
                updated_at TIMESTAMP
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS licensed_warehouse_marketing (
                id VARCHAR(36) PRIMARY KEY,
                customer_id VARCHAR(36),
                establishment_id VARCHAR(36),
                client_data TEXT,
                establishment_data TEXT,
                marketing_data TEXT,
                media_json TEXT,
                price DECIMAL(14,2) DEFAULT 0,
                paid_amount DECIMAL(14,2) DEFAULT 0,
                created_at TIMESTAMP,
                updated_at TIMESTAMP
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS place_warehouse_marketing (
                id VARCHAR(36) PRIMARY KEY,
                client_data TEXT,
                marketing_data TEXT,
                media_json TEXT,
                price DECIMAL(14,2) DEFAULT 0,
                paid_amount DECIMAL(14,2) DEFAULT 0,
                created_at TIMESTAMP,
                updated_at TIMESTAMP
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS clinic_medical_center_marketing (
                id VARCHAR(36) PRIMARY KEY,
                client_data TEXT,
                marketing_data TEXT,
                media_json TEXT,
                price DECIMAL(14,2) DEFAULT 0,
                paid_amount DECIMAL(14,2) DEFAULT 0,
                created_at TIMESTAMP,
                updated_at TIMESTAMP
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS pharmacist_registration (
                id VARCHAR(36) PRIMARY KEY,
                registration_type VARCHAR(50),
                pharmacist_data TEXT,
                request_data TEXT,
                ownership_data TEXT,
                price DECIMAL(14,2) DEFAULT 0,
                paid_amount DECIMAL(14,2) DEFAULT 0,
                created_at TIMESTAMP,
                updated_at TIMESTAMP
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS engineering_drawing_request (
                id VARCHAR(36) PRIMARY KEY,
                client_data TEXT,
                store_data TEXT,
                owner_data TEXT,
                media_json TEXT,
                price DECIMAL(14,2) DEFAULT 0,
                paid_amount DECIMAL(14,2) DEFAULT 0,
                created_at TIMESTAMP,
                updated_at TIMESTAMP
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS marketing_orders (
                id VARCHAR(36) PRIMARY KEY,
                order_type VARCHAR(50),
                client_data TEXT,
                establishment_data TEXT,
                order_data TEXT,
                price DECIMAL(14,2) DEFAULT 0,
                service_expenses DECIMAL(14,2) DEFAULT 0,
                net_amount DECIMAL(14,2) DEFAULT 0,
                paid_amount DECIMAL(14,2) DEFAULT 0,
                created_at TIMESTAMP,
                updated_at TIMESTAMP
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS certificates (
                id VARCHAR(36) PRIMARY KEY,
                certificate_type VARCHAR(50),
                client_data TEXT,
                establishment_data TEXT,
                form_data TEXT,
                price DECIMAL(14,2) DEFAULT 0,
                paid_amount DECIMAL(14,2) DEFAULT 0,
                created_at TIMESTAMP,
                updated_at TIMESTAMP
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS legal_consultations (
                id VARCHAR(36) PRIMARY KEY,
                consultation_type VARCHAR(50),
                client_data TEXT,
                establishment_data TEXT,
                form_data TEXT,
                price DECIMAL(14,2) DEFAULT 0,
                service_expenses DECIMAL(14,2) DEFAULT 0,
                net_amount DECIMAL(14,2) DEFAULT 0,
                paid_amount DECIMAL(14,2) DEFAULT 0,
                created_at TIMESTAMP,
                updated_at TIMESTAMP
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS facility_search_request (
                id VARCHAR(36) PRIMARY KEY,
                search_type VARCHAR(50),
                client_data TEXT,
                store_data TEXT,
                holder_data TEXT,
                price DECIMAL(14,2) DEFAULT 0,
                paid_amount DECIMAL(14,2) DEFAULT 0,
                created_at TIMESTAMP,
                updated_at TIMESTAMP
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS employee_accounts_profiles (
                id VARCHAR(36) PRIMARY KEY,
                employee_id VARCHAR(50),
                employee_name VARCHAR(255),
                hourly_rate DECIMAL(12,2) DEFAULT 0,
                monthly_hours INTEGER DEFAULT 176,
                grace_minutes INTEGER DEFAULT 15,
                overtime_normal_multiplier DECIMAL(5,2) DEFAULT 1.25,
                overtime_holiday_multiplier DECIMAL(5,2) DEFAULT 1.5,
                work_start_hour VARCHAR(10),
                work_hours_per_day DECIMAL(5,2) DEFAULT 8,
                is_active BOOLEAN DEFAULT true,
                created_at TIMESTAMP,
                updated_at TIMESTAMP
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS employee_attendance_logs (
                id VARCHAR(36) PRIMARY KEY,
                employee_profile_id VARCHAR(36),
                employee_id VARCHAR(50),
                employee_name VARCHAR(255),
                work_date VARCHAR(20),
                check_in_time VARCHAR(10),
                check_out_time VARCHAR(10),
                worked_minutes INTEGER DEFAULT 0,
                late_minutes INTEGER DEFAULT 0,
                overtime_minutes_normal INTEGER DEFAULT 0,
                overtime_minutes_holiday INTEGER DEFAULT 0,
                absent_days DECIMAL(6,2) DEFAULT 0,
                notes TEXT,
                created_at TIMESTAMP,
                updated_at TIMESTAMP
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS employee_compensations (
                id VARCHAR(36) PRIMARY KEY,
                employee_profile_id VARCHAR(36),
                employee_id VARCHAR(50),
                employee_name VARCHAR(255),
                comp_date VARCHAR(20),
                comp_type VARCHAR(30),
                amount DECIMAL(12,2) DEFAULT 0,
                notes TEXT,
                created_at TIMESTAMP,
                updated_at TIMESTAMP
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS employee_holidays (
                id VARCHAR(36) PRIMARY KEY,
                holiday_date VARCHAR(20),
                name VARCHAR(255),
                is_weekly_off BOOLEAN DEFAULT false,
                weekday INTEGER,
                created_at TIMESTAMP,
                updated_at TIMESTAMP
            )
        ''')
        run_sql(cursor, '''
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
        ''')
        run_sql(cursor, '''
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
        run_sql(cursor, '''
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
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS employee_payroll_cycles (
                id VARCHAR(36) PRIMARY KEY,
                cycle_month VARCHAR(20),
                period_start VARCHAR(20),
                period_end VARCHAR(20),
                is_finalized BOOLEAN DEFAULT false,
                total_net DECIMAL(14,2) DEFAULT 0,
                computed_at TIMESTAMP,
                created_at TIMESTAMP,
                updated_at TIMESTAMP
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS employee_payroll_lines (
                id VARCHAR(36) PRIMARY KEY,
                payroll_cycle_id VARCHAR(36),
                employee_profile_id VARCHAR(36),
                employee_id VARCHAR(50),
                employee_name VARCHAR(255),
                base_salary DECIMAL(14,2) DEFAULT 0,
                overtime_normal DECIMAL(14,2) DEFAULT 0,
                overtime_holiday DECIMAL(14,2) DEFAULT 0,
                late_deduction DECIMAL(14,2) DEFAULT 0,
                absence_deduction DECIMAL(14,2) DEFAULT 0,
                manual_additions DECIMAL(14,2) DEFAULT 0,
                manual_deductions DECIMAL(14,2) DEFAULT 0,
                advances DECIMAL(14,2) DEFAULT 0,
                net_salary DECIMAL(14,2) DEFAULT 0,
                summary_json TEXT,
                created_at TIMESTAMP,
                updated_at TIMESTAMP
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS treasury_transactions (
                id VARCHAR(36) PRIMARY KEY,
                transaction_type VARCHAR(20),
                amount DECIMAL(14,2) DEFAULT 0,
                section VARCHAR(100),
                category VARCHAR(255),
                notes TEXT,
                transaction_date VARCHAR(20),
                balance_after DECIMAL(14,2) DEFAULT 0,
                created_at TIMESTAMP,
                updated_at TIMESTAMP
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS pending_treasury_requests (
                id VARCHAR(36) PRIMARY KEY,
                request_type VARCHAR(20) NOT NULL,
                amount DECIMAL(14,2) DEFAULT 0,
                category VARCHAR(255),
                payment_method VARCHAR(20),
                notes TEXT,
                transaction_date VARCHAR(20),
                from_page VARCHAR(100),
                branch VARCHAR(20),
                created_by_user_id VARCHAR(36),
                created_by_username VARCHAR(255),
                created_at TIMESTAMP
            )
        ''')
        run_sql(cursor, '''CREATE TABLE IF NOT EXISTS finance_request_index (
            id VARCHAR(36) PRIMARY KEY,
            module_key VARCHAR(100),
            request_id VARCHAR(36),
            title VARCHAR(255),
            customer_name VARCHAR(255),
            customer_phone VARCHAR(100),
            customer_national_id VARCHAR(100),
            customer_address VARCHAR(500),
            price DECIMAL(14,2) DEFAULT 0,
            paid_amount DECIMAL(14,2) DEFAULT 0,
            remaining_amount DECIMAL(14,2) DEFAULT 0,
            status VARCHAR(50),
            created_at TIMESTAMP,
            updated_at TIMESTAMP
        )''')
        run_sql(cursor, '''CREATE TABLE IF NOT EXISTS finance_payment_transactions (
            id VARCHAR(36) PRIMARY KEY,
            module_key VARCHAR(100),
            request_id VARCHAR(36),
            amount DECIMAL(14,2) DEFAULT 0,
            payment_date VARCHAR(20),
            method VARCHAR(100),
            notes TEXT,
            created_at TIMESTAMP
        )''')
        run_sql(cursor, '''CREATE TABLE IF NOT EXISTS finance_expense_transactions (
            id VARCHAR(36) PRIMARY KEY,
            module_key VARCHAR(100),
            request_id VARCHAR(36),
            amount DECIMAL(14,2) DEFAULT 0,
            expense_item VARCHAR(255),
            notes TEXT,
            expense_date VARCHAR(20),
            created_at TIMESTAMP
        )''')
        run_sql(cursor, '''CREATE TABLE IF NOT EXISTS alerts_dismissed (
            id SERIAL PRIMARY KEY,
            module_key VARCHAR(100) NOT NULL,
            record_id VARCHAR(36) NOT NULL,
            dismissed_at TIMESTAMP,
            UNIQUE(module_key, record_id)
        )''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS manager_registration_pharmacy (
                id VARCHAR(36) PRIMARY KEY,
                form_data TEXT,
                manager_needed_date VARCHAR(20),
                branch VARCHAR(20),
                created_by_user_id VARCHAR(36),
                created_by_username VARCHAR(255),
                created_at TIMESTAMP,
                updated_at TIMESTAMP
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS inventory_products (
                id VARCHAR(36) PRIMARY KEY,
                name VARCHAR(500) NOT NULL,
                sku VARCHAR(255),
                unit VARCHAR(50),
                default_unit_sale_price DECIMAL(18,4) DEFAULT 0,
                branch VARCHAR(20),
                created_at TIMESTAMP,
                updated_at TIMESTAMP,
                created_by_user_id VARCHAR(36),
                created_by_username VARCHAR(255)
            )
        ''')
        run_sql(cursor, 'ALTER TABLE inventory_products ADD COLUMN IF NOT EXISTS default_unit_sale_price DECIMAL(18,4) DEFAULT 0')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS inventory_lots (
                id VARCHAR(36) PRIMARY KEY,
                product_id VARCHAR(36) NOT NULL,
                qty_initial DECIMAL(18,4) NOT NULL,
                qty_remaining DECIMAL(18,4) NOT NULL,
                unit_purchase_price DECIMAL(18,4) NOT NULL,
                lot_date VARCHAR(20),
                notes TEXT,
                branch VARCHAR(20),
                created_at TIMESTAMP,
                updated_at TIMESTAMP,
                created_by_user_id VARCHAR(36),
                created_by_username VARCHAR(255)
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS inventory_sales (
                id VARCHAR(36) PRIMARY KEY,
                status VARCHAR(20) NOT NULL DEFAULT 'pending',
                total_sale DECIMAL(18,4) DEFAULT 0,
                total_fifo_cost DECIMAL(18,4) DEFAULT 0,
                profit DECIMAL(18,4) DEFAULT 0,
                payment_method VARCHAR(20),
                notes TEXT,
                sale_date VARCHAR(20),
                branch VARCHAR(20),
                rejection_reason TEXT,
                created_at TIMESTAMP,
                updated_at TIMESTAMP,
                created_by_user_id VARCHAR(36),
                created_by_username VARCHAR(255)
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS inventory_sale_lines (
                id VARCHAR(36) PRIMARY KEY,
                sale_id VARCHAR(36) NOT NULL,
                product_id VARCHAR(36) NOT NULL,
                qty DECIMAL(18,4) NOT NULL,
                unit_sale_price DECIMAL(18,4) NOT NULL,
                line_total DECIMAL(18,4) DEFAULT 0,
                fifo_cost_total DECIMAL(18,4) DEFAULT 0,
                created_at TIMESTAMP
            )
        ''')
        run_sql(cursor, '''
            CREATE TABLE IF NOT EXISTS inventory_daily_closings (
                id VARCHAR(36) PRIMARY KEY,
                closing_date VARCHAR(20) NOT NULL,
                branch VARCHAR(20),
                total_sales DECIMAL(18,4) DEFAULT 0,
                total_profit DECIMAL(18,4) DEFAULT 0,
                total_cogs DECIMAL(18,4) DEFAULT 0,
                sales_count INTEGER DEFAULT 0,
                notes TEXT,
                closed_at TIMESTAMP,
                created_by_username VARCHAR(255)
            )
        ''')
        for table in ['pharmacy_marketing_sale', 'preliminary_inspection_sale', 'licensed_warehouse_marketing', 'place_warehouse_marketing', 'clinic_medical_center_marketing', 'pharmacist_registration', 'engineering_drawing_request', 'facility_search_request']:
            run_sql(cursor, f'ALTER TABLE {table} ADD COLUMN IF NOT EXISTS price DECIMAL(14,2) DEFAULT 0')
            run_sql(cursor, f'ALTER TABLE {table} ADD COLUMN IF NOT EXISTS paid_amount DECIMAL(14,2) DEFAULT 0')
        run_sql(cursor, 'ALTER TABLE pharmacy_licenses ADD COLUMN IF NOT EXISTS service_expenses DECIMAL(15,2) DEFAULT 0')
        run_sql(cursor, 'ALTER TABLE pharmacy_licenses ADD COLUMN IF NOT EXISTS net_amount DECIMAL(15,2) DEFAULT 0')
        run_sql(cursor, 'ALTER TABLE legal_consultations ADD COLUMN IF NOT EXISTS service_expenses DECIMAL(14,2) DEFAULT 0')
        run_sql(cursor, 'ALTER TABLE legal_consultations ADD COLUMN IF NOT EXISTS net_amount DECIMAL(14,2) DEFAULT 0')
        run_sql(cursor, 'ALTER TABLE marketing_orders ADD COLUMN IF NOT EXISTS service_expenses DECIMAL(14,2) DEFAULT 0')
        run_sql(cursor, 'ALTER TABLE marketing_orders ADD COLUMN IF NOT EXISTS net_amount DECIMAL(14,2) DEFAULT 0')
        try:
            run_sql(cursor, '''
                UPDATE marketing_orders SET net_amount = GREATEST(0::numeric, COALESCE(price,0) - COALESCE(service_expenses,0))
                WHERE COALESCE(net_amount,0) = 0
            ''')
        except Exception:
            pass
        for col, typ in [('customer_phone', 'VARCHAR(100)'), ('customer_national_id', 'VARCHAR(100)'), ('customer_address', 'VARCHAR(500)'), ('receipt_number', 'VARCHAR(100)')]:
            run_sql(cursor, f'ALTER TABLE finance_request_index ADD COLUMN IF NOT EXISTS {col} {typ}')
        run_sql(cursor, 'ALTER TABLE finance_request_index ADD COLUMN IF NOT EXISTS extra_payload TEXT')
        for table in ['finance_request_index', 'finance_payment_transactions', 'finance_expense_transactions', 'treasury_transactions']:
            run_sql(cursor, f'ALTER TABLE {table} ADD COLUMN IF NOT EXISTS branch VARCHAR(20)')
            run_sql(cursor, f'ALTER TABLE {table} ADD COLUMN IF NOT EXISTS created_by_user_id VARCHAR(36)')
            run_sql(cursor, f'ALTER TABLE {table} ADD COLUMN IF NOT EXISTS created_by_username VARCHAR(255)')
        run_sql(cursor, 'ALTER TABLE treasury_transactions ADD COLUMN IF NOT EXISTS payment_method VARCHAR(20)')
        run_sql(cursor, 'ALTER TABLE treasury_transactions ADD COLUMN IF NOT EXISTS section VARCHAR(100)')
        run_sql(cursor, 'ALTER TABLE treasury_transactions ADD COLUMN IF NOT EXISTS receipt_number VARCHAR(100)')
        for table in ['treasury_transactions', 'finance_payment_transactions', 'finance_expense_transactions']:
            run_sql(cursor, f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'active'")
        for name, table in [('idx_fpt_module_request', 'finance_payment_transactions'), ('idx_fri_module_request', 'finance_request_index')]:
            run_sql(cursor, f'CREATE INDEX IF NOT EXISTS {name} ON {table} (module_key, request_id)')
        for col, typ in [('linked_module_key', 'VARCHAR(100)'), ('linked_request_id', 'VARCHAR(36)'), ('expense_item', 'VARCHAR(255)'), ('expense_date', 'VARCHAR(20)'), ('expense_notes', 'TEXT')]:
            run_sql(cursor, f'ALTER TABLE pending_treasury_requests ADD COLUMN IF NOT EXISTS {col} {typ}')
        run_sql(cursor, '''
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
        ''')
        for table in ['pharmacy_marketing_sale', 'preliminary_inspection_sale', 'licensed_warehouse_marketing', 'place_warehouse_marketing', 'clinic_medical_center_marketing', 'pharmacist_registration', 'engineering_drawing_request', 'facility_search_request', 'marketing_orders', 'certificates', 'legal_consultations', 'manager_registration_pharmacy', 'inventory_products', 'inventory_lots', 'inventory_sales', 'inventory_daily_closings']:
            run_sql(cursor, f'ALTER TABLE {table} ADD COLUMN IF NOT EXISTS branch VARCHAR(20)')
            run_sql(cursor, f'ALTER TABLE {table} ADD COLUMN IF NOT EXISTS created_by_user_id VARCHAR(36)')
            run_sql(cursor, f'ALTER TABLE {table} ADD COLUMN IF NOT EXISTS created_by_username VARCHAR(255)')
        for table in ['customers', 'establishments', 'pharmacy_licenses']:
            run_sql(cursor, f'ALTER TABLE {table} ADD COLUMN IF NOT EXISTS branch VARCHAR(20)')
            run_sql(cursor, f'ALTER TABLE {table} ADD COLUMN IF NOT EXISTS created_by_user_id VARCHAR(36)')
            run_sql(cursor, f'ALTER TABLE {table} ADD COLUMN IF NOT EXISTS created_by_username VARCHAR(255)')
        for col in ['region', 'area1', 'area2']:
            run_sql(cursor, f'ALTER TABLE customers ADD COLUMN IF NOT EXISTS {col} VARCHAR(255)')
        run_sql(cursor, 'ALTER TABLE employee_accounts_profiles ADD COLUMN IF NOT EXISTS work_start_hour VARCHAR(10)')
        run_sql(cursor, 'ALTER TABLE employee_accounts_profiles ADD COLUMN IF NOT EXISTS work_hours_per_day DECIMAL(5,2) DEFAULT 8')
        run_sql(cursor, 'ALTER TABLE office_service_types ADD COLUMN IF NOT EXISTS code VARCHAR(50)')
        # Migration: rename pharmacy license types and add new types
        try:
            run_sql(cursor, "UPDATE pharmacy_license_types SET name='صيدلية عامة' WHERE name='صيدليات عامة'")
            run_sql(cursor, "UPDATE pharmacy_license_types SET name='عيادة تخصصية' WHERE name='عيادة البولي'")
            run_sql(cursor, "UPDATE pharmacy_license_types SET name='مركز طبي متخصص' WHERE name='مركز طبي'")
            for name, so in [('صيدلية عامة', 0), ('محل خزن تابع صيدلية', 1), ('صيدلية خاصة بمستشفى', 2), ('مخازن', 3), ('ملحق تابع مخزن ادوية', 4), ('عيادة خاصة', 5), ('عيادة تخصصية', 6), ('مركز طبي متخصص', 7), ('مستشفى', 8)]:
                run_sql(cursor, 'UPDATE pharmacy_license_types SET sort_order=%s WHERE name=%s', [so, name])
            for name in ['محل خزن تابع صيدلية', 'ملحق تابع مخزن ادوية']:
                run_sql(cursor, "INSERT INTO pharmacy_license_types (name, sort_order) VALUES (%s, 99) ON CONFLICT (name) DO NOTHING", [name])
            run_sql(cursor, "UPDATE pharmacy_licenses SET license_type='صيدلية عامة' WHERE license_type='صيدليات عامة'")
            run_sql(cursor, "UPDATE pharmacy_licenses SET license_type='عيادة تخصصية' WHERE license_type='عيادة البولي'")
            run_sql(cursor, "UPDATE pharmacy_licenses SET license_type='مركز طبي متخصص' WHERE license_type='مركز طبي'")
        except Exception:
            pass
        office_defaults = [
            ('حجز مواعيد', 'OFF-001', 0), ('عمل اكونت', 'OFF-002', 1), ('شهاده خبره', 'OFF-003', 2),
            ('فواتير توفيق اوضاع', 'OFF-004', 3), ('اعتماد الرسم', 'OFF-005', 4), ('رسم هندسى', 'OFF-006', 5),
            ('معاينه رسم هندسى', 'OFF-007', 6), ('خدمه قياس 100م', 'OFF-008', 7), ('تصوير', 'OFF-009', 8),
            ('دفاتر', 'OFF-010', 9), ('ترمومتر', 'OFF-011', 10), ('تجهيز النظام الالكترونى', 'OFF-012', 11),
        ]
        for name, code, so in office_defaults:
            run_sql(
                cursor,
                "INSERT INTO office_service_types (name, code, sort_order) VALUES (%s, %s, %s) ON CONFLICT (name) DO NOTHING",
                [name, code, so]
            )
