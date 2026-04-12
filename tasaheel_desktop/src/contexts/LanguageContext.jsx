import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import i18n from '../i18n'
import { CUSTOM_AR_TO_EN, CUSTOM_AR_WORD_TO_EN } from '../i18n/customDictionary'

const STORAGE_KEY = 'app_language'
const AR_TO_EN_MAP_INLINE = {
  'المنشآت': 'Establishments',
  'العملاء': 'Customers',
  'التراخيص والاستشارات القانونية': 'Licenses & Legal Consultations',
  'تراخيص واستشارات قانونية': 'Licenses & Legal Consultations',
  'قوائم المنشآت': 'Establishments List',
  'إدارة قوائم المنشآت': 'Manage establishments lists',
  'قوائم العملاء': 'Customers List',
  'إدارة قوائم العملاء': 'Manage customers lists',
  'رفع كفاءة': 'Efficiency Improvement',
  'تشطيبات': 'Finishing',
  'طلبات التشطيبات': 'Finishing requests',
  'التسويق': 'Marketing',
  'طلبات': 'Requests',
  'بيع / ايجار / استثمار': 'Sale / Rent / Investment',
  'عروض': 'Offers',
  'خدمات مكتبية': 'Office Services',
  'تسجيل مدير': 'Manager Registration',
  'الإدارة': 'Administration',
  'تسجيل الموظفين': 'Employee Registration',
  'إدارة وتسجيل الموظفين': 'Manage and register employees',
  'التنبيهات': 'Alerts',
  'تقارير': 'Reports',
  'الماليات': 'Finances',
  'حسابات الموظفين': 'Employee Accounts',
  'بيانات النشاط': 'Activity Data',
  'عرض بيانات النشاط': 'View activity data',
  'ابحث عن وحدة...': 'Search for a module...',
  'ابحث': 'Search',
  'افتح': 'Open',
  'جاري التحميل...': 'Loading...',
  'حفظ': 'Save',
  'إضافة': 'Add',
  'تعديل': 'Edit',
  'حذف': 'Delete',
  'طباعة': 'Print',
  'إلغاء': 'Cancel',
  'تحديث': 'Update',
  'تأكيد': 'Confirm',
  'اسم المنشأة': 'Establishment Name',
  'اكتب لاختيار منشأة موجودة أو اكتب اسم جديد': 'Type to choose an existing establishment or enter a new name',
  'العنوان': 'Address',
  'نوع المنشأة': 'Establishment Type',
  '-- اختر النوع --': '-- Select type --',
  'لوكيشن': 'Location',
  '(رابط او احداثيات الموقع)': '(Link or location coordinates)',
  'تاريخ الحالة': 'Status Date',
  'حالة المنشأة': 'Establishment Status',
  'تاريخ الترخيص': 'License Date',
  'رقم الترخيص': 'License Number',
  'الحي السكني': 'Residential Area',
  '-- اختر الحي --': '-- Select area --',
  'اختر نوع الترخيص أولاً لعرض الحقول': 'Select license type first to show fields',
  'الحي السكني للصيدلية': 'Pharmacy Residential Area',
  '-- اختر المحافظة --': '-- Select governorate --',
  'اختر نوع نقل الملكية:': 'Select ownership transfer type:',
  'الحي السكني للمحل': 'Store Residential Area',
  'ابحث بالاسم، التليفون، الرقم القومي، رقم الترخيص، اسم المنشأة، أو نوع الترخيص': 'Search by name, phone, national ID, license number, establishment name, or license type',
  'ابحث بالاسم، التليفون، الرقم القومي، رقم الترخيص، اسم المنشأة': 'Search by name, phone, national ID, license number, or establishment name',
  'بحث بالاسم، التليفون، الرقم القومي، رقم الترخيص، المنشأة...': 'Search by name, phone, national ID, license number, establishment...',
  'متوسط مبيعات أقرب صيدلية': 'Average sales of nearest pharmacy',
  'نظام الدفع': 'Payment System',
  'حمام': 'Bathroom',
  'سندرة': 'Mezzanine',
  'العقار': 'Property',
  'حيازة المحل': 'Store Possession',
  'صاحب': 'Owner',
  'الصاحاب': 'Owners',
  'تسجيل الادارة': 'Administration Registration',
  'مدير': 'Manager',
  'عميل تساهيل': 'Tasaheel Client',
  'العميل': 'Client',
  'قومي': 'National ID',
  'الالكتروني': 'Electronic',
  'تليفون العميل': 'Client Phone',
  'وظيفة العميل': 'Client Job',
  'تصنيف العميل': 'Client Classification',
  'المنطقة 1': 'Area 1',
  'المنطقة 2': 'Area 2',
  'سنة التخرج': 'Graduation Year',
  'قيد نقابة فرعي': 'Sub Syndicate Registration',
  'قيد نقابة عام': 'General Syndicate Registration',
  'ترخيص مزاولة مهنة': 'Practice License',
  'الموقف من التكليف': 'Assignment Status',
  'سجل مدير من قبل ؟': 'Previously Registered Manager?',
  'لجنة دخلاء': 'External Committee',
  'النقابة الفرعية': 'Sub Syndicate',
  'فرع التجمع': 'Tagamoa Branch',
  'فرع الجيزة': 'Giza Branch',
  'محل خزن تابع': 'Attached Storage Shop',
  'ملحق تابع': 'Attached Annex',
  'عامة': 'General',
  'خاصة بمستشفي': 'Hospital Private',
  'مخازن': 'Warehouses',
  'مخزن': 'Warehouse',
  'عيادة خاصة': 'Private Clinic',
  'عيادة تخصصية': 'Specialized Clinic',
  'مستشفي': 'Hospital',
  'مركز طبي': 'Medical Center',
  'المفوض': 'Authorized Person',
  'قومي للمفوض': 'Authorized Person National ID',
  'ملكيات اخري': 'Other Properties',
  'القيد الفرعي': 'Sub Registration',
  'قيمة الخدمة': 'Service Value',
  'المبلغ المدفوع': 'Paid Amount',
  'الموعد المقترح لانهاء الخدمة': 'Proposed Service Completion Date',
  'بيانات المستشفي': 'Hospital Data',
  'حالة المستشفي': 'Hospital Status',
  'عد الادوار': 'Number of Floors',
  'مساحة المحل': 'Store Area',
  'ارتفاح المحل': 'Store Height',
  'عداد كهرباء': 'Electricity Meter',
  'عداد مياه': 'Water Meter',
  'الرسم الهندسي': 'Engineering Drawing',
  'استيفاء': 'Completion',
  'استيفاء المستشفي': 'Hospital Completion',
  'شهادة تسجيل النقابة للمستشفي': 'Hospital Syndicate Registration Certificate',
  'رسم هندسي معتمد': 'Certified Engineering Drawing',
  'بيانات بالتجهيزات الطبية': 'Medical Equipment Details',
  'العقد المبرم بين طالب': 'Contract Signed Between Applicant',
  'والمدير الفني': 'and Technical Manager',
  'عقد ملكية': 'Ownership Contract',
  'ايجار': 'Rent',
  'صورة ترخيص مزاولة المهنة للأطباء العاملين': 'Copy of Practice License for Working Doctors',
  'ايصال سداد رسم ترخيص تداول المواد والنفايات': 'Receipt of Payment for Material and Waste Handling License Fee',
  'ايصال سداد الدمغة الطبية': 'Medical Stamp Fee Payment Receipt',
  'الشهادات الصحية للعاملين بالمطابخ': 'Health Certificates for Kitchen Staff',
  'ما يفيد الاشتراك او التعاقد مع محرقة النفايات': 'Proof of Subscription/Contract with Waste Incinerator',
  'شهادة من الدفاع المدني للحماية من الحريق': 'Civil Defense Fire Protection Certificate',
  'خطاب من الادارة المركزية للمؤسسات العلاجية غير الحكومية': 'Letter from Central Administration for Non-Governmental Medical Institutions',
  'توكيل تساهيل': 'Tasaheel Power of Attorney',
  'معاينة أولي': 'First Inspection',
  'معاينة ثانية': 'Second Inspection',
  'مدير المستشفي': 'Hospital Manager',
  'عدد الاسرة': 'Number of Beds',
  'للمستشفي': 'for Hospital',
  'لالمستشفي هي هي للمستشفي': 'for Hospital',
  'التراخيص': 'Licenses',
  'حسابات عملاء التراخيص': 'License Clients Accounts',
  'نقل ملكية': 'Ownership Transfer',
  'هندسي': 'Engineering',
  'تجديد مدة سريان': 'Validity Renewal',
  'استشارات قانونية': 'Legal Consultations',
  'السجلات المحفوظة': 'Saved Records',
  'من الأحدث للأقدم': 'Newest to Oldest',
  'من الأقدم للأحدث': 'Oldest to Newest',
  'مستشفى': 'Hospital',
  'التلفون': 'Phone',
  'اخرى': 'Other',
  'للمفوض': 'for Authorized Person',
  'القيد العام': 'General Registration',
  'المهنة': 'Profession',
  'المستشفى': 'Hospital',
  'ارتفاع': 'Height',
  'بيان بالتجهيزات': 'Equipment Statement',
  'والأطباء': 'and Doctors',
  'المعاينة': 'Inspection',
  'المعاينة الأولى': 'First Inspection',
  'المعاينة الثانية': 'Second Inspection',
}

const AR_TO_EN_MAP = { ...AR_TO_EN_MAP_INLINE, ...CUSTOM_AR_TO_EN }

const AR_WORD_TO_EN_MAP_INLINE = {
  'اسم': 'Name',
  'الاسم': 'Name',
  'عنوان': 'Address',
  'العنوان': 'Address',
  'نوع': 'Type',
  'النوع': 'Type',
  'رقم': 'Number',
  'التليفون': 'Phone',
  'الهاتف': 'Phone',
  'موبايل': 'Mobile',
  'البريد': 'Email',
  'الكتروني': 'Electronic',
  'الرقم': 'Number',
  'القومي': 'National',
  'المنشأة': 'Establishment',
  'المنشاه': 'Establishment',
  'الطلب': 'Request',
  'طلبات': 'Requests',
  'الحالة': 'Status',
  'تاريخ': 'Date',
  'تاريخي': 'Date',
  'اليوم': 'Today',
  'الشهر': 'Month',
  'السنة': 'Year',
  'المحافظة': 'Governorate',
  'الحي': 'District',
  'السكني': 'Residential',
  'الفرع': 'Branch',
  'الترخيص': 'License',
  'الرخصة': 'License',
  'المالك': 'Owner',
  'مالك': 'Owner',
  'الصاحب': 'Owner',
  'المدير': 'Manager',
  'المسؤول': 'Responsible',
  'لوكيشن': 'Location',
  'الموقع': 'Location',
  'رابط': 'Link',
  'احداثيات': 'Coordinates',
  'الوصف': 'Description',
  'ملاحظات': 'Notes',
  'حفظ': 'Save',
  'إضافة': 'Add',
  'اضافة': 'Add',
  'تعديل': 'Edit',
  'حذف': 'Delete',
  'طباعة': 'Print',
  'بحث': 'Search',
  'عرض': 'Show',
  'الكل': 'All',
  'اختر': 'Select',
  'اختيار': 'Select',
  'الأول': 'First',
  'متوسط': 'Average',
  'مبيعات': 'Sales',
  'أقرب': 'Nearest',
  'صيدلية': 'Pharmacy',
  'نظام': 'System',
  'الدفع': 'Payment',
  'حمام': 'Bathroom',
  'سندرة': 'Mezzanine',
  'العقار': 'Property',
  'حيازة': 'Possession',
  'المحل': 'Store',
  'صاحب': 'Owner',
  'الصاحاب': 'Owners',
  'تسجيل': 'Registration',
  'الادارة': 'Administration',
  'مدير': 'Manager',
  'عميل': 'Client',
  'تساهيل': 'Tasaheel',
  'قومي': 'National',
  'الالكتروني': 'Electronic',
  'تليفون': 'Phone',
  'وظيفة': 'Job',
  'تصنيف': 'Classification',
  'المنطقة': 'Area',
  'سنة': 'Year',
  'التخرج': 'Graduation',
  'قيد': 'Registration',
  'نقابة': 'Syndicate',
  'فرعي': 'Sub',
  'عام': 'General',
  'ترخيص': 'License',
  'مزاولة': 'Practice',
  'مهنة': 'Profession',
  'الموقف': 'Status',
  'التكليف': 'Assignment',
  'لجنة': 'Committee',
  'دخلاء': 'External',
  'الفرعية': 'Sub',
  'فرع': 'Branch',
  'التجمع': 'Tagamoa',
  'الجيزة': 'Giza',
  'تابع': 'Attached',
  'ملحق': 'Annex',
  'عامة': 'General',
  'خاصة': 'Private',
  'بمستشفي': 'Hospital',
  'مخازن': 'Warehouses',
  'مخزن': 'Warehouse',
  'عيادة': 'Clinic',
  'تخصصية': 'Specialized',
  'مستشفي': 'Hospital',
  'مركز': 'Center',
  'طبي': 'Medical',
  'المفوض': 'Authorized',
  'ملكيات': 'Properties',
  'اخري': 'Other',
  'قيمة': 'Value',
  'الخدمة': 'Service',
  'المبلغ': 'Amount',
  'المدفوع': 'Paid',
  'الموعد': 'Date',
  'المقترح': 'Proposed',
  'لانهاء': 'to Complete',
  'بيانات': 'Data',
  'حالة': 'Status',
  'عد': 'Count',
  'الادوار': 'Floors',
  'مساحة': 'Area',
  'ارتفاح': 'Height',
  'عداد': 'Meter',
  'كهرباء': 'Electricity',
  'مياه': 'Water',
  'الرسم': 'Drawing',
  'الهندسي': 'Engineering',
  'استيفاء': 'Completion',
  'شهادة': 'Certificate',
  'التجهيزات': 'Equipment',
  'الطبية': 'Medical',
  'العقد': 'Contract',
  'المبرم': 'Signed',
  'بين': 'Between',
  'طالب': 'Applicant',
  'الفني': 'Technical',
  'ملكية': 'Ownership',
  'ايجار': 'Rent',
  'صورة': 'Copy',
  'الأطباء': 'Doctors',
  'العاملين': 'Workers',
  'ايصال': 'Receipt',
  'سداد': 'Payment',
  'رسم': 'Fee',
  'تداول': 'Handling',
  'المواد': 'Materials',
  'والنفايات': 'and Waste',
  'الدمغة': 'Stamp',
  'الصحية': 'Health',
  'بالمطابخ': 'Kitchen',
  'يفيد': 'Proof',
  'الاشتراك': 'Subscription',
  'او': 'or',
  'التعاقد': 'Contracting',
  'مع': 'with',
  'محرقة': 'Incinerator',
  'النفايات': 'Waste',
  'الدفاع': 'Defense',
  'المدني': 'Civil',
  'للحماية': 'for Protection',
  'الحريق': 'Fire',
  'خطاب': 'Letter',
  'المركزية': 'Central',
  'للمؤسسات': 'for Institutions',
  'العلاجية': 'Medical',
  'غير': 'Non',
  'الحكومية': 'Governmental',
  'توكيل': 'Power of Attorney',
  'معاينة': 'Inspection',
  'أولي': 'First',
  'ثانية': 'Second',
  'عدد': 'Number',
  'الاسرة': 'Beds',
  'التراخيص': 'Licenses',
  'حسابات': 'Accounts',
  'عملاء': 'Clients',
  'نقل': 'Transfer',
  'هندسي': 'Engineering',
  'تجديد': 'Renewal',
  'مدة': 'Period',
  'سريان': 'Validity',
  'استشارات': 'Consultations',
  'قانونية': 'Legal',
  'السجلات': 'Records',
  'المحفوظة': 'Saved',
  'الأحدث': 'Newest',
  'الأقدم': 'Oldest',
  'مستشفى': 'Hospital',
  'التلفون': 'Phone',
  'اخرى': 'Other',
  'للمفوض': 'for Authorized',
  'القيد': 'Registration',
  'العام': 'General',
  'المهنة': 'Profession',
  'المستشفى': 'Hospital',
  'ارتفاع': 'Height',
  'بيان': 'Statement',
  'والأطباء': 'and Doctors',
  'المعاينة': 'Inspection',
  'الأولى': 'First',
  'الثانية': 'Second',
}

const AR_WORD_TO_EN_MAP = { ...AR_WORD_TO_EN_MAP_INLINE, ...CUSTOM_AR_WORD_TO_EN }

/** يصلح «الOwner» / «الManager» وغيرها دون ترك «ال» عربية مع كلمة إنجليزية. */
const fixAlPlusEnglishWord = (s) =>
  s.replace(/ال([A-Za-z][A-Za-z]*)/g, (_, w) => {
    const lower = w.toLowerCase()
    const known = {
      owner: 'the owner',
      manager: 'the manager',
      status: 'Status',
      date: 'Date',
      from: 'From',
      license: 'License',
      administration: 'Administration',
      form: 'form',
    }
    if (known[lower] !== undefined) return known[lower]
    return 'the ' + w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
  })

const LanguageContext = createContext(null)

const translateText = (text) => {
  const trimmed = text.trim()
  if (!trimmed) return text
  if (AR_TO_EN_MAP[trimmed]) {
    return fixAlPlusEnglishWord(text.replace(trimmed, AR_TO_EN_MAP[trimmed]))
  }
  let translated = text
  Object.entries(AR_TO_EN_MAP).forEach(([ar, en]) => {
    if (translated.includes(ar)) translated = translated.split(ar).join(en)
  })
  translated = fixAlPlusEnglishWord(translated)
  translated = translated
    .split(/(\s+|[(){}[\]/\\|,:;.\-+_]+)/)
    .map((token) => AR_WORD_TO_EN_MAP[token] || token)
    .join('')
  return fixAlPlusEnglishWord(translated)
}
export const fallbackTranslateText = translateText

export const useLanguage = () => {
  const ctx = useContext(LanguageContext)
  if (!ctx) throw new Error('useLanguage must be used within LanguageProvider')
  return ctx
}

export const LanguageProvider = ({ children }) => {
  const [language, setLanguage] = useState(() => i18n.language || localStorage.getItem(STORAGE_KEY) || 'ar')

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, language)
    i18n.changeLanguage(language)
    document.documentElement.lang = language
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr'
    document.body.dir = language === 'ar' ? 'rtl' : 'ltr'
  }, [language])

  useEffect(() => {
    if (language !== 'en') return undefined

    const applyToElement = (el) => {
      ;['placeholder', 'title', 'aria-label'].forEach((attr) => {
        const value = el.getAttribute(attr)
        if (!value) return
        const translated = translateText(value)
        if (translated !== value) el.setAttribute(attr, translated)
      })
      if ((el.tagName === 'INPUT' || el.tagName === 'BUTTON') && el.getAttribute('value')) {
        const value = el.getAttribute('value')
        const translated = translateText(value)
        if (translated !== value) el.setAttribute('value', translated)
      }
    }

    const applyTranslations = (root) => {
      if (!root) return
      if (root.nodeType === 3) {
        const current = root.nodeValue || ''
        const translated = translateText(current)
        if (translated !== current) root.nodeValue = translated
        return
      }
      if (root.nodeType !== 1) return
      applyToElement(root)
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      let node
      while ((node = walker.nextNode())) {
        const parentTag = node.parentElement?.tagName
        if (parentTag === 'SCRIPT' || parentTag === 'STYLE' || parentTag === 'NOSCRIPT') continue
        const current = node.nodeValue || ''
        const translated = translateText(current)
        if (translated !== current) node.nodeValue = translated
      }
      root.querySelectorAll('*').forEach((el) => applyToElement(el))
    }

    applyTranslations(document.body)
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((m) => {
        m.addedNodes.forEach((n) => applyTranslations(n))
        if (m.type === 'characterData' && m.target?.nodeType === 3) {
          const current = m.target.nodeValue || ''
          const translated = translateText(current)
          if (translated !== current) m.target.nodeValue = translated
        }
        if (m.type === 'attributes' && m.target?.nodeType === 1) applyToElement(m.target)
      })
    })
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['placeholder', 'title', 'aria-label', 'value'],
    })
    return () => observer.disconnect()
  }, [language])

  const value = useMemo(() => ({
    language,
    isArabic: language === 'ar',
    toggleLanguage: () => setLanguage((prev) => (prev === 'ar' ? 'en' : 'ar')),
    setLanguage,
  }), [language])

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
}
