const blobUrls = new Map()

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || (message.type !== 'WA_OFFSCREEN_BLOB' && message.type !== 'WA_OFFSCREEN_REVOKE')) return false
  if (message.type === 'WA_OFFSCREEN_REVOKE') {
    const url = blobUrls.get(message.token)
    if (url) {
      URL.revokeObjectURL(url)
      blobUrls.delete(message.token)
    }
    sendResponse({ ok: true })
    return false
  }
  try {
    const clean = String(message.base64 || '').replace(/^data:.*?;base64,/, '')
    const binary = atob(clean)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
    const blob = new Blob([bytes], { type: 'application/octet-stream' })
    const url = URL.createObjectURL(blob)
    const token = `blob-${Date.now()}-${Math.random().toString(16).slice(2)}`
    blobUrls.set(token, url)
    sendResponse({ ok: true, url, token })
  } catch (error) {
    sendResponse({ ok: false, error: error?.message || 'تعذر تجهيز الملف', debug: 'offscreen-blob' })
  }
  return false
})
