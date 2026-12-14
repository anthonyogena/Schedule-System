from datetime import time as dtime, timezone

from drf_spectacular.utils import (
    OpenApiResponse,
    extend_schema,
    extend_schema_view,
    inline_serializer,
)
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone as dj_timezone
from rest_framework import serializers, status
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.generics import ListAPIView, RetrieveDestroyAPIView
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework import viewsets

from catalog.models import Department, ProfessorSubject, Room, Section, Subject, program_from_name
from core.permissions import IsOwnerOrRegistrar, IsRegistrar, IsRegistrarOrReadOnly, IsProfessor, IsPublicReadOnly
from data_transfer.models import ImportBatch
from users.models import ProfessorPreference, Professors
from users.permissions import IsDepartmentHead
from rest_framework.permissions import IsAuthenticated

from .engines import ALGORITHMS, run
from .models import (
    AcademicTerm, Assignment, AuditLog, AvailabilityWindow, BusyBlock,
    ConflictResolution, DepartmentLoadSubmission, GlobalSettings, MeetingSlot, ScheduledClass, ScheduleRun
)
from .scenario_builder import (
    build_scenario,
    build_scenario_from_published_preferences,
    department_assignment_q,
)
from .services.auto_assign import (
    _subject_departments,
    auto_assign_professors,
    programs_for_department,
)
from .services.feasibility import check_feasibility
from .services.unplaced import (
    describe_unplaced,
    general_room_available,
    refresh_run_state,
    suggest_slots,
    validate_slot,
)
from .analytics.conflicts import audit_conflicts
from .serializers import (
    AssignmentSerializer,
    AuditLogSerializer,
    AvailabilityWindowSerializer,
    BusyBlockSerializer,
    ConflictResolutionSerializer,
    ConflictResolutionResolveSerializer,
    GlobalSettingsSerializer,
    ScheduledClassSerializer,
    ScheduleRunSerializer,
)


def _filter_classes_by_department(queryset, raw_department_id):
    """Scope scheduled classes to a department (prof or section program)."""
    if raw_department_id in (None, ""):
        return queryset
    try:
        department_id = int(raw_department_id)
    except (TypeError, ValueError):
        raise ValidationError(
            {"detail": "'department_id' must be an integer."}
        )
    department = Department.objects.filter(pk=department_id).first()
    if department is None:
        raise ValidationError(
            {"detail": f"Department {department_id} not found."}
        )
    programs = programs_for_department(department.name)
    return queryset.filter(
        Q(assignment__prof__department_id=department.id)
        | Q(assignment__section__program__in=programs)
    )


def _ensure_department_loads_editable(department, term):
    """Block Department Head edits when their teaching load is submitted or locked."""
    if department is None or term is None:
        return
    submission = DepartmentLoadSubmission.objects.filter(
        department=department, term=term
    ).first()
    if submission is None:
        return
    if submission.status == DepartmentLoadSubmission.Status.SUBMITTED:
        raise ValidationError(
            {
                "detail": (
                    f"{department.name}'s teaching load is submitted to the Registrar. "
                    "Reopen it for editing before making changes."
                )
            }
        )
    if submission.status == DepartmentLoadSubmission.Status.LOCKED:
        raise ValidationError(
            {
                "detail": (
                    f"{department.name}'s teaching load is locked by the Registrar. "
                    "Ask the Registrar to unlock it before making changes."
                )
            }
        )


def _validate_dept_head_assignment(user, prof, subject, section, term):
    """Ensure a Department Head only mutates assignments for their department's sections.

    Own-department faculty are always eligible. For cross-department or
    General Education servicing courses, faculty belonging to the servicing
    department, holding a qualification, or holding a published preference
    for the subject may also be assigned to the department's own sections.
    """
    headed = Department.objects.filter(head=user).first()
    if headed is None:
        raise PermissionDenied("Only department heads can manage department assignments.")
    programs = programs_for_department(headed.name)
    if programs and section.program and section.program.upper() not in programs:
        raise ValidationError(
            {
                "section": (
                    f"Section '{section.name}' does not belong to {headed.name}."
                )
            }
        )
    if prof.department_id != headed.id:
        servicing_depts = _subject_departments(subject.id) if subject is not None else set()
        is_qualified = (
            subject is not None
            and ProfessorSubject.objects.filter(professor=prof, subject=subject).exists()
        )
        is_servicing_dept = (
            prof.department_id is not None
            and prof.department_id in servicing_depts
            and headed.id not in servicing_depts
        )
        has_approved_pref = (
            subject is not None
            and ProfessorPreference.objects.filter(
                professor=prof,
                subject=subject,
                status="published",
            ).exists()
        )
        if not (is_qualified or is_servicing_dept or has_approved_pref):
            raise ValidationError(
                {
                    "prof": (
                        f"You can only assign professors from {headed.name} or "
                        "qualified servicing faculty for this subject."
                    )
                }
            )
    _ensure_department_loads_editable(headed, term)
    return headed


@extend_schema_view(
    list=extend_schema(tags=["timetable"]),
    retrieve=extend_schema(tags=["timetable"]),
    create=extend_schema(tags=["timetable"]),
    update=extend_schema(tags=["timetable"]),
    partial_update=extend_schema(tags=["timetable"]),
    destroy=extend_schema(tags=["timetable"]),
)
class AssignmentViewSet(viewsets.ModelViewSet):
    serializer_class = AssignmentSerializer
    permission_classes = [IsRegistrarOrReadOnly]

    def get_permissions(self):
        if self.action in {"create", "update", "partial_update", "destroy", "modality"}:
            return [(IsRegistrar | IsDepartmentHead)()]
        return [IsAuthenticated()]

    def get_queryset(self):
        qs = Assignment.objects.select_related("prof", "subject", "section").all()
        prof_id = self.request.query_params.get("prof_id")
        if prof_id:
            try:
                qs = qs.filter(prof_id=int(prof_id))
            except (TypeError, ValueError):
                pass
        term_id = self.request.query_params.get("term")
        if term_id:
            try:
                qs = qs.filter(term_id=int(term_id))
            except (TypeError, ValueError):
                pass
        else:
            active_term = AcademicTerm.objects.filter(is_active=True).first()
            if active_term is not None:
                qs = qs.filter(term=active_term)
        department_id = self.request.query_params.get("department_id")
        if not self.request.user.is_staff:
            # A department head only ever sees their own department's loads
            # (own faculty + servicing faculty teaching their sections), even
            # if they pass a foreign department_id.
            headed = Department.objects.filter(head=self.request.user).first()
            if headed is not None:
                qs = qs.filter(department_assignment_q(headed)).distinct()
            elif department_id:
                try:
                    qs = qs.filter(prof__department_id=int(department_id))
                except (TypeError, ValueError):
                    raise ValidationError(
                        {"detail": "'department_id' must be an integer."}
                    )
        elif department_id:
            try:
                qs = qs.filter(prof__department_id=int(department_id))
            except (TypeError, ValueError):
                raise ValidationError(
                    {"detail": "'department_id' must be an integer."}
                )
        return qs

    def perform_create(self, serializer):
        prof = serializer.validated_data["prof"]
        subject = serializer.validated_data["subject"]
        section = serializer.validated_data["section"]
        term = (
            serializer.validated_data.get("term")
            or section.term
            or AcademicTerm.objects.filter(is_active=True).first()
        )
        if not self.request.user.is_staff:
            _validate_dept_head_assignment(
                self.request.user, prof, subject, section, term
            )
        try:
            serializer.save(term=term)
        except IntegrityError:
            raise ValidationError(
                {
                    "detail": (
                        "That professor already teaches this subject for that section "
                        "in this term."
                    )
                }
            )

    def perform_update(self, serializer):
        instance = serializer.instance
        prof = serializer.validated_data.get("prof", instance.prof)
        subject = serializer.validated_data.get("subject", instance.subject)
        section = serializer.validated_data.get("section", instance.section)
        term = (
            serializer.validated_data.get("term", instance.term)
            or section.term
            or AcademicTerm.objects.filter(is_active=True).first()
        )
        if not self.request.user.is_staff:
            _validate_dept_head_assignment(
                self.request.user, prof, subject, section, term
            )
        try:
            serializer.save(term=term)
        except IntegrityError:
            raise ValidationError(
                {
                    "detail": (
                        "That professor already teaches this subject for that section "
                        "in this term."
                    )
                }
            )

    def perform_destroy(self, instance):
        if not self.request.user.is_staff:
            _validate_dept_head_assignment(
                self.request.user,
                instance.prof,
                instance.subject,
                instance.section,
                instance.term,
            )
            if ScheduledClass.objects.filter(assignment=instance).exists():
                raise ValidationError(
                    {
                        "detail": (
                            "Cannot remove a teaching load that already has placed classes "
                            "in a schedule run. Regenerate or clear the schedule first."
                        )
                    }
                )
        instance.delete()

    @action(
        detail=True,
        methods=["patch"],
        url_path="modality",
        permission_classes=[IsRegistrar | IsDepartmentHead],
    )
    def modality(self, request, pk=None):
        """Toggle an assignment's lecture meetings between sync and async.

        Lab meetings keep their mode so the load still has a physical-room
        requirement; only lecture/sync rows change.
        """
        assignment = get_object_or_404(
            Assignment.objects.select_related(
                "prof__department", "subject", "section"
            ),
            pk=pk,
        )
        if not request.user.is_staff:
            department = Department.objects.filter(head=request.user).first()
            programs = (
                programs_for_department(department.name) if department is not None else set()
            )
            belongs_to_dept_section = bool(
                programs
                and assignment.section.program
                and assignment.section.program.upper() in programs
            )
            if department is None or (
                assignment.prof.department_id != department.id
                and not belongs_to_dept_section
            ):
                raise PermissionDenied(
                    "Department heads can only edit their own department's "
                    "assignments."
                )
            _ensure_department_loads_editable(department, assignment.term)
        mode = str(request.data.get("mode") or "").strip().lower()
        if mode not in {"sync", "async"}:
            raise ValidationError(
                {"mode": "Must be 'sync' or 'async'."}
            )
        slots = list(assignment.meetings.all())
        if not slots:
            raise ValidationError(
                {"meetings": "This assignment has no meetings to update."}
            )
        target = (
            MeetingSlot.Mode.SYNC
            if mode == "sync"
            else MeetingSlot.Mode.ASYNC
        )
        with transaction.atomic():
            for slot in slots:
                if slot.mode != MeetingSlot.Mode.LAB:
                    slot.mode = target
            MeetingSlot.objects.bulk_update(slots, ["mode"])
            # ScheduledClass stores its own copy of the mode; keep generated and
            # published runs consistent with the assignment.
            ScheduledClass.objects.filter(assignment=assignment).exclude(
                mode=MeetingSlot.Mode.LAB
            ).update(mode=target)
        return Response(
            AssignmentSerializer(
                assignment, context=self.get_serializer_context()
            ).data
        )


@extend_schema_view(
    list=extend_schema(tags=["timetable"]),
    retrieve=extend_schema(tags=["timetable"]),
    create=extend_schema(tags=["timetable"]),
    update=extend_schema(tags=["timetable"]),
    partial_update=extend_schema(tags=["timetable"]),
    destroy=extend_schema(tags=["timetable"]),
)
class AvailabilityWindowViewSet(viewsets.ModelViewSet):
    serializer_class = AvailabilityWindowSerializer
    permission_classes = [IsOwnerOrRegistrar]

    def get_queryset(self):
        qs = AvailabilityWindow.objects.select_related("prof")
        if self.request.user.is_staff:
            return qs
        return qs.filter(prof__user=self.request.user)

    def perform_create(self, serializer):
        prof = self._own_prof()
        if prof is None:
            serializer.save()
        else:
            serializer.save(prof=prof)

    def perform_update(self, serializer):
        prof = self._own_prof()
        if prof is None:
            serializer.save()
        else:
            serializer.save(prof=prof)

    def _own_prof(self):
        if self.request.user.is_staff:
            return None
        prof = getattr(self.request.user, "prof", None)
        if prof is None:
            raise PermissionDenied("No professor profile linked to this account.")
        return prof


@extend_schema_view(
    list=extend_schema(tags=["timetable"]),
    retrieve=extend_schema(tags=["timetable"]),
    create=extend_schema(tags=["timetable"]),
    update=extend_schema(tags=["timetable"]),
    partial_update=extend_schema(tags=["timetable"]),
    destroy=extend_schema(tags=["timetable"]),
)
class BusyBlockViewSet(viewsets.ModelViewSet):
    serializer_class = BusyBlockSerializer
    permission_classes = [IsOwnerOrRegistrar]

    def get_queryset(self):
        qs = BusyBlock.objects.select_related("prof")
        if self.request.user.is_staff:
            return qs
        return qs.filter(prof__user=self.request.user)

    def perform_create(self, serializer):
        prof = self._own_prof()
        if prof is None:
            serializer.save()
        else:
            serializer.save(prof=prof)

    def perform_update(self, serializer):
        prof = self._own_prof()
        if prof is None:
            serializer.save()
        else:
            serializer.save(prof=prof)

    def _own_prof(self):
        if self.request.user.is_staff:
            return None
        prof = getattr(self.request.user, "prof", None)
        if prof is None:
            raise PermissionDenied("No professor profile linked to this account.")
        return prof


@extend_schema(
    tags=["schedules"],
    request=inline_serializer(
        name="AutoAssignRequest",
        fields={
            "term_id": serializers.IntegerField(required=False),
            "replace_auto": serializers.BooleanField(required=False),
            "department_id": serializers.IntegerField(required=False),
        },
    ),
    responses={
        200: OpenApiResponse(description="Auto-assignment completed"),
        400: OpenApiResponse(description="No active academic term found"),
    },
)
class AutoAssignView(APIView):
    permission_classes = [IsRegistrar | IsDepartmentHead]

    def post(self, request):
        term = AcademicTerm.objects.filter(is_active=True).first()
        term_id = request.data.get("term_id")
        if term_id:
            try:
                term = AcademicTerm.objects.get(pk=int(term_id))
            except (AcademicTerm.DoesNotExist, ValueError, TypeError):
                return Response(
                    {"error": f"Academic term {term_id} not found."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        elif term is None:
            return Response(
                {"error": "No active academic term found. Please set a term as active."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        department = None
        raw_department = request.data.get("department_id")
        if request.user.is_staff:
            if raw_department not in (None, ""):
                try:
                    department = Department.objects.get(pk=int(raw_department))
                except (Department.DoesNotExist, ValueError, TypeError):
                    return Response(
                        {"error": f"Department {raw_department} not found."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
        else:
            department = Department.objects.filter(head=request.user).first()
            if department is None:
                return Response(
                    {"error": "Only department heads can scope this request."},
                    status=status.HTTP_403_FORBIDDEN,
                )
            if raw_department not in (None, "") and str(department.pk) != str(
                raw_department
            ):
                return Response(
                    {
                        "error": (
                            "Department heads can only auto-assign their own "
                            "department."
                        )
                    },
                    status=status.HTTP_403_FORBIDDEN,
                )

        if department is not None and not programs_for_department(
            department.name
        ):
            return Response(
                {
                    "error": (
                        f"{department.name} has no mapped academic programs "
                        "for auto-assignment."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not request.user.is_staff and department is not None:
            _ensure_department_loads_editable(department, term)

        replace_auto = request.data.get("replace_auto", False)
        if isinstance(replace_auto, str):
            replace_auto = replace_auto.strip().lower() in {
                "1",
                "true",
                "yes",
                "on",
            }

        stats = auto_assign_professors(
            term,
            replace_auto=bool(replace_auto),
            department=department,
        )
        return Response(
            {
                "term_id": term.id,
                "department_id": department.id if department else None,
                **stats,
            },
            status=status.HTTP_200_OK,
        )


class DepartmentLoadSubmissionListView(APIView):
    """Per-department teaching load submission readiness for an academic term."""

    permission_classes = [IsRegistrar | IsDepartmentHead]

    def _serialize_row(self, department, term, submission):
        count = (
            Assignment.objects.filter(term=term)
            .filter(department_assignment_q(department))
            .count()
            if term is not None
            else 0
        )
        return {
            "department_id": department.id,
            "department_name": department.name,
            "term_id": term.id if term is not None else None,
            "status": (
                submission.status
                if submission is not None
                else DepartmentLoadSubmission.Status.DRAFT
            ),
            "assignment_count": count,
            "professor_count": department.professors.filter(
                user__is_active=True
            ).count(),
            "has_programs": bool(programs_for_department(department.name)),
            "submitted_by_name": (
                submission.submitted_by.get_full_name()
                or submission.submitted_by.username
                if submission and submission.submitted_by
                else None
            ),
            "submitted_at": (
                submission.submitted_at if submission else None
            ),
            "locked_by_name": (
                submission.locked_by.get_full_name()
                or submission.locked_by.username
                if submission and submission.locked_by
                else None
            ),
            "locked_at": submission.locked_at if submission else None,
            "notes": submission.notes if submission else "",
        }

    def get(self, request):
        term = AcademicTerm.objects.filter(is_active=True).first()
        term_id = request.query_params.get("term")
        if term_id:
            try:
                term = AcademicTerm.objects.get(pk=int(term_id))
            except (AcademicTerm.DoesNotExist, ValueError, TypeError):
                return Response(
                    {"error": f"Academic term {term_id} not found."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        if request.user.is_staff:
            departments = Department.objects.all()
        else:
            departments = Department.objects.filter(head=request.user)
        existing = (
            {
                sub.department_id: sub
                for sub in DepartmentLoadSubmission.objects.filter(term=term)
                .select_related("submitted_by", "locked_by")
            }
            if term is not None
            else {}
        )
        return Response(
            [
                self._serialize_row(dept, term, existing.get(dept.id))
                for dept in departments
            ]
        )


class DepartmentLoadSubmissionActionView(APIView):
    """Submit, reopen, lock, or unlock a department's teaching load for a term."""

    permission_classes = [IsRegistrar | IsDepartmentHead]

    def post(self, request, department_id):
        department = get_object_or_404(Department, pk=department_id)
        if not request.user.is_staff and department.head_id != request.user.id:
            return Response(
                {"error": "You can only update your own department's submission."},
                status=status.HTTP_403_FORBIDDEN,
            )

        term = AcademicTerm.objects.filter(is_active=True).first()
        term_id = request.data.get("term_id")
        if term_id:
            try:
                term = AcademicTerm.objects.get(pk=int(term_id))
            except (AcademicTerm.DoesNotExist, ValueError, TypeError):
                return Response(
                    {"error": f"Academic term {term_id} not found."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        elif term is None:
            return Response(
                {"error": "No active academic term found."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        action = str(request.data.get("action") or "").strip().lower()
        notes = str(request.data.get("notes") or "").strip()
        if action not in {"submit", "reopen", "lock", "unlock"}:
            return Response(
                {"error": "action must be one of: submit, reopen, lock, unlock."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if action in {"lock", "unlock"} and not request.user.is_staff:
            return Response(
                {"error": "Only the Registrar can lock or unlock department loads."},
                status=status.HTTP_403_FORBIDDEN,
            )

        submission, _ = DepartmentLoadSubmission.objects.get_or_create(
            department=department,
            term=term,
        )
        now = dj_timezone.now()
        if action == "submit":
            if submission.status == DepartmentLoadSubmission.Status.LOCKED:
                return Response(
                    {"error": "Teaching load is already locked by the Registrar."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            has_loads = (
                Assignment.objects.filter(term=term)
                .filter(department_assignment_q(department))
                .exists()
            )
            if not has_loads:
                return Response(
                    {
                        "error": (
                            f"{department.name} has no teaching loads in {term} yet. "
                            "Assign or auto-assign loads before submitting."
                        )
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
            submission.status = DepartmentLoadSubmission.Status.SUBMITTED
            submission.submitted_by = request.user
            submission.submitted_at = now
        elif action == "reopen":
            if (
                submission.status == DepartmentLoadSubmission.Status.LOCKED
                and not request.user.is_staff
            ):
                return Response(
                    {
                        "error": (
                            "Cannot reopen a locked teaching load. Ask the Registrar "
                            "to unlock it first."
                        )
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
            submission.status = DepartmentLoadSubmission.Status.DRAFT
            submission.locked_by = None
            submission.locked_at = None
        elif action == "lock":
            submission.status = DepartmentLoadSubmission.Status.LOCKED
            submission.locked_by = request.user
            submission.locked_at = now
        elif action == "unlock":
            submission.status = DepartmentLoadSubmission.Status.DRAFT
            submission.locked_by = None
            submission.locked_at = None

        if notes:
            submission.notes = notes
        submission.save()
        return Response(
            DepartmentLoadSubmissionListView()._serialize_row(
                department, term, submission
            ),
            status=status.HTTP_200_OK,
        )


@extend_schema(
    tags=["schedules"],
    request=inline_serializer(
        name="FeasibilityRequest",
        fields={
            "term_id": serializers.IntegerField(required=False),
            "algorithm": serializers.CharField(required=False),
            "time_limit_s": serializers.FloatField(required=False),
        },
    ),
    responses={
        200: OpenApiResponse(description="Feasibility check completed"),
        400: OpenApiResponse(description="No active academic term found"),
    },
)
class FeasibilityView(APIView):
    permission_classes = [IsRegistrar]

    def post(self, request):
        term = AcademicTerm.objects.filter(is_active=True).first()
        term_id = request.data.get("term_id")
        if term_id:
            try:
                term = AcademicTerm.objects.get(pk=int(term_id))
            except (AcademicTerm.DoesNotExist, ValueError, TypeError):
                return Response(
                    {"error": f"Academic term {term_id} not found."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        elif term is None:
            return Response(
                {"error": "No active academic term found. Please set a term as active."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        report = check_feasibility(term)
        return Response(
            {
                "term_id": term.id,
                "term": str(term),
                **report,
            },
            status=status.HTTP_200_OK,
        )


@extend_schema(
    tags=["schedules"],
    request=inline_serializer(
        name="ScheduleGenerateRequest",
        fields={
            "algorithm": serializers.CharField(),
            "time_limit_s": serializers.FloatField(required=False),
            "term_id": serializers.IntegerField(required=False),
            "auto_assign": serializers.BooleanField(required=False),
            "replace_auto": serializers.BooleanField(required=False),
            "force": serializers.BooleanField(required=False),
            "import_batch_id": serializers.IntegerField(required=False),
        },
    ),
    responses={
        201: OpenApiResponse(description="Schedule generated and persisted"),
        400: OpenApiResponse(description="Invalid algorithm or time limit, or schedule infeasible"),
    },
)
class ScheduleGenerateView(APIView):
    permission_classes = [IsRegistrar | IsDepartmentHead]

    def post(self, request):
        algorithm = request.data.get("algorithm")
        if algorithm not in ALGORITHMS:
            return Response(
                {
                    "error": (
                        f"Unknown algorithm '{algorithm}'. "
                        f"Choose from {sorted(ALGORITHMS)}."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        time_limit = request.data.get("time_limit_s", 30)
        try:
            time_limit = float(time_limit)
        except (TypeError, ValueError):
            return Response(
                {"error": "time_limit_s must be a number."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        term = AcademicTerm.objects.filter(is_active=True).first()

        term_id = request.data.get("term_id")
        if term_id:
            try:
                term = AcademicTerm.objects.get(pk=int(term_id))
            except (AcademicTerm.DoesNotExist, ValueError, TypeError):
                return Response(
                    {"error": f"Academic term {term_id} not found."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        elif term is None:
            return Response(
                {"error": "No active academic term found. Please set a term as active."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        department = None
        raw_department = request.data.get("department_id")
        if request.user.is_staff:
            if raw_department not in (None, ""):
                try:
                    department = Department.objects.get(pk=int(raw_department))
                except (Department.DoesNotExist, ValueError, TypeError):
                    return Response(
                        {"error": f"Department {raw_department} not found."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
        else:
            department = Department.objects.filter(head=request.user).first()
            if department is None:
                return Response(
                    {"error": "Only department heads can scope schedule generation."},
                    status=status.HTTP_403_FORBIDDEN,
                )
            if raw_department not in (None, "") and str(department.pk) != str(
                raw_department
            ):
                return Response(
                    {
                        "error": (
                            "Department heads can only generate schedules for their "
                            "own department."
                        )
                    },
                    status=status.HTTP_403_FORBIDDEN,
                )

        auto_assign = request.data.get("auto_assign", True)
        if isinstance(auto_assign, str):
            auto_assign = auto_assign.strip().lower() not in {
                "0",
                "false",
                "no",
                "off",
            }
        replace_auto = request.data.get("replace_auto", False)
        if isinstance(replace_auto, str):
            replace_auto = replace_auto.strip().lower() in {
                "1",
                "true",
                "yes",
                "on",
            }

        force = request.data.get("force", False)
        if isinstance(force, str):
            force = force.strip().lower() in {
                "1",
                "true",
                "yes",
                "on",
            }

        batch = None
        scope = None
        raw_batch = request.data.get("import_batch_id")
        if raw_batch not in (None, ""):
            try:
                batch_id = int(raw_batch)
            except (TypeError, ValueError):
                return Response(
                    {"error": "import_batch_id must be an integer or null."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            batch = ImportBatch.objects.filter(
                pk=batch_id, status=ImportBatch.Status.COMMITTED
            ).first()
            if batch is None:
                return Response(
                    {"error": "Select a committed import batch, or all active records."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            scope = batch.scoped_ids()
            if not any(scope.values()):
                return Response(
                    {
                        "error": (
                            "This import batch contains no sections, subjects, "
                            "or assignments to schedule."
                        )
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

        # Feasibility pre-check
        feasibility = check_feasibility(term, department=department)
        if not feasibility["feasible"] and not force:
            return Response(
                {
                    "error": "Schedule likely infeasible",
                    "feasibility_report": feasibility,
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        auto_stats = None
        if auto_assign:
            if not request.user.is_staff and department is not None:
                _ensure_department_loads_editable(department, term)
            auto_stats = auto_assign_professors(
                term,
                replace_auto=replace_auto,
                department=department,
                section_ids=scope["section_ids"] if scope else None,
                subject_ids=scope["subject_ids"] if scope else None,
            )

        base_run = None
        other_classes = []
        dept_class_q = None
        if department is not None:
            dept_class_q = department_assignment_q(department, prefix="assignment__")
            base_run = ScheduleRun.objects.filter(term=term).order_by("-created_at").first()
            if base_run is not None:
                other_classes = list(
                    base_run.classes.select_related(
                        "assignment__prof__department",
                        "assignment__subject",
                        "assignment__section",
                        "room",
                    ).exclude(dept_class_q)
                )

        scenario = build_scenario(
            term=term,
            section_ids=scope["section_ids"] if scope else None,
            assignment_ids=scope["assignment_ids"] if scope else None,
            department=department,
            locked_classes=other_classes,
        )
        result = run(algorithm, scenario, time_limit_s=time_limit)
        unplaced_details = describe_unplaced(scenario, result.unplaced)

        with transaction.atomic():
            if department is not None and base_run is not None:
                dept_assignment_ids = set(
                    Assignment.objects.filter(term=term)
                    .filter(department_assignment_q(department))
                    .values_list("id", flat=True)
                )
                base_run.classes.filter(dept_class_q).delete()
                ScheduledClass.objects.bulk_create(
                    [
                        ScheduledClass(
                            run=base_run,
                            assignment_id=pc.assignment_id,
                            room_id=pc.room_id,
                            day=pc.day,
                            start_time=dtime(pc.start // 60, pc.start % 60),
                            duration_slots=pc.duration_slots,
                            mode=pc.mode or None,
                            term=term,
                        )
                        for pc in result.classes
                    ]
                )
                preserved_unplaced = [
                    entry
                    for entry in (base_run.unplaced or [])
                    if entry.get("department") != department.name
                    and int(entry.get("assignment_id") or 0) not in dept_assignment_ids
                ]
                base_run.unplaced = preserved_unplaced + unplaced_details
                base_run.algorithm = algorithm
                base_run.runtime_ms = result.runtime_ms
                base_run.save(update_fields=["unplaced", "algorithm", "runtime_ms"])
                refresh_run_state(base_run)
                run_obj = base_run
            else:
                run_obj = ScheduleRun.objects.create(
                    algorithm=algorithm,
                    status=(
                        ScheduleRun.Status.FEASIBLE
                        if result.feasible
                        else ScheduleRun.Status.INFEASIBLE
                    ),
                    runtime_ms=result.runtime_ms,
                    soft_score=result.soft_score,
                    breakdown=result.breakdown,
                    created_by=request.user,
                    term=term,
                    import_batch=batch,
                    unplaced=unplaced_details,
                )

                ScheduledClass.objects.bulk_create(
                    [
                        ScheduledClass(
                            run=run_obj,
                            assignment_id=pc.assignment_id,
                            room_id=pc.room_id,
                            day=pc.day,
                            start_time=dtime(pc.start // 60, pc.start % 60),
                            duration_slots=pc.duration_slots,
                            mode=pc.mode or None,
                            term=term,
                        )
                        for pc in result.classes
                    ]
                )

        payload = {
            "run_id": run_obj.id,
            "algorithm": algorithm,
            "status": run_obj.status,
            "feasible": result.feasible,
            "runtime_ms": result.runtime_ms,
            "soft_score": result.soft_score,
            "class_count": len(result.classes),
            "violations": result.violations,
            "warnings": result.warnings,
            "unplaced": unplaced_details,
            "import_batch_id": batch.id if batch else None,
            "import_batch_filename": batch.filename if batch else "",
        }
        if department is not None:
            payload["department_id"] = department.id
            payload["department_name"] = department.name
            payload["preserved_other_classes"] = len(other_classes)
            payload["merged_into_existing_run"] = base_run is not None
        if auto_stats is not None:
            payload["auto_assign"] = auto_stats

        return Response(payload, status=status.HTTP_201_CREATED)


@extend_schema(
    tags=["schedules"],
    request=inline_serializer(
        name="ScheduleGenerateFromPublishedRequest",
        fields={
            "algorithm": serializers.CharField(),
            "time_limit_s": serializers.FloatField(required=False),
            "term_id": serializers.IntegerField(required=False),
            "force": serializers.BooleanField(required=False),
        },
    ),
    responses={
        201: OpenApiResponse(description="Schedule generated from published preferences"),
        400: OpenApiResponse(description="Invalid algorithm, no published preferences, or schedule infeasible"),
    },
)
class ScheduleGenerateFromPublishedView(APIView):
    permission_classes = [IsRegistrar]

    def post(self, request):
        algorithm = request.data.get("algorithm")
        if algorithm not in ALGORITHMS:
            return Response(
                {
                    "error": (
                        f"Unknown algorithm '{algorithm}'. "
                        f"Choose from {sorted(ALGORITHMS)}."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        time_limit = request.data.get("time_limit_s", 30)
        try:
            time_limit = float(time_limit)
        except (TypeError, ValueError):
            return Response(
                {"error": "time_limit_s must be a number."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        term = AcademicTerm.objects.filter(is_active=True).first()

        term_id = request.data.get("term_id")
        if term_id:
            try:
                term = AcademicTerm.objects.get(pk=int(term_id))
            except (AcademicTerm.DoesNotExist, ValueError, TypeError):
                return Response(
                    {"error": f"Academic term {term_id} not found."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        elif term is None:
            return Response(
                {"error": "No active academic term found. Please set a term as active."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        force = request.data.get("force", False)
        if isinstance(force, str):
            force = force.strip().lower() in {"1", "true", "yes", "on"}

        from users.models import ProfessorPreference
        published_count = ProfessorPreference.objects.filter(term=term, status="published").count()
        if published_count == 0:
            return Response(
                {"error": "No published preferences found for this term."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        scenario = build_scenario_from_published_preferences(term=term)
        result = run(algorithm, scenario, time_limit_s=time_limit)
        unplaced_details = describe_unplaced(scenario, result.unplaced)

        with transaction.atomic():
            run_obj = ScheduleRun.objects.create(
                algorithm=algorithm,
                status=(
                    ScheduleRun.Status.FEASIBLE
                    if result.feasible
                    else ScheduleRun.Status.INFEASIBLE
                ),
                runtime_ms=result.runtime_ms,
                soft_score=result.soft_score,
                breakdown=result.breakdown,
                created_by=request.user,
                term=term,
                unplaced=unplaced_details,
            )

            ScheduledClass.objects.bulk_create(
                [
                    ScheduledClass(
                        run=run_obj,
                        assignment_id=0,
                        room_id=pc.room_id,
                        day=pc.day,
                        start_time=dtime(pc.start // 60, pc.start % 60),
                        duration_slots=pc.duration_slots,
                        mode=pc.mode or None,
                        term=term,
                    )
                    for pc in result.classes
                ]
            )

        payload = {
            "run_id": run_obj.id,
            "algorithm": algorithm,
            "status": run_obj.status,
            "feasible": result.feasible,
            "runtime_ms": result.runtime_ms,
            "soft_score": result.soft_score,
            "class_count": len(result.classes),
            "violations": result.violations,
            "warnings": result.warnings,
            "unplaced": unplaced_details,
            "source": "published_preferences",
            "published_preferences_count": published_count,
        }

        return Response(payload, status=status.HTTP_201_CREATED)


@extend_schema(tags=["schedules"])
class ScheduleRunListView(ListAPIView):
    permission_classes = [IsRegistrar | IsDepartmentHead]
    queryset = ScheduleRun.objects.prefetch_related("classes").all()
    serializer_class = ScheduleRunSerializer


def _active_published_run_ids() -> set[int]:
    """Return the single latest published ScheduleRun ID per term."""
    active_ids: set[int] = set()
    seen_terms: set[int | None] = set()
    for run_id, term_id in (
        ScheduleRun.objects.filter(published=True)
        .order_by("-created_at", "-id")
        .values_list("id", "term_id")
    ):
        if term_id not in seen_terms:
            seen_terms.add(term_id)
            active_ids.add(run_id)
    return active_ids


@extend_schema(tags=["schedules"])
class ScheduleRunDetailView(RetrieveDestroyAPIView):
    permission_classes = [IsRegistrar]
    queryset = ScheduleRun.objects.prefetch_related("classes").all()
    serializer_class = ScheduleRunSerializer

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        if instance.published and instance.id in _active_published_run_ids():
            return Response(
                {"detail": "Cannot delete the active published schedule run."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        instance.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


@extend_schema(tags=["schedules"])
class ScheduleRunClearUnpublishedView(APIView):
    permission_classes = [IsRegistrar]

    def delete(self, request):
        with transaction.atomic():
            active_ids = _active_published_run_ids()
            qs = ScheduleRun.objects.exclude(pk__in=active_ids)
            deleted_count = qs.count()
            qs.delete()
        return Response({"deleted": deleted_count}, status=status.HTTP_200_OK)


@extend_schema(tags=["schedules"])
class ScheduleRunClassesView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, pk):
        run_obj = get_object_or_404(ScheduleRun, pk=pk)
        qs = run_obj.classes.select_related(
            "assignment__prof", "assignment__subject", "assignment__section", "room"
        )

        if request.user.is_staff:
            # Registrar sees all
            pass
        elif hasattr(request.user, "prof"):
            # Professor sees only their classes
            qs = qs.filter(assignment__prof__user=request.user)
        else:
            # Other authenticated users (future: student) see nothing by default
            qs = qs.none()

        params = request.query_params
        if params.get("prof"):
            qs = qs.filter(assignment__prof_id=self._int_param("prof", params["prof"]))
        if params.get("section"):
            qs = qs.filter(assignment__section_id=self._int_param("section", params["section"]))
        if params.get("room"):
            qs = qs.filter(room_id=self._int_param("room", params["room"]))
        if params.get("day"):
            qs = qs.filter(day=self._int_param("day", params["day"]))
        if "department_id" in params:
            qs = _filter_classes_by_department(
                qs, params.get("department_id")
            )

        return Response(ScheduledClassSerializer(qs, many=True).data)

    def post(self, request, pk):
        """Create a single scheduled class in a run (registrar only)."""
        if not request.user.is_staff:
            return Response(
                {"error": "Registrar only."},
                status=status.HTTP_403_FORBIDDEN,
            )

        run_obj = get_object_or_404(ScheduleRun, pk=pk)

        assignment_id = request.data.get("course_assignment") or request.data.get(
            "assignment"
        )
        room_id = request.data.get("room")
        day = request.data.get("day_of_week")
        if day is None:
            day = request.data.get("day")
        start_time = request.data.get("start_time")
        duration_slots = request.data.get("duration_slots", 1)
        mode = request.data.get("mode", None)

        if not assignment_id or room_id is None or day is None or not start_time:
            return Response(
                {
                    "error": "course_assignment, room, day_of_week, and start_time are required."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            assignment = Assignment.objects.get(pk=assignment_id)
        except Assignment.DoesNotExist:
            return Response(
                {"error": "Assignment not found."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        room = None
        if room_id not in (None, ""):
            try:
                room = Room.objects.get(pk=room_id)
            except Room.DoesNotExist:
                return Response(
                    {"error": "Room not found."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        try:
            day = int(day)
            duration_slots = int(duration_slots)
            start_time = dtime.fromisoformat(str(start_time))
        except (TypeError, ValueError):
            return Response(
                {
                    "error": "day_of_week and duration_slots must be integers, and start_time must be HH:MM."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        scheduled_class = ScheduledClass.objects.create(
            run=run_obj,
            assignment=assignment,
            room=room,
            day=day,
            start_time=start_time,
            duration_slots=duration_slots,
            mode=mode,
            term=run_obj.term,
        )
        return Response(
            ScheduledClassSerializer(scheduled_class).data,
            status=status.HTTP_201_CREATED,
        )

    def _int_param(self, name, raw):
        try:
            return int(raw)
        except (TypeError, ValueError):
            raise ValidationError({"detail": f"'{name}' must be an integer."})


@extend_schema(tags=["schedules"])
class ScheduleRunPublishedClassesView(APIView):
    """Public read-only access to published schedule run classes."""
    permission_classes = [IsPublicReadOnly]

    def get(self, request, pk):
        run_obj = get_object_or_404(ScheduleRun, pk=pk, published=True)
        qs = run_obj.classes.select_related(
            "assignment__prof", "assignment__subject", "assignment__section", "room"
        )
        return Response(ScheduledClassSerializer(qs, many=True).data)


@extend_schema(tags=["schedules"])
class ScheduleMyView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        run_obj = None
        run_id = request.query_params.get("run_id")
        if request.user.is_staff and run_id:
            try:
                run_obj = ScheduleRun.objects.filter(pk=int(run_id)).first()
            except (TypeError, ValueError):
                run_obj = None
        else:
            # Resolve the selected term (?term=<id>) or fall back to the active term.
            term_id = request.query_params.get("term")
            term = None
            if term_id:
                try:
                    term = AcademicTerm.objects.get(pk=int(term_id))
                except (AcademicTerm.DoesNotExist, ValueError, TypeError):
                    pass
            if term is None:
                term = AcademicTerm.objects.filter(is_active=True).first()

            run_obj = (
                ScheduleRun.objects.filter(term=term).order_by("-created_at").first()
                if term
                else None
            )
        if run_obj is None:
            return Response([])

        if request.user.is_staff:
            # Registrar sees all classes in the selected term run
            qs = run_obj.classes.select_related(
                "assignment__prof", "assignment__subject", "assignment__section", "room"
            )
            prof_id = request.query_params.get("prof")
            if prof_id:
                try:
                    qs = qs.filter(assignment__prof_id=int(prof_id))
                except (TypeError, ValueError):
                    pass
            if "department_id" in request.query_params:
                qs = _filter_classes_by_department(
                    qs, request.query_params.get("department_id")
                )
        else:
            headed = Department.objects.filter(head=request.user).first()
            scope = (request.query_params.get("scope") or "").strip().lower()
            raw_dept = request.query_params.get("department_id")
            if headed is not None and (
                scope == "department"
                or raw_dept not in (None, "")
                or not hasattr(request.user, "prof")
            ):
                if raw_dept not in (None, "") and str(headed.id) != str(raw_dept):
                    raise PermissionDenied(
                        "Department heads can only view their own department's schedule."
                    )
                qs = _filter_classes_by_department(
                    run_obj.classes.select_related(
                        "assignment__prof",
                        "assignment__subject",
                        "assignment__section",
                        "room",
                    ),
                    headed.id,
                )
                prof_id = request.query_params.get("prof")
                if prof_id:
                    try:
                        qs = qs.filter(assignment__prof_id=int(prof_id))
                    except (TypeError, ValueError):
                        pass
            elif hasattr(request.user, "prof"):
                # Professor sees only their classes
                prof = request.user.prof
                qs = run_obj.classes.select_related(
                    "assignment__prof",
                    "assignment__subject",
                    "assignment__section",
                    "room",
                ).filter(assignment__prof=prof)
            else:
                return Response(
                    {"error": "No professor profile linked to this account."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        return Response(ScheduledClassSerializer(qs, many=True).data)


@extend_schema(tags=["schedules"])
class StudentScheduleView(APIView):
    """Public read-only schedule lookup by section (no login required)."""

    permission_classes = [IsPublicReadOnly]

    def get(self, request):
        section = request.query_params.get("section", "").strip()
        term = request.query_params.get("term", "").strip()

        if not section:
            return Response([])

        # Pick the run to read from: latest published run for the term,
        # falling back to the latest run overall (so demo/unpublished data
        # is still visible during development).
        runs_qs = ScheduleRun.objects.all()
        if term:
            try:
                runs_qs = runs_qs.filter(term_id=int(term))
            except (TypeError, ValueError):
                pass

        run_obj = (
            runs_qs.filter(published=True).order_by("-created_at").first()
        )
        if not run_obj:
            run_obj = runs_qs.order_by("-created_at").first()

        if not run_obj:
            return Response([])

        qs = (
            run_obj.classes.select_related(
                "assignment__prof__user",
                "assignment__subject",
                "assignment__section",
                "room",
            )
            .filter(
                assignment__section__name__iexact=section,
                assignment__section__is_active=True,
                assignment__subject__is_active=True,
            )
            .order_by("day", "start_time")
        )

        return Response(ScheduledClassSerializer(qs, many=True).data)


# ==================== ADMIN PANEL APIs ====================

@extend_schema(tags=["admin"])
class AdminDashboardView(APIView):
    """Admin dashboard summary: counts, recent runs, conflicts."""
    permission_classes = [IsRegistrar]

    def get(self, request):
        from catalog.models import Department, Room, Section, Subject
        from users.models import Professors
        from django.db.models import Count
        from django.utils import timezone
        from datetime import timedelta

        # Resolve the selected term (?term=<id>) or fall back to the active term.
        term_id = request.query_params.get("term")
        active_term = None
        if term_id:
            try:
                active_term = AcademicTerm.objects.get(pk=int(term_id))
            except (AcademicTerm.DoesNotExist, ValueError, TypeError):
                active_term = None
        if active_term is None:
            active_term = AcademicTerm.objects.filter(is_active=True).first()

        # Basic counts (filtered by the selected/active term when available).
        if active_term is not None:
            total_departments = Department.objects.count()
            total_rooms = Room.objects.count()
            total_sections = Section.objects.filter(term=active_term).count()
            total_subjects = Subject.objects.count()
            total_professors = Professors.objects.filter(
                assignments__term=active_term
            ).distinct().count()
            total_assignments = Assignment.objects.filter(term=active_term).count()
            total_runs = ScheduleRun.objects.filter(term=active_term).count()
        else:
            total_departments = Department.objects.count()
            total_rooms = Room.objects.count()
            total_sections = Section.objects.count()
            total_subjects = Subject.objects.count()
            total_professors = Professors.objects.count()
            total_assignments = Assignment.objects.count()
            total_runs = ScheduleRun.objects.count()

        # Active term specific counts
        if active_term:
            term_sections = Section.objects.filter(term=active_term).count()
            term_assignments = Assignment.objects.filter(term=active_term).count()
            term_runs = ScheduleRun.objects.filter(term=active_term).count()
        else:
            term_sections = term_assignments = term_runs = 0

        # Recent runs (last 10)
        recent_runs = ScheduleRun.objects.select_related("term", "created_by").order_by("-created_at")[:10]
        recent_runs_data = [
            {
                "id": r.id,
                "algorithm": r.algorithm,
                "status": r.status,
                "term": str(r.term) if r.term else None,
                "published": r.published,
                "runtime_ms": r.runtime_ms,
                "class_count": r.classes.count(),
                "created_by": r.created_by.username if r.created_by else None,
                "created_at": r.created_at,
            }
            for r in recent_runs
        ]

        # Conflict summary for latest feasible run
        latest_feasible_run = ScheduleRun.objects.filter(status=ScheduleRun.Status.FEASIBLE).order_by("-created_at").first()
        conflicts_count = 0
        if latest_feasible_run:
            conflicts_count = self._count_conflicts(latest_feasible_run)

        return Response({
            "counts": {
                "departments": total_departments,
                "rooms": total_rooms,
                "sections": total_sections,
                "subjects": total_subjects,
                "professors": total_professors,
                "assignments": total_assignments,
                "schedule_runs": total_runs,
            },
            "active_term": {
                "id": active_term.id if active_term else None,
                "name": str(active_term) if active_term else None,
                "code": active_term.code if active_term else None,
                "sections": term_sections,
                "assignments": term_assignments,
                "runs": term_runs,
            } if active_term else None,
            "recent_runs": recent_runs_data,
            "latest_feasible_run": {
                "id": latest_feasible_run.id,
                "conflicts": conflicts_count,
                "published": latest_feasible_run.published,
            } if latest_feasible_run else None,
        })

    def _count_conflicts(self, run_obj):
        """Count constraint violations in a schedule run."""
        classes = run_obj.classes.select_related(
            "assignment__prof", "assignment__subject", "assignment__section", "room"
        )
        conflicts = 0

        # Room double-booking
        room_bookings = {}
        for c in classes:
            key = (c.room_id, c.day, c.start_time, c.duration_slots)
            room_bookings[key] = room_bookings.get(key, 0) + 1
        conflicts += sum(1 for count in room_bookings.values() if count > 1)

        # Professor double-booking
        prof_bookings = {}
        for c in classes:
            key = (c.assignment.prof_id, c.day, c.start_time, c.duration_slots)
            prof_bookings[key] = prof_bookings.get(key, 0) + 1
        conflicts += sum(1 for count in prof_bookings.values() if count > 1)

        # Section double-booking
        section_bookings = {}
        for c in classes:
            key = (c.assignment.section_id, c.day, c.start_time, c.duration_slots)
            section_bookings[key] = section_bookings.get(key, 0) + 1
        conflicts += sum(1 for count in section_bookings.values() if count > 1)

        # Room capacity violations
        for c in classes:
            if c.room and c.assignment.section.headcount > c.room.capacity:
                conflicts += 1

        return conflicts


@extend_schema(tags=["admin"])
class AdminStatsView(APIView):
    """Detailed stats for charts and analytics."""
    permission_classes = [IsRegistrar]

    def get(self, request):
        from catalog.models import Department, Room, Section, Subject
        from users.models import Professors
        from django.db.models import Count, Avg

        active_term = AcademicTerm.objects.filter(is_active=True).first()

        # Runs by algorithm
        runs_by_algo = ScheduleRun.objects.values("algorithm").annotate(count=Count("id")).order_by("-count")

        # Runs by status
        runs_by_status = ScheduleRun.objects.values("status").annotate(count=Count("id")).order_by("-count")

        # Runs by term
        runs_by_term = ScheduleRun.objects.values("term__year", "term__semester").annotate(count=Count("id")).order_by("-term__year", "-term__semester")

        # Assignments by professor (top 10)
        assignments_by_prof = Assignment.objects.select_related("prof__user").values(
            "prof__user__username", "prof__user__first_name", "prof__user__last_name"
        ).annotate(count=Count("id")).order_by("-count")[:10]

        # Sections by program
        sections_by_program = Section.objects.values("program").annotate(count=Count("id")).order_by("-count")

        # Sections by year_level
        sections_by_year = Section.objects.values("year_level").annotate(count=Count("id")).order_by("year_level")

        # Room capacity distribution
        room_capacities = Room.objects.values("capacity").annotate(count=Count("id")).order_by("capacity")

        # Average runtime by algorithm
        avg_runtime = ScheduleRun.objects.filter(runtime_ms__gt=0).values("algorithm").annotate(avg_runtime=Avg("runtime_ms")).order_by("avg_runtime")

        return Response({
            "runs_by_algorithm": list(runs_by_algo),
            "runs_by_status": list(runs_by_status),
            "runs_by_term": list(runs_by_term),
            "assignments_by_professor": list(assignments_by_prof),
            "sections_by_program": list(sections_by_program),
            "sections_by_year_level": list(sections_by_year),
            "room_capacities": list(room_capacities),
            "avg_runtime_by_algorithm": list(avg_runtime),
            "active_term": active_term.code if active_term else None,
        })


@extend_schema(tags=["admin"])
class ScheduleRunConflictsView(APIView):
    """Get detailed constraint violations for a schedule run."""
    permission_classes = [IsRegistrar]

    def get(self, request, pk):
        run_obj = get_object_or_404(ScheduleRun, pk=pk)
        classes = run_obj.classes.select_related(
            "assignment__prof__user", "assignment__subject", "assignment__section", "room"
        )
        return Response(audit_conflicts(classes)["details"])


@extend_schema(tags=["admin"])
class ScheduleRunUnplacedOptionsView(APIView):
    """Conflict-free slot suggestions for an unplaced meeting."""
    permission_classes = [IsRegistrar]

    def get(self, request, pk, meeting_id):
        run_obj = get_object_or_404(ScheduleRun, pk=pk)
        entry = next(
            (
                item
                for item in (run_obj.unplaced or [])
                if int(item.get("meeting_id", -1)) == meeting_id
            ),
            None,
        )
        if entry is None:
            return Response(
                {"error": "That meeting is not unplaced in this run."},
                status=status.HTTP_404_NOT_FOUND,
            )
        if run_obj.term_id is None:
            return Response(
                {"error": "This run has no academic term."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        allow_general = str(request.query_params.get("allow_general", "")).lower() in {
            "1",
            "true",
            "yes",
            "on",
        }
        try:
            suggestions = suggest_slots(
                run_obj, entry, allow_general=allow_general
            )
            general_available = general_room_available(run_obj, entry)
        except Assignment.DoesNotExist:
            return Response(
                {"error": "The assignment for this meeting no longer exists."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(
            {
                "meeting": entry,
                **suggestions,
                "general_available": general_available,
            }
        )


@extend_schema(tags=["admin"])
class ScheduleRunUnplacedResolveView(APIView):
    """Place an unplaced meeting into a chosen conflict-free slot."""
    permission_classes = [IsRegistrar]

    def post(self, request, pk, meeting_id):
        day = request.data.get("day")
        start_time = request.data.get("start_time")
        room_id = request.data.get("room_id")
        allow_general = request.data.get("allow_general", False)
        if isinstance(allow_general, str):
            allow_general = allow_general.strip().lower() in {
                "1",
                "true",
                "yes",
                "on",
            }
        allow_caps = request.data.get("allow_caps", False)
        if isinstance(allow_caps, str):
            allow_caps = allow_caps.strip().lower() in {
                "1",
                "true",
                "yes",
                "on",
            }

        try:
            day = int(day)
            start_time = dtime.fromisoformat(str(start_time))
            room_id = int(room_id) if room_id not in (None, "") else None
        except (TypeError, ValueError):
            return Response(
                {
                    "error": (
                        "day must be an integer, start_time must be HH:MM, "
                        "and room_id must be an integer or null."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        raw_prof = request.data.get("prof_id")
        try:
            prof_id = int(raw_prof) if raw_prof not in (None, "") else None
        except (TypeError, ValueError):
            return Response(
                {"error": "prof_id must be an integer or null."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        with transaction.atomic():
            run_obj = get_object_or_404(
                ScheduleRun.objects.select_for_update(), pk=pk
            )
            entries = list(run_obj.unplaced or [])
            entry = next(
                (
                    item
                    for item in entries
                    if int(item.get("meeting_id", -1)) == meeting_id
                ),
                None,
            )
            if entry is None:
                return Response(
                    {"error": "That meeting is not unplaced in this run."},
                    status=status.HTTP_404_NOT_FOUND,
                )
            if int(entry.get("assignment_id") or 0) <= 0:
                return Response(
                    {
                        "error": (
                            "This meeting has no saved assignment and cannot "
                            "be resolved."
                        )
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if run_obj.term_id is None:
                return Response(
                    {"error": "This run has no academic term."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            assignment = Assignment.objects.select_related(
                "prof__department"
            ).filter(pk=entry["assignment_id"]).first()
            if assignment is None:
                return Response(
                    {"error": "The assignment for this meeting no longer exists."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            new_prof = None
            if prof_id is not None and prof_id != assignment.prof_id:
                new_prof = Professors.objects.filter(
                    pk=prof_id, user__is_active=True
                ).select_related("department").first()
                if new_prof is None:
                    return Response(
                        {"error": "That professor is not active."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                if new_prof.department_id != assignment.prof.department_id:
                    return Response(
                        {
                            "error": (
                                "Reassigning is limited to the assignment's "
                                "own department."
                            )
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                if Assignment.objects.filter(
                    prof=new_prof,
                    subject=assignment.subject,
                    section=assignment.section,
                    term=assignment.term,
                ).exists():
                    return Response(
                        {
                            "error": (
                                f"Prof. {new_prof} already teaches this subject "
                                "for this section."
                            )
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                if run_obj.classes.filter(assignment=assignment).exists():
                    return Response(
                        {
                            "error": (
                                f"Prof. {assignment.prof}'s assignment already has "
                                "placed meetings; reassigning would move them too."
                            )
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )

            try:
                room = validate_slot(
                    run_obj,
                    entry,
                    day,
                    start_time,
                    room_id,
                    allow_general=allow_general,
                    prof_id=new_prof.pk if new_prof else None,
                    allow_caps=bool(allow_caps),
                )
            except Assignment.DoesNotExist:
                return Response(
                    {"error": "The assignment for this meeting no longer exists."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            except ValueError as error:
                return Response(
                    {"error": str(error)}, status=status.HTTP_400_BAD_REQUEST
                )

            if new_prof is not None:
                assignment.prof = new_prof
                assignment.save(update_fields=["prof"])

            scheduled_class = ScheduledClass.objects.create(
                run=run_obj,
                assignment_id=entry["assignment_id"],
                room_id=room.id if room else None,
                day=day,
                start_time=start_time,
                duration_slots=int(entry.get("duration_slots") or 1),
                mode=entry.get("mode") or None,
                term=run_obj.term,
            )
            run_obj.unplaced = [
                item
                for item in entries
                if int(item.get("meeting_id", -1)) != meeting_id
            ]
            run_obj.save(update_fields=["unplaced"])
            _, hard_overlaps = refresh_run_state(run_obj)

        return Response(
            {
                "class": ScheduledClassSerializer(scheduled_class).data,
                "unplaced": run_obj.unplaced,
                "status": run_obj.status,
                "feasible": run_obj.status == ScheduleRun.Status.FEASIBLE,
                "hard_overlaps": hard_overlaps,
            }
        )


@extend_schema(
    tags=["admin"],
    request=inline_serializer(
        name="PublishScheduleRequest",
        fields={
            "published": serializers.BooleanField(),
            "allow_partial": serializers.BooleanField(required=False),
        },
    ),
    responses={
        200: OpenApiResponse(description="Schedule publish status updated"),
        400: OpenApiResponse(description="Hard overlaps or partial publish not allowed"),
        404: OpenApiResponse(description="Schedule run not found"),
    },
)
class ScheduleRunPublishView(APIView):
    """Publish or unpublish a schedule run."""
    permission_classes = [IsRegistrar]

    def patch(self, request, pk):
        published = request.data.get("published")
        if published is None:
            return Response(
                {"error": "published field is required (true/false)"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        allow_partial = request.data.get("allow_partial", False)
        if isinstance(allow_partial, str):
            allow_partial = allow_partial.strip().lower() in {
                "1",
                "true",
                "yes",
                "on",
            }

        with transaction.atomic():
            run_obj = get_object_or_404(
                ScheduleRun.objects.select_for_update(), pk=pk
            )

            if published:
                unplaced_count, hard_overlaps = refresh_run_state(
                    run_obj, update_status=False
                )
                if hard_overlaps > 0:
                    return Response(
                        {
                            "error": "Cannot publish a run with double-booked classes.",
                            "hard_overlaps": hard_overlaps,
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                if unplaced_count > 0 and not allow_partial:
                    return Response(
                        {
                            "error": (
                                f"Schedule has {unplaced_count} unplaced meeting(s). "
                                "Publish anyway to accept a partial schedule."
                            ),
                            "unplaced": unplaced_count,
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )

            if published:
                ScheduleRun.objects.filter(
                    term_id=run_obj.term_id,
                    published=True,
                ).exclude(pk=run_obj.pk).update(published=False)

            run_obj.published = bool(published)
            run_obj.save(update_fields=["published"])

        return Response({
            "id": run_obj.id,
            "published": run_obj.published,
            "status": run_obj.status,
            "partial": bool(run_obj.unplaced),
            "message": f"Schedule run {'published' if published else 'unpublished'} successfully",
        })


@extend_schema(
    tags=["admin"],
    request=inline_serializer(
        name="BulkCreateSectionsRequest",
        fields={
            "sections": serializers.ListField(
                child=inline_serializer(
                    name="SectionInput",
                    fields={
                        "name": serializers.CharField(max_length=50),
                        "headcount": serializers.IntegerField(min_value=1),
                        "program": serializers.CharField(max_length=20, required=False, default=""),
                        "year_level": serializers.IntegerField(min_value=1, max_value=6, required=False, default=1),
                        "term": serializers.IntegerField(required=False),
                    },
                ),
            ),
        },
    ),
    responses={
        201: OpenApiResponse(description="Sections created"),
        400: OpenApiResponse(description="Validation errors"),
    },
)
class BulkCreateSectionsView(APIView):
    """Bulk create sections."""
    permission_classes = [IsRegistrar]

    def post(self, request):
        sections_data = request.data.get("sections", [])
        if not sections_data:
            return Response(
                {"error": "sections list is required"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        active_term = AcademicTerm.objects.filter(is_active=True).first()
        created = []
        errors = []

        for idx, data in enumerate(sections_data):
            try:
                term_id = data.get("term", active_term.id if active_term else None)
                if not term_id:
                    errors.append({"index": idx, "error": "term is required and no active term found"})
                    continue

                term = AcademicTerm.objects.get(pk=term_id)
                section = Section.objects.create(
                    name=data["name"],
                    headcount=data["headcount"],
                    program=data.get("program", ""),
                    year_level=data.get("year_level", 1),
                    term=term,
                )
                created.append({
                    "id": section.id,
                    "name": section.name,
                    "headcount": section.headcount,
                    "program": section.program,
                    "year_level": section.year_level,
                    "term": str(section.term),
                })
            except Exception as e:
                errors.append({"index": idx, "error": str(e)})

        return Response({
            "created": created,
            "errors": errors,
            "created_count": len(created),
            "error_count": len(errors),
        }, status=status.HTTP_201_CREATED if created else status.HTTP_400_BAD_REQUEST)


@extend_schema(
    tags=["admin"],
    request=inline_serializer(
        name="BulkCreateAssignmentsRequest",
        fields={
            "assignments": serializers.ListField(
                child=inline_serializer(
                    name="AssignmentInput",
                    fields={
                        "prof": serializers.IntegerField(),
                        "subject": serializers.IntegerField(),
                        "section": serializers.IntegerField(),
                        "term": serializers.IntegerField(required=False),
                        "meetings": serializers.ListField(
                            child=inline_serializer(
                                name="MeetingInput",
                                fields={
                                    "mode": serializers.ChoiceField(choices=["async", "sync", "lab"]),
                                    "duration_slots": serializers.IntegerField(min_value=1, required=False),
                                },
                            ),
                            required=False,
                        ),
                    },
                ),
            ),
        },
    ),
    responses={
        201: OpenApiResponse(description="Assignments created"),
        400: OpenApiResponse(description="Validation errors"),
    },
)
class BulkCreateAssignmentsView(APIView):
    """Bulk create assignments with meetings."""
    permission_classes = [IsRegistrar]

    def post(self, request):
        assignments_data = request.data.get("assignments", [])
        if not assignments_data:
            return Response(
                {"error": "assignments list is required"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        active_term = AcademicTerm.objects.filter(is_active=True).first()
        created = []
        errors = []

        for idx, data in enumerate(assignments_data):
            try:
                term_id = data.get("term", active_term.id if active_term else None)
                if not term_id:
                    errors.append({"index": idx, "error": "term is required and no active term found"})
                    continue

                term = AcademicTerm.objects.get(pk=term_id)
                assignment = Assignment.objects.create(
                    prof_id=data["prof"],
                    subject_id=data["subject"],
                    section_id=data["section"],
                    term=term,
                )

                meetings_data = data.get("meetings", [])
                if not meetings_data:
                    meetings_data = [{"mode": "sync", "duration_slots": 2}]

                for order, m_data in enumerate(meetings_data, start=1):
                    MeetingSlot.objects.create(
                        assignment=assignment,
                        order=order,
                        mode=m_data.get("mode", "sync"),
                        duration_slots=m_data.get("duration_slots", {"sync": 2, "async": 1, "lab": 3}.get(m_data.get("mode", "sync"), 1)),
                    )

                created.append({
                    "id": assignment.id,
                    "prof": assignment.prof_id,
                    "subject": assignment.subject_id,
                    "section": assignment.section_id,
                    "term": str(assignment.term),
                    "meetings": [
                        {"order": m.order, "mode": m.mode, "duration_slots": m.duration_slots}
                        for m in assignment.meetings.all()
                    ],
                })
            except Exception as e:
                errors.append({"index": idx, "error": str(e)})

        return Response({
            "created": created,
            "errors": errors,
            "created_count": len(created),
            "error_count": len(errors),
        }, status=status.HTTP_201_CREATED if created else status.HTTP_400_BAD_REQUEST)


# ==================== PROFESSOR PANEL APIs ====================

@extend_schema(tags=["professor"])
class ProfessorProfileView(APIView):
    """Current professor profile with current term assignments."""
    permission_classes = [IsProfessor]

    def get(self, request):
        prof = request.user.prof
        active_term = AcademicTerm.objects.filter(is_active=True).first()

        assignments = Assignment.objects.filter(prof=prof).select_related(
            "subject", "section", "term"
        ).prefetch_related("meetings")

        if active_term:
            assignments = assignments.filter(term=active_term)

        assignments_data = []
        for a in assignments:
            meetings_data = [
                {
                    "id": m.id,
                    "order": m.order,
                    "mode": m.mode,
                    "mode_display": m.get_mode_display(),
                    "duration_slots": m.duration_slots,
                }
                for m in a.meetings.all()
            ]
            assignments_data.append({
                "id": a.id,
                "subject": {
                    "id": a.subject.id,
                    "code": a.subject.code,
                    "title": a.subject.title,
                    "description": a.subject.description or "",
                    "units": a.subject.units,
                },
                "section": {
                    "id": a.section.id,
                    "name": a.section.name,
                    "headcount": a.section.headcount,
                    "program": a.section.program,
                    "year_level": a.section.year_level,
                },
                "term": {
                    "id": a.term.id,
                    "code": a.term.code,
                    "name": str(a.term),
                } if a.term else None,
                "meetings": meetings_data,
            })

        return Response({
            "id": prof.id,
            "user": {
                "id": prof.user.id,
                "username": prof.user.username,
                "full_name": prof.user.get_full_name() or prof.user.username,
                "email": prof.user.email,
            },
            "department": {
                "id": prof.department.id,
                "name": prof.department.name,
            } if prof.department else None,
            "max_daily_hours": prof.max_daily_hours,
            "max_consecutive": prof.max_consecutive,
            "active_term": {
                "id": active_term.id,
                "code": active_term.code,
                "name": str(active_term),
            } if active_term else None,
            "assignments": assignments_data,
        })


@extend_schema(tags=["professor"])
class ProfessorMyAssignmentsView(APIView):
    """Assignments for the current professor in the active term."""
    permission_classes = [IsProfessor]

    def get(self, request):
        prof = request.user.prof
        active_term = AcademicTerm.objects.filter(is_active=True).first()
        assignments = Assignment.objects.filter(prof=prof).select_related(
            "prof", "subject", "section", "term"
        ).prefetch_related("meetings")

        if active_term:
            assignments = assignments.filter(term=active_term)

        serializer = AssignmentSerializer(assignments, many=True)
        return Response(serializer.data)


@extend_schema(tags=["professor"])
class ProfessorScheduleView(APIView):
    """Professor's weekly grid schedule for active term."""
    permission_classes = [IsProfessor]

    def get(self, request):
        prof = request.user.prof
        run_id = request.query_params.get("run_id")
        if run_id:
            run_obj = get_object_or_404(ScheduleRun, pk=run_id)
        else:
            run_obj = ScheduleRun.objects.filter(
                term__is_active=True
            ).order_by("-created_at").first()

        if run_obj is None:
            return Response({
                "schedule": [],
                "message": "No schedule run found for active term",
            })

        classes = run_obj.classes.select_related(
            "assignment__prof", "assignment__subject", "assignment__section", "room"
        ).filter(assignment__prof=prof).order_by("day", "start_time")

        schedule_data = []
        for c in classes:
            schedule_data.append({
                "id": c.id,
                "day": c.day,
                "day_name": c.get_day_display(),
                "start_time": c.start_time.strftime("%H:%M"),
                "end_time": c.end_time.strftime("%H:%M"),
                "duration_slots": c.duration_slots,
                "subject": {
                    "code": c.assignment.subject.code,
                    "title": c.assignment.subject.title,
                    "description": c.assignment.subject.description or "",
                },
                "section": {
                    "name": c.assignment.section.name,
                    "program": c.assignment.section.program,
                    "year_level": c.assignment.section.year_level,
                },
                "room": {
                    "id": c.room.id,
                    "name": c.room.name,
                    "building": c.room.building,
                } if c.room else None,
                "mode": c.mode,
                "mode_display": c.get_mode_display() if c.mode else None,
            })

        return Response({
            "schedule_run": {
                "id": run_obj.id,
                "algorithm": run_obj.algorithm,
                "status": run_obj.status,
                "published": run_obj.published,
            },
            "schedule": schedule_data,
        })


@extend_schema(tags=["professor"])
class ProfessorScheduleConflictsView(APIView):
    """Professor's personal schedule conflicts for active term."""
    permission_classes = [IsProfessor]

    def get(self, request):
        prof = request.user.prof
        run_obj = ScheduleRun.objects.filter(
            term__is_active=True
        ).order_by("-created_at").first()

        if run_obj is None:
            return Response({
                "conflicts": [],
                "message": "No schedule run found for active term",
            })

        classes = run_obj.classes.select_related(
            "assignment__prof__user", "assignment__subject", "assignment__section", "room"
        ).filter(assignment__prof=prof).order_by("day", "start_time")

        conflicts = {
            "room_conflicts": [],
            "professor_conflicts": [],
            "section_conflicts": [],
            "capacity_violations": [],
            "availability_violations": [],
            "consecutive_violations": [],
            "daily_hours_violations": [],
        }

        # Room double-booking (affecting this professor)
        room_bookings = {}
        for c in classes:
            key = (c.room_id, c.day, c.start_time, c.duration_slots)
            if key not in room_bookings:
                room_bookings[key] = []
            room_bookings[key].append(c)
        for key, bookings in room_bookings.items():
            if len(bookings) > 1:
                conflicts["room_conflicts"].append({
                    "room": bookings[0].room.name if bookings[0].room else "N/A",
                    "day": bookings[0].get_day_display(),
                    "start_time": bookings[0].start_time.strftime("%H:%M"),
                    "duration_slots": bookings[0].duration_slots,
                    "classes": [
                        {
                            "id": b.id,
                            "subject": b.assignment.subject.code,
                            "section": b.assignment.section.name,
                            "professor": b.assignment.prof.user.get_full_name() or b.assignment.prof.user.username,
                        }
                        for b in bookings
                    ]
                })

        # Professor double-booking (this professor)
        prof_bookings = {}
        for c in classes:
            key = (c.assignment.prof_id, c.day, c.start_time, c.duration_slots)
            if key not in prof_bookings:
                prof_bookings[key] = []
            prof_bookings[key].append(c)
        for key, bookings in prof_bookings.items():
            if len(bookings) > 1:
                conflicts["professor_conflicts"].append({
                    "professor": bookings[0].assignment.prof.user.get_full_name() or bookings[0].assignment.prof.user.username,
                    "day": bookings[0].get_day_display(),
                    "start_time": bookings[0].start_time.strftime("%H:%M"),
                    "duration_slots": bookings[0].duration_slots,
                    "classes": [
                        {
                            "id": b.id,
                            "subject": b.assignment.subject.code,
                            "section": b.assignment.section.name,
                        }
                        for b in bookings
                    ]
                })

        # Section double-booking
        section_bookings = {}
        for c in classes:
            key = (c.assignment.section_id, c.day, c.start_time, c.duration_slots)
            if key not in section_bookings:
                section_bookings[key] = []
            section_bookings[key].append(c)
        for key, bookings in section_bookings.items():
            if len(bookings) > 1:
                conflicts["section_conflicts"].append({
                    "section": bookings[0].assignment.section.name,
                    "day": bookings[0].get_day_display(),
                    "start_time": bookings[0].start_time.strftime("%H:%M"),
                    "duration_slots": bookings[0].duration_slots,
                    "classes": [
                        {
                            "id": b.id,
                            "subject": b.assignment.subject.code,
                            "professor": b.assignment.prof.user.get_full_name() or b.assignment.prof.user.username,
                        }
                        for b in bookings
                    ]
                })

        # Room capacity violations
        for c in classes:
            if c.room and c.assignment.section.headcount > c.room.capacity:
                conflicts["capacity_violations"].append({
                    "class_id": c.id,
                    "room": c.room.name,
                    "capacity": c.room.capacity,
                    "headcount": c.assignment.section.headcount,
                    "subject": c.assignment.subject.code,
                    "section": c.assignment.section.name,
                })

        # Professor availability violations
        from timetable.models import AvailabilityWindow
        availability_map = {}
        for aw in AvailabilityWindow.objects.filter(prof=prof):
            key = (aw.prof_id, aw.day)
            if key not in availability_map:
                availability_map[key] = []
            availability_map[key].append((aw.start_time, aw.end_time))

        for c in classes:
            prof_id = c.assignment.prof_id
            day = c.day
            class_start = c.start_time
            class_end = c.end_time
            key = (prof_id, day)
            if key in availability_map:
                available = False
                for start, end in availability_map[key]:
                    if start <= class_start and class_end <= end:
                        available = True
                        break
                if not available:
                    conflicts["availability_violations"].append({
                        "class_id": c.id,
                        "professor": c.assignment.prof.user.get_full_name() or c.assignment.prof.user.username,
                        "day": c.get_day_display(),
                        "class_time": f"{class_start.strftime('%H:%M')}-{class_end.strftime('%H:%M')}",
                        "available_windows": [
                            f"{s.strftime('%H:%M')}-{e.strftime('%H:%M')}" for s, e in availability_map[key]
                        ],
                    })

        # Consecutive hours violations (per professor per day)
        from collections import defaultdict
        prof_day_classes = defaultdict(list)
        for c in classes:
            prof_day_classes[(c.assignment.prof_id, c.day)].append(c)

        for (prof_id, day), day_classes in prof_day_classes.items():
            day_classes.sort(key=lambda x: x.start_time)
            prof_obj = day_classes[0].assignment.prof
            max_consecutive = prof_obj.max_consecutive
            for i in range(len(day_classes)):
                current = day_classes[i]
                current_end = current.end_time
                consecutive_slots = current.duration_slots
                for j in range(i + 1, len(day_classes)):
                    next_class = day_classes[j]
                    if next_class.start_time == current_end:
                        consecutive_slots += next_class.duration_slots
                        current_end = next_class.end_time
                    else:
                        break
                if consecutive_slots > max_consecutive:
                    conflicts["consecutive_violations"].append({
                        "professor": prof_obj.user.get_full_name() or prof_obj.user.username,
                        "day": day_classes[0].get_day_display(),
                        "max_consecutive": max_consecutive,
                        "actual_consecutive": consecutive_slots,
                        "classes": [
                            {
                                "id": c.id,
                                "subject": c.assignment.subject.code,
                                "start": c.start_time.strftime("%H:%M"),
                                "end": c.end_time.strftime("%H:%M"),
                            }
                            for c in day_classes[i:i+3]
                        ]
                    })
                    break

        # Daily hours violations
        for (prof_id, day), day_classes in prof_day_classes.items():
            prof_obj = day_classes[0].assignment.prof
            max_daily = prof_obj.max_daily_hours
            total_slots = sum(c.duration_slots for c in day_classes)
            if total_slots > max_daily:
                conflicts["daily_hours_violations"].append({
                    "professor": prof_obj.user.get_full_name() or prof_obj.user.username,
                    "day": day_classes[0].get_day_display(),
                    "max_daily_hours": max_daily,
                    "actual_hours": total_slots,
                    "classes": [
                        {
                            "id": c.id,
                            "subject": c.assignment.subject.code,
                            "start": c.start_time.strftime("%H:%M"),
                            "end": c.end_time.strftime("%H:%M"),
                        }
                        for c in day_classes
                    ]
                })

        return Response(conflicts)


@extend_schema_view(
    list=extend_schema(tags=["professor"]),
    retrieve=extend_schema(tags=["professor"]),
    create=extend_schema(tags=["professor"]),
    update=extend_schema(tags=["professor"]),
    partial_update=extend_schema(tags=["professor"]),
    destroy=extend_schema(tags=["professor"]),
)
class ProfessorAvailabilityViewSet(viewsets.ModelViewSet):
    """Professor's own availability windows."""
    serializer_class = AvailabilityWindowSerializer
    permission_classes = [IsProfessor]

    def get_queryset(self):
        return AvailabilityWindow.objects.filter(prof=self.request.user.prof)

    def perform_create(self, serializer):
        serializer.save(prof=self.request.user.prof)

    def perform_update(self, serializer):
        serializer.save(prof=self.request.user.prof)


@extend_schema_view(
    list=extend_schema(tags=["professor"]),
    retrieve=extend_schema(tags=["professor"]),
    create=extend_schema(tags=["professor"]),
    update=extend_schema(tags=["professor"]),
    partial_update=extend_schema(tags=["professor"]),
    destroy=extend_schema(tags=["professor"]),
)
class ProfessorBusyBlockViewSet(viewsets.ModelViewSet):
    """Professor's own busy blocks."""
    serializer_class = BusyBlockSerializer
    permission_classes = [IsProfessor]

    def get_queryset(self):
        return BusyBlock.objects.filter(prof=self.request.user.prof)

    def perform_create(self, serializer):
        serializer.save(prof=self.request.user.prof)

    def perform_update(self, serializer):
        serializer.save(prof=self.request.user.prof)


# ==================== PUBLIC SCHEDULE API ====================

@extend_schema(tags=["public"])
class PublicTermsView(APIView):
    """List all published terms."""
    permission_classes = [IsPublicReadOnly]

    def get(self, request):
        published_runs = ScheduleRun.objects.filter(
            published=True
        ).select_related("term").order_by("-term__year", "-term__semester")

        terms = []
        seen_terms = set()
        for run in published_runs:
            if run.term and run.term.id not in seen_terms:
                seen_terms.add(run.term.id)
                terms.append({
                    "id": run.term.id,
                    "code": run.term.code,
                    "name": str(run.term),
                    "year": run.term.year,
                    "semester": run.term.semester,
                    "start_date": run.term.start_date,
                    "end_date": run.term.end_date,
                    "is_active": run.term.is_active,
                })
        return Response(terms)


def _program_from_section_name(name):
    """Fallback program lookup for sections saved before the backfill."""
    return program_from_name(name) or None


@extend_schema(tags=["public"])
class PublicTermScheduleView(APIView):
    """Weekly grid schedule for a published term."""
    permission_classes = [IsPublicReadOnly]

    def get(self, request, term_code):
        # Parse term_code like "2024-1" or "2024-2"
        try:
            year, semester = map(int, term_code.split("-"))
        except ValueError:
            return Response(
                {"error": "Invalid term code format. Use 'YYYY-S' (e.g., '2024-1')"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        term = get_object_or_404(AcademicTerm, year=year, semester=semester)
        run_obj = ScheduleRun.objects.filter(term=term, published=True).order_by("-created_at").first()

        if run_obj is None:
            return Response({
                "schedule": [],
                "message": f"No published schedule found for term {term_code}",
                "term": {
                    "id": term.id,
                    "code": term.code,
                    "name": str(term),
                },
            })

        classes = run_obj.classes.select_related(
            "assignment__prof__user",
            "assignment__prof__department",
            "assignment__subject",
            "assignment__section",
            "room",
        ).filter(
            assignment__section__is_active=True,
            assignment__subject__is_active=True,
        ).order_by("day", "start_time")

        schedule_data = []
        for c in classes:
            schedule_data.append({
                "id": c.id,
                "day": c.day,
                "day_name": c.get_day_display(),
                "start_time": c.start_time.strftime("%H:%M"),
                "end_time": c.end_time.strftime("%H:%M"),
                "duration_slots": c.duration_slots,
                "subject": {
                    "code": c.assignment.subject.code,
                    "title": c.assignment.subject.title,
                    "description": c.assignment.subject.description or "",
                },
                "section": {
                    "id": c.assignment.section.id,
                    "name": c.assignment.section.name,
                    "program": c.assignment.section.program,
                    "year_level": c.assignment.section.year_level,
                },
                "room": {
                    "id": c.room.id,
                    "name": c.room.name,
                    "building": c.room.building,
                } if c.room else None,
                "professor": {
                    "id": c.assignment.prof.id,
                    "name": c.assignment.prof.user.get_full_name() or c.assignment.prof.user.username,
                    "department": (
                        c.assignment.prof.department.name
                        if c.assignment.prof.department
                        else None
                    ),
                },
                "mode": c.mode,
                "department_name": _program_from_section_name(c.assignment.section.name),
                "mode_display": c.get_mode_display() if c.mode else None,
            })

        return Response({
            "schedule_run": {
                "id": run_obj.id,
                "algorithm": run_obj.algorithm,
                "status": run_obj.status,
                "published": run_obj.published,
            },
            "term": {
                "id": term.id,
                "code": term.code,
                "name": str(term),
            },
            "schedule": schedule_data,
        })


@extend_schema(tags=["public"])
class PublicTermSectionsView(APIView):
    """All sections with published schedules for a term."""
    permission_classes = [IsPublicReadOnly]

    def get(self, request, term_code):
        try:
            year, semester = map(int, term_code.split("-"))
        except ValueError:
            return Response(
                {"error": "Invalid term code format. Use 'YYYY-S' (e.g., '2024-1')"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        term = get_object_or_404(AcademicTerm, year=year, semester=semester)
        run_obj = ScheduleRun.objects.filter(term=term, published=True).order_by("-created_at").first()

        if run_obj is None:
            return Response({
                "sections": [],
                "message": f"No published schedule found for term {term_code}",
            })

        # Get unique sections from published schedule
        section_ids = run_obj.classes.filter(
            assignment__section__is_active=True,
            assignment__subject__is_active=True,
        ).values_list("assignment__section_id", flat=True).distinct()
        sections = Section.objects.filter(id__in=section_ids).select_related("term")

        sections_data = []
        for s in sections:
            sections_data.append({
                "id": s.id,
                "name": s.name,
                "headcount": s.headcount,
                "program": _program_from_section_name(s.name),
                "year_level": s.year_level,
                "term": {
                    "id": s.term.id,
                    "code": s.term.code,
                    "name": str(s.term),
                } if s.term else None,
            })

        return Response({
            "term": {
                "id": term.id,
                "code": term.code,
                "name": str(term),
            },
            "sections": sections_data,
        })


@extend_schema(tags=["public"])
class PublicSectionScheduleView(APIView):
    """Published schedule for a specific section."""
    permission_classes = [IsPublicReadOnly]

    def get(self, request, term_code, section_id):
        try:
            year, semester = map(int, term_code.split("-"))
        except ValueError:
            return Response(
                {"error": "Invalid term code format. Use 'YYYY-S' (e.g., '2024-1')"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        term = get_object_or_404(AcademicTerm, year=year, semester=semester)
        run_obj = ScheduleRun.objects.filter(term=term, published=True).order_by("-created_at").first()

        if run_obj is None:
            return Response({
                "schedule": [],
                "message": f"No published schedule found for term {term_code}",
            })

        section = get_object_or_404(
            Section, id=section_id, term=term, is_active=True
        )

        classes = run_obj.classes.select_related(
            "assignment__prof__user", "assignment__subject", "assignment__section", "room"
        ).filter(
            assignment__section=section,
            assignment__subject__is_active=True,
        ).order_by("day", "start_time")

        if not classes.exists():
            return Response({
                "schedule": [],
                "message": f"No published schedule for section {section.name} in term {term_code}",
                "section": {
                    "id": section.id,
                    "name": section.name,
                    "program": section.program,
                    "year_level": section.year_level,
                },
                "term": {
                    "id": term.id,
                    "code": term.code,
                    "name": str(term),
                },
            })

        schedule_data = []
        for c in classes:
            schedule_data.append({
                "id": c.id,
                "day": c.day,
                "day_name": c.get_day_display(),
                "start_time": c.start_time.strftime("%H:%M"),
                "end_time": c.end_time.strftime("%H:%M"),
                "duration_slots": c.duration_slots,
                "subject": {
                    "code": c.assignment.subject.code,
                    "title": c.assignment.subject.title,
                    "description": c.assignment.subject.description or "",
                },
                "room": {
                    "id": c.room.id,
                    "name": c.room.name,
                    "building": c.room.building,
                } if c.room else None,
                "professor": {
                    "id": c.assignment.prof.id,
                    "name": c.assignment.prof.user.get_full_name() or c.assignment.prof.user.username,
                    "department": (
                        c.assignment.prof.department.name
                        if c.assignment.prof.department
                        else None
                    ),
                },
                "mode": c.mode,
                "mode_display": c.get_mode_display() if c.mode else None,
            })

        return Response({
            "schedule_run": {
                "id": run_obj.id,
                "algorithm": run_obj.algorithm,
                "status": run_obj.status,
                "published": run_obj.published,
            },
            "section": {
                "id": section.id,
                "name": section.name,
                "program": section.program,
                "year_level": section.year_level,
                "headcount": section.headcount,
            },
            "term": {
                "id": term.id,
                "code": term.code,
                "name": str(term),
            },
            "schedule": schedule_data,
        })


# ==================== ADVANCED FEATURES ====================

@extend_schema(tags=["audit"])
class AuditLogListView(ListAPIView):
    """List audit log entries."""
    permission_classes = [IsRegistrar]
    serializer_class = AuditLogSerializer

    def get_queryset(self):
        qs = AuditLog.objects.select_related("user").all()

        # Filter by action
        action = self.request.query_params.get("action")
        if action:
            qs = qs.filter(action=action)

        # Filter by model
        model = self.request.query_params.get("model")
        if model:
            qs = qs.filter(model_name=model)

        # Filter by user
        user = self.request.query_params.get("user")
        if user:
            qs = qs.filter(user_id=user)

        # Filter by date range
        from_date = self.request.query_params.get("from")
        if from_date:
            qs = qs.filter(timestamp__gte=from_date)
        to_date = self.request.query_params.get("to")
        if to_date:
            qs = qs.filter(timestamp__lte=to_date)

        return qs.order_by("-timestamp")


@extend_schema(tags=["settings"])
class GlobalSettingsView(APIView):
    """Get or update global settings."""
    permission_classes = [IsRegistrar]

    def get(self, request):
        """Get all settings."""
        settings = GlobalSettings.objects.all()
        return Response(GlobalSettingsSerializer(settings, many=True).data)

    def patch(self, request):
        """Update multiple settings."""
        updates = request.data.get("settings", [])
        if not updates:
            return Response(
                {"error": "settings list is required"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        updated = []
        errors = []
        for item in updates:
            key = item.get("key")
            value = item.get("value")
            description = item.get("description", "")
            if not key:
                errors.append({"key": key, "error": "key is required"})
                continue
            try:
                obj = GlobalSettings.set(key, value, description, request.user)
                updated.append(GlobalSettingsSerializer(obj).data)
            except Exception as e:
                errors.append({"key": key, "error": str(e)})

        return Response({
            "updated": updated,
            "errors": errors,
        })


@extend_schema(tags=["settings"])
class GlobalSettingDetailView(APIView):
    """Get or update a single setting."""
    permission_classes = [IsRegistrar]

    def get(self, request, key):
        setting = get_object_or_404(GlobalSettings, key=key)
        return Response(GlobalSettingsSerializer(setting).data)

    def patch(self, request, key):
        setting = get_object_or_404(GlobalSettings, key=key)
        value = request.data.get("value")
        description = request.data.get("description", setting.description)
        if value is None:
            return Response(
                {"error": "value is required"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        setting.value = value
        setting.description = description
        setting.updated_by = request.user
        setting.save()
        return Response(GlobalSettingsSerializer(setting).data)


@extend_schema(tags=["conflicts"])
class ConflictResolutionListView(ListAPIView):
    """List conflict resolutions for a schedule run."""
    permission_classes = [IsRegistrar]
    serializer_class = ConflictResolutionSerializer

    def get_queryset(self):
        run_id = self.kwargs.get("run_id")
        return ConflictResolution.objects.filter(run_id=run_id).select_related("run", "resolved_by")


@extend_schema(
    tags=["conflicts"],
    request=ConflictResolutionResolveSerializer,
    responses={
        200: ConflictResolutionSerializer,
        404: OpenApiResponse(description="Conflict not found"),
    },
)
class ConflictResolutionResolveView(APIView):
    """Resolve a conflict."""
    permission_classes = [IsRegistrar]

    def post(self, request, pk):
        conflict = get_object_or_404(ConflictResolution, pk=pk)
        serializer = ConflictResolutionResolveSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        conflict.resolution_type = serializer.validated_data["resolution_type"]
        conflict.resolution_details = serializer.validated_data.get("resolution_details", {})
        conflict.status = ConflictResolution.Status.RESOLVED
        conflict.resolved_by = request.user
        conflict.resolved_at = timezone.now()
        conflict.save()

        return Response(ConflictResolutionSerializer(conflict).data)


@extend_schema(
    tags=["conflicts"],
    responses={
        200: OpenApiResponse(description="Conflict ignored"),
        404: OpenApiResponse(description="Conflict not found"),
    },
)
class ConflictResolutionIgnoreView(APIView):
    """Ignore a conflict."""
    permission_classes = [IsRegistrar]

    def post(self, request, pk):
        conflict = get_object_or_404(ConflictResolution, pk=pk)
        conflict.status = ConflictResolution.Status.IGNORED
        conflict.resolved_by = request.user
        conflict.resolved_at = timezone.now()
        conflict.save()
        return Response(ConflictResolutionSerializer(conflict).data)


# ==================== SCHEDULE CLASS MODIFICATION ====================

@extend_schema(
    tags=["schedules"],
    description="Update a scheduled class (room, day, start_time). Registrar only.",
    request=inline_serializer(
        name="ScheduledClassUpdateRequest",
        fields={
            "room": serializers.IntegerField(required=False),
            "day": serializers.IntegerField(required=False),
            "start_time": serializers.TimeField(required=False),
        },
    ),
    responses={
        200: ScheduledClassSerializer,
        400: OpenApiResponse(description="Invalid data"),
        403: OpenApiResponse(description="Registrar only"),
        404: OpenApiResponse(description="Class not found"),
    },
)
class ScheduleRunClassUpdateView(APIView):
    """Update a scheduled class: room, day, start_time, duration, mode, plus
    the related assignment's professor / subject / section. Registrar only."""

    permission_classes = [IsRegistrar]

    def patch(self, request, run_pk, class_pk):
        scheduled_class = get_object_or_404(
            ScheduledClass, pk=class_pk, run_id=run_pk
        )

        # ---- ScheduledClass fields ----
        if "room" in request.data:
            room_id = request.data["room"]
            if room_id in (None, ""):
                scheduled_class.room = None
            else:
                try:
                    scheduled_class.room = Room.objects.get(pk=room_id)
                except Room.DoesNotExist:
                    return Response(
                        {"error": "Room not found."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

        if "day" in request.data:
            scheduled_class.day = request.data["day"]

        if "start_time" in request.data:
            try:
                scheduled_class.start_time = dtime.fromisoformat(
                    str(request.data["start_time"])
                )
            except (TypeError, ValueError):
                return Response(
                    {"error": "start_time must be in HH:MM format."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        if "duration_slots" in request.data:
            scheduled_class.duration_slots = request.data["duration_slots"]

        if "mode" in request.data:
            scheduled_class.mode = request.data["mode"]

        scheduled_class.save()

        # ---- Assignment fields (professor, subject, section) ----
        assignment = scheduled_class.assignment
        assignment_dirty = False

        if "prof_id" in request.data:
            try:
                assignment.prof = Professors.objects.get(
                    pk=request.data["prof_id"]
                )
                assignment_dirty = True
            except Professors.DoesNotExist:
                return Response(
                    {"error": "Professor not found."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        if "subject_id" in request.data:
            try:
                assignment.subject = Subject.objects.get(
                    pk=request.data["subject_id"]
                )
                assignment_dirty = True
            except Subject.DoesNotExist:
                return Response(
                    {"error": "Subject not found."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        if "section_id" in request.data:
            try:
                assignment.section = Section.objects.get(
                    pk=request.data["section_id"]
                )
                assignment_dirty = True
            except Section.DoesNotExist:
                return Response(
                    {"error": "Section not found."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        if assignment_dirty:
            assignment.save()

        return Response(ScheduledClassSerializer(scheduled_class).data)


@extend_schema(
    tags=["schedules"],
    description="Delete a specific scheduled class. Registrar only.",
    responses={
        204: OpenApiResponse(description="Class deleted"),
        403: OpenApiResponse(description="Registrar only"),
        404: OpenApiResponse(description="Class not found"),
    },
)
class ScheduleRunClassDeleteView(APIView):
    """Delete a specific scheduled class. Registrar only."""

    permission_classes = [IsRegistrar]

    def delete(self, request, run_pk, class_pk):
        scheduled_class = get_object_or_404(
            ScheduledClass, pk=class_pk, run_id=run_pk
        )
        scheduled_class.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


@extend_schema(
    tags=["schedules"],
    description="Clear all scheduled classes in a run. Registrar only.",
    responses={
        204: OpenApiResponse(description="All classes cleared"),
        403: OpenApiResponse(description="Registrar only"),
        404: OpenApiResponse(description="Run not found"),
    },
)
class ScheduleRunClearView(APIView):
    """Clear all scheduled classes in a run. Registrar only."""

    permission_classes = [IsRegistrar]

    def delete(self, request, pk):
        run_obj = get_object_or_404(ScheduleRun, pk=pk)
        run_obj.classes.all().delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
