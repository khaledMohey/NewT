import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import LogoImg from '../components/LogoImg'

const PHARMACIST_BUTTONS = [
  { id: 1, title: 'تسجيل صيدلي', sub: 'صاحب — مدير دائم — مدير فتح وغلق', keywords: 'صيدلي تسجيل صاحب مدير', path: '/pharmacists/registration' },
  { id: 2, title: 'مقترح نموذج صيدلي باحث عن عمل', sub: 'نموذج صيدلي يبحث عن عمل', keywords: 'صيدلي باحث عمل نموذج', path: '/pharmacists/job-seeker' },
  { id: 3, title: 'طلب رسم هندسي جديد', sub: 'طلب رسم هندسي', keywords: 'رسم هندسي طلب', path: '/pharmacists/engineering-drawing' },
]

const Pharmacists = () => {
  const navigate = useNavigate()
  const [searchQuery, setSearchQuery] = useState('')

  const getOnClick = (btn) => () => navigate(btn.path)

  const buttons = useMemo(() => {
    const q = (searchQuery || '').trim().toLowerCase()
    if (!q) return PHARMACIST_BUTTONS
    return PHARMACIST_BUTTONS.filter(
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
            <button type="button" data-app-route="/dashboard" onClick={() => navigate('/dashboard')} className="p-2 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 text-white">
              ← رجوع
            </button>
            <LogoImg className="h-16 w-auto object-contain" alt="تساهيل" />
            <div>
              <h1 className="text-2xl font-bold text-white">تساهيل الصيادلة</h1>
              <p className="text-slate-400 text-sm">تسجيل الصيادلة والنماذج والطلبات</p>
            </div>
          </div>
          <LogoImg className="h-16 w-auto object-contain" alt="تساهيل" />
        </div>
      </div>

      <div className="max-w-7xl mx-auto p-6">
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
          <p className="text-slate-400 text-sm mt-1">ابحث باسم الخدمة أو النموذج</p>
        </div>

        {/* قائمة الخدمات */}
        <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-6">
          <h2 className="text-lg font-bold text-slate-300 mb-4 flex items-center gap-2">
            <span className="w-1 h-6 rounded-full bg-gradient-to-b from-cyan-500 to-blue-600" />
            اختر نوع الخدمة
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
    </div>
  )
}

export default Pharmacists
