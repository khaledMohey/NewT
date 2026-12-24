// When must a sync cycle download everything, and when only what changed?
const test = require('node:test')
const assert = require('node:assert')
const { createPullPlanner, FULL_PULL_EVERY_MS } = require('../electron/syncState')

test('pulls everything unless the server can say exactly what changed', async () => {
  let t = 0
  const plan = createPullPlanner(() => t)
  let asked
  const run = (state, extra) => plan({ key: 'k', hasPendingWrites: false, fetchState: async (c) => { asked = c; if (!state) throw new Error('404'); return state }, ...extra })

  let p = await run({ full: true, cursor: 10, changed: [] })
  assert.ok(p.full && asked === null)
  p = await run({ full: false, cursor: 11, changed: ['treasury'] })
  assert.ok(asked === null, 'cursor is only saved after commit')
  p = await run({ full: true, cursor: 12, changed: [] })
  p.commit()

  p = await run({ full: false, cursor: 13, changed: ['treasury'] })
  assert.deepStrictEqual([asked, p.full, p.wants('treasury'), p.wants('licenses')], [12, false, true, false])
  p.commit()

  for (const extra of [{ hasPendingWrites: true }, { force: true }, { key: 'other user' }]) {
    assert.ok((await run({ full: false, cursor: 14, changed: [] }, extra)).full, JSON.stringify(extra))
  }
  assert.ok((await run(null)).full, 'old server')
  t = FULL_PULL_EVERY_MS
  assert.ok((await run({ full: false, cursor: 15, changed: [] })).full, 'hourly reconcile')
})
