export const FULFILLMENT_FILE_ACCEPT = 'image/*,.pdf,application/pdf'

export const isFulfillmentPdf = (src) => {
  const s = String(src || '')
  return s.startsWith('data:application/pdf') || /\.pdf(\?|$)/i.test(s)
}

/** قراءة ملفات (صور أو PDF) كـ data URLs */
export const readFilesAsDataUrls = (files) => new Promise((resolve) => {
  const list = Array.from(files || [])
  if (!list.length) {
    resolve([])
    return
  }
  let completed = 0
  const results = new Array(list.length)
  list.forEach((file, i) => {
    const reader = new FileReader()
    reader.onload = () => {
      results[i] = reader.result
      completed += 1
      if (completed === list.length) resolve(results.filter(Boolean))
    }
    reader.onerror = () => {
      completed += 1
      if (completed === list.length) resolve(results.filter(Boolean))
    }
    reader.readAsDataURL(file)
  })
})

/** جمع الملفات من مفتاح مصفوفة أو صورة قديمة واحدة */
export const getFulfillmentFiles = (data, imagesKey, legacyImageKey = null) => {
  if (!data || !imagesKey) return []
  const arr = data[imagesKey]
  if (Array.isArray(arr)) {
    const filtered = arr.filter((x) => x != null && String(x).trim())
    if (filtered.length) return filtered
  }
  const legacy = legacyImageKey || imagesKey.replace(/_images$/, '_image')
  const single = data[legacy]
  if (single != null && String(single).trim()) return [single]
  return []
}

/** هل يوجد ملف واحد على الأقل لبند الاستيفاء؟ */
export const hasFulfillmentFiles = (data, key) => {
  if (!data || !key) return false
  return getFulfillmentFiles(data, `${key}_images`, `${key}_image`).length > 0
}
