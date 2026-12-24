import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { formatMoneyDisplay } from '../../utils/numberFormat'
import { useFlashSuccess } from '../../contexts/ToastContext'
import {
  computeEmployeePayroll,
  finalizeEmployeePayrollCycle,
  getEmployeePayrollCycleLines,
  getEmployeePayrollCycles,
  reopenEmployeePayrollCycle,
} from '../../api/dataApi'
import { todayLocal } from '../../utils/localDate'

const PayrollRun = () => {
  const navigate = useNavigate()
  const [cycleMonth, setCycleMonth] = useState(todayLocal().slice(0, 7))
  const [periodStart, setPeriodStart] = useState('')
  const [periodEnd, setPeriodEnd] = useState('')
  const [cycles, setCycles] = useState([])
  const [selectedCycleId, setSelectedCycleId] = useState(null)
  const [lines, setLines] = useState([])
  const [status, setStatus] = useState('')
  useFlashSuccess(String(status).trim().startsWith('تم') ? status : '')

  const loadCycles = async () => {
    const c = await getEmployeePayrollCycles()
    setCycles(Array.isArray(c) ? c : [])
  }

  useEffect(() => {
    loadCycles()
  }, [])

  const selectedCycle = useMemo(() => cycles.find((c) => c.id === selectedCycleId) || null, [cycles, selectedCycleId])
  const totalNet = useMemo(() => lines.reduce((sum, l) => sum + Number(l.net_salary || 0), 0), [lines])

  const runCompute = async () => {
    setStatus('')
    const res = await computeEmployeePayroll({ cycle_month: cycleMonth, period_start: periodStart || undefined, period_end: periodEnd || undefined })
    if (!res?.success) return setStatus(res?.error || 'فشل حساب الرواتب')
    setStatus('تم احتساب الدورة بنجاح')
    setSelectedCycleId(res.cycle?.id || null)
    setLines(Array.isArray(res.lines) ? res.lines : [])
    await loadCycles()
  }

  const openCycle = async (cycle) => {
    setSelectedCycleId(cycle.id)
    const l = await getEmployeePayrollCycleLines(cycle.id)
    setLines(Array.isArray(l) ? l : [])
  }

  const onFinalize = async () => {
    if (!selectedCycleId) return
    const res = await finalizeEmployeePayrollCycle(selectedCycleId)
    if (!res?.success) return setStatus(res?.error || 'فشل تثبيت الدورة')
    setStatus('تم تثبيت الدورة')
    await loadCycles()
  }

  const onReopen = async () => {
    if (!selectedCycleId) return
    const res = await reopenEmployeePayrollCycle(selectedCycleId)
    if (!res?.success) return setStatus(res?.error || 'فشل إعادة فتح الدورة')
    setStatus('تمت إعادة فتح الدورة')
    await loadCycles()
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900">
      <div className="bg-blue-900/80 border-b border-white/10 py-4 px-6">
        <div className="max-w-7xl mx-auto flex items-center gap-4">
          <button type="button" data-app-route="/employee-accounts" onClick={() => navigate('/employee-accounts')} className="p-2 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 text-white">← رجوع</button>
          <h1 className="text-xl font-bold text-white">تشغيل الرواتب</h1>
        </div>
      </div>
      <div className="max-w-7xl mx-auto p-6">
        <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-4 mb-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <input type="month" value={cycleMonth} onChange={(e) => setCycleMonth(e.target.value)} className="px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white" />
            <input type="date" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} className="px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white" />
            <input type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} className="px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white" />
            <button onClick={runCompute} className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white">حساب الدورة</button>
          </div>
          {status && !String(status).trim().startsWith('تم') && <div className="text-sm text-cyan-300 mt-2">{status}</div>}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-4 space-y-2 max-h-[65vh] overflow-y-auto">
            {cycles.map((c) => (
              <button key={c.id} onClick={() => openCycle(c)} className={`w-full text-right p-3 rounded-lg border ${selectedCycleId === c.id ? 'border-cyan-400 bg-cyan-500/10' : 'border-slate-700 bg-slate-700/20 hover:bg-slate-700/40'}`}>
                <div className="text-white font-semibold">{c.cycle_month || '-'}</div>
                <div className="text-slate-400 text-sm">{c.period_start || '-'} → {c.period_end || '-'}</div>
                <div className={`text-xs mt-1 ${c.is_finalized ? 'text-emerald-400' : 'text-amber-400'}`}>{c.is_finalized ? 'مثبتة' : 'غير مثبتة'}</div>
              </button>
            ))}
          </div>
          <div className="lg:col-span-2 rounded-2xl bg-slate-800/50 border border-white/10 p-4">
            <div className="flex gap-2 mb-3">
              <button onClick={onFinalize} disabled={!selectedCycle || selectedCycle.is_finalized} className="px-4 py-2 rounded-lg bg-emerald-600 disabled:bg-slate-700 disabled:text-slate-400 text-white">تثبيت الدورة</button>
              <button onClick={onReopen} disabled={!selectedCycle || !selectedCycle.is_finalized} className="px-4 py-2 rounded-lg bg-amber-600 disabled:bg-slate-700 disabled:text-slate-400 text-white">إعادة فتح</button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-slate-300 border-b border-slate-700">
                    <th className="text-right py-2">الموظف</th>
                    <th className="text-right py-2">الأساسي</th>
                    <th className="text-right py-2">الأوفر تايم</th>
                    <th className="text-right py-2">الخصومات</th>
                    <th className="text-right py-2">الصافي</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line) => {
                    const overtime = Number(line.overtime_normal || 0) + Number(line.overtime_holiday || 0)
                    const cuts = Number(line.late_deduction || 0) + Number(line.absence_deduction || 0) + Number(line.manual_deductions || 0) + Number(line.advances || 0)
                    return (
                      <tr key={line.id} className="border-b border-slate-800 text-slate-200">
                        <td className="py-2">{line.employee_name || '-'}</td>
                        <td className="py-2">{formatMoneyDisplay(Number(line.base_salary || 0))}</td>
                        <td className="py-2">{formatMoneyDisplay(overtime)}</td>
                        <td className="py-2">{formatMoneyDisplay(cuts)}</td>
                        <td className="py-2 text-cyan-300 font-semibold">{formatMoneyDisplay(Number(line.net_salary || 0))}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-3 text-slate-200 font-semibold">إجمالي صافي الدورة: <span className="text-cyan-300">{formatMoneyDisplay(totalNet)}</span></div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default PayrollRun
