// The papers each licence type has to collect, shared by the request forms and the client statement.
import { hasFulfillmentFiles } from './fulfillmentFiles'

export const WAREHOUSE_DOCS = [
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
]

export const PHARMACY_IN_HOSPITAL_DOCS = [
  { key: 'pharmacy_in_hospital_fulfillment_hospital_license', label: 'صورة رخصة المستشفي', imagesKey: 'pharmacy_in_hospital_fulfillment_hospital_license_images' },
  { key: 'pharmacy_in_hospital_fulfillment_free_treatment_letter', label: 'خطاب من العلاج الحر', imagesKey: 'pharmacy_in_hospital_fulfillment_free_treatment_letter_images' },
  { key: 'pharmacy_in_hospital_fulfillment_hospital_authorization', label: 'تفويض المستشفي بصدور الرخصة بأسم المفوض', imagesKey: 'pharmacy_in_hospital_fulfillment_hospital_authorization_images' },
  { key: 'pharmacy_in_hospital_fulfillment_delegate_id', label: 'صورة بطاقة المفوض', imagesKey: 'pharmacy_in_hospital_fulfillment_delegate_id_images' },
  { key: 'pharmacy_in_hospital_fulfillment_delegate_fish', label: 'فيش المفوض', imagesKey: 'pharmacy_in_hospital_fulfillment_delegate_fish_images' },
  { key: 'pharmacy_in_hospital_fulfillment_delegate_birth_certificate', label: 'شهادة ميلاد المفوض', imagesKey: 'pharmacy_in_hospital_fulfillment_delegate_birth_certificate_images' },
  { key: 'pharmacy_in_hospital_fulfillment_engineering_drawing', label: 'الرسم الهندسي', imagesKey: 'pharmacy_in_hospital_fulfillment_engineering_drawing_images' },
  { key: 'pharmacy_in_hospital_fulfillment_tasaheel_authorization', label: 'توكيل تساهيل', imagesKey: 'pharmacy_in_hospital_fulfillment_tasaheel_authorization_images' },
]

export const HOSPITAL_DOCS = [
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
]

export const SPECIALIST_CLINIC_DOCS = [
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
]

export const PRIVATE_CLINIC_DOCS = [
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
]

export const GENERAL_PHARMACY_DOCS = [
  { key: 'fulfillment_district_reply', label: 'جواب الحي / الجهاز' },
  { key: 'fulfillment_electricity', label: 'ايصال كهرباء' },
  { key: 'fulfillment_water', label: 'ايصال مياه' },
  { key: 'fulfillment_central_certificates', label: 'شهادات المركزية' },
  { key: 'fulfillment_sub_syndicate_approval', label: 'موافقة النقابة الفرعية علي الاسم التجاري' },
  { key: 'fulfillment_general_syndicate_registration', label: 'شهادة القيد من النقابة العامة' },
  { key: 'fulfillment_possession_document', label: 'سند الحيازة' },
  { key: 'fulfillment_engineering_drawing', label: 'الرسم الهندسي المعتمد من نقابة المهندسين' },
  { key: 'fulfillment_tasaheel_authorization', label: 'توكيل تساهيل' },
]

export const TRANSFER_WAREHOUSE_DOCS = [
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
]

export const RENEWAL_DOCS = [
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
]

export const AREA_CHANGE_DOCS = [
  { key: 'license_photo', label: 'اصل الرخصة', imgKey: 'license_photo_image' },
  { key: 'engineering_drawing', label: 'الرسم الهندسي الجديد معتمد', imgKey: 'engineering_drawing_image' },
  { key: 'old_engineering_drawing', label: 'صورة من الرسم الهندسي القديم', imgKey: 'old_engineering_drawing_image' },
  { key: 'tawkeel_tasaheel', label: 'توكيل تساهيل', imgKey: 'tawkeel_tasaheel_image' },
]

export const AREA_DELETE_DOCS = [
  { key: 'license_photo', label: 'صورة الرخصة', imgKey: 'license_photo_image' },
  { key: 'engineering_drawing', label: 'الرسم الهندسي', imgKey: 'engineering_drawing_image' },
  { key: 'tawkeel_tasaheel', label: 'توكيل تساهيل', imgKey: 'tawkeel_tasaheel_image' },
]

export const TRANSFER_PHARMACY_DOCS = [
  { key: 'توكيل تساهيل', label: 'توكيل تساهيل' },
  { key: 'صحيفة حالة جنائية', label: 'صحيفة حالة جنائية' },
  { key: 'بطاقة رقم قومي', label: 'بطاقة رقم قومي' },
  { key: 'كارنية النقابة العامة', label: 'كارنية النقابة العامة' },
  { key: 'شهادة ميلاد', label: 'شهادة ميلاد' },
  { key: 'ترخيص مزاولة مهنة', label: 'ترخيص مزاولة مهنة' },
  { key: 'شهادات هيئة الدواء', label: 'شهادات هيئة الدواء' },
  { key: 'شهادة قيد النقابة', label: 'شهادة قيد النقابة' },
  { key: 'موافقة اسم تجاري', label: 'موافقة اسم تجاري' },
  { key: 'أصل رخصة الصيدلية', label: 'أصل رخصة الصيدلية' },
  { key: 'عقد بيع الجدك', label: 'عقد بيع الجدك' },
  { key: 'سند الحيازة', label: 'سند الحيازة' },
  { key: 'طلب نقل الملكية', label: 'طلب نقل الملكية' },
]

const STORAGE_EXCLUDES = ['fulfillment_water', 'fulfillment_central_certificates', 'fulfillment_sub_syndicate_approval', 'fulfillment_general_syndicate_registration']
const ANNEX_EXCLUDES = ['warehouse_fulfillment_water', 'warehouse_fulfillment_central_certificate']

export const generalPharmacyDocs = (type) => (type === 'محل خزن تابع صيدلية'
  ? GENERAL_PHARMACY_DOCS.filter((d) => !STORAGE_EXCLUDES.includes(d.key)) : GENERAL_PHARMACY_DOCS)

export const warehouseDocs = (type) => (type === 'ملحق تابع مخزن ادوية'
  ? WAREHOUSE_DOCS.filter((d) => !ANNEX_EXCLUDES.includes(d.key)) : WAREHOUSE_DOCS)

/** [group, papers] for a licence record; the group is the key of the user's saved paper order. */
function docsFor(type, data) {
  if (type === 'صيدلية عامة' || type === 'محل خزن تابع صيدلية') return ['general_or_storage_pharmacy', generalPharmacyDocs(type)]
  if (type === 'مخازن' || type === 'ملحق تابع مخزن ادوية') return ['warehouse_or_annex', warehouseDocs(type)]
  if (type === 'صيدلية خاصة بمستشفى') return ['pharmacy_in_hospital', PHARMACY_IN_HOSPITAL_DOCS]
  if (type === 'مستشفى') return ['hospital', HOSPITAL_DOCS]
  if (type === 'عيادة خاصة') return ['private_clinic', PRIVATE_CLINIC_DOCS]
  if (type === 'عيادة تخصصية' || type === 'مركز طبي متخصص') return ['specialist_clinic', SPECIALIST_CLINIC_DOCS]
  if (type === 'تجديد مدة سريان مخزن') return ['renewal_warehouse', RENEWAL_DOCS]
  if (type === 'نقل ملكية') {
    return data.transfer_kind === 'مخزن' ? ['transfer_warehouse', TRANSFER_WAREHOUSE_DOCS] : ['transfer_pharmacy', TRANSFER_PHARMACY_DOCS]
  }
  if (type.startsWith('تعديل رسم هندسي')) return ['engineering_drawing', type.includes('حذف') ? AREA_DELETE_DOCS : AREA_CHANGE_DOCS]
  return ['', []]
}

/**
 * Where a licence request has got to: each paper it needs, and whether it is in.
 * `order` is the screen's getOrderedFulfillmentItems, so the statement lists papers the way the form does.
 */
export function licenseProgress(record, order = (_group, items) => items) {
  if (!record) return null
  let data = record.location_data || {}
  if (typeof data === 'string') {
    try { data = JSON.parse(data || '{}') } catch { data = {} }
  }
  const [group, list] = docsFor(String(record.license_type || ''), data)
  if (!list.length) return null
  const transferPharmacy = group === 'transfer_pharmacy'
  const papers = order(group, list).map(({ key, label }) => ({
    label,
    done: transferPharmacy
      ? !!data.fulfillment?.[key] || [data.fulfillment_images?.[key]].flat().some((x) => String(x || '').trim())
      : !!data[key] || hasFulfillmentFiles(data, key),
    date: data[`${key}_document_date`] || '',
  }))
  return { papers, done: papers.filter((p) => p.done).length, issued: !!data.license_issued_done }
}
