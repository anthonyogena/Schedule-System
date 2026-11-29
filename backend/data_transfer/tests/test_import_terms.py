"""Term-scoped import preview/commit and auto-assign integration tests."""

from datetime import date
from io import BytesIO

from django.contrib.auth import get_user_model
from openpyxl import Workbook
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from catalog.models import Department, Subject
from timetable.models import AcademicTerm
from users.models import ProfessorPreference, Professors

User = get_user_model()


def make_term(year, semester, is_active=False):
    return AcademicTerm.objects.create(
        year=year,
        semester=semester,
        start_date=date(year, 8, 1),
        end_date=date(year, 12, 20),
        is_active=is_active,
    )


def make_workbook(preference_row):
    wb = Workbook()
    sheets = {
        "Departments": ["id", "name"],
        "Rooms": ["id", "name", "capacity"],
        "Subjects": ["id", "code", "title", "units"],
        "Sections": ["id", "name", "headcount", "program"],
        "Professors": [
            "id",
            "email",
            "first_name",
            "last_name",
            "department_name",
            "max_hours",
            "max_consecutive",
        ],
        "ProfessorPreferences": [
            "professor_email",
            "subject_code",
            "priority",
            "days",
            "start_time",
            "end_time",
            "mode",
        ],
    }
    first = True
    for name, headers in sheets.items():
        if first:
            ws = wb.active
            ws.title = name
            first = False
        else:
            ws = wb.create_sheet(name)
        ws.append(headers)
        if name == "ProfessorPreferences":
            ws.append(preference_row)
    buffer = BytesIO()
    wb.save(buffer)
    buffer.seek(0)
    buffer.name = "import.xlsx"
    return buffer


class TermScopedImportTests(APITestCase):
    def setUp(self):
        self.registrar = User.objects.create_user(
            username="reg_import_terms",
            password="pass12345",
            is_staff=True,
        )
        self.token = Token.objects.create(user=self.registrar)
        self.active_term = make_term(2026, 1, is_active=True)
        self.selected_term = make_term(2026, 2, is_active=False)

        department = Department.objects.create(name="CS")
        self.professor_user = User.objects.create_user(
            username="prof_import_terms",
            email="prof.import@example.com",
            password="pass12345",
        )
        self.professor = Professors.objects.create(
            user=self.professor_user, department=department
        )
        self.subject = Subject.objects.create(
            code="COSC 50", title="Algorithms", units=3
        )

        self.client.credentials(HTTP_AUTHORIZATION=f"Token {self.token.key}")

    def _preview(self, academic_term_id=None):
        data = {"file": make_workbook([self.professor_user.email, "COSC 50"])}
        if academic_term_id is not None:
            data["academic_term_id"] = academic_term_id
        return self.client.post(
            "/api/imports/preview/", data, format="multipart"
        )

    def test_preview_uses_selected_term_and_commit_scopes_preferences(self):
        response = self._preview(self.selected_term.id)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            response.data["academic_term_id"], self.selected_term.id
        )
        preview_token = response.data["preview_token"]

        response = self.client.post(
            "/api/imports/commit/",
            {
                "preview_token": preview_token,
                "academic_term_id": self.selected_term.id,
                "auto_assign": True,
            },
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            response.data["term_name"], str(self.selected_term)
        )
        self.assertIsNotNone(response.data["auto_assign_summary"])
        self.assertEqual(
            response.data["auto_assign_summary"]["requirements"], 0
        )
        self.assertIn(
            "created", response.data["auto_assign_summary"]
        )

        preference = ProfessorPreference.objects.get(
            professor=self.professor, subject=self.subject
        )
        self.assertEqual(preference.term, self.selected_term)

    def test_commit_without_id_uses_previewed_term(self):
        preview = self._preview(self.selected_term.id)
        self.assertEqual(preview.status_code, 200, preview.data)

        response = self.client.post(
            "/api/imports/commit/",
            {"preview_token": preview.data["preview_token"]},
            format="json",
        )

        self.assertEqual(response.status_code, 200, response.data)
        preference = ProfessorPreference.objects.get(
            professor=self.professor, subject=self.subject
        )
        self.assertEqual(preference.term, self.selected_term)

    def test_preview_defaults_to_active_term(self):
        response = self._preview()
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            response.data["academic_term_id"], self.active_term.id
        )

    def test_unknown_academic_term_is_rejected_before_parsing(self):
        response = self._preview(999999)
        self.assertEqual(response.status_code, 400)
        self.assertIn("not found", response.data["detail"])

    def test_commit_rejects_unknown_academic_term(self):
        preview = self._preview(self.selected_term.id)
        response = self.client.post(
            "/api/imports/commit/",
            {
                "preview_token": preview.data["preview_token"],
                "academic_term_id": 999999,
            },
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("not found", response.data["detail"])
        self.assertFalse(ProfessorPreference.objects.exists())
