import { useState, useEffect, useMemo } from 'react'
import * as dataApi from '../api/dataApi'
import AutoCompleteInput from '../components/AutoCompleteInput'
import BranchFilter from '../components/BranchFilter'
import NeighborhoodSelect from '../components/NeighborhoodSelect'
import { triggerPrint } from '../utils/print'
import {
  migrateLegacyNotes,
  mergeDraftIntoStoredNotes,
  removeNoteFromObject,
  getNoteAuthorFromWindow,
} from '../utils/timestampedNotes'
import TimestampedNotesBlock from '../components/TimestampedNotesBlock'
import ReceiptNumberField from '../components/ReceiptNumberField'
import { validateReceiptNumber } from '../utils/receiptNumber'
import { useAuth } from '../contexts/AuthContext'
import { canSeeLegalConsultationOption } from '../config/dashboardPermissions'
import { useFlashSuccess } from '../contexts/ToastContext'
import WhatsAppSendButton from '../components/WhatsAppSendButton'
import { localDate, todayLocal } from '../utils/localDate'

const generateUUID = () => {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

// حفظ عميل جديد في قوائم العملاء إذا لم يكن موجوداً بنفس الاسم (للاستشارات القانونية)
const ensureCustomerExists = async ({ name, phone, address, nationalId, email, branchFilter }) => {
  const trimmedName = (name || '').trim()
  if (!trimmedName) return
  try {
    const result = await dataApi.getCustomers(trimmedName, true, branchFilter, { limit: 1, offset: 0, paginated: true })
    const items = result?.items || result || []
    const exists = items.some((c) => (c.client_name || '').trim() === trimmedName)
    if (exists) return
  } catch {
    // ignore
  }
  try {
    await dataApi.createCustomer({
      id: generateUUID(),
      client_name: trimmedName,
      phone: (phone || '').trim(),
      email: (email || '').trim(),
      address: (address || '').trim(),
      national_id: (nationalId || '').trim(),
      neighborhood: '',
      region: '',
      area1: '',
      area2: '',
      job: '',
      professional_license: '',
      general_syndicate_registration: '',
      branch_syndicate: '',
      branch_syndicate_registration: '',
      client_classification: '',
      graduation_year: '',
      appointment_position: '',
      manager_record_before: false,
      tasaheel_client: false,
      intrusion_committee: false,
      notes: '',
      total_amount: 0,
      paid_amount: 0,
    })
  } catch {
    // don't block save
  }
}

// حفظ منشأة جديدة في قوائم المنشآت إذا لم تكن موجودة بنفس الاسم (لا يمنع حفظ الاستشارة عند الفشل)
const ensureEstablishmentExists = async ({ name, address, neighborhood, status, ownerName, licenseNumber, branchFilter }) => {
  const trimmedName = (name || '').trim()
  if (!trimmedName) return
  try {
    const list = await dataApi.getEstablishments(trimmedName, true, branchFilter)
    const exists = (list || []).some((e) => (e.establishment_name || '').trim() === trimmedName)
    if (exists) return
  } catch {
    // ignore
  }
  try {
    await dataApi.createEstablishment({
      establishment_name: trimmedName,
      establishment_type: 'صيدلية',
      establishment_status: (status || '').trim(),
      address: (address || '').trim(),
      neighborhood: (neighborhood || '').trim(),
      license_holder: (ownerName || '').trim(),
      license_number: (licenseNumber || '').trim(),
      establishment_manager: (ownerName || '').trim(),
      location: '',
      property_owner: '',
      shop_possession: '',
      license_date: '',
      status_date: '',
      management_registration_date: '',
      notes: '',
      clients_count: 0,
      tasaheel_client: false,
    })
  } catch {
    // don't block save
  }
}

const OPTIONS = [
  { id: 'minutes-violations', name: 'نموذج محاضر و مخالفات' },
  { id: 'legal-consultations-form', name: 'استشارات قانونيه' },
  { id: 'syndicate-problems', name: 'نموذج مشاكل النقابه' },
  { id: 'company-formation', name: 'تأسيس شركات' },
]

const getDefaultProposedDate = () => {
  const d = new Date()
  d.setMonth(d.getMonth() + 1)
  return localDate(d)
}

const initialClientData = {
  client_name: '',
  client_job: '',
  client_address: '',
  client_email: '',
  national_id: '',
  client_phone: '',
  service_price: '',
  service_expenses: '',
  amount_paid: '',
  order_status: '',
  client_role: '',
  proposed_end_date: getDefaultProposedDate(),
  tasaheel: false,
  notes: '',
  notes_log: [],
  receipt_number: '',
}

const getDefaultDate = () => todayLocal()
const toMoneyNumber = (v) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
const calcNetAmount = (servicePrice, serviceExpenses) => Math.max(0, toMoneyNumber(servicePrice) - Math.max(0, toMoneyNumber(serviceExpenses)))

const initialMinutesEstablishmentData = {
  establishment_name: '',
  address: '',
  neighborhood: '',
  establishment_status: '',
  owner_name: '',
  license_number: '',
  director_leave_date: getDefaultDate(),
  register_tasaheel_manager: false,
  violation_report_date: getDefaultDate(),
  violation_report_details: '',
}

const initialLegalEstablishmentData = {
  establishment_name: '',
  address: '',
  neighborhood: '',
  establishment_status: '',
  owner_name: '',
  license_number: '',
  consultation_details: '',
}

const initialSyndicateShopData = {
  pharmacy_name: '',
  address: '',
  neighborhood: '',
  shop_possession: '',
  shop_area: '',
  shop_height: '',
  floors_count: '',
  nearest_pharmacy: '',
  location: '',
  violation_editor: '',
  license_attempt: false,
  license_attempt_notes: '',
  intruder_committee_shop: false,
  intruder_committee_shop_notes: '',
  application_status: '',
  notes: '',
}

const initialSyndicatePharmacistData = {
  owner_name: '',
  owner_address: '',
  owner_national_id: '',
  general_registration_number: '',
  sub_registration_number: '',
  branch_syndicate: '',
  branch_syndicate_number: '',
  mobile_number: '',
  other_properties: '',
  intruder_committee: false,
  intruder_committee_notes: '',
  graduation_year: '',
  email: '',
}

const initialCompanyFormationData = {
  name: '',
  phone: '',
  establishment_name: '',
  activity_type: '',
  capital: '',
  partners_count: '',
  company_address: '',
  service_price: '',
  service_expenses: '',
  amount_paid: '',
  fulfillment_partner_ids: false,
  fulfillment_partner_ids_images: [],
  fulfillment_formation_power: false,
  fulfillment_formation_power_images: [],
  fulfillment_rent_ownership: false,
  fulfillment_rent_ownership_images: [],
  fulfillment_powers: false,
  fulfillment_powers_images: [],
  fulfillment_share_percentage: false,
  fulfillment_share_percentage_images: [],
  fulfillment_tasaheel_authorization: false,
  fulfillment_tasaheel_authorization_images: [],
}

const FULFILLMENT_ORDER_STORAGE_KEY = 'tasaheel.legalConsultations.fulfillmentOrder.v1'

const LegalConsultations = ({ embedded = false, initialRecord = null }) => {
  const { user, permissions } = useAuth()
  const visibleOptions = OPTIONS.filter((opt) => canSeeLegalConsultationOption(permissions, user?.role, opt.id))
  const [selectedOption, setSelectedOption] = useState(null)
  const [savedRecords, setSavedRecords] = useState([])
  const [recordsSearch, setRecordsSearch] = useState('')
  const [branchFilter, setBranchFilter] = useState(null)
  const [selectedRecord, setSelectedRecord] = useState(null)
  const [fetchingRecords, setFetchingRecords] = useState(false)
  const [hasSearched, setHasSearched] = useState(false)
  const [clientData, setClientData] = useState(initialClientData)
  const [clientNotesDraft, setClientNotesDraft] = useState('')
  const [minutesEstablishmentData, setMinutesEstablishmentData] = useState(initialMinutesEstablishmentData)
  const [legalEstablishmentData, setLegalEstablishmentData] = useState(initialLegalEstablishmentData)
  const [syndicateShopData, setSyndicateShopData] = useState(initialSyndicateShopData)
  const [syndicatePharmacistData, setSyndicatePharmacistData] = useState(initialSyndicatePharmacistData)
  const [companyFormationData, setCompanyFormationData] = useState(initialCompanyFormationData)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  useFlashSuccess(success)
  const [sortOrder, setSortOrder] = useState('newest_first') // newest_first | oldest_first
  const [fulfillmentOrderMap, setFulfillmentOrderMap] = useState(() => {
    try {
      const raw = localStorage.getItem(FULFILLMENT_ORDER_STORAGE_KEY)
      const parsed = raw ? JSON.parse(raw) : {}
      return parsed && typeof parsed === 'object' ? parsed : {}
    } catch {
      return {}
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem(FULFILLMENT_ORDER_STORAGE_KEY, JSON.stringify(fulfillmentOrderMap || {}))
    } catch {
      // ignore localStorage failures
    }
  }, [fulfillmentOrderMap])

  const getOrderedFulfillmentItems = (sectionKey, items) => {
    const list = Array.isArray(items) ? items : []
    const savedOrder = Array.isArray(fulfillmentOrderMap?.[sectionKey]) ? fulfillmentOrderMap[sectionKey] : []
    if (!savedOrder.length) return list
    const rank = new Map(savedOrder.map((k, i) => [k, i]))
    return [...list].sort((a, b) => {
      const ai = rank.has(a.key) ? rank.get(a.key) : Number.MAX_SAFE_INTEGER
      const bi = rank.has(b.key) ? rank.get(b.key) : Number.MAX_SAFE_INTEGER
      if (ai !== bi) return ai - bi
      return list.findIndex((x) => x.key === a.key) - list.findIndex((x) => x.key === b.key)
    })
  }

  const moveFulfillmentItem = (sectionKey, orderedItems, fromIndex, toIndex) => {
    if (!Array.isArray(orderedItems)) return
    if (toIndex < 0 || toIndex >= orderedItems.length || fromIndex === toIndex) return
    const next = [...orderedItems]
    const [moved] = next.splice(fromIndex, 1)
    next.splice(toIndex, 0, moved)
    setFulfillmentOrderMap((prev) => ({ ...(prev || {}), [sectionKey]: next.map((x) => x.key) }))
  }

  const sortedRecords = useMemo(() => {
    let list = savedRecords.filter((r) => canSeeLegalConsultationOption(permissions, user?.role, r.consultation_type))
    if (selectedOption?.id) {
      list = list.filter((r) => r.consultation_type === selectedOption.id)
    }
    const dateKey = (r) => (r.updated_at || r.created_at || '').toString()
    const sorted = [...list].sort((a, b) => dateKey(b).localeCompare(dateKey(a)))
    return sortOrder === 'oldest_first' ? sorted.reverse() : sorted
  }, [savedRecords, sortOrder, selectedOption, permissions, user?.role])

  const fetchSavedRecords = async (search) => {
    const q = (search !== undefined ? search : recordsSearch).trim()
    try {
      setFetchingRecords(true)
      setHasSearched(true)
      const result = await dataApi.getLegalConsultations(q, branchFilter)
      setSavedRecords(result || [])
    } catch {
      setSavedRecords([])
    } finally {
      setFetchingRecords(false)
    }
  }

  const handleRecordsSearch = () => {
    if (!recordsSearch.trim()) {
      setSavedRecords([])
      setHasSearched(true)
      return
    }
    fetchSavedRecords(recordsSearch)
  }

  const clearForm = () => {
    setSelectedRecord(null)
    setSelectedOption(null)
    setClientNotesDraft('')
    setClientData(initialClientData)
    setMinutesEstablishmentData(initialMinutesEstablishmentData)
    setLegalEstablishmentData(initialLegalEstablishmentData)
    setSyndicateShopData(initialSyndicateShopData)
    setSyndicatePharmacistData(initialSyndicatePharmacistData)
    setCompanyFormationData(initialCompanyFormationData)
    setError('')
    setSuccess('')
  }

  const handleBack = () => {
    clearForm()
    setSavedRecords([])
    setHasSearched(false)
    setRecordsSearch('')
  }

  const handlePrint = () => {
    triggerPrint()
  }

  useEffect(() => {
    setSavedRecords([])
    setHasSearched(false)
  }, [branchFilter])

  useEffect(() => {
    if (selectedOption && !visibleOptions.some((opt) => opt.id === selectedOption.id)) {
      setSelectedOption(null)
      setSelectedRecord(null)
    }
  }, [selectedOption, visibleOptions.map((opt) => opt.id).join('|')])

  useEffect(() => {
    if (initialRecord?.id) {
      if (!canSeeLegalConsultationOption(permissions, user?.role, initialRecord.consultation_type)) return
      setSelectedRecord(initialRecord)
      if (initialRecord.consultation_type) {
        const opt = visibleOptions.find(o => o.id === initialRecord.consultation_type)
        if (opt) setSelectedOption(opt)
      }
    }
  }, [initialRecord?.id])

  useEffect(() => {
    if (selectedRecord) {
      if (selectedRecord.consultation_type) {
        const opt = visibleOptions.find(o => o.id === selectedRecord.consultation_type)
        if (opt) setSelectedOption(opt)
      }
      const mergedClient = migrateLegacyNotes(
        { ...initialClientData, ...(selectedRecord.client_data || {}) },
        'notes',
        'notes_log',
        selectedRecord.updated_at || selectedRecord.created_at
      )
      setClientData(mergedClient)
      setClientNotesDraft('')
      if (selectedRecord.form_data) {
        const fd = selectedRecord.form_data
        if (fd.syndicateShopData) setSyndicateShopData({ ...initialSyndicateShopData, ...fd.syndicateShopData })
        if (fd.legalEstablishmentData) setLegalEstablishmentData({ ...initialLegalEstablishmentData, ...fd.legalEstablishmentData })
        if (fd.minutesEstablishmentData) setMinutesEstablishmentData({ ...initialMinutesEstablishmentData, ...fd.minutesEstablishmentData })
        if (fd.companyFormationData) {
          setCompanyFormationData({ ...initialCompanyFormationData, ...fd.companyFormationData })
          setClientData((p) => ({ ...p, client_name: fd.companyFormationData.name || p.client_name, client_phone: fd.companyFormationData.phone || p.client_phone }))
        }
      }
      dataApi.getFinanceRequestDetails('legal_consultation', selectedRecord.id).then((fd) => {
        if (!fd) return
        const paid = fd.paid_amount ?? ''
        setClientData((prev) => ({ ...prev, amount_paid: paid }))
        setCompanyFormationData((prev) => ({ ...prev, amount_paid: paid }))
      }).catch(() => {})
    }
  }, [selectedRecord])

  useEffect(() => {
    if (selectedOption && !selectedRecord) {
      setClientNotesDraft('')
      setClientData(initialClientData)
      if (selectedOption.id === 'minutes-violations') setMinutesEstablishmentData(initialMinutesEstablishmentData)
      if (selectedOption.id === 'legal-consultations-form') setLegalEstablishmentData(initialLegalEstablishmentData)
      if (selectedOption.id === 'syndicate-problems') {
        setSyndicateShopData(initialSyndicateShopData)
        setSyndicatePharmacistData(initialSyndicatePharmacistData)
      }
      if (selectedOption.id === 'company-formation') setCompanyFormationData(initialCompanyFormationData)
    }
  }, [selectedOption])

  const handleClientChange = (e) => {
    const { name, value, type, checked } = e.target
    setClientData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }))
  }

  const handleClientNoteRemove = async (id) => {
    const next = removeNoteFromObject(clientData, 'notes', 'notes_log', id)
    setClientData(next)
    if (!selectedRecord?.id) return
    setLoading(true)
    setError('')
    setSuccess('')
    try {
      const clientPayload = selectedOption?.id === 'company-formation'
        ? { ...next, client_name: companyFormationData.name, client_phone: companyFormationData.phone }
        : next
      const payload = {
        id: selectedRecord.id,
        consultation_type: selectedOption?.id || '',
        client_data: clientPayload,
        establishment_data: {},
        form_data: selectedOption?.id === 'company-formation'
          ? { companyFormationData }
          : { syndicateShopData, legalEstablishmentData, minutesEstablishmentData },
        price: toMoneyNumber(selectedOption?.id === 'company-formation' ? (companyFormationData.service_price || 0) : (next.service_price || 0)),
        service_expenses: Math.max(0, toMoneyNumber(selectedOption?.id === 'company-formation' ? (companyFormationData.service_expenses || 0) : (next.service_expenses || 0))),
        net_amount: calcNetAmount(
          selectedOption?.id === 'company-formation' ? (companyFormationData.service_price || 0) : (next.service_price || 0),
          selectedOption?.id === 'company-formation' ? (companyFormationData.service_expenses || 0) : (next.service_expenses || 0),
        ),
        paid_amount: Number(selectedOption?.id === 'company-formation' ? (companyFormationData.amount_paid || 0) : (next.amount_paid || 0)),
      }
      const consultationLabel = (() => {
        const optId = selectedOption?.id || payload.consultation_type
        if (optId === 'minutes-violations') return 'محاضر ومخالفات'
        if (optId === 'legal-consultations-form') return 'استشارات قانونية'
        if (optId === 'syndicate-problems') return 'مشاكل نقابة'
        if (optId === 'company-formation') return 'تأسيس شركات'
        return 'استشارات قانونية'
      })()
      const financeTitle = `استشارات قانونية - ${consultationLabel}`
      const res = await dataApi.updateLegalConsultation(selectedRecord.id, payload)
      if (res?.success) {
        const syncPayload = dataApi.legalConsultationFinanceSyncPayload(payload.net_amount, payload.paid_amount, clientPayload, {
          service_gross: payload.price,
          service_expenses: payload.service_expenses,
        })
        const finUp = await dataApi.syncFinancePharmacyLegalAwaitingTreasury({
          moduleKey: 'legal_consultation',
          requestId: selectedRecord.id,
          title: financeTitle,
          syncPayload,
          treasuryFromPage: 'legal_consultations',
          treasuryCategory: 'سداد عميل — استشارة قانونية',
        })
        if (finUp?.syncRes?.success === false) setError(finUp.syncRes.error || 'تم الحفظ لكن فشل تسجيل الماليات')
        else if (finUp?.pendRes?.success === false && (finUp?.delta || 0) > 0) setError(finUp.pendRes.error || 'تم الحفظ لكن فشل إرسال المبلغ لاعتماد الماليات')
        else setSuccess('تم حذف الملاحظة')
        fetchSavedRecords(recordsSearch)
      } else {
        setError(res?.error || 'فشل حفظ حذف الملاحظة')
      }
    } catch (err) {
      setError(err?.message || 'فشل حفظ حذف الملاحظة')
    } finally {
      setLoading(false)
    }
  }

  const handleRegister = async (e) => {
    e.preventDefault()
    setError('')
    setSuccess('')
    const receiptErr = validateReceiptNumber(clientData.receipt_number)
    if (receiptErr) { setError(receiptErr); return }
    setLoading(true)
    try {
      const author = getNoteAuthorFromWindow()
      const workingClient = mergeDraftIntoStoredNotes(clientData, 'notes', 'notes_log', clientNotesDraft, { by: author })
      const clientPayload = selectedOption?.id === 'company-formation'
        ? { ...workingClient, client_name: companyFormationData.name, client_phone: companyFormationData.phone }
        : workingClient

      // --- تسجيل العميل تلقائياً في قوائم العملاء (استشارات قانونية) ---
      await ensureCustomerExists({
        name: clientPayload.client_name,
        phone: clientPayload.client_phone,
        address: clientPayload.client_address,
        nationalId: clientPayload.national_id,
        email: clientPayload.client_email,
        branchFilter,
      })
      // --- تسجيل المنشأة تلقائياً في قوائم المنشآت (إن وُجدت بياناتها) ---
      if (selectedOption?.id === 'minutes-violations') {
        await ensureEstablishmentExists({
          name: minutesEstablishmentData.establishment_name,
          address: minutesEstablishmentData.address,
          neighborhood: minutesEstablishmentData.neighborhood,
          status: minutesEstablishmentData.establishment_status,
          ownerName: minutesEstablishmentData.owner_name,
          licenseNumber: minutesEstablishmentData.license_number,
          branchFilter,
        })
      } else if (selectedOption?.id === 'legal-consultations-form') {
        await ensureEstablishmentExists({
          name: legalEstablishmentData.establishment_name,
          address: legalEstablishmentData.address,
          neighborhood: legalEstablishmentData.neighborhood,
          status: legalEstablishmentData.establishment_status,
          ownerName: legalEstablishmentData.owner_name,
          licenseNumber: legalEstablishmentData.license_number,
          branchFilter,
        })
      } else if (selectedOption?.id === 'syndicate-problems') {
        await ensureEstablishmentExists({
          name: syndicateShopData.pharmacy_name,
          address: syndicateShopData.address,
          neighborhood: syndicateShopData.neighborhood,
          status: '',
          ownerName: '',
          licenseNumber: '',
          branchFilter,
        })
      } else if (selectedOption?.id === 'company-formation') {
        await ensureEstablishmentExists({
          name: companyFormationData.establishment_name,
          address: companyFormationData.company_address,
          neighborhood: '',
          status: '',
          ownerName: companyFormationData.name,
          licenseNumber: '',
          branchFilter,
        })
      }

      const payload = {
        id: selectedRecord?.id,
        consultation_type: selectedOption?.id || '',
        client_data: clientPayload,
        establishment_data: {},
        form_data: selectedOption?.id === 'company-formation'
          ? { companyFormationData }
          : { syndicateShopData, legalEstablishmentData, minutesEstablishmentData },
        price: toMoneyNumber(selectedOption?.id === 'company-formation' ? (companyFormationData.service_price || 0) : (workingClient.service_price || 0)),
        service_expenses: Math.max(0, toMoneyNumber(selectedOption?.id === 'company-formation' ? (companyFormationData.service_expenses || 0) : (workingClient.service_expenses || 0))),
        net_amount: calcNetAmount(
          selectedOption?.id === 'company-formation' ? (companyFormationData.service_price || 0) : (workingClient.service_price || 0),
          selectedOption?.id === 'company-formation' ? (companyFormationData.service_expenses || 0) : (workingClient.service_expenses || 0),
        ),
        paid_amount: Number(selectedOption?.id === 'company-formation' ? (companyFormationData.amount_paid || 0) : (workingClient.amount_paid || 0)),
      }
      const consultationLabel = (() => {
        const id = selectedOption?.id || payload.consultation_type
        if (id === 'minutes-violations') return 'محاضر ومخالفات'
        if (id === 'legal-consultations-form') return 'استشارات قانونية'
        if (id === 'syndicate-problems') return 'مشاكل نقابة'
        if (id === 'company-formation') return 'تأسيس شركات'
        return 'استشارات قانونية'
      })()
      const financeTitle = `استشارات قانونية - ${consultationLabel}`
      if (selectedRecord?.id) {
        const res = await dataApi.updateLegalConsultation(selectedRecord.id, payload)
        if (res?.success) {
          setClientNotesDraft('')
          setClientData(workingClient)
          const syncPayload = dataApi.legalConsultationFinanceSyncPayload(payload.net_amount, payload.paid_amount, clientPayload, {
          service_gross: payload.price,
          service_expenses: payload.service_expenses,
        })
          const finUp = await dataApi.syncFinancePharmacyLegalAwaitingTreasury({
            moduleKey: 'legal_consultation',
            requestId: selectedRecord.id,
            title: financeTitle,
            syncPayload,
            treasuryFromPage: 'legal_consultations',
            treasuryCategory: 'سداد عميل — استشارة قانونية',
          })
          if (finUp?.syncRes?.success === false) setError(finUp.syncRes.error || 'تم الحفظ لكن فشل تسجيل الماليات')
          else if (finUp?.pendRes?.success === false && (finUp?.delta || 0) > 0) setError(finUp.pendRes.error || 'تم الحفظ لكن فشل إرسال المبلغ لاعتماد الماليات')
          else setSuccess('تم تحديث البيانات بنجاح')
          fetchSavedRecords(recordsSearch)
        } else { setError(res?.error || 'فشل في التحديث') }
      } else {
        const res = await dataApi.createLegalConsultation(payload)
        if (res?.success) {
          setClientNotesDraft('')
          setClientData(workingClient)
          const syncPayload = dataApi.legalConsultationFinanceSyncPayload(payload.net_amount, payload.paid_amount, clientPayload, {
          service_gross: payload.price,
          service_expenses: payload.service_expenses,
        })
          const finUp = await dataApi.syncFinancePharmacyLegalAwaitingTreasury({
            moduleKey: 'legal_consultation',
            requestId: res.id,
            title: financeTitle,
            syncPayload,
            treasuryFromPage: 'legal_consultations',
            treasuryCategory: 'سداد عميل — استشارة قانونية',
          })
          if (finUp?.syncRes?.success === false) setError(finUp.syncRes.error || 'تم الحفظ لكن فشل تسجيل الماليات')
          else if (finUp?.pendRes?.success === false && (finUp?.delta || 0) > 0) setError(finUp.pendRes.error || 'تم الحفظ لكن فشل إرسال المبلغ لاعتماد الماليات')
          else setSuccess('تم الحفظ بنجاح')
          setSelectedRecord({ id: res.id })
          fetchSavedRecords(recordsSearch)
        } else { setError(res?.error || 'فشل في الحفظ') }
      }
    } catch (err) { setError(err?.message || 'فشل في الحفظ') }
    finally { setLoading(false) }
  }


  const handleMinutesEstablishmentChange = (e) => {
    const { name, value, type, checked } = e.target
    setMinutesEstablishmentData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }))
  }

  const handleLegalEstablishmentChange = (e) => {
    const { name, value } = e.target
    setLegalEstablishmentData((prev) => ({ ...prev, [name]: value }))
  }

  const handleSyndicateShopChange = (e) => {
    const { name, value, type, checked } = e.target
    setSyndicateShopData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }))
  }

  const handleSyndicatePharmacistChange = (e) => {
    const { name, value, type, checked } = e.target
    setSyndicatePharmacistData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }))
  }

  const handleCompanyFormationChange = (e) => {
    const { name, value, type, checked } = e.target
    setCompanyFormationData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }))
  }

  const renderCompanyFormationForm = () => (
    <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-6">
      {error && (
        <div className="mb-4 p-3 rounded-xl bg-red-500/20 border border-red-500/30 text-red-200 text-sm">{error}</div>
      )}
      {null}
      <form onSubmit={handleRegister} className="space-y-8">
        <div className="space-y-4">
          <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">بيانات المنشأة والشركاء</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-400 mb-1">الاسم <span className="text-red-400">*</span></label>
              <input name="name" value={companyFormationData.name} onChange={handleCompanyFormationChange} required className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-400 mb-1">رقم التليفون <span className="text-red-400">*</span></label>
              <input name="phone" value={companyFormationData.phone} onChange={handleCompanyFormationChange} required className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-400 mb-1">اسم المنشأة</label>
              <input name="establishment_name" value={companyFormationData.establishment_name} onChange={handleCompanyFormationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-400 mb-1">نوع النشاط</label>
              <input name="activity_type" value={companyFormationData.activity_type} onChange={handleCompanyFormationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-400 mb-1">رأس المال</label>
              <input name="capital" value={companyFormationData.capital} onChange={handleCompanyFormationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-400 mb-1">عدد الشركاء</label>
              <input name="partners_count" type="number" value={companyFormationData.partners_count} onChange={handleCompanyFormationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
            </div>
            <div className="md:col-span-2">
              <label className="block text-sm font-medium text-slate-400 mb-1">مقر الشركة</label>
              <input name="company_address" value={companyFormationData.company_address} onChange={handleCompanyFormationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-400 mb-1">سعر الخدمة</label>
              <input name="service_price" type="number" value={companyFormationData.service_price} onChange={handleCompanyFormationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-400 mb-1">مصاريف الخدمة</label>
              <input name="service_expenses" type="number" value={companyFormationData.service_expenses} onChange={handleCompanyFormationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
            </div>
            <div>
              <label className="block text-sm font-medium text-cyan-300 mb-1">الصافي (سعر الطلب)</label>
              <input type="number" value={calcNetAmount(companyFormationData.service_price, companyFormationData.service_expenses)} readOnly className="w-full px-4 py-2 rounded-xl bg-slate-800/70 border border-cyan-700/40 text-cyan-200" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-400 mb-1">المبلغ المدفوع</label>
              <input name="amount_paid" type="number" value={companyFormationData.amount_paid} onChange={handleCompanyFormationChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
            </div>
          </div>
        </div>

        <div className="space-y-4 border-t border-slate-600/50 pt-6">
          <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">استيفاء</h3>
          {getOrderedFulfillmentItems('company_formation', [
            { key: 'fulfillment_partner_ids', label: 'صور بطائق الشركاء', imagesKey: 'fulfillment_partner_ids_images' },
            { key: 'fulfillment_formation_power', label: 'توكيل تأسيس من جميع الشركاء', imagesKey: 'fulfillment_formation_power_images' },
            { key: 'fulfillment_rent_ownership', label: 'عقد ايجار او تمليك(سند ملكية)', imagesKey: 'fulfillment_rent_ownership_images' },
            { key: 'fulfillment_powers', label: 'الإختصاصات لجميع الشركاء أم مدير واحد فقط', imagesKey: 'fulfillment_powers_images' },
            { key: 'fulfillment_share_percentage', label: 'نسبة الحصص لكل شريك', imagesKey: 'fulfillment_share_percentage_images' },
            { key: 'fulfillment_tasaheel_authorization', label: 'توكيل تساهيل', imagesKey: 'fulfillment_tasaheel_authorization_images' },
          ]).map(({ key, label, imagesKey }, idx, arr) => {
            const images = Array.isArray(companyFormationData[imagesKey]) ? companyFormationData[imagesKey] : []
            return (
              <div key={key} className="flex flex-wrap items-start gap-3 p-3 rounded-xl bg-slate-800/50 border border-slate-600/30">
                <label className="flex items-center gap-2 cursor-pointer shrink-0">
                  <input name={key} type="checkbox" checked={!!companyFormationData[key]} onChange={handleCompanyFormationChange} className="rounded accent-cyan-500" />
                  <span className="text-slate-300 text-sm">{label}</span>
                </label>
                <div className="shrink-0 min-w-[180px]">
                  <label className="block text-[11px] text-slate-400 mb-1">تاريخ الحصول على المستند</label>
                  <input
                    name={`${key}_document_date`}
                    type="date"
                    value={companyFormationData[`${key}_document_date`] || ''}
                    onChange={handleCompanyFormationChange}
                    className="w-full px-2 py-1 rounded bg-slate-700/50 border border-slate-600/50 text-white text-xs"
                  />
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button type="button" onClick={() => moveFulfillmentItem('company_formation', arr, idx, idx - 1)} disabled={idx === 0} className="px-2 py-1 rounded bg-slate-700/60 text-xs text-slate-200 disabled:opacity-30">↑</button>
                  <button type="button" onClick={() => moveFulfillmentItem('company_formation', arr, idx, idx + 1)} disabled={idx === arr.length - 1} className="px-2 py-1 rounded bg-slate-700/60 text-xs text-slate-200 disabled:opacity-30">↓</button>
                </div>
                <div className="flex-1 min-w-[200px]">
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={(e) => {
                      const files = Array.from(e.target.files || [])
                      if (!files.length) return
                      let completed = 0
                      const results = new Array(files.length)
                      files.forEach((file, i) => {
                        const reader = new FileReader()
                        reader.onload = () => {
                          results[i] = reader.result
                          completed++
                          if (completed === files.length) {
                            setCompanyFormationData((prev) => ({
                              ...prev,
                              [imagesKey]: [...(Array.isArray(prev[imagesKey]) ? prev[imagesKey] : []), ...results],
                            }))
                          }
                        }
                        reader.readAsDataURL(file)
                      })
                      e.target.value = ''
                    }}
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm file:mr-2 file:rounded file:border-0 file:bg-cyan-600 file:px-2 file:py-1 file:text-white file:text-xs file:cursor-pointer"
                  />
                  <p className="text-slate-500 text-xs mt-1">يمكنك رفع أكثر من صورة</p>
                  {images.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {images.map((src, idx) => (
                        <div key={idx} className="relative">
                          <a href={src} target="_blank" rel="noopener noreferrer" className="block cursor-pointer" title="اضغط لفتح الصورة">
                            <img src={src} alt={`${label} ${idx + 1}`} className="rounded-lg max-h-20 object-cover border border-slate-600/50 hover:opacity-90" />
                          </a>
                          <button type="button" onClick={() => setCompanyFormationData((prev) => ({
                            ...prev,
                            [imagesKey]: (prev[imagesKey] || []).filter((_, i) => i !== idx),
                          }))} className="absolute -top-1 -right-1 bg-rose-500 text-white rounded-full w-5 h-5 text-xs leading-none hover:bg-rose-600">×</button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>

        <ReceiptNumberField
          className="border-t border-slate-600/50 pt-6 md:col-span-2"
          value={clientData.receipt_number}
          onChange={(v) => setClientData((p) => ({ ...p, receipt_number: v }))}
        />
        <div className="border-t border-slate-600/50 pt-6">
          <button type="submit" disabled={loading} className="w-full py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold disabled:opacity-50">
            التسجيل
          </button>
        </div>
      </form>
    </div>
  )

  const renderSyndicateProblemsForm = () => (
    <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-6">
      {error && (
        <div className="mb-4 p-3 rounded-xl bg-red-500/20 border border-red-500/30 text-red-200 text-sm">{error}</div>
      )}
      {null}
      <form onSubmit={handleRegister} className="space-y-8">
        <div className="space-y-4">
          <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">بيانات العميل</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <AutoCompleteInput
                label="اسم العميل"
                name="client_name"
                value={clientData.client_name}
                onChange={(val) => setClientData((p) => ({ ...p, client_name: val }))}
                onSearch={(q) => dataApi.getCustomers(q, true, branchFilter)}
                onSelect={(c) => setClientData((p) => ({ ...p, client_name: c.client_name || '', client_address: c.address || '', national_id: c.national_id || '', client_phone: c.phone || '', client_email: c.email || '', client_job: c.job || '', client_role: c.client_classification || '' }))}
                displayField="client_name"
                subField="phone"
                customerServiceHistory={{ phone: clientData.client_phone, nationalId: clientData.national_id, branch: branchFilter }}
                required
              />
            </div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">وظيفة العميل</label><input name="client_job" value={clientData.client_job} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">عنوان العميل</label><input name="client_address" value={clientData.client_address} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">ايميل العميل</label><input name="client_email" type="email" value={clientData.client_email} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">الرقم القومي</label><input name="national_id" value={clientData.national_id} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">تليفون العميل<span className="text-red-500 text-xs mr-0.5">*</span></label><input name="client_phone" value={clientData.client_phone} onChange={handleClientChange} required className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">سعر الخدمة</label><input name="service_price" type="number" step="1" value={clientData.service_price} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="." /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">مصاريف الخدمة</label><input name="service_expenses" type="number" step="1" value={clientData.service_expenses} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="." /></div>
            <div><label className="block text-sm font-medium text-cyan-300 mb-1">الصافي (سعر الطلب)</label><input type="number" step="1" value={calcNetAmount(clientData.service_price, clientData.service_expenses)} readOnly className="w-full px-4 py-2 rounded-xl bg-slate-800/70 border border-cyan-700/40 text-cyan-200" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">المبلغ المدفوع</label><input name="amount_paid" type="number" step="1" value={clientData.amount_paid} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="." /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">حالة الطلب</label><input name="order_status" value={clientData.order_status} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">صفة العميل</label><input name="client_role" value={clientData.client_role} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">الموعد المقترح لتنفيذ الخدمة</label><input name="proposed_end_date" type="date" value={clientData.proposed_end_date || ''} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div className="flex items-center gap-2"><input name="tasaheel" type="checkbox" checked={clientData.tasaheel} onChange={handleClientChange} className="rounded" /><label className="text-sm text-slate-400">تساهيل</label></div>
          </div>
          <TimestampedNotesBlock
            label="ملاحظات"
            entries={clientData.notes_log}
            draftValue={clientNotesDraft}
            onDraftChange={setClientNotesDraft}
            onRemoveNote={handleClientNoteRemove}
            disabled={loading}
          />
        </div>

        <div className="space-y-4 border-t border-slate-600/50 pt-6">
          <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">بيانات المحل</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <AutoCompleteInput
                label="اسم الصيدلية"
                name="pharmacy_name"
                value={syndicateShopData.pharmacy_name}
                onChange={(val) => setSyndicateShopData((p) => ({ ...p, pharmacy_name: val }))}
                onSearch={(q) => dataApi.getEstablishments(q, true)}
                onSelect={(e) => setSyndicateShopData((p) => ({ ...p, pharmacy_name: e.establishment_name || '', address: e.address || '', neighborhood: e.neighborhood || '' }))}
                displayField="establishment_name"
                subField="address"
              />
            </div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">العنوان</label><input name="address" value={syndicateShopData.address} onChange={handleSyndicateShopChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><NeighborhoodSelect name="neighborhood" value={syndicateShopData.neighborhood} onChange={handleSyndicateShopChange} /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">حيازة المحل</label><input name="shop_possession" value={syndicateShopData.shop_possession} onChange={handleSyndicateShopChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">مساحة المحل</label><input name="shop_area" value={syndicateShopData.shop_area} onChange={handleSyndicateShopChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">ارتفاع المحل</label><input name="shop_height" value={syndicateShopData.shop_height} onChange={handleSyndicateShopChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">عدد الادوار</label><input name="floors_count" value={syndicateShopData.floors_count} onChange={handleSyndicateShopChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">اقرب صيدلية</label><input name="nearest_pharmacy" value={syndicateShopData.nearest_pharmacy} onChange={handleSyndicateShopChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">لوكيشن</label><input name="location" value={syndicateShopData.location} onChange={handleSyndicateShopChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">محرر المخالفة</label><input name="violation_editor" value={syndicateShopData.violation_editor} onChange={handleSyndicateShopChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div className="flex items-center gap-2"><input name="license_attempt" type="checkbox" checked={syndicateShopData.license_attempt} onChange={handleSyndicateShopChange} className="rounded" /><label className="text-sm text-slate-400">محاولة ترخيص ؟</label></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">محاولة ترخيص - ملاحظات</label><input name="license_attempt_notes" value={syndicateShopData.license_attempt_notes} onChange={handleSyndicateShopChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div className="flex items-center gap-2"><input name="intruder_committee_shop" type="checkbox" checked={syndicateShopData.intruder_committee_shop} onChange={handleSyndicateShopChange} className="rounded" /><label className="text-sm text-slate-400">لجنة دخلاء؟</label></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">لجنة دخلاء - ملاحظات</label><input name="intruder_committee_shop_notes" value={syndicateShopData.intruder_committee_shop_notes} onChange={handleSyndicateShopChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">حالة الطلب</label><input name="application_status" value={syndicateShopData.application_status} onChange={handleSyndicateShopChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
          </div>
          <div><label className="block text-sm font-medium text-slate-400 mb-1">ملاحظات</label><textarea name="notes" value={syndicateShopData.notes} onChange={handleSyndicateShopChange} rows={3} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
        </div>

        <div className="space-y-4 border-t border-slate-600/50 pt-6">
          <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">بيانات الصيدلى</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div><label className="block text-sm font-medium text-slate-400 mb-1">طالب الترخيص / اسم الصاحب</label><input name="owner_name" value={syndicatePharmacistData.owner_name} onChange={handleSyndicatePharmacistChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">عنوان الصاحب</label><input name="owner_address" value={syndicatePharmacistData.owner_address} onChange={handleSyndicatePharmacistChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">رقم قومي للصاحب</label><input name="owner_national_id" value={syndicatePharmacistData.owner_national_id} onChange={handleSyndicatePharmacistChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">رقم القيد العام</label><input name="general_registration_number" value={syndicatePharmacistData.general_registration_number} onChange={handleSyndicatePharmacistChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">رقم القيد الفرعي</label><input name="sub_registration_number" value={syndicatePharmacistData.sub_registration_number} onChange={handleSyndicatePharmacistChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">النقابة الفرعية</label><div className="flex gap-2"><input name="branch_syndicate" value={syndicatePharmacistData.branch_syndicate} onChange={handleSyndicatePharmacistChange} className="flex-1 px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="اسم" /><input name="branch_syndicate_number" value={syndicatePharmacistData.branch_syndicate_number} onChange={handleSyndicatePharmacistChange} className="w-24 px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="رقم" /></div></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">رقم الموبايل</label><input name="mobile_number" value={syndicatePharmacistData.mobile_number} onChange={handleSyndicatePharmacistChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">ملكيات اخرى</label><input name="other_properties" value={syndicatePharmacistData.other_properties} onChange={handleSyndicatePharmacistChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div className="flex items-center gap-2"><input name="intruder_committee" type="checkbox" checked={syndicatePharmacistData.intruder_committee} onChange={handleSyndicatePharmacistChange} className="rounded" /><label className="text-sm text-slate-400">لجنة دخلاء</label></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">لجنة دخلاء - ملاحظات</label><input name="intruder_committee_notes" value={syndicatePharmacistData.intruder_committee_notes} onChange={handleSyndicatePharmacistChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">سنة التخرج</label><input name="graduation_year" value={syndicatePharmacistData.graduation_year} onChange={handleSyndicatePharmacistChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">البريد الالكتروني</label><input name="email" type="email" value={syndicatePharmacistData.email} onChange={handleSyndicatePharmacistChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
          </div>
        </div>

        <ReceiptNumberField
          className="border-t border-slate-600/50 pt-6 md:col-span-2"
          value={clientData.receipt_number}
          onChange={(v) => setClientData((p) => ({ ...p, receipt_number: v }))}
        />
        <div className="border-t border-slate-600/50 pt-6">
          <button type="submit" disabled={loading} className="w-full py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold disabled:opacity-50">
            التسجيل
          </button>
        </div>
      </form>
    </div>
  )

  const renderLegalConsultationsForm = () => (
    <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-6">
      {error && (
        <div className="mb-4 p-3 rounded-xl bg-red-500/20 border border-red-500/30 text-red-200 text-sm">{error}</div>
      )}
      {null}
      <form onSubmit={handleRegister} className="space-y-8">
        <div className="space-y-4">
          <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">بيانات العميل</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <AutoCompleteInput
                label="اسم العميل"
                name="client_name"
                value={clientData.client_name}
                onChange={(val) => setClientData((p) => ({ ...p, client_name: val }))}
                onSearch={(q) => dataApi.getCustomers(q, true, branchFilter)}
                onSelect={(c) => setClientData((p) => ({ ...p, client_name: c.client_name || '', client_address: c.address || '', national_id: c.national_id || '', client_phone: c.phone || '', client_email: c.email || '', client_job: c.job || '', client_role: c.client_classification || '' }))}
                displayField="client_name"
                subField="phone"
                customerServiceHistory={{ phone: clientData.client_phone, nationalId: clientData.national_id, branch: branchFilter }}
                required
              />
            </div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">وظيفة العميل</label><input name="client_job" value={clientData.client_job} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">عنوان العميل</label><input name="client_address" value={clientData.client_address} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">ايميل العميل</label><input name="client_email" type="email" value={clientData.client_email} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">الرقم القومي</label><input name="national_id" value={clientData.national_id} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">تليفون العميل<span className="text-red-500 text-xs mr-0.5">*</span></label><input name="client_phone" value={clientData.client_phone} onChange={handleClientChange} required className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">سعر الخدمة</label><input name="service_price" type="number" step="1" value={clientData.service_price} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="." /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">مصاريف الخدمة</label><input name="service_expenses" type="number" step="1" value={clientData.service_expenses} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="." /></div>
            <div><label className="block text-sm font-medium text-cyan-300 mb-1">الصافي (سعر الطلب)</label><input type="number" step="1" value={calcNetAmount(clientData.service_price, clientData.service_expenses)} readOnly className="w-full px-4 py-2 rounded-xl bg-slate-800/70 border border-cyan-700/40 text-cyan-200" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">المبلغ المدفوع</label><input name="amount_paid" type="number" step="1" value={clientData.amount_paid} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="." /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">حالة الطلب</label><input name="order_status" value={clientData.order_status} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">صفة العميل</label><input name="client_role" value={clientData.client_role} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">الموعد المقترح لتنفيذ الخدمة</label><input name="proposed_end_date" type="date" value={clientData.proposed_end_date || ''} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div className="flex items-center gap-2"><input name="tasaheel" type="checkbox" checked={clientData.tasaheel} onChange={handleClientChange} className="rounded" /><label className="text-sm text-slate-400">تساهيل</label></div>
          </div>
          <TimestampedNotesBlock
            label="ملاحظات"
            entries={clientData.notes_log}
            draftValue={clientNotesDraft}
            onDraftChange={setClientNotesDraft}
            onRemoveNote={handleClientNoteRemove}
            disabled={loading}
          />
        </div>

        <div className="space-y-4 border-t border-slate-600/50 pt-6">
          <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">بيانات المنشأة</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <AutoCompleteInput
                label="اسم المنشأة"
                name="establishment_name"
                value={legalEstablishmentData.establishment_name}
                onChange={(val) => setLegalEstablishmentData((p) => ({ ...p, establishment_name: val }))}
                onSearch={(q) => dataApi.getEstablishments(q, true)}
                onSelect={(e) => setLegalEstablishmentData((p) => ({ ...p, establishment_name: e.establishment_name || '', address: e.address || '', neighborhood: e.neighborhood || '', establishment_status: e.establishment_status || '', owner_name: e.license_holder || '', license_number: e.license_number || '' }))}
                displayField="establishment_name"
                subField="address"
              />
            </div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">العنوان</label><input name="address" value={legalEstablishmentData.address} onChange={handleLegalEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><NeighborhoodSelect name="neighborhood" value={legalEstablishmentData.neighborhood} onChange={handleLegalEstablishmentChange} /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">حالة المنشأة</label><input name="establishment_status" value={legalEstablishmentData.establishment_status} onChange={handleLegalEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">اسم الصاحب</label><input name="owner_name" value={legalEstablishmentData.owner_name} onChange={handleLegalEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">الترخيص</label><input name="license_number" value={legalEstablishmentData.license_number} onChange={handleLegalEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
          </div>
          <div><label className="block text-sm font-medium text-slate-400 mb-1">تفاصيل الاستشارة</label><textarea name="consultation_details" value={legalEstablishmentData.consultation_details} onChange={handleLegalEstablishmentChange} rows={4} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
        </div>

        <ReceiptNumberField
          className="border-t border-slate-600/50 pt-6 md:col-span-2"
          value={clientData.receipt_number}
          onChange={(v) => setClientData((p) => ({ ...p, receipt_number: v }))}
        />
        <div className="border-t border-slate-600/50 pt-6">
          <button type="submit" disabled={loading} className="w-full py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold disabled:opacity-50">
            التسجيل
          </button>
        </div>
      </form>
    </div>
  )

  const renderMinutesViolationsForm = () => (
    <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-6">
      {error && (
        <div className="mb-4 p-3 rounded-xl bg-red-500/20 border border-red-500/30 text-red-200 text-sm">{error}</div>
      )}
      {null}
      <form onSubmit={handleRegister} className="space-y-8">
        <div className="space-y-4">
          <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">بيانات العميل</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <AutoCompleteInput
                label="اسم العميل"
                name="client_name"
                value={clientData.client_name}
                onChange={(val) => setClientData((p) => ({ ...p, client_name: val }))}
                onSearch={(q) => dataApi.getCustomers(q, true, branchFilter)}
                onSelect={(c) => setClientData((p) => ({ ...p, client_name: c.client_name || '', client_address: c.address || '', national_id: c.national_id || '', client_phone: c.phone || '', client_email: c.email || '', client_job: c.job || '', client_role: c.client_classification || '' }))}
                displayField="client_name"
                subField="phone"
                customerServiceHistory={{ phone: clientData.client_phone, nationalId: clientData.national_id, branch: branchFilter }}
                required
              />
            </div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">وظيفة العميل</label><input name="client_job" value={clientData.client_job} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">عنوان العميل</label><input name="client_address" value={clientData.client_address} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">ايميل العميل</label><input name="client_email" type="email" value={clientData.client_email} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">الرقم القومي</label><input name="national_id" value={clientData.national_id} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">تليفون العميل<span className="text-red-500 text-xs mr-0.5">*</span></label><input name="client_phone" value={clientData.client_phone} onChange={handleClientChange} required className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">سعر الخدمة</label><input name="service_price" type="number" step="1" value={clientData.service_price} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="." /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">مصاريف الخدمة</label><input name="service_expenses" type="number" step="1" value={clientData.service_expenses} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="." /></div>
            <div><label className="block text-sm font-medium text-cyan-300 mb-1">الصافي (سعر الطلب)</label><input type="number" step="1" value={calcNetAmount(clientData.service_price, clientData.service_expenses)} readOnly className="w-full px-4 py-2 rounded-xl bg-slate-800/70 border border-cyan-700/40 text-cyan-200" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">المبلغ المدفوع</label><input name="amount_paid" type="number" step="1" value={clientData.amount_paid} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="." /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">حالة الطلب</label><input name="order_status" value={clientData.order_status} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">صفة العميل</label><input name="client_role" value={clientData.client_role} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">الموعد المقترح لتنفيذ الخدمة</label><input name="proposed_end_date" type="date" value={clientData.proposed_end_date || ''} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div className="flex items-center gap-2"><input name="tasaheel" type="checkbox" checked={clientData.tasaheel} onChange={handleClientChange} className="rounded" /><label className="text-sm text-slate-400">تساهيل</label></div>
          </div>
          <TimestampedNotesBlock
            label="ملاحظات"
            entries={clientData.notes_log}
            draftValue={clientNotesDraft}
            onDraftChange={setClientNotesDraft}
            onRemoveNote={handleClientNoteRemove}
            disabled={loading}
          />
        </div>

        <div className="space-y-4 border-t border-slate-600/50 pt-6">
          <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">بيانات المنشأة</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <AutoCompleteInput
                label="اسم المنشأة"
                name="establishment_name"
                value={minutesEstablishmentData.establishment_name}
                onChange={(val) => setMinutesEstablishmentData((p) => ({ ...p, establishment_name: val }))}
                onSearch={(q) => dataApi.getEstablishments(q, true)}
                onSelect={(e) => setMinutesEstablishmentData((p) => ({ ...p, establishment_name: e.establishment_name || '', address: e.address || '', neighborhood: e.neighborhood || '', establishment_status: e.establishment_status || '', owner_name: e.license_holder || '', license_number: e.license_number || '' }))}
                displayField="establishment_name"
                subField="address"
              />
            </div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">العنوان</label><input name="address" value={minutesEstablishmentData.address} onChange={handleMinutesEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><NeighborhoodSelect name="neighborhood" value={minutesEstablishmentData.neighborhood} onChange={handleMinutesEstablishmentChange} /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">حالة المنشأة</label><input name="establishment_status" value={minutesEstablishmentData.establishment_status} onChange={handleMinutesEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">اسم الصاحب</label><input name="owner_name" value={minutesEstablishmentData.owner_name} onChange={handleMinutesEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">الترخيص</label><input name="license_number" value={minutesEstablishmentData.license_number} onChange={handleMinutesEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">تاريخ ترك المدير في حالة الغلق</label><input name="director_leave_date" type="date" value={minutesEstablishmentData.director_leave_date || ''} onChange={handleMinutesEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
            <div className="flex items-center gap-2"><input name="register_tasaheel_manager" type="checkbox" checked={minutesEstablishmentData.register_tasaheel_manager} onChange={handleMinutesEstablishmentChange} className="rounded" /><label className="text-sm text-slate-400">هل ترغب في تسجيل مدير تساهيل ؟</label></div>
            <div><label className="block text-sm font-medium text-slate-400 mb-1">تاريخ المخالفة او المحضر</label><input name="violation_report_date" type="date" value={minutesEstablishmentData.violation_report_date || ''} onChange={handleMinutesEstablishmentChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
          </div>
          <div><label className="block text-sm font-medium text-slate-400 mb-1">تفاصيل المخالفة او المحضر</label><textarea name="violation_report_details" value={minutesEstablishmentData.violation_report_details} onChange={handleMinutesEstablishmentChange} rows={4} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" /></div>
        </div>

        <ReceiptNumberField
          className="border-t border-slate-600/50 pt-6 md:col-span-2"
          value={clientData.receipt_number}
          onChange={(v) => setClientData((p) => ({ ...p, receipt_number: v }))}
        />
        <div className="border-t border-slate-600/50 pt-6">
          <button type="submit" disabled={loading} className="w-full py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold disabled:opacity-50">
            التسجيل
          </button>
        </div>
      </form>
    </div>
  )

  const renderClientDataForm = () => (
    <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-6">
      {error && (
        <div className="mb-4 p-3 rounded-xl bg-red-500/20 border border-red-500/30 text-red-200 text-sm">{error}</div>
      )}
      {null}
      <form onSubmit={handleRegister} className="space-y-6">
        <div className="space-y-4">
          <h3 className="text-lg font-bold text-cyan-200 border-b border-cyan-500/30 pb-2">بيانات العميل</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <AutoCompleteInput
                label="اسم العميل"
                name="client_name"
                value={clientData.client_name}
                onChange={(val) => setClientData((p) => ({ ...p, client_name: val }))}
                onSearch={(q) => dataApi.getCustomers(q, true, branchFilter)}
                onSelect={(c) => setClientData((p) => ({ ...p, client_name: c.client_name || '', client_address: c.address || '', national_id: c.national_id || '', client_phone: c.phone || '', client_email: c.email || '', client_job: c.job || '', client_role: c.client_classification || '' }))}
                displayField="client_name"
                subField="phone"
                customerServiceHistory={{ phone: clientData.client_phone, nationalId: clientData.national_id, branch: branchFilter }}
                required
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-400 mb-1">وظيفة العميل</label>
              <input name="client_job" value={clientData.client_job} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-400 mb-1">عنوان العميل</label>
              <input name="client_address" value={clientData.client_address} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-400 mb-1">ايميل العميل</label>
              <input name="client_email" type="email" value={clientData.client_email} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-400 mb-1">الرقم القومي</label>
              <input name="national_id" value={clientData.national_id} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-400 mb-1">تليفون العميل<span className="text-red-500 text-xs mr-0.5">*</span></label>
              <input name="client_phone" value={clientData.client_phone} onChange={handleClientChange} required className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-400 mb-1">سعر الخدمة</label>
              <input name="service_price" type="number" step="1" value={clientData.service_price} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="." />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-400 mb-1">مصاريف الخدمة</label>
              <input name="service_expenses" type="number" step="1" value={clientData.service_expenses} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="." />
            </div>
            <div>
              <label className="block text-sm font-medium text-cyan-300 mb-1">الصافي (سعر الطلب)</label>
              <input type="number" step="1" value={calcNetAmount(clientData.service_price, clientData.service_expenses)} readOnly className="w-full px-4 py-2 rounded-xl bg-slate-800/70 border border-cyan-700/40 text-cyan-200" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-400 mb-1">المبلغ المدفوع</label>
              <input name="amount_paid" type="number" step="1" value={clientData.amount_paid} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" placeholder="." />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-400 mb-1">حالة الطلب</label>
              <input name="order_status" value={clientData.order_status} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-400 mb-1">صفة العميل</label>
              <input name="client_role" value={clientData.client_role} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-400 mb-1">الموعد المقترح لتنفيذ الخدمة</label>
              <input name="proposed_end_date" type="date" value={clientData.proposed_end_date || ''} onChange={handleClientChange} className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white" />
            </div>
            <div className="flex items-center gap-2">
              <input name="tasaheel" type="checkbox" checked={clientData.tasaheel} onChange={handleClientChange} className="rounded" />
              <label className="text-sm text-slate-400">تساهيل</label>
            </div>
          </div>
          <TimestampedNotesBlock
            label="ملاحظات"
            entries={clientData.notes_log}
            draftValue={clientNotesDraft}
            onDraftChange={setClientNotesDraft}
            onRemoveNote={handleClientNoteRemove}
            disabled={loading}
          />
        </div>
      </form>
    </div>
  )

  const innerContent = (
    <>
        <style>{`
          @page {
            size: A4;
            margin: 12mm;
          }
          @media print {
            body {
              background: #fff !important;
            }
            .print-hide {
              display: none !important;
            }
            .print-only {
              display: block !important;
            }
            .print-root,
            .print-root * {
              color: #111827 !important;
              background: transparent !important;
              border-color: #d1d5db !important;
              box-shadow: none !important;
            }
          }
        `}</style>
        <div className="flex items-center gap-4 mb-6">
          {selectedOption ? (
            <button
              type="button"
              onClick={handleBack}
              className="print-hide px-3 py-2 rounded-xl bg-slate-700/70 hover:bg-slate-600 text-slate-300 text-sm font-medium flex items-center gap-2"
            >
              <span aria-hidden>←</span>
              رجوع
            </button>
          ) : null}
          <h1 className="text-2xl font-bold text-white">استشارات قانونية</h1>
          {selectedRecord?.id ? (
            <button
              type="button"
              onClick={handlePrint}
              className="print-hide mr-auto px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium"
            >
              طباعة A4
            </button>
          ) : null}
          {selectedRecord?.id ? (
            <WhatsAppSendButton
              phone={clientData.client_phone}
              filename="legal-request.pdf"
              label="واتساب ملف الطلب"
              className="print-hide px-4 py-2 rounded-xl bg-green-600 hover:bg-green-500 text-white text-sm font-medium disabled:opacity-50"
              printSelector=".print-root"
            />
          ) : null}
        </div>

        {!selectedOption ? (
          <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-8 max-w-2xl">
            <h2 className="text-lg font-bold text-cyan-200 mb-4">اختر النموذج</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {visibleOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSelectedOption(opt)}
                  className="p-6 rounded-2xl border border-white/10 bg-slate-700/30 hover:bg-cyan-500/20 hover:border-cyan-500/40 text-white text-right font-medium transition-all"
                >
                  {opt.name}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="print-root grid grid-cols-1 lg:grid-cols-4 gap-6">
            <div className="print-hide lg:col-span-1 space-y-4">
              <div className="rounded-2xl bg-slate-800/50 border border-white/10 p-4 overflow-hidden">
                <h3 className="text-sm font-bold text-slate-300 mb-2">السجلات المحفوظة</h3>
                <div className="mb-2"><BranchFilter value={branchFilter} onChange={setBranchFilter} /></div>
                <p className="text-slate-500 text-xs mb-2">ابحث بالاسم، التليفون، الرقم القومي، أو اسم المنشأة</p>
                <div className="flex gap-2 mb-2 min-w-0 overflow-hidden">
                  <input type="text" value={recordsSearch} onChange={(e) => setRecordsSearch(e.target.value)} placeholder="بحث..." className="flex-1 min-w-0 w-0 px-3 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder-slate-500 text-sm focus:outline-none focus:border-cyan-500" />
                  <button type="button" onClick={handleRecordsSearch} className="px-3 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm shrink-0">بحث</button>
                  <button type="button" onClick={() => fetchSavedRecords('')} className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm shrink-0">عرض الكل</button>
                </div>
                <div className="max-h-64 overflow-y-auto space-y-1">
                  {fetchingRecords ? (
                    <p className="text-slate-500 text-sm py-2">جاري التحميل...</p>
                  ) : !hasSearched ? (
                    <p className="text-slate-500 text-sm py-4 text-center">اكتب للبحث أو اضغط عرض الكل</p>
                  ) : sortedRecords.length === 0 ? (
                    <p className="text-slate-500 text-sm py-2">لا توجد نتائج للبحث</p>
                  ) : (
                    sortedRecords.map((r) => (
                      <div key={r.id} onClick={() => setSelectedRecord(r)} className={`p-2 rounded-lg cursor-pointer text-sm transition-all ${selectedRecord?.id === r.id ? 'bg-cyan-500/20 border border-cyan-500/40' : 'bg-slate-700/30 hover:bg-slate-700/50 border border-transparent'}`}>
                        {r.client_data?.client_name || r.id?.slice(0, 8)}
                        <span className="text-slate-500 text-xs mr-1">({r.consultation_type || '-'})</span>
                      </div>
                    ))
                  )}
                </div>
                <div className="mb-2 mt-2">
                  <select value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} className="w-full border border-slate-600/50 bg-slate-700/50 text-white rounded-lg px-3 py-2 text-sm">
                    <option value="newest_first">من الأحدث للأقدم</option>
                    <option value="oldest_first">من الأقدم للأحدث</option>
                  </select>
                </div>
                <button type="button" onClick={clearForm} className="mt-2 w-full py-2 rounded-xl bg-slate-700/50 hover:bg-slate-600/50 text-slate-300 text-sm">تسجيل جديد</button>
              </div>
            </div>
            <div className="lg:col-span-3">
              {selectedOption?.id === 'minutes-violations'
                ? renderMinutesViolationsForm()
                : selectedOption?.id === 'legal-consultations-form'
                  ? renderLegalConsultationsForm()
                  : selectedOption?.id === 'syndicate-problems'
                    ? renderSyndicateProblemsForm()
                    : selectedOption?.id === 'company-formation'
                      ? renderCompanyFormationForm()
                      : renderClientDataForm()}
            </div>
          </div>
        )}
    </>
  )
  if (embedded) {
    return <div className="py-2">{innerContent}</div>
  }
  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900">
      <div className="max-w-7xl mx-auto px-6 py-6">
        {innerContent}
      </div>
    </div>
  )
}

export default LegalConsultations
