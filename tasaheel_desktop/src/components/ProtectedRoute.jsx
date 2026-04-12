import { Navigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'

const ProtectedRoute = ({ children, permission, permissionAny, adminOnly }) => {
  const { user, loading, hasPermission } = useAuth()

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-primary">جاري التحميل...</div>
      </div>
    )
  }

  if (!user) {
    return <Navigate to="/login" replace />
  }

  if (adminOnly && user.role !== 'Admin') {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-red-600">هذه الصفحة للمدير فقط</div>
      </div>
    )
  }

  if (permissionAny && Array.isArray(permissionAny) && permissionAny.length > 0) {
    const ok = permissionAny.some((p) => hasPermission(p))
    if (!ok) {
      return (
        <div className="min-h-screen flex items-center justify-center">
          <div className="text-red-600">ليس لديك صلاحية للوصول إلى هذه الصفحة</div>
        </div>
      )
    }
  } else if (permission && !hasPermission(permission)) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-red-600">ليس لديك صلاحية للوصول إلى هذه الصفحة</div>
      </div>
    )
  }

  return children
}

export default ProtectedRoute
