from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin
from .models import User, SystemSetting, ActiveSession


@admin.register(SystemSetting)
class SystemSettingAdmin(admin.ModelAdmin):
    list_display = ('key', 'value')


@admin.register(ActiveSession)
class ActiveSessionAdmin(admin.ModelAdmin):
    list_display = ('user', 'device_id', 'created_at')


@admin.register(User)
class UserAdmin(BaseUserAdmin):
    list_display = ('username', 'role', 'is_active', 'created_at')
    list_filter = ('role', 'is_active', 'created_at')
    search_fields = ('username',)
    ordering = ('-created_at',)
    filter_horizontal = ()  # إزالة filter_horizontal الافتراضي
    
    fieldsets = (
        (None, {'fields': ('username', 'password')}),
        ('المعلومات الشخصية', {'fields': ('role', 'profile_photo')}),
        ('مستندات الموظف', {'fields': ('id_card_image', 'graduation_certificate', 'criminal_record', 'birth_certificate', 'cv_pdf')}),
        ('الأذونات', {'fields': ('is_active',)}),
        ('معلومات مهمة', {'fields': ('created_at', 'updated_at')}),
    )
    
    add_fieldsets = (
        (None, {
            'classes': ('wide',),
            'fields': ('username', 'password1', 'password2', 'role'),
        }),
    )
