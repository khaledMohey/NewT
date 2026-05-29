from django.db import migrations, models
import users.models


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0009_user_branch_syndicate_giza'),
    ]

    operations = [
        migrations.AddField(
            model_name='user',
            name='profile_photo',
            field=models.FileField(blank=True, null=True, upload_to=users.models.employee_profile_upload_path, verbose_name='صورة البروفايل'),
        ),
        migrations.AddField(
            model_name='user',
            name='id_card_image',
            field=models.FileField(blank=True, null=True, upload_to=users.models.employee_profile_upload_path, verbose_name='صورة البطاقة'),
        ),
        migrations.AddField(
            model_name='user',
            name='graduation_certificate',
            field=models.FileField(blank=True, null=True, upload_to=users.models.employee_profile_upload_path, verbose_name='شهادة التخرج'),
        ),
        migrations.AddField(
            model_name='user',
            name='criminal_record',
            field=models.FileField(blank=True, null=True, upload_to=users.models.employee_profile_upload_path, verbose_name='فيش وتشبيه'),
        ),
        migrations.AddField(
            model_name='user',
            name='birth_certificate',
            field=models.FileField(blank=True, null=True, upload_to=users.models.employee_profile_upload_path, verbose_name='شهادة الميلاد'),
        ),
        migrations.AddField(
            model_name='user',
            name='cv_pdf',
            field=models.FileField(blank=True, null=True, upload_to=users.models.employee_profile_upload_path, verbose_name='السيرة الذاتية PDF'),
        ),
    ]
