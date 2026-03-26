/**
 * فلتر الفرع - يعرض قائمة منسدلة لاختيار الفرع (التجمع / الجيزة / الكل)
 */
const BRANCH_OPTIONS = [
  { value: '', label: 'الكل' },
  { value: 'tagamoa', label: 'فرع التجمع' },
  { value: 'giza', label: 'فرع الجيزة' },
]

const BranchFilter = ({ value, onChange, className = '', inline }) => {
  return (
    <div className={`${inline ? 'flex items-center gap-2' : ''} ${className}`}>
      <label className={`text-sm font-medium text-slate-300 ${inline ? 'shrink-0' : 'block mb-1'}`}>الفرع</label>
      <select
        value={value || ''}
        onChange={(e) => onChange(e.target.value || null)}
        className="w-full min-w-[120px] px-3 py-2.5 bg-slate-800/50 border border-slate-600/50 rounded-xl text-white text-sm focus:outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/30 appearance-none cursor-pointer"
      >
        {BRANCH_OPTIONS.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  )
}

export default BranchFilter
export { BRANCH_OPTIONS }
