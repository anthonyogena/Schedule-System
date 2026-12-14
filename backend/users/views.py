from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.mail import send_mail
from django.db.models import Q, Sum
from django.shortcuts import get_object_or_404
from django.urls import reverse

from drf_spectacular.utils import OpenApiParameter, OpenApiResponse, OpenApiTypes, extend_schema, extend_schema_view, inline_serializer
from rest_framework import serializers, status, viewsets
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView, TokenVerifyView

from core.permissions import IsProfessor as IsProfessorRole, IsRegistrarOrReadOnly

from .models import (
    PasswordResetToken,
    Professors,
    ProfessorPreference,
    PreferenceSubmission,
    SubmissionItem,
)
from .serializers import (
    ChangePasswordSerializer,
    LoginSerializer,
    PasswordResetConfirmSerializer,
    PasswordResetRequestSerializer,
    ProfessorsSerializer,
    ProfessorPreferenceSerializer,
    ProfessorPreferenceListSerializer,
    PreferenceSubmissionSerializer,
)
from .permissions import IsProfessor, IsDepartmentHead, IsRegistrar
from .throttles import LoginRateThrottle

User = get_user_model()


class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ["id", "username", "email", "first_name", "last_name"]


class UserListView(APIView):
    """Read-only list of users for use in professor creation dropdowns."""
    permission_classes = [IsRegistrarOrReadOnly]

    def get(self, request):
        users = User.objects.all().order_by("username")
        return Response(UserSerializer(users, many=True).data)


class JWTLoginView(TokenObtainPairView):
    """Obtain JWT access + refresh tokens using email login."""

    serializer_class = LoginSerializer
    throttle_classes = [LoginRateThrottle]


class JWTLogoutView(APIView):
    """Blacklist refresh token (logout)."""

    permission_classes = [IsAuthenticated]

    @extend_schema(
        tags=["auth"],
        summary="Logout - blacklist refresh token",
        request=inline_serializer(
            name="LogoutRequest",
            fields={"refresh": serializers.CharField()},
        ),
        responses={205: OpenApiResponse(description="Token blacklisted"), 400: OpenApiResponse(description="Invalid token")},
    )
    def post(self, request):
        try:
            refresh_token = request.data["refresh"]
            token = RefreshToken(refresh_token)
            token.blacklist()
            return Response(status=status.HTTP_205_RESET_CONTENT)
        except Exception:
            return Response(
                {"detail": "Invalid or expired refresh token"},
                status=status.HTTP_400_BAD_REQUEST,
            )


class PasswordResetRequestView(APIView):
    """Send a one-time password reset link to the user's email."""

    permission_classes = [AllowAny]
    throttle_classes = [LoginRateThrottle]

    @extend_schema(
        tags=["auth"],
        summary="Request password reset link",
        request=PasswordResetRequestSerializer,
        responses={
            200: OpenApiResponse(description="Reset link sent (check console in dev)."),
            400: OpenApiResponse(description="Validation error"),
        },
    )
    def post(self, request):
        serializer = PasswordResetRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"]

        User = get_user_model()
        user = User.objects.get(email=email)

        # Create a one-time reset token.
        reset_token = PasswordResetToken.create_for_user(user)

        # Build the reset link pointing at the frontend reset page.
        reset_url = f"{settings.FRONTEND_URL}/reset-password?token={reset_token.token}"

        send_mail(
            subject="Reset your Scheduler password",
            message=(
                f"Hello {user.username},\n\n"
                f"Click the link below to reset your password:\n{reset_url}\n\n"
                f"This link expires in 1 hour.\n"
                f"If you didn't request this, you can ignore this email.\n"
            ),
            from_email=settings.DEFAULT_FROM_EMAIL,
            recipient_list=[email],
            fail_silently=False,
        )

        return Response(
            {"detail": "If an account exists for that email, a reset link has been sent."},
            status=status.HTTP_200_OK,
        )


class PasswordResetConfirmView(APIView):
    """Confirm a password reset using a one-time token."""

    permission_classes = [AllowAny]

    @extend_schema(
        tags=["auth"],
        summary="Confirm password reset",
        request=PasswordResetConfirmSerializer,
        responses={
            200: OpenApiResponse(description="Password reset successfully."),
            400: OpenApiResponse(description="Invalid or expired token"),
        },
    )
    def post(self, request, token=None):
        data = dict(request.data)
        data["token"] = token
        serializer = PasswordResetConfirmSerializer(data=data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(
            {"detail": "Password reset successfully. You can now sign in."},
            status=status.HTTP_200_OK,
        )


class ChangePasswordView(APIView):
    """Change the password of the signed-in user."""

    permission_classes = [IsAuthenticated]

    @extend_schema(
        tags=["auth"],
        summary="Change password",
        request=ChangePasswordSerializer,
        responses={
            200: OpenApiResponse(description="Password updated successfully."),
            400: OpenApiResponse(description="Validation error"),
        },
    )
    def post(self, request):
        serializer = ChangePasswordSerializer(
            data=request.data, context={"request": request}
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(
            {"detail": "Password updated successfully."},
            status=status.HTTP_200_OK,
        )


class ProfessorSetupLinkView(APIView):
    """Generate a 24-hour password setup link for an existing professor."""

    permission_classes = [IsRegistrar]

    @extend_schema(
        tags=["users"],
        summary="Create a professor account setup link",
        request=None,
        responses={
            200: OpenApiResponse(description="Setup link generated."),
            400: OpenApiResponse(description="Professor account is inactive"),
            404: OpenApiResponse(description="Professor not found"),
        },
    )
    def post(self, request, pk):
        professor = get_object_or_404(Professors, pk=pk)
        if not professor.user.is_active:
            return Response(
                {"detail": "Cannot create a setup link for an inactive account."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        token_obj = PasswordResetToken.create_for_user(
            professor.user, timeout_seconds=86400
        )
        setup_url = (
            f"{settings.FRONTEND_URL.rstrip('/')}/reset-password"
            f"?token={token_obj.token}"
        )
        return Response(
            {"setup_url": setup_url, "expires_at": token_obj.expires_at},
            status=status.HTTP_200_OK,
        )


class JWTMeView(APIView):
    """Current user profile + role."""

    permission_classes = [IsAuthenticated]

    @extend_schema(
        tags=["auth"],
        summary="Get current user profile",
        responses={
            200: inline_serializer(
                name="CurrentUser",
                fields={
                    "id": serializers.IntegerField(),
                    "username": serializers.CharField(),
                    "email": serializers.EmailField(),
                    "first_name": serializers.CharField(),
                    "last_name": serializers.CharField(),
                    "is_staff": serializers.BooleanField(),
                    "role": serializers.CharField(),
                    "professor": inline_serializer(
                        name="ProfessorProfile",
                        fields={
                            "id": serializers.IntegerField(),
                            "department": serializers.CharField(),
                            "max_daily_hours": serializers.IntegerField(),
                            "max_consecutive": serializers.IntegerField(),
                        },
                        required=False,
                    ),
                    "department": inline_serializer(
                        name="HeadedDepartment",
                        fields={
                            "id": serializers.IntegerField(),
                            "name": serializers.CharField(),
                        },
                        required=False,
                    ),
                },
            )
        },
    )
    def get(self, request):
        from .services import user_role_and_department

        user = request.user
        role, dept_data = user_role_and_department(user)

        prof_data = None
        if hasattr(user, "prof"):
            prof = user.prof
            prof_data = {
                "id": prof.id,
                "department": prof.department.name if prof.department else "",
                "max_daily_hours": prof.max_daily_hours,
                "max_consecutive": prof.max_consecutive,
            }

        return Response(
            {
                "id": user.id,
                "username": user.username,
                "email": user.email,
                "first_name": user.first_name,
                "last_name": user.last_name,
                "is_staff": user.is_staff,
                "role": role,
                "professor": prof_data,
                "department": dept_data,
            }
        )


@extend_schema_view(
    list=extend_schema(tags=["users"]),
    retrieve=extend_schema(tags=["users"]),
    create=extend_schema(tags=["users"]),
    update=extend_schema(tags=["users"]),
    partial_update=extend_schema(tags=["users"]),
    destroy=extend_schema(tags=["users"]),
)
class ProfessorsViewSet(viewsets.ModelViewSet):
    serializer_class = ProfessorsSerializer
    permission_classes = [IsRegistrarOrReadOnly]

    def _parse_int_param(self, key):
        raw = self.request.query_params.get(key)
        if not raw:
            return None
        try:
            return int(raw)
        except (TypeError, ValueError):
            return None

    def get_queryset(self):
        qs = Professors.objects.select_related("user", "department").all()
        department_id = self._parse_int_param("department")
        term_id = self._parse_int_param("term")
        subject_id = self._parse_int_param("subject")

        if subject_id is not None and self.action == "list":
            from timetable.services.auto_assign import _subject_departments

            servicing_dept_ids = _subject_departments(subject_id)
            is_cross_dept = bool(servicing_dept_ids) and (
                department_id is None or department_id not in servicing_dept_ids
            )
            candidate_q = Q(qualified_subjects__subject_id=subject_id) | Q(
                preferences__subject_id=subject_id,
                preferences__status__in=["submitted", "published"],
            )
            if department_id is not None:
                candidate_q |= Q(department_id=department_id)
            if is_cross_dept:
                candidate_q |= Q(department_id__in=servicing_dept_ids)
            return qs.filter(user__is_active=True).filter(candidate_q).distinct()

        if department_id is not None:
            # Department-scoped lists (e.g. department head assignment UI)
            # must see every professor of the department, including ones
            # without assignments in the active term, so the default
            # active-term filter below is skipped when this param is used.
            qs = qs.filter(department_id=department_id)
        include_all = str(self.request.query_params.get("all", "")).lower() in {
            "1",
            "true",
            "yes",
        }
        include_all = include_all and self.request.user.is_staff
        if term_id is not None:
            qs = qs.filter(assignments__term_id=term_id).distinct()
        elif not department_id and not include_all and self.action == "list":
            # Default active-term scoping is a list-only convenience; applying
            # it to detail routes would 404 PATCH/DELETE for professors with no
            # assignments in the active term.
            from timetable.models import AcademicTerm

            active_term = AcademicTerm.objects.filter(is_active=True).first()
            if active_term is not None:
                qs = qs.filter(assignments__term=active_term).distinct()
        return qs

    def get_serializer_context(self):
        context = super().get_serializer_context()
        if self.action != "list":
            return context
        subject_id = self._parse_int_param("subject")
        if subject_id is None:
            return context

        from catalog.models import ProfessorSubject
        from timetable.models import AcademicTerm, MeetingSlot
        from timetable.services.auto_assign import _subject_departments

        department_id = self._parse_int_param("department")
        term_id = self._parse_int_param("term")
        if term_id is None:
            active_term = AcademicTerm.objects.filter(is_active=True).first()
            term_id = active_term.id if active_term is not None else None

        servicing_dept_ids = _subject_departments(subject_id)
        qualified_prof_ids = set(
            ProfessorSubject.objects.filter(subject_id=subject_id).values_list(
                "professor_id", flat=True
            )
        )
        preferred_prof_ids = set(
            ProfessorSubject.objects.filter(
                subject_id=subject_id, is_preferred=True
            ).values_list("professor_id", flat=True)
        )
        pref_qs = ProfessorPreference.objects.filter(
            subject_id=subject_id,
            status__in=["submitted", "published"],
        )
        if term_id is not None:
            pref_qs = pref_qs.filter(term_id=term_id)
        preferred_prof_ids |= set(pref_qs.values_list("professor_id", flat=True))

        term_load_hours_map = {}
        if term_id is not None:
            load_rows = (
                MeetingSlot.objects.filter(assignment__term_id=term_id)
                .values("assignment__prof_id")
                .annotate(hours=Sum("duration_slots"))
            )
            term_load_hours_map = {
                row["assignment__prof_id"]: row["hours"] or 0 for row in load_rows
            }

        context.update(
            {
                "candidate_subject_id": subject_id,
                "candidate_department_id": department_id,
                "qualified_prof_ids": qualified_prof_ids,
                "preferred_prof_ids": preferred_prof_ids,
                "servicing_dept_ids": servicing_dept_ids,
                "term_load_hours_map": term_load_hours_map,
            }
        )
        return context

    def perform_destroy(self, instance):
        from timetable.models import ScheduledClass

        scheduled_count = ScheduledClass.objects.filter(assignment__prof=instance).count()
        if scheduled_count > 0:
            raise serializers.ValidationError(
                {
                    "detail": (
                        f"Cannot permanently delete Prof. {instance} because they are "
                        f"referenced by {scheduled_count} historical scheduled class(es). "
                        "Mark them Inactive instead to preserve past schedules."
                    )
                }
            )
        instance.delete()


@extend_schema_view(
    list=extend_schema(tags=["professor-preferences"], summary="List my preferences"),
    create=extend_schema(tags=["professor-preferences"], summary="Create preference"),
    retrieve=extend_schema(tags=["professor-preferences"], summary="Get preference"),
    update=extend_schema(tags=["professor-preferences"], summary="Update preference"),
    partial_update=extend_schema(tags=["professor-preferences"], summary="Partial update preference"),
    destroy=extend_schema(tags=["professor-preferences"], summary="Delete preference"),
)
class ProfessorPreferenceViewSet(viewsets.ModelViewSet):
    """Professor's course preferences for active term."""

    serializer_class = ProfessorPreferenceSerializer
    permission_classes = [IsProfessorRole]

    def get_queryset(self):
        from timetable.models import AcademicTerm
        user = self.request.user
        if not hasattr(user, "prof"):
            return ProfessorPreference.objects.none()

        active_term = AcademicTerm.objects.filter(is_active=True).first()
        if not active_term:
            return ProfessorPreference.objects.none()

        return ProfessorPreference.objects.filter(
            professor=user.prof,
            term=active_term,
        ).select_related("professor__user", "subject", "section", "term", "professor__department")

    def get_serializer_class(self):
        if self.action == "list":
            return ProfessorPreferenceListSerializer
        return ProfessorPreferenceSerializer

    def _ensure_editable(self, preference):
        if preference.status not in ("draft", "rejected"):
            raise serializers.ValidationError(
                "Submitted or published preferences cannot be modified."
            )

    def perform_update(self, serializer):
        self._ensure_editable(serializer.instance)
        serializer.save()

    def perform_destroy(self, instance):
        if instance.status == "published":
            raise serializers.ValidationError(
                "Published preferences cannot be deleted."
            )
        instance.delete()

    def perform_create(self, serializer):
        from django.db import IntegrityError, transaction

        from timetable.models import AcademicTerm

        active_term = AcademicTerm.objects.filter(is_active=True).first()
        if not active_term:
            raise serializers.ValidationError("No active term found.")
        try:
            with transaction.atomic():
                serializer.save(
                    professor=self.request.user.prof, term=active_term
                )
        except IntegrityError:
            raise serializers.ValidationError(
                "A preference for this subject and section already exists "
                "for the active term."
            )


@extend_schema_view(
    list=extend_schema(tags=["professor-preferences"], summary="Submit preference for review"),
)
class ProfessorPreferenceSubmitView(APIView):
    """Submit a preference for department head review."""

    permission_classes = [IsProfessorRole]

    @extend_schema(
        tags=["professor-preferences"],
        summary="Submit preference for review",
        request=inline_serializer(
            name="SubmitPreferenceRequest",
            fields={},
        ),
        responses={
            200: ProfessorPreferenceSerializer,
            400: OpenApiResponse(description="Invalid state"),
        },
    )
    def post(self, request, pk=None):
        try:
            pref = ProfessorPreference.objects.get(pk=pk, professor=request.user.prof)
        except ProfessorPreference.DoesNotExist:
            return Response(
                {"detail": "Preference not found."},
                status=status.HTTP_404_NOT_FOUND,
            )

        if pref.status not in ("draft", "rejected"):
            return Response(
                {"detail": f"Cannot submit preference with status '{pref.status}'."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        from django.utils import timezone
        pref.status = "submitted"
        pref.submitted_at = timezone.now()
        # Clear stale rejection state from a previous review round.
        pref.reviewed_by = None
        pref.review_notes = ""
        pref.save(
            update_fields=[
                "status",
                "submitted_at",
                "reviewed_by",
                "review_notes",
                "updated_at",
            ]
        )

        # Surface the preference on the department head's review queue.
        # Idempotent upsert: resubmissions reuse the same submission/item
        # instead of creating duplicates.
        if pref.professor.department_id:
            submission, _ = PreferenceSubmission.objects.get_or_create(
                department=pref.professor.department,
                term=pref.term,
                defaults={"submitted_by": request.user},
            )
            SubmissionItem.objects.update_or_create(
                submission=submission,
                preference=pref,
                defaults={"action": "publish", "notes": ""},
            )

        serializer = ProfessorPreferenceSerializer(pref, context={"request": request})
        return Response(serializer.data)


@extend_schema_view(
    list=extend_schema(tags=["professor-availability"], summary="List my availability windows"),
    create=extend_schema(tags=["professor-availability"], summary="Create availability window"),
    retrieve=extend_schema(tags=["professor-availability"], summary="Get availability window"),
    update=extend_schema(tags=["professor-availability"], summary="Update availability window"),
    partial_update=extend_schema(tags=["professor-availability"], summary="Partial update availability window"),
    destroy=extend_schema(tags=["professor-availability"], summary="Delete availability window"),
)
class ProfessorAvailabilityViewSet(viewsets.ModelViewSet):
    """Professor's availability windows (1-hour blocks)."""

    permission_classes = [IsProfessorRole]

    def get_queryset(self):
        from timetable.models import AvailabilityWindow

        user = self.request.user
        if not hasattr(user, "prof"):
            return AvailabilityWindow.objects.none()

        return AvailabilityWindow.objects.filter(prof=user.prof)

    def get_serializer_class(self):
        from timetable.serializers import AvailabilityWindowSerializer
        return AvailabilityWindowSerializer

    def perform_create(self, serializer):
        serializer.save(prof=self.request.user.prof)


@extend_schema_view(
    list=extend_schema(tags=["department-head"], summary="List pending submissions for my department"),
)
class DepartmentHeadSubmissionViewSet(viewsets.ReadOnlyModelViewSet):
    """Department head views pending professor submissions."""

    serializer_class = PreferenceSubmissionSerializer
    permission_classes = [IsDepartmentHead]

    def get_queryset(self):
        from catalog.models import Department
        user = self.request.user
        dept = Department.objects.filter(head=user).first()
        if not dept:
            return PreferenceSubmission.objects.none()

        from timetable.models import AcademicTerm
        active_term = AcademicTerm.objects.filter(is_active=True).first()
        if not active_term:
            return PreferenceSubmission.objects.none()

        return PreferenceSubmission.objects.filter(
            department=dept,
            term=active_term,
        ).prefetch_related(
            "items__preference__professor__user",
            "items__preference__subject",
            "items__preference__section",
            "submitted_by",
        ).order_by("-submitted_at")


@extend_schema_view(
    create=extend_schema(tags=["department-head"], summary="Publish individual preference"),
)
class DepartmentHeadPublishView(APIView):
    """Publish or reject individual professor preference."""

    permission_classes = [IsDepartmentHead]

    @extend_schema(
        tags=["department-head"],
        summary="Publish preference",
        request=inline_serializer(
            name="PublishPreferenceRequest",
            fields={
                "action": serializers.ChoiceField(choices=["publish", "reject"]),
                "notes": serializers.CharField(required=False, allow_blank=True),
            },
        ),
        responses={
            200: ProfessorPreferenceSerializer,
            400: OpenApiResponse(description="Invalid state"),
            404: OpenApiResponse(description="Not found"),
        },
    )
    def post(self, request, pk=None):
        from catalog.models import Department
        user = request.user
        dept = Department.objects.filter(head=user).first()
        if not dept:
            return Response(
                {"detail": "You are not a department head."},
                status=status.HTTP_403_FORBIDDEN,
            )

        try:
            pref = ProfessorPreference.objects.select_related(
                "professor__department", "professor__user"
            ).get(
                pk=pk,
                professor__department=dept,
            )
        except ProfessorPreference.DoesNotExist:
            return Response(
                {"detail": "Preference not found in your department."},
                status=status.HTTP_404_NOT_FOUND,
            )

        if pref.status not in ["draft", "submitted"]:
            return Response(
                {"detail": f"Cannot process preference with status '{pref.status}'."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        action = request.data.get("action", "publish")
        notes = request.data.get("notes", "")
        if pref.professor.user_id == request.user.id:
            # Self-review is allowed so a teaching head's preference is never
            # stranded, but the audit trail must say so (once).
            if not notes.startswith("Self-approved: "):
                notes = f"Self-approved: {notes}" if notes else "Self-approved: "

        from django.utils import timezone
        if action == "publish":
            pref.status = "published"
            pref.published_at = timezone.now()
        else:
            pref.status = "rejected"
        pref.reviewed_by = user
        pref.review_notes = notes
        pref.save(update_fields=["status", "published_at", "reviewed_by", "review_notes", "updated_at"])
        pref.submission_items.update(
            action="publish" if action == "publish" else "reject",
            notes=notes,
        )

        serializer = ProfessorPreferenceSerializer(pref, context={"request": request})
        return Response(serializer.data)


@extend_schema_view(
    create=extend_schema(tags=["department-head"], summary="Batch publish/reject preferences"),
)
class DepartmentHeadBatchPublishView(APIView):
    """Batch publish or reject multiple preferences."""

    permission_classes = [IsDepartmentHead]

    @extend_schema(
        tags=["department-head"],
        summary="Batch publish preferences",
        request=inline_serializer(
            name="BatchPublishRequest",
            fields={
                "preference_ids": serializers.ListField(child=serializers.IntegerField()),
                "action": serializers.ChoiceField(choices=["publish", "reject"]),
                "notes": serializers.CharField(required=False, allow_blank=True),
            },
        ),
        responses={
            200: inline_serializer(
                name="BatchPublishResponse",
                fields={
                    "updated": serializers.IntegerField(),
                    "preferences": ProfessorPreferenceSerializer(many=True),
                },
            ),
        },
    )
    def post(self, request):
        from catalog.models import Department
        user = request.user
        dept = Department.objects.filter(head=user).first()
        if not dept:
            return Response(
                {"detail": "You are not a department head."},
                status=status.HTTP_403_FORBIDDEN,
            )

        preference_ids = request.data.get("preference_ids", [])
        action = request.data.get("action", "publish")
        notes = request.data.get("notes", "")

        if not preference_ids:
            return Response(
                {"detail": "No preferences selected."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        prefs = ProfessorPreference.objects.filter(
            id__in=preference_ids,
            professor__department=dept,
        ).select_related("professor__department", "professor__user")

        updated = 0
        from django.utils import timezone
        for pref in prefs:
            if pref.status in ["draft", "submitted"]:
                pref_notes = notes
                if pref.professor.user_id == request.user.id:
                    if not notes.startswith("Self-approved: "):
                        pref_notes = (
                            f"Self-approved: {notes}"
                            if notes
                            else "Self-approved: "
                        )
                if action == "publish":
                    pref.status = "published"
                    pref.published_at = timezone.now()
                else:
                    pref.status = "rejected"
                pref.reviewed_by = user
                pref.review_notes = pref_notes
                pref.save(update_fields=["status", "published_at", "reviewed_by", "review_notes", "updated_at"])
                pref.submission_items.update(
                    action="publish" if action == "publish" else "reject",
                    notes=pref_notes,
                )
                updated += 1

        serializer = ProfessorPreferenceSerializer(prefs, many=True, context={"request": request})
        return Response({"updated": updated, "preferences": serializer.data})


@extend_schema_view(
    list=extend_schema(tags=["registrar"], summary="List all published preferences"),
)
class RegistrarPublishedPreferencesView(APIView):
    """Registrar views all published preferences for active term."""

    permission_classes = [IsRegistrar]

    @extend_schema(
        tags=["registrar"],
        summary="List published preferences",
        parameters=[
            OpenApiParameter(name="term", type=OpenApiTypes.INT, location=OpenApiParameter.QUERY, description="Term ID (defaults to active)"),
        ],
        responses={200: ProfessorPreferenceListSerializer(many=True)},
    )
    def get(self, request):
        from timetable.models import AcademicTerm
        term_id = request.query_params.get("term")
        if term_id:
            try:
                term = AcademicTerm.objects.get(pk=int(term_id))
            except (AcademicTerm.DoesNotExist, ValueError):
                return Response({"detail": "Invalid term."}, status=status.HTTP_400_BAD_REQUEST)
        else:
            term = AcademicTerm.objects.filter(is_active=True).first()
            if not term:
                return Response({"detail": "No active term."}, status=status.HTTP_404_NOT_FOUND)

        prefs = ProfessorPreference.objects.filter(
            term=term,
            status="published",
        ).select_related(
            "professor__user",
            "professor__department",
            "subject",
            "section",
            "term",
        ).order_by("professor__user__last_name", "subject__code")

        serializer = ProfessorPreferenceListSerializer(prefs, many=True, context={"request": request})
        return Response(serializer.data)
