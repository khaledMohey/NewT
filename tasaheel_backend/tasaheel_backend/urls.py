"""
URL configuration for tasaheel_backend project.
"""
from django.contrib import admin
from django.urls import path, include, re_path
from django.http import JsonResponse
from django.views.decorators.http import require_http_methods
from django.conf import settings
from django.views.static import serve
from users.views import (
    EmployeeCreateView, EmployeeListView, EmployeeUpdateView, EmployeeDeleteView,
    change_employee_password_view, update_manager_profile_view,
    get_manager_settings_view, get_monthly_targets_view, update_monthly_targets_view, logout_device_view,
    profile_view, employee_profile_admin_view,
)

@require_http_methods(["GET"])
def api_root(request):
    """API Root endpoint"""
    return JsonResponse({
        'message': 'تساهيل API',
        'version': '1.0.0',
        'endpoints': {
            'auth': {
                'login': '/api/auth/login/',
                'refresh': '/api/auth/refresh/',
            },
            'employees': {
                'list': '/api/employees/',
                'create': '/api/employees/create/',
            },
            'permissions': '/api/permissions/',
            'sync': {
                'push': '/api/sync/push/',
                'pull': '/api/sync/pull/',
            },
            'core': {
                'customers': '/api/core/customers/',
                'establishments': '/api/core/establishments/',
                'pharmacy_licenses': '/api/core/pharmacy-licenses/',
            },
        }
    })

urlpatterns = [
    path('', api_root, name='api-root'),
    path('admin/', admin.site.urls),
    path('api/auth/', include('users.urls')),
    path('api/employees/create/', EmployeeCreateView.as_view(), name='employee-create'),
    path('api/employees/', EmployeeListView.as_view(), name='employee-list'),
    path('api/employees/<uuid:pk>/change-password/', change_employee_password_view, name='employee-change-password'),
    path('api/employees/<uuid:pk>/profile/', employee_profile_admin_view, name='employee-profile-admin'),
    path('api/employees/<uuid:pk>/delete/', EmployeeDeleteView.as_view(), name='employee-delete'),
    path('api/employees/<uuid:pk>/', EmployeeUpdateView.as_view(), name='employee-update'),
    path('api/profile/', profile_view, name='profile'),
    path('api/manager/profile/', update_manager_profile_view, name='manager-profile-update'),
    path('api/manager/settings/', get_manager_settings_view, name='manager-settings'),
    path('api/manager/monthly-targets/', get_monthly_targets_view, name='manager-monthly-targets-get'),
    path('api/manager/monthly-targets/update/', update_monthly_targets_view, name='manager-monthly-targets-update'),
    path('api/permissions/', include('permissions.urls')),
    path('api/sync/', include('sync.urls')),
    path('api/core/', include('core.urls')),
    re_path(r'^media/(?P<path>.*)$', serve, {'document_root': settings.MEDIA_ROOT}),
]
