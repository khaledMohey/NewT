import { useState } from 'react'
import { adjustCustodyRemainderToTreasury } from '../../api/dataApi'
import { useToast } from '../../contexts/ToastContext'
import { formatMoneyDisplay } from '../../utils/numberFormat'

const CustodyReturnRemainderModal = ({ open, data, branchFilter, onClose, onDone }) => {
  const { showToast } = useToast()
  const [saving, setSaving] = useState(false)

  if (!open || !data) return null

  const { employee_name, balance_before, returned_amount, remainder, account_id } = data

  const handleChoice = async (returnToTreasury) => {
    setSaving(true)
    try {
      if (returnToTreasury) {
        const adj = await adjustCustodyRemainderToTreasury({
          account_id,
          amount: remainder,
          branch: branchFilter,
        })
        if (!adj?.success) {
          showToast(adj?.error || 'فشل رد المتبقي للخزنة', 'error')
          return
        }
        showToast(`تم تعديل حركة صرف العهدة في الخزنة ورد ${formatMoneyDisplay(remainder)} ج.م للخزنة`, 'success')
      }
      onDone?.({ returnedToTreasury: returnToTreasury })
      onClose?.()
    } finally {
      setSaving(false)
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
        className="bg-slate-800 border border-cyan-500/30 rounded-2xl p-6 max-w-md w-full shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-lg font-bold text-white mb-2">رد المتبقي للخزنة؟</h3>
        <p className="text-slate-300 text-sm leading-relaxed mb-4">
          الموظف <strong className="text-white">{employee_name}</strong> كان عليه عهدة{' '}
          <strong className="text-amber-200">{formatMoneyDisplay(balance_before)}</strong> ج.م،
          وسجّلت رد عهدة بمبلغ{' '}
          <strong className="text-cyan-200">{formatMoneyDisplay(returned_amount)}</strong> ج.م.
          <br />
          المتبقي على العهدة:{' '}
          <strong className="text-rose-200">{formatMoneyDisplay(remainder)}</strong> ج.م.
          <br />
          <span className="text-slate-400 text-xs mt-2 block">
            عند اختيار «نعم» يُنقص مبلغ حركة صرف العهدة في الخزنة بمقدار المتبقي ويُعاد للخزنة — بدون حركة خزنة جديدة.
          </span>
        </p>
        <div className="flex gap-2 justify-end">
          <button
            type="button"
            disabled={saving}
            onClick={() => handleChoice(false)}
            className="px-4 py-2 rounded-xl bg-slate-600 text-white text-sm"
          >
            لا — يبقى على الموظف
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleChoice(true)}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium disabled:opacity-50"
          >
            {saving ? 'جاري التنفيذ...' : 'نعم — رد للخزنة'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default CustodyReturnRemainderModal
