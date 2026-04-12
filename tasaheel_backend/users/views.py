import json
from datetime import datetime
from rest_framework import status, generics
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework_simplejwt.views import TokenObtainPairView
from rest_framework_simplejwt.tokens import RefreshToken
from django.contrib.auth import authenticate
from .models import User, SystemSetting, ActiveSession, SystemSetting, ActiveSession
from .serializers import UserSerializer, UserCreateSerializer, UserListSerializer, UserUpdateSerializer
from permissions.models import UserPermission
from permissions.decorators import require_permission


def _get_max_devices():
    try:
        s = SystemSetting.objects.get(key='max_devices')
        return int(s.value or 0)
    except (SystemSetting.DoesNotExist, ValueError):
        return 0  # 0 = unlimited


def _get_monthly_targets():
    try:
        s = SystemSetting.objects.filter(key='monthly_targets').first()
        raw = (s.value or '').strip() if s else ''
        if not raw:
            return {}
        obj = json.loads(raw)
        return obj if isinstance(obj, dict) else {}
    except Exception:
        return {}


def _parse_setting_date(val):
    if val is None:
        return None
    s = str(val).strip()[:10]
    if len(s) != 10:
        return None
    try:
        return datetime.strptime(s, '%Y-%m-%d').date()
    except ValueError:
        return None


def _sanitize_monthly_targets(payload):
    allowed_keys = ['licenses_legal', 'orders', 'offers', 'efficiency']
    out = {}
    if not isinstance(payload, dict):
        payload = {}
    ps = _parse_setting_date(payload.get('period_start'))
    pe = _parse_setting_date(payload.get('period_end'))
    if ps and pe and pe < ps:
        ps, pe = pe, ps
    out['period_start'] = ps.isoformat() if ps else ''
    out['period_end'] = pe.isoformat() if pe else ''
    for k in allowed_keys:
        row = payload.get(k) if isinstance(payload.get(k), dict) else {}
        try:
            amount = float(row.get('target_amount') or 0)
        except Exception:
            amount = 0.0
        try:
            count = int(float(row.get('target_count') or 0))
        except Exception:
            count = 0
        out[k] = {
            'enabled': bool(row.get('enabled', False)),
            'target_amount': max(0.0, round(amount, 2)),
            'target_count': max(0, count),
        }
    return out


class LoginView(TokenObtainPairView):
    def post(self, request, *args, **kwargs):
        username = request.data.get('username')
        password = request.data.get('password')
        device_id = (request.data.get('device_id') or '').strip()[:128]
        
        if not username or not password:
            return Response(
                {'error': 'اسم المستخدم وكلمة المرور مطلوبان'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        user = authenticate(username=username, password=password)

        if user is None or not user.is_active:
            # تحديد نوع الخطأ: اسم المستخدم غلط / كلمة المرور غلط / الاتنين غلط
            try:
                existing_user = User.objects.get(username=username)
                if not existing_user.is_active:
                    err = 'الحساب غير مفعّل.'
                else:
                    err = 'كلمة المرور غير صحيحة.'
            except User.DoesNotExist:
                err = 'اسم المستخدم وكلمة المرور غير صحيحان.'
            return Response({'error': err}, status=status.HTTP_401_UNAUTHORIZED)

        # التحقق من حد الأجهزة (إذا كان مُفعّلاً)
        max_devices = _get_max_devices()
        if max_devices > 0 and device_id:
            existing = ActiveSession.objects.filter(user=user, device_id=device_id).first()
            count = ActiveSession.objects.filter(user=user).count()
            if not existing and count >= max_devices:
                return Response(
                    {'error': 'تم الوصول للحد الأقصى للأجهزة المسموح بها. سجّل الخروج من جهاز آخر أو تواصل مع المدير.'},
                    status=status.HTTP_403_FORBIDDEN
                )
            if existing:
                existing.delete()
            ActiveSession.objects.create(user=user, device_id=device_id)
        
        refresh = RefreshToken.for_user(user)
        user_serializer = UserSerializer(user)
        
        # Get user permissions
        user_permissions = UserPermission.objects.filter(user=user)
        permission_codes = [up.permission.code for up in user_permissions]
        
        return Response({
            'access': str(refresh.access_token),
            'refresh': str(refresh),
            'user': user_serializer.data,
            'permissions': permission_codes,
        }, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([AllowAny])
def refresh_token_view(request):
    refresh_token = request.data.get('refresh')
    
    if not refresh_token:
        return Response(
            {'error': 'رمز التحديث مطلوب'},
            status=status.HTTP_400_BAD_REQUEST
        )
    
    try:
        refresh = RefreshToken(refresh_token)
        access_token = refresh.access_token
        return Response({
            'access': str(access_token),
        }, status=status.HTTP_200_OK)
    except Exception as e:
        return Response(
            {'error': 'رمز التحديث غير صالح'},
            status=status.HTTP_401_UNAUTHORIZED
        )


class EmployeeCreateView(generics.CreateAPIView):
    queryset = User.objects.filter(role='Employee')
    serializer_class = UserCreateSerializer
    permission_classes = [IsAuthenticated]

    def create(self, request, *args, **kwargs):
        # Check if user is admin
        if not request.user.is_admin:
            return Response(
                {'error': 'غير مصرح لك بإنشاء موظفين'},
                status=status.HTTP_403_FORBIDDEN
            )
        
        serializer = self.get_serializer(data=request.data)
        
        if not serializer.is_valid():
            return Response(
                serializer.errors,
                status=status.HTTP_400_BAD_REQUEST
            )
        
        validated_data = serializer.validated_data.copy()
        validated_data['role'] = 'Employee'
        
        try:
            user = serializer.save()
            return Response(
                UserSerializer(user).data,
                status=status.HTTP_201_CREATED
            )
        except Exception as e:
            return Response(
                {'error': f'حدث خطأ أثناء إنشاء الموظف: {str(e)}'},
                status=status.HTTP_400_BAD_REQUEST
            )


class EmployeeListView(generics.ListAPIView):
    serializer_class = UserListSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        if not self.request.user.is_admin:
            return User.objects.none()
        
        return User.objects.filter(role='Employee').order_by('-created_at')


class EmployeeUpdateView(generics.UpdateAPIView):
    serializer_class = UserUpdateSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        if not self.request.user.is_admin:
            return User.objects.none()
        return User.objects.filter(role='Employee')

    def update(self, request, *args, **kwargs):
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=True)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        serializer.save()
        return Response(UserSerializer(instance).data)


class EmployeeDeleteView(generics.DestroyAPIView):
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        if not self.request.user.is_admin:
            return User.objects.none()
        return User.objects.filter(role='Employee')

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        instance.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def change_employee_password_view(request, pk):
    """المدير يغيّر كلمة مرور موظف - لا يحتاج كلمة المرور القديمة"""
    if not request.user.is_admin:
        return Response({'error': 'غير مصرح'}, status=status.HTTP_403_FORBIDDEN)
    try:
        employee = User.objects.get(pk=pk, role='Employee')
    except User.DoesNotExist:
        return Response({'error': 'الموظف غير موجود'}, status=status.HTTP_404_NOT_FOUND)
    
    new_password = request.data.get('new_password')
    password_confirm = request.data.get('password_confirm')
    if not new_password or len(new_password) < 6:
        return Response({'error': 'كلمة المرور يجب أن تكون 6 أحرف على الأقل'}, status=status.HTTP_400_BAD_REQUEST)
    if new_password != password_confirm:
        return Response({'error': 'كلمات المرور غير متطابقة'}, status=status.HTTP_400_BAD_REQUEST)
    
    employee.set_password(new_password)
    employee.save()
    return Response({'success': True})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def update_manager_profile_view(request):
    """المدير يغيّر بياناته (اسم المستخدم وكلمة المرور) - يحتاج كلمة المرور الحالية"""
    if not request.user.is_admin:
        return Response({'error': 'غير مصرح'}, status=status.HTTP_403_FORBIDDEN)
    
    old_password = request.data.get('old_password')
    new_username = request.data.get('new_username')
    new_password = request.data.get('new_password')
    password_confirm = request.data.get('password_confirm')
    branch = request.data.get('branch')
    max_devices = request.data.get('max_devices')
    monthly_targets = request.data.get('monthly_targets')
    
    if not old_password:
        return Response({'error': 'كلمة المرور الحالية مطلوبة'}, status=status.HTTP_400_BAD_REQUEST)
    
    if not request.user.check_password(old_password):
        return Response({'error': 'كلمة المرور الحالية غير صحيحة'}, status=status.HTTP_400_BAD_REQUEST)
    
    if new_username:
        if User.objects.exclude(pk=request.user.pk).filter(username=new_username).exists():
            return Response({'error': 'اسم المستخدم الجديد مستخدم بالفعل'}, status=status.HTTP_400_BAD_REQUEST)
        request.user.username = new_username
    
    if new_password:
        if len(new_password) < 6:
            return Response({'error': 'كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل'}, status=status.HTTP_400_BAD_REQUEST)
        if new_password != password_confirm:
            return Response({'error': 'كلمات المرور الجديدة غير متطابقة'}, status=status.HTTP_400_BAD_REQUEST)
        request.user.set_password(new_password)
    
    if branch is not None:
        if branch in ('', None):
            request.user.branch = None
        elif branch in ('tagamoa', 'giza', 'both'):
            request.user.branch = branch

    if max_devices is not None:
        try:
            s = str(max_devices).strip()
            n = int(s) if s else 0
        except (ValueError, TypeError):
            n = 0
        if n < 0:
            n = 0
        SystemSetting.objects.update_or_create(key='max_devices', defaults={'value': str(n)})
    if monthly_targets is not None:
        sanitized = _sanitize_monthly_targets(monthly_targets)
        SystemSetting.objects.update_or_create(
            key='monthly_targets',
            defaults={'value': json.dumps(sanitized, ensure_ascii=False)}
        )
    
    request.user.save()
    return Response({'success': True, 'user': UserSerializer(request.user).data})


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_manager_settings_view(request):
    """إرجاع إعدادات المدير (حد الأجهزة) - للمدير فقط"""
    if not request.user.is_admin:
        return Response({'error': 'غير مصرح'}, status=status.HTTP_403_FORBIDDEN)
    max_devices = _get_max_devices()
    return Response({'max_devices': max_devices, 'monthly_targets': _get_monthly_targets()})


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_monthly_targets_view(request):
    if not request.user.is_admin:
        return Response({'error': 'غير مصرح'}, status=status.HTTP_403_FORBIDDEN)
    return Response({'monthly_targets': _get_monthly_targets()})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def update_monthly_targets_view(request):
    if not request.user.is_admin:
        return Response({'error': 'غير مصرح'}, status=status.HTTP_403_FORBIDDEN)
    monthly_targets = request.data.get('monthly_targets')
    if monthly_targets is None:
        return Response({'error': 'monthly_targets مطلوبة'}, status=status.HTTP_400_BAD_REQUEST)
    sanitized = _sanitize_monthly_targets(monthly_targets)
    SystemSetting.objects.update_or_create(
        key='monthly_targets',
        defaults={'value': json.dumps(sanitized, ensure_ascii=False)}
    )
    return Response({'success': True, 'monthly_targets': sanitized})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def logout_device_view(request):
    """إزالة الجهاز الحالي من الجلسات النشطة عند تسجيل الخروج"""
    device_id = (request.data.get('device_id') or '').strip()[:128]
    if device_id:
        ActiveSession.objects.filter(user=request.user, device_id=device_id).delete()
    return Response({'success': True})
