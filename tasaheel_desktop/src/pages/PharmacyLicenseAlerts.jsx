import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import * as dataApi from '../api/dataApi'
import BranchFilter from '../components/BranchFilter'
import LogoImg from '../components/LogoImg'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { canSeePharmacyLicenseTab } from '../config/dashboardPermissions'
import {
  getAlertsForRecord,
  getLicenseIssueAlertForRecord,
  getLicenseRecordDisplayName,
  LICENSE_ISSUED_DONE_AT_KEY,
  LICENSE_ISSUED_DONE_KEY,
  normalizeLocationData,
  recordHasLicenseAlerts,
  tabForLicenseRecord,
  toDateOnly,
} from '../utils/licenseAlerts'

const PAGE_SIZE = 10

export default function PharmacyLicenseAlerts() {
  const navigate = useNavigate()
  const location = useLocation()
  const { showToast } = useToast()
  const { user, permissions } = useAuth()
  const [branchFilter, setBranchFilter] = useState(null)
  const [records, setRecords] = useState([])
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [markingId, setMarkingId] = useState(null)

  const canOpen = canSeePharmacyLicenseTab(permissions, user?.role, 'حسابات عملاء التراخيص')

  const alertRecords = useMemo(
    () => (records || []).filter((record) => recordHasLicenseAlerts(record)),
    [records],
  )
  const totalPages = Math.max(1, Math.ceil(alertRecords.length / PAGE_SIZE))
  const safePage = Math.min(Math.max(1, page), totalPages)
  const pageRecords = alertRecords.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  useEffect(() => {
    if (!canOpen) return undefined
    let cancelled = false
    setLoading(true)
    dataApi.getPharmacyLicenses('', branchFilter).then((list) => {
      if (cancelled) return
      const sorted = [...(Array.isArray(list) ? list : [])].sort((a, b) =>
        String(b.updated_at || b.created_at || '').localeCompare(String(a.updated_at || a.created_at || '')),
      )
      setRecords(sorted)
      setPage(1)
    }).catch(() => {
      if (!cancelled) setRecords([])
    }).finally(() => {
      if (!cancelled) setLoading(false)
    })
    return () => { cancelled = true }
  }, [branchFilter, canOpen])

  const openRequest = (record) => {
    const tab = tabForLicenseRecord(record)
    if (!canSeePharmacyLicenseTab(permissions, user?.role, tab)) {
      showToast('ليس لديك صلاحية لفتح هذا الطلب', 'error')
      return
    }
    navigate('/pharmacy-licenses', { state: { openTab: tab, openRecord: record } })
  }

  const markIssued = async (record, event) => {
    event.stopPropagation()
    if (!record?.id || markingId) return
    const ld = normalizeLocationData(record.location_data)
    if (ld[LICENSE_ISSUED_DONE_KEY]) return
    const payloadLocation = {
      ...ld,
      [LICENSE_ISSUED_DONE_KEY]: true,
      [LICENSE_ISSUED_DONE_AT_KEY]: toDateOnly(new Date()),
    }
    setMarkingId(record.id)
    try {
      const res = await dataApi.updatePharmacyLicense(record.id, { location_data: JSON.stringify(payloadLocation) })
      if (res?.success === false) {
        showToast(res?.error || 'فشل تحديث حالة الصدور', 'error')
        return
      }
      showToast('تم تأكيد صدور الرخصة', 'success')
      setRecords((prev) => prev.map((row) => (
        row.id === record.id ? { ...row, location_data: payloadLocation } : row
      )))
    } catch {
      showToast('فشل تحديث حالة الصدور', 'error')
    } finally {
      setMarkingId(null)
    }
  }

  if (!canOpen) {
    return (
      <div className="min-h-screen flex items-center justify-center text-red-600">
        ليس لديك صلاحية لعرض تنبيهات التراخيص
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900">
      <div className="bg-blue-900/80 border-b border-white/10 py-4 px-6">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <LogoImg className="h-14 w-auto object-contain" alt="تساهيل" />
            <div>
              <h1 className="text-2xl font-bold text-white">التنبيهات</h1>
              <p className="text-slate-400 text-sm">كل التنبيهات المتأخرة، والضغط على التنبيه يفتح الطلب</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              const returnTo = location.state?.returnTo
              if (returnTo === '/pharmacy-licenses') {
                navigate('/pharmacy-licenses', { state: { openTab: location.state?.openTab || 'التراخيص' } })
                return
              }
              if (returnTo) {
                navigate(returnTo)
                return
              }
              if ((window.history.state?.idx || 0) > 0) {
                navigate(-1)
                return
              }
              navigate('/pharmacy-licenses/dashboard')
            }}
            className="px-4 py-2 rounded-xl bg-slate-700/70 hover:bg-slate-600 text-white text-sm"
          >
            رجوع
          </button>
        </div>
      </div>

      <div className="max-w-6xl mx-auto p-6 space-y-4">
        <div className="rounded-2xl border border-white/10 bg-slate-900/40 p-4 space-y-3">
          <BranchFilter value={branchFilter} onChange={(value) => { setBranchFilter(value); setPage(1) }} />
          <p className="text-slate-400 text-sm">
            {loading ? 'جاري التحميل...' : `إجمالي التنبيهات: ${alertRecords.length}`}
          </p>
        </div>

        <div className="rounded-2xl border border-white/10 bg-slate-900/40 p-4">
          {loading ? (
            <p className="text-slate-400 py-8 text-center">جاري التحميل...</p>
          ) : pageRecords.length === 0 ? (
            <p className="text-slate-400 py-8 text-center">لا توجد تنبيهات متأخرة</p>
          ) : (
            <div className="divide-y divide-white/10">
              {pageRecords.map((record) => {
                const alerts = getAlertsForRecord(record)
                const issueAlert = getLicenseIssueAlertForRecord(record)
                const name = getLicenseRecordDisplayName(record)
                return (
                  <button
                    key={record.id}
                    type="button"
                    onClick={() => openRequest(record)}
                    className="w-full text-right py-3 hover:bg-white/5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-white">{name}</span>
                      <span className="text-rose-400 text-xs font-bold">{alerts.length + (issueAlert ? 1 : 0)} تحذير</span>
                    </div>
                    <p className="text-cyan-300 text-xs mt-1">{record.license_type || 'بدون نوع'}</p>
                    {alerts.length > 0 && (
                      <p className="text-slate-400 text-sm mt-1">النقص: {alerts.map((item) => item.label).join('، ')}</p>
                    )}
                    {issueAlert && (
                      <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2">
                        <p className="text-amber-200 text-xs">تنبيه: {issueAlert.label} (مستحق منذ {issueAlert.dueDate})</p>
                        <span
                          role="button"
                          tabIndex={0}
                          onClick={(event) => markIssued(record, event)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault()
                              markIssued(record, event)
                            }
                          }}
                          className="px-2 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs"
                        >
                          {markingId === record.id ? 'جاري الحفظ...' : 'تم الصدور'}
                        </span>
                      </div>
                    )}
                    <p className="text-slate-500 text-xs mt-1">اضغط لفتح الطلب</p>
                  </button>
                )
              })}
            </div>
          )}

          {alertRecords.length > PAGE_SIZE && (
            <div className="mt-4 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setPage((current) => Math.max(1, current - 1))}
                disabled={safePage <= 1 || loading}
                className="px-3 py-1.5 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 text-slate-200 text-xs disabled:opacity-40"
              >
                السابق
              </button>
              <span className="text-slate-400 text-xs">
                صفحة {safePage} من {totalPages} — إجمالي {alertRecords.length}
              </span>
              <button
                type="button"
                onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                disabled={safePage >= totalPages || loading}
                className="px-3 py-1.5 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 text-slate-200 text-xs disabled:opacity-40"
              >
                التالي
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
