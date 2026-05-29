import { useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { useTheme } from '../contexts/ThemeContext'
import { useLanguage } from '../contexts/LanguageContext'
import { useTranslation } from 'react-i18next'

const Navbar = () => {
  const navigate = useNavigate()
  const location = useLocation()
  const { user, logout } = useAuth()
  const { isDark, toggleTheme } = useTheme()
  const { language, toggleLanguage } = useLanguage()
  const { t } = useTranslation()
  const isDashboard = location.pathname === '/dashboard'

  return (
    <div 
      className="print-hide sticky top-0 z-50 border-b border-white/5"
      style={{
        background: 'linear-gradient(180deg, rgba(15, 23, 42, 0.95) 0%, rgba(15, 23, 42, 0.9) 100%)',
        backdropFilter: 'blur(20px)',
      }}
    >
      <div className="max-w-7xl mx-auto px-6 py-3">
        <div className="flex justify-between items-center">
          <div className="flex items-center gap-4">
            {!isDashboard && (
              <button
                type="button"
                data-app-route="/dashboard"
                onClick={() => navigate('/dashboard')}
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 
                  text-slate-300 hover:text-white transition-all duration-300 text-sm font-medium"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
                </svg>
                {t('navbar.back')}
              </button>
            )}
            <div className="flex items-center gap-3">
              <img
                src={isDark ? '/darkmode.png' : '/lightmode.png'}
                alt={t('navbar.appName')}
                className="h-14 w-auto object-contain"
              />
              <div>
                <h1 className="text-xl font-bold text-white">{t('navbar.appName')}</h1>
                <p className="text-slate-500 text-xs">{t('navbar.appSubtitle')}</p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={toggleLanguage}
              title={language === 'ar' ? t('navbar.switchToEnglish') : t('navbar.switchToArabic')}
              className="flex items-center justify-center w-10 h-10 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 hover:text-white transition-all duration-300"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 2a10 10 0 100 20 10 10 0 000-20zm0 0c2.8 2.7 4.5 6.2 4.5 10S14.8 19.3 12 22m0-20C9.2 4.7 7.5 8.2 7.5 12s1.7 7.3 4.5 10m-9.5-10h19" />
              </svg>
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              title={isDark ? t('navbar.lightMode') : t('navbar.darkMode')}
              className="flex items-center justify-center w-10 h-10 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 hover:text-white transition-all duration-300"
            >
              {isDark ? (
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
                </svg>
              ) : (
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
                </svg>
              )}
            </button>
            <button
              type="button"
              onClick={() => navigate('/profile')}
              title="البروفايل الشخصي"
              className="hidden sm:flex items-center gap-3 text-left px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/5 hover:border-cyan-500/30 transition-all"
            >
              {user?.profile_photo_url ? (
                <img src={user.profile_photo_url} alt={user?.username || 'profile'} className="w-10 h-10 rounded-xl object-cover border border-cyan-500/30" />
              ) : (
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-500 to-blue-700 flex items-center justify-center text-white font-bold">
                  {(user?.username || 'U').slice(0, 1).toUpperCase()}
                </div>
              )}
              <div>
                <p className="text-sm font-semibold text-white">{user?.username}</p>
                <p className="text-xs text-cyan-400/90">{user?.role === 'Admin' ? t('navbar.admin') : t('navbar.employee')}</p>
              </div>
            </button>
            <button
              onClick={logout}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-red-500/20 hover:bg-red-500/30 
                border border-red-500/30 hover:border-red-500/50 text-red-300 hover:text-red-200 
                transition-all duration-300 text-sm font-medium"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
              </svg>
              {t('navbar.logout')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export default Navbar
