from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0007_branch_faisal_to_giza'),
    ]

    operations = [
        migrations.AlterField(
            model_name='systemsetting',
            name='value',
            field=models.TextField(blank=True, verbose_name='القيمة'),
        ),
    ]
