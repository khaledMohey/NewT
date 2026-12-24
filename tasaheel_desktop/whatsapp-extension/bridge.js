(() => {
  const PAGE_SOURCE = 'app-source'
  const EXT_SOURCE = 'app-source-wa'
  const VERSION = chrome.runtime.getManifest().version

  const reply = (requestId, payload) => {
    window.postMessage({
      source: EXT_SOURCE,
      requestId,
      ok: !!payload.ok,
      version: VERSION,
      error: payload.error || '',
      debug: payload.debug || '',
      via: payload.via || 'bridge',
    }, window.location.origin)
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return
    const data = event.data
    if (!data || data.source !== PAGE_SOURCE) return
    if (data.type !== 'WA_PING' && data.type !== 'WA_ATTACH') return
    const requestId = data.requestId
    chrome.runtime.sendMessage({
      type: data.type,
      requestId,
      payload: data.payload || {},
    }, (response) => {
      const err = chrome.runtime.lastError
      if (err) {
        reply(requestId, { ok: false, error: err.message || 'تعذر التواصل مع الإضافة', via: 'bridge' })
        return
      }
      reply(requestId, response || { ok: false, error: 'لا يوجد رد من الإضافة', via: 'bridge' })
    })
  })

  window.postMessage({
    source: EXT_SOURCE,
    requestId: 'ready',
    ok: true,
    version: VERSION,
    error: '',
    debug: '',
    via: 'ready',
  }, window.location.origin)
})()
