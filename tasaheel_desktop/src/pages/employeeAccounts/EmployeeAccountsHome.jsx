import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import LogoImg from '../../components/LogoImg'

const MODULES = [
  { id: 'punch', title: 'رفع ملف البصمة', sub: 'رفع Excel البصمة لحساب الساعات والتأخير والراتب', path: '/employee-accounts/punch-upload' },
  { id: 'attendance', title: 'إدخالات الحضور', sub: 'تسجيل حضور وانصراف يدوي', path: '/employee-accounts/attendance' },
  { id: 'payroll', title: 'تشغيل الرواتب', sub: 'حساب الرواتب الشهرية وتثبيتها', path: '/employee-accounts/payroll' },
  { id: 'ledger', title: 'ملف الموظف المالي', sub: 'بيانات الأجر والسلف والإضافات والخصومات', path: '/employee-accounts/ledger' },
]

const EmployeeAccountsHome = () => {
  const navigate = useNavigate()
  const [searchQuery, setSearchQuery] = useState('')

  const modules = useMemo(() => {
    const q = (searchQuery || '').trim().toLowerCase()
    if (!q) return MODULES
    return MODULES.filter((m) => m.title.toLowerCase().includes(q) || m.sub.toLowerCase().includes(q))
  }, [searchQuery])

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900">
      <div className="bg-blue-900/80 border-b border-white/10 py-4 px-6">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-4">
            <button type="button" data-app-route="/dashboard" onClick={() => navigate('/dashboard')} className="p-2 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 text-white">← رجوع</button>
            <LogoImg className="h-16 w-auto object-contain" alt="تساهيل" />
            <div>
              <h1 className="text-2xl font-bold text-white">حسابات الموظفين</h1>
              <p className="text-slate-400 text-sm">نظام حضور ورواتب يدوي</p>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto p-6">
        <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-4 mb-6">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث..."
            className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
          />
        </div>
        <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-6">
          <h2 className="text-lg font-bold text-slate-300 mb-4">اختيار العملية</h2>
          <div className="grid gap-3">
            {modules.map((m) => (
              <button key={m.id} type="button" data-app-route={m.path} onClick={() => navigate(m.path)} className="tasaheel-card w-full text-right p-4 rounded-xl bg-slate-700/30 hover:bg-slate-700/50 border border-transparent hover:border-cyan-500/30 transition-all">
                <span className="block font-bold text-white">{m.title}</span>
                <span className="block text-slate-400 text-sm mt-1">{m.sub}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

export default EmployeeAccountsHome
