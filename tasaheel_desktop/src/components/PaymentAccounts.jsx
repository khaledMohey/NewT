import { useState } from 'react'
import { deletePaymentAccount, savePaymentAccount } from '../api/dataApi'
import { formatMoneyDisplay } from '../utils/numberFormat'

/** Balances of the extra accounts, plus add / rename / hide for admins. */
const PaymentAccounts = ({ accounts, canManage, onChanged, showToast }) => {
  const [open, setOpen] = useState(false)
  const [newName, setNewName] = useState('')
  const [names, setNames] = useState({})
  const [busy, setBusy] = useState(false)
  // A hidden account stays visible while it still holds money.
  const cards = accounts.filter((a) => !a.builtin && (a.active || Math.abs(a.balance) > 0.001))

  const run = async (action, done) => {
    setBusy(true)
    const res = await action()
    setBusy(false)
    if (!res?.success) {
      showToast(res?.error || 'فشل حفظ الحساب', 'error')
      return false
    }
    showToast(done, 'success')
    await onChanged()
    return true
  }

  const add = async (e) => {
    e.preventDefault()
    if (await run(() => savePaymentAccount(null, newName), 'تمت إضافة الحساب')) setNewName('')
  }

  const hide = (account) => {
    if (!window.confirm(`إخفاء حساب «${account.name}»؟ حركاته القديمة ورصيده هيفضلوا محفوظين.`)) return
    run(() => deletePaymentAccount(account.code), 'تم حذف الحساب من طرق الدفع')
  }

  return (
    <div className="mb-6">
      {cards.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 mb-3">
          {cards.map((a) => (
            <div key={a.code} className="rounded-lg border border-emerald-500/30 p-4 bg-emerald-500/10">
              <p className="text-sm text-emerald-300">{a.name}{a.active ? '' : ' (محذوف)'}</p>
              <p className="text-xl font-bold text-emerald-200">{formatMoneyDisplay(a.balance)}</p>
            </div>
          ))}
        </div>
      )}
      {canManage && (
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
          className="px-3 py-2 rounded-lg bg-slate-700 text-slate-100 text-sm border border-slate-600">
          إدارة الحسابات
        </button>
      )}
      {canManage && open && (
        <div className="mt-3 rounded-lg border border-slate-600/50 bg-slate-800/60 p-4 space-y-2">
          {accounts.filter((a) => a.active).map((a) => (
            <div key={a.code} className="flex gap-2 items-center">
              <input aria-label={`اسم الحساب ${a.name}`} value={names[a.code] ?? a.name}
                onChange={(e) => setNames((p) => ({ ...p, [a.code]: e.target.value }))}
                className="flex-1 border border-slate-600 rounded-lg px-3 py-2 text-sm bg-slate-700 text-white" />
              <button type="button" disabled={busy || (names[a.code] ?? a.name).trim() === a.name}
                onClick={() => run(() => savePaymentAccount(a.code, names[a.code]), 'تم تعديل الاسم')}
                className="px-3 py-2 rounded-lg bg-indigo-600 text-white text-sm disabled:opacity-40">حفظ</button>
              <button type="button" disabled={busy || a.builtin} onClick={() => hide(a)}
                className="px-3 py-2 rounded-lg bg-rose-600 text-white text-sm disabled:opacity-40">حذف</button>
            </div>
          ))}
          <form onSubmit={add} className="flex gap-2 pt-2 border-t border-slate-600/50">
            <input aria-label="اسم حساب جديد" value={newName} onChange={(e) => setNewName(e.target.value)}
              placeholder="اسم حساب جديد (مثلاً فودافون كاش)"
              className="flex-1 border border-slate-600 rounded-lg px-3 py-2 text-sm bg-slate-700 text-white" />
            <button type="submit" disabled={busy || !newName.trim()}
              className="px-3 py-2 rounded-lg bg-emerald-600 text-white text-sm disabled:opacity-40">إضافة حساب</button>
          </form>
        </div>
      )}
    </div>
  )
}

export default PaymentAccounts
