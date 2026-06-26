import { RECEIPT_NUMBER_LABEL } from '../utils/receiptNumber'

export default function ReceiptNumberField({ value, onChange, className = '', inputClassName = '' }) {
  return (
    <div className={className}>
      <label className="block text-sm font-medium text-slate-400 mb-1">
        {RECEIPT_NUMBER_LABEL}
        <span className="text-slate-500 text-xs mr-1">(اختياري)</span>
      </label>
      <input
        type="text"
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        className={
          inputClassName
          || 'w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500'
        }
        placeholder="أدخل رقم الإيصال"
      />
    </div>
  )
}
