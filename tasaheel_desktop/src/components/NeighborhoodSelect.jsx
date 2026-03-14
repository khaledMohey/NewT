import { NEIGHBORHOODS } from '../config/neighborhoods'

/**
 * مكوّن اختيار الحي السكني - قائمة منسدلة موحدة لجميع الصفحات
 */
const NeighborhoodSelect = ({
  value = '',
  onChange,
  name,
  label = 'الحي السكني',
  placeholder = '-- اختر الحي --',
  className = '',
  inputClassName = '',
}) => {
  const handleChange = (e) => {
    const val = e.target.value
    if (onChange && name) {
      const synthetic = { target: { name, value: val } }
      onChange(synthetic)
    } else if (onChange) {
      onChange(val)
    }
  }

  const baseInput = 'w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white focus:outline-none focus:border-cyan-500'
  const val = value || ''

  return (
    <div className={className}>
      {label && (
        <label className="block text-sm font-medium text-slate-400 mb-1">{label}</label>
      )}
      <select
        name={name}
        value={val}
        onChange={handleChange}
        className={`${baseInput} ${inputClassName}`}
      >
        <option value="">{placeholder}</option>
        {NEIGHBORHOODS.map((n) => (
          <option key={n.value} value={n.value}>{n.value} - {n.governorate}</option>
        ))}
      </select>
    </div>
  )
}

export default NeighborhoodSelect
