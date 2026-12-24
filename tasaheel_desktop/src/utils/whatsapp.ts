export const WA_EXTENSION_VERSION = '1.0.38'
export const WA_EXTENSION_ZIP = 'tasahel-whatsapp.zip'

const PAGE_SOURCE = 'app-source'
const EXT_SOURCE = 'app-source-wa'
const ATTACH_TIMEOUT_MS = 120000

type WaReply = {
  ok: boolean
  version?: string
  error?: string
  debug?: string
  via?: string
}

export function normalizePhone(raw: unknown): { ok: true; phone: string } | { ok: false; error: string } {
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

export function whatsappExtensionZipUrl() {
  const base = import.meta.env.BASE_URL || './'
  return new URL(`${base}${WA_EXTENSION_ZIP}`, window.location.href).href
}

export function downloadWhatsAppExtension() {
  const link = document.createElement('a')
  link.href = whatsappExtensionZipUrl()
  link.download = WA_EXTENSION_ZIP
  document.body.appendChild(link)
  link.click()
  link.remove()
}

function outdatedMessage(foundVersion?: string) {
  downloadWhatsAppExtension()
  const found = foundVersion ? ` النسخة المثبتة ${foundVersion}.` : ''
  return `إضافة واتساب قديمة أو غير مطابقة.${found} احذف الإضافة القديمة من chrome://extensions، ثم فك ضغط الملف الذي تم تنزيله وثبّته بـ Load unpacked. بعدها فعّل Allow access to file URLs واعمل Reload.`
}

function requestExtension(type: 'WA_PING' | 'WA_ATTACH', payload: Record<string, unknown>, timeoutMs: number): Promise<WaReply> {
  return new Promise((resolve) => {
    const requestId = `wa-${Date.now()}-${Math.random().toString(16).slice(2)}`
    const timer = window.setTimeout(() => {
      window.removeEventListener('message', onMessage)
      resolve({ ok: false, error: type === 'WA_PING' ? 'إضافة واتساب غير مثبتة' : 'انتهت مهلة إرفاق الملف', via: 'timeout' })
    }, timeoutMs)

    function onMessage(event: MessageEvent) {
      if (event.source !== window) return
      const data = event.data
      if (!data || data.source !== EXT_SOURCE || data.requestId !== requestId) return
      window.clearTimeout(timer)
      window.removeEventListener('message', onMessage)
      resolve({
        ok: !!data.ok,
        version: data.version,
        error: data.error || '',
        debug: data.debug || '',
        via: data.via || '',
      })
    }

    window.addEventListener('message', onMessage)
    window.postMessage({ source: PAGE_SOURCE, type, requestId, payload }, window.location.origin)
  })
}

export async function pingWhatsAppExtension(): Promise<WaReply> {
  const reply = await requestExtension('WA_PING', {}, 2500)
  if (!reply.ok && reply.via === 'timeout') {
    return { ok: false, error: 'إضافة واتساب غير مثبتة. نزّل الملف وثبّته من chrome://extensions بطريقة Load unpacked، وافتح واتساب ويب.', via: 'missing' }
  }
  if (reply.version !== WA_EXTENSION_VERSION) {
    return { ok: false, version: reply.version, error: outdatedMessage(reply.version), via: 'version' }
  }
  return reply
}

export async function attachPdfOnWhatsApp({
  phone,
  filename,
  base64,
  caption = '',
}: {
  phone: string
  filename: string
  base64: string
  caption?: string
}) {
  const normalized = normalizePhone(phone)
  if (!normalized.ok) return { ok: false, error: normalized.error }
  const ping = await pingWhatsAppExtension()
  if (!ping.ok) {
    if (ping.via === 'missing') downloadWhatsAppExtension()
    return ping
  }
  const reply = await requestExtension('WA_ATTACH', {
    phone: normalized.phone,
    filename,
    base64,
    caption: '',
  }, ATTACH_TIMEOUT_MS)
  if (reply.version && reply.version !== WA_EXTENSION_VERSION) {
    return { ok: false, error: outdatedMessage(reply.version), via: 'version' }
  }
  if (!reply.ok) {
    const debug = reply.debug ? ` (${reply.debug})` : ''
    return { ok: false, error: `${reply.error || 'تعذر تجهيز الملف في واتساب'}${debug}`, debug: reply.debug, via: reply.via }
  }
  return { ok: true, via: reply.via }
}

export async function htmlToPdfBase64(html: string) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
    import('html2canvas'),
    import('jspdf'),
  ])
  const frame = document.createElement('iframe')
  frame.style.position = 'fixed'
  frame.style.left = '-12000px'
  frame.style.top = '0'
  frame.style.width = '794px'
  frame.style.height = '1123px'
  frame.style.border = '0'
  document.body.appendChild(frame)
  const doc = frame.contentDocument
  if (!doc) {
    frame.remove()
    throw new Error('تعذر تجهيز ملف PDF')
  }
  doc.open()
  doc.write(html)
  doc.close()
  await new Promise((resolve) => setTimeout(resolve, 250))
  const images = Array.from(doc.images || [])
  await Promise.all(images.map((img) => (img.complete ? Promise.resolve() : new Promise((resolve) => {
    img.onload = resolve
    img.onerror = resolve
  }))))
  const canvas = await html2canvas(doc.body, {
    scale: 2,
    useCORS: true,
    backgroundColor: '#ffffff',
    windowWidth: 794,
  })
  frame.remove()
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' })
  const pageWidth = pdf.internal.pageSize.getWidth()
  const pageHeight = pdf.internal.pageSize.getHeight()
  const imgWidth = pageWidth
  const imgHeight = (canvas.height * imgWidth) / canvas.width
  const image = canvas.toDataURL('image/jpeg', 0.92)
  let offset = 0
  let page = 0
  while (offset < imgHeight) {
    if (page > 0) pdf.addPage()
    pdf.addImage(image, 'JPEG', 0, -offset, imgWidth, imgHeight)
    offset += pageHeight
    page += 1
  }
  const dataUri = pdf.output('datauristring')
  return dataUri.split(',')[1] || ''
}

export function capturePrintAreaHtml(selector = '.print-main, .print-root') {
  const source = (document.querySelector(selector) || document.querySelector('form') || document.querySelector('main')) as HTMLElement | null
  if (!source) throw new Error('لا يوجد مستند جاهز للإرسال')
  const clone = source.cloneNode(true) as HTMLElement
  clone.querySelectorAll('.print-hide, button, input, select, textarea').forEach((node) => {
    if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement || node instanceof HTMLSelectElement) {
      const span = document.createElement('span')
      span.textContent = node.value || ''
      node.replaceWith(span)
      return
    }
    node.remove()
  })
  return `<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><style>
    body{font-family:Tahoma,Arial,sans-serif;background:#fff;color:#111;padding:16px}
    *{color:#111 !important; box-shadow:none !important}
  </style></head><body>${clone.innerHTML}</body></html>`
}

export async function sendHtmlPdfOnWhatsApp({ phone, filename, html }: { phone: string; filename: string; html: string }) {
  const base64 = await htmlToPdfBase64(html)
  if (!base64) return { ok: false, error: 'تعذر إنشاء ملف PDF' }
  return attachPdfOnWhatsApp({ phone, filename, base64, caption: '' })
}
