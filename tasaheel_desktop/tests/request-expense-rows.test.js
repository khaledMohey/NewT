const fs = require('fs')
const path = require('path')
const assert = require('assert')

;(async () => {
  const code = fs.readFileSync(path.join(__dirname, '../src/utils/requestExpenseRows.js'), 'utf8')
  const { excludeRequestExpenseRows } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))
  const treasury = [
    { notes: 'مصروف طلب marketing_order/r1 — بند', amount: 80 },
    { notes: 'مصروف طلب marketing_order/r1 — بند', amount: 80 },
    { notes: 'إيجار', amount: 50 },
  ]
  const one = excludeRequestExpenseRows(treasury, [{ request_id: 'r1', amount: 80 }, { request_id: 'r2', amount: 5 }])
  assert.deepStrictEqual(one.rows.map((r) => r.amount), [80, 50])
  assert.deepStrictEqual(one.unmatched.map((r) => r.request_id), ['r2'])
  console.log('request expense rows OK')
})().catch((e) => { console.error(e); process.exit(1) })
