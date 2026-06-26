import { ORDER_CLASS_FORM_OPTIONS, normalizeOrderClass } from '../utils/orderClass'

const OrderClassSelect = ({
  value,
  onChange,
  label = 'Class',
  className = 'w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white focus:outline-none focus:border-cyan-500',
  labelClassName = 'block text-sm font-medium text-slate-400 mb-1',
  required = false,
}) => (
  <div>
    <label className={labelClassName}>
      {label}
      {required ? <span className="text-red-500 text-xs mr-0.5">*</span> : null}
    </label>
    <select
      value={normalizeOrderClass(value)}
      onChange={(e) => onChange?.(normalizeOrderClass(e.target.value))}
      className={className}
    >
      {ORDER_CLASS_FORM_OPTIONS.map((opt) => (
        <option key={opt.value || 'empty'} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  </div>
)

export default OrderClassSelect
