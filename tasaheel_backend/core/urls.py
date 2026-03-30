from django.urls import path
from . import views

urlpatterns = [
    # Customers
    path('customers/', views.customer_list),
    path('customers/service-history/', views.customer_service_history),
    path('customers/create/', views.customer_create),
    path('customers/<str:pk>/delete/', views.customer_delete),
    path('customers/<str:pk>/payments/', views.customer_payments),
    path('customers/<str:pk>/payments/add/', views.customer_add_payment),
    path('customers/<str:pk>/', views.customer_update),
    # Establishments
    path('establishment-types/', views.establishment_types_list),
    path('establishment-types/add/', views.establishment_type_add),
    path('establishment-types/<str:name>/delete/', views.establishment_type_delete),
    path('establishment-types/order/', views.establishment_types_order),
    path('establishments/', views.establishment_list),
    path('establishments/create/', views.establishment_create),
    path('establishments/<str:pk>/', views.establishment_update),
    path('establishments/<str:pk>/delete/', views.establishment_delete),
    # Pharmacy Licenses
    path('pharmacy-license-types/', views.pharmacy_license_types_list),
    path('pharmacy-license-types/add/', views.pharmacy_license_type_add),
    path('pharmacy-license-types/<str:name>/delete/', views.pharmacy_license_type_delete),
    path('pharmacy-license-types/order/', views.pharmacy_license_types_order),
    path('pharmacy-licenses/', views.pharmacy_license_list),
    path('pharmacy-licenses/by-establishment/<str:establishment_id>/', views.pharmacy_license_by_establishment),
    path('pharmacy-licenses/create/', views.pharmacy_license_create),
    path('pharmacy-licenses/<str:pk>/', views.pharmacy_license_update),
    # Alerts
    path('alerts/due/', views.alerts_due),
    path('alerts/dismiss/', views.alerts_dismiss),
    # Marketing Orders
    path('marketing-orders/', views.marketing_orders_list),
    path('marketing-orders/create/', views.marketing_orders_create),
    path('marketing-orders/<str:pk>/', views.marketing_orders_detail),
    # Certificates
    path('certificates/', views.certificates_list),
    path('certificates/create/', views.certificates_create),
    path('certificates/<str:pk>/', views.certificate_detail),
    # Legal Consultations
    path('legal-consultations/', views.legal_consultations_list),
    path('legal-consultations/create/', views.legal_consultations_create),
    path('legal-consultations/<str:pk>/', views.legal_consultation_detail),
    # Pharmacy Marketing Sale
    path('pharmacy-marketing-sale/', views.pharmacy_marketing_sale_list),
    path('pharmacy-marketing-sale/create/', views.pharmacy_marketing_sale_create),
    path('pharmacy-marketing-sale/<str:pk>/', views.pharmacy_marketing_sale_detail),
    # Preliminary Inspection Sale
    path('preliminary-inspection/', views.preliminary_inspection_list),
    path('preliminary-inspection/create/', views.preliminary_inspection_create),
    path('preliminary-inspection/<str:pk>/', views.preliminary_inspection_detail),
    # Licensed Warehouse Marketing
    path('licensed-warehouse-marketing/', views.licensed_warehouse_marketing_list),
    path('licensed-warehouse-marketing/create/', views.licensed_warehouse_marketing_create),
    path('licensed-warehouse-marketing/<str:pk>/', views.licensed_warehouse_marketing_detail),
    # Place Warehouse Marketing
    path('place-warehouse-marketing/', views.place_warehouse_marketing_list),
    path('place-warehouse-marketing/create/', views.place_warehouse_marketing_create),
    path('place-warehouse-marketing/<str:pk>/', views.place_warehouse_marketing_detail),
    # Clinic Medical Center Marketing
    path('clinic-medical-center-marketing/', views.clinic_medical_center_marketing_list),
    path('clinic-medical-center-marketing/create/', views.clinic_medical_center_marketing_create),
    path('clinic-medical-center-marketing/<str:pk>/', views.clinic_medical_center_marketing_detail),
    # Pharmacist Registration
    path('pharmacist-registration/', views.pharmacist_registration_list),
    path('pharmacist-registration/create/', views.pharmacist_registration_create),
    path('pharmacist-registration/<str:pk>/', views.pharmacist_registration_detail),
    # Engineering Drawing Request
    path('engineering-drawing-request/', views.engineering_drawing_request_list),
    path('engineering-drawing-request/create/', views.engineering_drawing_request_create),
    path('engineering-drawing-request/<str:pk>/', views.engineering_drawing_request_detail),
    # Facility Search Request
    path('facility-search-request/', views.facility_search_request_list),
    path('facility-search-request/create/', views.facility_search_request_create),
    path('facility-search-request/<str:pk>/', views.facility_search_request_detail),
    # Manager Registration Pharmacy (تسجيل مدير للصيدليات)
    path('manager-registration-pharmacy/', views.manager_registration_pharmacy_list),
    path('manager-registration-pharmacy/create/', views.manager_registration_pharmacy_create),
    # Employee Accounts
    path('employee-accounts/profiles/', views.employee_profiles),
    path('employee-accounts/profiles/<str:pk>/', views.employee_profile_detail),
    path('employee-accounts/attendance/', views.employee_attendance_logs),
    path('employee-accounts/attendance/<str:pk>/', views.employee_attendance_log_detail),
    path('employee-accounts/compensations/', views.employee_compensations),
    path('employee-accounts/compensations/<str:pk>/', views.employee_compensation_detail),
    path('employee-accounts/holidays/', views.employee_holidays),
    path('employee-accounts/holidays/<str:pk>/', views.employee_holiday_detail),
    path('employee-accounts/payroll/cycles/', views.employee_payroll_cycles),
    path('employee-accounts/payroll/compute/', views.employee_payroll_compute),
    path('employee-accounts/payroll/cycles/<str:pk>/lines/', views.employee_payroll_cycle_lines),
    path('employee-accounts/payroll/cycles/<str:pk>/finalize/', views.employee_payroll_finalize),
    path('employee-accounts/payroll/cycles/<str:pk>/reopen/', views.employee_payroll_reopen),
    path('employee-accounts/punch-upload/', views.employee_punch_upload),
    # Treasury
    path('treasury/summary/', views.treasury_summary),
    path('treasury/transactions/', views.treasury_transactions),
    path('treasury/transactions/clear/', views.treasury_clear_transactions),
    path('treasury/transactions/<str:pk>/', views.treasury_transaction_detail),
    path('treasury/pending/', views.pending_treasury_list),
    path('treasury/pending/create/', views.pending_treasury_create),
    path('treasury/pending/<str:pk>/approve/', views.pending_treasury_approve),
    path('treasury/pending/<str:pk>/reject/', views.pending_treasury_reject),
    path('treasury/rejections/', views.treasury_rejections_list),
    # Central Finance
    path('finance/requests/', views.finance_requests),
    path('finance/requests/clear/', views.finance_clear_requests),
    path('finance/requests/upsert/', views.finance_request_upsert),
    path('finance/requests/<str:module_key>/<str:request_id>/', views.finance_request_detail),
    path('finance/requests/<str:module_key>/<str:request_id>/pay/', views.finance_add_payment),
    path('finance/requests/<str:module_key>/<str:request_id>/expense/', views.finance_add_expense),
    path('finance/requests/<str:module_key>/<str:request_id>/transactions/', views.finance_request_transactions),
    path('finance/payments/<str:pk>/', views.finance_payment_detail),
    path('finance/expenses/<str:pk>/', views.finance_expense_detail),
    path('finance/dashboard/summary/', views.finance_dashboard_summary),
    path('finance/payments-total-in-period/', views.finance_payments_total_in_period),
    path('finance/expenses-total-in-period/', views.finance_expenses_total_in_period),
    # Admin - Dangerous maintenance actions
    path('admin/requests/clear-all/', views.admin_clear_all_requests),
]
