import { useState, useRef, useEffect } from 'react'
import CustomerServiceHistoryHint from './CustomerServiceHistoryHint'

const AutoCompleteInput = ({
  value,
  onChange,
  onSearch,
  onSelect,
  displayField = 'client_name',
  subField = 'phone',
  placeholder = '',
  className = '',
  label,
  name,
  type = 'text',
  required = false,
  /** { phone, nationalId, branch } | true — يعرض سجل خدمات سابقة للعميل (فهرس المالية) */
  customerServiceHistory = null,
  /**
   * null (افتراضي): إن وُجد customerServiceHistory يُعرض السجل فقط بعد اختيار صف من القائمة المنسدلة لهذا الحقل.
   * true: نفس السلوك حتى من دون تمرير تاريخ في الـ props سوى الفرع.
   * false: السلوك القديم (بحث حسب النص في الحقل + تليفون/قومي من الـ props).
   */
  requireListPickForServiceHistory = null,
}) => {
  const [suggestions, setSuggestions] = useState([])
  const [showDropdown, setShowDropdown] = useState(false)
  const [searching, setSearching] = useState(false)
  /** لقطة من آخر صف اختير من القائمة المنسدلة عند strictListPickForHistory */
  const [historySnapshot, setHistorySnapshot] = useState(null)
  const wrapperRef = useRef(null)
  const debounceRef = useRef(null)
  const onSearchRef = useRef(onSearch)
  onSearchRef.current = onSearch

  const hasHistoryProp = Boolean(customerServiceHistory)
  const strictListPickForHistory =
    requireListPickForServiceHistory === false
      ? false
      : requireListPickForServiceHistory === true ||
        (requireListPickForServiceHistory == null && hasHistoryProp)

  const historyBranch =
    typeof customerServiceHistory === 'object' && customerServiceHistory !== null
      ? customerServiceHistory.branch ?? null
      : null

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        setShowDropdown(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const doSearch = async (query) => {
    if (!query || (typeof query === 'string' && query.trim().length < 1)) {
      setSuggestions([])
      setShowDropdown(false)
      return
    }
    try {
      setSearching(true)
      const results = await onSearchRef.current(query)
      const arr = Array.isArray(results) ? results : []
      setSuggestions(arr)
      setShowDropdown(arr.length > 0)
    } catch {
      setSuggestions([])
      setShowDropdown(false)
    } finally {
      setSearching(false)
    }
  }

  const handleInputChange = (e) => {
    const val = e.target.value
    if (strictListPickForHistory) setHistorySnapshot(null)
    onChange(val)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => doSearch(val), 400)
  }

  const handleSelect = (item) => {
    const displayVal = item?.[displayField] ?? ''
    onChange(displayVal)
    onSelect?.(item)
    if (strictListPickForHistory) {
      setHistorySnapshot({
        clientName: String(item?.[displayField] ?? '').trim(),
        phone: String(item?.phone ?? '').trim(),
        nationalId: String(item?.national_id ?? item?.nationalId ?? '').trim(),
        branch: historyBranch,
      })
    }
    setShowDropdown(false)
    setSuggestions([])
  }

  return (
    <div ref={wrapperRef} className="relative">
      {label && (
        <label className="block text-sm font-medium text-slate-400 mb-1">
          {label}
          {required && <span className="inline-block text-red-500 text-base font-bold leading-none mr-1 align-middle">*</span>}
        </label>
      )}
      <input
        name={name}
        type={type}
        value={value}
        onChange={handleInputChange}
        onBlur={() => { setShowDropdown(false) }}
        onFocus={() => { if (suggestions.length > 0) setShowDropdown(true) }}
        placeholder={placeholder}
        className={className || 'w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white'}
        autoComplete="off"
        required={required}
      />
      {searching && (
        <div className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
          <div className="w-4 h-4 border-2 border-cyan-400 border-t-transparent rounded-full animate-spin" />
        </div>
      )}
      {showDropdown && suggestions.length > 0 && (
        <div className="absolute z-50 w-full mt-1 max-h-60 overflow-y-auto rounded-xl bg-slate-800 border border-slate-600/50 shadow-xl">
          {suggestions.map((item, i) => (
            <div
              key={item.id || i}
              role="button"
              tabIndex={0}
              onMouseDown={(e) => { e.preventDefault(); handleSelect(item) }}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleSelect(item) } }}
              className="px-4 py-2 cursor-pointer hover:bg-cyan-600/30 border-b border-slate-700/50 last:border-0"
            >
              <div className="text-white text-sm">{item[displayField] || '-'}</div>
              {subField && item[subField] && (
                <div className="text-slate-400 text-xs">{item[subField]}</div>
              )}
            </div>
          ))}
        </div>
      )}
      {strictListPickForHistory && historySnapshot ? (
        <CustomerServiceHistoryHint
          clientName={historySnapshot.clientName}
          phone={historySnapshot.phone}
          nationalId={historySnapshot.nationalId}
          branch={historySnapshot.branch}
        />
      ) : !strictListPickForHistory && customerServiceHistory ? (
        <CustomerServiceHistoryHint
          clientName={value}
          phone={typeof customerServiceHistory === 'object' && customerServiceHistory !== null ? (customerServiceHistory.phone ?? '') : ''}
          nationalId={typeof customerServiceHistory === 'object' && customerServiceHistory !== null ? (customerServiceHistory.nationalId ?? '') : ''}
          branch={typeof customerServiceHistory === 'object' && customerServiceHistory !== null ? (customerServiceHistory.branch ?? null) : null}
        />
      ) : null}
    </div>
  )
}

export default AutoCompleteInput
