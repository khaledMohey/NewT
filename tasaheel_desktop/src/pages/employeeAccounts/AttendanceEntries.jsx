import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { createEmployeeAttendanceLog, getEmployeeAccountProfiles, getEmployeeAttendanceLogs, updateEmployeeAttendanceLog } from '../../api/dataApi'
import BranchFilter from '../../components/BranchFilter'
import { useFlashSuccess } from '../../contexts/ToastContext'

const AttendanceEntries = () => {
  const navigate = useNavigate()
  const [profiles, setProfiles] = useState([])
  const [records, setRecords] = useState([])
  const [branchFilter, setBranchFilter] = useState(null)
  const [search, setSearch] = useState('')
  const [sortOrder, setSortOrder] = useState('newest_first') // newest_first | oldest_first
  const [selectedId, setSelectedId] = useState(null)
  const [status, setStatus] = useState('')
  useFlashSuccess(String(status).trim().startsWith('تم') ? status : '')
  const [formData, setFormData] = useState({
    employee_profile_id: '',
    employee_id: '',
    employee_name: '',
    work_date: '',
    check_in_time: '',
    check_out_time: '',
    notes: '',
  })

  const loadAll = async () => {
    const [p, r] = await Promise.all([
      getEmployeeAccountProfiles('', branchFilter),
      getEmployeeAttendanceLogs(search, branchFilter),
    ])
    setProfiles(Array.isArray(p) ? p : [])
    setRecords(Array.isArray(r) ? r : [])
  }

  useEffect(() => {
    loadAll()
  }, [branchFilter])

  const filteredRecords = useMemo(() => {
    const dateKey = (r) => (r.work_date || r.updated_at || r.created_at || '').toString()
    const sorted = [...records].sort((a, b) => dateKey(b).localeCompare(dateKey(a)))
    return sortOrder === 'oldest_first' ? sorted.reverse() : sorted
  }, [records, sortOrder])

  const resetForm = () => {
    setSelectedId(null)
    setFormData({
      employee_profile_id: '',
      employee_id: '',
      employee_name: '',
      work_date: '',
      check_in_time: '',
      check_out_time: '',
      notes: '',
    })
  }

  const onSelectProfile = (profileId) => {
    const profile = profiles.find((p) => p.id === profileId)
    setFormData((prev) => ({
      ...prev,
      employee_profile_id: profileId,
      employee_id: profile?.employee_id || prev.employee_id,
      employee_name: profile?.employee_name || prev.employee_name,
    }))
  }

  const onPickRecord = (rec) => {
    setSelectedId(rec.id)
    setFormData({
      employee_profile_id: rec.employee_profile_id || '',
      employee_id: rec.employee_id || '',
      employee_name: rec.employee_name || '',
      work_date: rec.work_date || '',
      check_in_time: rec.check_in_time || '',
      check_out_time: rec.check_out_time || '',
      notes: rec.notes || '',
    })
  }

  const getNowTimeValue = () => {
    const now = new Date()
    const hh = String(now.getHours()).padStart(2, '0')
    const mm = String(now.getMinutes()).padStart(2, '0')
    return `${hh}:${mm}`
  }

  const getTodayDateValue = () => {
    const now = new Date()
    const yyyy = now.getFullYear()
    const mm = String(now.getMonth() + 1).padStart(2, '0')
    const dd = String(now.getDate()).padStart(2, '0')
    return `${yyyy}-${mm}-${dd}`
  }

  const setCurrentTime = (fieldKey) => {
    const nowTime = getNowTimeValue()
    setFormData((prev) => ({
      ...prev,
      [fieldKey]: nowTime,
      // لو التاريخ فاضي، نحطه تلقائيًا بتاريخ اليوم لتسهيل الحفظ.
      work_date: prev.work_date || getTodayDateValue(),
    }))
  }

  const quickCheckoutNow = async (rec) => {
    const nowTime = getNowTimeValue()
    const res = await updateEmployeeAttendanceLog(rec.id, {
      check_out_time: nowTime,
    })
    if (!res?.success) {
      setStatus(res?.error || 'فشل تسجيل الانصراف')
      return
    }
    setStatus('تم تسجيل الانصراف الحالي بنجاح')
    await loadAll()
  }

  const handleSearch = async (e) => {
    e.preventDefault()
    const r = await getEmployeeAttendanceLogs(search, branchFilter)
    setRecords(Array.isArray(r) ? r : [])
  }

  const handleSave = async (e) => {
    e.preventDefault()
    setStatus('')
    if (!formData.employee_name || !formData.work_date) {
      setStatus('يرجى إدخال اسم الموظف وتاريخ اليوم')
      return
    }
    const payload = { ...formData }
    const res = selectedId
      ? await updateEmployeeAttendanceLog(selectedId, payload)
      : await createEmployeeAttendanceLog(payload)
    if (!res?.success) {
      setStatus(res?.error || 'فشل الحفظ')
      return
    }
    setStatus(selectedId ? 'تم التعديل بنجاح' : 'تم الحفظ بنجاح')
    await loadAll()
    if (!selectedId) resetForm()
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900">
      <div className="bg-blue-900/80 border-b border-white/10 py-4 px-6">
        <div className="max-w-7xl mx-auto flex items-center gap-4">
          <button type="button" data-app-route="/employee-accounts" onClick={() => navigate('/employee-accounts')} className="p-2 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 text-white">← رجوع</button>
          <h1 className="text-xl font-bold text-white">إدخالات الحضور</h1>
        </div>
      </div>
      <div className="max-w-7xl mx-auto p-6">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-4">
            <div className="mb-3"><BranchFilter value={branchFilter} onChange={setBranchFilter} /></div>
            <form onSubmit={handleSearch} className="mb-4">
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث بالاسم/الرقم/التاريخ" className="w-full px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white mb-2" />
              <button className="w-full px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white">بحث</button>
            </form>
            <div className="mb-2">
              <select value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm">
                <option value="newest_first">من الأحدث للأقدم</option>
                <option value="oldest_first">من الأقدم للأحدث</option>
              </select>
            </div>
            <div className="space-y-2 max-h-[65vh] overflow-y-auto">
              {filteredRecords.map((r) => (
                <button key={r.id} onClick={() => onPickRecord(r)} className={`w-full text-right p-3 rounded-lg border ${selectedId === r.id ? 'border-cyan-400 bg-cyan-500/10' : 'border-slate-700 bg-slate-700/20 hover:bg-slate-700/40'}`}>
                  <div className="text-white font-semibold">{r.employee_name || 'بدون اسم'}</div>
                  <div className="text-slate-400 text-sm">{r.work_date || '-'} | {r.check_in_time || '--:--'} - {r.check_out_time || '--:--'}</div>
                  {r.check_in_time && !r.check_out_time && (
                    <div className="mt-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          quickCheckoutNow(r)
                        }}
                        className="px-3 py-1 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-xs"
                      >
                        انصراف الآن
                      </button>
                    </div>
                  )}
                </button>
              ))}
            </div>
          </div>
          <div className="lg:col-span-2 rounded-2xl bg-slate-800/50 border border-white/10 p-6">
            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <select value={formData.employee_profile_id} onChange={(e) => onSelectProfile(e.target.value)} className="px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white">
                  <option value="">اختيار ملف موظف</option>
                  {profiles.map((p) => <option key={p.id} value={p.id}>{p.employee_name} ({p.employee_id || '-'})</option>)}
                </select>
                <input value={formData.employee_id} onChange={(e) => setFormData((prev) => ({ ...prev, employee_id: e.target.value }))} placeholder="رقم الموظف" className="px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white" />
                <input value={formData.employee_name} onChange={(e) => setFormData((prev) => ({ ...prev, employee_name: e.target.value }))} placeholder="اسم الموظف" className="px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white" />
                <input type="date" value={formData.work_date} onChange={(e) => setFormData((prev) => ({ ...prev, work_date: e.target.value }))} className="px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white" />
                <div className="flex gap-2">
                  <input type="time" value={formData.check_in_time} onChange={(e) => setFormData((prev) => ({ ...prev, check_in_time: e.target.value }))} className="flex-1 px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white" />
                  <button type="button" onClick={() => setCurrentTime('check_in_time')} className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white whitespace-nowrap">تسجيل حضور</button>
                </div>
                <div className="flex gap-2">
                  <input type="time" value={formData.check_out_time} onChange={(e) => setFormData((prev) => ({ ...prev, check_out_time: e.target.value }))} className="flex-1 px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white" />
                  <button type="button" onClick={() => setCurrentTime('check_out_time')} className="px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white whitespace-nowrap">تسجيل انصراف</button>
                </div>
              </div>
              <textarea value={formData.notes} onChange={(e) => setFormData((prev) => ({ ...prev, notes: e.target.value }))} rows={3} placeholder="ملاحظات" className="w-full px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white" />
              {status && !String(status).trim().startsWith('تم') && <div className="text-sm text-cyan-300">{status}</div>}
              <div className="flex gap-2">
                <button type="submit" className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white">{selectedId ? 'تعديل' : 'حفظ'}</button>
                <button type="button" onClick={resetForm} className="px-5 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-white">جديد</button>
              </div>
            </form>
          </div>
        </div>
      </div>
    </div>
  )
}

export default AttendanceEntries
