from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0008_systemsetting_value_textfield'),
    ]

    operations = [
        migrations.AlterField(
            model_name='user',
            name='branch',
            field=models.CharField(
                blank=True,
                choices=[
                    ('tagamoa', 'فرع التجمع'),
                    ('giza', 'فرع الجيزة'),
                    ('syndicate_giza', 'نقابة الجيزة'),
                    ('both', 'فرع التجمع + الجيزة'),
                ],
                max_length=20,
                null=True,
                verbose_name='الفرع',
            ),
        ),
    ]
