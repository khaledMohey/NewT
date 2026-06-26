/** فتح HTML للطباعة/المعاينة بدون نوافذ منبثقة (iframe ملء الشاشة). */

export const HTML_DOC_OVERLAY_ID = 'tasaheel-html-doc-overlay'

const ensureOverlayPrintStyles = () => {
  if (typeof document === 'undefined') return
  if (document.getElementById('tasaheel-print-overlay-style')) return
  const s = document.createElement('style')
  s.id = 'tasaheel-print-overlay-style'
  s.textContent = `@media print { #${HTML_DOC_OVERLAY_ID} > div:first-child { display: none !important; } }`
  document.head.appendChild(s)
}

export const closeHtmlDocumentOverlay = () => {
  const el = document.getElementById(HTML_DOC_OVERLAY_ID)
  if (el) el.remove()
  if (typeof document !== 'undefined') {
    document.body.style.overflow = ''
  }
}

const patchFrameUi = (frameWin, onClose) => {
  if (!frameWin?.document) return
  try {
    frameWin.document.querySelectorAll('.btn-close').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault()
        onClose()
      })
    })
    frameWin.document.querySelectorAll('.btn-print, .btn-pdf').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault()
        try {
          frameWin.focus()
          frameWin.print()
        } catch {
          // ignore
        }
      })
    })
  } catch {
    // ignore cross-origin or timing issues
  }
}

/**
 * @param {string} html
 * @param {{ autoPrint?: boolean, closeAfterPrint?: boolean, delayPrintMs?: number, title?: string }} [options]
 * @returns {boolean}
 */
export const openHtmlDocument = (html, options = {}) => {
  if (typeof document === 'undefined' || !html) return false

  const {
    autoPrint = false,
    closeAfterPrint = false,
    delayPrintMs = 150,
    title = 'مستند',
  } = options

  closeHtmlDocumentOverlay()
  ensureOverlayPrintStyles()

  const overlay = document.createElement('div')
  overlay.id = HTML_DOC_OVERLAY_ID
  overlay.setAttribute('role', 'dialog')
  overlay.setAttribute('aria-label', title)
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:2147483647;background:#fff;display:flex;flex-direction:column;'

  const toolbar = document.createElement('div')
  toolbar.style.cssText =
    'flex:0 0 auto;display:flex;gap:8px;justify-content:flex-start;padding:8px 12px;background:#f1f5f9;border-bottom:1px solid #cbd5e1;direction:rtl;'
  toolbar.className = 'print-hide'

  const mkBtn = (label, bg, onClick) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = label
    b.style.cssText = `border:none;border-radius:8px;padding:8px 16px;font-size:13px;font-weight:600;cursor:pointer;background:${bg};color:#fff;`
    b.addEventListener('click', onClick)
    return b
  }

  const iframe = document.createElement('iframe')
  iframe.setAttribute('title', title)
  iframe.style.cssText = 'flex:1 1 auto;width:100%;border:none;background:#fff;'

  overlay.appendChild(toolbar)
  overlay.appendChild(iframe)
  document.body.appendChild(overlay)
  document.body.style.overflow = 'hidden'

  const cleanup = () => closeHtmlDocumentOverlay()
  let cleaned = false
  const safeCleanup = () => {
    if (cleaned) return
    cleaned = true
    cleanup()
  }

  toolbar.appendChild(
    mkBtn('طباعة', '#0d9488', () => {
      try {
        iframe.contentWindow?.focus()
        iframe.contentWindow?.print()
      } catch {
        // ignore
      }
    })
  )
  toolbar.appendChild(
    mkBtn('حفظ PDF', '#1e40af', () => {
      try {
        iframe.contentWindow?.focus()
        iframe.contentWindow?.print()
      } catch {
        // ignore
      }
    })
  )
  toolbar.appendChild(mkBtn('إغلاق', '#64748b', safeCleanup))

  const doc = iframe.contentDocument || iframe.contentWindow?.document
  if (!doc) {
    safeCleanup()
    return false
  }

  doc.open()
  doc.write(html)
  doc.close()

  const frameWin = iframe.contentWindow
  if (!frameWin) {
    safeCleanup()
    return false
  }

  const onFrameReady = () => {
    patchFrameUi(frameWin, safeCleanup)
    if (autoPrint) {
      setTimeout(() => {
        try {
          frameWin.focus()
          frameWin.print()
        } catch {
          // ignore
        }
      }, delayPrintMs)
    }
  }

  iframe.addEventListener('load', onFrameReady)
  if (frameWin.document?.readyState === 'complete') onFrameReady()

  if (closeAfterPrint) {
    frameWin.addEventListener('afterprint', safeCleanup)
    setTimeout(safeCleanup, 120000)
  }

  return true
}

/** طباعة: يفتح المعاينة ويغلقها بعد الطباعة. مرّر autoPrint:true إذا لم يكن HTML فيه طباعة تلقائية. */
export const printHtmlDocument = (html, options = {}) =>
  openHtmlDocument(html, { autoPrint: false, closeAfterPrint: true, ...options })
