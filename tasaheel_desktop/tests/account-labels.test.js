const fs = require('fs')
const path = require('path')
const assert = require('assert')

;(async () => {
  const code = fs.readFileSync(path.join(__dirname, '../src/utils/paymentMethods.js'), 'utf8')
  const m = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))
  m.rememberAccountNames([{ code: 'a1', name: 'محفظة' }])
  assert.strictEqual(m.accountMethodLabel('a1'), 'محفظة')
  assert.strictEqual(m.accountMethodLabel('a1_to_cash'), 'محفظة -> كاش')
  assert.strictEqual(m.accountMethodLabel('cash_to_bank'), null)
  assert.strictEqual(m.accountMethodLabel('bank'), null)
  console.log('account labels OK')
})().catch((e) => { console.error(e); process.exit(1) })
