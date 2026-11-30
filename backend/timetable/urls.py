from django.urls import path, include
from rest_framework.routers import SimpleRouter

from .analytics.views import (
    AnalyticsOverviewView,
    AnalyticsQualityView,
    AnalyticsRoomsView,
    AnalyticsSectionsView,
    AnalyticsWorkloadView,
)
from .views import (
    AutoAssignView,
    FeasibilityView,
    ScheduleGenerateView,
    ScheduleGenerateFromPublishedView,
    ScheduleMyView,
    ScheduleRunClassesView,
    ScheduleRunClassUpdateView,
    ScheduleRunClassDeleteView,
    ScheduleRunClearView,
    ScheduleRunDetailView,
    ScheduleRunListView,
    ScheduleRunPublishedClassesView,
    AdminDashboardView,
    AdminStatsView,
    ScheduleRunConflictsView,
    ScheduleRunUnplacedOptionsView,
    ScheduleRunUnplacedResolveView,
    StudentScheduleView,
    ScheduleRunPublishView,
    BulkCreateSectionsView,
    BulkCreateAssignmentsView,
    ProfessorProfileView,
    ProfessorMyAssignmentsView,
    ProfessorScheduleView,
    ProfessorScheduleConflictsView,
    ProfessorBusyBlockViewSet,
    PublicTermsView,
    PublicTermScheduleView,
    PublicTermSectionsView,
    PublicSectionScheduleView,
    AuditLogListView,
    GlobalSettingsView,
    GlobalSettingDetailView,
    ConflictResolutionListView,
    ConflictResolutionResolveView,
    ConflictResolutionIgnoreView,
)

router = SimpleRouter()
router.register("professor/busy-blocks", ProfessorBusyBlockViewSet, basename="professor-busy-blocks")

urlpatterns = [
    path("schedules/auto-assign", AutoAssignView.as_view(), name="schedule-auto-assign"),
    path("schedules/auto-assign/", AutoAssignView.as_view(), name="schedule-auto-assign-slash"),
    path("schedules/feasibility", FeasibilityView.as_view(), name="schedule-feasibility"),
    path("schedules/feasibility/", FeasibilityView.as_view(), name="schedule-feasibility-slash"),
    path("schedules/generate", ScheduleGenerateView.as_view(), name="schedule-generate"),
    path("schedules/generate-from-published", ScheduleGenerateFromPublishedView.as_view(), name="schedule-generate-from-published"),
    path("schedules/runs", ScheduleRunListView.as_view(), name="schedule-run-list"),
    path("schedules/runs/<int:pk>", ScheduleRunDetailView.as_view(), name="schedule-run-detail"),
    path(
        "schedules/runs/<int:pk>/classes/",
        ScheduleRunClassesView.as_view(),
        name="schedule-run-classes",
    ),
    # Accept the slash-less form as well (legacy clients and tests).
    path(
        "schedules/runs/<int:pk>/classes",
        ScheduleRunClassesView.as_view(),
        name="schedule-run-classes-no-slash",
    ),
    path(
        "schedules/runs/<int:run_pk>/classes/<int:class_pk>/update/",
        ScheduleRunClassUpdateView.as_view(),
        name="schedule-run-class-update",
    ),
    path(
        "schedules/runs/<int:run_pk>/classes/<int:class_pk>/delete/",
        ScheduleRunClassDeleteView.as_view(),
        name="schedule-run-class-delete",
    ),
    path(
        "schedules/runs/<int:pk>/classes/clear/",
        ScheduleRunClearView.as_view(),
        name="schedule-run-clear",
    ),
    path(
        "schedules/runs/<int:pk>/classes/published",
        ScheduleRunPublishedClassesView.as_view(),
        name="schedule-run-classes-published",
    ),
    path("schedules/my", ScheduleMyView.as_view(), name="schedule-my"),
    # Admin Panel APIs
    path("admin/dashboard/", AdminDashboardView.as_view(), name="admin-dashboard"),
    path("admin/stats/", AdminStatsView.as_view(), name="admin-stats"),
    path("admin/analytics/overview/", AnalyticsOverviewView.as_view(), name="analytics-overview"),
    path("admin/analytics/quality/", AnalyticsQualityView.as_view(), name="analytics-quality"),
    path("admin/analytics/workload/", AnalyticsWorkloadView.as_view(), name="analytics-workload"),
    path("admin/analytics/rooms/", AnalyticsRoomsView.as_view(), name="analytics-rooms"),
    path("admin/analytics/sections/", AnalyticsSectionsView.as_view(), name="analytics-sections"),
    path("admin/schedules/runs/<int:pk>/conflicts/", ScheduleRunConflictsView.as_view(), name="schedule-run-conflicts"),
    path(
        "admin/schedules/runs/<int:pk>/unplaced/<int:meeting_id>/options/",
        ScheduleRunUnplacedOptionsView.as_view(),
        name="schedule-run-unplaced-options",
    ),
    path(
        "admin/schedules/runs/<int:pk>/unplaced/<int:meeting_id>/resolve/",
        ScheduleRunUnplacedResolveView.as_view(),
        name="schedule-run-unplaced-resolve",
    ),
    path("admin/schedules/runs/<int:pk>/publish/", ScheduleRunPublishView.as_view(), name="schedule-run-publish"),
    path("admin/sections/bulk/", BulkCreateSectionsView.as_view(), name="bulk-create-sections"),
    path("admin/assignments/bulk/", BulkCreateAssignmentsView.as_view(), name="bulk-create-assignments"),
    # Professor Panel APIs
    path("professor/me/", ProfessorProfileView.as_view(), name="professor-profile"),
    path("professor/me/assignments/", ProfessorMyAssignmentsView.as_view(), name="professor-my-assignments"),
    path("professor/me/schedule/", ProfessorScheduleView.as_view(), name="professor-schedule"),
    path("professor/me/schedule/conflicts/", ProfessorScheduleConflictsView.as_view(), name="professor-schedule-conflicts"),
    # Public Schedule APIs
    path("public/schedules/", PublicTermsView.as_view(), name="public-terms"),
    path("public/schedules/<str:term_code>/", PublicTermScheduleView.as_view(), name="public-term-schedule"),
    path("public/schedules/<str:term_code>/sections/", PublicTermSectionsView.as_view(), name="public-term-sections"),
    path("public/schedules/<str:term_code>/sections/<int:section_id>/", PublicSectionScheduleView.as_view(), name="public-section-schedule"),
    # Advanced Features
    path("audit/", AuditLogListView.as_view(), name="audit-log"),
    path("students/schedule/", StudentScheduleView.as_view(), name="student-schedule"),
    path("settings/", GlobalSettingsView.as_view(), name="global-settings"),
    path("settings/<str:key>/", GlobalSettingDetailView.as_view(), name="global-setting-detail"),
    path("admin/schedules/runs/<int:run_id>/conflict-resolutions/", ConflictResolutionListView.as_view(), name="conflict-resolutions"),
    path("admin/conflict-resolutions/<int:pk>/resolve/", ConflictResolutionResolveView.as_view(), name="conflict-resolution-resolve"),
    path("admin/conflict-resolutions/<int:pk>/ignore/", ConflictResolutionIgnoreView.as_view(), name="conflict-resolution-ignore"),
] + router.urls
