/** يمنع عجلة الماوس من تغيير قيمة حقول type="number" (المبالغ والأرقام). */
export function installPreventNumberInputScroll() {
  if (typeof document === 'undefined') return

  const onWheel = (e) => {
    const el = document.activeElement
    if (el instanceof HTMLInputElement && el.type === 'number') {
      e.preventDefault()
    }
  }

  document.addEventListener('wheel', onWheel, { passive: false, capture: true })
}

installPreventNumberInputScroll()
