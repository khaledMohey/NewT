import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import LogoImg from '../components/LogoImg'
import { getAlertsDue } from '../api/dataApi'
import { triggerPrint } from '../utils/print'
import MonthlyTargetProgress from '../components/MonthlyTargetProgress'

const cardStyle = {
  background: 'linear-gradient(135deg, rgba(30, 41, 59, 0.75) 0%, rgba(15, 23, 42, 0.9) 100%)',
  backdropFilter: 'blur(16px)',
  boxShadow: '0 8px 32px rgba(0,0,0,0.25), inset 0 1px 0 rgba(255,255,255,0.06)',
}

const OPTIONS = [
  {
    id: 'pharmacies',
    path: '/manager-registration/pharmacies',
    title: 'للصيدليات',
    subtitle: 'تسجيل مدير للصيدليات',
    gradient: 'from-emerald-500 via-teal-500 to-cyan-600',
    icon: (
      <svg className="w-12 h-12" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z" />
      </svg>
    ),
  },
  {
    id: 'owner',
    path: '/manager-registration/owner',
    title: 'صاحب',
    subtitle: 'تسجيل صاحب المنشأة',
    gradient: 'from-violet-500 via-purple-500 to-fuchsia-600',
    icon: (
      <svg className="w-12 h-12" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
      </svg>
    ),
  },
  {
    id: 'pharmacists',
    path: '/manager-registration/pharmacists',
    title: 'المديرين',
    subtitle: 'تسجيل المديرين',
    gradient: 'from-amber-500 via-orange-500 to-rose-500',
    icon: (
      <svg className="w-12 h-12" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
      </svg>
    ),
  },
  {
    id: 'alerts',
    path: '/manager-registration/alerts',
    title: 'التنبيهات',
    subtitle: 'من التسجيل حتى موعد الحاجة للمدير',
    gradient: 'from-rose-500 via-red-500 to-orange-600',
    icon: (
      <svg className="w-12 h-12" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
      </svg>
    ),
  },
]

export default function ManagerRegistration() {
  const navigate = useNavigate()
  const [alertsCount, setAlertsCount] = useState(0)
  const handlePrintCurrentView = () => {
    triggerPrint()
  }

  useEffect(() => {
    let cancelled = false
    const loadAlertsCount = async () => {
      try {
        const data = await getAlertsDue({ days: 366 })
        if (cancelled) return
        const list = Array.isArray(data?.manager_registration_pharmacy) ? data.manager_registration_pharmacy : []
        setAlertsCount(list.length)
      } catch {
        if (!cancelled) setAlertsCount(0)
      }
    }
    loadAlertsCount()
    const id = window.setInterval(loadAlertsCount, 60000)
    return () => {
      cancelled = true
      window.clearInterval(id)
    }
  }, [])

  const options = useMemo(
    () => OPTIONS.map((opt) => (opt.id === 'alerts' ? { ...opt, badge: alertsCount } : opt)),
    [alertsCount],
  )

  const handleSelect = (option) => {
    if (option.id === 'pharmacies') {
      navigate('/manager-registration/pharmacies')
    }
    if (option.id === 'owner') {
      navigate('/manager-registration/owner')
    }
    if (option.id === 'pharmacists') {
      navigate('/manager-registration/pharmacists')
    }
    if (option.id === 'alerts') {
      navigate('/manager-registration/alerts')
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-indigo-950/40 to-slate-900">
      <style>{`
        @page { size: A4; margin: 12mm; }
        @media print {
          .print-hide { display: none !important; }
          .print-main, .print-main * {
            color: #111827 !important;
            background: transparent !important;
            border-color: #d1d5db !important;
            box-shadow: none !important;
          }
        }
      `}</style>
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-0 right-0 w-[600px] h-[600px] bg-violet-500/10 rounded-full blur-3xl" />
        <div className="absolute bottom-0 left-0 w-[500px] h-[500px] bg-cyan-500/10 rounded-full blur-3xl" />
      </div>

      <header className="print-hide relative z-10 border-b border-white/10 bg-slate-900/70 backdrop-blur-xl">
        <div className="max-w-6xl mx-auto px-6 py-6">
          <div className="flex items-center gap-5">
            <button
              type="button"
              data-app-route="/dashboard"
              onClick={() => navigate('/dashboard')}
              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white transition-colors"
              aria-label="العودة للوحة التحكم"
            >
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <LogoImg className="h-14 w-auto object-contain shrink-0" alt="تساهيل" />
            <div>
              <h1 className="text-2xl font-bold text-white tracking-tight">تسجيل مدير</h1>
              <p className="text-slate-400 text-sm mt-0.5">اختر نوع التسجيل المطلوب</p>
            </div>
          </div>
        </div>
      </header>

      <main className="relative z-10 max-w-6xl mx-auto px-6 py-14">
        <MonthlyTargetProgress sectionKey="manager_registration" />
        <div className="print-hide mb-4 flex justify-end">
          <button
            type="button"
            onClick={handlePrintCurrentView}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium"
          >
            طباعة A4
          </button>
        </div>
        <div className="print-main grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-8">
          {options.map((option) => (
            <button
              key={option.id}
              type="button"
              data-app-route={option.path}
              onClick={() => handleSelect(option)}
              className="group relative text-right rounded-2xl border border-white/10 overflow-hidden transition-all duration-300 hover:-translate-y-2 hover:shadow-2xl hover:shadow-violet-500/20 hover:border-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
              style={cardStyle}
            >
              {option.id === 'alerts' && (option.badge || 0) > 0 && (
                <span className="absolute top-3 right-3 min-w-[26px] h-[26px] px-2 rounded-full bg-amber-500 text-white text-xs font-bold flex items-center justify-center shadow-lg">
                  {option.badge > 99 ? '99+' : option.badge}
                </span>
              )}
              <div className="p-8 flex flex-col items-end h-full">
                <div
                  className={`w-20 h-20 rounded-2xl flex items-center justify-center mb-6 bg-gradient-to-br ${option.gradient} text-white shadow-lg group-hover:scale-110 transition-transform duration-300`}
                >
                  {option.icon}
                </div>
                <h2 className="text-xl font-bold text-white mb-2 group-hover:text-violet-200 transition-colors">
                  {option.title}
                </h2>
                <p className="text-slate-400 text-sm leading-relaxed">
                  {option.subtitle}
                </p>
                <div className="mt-6 flex items-center gap-2 text-violet-400 text-sm font-medium opacity-80 group-hover:opacity-100 transition-opacity">
                  <span>اختر</span>
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                  </svg>
                </div>
              </div>
              <div
                className={`h-1 bg-gradient-to-l ${option.gradient} opacity-0 group-hover:opacity-100 transition-opacity duration-300`}
              />
            </button>
          ))}
        </div>

        <p className="text-center text-slate-500 text-sm mt-12">
          اختر أحد الخيارات أعلاه لمتابعة عملية التسجيل
        </p>
      </main>
    </div>
  )
}
