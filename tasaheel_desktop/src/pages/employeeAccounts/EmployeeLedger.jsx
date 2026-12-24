import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  createEmployeeAccountProfile,
  createEmployeeCompensation,
  createEmployeeHoliday,
  deleteEmployeeAccountProfile,
  deleteEmployeeCompensation,
  deleteEmployeeHoliday,
  getEmployeeAccountProfiles,
  getEmployeeCompensations,
  getEmployeeHolidays,
  updateEmployeeAccountProfile,
  updateEmployeeCompensation,
  updateEmployeeHoliday,
} from '../../api/dataApi'
import BranchFilter from '../../components/BranchFilter'
import { formatMoneyDisplay } from '../../utils/numberFormat'
import { useFlashSuccess } from '../../contexts/ToastContext'

const EmployeeLedger = () => {
  const navigate = useNavigate()
  const [activeTab, setActiveTab] = useState('profiles')
  const [branchFilter, setBranchFilter] = useState(null)
  const [search, setSearch] = useState('')
  const [sortOrder, setSortOrder] = useState('newest_first') // newest_first | oldest_first
  const [status, setStatus] = useState('')
  useFlashSuccess(String(status).trim().startsWith('تم') ? status : '')
  const [profiles, setProfiles] = useState([])
  const [compensations, setCompensations] = useState([])
  const [holidays, setHolidays] = useState([])
  const [selectedProfileId, setSelectedProfileId] = useState(null)
  const [selectedCompId, setSelectedCompId] = useState(null)
  const [selectedHolidayId, setSelectedHolidayId] = useState(null)
  const [profileForm, setProfileForm] = useState({ employee_id: '', employee_name: '', hourly_rate: '', monthly_hours: '', grace_minutes: '', overtime_normal_multiplier: '', overtime_holiday_multiplier: '', work_start_hour: '', work_hours_per_day: '', is_active: true })
  const [compForm, setCompForm] = useState({ employee_profile_id: '', employee_id: '', employee_name: '', comp_date: '', comp_type: 'bonus', amount: '0', notes: '' })
  const [holidayForm, setHolidayForm] = useState({ holiday_date: '', name: '', is_weekly_off: false, weekday: '' })
  const autoSaveTimeoutRef = useRef(null)
  const profileHydratingRef = useRef(false)

  const loadAll = async () => {
    const [p, c, h] = await Promise.all([getEmployeeAccountProfiles('', branchFilter), getEmployeeCompensations('', branchFilter), getEmployeeHolidays()])
    setProfiles(Array.isArray(p) ? p : [])
    setCompensations(Array.isArray(c) ? c : [])
    setHolidays(Array.isArray(h) ? h : [])
  }

  useEffect(() => {
    loadAll()
  }, [branchFilter])

  const profileRecords = useMemo(() => {
    const q = search.trim().toLowerCase()
    let list = !q ? profiles : profiles.filter((r) => (r.employee_name || '').toLowerCase().includes(q) || (r.employee_id || '').toLowerCase().includes(q))
    const dateKey = (r) => (r.updated_at || r.created_at || r.id || '').toString()
    list = [...list].sort((a, b) => dateKey(b).localeCompare(dateKey(a)))
    return sortOrder === 'oldest_first' ? list.reverse() : list
  }, [profiles, search, sortOrder])

  const compensationRecords = useMemo(() => {
    const q = search.trim().toLowerCase()
    let list = !q ? compensations : compensations.filter((r) => (r.employee_name || '').toLowerCase().includes(q) || (r.employee_id || '').toLowerCase().includes(q) || (r.comp_type || '').toLowerCase().includes(q))
    const dateKey = (r) => (r.comp_date || r.updated_at || r.created_at || '').toString()
    list = [...list].sort((a, b) => dateKey(b).localeCompare(dateKey(a)))
    return sortOrder === 'oldest_first' ? list.reverse() : list
  }, [compensations, search, sortOrder])

  const holidayRecords = useMemo(() => {
    const q = search.trim().toLowerCase()
    let list = !q ? holidays : holidays.filter((r) => (r.name || '').toLowerCase().includes(q) || (r.holiday_date || '').toLowerCase().includes(q))
    const dateKey = (r) => (r.holiday_date || r.updated_at || r.created_at || '').toString()
    list = [...list].sort((a, b) => dateKey(b).localeCompare(dateKey(a)))
    return sortOrder === 'oldest_first' ? list.reverse() : list
  }, [holidays, search, sortOrder])

  const saveProfile = async (e) => {
    e.preventDefault()
    setStatus('')
    const employeeId = String(profileForm.employee_id || '').trim()
    const employeeName = String(profileForm.employee_name || '').trim()
    if (!employeeId && !employeeName) return setStatus('أدخل رقم الموظف أو اسم الموظف')
    const payload = { ...profileForm, hourly_rate: Number(profileForm.hourly_rate || 0), monthly_hours: Number(profileForm.monthly_hours || 176), grace_minutes: Number(profileForm.grace_minutes || 15), overtime_normal_multiplier: Number(profileForm.overtime_normal_multiplier || 1.25), overtime_holiday_multiplier: Number(profileForm.overtime_holiday_multiplier || 1.5), work_hours_per_day: Number(profileForm.work_hours_per_day || 8) }
    const res = selectedProfileId ? await updateEmployeeAccountProfile(selectedProfileId, payload) : await createEmployeeAccountProfile(payload)
    if (!res?.success) return setStatus(res?.error || 'فشل حفظ ملف الموظف')
    setStatus(selectedProfileId ? 'تم تعديل ملف الموظف' : 'تم حفظ ملف الموظف')
    await loadAll()
  }

  const autoSaveProfile = async () => {
    if (!selectedProfileId) return
    const employeeId = String(profileForm.employee_id || '').trim()
    const employeeName = String(profileForm.employee_name || '').trim()
    if (!employeeId && !employeeName) return
    const payload = {
      ...profileForm,
      hourly_rate: Number(profileForm.hourly_rate || 0),
      monthly_hours: Number(profileForm.monthly_hours || 176),
      grace_minutes: Number(profileForm.grace_minutes || 15),
      overtime_normal_multiplier: Number(profileForm.overtime_normal_multiplier || 1.25),
      overtime_holiday_multiplier: Number(profileForm.overtime_holiday_multiplier || 1.5),
      work_hours_per_day: Number(profileForm.work_hours_per_day || 8),
    }
    const res = await updateEmployeeAccountProfile(selectedProfileId, payload)
    if (!res?.success) return setStatus(res?.error || 'فشل الحفظ التلقائي')
    setStatus('تم الحفظ تلقائيًا')
  }

  const removeProfile = async () => {
    if (!selectedProfileId) return
    if (!window.confirm('تأكيد حذف ملف الموظف؟ سيتم حذف السجلات المرتبطة به.')) return
    setStatus('')
    const res = await deleteEmployeeAccountProfile(selectedProfileId)
    if (!res?.success) return setStatus(res?.error || 'فشل حذف ملف الموظف')
    setSelectedProfileId(null)
    setProfileForm({ employee_id: '', employee_name: '', hourly_rate: '', monthly_hours: '', grace_minutes: '', overtime_normal_multiplier: '', overtime_holiday_multiplier: '', work_start_hour: '', work_hours_per_day: '', is_active: true })
    setStatus('تم حذف ملف الموظف')
    await loadAll()
  }

  useEffect(() => {
    if (!selectedProfileId || profileHydratingRef.current) return
    if (autoSaveTimeoutRef.current) clearTimeout(autoSaveTimeoutRef.current)
    autoSaveTimeoutRef.current = setTimeout(() => {
      autoSaveProfile()
    }, 700)
    return () => {
      if (autoSaveTimeoutRef.current) clearTimeout(autoSaveTimeoutRef.current)
    }
  }, [profileForm, selectedProfileId])

  const saveCompensation = async (e) => {
    e.preventDefault()
    setStatus('')
    const payload = { ...compForm, amount: Number(compForm.amount || 0) }
    const res = selectedCompId ? await updateEmployeeCompensation(selectedCompId, payload) : await createEmployeeCompensation(payload)
    if (!res?.success) return setStatus(res?.error || 'فشل حفظ الحركة')
    setStatus(selectedCompId ? 'تم تعديل الحركة' : 'تم حفظ الحركة')
    await loadAll()
  }

  const removeCompensation = async () => {
    if (!selectedCompId) return
    if (!window.confirm('تأكيد حذف الحركة؟')) return
    setStatus('')
    const res = await deleteEmployeeCompensation(selectedCompId)
    if (!res?.success) return setStatus(res?.error || 'فشل حذف الحركة')
    setSelectedCompId(null)
    setCompForm({ employee_profile_id: '', employee_id: '', employee_name: '', comp_date: '', comp_type: 'bonus', amount: '0', notes: '' })
    setStatus('تم حذف الحركة')
    await loadAll()
  }

  const saveHoliday = async (e) => {
    e.preventDefault()
    setStatus('')
    const payload = { ...holidayForm, weekday: holidayForm.weekday === '' ? null : Number(holidayForm.weekday), is_weekly_off: !!holidayForm.is_weekly_off }
    const res = selectedHolidayId ? await updateEmployeeHoliday(selectedHolidayId, payload) : await createEmployeeHoliday(payload)
    if (!res?.success) return setStatus(res?.error || 'فشل حفظ الإجازة')
    setStatus(selectedHolidayId ? 'تم تعديل الإجازة' : 'تم حفظ الإجازة')
    await loadAll()
  }

  const removeHoliday = async () => {
    if (!selectedHolidayId) return
    if (!window.confirm('تأكيد حذف الإجازة؟')) return
    setStatus('')
    const res = await deleteEmployeeHoliday(selectedHolidayId)
    if (!res?.success) return setStatus(res?.error || 'فشل حذف الإجازة')
    setSelectedHolidayId(null)
    setHolidayForm({ holiday_date: '', name: '', is_weekly_off: false, weekday: '' })
    setStatus('تم حذف الإجازة')
    await loadAll()
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900">
      <div className="bg-blue-900/80 border-b border-white/10 py-4 px-6">
        <div className="max-w-7xl mx-auto flex items-center gap-4">
          <button type="button" data-app-route="/employee-accounts" onClick={() => navigate('/employee-accounts')} className="p-2 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 text-white">← رجوع</button>
          <h1 className="text-xl font-bold text-white">ملف الموظف المالي</h1>
        </div>
      </div>
      <div className="max-w-7xl mx-auto p-6">
        <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-4 mb-4">
          <div className="flex flex-wrap gap-2 mb-3 items-center">
            <BranchFilter value={branchFilter} onChange={setBranchFilter} className="shrink-0" />
            <button onClick={() => setActiveTab('profiles')} className={`px-4 py-2 rounded-lg ${activeTab === 'profiles' ? 'bg-cyan-600 text-white' : 'bg-slate-700 text-slate-300'}`}>ملفات الموظفين</button>
            <button onClick={() => setActiveTab('compensations')} className={`px-4 py-2 rounded-lg ${activeTab === 'compensations' ? 'bg-cyan-600 text-white' : 'bg-slate-700 text-slate-300'}`}>إضافات/خصومات/سلف</button>
            <button onClick={() => setActiveTab('holidays')} className={`px-4 py-2 rounded-lg ${activeTab === 'holidays' ? 'bg-cyan-600 text-white' : 'bg-slate-700 text-slate-300'}`}>الإجازات الرسمية</button>
          </div>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث..." className="w-full px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white" />
          <div className="mt-2">
            <select value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm">
              <option value="newest_first">من الأحدث للأقدم</option>
              <option value="oldest_first">من الأقدم للأحدث</option>
            </select>
          </div>
        </div>

        {activeTab === 'profiles' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-4 space-y-2 max-h-[65vh] overflow-y-auto">
              {profileRecords.map((r) => (
                <button key={r.id} onClick={() => { profileHydratingRef.current = true; setSelectedProfileId(r.id); setProfileForm({ employee_id: r.employee_id || '', employee_name: r.employee_name || '', hourly_rate: String(r.hourly_rate || 0), monthly_hours: String(r.monthly_hours || 176), grace_minutes: String(r.grace_minutes || 15), overtime_normal_multiplier: String(r.overtime_normal_multiplier || 1.25), overtime_holiday_multiplier: String(r.overtime_holiday_multiplier || 1.5), work_start_hour: r.work_start_hour || '09:00', work_hours_per_day: String(r.work_hours_per_day || 8), is_active: !!r.is_active }); setTimeout(() => { profileHydratingRef.current = false }, 0) }} className={`w-full text-right p-3 rounded-lg border ${selectedProfileId === r.id ? 'border-cyan-400 bg-cyan-500/10' : 'border-slate-700 bg-slate-700/20 hover:bg-slate-700/40'}`}>
                  <div className="text-white font-semibold">{r.employee_name || 'بدون اسم'}</div>
                  <div className="text-slate-400 text-sm">{r.employee_id || '-'} | أجر الساعة: {r.hourly_rate || 0}</div>
                </button>
              ))}
            </div>
            <div className="lg:col-span-2 rounded-2xl bg-slate-800/50 border border-white/10 p-6">
              <form onSubmit={saveProfile} className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input value={profileForm.employee_id} onChange={(e) => setProfileForm((p) => ({ ...p, employee_id: e.target.value }))} placeholder="رقم الموظف" className="px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white" />
                <input value={profileForm.employee_name} onChange={(e) => setProfileForm((p) => ({ ...p, employee_name: e.target.value }))} placeholder="اسم الموظف" className="px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white" />
                <input type="number" step="1" value={profileForm.hourly_rate} onChange={(e) => setProfileForm((p) => ({ ...p, hourly_rate: e.target.value }))} placeholder="أجر الساعة" className="px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white" />
                <input type="number" value={profileForm.monthly_hours} onChange={(e) => setProfileForm((p) => ({ ...p, monthly_hours: e.target.value }))} placeholder="ساعات الشهر القياسية" className="px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white" />
                <input type="number" value={profileForm.grace_minutes} onChange={(e) => setProfileForm((p) => ({ ...p, grace_minutes: e.target.value }))} placeholder="دقائق السماح" className="px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white" />
                <input type="number" step="0.01" value={profileForm.overtime_normal_multiplier} onChange={(e) => setProfileForm((p) => ({ ...p, overtime_normal_multiplier: e.target.value }))} placeholder="معامل أوفر تايم عادي" className="px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white" />
                <input type="number" step="0.01" value={profileForm.overtime_holiday_multiplier} onChange={(e) => setProfileForm((p) => ({ ...p, overtime_holiday_multiplier: e.target.value }))} placeholder="معامل أوفر تايم إجازة" className="px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white" />
                <div>
                  <label className="block text-xs text-slate-400 mb-1">ساعة بداية الدوام</label>
                  <input type="time" value={profileForm.work_start_hour} onChange={(e) => setProfileForm((p) => ({ ...p, work_start_hour: e.target.value }))} className="w-full px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white" />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">ساعات العمل في اليوم</label>
                  <input type="number" step="0.5" min="1" max="24" value={profileForm.work_hours_per_day} onChange={(e) => setProfileForm((p) => ({ ...p, work_hours_per_day: e.target.value }))} className="w-full px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white" />
                </div>
                <label className="flex items-center gap-2 text-slate-300"><input type="checkbox" checked={profileForm.is_active} onChange={(e) => setProfileForm((p) => ({ ...p, is_active: e.target.checked }))} /> نشط</label>
                <div className="md:col-span-2 flex gap-2">
                  <button className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white">{selectedProfileId ? 'تعديل' : 'حفظ'}</button>
                  <button type="button" onClick={() => { setSelectedProfileId(null); setProfileForm({ employee_id: '', employee_name: '', hourly_rate: '', monthly_hours: '', grace_minutes: '', overtime_normal_multiplier: '', overtime_holiday_multiplier: '', work_start_hour: '', work_hours_per_day: '', is_active: true }); profileHydratingRef.current = false }} className="px-5 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-white">جديد</button>
                  {selectedProfileId && <button type="button" onClick={removeProfile} className="px-5 py-2 rounded-lg bg-red-700 hover:bg-red-600 text-white">حذف</button>}
                </div>
              </form>
            </div>
          </div>
        )}

        {activeTab === 'compensations' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-4 space-y-2 max-h-[65vh] overflow-y-auto">
              {compensationRecords.map((r) => (
                <button key={r.id} onClick={() => { setSelectedCompId(r.id); setCompForm({ employee_profile_id: r.employee_profile_id || '', employee_id: r.employee_id || '', employee_name: r.employee_name || '', comp_date: r.comp_date || '', comp_type: r.comp_type || 'bonus', amount: String(r.amount || 0), notes: r.notes || '' }) }} className={`w-full text-right p-3 rounded-lg border ${selectedCompId === r.id ? 'border-cyan-400 bg-cyan-500/10' : 'border-slate-700 bg-slate-700/20 hover:bg-slate-700/40'}`}>
                  <div className="text-white font-semibold">{r.employee_name || 'بدون اسم'} - {r.comp_type}</div>
                  <div className="text-slate-400 text-sm">{r.comp_date || '-'} | {formatMoneyDisplay(r.amount || 0)}</div>
                </button>
              ))}
            </div>
            <div className="lg:col-span-2 rounded-2xl bg-slate-800/50 border border-white/10 p-6">
              <form onSubmit={saveCompensation} className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <select value={compForm.employee_profile_id} onChange={(e) => { const v = e.target.value; const p = profiles.find((x) => x.id === v); setCompForm((prev) => ({ ...prev, employee_profile_id: v, employee_id: p?.employee_id || prev.employee_id, employee_name: p?.employee_name || prev.employee_name })) }} className="px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white">
                  <option value="">اختيار ملف موظف</option>
                  {profiles.map((p) => <option key={p.id} value={p.id}>{p.employee_name}</option>)}
                </select>
                <input value={compForm.employee_id} onChange={(e) => setCompForm((p) => ({ ...p, employee_id: e.target.value }))} placeholder="رقم الموظف" className="px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white" />
                <input value={compForm.employee_name} onChange={(e) => setCompForm((p) => ({ ...p, employee_name: e.target.value }))} placeholder="اسم الموظف" className="px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white" />
                <input type="date" value={compForm.comp_date} onChange={(e) => setCompForm((p) => ({ ...p, comp_date: e.target.value }))} className="px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white" />
                <select value={compForm.comp_type} onChange={(e) => setCompForm((p) => ({ ...p, comp_type: e.target.value }))} className="px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white">
                  <option value="bonus">مكافأة</option>
                  <option value="addition">إضافة</option>
                  <option value="deduction">خصم</option>
                  <option value="advance">سلفة</option>
                </select>
                <input type="number" step="1" value={compForm.amount} onChange={(e) => setCompForm((p) => ({ ...p, amount: e.target.value }))} placeholder="المبلغ" className="px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white" />
                <textarea value={compForm.notes} onChange={(e) => setCompForm((p) => ({ ...p, notes: e.target.value }))} rows={3} placeholder="ملاحظات" className="md:col-span-2 px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white" />
                <div className="md:col-span-2 flex gap-2">
                  <button className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white">{selectedCompId ? 'تعديل' : 'حفظ'}</button>
                  <button type="button" onClick={() => { setSelectedCompId(null); setCompForm({ employee_profile_id: '', employee_id: '', employee_name: '', comp_date: '', comp_type: 'bonus', amount: '0', notes: '' }) }} className="px-5 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-white">جديد</button>
                  {selectedCompId && <button type="button" onClick={removeCompensation} className="px-5 py-2 rounded-lg bg-red-700 hover:bg-red-600 text-white">حذف</button>}
                </div>
              </form>
            </div>
          </div>
        )}

        {activeTab === 'holidays' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-4 space-y-2 max-h-[65vh] overflow-y-auto">
              {holidayRecords.map((r) => (
                <button key={r.id} onClick={() => { setSelectedHolidayId(r.id); setHolidayForm({ holiday_date: r.holiday_date || '', name: r.name || '', is_weekly_off: !!r.is_weekly_off, weekday: r.weekday === null || r.weekday === undefined ? '' : String(r.weekday) }) }} className={`w-full text-right p-3 rounded-lg border ${selectedHolidayId === r.id ? 'border-cyan-400 bg-cyan-500/10' : 'border-slate-700 bg-slate-700/20 hover:bg-slate-700/40'}`}>
                  <div className="text-white font-semibold">{r.name || 'بدون اسم'}</div>
                  <div className="text-slate-400 text-sm">{r.is_weekly_off ? `راحة أسبوعية (${r.weekday})` : (r.holiday_date || '-')}</div>
                </button>
              ))}
            </div>
            <div className="lg:col-span-2 rounded-2xl bg-slate-800/50 border border-white/10 p-6">
              <form onSubmit={saveHoliday} className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input type="date" value={holidayForm.holiday_date} onChange={(e) => setHolidayForm((p) => ({ ...p, holiday_date: e.target.value }))} className="px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white" />
                <input value={holidayForm.name} onChange={(e) => setHolidayForm((p) => ({ ...p, name: e.target.value }))} placeholder="اسم الإجازة" className="px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white" />
                <label className="flex items-center gap-2 text-slate-300"><input type="checkbox" checked={holidayForm.is_weekly_off} onChange={(e) => setHolidayForm((p) => ({ ...p, is_weekly_off: e.target.checked }))} /> راحة أسبوعية</label>
                <select value={holidayForm.weekday} onChange={(e) => setHolidayForm((p) => ({ ...p, weekday: e.target.value }))} className="px-3 py-2 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white">
                  <option value="">اليوم الأسبوعي (اختياري)</option>
                  <option value="0">الإثنين</option>
                  <option value="1">الثلاثاء</option>
                  <option value="2">الأربعاء</option>
                  <option value="3">الخميس</option>
                  <option value="4">الجمعة</option>
                  <option value="5">السبت</option>
                  <option value="6">الأحد</option>
                </select>
                <div className="md:col-span-2 flex gap-2">
                  <button className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white">{selectedHolidayId ? 'تعديل' : 'حفظ'}</button>
                  <button type="button" onClick={() => { setSelectedHolidayId(null); setHolidayForm({ holiday_date: '', name: '', is_weekly_off: false, weekday: '' }) }} className="px-5 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-white">جديد</button>
                  {selectedHolidayId && <button type="button" onClick={removeHoliday} className="px-5 py-2 rounded-lg bg-red-700 hover:bg-red-600 text-white">حذف</button>}
                </div>
              </form>
            </div>
          </div>
        )}
        {status && !String(status).trim().startsWith('تم') && <div className="mt-4 text-sm text-cyan-300">{status}</div>}
      </div>
    </div>
  )
}

export default EmployeeLedger
