import { useState, useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import * as dataApi from '../api/dataApi'
import LogoImg from '../components/LogoImg'
import BranchFilter from '../components/BranchFilter'
import { triggerPrint } from '../utils/print'
import { getRecordOrderClass, ORDER_CLASS_FILTER_OPTIONS } from '../utils/orderClass'
import { formatMoneyDisplay } from '../utils/numberFormat'
import WhatsAppSendButton from '../components/WhatsAppSendButton'

const OFFER_TYPES = [
  { key: '', label: 'كل الأنواع' },
  { key: 'pharmacy_marketing_sale', label: 'تسويق صيدلية' },
  { key: 'preliminary_inspection_sale', label: 'معاينة أولية' },
  { key: 'licensed_warehouse_marketing', label: 'تسويق مخزن مرخص' },
  { key: 'place_warehouse_marketing', label: 'تسويق مكان يصلح مخزن' },
  { key: 'clinic_medical_center_marketing', label: 'تسويق عيادة / مركز طبي' },
]

const ROUTES = {
  pharmacy_marketing_sale: '/marketing-offers/pharmacy-sale',
  preliminary_inspection_sale: '/marketing-offers/preliminary-inspection',
  licensed_warehouse_marketing: '/marketing-offers/licensed-warehouse',
  place_warehouse_marketing: '/marketing-offers/place-warehouse',
  clinic_medical_center_marketing: '/marketing-offers/clinic-medical-center',
}

function getSubtypeLabel(typeKey, raw) {
  const md = raw?.marketing_data || {}
  if (typeKey === 'pharmacy_marketing_sale') {
    const t = md.listing_type || 'sale'
    return t === 'rent' ? 'للإيجار' : t === 'license_sale' ? 'بيع رخصة' : 'للبيع'
  }
  if (typeKey === 'licensed_warehouse_marketing' || typeKey === 'place_warehouse_marketing') {
    const t = md.listing_type || 'sale'
    return t === 'rent' ? 'للإيجار' : 'للبيع'
  }
  if (typeKey === 'clinic_medical_center_marketing') {
    return md.facility_type || '—'
  }
  return ''
}

function parseMoneyish(v) {
  if (v == null || v === '') return null
  const n = Number(String(v).replace(/,/g, '').trim())
  return Number.isFinite(n) ? n : null
}

/** رقم واحد للمبلغ المعروض: أولاً من عميل، ثم من بيانات التسويق (بيع/إيجار/عيادة). */
function getRequestedAmountNumber(typeKey, raw) {
  const c = raw?.client_data || {}
  const m = raw?.marketing_data || {}
  const direct = parseMoneyish(c.requested_amount)
  if (direct != null && direct > 0) return direct
  const sell = parseMoneyish(m.required_selling_price)
  if (sell != null && sell > 0) return sell
  const rent = parseMoneyish(m.required_monthly_rent)
  if (rent != null && rent > 0) return rent
  const clinicAmt = parseMoneyish(m.requested_amount)
  if (clinicAmt != null && clinicAmt > 0) return clinicAmt
  return null
}

function formatOfferAmount(n) {
  if (n == null || !Number.isFinite(n)) return '—'
  return formatMoneyDisplay(n)
}

const OFFER_CATEGORIES = ORDER_CLASS_FILTER_OPTIONS

const LISTING_TYPE_FILTERS = [
  { key: '', label: 'كل أنواع العرض' },
  { key: 'sale', label: 'بيع' },
  { key: 'rent', label: 'إيجار' },
  { key: 'license_sale', label: 'بيع رخصة' },
]

const FETCHERS = [
  { type: 'pharmacy_marketing_sale', label: 'تسويق صيدلية', fetch: (q, b) => dataApi.getPharmacyMarketingSales(q, b), update: dataApi.updatePharmacyMarketingSale },
  { type: 'preliminary_inspection_sale', label: 'معاينة أولية', fetch: (q, b) => dataApi.getPreliminaryInspections(q, b), update: dataApi.updatePreliminaryInspection },
  { type: 'licensed_warehouse_marketing', label: 'تسويق مخزن مرخص', fetch: (q, b) => dataApi.getLicensedWarehouseMarketings(q, b), update: dataApi.updateLicensedWarehouseMarketing },
  { type: 'place_warehouse_marketing', label: 'تسويق مكان يصلح مخزن', fetch: (q, b) => dataApi.getPlaceWarehouseMarketings(q, b), update: dataApi.updatePlaceWarehouseMarketing },
  { type: 'clinic_medical_center_marketing', label: 'تسويق عيادة / مركز طبي', fetch: (q, b) => dataApi.getClinicMedicalCenterMarketings(q, b), update: dataApi.updateClinicMedicalCenterMarketing },
]

const MS_PER_WEEK = 7 * 24 * 60 * 60 * 1000

function toDateStr(d) {
  if (!d) return ''
  const s = typeof d === 'string' ? d : (d && d.toISOString ? d.toISOString() : '')
  return s.split('T')[0] || s.slice(0, 10) || ''
}

function parseDate(str) {
  if (!str) return null
  const [y, m, d] = str.split('-').map(Number)
  if (!y || !m || !d) return null
  const date = new Date(y, m - 1, d)
  return isNaN(date.getTime()) ? null : date
}

function isOverOneWeek(registrationDateStr) {
  const reg = parseDate(toDateStr(registrationDateStr))
  if (!reg) return false
  const now = new Date()
  return (now.getTime() - reg.getTime()) >= MS_PER_WEEK
}

function normalizeRecord(r, typeKey, typeLabel) {
  const client = r.client_data || {}
  const regDate = client.registration_date || r.created_at || ''
  const dateStr = toDateStr(regDate)
  const name = client.client_name || r.establishment_data?.establishment_name || r.pharmacist_data?.owner_name || r.id?.slice(0, 8) || '—'
  const subtype = getSubtypeLabel(typeKey, r)
  const typeDisplay = subtype ? `${typeLabel} (${subtype})` : typeLabel
  const phone = (client.client_phone || '').toString()
  const offer_category = getRecordOrderClass(r)
  const requested_amount_num = getRequestedAmountNumber(typeKey, r)
  return {
    id: r.id,
    typeKey,
    typeLabel,
    typeDisplay,
    subtype,
    registration_date: dateStr,
    is_done: !!client.is_done,
    client_name: name,
    client_phone: phone,
    offer_category,
    requested_amount_num,
    raw: r,
  }
}

export default function MarketingOffersFollowUp() {
  const navigate = useNavigate()
  const [branchFilter, setBranchFilter] = useState(null)
  const [typeFilter, setTypeFilter] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [listingTypeFilter, setListingTypeFilter] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [amountFrom, setAmountFrom] = useState('')
  const [amountTo, setAmountTo] = useState('')
  const [allRecords, setAllRecords] = useState([])
  const [loading, setLoading] = useState(false)
  const [markingId, setMarkingId] = useState(null)

  const fetchAll = async () => {
    setLoading(true)
    try {
      const results = await Promise.all(
        FETCHERS.map(async (f) => {
          const list = await f.fetch('', branchFilter)
          return (list || []).map((r) => normalizeRecord(r, f.type, f.label))
        })
      )
      setAllRecords(results.flat())
    } catch {
      setAllRecords([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchAll()
  }, [branchFilter])

  const filtered = useMemo(() => {
    let list = allRecords.filter((r) => !r.is_done)
    if (typeFilter) list = list.filter((r) => r.typeKey === typeFilter)
    if (categoryFilter) list = list.filter((r) => r.offer_category === categoryFilter)
    if (listingTypeFilter) {
      list = list.filter((r) => {
        const lt = r.raw?.marketing_data?.listing_type || 'sale'
        return lt === listingTypeFilter
      })
    }

    const loStr = (amountFrom || '').trim()
    if (loStr !== '') {
      const lo = parseMoneyish(loStr)
      if (lo != null) {
        list = list.filter((r) => r.requested_amount_num != null && r.requested_amount_num >= lo)
      }
    }
    const hiStr = (amountTo || '').trim()
    if (hiStr !== '') {
      const hi = parseMoneyish(hiStr)
      if (hi != null) {
        list = list.filter((r) => r.requested_amount_num != null && r.requested_amount_num <= hi)
      }
    }

    const q = (searchQuery || '').trim().toLowerCase()
    if (q) {
      const terms = q.split(/\s+/).filter(Boolean)
      list = list.filter((item) => {
        const hay = [
          item.client_name,
          item.client_phone,
          item.typeDisplay,
          item.typeLabel,
          item.subtype,
          item.offer_category,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        return terms.every((t) => hay.includes(t))
      })
    }

    list.sort((a, b) => (a.registration_date || '').localeCompare(b.registration_date || ''))
    return list
  }, [allRecords, typeFilter, categoryFilter, listingTypeFilter, searchQuery, amountFrom, amountTo])

  const withAlerts = useMemo(() => {
    return filtered.map((r) => ({
      ...r,
      alert: !r.is_done && isOverOneWeek(r.registration_date),
    }))
  }, [filtered])

  const alertItems = useMemo(() => withAlerts.filter((r) => r.alert), [withAlerts])

  const handleOpenOrder = (item) => {
    const path = ROUTES[item.typeKey]
    if (path) navigate(path, { state: { openId: item.id } })
  }

  const handleMarkDone = async (item, e) => {
    e?.stopPropagation?.()
    const { typeKey, id, raw } = item
    const fetcher = FETCHERS.find((f) => f.type === typeKey)
    if (!fetcher || !raw) return
    setMarkingId(id)
    try {
      const clientData = { ...(raw.client_data || {}), is_done: true }
      const res = await fetcher.update(id, { client_data: clientData })
      if (res?.success !== false) {
        setAllRecords((prev) =>
          prev.map((r) => (r.id === id && r.typeKey === typeKey ? { ...r, is_done: true } : r))
        )
      }
    } catch (e) {
      console.error(e)
    } finally {
      setMarkingId(null)
    }
  }

  const handlePrintCurrentView = () => {
    triggerPrint()
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900">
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
      <div className="print-hide bg-blue-900/80 border-b border-white/10 py-4 px-6">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-4">
            <button type="button" data-app-route="/marketing-offers" onClick={() => navigate('/marketing-offers')} className="p-2 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 text-white">
              ← رجوع
            </button>
            <LogoImg className="h-12 w-auto object-contain" alt="تساهيل" />
            <div>
              <h1 className="text-xl font-bold text-white">متابعة الطلبات</h1>
              <p className="text-slate-400 text-sm">جميع طلبات العروض — بحث وفلترة Class والمبلغ</p>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto p-6">
        <div className="print-hide mb-4 flex justify-end">
          <button
            type="button"
            onClick={handlePrintCurrentView}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium"
          >
            طباعة A4
          </button>
        </div>
        <div className="print-hide rounded-2xl bg-slate-800/50 border border-white/10 p-4 mb-6 space-y-4">
          <div className="flex flex-wrap gap-4 items-end">
            <BranchFilter value={branchFilter} onChange={setBranchFilter} />
            <div className="flex flex-col gap-1">
              <label className="text-slate-400 text-sm">نوع الطلب</label>
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="px-3 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white min-w-[200px]"
              >
                {OFFER_TYPES.map((t) => (
                  <option key={t.key || 'all'} value={t.key}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-slate-400 text-sm">Class</label>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="px-3 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white min-w-[120px]"
              >
                {OFFER_CATEGORIES.map((t) => (
                  <option key={t.value || 'all'} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-slate-400 text-sm">نوع العرض</label>
              <select
                value={listingTypeFilter}
                onChange={(e) => setListingTypeFilter(e.target.value)}
                className="px-3 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white min-w-[140px]"
              >
                {LISTING_TYPE_FILTERS.map((t) => (
                  <option key={t.key || 'all'} value={t.key}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1 flex-1 min-w-[200px] max-w-md">
              <label className="text-slate-400 text-sm">بحث (اسم، تليفون، نوع، Class…)</label>
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="اكتب أي جزء من البيانات…"
                className="px-3 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500 w-full"
              />
            </div>
            <button
              type="button"
              onClick={fetchAll}
              disabled={loading}
              className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white disabled:opacity-50 shrink-0"
            >
              {loading ? 'جاري التحميل...' : 'تحديث'}
            </button>
          </div>
          <div className="flex flex-wrap gap-4 items-end border-t border-white/10 pt-4">
            <div className="flex flex-col gap-1">
              <label className="text-slate-400 text-sm">المبلغ من (ج.م)</label>
              <input
                type="text"
                inputMode="decimal"
                value={amountFrom}
                onChange={(e) => setAmountFrom(e.target.value)}
                placeholder="مثال: 1000"
                className="px-3 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white w-36"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-slate-400 text-sm">المبلغ إلى (ج.م)</label>
              <input
                type="text"
                inputMode="decimal"
                value={amountTo}
                onChange={(e) => setAmountTo(e.target.value)}
                placeholder="مثال: 50000"
                className="px-3 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white w-36"
              />
            </div>
            {(amountFrom || amountTo || searchQuery || categoryFilter || listingTypeFilter) && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('')
                  setCategoryFilter('')
                  setListingTypeFilter('')
                  setAmountFrom('')
                  setAmountTo('')
                }}
                className="px-3 py-2 rounded-xl bg-slate-600 hover:bg-slate-500 text-white text-sm"
              >
                مسح البحث والفلاتر
              </button>
            )}
          </div>
        </div>

        {/* جزء التنبيهات — منفصل فوق الطلبات */}
        <div className="print-main rounded-2xl bg-slate-800/50 border border-white/10 overflow-hidden mb-6">
          <h2 className="text-lg font-bold text-slate-200 p-4 border-b border-white/10 flex items-center gap-2">
            <span className="w-1 h-6 rounded-full bg-amber-500" />
            التنبيهات — طلبات مر عليها أسبوع من تاريخ التسجيل
          </h2>
          <div className="p-4">
            {alertItems.length === 0 ? (
              <p className="text-slate-500 text-sm">لا توجد تنبيهات</p>
            ) : (
              <ul className="space-y-2">
                {alertItems.map((item) => (
                  <li
                    key={`alert-${item.typeKey}-${item.id}`}
                    className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30"
                  >
                    <span className="text-amber-200 font-medium">{item.typeDisplay}</span>
                    <span className="text-slate-300">{item.client_name}</span>
                    {item.client_phone && <span className="text-slate-400 text-sm" dir="ltr">{item.client_phone}</span>}
                    {item.offer_category && <span className="text-cyan-300 text-sm font-medium">Class {item.offer_category}</span>}
                    <span className="text-slate-400 text-sm">{item.registration_date || '—'}</span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        data-app-route={ROUTES[item.typeKey]}
                        onClick={(e) => { e.stopPropagation(); handleOpenOrder(item) }}
                        className="px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm"
                      >
                        فتح الطلب
                      </button>
                      <button
                        type="button"
                        onClick={(e) => handleMarkDone(item, e)}
                        disabled={markingId === item.id}
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm disabled:opacity-50"
                      >
                        {markingId === item.id ? '...' : 'تم'}
                      </button>
                      <WhatsAppSendButton
                        phone={item.client_phone}
                        filename="customer-request.pdf"
                        label="واتساب"
                        className="px-3 py-1.5 rounded-xl bg-green-600 hover:bg-green-500 text-white text-sm disabled:opacity-50"
                        getHtml={() => `<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>طلب عميل</title></head><body style="font-family:Tahoma;padding:16px"><h1>طلب عميل</h1><p>العميل: ${item.client_name || ''}</p><p>التليفون: ${item.client_phone || ''}</p><p>النوع: ${item.typeDisplay || ''}</p><p>التاريخ: ${item.registration_date || ''}</p></body></html>`}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* جزء الطلبات */}
        <div className="print-main rounded-2xl bg-slate-800/50 border border-white/10 overflow-hidden">
          <h2 className="text-lg font-bold text-slate-200 p-4 border-b border-white/10 flex items-center gap-2">
            <span className="w-1 h-6 rounded-full bg-cyan-500" />
            الطلبات
          </h2>
          {loading && allRecords.length === 0 ? (
            <div className="p-12 text-center text-slate-500">جاري التحميل...</div>
          ) : filtered.length === 0 ? (
            <div className="p-12 text-center text-slate-500">لا توجد طلبات غير منتهية</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right">
                <thead>
                  <tr className="border-b border-white/10 bg-slate-800/80">
                    <th className="p-3 text-slate-400 font-medium">نوع الطلب</th>
                    <th className="p-3 text-slate-400 font-medium">العميل / المنشأة</th>
                    <th className="p-3 text-slate-400 font-medium">التليفون</th>
                    <th className="p-3 text-slate-400 font-medium">المبلغ المطلوب</th>
                    <th className="p-3 text-slate-400 font-medium">Class</th>
                    <th className="p-3 text-slate-400 font-medium">تاريخ تسجيل الطلب</th>
                    <th className="p-3 text-slate-400 font-medium">إجراء</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((item) => (
                    <tr
                      key={`${item.typeKey}-${item.id}`}
                      data-app-route={ROUTES[item.typeKey]}
                      onClick={() => handleOpenOrder(item)}
                      className="border-b border-white/5 hover:bg-slate-700/30 cursor-pointer"
                    >
                      <td className="p-3 text-white">{item.typeDisplay}</td>
                      <td className="p-3 text-slate-300">{item.client_name}</td>
                      <td className="p-3 text-slate-300 whitespace-nowrap" dir="ltr">{item.client_phone || '—'}</td>
                      <td className="p-3 text-emerald-200 font-medium whitespace-nowrap">{formatOfferAmount(item.requested_amount_num)}</td>
                      <td className="p-3 text-slate-300">{item.offer_category || '—'}</td>
                      <td className="p-3 text-slate-300">{item.registration_date || '—'}</td>
                      <td className="p-3" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={(e) => handleMarkDone(item, e)}
                          disabled={markingId === item.id}
                          className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm disabled:opacity-50"
                        >
                          {markingId === item.id ? '...' : 'تم'}
                        </button>
                        <WhatsAppSendButton
                          phone={item.client_phone}
                          filename="customer-request.pdf"
                          label="واتساب"
                          className="mr-2 px-3 py-1.5 rounded-xl bg-green-600 hover:bg-green-500 text-white text-sm disabled:opacity-50"
                          getHtml={() => `<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>طلب عميل</title></head><body style="font-family:Tahoma;padding:16px"><h1>طلب عميل</h1><p>العميل: ${item.client_name || ''}</p><p>التليفون: ${item.client_phone || ''}</p><p>النوع: ${item.typeDisplay || ''}</p><p>التاريخ: ${item.registration_date || ''}</p></body></html>`}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
