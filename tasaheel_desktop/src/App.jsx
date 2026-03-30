import { HashRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { AuthProvider } from './contexts/AuthContext'
import { ThemeProvider, useTheme } from './contexts/ThemeContext'
import { ToastProvider } from './contexts/ToastContext'
import ProtectedRoute from './components/ProtectedRoute'
import Navbar from './components/Navbar'
import Login from './pages/Login'
import EmployeeRegistration from './pages/EmployeeRegistration'
import SyncStatus from './components/SyncStatus'
import CustomersList from './pages/CustomersList'
import EstablishmentsList from './pages/EstablishmentsList'
import PharmacyLicenses from './pages/PharmacyLicenses'
import StoreLicenses from './pages/StoreLicenses'
import MarketingOrders from './pages/MarketingOrders'
import TashteebatOrders from './pages/TashteebatOrders'
import EfficiencyImprovement from './pages/EfficiencyImprovement'
import OfficeServices from './pages/OfficeServices'
import ManagerRegistration from './pages/ManagerRegistration'
import ManagerRegistrationPharmacyForm from './pages/ManagerRegistrationPharmacyForm'
import ManagerRegistrationOwnerForm from './pages/ManagerRegistrationOwnerForm'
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
import ActivityData from './pages/ActivityData'
import Alerts from './pages/Alerts'
import EmployeeAccountsHome from './pages/employeeAccounts/EmployeeAccountsHome'
import PunchTimeUpload from './pages/employeeAccounts/PunchTimeUpload'
import AttendanceEntries from './pages/employeeAccounts/AttendanceEntries'
import PayrollRun from './pages/employeeAccounts/PayrollRun'
import EmployeeLedger from './pages/employeeAccounts/EmployeeLedger'
import Dashboard from './pages/Dashboard'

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
        <div className="text-primary">جاري تهيئة قاعدة البيانات...</div>
      </div>
    )
  }

  return (
    <ThemeProvider>
    <ToastProvider>
    <AuthProvider>
      <Router>
        <div className="min-h-screen bg-gradient-to-br from-blue-50 to-blue-100 relative">
          {/* خلفية اللوجو - طبقة blur */}
          <LogoBackground />
          <div className="relative z-10">
          <ConditionalLayout electronAPI={window.electronAPI} />
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/employees" element={<ProtectedRoute adminOnly><EmployeeRegistration /></ProtectedRoute>} />
            <Route path="/customers" element={<ProtectedRoute permission="customers"><CustomersList /></ProtectedRoute>} />
            <Route path="/establishments" element={<ProtectedRoute permission="establishments"><EstablishmentsList /></ProtectedRoute>} />
            <Route path="/pharmacy-licenses" element={<ProtectedRoute permission="pharmacy-licenses"><PharmacyLicenses /></ProtectedRoute>} />
            <Route path="/store-licenses" element={<ProtectedRoute permission="store-licenses"><StoreLicenses /></ProtectedRoute>} />
            <Route path="/marketing-orders" element={<ProtectedRoute permission="marketing-orders"><MarketingOrders /></ProtectedRoute>} />
            <Route path="/tashteebat-orders" element={<ProtectedRoute permission="marketing-orders"><TashteebatOrders /></ProtectedRoute>} />
            <Route path="/efficiency-improvement" element={<ProtectedRoute permission="marketing-orders"><EfficiencyImprovement /></ProtectedRoute>} />
            <Route path="/office-services" element={<ProtectedRoute permission="marketing-orders"><OfficeServices /></ProtectedRoute>} />
            <Route path="/manager-registration" element={<ProtectedRoute permission="marketing-orders"><ManagerRegistration /></ProtectedRoute>} />
            <Route path="/manager-registration/pharmacies" element={<ProtectedRoute permission="marketing-orders"><ManagerRegistrationPharmacyForm /></ProtectedRoute>} />
            <Route path="/manager-registration/owner" element={<ProtectedRoute permission="marketing-orders"><ManagerRegistrationOwnerForm /></ProtectedRoute>} />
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
    </ThemeProvider>
  )
}

function LogoBackground() {
  const { isDark } = useTheme()
  return (
    <div className="fixed inset-0 flex items-center justify-center pointer-events-none z-0">
      <img
        src={isDark ? '/darkmode.png' : '/lightmode.png'}
        alt=""
        className="w-[520px] max-w-[90vw] h-auto opacity-[0.06] blur-3xl select-none"
      />
    </div>
  )
}

function ConditionalLayout({ electronAPI }) {
  const location = useLocation()
  const isLoginPage = location.pathname === '/login'
  
  if (isLoginPage) return null
  
  return (
    <>
      {electronAPI && <SyncStatus />}
      <Navbar />
    </>
  )
}

export default App
