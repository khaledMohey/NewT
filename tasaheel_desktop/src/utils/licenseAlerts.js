import { hasFulfillmentFiles } from './fulfillmentFiles'
import { localDate } from './localDate'

const FULFILLMENT_DEADLINES = [
  { key: 'fulfillment_tasaheel_authorization', label: 'توكيل تساهيل', days: 14 },
  { key: 'fulfillment_electricity', label: 'ايصال كهرباء', days: 30 },
  { key: 'fulfillment_water', label: 'ايصال مياه', days: 30 },
  { key: 'fulfillment_possession_document', label: 'سند الحيازة', days: 60 },
  { key: 'fulfillment_district_reply', label: 'جواب الحي / الجهاز', days: 30 },
  { key: 'fulfillment_central_certificates', label: 'شهادات المركزية', days: 60 },
  { key: 'fulfillment_sub_syndicate_approval', label: 'موافقة النقابة الفرعية علي الاسم التجاري', days: 45 },
  { key: 'fulfillment_general_syndicate_registration', label: 'شهادة القيد من النقابة العامة', days: 45 },
  { key: 'fulfillment_engineering_drawing', label: 'الرسم الهندسي المعتمد من نقابة المهندسين', days: 14 },
]

const FULFILLMENT_DEADLINES_PHARMACY_STORAGE = FULFILLMENT_DEADLINES.filter((item) =>
  item.key !== 'fulfillment_water' &&
  item.key !== 'fulfillment_central_certificates' &&
  item.key !== 'fulfillment_sub_syndicate_approval' &&
  item.key !== 'fulfillment_general_syndicate_registration'
)

const LICENSE_ISSUE_ELIGIBLE_TYPES = new Set([
  'صيدلية عامة',
  'محل خزن تابع صيدلية',
  'ملحق تابع مخزن ادوية',
  'صيدلية خاصة بمستشفى',
  'مخازن',
  'عيادة خاصة',
  'عيادة تخصصية',
  'مركز طبي متخصص',
  'مستشفى',
])

export const LICENSE_ISSUE_START_KEY = 'license_issue_followup_started_at'
export const LICENSE_ISSUED_DONE_KEY = 'license_issued_done'
export const LICENSE_ISSUED_DONE_AT_KEY = 'license_issued_done_at'
export const LICENSE_OPERATIONS_LOCKED_KEY = 'license_operations_locked'
export const LICENSE_CANCELLED_KEY = 'license_cancelled'

export const normalizeLocationData = (value) => {
  if (!value) return {}
  if (typeof value === 'object') return value
  if (typeof value === 'string') {
    try { return JSON.parse(value || '{}') } catch { return {} }
  }
  return {}
}

export const isLicenseOperationsLocked = (record) => {
  const ld = normalizeLocationData(record?.location_data)
  return !!ld[LICENSE_OPERATIONS_LOCKED_KEY]
}

export const isLicenseCancelled = (record) => {
  if (record?.cancelled) return true
  const ld = normalizeLocationData(record?.location_data)
  return !!ld[LICENSE_CANCELLED_KEY]
}

export const getLicenseRecordDisplayName = (record) => {
  if (!record) return 'بدون اسم'
  const client = (record.client_name || '').trim()
  if (client) return client
  const ld = normalizeLocationData(record.location_data)
  const owner =
    (ld.owner_name || '').trim() ||
    (ld.pharmacy_owner || '').trim() ||
    (ld.license_applicant || '').trim()
  if (owner) return owner
  const est = (ld.establishment_name || '').trim()
  if (est) return est
  return 'بدون اسم'
}

export const toDateOnly = (d) => {
  const dt = d instanceof Date ? d : new Date(d)
  if (Number.isNaN(dt.getTime())) return ''
  return localDate(dt)
}

export const getLicenseIssueAlertForRecord = (record) => {
  if (!record) return null
  const lt = record.license_type || ''
  if (!LICENSE_ISSUE_ELIGIBLE_TYPES.has(lt)) return null
  const ld = normalizeLocationData(record.location_data)
  const completedAt = String(ld[LICENSE_ISSUE_START_KEY] || '').trim()
  if (!completedAt) return null
  if (ld[LICENSE_ISSUED_DONE_KEY]) return null
  const start = new Date(completedAt.replace(/-/g, '/'))
  if (Number.isNaN(start.getTime())) return null
  const due = new Date(start)
  due.setDate(due.getDate() + 7)
  due.setHours(0, 0, 0, 0)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  if (today < due) return null
  return {
    kind: 'license_issue',
    label: 'صدور الرخصة',
    dueDate: toDateOnly(due),
  }
}

export const getAlertsForRecord = (record) => {
  if (!record) return []
  const lt = record.license_type
  const deadlines = lt === 'صيدلية عامة'
    ? FULFILLMENT_DEADLINES
    : lt === 'محل خزن تابع صيدلية'
      ? FULFILLMENT_DEADLINES_PHARMACY_STORAGE
      : []
  if (!deadlines.length) return []
  const ld = normalizeLocationData(record.location_data)
  const firstDate = ld.first_inspection_date
  if (!firstDate) return []
  const inspDate = new Date(String(firstDate).replace(/-/g, '/'))
  if (Number.isNaN(inspDate.getTime())) return []
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const alerts = []
  for (const { key, label, days } of deadlines) {
    const deadline = new Date(inspDate)
    deadline.setDate(deadline.getDate() + days)
    deadline.setHours(0, 0, 0, 0)
    if (today > deadline) {
      const checked = !!ld[key]
      const hasImage = hasFulfillmentFiles(ld, key)
      if (!checked || !hasImage) alerts.push({ key, label })
    }
  }
  return alerts
}

export const recordHasLicenseAlerts = (record) =>
  getAlertsForRecord(record).length > 0 || !!getLicenseIssueAlertForRecord(record)

export const tabForLicenseRecord = (record) => {
  const lt = record?.license_type || ''
  if (lt === 'نقل ملكية') return 'نقل الملكية'
  if (lt.startsWith('تعديل رسم هندسي')) return 'تعديل رسم هندسي'
  if (lt === 'تجديد مدة سريان مخزن') return 'تجديد مدة سريان مخزن'
  return 'التراخيص'
}
