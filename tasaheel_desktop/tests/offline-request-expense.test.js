// Approving a withdrawal linked to a request, offline, takes the money from the treasury once.
// Runs the real dataApi (through vite) against the real offline database.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const Module = require('node:module')

const load = Module._load
Module._load = function (name, ...rest) {
  if (name === 'electron-store') return class { get() {} set() {} }
  return load.call(this, name, ...rest)
}
const Database = require('../electron/database.js')

test('offline approval of a request withdrawal is recorded once', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'exp-'))
  const db = new Database(path.join(dir, 't.db'))
  const { createServer } = await import('vite')
  const vite = await createServer({ configFile: false, root: path.join(__dirname, '..'), logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } })
  const store = {}
  global.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v) }, removeItem: (k) => { delete store[k] } }
  global.window = {
    electronAPI: {
      syncIsOnline: async () => false,
      dbInitFailed: async () => false,
      dbAddFinanceExpense: (...a) => db.addFinanceExpense(...a),
      dbCreateTreasuryTransaction: (d) => db.createTreasuryTransaction(d),
    },
  }
  try {
    await db._initSqlite()
    const { approvePendingTreasuryRequest } = await vite.ssrLoadModule('/src/api/dataApi.js')
    db._sqlRun("INSERT INTO finance_request_index (request_id,module_key,title,price,paid_amount,remaining_amount) VALUES ('r1','legal_consultation','t',1000,0,1000)")
    for (const payment_method of ['cash', 'bank']) {
      await db.createTreasuryTransaction({ transaction_type: 'deposit', amount: 500, payment_method })
    }
    const withdrawal = (payment_method, amount) => approvePendingTreasuryRequest({
      id: `p-${payment_method}-${amount}`, type: 'withdrawal', amount, payment_method,
      linked_module_key: 'legal_consultation', linked_request_id: 'r1', expense_item: 'رسوم',
    })
    const totals = async () => {
      const s = await db.getTreasurySummary(null)
      return [s.total_cash, s.total_bank]
    }

    assert.ok((await withdrawal('cash', 80)).success)
    assert.deepStrictEqual(await totals(), [420, 500])
    assert.ok((await withdrawal('bank', 100)).success)
    assert.deepStrictEqual(await totals(), [420, 400])
    // a withdrawal the treasury can't cover is refused, not recorded without money
    assert.ok(!(await withdrawal('cash', 5000)).success)
    assert.deepStrictEqual(await totals(), [420, 400])
  } finally {
    await vite.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
