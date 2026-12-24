// Every "INSERT ... (columns) VALUES (?, ...)" must have one value per column, or that table never syncs.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

test('insert statements have as many values as columns', () => {
  const src = fs.readFileSync(path.join(__dirname, '../electron/database.js'), 'utf8')
  const inserts = [...src.matchAll(/INSERT(?: OR \w+)? INTO (\w+) \(([\w\s,]+)\)\s*VALUES \(([^()]*)\)/g)]
  assert.ok(inserts.length > 50, `only ${inserts.length} statements found`)
  const bad = inserts.filter(([, , cols, vals]) => /^[?\s,]+$/.test(vals) && cols.split(',').length !== vals.split(',').length)
  assert.deepStrictEqual(bad.map(([, t, c, v]) => `${t}: ${c.split(',').length} columns, ${v.split(',').length} values`), [])
})
