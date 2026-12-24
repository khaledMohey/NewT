import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import * as dataApi from '../api/dataApi'
import BranchFilter from '../components/BranchFilter'
import LogoImg from '../components/LogoImg'
import { useAuth } from '../contexts/AuthContext'
import { canSeePharmacyLicenseTab } from '../config/dashboardPermissions'
import ConfirmDialog from '../components/ConfirmDialog'
import { isLicenseCancelled } from '../utils/licenseAlerts'
import WhatsAppSendButton from '../components/WhatsAppSendButton'

const esc = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')

const PAGE_SIZE = 20
const DEFAULT_LICENSE_TYPES = ['صيدلية عامة', 'محل خزن تابع صيدلية', 'صيدلية خاصة بمستشفى', 'مخازن', 'ملحق تابع مخزن ادوية', 'عيادة خاصة', 'عيادة تخصصية', 'مركز طبي متخصص', 'مستشفى']
const NON_LICENSE_TYPES = new Set(['نقل ملكية', 'تجديد مدة سريان مخزن', 'استخراج بدل فاقد', 'رسم هندسي', 'إلغاء ترخيص', 'استشارات قانونية'])

const mergeLicenseTypes = (types, records = []) => {
  const merged = []
  const push = (name) => {
    const value = String(name || '').trim()
    if (!value || NON_LICENSE_TYPES.has(value) || value.startsWith('تعديل رسم هندسي') || merged.includes(value)) return
    merged.push(value)
  }
  ;(Array.isArray(types) ? types : []).forEach(push)
  DEFAULT_LICENSE_TYPES.forEach(push)
  records.forEach((row) => push(row?.license_type))
  return merged
}

const displayName = (record) => {
  const client = String(record?.client_name || '').trim()
  if (client) return client
  return 'بدون اسم'
}

export default function PharmacyLicenseCustomers() {
  const navigate = useNavigate()
  const { user, permissions } = useAuth()
  const [branchFilter, setBranchFilter] = useState(null)
  const [licenseTypes, setLicenseTypes] = useState(DEFAULT_LICENSE_TYPES)
  const [typeFilter, setTypeFilter] = useState('')
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [records, setRecords] = useState([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [reloadKey, setReloadKey] = useState(0)
  const [confirm, setConfirm] = useState(null)
  const [cancelError, setCancelError] = useState('')

  const canOpen = canSeePharmacyLicenseTab(permissions, user?.role, 'التراخيص')
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const safePage = Math.min(Math.max(1, page), totalPages)

  useEffect(() => {
    const timer = setTimeout(() => {
      const next = search.trim()
      setDebouncedSearch((prev) => {
        if (prev !== next) setPage(1)
        return next
      })
    }, 300)
    return () => clearTimeout(timer)
  }, [search])

  useEffect(() => {
    let cancelled = false
    dataApi.getPharmacyLicenseTypes().then((types) => {
      if (!cancelled) setLicenseTypes(mergeLicenseTypes(types))
    }).catch(() => {
      if (!cancelled) setLicenseTypes(DEFAULT_LICENSE_TYPES)
    })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    dataApi.getPharmacyLicenses(debouncedSearch, branchFilter, typeFilter || null, {
      limit: PAGE_SIZE,
      offset: (safePage - 1) * PAGE_SIZE,
      licensesOnly: true,
    }).then((result) => {
      if (cancelled) return
      const items = (Array.isArray(result?.items) ? result.items : []).filter((row) => !isLicenseCancelled(row))
      setRecords(items)
      setTotal(Number(result?.total || 0))
      setLicenseTypes((prev) => mergeLicenseTypes(prev, items))
    }).catch(() => {
      if (!cancelled) {
        setRecords([])
        setTotal(0)
      }
    }).finally(() => {
      if (!cancelled) setLoading(false)
    })
    return () => { cancelled = true }
  }, [branchFilter, typeFilter, debouncedSearch, safePage, reloadKey])

  const pageLabel = useMemo(() => {
    if (!total) return 'العدد: 0'
    const from = (safePage - 1) * PAGE_SIZE + 1
    const to = Math.min(total, safePage * PAGE_SIZE)
    return `عرض ${from}–${to} من ${total}`
  }, [safePage, total])

  if (!canOpen) {
    return (
      <div className="min-h-screen flex items-center justify-center text-red-600">
        ليس لديك صلاحية لعرض عملاء التراخيص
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
              <h1 className="text-2xl font-bold text-white">عملاء التراخيص</h1>
              <p className="text-slate-400 text-sm">كل العملاء مع فلتر نوع الترخيص</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate('/pharmacy-licenses', { state: { openTab: 'التراخيص' } })}
            className="px-4 py-2 rounded-xl bg-slate-700/70 hover:bg-slate-600 text-white text-sm"
          >
            رجوع للتراخيص
          </button>
        </div>
      </div>

      <div className="max-w-6xl mx-auto p-6 space-y-4">
        <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-4 space-y-3">
          <BranchFilter value={branchFilter} onChange={(value) => { setBranchFilter(value); setPage(1) }} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث بالاسم، التليفون، الرقم القومي، أو نوع الترخيص"
            className="w-full px-3 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500 text-sm focus:outline-none focus:border-cyan-500"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => { setTypeFilter(''); setPage(1) }}
              className={`px-3 py-1.5 rounded-lg text-sm ${!typeFilter ? 'bg-cyan-500/30 text-cyan-100 border border-cyan-400/50' : 'bg-slate-700/50 text-slate-300 border border-transparent'}`}
            >
              كل الأنواع
            </button>
            {licenseTypes.map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => { setTypeFilter(type); setPage(1) }}
                className={`px-3 py-1.5 rounded-lg text-sm ${typeFilter === type ? 'bg-cyan-500/30 text-cyan-100 border border-cyan-400/50' : 'bg-slate-700/50 text-slate-300 border border-transparent'}`}
              >
                {type}
              </button>
            ))}
          </div>
          <p className="text-slate-400 text-sm">{pageLabel}</p>
        </div>

        <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-4">
          {loading ? (
            <p className="text-slate-400 py-8 text-center">جاري التحميل...</p>
          ) : records.length === 0 ? (
            <p className="text-slate-400 py-8 text-center">لا يوجد عملاء مطابقين</p>
          ) : (
            <div className="space-y-2">
              {cancelError ? <p className="text-rose-300 text-sm text-center mb-2">{cancelError}</p> : null}
              {records.map((row) => (
                <div
                  key={row.id}
                  className="flex items-center gap-2 p-3 rounded-xl bg-slate-700/30 border border-transparent"
                >
                  <button
                    type="button"
                    onClick={() => navigate('/pharmacy-licenses', { state: { openTab: 'التراخيص', openRecord: row } })}
                    className="flex-1 text-right hover:text-cyan-100"
                  >
                    <div className="text-white font-medium">{displayName(row)}</div>
                    <div className="text-slate-400 text-sm mt-1">
                      {row.license_type || 'بدون نوع'}
                      {row.client_mobile ? ` — ${row.client_mobile}` : ''}
                      {row.client_national_id ? ` — ${row.client_national_id}` : ''}
                    </div>
                  </button>
                  <WhatsAppSendButton
                    phone={row.client_mobile || row.client_phone}
                    filename="license-request.pdf"
                    label="واتساب"
                    className="px-3 py-1.5 rounded-lg bg-green-700 hover:bg-green-600 text-white text-xs shrink-0 disabled:opacity-50"
                    getHtml={() => `<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>ملف طلب ترخيص</title></head><body style="font-family:Tahoma;padding:16px"><h1>ملف طلب ترخيص</h1><p>العميل: ${esc(displayName(row))}</p><p>التليفون: ${esc(row.client_mobile || row.client_phone || '')}</p><p>النوع: ${esc(row.license_type || '')}</p><p>العنوان: ${esc(row.client_address || '')}</p><p>الرقم القومي: ${esc(row.client_national_id || '')}</p></body></html>`}
                  />
                  <button
                    type="button"
                    onClick={() => setConfirm(row)}
                    className="px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-600 text-white text-xs shrink-0"
                  >
                    إلغاء الترخيص
                  </button>
                </div>
              ))}
            </div>
          )}
          {total > PAGE_SIZE && (
            <div className="mt-4 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={safePage <= 1 || loading}
                className="px-3 py-1.5 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 text-slate-200 text-xs disabled:opacity-40"
              >
                السابق
              </button>
              <span className="text-slate-400 text-xs">
                صفحة {safePage} من {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages || loading}
                className="px-3 py-1.5 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 text-slate-200 text-xs disabled:opacity-40"
              >
                التالي
              </button>
            </div>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={!!confirm}
        title="إلغاء الترخيص"
        message={confirm ? `إلغاء ترخيص «${displayName(confirm)}»؟ سيتم إلغاء كل معاملاته المرتبطة.` : ''}
        confirmLabel="إلغاء الترخيص"
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          const row = confirm
          setConfirm(null)
          if (!row?.id) return
          setCancelError('')
          const res = await dataApi.cancelPharmacyLicense(row.id)
          if (res?.success === false) {
            setCancelError(res.error || 'فشل إلغاء الترخيص')
            return
          }
          if (records.length <= 1 && safePage > 1) setPage((p) => Math.max(1, p - 1))
          else setReloadKey((value) => value + 1)
        }}
      />
    </div>
  )
}
