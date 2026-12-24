(() => {
  if (window.__tasahelWaPage) return
  window.__tasahelWaPage = true

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const textOf = (el) => String(el?.innerText || el?.textContent || '').replace(/\s+/g, ' ').trim()
  const digits = (value) => String(value || '').replace(/\D/g, '')
  const last10 = (value) => digits(value).slice(-10)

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

  const SELF_LABELS = new Set(['مراسلة نفسك', 'message yourself', 'you', '(you)', 'أنت'])

  function isSelfChatText(text) {
    return SELF_LABELS.has(String(text || '').trim().toLowerCase())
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

  function chatIdPhone(chat) {
    const id = chat?.id?._serialized || chat?.id?.user || chat?.id || ''
    return digits(id)
  }

  function currentChatPhone() {
    const main = document.querySelector('#main')
    if (!main) return ''
    const nodes = [main, ...main.querySelectorAll('[data-id]')]
    for (const node of nodes) {
      const id = digits(node.getAttribute?.('data-id') || '')
      if (id.length >= 10) return id
    }
    return digits(textOf(main.querySelector('header')))
  }

  function chatMatchesPhone(phone) {
    const want = last10(phone)
    if (!want || !document.querySelector('#main')) return false
    const current = currentChatPhone()
    if (current && current.endsWith(want)) return true
    const header = textOf(document.querySelector('#main header'))
    return last10(header) === want
  }

  function headerIsSelf() {
    const header = document.querySelector('#main header')
    if (!header) return false
    const title = textOf(header.querySelector('span[title], span[dir="auto"]') || header)
    return isSelfChatText(title)
  }

  async function waitForChat(phone, timeoutMs) {
    const started = Date.now()
    while (Date.now() - started < timeoutMs) {
      if (chatMatchesPhone(phone)) return true
      if (document.querySelector('#main') && !headerIsSelf()) {
        const header = textOf(document.querySelector('#main header'))
        if (header && last10(header) === last10(phone)) return true
      }
      await sleep(200)
    }
    return chatMatchesPhone(phone)
  }

  function queryVisible(selectors) {
    for (const selector of selectors) {
      const nodes = Array.from(document.querySelectorAll(selector))
      const hit = nodes.find((node) => visible(node) || node.matches('input, [contenteditable="true"]'))
      if (hit && (visible(hit) || hit.getClientRects().length)) return hit
    }
    return null
  }

  function searchBox() {
    return queryVisible([
      'div[contenteditable="true"][aria-label="Search name or number"]',
      'div[contenteditable="true"][aria-label="البحث عن اسم أو رقم"]',
      'div[contenteditable="true"][aria-label*="اسم أو رقم"]',
      'div[contenteditable="true"][aria-label*="Search name"]',
      'input[aria-label*="Search or start"]',
      'input[placeholder*="Search or start"]',
      'input[placeholder*="بحث"]',
      'input[aria-label*="بحث"]',
      '[data-testid="chat-list-search"]',
      'div[contenteditable="true"][data-tab="3"]',
      '#side div[contenteditable="true"]',
      '#pane-side div[contenteditable="true"]',
      'div[title="Search input textbox"]',
      'div[role="textbox"][contenteditable="true"]',
    ])
  }

  function newChatButton() {
    return queryVisible([
      '[data-icon="new-chat-outline"]',
      'button[aria-label="New chat"]',
      'div[aria-label="New chat"]',
      'button[aria-label="دردشة جديدة"]',
      'div[aria-label="دردشة جديدة"]',
      'button[aria-label="محادثة جديدة"]',
      '[title="New chat"]',
      '[title="دردشة جديدة"]',
      '[data-icon="chat"]',
    ])
  }

  async function typeInto(el, text) {
    if (!el) return false
    clickEl(el)
    el.focus()
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(el, '')
      el.dispatchEvent(new Event('input', { bubbles: true }))
      setter?.call(el, text)
      el.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
      return true
    }
    document.execCommand('selectAll', false, null)
    document.execCommand('delete', false, null)
    for (const ch of text) {
      el.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true }))
      document.execCommand('insertText', false, ch)
      el.dispatchEvent(new InputEvent('input', { bubbles: true, data: ch, inputType: 'insertText' }))
      el.dispatchEvent(new KeyboardEvent('keyup', { key: ch, bubbles: true }))
      await sleep(25)
    }
    el.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }))
    return true
  }

  function resultRows() {
    return Array.from(document.querySelectorAll([
      '#pane-side [role="listitem"]',
      '#pane-side [role="row"]',
      '#pane-side [data-testid="cell-frame-container"]',
      '#side [role="listitem"]',
      '#side [role="button"]',
      '[data-testid="chat-list"] [role="listitem"]',
      'div[role="listitem"]',
      'div[role="gridcell"]',
      'span[title]',
    ].join(','))).filter((node) => visible(node))
  }

  function rowMatchesPhone(row, phone) {
    const want = last10(phone)
    if (!want) return false
    const label = `${textOf(row)} ${row.getAttribute?.('title') || ''} ${row.getAttribute?.('data-id') || ''}`
    if (isSelfChatText(textOf(row)) && !digits(label).endsWith(want)) return false
    return digits(label).endsWith(want) || digits(label).includes(want)
  }

  async function clickMatchingResult(phone) {
    const started = Date.now()
    while (Date.now() - started < 3500) {
      const rows = resultRows()
      const match = rows.find((row) => rowMatchesPhone(row, phone))
      if (match) {
        const before = `${currentChatPhone()}|${textOf(document.querySelector('#main header'))}`
        clickEl(match)
        if (await waitForChat(phone, 4000)) return true
        const after = `${currentChatPhone()}|${textOf(document.querySelector('#main header'))}`
        if (document.querySelector('#main') && !headerIsSelf() && after !== before) return true
      }
      await sleep(250)
    }
    return false
  }

  async function openViaSearch(phone) {
    const local = `0${last10(phone)}`
    const intl = digits(phone)
    let box = searchBox()
    if (!box) {
      const neu = newChatButton()
      if (neu) {
        clickEl(neu)
        await sleep(700)
        box = searchBox()
      }
    }
    if (!box) return false
    await typeInto(box, local)
    if (await clickMatchingResult(phone)) return true
    await typeInto(box, intl)
    if (await clickMatchingResult(phone)) return true

    const neu = newChatButton()
    if (neu) {
      clickEl(neu)
      await sleep(800)
      const fresh = searchBox()
      if (fresh) {
        await typeInto(fresh, local)
        if (await clickMatchingResult(phone)) return true
        await typeInto(fresh, intl)
        if (await clickMatchingResult(phone)) return true
      }
    }
    return false
  }

  async function openViaInternal(phone) {
    const target = digits(phone)
    const chats = chatCollection()
    if (!chats || typeof chats.find !== 'function') return false
    const ids = [`${target}@c.us`, `${target}@s.whatsapp.net`]
    for (const id of ids) {
      try {
        const chat = await Promise.race([
          chats.find(id),
          sleep(2500).then(() => null),
        ])
        if (!chat) continue
        const chatPhone = chatIdPhone(chat)
        if (chatPhone && !chatPhone.endsWith(last10(target))) continue
        const cmd = window.Store?.Cmd || findModule(['openChatBottom'], (mod) => typeof mod?.openChatBottom === 'function' || typeof mod?.openChatAt === 'function')
        if (cmd?.openChatBottom) await cmd.openChatBottom(chat)
        else if (cmd?.openChatAt) await cmd.openChatAt(chat)
        else continue
        if (await waitForChat(phone, 3000)) return true
      } catch {
        // try the next id, then the visible chat list
      }
    }
    return false
  }

  async function openChatByPhone(phone) {
    if (chatMatchesPhone(phone)) return { ok: true, via: 'already-open' }
    if (await openViaInternal(phone)) return { ok: true, via: 'internal' }
    if (await openViaSearch(phone)) return { ok: true, via: 'search' }
    const debug = [
      searchBox() ? 'search-found' : 'no-search',
      newChatButton() ? 'new-chat-found' : 'no-new-chat',
      document.querySelector('#main') ? 'main-open' : 'main-missing',
    ].join(',')
    return { ok: false, error: 'لم يتم فتح شات العميل في واتساب', debug }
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

  function isDocumentInput(input) {
    const accept = String(input.getAttribute('accept') || '').trim().toLowerCase()
    if (!accept || accept === '*' || accept === '*/*') return true
    if (accept.includes('image/') && !accept.includes('pdf') && !accept.includes('.pdf') && !accept.includes('*') && !accept.includes('application')) return false
    if (accept.includes('audio/') && !accept.includes('pdf') && !accept.includes('*')) return false
    return accept.includes('pdf') || accept.includes('.pdf') || accept.includes('*') || accept.includes('application')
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

  async function attachInPage(payload) {
    await closeViewersAndDrafts()
    const opened = await openChatByPhone(payload.phone)
    if (!opened.ok) return opened
    await closeViewersAndDrafts()
    resetMediaCollection()
    const file = new File([bytesFromBase64(payload.base64)], payload.filename || 'document.pdf', { type: 'application/pdf' })
    const menuOpened = await openAttachMenu()
    if (!menuOpened) return { ok: false, error: 'تعذر فتح قائمة الإرفاق', debug: 'no-plus' }

    const processed = await tryProcessAttachments(file)
    if (processed) {
      const waited = await waitForCompose(7000)
      if (waited.ok) return { ok: true, via: 'processAttachments' }
    }

    if (!documentInput()) await openAttachMenu()
    const input = documentInput()
    if (!input) return { ok: false, error: 'لم يظهر اختيار المستند', debug: 'no-document-input' }
    assignFile(input, file)
    const waited = await waitForCompose(7000)
    if (waited.ok) return { ok: true, via: 'document-input' }
    return waited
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
          const opened = await openChatByPhone(data.payload?.phone)
          if (!opened.ok) {
            respond(opened)
            return
          }
          const menuOpen = !!documentInput() || !!documentMenuPoint()
          if (!menuOpen) await openAttachMenu()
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
      if (data.type === 'WA_PAGE_ATTACH') {
        respond(await attachInPage(data.payload || {}))
        return
      }
      if (data.type === 'WA_PAGE_VERIFY') {
        respond(await waitForCompose(8000))
      }
    } catch (error) {
      respond({ ok: false, error: error?.message || 'فشل تجهيز واتساب', debug: 'page-exception' })
    }
  })

  window.postMessage({ source: 'tasahel-wa-page', type: 'ready' }, '*')
})()
