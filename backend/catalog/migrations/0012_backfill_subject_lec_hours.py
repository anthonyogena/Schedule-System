from django.db import migrations
from django.db.models import Case, F, Value, When


def backfill_lec_hours(apps, schema_editor):
    Subject = apps.get_model("catalog", "Subject")
    Subject.objects.filter(lec_hours=0, lab_hours=0).update(
        lec_hours=Case(
            When(units__gt=0, then=F("units")),
            default=Value(1),
        )
    )


class Migration(migrations.Migration):

    dependencies = [
        ("catalog", "0011_backfill_section_year_level"),
    ]

    operations = [
        migrations.RunPython(backfill_lec_hours, migrations.RunPython.noop),
    ]
