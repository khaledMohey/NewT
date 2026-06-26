/**
 * مسح كل الطلبات والماليات من SQLite المحلي مع الإبقاء على:
 * العملاء، المنشآت، أنواع الخدمات المكتبية، قائمة الموظفين.
 *
 * الاستخدام:
 *   node scripts/purge-sqlite-keep-masters.js [--yes] [--db=PATH]
 */
const path = require('path')
const fs = require('fs')
const os = require('os')

const TABLES_DELETE_ORDER = [
  'employee_custody_movements',
  'employee_custody_accounts',
  'employee_custody_records',
  'inventory_sale_lines',
  'inventory_sales',
  'inventory_lots',
  'inventory_daily_closings',
  'inventory_products',
  'finance_payment_transactions',
  'finance_expense_transactions',
  'finance_request_index',
  'treasury_rejection_log',
  'pending_treasury_requests',
  'treasury_transactions',
  'pharmacy_licenses',
  'pharmacy_marketing_sale',
  'preliminary_inspection_sale',
  'licensed_warehouse_marketing',
  'place_warehouse_marketing',
  'clinic_medical_center_marketing',
  'pharmacist_registration',
  'engineering_drawing_request',
  'facility_search_request',
  'marketing_orders',
  'certificates',
  'legal_consultations',
  'manager_registration_pharmacy',
  'customer_payments',
  'alerts_dismissed',
  'sync_logs',
  'sync_queue',
]

const CUSTOMER_FINANCIAL_RESET_SQL =
  'UPDATE customers SET total_amount = 0, paid_amount = 0 WHERE total_amount IS NOT NULL OR paid_amount IS NOT NULL'

function defaultDbPath() {
  if (process.platform === 'win32') {
    return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'tasaheel-desktop', 'tasaheel-offline.db')
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'tasaheel-desktop', 'tasaheel-offline.db')
  }
  return path.join(os.homedir(), '.config', 'tasaheel-desktop', 'tasaheel-offline.db')
}

async function main() {
  const args = process.argv.slice(2)
  const yes = args.includes('--yes')
  const dry = args.includes('--dry-run')
  const dbArg = args.find((a) => a.startsWith('--db='))
  const sqlitePath = dbArg ? dbArg.slice(5) : defaultDbPath()

  if (!dry && !yes) {
    console.error('أضف --yes لتنفيذ المسح، أو --dry-run للمعاينة.')
    process.exit(1)
  }

  if (!fs.existsSync(sqlitePath)) {
    console.error('ملف SQLite غير موجود:', sqlitePath)
    process.exit(1)
  }

  if (dry) {
    console.log('معاينة — لن يُنفَّذ أي حذف على:', sqlitePath)
    for (const t of TABLES_DELETE_ORDER) console.log(`  DELETE FROM ${t};`)
    console.log(`  ${CUSTOMER_FINANCIAL_RESET_SQL};`)
    return
  }

  const Database = require(path.join(__dirname, '..', 'electron', 'database.js'))
  const db = new Database(sqlitePath)
  await db.init()

  const deleted = []
  const skipped = []

  for (const table of TABLES_DELETE_ORDER) {
    try {
      db._sqlRun(`DELETE FROM ${table}`)
      deleted.push(table)
    } catch (e) {
      skipped.push([table, String(e.message || e)])
    }
  }

  let resetOk = false
  try {
    db._sqlRun(CUSTOMER_FINANCIAL_RESET_SQL)
    resetOk = true
  } catch (e) {
    skipped.push(['customers (reset amounts)', String(e.message || e)])
  }

  console.log(`تم DELETE على ${deleted.length} جدولاً في SQLite:`)
  for (const t of deleted) console.log(`  ✓ ${t}`)
  if (resetOk) console.log('  ✓ تصفير total_amount/paid_amount للعملاء')
  if (skipped.length) {
    console.log('تُجاهل (غير موجود أو خطأ):')
    for (const [t, err] of skipped) console.log(`  — ${t}: ${err.slice(0, 120)}`)
  }
  console.log('بُقي: customers, establishments, establishment_types, office_service_types, employee_*')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
