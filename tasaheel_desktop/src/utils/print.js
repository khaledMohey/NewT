export const triggerPrint = async () => {
  try {
    if (typeof window !== 'undefined' && window.electronAPI?.printPage) {
      const res = await window.electronAPI.printPage()
      if (res?.success) return
    }
  } catch {
    // fallback to browser print
  }
  window.print()
}
