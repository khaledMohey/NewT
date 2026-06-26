import { useEffect, useMemo, useState } from 'react'
import {
  NEIGHBORHOOD_CATALOG_UPDATED_EVENT,
  addCustomGovernorate,
  addCustomNeighborhood,
  findGovernorateForNeighborhood,
  getNeighborhoodsForGovernorate,
  loadAllGovernorates,
} from '../utils/neighborhoodCatalog'

/**
 * اختيار المحافظة ثم الحي (مع إمكانية إضافة محافظة/حي مخصص)
 */
const NeighborhoodSelect = ({
  value = '',
  governorateValue = '',
  governorateName = '',
  onChange,
  name,
  label = 'الموقع',
  governorateLabel = 'المحافظة',
  neighborhoodLabel = 'الحي السكني',
  governoratePlaceholder = '-- اختر المحافظة --',
  neighborhoodPlaceholder = '-- اختر الحي --',
  className = '',
  inputClassName = '',
  showAddCustom = true,
}) => {
  const [catalogVersion, setCatalogVersion] = useState(0)
  const [internalGovernorate, setInternalGovernorate] = useState('')
  const [showAddPanel, setShowAddPanel] = useState(false)
  const [newGovernorate, setNewGovernorate] = useState('')
  const [newNeighborhood, setNewNeighborhood] = useState('')
  const [addMessage, setAddMessage] = useState('')

  const controlledGovernorate = governorateName ? (governorateValue || '') : internalGovernorate
  const neighborhoodVal = value || ''

  useEffect(() => {
    const onUpdate = () => setCatalogVersion((v) => v + 1)
    window.addEventListener(NEIGHBORHOOD_CATALOG_UPDATED_EVENT, onUpdate)
    return () => window.removeEventListener(NEIGHBORHOOD_CATALOG_UPDATED_EVENT, onUpdate)
  }, [])

  useEffect(() => {
    if (governorateName) return
    if (controlledGovernorate) return
    const inferred = findGovernorateForNeighborhood(neighborhoodVal)
    if (inferred) setInternalGovernorate(inferred)
  }, [neighborhoodVal, governorateName, controlledGovernorate])

  const governorates = useMemo(() => loadAllGovernorates(), [catalogVersion])
  const neighborhoods = useMemo(
    () => getNeighborhoodsForGovernorate(controlledGovernorate),
    [controlledGovernorate, catalogVersion],
  )

  const baseInput = 'w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white focus:outline-none focus:border-cyan-500 disabled:opacity-50'

  const fireChange = (fieldName, fieldValue) => {
    if (!onChange || !fieldName) return
    onChange({ target: { name: fieldName, value: fieldValue } })
  }

  const handleGovernorateChange = (e) => {
    const gov = e.target.value
    if (governorateName) {
      fireChange(governorateName, gov)
    } else {
      setInternalGovernorate(gov)
    }
    const currentGov = findGovernorateForNeighborhood(neighborhoodVal)
    if (neighborhoodVal && currentGov && currentGov !== gov) {
      fireChange(name, '')
    }
  }

  const handleNeighborhoodChange = (e) => {
    fireChange(name, e.target.value)
  }

  const handleAddGovernorate = () => {
    const gov = newGovernorate.trim()
    if (!gov) {
      setAddMessage('أدخل اسم المحافظة')
      return
    }
    addCustomGovernorate(gov)
    setNewGovernorate('')
    setAddMessage('تمت إضافة المحافظة')
    if (governorateName) fireChange(governorateName, gov)
    else setInternalGovernorate(gov)
  }

  const handleAddNeighborhood = () => {
    const gov = controlledGovernorate.trim()
    const nb = newNeighborhood.trim()
    if (!gov) {
      setAddMessage('اختر المحافظة أولاً')
      return
    }
    if (!nb) {
      setAddMessage('أدخل اسم الحي')
      return
    }
    addCustomNeighborhood(gov, nb)
    setNewNeighborhood('')
    setAddMessage('تمت إضافة الحي')
    fireChange(name, nb)
  }

  const showNeighborhoodInList = neighborhoodVal && !neighborhoods.some((n) => n.value === neighborhoodVal)

  return (
    <div className={`space-y-3 ${className}`.trim()}>
      {label ? (
        <p className="text-sm font-medium text-cyan-200/80">{label}</p>
      ) : null}

      <div>
        <label className="block text-sm font-medium text-slate-400 mb-1">{governorateLabel}</label>
        <select
          value={controlledGovernorate}
          onChange={handleGovernorateChange}
          className={`${baseInput} ${inputClassName}`}
        >
          <option value="">{governoratePlaceholder}</option>
          {governorates.map((g) => (
            <option key={g} value={g}>{g}</option>
          ))}
        </select>
      </div>

      <div>
        <label className="block text-sm font-medium text-slate-400 mb-1">{neighborhoodLabel}</label>
        <select
          name={name}
          value={neighborhoodVal}
          onChange={handleNeighborhoodChange}
          disabled={!controlledGovernorate}
          className={`${baseInput} ${inputClassName}`}
        >
          <option value="">{controlledGovernorate ? neighborhoodPlaceholder : 'اختر المحافظة أولاً'}</option>
          {showNeighborhoodInList ? (
            <option value={neighborhoodVal}>{neighborhoodVal}</option>
          ) : null}
          {neighborhoods.map((n) => (
            <option key={`${n.governorate}:${n.value}`} value={n.value}>{n.value}</option>
          ))}
        </select>
      </div>

      {showAddCustom ? (
        <div className="rounded-xl border border-slate-600/40 bg-slate-800/40 p-3">
          <button
            type="button"
            onClick={() => setShowAddPanel((p) => !p)}
            className="text-cyan-400 text-sm hover:text-cyan-300"
          >
            {showAddPanel ? 'إخفاء إضافة محافظة / حي' : '+ إضافة محافظة أو حي جديد'}
          </button>
          {showAddPanel ? (
            <div className="mt-3 space-y-3">
              <div className="flex flex-wrap gap-2 items-end">
                <div className="flex-1 min-w-[140px]">
                  <label className="block text-xs text-slate-500 mb-1">محافظة جديدة</label>
                  <input
                    type="text"
                    value={newGovernorate}
                    onChange={(e) => setNewGovernorate(e.target.value)}
                    placeholder="اسم المحافظة"
                    className="w-full px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleAddGovernorate}
                  className="px-3 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-700 text-white text-sm"
                >
                  إضافة محافظة
                </button>
              </div>
              <div className="flex flex-wrap gap-2 items-end">
                <div className="flex-1 min-w-[140px]">
                  <label className="block text-xs text-slate-500 mb-1">
                    حي جديد {controlledGovernorate ? `(${controlledGovernorate})` : ''}
                  </label>
                  <input
                    type="text"
                    value={newNeighborhood}
                    onChange={(e) => setNewNeighborhood(e.target.value)}
                    placeholder="اسم الحي أو المركز"
                    className="w-full px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleAddNeighborhood}
                  className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm"
                >
                  إضافة حي
                </button>
              </div>
              {addMessage ? <p className="text-xs text-slate-400">{addMessage}</p> : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

export default NeighborhoodSelect
