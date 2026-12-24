import useMoneyAccounts from '../useMoneyAccounts'
import { useEffect, useMemo, useState } from 'react'
import { getCustodyEmployeeOptions, issueEmployeeCustody } from '../../api/dataApi'
import { useAuth } from '../../contexts/AuthContext'
import { useToast } from '../../contexts/ToastContext'
import { accountMethodLabel, getPaymentMethodLabel, loadPaymentMethods } from '../../utils/paymentMethods'
import { normalizeReceiptNumber } from '../../utils/receiptNumber'
import { loadTreasuryLineItems } from '../../utils/treasuryLineItems'
import { CUSTODY_TREASURY_SECTION } from '../../utils/custodyConstants'
import { printCustodyIssueReceipt } from '../../utils/custodyIssuePrint'
import { todayLocal } from '../../utils/localDate'

const todayIso = () => todayLocal()

const CustodyIssueForm = ({
  branchFilter = null,
  onSuccess,
  compact = false,
  showTitle = true,
  submitLabel = 'صرف عهدة',
}) => {
  const { user } = useAuth()
  const { showToast } = useToast()
  const [saving, setSaving] = useState(false)
  const [profiles, setProfiles] = useState([])
  const [employeeMode, setEmployeeMode] = useState('list')
  const [selectedOptionKey, setSelectedOptionKey] = useState('')
  const [employeeName, setEmployeeName] = useState('')
  const [amount, setAmount] = useState('')
  const [purpose, setPurpose] = useState('')
  const [receiptNumber, setReceiptNumber] = useState('')
  const [printAfterIssue, setPrintAfterIssue] = useState(true)
  const [movementDate, setMovementDate] = useState(todayIso())
  const [paymentMethod, setPaymentMethod] = useState('cash')
  const [category, setCategory] = useState('عهدة موظف')
  const [paymentMethods, setPaymentMethods] = useState([])
  const moneyAccounts = useMoneyAccounts()

  useEffect(() => {
    getCustodyEmployeeOptions().then((list) => setProfiles(Array.isArray(list) ? list : []))
    setPaymentMethods(loadPaymentMethods())
    const items = loadTreasuryLineItems(branchFilter)
    const custodyLine = [...(items.expense || []), ...(items.deposit || [])].find((x) =>
      String(x.label || '').includes('عهدة'),
    )
    if (custodyLine?.label) setCategory(custodyLine.label)
  }, [branchFilter])

  const selectedEmployee = useMemo(
    () => profiles.find((p) => p.optionKey === selectedOptionKey) || null,
    [profiles, selectedOptionKey],
  )

  const resetForm = () => {
    setAmount('')
    setPurpose('')
    setReceiptNumber('')
    setMovementDate(todayIso())
    if (employeeMode === 'free') setEmployeeName('')
  }

  const buildPrintPayload = (name, amt) => ({
    employeeName: name,
    amount: amt,
    purpose: (purpose || '').trim(),
    movementDate: movementDate || todayIso(),
    receiptNumber: normalizeReceiptNumber(receiptNumber),
    paymentMethodLabel: accountMethodLabel(paymentMethod) || getPaymentMethodLabel(paymentMethod),
    category: (category || '').trim() || `عهدة موظف — ${name}`,
    createdBy: user?.username || '',
  })

  const handleSubmit = async (e) => {
    e.preventDefault()
    const amt = parseFloat(String(amount || '0').replace(/,/g, ''))
    const name =
      employeeMode === 'list'
        ? (selectedEmployee?.employee_name || '').trim()
        : (employeeName || '').trim()
    if (!name) {
      showToast('اختر موظفاً أو أدخل اسمه', 'error')
      return
    }
    if (!(amt > 0)) {
      showToast('أدخل مبلغاً صحيحاً أكبر من صفر', 'error')
      return
    }
    setSaving(true)
    try {
      const res = await issueEmployeeCustody({
        employee_profile_id: employeeMode === 'list' ? selectedEmployee?.employee_profile_id || '' : '',
        employee_id: employeeMode === 'list' ? selectedEmployee?.employee_id || '' : '',
        employee_name: name,
        amount: amt,
        purpose: (purpose || '').trim(),
        movement_date: movementDate || todayIso(),
        payment_method: paymentMethod,
        section: CUSTODY_TREASURY_SECTION,
        category: (category || '').trim() || `عهدة موظف — ${name}`,
        receipt_number: normalizeReceiptNumber(receiptNumber) || undefined,
        branch: branchFilter,
        branchFilter,
      })
      if (!res?.success) {
        showToast(res?.error || 'فشل صرف العهدة', 'error')
        return
      }
      showToast('تم صرف العهدة وتسجيل مصروف الخزنة', 'success')
      if (printAfterIssue) {
        printCustodyIssueReceipt(buildPrintPayload(name, amt), false)
      }
      resetForm()
      onSuccess?.(res)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className={`space-y-3 ${compact ? '' : 'p-4 rounded-xl bg-slate-900/40 border border-white/10'}`}>
      {showTitle && (
        <div>
          <h3 className="font-bold text-white text-base">صرف عهدة لموظف</h3>
          <p className="text-[11px] text-slate-500 mt-1">
            يُسجّل مصروفاً في الخزنة ويُضاف الرصيد على حساب عهدة الموظف.
          </p>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setEmployeeMode('list')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium ${employeeMode === 'list' ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-300'}`}
        >
          من قائمة الموظفين
        </button>
        <button
          type="button"
          onClick={() => setEmployeeMode('free')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium ${employeeMode === 'free' ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-300'}`}
        >
          اسم حر
        </button>
      </div>

      {employeeMode === 'list' ? (
        <div>
          <label className="block text-xs text-slate-400 mb-1">الموظف</label>
          <select
            value={selectedOptionKey}
            onChange={(e) => setSelectedOptionKey(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm"
            required
          >
            <option value="">— اختر موظفاً —</option>
            {profiles.map((p) => (
              <option key={p.optionKey} value={p.optionKey}>
                {p.label}
              </option>
            ))}
          </select>
          <p className="text-[11px] text-slate-500 mt-1">
            تشمل ملفات «حسابات الموظفين» + مستخدمي النظام. موظف مش موجود؟ استخدم «اسم حر» أو أضفه من حسابات الموظفين / تسجيل الموظفين.
          </p>
        </div>
      ) : (
        <div>
          <label className="block text-xs text-slate-400 mb-1">اسم الموظف</label>
          <input
            value={employeeName}
            onChange={(e) => setEmployeeName(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm"
            placeholder="مثال: أحمد"
            required
          />
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-slate-400 mb-1">المبلغ</label>
          <input
            type="number"
            min="0"
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))}
            className="w-full px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm"
            required
          />
        </div>
        <div>
          <label className="block text-xs text-slate-400 mb-1">تاريخ الصرف</label>
          <input
            type="date"
            value={movementDate}
            onChange={(e) => setMovementDate(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs text-slate-400 mb-1">طلع ليه / الغرض</label>
        <input
          value={purpose}
          onChange={(e) => setPurpose(e.target.value)}
          className="w-full px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm"
          placeholder="مثال: شراء مستلزمات مكتب"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-slate-400 mb-1">القسم</label>
          <input
            value={CUSTODY_TREASURY_SECTION}
            readOnly
            className="w-full px-3 py-2 rounded-lg bg-slate-800/60 border border-slate-600/40 text-slate-300 text-sm cursor-not-allowed"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-400 mb-1">رقم الإيصال (اختياري)</label>
          <input
            type="text"
            value={receiptNumber}
            onChange={(e) => setReceiptNumber(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm"
            placeholder="يظهر في إيصال الموظف إن وُجد"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-slate-400 mb-1">بند المصروف (الخزنة)</label>
          <input
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-400 mb-1">طريقة الدفع</label>
          <select
            value={paymentMethod}
            onChange={(e) => setPaymentMethod(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm"
          >
            {(paymentMethods.length ? paymentMethods : [{ value: 'cash', label: 'كاش' }, { value: 'bank', label: 'بنك' }]).map((m) => (
              <option key={m.value} value={m.value}>{m.label || m.value}</option>
            ))}
            {moneyAccounts.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}
          </select>
        </div>
      </div>

      <label className="flex items-center gap-2 text-xs text-slate-400 cursor-pointer">
        <input
          type="checkbox"
          checked={printAfterIssue}
          onChange={(e) => setPrintAfterIssue(e.target.checked)}
          className="rounded border-slate-600"
        />
        طباعة إيصال للموظف بعد الصرف
      </label>

      <button
        type="submit"
        disabled={saving}
        className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm disabled:opacity-50"
      >
        {saving ? 'جاري الصرف...' : submitLabel}
      </button>
    </form>
  )
}

export default CustodyIssueForm
