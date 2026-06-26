export const ORDER_CLASS_VALUES = ['A', 'B', 'C']

export const ORDER_CLASS_FILTER_OPTIONS = [
  { value: '', label: 'كل Classes' },
  { value: 'A', label: 'A' },
  { value: 'B', label: 'B' },
  { value: 'C', label: 'C' },
]

export const ORDER_CLASS_FORM_OPTIONS = [
  { value: '', label: '— اختر —' },
  { value: 'A', label: 'A' },
  { value: 'B', label: 'B' },
  { value: 'C', label: 'C' },
]

export function normalizeOrderClass(value) {
  const raw = String(value ?? '').trim().toUpperCase()
  return ORDER_CLASS_VALUES.includes(raw) ? raw : ''
}

/** Class من بيانات الطلب/التسويق مع دعم السجلات القديمة (offer_category). */
export function getRecordOrderClass(record) {
  if (!record) return ''
  const od = record.order_data || {}
  const md = record.marketing_data || {}
  const cd = record.client_data || {}
  return normalizeOrderClass(
    od.order_class || od.class || md.order_class || md.class || cd.offer_category,
  )
}

export function filterMarketingOrderRecords(records, filters = {}) {
  const { classFilter = '', facilityFilter = '', requestTypeFilter = '', statusFilter = '' } = filters
  let list = records || []
  if (classFilter) list = list.filter((r) => getRecordOrderClass(r) === classFilter)
  if (facilityFilter) {
    list = list.filter((r) => (r.order_data?.facility_type || r.order_type || '') === facilityFilter)
  }
  if (requestTypeFilter) {
    list = list.filter((r) => {
      const rt = r.order_data?.request_type || ''
      const mapped = rt === 'شراء' ? 'بيع' : rt
      return mapped === requestTypeFilter
    })
  }
  if (statusFilter.trim()) {
    const q = statusFilter.trim().toLowerCase()
    list = list.filter((r) => (r.client_data?.order_status || '').toLowerCase().includes(q))
  }
  return list
}

export function filterMarketingOfferRecords(records, filters = {}) {
  const {
    classFilter = '',
    listingTypeFilter = '',
    statusFilter = '',
    subtypeFilter = '',
    facilityTypeFilter = '',
  } = filters
  let list = records || []
  if (classFilter) list = list.filter((r) => getRecordOrderClass(r) === classFilter)
  if (listingTypeFilter) {
    list = list.filter((r) => (r.marketing_data?.listing_type || 'sale') === listingTypeFilter)
  }
  if (facilityTypeFilter) {
    list = list.filter((r) => (r.marketing_data?.facility_type || '') === facilityTypeFilter)
  }
  if (subtypeFilter.trim()) {
    const q = subtypeFilter.trim().toLowerCase()
    list = list.filter((r) => {
      const md = r.marketing_data || {}
      const lt = md.listing_type || 'sale'
      const subtype =
        lt === 'rent' ? 'إيجار' : lt === 'license_sale' ? 'رخصة' : lt === 'sale' ? 'بيع' : md.facility_type || ''
      return subtype.toLowerCase().includes(q) || lt.toLowerCase().includes(q)
    })
  }
  if (statusFilter.trim()) {
    const q = statusFilter.trim().toLowerCase()
    list = list.filter((r) => (r.client_data?.order_status || '').toLowerCase().includes(q))
  }
  return list
}
