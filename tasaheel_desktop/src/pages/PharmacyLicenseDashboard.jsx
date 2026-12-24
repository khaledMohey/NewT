import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import * as dataApi from '../api/dataApi'
import BranchFilter from '../components/BranchFilter'
import LogoImg from '../components/LogoImg'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { canSeePharmacyLicenseTab } from '../config/dashboardPermissions'

const PAGE_SIZE = 20

const StatBox = ({ label, value, hint, onClick, tone = 'cyan' }) => {
  const tones = {
    cyan: 'border-cyan-500/30 hover:border-cyan-400',
    amber: 'border-amber-500/30 hover:border-amber-400',
    emerald: 'border-emerald-500/30 hover:border-emerald-400',
    rose: 'border-rose-500/30 hover:border-rose-400',
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className={`text-right rounded-2xl border bg-slate-900/50 p-4 transition-colors ${tones[tone] || tones.cyan}`}
    >
      <p className="text-slate-400 text-sm">{label}</p>
      <p className="text-3xl font-bold text-white mt-2">{value}</p>
      {hint ? <p className="text-slate-500 text-xs mt-2">{hint}</p> : null}
    </button>
  )
}

export default function PharmacyLicenseDashboard() {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const { user, permissions } = useAuth()
  const canOpen = canSeePharmacyLicenseTab(permissions, user?.role, 'التراخيص')
  const canSeeAlerts = canSeePharmacyLicenseTab(permissions, user?.role, 'حسابات عملاء التراخيص')
  const sectionLinks = [
    { label: 'التراخيص', tab: 'التراخيص' },
    { label: 'حسابات عملاء التراخيص', tab: 'حسابات عملاء التراخيص' },
    { label: 'التنبيهات', alerts: true },
    { label: 'نقل الملكية', tab: 'نقل الملكية' },
    { label: 'تعديل رسم هندسي', tab: 'تعديل رسم هندسي' },
    { label: 'تجديد مدة سريان مخزن', tab: 'تجديد مدة سريان مخزن' },
    { label: 'استشارات قانونية', tab: 'استشارات قانونية' },
  ].filter((item) => (item.alerts ? canSeeAlerts : canSeePharmacyLicenseTab(permissions, user?.role, item.tab)))
  const [branchFilter, setBranchFilter] = useState(null)
  const [summary, setSummary] = useState(null)
  const [loading, setLoading] = useState(true)
  const [selectedType, setSelectedType] = useState('')
  const [listTitle, setListTitle] = useState('')
  const [listQuery, setListQuery] = useState(null)
  const [records, setRecords] = useState([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [listLoading, setListLoading] = useState(false)
  const [lockingId, setLockingId] = useState(null)

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const safePage = Math.min(Math.max(1, page), totalPages)
  const selectedTypeData = (summary?.types || []).find((item) => item.license_type === selectedType) || null

  const loadSummary = () => {
    setLoading(true)
    return dataApi.getPharmacyLicenseDashboard(branchFilter).then((data) => {
      setSummary(data || { total: 0, active: 0, issued: 0, locked: 0, alerts: 0, types: [] })
    }).catch(() => {
      setSummary({ total: 0, active: 0, issued: 0, locked: 0, alerts: 0, types: [] })
      showToast('تعذر تحميل داشبورد التراخيص', 'error')
    }).finally(() => setLoading(false))
  }

  useEffect(() => {
    if (!canOpen) return undefined
    loadSummary()
    return undefined
  }, [branchFilter, canOpen])

  useEffect(() => {
    if (!listQuery) return undefined
    let cancelled = false
    setListLoading(true)
    dataApi.getPharmacyLicenseDashboardRecords({
      branch: branchFilter,
      status: listQuery.status || 'all',
      licenseType: listQuery.licenseType || '',
      paperKey: listQuery.paperKey || '',
      limit: PAGE_SIZE,
      offset: (safePage - 1) * PAGE_SIZE,
    }).then((data) => {
      if (cancelled) return
      setRecords(Array.isArray(data?.items) ? data.items : [])
      setTotal(Number(data?.total || 0))
    }).catch(() => {
      if (!cancelled) {
        setRecords([])
        setTotal(0)
      }
    }).finally(() => {
      if (!cancelled) setListLoading(false)
    })
    return () => { cancelled = true }
  }, [listQuery, branchFilter, safePage])

  const openList = (title, query) => {
    setListTitle(title)
    setListQuery(query)
    setPage(1)
  }

  const openLicense = (record) => {
    navigate('/pharmacy-licenses', { state: { openTab: 'التراخيص', openLicenseId: record.id } })
  }

  const toggleLock = async (record, locked) => {
    if (!record?.id || lockingId) return
    setLockingId(record.id)
    try {
      const res = await dataApi.setPharmacyLicenseLock(record.id, locked)
      if (res?.success === false) {
        showToast(res.error || 'تعذر تحديث قفل الترخيص', 'error')
        return
      }
      showToast(locked ? 'تم قفل الترخيص' : 'تم فك قفل الترخيص', 'success')
      setRecords((prev) => prev.map((row) => (row.id === record.id ? { ...row, locked } : row)))
      await loadSummary()
    } finally {
      setLockingId(null)
    }
  }

  useEffect(() => {
    if (!canOpen) navigate('/pharmacy-licenses', { replace: true })
  }, [canOpen, navigate])

  if (!canOpen) return null

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900">
      <div className="bg-blue-900/80 border-b border-white/10 py-4 px-6">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <LogoImg className="h-14 w-auto object-contain" alt="تساهيل" />
            <div>
              <h1 className="text-2xl font-bold text-white">Dash Board</h1>
              <p className="text-slate-400 text-sm">تفاصيل التراخيص، والضغط على أي رقم يفتح التراخيص اللي فيه</p>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto p-6 flex flex-col lg:flex-row gap-4 items-start">
        <aside className="w-full lg:w-64 shrink-0 rounded-2xl border border-white/10 bg-slate-900/50 p-3 lg:sticky lg:top-4">
          <p className="text-slate-400 text-xs px-2 mb-2">أقسام التراخيص</p>
          <nav className="space-y-1">
            {sectionLinks.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => {
                  if (item.alerts) {
                    navigate('/pharmacy-licenses/alerts', { state: { returnTo: '/pharmacy-licenses/dashboard' } })
                    return
                  }
                  navigate('/pharmacy-licenses', { state: { openTab: item.tab } })
                }}
                className="w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-right text-sm text-slate-200 hover:bg-cyan-500/15 hover:text-white border border-transparent hover:border-cyan-500/30"
              >
                <span>{item.label}</span>
                {item.alerts && Number(summary?.alerts || 0) > 0 ? (
                  <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-rose-500 text-white text-xs font-bold flex items-center justify-center">
                    {Number(summary.alerts) > 99 ? '99+' : summary.alerts}
                  </span>
                ) : null}
              </button>
            ))}
          </nav>
        </aside>

        <div className="flex-1 min-w-0 w-full space-y-4">
        <div className="rounded-2xl border border-white/10 bg-slate-900/40 p-4">
          <BranchFilter value={branchFilter} onChange={(value) => { setBranchFilter(value); setPage(1) }} />
        </div>

        {loading ? (
          <p className="text-slate-400 py-8 text-center">جاري التحميل...</p>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <StatBox label="إجمالي التراخيص" value={summary?.total || 0} hint="كل التراخيص" onClick={() => openList('كل التراخيص', { status: 'all' })} />
              <StatBox label="تراخيص سارية" value={summary?.active || 0} hint="لسه ما خلصتش" tone="amber" onClick={() => openList('التراخيص السارية', { status: 'active' })} />
              <StatBox label="تراخيص صدرت" value={summary?.issued || 0} hint="تم تأكيد صدور الرخصة" tone="emerald" onClick={() => openList('التراخيص اللي صدرت', { status: 'issued' })} />
              <StatBox label="تراخيص مقفولة" value={summary?.locked || 0} hint="مفيش عليها تعديل أو سداد أو مصروف أو رفع ورق" tone="rose" onClick={() => openList('التراخيص المقفولة', { status: 'locked' })} />
            </div>

            <section className="rounded-2xl border border-white/10 bg-slate-900/40 p-4">
              <h2 className="text-white font-bold mb-3">التراخيص حسب النوع</h2>
              {(summary?.types || []).length === 0 ? (
                <p className="text-slate-500">لا توجد أنواع تراخيص</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {(summary?.types || []).map((item) => (
                    <button
                      key={item.license_type}
                      type="button"
                      onClick={() => {
                        setSelectedType(item.license_type)
                        openList(item.license_type, { status: 'all', licenseType: item.license_type })
                      }}
                      className={`text-right rounded-xl border p-3 ${selectedType === item.license_type ? 'border-cyan-400 bg-cyan-500/10' : 'border-white/10 bg-slate-800/40 hover:border-cyan-500/40'}`}
                    >
                      <p className="text-white font-medium">{item.license_type}</p>
                      <p className="text-2xl font-bold text-cyan-200 mt-1">{item.total}</p>
                      <p className="text-slate-400 text-xs mt-1">ساري {item.active} — صدر {item.issued} — مقفول {item.locked}</p>
                    </button>
                  ))}
                </div>
              )}
            </section>

            {selectedTypeData && (
              <section className="rounded-2xl border border-white/10 bg-slate-900/40 p-4">
                <h2 className="text-white font-bold mb-1">أوراق {selectedTypeData.license_type}</h2>
                <p className="text-slate-400 text-sm mb-3">الرقم هو عدد التراخيص اللي اترفع عليها البند</p>
                {selectedTypeData.papers.length === 0 ? (
                  <p className="text-slate-500">لا توجد بنود أوراق معرّفة لهذا النوع</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {selectedTypeData.papers.map((paper) => (
                      <button
                        key={paper.key}
                        type="button"
                        onClick={() => openList(`${selectedTypeData.license_type} — ${paper.label}`, {
                          status: 'all',
                          licenseType: selectedTypeData.license_type,
                          paperKey: paper.key,
                        })}
                        className="text-right rounded-xl border border-white/10 bg-slate-800/40 hover:border-cyan-500/40 p-3"
                      >
                        <p className="text-slate-300 text-sm">{paper.label}</p>
                        <p className="text-2xl font-bold text-white mt-1">{paper.uploaded}</p>
                        <p className="text-slate-500 text-xs mt-1">من {selectedTypeData.total}</p>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            )}

            {listQuery && (
              <section className="rounded-2xl border border-white/10 bg-slate-900/40 p-4">
                <div className="flex items-center justify-between gap-3 mb-3">
                  <h2 className="text-white font-bold">{listTitle}</h2>
                  <span className="text-slate-400 text-sm">{total} ترخيص</span>
                </div>
                {listLoading ? (
                  <p className="text-slate-400 py-6 text-center">جاري التحميل...</p>
                ) : records.length === 0 ? (
                  <p className="text-slate-500 py-6 text-center">لا توجد تراخيص في هذا الرقم</p>
                ) : (
                  <div className="divide-y divide-white/10">
                    {records.map((record) => (
                      <div key={record.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                        <button type="button" onClick={() => openLicense(record)} className="text-right min-w-0">
                          <p className="text-white font-medium">{record.client_name || 'بدون اسم'}</p>
                          <p className="text-slate-400 text-sm mt-1">
                            {record.license_type || 'بدون نوع'}
                            {record.client_mobile ? ` — ${record.client_mobile}` : ''}
                          </p>
                          <p className="text-xs mt-1">
                            <span className={record.issued ? 'text-emerald-300' : 'text-amber-300'}>{record.issued ? 'صدرت' : 'ساري'}</span>
                            {record.locked ? <span className="text-rose-300 mr-2"> — مقفول</span> : null}
                          </p>
                        </button>
                        <div className="flex gap-2">
                          <button type="button" onClick={() => openLicense(record)} className="px-3 py-1.5 rounded-lg bg-cyan-700 hover:bg-cyan-600 text-white text-xs">
                            فتح الترخيص
                          </button>
                          {record.locked ? (
                            user?.role === 'Admin' ? (
                              <button
                                type="button"
                                disabled={lockingId === record.id}
                                onClick={() => toggleLock(record, false)}
                                className="px-3 py-1.5 rounded-lg bg-slate-600 hover:bg-slate-500 text-white text-xs disabled:opacity-50"
                              >
                                فك القفل
                              </button>
                            ) : null
                          ) : (
                            <button
                              type="button"
                              disabled={lockingId === record.id}
                              onClick={() => toggleLock(record, true)}
                              className="px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-600 text-white text-xs disabled:opacity-50"
                            >
                              قفل الترخيص
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {total > PAGE_SIZE && (
                  <div className="mt-4 flex items-center justify-between gap-2">
                    <button type="button" disabled={safePage <= 1 || listLoading} onClick={() => setPage((current) => Math.max(1, current - 1))} className="px-3 py-1.5 rounded-lg bg-slate-700/50 text-slate-200 text-xs disabled:opacity-40">السابق</button>
                    <span className="text-slate-400 text-xs">صفحة {safePage} من {totalPages}</span>
                    <button type="button" disabled={safePage >= totalPages || listLoading} onClick={() => setPage((current) => Math.min(totalPages, current + 1))} className="px-3 py-1.5 rounded-lg bg-slate-700/50 text-slate-200 text-xs disabled:opacity-40">التالي</button>
                  </div>
                )}
              </section>
            )}
          </>
        )}
        </div>
      </div>
    </div>
  )
}
