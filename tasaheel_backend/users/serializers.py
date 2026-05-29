from rest_framework import serializers
from django.contrib.auth.password_validation import validate_password
from .models import User
from permissions.models import Permission, UserPermission


class UserSerializer(serializers.ModelSerializer):
    permissions = serializers.SerializerMethodField()
    profile_photo_url = serializers.SerializerMethodField()
    documents = serializers.SerializerMethodField()
    
    class Meta:
        model = User
        fields = ('id', 'username', 'role', 'branch', 'is_active', 'created_at', 'updated_at', 'permissions', 'profile_photo_url', 'documents')
        read_only_fields = ('id', 'created_at', 'updated_at', 'permissions')

    def get_permissions(self, obj):
        user_permissions = UserPermission.objects.filter(user=obj)
        return [up.permission.code for up in user_permissions]

    def _file_url(self, obj, field):
        f = getattr(obj, field, None)
        if not f:
            return ''
        try:
            url = f.url
        except Exception:
            return ''
        req = self.context.get('request')
        return req.build_absolute_uri(url) if req else url

    def get_profile_photo_url(self, obj):
        return self._file_url(obj, 'profile_photo')

    def get_documents(self, obj):
        labels = {
            'id_card_image': 'صورة البطاقة',
            'graduation_certificate': 'شهادة التخرج',
            'criminal_record': 'فيش وتشبيه',
            'birth_certificate': 'شهادة الميلاد',
            'cv_pdf': 'CV PDF',
        }
        return {
            key: {
                'label': label,
                'uploaded': bool(getattr(obj, key, None)),
                'url': self._file_url(obj, key),
                'name': getattr(getattr(obj, key, None), 'name', '') or '',
            }
            for key, label in labels.items()
        }


class UserCreateSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=6)
    password_confirm = serializers.CharField(write_only=True)
    permissions = serializers.ListField(
        child=serializers.CharField(max_length=100),
        required=False,
        default=list,
        write_only=True
    )

    class Meta:
        model = User
        fields = ('username', 'password', 'password_confirm', 'role', 'branch', 'is_active', 'permissions')

    def validate_password(self, value):
        if len(value) < 6:
            raise serializers.ValidationError('كلمة المرور يجب أن تكون 6 أحرف على الأقل')
        return value

    def validate(self, attrs):
        if attrs['password'] != attrs['password_confirm']:
            raise serializers.ValidationError({'password_confirm': 'كلمات المرور غير متطابقة'})
        return attrs

    def create(self, validated_data):
        validated_data.pop('password_confirm')
        permissions = validated_data.pop('permissions', [])
        password = validated_data.pop('password')
        validated_data['role'] = 'Employee'
        validated_data['sync_status'] = 'synced'
        user = User.objects.create_user(password=password, **validated_data)
        # Assign permissions
        for code in permissions:
            try:
                perm = Permission.objects.get(code=code)
                UserPermission.objects.get_or_create(user=user, permission=perm)
            except Permission.DoesNotExist:
                pass
        return user


class UserListSerializer(serializers.ModelSerializer):
    permissions = serializers.SerializerMethodField()
    profile_photo_url = serializers.SerializerMethodField()
    documents = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ('id', 'username', 'role', 'branch', 'is_active', 'created_at', 'updated_at', 'permissions', 'profile_photo_url', 'documents')
        read_only_fields = ('id', 'created_at', 'updated_at')

    def get_permissions(self, obj):
        user_permissions = UserPermission.objects.filter(user=obj)
        return [up.permission.code for up in user_permissions]

    def get_profile_photo_url(self, obj):
        return UserSerializer(context=self.context)._file_url(obj, 'profile_photo')

    def get_documents(self, obj):
        return UserSerializer(context=self.context).get_documents(obj)


class UserUpdateSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=6, required=False, allow_blank=True)
    password_confirm = serializers.CharField(write_only=True, required=False, allow_blank=True)
    permissions = serializers.ListField(
        child=serializers.CharField(max_length=100),
        required=False,
        write_only=True
    )

    class Meta:
        model = User
        fields = ('username', 'password', 'password_confirm', 'branch', 'is_active', 'permissions')

    def validate(self, attrs):
        password = attrs.get('password')
        password_confirm = attrs.get('password_confirm')
        if password and password != password_confirm:
            raise serializers.ValidationError({'password_confirm': 'كلمات المرور غير متطابقة'})
        if password and len(password) < 6:
            raise serializers.ValidationError({'password': 'كلمة المرور يجب أن تكون 6 أحرف على الأقل'})
        return attrs

    def update(self, instance, validated_data):
        validated_data.pop('password_confirm', None)
        permissions = validated_data.pop('permissions', None)
        password = validated_data.pop('password', None)
        if password:
            instance.set_password(password)
        for k, v in validated_data.items():
            setattr(instance, k, v)
        instance.save()
        if permissions is not None:
            UserPermission.objects.filter(user=instance).delete()
            for code in permissions:
                try:
                    perm = Permission.objects.get(code=code)
                    UserPermission.objects.get_or_create(user=instance, permission=perm)
                except Permission.DoesNotExist:
                    pass
        return instance
