const { Pool } = require('pg')
const initSqlJs = require('sql.js')
const fs = require('fs')
const { v4: uuidv4 } = require('uuid')
const crypto = require('crypto')
const Store = require('electron-store')
const path = require('path')

const store = new Store()

function normalizeSearchQuery(s) {
  if (s == null || typeof s !== 'string') return ''
  const t = s.trim()
  if (!t) return ''
  try {
    return t.normalize('NFC')
  } catch {
    return t
  }
}

/** مطابقة جزئية للعربية — SQLite/sql.js LIKE غالباً لا يطابق UTF-8 كما يتوقع المستخدم */
function textContainsUnicode(haystack, needle) {
  if (!needle) return true
  const h = haystack == null ? '' : String(haystack)
  try {
    const hNfc = h.normalize('NFC')
    const nNfc = needle.normalize('NFC')
    if (hNfc.includes(nNfc)) return true
    return h.normalize('NFD').includes(needle.normalize('NFD'))
  } catch {
    return h.includes(needle)
  }
}

const SQLITE_UTF8_SEARCH_SCAN = 15000

// Django-compatible password hashing (pbkdf2_sha256)
function hashPassword(password) {
  const salt = crypto.randomBytes(12).toString('base64').replace(/\+/g, '.').slice(0, 12)
  const hash = crypto.pbkdf2Sync(password, salt, 260000, 32, 'sha256').toString('base64').replace(/\+/g, '.').replace(/=/g, '')
  return `pbkdf2_sha256$260000$${salt}$${hash}`
}

function getConfig() {
  return {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432', 10),
    database: process.env.DB_NAME || 'tasaheel',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || '',
  }
}

class Database {
  constructor(sqlitePath) {
    this.pool = null
    this.sqlite = null
    this.isOnline = false
    this.sqlitePath = sqlitePath || path.join(__dirname, 'tasaheel-offline.db')
    this._connectionCheckInterval = null
    this._onConnectionChange = null
  }

  onConnectionChange(callback) {
    this._onConnectionChange = callback
  }

  async init() {
    // Always init SQLite first (for offline)
    await this._initSqlite()

    // Try PostgreSQL
    try {
      const config = getConfig()
      this.pool = new Pool(config)
      const client = await this.pool.connect()
      try {
        await client.query('SELECT 1')
        this.isOnline = true
        await this._ensurePgTables(client)
        await this._copyPgToSqlite(client)
      } finally {
        client.release()
      }
    } catch (err) {
      this.isOnline = false
      this.pool = null
      // SQLite is ready, we can work offline
    }

    // Start connection monitor
    this._startConnectionMonitor()
  }

  async _initSqlite() {
    try {
      const SQL = await initSqlJs()
      if (fs.existsSync(this.sqlitePath)) {
        const buf = fs.readFileSync(this.sqlitePath)
        this.sqlite = new SQL.Database(new Uint8Array(buf))
      } else {
        this.sqlite = new SQL.Database()
      }
      this._ensureSqliteTables()
      this._saveSqlite()
    } catch (e) {
      console.error('SQLite init failed:', e)
    }
  }

  _saveSqlite() {
    if (!this.sqlite) return
    try {
      const data = this.sqlite.export()
      fs.writeFileSync(this.sqlitePath, Buffer.from(data))
    } catch (e) {}
  }

  _sqlRun(sql, params = [], save = true) {
    if (!this.sqlite) return
    this.sqlite.run(sql, params)
    if (save) this._saveSqlite()
  }

  _sqlAll(sql, params = []) {
    if (!this.sqlite) return []
    const stmt = this.sqlite.prepare(sql)
    stmt.bind(params || [])
    const rows = []
    while (stmt.step()) rows.push(stmt.getAsObject())
    stmt.free()
    return rows
  }

  _sqlGet(sql, params = []) {
    const rows = this._sqlAll(sql, params)
    return rows[0] || null
  }

  _userContext(data) {
    return {
      created_by_user_id: data?.created_by_user_id || null,
      created_by_username: data?.created_by_username || null,
      branch: data?.branch || null,
    }
  }

  _addBranchFilter(conditions, params, branchFilter, isPg, tablePrefix = '') {
    if (!branchFilter) return
    const col = tablePrefix ? `${tablePrefix}.branch` : 'branch'
    if (isPg) {
      conditions.push(`${col} = $${params.length + 1}`)
      params.push(branchFilter)
    } else {
      conditions.push(`${col} = ?`)
      params.push(branchFilter)
    }
  }

  /** مثل Django: عند اختيار فرع يظهر الطلب إن كان فرعه يطابق أو فرع غير محدد (NULL/فارغ). */
  _addFinanceBranchFilter(conditions, params, branchFilter, isPg, tablePrefix = '') {
    if (!branchFilter) return
    const col = tablePrefix ? `${tablePrefix}.branch` : 'branch'
    if (isPg) {
      const i = params.length + 1
      conditions.push(`(${col} IS NULL OR ${col} = '' OR ${col} = $${i})`)
      params.push(branchFilter)
    } else {
      conditions.push(`(${col} IS NULL OR ${col} = '' OR ${col} = ?)`)
      params.push(branchFilter)
    }
  }

  _ensureSqliteTables() {
    if (!this.sqlite) return
    const db = this.sqlite

    db.run(`
      CREATE TABLE IF NOT EXISTS customers (
        id TEXT PRIMARY KEY, client_name TEXT, national_id TEXT, phone TEXT, email TEXT, job TEXT, address TEXT,
        neighborhood TEXT, region TEXT, area1 TEXT, area2 TEXT, professional_license TEXT, general_syndicate_registration TEXT, branch_syndicate TEXT,
        branch_syndicate_registration TEXT, client_classification TEXT, graduation_year TEXT, appointment_position TEXT,
        manager_record_before INTEGER DEFAULT 0, tasaheel_client INTEGER DEFAULT 0, intrusion_committee INTEGER DEFAULT 0,
        notes TEXT, total_amount REAL DEFAULT 0, paid_amount REAL DEFAULT 0, created_at TEXT, updated_at TEXT
      )
    `)
    db.run(`CREATE TABLE IF NOT EXISTS customer_payments (id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id TEXT NOT NULL, amount REAL NOT NULL, payment_date TEXT NOT NULL, details TEXT, created_at TEXT)`)
    db.run(`CREATE TABLE IF NOT EXISTS establishment_types (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, sort_order INTEGER DEFAULT 0)`)
    db.run(`CREATE TABLE IF NOT EXISTS establishments (id TEXT PRIMARY KEY, establishment_name TEXT, address TEXT, location TEXT, establishment_type TEXT, establishment_status TEXT, status_date TEXT, license_date TEXT, license_number TEXT, neighborhood TEXT, property_owner TEXT, shop_possession TEXT, license_holder TEXT, establishment_manager TEXT, management_registration_date TEXT, notes TEXT, clients_count INTEGER DEFAULT 0, tasaheel_client INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT)`)
    db.run(`CREATE TABLE IF NOT EXISTS pharmacy_license_types (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, sort_order INTEGER DEFAULT 0)`)
    db.run(`CREATE TABLE IF NOT EXISTS pharmacy_licenses (id TEXT PRIMARY KEY, establishment_id TEXT, license_type TEXT, client_name TEXT, client_address TEXT, client_national_id TEXT, client_mobile TEXT, client_email TEXT, client_job TEXT, client_role TEXT, service_value REAL DEFAULT 0, service_expenses REAL DEFAULT 0, net_amount REAL DEFAULT 0, amount_paid REAL DEFAULT 0, proposed_end_date TEXT, location_data TEXT, created_at TEXT, updated_at TEXT)`)
    try { this._sqlRun('ALTER TABLE pharmacy_licenses ADD COLUMN service_expenses REAL DEFAULT 0') } catch {}
    try { this._sqlRun('ALTER TABLE pharmacy_licenses ADD COLUMN net_amount REAL DEFAULT 0') } catch {}
    db.run(`CREATE TABLE IF NOT EXISTS pharmacy_marketing_sale (id TEXT PRIMARY KEY, customer_id TEXT, establishment_id TEXT, client_data TEXT, establishment_data TEXT, marketing_data TEXT, media_json TEXT, price REAL DEFAULT 0, paid_amount REAL DEFAULT 0, created_at TEXT, updated_at TEXT)`)
    db.run(`CREATE TABLE IF NOT EXISTS preliminary_inspection_sale (id TEXT PRIMARY KEY, client_data TEXT, pharmacist_data TEXT, marketing_data TEXT, media_json TEXT, price REAL DEFAULT 0, paid_amount REAL DEFAULT 0, created_at TEXT, updated_at TEXT)`)
    db.run(`CREATE TABLE IF NOT EXISTS licensed_warehouse_marketing (id TEXT PRIMARY KEY, customer_id TEXT, establishment_id TEXT, client_data TEXT, establishment_data TEXT, marketing_data TEXT, media_json TEXT, price REAL DEFAULT 0, paid_amount REAL DEFAULT 0, created_at TEXT, updated_at TEXT)`)
    db.run(`CREATE TABLE IF NOT EXISTS place_warehouse_marketing (id TEXT PRIMARY KEY, client_data TEXT, marketing_data TEXT, media_json TEXT, price REAL DEFAULT 0, paid_amount REAL DEFAULT 0, created_at TEXT, updated_at TEXT)`)
    db.run(`CREATE TABLE IF NOT EXISTS clinic_medical_center_marketing (id TEXT PRIMARY KEY, client_data TEXT, marketing_data TEXT, media_json TEXT, price REAL DEFAULT 0, paid_amount REAL DEFAULT 0, created_at TEXT, updated_at TEXT)`)
    db.run(`CREATE TABLE IF NOT EXISTS pharmacist_registration (id TEXT PRIMARY KEY, registration_type TEXT, pharmacist_data TEXT, request_data TEXT, ownership_data TEXT, price REAL DEFAULT 0, paid_amount REAL DEFAULT 0, created_at TEXT, updated_at TEXT)`)
    db.run(`CREATE TABLE IF NOT EXISTS engineering_drawing_request (id TEXT PRIMARY KEY, client_data TEXT, store_data TEXT, owner_data TEXT, media_json TEXT, price REAL DEFAULT 0, paid_amount REAL DEFAULT 0, created_at TEXT, updated_at TEXT)`)
    db.run(`CREATE TABLE IF NOT EXISTS facility_search_request (id TEXT PRIMARY KEY, search_type TEXT, client_data TEXT, store_data TEXT, holder_data TEXT, price REAL DEFAULT 0, paid_amount REAL DEFAULT 0, created_at TEXT, updated_at TEXT)`)
    db.run(`CREATE TABLE IF NOT EXISTS employee_accounts_profiles (id TEXT PRIMARY KEY, employee_id TEXT, employee_name TEXT, hourly_rate REAL DEFAULT 0, monthly_hours INTEGER DEFAULT 176, grace_minutes INTEGER DEFAULT 15, overtime_normal_multiplier REAL DEFAULT 1.25, overtime_holiday_multiplier REAL DEFAULT 1.5, is_active INTEGER DEFAULT 1, work_start_hour TEXT DEFAULT '09:00', work_hours_per_day REAL DEFAULT 8, created_at TEXT, updated_at TEXT)`)
    try { this._sqlRun('ALTER TABLE employee_accounts_profiles ADD COLUMN work_start_hour TEXT DEFAULT \'09:00\'') } catch {}
    try { this._sqlRun('ALTER TABLE employee_accounts_profiles ADD COLUMN work_hours_per_day REAL DEFAULT 8') } catch {}
    const branchColTables = ['customers', 'customer_payments', 'establishments', 'pharmacy_licenses', 'pharmacy_marketing_sale', 'preliminary_inspection_sale', 'licensed_warehouse_marketing', 'place_warehouse_marketing', 'clinic_medical_center_marketing', 'pharmacist_registration', 'engineering_drawing_request', 'facility_search_request', 'marketing_orders', 'certificates', 'legal_consultations', 'finance_request_index', 'finance_payment_transactions', 'finance_expense_transactions', 'treasury_transactions', 'employee_accounts_profiles', 'employee_attendance_logs', 'employee_compensations', 'inventory_products', 'inventory_lots', 'inventory_sales', 'inventory_daily_closings']
    for (const t of branchColTables) {
      try { this._sqlRun(`ALTER TABLE ${t} ADD COLUMN created_by_user_id TEXT`) } catch {}
      try { this._sqlRun(`ALTER TABLE ${t} ADD COLUMN created_by_username TEXT`) } catch {}
      try { this._sqlRun(`ALTER TABLE ${t} ADD COLUMN branch TEXT`) } catch {}
    }
    for (const col of ['region', 'area1', 'area2']) {
      try { this._sqlRun(`ALTER TABLE customers ADD COLUMN ${col} TEXT`) } catch {}
    }
    db.run(`CREATE TABLE IF NOT EXISTS employee_attendance_logs (id TEXT PRIMARY KEY, employee_profile_id TEXT, employee_id TEXT, employee_name TEXT, work_date TEXT, check_in_time TEXT, check_out_time TEXT, worked_minutes INTEGER DEFAULT 0, late_minutes INTEGER DEFAULT 0, overtime_minutes_normal INTEGER DEFAULT 0, overtime_minutes_holiday INTEGER DEFAULT 0, absent_days REAL DEFAULT 0, notes TEXT, created_at TEXT, updated_at TEXT)`)
    db.run(`CREATE TABLE IF NOT EXISTS employee_compensations (id TEXT PRIMARY KEY, employee_profile_id TEXT, employee_id TEXT, employee_name TEXT, comp_date TEXT, comp_type TEXT, amount REAL DEFAULT 0, notes TEXT, created_at TEXT, updated_at TEXT)`)
    db.run(`CREATE TABLE IF NOT EXISTS employee_holidays (id TEXT PRIMARY KEY, holiday_date TEXT, name TEXT, is_weekly_off INTEGER DEFAULT 0, weekday INTEGER, created_at TEXT, updated_at TEXT)`)
    db.run(`CREATE TABLE IF NOT EXISTS employee_payroll_cycles (id TEXT PRIMARY KEY, cycle_month TEXT, period_start TEXT, period_end TEXT, is_finalized INTEGER DEFAULT 0, total_net REAL DEFAULT 0, computed_at TEXT, created_at TEXT, updated_at TEXT)`)
    db.run(`CREATE TABLE IF NOT EXISTS employee_payroll_lines (id TEXT PRIMARY KEY, payroll_cycle_id TEXT, employee_profile_id TEXT, employee_id TEXT, employee_name TEXT, base_salary REAL DEFAULT 0, overtime_normal REAL DEFAULT 0, overtime_holiday REAL DEFAULT 0, late_deduction REAL DEFAULT 0, absence_deduction REAL DEFAULT 0, manual_additions REAL DEFAULT 0, manual_deductions REAL DEFAULT 0, advances REAL DEFAULT 0, net_salary REAL DEFAULT 0, summary_json TEXT, created_at TEXT, updated_at TEXT)`)
    db.run(`CREATE TABLE IF NOT EXISTS treasury_transactions (id TEXT PRIMARY KEY, transaction_type TEXT, amount REAL DEFAULT 0, section TEXT, category TEXT, notes TEXT, transaction_date TEXT, balance_after REAL DEFAULT 0, payment_method TEXT, created_at TEXT, updated_at TEXT)`)
    try { this._sqlRun('ALTER TABLE treasury_transactions ADD COLUMN payment_method TEXT') } catch {}
    try { this._sqlRun('ALTER TABLE treasury_transactions ADD COLUMN section TEXT') } catch {}
    db.run(`CREATE TABLE IF NOT EXISTS finance_request_index (id TEXT PRIMARY KEY, module_key TEXT, request_id TEXT, title TEXT, customer_name TEXT, customer_phone TEXT, customer_national_id TEXT, customer_address TEXT, price REAL DEFAULT 0, paid_amount REAL DEFAULT 0, remaining_amount REAL DEFAULT 0, status TEXT, created_at TEXT, updated_at TEXT)`)
    try { this._sqlRun('ALTER TABLE finance_request_index ADD COLUMN customer_phone TEXT') } catch {}
    try { this._sqlRun('ALTER TABLE finance_request_index ADD COLUMN customer_national_id TEXT') } catch {}
    try { this._sqlRun('ALTER TABLE finance_request_index ADD COLUMN customer_address TEXT') } catch {}
    try { this._sqlRun('ALTER TABLE finance_request_index ADD COLUMN extra_payload TEXT') } catch {}
    db.run(`CREATE TABLE IF NOT EXISTS finance_payment_transactions (id TEXT PRIMARY KEY, module_key TEXT, request_id TEXT, amount REAL DEFAULT 0, payment_date TEXT, method TEXT, notes TEXT, created_at TEXT)`)
    db.run(`CREATE TABLE IF NOT EXISTS finance_expense_transactions (id TEXT PRIMARY KEY, module_key TEXT, request_id TEXT, amount REAL DEFAULT 0, expense_item TEXT, notes TEXT, expense_date TEXT, created_at TEXT)`)
    db.run(`CREATE TABLE IF NOT EXISTS marketing_orders (id TEXT PRIMARY KEY, order_type TEXT, client_data TEXT, establishment_data TEXT, order_data TEXT, price REAL DEFAULT 0, service_expenses REAL DEFAULT 0, net_amount REAL DEFAULT 0, paid_amount REAL DEFAULT 0, created_at TEXT, updated_at TEXT)`)
    try { this._sqlRun('ALTER TABLE marketing_orders ADD COLUMN service_expenses REAL DEFAULT 0') } catch {}
    try { this._sqlRun('ALTER TABLE marketing_orders ADD COLUMN net_amount REAL DEFAULT 0') } catch {}
    try {
      this._sqlRun(`UPDATE marketing_orders SET net_amount =
        (CASE WHEN IFNULL(price,0) - IFNULL(service_expenses,0) > 0 THEN IFNULL(price,0) - IFNULL(service_expenses,0) ELSE 0 END)
        WHERE IFNULL(net_amount,0) = 0`)
    } catch {}
    db.run(`CREATE TABLE IF NOT EXISTS certificates (id TEXT PRIMARY KEY, certificate_type TEXT, client_data TEXT, establishment_data TEXT, form_data TEXT, price REAL DEFAULT 0, paid_amount REAL DEFAULT 0, created_at TEXT, updated_at TEXT)`)
    db.run(`CREATE TABLE IF NOT EXISTS legal_consultations (id TEXT PRIMARY KEY, consultation_type TEXT, client_data TEXT, establishment_data TEXT, form_data TEXT, price REAL DEFAULT 0, service_expenses REAL DEFAULT 0, net_amount REAL DEFAULT 0, paid_amount REAL DEFAULT 0, created_at TEXT, updated_at TEXT)`)
    try { this._sqlRun('ALTER TABLE legal_consultations ADD COLUMN service_expenses REAL DEFAULT 0') } catch {}
    try { this._sqlRun('ALTER TABLE legal_consultations ADD COLUMN net_amount REAL DEFAULT 0') } catch {}
    db.run(`CREATE TABLE IF NOT EXISTS sync_queue (id INTEGER PRIMARY KEY AUTOINCREMENT, tbl TEXT NOT NULL, op TEXT NOT NULL, record_id TEXT, payload TEXT, created_at TEXT)`)

    db.run(`CREATE TABLE IF NOT EXISTS inventory_products (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      sku TEXT,
      unit TEXT,
      default_unit_sale_price REAL DEFAULT 0,
      branch TEXT,
      created_at TEXT,
      updated_at TEXT,
      created_by_user_id TEXT,
      created_by_username TEXT
    )`)
    try { this._sqlRun('ALTER TABLE inventory_products ADD COLUMN default_unit_sale_price REAL DEFAULT 0') } catch {}
    db.run(`CREATE TABLE IF NOT EXISTS inventory_lots (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      qty_initial REAL NOT NULL,
      qty_remaining REAL NOT NULL,
      unit_purchase_price REAL NOT NULL,
      lot_date TEXT,
      notes TEXT,
      branch TEXT,
      created_at TEXT,
      updated_at TEXT,
      created_by_user_id TEXT,
      created_by_username TEXT
    )`)
    db.run(`CREATE TABLE IF NOT EXISTS inventory_sales (
      id TEXT PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'pending',
      total_sale REAL DEFAULT 0,
      total_fifo_cost REAL DEFAULT 0,
      profit REAL DEFAULT 0,
      payment_method TEXT,
      notes TEXT,
      sale_date TEXT,
      branch TEXT,
      rejection_reason TEXT,
      created_at TEXT,
      updated_at TEXT,
      created_by_user_id TEXT,
      created_by_username TEXT
    )`)
    db.run(`CREATE TABLE IF NOT EXISTS inventory_sale_lines (
      id TEXT PRIMARY KEY,
      sale_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      qty REAL NOT NULL,
      unit_sale_price REAL NOT NULL,
      line_total REAL DEFAULT 0,
      fifo_cost_total REAL DEFAULT 0,
      created_at TEXT
    )`)
    db.run(`CREATE TABLE IF NOT EXISTS inventory_daily_closings (
      id TEXT PRIMARY KEY,
      closing_date TEXT NOT NULL,
      branch TEXT,
      total_sales REAL DEFAULT 0,
      total_profit REAL DEFAULT 0,
      total_cogs REAL DEFAULT 0,
      sales_count INTEGER DEFAULT 0,
      notes TEXT,
      closed_at TEXT,
      created_by_username TEXT
    )`)

    const etCount = this._sqlGet('SELECT COUNT(*) as c FROM establishment_types')
    if (etCount && etCount.c === 0) {
      this._sqlRun(`INSERT INTO establishment_types (name, sort_order) VALUES (?, 0), (?, 1), (?, 2), (?, 3)`, ['صيدليات عامة', 'صيدليات مستشفيات', 'مخازن', 'اخرى'])
    }
    const plCount = this._sqlGet('SELECT COUNT(*) as c FROM pharmacy_license_types')
    if (plCount && plCount.c === 0) {
      this._sqlRun(`INSERT INTO pharmacy_license_types (name, sort_order) VALUES (?, 0), (?, 1), (?, 2), (?, 3), (?, 4), (?, 5), (?, 6), (?, 7), (?, 8)`, ['صيدلية عامة', 'محل خزن تابع صيدلية', 'صيدلية خاصة بمستشفى', 'مخازن', 'ملحق تابع مخزن ادوية', 'عيادة خاصة', 'عيادة تخصصية', 'مركز طبي متخصص', 'مستشفى'])
    }
    // Migration: add new license types if missing
    try {
      for (const name of ['محل خزن تابع صيدلية', 'ملحق تابع مخزن ادوية']) {
        const exists = this._sqlGet('SELECT 1 FROM pharmacy_license_types WHERE name = ?', [name])
        if (!exists) this._sqlRun('INSERT OR IGNORE INTO pharmacy_license_types (name, sort_order) VALUES (?, 99)', [name], false)
      }
    } catch (e) {}
    // Migration: rename and reorder license types
    try {
      this._sqlRun(`UPDATE pharmacy_license_types SET name='صيدلية عامة' WHERE name='صيدليات عامة'`, [], false)
      this._sqlRun(`UPDATE pharmacy_license_types SET name='عيادة تخصصية' WHERE name='عيادة البولي'`, [], false)
      this._sqlRun(`UPDATE pharmacy_license_types SET name='مركز طبي متخصص' WHERE name='مركز طبي'`, [], false)
      const order = [['صيدلية عامة', 0], ['محل خزن تابع صيدلية', 1], ['صيدلية خاصة بمستشفى', 2], ['مخازن', 3], ['ملحق تابع مخزن ادوية', 4], ['عيادة خاصة', 5], ['عيادة تخصصية', 6], ['مركز طبي متخصص', 7], ['مستشفى', 8]]
      for (const [name, so] of order) this._sqlRun(`UPDATE pharmacy_license_types SET sort_order=? WHERE name=?`, [so, name], false)
      this._sqlRun(`UPDATE pharmacy_licenses SET license_type='صيدلية عامة' WHERE license_type='صيدليات عامة'`, [], false)
      this._sqlRun(`UPDATE pharmacy_licenses SET license_type='عيادة تخصصية' WHERE license_type='عيادة البولي'`, [], false)
      this._sqlRun(`UPDATE pharmacy_licenses SET license_type='مركز طبي متخصص' WHERE license_type='مركز طبي'`, [], false)
      this._saveSqlite()
    } catch (e) {}
    // Load seed customers when table is empty (fresh install / Setup)
    const custCount = this._sqlGet('SELECT COUNT(*) as c FROM customers')
    if (custCount && custCount.c === 0) {
      this._loadSeedCustomers()
    }
    this._saveSqlite()
  }

  _loadSeedCustomers() {
    if (!this.sqlite) return
    const seedPath = path.join(__dirname, 'seed', 'customers.json')
    try {
      if (fs.existsSync(seedPath)) {
        const raw = fs.readFileSync(seedPath, 'utf8')
        const customers = JSON.parse(raw)
        if (Array.isArray(customers) && customers.length > 0) {
          const now = new Date().toISOString()
          for (const c of customers) {
            const id = c.id || uuidv4()
            this._sqlRun(`INSERT OR REPLACE INTO customers (id,client_name,phone,address,region,area1,area2,total_amount,paid_amount,created_at,updated_at) VALUES (?,?,?,?,?,?,?,0,0,?,?)`,
              [id, c.client_name || '', c.phone || '', c.address || '', c.region || '', c.area1 || '', c.area2 || '', now, now], false)
          }
          this._saveSqlite()
          console.log('Seed customers loaded:', customers.length)
        }
      }
    } catch (e) {
      console.error('Seed load failed:', e)
    }
  }

  async _copyPgToSqlite(client) {
    if (!this.sqlite || !client) return
    try {
      for (const tbl of ['customers', 'establishments', 'pharmacy_licenses', 'customer_payments']) {
        const { rows } = await client.query(`SELECT * FROM ${tbl}`)
        this._sqlRun(`DELETE FROM ${tbl}`, [], false)
        const toVal = (x) => (x instanceof Date ? x.toISOString() : x)
        for (const r of rows) {
          if (tbl === 'customers') {
            const v = [r.id, r.client_name, r.national_id, r.phone, r.email, r.job, r.address, r.neighborhood, r.region, r.area1, r.area2, r.professional_license, r.general_syndicate_registration, r.branch_syndicate, r.branch_syndicate_registration, r.client_classification, r.graduation_year, r.appointment_position, r.manager_record_before ? 1 : 0, r.tasaheel_client ? 1 : 0, r.intrusion_committee ? 1 : 0, r.notes, parseFloat(r.total_amount) || 0, parseFloat(r.paid_amount) || 0, r.created_by_user_id || null, r.created_by_username || null, r.branch || null, toVal(r.created_at), toVal(r.updated_at)]
            this._sqlRun(`INSERT OR REPLACE INTO customers (id,client_name,national_id,phone,email,job,address,neighborhood,region,area1,area2,professional_license,general_syndicate_registration,branch_syndicate,branch_syndicate_registration,client_classification,graduation_year,appointment_position,manager_record_before,tasaheel_client,intrusion_committee,notes,total_amount,paid_amount,created_by_user_id,created_by_username,branch,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, v, false)
          } else if (tbl === 'customer_payments') {
            this._sqlRun(`INSERT OR REPLACE INTO customer_payments (id,customer_id,amount,payment_date,details,created_at) VALUES (?,?,?,?,?,?)`, [r.id, r.customer_id, parseFloat(r.amount), toVal(r.payment_date), r.details || '', toVal(r.created_at)], false)
          } else if (tbl === 'establishments') {
            const v = [r.id, r.establishment_name, r.address, r.location, r.establishment_type, r.establishment_status, r.status_date, r.license_date, r.license_number, r.neighborhood, r.property_owner, r.shop_possession, r.license_holder, r.establishment_manager, r.management_registration_date, r.notes, r.clients_count || 0, r.tasaheel_client ? 1 : 0, toVal(r.created_at), toVal(r.updated_at)]
            this._sqlRun(`INSERT OR REPLACE INTO establishments (id,establishment_name,address,location,establishment_type,establishment_status,status_date,license_date,license_number,neighborhood,property_owner,shop_possession,license_holder,establishment_manager,management_registration_date,notes,clients_count,tasaheel_client,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, v, false)
          } else if (tbl === 'pharmacy_licenses') {
            const v = [r.id, r.establishment_id, r.license_type, r.client_name, r.client_address, r.client_national_id, r.client_mobile, r.client_email, r.client_job, r.client_role, parseFloat(r.service_value) || 0, parseFloat(r.service_expenses) || 0, parseFloat(r.net_amount) || 0, parseFloat(r.amount_paid) || 0, r.proposed_end_date, r.location_data, toVal(r.created_at), toVal(r.updated_at)]
            this._sqlRun(`INSERT OR REPLACE INTO pharmacy_licenses (id,establishment_id,license_type,client_name,client_address,client_national_id,client_mobile,client_email,client_job,client_role,service_value,service_expenses,net_amount,amount_paid,proposed_end_date,location_data,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, v, false)
          }
        }
      }
      this._saveSqlite()
    } catch (e) {
      console.error('Copy PG to SQLite failed:', e)
    }
  }

  _startConnectionMonitor() {
    if (this._connectionCheckInterval) return
    this._connectionCheckInterval = setInterval(async () => {
      if (this.pool) {
        try {
          const c = await this.pool.connect()
          c.release()
          if (!this.isOnline) {
            this.isOnline = true
            await this._syncOfflineToPg()
            this._onConnectionChange?.(true)
          }
        } catch {
          if (this.isOnline) {
            this.isOnline = false
            this._onConnectionChange?.(false)
          }
        }
      } else {
        try {
          const config = getConfig()
          const pool = new Pool(config)
          const c = await pool.connect()
          c.release()
          this.pool = pool
          const client = await this.pool.connect()
          try {
            await this._ensurePgTables(client)
          } finally {
            client.release()
          }
          this.isOnline = true
          await this._syncOfflineToPg()
          this._onConnectionChange?.(true)
        } catch {
          if (this.isOnline) {
            this.isOnline = false
            this._onConnectionChange?.(false)
          }
        }
      }
    }, 15000)
  }

  async _syncOfflineToPg() {
    if (!this.sqlite || !this.pool) return
    const rows = this._sqlAll('SELECT * FROM sync_queue ORDER BY id')
    for (const row of rows) {
      try {
        const payload = row.payload ? JSON.parse(row.payload) : {}
        if (row.tbl === 'customers' && row.op === 'insert') {
          const d = payload
          const now = new Date().toISOString()
          await this._pgQuery(
            `INSERT INTO customers (id,client_name,national_id,phone,email,job,address,neighborhood,region,area1,area2,professional_license,general_syndicate_registration,branch_syndicate,branch_syndicate_registration,client_classification,graduation_year,appointment_position,manager_record_before,tasaheel_client,intrusion_committee,notes,total_amount,paid_amount,created_by_user_id,created_by_username,branch,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29) ON CONFLICT (id) DO NOTHING`,
            [d.id, d.client_name||null, d.national_id||null, d.phone||null, d.email||null, d.job||null, d.address||null, d.neighborhood||null, d.region||null, d.area1||null, d.area2||null, d.professional_license||null, d.general_syndicate_registration||null, d.branch_syndicate||null, d.branch_syndicate_registration||null, d.client_classification||null, d.graduation_year||null, d.appointment_position||null, !!d.manager_record_before, !!d.tasaheel_client, !!d.intrusion_committee, d.notes||null, parseFloat(d.total_amount)||0, parseFloat(d.paid_amount)||0, d.created_by_user_id||null, d.created_by_username||null, d.branch||null, now, now]
          )
        } else if (row.tbl === 'customers' && row.op === 'update') {
          const d = payload
          const f = ['client_name','national_id','phone','email','job','address','neighborhood','region','area1','area2','professional_license','general_syndicate_registration','branch_syndicate','branch_syndicate_registration','client_classification','graduation_year','appointment_position','manager_record_before','tasaheel_client','intrusion_committee','notes','total_amount','paid_amount']
          const sets = f.filter(k => d[k] !== undefined).map((k, i) => `${k}=$${i+2}`).join(',')
          const vals = f.filter(k => d[k] !== undefined).map(k => ['manager_record_before','tasaheel_client','intrusion_committee'].includes(k) ? !!d[k] : (['total_amount','paid_amount'].includes(k) ? parseFloat(d[k])||0 : d[k]))
          if (vals.length) await this._pgQuery(`UPDATE customers SET ${sets}, updated_at=NOW() WHERE id=$1`, [row.record_id, ...vals])
        } else if (row.tbl === 'customers' && row.op === 'delete') {
          await this._pgQuery('DELETE FROM customer_payments WHERE customer_id=$1', [row.record_id])
          await this._pgQuery('DELETE FROM customers WHERE id=$1', [row.record_id])
        } else if (row.tbl === 'customer_payments' && row.op === 'insert') {
          const d = payload
          const uid = d.created_by_user_id ?? null
          const uname = d.created_by_username ?? null
          const br = d.branch ?? null
          await this._pgQuery('INSERT INTO customer_payments (customer_id,amount,payment_date,details,created_by_user_id,created_by_username,branch,created_at) VALUES ($1,$2,NOW(),$3,$4,$5,$6,NOW())', [d.customer_id, parseFloat(d.amount), d.details || '', uid, uname, br])
          await this._pgQuery('UPDATE customers SET paid_amount=paid_amount+$2, updated_at=NOW() WHERE id=$1', [d.customer_id, parseFloat(d.amount)])
        } else if (row.tbl === 'establishments' && row.op === 'insert') {
          const d = payload
          const now = new Date().toISOString()
          await this._pgQuery(
            `INSERT INTO establishments (id,establishment_name,address,location,establishment_type,establishment_status,status_date,license_date,license_number,neighborhood,property_owner,shop_possession,license_holder,establishment_manager,management_registration_date,notes,clients_count,tasaheel_client,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$19) ON CONFLICT (id) DO NOTHING`,
            [d.id, d.establishment_name||null, d.address||null, d.location||null, d.establishment_type||null, d.establishment_status||null, d.status_date||null, d.license_date||null, d.license_number||null, d.neighborhood||null, d.property_owner||null, d.shop_possession||null, d.license_holder||null, d.establishment_manager||null, d.management_registration_date||null, d.notes||null, parseInt(d.clients_count)||0, !!d.tasaheel_client, now]
          )
        } else if (row.tbl === 'establishments' && row.op === 'update') {
          const d = payload
          const f = ['establishment_name','address','location','establishment_type','establishment_status','status_date','license_date','license_number','neighborhood','property_owner','shop_possession','license_holder','establishment_manager','management_registration_date','notes','clients_count','tasaheel_client']
          const sets = f.filter(k => d[k] !== undefined).map((k, i) => `${k}=$${i+2}`).join(',')
          const vals = f.filter(k => d[k] !== undefined).map(k => k === 'tasaheel_client' ? !!d[k] : (k === 'clients_count' ? parseInt(d[k])||0 : d[k]))
          if (vals.length) await this._pgQuery(`UPDATE establishments SET ${sets}, updated_at=NOW() WHERE id=$1`, [row.record_id, ...vals])
        } else if (row.tbl === 'establishments' && row.op === 'delete') {
          await this._pgQuery('DELETE FROM pharmacy_licenses WHERE establishment_id=$1', [row.record_id])
          await this._pgQuery('DELETE FROM establishments WHERE id=$1', [row.record_id])
        } else if (row.tbl === 'pharmacy_licenses' && row.op === 'insert') {
          const d = payload
          const now = new Date().toISOString()
          await this._pgQuery(
            `INSERT INTO pharmacy_licenses (id,establishment_id,license_type,client_name,client_address,client_national_id,client_mobile,client_email,client_job,client_role,service_value,service_expenses,net_amount,amount_paid,proposed_end_date,location_data,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$17) ON CONFLICT (id) DO NOTHING`,
            [d.id, d.establishment_id||null, d.license_type||null, d.client_name||null, d.client_address||null, d.client_national_id||null, d.client_mobile||null, d.client_email||null, d.client_job||null, d.client_role||null, parseFloat(d.service_value)||0, parseFloat(d.service_expenses)||0, parseFloat(d.net_amount)||0, parseFloat(d.amount_paid)||0, d.proposed_end_date||null, d.location_data||null, now]
          )
        } else if (row.tbl === 'pharmacy_licenses' && row.op === 'update') {
          const d = payload
          const f = ['establishment_id','license_type','client_name','client_address','client_national_id','client_mobile','client_email','client_job','client_role','service_value','service_expenses','net_amount','amount_paid','proposed_end_date','location_data']
          const sets = f.filter(k => d[k] !== undefined).map((k, i) => `${k}=$${i+2}`).join(',')
          const vals = f.filter(k => d[k] !== undefined).map(k => ['service_value','service_expenses','net_amount','amount_paid'].includes(k) ? parseFloat(d[k])||0 : d[k])
          if (vals.length) await this._pgQuery(`UPDATE pharmacy_licenses SET ${sets}, updated_at=NOW() WHERE id=$1`, [row.record_id, ...vals])
        } else if (row.tbl === 'pharmacy_licenses' && row.op === 'delete') {
          await this._pgQuery('DELETE FROM pharmacy_licenses WHERE id=$1', [row.record_id])
        }
        this._sqlRun('DELETE FROM sync_queue WHERE id=?', [row.id], false)
      } catch (e) {
        console.error('Sync item failed:', row, e)
      }
    }
    this._saveSqlite()
    // Refresh SQLite cache from PG
    if (this.pool) {
      const client = await this.pool.connect()
      try {
        await this._copyPgToSqlite(client)
      } finally {
        client.release()
      }
    }
  }

  async _pgQuery(text, params = []) {
    if (!this.pool) throw new Error('PostgreSQL not connected')
    return this.pool.query(text, params)
  }

  _addToSyncQueue(tbl, op, recordId, payload) {
    if (!this.sqlite) return
    this._sqlRun('INSERT INTO sync_queue (tbl, op, record_id, payload, created_at) VALUES (?,?,?,?,?)', [tbl, op, recordId, JSON.stringify(payload || {}), new Date().toISOString()])
  }

  getPendingOfflineCount() {
    if (!this.sqlite) return 0
    const r = this._sqlGet('SELECT COUNT(*) as c FROM sync_queue')
    return r ? r.c : 0
  }

  isConnected() {
    return this.isOnline
  }

  async _ensurePgTables(client) {
    const queries = [
      `CREATE TABLE IF NOT EXISTS customers (id VARCHAR(36) PRIMARY KEY, client_name VARCHAR(255), national_id VARCHAR(50), phone VARCHAR(50), email VARCHAR(255), job VARCHAR(255), address VARCHAR(500), neighborhood VARCHAR(255), region VARCHAR(255), area1 VARCHAR(255), area2 VARCHAR(255), professional_license VARCHAR(255), general_syndicate_registration VARCHAR(255), branch_syndicate VARCHAR(255), branch_syndicate_registration VARCHAR(255), client_classification VARCHAR(255), graduation_year VARCHAR(20), appointment_position VARCHAR(255), manager_record_before BOOLEAN DEFAULT FALSE, tasaheel_client BOOLEAN DEFAULT FALSE, intrusion_committee BOOLEAN DEFAULT FALSE, notes TEXT, total_amount DECIMAL(15,2) DEFAULT 0, paid_amount DECIMAL(15,2) DEFAULT 0, created_at TIMESTAMP, updated_at TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS customer_payments (id SERIAL PRIMARY KEY, customer_id VARCHAR(36) NOT NULL, amount DECIMAL(15,2) NOT NULL, payment_date TIMESTAMP NOT NULL, details TEXT, created_at TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS establishment_types (id SERIAL PRIMARY KEY, name VARCHAR(255) UNIQUE NOT NULL, sort_order INTEGER DEFAULT 0)`,
      `CREATE TABLE IF NOT EXISTS establishments (id VARCHAR(36) PRIMARY KEY, establishment_name VARCHAR(255), address VARCHAR(500), location VARCHAR(500), establishment_type VARCHAR(255), establishment_status VARCHAR(255), status_date VARCHAR(50), license_date VARCHAR(50), license_number VARCHAR(255), neighborhood VARCHAR(255), property_owner VARCHAR(255), shop_possession VARCHAR(255), license_holder VARCHAR(255), establishment_manager VARCHAR(255), management_registration_date VARCHAR(50), notes TEXT, clients_count INTEGER DEFAULT 0, tasaheel_client BOOLEAN DEFAULT FALSE, created_at TIMESTAMP, updated_at TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS pharmacy_license_types (id SERIAL PRIMARY KEY, name VARCHAR(255) UNIQUE NOT NULL, sort_order INTEGER DEFAULT 0)`,
      `CREATE TABLE IF NOT EXISTS pharmacy_licenses (id VARCHAR(36) PRIMARY KEY, establishment_id VARCHAR(36), license_type VARCHAR(255), client_name VARCHAR(255), client_address VARCHAR(500), client_national_id VARCHAR(50), client_mobile VARCHAR(50), client_email VARCHAR(255), client_job VARCHAR(255), client_role VARCHAR(255), service_value DECIMAL(15,2) DEFAULT 0, service_expenses DECIMAL(15,2) DEFAULT 0, net_amount DECIMAL(15,2) DEFAULT 0, amount_paid DECIMAL(15,2) DEFAULT 0, proposed_end_date VARCHAR(50), location_data TEXT, created_at TIMESTAMP, updated_at TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS pharmacy_marketing_sale (id VARCHAR(36) PRIMARY KEY, customer_id VARCHAR(36), establishment_id VARCHAR(36), client_data TEXT, establishment_data TEXT, marketing_data TEXT, media_json TEXT, price DECIMAL(14,2) DEFAULT 0, paid_amount DECIMAL(14,2) DEFAULT 0, created_at TIMESTAMP, updated_at TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS preliminary_inspection_sale (id VARCHAR(36) PRIMARY KEY, client_data TEXT, pharmacist_data TEXT, marketing_data TEXT, media_json TEXT, price DECIMAL(14,2) DEFAULT 0, paid_amount DECIMAL(14,2) DEFAULT 0, created_at TIMESTAMP, updated_at TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS licensed_warehouse_marketing (id VARCHAR(36) PRIMARY KEY, customer_id VARCHAR(36), establishment_id VARCHAR(36), client_data TEXT, establishment_data TEXT, marketing_data TEXT, media_json TEXT, price DECIMAL(14,2) DEFAULT 0, paid_amount DECIMAL(14,2) DEFAULT 0, created_at TIMESTAMP, updated_at TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS place_warehouse_marketing (id VARCHAR(36) PRIMARY KEY, client_data TEXT, marketing_data TEXT, media_json TEXT, price DECIMAL(14,2) DEFAULT 0, paid_amount DECIMAL(14,2) DEFAULT 0, created_at TIMESTAMP, updated_at TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS clinic_medical_center_marketing (id VARCHAR(36) PRIMARY KEY, client_data TEXT, marketing_data TEXT, media_json TEXT, price DECIMAL(14,2) DEFAULT 0, paid_amount DECIMAL(14,2) DEFAULT 0, created_at TIMESTAMP, updated_at TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS pharmacist_registration (id VARCHAR(36) PRIMARY KEY, registration_type VARCHAR(50), pharmacist_data TEXT, request_data TEXT, ownership_data TEXT, price DECIMAL(14,2) DEFAULT 0, paid_amount DECIMAL(14,2) DEFAULT 0, created_at TIMESTAMP, updated_at TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS engineering_drawing_request (id VARCHAR(36) PRIMARY KEY, client_data TEXT, store_data TEXT, owner_data TEXT, media_json TEXT, price DECIMAL(14,2) DEFAULT 0, paid_amount DECIMAL(14,2) DEFAULT 0, created_at TIMESTAMP, updated_at TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS facility_search_request (id VARCHAR(36) PRIMARY KEY, search_type VARCHAR(50), client_data TEXT, store_data TEXT, holder_data TEXT, price DECIMAL(14,2) DEFAULT 0, paid_amount DECIMAL(14,2) DEFAULT 0, created_at TIMESTAMP, updated_at TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS employee_accounts_profiles (id VARCHAR(36) PRIMARY KEY, employee_id VARCHAR(50), employee_name VARCHAR(255), hourly_rate DECIMAL(12,2) DEFAULT 0, monthly_hours INTEGER DEFAULT 176, grace_minutes INTEGER DEFAULT 15, overtime_normal_multiplier DECIMAL(5,2) DEFAULT 1.25, overtime_holiday_multiplier DECIMAL(5,2) DEFAULT 1.5, is_active BOOLEAN DEFAULT TRUE, work_start_hour VARCHAR(10) DEFAULT '09:00', work_hours_per_day DECIMAL(4,1) DEFAULT 8, created_at TIMESTAMP, updated_at TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS employee_attendance_logs (id VARCHAR(36) PRIMARY KEY, employee_profile_id VARCHAR(36), employee_id VARCHAR(50), employee_name VARCHAR(255), work_date VARCHAR(20), check_in_time VARCHAR(10), check_out_time VARCHAR(10), worked_minutes INTEGER DEFAULT 0, late_minutes INTEGER DEFAULT 0, overtime_minutes_normal INTEGER DEFAULT 0, overtime_minutes_holiday INTEGER DEFAULT 0, absent_days DECIMAL(6,2) DEFAULT 0, notes TEXT, created_at TIMESTAMP, updated_at TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS employee_compensations (id VARCHAR(36) PRIMARY KEY, employee_profile_id VARCHAR(36), employee_id VARCHAR(50), employee_name VARCHAR(255), comp_date VARCHAR(20), comp_type VARCHAR(30), amount DECIMAL(12,2) DEFAULT 0, notes TEXT, created_at TIMESTAMP, updated_at TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS employee_holidays (id VARCHAR(36) PRIMARY KEY, holiday_date VARCHAR(20), name VARCHAR(255), is_weekly_off BOOLEAN DEFAULT FALSE, weekday INTEGER, created_at TIMESTAMP, updated_at TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS employee_payroll_cycles (id VARCHAR(36) PRIMARY KEY, cycle_month VARCHAR(20), period_start VARCHAR(20), period_end VARCHAR(20), is_finalized BOOLEAN DEFAULT FALSE, total_net DECIMAL(14,2) DEFAULT 0, computed_at TIMESTAMP, created_at TIMESTAMP, updated_at TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS employee_payroll_lines (id VARCHAR(36) PRIMARY KEY, payroll_cycle_id VARCHAR(36), employee_profile_id VARCHAR(36), employee_id VARCHAR(50), employee_name VARCHAR(255), base_salary DECIMAL(14,2) DEFAULT 0, overtime_normal DECIMAL(14,2) DEFAULT 0, overtime_holiday DECIMAL(14,2) DEFAULT 0, late_deduction DECIMAL(14,2) DEFAULT 0, absence_deduction DECIMAL(14,2) DEFAULT 0, manual_additions DECIMAL(14,2) DEFAULT 0, manual_deductions DECIMAL(14,2) DEFAULT 0, advances DECIMAL(14,2) DEFAULT 0, net_salary DECIMAL(14,2) DEFAULT 0, summary_json TEXT, created_at TIMESTAMP, updated_at TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS treasury_transactions (id VARCHAR(36) PRIMARY KEY, transaction_type VARCHAR(20), amount DECIMAL(14,2) DEFAULT 0, section VARCHAR(100), category TEXT, notes TEXT, transaction_date VARCHAR(20), balance_after DECIMAL(14,2) DEFAULT 0, created_at TIMESTAMP, updated_at TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS finance_request_index (id VARCHAR(36) PRIMARY KEY, module_key VARCHAR(100), request_id VARCHAR(36), title VARCHAR(255), customer_name VARCHAR(255), price DECIMAL(14,2) DEFAULT 0, paid_amount DECIMAL(14,2) DEFAULT 0, remaining_amount DECIMAL(14,2) DEFAULT 0, status VARCHAR(50), created_at TIMESTAMP, updated_at TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS finance_payment_transactions (id VARCHAR(36) PRIMARY KEY, module_key VARCHAR(100), request_id VARCHAR(36), amount DECIMAL(14,2) DEFAULT 0, payment_date VARCHAR(20), method VARCHAR(100), notes TEXT, created_at TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS finance_expense_transactions (id VARCHAR(36) PRIMARY KEY, module_key VARCHAR(100), request_id VARCHAR(36), amount DECIMAL(14,2) DEFAULT 0, expense_item VARCHAR(255), notes TEXT, expense_date VARCHAR(20), created_at TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS marketing_orders (id VARCHAR(36) PRIMARY KEY, order_type VARCHAR(50), client_data TEXT, establishment_data TEXT, order_data TEXT, price DECIMAL(14,2) DEFAULT 0, service_expenses DECIMAL(14,2) DEFAULT 0, net_amount DECIMAL(14,2) DEFAULT 0, paid_amount DECIMAL(14,2) DEFAULT 0, created_at TIMESTAMP, updated_at TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS certificates (id VARCHAR(36) PRIMARY KEY, certificate_type VARCHAR(50), client_data TEXT, establishment_data TEXT, form_data TEXT, price DECIMAL(14,2) DEFAULT 0, paid_amount DECIMAL(14,2) DEFAULT 0, created_at TIMESTAMP, updated_at TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS legal_consultations (id VARCHAR(36) PRIMARY KEY, consultation_type VARCHAR(50), client_data TEXT, establishment_data TEXT, form_data TEXT, price DECIMAL(14,2) DEFAULT 0, service_expenses DECIMAL(14,2) DEFAULT 0, net_amount DECIMAL(14,2) DEFAULT 0, paid_amount DECIMAL(14,2) DEFAULT 0, created_at TIMESTAMP, updated_at TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS inventory_products (id VARCHAR(36) PRIMARY KEY, name VARCHAR(500) NOT NULL, sku VARCHAR(255), unit VARCHAR(50), default_unit_sale_price DECIMAL(18,4) DEFAULT 0, branch VARCHAR(20), created_at TIMESTAMP, updated_at TIMESTAMP, created_by_user_id VARCHAR(36), created_by_username VARCHAR(255))`,
      `CREATE TABLE IF NOT EXISTS inventory_lots (id VARCHAR(36) PRIMARY KEY, product_id VARCHAR(36) NOT NULL, qty_initial DECIMAL(18,4) NOT NULL, qty_remaining DECIMAL(18,4) NOT NULL, unit_purchase_price DECIMAL(18,4) NOT NULL, lot_date VARCHAR(20), notes TEXT, branch VARCHAR(20), created_at TIMESTAMP, updated_at TIMESTAMP, created_by_user_id VARCHAR(36), created_by_username VARCHAR(255))`,
      `CREATE TABLE IF NOT EXISTS inventory_sales (id VARCHAR(36) PRIMARY KEY, status VARCHAR(20) NOT NULL DEFAULT 'pending', total_sale DECIMAL(18,4) DEFAULT 0, total_fifo_cost DECIMAL(18,4) DEFAULT 0, profit DECIMAL(18,4) DEFAULT 0, payment_method VARCHAR(20), notes TEXT, sale_date VARCHAR(20), branch VARCHAR(20), rejection_reason TEXT, created_at TIMESTAMP, updated_at TIMESTAMP, created_by_user_id VARCHAR(36), created_by_username VARCHAR(255))`,
      `CREATE TABLE IF NOT EXISTS inventory_sale_lines (id VARCHAR(36) PRIMARY KEY, sale_id VARCHAR(36) NOT NULL, product_id VARCHAR(36) NOT NULL, qty DECIMAL(18,4) NOT NULL, unit_sale_price DECIMAL(18,4) NOT NULL, line_total DECIMAL(18,4) DEFAULT 0, fifo_cost_total DECIMAL(18,4) DEFAULT 0, created_at TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS inventory_daily_closings (id VARCHAR(36) PRIMARY KEY, closing_date VARCHAR(20) NOT NULL, branch VARCHAR(20), total_sales DECIMAL(18,4) DEFAULT 0, total_profit DECIMAL(18,4) DEFAULT 0, total_cogs DECIMAL(18,4) DEFAULT 0, sales_count INTEGER DEFAULT 0, notes TEXT, closed_at TIMESTAMP, created_by_username VARCHAR(255))`
    ]
    for (const q of queries) await client.query(q)
    const { rows: et } = await client.query('SELECT COUNT(*) as c FROM establishment_types')
    if (parseInt(et[0].c) === 0) await client.query(`INSERT INTO establishment_types (name, sort_order) VALUES ('صيدليات عامة', 0), ('صيدليات مستشفيات', 1), ('مخازن', 2), ('اخرى', 3)`)
    const { rows: pl } = await client.query('SELECT COUNT(*) as c FROM pharmacy_license_types')
    if (parseInt(pl[0].c) === 0) await client.query(`INSERT INTO pharmacy_license_types (name, sort_order) VALUES ('صيدلية عامة', 0), ('صيدلية خاصة بمستشفى', 1), ('مخازن', 2), ('عيادة خاصة', 3), ('عيادة تخصصية', 4), ('مركز طبي متخصص', 5), ('مستشفى', 6)`)
    try {
      await client.query(`UPDATE pharmacy_license_types SET name='صيدلية عامة' WHERE name='صيدليات عامة'`)
      await client.query(`UPDATE pharmacy_license_types SET name='عيادة تخصصية' WHERE name='عيادة البولي'`)
      await client.query(`UPDATE pharmacy_license_types SET name='مركز طبي متخصص' WHERE name='مركز طبي'`)
      const order = [['صيدلية عامة', 0], ['صيدلية خاصة بمستشفى', 1], ['مخازن', 2], ['عيادة خاصة', 3], ['عيادة تخصصية', 4], ['مركز طبي متخصص', 5], ['مستشفى', 6]]
      for (const [name, so] of order) await client.query('UPDATE pharmacy_license_types SET sort_order=$1 WHERE name=$2', [so, name])
      await client.query(`UPDATE pharmacy_licenses SET license_type='صيدلية عامة' WHERE license_type='صيدليات عامة'`)
      await client.query(`UPDATE pharmacy_licenses SET license_type='عيادة تخصصية' WHERE license_type='عيادة البولي'`)
      await client.query(`UPDATE pharmacy_licenses SET license_type='مركز طبي متخصص' WHERE license_type='مركز طبي'`)
    } catch (e) {}
    try { await client.query(`ALTER TABLE employee_accounts_profiles ADD COLUMN IF NOT EXISTS work_start_hour VARCHAR(10) DEFAULT '09:00'`) } catch {}
    try { await client.query(`ALTER TABLE employee_accounts_profiles ADD COLUMN IF NOT EXISTS work_hours_per_day DECIMAL(4,1) DEFAULT 8`) } catch {}
    try { await client.query(`ALTER TABLE pharmacy_licenses ADD COLUMN IF NOT EXISTS service_expenses DECIMAL(15,2) DEFAULT 0`) } catch {}
    try { await client.query(`ALTER TABLE pharmacy_licenses ADD COLUMN IF NOT EXISTS net_amount DECIMAL(15,2) DEFAULT 0`) } catch {}
    try { await client.query(`ALTER TABLE legal_consultations ADD COLUMN IF NOT EXISTS service_expenses DECIMAL(14,2) DEFAULT 0`) } catch {}
    try { await client.query(`ALTER TABLE legal_consultations ADD COLUMN IF NOT EXISTS net_amount DECIMAL(14,2) DEFAULT 0`) } catch {}
    try { await client.query(`ALTER TABLE marketing_orders ADD COLUMN IF NOT EXISTS service_expenses DECIMAL(14,2) DEFAULT 0`) } catch {}
    try { await client.query(`ALTER TABLE marketing_orders ADD COLUMN IF NOT EXISTS net_amount DECIMAL(14,2) DEFAULT 0`) } catch {}
    try {
      await client.query(`UPDATE marketing_orders SET net_amount = GREATEST(0::numeric, COALESCE(price,0) - COALESCE(service_expenses,0)) WHERE COALESCE(net_amount,0) = 0`)
    } catch {}
    const branchColTables = ['customers', 'customer_payments', 'establishments', 'pharmacy_licenses', 'pharmacy_marketing_sale', 'preliminary_inspection_sale', 'licensed_warehouse_marketing', 'place_warehouse_marketing', 'clinic_medical_center_marketing', 'pharmacist_registration', 'engineering_drawing_request', 'facility_search_request', 'marketing_orders', 'certificates', 'legal_consultations', 'finance_request_index', 'finance_payment_transactions', 'finance_expense_transactions', 'treasury_transactions', 'employee_accounts_profiles', 'employee_attendance_logs', 'employee_compensations', 'inventory_products', 'inventory_lots', 'inventory_sales', 'inventory_daily_closings']
    for (const t of branchColTables) {
      try { await client.query(`ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS created_by_user_id VARCHAR(36)`) } catch {}
      try { await client.query(`ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS created_by_username VARCHAR(150)`) } catch {}
      try { await client.query(`ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS branch VARCHAR(20)`) } catch {}
    }
    try { await client.query(`ALTER TABLE treasury_transactions ADD COLUMN IF NOT EXISTS payment_method VARCHAR(20)`) } catch {}
    try { await client.query(`ALTER TABLE treasury_transactions ADD COLUMN IF NOT EXISTS section VARCHAR(100)`) } catch {}
    try { await client.query(`ALTER TABLE inventory_products ADD COLUMN IF NOT EXISTS default_unit_sale_price DECIMAL(18,4) DEFAULT 0`) } catch {}
  }

  _query(text, params = []) {
    if (this.isOnline && this.pool) return this.pool.query(text, params)
    throw new Error('Database not available')
  }

  async close() {
    if (this._connectionCheckInterval) {
      clearInterval(this._connectionCheckInterval)
      this._connectionCheckInterval = null
    }
    if (this.pool) {
      await this.pool.end()
      this.pool = null
    }
    if (this.sqlite) {
      try {
        this.sqlite.close()
      } catch {}
      this.sqlite = null
    }
    this.isOnline = false
  }

  // --- Sync / Device ---
  async getDeviceId() {
    let id = store.get('device_id')
    if (!id) {
      id = uuidv4()
      store.set('device_id', id)
    }
    return id
  }

  async getPendingSyncRecords() {
    return []
  }

  async markAsSynced() {}
  async updateSyncStatus() {}

  async getSyncStatus() {
    if (this.isOnline && this.pool) {
      try {
        const deviceId = await this.getDeviceId()
        const { rows } = await this._pgQuery('SELECT last_sync_timestamp FROM sync_logs WHERE device_id = $1 ORDER BY last_sync_timestamp DESC LIMIT 1', [deviceId])
        if (rows.length) return { last_sync_timestamp: rows[0].last_sync_timestamp }
      } catch {}
    }
    return null
  }

  // --- Employees (users - PG only, no offline support) ---
  async getEmployees() {
    if (!this.isOnline || !this.pool) return []
    try {
      const { rows } = await this._pgQuery('SELECT id, username, role, branch, is_active, created_at, updated_at FROM users ORDER BY username')
      return rows
    } catch {
      return []
    }
  }

  async createEmployee(data) {
    if (!this.isOnline || !this.pool) return { success: false, error: 'غير متصل - الموظفون يتطلبون اتصالاً بالخادم' }
    const id = data.id || uuidv4()
    const password = hashPassword(data.password || 'temp123456')
    const now = new Date().toISOString()
    const branch = data.branch || null
    await this._pgQuery(
      `INSERT INTO users (id, username, password, role, branch, is_active, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $7)`,
      [id, data.username, password, data.role || 'Employee', branch, data.is_active !== false, now]
    )
    return { success: true, id }
  }

  async updateEmployee(id, data) {
    if (!this.isOnline || !this.pool) return { success: false, error: 'غير متصل' }
    const updates = [], params = []
    let i = 1
    if (data.username !== undefined) { updates.push(`username = $${i++}`); params.push(data.username) }
    if (data.role !== undefined) { updates.push(`role = $${i++}`); params.push(data.role) }
    if (data.branch !== undefined) { updates.push(`branch = $${i++}`); params.push(data.branch || null) }
    if (data.is_active !== undefined) { updates.push(`is_active = $${i++}`); params.push(data.is_active) }
    if (data.password && data.password.length) { updates.push(`password = $${i++}`); params.push(hashPassword(data.password)) }
    if (updates.length === 0) return { success: true }
    updates.push(`updated_at = $${i}`)
    params.push(new Date().toISOString(), id)
    await this._pgQuery(`UPDATE users SET ${updates.join(', ')} WHERE id = $${i + 1}`, params)
    return { success: true }
  }

  async deleteEmployee(id) {
    if (!this.isOnline || !this.pool) return { success: false, error: 'غير متصل' }
    await this._pgQuery('DELETE FROM users WHERE id = $1', [id])
    return { success: true }
  }

  async upsertEmployee(data) {
    if (!this.isOnline || !this.pool) return { success: true }
    const id = data.id || uuidv4()
    const now = data.updated_at || new Date().toISOString()
    const created = data.created_at || now
    const branch = data.branch || null
    await this._pgQuery(
      `INSERT INTO users (id, username, password, role, branch, is_active, created_at, updated_at) VALUES ($1, $2, '', $3, $4, $5, $6, $7) ON CONFLICT (id) DO UPDATE SET username = $2, role = $3, branch = $4, is_active = $5, updated_at = $7`,
      [id, data.username, data.role || 'Employee', branch, data.is_active !== false, created, now]
    )
    return { success: true }
  }

  // --- Customers ---
  async getCustomers(searchQuery, searchByName, branchFilter, limit = 150, offset = 0) {
    if (this.isOnline && this.pool) return this._getCustomersPg(searchQuery, searchByName, branchFilter, limit, offset)
    if (this.sqlite) return this._getCustomersSqlite(searchQuery, searchByName, branchFilter, limit, offset)
    return { items: [], total: 0 }
  }

  async _getCustomersPg(searchQuery, searchByName, branchFilter, limit, offset) {
    let q = 'SELECT * FROM customers'
    const params = []
    const conditions = []
    const sq = normalizeSearchQuery(searchQuery)
    if (sq) {
      const p = `%${sq}%`
      conditions.push(searchByName ? 'client_name ILIKE $1' : 'client_name ILIKE $1 OR national_id ILIKE $1 OR phone ILIKE $1 OR email ILIKE $1 OR address ILIKE $1 OR job ILIKE $1 OR neighborhood ILIKE $1')
      params.push(p)
    }
    if (branchFilter) {
      conditions.push(`branch = $${params.length + 1}`)
      params.push(branchFilter)
    }
    const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
    const countRes = await this._pgQuery('SELECT COUNT(*)::int AS c FROM customers' + where, params)
    const total = countRes.rows[0]?.c || 0
    q = 'SELECT * FROM customers' + where + ' ORDER BY created_at DESC NULLS LAST LIMIT $' + (params.length + 1) + ' OFFSET $' + (params.length + 2)
    params.push(Math.min(limit, 100000), Math.max(0, offset))
    const { rows } = await this._pgQuery(q, params)
    const items = rows.map(r => ({ ...r, manager_record_before: !!r.manager_record_before, tasaheel_client: !!r.tasaheel_client, intrusion_committee: !!r.intrusion_committee }))
    return { items, total }
  }

  _getCustomersSqlite(searchQuery, searchByName, branchFilter, limit, offset) {
    const conditions = []
    const params = []
    const sq = normalizeSearchQuery(searchQuery)
    if (branchFilter) {
      conditions.push('branch = ?')
      params.push(branchFilter)
    }
    const baseWhere = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
    const mapRow = (r) => ({ ...r, manager_record_before: !!r.manager_record_before, tasaheel_client: !!r.tasaheel_client, intrusion_committee: !!r.intrusion_committee })

    if (!sq) {
      const countRow = this._sqlGet('SELECT COUNT(*) as c FROM customers' + baseWhere, params)
      const total = countRow?.c || 0
      const l = Math.min(limit, 100000)
      const o = Math.max(0, offset)
      const rows = this._sqlAll('SELECT * FROM customers' + baseWhere + ' ORDER BY created_at DESC LIMIT ? OFFSET ?', [...params, l, o])
      return { items: rows.map(mapRow), total }
    }

    const cap = Math.min(SQLITE_UTF8_SEARCH_SCAN, 50000)
    const allRows = this._sqlAll(
      'SELECT * FROM customers' + baseWhere + ' ORDER BY created_at DESC LIMIT ?',
      [...params, cap]
    )
    const filtered = allRows.filter((r) => {
      if (searchByName) return textContainsUnicode(r.client_name, sq)
      return (
        textContainsUnicode(r.client_name, sq) ||
        textContainsUnicode(r.national_id, sq) ||
        textContainsUnicode(r.phone, sq) ||
        textContainsUnicode(r.email, sq) ||
        textContainsUnicode(r.address, sq) ||
        textContainsUnicode(r.job, sq) ||
        textContainsUnicode(r.neighborhood, sq)
      )
    })
    const total = filtered.length
    const o = Math.max(0, offset)
    const l = Math.min(limit, 100000)
    const slice = filtered.slice(o, o + l)
    return { items: slice.map(mapRow), total }
  }

  async getCustomerById(id) {
    if (this.isOnline && this.pool) {
      const { rows } = await this._pgQuery('SELECT * FROM customers WHERE id = $1', [id])
      if (!rows.length) return null
      const r = rows[0]
      return { ...r, manager_record_before: !!r.manager_record_before, tasaheel_client: !!r.tasaheel_client, intrusion_committee: !!r.intrusion_committee }
    }
    if (this.sqlite) {
      const r = this._sqlGet('SELECT * FROM customers WHERE id = ?', [id])
      if (!r) return null
      return { ...r, manager_record_before: !!r.manager_record_before, tasaheel_client: !!r.tasaheel_client, intrusion_committee: !!r.intrusion_committee }
    }
    return null
  }

  async createCustomer(data) {
    const id = data.id || uuidv4()
    const now = new Date().toISOString()
    const uc = this._userContext(data)
    const rec = {
      id, client_name: data.client_name || null, national_id: data.national_id || null, phone: data.phone || null, email: data.email || null,
      job: data.job || null, address: data.address || null, neighborhood: data.neighborhood || null, region: data.region || null, area1: data.area1 || null, area2: data.area2 || null, professional_license: data.professional_license || null,
      general_syndicate_registration: data.general_syndicate_registration || null, branch_syndicate: data.branch_syndicate || null, branch_syndicate_registration: data.branch_syndicate_registration || null,
      client_classification: data.client_classification || null, graduation_year: data.graduation_year || null, appointment_position: data.appointment_position || null,
      manager_record_before: !!data.manager_record_before, tasaheel_client: !!data.tasaheel_client, intrusion_committee: !!data.intrusion_committee,
      notes: data.notes || null, total_amount: parseFloat(data.total_amount) || 0, paid_amount: parseFloat(data.paid_amount) || 0,
      ...uc
    }

    if (this.isOnline && this.pool) {
      await this._pgQuery(
        `INSERT INTO customers (id, client_name, national_id, phone, email, job, address, neighborhood, region, area1, area2, professional_license, general_syndicate_registration, branch_syndicate, branch_syndicate_registration, client_classification, graduation_year, appointment_position, manager_record_before, tasaheel_client, intrusion_committee, notes, total_amount, paid_amount, created_by_user_id, created_by_username, branch, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29)`,
        [id, rec.client_name, rec.national_id, rec.phone, rec.email, rec.job, rec.address, rec.neighborhood, rec.region, rec.area1, rec.area2, rec.professional_license, rec.general_syndicate_registration, rec.branch_syndicate, rec.branch_syndicate_registration, rec.client_classification, rec.graduation_year, rec.appointment_position, rec.manager_record_before, rec.tasaheel_client, rec.intrusion_committee, rec.notes, rec.total_amount, rec.paid_amount, rec.created_by_user_id, rec.created_by_username, rec.branch, now, now]
      )
      if (this.sqlite) {
        this._sqlRun(`INSERT OR REPLACE INTO customers (id,client_name,national_id,phone,email,job,address,neighborhood,region,area1,area2,professional_license,general_syndicate_registration,branch_syndicate,branch_syndicate_registration,client_classification,graduation_year,appointment_position,manager_record_before,tasaheel_client,intrusion_committee,notes,total_amount,paid_amount,created_by_user_id,created_by_username,branch,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now'),datetime('now'))`, [id, rec.client_name, rec.national_id, rec.phone, rec.email, rec.job, rec.address, rec.neighborhood, rec.region, rec.area1, rec.area2, rec.professional_license, rec.general_syndicate_registration, rec.branch_syndicate, rec.branch_syndicate_registration, rec.client_classification, rec.graduation_year, rec.appointment_position, rec.manager_record_before ? 1 : 0, rec.tasaheel_client ? 1 : 0, rec.intrusion_committee ? 1 : 0, rec.notes, rec.total_amount, rec.paid_amount, rec.created_by_user_id, rec.created_by_username, rec.branch])
      }
    } else {
      this._sqlRun(`INSERT OR REPLACE INTO customers (id,client_name,national_id,phone,email,job,address,neighborhood,region,area1,area2,professional_license,general_syndicate_registration,branch_syndicate,branch_syndicate_registration,client_classification,graduation_year,appointment_position,manager_record_before,tasaheel_client,intrusion_committee,notes,total_amount,paid_amount,created_by_user_id,created_by_username,branch,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now'),datetime('now'))`, [id, rec.client_name, rec.national_id, rec.phone, rec.email, rec.job, rec.address, rec.neighborhood, rec.region, rec.area1, rec.area2, rec.professional_license, rec.general_syndicate_registration, rec.branch_syndicate, rec.branch_syndicate_registration, rec.client_classification, rec.graduation_year, rec.appointment_position, rec.manager_record_before ? 1 : 0, rec.tasaheel_client ? 1 : 0, rec.intrusion_committee ? 1 : 0, rec.notes, rec.total_amount, rec.paid_amount, rec.created_by_user_id, rec.created_by_username, rec.branch])
      this._addToSyncQueue('customers', 'insert', id, { ...rec, created_at: now, updated_at: now })
    }
    return { success: true, id }
  }

  async updateCustomer(id, data) {
    const fields = ['client_name','national_id','phone','email','job','address','neighborhood','region','area1','area2','professional_license','general_syndicate_registration','branch_syndicate','branch_syndicate_registration','client_classification','graduation_year','appointment_position','manager_record_before','tasaheel_client','intrusion_committee','notes','total_amount','paid_amount']
    const payload = {}
    for (const f of fields) if (data[f] !== undefined) payload[f] = ['manager_record_before','tasaheel_client','intrusion_committee'].includes(f) ? !!data[f] : (['total_amount','paid_amount'].includes(f) ? parseFloat(data[f]) || 0 : data[f])

    if (this.isOnline && this.pool) {
      const updates = [], params = []
      let i = 1
      for (const f of fields) {
        if (data[f] !== undefined) {
          if (['manager_record_before','tasaheel_client','intrusion_committee'].includes(f)) { updates.push(`${f} = $${i++}`); params.push(!!data[f]) }
          else if (['total_amount','paid_amount'].includes(f)) { updates.push(`${f} = $${i++}`); params.push(parseFloat(data[f]) || 0) }
          else { updates.push(`${f} = $${i++}`); params.push(data[f]) }
        }
      }
      if (updates.length) {
        updates.push(`updated_at = $${i++}`)
        params.push(new Date().toISOString(), id)
        await this._pgQuery(`UPDATE customers SET ${updates.join(', ')} WHERE id = $${i}`, params)
      }
      if (this.sqlite && Object.keys(payload).length) {
        const sets = Object.keys(payload).map(k => `${k}=?`).join(',') + ',updated_at=?'
        const vals = Object.values(payload).map(v => typeof v === 'boolean' ? (v ? 1 : 0) : v)
        this._sqlRun(`UPDATE customers SET ${sets} WHERE id=?`, [...vals, new Date().toISOString(), id])
      }
    } else if (this.sqlite && Object.keys(payload).length) {
      const sets = Object.keys(payload).map(k => `${k}=?`).join(',') + ',updated_at=?'
      const vals = Object.values(payload).map(v => typeof v === 'boolean' ? (v ? 1 : 0) : v)
      this._sqlRun(`UPDATE customers SET ${sets} WHERE id=?`, [...vals, new Date().toISOString(), id])
      this._addToSyncQueue('customers', 'update', id, payload)
    }
    return { success: true }
  }

  async addCustomerPayment(customerId, amount, details, userContext = {}) {
    const amt = parseFloat(amount)
    const uc = userContext && (userContext.created_by_user_id != null || userContext.created_by_username != null || userContext.branch != null)
      ? { created_by_user_id: userContext.created_by_user_id || null, created_by_username: userContext.created_by_username || null, branch: userContext.branch || null }
      : { created_by_user_id: null, created_by_username: null, branch: null }
    if (this.isOnline && this.pool) {
      const { rows } = await this._pgQuery(
        'INSERT INTO customer_payments (customer_id, amount, payment_date, details, created_by_user_id, created_by_username, branch, created_at) VALUES ($1,$2,NOW(),$3,$4,$5,$6,NOW()) RETURNING id',
        [customerId, amt, details || '', uc.created_by_user_id, uc.created_by_username, uc.branch]
      )
      await this._pgQuery('UPDATE customers SET paid_amount = paid_amount + $2, updated_at = NOW() WHERE id = $1', [customerId, amt])
      return { success: true, id: rows[0].id }
    } else if (this.sqlite) {
      const now = new Date().toISOString()
      this._sqlRun('INSERT INTO customer_payments (customer_id, amount, payment_date, details, created_by_user_id, created_by_username, branch, created_at) VALUES (?,?,?,?,?,?,?,?)', [customerId, amt, now, details || '', uc.created_by_user_id, uc.created_by_username, uc.branch, now])
      const c = this._sqlGet('SELECT paid_amount FROM customers WHERE id=?', [customerId])
      this._sqlRun('UPDATE customers SET paid_amount=?, updated_at=? WHERE id=?', [(c?.paid_amount || 0) + amt, now, customerId])
      this._addToSyncQueue('customer_payments', 'insert', null, { customer_id: customerId, amount: amt, details: details || '', ...uc })
      return { success: true, id: this._sqlGet('SELECT last_insert_rowid() as id').id }
    }
    return { success: false, error: 'غير متصل' }
  }

  async getCustomerPayments(customerId) {
    if (this.isOnline && this.pool) {
      const { rows } = await this._pgQuery('SELECT * FROM customer_payments WHERE customer_id = $1 ORDER BY payment_date DESC', [customerId])
      return rows
    }
    if (this.sqlite) return this._sqlAll('SELECT * FROM customer_payments WHERE customer_id = ? ORDER BY payment_date DESC', [customerId])
    return []
  }

  async deleteCustomer(id) {
    if (this.isOnline && this.pool) {
      await this._pgQuery('DELETE FROM customer_payments WHERE customer_id = $1', [id])
      await this._pgQuery('DELETE FROM customers WHERE id = $1', [id])
    }
    if (this.sqlite) {
      this._sqlRun('DELETE FROM customer_payments WHERE customer_id = ?', [id])
      this._sqlRun('DELETE FROM customers WHERE id = ?', [id])
      this._addToSyncQueue('customers', 'delete', id, {})
    }
    return { success: true }
  }

  // --- Establishment Types ---
  async getEstablishmentTypes() {
    if (this.isOnline && this.pool) {
      const { rows } = await this._pgQuery('SELECT name FROM establishment_types ORDER BY sort_order, name')
      return rows.map(r => r.name)
    }
    if (this.sqlite) return this._sqlAll('SELECT name FROM establishment_types ORDER BY sort_order, name').map(r => r.name)
    return ['صيدليات عامة', 'صيدليات مستشفيات', 'مخازن', 'اخرى']
  }

  async addEstablishmentType(name) {
    if (this.isOnline && this.pool) await this._pgQuery('INSERT INTO establishment_types (name) VALUES ($1) ON CONFLICT (name) DO NOTHING', [name])
    if (this.sqlite) this._sqlRun('INSERT OR IGNORE INTO establishment_types (name) VALUES (?)', [name])
    return { success: true }
  }

  async deleteEstablishmentType(name) {
    if (this.isOnline && this.pool) await this._pgQuery('DELETE FROM establishment_types WHERE name = $1', [name])
    if (this.sqlite) this._sqlRun('DELETE FROM establishment_types WHERE name = ?', [name])
    return { success: true }
  }

  async updateEstablishmentTypesOrder(orderedNames) {
    if (this.isOnline && this.pool) {
      for (let i = 0; i < orderedNames.length; i++) await this._pgQuery('UPDATE establishment_types SET sort_order = $2 WHERE name = $1', [orderedNames[i], i])
    }
    if (this.sqlite) {
      for (let i = 0; i < orderedNames.length; i++) this._sqlRun('UPDATE establishment_types SET sort_order = ? WHERE name = ?', [i, orderedNames[i]])
    }
    return { success: true }
  }

  // --- Establishments ---
  async getEstablishments(searchQuery, searchByName, branchFilter) {
    const sq = normalizeSearchQuery(searchQuery)
    if (this.isOnline && this.pool) {
      const conditions = []
      const params = []
      if (sq) {
        const p = `%${sq}%`
        conditions.push(searchByName ? 'establishment_name ILIKE $1' : 'establishment_name ILIKE $1 OR license_number ILIKE $1 OR address ILIKE $1 OR neighborhood ILIKE $1 OR license_holder ILIKE $1 OR establishment_manager ILIKE $1 OR establishment_type ILIKE $1 OR establishment_status ILIKE $1')
        params.push(p)
      }
      this._addBranchFilter(conditions, params, branchFilter, true)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const { rows } = await this._pgQuery('SELECT * FROM establishments' + where + ' ORDER BY created_at DESC NULLS LAST', params)
      return rows.map(r => ({ ...r, tasaheel_client: !!r.tasaheel_client }))
    }
    if (this.sqlite) {
      const conditions = []
      const params = []
      this._addBranchFilter(conditions, params, branchFilter, false)
      const baseWhere = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const mapEst = (r) => ({ ...r, tasaheel_client: !!r.tasaheel_client })
      if (!sq) {
        const rows = this._sqlAll('SELECT * FROM establishments' + baseWhere + ' ORDER BY created_at DESC', params)
        return rows.map(mapEst)
      }
      const cap = Math.min(SQLITE_UTF8_SEARCH_SCAN, 50000)
      const allRows = this._sqlAll(
        'SELECT * FROM establishments' + baseWhere + ' ORDER BY created_at DESC LIMIT ?',
        [...params, cap]
      )
      const filtered = allRows.filter((r) => {
        if (searchByName) return textContainsUnicode(r.establishment_name, sq)
        return (
          textContainsUnicode(r.establishment_name, sq) ||
          textContainsUnicode(r.license_number, sq) ||
          textContainsUnicode(r.address, sq) ||
          textContainsUnicode(r.neighborhood, sq) ||
          textContainsUnicode(r.license_holder, sq) ||
          textContainsUnicode(r.establishment_manager, sq) ||
          textContainsUnicode(r.establishment_type, sq) ||
          textContainsUnicode(r.establishment_status, sq)
        )
      })
      return filtered.map(mapEst)
    }
    return []
  }

  async getEstablishmentById(id) {
    if (this.isOnline && this.pool) {
      const { rows } = await this._pgQuery('SELECT * FROM establishments WHERE id = $1', [id])
      if (!rows.length) return null
      return { ...rows[0], tasaheel_client: !!rows[0].tasaheel_client }
    }
    if (this.sqlite) {
      const r = this._sqlGet('SELECT * FROM establishments WHERE id = ?', [id])
      return r ? { ...r, tasaheel_client: !!r.tasaheel_client } : null
    }
    return null
  }

  async createEstablishment(data) {
    const id = data.id || uuidv4()
    const now = new Date().toISOString()
    const uc = this._userContext(data)
    const rec = {
      id, establishment_name: data.establishment_name || null, address: data.address || null, location: data.location || null,
      establishment_type: data.establishment_type || null, establishment_status: data.establishment_status || null, status_date: data.status_date || null,
      license_date: data.license_date || null, license_number: data.license_number || null, neighborhood: data.neighborhood || null,
      property_owner: data.property_owner || null, shop_possession: data.shop_possession || null, license_holder: data.license_holder || null,
      establishment_manager: data.establishment_manager || null, management_registration_date: data.management_registration_date || null,
      notes: data.notes || null, clients_count: parseInt(data.clients_count) || 0, tasaheel_client: !!data.tasaheel_client,
      ...uc
    }
    const ucVals = [rec.created_by_user_id, rec.created_by_username, rec.branch]
    if (this.isOnline && this.pool) {
      await this._pgQuery(
        `INSERT INTO establishments (id, establishment_name, address, location, establishment_type, establishment_status, status_date, license_date, license_number, neighborhood, property_owner, shop_possession, license_holder, establishment_manager, management_registration_date, notes, clients_count, tasaheel_client, created_by_user_id, created_by_username, branch, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$22)`,
        [id, rec.establishment_name, rec.address, rec.location, rec.establishment_type, rec.establishment_status, rec.status_date, rec.license_date, rec.license_number, rec.neighborhood, rec.property_owner, rec.shop_possession, rec.license_holder, rec.establishment_manager, rec.management_registration_date, rec.notes, rec.clients_count, rec.tasaheel_client, ...ucVals, now]
      )
      if (this.sqlite) this._sqlRun(`INSERT OR REPLACE INTO establishments (id,establishment_name,address,location,establishment_type,establishment_status,status_date,license_date,license_number,neighborhood,property_owner,shop_possession,license_holder,establishment_manager,management_registration_date,notes,clients_count,tasaheel_client,created_by_user_id,created_by_username,branch,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [id, rec.establishment_name, rec.address, rec.location, rec.establishment_type, rec.establishment_status, rec.status_date, rec.license_date, rec.license_number, rec.neighborhood, rec.property_owner, rec.shop_possession, rec.license_holder, rec.establishment_manager, rec.management_registration_date, rec.notes, rec.clients_count, rec.tasaheel_client ? 1 : 0, ...ucVals, now, now])
    } else if (this.sqlite) {
      this._sqlRun(`INSERT OR REPLACE INTO establishments (id,establishment_name,address,location,establishment_type,establishment_status,status_date,license_date,license_number,neighborhood,property_owner,shop_possession,license_holder,establishment_manager,management_registration_date,notes,clients_count,tasaheel_client,created_by_user_id,created_by_username,branch,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [id, rec.establishment_name, rec.address, rec.location, rec.establishment_type, rec.establishment_status, rec.status_date, rec.license_date, rec.license_number, rec.neighborhood, rec.property_owner, rec.shop_possession, rec.license_holder, rec.establishment_manager, rec.management_registration_date, rec.notes, rec.clients_count, rec.tasaheel_client ? 1 : 0, ...ucVals, now, now])
      this._addToSyncQueue('establishments', 'insert', id, { ...rec, created_at: now, updated_at: now })
    }
    return { success: true, id }
  }

  async updateEstablishment(id, data) {
    const fields = ['establishment_name','address','location','establishment_type','establishment_status','status_date','license_date','license_number','neighborhood','property_owner','shop_possession','license_holder','establishment_manager','management_registration_date','notes','clients_count','tasaheel_client']
    const payload = {}
    for (const f of fields) if (data[f] !== undefined) payload[f] = f === 'tasaheel_client' ? !!data[f] : (f === 'clients_count' ? parseInt(data[f]) || 0 : data[f])

    if (this.isOnline && this.pool) {
      const updates = [], params = []
      let i = 1
      for (const f of fields) {
        if (data[f] !== undefined) {
          if (f === 'tasaheel_client') { updates.push(`${f} = $${i++}`); params.push(!!data[f]) }
          else if (f === 'clients_count') { updates.push(`${f} = $${i++}`); params.push(parseInt(data[f]) || 0) }
          else { updates.push(`${f} = $${i++}`); params.push(data[f]) }
        }
      }
      if (updates.length) {
        updates.push(`updated_at = $${i++}`)
        params.push(new Date().toISOString(), id)
        await this._pgQuery(`UPDATE establishments SET ${updates.join(', ')} WHERE id = $${i}`, params)
      }
      if (this.sqlite && Object.keys(payload).length) {
        const sets = Object.keys(payload).map(k => `${k}=?`).join(',') + ',updated_at=?'
        const vals = Object.values(payload).map(v => typeof v === 'boolean' ? (v ? 1 : 0) : v)
        this._sqlRun(`UPDATE establishments SET ${sets} WHERE id=?`, [...vals, new Date().toISOString(), id])
      }
    } else if (this.sqlite && Object.keys(payload).length) {
      const sets = Object.keys(payload).map(k => `${k}=?`).join(',') + ',updated_at=?'
      const vals = Object.values(payload).map(v => typeof v === 'boolean' ? (v ? 1 : 0) : v)
      this._sqlRun(`UPDATE establishments SET ${sets} WHERE id=?`, [...vals, new Date().toISOString(), id])
      this._addToSyncQueue('establishments', 'update', id, payload)
    }
    return { success: true }
  }

  async deleteEstablishment(id) {
    if (this.isOnline && this.pool) {
      await this._pgQuery('DELETE FROM pharmacy_licenses WHERE establishment_id = $1', [id])
      await this._pgQuery('DELETE FROM establishments WHERE id = $1', [id])
    }
    if (this.sqlite) {
      this._sqlRun('DELETE FROM pharmacy_licenses WHERE establishment_id = ?', [id])
      this._sqlRun('DELETE FROM establishments WHERE id = ?', [id])
      this._addToSyncQueue('establishments', 'delete', id, {})
    }
    return { success: true }
  }

  // --- Pharmacy License Types ---
  async getPharmacyLicenseTypes() {
    if (this.isOnline && this.pool) {
      const { rows } = await this._pgQuery('SELECT name FROM pharmacy_license_types ORDER BY sort_order, name')
      return rows.map(r => r.name)
    }
    if (this.sqlite) return this._sqlAll('SELECT name FROM pharmacy_license_types ORDER BY sort_order, name').map(r => r.name)
    return ['صيدليات عامة', 'عيادة خاصة', 'عيادة البولي', 'صيدلية خاصة بمستشفى', 'مركز طبي', 'مستشفى', 'مخازن']
  }

  async addPharmacyLicenseType(name) {
    if (this.isOnline && this.pool) await this._pgQuery('INSERT INTO pharmacy_license_types (name) VALUES ($1) ON CONFLICT (name) DO NOTHING', [name])
    if (this.sqlite) this._sqlRun('INSERT OR IGNORE INTO pharmacy_license_types (name) VALUES (?)', [name])
    return { success: true }
  }

  async deletePharmacyLicenseType(name) {
    if (this.isOnline && this.pool) await this._pgQuery('DELETE FROM pharmacy_license_types WHERE name = $1', [name])
    if (this.sqlite) this._sqlRun('DELETE FROM pharmacy_license_types WHERE name = ?', [name])
    return { success: true }
  }

  async updatePharmacyLicenseTypesOrder(orderedNames) {
    if (this.isOnline && this.pool) for (let i = 0; i < orderedNames.length; i++) await this._pgQuery('UPDATE pharmacy_license_types SET sort_order = $2 WHERE name = $1', [orderedNames[i], i])
    if (this.sqlite) for (let i = 0; i < orderedNames.length; i++) this._sqlRun('UPDATE pharmacy_license_types SET sort_order = ? WHERE name = ?', [i, orderedNames[i]])
    return { success: true }
  }

  // --- Pharmacy Licenses ---
  async getPharmacyLicenseByEstablishmentId(establishmentId) {
    if (this.isOnline && this.pool) {
      const { rows } = await this._pgQuery('SELECT * FROM pharmacy_licenses WHERE establishment_id = $1 LIMIT 1', [establishmentId])
      return rows[0] || null
    }
    if (this.sqlite) return this._sqlGet('SELECT * FROM pharmacy_licenses WHERE establishment_id = ? LIMIT 1', [establishmentId]) || null
    return null
  }

  async getPharmacyLicenseById(id) {
    if (this.isOnline && this.pool) {
      const { rows } = await this._pgQuery('SELECT * FROM pharmacy_licenses WHERE id = $1', [id])
      return rows[0] || null
    }
    if (this.sqlite) return this._sqlGet('SELECT * FROM pharmacy_licenses WHERE id = ?', [id]) || null
    return null
  }

  async createPharmacyLicense(data) {
    const id = data.id || uuidv4()
    const now = new Date().toISOString()
    const uc = this._userContext(data)
    const serviceValue = parseFloat(data.service_value) || 0
    const serviceExpenses = Math.max(0, parseFloat(data.service_expenses) || 0)
    const netAmount = data.net_amount !== undefined
      ? Math.max(0, parseFloat(data.net_amount) || 0)
      : Math.max(0, serviceValue - serviceExpenses)
    const rec = {
      id, establishment_id: data.establishment_id || null, license_type: data.license_type || null, client_name: data.client_name || null,
      client_address: data.client_address || null, client_national_id: data.client_national_id || null, client_mobile: data.client_mobile || null,
      client_email: data.client_email || null, client_job: data.client_job || null, client_role: data.client_role || null,
      service_value: serviceValue, service_expenses: serviceExpenses, net_amount: netAmount, amount_paid: parseFloat(data.amount_paid) || 0, proposed_end_date: data.proposed_end_date || null, location_data: data.location_data || null,
      ...uc
    }
    if (this.isOnline && this.pool) {
      await this._pgQuery(
        `INSERT INTO pharmacy_licenses (id, establishment_id, license_type, client_name, client_address, client_national_id, client_mobile, client_email, client_job, client_role, service_value, service_expenses, net_amount, amount_paid, proposed_end_date, location_data, created_by_user_id, created_by_username, branch, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$20)`,
        [id, rec.establishment_id, rec.license_type, rec.client_name, rec.client_address, rec.client_national_id, rec.client_mobile, rec.client_email, rec.client_job, rec.client_role, rec.service_value, rec.service_expenses, rec.net_amount, rec.amount_paid, rec.proposed_end_date, rec.location_data, rec.created_by_user_id, rec.created_by_username, rec.branch, now]
      )
      if (this.sqlite) this._sqlRun(`INSERT OR REPLACE INTO pharmacy_licenses (id,establishment_id,license_type,client_name,client_address,client_national_id,client_mobile,client_email,client_job,client_role,service_value,service_expenses,net_amount,amount_paid,proposed_end_date,location_data,created_by_user_id,created_by_username,branch,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [id, rec.establishment_id, rec.license_type, rec.client_name, rec.client_address, rec.client_national_id, rec.client_mobile, rec.client_email, rec.client_job, rec.client_role, rec.service_value, rec.service_expenses, rec.net_amount, rec.amount_paid, rec.proposed_end_date, rec.location_data, rec.created_by_user_id, rec.created_by_username, rec.branch, now, now])
    } else if (this.sqlite) {
      this._sqlRun(`INSERT OR REPLACE INTO pharmacy_licenses (id,establishment_id,license_type,client_name,client_address,client_national_id,client_mobile,client_email,client_job,client_role,service_value,service_expenses,net_amount,amount_paid,proposed_end_date,location_data,created_by_user_id,created_by_username,branch,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [id, rec.establishment_id, rec.license_type, rec.client_name, rec.client_address, rec.client_national_id, rec.client_mobile, rec.client_email, rec.client_job, rec.client_role, rec.service_value, rec.service_expenses, rec.net_amount, rec.amount_paid, rec.proposed_end_date, rec.location_data, rec.created_by_user_id, rec.created_by_username, rec.branch, now, now])
      this._addToSyncQueue('pharmacy_licenses', 'insert', id, { ...rec, created_at: now, updated_at: now })
    }
    return { success: true, id }
  }

  async updatePharmacyLicense(id, data) {
    const fields = ['establishment_id','license_type','client_name','client_address','client_national_id','client_mobile','client_email','client_job','client_role','service_value','service_expenses','net_amount','amount_paid','proposed_end_date','location_data']
    const payload = {}
    for (const f of fields) if (data[f] !== undefined) payload[f] = ['service_value','service_expenses','net_amount','amount_paid'].includes(f) ? parseFloat(data[f]) || 0 : data[f]
    if (payload.service_expenses !== undefined) payload.service_expenses = Math.max(0, payload.service_expenses || 0)
    if (payload.service_value !== undefined) payload.service_value = payload.service_value || 0
    if (payload.net_amount !== undefined) payload.net_amount = Math.max(0, payload.net_amount || 0)
    if (payload.net_amount === undefined && (payload.service_value !== undefined || payload.service_expenses !== undefined)) {
      const current = await this.getPharmacyLicenseById(id)
      const curService = parseFloat(current?.service_value || 0)
      const curExpenses = parseFloat(current?.service_expenses || 0)
      const sv = payload.service_value !== undefined ? parseFloat(payload.service_value || 0) : curService
      const se = payload.service_expenses !== undefined ? parseFloat(payload.service_expenses || 0) : curExpenses
      payload.net_amount = Math.max(0, sv - se)
    }

    if (this.isOnline && this.pool) {
      const updates = [], params = []
      let i = 1
      for (const f of fields) {
        if (data[f] !== undefined) {
          if (['service_value','service_expenses','net_amount','amount_paid'].includes(f)) { updates.push(`${f} = $${i++}`); params.push(payload[f] ?? 0) }
          else { updates.push(`${f} = $${i++}`); params.push(payload[f]) }
        }
      }
      if (updates.length) {
        updates.push(`updated_at = $${i++}`)
        params.push(new Date().toISOString(), id)
        await this._pgQuery(`UPDATE pharmacy_licenses SET ${updates.join(', ')} WHERE id = $${i}`, params)
      }
      if (this.sqlite && Object.keys(payload).length) {
        const sets = Object.keys(payload).map(k => `${k}=?`).join(',') + ',updated_at=?'
        const vals = Object.values(payload)
        this._sqlRun(`UPDATE pharmacy_licenses SET ${sets} WHERE id=?`, [...vals, new Date().toISOString(), id])
      }
    } else if (this.sqlite && Object.keys(payload).length) {
      const sets = Object.keys(payload).map(k => `${k}=?`).join(',') + ',updated_at=?'
      const vals = Object.values(payload)
      this._sqlRun(`UPDATE pharmacy_licenses SET ${sets} WHERE id=?`, [...vals, new Date().toISOString(), id])
      this._addToSyncQueue('pharmacy_licenses', 'update', id, payload)
    }
    return { success: true }
  }

  // --- Pharmacy Marketing Sale ---
  async getPharmacyMarketingSales(search = '', branchFilter) {
    if (this.isOnline && this.pool) {
      const conditions = []
      const params = []
      if (search && search.trim()) {
        conditions.push('(p.client_data ILIKE $1 OR p.establishment_data ILIKE $1 OR c.client_name ILIKE $1 OR e.establishment_name ILIKE $1)')
        params.push(`%${search.trim()}%`)
      }
      this._addBranchFilter(conditions, params, branchFilter, true, 'p')
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const q = search && search.trim()
        ? `SELECT p.* FROM pharmacy_marketing_sale p LEFT JOIN customers c ON p.customer_id = c.id LEFT JOIN establishments e ON p.establishment_id = e.id${where} ORDER BY p.updated_at DESC NULLS LAST`
        : `SELECT * FROM pharmacy_marketing_sale${where} ORDER BY updated_at DESC NULLS LAST`
      const { rows } = await this._pgQuery(q, params)
      return rows.map((r) => this._parsePharmacyMarketingSale(r))
    }
    if (this.sqlite) {
      const conditions = []
      const params = []
      if (search && search.trim()) {
        const pat = `%${search.trim()}%`
        conditions.push('(client_data LIKE ? OR establishment_data LIKE ?)')
        params.push(pat, pat)
      }
      this._addBranchFilter(conditions, params, branchFilter, false)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const rows = this._sqlAll('SELECT * FROM pharmacy_marketing_sale' + where + ' ORDER BY updated_at DESC', params)
      return rows.map((r) => this._parsePharmacyMarketingSale(r))
    }
    return []
  }

  _parsePharmacyMarketingSale(r) {
    if (!r) return null
    const out = { id: r.id, customer_id: r.customer_id, establishment_id: r.establishment_id, created_at: r.created_at, updated_at: r.updated_at }
    try {
      out.client_data = typeof r.client_data === 'string' ? JSON.parse(r.client_data || '{}') : (r.client_data || {})
    } catch { out.client_data = {} }
    try {
      out.establishment_data = typeof r.establishment_data === 'string' ? JSON.parse(r.establishment_data || '{}') : (r.establishment_data || {})
    } catch { out.establishment_data = {} }
    try {
      out.marketing_data = typeof r.marketing_data === 'string' ? JSON.parse(r.marketing_data || '{}') : (r.marketing_data || {})
    } catch { out.marketing_data = {} }
    try {
      out.media_json = typeof r.media_json === 'string' ? JSON.parse(r.media_json || '{}') : (r.media_json || {})
    } catch { out.media_json = {} }
    return out
  }

  async getPharmacyMarketingSaleById(id) {
    if (this.isOnline && this.pool) {
      const { rows } = await this._pgQuery('SELECT * FROM pharmacy_marketing_sale WHERE id = $1', [id])
      return rows[0] ? this._parsePharmacyMarketingSale(rows[0]) : null
    }
    if (this.sqlite) return this._parsePharmacyMarketingSale(this._sqlGet('SELECT * FROM pharmacy_marketing_sale WHERE id = ?', [id]))
    return null
  }

  async createPharmacyMarketingSale(data) {
    const id = data.id || uuidv4()
    const now = new Date().toISOString()
    const uc = this._userContext(data)
    const clientData = JSON.stringify(data.client_data || {})
    const establishmentData = JSON.stringify(data.establishment_data || {})
    const marketingData = JSON.stringify(data.marketing_data || {})
    const mediaJson = JSON.stringify(data.media_json || {})

    if (this.isOnline && this.pool) {
      await this._pgQuery(
        `INSERT INTO pharmacy_marketing_sale (id, customer_id, establishment_id, client_data, establishment_data, marketing_data, media_json, created_by_user_id, created_by_username, branch, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11)`,
        [id, data.customer_id || null, data.establishment_id || null, clientData, establishmentData, marketingData, mediaJson, uc.created_by_user_id, uc.created_by_username, uc.branch, now]
      )
      if (this.sqlite) {
        this._sqlRun(`INSERT OR REPLACE INTO pharmacy_marketing_sale (id,customer_id,establishment_id,client_data,establishment_data,marketing_data,media_json,created_by_user_id,created_by_username,branch,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, [id, data.customer_id || null, data.establishment_id || null, clientData, establishmentData, marketingData, mediaJson, uc.created_by_user_id, uc.created_by_username, uc.branch, now, now])
      }
    } else if (this.sqlite) {
      this._sqlRun(`INSERT OR REPLACE INTO pharmacy_marketing_sale (id,customer_id,establishment_id,client_data,establishment_data,marketing_data,media_json,created_by_user_id,created_by_username,branch,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, [id, data.customer_id || null, data.establishment_id || null, clientData, establishmentData, marketingData, mediaJson, uc.created_by_user_id, uc.created_by_username, uc.branch, now, now])
    }
    return { success: true, id }
  }

  async updatePharmacyMarketingSale(id, data) {
    const now = new Date().toISOString()
    const clientData = data.client_data !== undefined ? JSON.stringify(data.client_data) : null
    const establishmentData = data.establishment_data !== undefined ? JSON.stringify(data.establishment_data) : null
    const marketingData = data.marketing_data !== undefined ? JSON.stringify(data.marketing_data) : null
    const mediaJson = data.media_json !== undefined ? JSON.stringify(data.media_json) : null

    if (this.isOnline && this.pool) {
      const updates = []
      const params = []
      let i = 1
      if (data.customer_id !== undefined) { updates.push(`customer_id = $${i++}`); params.push(data.customer_id) }
      if (data.establishment_id !== undefined) { updates.push(`establishment_id = $${i++}`); params.push(data.establishment_id) }
      if (clientData !== null) { updates.push(`client_data = $${i++}`); params.push(clientData) }
      if (establishmentData !== null) { updates.push(`establishment_data = $${i++}`); params.push(establishmentData) }
      if (marketingData !== null) { updates.push(`marketing_data = $${i++}`); params.push(marketingData) }
      if (mediaJson !== null) { updates.push(`media_json = $${i++}`); params.push(mediaJson) }
      if (updates.length) {
        updates.push(`updated_at = $${i++}`)
        params.push(now, id)
        await this._pgQuery(`UPDATE pharmacy_marketing_sale SET ${updates.join(', ')} WHERE id = $${i}`, params)
      }
    }
    if (this.sqlite) {
      const existing = this._sqlGet('SELECT * FROM pharmacy_marketing_sale WHERE id = ?', [id])
      if (existing) {
        const cd = clientData !== null ? clientData : existing.client_data
        const ed = establishmentData !== null ? establishmentData : existing.establishment_data
        const md = marketingData !== null ? marketingData : existing.marketing_data
        const mj = mediaJson !== null ? mediaJson : existing.media_json
        const cid = data.customer_id !== undefined ? data.customer_id : existing.customer_id
        const eid = data.establishment_id !== undefined ? data.establishment_id : existing.establishment_id
        this._sqlRun(`UPDATE pharmacy_marketing_sale SET customer_id=?,establishment_id=?,client_data=?,establishment_data=?,marketing_data=?,media_json=?,updated_at=? WHERE id=?`, [cid || null, eid || null, cd, ed, md, mj, now, id])
      }
    }
    return { success: true }
  }

  // --- Preliminary Inspection Sale ---
  async getPreliminaryInspections(search = '', branchFilter) {
    if (this.isOnline && this.pool) {
      const conditions = []
      const params = []
      if (search && search.trim()) {
        conditions.push('(client_data ILIKE $1 OR pharmacist_data ILIKE $1 OR marketing_data ILIKE $1)')
        params.push(`%${search.trim()}%`)
      }
      this._addBranchFilter(conditions, params, branchFilter, true)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const { rows } = await this._pgQuery('SELECT * FROM preliminary_inspection_sale' + where + ' ORDER BY updated_at DESC NULLS LAST', params)
      return rows.map((r) => this._parsePreliminaryInspection(r))
    }
    if (this.sqlite) {
      const conditions = []
      const params = []
      if (search && search.trim()) {
        const pat = `%${search.trim()}%`
        conditions.push('(client_data LIKE ? OR pharmacist_data LIKE ? OR marketing_data LIKE ?)')
        params.push(pat, pat, pat)
      }
      this._addBranchFilter(conditions, params, branchFilter, false)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const rows = this._sqlAll('SELECT * FROM preliminary_inspection_sale' + where + ' ORDER BY updated_at DESC', params)
      return rows.map((r) => this._parsePreliminaryInspection(r))
    }
    return []
  }

  _parsePreliminaryInspection(r) {
    if (!r) return null
    const out = { id: r.id, created_at: r.created_at, updated_at: r.updated_at }
    for (const key of ['client_data', 'pharmacist_data', 'marketing_data', 'media_json']) {
      try {
        out[key] = typeof r[key] === 'string' ? JSON.parse(r[key] || '{}') : (r[key] || {})
      } catch {
        out[key] = {}
      }
    }
    return out
  }

  async getPreliminaryInspectionById(id) {
    if (this.isOnline && this.pool) {
      const { rows } = await this._pgQuery('SELECT * FROM preliminary_inspection_sale WHERE id = $1', [id])
      return rows[0] ? this._parsePreliminaryInspection(rows[0]) : null
    }
    if (this.sqlite) return this._parsePreliminaryInspection(this._sqlGet('SELECT * FROM preliminary_inspection_sale WHERE id = ?', [id]))
    return null
  }

  async createPreliminaryInspection(data) {
    const id = data.id || uuidv4()
    const now = new Date().toISOString()
    const clientData = JSON.stringify(data.client_data || {})
    const pharmacistData = JSON.stringify(data.pharmacist_data || {})
    const marketingData = JSON.stringify(data.marketing_data || {})
    const mediaJson = JSON.stringify(data.media_json || {})

    if (this.isOnline && this.pool) {
      await this._pgQuery(
        `INSERT INTO preliminary_inspection_sale (id, client_data, pharmacist_data, marketing_data, media_json, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$6)`,
        [id, clientData, pharmacistData, marketingData, mediaJson, now]
      )
      if (this.sqlite) {
        this._sqlRun(`INSERT OR REPLACE INTO preliminary_inspection_sale (id,client_data,pharmacist_data,marketing_data,media_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?)`, [id, clientData, pharmacistData, marketingData, mediaJson, now, now])
      }
    } else if (this.sqlite) {
      this._sqlRun(`INSERT OR REPLACE INTO preliminary_inspection_sale (id,client_data,pharmacist_data,marketing_data,media_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?)`, [id, clientData, pharmacistData, marketingData, mediaJson, now, now])
    }
    return { success: true, id }
  }

  async updatePreliminaryInspection(id, data) {
    const now = new Date().toISOString()
    const clientData = data.client_data !== undefined ? JSON.stringify(data.client_data) : null
    const pharmacistData = data.pharmacist_data !== undefined ? JSON.stringify(data.pharmacist_data) : null
    const marketingData = data.marketing_data !== undefined ? JSON.stringify(data.marketing_data) : null
    const mediaJson = data.media_json !== undefined ? JSON.stringify(data.media_json) : null

    if (this.isOnline && this.pool) {
      const updates = []
      const params = []
      let i = 1
      if (clientData !== null) { updates.push(`client_data = $${i++}`); params.push(clientData) }
      if (pharmacistData !== null) { updates.push(`pharmacist_data = $${i++}`); params.push(pharmacistData) }
      if (marketingData !== null) { updates.push(`marketing_data = $${i++}`); params.push(marketingData) }
      if (mediaJson !== null) { updates.push(`media_json = $${i++}`); params.push(mediaJson) }
      if (updates.length) {
        updates.push(`updated_at = $${i++}`)
        params.push(now, id)
        await this._pgQuery(`UPDATE preliminary_inspection_sale SET ${updates.join(', ')} WHERE id = $${i}`, params)
      }
    }
    if (this.sqlite) {
      const existing = this._sqlGet('SELECT * FROM preliminary_inspection_sale WHERE id = ?', [id])
      if (existing) {
        const cd = clientData !== null ? clientData : existing.client_data
        const pd = pharmacistData !== null ? pharmacistData : existing.pharmacist_data
        const md = marketingData !== null ? marketingData : existing.marketing_data
        const mj = mediaJson !== null ? mediaJson : existing.media_json
        this._sqlRun(`UPDATE preliminary_inspection_sale SET client_data=?,pharmacist_data=?,marketing_data=?,media_json=?,updated_at=? WHERE id=?`, [cd, pd, md, mj, now, id])
      }
    }
    return { success: true }
  }

  // --- Licensed Warehouse Marketing ---
  async getLicensedWarehouseMarketings(search = '', branchFilter) {
    if (this.isOnline && this.pool) {
      const conditions = []
      const params = []
      if (search && search.trim()) {
        conditions.push('(client_data ILIKE $1 OR establishment_data ILIKE $1)')
        params.push(`%${search.trim()}%`)
      }
      this._addBranchFilter(conditions, params, branchFilter, true)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const { rows } = await this._pgQuery('SELECT * FROM licensed_warehouse_marketing' + where + ' ORDER BY updated_at DESC NULLS LAST', params)
      return rows.map((r) => this._parseLicensedWarehouseMarketing(r))
    }
    if (this.sqlite) {
      const conditions = []
      const params = []
      if (search && search.trim()) {
        const pat = `%${search.trim()}%`
        conditions.push('(client_data LIKE ? OR establishment_data LIKE ?)')
        params.push(pat, pat)
      }
      this._addBranchFilter(conditions, params, branchFilter, false)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const rows = this._sqlAll('SELECT * FROM licensed_warehouse_marketing' + where + ' ORDER BY updated_at DESC', params)
      return rows.map((r) => this._parseLicensedWarehouseMarketing(r))
    }
    return []
  }

  _parseLicensedWarehouseMarketing(r) {
    if (!r) return null
    const out = { id: r.id, customer_id: r.customer_id, establishment_id: r.establishment_id, created_at: r.created_at, updated_at: r.updated_at }
    for (const key of ['client_data', 'establishment_data', 'marketing_data', 'media_json']) {
      try {
        out[key] = typeof r[key] === 'string' ? JSON.parse(r[key] || '{}') : (r[key] || {})
      } catch {
        out[key] = {}
      }
    }
    return out
  }

  async getLicensedWarehouseMarketingById(id) {
    if (this.isOnline && this.pool) {
      const { rows } = await this._pgQuery('SELECT * FROM licensed_warehouse_marketing WHERE id = $1', [id])
      return rows[0] ? this._parseLicensedWarehouseMarketing(rows[0]) : null
    }
    if (this.sqlite) return this._parseLicensedWarehouseMarketing(this._sqlGet('SELECT * FROM licensed_warehouse_marketing WHERE id = ?', [id]))
    return null
  }

  async createLicensedWarehouseMarketing(data) {
    const id = data.id || uuidv4()
    const now = new Date().toISOString()
    const clientData = JSON.stringify(data.client_data || {})
    const establishmentData = JSON.stringify(data.establishment_data || {})
    const marketingData = JSON.stringify(data.marketing_data || {})
    const mediaJson = JSON.stringify(data.media_json || {})

    if (this.isOnline && this.pool) {
      await this._pgQuery(
        `INSERT INTO licensed_warehouse_marketing (id, customer_id, establishment_id, client_data, establishment_data, marketing_data, media_json, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8)`,
        [id, data.customer_id || null, data.establishment_id || null, clientData, establishmentData, marketingData, mediaJson, now]
      )
      if (this.sqlite) {
        this._sqlRun(`INSERT OR REPLACE INTO licensed_warehouse_marketing (id,customer_id,establishment_id,client_data,establishment_data,marketing_data,media_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)`, [id, data.customer_id || null, data.establishment_id || null, clientData, establishmentData, marketingData, mediaJson, now, now])
      }
    } else if (this.sqlite) {
      this._sqlRun(`INSERT OR REPLACE INTO licensed_warehouse_marketing (id,customer_id,establishment_id,client_data,establishment_data,marketing_data,media_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)`, [id, data.customer_id || null, data.establishment_id || null, clientData, establishmentData, marketingData, mediaJson, now, now])
    }
    return { success: true, id }
  }

  async updateLicensedWarehouseMarketing(id, data) {
    const now = new Date().toISOString()
    const clientData = data.client_data !== undefined ? JSON.stringify(data.client_data) : null
    const establishmentData = data.establishment_data !== undefined ? JSON.stringify(data.establishment_data) : null
    const marketingData = data.marketing_data !== undefined ? JSON.stringify(data.marketing_data) : null
    const mediaJson = data.media_json !== undefined ? JSON.stringify(data.media_json) : null

    if (this.isOnline && this.pool) {
      const updates = []
      const params = []
      let i = 1
      if (data.customer_id !== undefined) { updates.push(`customer_id = $${i++}`); params.push(data.customer_id) }
      if (data.establishment_id !== undefined) { updates.push(`establishment_id = $${i++}`); params.push(data.establishment_id) }
      if (clientData !== null) { updates.push(`client_data = $${i++}`); params.push(clientData) }
      if (establishmentData !== null) { updates.push(`establishment_data = $${i++}`); params.push(establishmentData) }
      if (marketingData !== null) { updates.push(`marketing_data = $${i++}`); params.push(marketingData) }
      if (mediaJson !== null) { updates.push(`media_json = $${i++}`); params.push(mediaJson) }
      if (updates.length) {
        updates.push(`updated_at = $${i++}`)
        params.push(now, id)
        await this._pgQuery(`UPDATE licensed_warehouse_marketing SET ${updates.join(', ')} WHERE id = $${i}`, params)
      }
    }
    if (this.sqlite) {
      const existing = this._sqlGet('SELECT * FROM licensed_warehouse_marketing WHERE id = ?', [id])
      if (existing) {
        const cd = clientData !== null ? clientData : existing.client_data
        const ed = establishmentData !== null ? establishmentData : existing.establishment_data
        const md = marketingData !== null ? marketingData : existing.marketing_data
        const mj = mediaJson !== null ? mediaJson : existing.media_json
        const cid = data.customer_id !== undefined ? data.customer_id : existing.customer_id
        const eid = data.establishment_id !== undefined ? data.establishment_id : existing.establishment_id
        this._sqlRun(`UPDATE licensed_warehouse_marketing SET customer_id=?,establishment_id=?,client_data=?,establishment_data=?,marketing_data=?,media_json=?,updated_at=? WHERE id=?`, [cid || null, eid || null, cd, ed, md, mj, now, id])
      }
    }
    return { success: true }
  }

  // --- Place Warehouse Marketing ---
  async getPlaceWarehouseMarketings(search = '', branchFilter) {
    if (this.isOnline && this.pool) {
      const conditions = []
      const params = []
      if (search && search.trim()) {
        conditions.push('(client_data ILIKE $1 OR marketing_data ILIKE $1)')
        params.push(`%${search.trim()}%`)
      }
      this._addBranchFilter(conditions, params, branchFilter, true)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const { rows } = await this._pgQuery('SELECT * FROM place_warehouse_marketing' + where + ' ORDER BY updated_at DESC NULLS LAST', params)
      return rows.map((r) => this._parsePlaceWarehouseMarketing(r))
    }
    if (this.sqlite) {
      const conditions = []
      const params = []
      if (search && search.trim()) {
        const pat = `%${search.trim()}%`
        conditions.push('(client_data LIKE ? OR marketing_data LIKE ?)')
        params.push(pat, pat)
      }
      this._addBranchFilter(conditions, params, branchFilter, false)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const rows = this._sqlAll('SELECT * FROM place_warehouse_marketing' + where + ' ORDER BY updated_at DESC', params)
      return rows.map((r) => this._parsePlaceWarehouseMarketing(r))
    }
    return []
  }

  _parsePlaceWarehouseMarketing(r) {
    if (!r) return null
    const out = { id: r.id, created_at: r.created_at, updated_at: r.updated_at }
    for (const key of ['client_data', 'marketing_data', 'media_json']) {
      try {
        out[key] = typeof r[key] === 'string' ? JSON.parse(r[key] || '{}') : (r[key] || {})
      } catch {
        out[key] = {}
      }
    }
    return out
  }

  async getPlaceWarehouseMarketingById(id) {
    if (this.isOnline && this.pool) {
      const { rows } = await this._pgQuery('SELECT * FROM place_warehouse_marketing WHERE id = $1', [id])
      return rows[0] ? this._parsePlaceWarehouseMarketing(rows[0]) : null
    }
    if (this.sqlite) return this._parsePlaceWarehouseMarketing(this._sqlGet('SELECT * FROM place_warehouse_marketing WHERE id = ?', [id]))
    return null
  }

  async createPlaceWarehouseMarketing(data) {
    const id = data.id || uuidv4()
    const now = new Date().toISOString()
    const clientData = JSON.stringify(data.client_data || {})
    const marketingData = JSON.stringify(data.marketing_data || {})
    const mediaJson = JSON.stringify(data.media_json || {})

    if (this.isOnline && this.pool) {
      await this._pgQuery(
        `INSERT INTO place_warehouse_marketing (id, client_data, marketing_data, media_json, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$5)`,
        [id, clientData, marketingData, mediaJson, now]
      )
      if (this.sqlite) {
        this._sqlRun(`INSERT OR REPLACE INTO place_warehouse_marketing (id,client_data,marketing_data,media_json,created_at,updated_at) VALUES (?,?,?,?,?,?)`, [id, clientData, marketingData, mediaJson, now, now])
      }
    } else if (this.sqlite) {
      this._sqlRun(`INSERT OR REPLACE INTO place_warehouse_marketing (id,client_data,marketing_data,media_json,created_at,updated_at) VALUES (?,?,?,?,?,?)`, [id, clientData, marketingData, mediaJson, now, now])
    }
    return { success: true, id }
  }

  async updatePlaceWarehouseMarketing(id, data) {
    const now = new Date().toISOString()
    const clientData = data.client_data !== undefined ? JSON.stringify(data.client_data) : null
    const marketingData = data.marketing_data !== undefined ? JSON.stringify(data.marketing_data) : null
    const mediaJson = data.media_json !== undefined ? JSON.stringify(data.media_json) : null

    if (this.isOnline && this.pool) {
      const updates = []
      const params = []
      let i = 1
      if (clientData !== null) { updates.push(`client_data = $${i++}`); params.push(clientData) }
      if (marketingData !== null) { updates.push(`marketing_data = $${i++}`); params.push(marketingData) }
      if (mediaJson !== null) { updates.push(`media_json = $${i++}`); params.push(mediaJson) }
      if (updates.length) {
        updates.push(`updated_at = $${i++}`)
        params.push(now, id)
        await this._pgQuery(`UPDATE place_warehouse_marketing SET ${updates.join(', ')} WHERE id = $${i}`, params)
      }
    }
    if (this.sqlite) {
      const existing = this._sqlGet('SELECT * FROM place_warehouse_marketing WHERE id = ?', [id])
      if (existing) {
        const cd = clientData !== null ? clientData : existing.client_data
        const md = marketingData !== null ? marketingData : existing.marketing_data
        const mj = mediaJson !== null ? mediaJson : existing.media_json
        this._sqlRun(`UPDATE place_warehouse_marketing SET client_data=?,marketing_data=?,media_json=?,updated_at=? WHERE id=?`, [cd, md, mj, now, id])
      }
    }
    return { success: true }
  }

  // --- Clinic Medical Center Marketing ---
  async getClinicMedicalCenterMarketings(search = '', branchFilter) {
    if (this.isOnline && this.pool) {
      const conditions = []
      const params = []
      if (search && search.trim()) {
        conditions.push('(client_data ILIKE $1 OR marketing_data ILIKE $1)')
        params.push(`%${search.trim()}%`)
      }
      this._addBranchFilter(conditions, params, branchFilter, true)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const { rows } = await this._pgQuery('SELECT * FROM clinic_medical_center_marketing' + where + ' ORDER BY updated_at DESC NULLS LAST', params)
      return rows.map((r) => this._parseClinicMedicalCenterMarketing(r))
    }
    if (this.sqlite) {
      const conditions = []
      const params = []
      if (search && search.trim()) {
        const pat = `%${search.trim()}%`
        conditions.push('(client_data LIKE ? OR marketing_data LIKE ?)')
        params.push(pat, pat)
      }
      this._addBranchFilter(conditions, params, branchFilter, false)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const rows = this._sqlAll('SELECT * FROM clinic_medical_center_marketing' + where + ' ORDER BY updated_at DESC', params)
      return rows.map((r) => this._parseClinicMedicalCenterMarketing(r))
    }
    return []
  }

  _parseClinicMedicalCenterMarketing(r) {
    if (!r) return null
    const out = { id: r.id, created_at: r.created_at, updated_at: r.updated_at }
    for (const key of ['client_data', 'marketing_data', 'media_json']) {
      try {
        out[key] = typeof r[key] === 'string' ? JSON.parse(r[key] || '{}') : (r[key] || {})
      } catch {
        out[key] = {}
      }
    }
    return out
  }

  async getClinicMedicalCenterMarketingById(id) {
    if (this.isOnline && this.pool) {
      const { rows } = await this._pgQuery('SELECT * FROM clinic_medical_center_marketing WHERE id = $1', [id])
      return rows[0] ? this._parseClinicMedicalCenterMarketing(rows[0]) : null
    }
    if (this.sqlite) return this._parseClinicMedicalCenterMarketing(this._sqlGet('SELECT * FROM clinic_medical_center_marketing WHERE id = ?', [id]))
    return null
  }

  async createClinicMedicalCenterMarketing(data) {
    const id = data.id || uuidv4()
    const now = new Date().toISOString()
    const clientData = JSON.stringify(data.client_data || {})
    const marketingData = JSON.stringify(data.marketing_data || {})
    const mediaJson = JSON.stringify(data.media_json || {})
    const price = Number(data.price || 0)
    const paidAmount = Number(data.paid_amount || 0)
    const branch = data.branch || null

    if (this.isOnline && this.pool) {
      await this._pgQuery(
        `INSERT INTO clinic_medical_center_marketing (id, client_data, marketing_data, media_json, price, paid_amount, branch, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8)`,
        [id, clientData, marketingData, mediaJson, price, paidAmount, branch, now]
      )
    }
    if (this.sqlite) {
      this._sqlRun(`INSERT OR REPLACE INTO clinic_medical_center_marketing (id,client_data,marketing_data,media_json,price,paid_amount,branch,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)`, [id, clientData, marketingData, mediaJson, price, paidAmount, branch, now, now])
    }
    return { success: true, id }
  }

  async updateClinicMedicalCenterMarketing(id, data) {
    const now = new Date().toISOString()
    const clientData = data.client_data !== undefined ? JSON.stringify(data.client_data) : null
    const marketingData = data.marketing_data !== undefined ? JSON.stringify(data.marketing_data) : null
    const mediaJson = data.media_json !== undefined ? JSON.stringify(data.media_json) : null

    if (this.isOnline && this.pool) {
      const updates = []
      const params = []
      let i = 1
      if (clientData !== null) { updates.push(`client_data = $${i++}`); params.push(clientData) }
      if (marketingData !== null) { updates.push(`marketing_data = $${i++}`); params.push(marketingData) }
      if (mediaJson !== null) { updates.push(`media_json = $${i++}`); params.push(mediaJson) }
      if (data.price !== undefined) { updates.push(`price = $${i++}`); params.push(Number(data.price || 0)) }
      if (data.paid_amount !== undefined) { updates.push(`paid_amount = $${i++}`); params.push(Number(data.paid_amount || 0)) }
      if (updates.length) {
        updates.push(`updated_at = $${i++}`)
        params.push(now, id)
        await this._pgQuery(`UPDATE clinic_medical_center_marketing SET ${updates.join(', ')} WHERE id = $${i}`, params)
      }
    }
    if (this.sqlite) {
      const existing = this._sqlGet('SELECT * FROM clinic_medical_center_marketing WHERE id = ?', [id])
      if (existing) {
        const cd = clientData !== null ? clientData : existing.client_data
        const md = marketingData !== null ? marketingData : existing.marketing_data
        const mj = mediaJson !== null ? mediaJson : existing.media_json
        this._sqlRun(`UPDATE clinic_medical_center_marketing SET client_data=?,marketing_data=?,media_json=?,updated_at=? WHERE id=?`, [cd, md, mj, now, id])
      }
    }
    return { success: true }
  }

  // --- Pharmacist Registration ---
  async getPharmacistRegistrations(search = '', branchFilter) {
    if (this.isOnline && this.pool) {
      const conditions = []
      const params = []
      if (search && search.trim()) {
        conditions.push('(pharmacist_data ILIKE $1 OR request_data ILIKE $1 OR ownership_data ILIKE $1)')
        params.push(`%${search.trim()}%`)
      }
      this._addBranchFilter(conditions, params, branchFilter, true)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const { rows } = await this._pgQuery('SELECT * FROM pharmacist_registration' + where + ' ORDER BY updated_at DESC NULLS LAST', params)
      return rows.map((r) => this._parsePharmacistRegistration(r))
    }
    if (this.sqlite) {
      const conditions = []
      const params = []
      if (search && search.trim()) {
        const pat = `%${search.trim()}%`
        conditions.push('(pharmacist_data LIKE ? OR request_data LIKE ? OR ownership_data LIKE ?)')
        params.push(pat, pat, pat)
      }
      this._addBranchFilter(conditions, params, branchFilter, false)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const rows = this._sqlAll('SELECT * FROM pharmacist_registration' + where + ' ORDER BY updated_at DESC', params)
      return rows.map((r) => this._parsePharmacistRegistration(r))
    }
    return []
  }

  _parsePharmacistRegistration(r) {
    if (!r) return null
    const out = { id: r.id, registration_type: r.registration_type, created_at: r.created_at, updated_at: r.updated_at }
    for (const key of ['pharmacist_data', 'request_data', 'ownership_data']) {
      try {
        out[key] = typeof r[key] === 'string' ? JSON.parse(r[key] || '{}') : (r[key] || {})
      } catch {
        out[key] = {}
      }
    }
    return out
  }

  async getPharmacistRegistrationById(id) {
    if (this.isOnline && this.pool) {
      const { rows } = await this._pgQuery('SELECT * FROM pharmacist_registration WHERE id = $1', [id])
      return rows[0] ? this._parsePharmacistRegistration(rows[0]) : null
    }
    if (this.sqlite) return this._parsePharmacistRegistration(this._sqlGet('SELECT * FROM pharmacist_registration WHERE id = ?', [id]))
    return null
  }

  async createPharmacistRegistration(data) {
    const id = data.id || uuidv4()
    const now = new Date().toISOString()
    const registrationType = data.registration_type || ''
    const pharmacistData = JSON.stringify(data.pharmacist_data || {})
    const requestData = JSON.stringify(data.request_data || {})
    const ownershipData = JSON.stringify(data.ownership_data || {})

    if (this.isOnline && this.pool) {
      await this._pgQuery(
        `INSERT INTO pharmacist_registration (id, registration_type, pharmacist_data, request_data, ownership_data, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$6)`,
        [id, registrationType, pharmacistData, requestData, ownershipData, now]
      )
      if (this.sqlite) {
        this._sqlRun(`INSERT OR REPLACE INTO pharmacist_registration (id,registration_type,pharmacist_data,request_data,ownership_data,created_at,updated_at) VALUES (?,?,?,?,?,?,?)`, [id, registrationType, pharmacistData, requestData, ownershipData, now, now])
      }
    } else if (this.sqlite) {
      this._sqlRun(`INSERT OR REPLACE INTO pharmacist_registration (id,registration_type,pharmacist_data,request_data,ownership_data,created_at,updated_at) VALUES (?,?,?,?,?,?,?)`, [id, registrationType, pharmacistData, requestData, ownershipData, now, now])
    }
    return { success: true, id }
  }

  async updatePharmacistRegistration(id, data) {
    const now = new Date().toISOString()
    const registrationType = data.registration_type !== undefined ? data.registration_type : null
    const pharmacistData = data.pharmacist_data !== undefined ? JSON.stringify(data.pharmacist_data) : null
    const requestData = data.request_data !== undefined ? JSON.stringify(data.request_data) : null
    const ownershipData = data.ownership_data !== undefined ? JSON.stringify(data.ownership_data) : null

    if (this.isOnline && this.pool) {
      const updates = []
      const params = []
      let i = 1
      if (registrationType !== null) { updates.push(`registration_type = $${i++}`); params.push(registrationType) }
      if (pharmacistData !== null) { updates.push(`pharmacist_data = $${i++}`); params.push(pharmacistData) }
      if (requestData !== null) { updates.push(`request_data = $${i++}`); params.push(requestData) }
      if (ownershipData !== null) { updates.push(`ownership_data = $${i++}`); params.push(ownershipData) }
      if (updates.length) {
        updates.push(`updated_at = $${i++}`)
        params.push(now, id)
        await this._pgQuery(`UPDATE pharmacist_registration SET ${updates.join(', ')} WHERE id = $${i}`, params)
      }
    }
    if (this.sqlite) {
      const existing = this._sqlGet('SELECT * FROM pharmacist_registration WHERE id = ?', [id])
      if (existing) {
        const rt = registrationType !== null ? registrationType : existing.registration_type
        const pd = pharmacistData !== null ? pharmacistData : existing.pharmacist_data
        const rd = requestData !== null ? requestData : existing.request_data
        const od = ownershipData !== null ? ownershipData : existing.ownership_data
        this._sqlRun(`UPDATE pharmacist_registration SET registration_type=?,pharmacist_data=?,request_data=?,ownership_data=?,updated_at=? WHERE id=?`, [rt, pd, rd, od, now, id])
      }
    }
    return { success: true }
  }

  // --- Engineering Drawing Request ---
  async getEngineeringDrawingRequests(search = '', branchFilter) {
    if (this.isOnline && this.pool) {
      const conditions = []
      const params = []
      if (search && search.trim()) {
        conditions.push('(client_data ILIKE $1 OR store_data ILIKE $1 OR owner_data ILIKE $1)')
        params.push(`%${search.trim()}%`)
      }
      this._addBranchFilter(conditions, params, branchFilter, true)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const { rows } = await this._pgQuery('SELECT * FROM engineering_drawing_request' + where + ' ORDER BY updated_at DESC NULLS LAST', params)
      return rows.map((r) => this._parseEngineeringDrawingRequest(r))
    }
    if (this.sqlite) {
      const conditions = []
      const params = []
      if (search && search.trim()) {
        const pat = `%${search.trim()}%`
        conditions.push('(client_data LIKE ? OR store_data LIKE ? OR owner_data LIKE ?)')
        params.push(pat, pat, pat)
      }
      this._addBranchFilter(conditions, params, branchFilter, false)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const rows = this._sqlAll('SELECT * FROM engineering_drawing_request' + where + ' ORDER BY updated_at DESC', params)
      return rows.map((r) => this._parseEngineeringDrawingRequest(r))
    }
    return []
  }

  _parseEngineeringDrawingRequest(r) {
    if (!r) return null
    const out = { id: r.id, created_at: r.created_at, updated_at: r.updated_at }
    for (const key of ['client_data', 'store_data', 'owner_data', 'media_json']) {
      try {
        out[key] = typeof r[key] === 'string' ? JSON.parse(r[key] || '{}') : (r[key] || {})
      } catch {
        out[key] = {}
      }
    }
    return out
  }

  async getEngineeringDrawingRequestById(id) {
    if (this.isOnline && this.pool) {
      const { rows } = await this._pgQuery('SELECT * FROM engineering_drawing_request WHERE id = $1', [id])
      return rows[0] ? this._parseEngineeringDrawingRequest(rows[0]) : null
    }
    if (this.sqlite) return this._parseEngineeringDrawingRequest(this._sqlGet('SELECT * FROM engineering_drawing_request WHERE id = ?', [id]))
    return null
  }

  async createEngineeringDrawingRequest(data) {
    const id = data.id || uuidv4()
    const now = new Date().toISOString()
    const clientData = JSON.stringify(data.client_data || {})
    const storeData = JSON.stringify(data.store_data || {})
    const ownerData = JSON.stringify(data.owner_data || {})
    const mediaJson = JSON.stringify(data.media_json || {})

    if (this.isOnline && this.pool) {
      await this._pgQuery(
        `INSERT INTO engineering_drawing_request (id, client_data, store_data, owner_data, media_json, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$6)`,
        [id, clientData, storeData, ownerData, mediaJson, now]
      )
      if (this.sqlite) {
        this._sqlRun(`INSERT OR REPLACE INTO engineering_drawing_request (id,client_data,store_data,owner_data,media_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?)`, [id, clientData, storeData, ownerData, mediaJson, now, now])
      }
    } else if (this.sqlite) {
      this._sqlRun(`INSERT OR REPLACE INTO engineering_drawing_request (id,client_data,store_data,owner_data,media_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?)`, [id, clientData, storeData, ownerData, mediaJson, now, now])
    }
    return { success: true, id }
  }

  async updateEngineeringDrawingRequest(id, data) {
    const now = new Date().toISOString()
    const clientData = data.client_data !== undefined ? JSON.stringify(data.client_data) : null
    const storeData = data.store_data !== undefined ? JSON.stringify(data.store_data) : null
    const ownerData = data.owner_data !== undefined ? JSON.stringify(data.owner_data) : null
    const mediaJson = data.media_json !== undefined ? JSON.stringify(data.media_json) : null

    if (this.isOnline && this.pool) {
      const updates = []
      const params = []
      let i = 1
      if (clientData !== null) { updates.push(`client_data = $${i++}`); params.push(clientData) }
      if (storeData !== null) { updates.push(`store_data = $${i++}`); params.push(storeData) }
      if (ownerData !== null) { updates.push(`owner_data = $${i++}`); params.push(ownerData) }
      if (mediaJson !== null) { updates.push(`media_json = $${i++}`); params.push(mediaJson) }
      if (updates.length) {
        updates.push(`updated_at = $${i++}`)
        params.push(now, id)
        await this._pgQuery(`UPDATE engineering_drawing_request SET ${updates.join(', ')} WHERE id = $${i}`, params)
      }
    }
    if (this.sqlite) {
      const existing = this._sqlGet('SELECT * FROM engineering_drawing_request WHERE id = ?', [id])
      if (existing) {
        const cd = clientData !== null ? clientData : existing.client_data
        const sd = storeData !== null ? storeData : existing.store_data
        const od = ownerData !== null ? ownerData : existing.owner_data
        const mj = mediaJson !== null ? mediaJson : existing.media_json
        this._sqlRun(`UPDATE engineering_drawing_request SET client_data=?,store_data=?,owner_data=?,media_json=?,updated_at=? WHERE id=?`, [cd, sd, od, mj, now, id])
      }
    }
    return { success: true }
  }

  // --- Facility Search Request ---
  async getFacilitySearchRequests(search = '', searchType = '', branchFilter) {
    if (this.isOnline && this.pool) {
      const conditions = []
      const params = []
      let i = 1
      if (searchType && searchType.trim()) {
        conditions.push(`search_type = $${i++}`)
        params.push(searchType.trim())
      }
      if (search && search.trim()) {
        conditions.push(`(client_data ILIKE $${i} OR store_data ILIKE $${i} OR holder_data ILIKE $${i})`)
        params.push(`%${search.trim()}%`)
        i += 1
      }
      this._addBranchFilter(conditions, params, branchFilter, true)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const q = 'SELECT * FROM facility_search_request' + where + ' ORDER BY updated_at DESC NULLS LAST'
      const { rows } = await this._pgQuery(q, params)
      return rows.map((r) => this._parseFacilitySearchRequest(r))
    }
    if (this.sqlite) {
      const conditions = []
      const params = []
      if (searchType && searchType.trim()) {
        conditions.push('search_type = ?')
        params.push(searchType.trim())
      }
      if (search && search.trim()) {
        conditions.push('(client_data LIKE ? OR store_data LIKE ? OR holder_data LIKE ?)')
        const pat = `%${search.trim()}%`
        params.push(pat, pat, pat)
      }
      this._addBranchFilter(conditions, params, branchFilter, false)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const q = 'SELECT * FROM facility_search_request' + where + ' ORDER BY updated_at DESC'
      return this._sqlAll(q, params).map((r) => this._parseFacilitySearchRequest(r))
    }
    return []
  }

  _parseFacilitySearchRequest(r) {
    if (!r) return null
    const out = { id: r.id, search_type: r.search_type, created_at: r.created_at, updated_at: r.updated_at }
    for (const key of ['client_data', 'store_data', 'holder_data']) {
      try {
        out[key] = typeof r[key] === 'string' ? JSON.parse(r[key] || '{}') : (r[key] || {})
      } catch {
        out[key] = {}
      }
    }
    return out
  }

  async getFacilitySearchRequestById(id) {
    if (this.isOnline && this.pool) {
      const { rows } = await this._pgQuery('SELECT * FROM facility_search_request WHERE id = $1', [id])
      return rows[0] ? this._parseFacilitySearchRequest(rows[0]) : null
    }
    if (this.sqlite) return this._parseFacilitySearchRequest(this._sqlGet('SELECT * FROM facility_search_request WHERE id = ?', [id]))
    return null
  }

  async createFacilitySearchRequest(data) {
    const id = data.id || uuidv4()
    const now = new Date().toISOString()
    const searchType = data.search_type || ''
    const clientData = JSON.stringify(data.client_data || {})
    const storeData = JSON.stringify(data.store_data || {})
    const holderData = JSON.stringify(data.holder_data || {})

    if (this.isOnline && this.pool) {
      await this._pgQuery(
        `INSERT INTO facility_search_request (id, search_type, client_data, store_data, holder_data, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$6)`,
        [id, searchType, clientData, storeData, holderData, now]
      )
      if (this.sqlite) {
        this._sqlRun(`INSERT OR REPLACE INTO facility_search_request (id,search_type,client_data,store_data,holder_data,created_at,updated_at) VALUES (?,?,?,?,?,?,?)`, [id, searchType, clientData, storeData, holderData, now, now])
      }
    } else if (this.sqlite) {
      this._sqlRun(`INSERT OR REPLACE INTO facility_search_request (id,search_type,client_data,store_data,holder_data,created_at,updated_at) VALUES (?,?,?,?,?,?,?)`, [id, searchType, clientData, storeData, holderData, now, now])
    }
    return { success: true, id }
  }

  async updateFacilitySearchRequest(id, data) {
    const now = new Date().toISOString()
    const searchType = data.search_type !== undefined ? data.search_type : null
    const clientData = data.client_data !== undefined ? JSON.stringify(data.client_data) : null
    const storeData = data.store_data !== undefined ? JSON.stringify(data.store_data) : null
    const holderData = data.holder_data !== undefined ? JSON.stringify(data.holder_data) : null

    if (this.isOnline && this.pool) {
      const updates = []
      const params = []
      let i = 1
      if (searchType !== null) { updates.push(`search_type = $${i++}`); params.push(searchType) }
      if (clientData !== null) { updates.push(`client_data = $${i++}`); params.push(clientData) }
      if (storeData !== null) { updates.push(`store_data = $${i++}`); params.push(storeData) }
      if (holderData !== null) { updates.push(`holder_data = $${i++}`); params.push(holderData) }
      if (updates.length) {
        updates.push(`updated_at = $${i++}`)
        params.push(now, id)
        await this._pgQuery(`UPDATE facility_search_request SET ${updates.join(', ')} WHERE id = $${i}`, params)
      }
    }
    if (this.sqlite) {
      const existing = this._sqlGet('SELECT * FROM facility_search_request WHERE id = ?', [id])
      if (existing) {
        const st = searchType !== null ? searchType : existing.search_type
        const cd = clientData !== null ? clientData : existing.client_data
        const sd = storeData !== null ? storeData : existing.store_data
        const hd = holderData !== null ? holderData : existing.holder_data
        this._sqlRun(`UPDATE facility_search_request SET search_type=?,client_data=?,store_data=?,holder_data=?,updated_at=? WHERE id=?`, [st, cd, sd, hd, now, id])
      }
    }
    return { success: true }
  }

  // --- Pharmacy Licenses Search ---
  async getPharmacyLicenses(search = '', branchFilter, licenseType = null) {
    if (this.isOnline && this.pool) {
      const conditions = []
      const params = []
      if (search && search.trim()) {
        conditions.push('(client_name ILIKE $1 OR license_type ILIKE $1 OR location_data ILIKE $1 OR client_national_id ILIKE $1 OR client_mobile ILIKE $1 OR client_address ILIKE $1 OR client_email ILIKE $1)')
        params.push(`%${search.trim()}%`)
      }
      if (licenseType && licenseType.trim()) {
        conditions.push('license_type = $' + (params.length + 1))
        params.push(licenseType.trim())
      }
      this._addBranchFilter(conditions, params, branchFilter, true)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const { rows } = await this._pgQuery('SELECT * FROM pharmacy_licenses' + where + ' ORDER BY updated_at DESC NULLS LAST', params)
      return rows.map(r => ({ ...r, location_data: this._tryParseJson(r.location_data) }))
    }
    if (this.sqlite) {
      const conditions = []
      const params = []
      if (search && search.trim()) {
        const p = `%${search.trim()}%`
        conditions.push('(client_name LIKE ? OR license_type LIKE ? OR location_data LIKE ? OR client_national_id LIKE ? OR client_mobile LIKE ? OR client_address LIKE ? OR client_email LIKE ?)')
        params.push(p, p, p, p, p, p, p)
      }
      if (licenseType && licenseType.trim()) {
        conditions.push('license_type = ?')
        params.push(licenseType.trim())
      }
      this._addBranchFilter(conditions, params, branchFilter, false)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const rows = this._sqlAll('SELECT * FROM pharmacy_licenses' + where + ' ORDER BY updated_at DESC', params)
      return rows.map(r => ({ ...r, location_data: this._tryParseJson(r.location_data) }))
    }
    return []
  }

  _tryParseJson(val) {
    if (!val || typeof val !== 'string') return val
    try { return JSON.parse(val) } catch { return val }
  }

  // --- Marketing Orders ---
  async getMarketingOrders(search = '', branchFilter) {
    if (this.isOnline && this.pool) {
      const conditions = []
      const params = []
      if (search && search.trim()) {
        conditions.push('(client_data ILIKE $1 OR establishment_data ILIKE $1 OR order_data ILIKE $1)')
        params.push(`%${search.trim()}%`)
      }
      this._addBranchFilter(conditions, params, branchFilter, true)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const { rows } = await this._pgQuery('SELECT * FROM marketing_orders' + where + ' ORDER BY updated_at DESC NULLS LAST', params)
      return rows.map(r => this._parseGenericRecord(r, ['client_data', 'establishment_data', 'order_data']))
    }
    if (this.sqlite) {
      const conditions = []
      const params = []
      if (search && search.trim()) {
        const p = `%${search.trim()}%`
        conditions.push('(client_data LIKE ? OR establishment_data LIKE ? OR order_data LIKE ?)')
        params.push(p, p, p)
      }
      this._addBranchFilter(conditions, params, branchFilter, false)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const rows = this._sqlAll('SELECT * FROM marketing_orders' + where + ' ORDER BY updated_at DESC', params)
      return rows.map(r => this._parseGenericRecord(r, ['client_data', 'establishment_data', 'order_data']))
    }
    return []
  }

  async getMarketingOrderById(id) {
    if (!id) return null
    if (this.isOnline && this.pool) {
      const { rows } = await this._pgQuery('SELECT * FROM marketing_orders WHERE id=$1 LIMIT 1', [id])
      return rows[0] ? this._parseGenericRecord(rows[0], ['client_data', 'establishment_data', 'order_data']) : null
    }
    if (this.sqlite) {
      const r = this._sqlGet('SELECT * FROM marketing_orders WHERE id=?', [id])
      return r ? this._parseGenericRecord(r, ['client_data', 'establishment_data', 'order_data']) : null
    }
    return null
  }

  /** اعتماد عمولة طلب تسويق من طلب خزنة معلق (بدون تكرار حركة خزنة — تُضاف لاحقاً من مسار الموافقة). */
  async approveMarketingCommissionPending(requestId, amount, opts = {}) {
    const amt = Math.round(parseFloat(amount || 0) * 100) / 100
    if (!(amt > 0)) return { success: false, error: 'المبلغ غير صالح' }
    const row = await this.getMarketingOrderById(requestId)
    if (!row) return { success: false, error: 'طلب التسويق غير موجود' }
    let cd = row.client_data && typeof row.client_data === 'object' ? { ...row.client_data } : {}
    cd.commission = String(amt)
    delete cd.commission_pending
    cd.commission_approved_at = new Date().toISOString()
    delete cd.commission_rejected_reason
    await this.updateMarketingOrder(requestId, { client_data: cd, price: amt, service_expenses: 0, paid_amount: amt })
    const title = `طلبات — ${cd.client_name || ''}`.trim() || 'طلبات'
    await this.upsertFinanceRequest({
      module_key: 'marketing_order',
      request_id: requestId,
      title,
      customer_name: cd.client_name || '',
      customer_phone: cd.client_phone || '',
      customer_national_id: cd.national_id || '',
      customer_address: cd.client_address || '',
      price: amt,
      paid_amount: amt,
    })
    const txId = uuidv4()
    const payDate = (opts.transaction_date || new Date().toISOString().slice(0, 10)).toString().slice(0, 10)
    const methodDisplay = 'كاش'
    const now = new Date().toISOString()
    const notes = opts.notes || 'موافقة عمولة طلب تسويق'
    const branch = opts.branch ?? null
    if (this.isOnline && this.pool) {
      await this._pgQuery(
        `INSERT INTO finance_payment_transactions (id,module_key,request_id,amount,payment_date,method,notes,branch,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [txId, 'marketing_order', requestId, amt, payDate, methodDisplay, notes, branch, now]
      )
    }
    if (this.sqlite) {
      this._sqlRun(
        `INSERT OR REPLACE INTO finance_payment_transactions (id,module_key,request_id,amount,payment_date,method,notes,branch,created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
        [txId, 'marketing_order', requestId, amt, payDate, methodDisplay, notes, branch, now]
      )
      this._saveSqlite()
    }
    return { success: true }
  }

  async createMarketingOrder(data) {
    const id = data.id || uuidv4()
    const now = new Date().toISOString()
    const cd = JSON.stringify(data.client_data || {})
    const ed = JSON.stringify(data.establishment_data || {})
    const od = JSON.stringify(data.order_data || {})
    const price = Number(data.price || 0)
    const serviceExp = Math.max(0, Number(data.service_expenses || 0))
    const netAmt = Math.max(0, Math.round((price - serviceExp) * 100) / 100)
    const paid = Number(data.paid_amount || 0)
    if (this.isOnline && this.pool) {
      await this._pgQuery(
        'INSERT INTO marketing_orders (id,order_type,client_data,establishment_data,order_data,price,service_expenses,net_amount,paid_amount,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
        [id, data.order_type || '', cd, ed, od, price, serviceExp, netAmt, paid, now, now]
      )
      if (this.sqlite) {
        this._sqlRun(
          'INSERT OR REPLACE INTO marketing_orders (id,order_type,client_data,establishment_data,order_data,price,service_expenses,net_amount,paid_amount,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
          [id, data.order_type || '', cd, ed, od, price, serviceExp, netAmt, paid, now, now]
        )
      }
    } else if (this.sqlite) {
      this._sqlRun(
        'INSERT OR REPLACE INTO marketing_orders (id,order_type,client_data,establishment_data,order_data,price,service_expenses,net_amount,paid_amount,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        [id, data.order_type || '', cd, ed, od, price, serviceExp, netAmt, paid, now, now]
      )
    }
    return { success: true, id }
  }

  async updateMarketingOrder(id, data) {
    const now = new Date().toISOString()
    const cd = data.client_data !== undefined ? JSON.stringify(data.client_data) : null
    const ed = data.establishment_data !== undefined ? JSON.stringify(data.establishment_data) : null
    const od = data.order_data !== undefined ? JSON.stringify(data.order_data) : null
    if (this.isOnline && this.pool) {
      const u = [], p = []; let i = 1
      if (data.order_type !== undefined) { u.push(`order_type=$${i++}`); p.push(data.order_type) }
      if (cd) { u.push(`client_data=$${i++}`); p.push(cd) }
      if (ed) { u.push(`establishment_data=$${i++}`); p.push(ed) }
      if (od) { u.push(`order_data=$${i++}`); p.push(od) }
      if (data.price !== undefined) { u.push(`price=$${i++}`); p.push(data.price) }
      if (data.service_expenses !== undefined) { u.push(`service_expenses=$${i++}`); p.push(Math.max(0, Number(data.service_expenses || 0))) }
      if (data.paid_amount !== undefined) { u.push(`paid_amount=$${i++}`); p.push(data.paid_amount) }
      if (data.price !== undefined || data.service_expenses !== undefined) {
        const cur = (await this._pgQuery('SELECT price, service_expenses FROM marketing_orders WHERE id=$1 LIMIT 1', [id])).rows?.[0]
        const gross = data.price !== undefined ? Number(data.price) : Number(cur?.price || 0)
        const exp = data.service_expenses !== undefined ? Math.max(0, Number(data.service_expenses || 0)) : Math.max(0, Number(cur?.service_expenses || 0))
        const netAmt = Math.max(0, Math.round((gross - exp) * 100) / 100)
        u.push(`net_amount=$${i++}`)
        p.push(netAmt)
      }
      if (u.length) { u.push(`updated_at=$${i++}`); p.push(now, id); await this._pgQuery(`UPDATE marketing_orders SET ${u.join(',')} WHERE id=$${i}`, p) }
    }
    if (this.sqlite) {
      const ex = this._sqlGet('SELECT * FROM marketing_orders WHERE id=?', [id])
      if (ex) {
        const gross = data.price !== undefined ? Number(data.price) : Number(ex.price || 0)
        const exp = data.service_expenses !== undefined ? Math.max(0, Number(data.service_expenses || 0)) : Math.max(0, Number(ex.service_expenses || 0))
        const netAmt = Math.max(0, Math.round((gross - exp) * 100) / 100)
        this._sqlRun(
          'UPDATE marketing_orders SET order_type=?,client_data=?,establishment_data=?,order_data=?,price=?,service_expenses=?,net_amount=?,paid_amount=?,updated_at=? WHERE id=?',
          [
            data.order_type !== undefined ? data.order_type : ex.order_type,
            cd || ex.client_data,
            ed || ex.establishment_data,
            od || ex.order_data,
            data.price !== undefined ? data.price : ex.price,
            data.service_expenses !== undefined ? Math.max(0, Number(data.service_expenses || 0)) : Math.max(0, Number(ex.service_expenses || 0)),
            netAmt,
            data.paid_amount !== undefined ? data.paid_amount : ex.paid_amount,
            now,
            id,
          ]
        )
      } else {
        const gross = Number(data.price || 0)
        const exp = Math.max(0, Number(data.service_expenses || 0))
        const netAmt = Math.max(0, Math.round((gross - exp) * 100) / 100)
        this._sqlRun(
          'INSERT OR REPLACE INTO marketing_orders (id,order_type,client_data,establishment_data,order_data,price,service_expenses,net_amount,paid_amount,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
          [id, data.order_type || '', cd || '{}', ed || '{}', od || '{}', gross, exp, netAmt, data.paid_amount || 0, now, now]
        )
      }
    }
    return { success: true }
  }

  // --- Certificates ---
  async getCertificates(search = '', branchFilter) {
    if (this.isOnline && this.pool) {
      const conditions = []
      const params = []
      if (search && search.trim()) {
        conditions.push('(client_data ILIKE $1 OR establishment_data ILIKE $1 OR form_data ILIKE $1)')
        params.push(`%${search.trim()}%`)
      }
      this._addBranchFilter(conditions, params, branchFilter, true)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const { rows } = await this._pgQuery('SELECT * FROM certificates' + where + ' ORDER BY updated_at DESC NULLS LAST', params)
      return rows.map(r => this._parseGenericRecord(r, ['client_data', 'establishment_data', 'form_data']))
    }
    if (this.sqlite) {
      const conditions = []
      const params = []
      if (search && search.trim()) {
        const p = `%${search.trim()}%`
        conditions.push('(client_data LIKE ? OR establishment_data LIKE ? OR form_data LIKE ?)')
        params.push(p, p, p)
      }
      this._addBranchFilter(conditions, params, branchFilter, false)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const rows = this._sqlAll('SELECT * FROM certificates' + where + ' ORDER BY updated_at DESC', params)
      return rows.map(r => this._parseGenericRecord(r, ['client_data', 'establishment_data', 'form_data']))
    }
    return []
  }

  async createCertificate(data) {
    const id = data.id || uuidv4()
    const now = new Date().toISOString()
    const cd = JSON.stringify(data.client_data || {})
    const ed = JSON.stringify(data.establishment_data || {})
    const fd = JSON.stringify(data.form_data || {})
    const price = Number(data.price || 0)
    const paid = Number(data.paid_amount || 0)
    if (this.isOnline && this.pool) {
      await this._pgQuery('INSERT INTO certificates (id,certificate_type,client_data,establishment_data,form_data,price,paid_amount,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8)', [id, data.certificate_type || '', cd, ed, fd, price, paid, now])
      if (this.sqlite) this._sqlRun('INSERT OR REPLACE INTO certificates (id,certificate_type,client_data,establishment_data,form_data,price,paid_amount,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)', [id, data.certificate_type || '', cd, ed, fd, price, paid, now, now])
    } else if (this.sqlite) {
      this._sqlRun('INSERT OR REPLACE INTO certificates (id,certificate_type,client_data,establishment_data,form_data,price,paid_amount,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)', [id, data.certificate_type || '', cd, ed, fd, price, paid, now, now])
    }
    return { success: true, id }
  }

  async updateCertificate(id, data) {
    const now = new Date().toISOString()
    const cd = data.client_data !== undefined ? JSON.stringify(data.client_data) : null
    const ed = data.establishment_data !== undefined ? JSON.stringify(data.establishment_data) : null
    const fd = data.form_data !== undefined ? JSON.stringify(data.form_data) : null
    if (this.isOnline && this.pool) {
      const u = [], p = []; let i = 1
      if (data.certificate_type !== undefined) { u.push(`certificate_type=$${i++}`); p.push(data.certificate_type) }
      if (cd) { u.push(`client_data=$${i++}`); p.push(cd) }
      if (ed) { u.push(`establishment_data=$${i++}`); p.push(ed) }
      if (fd) { u.push(`form_data=$${i++}`); p.push(fd) }
      if (data.price !== undefined) { u.push(`price=$${i++}`); p.push(data.price) }
      if (data.paid_amount !== undefined) { u.push(`paid_amount=$${i++}`); p.push(data.paid_amount) }
      if (u.length) { u.push(`updated_at=$${i++}`); p.push(now, id); await this._pgQuery(`UPDATE certificates SET ${u.join(',')} WHERE id=$${i}`, p) }
    }
    if (this.sqlite) {
      const ex = this._sqlGet('SELECT * FROM certificates WHERE id=?', [id])
      if (ex) this._sqlRun('UPDATE certificates SET certificate_type=?,client_data=?,establishment_data=?,form_data=?,price=?,paid_amount=?,updated_at=? WHERE id=?', [data.certificate_type !== undefined ? data.certificate_type : ex.certificate_type, cd || ex.client_data, ed || ex.establishment_data, fd || ex.form_data, data.price !== undefined ? data.price : ex.price, data.paid_amount !== undefined ? data.paid_amount : ex.paid_amount, now, id])
      else this._sqlRun('INSERT OR REPLACE INTO certificates (id,certificate_type,client_data,establishment_data,form_data,price,paid_amount,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)', [id, data.certificate_type || '', cd || '{}', ed || '{}', fd || '{}', data.price || 0, data.paid_amount || 0, now, now])
    }
    return { success: true }
  }

  // --- Legal Consultations ---
  async getLegalConsultations(search = '', branchFilter) {
    if (this.isOnline && this.pool) {
      const conditions = []
      const params = []
      if (search && search.trim()) {
        conditions.push('(client_data ILIKE $1 OR establishment_data ILIKE $1 OR form_data ILIKE $1)')
        params.push(`%${search.trim()}%`)
      }
      this._addBranchFilter(conditions, params, branchFilter, true)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const { rows } = await this._pgQuery('SELECT * FROM legal_consultations' + where + ' ORDER BY updated_at DESC NULLS LAST', params)
      return rows.map(r => this._parseGenericRecord(r, ['client_data', 'establishment_data', 'form_data']))
    }
    if (this.sqlite) {
      const conditions = []
      const params = []
      if (search && search.trim()) {
        const p = `%${search.trim()}%`
        conditions.push('(client_data LIKE ? OR establishment_data LIKE ? OR form_data LIKE ?)')
        params.push(p, p, p)
      }
      this._addBranchFilter(conditions, params, branchFilter, false)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const rows = this._sqlAll('SELECT * FROM legal_consultations' + where + ' ORDER BY updated_at DESC', params)
      return rows.map(r => this._parseGenericRecord(r, ['client_data', 'establishment_data', 'form_data']))
    }
    return []
  }

  async createLegalConsultation(data) {
    const id = data.id || uuidv4()
    const now = new Date().toISOString()
    const cd = JSON.stringify(data.client_data || {})
    const ed = JSON.stringify(data.establishment_data || {})
    const fd = JSON.stringify(data.form_data || {})
    const price = Number(data.price || 0)
    const serviceExpenses = Math.max(0, Number(data.service_expenses || 0))
    const netAmount = data.net_amount !== undefined
      ? Math.max(0, Number(data.net_amount || 0))
      : Math.max(0, price - serviceExpenses)
    const paid = Number(data.paid_amount || 0)
    if (this.isOnline && this.pool) {
      await this._pgQuery('INSERT INTO legal_consultations (id,consultation_type,client_data,establishment_data,form_data,price,service_expenses,net_amount,paid_amount,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10)', [id, data.consultation_type || '', cd, ed, fd, price, serviceExpenses, netAmount, paid, now])
      if (this.sqlite) this._sqlRun('INSERT OR REPLACE INTO legal_consultations (id,consultation_type,client_data,establishment_data,form_data,price,service_expenses,net_amount,paid_amount,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [id, data.consultation_type || '', cd, ed, fd, price, serviceExpenses, netAmount, paid, now, now])
    } else if (this.sqlite) {
      this._sqlRun('INSERT OR REPLACE INTO legal_consultations (id,consultation_type,client_data,establishment_data,form_data,price,service_expenses,net_amount,paid_amount,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [id, data.consultation_type || '', cd, ed, fd, price, serviceExpenses, netAmount, paid, now, now])
    }
    return { success: true, id }
  }

  async updateLegalConsultation(id, data) {
    const now = new Date().toISOString()
    const cd = data.client_data !== undefined ? JSON.stringify(data.client_data) : null
    const ed = data.establishment_data !== undefined ? JSON.stringify(data.establishment_data) : null
    const fd = data.form_data !== undefined ? JSON.stringify(data.form_data) : null
    if (this.isOnline && this.pool) {
      const u = [], p = []; let i = 1
      if (data.consultation_type !== undefined) { u.push(`consultation_type=$${i++}`); p.push(data.consultation_type) }
      if (cd) { u.push(`client_data=$${i++}`); p.push(cd) }
      if (ed) { u.push(`establishment_data=$${i++}`); p.push(ed) }
      if (fd) { u.push(`form_data=$${i++}`); p.push(fd) }
      if (data.price !== undefined) { u.push(`price=$${i++}`); p.push(data.price) }
      if (data.service_expenses !== undefined) { u.push(`service_expenses=$${i++}`); p.push(Math.max(0, Number(data.service_expenses || 0))) }
      if (data.net_amount !== undefined) { u.push(`net_amount=$${i++}`); p.push(Math.max(0, Number(data.net_amount || 0))) }
      if (data.paid_amount !== undefined) { u.push(`paid_amount=$${i++}`); p.push(data.paid_amount) }
      if (data.net_amount === undefined && (data.price !== undefined || data.service_expenses !== undefined)) {
        const exNow = await this.getLegalConsultationById(id)
        const pNow = data.price !== undefined ? Number(data.price || 0) : Number(exNow?.price || 0)
        const sNow = data.service_expenses !== undefined ? Math.max(0, Number(data.service_expenses || 0)) : Math.max(0, Number(exNow?.service_expenses || 0))
        u.push(`net_amount=$${i++}`)
        p.push(Math.max(0, pNow - sNow))
      }
      if (u.length) { u.push(`updated_at=$${i++}`); p.push(now, id); await this._pgQuery(`UPDATE legal_consultations SET ${u.join(',')} WHERE id=$${i}`, p) }
    }
    if (this.sqlite) {
      const ex = this._sqlGet('SELECT * FROM legal_consultations WHERE id=?', [id])
      if (ex) {
        const pNow = data.price !== undefined ? Number(data.price || 0) : Number(ex.price || 0)
        const sNow = data.service_expenses !== undefined ? Math.max(0, Number(data.service_expenses || 0)) : Math.max(0, Number(ex.service_expenses || 0))
        const nNow = data.net_amount !== undefined ? Math.max(0, Number(data.net_amount || 0)) : Math.max(0, pNow - sNow)
        this._sqlRun('UPDATE legal_consultations SET consultation_type=?,client_data=?,establishment_data=?,form_data=?,price=?,service_expenses=?,net_amount=?,paid_amount=?,updated_at=? WHERE id=?', [data.consultation_type !== undefined ? data.consultation_type : ex.consultation_type, cd || ex.client_data, ed || ex.establishment_data, fd || ex.form_data, pNow, sNow, nNow, data.paid_amount !== undefined ? data.paid_amount : ex.paid_amount, now, id])
      } else {
        const pNow = Number(data.price || 0)
        const sNow = Math.max(0, Number(data.service_expenses || 0))
        const nNow = data.net_amount !== undefined ? Math.max(0, Number(data.net_amount || 0)) : Math.max(0, pNow - sNow)
        this._sqlRun('INSERT OR REPLACE INTO legal_consultations (id,consultation_type,client_data,establishment_data,form_data,price,service_expenses,net_amount,paid_amount,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [id, data.consultation_type || '', cd || '{}', ed || '{}', fd || '{}', pNow, sNow, nNow, data.paid_amount || 0, now, now])
      }
    }
    return { success: true }
  }

  _parseGenericRecord(r, jsonKeys = []) {
    if (!r) return null
    const out = { ...r }
    for (const k of jsonKeys) {
      if (out[k] && typeof out[k] === 'string') {
        try { out[k] = JSON.parse(out[k]) } catch { /* keep as string */ }
      }
    }
    return out
  }

  // --- Employee Accounts ---
  _parseJsonColumn(row, keys = []) {
    const out = { ...row }
    for (const key of keys) {
      try {
        out[key] = typeof row[key] === 'string' ? JSON.parse(row[key] || '{}') : (row[key] || {})
      } catch {
        out[key] = {}
      }
    }
    return out
  }

  _parseHhmmToMinutes(s) {
    if (!s || typeof s !== 'string' || !s.includes(':')) return null
    const [h, m] = s.split(':').map((x) => parseInt(x, 10))
    if (Number.isNaN(h) || Number.isNaN(m)) return null
    return (h * 60) + m
  }

  _deriveDateRange(cycleMonth, periodStart, periodEnd) {
    if (periodStart && periodEnd) return { periodStart, periodEnd, cycleMonth: cycleMonth || periodStart.slice(0, 7) }
    const month = (cycleMonth || new Date().toISOString().slice(0, 7))
    const first = `${month}-01`
    const d = new Date(`${first}T00:00:00`)
    d.setMonth(d.getMonth() + 1)
    d.setDate(0)
    const last = d.toISOString().slice(0, 10)
    return { periodStart: first, periodEnd: last, cycleMonth: month }
  }

  async getEmployeeAccountProfiles(search = '', branchFilter) {
    if (this.isOnline && this.pool) {
      const conditions = []
      const params = []
      if (search && search.trim()) {
        conditions.push('(employee_name ILIKE $1 OR employee_id ILIKE $1)')
        params.push(`%${search.trim()}%`)
      }
      this._addBranchFilter(conditions, params, branchFilter, true)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const { rows } = await this._pgQuery('SELECT * FROM employee_accounts_profiles' + where + ' ORDER BY updated_at DESC NULLS LAST', params)
      return rows.map((r) => ({ ...r, hourly_rate: parseFloat(r.hourly_rate || 0), overtime_normal_multiplier: parseFloat(r.overtime_normal_multiplier || 1.25), overtime_holiday_multiplier: parseFloat(r.overtime_holiday_multiplier || 1.5), is_active: !!r.is_active }))
    }
    if (this.sqlite) {
      const conditions = []
      const params = []
      if (search && search.trim()) {
        const p = `%${search.trim()}%`
        conditions.push('(employee_name LIKE ? OR employee_id LIKE ?)')
        params.push(p, p)
      }
      this._addBranchFilter(conditions, params, branchFilter, false)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      return this._sqlAll('SELECT * FROM employee_accounts_profiles' + where + ' ORDER BY updated_at DESC', params).map((r) => ({ ...r, hourly_rate: parseFloat(r.hourly_rate || 0), overtime_normal_multiplier: parseFloat(r.overtime_normal_multiplier || 1.25), overtime_holiday_multiplier: parseFloat(r.overtime_holiday_multiplier || 1.5), is_active: !!r.is_active }))
    }
    return []
  }

  async createEmployeeAccountProfile(data) {
    const id = data.id || uuidv4()
    const now = new Date().toISOString()
    const employeeId = String(data.employee_id || '').trim()
    const employeeName = String(data.employee_name || '').trim()
    if (!employeeId && !employeeName) return { success: false, error: 'أدخل رقم الموظف أو اسم الموظف' }
    const existingProfiles = await this.getEmployeeAccountProfiles('')
    const duplicate = existingProfiles.find((p) => {
      if (employeeId) return String(p.employee_id || '').trim() === employeeId
      return String(p.employee_name || '').trim().toLowerCase() === employeeName.toLowerCase()
    })
    if (duplicate) return { success: false, error: 'هذا الموظف موجود بالفعل، استخدم تعديل بدلاً من إضافة سجل جديد' }
    const row = {
      id,
      employee_id: employeeId,
      employee_name: employeeName,
      hourly_rate: parseFloat(data.hourly_rate || 0),
      monthly_hours: parseInt(data.monthly_hours || 176, 10),
      grace_minutes: parseInt(data.grace_minutes || 15, 10),
      overtime_normal_multiplier: parseFloat(data.overtime_normal_multiplier || 1.25),
      overtime_holiday_multiplier: parseFloat(data.overtime_holiday_multiplier || 1.5),
      is_active: data.is_active === undefined ? 1 : (data.is_active ? 1 : 0),
      work_start_hour: data.work_start_hour || '09:00',
      work_hours_per_day: parseFloat(data.work_hours_per_day || 8),
    }
    if (this.isOnline && this.pool) {
      await this._pgQuery(
        `INSERT INTO employee_accounts_profiles (id,employee_id,employee_name,hourly_rate,monthly_hours,grace_minutes,overtime_normal_multiplier,overtime_holiday_multiplier,is_active,work_start_hour,work_hours_per_day,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12)`,
        [id, row.employee_id, row.employee_name, row.hourly_rate, row.monthly_hours, row.grace_minutes, row.overtime_normal_multiplier, row.overtime_holiday_multiplier, !!row.is_active, row.work_start_hour, row.work_hours_per_day, now]
      )
      if (this.sqlite) {
        this._sqlRun(`INSERT OR REPLACE INTO employee_accounts_profiles (id,employee_id,employee_name,hourly_rate,monthly_hours,grace_minutes,overtime_normal_multiplier,overtime_holiday_multiplier,is_active,work_start_hour,work_hours_per_day,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [id, row.employee_id, row.employee_name, row.hourly_rate, row.monthly_hours, row.grace_minutes, row.overtime_normal_multiplier, row.overtime_holiday_multiplier, row.is_active, row.work_start_hour, row.work_hours_per_day, now, now]
        )
      }
    } else if (this.sqlite) {
      this._sqlRun(`INSERT OR REPLACE INTO employee_accounts_profiles (id,employee_id,employee_name,hourly_rate,monthly_hours,grace_minutes,overtime_normal_multiplier,overtime_holiday_multiplier,is_active,work_start_hour,work_hours_per_day,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [id, row.employee_id, row.employee_name, row.hourly_rate, row.monthly_hours, row.grace_minutes, row.overtime_normal_multiplier, row.overtime_holiday_multiplier, row.is_active, row.work_start_hour, row.work_hours_per_day, now, now]
      )
    }
    return { success: true, id }
  }

  async updateEmployeeAccountProfile(id, data) {
    const now = new Date().toISOString()
    const map = {}
    if (data.employee_id !== undefined) map.employee_id = data.employee_id || ''
    if (data.employee_name !== undefined) map.employee_name = data.employee_name || ''
    if (data.hourly_rate !== undefined) map.hourly_rate = parseFloat(data.hourly_rate || 0)
    if (data.monthly_hours !== undefined) map.monthly_hours = parseInt(data.monthly_hours || 176, 10)
    if (data.grace_minutes !== undefined) map.grace_minutes = parseInt(data.grace_minutes || 15, 10)
    if (data.overtime_normal_multiplier !== undefined) map.overtime_normal_multiplier = parseFloat(data.overtime_normal_multiplier || 1.25)
    if (data.overtime_holiday_multiplier !== undefined) map.overtime_holiday_multiplier = parseFloat(data.overtime_holiday_multiplier || 1.5)
    if (data.is_active !== undefined) map.is_active = data.is_active ? 1 : 0
    if (data.work_start_hour !== undefined) map.work_start_hour = data.work_start_hour || '09:00'
    if (data.work_hours_per_day !== undefined) map.work_hours_per_day = parseFloat(data.work_hours_per_day || 8)
    const profiles = await this.getEmployeeAccountProfiles('')
    const current = profiles.find((p) => p.id === id)
    if (!current) return { success: false, error: 'ملف الموظف غير موجود' }
    const candidateId = map.employee_id !== undefined ? String(map.employee_id || '').trim() : String(current.employee_id || '').trim()
    const candidateName = map.employee_name !== undefined ? String(map.employee_name || '').trim() : String(current.employee_name || '').trim()
    if (!candidateId && !candidateName) return { success: false, error: 'أدخل رقم الموظف أو اسم الموظف' }
    const duplicate = profiles.find((p) => {
      if (p.id === id) return false
      if (candidateId) return String(p.employee_id || '').trim() === candidateId
      return String(p.employee_name || '').trim().toLowerCase() === candidateName.toLowerCase()
    })
    if (duplicate) return { success: false, error: candidateId ? 'رقم الموظف مستخدم بالفعل' : 'اسم الموظف موجود بالفعل' }

    if (this.isOnline && this.pool) {
      const updates = []
      const params = []
      let i = 1
      for (const [k, v] of Object.entries(map)) { updates.push(`${k} = $${i++}`); params.push(k === 'is_active' ? !!v : v) }
      if (updates.length) {
        updates.push(`updated_at = $${i++}`)
        params.push(now, id)
        await this._pgQuery(`UPDATE employee_accounts_profiles SET ${updates.join(', ')} WHERE id = $${i}`, params)
      }
    }
    if (this.sqlite) {
      const ex = this._sqlGet('SELECT * FROM employee_accounts_profiles WHERE id = ?', [id])
      if (ex) {
        this._sqlRun(
          `UPDATE employee_accounts_profiles SET employee_id=?,employee_name=?,hourly_rate=?,monthly_hours=?,grace_minutes=?,overtime_normal_multiplier=?,overtime_holiday_multiplier=?,is_active=?,work_start_hour=?,work_hours_per_day=?,updated_at=? WHERE id=?`,
          [
            map.employee_id !== undefined ? map.employee_id : ex.employee_id,
            map.employee_name !== undefined ? map.employee_name : ex.employee_name,
            map.hourly_rate !== undefined ? map.hourly_rate : ex.hourly_rate,
            map.monthly_hours !== undefined ? map.monthly_hours : ex.monthly_hours,
            map.grace_minutes !== undefined ? map.grace_minutes : ex.grace_minutes,
            map.overtime_normal_multiplier !== undefined ? map.overtime_normal_multiplier : ex.overtime_normal_multiplier,
            map.overtime_holiday_multiplier !== undefined ? map.overtime_holiday_multiplier : ex.overtime_holiday_multiplier,
            map.is_active !== undefined ? map.is_active : ex.is_active,
            map.work_start_hour !== undefined ? map.work_start_hour : (ex.work_start_hour || '09:00'),
            map.work_hours_per_day !== undefined ? map.work_hours_per_day : (ex.work_hours_per_day || 8),
            now,
            id,
          ]
        )
      }
    }
    return { success: true }
  }

  async deleteEmployeeAccountProfile(id) {
    if (!id) return { success: false, error: 'معرف الموظف غير صالح' }
    if (this.isOnline && this.pool) {
      await this._pgQuery('DELETE FROM employee_attendance_logs WHERE employee_profile_id = $1', [id])
      await this._pgQuery('DELETE FROM employee_compensations WHERE employee_profile_id = $1', [id])
      await this._pgQuery('DELETE FROM employee_payroll_lines WHERE employee_profile_id = $1', [id])
      await this._pgQuery('DELETE FROM employee_accounts_profiles WHERE id = $1', [id])
    }
    if (this.sqlite) {
      this._sqlRun('DELETE FROM employee_attendance_logs WHERE employee_profile_id = ?', [id])
      this._sqlRun('DELETE FROM employee_compensations WHERE employee_profile_id = ?', [id])
      this._sqlRun('DELETE FROM employee_payroll_lines WHERE employee_profile_id = ?', [id])
      this._sqlRun('DELETE FROM employee_accounts_profiles WHERE id = ?', [id])
    }
    return { success: true }
  }

  _computeAttendanceMetrics(profile, workDate, checkIn, checkOut, holidays, weeklyOff) {
    const inMin = this._parseHhmmToMinutes(checkIn)
    const outMin = this._parseHhmmToMinutes(checkOut)
    const startMin = this._parseHhmmToMinutes(profile?.work_start_hour || '09:00') || (9 * 60)
    const workDayMinutes = Math.round((parseFloat(profile?.work_hours_per_day) || 8) * 60)
    const grace = parseInt(profile?.grace_minutes || 15, 10)
    if (inMin !== null && outMin === null) {
      const late = Math.max(0, inMin - startMin - grace)
      return { worked_minutes: 0, late_minutes: late, overtime_minutes_normal: 0, overtime_minutes_holiday: 0, absent_days: 0 }
    }
    if (inMin === null || outMin === null || outMin <= inMin) {
      return { worked_minutes: 0, late_minutes: 0, overtime_minutes_normal: 0, overtime_minutes_holiday: 0, absent_days: 1 }
    }
    const worked = Math.max(0, outMin - inMin)
    const late = Math.max(0, inMin - startMin - grace)
    const overtime = Math.max(0, worked - workDayMinutes)
    const weekday = Number.isNaN(new Date(workDate).getDay()) ? null : new Date(workDate).getDay()
    const normalizedWeekday = weekday === 0 ? 6 : weekday - 1
    const isHoliday = holidays.has(workDate) || weeklyOff.has(normalizedWeekday)
    const halfDayThreshold = Math.round(workDayMinutes / 2)
    return {
      worked_minutes: worked,
      late_minutes: late,
      overtime_minutes_normal: isHoliday ? 0 : overtime,
      overtime_minutes_holiday: isHoliday ? overtime : 0,
      absent_days: worked === 0 ? 1 : (worked < halfDayThreshold ? 0.5 : 0),
    }
  }

  async getEmployeeAttendanceLogs(search = '', branchFilter) {
    if (this.isOnline && this.pool) {
      const conditions = []
      const params = []
      if (search && search.trim()) {
        conditions.push('(employee_name ILIKE $1 OR employee_id ILIKE $1 OR work_date ILIKE $1)')
        params.push(`%${search.trim()}%`)
      }
      this._addBranchFilter(conditions, params, branchFilter, true)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const { rows } = await this._pgQuery('SELECT * FROM employee_attendance_logs' + where + ' ORDER BY work_date DESC, updated_at DESC NULLS LAST', params)
      return rows.map((r) => ({ ...r, absent_days: parseFloat(r.absent_days || 0) }))
    }
    if (this.sqlite) {
      const conditions = []
      const params = []
      if (search && search.trim()) {
        const p = `%${search.trim()}%`
        conditions.push('(employee_name LIKE ? OR employee_id LIKE ? OR work_date LIKE ?)')
        params.push(p, p, p)
      }
      this._addBranchFilter(conditions, params, branchFilter, false)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      return this._sqlAll('SELECT * FROM employee_attendance_logs' + where + ' ORDER BY work_date DESC, updated_at DESC', params).map((r) => ({ ...r, absent_days: parseFloat(r.absent_days || 0) }))
    }
    return []
  }

  async createEmployeeAttendanceLog(data) {
    const id = data.id || uuidv4()
    const now = new Date().toISOString()
    const inMin = this._parseHhmmToMinutes(data.check_in_time || '')
    const outMin = this._parseHhmmToMinutes(data.check_out_time || '')
    if (outMin !== null && inMin === null) return { success: false, error: 'لا يمكن إدخال وقت الانصراف بدون وقت حضور' }
    if (inMin !== null && outMin !== null && outMin <= inMin) return { success: false, error: 'وقت الانصراف يجب أن يكون بعد وقت الحضور' }
    const duplicates = await this.getEmployeeAttendanceLogs('')
    const duplicate = duplicates.find((d) => d.work_date === (data.work_date || '') && ((data.employee_profile_id && d.employee_profile_id === data.employee_profile_id) || (!data.employee_profile_id && data.employee_id && d.employee_id === data.employee_id)))
    if (duplicate) return { success: false, error: 'يوجد سجل حضور بنفس التاريخ لهذا الموظف بالفعل' }
    const profiles = await this.getEmployeeAccountProfiles('')
    const profile = profiles.find((p) => p.id === data.employee_profile_id) || { grace_minutes: 15 }
    const holidays = await this.getEmployeeHolidays()
    const holidayDates = new Set(holidays.filter((h) => !h.is_weekly_off).map((h) => h.holiday_date))
    const weeklyOff = new Set(holidays.filter((h) => h.is_weekly_off).map((h) => parseInt(h.weekday, 10)).filter((n) => !Number.isNaN(n)))
    const m = this._computeAttendanceMetrics(profile, data.work_date || '', data.check_in_time || '', data.check_out_time || '', holidayDates, weeklyOff)

    const row = {
      employee_profile_id: data.employee_profile_id || '',
      employee_id: data.employee_id || '',
      employee_name: data.employee_name || '',
      work_date: data.work_date || '',
      check_in_time: data.check_in_time || '',
      check_out_time: data.check_out_time || '',
      notes: data.notes || '',
      ...m,
    }
    if (this.isOnline && this.pool) {
      await this._pgQuery(
        `INSERT INTO employee_attendance_logs (id,employee_profile_id,employee_id,employee_name,work_date,check_in_time,check_out_time,worked_minutes,late_minutes,overtime_minutes_normal,overtime_minutes_holiday,absent_days,notes,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14)`,
        [id, row.employee_profile_id, row.employee_id, row.employee_name, row.work_date, row.check_in_time, row.check_out_time, row.worked_minutes, row.late_minutes, row.overtime_minutes_normal, row.overtime_minutes_holiday, row.absent_days, row.notes, now]
      )
      if (this.sqlite) {
        this._sqlRun(`INSERT OR REPLACE INTO employee_attendance_logs (id,employee_profile_id,employee_id,employee_name,work_date,check_in_time,check_out_time,worked_minutes,late_minutes,overtime_minutes_normal,overtime_minutes_holiday,absent_days,notes,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [id, row.employee_profile_id, row.employee_id, row.employee_name, row.work_date, row.check_in_time, row.check_out_time, row.worked_minutes, row.late_minutes, row.overtime_minutes_normal, row.overtime_minutes_holiday, row.absent_days, row.notes, now, now])
      }
    } else if (this.sqlite) {
      this._sqlRun(`INSERT OR REPLACE INTO employee_attendance_logs (id,employee_profile_id,employee_id,employee_name,work_date,check_in_time,check_out_time,worked_minutes,late_minutes,overtime_minutes_normal,overtime_minutes_holiday,absent_days,notes,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [id, row.employee_profile_id, row.employee_id, row.employee_name, row.work_date, row.check_in_time, row.check_out_time, row.worked_minutes, row.late_minutes, row.overtime_minutes_normal, row.overtime_minutes_holiday, row.absent_days, row.notes, now, now])
    }
    return { success: true, id }
  }

  async updateEmployeeAttendanceLog(id, data) {
    const now = new Date().toISOString()
    let existing = null
    if (this.isOnline && this.pool) {
      const { rows } = await this._pgQuery('SELECT * FROM employee_attendance_logs WHERE id = $1', [id])
      existing = rows[0] || null
    } else if (this.sqlite) {
      existing = this._sqlGet('SELECT * FROM employee_attendance_logs WHERE id = ?', [id])
    }
    if (!existing) return { success: true }

    const merged = { ...existing, ...data }
    const inMin = this._parseHhmmToMinutes(merged.check_in_time || '')
    const outMin = this._parseHhmmToMinutes(merged.check_out_time || '')
    if (outMin !== null && inMin === null) return { success: false, error: 'لا يمكن إدخال وقت الانصراف بدون وقت حضور' }
    if (inMin !== null && outMin !== null && outMin <= inMin) return { success: false, error: 'وقت الانصراف يجب أن يكون بعد وقت الحضور' }
    const profiles = await this.getEmployeeAccountProfiles('')
    const profile = profiles.find((p) => p.id === merged.employee_profile_id) || { grace_minutes: 15 }
    const holidays = await this.getEmployeeHolidays()
    const holidayDates = new Set(holidays.filter((h) => !h.is_weekly_off).map((h) => h.holiday_date))
    const weeklyOff = new Set(holidays.filter((h) => h.is_weekly_off).map((h) => parseInt(h.weekday, 10)).filter((n) => !Number.isNaN(n)))
    const m = this._computeAttendanceMetrics(profile, merged.work_date || '', merged.check_in_time || '', merged.check_out_time || '', holidayDates, weeklyOff)

    if (this.isOnline && this.pool) {
      await this._pgQuery(
        `UPDATE employee_attendance_logs SET employee_profile_id=$1,employee_id=$2,employee_name=$3,work_date=$4,check_in_time=$5,check_out_time=$6,worked_minutes=$7,late_minutes=$8,overtime_minutes_normal=$9,overtime_minutes_holiday=$10,absent_days=$11,notes=$12,updated_at=$13 WHERE id=$14`,
        [merged.employee_profile_id || '', merged.employee_id || '', merged.employee_name || '', merged.work_date || '', merged.check_in_time || '', merged.check_out_time || '', m.worked_minutes, m.late_minutes, m.overtime_minutes_normal, m.overtime_minutes_holiday, m.absent_days, merged.notes || '', now, id]
      )
    }
    if (this.sqlite) {
      this._sqlRun(
        `UPDATE employee_attendance_logs SET employee_profile_id=?,employee_id=?,employee_name=?,work_date=?,check_in_time=?,check_out_time=?,worked_minutes=?,late_minutes=?,overtime_minutes_normal=?,overtime_minutes_holiday=?,absent_days=?,notes=?,updated_at=? WHERE id=?`,
        [merged.employee_profile_id || '', merged.employee_id || '', merged.employee_name || '', merged.work_date || '', merged.check_in_time || '', merged.check_out_time || '', m.worked_minutes, m.late_minutes, m.overtime_minutes_normal, m.overtime_minutes_holiday, m.absent_days, merged.notes || '', now, id]
      )
    }
    return { success: true }
  }

  async getEmployeeCompensations(search = '', branchFilter) {
    if (this.isOnline && this.pool) {
      const conditions = []
      const params = []
      if (search && search.trim()) {
        conditions.push('(employee_name ILIKE $1 OR employee_id ILIKE $1 OR comp_type ILIKE $1)')
        params.push(`%${search.trim()}%`)
      }
      this._addBranchFilter(conditions, params, branchFilter, true)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const { rows } = await this._pgQuery('SELECT * FROM employee_compensations' + where + ' ORDER BY comp_date DESC, updated_at DESC NULLS LAST', params)
      return rows.map((r) => ({ ...r, amount: parseFloat(r.amount || 0) }))
    }
    if (this.sqlite) {
      const conditions = []
      const params = []
      if (search && search.trim()) {
        const p = `%${search.trim()}%`
        conditions.push('(employee_name LIKE ? OR employee_id LIKE ? OR comp_type LIKE ?)')
        params.push(p, p, p)
      }
      this._addBranchFilter(conditions, params, branchFilter, false)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      return this._sqlAll('SELECT * FROM employee_compensations' + where + ' ORDER BY comp_date DESC, updated_at DESC', params).map((r) => ({ ...r, amount: parseFloat(r.amount || 0) }))
    }
    return []
  }

  async createEmployeeCompensation(data) {
    const id = data.id || uuidv4()
    const now = new Date().toISOString()
    const row = [
      id, data.employee_profile_id || '', data.employee_id || '', data.employee_name || '',
      data.comp_date || '', data.comp_type || '', parseFloat(data.amount || 0), data.notes || '', now, now,
    ]
    if (this.isOnline && this.pool) {
      await this._pgQuery(
        `INSERT INTO employee_compensations (id,employee_profile_id,employee_id,employee_name,comp_date,comp_type,amount,notes,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        row
      )
      if (this.sqlite) this._sqlRun(`INSERT OR REPLACE INTO employee_compensations (id,employee_profile_id,employee_id,employee_name,comp_date,comp_type,amount,notes,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)`, row)
    } else if (this.sqlite) {
      this._sqlRun(`INSERT OR REPLACE INTO employee_compensations (id,employee_profile_id,employee_id,employee_name,comp_date,comp_type,amount,notes,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)`, row)
    }
    return { success: true, id }
  }

  async updateEmployeeCompensation(id, data) {
    const now = new Date().toISOString()
    let ex = null
    if (this.isOnline && this.pool) {
      const { rows } = await this._pgQuery('SELECT * FROM employee_compensations WHERE id = $1', [id]); ex = rows[0] || null
    } else if (this.sqlite) ex = this._sqlGet('SELECT * FROM employee_compensations WHERE id = ?', [id])
    if (!ex) return { success: true }
    const merged = { ...ex, ...data }
    if (this.isOnline && this.pool) {
      await this._pgQuery(
        `UPDATE employee_compensations SET employee_profile_id=$1,employee_id=$2,employee_name=$3,comp_date=$4,comp_type=$5,amount=$6,notes=$7,updated_at=$8 WHERE id=$9`,
        [merged.employee_profile_id || '', merged.employee_id || '', merged.employee_name || '', merged.comp_date || '', merged.comp_type || '', parseFloat(merged.amount || 0), merged.notes || '', now, id]
      )
    }
    if (this.sqlite) {
      this._sqlRun(`UPDATE employee_compensations SET employee_profile_id=?,employee_id=?,employee_name=?,comp_date=?,comp_type=?,amount=?,notes=?,updated_at=? WHERE id=?`,
        [merged.employee_profile_id || '', merged.employee_id || '', merged.employee_name || '', merged.comp_date || '', merged.comp_type || '', parseFloat(merged.amount || 0), merged.notes || '', now, id])
    }
    return { success: true }
  }

  async deleteEmployeeCompensation(id) {
    if (!id) return { success: false, error: 'معرف الحركة غير صالح' }
    if (this.isOnline && this.pool) await this._pgQuery('DELETE FROM employee_compensations WHERE id = $1', [id])
    if (this.sqlite) this._sqlRun('DELETE FROM employee_compensations WHERE id = ?', [id])
    return { success: true }
  }

  async getEmployeeHolidays() {
    if (this.isOnline && this.pool) {
      const { rows } = await this._pgQuery('SELECT * FROM employee_holidays ORDER BY holiday_date DESC NULLS LAST, updated_at DESC NULLS LAST', [])
      return rows.map((r) => ({ ...r, is_weekly_off: !!r.is_weekly_off }))
    }
    if (this.sqlite) {
      return this._sqlAll('SELECT * FROM employee_holidays ORDER BY holiday_date DESC, updated_at DESC').map((r) => ({ ...r, is_weekly_off: !!r.is_weekly_off }))
    }
    return []
  }

  async createEmployeeHoliday(data) {
    const id = data.id || uuidv4()
    const now = new Date().toISOString()
    const row = [id, data.holiday_date || '', data.name || '', data.is_weekly_off ? 1 : 0, data.weekday !== undefined ? data.weekday : null, now, now]
    if (this.isOnline && this.pool) {
      await this._pgQuery(`INSERT INTO employee_holidays (id,holiday_date,name,is_weekly_off,weekday,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [id, data.holiday_date || '', data.name || '', !!data.is_weekly_off, data.weekday !== undefined ? data.weekday : null, now, now])
      if (this.sqlite) this._sqlRun(`INSERT OR REPLACE INTO employee_holidays (id,holiday_date,name,is_weekly_off,weekday,created_at,updated_at) VALUES (?,?,?,?,?,?,?)`, row)
    } else if (this.sqlite) {
      this._sqlRun(`INSERT OR REPLACE INTO employee_holidays (id,holiday_date,name,is_weekly_off,weekday,created_at,updated_at) VALUES (?,?,?,?,?,?,?)`, row)
    }
    return { success: true, id }
  }

  async updateEmployeeHoliday(id, data) {
    const now = new Date().toISOString()
    let ex = null
    if (this.isOnline && this.pool) {
      const { rows } = await this._pgQuery('SELECT * FROM employee_holidays WHERE id = $1', [id]); ex = rows[0] || null
    } else if (this.sqlite) ex = this._sqlGet('SELECT * FROM employee_holidays WHERE id = ?', [id])
    if (!ex) return { success: true }
    const merged = { ...ex, ...data }
    if (this.isOnline && this.pool) {
      await this._pgQuery(`UPDATE employee_holidays SET holiday_date=$1,name=$2,is_weekly_off=$3,weekday=$4,updated_at=$5 WHERE id=$6`, [merged.holiday_date || '', merged.name || '', !!merged.is_weekly_off, merged.weekday !== undefined ? merged.weekday : null, now, id])
    }
    if (this.sqlite) {
      this._sqlRun(`UPDATE employee_holidays SET holiday_date=?,name=?,is_weekly_off=?,weekday=?,updated_at=? WHERE id=?`, [merged.holiday_date || '', merged.name || '', merged.is_weekly_off ? 1 : 0, merged.weekday !== undefined ? merged.weekday : null, now, id])
    }
    return { success: true }
  }

  async deleteEmployeeHoliday(id) {
    if (!id) return { success: false, error: 'معرف الإجازة غير صالح' }
    if (this.isOnline && this.pool) await this._pgQuery('DELETE FROM employee_holidays WHERE id = $1', [id])
    if (this.sqlite) this._sqlRun('DELETE FROM employee_holidays WHERE id = ?', [id])
    return { success: true }
  }

  async getEmployeePayrollCycles() {
    if (this.isOnline && this.pool) {
      const { rows } = await this._pgQuery('SELECT * FROM employee_payroll_cycles ORDER BY cycle_month DESC, updated_at DESC NULLS LAST')
      return rows.map((r) => ({ ...r, is_finalized: !!r.is_finalized, total_net: parseFloat(r.total_net || 0) }))
    }
    if (this.sqlite) {
      return this._sqlAll('SELECT * FROM employee_payroll_cycles ORDER BY cycle_month DESC, updated_at DESC').map((r) => ({ ...r, is_finalized: !!r.is_finalized, total_net: parseFloat(r.total_net || 0) }))
    }
    return []
  }

  async getEmployeePayrollCycleLines(cycleId) {
    if (this.isOnline && this.pool) {
      const { rows } = await this._pgQuery('SELECT * FROM employee_payroll_lines WHERE payroll_cycle_id = $1 ORDER BY employee_name', [cycleId])
      return rows.map((r) => ({ ...r, summary: this._parseJsonColumn(r, ['summary_json']).summary_json }))
    }
    if (this.sqlite) {
      return this._sqlAll('SELECT * FROM employee_payroll_lines WHERE payroll_cycle_id = ? ORDER BY employee_name', [cycleId]).map((r) => ({ ...r, summary: this._parseJsonColumn(r, ['summary_json']).summary_json }))
    }
    return []
  }

  async computeEmployeePayroll(payload = {}) {
    const { periodStart, periodEnd, cycleMonth } = this._deriveDateRange(payload.cycle_month, payload.period_start, payload.period_end)
    const now = new Date().toISOString()

    let cycle = null
    if (this.isOnline && this.pool) {
      const { rows } = await this._pgQuery('SELECT * FROM employee_payroll_cycles WHERE cycle_month = $1 LIMIT 1', [cycleMonth]); cycle = rows[0] || null
    } else if (this.sqlite) cycle = this._sqlGet('SELECT * FROM employee_payroll_cycles WHERE cycle_month = ? LIMIT 1', [cycleMonth])
    if (cycle && cycle.is_finalized) return { success: false, error: 'تم تثبيت الدورة ولا يمكن إعادة الحساب' }

    const cycleId = cycle?.id || uuidv4()
    if (this.isOnline && this.pool) {
      if (!cycle) {
        await this._pgQuery(`INSERT INTO employee_payroll_cycles (id,cycle_month,period_start,period_end,is_finalized,total_net,computed_at,created_at,updated_at) VALUES ($1,$2,$3,$4,false,0,$5,$5,$5)`, [cycleId, cycleMonth, periodStart, periodEnd, now])
      } else {
        await this._pgQuery('DELETE FROM employee_payroll_lines WHERE payroll_cycle_id = $1', [cycleId])
        await this._pgQuery(`UPDATE employee_payroll_cycles SET period_start=$1,period_end=$2,computed_at=$3,updated_at=$3 WHERE id=$4`, [periodStart, periodEnd, now, cycleId])
      }
    }
    if (this.sqlite) {
      if (!cycle) {
        this._sqlRun(`INSERT OR REPLACE INTO employee_payroll_cycles (id,cycle_month,period_start,period_end,is_finalized,total_net,computed_at,created_at,updated_at) VALUES (?,?,?,?,0,0,?,?,?)`, [cycleId, cycleMonth, periodStart, periodEnd, now, now, now])
      } else {
        this._sqlRun('DELETE FROM employee_payroll_lines WHERE payroll_cycle_id = ?', [cycleId])
        this._sqlRun(`UPDATE employee_payroll_cycles SET period_start=?,period_end=?,computed_at=?,updated_at=? WHERE id=?`, [periodStart, periodEnd, now, now, cycleId])
      }
    }

    const profiles = (await this.getEmployeeAccountProfiles('')).filter((p) => !!p.is_active)
    const attendance = await this.getEmployeeAttendanceLogs('')
    const compensations = await this.getEmployeeCompensations('')
    const holidays = await this.getEmployeeHolidays()
    const holidayDatesSet = new Set(holidays.filter((h) => !h.is_weekly_off).map((h) => h.holiday_date))
    const weeklyOffDays = new Set(holidays.filter((h) => h.is_weekly_off && h.weekday != null).map((h) => h.weekday))

    const countWorkDays = (startStr, endStr) => {
      let count = 0
      const d = new Date(startStr + 'T00:00:00')
      const end = new Date(endStr + 'T00:00:00')
      while (d <= end) {
        const iso = d.toISOString().slice(0, 10)
        const wd = d.getDay() === 0 ? 6 : d.getDay() - 1
        if (!holidayDatesSet.has(iso) && !weeklyOffDays.has(wd)) count++
        d.setDate(d.getDate() + 1)
      }
      return count
    }
    const totalWorkDays = countWorkDays(periodStart, periodEnd)

    const pDate = new Date(periodStart + 'T00:00:00')
    const monthFirst = new Date(pDate.getFullYear(), pDate.getMonth(), 1)
    const monthLast = new Date(pDate.getFullYear(), pDate.getMonth() + 1, 0)
    const fullMonthWorkDays = countWorkDays(monthFirst.toISOString().slice(0, 10), monthLast.toISOString().slice(0, 10))
    const effectiveFullMonth = fullMonthWorkDays > 0 ? fullMonthWorkDays : (totalWorkDays || 1)
    const proration = totalWorkDays / effectiveFullMonth

    let totalNet = 0

    for (const p of profiles) {
      const hourly = parseFloat(p.hourly_rate || 0)
      const monthlyHours = parseInt(p.monthly_hours || 176, 10)
      const normalMult = parseFloat(p.overtime_normal_multiplier || 1.25)
      const holidayMult = parseFloat(p.overtime_holiday_multiplier || 1.5)
      const dayRate = hourly * 8

      const aRows = attendance.filter((a) => a.employee_profile_id === p.id && a.work_date >= periodStart && a.work_date <= periodEnd)
      const lateMinutes = aRows.reduce((s, a) => s + parseInt(a.late_minutes || 0, 10), 0)
      const overNormalMins = aRows.reduce((s, a) => s + parseInt(a.overtime_minutes_normal || 0, 10), 0)
      const overHolidayMins = aRows.reduce((s, a) => s + parseInt(a.overtime_minutes_holiday || 0, 10), 0)
      const partialAbsent = aRows.reduce((s, a) => s + parseFloat(a.absent_days || 0), 0)
      const attendedDates = new Set(aRows.filter((a) => a.check_in_time).map((a) => a.work_date))
      const unrecordedAbsent = Math.max(0, totalWorkDays - attendedDates.size)
      const absentDays = partialAbsent + unrecordedAbsent

      const cRows = compensations.filter((c) => c.employee_profile_id === p.id && c.comp_date >= periodStart && c.comp_date <= periodEnd)
      const additions = cRows.filter((c) => ['bonus', 'addition'].includes(c.comp_type)).reduce((s, c) => s + parseFloat(c.amount || 0), 0)
      const deductions = cRows.filter((c) => c.comp_type === 'deduction').reduce((s, c) => s + parseFloat(c.amount || 0), 0)
      const advances = cRows.filter((c) => c.comp_type === 'advance').reduce((s, c) => s + parseFloat(c.amount || 0), 0)

      const fullBase = hourly * monthlyHours
      const baseSalary = Math.round(fullBase * proration * 100) / 100
      const overtimeNormal = (overNormalMins / 60) * hourly * normalMult
      const overtimeHoliday = (overHolidayMins / 60) * hourly * holidayMult
      const lateDeduction = (lateMinutes / 60) * hourly
      const absenceDeduction = absentDays * dayRate
      const netSalary = baseSalary + overtimeNormal + overtimeHoliday + additions - (lateDeduction + absenceDeduction + deductions + advances)
      totalNet += netSalary

      const workedDays = attendedDates.size
      const lineId = uuidv4()
      const summary = JSON.stringify({ period_start: periodStart, period_end: periodEnd, full_month_work_days: effectiveFullMonth, total_work_days: totalWorkDays, proration: Math.round(proration * 10000) / 10000, worked_days: workedDays, late_minutes: lateMinutes, overtime_minutes_normal: overNormalMins, overtime_minutes_holiday: overHolidayMins, absent_days: absentDays, unrecorded_absent: unrecordedAbsent, partial_absent: partialAbsent })
      if (this.isOnline && this.pool) {
        await this._pgQuery(`INSERT INTO employee_payroll_lines (id,payroll_cycle_id,employee_profile_id,employee_id,employee_name,base_salary,overtime_normal,overtime_holiday,late_deduction,absence_deduction,manual_additions,manual_deductions,advances,net_salary,summary_json,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$16)`,
          [lineId, cycleId, p.id, p.employee_id || '', p.employee_name || '', baseSalary, overtimeNormal, overtimeHoliday, lateDeduction, absenceDeduction, additions, deductions, advances, netSalary, summary, now]
        )
      }
      if (this.sqlite) {
        this._sqlRun(`INSERT OR REPLACE INTO employee_payroll_lines (id,payroll_cycle_id,employee_profile_id,employee_id,employee_name,base_salary,overtime_normal,overtime_holiday,late_deduction,absence_deduction,manual_additions,manual_deductions,advances,net_salary,summary_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [lineId, cycleId, p.id, p.employee_id || '', p.employee_name || '', baseSalary, overtimeNormal, overtimeHoliday, lateDeduction, absenceDeduction, additions, deductions, advances, netSalary, summary, now, now]
        )
      }
    }

    if (this.isOnline && this.pool) {
      await this._pgQuery(`UPDATE employee_payroll_cycles SET total_net=$1,computed_at=$2,updated_at=$2 WHERE id=$3`, [totalNet, now, cycleId])
    }
    if (this.sqlite) {
      this._sqlRun(`UPDATE employee_payroll_cycles SET total_net=?,computed_at=?,updated_at=? WHERE id=?`, [totalNet, now, now, cycleId])
    }

    const cycles = await this.getEmployeePayrollCycles()
    const currentCycle = cycles.find((c) => c.id === cycleId) || null
    const lines = await this.getEmployeePayrollCycleLines(cycleId)
    return { success: true, cycle: currentCycle, lines }
  }

  async finalizeEmployeePayrollCycle(cycleId) {
    const now = new Date().toISOString()
    if (this.isOnline && this.pool) await this._pgQuery(`UPDATE employee_payroll_cycles SET is_finalized=true,updated_at=$1 WHERE id=$2`, [now, cycleId])
    if (this.sqlite) this._sqlRun(`UPDATE employee_payroll_cycles SET is_finalized=1,updated_at=? WHERE id=?`, [now, cycleId])
    return { success: true }
  }

  async reopenEmployeePayrollCycle(cycleId) {
    const now = new Date().toISOString()
    if (this.isOnline && this.pool) await this._pgQuery(`UPDATE employee_payroll_cycles SET is_finalized=false,updated_at=$1 WHERE id=$2`, [now, cycleId])
    if (this.sqlite) this._sqlRun(`UPDATE employee_payroll_cycles SET is_finalized=0,updated_at=? WHERE id=?`, [now, cycleId])
    return { success: true }
  }

  async getTreasurySummary(branchFilter) {
    // Always use SQLite for treasury (offline-first, synced with backend via API)
    if (this.sqlite) {
      const conditions = []
      const params = []
      this._addBranchFilter(conditions, params, branchFilter, false)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const row = this._sqlGet(
        `SELECT
           IFNULL(SUM(CASE WHEN transaction_type='deposit' THEN amount ELSE 0 END),0) AS total_deposits,
           IFNULL(SUM(CASE WHEN transaction_type='expense' THEN amount ELSE 0 END),0) AS total_expenses,
           IFNULL(SUM(CASE
             WHEN transaction_type='deposit' AND COALESCE(payment_method,'cash')='cash' THEN amount
             WHEN transaction_type='expense' AND COALESCE(payment_method,'cash')='cash' THEN -amount
             WHEN transaction_type='transfer' AND payment_method='cash_to_bank' THEN -amount
             WHEN transaction_type='transfer' AND payment_method='bank_to_cash' THEN amount
             ELSE 0 END),0) AS total_cash,
           IFNULL(SUM(CASE
             WHEN transaction_type='deposit' AND payment_method='bank' THEN amount
             WHEN transaction_type='expense' AND payment_method='bank' THEN -amount
             WHEN transaction_type='transfer' AND payment_method='cash_to_bank' THEN amount
             WHEN transaction_type='transfer' AND payment_method='bank_to_cash' THEN -amount
             ELSE 0 END),0) AS total_bank,
           COUNT(*) AS transactions_count
         FROM treasury_transactions${where}`,
        params
      ) || { total_deposits: 0, total_expenses: 0, total_cash: 0, total_bank: 0, transactions_count: 0 }
      const deposits = Math.round(parseFloat(row.total_deposits || 0) * 100) / 100
      const expenses = Math.round(parseFloat(row.total_expenses || 0) * 100) / 100
      const totalCash = Math.round(parseFloat(row.total_cash || 0) * 100) / 100
      const totalBank = Math.round(parseFloat(row.total_bank || 0) * 100) / 100
      return { current_balance: Math.round((deposits - expenses) * 100) / 100, total_deposits: deposits, total_expenses: expenses, total_cash: totalCash, total_bank: totalBank, transactions_count: parseInt(row.transactions_count || 0, 10) }
    }
    return { current_balance: 0, total_deposits: 0, total_expenses: 0, total_cash: 0, total_bank: 0, transactions_count: 0 }
  }

  async getTreasuryTransactions(search = '', branchFilter) {
    // Always use SQLite for treasury (offline-first, synced with backend via API)
    if (this.sqlite) {
      const conditions = []
      const params = []
      if (search && search.trim()) {
        const p = `%${search.trim()}%`
        conditions.push('(transaction_type LIKE ? OR section LIKE ? OR category LIKE ? OR notes LIKE ? OR created_by_username LIKE ? OR transaction_date LIKE ? OR CAST(amount AS TEXT) LIKE ?)')
        params.push(p, p, p, p, p, p, p)
      }
      this._addBranchFilter(conditions, params, branchFilter, false)
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
      const q = `SELECT * FROM treasury_transactions${where} ORDER BY transaction_date DESC, updated_at DESC`
      return this._sqlAll(q, params).map((r) => ({ ...r, amount: Math.round(parseFloat(r.amount || 0) * 100) / 100, balance_after: Math.round(parseFloat(r.balance_after || 0) * 100) / 100 }))
    }
    return []
  }

  /**
   * الواجهة ترسل transfer:cash->bank / transfer:bank->cash؛ التخزين والتلخيص يعتمدان cash_to_bank / bank_to_cash.
   */
  _normalizeTreasuryTransferPaymentMethod(raw) {
    const s = String(raw || '').trim().toLowerCase()
    if (s === 'cash_to_bank' || s === 'bank_to_cash') return s
    if (s.startsWith('transfer:')) {
      const rest = s.slice('transfer:'.length)
      const i = rest.indexOf('->')
      if (i > 0) {
        const fr = rest.slice(0, i).trim()
        const to = rest.slice(i + 2).trim()
        if (fr === 'cash' && to === 'bank') return 'cash_to_bank'
        if (fr === 'bank' && to === 'cash') return 'bank_to_cash'
      }
    }
    return null
  }

  async createTreasuryTransaction(data) {
    const txType = (data.transaction_type || '').trim()
    const amount = Math.round(parseFloat(data.amount || 0) * 100) / 100
    if (!['deposit', 'expense', 'transfer'].includes(txType)) return { success: false, error: 'نوع الحركة غير صحيح' }
    if (!(amount > 0)) return { success: false, error: 'المبلغ يجب أن يكون أكبر من صفر' }

    const branchFilter = data.branch ?? data.branchFilter ?? null
    const [treasurySummary, financeSummary] = await Promise.all([
      this.getTreasurySummary(branchFilter),
      this.getFinanceSummary(branchFilter),
    ])
    const treasuryBalance = Math.round(parseFloat(treasurySummary.current_balance || 0) * 100) / 100
    const totalCash = Math.round(parseFloat(treasurySummary.total_cash || 0) * 100) / 100
    const totalBank = Math.round(parseFloat(treasurySummary.total_bank || 0) * 100) / 100
    const clientMoney = Math.round(parseFloat(financeSummary.total_client_money_remaining_with_us || 0) * 100) / 100
    const availableBalance = Math.round((treasuryBalance + clientMoney) * 100) / 100
    if (txType === 'expense' && amount > availableBalance) return { success: false, error: 'الرصيد الحالي في الخزنة لا يكفي لتنفيذ المصروف' }
    const pmRaw = ((data.payment_method || 'cash') + '').trim().toLowerCase()
    let transferPm = null
    if (txType === 'transfer') {
      transferPm = this._normalizeTreasuryTransferPaymentMethod(pmRaw)
      if (!transferPm) return { success: false, error: 'حدد اتجاه النقل: من كاش إلى بنك أو العكس' }
      if (transferPm === 'cash_to_bank' && amount > totalCash) return { success: false, error: 'رصيد الكاش لا يكفي للنقل' }
      if (transferPm === 'bank_to_cash' && amount > totalBank) return { success: false, error: 'رصيد الحساب البنكي لا يكفي للنقل' }
    }

    const current = treasuryBalance

    const id = data.id || uuidv4()
    const now = new Date().toISOString()
    const txDate = data.transaction_date || now.slice(0, 10)
    const category = data.category || (txType === 'transfer' ? (transferPm === 'cash_to_bank' ? 'نقل من كاش لحساب بنكي' : 'نقل من حساب بنكي لكاش') : '')
    const section = (data.section || '').toString().trim()
    const notes = data.notes || ''
    const paymentMethod = pmRaw
    const pmFinal = txType === 'transfer' ? transferPm : (['cash', 'bank'].includes(paymentMethod) ? paymentMethod : 'cash')
    const balanceAfter = txType === 'transfer' ? current : Math.round((txType === 'deposit' ? current + amount : current - amount) * 100) / 100
    const branch = data.branch ?? null
    const createdByUserId = data.created_by_user_id ?? null
    const createdByUsername = data.created_by_username ?? null

    // Always save to SQLite (offline-first). Sync to backend via SyncEngine when online.
    if (this.sqlite) {
      this._sqlRun(
        `INSERT OR REPLACE INTO treasury_transactions (id,transaction_type,amount,section,category,notes,transaction_date,balance_after,payment_method,created_by_user_id,created_by_username,branch,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [id, txType, amount, section, category, notes, txDate, balanceAfter, pmFinal, createdByUserId, createdByUsername, branch, now, now]
      )
      this._addToSyncQueue('treasury_transactions', 'create', id, {
        id, transaction_type: txType, amount, section, category, notes, transaction_date: txDate, balance_after: balanceAfter,
        payment_method: pmFinal, created_by_user_id: createdByUserId, created_by_username: createdByUsername, branch,
        created_at: now, updated_at: now,
      })
    }
    return { success: true, id }
  }

  getTreasuryPendingSync() {
    if (!this.sqlite) return []
    return this._sqlAll("SELECT * FROM sync_queue WHERE tbl='treasury_transactions' ORDER BY id")
  }

  getFinanceRequestPendingSync() {
    if (!this.sqlite) return []
    return this._sqlAll("SELECT * FROM sync_queue WHERE tbl='finance_request_index' ORDER BY id")
  }

  /** صفوف المزامنة الأساسية: customers, establishments, pharmacy_licenses, customer_payments (ترتيب الاعتماديات) */
  getSyncQueueCoreRows() {
    if (!this.sqlite) return []
    const order = "CASE tbl WHEN 'customers' THEN 1 WHEN 'establishments' THEN 2 WHEN 'pharmacy_licenses' THEN 3 WHEN 'customer_payments' THEN 4 ELSE 5 END, id"
    return this._sqlAll(`SELECT * FROM sync_queue WHERE tbl IN ('customers','customer_payments','establishments','pharmacy_licenses') ORDER BY ${order}`)
  }

  removeFromSyncQueue(queueRowId) {
    if (!this.sqlite) return
    this._sqlRun('DELETE FROM sync_queue WHERE id=?', [queueRowId])
  }

  upsertTreasuryFromBackend(records) {
    if (!this.sqlite || !Array.isArray(records)) return
    for (const r of records) {
      const id = r.id
      const txType = r.transaction_type || ''
      const amount = parseFloat(r.amount || 0)
      const section = (r.section || '').toString().trim()
      const category = r.category || ''
      const notes = r.notes || ''
      const txDate = r.transaction_date || ''
      const balanceAfter = parseFloat(r.balance_after || 0)
      const pm = (r.payment_method || 'cash').toString().toLowerCase()
      const pmVal = ['cash_to_bank', 'bank_to_cash'].includes(pm) ? pm : (pm === 'bank' ? 'bank' : 'cash')
      const branch = r.branch ?? null
      const createdByUserId = r.created_by_user_id ?? null
      const createdByUsername = r.created_by_username ?? null
      const createdAt = r.created_at ? (typeof r.created_at === 'string' ? r.created_at : new Date(r.created_at).toISOString()) : ''
      const updatedAt = r.updated_at ? (typeof r.updated_at === 'string' ? r.updated_at : new Date(r.updated_at).toISOString()) : ''
      this._sqlRun(
        `INSERT OR REPLACE INTO treasury_transactions (id,transaction_type,amount,section,category,notes,transaction_date,balance_after,payment_method,created_by_user_id,created_by_username,branch,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [id, txType, amount, section, category, notes, txDate, balanceAfter, pmVal, createdByUserId, createdByUsername, branch, createdAt, updatedAt]
      )
    }
    this._saveSqlite()
  }

  /** تطبيق بيانات العملاء من السيرفر على SQLite (بدون إضافة للـ sync_queue) */
  applyFromServerCustomers(items) {
    if (!this.sqlite || !Array.isArray(items)) return
    for (const r of items) {
      const id = r.id
      const now = (r.updated_at || r.created_at || new Date().toISOString()).toString().slice(0, 19).replace('T', ' ')
      this._sqlRun(
        `INSERT OR REPLACE INTO customers (id,client_name,national_id,phone,email,job,address,neighborhood,region,area1,area2,professional_license,general_syndicate_registration,branch_syndicate,branch_syndicate_registration,client_classification,graduation_year,appointment_position,manager_record_before,tasaheel_client,intrusion_committee,notes,total_amount,paid_amount,created_by_user_id,created_by_username,branch,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [id, r.client_name || null, r.national_id || null, r.phone || null, r.email || null, r.job || null, r.address || null, r.neighborhood || null, r.region || null, r.area1 || null, r.area2 || null, r.professional_license || null, r.general_syndicate_registration || null, r.branch_syndicate || null, r.branch_syndicate_registration || null, r.client_classification || null, r.graduation_year || null, r.appointment_position || null, r.manager_record_before ? 1 : 0, r.tasaheel_client ? 1 : 0, r.intrusion_committee ? 1 : 0, r.notes || null, parseFloat(r.total_amount || 0), parseFloat(r.paid_amount || 0), r.created_by_user_id || null, r.created_by_username || null, r.branch || null, now, now]
      )
    }
    this._saveSqlite()
  }

  /** تطبيق المنشآت من السيرفر */
  applyFromServerEstablishments(items) {
    if (!this.sqlite || !Array.isArray(items)) return
    for (const r of items) {
      const id = r.id
      const now = (r.updated_at || r.created_at || new Date().toISOString()).toString().slice(0, 19).replace('T', ' ')
      this._sqlRun(
        `INSERT OR REPLACE INTO establishments (id,establishment_name,address,location,establishment_type,establishment_status,status_date,license_date,license_number,neighborhood,property_owner,shop_possession,license_holder,establishment_manager,management_registration_date,notes,clients_count,tasaheel_client,created_by_user_id,created_by_username,branch,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [id, r.establishment_name || null, r.address || null, r.location || null, r.establishment_type || null, r.establishment_status || null, r.status_date || null, r.license_date || null, r.license_number || null, r.neighborhood || null, r.property_owner || null, r.shop_possession || null, r.license_holder || null, r.establishment_manager || null, r.management_registration_date || null, r.notes || null, parseInt(r.clients_count || 0), r.tasaheel_client ? 1 : 0, r.created_by_user_id || null, r.created_by_username || null, r.branch || null, now, now]
      )
    }
    this._saveSqlite()
  }

  /** تطبيق تراخيص الصيدليات من السيرفر */
  applyFromServerPharmacyLicenses(items) {
    if (!this.sqlite || !Array.isArray(items)) return
    for (const r of items) {
      const id = r.id
      const now = (r.updated_at || r.created_at || new Date().toISOString()).toString().slice(0, 19).replace('T', ' ')
      this._sqlRun(
        `INSERT OR REPLACE INTO pharmacy_licenses (id,establishment_id,license_type,client_name,client_address,client_national_id,client_mobile,client_email,client_job,client_role,service_value,service_expenses,net_amount,amount_paid,proposed_end_date,location_data,created_by_user_id,created_by_username,branch,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [id, r.establishment_id || null, r.license_type || null, r.client_name || null, r.client_address || null, r.client_national_id || null, r.client_mobile || null, r.client_email || null, r.client_job || null, r.client_role || null, parseFloat(r.service_value || 0), parseFloat(r.service_expenses || 0), parseFloat(r.net_amount || 0), parseFloat(r.amount_paid || 0), r.proposed_end_date || null, r.location_data || null, r.created_by_user_id || null, r.created_by_username || null, r.branch || null, now, now]
      )
    }
    this._saveSqlite()
  }

  /** تطبيق الطلبات المالية من السيرفر */
  applyFromServerFinanceRequests(items) {
    if (!this.sqlite || !Array.isArray(items)) return
    for (const r of items) {
      const id = r.id || `${r.module_key}:${r.request_id}`
      const now = new Date().toISOString().slice(0, 19).replace('T', ' ')
      this._sqlRun(
        `INSERT OR REPLACE INTO finance_request_index (id,module_key,request_id,title,customer_name,customer_phone,customer_national_id,customer_address,price,paid_amount,remaining_amount,status,created_by_user_id,created_by_username,branch,extra_payload,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [id, r.module_key || null, r.request_id || null, r.title || '', r.customer_name || null, r.customer_phone || null, r.customer_national_id || null, r.customer_address || null, parseFloat(r.price || 0), parseFloat(r.paid_amount || 0), parseFloat(r.remaining_amount || 0), r.status || 'unpaid', r.created_by_user_id || null, r.created_by_username || null, r.branch || null, r.extra_payload != null && r.extra_payload !== '' ? String(r.extra_payload) : null, now, now]
      )
    }
    this._saveSqlite()
  }

  async upsertFinanceRequest(data) {
    const moduleKey = (data.module_key || '').trim()
    const requestId = (data.request_id || '').trim()
    if (!moduleKey || !requestId) return { success: false, error: 'module_key and request_id are required' }
    const now = new Date().toISOString()
    const title = data.title || ''
    const customerName = data.customer_name || ''
    const customerPhone = data.customer_phone || ''
    const customerNationalId = data.customer_national_id || ''
    const customerAddress = data.customer_address || ''
    const price = Math.round(parseFloat(data.price || 0) * 100) / 100
    const paidAmount = Math.round(parseFloat(data.paid_amount || 0) * 100) / 100
    const remaining = Math.round(Math.max(price - paidAmount, 0) * 100) / 100
    const status = remaining <= 0 ? 'paid' : (paidAmount > 0 ? 'partial' : 'unpaid')
    const branch = data.branch ?? null
    const createdByUserId = data.created_by_user_id ?? null
    const createdByUsername = data.created_by_username ?? null
    const existing = this.sqlite ? this._sqlGet('SELECT * FROM finance_request_index WHERE module_key = ? AND request_id = ?', [moduleKey, requestId]) : null
    const id = existing?.id || data.id || uuidv4()
    const createdAt = existing?.created_at || now
    const hasExtraPayload = Object.prototype.hasOwnProperty.call(data, 'extra_payload')
    let extraPayload = existing?.extra_payload != null && existing?.extra_payload !== '' ? String(existing.extra_payload) : null
    if (hasExtraPayload) {
      const v = data.extra_payload
      extraPayload = v == null || v === '' ? null : String(v)
    }

    if (this.isOnline && this.pool) {
      if (existing) {
        await this._pgQuery(`UPDATE finance_request_index SET title=$1,customer_name=$2,customer_phone=$3,customer_national_id=$4,customer_address=$5,price=$6,paid_amount=$7,remaining_amount=$8,status=$9,created_by_user_id=$10,created_by_username=$11,branch=$12,extra_payload=$13,updated_at=$14 WHERE module_key=$15 AND request_id=$16`,
          [title, customerName, customerPhone, customerNationalId, customerAddress, price, paidAmount, remaining, status, createdByUserId, createdByUsername, branch, extraPayload, now, moduleKey, requestId])
      } else {
        await this._pgQuery(`INSERT INTO finance_request_index (id,module_key,request_id,title,customer_name,customer_phone,customer_national_id,customer_address,price,paid_amount,remaining_amount,status,created_by_user_id,created_by_username,branch,extra_payload,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
          [id, moduleKey, requestId, title, customerName, customerPhone, customerNationalId, customerAddress, price, paidAmount, remaining, status, createdByUserId, createdByUsername, branch, extraPayload, now, now])
      }
    }
    if (this.sqlite) {
      this._sqlRun(`INSERT OR REPLACE INTO finance_request_index (id,module_key,request_id,title,customer_name,customer_phone,customer_national_id,customer_address,price,paid_amount,remaining_amount,status,created_by_user_id,created_by_username,branch,extra_payload,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [id, moduleKey, requestId, title, customerName, customerPhone, customerNationalId, customerAddress, price, paidAmount, remaining, status, createdByUserId, createdByUsername, branch, extraPayload, createdAt, now])
      // عند العمل بدون PostgreSQL (عميل) نضيف للـ sync_queue للمزامنة عبر الـ API
      if (!this.pool) {
        this._addToSyncQueue('finance_request_index', 'upsert', `${moduleKey}:${requestId}`, {
          id, module_key: moduleKey, request_id: requestId, title, customer_name: customerName,
          customer_phone: customerPhone, customer_national_id: customerNationalId, customer_address: customerAddress,
          price, paid_amount: paidAmount, remaining_amount: remaining, status,
          created_by_user_id: createdByUserId, created_by_username: createdByUsername, branch, extra_payload: extraPayload,
        })
      }
    }
    return { success: true, id }
  }

  async getFinanceSummary(branchFilter) {
    if (this.isOnline && this.pool) {
      const conds = ["module_key != 'customers'"]
      const params = []
      this._addFinanceBranchFilter(conds, params, branchFilter, true)
      const where = ' WHERE ' + conds.join(' AND ')
      const { rows } = await this._pgQuery(
        `SELECT
          COUNT(*)::int AS total_requests,
          COALESCE(SUM(price),0) AS total_price,
          COALESCE(SUM(paid_amount),0) AS total_paid,
          COALESCE(SUM(remaining_amount),0) AS total_remaining
         FROM finance_request_index${where}`,
        params
      )
      const eConds = []
      const eParams = []
      this._addFinanceBranchFilter(eConds, eParams, branchFilter, true)
      const eWhere = eConds.length ? ' WHERE ' + eConds.join(' AND ') : ''
      const { rows: eRows } = await this._pgQuery(`SELECT COALESCE(SUM(amount),0) AS total_expenses FROM finance_expense_transactions${eWhere}`, eParams)
      const row = rows[0] || {}
      const tp = Math.round(parseFloat(row.total_price || 0) * 100) / 100
      const tPaid = Math.round(parseFloat(row.total_paid || 0) * 100) / 100
      const tRem = Math.round(parseFloat(row.total_remaining || 0) * 100) / 100
      const tExp = Math.round(parseFloat((eRows[0] || {}).total_expenses || 0) * 100) / 100
      return {
        total_requests: parseInt(row.total_requests || 0, 10),
        total_price: tp,
        total_paid: tPaid,
        total_remaining: tRem,
        total_expenses: tExp,
        total_client_money_remaining_with_us: Math.round((tPaid - tExp) * 100) / 100,
      }
    }
    if (this.sqlite) {
      const conds = ["module_key != 'customers'"]
      const params = []
      this._addFinanceBranchFilter(conds, params, branchFilter, false)
      const where = ' WHERE ' + conds.join(' AND ')
      const row = this._sqlGet(`SELECT COUNT(*) AS total_requests, IFNULL(SUM(price),0) AS total_price, IFNULL(SUM(paid_amount),0) AS total_paid, IFNULL(SUM(remaining_amount),0) AS total_remaining FROM finance_request_index${where}`, params) || {}
      const eConds = []
      const eParams = []
      this._addFinanceBranchFilter(eConds, eParams, branchFilter, false)
      const eWhere = eConds.length ? ' WHERE ' + eConds.join(' AND ') : ''
      const eRow = this._sqlGet(`SELECT IFNULL(SUM(amount),0) AS total_expenses FROM finance_expense_transactions${eWhere}`, eParams) || {}
      const tp2 = Math.round(parseFloat(row.total_price || 0) * 100) / 100
      const tPaid2 = Math.round(parseFloat(row.total_paid || 0) * 100) / 100
      const tRem2 = Math.round(parseFloat(row.total_remaining || 0) * 100) / 100
      const tExp2 = Math.round(parseFloat(eRow.total_expenses || 0) * 100) / 100
      return {
        total_requests: parseInt(row.total_requests || 0, 10),
        total_price: tp2,
        total_paid: tPaid2,
        total_remaining: tRem2,
        total_expenses: tExp2,
        total_client_money_remaining_with_us: Math.round((tPaid2 - tExp2) * 100) / 100,
      }
    }
    return { total_requests: 0, total_price: 0, total_paid: 0, total_remaining: 0, total_expenses: 0, total_client_money_remaining_with_us: 0 }
  }

  async getFinancePaymentsTotalInPeriod(dateFrom, dateTo, branchFilter) {
    if (!dateFrom && !dateTo) return 0
    const dFrom = (dateFrom || '').toString().slice(0, 10)
    const dTo = (dateTo || '').toString().slice(0, 10)
    if (!dFrom && !dTo) return 0
    if (this.isOnline && this.pool) {
      const conds = []
      const params = []
      if (dFrom) { conds.push(`(LEFT(COALESCE(payment_date::text,''), 10) >= $${params.length + 1})`); params.push(dFrom) }
      if (dTo) { conds.push(`(LEFT(COALESCE(payment_date::text,''), 10) <= $${params.length + 1})`); params.push(dTo) }
      this._addBranchFilter(conds, params, branchFilter, true)
      const where = conds.length ? ' WHERE ' + conds.join(' AND ') : ''
      const q = `SELECT COALESCE(SUM(amount),0) AS total FROM finance_payment_transactions${where}`
      const { rows } = await this._pgQuery(q, params)
      return Math.round(parseFloat((rows[0] || {}).total || 0) * 100) / 100
    }
    if (this.sqlite) {
      const conds = []
      const params = []
      if (dFrom) { conds.push("(SUBSTR(COALESCE(payment_date,''), 1, 10) >= ?)"); params.push(dFrom) }
      if (dTo) { conds.push("(SUBSTR(COALESCE(payment_date,''), 1, 10) <= ?)"); params.push(dTo) }
      this._addBranchFilter(conds, params, branchFilter, false)
      const where = conds.length ? ' WHERE ' + conds.join(' AND ') : ''
      const row = this._sqlGet(`SELECT IFNULL(SUM(amount),0) AS total FROM finance_payment_transactions${where}`, params) || {}
      return Math.round(parseFloat(row.total || 0) * 100) / 100
    }
    return 0
  }

  async getFinanceExpensesTotalInPeriod(dateFrom, dateTo, branchFilter) {
    if (!dateFrom && !dateTo) return 0
    const dFrom = (dateFrom || '').toString().slice(0, 10)
    const dTo = (dateTo || '').toString().slice(0, 10)
    if (!dFrom && !dTo) return 0
    if (this.isOnline && this.pool) {
      const conds = []
      const params = []
      if (dFrom) { conds.push(`(LEFT(COALESCE(expense_date::text,''), 10) >= $${params.length + 1})`); params.push(dFrom) }
      if (dTo) { conds.push(`(LEFT(COALESCE(expense_date::text,''), 10) <= $${params.length + 1})`); params.push(dTo) }
      this._addBranchFilter(conds, params, branchFilter, true)
      const where = conds.length ? ' WHERE ' + conds.join(' AND ') : ''
      const q = `SELECT COALESCE(SUM(amount),0) AS total FROM finance_expense_transactions${where}`
      const { rows } = await this._pgQuery(q, params)
      return Math.round(parseFloat((rows[0] || {}).total || 0) * 100) / 100
    }
    if (this.sqlite) {
      const conds = []
      const params = []
      if (dFrom) { conds.push("(SUBSTR(COALESCE(expense_date,''), 1, 10) >= ?)"); params.push(dFrom) }
      if (dTo) { conds.push("(SUBSTR(COALESCE(expense_date,''), 1, 10) <= ?)"); params.push(dTo) }
      this._addBranchFilter(conds, params, branchFilter, false)
      const where = conds.length ? ' WHERE ' + conds.join(' AND ') : ''
      const row = this._sqlGet(`SELECT IFNULL(SUM(amount),0) AS total FROM finance_expense_transactions${where}`, params) || {}
      return Math.round(parseFloat(row.total || 0) * 100) / 100
    }
    return 0
  }

  async getFinanceRequests(search = '', moduleKey = '', status = '', branchFilter) {
    if (this.isOnline && this.pool) {
      const where = ["module_key != 'customers'"]
      const params = []
      let i = 1
      if (moduleKey) { where.push(`module_key = $${i++}`); params.push(moduleKey) }
      if (status) { where.push(`status = $${i++}`); params.push(status) }
      if (search && search.trim()) {
        where.push(`(title ILIKE $${i} OR customer_name ILIKE $${i} OR request_id ILIKE $${i} OR module_key ILIKE $${i} OR id::text ILIKE $${i} OR status ILIKE $${i})`)
        params.push(`%${search.trim()}%`); i += 1
      }
      this._addFinanceBranchFilter(where, params, branchFilter, true)
      const whereClause = where.length ? ` WHERE ${where.join(' AND ')}` : ''
      const { rows } = await this._pgQuery('SELECT * FROM finance_request_index' + whereClause + ' ORDER BY updated_at DESC NULLS LAST', params)
      return rows.map((r) => ({ ...r, price: Math.round(parseFloat(r.price || 0) * 100) / 100, paid_amount: Math.round(parseFloat(r.paid_amount || 0) * 100) / 100, remaining_amount: Math.round(parseFloat(r.remaining_amount || 0) * 100) / 100 }))
    }
    if (this.sqlite) {
      const where = ["module_key != 'customers'"]
      const params = []
      if (moduleKey) { where.push('module_key = ?'); params.push(moduleKey) }
      if (status) { where.push('status = ?'); params.push(status) }
      if (search && search.trim()) {
        where.push('(title LIKE ? OR customer_name LIKE ? OR request_id LIKE ? OR module_key LIKE ? OR id LIKE ? OR status LIKE ?)')
        const p = `%${search.trim()}%`; params.push(p, p, p, p, p, p)
      }
      this._addFinanceBranchFilter(where, params, branchFilter, false)
      const whereClause = where.length ? ` WHERE ${where.join(' AND ')}` : ''
      return this._sqlAll('SELECT * FROM finance_request_index' + whereClause + ' ORDER BY updated_at DESC', params).map((r) => ({ ...r, price: Math.round(parseFloat(r.price || 0) * 100) / 100, paid_amount: Math.round(parseFloat(r.paid_amount || 0) * 100) / 100, remaining_amount: Math.round(parseFloat(r.remaining_amount || 0) * 100) / 100 }))
    }
    return []
  }

  async getFinanceRequestDetails(moduleKey, requestId) {
    if (this.isOnline && this.pool) {
      const { rows } = await this._pgQuery('SELECT * FROM finance_request_index WHERE module_key=$1 AND request_id=$2 LIMIT 1', [moduleKey, requestId])
      if (!rows[0]) return null
      const r = rows[0]
      const { rows: eRows } = await this._pgQuery('SELECT COALESCE(SUM(amount),0) AS total_expenses FROM finance_expense_transactions WHERE module_key=$1 AND request_id=$2', [moduleKey, requestId])
      let requestTotalExpenses = Math.round(parseFloat((eRows[0] || {}).total_expenses || 0) * 100) / 100
      if (String(moduleKey || '').trim() === 'office_service') {
        const se = await this._resolveServiceExpensesFromRequestPg('office_service', requestId)
        requestTotalExpenses = Math.round((requestTotalExpenses + se) * 100) / 100
      }
      const paidAmount = Math.round(parseFloat(r.paid_amount || 0) * 100) / 100
      return {
        ...r,
        price: Math.round(parseFloat(r.price || 0) * 100) / 100,
        paid_amount: paidAmount,
        remaining_amount: Math.round(parseFloat(r.remaining_amount || 0) * 100) / 100,
        request_total_expenses: requestTotalExpenses,
        client_money_remaining_with_us: Math.round((paidAmount - requestTotalExpenses) * 100) / 100,
      }
    }
    if (this.sqlite) {
      const r = this._sqlGet('SELECT * FROM finance_request_index WHERE module_key = ? AND request_id = ? LIMIT 1', [moduleKey, requestId])
      if (!r) return null
      const eRow = this._sqlGet('SELECT IFNULL(SUM(amount),0) AS total_expenses FROM finance_expense_transactions WHERE module_key=? AND request_id=?', [moduleKey, requestId]) || {}
      let requestTotalExpenses = Math.round(parseFloat(eRow.total_expenses || 0) * 100) / 100
      if (String(moduleKey || '').trim() === 'office_service') {
        const se = this._resolveServiceExpensesFromRequestSqlite('office_service', requestId)
        requestTotalExpenses = Math.round((requestTotalExpenses + se) * 100) / 100
      }
      const paidAmount = Math.round(parseFloat(r.paid_amount || 0) * 100) / 100
      return {
        ...r,
        price: Math.round(parseFloat(r.price || 0) * 100) / 100,
        paid_amount: paidAmount,
        remaining_amount: Math.round(parseFloat(r.remaining_amount || 0) * 100) / 100,
        request_total_expenses: requestTotalExpenses,
        client_money_remaining_with_us: Math.round((paidAmount - requestTotalExpenses) * 100) / 100,
      }
    }
    return null
  }

  async addFinancePayment(moduleKey, requestId, payload = {}) {
    const amount = parseFloat(payload.amount || 0)
    if (!(amount > 0)) return { success: false, error: 'المبلغ يجب أن يكون أكبر من صفر' }
    const pmRaw = (payload.payment_method || payload.method || 'cash').toString().toLowerCase()
    const pm = (pmRaw === 'bank' || pmRaw === 'فيزا' || pmRaw === 'visa') ? 'bank' : 'cash'
    const methodDisplay = pm === 'bank' ? 'فيزا' : 'كاش'
    const now = new Date().toISOString()
    const paymentDate = payload.payment_date || now.slice(0, 10)
    const notes = payload.notes || ''
    const branch = payload.branch ?? null
    const createdByUserId = payload.created_by_user_id ?? null
    const createdByUsername = payload.created_by_username ?? null
    const request = await this.getFinanceRequestDetails(moduleKey, requestId)
    if (!request) return { success: false, error: 'الطلب غير موجود' }

    const txId = uuidv4()
    if (this.isOnline && this.pool) {
      await this._pgQuery(`INSERT INTO finance_payment_transactions (id,module_key,request_id,amount,payment_date,method,notes,created_by_user_id,created_by_username,branch,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [txId, moduleKey, requestId, amount, paymentDate, methodDisplay, notes, createdByUserId, createdByUsername, branch, now])
    }
    if (this.sqlite) {
      this._sqlRun(`INSERT OR REPLACE INTO finance_payment_transactions (id,module_key,request_id,amount,payment_date,method,notes,created_by_user_id,created_by_username,branch,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`, [txId, moduleKey, requestId, amount, paymentDate, methodDisplay, notes, createdByUserId, createdByUsername, branch, now])
    }
    const newPaid = Math.round((parseFloat(request.paid_amount || 0) + amount) * 100) / 100
    await this.upsertFinanceRequest({ module_key: moduleKey, request_id: requestId, title: request.title || '', customer_name: request.customer_name || '', price: request.price || 0, paid_amount: newPaid, branch: request.branch ?? branch, created_by_user_id: request.created_by_user_id ?? createdByUserId, created_by_username: request.created_by_username ?? createdByUsername })
    if (this.sqlite && (moduleKey === 'pharmacy_license' || moduleKey === 'pharmacy_licenses')) {
      this._sqlRun('UPDATE pharmacy_licenses SET amount_paid=?, updated_at=? WHERE id=?', [newPaid, new Date().toISOString(), requestId])
    }
    if (this.sqlite && moduleKey === 'legal_consultation') {
      this._sqlRun('UPDATE legal_consultations SET paid_amount=?, updated_at=? WHERE id=?', [newPaid, new Date().toISOString(), requestId])
    }
    if (this.sqlite && moduleKey === 'marketing_order') {
      this._sqlRun('UPDATE marketing_orders SET paid_amount=?, updated_at=? WHERE id=?', [newPaid, new Date().toISOString(), requestId])
    }

    const category = `سداد طلب - ${(request.title || '').slice(0, 200)}`
    await this.createTreasuryTransaction({
      transaction_type: 'deposit',
      amount: Math.round(amount * 100) / 100,
      payment_method: pm,
      category,
      notes: notes || `سداد طلب ${moduleKey}/${requestId}`,
      transaction_date: paymentDate.slice(0, 10),
      branch: branch ?? request.branch,
      created_by_user_id: createdByUserId,
      created_by_username: createdByUsername,
    })

    return { success: true }
  }

  async addFinanceExpense(moduleKey, requestId, payload = {}) {
    const amount = parseFloat(payload.amount || 0)
    if (!(amount > 0)) return { success: false, error: 'المبلغ يجب أن يكون أكبر من صفر' }
    const expenseItem = (payload.expense_item || '').trim()
    if (!expenseItem) return { success: false, error: 'يرجى إدخال بند المصروف' }
    const now = new Date().toISOString()
    const expenseDate = payload.expense_date || now.slice(0, 10)
    const notes = payload.notes || ''
    const branch = payload.branch ?? null
    const createdByUserId = payload.created_by_user_id ?? null
    const createdByUsername = payload.created_by_username ?? null
    const request = await this.getFinanceRequestDetails(moduleKey, requestId)
    if (!request) return { success: false, error: 'الطلب غير موجود' }

    const txId = uuidv4()
    if (this.isOnline && this.pool) {
      await this._pgQuery(`INSERT INTO finance_expense_transactions (id,module_key,request_id,amount,expense_item,notes,expense_date,created_by_user_id,created_by_username,branch,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [txId, moduleKey, requestId, amount, expenseItem, notes, expenseDate, createdByUserId, createdByUsername, branch, now])
    }
    if (this.sqlite) {
      this._sqlRun(`INSERT OR REPLACE INTO finance_expense_transactions (id,module_key,request_id,amount,expense_item,notes,expense_date,created_by_user_id,created_by_username,branch,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`, [txId, moduleKey, requestId, amount, expenseItem, notes, expenseDate, createdByUserId, createdByUsername, branch, now])
    }
    return { success: true }
  }

  async _appendOfficeServiceExpenseBudgetForTransactions(moduleKey, requestId, expenses) {
    const mk = String(moduleKey || '').trim()
    const rid = String(requestId || '').trim()
    if (mk !== 'office_service' || !rid) return expenses
    let se = 0
    let expenseDate = ''
    if (this.isOnline && this.pool) {
      se = await this._resolveServiceExpensesFromRequestPg(mk, rid)
      const { rows } = await this._pgQuery('SELECT updated_at FROM finance_request_index WHERE module_key=$1 AND request_id=$2 LIMIT 1', [mk, rid])
      const u = rows?.[0]?.updated_at
      expenseDate = u ? String(u).slice(0, 10) : ''
    } else if (this.sqlite) {
      se = this._resolveServiceExpensesFromRequestSqlite(mk, rid)
      const row = this._sqlGet('SELECT updated_at FROM finance_request_index WHERE module_key=? AND request_id=?', [mk, rid])
      expenseDate = String(row?.updated_at || '').slice(0, 10)
    }
    if (!(se > 0)) return expenses
    const line = {
      id: `office-service-expense-budget:${rid}`,
      module_key: mk,
      request_id: rid,
      amount: se,
      expense_item: 'مصاريف الخدمة (من تسجيل الطلب)',
      notes: '',
      expense_date: expenseDate,
      created_at: null,
    }
    return [line, ...expenses]
  }

  async getFinanceRequestTransactions(moduleKey, requestId) {
    const mk = String(moduleKey || '').trim()
    const rid = String(requestId || '').trim()
    if (this.isOnline && this.pool) {
      const { rows: pRows } = await this._pgQuery('SELECT * FROM finance_payment_transactions WHERE module_key=$1 AND request_id=$2 ORDER BY payment_date DESC, created_at DESC', [mk, rid])
      const { rows: eRows } = await this._pgQuery('SELECT * FROM finance_expense_transactions WHERE module_key=$1 AND request_id=$2 ORDER BY expense_date DESC, created_at DESC', [mk, rid])
      const payments = pRows.map((r) => ({ ...r, amount: Math.round(parseFloat(r.amount || 0) * 100) / 100 }))
      let expenses = eRows.map((r) => ({ ...r, amount: Math.round(parseFloat(r.amount || 0) * 100) / 100 }))
      expenses = await this._appendOfficeServiceExpenseBudgetForTransactions(mk, rid, expenses)
      const totalPayments = Math.round(payments.reduce((s, x) => s + x.amount, 0) * 100) / 100
      const totalExpenses = Math.round(expenses.reduce((s, x) => s + x.amount, 0) * 100) / 100
      return {
        payments,
        expenses,
        totals: {
          total_payments: totalPayments,
          total_expenses: totalExpenses,
          client_money_remaining_with_us: Math.round((totalPayments - totalExpenses) * 100) / 100,
        },
      }
    }
    if (this.sqlite) {
      const pRows = this._sqlAll('SELECT * FROM finance_payment_transactions WHERE module_key=? AND request_id=? ORDER BY payment_date DESC, created_at DESC', [mk, rid])
      const eRows = this._sqlAll('SELECT * FROM finance_expense_transactions WHERE module_key=? AND request_id=? ORDER BY expense_date DESC, created_at DESC', [mk, rid])
      const payments = pRows.map((r) => ({ ...r, amount: Math.round(parseFloat(r.amount || 0) * 100) / 100 }))
      let expenses = eRows.map((r) => ({ ...r, amount: Math.round(parseFloat(r.amount || 0) * 100) / 100 }))
      expenses = await this._appendOfficeServiceExpenseBudgetForTransactions(mk, rid, expenses)
      const totalPayments = Math.round(payments.reduce((s, x) => s + x.amount, 0) * 100) / 100
      const totalExpenses = Math.round(expenses.reduce((s, x) => s + x.amount, 0) * 100) / 100
      return {
        payments,
        expenses,
        totals: {
          total_payments: totalPayments,
          total_expenses: totalExpenses,
          client_money_remaining_with_us: Math.round((totalPayments - totalExpenses) * 100) / 100,
        },
      }
    }
    return { payments: [], expenses: [], totals: { total_payments: 0, total_expenses: 0, client_money_remaining_with_us: 0 } }
  }

  _normClosingUser(u) {
    const s = (u == null ? '' : String(u)).trim()
    return s || '— بدون اسم مستخدم —'
  }

  _buildFinanceClosingIdxMapSqlite() {
    const rows = this._sqlAll('SELECT module_key, request_id, title, customer_name, extra_payload FROM finance_request_index', [])
    const m = new Map()
    for (const r of rows || []) {
      m.set(`${r.module_key}\t${r.request_id}`, { title: r.title || '', customer_name: r.customer_name || '', extra_payload: r.extra_payload || null })
    }
    return m
  }

  /** مصاريف الخدمة المحفوظة على سجل الطلب (ليس مصروفات الماليات المسجّلة لاحقاً). */
  _resolveServiceExpensesFromRequestSqlite(moduleKey, requestId) {
    const mk = (moduleKey || '').toString()
    const rid = (requestId || '').toString()
    if (!rid) return 0
    try {
      if (mk === 'pharmacy_licenses' || mk === 'pharmacy_license') {
        const r = this._sqlGet('SELECT service_expenses FROM pharmacy_licenses WHERE id = ?', [rid])
        return Math.round(parseFloat(r?.service_expenses || 0) * 100) / 100
      }
      if (mk === 'marketing_order') {
        const r = this._sqlGet('SELECT service_expenses FROM marketing_orders WHERE id = ?', [rid])
        return Math.round(parseFloat(r?.service_expenses || 0) * 100) / 100
      }
      if (mk === 'legal_consultation') {
        const r = this._sqlGet('SELECT service_expenses FROM legal_consultations WHERE id = ?', [rid])
        return Math.round(parseFloat(r?.service_expenses || 0) * 100) / 100
      }
      const fi = this._sqlGet('SELECT extra_payload FROM finance_request_index WHERE module_key = ? AND request_id = ?', [mk, rid])
      if (fi?.extra_payload) {
        try {
          const o = JSON.parse(fi.extra_payload)
          const se = parseFloat(o.service_expenses ?? o.serviceExpenses ?? 0)
          if (Number.isFinite(se) && se >= 0) return Math.round(se * 100) / 100
        } catch (_) { /* ignore */ }
      }
    } catch (_) { /* ignore */ }
    return 0
  }

  _buildServiceExpenseMapFromPaymentRowsSqlite(payRows) {
    const uniq = new Set()
    for (const p of payRows || []) {
      uniq.add(`${p.module_key}\t${p.request_id}`)
    }
    const m = new Map()
    for (const k of uniq) {
      const tab = k.indexOf('\t')
      const mk = k.slice(0, tab)
      const rid = k.slice(tab + 1)
      m.set(k, this._resolveServiceExpensesFromRequestSqlite(mk, rid))
    }
    return m
  }

  async _resolveServiceExpensesFromRequestPg(moduleKey, requestId) {
    const mk = (moduleKey || '').toString()
    const rid = (requestId || '').toString()
    if (!rid || !this.pool) return 0
    try {
      if (mk === 'pharmacy_licenses' || mk === 'pharmacy_license') {
        const { rows } = await this._pgQuery('SELECT service_expenses FROM pharmacy_licenses WHERE id = $1 LIMIT 1', [rid])
        return Math.round(parseFloat(rows?.[0]?.service_expenses || 0) * 100) / 100
      }
      if (mk === 'marketing_order') {
        const { rows } = await this._pgQuery('SELECT service_expenses FROM marketing_orders WHERE id = $1 LIMIT 1', [rid])
        return Math.round(parseFloat(rows?.[0]?.service_expenses || 0) * 100) / 100
      }
      if (mk === 'legal_consultation') {
        const { rows } = await this._pgQuery('SELECT service_expenses FROM legal_consultations WHERE id = $1 LIMIT 1', [rid])
        return Math.round(parseFloat(rows?.[0]?.service_expenses || 0) * 100) / 100
      }
      const { rows } = await this._pgQuery('SELECT extra_payload FROM finance_request_index WHERE module_key = $1 AND request_id = $2 LIMIT 1', [mk, rid])
      const raw = rows?.[0]?.extra_payload
      if (raw) {
        try {
          const o = typeof raw === 'string' ? JSON.parse(raw) : raw
          const se = parseFloat(o?.service_expenses ?? o?.serviceExpenses ?? 0)
          if (Number.isFinite(se) && se >= 0) return Math.round(se * 100) / 100
        } catch (_) { /* ignore */ }
      }
    } catch (_) { /* ignore */ }
    return 0
  }

  async _buildServiceExpenseMapFromPaymentRowsPg(payRows) {
    const uniq = [...new Set((payRows || []).map((p) => `${p.module_key}\t${p.request_id}`))]
    const m = new Map()
    for (const k of uniq) {
      const tab = k.indexOf('\t')
      const mk = k.slice(0, tab)
      const rid = k.slice(tab + 1)
      m.set(k, await this._resolveServiceExpensesFromRequestPg(mk, rid))
    }
    return m
  }

  _finalizeEmployeeClosingPayload(dateFrom, dateTo, branchFilter, payRows, expRows, idxMap, usernameFilter, serviceMap = new Map()) {
    const norm = (u) => this._normClosingUser(u)
    const payments_e = (payRows || []).map((r) => {
      const k = `${r.module_key}\t${r.request_id}`
      const meta = idxMap.get(k) || { title: r.request_title || '', customer_name: r.customer_name || '', extra_payload: null }
      return {
        id: r.id,
        module_key: r.module_key,
        request_id: r.request_id,
        amount: Math.round(parseFloat(r.amount || 0) * 100) / 100,
        payment_date: r.payment_date,
        method: r.method,
        notes: r.notes || '',
        created_by_username: r.created_by_username,
        branch: r.branch,
        request_title: meta.title || '',
        customer_name: meta.customer_name || '',
      }
    })
    const expenses_e = (expRows || []).map((r) => {
      const k = `${r.module_key}\t${r.request_id}`
      const meta = idxMap.get(k) || { title: r.request_title || '', customer_name: r.customer_name || '' }
      return {
        id: r.id,
        module_key: r.module_key,
        request_id: r.request_id,
        amount: Math.round(parseFloat(r.amount || 0) * 100) / 100,
        expense_item: r.expense_item || '',
        expense_date: r.expense_date,
        notes: r.notes || '',
        created_by_username: r.created_by_username,
        branch: r.branch,
        request_title: meta.title || '',
        customer_name: meta.customer_name || '',
      }
    })

    const byPay = {}
    const byPayCash = {}
    const byPayBank = {}
    const byExp = {}
    const byReq = {}
    const methodBucket = (method) => {
      const m = String(method || '').trim().toLowerCase()
      if (!m || m.includes('cash') || m.includes('كاش') || m.includes('نقد')) return 'cash'
      return 'bank'
    }
    const addReq = (u, mk, rid) => {
      if (!byReq[u]) byReq[u] = new Set()
      byReq[u].add(`${mk}\t${rid}`)
    }
    for (const p of payments_e) {
      const u = norm(p.created_by_username)
      byPay[u] = (byPay[u] || 0) + p.amount
      if (methodBucket(p.method) === 'bank') byPayBank[u] = (byPayBank[u] || 0) + p.amount
      else byPayCash[u] = (byPayCash[u] || 0) + p.amount
      addReq(u, p.module_key, p.request_id)
    }
    for (const e of expenses_e) {
      const u = norm(e.created_by_username)
      byExp[u] = (byExp[u] || 0) + e.amount
    }

    const bySvc = {}
    for (const u of Object.keys(byReq)) {
      let s = 0
      for (const rk of byReq[u]) {
        s += serviceMap.get(rk) || 0
      }
      bySvc[u] = Math.round(s * 100) / 100
    }

    const allUsers = new Set([...Object.keys(byPay), ...Object.keys(byExp)])
    const by_employee = Array.from(allUsers)
      .sort((a, b) => a.localeCompare(b, 'ar'))
      .map((u) => {
        const pt = Math.round((byPay[u] || 0) * 100) / 100
        const et = Math.round((bySvc[u] ?? 0) * 100) / 100
        return {
          username: u,
          distinct_requests_count: (byReq[u] || new Set()).size,
          payments_total: pt,
          payments_cash_total: Math.round((byPayCash[u] || 0) * 100) / 100,
          payments_bank_total: Math.round((byPayBank[u] || 0) * 100) / 100,
          expenses_total: et,
          net_handover: Math.round((pt - et) * 100) / 100,
        }
      })

    const totalPay = Math.round(Object.values(byPay).reduce((s, x) => s + x, 0) * 100) / 100
    const totalPayCash = Math.round(Object.values(byPayCash).reduce((s, x) => s + x, 0) * 100) / 100
    const totalPayBank = Math.round(Object.values(byPayBank).reduce((s, x) => s + x, 0) * 100) / 100
    const globalKeys = new Set((payments_e || []).map((p) => `${p.module_key}\t${p.request_id}`))
    let totalSvc = 0
    for (const k of globalKeys) {
      totalSvc += serviceMap.get(k) || 0
    }
    const totalExp = Math.round(totalSvc * 100) / 100

    let selected = null
    if (usernameFilter) {
      const uf = norm(usernameFilter)
      const selP = payments_e.filter((x) => norm(x.created_by_username) === uf)
      const selE = expenses_e.filter((x) => norm(x.created_by_username) === uf)
      const reqSet = new Set(selP.map((x) => `${x.module_key}\t${x.request_id}`))
      const pt = Math.round(selP.reduce((s, x) => s + x.amount, 0) * 100) / 100
      const ptCash = Math.round(selP.filter((x) => methodBucket(x.method) === 'cash').reduce((s, x) => s + x.amount, 0) * 100) / 100
      const ptBank = Math.round(selP.filter((x) => methodBucket(x.method) === 'bank').reduce((s, x) => s + x.amount, 0) * 100) / 100
      let svcSel = 0
      const service_expense_breakdown = []
      for (const k of reqSet) {
        const tab = k.indexOf('\t')
        const mk = k.slice(0, tab)
        const rid = k.slice(tab + 1)
        const val = serviceMap.get(k) || 0
        svcSel += val
        const meta = idxMap.get(k) || {}
        service_expense_breakdown.push({
          module_key: mk,
          request_id: rid,
          request_title: meta.title || '',
          customer_name: meta.customer_name || '',
          service_expenses: Math.round(val * 100) / 100,
        })
      }
      service_expense_breakdown.sort((a, b) => (a.request_title || '').localeCompare(b.request_title || '', 'ar'))
      const et = Math.round(svcSel * 100) / 100
      const financeExpLogged = Math.round(selE.reduce((s, x) => s + x.amount, 0) * 100) / 100
      selected = {
        username: usernameFilter,
        payments: selP,
        expenses: selE,
        service_expense_breakdown,
        distinct_requests_count: reqSet.size,
        payments_total: pt,
        payments_cash_total: ptCash,
        payments_bank_total: ptBank,
        expenses_total: et,
        finance_expenses_logged_total: financeExpLogged,
        net_handover: Math.round((pt - et) * 100) / 100,
      }
    }

    const account_names = Array.from(allUsers).sort((a, b) => a.localeCompare(b, 'ar'))

    return {
      date_from: dateFrom,
      date_to: dateTo,
      branch: branchFilter || '',
      account_names,
      by_employee,
      totals: {
        payments_total: totalPay,
        payments_cash_total: totalPayCash,
        payments_bank_total: totalPayBank,
        expenses_total: totalExp,
        net_profit: Math.round((totalPay - totalExp) * 100) / 100,
      },
      selected,
    }
  }

  _getEmployeeClosingReportSqlite(dateFrom, dateTo, usernameFilter, branchFilter) {
    const condP = ['substr(p.payment_date,1,10) >= ?', 'substr(p.payment_date,1,10) <= ?']
    const paramsP = [dateFrom, dateTo]
    this._addFinanceBranchFilter(condP, paramsP, branchFilter, false, 'p')
    const whereP = `WHERE ${condP.join(' AND ')}`
    const payRows = this._sqlAll(
      `SELECT p.id, p.module_key, p.request_id, p.amount, p.payment_date, p.method, p.notes, p.created_by_username, p.branch,
              COALESCE(f.title,'') AS request_title, COALESCE(f.customer_name,'') AS customer_name
       FROM finance_payment_transactions p
       LEFT JOIN finance_request_index f ON f.request_id = p.request_id AND f.module_key = p.module_key
       ${whereP}
       ORDER BY p.payment_date DESC, p.created_at DESC`,
      paramsP,
    )

    const condE = ['substr(e.expense_date,1,10) >= ?', 'substr(e.expense_date,1,10) <= ?']
    const paramsE = [dateFrom, dateTo]
    this._addFinanceBranchFilter(condE, paramsE, branchFilter, false, 'e')
    const whereE = `WHERE ${condE.join(' AND ')}`
    const expRows = this._sqlAll(
      `SELECT e.id, e.module_key, e.request_id, e.amount, e.expense_item, e.expense_date, e.notes, e.created_by_username, e.branch,
              COALESCE(f.title,'') AS request_title, COALESCE(f.customer_name,'') AS customer_name
       FROM finance_expense_transactions e
       LEFT JOIN finance_request_index f ON f.request_id = e.request_id AND f.module_key = e.module_key
       ${whereE}
       ORDER BY e.expense_date DESC, e.created_at DESC`,
      paramsE,
    )

    const idxMap = this._buildFinanceClosingIdxMapSqlite()
    const serviceMap = this._buildServiceExpenseMapFromPaymentRowsSqlite(payRows)
    return this._finalizeEmployeeClosingPayload(dateFrom, dateTo, branchFilter, payRows, expRows, idxMap, usernameFilter, serviceMap)
  }

  async _getEmployeeClosingReportPg(dateFrom, dateTo, usernameFilter, branchFilter) {
    const condP = ['substr(p.payment_date::text,1,10) >= $1', 'substr(p.payment_date::text,1,10) <= $2']
    const paramsP = [dateFrom, dateTo]
    let n = 3
    if (branchFilter) {
      condP.push(`(p.branch IS NULL OR p.branch = '' OR p.branch = $${n})`)
      paramsP.push(branchFilter)
      n += 1
    }
    const whereP = `WHERE ${condP.join(' AND ')}`
    const { rows: payRows } = await this._pgQuery(
      `SELECT p.id, p.module_key, p.request_id, p.amount, p.payment_date, p.method, p.notes, p.created_by_username, p.branch
       FROM finance_payment_transactions p ${whereP}
       ORDER BY p.payment_date DESC NULLS LAST, p.created_at DESC NULLS LAST`,
      paramsP,
    )

    const condE = ['substr(e.expense_date::text,1,10) >= $1', 'substr(e.expense_date::text,1,10) <= $2']
    const paramsE = [dateFrom, dateTo]
    n = 3
    if (branchFilter) {
      condE.push(`(e.branch IS NULL OR e.branch = '' OR e.branch = $${n})`)
      paramsE.push(branchFilter)
      n += 1
    }
    const whereE = `WHERE ${condE.join(' AND ')}`
    const { rows: expRows } = await this._pgQuery(
      `SELECT e.id, e.module_key, e.request_id, e.amount, e.expense_item, e.expense_date, e.notes, e.created_by_username, e.branch
       FROM finance_expense_transactions e ${whereE}
       ORDER BY e.expense_date DESC NULLS LAST, e.created_at DESC NULLS LAST`,
      paramsE,
    )

    const { rows: idxRows } = await this._pgQuery('SELECT module_key, request_id, title, customer_name, extra_payload FROM finance_request_index', [])
    const idxMap = new Map()
    for (const r of idxRows || []) {
      idxMap.set(`${r.module_key}\t${r.request_id}`, { title: r.title || '', customer_name: r.customer_name || '', extra_payload: r.extra_payload })
    }
    const serviceMap = await this._buildServiceExpenseMapFromPaymentRowsPg(payRows)
    return this._finalizeEmployeeClosingPayload(dateFrom, dateTo, branchFilter, payRows, expRows, idxMap, usernameFilter, serviceMap)
  }

  async getEmployeeClosingReport(payload = {}) {
    const today = new Date().toISOString().slice(0, 10)
    let dateFrom = (payload.dateFrom || payload.date_from || '').toString().slice(0, 10) || today
    let dateTo = (payload.dateTo || payload.date_to || '').toString().slice(0, 10) || today
    if (dateTo < dateFrom) {
      const t = dateFrom
      dateFrom = dateTo
      dateTo = t
    }
    const usernameFilter = (payload.username || '').toString().trim() || null
    const branchFilter = payload.branchFilter !== undefined ? payload.branchFilter : payload.branch

    let empRows = []
    try {
      empRows = await this.getEmployees()
    } catch (_) {
      empRows = []
    }

    let raw
    if (this.isOnline && this.pool) {
      raw = await this._getEmployeeClosingReportPg(dateFrom, dateTo, usernameFilter, branchFilter)
    } else if (this.sqlite) {
      raw = this._getEmployeeClosingReportSqlite(dateFrom, dateTo, usernameFilter, branchFilter)
    } else {
      raw = {
        date_from: dateFrom,
        date_to: dateTo,
        branch: branchFilter || '',
        account_names: [],
        by_employee: [],
        totals: { payments_total: 0, expenses_total: 0, net_profit: 0 },
        selected: null,
      }
    }

    const names = new Set(raw.account_names || [])
    for (const e of empRows || []) {
      const u = (e.username || '').trim()
      if (u) names.add(u)
    }
    raw.account_names = Array.from(names).sort((a, b) => a.localeCompare(b, 'ar'))
    return raw
  }

  async deleteFinancePayment(paymentId) {
    if (!this.sqlite) return { success: false, error: 'غير متاح' }
    const pay = this._sqlGet('SELECT * FROM finance_payment_transactions WHERE id = ?', [paymentId])
    if (!pay) return { success: false, error: 'السداد غير موجود' }
    const amount = Math.round(parseFloat(pay.amount || 0) * 100) / 100
    const moduleKey = pay.module_key
    const requestId = pay.request_id
    const request = await this.getFinanceRequestDetails(moduleKey, requestId)
    const newPaid = Math.max(0, Math.round((parseFloat(request?.paid_amount || 0) - amount) * 100) / 100)
    const price = parseFloat(request?.price || 0)
    const remaining = Math.round(Math.max(price - newPaid, 0) * 100) / 100
    const status = remaining <= 0 ? 'paid' : (newPaid > 0 ? 'partial' : 'unpaid')
    this._sqlRun('UPDATE finance_request_index SET paid_amount=?, remaining_amount=?, status=?, updated_at=? WHERE module_key=? AND request_id=?',
      [newPaid, remaining, status, new Date().toISOString(), moduleKey, requestId])
    if (this.sqlite && (moduleKey === 'pharmacy_license' || moduleKey === 'pharmacy_licenses')) {
      this._sqlRun('UPDATE pharmacy_licenses SET amount_paid=?, updated_at=? WHERE id=?', [newPaid, new Date().toISOString(), requestId])
    }
    if (this.sqlite && moduleKey === 'legal_consultation') {
      this._sqlRun('UPDATE legal_consultations SET paid_amount=?, updated_at=? WHERE id=?', [newPaid, new Date().toISOString(), requestId])
    }
    if (this.sqlite && moduleKey === 'marketing_order') {
      this._sqlRun('UPDATE marketing_orders SET paid_amount=?, updated_at=? WHERE id=?', [newPaid, new Date().toISOString(), requestId])
    }
    const branch = pay.branch ?? request?.branch ?? null
    const pm = ((pay.method || '').toLowerCase().includes('فيزا') || (pay.method || '').toLowerCase() === 'bank') ? 'bank' : 'cash'
    await this.createTreasuryTransaction({
      transaction_type: 'expense',
      amount: amount,
      payment_method: pm,
      category: `إلغاء سداد - ${(request?.title || '').slice(0, 200)}`,
      notes: `إلغاء سداد طلب ${moduleKey}/${requestId}`,
      transaction_date: (pay.payment_date || '').slice(0, 10) || new Date().toISOString().slice(0, 10),
      branch,
    })
    this._sqlRun('DELETE FROM finance_payment_transactions WHERE id = ?', [paymentId])
    return { success: true }
  }

  async updateFinancePayment(paymentId, payload = {}) {
    if (!this.sqlite) return { success: false, error: 'غير متاح' }
    const pay = this._sqlGet('SELECT * FROM finance_payment_transactions WHERE id = ?', [paymentId])
    if (!pay) return { success: false, error: 'السداد غير موجود' }
    const oldAmount = Math.round(parseFloat(pay.amount || 0) * 100) / 100
    let newAmount = parseFloat(payload.amount ?? pay.amount ?? 0)
    if (!(newAmount > 0)) return { success: false, error: 'المبلغ يجب أن يكون أكبر من صفر' }
    newAmount = Math.round(newAmount * 100) / 100
    const paymentDate = (payload.payment_date || pay.payment_date || '').slice(0, 10) || new Date().toISOString().slice(0, 10)
    const pmRaw = (payload.payment_method || payload.method || pay.method || 'cash').toString().toLowerCase()
    const methodDisplay = (pmRaw === 'bank' || pmRaw === 'فيزا' || pmRaw === 'visa') ? 'فيزا' : 'كاش'
    const notes = payload.notes ?? pay.notes ?? ''
    this._sqlRun('UPDATE finance_payment_transactions SET amount=?, payment_date=?, method=?, notes=? WHERE id=?',
      [newAmount, paymentDate, methodDisplay, notes, paymentId])
    const request = await this.getFinanceRequestDetails(pay.module_key, pay.request_id)
    const diff = newAmount - oldAmount
    const newPaid = Math.max(0, Math.round((parseFloat(request?.paid_amount || 0) + diff) * 100) / 100)
    const price = parseFloat(request?.price || 0)
    const remaining = Math.round(Math.max(price - newPaid, 0) * 100) / 100
    const status = remaining <= 0 ? 'paid' : (newPaid > 0 ? 'partial' : 'unpaid')
    this._sqlRun('UPDATE finance_request_index SET paid_amount=?, remaining_amount=?, status=?, updated_at=? WHERE module_key=? AND request_id=?',
      [newPaid, remaining, status, new Date().toISOString(), pay.module_key, pay.request_id])
    if (this.sqlite && (pay.module_key === 'pharmacy_license' || pay.module_key === 'pharmacy_licenses')) {
      this._sqlRun('UPDATE pharmacy_licenses SET amount_paid=?, updated_at=? WHERE id=?', [newPaid, new Date().toISOString(), pay.request_id])
    }
    if (this.sqlite && pay.module_key === 'legal_consultation') {
      this._sqlRun('UPDATE legal_consultations SET paid_amount=?, updated_at=? WHERE id=?', [newPaid, new Date().toISOString(), pay.request_id])
    }
    if (this.sqlite && pay.module_key === 'marketing_order') {
      this._sqlRun('UPDATE marketing_orders SET paid_amount=?, updated_at=? WHERE id=?', [newPaid, new Date().toISOString(), pay.request_id])
    }
    if (Math.abs(diff) > 0.001) {
      const branch = pay.branch ?? request?.branch ?? null
      const pm = (methodDisplay === 'فيزا' ? 'bank' : 'cash')
      await this.createTreasuryTransaction({
        transaction_type: diff > 0 ? 'deposit' : 'expense',
        amount: Math.abs(diff),
        payment_method: pm,
        category: (diff > 0 ? 'تصحيح سداد' : 'إلغاء جزء من سداد') + ' - ' + (request?.title || '').slice(0, 200),
        notes: `تعديل سداد طلب ${pay.module_key}/${pay.request_id}`,
        transaction_date: paymentDate,
        branch,
      })
    }
    return { success: true }
  }

  async deleteFinanceExpense(expenseId) {
    if (!this.sqlite) return { success: false, error: 'غير متاح' }
    const exp = this._sqlGet('SELECT * FROM finance_expense_transactions WHERE id = ?', [expenseId])
    if (!exp) return { success: false, error: 'المصروف غير موجود' }
    this._sqlRun('DELETE FROM finance_expense_transactions WHERE id = ?', [expenseId])
    return { success: true }
  }

  async updateFinanceExpense(expenseId, payload = {}) {
    if (!this.sqlite) return { success: false, error: 'غير متاح' }
    const exp = this._sqlGet('SELECT * FROM finance_expense_transactions WHERE id = ?', [expenseId])
    if (!exp) return { success: false, error: 'المصروف غير موجود' }
    let amount = parseFloat(payload.amount ?? exp.amount ?? 0)
    if (!(amount > 0)) return { success: false, error: 'المبلغ يجب أن يكون أكبر من صفر' }
    amount = Math.round(amount * 100) / 100
    const expenseItem = (payload.expense_item ?? exp.expense_item ?? '').trim() || exp.expense_item
    const expenseDate = (payload.expense_date ?? exp.expense_date ?? '').slice(0, 10) || new Date().toISOString().slice(0, 10)
    const notes = payload.notes ?? exp.notes ?? ''
    this._sqlRun('UPDATE finance_expense_transactions SET amount=?, expense_item=?, expense_date=?, notes=? WHERE id=?',
      [amount, expenseItem, expenseDate, notes, expenseId])
    return { success: true }
  }

  async deleteTreasuryTransaction(txId) {
    if (!this.sqlite) return { success: false, error: 'غير متاح' }
    const tx = this._sqlGet('SELECT * FROM treasury_transactions WHERE id = ?', [txId])
    if (!tx) return { success: false, error: 'الحركة غير موجودة' }
    this._sqlRun('DELETE FROM treasury_transactions WHERE id = ?', [txId])
    this._addToSyncQueue('treasury_transactions', 'delete', txId, { id: txId })
    return { success: true }
  }

  async clearTreasuryTransactions() {
    if (!this.sqlite) return { success: false, error: 'غير متاح' }
    this._sqlRun('DELETE FROM treasury_transactions')
    // Remove queued sync operations for treasury so sync won't repopulate old data
    this._sqlRun("DELETE FROM sync_queue WHERE tbl='treasury_transactions'")
    this._saveSqlite()
    return { success: true }
  }

  async updateTreasuryTransaction(txId, payload = {}) {
    if (!this.sqlite) return { success: false, error: 'غير متاح' }
    const tx = this._sqlGet('SELECT * FROM treasury_transactions WHERE id = ?', [txId])
    if (!tx) return { success: false, error: 'الحركة غير موجودة' }
    const amount = parseFloat(payload.amount ?? tx.amount ?? 0)
    if (!(amount > 0)) return { success: false, error: 'المبلغ يجب أن يكون أكبر من صفر' }
    const transactionType = (payload.transaction_type || tx.transaction_type || 'deposit').trim()
    const validTypes = ['deposit', 'expense', 'transfer']
    const finalType = validTypes.includes(transactionType) ? transactionType : tx.transaction_type
    const category = (payload.category ?? tx.category ?? '').slice(0, 255)
    const section = (payload.section ?? tx.section ?? '').toString().slice(0, 100)
    const notes = payload.notes ?? tx.notes ?? ''
    const transactionDate = (payload.transaction_date ?? tx.transaction_date ?? '').slice(0, 10)
    let pm = (payload.payment_method ?? tx.payment_method ?? 'cash').toString().toLowerCase()
    if (finalType === 'transfer') {
      const nt = this._normalizeTreasuryTransferPaymentMethod(pm)
      if (!nt) return { success: false, error: 'اتجاه النقل غير صالح' }
      pm = nt
    } else if (pm === 'bank') {
      pm = 'bank'
    } else if (pm === 'cash_to_bank' || pm === 'bank_to_cash') {
      pm = 'cash'
    } else {
      pm = 'cash'
    }
    const now = new Date().toISOString()
    this._sqlRun('UPDATE treasury_transactions SET amount=?, transaction_type=?, section=?, category=?, notes=?, transaction_date=?, payment_method=?, updated_at=? WHERE id=?',
      [amount, finalType, section, category, notes, transactionDate, pm, now, txId])
    return { success: true }
  }

  /**
   * حذف نهائي لترخيص صيدلة: سدادات (مع عكس الخزنة لكل سداد)، مصروفات مالية، فهرس، ثم السجل.
   */
  async deletePharmacyLicensePermanent(licenseId) {
    if (!this.sqlite) return { success: false, error: 'غير متاح' }
    const id = (licenseId || '').trim()
    if (!id) return { success: false, error: 'معرّف غير صالح' }
    const pays = this._sqlAll(
      "SELECT id FROM finance_payment_transactions WHERE request_id = ? AND module_key IN ('pharmacy_licenses','pharmacy_license')",
      [id]
    )
    for (const row of pays || []) {
      await this.deleteFinancePayment(row.id)
    }
    this._sqlRun(
      "DELETE FROM finance_expense_transactions WHERE request_id = ? AND module_key IN ('pharmacy_licenses','pharmacy_license')",
      [id]
    )
    this._sqlRun(
      "DELETE FROM finance_request_index WHERE request_id = ? AND module_key IN ('pharmacy_licenses','pharmacy_license')",
      [id]
    )
    this._sqlRun('DELETE FROM pharmacy_licenses WHERE id = ?', [id])
    this._addToSyncQueue('pharmacy_licenses', 'delete', id, {})
    this._saveSqlite()
    return { success: true }
  }

  async clearFinanceRequests() {
    if (!this.sqlite) return { success: false, error: 'غير متاح' }
    this._sqlRun('DELETE FROM finance_request_index')
    this._sqlRun('DELETE FROM finance_payment_transactions')
    this._sqlRun('DELETE FROM finance_expense_transactions')
    this._sqlRun(
      "DELETE FROM sync_queue WHERE tbl IN ('finance_request_index','finance_payment_transactions','finance_expense_transactions')",
    )
    this._saveSqlite()
    return { success: true }
  }

  _roundMoney(n) {
    return Math.round(parseFloat(n || 0) * 100) / 100
  }

  getProductStockAvailable(productId, branchFilter) {
    if (!this.sqlite) return 0
    const cond = []
    const params = [productId]
    if (branchFilter) {
      cond.push('(branch IS NULL OR branch = ?)')
      params.push(branchFilter)
    }
    const w = cond.length ? ' AND ' + cond.join(' AND ') : ''
    const row = this._sqlGet(
      `SELECT IFNULL(SUM(qty_remaining), 0) as q FROM inventory_lots WHERE product_id = ? AND qty_remaining > 0${w}`,
      params
    )
    return this._roundMoney(row?.q || 0)
  }

  _getFifoHeadUnitPurchasePrice(productId, branchFilter) {
    const cond = ['product_id = ?', 'qty_remaining > ?']
    const params = [productId, 0]
    if (branchFilter) {
      cond.push('(branch IS NULL OR branch = ?)')
      params.push(branchFilter)
    }
    const lot = this._sqlGet(
      `SELECT unit_purchase_price FROM inventory_lots WHERE ${cond.join(' AND ')} ORDER BY lot_date ASC, created_at ASC, id ASC LIMIT 1`,
      params
    )
    return lot ? this._roundMoney(lot.unit_purchase_price) : 0
  }

  _getProductStockCost(productId, branchFilter) {
    const cond = ['product_id = ?', 'qty_remaining > ?']
    const params = [productId, 0]
    if (branchFilter) {
      cond.push('(branch IS NULL OR branch = ?)')
      params.push(branchFilter)
    }
    const row = this._sqlGet(
      `SELECT IFNULL(SUM(qty_remaining), 0) as q, IFNULL(SUM(qty_remaining * unit_purchase_price), 0) as tc FROM inventory_lots WHERE ${cond.join(' AND ')}`,
      params
    )
    const q = this._roundMoney(row?.q || 0)
    const tc = this._roundMoney(row?.tc || 0)
    const fifoHead = this._getFifoHeadUnitPurchasePrice(productId, branchFilter)
    return { qty_on_hand: q, total_cost_value: tc, fifo_head_unit_purchase: fifoHead }
  }

  async getFifoCostForQuantity(productId, qty, branchFilter = null) {
    if (!this.sqlite) return { ok: false, fifo_cost: 0, error: 'غير متاح' }
    const q = this._roundMoney(qty)
    if (!(q > 0)) return { ok: true, fifo_cost: 0 }
    const alloc = this._allocateFifoForLine(productId, q, branchFilter)
    if (!alloc.ok) return { ok: false, fifo_cost: 0, error: alloc.error || 'الكمية أكبر من المتاح' }
    return { ok: true, fifo_cost: alloc.totalCost }
  }

  async getInventoryProducts(search = '', branchFilter = null) {
    if (!this.sqlite) return []
    const sq = normalizeSearchQuery(search)
    const cond = []
    const params = []
    if (branchFilter) {
      cond.push('(branch IS NULL OR branch = ?)')
      params.push(branchFilter)
    }
    if (sq) {
      cond.push('(name LIKE ? OR IFNULL(sku,\'\') LIKE ?)')
      params.push(`%${sq}%`, `%${sq}%`)
    }
    const where = cond.length ? ' WHERE ' + cond.join(' AND ') : ''
    const rows = this._sqlAll(`SELECT * FROM inventory_products${where} ORDER BY name`, params)
    return rows.map((r) => {
      const cost = this._getProductStockCost(r.id, branchFilter)
      const sale = this._roundMoney(r.default_unit_sale_price ?? 0)
      const total_sale_value = this._roundMoney(cost.qty_on_hand * sale)
      const profit_if_sold_at_list = this._roundMoney(total_sale_value - cost.total_cost_value)
      return {
        ...r,
        default_unit_sale_price: sale,
        qty_on_hand: cost.qty_on_hand,
        fifo_head_unit_purchase: cost.fifo_head_unit_purchase,
        total_cost_value: cost.total_cost_value,
        total_sale_value,
        profit_if_sold_at_list,
      }
    })
  }

  async createInventoryProduct(data = {}) {
    if (!this.sqlite) return { success: false, error: 'غير متاح' }
    const name = (data.name || '').trim()
    if (!name) return { success: false, error: 'اسم المنتج مطلوب' }
    const id = data.id || uuidv4()
    const now = new Date().toISOString()
    const uc = this._userContext(data)
    const defSale = this._roundMoney(data.default_unit_sale_price ?? 0)
    this._sqlRun(
      `INSERT INTO inventory_products (id,name,sku,unit,default_unit_sale_price,branch,created_at,updated_at,created_by_user_id,created_by_username) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [id, name, (data.sku || '').trim() || null, (data.unit || '').trim() || null, defSale, uc.branch, now, now, uc.created_by_user_id, uc.created_by_username]
    )
    this._addToSyncQueue('inventory_products', 'insert', id, {
      id, name, sku: (data.sku || '').trim() || null, unit: (data.unit || '').trim() || null, default_unit_sale_price: defSale, branch: uc.branch,
      created_at: now, updated_at: now, created_by_user_id: uc.created_by_user_id, created_by_username: uc.created_by_username,
    })
    return { success: true, id }
  }

  async updateInventoryProduct(data = {}) {
    if (!this.sqlite) return { success: false, error: 'غير متاح' }
    const id = (data.id || '').trim()
    if (!id) return { success: false, error: 'معرّف المنتج مطلوب' }
    const row = this._sqlGet('SELECT id FROM inventory_products WHERE id = ?', [id])
    if (!row) return { success: false, error: 'المنتج غير موجود' }
    const name = (data.name || '').trim()
    if (!name) return { success: false, error: 'اسم المنتج مطلوب' }
    const now = new Date().toISOString()
    const uc = this._userContext(data)
    const defSale = this._roundMoney(data.default_unit_sale_price ?? 0)
    this._sqlRun(
      `UPDATE inventory_products SET name=?, sku=?, unit=?, default_unit_sale_price=?, branch=?, updated_at=?, created_by_user_id=?, created_by_username=? WHERE id=?`,
      [name, (data.sku || '').trim() || null, (data.unit || '').trim() || null, defSale, uc.branch, now, uc.created_by_user_id, uc.created_by_username, id]
    )
    this._saveSqlite()
    this._addToSyncQueue('inventory_products', 'insert', id, {
      id, name, sku: (data.sku || '').trim() || null, unit: (data.unit || '').trim() || null, default_unit_sale_price: defSale, branch: uc.branch,
      updated_at: now, created_by_user_id: uc.created_by_user_id, created_by_username: uc.created_by_username,
    })
    return { success: true, id }
  }

  async deleteInventoryProduct(data = {}) {
    if (!this.sqlite) return { success: false, error: 'غير متاح' }
    const id = (data.id || '').trim()
    if (!id) return { success: false, error: 'معرّف المنتج مطلوب' }
    const avail = this.getProductStockAvailable(id, null)
    if (avail > 1e-6) return { success: false, error: 'لا يمكن الحذف: يوجد رصيد في المخزن' }
    this._sqlRun('DELETE FROM inventory_lots WHERE product_id = ?', [id], false)
    this._sqlRun('DELETE FROM inventory_products WHERE id = ?', [id], false)
    this._saveSqlite()
    this._addToSyncQueue('inventory_products_delete', 'delete', id, { id })
    return { success: true }
  }

  async getInventoryLots(productId, branchFilter = null) {
    if (!this.sqlite) return []
    const pid = (productId || '').trim()
    if (!pid) return []
    const cond = ['product_id = ?']
    const params = [pid]
    if (branchFilter) {
      cond.push('(branch IS NULL OR branch = ?)')
      params.push(branchFilter)
    }
    return this._sqlAll(`SELECT * FROM inventory_lots WHERE ${cond.join(' AND ')} ORDER BY lot_date DESC, created_at DESC`, params)
  }

  async updateInventoryLot(data = {}) {
    if (!this.sqlite) return { success: false, error: 'غير متاح' }
    const id = (data.id || '').trim()
    if (!id) return { success: false, error: 'معرّف الدفعة مطلوب' }
    const lot = this._sqlGet('SELECT * FROM inventory_lots WHERE id = ?', [id])
    if (!lot) return { success: false, error: 'الدفعة غير موجودة' }
    const qi = this._roundMoney(lot.qty_initial)
    const qr = this._roundMoney(lot.qty_remaining)
    const now = new Date().toISOString()
    const uc = this._userContext(data)
    const lotDate = data.lot_date != null ? String(data.lot_date).slice(0, 10) : lot.lot_date
    const notes = data.notes !== undefined ? ((data.notes || '').trim() || null) : lot.notes
    let unitCost = this._roundMoney(lot.unit_purchase_price)
    if (data.unit_purchase_price !== undefined) {
      if (qr < qi - 1e-6) return { success: false, error: 'لا يمكن تعديل سعر الشراء بعد بيع جزء من الدفعة' }
      unitCost = this._roundMoney(data.unit_purchase_price)
      if (unitCost < 0) return { success: false, error: 'سعر الشراء غير صحيح' }
    }
    let newRem = qr
    if (data.qty_remaining !== undefined) {
      newRem = this._roundMoney(data.qty_remaining)
      if (newRem < 0 || newRem > qi + 1e-6) return { success: false, error: 'الكمية المتبقية غير صحيحة' }
    }
    this._sqlRun(
      `UPDATE inventory_lots SET qty_remaining=?, unit_purchase_price=?, lot_date=?, notes=?, updated_at=?, created_by_user_id=?, created_by_username=? WHERE id=?`,
      [newRem, unitCost, lotDate, notes, now, uc.created_by_user_id, uc.created_by_username, id],
      false
    )
    this._saveSqlite()
    this._addToSyncQueue('inventory_lots_update', 'insert', id, {
      id,
      product_id: lot.product_id,
      qty_initial: qi,
      qty_remaining: newRem,
      unit_purchase_price: unitCost,
      lot_date: lotDate,
      notes,
      branch: lot.branch,
      updated_at: now,
      created_by_user_id: uc.created_by_user_id,
      created_by_username: uc.created_by_username,
    })
    return { success: true, id }
  }

  async deleteInventoryLot(data = {}) {
    if (!this.sqlite) return { success: false, error: 'غير متاح' }
    const id = (data.id || '').trim()
    if (!id) return { success: false, error: 'معرّف الدفعة مطلوب' }
    const lot = this._sqlGet('SELECT * FROM inventory_lots WHERE id = ?', [id])
    if (!lot) return { success: false, error: 'الدفعة غير موجودة' }
    const qi = this._roundMoney(lot.qty_initial)
    const qr = this._roundMoney(lot.qty_remaining)
    if (qr > 1e-6 && qr < qi - 1e-6) return { success: false, error: 'لا يمكن حذف دفعة تم البيع منها جزئياً' }
    this._sqlRun('DELETE FROM inventory_lots WHERE id = ?', [id], false)
    this._saveSqlite()
    this._addToSyncQueue('inventory_lots_delete', 'delete', id, { id })
    return { success: true }
  }

  async createInventoryLot(data = {}) {
    if (!this.sqlite) return { success: false, error: 'غير متاح' }
    const productId = (data.product_id || '').trim()
    if (!productId) return { success: false, error: 'المنتج مطلوب' }
    const p = this._sqlGet('SELECT id FROM inventory_products WHERE id = ?', [productId])
    if (!p) return { success: false, error: 'المنتج غير موجود' }
    let qty = this._roundMoney(data.qty)
    if (!(qty > 0)) return { success: false, error: 'الكمية يجب أن تكون أكبر من صفر' }
    let unitCost = this._roundMoney(data.unit_purchase_price)
    if (!(unitCost >= 0)) return { success: false, error: 'سعر الشراء غير صحيح' }
    const id = data.id || uuidv4()
    const now = new Date().toISOString()
    const lotDate = (data.lot_date || now.slice(0, 10)).slice(0, 10)
    const notes = (data.notes || '').trim() || null
    const uc = this._userContext(data)
    this._sqlRun(
      `INSERT INTO inventory_lots (id,product_id,qty_initial,qty_remaining,unit_purchase_price,lot_date,notes,branch,created_at,updated_at,created_by_user_id,created_by_username) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, productId, qty, qty, unitCost, lotDate, notes, uc.branch, now, now, uc.created_by_user_id, uc.created_by_username]
    )
    this._addToSyncQueue('inventory_lots', 'insert', id, {
      id, product_id: productId, qty, unit_purchase_price: unitCost, lot_date: lotDate, notes, branch: uc.branch,
      created_at: now, updated_at: now, created_by_user_id: uc.created_by_user_id, created_by_username: uc.created_by_username,
    })
    return { success: true, id }
  }

  async createInventorySalePending(data = {}) {
    if (!this.sqlite) return { success: false, error: 'غير متاح' }
    const lines = Array.isArray(data.lines) ? data.lines : []
    if (!lines.length) return { success: false, error: 'أضف سطور للبيع' }
    const branchFilter = data.branch || null
    const saleDate = (data.sale_date || new Date().toISOString().slice(0, 10)).slice(0, 10)
    const paymentMethod = ((data.payment_method || 'cash') + '').toLowerCase()
    const pm = paymentMethod === 'bank' ? 'bank' : 'cash'
    const notes = (data.notes || '').trim() || ''
    const uc = this._userContext(data)

    let totalSale = 0
    const normalized = []
    for (const ln of lines) {
      const productId = (ln.product_id || '').trim()
      if (!productId) return { success: false, error: 'منتج غير صحيح' }
      const p = this._sqlGet('SELECT id FROM inventory_products WHERE id = ?' + (branchFilter ? ' AND (branch IS NULL OR branch = ?)' : ''), branchFilter ? [productId, branchFilter] : [productId])
      if (!p) return { success: false, error: 'منتج غير موجود' }
      let qty = this._roundMoney(ln.qty)
      if (!(qty > 0)) return { success: false, error: 'كمية غير صحيحة' }
      let unitSale = this._roundMoney(ln.unit_sale_price)
      if (!(unitSale >= 0)) return { success: false, error: 'سعر البيع غير صحيح' }
      const avail = this.getProductStockAvailable(productId, branchFilter)
      if (avail + 1e-6 < qty) return { success: false, error: `الكمية المتاحة للمنتج غير كافية (المتاح: ${avail})` }
      const lineTotal = this._roundMoney(qty * unitSale)
      totalSale += lineTotal
      normalized.push({ product_id: productId, qty, unit_sale_price: unitSale, line_total: lineTotal })
    }
    totalSale = this._roundMoney(totalSale)
    if (!(totalSale > 0)) return { success: false, error: 'إجمالي البيع يجب أن يكون أكبر من صفر' }

    const saleId = data.id || uuidv4()
    const now = new Date().toISOString()
    this._sqlRun(
      `INSERT INTO inventory_sales (id,status,total_sale,total_fifo_cost,profit,payment_method,notes,sale_date,branch,created_at,updated_at,created_by_user_id,created_by_username) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [saleId, 'pending', totalSale, 0, 0, pm, notes, saleDate, uc.branch, now, now, uc.created_by_user_id, uc.created_by_username],
      false
    )
    for (const ln of normalized) {
      const lid = uuidv4()
      this._sqlRun(
        `INSERT INTO inventory_sale_lines (id,sale_id,product_id,qty,unit_sale_price,line_total,fifo_cost_total,created_at) VALUES (?,?,?,?,?,?,?,?)`,
        [lid, saleId, ln.product_id, ln.qty, ln.unit_sale_price, ln.line_total, 0, now],
        false
      )
    }
    this._saveSqlite()
    this._addToSyncQueue('inventory_sales_pending', 'insert', saleId, {
      id: saleId,
      lines: normalized,
      payment_method: pm,
      notes,
      sale_date: saleDate,
      branch: uc.branch,
      total_sale: totalSale,
      created_at: now,
      created_by_user_id: uc.created_by_user_id,
      created_by_username: uc.created_by_username,
    })
    return { success: true, id: saleId, total_sale: totalSale }
  }

  getInventoryPendingSync() {
    if (!this.sqlite) return []
    return this._sqlAll("SELECT * FROM sync_queue WHERE tbl IN ('inventory_products','inventory_lots','inventory_lots_update','inventory_products_delete','inventory_lots_delete','inventory_sales_pending') ORDER BY id")
  }

  applyFromServerInventoryFull(payload) {
    if (!this.sqlite || !payload || typeof payload !== 'object') return
    const products = Array.isArray(payload.products) ? payload.products : []
    const lots = Array.isArray(payload.lots) ? payload.lots : []
    const sales = Array.isArray(payload.sales) ? payload.sales : []
    const saleLines = Array.isArray(payload.sale_lines) ? payload.sale_lines : []
    const closings = Array.isArray(payload.daily_closings) ? payload.daily_closings : []
    const ts = (v) => (v ? (typeof v === 'string' ? v : new Date(v).toISOString()) : new Date().toISOString())
    for (const r of products) {
      this._sqlRun(
        `INSERT OR REPLACE INTO inventory_products (id,name,sku,unit,default_unit_sale_price,branch,created_at,updated_at,created_by_user_id,created_by_username) VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [r.id, r.name || '', r.sku || null, r.unit || null, this._roundMoney(r.default_unit_sale_price ?? 0), r.branch ?? null, ts(r.created_at), ts(r.updated_at), r.created_by_user_id ?? null, r.created_by_username ?? null],
        false
      )
    }
    for (const r of lots) {
      this._sqlRun(
        `INSERT OR REPLACE INTO inventory_lots (id,product_id,qty_initial,qty_remaining,unit_purchase_price,lot_date,notes,branch,created_at,updated_at,created_by_user_id,created_by_username) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        [r.id, r.product_id, this._roundMoney(r.qty_initial), this._roundMoney(r.qty_remaining), this._roundMoney(r.unit_purchase_price), r.lot_date || null, r.notes ?? null, r.branch ?? null, ts(r.created_at), ts(r.updated_at), r.created_by_user_id ?? null, r.created_by_username ?? null],
        false
      )
    }
    for (const r of sales) {
      this._sqlRun(
        `INSERT OR REPLACE INTO inventory_sales (id,status,total_sale,total_fifo_cost,profit,payment_method,notes,sale_date,branch,rejection_reason,created_at,updated_at,created_by_user_id,created_by_username) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [r.id, r.status || 'pending', this._roundMoney(r.total_sale), this._roundMoney(r.total_fifo_cost), this._roundMoney(r.profit), r.payment_method || 'cash', r.notes ?? '', r.sale_date || '', r.branch ?? null, r.rejection_reason ?? null, ts(r.created_at), ts(r.updated_at), r.created_by_user_id ?? null, r.created_by_username ?? null],
        false
      )
    }
    for (const r of saleLines) {
      this._sqlRun(
        `INSERT OR REPLACE INTO inventory_sale_lines (id,sale_id,product_id,qty,unit_sale_price,line_total,fifo_cost_total,created_at) VALUES (?,?,?,?,?,?,?,?)`,
        [r.id, r.sale_id, r.product_id, this._roundMoney(r.qty), this._roundMoney(r.unit_sale_price), this._roundMoney(r.line_total), this._roundMoney(r.fifo_cost_total), ts(r.created_at)],
        false
      )
    }
    for (const r of closings) {
      this._sqlRun(
        `INSERT OR REPLACE INTO inventory_daily_closings (id,closing_date,branch,total_sales,total_profit,total_cogs,sales_count,notes,closed_at,created_by_username) VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [r.id, r.closing_date || '', r.branch ?? null, this._roundMoney(r.total_sales), this._roundMoney(r.total_profit), this._roundMoney(r.total_cogs), parseInt(r.sales_count || 0, 10) || 0, r.notes ?? null, r.closed_at ? ts(r.closed_at) : null, r.created_by_username ?? null],
        false
      )
    }
    this._saveSqlite()
  }

  _allocateFifoForLine(productId, qtyNeeded, branchFilter) {
    const cond = ['product_id = ?', 'qty_remaining > ?']
    const params = [productId, 0]
    if (branchFilter) {
      cond.push('(branch IS NULL OR branch = ?)')
      params.push(branchFilter)
    }
    const w = ' WHERE ' + cond.join(' AND ')
    const lots = this._sqlAll(
      `SELECT * FROM inventory_lots${w} ORDER BY lot_date ASC, created_at ASC, id ASC`,
      params
    )
    let remaining = qtyNeeded
    const allocations = []
    let totalCost = 0
    for (const lot of lots) {
      if (remaining <= 1e-9) break
      const qr = this._roundMoney(lot.qty_remaining)
      if (!(qr > 0)) continue
      const take = Math.min(remaining, qr)
      const cost = this._roundMoney(take * this._roundMoney(lot.unit_purchase_price))
      allocations.push({ lotId: lot.id, take, unitCost: this._roundMoney(lot.unit_purchase_price) })
      totalCost += cost
      remaining = this._roundMoney(remaining - take)
    }
    if (remaining > 1e-6) return { ok: false, error: 'رصيد المخزون غير كافٍ عند الاعتماد (تغيّر بعد إنشاء الطلب)' }
    return { ok: true, allocations, totalCost: this._roundMoney(totalCost) }
  }

  async approveInventorySale(saleId) {
    if (!this.sqlite) return { success: false, error: 'غير متاح' }
    const sid = (saleId || '').trim()
    if (!sid) return { success: false, error: 'معرّف البيع غير صحيح' }
    const sale = this._sqlGet('SELECT * FROM inventory_sales WHERE id = ?', [sid])
    if (!sale) return { success: false, error: 'عملية البيع غير موجودة' }
    if (sale.status !== 'pending') return { success: false, error: 'الطلب ليس قيد الانتظار' }
    const branchFilter = sale.branch || null
    const lines = this._sqlAll('SELECT * FROM inventory_sale_lines WHERE sale_id = ? ORDER BY created_at ASC', [sid])
    if (!lines.length) return { success: false, error: 'لا توجد بنود للبيع' }

    let totalFifo = 0
    for (const line of lines) {
      const alloc = this._allocateFifoForLine(line.product_id, this._roundMoney(line.qty), branchFilter)
      if (!alloc.ok) return { success: false, error: alloc.error || 'فشل تخصيص المخزون' }
      const fifoLine = this._roundMoney(alloc.totalCost)
      totalFifo += fifoLine
      this._sqlRun('UPDATE inventory_sale_lines SET fifo_cost_total = ? WHERE id = ?', [fifoLine, line.id], false)
      for (const a of alloc.allocations) {
        const lot = this._sqlGet('SELECT qty_remaining FROM inventory_lots WHERE id = ?', [a.lotId])
        if (!lot) return { success: false, error: 'دفعة مخزون غير موجودة' }
        const newRem = this._roundMoney(this._roundMoney(lot.qty_remaining) - a.take)
        if (newRem < -1e-6) return { success: false, error: 'خطأ في كمية الدفعة' }
        this._sqlRun('UPDATE inventory_lots SET qty_remaining = ?, updated_at = ? WHERE id = ?', [newRem, new Date().toISOString(), a.lotId], false)
      }
    }
    totalFifo = this._roundMoney(totalFifo)
    const totalSale = this._roundMoney(sale.total_sale)
    const profit = this._roundMoney(totalSale - totalFifo)
    this._sqlRun(
      'UPDATE inventory_sales SET status = ?, total_fifo_cost = ?, profit = ?, updated_at = ? WHERE id = ?',
      ['approved', totalFifo, profit, new Date().toISOString(), sid],
      false
    )
    this._saveSqlite()
    return { success: true, total_sale: totalSale, total_fifo_cost: totalFifo, profit }
  }

  async rejectInventorySale(saleId, reason = '') {
    if (!this.sqlite) return { success: false, error: 'غير متاح' }
    const sid = (saleId || '').trim()
    const sale = this._sqlGet('SELECT * FROM inventory_sales WHERE id = ?', [sid])
    if (!sale) return { success: false, error: 'عملية البيع غير موجودة' }
    if (sale.status !== 'pending') return { success: true }
    const r = (reason || '').trim() || 'مرفوض من الماليات'
    this._sqlRun(
      'UPDATE inventory_sales SET status = ?, rejection_reason = ?, updated_at = ? WHERE id = ?',
      ['rejected', r, new Date().toISOString(), sid]
    )
    return { success: true }
  }

  async getInventorySales(status = '', branchFilter = null, dateFrom = '', dateTo = '') {
    if (!this.sqlite) return []
    const cond = []
    const params = []
    if (status && ['pending', 'approved', 'rejected'].includes(status)) {
      cond.push('status = ?')
      params.push(status)
    }
    if (branchFilter) {
      cond.push('(branch IS NULL OR branch = ?)')
      params.push(branchFilter)
    }
    if (dateFrom) {
      cond.push('sale_date >= ?')
      params.push(dateFrom.slice(0, 10))
    }
    if (dateTo) {
      cond.push('sale_date <= ?')
      params.push(dateTo.slice(0, 10))
    }
    const where = cond.length ? ' WHERE ' + cond.join(' AND ') : ''
    return this._sqlAll(`SELECT * FROM inventory_sales${where} ORDER BY created_at DESC`, params)
  }

  async getInventorySalesWithLines(status = '', branchFilter = null, dateFrom = '', dateTo = '') {
    if (!this.sqlite) return []
    const sales = await this.getInventorySales(status, branchFilter, dateFrom, dateTo)
    const out = []
    for (const s of sales) {
      const lines = await this.getInventorySaleLines(s.id)
      out.push({
        ...s,
        lines: (lines || []).map((l) => ({
          id: l.id,
          product_id: l.product_id,
          product_name: l.product_name || '',
          qty: this._roundMoney(l.qty),
          unit_sale_price: this._roundMoney(l.unit_sale_price),
          line_total: this._roundMoney(l.line_total),
          fifo_cost_total: this._roundMoney(l.fifo_cost_total),
        })),
      })
    }
    return out
  }

  async getInventoryDayProductTotals(dateStr, branchFilter = null) {
    if (!this.sqlite) return []
    const d = (dateStr || '').slice(0, 10)
    if (!d) return []
    const cond = ['s.status = ?', 's.sale_date = ?']
    const params = ['approved', d]
    if (branchFilter) {
      cond.push('(s.branch IS NULL OR s.branch = ?)')
      params.push(branchFilter)
    }
    const w = ' WHERE ' + cond.join(' AND ')
    const rows = this._sqlAll(
      `SELECT sl.product_id,
        IFNULL(MAX(p.name), '') as product_name,
        IFNULL(SUM(sl.qty), 0) as qty,
        IFNULL(SUM(sl.line_total), 0) as line_total,
        IFNULL(SUM(sl.fifo_cost_total), 0) as fifo_cost_total
      FROM inventory_sale_lines sl
      INNER JOIN inventory_sales s ON s.id = sl.sale_id
      LEFT JOIN inventory_products p ON p.id = sl.product_id
      ${w}
      GROUP BY sl.product_id
      ORDER BY product_name`,
      params
    )
    return rows.map((r) => ({
      product_id: r.product_id,
      product_name: r.product_name || '',
      qty: this._roundMoney(r.qty),
      line_total: this._roundMoney(r.line_total),
      fifo_cost_total: this._roundMoney(r.fifo_cost_total),
    }))
  }

  async getInventorySaleLines(saleId) {
    if (!this.sqlite) return []
    return this._sqlAll(
      `SELECT sl.*, p.name as product_name FROM inventory_sale_lines sl LEFT JOIN inventory_products p ON p.id = sl.product_id WHERE sl.sale_id = ? ORDER BY sl.created_at ASC`,
      [saleId]
    )
  }

  async createInventoryDailyClosing(data = {}) {
    if (!this.sqlite) return { success: false, error: 'غير متاح' }
    const closingDate = (data.closing_date || '').slice(0, 10)
    if (!closingDate) return { success: false, error: 'حدد تاريخ التقفيل' }
    const branchFilter = data.branch || null
    const uc = this._userContext(data)
    const dup = this._sqlGet(
      'SELECT id FROM inventory_daily_closings WHERE closing_date = ? AND IFNULL(branch,\'\') = IFNULL(?, \'\')',
      [closingDate, branchFilter]
    )
    if (dup) return { success: false, error: 'يوجد تقفيل لهذا اليوم مسبقاً' }

    const cond = ['status = ?', 'sale_date = ?']
    const params = ['approved', closingDate]
    if (branchFilter) {
      cond.push('(branch IS NULL OR branch = ?)')
      params.push(branchFilter)
    }
    const w = ' WHERE ' + cond.join(' AND ')
    const agg = this._sqlGet(
      `SELECT COUNT(*) as c, IFNULL(SUM(total_sale),0) as ts, IFNULL(SUM(profit),0) as tp, IFNULL(SUM(total_fifo_cost),0) as tc FROM inventory_sales${w}`,
      params
    )
    const id = uuidv4()
    const now = new Date().toISOString()
    this._sqlRun(
      `INSERT INTO inventory_daily_closings (id,closing_date,branch,total_sales,total_profit,total_cogs,sales_count,notes,closed_at,created_by_username) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [
        id,
        closingDate,
        uc.branch,
        this._roundMoney(agg?.ts || 0),
        this._roundMoney(agg?.tp || 0),
        this._roundMoney(agg?.tc || 0),
        parseInt(agg?.c || 0, 10) || 0,
        (data.notes || '').trim() || null,
        now,
        uc.created_by_username,
      ]
    )
    return { success: true, id }
  }

  async getInventoryDailyClosings(branchFilter = null) {
    if (!this.sqlite) return []
    const cond = []
    const params = []
    if (branchFilter) {
      cond.push('(branch IS NULL OR branch = ?)')
      params.push(branchFilter)
    }
    const where = cond.length ? ' WHERE ' + cond.join(' AND ') : ''
    return this._sqlAll(`SELECT * FROM inventory_daily_closings${where} ORDER BY closing_date DESC, closed_at DESC`, params)
  }
}

module.exports = Database
