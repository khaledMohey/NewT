import { useEffect, useMemo, useState } from 'react'
import {
  adjustCustodyRemainderToTreasury,
  getEmployeeCustodyMovements,
  settleEmployeeCustody,
} from '../../api/dataApi'
import { useToast } from '../../contexts/ToastContext'
import { formatMoneyDisplay } from '../../utils/numberFormat'
import { todayLocal } from '../../utils/localDate'

const todayIso = () => todayLocal()

const CustodySettleModal = ({ open, account, branchFilter, onClose, onSuccess }) => {
  const { showToast } = useToast()
  const [saving, setSaving] = useState(false)
  const [settlementType, setSettlementType] = useState('full')
  const [amount, setAmount] = useState('')
  const [settlementNotes, setSettlementNotes] = useState('')
  const [settlementDate, setSettlementDate] = useState(todayIso())
  const [movements, setMovements] = useState([])
  const [remainderPrompt, setRemainderPrompt] = useState(null)

  const balance = Number(account?.balance || 0)

  const totalReturned = useMemo(
    () =>
      (movements || [])
        .filter((m) => m.movement_type === 'return')
        .reduce((s, m) => s + Number(m.amount || 0), 0),
    [movements],
  )

  const totalIssued = Number(account?.total_issued || 0)

  useEffect(() => {
    if (!open || !account?.id) return
    setSettlementType('full')
    setAmount(String(balance || ''))
    setSettlementNotes('')
    setSettlementDate(todayIso())
    setRemainderPrompt(null)
    getEmployeeCustodyMovements(account.id)
      .then((list) => setMovements(Array.isArray(list) ? list : []))
      .catch(() => setMovements([]))
  }, [open, account?.id, balance])

  useEffect(() => {
    if (settlementType === 'full') setAmount(String(balance || ''))
  }, [settlementType, balance])

  if (!open || !account) return null

  const runSettle = async (settleAmt) => {
    setSaving(true)
    try {
      const res = await settleEmployeeCustody({
        account_id: account.id,
        settlement_type: settlementType,
        amount: settlementType === 'partial' ? settleAmt : undefined,
        settlement_notes: (settlementNotes || '').trim(),
        settlement_date: settlementDate || todayIso(),
        branch: branchFilter,
      })
      if (!res?.success) {
        showToast(res?.error || 'فشل تسوية العهدة', 'error')
        return
      }
      showToast('تمت تسوية العهدة', 'success')
      onSuccess?.(res)
      onClose?.()
    } finally {
      setSaving(false)
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    const settleAmt =
      settlementType === 'full'
        ? balance
        : parseFloat(String(amount || '0').replace(/,/g, ''))
    if (!(settleAmt > 0)) {
      showToast('أدخل مبلغ تسوية صحيحاً', 'error')
      return
    }
    if (settleAmt > balance) {
      showToast('مبلغ التسوية أكبر من رصيد العهدة', 'error')
      return
    }

    if (settlementType === 'full' && balance > 0.001) {
      setRemainderPrompt({
        issued: totalIssued,
        returned: Math.round(totalReturned * 100) / 100,
        remainder: Math.round(balance * 100) / 100,
        settleAmt,
      })
      return
    }

    await runSettle(settleAmt)
  }

  const handleRemainderChoice = async (returnToTreasury) => {
    if (!remainderPrompt) return
    const rem = remainderPrompt.remainder
    setSaving(true)
    try {
      if (returnToTreasury) {
        const adj = await adjustCustodyRemainderToTreasury({
          account_id: account.id,
          amount: rem,
          branch: branchFilter,
        })
        if (!adj?.success) {
          showToast(adj?.error || 'فشل رد المتبقي للخزنة', 'error')
          return
        }
        showToast(`تم تعديل حركة صرف العهدة في الخزنة ورد ${formatMoneyDisplay(rem)} للخزنة`, 'success')
      }
      const newBalance = returnToTreasury ? Math.max(0, balance - rem) : balance
      if (newBalance > 0.001) {
        await runSettle(newBalance)
      } else {
        showToast('تم إغلاق العهدة', 'success')
        onSuccess?.({ balance: 0 })
        onClose?.()
      }
    } finally {
      setSaving(false)
      setRemainderPrompt(null)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="bg-slate-800 border border-emerald-500/30 rounded-2xl p-6 max-w-md w-full shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {remainderPrompt ? (
          <>
            <h3 className="text-lg font-bold text-white mb-2">رد المتبقي للخزنة؟</h3>
            <p className="text-slate-300 text-sm leading-relaxed mb-4">
              الموظف <strong className="text-white">{account.employee_name}</strong> كان واخد{' '}
              <strong className="text-amber-200">{formatMoneyDisplay(remainderPrompt.issued)}</strong> ج.م،
              وسجّلت ردود عهدة بـ{' '}
              <strong className="text-cyan-200">{formatMoneyDisplay(remainderPrompt.returned)}</strong> ج.م.
              <br />
              المتبقي على العهدة:{' '}
              <strong className="text-rose-200">{formatMoneyDisplay(remainderPrompt.remainder)}</strong> ج.م.
              <br />
              <span className="text-slate-400 text-xs mt-2 block">
                عند اختيار «نعم» يُعدَّل مبلغ حركة صرف العهدة في الخزنة (يقل بمقدار المتبقي).
              </span>
            </p>
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                disabled={saving}
                onClick={() => handleRemainderChoice(false)}
                className="px-4 py-2 rounded-xl bg-slate-600 text-white text-sm"
              >
                لا — تسوية فقط
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleRemainderChoice(true)}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium"
              >
                نعم — رد للخزنة
              </button>
            </div>
          </>
        ) : (
          <>
            <h3 className="text-lg font-bold text-white mb-1">تسوية عهدة</h3>
            <p className="text-slate-400 text-sm mb-4">
              {account.employee_name} — الرصيد القائم:{' '}
              <span className="text-amber-200 font-bold">{formatMoneyDisplay(balance)}</span> ج.م
              {totalReturned > 0 && (
                <span className="block text-xs text-slate-500 mt-1">
                  إجمالي ردود العهدة المسجّلة: {formatMoneyDisplay(totalReturned)} ج.م
                </span>
              )}
            </p>
            <p className="text-[11px] text-slate-500 mb-4">
              التسوية تُصفّر (أو تُقلّل) رصيد العهدة — بدون حركة خزنة إلا إذا اخترت رد المتبقي عند الإغلاق.
            </p>

            <form onSubmit={handleSubmit} className="space-y-3">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setSettlementType('full')}
                  className={`flex-1 py-2 rounded-lg text-sm font-medium ${settlementType === 'full' ? 'bg-emerald-600 text-white' : 'bg-slate-700/50 text-slate-300'}`}
                >
                  تسوية كاملة
                </button>
                <button
                  type="button"
                  onClick={() => setSettlementType('partial')}
                  className={`flex-1 py-2 rounded-lg text-sm font-medium ${settlementType === 'partial' ? 'bg-emerald-600 text-white' : 'bg-slate-700/50 text-slate-300'}`}
                >
                  تسوية جزئية
                </button>
              </div>

              {settlementType === 'partial' && (
                <div>
                  <label className="block text-xs text-slate-400 mb-1">مبلغ التسوية</label>
                  <input
                    type="number"
                    min="0"
                    max={balance}
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))}
                    className="w-full px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm"
                    required
                  />
                </div>
              )}

              <div>
                <label className="block text-xs text-slate-400 mb-1">تاريخ التسوية</label>
                <input
                  type="date"
                  value={settlementDate}
                  onChange={(e) => setSettlementDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">ملاحظة التسوية (اختياري)</label>
                <textarea
                  value={settlementNotes}
                  onChange={(e) => setSettlementNotes(e.target.value)}
                  rows={3}
                  className="w-full px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm resize-y"
                  placeholder="مثال: جاب فواتير مستلزمات مكتب"
                />
              </div>

              <div className="flex gap-2 justify-end pt-2">
                <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl bg-slate-600 text-white text-sm">
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium disabled:opacity-50"
                >
                  {saving ? 'جاري التسوية...' : 'تأكيد التسوية'}
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  )
}

export default CustodySettleModal
