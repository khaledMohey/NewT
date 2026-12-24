import { useState } from 'react'
import { capturePrintAreaHtml, sendHtmlPdfOnWhatsApp } from '../utils/whatsapp'

export default function WhatsAppSendButton({
  phone,
  filename = 'document.pdf',
  html,
  getHtml,
  printSelector,
  label = 'واتساب',
  className = 'px-3 py-1.5 rounded-lg bg-green-600 hover:bg-green-500 text-white text-sm font-medium disabled:opacity-50',
  disabled = false,
  onResult,
}) {
  const [busy, setBusy] = useState(false)

  const handleClick = async (event) => {
    event?.preventDefault?.()
    event?.stopPropagation?.()
    if (busy || disabled) return
    setBusy(true)
    try {
      const resolvedHtml = typeof getHtml === 'function' ? await getHtml() : (html || capturePrintAreaHtml(printSelector))
      const result = await sendHtmlPdfOnWhatsApp({
        phone,
        filename,
        html: resolvedHtml,
      })
      if (onResult) onResult(result)
      else if (!result?.ok) window.alert(result?.error || 'تعذر تجهيز الملف في واتساب')
      else window.alert('الملف اتجهز في خانة الكتابة على واتساب. الإرسال يدوي.')
    } catch (error) {
      const result = { ok: false, error: error?.message || 'تعذر تجهيز الملف' }
      if (onResult) onResult(result)
      else window.alert(result.error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <button type="button" onClick={handleClick} disabled={disabled || busy} className={className} title="تجهيز PDF في واتساب بدون إرسال">
      {busy ? 'جاري التجهيز...' : label}
    </button>
  )
}
