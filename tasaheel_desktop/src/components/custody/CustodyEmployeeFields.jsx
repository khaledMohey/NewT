import { useEffect, useMemo, useState } from 'react'
import { getCustodyEmployeeOptions } from '../../api/dataApi'

const CustodyEmployeeFields = ({
  employeeMode,
  onEmployeeModeChange,
  selectedOptionKey,
  onSelectedOptionKeyChange,
  employeeName,
  onEmployeeNameChange,
  purpose = '',
  onPurposeChange,
  purposeLabel = 'طلع ليه / الغرض',
  purposePlaceholder = 'مثال: شراء مستلزمات مكتب',
  receiptNumber = '',
  onReceiptNumberChange,
  showReceipt = false,
}) => {
  const [profiles, setProfiles] = useState([])

  useEffect(() => {
    getCustodyEmployeeOptions().then((list) => setProfiles(Array.isArray(list) ? list : []))
  }, [])

  const selectedEmployee = useMemo(
    () => profiles.find((p) => p.optionKey === selectedOptionKey) || null,
    [profiles, selectedOptionKey],
  )

  return (
    <div className="space-y-3 rounded-xl border border-indigo-500/25 bg-indigo-950/20 p-3">
      <p className="text-[11px] text-indigo-200/80">
        {employeeMode === 'list'
          ? 'اختر الموظف من القائمة أو استخدم «اسم حر».'
          : 'أدخل اسم الموظف يدوياً إن لم يكن في القائمة.'}
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => onEmployeeModeChange('list')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium ${employeeMode === 'list' ? 'bg-cyan-600 text-white' : 'bg-slate-700/50 text-slate-300'}`}
        >
          من قائمة الموظفين
        </button>
        <button
          type="button"
          onClick={() => onEmployeeModeChange('free')}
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
            onChange={(e) => onSelectedOptionKeyChange(e.target.value)}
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
        </div>
      ) : (
        <div>
          <label className="block text-xs text-slate-400 mb-1">اسم الموظف</label>
          <input
            value={employeeName}
            onChange={(e) => onEmployeeNameChange(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm"
            placeholder="مثال: أحمد"
            required
          />
        </div>
      )}

      <div>
        <label className="block text-xs text-slate-400 mb-1">{purposeLabel}</label>
        <input
          value={purpose}
          onChange={(e) => onPurposeChange(e.target.value)}
          className="w-full px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm"
          placeholder={purposePlaceholder}
        />
      </div>

      {showReceipt && onReceiptNumberChange && (
        <div>
          <label className="block text-xs text-slate-400 mb-1">رقم الإيصال (اختياري)</label>
          <input
            type="text"
            value={receiptNumber}
            onChange={(e) => onReceiptNumberChange(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm"
            placeholder="يظهر في إيصال الموظف إن وُجد"
          />
        </div>
      )}

      {employeeMode === 'list' && selectedEmployee && (
        <p className="text-[11px] text-slate-500">المحدد: {selectedEmployee.employee_name}</p>
      )}
    </div>
  )
}

export default CustodyEmployeeFields
