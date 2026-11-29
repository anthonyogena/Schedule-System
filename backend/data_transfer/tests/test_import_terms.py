"""Term-scoped import preview/commit and auto-assign integration tests."""

from datetime import date
from io import BytesIO

from django.contrib.auth import get_user_model
from openpyxl import Workbook
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from catalog.models import Department, Section, SectionSubject, Subject
from timetable.models import AcademicTerm, Assignment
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


def make_full_workbook(sheets):
    """Build a workbook from complete header+data rows per sheet."""
    wb = Workbook()
    first = True
    for name, rows in sheets.items():
        if first:
            ws = wb.active
            ws.title = name
            first = False
        else:
            ws = wb.create_sheet(name)
        for row in rows:
            ws.append(row)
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


class CurriculumEndToEndTests(APITestCase):
    def setUp(self):
        self.registrar = User.objects.create_user(
            username="reg_curriculum",
            password="pass12345",
            is_staff=True,
        )
        self.token = Token.objects.create(user=self.registrar)
        self.term_first = make_term(2026, 1, is_active=True)
        self.term_second = make_term(2026, 2, is_active=False)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {self.token.key}")

    def _workbook(self, subject_code, catalog=True):
        subjects = [["id", "code", "title", "units", "semester"]]
        sections = [["id", "name", "headcount", "program", "year_level"]]
        departments = [["id", "name"]]
        professors = [
            [
                "id",
                "email",
                "first_name",
                "last_name",
                "department_name",
                "max_hours",
                "max_consecutive",
            ]
        ]
        if catalog:
            subjects.append(["", subject_code, "Subject", 3, ""])
            sections.append(["", "BSCS 1-A", 40, "BSCS", 1])
            departments.append(["", "Department of Computer Studies"])
            professors.append(
                [
                    "",
                    "prof.curriculum@example.com",
                    "Ada",
                    "Lovelace",
                    "Department of Computer Studies",
                    8,
                    4,
                ]
            )
        return make_full_workbook(
            {
                "Departments": departments,
                "Rooms": [["id", "name", "capacity"]],
                "Subjects": subjects,
                "Sections": sections,
                "Professors": professors,
                "ProfessorPreferences": [
                    [
                        "professor_email",
                        "subject_code",
                        "priority",
                        "days",
                        "start_time",
                        "end_time",
                        "mode",
                    ],
                    [
                        "prof.curriculum@example.com",
                        subject_code,
                        1,
                        "",
                        "",
                        "",
                        "sync",
                    ],
                ],
                "Curriculum": [
                    ["program", "year_level", "semester", "subject_code"],
                    ["BSCS", 1, 1, subject_code],
                ],
            }
        )

    def _run_import(self, subject_code, term, auto_assign, catalog=True):
        preview = self.client.post(
            "/api/imports/preview/",
            {
                "file": self._workbook(subject_code, catalog=catalog),
                "academic_term_id": term.id,
            },
            format="multipart",
        )
        self.assertEqual(preview.status_code, 200, preview.data)
        commit = self.client.post(
            "/api/imports/commit/",
            {
                "preview_token": preview.data["preview_token"],
                "academic_term_id": term.id,
                "auto_assign": auto_assign,
            },
            format="json",
        )
        self.assertEqual(commit.status_code, 200, commit.data)
        return commit.data

    def test_curriculum_import_assigns_on_a_fresh_database(self):
        data = self._run_import("COSC 50", self.term_first, True)

        subject = Subject.objects.get(code="COSC 50")
        section = Section.objects.get(name="BSCS 1-A")
        link = SectionSubject.objects.get(
            section=section, subject=subject
        )
        self.assertEqual(link.term, self.term_first)
        self.assertGreaterEqual(data["auto_assign_summary"]["created"], 1)
        self.assertTrue(
            Assignment.objects.filter(
                term=self.term_first, section=section, subject=subject
            ).exists()
        )

    def test_repository_workbook_import_assigns_loads(self):
        from django.conf import settings

        path = settings.BASE_DIR.parent / "cvsu_imus_schedule_import-v5.xlsx"
        with open(path, "rb") as workbook_file:
            content = workbook_file.read()
        buffer = BytesIO(content)
        buffer.name = path.name

        preview = self.client.post(
            "/api/imports/preview/",
            {"file": buffer, "academic_term_id": self.term_first.id},
            format="multipart",
        )
        self.assertEqual(preview.status_code, 200, preview.data)
        self.assertGreater(
            len(preview.data["preview_items"]["Curriculum"]), 0
        )

        commit = self.client.post(
            "/api/imports/commit/",
            {
                "preview_token": preview.data["preview_token"],
                "academic_term_id": self.term_first.id,
                "auto_assign": True,
            },
            format="json",
        )
        self.assertEqual(commit.status_code, 200, commit.data)
        self.assertGreater(SectionSubject.objects.count(), 0)
        self.assertGreater(Assignment.objects.count(), 0)

    def test_curriculum_accepts_semester_labels_and_derives_year_level(self):
        workbook = make_full_workbook(
            {
                "Departments": [["id", "name"]],
                "Rooms": [["id", "name", "capacity"]],
                "Subjects": [
                    ["id", "code", "title", "units", "semester"],
                    ["", "COSC 60", "Data Structures", 3, ""],
                ],
                "Sections": [
                    ["id", "name", "headcount", "program"],
                    ["", "BSCS 2-A", 40, "BSCS"],
                ],
                "Professors": [
                    [
                        "id",
                        "email",
                        "first_name",
                        "last_name",
                        "department_name",
                        "max_hours",
                        "max_consecutive",
                    ]
                ],
                "Curriculum": [
                    ["program", "year_level", "semester", "subject_code"],
                    ["BSCS", 2, "First Semester", "COSC 60"],
                ],
            }
        )
        preview = self.client.post(
            "/api/imports/preview/",
            {
                "file": workbook,
                "academic_term_id": self.term_first.id,
            },
            format="multipart",
        )
        self.assertEqual(preview.status_code, 200, preview.data)
        commit = self.client.post(
            "/api/imports/commit/",
            {
                "preview_token": preview.data["preview_token"],
                "academic_term_id": self.term_first.id,
            },
            format="json",
        )
        self.assertEqual(commit.status_code, 200, commit.data)
        section = Section.objects.get(name="BSCS 2-A")
        self.assertEqual(section.year_level, 2)
        self.assertTrue(
            SectionSubject.objects.filter(
                section=section,
                subject__code="COSC 60",
                term=self.term_first,
            ).exists()
        )

    def test_reimport_same_catalog_creates_curriculum_links(self):
        first = self._run_import("COSC 50", self.term_first, False)
        self.assertTrue(first["committed"])

        second = self._run_import("COSC 50", self.term_first, True)
        self.assertTrue(second["committed"], second.get("errors"))

        subject = Subject.objects.get(code="COSC 50")
        self.assertEqual(
            SectionSubject.objects.filter(
                subject=subject, term=self.term_first
            ).count(),
            1,
        )

    def test_gned_link_does_not_leak_into_second_semester(self):
        self._run_import("GNED 01", self.term_first, False)
        subject = Subject.objects.get(code="GNED 01")
        self.assertTrue(
            SectionSubject.objects.filter(
                subject=subject, term=self.term_first
            ).exists()
        )

        data = self._run_import(
            "GNED 01", self.term_second, True, catalog=False
        )

        self.assertFalse(
            SectionSubject.objects.filter(
                subject=subject, term=self.term_second
            ).exists()
        )
        self.assertEqual(data["auto_assign_summary"]["requirements"], 0)
        self.assertEqual(data["auto_assign_summary"]["created"], 0)
        self.assertFalse(
            Assignment.objects.filter(term=self.term_second).exists()
        )
