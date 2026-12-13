"""Coverage for the Phase 2 auto-assignment service and related APIs."""

from datetime import date, time

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from catalog.models import (
    Department,
    ProfessorSubject,
    Room,
    Section,
    SectionSubject,
    Subject,
)
from timetable.models import (
    AcademicTerm,
    Assignment,
    AvailabilityWindow,
    MeetingSlot,
    ScheduleRun,
    ScheduledClass,
)
from timetable.services.auto_assign import auto_assign_professors
from users.models import ProfessorPreference, Professors

User = get_user_model()


def make_term(year=2026, semester=1, is_active=False):
    return AcademicTerm.objects.create(
        year=year,
        semester=semester,
        start_date=date(year, 8, 1),
        end_date=date(year, 12, 20),
        is_active=is_active,
    )


def make_department(name):
    return Department.objects.create(name=name)


def make_professor(department, username, is_active=True, max_daily_hours=8):
    user = User.objects.create_user(
        username=username, password="pass12345", is_active=is_active
    )
    return Professors.objects.create(
        user=user, department=department, max_daily_hours=max_daily_hours
    )


def make_subject(
    code,
    semester=None,
    is_active=True,
    units=3,
    lec_hours=3,
    lab_hours=0,
):
    return Subject.objects.create(
        code=code,
        title=code,
        units=units,
        lec_hours=lec_hours,
        lab_hours=lab_hours,
        semester=semester,
        is_active=is_active,
    )


def make_section(name, program, term=None, is_active=True, headcount=40):
    return Section.objects.create(
        name=name,
        headcount=headcount,
        program=program,
        term=term,
        is_active=is_active,
    )


def require(section, subject, term=None):
    return SectionSubject.objects.create(
        section=section, subject=subject, term=term
    )


def qualify(professor, subject, is_preferred=False):
    return ProfessorSubject.objects.create(
        professor=professor, subject=subject, is_preferred=is_preferred
    )


class AutoAssignServiceTests(TestCase):
    def setUp(self):
        self.term = make_term(semester=1, is_active=True)
        self.dept = make_department("Department of Computer Studies")

    def test_matches_null_term_section_and_writes_selected_term(self):
        section = make_section("BSCS 1-A", "BSCS", term=None)
        subject = make_subject("COSC 50")
        require(section, subject)
        professor = make_professor(self.dept, "prof_null_term")
        qualify(professor, subject)

        result = auto_assign_professors(self.term)

        self.assertEqual(result["created"], 1)
        assignment = Assignment.objects.get()
        self.assertEqual(assignment.term, self.term)
        self.assertEqual(assignment.section, section)

    def test_matches_same_term_section_and_ignores_other_terms(self):
        other_term = make_term(year=2025, semester=2)
        subject = make_subject("COSC 50")
        matching = make_section("BSCS 1-A", "BSCS", term=self.term)
        foreign = make_section("BSCS 2-A", "BSCS", term=other_term)
        require(matching, subject)
        require(foreign, subject)
        qualify(make_professor(self.dept, "prof_term_match"), subject)

        result = auto_assign_professors(self.term)

        self.assertEqual(result["created"], 1)
        self.assertEqual(Assignment.objects.get().section, matching)

    def test_semester_compatibility_filters_subjects(self):
        section = make_section("BSCS 1-A", "BSCS", term=None)
        first = make_subject("COSC 50", semester=1)
        second = make_subject("COSC 60", semester=2)
        shared = make_subject("GNED 01", semester=None)
        for subject in (first, second, shared):
            require(section, subject)
        professor = make_professor(self.dept, "prof_semester")
        for subject in (first, second, shared):
            qualify(professor, subject)

        result = auto_assign_professors(self.term)

        self.assertEqual(result["created"], 2)
        codes = set(
            Assignment.objects.values_list("subject__code", flat=True)
        )
        self.assertEqual(codes, {"COSC 50", "GNED 01"})

    def test_summer_term_matches_summer_and_shared_subjects(self):
        summer = make_term(year=2026, semester=3)
        section = make_section("BSCS 3-A", "BSCS", term=None)
        summer_subject = make_subject("COSC 70", semester=3)
        first_subject = make_subject("COSC 71", semester=1)
        shared = make_subject("GNED 02", semester=None)
        for subject in (summer_subject, first_subject, shared):
            require(section, subject)
        professor = make_professor(self.dept, "prof_summer")
        for subject in (summer_subject, first_subject, shared):
            qualify(professor, subject)

        result = auto_assign_professors(summer)

        self.assertEqual(result["created"], 2)
        codes = set(
            Assignment.objects.values_list("subject__code", flat=True)
        )
        self.assertEqual(codes, {"COSC 70", "GNED 02"})

    def test_inactive_subject_is_excluded(self):
        section = make_section("BSCS 1-A", "BSCS")
        subject = make_subject("COSC 50", is_active=False)
        require(section, subject)
        qualify(make_professor(self.dept, "prof_inactive_subject"), subject)

        result = auto_assign_professors(self.term)

        self.assertEqual(result["created"], 0)
        self.assertFalse(Assignment.objects.exists())

    def test_inactive_section_is_excluded(self):
        section = make_section("BSCS 1-A", "BSCS", is_active=False)
        subject = make_subject("COSC 50")
        require(section, subject)
        qualify(make_professor(self.dept, "prof_inactive_section"), subject)

        result = auto_assign_professors(self.term)

        self.assertEqual(result["created"], 0)
        self.assertFalse(Assignment.objects.exists())

    def test_inactive_professor_is_not_assigned(self):
        section = make_section("BSCS 1-A", "BSCS")
        subject = make_subject("COSC 50")
        require(section, subject)
        qualify(
            make_professor(
                self.dept, "prof_inactive_user", is_active=False
            ),
            subject,
        )

        result = auto_assign_professors(self.term)

        self.assertEqual(result["created"], 0)
        self.assertEqual(result["unmatched"], 1)

    def test_program_prefix_matching_keeps_shared_gned(self):
        section = make_section("BSCS 1-A", "BSCS")
        cosc = make_subject("COSC 50")
        bshm = make_subject("BSHM 21")
        gned = make_subject("GNED 01")
        for subject in (cosc, bshm, gned):
            require(section, subject)
        professor = make_professor(self.dept, "prof_prefix")
        for subject in (cosc, bshm, gned):
            qualify(professor, subject)

        result = auto_assign_professors(self.term)

        self.assertEqual(result["created"], 2)
        codes = set(
            Assignment.objects.values_list("subject__code", flat=True)
        )
        self.assertEqual(codes, {"COSC 50", "GNED 01"})

    def test_availability_fallback_still_assigns(self):
        section = make_section("BSCS 1-A", "BSCS")
        subject = make_subject("COSC 50")
        require(section, subject)
        professor = make_professor(self.dept, "prof_no_availability")
        qualify(professor, subject)

        self.assertFalse(
            AvailabilityWindow.objects.filter(prof=professor).exists()
        )
        result = auto_assign_professors(self.term)

        self.assertEqual(result["created"], 1)

    def test_availability_prefers_professor_with_windows(self):
        section = make_section("BSCS 1-A", "BSCS")
        subject = make_subject("COSC 50")
        require(section, subject)
        with_window = make_professor(self.dept, "prof_with_window")
        without_window = make_professor(self.dept, "prof_without_window")
        qualify(with_window, subject)
        qualify(without_window, subject)
        AvailabilityWindow.objects.create(
            prof=with_window,
            day=0,
            start_time=time(8, 0),
            end_time=time(12, 0),
        )

        result = auto_assign_professors(self.term)

        self.assertEqual(result["created"], 1)
        self.assertEqual(Assignment.objects.get().prof, with_window)

    def test_preference_priority_and_mode_inheritance(self):
        section = make_section("BSCS 1-A", "BSCS")
        subject = make_subject("COSC 50", lec_hours=2)
        require(section, subject)
        high = make_professor(self.dept, "prof_priority_high")
        low = make_professor(self.dept, "prof_priority_low")
        qualify(high, subject)
        qualify(low, subject)
        ProfessorPreference.objects.create(
            professor=high,
            subject=subject,
            term=self.term,
            priority=5,
            status="submitted",
            meetings=[{"mode": "sync", "duration_slots": 2}],
        )
        ProfessorPreference.objects.create(
            professor=low,
            subject=subject,
            term=self.term,
            priority=1,
            status="submitted",
            meetings=[{"mode": "async", "duration_slots": 2}],
        )

        result = auto_assign_professors(self.term)

        self.assertEqual(result["created"], 1)
        assignment = Assignment.objects.get()
        self.assertEqual(assignment.prof, low)
        self.assertEqual(
            assignment.meetings.get(order=1).mode, MeetingSlot.Mode.ASYNC
        )

    def test_draft_preferences_do_not_drive_allocation(self):
        section = make_section("BSCS 1-A", "BSCS")
        subject = make_subject("COSC 50", lec_hours=2)
        require(section, subject)
        drafted = make_professor(self.dept, "prof_draft_pref")
        submitted = make_professor(self.dept, "prof_submitted_pref")
        qualify(drafted, subject)
        qualify(submitted, subject)
        ProfessorPreference.objects.create(
            professor=drafted,
            subject=subject,
            term=self.term,
            priority=1,
            status="draft",
            meetings=[{"mode": "async", "duration_slots": 2}],
        )
        ProfessorPreference.objects.create(
            professor=submitted,
            subject=subject,
            term=self.term,
            priority=5,
            status="submitted",
            meetings=[{"mode": "sync", "duration_slots": 2}],
        )

        result = auto_assign_professors(self.term)

        self.assertEqual(result["created"], 1)
        self.assertEqual(Assignment.objects.get().prof, submitted)

    def test_available_window_hours_cap_allocation(self):
        professor = make_professor(self.dept, "prof_window_cap")
        AvailabilityWindow.objects.create(
            prof=professor,
            day=0,
            start_time=time(8, 0),
            end_time=time(12, 0),
        )
        subject = make_subject("COSC 50", lec_hours=3)
        qualify(professor, subject)
        require(make_section("BSCS 1-A", "BSCS"), subject)
        require(make_section("BSCS 2-A", "BSCS"), subject)

        result = auto_assign_professors(self.term)

        self.assertEqual(result["created"], 1)
        self.assertEqual(result["unmatched"], 1)

    def test_weekly_load_cap_prevents_overflow(self):
        professor = make_professor(
            self.dept, "prof_cap", max_daily_hours=1
        )
        subject = make_subject("COSC 50", lec_hours=3)
        qualify(professor, subject)
        first = make_section("BSCS 1-A", "BSCS")
        second = make_section("BSCS 2-A", "BSCS")
        require(first, subject)
        require(second, subject)

        result = auto_assign_professors(self.term)

        self.assertEqual(result["created"], 1)
        self.assertEqual(result["unmatched"], 1)

    def test_existing_manual_assignment_is_skipped_and_preserved(self):
        section = make_section("BSCS 1-A", "BSCS")
        subject = make_subject("COSC 50")
        require(section, subject)
        professor = make_professor(self.dept, "prof_existing")
        qualify(professor, subject)
        manual = Assignment.objects.create(
            prof=professor,
            subject=subject,
            section=section,
            term=self.term,
            source=Assignment.Source.MANUAL,
        )

        result = auto_assign_professors(self.term)
        self.assertEqual(result["created"], 0)
        self.assertEqual(result["skipped_existing"], 1)

        result = auto_assign_professors(self.term, replace_auto=True)
        self.assertEqual(result["created"], 0)
        self.assertEqual(result["skipped_existing"], 1)
        self.assertTrue(Assignment.objects.filter(pk=manual.pk).exists())

    def test_replace_auto_recreates_auto_assignments(self):
        section = make_section("BSCS 1-A", "BSCS")
        subject = make_subject("COSC 50")
        require(section, subject)
        professor = make_professor(self.dept, "prof_replace")
        qualify(professor, subject)
        stale = Assignment.objects.create(
            prof=professor,
            subject=subject,
            section=section,
            term=self.term,
            source=Assignment.Source.AUTO,
        )

        result = auto_assign_professors(self.term, replace_auto=True)

        self.assertEqual(result["created"], 1)
        self.assertFalse(Assignment.objects.filter(pk=stale.pk).exists())

    def test_replace_auto_is_department_scoped(self):
        other_dept = make_department("Department of Hospitality Management")
        other_section = make_section("BSHM 1-A", "BSHM")
        other_subject = make_subject("BSHM 21")
        require(other_section, other_subject)
        other_prof = make_professor(other_dept, "prof_other_auto")
        qualify(other_prof, other_subject)
        foreign_auto = Assignment.objects.create(
            prof=other_prof,
            subject=other_subject,
            section=other_section,
            term=self.term,
            source=Assignment.Source.AUTO,
        )

        section = make_section("BSCS 1-A", "BSCS")
        subject = make_subject("COSC 50")
        require(section, subject)
        qualify(make_professor(self.dept, "prof_cs_auto"), subject)

        auto_assign_professors(
            self.term, replace_auto=True, department=self.dept
        )

        self.assertTrue(
            Assignment.objects.filter(pk=foreign_auto.pk).exists()
        )

    def test_zero_max_daily_hours_blocks_assignment(self):
        section = make_section("BSCS 1-A", "BSCS")
        subject = make_subject("COSC 50")
        require(section, subject)
        qualify(
            make_professor(
                self.dept, "prof_zero_cap", max_daily_hours=0
            ),
            subject,
        )

        result = auto_assign_professors(self.term)

        self.assertEqual(result["created"], 0)
        self.assertEqual(result["unmatched"], 1)

    def test_unknown_program_keeps_known_subject_eligible(self):
        section = make_section("BSN 1-A", "BSN")
        subject = make_subject("PSYC 21")
        require(section, subject)
        qualify(make_professor(self.dept, "prof_unknown_program"), subject)

        result = auto_assign_professors(self.term)

        self.assertEqual(result["created"], 1)

    def test_term_scoped_gned_link_does_not_leak_into_next_semester(self):
        second = make_term(year=2026, semester=2)
        section = make_section("BSCS 1-A", "BSCS", term=None)
        gned = make_subject("GNED 01", semester=None)
        require(section, gned, term=self.term)
        qualify(make_professor(self.dept, "prof_gned_scope"), gned)

        first = auto_assign_professors(self.term)
        self.assertEqual(first["created"], 1)

        Assignment.objects.all().delete()
        second_result = auto_assign_professors(second)

        self.assertEqual(second_result["requirements"], 0)
        self.assertEqual(second_result["created"], 0)

    def test_term_scoped_curriculum_elective_bypasses_prefix_guard(self):
        section = make_section("BSCS 1-A", "BSCS", term=None)
        elective = make_subject("BMGT 21")
        require(section, elective, term=self.term)
        qualify(make_professor(self.dept, "prof_elective"), elective)

        result = auto_assign_professors(self.term)

        self.assertEqual(result["created"], 1)
        self.assertEqual(
            Assignment.objects.get().subject, elective
        )

    def test_global_link_still_respects_prefix_guard(self):
        section = make_section("BSCS 1-A", "BSCS", term=None)
        elective = make_subject("BMGT 21")
        require(section, elective, term=None)
        qualify(make_professor(self.dept, "prof_global_elective"), elective)

        result = auto_assign_professors(self.term)

        self.assertEqual(result["created"], 0)

    def test_department_scope_limits_sections_and_professors(self):
        other_dept = make_department("Department of Hospitality Management")
        cs_section = make_section("BSCS 1-A", "BSCS")
        hm_section = make_section("BSHM 1-A", "BSHM")
        cs_subject = make_subject("COSC 50")
        hm_subject = make_subject("BSHM 21")
        require(cs_section, cs_subject)
        require(hm_section, hm_subject)
        cs_prof = make_professor(self.dept, "prof_cs")
        hm_prof = make_professor(other_dept, "prof_hm")
        qualify(cs_prof, cs_subject)
        qualify(hm_prof, hm_subject)

        result = auto_assign_professors(self.term, department=self.dept)

        self.assertEqual(result["created"], 1)
        assignment = Assignment.objects.get()
        self.assertEqual(assignment.section, cs_section)
        self.assertEqual(assignment.prof, cs_prof)


    def test_tier2_assigns_same_department_professor_without_qualification(self):
        subject = make_subject("COSC 50")
        section = make_section("BSCS 1-A", "BSCS")
        require(section, subject)
        blocked = make_professor(self.dept, "prof_tier1_capped", max_daily_hours=0)
        qualify(blocked, subject)
        fallback = make_professor(self.dept, "prof_tier2")
        AvailabilityWindow.objects.create(
            prof=fallback, day=0, start_time=time(8, 0), end_time=time(12, 0)
        )

        result = auto_assign_professors(self.term)

        self.assertEqual(result["created"], 1)
        self.assertEqual(Assignment.objects.get().prof, fallback)

    def test_tier2_is_not_used_when_tier1_has_capacity(self):
        subject = make_subject("COSC 50")
        require(make_section("BSCS 1-A", "BSCS"), subject)
        preferred = make_professor(self.dept, "prof_tier1")
        qualify(preferred, subject)
        AvailabilityWindow.objects.create(
            prof=preferred, day=0, start_time=time(8, 0), end_time=time(12, 0)
        )
        fallback = make_professor(self.dept, "prof_tier2")
        AvailabilityWindow.objects.create(
            prof=fallback, day=0, start_time=time(8, 0), end_time=time(12, 0)
        )

        auto_assign_professors(self.term)

        self.assertEqual(Assignment.objects.get().prof, preferred)

    def test_tier2_picks_least_loaded_professor(self):
        subject = make_subject("COSC 50")
        require(make_section("BSCS 1-A", "BSCS"), subject)
        blocked = make_professor(self.dept, "prof_tier1_capped", max_daily_hours=0)
        qualify(blocked, subject)

        busy = make_professor(self.dept, "prof_tier2_busy")
        free = make_professor(self.dept, "prof_tier2_free")
        for professor in (busy, free):
            AvailabilityWindow.objects.create(
                prof=professor, day=0, start_time=time(8, 0), end_time=time(18, 0)
            )
        other_section = make_section("BSCS 2-A", "BSCS")
        other_subject = make_subject("COSC 60")
        manual = Assignment.objects.create(
            prof=busy,
            subject=other_subject,
            section=other_section,
            term=self.term,
            source=Assignment.Source.MANUAL,
        )
        MeetingSlot.objects.create(
            assignment=manual, order=1, mode=MeetingSlot.Mode.SYNC, duration_slots=3
        )

        auto_assign_professors(self.term)

        self.assertEqual(Assignment.objects.get(section__name="BSCS 1-A").prof, free)

    def test_tier2_requires_availability_windows(self):
        subject = make_subject("COSC 50")
        require(make_section("BSCS 1-A", "BSCS"), subject)
        blocked = make_professor(self.dept, "prof_tier1_capped", max_daily_hours=0)
        qualify(blocked, subject)
        make_professor(self.dept, "prof_tier2_no_windows")

        result = auto_assign_professors(self.term)

        self.assertEqual(result["created"], 0)
        self.assertEqual(result["unmatched"], 1)

    def test_tier2_respects_department_scope_argument(self):
        other_dept = make_department("Department of Management")
        subject = make_subject("COSC 50")
        require(make_section("BSCS 1-A", "BSCS"), subject)
        for department, name in (
            (self.dept, "prof_tier1_cs"),
            (other_dept, "prof_tier1_mgmt"),
        ):
            qualify(make_professor(department, name, max_daily_hours=0), subject)
        cs_fallback = make_professor(self.dept, "prof_tier2_cs")
        mgmt_fallback = make_professor(other_dept, "prof_tier2_mgmt")
        for professor in (cs_fallback, mgmt_fallback):
            AvailabilityWindow.objects.create(
                prof=professor, day=0, start_time=time(8, 0), end_time=time(12, 0)
            )

        auto_assign_professors(self.term, department=self.dept)

        self.assertEqual(Assignment.objects.get().prof, cs_fallback)

    def test_tier2_ignores_subjects_no_department_claims(self):
        subject = make_subject("COSC 50")
        require(make_section("BSCS 1-A", "BSCS"), subject)
        fallback = make_professor(self.dept, "prof_no_subject_link")
        AvailabilityWindow.objects.create(
            prof=fallback, day=0, start_time=time(8, 0), end_time=time(12, 0)
        )

        result = auto_assign_professors(self.term)

        self.assertEqual(result["created"], 0)
        self.assertEqual(result["unmatched"], 1)

    def test_section_scope_limits_requirements(self):
        subject = make_subject("COSC 50")
        first = make_section("BSCS 1-A", "BSCS")
        second = make_section("BSCS 1-B", "BSCS")
        require(first, subject)
        require(second, subject)
        professor = make_professor(self.dept, "prof_scope")
        qualify(professor, subject)

        result = auto_assign_professors(self.term, section_ids=[first.id])

        self.assertEqual(result["created"], 1)
        self.assertEqual(Assignment.objects.get().section, first)


class AutoAssignApiTests(APITestCase):
    def setUp(self):
        self.registrar = User.objects.create_user(
            username="reg_auto", password="pass12345", is_staff=True
        )
        self.reg_token = Token.objects.create(user=self.registrar)
        self.term = make_term(semester=1, is_active=True)
        self.dept = make_department("Department of Computer Studies")
        self.other_dept = make_department(
            "Department of Hospitality Management"
        )

        self.head_user = User.objects.create_user(
            username="head_auto", password="pass12345"
        )
        self.dept.head = self.head_user
        self.dept.save(update_fields=["head"])
        self.head_prof = Professors.objects.create(
            user=self.head_user, department=self.dept
        )
        self.head_token = Token.objects.create(user=self.head_user)

        self.cs_section = make_section("BSCS 1-A", "BSCS")
        self.cs_subject = make_subject("COSC 50")
        require(self.cs_section, self.cs_subject)
        self.cs_prof = make_professor(self.dept, "prof_api_cs")
        qualify(self.cs_prof, self.cs_subject)

        self.hm_section = make_section("BSHM 1-A", "BSHM")
        self.hm_subject = make_subject("BSHM 21")
        require(self.hm_section, self.hm_subject)
        self.hm_prof = make_professor(self.other_dept, "prof_api_hm")
        qualify(self.hm_prof, self.hm_subject)

    def auth(self, token):
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")

    def test_department_head_is_scoped_to_own_department(self):
        self.auth(self.head_token)

        response = self.client.post(
            "/api/schedules/auto-assign/",
            {"term_id": self.term.id},
            format="json",
        )

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["created"], 1)
        self.assertEqual(response.data["department_id"], self.dept.id)
        self.assertEqual(
            Assignment.objects.get().section, self.cs_section
        )

    def test_department_head_cannot_target_another_department(self):
        self.auth(self.head_token)

        response = self.client.post(
            "/api/schedules/auto-assign/",
            {
                "term_id": self.term.id,
                "department_id": self.other_dept.id,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 403)
        self.assertFalse(Assignment.objects.exists())

    def test_registrar_can_run_campus_wide_or_filtered(self):
        self.auth(self.reg_token)

        response = self.client.post(
            "/api/schedules/auto-assign/",
            {"term_id": self.term.id},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["created"], 2)
        self.assertIsNone(response.data["department_id"])

        Assignment.objects.all().delete()
        response = self.client.post(
            "/api/schedules/auto-assign/",
            {"term_id": self.term.id, "department_id": self.dept.id},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["created"], 1)
        self.assertEqual(response.data["department_id"], self.dept.id)


class AcademicTermApiTests(APITestCase):
    def setUp(self):
        self.registrar = User.objects.create_user(
            username="reg_terms", password="pass12345", is_staff=True
        )
        self.reg_token = Token.objects.create(user=self.registrar)
        self.term = make_term(semester=1, is_active=True)

    def auth(self, token):
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")

    def test_registrar_creates_and_activates_term_atomically(self):
        self.auth(self.reg_token)
        response = self.client.post(
            "/api/academics/terms/",
            {
                "year": 2026,
                "semester": 2,
                "start_date": "2027-01-10",
                "end_date": "2027-05-20",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.data)
        new_term_id = response.data["id"]
        self.assertFalse(response.data["is_active"])

        response = self.client.post(
            f"/api/academics/terms/{new_term_id}/activate/",
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertTrue(response.data["is_active"])
        self.term.refresh_from_db()
        self.assertFalse(self.term.is_active)
        self.assertEqual(
            AcademicTerm.objects.filter(is_active=True).count(), 1
        )

    def test_duplicate_term_is_rejected(self):
        self.auth(self.reg_token)
        response = self.client.post(
            "/api/academics/terms/",
            {
                "year": 2026,
                "semester": 1,
                "start_date": "2026-08-01",
                "end_date": "2026-12-20",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 400)

    def test_identity_change_blocked_after_published_run(self):
        ScheduleRun.objects.create(
            algorithm="greedy",
            status="feasible",
            term=self.term,
            published=True,
        )
        self.auth(self.reg_token)
        response = self.client.patch(
            f"/api/academics/terms/{self.term.id}/",
            {"year": 2027},
            format="json",
        )
        self.assertEqual(response.status_code, 400)

    def test_terms_list_preserves_bare_array_contract(self):
        self.auth(self.reg_token)
        response = self.client.get("/api/academics/terms/")
        self.assertEqual(response.status_code, 200)
        self.assertIsInstance(response.data, list)
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]["id"], self.term.id)
        self.assertEqual(response.data[0]["code"], "2026-1")

    def test_non_registrar_cannot_create_term(self):
        user = User.objects.create_user(
            username="plain_term_user", password="pass12345"
        )
        self.auth(Token.objects.create(user=user))
        response = self.client.post(
            "/api/academics/terms/",
            {
                "year": 2027,
                "semester": 1,
                "start_date": "2027-08-01",
                "end_date": "2027-12-20",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 403)


class AssignmentDepartmentApiTests(APITestCase):
    def setUp(self):
        self.registrar = User.objects.create_user(
            username="reg_assign", password="pass12345", is_staff=True
        )
        self.reg_token = Token.objects.create(user=self.registrar)
        self.term = make_term(semester=1, is_active=True)
        self.cs_dept = make_department("Department of Computer Studies")
        self.hm_dept = make_department(
            "Department of Hospitality Management"
        )
        self.cs_section = make_section("BSCS 1-A", "BSCS", term=self.term)
        self.hm_section = make_section("BSHM 1-A", "BSHM", term=self.term)
        self.cs_subject = make_subject("COSC 50")
        self.hm_subject = make_subject("BSHM 21")
        self.cs_prof = make_professor(self.cs_dept, "prof_assign_cs")
        self.hm_prof = make_professor(self.hm_dept, "prof_assign_hm")
        self.cs_assignment = self._assignment(
            self.cs_prof, self.cs_subject, self.cs_section
        )
        self.hm_assignment = self._assignment(
            self.hm_prof, self.hm_subject, self.hm_section
        )

    def _assignment(self, professor, subject, section):
        assignment = Assignment.objects.create(
            prof=professor,
            subject=subject,
            section=section,
            term=self.term,
        )
        MeetingSlot.objects.create(
            assignment=assignment,
            order=1,
            mode=MeetingSlot.Mode.SYNC,
            duration_slots=2,
        )
        MeetingSlot.objects.create(
            assignment=assignment,
            order=2,
            mode=MeetingSlot.Mode.LAB,
            duration_slots=1,
        )
        return assignment

    def auth(self, token):
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")

    def test_assignment_list_filters_by_department(self):
        self.auth(self.reg_token)
        response = self.client.get(
            f"/api/assignments/?department_id={self.cs_dept.id}"
        )
        self.assertEqual(response.status_code, 200)
        results = response.data["results"]
        self.assertEqual(len(results), 1)
        self.assertEqual(results[0]["id"], self.cs_assignment.id)

    def test_modality_toggle_preserves_lab_meetings(self):
        run = ScheduleRun.objects.create(
            algorithm="greedy",
            status="feasible",
            term=self.term,
        )
        scheduled = ScheduledClass.objects.create(
            run=run,
            assignment=self.cs_assignment,
            day=0,
            start_time=time(8, 0),
            duration_slots=2,
            mode=MeetingSlot.Mode.SYNC,
            term=self.term,
        )
        self.auth(self.reg_token)
        response = self.client.patch(
            f"/api/assignments/{self.cs_assignment.id}/modality/",
            {"mode": "async"},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        modes = list(
            self.cs_assignment.meetings.order_by("order").values_list(
                "mode", flat=True
            )
        )
        self.assertEqual(modes, ["async", "lab"])
        scheduled.refresh_from_db()
        self.assertEqual(scheduled.mode, MeetingSlot.Mode.ASYNC)

    def test_department_head_can_toggle_own_department_only(self):
        head_user = User.objects.create_user(
            username="head_assign", password="pass12345"
        )
        self.cs_dept.head = head_user
        self.cs_dept.save(update_fields=["head"])
        self.auth(Token.objects.create(user=head_user))

        response = self.client.patch(
            f"/api/assignments/{self.cs_assignment.id}/modality/",
            {"mode": "async"},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)

        response = self.client.patch(
            f"/api/assignments/{self.hm_assignment.id}/modality/",
            {"mode": "async"},
            format="json",
        )
        self.assertEqual(response.status_code, 403)

    def test_department_head_list_is_scoped_to_own_department(self):
        head_user = User.objects.create_user(
            username="head_list", password="pass12345"
        )
        self.cs_dept.head = head_user
        self.cs_dept.save(update_fields=["head"])
        self.auth(Token.objects.create(user=head_user))

        response = self.client.get("/api/assignments/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [row["id"] for row in response.data["results"]],
            [self.cs_assignment.id],
        )

        response = self.client.get(
            f"/api/assignments/?department_id={self.hm_dept.id}"
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [row["id"] for row in response.data["results"]],
            [self.cs_assignment.id],
        )

    def test_invalid_modality_is_rejected(self):
        self.auth(self.reg_token)
        response = self.client.patch(
            f"/api/assignments/{self.cs_assignment.id}/modality/",
            {"mode": "hybrid"},
            format="json",
        )
        self.assertEqual(response.status_code, 400)


class ScheduleMyDepartmentFilterTests(APITestCase):
    def setUp(self):
        self.registrar = User.objects.create_user(
            username="reg_timetable", password="pass12345", is_staff=True
        )
        self.reg_token = Token.objects.create(user=self.registrar)
        self.term = make_term(semester=1, is_active=True)
        self.cs_dept = make_department("Department of Computer Studies")
        self.hm_dept = make_department(
            "Department of Hospitality Management"
        )
        self.run = ScheduleRun.objects.create(
            algorithm="greedy",
            status=ScheduleRun.Status.FEASIBLE,
            term=self.term,
        )
        self.cs_class = self._class(
            "BSCS 1-A", "BSCS", self.cs_dept, "COSC 50"
        )
        self.hm_class = self._class(
            "BSHM 1-A", "BSHM", self.hm_dept, "BSHM 21"
        )

    def _class(self, section_name, program, department, code):
        section = make_section(section_name, program, term=self.term)
        subject = make_subject(code)
        professor = make_professor(department, f"prof_{code.replace(' ', '_')}")
        assignment = Assignment.objects.create(
            prof=professor,
            subject=subject,
            section=section,
            term=self.term,
        )
        return ScheduledClass.objects.create(
            run=self.run,
            assignment=assignment,
            day=0,
            start_time=time(8, 0),
            duration_slots=2,
            term=self.term,
        )

    def auth(self, token):
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")

    def test_department_filter_limits_schedule(self):
        self.auth(self.reg_token)
        response = self.client.get(
            f"/api/schedules/my?term={self.term.id}"
            f"&department_id={self.cs_dept.id}"
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]["id"], self.cs_class.id)
        self.assertEqual(
            response.data[0]["department_id"], self.cs_dept.id
        )

    def test_unknown_department_is_rejected(self):
        self.auth(self.reg_token)
        response = self.client.get(
            f"/api/schedules/my?term={self.term.id}&department_id=999999"
        )
        self.assertEqual(response.status_code, 400)

    def test_department_head_can_switch_between_department_and_personal_scope(self):
        head_prof = make_professor(self.cs_dept, "head_cs_scope_prof")
        self.cs_dept.head = head_prof.user
        self.cs_dept.save(update_fields=["head"])
        head_section = make_section("BSCS 2-A", "BSCS", term=self.term)
        head_assign = Assignment.objects.create(
            prof=head_prof,
            subject=make_subject("COSC 75"),
            section=head_section,
            term=self.term,
        )
        head_cls = ScheduledClass.objects.create(
            run=self.run,
            assignment=head_assign,
            day=1,
            start_time=time(10, 0),
            duration_slots=2,
            term=self.term,
        )
        head_token = Token.objects.create(user=head_prof.user)
        self.auth(head_token)

        dept_res = self.client.get(
            f"/api/schedules/my?term={self.term.id}&scope=department"
        )
        self.assertEqual(dept_res.status_code, 200)
        self.assertEqual(
            {row["id"] for row in dept_res.data},
            {self.cs_class.id, head_cls.id},
        )

        personal_res = self.client.get(f"/api/schedules/my?term={self.term.id}")
        self.assertEqual(personal_res.status_code, 200)
        self.assertEqual([row["id"] for row in personal_res.data], [head_cls.id])

        foreign_res = self.client.get(
            f"/api/schedules/my?term={self.term.id}&department_id={self.hm_dept.id}"
        )
        self.assertEqual(foreign_res.status_code, 403)


class DepartmentLoadWorkflowTests(APITestCase):
    def setUp(self):
        self.registrar = User.objects.create_user(
            username="wf_reg", password="pass12345", is_staff=True
        )
        self.reg_token = Token.objects.create(user=self.registrar)
        self.term = make_term(semester=1, is_active=True)

        self.cs_dept = make_department("Department of Computer Studies")
        self.hm_dept = make_department("Department of Hospitality Management")

        self.cs_head = User.objects.create_user(
            username="cs_head_wf", password="pass12345"
        )
        self.cs_dept.head = self.cs_head
        self.cs_dept.save(update_fields=["head"])
        self.cs_head_token = Token.objects.create(user=self.cs_head)

        self.cs_prof = make_professor(self.cs_dept, "cs_prof_wf")
        self.hm_prof = make_professor(self.hm_dept, "hm_prof_wf")
        self.regular_prof_token = Token.objects.create(user=self.hm_prof.user)

        self.cs_subj = make_subject("COSC 55")
        self.cs_sec = make_section("BSCS 1-B", "BSCS", term=self.term)
        self.hm_sec = make_section("BSHM 1-B", "BSHM", term=self.term)

    def auth(self, token):
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")

    def test_dept_head_can_crud_own_assignments_and_is_blocked_cross_dept(self):
        # Empty submit is rejected clearly
        self.auth(self.cs_head_token)
        empty_sub = self.client.post(
            f"/api/department-load-submissions/{self.cs_dept.id}/status/",
            {"term_id": self.term.id, "action": "submit"},
            format="json",
        )
        self.assertEqual(empty_sub.status_code, 400)

        # Foreign professor is rejected
        bad_prof = self.client.post(
            "/api/assignments/",
            {
                "prof": self.hm_prof.id,
                "subject": self.cs_subj.id,
                "section": self.cs_sec.id,
                "term": self.term.id,
                "meetings": [{"order": 1, "mode": "sync", "duration_slots": 2}],
            },
            format="json",
        )
        self.assertEqual(bad_prof.status_code, 400)

        # Foreign program section is rejected
        bad_sec = self.client.post(
            "/api/assignments/",
            {
                "prof": self.cs_prof.id,
                "subject": self.cs_subj.id,
                "section": self.hm_sec.id,
                "term": self.term.id,
                "meetings": [{"order": 1, "mode": "sync", "duration_slots": 2}],
            },
            format="json",
        )
        self.assertEqual(bad_sec.status_code, 400)

        # Regular professor still receives 403
        self.auth(self.regular_prof_token)
        reg_prof_post = self.client.post(
            "/api/assignments/",
            {
                "prof": self.hm_prof.id,
                "subject": self.cs_subj.id,
                "section": self.hm_sec.id,
                "term": self.term.id,
                "meetings": [{"order": 1, "mode": "sync", "duration_slots": 2}],
            },
            format="json",
        )
        self.assertEqual(reg_prof_post.status_code, 403)

        # Own-dept create -> update -> submit -> edit blocked -> reopen -> lock -> unlock
        self.auth(self.cs_head_token)
        created = self.client.post(
            "/api/assignments/",
            {
                "prof": self.cs_prof.id,
                "subject": self.cs_subj.id,
                "section": self.cs_sec.id,
                "term": self.term.id,
                "meetings": [{"order": 1, "mode": "sync", "duration_slots": 2}],
            },
            format="json",
        )
        self.assertEqual(created.status_code, 201, created.data)
        assign_id = created.data["id"]

        submitted = self.client.post(
            f"/api/department-load-submissions/{self.cs_dept.id}/status/",
            {"term_id": self.term.id, "action": "submit"},
            format="json",
        )
        self.assertEqual(submitted.status_code, 200)
        self.assertEqual(submitted.data["status"], "submitted")

        # Edits & auto-assign blocked while submitted
        blocked_edit = self.client.patch(
            f"/api/assignments/{assign_id}/",
            {"meetings": [{"order": 1, "mode": "sync", "duration_slots": 3}]},
            format="json",
        )
        self.assertEqual(blocked_edit.status_code, 400)

        blocked_auto = self.client.post(
            "/api/schedules/auto-assign",
            {"term_id": self.term.id},
            format="json",
        )
        self.assertEqual(blocked_auto.status_code, 400)

        # Reopen works while submitted
        reopened = self.client.post(
            f"/api/department-load-submissions/{self.cs_dept.id}/status/",
            {"term_id": self.term.id, "action": "reopen"},
            format="json",
        )
        self.assertEqual(reopened.status_code, 200)
        self.assertEqual(reopened.data["status"], "draft")

        # Registrar locks -> Dept Head cannot reopen
        self.auth(self.reg_token)
        locked = self.client.post(
            f"/api/department-load-submissions/{self.cs_dept.id}/status/",
            {"term_id": self.term.id, "action": "lock"},
            format="json",
        )
        self.assertEqual(locked.status_code, 200)
        self.assertEqual(locked.data["status"], "locked")

        self.auth(self.cs_head_token)
        blocked_reopen = self.client.post(
            f"/api/department-load-submissions/{self.cs_dept.id}/status/",
            {"term_id": self.term.id, "action": "reopen"},
            format="json",
        )
        self.assertEqual(blocked_reopen.status_code, 400)

        # Registrar unlocks -> Dept Head can delete unplaced load
        self.auth(self.reg_token)
        unlocked = self.client.post(
            f"/api/department-load-submissions/{self.cs_dept.id}/status/",
            {"term_id": self.term.id, "action": "unlock"},
            format="json",
        )
        self.assertEqual(unlocked.status_code, 200)
        self.auth(self.cs_head_token)
        deleted = self.client.delete(f"/api/assignments/{assign_id}/")
        self.assertEqual(deleted.status_code, 204)


class PerDepartmentScheduleGenerationTests(APITestCase):
    def setUp(self):
        self.registrar = User.objects.create_user(
            username="pdept_reg", password="pass12345", is_staff=True
        )
        self.reg_token = Token.objects.create(user=self.registrar)
        self.term = make_term(semester=1, is_active=True)

        self.cs_dept = make_department("Department of Computer Studies")
        self.hm_dept = make_department("Department of Hospitality Management")
        self.hm_head = User.objects.create_user(
            username="hm_head_gen", password="pass12345"
        )
        self.hm_dept.head = self.hm_head
        self.hm_dept.save(update_fields=["head"])
        self.hm_head_token = Token.objects.create(user=self.hm_head)

        # Single shared General room across both departments
        self.shared_room = Room.objects.create(
            name="Shared Room 101",
            capacity=50,
            room_type=Room.RoomType.GENERAL,
        )

        self.cs_prof = make_professor(self.cs_dept, "pdept_cs_prof")
        self.hm_prof = make_professor(self.hm_dept, "pdept_hm_prof")
        for prof in (self.cs_prof, self.hm_prof):
            # Exactly one 4-hour Monday window: enough for both 2h classes back-to-back without collision
            AvailabilityWindow.objects.create(
                prof=prof, day=0, start_time=time(8, 0), end_time=time(12, 0), is_preferred=True
            )

        self.cs_subj = make_subject("COSC 60")
        self.hm_subj = make_subject("BSHM 30")
        self.cs_sec = make_section("BSCS 2-A", "BSCS", term=self.term)
        self.hm_sec = make_section("BSHM 2-A", "BSHM", term=self.term)

        self.cs_assign = Assignment.objects.create(
            prof=self.cs_prof, subject=self.cs_subj, section=self.cs_sec, term=self.term
        )
        MeetingSlot.objects.create(
            assignment=self.cs_assign, order=1, mode="sync", duration_slots=2
        )
        self.hm_assign = Assignment.objects.create(
            prof=self.hm_prof, subject=self.hm_subj, section=self.hm_sec, term=self.term
        )
        MeetingSlot.objects.create(
            assignment=self.hm_assign, order=1, mode="sync", duration_slots=2
        )

    def auth(self, token):
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")

    def test_per_department_generation_locks_other_depts_and_avoids_room_collision(self):
        # 1. Registrar generates CS department first
        self.auth(self.reg_token)
        res_cs = self.client.post(
            "/api/schedules/generate",
            {
                "algorithm": "min_conflicts",
                "term_id": self.term.id,
                "department_id": self.cs_dept.id,
                "auto_assign": False,
                "force": True,
            },
            format="json",
        )
        self.assertEqual(res_cs.status_code, 201, res_cs.data)
        self.assertTrue(res_cs.data["feasible"])
        self.assertEqual(res_cs.data["class_count"], 1)
        run_id = res_cs.data["run_id"]
        cs_cls = ScheduledClass.objects.get(run_id=run_id, assignment=self.cs_assign)

        # 2. HM Department Head tries to generate foreign dept -> 403
        self.auth(self.hm_head_token)
        forbidden = self.client.post(
            "/api/schedules/generate",
            {
                "algorithm": "min_conflicts",
                "term_id": self.term.id,
                "department_id": self.cs_dept.id,
                "auto_assign": False,
            },
            format="json",
        )
        self.assertEqual(forbidden.status_code, 403)

        # 3. HM Department Head generates own dept -> merges into run_id, avoids CS's room time
        res_hm = self.client.post(
            "/api/schedules/generate",
            {
                "algorithm": "min_conflicts",
                "term_id": self.term.id,
                "auto_assign": False,
                "force": True,
            },
            format="json",
        )
        self.assertEqual(res_hm.status_code, 201, res_hm.data)
        self.assertTrue(res_hm.data["feasible"], res_hm.data["violations"])
        self.assertEqual(res_hm.data["run_id"], run_id)
        self.assertEqual(res_hm.data["preserved_other_classes"], 1)

        classes = list(ScheduledClass.objects.filter(run_id=run_id).order_by("start_time"))
        self.assertEqual(len(classes), 2)
        cs_cls_after = next(c for c in classes if c.assignment_id == self.cs_assign.id)
        hm_cls = next(c for c in classes if c.assignment_id == self.hm_assign.id)
        # CS slot remained intact
        self.assertEqual(cs_cls_after.start_time, cs_cls.start_time)
        # HM slot in same room does NOT overlap CS slot
        self.assertEqual(hm_cls.room_id, self.shared_room.id)
        self.assertNotEqual(hm_cls.start_time, cs_cls_after.start_time)
