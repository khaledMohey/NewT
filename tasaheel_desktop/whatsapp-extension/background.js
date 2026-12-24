const VERSION = chrome.runtime.getManifest().version
const ATTACH_TIMEOUT_MS = 110000
let busy = false

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || (message.type !== 'WA_PING' && message.type !== 'WA_ATTACH')) return false
  if (message.type === 'WA_PING') {
    sendResponse({ ok: true, version: VERSION, via: 'ping' })
    return false
  }
  if (busy) {
    sendResponse({ ok: false, version: VERSION, error: 'يوجد ملف آخر قيد التجهيز، انتظر ثم أعد المحاولة', via: 'busy' })
    return false
  }
  busy = true
  attachPdf(message.payload || {})
    .finally(() => { busy = false })
    .then((result) => sendResponse({ version: VERSION, ...result }))
    .catch((error) => sendResponse({
      ok: false,
      version: VERSION,
      error: error?.message || 'فشل الإرفاق',
      debug: 'background-exception',
      via: 'background',
    }))
  return true
})

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function normalizePhone(raw) {
  const text = String(raw || '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[^\d+]/g, '')
  const international = text.startsWith('+') || text.startsWith('00')
  let value = text.replace(/\D/g, '').replace(/^00/, '')
  if (/^2001\d{9}$/.test(value)) value = `20${value.slice(3)}`
  if (/^201\d{9}$/.test(value)) return { ok: true, phone: value }
  if (!international && /^01\d{9}$/.test(value)) return { ok: true, phone: `20${value.slice(1)}` }
  if (!international && /^1\d{9}$/.test(value)) return { ok: true, phone: `20${value}` }
  // other countries must carry + or 00, so a mistyped local number is never read as foreign
  if (international && !value.startsWith('20') && /^[1-9]\d{7,14}$/.test(value)) return { ok: true, phone: value }
  return { ok: false, error: 'رقم الموبايل ناقص أو غير صالح. اكتب 01xxxxxxxxx للأرقام المصرية، أو + وكود الدولة' }
}

async function findWhatsAppTab() {
  const tabs = await chrome.tabs.query({ url: 'https://web.whatsapp.com/*' })
  if (!tabs.length) return null
  return tabs.find((tab) => tab.active) || tabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0]
}

async function closeStrayPdfTabs(whatsAppTabId) {
  const tabs = await chrome.tabs.query({})
  for (const tab of tabs) {
    if (!tab.id || tab.id === whatsAppTabId) continue
    const url = String(tab.url || '')
    const title = String(tab.title || '')
    const isPdf = /\.pdf($|\?|#)/i.test(url) || /\.pdf$/i.test(title) || (url.startsWith('chrome-extension://') && /pdf/i.test(url))
    const isSite = /128\.140\.127\.179|localhost|127\.0\.0\.1/.test(url)
    if (isPdf && !isSite && !url.startsWith('https://web.whatsapp.com')) {
      try { await chrome.tabs.remove(tab.id) } catch { /* ignore */ }
    }
  }
}

function sendToTab(tabId, message) {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, message, (response) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message, debug: 'tab-message' })
        return
      }
      resolve(response || { ok: false, error: 'لا يوجد رد من واتساب', debug: 'empty-tab-response' })
    })
  })
}

async function ensureWhatsAppScripts(tabId) {
  const ping = await sendToTab(tabId, { type: 'WA_PAGE_PING', requestId: `ping-${Date.now()}`, payload: {} })
  if (ping?.ok) return { ok: true }
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['whatsapp.js'] })
  } catch (error) {
    return { ok: false, error: 'تعذر الوصول لتاب واتساب ويب. حدّث الصفحة مرة واحدة بعد تثبيت الإضافة.', debug: String(error?.message || error).slice(0, 160) }
  }
  await sleep(250)
  const again = await sendToTab(tabId, { type: 'WA_PAGE_PING', requestId: `ping2-${Date.now()}`, payload: {} })
  if (again?.ok) return { ok: true }
  return { ok: false, error: 'واتساب ويب مفتوح لكن الإضافة لم تتصل به. حدّث تاب واتساب ثم أعد المحاولة.', debug: again?.debug || 'inject-failed' }
}

async function ensureOffscreen() {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })
  if (contexts.length) return
  await chrome.offscreen.createDocument({
    url: 'offscreen.html',
    reasons: ['BLOBS'],
    justification: 'إنشاء ملف PDF كـ octet-stream قبل حفظه على القرص',
  })
}

function askRuntime(message) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) {
        resolve(null)
        return
      }
      resolve(response || null)
    })
  })
}

async function askOffscreen(message) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const response = await askRuntime(message)
    if (response) return response
    await sleep(100)
  }
  return { ok: false, error: 'تعذر تجهيز الملف داخل الإضافة', debug: 'offscreen-timeout' }
}

function waitForDownload(downloadId) {
  return new Promise((resolve) => {
    const started = Date.now()
    const tick = async () => {
      const items = await chrome.downloads.search({ id: downloadId })
      const item = items && items[0]
      if (item && (item.state === 'complete' || item.state === 'interrupted')) {
        resolve(item)
        return
      }
      if (Date.now() - started > 15000) {
        resolve(item || null)
        return
      }
      setTimeout(tick, 150)
    }
    tick()
  })
}

async function savePdfToDisk(base64) {
  await ensureOffscreen()
  const filename = `invoice-${Date.now()}.pdf`
  const blob = await askOffscreen({ type: 'WA_OFFSCREEN_BLOB', base64 })
  if (!blob?.ok || !blob.url) return { ok: false, error: blob?.error || 'تعذر تجهيز الملف', debug: blob?.debug || 'blob-failed' }
  try {
    const downloadId = await chrome.downloads.download({
      url: blob.url,
      filename,
      conflictAction: 'overwrite',
      saveAs: false,
    })
    const item = await waitForDownload(downloadId)
    if (!item || item.state !== 'complete' || !item.filename) {
      return { ok: false, error: 'تعذر حفظ ملف PDF على الجهاز', debug: item?.error || 'download-incomplete' }
    }
    return { ok: true, path: item.filename, filename }
  } catch (error) {
    return { ok: false, error: error?.message || 'تعذر حفظ الملف', debug: 'download-failed' }
  } finally {
    await askOffscreen({ type: 'WA_OFFSCREEN_REVOKE', token: blob.token })
  }
}

// Same tab, same session: the page switches chats itself, the tab is never navigated or reloaded.
async function openChatInTab(tabId, phone) {
  await chrome.tabs.update(tabId, { active: true })
  const ready = await ensureWhatsAppScripts(tabId)
  if (!ready.ok) return ready
  return sendToTab(tabId, { type: 'WA_PAGE_OPEN', requestId: `open-${Date.now()}`, payload: { phone } })
}

function debuggerSend(tabId, method, params = {}) {
  return chrome.debugger.sendCommand({ tabId }, method, params)
}

function waitForFileChooser(tabId, timeoutMs) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      chrome.debugger.onEvent.removeListener(onEvent)
      resolve(null)
    }, timeoutMs)
    function onEvent(source, method, params) {
      if (source.tabId !== tabId || method !== 'Page.fileChooserOpened') return
      clearTimeout(timer)
      chrome.debugger.onEvent.removeListener(onEvent)
      resolve(params || {})
    }
    chrome.debugger.onEvent.addListener(onEvent)
  })
}

function fileAccessError(error) {
  const message = String(error?.message || error || '')
  if (/not allowed|file url|cannot read|access|failed to read/i.test(message)) {
    return {
      ok: false,
      error: 'الكروم رفض قراءة الملف. فعّل Allow access to file URLs من تفاصيل الإضافة ثم اعمل Reload.',
      debug: message.slice(0, 180),
    }
  }
  return null
}

async function attachWithDebugger(tabId, filePath, phone) {
  const target = { tabId }
  await chrome.debugger.attach(target, '1.3')
  try {
    await debuggerSend(tabId, 'Page.enable')
    await debuggerSend(tabId, 'DOM.enable')
    await debuggerSend(tabId, 'Page.setInterceptFileChooserDialog', { enabled: true })
    const prepared = await sendToTab(tabId, { type: 'WA_PAGE_PREPARE', requestId: `prep-${Date.now()}`, payload: { phone } })
    if (!prepared?.ok) return prepared

    const doc = await debuggerSend(tabId, 'DOM.getDocument', { depth: -1 })
    const found = await debuggerSend(tabId, 'DOM.querySelector', {
      nodeId: doc.root.nodeId,
      selector: 'input[data-tasahel-doc="1"]',
    })
    let nodeId = found?.nodeId || 0
    let backendNodeId = 0

    if (!nodeId) {
      const chooserWait = waitForFileChooser(tabId, 2500)
      const point = prepared.point
      if (!point) return { ok: false, error: 'لم يظهر اختيار المستند في واتساب', debug: 'no-document-point' }
      await debuggerSend(tabId, 'Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 })
      await debuggerSend(tabId, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 })
      const opened = await chooserWait
      if (!opened) return { ok: false, error: 'واتساب لم يفتح نافذة اختيار الملف', debug: 'file-chooser-timeout' }
      backendNodeId = opened.backendNodeId || 0
      if (!backendNodeId) {
        await sendToTab(tabId, { type: 'WA_PAGE_PREPARE', requestId: `prep-mark-${Date.now()}`, payload: { phone, markOnly: true } })
        const again = await debuggerSend(tabId, 'DOM.getDocument', { depth: -1 })
        const input = await debuggerSend(tabId, 'DOM.querySelector', {
          nodeId: again.root.nodeId,
          selector: 'input[data-tasahel-doc="1"]',
        })
        nodeId = input?.nodeId || 0
      }
    }

    if (!nodeId && !backendNodeId) return { ok: false, error: 'تعذر تحديد خانة المستند', debug: 'no-node' }
    const confirmed = await sendToTab(tabId, { type: 'WA_PAGE_CONFIRM', requestId: `confirm-${Date.now()}`, payload: { phone } })
    if (!confirmed?.ok) return confirmed
    try {
      const payload = backendNodeId
        ? { backendNodeId, files: [filePath] }
        : { nodeId, files: [filePath] }
      await debuggerSend(tabId, 'DOM.setFileInputFiles', payload)
    } catch (error) {
      const denied = fileAccessError(error)
      if (denied) return denied
      throw error
    }
    return await sendToTab(tabId, { type: 'WA_PAGE_VERIFY', requestId: `verify-${Date.now()}`, payload: { phone } })
  } finally {
    try { await chrome.debugger.detach(target) } catch { /* ignore */ }
  }
}

async function attachPdf(payload) {
  const started = Date.now()
  const phone = normalizePhone(payload.phone)
  if (!phone.ok) return { ok: false, error: phone.error, via: 'phone' }
  if (!payload.base64) return { ok: false, error: 'ملف PDF غير موجود', via: 'payload' }
  const tab = await findWhatsAppTab()
  if (!tab?.id) return { ok: false, error: 'افتح واتساب ويب وسجّل الدخول أولاً', via: 'no-tab' }

  const opened = await openChatInTab(tab.id, phone.phone)
  if (!opened?.ok) {
    console.warn('[tasahel-wa] chat not opened', opened?.debug)
    return { ok: false, error: opened?.error || 'لم يتم فتح شات العميل', debug: opened?.debug || '', via: 'open' }
  }
  await closeStrayPdfTabs(tab.id)

  const first = await sendToTab(tab.id, {
    type: 'WA_PAGE_ATTACH',
    requestId: `attach-${Date.now()}`,
    payload: {
      phone: phone.phone,
      filename: payload.filename || 'document.pdf',
      base64: payload.base64,
      caption: '',
    },
  })
  if (first?.ok) return { ok: true, via: first.via || 'page', debug: '' }
  // a failed chat check is final: never fall back to another attach route
  if (first?.abort) return { ok: false, error: first.error, debug: first.debug || '', via: 'verify' }

  if (Date.now() - started > ATTACH_TIMEOUT_MS - 8000) {
    return { ok: false, error: first?.error || 'فشل إرفاق الملف', debug: first?.debug || '', via: 'page' }
  }

  await sendToTab(tab.id, { type: 'WA_PAGE_CLEANUP', requestId: `clean2-${Date.now()}`, payload: {} })
  const saved = await savePdfToDisk(payload.base64)
  if (!saved?.ok) return { ok: false, error: saved?.error || 'تعذر حفظ الملف', debug: saved?.debug || first?.debug || '', via: 'save' }
  await closeStrayPdfTabs(tab.id)

  const second = await attachWithDebugger(tab.id, saved.path, phone.phone)
  await closeStrayPdfTabs(tab.id)
  if (second?.ok) return { ok: true, via: 'debugger', debug: '' }
  return {
    ok: false,
    error: second?.error || first?.error || 'الملف لم يظهر في خانة الكتابة',
    debug: [first?.debug, second?.debug].filter(Boolean).join(' | ').slice(0, 240),
    via: 'debugger',
  }
}
