# Generated migration to remove QuarterlyGoal and YearlyGoal models
# KPIs are now computed dynamically from monthly goals and sales

from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ('dashboard', '0011_quarterlygoal_yearlygoal'),
    ]

    operations = [
        migrations.DeleteModel(
            name='QuarterlyGoal',
        ),
        migrations.DeleteModel(
            name='YearlyGoal',
        ),
    ]
