import DetailedReportsPanel from '../components/reports/DetailedReportsPanel'

const Reports = () => (
  <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950/90 pb-16">
    <div className="max-w-[1600px] mx-auto px-4 md:px-6 pt-6">
      <div className="mb-4">
        <h1 className="text-2xl md:text-3xl font-bold text-white tracking-tight">لوحة التقارير</h1>
        <p className="text-slate-400 text-sm mt-1">
          تقارير تفصيلية رسمية — أرباح، خزنة، إيرادات، مصروفات، خدمات، مخزن، تراخيص، طلبات، عروض، موظفين
        </p>
      </div>
      <DetailedReportsPanel />
    </div>
  </div>
)

export default Reports
