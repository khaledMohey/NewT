(() => {
  if (window.__tasahelWaPage) return
  window.__tasahelWaPage = true

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const textOf = (el) => String(el?.innerText || el?.textContent || '').replace(/\s+/g, ' ').trim()
  const digits = (value) => String(value || '').replace(/\D/g, '')

  const visible = (el) => {
    if (!el) return false
    const style = window.getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false
    const rect = el.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0
  }

  const clickEl = (el) => {
    if (!el) return false
    const target = el.closest('button, div[role="button"], span[role="button"], [role="listitem"], [role="row"]') || el
    target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }))
    target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }))
    target.click()
    return true
  }

  function findWebpackRequire() {
    if (window.__tasahelWaRequire) return window.__tasahelWaRequire
    const chunk = window.webpackChunkwhatsapp_web_client
    if (!chunk || typeof chunk.push !== 'function') return null
    let req = null
    try {
      chunk.push([[`tasahel-wa-${Date.now()}`], {}, (runtime) => { req = runtime }])
    } catch {
      return null
    }
    if (req) window.__tasahelWaRequire = req
    return req
  }

  function moduleExports(req, id) {
    try {
      return req(id)
    } catch {
      return null
    }
  }

  function findModule(hints, predicate) {
    const cacheKey = hints.join('|')
    window.__tasahelWaModules = window.__tasahelWaModules || {}
    if (window.__tasahelWaModules[cacheKey]) return window.__tasahelWaModules[cacheKey]
    const req = findWebpackRequire()
    if (!req || !req.m) return null
    for (const id of Object.keys(req.m)) {
      const source = String(req.m[id] || '')
      if (!hints.some((hint) => source.includes(hint))) continue
      const mod = moduleExports(req, id)
      if (!mod) continue
      try {
        if (predicate(mod)) {
          window.__tasahelWaModules[cacheKey] = mod
          return mod
        }
        if (mod.default && predicate(mod.default)) {
          window.__tasahelWaModules[cacheKey] = mod.default
          return mod.default
        }
      } catch {
        // ignore modules that throw while inspecting
      }
    }
    return null
  }

  function chatCollection() {
    return window.Store?.Chat || findModule(['ChatCollection', 'chat-collection'], (mod) => (
      typeof mod?.find === 'function' && typeof mod?.get === 'function' && (mod.models || mod._models || mod.ChatCollection)
    ))
  }

  function mediaCollection() {
    return window.Store?.MediaCollection || findModule(['MediaCollection'], (mod) => (
      (mod?.constructor?.name || '') === 'MediaCollection' || (typeof mod?.reset === 'function' && typeof mod?.processAttachments !== 'function' && (mod.models || mod._models))
    ))
  }

  function latestMediaModel() {
    const collection = mediaCollection()
    const models = collection?.models || collection?._models || []
    return models.length ? models[models.length - 1] : null
  }

  function resetMediaCollection() {
    const collection = mediaCollection()
    try {
      if (collection && typeof collection.reset === 'function') collection.reset()
    } catch {
      // ignore
    }
  }

  const plain = (value) => String(value || '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim()
  const wid = (value) => value?._serialized || (typeof value === 'string' ? value : '')

  // The chat model React is rendering in the open conversation header.
  function openChatModel() {
    for (let el = document.querySelector('#main header'); el && el !== document.body; el = el.parentElement) {
      const key = Object.keys(el).find((name) => name.startsWith('__reactFiber$'))
      let fiber = key ? el[key] : null
      for (let depth = 0; fiber && depth < 15; depth += 1, fiber = fiber.return) {
        if (fiber.memoizedProps?.chat?.id) return fiber.memoizedProps.chat
      }
    }
    return null
  }

  // Phone digits of the open chat, '' when it is not a person (group, channel), null when unreadable.
  function openChatNumber() {
    const chat = openChatModel()
    const id = wid(chat?.id)
    if (!id) return null
    if (/@(c\.us|s\.whatsapp\.net)$/.test(id)) return digits(id.split('@')[0])
    if (id.endsWith('@lid')) {
      let pn = wid(chat.contact?.phoneNumber)
      try { pn = pn || wid(window.require('WAWebApiContact').getPhoneNumber(chat.id)) } catch { /* stays unreadable */ }
      return digits(pn.split('@')[0]) || null
    }
    return ''
  }

  const chatTitle = () => plain(textOf(document.querySelector('#main header span[title], #main header span[dir="auto"]')))

  function waitFor(read, timeoutMs) {
    return new Promise((resolve) => {
      let observer = null
      let timer = 0
      const finish = (value) => {
        observer.disconnect()
        clearTimeout(timer)
        resolve(value)
      }
      const check = () => {
        const value = read()
        if (value) finish(value)
      }
      observer = new MutationObserver(check)
      observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true })
      timer = setTimeout(() => finish(read()), timeoutMs)
      check()
    })
  }

  // Fallback proof: the number printed in the Contact info panel (never a group panel).
  function contactPanel() {
    return Array.from(document.querySelectorAll('[data-testid="contact-info-drawer"], [data-testid="drawer-right"]')).find((node) => (
      visible(node) && /contact info|business info|معلومات جهة الاتصال|بيانات جهة الاتصال|معلومات النشاط/i.test(textOf(node))
    )) || null
  }

  async function readPanelNumber() {
    const title = document.querySelector('#main header span[title], #main header span[dir="auto"]')
    if (!title) return ''
    clickEl(title)
    const found = await waitFor(() => Array.from(contactPanel()?.querySelectorAll('span, div') || [])
      .filter((node) => !node.children.length)
      .map((node) => plain(node.textContent))
      .find((text) => /^\+[\d\s().-]{8,24}$/.test(text)), 5000)
    contactPanel()?.querySelector('[data-icon="x"], [data-icon="close-refreshed"], [aria-label="Close"], [aria-label="إغلاق"]')?.closest('button, [role="button"], span, div')?.click()
    return digits(found)
  }

  let verified = null
  const refuse = (error, debug) => ({ ok: false, abort: true, error, debug, via: 'verify' })

  async function verifyChat(phone) {
    verified = null
    if (!phone || !document.querySelector('#main header')) return refuse('لم يتم فتح شات العميل في واتساب', 'main-missing')
    const title = chatTitle()
    let number = openChatNumber()
    const source = number === null ? 'contact-panel' : 'chat-model'
    if (number === null) number = await readPanelNumber()
    console.info('[tasahel-wa] verify', { want: phone.slice(-4), got: String(number).slice(-4), source })
    if (!number && source === 'contact-panel') return refuse('تعذر التأكد من رقم الشات المفتوح، لم يتم إرفاق أي ملف', 'number-unreadable')
    if (number !== phone || chatTitle() !== title) return refuse('الشات المفتوح لا يخص رقم العميل، لم يتم إرفاق أي ملف', `number-mismatch:${source}`)
    verified = { phone, title }
    return { ok: true, via: source }
  }

  // Synchronous re-check for the instant before and after a file is handed to WhatsApp.
  function stillVerified(phone) {
    const number = openChatNumber()
    return !!verified && verified.phone === phone && chatTitle() === verified.title && (number === null || number === phone)
  }

  const changed = () => refuse('تغير الشات أثناء التجهيز. لا تضغط إرسال، وأغلق المعاينة', 'chat-changed')

  // Switches chats inside the running app with WhatsApp's own modules (undocumented): no reload, no URL change.
  // Whatever happens here, only verifyChat() decides whether a file may be attached.
  async function openTargetChat(phone) {
    await closeViewersAndDrafts()
    if (openChatNumber() === phone) return verifyChat(phone)

    // if WhatsApp changed its modules, accept only a chat the user opened that still passes verification
    const manual = async (debug) => {
      console.warn('[tasahel-wa] cannot switch chat', debug)
      const current = await verifyChat(phone)
      return current.ok ? current : refuse('تعذر فتح الشات تلقائياً ولم يتم إرفاق أي ملف. افتح شات العميل يدوياً ثم أعد المحاولة', debug)
    }

    const started = Date.now()
    try {
      const target = window.require('WAWebWidFactory').createWid(`${phone}@c.us`)
      const registered = await window.require('WAWebQueryExistsJob').queryWidExists(target)
      if (!registered) return refuse('الرقم غير مسجل على واتساب، لم يتم إرفاق أي ملف', 'invalid-number')
      const chat = (await window.require('WAWebFindChatAction').findOrCreateLatestChat(registered.wid || target))?.chat
      if (!chat) return manual('chat-not-found')
      await window.require('WAWebCmd').Cmd.openChatBottom({ chat })
    } catch (error) {
      return manual(`navigation-failed:${String(error?.message || error).slice(0, 100)}`)
    }

    // an unreadable chat model gets a moment to render, then verifyChat reads the contact panel
    await waitFor(() => {
      if (!document.querySelector('#main header')) return false
      const number = openChatNumber()
      return number === phone || (number === null && Date.now() - started > 1500)
    }, 10000)
    return verifyChat(phone)
  }

  async function closeViewersAndDrafts() {
    const viewer = document.querySelector('[data-testid="media-viewer"], [data-testid="media-editor"]')
    if (viewer) {
      const close = Array.from(viewer.querySelectorAll('button, div[role="button"], span[role="button"]')).find((btn) => {
        const label = `${btn.getAttribute('aria-label') || ''} ${btn.getAttribute('title') || ''} ${textOf(btn)}`.toLowerCase()
        return visible(btn) && (label.includes('close') || label.includes('إغلاق') || label.includes('اغلاق') || label === '×' || label === 'x')
      })
      if (close) clickEl(close)
    }
    const draftClose = document.querySelector('[data-testid="media-editor-close"], [data-testid="x-viewer"]')
    if (draftClose && visible(draftClose)) clickEl(draftClose)
    await sleep(250)
  }

  function attachButton() {
    const main = document.querySelector('#main')
    if (!main) return null
    const buttons = Array.from(main.querySelectorAll('button, div[role="button"], span[data-icon], div[title]')).filter(visible)
    return buttons.find((btn) => {
      const icon = `${btn.getAttribute('data-icon') || ''} ${btn.querySelector('[data-icon]')?.getAttribute('data-icon') || ''}`.toLowerCase()
      const label = `${btn.getAttribute('aria-label') || ''} ${btn.getAttribute('title') || ''} ${textOf(btn)}`.toLowerCase()
      if (icon.includes('plus') || icon.includes('attach') || icon.includes('clip')) return true
      return label.includes('attach') || label.includes('إرفاق') || label.includes('ارفاق') || label === '+'
    }) || null
  }

  async function openAttachMenu() {
    if (documentInput() || documentMenuPoint()) return true
    const btn = attachButton()
    if (!btn) return false
    clickEl(btn)
    await sleep(500)
    return true
  }

  function fileInputs() {
    return Array.from(document.querySelectorAll('input[type="file"]'))
  }

  // WhatsApp's photo/video and sticker inputs ("image/*,...") reject a PDF as "not supported".
  function isDocumentInput(input) {
    const accept = String(input.getAttribute('accept') || '').trim().toLowerCase()
    if (!accept || accept === '*' || accept === '*/*') return true
    if (/image\/|video\/|audio\//.test(accept)) return accept.includes('pdf') || accept.includes('application/')
    return accept.includes('pdf') || accept.includes('application') || accept.includes('*')
  }

  function documentInput() {
    return fileInputs().find(isDocumentInput) || null
  }

  function bytesFromBase64(base64) {
    const clean = String(base64 || '').replace(/^data:.*?;base64,/, '')
    const binary = atob(clean)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
    return bytes
  }

  function unsupportedVisible() {
    const root = previewRoot()
    const text = `${textOf(root)} ${textOf(document.querySelector('#main'))}`
    return /not supported|غير مدعوم|unsupported/i.test(text)
  }

  function previewRoot() {
    const nodes = Array.from(document.querySelectorAll('[data-testid="media-editor"], [data-testid="popup-contents"], [data-animate-modal-body="true"], [data-testid="drawer-middle"]'))
    return nodes.find((node) => visible(node) && (
      node.querySelector('[data-testid="media-caption-input-container"], [data-testid="caption-input"], [data-testid="document-preview"], span[data-icon="preview-document"], span[data-icon="document"]')
      || /\.pdf/i.test(textOf(node))
    )) || null
  }

  function composeReady() {
    const root = previewRoot()
    if (!root) return false
    const caption = root.querySelector('[data-testid="media-caption-input-container"], [data-testid="caption-input"], div[contenteditable="true"]')
    const send = root.querySelector('[data-testid="send"], span[data-icon="send"], button[aria-label="Send"], button[aria-label="إرسال"]')
    const looksLikeDocument = /\.pdf/i.test(textOf(root)) || !!root.querySelector('span[data-icon="preview-document"], span[data-icon="document"], [data-testid="document-preview"]')
    return looksLikeDocument && !!((caption && visible(caption)) || (send && visible(send)))
  }

  function modelLooksLikeDocument(model) {
    if (!model) return false
    const type = String(model.type || model.mimetype || model.mediaType || model.__x_type || model.attributes?.type || model.attributes?.mimetype || '').toLowerCase()
    return type.includes('document') || type.includes('pdf') || type.includes('application')
  }

  async function waitForCompose(timeoutMs) {
    const started = Date.now()
    while (Date.now() - started < timeoutMs) {
      if (unsupportedVisible()) return { ok: false, error: 'واتساب رفض الملف لأنه غير مدعوم', debug: 'not-supported' }
      const model = latestMediaModel()
      if (composeReady() && (modelLooksLikeDocument(model) || !model)) return { ok: true }
      await sleep(200)
    }
    return {
      ok: false,
      error: 'الملف لم يظهر في خانة الكتابة',
      debug: composeReady() ? 'model-not-document' : 'no-compose-preview',
    }
  }

  function assignFile(input, file) {
    const transfer = new DataTransfer()
    transfer.items.add(file)
    input.files = transfer.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }

  async function tryProcessAttachments(file) {
    const mod = window.Store?.MediaPrep || findModule(['processAttachments'], (item) => typeof item?.processAttachments === 'function')
    if (!mod) return false
    try {
      await mod.processAttachments([file], 1, undefined, { asDocument: true })
      return true
    } catch {
      try {
        await mod.processAttachments({ attachments: [file], asDocument: true })
        return true
      } catch {
        return false
      }
    }
  }

  // Pasting into the chat box needs no menu, file dialog or pointer, so moving the mouse can't break it.
  function pasteFile(file) {
    const box = document.querySelector('#main footer [contenteditable="true"]')
    if (!box) return false
    const transfer = new DataTransfer()
    transfer.items.add(file)
    box.focus()
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))
    return true
  }

  async function attachInPage(payload) {
    await closeViewersAndDrafts()
    const opened = await verifyChat(payload.phone)
    if (!opened.ok) return opened
    resetMediaCollection()
    const file = new File([bytesFromBase64(payload.base64)], payload.filename || 'document.pdf', { type: 'application/pdf' })
    const done = async (via) => {
      const waited = await waitForCompose(7000)
      if (!stillVerified(payload.phone)) {
        await closeViewersAndDrafts()
        return changed()
      }
      return waited.ok ? { ok: true, via } : waited
    }

    if (!stillVerified(payload.phone)) return changed()
    if (await tryProcessAttachments(file)) {
      const result = await done('processAttachments')
      if (result.ok || result.abort) return result
    }

    if (!stillVerified(payload.phone)) return changed()
    if (!previewRoot() && pasteFile(file)) {
      const result = await done('paste')
      // a preview on screen means WhatsApp took the file: another route would add it twice
      if (result.ok || result.abort || previewRoot()) return result
    }

    if (!documentInput() && !(await openAttachMenu())) return { ok: false, error: 'تعذر فتح قائمة الإرفاق', debug: 'no-plus' }
    const input = documentInput()
    if (!input) return { ok: false, error: 'لم يظهر اختيار المستند', debug: 'no-document-input' }
    if (!stillVerified(payload.phone)) return changed()
    assignFile(input, file)
    return done('document-input')
  }

  function markDocumentInput() {
    document.querySelectorAll('input[data-tasahel-doc="1"]').forEach((input) => input.removeAttribute('data-tasahel-doc'))
    const input = documentInput()
    if (!input) return false
    input.setAttribute('data-tasahel-doc', '1')
    return true
  }

  function documentMenuPoint() {
    const nodes = Array.from(document.querySelectorAll('li, div[role="button"], button, span, div[aria-label]')).filter(visible)
    const hit = nodes.find((node) => {
      const label = textOf(node)
      const aria = `${node.getAttribute('aria-label') || ''} ${node.getAttribute('title') || ''}`
      const icon = node.getAttribute('data-icon') || node.querySelector?.('[data-icon]')?.getAttribute('data-icon') || ''
      return label === 'Document' || label === 'مستند' || aria === 'Document' || aria === 'مستند' || icon === 'document' || icon === 'attach-document'
    })
    if (!hit) return null
    const rect = hit.getBoundingClientRect()
    if (rect.width > 280 || rect.height > 80) return null
    return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) }
  }

  window.addEventListener('message', async (event) => {
    if (event.source !== window) return
    const data = event.data
    if (!data || data.source !== 'tasahel-wa-bridge') return
    if (data.type === 'WA_PAGE_READY') {
      window.postMessage({ source: 'tasahel-wa-page', type: 'ready' }, '*')
      return
    }
    const respond = (payload) => {
      window.postMessage({ source: 'tasahel-wa-page', requestId: data.requestId, ...payload }, '*')
    }
    try {
      if (data.type === 'WA_PAGE_CLEANUP') {
        await closeViewersAndDrafts()
        respond({ ok: true, via: 'cleanup' })
        return
      }
      if (data.type === 'WA_PAGE_PREPARE') {
        if (!data.payload?.markOnly) {
          await closeViewersAndDrafts()
          const opened = await verifyChat(data.payload?.phone)
          if (!opened.ok) {
            respond(opened)
            return
          }
          const menuOpen = !!documentInput() || !!documentMenuPoint()
          if (!menuOpen) await openAttachMenu()
        }
        if (!stillVerified(data.payload?.phone)) {
          respond(changed())
          return
        }
        const marked = markDocumentInput()
        const point = marked ? null : documentMenuPoint()
        if (!marked && !point) {
          respond({ ok: false, error: 'لم يظهر اختيار المستند في واتساب', debug: 'prepare-no-document', via: 'prepare' })
          return
        }
        respond({ ok: true, via: 'prepare', marked, point })
        return
      }
      if (data.type === 'WA_PAGE_OPEN') {
        respond(await openTargetChat(data.payload?.phone))
        return
      }
      if (data.type === 'WA_PAGE_CONFIRM') {
        respond(stillVerified(data.payload?.phone) ? { ok: true } : changed())
        return
      }
      if (data.type === 'WA_PAGE_ATTACH') {
        respond(await attachInPage(data.payload || {}))
        return
      }
      if (data.type === 'WA_PAGE_VERIFY') {
        const waited = await waitForCompose(8000)
        if (!stillVerified(data.payload?.phone)) {
          await closeViewersAndDrafts()
          respond(changed())
          return
        }
        respond(waited)
      }
    } catch (error) {
      respond({ ok: false, error: error?.message || 'فشل تجهيز واتساب', debug: 'page-exception' })
    }
  })

  window.postMessage({ source: 'tasahel-wa-page', type: 'ready' }, '*')
})()
