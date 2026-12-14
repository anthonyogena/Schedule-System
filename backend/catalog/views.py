from django.db.models import Q
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema_view, extend_schema
from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.generics import (
    ListCreateAPIView,
    RetrieveUpdateAPIView,
    RetrieveUpdateDestroyAPIView,
)
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from core.permissions import IsRegistrar, IsRegistrarOrReadOnly

from .models import Department, ProfessorSubject, Room, Section, SectionSubject, Subject
from .serializers import (
    AcademicTermSerializer,
    DepartmentSerializer,
    ProfessorSubjectSerializer,
    RoomSerializer,
    SectionSerializer,
    SectionSubjectSerializer,
    SubjectSerializer,
)
from timetable.models import AcademicTerm, ScheduledClass
from users.models import Professors


def _block_delete_if_scheduled(count: int, label: str) -> None:
    """Prevent permanently deleting records tied to historical schedules."""
    if count > 0:
        raise ValidationError(
            {
                "detail": (
                    f"Cannot permanently delete {label} because it is referenced by "
                    f"{count} historical scheduled class(es). Mark it Inactive / Not Offered "
                    "instead to preserve past schedules."
                )
            }
        )


def _include_inactive(request):
    """Master Data passes include_inactive=1 to reveal soft-deactivated rows.

    Registrar-only: regular users must never enumerate deactivated records.
    """
    if not (request.user and request.user.is_authenticated and request.user.is_staff):
        return False
    return str(request.query_params.get("include_inactive", "")).lower() in {
        "1",
        "true",
        "yes",
    }


def _should_filter_active(request, action):
    """Filter to active rows on list unless registrar asks for include_inactive.

    On detail actions, allow staff/registrar access to inactive records so edits
    and reactivations do not 404.
    """
    if action == "list":
        return not _include_inactive(request)
    return not (
        request.user and request.user.is_authenticated and request.user.is_staff
    )


@extend_schema_view(
    list=extend_schema(tags=["catalog"]),
    retrieve=extend_schema(tags=["catalog"]),
    create=extend_schema(tags=["catalog"]),
    update=extend_schema(tags=["catalog"]),
    partial_update=extend_schema(tags=["catalog"]),
    destroy=extend_schema(tags=["catalog"]),
)
class SubjectViewSet(viewsets.ModelViewSet):
    queryset = Subject.objects.prefetch_related("prerequisites").all()
    serializer_class = SubjectSerializer
    permission_classes = [IsRegistrarOrReadOnly]

    def get_queryset(self):
        qs = Subject.objects.prefetch_related("prerequisites").all()
        if _should_filter_active(self.request, self.action):
            qs = qs.filter(is_active=True)
        # Subject has no department FK; "department" scopes to subjects that at
        # least one professor of that department is qualified to teach.
        department = self.request.query_params.get("department")
        if department:
            try:
                qs = qs.filter(
                    qualified_professors__professor__department_id=int(department)
                ).distinct()
            except (TypeError, ValueError):
                pass
            else:
                # Unseeded department (no qualifications yet) still needs
                # selectable subjects for its first assignment.
                if not qs.exists():
                    qs = super().get_queryset()
                    if _should_filter_active(self.request, self.action):
                        qs = qs.filter(is_active=True)
        return qs

    def perform_destroy(self, instance):
        _block_delete_if_scheduled(
            ScheduledClass.objects.filter(assignment__subject=instance).count(),
            f"subject '{instance.code}'",
        )
        instance.delete()


@extend_schema_view(
    list=extend_schema(tags=["catalog"]),
    retrieve=extend_schema(tags=["catalog"]),
    create=extend_schema(tags=["catalog"]),
    update=extend_schema(tags=["catalog"]),
    partial_update=extend_schema(tags=["catalog"]),
    destroy=extend_schema(tags=["catalog"]),
)
class SectionViewSet(viewsets.ModelViewSet):
    serializer_class = SectionSerializer
    permission_classes = [IsRegistrarOrReadOnly]

    def get_queryset(self):
        qs = Section.objects.all()
        if _should_filter_active(self.request, self.action):
            qs = qs.filter(is_active=True)
        term = self.request.query_params.get("term")
        if term:
            try:
                qs = qs.filter(term_id=int(term))
            except (TypeError, ValueError):
                pass
        return qs

    def perform_destroy(self, instance):
        _block_delete_if_scheduled(
            ScheduledClass.objects.filter(assignment__section=instance).count(),
            f"section '{instance.name}'",
        )
        instance.delete()


@extend_schema_view(
    list=extend_schema(tags=["catalog"]),
    retrieve=extend_schema(tags=["catalog"]),
    create=extend_schema(tags=["catalog"]),
    update=extend_schema(tags=["catalog"]),
    partial_update=extend_schema(tags=["catalog"]),
    destroy=extend_schema(tags=["catalog"]),
)
class RoomViewSet(viewsets.ModelViewSet):
    queryset = Room.objects.select_related("department").all()
    serializer_class = RoomSerializer
    permission_classes = [IsRegistrarOrReadOnly]

    def get_queryset(self):
        qs = Room.objects.select_related("department").all()
        if _should_filter_active(self.request, self.action):
            qs = qs.filter(is_active=True)
        return qs

    def perform_destroy(self, instance):
        _block_delete_if_scheduled(
            ScheduledClass.objects.filter(room=instance).count(),
            f"room '{instance.name}'",
        )
        instance.delete()


@extend_schema_view(
    list=extend_schema(tags=["catalog"]),
    retrieve=extend_schema(tags=["catalog"]),
    create=extend_schema(tags=["catalog"]),
    update=extend_schema(tags=["catalog"]),
    partial_update=extend_schema(tags=["catalog"]),
    destroy=extend_schema(tags=["catalog"]),
)
class DepartmentViewSet(viewsets.ModelViewSet):
    queryset = Department.objects.select_related("head").all()
    serializer_class = DepartmentSerializer
    permission_classes = [IsRegistrarOrReadOnly]

    def get_queryset(self):
        qs = super().get_queryset()
        if self.request.query_params.get("headed") == "me":
            qs = qs.filter(head=self.request.user)
        return qs

    def get_permissions(self):
        if self.action in {"professor_subjects", "professor_subject_detail"}:
            return [IsAuthenticated()]
        return super().get_permissions()

    def _ensure_department_manager(self, department):
        user = self.request.user
        if not (user.is_staff or department.head_id == user.id):
            raise PermissionDenied(
                "Only the registrar or this department's head can manage "
                "professor-subject assignments."
            )

    @action(detail=True, methods=["get", "post"], url_path="professor-subjects")
    def professor_subjects(self, request, pk=None):
        department = self.get_object()
        if request.method == "POST":
            self._ensure_department_manager(department)
            professor_id = request.data.get("professor_id")
            subject_id = request.data.get("subject_id")
            try:
                professor = Professors.objects.select_related("department").get(
                    pk=professor_id
                )
                subject = Subject.objects.get(pk=subject_id)
            except (Professors.DoesNotExist, Subject.DoesNotExist, TypeError, ValueError):
                raise ValidationError(
                    {
                        "detail": (
                            "Select both a valid professor and an active subject "
                            "before saving."
                        )
                    }
                )
            if professor.department_id != department.id:
                raise ValidationError(
                    {
                        "professor_id": (
                            "This professor belongs to another department. Move "
                            "them to this department first or choose a professor "
                            "from this department."
                        )
                    }
                )
            if (
                "modality" in request.data
                and request.data["modality"]
                not in ProfessorSubject.Modality.values
            ):
                raise ValidationError(
                    {"modality": "Modality must be 'synchronous' or 'asynchronous'."}
                )
            assignment, created = ProfessorSubject.objects.get_or_create(
                professor=professor,
                subject=subject,
                defaults={
                    "is_preferred": bool(request.data.get("is_preferred", False)),
                    "modality": request.data.get(
                        "modality", ProfessorSubject.Modality.SYNCHRONOUS
                    ),
                },
            )
            if not created:
                changed = []
                if "is_preferred" in request.data:
                    assignment.is_preferred = bool(request.data["is_preferred"])
                    changed.append("is_preferred")
                if "modality" in request.data:
                    assignment.modality = request.data["modality"]
                    changed.append("modality")
                if changed:
                    assignment.save(update_fields=changed)
            serializer = ProfessorSubjectSerializer(assignment)
            return Response(
                serializer.data,
                status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
            )

        assignments = (
            ProfessorSubject.objects.filter(professor__department=department)
            .select_related("professor__user", "professor__department", "subject")
            .order_by("professor__user__last_name", "subject__code")
        )
        return Response(ProfessorSubjectSerializer(assignments, many=True).data)

    @action(
        detail=True,
        methods=["patch", "delete"],
        url_path=r"professor-subjects/(?P<assignment_id>[^/.]+)",
    )
    def professor_subject_detail(self, request, pk=None, assignment_id=None):
        department = self.get_object()
        self._ensure_department_manager(department)
        assignment = get_object_or_404(
            ProfessorSubject,
            pk=assignment_id,
            professor__department=department,
        )
        if request.method == "PATCH":
            changed = []
            if "professor_id" in request.data or "professor" in request.data:
                raw_prof = request.data.get("professor_id", request.data.get("professor"))
                try:
                    new_prof = Professors.objects.get(pk=raw_prof, department=department)
                except (Professors.DoesNotExist, TypeError, ValueError):
                    raise ValidationError(
                        {"professor_id": "Select a valid professor from this department."}
                    )
                if new_prof.id != assignment.professor_id:
                    assignment.professor = new_prof
                    changed.append("professor")

            if "subject_id" in request.data or "subject" in request.data:
                raw_subj = request.data.get("subject_id", request.data.get("subject"))
                try:
                    new_subj = Subject.objects.get(pk=raw_subj)
                except (Subject.DoesNotExist, TypeError, ValueError):
                    raise ValidationError({"subject_id": "Select a valid subject."})
                if new_subj.id != assignment.subject_id:
                    assignment.subject = new_subj
                    changed.append("subject")

            if ("professor" in changed or "subject" in changed) and ProfessorSubject.objects.filter(
                professor=assignment.professor,
                subject=assignment.subject,
            ).exclude(pk=assignment.pk).exists():
                raise ValidationError(
                    {"detail": "This professor is already qualified for that subject."}
                )

            if "is_preferred" in request.data:
                assignment.is_preferred = bool(request.data["is_preferred"])
                changed.append("is_preferred")
            if "modality" in request.data:
                modality = request.data["modality"]
                if modality not in ProfessorSubject.Modality.values:
                    raise ValidationError(
                        {
                            "modality": (
                                "Must be 'synchronous' or 'asynchronous'."
                            )
                        }
                    )
                assignment.modality = modality
                changed.append("modality")
            if changed:
                assignment.save(update_fields=changed)
            return Response(ProfessorSubjectSerializer(assignment).data)
        assignment.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    def perform_destroy(self, instance):
        _block_delete_if_scheduled(
            ScheduledClass.objects.filter(assignment__prof__department=instance).count(),
            f"department '{instance.name}'",
        )
        instance.delete()


class SectionSubjectViewSet(viewsets.ModelViewSet):
    serializer_class = SectionSubjectSerializer
    permission_classes = [IsRegistrarOrReadOnly]

    def get_queryset(self):
        qs = SectionSubject.objects.select_related("section", "subject").all()
        if _should_filter_active(self.request, self.action):
            qs = qs.filter(is_active=True)
        section = self.request.query_params.get("section")
        term = self.request.query_params.get("term")
        if section:
            try:
                qs = qs.filter(section_id=int(section))
            except (TypeError, ValueError):
                pass
        if term:
            try:
                term_id = int(term)
            except (TypeError, ValueError):
                term_id = None
            if term_id is not None:
                qs = qs.filter(
                    Q(term_id=term_id) | Q(term__isnull=True)
                )
        return qs


class AcademicTermsView(ListCreateAPIView):
    """List academic terms; registrars can add terms."""

    serializer_class = AcademicTermSerializer
    # The frontend consumes a bare list (dropdowns); keep the pre-existing
    # contract instead of inheriting the project-wide pagination.
    pagination_class = None

    def get_queryset(self):
        return AcademicTerm.objects.all().order_by("-year", "-semester")

    def get_permissions(self):
        if self.request.method in permissions.SAFE_METHODS:
            return [IsAuthenticated()]
        return [IsRegistrar()]


class AcademicTermDetailView(RetrieveUpdateDestroyAPIView):
    """Read, update, or delete a term. The active term cannot be deleted."""

    serializer_class = AcademicTermSerializer
    queryset = AcademicTerm.objects.all()

    def get_permissions(self):
        if self.request.method in permissions.SAFE_METHODS:
            return [IsAuthenticated()]
        return [IsRegistrar()]

    def perform_destroy(self, instance):
        if instance.is_active:
            raise ValidationError(
                {
                    "detail": (
                        "Cannot delete the active academic term. Activate another "
                        "academic term first, then delete this one."
                    )
                }
            )
        instance.delete()


class AcademicTermActivateView(APIView):
    """Atomically make this the only active term."""

    permission_classes = [IsRegistrar]

    def post(self, request, pk):
        term = get_object_or_404(AcademicTerm, pk=pk)
        term.activate()
        return Response(AcademicTermSerializer(term).data)
