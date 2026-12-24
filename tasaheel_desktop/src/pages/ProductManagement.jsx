import useMoneyAccounts from '../components/useMoneyAccounts'
import { useState, useEffect, useCallback, useMemo, Fragment } from 'react'
import { useNavigate } from 'react-router-dom'
import LogoImg from '../components/LogoImg'
import BranchFilter from '../components/BranchFilter'
import { useToast } from '../contexts/ToastContext'
import { formatMoneyDisplay } from '../utils/numberFormat'
import {
  getInventoryProducts,
  createInventoryProduct,
  updateInventoryProduct,
  deleteInventoryProduct,
  createInventoryLot,
  updateInventoryLot,
  deleteInventoryLot,
  getInventoryLots,
  createInventorySalePending,
  createPendingTreasuryRequest,
  getInventorySalesWithLines,
  getInventoryDayProductTotals,
  getInventorySaleLines,
  createInventoryDailyClosing,
  getInventoryDailyClosings,
  getInventoryFifoCostEstimate,
} from '../api/dataApi'
import { todayLocal } from '../utils/localDate'

const inputClass = 'w-full px-4 py-2.5 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500'
const labelClass = 'block text-sm font-medium text-slate-300 mb-1'
const cardStyle = {
  background: 'linear-gradient(135deg, rgba(30, 41, 59, 0.75) 0%, rgba(15, 23, 42, 0.9) 100%)',
  backdropFilter: 'blur(16px)',
  boxShadow: '0 8px 32px rgba(0,0,0,0.25), inset 0 1px 0 rgba(255,255,255,0.06)',
}

const round2 = (n) => Math.round(parseFloat(n || 0) * 100) / 100

const fifoHeadPrice = (p) => round2(p?.fifo_head_unit_purchase ?? p?.avg_purchase_price ?? 0)

const formatSaleLinesSummary = (lines) => {
  if (!Array.isArray(lines) || !lines.length) return '—'
  return lines
    .map((l) => `${l.product_name || '؟'} × ${round2(l.qty)}`)
    .join('، ')
}

export default function ProductManagement() {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const [branchFilter, setBranchFilter] = useState(null)
  const [tab, setTab] = useState('stock')

  const [products, setProducts] = useState([])
  const [loading, setLoading] = useState(false)

  const [newProduct, setNewProduct] = useState({ name: '', sku: '', unit: '', default_unit_sale_price: '' })
  const [lotForm, setLotForm] = useState({ product_id: '', qty: '', unit_purchase_price: '', lot_date: todayLocal() })
  const [editProduct, setEditProduct] = useState(null)
  const [expandedStockProduct, setExpandedStockProduct] = useState(null)
  const [lotsByProduct, setLotsByProduct] = useState({})
  const [lotEdit, setLotEdit] = useState(null)
  const [clearingStock, setClearingStock] = useState(false)

  const [saleLines, setSaleLines] = useState([{ product_id: '', qty: '', unit_sale_price: '' }])
  const [salePayment, setSalePayment] = useState('cash')
  const moneyAccounts = useMoneyAccounts()
  const [saleNotes, setSaleNotes] = useState('')
  const [saleDate, setSaleDate] = useState(todayLocal())
  const [submittingSale, setSubmittingSale] = useState(false)
  const [fifoSaleProfit, setFifoSaleProfit] = useState(null)
  const [fifoProfitErr, setFifoProfitErr] = useState(null)

  const [reportFrom, setReportFrom] = useState('')
  const [reportTo, setReportTo] = useState('')
  const [reportSales, setReportSales] = useState([])
  const [expandedSale, setExpandedSale] = useState(null)
  const [saleLineDetail, setSaleLineDetail] = useState([])

  const [closingDate, setClosingDate] = useState(todayLocal())
  const [closingNotes, setClosingNotes] = useState('')
  const [closings, setClosings] = useState([])
  const [closingDayDetail, setClosingDayDetail] = useState(null)

  const loadProducts = useCallback(async () => {
    setLoading(true)
    try {
      const list = await getInventoryProducts('', branchFilter)
      setProducts(Array.isArray(list) ? list : [])
    } finally {
      setLoading(false)
    }
  }, [branchFilter])

  useEffect(() => {
    loadProducts()
  }, [loadProducts])

  const loadReports = useCallback(async () => {
    const list = await getInventorySalesWithLines('approved', branchFilter, reportFrom, reportTo)
    setReportSales(Array.isArray(list) ? list : [])
  }, [branchFilter, reportFrom, reportTo])

  useEffect(() => {
    if (tab === 'reports') loadReports()
  }, [tab, loadReports])

  const loadClosings = useCallback(async () => {
    const list = await getInventoryDailyClosings(branchFilter)
    setClosings(Array.isArray(list) ? list : [])
  }, [branchFilter])

  useEffect(() => {
    if (tab === 'closing') loadClosings()
  }, [tab, loadClosings])

  useEffect(() => {
    setClosingDayDetail(null)
  }, [branchFilter])

  const stockTotals = useMemo(() => {
    let tc = 0
    let ts = 0
    let pr = 0
    for (const p of products) {
      tc += round2(p.total_cost_value)
      ts += round2(p.total_sale_value)
      pr += round2(p.profit_if_sold_at_list)
    }
    return { total_cost_value: round2(tc), total_sale_value: round2(ts), profit_if_sold_at_list: round2(pr) }
  }, [products])

  const loadLotsForProduct = async (productId) => {
    const list = await getInventoryLots(productId, branchFilter)
    setLotsByProduct((prev) => ({ ...prev, [productId]: Array.isArray(list) ? list : [] }))
  }

  const toggleStockLots = async (pid) => {
    if (expandedStockProduct === pid) {
      setExpandedStockProduct(null)
      return
    }
    setExpandedStockProduct(pid)
    await loadLotsForProduct(pid)
  }

  const handleAddProduct = async (e) => {
    e.preventDefault()
    const name = (newProduct.name || '').trim()
    if (!name) {
      showToast('أدخل اسم المنتج', 'error')
      return
    }
    const res = await createInventoryProduct({
      name,
      sku: newProduct.sku,
      unit: newProduct.unit,
      default_unit_sale_price: newProduct.default_unit_sale_price,
      branch: branchFilter,
    })
    if (!res?.success) {
      showToast(res?.error || 'فشل الحفظ', 'error')
      return
    }
    showToast('تم إضافة المنتج', 'success')
    setNewProduct({ name: '', sku: '', unit: '', default_unit_sale_price: '' })
    await loadProducts()
  }

  const handleSaveEditProduct = async (e) => {
    e.preventDefault()
    if (!editProduct) return
    const name = (editProduct.name || '').trim()
    if (!name) {
      showToast('أدخل اسم المنتج', 'error')
      return
    }
    const res = await updateInventoryProduct({
      id: editProduct.id,
      name,
      sku: editProduct.sku,
      unit: editProduct.unit,
      default_unit_sale_price: editProduct.default_unit_sale_price,
      branch: branchFilter,
    })
    if (!res?.success) {
      showToast(res?.error || 'فشل التعديل', 'error')
      return
    }
    showToast('تم حفظ التعديلات', 'success')
    setEditProduct(null)
    await loadProducts()
  }

  const handleDeleteProduct = async (p) => {
    if (!window.confirm(`حذف المنتج «${p.name}»؟ يجب أن يكون الرصيد صفراً.`)) return
    const res = await deleteInventoryProduct({ id: p.id })
    if (!res?.success) {
      showToast(res?.error || 'فشل الحذف', 'error')
      return
    }
    showToast('تم حذف المنتج', 'success')
    await loadProducts()
  }

  const handleDeleteLot = async (lot, productId) => {
    if (!window.confirm('حذف هذه الدفعة؟')) return
    const res = await deleteInventoryLot({ id: lot.id })
    if (!res?.success) {
      showToast(res?.error || 'فشل حذف الدفعة', 'error')
      return
    }
    showToast('تم حذف الدفعة', 'success')
    await loadProducts()
    await loadLotsForProduct(productId)
  }

  const submitLotEdit = async (e) => {
    e.preventDefault()
    if (!lotEdit) return
    const res = await updateInventoryLot({
      id: lotEdit.id,
      qty_remaining: lotEdit.qty_remaining,
      unit_purchase_price: lotEdit.unit_purchase_price,
      lot_date: lotEdit.lot_date,
      notes: lotEdit.notes,
      branch: branchFilter,
    })
    if (!res?.success) {
      showToast(res?.error || 'فشل حفظ الدفعة', 'error')
      return
    }
    showToast('تم تحديث الدفعة', 'success')
    const pid = lotEdit.product_id
    setLotEdit(null)
    await loadProducts()
    await loadLotsForProduct(pid)
  }

  const handleAddLot = async (e) => {
    e.preventDefault()
    const res = await createInventoryLot({
      product_id: lotForm.product_id,
      qty: lotForm.qty,
      unit_purchase_price: lotForm.unit_purchase_price,
      lot_date: lotForm.lot_date,
      branch: branchFilter,
    })
    if (!res?.success) {
      showToast(res?.error || 'فشل إضافة الدفعة', 'error')
      return
    }
    showToast('تمت إضافة الكمية للمخزن', 'success')
    const pid = lotForm.product_id
    setLotForm((f) => ({ ...f, qty: '', unit_purchase_price: '' }))
    await loadProducts()
    if (pid && expandedStockProduct === pid) await loadLotsForProduct(pid)
  }

  const handleClearStock = async () => {
    if (clearingStock) return
    if (!products.length) {
      showToast('لا توجد منتجات في المخزن', 'error')
      return
    }
    const ok = window.confirm('تأكيد مسح المخزون بالكامل؟ سيتم حذف كل دفعات المخزن للفرع الحالي وتصفير الأرصدة والقيم.')
    if (!ok) return
    setClearingStock(true)
    try {
      let deletedLots = 0
      let zeroedLots = 0
      for (const p of products) {
        const lots = await getInventoryLots(p.id, branchFilter)
        const safeLots = Array.isArray(lots) ? lots : []
        for (const lot of safeLots) {
          const delRes = await deleteInventoryLot({ id: lot.id })
          if (delRes?.success) {
            deletedLots += 1
            continue
          }
          // بعض الدفعات لا يمكن حذفها لو تم البيع منها جزئياً؛ وقتها نصفر المتبقي.
          const zeroRes = await updateInventoryLot({
            id: lot.id,
            qty_remaining: 0,
            lot_date: (lot.lot_date || '').slice(0, 10),
            notes: lot.notes || '',
            branch: branchFilter,
          })
          if (!zeroRes?.success) {
            throw new Error(
              zeroRes?.error || delRes?.error || `فشل مسح دفعة للمنتج ${p.name}`
            )
          }
          zeroedLots += 1
        }
      }
      await loadProducts()
      setLotsByProduct({})
      setExpandedStockProduct(null)
      if (expandedStockProduct) await loadLotsForProduct(expandedStockProduct)
      showToast(
        deletedLots || zeroedLots
          ? `تم مسح المخزون: حذف ${deletedLots} دفعة وتصفير ${zeroedLots} دفعة`
          : 'لا توجد دفعات بالمخزن للمسح',
        'success'
      )
    } catch (err) {
      showToast(err?.message || 'حدث خطأ أثناء مسح المخزون', 'error')
    } finally {
      setClearingStock(false)
    }
  }

  const saleTotals = useMemo(() => {
    let total = 0
    for (const ln of saleLines) {
      const q = round2(ln.qty)
      const p = round2(ln.unit_sale_price)
      if (q > 0 && p >= 0) total += q * p
    }
    return round2(total)
  }, [saleLines])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      let revenue = 0
      let cogs = 0
      let errMsg = null
      for (const ln of saleLines) {
        const pid = (ln.product_id || '').trim()
        const q = round2(ln.qty)
        const us = round2(ln.unit_sale_price)
        if (!pid || q <= 0) continue
        revenue = round2(revenue + q * us)
        const r = await getInventoryFifoCostEstimate(pid, q, branchFilter)
        if (cancelled) return
        if (!r?.ok) {
          errMsg = r?.error || 'تعذر حساب تكلفة الشراء (FIFO)'
          break
        }
        cogs = round2(cogs + round2(r.fifo_cost))
      }
      if (cancelled) return
      setFifoProfitErr(errMsg)
      setFifoSaleProfit(errMsg ? null : round2(revenue - cogs))
    })()
    return () => {
      cancelled = true
    }
  }, [saleLines, branchFilter])

  const reportTotals = useMemo(() => {
    let sale = 0
    let cost = 0
    let profit = 0
    for (const s of reportSales) {
      sale += round2(s.total_sale)
      cost += round2(s.total_fifo_cost)
      profit += round2(s.profit)
    }
    return { sale: round2(sale), cost: round2(cost), profit: round2(profit) }
  }, [reportSales])

  const selectedProductForLot = useMemo(() => products.find((p) => p.id === lotForm.product_id), [products, lotForm.product_id])

  const addSaleLine = () => setSaleLines((s) => [...s, { product_id: '', qty: '', unit_sale_price: '' }])
  const updateSaleLine = (i, field, value) => {
    setSaleLines((lines) => {
      const next = [...lines]
      next[i] = { ...next[i], [field]: value }
      return next
    })
  }
  const updateSaleLineProduct = (i, productId) => {
    const p = products.find((x) => x.id === productId)
    setSaleLines((lines) => {
      const next = [...lines]
      next[i] = {
        ...next[i],
        product_id: productId,
        unit_sale_price: p ? String(round2(p.default_unit_sale_price)) : '',
      }
      return next
    })
  }
  const removeSaleLine = (i) => setSaleLines((lines) => lines.filter((_, j) => j !== i))

  const handleSubmitSale = async (e) => {
    e.preventDefault()
    const lines = saleLines
      .filter((ln) => (ln.product_id || '').trim() && round2(ln.qty) > 0)
      .map((ln) => ({
        product_id: ln.product_id.trim(),
        qty: round2(ln.qty),
        unit_sale_price: round2(ln.unit_sale_price),
      }))
    if (!lines.length) {
      showToast('أضف سطور بيع صحيحة', 'error')
      return
    }
    setSubmittingSale(true)
    try {
      const res = await createInventorySalePending({
        lines,
        payment_method: salePayment,
        notes: saleNotes.trim(),
        sale_date: saleDate,
        branch: branchFilter,
      })
      if (!res?.success) {
        showToast(res?.error || 'فشل إنشاء البيع', 'error')
        return
      }
      const pend = await createPendingTreasuryRequest({
        id: res.id,
        type: 'deposit',
        amount: res.total_sale,
        category: 'بيع منتجات (مخزن)',
        payment_method: salePayment,
        notes: `طلب بيع مخزون — ${saleNotes.trim() || 'بدون ملاحظات'}`,
        transaction_date: saleDate,
        from_page: 'إدارة المنتجات',
        linked_module_key: 'inventory_sale',
        linked_request_id: res.id,
      })
      if (!pend?.success) {
        showToast(pend?.error || 'تم حفظ البيع لكن فشل إرسال طلب الخزنة', 'error')
        return
      }
      showToast('تم إرسال البيع لاعتماد الماليات. بعد الموافقة تُخصم الكمية (FIFO) وتُضاف الأموال للخزنة.', 'success')
      setSaleLines([{ product_id: '', qty: '', unit_sale_price: '' }])
      setSaleNotes('')
      await loadProducts()
    } finally {
      setSubmittingSale(false)
    }
  }

  const expandSale = async (id) => {
    if (expandedSale === id) {
      setExpandedSale(null)
      return
    }
    setExpandedSale(id)
    const fromReport = reportSales.find((s) => s.id === id)
    if (fromReport?.lines?.length) {
      setSaleLineDetail(fromReport.lines)
      return
    }
    const lines = await getInventorySaleLines(id)
    setSaleLineDetail(Array.isArray(lines) ? lines : [])
  }

  const toggleClosingDayDetail = async (d) => {
    const day = (d || '').slice(0, 10)
    if (!day) return
    if (closingDayDetail?.date === day) {
      setClosingDayDetail(null)
      return
    }
    const items = await getInventoryDayProductTotals(day, branchFilter)
    setClosingDayDetail({ date: day, items: Array.isArray(items) ? items : [] })
  }

  const handleDailyClosing = async (e) => {
    e.preventDefault()
    const res = await createInventoryDailyClosing({
      closing_date: closingDate,
      notes: closingNotes.trim(),
      branch: branchFilter,
    })
    if (!res?.success) {
      showToast(res?.error || 'فشل التقفيل', 'error')
      return
    }
    showToast('تم تسجيل التقفيل اليومي', 'success')
    setClosingNotes('')
    loadClosings()
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-indigo-950/40 to-slate-900">
      <header className="relative z-10 border-b border-white/10 bg-slate-900/70 backdrop-blur-xl">
        <div className="max-w-6xl mx-auto px-6 py-5 flex flex-wrap items-center gap-4">
          <button type="button" data-app-route="/dashboard" onClick={() => navigate('/dashboard')} className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300" aria-label="رجوع">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
          </button>
          <LogoImg className="h-12 w-auto object-contain shrink-0" alt="" />
          <div className="flex-1 min-w-[200px]">
            <h1 className="text-xl font-bold text-white">إدارة المنتجات</h1>
            <p className="text-slate-400 text-sm">مخزن بدفعات، بيع بـ FIFO، طلب إيداع للماليات للاعتماد</p>
          </div>
          <BranchFilter value={branchFilter} onChange={setBranchFilter} inline />
        </div>
      </header>

      <main className="relative z-10 max-w-6xl mx-auto px-6 py-8 space-y-6">
        <div className="flex flex-wrap gap-2 border-b border-white/10 pb-3">
          {[
            { id: 'stock', label: 'المخزن' },
            { id: 'sell', label: 'بيع' },
            { id: 'reports', label: 'تقارير المبيعات' },
            { id: 'closing', label: 'تقفيل يومي' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors ${tab === t.id ? 'bg-emerald-600 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10'}`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'stock' && (
          <div className="grid md:grid-cols-2 gap-6">
            <div className="rounded-2xl border border-white/10 p-6" style={cardStyle}>
              <h2 className="text-lg font-bold text-emerald-300 mb-4">منتج جديد</h2>
              <form onSubmit={handleAddProduct} className="space-y-3">
                <div>
                  <label className={labelClass}>الاسم <span className="text-red-400">*</span></label>
                  <input className={inputClass} value={newProduct.name} onChange={(e) => setNewProduct((p) => ({ ...p, name: e.target.value }))} required />
                </div>
                <div>
                  <label className={labelClass}>SKU (اختياري)</label>
                  <input className={inputClass} value={newProduct.sku} onChange={(e) => setNewProduct((p) => ({ ...p, sku: e.target.value }))} />
                </div>
                <div>
                  <label className={labelClass}>الوحدة (اختياري)</label>
                  <input className={inputClass} value={newProduct.unit} onChange={(e) => setNewProduct((p) => ({ ...p, unit: e.target.value }))} placeholder="قطعة / علبة / شريط" />
                  <p className="text-slate-500 text-xs mt-1 leading-relaxed">
                    تُستخدم لتوضيح وحدة البيع أو العرض (مثل علبة، أمبول، شريط) حتى تظهر في القوائم والفواتير بشكل واضح — وليست للتحويل بين وحدات مختلفة.
                  </p>
                </div>
                <div>
                  <label className={labelClass}>السعر</label>
                  <input type="number" min="0" step="0.01" className={inputClass} value={newProduct.default_unit_sale_price} onChange={(e) => setNewProduct((p) => ({ ...p, default_unit_sale_price: e.target.value }))} placeholder="سعر البيع للوحدة" />
                </div>
                <button type="submit" className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-medium">حفظ المنتج</button>
              </form>
            </div>

            <div className="rounded-2xl border border-white/10 p-6" style={cardStyle}>
              <h2 className="text-lg font-bold text-emerald-300 mb-4">إضافة دفعة للمخزن</h2>
              <form onSubmit={handleAddLot} className="space-y-3">
                <div>
                  <label className={labelClass}>المنتج</label>
                  <select className={inputClass} value={lotForm.product_id} onChange={(e) => setLotForm((f) => ({ ...f, product_id: e.target.value }))} required>
                    <option value="">— اختر —</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                  {selectedProductForLot && (
                    <p className="text-slate-500 text-xs mt-1">
                      السعر: <span className="font-mono text-slate-300">{round2(selectedProductForLot.default_unit_sale_price)}</span>
                      {selectedProductForLot.unit ? ` ${selectedProductForLot.unit}` : ''}
                    </p>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className={labelClass}>الكمية</label>
                    <input type="number" min="0" step="0.01" className={inputClass} value={lotForm.qty} onChange={(e) => setLotForm((f) => ({ ...f, qty: e.target.value }))} required />
                  </div>
                  <div>
                    <label className={labelClass}>سعر الشراء للوحدة</label>
                    <input type="number" min="0" step="0.01" className={inputClass} value={lotForm.unit_purchase_price} onChange={(e) => setLotForm((f) => ({ ...f, unit_purchase_price: e.target.value }))} required />
                  </div>
                </div>
                <div>
                  <label className={labelClass}>تاريخ الدفعة</label>
                  <input type="date" className={inputClass} value={lotForm.lot_date} onChange={(e) => setLotForm((f) => ({ ...f, lot_date: e.target.value }))} />
                </div>
                <button type="submit" className="w-full py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-medium">إضافة للمخزن</button>
              </form>
            </div>

            <div className="md:col-span-2 rounded-2xl border border-white/10 p-6" style={cardStyle}>
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <h2 className="text-lg font-bold text-white">أرصدة المخزن</h2>
                <button
                  type="button"
                  onClick={handleClearStock}
                  disabled={clearingStock || loading}
                  className="px-3 py-2 rounded-xl bg-red-600/90 hover:bg-red-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-medium"
                >
                  {clearingStock ? 'جاري مسح المخزون...' : 'مسح المخزون'}
                </button>
              </div>
              {loading ? <p className="text-slate-400">جاري التحميل...</p> : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-right min-w-[920px]">
                    <thead>
                      <tr className="border-b border-white/10 text-slate-400">
                        <th className="py-2 px-1">المنتج</th>
                        <th className="py-2 px-1">الوحدة</th>
                        <th className="py-2 px-1">SKU</th>
                        <th className="py-2 px-1 font-mono">الكمية</th>
                        <th className="py-2 px-1 font-mono">سعر شراء (أقدم دفعة)</th>
                        <th className="py-2 px-1 font-mono">السعر</th>
                        <th className="py-2 px-1 font-mono">إجمالي تكلفة</th>
                        <th className="py-2 px-1 font-mono">قيمة بالبيع</th>
                        <th className="py-2 px-1 font-mono text-emerald-400">ربح تقديري</th>
                        <th className="py-2 px-1">إجراءات</th>
                      </tr>
                    </thead>
                    <tbody>
                      {products.map((p) => (
                        <Fragment key={p.id}>
                          <tr className="border-b border-white/5 text-slate-200">
                            <td className="py-2 px-1 font-medium">{p.name}</td>
                            <td className="py-2 px-1 text-slate-400">{p.unit || '—'}</td>
                            <td className="py-2 px-1 text-slate-500">{p.sku || '—'}</td>
                            <td className="py-2 px-1 font-mono">{round2(p.qty_on_hand)}</td>
                            <td className="py-2 px-1 font-mono">{fifoHeadPrice(p)}</td>
                            <td className="py-2 px-1 font-mono">{round2(p.default_unit_sale_price)}</td>
                            <td className="py-2 px-1 font-mono">{round2(p.total_cost_value)}</td>
                            <td className="py-2 px-1 font-mono">{round2(p.total_sale_value)}</td>
                            <td className="py-2 px-1 font-mono text-emerald-400">{round2(p.profit_if_sold_at_list)}</td>
                            <td className="py-2 px-1 whitespace-nowrap">
                              <button type="button" onClick={() => toggleStockLots(p.id)} className="text-cyan-400 text-xs ml-2 hover:underline">
                                {expandedStockProduct === p.id ? 'إخفاء الدفعات' : 'الدفعات'}
                              </button>
                              <button type="button" onClick={() => setEditProduct({ id: p.id, name: p.name, sku: p.sku || '', unit: p.unit || '', default_unit_sale_price: String(round2(p.default_unit_sale_price)) })} className="text-amber-300 text-xs ml-2 hover:underline">تعديل</button>
                              <button type="button" onClick={() => handleDeleteProduct(p)} className="text-red-400 text-xs hover:underline">حذف</button>
                            </td>
                          </tr>
                          {expandedStockProduct === p.id && (
                            <tr key={`${p.id}-lots`} className="bg-slate-800/30">
                              <td colSpan={10} className="py-3 px-2 text-xs">
                                <p className="text-slate-400 mb-2">دفعات المخزن لهذا المنتج</p>
                                <div className="overflow-x-auto">
                                  <table className="w-full text-right border border-white/10 rounded-lg">
                                    <thead>
                                      <tr className="text-slate-500">
                                        <th className="p-2">التاريخ</th>
                                        <th className="p-2">كمية أولية</th>
                                        <th className="p-2">متبقي</th>
                                        <th className="p-2">سعر شراء</th>
                                        <th className="p-2">ملاحظات</th>
                                        <th className="p-2">—</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {(lotsByProduct[p.id] || []).map((lot) => (
                                        <tr key={lot.id} className="border-t border-white/5 text-slate-300">
                                          <td className="p-2 font-mono">{lot.lot_date || '—'}</td>
                                          <td className="p-2 font-mono">{round2(lot.qty_initial)}</td>
                                          <td className="p-2 font-mono">{round2(lot.qty_remaining)}</td>
                                          <td className="p-2 font-mono">{round2(lot.unit_purchase_price)}</td>
                                          <td className="p-2 max-w-[140px] truncate">{lot.notes || '—'}</td>
                                          <td className="p-2 whitespace-nowrap">
                                            <button type="button" className="text-amber-300 ml-2" onClick={() => setLotEdit({
                                              id: lot.id,
                                              product_id: p.id,
                                              qty_initial: round2(lot.qty_initial),
                                              qty_remaining: round2(lot.qty_remaining),
                                              unit_purchase_price: round2(lot.unit_purchase_price),
                                              lot_date: (lot.lot_date || '').slice(0, 10),
                                              notes: lot.notes || '',
                                            })}>تعديل</button>
                                            <button type="button" className="text-red-400" onClick={() => handleDeleteLot(lot, p.id)}>حذف</button>
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                                {!(lotsByProduct[p.id] || []).length && <p className="text-slate-500 py-2">لا توجد دفعات.</p>}
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      ))}
                    </tbody>
                    {!!products.length && (
                      <tfoot>
                        <tr className="border-t-2 border-emerald-500/30 text-emerald-200 font-medium">
                          <td colSpan={6} className="py-2 px-1 text-left">الإجمالي</td>
                          <td className="py-2 px-1 font-mono">{round2(stockTotals.total_cost_value)}</td>
                          <td className="py-2 px-1 font-mono">{round2(stockTotals.total_sale_value)}</td>
                          <td className="py-2 px-1 font-mono text-emerald-400">{round2(stockTotals.profit_if_sold_at_list)}</td>
                          <td />
                        </tr>
                      </tfoot>
                    )}
                  </table>
                  {!products.length && <p className="text-slate-500 mt-4">لا توجد منتجات بعد.</p>}
                </div>
              )}
            </div>

            {editProduct && (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60" role="dialog">
                <div className="rounded-2xl border border-white/10 p-6 max-w-md w-full" style={cardStyle}>
                  <h3 className="text-lg font-bold text-white mb-4">تعديل منتج</h3>
                  <form onSubmit={handleSaveEditProduct} className="space-y-3">
                    <div>
                      <label className={labelClass}>الاسم</label>
                      <input className={inputClass} value={editProduct.name} onChange={(e) => setEditProduct((x) => ({ ...x, name: e.target.value }))} required />
                    </div>
                    <div>
                      <label className={labelClass}>SKU</label>
                      <input className={inputClass} value={editProduct.sku} onChange={(e) => setEditProduct((x) => ({ ...x, sku: e.target.value }))} />
                    </div>
                    <div>
                      <label className={labelClass}>الوحدة</label>
                      <input className={inputClass} value={editProduct.unit} onChange={(e) => setEditProduct((x) => ({ ...x, unit: e.target.value }))} />
                    </div>
                    <div>
                      <label className={labelClass}>السعر</label>
                      <input type="number" min="0" step="0.01" className={inputClass} value={editProduct.default_unit_sale_price} onChange={(e) => setEditProduct((x) => ({ ...x, default_unit_sale_price: e.target.value }))} />
                    </div>
                    <div className="flex gap-2 pt-2">
                      <button type="submit" className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white">حفظ</button>
                      <button type="button" onClick={() => setEditProduct(null)} className="flex-1 py-2.5 rounded-xl bg-white/10 text-slate-200">إلغاء</button>
                    </div>
                  </form>
                </div>
              </div>
            )}

            {lotEdit && (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60" role="dialog">
                <div className="rounded-2xl border border-white/10 p-6 max-w-md w-full" style={cardStyle}>
                  <h3 className="text-lg font-bold text-white mb-4">تعديل دفعة مخزن</h3>
                  <form onSubmit={submitLotEdit} className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className={labelClass}>متبقي</label>
                        <input type="number" min="0" step="0.01" className={inputClass} value={lotEdit.qty_remaining} onChange={(e) => setLotEdit((x) => ({ ...x, qty_remaining: parseFloat(e.target.value) || 0 }))} required />
                      </div>
                      <div>
                        <label className={labelClass}>سعر الشراء للوحدة</label>
                        <input type="number" min="0" step="0.01" className={inputClass} value={lotEdit.unit_purchase_price} onChange={(e) => setLotEdit((x) => ({ ...x, unit_purchase_price: parseFloat(e.target.value) || 0 }))} required />
                      </div>
                    </div>
                    <div>
                      <label className={labelClass}>تاريخ الدفعة</label>
                      <input type="date" className={inputClass} value={lotEdit.lot_date} onChange={(e) => setLotEdit((x) => ({ ...x, lot_date: e.target.value }))} />
                    </div>
                    <div>
                      <label className={labelClass}>ملاحظات</label>
                      <input className={inputClass} value={lotEdit.notes} onChange={(e) => setLotEdit((x) => ({ ...x, notes: e.target.value }))} />
                    </div>
                    <p className="text-slate-500 text-xs">لا يمكن تعديل سعر الشراء إذا بيع جزء من الدفعة. الكمية المتبقية لا تتجاوز الكمية الأولية ({lotEdit.qty_initial}).</p>
                    <div className="flex gap-2 pt-2">
                      <button type="submit" className="flex-1 py-2.5 rounded-xl bg-cyan-600 text-white">حفظ</button>
                      <button type="button" onClick={() => setLotEdit(null)} className="flex-1 py-2.5 rounded-xl bg-white/10 text-slate-200">إلغاء</button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'sell' && (
          <div className="rounded-2xl border border-white/10 p-6" style={cardStyle}>
            <h2 className="text-lg font-bold text-amber-300 mb-2">بيع — يُرسل طلب إيداع للماليات</h2>
            <p className="text-slate-400 text-sm mb-6">اختر المنتجات من القائمة؛ يُعبأ السعر من السجل المخزّن للمنتج ولا يمكن تعديله هنا. تُخصم الكمية بالأقدمية (FIFO) بعد اعتماد الماليات؛ تقدير الربح أدناه يستخدم نفس تكديس الدفعات.</p>
            <form onSubmit={handleSubmitSale} className="space-y-4">
              {saleLines.map((ln, i) => {
                const lineSub = round2(round2(ln.qty) * round2(ln.unit_sale_price))
                return (
                <div key={i} className="grid md:grid-cols-12 gap-3 items-end border border-white/5 rounded-xl p-4">
                  <div className="md:col-span-4">
                    <label className={labelClass}>المنتج</label>
                    <select className={inputClass} value={ln.product_id} onChange={(e) => updateSaleLineProduct(i, e.target.value)}>
                      <option value="">— اختر من القائمة —</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>{p.name} (متاح {round2(p.qty_on_hand)})</option>
                      ))}
                    </select>
                  </div>
                  <div className="md:col-span-2">
                    <label className={labelClass}>الكمية</label>
                    <input type="number" min="0" step="0.01" className={inputClass} value={ln.qty} onChange={(e) => updateSaleLine(i, 'qty', e.target.value)} />
                  </div>
                  <div className="md:col-span-2">
                    <label className={labelClass}>السعر</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      readOnly
                      tabIndex={-1}
                      className={`${inputClass} bg-slate-800/90 cursor-not-allowed opacity-95`}
                      value={ln.unit_sale_price}
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className={labelClass}>إجمالي السطر</label>
                    <div className={`${inputClass} bg-slate-800/80 font-mono`}>{formatMoneyDisplay(lineSub)}</div>
                  </div>
                  <div className="md:col-span-2 flex gap-2 justify-end">
                    {saleLines.length > 1 && (
                      <button type="button" onClick={() => removeSaleLine(i)} className="px-3 py-2 rounded-lg bg-red-500/20 text-red-300 text-sm">حذف</button>
                    )}
                  </div>
                </div>
                )
              })}
              <button type="button" onClick={addSaleLine} className="text-sm text-cyan-400 hover:underline">+ إضافة صنف</button>

              <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <label className={labelClass}>طريقة الدفع (للخزنة)</label>
                  <select className={inputClass} value={salePayment} onChange={(e) => setSalePayment(e.target.value)}>
                    <option value="cash">كاش</option>
                    <option value="bank">بنك</option>
                    {moneyAccounts.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className={labelClass}>تاريخ البيع</label>
                  <input type="date" className={inputClass} value={saleDate} onChange={(e) => setSaleDate(e.target.value)} />
                </div>
                <div>
                  <label className={labelClass}>إجمالي البيع</label>
                  <div className={`${inputClass} bg-slate-800/80 font-mono`}>{formatMoneyDisplay(saleTotals)}</div>
                </div>
                <div>
                  <label className={labelClass}>ربح تقديري (FIFO)</label>
                  <div className={`${inputClass} bg-emerald-950/40 font-mono text-emerald-300`}>
                    {fifoProfitErr ? <span className="text-amber-400 text-sm font-sans">{fifoProfitErr}</span> : fifoSaleProfit != null ? formatMoneyDisplay(fifoSaleProfit) : '—'}
                  </div>
                </div>
              </div>
              <div>
                <label className={labelClass}>ملاحظات</label>
                <input className={inputClass} value={saleNotes} onChange={(e) => setSaleNotes(e.target.value)} placeholder="اختياري" />
              </div>
              <button type="submit" disabled={submittingSale} className="w-full md:w-auto px-8 py-3 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-medium">
                {submittingSale ? 'جاري الإرسال...' : 'إرسال للبيع (طلب للماليات)'}
              </button>
            </form>
          </div>
        )}

        {tab === 'reports' && (
          <div className="rounded-2xl border border-white/10 p-6 space-y-4" style={cardStyle}>
            <h2 className="text-lg font-bold text-cyan-300">مبيعات معتمدة</h2>
            <div className="flex flex-wrap gap-3">
              <input type="date" className={inputClass} value={reportFrom} onChange={(e) => setReportFrom(e.target.value)} />
              <span className="text-slate-500 self-center">إلى</span>
              <input type="date" className={inputClass} value={reportTo} onChange={(e) => setReportTo(e.target.value)} />
              <button type="button" onClick={loadReports} className="px-4 py-2 rounded-xl bg-slate-600 text-white">تحديث</button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-white/10 text-slate-400">
                    <th className="py-2 px-2 text-right">التاريخ</th>
                    <th className="py-2 px-2 text-right min-w-[200px]">الأصناف والكميات</th>
                    <th className="py-2 px-2 text-right">إجمالي البيع</th>
                    <th className="py-2 px-2 text-right">تكلفة FIFO</th>
                    <th className="py-2 px-2 text-right">الربح</th>
                    <th className="py-2 px-2 text-right">تفاصيل</th>
                  </tr>
                </thead>
                <tbody>
                  {reportSales.map((s) => (
                    <tr key={s.id} className="border-b border-white/5 text-slate-200">
                      <td className="py-2 px-2 whitespace-nowrap">{s.sale_date}</td>
                      <td className="py-2 px-2 text-slate-300 text-xs leading-relaxed max-w-[320px]">{formatSaleLinesSummary(s.lines)}</td>
                      <td className="py-2 px-2 font-mono">{round2(s.total_sale)}</td>
                      <td className="py-2 px-2 font-mono">{round2(s.total_fifo_cost)}</td>
                      <td className="py-2 px-2 font-mono text-emerald-400">{round2(s.profit)}</td>
                      <td className="py-2 px-2">
                        <button type="button" className="text-cyan-400 text-sm" onClick={() => expandSale(s.id)}>
                          {expandedSale === s.id ? 'إخفاء' : 'عرض'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
                {!!reportSales.length && (
                  <tfoot>
                    <tr className="border-t border-cyan-500/30 font-medium text-cyan-100">
                      <td className="py-2 px-2">الإجمالي</td>
                      <td className="py-2 px-2 text-slate-500">—</td>
                      <td className="py-2 px-2 font-mono">{formatMoneyDisplay(reportTotals.sale)}</td>
                      <td className="py-2 px-2 font-mono">{formatMoneyDisplay(reportTotals.cost)}</td>
                      <td className="py-2 px-2 font-mono text-emerald-400">{formatMoneyDisplay(reportTotals.profit)}</td>
                      <td />
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
            {expandedSale && (
              <div className="mt-4 rounded-xl border border-white/10 p-4 bg-slate-800/40">
                <p className="text-slate-400 text-sm mb-2">بنود البيع</p>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-slate-500">
                      <th className="text-right py-1">المنتج</th>
                      <th className="text-right py-1">الكمية</th>
                      <th className="text-right py-1">السعر</th>
                      <th className="text-right py-1">إجمالي سطر</th>
                      <th className="text-right py-1">تكلفة FIFO</th>
                    </tr>
                  </thead>
                  <tbody>
                    {saleLineDetail.map((ln) => (
                      <tr key={ln.id}>
                        <td className="py-1">{ln.product_name || ln.product_id}</td>
                        <td className="py-1 font-mono">{round2(ln.qty)}</td>
                        <td className="py-1 font-mono">{round2(ln.unit_sale_price)}</td>
                        <td className="py-1 font-mono">{round2(ln.line_total)}</td>
                        <td className="py-1 font-mono">{round2(ln.fifo_cost_total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === 'closing' && (
          <div className="grid md:grid-cols-2 gap-6">
            <div className="rounded-2xl border border-white/10 p-6" style={cardStyle}>
              <h2 className="text-lg font-bold text-violet-300 mb-4">تقفيل يومي</h2>
              <p className="text-slate-400 text-sm mb-4">يُسجّل ملخص مبيعات اليوم المعتمدة (لا يمنع مبيعات لاحقة).</p>
              <form onSubmit={handleDailyClosing} className="space-y-3">
                <div>
                  <label className={labelClass}>التاريخ</label>
                  <input type="date" className={inputClass} value={closingDate} onChange={(e) => setClosingDate(e.target.value)} required />
                </div>
                <div>
                  <label className={labelClass}>ملاحظات</label>
                  <input className={inputClass} value={closingNotes} onChange={(e) => setClosingNotes(e.target.value)} />
                </div>
                <button type="submit" className="w-full py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white">تسجيل التقفيل</button>
              </form>
            </div>
            <div className="rounded-2xl border border-white/10 p-6" style={cardStyle}>
              <h2 className="text-lg font-bold text-white mb-4">سجل التقفيل</h2>
              <ul className="space-y-3 text-sm text-slate-300 max-h-[28rem] overflow-y-auto">
                {closings.map((c) => (
                  <li key={c.id} className="border border-white/10 rounded-xl p-3 bg-slate-800/30">
                    <div className="flex flex-wrap items-center gap-2 justify-between">
                      <span className="text-white font-medium">{c.closing_date}</span>
                      <span className="text-slate-400">
                        بيع: {round2(c.total_sales)} — تكلفة: {round2(c.total_cogs)} — ربح: {round2(c.total_profit)} — عمليات: {c.sales_count}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleClosingDayDetail(c.closing_date)}
                        className="text-cyan-400 text-xs hover:underline"
                      >
                        {closingDayDetail?.date === c.closing_date ? 'إخفاء الأصناف' : 'عرض الأصناف والكميات'}
                      </button>
                    </div>
                    {closingDayDetail?.date === c.closing_date && (
                      <div className="mt-3 overflow-x-auto">
                        <table className="w-full text-xs text-right">
                          <thead>
                            <tr className="text-slate-500 border-b border-white/10">
                              <th className="py-1 px-2">الصنف</th>
                              <th className="py-1 px-2">الكمية</th>
                              <th className="py-1 px-2">إجمالي بيع</th>
                              <th className="py-1 px-2">تكلفة FIFO</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(closingDayDetail.items || []).map((it, idx) => (
                              <tr key={`${it.product_id}-${idx}`} className="border-b border-white/5 text-slate-200">
                                <td className="py-1 px-2">{it.product_name || it.product_id}</td>
                                <td className="py-1 px-2 font-mono">{round2(it.qty)}</td>
                                <td className="py-1 px-2 font-mono">{round2(it.line_total)}</td>
                                <td className="py-1 px-2 font-mono">{round2(it.fifo_cost_total)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        {!(closingDayDetail.items || []).length && (
                          <p className="text-slate-500 py-2">لا توجد بنود لهذا اليوم.</p>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              {!closings.length && <p className="text-slate-500">لا يوجد تقفيل بعد.</p>}
            </div>
          </div>
        )}
      </main>
    </div>
  )
}
