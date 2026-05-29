import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import LogoImg from '../components/LogoImg'
import MonthlyTargetProgress from '../components/MonthlyTargetProgress'


const OFFER_BUTTONS = [
  { id: 1, title: 'نموذج تسويق صيدلية', sub: 'للإيجار وللبيع أو بيع رخصة', keywords: 'صيدلية إيجار بيع رخصة', path: '/marketing-offers/pharmacy-sale' },
  { id: 2, title: 'نموذج تسويق بيع معاينة أولي', sub: 'نموذج بيع معاينة أولية', keywords: 'معاينة أولي بيع', path: '/marketing-offers/preliminary-inspection' },
  { id: 3, title: 'نموذج تسويق مخزن مرخص', sub: 'للبيع أو للإيجار', keywords: 'مخزن مرخص بيع إيجار', path: '/marketing-offers/licensed-warehouse' },
  { id: 4, title: 'نموذج تسويق مكان يصلح مخزن', sub: 'للإيجار أو للبيع', keywords: 'مكان مخزن إيجار بيع', path: '/marketing-offers/place-warehouse' },
  { id: 5, title: 'نموذج تسويق عيادة / مركز طبي', sub: 'عروض العيادات والمراكز الطبية', keywords: 'عيادة مركز طبي تسويق', path: '/marketing-offers/clinic-medical-center' },
]

const MarketingOffers = () => {
  const navigate = useNavigate()
  const [modal, setModal] = useState(null)
  const [formOpen, setFormOpen] = useState(null)
  const [searchQuery, setSearchQuery] = useState('')

  const openPharmacyForm = () => navigate('/marketing-offers/pharmacy-sale')
  const openPreliminaryInspection = () => navigate('/marketing-offers/preliminary-inspection')
  const openLicensedWarehouseForm = () => navigate('/marketing-offers/licensed-warehouse')
  const openPlaceWarehouseForm = () => navigate('/marketing-offers/place-warehouse')
  const openClinicMedicalCenterForm = () => navigate('/marketing-offers/clinic-medical-center')
  const closeForm = () => setFormOpen(null)

  const getOnClick = (btn) => {
    if (btn.id === 1) return openPharmacyForm
    if (btn.id === 2) return openPreliminaryInspection
    if (btn.id === 3) return openLicensedWarehouseForm
    if (btn.id === 4) return openPlaceWarehouseForm
    if (btn.id === 5) return openClinicMedicalCenterForm
    return () => {}
  }

  const buttons = useMemo(() => {
    const q = (searchQuery || '').trim().toLowerCase()
    if (!q) return OFFER_BUTTONS
    return OFFER_BUTTONS.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        (b.sub || '').toLowerCase().includes(q) ||
        (b.keywords || '').toLowerCase().includes(q)
    )
  }, [searchQuery])

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900">
      {/* Header */}
      <div className="bg-blue-900/80 border-b border-white/10 py-4 px-6">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-4">
            <LogoImg className="h-16 w-auto object-contain" alt="تساهيل" />
            <div>
              <h1 className="text-2xl font-bold text-white">تساهيل تسويق عروض</h1>
              <p className="text-slate-400 text-sm">نماذج العروض والتسويق</p>
            </div>
          </div>
          <LogoImg className="h-16 w-auto object-contain" alt="تساهيل" />
        </div>
      </div>

      <div className="max-w-7xl mx-auto p-6">
        <MonthlyTargetProgress sectionKey="offers" />
        {/* بحث */}
        <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-4 mb-6">
          <div className="flex gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث..."
              className="flex-1 px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
            />
          </div>
          <p className="text-slate-400 text-sm mt-1">ابحث باسم النموذج أو نوع العرض</p>
        </div>

        {/* متابعة الطلبات */}
        <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-4 mb-6">
          <button
            type="button"
            data-app-route="/marketing-offers/follow-up"
            onClick={() => navigate('/marketing-offers/follow-up')}
            className="tasaheel-card w-full text-right p-4 rounded-xl bg-slate-700/30 hover:bg-slate-700/50 hover:border-cyan-500/30 border border-transparent transition-all duration-200 flex items-center justify-between"
          >
            <span className="font-bold text-white">متابعة الطلبات</span>
            <span className="text-slate-400 text-sm">جميع الطلبات من العروض — فلتر حسب النوع — تم — تنبيهات أسبوعية</span>
          </button>
        </div>

        {/* قائمة النماذج */}
        <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-6">
          <h2 className="text-lg font-bold text-slate-300 mb-4 flex items-center gap-2">
            <span className="w-1 h-6 rounded-full bg-gradient-to-b from-cyan-500 to-blue-600" />
            اختر نوع النموذج
          </h2>
          <div className="grid gap-3">
            {buttons.length === 0 ? (
              <div className="text-center py-12 text-slate-500">لا توجد نتائج للبحث</div>
            ) : (
              buttons.map((btn) => (
                <button
                  key={btn.id}
                  type="button"
                  data-app-route={btn.path}
                  onClick={getOnClick(btn)}
                  className="tasaheel-card w-full text-right p-4 rounded-xl bg-slate-700/30 hover:bg-slate-700/50 hover:border-cyan-500/30 border border-transparent transition-all duration-200"
                >
                  <span className="block font-bold text-white">{btn.title}</span>
                  <span className="block text-slate-400 text-sm mt-1">{btn.sub}</span>
                </button>
              ))
            )}
          </div>
        </div>
      </div>

      {/* نوافذ النماذج */}
      {formOpen && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4 overflow-y-auto" onClick={closeForm}>
          <div className="rounded-2xl bg-slate-800/95 border border-white/10 p-6 max-w-2xl w-full my-8 max-h-[90vh] overflow-y-auto shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-4">
              <h3 className="font-bold text-lg text-white">
                {formOpen.type === 'pharmacy' && `نموذج تسويق صيدلية — ${formOpen.subType === 'rent' ? 'للإيجار' : formOpen.subType === 'sale' ? 'للبيع' : 'بيع رخصة'}`}
                {formOpen.type === 'preliminary_inspection' && 'نموذج تسويق بيع معاينة أولي'}
                {formOpen.type === 'licensed_warehouse' && `نموذج تسويق مخزن مرخص — ${formOpen.subType === 'sale' ? 'للبيع' : 'للإيجار'}`}
                {formOpen.type === 'place_warehouse' && `نموذج تسويق مكان يصلح مخزن — ${formOpen.subType === 'rent' ? 'للإيجار' : 'للبيع'}`}
              </h3>
              <button onClick={closeForm} className="text-slate-400 hover:text-white p-1">✕</button>
            </div>
            <p className="text-slate-400 text-sm mb-4">حقول النموذج ستُضاف حسب البيانات التي سترسلها.</p>
            <div className="border border-dashed border-white/10 rounded-xl p-6 text-center text-slate-500">
              [ نموذج: {formOpen.type} {formOpen.subType && `— ${formOpen.subType}`} ]
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button onClick={closeForm} className="px-4 py-2 rounded-xl border border-white/10 text-slate-400 hover:text-white">إلغاء</button>
              <button className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white">حفظ</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default MarketingOffers
