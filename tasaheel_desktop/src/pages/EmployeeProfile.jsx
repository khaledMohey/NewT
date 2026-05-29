import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { deleteMyProfileFile, getMyProfile, updateMyProfile } from '../api/dataApi'

const DOCUMENT_FIELDS = [
  { key: 'id_card_image', label: 'صورة البطاقة الشخصية', accept: 'image/*,.pdf' },
  { key: 'graduation_certificate', label: 'شهادة التخرج', accept: 'image/*,.pdf' },
  { key: 'criminal_record', label: 'فيش وتشبيه', accept: 'image/*,.pdf' },
  { key: 'birth_certificate', label: 'شهادة الميلاد', accept: 'image/*,.pdf' },
  { key: 'cv_pdf', label: 'CV PDF', accept: 'application/pdf,.pdf' },
]

const fallbackAvatar = (name) => (
  <div className="w-24 h-24 rounded-3xl bg-gradient-to-br from-cyan-500 to-blue-700 flex items-center justify-center text-4xl font-bold text-white border border-white/20">
    {(name || 'U').slice(0, 1).toUpperCase()}
  </div>
)

export default function EmployeeProfile() {
  const { user, updateCachedUser } = useAuth()
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [passwordForm, setPasswordForm] = useState({ old_password: '', new_password: '', password_confirm: '' })
  const [profilePhoto, setProfilePhoto] = useState(null)
  const [files, setFiles] = useState({})

  const documents = useMemo(() => profile?.documents || {}, [profile])
  const isAdmin = profile?.role === 'Admin' || user?.role === 'Admin'

  const load = async () => {
    setLoading(true)
    const data = await getMyProfile()
    setProfile(data || user || null)
    setLoading(false)
  }

  useEffect(() => {
    load()
  }, [])

  const saveProfilePhoto = async () => {
    if (!profilePhoto) return
    setSaving(true)
    setError('')
    setMessage('')
    const res = await updateMyProfile({ profile_photo: profilePhoto })
    if (res?.success === false) {
      setError(res.error || 'فشل رفع الصورة')
    } else {
      const nextUser = res.user || res
      setProfile(nextUser)
      updateCachedUser?.(nextUser)
      setProfilePhoto(null)
      setMessage('تم تحديث صورة البروفايل')
    }
    setSaving(false)
  }

  const savePassword = async (e) => {
    e.preventDefault()
    setError('')
    setMessage('')
    if (!passwordForm.old_password || !passwordForm.new_password) {
      setError('أدخل كلمة المرور الحالية والجديدة')
      return
    }
    if (passwordForm.new_password !== passwordForm.password_confirm) {
      setError('كلمات المرور الجديدة غير متطابقة')
      return
    }
    setSaving(true)
    const res = await updateMyProfile(passwordForm)
    if (res?.success === false) {
      setError(res.error || 'فشل تغيير كلمة المرور')
    } else {
      setPasswordForm({ old_password: '', new_password: '', password_confirm: '' })
      setMessage('تم تغيير كلمة المرور بنجاح')
    }
    setSaving(false)
  }

  const saveDocument = async (field) => {
    const file = files[field]
    if (!file) return
    setSaving(true)
    setError('')
    setMessage('')
    const res = await updateMyProfile({ [field]: file })
    if (res?.success === false) {
      setError(res.error || 'فشل رفع الملف')
    } else {
      const nextUser = res.user || res
      setProfile(nextUser)
      updateCachedUser?.(nextUser)
      setFiles((prev) => ({ ...prev, [field]: null }))
      setMessage('تم رفع الملف بنجاح')
    }
    setSaving(false)
  }

  const deleteProfileFile = async (field) => {
    if (!isAdmin || !window.confirm('حذف هذا الملف من البروفايل؟')) return
    setSaving(true)
    setError('')
    setMessage('')
    const res = await deleteMyProfileFile(field)
    if (res?.success === false) {
      setError(res.error || 'فشل حذف الملف')
    } else {
      const nextUser = res.user || res
      setProfile(nextUser)
      updateCachedUser?.(nextUser)
      setMessage('تم حذف الملف')
    }
    setSaving(false)
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-cyan-300">جاري تحميل البروفايل...</div>
      </div>
    )
  }

  const photoUrl = profile?.profile_photo_url || user?.profile_photo_url || ''

  return (
    <div className="min-h-screen relative overflow-hidden">
      <div className="absolute inset-0 bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900" />
      <div className="relative z-10 max-w-5xl mx-auto px-6 py-8">
        <div className="mb-6 rounded-2xl border border-white/10 bg-slate-900/70 p-6">
          <h1 className="text-2xl font-bold text-white mb-1">البروفايل الشخصي</h1>
          <p className="text-slate-400">بيانات حسابك وملفاتك الشخصية</p>
        </div>

        {error && <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/20 p-4 text-red-200">{error}</div>}
        {message && <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/20 p-4 text-emerald-200">{message}</div>}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-6">
            <div className="flex flex-col items-center text-center gap-4">
              {photoUrl ? (
                <img src={photoUrl} alt="Profile" className="w-24 h-24 rounded-3xl object-cover border border-cyan-500/30" />
              ) : fallbackAvatar(profile?.username)}
              <div>
                <p className="text-xs text-slate-400">اسم الموظف</p>
                <h2 className="text-xl font-bold text-white">{profile?.username || user?.username || '-'}</h2>
                <p className="text-sm text-cyan-300">{profile?.role === 'Admin' ? 'مدير النظام' : 'موظف'}</p>
              </div>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setProfilePhoto(e.target.files?.[0] || null)}
                className="w-full text-sm text-slate-300 file:ml-3 file:rounded-lg file:border-0 file:bg-cyan-600 file:px-3 file:py-2 file:text-white"
              />
              <button
                type="button"
                disabled={!profilePhoto || saving}
                onClick={saveProfilePhoto}
                className="w-full rounded-xl bg-cyan-600 px-4 py-2.5 font-semibold text-white disabled:opacity-50"
              >
                حفظ صورة البروفايل
              </button>
              {isAdmin && photoUrl ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => deleteProfileFile('profile_photo')}
                  className="w-full rounded-xl bg-red-600 px-4 py-2.5 font-semibold text-white disabled:opacity-50"
                >
                  حذف صورة البروفايل
                </button>
              ) : null}
            </div>
          </div>

          <div className="lg:col-span-2 space-y-6">
            <form onSubmit={savePassword} className="rounded-2xl border border-white/10 bg-slate-900/70 p-6">
              <h3 className="text-lg font-bold text-white mb-4">تغيير كلمة المرور</h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <input type="password" value={passwordForm.old_password} onChange={(e) => setPasswordForm((p) => ({ ...p, old_password: e.target.value }))} placeholder="كلمة المرور الحالية" className="rounded-xl border border-slate-600/50 bg-slate-800/70 px-4 py-3 text-white" />
                <input type="password" value={passwordForm.new_password} onChange={(e) => setPasswordForm((p) => ({ ...p, new_password: e.target.value }))} placeholder="كلمة المرور الجديدة" className="rounded-xl border border-slate-600/50 bg-slate-800/70 px-4 py-3 text-white" />
                <input type="password" value={passwordForm.password_confirm} onChange={(e) => setPasswordForm((p) => ({ ...p, password_confirm: e.target.value }))} placeholder="تأكيد كلمة المرور" className="rounded-xl border border-slate-600/50 bg-slate-800/70 px-4 py-3 text-white" />
              </div>
              <button type="submit" disabled={saving} className="mt-4 rounded-xl bg-emerald-600 px-5 py-2.5 font-semibold text-white disabled:opacity-50">تغيير كلمة المرور</button>
            </form>

            <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-6">
              <h3 className="text-lg font-bold text-white mb-2">مستندات الموظف</h3>
              <p className="text-sm text-slate-400 mb-4">
                {isAdmin ? 'حساب الأدمن يمكنه رفع أو استبدال أو حذف ملفاته من هنا.' : 'يمكنك رفع كل مستند مرة واحدة فقط. بعد الرفع، التعديل أو الحذف من صلاحيات الأدمن فقط.'}
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {DOCUMENT_FIELDS.map((doc) => {
                  const item = documents[doc.key] || {}
                  return (
                    <div key={doc.key} className="rounded-xl border border-white/10 bg-slate-800/50 p-4">
                      <div className="flex items-center justify-between gap-3 mb-3">
                        <h4 className="font-semibold text-white">{doc.label}</h4>
                        {item.uploaded ? <span className="text-xs text-emerald-300">مرفوع</span> : <span className="text-xs text-slate-500">غير مرفوع</span>}
                      </div>
                      {item.url ? (
                        <a href={item.url} target="_blank" rel="noreferrer" className="mb-3 inline-block text-sm text-cyan-300 hover:text-cyan-200">عرض الملف</a>
                      ) : null}
                      {(!item.uploaded || isAdmin) ? (
                        <div className="space-y-3">
                          <input
                            type="file"
                            accept={doc.accept}
                            onChange={(e) => setFiles((prev) => ({ ...prev, [doc.key]: e.target.files?.[0] || null }))}
                            className="w-full text-sm text-slate-300 file:ml-3 file:rounded-lg file:border-0 file:bg-slate-700 file:px-3 file:py-2 file:text-white"
                          />
                          <div className="flex gap-2">
                            <button type="button" onClick={() => saveDocument(doc.key)} disabled={!files[doc.key] || saving} className="rounded-lg bg-cyan-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                              {item.uploaded ? 'استبدال الملف' : 'رفع الملف'}
                            </button>
                            {isAdmin && item.uploaded ? (
                              <button type="button" onClick={() => deleteProfileFile(doc.key)} disabled={saving} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                                حذف
                              </button>
                            ) : null}
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs text-slate-500">لا يمكن تعديله من حساب الموظف.</p>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
