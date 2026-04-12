import LogoImg from '../components/LogoImg'
import { triggerPrint } from '../utils/print'
import MonthlyTargetProgress from '../components/MonthlyTargetProgress'

export default function EfficiencyImprovement() {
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
      <div className="print-hide bg-blue-900/80 border-b border-white/10 py-5 px-6">
        <div className="max-w-7xl mx-auto flex items-center gap-4">
          <LogoImg className="h-16 w-auto object-contain shrink-0" alt="تساهيل" />
          <div>
            <h1 className="text-2xl font-bold text-white">رفع كفاءة</h1>
            <p className="text-slate-400 text-sm">قريبًا</p>
          </div>
        </div>
      </div>
      <div className="max-w-7xl mx-auto px-6 py-6">
        <MonthlyTargetProgress sectionKey="efficiency" />
        <div className="print-hide mb-4 flex justify-end">
          <button
            type="button"
            onClick={handlePrintCurrentView}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium"
          >
            طباعة A4
          </button>
        </div>
      </div>
      <div className="print-main max-w-7xl mx-auto px-6 py-20 flex flex-col items-center justify-center">
        <div className="text-6xl font-black text-cyan-500/30 mb-4">قريبًا</div>
        <p className="text-slate-400 text-lg">هذه الخدمة قيد التطوير</p>
        <p className="text-slate-500 text-sm mt-2">Coming Soon</p>
      </div>
    </div>
  )
}
