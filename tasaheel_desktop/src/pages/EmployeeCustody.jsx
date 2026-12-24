import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import BranchFilter from '../components/BranchFilter'
import CustodyIssueForm from '../components/custody/CustodyIssueForm'
import CustodySettleModal from '../components/custody/CustodySettleModal'
import {
  getEmployeeCustodyAccounts,
  getEmployeeCustodyMovements,
} from '../api/dataApi'
import { printHtmlDocument } from '../utils/openHtmlDocument'
import { akTechCreditHtml } from '../utils/akTechBrand'
import { formatMoneyDisplay } from '../utils/numberFormat'

const movementTypeLabel = (t) =>
  t === 'issue' ? 'صرف' : t === 'return' ? 'رد عهدة' : t === 'settlement' ? 'تسوية' : t || '—'

const buildCustodyPrintHtml = (account, movements) => {
  const rows = (movements || [])
    .map(
      (m) => `<tr>
        <td>${movementTypeLabel(m.movement_type)}</td>
        <td>${formatMoneyDisplay(Number(m.amount || 0))}</td>
        <td>${m.movement_date || '—'}</td>
        <td>${m.purpose || m.settlement_notes || '—'}</td>
      </tr>`,
    )
    .join('')
  return `<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>كشف عهدة — ${account?.employee_name || ''}</title>
<style>body{font-family:Tahoma,sans-serif;padding:16px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #ccc;padding:6px;text-align:right}th{background:#f5f5f5}</style></head>
<body><h2>كشف عهدة — ${account?.employee_name || ''}</h2>
<p>الرصيد القائم: <strong>${formatMoneyDisplay(Number(account?.balance || 0))}</strong> — إجمالي مُصرف: ${formatMoneyDisplay(Number(account?.total_issued || 0))} — إجمالي مُسوّى: ${formatMoneyDisplay(Number(account?.total_settled || 0))}</p>
<table><thead><tr><th>النوع</th><th>المبلغ</th><th>التاريخ</th><th>البيان</th></tr></thead><tbody>${rows || '<tr><td colspan="4">لا حركات</td></tr>'}</tbody></table>
${akTechCreditHtml({ logoHeight: 30, fontSize: 11, marginTop: 12 })}
</body></html>`
}

const EmployeeCustody = () => {
  const [branchFilter, setBranchFilter] = useState(null)
  const [tab, setTab] = useState('open')
  const [accounts, setAccounts] = useState([])
  const [loading, setLoading] = useState(false)
  const [expandedId, setExpandedId] = useState('')
  const [movementsByAccount, setMovementsByAccount] = useState({})
  const [loadingMovements, setLoadingMovements] = useState('')
  const [settleModal, setSettleModal] = useState({ open: false, account: null })
  const [showIssueForm, setShowIssueForm] = useState(false)

  const loadAccounts = useCallback(async () => {
    setLoading(true)
    try {
      const list = await getEmployeeCustodyAccounts({ branchFilter, status: tab })
      setAccounts(Array.isArray(list) ? list : [])
    } catch {
      setAccounts([])
    } finally {
      setLoading(false)
    }
  }, [branchFilter, tab])

  useEffect(() => {
    loadAccounts()
  }, [loadAccounts])

  const openTotal = useMemo(
    () => accounts.filter((a) => (a.status || 'open') === 'open').reduce((s, a) => s + Number(a.balance || 0), 0),
    [accounts],
  )

  const loadMovements = async (accountId) => {
    if (!accountId) return
    setLoadingMovements(accountId)
    try {
      const list = await getEmployeeCustodyMovements(accountId)
      setMovementsByAccount((prev) => ({ ...prev, [accountId]: Array.isArray(list) ? list : [] }))
    } finally {
      setLoadingMovements('')
    }
  }

  const toggleExpand = async (accountId) => {
    if (expandedId === accountId) {
      setExpandedId('')
      return
    }
    setExpandedId(accountId)
    if (!movementsByAccount[accountId]) await loadMovements(accountId)
  }

  const handlePrint = async (account) => {
    let movements = movementsByAccount[account.id]
    if (!movements) {
      movements = await getEmployeeCustodyMovements(account.id)
      setMovementsByAccount((prev) => ({ ...prev, [account.id]: movements || [] }))
    }
    printHtmlDocument(buildCustodyPrintHtml(account, movements))
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h1 className="text-2xl font-bold text-white">عهد الموظفين</h1>
              <p className="text-slate-400 text-sm mt-1">
                صرف العهدة يخصم من الخزنة — التسوية تُصفّر رصيد الموظف بدون رجوع فلوس للخزنة.
              </p>
            </div>
            <div className="flex gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setShowIssueForm((v) => !v)}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium"
              >
                {showIssueForm ? 'إخفاء نموذج الصرف' : '+ صرف عهدة'}
              </button>
              <Link
                to="/finances"
                className="px-4 py-2 rounded-xl bg-slate-700/50 hover:bg-slate-600 text-slate-200 text-sm border border-slate-600/50"
              >
                ← الماليات
              </Link>
            </div>
          </div>

          <div className="mb-4">
            <BranchFilter value={branchFilter} onChange={setBranchFilter} />
          </div>

          {showIssueForm && (
            <div className="mb-6">
              <CustodyIssueForm
                branchFilter={branchFilter}
                onSuccess={() => {
                  setTab('open')
                  loadAccounts()
                }}
              />
            </div>
          )}

          <div className="flex flex-wrap gap-2 mb-4">
            <button
              type="button"
              onClick={() => setTab('open')}
              className={`px-4 py-2 rounded-xl text-sm font-medium ${tab === 'open' ? 'bg-amber-600 text-white' : 'bg-slate-700/50 text-slate-300'}`}
            >
              عهد قائمة
            </button>
            <button
              type="button"
              onClick={() => setTab('closed')}
              className={`px-4 py-2 rounded-xl text-sm font-medium ${tab === 'closed' ? 'bg-emerald-600 text-white' : 'bg-slate-700/50 text-slate-300'}`}
            >
              مُسوّاة / مغلقة
            </button>
          </div>

          {tab === 'open' && (
            <div className="mb-4 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-100 text-sm">
              إجمالي العهد القائمة: <span className="font-bold">{formatMoneyDisplay(openTotal)}</span> جنيه
            </div>
          )}

          {loading ? (
            <p className="text-slate-400">جاري التحميل...</p>
          ) : accounts.length === 0 ? (
            <p className="text-slate-500">لا توجد حسابات عهدة في هذه القائمة</p>
          ) : (
            <div className="space-y-3">
              {accounts.map((acc) => {
                const expanded = expandedId === acc.id
                const movements = movementsByAccount[acc.id] || []
                return (
                  <div key={acc.id} className="rounded-xl bg-slate-900/40 border border-white/10 overflow-hidden">
                    <div className="p-4 flex flex-wrap items-center justify-between gap-3">
                      <button type="button" onClick={() => toggleExpand(acc.id)} className="text-right min-w-0 flex-1">
                        <p className="font-bold text-white">{acc.employee_name || '—'}</p>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1 text-sm">
                          <span className="text-cyan-300 font-medium">رصيد: {formatMoneyDisplay(Number(acc.balance || 0))}</span>
                          <span className="text-slate-400">مُصرف: {formatMoneyDisplay(Number(acc.total_issued || 0))}</span>
                          <span className="text-slate-400">مُسوّى: {formatMoneyDisplay(Number(acc.total_settled || 0))}</span>
                          <span className="text-xs text-slate-500">فتح: {acc.opened_at || '—'}</span>
                        </div>
                      </button>
                      <div className="flex gap-2 flex-wrap shrink-0">
                        {(acc.status || 'open') === 'open' && Number(acc.balance || 0) > 0 && (
                          <button
                            type="button"
                            onClick={() => setSettleModal({ open: true, account: acc })}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600/80 hover:bg-emerald-600 text-white text-sm"
                          >
                            تسوية
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handlePrint(acc)}
                          className="px-3 py-1.5 rounded-lg bg-slate-600/70 hover:bg-slate-600 text-white text-sm"
                        >
                          طباعة
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleExpand(acc.id)}
                          className="px-3 py-1.5 rounded-lg bg-slate-700/70 text-slate-200 text-sm"
                        >
                          {expanded ? 'إخفاء الحركات' : 'الحركات'}
                        </button>
                      </div>
                    </div>
                    {expanded && (
                      <div className="border-t border-white/10 p-4 bg-slate-950/30">
                        {loadingMovements === acc.id ? (
                          <p className="text-slate-400 text-sm">جاري تحميل الحركات...</p>
                        ) : movements.length === 0 ? (
                          <p className="text-slate-500 text-sm">لا حركات</p>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full text-sm text-right">
                              <thead>
                                <tr className="text-slate-400 border-b border-slate-700">
                                  <th className="py-2 px-2">النوع</th>
                                  <th className="py-2 px-2">المبلغ</th>
                                  <th className="py-2 px-2">التاريخ</th>
                                  <th className="py-2 px-2">البيان</th>
                                  <th className="py-2 px-2">خزنة</th>
                                </tr>
                              </thead>
                              <tbody>
                                {movements.map((m) => (
                                  <tr key={m.id} className="border-b border-slate-800/80 text-slate-200">
                                    <td className="py-2 px-2">
                                      <span className={m.movement_type === 'issue' ? 'text-rose-300' : 'text-emerald-300'}>
                                        {movementTypeLabel(m.movement_type)}
                                      </span>
                                    </td>
                                    <td className="py-2 px-2 font-medium">{formatMoneyDisplay(Number(m.amount || 0))}</td>
                                    <td className="py-2 px-2">{m.movement_date || '—'}</td>
                                    <td className="py-2 px-2">{m.purpose || m.settlement_notes || '—'}</td>
                                    <td className="py-2 px-2 text-xs text-slate-500">
                                      {m.treasury_transaction_id ? String(m.treasury_transaction_id).slice(0, 8) : '—'}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>

      <CustodySettleModal
        open={settleModal.open}
        account={settleModal.account}
        branchFilter={branchFilter}
        onClose={() => setSettleModal({ open: false, account: null })}
        onSuccess={() => {
          setExpandedId('')
          loadAccounts()
        }}
      />
    </div>
  )
}

export default EmployeeCustody
