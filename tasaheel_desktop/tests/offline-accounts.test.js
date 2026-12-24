// The offline database keeps each extra account's money apart from cash and bank.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const Module = require('node:module')

// database.js needs electron-store only for app settings.
const load = Module._load
Module._load = function (name, ...rest) {
  if (name === 'electron-store') return class { get() {} set() {} }
  return load.call(this, name, ...rest)
}
const Database = require('../electron/database.js')

test('offline treasury, payments and closing by account', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acc-'))
  const db = new Database(path.join(dir, 't.db'))
  try {
    await db._initSqlite()
    db.savePaymentAccounts([
      { code: 'cash', name: 'كاش', builtin: true, active: true },
      { code: 'a1', name: 'محفظة', builtin: false, active: true },
    ])
    const add = (o) => db.createTreasuryTransaction({ transaction_type: 'deposit', created_by_username: 'u', ...o })
    const summary = () => db.getTreasurySummary(null)

    assert.ok((await add({ amount: 1000, payment_method: 'cash' })).success)
    assert.ok((await add({ amount: 500, payment_method: 'a1' })).success)
    let s = await summary()
    assert.deepStrictEqual([s.total_cash, s.total_bank, s.accounts.a1, s.current_balance], [1000, 0, 500, 1500])

    // account money can't be spent as cash, and an account can't be overdrawn
    assert.ok(!(await add({ transaction_type: 'expense', amount: 1200, payment_method: 'cash' })).success)
    assert.ok(!(await add({ transaction_type: 'expense', amount: 600, payment_method: 'a1' })).success)
    assert.ok((await add({ transaction_type: 'expense', amount: 100, payment_method: 'a1' })).success)

    assert.ok(!(await add({ transaction_type: 'transfer', amount: 900, payment_method: 'transfer:a1->cash' })).success)
    assert.ok((await add({ transaction_type: 'transfer', amount: 150, payment_method: 'transfer:a1->bank' })).success)
    s = await summary()
    assert.deepStrictEqual([s.total_cash, s.total_bank, s.accounts.a1, s.current_balance], [1000, 150, 250, 1400])

    // a movement from the server keeps its account
    db.upsertTreasuryFromBackend([{ id: 'srv', transaction_type: 'deposit', amount: 50, payment_method: 'a1' }])
    assert.strictEqual((await summary()).accounts.a1, 300)

    const list = await db.getPaymentAccounts(null)
    assert.deepStrictEqual(list.map((a) => [a.code, a.balance]), [['cash', undefined], ['a1', 300]])

    const report = await db.getEmployeeClosingReport({ username: 'u' })
    assert.deepStrictEqual(report.money_accounts, { a1: 'محفظة' })
    assert.strictEqual(report.totals.accounts['محفظة'], 500)
    assert.strictEqual(report.selected.accounts['محفظة'], 500)
    assert.strictEqual(report.totals.payments_cash_total, 1000)
    assert.strictEqual(report.totals.payments_bank_total, 0)

    // a client payment into the account and a request cost paid out of it
    db._sqlRun("INSERT INTO finance_request_index (request_id,module_key,title,price,paid_amount,remaining_amount) VALUES ('r1','legal_consultation','t',1000,0,1000)")
    assert.ok((await db.addFinancePayment('legal_consultation', 'r1', { amount: 200, payment_method: 'a1' })).success)
    assert.strictEqual((await summary()).accounts.a1, 500)
    assert.ok((await db.addFinanceExpense('legal_consultation', 'r1', { amount: 80, expense_item: 'رسوم', payment_method: 'a1' })).success)
    s = await summary()
    assert.deepStrictEqual([s.accounts.a1, s.total_cash, s.total_bank], [420, 1000, 150])
    assert.ok(!(await db.addFinanceExpense('legal_consultation', 'r1', { amount: 9999, expense_item: 'x', payment_method: 'a1' })).success)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
