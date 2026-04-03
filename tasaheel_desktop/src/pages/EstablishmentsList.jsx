import { useState, useEffect, useMemo } from 'react'
import * as dataApi from '../api/dataApi'
import ConfirmDialog from '../components/ConfirmDialog'
import LogoImg from '../components/LogoImg'
import NeighborhoodSelect from '../components/NeighborhoodSelect'
import BranchFilter from '../components/BranchFilter'
import AutoCompleteInput from '../components/AutoCompleteInput'
import { triggerPrint } from '../utils/print'

const DEFAULT_TYPES = ['صيدلية', 'مخزن', 'مستشفي', 'عيادة', 'عيادة تخصصية', 'مركز طبي', 'صيدلية خاصة بمستشفي', 'ملحق تابع مخزن ادوية', 'محل خزن تابع صيدلية', 'اخرى']

const generateUUID = () => {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

const initialFormData = {
  establishment_name: '',
  address: '',
  location: '',
  establishment_type: '',
  establishment_status: '',
  status_date: '',
  license_date: '',
  license_number: '',
  neighborhood: '',
  property_owner: '',
  shop_possession: '',
  license_holder: '',
  establishment_manager: '',
  management_registration_date: '',
  notes: '',
  clients_count: 0,
  tasaheel_client: false,
}

const EstablishmentsList = () => {
  const [establishments, setEstablishments] = useState([])
  const [formData, setFormData] = useState(initialFormData)
  const [selectedEstablishment, setSelectedEstablishment] = useState(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [branchFilter, setBranchFilter] = useState(null)
  const [loading, setLoading] = useState(false)
  const [fetching, setFetching] = useState(true)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [activeTab, setActiveTab] = useState('basic')
  const [establishmentTypes, setEstablishmentTypes] = useState(DEFAULT_TYPES)
  const [showAddType, setShowAddType] = useState(false)
  const [showManageTypes, setShowManageTypes] = useState(false)
  const [newTypeName, setNewTypeName] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [confirmMessage, setConfirmMessage] = useState('')
  const [confirmAction, setConfirmAction] = useState(null)
  const [sortOrder, setSortOrder] = useState('newest_first') // newest_first | oldest_first
  const PAGE_SIZE = 30
  const [page, setPage] = useState(1)

  const sortedEstablishments = useMemo(() => {
    const dateKey = (e) => (e.updated_at || e.created_at || e.id || '').toString()
    const sorted = [...establishments].sort((a, b) => dateKey(b).localeCompare(dateKey(a)))
    return sortOrder === 'oldest_first' ? sorted.reverse() : sorted
  }, [establishments, sortOrder])

  const totalPages = useMemo(() => Math.max(1, Math.ceil(sortedEstablishments.length / PAGE_SIZE)), [sortedEstablishments.length])
  const paginatedEstablishments = useMemo(() => {
    const p = Math.min(Math.max(1, page), totalPages)
    const start = (p - 1) * PAGE_SIZE
    return sortedEstablishments.slice(start, start + PAGE_SIZE)
  }, [sortedEstablishments, page, totalPages])

  const handlePrintCurrentView = () => {
    triggerPrint()
  }

  const showConfirm = (message, action) => {
    setConfirmMessage(message)
    setConfirmAction(() => action)
    setConfirmOpen(true)
  }

  const loadTypes = async () => {
    try {
      const types = await dataApi.getEstablishmentTypes()
      setEstablishmentTypes(types || DEFAULT_TYPES)
    } catch {
      setEstablishmentTypes(DEFAULT_TYPES)
    }
  }

  const fetchEstablishments = async (opts = {}) => {
    const q = opts.searchQuery !== undefined ? opts.searchQuery : searchQuery
    const byName = opts.searchByName !== undefined ? opts.searchByName : false
    const branch = opts.branchFilter !== undefined ? opts.branchFilter : branchFilter
    try {
      setFetching(true)
      const result = await dataApi.getEstablishments(q, byName, branch)
      setEstablishments(result || [])
      setPage(1)
      setError('')
    } catch (err) {
      setError('فشل في جلب قائمة المنشآت')
      setEstablishments([])
      setPage(1)
    } finally {
      setFetching(false)
    }
  }

  useEffect(() => {
    loadTypes()
    fetchEstablishments()
  }, [branchFilter])

  useEffect(() => {
    if (selectedEstablishment) {
      setFormData({
        establishment_name: selectedEstablishment.establishment_name || '',
        address: selectedEstablishment.address || '',
        location: selectedEstablishment.location || '',
        establishment_type: selectedEstablishment.establishment_type || '',
        establishment_status: selectedEstablishment.establishment_status || '',
        status_date: selectedEstablishment.status_date || '',
        license_date: selectedEstablishment.license_date || '',
        license_number: selectedEstablishment.license_number || '',
        neighborhood: selectedEstablishment.neighborhood || '',
        property_owner: selectedEstablishment.property_owner || '',
        shop_possession: selectedEstablishment.shop_possession || '',
        license_holder: selectedEstablishment.license_holder || '',
        establishment_manager: selectedEstablishment.establishment_manager || '',
        management_registration_date: selectedEstablishment.management_registration_date || '',
        notes: selectedEstablishment.notes || '',
        clients_count: selectedEstablishment.clients_count || 0,
        tasaheel_client: selectedEstablishment.tasaheel_client || false,
      })
    } else {
      setFormData(initialFormData)
    }
  }, [selectedEstablishment])

  useEffect(() => {
    setShowAddType(formData.establishment_type === 'اخرى')
  }, [formData.establishment_type])

  const handleAddNewType = async () => {
    const name = newTypeName.trim()
    if (!name) return
    if (establishmentTypes.includes(name)) {
      setError('هذا النوع موجود بالفعل')
      return
    }
    const result = await dataApi.addEstablishmentType(name)
    if (result?.success) {
      await loadTypes()
      setFormData((prev) => ({ ...prev, establishment_type: name }))
      setNewTypeName('')
      setSuccess('تم إضافة النوع بنجاح')
    } else {
      setError(result?.error || 'فشل في إضافة النوع')
    }
  }

  const handleMoveEstablishmentType = async (index, direction) => {
    const newOrder = [...establishmentTypes]
    const target = index + direction
    if (target < 0 || target >= newOrder.length) return
    ;[newOrder[index], newOrder[target]] = [newOrder[target], newOrder[index]]
    const result = await dataApi.updateEstablishmentTypesOrder(newOrder)
    if (result?.success !== false) {
      setEstablishmentTypes(newOrder)
      setSuccess('تم تغيير الترتيب')
    }
  }

  const handleDeleteEstablishmentType = (name) => {
    showConfirm(`حذف نوع المنشأة "${name}"؟`, async () => {
      const result = await dataApi.deleteEstablishmentType(name)
      if (result?.success) {
        await loadTypes()
        if (formData.establishment_type === name) setFormData((prev) => ({ ...prev, establishment_type: '' }))
        setSuccess('تم حذف النوع')
      } else {
        setError(result?.error || 'فشل في الحذف')
      }
    })
  }

  const handleRegister = async (e) => {
    e.preventDefault()
    setError('')
    setSuccess('')
    if (!(formData.establishment_name || '').trim()) {
      setError('اسم المنشأة مطلوب')
      return
    }
    setLoading(true)
    try {
      const trimmedName = (formData.establishment_name || '').trim()
      try {
        const list = await dataApi.getEstablishments(trimmedName, true, branchFilter)
        const existsExact = (list || []).some((x) => (x.establishment_name || '').trim() === trimmedName)
        if (existsExact) {
          setError('المنشأة موجودة بالفعل')
          setLoading(false)
          return
        }
      } catch {
        // تجاهل أخطاء البحث عن المنشآت
      }
      const data = {
        id: generateUUID(),
        ...formData,
        establishment_name: trimmedName,
        clients_count: parseInt(formData.clients_count) || 0,
      }
      const result = await dataApi.createEstablishment(data)
      if (result?.success) {
        setSuccess('تم تسجيل المنشأة بنجاح')
        setFormData(initialFormData)
        setSelectedEstablishment(null)
        fetchEstablishments()
      } else {
        setError(result?.error || 'فشل في التسجيل')
      }
    } catch (err) {
      setError('فشل في تسجيل المنشأة')
    } finally {
      setLoading(false)
    }
  }

  const handleUpdate = async (e) => {
    e.preventDefault()
    if (!selectedEstablishment) return
    setError('')
    setSuccess('')
    if (!(formData.establishment_name || '').trim()) {
      setError('اسم المنشأة مطلوب')
      return
    }
    setLoading(true)
    try {
      const data = { ...formData, clients_count: parseInt(formData.clients_count) || 0 }
      const result = await dataApi.updateEstablishment(selectedEstablishment.id, data)
      if (result?.success) {
        setSuccess('تم تحديث البيانات بنجاح')
        setFormData(initialFormData)
        setSelectedEstablishment(null)
        fetchEstablishments()
      } else {
        setError(result?.error || 'فشل في التحديث')
      }
    } catch (err) {
      setError('فشل في التحديث')
    } finally {
      setLoading(false)
    }
  }

  const handleDelete = (est) => {
    const e = est || selectedEstablishment
    if (!e) return
    showConfirm(`هل أنت متأكد من حذف المنشأة "${e.establishment_name || 'بدون اسم'}"؟`, async () => {
      setError('')
      setSuccess('')
      setLoading(true)
      try {
        const result = await dataApi.deleteEstablishment(e.id)
        if (result?.success) {
          setSuccess('تم حذف المنشأة بنجاح')
          setFormData(initialFormData)
          setSelectedEstablishment(null)
          fetchEstablishments()
        } else {
          setError(result?.error || 'فشل في الحذف')
        }
      } catch (err) {
        setError('فشل في حذف المنشأة')
      } finally {
        setLoading(false)
      }
    })
  }

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target
    setFormData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : type === 'number' ? (value === '' ? 0 : parseInt(value)) : value,
    }))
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
      {/* Header */}
      <div className="print-hide bg-blue-900/80 border-b border-white/10 py-4 px-6">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-4">
            <LogoImg className="h-16 w-auto object-contain" alt="تساهيل" />
            <div>
              <h1 className="text-2xl font-bold text-white">شاشة المنشآت</h1>
              <p className="text-slate-400 text-sm">تساهيل للتقنيات والحلول الرقمية</p>
            </div>
          </div>
          <LogoImg className="h-16 w-auto object-contain" alt="تساهيل" />
        </div>
      </div>

      {/* Tabs */}
      <div className="max-w-7xl mx-auto px-6 py-2 border-b border-white/5">
        <div className="flex gap-2">
          {['البيانات الاساسية'].map((tab, i) => (
            <button
              key={tab}
              onClick={() => setActiveTab(i === 0 ? 'basic' : tab)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                (i === 0 && activeTab === 'basic') || (i > 0 && activeTab === tab)
                  ? 'bg-cyan-500/30 text-cyan-200 border border-cyan-500/50'
                  : 'text-slate-400 hover:text-white hover:bg-white/5'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      <div className="max-w-7xl mx-auto p-6">
        {selectedEstablishment?.id ? (
          <div className="print-hide mb-4 flex justify-end">
            <button
              type="button"
              onClick={handlePrintCurrentView}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium"
            >
              طباعة A4
            </button>
          </div>
        ) : null}
        <div className="print-main grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left Panel */}
          <div className="print-hide lg:col-span-1 space-y-4">
            <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-4">
              <div className="mb-3">
                <BranchFilter value={branchFilter} onChange={setBranchFilter} />
              </div>
              <div className="flex flex-wrap gap-2 mb-2">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="بحث بالاسم، العنوان، الرخصة، الحي، المدير..."
                  className="flex-1 min-w-0 px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                />
                <div className="flex gap-2 shrink-0">
                  <button onClick={() => fetchEstablishments()} className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-medium whitespace-nowrap">
                    بحث
                  </button>
                  <button type="button" onClick={() => fetchEstablishments()} className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm whitespace-nowrap">
                    عرض الكل
                  </button>
                </div>
              </div>
              <button onClick={() => fetchEstablishments({ searchByName: true })} className="w-full px-4 py-2 rounded-xl bg-blue-600/50 hover:bg-blue-600/70 text-white text-sm">
                بحث المنشآت
              </button>
              <div className="mt-2">
                <select value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm">
                  <option value="newest_first">من الأحدث للأقدم</option>
                  <option value="oldest_first">من الأقدم للأحدث</option>
                </select>
              </div>
            </div>

            <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-4 min-h-[350px] max-h-[450px] overflow-y-auto">
              {fetching ? (
                <div className="text-center py-12 text-slate-400">جاري التحميل...</div>
              ) : sortedEstablishments.length === 0 ? (
                <div className="text-center py-12 text-slate-500">لا توجد منشآت</div>
              ) : (
                <div className="space-y-2">
                  {paginatedEstablishments.map((e) => (
                    <div
                      key={e.id}
                      onClick={() => setSelectedEstablishment(e)}
                      className={`p-3 rounded-xl cursor-pointer transition-all ${
                        selectedEstablishment?.id === e.id ? 'bg-cyan-500/20 border border-cyan-500/40' : 'bg-slate-700/30 hover:bg-slate-700/50 border border-transparent'
                      }`}
                    >
                      <p className="font-medium text-white">{e.establishment_name || 'بدون اسم'}</p>
                      <p className="text-sm text-slate-400">{e.establishment_type || '-'}</p>
                      <p className="text-xs text-slate-500">{e.address || e.license_number || ''}</p>
                      <div className="flex gap-2 mt-2">
                        <button
                          onClick={(ev) => {
                            ev.stopPropagation()
                            handleDelete(e)
                          }}
                          className="px-2 py-1 rounded-lg bg-red-600/50 hover:bg-red-600/70 text-red-200 text-xs font-medium"
                        >
                          حذف
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {!fetching && sortedEstablishments.length > PAGE_SIZE && (
              <div className="mt-2 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1}
                  className="px-3 py-1.5 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 text-slate-200 text-xs disabled:opacity-40"
                >
                  السابق
                </button>
                <span className="text-slate-400 text-xs">
                  صفحة {Math.min(Math.max(1, page), totalPages)} من {totalPages} — إجمالي {sortedEstablishments.length}
                </span>
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page >= totalPages}
                  className="px-3 py-1.5 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 text-slate-200 text-xs disabled:opacity-40"
                >
                  التالي
                </button>
              </div>
            )}

          </div>

          {/* Right Panel - Form */}
          <div className="lg:col-span-2">
            <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-6">
              {error && (
                <div className="mb-4 p-3 rounded-xl bg-red-500/20 border border-red-500/30 text-red-200 text-sm">
                  {error}
                </div>
              )}
              {success && (
                <div className="mb-4 p-3 rounded-xl bg-green-500/20 border border-green-500/30 text-green-200 text-sm">
                  {success}
                </div>
              )}

              <form onSubmit={selectedEstablishment ? handleUpdate : handleRegister} className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">اسم المنشأة <span className="text-red-400">*</span></label>
                  <AutoCompleteInput
                    label=""
                    name="establishment_name"
                    value={formData.establishment_name}
                    onChange={(val) => setFormData((p) => ({ ...p, establishment_name: val }))}
                    onSearch={(q) => dataApi.getEstablishments(q, true, branchFilter)}
                    onSelect={(e) => {
                      setSelectedEstablishment(e)
                      setFormData({
                        ...initialFormData,
                        establishment_name: e.establishment_name || '',
                        address: e.address || '',
                        location: e.location || '',
                        establishment_type: e.establishment_type || '',
                        establishment_status: e.establishment_status || '',
                        status_date: e.status_date || '',
                        license_date: e.license_date || '',
                        license_number: e.license_number || '',
                        neighborhood: e.neighborhood || '',
                        property_owner: e.property_owner || '',
                        shop_possession: e.shop_possession || '',
                        license_holder: e.license_holder || '',
                        establishment_manager: e.establishment_manager || '',
                        management_registration_date: e.management_registration_date || '',
                        notes: e.notes || '',
                        clients_count: e.clients_count || 0,
                        tasaheel_client: !!e.tasaheel_client,
                      })
                    }}
                    displayField="establishment_name"
                    subField="address"
                    required
                    className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white"
                    placeholder="اكتب لاختيار منشأة موجودة أو اكتب اسم جديد"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">العنوان</label>
                  <input name="address" value={formData.address} onChange={handleChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">لوكيشن</label>
                  <input name="location" value={formData.location} onChange={handleChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="رابط أو إحداثيات الموقع" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">نوع المنشأة</label>
                  <div className="flex gap-2 items-center flex-row-reverse">
                    <button
                      type="button"
                      onClick={() => setShowManageTypes(!showManageTypes)}
                      className={`px-3 py-2 rounded-xl text-sm font-medium shrink-0 ${
                        showManageTypes ? 'bg-cyan-600 text-white' : 'bg-slate-600/70 hover:bg-slate-600 text-slate-300'
                      }`}
                    >
                      إدارة
                    </button>
                    <select
                      name="establishment_type"
                      value={formData.establishment_type}
                      onChange={handleChange}
                      className="flex-1 px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white"
                    >
                      <option value="">-- اختر النوع --</option>
                      {establishmentTypes.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                  {showAddType && (
                    <div className="mt-2 flex gap-2">
                      <input
                        type="text"
                        value={newTypeName}
                        onChange={(e) => setNewTypeName(e.target.value)}
                        placeholder="أدخل نوع جديد"
                        className="flex-1 px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white text-sm"
                      />
                      <button type="button" onClick={handleAddNewType} className="px-4 py-2 rounded-xl bg-green-600 hover:bg-green-500 text-white text-sm font-medium">
                        إضافة
                      </button>
                    </div>
                  )}
                  {showManageTypes && (
                    <div className="mt-3 p-3 rounded-xl bg-slate-700/30 border border-slate-600/50">
                      <p className="text-sm text-slate-400 mb-2">إدارة أنواع المنشآت (ترتيب وحذف)</p>
                      <div className="space-y-1">
                        {establishmentTypes.map((t, i) => (
                          <div
                            key={t}
                            className="flex items-center gap-2 py-1 px-2 rounded-lg hover:bg-slate-700/50"
                          >
                            <span className="flex-1 text-white text-sm">{t}</span>
                            <button
                              type="button"
                              onClick={() => handleMoveEstablishmentType(i, -1)}
                              disabled={i === 0}
                              className="p-1 rounded bg-slate-600 hover:bg-slate-500 disabled:opacity-40 text-white text-xs"
                              title="للأعلى"
                            >
                              ▲
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveEstablishmentType(i, 1)}
                              disabled={i === establishmentTypes.length - 1}
                              className="p-1 rounded bg-slate-600 hover:bg-slate-500 disabled:opacity-40 text-white text-xs"
                              title="للأسفل"
                            >
                              ▼
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteEstablishmentType(t)}
                              className="p-1 rounded bg-red-600/70 hover:bg-red-600 text-white text-xs"
                              title="حذف"
                            >
                              حذف
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">حالة المنشأة</label>
                  <input name="establishment_status" value={formData.establishment_status} onChange={handleChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">تاريخ الحالة</label>
                  <input name="status_date" type="date" value={formData.status_date} onChange={handleChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">تاريخ الترخيص</label>
                  <input name="license_date" type="date" value={formData.license_date} onChange={handleChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">رقم الترخيص</label>
                  <input name="license_number" value={formData.license_number} onChange={handleChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                </div>
                <div>
                  <NeighborhoodSelect name="neighborhood" value={formData.neighborhood} onChange={handleChange} />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">مالك العقار</label>
                  <input name="property_owner" value={formData.property_owner} onChange={handleChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">حيازة المحل</label>
                  <input name="shop_possession" value={formData.shop_possession} onChange={handleChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">صاحب الترخيص</label>
                  <input name="license_holder" value={formData.license_holder} onChange={handleChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">مدير المنشأة</label>
                  <input name="establishment_manager" value={formData.establishment_manager} onChange={handleChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">تاريخ تسجيل الادارة</label>
                  <input name="management_registration_date" type="date" value={formData.management_registration_date} onChange={handleChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات</label>
                  <textarea name="notes" value={formData.notes} onChange={handleChange} rows={3} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
                </div>
                <div className="flex items-center gap-2 md:col-span-2">
                  <input name="tasaheel_client" type="checkbox" checked={formData.tasaheel_client} onChange={handleChange} className="rounded" />
                  <label className="text-sm text-slate-400">عميل تساهيل</label>
                </div>
                <div className="md:col-span-2">
                  <button type="submit" disabled={loading} className="w-full py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold disabled:opacity-50">
                    {loading ? 'جاري الحفظ...' : selectedEstablishment ? 'حفظ التعديلات' : 'التسجيل'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      </div>
      <ConfirmDialog
        open={confirmOpen}
        message={confirmMessage}
        onConfirm={() => { setConfirmOpen(false); if (confirmAction) confirmAction() }}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  )
}

export default EstablishmentsList
