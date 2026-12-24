import { createContext, useContext, useState, useEffect, useCallback } from 'react'
import axios from 'axios'
import { DASHBOARD_PERMISSIONS } from '../config/dashboardPermissions'
import {
  clearAuthActivity,
  isAuthIdleExpired,
  setAuthLogoutReason,
  touchAuthActivity,
} from '../utils/authSession'

const AuthContext = createContext()

export const useAuth = () => {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null)
  const [permissions, setPermissions] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const token = localStorage.getItem('access_token')
    const storedUser = localStorage.getItem('user')
    const storedPermissions = localStorage.getItem('permissions')
    const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:8000'

    if (token && storedUser) {
      if (token !== 'demo-offline' && isAuthIdleExpired()) {
        localStorage.removeItem('access_token')
        localStorage.removeItem('refresh_token')
        localStorage.removeItem('user')
        localStorage.removeItem('permissions')
        clearAuthActivity()
        setAuthLogoutReason('انتهت الجلسة بعد 30 دقيقة بدون نشاط. سجّل الدخول مرة أخرى.')
      } else {
        const u = JSON.parse(storedUser)
        setUser(u)
        window.__currentUser = u
        setPermissions(storedPermissions ? JSON.parse(storedPermissions) : [])
        if (token !== 'demo-offline') touchAuthActivity()
        if (window.electronAPI) {
          window.electronAPI.authSetToken(token)
          window.electronAPI.authSetSyncApiUrl(apiUrl)
        } else {
          axios.defaults.headers.common['Authorization'] = `Bearer ${token}`
        }
      }
    } else if (window.electronAPI) {
      window.electronAPI.authSetToken(null)
      window.electronAPI.authSetSyncApiUrl(apiUrl)
    }
    setLoading(false)
  }, [])

  // مزامنة المستخدم الحالي مع window.__currentUser (للاستخدام في withUserContext عند إنشاء السجلات)
  useEffect(() => {
    window.__currentUser = user
  }, [user])

  const getDeviceId = () => {
    let id = typeof localStorage !== 'undefined' && localStorage.getItem('device_id')
    if (!id) {
      id = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0
        return (c === 'x' ? r : (r & 3) | 8).toString(16)
      })
      if (typeof localStorage !== 'undefined') localStorage.setItem('device_id', id)
    }
    return id
  }

  const login = async (username, password) => {
    try {
      const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:8000'
      const response = await axios.post(`${apiUrl}/api/auth/login/`, {
        username,
        password,
        device_id: getDeviceId(),
      })

      const { access, refresh, user: userData, permissions: userPermissions } = response.data

      localStorage.setItem('access_token', access)
      localStorage.setItem('refresh_token', refresh)
      localStorage.setItem('user', JSON.stringify(userData))
      localStorage.setItem('permissions', JSON.stringify(userPermissions))

      // Set token in Electron
      if (window.electronAPI) {
        window.electronAPI.authSetToken(access)
        window.electronAPI.authSetSyncApiUrl(apiUrl)
      } else {
        axios.defaults.headers.common['Authorization'] = `Bearer ${access}`
      }

      setUser(userData)
      setPermissions(userPermissions)
      window.__currentUser = userData
      touchAuthActivity()

      return { success: true }
    } catch (error) {
      // وضع عدم الاتصال: إذا أدخل admin/admin123 والخطأ ليس 401 (بيانات خاطئة من الخادم) — سجّل دخول محلياً
      const isWrongPassword = error.response?.status === 401
      const validDemoCreds = String(username || '').trim().toLowerCase() === 'admin' && String(password || '') === 'admin123'
      if (validDemoCreds && !isWrongPassword) {
        const allPerms = DASHBOARD_PERMISSIONS.map((p) => p.code)
        const demoUser = {
          id: 'demo-1',
          username: 'admin',
          role: 'Admin',
          is_active: true,
          branch: 'tagamoa',
        }
        localStorage.setItem('access_token', 'demo-offline')
        localStorage.setItem('user', JSON.stringify(demoUser))
        localStorage.setItem('permissions', JSON.stringify(allPerms))
        if (window.electronAPI) window.electronAPI.authSetToken('demo-offline')
        setUser(demoUser)
        setPermissions(allPerms)
        window.__currentUser = demoUser
        return { success: true }
      }
      const errMsg =
        error.response?.data?.error ||
        error.response?.data?.detail ||
        (typeof error.response?.data === 'string' ? error.response.data : null) ||
        (error.response?.status === 401 ? 'اسم المستخدم أو كلمة المرور الذي أدخلته غير صحيح. يرجى التحقق والمحاولة مرة أخرى.' : null) ||
        (error.code === 'ERR_NETWORK' ? 'تعذر الاتصال بالسيرفر. تحقق من الاتصال وحاول مرة أخرى.' : 'حدث خطأ أثناء تسجيل الدخول. حاول مرة أخرى.')
      return { success: false, error: errMsg }
    }
  }

  const logout = useCallback(async () => {
    const token = localStorage.getItem('access_token')
    const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:8000'
    if (token && token !== 'demo-offline' && apiUrl && typeof localStorage !== 'undefined') {
      try {
        await axios.post(`${apiUrl}/api/auth/logout/`, { device_id: getDeviceId() }, {
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        })
      } catch (_) {}
    }
    window.__currentUser = null
    localStorage.removeItem('access_token')
    localStorage.removeItem('refresh_token')
    localStorage.removeItem('user')
    localStorage.removeItem('permissions')
    clearAuthActivity()
    
    if (window.electronAPI) {
      window.electronAPI.authSetToken(null)
    } else {
      delete axios.defaults.headers.common['Authorization']
    }
    
    setUser(null)
    setPermissions([])
  }, [])

  const updateCachedUser = (nextUser) => {
    if (!nextUser) return
    setUser(nextUser)
    window.__currentUser = nextUser
    localStorage.setItem('user', JSON.stringify(nextUser))
  }

  const hasPermission = (permissionCode) => {
    if (user?.role === 'Admin') return true
    return permissions.includes(permissionCode)
  }

  const value = {
    user,
    permissions,
    login,
    logout,
    updateCachedUser,
    hasPermission,
    loading,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
