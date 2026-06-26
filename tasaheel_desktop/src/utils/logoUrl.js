/** مسارات الشعار — تعمل مع Vite و Electron (file://) عبر base النسبي */
export function getLogoSrc(isDark) {
  const base = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || './'
  const normalized = base.endsWith('/') ? base : `${base}/`
  return `${normalized}${isDark ? 'darkmode' : 'lightmode'}.png`
}

export function resolveLogoUrl(isDark = false) {
  if (typeof window === 'undefined') return getLogoSrc(isDark)
  try {
    return new URL(getLogoSrc(isDark), window.location.href).href
  } catch {
    return getLogoSrc(isDark)
  }
}
