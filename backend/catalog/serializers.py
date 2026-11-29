from django.contrib.auth import get_user_model
from rest_framework import serializers

from timetable.models import AcademicTerm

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
    semester_display = serializers.CharField(
        source="get_semester_display", read_only=True
    )

    class Meta:
        model = Subject
        fields = [
            "id",
            "code",
            "title",
            "units",
            "lec_hours",
            "lab_hours",
            "semester",
            "semester_display",
            "is_active",
        ]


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
        start = attrs.get("start_date", getattr(self.instance, "start_date", None))
        end = attrs.get("end_date", getattr(self.instance, "end_date", None))
        if start and end and start > end:
            raise serializers.ValidationError(
                {"end_date": "End date must be on or after start date."}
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
        ]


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
        ]
