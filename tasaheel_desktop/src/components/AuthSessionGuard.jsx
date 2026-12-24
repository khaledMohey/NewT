import { useCallback, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import {
  isAuthIdleExpired,
  registerAuthLogout,
  setAuthLogoutReason,
  touchAuthActivity,
} from '../utils/authSession'

const IDLE_CHECK_MS = 60 * 1000
const ACTIVITY_THROTTLE_MS = 15 * 1000

const AuthSessionGuard = () => {
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  const forceLogout = useCallback(async (reason) => {
    if (reason) setAuthLogoutReason(reason)
    await logout()
    navigate('/login', { replace: true })
  }, [logout, navigate])

  useEffect(() => {
    registerAuthLogout(forceLogout)
    return () => registerAuthLogout(null)
  }, [forceLogout])

  useEffect(() => {
    if (!user) return undefined

    touchAuthActivity()

    let lastTouch = 0
    const onActivity = () => {
      const now = Date.now()
      if (now - lastTouch < ACTIVITY_THROTTLE_MS) return
      lastTouch = now
      touchAuthActivity()
    }

    const events = ['mousedown', 'keydown', 'scroll', 'touchstart', 'click']
    events.forEach((eventName) => window.addEventListener(eventName, onActivity, { passive: true }))

    const intervalId = window.setInterval(() => {
      if (isAuthIdleExpired()) {
        forceLogout('انتهت الجلسة بعد 30 دقيقة بدون نشاط. سجّل الدخول مرة أخرى.')
      }
    }, IDLE_CHECK_MS)

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && isAuthIdleExpired()) {
        forceLogout('انتهت الجلسة بعد 30 دقيقة بدون نشاط. سجّل الدخول مرة أخرى.')
      }
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      events.forEach((eventName) => window.removeEventListener(eventName, onActivity))
      window.clearInterval(intervalId)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [user, forceLogout])

  useEffect(() => {
    if (!user) return
    if (isAuthIdleExpired()) {
      forceLogout('انتهت الجلسة بعد 30 دقيقة بدون نشاط. سجّل الدخول مرة أخرى.')
    }
  }, [user, forceLogout])

  return null
}

export default AuthSessionGuard
