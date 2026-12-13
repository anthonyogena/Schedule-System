import re

from django.conf import settings
from django.db import models


def program_from_name(name):
    """Derive a program code ('BSCS') from a section name ('BSCS 3-A')."""
    match = re.match(r"^([A-Za-z]+)", name or "")
    return match.group(1) if match else ""


class Subject(models.Model):
    SEMESTER_CHOICES = [
        (1, "1st Semester"),
        (2, "2nd Semester"),
        (3, "Summer"),
    ]

    code = models.CharField(max_length=20, unique=True)
    title = models.CharField(max_length=200)
    description = models.TextField(blank=True, default="")
    prerequisites = models.ManyToManyField(
        "self",
        symmetrical=False,
        blank=True,
        related_name="required_for",
    )
    units = models.PositiveSmallIntegerField(default=3)
    lec_hours = models.PositiveSmallIntegerField(default=0)
    lab_hours = models.PositiveSmallIntegerField(default=0)
    semester = models.PositiveSmallIntegerField(
        choices=SEMESTER_CHOICES,
        null=True,
        blank=True,
        help_text="Leave blank when the subject is offered in any semester.",
    )
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["code"]

    def __str__(self):
        return f"{self.code} - {self.title}"


class ProfessorSubject(models.Model):
    class Modality(models.TextChoices):
        SYNCHRONOUS = "synchronous", "Synchronous"
        ASYNCHRONOUS = "asynchronous", "Asynchronous"

    professor = models.ForeignKey(
        "users.Professors",
        on_delete=models.CASCADE,
        related_name="qualified_subjects",
    )
    subject = models.ForeignKey(
        Subject,
        on_delete=models.CASCADE,
        related_name="qualified_professors",
    )
    is_preferred = models.BooleanField(default=False)
    modality = models.CharField(
        max_length=15,
        choices=Modality.choices,
        default=Modality.SYNCHRONOUS,
    )

    class Meta:
        ordering = ["professor_id", "subject__code"]
        constraints = [
            models.UniqueConstraint(
                fields=["professor", "subject"],
                name="unique_professor_subject",
            )
        ]

    def __str__(self):
        return f"{self.professor} - {self.subject}"


class Section(models.Model):
    name = models.CharField(max_length=50, unique=True)
    headcount = models.PositiveIntegerField()
    program = models.CharField(max_length=20, blank=True, default="")  # e.g., "BSIT", "BSCS"
    year_level = models.PositiveSmallIntegerField(default=1)
    is_active = models.BooleanField(default=True)
    term = models.ForeignKey(
        "timetable.AcademicTerm",
        on_delete=models.CASCADE,
        related_name="sections",
        null=True,
        blank=True,
    )

    class Meta:
        ordering = ["name"]

    def save(self, *args, **kwargs):
        if not self.program:
            self.program = program_from_name(self.name)
        super().save(*args, **kwargs)

    def __str__(self):
        return self.name


class SectionSubject(models.Model):
    section = models.ForeignKey(
        Section,
        on_delete=models.CASCADE,
        related_name="subject_requirements",
    )
    subject = models.ForeignKey(
        Subject,
        on_delete=models.CASCADE,
        related_name="section_requirements",
    )
    term = models.ForeignKey(
        "timetable.AcademicTerm",
        on_delete=models.CASCADE,
        related_name="section_subjects",
        null=True,
        blank=True,
    )
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["section_id", "subject__code"]
        constraints = [
            models.UniqueConstraint(
                fields=["section", "subject", "term"],
                name="unique_section_subject_term",
            ),
            models.UniqueConstraint(
                fields=["section", "subject"],
                condition=models.Q(term__isnull=True),
                name="unique_section_subject_global",
            ),
        ]

    def __str__(self):
        term = f" ({self.term})" if self.term_id else ""
        return f"{self.section} - {self.subject}{term}"


class Department(models.Model):
    name = models.CharField(max_length=100, unique=True)
    head = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="headed_departments",
    )

    class Meta:
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(
                fields=["head"],
                condition=models.Q(head__isnull=False),
                name="unique_active_department_head",
            )
        ]

    def __str__(self):
        return self.name


class Room(models.Model):
    class RoomType(models.TextChoices):
        LECTURE = "lecture", "Lecture"
        LABORATORY = "laboratory", "Laboratory"
        GENERAL = "general", "General"

    name = models.CharField(max_length=50, unique=True)
    capacity = models.PositiveIntegerField()
    department = models.ForeignKey(
        Department,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="rooms",
    )
    building = models.CharField(max_length=100, blank=True, default="")
    room_type = models.CharField(
        max_length=20,
        choices=RoomType.choices,
        default=RoomType.GENERAL,
    )
    is_active = models.BooleanField(default=True)

    def __str__(self):
        return f"{self.name} (cap {self.capacity})"
