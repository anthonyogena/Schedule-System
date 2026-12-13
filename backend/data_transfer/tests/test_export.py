import os
import tempfile
from io import BytesIO

from django.contrib.auth import get_user_model
from openpyxl import load_workbook
from pypdf import PdfReader
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from catalog.models import Department, Room, Section, Subject
from timetable.models import Assignment, ScheduledClass, ScheduleRun
from users.models import Professors

User = get_user_model()

TEST_OUTPUT_DIR = os.path.join(os.path.dirname(__file__), "output")


def ensure_output_dir():
    os.makedirs(TEST_OUTPUT_DIR, exist_ok=True)


class ExportTestCase(APITestCase):
    def setUp(self):
        # Registrar
        self.registrar = User.objects.create_user(
            username="reg", password="pass12345", is_staff=True
        )
        self.reg_token = Token.objects.create(user=self.registrar)

        # Professor
        self.dept = Department.objects.create(name="CS")
        self.prof_user = User.objects.create_user(
            username="prof1", password="pass12345"
        )
        self.prof = Professors.objects.create(
            user=self.prof_user, department=self.dept
        )
        self.prof_token = Token.objects.create(user=self.prof_user)

        # Schedule data
        self.subject = Subject.objects.create(
            code="CS101", title="Intro", units=3
        )
        self.section = Section.objects.create(name="BSIT-3A", headcount=30)
        self.room = Room.objects.create(name="R101", capacity=40)
        self.assignment = Assignment.objects.create(
            prof=self.prof, subject=self.subject, section=self.section
        )
        self.run = ScheduleRun.objects.create(
            algorithm="greedy", status=ScheduleRun.Status.FEASIBLE
        )
        ScheduledClass.objects.create(
            run=self.run,
            assignment=self.assignment,
            room=self.room,
            day=0,
            start_time="08:00",
            duration_slots=2,
            mode="sync",
        )

        self.url = f"/api/data_transfer/schedules/{self.run.pk}.xlsx"
        self.pdf_url = f"/api/data_transfer/schedules/{self.run.pk}.pdf"

    def auth(self, token):
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")

    def _read_xlsx(self, response):
        """Consume a FileResponse's streaming content into an openpyxl workbook."""
        content = b"".join(response.streaming_content)
        return load_workbook(BytesIO(content))

    def _read_pdf(self, response):
        """Consume a FileResponse's streaming content into a PdfReader."""
        content = b"".join(response.streaming_content)
        return PdfReader(BytesIO(content))

    def _save_pdf(self, response, test_name):
        """Save PDF to output directory for manual inspection."""
        ensure_output_dir()
        content = b"".join(response.streaming_content)
        filepath = os.path.join(TEST_OUTPUT_DIR, f"{test_name}.pdf")
        with open(filepath, "wb") as f:
            f.write(content)
        return filepath


class SchedulePdfExportTests(ExportTestCase):
    def setUp(self):
        super().setUp()
        self.pdf_url = f"/api/data_transfer/schedules/{self.run.pk}.pdf"

    def test_unauthenticated_is_rejected(self):
        response = self.client.get(self.pdf_url)
        self.assertEqual(response.status_code, 401)

    def test_professor_is_forbidden(self):
        self.auth(self.prof_token)
        response = self.client.get(self.pdf_url)
        self.assertEqual(response.status_code, 403)

    def test_registrar_gets_pdf(self):
        self.auth(self.reg_token)
        response = self.client.get(self.pdf_url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response["Content-Type"],
            "application/pdf",
        )
        self.assertIn("attachment", response["Content-Disposition"])

    def test_unknown_run_returns_404(self):
        self.auth(self.reg_token)
        response = self.client.get("/api/data_transfer/schedules/999999.pdf")
        self.assertEqual(response.status_code, 404)

    def test_pdf_has_valid_magic_bytes(self):
        self.auth(self.reg_token)
        response = self.client.get(self.pdf_url)
        content = b"".join(response.streaming_content)
        self.assertTrue(content.startswith(b"%PDF-"))
        self.assertTrue(content.rstrip().endswith(b"%%EOF"))

    def test_pdf_is_not_empty(self):
        self.auth(self.reg_token)
        response = self.client.get(self.pdf_url)
        content = b"".join(response.streaming_content)
        self.assertGreater(len(content), 1000)


class ExportTestCase(APITestCase):
    def setUp(self):
        # Registrar
        self.registrar = User.objects.create_user(
            username="reg", password="pass12345", is_staff=True
        )
        self.reg_token = Token.objects.create(user=self.registrar)

        # Professor
        self.dept = Department.objects.create(name="CS")
        self.prof_user = User.objects.create_user(
            username="prof1", password="pass12345"
        )
        self.prof = Professors.objects.create(
            user=self.prof_user, department=self.dept
        )
        self.prof_token = Token.objects.create(user=self.prof_user)

        # Schedule data
        self.subject = Subject.objects.create(
            code="CS101", title="Intro", units=3
        )
        self.section = Section.objects.create(name="BSIT-3A", headcount=30)
        self.room = Room.objects.create(name="R101", capacity=40)
        self.assignment = Assignment.objects.create(
            prof=self.prof, subject=self.subject, section=self.section
        )
        self.run = ScheduleRun.objects.create(
            algorithm="greedy", status=ScheduleRun.Status.FEASIBLE
        )
        ScheduledClass.objects.create(
            run=self.run,
            assignment=self.assignment,
            room=self.room,
            day=0,
            start_time="08:00",
            duration_slots=2,
            mode="sync",
        )

        self.url = f"/api/data_transfer/schedules/{self.run.pk}.xlsx"

    def auth(self, token):
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")

    def _read_xlsx(self, response):
        """Consume a FileResponse's streaming content into an openpyxl workbook."""
        content = b"".join(response.streaming_content)
        return load_workbook(BytesIO(content))


class ScheduleExportTests(ExportTestCase):
    def test_unauthenticated_is_rejected(self):
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, 401)

    def test_professor_is_forbidden(self):
        self.auth(self.prof_token)
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, 403)

    def test_registrar_gets_xlsx(self):
        self.auth(self.reg_token)
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response["Content-Type"],
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        self.assertIn("attachment", response["Content-Disposition"])

    def test_unknown_run_returns_404(self):
        self.auth(self.reg_token)
        response = self.client.get("/api/data_transfer/schedules/999999.xlsx")
        self.assertEqual(response.status_code, 404)

    def test_xlsx_contains_expected_headers(self):
        self.auth(self.reg_token)
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, 200)

        wb = self._read_xlsx(response)
        ws = wb.active
        headers = [cell.value for cell in ws[1]]

        self.assertEqual(
            headers,
            [
                "Day",
                "Start",
                "End",
                "Subject Code",
                "Title",
                "Section",
                "Professor",
                "Room",
                "Mode",
            ],
        )

    def test_xlsx_contains_schedule_row(self):
        self.auth(self.reg_token)
        response = self.client.get(self.url)

        wb = self._read_xlsx(response)
        ws = wb.active
        rows = list(ws.iter_rows(values_only=True))

        # Header + 1 data row
        self.assertEqual(len(rows), 2)
        data = rows[1]
        self.assertEqual(data[0], "Monday")   # day=0
        self.assertEqual(data[1], "08:00")
        self.assertEqual(data[2], "10:00")    # 2 slots = 2 hours
        self.assertEqual(data[3], "CS101")
        self.assertEqual(data[6], "prof1")    # username fallback
        self.assertEqual(data[7], "R101")
        self.assertEqual(data[8], "Synchronous")

    def test_registrar_can_filter_xlsx_and_pdf_by_department(self):
        other_dept = Department.objects.create(name="Business Administration")
        other_user = User.objects.create_user(
            username="prof_ba", password="pass12345"
        )
        other_prof = Professors.objects.create(
            user=other_user, department=other_dept
        )
        other_subj = Subject.objects.create(
            code="BA101", title="Management", units=3
        )
        other_sec = Section.objects.create(name="BSBA-1A", headcount=30)
        other_assign = Assignment.objects.create(
            prof=other_prof, subject=other_subj, section=other_sec
        )
        ScheduledClass.objects.create(
            run=self.run,
            assignment=other_assign,
            room=self.room,
            day=1,
            start_time="10:00",
            duration_slots=2,
            mode="sync",
        )

        self.auth(self.reg_token)
        xlsx_resp = self.client.get(f"{self.url}?department={self.dept.pk}")
        self.assertEqual(xlsx_resp.status_code, 200)
        self.assertIn(f"schedule_run_{self.run.pk}_cs.xlsx", xlsx_resp["Content-Disposition"])
        wb = self._read_xlsx(xlsx_resp)
        rows = list(wb.active.iter_rows(values_only=True))
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[1][3], "CS101")

        pdf_url = f"/api/data_transfer/schedules/{self.run.pk}.pdf"
        pdf_resp = self.client.get(f"{pdf_url}?department={other_dept.pk}")
        self.assertEqual(pdf_resp.status_code, 200)
        self.assertIn(
            f"schedule_run_{self.run.pk}_business-administration.pdf",
            pdf_resp["Content-Disposition"],
        )
        reader = PdfReader(BytesIO(b"".join(pdf_resp.streaming_content)))
        text = "\n".join(page.extract_text() or "" for page in reader.pages)
        self.assertIn("Business Administration", text)
        self.assertIn("BA101", text)
        self.assertNotIn("CS101", text)

    def test_department_head_export_is_auto_scoped_to_own_department(self):
        other_dept = Department.objects.create(name="Education")
        other_user = User.objects.create_user(
            username="prof_ed", password="pass12345"
        )
        other_prof = Professors.objects.create(
            user=other_user, department=other_dept
        )
        other_subj = Subject.objects.create(
            code="ED101", title="Pedagogy", units=3
        )
        other_sec = Section.objects.create(name="BSED-1A", headcount=30)
        other_assign = Assignment.objects.create(
            prof=other_prof, subject=other_subj, section=other_sec
        )
        ScheduledClass.objects.create(
            run=self.run,
            assignment=other_assign,
            room=self.room,
            day=2,
            start_time="13:00",
            duration_slots=2,
            mode="sync",
        )

        dh_user = User.objects.create_user(
            username="dh_cs", password="pass12345"
        )
        self.dept.head = dh_user
        self.dept.save(update_fields=["head"])
        dh_token = Token.objects.create(user=dh_user)

        self.auth(dh_token)
        # Even if the Department Head passes another department ID, backend enforces their own.
        resp = self.client.get(f"{self.url}?department={other_dept.pk}")
        self.assertEqual(resp.status_code, 200)
        self.assertIn(f"schedule_run_{self.run.pk}_cs.xlsx", resp["Content-Disposition"])
        wb = self._read_xlsx(resp)
        rows = list(wb.active.iter_rows(values_only=True))
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[1][3], "CS101")

    def test_invalid_department_filter_returns_400(self):
        self.auth(self.reg_token)
        pdf_url = f"/api/data_transfer/schedules/{self.run.pk}.pdf"
        resp = self.client.get(f"{pdf_url}?department=not-an-int")
        self.assertEqual(resp.status_code, 400)
        resp2 = self.client.get(f"{pdf_url}?department=999999")
        self.assertEqual(resp2.status_code, 400)


