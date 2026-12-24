import { useState, useEffect } from 'react'
import { useAuth } from '../contexts/AuthContext'
import {
  DASHBOARD_PERMISSIONS,
  LEGAL_CONSULTATION_SECTIONS,
  PHARMACY_LICENSE_PARENT,
  PHARMACY_LICENSE_SECTIONS,
  expandLegacyPharmacyPermissions,
  permissionLabel,
  togglePharmacyLicensePermission,
} from '../config/dashboardPermissions'
import axios from 'axios'
import { branchUserLabelAr } from '../utils/branchLabels'
import { deleteEmployeeProfileFileAdmin, getEmployeeProfileAdmin, updateEmployeeProfileAdmin } from '../api/dataApi'
import { useFlashSuccess } from '../contexts/ToastContext'

const api = () => {
  const base = import.meta.env.VITE_API_URL || 'http://localhost:8000'
  const token = localStorage.getItem('access_token')
  return axios.create({
    baseURL: base,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  })
}

const PROFILE_FILE_FIELDS = [
  { key: 'profile_photo', label: 'صورة البروفايل', accept: 'image/*' },
  { key: 'id_card_image', label: 'صورة البطاقة الشخصية', accept: 'image/*,.pdf' },
  { key: 'graduation_certificate', label: 'شهادة التخرج', accept: 'image/*,.pdf' },
  { key: 'criminal_record', label: 'فيش وتشبيه', accept: 'image/*,.pdf' },
  { key: 'birth_certificate', label: 'شهادة الميلاد', accept: 'image/*,.pdf' },
  { key: 'cv_pdf', label: 'CV PDF', accept: 'application/pdf,.pdf' },
]

const EmployeeRegistration = () => {
  const { user, logout } = useAuth()
  const [employees, setEmployees] = useState([])
  const [loading, setLoading] = useState(false)
  const [fetching, setFetching] = useState(true)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  useFlashSuccess(success)
  const [formData, setFormData] = useState({
    username: '',
    password: '',
    password_confirm: '',
    branch: 'tagamoa',
    is_active: true,
    permissions: [],
  })
  const [editModal, setEditModal] = useState(null)
  const [passwordModal, setPasswordModal] = useState(null)
  const [profileModal, setProfileModal] = useState(null)
  const [deleteConfirm, setDeleteConfirm] = useState(null)
  const [managerModal, setManagerModal] = useState(false)
  const [managerForm, setManagerForm] = useState({
    old_password: '',
    new_username: '',
    new_password: '',
    password_confirm: '',
    branch: '',
    max_devices: '',
  })

  const [apiMode, setApiMode] = useState(!window.electronAPI)

  const normalizeBranchForApi = (branch) => {
    return branch ?? ''
  }

  useEffect(() => {
    const check = async () => {
      if (window.electronAPI) {
        try {
          const failed = await window.electronAPI.dbInitFailed()
          setApiMode(failed)
        } catch {
          setApiMode(true)
        }
      } else {
        setApiMode(true)
      }
    }
    check()
  }, [])

  useEffect(() => {
    fetchEmployees()
  }, [apiMode])

  const fetchEmployees = async () => {
    try {
      setFetching(true)
      if (window.electronAPI && !apiMode) {
        const result = await window.electronAPI.dbGetEmployees()
        setEmployees((result || []).map(e => ({ ...e, permissions: e.permissions || [] })))
      } else {
        const response = await api().get('/api/employees/')
        setEmployees(response.data.results || response.data || [])
      }
      setError('')
    } catch (err) {
      if (err.response?.status === 401) logout()
      setError('فشل في جلب قائمة الموظفين')
    } finally {
      setFetching(false)
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setSuccess('')
    setLoading(true)
    if (formData.password !== formData.password_confirm) {
      setError('كلمات المرور غير متطابقة')
      setLoading(false)
      return
    }
    try {
      const employeeData = {
        username: formData.username,
        password: formData.password,
        password_confirm: formData.password_confirm,
        role: 'Employee',
        branch: (window.electronAPI && !apiMode) ? formData.branch : normalizeBranchForApi(formData.branch),
        is_active: formData.is_active,
        permissions: expandLegacyPharmacyPermissions(formData.permissions),
      }
      if (window.electronAPI && !apiMode) {
        const id = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
          const r = Math.random() * 16 | 0
          return (c === 'x' ? r : (r & 3 | 8)).toString(16)
        })
        const result = await window.electronAPI.dbCreateEmployee({ ...employeeData, id })
        if (result.success) {
          setSuccess('تم إنشاء الموظف بنجاح')
          setFormData({ username: '', password: '', password_confirm: '', branch: 'tagamoa', is_active: true, permissions: [] })
          fetchEmployees()
        } else setError(result.error || 'فشل في إنشاء الموظف')
      } else {
        await api().post('/api/employees/create/', employeeData)
        setSuccess('تم إنشاء الموظف بنجاح')
        setFormData({ username: '', password: '', password_confirm: '', is_active: true, permissions: [] })
        fetchEmployees()
      }
    } catch (err) {
      if (err.response?.status === 401) logout()
      else setError(err.response?.data?.error || err.response?.data?.username?.[0] || 'فشل في إنشاء الموظف')
    } finally {
      setLoading(false)
    }
  }

  const handleUpdateEmployee = async (e) => {
    e.preventDefault()
    if (!editModal) return
    setError('')
    setSuccess('')
    setLoading(true)
    try {
      const payload = {
        username: editModal.username,
        branch: (window.electronAPI && !apiMode) ? editModal.branch : normalizeBranchForApi(editModal.branch),
        is_active: editModal.is_active,
        permissions: expandLegacyPharmacyPermissions(editModal.permissions || []),
      }
      if (editModal.password) {
        payload.password = editModal.password
        payload.password_confirm = editModal.password_confirm
      }
      if (apiMode || !window.electronAPI) {
        await api().patch(`/api/employees/${editModal.id}/`, payload)
      } else {
        if (payload.password) await window.electronAPI.dbUpdateEmployee(editModal.id, { username: payload.username, password: payload.password, branch: payload.branch, is_active: payload.is_active })
        else await window.electronAPI.dbUpdateEmployee(editModal.id, { username: payload.username, branch: payload.branch, is_active: payload.is_active })
      }
      setSuccess('تم تحديث الموظف بنجاح')
      setEditModal(null)
      fetchEmployees()
    } catch (err) {
      if (err.response?.status === 401) logout()
      else setError(err.response?.data?.error || 'فشل في التحديث')
    } finally {
      setLoading(false)
    }
  }

  const handleChangePassword = async (e) => {
    e.preventDefault()
    if (!passwordModal) return
    const np = passwordModal.new_password
    const pc = passwordModal.password_confirm
    if (!np || np.length < 6) { setError('كلمة المرور يجب أن تكون 6 أحرف على الأقل'); return }
    if (np !== pc) { setError('كلمات المرور غير متطابقة'); return }
    setError('')
    setLoading(true)
    try {
      if (apiMode || !window.electronAPI) {
        await api().post(`/api/employees/${passwordModal.id}/change-password/`, { new_password: np, password_confirm: pc })
      } else {
        await window.electronAPI.dbUpdateEmployee(passwordModal.id, { password: np })
      }
      setSuccess('تم تغيير كلمة المرور بنجاح')
      setPasswordModal(null)
      fetchEmployees()
    } catch (err) {
      if (err.response?.status === 401) logout()
      else setError(err.response?.data?.error || 'فشل في تغيير كلمة المرور')
    } finally {
      setLoading(false)
    }
  }

  const openProfileModal = async (emp) => {
    if (window.electronAPI && !apiMode) {
      setError('إدارة ملفات البروفايل متاحة عند الاتصال بالسيرفر فقط')
      return
    }
    setError('')
    setProfileModal({ employee: emp, profile: null, files: {}, loading: true })
    const profile = await getEmployeeProfileAdmin(emp.id)
    if (!profile) {
      setError('فشل تحميل ملفات الموظف')
      setProfileModal(null)
      return
    }
    setProfileModal({ employee: emp, profile, files: {}, loading: false })
  }

  const setProfileFile = (field, file) => {
    setProfileModal((m) => ({ ...m, files: { ...(m?.files || {}), [field]: file } }))
  }

  const handleAdminUploadProfileFile = async (field) => {
    const file = profileModal?.files?.[field]
    const employeeId = profileModal?.employee?.id
    if (!file || !employeeId) return
    setLoading(true)
    setError('')
    const res = await updateEmployeeProfileAdmin(employeeId, { [field]: file })
    if (res?.success === false) {
      setError(res.error || 'فشل رفع الملف')
    } else {
      const next = res.user || res
      setProfileModal((m) => ({ ...m, profile: next, files: { ...(m?.files || {}), [field]: null } }))
      setEmployees((prev) => prev.map((e) => (String(e.id) === String(employeeId) ? { ...e, ...next } : e)))
      setSuccess('تم حفظ الملف')
    }
    setLoading(false)
  }

  const handleAdminDeleteProfileFile = async (field) => {
    const employeeId = profileModal?.employee?.id
    if (!employeeId || !window.confirm('حذف هذا الملف من بروفايل الموظف؟')) return
    setLoading(true)
    setError('')
    const res = await deleteEmployeeProfileFileAdmin(employeeId, field)
    if (res?.success === false) {
      setError(res.error || 'فشل حذف الملف')
    } else {
      const next = res.user || res
      setProfileModal((m) => ({ ...m, profile: next }))
      setEmployees((prev) => prev.map((e) => (String(e.id) === String(employeeId) ? { ...e, ...next } : e)))
      setSuccess('تم حذف الملف')
    }
    setLoading(false)
  }

  const handleDeleteEmployee = async () => {
    if (!deleteConfirm) return
    setError('')
    setLoading(true)
    try {
      if (apiMode || !window.electronAPI) {
        await api().delete(`/api/employees/${deleteConfirm.id}/delete/`)
      } else {
        const r = await window.electronAPI.dbDeleteEmployee?.(deleteConfirm.id)
        if (r && !r.success) throw new Error(r.error)
      }
      setSuccess('تم حذف الموظف بنجاح')
      setDeleteConfirm(null)
      fetchEmployees()
    } catch (err) {
      if (err.response?.status === 401) logout()
      else setError(err.response?.data?.error || 'فشل في الحذف')
    } finally {
      setLoading(false)
    }
  }

  const handleManagerProfile = async (e) => {
    e.preventDefault()
    if (!managerForm.old_password) { setError('كلمة المرور الحالية مطلوبة'); return }
    if (managerForm.new_password && managerForm.new_password !== managerForm.password_confirm) {
      setError('كلمات المرور الجديدة غير متطابقة')
      return
    }
    setError('')
    setLoading(true)
    try {
      const { data } = await api().post('/api/manager/profile/', { ...managerForm, branch: normalizeBranchForApi(managerForm.branch) })
      setSuccess('تم تحديث بيانات المدير بنجاح')
      setManagerModal(false)
      setManagerForm({ old_password: '', new_username: '', new_password: '', password_confirm: '', branch: '', max_devices: '' })
      if (data?.user) {
        localStorage.setItem('user', JSON.stringify(data.user))
        window.location.reload()
      }
    } catch (err) {
      if (err.response?.status === 401) logout()
      else setError(err.response?.data?.error || 'فشل في التحديث')
    } finally {
      setLoading(false)
    }
  }

  const renderPermissionPicker = (permissions, onChange) => {
    const selected = expandLegacyPharmacyPermissions(permissions || [])
    return (
      <div className="space-y-2 max-h-64 overflow-y-auto p-3 rounded-xl bg-slate-800/30 border border-slate-600/30">
        <div className="flex flex-wrap gap-2">
          {DASHBOARD_PERMISSIONS.map((p) => (
            <label key={p.code} className="flex items-center gap-2 cursor-pointer px-3 py-2 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 border border-slate-600/30 hover:border-cyan-500/30 transition-all">
              <input
                type="checkbox"
                checked={p.code === PHARMACY_LICENSE_PARENT ? selected.includes(PHARMACY_LICENSE_PARENT) || PHARMACY_LICENSE_SECTIONS.some((section) => selected.includes(section.code)) : selected.includes(p.code)}
                onChange={() => {
                  if (p.code === PHARMACY_LICENSE_PARENT) onChange(togglePharmacyLicensePermission(selected, p.code))
                  else onChange(selected.includes(p.code) ? selected.filter((item) => item !== p.code) : [...selected, p.code])
                }}
                className="rounded border-slate-500 text-cyan-500 focus:ring-cyan-500"
              />
              <span className="text-sm text-slate-200">{p.name}</span>
            </label>
          ))}
        </div>
        {(selected.includes(PHARMACY_LICENSE_PARENT) || PHARMACY_LICENSE_SECTIONS.some((section) => selected.includes(section.code))) && (
          <div className="rounded-xl border border-cyan-500/20 bg-slate-900/40 p-3 space-y-2">
            <p className="text-xs text-cyan-200">أقسام صفحة التراخيص والاستشارات القانونية</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {PHARMACY_LICENSE_SECTIONS.map((section) => (
                <label key={section.code} className="flex items-center gap-2 cursor-pointer px-2 py-1.5 rounded-lg bg-slate-800/60">
                  <input
                    type="checkbox"
                    checked={selected.includes(section.code)}
                    onChange={() => onChange(togglePharmacyLicensePermission(selected, section.code))}
                    className="rounded border-slate-500 text-cyan-500"
                  />
                  <span className="text-xs text-slate-200">{section.name}</span>
                </label>
              ))}
            </div>
            {selected.includes('pharmacy-licenses.legal') && (
              <div className="pt-2 border-t border-white/10 space-y-2">
                <p className="text-xs text-slate-300">نماذج الاستشارات القانونية</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {LEGAL_CONSULTATION_SECTIONS.map((section) => (
                    <label key={section.code} className="flex items-center gap-2 cursor-pointer px-2 py-1.5 rounded-lg bg-slate-800/60">
                      <input
                        type="checkbox"
                        checked={selected.includes(section.code)}
                        onChange={() => onChange(togglePharmacyLicensePermission(selected, section.code))}
                        className="rounded border-slate-500 text-cyan-500"
                      />
                      <span className="text-xs text-slate-200">{section.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    )
  }

  if (!user || user.role !== 'Admin') {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-red-600">ليس لديك صلاحية للوصول إلى هذه الصفحة</div>
      </div>
    )
  }

  return (
    <div className="min-h-screen relative overflow-hidden">
      {/* Background */}
      <div className="absolute inset-0 bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900" style={{ backgroundSize: '400% 400%', animation: 'gradient-shift 20s ease infinite' }} />
      <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-cyan-500/15 rounded-full blur-3xl" />
      <div className="absolute bottom-0 left-0 w-[400px] h-[400px] bg-blue-600/10 rounded-full blur-3xl" />

      <div className="relative z-10 max-w-7xl mx-auto px-6 py-8">
        {/* Header */}
        <div className="mb-8 p-6 rounded-2xl border border-white/10" style={{ background: 'linear-gradient(135deg, rgba(15, 23, 42, 0.85) 0%, rgba(30, 41, 59, 0.6) 100%)', backdropFilter: 'blur(20px)', boxShadow: '0 8px 32px -8px rgba(0, 0, 0, 0.4), inset 0 1px 0 rgba(255,255,255,0.05)' }}>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <h1 className="text-2xl font-bold text-white">تسجيل الموظفين</h1>
            <button
              onClick={async () => {
                setManagerForm(f => ({ ...f, branch: user?.branch || '' }))
                setManagerModal(true)
                try {
                  const r = await api().get('/api/manager/settings/')
                  setManagerForm(f => ({ ...f, max_devices: String(r.data?.max_devices ?? '') }))
                } catch (_) {}
              }}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-500/20 border border-amber-500/30 text-amber-300 hover:bg-amber-500/30 transition-all"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" /></svg>
              تغيير بيانات المدير
            </button>
          </div>
        </div>

        {error && <div className="mb-6 p-4 rounded-xl bg-red-500/20 border border-red-400/30 text-red-200 flex items-center gap-3"><svg className="w-5 h-5 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd" /></svg>{error}</div>}
        {null}

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-8">
          {/* Form Card */}
          <div className="p-6 rounded-2xl border border-white/10 transition-all hover:border-cyan-500/20" style={{ background: 'linear-gradient(135deg, rgba(30, 41, 59, 0.6) 0%, rgba(15, 23, 42, 0.8) 100%)', backdropFilter: 'blur(12px)', boxShadow: '0 4px 24px rgba(0,0,0,0.2), inset 0 1px 0 rgba(255,255,255,0.04)' }}>
            <h2 className="text-lg font-bold text-white mb-6 flex items-center gap-2"><span className="w-1 h-6 rounded-full bg-gradient-to-b from-cyan-500 to-blue-600" />تسجيل موظف جديد</h2>
            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-2">اسم المستخدم</label>
                <input name="username" type="text" value={formData.username} onChange={e => setFormData(p => ({ ...p, username: e.target.value }))} required placeholder="أدخل اسم المستخدم" className="w-full px-4 py-3 bg-slate-800/50 border border-slate-600/50 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/30" />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-2">الفرع</label>
                <select value={formData.branch} onChange={e => setFormData(p => ({ ...p, branch: e.target.value }))} required className="w-full px-4 py-3 bg-slate-800/50 border border-slate-600/50 rounded-xl text-white focus:outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/30">
                  <option value="tagamoa">فرع التجمع</option>
                  <option value="giza">فرع الجيزة</option>
                  <option value="syndicate_giza">نقابة الجيزة</option>
                  <option value="both">الفرعين (الجيزة + التجمع)</option>
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-2">كلمة المرور</label>
                  <input name="password" type="password" value={formData.password} onChange={e => setFormData(p => ({ ...p, password: e.target.value }))} required className="w-full px-4 py-3 bg-slate-800/50 border border-slate-600/50 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/30" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-2">تأكيد كلمة المرور</label>
                  <input name="password_confirm" type="password" value={formData.password_confirm} onChange={e => setFormData(p => ({ ...p, password_confirm: e.target.value }))} required className="w-full px-4 py-3 bg-slate-800/50 border border-slate-600/50 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/30" />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-2">الصلاحيات</label>
                {renderPermissionPicker(formData.permissions, (perms) => setFormData((x) => ({ ...x, permissions: perms })))}
              </div>
              <label className="flex items-center gap-3 cursor-pointer">
                <input type="checkbox" checked={formData.is_active} onChange={e => setFormData(p => ({ ...p, is_active: e.target.checked }))} className="rounded border-slate-500 text-cyan-500 focus:ring-cyan-500" />
                <span className="text-slate-300">حساب نشط</span>
              </label>
              <button type="submit" disabled={loading} className="w-full py-3.5 px-6 rounded-xl font-bold text-white disabled:opacity-50 disabled:cursor-not-allowed transition-all hover:scale-[1.02] active:scale-[0.98]" style={{ background: 'linear-gradient(135deg, #06b6d4 0%, #3b82f6 100%)', boxShadow: '0 4px 14px rgba(6, 182, 212, 0.4)' }}>
                {loading ? <span className="flex items-center justify-center gap-2"><svg className="animate-spin h-5 w-5" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>جاري الإنشاء...</span> : 'إنشاء موظف'}
              </button>
            </form>
          </div>

          {/* Employees List */}
          <div className="p-6 rounded-2xl border border-white/10" style={{ background: 'linear-gradient(135deg, rgba(30, 41, 59, 0.6) 0%, rgba(15, 23, 42, 0.8) 100%)', backdropFilter: 'blur(12px)', boxShadow: '0 4px 24px rgba(0,0,0,0.2), inset 0 1px 0 rgba(255,255,255,0.04)' }}>
            <h2 className="text-lg font-bold text-white mb-6 flex items-center gap-2"><span className="w-1 h-6 rounded-full bg-gradient-to-b from-cyan-500 to-blue-600" />قائمة الموظفين</h2>
            {fetching ? <div className="text-center py-12 text-slate-400"><svg className="animate-spin h-10 w-10 mx-auto mb-3 text-cyan-500" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>جاري التحميل...</div> : employees.length === 0 ? <div className="text-center py-12 text-slate-500"><svg className="w-16 h-16 mx-auto mb-4 text-slate-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" /></svg>لا يوجد موظفين</div> : (
              <div className="space-y-4 max-h-[500px] overflow-y-auto pr-2">
                {employees.map(emp => (
                  <div key={emp.id} className="p-4 rounded-xl border border-white/5 hover:border-cyan-500/20 bg-slate-800/30 transition-all group">
                    <div className="flex justify-between items-start gap-4">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-3">
                          {emp.profile_photo_url ? (
                            <img src={emp.profile_photo_url} alt={emp.username} className="w-10 h-10 rounded-xl object-cover border border-cyan-500/30" />
                          ) : (
                            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-500/30 to-blue-600/30 flex items-center justify-center text-cyan-300 font-bold">{emp.username.charAt(0)}</div>
                          )}
                          <div>
                            <h3 className="font-semibold text-white">{emp.username}</h3>
                            <p className="text-sm text-slate-400">{emp.role === 'Admin' ? 'مدير' : 'موظف'} {emp.branch ? `• ${branchUserLabelAr(emp.branch)}` : ''}</p>
                          </div>
                        </div>
                        {Array.isArray(emp.permissions) && emp.permissions.length > 0 && (
                          <p className="text-xs text-slate-500 mt-2 truncate">الصلاحيات: {emp.permissions.slice(0, 3).map(permissionLabel).join('، ')}{emp.permissions.length > 3 ? '...' : ''}</p>
                        )}
                      </div>
                      <span className={`px-3 py-1.5 rounded-lg text-xs font-medium ${(emp.is_active === 1 || emp.is_active === true) ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'bg-red-500/20 text-red-300 border border-red-500/30'}`}>
                        {(emp.is_active === 1 || emp.is_active === true) ? 'نشط' : 'غير نشط'}
                      </span>
                    </div>
                    {emp.role === 'Employee' && (
                      <div className="mt-4 flex flex-wrap gap-2">
                        <button onClick={() => setEditModal({ ...emp, permissions: emp.permissions || [] })} className="flex-1 py-2 px-3 rounded-lg bg-blue-500/20 text-blue-300 border border-blue-500/30 hover:bg-blue-500/30 text-sm font-medium transition-all">تعديل</button>
                        <button onClick={() => setPasswordModal({ id: emp.id, username: emp.username })} className="flex-1 py-2 px-3 rounded-lg bg-amber-500/20 text-amber-300 border border-amber-500/30 hover:bg-amber-500/30 text-sm font-medium transition-all">كلمة المرور</button>
                        <button onClick={() => openProfileModal(emp)} className="flex-1 py-2 px-3 rounded-lg bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 hover:bg-cyan-500/30 text-sm font-medium transition-all">الملفات</button>
                        <button onClick={() => setDeleteConfirm(emp)} className="flex-1 py-2 px-3 rounded-lg bg-red-500/20 text-red-300 border border-red-500/30 hover:bg-red-500/30 text-sm font-medium transition-all">حذف</button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Edit Modal */}
      {editModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 border border-white/10" style={{ background: 'linear-gradient(135deg, rgba(30, 41, 59, 0.95) 0%, rgba(15, 23, 42, 0.98) 100%)', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)' }}>
            <h3 className="text-lg font-bold text-white mb-4">تعديل الموظف</h3>
            <form onSubmit={handleUpdateEmployee} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1">اسم المستخدم</label>
                <input type="text" value={editModal.username} onChange={e => setEditModal(p => ({ ...p, username: e.target.value }))} required className="w-full px-4 py-2.5 bg-slate-800/50 border border-slate-600/50 rounded-xl text-white focus:outline-none focus:border-cyan-500" />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1">الفرع</label>
                <select value={editModal.branch || ''} onChange={e => setEditModal(p => ({ ...p, branch: e.target.value || null }))} className="w-full px-4 py-2.5 bg-slate-800/50 border border-slate-600/50 rounded-xl text-white focus:outline-none focus:border-cyan-500">
                  <option value="">-- اختر الفرع --</option>
                  <option value="tagamoa">فرع التجمع</option>
                  <option value="giza">فرع الجيزة</option>
                  <option value="syndicate_giza">نقابة الجيزة</option>
                  <option value="both">الفرعين (الجيزة + التجمع)</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1">كلمة المرور الجديدة (اختياري)</label>
                <input type="password" value={editModal.password || ''} onChange={e => setEditModal(p => ({ ...p, password: e.target.value }))} placeholder="اتركه فارغاً للإبقاء على الحالي" className="w-full px-4 py-2.5 bg-slate-800/50 border border-slate-600/50 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500" />
              </div>
              {editModal.password && (
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-1">تأكيد كلمة المرور</label>
                  <input type="password" value={editModal.password_confirm || ''} onChange={e => setEditModal(p => ({ ...p, password_confirm: e.target.value }))} className="w-full px-4 py-2.5 bg-slate-800/50 border border-slate-600/50 rounded-xl text-white focus:outline-none focus:border-cyan-500" />
                </div>
              )}
              {(apiMode || !window.electronAPI) && (
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-1">الصلاحيات</label>
                  {renderPermissionPicker(editModal.permissions || [], (perms) => setEditModal((x) => ({ ...x, permissions: perms })))}
                </div>
              )}
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={editModal.is_active} onChange={e => setEditModal(p => ({ ...p, is_active: e.target.checked }))} className="rounded text-cyan-500" />
                <span className="text-sm text-slate-300">حساب نشط</span>
              </label>
              <div className="flex gap-3 pt-2">
                <button type="submit" disabled={loading} className="flex-1 py-2.5 rounded-xl font-medium text-white bg-gradient-to-r from-cyan-500 to-blue-600 hover:opacity-90 disabled:opacity-50">حفظ</button>
                <button type="button" onClick={() => setEditModal(null)} className="flex-1 py-2.5 rounded-xl font-medium text-slate-300 bg-slate-700/50 hover:bg-slate-600/50">إلغاء</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Password Modal */}
      {passwordModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="rounded-2xl max-w-md w-full p-6 border border-white/10" style={{ background: 'linear-gradient(135deg, rgba(30, 41, 59, 0.95) 0%, rgba(15, 23, 42, 0.98) 100%)', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)' }}>
            <h3 className="text-lg font-bold text-white mb-4">تغيير كلمة مرور {passwordModal.username}</h3>
            <form onSubmit={handleChangePassword} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1">كلمة المرور الجديدة</label>
                <input type="password" value={passwordModal.new_password || ''} onChange={e => setPasswordModal(p => ({ ...p, new_password: e.target.value }))} required minLength={6} className="w-full px-4 py-2.5 bg-slate-800/50 border border-slate-600/50 rounded-xl text-white focus:outline-none focus:border-cyan-500" />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1">تأكيد كلمة المرور</label>
                <input type="password" value={passwordModal.password_confirm || ''} onChange={e => setPasswordModal(p => ({ ...p, password_confirm: e.target.value }))} required className="w-full px-4 py-2.5 bg-slate-800/50 border border-slate-600/50 rounded-xl text-white focus:outline-none focus:border-cyan-500" />
              </div>
              <div className="flex gap-3 pt-2">
                <button type="submit" disabled={loading} className="flex-1 py-2.5 rounded-xl font-medium text-white bg-amber-500 hover:bg-amber-600 disabled:opacity-50">تغيير</button>
                <button type="button" onClick={() => setPasswordModal(null)} className="flex-1 py-2.5 rounded-xl font-medium text-slate-300 bg-slate-700/50 hover:bg-slate-600/50">إلغاء</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Profile Files Modal */}
      {profileModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="rounded-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto p-6 border border-white/10" style={{ background: 'linear-gradient(135deg, rgba(30, 41, 59, 0.98) 0%, rgba(15, 23, 42, 0.98) 100%)', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)' }}>
            <div className="flex items-start justify-between gap-4 mb-5">
              <div>
                <h3 className="text-lg font-bold text-white">ملفات الموظف: {profileModal.employee?.username}</h3>
                <p className="text-sm text-slate-400">الأدمن يمكنه استبدال أو حذف أي ملف.</p>
              </div>
              <button type="button" onClick={() => setProfileModal(null)} className="px-3 py-1.5 rounded-lg bg-slate-700/70 text-slate-200 hover:bg-slate-600/70">إغلاق</button>
            </div>

            {profileModal.loading ? (
              <div className="text-center py-12 text-slate-400">جاري التحميل...</div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {PROFILE_FILE_FIELDS.map((field) => {
                  const isPhoto = field.key === 'profile_photo'
                  const doc = isPhoto
                    ? { uploaded: Boolean(profileModal.profile?.profile_photo_url), url: profileModal.profile?.profile_photo_url }
                    : (profileModal.profile?.documents?.[field.key] || {})
                  return (
                    <div key={field.key} className="rounded-xl border border-white/10 bg-slate-800/50 p-4">
                      <div className="flex items-center justify-between gap-3 mb-3">
                        <h4 className="font-semibold text-white">{field.label}</h4>
                        {doc.uploaded || doc.url ? <span className="text-xs text-emerald-300">مرفوع</span> : <span className="text-xs text-slate-500">غير مرفوع</span>}
                      </div>
                      {doc.url ? (
                        <a href={doc.url} target="_blank" rel="noreferrer" className="mb-3 inline-block text-sm text-cyan-300 hover:text-cyan-200">عرض الملف</a>
                      ) : null}
                      <input
                        type="file"
                        accept={field.accept}
                        onChange={(e) => setProfileFile(field.key, e.target.files?.[0] || null)}
                        className="mb-3 w-full text-sm text-slate-300 file:ml-3 file:rounded-lg file:border-0 file:bg-slate-700 file:px-3 file:py-2 file:text-white"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={!profileModal.files?.[field.key] || loading}
                          onClick={() => handleAdminUploadProfileFile(field.key)}
                          className="flex-1 rounded-lg bg-cyan-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                        >
                          {doc.uploaded || doc.url ? 'استبدال' : 'رفع'}
                        </button>
                        {(doc.uploaded || doc.url) && (
                          <button
                            type="button"
                            disabled={loading}
                            onClick={() => handleAdminDeleteProfileFile(field.key)}
                            className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                          >
                            حذف
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Delete Confirm */}
      {deleteConfirm && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="rounded-2xl max-w-md w-full p-6 border border-red-500/20" style={{ background: 'linear-gradient(135deg, rgba(30, 41, 59, 0.95) 0%, rgba(15, 23, 42, 0.98) 100%)', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)' }}>
            <h3 className="text-lg font-bold text-red-400 mb-4">تأكيد الحذف</h3>
            <p className="mb-6 text-slate-300">هل أنت متأكد من حذف الموظف {deleteConfirm.username}؟</p>
            <div className="flex gap-3">
              <button onClick={handleDeleteEmployee} disabled={loading} className="flex-1 py-2.5 rounded-xl font-medium text-white bg-red-600 hover:bg-red-500 disabled:opacity-50">حذف</button>
              <button onClick={() => setDeleteConfirm(null)} className="flex-1 py-2.5 rounded-xl font-medium text-slate-300 bg-slate-700/50 hover:bg-slate-600/50">إلغاء</button>
            </div>
          </div>
        </div>
      )}

      {/* Manager Profile Modal */}
      {managerModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4 overflow-y-auto">
          <div className="rounded-2xl max-w-md w-full p-5 max-h-[90vh] overflow-y-auto border border-white/10 my-4" style={{ background: 'linear-gradient(135deg, rgba(30, 41, 59, 0.95) 0%, rgba(15, 23, 42, 0.98) 100%)', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)' }}>
            <h3 className="text-lg font-bold text-white mb-2">تغيير بيانات المدير</h3>
            <p className="text-sm text-slate-400 mb-4">أدخل كلمة المرور الحالية للتأكيد</p>
            <form onSubmit={handleManagerProfile} className="space-y-3">
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1">كلمة المرور الحالية *</label>
                <input type="password" value={managerForm.old_password} onChange={e => setManagerForm(p => ({ ...p, old_password: e.target.value }))} required className="w-full px-4 py-2.5 bg-slate-800/50 border border-slate-600/50 rounded-xl text-white focus:outline-none focus:border-cyan-500" />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1">اسم المستخدم الجديد (اختياري)</label>
                <input type="text" value={managerForm.new_username} onChange={e => setManagerForm(p => ({ ...p, new_username: e.target.value }))} placeholder={user?.username} className="w-full px-4 py-2.5 bg-slate-800/50 border border-slate-600/50 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500" />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1">الفرع</label>
                <select value={managerForm.branch || ''} onChange={e => setManagerForm(p => ({ ...p, branch: e.target.value || '' }))} className="w-full px-4 py-2.5 bg-slate-800/50 border border-slate-600/50 rounded-xl text-white focus:outline-none focus:border-cyan-500">
                  <option value="">بدون فرع</option>
                  <option value="tagamoa">فرع التجمع</option>
                  <option value="giza">فرع الجيزة</option>
                  <option value="syndicate_giza">نقابة الجيزة</option>
                  <option value="both">الفرعين (الجيزة + التجمع)</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1">الحد الأقصى للأجهزة</label>
                <input type="number" min="0" value={managerForm.max_devices} onChange={e => setManagerForm(p => ({ ...p, max_devices: e.target.value }))} placeholder="0 = غير محدود" className="w-full px-4 py-2.5 bg-slate-800/50 border border-slate-600/50 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500" />
                <p className="text-xs text-slate-500 mt-0.5">0 = غير محدود</p>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1">كلمة المرور الجديدة (اختياري)</label>
                <input type="password" value={managerForm.new_password} onChange={e => setManagerForm(p => ({ ...p, new_password: e.target.value }))} className="w-full px-4 py-2.5 bg-slate-800/50 border border-slate-600/50 rounded-xl text-white focus:outline-none focus:border-cyan-500" />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1">تأكيد كلمة المرور الجديدة</label>
                <input type="password" value={managerForm.password_confirm} onChange={e => setManagerForm(p => ({ ...p, password_confirm: e.target.value }))} className="w-full px-4 py-2.5 bg-slate-800/50 border border-slate-600/50 rounded-xl text-white focus:outline-none focus:border-cyan-500" />
              </div>
              <div className="flex gap-3 pt-1">
                <button type="submit" disabled={loading} className="flex-1 py-2.5 rounded-xl font-medium text-white bg-amber-500 hover:bg-amber-600 disabled:opacity-50">حفظ</button>
                <button type="button" onClick={() => { setManagerModal(false); setManagerForm({ old_password: '', new_username: '', new_password: '', password_confirm: '', branch: '', max_devices: '' }) }} className="flex-1 py-2.5 rounded-xl font-medium text-slate-300 bg-slate-700/50 hover:bg-slate-600/50">إلغاء</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}

export default EmployeeRegistration

