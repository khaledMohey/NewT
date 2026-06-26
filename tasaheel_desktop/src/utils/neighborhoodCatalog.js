import { GOVERNORATES } from '../config/governorates'
import { NEIGHBORHOODS as DEFAULT_NEIGHBORHOODS } from '../config/neighborhoods'

export const NEIGHBORHOOD_CATALOG_UPDATED_EVENT = 'tasaheel:neighborhood-catalog-updated'
const STORAGE_KEY = 'tasaheel.neighborhoodCatalog.v1'

const normalizeName = (s) => String(s || '').trim()

const loadCustom = () => {
  try {
    if (typeof window === 'undefined') return { extraGovernorates: [], extraNeighborhoods: [] }
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { extraGovernorates: [], extraNeighborhoods: [] }
    const parsed = JSON.parse(raw)
    return {
      extraGovernorates: Array.isArray(parsed?.extraGovernorates) ? parsed.extraGovernorates.map(normalizeName).filter(Boolean) : [],
      extraNeighborhoods: Array.isArray(parsed?.extraNeighborhoods)
        ? parsed.extraNeighborhoods
          .map((n) => ({ value: normalizeName(n?.value), governorate: normalizeName(n?.governorate) }))
          .filter((n) => n.value && n.governorate)
        : [],
    }
  } catch {
    return { extraGovernorates: [], extraNeighborhoods: [] }
  }
}

const saveCustom = (data) => {
  const payload = {
    extraGovernorates: [...new Set((data.extraGovernorates || []).map(normalizeName).filter(Boolean))],
    extraNeighborhoods: (data.extraNeighborhoods || [])
      .map((n) => ({ value: normalizeName(n?.value), governorate: normalizeName(n?.governorate) }))
      .filter((n) => n.value && n.governorate),
  }
  try {
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
      window.dispatchEvent(new Event(NEIGHBORHOOD_CATALOG_UPDATED_EVENT))
    }
  } catch {
    // ignore
  }
  return payload
}

export const loadAllNeighborhoods = () => {
  const { extraNeighborhoods } = loadCustom()
  const map = new Map()
  ;[...DEFAULT_NEIGHBORHOODS, ...extraNeighborhoods].forEach((n) => {
    const value = normalizeName(n.value)
    const governorate = normalizeName(n.governorate)
    if (!value || !governorate) return
    map.set(value, { value, governorate })
  })
  return Array.from(map.values())
}

export const loadAllGovernorates = () => {
  const { extraGovernorates } = loadCustom()
  const set = new Set([...GOVERNORATES, ...extraGovernorates])
  loadAllNeighborhoods().forEach((n) => set.add(n.governorate))
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'))
}

export const getNeighborhoodsForGovernorate = (governorate) => {
  const gov = normalizeName(governorate)
  if (!gov) return []
  return loadAllNeighborhoods()
    .filter((n) => n.governorate === gov)
    .sort((a, b) => a.value.localeCompare(b.value, 'ar'))
}

export const findGovernorateForNeighborhood = (neighborhoodValue) => {
  const val = normalizeName(neighborhoodValue)
  if (!val) return ''
  const found = loadAllNeighborhoods().find((n) => n.value === val)
  return found?.governorate || ''
}

export const addCustomGovernorate = (name) => {
  const gov = normalizeName(name)
  if (!gov) return loadAllGovernorates()
  const custom = loadCustom()
  if (!custom.extraGovernorates.includes(gov) && !GOVERNORATES.includes(gov)) {
    custom.extraGovernorates.push(gov)
  }
  saveCustom(custom)
  return loadAllGovernorates()
}

export const addCustomNeighborhood = (governorate, neighborhoodName) => {
  const gov = normalizeName(governorate)
  const value = normalizeName(neighborhoodName)
  if (!gov || !value) return loadAllNeighborhoods()
  const custom = loadCustom()
  const exists = loadAllNeighborhoods().some((n) => n.value === value && n.governorate === gov)
  if (!exists) {
    custom.extraNeighborhoods.push({ value, governorate: gov })
  }
  if (!GOVERNORATES.includes(gov) && !custom.extraGovernorates.includes(gov)) {
    custom.extraGovernorates.push(gov)
  }
  saveCustom(custom)
  return loadAllNeighborhoods()
}
