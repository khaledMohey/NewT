from django.db import migrations, models


def forwards(apps, schema_editor):
    User = apps.get_model('users', 'User')
    User.objects.filter(branch='faisal').update(branch='giza')


def backwards(apps, schema_editor):
    User = apps.get_model('users', 'User')
    User.objects.filter(branch='giza').update(branch='faisal')


class Migration(migrations.Migration):
    dependencies = [
        ('users', '0006_add_system_setting_and_active_session'),
    ]

    operations = [
        migrations.AlterField(
            model_name='user',
            name='branch',
            field=models.CharField(blank=True, choices=[('tagamoa', 'فرع التجمع'), ('giza', 'فرع الجيزة'), ('both', 'فرع التجمع + الجيزة')], max_length=20, null=True, verbose_name='الفرع'),
        ),
        migrations.RunPython(forwards, backwards),
    ]

