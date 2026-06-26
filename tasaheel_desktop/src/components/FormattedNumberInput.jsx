import { sanitizeFormattedDecimalInput } from '../utils/numberFormat'

const inputClass =
  'w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500'

export default function FormattedNumberInput({
  label,
  name,
  value,
  onChange,
  placeholder = '',
  required = false,
  disabled = false,
  className = inputClass,
  hint,
}) {
  const handleChange = (e) => {
    const formatted = sanitizeFormattedDecimalInput(e.target.value)
    onChange({ target: { name, value: formatted } })
  }

  return (
    <div>
      {label ? (
        <label className="block text-sm font-medium text-slate-400 mb-1">
          {label}
          {required ? <span className="text-red-500 text-xs mr-0.5">*</span> : null}
        </label>
      ) : null}
      <input
        name={name}
        inputMode="decimal"
        lang="en"
        autoComplete="off"
        value={value ?? ''}
        onChange={handleChange}
        placeholder={placeholder}
        className={className}
        required={required}
        disabled={disabled}
      />
      {hint ? <p className="text-xs text-slate-500 mt-1">{hint}</p> : null}
    </div>
  )
}
