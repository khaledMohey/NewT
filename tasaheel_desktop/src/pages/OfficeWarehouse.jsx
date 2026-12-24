import useMoneyAccounts from '../components/useMoneyAccounts'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import LogoImg from '../components/LogoImg'
import { formatMoneyDisplay } from '../utils/numberFormat'
import {
  addOfficeWarehouseItem,
  getOfficeWarehouse,
  receiveOfficeWarehouse,
  updateOfficeWarehouseItem,
  updateOfficeWarehouseLot,
} from '../api/dataApi'
import { localDate, todayLocal } from '../utils/localDate'

const inputClass = 'w-full px-4 py-2.5 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500'
const labelClass = 'block text-sm font-medium text-slate-300 mb-1'
const cardStyle = {
  background: 'linear-gradient(135deg, rgba(30, 41, 59, 0.75) 0%, rgba(15, 23, 42, 0.9) 100%)',
  boxShadow: '0 8px 32px rgba(0,0,0,0.25), inset 0 1px 0 rgba(255,255,255,0.06)',
}

const todayIso = () => todayLocal()

const movementLabel = (type) => {
  if (type === 'in') return 'إدخال'
  if (type === 'out') return 'صرف'
  if (type === 'return') return 'إرجاع'
  return type || '—'
}

const OfficeWarehouse = () => {
  const navigate = useNavigate()
  const [items, setItems] = useState([])
  const [lots, setLots] = useState([])
  const [movements, setMovements] = useState([])
  const [itemName, setItemName] = useState('')
  const [salePrice, setSalePrice] = useState('')
  const [openingQty, setOpeningQty] = useState('')
  const [openingCost, setOpeningCost] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('cash')
  const moneyAccounts = useMoneyAccounts()
  const [itemId, setItemId] = useState('')
  const [qty, setQty] = useState('')
  const [unitCost, setUnitCost] = useState('')
  const [receivedAt, setReceivedAt] = useState(todayIso)
  const [notes, setNotes] = useState('')
  const [editingItemId, setEditingItemId] = useState('')
  const [editName, setEditName] = useState('')
  const [editSalePrice, setEditSalePrice] = useState('')
  const [editingLotId, setEditingLotId] = useState('')
  const [editUnitCost, setEditUnitCost] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const load = async () => {
    const data = await getOfficeWarehouse()
    if (data?.error) setError(data.error)
    setItems(Array.isArray(data?.items) ? data.items : [])
    setLots(Array.isArray(data?.lots) ? data.lots : [])
    setMovements(Array.isArray(data?.movements) ? data.movements : [])
  }

  useEffect(() => {
    load()
  }, [])

  const selectedItem = useMemo(
    () => items.find((item) => item.id === itemId) || null,
    [items, itemId],
  )

  const flash = (message) => {
    setSuccess(message)
    setTimeout(() => setSuccess(''), 1000)
  }

  const handleAddItem = async (e) => {
    e.preventDefault()
    const name = itemName.trim()
    if (!name) {
      setError('اكتب اسم الصنف')
      return
    }
    if (salePrice === '' || Number(salePrice) < 0 || Number.isNaN(Number(salePrice))) {
      setError('اكتب سعر بيع الواحدة')
      return
    }
    const opening = openingQty === '' ? 0 : Number(openingQty)
    if (Number.isNaN(opening) || opening < 0) {
      setError('الكمية الافتتاحية غير صحيحة')
      return
    }
    if (opening > 0 && (openingCost === '' || Number(openingCost) < 0 || Number.isNaN(Number(openingCost)))) {
      setError('اكتب سعر شراء الواحدة للكمية الافتتاحية')
      return
    }
    setLoading(true)
    setError('')
    const res = await addOfficeWarehouseItem({
      name,
      sale_price: Number(salePrice),
      opening_qty: opening,
      opening_unit_cost: opening > 0 ? Number(openingCost) : 0,
    })
    setLoading(false)
    if (res?.success === false) {
      setError(res.error || 'فشل إضافة الصنف')
      return
    }
    setItemName('')
    setSalePrice('')
    setOpeningQty('')
    setOpeningCost('')
    if (res?.item?.id) setItemId(res.item.id)
    await load()
    flash('تمت إضافة الصنف وظهر في الخدمات المكتبية')
  }

  const handleReceive = async (e) => {
    e.preventDefault()
    if (!itemId) {
      setError('اختر الصنف')
      return
    }
    const quantity = Number(qty)
    const cost = Number(unitCost)
    if (!(quantity > 0)) {
      setError('اكتب كمية أكبر من صفر')
      return
    }
    if (Number.isNaN(cost) || cost < 0 || unitCost === '') {
      setError('اكتب سعر شراء الواحدة')
      return
    }
    setLoading(true)
    setError('')
    const res = await receiveOfficeWarehouse({
      item_id: itemId,
      qty: quantity,
      unit_cost: cost,
      received_at: receivedAt,
      notes,
      payment_method: paymentMethod,
    })
    setLoading(false)
    if (res?.success === false) {
      setError(res.error || 'فشل إدخال الكمية')
      return
    }
    setQty('')
    setUnitCost('')
    setNotes('')
    await load()
    flash(Number(res?.expense_amount) > 0
      ? 'تم إدخال الكمية وإرسال مصروف الشراء للماليات'
      : 'تم إدخال الكمية للمخزن')
  }

  const startEditItem = (item) => {
    setEditingItemId(item.id)
    setEditName(item.name || '')
    setEditSalePrice(String(item.sale_price ?? ''))
  }

  const saveEditItem = async (item) => {
    const name = editName.trim()
    if (!name) {
      setError('اكتب اسم الصنف')
      return
    }
    if (editSalePrice === '' || Number(editSalePrice) < 0 || Number.isNaN(Number(editSalePrice))) {
      setError('اكتب سعر بيع الواحدة')
      return
    }
    setLoading(true)
    setError('')
    const res = await updateOfficeWarehouseItem({ id: item.id, name, sale_price: Number(editSalePrice) })
    setLoading(false)
    if (res?.success === false) {
      setError(res.error || 'فشل تعديل الصنف')
      return
    }
    setEditingItemId('')
    await load()
    flash('تم تعديل الصنف')
  }

  const saveEditLot = async (lot) => {
    if (editUnitCost === '' || Number(editUnitCost) < 0 || Number.isNaN(Number(editUnitCost))) {
      setError('اكتب سعر شراء الواحدة')
      return
    }
    setLoading(true)
    setError('')
    const res = await updateOfficeWarehouseLot({ id: lot.id, unit_cost: Number(editUnitCost) })
    setLoading(false)
    if (res?.success === false) {
      setError(res.error || 'فشل تعديل سعر الشراء')
      return
    }
    setEditingLotId('')
    await load()
    flash('تم تعديل سعر شراء الواحدة')
  }

  return (
    <div className="min-h-screen p-4 md:p-6">
      <div className="max-w-6xl mx-auto">
        <div className="flex items-center justify-between gap-3 mb-5">
          <div className="flex items-center gap-3">
            <LogoImg className="h-12 w-auto" />
            <div>
              <h1 className="text-2xl font-bold text-white">المخزن</h1>
              <p className="text-sm text-slate-400">إدخال الأصناف والكميات بسعر شراء الواحدة، والصرف بنظام الوارد أولاً يصرف أولاً</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="px-4 py-2 rounded-xl bg-slate-700 hover:bg-slate-600 text-white text-sm"
          >
            رجوع
          </button>
        </div>

        {error ? <div className="mb-4 rounded-xl bg-rose-500/15 border border-rose-400/30 text-rose-100 px-4 py-3 text-center">{error}</div> : null}
        {success ? <div className="mb-4 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-emerald-100 px-4 py-3 text-center">{success}</div> : null}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-5">
          <form onSubmit={handleAddItem} className="rounded-2xl border border-white/10 p-4" style={cardStyle}>
            <h2 className="text-lg font-bold text-white mb-3">صنف جديد</h2>
            <label className={labelClass}>اسم الصنف</label>
            <input className={inputClass} value={itemName} onChange={(e) => setItemName(e.target.value)} placeholder="مثال: دفاتر" />
            <label className={`${labelClass} mt-3`}>سعر بيع الواحدة</label>
            <input className={inputClass} value={salePrice} onChange={(e) => setSalePrice(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="0" />
            <label className={`${labelClass} mt-3`}>كمية افتتاحية (اختياري)</label>
            <input className={inputClass} value={openingQty} onChange={(e) => setOpeningQty(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="0" />
            {Number(openingQty) > 0 ? (
              <>
                <label className={`${labelClass} mt-3`}>سعر شراء الواحدة للكمية الافتتاحية</label>
                <input className={inputClass} value={openingCost} onChange={(e) => setOpeningCost(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="0" />
              </>
            ) : null}
            <button type="submit" disabled={loading} className="mt-3 px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-medium disabled:opacity-50">
              إضافة الصنف
            </button>
          </form>

          <form onSubmit={handleReceive} className="rounded-2xl border border-white/10 p-4" style={cardStyle}>
            <h2 className="text-lg font-bold text-white mb-3">إدخال كمية</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className={labelClass}>الصنف</label>
                <select className={inputClass} value={itemId} onChange={(e) => setItemId(e.target.value)}>
                  <option value="">اختر الصنف</option>
                  {items.map((item) => (
                    <option key={item.id} value={item.id}>{item.name} — المتاح {item.qty}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass}>الكمية</label>
                <input className={inputClass} value={qty} onChange={(e) => setQty(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="0" />
              </div>
              <div>
                <label className={labelClass}>سعر شراء الواحدة</label>
                <input className={inputClass} value={unitCost} onChange={(e) => setUnitCost(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="0" />
              </div>
              <div>
                <label className={labelClass}>تاريخ الإدخال</label>
                <input type="date" className={inputClass} value={receivedAt} onChange={(e) => setReceivedAt(e.target.value)} />
              </div>
              <div>
                <label className={labelClass}>ملاحظات</label>
                <input className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="اختياري" />
              </div>
              <div>
                <label className={labelClass}>طريقة الدفع</label>
                <select className={inputClass} value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                  <option value="cash">كاش</option>
                  <option value="bank">انستاباي</option>
                  {moneyAccounts.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}
                </select>
              </div>
            </div>
            {Number(qty) > 0 && unitCost !== '' ? (
              <p className="text-xs text-amber-200 mt-2">
                إجمالي الشراء {formatMoneyDisplay(Number(qty) * Number(unitCost || 0))} — يتسجل مصروف في الماليات بعد الموافقة
              </p>
            ) : null}
            {selectedItem ? (
              <p className="text-xs text-cyan-200 mt-2">المتاح حالياً من {selectedItem.name}: {selectedItem.qty} — سعر البيع {formatMoneyDisplay(selectedItem.sale_price)}</p>
            ) : null}
            <button type="submit" disabled={loading} className="mt-3 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-medium disabled:opacity-50">
              تسجيل الإدخال
            </button>
          </form>
        </div>

        <div className="rounded-2xl border border-white/10 p-4 mb-5 overflow-x-auto" style={cardStyle}>
          <h2 className="text-lg font-bold text-white mb-3">الأصناف والكميات</h2>
          <table className="w-full text-sm text-right">
            <thead className="text-slate-400">
              <tr>
                <th className="py-2">الصنف</th>
                <th className="py-2">الكمية المتاحة</th>
                <th className="py-2">سعر شراء الواحدة التالي</th>
                <th className="py-2">سعر بيع الواحدة</th>
                <th className="py-2">قيمة المتبقي</th>
                <th className="py-2">تعديل</th>
              </tr>
            </thead>
            <tbody>
              {items.length === 0 ? (
                <tr><td colSpan="6" className="py-4 text-center text-slate-500">لا توجد أصناف بعد</td></tr>
              ) : items.map((item) => (
                <tr key={item.id} className="border-t border-white/10 text-slate-100">
                  <td className="py-2">
                    {editingItemId === item.id ? (
                      <input className={inputClass} value={editName} onChange={(e) => setEditName(e.target.value)} />
                    ) : item.name}
                  </td>
                  <td className="py-2">{item.qty}</td>
                  <td className="py-2">{formatMoneyDisplay(item.fifo_unit_cost)}</td>
                  <td className="py-2">
                    {editingItemId === item.id ? (
                      <input className={inputClass} value={editSalePrice} onChange={(e) => setEditSalePrice(e.target.value.replace(/[^0-9.]/g, ''))} />
                    ) : formatMoneyDisplay(item.sale_price)}
                  </td>
                  <td className="py-2">{formatMoneyDisplay(item.stock_value)}</td>
                  <td className="py-2">
                    {editingItemId === item.id ? (
                      <div className="flex gap-2">
                        <button type="button" disabled={loading} onClick={() => saveEditItem(item)} className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-xs">حفظ</button>
                        <button type="button" onClick={() => setEditingItemId('')} className="px-3 py-1 rounded-lg bg-slate-600 text-white text-xs">إلغاء</button>
                      </div>
                    ) : (
                      <button type="button" onClick={() => startEditItem(item)} className="px-3 py-1 rounded-lg bg-cyan-700 text-white text-xs">تعديل</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="rounded-2xl border border-white/10 p-4 mb-5 overflow-x-auto" style={cardStyle}>
          <h2 className="text-lg font-bold text-white mb-3">المدخلات</h2>
          <table className="w-full text-sm text-right">
            <thead className="text-slate-400">
              <tr>
                <th className="py-2">التاريخ</th>
                <th className="py-2">الصنف</th>
                <th className="py-2">الكمية</th>
                <th className="py-2">المتبقي من الإدخال</th>
                <th className="py-2">سعر شراء الواحدة</th>
                <th className="py-2">ملاحظات</th>
                <th className="py-2">تعديل</th>
              </tr>
            </thead>
            <tbody>
              {lots.length === 0 ? (
                <tr><td colSpan="7" className="py-4 text-center text-slate-500">لا توجد مدخلات</td></tr>
              ) : lots.map((lot) => (
                <tr key={lot.id} className="border-t border-white/10 text-slate-100">
                  <td className="py-2">{lot.received_at || '—'}</td>
                  <td className="py-2">{lot.item_name}</td>
                  <td className="py-2">{lot.qty_in}</td>
                  <td className="py-2">{lot.qty_remaining}</td>
                  <td className="py-2">
                    {editingLotId === lot.id ? (
                      <input className={inputClass} value={editUnitCost} onChange={(e) => setEditUnitCost(e.target.value.replace(/[^0-9.]/g, ''))} />
                    ) : formatMoneyDisplay(lot.unit_cost)}
                  </td>
                  <td className="py-2">{lot.notes || '—'}</td>
                  <td className="py-2">
                    {editingLotId === lot.id ? (
                      <div className="flex gap-2">
                        <button type="button" disabled={loading} onClick={() => saveEditLot(lot)} className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-xs">حفظ</button>
                        <button type="button" onClick={() => setEditingLotId('')} className="px-3 py-1 rounded-lg bg-slate-600 text-white text-xs">إلغاء</button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingLotId(lot.id)
                          setEditUnitCost(String(lot.unit_cost ?? ''))
                        }}
                        className="px-3 py-1 rounded-lg bg-cyan-700 text-white text-xs"
                      >
                        تعديل
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="rounded-2xl border border-white/10 p-4 overflow-x-auto" style={cardStyle}>
          <h2 className="text-lg font-bold text-white mb-3">حركة المخزن</h2>
          <table className="w-full text-sm text-right">
            <thead className="text-slate-400">
              <tr>
                <th className="py-2">التاريخ</th>
                <th className="py-2">الصنف</th>
                <th className="py-2">الحركة</th>
                <th className="py-2">الكمية</th>
                <th className="py-2">سعر شراء الواحدة</th>
                <th className="py-2">الإجمالي</th>
                <th className="py-2">البيان</th>
              </tr>
            </thead>
            <tbody>
              {movements.length === 0 ? (
                <tr><td colSpan="7" className="py-4 text-center text-slate-500">لا توجد حركة</td></tr>
              ) : movements.map((mv) => (
                <tr key={mv.id} className="border-t border-white/10 text-slate-100">
                  <td className="py-2">{localDate(mv.created_at) || '—'}</td>
                  <td className="py-2">{mv.item_name}</td>
                  <td className="py-2">{movementLabel(mv.movement_type)}</td>
                  <td className="py-2">{mv.qty}</td>
                  <td className="py-2">{formatMoneyDisplay(mv.unit_cost)}</td>
                  <td className="py-2">{formatMoneyDisplay(mv.total_cost)}</td>
                  <td className="py-2">{mv.notes || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

export default OfficeWarehouse
