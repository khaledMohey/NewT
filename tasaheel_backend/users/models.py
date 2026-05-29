import uuid
import os
from django.db import models
from django.contrib.auth.models import AbstractBaseUser, BaseUserManager
from django.utils import timezone


class UserManager(BaseUserManager):
    def create_user(self, username, password=None, role='Employee', **extra_fields):
        if not username:
            raise ValueError('يجب إدخال اسم المستخدم')
        
        user = self.model(username=username, role=role, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, username, password=None, **extra_fields):
        extra_fields.setdefault('role', 'Admin')
        extra_fields.setdefault('is_active', True)
        
        return self.create_user(username, password, **extra_fields)


def employee_profile_upload_path(instance, filename):
    ext = os.path.splitext(filename or '')[1].lower()
    return f'employee_profiles/{instance.id}/{uuid.uuid4()}{ext}'


class User(AbstractBaseUser):
    ROLE_CHOICES = [
        ('Admin', 'مدير'),
        ('Employee', 'موظف'),
    ]
    BRANCH_CHOICES = [
        ('tagamoa', 'فرع التجمع'),
        ('giza', 'فرع الجيزة'),
        ('syndicate_giza', 'نقابة الجيزة'),
        ('both', 'فرع التجمع + الجيزة'),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    username = models.CharField(max_length=150, unique=True, verbose_name='اسم المستخدم')
    role = models.CharField(max_length=20, choices=ROLE_CHOICES, default='Employee', verbose_name='الدور')
    branch = models.CharField(max_length=20, choices=BRANCH_CHOICES, blank=True, null=True, verbose_name='الفرع')
    is_active = models.BooleanField(default=True, verbose_name='نشط')
    sync_status = models.CharField(max_length=20, default='synced', verbose_name='حالة المزامنة', blank=True, null=True)
    profile_photo = models.FileField(upload_to=employee_profile_upload_path, blank=True, null=True, verbose_name='صورة البروفايل')
    id_card_image = models.FileField(upload_to=employee_profile_upload_path, blank=True, null=True, verbose_name='صورة البطاقة')
    graduation_certificate = models.FileField(upload_to=employee_profile_upload_path, blank=True, null=True, verbose_name='شهادة التخرج')
    criminal_record = models.FileField(upload_to=employee_profile_upload_path, blank=True, null=True, verbose_name='فيش وتشبيه')
    birth_certificate = models.FileField(upload_to=employee_profile_upload_path, blank=True, null=True, verbose_name='شهادة الميلاد')
    cv_pdf = models.FileField(upload_to=employee_profile_upload_path, blank=True, null=True, verbose_name='السيرة الذاتية PDF')
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='تاريخ الإنشاء')
    updated_at = models.DateTimeField(auto_now=True, verbose_name='تاريخ التحديث')

    objects = UserManager()

    USERNAME_FIELD = 'username'
    REQUIRED_FIELDS = []

    class Meta:
        verbose_name = 'مستخدم'
        verbose_name_plural = 'المستخدمون'
        db_table = 'users'

    def __str__(self):
        return self.username

    @property
    def is_staff(self):
        return self.role == 'Admin'

    @property
    def is_admin(self):
        return self.role == 'Admin'


class SystemSetting(models.Model):
    """إعدادات النظام - الحد الأقصى للأجهزة وغيرها"""
    key = models.CharField(max_length=100, unique=True, verbose_name='المفتاح')
    value = models.TextField(blank=True, verbose_name='القيمة')

    class Meta:
        verbose_name = 'إعداد نظام'
        verbose_name_plural = 'إعدادات النظام'
        db_table = 'system_settings'

    def __str__(self):
        return f'{self.key}={self.value}'


class ActiveSession(models.Model):
    """تتبع الجلسات النشطة لكل مستخدم (حسب الجهاز)"""
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='active_sessions')
    device_id = models.CharField(max_length=128, verbose_name='معرّف الجهاز')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = 'جلسة نشطة'
        verbose_name_plural = 'الجلسات النشطة'
        db_table = 'active_sessions'
        unique_together = [['user', 'device_id']]
        ordering = ['-created_at']

    def __str__(self):
        return f'{self.user.username} - {self.device_id[:16]}...'
