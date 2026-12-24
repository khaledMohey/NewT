const axios = require('axios')
const { v4: uuidv4 } = require('uuid')
const Store = require('electron-store')
const { pushExtendedSync, pullExtendedSync } = require('./syncExtended')
const { createPullPlanner } = require('./syncState')

class SyncEngine {
  constructor(db) {
    this.db = db
    this.planPull = createPullPlanner()
    this.store = new Store()
    let url = this.store.get('api_url') || process.env.API_URL || process.env.VITE_API_URL || 'http://127.0.0.1:8000'
    if (url && url.includes('localhost')) url = url.replace('localhost', '127.0.0.1')
    this.apiUrl = url
    this.authToken = this.store.get('auth_token', null)
    
    // Set default axios config
    if (this.authToken) {
      axios.defaults.headers.common['Authorization'] = `Bearer ${this.authToken}`
    }
  }

  setAuthToken(token) {
    this.authToken = token
    this.store.set('auth_token', token)
    if (token) {
      axios.defaults.headers.common['Authorization'] = `Bearer ${token}`
    } else {
      delete axios.defaults.headers.common['Authorization']
    }
  }

  setApiUrl(url) {
    if (url && typeof url === 'string' && url.trim()) {
      this.apiUrl = url.trim().replace(/\/+$/, '')
      this.store.set('api_url', this.apiUrl)
    }
  }

  getAuthToken() {
    return this.authToken
  }

  async checkOnline() {
    // Check if we can reach the API server (GET / returns 200)
    try {
      const https = require('https')
      const http = require('http')
      
      const apiUrl = new URL(this.apiUrl)
      const protocol = apiUrl.protocol === 'https:' ? https : http
      const port = apiUrl.port || (apiUrl.protocol === 'https:' ? 443 : 80)
      
      return new Promise((resolve) => {
        const req = protocol.request({
          hostname: apiUrl.hostname,
          port: port,
          path: '/',
          method: 'GET',
          timeout: 5000
        }, (res) => {
          resolve(res.statusCode < 500)
        })
        req.on('error', () => resolve(false))
        req.on('timeout', () => {
          req.destroy()
          resolve(false)
        })
        req.end()
      })
    } catch {
      return false
    }
  }

  async push() {
    if (!this.authToken) {
      return { success: false, error: 'لم يتم تسجيل الدخول' }
    }

    try {
      const pendingRecords = await this.db.getPendingSyncRecords()
      if (pendingRecords.length === 0) {
        return { success: true, message: 'لا توجد سجلات للمزامنة' }
      }

      const deviceId = await this.db.getDeviceId()
      
      // Format records for API
      const records = pendingRecords.map(record => ({
        id: record.id,
        username: record.username,
        password: record.password, // In production, this should be hashed
        role: record.role,
        is_active: record.is_active === true || record.is_active === 1,
        updated_at: record.updated_at,
      }))

      const response = await axios.post(`${this.apiUrl}/api/sync/push/`, {
        device_id: deviceId,
        records: records,
      })

      // Mark records as synced
      if (response.data.success) {
        for (const record of pendingRecords) {
          await this.db.markAsSynced(record.id)
        }
      }

      // Update sync log
      if (response.data.sync_timestamp) {
        await this.db.updateSyncStatus(deviceId, response.data.sync_timestamp)
      }

      return {
        success: true,
        created: response.data.created || 0,
        updated: response.data.updated || 0,
      }
    } catch (error) {
      return {
        success: false,
        error: error.response?.data?.error || error.message || 'فشلت عملية المزامنة',
      }
    }
  }

  async pull() {
    if (!this.authToken) {
      return { success: false, error: 'لم يتم تسجيل الدخول' }
    }

    try {
      const deviceId = await this.db.getDeviceId()
      const syncStatus = await this.db.getSyncStatus()
      
      const lastSyncTimestamp = syncStatus?.last_sync_timestamp || 
        new Date(0).toISOString()

      const response = await axios.post(`${this.apiUrl}/api/sync/pull/`, {
        device_id: deviceId,
        last_sync_timestamp: lastSyncTimestamp,
      })

      if (response.data.success && response.data.records) {
        // Update local database with pulled records
        for (const record of response.data.records) {
          await this.db.upsertEmployee({
            id: record.id,
            username: record.username,
            password: '', // Password not returned from server
            role: record.role,
            is_active: record.is_active,
            created_at: record.created_at,
            updated_at: record.updated_at,
          })
        }
      }

      // Update sync log
      if (response.data.sync_timestamp) {
        await this.db.updateSyncStatus(deviceId, response.data.sync_timestamp)
      }

      return {
        success: true,
        count: response.data.count || 0,
      }
    } catch (error) {
      return {
        success: false,
        error: error.response?.data?.error || error.message || 'فشلت عملية المزامنة',
      }
    }
  }

  async pushTreasurySync() {
    if (!this.authToken || !this.db) return { success: false, error: 'لم يتم تسجيل الدخول' }
    if (this.authToken === 'demo-offline') return { success: false, error: 'تسجيل دخول غير متصل - سجّل الخروج وسجّل الدخول من الباكند' }
    try {
      const pending = this.db.getTreasuryPendingSync()
      if (pending.length === 0) return { success: true, pushed: 0 }

      let pushed = 0
      let lastError = null
      for (const row of pending) {
        try {
          if (row.op === 'delete' && row.record_id) {
            const res = await axios.delete(`${this.apiUrl}/api/core/treasury/transactions/${row.record_id}/`, {
              headers: { Authorization: `Bearer ${this.authToken}` },
              timeout: 30000,
            })
            if (res.status === 200 || res.status === 204 || res.data?.success) {
              this.db.removeFromSyncQueue(row.id)
              pushed++
            }
          } else {
            const payload = row.payload ? JSON.parse(row.payload) : {}
            const url = `${this.apiUrl}/api/core/treasury/transactions/`
            const res = await axios.post(url, payload, {
              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.authToken}` },
              timeout: 90000,
            })
            if (res.status === 201 || res.data?.success) {
              this.db.removeFromSyncQueue(row.id)
              pushed++
            }
          }
        } catch (err) {
          lastError = err?.response?.data?.error || err?.message || 'خطأ في الإرسال'
          if (err?.response?.status === 400 && /موجود|duplicate|already/i.test(String(err?.response?.data?.error || ''))) {
            this.db.removeFromSyncQueue(row.id)
            pushed++
          }
          if (row.op === 'delete' && err?.response?.status === 404) {
            this.db.removeFromSyncQueue(row.id)
            pushed++
          }
        }
      }
      return { success: true, pushed, lastError: pushed < pending.length ? lastError : null }
    } catch (error) {
      let errMsg = error?.response?.data?.error || error?.response?.data?.detail || error?.message || 'فشل مزامنة الخزنة'
      if (error?.response?.status === 401) errMsg = 'انتهت الجلسة - سجّل الخروج ثم سجّل الدخول من الباكند'
      else if (error?.code === 'ECONNREFUSED') errMsg = 'لا يمكن الاتصال بالباكند - تأكد من تشغيل: cd tasaheel_backend && python manage.py runserver'
      else if (error?.code === 'ERR_NETWORK' || error?.code === 'ENOTFOUND') errMsg = 'لا يوجد اتصال بالإنترنت أو عنوان الباكند غير صحيح'
      else if (error?.code === 'ECONNABORTED' || error?.message?.includes('timeout')) errMsg = 'انتهت المهلة - حاول مرة أخرى'
      return { success: false, error: errMsg }
    }
  }

  async pushFinanceRequestSync() {
    if (!this.authToken || !this.db) return { success: false, error: 'لم يتم تسجيل الدخول' }
    if (this.authToken === 'demo-offline') return { success: false, error: 'تسجيل دخول غير متصل' }
    try {
      const pending = this.db.getFinanceRequestPendingSync()
      if (pending.length === 0) return { success: true, pushed: 0 }

      let pushed = 0
      let lastError = null
      for (const row of pending) {
        try {
          if (row.op === 'cancel') {
            const payload = row.payload ? JSON.parse(row.payload) : {}
            const mk = String(payload.module_key || '').trim()
            const rid = String(payload.request_id || '').trim()
            if (!mk || !rid) {
              this.db.removeFromSyncQueue(row.id)
              pushed++
              continue
            }
            const url = `${this.apiUrl}/api/core/finance/requests/${encodeURIComponent(mk)}/${encodeURIComponent(rid)}/`
            const res = await axios.delete(url, {
              headers: { Authorization: `Bearer ${this.authToken}` },
              timeout: 30000,
            })
            if (res.status === 200 || res.status === 204 || res.data?.success) {
              this.db.removeFromSyncQueue(row.id)
              pushed++
            }
            continue
          }
          const payload = row.payload ? JSON.parse(row.payload) : {}
          const url = `${this.apiUrl}/api/core/finance/requests/upsert/`
          const res = await axios.post(url, payload, {
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.authToken}` },
            timeout: 30000,
          })
          if (res.data?.success) {
            this.db.removeFromSyncQueue(row.id)
            pushed++
          }
        } catch (err) {
          lastError = err?.response?.data?.error || err?.message || 'خطأ في الإرسال'
          if (err?.response?.status === 400 && /موجود|duplicate|already/i.test(String(err?.response?.data?.error || ''))) {
            this.db.removeFromSyncQueue(row.id)
            pushed++
          }
          if (row.op === 'cancel' && err?.response?.status === 404) {
            this.db.removeFromSyncQueue(row.id)
            pushed++
          }
        }
      }
      return { success: true, pushed, lastError: pushed < pending.length ? lastError : null }
    } catch (error) {
      const errMsg = error?.response?.data?.error || error?.message || 'فشل مزامنة الطلبات المالية'
      return { success: false, error: errMsg }
    }
  }

  async pushFinanceRequestCancel(moduleKey, requestId) {
    if (!this.authToken || !this.db) return { success: false, error: 'لم يتم تسجيل الدخول' }
    if (this.authToken === 'demo-offline') return { success: false, error: 'تسجيل دخول غير متصل' }
    const mk = String(moduleKey || '').trim()
    const rid = String(requestId || '').trim()
    if (!mk || !rid) return { success: false, error: 'معرّف غير صالح' }
    try {
      const url = `${this.apiUrl}/api/core/finance/requests/${encodeURIComponent(mk)}/${encodeURIComponent(rid)}/`
      const res = await axios.delete(url, {
        headers: { Authorization: `Bearer ${this.authToken}` },
        timeout: 30000,
      })
      if (res.status === 200 || res.status === 204 || res.data?.success) {
        this.db._purgeFinanceRequestSyncQueue(mk, rid)
        return { success: true }
      }
      return { success: false, error: res.data?.error || 'فشل إلغاء الطلب على السيرفر' }
    } catch (err) {
      if (err?.response?.status === 404) {
        this.db._purgeFinanceRequestSyncQueue(mk, rid)
        return { success: true }
      }
      return { success: false, error: err?.response?.data?.error || err?.message || 'فشل إلغاء الطلب على السيرفر' }
    }
  }

  /** دفع صفوف sync_queue الأساسية: العملاء، المنشآت، تراخيص الصيدليات، مدفوعات العملاء */
  async pushCoreSync() {
    if (!this.authToken || !this.db) return { success: false, error: 'لم يتم تسجيل الدخول' }
    if (this.authToken === 'demo-offline') return { success: false, error: 'تسجيل دخول غير متصل' }
    const rows = this.db.getSyncQueueCoreRows()
    if (rows.length === 0) return { success: true, pushed: 0 }
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${this.authToken}` }
    let pushed = 0
    let lastError = null
    for (const row of rows) {
      try {
        const payload = row.payload ? JSON.parse(row.payload) : {}
        if (row.tbl === 'customers') {
          if (row.op === 'insert') {
            const res = await axios.post(`${this.apiUrl}/api/core/customers/create/`, payload, { headers, timeout: 30000 })
            if (res.status === 201 || res.data?.success) { this.db.removeFromSyncQueue(row.id); pushed++ }
          } else if (row.op === 'update' && row.record_id) {
            const res = await axios.put(`${this.apiUrl}/api/core/customers/${row.record_id}/`, payload, { headers, timeout: 30000 })
            if (res.status === 200 || res.data?.success !== false) { this.db.removeFromSyncQueue(row.id); pushed++ }
          } else if (row.op === 'delete' && row.record_id) {
            const res = await axios.delete(`${this.apiUrl}/api/core/customers/${row.record_id}/delete/`, { headers, timeout: 30000 })
            if (res.status in { 200: 1, 204: 1 }) { this.db.removeFromSyncQueue(row.id); pushed++ }
          }
        } else if (row.tbl === 'establishments') {
          if (row.op === 'insert') {
            const res = await axios.post(`${this.apiUrl}/api/core/establishments/create/`, payload, { headers, timeout: 30000 })
            if (res.status === 201 || res.data?.success) { this.db.removeFromSyncQueue(row.id); pushed++ }
          } else if (row.op === 'update' && row.record_id) {
            const res = await axios.put(`${this.apiUrl}/api/core/establishments/${row.record_id}/`, payload, { headers, timeout: 30000 })
            if (res.status === 200 || res.data?.success !== false) { this.db.removeFromSyncQueue(row.id); pushed++ }
          } else if (row.op === 'delete' && row.record_id) {
            const res = await axios.delete(`${this.apiUrl}/api/core/establishments/${row.record_id}/delete/`, { headers, timeout: 30000 })
            if (res.status in { 200: 1, 204: 1 }) { this.db.removeFromSyncQueue(row.id); pushed++ }
          }
        } else if (row.tbl === 'pharmacy_licenses') {
          if (row.op === 'insert') {
            const res = await axios.post(`${this.apiUrl}/api/core/pharmacy-licenses/create/`, payload, { headers, timeout: 30000 })
            if (res.status === 201 || res.data?.success) { this.db.removeFromSyncQueue(row.id); pushed++ }
          } else if (row.op === 'update' && row.record_id) {
            const res = await axios.put(`${this.apiUrl}/api/core/pharmacy-licenses/${row.record_id}/`, payload, { headers, timeout: 30000 })
            if (res.status === 200 || res.data?.success !== false) { this.db.removeFromSyncQueue(row.id); pushed++ }
          }
        } else if (row.tbl === 'customer_payments' && row.op === 'insert' && payload.customer_id) {
          const res = await axios.post(`${this.apiUrl}/api/core/customers/${payload.customer_id}/payments/add/`, { amount: payload.amount, details: payload.details || '' }, { headers, timeout: 30000 })
          if (res.data?.success) { this.db.removeFromSyncQueue(row.id); pushed++ }
        }
      } catch (err) {
        lastError = err?.response?.data?.error || err?.message || 'خطأ في الإرسال'
        if (err?.response?.status === 400 && /موجود|duplicate|already/i.test(String(err?.response?.data?.error || ''))) {
          this.db.removeFromSyncQueue(row.id)
          pushed++
        }
      }
    }
    return { success: true, pushed, lastError: pushed < rows.length ? lastError : null }
  }

  /** سحب بيانات أساسية من السيرفر وتطبيقها محلياً */
  async pushInventorySync() {
    if (!this.authToken || !this.db) return { success: false, error: 'لم يتم تسجيل الدخول' }
    if (this.authToken === 'demo-offline') return { success: false, error: 'تسجيل دخول غير متصل' }
    const pending = this.db.getInventoryPendingSync ? this.db.getInventoryPendingSync() : []
    if (!pending.length) return { success: true, pushed: 0 }
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${this.authToken}` }
    let pushed = 0
    let lastError = null
    for (const row of pending) {
      try {
        const payload = row.payload ? JSON.parse(row.payload) : {}
        if (row.tbl === 'inventory_products') {
          const res = await axios.post(`${this.apiUrl}/api/core/inventory/products/create/`, payload, { headers, timeout: 30000 })
          if (res.status === 201 || res.data?.success) {
            this.db.removeFromSyncQueue(row.id)
            pushed++
          }
        } else if (row.tbl === 'inventory_lots') {
          const res = await axios.post(`${this.apiUrl}/api/core/inventory/lots/create/`, payload, { headers, timeout: 30000 })
          if (res.status === 201 || res.data?.success) {
            this.db.removeFromSyncQueue(row.id)
            pushed++
          }
        } else if (row.tbl === 'inventory_lots_update') {
          const res = await axios.post(`${this.apiUrl}/api/core/inventory/lots/update/`, payload, { headers, timeout: 30000 })
          if (res.status === 200 || res.data?.success) {
            this.db.removeFromSyncQueue(row.id)
            pushed++
          }
        } else if (row.tbl === 'inventory_products_delete') {
          const res = await axios.post(`${this.apiUrl}/api/core/inventory/products/delete/`, payload, { headers, timeout: 30000 })
          if (res.status === 200 || res.data?.success) {
            this.db.removeFromSyncQueue(row.id)
            pushed++
          }
        } else if (row.tbl === 'inventory_lots_delete') {
          const res = await axios.post(`${this.apiUrl}/api/core/inventory/lots/delete/`, payload, { headers, timeout: 30000 })
          if (res.status === 200 || res.data?.success) {
            this.db.removeFromSyncQueue(row.id)
            pushed++
          }
        } else if (row.tbl === 'inventory_sales_pending') {
          const body = {
            id: payload.id,
            lines: (payload.lines || []).map((ln) => ({
              product_id: ln.product_id,
              qty: ln.qty,
              unit_sale_price: ln.unit_sale_price,
            })),
            payment_method: payload.payment_method || 'cash',
            notes: payload.notes || '',
            sale_date: payload.sale_date || '',
            branch: payload.branch,
          }
          const res = await axios.post(`${this.apiUrl}/api/core/inventory/sales/pending/`, body, { headers, timeout: 30000 })
          if (res.status === 201 || res.data?.success) {
            this.db.removeFromSyncQueue(row.id)
            pushed++
          }
        }
      } catch (err) {
        lastError = err?.response?.data?.error || err?.message || 'خطأ في مزامنة المخزن'
        if (err?.response?.status === 400 && /موجود|duplicate|already/i.test(String(err?.response?.data?.error || ''))) {
          this.db.removeFromSyncQueue(row.id)
          pushed++
        }
      }
    }
    return { success: true, pushed, lastError: pushed < pending.length ? lastError : null }
  }

  async pullInventorySync() {
    if (!this.authToken || !this.db || !this.db.applyFromServerInventoryFull) return { success: false, error: 'لم يتم تسجيل الدخول' }
    try {
      const res = await axios.get(`${this.apiUrl}/api/core/inventory/full-pull/`, {
        params: { branch: '' },
        headers: { Authorization: `Bearer ${this.authToken}` },
        timeout: 120000,
      })
      if (res.data && typeof res.data === 'object') {
        this.db.applyFromServerInventoryFull(res.data)
      }
      return { success: true, count: (res.data?.products || []).length }
    } catch (error) {
      let errMsg = error?.response?.data?.error || error?.message || 'فشل جلب بيانات المخزن'
      if (error?.response?.status === 401) errMsg = 'انتهت الجلسة - سجّل الخروج ثم سجّل الدخول من الباكند'
      return { success: false, error: errMsg }
    }
  }

  async pullCoreSync(wants = () => true) {
    if (!this.authToken || !this.db) return { success: false, error: 'لم يتم تسجيل الدخول' }
    const BATCH = 5000
    const opts = { headers: { Authorization: `Bearer ${this.authToken}` }, timeout: 60000 }
    try {
      let allCustomers = []
      let offset = 0
      let custBatch = []
      if (wants('customers')) {
        do {
          const r = await axios.get(`${this.apiUrl}/api/core/customers/`, { params: { limit: BATCH, offset }, ...opts })
          custBatch = r?.data?.items || []
          allCustomers = allCustomers.concat(custBatch)
          offset += BATCH
        } while (custBatch.length === BATCH)
      }
      const get = (group, path) => (wants(group) ? axios.get(`${this.apiUrl}${path}`, { params: {} }, opts) : null)
      const [establishmentsRes, pharmacyRes, financeRes] = await Promise.all([
        get('establishments', '/api/core/establishments/'),
        get('licenses', '/api/core/pharmacy-licenses/'),
        get('finance', '/api/core/finance/requests/'),
      ])
      const establishments = Array.isArray(establishmentsRes?.data) ? establishmentsRes.data : []
      const pharmacyLicenses = Array.isArray(pharmacyRes?.data) ? pharmacyRes.data : []
      const financeRequests = Array.isArray(financeRes?.data) ? financeRes.data : []
      this.db.applyFromServerCustomers(allCustomers)
      this.db.applyFromServerEstablishments(establishments)
      this.db.applyFromServerPharmacyLicenses(pharmacyLicenses)
      this.db.applyFromServerFinanceRequests(financeRequests)
      return { success: true, count: allCustomers.length + establishments.length + pharmacyLicenses.length + financeRequests.length }
    } catch (error) {
      let errMsg = error?.response?.data?.error || error?.message || 'فشل جلب البيانات'
      if (error?.response?.status === 401) errMsg = 'انتهت الجلسة - سجّل الخروج ثم سجّل الدخول من الباكند'
      return { success: false, error: errMsg }
    }
  }

  /** The account list is tiny and has no change tracking, so it is fetched every cycle. */
  async pullPaymentAccounts() {
    if (!this.authToken || !this.db) return { success: false, error: 'لم يتم تسجيل الدخول' }
    try {
      const res = await axios.get(`${this.apiUrl}/api/core/payment-accounts/`, {
        headers: { Authorization: `Bearer ${this.authToken}` }, timeout: 15000,
      })
      this.db.savePaymentAccounts(res.data)
      return { success: true }
    } catch (error) {
      return { success: false, error: error?.response?.data?.error || error?.message || 'فشل جلب الحسابات' }
    }
  }

  async pullTreasurySync() {
    if (!this.authToken || !this.db) return { success: false, error: 'لم يتم تسجيل الدخول' }
    const BATCH_SIZE = 5000
    const REQUEST_TIMEOUT = 90000
    try {
      let allRecords = []
      let offset = 0
      let batch
      do {
        const res = await axios.get(`${this.apiUrl}/api/core/treasury/transactions/`, {
          params: { branch: '', limit: BATCH_SIZE, offset },
          headers: { Authorization: `Bearer ${this.authToken}` },
          timeout: REQUEST_TIMEOUT,
        })
        batch = Array.isArray(res?.data) ? res.data : []
        allRecords = allRecords.concat(batch)
        offset += BATCH_SIZE
      } while (batch.length === BATCH_SIZE)
      this.db.upsertTreasuryFromBackend(allRecords)
      return { success: true, count: allRecords.length }
    } catch (error) {
      let errMsg = error?.response?.data?.error || error?.message || 'فشل جلب بيانات الخزنة'
      if (error?.response?.status === 401) errMsg = 'انتهت الجلسة - سجّل الخروج ثم سجّل الدخول من الباكند'
      else if (error?.code === 'ECONNREFUSED') errMsg = 'لا يمكن الاتصال بالباكند - تأكد من تشغيل السيرفر'
      else if (error?.code === 'ECONNABORTED' || error?.message?.includes('timeout')) errMsg = 'انتهت المهلة - حاول مرة أخرى أو قلّل عدد الحركات في الخزنة'
      return { success: false, error: errMsg }
    }
  }

  /** مزامنة خطوة بخطوة مع إفساح المجال لحلقة الأحداث (لا تجمّد الواجهة). */
  /** Ask the server what changed, before pushing anything. */
  async _planCycle(force) {
    return this.planPull({
      key: `${this.apiUrl}|${this.authToken}`,
      hasPendingWrites: (this.db.getPendingOfflineCount?.() ?? 1) > 0,
      force,
      fetchState: async (cursor) => {
        const res = await axios.get(`${this.apiUrl}/api/sync/changes/`, {
          params: cursor == null ? {} : { cursor }, timeout: 15000,
        })
        return res.data
      },
    })
  }

  async syncStepByStep(onProgress, { force = false } = {}) {
    const yieldLoop = () => new Promise((r) => setImmediate(r))
    const plan = await this._planCycle(force)
    const unchanged = { success: true, count: 0, skipped: true }
    const coreGroups = ['customers', 'establishments', 'licenses', 'finance']
    const when = (groups, run) => () => (groups.some(plan.wants) ? run() : unchanged)
    const steps = [
      { id: 'push_queue', label: 'رفع الطابور', run: () => this.push() },
      { id: 'pull_queue', label: 'سحب التحديثات', run: () => this.pull() },
      { id: 'push_finance', label: 'رفع طلبات المالية', run: () => this.pushFinanceRequestSync() },
      { id: 'pull_accounts', label: 'سحب الحسابات', run: () => this.pullPaymentAccounts() },
      { id: 'push_treasury', label: 'رفع الخزنة', run: () => this.pushTreasurySync() },
      { id: 'pull_treasury', label: 'سحب الخزنة', run: when(['treasury'], () => this.pullTreasurySync()), treasury: true },
      { id: 'push_core', label: 'رفع العملاء والمنشآت', run: () => this.pushCoreSync() },
      { id: 'pull_core', label: 'سحب العملاء والمنشآت', run: when(coreGroups, () => this.pullCoreSync(plan.wants)) },
      { id: 'push_inventory', label: 'رفع المخزون', run: () => this.pushInventorySync() },
      { id: 'pull_inventory', label: 'سحب المخزون', run: when(['inventory'], () => this.pullInventorySync()) },
      { id: 'push_extended', label: 'رفع السجلات الإضافية', run: () => pushExtendedSync(axios, this.apiUrl, this.authToken, this.db) },
      { id: 'pull_extended', label: 'سحب السجلات الإضافية', run: when(['extended'], () => pullExtendedSync(axios, this.apiUrl, this.authToken, this.db)) },
    ]
    const results = {}
    const total = steps.length
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i]
      if (onProgress) {
        onProgress({ phase: 'running', step: step.id, label: step.label, current: i + 1, total })
      }
      await yieldLoop()
      try {
        results[step.id] = await step.run()
      } catch (err) {
        results[step.id] = { success: false, error: err?.message || String(err) }
      }
      if (onProgress) {
        onProgress({
          phase: 'step_done',
          step: step.id,
          label: step.label,
          current: i + 1,
          total,
          ok: results[step.id]?.success !== false,
          treasury: !!step.treasury,
        })
      }
      await yieldLoop()
    }
    const pulls = ['pull_treasury', 'pull_core', 'pull_inventory', 'pull_extended']
    if (pulls.every((id) => results[id]?.success !== false && results[id]?.complete !== false)) plan.commit()
    return results
  }

  async sync() {
    const pushResult = await this.push()
    const pullResult = await this.pull()
    const financeRequestPush = await this.pushFinanceRequestSync()
    await this.pullPaymentAccounts()
    const treasuryPush = await this.pushTreasurySync()
    const treasuryPull = await this.pullTreasurySync()
    const corePush = await this.pushCoreSync()
    const corePull = await this.pullCoreSync()
    const inventoryPush = await this.pushInventorySync()
    const inventoryPull = await this.pullInventorySync()
    const extendedPush = await pushExtendedSync(axios, this.apiUrl, this.authToken, this.db)
    const extendedPull = await pullExtendedSync(axios, this.apiUrl, this.authToken, this.db)

    return {
      push: pushResult,
      pull: pullResult,
      financeRequest: { push: financeRequestPush },
      treasury: { push: treasuryPush, pull: treasuryPull },
      core: { push: corePush, pull: corePull },
      inventory: { push: inventoryPush, pull: inventoryPull },
      extended: { push: extendedPush, pull: extendedPull },
    }
  }
}

module.exports = SyncEngine
