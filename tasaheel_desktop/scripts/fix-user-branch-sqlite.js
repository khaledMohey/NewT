/**
 * تحديث فرع حركات مستخدم معيّن في SQLite المحلي.
 * node scripts/fix-user-branch-sqlite.js --username="امنيه ماهر" --branch=giza --yes
 */
const path = require('path')
const os = require('os')
const fs = require('fs')

const TABLES = [
  'treasury_transactions',
  'finance_payment_transactions',
  'finance_expense_transactions',
  'finance_request_index',
  'employee_accounts_profiles',
  'employee_custody_accounts',
  'employee_custody_movements',
  'employee_custody_records',
]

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
  const userArg = args.find((a) => a.startsWith('--username='))
  const branchArg = args.find((a) => a.startsWith('--branch='))
  const dbArg = args.find((a) => a.startsWith('--db='))
  const username = userArg ? userArg.slice(11) : 'امنيه ماهر'
  const branch = branchArg ? branchArg.slice(9) : 'giza'
  const sqlitePath = dbArg ? dbArg.slice(5) : defaultDbPath()

  if (!yes) {
    console.error('أضف --yes')
    process.exit(1)
  }
  if (!fs.existsSync(sqlitePath)) {
    console.log('SQLite غير موجود:', sqlitePath)
    return
  }

  const Database = require(path.join(__dirname, '..', 'electron', 'database.js'))
  const db = new Database(sqlitePath)
  await db.init()

  let total = 0
  for (const table of TABLES) {
    try {
      const before = db._sqlGet(`SELECT COUNT(1) AS c FROM ${table} WHERE created_by_username = ?`, [username])
      db._sqlRun(
        `UPDATE ${table} SET branch = ? WHERE created_by_username = ? AND (branch IS NULL OR branch = '' OR branch != ?)`,
        [branch, username, branch],
        false,
      )
      const after = db._sqlGet(`SELECT COUNT(1) AS c FROM ${table} WHERE created_by_username = ? AND branch = ?`, [username, branch])
      const n = parseInt(after?.c || 0, 10)
      if (n) console.log(`${table}: ${n} row(s) on branch ${branch} (was ${before?.c || 0} total by user)`)
      total += n
    } catch (e) {
      console.log(`${table}: skip (${String(e.message || e).slice(0, 60)})`)
    }
  }
  db._saveSqlite()
  console.log(`done — ${total} rows matched user on ${branch}`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
