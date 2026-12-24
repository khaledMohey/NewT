import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { uploadPunchTimeFile } from '../../api/dataApi'
import { formatMoneyDisplay } from '../../utils/numberFormat'

const PunchTimeUpload = () => {
  const navigate = useNavigate()
  const [file, setFile] = useState(null)
  const [password, setPassword] = useState('Tasaheal@1992')
  const [saveAttendance, setSaveAttendance] = useState(true)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)

  const handleUpload = async (e) => {
    e.preventDefault()
    setError('')
    setResult(null)
    if (!file) {
      setError('اختر ملف Excel أولاً')
      return
    }
    setLoading(true)
    try {
      const res = await uploadPunchTimeFile(file, password, saveAttendance)
      if (res?.success) {
        setResult(res)
      } else {
        setError(res?.error || 'فشل في معالجة الملف')
      }
    } catch (err) {
      setError(err?.message || 'حدث خطأ')
    } finally {
      setLoading(false)
    }
  }

  const results = result?.results || []
  const totalNet = results.reduce((s, r) => s + (r.net_salary || 0), 0)
  const unmatchedCount = results.filter((r) => !r.profile_matched).length

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900">
      <div className="bg-blue-900/80 border-b border-white/10 py-4 px-6">
        <div className="max-w-7xl mx-auto flex items-center gap-4">
          <button type="button" data-app-route="/employee-accounts" onClick={() => navigate('/employee-accounts')} className="p-2 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 text-white">← رجوع</button>
          <div>
            <h1 className="text-xl font-bold text-white">رفع ملف البصمة</h1>
            <p className="text-slate-400 text-sm">رفع Excel البصمة — يحسب الساعات والتأخير والخصم والراتب. يستخدم الإجازات والمكافآت والخصومات والسلف من ملف الموظف المالي</p>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto p-6 space-y-6">
        <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-6">
          <form onSubmit={handleUpload} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-400 mb-1">ملف Excel (Punch Time)</label>
              <input
                type="file"
                accept=".xlsx,.xls"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:bg-cyan-600 file:text-white file:cursor-pointer"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-400 mb-1">كلمة مرور الملف</label>
              <input
                type="text"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Tasaheal@1992"
                className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
              />
            </div>
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="saveAttendance"
                checked={saveAttendance}
                onChange={(e) => setSaveAttendance(e.target.checked)}
                className="rounded border-slate-500 text-cyan-600 focus:ring-cyan-500"
              />
              <label htmlFor="saveAttendance" className="text-sm text-slate-400">حفظ سجلات الحضور في النظام (للاستخدام في تشغيل الرواتب)</label>
            </div>
            {error && <div className="p-3 rounded-xl bg-red-500/20 border border-red-500/50 text-red-200 text-sm">{error}</div>}
            <button
              type="submit"
              disabled={loading}
              className="px-6 py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-medium disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? 'جاري المعالجة...' : 'رفع وحساب'}
            </button>
          </form>
        </div>

        {result && (
          <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-6 overflow-x-auto">
            <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
              <h2 className="text-lg font-bold text-white">
                النتائج — الفترة من {result.period_start} إلى {result.period_end}
              </h2>
              <div className="flex gap-4 items-center">
                {saveAttendance && result.saved_attendance_count > 0 && (
                  <span className="text-emerald-400 text-sm">تم حفظ {result.saved_attendance_count} سجل حضور</span>
                )}
                {unmatchedCount > 0 && (
                  <span className="text-amber-400 text-sm">⚠ {unmatchedCount} موظف غير مرتبط بملف مالي — أضفهم في ملف الموظف المالي برقم الموظف من البصمة وأجر الساعة حتى تُحتسب الإضافات والخصومات والسلف</span>
                )}
                <span className="text-cyan-400 font-bold">إجمالي صافي: {formatMoneyDisplay(totalNet)} ج.م</span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-right">
                <thead>
                  <tr className="border-b border-slate-600/50">
                    <th className="py-3 px-2 text-slate-400 font-medium">الاسم</th>
                    <th className="py-3 px-2 text-slate-400 font-medium">الفرع</th>
                    <th className="py-3 px-2 text-slate-400 font-medium">ساعات</th>
                    <th className="py-3 px-2 text-slate-400 font-medium">تأخير (د)</th>
                    <th className="py-3 px-2 text-slate-400 font-medium">غياب</th>
                    <th className="py-3 px-2 text-slate-400 font-medium">خصم تأخير</th>
                    <th className="py-3 px-2 text-slate-400 font-medium">خصم غياب</th>
                    <th className="py-3 px-2 text-slate-400 font-medium">إضافات/مكافآت</th>
                    <th className="py-3 px-2 text-slate-400 font-medium">خصومات</th>
                    <th className="py-3 px-2 text-slate-400 font-medium">سلف</th>
                    <th className="py-3 px-2 text-slate-400 font-medium">صافي الراتب</th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((r, i) => (
                    <tr
                      key={i}
                      className={`border-b border-slate-700/50 ${!r.profile_matched ? 'bg-amber-500/5' : ''}`}
                    >
                      <td className="py-2 px-2 text-white">{r.employee_name}</td>
                      <td className="py-2 px-2 text-slate-400">{r.branch}</td>
                      <td className="py-2 px-2 text-slate-300">{r.worked_hours}</td>
                      <td className="py-2 px-2 text-slate-300">{r.late_minutes}</td>
                      <td className="py-2 px-2 text-slate-300">{r.absent_days}</td>
                      <td className="py-2 px-2 text-red-400/80">{formatMoneyDisplay((r.late_deduction || 0))}</td>
                      <td className="py-2 px-2 text-red-400/80">{formatMoneyDisplay((r.absence_deduction || 0))}</td>
                      <td className="py-2 px-2 text-emerald-400/80">{formatMoneyDisplay((r.bonuses || 0))}</td>
                      <td className="py-2 px-2 text-red-400/80">{formatMoneyDisplay((r.deductions || 0))}</td>
                      <td className="py-2 px-2 text-red-400/80">{formatMoneyDisplay((r.advances || 0))}</td>
                      <td className="py-2 px-2 font-semibold text-cyan-300">{formatMoneyDisplay((r.net_salary || 0))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default PunchTimeUpload
