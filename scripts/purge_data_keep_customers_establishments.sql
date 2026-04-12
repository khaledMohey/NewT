-- مسح البيانات (الصفوف فقط) مع الإبقاء على:
--   customers, establishments
--   users, user_permissions, permissions, system_settings, active_sessions
--   كل جداول employee_* (موظفين / رواتب / حضور / إجازات)
--
-- نفّذ بعد Backup. SQLite أو PostgreSQL (Query Tool في pgAdmin).

BEGIN TRANSACTION;

DELETE FROM inventory_sale_lines;
DELETE FROM inventory_sales;
DELETE FROM inventory_lots;
DELETE FROM inventory_daily_closings;
DELETE FROM inventory_products;

DELETE FROM finance_payment_transactions;
DELETE FROM finance_expense_transactions;
DELETE FROM finance_request_index;

DELETE FROM treasury_rejection_log;
DELETE FROM pending_treasury_requests;
DELETE FROM treasury_transactions;

DELETE FROM pharmacy_licenses;
DELETE FROM pharmacy_marketing_sale;
DELETE FROM preliminary_inspection_sale;
DELETE FROM licensed_warehouse_marketing;
DELETE FROM place_warehouse_marketing;
DELETE FROM clinic_medical_center_marketing;
DELETE FROM pharmacist_registration;
DELETE FROM engineering_drawing_request;
DELETE FROM facility_search_request;

DELETE FROM marketing_orders;
DELETE FROM certificates;
DELETE FROM legal_consultations;
DELETE FROM manager_registration_pharmacy;

DELETE FROM customer_payments;
DELETE FROM alerts_dismissed;

DELETE FROM establishment_types;
DELETE FROM pharmacy_license_types;

DELETE FROM sync_logs;

COMMIT;

-- لا تمس: customers, establishments, users, user_permissions, permissions,
--         system_settings, active_sessions, employee_*
