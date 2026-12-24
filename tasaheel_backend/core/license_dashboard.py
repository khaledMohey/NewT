import hashlib
import json
from datetime import datetime, timedelta

LOCK_KEY = 'license_operations_locked'
LOCK_AT_KEY = 'license_operations_locked_at'
ISSUED_KEY = 'license_issued_done'
CANCEL_KEY = 'license_cancelled'
CANCEL_AT_KEY = 'license_cancelled_at'

DEFAULT_LICENSE_TYPES = [
    'صيدلية عامة',
    'محل خزن تابع صيدلية',
    'صيدلية خاصة بمستشفى',
    'مخازن',
    'ملحق تابع مخزن ادوية',
    'عيادة خاصة',
    'عيادة تخصصية',
    'مركز طبي متخصص',
    'مستشفى',
]

NON_LICENSE_TYPES = {
    'نقل ملكية',
    'تجديد مدة سريان مخزن',
    'استخراج بدل فاقد',
    'رسم هندسي',
    'إلغاء ترخيص',
    'استشارات قانونية',
}

GENERAL_PAPERS = [
    ('fulfillment_district_reply', 'جواب الحي / الجهاز'),
    ('fulfillment_electricity', 'ايصال كهرباء'),
    ('fulfillment_water', 'ايصال مياه'),
    ('fulfillment_central_certificates', 'شهادات المركزية'),
    ('fulfillment_sub_syndicate_approval', 'موافقة النقابة الفرعية علي الاسم التجاري'),
    ('fulfillment_general_syndicate_registration', 'شهادة القيد من النقابة العامة'),
    ('fulfillment_possession_document', 'سند الحيازة'),
    ('fulfillment_engineering_drawing', 'الرسم الهندسي المعتمد من نقابة المهندسين'),
    ('fulfillment_tasaheel_authorization', 'توكيل تساهيل'),
]

STORAGE_PAPERS = [
    item for item in GENERAL_PAPERS
    if item[0] not in {
        'fulfillment_water',
        'fulfillment_central_certificates',
        'fulfillment_sub_syndicate_approval',
        'fulfillment_general_syndicate_registration',
    }
]

WAREHOUSE_PAPERS = [
    ('warehouse_fulfillment_possession_document', 'سند الحيازة'),
    ('warehouse_fulfillment_electricity', 'ايصال كهرباء'),
    ('warehouse_fulfillment_water', 'ايصال مياه'),
    ('warehouse_fulfillment_civil_defense', 'شهادة الدفاع والحماية المدنية'),
    ('warehouse_fulfillment_district_letter', 'خطاب الحي'),
    ('warehouse_fulfillment_central_certificate', 'شهادة مركزية لتسجيل مدير'),
    ('warehouse_fulfillment_license_approval', 'اقرار بموافقة صاحب طلب الترخيص'),
    ('warehouse_fulfillment_manager_national_id', 'صورة الرقم القومي للمدير'),
    ('warehouse_fulfillment_manager_syndicate_card', 'صورة كارنية النقابة للمدير'),
    ('warehouse_fulfillment_professional_license', 'صورة ترخيص مزاولة المهنة'),
    ('warehouse_fulfillment_distribution_scope', 'طلب من الصاحب لتحديد نطاق التوزيع'),
    ('warehouse_fulfillment_gsdp', 'شهادة GSDP'),
    ('warehouse_fulfillment_transport_license', 'صورة من رخصة سيارة النقل'),
    ('warehouse_fulfillment_companies_tax_card', 'للشركات بطاقة ضريبية'),
    ('warehouse_fulfillment_companies_commercial_registry', 'للشركات سجل تجاري'),
    ('warehouse_fulfillment_companies_board_authorization', 'للشركات تفويض رئيس مجلس الادارة بصدور الرخصة بأسم المفوض'),
    ('warehouse_fulfillment_tasaheel_authorization', 'توكيل تساهيل'),
]

PAPERS_BY_TYPE = {
    'صيدلية عامة': GENERAL_PAPERS,
    'محل خزن تابع صيدلية': STORAGE_PAPERS,
    'مخازن': WAREHOUSE_PAPERS,
    'ملحق تابع مخزن ادوية': WAREHOUSE_PAPERS,
    'صيدلية خاصة بمستشفى': [
        ('pharmacy_in_hospital_fulfillment_hospital_license', 'صورة رخصة المستشفي'),
        ('pharmacy_in_hospital_fulfillment_free_treatment_letter', 'خطاب من العلاج الحر'),
        ('pharmacy_in_hospital_fulfillment_hospital_authorization', 'تفويض المستشفي بصدور الرخصة بأسم المفوض'),
        ('pharmacy_in_hospital_fulfillment_delegate_id', 'صورة بطاقة المفوض'),
        ('pharmacy_in_hospital_fulfillment_delegate_fish', 'فيش المفوض'),
        ('pharmacy_in_hospital_fulfillment_delegate_birth_certificate', 'شهادة ميلاد المفوض'),
        ('pharmacy_in_hospital_fulfillment_engineering_drawing', 'الرسم الهندسي'),
        ('pharmacy_in_hospital_fulfillment_tasaheel_authorization', 'توكيل تساهيل'),
    ],
    'مستشفى': [
        ('hospital_fulfillment_ownership_rent', 'عقد ملكية / ايجار المنشأة'),
        ('hospital_fulfillment_syndicate_registration', 'شهادة تسجيل النقابة للمستشفي'),
        ('hospital_fulfillment_engineering_drawing', 'رسم هندسي معتمد'),
        ('hospital_fulfillment_medical_equipment', 'بيان بالتجهيزات الطبية'),
        ('hospital_fulfillment_license_applicant_contract', 'العقد المبرم بين طالب الترخيص والمدير الفني'),
        ('hospital_fulfillment_technical_director_doctors_contract', 'العقد المبرم بين المدير الفني والاطباء'),
        ('hospital_fulfillment_professional_license', 'صورة ترخيص مزاولة المهنة للأطباء العاملين'),
        ('hospital_fulfillment_waste_license_receipt', 'ايصال سداد رسم ترخيص تداول المواد والنفايات'),
        ('hospital_fulfillment_medical_stamp_receipt', 'ايصال سداد الدمغة الطبية'),
        ('hospital_fulfillment_kitchen_health_certificates', 'الشهادات الصحية للعاملين بالمطابخ'),
        ('hospital_fulfillment_waste_incinerator', 'ما يفيد الاشتراك او التعاقد مع محرقة النفايات'),
        ('hospital_fulfillment_civil_defense', 'شهادة من الدفاع المدني للحماية من الحريق'),
        ('hospital_fulfillment_central_administration_letter', 'خطاب من الادارة المركزية للمؤسسات العلاجية غير الحكومية'),
        ('hospital_fulfillment_tasaheel_authorization', 'توكيل تساهيل'),
    ],
    'عيادة خاصة': [
        ('clinic_fulfillment_rent_ownership', 'عقد ايجار او تمليك'),
        ('clinic_fulfillment_id_photo', 'صورة البطاقة'),
        ('clinic_fulfillment_syndicate_card', 'صورة كارنيه النقابة للطبيب'),
        ('clinic_fulfillment_syndicate_registration', 'شهادة التسجيل من النقابة'),
        ('clinic_fulfillment_last_syndicate_receipt', 'ايصال سداد اخر اشتراك نقابي'),
        ('clinic_fulfillment_professional_license', 'اصل مزاولة المهنة'),
        ('clinic_fulfillment_employment_status', 'بيان حالة وظيفية للطبيب او شهادة طبيب حر'),
        ('clinic_fulfillment_clinic_contents', 'بيان محتويات العيادة'),
        ('clinic_fulfillment_clinic_sketch', 'رسم كروكي للعيادة'),
        ('clinic_fulfillment_syndicate_trading_license', 'ترخيص تداول النقابات'),
        ('clinic_fulfillment_specialist_license', 'اصل ترخيص بسجل الاخصائيين / الاستشاريين'),
        ('clinic_fulfillment_graduation_certificate', 'شهادة التخرج في حالة الممارس العام'),
        ('clinic_fulfillment_prescription_form', 'روشتة فارغة مدفوعة'),
        ('clinic_fulfillment_signboard_photo', 'صورة اللافتة معلقة علي العيادة'),
        ('clinic_fulfillment_electricity_phone', 'ايصال كهرباء او تليفون'),
        ('clinic_fulfillment_clinic_room_photo', 'صورة حجرة الكشف ومدخل العيادة'),
        ('clinic_fulfillment_civil_defense', 'شهادة الحماية المدنية'),
        ('clinic_fulfillment_district_reply', 'جواب الحي / الجهاز (إداري)'),
        ('clinic_fulfillment_tasaheel_authorization', 'توكيل تساهيل'),
    ],
}

SPECIALIST_PAPERS = [
    ('specialist_clinic_fulfillment_name_match', 'مطابقة اسم العيادة بالنقابة'),
    ('specialist_clinic_fulfillment_syndicate_registration', 'شهادة تسجيل النقابة'),
    ('specialist_clinic_fulfillment_possession_document', 'سند الحيازة'),
    ('specialist_clinic_fulfillment_specialty_certificate', 'شهادة تخصص لكل طبيب'),
    ('specialist_clinic_fulfillment_syndicate_card', 'كارنية النقابة'),
    ('specialist_clinic_fulfillment_national_id', 'بطاقة رقم قومي'),
    ('specialist_clinic_fulfillment_sketch', 'رسم كروكي'),
    ('specialist_clinic_fulfillment_technical_director_specialist', 'شهادة اخصائي /استشاري للمدير الفني'),
    ('specialist_clinic_fulfillment_license_applicant_contract', 'عقد بين طالب الترخيص والمدير الفني'),
    ('specialist_clinic_fulfillment_technical_director_doctors_contract', 'عقد بين المدير الفني والاطباء'),
    ('specialist_clinic_fulfillment_signboard_photo', 'صورة اللافتة'),
    ('specialist_clinic_fulfillment_contract_affidavit', 'اقرار طالب الترخيص بصحة العقد'),
    ('specialist_clinic_fulfillment_electricity', 'ايصال كهرباء'),
    ('specialist_clinic_fulfillment_center_contents', 'بيان محتويات المركز'),
    ('specialist_clinic_fulfillment_prices_list', 'لائحة اسعار الخدمات'),
    ('specialist_clinic_fulfillment_syndicate_contract', 'عقد النقابات'),
    ('specialist_clinic_fulfillment_environmental_approval', 'الموافقة البيئية'),
    ('specialist_clinic_fulfillment_civil_defense', 'شهادة الحماية المدنية'),
    ('specialist_clinic_fulfillment_investment_authority', 'شركات تسجيل هيئة الاستثمار'),
    ('specialist_clinic_fulfillment_tasaheel_authorization', 'توكيل تساهيل'),
]
PAPERS_BY_TYPE['عيادة تخصصية'] = SPECIALIST_PAPERS
PAPERS_BY_TYPE['مركز طبي متخصص'] = SPECIALIST_PAPERS


def parse_location(value):
    if isinstance(value, dict):
        return value
    if isinstance(value, str) and value:
        try:
            parsed = json.loads(value)
            return parsed if isinstance(parsed, dict) else {}
        except Exception:
            return {}
    return {}


# The license list can send stored files (base64 data URLs, ~99% of its weight) as short references.
FILE_REF_PREFIX = 'stored-file:'


def _file_ref(text):
    return FILE_REF_PREFIX + hashlib.sha256(text.encode('utf-8', 'surrogatepass')).hexdigest()


def _is_file(text):
    return text.startswith('data:') and ';base64,' in text[:200]


def _map_strings(value, fn):
    if isinstance(value, dict):
        return {k: _map_strings(v, fn) for k, v in value.items()}
    if isinstance(value, list):
        return [_map_strings(v, fn) for v in value]
    return fn(value) if isinstance(value, str) else value


def summarize_location(value):
    """location_data with every stored file replaced by a reference; anything else is returned untouched."""
    if not isinstance(value, str) or ';base64,' not in value:
        return value
    data = parse_location(value)
    if not data:
        return value
    return json.dumps(_map_strings(data, lambda s: _file_ref(s) if _is_file(s) else s), ensure_ascii=False)


def restore_stored_files(incoming, stored):
    """
    Swap references a client sent back for the files stored on the record, matched by content hash.
    Returns (value, ok). ok is False if any reference has no stored file: never save a reference.
    """
    text = incoming if isinstance(incoming, str) else json.dumps(incoming, ensure_ascii=False)
    if FILE_REF_PREFIX not in (text or ''):
        return incoming, True
    files = {}

    def collect(s):
        if _is_file(s):
            files[_file_ref(s)] = s
        return s

    _map_strings(parse_location(stored), collect)
    missing = []

    def swap(s):
        if not s.startswith(FILE_REF_PREFIX):
            return s
        if s not in files:
            missing.append(s)
        return files.get(s, s)

    data = parse_location(incoming)
    if not data:
        return incoming, False
    restored = _map_strings(data, swap)
    if isinstance(incoming, str):
        restored = json.dumps(restored, ensure_ascii=False)
    return restored, not missing


def is_license_record(license_type):
    value = str(license_type or '').strip()
    if not value or value in NON_LICENSE_TYPES or value.startswith('تعديل رسم هندسي'):
        return False
    return True


def is_locked(location):
    return bool(parse_location(location).get(LOCK_KEY))


def is_cancelled(location):
    return bool(parse_location(location).get(CANCEL_KEY))


def is_issued(location):
    return bool(parse_location(location).get(ISSUED_KEY))


def paper_uploaded(location, key):
    data = parse_location(location)
    images = data.get(f'{key}_images')
    if isinstance(images, list) and any(str(item).strip() for item in images if item is not None):
        return True
    legacy = data.get(f'{key}_image')
    return bool(str(legacy or '').strip())


FULFILLMENT_DEADLINES = [
    ('fulfillment_tasaheel_authorization', 14),
    ('fulfillment_electricity', 30),
    ('fulfillment_water', 30),
    ('fulfillment_possession_document', 60),
    ('fulfillment_district_reply', 30),
    ('fulfillment_central_certificates', 60),
    ('fulfillment_sub_syndicate_approval', 45),
    ('fulfillment_general_syndicate_registration', 45),
    ('fulfillment_engineering_drawing', 14),
]
FULFILLMENT_DEADLINES_STORAGE = [
    item for item in FULFILLMENT_DEADLINES
    if item[0] not in {
        'fulfillment_water',
        'fulfillment_central_certificates',
        'fulfillment_sub_syndicate_approval',
        'fulfillment_general_syndicate_registration',
    }
]
LICENSE_ISSUE_ELIGIBLE_TYPES = set(DEFAULT_LICENSE_TYPES)


def _parse_day(value):
    text = str(value or '').strip().replace('/', '-')
    if not text:
        return None
    try:
        return datetime.strptime(text[:10], '%Y-%m-%d').date()
    except ValueError:
        return None


def record_has_alerts(license_type, location):
    data = parse_location(location)
    today = datetime.now().date()
    deadlines = []
    if license_type == 'صيدلية عامة':
        deadlines = FULFILLMENT_DEADLINES
    elif license_type == 'محل خزن تابع صيدلية':
        deadlines = FULFILLMENT_DEADLINES_STORAGE
    first = _parse_day(data.get('first_inspection_date'))
    if deadlines and first:
        for key, days in deadlines:
            if today > first + timedelta(days=days):
                if not data.get(key) or not paper_uploaded(data, key):
                    return True
    if license_type in LICENSE_ISSUE_ELIGIBLE_TYPES:
        started = _parse_day(data.get('license_issue_followup_started_at'))
        if started and not data.get(ISSUED_KEY) and today >= started + timedelta(days=7):
            return True
    return False


def papers_for_type(license_type):
    return PAPERS_BY_TYPE.get(str(license_type or '').strip(), [])


def license_locked_message():
    return 'هذا الترخيص مقفول، ولا يمكن التعديل أو السداد أو المصروف أو رفع الأوراق'


def reject_if_license_locked(license_id):
    from .models import PharmacyLicense
    lic = PharmacyLicense.objects.filter(id=license_id).only('location_data').first()
    if lic and is_cancelled(lic.location_data):
        return 'هذا الترخيص ملغي، ولا يمكن التعديل أو السداد أو المصروف'
    if lic and is_locked(lic.location_data):
        return license_locked_message()
    return None
