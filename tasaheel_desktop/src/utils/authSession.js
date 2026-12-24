/** Session idle timeout + global logout hook for expired tokens. */

export const AUTH_IDLE_TIMEOUT_MS = 30 * 60 * 1000
export const AUTH_LAST_ACTIVITY_KEY = 'auth_last_activity_at'
export const AUTH_LOGOUT_REASON_KEY = 'auth_logout_reason'

let logoutHandler = null

export const registerAuthLogout = (handler) => {
  logoutHandler = typeof handler === 'function' ? handler : null
}

export const setAuthLogoutReason = (reason) => {
  if (reason && typeof sessionStorage !== 'undefined') {
    sessionStorage.setItem(AUTH_LOGOUT_REASON_KEY, String(reason))
  }
}

export const consumeAuthLogoutReason = () => {
  if (typeof sessionStorage === 'undefined') return ''
  const reason = sessionStorage.getItem(AUTH_LOGOUT_REASON_KEY) || ''
  if (reason) sessionStorage.removeItem(AUTH_LOGOUT_REASON_KEY)
  return reason
}

export const hasActiveAuthSession = () => {
  const token = typeof localStorage !== 'undefined' ? localStorage.getItem('access_token') : ''
  return !!(token && token !== 'demo-offline')
}

export const touchAuthActivity = () => {
  if (!hasActiveAuthSession()) return
  localStorage.setItem(AUTH_LAST_ACTIVITY_KEY, String(Date.now()))
}

export const clearAuthActivity = () => {
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(AUTH_LAST_ACTIVITY_KEY)
  }
}

export const isAuthIdleExpired = () => {
  if (!hasActiveAuthSession()) return false
  const raw = localStorage.getItem(AUTH_LAST_ACTIVITY_KEY)
  const last = Number(raw || 0)
  if (!last) return false
  return Date.now() - last > AUTH_IDLE_TIMEOUT_MS
}

export const triggerAuthLogout = async (reason = 'انتهت الجلسة. سجّل الدخول مرة أخرى.') => {
  setAuthLogoutReason(reason)
  if (logoutHandler) {
    await logoutHandler(reason)
    return true
  }
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem('access_token')
    localStorage.removeItem('refresh_token')
    localStorage.removeItem('user')
    localStorage.removeItem('permissions')
    clearAuthActivity()
  }
  if (typeof window !== 'undefined') {
    window.location.hash = '#/login'
    window.location.reload()
  }
  return false
}
