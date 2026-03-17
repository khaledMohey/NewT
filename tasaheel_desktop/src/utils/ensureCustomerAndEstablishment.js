/**
 * تسجيل تلقائي للعميل في قائمة العملاء والمنشأة في قائمة المنشآت عند الحفظ من طلبات/عروض التسويق.
 * إذا كان الاسم موجوداً بالفعل لا يتم إنشاء تكرار.
 */
import * as dataApi from '../api/dataApi'

export async function ensureCustomerExists({
  name,
  phone,
  address,
  nationalId,
  email,
  job,
  clientClassification,
  branchFilter,
}) {
  const trimmedName = (name || '').trim()
  if (!trimmedName) return
  try {
    const result = await dataApi.getCustomers(trimmedName, true, branchFilter, { limit: 1, offset: 0, paginated: true })
    const items = result?.items || result || []
    const exists = items.some((c) => (c.client_name || '').trim() === trimmedName)
    if (exists) return
  } catch {
    // ignore
  }
  try {
    await dataApi.createCustomer({
      client_name: trimmedName,
      phone: (phone || '').trim(),
      email: (email || '').trim(),
      address: (address || '').trim(),
      national_id: (nationalId || '').trim(),
      job: (job || '').trim(),
      client_classification: (clientClassification || '').trim(),
      neighborhood: '',
      region: '',
      area1: '',
      area2: '',
      professional_license: '',
      general_syndicate_registration: '',
      branch_syndicate: '',
      branch_syndicate_registration: '',
      graduation_year: '',
      appointment_position: '',
      manager_record_before: false,
      tasaheel_client: false,
      intrusion_committee: false,
      notes: '',
      total_amount: 0,
      paid_amount: 0,
    })
  } catch {
    // don't block save
  }
}

export async function ensureEstablishmentExists({
  name,
  address,
  neighborhood,
  status,
  ownerName,
  licenseNumber,
  establishmentType = 'صيدلية',
  branchFilter,
  location,
}) {
  const trimmedName = (name || '').trim()
  if (!trimmedName) return
  try {
    const list = await dataApi.getEstablishments(trimmedName, true, branchFilter)
    const exists = (list || []).some((e) => (e.establishment_name || '').trim() === trimmedName)
    if (exists) return
  } catch {
    // ignore
  }
  try {
    await dataApi.createEstablishment({
      establishment_name: trimmedName,
      establishment_type: establishmentType || 'صيدلية',
      establishment_status: (status || '').trim(),
      address: (address || '').trim(),
      neighborhood: (neighborhood || '').trim(),
      license_holder: (ownerName || '').trim(),
      license_number: (licenseNumber || '').trim(),
      establishment_manager: (ownerName || '').trim(),
      location: (location || '').trim(),
      property_owner: '',
      shop_possession: '',
      license_date: '',
      status_date: '',
      management_registration_date: '',
      notes: '',
      clients_count: 0,
      tasaheel_client: false,
    })
  } catch {
    // don't block save
  }
}
