import re

from django.db import migrations

NAME_YEAR = re.compile(r"^[A-Za-z]+\s*(\d)")


def backfill_year_level(apps, schema_editor):
    """Derive year_level from names like 'BSIT 2-A' for default-valued rows."""
    Section = apps.get_model("catalog", "Section")
    for section in Section.objects.filter(year_level=1):
        match = NAME_YEAR.match((section.name or "").strip())
        if not match:
            continue
        year = int(match.group(1))
        if 1 <= year <= 6 and year != section.year_level:
            section.year_level = year
            section.save(update_fields=["year_level"])


class Migration(migrations.Migration):

    dependencies = [
        ("catalog", "0010_remove_sectionsubject_unique_section_subject_and_more"),
    ]

    operations = [
        migrations.RunPython(backfill_year_level, migrations.RunPython.noop),
    ]
