import { useEffect, useState, useRef } from 'react'
import * as dataApi from '../api/dataApi'
import { labelForModuleKey } from '../utils/customerServiceLabels'

const displayHistoryLine = (label, moduleKey) => {
  const raw = (label || '').trim()
  if (!raw && moduleKey) return labelForModuleKey(moduleKey, moduleKey)
  if (/^[a-z][a-z0-9_]*$/i.test(raw)) return labelForModuleKey(moduleKey, raw)
  return raw || labelForModuleKey(moduleKey, '')
}

/**
 * يعرض ملخص خدمات سابقة للعميل (من فهرس المالية) عند كتابة الاسم أو بعد اختيار عميل.
 */
export default function CustomerServiceHistoryHint({
  clientName,
  phone = '',
  nationalId = '',
  branch = null,
  className = '',
}) {
  const [loading, setLoading] = useState(false)
  const [data, setData] = useState(null)
  const debounceRef = useRef(null)
  const reqId = useRef(0)

  const name = (clientName || '').trim()
  const p = (phone || '').trim()
  const nid = (nationalId || '').trim()
  const canSearch = name.length >= 2 || p.replace(/\D/g, '').length >= 5 || nid.length >= 3

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    if (!canSearch) {
      setData(null)
      setLoading(false)
      return
    }
    debounceRef.current = setTimeout(async () => {
      const id = ++reqId.current
      setLoading(true)
      try {
        const res = await dataApi.getCustomerServiceHistory({
          name,
          phone: p,
          nationalId: nid,
          branch,
        })
        if (reqId.current === id) setData(res)
      } catch {
        if (reqId.current === id) setData(null)
      } finally {
        if (reqId.current === id) setLoading(false)
      }
    }, 380)
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [name, p, nid, branch, canSearch])

  if (!canSearch) return null

  if (loading) {
    return (
      <div className={`mt-2 text-xs text-slate-500 ${className}`}>جاري البحث عن خدمات سابقة…</div>
    )
  }

  if (!data) return null

  if (!data.has_prior_services) {
    return (
      <div className={`mt-2 rounded-lg border border-slate-600/40 bg-slate-800/40 px-3 py-2 text-xs text-slate-400 ${className}`}>
        لا توجد خدمات مسجلة سابقًا لهذا العميل في النظام (حسب الاسم / التليفون / الرقم القومي).
      </div>
    )
  }

  const summary = Array.isArray(data.summary) ? data.summary : []
  const items = Array.isArray(data.items) ? data.items.slice(0, 12) : []

  return (
    <div className={`mt-2 rounded-lg border border-cyan-500/30 bg-cyan-950/20 px-3 py-2 text-xs text-slate-200 ${className}`}>
      <div className="font-semibold text-cyan-200 mb-1">عميل سبق التعامل معه — خدمات سابقة:</div>
      {summary.length > 0 && (
        <ul className="list-disc list-inside text-slate-300 mb-2 space-y-0.5">
          {summary.map((s, si) => (
            <li key={`${s.label || s.module_key || 's'}-${si}`}>
              {displayHistoryLine(s.label, s.module_key)}
              {typeof s.count === 'number' && s.count > 1 ? ` (${s.count})` : ''}
            </li>
          ))}
        </ul>
      )}
      {items.length > 0 && (
        <div className="text-slate-400 border-t border-slate-600/40 pt-1.5 mt-1">
          <span className="text-slate-500">أحدث الطلبات: </span>
          {items.map((it, i) => (
            <span key={`${it.module_key}-${it.request_id}-${i}`}>
              {i > 0 ? ' — ' : ''}
              <span className="text-slate-300">{displayHistoryLine(it.label || it.title, it.module_key)}</span>
            </span>
          ))}
          {(data.items || []).length > 12 ? ' …' : ''}
        </div>
      )}
    </div>
  )
}
