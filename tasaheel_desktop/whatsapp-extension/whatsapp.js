(() => {
  if (window.__tasahelWaBridge) return
  window.__tasahelWaBridge = true
  const VERSION = chrome.runtime.getManifest().version

  let pageReady = document.documentElement.dataset.tasahelWaReady === '1'

  window.addEventListener('message', (event) => {
    if (event.source !== window) return
    const data = event.data
    if (data?.source === 'tasahel-wa-page' && data?.type === 'ready') {
      pageReady = true
      document.documentElement.dataset.tasahelWaReady = '1'
    }
  })

  const injectPage = () => {
    if (document.documentElement.dataset.tasahelWaPage) return
    document.documentElement.dataset.tasahelWaPage = VERSION
    const script = document.createElement('script')
    script.src = chrome.runtime.getURL('page.js')
    script.async = false
    ;(document.head || document.documentElement).appendChild(script)
    script.onload = () => script.remove()
  }

  const waitForPage = async () => {
    injectPage()
    if (document.documentElement.dataset.tasahelWaPage !== VERSION) return false
    const started = Date.now()
    while (!pageReady && Date.now() - started < 4000) {
      window.postMessage({ source: 'tasahel-wa-bridge', type: 'WA_PAGE_READY' }, '*')
      await new Promise((resolve) => setTimeout(resolve, 40))
    }
    return pageReady
  }

  const callPage = (message) => new Promise((resolve) => {
    const requestId = message.requestId || `wa-${Date.now()}`
    const timeoutMs = message.type === 'WA_PAGE_OPEN' ? 40000 : message.type === 'WA_PAGE_ATTACH' ? 32000 : message.type === 'WA_PAGE_PREPARE' ? 18000 : 12000
    const timer = setTimeout(() => {
      window.removeEventListener('message', onMessage)
      resolve({ ok: false, error: 'انتهت مهلة تجهيز الملف داخل واتساب', debug: 'page-timeout', via: 'whatsapp' })
    }, timeoutMs)

    function onMessage(event) {
      if (event.source !== window) return
      const data = event.data
      if (!data || data.source !== 'tasahel-wa-page' || data.requestId !== requestId) return
      clearTimeout(timer)
      window.removeEventListener('message', onMessage)
      resolve(data)
    }

    window.addEventListener('message', onMessage)
    window.postMessage({ source: 'tasahel-wa-bridge', requestId, type: message.type, payload: message.payload || {} }, '*')
  })

  const PAGE_TYPES = new Set(['WA_PAGE_PING', 'WA_PAGE_OPEN', 'WA_PAGE_CONFIRM', 'WA_PAGE_ATTACH', 'WA_PAGE_PREPARE', 'WA_PAGE_CLEANUP', 'WA_PAGE_VERIFY'])

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !PAGE_TYPES.has(message.type)) return false
    if (message.type === 'WA_PAGE_PING') {
      waitForPage().then((ready) => sendResponse({ ok: ready, via: 'whatsapp-ping' }))
      return true
    }
    waitForPage().then((ready) => {
      if (!ready) {
        sendResponse({ ok: false, error: 'تعذر تشغيل منطق واتساب داخل الصفحة', debug: 'page-not-ready', via: 'whatsapp' })
        return
      }
      return callPage(message).then(sendResponse)
    })
    return true
  })
})()
