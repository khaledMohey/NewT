require('dotenv').config({ path: require('path').join(__dirname, '../.env') })
const { app, BrowserWindow, ipcMain } = require('electron')
const path = require('path')
const Database = require('./database')
const SyncEngine = require('./sync')

const safeLog = (fn, ...args) => { try { fn(...args) } catch (e) {} }

let mainWindow
let db
let syncEngine
let apiOnline = true
let syncInProgress = false

const SYNC_INTERVAL_MS = 5 * 60 * 1000
const CONNECTION_CHECK_MS = 30 * 1000

function notifyConnectionChanged(online) {
  if (mainWindow?.webContents && !mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send('connection:changed', { online: !!online })
  }
}

function emitSyncProgress(payload) {
  if (mainWindow?.webContents && !mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send('sync:progress', payload || {})
  }
}

async function runFullSync({ force = false } = {}) {
  if (syncInProgress) return { success: false, skipped: true }
  syncInProgress = true
  emitSyncProgress({ phase: 'start' })
  const results = { success: false }
  try {
    if (db?.sqliteOnlyMode) {
      await db._syncOfflineToPg().catch((e) => safeLog(console.error, 'DB sync:', e))
    }
    if (syncEngine && apiOnline) {
      const syncRes = await syncEngine.syncStepByStep((p) => {
        emitSyncProgress(p)
        if (p.phase === 'step_done' && p.treasury && p.ok !== false) {
          mainWindow?.webContents?.send('treasury:synced')
        }
      }, { force })
      if (syncRes?.pull_treasury?.success && mainWindow?.webContents) {
        mainWindow.webContents.send('treasury:synced')
      }
      results.success = true
      results.sync = syncRes
      emitSyncProgress({ phase: 'done' })
    } else if (!syncEngine) {
      results.success = false
    } else {
      results.success = true
      results.offline = true
    }
  } catch (error) {
    safeLog(console.error, 'Sync error:', error)
    results.error = error?.message || String(error)
  } finally {
    syncInProgress = false
  }
  return results
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
    },
    icon: path.join(__dirname, '../public/tasheel-logo.png'),
    show: false, // Don't show until ready
  })

  const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged

  if (isDev) {
    const ports = [5173, 5174, 5175, 5176]
    const tryLoad = async (i = 0) => {
      const port = ports[i] || 5173
      const url = `http://localhost:${port}`
      safeLog(console.log, `Loading: ${url}`)
      try {
        await mainWindow.loadURL(url)
        safeLog(console.log, `Successfully loaded: ${url}`)
      } catch (e) {
        if (i < ports.length - 1) return tryLoad(i + 1)
        safeLog(console.error, `Failed to load ${url}:`, e.message)
        mainWindow.loadURL('data:text/html,<h1>Vite غير شغال</h1><p>شغّل: npm run dev:react</p>')
      }
      mainWindow.show()
      if (isDev) mainWindow.webContents.openDevTools()
    }
    tryLoad().catch(() => mainWindow.show())
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'))
    mainWindow.show()
  }

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

let dbInitFailed = false
app.whenReady().then(async () => {
  try {
    const sqlitePath = path.join(app.getPath('userData'), 'tasaheel-offline.db')
    db = new Database(sqlitePath)
    await db.init()
    safeLog(console.log, 'Database initialized successfully')
  } catch (error) {
    safeLog(console.error, 'Database initialization error:', error)
    dbInitFailed = true
    db = null
  }
  
  try {
    syncEngine = db ? new SyncEngine(db) : null
    safeLog(console.log, 'Sync engine initialized')
    
    // مزامنة دورية كل 5 دقائق + مراقبة اتصال API
    const runSync = async () => {
      if (syncInProgress) return
      try {
        if (syncEngine) {
          const online = await syncEngine.checkOnline()
          const was = apiOnline
          apiOnline = !!online
          if (was !== apiOnline) notifyConnectionChanged(apiOnline)
          if (apiOnline && was === false) {
            await runFullSync()
            return
          }
        }
        if (apiOnline) await runFullSync()
      } catch (error) { safeLog(console.error, 'Sync error:', error) }
    }

    const monitorConnection = async () => {
      if (!syncEngine || syncInProgress) return
      try {
        const online = await syncEngine.checkOnline()
        const was = apiOnline
        apiOnline = !!online
        if (was !== apiOnline) {
          notifyConnectionChanged(apiOnline)
          if (apiOnline) await runFullSync()
        }
      } catch (_) {}
    }

    if (db || syncEngine) {
      setInterval(runSync, SYNC_INTERVAL_MS)
      setInterval(monitorConnection, CONNECTION_CHECK_MS)
      setTimeout(runSync, 3000)
      setTimeout(monitorConnection, 1500)
    }
  } catch (error) {
    safeLog(console.error, 'Sync engine initialization error:', error)
  }

  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', async () => {
  if (db) {
    await db.close()
  }
})

// IPC Handlers
ipcMain.handle('app:dbInitFailed', () => dbInitFailed)
ipcMain.handle('app:printPage', async () => {
  if (!mainWindow || !mainWindow.webContents) return { success: false, error: 'Window unavailable' }
  try {
    const ok = await new Promise((resolve) => {
      mainWindow.webContents.print(
        {
          silent: false,
          printBackground: true,
          margins: { marginType: 'printableArea' },
        },
        (success) => resolve(!!success)
      )
    })
    return ok ? { success: true } : { success: false, error: 'Print cancelled' }
  } catch (error) {
    return { success: false, error: error?.message || 'Print failed' }
  }
})

ipcMain.handle('db:init', async () => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    await db.init()
    dbInitFailed = false
    return { success: true }
  } catch (error) {
    dbInitFailed = true
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:getEmployees', async () => {
  if (!db) return []
  try {
    return await db.getEmployees()
  } catch (error) {
    safeLog(console.error, 'Error getting employees:', error)
    return []
  }
})

ipcMain.handle('db:createEmployee', async (event, employeeData) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.createEmployee(employeeData)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:updateEmployee', async (event, id, employeeData) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.updateEmployee(id, employeeData)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:deleteEmployee', async (event, id) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.deleteEmployee(id)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:getSyncStatus', async () => {
  if (!db) return null
  try {
    return await db.getSyncStatus()
  } catch (error) {
    return null
  }
})

ipcMain.handle('db:getPendingOfflineCount', () => db?.getPendingOfflineCount?.() ?? 0)
ipcMain.handle('db:isDbConnected', () => apiOnline)
ipcMain.handle('db:getApiOnline', () => apiOnline)
ipcMain.handle('db:syncOfflineNow', async () => {
  if (!db) return { success: false }
  try {
    await db._syncOfflineToPg()
    return { success: true }
  } catch (e) {
    return { success: false, error: e.message }
  }
})

ipcMain.handle('sync:push', async () => {
  if (!syncEngine) return { success: false, error: 'Sync unavailable' }
  return await syncEngine.push()
})

ipcMain.handle('sync:pull', async () => {
  if (!syncEngine) return { success: false, error: 'Sync unavailable' }
  return await syncEngine.pull()
})

ipcMain.handle('sync:isOnline', async () => {
  return !!apiOnline
})

ipcMain.handle('sync:treasuryNow', async () => {
  if (!syncEngine) return { success: false, error: 'Sync unavailable' }
  const pushR = await syncEngine.pushTreasurySync()
  if (!pushR.success) return { success: false, error: pushR.error }
  const pullR = await syncEngine.pullTreasurySync()
  if (mainWindow?.webContents && pullR.success) mainWindow.webContents.send('treasury:synced')
  return { success: pullR.success, push: pushR, pull: pullR, error: pullR.success ? null : pullR.error }
})

ipcMain.handle('sync:full', async () => {
  if (syncEngine) apiOnline = await syncEngine.checkOnline()
  return runFullSync({ force: true }) // the user asked: download everything
})

ipcMain.handle('auth:setToken', (event, token) => {
  if (syncEngine) syncEngine.setAuthToken(token)
})

ipcMain.handle('auth:setSyncApiUrl', (event, url) => {
  if (syncEngine && url) syncEngine.setApiUrl(url)
})

ipcMain.handle('auth:getToken', () => {
  return syncEngine ? syncEngine.getAuthToken() : null
})

// Customers
ipcMain.handle('db:getCustomers', async (event, searchQuery, searchByName, branchFilter, limit, offset) => {
  if (!db) return { items: [], total: 0 }
  try {
    return await db.getCustomers(searchQuery || '', searchByName || false, branchFilter || null, limit ?? 150, offset ?? 0)
  } catch (error) {
    safeLog(console.error, 'Error getting customers:', error)
    return { items: [], total: 0 }
  }
})

ipcMain.handle('db:getCustomerById', async (event, id) => {
  if (!db) return null
  try {
    return await db.getCustomerById(id)
  } catch (error) {
    return null
  }
})

ipcMain.handle('db:createCustomer', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.createCustomer(data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:updateCustomer', async (event, id, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.updateCustomer(id, data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:addCustomerPayment', async (event, customerId, amount, details, userContext) => {
  try {
    return await db.addCustomerPayment(customerId, amount, details || '', userContext)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:getCustomerPayments', async (event, customerId) => {
  try {
    return await db.getCustomerPayments(customerId)
  } catch (error) {
    return []
  }
})

ipcMain.handle('db:deleteCustomer', async (event, id) => {
  try {
    return await db.deleteCustomer(id)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

// Establishments
ipcMain.handle('db:getEstablishmentTypes', async () => {
  try {
    return await db.getEstablishmentTypes()
  } catch (error) {
    return ['صيدليات عامة', 'صيدليات مستشفيات', 'مخازن', 'اخرى']
  }
})

ipcMain.handle('db:addEstablishmentType', async (event, name) => {
  try {
    return await db.addEstablishmentType(name)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:deleteEstablishmentType', async (event, name) => {
  try {
    return await db.deleteEstablishmentType(name)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:updateEstablishmentTypesOrder', async (event, orderedNames) => {
  try {
    return await db.updateEstablishmentTypesOrder(orderedNames)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:getEstablishments', async (event, searchQuery, searchByName, branchFilter) => {
  try {
    return await db.getEstablishments(searchQuery || '', searchByName || false, branchFilter)
  } catch (error) {
    return []
  }
})

ipcMain.handle('db:getEstablishmentById', async (event, id) => {
  try {
    return await db.getEstablishmentById(id)
  } catch (error) {
    return null
  }
})

ipcMain.handle('db:createEstablishment', async (event, data) => {
  try {
    return await db.createEstablishment(data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:updateEstablishment', async (event, id, data) => {
  try {
    return await db.updateEstablishment(id, data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:deleteEstablishment', async (event, id) => {
  try {
    return await db.deleteEstablishment(id)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

// Pharmacy Licenses
ipcMain.handle('db:getPharmacyLicenseTypes', async () => {
  try {
    return await db.getPharmacyLicenseTypes()
  } catch (error) {
    return ['صيدلية عامة', 'صيدلية خاصة بمستشفى', 'مخازن', 'عيادة خاصة', 'عيادة تخصصية', 'مركز طبي متخصص', 'مستشفى']
  }
})

ipcMain.handle('db:addPharmacyLicenseType', async (event, name) => {
  try {
    return await db.addPharmacyLicenseType(name)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:deletePharmacyLicenseType', async (event, name) => {
  try {
    return await db.deletePharmacyLicenseType(name)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:updatePharmacyLicenseTypesOrder', async (event, orderedNames) => {
  try {
    return await db.updatePharmacyLicenseTypesOrder(orderedNames)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:getPharmacyLicenseByEstablishmentId', async (event, id) => {
  try {
    return await db.getPharmacyLicenseByEstablishmentId(id)
  } catch (error) {
    return null
  }
})

ipcMain.handle('db:getPharmacyLicenseById', async (event, id) => {
  try {
    return await db.getPharmacyLicenseById(id)
  } catch (error) {
    return null
  }
})

ipcMain.handle('db:createPharmacyLicense', async (event, data) => {
  try {
    return await db.createPharmacyLicense(data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:updatePharmacyLicense', async (event, id, data) => {
  try {
    return await db.updatePharmacyLicense(id, data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:deletePharmacyLicensePermanent', async (event, id) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.deletePharmacyLicensePermanent(id)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

// Pharmacy Marketing Sale
ipcMain.handle('db:getPharmacyMarketingSales', async (event, search, branchFilter) => {
  if (!db) return []
  try {
    return await db.getPharmacyMarketingSales(search || '', branchFilter)
  } catch (error) {
    return []
  }
})

ipcMain.handle('db:getPharmacyMarketingSaleById', async (event, id) => {
  if (!db) return null
  try {
    return await db.getPharmacyMarketingSaleById(id)
  } catch (error) {
    return null
  }
})

ipcMain.handle('db:createPharmacyMarketingSale', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.createPharmacyMarketingSale(data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:updatePharmacyMarketingSale', async (event, id, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.updatePharmacyMarketingSale(id, data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

// Preliminary Inspection Sale
ipcMain.handle('db:getPreliminaryInspections', async (event, search, branchFilter) => {
  if (!db) return []
  try {
    return await db.getPreliminaryInspections(search || '', branchFilter)
  } catch (error) {
    return []
  }
})

ipcMain.handle('db:getPreliminaryInspectionById', async (event, id) => {
  if (!db) return null
  try {
    return await db.getPreliminaryInspectionById(id)
  } catch (error) {
    return null
  }
})

ipcMain.handle('db:createPreliminaryInspection', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.createPreliminaryInspection(data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:updatePreliminaryInspection', async (event, id, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.updatePreliminaryInspection(id, data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

// Licensed Warehouse Marketing
ipcMain.handle('db:getLicensedWarehouseMarketings', async (event, search, branchFilter) => {
  if (!db) return []
  try {
    return await db.getLicensedWarehouseMarketings(search || '', branchFilter)
  } catch (error) {
    return []
  }
})

ipcMain.handle('db:getLicensedWarehouseMarketingById', async (event, id) => {
  if (!db) return null
  try {
    return await db.getLicensedWarehouseMarketingById(id)
  } catch (error) {
    return null
  }
})

ipcMain.handle('db:createLicensedWarehouseMarketing', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.createLicensedWarehouseMarketing(data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:updateLicensedWarehouseMarketing', async (event, id, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.updateLicensedWarehouseMarketing(id, data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

// Place Warehouse Marketing
ipcMain.handle('db:getPlaceWarehouseMarketings', async (event, search, branchFilter) => {
  if (!db) return []
  try {
    return await db.getPlaceWarehouseMarketings(search || '', branchFilter)
  } catch (error) {
    return []
  }
})

ipcMain.handle('db:getPlaceWarehouseMarketingById', async (event, id) => {
  if (!db) return null
  try {
    return await db.getPlaceWarehouseMarketingById(id)
  } catch (error) {
    return null
  }
})

ipcMain.handle('db:createPlaceWarehouseMarketing', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.createPlaceWarehouseMarketing(data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:updatePlaceWarehouseMarketing', async (event, id, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.updatePlaceWarehouseMarketing(id, data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:getClinicMedicalCenterMarketings', async (event, search, branchFilter) => {
  if (!db) return []
  try { return await db.getClinicMedicalCenterMarketings(search || '', branchFilter) } catch { return [] }
})
ipcMain.handle('db:getClinicMedicalCenterMarketingById', async (event, id) => {
  if (!db) return null
  try { return await db.getClinicMedicalCenterMarketingById(id) } catch { return null }
})
ipcMain.handle('db:createClinicMedicalCenterMarketing', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try { return await db.createClinicMedicalCenterMarketing(data) } catch (e) { return { success: false, error: e.message } }
})
ipcMain.handle('db:updateClinicMedicalCenterMarketing', async (event, id, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try { return await db.updateClinicMedicalCenterMarketing(id, data) } catch (e) { return { success: false, error: e.message } }
})

// Pharmacist Registration
ipcMain.handle('db:getPharmacistRegistrations', async (event, search, branchFilter) => {
  if (!db) return []
  try {
    return await db.getPharmacistRegistrations(search || '', branchFilter)
  } catch (error) {
    return []
  }
})

ipcMain.handle('db:getPharmacistRegistrationById', async (event, id) => {
  if (!db) return null
  try {
    return await db.getPharmacistRegistrationById(id)
  } catch (error) {
    return null
  }
})

ipcMain.handle('db:createPharmacistRegistration', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.createPharmacistRegistration(data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:updatePharmacistRegistration', async (event, id, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.updatePharmacistRegistration(id, data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

// Engineering Drawing Request
ipcMain.handle('db:getEngineeringDrawingRequests', async (event, search, branchFilter) => {
  if (!db) return []
  try {
    return await db.getEngineeringDrawingRequests(search || '', branchFilter)
  } catch (error) {
    return []
  }
})

ipcMain.handle('db:getEngineeringDrawingRequestById', async (event, id) => {
  if (!db) return null
  try {
    return await db.getEngineeringDrawingRequestById(id)
  } catch (error) {
    return null
  }
})

ipcMain.handle('db:createEngineeringDrawingRequest', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.createEngineeringDrawingRequest(data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:updateEngineeringDrawingRequest', async (event, id, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.updateEngineeringDrawingRequest(id, data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

// Employee Accounts
ipcMain.handle('db:getEmployeeAccountProfiles', async (event, search, branchFilter) => {
  if (!db) return []
  try {
    return await db.getEmployeeAccountProfiles(search || '', branchFilter)
  } catch (error) {
    return []
  }
})

ipcMain.handle('db:createEmployeeAccountProfile', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.createEmployeeAccountProfile(data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:updateEmployeeAccountProfile', async (event, id, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.updateEmployeeAccountProfile(id, data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:deleteEmployeeAccountProfile', async (event, id) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.deleteEmployeeAccountProfile(id)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:getEmployeeAttendanceLogs', async (event, search, branchFilter) => {
  if (!db) return []
  try {
    return await db.getEmployeeAttendanceLogs(search || '', branchFilter)
  } catch (error) {
    return []
  }
})

ipcMain.handle('db:createEmployeeAttendanceLog', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.createEmployeeAttendanceLog(data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:updateEmployeeAttendanceLog', async (event, id, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.updateEmployeeAttendanceLog(id, data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:getEmployeeCompensations', async (event, search, branchFilter) => {
  if (!db) return []
  try {
    return await db.getEmployeeCompensations(search || '', branchFilter)
  } catch (error) {
    return []
  }
})

ipcMain.handle('db:createEmployeeCompensation', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.createEmployeeCompensation(data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:updateEmployeeCompensation', async (event, id, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.updateEmployeeCompensation(id, data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:deleteEmployeeCompensation', async (event, id) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.deleteEmployeeCompensation(id)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:getEmployeeHolidays', async () => {
  if (!db) return []
  try {
    return await db.getEmployeeHolidays()
  } catch (error) {
    return []
  }
})

ipcMain.handle('db:createEmployeeHoliday', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.createEmployeeHoliday(data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:updateEmployeeHoliday', async (event, id, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.updateEmployeeHoliday(id, data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:deleteEmployeeHoliday', async (event, id) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.deleteEmployeeHoliday(id)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:getEmployeeCustodyRecords', async (event, branch, status) => {
  if (!db) return []
  try {
    return await db.getEmployeeCustodyRecords({ branchFilter: branch || null, status: status || '' })
  } catch (error) {
    return []
  }
})

ipcMain.handle('db:createEmployeeCustodyRecord', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.createEmployeeCustodyRecord(data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:returnEmployeeCustodyRecord', async (event, id, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.returnEmployeeCustodyRecord(id, data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:deleteEmployeeCustodyRecord', async (event, id) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.deleteEmployeeCustodyRecord(id)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:getEmployeeCustodyAccounts', async (event, branch, status) => {
  if (!db) return []
  try {
    return await db.getEmployeeCustodyAccounts({ branchFilter: branch || null, status: status || '' })
  } catch (error) {
    return []
  }
})

ipcMain.handle('db:getEmployeeCustodyMovements', async (event, accountId) => {
  if (!db) return []
  try {
    return await db.getEmployeeCustodyMovements(accountId)
  } catch (error) {
    return []
  }
})

ipcMain.handle('db:issueEmployeeCustody', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.issueEmployeeCustody(data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:settleEmployeeCustody', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.settleEmployeeCustody(data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:returnEmployeeCustody', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.returnEmployeeCustody(data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:adjustCustodyRemainderToTreasury', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.adjustCustodyRemainderToTreasury(data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:getEmployeePayrollCycles', async () => {
  if (!db) return []
  try {
    return await db.getEmployeePayrollCycles()
  } catch (error) {
    return []
  }
})

ipcMain.handle('db:getEmployeePayrollCycleLines', async (event, cycleId) => {
  if (!db) return []
  try {
    return await db.getEmployeePayrollCycleLines(cycleId)
  } catch (error) {
    return []
  }
})

ipcMain.handle('db:computeEmployeePayroll', async (event, payload) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.computeEmployeePayroll(payload || {})
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:finalizeEmployeePayrollCycle', async (event, cycleId) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.finalizeEmployeePayrollCycle(cycleId)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:reopenEmployeePayrollCycle', async (event, cycleId) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.reopenEmployeePayrollCycle(cycleId)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

// Treasury
ipcMain.handle('db:getPaymentAccounts', async (event, branchFilter) => (db ? db.getPaymentAccounts(branchFilter) : []))
ipcMain.handle('db:savePaymentAccounts', async (event, rows) => db?.savePaymentAccounts(rows))

ipcMain.handle('db:getTreasurySummary', async (event, branchFilter) => {
  if (!db) return { current_balance: 0, total_deposits: 0, total_expenses: 0, transactions_count: 0 }
  try {
    return await db.getTreasurySummary(branchFilter)
  } catch (error) {
    return { current_balance: 0, total_deposits: 0, total_expenses: 0, transactions_count: 0 }
  }
})

ipcMain.handle('db:getTreasuryTransactions', async (event, search, branchFilter) => {
  if (!db) return []
  try {
    return await db.getTreasuryTransactions(search || '', branchFilter)
  } catch (error) {
    return []
  }
})

ipcMain.handle('db:createTreasuryTransaction', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.createTreasuryTransaction(data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:deleteTreasuryTransaction', async (event, txId, purgeScope) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.deleteTreasuryTransaction(txId, purgeScope)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:updateTreasuryTransaction', async (event, txId, payload) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.updateTreasuryTransaction(txId, payload || {})
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:clearTreasuryTransactions', async () => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.clearTreasuryTransactions()
  } catch (error) {
    return { success: false, error: error.message }
  }
})

// Central Finance
ipcMain.handle('db:upsertFinanceRequest', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.upsertFinanceRequest(data || {})
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:getFinanceSummary', async (event, branchFilter) => {
  if (!db) return { total_requests: 0, total_price: 0, total_paid: 0, total_remaining: 0, total_expenses: 0 }
  try {
    return await db.getFinanceSummary(branchFilter)
  } catch (error) {
    return { total_requests: 0, total_price: 0, total_paid: 0, total_remaining: 0, total_expenses: 0 }
  }
})

ipcMain.handle('db:getFinancePaymentsTotalInPeriod', async (event, dateFrom, dateTo, branchFilter) => {
  if (!db) return 0
  try {
    return await db.getFinancePaymentsTotalInPeriod(dateFrom, dateTo, branchFilter)
  } catch (error) {
    return 0
  }
})

ipcMain.handle('db:getFinanceExpensesTotalInPeriod', async (event, dateFrom, dateTo, branchFilter) => {
  if (!db) return 0
  try {
    return await db.getFinanceExpensesTotalInPeriod(dateFrom, dateTo, branchFilter)
  } catch (error) {
    return 0
  }
})

ipcMain.handle('db:getEmployeeClosingReport', async (event, payload) => {
  if (!db) return null
  try {
    return await db.getEmployeeClosingReport(payload || {})
  } catch (error) {
    return null
  }
})

ipcMain.handle('db:getFinanceRequests', async (event, search, moduleKey, status, branchFilter) => {
  if (!db) return []
  try {
    return await db.getFinanceRequests(search || '', moduleKey || '', status || '', branchFilter)
  } catch (error) {
    return []
  }
})

ipcMain.handle('db:clearFinanceRequests', async () => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.clearFinanceRequests()
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:getInventoryProducts', async (event, search, branchFilter) => {
  if (!db) return []
  try {
    return await db.getInventoryProducts(search || '', branchFilter)
  } catch (error) {
    return []
  }
})

ipcMain.handle('db:getFifoCostForQuantity', async (event, productId, qty, branchFilter) => {
  if (!db) return { ok: false, fifo_cost: 0, error: 'DB unavailable' }
  try {
    return await db.getFifoCostForQuantity(productId, qty, branchFilter)
  } catch (error) {
    return { ok: false, fifo_cost: 0, error: error.message }
  }
})

ipcMain.handle('db:createInventoryProduct', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.createInventoryProduct(data || {})
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:updateInventoryProduct', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.updateInventoryProduct(data || {})
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:deleteInventoryProduct', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.deleteInventoryProduct(data || {})
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:getInventoryLots', async (event, productId, branchFilter) => {
  if (!db) return []
  try {
    return await db.getInventoryLots(productId || '', branchFilter)
  } catch (error) {
    return []
  }
})

ipcMain.handle('db:createInventoryLot', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.createInventoryLot(data || {})
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:updateInventoryLot', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.updateInventoryLot(data || {})
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:deleteInventoryLot', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.deleteInventoryLot(data || {})
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:createInventorySalePending', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.createInventorySalePending(data || {})
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:approveInventorySale', async (event, saleId) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.approveInventorySale(saleId)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:rejectInventorySale', async (event, saleId, reason) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.rejectInventorySale(saleId, reason || '')
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:getInventorySales', async (event, status, branchFilter, dateFrom, dateTo) => {
  if (!db) return []
  try {
    return await db.getInventorySales(status || '', branchFilter, dateFrom || '', dateTo || '')
  } catch (error) {
    return []
  }
})

ipcMain.handle('db:getInventorySalesWithLines', async (event, status, branchFilter, dateFrom, dateTo) => {
  if (!db) return []
  try {
    return await db.getInventorySalesWithLines(status || '', branchFilter, dateFrom || '', dateTo || '')
  } catch (error) {
    return []
  }
})

ipcMain.handle('db:getInventoryDayProductTotals', async (event, dateStr, branchFilter) => {
  if (!db) return []
  try {
    return await db.getInventoryDayProductTotals(dateStr || '', branchFilter)
  } catch (error) {
    return []
  }
})

ipcMain.handle('db:getInventorySaleLines', async (event, saleId) => {
  if (!db) return []
  try {
    return await db.getInventorySaleLines(saleId)
  } catch (error) {
    return []
  }
})

ipcMain.handle('db:createInventoryDailyClosing', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.createInventoryDailyClosing(data || {})
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:getInventoryDailyClosings', async (event, branchFilter) => {
  if (!db) return []
  try {
    return await db.getInventoryDailyClosings(branchFilter)
  } catch (error) {
    return []
  }
})

ipcMain.handle('db:getFinanceRequestDetails', async (event, moduleKey, requestId) => {
  if (!db) return null
  try {
    return await db.getFinanceRequestDetails(moduleKey, requestId)
  } catch (error) {
    return null
  }
})

ipcMain.handle('db:addFinancePayment', async (event, moduleKey, requestId, payload) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.addFinancePayment(moduleKey, requestId, payload || {})
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:addFinanceExpense', async (event, moduleKey, requestId, payload) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.addFinanceExpense(moduleKey, requestId, payload || {})
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:getFinanceRequestTransactions', async (event, moduleKey, requestId) => {
  if (!db) return { payments: [], expenses: [] }
  try {
    return await db.getFinanceRequestTransactions(moduleKey, requestId)
  } catch (error) {
    return { payments: [], expenses: [] }
  }
})

ipcMain.handle('db:deleteFinancePayment', async (event, paymentId) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.deleteFinancePayment(paymentId)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:updateFinancePayment', async (event, paymentId, payload) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.updateFinancePayment(paymentId, payload || {})
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:deleteFinanceExpense', async (event, expenseId) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.deleteFinanceExpense(expenseId)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:deleteFinanceRequest', async (event, moduleKey, requestId) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    const result = await db.deleteFinanceRequest(moduleKey, requestId)
    if (result?.success && syncEngine) {
      await syncEngine.pushFinanceRequestCancel(moduleKey, requestId)
      await syncEngine.pushFinanceRequestSync()
    }
    return result
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:updateFinanceExpense', async (event, expenseId, payload) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.updateFinanceExpense(expenseId, payload || {})
  } catch (error) {
    return { success: false, error: error.message }
  }
})

// Facility Search Request
ipcMain.handle('db:getFacilitySearchRequests', async (event, search, searchType, branchFilter) => {
  if (!db) return []
  try {
    return await db.getFacilitySearchRequests(search || '', searchType || '', branchFilter)
  } catch (error) {
    return []
  }
})

ipcMain.handle('db:getFacilitySearchRequestById', async (event, id) => {
  if (!db) return null
  try {
    return await db.getFacilitySearchRequestById(id)
  } catch (error) {
    return null
  }
})

ipcMain.handle('db:createFacilitySearchRequest', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.createFacilitySearchRequest(data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('db:updateFacilitySearchRequest', async (event, id, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try {
    return await db.updateFacilitySearchRequest(id, data)
  } catch (error) {
    return { success: false, error: error.message }
  }
})

// Pharmacy Licenses Search
ipcMain.handle('db:getPharmacyLicenses', async (event, search, branchFilter, licenseType) => {
  if (!db) return []
  try { return await db.getPharmacyLicenses(search || '', branchFilter, licenseType || null) } catch { return [] }
})

// Marketing Orders
ipcMain.handle('db:getMarketingOrders', async (event, search, branchFilter) => {
  if (!db) return []
  try { return await db.getMarketingOrders(search || '', branchFilter) } catch { return [] }
})
ipcMain.handle('db:createMarketingOrder', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try { return await db.createMarketingOrder(data) } catch (e) { return { success: false, error: e.message } }
})
ipcMain.handle('db:updateMarketingOrder', async (event, id, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try { return await db.updateMarketingOrder(id, data) } catch (e) { return { success: false, error: e.message } }
})
ipcMain.handle('db:approveMarketingCommissionPending', async (event, requestId, amount, opts) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try { return await db.approveMarketingCommissionPending(requestId, amount, opts || {}) } catch (e) { return { success: false, error: e.message } }
})

// Certificates
ipcMain.handle('db:getCertificates', async (event, search, branchFilter) => {
  if (!db) return []
  try { return await db.getCertificates(search || '', branchFilter) } catch { return [] }
})
ipcMain.handle('db:createCertificate', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try { return await db.createCertificate(data) } catch (e) { return { success: false, error: e.message } }
})
ipcMain.handle('db:updateCertificate', async (event, id, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try { return await db.updateCertificate(id, data) } catch (e) { return { success: false, error: e.message } }
})

// Legal Consultations
ipcMain.handle('db:getLegalConsultations', async (event, search, branchFilter) => {
  if (!db) return []
  try { return await db.getLegalConsultations(search || '', branchFilter) } catch { return [] }
})
ipcMain.handle('db:createLegalConsultation', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try { return await db.createLegalConsultation(data) } catch (e) { return { success: false, error: e.message } }
})
ipcMain.handle('db:updateLegalConsultation', async (event, id, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try { return await db.updateLegalConsultation(id, data) } catch (e) { return { success: false, error: e.message } }
})

ipcMain.handle('db:getManagerRegistrationPharmacies', async (event, branchFilter) => {
  if (!db) return []
  try { return await db.getManagerRegistrationPharmacies(branchFilter || null) } catch { return [] }
})
ipcMain.handle('db:createManagerRegistrationPharmacy', async (event, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try { return await db.createManagerRegistrationPharmacy(data) } catch (e) { return { success: false, error: e.message } }
})
ipcMain.handle('db:updateManagerRegistrationPharmacy', async (event, id, data) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try { return await db.updateManagerRegistrationPharmacy(id, data) } catch (e) { return { success: false, error: e.message } }
})
ipcMain.handle('db:deleteManagerRegistrationPharmacy', async (event, id) => {
  if (!db) return { success: false, error: 'DB unavailable' }
  try { return await db.deleteManagerRegistrationPharmacy(id) } catch (e) { return { success: false, error: e.message } }
})
ipcMain.handle('db:getOfficeServiceTypesLocal', async () => {
  if (!db) return []
  try { return await db.getOfficeServiceTypesLocal() } catch { return [] }
})
ipcMain.handle('db:addOfficeServiceTypeLocal', async (event, name, code) => {
  if (!db) return { success: false }
  try { return await db.addOfficeServiceTypeLocal(name, code || '') } catch (e) { return { success: false, error: e.message } }
})
ipcMain.handle('db:deleteOfficeServiceTypeLocal', async (event, name) => {
  if (!db) return { success: false }
  try { return await db.deleteOfficeServiceTypeLocal(name) } catch (e) { return { success: false, error: e.message } }
})
ipcMain.handle('db:setAppCache', async (event, key, obj) => {
  if (!db) return
  try { db.setAppCache(key, obj) } catch (_) {}
})
ipcMain.handle('db:getAppCache', async (event, key) => {
  if (!db) return null
  try { return db.getAppCache(key) } catch { return null }
})
