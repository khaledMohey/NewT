import { useState, useEffect, useMemo } from 'react'
import { useLocation } from 'react-router-dom'
import * as dataApi from '../api/dataApi'
import AutoCompleteInput from '../components/AutoCompleteInput'
import LogoImg from '../components/LogoImg'
import ConfirmDialog from '../components/ConfirmDialog'
import { useToast } from '../contexts/ToastContext'
import { useAuth } from '../contexts/AuthContext'
import CollapsibleSection from '../components/CollapsibleSection'
import BranchFilter from '../components/BranchFilter'
import NeighborhoodSelect from '../components/NeighborhoodSelect'
import LegalConsultations from './LegalConsultations'
import { GOVERNORATES } from '../config/governorates'
import { triggerPrint } from '../utils/print'
import {
  migrateLegacyNotes,
  mergeDraftIntoStoredNotes,
  removeNoteFromObject,
  getNoteAuthorFromWindow,
} from '../utils/timestampedNotes'
import TimestampedNotesBlock from '../components/TimestampedNotesBlock'
import MonthlyTargetProgress from '../components/MonthlyTargetProgress'

const DEFAULT_LICENSE_TYPES = ['صيدلية عامة', 'محل خزن تابع صيدلية', 'صيدلية خاصة بمستشفى', 'مخازن', 'ملحق تابع مخزن ادوية', 'عيادة خاصة', 'عيادة تخصصية', 'مركز طبي متخصص', 'مستشفى']

// مواعيد استيفاء بنود الصيدليات العامة (بعد المعاينة الأولى)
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
// محل خزن تابع صيدلية: نفس الاستيفاء بدون ايصال مياه وبدون شهادات المركزية وموافقة النقابة الفرعية وشهادة القيد من النقابة العامة
const FULFILLMENT_DEADLINES_PHARMACY_STORAGE = FULFILLMENT_DEADLINES.filter((f) =>
  f.key !== 'fulfillment_water' &&
  f.key !== 'fulfillment_central_certificates' &&
  f.key !== 'fulfillment_sub_syndicate_approval' &&
  f.key !== 'fulfillment_general_syndicate_registration'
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
const LICENSE_ISSUE_WAIT_DAYS = 7
const LICENSE_ISSUE_START_KEY = 'license_issue_followup_started_at'
const LICENSE_ISSUED_DONE_KEY = 'license_issued_done'
const LICENSE_ISSUED_DONE_AT_KEY = 'license_issued_done_at'
const FULFILLMENT_ORDER_STORAGE_KEY = 'tasaheel.pharmacyLicenses.fulfillmentOrder.v1'

const isAreasLicenseType = (lt) => (lt || '').startsWith('تعديل رسم هندسي')

const normalizeLocationData = (value) => {
  if (!value) return {}
  if (typeof value === 'object') return value
  if (typeof value === 'string') {
    try { return JSON.parse(value || '{}') } catch { return {} }
  }
  return {}
}

/** للعرض في القوائم والبطاقات: اسم العميل أولاً، ثم اسم الصاحب من بيانات الموقع، ثم «بدون اسم». */
const getLicenseRecordDisplayName = (record) => {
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

const toDateOnly = (d) => {
  const dt = d instanceof Date ? d : new Date(d)
  if (Number.isNaN(dt.getTime())) return ''
  return dt.toISOString().slice(0, 10)
}

const getFulfillmentDeadlinesForType = (licenseType) => {
  if (licenseType === 'صيدلية عامة') return FULFILLMENT_DEADLINES
  if (licenseType === 'محل خزن تابع صيدلية') return FULFILLMENT_DEADLINES_PHARMACY_STORAGE
  return []
}

const isLicenseFulfillmentFullyComplete = (licenseType, locationDataRaw) => {
  const ld = normalizeLocationData(locationDataRaw)
  const deadlines = getFulfillmentDeadlinesForType(licenseType)
  if (deadlines.length) {
    return deadlines.every(({ key }) => !!ld[key] && !!String(ld[`${key}_image`] || '').trim())
  }

  const prefixByType = {
    'صيدلية خاصة بمستشفى': 'pharmacy_in_hospital_fulfillment_',
    'مخازن': 'warehouse_fulfillment_',
    'ملحق تابع مخزن ادوية': 'warehouse_fulfillment_',
    'مستشفى': 'hospital_fulfillment_',
    'عيادة خاصة': 'clinic_fulfillment_',
    'عيادة تخصصية': 'specialist_clinic_fulfillment_',
    'مركز طبي متخصص': 'specialist_clinic_fulfillment_',
  }
  const prefix = prefixByType[licenseType]
  if (!prefix) return false
  const keys = Object.keys(ld).filter((k) => k.startsWith(prefix) && typeof ld[k] === 'boolean')
  if (!keys.length) return false
  return keys.every((k) => {
    if (!ld[k]) return false
    const singleImage = String(ld[`${k}_image`] || '').trim()
    const multiImages = ld[`${k}_images`]
    if (singleImage) return true
    if (Array.isArray(multiImages) && multiImages.length > 0) return true
    return false
  })
}

const getLicenseIssueAlertForRecord = (record) => {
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
  due.setDate(due.getDate() + LICENSE_ISSUE_WAIT_DAYS)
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

const getAlertsForRecord = (record) => {
  if (!record) return []
  const lt = record.license_type
  const deadlines = lt === 'صيدلية عامة' ? FULFILLMENT_DEADLINES : lt === 'محل خزن تابع صيدلية' ? FULFILLMENT_DEADLINES_PHARMACY_STORAGE : []
  if (!deadlines.length) return []
  const ld = normalizeLocationData(record.location_data)
  const firstDate = ld.first_inspection_date
  if (!firstDate) return []
  const inspDate = new Date(String(firstDate).replace(/-/g, '/'))
  if (isNaN(inspDate.getTime())) return []
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const alerts = []
  for (const { key, label, days } of deadlines) {
    const deadline = new Date(inspDate)
    deadline.setDate(deadline.getDate() + days)
    deadline.setHours(0, 0, 0, 0)
    if (today > deadline) {
      const checked = !!ld[key]
      const hasImage = !!(ld[`${key}_image`] && String(ld[`${key}_image`]).trim())
      if (!checked || !hasImage) alerts.push({ key, label })
    }
  }
  return alerts
}

// تحويل نوع الترخيص إلى نوع منشأة افتراضي
const mapLicenseTypeToEstablishmentType = (licenseType) => {
  const t = (licenseType || '').trim()
  if (!t) return ''
  if (t === 'صيدلية عامة' || t.startsWith('صيدلية ')) return 'صيدلية'
  if (t.includes('مخزن') || t.includes('مخازن')) return 'مخزن'
  if (t.includes('مستشفى')) return 'مستشفي'
  if (t === 'عيادة خاصة') return 'عيادة'
  if (t === 'عيادة تخصصية') return 'عيادة تخصصية'
  if (t === 'مركز طبي متخصص') return 'مركز طبي'
  if (t === 'صيدلية خاصة بمستشفى') return 'صيدلية خاصة بمستشفي'
  if (t === 'ملحق تابع مخزن ادوية') return 'ملحق تابع مخزن ادوية'
  if (t === 'محل خزن تابع صيدلية') return 'محل خزن تابع صيدلية'
  return ''
}

// حفظ عميل جديد في قوائم العملاء إذا لم يكن موجوداً بنفس الاسم
const ensureCustomerExists = async ({
  name,
  phone,
  address,
  nationalId,
  email,
  professionalLicense,
  generalSyndicateRegistration,
  branchSyndicateRegistration,
  graduationYear,
  neighborhood,
  branchFilter,
}) => {
  const trimmedName = (name || '').trim()
  if (!trimmedName) return
  try {
    const result = await dataApi.getCustomers(trimmedName, true, branchFilter, { limit: 1, offset: 0, paginated: true })
    const items = result?.items || result || []
    const exists = items.some((c) => (c.client_name || '').trim() === trimmedName)
    if (exists) return
  } catch {
    // تجاهل أخطاء البحث عن العملاء
  }
  try {
    await dataApi.createCustomer({
      id: generateUUID(),
      client_name: trimmedName,
      phone: (phone || '').trim(),
      address: (address || '').trim(),
      national_id: (nationalId || '').trim(),
      neighborhood: (neighborhood || '').trim(),
      region: '',
      area1: '',
      area2: '',
      email: (email || '').trim(),
      job: '',
      professional_license: (professionalLicense || '').trim(),
      general_syndicate_registration: (generalSyndicateRegistration || '').trim(),
      branch_syndicate: '',
      branch_syndicate_registration: (branchSyndicateRegistration || '').trim(),
      client_classification: '',
      graduation_year: (graduationYear || '').trim(),
      appointment_position: '',
      manager_record_before: false,
      tasaheel_client: false,
      intrusion_committee: false,
      notes: '',
      total_amount: 0,
      paid_amount: 0,
    })
  } catch {
    // في حالة فشل إنشاء العميل لا نمنع حفظ الترخيص
  }
}

// حفظ منشأة جديدة في قوائم المنشآت إذا لم تكن موجودة بنفس الاسم
const ensureEstablishmentExists = async ({ name, licenseType, locationData, branchFilter }) => {
  const trimmedName = (name || '').trim()
  if (!trimmedName) return
  const ld = locationData || {}
  try {
    const list = await dataApi.getEstablishments(trimmedName, true, branchFilter)
    const exists = (list || []).some((e) => (e.establishment_name || '').trim() === trimmedName)
    if (exists) return
  } catch {
    // تجاهل أخطاء البحث عن المنشآت
  }
  try {
    const inferredType = mapLicenseTypeToEstablishmentType(licenseType)
    await dataApi.createEstablishment({
      establishment_name: trimmedName,
      establishment_type: inferredType,
      establishment_status: (ld.establishment_status || '').trim(),
      establishment_manager: (ld.pharmacy_owner || ld.owner_name || ''),
      address: (ld.establishment_address || ld.pharmacy_address || ld.shop_address || '').trim(),
      neighborhood: (ld.establishment_neighborhood || ld.neighborhood || '').trim(),
      location: (ld.location_link || '').trim(),
      property_owner: (ld.property_owner || '').trim(),
      shop_possession: (ld.shop_possession || '').trim(),
      license_number: (ld.license_number || '').trim(),
      license_date: (ld.license_date || '').trim(),
      status_date: '',
      management_registration_date: '',
      notes: (ld.location_notes || '').trim(),
      clients_count: 0,
      tasaheel_client: false,
    })
  } catch {
    // في حالة الفشل لا نمنع حفظ الترخيص
  }
}

const generateUUID = () => {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

const getDefaultProposedDate = () => {
  const d = new Date()
  d.setMonth(d.getMonth() + 3)
  return d.toISOString().split('T')[0]
}

const toDateInputValue = (val) => (val ? String(val).replace(/\//g, '-') : getDefaultProposedDate())
const toMoneyNumber = (v) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
const calcNetAmount = (serviceValue, serviceExpenses) => Math.max(0, toMoneyNumber(serviceValue) - Math.max(0, toMoneyNumber(serviceExpenses)))

const initialFormData = {
  license_type: '',
  client_name: '',
  client_address: '',
  client_national_id: '',
  client_mobile: '',
  client_email: '',
  client_job: '',
  client_role: '',
  service_value: '',
  service_expenses: '',
  amount_paid: '',
  proposed_end_date: getDefaultProposedDate(),
}

const initialLocationData = {
  // بيانات الصيدلية
  establishment_name: '',
  pharmacy_owner: '',
  pharmacy_address: '',
  pharmacy_neighborhood: '',
  governorate: '',
  license_number: '',
  license_date: '',
  pharmacy_status: '',
  // بيانات المحل
  shop_address: '',
  neighborhood: '',
  property_owner: '',
  shop_finishing: '',
  has_bathroom: false,
  has_water_meter: false,
  has_electricity_meter: false,
  has_engineering_drawing: false,
  shop_area: '',
  floors_count: '',
  property_license: '',
  shop_height: '',
  shop_possession: '',
  location_link: '',
  location_notes: '',
  notes_log: [],
  // بيانات صاحب الرخصة
  owner_name: '',
  owner_address: '',
  owner_national_id: '',
  general_registration_number: '',
  sub_registration_number: '',
  professional_license: '',
  owner_mobile: '',
  other_properties: '',
  graduation_year: '',
  owner_email: '',
  // بيانات المستشفى
  hospital_name: '',
  hospital_manager: '',
  authorized_person_name: '',
  hospital_address: '',
  hospital_neighborhood: '',
  hospital_governorate: '',
  hospital_license_number: '',
  hospital_beds_count: '',
  hospital_location: '',
  // بيانات المخزن الاضافية
  license_applicant: '',
  warehouse_name: '',
  shop_condition: '',
  request_status: '',
  // استيفاء
  envelope_send_date: '',
  license_issue_followup_started_at: '',
  license_issued_done: false,
  license_issued_done_at: '',
  // استيفاء المخزن (كل بند: checkbox + صور متعددة)
  warehouse_fulfillment_possession_document: false,
  warehouse_fulfillment_possession_document_images: [],
  warehouse_fulfillment_electricity: false,
  warehouse_fulfillment_electricity_images: [],
  warehouse_fulfillment_water: false,
  warehouse_fulfillment_water_images: [],
  warehouse_fulfillment_civil_defense: false,
  warehouse_fulfillment_civil_defense_images: [],
  warehouse_fulfillment_district_letter: false,
  warehouse_fulfillment_district_letter_images: [],
  warehouse_fulfillment_central_certificate: false,
  warehouse_fulfillment_central_certificate_images: [],
  warehouse_fulfillment_license_approval: false,
  warehouse_fulfillment_license_approval_images: [],
  warehouse_fulfillment_manager_national_id: false,
  warehouse_fulfillment_manager_national_id_images: [],
  warehouse_fulfillment_manager_syndicate_card: false,
  warehouse_fulfillment_manager_syndicate_card_images: [],
  warehouse_fulfillment_professional_license: false,
  warehouse_fulfillment_professional_license_images: [],
  warehouse_fulfillment_distribution_scope: false,
  warehouse_fulfillment_distribution_scope_images: [],
  warehouse_fulfillment_gsdp: false,
  warehouse_fulfillment_gsdp_images: [],
  warehouse_fulfillment_transport_license: false,
  warehouse_fulfillment_transport_license_images: [],
  warehouse_fulfillment_companies_tax_card: false,
  warehouse_fulfillment_companies_tax_card_images: [],
  warehouse_fulfillment_companies_commercial_registry: false,
  warehouse_fulfillment_companies_commercial_registry_images: [],
  warehouse_fulfillment_companies_board_authorization: false,
  warehouse_fulfillment_companies_board_authorization_images: [],
  warehouse_fulfillment_tasaheel_authorization: false,
  warehouse_fulfillment_tasaheel_authorization_images: [],
  first_inspection_date: '',
  first_inspection_notes: '',
  second_inspection_date: '',
  second_inspection_notes: '',
  // مالك المخزن
  entry_committee: false,
  // الوسائط
  media_video: '',
  media_image_1: '',
  media_image_2: '',
  media_image_3: '',
  media_image_4: '',
  media_image_5: '',
  media_image_6: '',
  // استيفاء صيدليات عامة (checkbox + صورة لكل بند)
  fulfillment_tasaheel_authorization: false,
  fulfillment_tasaheel_authorization_image: '',
  fulfillment_district_reply: false,
  fulfillment_district_reply_image: '',
  fulfillment_electricity: false,
  fulfillment_electricity_image: '',
  fulfillment_water: false,
  fulfillment_water_image: '',
  fulfillment_central_certificates: false,
  fulfillment_central_certificates_image: '',
  fulfillment_sub_syndicate_approval: false,
  fulfillment_sub_syndicate_approval_image: '',
  fulfillment_general_syndicate_registration: false,
  fulfillment_general_syndicate_registration_image: '',
  fulfillment_possession_document: false,
  fulfillment_possession_document_image: '',
  fulfillment_engineering_drawing: false,
  fulfillment_engineering_drawing_image: '',
  // استيفاء صيدلية خاصة بمستشفى (7 بنود، صورة واحدة لكل بند)
  pharmacy_in_hospital_fulfillment_hospital_license: false,
  pharmacy_in_hospital_fulfillment_hospital_license_image: '',
  pharmacy_in_hospital_fulfillment_free_treatment_letter: false,
  pharmacy_in_hospital_fulfillment_free_treatment_letter_image: '',
  pharmacy_in_hospital_fulfillment_hospital_authorization: false,
  pharmacy_in_hospital_fulfillment_hospital_authorization_image: '',
  pharmacy_in_hospital_fulfillment_delegate_id: false,
  pharmacy_in_hospital_fulfillment_delegate_id_image: '',
  pharmacy_in_hospital_fulfillment_delegate_fish: false,
  pharmacy_in_hospital_fulfillment_delegate_fish_image: '',
  pharmacy_in_hospital_fulfillment_delegate_birth_certificate: false,
  pharmacy_in_hospital_fulfillment_delegate_birth_certificate_image: '',
  pharmacy_in_hospital_fulfillment_engineering_drawing: false,
  pharmacy_in_hospital_fulfillment_engineering_drawing_image: '',
  pharmacy_in_hospital_fulfillment_tasaheel_authorization: false,
  pharmacy_in_hospital_fulfillment_tasaheel_authorization_image: '',
  // استيفاء المستشفى (مستشفى فقط)
  hospital_fulfillment_ownership_rent: false,
  hospital_fulfillment_ownership_rent_images: [],
  hospital_fulfillment_syndicate_registration: false,
  hospital_fulfillment_syndicate_registration_images: [],
  hospital_fulfillment_engineering_drawing: false,
  hospital_fulfillment_engineering_drawing_images: [],
  hospital_fulfillment_medical_equipment: false,
  hospital_fulfillment_medical_equipment_images: [],
  hospital_fulfillment_license_applicant_contract: false,
  hospital_fulfillment_license_applicant_contract_images: [],
  hospital_fulfillment_technical_director_doctors_contract: false,
  hospital_fulfillment_technical_director_doctors_contract_images: [],
  hospital_fulfillment_professional_license: false,
  hospital_fulfillment_professional_license_images: [],
  hospital_fulfillment_waste_license_receipt: false,
  hospital_fulfillment_waste_license_receipt_images: [],
  hospital_fulfillment_medical_stamp_receipt: false,
  hospital_fulfillment_medical_stamp_receipt_images: [],
  hospital_fulfillment_kitchen_health_certificates: false,
  hospital_fulfillment_kitchen_health_certificates_images: [],
  hospital_fulfillment_waste_incinerator: false,
  hospital_fulfillment_waste_incinerator_images: [],
  hospital_fulfillment_civil_defense: false,
  hospital_fulfillment_civil_defense_images: [],
  hospital_fulfillment_central_administration_letter: false,
  hospital_fulfillment_central_administration_letter_images: [],
  hospital_fulfillment_tasaheel_authorization: false,
  hospital_fulfillment_tasaheel_authorization_images: [],
  // استيفاء العيادة الخاصة (كل بند: checkbox + صور متعددة)
  clinic_fulfillment_rent_ownership: false,
  clinic_fulfillment_rent_ownership_images: [],
  clinic_fulfillment_id_photo: false,
  clinic_fulfillment_id_photo_images: [],
  clinic_fulfillment_syndicate_card: false,
  clinic_fulfillment_syndicate_card_images: [],
  clinic_fulfillment_syndicate_registration: false,
  clinic_fulfillment_syndicate_registration_images: [],
  clinic_fulfillment_last_syndicate_receipt: false,
  clinic_fulfillment_last_syndicate_receipt_images: [],
  clinic_fulfillment_professional_license: false,
  clinic_fulfillment_professional_license_images: [],
  clinic_fulfillment_employment_status: false,
  clinic_fulfillment_employment_status_images: [],
  clinic_fulfillment_clinic_contents: false,
  clinic_fulfillment_clinic_contents_images: [],
  clinic_fulfillment_clinic_sketch: false,
  clinic_fulfillment_clinic_sketch_images: [],
  clinic_fulfillment_syndicate_trading_license: false,
  clinic_fulfillment_syndicate_trading_license_images: [],
  clinic_fulfillment_specialist_license: false,
  clinic_fulfillment_specialist_license_images: [],
  clinic_fulfillment_graduation_certificate: false,
  clinic_fulfillment_graduation_certificate_images: [],
  clinic_fulfillment_prescription_form: false,
  clinic_fulfillment_prescription_form_images: [],
  clinic_fulfillment_signboard_photo: false,
  clinic_fulfillment_signboard_photo_images: [],
  clinic_fulfillment_electricity_phone: false,
  clinic_fulfillment_electricity_phone_images: [],
  clinic_fulfillment_clinic_room_photo: false,
  clinic_fulfillment_clinic_room_photo_images: [],
  clinic_fulfillment_civil_defense: false,
  clinic_fulfillment_civil_defense_images: [],
  clinic_fulfillment_district_reply: false,
  clinic_fulfillment_district_reply_images: [],
  clinic_fulfillment_tasaheel_authorization: false,
  clinic_fulfillment_tasaheel_authorization_images: [],
  // استيفاء العيادة التخصصية (كل بند: checkbox + صور متعددة)
  specialist_clinic_fulfillment_name_match: false,
  specialist_clinic_fulfillment_name_match_images: [],
  specialist_clinic_fulfillment_syndicate_registration: false,
  specialist_clinic_fulfillment_syndicate_registration_images: [],
  specialist_clinic_fulfillment_possession_document: false,
  specialist_clinic_fulfillment_possession_document_images: [],
  specialist_clinic_fulfillment_specialty_certificate: false,
  specialist_clinic_fulfillment_specialty_certificate_images: [],
  specialist_clinic_fulfillment_syndicate_card: false,
  specialist_clinic_fulfillment_syndicate_card_images: [],
  specialist_clinic_fulfillment_national_id: false,
  specialist_clinic_fulfillment_national_id_images: [],
  specialist_clinic_fulfillment_sketch: false,
  specialist_clinic_fulfillment_sketch_images: [],
  specialist_clinic_fulfillment_technical_director_specialist: false,
  specialist_clinic_fulfillment_technical_director_specialist_images: [],
  specialist_clinic_fulfillment_license_applicant_contract: false,
  specialist_clinic_fulfillment_license_applicant_contract_images: [],
  specialist_clinic_fulfillment_technical_director_doctors_contract: false,
  specialist_clinic_fulfillment_technical_director_doctors_contract_images: [],
  specialist_clinic_fulfillment_signboard_photo: false,
  specialist_clinic_fulfillment_signboard_photo_images: [],
  specialist_clinic_fulfillment_contract_affidavit: false,
  specialist_clinic_fulfillment_contract_affidavit_images: [],
  specialist_clinic_fulfillment_electricity: false,
  specialist_clinic_fulfillment_electricity_images: [],
  specialist_clinic_fulfillment_center_contents: false,
  specialist_clinic_fulfillment_center_contents_images: [],
  specialist_clinic_fulfillment_prices_list: false,
  specialist_clinic_fulfillment_prices_list_images: [],
  specialist_clinic_fulfillment_syndicate_contract: false,
  specialist_clinic_fulfillment_syndicate_contract_images: [],
  specialist_clinic_fulfillment_environmental_approval: false,
  specialist_clinic_fulfillment_environmental_approval_images: [],
  specialist_clinic_fulfillment_civil_defense: false,
  specialist_clinic_fulfillment_civil_defense_images: [],
  specialist_clinic_fulfillment_investment_authority: false,
  specialist_clinic_fulfillment_investment_authority_images: [],
  specialist_clinic_fulfillment_tasaheel_authorization: false,
  specialist_clinic_fulfillment_tasaheel_authorization_images: [],
}

const PharmacyLicenses = () => {
  const [savedRecords, setSavedRecords] = useState([])
  const [sortOrder, setSortOrder] = useState('newest_first') // newest_first | oldest_first
  const [selectedRecord, setSelectedRecord] = useState(null)
  const [recordsSearch, setRecordsSearch] = useState('')
  const [branchFilter, setBranchFilter] = useState(null)
  const [recordsFilterLicenseType, setRecordsFilterLicenseType] = useState('')
  const [hasSearched, setHasSearched] = useState(false)
  const [selectedEstablishment, setSelectedEstablishment] = useState(null)
  const [selectedLicense, setSelectedLicense] = useState(null)
  const [formData, setFormData] = useState(initialFormData)
  const [locationData, setLocationData] = useState(initialLocationData)
  const [locationNotesDraft, setLocationNotesDraft] = useState('')
  const [loading, setLoading] = useState(false)
  const [fetching, setFetching] = useState(false)
  const PAGE_SIZE = 40
  const [recordsPage, setRecordsPage] = useState(1)
  const [followUpPage, setFollowUpPage] = useState(1)
  const { showToast } = useToast()
  const { user } = useAuth()
  const location = useLocation()
  const [activeTab, setActiveTab] = useState('التراخيص')
  const [fulfillmentOrderMap, setFulfillmentOrderMap] = useState(() => {
    try {
      const raw = localStorage.getItem(FULFILLMENT_ORDER_STORAGE_KEY)
      return raw ? JSON.parse(raw) : {}
    } catch {
      return {}
    }
  })

  useEffect(() => {
    const tab = location.state?.openTab
    if (tab && ['التراخيص', 'حسابات عملاء التراخيص', 'نقل الملكية', 'تعديل رسم هندسي', 'تجديد مدة سريان مخزن', 'استشارات قانونية'].includes(tab)) {
      setActiveTab(tab)
    }
  }, [location.state?.openTab])

  useEffect(() => {
    try {
      localStorage.setItem(FULFILLMENT_ORDER_STORAGE_KEY, JSON.stringify(fulfillmentOrderMap || {}))
    } catch {}
  }, [fulfillmentOrderMap])
  const [licenseTypes, setLicenseTypes] = useState(DEFAULT_LICENSE_TYPES)
  const [establishmentTypes, setEstablishmentTypes] = useState([])
  const [showAddType, setShowAddType] = useState(false)
  const [showManageTypes, setShowManageTypes] = useState(false)
  const [newTypeName, setNewTypeName] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [confirmMessage, setConfirmMessage] = useState('')
  const [confirmAction, setConfirmAction] = useState(null)

  // الخزنة (treasury) forms
  const [treasuryDepositForm, setTreasuryDepositForm] = useState({
    amount: '', category: '', payment_method: 'cash', date: new Date().toISOString().slice(0, 10), notes: '',
  })
  const [treasuryWithdrawForm, setTreasuryWithdrawForm] = useState({ amount: '', category: '', payment_method: 'cash', notes: '' })
  const [treasurySubmitLoading, setTreasurySubmitLoading] = useState(false)

  // العملاء وحساباتهم (finance requests in حسابات عملاء التراخيص)
  const [financeRequestsList, setFinanceRequestsList] = useState([])
  const [financeRequestsLoading, setFinanceRequestsLoading] = useState(false)
  const [treasuryRejections, setTreasuryRejections] = useState([])
  const [selectedFinanceRequest, setSelectedFinanceRequest] = useState(null)
  const [selectedFinanceDetails, setSelectedFinanceDetails] = useState(null)
  const [financeRequestTransactions, setFinanceRequestTransactions] = useState({ payments: [], expenses: [], totals: { total_payments: 0, total_expenses: 0, client_money_remaining_with_us: 0 } })
  const [financePaymentForm, setFinancePaymentForm] = useState({ amount: '', payment_date: new Date().toISOString().slice(0, 10), payment_method: 'cash', notes: '' })
  const [financeExpenseForm, setFinanceExpenseForm] = useState({ amount: '', expense_item: '', expense_date: new Date().toISOString().slice(0, 10), payment_method: 'cash', notes: '' })
  const [generalWithdrawForm, setGeneralWithdrawForm] = useState({ amount: '', category: '', payment_method: 'cash', notes: '' })

  const showConfirm = (message, action) => {
    setConfirmMessage(message)
    setConfirmAction(() => action)
    setConfirmOpen(true)
  }

  const initialTransferData = {
    client_name: '', client_job: '', client_address: '', client_phone: '', national_id: '',
    tasaheel: false, client_email: '', client_role: '', order_status: '', service_price: '', service_expenses: '',
    amount_paid: '', proposed_end_date: getDefaultProposedDate(), notes: '', notes_log: [],
    establishment_name: '', establishment_address: '', establishment_neighborhood: '',
    establishment_status: '', establishment_type: '', owner_name: '', property_owner: '',
    license_number: '', license_date: '', sub_syndicate: '', shop_possession: '', location_link: '',
    fulfillment: {},
    fulfillment_images: {},
    seller_name: '', seller_address: '', seller_national_id: '', seller_general_reg: '', seller_sub_reg: '',
    seller_mobile: '', seller_other_props: '', seller_graduation: '', seller_email: '',
    buyer_name: '', buyer_address: '', buyer_national_id: '', buyer_general_reg: '', buyer_sub_reg: '',
    buyer_mobile: '', buyer_other_props: '', buyer_graduation: '', buyer_email: '', buyer_tasaheel: false,
  }
  const [transferData, setTransferData] = useState(initialTransferData)

  // نقل ملكية مخزن: نفس بيانات ترخيص مخزن + بيانات المشتري
  const initialTransferWarehouseData = {
    client_name: '', client_address: '', client_national_id: '', client_mobile: '', client_email: '',
    client_job: '', client_role: '', order_status: '', service_price: '', service_expenses: '', amount_paid: '',
    proposed_end_date: getDefaultProposedDate(), notes: '', notes_log: [],
    shop_area: '', warehouse_name: '', shop_height: '', shop_address: '', floors_count: '',
    neighborhood: '', shop_condition: '', property_license: '', shop_possession: '',
    has_bathroom: false, has_water_meter: false, has_electricity_meter: false,
    property_owner: '', request_status: '', location_link: '', location_notes: '', location_notes_log: [], envelope_send_date: '',
    warehouse_fulfillment_possession_document: false,
    warehouse_fulfillment_possession_document_images: [],
    warehouse_fulfillment_electricity: false,
    warehouse_fulfillment_electricity_images: [],
    warehouse_fulfillment_water: false,
    warehouse_fulfillment_water_images: [],
    warehouse_fulfillment_civil_defense: false,
    warehouse_fulfillment_civil_defense_images: [],
    transfer_warehouse_fulfillment_waiver_contract: false,
    transfer_warehouse_fulfillment_waiver_contract_images: [],
    warehouse_fulfillment_central_certificate: false,
    warehouse_fulfillment_central_certificate_images: [],
    warehouse_fulfillment_license_approval: false,
    warehouse_fulfillment_license_approval_images: [],
    warehouse_fulfillment_manager_national_id: false,
    warehouse_fulfillment_manager_national_id_images: [],
    warehouse_fulfillment_manager_syndicate_card: false,
    warehouse_fulfillment_manager_syndicate_card_images: [],
    warehouse_fulfillment_professional_license: false,
    warehouse_fulfillment_professional_license_images: [],
    warehouse_fulfillment_distribution_scope: false,
    warehouse_fulfillment_distribution_scope_images: [],
    warehouse_fulfillment_gsdp: false,
    warehouse_fulfillment_gsdp_images: [],
    warehouse_fulfillment_transport_license: false,
    warehouse_fulfillment_transport_license_images: [],
    warehouse_fulfillment_companies_tax_card: false,
    warehouse_fulfillment_companies_tax_card_images: [],
    warehouse_fulfillment_companies_commercial_registry: false,
    warehouse_fulfillment_companies_commercial_registry_images: [],
    warehouse_fulfillment_companies_board_authorization: false,
    warehouse_fulfillment_companies_board_authorization_images: [],
    warehouse_fulfillment_tasaheel_authorization: false,
    warehouse_fulfillment_tasaheel_authorization_images: [],
    buyer_name: '', buyer_address: '', buyer_national_id: '', buyer_general_reg: '', buyer_sub_reg: '',
    buyer_mobile: '', buyer_other_props: '', buyer_graduation: '', buyer_email: '', buyer_tasaheel: false,
  }
  const [transferWarehouseData, setTransferWarehouseData] = useState(initialTransferWarehouseData)
  const [transferKind, setTransferKind] = useState(null)

  // تجديد مدة سريان مخزن: نفس بيانات ترخيص مخازن مع استيفاء مختلف
  const initialRenewalWarehouseData = {
    client_name: '', client_address: '', client_national_id: '', client_mobile: '', client_email: '',
    client_job: '', client_role: '', service_value: '', service_expenses: '', amount_paid: '', proposed_end_date: getDefaultProposedDate(), notes: '', notes_log: [],
    owner_name: '', owner_address: '', owner_national_id: '', owner_mobile: '', owner_email: '',
    shop_area: '', warehouse_name: '', shop_height: '', shop_address: '', floors_count: '',
    neighborhood: '', shop_condition: '', property_license: '', shop_possession: '',
    has_bathroom: false, has_water_meter: false, has_electricity_meter: false,
    property_owner: '', request_status: '', location_link: '', location_notes: '', location_notes_log: [], envelope_send_date: '',
    renewal_fulfillment_gsdp: false, renewal_fulfillment_gsdp_images: [],
    renewal_fulfillment_vehicle_license: false, renewal_fulfillment_vehicle_license_images: [],
    renewal_fulfillment_commercial_registry: false, renewal_fulfillment_commercial_registry_images: [],
    renewal_fulfillment_tax_card: false, renewal_fulfillment_tax_card_images: [],
    renewal_fulfillment_manager_national_id: false, renewal_fulfillment_manager_national_id_images: [],
    renewal_fulfillment_manager_card: false, renewal_fulfillment_manager_card_images: [],
    renewal_fulfillment_manager_professional_license: false, renewal_fulfillment_manager_professional_license_images: [],
    renewal_fulfillment_possession_document: false, renewal_fulfillment_possession_document_images: [],
    renewal_fulfillment_original_license: false, renewal_fulfillment_original_license_images: [],
    renewal_fulfillment_tasaheel_authorization: false, renewal_fulfillment_tasaheel_authorization_images: [],
  }
  const [renewalWarehouseData, setRenewalWarehouseData] = useState(initialRenewalWarehouseData)

  const initialAreasData = {
    client_name: '', client_job: '', client_address: '', client_email: '', national_id: '', client_phone: '',
    service_price: '', service_expenses: '', amount_paid: '', order_status: '', client_role: '', proposed_end_date: getDefaultProposedDate(),
    tasaheel: false, notes: '', notes_log: [],
    establishment_name: '', establishment_address: '', establishment_neighborhood: '', establishment_status: '',
    owner_name: '', license_number: '', current_area: '', property_license: '', added_part_possession: '',
    license_photo: false, engineering_drawing: false, district_reply: false, old_engineering_drawing: false, tawkeel_tasaheel: false, area_to_add: '', area_to_delete: '', pharmacy_height: '', location_link: '',
    license_photo_image: '', engineering_drawing_image: '', district_reply_image: '', old_engineering_drawing_image: '', tawkeel_tasaheel_image: '',
    modify_pharmacy_door: false,
    daily_withholding: '',
    daily_withholding_reason: '',
  }
  const [areasMode, setAreasMode] = useState(null)
  const [areasData, setAreasData] = useState(initialAreasData)
  const [areasNotesDraft, setAreasNotesDraft] = useState('')
  const [transferNotesDraft, setTransferNotesDraft] = useState('')
  const [transferWarehouseNotesDraft, setTransferWarehouseNotesDraft] = useState('')
  const [transferWarehouseLocationNotesDraft, setTransferWarehouseLocationNotesDraft] = useState('')
  const [renewalNotesDraft, setRenewalNotesDraft] = useState('')
  const [renewalLocationNotesDraft, setRenewalLocationNotesDraft] = useState('')

  const handleAreasChange = (e) => {
    const { name, value, type, checked } = e.target
    setAreasData((p) => ({ ...p, [name]: type === 'checkbox' ? checked : value }))
  }

  const initialExtractReplaceData = {
    client_name: '', client_job: '', national_id: '', client_address: '', client_email: '', client_phone: '',
    request_type: '', service_price: '', service_expenses: '', amount_paid: '', order_status: '', client_role: '',
    proposed_end_date: getDefaultProposedDate(), tasaheel: false, notes: '',
    establishment_name: '', establishment_address: '', establishment_neighborhood: '', establishment_status: '',
    location_link: '', owner_name: '', property_owner: '', license_number: '', shop_possession: '',
  }
  const [extractReplaceData, setExtractReplaceData] = useState(initialExtractReplaceData)

  const handleExtractReplaceChange = (e) => {
    const { name, value, type, checked } = e.target
    setExtractReplaceData((p) => ({ ...p, [name]: type === 'checkbox' ? checked : value }))
  }

  const initialEngineeringData = {
    client_name: '', client_address: '', national_id: '', client_phone: '', client_email: '',
    service_price: '', service_expenses: '', amount_paid: '', proposed_end_date: getDefaultProposedDate(),
    add_mezzanine: false, add_bathroom: false, modify_pharmacy_door: false,
    license_photo: false, engineering_drawing: false,
    establishment_name: '', establishment_address: '', establishment_neighborhood: '', establishment_status: '',
    owner_name: '', license_number: '', area: '', pharmacy_height: '', location_link: '',
    daily_withholding: '',
    daily_withholding_reason: '',
  }
  const [engineeringData, setEngineeringData] = useState(initialEngineeringData)

  const handleEngineeringChange = (e) => {
    const { name, value, type, checked } = e.target
    setEngineeringData((p) => ({ ...p, [name]: type === 'checkbox' ? checked : value }))
  }

  const initialCancelLicenseData = {
    client_name: '', client_address: '', national_id: '', client_phone: '', client_email: '',
    service_price: '', service_expenses: '', amount_paid: '', proposed_end_date: getDefaultProposedDate(),
    cancel_reason: '', court_termination: false,
    establishment_name: '', establishment_address: '', establishment_neighborhood: '', establishment_status: '',
    owner_name: '', license_number: '', pharmacy_status: '', signboard: '',
  }
  const [cancelLicenseData, setCancelLicenseData] = useState(initialCancelLicenseData)

  const handleCancelLicenseChange = (e) => {
    const { name, value, type, checked } = e.target
    setCancelLicenseData((p) => ({ ...p, [name]: type === 'checkbox' ? checked : value }))
  }

  const fulfillmentDocs = [
    'توكيل تساهيل', 'صحيفة حالة جنائية', 'بطاقة رقم قومي', 'كارنية النقابة العامة', 'شهادة ميلاد',
    'ترخيص مزاولة مهنة', 'شهادات هيئة الدواء', 'شهادة قيد النقابة', 'موافقة اسم تجاري',
    'أصل رخصة الصيدلية', 'عقد بيع الجدك', 'سند الحيازة', 'طلب نقل الملكية',
  ]

  const handleTransferChange = (e) => {
    const { name, value, type, checked } = e.target
    setTransferData((p) => ({ ...p, [name]: type === 'checkbox' ? checked : value }))
  }

  const handleTransferWarehouseChange = (e) => {
    const { name, value, type, checked } = e.target
    setTransferWarehouseData((p) => ({ ...p, [name]: type === 'checkbox' ? checked : value }))
  }

  const handleRenewalWarehouseChange = (e) => {
    const { name, value, type, checked } = e.target
    setRenewalWarehouseData((p) => ({ ...p, [name]: type === 'checkbox' ? checked : value }))
  }

  const loadLicenseTypes = async () => {
    try {
      const types = await dataApi.getPharmacyLicenseTypes()
      const base = types && types.length ? types : []
      const merged = [...base]
      for (const t of DEFAULT_LICENSE_TYPES) {
        if (!merged.includes(t)) merged.push(t)
      }
      setLicenseTypes(merged)
    } catch {
      setLicenseTypes(DEFAULT_LICENSE_TYPES)
    }
  }

  const loadEstablishmentTypes = async () => {
    try {
      const types = await dataApi.getEstablishmentTypes()
      setEstablishmentTypes(types || [])
    } catch {
      setEstablishmentTypes([])
    }
  }

  const handleDeleteLicenseType = (name) => {
    showConfirm(`هل أنت متأكد من حذف "${name}"؟`, async () => {
      const result = await dataApi.deletePharmacyLicenseType(name)
      if (result?.success) {
        await loadLicenseTypes()
        if (formData.license_type === name) setFormData((p) => ({ ...p, license_type: '' }))
        showToast('تم الحذف', 'success')
      } else showToast(result?.error || 'فشل الحذف', 'error')
    })
  }

  const handleMoveLicenseType = async (index, direction) => {
    const newList = [...licenseTypes]
    const target = index + direction
    if (target < 0 || target >= newList.length) return
    ;[newList[index], newList[target]] = [newList[target], newList[index]]
    const result = await dataApi.updatePharmacyLicenseTypesOrder(newList)
    if (result?.success !== false) {
      setLicenseTypes(newList)
      showToast('تم تغيير الترتيب', 'success')
    } else showToast(result?.error || 'فشل', 'error')
  }

  const isHospitalPharmacy = () => ['صيدلية خاصة بمستشفى', 'مركز طبي متخصص', 'مستشفى'].includes(formData.license_type)
  const isMedicalCenter = () => formData.license_type === 'مركز طبي متخصص'
  const isHospitalOnly = () => ['صيدلية خاصة بمستشفى', 'مستشفى'].includes(formData.license_type)
  const isPharmacyInHospital = () => formData.license_type === 'صيدلية خاصة بمستشفى'
  const isWarehouse = () => ['مخازن', 'ملحق تابع مخزن ادوية'].includes(formData.license_type)
  const isPrivateClinic = () => formData.license_type === 'عيادة خاصة'
  const isSpecialistClinic = () => formData.license_type === 'عيادة تخصصية'
  const isPharmacyLikeForm = () => ['صيدلية عامة', 'محل خزن تابع صيدلية', 'عيادة خاصة', 'عيادة تخصصية', 'صيدلية خاصة بمستشفى', 'مركز طبي متخصص', 'مستشفى'].includes(formData.license_type)
  const isPharmacyStorageBranch = () => formData.license_type === 'محل خزن تابع صيدلية'
  const isGeneralPharmacy = () => isPharmacyLikeForm()
  const getEntityLabel = () => {
    const t = formData.license_type
    if (t === 'عيادة خاصة') return 'العيادة الخاصة'
    if (t === 'عيادة تخصصية') return 'العيادة التخصصية'
    if (t === 'مركز طبي متخصص') return 'المركز الطبي المتخصص'
    if (t === 'مستشفى') return 'المستشفى'
    if (t === 'محل خزن تابع صيدلية') return 'محل الخزن التابع للصيدلية'
    if (t === 'ملحق تابع مخزن ادوية') return 'الملحق التابع لمخزن الأدوية'
    return 'الصيدلية'
  }
  const getHospitalSectionLabel = () => {
    const t = formData.license_type
    if (t === 'مركز طبي متخصص') return 'بيانات المركز الطبي المتخصص'
    if (t === 'مستشفى') return 'بيانات المستشفى'
    return 'بيانات المستشفى'
  }
  const getHospitalEntityLabel = () => {
    const t = formData.license_type
    if (t === 'مركز طبي متخصص') return 'المركز الطبي المتخصص'
    return 'المستشفى'
  }

  const fetchSavedRecords = async (search, licenseType, tabFilterPrefix, licensesOnly = false) => {
    const q = (search !== undefined ? search : recordsSearch).trim()
    const typeFilter = licenseType !== undefined ? licenseType : recordsFilterLicenseType
    try {
      setFetching(true)
      setHasSearched(true)
      const result = await dataApi.getPharmacyLicenses(q, branchFilter, tabFilterPrefix || licensesOnly ? null : (typeFilter || null))
      let list = result || []
      if (tabFilterPrefix && typeof tabFilterPrefix === 'string') {
        list = list.filter((r) => (r.license_type || '').startsWith(tabFilterPrefix))
      }
      if (licensesOnly && Array.isArray(licenseTypes) && licenseTypes.length) {
        list = list.filter((r) => licenseTypes.includes(r.license_type || ''))
      }
      setSavedRecords(list)
      setRecordsPage(1)
    } catch {
      setSavedRecords([])
      setRecordsPage(1)
    } finally {
      setFetching(false)
    }
  }

  const handleRecordsSearch = () => {
    if (!recordsSearch.trim()) {
      setSavedRecords([])
      setHasSearched(true)
      setRecordsPage(1)
      return
    }
    if (activeTab === 'نقل الملكية') fetchSavedRecords(recordsSearch, 'نقل ملكية')
    else if (activeTab === 'تعديل رسم هندسي') fetchSavedRecords(recordsSearch, null, 'تعديل رسم هندسي')
    else if (activeTab === 'تجديد مدة سريان مخزن') fetchSavedRecords(recordsSearch, 'تجديد مدة سريان مخزن')
    else if (activeTab === 'التراخيص') fetchSavedRecords(recordsSearch, recordsFilterLicenseType || undefined, undefined, !recordsFilterLicenseType)
    else fetchSavedRecords(recordsSearch)
  }

  const sortedRecords = useMemo(() => {
    const dateKey = (r) => (r.updated_at || r.created_at || '').toString()
    const sorted = [...savedRecords].sort((a, b) => dateKey(b).localeCompare(dateKey(a)))
    return sortOrder === 'oldest_first' ? sorted.reverse() : sorted
  }, [savedRecords, sortOrder])

  const recordsTotalPages = useMemo(() => Math.max(1, Math.ceil(sortedRecords.length / PAGE_SIZE)), [sortedRecords.length])
  const paginatedRecords = useMemo(() => {
    const p = Math.min(Math.max(1, recordsPage), recordsTotalPages)
    const start = (p - 1) * PAGE_SIZE
    return sortedRecords.slice(start, start + PAGE_SIZE)
  }, [sortedRecords, recordsPage, recordsTotalPages])

  const loadRecordIntoForm = (record) => {
    if (!record) return
    setLocationNotesDraft('')
    setAreasNotesDraft('')
    setTransferNotesDraft('')
    setTransferWarehouseNotesDraft('')
    setTransferWarehouseLocationNotesDraft('')
    setRenewalNotesDraft('')
    setRenewalLocationNotesDraft('')
    setSelectedLicense(record)
    setSelectedEstablishment(record.establishment_id ? { id: record.establishment_id } : null)
    setFormData({
      license_type: record.license_type || '',
      client_name: record.client_name || '',
      client_address: record.client_address || '',
      client_national_id: record.client_national_id || '',
      client_mobile: record.client_mobile || '',
      client_email: record.client_email || '',
      client_job: record.client_job || '',
      client_role: record.client_role || '',
      service_value: record.service_value ?? '',
      service_expenses: record.service_expenses ?? '',
      amount_paid: record.amount_paid ?? '',
      proposed_end_date: toDateInputValue(record.proposed_end_date),
    })
    dataApi.getFinanceRequestDetails('pharmacy_license', record.id).then((fd) => {
      if (!fd) return
      setFormData((prev) => ({ ...prev, amount_paid: fd.paid_amount ?? prev.amount_paid }))
    }).catch(() => {})
    try {
      const ld = typeof record.location_data === 'string' ? JSON.parse(record.location_data) : record.location_data
      const lt = record.license_type || ''
      const recordDateFallback = record?.updated_at || record?.created_at
      if (lt === 'نقل ملكية' && ld) {
        if (ld.transfer_kind === 'مخزن') {
          setTransferKind('مخزن')
          let tw = { ...initialTransferWarehouseData, ...ld }
          tw = migrateLegacyNotes(tw, 'notes', 'notes_log', recordDateFallback)
          tw = migrateLegacyNotes(tw, 'location_notes', 'location_notes_log', recordDateFallback)
          setTransferWarehouseData(tw)
          setTransferData(initialTransferData)
        } else {
          setTransferKind(ld.transfer_kind || 'صيدلية')
          setTransferData(migrateLegacyNotes({ ...initialTransferData, ...ld }, 'notes', 'notes_log', recordDateFallback))
          setTransferWarehouseData(initialTransferWarehouseData)
        }
      } else {
        setTransferData(initialTransferData)
        setTransferKind(null)
        setTransferWarehouseData(initialTransferWarehouseData)
      }
      if (lt === 'تجديد مدة سريان مخزن' && ld) {
        let rw = { ...initialRenewalWarehouseData, ...ld }
        rw = migrateLegacyNotes(rw, 'notes', 'notes_log', recordDateFallback)
        rw = migrateLegacyNotes(rw, 'location_notes', 'location_notes_log', recordDateFallback)
        setRenewalWarehouseData(rw)
      } else {
        setRenewalWarehouseData(initialRenewalWarehouseData)
      }
      if (lt.startsWith('تعديل رسم هندسي') && ld) {
        setAreasMode(lt.includes('حذف') ? 'delete' : (lt.includes('تعديل داخلي') ? 'internal' : 'add'))
        const mergedAreas = migrateLegacyNotes({ ...initialAreasData, ...ld }, 'notes', 'notes_log', record?.updated_at || record?.created_at)
        setAreasData(mergedAreas)
      }
      if (ld) {
        if (lt === 'تجديد مدة سريان مخزن') {
          setLocationData(initialLocationData)
        } else {
          const merged = { ...initialLocationData, ...ld }
          // ترحيل البند القديم "ايصال كهرباء وايصال مياه" إلى البندين الجديدين
          if (ld.fulfillment_electricity_water !== undefined) {
            merged.fulfillment_electricity = merged.fulfillment_electricity ?? ld.fulfillment_electricity_water
            merged.fulfillment_water = merged.fulfillment_water ?? ld.fulfillment_electricity_water
          }
          if (ld.fulfillment_electricity_water_image) {
            if (!merged.fulfillment_electricity_image) merged.fulfillment_electricity_image = ld.fulfillment_electricity_water_image
            if (!merged.fulfillment_water_image) merged.fulfillment_water_image = ld.fulfillment_electricity_water_image
          }
          setLocationData(migrateLegacyNotes(merged, 'location_notes', 'notes_log', record?.updated_at || record?.created_at))
        }
      } else {
        setLocationData(initialLocationData)
      }
    } catch {
      setLocationData(initialLocationData)
      setTransferData(initialTransferData)
    }
  }

  const clearForm = () => {
    setSelectedRecord(null)
    setSelectedLicense(null)
    setSelectedEstablishment(null)
    setFormData({ ...initialFormData, proposed_end_date: getDefaultProposedDate() })
    setLocationNotesDraft('')
    setAreasNotesDraft('')
    setTransferNotesDraft('')
    setTransferWarehouseNotesDraft('')
    setTransferWarehouseLocationNotesDraft('')
    setRenewalNotesDraft('')
    setRenewalLocationNotesDraft('')
    setLocationData(initialLocationData)
    setTransferData(initialTransferData)
    setTransferKind(null)
    setTransferWarehouseData(initialTransferWarehouseData)
    setRenewalWarehouseData(initialRenewalWarehouseData)
    setAreasData(initialAreasData)
    setAreasMode(null)
  }

  useEffect(() => {
    loadLicenseTypes()
    loadEstablishmentTypes()
  }, [])

  useEffect(() => {
    setSavedRecords([])
    setHasSearched(false)
  }, [branchFilter])

  useEffect(() => {
    setSavedRecords([])
    setHasSearched(false)
    setRecordsSearch('')
    const openingFromFollowUp = activeTab === 'التراخيص' && selectedRecord
    if (!openingFromFollowUp) setSelectedRecord(null)
    if (!openingFromFollowUp) clearForm()
    setTransferData(initialTransferData)
    setAreasData(initialAreasData)
    setAreasMode(null)
    setTransferKind(null)
    setTransferWarehouseData(initialTransferWarehouseData)
    setRenewalWarehouseData(initialRenewalWarehouseData)
    setExtractReplaceData(initialExtractReplaceData)
    setEngineeringData(initialEngineeringData)
    setCancelLicenseData(initialCancelLicenseData)
    if (activeTab !== 'استشارات قانونية') setFollowUpLegalRecord(null)
  }, [activeTab])

  useEffect(() => {
    if (selectedRecord) {
      loadRecordIntoForm(selectedRecord)
    }
  }, [selectedRecord])

  useEffect(() => {
    setShowAddType(formData.license_type === 'اخرى')
  }, [formData.license_type])

  useEffect(() => {
    if (activeTab !== 'التراخيص') return
    if (!LICENSE_ISSUE_ELIGIBLE_TYPES.has(formData.license_type || '')) return
    setLocationData((prev) => {
      const complete = isLicenseFulfillmentFullyComplete(formData.license_type, prev)
      const hasStart = !!String(prev?.[LICENSE_ISSUE_START_KEY] || '').trim()
      const isDone = !!prev?.[LICENSE_ISSUED_DONE_KEY]
      const today = toDateOnly(new Date())
      if (complete && !hasStart) {
        return { ...prev, [LICENSE_ISSUE_START_KEY]: today }
      }
      if (!complete && hasStart && !isDone) {
        return { ...prev, [LICENSE_ISSUE_START_KEY]: '' }
      }
      return prev
    })
  }, [activeTab, formData.license_type, locationData])

  const refreshFollowUpRecords = async () => {
    try {
      const [pharmacyList, legalList] = await Promise.all([
        dataApi.getPharmacyLicenses('', branchFilter),
        dataApi.getLegalConsultations('', branchFilter),
      ])
      const pharmacy = (pharmacyList || []).map((r) => ({ ...r, _followUpSource: 'pharmacy_license' }))
      const legal = (legalList || []).map((r) => ({
        ...r,
        _followUpSource: 'legal_consultation',
        id: r.id,
        client_name: r.client_data?.client_name || '',
        license_type: 'استشارات قانونية',
      }))
      const combined = [...pharmacy, ...legal].sort((a, b) => String(b.updated_at || b.created_at || '').localeCompare(String(a.updated_at || a.created_at || '')))
      setFollowUpRecords(combined)
      setFollowUpPage(1)
    } catch { setFollowUpRecords([]) }
  }

  const handleDeleteLicensePermanent = async (record) => {
    if (!record?.id) return
    setConfirmOpen(false)
    setLoading(true)
    try {
      const res = await dataApi.deletePharmacyLicensePermanent(record.id)
      if (!res?.success) {
        showToast(res?.error || 'فشل الحذف', 'error')
        return
      }
      showToast('تم الحذف النهائي للطلب؛ خُصمت مدفوعات الخزنة المرتبطة إن وُجدت', 'success')
      if (selectedRecord?.id === record.id) {
        setSelectedRecord(null)
        setSelectedLicense(null)
        setSelectedEstablishment(null)
      }
      if (selectedLicense?.id === record.id) {
        setSelectedLicense(null)
      }
      if (activeTab === 'التراخيص') {
        await fetchSavedRecords(recordsSearch, recordsFilterLicenseType || undefined, undefined, !recordsFilterLicenseType)
      } else {
        await fetchSavedRecords(recordsSearch)
      }
      await refreshFollowUpRecords()
    } catch (e) {
      showToast(e?.message || 'فشل الحذف', 'error')
    } finally {
      setLoading(false)
    }
  }

  const handleMarkLicenseIssued = async (record, e) => {
    e?.stopPropagation?.()
    if (!record?.id) return
    const ld = normalizeLocationData(record.location_data)
    if (ld[LICENSE_ISSUED_DONE_KEY]) return
    const payloadLocation = {
      ...ld,
      [LICENSE_ISSUED_DONE_KEY]: true,
      [LICENSE_ISSUED_DONE_AT_KEY]: toDateOnly(new Date()),
    }
    try {
      const res = await dataApi.updatePharmacyLicense(record.id, { location_data: JSON.stringify(payloadLocation) })
      if (res?.success === false) {
        showToast(res?.error || 'فشل تحديث حالة الصدور', 'error')
        return
      }
      showToast('تم تأكيد صدور الرخصة', 'success')
      await refreshFollowUpRecords()
      if (selectedRecord?.id === record.id) {
        setSelectedRecord((prev) => (prev ? { ...prev, location_data: payloadLocation } : prev))
      }
    } catch {
      showToast('فشل تحديث حالة الصدور', 'error')
    }
  }

  const loadFinanceRequestsList = async () => {
    setFinanceRequestsLoading(true)
    try {
      const reqs = await dataApi.getFinanceRequests('', '', '', branchFilter)
      const pharmacyReqs = (reqs || []).filter((r) => ['pharmacy_license', 'pharmacy_licenses'].includes(r.module_key || ''))
      setFinanceRequestsList(pharmacyReqs)
    } catch {
      setFinanceRequestsList([])
    } finally {
      setFinanceRequestsLoading(false)
    }
  }

  const openFinanceRequestDetails = async (req) => {
    setSelectedFinanceRequest(req)
    try {
      const [details, tx] = await Promise.all([
        dataApi.getFinanceRequestDetails(req.module_key, req.request_id),
        dataApi.getFinanceRequestTransactions(req.module_key, req.request_id),
      ])
      let resolvedDetails = details
      if (!resolvedDetails && req._sourceRecord) {
        const r = req._sourceRecord
        const isLegal = r._followUpSource === 'legal_consultation'
        const price = isLegal ? (Number(r.price) || 0) : (Number(r.service_value) || 0)
        const paid = isLegal ? (Number(r.paid_amount) || 0) : (Number(r.amount_paid) || 0)
        const tot = (tx && tx.totals) ? tx.totals : {}
        resolvedDetails = {
          customer_name:
            req.customer_name ||
            (!isLegal && r ? getLicenseRecordDisplayName(r) : '') ||
            'بدون اسم',
          title: req.title || '',
          price,
          paid_amount: paid,
          remaining_amount: Math.max(price - paid, 0),
          request_total_expenses: Number(tot.total_expenses) || 0,
          client_money_remaining_with_us: paid + (Number(tot.total_payments) || 0) - (Number(tot.total_expenses) || 0),
        }
      }
      setSelectedFinanceDetails(resolvedDetails)
      setFinanceRequestTransactions(tx || { payments: [], expenses: [], totals: { total_payments: 0, total_expenses: 0, client_money_remaining_with_us: 0 } })
    } catch {
      setSelectedFinanceDetails(null)
      setFinanceRequestTransactions({ payments: [], expenses: [], totals: { total_payments: 0, total_expenses: 0, client_money_remaining_with_us: 0 } })
    }
  }

  const handleTreasuryDepositSubmit = async (e) => {
    e.preventDefault()
    const amount = Number(treasuryDepositForm.amount || 0)
    if (!(amount > 0)) {
      showToast('أدخل مبلغاً صحيحاً', 'error')
      return
    }
    if (!(treasuryDepositForm.category || '').trim()) {
      showToast('أدخل التصنيف', 'error')
      return
    }
    const res = await dataApi.createPendingTreasuryRequest({
      id: generateUUID(),
      type: 'deposit',
      amount,
      category: treasuryDepositForm.category.trim(),
      payment_method: treasuryDepositForm.payment_method || 'cash',
      transaction_date: treasuryDepositForm.date || new Date().toISOString().slice(0, 10),
      notes: treasuryDepositForm.notes?.trim() || '',
      from_page: 'pharmacy_licenses',
    })
    if (res?.success === false) {
      showToast(res.error || 'فشل في إرسال الطلب', 'error')
      return
    }
    showToast('تم إرسال طلب الإيداع - انتظر الموافقة من صفحة الماليات', 'success')
    setTreasuryDepositForm({ amount: '', category: '', payment_method: 'cash', date: new Date().toISOString().slice(0, 10), notes: '' })
  }

  const handleGeneralWithdrawSubmit = async (e) => {
    e.preventDefault()
    const amt = Number(generalWithdrawForm.amount || 0)
    if (!(amt > 0)) { showToast('أدخل مبلغاً صحيحاً', 'error'); return }
    if (!(generalWithdrawForm.category || '').trim()) { showToast('أدخل السبب/البند', 'error'); return }
    const res = await dataApi.createPendingTreasuryRequest({
      id: generateUUID(),
      type: 'withdrawal',
      amount: amt,
      category: generalWithdrawForm.category.trim(),
      payment_method: generalWithdrawForm.payment_method || 'cash',
      notes: generalWithdrawForm.notes?.trim() || '',
      from_page: 'pharmacy_licenses',
    })
    if (res?.success === false) {
      showToast(res.error || 'فشل في إرسال الطلب', 'error')
      return
    }
    showToast('تم إرسال طلب السحب - انتظر الموافقة من صفحة الماليات', 'success')
    setGeneralWithdrawForm({ amount: '', category: '', payment_method: 'cash', notes: '' })
  }

  const handleTreasuryWithdrawSubmit = async (e) => {
    e.preventDefault()
    const amount = Number(treasuryWithdrawForm.amount || 0)
    if (!(amount > 0)) {
      showToast('أدخل مبلغاً صحيحاً', 'error')
      return
    }
    if (!(treasuryWithdrawForm.category || '').trim()) {
      showToast('أدخل التصنيف', 'error')
      return
    }
    const res = await dataApi.createPendingTreasuryRequest({
      id: generateUUID(),
      type: 'withdrawal',
      amount,
      category: treasuryWithdrawForm.category.trim(),
      payment_method: treasuryWithdrawForm.payment_method || 'cash',
      notes: treasuryWithdrawForm.notes?.trim() || '',
      from_page: 'pharmacy_licenses',
    })
    if (res?.success === false) {
      showToast(res.error || 'فشل في إرسال الطلب', 'error')
      return
    }
    showToast('تم إرسال طلب السحب - انتظر الموافقة من صفحة الماليات', 'success')
    setTreasuryWithdrawForm({ amount: '', category: '', payment_method: 'cash', notes: '' })
  }

  const handleAddFinancePayment = async (e) => {
    e.preventDefault()
    if (!selectedFinanceRequest) return
    const amount = Number(financePaymentForm.amount || 0)
    if (!(amount > 0)) {
      showToast('أدخل مبلغاً صحيحاً', 'error')
      return
    }
    setTreasurySubmitLoading(true)
    try {
      const res = await dataApi.addFinancePayment(selectedFinanceRequest.module_key, selectedFinanceRequest.request_id, {
        amount,
        payment_date: financePaymentForm.payment_date || new Date().toISOString().slice(0, 10),
        payment_method: financePaymentForm.payment_method || 'cash',
        notes: financePaymentForm.notes?.trim() || '',
      })
      if (res?.success === false) {
        showToast(res.error || 'فشل في إضافة السداد', 'error')
      } else {
        showToast('تم إضافة السداد بنجاح', 'success')
        setFinancePaymentForm({ amount: '', payment_date: new Date().toISOString().slice(0, 10), payment_method: 'cash', notes: '' })
        openFinanceRequestDetails(selectedFinanceRequest)
      }
    } catch (err) {
      showToast(err?.message || 'فشل في إضافة السداد', 'error')
    } finally {
      setTreasurySubmitLoading(false)
    }
  }

  const handleAddFinanceExpense = async (e) => {
    e.preventDefault()
    if (!selectedFinanceRequest) return
    const amount = Number(financeExpenseForm.amount || 0)
    if (!(amount > 0)) {
      showToast('أدخل مبلغاً صحيحاً', 'error')
      return
    }
    if (!(financeExpenseForm.expense_item || '').trim()) {
      showToast('أدخل البند', 'error')
      return
    }
    setTreasurySubmitLoading(true)
    try {
      const pm = financeExpenseForm.payment_method || 'cash'
      const pendRes = await dataApi.createPendingTreasuryRequest({
        id: generateUUID(),
        type: 'withdrawal',
        amount,
        category: `مصروف من طلب عميل - ${financeExpenseForm.expense_item.trim()}`,
        payment_method: pm,
        notes: `طلب: ${selectedFinanceDetails?.customer_name || selectedFinanceRequest.customer_name || ''} | ${financeExpenseForm.notes?.trim() || ''}`.trim(),
        from_page: 'pharmacy_licenses',
        linked_module_key: selectedFinanceRequest.module_key,
        linked_request_id: selectedFinanceRequest.request_id,
        expense_item: financeExpenseForm.expense_item.trim(),
        expense_date: financeExpenseForm.expense_date || new Date().toISOString().slice(0, 10),
        expense_notes: financeExpenseForm.notes?.trim() || '',
      })
      if (pendRes?.success === false) {
        showToast(pendRes.error || 'فشل في إرسال طلب المصروف', 'error')
      } else {
        showToast('تم إرسال طلب المصروف - انتظر موافقة المحاسب (الفلوستتبقى في حساب العميل حتى الموافقة)', 'success')
        setFinanceExpenseForm({ amount: '', expense_item: '', expense_date: new Date().toISOString().slice(0, 10), payment_method: 'cash', notes: '' })
        openFinanceRequestDetails(selectedFinanceRequest)
      }
    } catch (err) {
      showToast(err?.message || 'فشل في إرسال طلب المصروف', 'error')
    } finally {
      setTreasurySubmitLoading(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    const load = async (showLoading = false) => {
      if (showLoading) setFollowUpFetching(true)
      try {
        const [pharmacyList, legalList] = await Promise.all([
          dataApi.getPharmacyLicenses('', branchFilter),
          dataApi.getLegalConsultations('', branchFilter),
        ])
        const pharmacy = (pharmacyList || []).map((r) => ({ ...r, _followUpSource: 'pharmacy_license' }))
        const legal = (legalList || []).map((r) => ({
          ...r,
          _followUpSource: 'legal_consultation',
          id: r.id,
          client_name: r.client_data?.client_name || '',
          license_type: 'استشارات قانونية',
        }))
        const combined = [...pharmacy, ...legal].sort((a, b) => String(b.updated_at || b.created_at || '').localeCompare(String(a.updated_at || a.created_at || '')))
        if (!cancelled) setFollowUpRecords(combined)
      } catch {
        if (!cancelled) setFollowUpRecords([])
      } finally {
        if (!cancelled && showLoading) setFollowUpFetching(false)
      }
    }
    if (activeTab === 'حسابات عملاء التراخيص') {
      load(true)
      loadFinanceRequestsList()
      ;(async () => {
        try {
          const rej = await dataApi.getTreasuryRejections('pharmacy_licenses', branchFilter)
          const visible = dataApi.filterUndismissedTreasuryRejections(rej.items || [])
          if (!cancelled) setTreasuryRejections(visible)
        } catch {
          if (!cancelled) setTreasuryRejections([])
        }
      })()
    } else {
      setTreasuryRejections([])
    }
    return () => { cancelled = true }
  }, [activeTab, branchFilter])

  const handleAddNewType = async () => {
    const name = newTypeName.trim()
    if (!name) return
    if (licenseTypes.includes(name)) {
      showToast('هذا النوع موجود بالفعل', 'error')
      return
    }
    const result = await dataApi.addPharmacyLicenseType(name)
    if (result?.success) {
      await loadLicenseTypes()
      setFormData((prev) => ({ ...prev, license_type: name }))
      setNewTypeName('')
      showToast('تم إضافة النوع بنجاح', 'success')
    } else {
      showToast(result?.error || 'فشل في إضافة النوع', 'error')
    }
  }

  const handleRegister = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      const author = getNoteAuthorFromWindow()
      const locFinal = mergeDraftIntoStoredNotes(locationData, 'location_notes', 'notes_log', locationNotesDraft, { by: author })
      const data = {
        id: generateUUID(),
        establishment_id: selectedEstablishment?.id || null,
        license_type: formData.license_type || null,
        client_name: formData.client_name || null,
        client_address: formData.client_address || null,
        client_national_id: formData.client_national_id || null,
        client_mobile: formData.client_mobile || null,
        client_email: formData.client_email || null,
        client_job: formData.client_job || null,
        client_role: formData.client_role || null,
        service_value: toMoneyNumber(formData.service_value),
        service_expenses: Math.max(0, toMoneyNumber(formData.service_expenses)),
        net_amount: calcNetAmount(formData.service_value, formData.service_expenses),
        amount_paid: parseFloat(formData.amount_paid) || 0,
        proposed_end_date: formData.proposed_end_date || null,
        location_data: JSON.stringify(locFinal),
      }
      // حفظ عميل جديد في قوائم العملاء إن لم يكن موجوداً
      await ensureCustomerExists({
        name: data.client_name,
        phone: data.client_mobile,
        address: data.client_address,
        nationalId: data.client_national_id,
        email: data.client_email,
        professionalLicense: formData.professional_license,
        generalSyndicateRegistration: formData.general_syndicate_registration,
        branchSyndicateRegistration: formData.branch_syndicate_registration,
        graduationYear: formData.graduation_year,
        neighborhood: locFinal.pharmacy_neighborhood,
        branchFilter,
      })
      // حفظ بيانات صاحب الرخصة كعميل في حال كان مختلفاً عن بيانات العميل الأساسية
      const licenseOwnerName = locFinal.owner_name || locFinal.pharmacy_owner || ''
      if ((licenseOwnerName || '').trim()) {
        await ensureCustomerExists({
          name: licenseOwnerName,
          phone: locFinal.owner_mobile,
          address: locFinal.owner_address || locFinal.pharmacy_address || locFinal.shop_address || data.client_address,
          nationalId: locFinal.owner_national_id,
          email: locFinal.owner_email,
          professionalLicense: locFinal.professional_license,
          generalSyndicateRegistration: locFinal.general_registration_number,
          branchSyndicateRegistration: locFinal.sub_registration_number,
          graduationYear: locFinal.graduation_year,
          branchFilter,
        })
      }
      // حفظ منشأة جديدة في قوائم المنشآت إن لم تكن موجودة، مع أكبر قدر ممكن من البيانات المشتركة
      await ensureEstablishmentExists({
        name: locFinal.establishment_name,
        licenseType: formData.license_type,
        locationData: locFinal,
        branchFilter,
      })
      const result = await dataApi.createPharmacyLicense(data)
      if (result?.success) {
        const finUp = await dataApi.syncFinancePharmacyLegalAwaitingTreasury({
          moduleKey: 'pharmacy_license',
          requestId: data.id,
          title: data.license_type || 'ترخيص',
          syncPayload: dataApi.pharmacyLicenseFinanceSyncPayload(data),
          treasuryFromPage: 'pharmacy_licenses',
          treasuryCategory: 'سداد عميل — ترخيص صيدلية',
        })
        if (finUp?.syncRes?.success === false) showToast(finUp.syncRes.error || 'تم الحفظ لكن فشل تسجيل الماليات', 'error')
        else if (finUp?.pendRes?.success === false && (finUp?.delta || 0) > 0) showToast(finUp.pendRes.error || 'تم الحفظ لكن فشل إرسال المبلغ لاعتماد الماليات', 'warning')
        else showToast('تم التسجيل بنجاح', 'success')
        setFormData(initialFormData)
        setLocationNotesDraft('')
        setLocationData(initialLocationData)
        setSelectedEstablishment(null)
        setSelectedLicense(null)
        fetchSavedRecords(recordsSearch)
      } else {
        showToast(result?.error || 'فشل في التسجيل', 'error')
      }
    } catch (err) {
      showToast('فشل في التسجيل', 'error')
    } finally {
      setLoading(false)
    }
  }

  const buildTransferLocationPayloadForSave = () => {
    const author = getNoteAuthorFromWindow()
    const isWarehouseTransfer = transferKind === 'مخزن'
    if (isWarehouseTransfer) {
      let tw = mergeDraftIntoStoredNotes(transferWarehouseData, 'notes', 'notes_log', transferWarehouseNotesDraft, { by: author })
      tw = mergeDraftIntoStoredNotes(tw, 'location_notes', 'location_notes_log', transferWarehouseLocationNotesDraft, { by: author })
      return { locationPayload: { transfer_kind: 'مخزن', ...tw }, mergedWarehouse: tw, mergedPharmacy: null }
    }
    const td = mergeDraftIntoStoredNotes(transferData, 'notes', 'notes_log', transferNotesDraft, { by: author })
    return { locationPayload: { ...td, transfer_kind: 'صيدلية' }, mergedPharmacy: td, mergedWarehouse: null }
  }

  const handleTransferRegister = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      const isWarehouseTransfer = transferKind === 'مخزن'
      const { locationPayload, mergedPharmacy, mergedWarehouse } = buildTransferLocationPayloadForSave()
      const payload = isWarehouseTransfer ? mergedWarehouse : mergedPharmacy
      const data = {
        id: generateUUID(),
        establishment_id: selectedEstablishment?.id || null,
        license_type: 'نقل ملكية',
        client_name: payload.client_name || null,
        client_address: payload.client_address || null,
        client_national_id: (payload.national_id ?? payload.client_national_id) || null,
        client_mobile: (payload.client_phone ?? payload.client_mobile) || null,
        client_email: payload.client_email || null,
        client_job: payload.client_job || null,
        client_role: payload.client_role || null,
        service_value: toMoneyNumber(payload.service_price ?? payload.service_value),
        service_expenses: Math.max(0, toMoneyNumber(payload.service_expenses)),
        net_amount: calcNetAmount(payload.service_price ?? payload.service_value, payload.service_expenses),
        amount_paid: parseFloat(payload.amount_paid) || 0,
        proposed_end_date: payload.proposed_end_date || null,
        location_data: JSON.stringify(locationPayload),
      }
      // --- تسجيل العملاء والمنشآت تلقائياً (نقل الملكية) ---
      // العميل الأساسي
      await ensureCustomerExists({
        name: data.client_name,
        phone: data.client_mobile,
        address: data.client_address,
        nationalId: data.client_national_id,
        email: data.client_email,
        branchFilter,
      })

      if (!isWarehouseTransfer) {
        // بيانات البائع
        if ((payload.seller_name || '').trim()) {
          await ensureCustomerExists({
            name: payload.seller_name,
            phone: payload.seller_mobile,
            address: payload.seller_address,
            nationalId: payload.seller_national_id,
            email: payload.seller_email,
            generalSyndicateRegistration: payload.seller_general_reg,
            branchSyndicateRegistration: payload.seller_sub_reg,
            graduationYear: payload.seller_graduation,
            branchFilter,
          })
        }
        // بيانات المشتري
        if ((payload.buyer_name || '').trim()) {
          await ensureCustomerExists({
            name: payload.buyer_name,
            phone: payload.buyer_mobile,
            address: payload.buyer_address,
            nationalId: payload.buyer_national_id,
            email: payload.buyer_email,
            generalSyndicateRegistration: payload.buyer_general_reg,
            branchSyndicateRegistration: payload.buyer_sub_reg,
            graduationYear: payload.buyer_graduation,
            branchFilter,
          })
        }
        // بيانات المنشأة (صيدلية) — تُسجّل كصيدلية تلقائياً في قوائم المنشآت
        await ensureEstablishmentExists({
          name: payload.establishment_name,
          licenseType: 'صيدلية عامة',
          locationData: payload,
          branchFilter,
        })
      } else {
        // نقل ملكية مخزن: بيانات المشتري (ونفس ربط القيد العام/الفرعي)
        if ((payload.buyer_name || '').trim()) {
          await ensureCustomerExists({
            name: payload.buyer_name,
            phone: payload.buyer_mobile,
            address: payload.buyer_address,
            nationalId: payload.buyer_national_id,
            email: payload.buyer_email,
            generalSyndicateRegistration: payload.buyer_general_reg,
            branchSyndicateRegistration: payload.buyer_sub_reg,
            graduationYear: payload.buyer_graduation,
            branchFilter,
          })
        }
        // بيانات المخزن/المحل — تُسجّل كمخزن تلقائياً في قوائم المنشآت
        await ensureEstablishmentExists({
          name: payload.warehouse_name,
          licenseType: 'مخازن',
          locationData: payload,
          branchFilter,
        })
      }

      const result = await dataApi.createPharmacyLicense(data)
      if (result?.success) {
        const transferTitle = isWarehouseTransfer ? 'نقل الملكية - مخزن' : 'نقل الملكية - صيدلية'
        const finUp = await dataApi.syncFinancePharmacyLegalAwaitingTreasury({
          moduleKey: 'pharmacy_license',
          requestId: data.id,
          title: transferTitle,
          syncPayload: dataApi.pharmacyLicenseFinanceSyncPayload(data),
          treasuryFromPage: 'pharmacy_licenses',
          treasuryCategory: 'سداد عميل — نقل ملكية',
        })
        if (finUp?.syncRes?.success === false) showToast(finUp.syncRes.error || 'تم الحفظ لكن فشل تسجيل الماليات', 'error')
        else if (finUp?.pendRes?.success === false && (finUp?.delta || 0) > 0) showToast(finUp.pendRes.error || 'تم الحفظ لكن فشل إرسال المبلغ لاعتماد الماليات', 'warning')
        else showToast('تم التسجيل بنجاح', 'success')
        if (isWarehouseTransfer) {
          setTransferWarehouseNotesDraft('')
          setTransferWarehouseLocationNotesDraft('')
        } else {
          setTransferNotesDraft('')
        }
        setTransferData(initialTransferData)
        setTransferWarehouseData(initialTransferWarehouseData)
        setTransferKind(null)
        setSelectedEstablishment(null)
        setSelectedLicense(null)
        fetchSavedRecords(recordsSearch)
      } else {
        showToast(result?.error || 'فشل في التسجيل', 'error')
      }
    } catch (err) {
      showToast('فشل في التسجيل', 'error')
    } finally {
      setLoading(false)
    }
  }

  const buildTransferUpdateBody = (locationPayload) => ({
    establishment_id: selectedEstablishment?.id || selectedLicense?.establishment_id || null,
    license_type: 'نقل ملكية',
    client_name: formData.client_name || null,
    client_address: formData.client_address || null,
    client_national_id: formData.client_national_id || null,
    client_mobile: formData.client_mobile || null,
    client_email: formData.client_email || null,
    client_job: formData.client_job || null,
    client_role: formData.client_role || null,
    service_value: toMoneyNumber(formData.service_value),
    service_expenses: Math.max(0, toMoneyNumber(formData.service_expenses)),
    net_amount: calcNetAmount(formData.service_value, formData.service_expenses),
    amount_paid: parseFloat(formData.amount_paid) || 0,
    proposed_end_date: formData.proposed_end_date || null,
    location_data: JSON.stringify(locationPayload),
  })

  const handleTransferUpdate = async (e) => {
    e.preventDefault()
    if (!selectedLicense?.id || selectedLicense.license_type !== 'نقل ملكية') return
    setLoading(true)
    try {
      const isWarehouseTransfer = transferKind === 'مخزن'
      const { locationPayload, mergedPharmacy, mergedWarehouse } = buildTransferLocationPayloadForSave()
      const data = buildTransferUpdateBody(locationPayload)
      const result = await dataApi.updatePharmacyLicense(selectedLicense.id, data)
      if (result?.success) {
        if (isWarehouseTransfer) {
          setTransferWarehouseNotesDraft('')
          setTransferWarehouseLocationNotesDraft('')
          setTransferWarehouseData(mergedWarehouse)
        } else {
          setTransferNotesDraft('')
          setTransferData(mergedPharmacy)
        }
        const finUp = await dataApi.syncFinancePharmacyLegalAwaitingTreasury({
          moduleKey: 'pharmacy_license',
          requestId: selectedLicense.id,
          title: isWarehouseTransfer ? 'نقل الملكية - مخزن' : 'نقل الملكية - صيدلية',
          syncPayload: dataApi.pharmacyLicenseFinanceSyncPayload(data),
          treasuryFromPage: 'pharmacy_licenses',
          treasuryCategory: 'سداد عميل — نقل ملكية',
        })
        if (finUp?.syncRes?.success === false) showToast(finUp.syncRes.error || 'تم الحفظ لكن فشل تسجيل الماليات', 'error')
        else if (finUp?.pendRes?.success === false && (finUp?.delta || 0) > 0) showToast(finUp.pendRes.error || 'تم الحفظ لكن فشل إرسال المبلغ لاعتماد الماليات', 'warning')
        else showToast('تم تحديث البيانات بنجاح', 'success')
        fetchSavedRecords(recordsSearch)
        refreshFollowUpRecords()
      } else {
        showToast(result?.error || 'فشل في التحديث', 'error')
      }
    } catch (err) {
      showToast('فشل في التحديث', 'error')
    } finally {
      setLoading(false)
    }
  }

  const handleTransferPharmacyNoteRemove = async (id) => {
    const next = removeNoteFromObject(transferData, 'notes', 'notes_log', id)
    setTransferData(next)
    if (!selectedLicense?.id || selectedLicense.license_type !== 'نقل ملكية' || transferKind !== 'صيدلية') return
    setLoading(true)
    try {
      const locationPayload = { ...next, transfer_kind: 'صيدلية' }
      const result = await dataApi.updatePharmacyLicense(selectedLicense.id, buildTransferUpdateBody(locationPayload))
      if (result?.success) {
        showToast('تم حذف الملاحظة', 'success')
        fetchSavedRecords(recordsSearch)
        refreshFollowUpRecords()
      } else {
        showToast(result?.error || 'فشل حفظ حذف الملاحظة', 'error')
      }
    } catch {
      showToast('فشل حفظ حذف الملاحظة', 'error')
    } finally {
      setLoading(false)
    }
  }

  const handleTransferWarehouseNoteRemove = async (id) => {
    const next = removeNoteFromObject(transferWarehouseData, 'notes', 'notes_log', id)
    setTransferWarehouseData(next)
    if (!selectedLicense?.id || selectedLicense.license_type !== 'نقل ملكية' || transferKind !== 'مخزن') return
    setLoading(true)
    try {
      const locationPayload = { transfer_kind: 'مخزن', ...next }
      const result = await dataApi.updatePharmacyLicense(selectedLicense.id, buildTransferUpdateBody(locationPayload))
      if (result?.success) {
        showToast('تم حذف الملاحظة', 'success')
        fetchSavedRecords(recordsSearch)
        refreshFollowUpRecords()
      } else {
        showToast(result?.error || 'فشل حفظ حذف الملاحظة', 'error')
      }
    } catch {
      showToast('فشل حفظ حذف الملاحظة', 'error')
    } finally {
      setLoading(false)
    }
  }

  const handleTransferWarehouseLocationNoteRemove = async (id) => {
    const next = removeNoteFromObject(transferWarehouseData, 'location_notes', 'location_notes_log', id)
    setTransferWarehouseData(next)
    if (!selectedLicense?.id || selectedLicense.license_type !== 'نقل ملكية' || transferKind !== 'مخزن') return
    setLoading(true)
    try {
      const locationPayload = { transfer_kind: 'مخزن', ...next }
      const result = await dataApi.updatePharmacyLicense(selectedLicense.id, buildTransferUpdateBody(locationPayload))
      if (result?.success) {
        showToast('تم حذف الملاحظة', 'success')
        fetchSavedRecords(recordsSearch)
        refreshFollowUpRecords()
      } else {
        showToast(result?.error || 'فشل حفظ حذف الملاحظة', 'error')
      }
    } catch {
      showToast('فشل حفظ حذف الملاحظة', 'error')
    } finally {
      setLoading(false)
    }
  }

  const buildRenewalWarehouseMerged = () => {
    const author = getNoteAuthorFromWindow()
    let rw = mergeDraftIntoStoredNotes(renewalWarehouseData, 'notes', 'notes_log', renewalNotesDraft, { by: author })
    rw = mergeDraftIntoStoredNotes(rw, 'location_notes', 'location_notes_log', renewalLocationNotesDraft, { by: author })
    return rw
  }

  const buildRenewalWarehouseUpdateBody = (rw) => ({
    establishment_id: selectedEstablishment?.id || selectedLicense?.establishment_id || null,
    license_type: 'تجديد مدة سريان مخزن',
    client_name: rw.client_name || null,
    client_address: rw.client_address || null,
    client_national_id: rw.client_national_id || null,
    client_mobile: rw.client_mobile || null,
    client_email: rw.client_email || null,
    client_job: rw.client_job || null,
    client_role: rw.client_role || null,
    service_value: toMoneyNumber(rw.service_value),
    service_expenses: Math.max(0, toMoneyNumber(rw.service_expenses)),
    net_amount: calcNetAmount(rw.service_value, rw.service_expenses),
    amount_paid: parseFloat(rw.amount_paid) || 0,
    proposed_end_date: rw.proposed_end_date || null,
    location_data: JSON.stringify(rw),
  })

  const handleRenewalWarehouseRegister = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      const rw = buildRenewalWarehouseMerged()
      const data = {
        id: generateUUID(),
        establishment_id: null,
        license_type: 'تجديد مدة سريان مخزن',
        client_name: rw.client_name || null,
        client_address: rw.client_address || null,
        client_national_id: rw.client_national_id || null,
        client_mobile: rw.client_mobile || null,
        client_email: rw.client_email || null,
        client_job: rw.client_job || null,
        client_role: rw.client_role || null,
        service_value: toMoneyNumber(rw.service_value),
        service_expenses: Math.max(0, toMoneyNumber(rw.service_expenses)),
        net_amount: calcNetAmount(rw.service_value, rw.service_expenses),
        amount_paid: parseFloat(rw.amount_paid) || 0,
        proposed_end_date: rw.proposed_end_date || null,
        location_data: JSON.stringify(rw),
      }
      // --- تسجيل العملاء والمنشآت تلقائياً (تجديد مدة سريان مخزن) ---
      await ensureCustomerExists({
        name: data.client_name,
        phone: data.client_mobile,
        address: data.client_address,
        nationalId: data.client_national_id,
        email: data.client_email,
        branchFilter,
      })
      if ((rw.owner_name || '').trim()) {
        await ensureCustomerExists({
          name: rw.owner_name,
          phone: rw.owner_mobile,
          address: rw.owner_address || rw.shop_address || data.client_address,
          nationalId: rw.owner_national_id,
          email: rw.owner_email,
          branchFilter,
        })
      }
      await ensureEstablishmentExists({
        name: rw.warehouse_name,
        licenseType: 'مخازن',
        locationData: rw,
        branchFilter,
      })
      const result = await dataApi.createPharmacyLicense(data)
      if (result?.success) {
        const finUp = await dataApi.syncFinancePharmacyLegalAwaitingTreasury({
          moduleKey: 'pharmacy_license',
          requestId: data.id,
          title: 'تجديد مدة سريان مخزن',
          syncPayload: dataApi.pharmacyLicenseFinanceSyncPayload(data),
          treasuryFromPage: 'pharmacy_licenses',
          treasuryCategory: 'سداد عميل — تجديد مخزن',
        })
        if (finUp?.syncRes?.success === false) showToast(finUp.syncRes.error || 'تم الحفظ لكن فشل تسجيل الماليات', 'error')
        else if (finUp?.pendRes?.success === false && (finUp?.delta || 0) > 0) showToast(finUp.pendRes.error || 'تم الحفظ لكن فشل إرسال المبلغ لاعتماد الماليات', 'warning')
        else showToast('تم التسجيل بنجاح', 'success')
        setRenewalNotesDraft('')
        setRenewalLocationNotesDraft('')
        setRenewalWarehouseData(initialRenewalWarehouseData)
        setSelectedRecord(null)
        fetchSavedRecords(recordsSearch, 'تجديد مدة سريان مخزن')
      } else {
        showToast(result?.error || 'فشل في التسجيل', 'error')
      }
    } catch (err) {
      showToast('فشل في التسجيل', 'error')
    } finally {
      setLoading(false)
    }
  }

  const handleRenewalWarehouseUpdate = async (e) => {
    e.preventDefault()
    if (!selectedLicense?.id || selectedLicense.license_type !== 'تجديد مدة سريان مخزن') return
    setLoading(true)
    try {
      const rw = buildRenewalWarehouseMerged()
      const data = buildRenewalWarehouseUpdateBody(rw)
      const result = await dataApi.updatePharmacyLicense(selectedLicense.id, data)
      if (result?.success) {
        setRenewalNotesDraft('')
        setRenewalLocationNotesDraft('')
        setRenewalWarehouseData(rw)
        const finUp = await dataApi.syncFinancePharmacyLegalAwaitingTreasury({
          moduleKey: 'pharmacy_license',
          requestId: selectedLicense.id,
          title: 'تجديد مدة سريان مخزن',
          syncPayload: dataApi.pharmacyLicenseFinanceSyncPayload(data),
          treasuryFromPage: 'pharmacy_licenses',
          treasuryCategory: 'سداد عميل — تجديد مخزن',
        })
        if (finUp?.syncRes?.success === false) showToast(finUp.syncRes.error || 'تم الحفظ لكن فشل تسجيل الماليات', 'error')
        else if (finUp?.pendRes?.success === false && (finUp?.delta || 0) > 0) showToast(finUp.pendRes.error || 'تم الحفظ لكن فشل إرسال المبلغ لاعتماد الماليات', 'warning')
        else showToast('تم تحديث البيانات بنجاح', 'success')
        fetchSavedRecords(recordsSearch)
        refreshFollowUpRecords()
      } else {
        showToast(result?.error || 'فشل في التحديث', 'error')
      }
    } catch (err) {
      showToast('فشل في التحديث', 'error')
    } finally {
      setLoading(false)
    }
  }

  const handleRenewalWarehouseNoteRemove = async (id) => {
    const next = removeNoteFromObject(renewalWarehouseData, 'notes', 'notes_log', id)
    setRenewalWarehouseData(next)
    if (!selectedLicense?.id || selectedLicense.license_type !== 'تجديد مدة سريان مخزن') return
    setLoading(true)
    try {
      const result = await dataApi.updatePharmacyLicense(selectedLicense.id, buildRenewalWarehouseUpdateBody(next))
      if (result?.success) {
        showToast('تم حذف الملاحظة', 'success')
        fetchSavedRecords(recordsSearch)
        refreshFollowUpRecords()
      } else {
        showToast(result?.error || 'فشل حفظ حذف الملاحظة', 'error')
      }
    } catch {
      showToast('فشل حفظ حذف الملاحظة', 'error')
    } finally {
      setLoading(false)
    }
  }

  const handleRenewalWarehouseLocationNoteRemove = async (id) => {
    const next = removeNoteFromObject(renewalWarehouseData, 'location_notes', 'location_notes_log', id)
    setRenewalWarehouseData(next)
    if (!selectedLicense?.id || selectedLicense.license_type !== 'تجديد مدة سريان مخزن') return
    setLoading(true)
    try {
      const result = await dataApi.updatePharmacyLicense(selectedLicense.id, buildRenewalWarehouseUpdateBody(next))
      if (result?.success) {
        showToast('تم حذف الملاحظة', 'success')
        fetchSavedRecords(recordsSearch)
        refreshFollowUpRecords()
      } else {
        showToast(result?.error || 'فشل حفظ حذف الملاحظة', 'error')
      }
    } catch {
      showToast('فشل حفظ حذف الملاحظة', 'error')
    } finally {
      setLoading(false)
    }
  }

  const handleUpdate = async (e) => {
    e.preventDefault()
    if (!selectedLicense) return
    setLoading(true)
    try {
      const author = getNoteAuthorFromWindow()
      const locFinal = mergeDraftIntoStoredNotes(locationData, 'location_notes', 'notes_log', locationNotesDraft, { by: author })
      const data = {
        establishment_id: selectedEstablishment?.id || null,
        license_type: formData.license_type || null,
        client_name: formData.client_name || null,
        client_address: formData.client_address || null,
        client_national_id: formData.client_national_id || null,
        client_mobile: formData.client_mobile || null,
        client_email: formData.client_email || null,
        client_job: formData.client_job || null,
        client_role: formData.client_role || null,
        service_value: toMoneyNumber(formData.service_value),
        service_expenses: Math.max(0, toMoneyNumber(formData.service_expenses)),
        net_amount: calcNetAmount(formData.service_value, formData.service_expenses),
        amount_paid: parseFloat(formData.amount_paid) || 0,
        proposed_end_date: formData.proposed_end_date || null,
        location_data: JSON.stringify(locFinal),
      }
      const result = await dataApi.updatePharmacyLicense(selectedLicense.id, data)
      if (result?.success) {
        setLocationNotesDraft('')
        setLocationData(locFinal)
        const finUp = await dataApi.syncFinancePharmacyLegalAwaitingTreasury({
          moduleKey: 'pharmacy_license',
          requestId: selectedLicense.id,
          title: data.license_type || selectedLicense.license_type || 'تحديث ترخيص',
          syncPayload: dataApi.pharmacyLicenseFinanceSyncPayload(data),
          treasuryFromPage: 'pharmacy_licenses',
          treasuryCategory: 'سداد عميل — ترخيص صيدلية',
        })
        if (finUp?.syncRes?.success === false) showToast(finUp.syncRes.error || 'تم الحفظ لكن فشل تسجيل الماليات', 'error')
        else if (finUp?.pendRes?.success === false && (finUp?.delta || 0) > 0) showToast(finUp.pendRes.error || 'تم الحفظ لكن فشل إرسال المبلغ لاعتماد الماليات', 'warning')
        else showToast('تم تحديث البيانات بنجاح', 'success')
        fetchSavedRecords(recordsSearch)
        refreshFollowUpRecords()
      } else {
        showToast(result?.error || 'فشل في التحديث', 'error')
      }
    } catch (err) {
      showToast('فشل في التحديث', 'error')
    } finally {
      setLoading(false)
    }
  }

  const persistLocationDataUpdate = async (locFinal) => {
    if (!selectedLicense?.id) return { success: false }
    const data = {
      establishment_id: selectedEstablishment?.id || null,
      license_type: formData.license_type || null,
      client_name: formData.client_name || null,
      client_address: formData.client_address || null,
      client_national_id: formData.client_national_id || null,
      client_mobile: formData.client_mobile || null,
      client_email: formData.client_email || null,
      client_job: formData.client_job || null,
      client_role: formData.client_role || null,
      service_value: toMoneyNumber(formData.service_value),
      service_expenses: Math.max(0, toMoneyNumber(formData.service_expenses)),
      net_amount: calcNetAmount(formData.service_value, formData.service_expenses),
      amount_paid: parseFloat(formData.amount_paid) || 0,
      proposed_end_date: formData.proposed_end_date || null,
      location_data: JSON.stringify(locFinal),
    }
    return dataApi.updatePharmacyLicense(selectedLicense.id, data)
  }

  const handleLocationNoteRemove = async (id) => {
    const next = removeNoteFromObject(locationData, 'location_notes', 'notes_log', id)
    setLocationData(next)
    if (!selectedLicense?.id) return
    setLoading(true)
    try {
      const result = await persistLocationDataUpdate(next)
      if (result?.success) {
        showToast('تم حذف الملاحظة', 'success')
        fetchSavedRecords(recordsSearch)
        refreshFollowUpRecords()
      } else {
        showToast(result?.error || 'فشل حفظ حذف الملاحظة', 'error')
      }
    } catch {
      showToast('فشل حفظ حذف الملاحظة', 'error')
    } finally {
      setLoading(false)
    }
  }

  const handleAreasRegister = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      const author = getNoteAuthorFromWindow()
      const areasFinal = mergeDraftIntoStoredNotes(areasData, 'notes', 'notes_log', areasNotesDraft, { by: author })
      const data = {
        id: generateUUID(),
        establishment_id: null,
        license_type: areasMode === 'delete'
          ? 'تعديل رسم هندسي - حذف'
          : areasMode === 'internal'
            ? 'تعديل رسم هندسي - تعديل داخلي'
            : 'تعديل رسم هندسي - إضافة',
        client_name: areasFinal.client_name || null,
        client_address: areasFinal.client_address || null,
        client_national_id: areasFinal.national_id || null,
        client_mobile: areasFinal.client_phone || null,
        client_email: areasFinal.client_email || null,
        client_job: areasFinal.client_job || null,
        client_role: areasFinal.client_role || null,
        service_value: toMoneyNumber(areasFinal.service_price),
        service_expenses: Math.max(0, toMoneyNumber(areasFinal.service_expenses)),
        net_amount: calcNetAmount(areasFinal.service_price, areasFinal.service_expenses),
        amount_paid: parseFloat(areasFinal.amount_paid) || 0,
        proposed_end_date: areasFinal.proposed_end_date || null,
        location_data: JSON.stringify(areasFinal),
      }
      // --- تسجيل العملاء والمنشآت تلقائياً (تعديل رسم هندسي) ---
      await ensureCustomerExists({
        name: data.client_name,
        phone: data.client_mobile,
        address: data.client_address,
        nationalId: data.client_national_id,
        email: data.client_email,
        branchFilter,
      })
      if ((areasFinal.owner_name || '').trim()) {
        await ensureCustomerExists({
          name: areasFinal.owner_name,
          phone: '',
          address: areasFinal.establishment_address || data.client_address,
          nationalId: '',
          email: '',
          branchFilter,
        })
      }
      await ensureEstablishmentExists({
        name: areasFinal.establishment_name,
        licenseType: 'صيدلية عامة',
        locationData: areasFinal,
        branchFilter,
      })
      const result = await dataApi.createPharmacyLicense(data)
      if (result?.success) {
        const syncPayload = dataApi.pharmacyLicenseFinanceSyncPayload(data, {
          daily_withholding: areasFinal.daily_withholding,
          daily_withholding_reason: areasFinal.daily_withholding_reason,
        })
        const finUp = await dataApi.syncFinancePharmacyLegalAwaitingTreasury({
          moduleKey: 'pharmacy_license',
          requestId: data.id,
          title: data.license_type,
          syncPayload,
          treasuryFromPage: 'pharmacy_licenses',
          treasuryCategory: 'سداد عميل — تعديل رسم هندسي',
        })
        if (finUp?.syncRes?.success === false) showToast(finUp.syncRes.error || 'تم الحفظ لكن فشل تسجيل الماليات', 'error')
        else if (finUp?.pendRes?.success === false && (finUp?.delta || 0) > 0) showToast(finUp.pendRes.error || 'تم الحفظ لكن فشل إرسال المبلغ لاعتماد الماليات', 'warning')
        else showToast('تم التسجيل بنجاح', 'success')
        setAreasNotesDraft('')
        setAreasData(initialAreasData)
        fetchSavedRecords(recordsSearch)
      } else {
        showToast(result?.error || 'فشل في التسجيل', 'error')
      }
    } catch (err) {
      showToast('فشل في التسجيل', 'error')
    } finally {
      setLoading(false)
    }
  }

  const buildAreasLicenseUpdatePayload = (areasFinal) => ({
    establishment_id: selectedEstablishment?.id || selectedLicense?.establishment_id || null,
    license_type: selectedLicense?.license_type || null,
    client_name: areasFinal.client_name || null,
    client_address: areasFinal.client_address || null,
    client_national_id: areasFinal.national_id || null,
    client_mobile: areasFinal.client_phone || null,
    client_email: areasFinal.client_email || null,
    client_job: areasFinal.client_job || null,
    client_role: areasFinal.client_role || null,
    service_value: toMoneyNumber(areasFinal.service_price),
    service_expenses: Math.max(0, toMoneyNumber(areasFinal.service_expenses)),
    net_amount: calcNetAmount(areasFinal.service_price, areasFinal.service_expenses),
    amount_paid: parseFloat(areasFinal.amount_paid) || 0,
    proposed_end_date: areasFinal.proposed_end_date || null,
    location_data: JSON.stringify(areasFinal),
  })

  const handleAreasUpdate = async (e) => {
    e.preventDefault()
    if (!selectedLicense?.id || !isAreasLicenseType(selectedLicense.license_type)) return
    setLoading(true)
    try {
      const author = getNoteAuthorFromWindow()
      const areasFinal = mergeDraftIntoStoredNotes(areasData, 'notes', 'notes_log', areasNotesDraft, { by: author })
      const data = buildAreasLicenseUpdatePayload(areasFinal)
      const result = await dataApi.updatePharmacyLicense(selectedLicense.id, data)
      if (result?.success) {
        setAreasNotesDraft('')
        setAreasData(areasFinal)
        const syncPayload = dataApi.pharmacyLicenseFinanceSyncPayload(data, {
          daily_withholding: areasFinal.daily_withholding,
          daily_withholding_reason: areasFinal.daily_withholding_reason,
        })
        const finUp = await dataApi.syncFinancePharmacyLegalAwaitingTreasury({
          moduleKey: 'pharmacy_license',
          requestId: selectedLicense.id,
          title: data.license_type || selectedLicense.license_type || 'تحديث ترخيص',
          syncPayload,
          treasuryFromPage: 'pharmacy_licenses',
          treasuryCategory: 'سداد عميل — تعديل رسم هندسي',
        })
        if (finUp?.syncRes?.success === false) showToast(finUp.syncRes.error || 'تم الحفظ لكن فشل تسجيل الماليات', 'error')
        else if (finUp?.pendRes?.success === false && (finUp?.delta || 0) > 0) showToast(finUp.pendRes.error || 'تم الحفظ لكن فشل إرسال المبلغ لاعتماد الماليات', 'warning')
        else showToast('تم تحديث البيانات بنجاح', 'success')
        fetchSavedRecords(recordsSearch)
        refreshFollowUpRecords()
      } else {
        showToast(result?.error || 'فشل في التحديث', 'error')
      }
    } catch (err) {
      showToast('فشل في التحديث', 'error')
    } finally {
      setLoading(false)
    }
  }

  const handleAreasNoteRemove = async (id) => {
    const next = removeNoteFromObject(areasData, 'notes', 'notes_log', id)
    setAreasData(next)
    if (!selectedLicense?.id || !isAreasLicenseType(selectedLicense.license_type)) return
    setLoading(true)
    try {
      const data = buildAreasLicenseUpdatePayload(next)
      const result = await dataApi.updatePharmacyLicense(selectedLicense.id, data)
      if (result?.success) {
        showToast('تم حذف الملاحظة', 'success')
        fetchSavedRecords(recordsSearch)
        refreshFollowUpRecords()
      } else {
        showToast(result?.error || 'فشل حفظ حذف الملاحظة', 'error')
      }
    } catch {
      showToast('فشل حفظ حذف الملاحظة', 'error')
    } finally {
      setLoading(false)
    }
  }

  const handleExtractReplaceRegister = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      const data = {
        id: generateUUID(),
        establishment_id: null,
        license_type: 'استخراج بدل فاقد',
        client_name: extractReplaceData.client_name || null,
        client_address: extractReplaceData.client_address || null,
        client_national_id: extractReplaceData.national_id || null,
        client_mobile: extractReplaceData.client_phone || null,
        client_email: extractReplaceData.client_email || null,
        client_job: extractReplaceData.client_job || null,
        client_role: extractReplaceData.client_role || null,
        service_value: toMoneyNumber(extractReplaceData.service_price),
        service_expenses: Math.max(0, toMoneyNumber(extractReplaceData.service_expenses)),
        net_amount: calcNetAmount(extractReplaceData.service_price, extractReplaceData.service_expenses),
        amount_paid: parseFloat(extractReplaceData.amount_paid) || 0,
        proposed_end_date: extractReplaceData.proposed_end_date || null,
        location_data: JSON.stringify(extractReplaceData),
      }
      const result = await dataApi.createPharmacyLicense(data)
      if (result?.success) {
        const finUp = await dataApi.syncFinancePharmacyLegalAwaitingTreasury({
          moduleKey: 'pharmacy_license',
          requestId: data.id,
          title: 'استخراج بدل فاقد',
          syncPayload: dataApi.pharmacyLicenseFinanceSyncPayload(data),
          treasuryFromPage: 'pharmacy_licenses',
          treasuryCategory: 'سداد عميل — بدل فاقد',
        })
        if (finUp?.syncRes?.success === false) showToast(finUp.syncRes.error || 'تم الحفظ لكن فشل تسجيل الماليات', 'error')
        else if (finUp?.pendRes?.success === false && (finUp?.delta || 0) > 0) showToast(finUp.pendRes.error || 'تم الحفظ لكن فشل إرسال المبلغ لاعتماد الماليات', 'warning')
        else showToast('تم التسجيل بنجاح', 'success')
        setExtractReplaceData(initialExtractReplaceData)
        fetchSavedRecords(recordsSearch)
      } else {
        showToast(result?.error || 'فشل في التسجيل', 'error')
      }
    } catch (err) {
      showToast('فشل في التسجيل', 'error')
    } finally {
      setLoading(false)
    }
  }

  const handleEngineeringRegister = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      const data = {
        id: generateUUID(),
        establishment_id: null,
        license_type: 'رسم هندسي',
        client_name: engineeringData.client_name || null,
        client_address: engineeringData.client_address || null,
        client_national_id: engineeringData.national_id || null,
        client_mobile: engineeringData.client_phone || null,
        client_email: engineeringData.client_email || null,
        client_job: '',
        client_role: '',
        service_value: toMoneyNumber(engineeringData.service_price),
        service_expenses: Math.max(0, toMoneyNumber(engineeringData.service_expenses)),
        net_amount: calcNetAmount(engineeringData.service_price, engineeringData.service_expenses),
        amount_paid: parseFloat(engineeringData.amount_paid) || 0,
        proposed_end_date: engineeringData.proposed_end_date || null,
        location_data: JSON.stringify(engineeringData),
      }
      const result = await dataApi.createPharmacyLicense(data)
      if (result?.success) {
        const syncPayload = dataApi.pharmacyLicenseFinanceSyncPayload(data, {
          daily_withholding: engineeringData.daily_withholding,
          daily_withholding_reason: engineeringData.daily_withholding_reason,
        })
        const finUp = await dataApi.syncFinancePharmacyLegalAwaitingTreasury({
          moduleKey: 'pharmacy_license',
          requestId: data.id,
          title: 'تعديل رسم هندسي',
          syncPayload,
          treasuryFromPage: 'pharmacy_licenses',
          treasuryCategory: 'سداد عميل — رسم هندسي',
        })
        if (finUp?.syncRes?.success === false) showToast(finUp.syncRes.error || 'تم الحفظ لكن فشل تسجيل الماليات', 'error')
        else if (finUp?.pendRes?.success === false && (finUp?.delta || 0) > 0) showToast(finUp.pendRes.error || 'تم الحفظ لكن فشل إرسال المبلغ لاعتماد الماليات', 'warning')
        else showToast('تم التسجيل بنجاح', 'success')
        setEngineeringData(initialEngineeringData)
        fetchSavedRecords(recordsSearch)
      } else {
        showToast(result?.error || 'فشل في التسجيل', 'error')
      }
    } catch (err) {
      showToast('فشل في التسجيل', 'error')
    } finally {
      setLoading(false)
    }
  }

  const handleCancelLicenseRegister = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      const data = {
        id: generateUUID(),
        establishment_id: null,
        license_type: 'إلغاء ترخيص',
        client_name: cancelLicenseData.client_name || null,
        client_address: cancelLicenseData.client_address || null,
        client_national_id: cancelLicenseData.national_id || null,
        client_mobile: cancelLicenseData.client_phone || null,
        client_email: cancelLicenseData.client_email || null,
        client_job: '',
        client_role: '',
        service_value: toMoneyNumber(cancelLicenseData.service_price),
        service_expenses: Math.max(0, toMoneyNumber(cancelLicenseData.service_expenses)),
        net_amount: calcNetAmount(cancelLicenseData.service_price, cancelLicenseData.service_expenses),
        amount_paid: parseFloat(cancelLicenseData.amount_paid) || 0,
        proposed_end_date: null,
        location_data: JSON.stringify(cancelLicenseData),
      }
      const result = await dataApi.createPharmacyLicense(data)
      if (result?.success) {
        const finUp = await dataApi.syncFinancePharmacyLegalAwaitingTreasury({
          moduleKey: 'pharmacy_license',
          requestId: data.id,
          title: 'إلغاء ترخيص',
          syncPayload: dataApi.pharmacyLicenseFinanceSyncPayload(data),
          treasuryFromPage: 'pharmacy_licenses',
          treasuryCategory: 'سداد عميل — إلغاء ترخيص',
        })
        if (finUp?.syncRes?.success === false) showToast(finUp.syncRes.error || 'تم الحفظ لكن فشل تسجيل الماليات', 'error')
        else if (finUp?.pendRes?.success === false && (finUp?.delta || 0) > 0) showToast(finUp.pendRes.error || 'تم الحفظ لكن فشل إرسال المبلغ لاعتماد الماليات', 'warning')
        else showToast('تم التسجيل بنجاح', 'success')
        setCancelLicenseData(initialCancelLicenseData)
        fetchSavedRecords(recordsSearch)
      } else {
        showToast(result?.error || 'فشل في التسجيل', 'error')
      }
    } catch (err) {
      showToast('فشل في التسجيل', 'error')
    } finally {
      setLoading(false)
    }
  }

  const handleChange = (e) => {
    const { name, value } = e.target
    setFormData((prev) => ({ ...prev, [name]: value }))
  }

  const handleNewLicense = () => {
    setSelectedEstablishment(null)
    setSelectedLicense(null)
    setFormData({ ...initialFormData, proposed_end_date: getDefaultProposedDate() })
    setLocationData(initialLocationData)
    setActiveTab('التراخيص')
  }

  const handleLocationChange = (e) => {
    const { name, value, type, checked } = e.target
    setLocationData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }))
  }

  const applyCustomerToLocationOwner = (c) => ({
    owner_name: c.client_name || '',
    owner_mobile: c.phone || '',
    owner_address: c.address || '',
    owner_national_id: c.national_id || '',
    owner_email: c.email || '',
    general_registration_number: c.general_syndicate_registration || '',
    sub_registration_number: c.branch_syndicate_registration || '',
    professional_license: c.professional_license || '',
    graduation_year: c.graduation_year || '',
  })

  const getOrderedFulfillmentItems = (sectionKey, items) => {
    const list = Array.isArray(items) ? items : []
    const order = Array.isArray(fulfillmentOrderMap?.[sectionKey]) ? fulfillmentOrderMap[sectionKey] : []
    if (!order.length) return list
    const map = new Map(list.map((it) => [it.key, it]))
    const ordered = []
    order.forEach((k) => {
      const it = map.get(k)
      if (it) {
        ordered.push(it)
        map.delete(k)
      }
    })
    map.forEach((it) => ordered.push(it))
    return ordered
  }

  const moveFulfillmentItem = (sectionKey, items, fromIndex, toIndex) => {
    if (toIndex < 0 || toIndex >= items.length) return
    const next = [...items]
    const [moved] = next.splice(fromIndex, 1)
    next.splice(toIndex, 0, moved)
    setFulfillmentOrderMap((prev) => ({ ...(prev || {}), [sectionKey]: next.map((x) => x.key) }))
  }

  const tabs = ['التراخيص', 'حسابات عملاء التراخيص', 'نقل الملكية', 'تعديل رسم هندسي', 'تجديد مدة سريان مخزن', 'استشارات قانونية']
  const [followUpRecords, setFollowUpRecords] = useState([])
  const [followUpFetching, setFollowUpFetching] = useState(false)
  const [followUpLegalRecord, setFollowUpLegalRecord] = useState(null)
  const followUpRecordsWithAlerts = useMemo(() => {
    return (followUpRecords || []).filter((r) => {
      if (r._followUpSource === 'legal_consultation') return false
      const regular = getAlertsForRecord(r)
      const issue = getLicenseIssueAlertForRecord(r)
      return regular.length > 0 || !!issue
    })
  }, [followUpRecords])
  const followUpAlertsCount = useMemo(() => followUpRecordsWithAlerts.length, [followUpRecordsWithAlerts])
  const followUpTotalPages = useMemo(() => Math.max(1, Math.ceil((followUpRecords || []).length / PAGE_SIZE)), [followUpRecords.length])
  const paginatedFollowUpRecords = useMemo(() => {
    const p = Math.min(Math.max(1, followUpPage), followUpTotalPages)
    const start = (p - 1) * PAGE_SIZE
    return (followUpRecords || []).slice(start, start + PAGE_SIZE)
  }, [followUpRecords, followUpPage, followUpTotalPages])

  const canPrintCurrentView =
    (activeTab !== 'حسابات عملاء التراخيص' && activeTab !== 'استشارات قانونية' && !!selectedRecord) ||
    (activeTab === 'حسابات عملاء التراخيص' && !!selectedFinanceRequest)
  const handlePrintCurrentView = () => {
    triggerPrint()
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900">
      <style>{`
        @page {
          size: A4;
          margin: 12mm;
        }
        @media print {
          body {
            background: #fff !important;
          }
          .print-hide {
            display: none !important;
          }
          .print-only {
            display: block !important;
          }
          .print-main,
          .print-main * {
            color: #111827 !important;
            background: transparent !important;
            border-color: #d1d5db !important;
            box-shadow: none !important;
          }
        }
      `}</style>
      {/* Header */}
      <div className="print-hide bg-blue-900/80 border-b border-white/10 py-4 px-6">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-4">
            <LogoImg className="h-16 w-auto object-contain" alt="تساهيل" />
            <div>
              <h1 className="text-2xl font-bold text-white">تساهيل</h1>
              <p className="text-slate-400 text-sm">التراخيص والاستشارات القانونية</p>
            </div>
          </div>
          <LogoImg className="h-16 w-auto object-contain" alt="تساهيل" />
        </div>
      </div>

      <div className="print-hide max-w-7xl mx-auto px-6 py-4">
        <h2 className="text-xl font-bold text-white text-center mb-4">التراخيص والاستشارات القانونية</h2>
      </div>

      {/* Tabs */}
      <div className="print-hide max-w-7xl mx-auto px-6 py-2 border-b border-white/5">
        <div className="flex gap-2 flex-wrap">
          {tabs.map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`relative px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                activeTab === tab
                  ? 'bg-cyan-500/30 text-cyan-200 border border-cyan-500/50'
                  : 'text-slate-400 hover:text-white hover:bg-white/5'
              }`}
            >
              {tab}
              {tab === 'حسابات عملاء التراخيص' && followUpAlertsCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] flex items-center justify-center rounded-full bg-rose-500 text-white text-xs font-bold px-1">
                  {followUpAlertsCount > 99 ? '99+' : followUpAlertsCount}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      <div className="max-w-7xl mx-auto p-6">
        <MonthlyTargetProgress sectionKey="licenses_legal" />
        {canPrintCurrentView ? (
          <div className="print-hide mb-4 flex justify-end">
            <button
              type="button"
              onClick={handlePrintCurrentView}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium"
            >
              طباعة A4
            </button>
          </div>
        ) : null}
        <div className={`print-main grid grid-cols-1 gap-6 ${activeTab === 'استشارات قانونية' ? 'lg:grid-cols-1' : 'lg:grid-cols-3'}`}>
          {/* Left Panel - hidden for استشارات قانونية */}
          {activeTab !== 'استشارات قانونية' && (
          <div className="print-hide lg:col-span-1 space-y-4">
            <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-4 overflow-hidden">
              <h3 className="text-sm font-bold text-slate-300 mb-2">السجلات المحفوظة</h3>
              <div className="mb-2">
                <BranchFilter value={branchFilter} onChange={setBranchFilter} />
              </div>
              {activeTab === 'التراخيص' && (
                <div className="mb-2">
                  <label className="block text-slate-500 text-xs mb-1">نوع الترخيص (للعرض)</label>
                  <select
                    value={recordsFilterLicenseType}
                    onChange={(e) => setRecordsFilterLicenseType(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white text-sm"
                  >
                    <option value="">-- اختر النوع --</option>
                    {licenseTypes.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </div>
              )}
              <p className="text-slate-500 text-xs mb-2">
                {activeTab === 'التراخيص' ? 'ابحث بالاسم، التليفون، الرقم القومي، رقم الترخيص، اسم المنشأة، أو نوع الترخيص' : 'ابحث بالاسم، التليفون، الرقم القومي، رقم الترخيص، اسم المنشأة'}
              </p>
              <div className="flex gap-2 mb-2 min-w-0 overflow-hidden">
                <input
                  type="text"
                  value={recordsSearch}
                  onChange={(e) => setRecordsSearch(e.target.value)}
                  placeholder="بحث بالاسم، التليفون، الرقم القومي، رقم الترخيص، المنشأة..."
                  className="flex-1 min-w-0 w-0 px-3 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500 text-sm focus:outline-none focus:border-cyan-500"
                />
                <button type="button" onClick={handleRecordsSearch} className="px-3 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm shrink-0">
                  بحث
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (activeTab === 'نقل الملكية') fetchSavedRecords('', 'نقل ملكية')
                    else if (activeTab === 'تعديل رسم هندسي') fetchSavedRecords('', null, 'تعديل رسم هندسي')
                    else if (activeTab === 'تجديد مدة سريان مخزن') fetchSavedRecords('', 'تجديد مدة سريان مخزن')
                    else if (activeTab === 'التراخيص') fetchSavedRecords('', recordsFilterLicenseType || undefined, undefined, !recordsFilterLicenseType)
                    else fetchSavedRecords('', recordsFilterLicenseType || undefined)
                  }}
                  className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm shrink-0"
                >
                  عرض الكل
                </button>
              </div>
              <div className="mb-2">
                <select value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm">
                  <option value="newest_first">من الأحدث للأقدم</option>
                  <option value="oldest_first">من الأقدم للأحدث</option>
                </select>
              </div>
              <div className="max-h-64 overflow-y-auto space-y-1">
                {fetching ? (
                  <p className="text-slate-500 text-sm py-2">جاري التحميل...</p>
                ) : !hasSearched ? (
                  <p className="text-slate-500 text-sm py-4 text-center">اكتب للبحث أو اضغط عرض الكل</p>
                ) : sortedRecords.length === 0 ? (
                  <p className="text-slate-500 text-sm py-2">لا توجد نتائج للبحث</p>
                ) : (
                  paginatedRecords.map((r) => (
                    <div
                      key={r.id}
                      className={`flex items-center gap-1 p-2 rounded-lg text-sm transition-all ${
                        selectedRecord?.id === r.id ? 'bg-cyan-500/20 border border-cyan-500/40' : 'bg-slate-700/30 hover:bg-slate-700/50 border border-transparent'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedRecord(r)}
                        className="flex-1 min-w-0 text-right cursor-pointer"
                      >
                        {getLicenseRecordDisplayName(r)}
                        <span className="text-slate-500 text-xs mr-1">({r.license_type || 'بدون نوع'})</span>
                      </button>
                      {user?.role === 'Admin' && activeTab === 'التراخيص' && (
                        <button
                          type="button"
                          title="حذف نهائي (الماليات والخزنة)"
                          onClick={(e) => {
                            e.stopPropagation()
                            showConfirm(
                              `حذف نهائي للطلب «${getLicenseRecordDisplayName(r)}»؟\nسيتم حذف السجل والماليات المرتبطة، وسيُخصم من الخزنة أي مبالغ كانت مسجّلة كسداد لهذا الطلب.`,
                              () => handleDeleteLicensePermanent(r)
                            )
                          }}
                          className="shrink-0 px-2 py-1 rounded-lg bg-rose-600/80 hover:bg-rose-500 text-white text-xs font-medium"
                        >
                          حذف
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
              {hasSearched && sortedRecords.length > PAGE_SIZE && (
                <div className="mt-2 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setRecordsPage((p) => Math.max(1, p - 1))}
                    disabled={recordsPage <= 1}
                    className="px-3 py-1.5 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 text-slate-200 text-xs disabled:opacity-40"
                  >
                    السابق
                  </button>
                  <span className="text-slate-400 text-xs">
                    صفحة {Math.min(Math.max(1, recordsPage), recordsTotalPages)} من {recordsTotalPages} — إجمالي {sortedRecords.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => setRecordsPage((p) => Math.min(recordsTotalPages, p + 1))}
                    disabled={recordsPage >= recordsTotalPages}
                    className="px-3 py-1.5 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 text-slate-200 text-xs disabled:opacity-40"
                  >
                    التالي
                  </button>
                </div>
              )}
              <button type="button" onClick={clearForm} className="mt-2 w-full py-2 rounded-xl bg-slate-700/50 hover:bg-slate-600/50 text-slate-300 text-sm">
                تسجيل جديد
              </button>
            </div>
          </div>
          )}

          {/* Right Panel - Form */}
          <div className={activeTab === 'استشارات قانونية' ? 'lg:col-span-1' : 'lg:col-span-2'}>
            <div className={`rounded-2xl border border-white/10 p-6 ${activeTab === 'استشارات قانونية' ? 'bg-transparent border-0 p-0' : 'bg-slate-800/50'}`}>
              {activeTab === 'استشارات قانونية' && <LegalConsultations embedded initialRecord={followUpLegalRecord} />}
              {activeTab === 'التراخيص' && (
                <form
                  onSubmit={selectedLicense ? handleUpdate : handleRegister}
                  className="space-y-4"
                >
                  {/* نوع الترخيص */}
                  <div>
                    <label className="block text-sm font-medium text-slate-400 mb-1">
                      نوع الترخيص
                    </label>
                    <div className="flex gap-2 items-center flex-row-reverse">
                      <button
                        type="button"
                        onClick={() => setShowManageTypes(!showManageTypes)}
                        className={`px-3 py-2 rounded-xl text-sm font-medium shrink-0 ${
                          showManageTypes ? 'bg-cyan-600 text-white' : 'bg-slate-600/70 hover:bg-slate-600 text-slate-300'
                        }`}
                      >
                        إدارة
                      </button>
                      <select
                        name="license_type"
                        value={formData.license_type}
                        onChange={handleChange}
                        className="flex-1 px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white"
                      >
                        <option value="">-- اختر النوع --</option>
                        {licenseTypes.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>
                    {showAddType && (
                      <div className="mt-2 flex gap-2">
                        <input
                          type="text"
                          value={newTypeName}
                          onChange={(e) => setNewTypeName(e.target.value)}
                          placeholder="أدخل نوع جديد"
                          className="flex-1 px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white text-sm"
                        />
                        <button
                          type="button"
                          onClick={handleAddNewType}
                          className="px-4 py-2 rounded-xl bg-green-600 hover:bg-green-500 text-white text-sm font-medium"
                        >
                          إضافة
                        </button>
                      </div>
                    )}
                    {showManageTypes && (
                      <div className="mt-3 p-3 rounded-xl bg-slate-700/30 border border-slate-600/50">
                        <p className="text-sm text-slate-400 mb-2">إدارة أنواع الترخيص (ترتيب وحذف)</p>
                        <div className="space-y-1">
                          {licenseTypes.map((t, i) => (
                            <div
                              key={t}
                              className="flex items-center gap-2 py-1 px-2 rounded-lg hover:bg-slate-700/50"
                            >
                              <span className="flex-1 text-white text-sm">{t}</span>
                              <button
                                type="button"
                                onClick={() => handleMoveLicenseType(i, -1)}
                                disabled={i === 0}
                                className="p-1 rounded bg-slate-600 hover:bg-slate-500 disabled:opacity-40 text-white text-xs"
                                title="للأعلى"
                              >
                                ▲
                              </button>
                              <button
                                type="button"
                                onClick={() => handleMoveLicenseType(i, 1)}
                                disabled={i === licenseTypes.length - 1}
                                className="p-1 rounded bg-slate-600 hover:bg-slate-500 disabled:opacity-40 text-white text-xs"
                                title="للأسفل"
                              >
                                ▼
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteLicenseType(t)}
                                className="p-1 rounded bg-red-600/70 hover:bg-red-600 text-white text-xs"
                                title="حذف"
                              >
                                حذف
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {!formData.license_type ? (
                    <p className="text-slate-500 text-center py-12">اختر نوع الترخيص أولاً لعرض الحقول</p>
                  ) : (
                  <>
                  {isGeneralPharmacy() && (
                    <div className="border-t border-slate-600/50 pt-6 mt-6 mb-6">
                      <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2 mb-4">بيانات العميل</h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <AutoCompleteInput
                            label="اسم العميل"
                            name="client_name"
                            value={formData.client_name}
                            onChange={(val) => setFormData((p) => ({ ...p, client_name: val }))}
                            onSearch={(q) => dataApi.getCustomers(q, true, branchFilter)}
                            onSelect={(c) => {
                              setFormData((p) => ({
                                ...p,
                                client_name: c.client_name || '',
                                client_mobile: c.phone || '',
                                client_address: c.address || '',
                                client_national_id: c.national_id || '',
                                client_email: c.email || '',
                                client_job: c.job || '',
                                client_role: c.client_classification || '',
                              }))
                              setLocationData((p) => ({
                                ...p,
                                owner_name: c.client_name || '',
                                owner_mobile: c.phone || '',
                                owner_address: c.address || '',
                                owner_national_id: c.national_id || '',
                                owner_email: c.email || '',
                                general_registration_number: c.general_syndicate_registration || '',
                                sub_registration_number: c.branch_syndicate_registration || '',
                                professional_license: c.professional_license || '',
                                graduation_year: c.graduation_year || '',
                              }))
                            }}
                            displayField="client_name"
                            subField="phone"
                            customerServiceHistory={{ phone: formData.client_mobile, nationalId: formData.client_national_id, branch: branchFilter }}
                            required
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">رقم التليفون <span className="text-red-400">*</span></label>
                          <input name="client_mobile" value={formData.client_mobile} onChange={handleChange} required className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="رقم التليفون" />
                        </div>
                      </div>
                    </div>
                  )}

                  <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2 mb-4">
                    {isHospitalPharmacy() ? 'بيانات المفوض' : 'بيانات صاحب الرخصة'}
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    <div>
                      <AutoCompleteInput
                        label={isHospitalPharmacy() ? 'اسم المفوض' : 'اسم الصاحب'}
                        name="owner_name"
                        value={locationData.owner_name}
                        onChange={(val) => setLocationData((p) => ({ ...p, owner_name: val }))}
                        onSearch={(q) => dataApi.getCustomers(q, true, branchFilter)}
                        onSelect={(c) => setLocationData((p) => ({ ...p, ...applyCustomerToLocationOwner(c) }))}
                        displayField="client_name"
                        subField="phone"
                        customerServiceHistory={{
                          phone: locationData.owner_mobile,
                          nationalId: locationData.owner_national_id,
                          branch: branchFilter,
                        }}
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-1">رقم التلفون <span className="text-red-400">*</span></label>
                      <input name="owner_mobile" value={locationData.owner_mobile} onChange={handleLocationChange} required className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-1">
                        {isHospitalPharmacy() ? 'عنوان المفوض' : 'عنوان الصاحب'}
                      </label>
                      <input name="owner_address" value={locationData.owner_address} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-1">
                        {isHospitalPharmacy() ? 'رقم قومي للمفوض' : 'رقم قومي للصاحب'}
                      </label>
                      <input name="owner_national_id" value={locationData.owner_national_id} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                    </div>
                    {!isWarehouse() && (
                    <>
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-1">رقم القيد العام</label>
                      <input name="general_registration_number" value={locationData.general_registration_number} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-1">رقم القيد الفرعي</label>
                      <input name="sub_registration_number" value={locationData.sub_registration_number} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-1">ترخيص مزاولة المهنة</label>
                      <input name="professional_license" value={locationData.professional_license} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-1">ملكيات اخرى</label>
                      <input name="other_properties" value={locationData.other_properties} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-1">سنة التخرج</label>
                      <input name="graduation_year" value={locationData.graduation_year} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                    </div>
                    </>
                    )}
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-1">البريد الالكتروني (account)</label>
                      <input name="owner_email" type="email" value={locationData.owner_email} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-1">
                        قيمة الخدمة
                      </label>
                      <input
                        name="service_value"
                        type="number"
                        step="1"
                        value={formData.service_value}
                        onChange={handleChange}
                        className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-1">
                        مصاريف الخدمة
                      </label>
                      <input
                        name="service_expenses"
                        type="number"
                        step="1"
                        value={formData.service_expenses}
                        onChange={handleChange}
                        className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-cyan-300 mb-1">
                        الصافي (سعر الطلب)
                      </label>
                      <input
                        type="number"
                        step="1"
                        value={calcNetAmount(formData.service_value, formData.service_expenses)}
                        readOnly
                        className="w-full px-4 py-2 rounded-xl bg-slate-800/70 border border-cyan-700/40 text-cyan-200"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-1">
                        المبلغ المدفوع
                      </label>
                      <input
                        name="amount_paid"
                        type="number"
                        step="1"
                        value={formData.amount_paid}
                        onChange={handleChange}
                        className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-400 mb-1">
                      الموعد المقترح لانهاء الخدمة
                    </label>
                    <input
                      name="proposed_end_date"
                      type="date"
                      value={formData.proposed_end_date || ''}
                      onChange={handleChange}
                      className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white"
                    />
                  </div>

                  {isWarehouse() ? (
                    <>
                      {/* === بيانات المحل (مخازن) === */}
                      <div className="border-t border-slate-600/50 pt-6 mt-6 mb-6">
                        <h4 className="text-md font-medium text-cyan-200/90 mb-3">بيانات المحل</h4>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-sm font-medium text-slate-400 mb-1">مساحة المحل</label>
                            <input name="shop_area" value={locationData.shop_area} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-slate-400 mb-1">اسم المخزن</label>
                            <input name="warehouse_name" value={locationData.warehouse_name} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-slate-400 mb-1">ارتفاع المحل</label>
                            <input name="shop_height" value={locationData.shop_height} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-slate-400 mb-1">العنوان</label>
                            <input name="shop_address" value={locationData.shop_address} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-slate-400 mb-1">عدد الادوار</label>
                            <input name="floors_count" value={locationData.floors_count} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          </div>
                          <div>
                            <NeighborhoodSelect name="neighborhood" value={locationData.neighborhood} onChange={handleLocationChange} label="الحي السكني" />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-slate-400 mb-1">حالة المحل</label>
                            <input name="shop_condition" value={locationData.shop_condition} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-slate-400 mb-1">ترخيص العقار</label>
                            <input name="property_license" value={locationData.property_license} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-slate-400 mb-1">حيازة المحل</label>
                            <input name="shop_possession" value={locationData.shop_possession} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          </div>
                        </div>
                        <div className="grid grid-cols-2 md:grid-cols-3 gap-4 mt-4">
                          <div className="flex items-center gap-2">
                            <input name="has_bathroom" type="checkbox" checked={locationData.has_bathroom} onChange={handleLocationChange} className="rounded" />
                            <label className="text-sm text-slate-400">حمام ؟</label>
                          </div>
                          <div className="flex items-center gap-2">
                            <input name="has_water_meter" type="checkbox" checked={locationData.has_water_meter} onChange={handleLocationChange} className="rounded" />
                            <label className="text-sm text-slate-400">عداد مياه؟</label>
                          </div>
                          <div className="flex items-center gap-2">
                            <input name="has_electricity_meter" type="checkbox" checked={locationData.has_electricity_meter} onChange={handleLocationChange} className="rounded" />
                            <label className="text-sm text-slate-400">عداد كهرباء ؟</label>
                          </div>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
                          <div>
                            <label className="block text-sm font-medium text-slate-400 mb-1">مالك العقار</label>
                            <input name="property_owner" value={locationData.property_owner} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-slate-400 mb-1">حالة الطلب</label>
                            <input name="request_status" value={locationData.request_status} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          </div>
                        </div>
                        <div className="mt-4">
                          <label className="block text-sm font-medium text-slate-400 mb-1">لوكيشن</label>
                          <input name="location_link" value={locationData.location_link} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div className="mt-4">
                          <TimestampedNotesBlock
                            label="ملاحظات"
                            entries={locationData.notes_log}
                            draftValue={locationNotesDraft}
                            onDraftChange={setLocationNotesDraft}
                            onRemoveNote={handleLocationNoteRemove}
                            disabled={loading}
                          />
                        </div>
                      </div>

                      {/* === استيفاء (مع صور متعددة لكل بند) === */}
                      <div className="border-t border-slate-600/50 pt-6 mt-6">
                        <h4 className="text-md font-medium text-cyan-200/90 mb-3">استيفاء</h4>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">تاريخ ارسال المظروف</label>
                          <input name="envelope_send_date" type="date" value={locationData.envelope_send_date || ''} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div className="space-y-4 mt-4">
                          {getOrderedFulfillmentItems('warehouse_or_annex', [
                            { key: 'warehouse_fulfillment_possession_document', label: 'سند الحيازة', imagesKey: 'warehouse_fulfillment_possession_document_images' },
                            { key: 'warehouse_fulfillment_electricity', label: 'ايصال كهرباء', imagesKey: 'warehouse_fulfillment_electricity_images' },
                            { key: 'warehouse_fulfillment_water', label: 'ايصال مياه', imagesKey: 'warehouse_fulfillment_water_images' },
                            { key: 'warehouse_fulfillment_civil_defense', label: 'شهادة الدفاع والحماية المدنية', imagesKey: 'warehouse_fulfillment_civil_defense_images' },
                            { key: 'warehouse_fulfillment_district_letter', label: 'خطاب الحي', imagesKey: 'warehouse_fulfillment_district_letter_images' },
                            { key: 'warehouse_fulfillment_central_certificate', label: 'شهادة مركزية لتسجيل مدير', imagesKey: 'warehouse_fulfillment_central_certificate_images' },
                            { key: 'warehouse_fulfillment_license_approval', label: 'اقرار بموافقة صاحب طلب الترخيص', imagesKey: 'warehouse_fulfillment_license_approval_images' },
                            { key: 'warehouse_fulfillment_manager_national_id', label: 'صورة الرقم القومي للمدير', imagesKey: 'warehouse_fulfillment_manager_national_id_images' },
                            { key: 'warehouse_fulfillment_manager_syndicate_card', label: 'صورة كارنية النقابة للمدير', imagesKey: 'warehouse_fulfillment_manager_syndicate_card_images' },
                            { key: 'warehouse_fulfillment_professional_license', label: 'صورة ترخيص مزاولة المهنة', imagesKey: 'warehouse_fulfillment_professional_license_images' },
                            { key: 'warehouse_fulfillment_distribution_scope', label: 'طلب من الصاحب لتحديد نطاق التوزيع', imagesKey: 'warehouse_fulfillment_distribution_scope_images' },
                            { key: 'warehouse_fulfillment_gsdp', label: 'شهادة GSDP', imagesKey: 'warehouse_fulfillment_gsdp_images' },
                            { key: 'warehouse_fulfillment_transport_license', label: 'صورة من رخصة سيارة النقل', imagesKey: 'warehouse_fulfillment_transport_license_images' },
                            { key: 'warehouse_fulfillment_companies_tax_card', label: 'للشركات بطاقة ضريبية', imagesKey: 'warehouse_fulfillment_companies_tax_card_images' },
                            { key: 'warehouse_fulfillment_companies_commercial_registry', label: 'للشركات سجل تجاري', imagesKey: 'warehouse_fulfillment_companies_commercial_registry_images' },
                            { key: 'warehouse_fulfillment_companies_board_authorization', label: 'للشركات تفويض رئيس مجلس الادارة بصدور الرخصة بأسم المفوض', imagesKey: 'warehouse_fulfillment_companies_board_authorization_images' },
                            { key: 'warehouse_fulfillment_tasaheel_authorization', label: 'توكيل تساهيل', imagesKey: 'warehouse_fulfillment_tasaheel_authorization_images' },
                          ]).filter((item) => {
                            if (formData.license_type === 'ملحق تابع مخزن ادوية') {
                              return item.key !== 'warehouse_fulfillment_water' && item.key !== 'warehouse_fulfillment_central_certificate'
                            }
                            return true
                          }).map(({ key, label, imagesKey }, idx, arr) => {
                            const images = Array.isArray(locationData[imagesKey]) ? locationData[imagesKey] : []
                            return (
                              <div key={key} className="flex flex-wrap items-start gap-3 p-3 rounded-xl bg-slate-800/50 border border-slate-600/30">
                                <label className="flex items-center gap-2 cursor-pointer shrink-0">
                                  <input name={key} type="checkbox" checked={!!locationData[key]} onChange={handleLocationChange} className="rounded accent-cyan-500" />
                                  <span className="text-slate-300 text-sm">{label}</span>
                                </label>
                                <div className="shrink-0 min-w-[180px]">
                                  <label className="block text-[11px] text-slate-400 mb-1">تاريخ الحصول على المستند</label>
                                  <input
                                    name={`${key}_document_date`}
                                    type="date"
                                    value={locationData[`${key}_document_date`] || ''}
                                    onChange={handleLocationChange}
                                    className="w-full px-2 py-1 rounded bg-slate-700/50 border border-slate-600/50 text-white text-xs"
                                  />
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button type="button" onClick={() => moveFulfillmentItem('warehouse_or_annex', arr, idx, idx - 1)} disabled={idx === 0} className="px-2 py-1 rounded bg-slate-700/60 text-xs text-slate-200 disabled:opacity-30">↑</button>
                                  <button type="button" onClick={() => moveFulfillmentItem('warehouse_or_annex', arr, idx, idx + 1)} disabled={idx === arr.length - 1} className="px-2 py-1 rounded bg-slate-700/60 text-xs text-slate-200 disabled:opacity-30">↓</button>
                                </div>
                                <div className="flex-1 min-w-[200px]">
                                  <input
                                    type="file"
                                    accept="image/*"
                                    multiple
                                    onChange={(e) => {
                                      const files = Array.from(e.target.files || [])
                                      if (!files.length) return
                                      let completed = 0
                                      const results = new Array(files.length)
                                      files.forEach((file, i) => {
                                        const reader = new FileReader()
                                        reader.onload = () => {
                                          results[i] = reader.result
                                          completed++
                                          if (completed === files.length) {
                                            setLocationData((prev) => ({
                                              ...prev,
                                              [imagesKey]: [...(Array.isArray(prev[imagesKey]) ? prev[imagesKey] : []), ...results],
                                            }))
                                          }
                                        }
                                        reader.readAsDataURL(file)
                                      })
                                      e.target.value = ''
                                    }}
                                    className="w-full px-3 py-1.5 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm file:mr-2 file:rounded file:border-0 file:bg-cyan-600 file:px-2 file:py-1 file:text-white file:text-xs file:cursor-pointer"
                                  />
                                  <p className="text-slate-500 text-xs mt-1">يمكنك رفع أكثر من صورة</p>
                                  {images.length > 0 && (
                                    <div className="mt-2 flex flex-wrap gap-2">
                                      {images.map((src, idx) => (
                                        <div key={idx} className="relative">
                                          <a href={src} target="_blank" rel="noopener noreferrer" className="block cursor-pointer" title="اضغط لفتح الصورة">
                                            <img src={src} alt={`${label} ${idx + 1}`} className="rounded-lg max-h-20 object-cover border border-slate-600/50 hover:opacity-90" />
                                          </a>
                                          <button type="button" onClick={() => setLocationData((prev) => ({
                                            ...prev,
                                            [imagesKey]: (prev[imagesKey] || []).filter((_, i) => i !== idx),
                                          }))} className="absolute -top-1 -right-1 bg-rose-500 text-white rounded-full w-5 h-5 text-xs leading-none hover:bg-rose-600">×</button>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              </div>
                            )
                          })}
                        </div>
                        <div className="mt-4">
                          <label className="block text-sm font-medium text-slate-400 mb-1">تاريخ معاينة اولى</label>
                          <input name="first_inspection_date" type="date" value={locationData.first_inspection_date || ''} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div className="mt-4">
                          <label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات المعاينة الأولى</label>
                          <textarea name="first_inspection_notes" value={locationData.first_inspection_notes} onChange={handleLocationChange} rows={3} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div className="mt-4">
                          <label className="block text-sm font-medium text-slate-400 mb-1">تاريخ معاينة ثانية</label>
                          <input name="second_inspection_date" type="date" value={locationData.second_inspection_date || ''} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div className="mt-4">
                          <label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات المعاينة الثانية</label>
                          <textarea name="second_inspection_notes" value={locationData.second_inspection_notes} onChange={handleLocationChange} rows={3} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                      </div>

                      {/* === بيانات مالك المخزن === */}
                      <div className="border-t border-slate-600/50 pt-6 mt-6">
                        <h4 className="text-md font-medium text-cyan-200/90 mb-3">بيانات مالك المخزن</h4>
                        <div className="space-y-4">
                          <div>
                            <AutoCompleteInput
                              label="اسم الصاحب"
                              name="owner_name"
                              value={locationData.owner_name}
                              onChange={(val) => setLocationData((p) => ({ ...p, owner_name: val }))}
                              onSearch={(q) => dataApi.getCustomers(q, true, branchFilter)}
                              onSelect={(c) => setLocationData((p) => ({ ...p, ...applyCustomerToLocationOwner(c) }))}
                              displayField="client_name"
                              subField="phone"
                              customerServiceHistory={{
                                phone: locationData.owner_mobile,
                                nationalId: locationData.owner_national_id,
                                branch: branchFilter,
                              }}
                            />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-slate-400 mb-1">عنوان الصاحب</label>
                            <input name="owner_address" value={locationData.owner_address} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-slate-400 mb-1">رقم قومي للصاحب</label>
                            <input name="owner_national_id" value={locationData.owner_national_id} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-slate-400 mb-1">رقم الموبايل</label>
                            <input name="owner_mobile" value={locationData.owner_mobile} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-slate-400 mb-1">البريد الالكتروني (account)</label>
                            <input name="owner_email" type="email" value={locationData.owner_email} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          </div>
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="border-t border-slate-600/50 pt-6 mt-6 mb-6">
                        <h4 className="text-md font-medium text-cyan-200/90 mb-3">بيانات {getEntityLabel()}</h4>
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                          <div>
                            <AutoCompleteInput
                              label="اسم المنشأة"
                              name="establishment_name"
                              value={locationData.establishment_name}
                              onChange={(val) => setLocationData((p) => ({ ...p, establishment_name: val }))}
                              onSearch={(q) => dataApi.getEstablishments(q, true)}
                              onSelect={(e) => setLocationData((p) => ({
                                ...p,
                                establishment_name: e.establishment_name || '',
                                pharmacy_address: e.address || '',
                                pharmacy_neighborhood: e.neighborhood || '',
                                license_number: e.license_number || '',
                                license_date: e.license_date || '',
                                pharmacy_status: e.establishment_status || '',
                              }))}
                              displayField="establishment_name"
                              subField="address"
                            />
                          </div>
                          <div>
                            <AutoCompleteInput
                              label={isHospitalPharmacy() ? 'المفوض' : 'الصاحب'}
                              name="pharmacy_owner"
                              value={locationData.pharmacy_owner}
                              onChange={(val) => setLocationData((p) => ({ ...p, pharmacy_owner: val }))}
                              onSearch={(q) => dataApi.getCustomers(q, true, branchFilter)}
                              onSelect={(c) => setLocationData((p) => ({
                                ...p,
                                pharmacy_owner: c.client_name || '',
                              }))}
                              displayField="client_name"
                              subField="phone"
                              customerServiceHistory={{ phone: '', nationalId: '', branch: branchFilter }}
                              required
                            />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-slate-400 mb-1">العنوان</label>
                            <input name="pharmacy_address" value={locationData.pharmacy_address} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          </div>
                          <div>
                            <NeighborhoodSelect name="pharmacy_neighborhood" value={locationData.pharmacy_neighborhood} onChange={handleLocationChange} label="الحي السكني للصيدلية" />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-slate-400 mb-1">المحافظة</label>
                            <select name="governorate" value={locationData.governorate || ''} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white">
                              <option value="">-- اختر المحافظة --</option>
                              {GOVERNORATES.map((g) => (
                                <option key={g} value={g}>{g}</option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-slate-400 mb-1">رقم الترخيص</label>
                            <input name="license_number" value={locationData.license_number} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-slate-400 mb-1">تاريخ الترخيص</label>
                            <input name="license_date" type="date" value={locationData.license_date || ''} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-slate-400 mb-1">حالة {getEntityLabel()}</label>
                            <input name="pharmacy_status" value={locationData.pharmacy_status} onChange={handleLocationChange} placeholder="-" className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          </div>
                          {isPharmacyLikeForm() && (
                            <>
                              <div>
                                <label className="block text-sm font-medium text-slate-400 mb-1">مساحة المحل</label>
                                <input name="shop_area" value={locationData.shop_area} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-slate-400 mb-1">عدد الادوار</label>
                                <input name="floors_count" value={locationData.floors_count} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-slate-400 mb-1">ارتفاع المحل</label>
                                <input name="shop_height" value={locationData.shop_height} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                              </div>
                              <div className="md:col-span-2">
                                <label className="block text-sm font-medium text-slate-400 mb-1">لوكيشن</label>
                                <input name="location_link" value={locationData.location_link} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                      {!isPharmacyLikeForm() && (
                        <div className="border-t border-slate-600/50 pt-4 mt-6">
                          <h4 className="text-md font-medium text-cyan-200/90 mb-3">بيانات المحل</h4>
                          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            <div>
                              <label className="block text-sm font-medium text-slate-400 mb-1">عنوان المحل</label>
                              <input name="shop_address" value={locationData.shop_address} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                            </div>
                            <div>
                              <NeighborhoodSelect name="neighborhood" value={locationData.neighborhood} onChange={handleLocationChange} label="الحي السكني للمحل" />
                            </div>
                            <div>
                              <label className="block text-sm font-medium text-slate-400 mb-1">مالك العقار</label>
                              <input name="property_owner" value={locationData.property_owner} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                            </div>
                            <div>
                              <label className="block text-sm font-medium text-slate-400 mb-1">تشطيب المحل</label>
                              <input name="shop_finishing" value={locationData.shop_finishing} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                            </div>
                            <div>
                              <label className="block text-sm font-medium text-slate-400 mb-1">مساحة المحل</label>
                              <input name="shop_area" value={locationData.shop_area} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                            </div>
                            <div>
                              <label className="block text-sm font-medium text-slate-400 mb-1">عدد الادوار</label>
                              <input name="floors_count" value={locationData.floors_count} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                            </div>
                            <div>
                              <label className="block text-sm font-medium text-slate-400 mb-1">ترخيص العقار</label>
                              <input name="property_license" value={locationData.property_license} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                            </div>
                            <div>
                              <label className="block text-sm font-medium text-slate-400 mb-1">ارتفاع المحل</label>
                              <input name="shop_height" value={locationData.shop_height} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                            </div>
                            <div>
                              <label className="block text-sm font-medium text-slate-400 mb-1">حيازة المحل</label>
                              <input name="shop_possession" value={locationData.shop_possession} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                            </div>
                            <div className="md:col-span-2">
                              <label className="block text-sm font-medium text-slate-400 mb-1">لوكيشن</label>
                              <input name="location_link" value={locationData.location_link} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                            </div>
                          </div>
                        </div>
                      )}
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 p-3 rounded-xl bg-slate-800/30 border border-slate-600/30 mt-4">
                        <div className="flex items-center gap-2">
                          <input name="has_bathroom" type="checkbox" checked={locationData.has_bathroom} onChange={handleLocationChange} className="rounded accent-cyan-500" />
                          <label className="text-sm text-slate-400 cursor-pointer">حمام</label>
                        </div>
                        <div className="flex items-center gap-2">
                          <input name="has_electricity_meter" type="checkbox" checked={locationData.has_electricity_meter} onChange={handleLocationChange} className="rounded accent-cyan-500" />
                          <label className="text-sm text-slate-400 cursor-pointer">عداد كهرباء</label>
                        </div>
                        <div className="flex items-center gap-2">
                          <input name="has_water_meter" type="checkbox" checked={locationData.has_water_meter} onChange={handleLocationChange} className="rounded accent-cyan-500" />
                          <label className="text-sm text-slate-400 cursor-pointer">عداد مياه</label>
                        </div>
                        <div className="flex items-center gap-2">
                          <input name="has_engineering_drawing" type="checkbox" checked={locationData.has_engineering_drawing} onChange={handleLocationChange} className="rounded accent-cyan-500" />
                          <label className="text-sm text-slate-400 cursor-pointer">الرسم الهندسي</label>
                        </div>
                      </div>
                      <div className="mt-4">
                        <TimestampedNotesBlock
                          label="ملاحظات"
                          entries={locationData.notes_log}
                          draftValue={locationNotesDraft}
                          onDraftChange={setLocationNotesDraft}
                          onRemoveNote={handleLocationNoteRemove}
                          disabled={loading}
                        />
                      </div>

                      {/* استيفاء صيدلية خاصة بمستشفى: 7 بنود، صورة واحدة لكل بند */}
                      {isPharmacyInHospital() && (
                        <>
                          <div className="border-t border-slate-600/50 pt-6 mt-6">
                            <h4 className="text-md font-medium text-cyan-200/90 mb-3">استيفاء صيدلية خاصة بمستشفى</h4>
                            <div className="space-y-4">
                              {getOrderedFulfillmentItems('pharmacy_in_hospital', [
                                { key: 'pharmacy_in_hospital_fulfillment_hospital_license', label: 'صورة رخصة المستشفي', imageKey: 'pharmacy_in_hospital_fulfillment_hospital_license_image' },
                                { key: 'pharmacy_in_hospital_fulfillment_free_treatment_letter', label: 'خطاب من العلاج الحر', imageKey: 'pharmacy_in_hospital_fulfillment_free_treatment_letter_image' },
                                { key: 'pharmacy_in_hospital_fulfillment_hospital_authorization', label: 'تفويض المستشفي بصدور الرخصة بأسم المفوض', imageKey: 'pharmacy_in_hospital_fulfillment_hospital_authorization_image' },
                                { key: 'pharmacy_in_hospital_fulfillment_delegate_id', label: 'صورة بطاقة المفوض', imageKey: 'pharmacy_in_hospital_fulfillment_delegate_id_image' },
                                { key: 'pharmacy_in_hospital_fulfillment_delegate_fish', label: 'فيش المفوض', imageKey: 'pharmacy_in_hospital_fulfillment_delegate_fish_image' },
                                { key: 'pharmacy_in_hospital_fulfillment_delegate_birth_certificate', label: 'شهادة ميلاد المفوض', imageKey: 'pharmacy_in_hospital_fulfillment_delegate_birth_certificate_image' },
                                { key: 'pharmacy_in_hospital_fulfillment_engineering_drawing', label: 'الرسم الهندسي', imageKey: 'pharmacy_in_hospital_fulfillment_engineering_drawing_image' },
                                { key: 'pharmacy_in_hospital_fulfillment_tasaheel_authorization', label: 'توكيل تساهيل', imageKey: 'pharmacy_in_hospital_fulfillment_tasaheel_authorization_image' },
                              ]).map(({ key, label, imageKey }, idx, arr) => (
                                <div key={key} className="flex flex-wrap items-start gap-3 p-3 rounded-xl bg-slate-800/50 border border-slate-600/30">
                                  <label className="flex items-center gap-2 cursor-pointer shrink-0">
                                    <input name={key} type="checkbox" checked={!!locationData[key]} onChange={handleLocationChange} className="rounded accent-cyan-500" />
                                    <span className="text-slate-300 text-sm">{label}</span>
                                  </label>
                                  <div className="shrink-0 min-w-[180px]">
                                    <label className="block text-[11px] text-slate-400 mb-1">تاريخ الحصول على المستند</label>
                                    <input
                                      name={`${key}_document_date`}
                                      type="date"
                                      value={locationData[`${key}_document_date`] || ''}
                                      onChange={handleLocationChange}
                                      className="w-full px-2 py-1 rounded bg-slate-700/50 border border-slate-600/50 text-white text-xs"
                                    />
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button type="button" onClick={() => moveFulfillmentItem('pharmacy_in_hospital', arr, idx, idx - 1)} disabled={idx === 0} className="px-2 py-1 rounded bg-slate-700/60 text-xs text-slate-200 disabled:opacity-30">↑</button>
                                    <button type="button" onClick={() => moveFulfillmentItem('pharmacy_in_hospital', arr, idx, idx + 1)} disabled={idx === arr.length - 1} className="px-2 py-1 rounded bg-slate-700/60 text-xs text-slate-200 disabled:opacity-30">↓</button>
                                  </div>
                                  <div className="flex-1 min-w-[200px]">
                                    <input
                                      type="file"
                                      accept="image/*"
                                      onChange={(e) => {
                                        const file = e.target.files?.[0]
                                        if (!file) return
                                        const reader = new FileReader()
                                        reader.onload = () => setLocationData((prev) => ({ ...prev, [imageKey]: reader.result }))
                                        reader.readAsDataURL(file)
                                        e.target.value = ''
                                      }}
                                      className="w-full px-3 py-1.5 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm file:mr-2 file:rounded file:border-0 file:bg-cyan-600 file:px-2 file:py-1 file:text-white file:text-xs file:cursor-pointer"
                                    />
                                    {locationData[imageKey] && (
                                      <div className="mt-2 flex items-center gap-2">
                                        <a href={locationData[imageKey]} target="_blank" rel="noopener noreferrer" className="block cursor-pointer" title="اضغط لفتح الصورة">
                                          <img src={locationData[imageKey]} alt={label} className="rounded-lg max-h-20 object-cover border border-slate-600/50 hover:opacity-90" />
                                        </a>
                                        <button type="button" onClick={() => setLocationData((prev) => ({ ...prev, [imageKey]: '' }))} className="text-rose-400 text-xs hover:underline">إزالة</button>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                          <div className="border-t border-slate-600/50 pt-6 mt-6">
                            <h4 className="text-md font-medium text-cyan-200/90 mb-3">المعاينة</h4>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              <div>
                                <label className="block text-sm font-medium text-slate-400 mb-1">تاريخ معاينة أولى (mm/dd/yyyy)</label>
                                <input name="first_inspection_date" type="date" value={locationData.first_inspection_date || ''} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات المعاينة الأولى</label>
                                <textarea name="first_inspection_notes" value={locationData.first_inspection_notes || ''} onChange={handleLocationChange} rows={2} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-slate-400 mb-1">تاريخ معاينة ثانية (mm/dd/yyyy)</label>
                                <input name="second_inspection_date" type="date" value={locationData.second_inspection_date || ''} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات المعاينة الثانية</label>
                                <textarea name="second_inspection_notes" value={locationData.second_inspection_notes || ''} onChange={handleLocationChange} rows={2} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                              </div>
                            </div>
                          </div>
                        </>
                      )}

                      {/* استيفاء المستشفى (نوع ترخيص مستشفى فقط) */}
                      {formData.license_type === 'مستشفى' && (
                        <>
                          <div className="border-t border-slate-600/50 pt-6 mt-6">
                            <h4 className="text-md font-medium text-cyan-200/90 mb-3">استيفاء المستشفى</h4>
                            <div className="space-y-4">
                              {getOrderedFulfillmentItems('hospital', [
                                { key: 'hospital_fulfillment_ownership_rent', label: 'عقد ملكية / ايجار المنشأة', imagesKey: 'hospital_fulfillment_ownership_rent_images' },
                                { key: 'hospital_fulfillment_syndicate_registration', label: 'شهادة تسجيل النقابة للمستشفي', imagesKey: 'hospital_fulfillment_syndicate_registration_images' },
                                { key: 'hospital_fulfillment_engineering_drawing', label: 'رسم هندسي معتمد', imagesKey: 'hospital_fulfillment_engineering_drawing_images' },
                                { key: 'hospital_fulfillment_medical_equipment', label: 'بيان بالتجهيزات الطبية', imagesKey: 'hospital_fulfillment_medical_equipment_images' },
                                { key: 'hospital_fulfillment_license_applicant_contract', label: 'العقد المبرم بين طالب الترخيص والمدير الفني', imagesKey: 'hospital_fulfillment_license_applicant_contract_images' },
                                { key: 'hospital_fulfillment_technical_director_doctors_contract', label: 'العقد المبرم بين المدير الفني والاطباء', imagesKey: 'hospital_fulfillment_technical_director_doctors_contract_images' },
                                { key: 'hospital_fulfillment_professional_license', label: 'صورة ترخيص مزاولة المهنة للأطباء العاملين', imagesKey: 'hospital_fulfillment_professional_license_images' },
                                { key: 'hospital_fulfillment_waste_license_receipt', label: 'ايصال سداد رسم ترخيص تداول المواد والنفايات', imagesKey: 'hospital_fulfillment_waste_license_receipt_images' },
                                { key: 'hospital_fulfillment_medical_stamp_receipt', label: 'ايصال سداد الدمغة الطبية', imagesKey: 'hospital_fulfillment_medical_stamp_receipt_images' },
                                { key: 'hospital_fulfillment_kitchen_health_certificates', label: 'الشهادات الصحية للعاملين بالمطابخ', imagesKey: 'hospital_fulfillment_kitchen_health_certificates_images' },
                                { key: 'hospital_fulfillment_waste_incinerator', label: 'ما يفيد الاشتراك او التعاقد مع محرقة النفايات', imagesKey: 'hospital_fulfillment_waste_incinerator_images' },
                                { key: 'hospital_fulfillment_civil_defense', label: 'شهادة من الدفاع المدني للحماية من الحريق', imagesKey: 'hospital_fulfillment_civil_defense_images' },
                                { key: 'hospital_fulfillment_central_administration_letter', label: 'خطاب من الادارة المركزية للمؤسسات العلاجية غير الحكومية', imagesKey: 'hospital_fulfillment_central_administration_letter_images' },
                                { key: 'hospital_fulfillment_tasaheel_authorization', label: 'توكيل تساهيل', imagesKey: 'hospital_fulfillment_tasaheel_authorization_images' },
                              ]).map(({ key, label, imagesKey }, idx, arr) => {
                                const images = Array.isArray(locationData[imagesKey]) ? locationData[imagesKey] : []
                                return (
                                  <div key={key} className="flex flex-wrap items-start gap-3 p-3 rounded-xl bg-slate-800/50 border border-slate-600/30">
                                    <label className="flex items-center gap-2 cursor-pointer shrink-0">
                                      <input name={key} type="checkbox" checked={!!locationData[key]} onChange={handleLocationChange} className="rounded accent-cyan-500" />
                                      <span className="text-slate-300 text-sm">{label}</span>
                                    </label>
                                    <div className="shrink-0 min-w-[180px]">
                                      <label className="block text-[11px] text-slate-400 mb-1">تاريخ الحصول على المستند</label>
                                      <input
                                        name={`${key}_document_date`}
                                        type="date"
                                        value={locationData[`${key}_document_date`] || ''}
                                        onChange={handleLocationChange}
                                        className="w-full px-2 py-1 rounded bg-slate-700/50 border border-slate-600/50 text-white text-xs"
                                      />
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                      <button type="button" onClick={() => moveFulfillmentItem('hospital', arr, idx, idx - 1)} disabled={idx === 0} className="px-2 py-1 rounded bg-slate-700/60 text-xs text-slate-200 disabled:opacity-30">↑</button>
                                      <button type="button" onClick={() => moveFulfillmentItem('hospital', arr, idx, idx + 1)} disabled={idx === arr.length - 1} className="px-2 py-1 rounded bg-slate-700/60 text-xs text-slate-200 disabled:opacity-30">↓</button>
                                    </div>
                                    <div className="flex-1 min-w-[200px]">
                                      <input
                                        type="file"
                                        accept="image/*"
                                        multiple
                                        onChange={(e) => {
                                          const files = Array.from(e.target.files || [])
                                          if (!files.length) return
                                          let completed = 0
                                          const results = new Array(files.length)
                                          files.forEach((file, i) => {
                                            const reader = new FileReader()
                                            reader.onload = () => {
                                              results[i] = reader.result
                                              completed++
                                              if (completed === files.length) {
                                                setLocationData((prev) => ({
                                                  ...prev,
                                                  [imagesKey]: [...(Array.isArray(prev[imagesKey]) ? prev[imagesKey] : []), ...results],
                                                }))
                                              }
                                            }
                                            reader.readAsDataURL(file)
                                          })
                                          e.target.value = ''
                                        }}
                                        className="w-full px-3 py-1.5 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm file:mr-2 file:rounded file:border-0 file:bg-cyan-600 file:px-2 file:py-1 file:text-white file:text-xs file:cursor-pointer"
                                      />
                                      <p className="text-slate-500 text-xs mt-1">يمكنك رفع أكثر من صورة</p>
                                      {images.length > 0 && (
                                        <div className="mt-2 flex flex-wrap gap-2">
                                          {images.map((src, idx) => (
                                            <div key={idx} className="relative">
                                              <a href={src} target="_blank" rel="noopener noreferrer" className="block cursor-pointer" title="اضغط لفتح الصورة">
                                                <img src={src} alt={`${label} ${idx + 1}`} className="rounded-lg max-h-20 object-cover border border-slate-600/50 hover:opacity-90" />
                                              </a>
                                              <button type="button" onClick={() => setLocationData((prev) => ({
                                                ...prev,
                                                [imagesKey]: (prev[imagesKey] || []).filter((_, i) => i !== idx),
                                              }))} className="absolute -top-1 -right-1 bg-rose-500 text-white rounded-full w-5 h-5 text-xs leading-none hover:bg-rose-600">×</button>
                                            </div>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          </div>
                          <div className="border-t border-slate-600/50 pt-6 mt-6">
                            <h4 className="text-md font-medium text-cyan-200/90 mb-3">المعاينة</h4>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              <div>
                                <label className="block text-sm font-medium text-slate-400 mb-1">تاريخ معاينة أولى (mm/dd/yyyy)</label>
                                <input name="first_inspection_date" type="date" value={locationData.first_inspection_date || ''} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات المعاينة الأولى</label>
                                <textarea name="first_inspection_notes" value={locationData.first_inspection_notes || ''} onChange={handleLocationChange} rows={2} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-slate-400 mb-1">تاريخ معاينة ثانية (mm/dd/yyyy)</label>
                                <input name="second_inspection_date" type="date" value={locationData.second_inspection_date || ''} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات المعاينة الثانية</label>
                                <textarea name="second_inspection_notes" value={locationData.second_inspection_notes || ''} onChange={handleLocationChange} rows={2} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                              </div>
                            </div>
                          </div>
                        </>
                      )}

                      {isMedicalCenter() && (
                        <>
                          <div className="border-t border-slate-600/50 pt-6 mt-6">
                            <h4 className="text-md font-medium text-cyan-200/90 mb-3">استيفاء المركز الطبي المتخصص</h4>
                            <div className="space-y-4">
                              {getOrderedFulfillmentItems('specialist_clinic', [
                                { key: 'specialist_clinic_fulfillment_name_match', label: 'مطابقة اسم العيادة بالنقابة', imagesKey: 'specialist_clinic_fulfillment_name_match_images' },
                                { key: 'specialist_clinic_fulfillment_syndicate_registration', label: 'شهادة تسجيل النقابة', imagesKey: 'specialist_clinic_fulfillment_syndicate_registration_images' },
                                { key: 'specialist_clinic_fulfillment_possession_document', label: 'سند الحيازة', imagesKey: 'specialist_clinic_fulfillment_possession_document_images' },
                                { key: 'specialist_clinic_fulfillment_specialty_certificate', label: 'شهادة تخصص لكل طبيب', imagesKey: 'specialist_clinic_fulfillment_specialty_certificate_images' },
                                { key: 'specialist_clinic_fulfillment_syndicate_card', label: 'كارنية النقابة', imagesKey: 'specialist_clinic_fulfillment_syndicate_card_images' },
                                { key: 'specialist_clinic_fulfillment_national_id', label: 'بطاقة رقم قومي', imagesKey: 'specialist_clinic_fulfillment_national_id_images' },
                                { key: 'specialist_clinic_fulfillment_sketch', label: 'رسم كروكي', imagesKey: 'specialist_clinic_fulfillment_sketch_images' },
                                { key: 'specialist_clinic_fulfillment_technical_director_specialist', label: 'شهادة اخصائي /استشاري للمدير الفني', imagesKey: 'specialist_clinic_fulfillment_technical_director_specialist_images' },
                                { key: 'specialist_clinic_fulfillment_license_applicant_contract', label: 'عقد بين طالب الترخيص والمدير الفني', imagesKey: 'specialist_clinic_fulfillment_license_applicant_contract_images' },
                                { key: 'specialist_clinic_fulfillment_technical_director_doctors_contract', label: 'عقد بين المدير الفني والاطباء', imagesKey: 'specialist_clinic_fulfillment_technical_director_doctors_contract_images' },
                                { key: 'specialist_clinic_fulfillment_signboard_photo', label: 'صورة اللافتة', imagesKey: 'specialist_clinic_fulfillment_signboard_photo_images' },
                                { key: 'specialist_clinic_fulfillment_contract_affidavit', label: 'اقرار طالب الترخيص بصحة العقد', imagesKey: 'specialist_clinic_fulfillment_contract_affidavit_images' },
                                { key: 'specialist_clinic_fulfillment_electricity', label: 'ايصال كهرباء', imagesKey: 'specialist_clinic_fulfillment_electricity_images' },
                                { key: 'specialist_clinic_fulfillment_center_contents', label: 'بيان محتويات المركز', imagesKey: 'specialist_clinic_fulfillment_center_contents_images' },
                                { key: 'specialist_clinic_fulfillment_prices_list', label: 'لائحة اسعار الخدمات', imagesKey: 'specialist_clinic_fulfillment_prices_list_images' },
                                { key: 'specialist_clinic_fulfillment_syndicate_contract', label: 'عقد النقابات', imagesKey: 'specialist_clinic_fulfillment_syndicate_contract_images' },
                                { key: 'specialist_clinic_fulfillment_environmental_approval', label: 'الموافقة البيئية', imagesKey: 'specialist_clinic_fulfillment_environmental_approval_images' },
                                { key: 'specialist_clinic_fulfillment_civil_defense', label: 'شهادة الحماية المدنية', imagesKey: 'specialist_clinic_fulfillment_civil_defense_images' },
                                { key: 'specialist_clinic_fulfillment_investment_authority', label: 'شركات تسجيل هيئة الاستثمار', imagesKey: 'specialist_clinic_fulfillment_investment_authority_images' },
                                { key: 'specialist_clinic_fulfillment_tasaheel_authorization', label: 'توكيل تساهيل', imagesKey: 'specialist_clinic_fulfillment_tasaheel_authorization_images' },
                              ]).map(({ key, label, imagesKey }, idx, arr) => {
                                const images = Array.isArray(locationData[imagesKey]) ? locationData[imagesKey] : []
                                return (
                                  <div key={key} className="flex flex-wrap items-start gap-3 p-3 rounded-xl bg-slate-800/50 border border-slate-600/30">
                                    <label className="flex items-center gap-2 cursor-pointer shrink-0">
                                      <input name={key} type="checkbox" checked={!!locationData[key]} onChange={handleLocationChange} className="rounded accent-cyan-500" />
                                      <span className="text-slate-300 text-sm">{label}</span>
                                    </label>
                                    <div className="shrink-0 min-w-[180px]">
                                      <label className="block text-[11px] text-slate-400 mb-1">تاريخ الحصول على المستند</label>
                                      <input
                                        name={`${key}_document_date`}
                                        type="date"
                                        value={locationData[`${key}_document_date`] || ''}
                                        onChange={handleLocationChange}
                                        className="w-full px-2 py-1 rounded bg-slate-700/50 border border-slate-600/50 text-white text-xs"
                                      />
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                      <button type="button" onClick={() => moveFulfillmentItem('specialist_clinic', arr, idx, idx - 1)} disabled={idx === 0} className="px-2 py-1 rounded bg-slate-700/60 text-xs text-slate-200 disabled:opacity-30">↑</button>
                                      <button type="button" onClick={() => moveFulfillmentItem('specialist_clinic', arr, idx, idx + 1)} disabled={idx === arr.length - 1} className="px-2 py-1 rounded bg-slate-700/60 text-xs text-slate-200 disabled:opacity-30">↓</button>
                                    </div>
                                    <div className="flex-1 min-w-[200px]">
                                      <input
                                        type="file"
                                        accept="image/*"
                                        multiple
                                        onChange={(e) => {
                                          const files = Array.from(e.target.files || [])
                                          if (!files.length) return
                                          let completed = 0
                                          const results = new Array(files.length)
                                          files.forEach((file, i) => {
                                            const reader = new FileReader()
                                            reader.onload = () => {
                                              results[i] = reader.result
                                              completed++
                                              if (completed === files.length) {
                                                setLocationData((prev) => ({
                                                  ...prev,
                                                  [imagesKey]: [...(Array.isArray(prev[imagesKey]) ? prev[imagesKey] : []), ...results],
                                                }))
                                              }
                                            }
                                            reader.readAsDataURL(file)
                                          })
                                          e.target.value = ''
                                        }}
                                        className="w-full px-3 py-1.5 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm file:mr-2 file:rounded file:border-0 file:bg-cyan-600 file:px-2 file:py-1 file:text-white file:text-xs file:cursor-pointer"
                                      />
                                      <p className="text-slate-500 text-xs mt-1">يمكنك رفع أكثر من صورة</p>
                                      {images.length > 0 && (
                                        <div className="mt-2 flex flex-wrap gap-2">
                                          {images.map((src, idx) => (
                                            <div key={idx} className="relative">
                                              <a href={src} target="_blank" rel="noopener noreferrer" className="block cursor-pointer" title="اضغط لفتح الصورة">
                                                <img src={src} alt={`${label} ${idx + 1}`} className="rounded-lg max-h-20 object-cover border border-slate-600/50 hover:opacity-90" />
                                              </a>
                                              <button type="button" onClick={() => setLocationData((prev) => ({
                                                ...prev,
                                                [imagesKey]: (prev[imagesKey] || []).filter((_, i) => i !== idx),
                                              }))} className="absolute -top-1 -right-1 bg-rose-500 text-white rounded-full w-5 h-5 text-xs leading-none hover:bg-rose-600">×</button>
                                            </div>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          </div>
                          <div className="border-t border-slate-600/50 pt-6 mt-6">
                            <h4 className="text-md font-medium text-cyan-200/90 mb-3">المعاينة</h4>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              <div>
                                <label className="block text-sm font-medium text-slate-400 mb-1">تاريخ معاينة أولى (mm/dd/yyyy)</label>
                                <input name="first_inspection_date" type="date" value={locationData.first_inspection_date || ''} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات المعاينة الأولى</label>
                                <textarea name="first_inspection_notes" value={locationData.first_inspection_notes || ''} onChange={handleLocationChange} rows={2} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-slate-400 mb-1">تاريخ معاينة ثانية (mm/dd/yyyy)</label>
                                <input name="second_inspection_date" type="date" value={locationData.second_inspection_date || ''} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات المعاينة الثانية</label>
                                <textarea name="second_inspection_notes" value={locationData.second_inspection_notes || ''} onChange={handleLocationChange} rows={2} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                              </div>
                            </div>
                          </div>
                        </>
                      )}

                      {isPrivateClinic() && (
                        <>
                          <div className="border-t border-slate-600/50 pt-6 mt-6">
                            <h4 className="text-md font-medium text-cyan-200/90 mb-3">استيفاء العيادة الخاصة</h4>
                            <div className="space-y-4">
                              {getOrderedFulfillmentItems('private_clinic', [
                                { key: 'clinic_fulfillment_rent_ownership', label: 'عقد ايجار او تمليك', imagesKey: 'clinic_fulfillment_rent_ownership_images' },
                                { key: 'clinic_fulfillment_id_photo', label: 'صورة البطاقة', imagesKey: 'clinic_fulfillment_id_photo_images' },
                                { key: 'clinic_fulfillment_syndicate_card', label: 'صورة كارنيه النقابة للطبيب', imagesKey: 'clinic_fulfillment_syndicate_card_images' },
                                { key: 'clinic_fulfillment_syndicate_registration', label: 'شهادة التسجيل من النقابة', imagesKey: 'clinic_fulfillment_syndicate_registration_images' },
                                { key: 'clinic_fulfillment_last_syndicate_receipt', label: 'ايصال سداد اخر اشتراك نقابي', imagesKey: 'clinic_fulfillment_last_syndicate_receipt_images' },
                                { key: 'clinic_fulfillment_professional_license', label: 'اصل مزاولة المهنة', imagesKey: 'clinic_fulfillment_professional_license_images' },
                                { key: 'clinic_fulfillment_employment_status', label: 'بيان حالة وظيفية للطبيب او شهادة طبيب حر', imagesKey: 'clinic_fulfillment_employment_status_images' },
                                { key: 'clinic_fulfillment_clinic_contents', label: 'بيان محتويات العيادة', imagesKey: 'clinic_fulfillment_clinic_contents_images' },
                                { key: 'clinic_fulfillment_clinic_sketch', label: 'رسم كروكي للعيادة', imagesKey: 'clinic_fulfillment_clinic_sketch_images' },
                                { key: 'clinic_fulfillment_syndicate_trading_license', label: 'ترخيص تداول النقابات', imagesKey: 'clinic_fulfillment_syndicate_trading_license_images' },
                                { key: 'clinic_fulfillment_specialist_license', label: 'اصل ترخيص بسجل الاخصائيين / الاستشاريين', imagesKey: 'clinic_fulfillment_specialist_license_images' },
                                { key: 'clinic_fulfillment_graduation_certificate', label: 'شهادة التخرج في حالة الممارس العام', imagesKey: 'clinic_fulfillment_graduation_certificate_images' },
                                { key: 'clinic_fulfillment_prescription_form', label: 'روشتة فارغة مدفوعة', imagesKey: 'clinic_fulfillment_prescription_form_images' },
                                { key: 'clinic_fulfillment_signboard_photo', label: 'صورة اللافتة معلقة علي العيادة', imagesKey: 'clinic_fulfillment_signboard_photo_images' },
                                { key: 'clinic_fulfillment_electricity_phone', label: 'ايصال كهرباء او تليفون', imagesKey: 'clinic_fulfillment_electricity_phone_images' },
                                { key: 'clinic_fulfillment_clinic_room_photo', label: 'صورة حجرة الكشف ومدخل العيادة', imagesKey: 'clinic_fulfillment_clinic_room_photo_images' },
                                { key: 'clinic_fulfillment_civil_defense', label: 'شهادة الحماية المدنية', imagesKey: 'clinic_fulfillment_civil_defense_images' },
                                { key: 'clinic_fulfillment_district_reply', label: 'جواب الحي / الجهاز (إداري)', imagesKey: 'clinic_fulfillment_district_reply_images' },
                                { key: 'clinic_fulfillment_tasaheel_authorization', label: 'توكيل تساهيل', imagesKey: 'clinic_fulfillment_tasaheel_authorization_images' },
                              ]).map(({ key, label, imagesKey }, idx, arr) => {
                                const images = Array.isArray(locationData[imagesKey]) ? locationData[imagesKey] : []
                                return (
                                  <div key={key} className="flex flex-wrap items-start gap-3 p-3 rounded-xl bg-slate-800/50 border border-slate-600/30">
                                    <label className="flex items-center gap-2 cursor-pointer shrink-0">
                                      <input name={key} type="checkbox" checked={!!locationData[key]} onChange={handleLocationChange} className="rounded accent-cyan-500" />
                                      <span className="text-slate-300 text-sm">{label}</span>
                                    </label>
                                    <div className="shrink-0 min-w-[180px]">
                                      <label className="block text-[11px] text-slate-400 mb-1">تاريخ الحصول على المستند</label>
                                      <input
                                        name={`${key}_document_date`}
                                        type="date"
                                        value={locationData[`${key}_document_date`] || ''}
                                        onChange={handleLocationChange}
                                        className="w-full px-2 py-1 rounded bg-slate-700/50 border border-slate-600/50 text-white text-xs"
                                      />
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                      <button type="button" onClick={() => moveFulfillmentItem('private_clinic', arr, idx, idx - 1)} disabled={idx === 0} className="px-2 py-1 rounded bg-slate-700/60 text-xs text-slate-200 disabled:opacity-30">↑</button>
                                      <button type="button" onClick={() => moveFulfillmentItem('private_clinic', arr, idx, idx + 1)} disabled={idx === arr.length - 1} className="px-2 py-1 rounded bg-slate-700/60 text-xs text-slate-200 disabled:opacity-30">↓</button>
                                    </div>
                                    <div className="flex-1 min-w-[200px]">
                                      <input
                                        type="file"
                                        accept="image/*"
                                        multiple
                                        onChange={(e) => {
                                          const files = Array.from(e.target.files || [])
                                          if (!files.length) return
                                          let completed = 0
                                          const results = new Array(files.length)
                                          files.forEach((file, i) => {
                                            const reader = new FileReader()
                                            reader.onload = () => {
                                              results[i] = reader.result
                                              completed++
                                              if (completed === files.length) {
                                                setLocationData((prev) => ({
                                                  ...prev,
                                                  [imagesKey]: [...(Array.isArray(prev[imagesKey]) ? prev[imagesKey] : []), ...results],
                                                }))
                                              }
                                            }
                                            reader.readAsDataURL(file)
                                          })
                                          e.target.value = ''
                                        }}
                                        className="w-full px-3 py-1.5 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm file:mr-2 file:rounded file:border-0 file:bg-cyan-600 file:px-2 file:py-1 file:text-white file:text-xs file:cursor-pointer"
                                      />
                                      <p className="text-slate-500 text-xs mt-1">يمكنك رفع أكثر من صورة</p>
                                      {images.length > 0 && (
                                        <div className="mt-2 flex flex-wrap gap-2">
                                          {images.map((src, idx) => (
                                            <div key={idx} className="relative">
                                              <a href={src} target="_blank" rel="noopener noreferrer" className="block cursor-pointer" title="اضغط لفتح الصورة">
                                                <img src={src} alt={`${label} ${idx + 1}`} className="rounded-lg max-h-20 object-cover border border-slate-600/50 hover:opacity-90" />
                                              </a>
                                              <button type="button" onClick={() => setLocationData((prev) => ({
                                                ...prev,
                                                [imagesKey]: (prev[imagesKey] || []).filter((_, i) => i !== idx),
                                              }))} className="absolute -top-1 -right-1 bg-rose-500 text-white rounded-full w-5 h-5 text-xs leading-none hover:bg-rose-600">×</button>
                                            </div>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          </div>
                          <div className="border-t border-slate-600/50 pt-6 mt-6">
                            <h4 className="text-md font-medium text-cyan-200/90 mb-3">المعاينة</h4>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              <div>
                                <label className="block text-sm font-medium text-slate-400 mb-1">تاريخ معاينة أولى (mm/dd/yyyy)</label>
                                <input name="first_inspection_date" type="date" value={locationData.first_inspection_date || ''} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات المعاينة الأولى</label>
                                <textarea name="first_inspection_notes" value={locationData.first_inspection_notes || ''} onChange={handleLocationChange} rows={2} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-slate-400 mb-1">تاريخ معاينة ثانية (mm/dd/yyyy)</label>
                                <input name="second_inspection_date" type="date" value={locationData.second_inspection_date || ''} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات المعاينة الثانية</label>
                                <textarea name="second_inspection_notes" value={locationData.second_inspection_notes || ''} onChange={handleLocationChange} rows={2} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                              </div>
                            </div>
                          </div>
                        </>
                      )}

                      {isSpecialistClinic() && (
                        <>
                          <div className="border-t border-slate-600/50 pt-6 mt-6">
                            <h4 className="text-md font-medium text-cyan-200/90 mb-3">استيفاء العيادة التخصصية</h4>
                            <div className="space-y-4">
                              {getOrderedFulfillmentItems('specialist_clinic', [
                                { key: 'specialist_clinic_fulfillment_name_match', label: 'مطابقة اسم العيادة بالنقابة', imagesKey: 'specialist_clinic_fulfillment_name_match_images' },
                                { key: 'specialist_clinic_fulfillment_syndicate_registration', label: 'شهادة تسجيل النقابة', imagesKey: 'specialist_clinic_fulfillment_syndicate_registration_images' },
                                { key: 'specialist_clinic_fulfillment_possession_document', label: 'سند الحيازة', imagesKey: 'specialist_clinic_fulfillment_possession_document_images' },
                                { key: 'specialist_clinic_fulfillment_specialty_certificate', label: 'شهادة تخصص لكل طبيب', imagesKey: 'specialist_clinic_fulfillment_specialty_certificate_images' },
                                { key: 'specialist_clinic_fulfillment_syndicate_card', label: 'كارنية النقابة', imagesKey: 'specialist_clinic_fulfillment_syndicate_card_images' },
                                { key: 'specialist_clinic_fulfillment_national_id', label: 'بطاقة رقم قومي', imagesKey: 'specialist_clinic_fulfillment_national_id_images' },
                                { key: 'specialist_clinic_fulfillment_sketch', label: 'رسم كروكي', imagesKey: 'specialist_clinic_fulfillment_sketch_images' },
                                { key: 'specialist_clinic_fulfillment_technical_director_specialist', label: 'شهادة اخصائي /استشاري للمدير الفني', imagesKey: 'specialist_clinic_fulfillment_technical_director_specialist_images' },
                                { key: 'specialist_clinic_fulfillment_license_applicant_contract', label: 'عقد بين طالب الترخيص والمدير الفني', imagesKey: 'specialist_clinic_fulfillment_license_applicant_contract_images' },
                                { key: 'specialist_clinic_fulfillment_technical_director_doctors_contract', label: 'عقد بين المدير الفني والاطباء', imagesKey: 'specialist_clinic_fulfillment_technical_director_doctors_contract_images' },
                                { key: 'specialist_clinic_fulfillment_signboard_photo', label: 'صورة اللافتة', imagesKey: 'specialist_clinic_fulfillment_signboard_photo_images' },
                                { key: 'specialist_clinic_fulfillment_contract_affidavit', label: 'اقرار طالب الترخيص بصحة العقد', imagesKey: 'specialist_clinic_fulfillment_contract_affidavit_images' },
                                { key: 'specialist_clinic_fulfillment_electricity', label: 'ايصال كهرباء', imagesKey: 'specialist_clinic_fulfillment_electricity_images' },
                                { key: 'specialist_clinic_fulfillment_center_contents', label: 'بيان محتويات المركز', imagesKey: 'specialist_clinic_fulfillment_center_contents_images' },
                                { key: 'specialist_clinic_fulfillment_prices_list', label: 'لائحة اسعار الخدمات', imagesKey: 'specialist_clinic_fulfillment_prices_list_images' },
                                { key: 'specialist_clinic_fulfillment_syndicate_contract', label: 'عقد النقابات', imagesKey: 'specialist_clinic_fulfillment_syndicate_contract_images' },
                                { key: 'specialist_clinic_fulfillment_environmental_approval', label: 'الموافقة البيئية', imagesKey: 'specialist_clinic_fulfillment_environmental_approval_images' },
                                { key: 'specialist_clinic_fulfillment_civil_defense', label: 'شهادة الحماية المدنية', imagesKey: 'specialist_clinic_fulfillment_civil_defense_images' },
                                { key: 'specialist_clinic_fulfillment_investment_authority', label: 'شركات تسجيل هيئة الاستثمار', imagesKey: 'specialist_clinic_fulfillment_investment_authority_images' },
                                { key: 'specialist_clinic_fulfillment_tasaheel_authorization', label: 'توكيل تساهيل', imagesKey: 'specialist_clinic_fulfillment_tasaheel_authorization_images' },
                              ]).map(({ key, label, imagesKey }, idx, arr) => {
                                const images = Array.isArray(locationData[imagesKey]) ? locationData[imagesKey] : []
                                return (
                                  <div key={key} className="flex flex-wrap items-start gap-3 p-3 rounded-xl bg-slate-800/50 border border-slate-600/30">
                                    <label className="flex items-center gap-2 cursor-pointer shrink-0">
                                      <input name={key} type="checkbox" checked={!!locationData[key]} onChange={handleLocationChange} className="rounded accent-cyan-500" />
                                      <span className="text-slate-300 text-sm">{label}</span>
                                    </label>
                                    <div className="shrink-0 min-w-[180px]">
                                      <label className="block text-[11px] text-slate-400 mb-1">تاريخ الحصول على المستند</label>
                                      <input
                                        name={`${key}_document_date`}
                                        type="date"
                                        value={locationData[`${key}_document_date`] || ''}
                                        onChange={handleLocationChange}
                                        className="w-full px-2 py-1 rounded bg-slate-700/50 border border-slate-600/50 text-white text-xs"
                                      />
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                      <button type="button" onClick={() => moveFulfillmentItem('specialist_clinic', arr, idx, idx - 1)} disabled={idx === 0} className="px-2 py-1 rounded bg-slate-700/60 text-xs text-slate-200 disabled:opacity-30">↑</button>
                                      <button type="button" onClick={() => moveFulfillmentItem('specialist_clinic', arr, idx, idx + 1)} disabled={idx === arr.length - 1} className="px-2 py-1 rounded bg-slate-700/60 text-xs text-slate-200 disabled:opacity-30">↓</button>
                                    </div>
                                    <div className="flex-1 min-w-[200px]">
                                      <input
                                        type="file"
                                        accept="image/*"
                                        multiple
                                        onChange={(e) => {
                                          const files = Array.from(e.target.files || [])
                                          if (!files.length) return
                                          let completed = 0
                                          const results = new Array(files.length)
                                          files.forEach((file, i) => {
                                            const reader = new FileReader()
                                            reader.onload = () => {
                                              results[i] = reader.result
                                              completed++
                                              if (completed === files.length) {
                                                setLocationData((prev) => ({
                                                  ...prev,
                                                  [imagesKey]: [...(Array.isArray(prev[imagesKey]) ? prev[imagesKey] : []), ...results],
                                                }))
                                              }
                                            }
                                            reader.readAsDataURL(file)
                                          })
                                          e.target.value = ''
                                        }}
                                        className="w-full px-3 py-1.5 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm file:mr-2 file:rounded file:border-0 file:bg-cyan-600 file:px-2 file:py-1 file:text-white file:text-xs file:cursor-pointer"
                                      />
                                      <p className="text-slate-500 text-xs mt-1">يمكنك رفع أكثر من صورة</p>
                                      {images.length > 0 && (
                                        <div className="mt-2 flex flex-wrap gap-2">
                                          {images.map((src, idx) => (
                                            <div key={idx} className="relative">
                                              <a href={src} target="_blank" rel="noopener noreferrer" className="block cursor-pointer" title="اضغط لفتح الصورة">
                                                <img src={src} alt={`${label} ${idx + 1}`} className="rounded-lg max-h-20 object-cover border border-slate-600/50 hover:opacity-90" />
                                              </a>
                                              <button type="button" onClick={() => setLocationData((prev) => ({
                                                ...prev,
                                                [imagesKey]: (prev[imagesKey] || []).filter((_, i) => i !== idx),
                                              }))} className="absolute -top-1 -right-1 bg-rose-500 text-white rounded-full w-5 h-5 text-xs leading-none hover:bg-rose-600">×</button>
                                            </div>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          </div>
                          <div className="border-t border-slate-600/50 pt-6 mt-6">
                            <h4 className="text-md font-medium text-cyan-200/90 mb-3">المعاينة</h4>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              <div>
                                <label className="block text-sm font-medium text-slate-400 mb-1">تاريخ معاينة أولى (mm/dd/yyyy)</label>
                                <input name="first_inspection_date" type="date" value={locationData.first_inspection_date || ''} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات المعاينة الأولى</label>
                                <textarea name="first_inspection_notes" value={locationData.first_inspection_notes || ''} onChange={handleLocationChange} rows={2} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-slate-400 mb-1">تاريخ معاينة ثانية (mm/dd/yyyy)</label>
                                <input name="second_inspection_date" type="date" value={locationData.second_inspection_date || ''} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات المعاينة الثانية</label>
                                <textarea name="second_inspection_notes" value={locationData.second_inspection_notes || ''} onChange={handleLocationChange} rows={2} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                              </div>
                            </div>
                          </div>
                        </>
                      )}

                      {isGeneralPharmacy() && !isHospitalPharmacy() && !isPrivateClinic() && !isSpecialistClinic() && (
                        <>
                          <div className="border-t border-slate-600/50 pt-6 mt-6">
                            <h4 className="text-md font-medium text-cyan-200/90 mb-3">استيفاء</h4>
                            <div className="space-y-4">
                              {getOrderedFulfillmentItems('general_or_storage_pharmacy', [
                                { key: 'fulfillment_district_reply', label: 'جواب الحي / الجهاز' },
                                { key: 'fulfillment_electricity', label: 'ايصال كهرباء' },
                                ...(isPharmacyStorageBranch() ? [] : [{ key: 'fulfillment_water', label: 'ايصال مياه' }]),
                                ...(isPharmacyStorageBranch() ? [] : [
                                  { key: 'fulfillment_central_certificates', label: 'شهادات المركزية' },
                                  { key: 'fulfillment_sub_syndicate_approval', label: 'موافقة النقابة الفرعية علي الاسم التجاري' },
                                  { key: 'fulfillment_general_syndicate_registration', label: 'شهادة القيد من النقابة العامة' },
                                ]),
                                { key: 'fulfillment_possession_document', label: 'سند الحيازة' },
                                { key: 'fulfillment_engineering_drawing', label: 'الرسم الهندسي المعتمد من نقابة المهندسين' },
                                { key: 'fulfillment_tasaheel_authorization', label: 'توكيل تساهيل' },
                              ]).map(({ key, label }, idx, arr) => {
                                const hasAlert = selectedLicense && getAlertsForRecord(selectedLicense).some((a) => a.key === key)
                                return (
                                <div key={key} className={`flex flex-wrap items-start gap-3 p-3 rounded-xl border ${hasAlert ? 'bg-rose-500/10 border-rose-500/50' : 'bg-slate-800/50 border-slate-600/30'}`}>
                                  <label className="flex items-center gap-2 cursor-pointer shrink-0">
                                    <input
                                      name={key}
                                      type="checkbox"
                                      checked={!!locationData[key]}
                                      onChange={handleLocationChange}
                                      className="rounded accent-cyan-500"
                                    />
                                    <span className="text-slate-300 text-sm">{label}</span>
                                  </label>
                                  <div className="shrink-0 min-w-[180px]">
                                    <label className="block text-[11px] text-slate-400 mb-1">تاريخ الحصول على المستند</label>
                                    <input
                                      name={`${key}_document_date`}
                                      type="date"
                                      value={locationData[`${key}_document_date`] || ''}
                                      onChange={handleLocationChange}
                                      className="w-full px-2 py-1 rounded bg-slate-700/50 border border-slate-600/50 text-white text-xs"
                                    />
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button type="button" onClick={() => moveFulfillmentItem('general_or_storage_pharmacy', arr, idx, idx - 1)} disabled={idx === 0} className="px-2 py-1 rounded bg-slate-700/60 text-xs text-slate-200 disabled:opacity-30">↑</button>
                                    <button type="button" onClick={() => moveFulfillmentItem('general_or_storage_pharmacy', arr, idx, idx + 1)} disabled={idx === arr.length - 1} className="px-2 py-1 rounded bg-slate-700/60 text-xs text-slate-200 disabled:opacity-30">↓</button>
                                  </div>
                                  <div className="flex-1 min-w-[200px]">
                                    <input
                                      type="file"
                                      accept="image/*"
                                      onChange={(e) => {
                                        const file = e.target.files?.[0]
                                        if (!file) return
                                        const reader = new FileReader()
                                        reader.onload = () => setLocationData((prev) => ({ ...prev, [`${key}_image`]: reader.result }))
                                        reader.readAsDataURL(file)
                                      }}
                                      className="w-full px-3 py-1.5 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm file:mr-2 file:rounded file:border-0 file:bg-cyan-600 file:px-2 file:py-1 file:text-white file:text-xs file:cursor-pointer"
                                    />
                                    {hasAlert && (
                                      <span className="text-rose-400 text-xs font-medium flex items-center gap-1 mt-1">
                                        <span className="inline-block w-2 h-2 rounded-full bg-rose-500 animate-pulse" /> متأخر - يرجى التحديث
                                      </span>
                                    )}
                                    {locationData[`${key}_image`] && (
                                      <div className="mt-2 flex items-center gap-2">
                                        <a href={locationData[`${key}_image`]} target="_blank" rel="noopener noreferrer" className="block cursor-pointer" title="اضغط لفتح الصورة">
                                          <img src={locationData[`${key}_image`]} alt={label} className="rounded-lg max-h-20 object-cover border border-slate-600/50 hover:opacity-90" />
                                        </a>
                                        <button type="button" onClick={() => setLocationData((prev) => ({ ...prev, [`${key}_image`]: '' }))} className="text-rose-400 text-xs hover:underline">إزالة</button>
                                      </div>
                                    )}
                                  </div>
                                </div>
                                )
                              })}
                            </div>
                          </div>
                          <div className="border-t border-slate-600/50 pt-6 mt-6">
                            <h4 className="text-md font-medium text-cyan-200/90 mb-3">المعاينة</h4>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              <div>
                                <label className="block text-sm font-medium text-slate-400 mb-1">تاريخ معاينة أولى (mm/dd/yyyy)</label>
                                <input name="first_inspection_date" type="date" value={locationData.first_inspection_date || ''} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات المعاينة الأولى</label>
                                <textarea name="first_inspection_notes" value={locationData.first_inspection_notes || ''} onChange={handleLocationChange} rows={2} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-slate-400 mb-1">تاريخ معاينة ثانية (mm/dd/yyyy)</label>
                                <input name="second_inspection_date" type="date" value={locationData.second_inspection_date || ''} onChange={handleLocationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات المعاينة الثانية</label>
                                <textarea name="second_inspection_notes" value={locationData.second_inspection_notes || ''} onChange={handleLocationChange} rows={2} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                              </div>
                            </div>
                          </div>
                        </>
                      )}

                      {isHospitalPharmacy() && (
                        <div className="border-t border-slate-600/50 pt-6 mt-6">
                          <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2 mb-4">
                            {getHospitalSectionLabel()}
                          </h3>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                              <label className="block text-sm font-medium text-slate-400 mb-1">اسم {getHospitalEntityLabel()}</label>
                              <input
                                name="hospital_name"
                                value={locationData.hospital_name}
                                onChange={handleLocationChange}
                                className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white"
                              />
                            </div>
                            <div>
                              <label className="block text-sm font-medium text-slate-400 mb-1">مدير {getHospitalEntityLabel()}</label>
                              <input
                                name="hospital_manager"
                                value={locationData.hospital_manager}
                                onChange={handleLocationChange}
                                className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white"
                              />
                            </div>
                            <div>
                              <label className="block text-sm font-medium text-slate-400 mb-1">اسم المفوض</label>
                              <input
                                name="authorized_person_name"
                                value={locationData.authorized_person_name}
                                onChange={handleLocationChange}
                                className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white"
                              />
                            </div>
                            <div className="md:col-span-2">
                              <label className="block text-sm font-medium text-slate-400 mb-1">العنوان</label>
                              <input
                                name="hospital_address"
                                value={locationData.hospital_address}
                                onChange={handleLocationChange}
                                className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white"
                              />
                            </div>
                            <div>
                              <NeighborhoodSelect
                                name="hospital_neighborhood"
                                value={locationData.hospital_neighborhood}
                                onChange={handleLocationChange}
                                label={`الحي السكني ل${getHospitalEntityLabel()}`}
                              />
                            </div>
                            <div>
                              <label className="block text-sm font-medium text-slate-400 mb-1">المحافظة</label>
                              <select
                                name="hospital_governorate"
                                value={locationData.hospital_governorate || ''}
                                onChange={handleLocationChange}
                                className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white"
                              >
                                <option value="">-- اختر المحافظة --</option>
                                {GOVERNORATES.map((g) => (
                                  <option key={g} value={g}>{g}</option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="block text-sm font-medium text-slate-400 mb-1">رقم الترخيص</label>
                              <input
                                name="hospital_license_number"
                                value={locationData.hospital_license_number}
                                onChange={handleLocationChange}
                                className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white"
                              />
                            </div>
                            <div>
                              <label className="block text-sm font-medium text-slate-400 mb-1">عدد الاسرة</label>
                              <input
                                name="hospital_beds_count"
                                value={locationData.hospital_beds_count}
                                onChange={handleLocationChange}
                                className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white"
                              />
                            </div>
                            <div className="md:col-span-2">
                              <label className="block text-sm font-medium text-slate-400 mb-1">لوكيشن</label>
                              <input
                                name="hospital_location"
                                value={locationData.hospital_location}
                                onChange={handleLocationChange}
                                className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white"
                              />
                            </div>
                          </div>
                        </div>
                      )}
                    </>
                  )}

                  <div>
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold disabled:opacity-50"
                    >
                      {loading ? 'جاري الحفظ...' : selectedLicense ? 'حفظ التعديلات' : 'التسجيل'}
                    </button>
                  </div>
                  </>
                  )}
                </form>
              )}

              {activeTab === 'حسابات عملاء التراخيص' && (
                <div className="space-y-6">
                  <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">التنبيهات</h3>
                  <p className="text-slate-400 text-sm">تنبيهات لأي حاجة متأخرة (استيفاء متأخر + صدور الرخصة بعد أسبوع من اكتمال الاستيفاء)</p>
                  {followUpFetching ? (
                    <p className="text-slate-500 py-4">جاري التحميل...</p>
                  ) : (() => {
                    const recordsWithAlerts = followUpRecordsWithAlerts
                    return recordsWithAlerts.length === 0 ? (
                      <p className="text-slate-500 py-4">لا توجد تنبيهات متأخرة</p>
                    ) : (
                      <div className="space-y-2 max-h-64 overflow-y-auto">
                        {recordsWithAlerts.map((r) => {
                          const alerts = getAlertsForRecord(r)
                          const issueAlert = getLicenseIssueAlertForRecord(r)
                          const ld = normalizeLocationData(r.location_data)
                          const name = getLicenseRecordDisplayName(r)
                          return (
                            <div
                              key={r.id}
                              onClick={() => {
                                setSelectedRecord(r)
                                if ((r.license_type || '') === 'نقل ملكية') setActiveTab('نقل الملكية')
                                else if ((r.license_type || '').startsWith('تعديل رسم هندسي')) setActiveTab('تعديل رسم هندسي')
                                else if ((r.license_type || '') === 'تجديد مدة سريان مخزن') setActiveTab('تجديد مدة سريان مخزن')
                                else setActiveTab('التراخيص')
                              }}
                              className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 hover:bg-rose-500/20 cursor-pointer transition-colors"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-medium text-white">{name}</span>
                                <span className="text-rose-400 text-xs font-bold">{alerts.length + (issueAlert ? 1 : 0)} تحذير</span>
                              </div>
                              {alerts.length > 0 && <p className="text-slate-400 text-sm mt-1">النقص: {alerts.map((a) => a.label).join('، ')}</p>}
                              {issueAlert && (
                                <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2">
                                  <p className="text-amber-200 text-xs">تنبيه: {issueAlert.label} (مستحق منذ {issueAlert.dueDate})</p>
                                  <button
                                    type="button"
                                    onClick={(e) => handleMarkLicenseIssued(r, e)}
                                    className="px-2 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs"
                                  >
                                    تم الصدور
                                  </button>
                                </div>
                              )}
                              <p className="text-slate-500 text-xs mt-1">اضغط لفتح الطلب وتحديث الاستيفاء</p>
                            </div>
                          )
                        })}
                      </div>
                    )
                  })()}

                  <div className="pt-6 border-t border-white/10">
                    <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2 mb-4">العملاء وحساباتهم</h3>
                    {treasuryRejections.length > 0 && (
                      <div className="mb-4 space-y-2">
                        <h4 className="text-sm font-bold text-rose-300">طلبات مالية رُفضت من الماليات</h4>
                        {treasuryRejections.map((rj) => (
                          <div
                            key={rj.id}
                            className="rounded-xl border border-rose-500/40 bg-rose-950/20 p-3 text-sm text-slate-200"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <span className="text-rose-200 font-medium">
                                  {(rj.request_type || rj.type) === 'deposit' ? 'إيداع' : 'سحب'} — {Number(rj.amount || 0).toFixed(2)}
                                </span>
                                {rj.category ? <span className="text-slate-400 mr-2"> — {rj.category}</span> : null}
                                {rj.notes ? <p className="text-slate-500 text-xs mt-1">{rj.notes}</p> : null}
                                <p className="text-rose-100/90 mt-2"><span className="text-slate-400">سبب الرفض: </span>{rj.rejection_reason || '—'}</p>
                                {rj.rejected_at ? <p className="text-slate-500 text-xs mt-1">{new Date(rj.rejected_at).toLocaleString('ar-EG')}</p> : null}
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  dataApi.dismissTreasuryRejection(rj.id)
                                  setTreasuryRejections((prev) => prev.filter((x) => x.id !== rj.id))
                                }}
                                className="shrink-0 px-2 py-1 rounded-lg bg-slate-600/80 hover:bg-slate-500 text-xs text-white"
                              >
                                إخفاء
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    <p className="text-slate-400 text-sm mb-4">اضغط على الطلب لفتح إيداع وسحب من فلوس العميل. أو اضغط «فتح الطلب» للانتقال لصفحة الطلب.</p>
                    {!selectedFinanceRequest ? (
                      <div className="space-y-2 max-h-64 overflow-y-auto mb-6">
                        {followUpFetching ? (
                          <p className="text-slate-500 py-4">جاري التحميل...</p>
                        ) : followUpRecords.length === 0 ? (
                          <p className="text-slate-500 py-4">لا توجد طلبات</p>
                        ) : (
                          paginatedFollowUpRecords.map((r) => {
                            const isLegal = r._followUpSource === 'legal_consultation'
                            const name = isLegal
                              ? ((r.client_name || r.client_data?.client_name || '').trim() || 'بدون اسم')
                              : getLicenseRecordDisplayName(r)
                            const typeLabel = r.license_type || 'استشارات قانونية'
                            const financeReq = { module_key: isLegal ? 'legal_consultation' : 'pharmacy_license', request_id: r.id, customer_name: name, title: typeLabel, _sourceRecord: r }
                            const goToRequestInTab = (e) => {
                              e.stopPropagation()
                              if (isLegal) {
                                setFollowUpLegalRecord(r)
                                setActiveTab('استشارات قانونية')
                              } else {
                                setSelectedRecord(r)
                                if ((r.license_type || '') === 'نقل ملكية') setActiveTab('نقل الملكية')
                                else if ((r.license_type || '').startsWith('تعديل رسم هندسي')) setActiveTab('تعديل رسم هندسي')
                                else if ((r.license_type || '') === 'تجديد مدة سريان مخزن') setActiveTab('تجديد مدة سريان مخزن')
                                else setActiveTab('التراخيص')
                              }
                            }
                            return (
                              <div
                                key={isLegal ? `legal-${r.id}` : r.id}
                                onClick={() => openFinanceRequestDetails(financeReq)}
                                className="p-4 rounded-xl bg-slate-700/30 border border-slate-600/50 hover:bg-cyan-500/20 hover:border-cyan-500/40 cursor-pointer transition-colors"
                              >
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                  <span className="font-medium text-white">{name}</span>
                                  <span className="text-cyan-400 text-xs font-bold">{typeLabel}</span>
                                </div>
                                <div className="flex items-center gap-2 mt-2">
                                  <button type="button" onClick={goToRequestInTab} className="text-xs px-2 py-1 rounded-lg bg-slate-600/70 hover:bg-cyan-600 text-slate-200 hover:text-white">
                                    فتح الطلب
                                  </button>
                                </div>
                                <p className="text-slate-500 text-xs mt-1">اضغط على البطاقة للحساب (إيداع / سحب)</p>
                              </div>
                            )
                          })
                        )}
                      </div>
                    ) : null}
                    {!selectedFinanceRequest && followUpRecords.length > PAGE_SIZE && (
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setFollowUpPage((p) => Math.max(1, p - 1))}
                          disabled={followUpPage <= 1}
                          className="px-3 py-1.5 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 text-slate-200 text-xs disabled:opacity-40"
                        >
                          السابق
                        </button>
                        <span className="text-slate-400 text-xs">
                          صفحة {Math.min(Math.max(1, followUpPage), followUpTotalPages)} من {followUpTotalPages} — إجمالي {followUpRecords.length}
                        </span>
                        <button
                          type="button"
                          onClick={() => setFollowUpPage((p) => Math.min(followUpTotalPages, p + 1))}
                          disabled={followUpPage >= followUpTotalPages}
                          className="px-3 py-1.5 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 text-slate-200 text-xs disabled:opacity-40"
                        >
                          التالي
                        </button>
                      </div>
                    )}
                    <div className="mb-6 rounded-xl bg-slate-800/50 border border-rose-500/30 p-4">
                      <h5 className="text-sm font-bold text-rose-400 mb-2">طلب سحب من الخزنة (غير مرتبط بطلب عميل)</h5>
                      <form onSubmit={handleGeneralWithdrawSubmit} className="flex flex-wrap gap-3 items-end">
                        <input type="number" step="0.01" min="0" value={generalWithdrawForm.amount} onChange={(e) => setGeneralWithdrawForm((p) => ({ ...p, amount: e.target.value }))} required placeholder="المبلغ" className="w-28 px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm" />
                        <input type="text" value={generalWithdrawForm.category} onChange={(e) => setGeneralWithdrawForm((p) => ({ ...p, category: e.target.value }))} required placeholder="السبب / البند" className="w-40 px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm" />
                        <div className="flex gap-2">
                          <label className="flex items-center gap-1 text-slate-300 cursor-pointer text-sm">
                            <input type="radio" name="gen_wd_pm_list" checked={(generalWithdrawForm.payment_method || 'cash') === 'cash'} onChange={() => setGeneralWithdrawForm((p) => ({ ...p, payment_method: 'cash' }))} /> كاش
                          </label>
                          <label className="flex items-center gap-1 text-slate-300 cursor-pointer text-sm">
                            <input type="radio" name="gen_wd_pm_list" checked={(generalWithdrawForm.payment_method || 'cash') === 'bank'} onChange={() => setGeneralWithdrawForm((p) => ({ ...p, payment_method: 'bank' }))} /> بنك
                          </label>
                        </div>
                        <textarea value={generalWithdrawForm.notes} onChange={(e) => setGeneralWithdrawForm((p) => ({ ...p, notes: e.target.value }))} rows={1} placeholder="ملاحظات" className="w-32 px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm" />
                        <button type="submit" className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm">إرسال طلب السحب</button>
                      </form>
                    </div>
                    {selectedFinanceRequest ? (
                      <div className="space-y-4">
                        <button type="button" onClick={() => { setSelectedFinanceRequest(null); setSelectedFinanceDetails(null) }} className="text-cyan-400 hover:text-cyan-300 text-sm">
                          ← رجوع للقائمة
                        </button>
                        <div className="rounded-xl bg-slate-800/50 border border-white/10 p-4">
                          <h4 className="font-bold text-white mb-2">
                            {selectedFinanceDetails?.customer_name ||
                              selectedFinanceRequest.customer_name ||
                              (selectedFinanceRequest._sourceRecord && selectedFinanceRequest.module_key !== 'legal_consultation'
                                ? getLicenseRecordDisplayName(selectedFinanceRequest._sourceRecord)
                                : '') ||
                              'بدون اسم'}
                          </h4>
                          <p className="text-slate-400 text-sm">{selectedFinanceDetails?.title || selectedFinanceRequest.title || '-'}</p>
                          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-3 text-sm">
                            <span className="text-slate-400">السعر:</span>
                            <span className="text-white">{Number(selectedFinanceDetails?.price || selectedFinanceRequest.price || 0).toFixed(2)}</span>
                            <span className="text-slate-400">المدفوع:</span>
                            <span className="text-emerald-400">{Number(selectedFinanceDetails?.paid_amount || selectedFinanceRequest.paid_amount || 0).toFixed(2)}</span>
                            <span className="text-slate-400">المتبقي للدفع:</span>
                            <span className="text-amber-400">{Number(selectedFinanceDetails?.remaining_amount || selectedFinanceRequest.remaining_amount || 0).toFixed(2)}</span>
                            <span className="text-slate-400">فلوس العميل المتبقية عندنا:</span>
                            <span className="text-cyan-400">{Number(selectedFinanceDetails?.client_money_remaining_with_us ?? financeRequestTransactions?.totals?.client_money_remaining_with_us ?? 0).toFixed(2)}</span>
                          </div>
                          <p className="text-slate-300 text-sm mt-3">العميل متبقي من فلوسه عندنا: {Number(selectedFinanceDetails?.client_money_remaining_with_us ?? financeRequestTransactions?.totals?.client_money_remaining_with_us ?? 0).toFixed(2)} | اتصرف منها: {Number(financeRequestTransactions?.totals?.total_expenses || 0).toFixed(2)} | الباقي: {Number(selectedFinanceDetails?.client_money_remaining_with_us ?? financeRequestTransactions?.totals?.client_money_remaining_with_us ?? 0).toFixed(2)}</p>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="rounded-xl bg-slate-800/50 border border-white/10 p-4">
                            <h5 className="text-sm font-bold text-emerald-400 mb-2">إضافة سداد</h5>
                            <form onSubmit={handleAddFinancePayment} className="space-y-2">
                              <input type="number" step="0.01" min="0" value={financePaymentForm.amount} onChange={(e) => setFinancePaymentForm((p) => ({ ...p, amount: e.target.value }))} required placeholder="المبلغ" className="w-full px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm" />
                              <input type="date" value={financePaymentForm.payment_date} onChange={(e) => setFinancePaymentForm((p) => ({ ...p, payment_date: e.target.value }))} className="w-full px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm" />
                              <div className="flex gap-3">
                                <label className="flex items-center gap-1 text-slate-400 text-sm cursor-pointer">
                                  <input type="radio" name="fin_payment_method" checked={(financePaymentForm.payment_method || 'cash') === 'cash'} onChange={() => setFinancePaymentForm((p) => ({ ...p, payment_method: 'cash' }))} /> نقدي
                                </label>
                                <label className="flex items-center gap-1 text-slate-400 text-sm cursor-pointer">
                                  <input type="radio" name="fin_payment_method" checked={(financePaymentForm.payment_method || 'cash') === 'bank'} onChange={() => setFinancePaymentForm((p) => ({ ...p, payment_method: 'bank' }))} /> بنك
                                </label>
                              </div>
                              <button type="submit" disabled={treasurySubmitLoading} className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm disabled:opacity-50">إضافة سداد</button>
                            </form>
                          </div>
                          <div className="rounded-xl bg-slate-800/50 border border-white/10 p-4">
                            <h5 className="text-sm font-bold text-amber-400 mb-2">إضافة مصروف (من فلوس العميل)</h5>
                            <form onSubmit={handleAddFinanceExpense} className="space-y-2">
                              <input type="number" step="0.01" min="0" value={financeExpenseForm.amount} onChange={(e) => setFinanceExpenseForm((p) => ({ ...p, amount: e.target.value }))} required placeholder="المبلغ" className="w-full px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm" />
                              <input type="text" value={financeExpenseForm.expense_item} onChange={(e) => setFinanceExpenseForm((p) => ({ ...p, expense_item: e.target.value }))} required placeholder="البند" className="w-full px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm" />
                              <input type="date" value={financeExpenseForm.expense_date} onChange={(e) => setFinanceExpenseForm((p) => ({ ...p, expense_date: e.target.value }))} className="w-full px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm" />
                              <div className="flex gap-3 text-sm">
                                <span className="text-slate-400">الخصم من:</span>
                                <label className="flex items-center gap-1 text-slate-300 cursor-pointer">
                                  <input type="radio" name="exp_pm" checked={(financeExpenseForm.payment_method || 'cash') === 'cash'} onChange={() => setFinanceExpenseForm((p) => ({ ...p, payment_method: 'cash' }))} /> كاش
                                </label>
                                <label className="flex items-center gap-1 text-slate-300 cursor-pointer">
                                  <input type="radio" name="exp_pm" checked={(financeExpenseForm.payment_method || 'cash') === 'bank'} onChange={() => setFinanceExpenseForm((p) => ({ ...p, payment_method: 'bank' }))} /> حساب بنكي
                                </label>
                              </div>
                              <button type="submit" disabled={treasurySubmitLoading} className="w-full py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-sm disabled:opacity-50">إضافة مصروف</button>
                            </form>
                            <p className="text-slate-500 text-xs mt-1">الخصم من الخزنة يحتاج موافقة من الماليات</p>
                          </div>
                        </div>

                        <div className="rounded-xl bg-slate-800/50 border border-white/10 p-4">
                          <h5 className="text-sm font-bold text-slate-300 mb-2">سجل الحركات</h5>
                          <div className="space-y-1 max-h-48 overflow-y-auto text-sm">
                            {[...(financeRequestTransactions?.payments || []).map((p) => ({ ...p, _type: 'payment' })), ...(financeRequestTransactions?.expenses || []).map((e) => ({ ...e, _type: 'expense' }))]
                              .sort((a, b) => (b.payment_date || b.expense_date || b.created_at || '').localeCompare(a.payment_date || a.expense_date || a.created_at || ''))
                              .map((item) => item._type === 'payment' ? (
                                <div key={`p-${item.id}`} className="py-1.5 flex justify-between text-emerald-400/90">
                                  <span>سداد: {Number(item.amount || 0).toFixed(2)} — {item.payment_date || '-'} — {item.payment_method === 'bank' ? 'بنك' : 'كاش'}</span>
                                </div>
                              ) : (
                                <div key={`e-${item.id}`} className="py-1.5 flex justify-between text-amber-400/90">
                                  <span>مصروف: {Number(item.amount || 0).toFixed(2)} — {item.expense_item || '-'} — {item.expense_date || '-'}</span>
                                </div>
                              ))}
                            {((financeRequestTransactions?.payments?.length || 0) + (financeRequestTransactions?.expenses?.length || 0)) === 0 && (
                              <p className="text-slate-500 py-2">لا توجد حركات</p>
                            )}
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              )}

              {activeTab === 'نقل الملكية' && (
                <>
                  {transferKind === null ? (
                    <div className="space-y-6">
                      <p className="text-slate-300 font-medium">اختر نوع نقل الملكية:</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <button
                          type="button"
                          onClick={() => setTransferKind('صيدلية')}
                          className="p-6 rounded-xl border-2 border-cyan-500/50 bg-slate-800/50 hover:bg-cyan-500/20 hover:border-cyan-400 text-right transition-all"
                        >
                          <span className="text-xl font-bold text-cyan-200">صيدلية</span>
                          <p className="text-sm text-slate-400 mt-1">نقل ملكية صيدلية</p>
                        </button>
                        <button
                          type="button"
                          onClick={() => setTransferKind('مخزن')}
                          className="p-6 rounded-xl border-2 border-cyan-500/50 bg-slate-800/50 hover:bg-cyan-500/20 hover:border-cyan-400 text-right transition-all"
                        >
                          <span className="text-xl font-bold text-cyan-200">مخزن</span>
                          <p className="text-sm text-slate-400 mt-1">نقل ملكية مخزن أدوية</p>
                        </button>
                      </div>
                    </div>
                  ) : transferKind === 'صيدلية' ? (
                <form
                  onSubmit={selectedLicense?.license_type === 'نقل ملكية' ? handleTransferUpdate : handleTransferRegister}
                  className="space-y-6"
                >
                  <div className="flex justify-end">
                    <button type="button" onClick={() => setTransferKind(null)} className="text-sm text-slate-400 hover:text-cyan-300">تغيير النوع (صيدلية / مخزن)</button>
                  </div>
                  <CollapsibleSection title="بيانات العميل" defaultOpen>
                  <div className="space-y-4">
                      <div>
                        <AutoCompleteInput
                          label="اسم العميل"
                          name="client_name"
                          value={transferData.client_name}
                          onChange={(val) => setTransferData((p) => ({ ...p, client_name: val }))}
                          onSearch={(q) => dataApi.getCustomers(q, true, branchFilter)}
                          onSelect={(c) => setTransferData((p) => ({ ...p, client_name: c.client_name || '', client_address: c.address || '', national_id: c.national_id || '', client_phone: c.phone || '', client_email: c.email || '', client_job: c.job || '', client_role: c.client_classification || '' }))}
                          displayField="client_name"
                          subField="phone"
                          customerServiceHistory={{ phone: transferData.client_phone, nationalId: transferData.national_id, branch: branchFilter }}
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">وظيفة العميل</label>
                        <input name="client_job" value={transferData.client_job} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">عنوان العميل</label>
                        <input name="client_address" value={transferData.client_address} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">تليفون العميل<span className="text-red-500 text-xs mr-0.5">*</span></label>
                        <input name="client_phone" value={transferData.client_phone} onChange={handleTransferChange} required className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">الرقم القومي</label>
                        <input name="national_id" value={transferData.national_id} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div className="flex items-center gap-2">
                        <input name="tasaheel" type="checkbox" checked={transferData.tasaheel} onChange={handleTransferChange} className="rounded" />
                        <label className="text-sm text-slate-400">تساهيل</label>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">البريد الالكتروني (account)</label>
                        <input name="client_email" type="email" value={transferData.client_email} onChange={handleTransferChange} placeholder="البريد الالكتروني (account)" className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">صفة العميل</label>
                        <input name="client_role" value={transferData.client_role} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">حالة الطلب</label>
                        <input name="order_status" value={transferData.order_status} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">سعر الخدمة</label>
                          <input name="service_price" type="number" step="1" value={transferData.service_price} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">مصاريف الخدمة</label>
                          <input name="service_expenses" type="number" step="1" value={transferData.service_expenses} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-cyan-300 mb-1">الصافي (سعر الطلب)</label>
                          <input type="number" step="1" value={calcNetAmount(transferData.service_price, transferData.service_expenses)} readOnly className="w-full px-4 py-2 rounded-xl bg-slate-800/70 border border-cyan-700/40 text-cyan-200" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">المبلغ المدفوع</label>
                          <input name="amount_paid" type="number" step="1" value={transferData.amount_paid} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">الموعد المقترح لانهاء الخدمة</label>
                        <input name="proposed_end_date" type="date" value={transferData.proposed_end_date || ''} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <TimestampedNotesBlock
                          label="ملاحظات"
                          entries={transferData.notes_log}
                          draftValue={transferNotesDraft}
                          onDraftChange={setTransferNotesDraft}
                          onRemoveNote={handleTransferPharmacyNoteRemove}
                          disabled={loading}
                        />
                      </div>
                  </div>
                  </CollapsibleSection>

                  <CollapsibleSection title="بيانات المنشأة" defaultOpen={false}>
                  <div className="space-y-4">
                      <div>
                        <AutoCompleteInput
                          label="اسم المنشأة"
                          name="establishment_name"
                          value={transferData.establishment_name}
                          onChange={(val) => setTransferData((p) => ({ ...p, establishment_name: val }))}
                          onSearch={(q) => dataApi.getEstablishments(q, true)}
                          onSelect={(e) => setTransferData((p) => ({
                            ...p,
                            establishment_name: e.establishment_name || '',
                            establishment_address: e.address || '',
                            establishment_neighborhood: e.neighborhood || '',
                            license_number: e.license_number || '',
                            license_date: e.license_date || '',
                            establishment_status: e.establishment_status || '',
                          }))}
                          displayField="establishment_name"
                          subField="address"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">العنوان</label>
                        <input name="establishment_address" value={transferData.establishment_address} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <NeighborhoodSelect name="establishment_neighborhood" value={transferData.establishment_neighborhood} onChange={handleTransferChange} />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">حالة المنشأة</label>
                        <input name="establishment_status" value={transferData.establishment_status} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">نوع المنشأة</label>
                        <select name="establishment_type" value={transferData.establishment_type} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white">
                          <option value="">-- اختر النوع --</option>
                          {establishmentTypes.map((t) => (
                            <option key={t} value={t}>{t}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <AutoCompleteInput
                          label="اسم الصاحب"
                          name="owner_name"
                          value={transferData.owner_name}
                          onChange={(val) => setTransferData((p) => ({ ...p, owner_name: val }))}
                          onSearch={(q) => dataApi.getCustomers(q, true, branchFilter)}
                          onSelect={(c) => setTransferData((p) => ({ ...p, owner_name: c.client_name || '' }))}
                          displayField="client_name"
                          subField="phone"
                          customerServiceHistory={{
                            phone: transferData.client_phone,
                            nationalId: transferData.national_id,
                            branch: branchFilter,
                          }}
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">مالك العقار</label>
                        <input name="property_owner" value={transferData.property_owner} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">الترخيص</label>
                        <div className="flex gap-2">
                          <input name="license_number" value={transferData.license_number} onChange={handleTransferChange} className="flex-1 px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          <input name="license_date" type="date" value={transferData.license_date || ''} onChange={handleTransferChange} className="flex-1 px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">النقابة الفرعية</label>
                        <input name="sub_syndicate" value={transferData.sub_syndicate} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">حيازة المحل</label>
                        <input name="shop_possession" value={transferData.shop_possession} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">لوكيشن</label>
                        <input name="location_link" value={transferData.location_link} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                  </div>

                  <div className="border-t border-slate-600/50 pt-6">
                    <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2 mb-4">استيفاء</h3>
                    <div className="space-y-4">
                      {getOrderedFulfillmentItems('transfer_pharmacy', fulfillmentDocs.map((doc) => ({ key: doc, label: doc }))).map(({ key: doc, label }, idx, arr) => {
                        const images = (() => {
                          const val = transferData.fulfillment_images?.[doc]
                          if (Array.isArray(val)) return val
                          if (val) return [val]
                          return []
                        })()
                        return (
                          <div key={doc} className="flex flex-wrap items-start gap-3 p-3 rounded-xl bg-slate-800/50 border border-slate-600/30">
                            <label className="flex items-center gap-2 cursor-pointer shrink-0">
                              <input
                                type="checkbox"
                                checked={transferData.fulfillment?.[doc] || false}
                                onChange={(e) =>
                                  setTransferData((p) => ({
                                    ...p,
                                    fulfillment: { ...p.fulfillment, [doc]: e.target.checked },
                                  }))
                                }
                                className="rounded accent-cyan-500"
                              />
                              <span className="text-slate-300 text-sm">{label}</span>
                            </label>
                            <div className="shrink-0 min-w-[180px]">
                              <label className="block text-[11px] text-slate-400 mb-1">تاريخ الحصول على المستند</label>
                              <input
                                name={`${doc}_document_date`}
                                type="date"
                                value={transferData[`${doc}_document_date`] || ''}
                                onChange={handleTransferChange}
                                className="w-full px-2 py-1 rounded bg-slate-700/50 border border-slate-600/50 text-white text-xs"
                              />
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button type="button" onClick={() => moveFulfillmentItem('transfer_pharmacy', arr, idx, idx - 1)} disabled={idx === 0} className="px-2 py-1 rounded bg-slate-700/60 text-xs text-slate-200 disabled:opacity-30">↑</button>
                              <button type="button" onClick={() => moveFulfillmentItem('transfer_pharmacy', arr, idx, idx + 1)} disabled={idx === arr.length - 1} className="px-2 py-1 rounded bg-slate-700/60 text-xs text-slate-200 disabled:opacity-30">↓</button>
                            </div>
                            <div className="flex-1 min-w-[200px]">
                              <input
                                type="file"
                                accept="image/*"
                                multiple
                                onChange={(e) => {
                                  const files = Array.from(e.target.files || [])
                                  if (!files.length) return
                                  let completed = 0
                                  const results = new Array(files.length)
                                  files.forEach((file, i) => {
                                    const reader = new FileReader()
                                    reader.onload = () => {
                                      results[i] = reader.result
                                      completed++
                                      if (completed === files.length) {
                                        setTransferData((p) => {
                                          const existing = (() => {
                                            const v = p.fulfillment_images?.[doc]
                                            return Array.isArray(v) ? v : (v ? [v] : [])
                                          })()
                                          return {
                                            ...p,
                                            fulfillment_images: { ...p.fulfillment_images, [doc]: [...existing, ...results] },
                                          }
                                        })
                                      }
                                    }
                                    reader.readAsDataURL(file)
                                  })
                                  e.target.value = ''
                                }}
                                className="w-full px-3 py-1.5 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm file:mr-2 file:rounded file:border-0 file:bg-cyan-600 file:px-2 file:py-1 file:text-white file:text-xs file:cursor-pointer"
                              />
                              <p className="text-slate-500 text-xs mt-1">يمكنك رفع أكثر من صورة</p>
                              {images.length > 0 && (
                                <div className="mt-2 flex flex-wrap gap-2">
                                  {images.map((src, idx) => (
                                    <div key={idx} className="relative">
                                      <a href={src} target="_blank" rel="noopener noreferrer" className="block cursor-pointer" title="اضغط لفتح الصورة">
                                        <img src={src} alt={`${label} ${idx + 1}`} className="rounded-lg max-h-20 object-cover border border-slate-600/50 hover:opacity-90" />
                                      </a>
                                      <button type="button" onClick={() => setTransferData((p) => {
                                        const v = p.fulfillment_images?.[doc]
                                        const arr = Array.isArray(v) ? v : (v ? [v] : [])
                                        return {
                                          ...p,
                                          fulfillment_images: { ...p.fulfillment_images, [doc]: arr.filter((_, i) => i !== idx) },
                                        }
                                      })} className="absolute -top-1 -right-1 bg-rose-500 text-white rounded-full w-5 h-5 text-xs leading-none hover:bg-rose-600">×</button>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                  </CollapsibleSection>

                  <CollapsibleSection title="بيانات البائع" defaultOpen={false}>
                  <div className="space-y-4">
                      <div>
                        <AutoCompleteInput
                          label="اسم الصاحب"
                          name="seller_name"
                          value={transferData.seller_name}
                          onChange={(val) => setTransferData((p) => ({ ...p, seller_name: val }))}
                          onSearch={(q) => dataApi.getCustomers(q, true, branchFilter)}
                          onSelect={(c) => setTransferData((p) => ({
                            ...p,
                            seller_name: c.client_name || '',
                            seller_address: c.address || '',
                            seller_national_id: c.national_id || '',
                            seller_mobile: c.phone || '',
                            seller_email: c.email || '',
                            seller_general_reg: c.general_syndicate_registration || '',
                            seller_sub_reg: c.branch_syndicate_registration || '',
                            seller_graduation: c.graduation_year || '',
                          }))}
                          displayField="client_name"
                          subField="phone"
                          customerServiceHistory={{
                            phone: transferData.seller_mobile,
                            nationalId: transferData.seller_national_id,
                            branch: branchFilter,
                          }}
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">عنوان الصاحب</label>
                        <input name="seller_address" value={transferData.seller_address} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">رقم قومي للصاحب</label>
                        <input name="seller_national_id" value={transferData.seller_national_id} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">رقم القيد العام</label>
                          <input name="seller_general_reg" value={transferData.seller_general_reg} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">رقم القيد الفرعي</label>
                          <input name="seller_sub_reg" value={transferData.seller_sub_reg} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">رقم الموبايل</label>
                        <input name="seller_mobile" value={transferData.seller_mobile} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">ملكيات اخرى</label>
                        <input name="seller_other_props" value={transferData.seller_other_props} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">سنة التخرج</label>
                        <input name="seller_graduation" value={transferData.seller_graduation} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">البريد الالكتروني (account)</label>
                        <input name="seller_email" type="email" value={transferData.seller_email} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                  </div>
                  </CollapsibleSection>

                  <CollapsibleSection title="بيانات المشتري" defaultOpen={false}>
                  <div className="space-y-4">
                      <div>
                        <AutoCompleteInput
                          label="اسم المشتري"
                          name="buyer_name"
                          value={transferData.buyer_name}
                          onChange={(val) => setTransferData((p) => ({ ...p, buyer_name: val }))}
                          onSearch={(q) => dataApi.getCustomers(q, true, branchFilter)}
                          onSelect={(c) => setTransferData((p) => ({
                            ...p,
                            buyer_name: c.client_name || '',
                            buyer_address: c.address || '',
                            buyer_national_id: c.national_id || '',
                            buyer_mobile: c.phone || '',
                            buyer_email: c.email || '',
                            buyer_general_reg: c.general_syndicate_registration || '',
                            buyer_sub_reg: c.branch_syndicate_registration || '',
                            buyer_graduation: c.graduation_year || '',
                          }))}
                          displayField="client_name"
                          subField="phone"
                          customerServiceHistory={{
                            phone: transferData.buyer_mobile,
                            nationalId: transferData.buyer_national_id,
                            branch: branchFilter,
                          }}
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">عنوان المشتري</label>
                        <input name="buyer_address" value={transferData.buyer_address} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">الرقم القومي للمشتري</label>
                        <input name="buyer_national_id" value={transferData.buyer_national_id} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">رقم القيد العام</label>
                          <input name="buyer_general_reg" value={transferData.buyer_general_reg} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">رقم القيد الفرعي</label>
                          <input name="buyer_sub_reg" value={transferData.buyer_sub_reg} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">رقم الموبايل</label>
                        <input name="buyer_mobile" value={transferData.buyer_mobile} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">ملكيات اخرى</label>
                        <input name="buyer_other_props" value={transferData.buyer_other_props} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">سنة التخرج</label>
                        <input name="buyer_graduation" value={transferData.buyer_graduation} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">البريد الالكتروني (account)</label>
                        <input name="buyer_email" type="email" value={transferData.buyer_email} onChange={handleTransferChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div className="flex items-center gap-2">
                        <input name="buyer_tasaheel" type="checkbox" checked={transferData.buyer_tasaheel} onChange={handleTransferChange} className="rounded" />
                        <label className="text-sm text-slate-400">تساهيل</label>
                      </div>
                  </div>
                  </CollapsibleSection>

                  <div className="pt-6 border-t border-slate-600/50">
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold disabled:opacity-50"
                    >
                      {loading ? 'جاري الحفظ...' : (selectedLicense?.license_type === 'نقل ملكية' ? 'حفظ التعديلات' : 'التسجيل')}
                    </button>
                  </div>
                </form>
                  ) : (
                <form onSubmit={selectedLicense?.license_type === 'نقل ملكية' ? handleTransferUpdate : handleTransferRegister} className="space-y-6">
                  <div className="flex justify-end">
                    <button type="button" onClick={() => setTransferKind(null)} className="text-sm text-slate-400 hover:text-cyan-300">تغيير النوع (صيدلية / مخزن)</button>
                  </div>
                  <CollapsibleSection title="بيانات صاحب الرخصة" defaultOpen>
                    <div className="space-y-4">
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">اسم صاحب الرخصة <span className="text-red-400">*</span></label>
                        <input name="client_name" value={transferWarehouseData.client_name} onChange={handleTransferWarehouseChange} required className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">الرقم القومي</label>
                        <input name="client_national_id" value={transferWarehouseData.client_national_id} onChange={handleTransferWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">البريد الالكتروني (account)</label>
                        <input name="client_email" type="email" value={transferWarehouseData.client_email} onChange={handleTransferWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">العنوان</label>
                        <input name="client_address" value={transferWarehouseData.client_address} onChange={handleTransferWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">تليفون صاحب الرخصة <span className="text-red-400">*</span></label>
                          <input name="client_mobile" value={transferWarehouseData.client_mobile} onChange={handleTransferWarehouseChange} required className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">سعر الخدمة</label>
                          <input name="service_price" type="number" value={transferWarehouseData.service_price} onChange={handleTransferWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">مصاريف الخدمة</label>
                          <input name="service_expenses" type="number" value={transferWarehouseData.service_expenses} onChange={handleTransferWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-cyan-300 mb-1">الصافي (سعر الطلب)</label>
                          <input type="number" value={calcNetAmount(transferWarehouseData.service_price, transferWarehouseData.service_expenses)} readOnly className="w-full px-4 py-2 rounded-xl bg-slate-800/70 border border-cyan-700/40 text-cyan-200" />
                        </div>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">المبلغ المدفوع</label>
                          <input name="amount_paid" type="number" value={transferWarehouseData.amount_paid} onChange={handleTransferWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">الموعد المقترح لانهاء الخدمة</label>
                          <input name="proposed_end_date" type="date" value={transferWarehouseData.proposed_end_date || ''} onChange={handleTransferWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                      </div>
                      <div>
                        <TimestampedNotesBlock
                          label="ملاحظات"
                          entries={transferWarehouseData.notes_log}
                          draftValue={transferWarehouseNotesDraft}
                          onDraftChange={setTransferWarehouseNotesDraft}
                          onRemoveNote={handleTransferWarehouseNoteRemove}
                          disabled={loading}
                        />
                      </div>
                    </div>
                  </CollapsibleSection>
                  <CollapsibleSection title="بيانات المحل (مخزن)" defaultOpen={false}>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">مساحة المحل</label>
                        <input name="shop_area" value={transferWarehouseData.shop_area} onChange={handleTransferWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">اسم المخزن</label>
                        <input name="warehouse_name" value={transferWarehouseData.warehouse_name} onChange={handleTransferWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">ارتفاع المحل</label>
                        <input name="shop_height" value={transferWarehouseData.shop_height} onChange={handleTransferWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">العنوان</label>
                        <input name="shop_address" value={transferWarehouseData.shop_address} onChange={handleTransferWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">عدد الادوار</label>
                        <input name="floors_count" value={transferWarehouseData.floors_count} onChange={handleTransferWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <NeighborhoodSelect name="neighborhood" value={transferWarehouseData.neighborhood} onChange={handleTransferWarehouseChange} label="الحي السكني" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">حالة المحل</label>
                        <input name="shop_condition" value={transferWarehouseData.shop_condition} onChange={handleTransferWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">ترخيص العقار</label>
                        <input name="property_license" value={transferWarehouseData.property_license} onChange={handleTransferWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">حيازة المحل</label>
                        <input name="shop_possession" value={transferWarehouseData.shop_possession} onChange={handleTransferWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">مالك العقار</label>
                        <input name="property_owner" value={transferWarehouseData.property_owner} onChange={handleTransferWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">لوكيشن</label>
                        <input name="location_link" value={transferWarehouseData.location_link} onChange={handleTransferWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <TimestampedNotesBlock
                          label="ملاحظات إضافية (الموقع)"
                          entries={transferWarehouseData.location_notes_log}
                          draftValue={transferWarehouseLocationNotesDraft}
                          onDraftChange={setTransferWarehouseLocationNotesDraft}
                          onRemoveNote={handleTransferWarehouseLocationNoteRemove}
                          disabled={loading}
                        />
                      </div>
                    </div>
                  </CollapsibleSection>
                  <CollapsibleSection title="استيفاء (نقل ملكية مخزن)" defaultOpen={false}>
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-1">تاريخ ارسال المظروف</label>
                      <input name="envelope_send_date" type="date" value={transferWarehouseData.envelope_send_date || ''} onChange={handleTransferWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                    </div>
                    <div className="space-y-4 mt-4">
                      {getOrderedFulfillmentItems('transfer_warehouse', [
                        { key: 'warehouse_fulfillment_possession_document', label: 'سند الحيازة', imagesKey: 'warehouse_fulfillment_possession_document_images' },
                        { key: 'warehouse_fulfillment_electricity', label: 'ايصال كهرباء', imagesKey: 'warehouse_fulfillment_electricity_images' },
                        { key: 'warehouse_fulfillment_water', label: 'ايصال مياه', imagesKey: 'warehouse_fulfillment_water_images' },
                        { key: 'warehouse_fulfillment_civil_defense', label: 'شهادة الدفاع والحماية المدنية', imagesKey: 'warehouse_fulfillment_civil_defense_images' },
                        { key: 'transfer_warehouse_fulfillment_waiver_contract', label: 'عقد جدك للتنازل عن الرخصة', imagesKey: 'transfer_warehouse_fulfillment_waiver_contract_images' },
                        { key: 'warehouse_fulfillment_central_certificate', label: 'شهادة مركزية لتسجيل مدير', imagesKey: 'warehouse_fulfillment_central_certificate_images' },
                        { key: 'warehouse_fulfillment_license_approval', label: 'اقرار بموافقة صاحب طلب الترخيص', imagesKey: 'warehouse_fulfillment_license_approval_images' },
                        { key: 'warehouse_fulfillment_manager_national_id', label: 'صورة الرقم القومي للمدير', imagesKey: 'warehouse_fulfillment_manager_national_id_images' },
                        { key: 'warehouse_fulfillment_manager_syndicate_card', label: 'صورة كارنية النقابة للمدير', imagesKey: 'warehouse_fulfillment_manager_syndicate_card_images' },
                        { key: 'warehouse_fulfillment_professional_license', label: 'صورة ترخيص مزاولة المهنة', imagesKey: 'warehouse_fulfillment_professional_license_images' },
                        { key: 'warehouse_fulfillment_distribution_scope', label: 'طلب من الصاحب لتحديد نطاق التوزيع', imagesKey: 'warehouse_fulfillment_distribution_scope_images' },
                        { key: 'warehouse_fulfillment_gsdp', label: 'شهادة GSDP', imagesKey: 'warehouse_fulfillment_gsdp_images' },
                        { key: 'warehouse_fulfillment_transport_license', label: 'صورة من رخصة سيارة النقل', imagesKey: 'warehouse_fulfillment_transport_license_images' },
                        { key: 'warehouse_fulfillment_companies_tax_card', label: 'للشركات بطاقة ضريبية', imagesKey: 'warehouse_fulfillment_companies_tax_card_images' },
                        { key: 'warehouse_fulfillment_companies_commercial_registry', label: 'للشركات سجل تجاري', imagesKey: 'warehouse_fulfillment_companies_commercial_registry_images' },
                        { key: 'warehouse_fulfillment_companies_board_authorization', label: 'للشركات تفويض رئيس مجلس الادارة بصدور الرخصة بأسم المفوض', imagesKey: 'warehouse_fulfillment_companies_board_authorization_images' },
                        { key: 'warehouse_fulfillment_tasaheel_authorization', label: 'توكيل تساهيل', imagesKey: 'warehouse_fulfillment_tasaheel_authorization_images' },
                      ]).map(({ key, label, imagesKey }, idx, arr) => {
                        const images = Array.isArray(transferWarehouseData[imagesKey]) ? transferWarehouseData[imagesKey] : []
                        return (
                          <div key={key} className="flex flex-wrap items-start gap-3 p-3 rounded-xl bg-slate-800/50 border border-slate-600/30">
                            <label className="flex items-center gap-2 cursor-pointer shrink-0">
                              <input name={key} type="checkbox" checked={!!transferWarehouseData[key]} onChange={handleTransferWarehouseChange} className="rounded accent-cyan-500" />
                              <span className="text-slate-300 text-sm">{label}</span>
                            </label>
                            <div className="shrink-0 min-w-[180px]">
                              <label className="block text-[11px] text-slate-400 mb-1">تاريخ الحصول على المستند</label>
                              <input
                                name={`${key}_document_date`}
                                type="date"
                                value={transferWarehouseData[`${key}_document_date`] || ''}
                                onChange={handleTransferWarehouseChange}
                                className="w-full px-2 py-1 rounded bg-slate-700/50 border border-slate-600/50 text-white text-xs"
                              />
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button type="button" onClick={() => moveFulfillmentItem('transfer_warehouse', arr, idx, idx - 1)} disabled={idx === 0} className="px-2 py-1 rounded bg-slate-700/60 text-xs text-slate-200 disabled:opacity-30">↑</button>
                              <button type="button" onClick={() => moveFulfillmentItem('transfer_warehouse', arr, idx, idx + 1)} disabled={idx === arr.length - 1} className="px-2 py-1 rounded bg-slate-700/60 text-xs text-slate-200 disabled:opacity-30">↓</button>
                            </div>
                            <div className="flex-1 min-w-[200px]">
                              <input
                                type="file"
                                accept="image/*"
                                multiple
                                onChange={(e) => {
                                  const files = Array.from(e.target.files || [])
                                  if (!files.length) return
                                  let completed = 0
                                  const results = new Array(files.length)
                                  files.forEach((file, i) => {
                                    const reader = new FileReader()
                                    reader.onload = () => {
                                      results[i] = reader.result
                                      completed++
                                      if (completed === files.length) {
                                        setTransferWarehouseData((prev) => ({
                                          ...prev,
                                          [imagesKey]: [...(Array.isArray(prev[imagesKey]) ? prev[imagesKey] : []), ...results],
                                        }))
                                      }
                                    }
                                    reader.readAsDataURL(file)
                                  })
                                  e.target.value = ''
                                }}
                                className="w-full px-3 py-1.5 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm file:mr-2 file:rounded file:border-0 file:bg-cyan-600 file:px-2 file:py-1 file:text-white file:text-xs file:cursor-pointer"
                              />
                              {images.length > 0 && (
                                <div className="mt-2 flex flex-wrap gap-2">
                                  {images.map((src, idx) => (
                                    <div key={idx} className="relative">
                                      <a href={src} target="_blank" rel="noopener noreferrer" className="block cursor-pointer" title="اضغط لفتح الصورة">
                                        <img src={src} alt={`${label} ${idx + 1}`} className="rounded-lg max-h-20 object-cover border border-slate-600/50 hover:opacity-90" />
                                      </a>
                                      <button type="button" onClick={() => setTransferWarehouseData((prev) => ({
                                        ...prev,
                                        [imagesKey]: (prev[imagesKey] || []).filter((_, i) => i !== idx),
                                      }))} className="absolute -top-1 -right-1 bg-rose-500 text-white rounded-full w-5 h-5 text-xs leading-none hover:bg-rose-600">×</button>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </CollapsibleSection>
                  <CollapsibleSection title="بيانات المشتري" defaultOpen={false}>
                    <div className="space-y-4">
                      <div>
                        <AutoCompleteInput
                          label="اسم المشتري"
                          name="buyer_name"
                          value={transferWarehouseData.buyer_name}
                          onChange={(val) => setTransferWarehouseData((p) => ({ ...p, buyer_name: val }))}
                          onSearch={(q) => dataApi.getCustomers(q, true, branchFilter)}
                          onSelect={(c) => setTransferWarehouseData((p) => ({
                            ...p,
                            buyer_name: c.client_name || '',
                            buyer_address: c.address || '',
                            buyer_national_id: c.national_id || '',
                            buyer_mobile: c.phone || '',
                            buyer_email: c.email || '',
                            buyer_general_reg: c.general_syndicate_registration || '',
                            buyer_sub_reg: c.branch_syndicate_registration || '',
                            buyer_graduation: c.graduation_year || '',
                          }))}
                          displayField="client_name"
                          subField="phone"
                          customerServiceHistory={{
                            phone: transferWarehouseData.buyer_mobile,
                            nationalId: transferWarehouseData.buyer_national_id,
                            branch: branchFilter,
                          }}
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">عنوان المشتري</label>
                        <input name="buyer_address" value={transferWarehouseData.buyer_address} onChange={handleTransferWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">الرقم القومي للمشتري</label>
                        <input name="buyer_national_id" value={transferWarehouseData.buyer_national_id} onChange={handleTransferWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">رقم القيد العام</label>
                          <input name="buyer_general_reg" value={transferWarehouseData.buyer_general_reg} onChange={handleTransferWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">رقم القيد الفرعي</label>
                          <input name="buyer_sub_reg" value={transferWarehouseData.buyer_sub_reg} onChange={handleTransferWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">رقم الموبايل</label>
                        <input name="buyer_mobile" value={transferWarehouseData.buyer_mobile} onChange={handleTransferWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">البريد الالكتروني (account)</label>
                        <input name="buyer_email" type="email" value={transferWarehouseData.buyer_email} onChange={handleTransferWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div className="flex items-center gap-2">
                        <input name="buyer_tasaheel" type="checkbox" checked={!!transferWarehouseData.buyer_tasaheel} onChange={handleTransferWarehouseChange} className="rounded" />
                        <label className="text-sm text-slate-400">تساهيل</label>
                      </div>
                    </div>
                  </CollapsibleSection>
                  <div className="pt-6 border-t border-slate-600/50">
                    <button type="submit" disabled={loading} className="w-full py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold disabled:opacity-50">
                      {loading ? 'جاري الحفظ...' : (selectedLicense?.license_type === 'نقل ملكية' ? 'حفظ التعديلات' : 'التسجيل')}
                    </button>
                  </div>
                </form>
                  )}
                </>
              )}

              {activeTab === 'تجديد مدة سريان مخزن' && (
                <form onSubmit={selectedLicense?.license_type === 'تجديد مدة سريان مخزن' ? handleRenewalWarehouseUpdate : handleRenewalWarehouseRegister} className="space-y-6">
                  <CollapsibleSection title="بيانات العميل" defaultOpen>
                    <div className="space-y-4">
                      <div>
                        <AutoCompleteInput
                          label="اسم العميل"
                          name="client_name"
                          value={renewalWarehouseData.client_name}
                          onChange={(val) => setRenewalWarehouseData((p) => ({ ...p, client_name: val }))}
                          onSearch={(q) => dataApi.getCustomers(q, true, branchFilter)}
                          onSelect={(c) => setRenewalWarehouseData((p) => ({
                            ...p,
                            client_name: c.client_name || '',
                            client_address: c.address || '',
                            client_national_id: c.national_id || '',
                            client_mobile: c.phone || '',
                            client_email: c.email || '',
                          }))}
                          displayField="client_name"
                          subField="phone"
                          customerServiceHistory={{ phone: renewalWarehouseData.client_mobile, nationalId: renewalWarehouseData.client_national_id, branch: branchFilter }}
                          required
                        />
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">تليفون العميل <span className="text-red-400">*</span></label>
                          <input name="client_mobile" value={renewalWarehouseData.client_mobile} onChange={handleRenewalWarehouseChange} required className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">سعر الخدمة</label>
                          <input name="service_value" type="number" value={renewalWarehouseData.service_value} onChange={handleRenewalWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">مصاريف الخدمة</label>
                          <input name="service_expenses" type="number" value={renewalWarehouseData.service_expenses} onChange={handleRenewalWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-cyan-300 mb-1">الصافي (سعر الطلب)</label>
                          <input type="number" value={calcNetAmount(renewalWarehouseData.service_value, renewalWarehouseData.service_expenses)} readOnly className="w-full px-4 py-2 rounded-xl bg-slate-800/70 border border-cyan-700/40 text-cyan-200" />
                        </div>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">المبلغ المدفوع</label>
                          <input name="amount_paid" type="number" value={renewalWarehouseData.amount_paid} onChange={handleRenewalWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">الموعد المقترح لانهاء الخدمة</label>
                          <input name="proposed_end_date" type="date" value={renewalWarehouseData.proposed_end_date || ''} onChange={handleRenewalWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                      </div>
                      <div>
                        <TimestampedNotesBlock
                          label="ملاحظات"
                          entries={renewalWarehouseData.notes_log}
                          draftValue={renewalNotesDraft}
                          onDraftChange={setRenewalNotesDraft}
                          onRemoveNote={handleRenewalWarehouseNoteRemove}
                          disabled={loading}
                        />
                      </div>
                    </div>
                  </CollapsibleSection>
                  <CollapsibleSection title="بيانات صاحب الرخصة" defaultOpen={false}>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="md:col-span-2">
                        <AutoCompleteInput
                          label="اسم صاحب الرخصة"
                          name="owner_name"
                          value={renewalWarehouseData.owner_name}
                          onChange={(val) => setRenewalWarehouseData((p) => ({ ...p, owner_name: val }))}
                          onSearch={(q) => dataApi.getCustomers(q, true, branchFilter)}
                          onSelect={(c) => setRenewalWarehouseData((p) => ({
                            ...p,
                            owner_name: c.client_name || '',
                            owner_address: c.address || '',
                            owner_national_id: c.national_id || '',
                            owner_mobile: c.phone || '',
                            owner_email: c.email || '',
                          }))}
                          displayField="client_name"
                          subField="phone"
                          customerServiceHistory={{
                            phone: renewalWarehouseData.owner_mobile,
                            nationalId: renewalWarehouseData.owner_national_id,
                            branch: branchFilter,
                          }}
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">الرقم القومي</label>
                        <input name="owner_national_id" value={renewalWarehouseData.owner_national_id} onChange={handleRenewalWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">العنوان</label>
                        <input name="owner_address" value={renewalWarehouseData.owner_address} onChange={handleRenewalWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">تليفون صاحب الرخصة</label>
                        <input name="owner_mobile" value={renewalWarehouseData.owner_mobile} onChange={handleRenewalWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">البريد الالكتروني (account)</label>
                        <input name="owner_email" type="email" value={renewalWarehouseData.owner_email} onChange={handleRenewalWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                    </div>
                  </CollapsibleSection>
                  <CollapsibleSection title="بيانات المحل (مخزن)" defaultOpen={false}>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">مساحة المحل</label>
                        <input name="shop_area" value={renewalWarehouseData.shop_area} onChange={handleRenewalWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <AutoCompleteInput
                          label="اسم المخزن"
                          name="warehouse_name"
                          value={renewalWarehouseData.warehouse_name}
                          onChange={(val) => setRenewalWarehouseData((p) => ({ ...p, warehouse_name: val }))}
                          onSearch={(q) => dataApi.getEstablishments(q, true)}
                          onSelect={(e) => setRenewalWarehouseData((p) => ({
                            ...p,
                            warehouse_name: e.establishment_name || '',
                            shop_address: e.address || '',
                            neighborhood: e.neighborhood || '',
                          }))}
                          displayField="establishment_name"
                          subField="address"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">ارتفاع المحل</label>
                        <input name="shop_height" value={renewalWarehouseData.shop_height} onChange={handleRenewalWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">العنوان</label>
                        <input name="shop_address" value={renewalWarehouseData.shop_address} onChange={handleRenewalWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">عدد الادوار</label>
                        <input name="floors_count" value={renewalWarehouseData.floors_count} onChange={handleRenewalWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <NeighborhoodSelect name="neighborhood" value={renewalWarehouseData.neighborhood} onChange={handleRenewalWarehouseChange} label="الحي السكني" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">حالة المحل</label>
                        <input name="shop_condition" value={renewalWarehouseData.shop_condition} onChange={handleRenewalWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">ترخيص العقار</label>
                        <input name="property_license" value={renewalWarehouseData.property_license} onChange={handleRenewalWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">حيازة المحل</label>
                        <input name="shop_possession" value={renewalWarehouseData.shop_possession} onChange={handleRenewalWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">مالك العقار</label>
                        <input name="property_owner" value={renewalWarehouseData.property_owner} onChange={handleRenewalWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-400 mb-1">لوكيشن</label>
                        <input name="location_link" value={renewalWarehouseData.location_link} onChange={handleRenewalWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                      </div>
                      <div>
                        <TimestampedNotesBlock
                          label="ملاحظات إضافية (الموقع)"
                          entries={renewalWarehouseData.location_notes_log}
                          draftValue={renewalLocationNotesDraft}
                          onDraftChange={setRenewalLocationNotesDraft}
                          onRemoveNote={handleRenewalWarehouseLocationNoteRemove}
                          disabled={loading}
                        />
                      </div>
                    </div>
                  </CollapsibleSection>
                  <CollapsibleSection title="استيفاء (تجديد مدة سريان مخزن)" defaultOpen>
                    <div>
                      <label className="block text-sm font-medium text-slate-400 mb-1">تاريخ ارسال المظروف</label>
                      <input name="envelope_send_date" type="date" value={renewalWarehouseData.envelope_send_date || ''} onChange={handleRenewalWarehouseChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                    </div>
                    <div className="space-y-4 mt-4">
                      {getOrderedFulfillmentItems('renewal_warehouse', [
                        { key: 'renewal_fulfillment_gsdp', label: 'GSDP', imagesKey: 'renewal_fulfillment_gsdp_images' },
                        { key: 'renewal_fulfillment_vehicle_license', label: 'صورة رخصة السياره', imagesKey: 'renewal_fulfillment_vehicle_license_images' },
                        { key: 'renewal_fulfillment_commercial_registry', label: 'سجل تجاري للشركات', imagesKey: 'renewal_fulfillment_commercial_registry_images' },
                        { key: 'renewal_fulfillment_tax_card', label: 'بطاقة ضريبية للشركات', imagesKey: 'renewal_fulfillment_tax_card_images' },
                        { key: 'renewal_fulfillment_manager_national_id', label: 'رقم قومي للمدير', imagesKey: 'renewal_fulfillment_manager_national_id_images' },
                        { key: 'renewal_fulfillment_manager_card', label: 'كارنيه المدير', imagesKey: 'renewal_fulfillment_manager_card_images' },
                        { key: 'renewal_fulfillment_manager_professional_license', label: 'ترخيص مزاولة المهنة للمدير', imagesKey: 'renewal_fulfillment_manager_professional_license_images' },
                        { key: 'renewal_fulfillment_possession_document', label: 'سند حيازة', imagesKey: 'renewal_fulfillment_possession_document_images' },
                        { key: 'renewal_fulfillment_original_license', label: 'اصل الرخصة', imagesKey: 'renewal_fulfillment_original_license_images' },
                        { key: 'renewal_fulfillment_tasaheel_authorization', label: 'توكيل تساهيل', imagesKey: 'renewal_fulfillment_tasaheel_authorization_images' },
                      ]).map(({ key, label, imagesKey }, idx, arr) => {
                        const images = Array.isArray(renewalWarehouseData[imagesKey]) ? renewalWarehouseData[imagesKey] : []
                        return (
                          <div key={key} className="flex flex-wrap items-start gap-3 p-3 rounded-xl bg-slate-800/50 border border-slate-600/30">
                            <label className="flex items-center gap-2 cursor-pointer shrink-0">
                              <input name={key} type="checkbox" checked={!!renewalWarehouseData[key]} onChange={handleRenewalWarehouseChange} className="rounded accent-cyan-500" />
                              <span className="text-slate-300 text-sm">{label}</span>
                            </label>
                            <div className="shrink-0 min-w-[180px]">
                              <label className="block text-[11px] text-slate-400 mb-1">تاريخ الحصول على المستند</label>
                              <input
                                name={`${key}_document_date`}
                                type="date"
                                value={renewalWarehouseData[`${key}_document_date`] || ''}
                                onChange={handleRenewalWarehouseChange}
                                className="w-full px-2 py-1 rounded bg-slate-700/50 border border-slate-600/50 text-white text-xs"
                              />
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button type="button" onClick={() => moveFulfillmentItem('renewal_warehouse', arr, idx, idx - 1)} disabled={idx === 0} className="px-2 py-1 rounded bg-slate-700/60 text-xs text-slate-200 disabled:opacity-30">↑</button>
                              <button type="button" onClick={() => moveFulfillmentItem('renewal_warehouse', arr, idx, idx + 1)} disabled={idx === arr.length - 1} className="px-2 py-1 rounded bg-slate-700/60 text-xs text-slate-200 disabled:opacity-30">↓</button>
                            </div>
                            <div className="flex-1 min-w-[200px]">
                              <input
                                type="file"
                                accept="image/*"
                                multiple
                                onChange={(e) => {
                                  const files = Array.from(e.target.files || [])
                                  if (!files.length) return
                                  let completed = 0
                                  const results = new Array(files.length)
                                  files.forEach((file, i) => {
                                    const reader = new FileReader()
                                    reader.onload = () => {
                                      results[i] = reader.result
                                      completed++
                                      if (completed === files.length) {
                                        setRenewalWarehouseData((prev) => ({
                                          ...prev,
                                          [imagesKey]: [...(Array.isArray(prev[imagesKey]) ? prev[imagesKey] : []), ...results],
                                        }))
                                      }
                                    }
                                    reader.readAsDataURL(file)
                                  })
                                  e.target.value = ''
                                }}
                                className="w-full px-3 py-1.5 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm file:mr-2 file:rounded file:border-0 file:bg-cyan-600 file:px-2 file:py-1 file:text-white file:text-xs file:cursor-pointer"
                              />
                              {images.length > 0 && (
                                <div className="mt-2 flex flex-wrap gap-2">
                                  {images.map((src, idx) => (
                                    <div key={idx} className="relative">
                                      <a href={src} target="_blank" rel="noopener noreferrer" className="block cursor-pointer" title="اضغط لفتح الصورة">
                                        <img src={src} alt={`${label} ${idx + 1}`} className="rounded-lg max-h-20 object-cover border border-slate-600/50 hover:opacity-90" />
                                      </a>
                                      <button type="button" onClick={() => setRenewalWarehouseData((prev) => ({
                                        ...prev,
                                        [imagesKey]: (prev[imagesKey] || []).filter((_, i) => i !== idx),
                                      }))} className="absolute -top-1 -right-1 bg-rose-500 text-white rounded-full w-5 h-5 text-xs leading-none hover:bg-rose-600">×</button>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </CollapsibleSection>
                  <div className="pt-6 border-t border-slate-600/50">
                    <button type="submit" disabled={loading} className="w-full py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold disabled:opacity-50">
                      {loading ? 'جاري الحفظ...' : (selectedLicense?.license_type === 'تجديد مدة سريان مخزن' ? 'حفظ التعديلات' : 'التسجيل')}
                    </button>
                  </div>
                </form>
              )}

              {activeTab === 'تعديل رسم هندسي' && (
                <div className="space-y-6">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setAreasMode(areasMode === 'internal' ? null : 'internal')}
                      className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                        areasMode === 'internal' ? 'bg-cyan-500/30 text-cyan-200 border border-cyan-500/50' : 'bg-slate-600/70 hover:bg-slate-600 text-slate-300'
                      }`}
                    >
                      تعديل داخلي
                    </button>
                    <button
                      type="button"
                      onClick={() => setAreasMode(areasMode === 'add' ? null : 'add')}
                      className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                        areasMode === 'add' ? 'bg-cyan-500/30 text-cyan-200 border border-cyan-500/50' : 'bg-slate-600/70 hover:bg-slate-600 text-slate-300'
                      }`}
                    >
                      إضافة
                    </button>
                    <button
                      type="button"
                      onClick={() => setAreasMode(areasMode === 'delete' ? null : 'delete')}
                      className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                        areasMode === 'delete' ? 'bg-cyan-500/30 text-cyan-200 border border-cyan-500/50' : 'bg-slate-600/70 hover:bg-slate-600 text-slate-300'
                      }`}
                    >
                      حذف
                    </button>
                  </div>

                  {(areasMode === 'add' || areasMode === 'internal') && (
                    <form className="space-y-6" onSubmit={selectedLicense && isAreasLicenseType(selectedLicense.license_type) ? handleAreasUpdate : handleAreasRegister}>
                      <div className="space-y-4">
                        <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">بيانات العميل</h3>
                        <div>
                          <AutoCompleteInput
                            label="اسم العميل"
                            name="client_name"
                            value={areasData.client_name}
                            onChange={(val) => setAreasData((p) => ({ ...p, client_name: val }))}
                            onSearch={(q) => dataApi.getCustomers(q, true, branchFilter)}
                            onSelect={(c) => setAreasData((p) => ({ ...p, client_name: c.client_name || '', client_address: c.address || '', national_id: c.national_id || '', client_phone: c.phone || '', client_email: c.email || '', client_job: c.job || '', client_role: c.client_classification || '' }))}
                            displayField="client_name"
                            subField="phone"
                            customerServiceHistory={{ phone: areasData.client_phone, nationalId: areasData.national_id, branch: branchFilter }}
                            required
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">وظيفة العميل</label>
                          <input name="client_job" value={areasData.client_job} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">عنوان العميل</label>
                          <input name="client_address" value={areasData.client_address} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">البريد الالكتروني (account)</label>
                          <input name="client_email" type="email" value={areasData.client_email} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">الرقم القومي</label>
                          <input name="national_id" value={areasData.national_id} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">تليفون العميل<span className="text-red-500 text-xs mr-0.5">*</span></label>
                          <input name="client_phone" value={areasData.client_phone} onChange={handleAreasChange} required className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-sm font-medium text-slate-400 mb-1">سعر الخدمة</label>
                            <input name="service_price" type="number" step="1" value={areasData.service_price} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-slate-400 mb-1">مصاريف الخدمة</label>
                            <input name="service_expenses" type="number" step="1" value={areasData.service_expenses} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-cyan-300 mb-1">الصافي (سعر الطلب)</label>
                            <input type="number" step="1" value={calcNetAmount(areasData.service_price, areasData.service_expenses)} readOnly className="w-full px-4 py-2 rounded-xl bg-slate-800/70 border border-cyan-700/40 text-cyan-200" />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-slate-400 mb-1">المبلغ المدفوع</label>
                            <input name="amount_paid" type="number" step="1" value={areasData.amount_paid} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          </div>
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">حالة الطلب</label>
                          <input name="order_status" value={areasData.order_status} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">صفة العميل</label>
                          <input name="client_role" value={areasData.client_role} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">الموعد المقترح لتنفيذ الخدمة</label>
                          <input name="proposed_end_date" type="date" value={areasData.proposed_end_date || ''} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div className="flex items-center gap-2">
                          <input name="tasaheel" type="checkbox" checked={areasData.tasaheel} onChange={handleAreasChange} className="rounded" />
                          <label className="text-sm text-slate-400">تساهيل</label>
                        </div>
                        <div>
                          <TimestampedNotesBlock
                            label="ملاحظات"
                            entries={areasData.notes_log}
                            draftValue={areasNotesDraft}
                            onDraftChange={setAreasNotesDraft}
                            onRemoveNote={handleAreasNoteRemove}
                            disabled={loading}
                          />
                        </div>
                      </div>

                      <div className="space-y-4 border-t border-slate-600/50 pt-6">
                        <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">بيانات المنشأة</h3>
                        <div>
                          <AutoCompleteInput
                            label="اسم المنشأة"
                            name="establishment_name"
                            value={areasData.establishment_name}
                            onChange={(val) => setAreasData((p) => ({ ...p, establishment_name: val }))}
                            onSearch={(q) => dataApi.getEstablishments(q, true)}
                            onSelect={(e) => setAreasData((p) => ({
                              ...p,
                              establishment_name: e.establishment_name || '',
                              establishment_address: e.address || '',
                              establishment_neighborhood: e.neighborhood || '',
                              license_number: e.license_number || '',
                              establishment_status: e.establishment_status || '',
                            }))}
                            displayField="establishment_name"
                            subField="address"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">العنوان</label>
                          <input name="establishment_address" value={areasData.establishment_address} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <NeighborhoodSelect name="establishment_neighborhood" value={areasData.establishment_neighborhood} onChange={handleAreasChange} />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">حالة المنشأة</label>
                          <input name="establishment_status" value={areasData.establishment_status} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <AutoCompleteInput
                            label="اسم الصاحب"
                            name="owner_name"
                            value={areasData.owner_name}
                            onChange={(val) => setAreasData((p) => ({ ...p, owner_name: val }))}
                            onSearch={(q) => dataApi.getCustomers(q, true, branchFilter)}
                            onSelect={(c) => setAreasData((p) => ({ ...p, owner_name: c.client_name || '' }))}
                            displayField="client_name"
                            subField="phone"
                            customerServiceHistory={{
                              phone: areasData.client_phone,
                              nationalId: areasData.national_id,
                              branch: branchFilter,
                            }}
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">الترخيص</label>
                          <input name="license_number" value={areasData.license_number} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">المساحة الحالية</label>
                          <input name="current_area" value={areasData.current_area} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">ترخيص العقار</label>
                          <input name="property_license" value={areasData.property_license} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div className="border-t border-slate-600/50 pt-6">
                          <h4 className="text-md font-medium text-cyan-200/90 mb-3">المستندات</h4>
                          <div className="space-y-4">
                            {getOrderedFulfillmentItems('engineering_drawing', [
                              { key: 'license_photo', label: 'اصل الرخصة', imgKey: 'license_photo_image' },
                              { key: 'engineering_drawing', label: 'الرسم الهندسي الجديد معتمد', imgKey: 'engineering_drawing_image' },
                              { key: 'old_engineering_drawing', label: 'صورة من الرسم الهندسي القديم', imgKey: 'old_engineering_drawing_image' },
                              { key: 'tawkeel_tasaheel', label: 'توكيل تساهيل', imgKey: 'tawkeel_tasaheel_image' },
                            ]).map(({ key, label, imgKey }, idx, arr) => (
                              <div key={key} className="flex flex-wrap items-start gap-3 p-3 rounded-xl bg-slate-800/50 border border-slate-600/30">
                                <label className="flex items-center gap-2 cursor-pointer shrink-0">
                                  <input name={key} type="checkbox" checked={!!areasData[key]} onChange={handleAreasChange} className="rounded w-4 h-4 accent-cyan-500" />
                                  <span className="text-slate-300 text-sm">{label}</span>
                                </label>
                                <div className="shrink-0 min-w-[180px]">
                                  <label className="block text-[11px] text-slate-400 mb-1">تاريخ الحصول على المستند</label>
                                  <input
                                    name={`${key}_document_date`}
                                    type="date"
                                    value={areasData[`${key}_document_date`] || ''}
                                    onChange={handleAreasChange}
                                    className="w-full px-2 py-1 rounded bg-slate-700/50 border border-slate-600/50 text-white text-xs"
                                  />
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button type="button" onClick={() => moveFulfillmentItem('engineering_drawing', arr, idx, idx - 1)} disabled={idx === 0} className="px-2 py-1 rounded bg-slate-700/60 text-xs text-slate-200 disabled:opacity-30">↑</button>
                                  <button type="button" onClick={() => moveFulfillmentItem('engineering_drawing', arr, idx, idx + 1)} disabled={idx === arr.length - 1} className="px-2 py-1 rounded bg-slate-700/60 text-xs text-slate-200 disabled:opacity-30">↓</button>
                                </div>
                                <div className="flex-1 min-w-[200px]">
                                  <input
                                    type="file"
                                    accept="image/*"
                                    onChange={(e) => {
                                      const file = e.target.files?.[0]
                                      if (!file) return
                                      const reader = new FileReader()
                                      reader.onload = () => setAreasData((prev) => ({ ...prev, [imgKey]: reader.result }))
                                      reader.readAsDataURL(file)
                                    }}
                                    className="w-full px-3 py-1.5 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm file:mr-2 file:rounded file:border-0 file:bg-cyan-600 file:px-2 file:py-1 file:text-white file:text-xs file:cursor-pointer"
                                  />
                                  {areasData[imgKey] && (
                                    <div className="mt-2 flex items-center gap-2">
                                      <a href={areasData[imgKey]} target="_blank" rel="noopener noreferrer" className="block cursor-pointer" title="اضغط لفتح الصورة">
                                        <img src={areasData[imgKey]} alt={label} className="rounded-lg max-h-20 object-cover border border-slate-600/50 hover:opacity-90" />
                                      </a>
                                      <button type="button" onClick={() => setAreasData((prev) => ({ ...prev, [imgKey]: '' }))} className="text-rose-400 text-xs hover:underline">إزالة</button>
                                    </div>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">{areasMode === 'internal' ? 'التعديل المطلوب' : 'المساحة المراد اضافتها'}</label>
                          <input name="area_to_add" value={areasData.area_to_add} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">ارتفاع الصيدلية</label>
                          <input name="pharmacy_height" value={areasData.pharmacy_height} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">لوكيشن</label>
                          <input name="location_link" value={areasData.location_link} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div className="flex items-center gap-2">
                          <input name="modify_pharmacy_door" type="checkbox" checked={areasData.modify_pharmacy_door} onChange={handleAreasChange} className="rounded" />
                          <label className="text-sm text-slate-400">تعديل باب الصيدلية</label>
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">مستقطعات يومية (مبلغ)</label>
                          <input
                            name="daily_withholding"
                            type="number"
                            min="0"
                            step="0.01"
                            value={areasData.daily_withholding}
                            onChange={handleAreasChange}
                            className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white"
                            placeholder="0"
                          />
                          <p className="text-xs text-slate-500 mt-1">يُسجَّل في الماليات ولا يُحسب كإيداع خزنة</p>
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">سبب المستقطعات</label>
                          <textarea
                            name="daily_withholding_reason"
                            value={areasData.daily_withholding_reason}
                            onChange={handleAreasChange}
                            rows={2}
                            className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white"
                            placeholder="سبب الخصم..."
                          />
                        </div>
                      </div>

                      <div className="pt-6 border-t border-slate-600/50">
                        <button type="submit" disabled={loading} className="w-full py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold disabled:opacity-50">
                          {loading ? 'جاري الحفظ...' : (selectedLicense && isAreasLicenseType(selectedLicense.license_type) ? 'حفظ التعديلات' : 'التسجيل')}
                        </button>
                      </div>
                    </form>
                  )}

                  {areasMode === 'delete' && (
                    <form className="space-y-6" onSubmit={selectedLicense && isAreasLicenseType(selectedLicense.license_type) ? handleAreasUpdate : handleAreasRegister}>
                      <div className="space-y-4">
                        <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">بيانات العميل</h3>
                        <div>
                          <AutoCompleteInput
                            label="اسم العميل"
                            name="client_name"
                            value={areasData.client_name}
                            onChange={(val) => setAreasData((p) => ({ ...p, client_name: val }))}
                            onSearch={(q) => dataApi.getCustomers(q, true, branchFilter)}
                            onSelect={(c) => setAreasData((p) => ({ ...p, client_name: c.client_name || '', client_address: c.address || '', national_id: c.national_id || '', client_phone: c.phone || '', client_email: c.email || '', client_job: c.job || '', client_role: c.client_classification || '' }))}
                            displayField="client_name"
                            subField="phone"
                            customerServiceHistory={{ phone: areasData.client_phone, nationalId: areasData.national_id, branch: branchFilter }}
                            required
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">وظيفة العميل</label>
                          <input name="client_job" value={areasData.client_job} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">عنوان العميل</label>
                          <input name="client_address" value={areasData.client_address} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">البريد الالكتروني (account)</label>
                          <input name="client_email" type="email" value={areasData.client_email} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">الرقم القومي</label>
                          <input name="national_id" value={areasData.national_id} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">تليفون العميل<span className="text-red-500 text-xs mr-0.5">*</span></label>
                          <input name="client_phone" value={areasData.client_phone} onChange={handleAreasChange} required className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-sm font-medium text-slate-400 mb-1">سعر الخدمة</label>
                            <input name="service_price" type="number" step="1" value={areasData.service_price} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-slate-400 mb-1">مصاريف الخدمة</label>
                            <input name="service_expenses" type="number" step="1" value={areasData.service_expenses} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-cyan-300 mb-1">الصافي (سعر الطلب)</label>
                            <input type="number" step="1" value={calcNetAmount(areasData.service_price, areasData.service_expenses)} readOnly className="w-full px-4 py-2 rounded-xl bg-slate-800/70 border border-cyan-700/40 text-cyan-200" />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-slate-400 mb-1">المبلغ المدفوع</label>
                            <input name="amount_paid" type="number" step="1" value={areasData.amount_paid} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                          </div>
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">حالة الطلب</label>
                          <input name="order_status" value={areasData.order_status} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">صفة العميل</label>
                          <input name="client_role" value={areasData.client_role} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">الموعد المقترح لتنفيذ الخدمة</label>
                          <input name="proposed_end_date" type="date" value={areasData.proposed_end_date || ''} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div className="flex items-center gap-2">
                          <input name="tasaheel" type="checkbox" checked={areasData.tasaheel} onChange={handleAreasChange} className="rounded" />
                          <label className="text-sm text-slate-400">تساهيل</label>
                        </div>
                        <div>
                          <TimestampedNotesBlock
                            label="ملاحظات"
                            entries={areasData.notes_log}
                            draftValue={areasNotesDraft}
                            onDraftChange={setAreasNotesDraft}
                            onRemoveNote={handleAreasNoteRemove}
                            disabled={loading}
                          />
                        </div>
                      </div>

                      <div className="space-y-4 border-t border-slate-600/50 pt-6">
                        <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">بيانات المنشأة</h3>
                        <div>
                          <AutoCompleteInput
                            label="اسم المنشأة"
                            name="establishment_name"
                            value={areasData.establishment_name}
                            onChange={(val) => setAreasData((p) => ({ ...p, establishment_name: val }))}
                            onSearch={(q) => dataApi.getEstablishments(q, true)}
                            onSelect={(e) => setAreasData((p) => ({
                              ...p,
                              establishment_name: e.establishment_name || '',
                              establishment_address: e.address || '',
                              establishment_neighborhood: e.neighborhood || '',
                              license_number: e.license_number || '',
                              establishment_status: e.establishment_status || '',
                            }))}
                            displayField="establishment_name"
                            subField="address"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">العنوان</label>
                          <input name="establishment_address" value={areasData.establishment_address} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <NeighborhoodSelect name="establishment_neighborhood" value={areasData.establishment_neighborhood} onChange={handleAreasChange} />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">حالة المنشأة</label>
                          <input name="establishment_status" value={areasData.establishment_status} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <AutoCompleteInput
                            label="اسم الصاحب"
                            name="owner_name"
                            value={areasData.owner_name}
                            onChange={(val) => setAreasData((p) => ({ ...p, owner_name: val }))}
                            onSearch={(q) => dataApi.getCustomers(q, true, branchFilter)}
                            onSelect={(c) => setAreasData((p) => ({ ...p, owner_name: c.client_name || '' }))}
                            displayField="client_name"
                            subField="phone"
                            customerServiceHistory={{
                              phone: areasData.client_phone,
                              nationalId: areasData.national_id,
                              branch: branchFilter,
                            }}
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">الترخيص</label>
                          <input name="license_number" value={areasData.license_number} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">المساحة الحالية</label>
                          <input name="current_area" value={areasData.current_area} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">ترخيص العقار</label>
                          <input name="property_license" value={areasData.property_license} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">المساحة المراد حذفها</label>
                          <input name="area_to_delete" value={areasData.area_to_delete} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">ارتفاع الصيدلية</label>
                          <input name="pharmacy_height" value={areasData.pharmacy_height} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">لوكيشن</label>
                          <input name="location_link" value={areasData.location_link} onChange={handleAreasChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                        </div>
                        <div className="border-t border-slate-600/50 pt-6">
                          <h4 className="text-md font-medium text-cyan-200/90 mb-3">المستندات</h4>
                          <div className="space-y-4">
                            {getOrderedFulfillmentItems('engineering_drawing', [
                              { key: 'license_photo', label: 'صورة الرخصة', imgKey: 'license_photo_image' },
                              { key: 'engineering_drawing', label: 'الرسم الهندسي', imgKey: 'engineering_drawing_image' },
                              { key: 'tawkeel_tasaheel', label: 'توكيل تساهيل', imgKey: 'tawkeel_tasaheel_image' },
                            ]).map(({ key, label, imgKey }, idx, arr) => (
                              <div key={key} className="flex flex-wrap items-start gap-3 p-3 rounded-xl bg-slate-800/50 border border-slate-600/30">
                                <label className="flex items-center gap-2 cursor-pointer shrink-0">
                                  <input name={key} type="checkbox" checked={!!areasData[key]} onChange={handleAreasChange} className="rounded w-4 h-4 accent-cyan-500" />
                                  <span className="text-slate-300 text-sm">{label}</span>
                                </label>
                                <div className="shrink-0 min-w-[180px]">
                                  <label className="block text-[11px] text-slate-400 mb-1">تاريخ الحصول على المستند</label>
                                  <input
                                    name={`${key}_document_date`}
                                    type="date"
                                    value={areasData[`${key}_document_date`] || ''}
                                    onChange={handleAreasChange}
                                    className="w-full px-2 py-1 rounded bg-slate-700/50 border border-slate-600/50 text-white text-xs"
                                  />
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button type="button" onClick={() => moveFulfillmentItem('engineering_drawing', arr, idx, idx - 1)} disabled={idx === 0} className="px-2 py-1 rounded bg-slate-700/60 text-xs text-slate-200 disabled:opacity-30">↑</button>
                                  <button type="button" onClick={() => moveFulfillmentItem('engineering_drawing', arr, idx, idx + 1)} disabled={idx === arr.length - 1} className="px-2 py-1 rounded bg-slate-700/60 text-xs text-slate-200 disabled:opacity-30">↓</button>
                                </div>
                                <div className="flex-1 min-w-[200px]">
                                  <input
                                    type="file"
                                    accept="image/*"
                                    onChange={(e) => {
                                      const file = e.target.files?.[0]
                                      if (!file) return
                                      const reader = new FileReader()
                                      reader.onload = () => setAreasData((prev) => ({ ...prev, [imgKey]: reader.result }))
                                      reader.readAsDataURL(file)
                                    }}
                                    className="w-full px-3 py-1.5 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm file:mr-2 file:rounded file:border-0 file:bg-cyan-600 file:px-2 file:py-1 file:text-white file:text-xs file:cursor-pointer"
                                  />
                                  {areasData[imgKey] && (
                                    <div className="mt-2 flex items-center gap-2">
                                      <a href={areasData[imgKey]} target="_blank" rel="noopener noreferrer" className="block cursor-pointer" title="اضغط لفتح الصورة">
                                        <img src={areasData[imgKey]} alt={label} className="rounded-lg max-h-20 object-cover border border-slate-600/50 hover:opacity-90" />
                                      </a>
                                      <button type="button" onClick={() => setAreasData((prev) => ({ ...prev, [imgKey]: '' }))} className="text-rose-400 text-xs hover:underline">إزالة</button>
                                    </div>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <input name="modify_pharmacy_door" type="checkbox" checked={areasData.modify_pharmacy_door} onChange={handleAreasChange} className="rounded" />
                          <label className="text-sm text-slate-400">تعديل باب الصيدلية</label>
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">مستقطعات يومية (مبلغ)</label>
                          <input
                            name="daily_withholding"
                            type="number"
                            min="0"
                            step="0.01"
                            value={areasData.daily_withholding}
                            onChange={handleAreasChange}
                            className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white"
                            placeholder="0"
                          />
                          <p className="text-xs text-slate-500 mt-1">يُسجَّل في الماليات ولا يُحسب كإيداع خزنة</p>
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-slate-400 mb-1">سبب المستقطعات</label>
                          <textarea
                            name="daily_withholding_reason"
                            value={areasData.daily_withholding_reason}
                            onChange={handleAreasChange}
                            rows={2}
                            className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white"
                            placeholder="سبب الخصم..."
                          />
                        </div>
                      </div>

                      <div className="pt-6 border-t border-slate-600/50">
                        <button type="submit" disabled={loading} className="w-full py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold disabled:opacity-50">
                          {loading ? 'جاري الحفظ...' : (selectedLicense && isAreasLicenseType(selectedLicense.license_type) ? 'حفظ التعديلات' : 'التسجيل')}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}

              {activeTab !== 'التراخيص' && activeTab !== 'حسابات عملاء التراخيص' && activeTab !== 'نقل الملكية' && activeTab !== 'تعديل رسم هندسي' && activeTab !== 'تجديد مدة سريان مخزن' && activeTab !== 'استشارات قانونية' && (
                <div className="text-center py-12 text-slate-500">
                  <p>هذا القسم قيد التطوير</p>
                  <p className="text-sm mt-2">{activeTab}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      <ConfirmDialog
        open={confirmOpen}
        message={confirmMessage}
        onConfirm={() => { setConfirmOpen(false); if (confirmAction) confirmAction() }}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  )
}

export default PharmacyLicenses
