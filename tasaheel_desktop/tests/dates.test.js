// Run: node --test tests/dates.test.js   (in-memory SQLite only, no server, no user data)
process.env.TZ = 'Africa/Cairo'
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const Module = require('module')

const load = Module._load
Module._load = function (request, ...rest) {
  if (request === 'electron-store') return class { get() {} set() {} }
  return load.call(this, request, ...rest)
}
const Database = require('../electron/database')

// 22:30 UTC on 24 Dec is already 00:30 on 25 Dec in Egypt.
const AFTER_MIDNIGHT = '2026-12-24T22:30:00.123456+00:00'

const cases = (localDate) => {
  assert.equal(localDate(AFTER_MIDNIGHT), '2026-12-25')
  assert.equal(localDate('2026-07-24T21:30:00Z'), '2026-07-25') // summer, +3
  assert.equal(localDate(new Date(2026, 0, 1)), '2026-01-01') // local midnight stays on its day
  assert.equal(localDate('2026-03-10'), '2026-03-10')
  assert.equal(localDate(''), '')
  assert.equal(localDate(null), '')
  assert.equal(localDate('غير محدد'), 'غير محدد')
}

test('localDate: Electron copy', () => cases(require('../electron/localDate').localDate))

test('localDate: React copy', async () => {
  const code = fs.readFileSync(path.join(__dirname, '../src/utils/localDate.js'), 'utf8')
  const mod = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))
  cases(mod.localDate)
})

async function freshDb() {
  const SQL = await require('sql.js')()
  const db = Object.create(Database.prototype)
  db.sqlite = new SQL.Database()
  db._saveSqlite = () => {}
  db._ensureSqliteTables()
  return db
}

const CREATED = '2026-01-05T08:00:00.000001+00:00'
const UPDATED = AFTER_MIDNIGHT

test('server sync keeps created_at and updated_at as sent', async () => {
  const db = await freshDb()
  const row = { id: 'a', created_at: CREATED, updated_at: UPDATED, client_name: 'x', establishment_name: 'x' }
  db.applyFromServerCustomers([row])
  db.applyFromServerEstablishments([row])
  db.applyFromServerPharmacyLicenses([row])
  db.applyFromServerFinanceRequests([{ ...row, module_key: 'm', request_id: 'r' }])
  for (const table of ['customers', 'establishments', 'pharmacy_licenses', 'finance_request_index']) {
    const saved = db._sqlGet(`SELECT created_at, updated_at FROM ${table} WHERE id = ?`, ['a'])
    assert.deepEqual({ ...saved }, { created_at: CREATED, updated_at: UPDATED }, table)
  }
})

test('pulling the same rows twice changes nothing and queues nothing', async () => {
  const db = await freshDb()
  const row = { id: 'a', created_at: CREATED, updated_at: UPDATED, client_name: 'x' }
  db.applyFromServerCustomers([row])
  const first = JSON.stringify(db._sqlAll('SELECT * FROM customers'))
  db.applyFromServerCustomers([row])
  assert.equal(JSON.stringify(db._sqlAll('SELECT * FROM customers')), first)
  assert.equal(db._sqlAll('SELECT * FROM sync_queue').length, 0)
})

const columns = (db) => Object.fromEntries(db._sqlAll("SELECT name FROM sqlite_master WHERE type = 'table'")
  .map(({ name }) => [name, db._sqlAll(`PRAGMA table_info(${name})`).map((c) => c.name)]))

test('a brand-new database is complete on its first launch', async () => {
  const db = await freshDb()
  const first = columns(db)
  db._ensureSqliteTables()
  assert.deepEqual(first, columns(db))
})
