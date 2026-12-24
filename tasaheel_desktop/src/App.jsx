import { HashRouter as Router, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { AuthProvider } from './contexts/AuthContext'
import { useAuth } from './contexts/AuthContext'
import { ThemeProvider, useTheme } from './contexts/ThemeContext'
import { ToastProvider } from './contexts/ToastContext'
import { LanguageProvider } from './contexts/LanguageContext'
import ProtectedRoute from './components/ProtectedRoute'
import { PHARMACY_LICENSE_ACCESS_CODES } from './config/dashboardPermissions'
import Navbar from './components/Navbar'
import Login from './pages/Login'
import EmployeeRegistration from './pages/EmployeeRegistration'
import EmployeeProfile from './pages/EmployeeProfile'
import SyncStatus from './components/SyncStatus'
import CustomersList from './pages/CustomersList'
import EstablishmentsList from './pages/EstablishmentsList'
import PharmacyLicenses from './pages/PharmacyLicenses'
import PharmacyLicenseCustomers from './pages/PharmacyLicenseCustomers'
import PharmacyLicenseAlerts from './pages/PharmacyLicenseAlerts'
import PharmacyLicenseDashboard from './pages/PharmacyLicenseDashboard'
import StoreLicenses from './pages/StoreLicenses'
import MarketingOrders from './pages/MarketingOrders'
import TashteebatOrders from './pages/TashteebatOrders'
import EfficiencyImprovement from './pages/EfficiencyImprovement'
import OfficeServices from './pages/OfficeServices'
import OfficeWarehouse from './pages/OfficeWarehouse'
import ManagerRegistration from './pages/ManagerRegistration'
import ManagerRegistrationPharmacyForm from './pages/ManagerRegistrationPharmacyForm'
import ManagerRegistrationOwnerForm from './pages/ManagerRegistrationOwnerForm'
import ManagerRegistrationPharmacistForm from './pages/ManagerRegistrationPharmacistForm'
import ManagerRegistrationAlertsPage from './pages/ManagerRegistrationAlertsPage'
import MarketingOffers from './pages/MarketingOffers'
import PharmacyMarketingSale from './pages/PharmacyMarketingSale'
import PreliminaryInspectionSale from './pages/PreliminaryInspectionSale'
import LicensedWarehouseMarketing from './pages/LicensedWarehouseMarketing'
import PlaceWarehouseMarketing from './pages/PlaceWarehouseMarketing'
import ClinicMedicalCenterMarketing from './pages/ClinicMedicalCenterMarketing'
import MarketingOffersFollowUp from './pages/MarketingOffersFollowUp'
import Pharmacists from './pages/Pharmacists'
import PharmacistRegistration from './pages/pharmacists/PharmacistRegistration'
import PharmacistJobSeeker from './pages/pharmacists/PharmacistJobSeeker'
import EngineeringDrawingRequest from './pages/pharmacists/EngineeringDrawingRequest'
import Facilities from './pages/Facilities'
import FacilitySearchForm from './pages/facilities/FacilitySearchForm'
import Certificates from './pages/Certificates'
import Invoices from './pages/Invoices'
import LegalConsultations from './pages/LegalConsultations'
import Reports from './pages/Reports'
import Finances from './pages/Finances'
import EmployeeCustody from './pages/EmployeeCustody'
import ProductManagement from './pages/ProductManagement'
import ActivityData from './pages/ActivityData'
import Alerts from './pages/Alerts'
import EmployeeAccountsHome from './pages/employeeAccounts/EmployeeAccountsHome'
import PunchTimeUpload from './pages/employeeAccounts/PunchTimeUpload'
import AttendanceEntries from './pages/employeeAccounts/AttendanceEntries'
import PayrollRun from './pages/employeeAccounts/PayrollRun'
import EmployeeLedger from './pages/employeeAccounts/EmployeeLedger'
import Dashboard from './pages/Dashboard'
import MonthlyTargetsAdmin from './pages/MonthlyTargetsAdmin'
import AdminDataReset from './pages/AdminDataReset'
import LogoImg from './components/LogoImg'
import AuthSessionGuard from './components/AuthSessionGuard'
import { getLogoSrc } from './utils/logoUrl'
import { refreshApiConnectionState, onApiConnectionChange } from './api/dataApi'
import i18n from './i18n'

function App() {
  const [dbReady, setDbReady] = useState(false)

  useEffect(() => {
    const onRejection = (e) => {
      const reason = e?.reason
      const msg = typeof reason?.message === 'string' ? reason.message : String(reason || '')
      const isPlayPauseAbort = (reason?.name === 'AbortError' || msg.includes('AbortError')) && msg.includes('play') && msg.includes('pause')
      if (isPlayPauseAbort) {
        e.preventDefault()
        e.stopPropagation()
      }
    }
    window.addEventListener('unhandledrejection', onRejection)
    return () => window.removeEventListener('unhandledrejection', onRejection)
  }, [])

  useEffect(() => {
    if (!window.electronAPI) return
    refreshApiConnectionState()
    const unsub = onApiConnectionChange(() => refreshApiConnectionState())
    return () => { unsub() }
  }, [])

  useEffect(() => {
    // Initialize database
    if (window.electronAPI) {
      window.electronAPI.dbInit().then((result) => {
        if (result && result.success) {
          setDbReady(true)
        } else {
          console.error('Database initialization failed:', result?.error)
          setDbReady(true) // Continue anyway
        }
      }).catch((error) => {
        console.error('Database initialization error:', error)
        setDbReady(true) // Continue anyway
      })
    } else {
      setDbReady(true) // For web fallback
    }
  }, [])

  if (!dbReady) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-primary">{i18n.t('app.loadingDb')}</div>
      </div>
    )
  }

  return (
    <ThemeProvider>
    <LanguageProvider>
    <ToastProvider>
    <AuthProvider>
      <Router>
        <AuthSessionGuard />
        <div className="min-h-screen bg-slate-950 relative">
          {/* خلفية اللوجو - طبقة blur */}
          <LogoBackground />
          <div className="relative z-10">
          <GlobalNavigationShortcuts />
          <ConditionalLayout electronAPI={window.electronAPI} />
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/profile" element={<ProtectedRoute><EmployeeProfile /></ProtectedRoute>} />
            <Route path="/employees" element={<ProtectedRoute adminOnly><EmployeeRegistration /></ProtectedRoute>} />
            <Route path="/monthly-targets" element={<ProtectedRoute adminOnly><MonthlyTargetsAdmin /></ProtectedRoute>} />
            <Route path="/admin/data-reset" element={<ProtectedRoute adminOnly><AdminDataReset /></ProtectedRoute>} />
            <Route path="/customers" element={<ProtectedRoute permission="customers"><CustomersList /></ProtectedRoute>} />
            <Route path="/establishments" element={<ProtectedRoute permission="establishments"><EstablishmentsList /></ProtectedRoute>} />
            <Route path="/pharmacy-licenses" element={<ProtectedRoute permissionAny={PHARMACY_LICENSE_ACCESS_CODES}><PharmacyLicenses /></ProtectedRoute>} />
            <Route path="/pharmacy-licenses/customers" element={<ProtectedRoute permissionAny={PHARMACY_LICENSE_ACCESS_CODES}><PharmacyLicenseCustomers /></ProtectedRoute>} />
            <Route path="/pharmacy-licenses/alerts" element={<ProtectedRoute permissionAny={PHARMACY_LICENSE_ACCESS_CODES}><PharmacyLicenseAlerts /></ProtectedRoute>} />
            <Route path="/pharmacy-licenses/dashboard" element={<ProtectedRoute permissionAny={PHARMACY_LICENSE_ACCESS_CODES}><PharmacyLicenseDashboard /></ProtectedRoute>} />
            <Route path="/store-licenses" element={<ProtectedRoute permission="store-licenses"><StoreLicenses /></ProtectedRoute>} />
            <Route path="/marketing-orders" element={<ProtectedRoute permission="marketing-orders"><MarketingOrders /></ProtectedRoute>} />
            <Route path="/tashteebat-orders" element={<ProtectedRoute permission="marketing-orders"><TashteebatOrders /></ProtectedRoute>} />
            <Route path="/efficiency-improvement" element={<ProtectedRoute permission="marketing-orders"><EfficiencyImprovement /></ProtectedRoute>} />
            <Route path="/office-services" element={<ProtectedRoute permissionAny={['office-services', 'marketing-orders']}><OfficeServices /></ProtectedRoute>} />
            <Route path="/office-warehouse" element={<ProtectedRoute permissionAny={['office-warehouse', 'office-services', 'marketing-orders']}><OfficeWarehouse /></ProtectedRoute>} />
            <Route path="/manager-registration" element={<ProtectedRoute permissionAny={['manager-registration', 'marketing-orders']}><ManagerRegistration /></ProtectedRoute>} />
            <Route path="/manager-registration/pharmacies" element={<ProtectedRoute permissionAny={['manager-registration', 'marketing-orders']}><ManagerRegistrationPharmacyForm /></ProtectedRoute>} />
            <Route path="/manager-registration/owner" element={<ProtectedRoute permissionAny={['manager-registration', 'marketing-orders']}><ManagerRegistrationOwnerForm /></ProtectedRoute>} />
            <Route path="/manager-registration/pharmacists" element={<ProtectedRoute permissionAny={['manager-registration', 'marketing-orders']}><ManagerRegistrationPharmacistForm /></ProtectedRoute>} />
            <Route path="/manager-registration/alerts" element={<ProtectedRoute permissionAny={['manager-registration', 'marketing-orders']}><ManagerRegistrationAlertsPage /></ProtectedRoute>} />
            <Route path="/marketing-offers" element={<ProtectedRoute permission="marketing-offers"><MarketingOffers /></ProtectedRoute>} />
            <Route path="/marketing-offers/pharmacy-sale" element={<ProtectedRoute permission="marketing-offers"><PharmacyMarketingSale /></ProtectedRoute>} />
            <Route path="/marketing-offers/preliminary-inspection" element={<ProtectedRoute permission="marketing-offers"><PreliminaryInspectionSale /></ProtectedRoute>} />
            <Route path="/marketing-offers/licensed-warehouse" element={<ProtectedRoute permission="marketing-offers"><LicensedWarehouseMarketing /></ProtectedRoute>} />
            <Route path="/marketing-offers/place-warehouse" element={<ProtectedRoute permission="marketing-offers"><PlaceWarehouseMarketing /></ProtectedRoute>} />
            <Route path="/marketing-offers/clinic-medical-center" element={<ProtectedRoute permission="marketing-offers"><ClinicMedicalCenterMarketing /></ProtectedRoute>} />
            <Route path="/marketing-offers/follow-up" element={<ProtectedRoute permission="marketing-offers"><MarketingOffersFollowUp /></ProtectedRoute>} />
            <Route path="/pharmacists" element={<ProtectedRoute permission="pharmacists"><Pharmacists /></ProtectedRoute>} />
            <Route path="/pharmacists/registration" element={<ProtectedRoute permission="pharmacists"><PharmacistRegistration /></ProtectedRoute>} />
            <Route path="/pharmacists/job-seeker" element={<ProtectedRoute permission="pharmacists"><PharmacistJobSeeker /></ProtectedRoute>} />
            <Route path="/pharmacists/engineering-drawing" element={<ProtectedRoute permission="pharmacists"><EngineeringDrawingRequest /></ProtectedRoute>} />
            <Route path="/facilities" element={<ProtectedRoute permission="facilities"><Facilities /></ProtectedRoute>} />
            <Route path="/facilities/search-form" element={<ProtectedRoute permission="facilities"><FacilitySearchForm /></ProtectedRoute>} />
            <Route path="/certificates" element={<ProtectedRoute permission="certificates"><Certificates /></ProtectedRoute>} />
            <Route path="/invoices" element={<ProtectedRoute permission="invoices"><Invoices /></ProtectedRoute>} />
            <Route path="/legal-consultations" element={<Navigate to="/pharmacy-licenses" replace state={{ openTab: 'استشارات قانونية' }} />} />
            <Route path="/reports" element={<ProtectedRoute permission="reports"><Reports /></ProtectedRoute>} />
            <Route path="/finances" element={<ProtectedRoute permission="finances"><Finances /></ProtectedRoute>} />
            <Route path="/employee-custody" element={<ProtectedRoute permission="finances"><EmployeeCustody /></ProtectedRoute>} />
            <Route path="/product-management" element={<ProtectedRoute permissionAny={['product-management', 'finances']}><ProductManagement /></ProtectedRoute>} />
            <Route path="/employee-accounts" element={<ProtectedRoute permission="employee-accounts"><EmployeeAccountsHome /></ProtectedRoute>} />
            <Route path="/employee-accounts/punch-upload" element={<ProtectedRoute permission="employee-accounts"><PunchTimeUpload /></ProtectedRoute>} />
            <Route path="/employee-accounts/attendance" element={<ProtectedRoute permission="employee-accounts"><AttendanceEntries /></ProtectedRoute>} />
            <Route path="/employee-accounts/payroll" element={<ProtectedRoute permission="employee-accounts"><PayrollRun /></ProtectedRoute>} />
            <Route path="/employee-accounts/ledger" element={<ProtectedRoute permission="employee-accounts"><EmployeeLedger /></ProtectedRoute>} />
            <Route path="/activity-data" element={<ProtectedRoute permission="activity-data"><ActivityData /></ProtectedRoute>} />
            <Route path="/alerts" element={<ProtectedRoute><Alerts /></ProtectedRoute>} />
            <Route
              path="/dashboard"
              element={
                <ProtectedRoute>
                  <Dashboard />
                </ProtectedRoute>
              }
            />
            <Route path="/" element={<Navigate to="/login" replace />} />
          </Routes>
          </div>
        </div>
      </Router>
    </AuthProvider>
    </ToastProvider>
    </LanguageProvider>
    </ThemeProvider>
  )
}

function LogoBackground() {
  const { isDark } = useTheme()
  return (
    <div className="fixed inset-0 flex items-center justify-center pointer-events-none z-0">
      <img
        src={getLogoSrc(isDark)}
        alt=""
        className="w-[520px] max-w-[90vw] h-auto opacity-[0.06] blur-3xl select-none"
      />
    </div>
  )
}

function ConditionalLayout({ electronAPI }) {
  const location = useLocation()
  const { user } = useAuth()
  const isLoginPage = location.pathname === '/login'
  const [printAt, setPrintAt] = useState('')
  const [originalTitle, setOriginalTitle] = useState('')

  useEffect(() => {
    const updatePrintTime = () => {
      try {
        const d = new Date()
        const datePart = d.toLocaleDateString('en-GB', { year: 'numeric', month: '2-digit', day: '2-digit' })
        const timePart = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })
        setPrintAt(`${datePart} ${timePart}`)
      } catch {
        setPrintAt(new Date().toString())
      }
    }
    const onBeforePrint = () => {
      updatePrintTime()
      try {
        setOriginalTitle(document.title || '')
        document.title = ' '
      } catch {
        // ignore
      }
    }
    const onAfterPrint = () => {
      try {
        if (originalTitle) document.title = originalTitle
      } catch {
        // ignore
      }
    }
    updatePrintTime()
    window.addEventListener('beforeprint', onBeforePrint)
    window.addEventListener('afterprint', onAfterPrint)
    return () => {
      window.removeEventListener('beforeprint', onBeforePrint)
      window.removeEventListener('afterprint', onAfterPrint)
    }
  }, [originalTitle])

  if (isLoginPage) return null
  
  return (
    <>
      {electronAPI && <div className="print-hide"><SyncStatus /></div>}
      <Navbar />
      <div className="print-only hidden max-w-7xl mx-auto px-6 pt-2">
        <div className="flex flex-row-reverse items-center justify-between border-b border-slate-300 pb-2">
          <LogoImg className="h-10 w-auto object-contain" alt="تساهيل" />
          <p className="text-left text-sm text-slate-700 whitespace-nowrap">
            {printAt} | {user?.username || '-'}
          </p>
        </div>
      </div>
    </>
  )
}

function buildHashAppUrl(hashPath) {
  const base = String(window.location.href || '').split('#')[0] || window.location.origin + window.location.pathname
  const p = String(hashPath || '/').trim() || '/'
  const path = p.startsWith('/') ? p : `/${p}`
  return `${base}#${path}`
}

/** رابط تبويب جديد: رابط `<a>`، أو عنصر فيه `data-app-route`، وإلا الصفحة الحالية (HashRouter). */
function resolveOpenInNewTabUrl(target, reactLocation) {
  const anchor = target?.closest?.('a[href]')
  const raw = anchor?.getAttribute?.('href')?.trim()
  if (raw && !/^javascript:/i.test(raw)) {
    if (/^https?:\/\//i.test(raw) || raw.startsWith('//')) return raw
    if (/^mailto:/i.test(raw) || /^tel:/i.test(raw)) return raw
    if (raw.startsWith('#')) return buildHashAppUrl(raw.slice(1))
    if (raw.startsWith('/')) return buildHashAppUrl(raw)
    return buildHashAppUrl(`/${raw}`)
  }
  if (!target?.closest?.('[data-pin]')) {
    const routed = target?.closest?.('[data-app-route]')
    const routeAttr = routed?.getAttribute?.('data-app-route')?.trim()
    if (routeAttr && !/^javascript:/i.test(routeAttr)) {
      const r = routeAttr.startsWith('/') ? routeAttr : `/${routeAttr}`
      return buildHashAppUrl(r)
    }
  }
  const path = `${reactLocation.pathname || '/'}${reactLocation.search || ''}`
  return buildHashAppUrl(path)
}

function GlobalNavigationShortcuts() {
  const location = useLocation()
  const navigate = useNavigate()
  const [ctxMenu, setCtxMenu] = useState({ open: false, x: 0, y: 0, urlToOpen: '' })

  useEffect(() => {
    const isEditableTarget = (t) => {
      if (!t || !(t instanceof HTMLElement)) return false
      const tag = (t.tagName || '').toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return true
      if (t.isContentEditable) return true
      return false
    }

    const onKeyDown = (e) => {
      if (e.key !== 'Backspace') return
      if (isEditableTarget(e.target)) return
      e.preventDefault()
      navigate(-1)
    }

    const onContextMenu = (e) => {
      e.preventDefault()
      const urlToOpen = resolveOpenInNewTabUrl(e.target, location)
      setCtxMenu({ open: true, x: e.clientX, y: e.clientY, urlToOpen })
    }

    const close = () => setCtxMenu((m) => (m.open ? { ...m, open: false } : m))

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('contextmenu', onContextMenu)
    window.addEventListener('click', close)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('contextmenu', onContextMenu)
      window.removeEventListener('click', close)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [navigate, location])

  const openCurrentInNewTab = () => {
    const url = ctxMenu.urlToOpen || resolveOpenInNewTabUrl(document.body, location)
    window.open(url, '_blank', 'noopener,noreferrer')
    setCtxMenu((m) => ({ ...m, open: false }))
  }

  if (!ctxMenu.open) return null

  return (
    <div
      className="fixed z-[9999] min-w-[170px] rounded-lg border border-slate-600/70 bg-slate-900/95 shadow-xl overflow-hidden"
      style={{ left: `${ctxMenu.x}px`, top: `${ctxMenu.y}px` }}
      role="menu"
      onMouseDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        onClick={openCurrentInNewTab}
        className="w-full text-left px-3 py-2 text-sm text-slate-100 hover:bg-cyan-600/30"
      >
        Open in new tab
      </button>
    </div>
  )
}

export default App
