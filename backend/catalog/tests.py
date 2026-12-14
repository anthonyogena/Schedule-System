from datetime import date

from django.contrib.auth.models import User
from django.db import IntegrityError, connection, transaction
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from timetable.models import AcademicTerm, Assignment, MeetingSlot, ScheduledClass, ScheduleRun
from timetable.scenario_builder import build_scenario
from timetable.services.auto_assign import auto_assign_professors
from users.models import Professors

from .models import (
    Department,
    ProfessorSubject,
    Room,
    Section,
    SectionSubject,
    Subject,
)


class CatalogModelTests(TestCase):
    def test_subject_str(self):
        subject = Subject.objects.create(code="CC101", title="Intro to Computing", units=3)
        self.assertEqual(str(subject), "CC101 - Intro to Computing")

    def test_room_str(self):
        room = Room.objects.create(name="Lab A", capacity=40)
        self.assertEqual(str(room), "Lab A (cap 40)")

    def test_section_created(self):
        section = Section.objects.create(name="BSIT-3A", headcount=40)
        self.assertEqual(Section.objects.count(), 1)
        self.assertEqual(str(section), "BSIT-3A")

    def test_section_program_derived_from_name(self):
        section = Section.objects.create(name="BSCS 3-A", headcount=40)
        self.assertEqual(section.program, "BSCS")
        explicit = Section.objects.create(name="BSIT-1A", headcount=40, program="CUSTOM")
        self.assertEqual(explicit.program, "CUSTOM")


class DepartmentHeadConstraintTests(APITestCase):
    def setUp(self):
        self.staff = User.objects.create_user(
            username="registrar",
            email="registrar@example.com",
            password="pass12345",
            is_staff=True,
        )
        self.dept_a = Department.objects.create(name="Dept A")
        self.dept_b = Department.objects.create(name="Dept B")
        self.user_a = self._make_professor("profa", self.dept_a)
        self.user_b = self._make_professor("profb", self.dept_b)

    @staticmethod
    def _make_professor(username, department):
        user = User.objects.create_user(
            username=username,
            email=f"{username}@example.com",
            password="pass12345",
            is_active=True,
        )
        Professors.objects.create(user=user, department=department)
        return user

    def test_database_rejects_second_department_for_same_head(self):
        self.dept_a.head = self.user_a
        self.dept_a.save(update_fields=["head"])

        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                self.dept_b.head = self.user_a
                self.dept_b.save(update_fields=["head"])

    def test_assigns_head(self):
        self.client.force_authenticate(user=self.staff)
        response = self.client.patch(
            reverse("department-detail", args=[self.dept_a.id]),
            {"head": self.user_a.id},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.dept_a.refresh_from_db()
        self.assertEqual(self.dept_a.head_id, self.user_a.id)

    def test_unassigns_head(self):
        self.dept_a.head = self.user_a
        self.dept_a.save(update_fields=["head"])

        self.client.force_authenticate(user=self.staff)
        response = self.client.patch(
            reverse("department-detail", args=[self.dept_a.id]),
            {"head": None},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.dept_a.refresh_from_db()
        self.assertIsNone(self.dept_a.head_id)

    def test_rejects_head_from_another_department(self):
        self.client.force_authenticate(user=self.staff)
        response = self.client.patch(
            reverse("department-detail", args=[self.dept_b.id]),
            {"head": self.user_a.id},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.dept_b.refresh_from_db()
        self.assertIsNone(self.dept_b.head_id)

    def test_rejects_user_without_professor_profile(self):
        self.client.force_authenticate(user=self.staff)
        response = self.client.patch(
            reverse("department-detail", args=[self.dept_a.id]),
            {"head": self.staff.id},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_rejects_head_of_another_department(self):
        self.dept_a.head = self.user_a
        self.dept_a.save(update_fields=["head"])
        self.user_a.prof.department = self.dept_b
        self.user_a.prof.save(update_fields=["department"])

        self.client.force_authenticate(user=self.staff)
        response = self.client.patch(
            reverse("department-detail", args=[self.dept_b.id]),
            {"head": self.user_a.id},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_department_list_query_count_is_constant(self):
        self.dept_a.head = self.user_a
        self.dept_a.save(update_fields=["head"])
        self.dept_b.head = self.user_b
        self.dept_b.save(update_fields=["head"])
        self.client.force_authenticate(user=self.staff)

        with CaptureQueriesContext(connection) as initial:
            response = self.client.get(reverse("department-list"))
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        for index in range(3):
            department = Department.objects.create(name=f"Dept Extra {index}")
            professor = self._make_professor(f"extra{index}", department)
            department.head = professor
            department.save(update_fields=["head"])

        with CaptureQueriesContext(connection) as expanded:
            response = self.client.get(reverse("department-list"))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertLessEqual(len(expanded), len(initial))


class ProfessorSubjectModalityTests(APITestCase):
    def setUp(self):
        self.dept = Department.objects.create(name="Modality Dept")
        user = User.objects.create_user(
            username="depthead", email="head@example.com", password="pass12345"
        )
        self.dept.head = user
        self.dept.save(update_fields=["head"])
        self.client.force_authenticate(user=user)
        prof_user = User.objects.create_user(
            username="modprof", email="modprof@example.com", password="pass12345"
        )
        self.prof = Professors.objects.create(user=prof_user, department=self.dept)
        self.subject = Subject.objects.create(code="MOD101", title="Modality")
        self.assignment = ProfessorSubject.objects.create(
            professor=self.prof, subject=self.subject
        )

    def test_patch_modality(self):
        url = (
            f"/api/departments/{self.dept.id}/professor-subjects/"
            f"{self.assignment.id}/"
        )
        response = self.client.patch(
            url, {"modality": "asynchronous"}, format="json"
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(response.data["modality"], "asynchronous")
        self.assignment.refresh_from_db()
        self.assertEqual(self.assignment.modality, "asynchronous")

    def test_patch_rejects_unknown_modality(self):
        url = (
            f"/api/departments/{self.dept.id}/professor-subjects/"
            f"{self.assignment.id}/"
        )
        response = self.client.patch(url, {"modality": "hybrid"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_patch_professor_and_subject(self):
        other_dept = Department.objects.create(name="Other Dept")
        prof2_user = User.objects.create_user(
            username="modprof2", email="modprof2@example.com", password="pass12345"
        )
        prof2 = Professors.objects.create(user=prof2_user, department=self.dept)
        other_prof_user = User.objects.create_user(
            username="extprof", email="extprof@example.com", password="pass12345"
        )
        other_prof = Professors.objects.create(user=other_prof_user, department=other_dept)
        subj2 = Subject.objects.create(code="MOD102", title="Advanced Modality")
        ProfessorSubject.objects.create(professor=prof2, subject=self.subject)

        url = (
            f"/api/departments/{self.dept.id}/professor-subjects/"
            f"{self.assignment.id}/"
        )

        # Updating to a valid new professor + subject succeeds.
        res_ok = self.client.patch(
            url, {"professor_id": prof2.id, "subject_id": subj2.id}, format="json"
        )
        self.assertEqual(res_ok.status_code, status.HTTP_200_OK, res_ok.data)
        self.assertEqual(res_ok.data["professor"], prof2.id)
        self.assertEqual(res_ok.data["subject"], subj2.id)

        # Duplicate (professor, subject) is rejected.
        res_dup = self.client.patch(
            url, {"professor_id": prof2.id, "subject_id": self.subject.id}, format="json"
        )
        self.assertEqual(res_dup.status_code, status.HTTP_400_BAD_REQUEST)

        # Professor from another department is rejected.
        res_ext = self.client.patch(
            url, {"professor_id": other_prof.id}, format="json"
        )
        self.assertEqual(res_ext.status_code, status.HTTP_400_BAD_REQUEST)


class SubjectViewSetDepartmentFilterTests(APITestCase):
    def setUp(self):
        self.dept = Department.objects.create(name="Dept A")
        other = Department.objects.create(name="Dept B")
        self.prof_a1 = self._make_professor("profa1", self.dept)
        prof_a2 = self._make_professor("profa2", self.dept)
        prof_b = self._make_professor("profb1", other)
        self.subject_a1 = Subject.objects.create(code="SA101", title="Subject A1")
        self.subject_a2 = Subject.objects.create(code="SA102", title="Subject A2")
        self.subject_b1 = Subject.objects.create(code="SB201", title="Subject B1")
        ProfessorSubject.objects.create(professor=self.prof_a1, subject=self.subject_a1)
        # Both dept-A professors qualify for SA102: the filter must deduplicate.
        ProfessorSubject.objects.create(professor=self.prof_a1, subject=self.subject_a2)
        ProfessorSubject.objects.create(professor=prof_a2, subject=self.subject_a2)
        ProfessorSubject.objects.create(professor=prof_b, subject=self.subject_b1)
        self.client.force_authenticate(user=self.prof_a1.user)

    @staticmethod
    def _make_professor(username, department):
        user = User.objects.create_user(
            username=username,
            email=f"{username}@example.com",
            password="pass12345",
            first_name="Test",
            last_name=username.upper(),
        )
        return Professors.objects.create(user=user, department=department)

    def _listed_codes(self, query=None):
        response = self.client.get(reverse("subject-list"), query or {})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        return {row["code"] for row in response.data["results"]}

    def test_department_filter_returns_qualified_subjects(self):
        self.assertEqual(
            self._listed_codes({"department": self.dept.id}),
            {"SA101", "SA102"},
        )

    def test_department_filter_deduplicates_shared_qualifications(self):
        codes = self._listed_codes({"department": self.dept.id})
        self.assertEqual(sorted(codes), ["SA101", "SA102"])

    def test_unseeded_department_falls_back_to_all_subjects(self):
        # A department with zero ProfessorSubject rows must still get the full
        # subject list so its head can create the first assignment.
        empty = Department.objects.create(name="Empty Dept")
        self.assertEqual(
            self._listed_codes({"department": empty.id}),
            {"SA101", "SA102", "SB201"},
        )

    def test_no_param_returns_all_subjects(self):
        self.assertEqual(
            self._listed_codes(), {"SA101", "SA102", "SB201"}
        )

    def test_invalid_department_value_is_ignored(self):
        self.assertEqual(
            self._listed_codes({"department": "not-a-number"}),
            {"SA101", "SA102", "SB201"},
        )


class AcademicTermDeleteTests(APITestCase):
    def setUp(self):
        self.staff = User.objects.create_user(
            username="registrar",
            email="termreg@example.com",
            password="pass12345",
            is_staff=True,
        )
        self.client.force_authenticate(user=self.staff)
        self.active_term = AcademicTerm.objects.create(
            year=2095,
            semester=1,
            start_date=date(2095, 1, 1),
            end_date=date(2095, 5, 1),
            is_active=True,
        )
        self.archived_term = AcademicTerm.objects.create(
            year=2094,
            semester=1,
            start_date=date(2094, 1, 1),
            end_date=date(2094, 5, 1),
            is_active=False,
        )

    def test_cannot_delete_active_term(self):
        response = self.client.delete(
            f"/api/academics/terms/{self.active_term.id}/"
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertTrue(
            AcademicTerm.objects.filter(pk=self.active_term.pk).exists()
        )

    def test_can_delete_archived_term(self):
        response = self.client.delete(
            f"/api/academics/terms/{self.archived_term.id}/"
        )
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(
            AcademicTerm.objects.filter(pk=self.archived_term.pk).exists()
        )


class SubjectMetadataAndPrerequisiteTests(APITestCase):
    def setUp(self):
        self.registrar = User.objects.create_user(
            username="catreg", email="catreg@example.com", password="pass12345", is_staff=True
        )
        self.client.force_authenticate(user=self.registrar)
        self.prereq = Subject.objects.create(
            code="CS 101", title="Intro to Computing", units=3
        )

    def test_create_and_update_subject_description_and_prerequisites(self):
        resp = self.client.post(
            reverse("subject-list"),
            {
                "code": "CS 102",
                "title": "Programming 2",
                "description": "Intermediate programming and data structures.",
                "prerequisite_ids": [self.prereq.id],
                "units": 3,
            },
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED, resp.data)
        self.assertEqual(
            resp.data["description"], "Intermediate programming and data structures."
        )
        self.assertEqual(
            resp.data["prerequisites"],
            [{"id": self.prereq.id, "code": "CS 101", "title": "Intro to Computing"}],
        )

    def test_subject_cannot_list_itself_as_prerequisite(self):
        resp = self.client.patch(
            reverse("subject-detail", args=[self.prereq.id]),
            {"prerequisite_ids": [self.prereq.id]},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("cannot list itself", str(resp.data))


class InactiveFilteringAndDeleteGuardTests(APITestCase):
    def setUp(self):
        self.registrar = User.objects.create_user(
            username="guardreg", email="guardreg@example.com", password="pass12345", is_staff=True
        )
        self.client.force_authenticate(user=self.registrar)
        self.term = AcademicTerm.objects.create(
            year=2026,
            semester=1,
            start_date=date(2026, 8, 1),
            end_date=date(2026, 12, 15),
            is_active=True,
        )
        self.dept = Department.objects.create(name="Computing")
        self.prof_user = User.objects.create_user(
            username="histprof", email="histprof@example.com", password="pass12345",
            first_name="Hist", last_name="Prof",
        )
        self.prof = Professors.objects.create(user=self.prof_user, department=self.dept)
        self.subject = Subject.objects.create(code="HIST 101", title="Past Course", units=3)
        self.section = Section.objects.create(name="BSCS 4-A", headcount=30, term=self.term)
        self.room = Room.objects.create(name="H101", capacity=40)
        self.assignment = Assignment.objects.create(
            prof=self.prof, subject=self.subject, section=self.section, term=self.term
        )
        MeetingSlot.objects.create(assignment=self.assignment, order=1, mode="sync", duration_slots=2)
        self.run = ScheduleRun.objects.create(
            algorithm="greedy", status=ScheduleRun.Status.FEASIBLE, term=self.term
        )
        ScheduledClass.objects.create(
            run=self.run,
            assignment=self.assignment,
            room=self.room,
            day=0,
            start_time="08:00",
            duration_slots=2,
            mode="sync",
            term=self.term,
        )

    def test_delete_blocked_when_referenced_by_historical_schedule(self):
        for url in [
            reverse("subject-detail", args=[self.subject.id]),
            reverse("section-detail", args=[self.section.id]),
            reverse("room-detail", args=[self.room.id]),
            f"/api/profs/{self.prof.id}/",
        ]:
            resp = self.client.delete(url)
            self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST, url)
            self.assertIn("Inactive", str(resp.data))

        self.assertTrue(ScheduledClass.objects.filter(run=self.run).exists())

    def test_unused_room_can_be_deleted(self):
        unused = Room.objects.create(name="TEMP 99", capacity=20)
        resp = self.client.delete(reverse("room-detail", args=[unused.id]))
        self.assertEqual(resp.status_code, status.HTTP_204_NO_CONTENT)

    def test_inactive_room_and_prof_excluded_from_new_scenario(self):
        active_room = Room.objects.create(name="H102", capacity=40, is_active=True)
        self.room.is_active = False
        self.room.save(update_fields=["is_active"])
        scenario = build_scenario(term=self.term)
        self.assertEqual([r.id for r in scenario.rooms], [active_room.id])

        self.prof_user.is_active = False
        self.prof_user.save(update_fields=["is_active"])
        scenario2 = build_scenario(term=self.term)
        self.assertEqual(scenario2.meetings, [])

    def test_inactive_curriculum_row_excluded_from_auto_assign(self):
        sec2 = Section.objects.create(name="BSCS 4-B", headcount=30, term=self.term)
        SectionSubject.objects.create(
            section=sec2, subject=self.subject, term=self.term, is_active=False
        )
        ProfessorSubject.objects.create(professor=self.prof, subject=self.subject)
        summary = auto_assign_professors(self.term)
        self.assertEqual(summary["created"], 0)


class RegistrarCatalogMasterDataApiTests(APITestCase):
    def setUp(self):
        self.registrar = User.objects.create_user(
            username="registrar_md", password="pass", is_staff=True
        )
        self.client.force_authenticate(user=self.registrar)

    def test_registrar_can_create_and_reactivate_inactive_section(self):
        create_resp = self.client.post(
            reverse("section-list"),
            {
                "name": "BSCS 2-Z",
                "headcount": 35,
                "program": "BSCS",
                "year_level": 2,
                "is_active": False,
            },
            format="json",
        )
        self.assertEqual(create_resp.status_code, status.HTTP_201_CREATED, create_resp.data)
        self.assertFalse(create_resp.data["is_active"])
        section_id = create_resp.data["id"]

        patch_resp = self.client.patch(
            reverse("section-detail", args=[section_id]),
            {"is_active": True, "headcount": 40},
            format="json",
        )
        self.assertEqual(patch_resp.status_code, status.HTTP_200_OK, patch_resp.data)
        self.assertTrue(patch_resp.data["is_active"])
        self.assertEqual(patch_resp.data["headcount"], 40)

    def test_term_date_range_validation_enforces_school_year_bounds(self):
        bad_range = self.client.post(
            "/api/academics/terms/",
            {
                "year": 2026,
                "semester": 1,
                "start_date": "2026-12-20",
                "end_date": "2026-12-20",
            },
            format="json",
        )
        self.assertEqual(bad_range.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("end_date", bad_range.data)

        out_of_ay = self.client.post(
            "/api/academics/terms/",
            {
                "year": 2026,
                "semester": 1,
                "start_date": "2025-12-15",
                "end_date": "2028-01-10",
            },
            format="json",
        )
        self.assertEqual(out_of_ay.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("start_date", out_of_ay.data)
        self.assertIn("end_date", out_of_ay.data)

        valid_cross_year = self.client.post(
            "/api/academics/terms/",
            {
                "year": 2026,
                "semester": 2,
                "start_date": "2027-01-10",
                "end_date": "2027-05-20",
            },
            format="json",
        )
        self.assertEqual(
            valid_cross_year.status_code,
            status.HTTP_201_CREATED,
            valid_cross_year.data,
        )

    def test_checkbox_validation_blocks_deactivating_in_use_entities_and_validates_lab(self):
        term = AcademicTerm.objects.create(
            year=2026,
            semester=1,
            start_date=date(2026, 8, 1),
            end_date=date(2026, 12, 20),
            is_active=True,
        )
        dept = Department.objects.create(name="Computing")
        prof_user = User.objects.create_user(
            username="in_use_prof", password="pass", first_name="Ana", last_name="Reyes"
        )
        prof = Professors.objects.create(user=prof_user, department=dept)
        subject = Subject.objects.create(code="CS 201", title="Data Structures", units=3)
        section = Section.objects.create(name="BSCS 2-A", headcount=30, term=term)
        room = Room.objects.create(name="LAB 1", capacity=40)
        assignment = Assignment.objects.create(
            prof=prof, subject=subject, section=section, term=term
        )
        run = ScheduleRun.objects.create(
            algorithm="greedy", status="feasible", term=term, published=True
        )
        ScheduledClass.objects.create(
            run=run,
            assignment=assignment,
            room=room,
            day=0,
            start_time="08:00",
            duration_slots=2,
            mode="sync",
            term=term,
        )

        # Room with active scheduled classes cannot be marked Unavailable.
        room_resp = self.client.patch(
            reverse("room-detail", args=[room.id]),
            {"is_active": False},
            format="json",
        )
        self.assertEqual(room_resp.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("is_active", room_resp.data)

        # Section, Subject, and Professor with active assignments/schedules cannot be deactivated.
        sec_resp = self.client.patch(
            reverse("section-detail", args=[section.id]),
            {"is_active": False},
            format="json",
        )
        self.assertEqual(sec_resp.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("is_active", sec_resp.data)

        subj_resp = self.client.patch(
            reverse("subject-detail", args=[subject.id]),
            {"is_active": False},
            format="json",
        )
        self.assertEqual(subj_resp.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("is_active", subj_resp.data)

        prof_resp = self.client.patch(
            f"/api/profs/{prof.id}/",
            {"is_active": False},
            format="json",
        )
        self.assertEqual(prof_resp.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("is_active", prof_resp.data)

        # Subject has_lab rules: requires lab_hours >= 1 when true; clears to 0 when false.
        bad_lab = self.client.patch(
            reverse("subject-detail", args=[subject.id]),
            {"has_lab": True, "lab_hours": 0},
            format="json",
        )
        self.assertEqual(bad_lab.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("lab_hours", bad_lab.data)

        good_lab = self.client.patch(
            reverse("subject-detail", args=[subject.id]),
            {"has_lab": True, "lab_hours": 2},
            format="json",
        )
        self.assertEqual(good_lab.status_code, status.HTTP_200_OK, good_lab.data)
        self.assertEqual(good_lab.data["lab_hours"], 2)

        cleared_lab = self.client.patch(
            reverse("subject-detail", args=[subject.id]),
            {"has_lab": False, "lab_hours": 2},
            format="json",
        )
        self.assertEqual(cleared_lab.status_code, status.HTTP_200_OK, cleared_lab.data)
        self.assertEqual(cleared_lab.data["lab_hours"], 0)

        # Only active term cannot be deactivated directly.
        term_resp = self.client.patch(
            f"/api/academics/terms/{term.id}/",
            {"is_active": False},
            format="json",
        )
        self.assertEqual(term_resp.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("is_active", term_resp.data)
