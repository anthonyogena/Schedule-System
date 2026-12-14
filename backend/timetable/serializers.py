from datetime import time

from rest_framework import serializers

from catalog.models import Department, SectionSubject

from .models import (
    AcademicTerm,
    Assignment,
    AuditLog,
    AvailabilityWindow,
    BusyBlock,
    ConflictResolution,
    GlobalSettings,
    MeetingSlot,
    ScheduledClass,
    ScheduleRun,
    get_mode_duration,
)
from .services.auto_assign import programs_for_department

from django.db import transaction
from django.db.models import Q


class MeetingSlotSerializer(serializers.ModelSerializer):
    mode = serializers.ChoiceField(
        choices=MeetingSlot.Mode.choices,
        required=False,
        default=MeetingSlot.Mode.SYNC,
    )
    mode_display = serializers.CharField(source="get_mode_display", read_only=True)
    duration_slots = serializers.IntegerField(min_value=1, required=False)

    class Meta:
        model = MeetingSlot
        fields = ["id", "order", "mode", "mode_display", "duration_slots"]
        read_only_fields = ["order"]

    def validate(self, attrs):
        if "duration_slots" not in attrs:
            mode = attrs.get("mode", MeetingSlot.Mode.SYNC)
            attrs["duration_slots"] = get_mode_duration(mode)
        return attrs


class AssignmentSerializer(serializers.ModelSerializer):
    prof_name = serializers.SerializerMethodField()
    subject_label = serializers.SerializerMethodField()
    subject_description = serializers.CharField(
        source="subject.description", read_only=True, default=""
    )
    section_name = serializers.SerializerMethodField()
    section_headcount = serializers.IntegerField(
        source="section.headcount", read_only=True
    )
    meetings = MeetingSlotSerializer(many=True)

    class Meta:
        model = Assignment
        fields = [
            "id",
            "prof",
            "subject",
            "section",
            "term",
            "meetings",
            "prof_name",
            "subject_label",
            "subject_description",
            "section_name",
            "section_headcount",
            "source",
        ]
        read_only_fields = ["term", "source"]

    def get_prof_name(self, obj):
        return str(obj.prof)

    def get_subject_label(self, obj):
        return str(obj.subject)

    def get_section_name(self, obj):
        return obj.section.name

    def _replace_meetings(self, assignment, meetings):
        assignment.meetings.all().delete()
        for order, data in enumerate(meetings, start=1):
            MeetingSlot.objects.create(
                assignment=assignment,
                order=order,
                mode=data.get("mode", MeetingSlot.Mode.SYNC),
                duration_slots=data.get(
                    "duration_slots",
                    get_mode_duration(data.get("mode")),
                ),
            )

    def validate(self, attrs):
        meetings = attrs.get("meetings")
        if meetings is not None:
            if not meetings:
                raise serializers.ValidationError(
                    {"meetings": "An assignment must have at least one meeting."}
                )
        elif self.instance is not None:
            existing = list(self.instance.meetings.all())
            if not existing:
                raise serializers.ValidationError(
                    {"meetings": "An assignment must have at least one meeting."}
                )

        section = attrs.get("section", getattr(self.instance, "section", None))
        subject = attrs.get("subject", getattr(self.instance, "subject", None))
        if section is not None and subject is not None:
            term = None
            raw_term = (
                self.initial_data.get("term")
                if isinstance(self.initial_data, dict)
                else None
            )
            if raw_term not in (None, ""):
                try:
                    term = AcademicTerm.objects.filter(pk=int(raw_term)).first()
                except (TypeError, ValueError):
                    term = None
            if term is None:
                term = (
                    getattr(self.instance, "term", None)
                    or section.term
                    or AcademicTerm.objects.filter(is_active=True).first()
                )
            curriculum_qs = SectionSubject.objects.filter(
                section=section, is_active=True
            )
            if term is not None:
                curriculum_qs = curriculum_qs.filter(
                    Q(term=term) | Q(term__isnull=True)
                )
            if curriculum_qs.exists() and not curriculum_qs.filter(
                subject=subject
            ).exists():
                raise serializers.ValidationError(
                    {
                        "subject": (
                            f"{subject.code} is not in {section.name}'s curriculum"
                            + (f" for {term}" if term else "")
                            + "."
                        )
                    }
                )
        return attrs

    def create(self, validated_data):
        meetings = validated_data.pop("meetings", [])
        section = validated_data.get("section")
        if section and not validated_data.get("term"):
            validated_data["term"] = section.term
        with transaction.atomic():
            assignment = Assignment.objects.create(**validated_data)
            self._replace_meetings(assignment, meetings)
        return assignment

    def update(self, instance, validated_data):
        meetings = validated_data.pop("meetings", None)
        with transaction.atomic():
            for field, value in validated_data.items():
                setattr(instance, field, value)
            instance.save()
            if meetings is not None:
                self._replace_meetings(instance, meetings)
        return instance


class AvailabilityWindowSerializer(serializers.ModelSerializer):
    day_display = serializers.CharField(source="get_day_display", read_only=True)

    class Meta:
        model = AvailabilityWindow
        fields = [
            "id",
            "prof",
            "day",
            "day_display",
            "start_time",
            "end_time",
            "is_preferred",
        ]
        # The professor-scoped endpoint injects the owner in perform_create.
        extra_kwargs = {"prof": {"required": False}}

    def validate(self, attrs):
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if user is not None and not getattr(user, "is_staff", False) and hasattr(user, "prof"):
            prof = user.prof
        else:
            prof = attrs.get("prof", getattr(self.instance, "prof", None))
            if prof is None:
                if user is None or not hasattr(user, "prof"):
                    raise serializers.ValidationError(
                        {"prof": "This field is required."}
                    )
                prof = user.prof

        day = attrs.get("day", getattr(self.instance, "day", None))
        start = attrs.get("start_time", getattr(self.instance, "start_time", None))
        end = attrs.get("end_time", getattr(self.instance, "end_time", None))
        if start is not None and end is not None:
            if start < time(7, 0):
                raise serializers.ValidationError(
                    {"start_time": "Start time must be at or after 07:00 (7:00 AM)."}
                )
            if end > time(20, 0):
                raise serializers.ValidationError(
                    {"end_time": "End time must be at or before 20:00 (8:00 PM)."}
                )
            if start >= end:
                raise serializers.ValidationError(
                    {"end_time": "End time must be later than start time."}
                )
            duration_seconds = (
                (end.hour * 3600 + end.minute * 60 + end.second)
                - (start.hour * 3600 + start.minute * 60 + start.second)
            )
            if duration_seconds < 30 * 60:
                raise serializers.ValidationError(
                    {"end_time": "Availability window must be at least 30 minutes."}
                )
            if prof is not None and day is not None:
                overlapping = AvailabilityWindow.objects.filter(
                    prof=prof,
                    day=day,
                    start_time__lt=end,
                    end_time__gt=start,
                )
                if self.instance is not None:
                    overlapping = overlapping.exclude(pk=self.instance.pk)
                if overlapping.exists():
                    raise serializers.ValidationError(
                        "This time window overlaps an existing availability window on the same day."
                    )
        return attrs


class BusyBlockSerializer(serializers.ModelSerializer):
    day_display = serializers.CharField(source="get_day_display", read_only=True)

    class Meta:
        model = BusyBlock
        fields = ["id", "prof", "day", "day_display", "start_time", "end_time"]

    def validate(self, attrs):
        start = attrs.get("start_time", getattr(self.instance, "start_time", None))
        end = attrs.get("end_time", getattr(self.instance, "end_time", None))
        if start is not None and end is not None and start >= end:
            raise serializers.ValidationError(
                {"end_time": "End time must be later than start time."}
            )
        return attrs


class ScheduleRunSerializer(serializers.ModelSerializer):
    class_count = serializers.SerializerMethodField()
    spread = serializers.SerializerMethodField()
    consecutive = serializers.SerializerMethodField()
    preferred = serializers.SerializerMethodField()

    class Meta:
        model = ScheduleRun
        fields = [
            "id",
            "algorithm",
            "status",
            "runtime_ms",
            "soft_score",
            "spread",
            "consecutive",
            "preferred",
            "created_by",
            "created_at",
            "term",
            "published",
            "class_count",
            "unplaced",
        ]

    def get_class_count(self, obj):
        return obj.classes.count()

    def get_spread(self, obj):
        return (getattr(obj, "breakdown", None) or {}).get("spread", 0.0)

    def get_consecutive(self, obj):
        return (getattr(obj, "breakdown", None) or {}).get("consecutive", 0.0)

    def get_preferred(self, obj):
        return (getattr(obj, "breakdown", None) or {}).get("preferred", 0.0)


class ScheduledClassSerializer(serializers.ModelSerializer):
    day_display = serializers.CharField(source="get_day_display", read_only=True)
    assignment_label = serializers.SerializerMethodField()
    prof_id = serializers.IntegerField(source="assignment.prof_id", read_only=True)
    prof_name = serializers.SerializerMethodField()
    subject_id = serializers.IntegerField(source="assignment.subject_id", read_only=True)
    section_id = serializers.IntegerField(source="assignment.section_id", read_only=True)
    section_name = serializers.SerializerMethodField()
    section_program = serializers.CharField(
        source="assignment.section.program", read_only=True, allow_null=True
    )
    subject_label = serializers.SerializerMethodField()
    subject_description = serializers.CharField(
        source="assignment.subject.description", read_only=True, default=""
    )
    room_name = serializers.SerializerMethodField()
    end_time = serializers.TimeField(read_only=True)
    mode_display = serializers.CharField(source="get_mode_display", read_only=True)
    department_id = serializers.SerializerMethodField()
    department_name = serializers.SerializerMethodField()

    class Meta:
        model = ScheduledClass
        fields = [
            "id",
            "run",
            "assignment",
            "assignment_label",
            "prof_id",
            "prof_name",
            "subject_id",
            "section_id",
            "section_name",
            "section_program",
            "subject_label",
            "subject_description",
            "room",
            "room_name",
            "day",
            "day_display",
            "start_time",
            "end_time",
            "duration_slots",
            "mode",
            "mode_display",
            "department_id",
            "department_name",
            "term",
        ]

    def _program_department_map(self):
        mapping = self.context.get("_program_department_map")
        if mapping is None:
            mapping = {}
            for department in Department.objects.all():
                for program in programs_for_department(department.name):
                    mapping.setdefault(program, department)
            self.context["_program_department_map"] = mapping
        return mapping

    def _resolved_department(self, obj):
        section = obj.assignment.section
        department = self._program_department_map().get(
            (section.program or "").upper()
        )
        return department or obj.assignment.prof.department

    def get_department_id(self, obj):
        department = self._resolved_department(obj)
        return department.id if department else None

    def get_department_name(self, obj):
        department = self._resolved_department(obj)
        return department.name if department else None

    def get_assignment_label(self, obj):
        return str(obj.assignment)

    def get_prof_name(self, obj):
        return str(obj.assignment.prof)

    def get_section_name(self, obj):
        return obj.assignment.section.name

    def get_subject_label(self, obj):
        return str(obj.assignment.subject)

    def get_room_name(self, obj):
        return obj.room.name if obj.room else None


class AuditLogSerializer(serializers.ModelSerializer):
    user_name = serializers.SerializerMethodField()

    class Meta:
        model = AuditLog
        fields = [
            "id",
            "user",
            "user_name",
            "action",
            "model_name",
            "object_id",
            "object_repr",
            "changes",
            "ip_address",
            "user_agent",
            "timestamp",
        ]
        read_only_fields = fields

    def get_user_name(self, obj):
        if obj.user:
            return obj.user.get_full_name() or obj.user.username
        return "System"


class GlobalSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = GlobalSettings
        fields = ["id", "key", "value", "description", "updated_at", "updated_by"]
        read_only_fields = ["key", "updated_at", "updated_by"]


class ConflictResolutionSerializer(serializers.ModelSerializer):
    run_id = serializers.IntegerField(source="run.id", read_only=True)
    run_algorithm = serializers.CharField(source="run.algorithm", read_only=True)
    resolved_by_name = serializers.SerializerMethodField()

    class Meta:
        model = ConflictResolution
        fields = [
            "id",
            "run",
            "run_id",
            "run_algorithm",
            "conflict_type",
            "conflict_details",
            "resolution_type",
            "resolution_details",
            "status",
            "resolved_by",
            "resolved_by_name",
            "resolved_at",
            "created_at",
        ]
        read_only_fields = ["run", "created_at", "resolved_by", "resolved_at"]

    def get_resolved_by_name(self, obj):
        if obj.resolved_by:
            return obj.resolved_by.get_full_name() or obj.resolved_by.username
        return None


class ConflictResolutionResolveSerializer(serializers.Serializer):
    resolution_type = serializers.ChoiceField(choices=ConflictResolution.ResolutionType.choices)
    resolution_details = serializers.JSONField(required=False, default=dict)
