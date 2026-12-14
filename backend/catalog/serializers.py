from datetime import date

from django.contrib.auth import get_user_model
from rest_framework import serializers

from timetable.models import AcademicTerm, Assignment, ScheduledClass

from .models import (
    Department,
    ProfessorSubject,
    Room,
    Section,
    SectionSubject,
    Subject,
)

User = get_user_model()


class SubjectSerializer(serializers.ModelSerializer):
    is_active = serializers.BooleanField(required=False)
    has_lab = serializers.BooleanField(required=False, write_only=True)
    semester_display = serializers.CharField(
        source="get_semester_display", read_only=True
    )
    prerequisites = serializers.SerializerMethodField()
    prerequisite_ids = serializers.PrimaryKeyRelatedField(
        source="prerequisites",
        queryset=Subject.objects.all(),
        many=True,
        required=False,
        write_only=True,
    )

    class Meta:
        model = Subject
        fields = [
            "id",
            "code",
            "title",
            "description",
            "prerequisites",
            "prerequisite_ids",
            "units",
            "lec_hours",
            "lab_hours",
            "has_lab",
            "semester",
            "semester_display",
            "is_active",
        ]
        extra_kwargs = {
            "code": {"validators": []},
        }

    def get_prerequisites(self, obj):
        return [
            {"id": prereq.id, "code": prereq.code, "title": prereq.title}
            for prereq in obj.prerequisites.all()
        ]

    def validate_code(self, value):
        code = (value or "").strip()
        if not code:
            raise serializers.ValidationError("Subject code is required (e.g., CS 101).")
        if (
            Subject.objects.filter(code__iexact=code)
            .exclude(pk=getattr(self.instance, "pk", None))
            .exists()
        ):
            raise serializers.ValidationError(
                f"A subject with code '{code}' already exists. Edit the existing subject or use a different code."
            )
        return code

    def validate_units(self, value):
        if value is not None and value <= 0:
            raise serializers.ValidationError(
                "Units must be a positive whole number (e.g., 3)."
            )
        return value

    def validate(self, attrs):
        prereqs = attrs.get("prerequisites")
        if prereqs is not None and self.instance is not None:
            if any(p.pk == self.instance.pk for p in prereqs):
                raise serializers.ValidationError(
                    {
                        "prerequisite_ids": (
                            "A subject cannot list itself as a prerequisite. "
                            "Remove this subject from the list."
                        )
                    }
                )
        has_lab = attrs.pop("has_lab", None)
        if has_lab is True:
            lab_hours = attrs.get(
                "lab_hours", getattr(self.instance, "lab_hours", 0)
            )
            if lab_hours is None or lab_hours < 1:
                raise serializers.ValidationError(
                    {
                        "lab_hours": (
                            "Lab hours must be at least 1 when the subject has "
                            "a laboratory component."
                        )
                    }
                )
        elif has_lab is False:
            attrs["lab_hours"] = 0

        if (
            self.instance is not None
            and attrs.get("is_active") is False
            and self.instance.is_active
        ):
            active_term = AcademicTerm.objects.filter(is_active=True).first()
            if active_term and (
                Assignment.objects.filter(
                    subject=self.instance, term=active_term
                ).exists()
                or ScheduledClass.objects.filter(
                    assignment__subject=self.instance, term=active_term
                ).exists()
            ):
                raise serializers.ValidationError(
                    {
                        "is_active": (
                            "This subject has active teaching loads or scheduled "
                            "classes in the current term and cannot be marked "
                            "inactive."
                        )
                    }
                )
        return attrs


class SectionSerializer(serializers.ModelSerializer):
    is_active = serializers.BooleanField(required=False)

    class Meta:
        model = Section
        fields = [
            "id",
            "name",
            "headcount",
            "program",
            "year_level",
            "term",
            "is_active",
        ]
        extra_kwargs = {
            "name": {"validators": []},
        }

    def validate_name(self, value):
        name = (value or "").strip()
        if not name:
            raise serializers.ValidationError("Section name is required (e.g., BSCS 1-A).")
        if (
            Section.objects.filter(name__iexact=name)
            .exclude(pk=getattr(self.instance, "pk", None))
            .exists()
        ):
            raise serializers.ValidationError(
                f"A section named '{name}' already exists. Edit the existing section or choose a different name."
            )
        return name

    def validate_headcount(self, value):
        if value is not None and value <= 0:
            raise serializers.ValidationError(
                "Headcount must be at least 1 student."
            )
        return value

    def validate_program(self, value):
        return (value or "").strip()

    def validate_year_level(self, value):
        if value is not None and value < 1:
            raise serializers.ValidationError(
                "Year level must be at least 1."
            )
        return value

    def validate(self, attrs):
        if (
            self.instance is not None
            and attrs.get("is_active") is False
            and self.instance.is_active
        ):
            active_term = AcademicTerm.objects.filter(is_active=True).first()
            if active_term and (
                Assignment.objects.filter(
                    section=self.instance, term=active_term
                ).exists()
                or ScheduledClass.objects.filter(
                    assignment__section=self.instance, term=active_term
                ).exists()
            ):
                raise serializers.ValidationError(
                    {
                        "is_active": (
                            "This section has active teaching loads or scheduled "
                            "classes in the current term and cannot be marked "
                            "inactive."
                        )
                    }
                )
        return attrs


class AcademicTermSerializer(serializers.ModelSerializer):
    name = serializers.CharField(read_only=True)
    code = serializers.CharField(read_only=True)
    school_year = serializers.SerializerMethodField()
    term_type = serializers.CharField(source="get_semester_display", read_only=True)
    is_active = serializers.BooleanField(read_only=True)
    created_at = serializers.SerializerMethodField()

    class Meta:
        model = AcademicTerm
        fields = [
            "id",
            "name",
            "code",
            "school_year",
            "term_type",
            "year",
            "semester",
            "start_date",
            "end_date",
            "is_active",
            "created_at",
        ]
        read_only_fields = ["is_active", "created_at"]

    def get_school_year(self, obj):
        return f"{obj.year}-{obj.year + 1}"

    def get_created_at(self, obj):
        return None

    def validate(self, attrs):
        year = attrs.get("year", getattr(self.instance, "year", None))
        semester = attrs.get("semester", getattr(self.instance, "semester", None))
        if year is not None and semester is not None:
            duplicate = AcademicTerm.objects.filter(
                year=year, semester=semester
            ).exclude(pk=getattr(self.instance, "pk", None))
            if duplicate.exists():
                raise serializers.ValidationError(
                    {"semester": "A term for that year and semester already exists."}
                )
        if self.instance is not None:
            identity_changed = any(
                field in attrs
                and attrs[field] != getattr(self.instance, field)
                for field in ("year", "semester")
            )
            if identity_changed and self.instance.schedule_runs.filter(
                published=True
            ).exists():
                raise serializers.ValidationError(
                    "Year and semester cannot change once a schedule for "
                    "this term has been published."
                )
        start = attrs.get("start_date", getattr(self.instance, "start_date", None))
        end = attrs.get("end_date", getattr(self.instance, "end_date", None))
        if year is not None:
            min_date = date(year, 1, 1)
            max_date = date(year + 1, 12, 31)
            errors = {}
            if start and (start < min_date or start > max_date):
                errors["start_date"] = (
                    f"Start date must fall within AY {year}–{year + 1} "
                    f"({min_date.isoformat()} to {max_date.isoformat()})."
                )
            if end and (end < min_date or end > max_date):
                errors["end_date"] = (
                    f"End date must fall within AY {year}–{year + 1} "
                    f"({min_date.isoformat()} to {max_date.isoformat()})."
                )
            if errors:
                raise serializers.ValidationError(errors)
        if start and end and end <= start:
            raise serializers.ValidationError(
                {"end_date": "End date must be after start date."}
            )
        if (
            self.instance is not None
            and self.instance.is_active
            and isinstance(self.initial_data, dict)
            and self.initial_data.get("is_active") is False
            and not AcademicTerm.objects.filter(is_active=True)
            .exclude(pk=self.instance.pk)
            .exists()
        ):
            raise serializers.ValidationError(
                {
                    "is_active": (
                        "Cannot deactivate the only active academic term. "
                        "Activate another term first."
                    )
                }
            )
        return attrs


class DepartmentSerializer(serializers.ModelSerializer):
    head = serializers.PrimaryKeyRelatedField(
        queryset=User.objects.filter(is_active=True, prof__isnull=False),
        allow_null=True,
        required=False,
    )
    head_name = serializers.SerializerMethodField()
    head_email = serializers.EmailField(source="head.email", read_only=True, default="")

    class Meta:
        model = Department
        fields = ["id", "name", "head", "head_name", "head_email"]
        extra_kwargs = {
            "name": {"validators": []},
        }

    def validate_name(self, value):
        name = (value or "").strip()
        if not name:
            raise serializers.ValidationError("Department name is required.")
        if (
            Department.objects.filter(name__iexact=name)
            .exclude(pk=getattr(self.instance, "pk", None))
            .exists()
        ):
            raise serializers.ValidationError(
                f"A department named '{name}' already exists. Choose a different name or edit the existing department."
            )
        return name

    def get_head_name(self, obj):
        if not obj.head:
            return ""
        return obj.head.get_full_name() or obj.head.get_username()

    def validate_head(self, user):
        if user is None:
            return user
        professor = getattr(user, "prof", None)
        if professor is None or not user.is_active:
            raise serializers.ValidationError(
                "The selected user has no active professor profile."
            )
        if self.instance is not None:
            if professor.department_id != self.instance.id:
                raise serializers.ValidationError(
                    "The professor must belong to this department."
                )
            if self.instance.head_id == user.id:
                return user
        if Department.objects.filter(head=user).exclude(
            pk=getattr(self.instance, "pk", None)
        ).exists():
            raise serializers.ValidationError(
                "This user already heads another department."
            )
        return user


class RoomSerializer(serializers.ModelSerializer):
    is_active = serializers.BooleanField(required=False)
    department_name = serializers.CharField(
        source="department.name", read_only=True, default=""
    )
    room_type_display = serializers.CharField(
        source="get_room_type_display", read_only=True
    )

    class Meta:
        model = Room
        fields = [
            "id",
            "name",
            "capacity",
            "department",
            "department_name",
            "building",
            "room_type",
            "room_type_display",
            "is_active",
        ]
        extra_kwargs = {
            "name": {"validators": []},
        }

    def validate_name(self, value):
        name = (value or "").strip()
        if not name:
            raise serializers.ValidationError("Room name is required.")
        if (
            Room.objects.filter(name__iexact=name)
            .exclude(pk=getattr(self.instance, "pk", None))
            .exists()
        ):
            raise serializers.ValidationError(
                f"A room named '{name}' already exists. Edit the existing room or choose a different name."
            )
        return name

    def validate_capacity(self, value):
        if value is not None and value <= 0:
            raise serializers.ValidationError(
                "Room capacity must be at least 1 seat."
            )
        return value

    def validate(self, attrs):
        if (
            self.instance is not None
            and attrs.get("is_active") is False
            and self.instance.is_active
        ):
            active_term = AcademicTerm.objects.filter(is_active=True).first()
            if active_term and ScheduledClass.objects.filter(
                room=self.instance, term=active_term
            ).exists():
                raise serializers.ValidationError(
                    {
                        "is_active": (
                            "This room has scheduled classes in the active term "
                            "and cannot be marked Unavailable."
                        )
                    }
                )
        return attrs


class ProfessorSubjectSerializer(serializers.ModelSerializer):
    professor_name = serializers.SerializerMethodField()
    professor_department_id = serializers.IntegerField(
        source="professor.department_id", read_only=True
    )
    professor_department_name = serializers.CharField(
        source="professor.department.name", read_only=True, default=""
    )
    subject_code = serializers.CharField(source="subject.code", read_only=True)
    subject_title = serializers.CharField(source="subject.title", read_only=True)

    class Meta:
        model = ProfessorSubject
        fields = [
            "id",
            "professor",
            "professor_name",
            "professor_department_id",
            "professor_department_name",
            "subject",
            "subject_code",
            "subject_title",
            "is_preferred",
            "modality",
        ]

    def get_professor_name(self, obj):
        return str(obj.professor)


class SectionSubjectSerializer(serializers.ModelSerializer):
    is_active = serializers.BooleanField(required=False)
    section_name = serializers.CharField(source="section.name", read_only=True)
    subject_code = serializers.CharField(source="subject.code", read_only=True)
    subject_title = serializers.CharField(source="subject.title", read_only=True)

    class Meta:
        model = SectionSubject
        fields = [
            "id",
            "section",
            "section_name",
            "subject",
            "subject_code",
            "subject_title",
            "term",
            "is_active",
        ]

    def validate(self, attrs):
        section = attrs.get("section", getattr(self.instance, "section", None))
        subject = attrs.get("subject", getattr(self.instance, "subject", None))
        term = attrs.get("term", getattr(self.instance, "term", None))
        if section is not None and subject is not None:
            qs = SectionSubject.objects.filter(section=section, subject=subject)
            if term is None:
                qs = qs.filter(term__isnull=True)
            else:
                qs = qs.filter(term=term)
            if self.instance is not None:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError(
                    "This section already has that subject in its curriculum for the selected term. Edit or toggle the existing entry instead."
                )
        return attrs
