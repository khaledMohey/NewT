-- إنشاء جدول تسجيل مدير للصيدليات (لـ PostgreSQL)
-- نفّذ هذا الملف إذا ظهرت رسالة: relation "manager_registration_pharmacy" does not exist
-- مثال: psql -U user -d dbname -f create_manager_registration_pharmacy.sql

CREATE TABLE IF NOT EXISTS manager_registration_pharmacy (
    id VARCHAR(36) PRIMARY KEY,
    form_data TEXT,
    manager_needed_date VARCHAR(20),
    branch VARCHAR(20),
    created_by_user_id VARCHAR(36),
    created_by_username VARCHAR(255),
    created_at TIMESTAMP,
    updated_at TIMESTAMP
);
