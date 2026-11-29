from django.urls import path

from .views import (
    AcademicTermActivateView,
    AcademicTermDetailView,
    AcademicTermsView,
)

urlpatterns = [
    path("academics/terms/", AcademicTermsView.as_view(), name="academic-terms"),
    path(
        "academics/terms/<int:pk>/",
        AcademicTermDetailView.as_view(),
        name="academic-term-detail",
    ),
    path(
        "academics/terms/<int:pk>/activate/",
        AcademicTermActivateView.as_view(),
        name="academic-term-activate",
    ),
]
