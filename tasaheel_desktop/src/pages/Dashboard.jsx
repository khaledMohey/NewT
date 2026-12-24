import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { canAccessPharmacyLicenses } from '../config/dashboardPermissions'
import LogoImg from '../components/LogoImg'
import { getAlertsDue } from '../api/dataApi'
import { useTranslation } from 'react-i18next'
import { useLanguage } from '../contexts/LanguageContext'
import { fallbackTranslateText } from '../contexts/LanguageContext'
const RECENT_KEY = 'tasaheel_dashboard_recent'
const PINNED_KEY = 'tasaheel_dashboard_pinned'
const COLLAPSED_KEY = 'tasaheel_dashboard_collapsed'

const IconUsers = () => <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" /></svg>
const IconUser = () => <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" /></svg>
const IconBuilding = () => <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" /></svg>
const IconPill = () => <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z" /></svg>
const IconCart = () => <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" /></svg>
const IconGift = () => <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 8v13m0-13V6a2 2 0 112 2h-2zm0 0V5.5A2.5 2.5 0 109.5 8H12zm-7 4h14M5 12a2 2 0 110-4h14a2 2 0 110 4M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7" /></svg>
const IconMedical = () => <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" /></svg>
const IconHospital = () => <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" /></svg>
const IconCert = () => <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12l2 2 4-4M7.835 4.697a3.42 3.42 0 001.946-.806 3.42 3.42 0 014.438 0 3.42 3.42 0 001.946.806 3.42 3.42 0 013.138 3.138 3.42 3.42 0 00.806 1.946 3.42 3.42 0 010 4.438 3.42 3.42 0 00-.806 1.946 3.42 3.42 0 01-3.138 3.138 3.42 3.42 0 00-1.946.806 3.42 3.42 0 01-4.438 0 3.42 3.42 0 00-1.946-.806 3.42 3.42 0 01-3.138-3.138 3.42 3.42 0 00-.806-1.946 3.42 3.42 0 010-4.438 3.42 3.42 0 00.806-1.946 3.42 3.42 0 013.138-3.138z" /></svg>
const IconScale = () => <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 6l3 1m0 0l-3 9a5.002 5.002 0 006.001 0M6 7l3 9M6 7l6-2m6 2l3-1m-3 1l-3 9a5.002 5.002 0 006.001 0M18 7l3 9m-3-9l-6-2m0-2v2m0 16V5m0 16H9m3 0h3" /></svg>
const IconChart = () => <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" /></svg>
const IconMoney = () => <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
const IconTrend = () => <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" /></svg>
const IconWrench = () => <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
const IconPayroll = () => <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 14l2 2 4-4M7 4h10a2 2 0 012 2v12a2 2 0 01-2 2H7a2 2 0 01-2-2V6a2 2 0 012-2zm0 5h10" /></svg>
const IconOffice = () => <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
const IconManager = () => <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" /></svg>
const IconBox = () => <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" /></svg>
const IconBell = () => <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" /></svg>
const IconSearch = () => <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
const IconStar = () => <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20"><path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" /></svg>
const IconChevronDown = () => <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
const IconChevronLeft = () => <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
const IconSync = () => <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
const IconTrash = () => <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>

const getTimeGreeting = (t) => {
  const h = new Date().getHours()
  if (h >= 5 && h < 12) return t('dashboard.greeting.morning')
  if (h >= 12 && h < 17) return t('dashboard.greeting.afternoon')
  return t('dashboard.greeting.night')
}

const formatDate = (language) => {
  const locale = language === 'en' ? 'en-US' : 'ar-EG'
  return new Date().toLocaleDateString(locale, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
}

const loadRecent = () => {
  try {
    const s = localStorage.getItem(RECENT_KEY)
    if (!s) return []
    const arr = JSON.parse(s)
    return Array.isArray(arr) ? arr.slice(0, 6) : []
  } catch {
    return []
  }
}

const saveRecent = (item) => {
  try {
    let list = loadRecent().filter((r) => r.id !== item.id)
    list = [{ ...item, visitedAt: Date.now() }, ...list].slice(0, 6)
    localStorage.setItem(RECENT_KEY, JSON.stringify(list))
  } catch (_) {}
}

const loadPinned = () => {
  try {
    const s = localStorage.getItem(PINNED_KEY)
    if (!s) return []
    const arr = JSON.parse(s)
    return Array.isArray(arr) ? arr : []
  } catch {
    return []
  }
}

const togglePinned = (id) => {
  const list = loadPinned()
  const has = list.includes(id)
  const next = has ? list.filter((x) => x !== id) : [...list, id]
  localStorage.setItem(PINNED_KEY, JSON.stringify(next))
  return next
}

const loadCollapsed = () => {
  try {
    const s = localStorage.getItem(COLLAPSED_KEY)
    if (!s) return []
    const arr = JSON.parse(s)
    return Array.isArray(arr) ? arr : []
  } catch {
    return []
  }
}

const toggleCollapsed = (title) => {
  const list = loadCollapsed()
  const has = list.includes(title)
  const next = has ? list.filter((x) => x !== title) : [...list, title]
  localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next))
  return next
}

const sections = [
  {
    title: 'المنشآت',
    items: [
      { id: 'establishments', title: 'قوائم المنشآت', Icon: IconBuilding, path: '/establishments', description: 'إدارة قوائم المنشآت', gradient: 'from-indigo-500 to-purple-600' },
    ]
  },
  {
    title: 'العملاء',
    items: [
      { id: 'customers', title: 'قوائم العملاء', Icon: IconUser, path: '/customers', description: 'إدارة قوائم العملاء', gradient: 'from-blue-500 to-indigo-600' },
    ]
  },
  {
    title: 'التراخيص والاستشارات القانونية',
    items: [
      { id: 'pharmacy-licenses', title: 'تراخيص واستشارات قانونية', Icon: IconPill, path: '/pharmacy-licenses/dashboard', gradient: 'from-emerald-500 to-teal-600' },
    ]
  },
  {
    title: 'رفع كفاءة',
    items: [
      { id: 'efficiency-improvement', title: 'رفع كفاءة', Icon: IconTrend, path: '/efficiency-improvement', description: 'Coming Soon', gradient: 'from-teal-500 to-cyan-600' },
      { id: 'tashteebat', title: 'تشطيبات', Icon: IconWrench, path: '/tashteebat-orders', description: 'طلبات التشطيبات', gradient: 'from-emerald-500 to-teal-600' },
    ]
  },
  {
    title: 'التسويق',
    items: [
      { id: 'marketing-orders', title: 'طلبات', Icon: IconCart, path: '/marketing-orders', description: 'بيع / ايجار / استثمار', gradient: 'from-amber-500 to-orange-600' },
      { id: 'marketing-offers', title: 'عروض', Icon: IconGift, path: '/marketing-offers', gradient: 'from-rose-500 to-pink-600' },
    ]
  },
  {
    title: 'خدمات مكتبية',
    items: [
      { id: 'office-services', title: 'خدمات مكتبية', Icon: IconOffice, path: '/office-services', description: '', gradient: 'from-slate-500 to-slate-600' },
      { id: 'office-warehouse', title: 'المخزن', Icon: IconBox, path: '/office-warehouse', description: 'أصناف وكميات وتكلفة FIFO', gradient: 'from-amber-500 to-orange-600' },
    ]
  },
  {
    title: 'تسجيل مدير',
    items: [
      { id: 'manager-registration', title: 'تسجيل مدير', Icon: IconManager, path: '/manager-registration', description: '', gradient: 'from-violet-500 to-purple-600' },
    ]
  },
  {
    title: 'الإدارة',
    items: [
      { id: 'employees', title: 'تسجيل الموظفين', Icon: IconUsers, path: '/employees', description: 'إدارة وتسجيل الموظفين', gradient: 'from-cyan-500 to-blue-600' },
      { id: 'admin-data-reset', title: 'تصفير البيانات', Icon: IconTrash, path: '/admin/data-reset', description: 'مسح صفوف الجداول عبر السيرفر (مدير فقط)', gradient: 'from-red-600 to-rose-800' },
      { id: 'monthly-targets', title: 'التارجت الشهري', Icon: IconTrend, path: '/monthly-targets', description: 'إدارة تارجت الصفحات الشهري', gradient: 'from-fuchsia-500 to-violet-600' },
      { id: 'alerts', title: 'التنبيهات', Icon: IconBell, path: '/alerts', description: 'طلبات قريبة من موعد الإنجاز', gradient: 'from-amber-500 to-orange-600' },
      { id: 'reports', title: 'تقارير', Icon: IconChart, path: '/reports', description: 'عرض التقارير', gradient: 'from-cyan-500 to-blue-600' },
      { id: 'finances', title: 'الماليات', Icon: IconMoney, path: '/finances', description: 'إدارة الماليات', gradient: 'from-green-500 to-emerald-600' },
      { id: 'employee-accounts', title: 'حسابات الموظفين', Icon: IconPayroll, path: '/employee-accounts', description: 'الحضور والرواتب والخصومات', gradient: 'from-amber-500 to-yellow-600' },
      { id: 'activity-data', title: 'بيانات النشاط', Icon: IconTrend, path: '/activity-data', description: 'عرض بيانات النشاط', gradient: 'from-blue-500 to-indigo-600' },
    ]
  },
  {
    title: 'المخزون والمنتجات',
    items: [
      { id: 'product-management', title: 'إدارة المنتجات', Icon: IconBox, path: '/product-management', description: 'مخزن، بيع FIFO، تقفيل يومي', gradient: 'from-emerald-500 to-green-600' },
    ]
  },
]

const allItems = sections.flatMap((s) => s.items)

const Dashboard = () => {
  const navigate = useNavigate()
  const { user, permissions, hasPermission, loading: authLoading } = useAuth()
  const canOpenPage = (pageId) => (
    pageId === 'pharmacy-licenses'
      ? canAccessPharmacyLicenses(permissions, user?.role)
      : pageId === 'office-warehouse'
        ? (hasPermission('office-warehouse') || hasPermission('office-services') || hasPermission('marketing-orders'))
        : hasPermission(pageId)
  )
  const { t } = useTranslation()
  const { language } = useLanguage()
  const tr = useCallback((value) => (language === 'en' ? fallbackTranslateText(value || '') : value || ''), [language])
  const [moduleSearch, setModuleSearch] = useState('')
  const [recentItems, setRecentItems] = useState(loadRecent)
  const [pinnedIds, setPinnedIds] = useState(loadPinned)
  const [collapsedSections, setCollapsedSections] = useState(loadCollapsed)
  const [alertsCount, setAlertsCount] = useState(0)
  const [alertsLoading, setAlertsLoading] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [lastSync, setLastSync] = useState(null)

  const syncingRef = useRef(false)
  const handleFullSync = useCallback(async () => {
    if (!window.electronAPI?.syncFull || syncingRef.current) return
    syncingRef.current = true
    setSyncing(true)
    try {
      const res = await window.electronAPI.syncFull()
      if (res?.success) setLastSync(new Date().toLocaleTimeString(language === 'en' ? 'en-US' : 'ar-SA'))
    } catch (_) {}
    finally { syncingRef.current = false; setSyncing(false) }
  }, [language])

  useEffect(() => {
    let cancelled = false
    setAlertsLoading(true)
    getAlertsDue({ days: 90 }).then((data) => {
      if (cancelled) return
      let count = 0
      const keys = ['pharmacy_licenses', 'marketing_orders', 'marketing_offers', 'certificates', 'legal_consultations']
      keys.forEach((k) => {
        const arr = data?.[k]
        if (Array.isArray(arr)) count += arr.length
      })
      setAlertsCount(count)
    }).catch(() => {}).finally(() => {
      if (!cancelled) setAlertsLoading(false)
    })
    return () => { cancelled = true }
  }, [])

  const handleNavigate = useCallback((page, e) => {
    if (e?.target?.closest('[data-pin]')) return
    saveRecent(page)
    setRecentItems(loadRecent())
    navigate(page.path, page.openTab ? { state: { openTab: page.openTab } } : undefined)
  }, [navigate])

  const handleTogglePin = useCallback((id, e) => {
    e?.stopPropagation?.()
    const next = togglePinned(id)
    setPinnedIds(next)
  }, [])

  const handleToggleSection = useCallback((title) => {
    const next = toggleCollapsed(title)
    setCollapsedSections(next)
  }, [])

  const filteredSections = useMemo(() => {
    const q = (moduleSearch || '').trim().toLowerCase()
    if (!q) return sections
    return sections.map((s) => ({
      ...s,
      items: s.items.filter((p) =>
        tr(p.title).toLowerCase().includes(q) ||
        tr(p.description || '').toLowerCase().includes(q)
      ),
    })).filter((s) => s.items.length > 0)
  }, [moduleSearch, tr])

  const visibleSections = useMemo(() => {
    return filteredSections.map((section) => {
      const visibleItems = section.items.filter((page) =>
        page.id === 'employees' || page.id === 'monthly-targets' || page.id === 'admin-data-reset' ? user?.role === 'Admin'
        : page.id === 'alerts' ? true
        : page.id === 'product-management' ? (hasPermission('product-management') || hasPermission('finances'))
        : canOpenPage(page.id)
      )
      return { ...section, visibleItems }
    }).filter((s) => s.visibleItems.length > 0)
  }, [filteredSections, user?.role, hasPermission, permissions])

  const recentFiltered = useMemo(() => {
    return recentItems.filter((r) => {
      if ((r.id === 'employees' || r.id === 'monthly-targets' || r.id === 'admin-data-reset') && user?.role !== 'Admin') return false
      if (r.id === 'product-management') return hasPermission('product-management') || hasPermission('finances')
      if (r.id !== 'employees' && r.id !== 'alerts' && !canOpenPage(r.id)) return false
      return true
    })
  }, [recentItems, user?.role, hasPermission, permissions])

  const pinnedItems = useMemo(() => {
    return pinnedIds.map((id) => allItems.find((p) => p.id === id)).filter(Boolean)
  }, [pinnedIds])

  const cardStyle = {
    background: 'linear-gradient(135deg, rgba(30, 41, 59, 0.6) 0%, rgba(15, 23, 42, 0.8) 100%)',
    backdropFilter: 'blur(12px)',
    boxShadow: '0 4px 24px rgba(0,0,0,0.2), inset 0 1px 0 rgba(255,255,255,0.04)',
  }

  const Card = ({ page, badge, showPin = true }) => {
    const isPinned = pinnedIds.includes(page.id)
    const canShow = (page.id === 'employees' || page.id === 'monthly-targets' || page.id === 'admin-data-reset') ? user?.role === 'Admin' : page.id === 'alerts' ? true : page.id === 'product-management' ? (hasPermission('product-management') || hasPermission('finances')) : canOpenPage(page.id)
    if (!canShow) return null
    return (
      <div
        data-app-route={page.path}
        onClick={(e) => handleNavigate(page, e)}
        className="group cursor-pointer animate-[slide-up_0.5s_ease-out] h-full"
      >
        <div
          className="tasaheel-card h-full p-5 rounded-2xl border border-white/10 transition-all duration-300 relative
            hover:-translate-y-1 hover:shadow-xl hover:shadow-cyan-500/15 hover:border-cyan-500/30"
          style={cardStyle}
        >
          {badge != null && badge > 0 && (
            <span className="absolute -top-2 -right-2 min-w-[22px] h-[22px] px-1.5 rounded-full bg-amber-500 text-white text-xs font-bold flex items-center justify-center">
              {badge > 99 ? '99+' : badge}
            </span>
          )}
          {showPin && (
            <button
              data-pin
              type="button"
              onClick={(e) => handleTogglePin(page.id, e)}
              className={`absolute top-3 left-3 p-1 rounded-lg transition-opacity opacity-0 group-hover:opacity-100 hover:bg-white/10 z-10 ${isPinned ? 'opacity-100 text-amber-400' : 'text-slate-400'}`}
              title={isPinned ? t('dashboard.unpin') : t('dashboard.pin')}
            >
              <IconStar />
            </button>
          )}
          <div className="flex items-start gap-4">
            <div className={`tasaheel-card-icon w-14 h-14 rounded-xl flex items-center justify-center flex-shrink-0 bg-gradient-to-br ${page.gradient} text-white group-hover:scale-110 transition-transform duration-300`}>
              <page.Icon />
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="text-base font-bold text-white mb-1 group-hover:text-cyan-300 transition-colors">
                {tr(page.title)}
              </h3>
              {page.description ? <p className="text-slate-500 text-sm line-clamp-2">{tr(page.description)}</p> : null}
              <div className="mt-3 flex items-center gap-2 text-cyan-400 text-sm font-medium opacity-70 group-hover:opacity-100 transition-opacity">
                <span>{t('dashboard.open')}</span>
                <IconChevronLeft />
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  const hasAnyModule = sections.some((s) =>
    s.items.some((p) => {
      if (p.id === 'employees') return false
      if (p.id === 'product-management') return hasPermission('product-management') || hasPermission('finances')
      return canOpenPage(p.id)
    })
  ) || user?.role === 'Admin'

  if (authLoading) {
    return (
      <div className="min-h-screen relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900" />
        <div className="relative z-10 max-w-7xl mx-auto px-6 py-8">
          <div className="rounded-2xl border border-white/10 p-6 animate-pulse" style={{ background: 'rgba(30,41,59,0.6)' }}>
            <div className="h-8 w-48 bg-slate-600/50 rounded-lg mb-2" />
            <div className="h-4 w-64 bg-slate-600/30 rounded" />
          </div>
          <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="rounded-2xl border border-white/10 p-5 animate-pulse" style={{ background: 'rgba(30,41,59,0.6)' }}>
                <div className="flex gap-4">
                  <div className="w-14 h-14 rounded-xl bg-slate-600/50" />
                  <div className="flex-1">
                    <div className="h-4 w-3/4 bg-slate-600/50 rounded mb-2" />
                    <div className="h-3 w-full bg-slate-600/30 rounded" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen relative overflow-hidden">
      <div className="absolute inset-0 bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900" style={{ backgroundSize: '400% 400%', animation: 'gradient-shift 20s ease infinite' }} />
      <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-cyan-500/15 rounded-full blur-3xl" />
      <div className="absolute bottom-0 left-0 w-[400px] h-[400px] bg-blue-600/10 rounded-full blur-3xl" />
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-[1]" aria-hidden="true">
        <LogoImg alt="" className="w-[480px] max-w-[85vw] h-auto select-none opacity-[0.22]" />
      </div>

      <div className="relative z-10 max-w-7xl mx-auto px-6 py-8">
        {/* Header */}
        <div
          className="mb-8 p-6 rounded-2xl border border-white/10"
          style={{
            background: 'linear-gradient(135deg, rgba(15, 23, 42, 0.85) 0%, rgba(30, 41, 59, 0.6) 100%)',
            backdropFilter: 'blur(20px)',
            boxShadow: '0 8px 32px -8px rgba(0, 0, 0, 0.4), inset 0 1px 0 rgba(255,255,255,0.05)',
          }}
        >
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold text-white mb-1">
                {getTimeGreeting(t)}، {user?.username || t('dashboard.greeting.userFallback')}
              </h1>
              <p className="text-slate-400">{formatDate(language)}</p>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              {window.electronAPI?.syncFull && (
                <button
                  type="button"
                  onClick={handleFullSync}
                  disabled={syncing}
                  className="flex items-center gap-3 px-4 py-2 rounded-xl bg-cyan-500/20 border border-cyan-500/40 hover:bg-cyan-500/30 disabled:opacity-60 transition-colors"
                  title="مزامنة كاملة مع السيرفر"
                >
                  <div className={`w-10 h-10 rounded-lg bg-cyan-500/30 flex items-center justify-center ${syncing ? 'animate-spin' : ''}`}>
                    <IconSync className="text-cyan-400" />
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold text-cyan-300">{syncing ? 'جاري المزامنة...' : 'مزامنة'}</p>
                    <p className="text-xs text-slate-400">{lastSync ? `آخر تحديث: ${lastSync}` : 'تحديث كامل للنظام'}</p>
                  </div>
                </button>
              )}
              {alertsCount > 0 && (
                <div
                  data-app-route="/alerts"
                  onClick={() => navigate('/alerts')}
                  className="flex items-center gap-3 px-4 py-2 rounded-xl bg-amber-500/15 border border-amber-500/30 cursor-pointer hover:bg-amber-500/25 transition-colors"
                >
                  <div className="w-10 h-10 rounded-lg bg-amber-500/30 flex items-center justify-center">
                    <IconBell className="text-amber-400" />
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-slate-400">{t('dashboard.activeAlerts')}</p>
                    <p className="text-sm font-bold text-amber-300">{alertsLoading ? '...' : alertsCount}</p>
                  </div>
                </div>
              )}
              <button
                type="button"
                data-app-route="/profile"
                onClick={() => navigate('/profile')}
                title="البروفايل الشخصي"
                className="flex items-center gap-3 px-4 py-2 rounded-xl bg-cyan-500/10 border border-cyan-500/20 cursor-pointer hover:bg-cyan-500/20 hover:border-cyan-500/40 transition-colors text-right"
              >
                {user?.profile_photo_url ? (
                  <img src={user.profile_photo_url} alt={user?.username || 'profile'} className="w-10 h-10 rounded-lg object-cover border border-cyan-500/30 shrink-0" />
                ) : (
                  <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center shrink-0 text-white font-bold">
                    {(user?.username || 'U').slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="text-right">
                  <p className="text-xs text-slate-400">{t('dashboard.role')}</p>
                  <p className="text-sm font-semibold text-cyan-300">{user?.role === 'Admin' ? t('navbar.admin') : t('navbar.employee')}</p>
                </div>
              </button>
            </div>
          </div>
        </div>

        {/* Search */}
        <div className="mb-6">
          <div className="relative max-w-md">
            <IconSearch className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 w-5 h-5" />
            <input
              type="text"
              value={moduleSearch}
              onChange={(e) => setModuleSearch(e.target.value)}
              placeholder={t('dashboard.searchPlaceholder')}
              className="w-full pl-4 pr-12 py-3 rounded-xl bg-slate-800/50 border border-slate-600/50 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500 transition-colors"
            />
          </div>
        </div>

        {/* Pinned */}
        {pinnedItems.length > 0 && (
          <div className="mb-8">
            <h2 className="text-lg font-bold text-slate-300 mb-4 flex items-center gap-2">
              <IconStar className="w-5 h-5 text-amber-400" />
              {t('dashboard.pinned')}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
              {pinnedItems.map((page) => (
                <Card key={page.id} page={page} badge={page.id === 'alerts' ? alertsCount : null} />
              ))}
            </div>
          </div>
        )}

        {/* Recently visited */}
        {recentFiltered.length > 0 && (
          <div className="mb-8">
            <h2 className="text-lg font-bold text-slate-300 mb-4 flex items-center gap-2">
              <span className="w-1 h-6 rounded-full bg-cyan-500" />
              {t('dashboard.recentlyOpened')}
            </h2>
            <div className="flex flex-wrap gap-3">
              {recentFiltered.map((item) => {
                const page = allItems.find((p) => p.id === item.id)
                if (!page || pinnedIds.includes(page.id)) return null
                const canShow = (page.id === 'employees' || page.id === 'monthly-targets') ? user?.role === 'Admin' : page.id === 'alerts' ? true : (page.id === 'office-services' ? hasPermission('marketing-orders') || hasPermission('office-services') : page.id === 'manager-registration' ? hasPermission('marketing-orders') || hasPermission('manager-registration') : page.id === 'product-management' ? (hasPermission('product-management') || hasPermission('finances')) : canOpenPage(page.id))
                if (!canShow) return null
                return (
                  <button
                    key={page.id}
                    type="button"
                    data-app-route={page.path}
                    onClick={() => handleNavigate(page)}
                    className="flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-700/50 hover:bg-cyan-500/20 border border-slate-600/50 hover:border-cyan-500/40 text-white text-sm font-medium transition-all"
                  >
                    <page.Icon className="w-4 h-4 text-cyan-400" />
                    {tr(page.title)}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {/* Sections */}
        {visibleSections.map((section, sectionIndex) => {
          /** دمج الصف الثلاثي فقط عندما تظهر المنشآت + العملاء + التراخيص متتالية؛ وإلا كان قسم العملاء يُخفى خطأً (مثلاً: صلاحية عملاء مع منشآت دون تراخيص). */
          const firstRowTripleStart = visibleSections.findIndex(
            (s, i) =>
              s.title === 'المنشآت' &&
              visibleSections[i + 1]?.title === 'العملاء' &&
              visibleSections[i + 2]?.title === 'التراخيص والاستشارات القانونية'
          )
          const isFirstRowTriple =
            firstRowTripleStart !== -1 &&
            sectionIndex === firstRowTripleStart &&
            section.title === 'المنشآت'
          const isMergedIntoFirstRowTriple =
            firstRowTripleStart !== -1 &&
            (sectionIndex === firstRowTripleStart + 1 || sectionIndex === firstRowTripleStart + 2)
          if (isMergedIntoFirstRowTriple) return null

          const marketingSec = visibleSections.find((s) => s.title === 'التسويق')
          const efficiencySec = visibleSections.find((s) => s.title === 'رفع كفاءة')
          const officeSec = visibleSections.find((s) => s.title === 'خدمات مكتبية')
          const managerRegSec = visibleSections.find((s) => s.title === 'تسجيل مدير')
          const isMarketingEfficiencyRow = section.title === 'رفع كفاءة' && marketingSec
          const isSecondOfMarketingEfficiency = section.title === 'التسويق' && efficiencySec
          const isOfficeManagerRow = section.title === 'خدمات مكتبية' && managerRegSec
          const isSecondOfOfficeManager = section.title === 'تسجيل مدير' && officeSec
          if (isSecondOfMarketingEfficiency) return null
          if (isSecondOfOfficeManager) return null
          const renderSectionBlock = (sec, fitContent = false, equalHeight = false) => (
            <div key={sec.title} className={`flex flex-col ${fitContent ? 'flex-1 min-w-[180px]' : 'flex-1 min-w-0'}`}>
              <button
                type="button"
                onClick={() => handleToggleSection(sec.title)}
                className={`flex items-center justify-between gap-2 mb-4 text-right hover:opacity-90 transition-opacity flex-shrink-0 ${fitContent ? '' : 'w-full'}`}
              >
                <h2 className="text-lg font-bold text-slate-300 flex items-center gap-2">
                  <span className={`w-1 h-6 rounded-full bg-gradient-to-b from-cyan-500 to-blue-600 transition-transform ${collapsedSections.includes(sec.title) ? 'rotate-0' : ''}`} />
                  {tr(sec.title)}
                </h2>
                <span className={`text-slate-500 transition-transform duration-200 ${collapsedSections.includes(sec.title) ? 'rotate-90' : 'rotate-180'}`}>
                  <IconChevronDown />
                </span>
              </button>
              {!collapsedSections.includes(sec.title) && (
                <div className={`grid gap-6 items-stretch ${fitContent && equalHeight ? 'grid-cols-1 flex-1 min-h-0' : ''} ${fitContent && !equalHeight ? 'grid-cols-1 w-fit' : ''} ${!fitContent ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4' : ''}`}>
                  {sec.visibleItems.map((page) => (
                    <Card
                      key={page.id}
                      page={page}
                      badge={page.id === 'alerts' ? alertsCount : null}
                    />
                  ))}
                </div>
              )}
            </div>
          )
          if (isFirstRowTriple) {
            const sec2 = visibleSections[sectionIndex + 1]
            const sec3 = visibleSections[sectionIndex + 2]
            return (
              <div key={`row-${section.title}`} className="mb-10 animate-[slide-up_0.5s_ease-out]" style={{ animationDelay: `${sectionIndex * 80}ms`, animationFillMode: 'both' }}>
                <div className="flex flex-wrap gap-8 items-stretch">
                  {renderSectionBlock(section, true, true)}
                  {sec2 && renderSectionBlock(sec2, true, true)}
                  {sec3 && renderSectionBlock(sec3, true, true)}
                </div>
              </div>
            )
          }
          if (isMarketingEfficiencyRow) {
            const marketingItems = collapsedSections.includes('التسويق') ? [] : (marketingSec?.visibleItems || [])
            const efficiencyItems = collapsedSections.includes('رفع كفاءة') ? [] : (efficiencySec?.visibleItems || [])
            const renderBlock = (title, items) => (
              <div key={title} className="flex flex-col flex-1 min-w-0">
                <button type="button" onClick={() => handleToggleSection(title)} className="flex items-center justify-between gap-2 mb-4 text-right hover:opacity-90 transition-opacity w-full">
                  <h2 className="text-lg font-bold text-slate-300 flex items-center gap-2">
                    <span className="w-1 h-6 rounded-full bg-gradient-to-b from-cyan-500 to-blue-600" />
                    {tr(title)}
                  </h2>
                  <span className={`text-slate-500 transition-transform duration-200 ${collapsedSections.includes(title) ? 'rotate-90' : 'rotate-180'}`}><IconChevronDown /></span>
                </button>
                {items.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 items-stretch">
                    {items.map((page) => (
                      <Card key={page.id} page={page} badge={page.id === 'alerts' ? alertsCount : null} />
                    ))}
                  </div>
                )}
              </div>
            )
            return (
              <div key={`row-marketing-efficiency`} className="mb-10 animate-[slide-up_0.5s_ease-out]" style={{ animationDelay: `${sectionIndex * 80}ms`, animationFillMode: 'both' }}>
                <div className="flex flex-wrap gap-8 lg:gap-12 items-stretch">
                  {renderBlock('التسويق', marketingItems)}
                  {renderBlock('رفع كفاءة', efficiencyItems)}
                </div>
              </div>
            )
          }
          if (isOfficeManagerRow) {
            const officeItems = collapsedSections.includes('خدمات مكتبية') ? [] : (officeSec?.visibleItems || [])
            const managerItems = collapsedSections.includes('تسجيل مدير') ? [] : (managerRegSec?.visibleItems || [])
            const renderBlock = (title, items) => (
              <div key={title} className="flex flex-col flex-1 min-w-0">
                <button type="button" onClick={() => handleToggleSection(title)} className="flex items-center justify-between gap-2 mb-4 text-right hover:opacity-90 transition-opacity w-full">
                  <h2 className="text-lg font-bold text-slate-300 flex items-center gap-2">
                    <span className="w-1 h-6 rounded-full bg-gradient-to-b from-cyan-500 to-blue-600" />
                    {tr(title)}
                  </h2>
                  <span className={`text-slate-500 transition-transform duration-200 ${collapsedSections.includes(title) ? 'rotate-90' : 'rotate-180'}`}><IconChevronDown /></span>
                </button>
                {items.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 items-stretch">
                    {items.map((page) => (
                      <Card key={page.id} page={page} badge={page.id === 'alerts' ? alertsCount : null} />
                    ))}
                  </div>
                )}
              </div>
            )
            return (
              <div key={`row-office-manager`} className="mb-10 animate-[slide-up_0.5s_ease-out]" style={{ animationDelay: `${sectionIndex * 80}ms`, animationFillMode: 'both' }}>
                <div className="flex flex-wrap gap-8 lg:gap-12 items-stretch">
                  {renderBlock('خدمات مكتبية', officeItems)}
                  {renderBlock('تسجيل مدير', managerItems)}
                </div>
              </div>
            )
          }
          return (
            <div key={section.title} className="mb-10 animate-[slide-up_0.5s_ease-out]" style={{ animationDelay: `${sectionIndex * 80}ms`, animationFillMode: 'both' }}>
              <div className="flex items-start">
                {renderSectionBlock(section)}
              </div>
            </div>
          )
        })}

        {/* Empty state */}
        {!hasAnyModule && (
          <div
            className="mt-8 p-8 rounded-2xl border border-amber-500/30 text-center"
            style={{
              background: 'linear-gradient(135deg, rgba(30, 41, 59, 0.6) 0%, rgba(15, 23, 42, 0.8) 100%)',
              backdropFilter: 'blur(12px)',
            }}
          >
            <div className="w-16 h-16 rounded-full bg-amber-500/20 flex items-center justify-center mx-auto mb-4">
              <IconBell className="w-8 h-8 text-amber-400" />
            </div>
            <p className="text-amber-200 font-medium text-lg">{t('dashboard.noModulesTitle')}</p>
            <p className="text-slate-400 text-sm mt-2">{t('dashboard.noModulesDesc')}</p>
          </div>
        )}

        {hasAnyModule && visibleSections.length === 0 && moduleSearch.trim() && (
          <div className="text-center py-12 text-slate-500">
            <p>{t('dashboard.noResults', { query: moduleSearch })}</p>
          </div>
        )}
      </div>
    </div>
  )
}

export default Dashboard
