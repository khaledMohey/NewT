const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('electronAPI', {
  dbInitFailed: () => ipcRenderer.invoke('app:dbInitFailed'),
  printPage: () => ipcRenderer.invoke('app:printPage'),
  // Database
  dbInit: () => ipcRenderer.invoke('db:init'),
  dbGetEmployees: () => ipcRenderer.invoke('db:getEmployees'),
  dbCreateEmployee: (data) => ipcRenderer.invoke('db:createEmployee', data),
  dbUpdateEmployee: (id, data) => ipcRenderer.invoke('db:updateEmployee', id, data),
  dbDeleteEmployee: (id) => ipcRenderer.invoke('db:deleteEmployee', id),
  dbGetSyncStatus: () => ipcRenderer.invoke('db:getSyncStatus'),
  dbGetPendingOfflineCount: () => ipcRenderer.invoke('db:getPendingOfflineCount'),
  dbIsDbConnected: () => ipcRenderer.invoke('db:isDbConnected'),
  dbSyncOfflineNow: () => ipcRenderer.invoke('db:syncOfflineNow'),

  // Sync
  syncPush: () => ipcRenderer.invoke('sync:push'),
  syncPull: () => ipcRenderer.invoke('sync:pull'),
  syncFull: () => ipcRenderer.invoke('sync:full'),
  syncIsOnline: () => ipcRenderer.invoke('sync:isOnline'),
  onConnectionChanged: (cb) => {
    const handler = (_e, payload) => { try { cb(payload?.online) } catch (err) {} }
    ipcRenderer.on('connection:changed', handler)
    return () => ipcRenderer.removeListener('connection:changed', handler)
  },
  onSyncProgress: (cb) => {
    const handler = (_e, payload) => { try { cb(payload || {}) } catch (err) {} }
    ipcRenderer.on('sync:progress', handler)
    return () => ipcRenderer.removeListener('sync:progress', handler)
  },
  syncTreasuryNow: () => ipcRenderer.invoke('sync:treasuryNow'),
  onTreasurySynced: (cb) => {
    const handler = () => { try { cb() } catch (e) {} }
    ipcRenderer.on('treasury:synced', handler)
    return () => ipcRenderer.removeListener('treasury:synced', handler)
  },

  // Auth
  authSetToken: (token) => ipcRenderer.invoke('auth:setToken', token),
  authGetToken: () => ipcRenderer.invoke('auth:getToken'),
  authSetSyncApiUrl: (url) => ipcRenderer.invoke('auth:setSyncApiUrl', url),

  // Customers
  dbGetCustomers: (search, byName, branch, limit, offset) => ipcRenderer.invoke('db:getCustomers', search, byName, branch, limit, offset),
  dbGetCustomerById: (id) => ipcRenderer.invoke('db:getCustomerById', id),
  dbCreateCustomer: (data) => ipcRenderer.invoke('db:createCustomer', data),
  dbUpdateCustomer: (id, data) => ipcRenderer.invoke('db:updateCustomer', id, data),
  dbAddCustomerPayment: (customerId, amount, details, userContext) => ipcRenderer.invoke('db:addCustomerPayment', customerId, amount, details, userContext),
  dbGetCustomerPayments: (customerId) => ipcRenderer.invoke('db:getCustomerPayments', customerId),
  dbDeleteCustomer: (id) => ipcRenderer.invoke('db:deleteCustomer', id),

  // Establishments
  dbGetEstablishmentTypes: () => ipcRenderer.invoke('db:getEstablishmentTypes'),
  dbAddEstablishmentType: (name) => ipcRenderer.invoke('db:addEstablishmentType', name),
  dbDeleteEstablishmentType: (name) => ipcRenderer.invoke('db:deleteEstablishmentType', name),
  dbUpdateEstablishmentTypesOrder: (orderedNames) => ipcRenderer.invoke('db:updateEstablishmentTypesOrder', orderedNames),
  dbGetEstablishments: (search, byName, branch) => ipcRenderer.invoke('db:getEstablishments', search, byName, branch),
  dbGetEstablishmentById: (id) => ipcRenderer.invoke('db:getEstablishmentById', id),
  dbCreateEstablishment: (data) => ipcRenderer.invoke('db:createEstablishment', data),
  dbUpdateEstablishment: (id, data) => ipcRenderer.invoke('db:updateEstablishment', id, data),
  dbDeleteEstablishment: (id) => ipcRenderer.invoke('db:deleteEstablishment', id),

  // Pharmacy Licenses
  dbGetPharmacyLicenseTypes: () => ipcRenderer.invoke('db:getPharmacyLicenseTypes'),
  dbAddPharmacyLicenseType: (name) => ipcRenderer.invoke('db:addPharmacyLicenseType', name),
  dbDeletePharmacyLicenseType: (name) => ipcRenderer.invoke('db:deletePharmacyLicenseType', name),
  dbUpdatePharmacyLicenseTypesOrder: (orderedNames) => ipcRenderer.invoke('db:updatePharmacyLicenseTypesOrder', orderedNames),
  dbGetPharmacyLicenseByEstablishmentId: (id) => ipcRenderer.invoke('db:getPharmacyLicenseByEstablishmentId', id),
  dbGetPharmacyLicenseById: (id) => ipcRenderer.invoke('db:getPharmacyLicenseById', id),
  dbCreatePharmacyLicense: (data) => ipcRenderer.invoke('db:createPharmacyLicense', data),
  dbUpdatePharmacyLicense: (id, data) => ipcRenderer.invoke('db:updatePharmacyLicense', id, data),
  dbDeletePharmacyLicensePermanent: (id) => ipcRenderer.invoke('db:deletePharmacyLicensePermanent', id),

  // Pharmacy Marketing Sale
  dbGetPharmacyMarketingSales: (search, branch) => ipcRenderer.invoke('db:getPharmacyMarketingSales', search, branch),
  dbGetPharmacyMarketingSaleById: (id) => ipcRenderer.invoke('db:getPharmacyMarketingSaleById', id),
  dbCreatePharmacyMarketingSale: (data) => ipcRenderer.invoke('db:createPharmacyMarketingSale', data),
  dbUpdatePharmacyMarketingSale: (id, data) => ipcRenderer.invoke('db:updatePharmacyMarketingSale', id, data),
  // Preliminary Inspection Sale
  dbGetPreliminaryInspections: (search, branch) => ipcRenderer.invoke('db:getPreliminaryInspections', search, branch),
  dbGetPreliminaryInspectionById: (id) => ipcRenderer.invoke('db:getPreliminaryInspectionById', id),
  dbCreatePreliminaryInspection: (data) => ipcRenderer.invoke('db:createPreliminaryInspection', data),
  dbUpdatePreliminaryInspection: (id, data) => ipcRenderer.invoke('db:updatePreliminaryInspection', id, data),
  // Licensed Warehouse Marketing
  dbGetLicensedWarehouseMarketings: (search, branch) => ipcRenderer.invoke('db:getLicensedWarehouseMarketings', search, branch),
  dbGetLicensedWarehouseMarketingById: (id) => ipcRenderer.invoke('db:getLicensedWarehouseMarketingById', id),
  dbCreateLicensedWarehouseMarketing: (data) => ipcRenderer.invoke('db:createLicensedWarehouseMarketing', data),
  dbUpdateLicensedWarehouseMarketing: (id, data) => ipcRenderer.invoke('db:updateLicensedWarehouseMarketing', id, data),
  // Place Warehouse Marketing
  dbGetPlaceWarehouseMarketings: (search, branch) => ipcRenderer.invoke('db:getPlaceWarehouseMarketings', search, branch),
  dbGetPlaceWarehouseMarketingById: (id) => ipcRenderer.invoke('db:getPlaceWarehouseMarketingById', id),
  dbCreatePlaceWarehouseMarketing: (data) => ipcRenderer.invoke('db:createPlaceWarehouseMarketing', data),
  dbUpdatePlaceWarehouseMarketing: (id, data) => ipcRenderer.invoke('db:updatePlaceWarehouseMarketing', id, data),
  // Clinic Medical Center Marketing
  dbGetClinicMedicalCenterMarketings: (search, branch) => ipcRenderer.invoke('db:getClinicMedicalCenterMarketings', search, branch),
  dbGetClinicMedicalCenterMarketingById: (id) => ipcRenderer.invoke('db:getClinicMedicalCenterMarketingById', id),
  dbCreateClinicMedicalCenterMarketing: (data) => ipcRenderer.invoke('db:createClinicMedicalCenterMarketing', data),
  dbUpdateClinicMedicalCenterMarketing: (id, data) => ipcRenderer.invoke('db:updateClinicMedicalCenterMarketing', id, data),
  dbGetPharmacistRegistrations: (search, branch) => ipcRenderer.invoke('db:getPharmacistRegistrations', search, branch),
  dbGetPharmacistRegistrationById: (id) => ipcRenderer.invoke('db:getPharmacistRegistrationById', id),
  dbCreatePharmacistRegistration: (data) => ipcRenderer.invoke('db:createPharmacistRegistration', data),
  dbUpdatePharmacistRegistration: (id, data) => ipcRenderer.invoke('db:updatePharmacistRegistration', id, data),
  dbGetEngineeringDrawingRequests: (search, branch) => ipcRenderer.invoke('db:getEngineeringDrawingRequests', search, branch),
  dbGetEngineeringDrawingRequestById: (id) => ipcRenderer.invoke('db:getEngineeringDrawingRequestById', id),
  dbCreateEngineeringDrawingRequest: (data) => ipcRenderer.invoke('db:createEngineeringDrawingRequest', data),
  dbUpdateEngineeringDrawingRequest: (id, data) => ipcRenderer.invoke('db:updateEngineeringDrawingRequest', id, data),
  // Employee Accounts
  dbGetEmployeeAccountProfiles: (search, branch) => ipcRenderer.invoke('db:getEmployeeAccountProfiles', search, branch),
  dbCreateEmployeeAccountProfile: (data) => ipcRenderer.invoke('db:createEmployeeAccountProfile', data),
  dbUpdateEmployeeAccountProfile: (id, data) => ipcRenderer.invoke('db:updateEmployeeAccountProfile', id, data),
  dbDeleteEmployeeAccountProfile: (id) => ipcRenderer.invoke('db:deleteEmployeeAccountProfile', id),
  dbGetEmployeeAttendanceLogs: (search, branch) => ipcRenderer.invoke('db:getEmployeeAttendanceLogs', search, branch),
  dbCreateEmployeeAttendanceLog: (data) => ipcRenderer.invoke('db:createEmployeeAttendanceLog', data),
  dbUpdateEmployeeAttendanceLog: (id, data) => ipcRenderer.invoke('db:updateEmployeeAttendanceLog', id, data),
  dbGetEmployeeCompensations: (search, branch) => ipcRenderer.invoke('db:getEmployeeCompensations', search, branch),
  dbCreateEmployeeCompensation: (data) => ipcRenderer.invoke('db:createEmployeeCompensation', data),
  dbUpdateEmployeeCompensation: (id, data) => ipcRenderer.invoke('db:updateEmployeeCompensation', id, data),
  dbDeleteEmployeeCompensation: (id) => ipcRenderer.invoke('db:deleteEmployeeCompensation', id),
  dbGetEmployeeHolidays: () => ipcRenderer.invoke('db:getEmployeeHolidays'),
  dbCreateEmployeeHoliday: (data) => ipcRenderer.invoke('db:createEmployeeHoliday', data),
  dbUpdateEmployeeHoliday: (id, data) => ipcRenderer.invoke('db:updateEmployeeHoliday', id, data),
  dbDeleteEmployeeHoliday: (id) => ipcRenderer.invoke('db:deleteEmployeeHoliday', id),
  dbGetEmployeeCustodyRecords: (branch, status) => ipcRenderer.invoke('db:getEmployeeCustodyRecords', branch, status),
  dbCreateEmployeeCustodyRecord: (data) => ipcRenderer.invoke('db:createEmployeeCustodyRecord', data),
  dbReturnEmployeeCustodyRecord: (id, data) => ipcRenderer.invoke('db:returnEmployeeCustodyRecord', id, data),
  dbDeleteEmployeeCustodyRecord: (id) => ipcRenderer.invoke('db:deleteEmployeeCustodyRecord', id),
  dbGetEmployeeCustodyAccounts: (branch, status) => ipcRenderer.invoke('db:getEmployeeCustodyAccounts', branch, status),
  dbGetEmployeeCustodyMovements: (accountId) => ipcRenderer.invoke('db:getEmployeeCustodyMovements', accountId),
  dbIssueEmployeeCustody: (data) => ipcRenderer.invoke('db:issueEmployeeCustody', data),
  dbReturnEmployeeCustody: (data) => ipcRenderer.invoke('db:returnEmployeeCustody', data),
  dbAdjustCustodyRemainderToTreasury: (data) => ipcRenderer.invoke('db:adjustCustodyRemainderToTreasury', data),
  dbSettleEmployeeCustody: (data) => ipcRenderer.invoke('db:settleEmployeeCustody', data),
  dbGetEmployeePayrollCycles: () => ipcRenderer.invoke('db:getEmployeePayrollCycles'),
  dbGetEmployeePayrollCycleLines: (cycleId) => ipcRenderer.invoke('db:getEmployeePayrollCycleLines', cycleId),
  dbComputeEmployeePayroll: (payload) => ipcRenderer.invoke('db:computeEmployeePayroll', payload),
  dbFinalizeEmployeePayrollCycle: (cycleId) => ipcRenderer.invoke('db:finalizeEmployeePayrollCycle', cycleId),
  dbReopenEmployeePayrollCycle: (cycleId) => ipcRenderer.invoke('db:reopenEmployeePayrollCycle', cycleId),
  // Treasury
  dbGetPaymentAccounts: (branch) => ipcRenderer.invoke('db:getPaymentAccounts', branch),
  dbSavePaymentAccounts: (rows) => ipcRenderer.invoke('db:savePaymentAccounts', rows),
  dbGetTreasurySummary: (branch) => ipcRenderer.invoke('db:getTreasurySummary', branch),
  dbGetTreasuryTransactions: (search, branch) => ipcRenderer.invoke('db:getTreasuryTransactions', search, branch),
  dbCreateTreasuryTransaction: (data) => ipcRenderer.invoke('db:createTreasuryTransaction', data),
  dbDeleteTreasuryTransaction: (txId, purgeScope) => ipcRenderer.invoke('db:deleteTreasuryTransaction', txId, purgeScope),
  dbUpdateTreasuryTransaction: (txId, payload) => ipcRenderer.invoke('db:updateTreasuryTransaction', txId, payload),
  dbClearTreasuryTransactions: () => ipcRenderer.invoke('db:clearTreasuryTransactions'),
  // Central Finance
  dbUpsertFinanceRequest: (data) => ipcRenderer.invoke('db:upsertFinanceRequest', data),
  dbGetFinanceSummary: (branch) => ipcRenderer.invoke('db:getFinanceSummary', branch),
  dbGetFinancePaymentsTotalInPeriod: (dateFrom, dateTo, branch) => ipcRenderer.invoke('db:getFinancePaymentsTotalInPeriod', dateFrom, dateTo, branch),
  dbGetFinanceExpensesTotalInPeriod: (dateFrom, dateTo, branch) => ipcRenderer.invoke('db:getFinanceExpensesTotalInPeriod', dateFrom, dateTo, branch),
  dbGetFinanceRequests: (search, moduleKey, status, branch) => ipcRenderer.invoke('db:getFinanceRequests', search, moduleKey, status, branch),
  dbGetFinanceRequestDetails: (moduleKey, requestId) => ipcRenderer.invoke('db:getFinanceRequestDetails', moduleKey, requestId),
  dbAddFinancePayment: (moduleKey, requestId, payload) => ipcRenderer.invoke('db:addFinancePayment', moduleKey, requestId, payload),
  dbAddFinanceExpense: (moduleKey, requestId, payload) => ipcRenderer.invoke('db:addFinanceExpense', moduleKey, requestId, payload),
  dbDeleteFinancePayment: (paymentId) => ipcRenderer.invoke('db:deleteFinancePayment', paymentId),
  dbUpdateFinancePayment: (paymentId, payload) => ipcRenderer.invoke('db:updateFinancePayment', paymentId, payload),
  dbDeleteFinanceExpense: (expenseId) => ipcRenderer.invoke('db:deleteFinanceExpense', expenseId),
  dbDeleteFinanceRequest: (moduleKey, requestId) => ipcRenderer.invoke('db:deleteFinanceRequest', moduleKey, requestId),
  dbUpdateFinanceExpense: (expenseId, payload) => ipcRenderer.invoke('db:updateFinanceExpense', expenseId, payload),
  dbGetFinanceRequestTransactions: (moduleKey, requestId) => ipcRenderer.invoke('db:getFinanceRequestTransactions', moduleKey, requestId),
  dbGetEmployeeClosingReport: (payload) => ipcRenderer.invoke('db:getEmployeeClosingReport', payload),
  dbClearFinanceRequests: () => ipcRenderer.invoke('db:clearFinanceRequests'),
  dbGetInventoryProducts: (search, branch) => ipcRenderer.invoke('db:getInventoryProducts', search, branch),
  dbGetFifoCostForQuantity: (productId, qty, branch) => ipcRenderer.invoke('db:getFifoCostForQuantity', productId, qty, branch),
  dbCreateInventoryProduct: (data) => ipcRenderer.invoke('db:createInventoryProduct', data),
  dbUpdateInventoryProduct: (data) => ipcRenderer.invoke('db:updateInventoryProduct', data),
  dbDeleteInventoryProduct: (data) => ipcRenderer.invoke('db:deleteInventoryProduct', data),
  dbGetInventoryLots: (productId, branch) => ipcRenderer.invoke('db:getInventoryLots', productId, branch),
  dbCreateInventoryLot: (data) => ipcRenderer.invoke('db:createInventoryLot', data),
  dbUpdateInventoryLot: (data) => ipcRenderer.invoke('db:updateInventoryLot', data),
  dbDeleteInventoryLot: (data) => ipcRenderer.invoke('db:deleteInventoryLot', data),
  dbCreateInventorySalePending: (data) => ipcRenderer.invoke('db:createInventorySalePending', data),
  dbApproveInventorySale: (saleId) => ipcRenderer.invoke('db:approveInventorySale', saleId),
  dbRejectInventorySale: (saleId, reason) => ipcRenderer.invoke('db:rejectInventorySale', saleId, reason),
  dbGetInventorySales: (status, branch, dateFrom, dateTo) => ipcRenderer.invoke('db:getInventorySales', status, branch, dateFrom, dateTo),
  dbGetInventorySalesWithLines: (status, branch, dateFrom, dateTo) => ipcRenderer.invoke('db:getInventorySalesWithLines', status, branch, dateFrom, dateTo),
  dbGetInventoryDayProductTotals: (dateStr, branch) => ipcRenderer.invoke('db:getInventoryDayProductTotals', dateStr, branch),
  dbGetInventorySaleLines: (saleId) => ipcRenderer.invoke('db:getInventorySaleLines', saleId),
  dbCreateInventoryDailyClosing: (data) => ipcRenderer.invoke('db:createInventoryDailyClosing', data),
  dbGetInventoryDailyClosings: (branch) => ipcRenderer.invoke('db:getInventoryDailyClosings', branch),
  dbGetFacilitySearchRequests: (search, searchType, branch) => ipcRenderer.invoke('db:getFacilitySearchRequests', search, searchType, branch),
  dbGetFacilitySearchRequestById: (id) => ipcRenderer.invoke('db:getFacilitySearchRequestById', id),
  dbCreateFacilitySearchRequest: (data) => ipcRenderer.invoke('db:createFacilitySearchRequest', data),
  dbUpdateFacilitySearchRequest: (id, data) => ipcRenderer.invoke('db:updateFacilitySearchRequest', id, data),

  // Pharmacy Licenses Search
  dbGetPharmacyLicenses: (search, branch, licenseType) => ipcRenderer.invoke('db:getPharmacyLicenses', search, branch, licenseType),

  // Marketing Orders
  dbGetMarketingOrders: (search, branch) => ipcRenderer.invoke('db:getMarketingOrders', search, branch),
  dbCreateMarketingOrder: (data) => ipcRenderer.invoke('db:createMarketingOrder', data),
  dbUpdateMarketingOrder: (id, data) => ipcRenderer.invoke('db:updateMarketingOrder', id, data),
  dbApproveMarketingCommissionPending: (requestId, amount, opts) =>
    ipcRenderer.invoke('db:approveMarketingCommissionPending', requestId, amount, opts || {}),

  // Certificates
  dbGetCertificates: (search, branch) => ipcRenderer.invoke('db:getCertificates', search, branch),
  dbCreateCertificate: (data) => ipcRenderer.invoke('db:createCertificate', data),
  dbUpdateCertificate: (id, data) => ipcRenderer.invoke('db:updateCertificate', id, data),

  // Legal Consultations
  dbGetLegalConsultations: (search, branch) => ipcRenderer.invoke('db:getLegalConsultations', search, branch),
  dbCreateLegalConsultation: (data) => ipcRenderer.invoke('db:createLegalConsultation', data),
  dbUpdateLegalConsultation: (id, data) => ipcRenderer.invoke('db:updateLegalConsultation', id, data),

  dbGetManagerRegistrationPharmacies: (branch) => ipcRenderer.invoke('db:getManagerRegistrationPharmacies', branch),
  dbCreateManagerRegistrationPharmacy: (data) => ipcRenderer.invoke('db:createManagerRegistrationPharmacy', data),
  dbUpdateManagerRegistrationPharmacy: (id, data) => ipcRenderer.invoke('db:updateManagerRegistrationPharmacy', id, data),
  dbDeleteManagerRegistrationPharmacy: (id) => ipcRenderer.invoke('db:deleteManagerRegistrationPharmacy', id),
  dbGetOfficeServiceTypesLocal: () => ipcRenderer.invoke('db:getOfficeServiceTypesLocal'),
  dbAddOfficeServiceTypeLocal: (name, code) => ipcRenderer.invoke('db:addOfficeServiceTypeLocal', name, code),
  dbDeleteOfficeServiceTypeLocal: (name) => ipcRenderer.invoke('db:deleteOfficeServiceTypeLocal', name),
  dbSetAppCache: (key, obj) => ipcRenderer.invoke('db:setAppCache', key, obj),
  dbGetAppCache: (key) => ipcRenderer.invoke('db:getAppCache', key),
})
