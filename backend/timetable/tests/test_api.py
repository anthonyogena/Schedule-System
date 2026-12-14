from datetime import date, datetime, time, timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from catalog.models import Department, ProfessorSubject, Room, Section, SectionSubject, Subject
from timetable.models import (
    AcademicTerm,
    Assignment,
    AvailabilityWindow,
    BusyBlock,
    MeetingSlot,
    ScheduledClass,
    ScheduleRun,
)
from data_transfer.models import ImportBatch
from users.models import Professors

User = get_user_model()


def make_assignment(prof, subject, section, spec, term=None):
    assignment = Assignment.objects.create(
        prof=prof, subject=subject, section=section, term=term
    )
    MeetingSlot.objects.bulk_create(
        [
            MeetingSlot(
                assignment=assignment,
                order=order,
                mode=mode,
                duration_slots=duration,
            )
            for order, (mode, duration) in enumerate(spec, start=1)
        ]
    )
    return assignment


class ApiTestCase(APITestCase):
    def setUp(self):
        self.registrar = User.objects.create_user(
            username="reg", email="reg@example.com", password="pass12345", is_staff=True
        )
        self.reg_token = Token.objects.create(user=self.registrar)

        self.dept = Department.objects.create(name="CS")
        self.prof_user = User.objects.create_user(username="prof1", password="pass12345")
        self.prof = Professors.objects.create(user=self.prof_user, department=self.dept)
        self.prof_token = Token.objects.create(user=self.prof_user)

    def auth(self, token):
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")


class AuthTests(ApiTestCase):
    def test_unauthenticated_is_rejected(self):
        response = self.client.get("/api/rooms/")
        self.assertEqual(response.status_code, 401)

    def test_api_root_lists_all_resources_once(self):
        self.auth(self.prof_token)
        response = self.client.get("/api/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            set(response.data),
            {
                "profs",
                "rooms",
                "subjects",
                "sections",
                "departments",
                "assignments",
                "availability-windows",
                "busy-blocks",
                "section-subjects",
            },
        )


class CatalogApiTests(ApiTestCase):
    def test_registrar_can_create_room(self):
        self.auth(self.reg_token)
        response = self.client.post("/api/rooms/", {"name": "R101", "capacity": 40})
        self.assertEqual(response.status_code, 201)

    def test_non_staff_cannot_write_room(self):
        self.auth(self.prof_token)
        response = self.client.post("/api/rooms/", {"name": "R101", "capacity": 40})
        self.assertEqual(response.status_code, 403)

    def test_authenticated_can_read_rooms(self):
        Room.objects.create(name="R101", capacity=40)
        self.auth(self.prof_token)
        response = self.client.get("/api/rooms/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data["results"]), 1)


class DepartmentApiTests(ApiTestCase):
    def test_registrar_can_create_department(self):
        self.auth(self.reg_token)
        response = self.client.post("/api/departments/", {"name": "EE"})
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["name"], "EE")

    def test_non_staff_cannot_write_department(self):
        self.auth(self.prof_token)
        response = self.client.post("/api/departments/", {"name": "EE"})
        self.assertEqual(response.status_code, 403)

    def test_room_response_includes_department_name(self):
        Room.objects.create(name="R101", capacity=40, department=self.dept)
        self.auth(self.prof_token)
        response = self.client.get("/api/rooms/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["results"][0]["department"], self.dept.id)
        self.assertEqual(response.data["results"][0]["department_name"], "CS")

    def test_prof_response_includes_department_name(self):
        self.auth(self.prof_token)
        response = self.client.get("/api/profs/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["results"][0]["department"], self.dept.id)
        self.assertEqual(response.data["results"][0]["department_name"], "CS")


class AvailabilityApiTests(ApiTestCase):
    def _payload(self, prof_id):
        return {
            "prof": prof_id,
            "day": 0,
            "start_time": "08:00:00",
            "end_time": "17:00:00",
            "is_preferred": False,
        }

    def test_prof_creates_own_availability(self):
        self.auth(self.prof_token)
        response = self.client.post("/api/availability-windows/", self._payload(self.prof.id))
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["prof"], self.prof.id)

    def test_professor_scoped_endpoint_injects_prof(self):
        self.auth(self.prof_token)
        payload = {
            "day": 1,
            "start_time": "08:00:00",
            "end_time": "12:00:00",
            "is_preferred": False,
        }
        response = self.client.post("/api/professor/availability/", payload)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["prof"], self.prof.id)

    def test_professor_can_delete_own_availability(self):
        window = AvailabilityWindow.objects.create(
            prof=self.prof,
            day=0,
            start_time=time(8, 0),
            end_time=time(10, 0),
        )
        self.auth(self.prof_token)
        response = self.client.delete(
            f"/api/professor/availability/{window.pk}/"
        )
        self.assertEqual(response.status_code, 204)
        self.assertFalse(
            AvailabilityWindow.objects.filter(pk=window.pk).exists()
        )

    def test_prof_availability_is_forced_to_own(self):
        other_user = User.objects.create_user(username="prof2", password="pass12345")
        other = Professors.objects.create(user=other_user, department=self.dept)

        self.auth(self.prof_token)
        response = self.client.post("/api/availability-windows/", self._payload(other.id))
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["prof"], self.prof.id)

    def test_prof_only_sees_own_availability(self):
        other_user = User.objects.create_user(username="prof2", password="pass12345")
        other = Professors.objects.create(user=other_user, department=self.dept)
        AvailabilityWindow.objects.create(
            prof=other, day=0, start_time=time(8, 0), end_time=time(17, 0)
        )

        self.auth(self.prof_token)
        response = self.client.get("/api/availability-windows/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data["results"]), 0)

    def test_user_without_prof_profile_gets_403(self):
        no_prof = User.objects.create_user(username="noprofile", password="pass12345")
        self.auth(Token.objects.create(user=no_prof))
        response = self.client.post("/api/availability-windows/", self._payload(self.prof.id))
        self.assertEqual(response.status_code, 403)

    def test_invalid_availability_range_returns_400(self):
        self.auth(self.prof_token)
        payload = self._payload(self.prof.id)
        payload.update(start_time="17:00:00", end_time="17:00:00")
        response = self.client.post("/api/availability-windows/", payload)
        self.assertEqual(response.status_code, 400)
        self.assertIn("end_time", response.data)

    def test_half_hour_availability_window_accepted(self):
        self.auth(self.prof_token)
        payload = self._payload(self.prof.id)
        payload.update(start_time="07:30:00", end_time="17:30:00")
        response = self.client.post("/api/availability-windows/", payload)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["start_time"], "07:30:00")
        self.assertEqual(response.data["end_time"], "17:30:00")

    def test_availability_outside_operating_hours_returns_400(self):
        self.auth(self.prof_token)
        early = self._payload(self.prof.id)
        early.update(start_time="06:30:00", end_time="12:00:00")
        early_res = self.client.post("/api/availability-windows/", early)
        self.assertEqual(early_res.status_code, 400)
        self.assertIn("start_time", early_res.data)

        late = self._payload(self.prof.id)
        late.update(start_time="15:00:00", end_time="20:30:00")
        late_res = self.client.post("/api/availability-windows/", late)
        self.assertEqual(late_res.status_code, 400)
        self.assertIn("end_time", late_res.data)

    def test_availability_shorter_than_30_minutes_returns_400(self):
        self.auth(self.prof_token)
        payload = self._payload(self.prof.id)
        payload.update(start_time="08:00:00", end_time="08:15:00")
        response = self.client.post("/api/availability-windows/", payload)
        self.assertEqual(response.status_code, 400)
        self.assertIn("end_time", response.data)

    def test_overlapping_availability_window_returns_400_but_adjacent_and_self_update_allowed(self):
        self.auth(self.prof_token)
        first = AvailabilityWindow.objects.create(
            prof=self.prof, day=2, start_time=time(8, 0), end_time=time(12, 0)
        )
        overlap_payload = {
            "prof": self.prof.id,
            "day": 2,
            "start_time": "11:30:00",
            "end_time": "14:00:00",
            "is_preferred": False,
        }
        overlap_res = self.client.post("/api/availability-windows/", overlap_payload)
        self.assertEqual(overlap_res.status_code, 400)

        adjacent_payload = {
            "prof": self.prof.id,
            "day": 2,
            "start_time": "12:00:00",
            "end_time": "17:30:00",
            "is_preferred": False,
        }
        adjacent_res = self.client.post("/api/availability-windows/", adjacent_payload)
        self.assertEqual(adjacent_res.status_code, 201, adjacent_res.data)

        update_res = self.client.patch(
            f"/api/availability-windows/{first.pk}/",
            {"start_time": "07:30:00", "end_time": "11:30:00"},
        )
        self.assertEqual(update_res.status_code, 200, update_res.data)

    def test_prof_cannot_transfer_availability_on_update(self):
        other_user = User.objects.create_user(username="prof2", password="pass12345")
        other = Professors.objects.create(user=other_user, department=self.dept)
        window = AvailabilityWindow.objects.create(
            prof=self.prof, day=0, start_time=time(8, 0), end_time=time(17, 0)
        )
        self.auth(self.prof_token)
        response = self.client.patch(
            f"/api/availability-windows/{window.pk}/", {"prof": other.pk}
        )
        self.assertEqual(response.status_code, 200)
        window.refresh_from_db()
        self.assertEqual(window.prof, self.prof)

    def test_invalid_busy_block_range_returns_400(self):
        self.auth(self.prof_token)
        response = self.client.post(
            "/api/busy-blocks/",
            {
                "prof": self.prof.pk,
                "day": 0,
                "start_time": "13:00:00",
                "end_time": "08:00:00",
            },
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("end_time", response.data)

    def test_prof_cannot_transfer_busy_block_on_update(self):
        other_user = User.objects.create_user(username="prof2", password="pass12345")
        other = Professors.objects.create(user=other_user, department=self.dept)
        block = BusyBlock.objects.create(
            prof=self.prof, day=0, start_time=time(8, 0), end_time=time(9, 0)
        )
        self.auth(self.prof_token)
        response = self.client.patch(
            f"/api/busy-blocks/{block.pk}/", {"prof": other.pk}
        )
        self.assertEqual(response.status_code, 200)
        block.refresh_from_db()
        self.assertEqual(block.prof, self.prof)


class ScheduleGenerateTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.term = AcademicTerm.objects.create(
            year=2026, semester=1, is_active=True,
            start_date=date(2026, 8, 1), end_date=date(2026, 12, 15),
        )

    def _seed(self):
        subject = Subject.objects.create(code="CC101", title="Intro", units=3)
        section = Section.objects.create(name="BSIT-3A", headcount=30)
        Room.objects.create(name="R101", capacity=40)
        make_assignment(
            self.prof, subject, section, [("sync", 1), ("async", 1)], term=self.term
        )
        AvailabilityWindow.objects.create(
            prof=self.prof, day=0, start_time=time(8, 0), end_time=time(17, 0)
        )

    def test_generate_happy_path(self):
        self._seed()
        self.auth(self.reg_token)
        response = self.client.post("/api/schedules/generate", {"algorithm": "greedy"})
        self.assertEqual(response.status_code, 201)
        self.assertTrue(response.data["feasible"])
        self.assertFalse(response.data["violations"])
        self.assertEqual(response.data["class_count"], 2)

        run = ScheduleRun.objects.get(pk=response.data["run_id"])
        self.assertEqual(run.algorithm, "greedy")
        self.assertEqual(run.classes.count(), 2)
        self.assertEqual(run.breakdown["total"], run.soft_score)

        detail = self.client.get(f"/api/schedules/runs/{run.pk}")
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.data["spread"], run.breakdown["spread"])
        self.assertEqual(detail.data["consecutive"], run.breakdown["consecutive"])
        self.assertEqual(detail.data["preferred"], run.breakdown["preferred"])

    def test_generate_invalid_algorithm(self):
        self.auth(self.reg_token)
        response = self.client.post("/api/schedules/generate", {"algorithm": "nope"})
        self.assertEqual(response.status_code, 400)

    def test_generate_requires_registrar(self):
        self._seed()
        self.auth(self.prof_token)
        response = self.client.post("/api/schedules/generate", {"algorithm": "greedy"})
        self.assertEqual(response.status_code, 403)

    def test_infeasible_input_returns_status_not_error(self):
        subject = Subject.objects.create(code="CC101", title="Intro", units=3)
        section = Section.objects.create(name="BSIT-3A", headcount=30)
        Room.objects.create(name="R101", capacity=40)
        make_assignment(self.prof, subject, section, [("sync", 1)], term=self.term)
        # No availability -> infeasible.
        self.auth(self.reg_token)
        # With force=true, should proceed despite infeasibility
        response = self.client.post("/api/schedules/generate", {"algorithm": "greedy", "force": True})
        self.assertEqual(response.status_code, 201)
        self.assertFalse(response.data["feasible"])
        self.assertEqual(response.data["status"], "infeasible")
        self.assertTrue(any("not placed" in v for v in response.data["violations"]))

    def test_generate_rolls_back_on_class_save_failure(self):
        self._seed()
        self.auth(self.reg_token)
        with patch.object(
            ScheduledClass.objects, "bulk_create", side_effect=Exception("boom")
        ):
            with self.assertRaises(Exception):
                self.client.post("/api/schedules/generate", {"algorithm": "greedy"})
        self.assertEqual(ScheduleRun.objects.count(), 0)

    def test_generate_places_classes_with_per_slot_duration_and_mode(self):
        subject = Subject.objects.create(code="CC101", title="Intro", units=3)
        section = Section.objects.create(name="BSIT-3A", headcount=30)
        Room.objects.create(name="R101", capacity=40)
        Room.objects.create(name="LAB1", capacity=40)
        make_assignment(self.prof, subject, section, [("lab", 3), ("sync", 2)], term=self.term)
        AvailabilityWindow.objects.create(
            prof=self.prof, day=0, start_time=time(8, 0), end_time=time(17, 0)
        )
        self.auth(self.reg_token)
        response = self.client.post("/api/schedules/generate", {"algorithm": "greedy", "force": True})
        self.assertEqual(response.status_code, 201)
        self.assertTrue(response.data["feasible"])
        self.assertEqual(response.data["class_count"], 2)

        run = ScheduleRun.objects.get(pk=response.data["run_id"])
        durations = sorted(run.classes.values_list("duration_slots", flat=True))
        modes = sorted(run.classes.values_list("mode", flat=True))
        self.assertEqual(durations, [2, 3])
        self.assertEqual(modes, ["lab", "sync"])

    def test_generate_lab_without_laboratory_room_is_unplaced(self):
        subject = Subject.objects.create(code="CC101", title="Intro", units=3)
        section = Section.objects.create(name="BSIT-3A", headcount=30)
        Room.objects.create(name="R101", capacity=40)
        make_assignment(self.prof, subject, section, [("lab", 3)], term=self.term)
        AvailabilityWindow.objects.create(
            prof=self.prof, day=0, start_time=time(8, 0), end_time=time(17, 0)
        )
        self.auth(self.reg_token)
        # Lab meetings require a laboratory room; general rooms are not a fallback.
        response = self.client.post("/api/schedules/generate", {"algorithm": "greedy"})
        self.assertEqual(response.status_code, 201)
        self.assertFalse(response.data["feasible"])
        self.assertEqual(response.data["class_count"], 0)
        self.assertTrue(response.data["unplaced"])

    def _generate_unplaced_lab(self):
        subject = Subject.objects.create(code="CC101", title="Intro", units=3)
        section = Section.objects.create(name="BSIT-3A", headcount=30)
        Room.objects.create(name="R101", capacity=40)
        make_assignment(self.prof, subject, section, [("lab", 3)], term=self.term)
        AvailabilityWindow.objects.create(
            prof=self.prof, day=0, start_time=time(8, 0), end_time=time(17, 0)
        )
        self.auth(self.reg_token)
        response = self.client.post(
            "/api/schedules/generate", {"algorithm": "greedy", "force": True}
        )
        self.assertEqual(response.status_code, 201)
        return response.data

    def test_unplaced_entries_are_readable_and_persisted(self):
        data = self._generate_unplaced_lab()
        entry = data["unplaced"][0]

        self.assertEqual(entry["subject_code"], "CC101")
        self.assertEqual(entry["subject_name"], "Intro")
        self.assertEqual(entry["section_name"], "BSIT-3A")
        self.assertEqual(entry["mode"], "lab")
        self.assertIn("laboratory room", entry["reason"])

        run = ScheduleRun.objects.get(pk=data["run_id"])
        self.assertEqual(run.unplaced, data["unplaced"])
        detail = self.client.get(f"/api/schedules/runs/{run.pk}")
        self.assertEqual(detail.data["unplaced"], data["unplaced"])

    def test_unplaced_options_respect_room_type_and_override(self):
        data = self._generate_unplaced_lab()
        meeting_id = data["unplaced"][0]["meeting_id"]
        url = (
            f"/api/admin/schedules/runs/{data['run_id']}"
            f"/unplaced/{meeting_id}/options/"
        )

        strict = self.client.get(url)
        self.assertEqual(strict.status_code, 200)
        self.assertEqual(strict.data["options"], [])
        self.assertTrue(strict.data["general_available"])

        override = self.client.get(f"{url}?allow_general=1")
        self.assertEqual(override.status_code, 200)
        self.assertTrue(override.data["options"])
        self.assertEqual(override.data["options"][0]["room_name"], "R101")

    def test_resolve_unplaced_creates_class_and_flips_status(self):
        data = self._generate_unplaced_lab()
        meeting_id = data["unplaced"][0]["meeting_id"]
        Room.objects.create(name="LAB1", capacity=40)
        base = f"/api/admin/schedules/runs/{data['run_id']}/unplaced/{meeting_id}"
        url = f"{base}/resolve/"

        options = self.client.get(f"{base}/options/")
        self.assertEqual(options.status_code, 200)
        self.assertTrue(options.data["options"])
        chosen = options.data["options"][0]

        response = self.client.post(
            url,
            {"day": chosen["day"], "start_time": chosen["start_time"], "room_id": chosen["room_id"]},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["class"]["room_name"], "LAB1")
        self.assertEqual(response.data["unplaced"], [])
        self.assertTrue(response.data["feasible"])

        run = ScheduleRun.objects.get(pk=data["run_id"])
        self.assertEqual(run.status, ScheduleRun.Status.FEASIBLE)
        self.assertEqual(run.classes.count(), 1)
        self.assertEqual(run.unplaced, [])

    def _generate_capped_unplaced(self):
        """Two 3h sync meetings in a 6h window: the second cannot fit at all."""
        subject = Subject.objects.create(code="CC101", title="Intro", units=3)
        room = Room.objects.create(name="R101", capacity=40)
        first = Section.objects.create(name="BSIT-3A", headcount=30)
        second = Section.objects.create(name="BSIT-3B", headcount=30)
        make_assignment(self.prof, subject, first, [("sync", 3)], term=self.term)
        make_assignment(self.prof, subject, second, [("sync", 3)], term=self.term)
        AvailabilityWindow.objects.create(
            prof=self.prof, day=0, start_time=time(7, 0), end_time=time(13, 0)
        )
        self.auth(self.reg_token)
        response = self.client.post(
            "/api/schedules/generate", {"algorithm": "greedy", "force": True}
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(len(response.data["unplaced"]), 1)
        return response.data, room, subject, second

    def test_unplaced_options_offer_relaxed_slot_with_label(self):
        data, _room, _subject, _section = self._generate_capped_unplaced()
        url = (
            f"/api/admin/schedules/runs/{data['run_id']}"
            f"/unplaced/{data['unplaced'][0]['meeting_id']}/options/"
        )

        response = self.client.get(url)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["options"], [])
        self.assertTrue(response.data["relaxed_options"])
        self.assertEqual(
            response.data["relaxed_options"][0]["labels"],
            [f"Prof. {self.prof} — exceeds consecutive hours"],
        )
        self.assertIn(f"Prof. {self.prof}", data["unplaced"][0]["reason"])

    def _add_alternate(self, username, qualified=False, subject=None):
        user = User.objects.create_user(username=username, password="pass12345")
        alternate = Professors.objects.create(user=user, department=self.dept)
        AvailabilityWindow.objects.create(
            prof=alternate, day=0, start_time=time(7, 0), end_time=time(17, 0)
        )
        if qualified:
            ProfessorSubject.objects.create(
                professor=alternate, subject=subject, is_preferred=True
            )
        return alternate

    def test_unplaced_options_offer_same_department_professor(self):
        data, _room, subject, _section = self._generate_capped_unplaced()
        alternate = self._add_alternate("alt1", qualified=False)
        url = (
            f"/api/admin/schedules/runs/{data['run_id']}"
            f"/unplaced/{data['unplaced'][0]['meeting_id']}/options/"
        )

        response = self.client.get(url)

        self.assertEqual(response.status_code, 200)
        rows = response.data["alternate_professors"]
        self.assertEqual([row["prof_id"] for row in rows], [alternate.id])
        self.assertFalse(rows[0]["is_preferred"])
        self.assertTrue(rows[0]["options"])
        self.assertTrue(subject.pk)

    def test_unplaced_options_sort_preferred_professor_first(self):
        data, _room, subject, _section = self._generate_capped_unplaced()
        preferred = self._add_alternate("alt_pref", qualified=True, subject=subject)
        self._add_alternate("alt_plain", qualified=False)
        url = (
            f"/api/admin/schedules/runs/{data['run_id']}"
            f"/unplaced/{data['unplaced'][0]['meeting_id']}/options/"
        )

        rows = self.client.get(url).data["alternate_professors"]

        self.assertEqual(rows[0]["prof_id"], preferred.id)
        self.assertTrue(rows[0]["is_preferred"])
        self.assertFalse(rows[1]["is_preferred"])

    def test_resolve_reassigns_to_same_department_professor(self):
        data, _room, _subject, _section = self._generate_capped_unplaced()
        alternate = self._add_alternate("alt_reassign")
        base = (
            f"/api/admin/schedules/runs/{data['run_id']}"
            f"/unplaced/{data['unplaced'][0]['meeting_id']}"
        )
        option = self.client.get(f"{base}/options/").data["alternate_professors"][0][
            "options"
        ][0]

        response = self.client.post(
            f"{base}/resolve/",
            {
                "day": option["day"],
                "start_time": option["start_time"],
                "room_id": option["room_id"],
                "prof_id": alternate.id,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["unplaced"], [])
        assignment = Assignment.objects.get(pk=data["unplaced"][0]["assignment_id"])
        self.assertEqual(assignment.prof, alternate)

    def test_resolve_rejects_professor_from_other_department(self):
        data, _room, _subject, _section = self._generate_capped_unplaced()
        other_dept = Department.objects.create(name="Other Dept")
        user = User.objects.create_user(username="outsider", password="pass12345")
        outsider = Professors.objects.create(user=user, department=other_dept)
        base = (
            f"/api/admin/schedules/runs/{data['run_id']}"
            f"/unplaced/{data['unplaced'][0]['meeting_id']}"
        )

        response = self.client.post(
            f"{base}/resolve/",
            {"day": 0, "start_time": "07:00", "room_id": None, "prof_id": outsider.id},
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("own department", response.data["error"])

    def test_resolve_rejects_professor_already_teaching_section_subject(self):
        data, _room, _subject, _section = self._generate_capped_unplaced()
        alternate = self._add_alternate("alt_taken")
        entry = data["unplaced"][0]
        original = Assignment.objects.get(pk=entry["assignment_id"])
        Assignment.objects.create(
            prof=alternate,
            subject=original.subject,
            section=original.section,
            term=self.term,
        )
        base = (
            f"/api/admin/schedules/runs/{data['run_id']}"
            f"/unplaced/{entry['meeting_id']}"
        )

        response = self.client.post(
            f"{base}/resolve/",
            {"day": 0, "start_time": "07:00", "room_id": None, "prof_id": alternate.id},
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("already teaches", response.data["error"])

    def test_resolve_cap_override_requires_flag(self):
        data, _room, _subject, _section = self._generate_capped_unplaced()
        base = (
            f"/api/admin/schedules/runs/{data['run_id']}"
            f"/unplaced/{data['unplaced'][0]['meeting_id']}"
        )
        option = self.client.get(f"{base}/options/").data["relaxed_options"][0]
        payload = {
            "day": option["day"],
            "start_time": option["start_time"],
            "room_id": option["room_id"],
        }

        strict = self.client.post(f"{base}/resolve/", payload, format="json")
        self.assertEqual(strict.status_code, 400)

        override = self.client.post(
            f"{base}/resolve/", {**payload, "allow_caps": True}, format="json"
        )
        self.assertEqual(override.status_code, 200)
        self.assertEqual(override.data["unplaced"], [])

    def test_resolve_cap_override_still_rejects_double_booking(self):
        data, _room, _subject, _section = self._generate_capped_unplaced()
        placed = ScheduledClass.objects.filter(run_id=data["run_id"]).first()
        base = (
            f"/api/admin/schedules/runs/{data['run_id']}"
            f"/unplaced/{data['unplaced'][0]['meeting_id']}"
        )

        response = self.client.post(
            f"{base}/resolve/",
            {
                "day": placed.day,
                "start_time": placed.start_time.strftime("%H:%M"),
                "room_id": placed.room_id,
                "allow_caps": True,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("conflicts with another class", response.data["error"])

    def test_generate_scopes_to_import_batch(self):
        subject = Subject.objects.create(code="CC101", title="Intro", units=3)
        Room.objects.create(name="R101", capacity=40)
        first = Section.objects.create(name="BSIT-3A", headcount=30)
        second = Section.objects.create(name="BSIT-3B", headcount=30)
        make_assignment(self.prof, subject, first, [("sync", 3)], term=self.term)
        make_assignment(self.prof, subject, second, [("sync", 3)], term=self.term)
        AvailabilityWindow.objects.create(
            prof=self.prof, day=0, start_time=time(8, 0), end_time=time(17, 0)
        )
        batch = ImportBatch.objects.create(
            filename="sections.xlsx",
            manifest={"created": [{"model": "catalog.section", "pk": second.id}]},
        )
        self.auth(self.reg_token)

        response = self.client.post(
            "/api/schedules/generate",
            {"algorithm": "greedy", "import_batch_id": batch.id},
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["class_count"], 1)
        self.assertEqual(response.data["import_batch_filename"], "sections.xlsx")
        run = ScheduleRun.objects.get(pk=response.data["run_id"])
        self.assertEqual(run.import_batch, batch)
        self.assertEqual(run.classes.get().assignment.section, second)

    def test_generate_without_import_batch_is_unscoped(self):
        subject = Subject.objects.create(code="CC101", title="Intro", units=3)
        Room.objects.create(name="R101", capacity=40)
        for name in ("BSIT-3A", "BSIT-3B"):
            section = Section.objects.create(name=name, headcount=30)
            make_assignment(self.prof, subject, section, [("sync", 3)], term=self.term)
        AvailabilityWindow.objects.create(
            prof=self.prof, day=0, start_time=time(8, 0), end_time=time(17, 0)
        )
        self.auth(self.reg_token)

        response = self.client.post("/api/schedules/generate", {"algorithm": "greedy"})

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["class_count"], 2)
        self.assertIsNone(response.data["import_batch_id"])
        self.assertIsNone(ScheduleRun.objects.get(pk=response.data["run_id"]).import_batch)

    def test_generate_rejects_rolled_back_import_batch(self):
        batch = ImportBatch.objects.create(
            filename="old.xlsx", status=ImportBatch.Status.ROLLED_BACK, manifest={}
        )
        self.auth(self.reg_token)

        response = self.client.post(
            "/api/schedules/generate",
            {"algorithm": "greedy", "import_batch_id": batch.id},
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("committed import batch", response.data["error"])

    def test_generate_rejects_empty_scope_import_batch(self):
        batch = ImportBatch.objects.create(filename="empty.xlsx", manifest={})
        self.auth(self.reg_token)

        response = self.client.post(
            "/api/schedules/generate",
            {"algorithm": "greedy", "import_batch_id": batch.id},
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("no sections", response.data["error"])


class SchedulePublishTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.term = AcademicTerm.objects.create(
            year=2026, semester=1, is_active=True,
            start_date=date(2026, 8, 1), end_date=date(2026, 12, 15),
        )
        self.room = Room.objects.create(name="R101", capacity=40)

    def _publish(self, run_id, **payload):
        return self.client.patch(
            f"/api/admin/schedules/runs/{run_id}/publish/",
            {"published": True, **payload},
            format="json",
        )

    def test_publish_rejects_partial_and_allows_allow_partial(self):
        subject = Subject.objects.create(code="CC101", title="Intro", units=3)
        section = Section.objects.create(name="BSIT-3A", headcount=30)
        make_assignment(self.prof, subject, section, [("lab", 3)], term=self.term)
        AvailabilityWindow.objects.create(
            prof=self.prof, day=0, start_time=time(8, 0), end_time=time(17, 0)
        )
        self.auth(self.reg_token)
        generated = self.client.post(
            "/api/schedules/generate", {"algorithm": "greedy", "force": True}
        )
        run_id = generated.data["run_id"]
        self.assertTrue(ScheduleRun.objects.get(pk=run_id).unplaced)

        rejected = self._publish(run_id)
        self.assertEqual(rejected.status_code, 400)
        self.assertIn("unplaced", rejected.data["error"])

        accepted = self._publish(run_id, allow_partial=True)
        self.assertEqual(accepted.status_code, 200)
        self.assertTrue(accepted.data["published"])
        self.assertTrue(accepted.data["partial"])
        self.assertEqual(accepted.data["status"], "infeasible")

        # Hard double-bookings block publishing even with allow_partial.
        run = ScheduleRun.objects.get(pk=run_id)
        other_section = Section.objects.create(name="BSIT-3B", headcount=30)
        first = Assignment.objects.get(
            prof=self.prof, subject=subject, section=section, term=self.term
        )
        second = make_assignment(
            self.prof, subject, other_section, [("sync", 1)], term=self.term
        )
        for assignment in (first, second):
            ScheduledClass.objects.create(
                run=run,
                assignment=assignment,
                room=self.room,
                day=0,
                start_time=time(8, 0),
                duration_slots=1,
                mode="sync",
                term=self.term,
            )
        blocked = self._publish(run_id, allow_partial=True)
        self.assertEqual(blocked.status_code, 400)
        self.assertGreater(blocked.data["hard_overlaps"], 0)


class AssignmentApiTests(ApiTestCase):
    def _payload(self, prof_id, subject_id, section_id, meetings):
        return {
            "prof": prof_id,
            "subject": subject_id,
            "section": section_id,
            "meetings": meetings,
        }

    def _seed_ids(self):
        subject = Subject.objects.create(code="CC101", title="Intro", units=3)
        section = Section.objects.create(name="BSIT-3A", headcount=30)
        return subject.id, section.id

    def test_meeting_defaults_mode_sync(self):
        subject_id, section_id = self._seed_ids()
        self.auth(self.reg_token)
        response = self.client.post(
            "/api/assignments/",
            self._payload(self.prof.id, subject_id, section_id, [{"duration_slots": 1}]),
            format="json",
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(len(response.data["meetings"]), 1)
        self.assertEqual(response.data["meetings"][0]["mode"], "sync")

    def test_meeting_defaults_duration_from_mode(self):
        subject_id, section_id = self._seed_ids()
        self.auth(self.reg_token)
        response = self.client.post(
            "/api/assignments/",
            self._payload(
                self.prof.id,
                subject_id,
                section_id,
                [{"mode": "sync"}, {"mode": "async"}],
            ),
            format="json",
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(len(response.data["meetings"]), 2)
        self.assertEqual(response.data["meetings"][1]["mode"], "async")
        self.assertEqual(response.data["meetings"][1]["duration_slots"], 1)

    def test_explicit_duration_overrides_mode_default(self):
        subject_id, section_id = self._seed_ids()
        self.auth(self.reg_token)
        response = self.client.post(
            "/api/assignments/",
            self._payload(
                self.prof.id,
                subject_id,
                section_id,
                [{"mode": "sync"}, {"mode": "async", "duration_slots": 2}],
            ),
            format="json",
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(len(response.data["meetings"]), 2)
        self.assertEqual(response.data["meetings"][1]["mode"], "async")
        self.assertEqual(response.data["meetings"][1]["duration_slots"], 2)

    def test_zero_duration_is_rejected(self):
        subject_id, section_id = self._seed_ids()
        self.auth(self.reg_token)
        response = self.client.post(
            "/api/assignments/",
            self._payload(
                self.prof.id,
                subject_id,
                section_id,
                [{"mode": "sync", "duration_slots": 0}],
            ),
            format="json",
        )
        self.assertEqual(response.status_code, 400)

    def test_empty_meetings_rejected(self):
        subject_id, section_id = self._seed_ids()
        self.auth(self.reg_token)
        response = self.client.post(
            "/api/assignments/",
            self._payload(self.prof.id, subject_id, section_id, []),
            format="json",
        )
        self.assertEqual(response.status_code, 400)

    def test_all_async_meetings_accepted(self):
        subject_id, section_id = self._seed_ids()
        self.auth(self.reg_token)
        response = self.client.post(
            "/api/assignments/",
            self._payload(
                self.prof.id,
                subject_id,
                section_id,
                [{"mode": "async"}, {"mode": "async"}],
            ),
            format="json",
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual([m["mode"] for m in response.data["meetings"]], ["async", "async"])

    def test_sync_plus_async_accepted(self):
        subject_id, section_id = self._seed_ids()
        self.auth(self.reg_token)
        response = self.client.post(
            "/api/assignments/",
            self._payload(
                self.prof.id,
                subject_id,
                section_id,
                [{"mode": "sync"}, {"mode": "async"}],
            ),
            format="json",
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(len(response.data["meetings"]), 2)

    def test_lab_satisfies_sync_requirement(self):
        subject_id, section_id = self._seed_ids()
        self.auth(self.reg_token)
        response = self.client.post(
            "/api/assignments/",
            self._payload(
                self.prof.id,
                subject_id,
                section_id,
                [{"mode": "async"}, {"mode": "lab"}],
            ),
            format="json",
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(len(response.data["meetings"]), 2)

    def test_update_omitting_meetings_allows_all_async(self):
        subject_id, section_id = self._seed_ids()
        other_section = Section.objects.create(name="BSIT-3B", headcount=25)
        assignment = make_assignment(self.prof, Subject.objects.get(pk=subject_id), Section.objects.get(pk=section_id), [("async", 1), ("async", 1)])
        self.auth(self.reg_token)
        response = self.client.patch(
            f"/api/assignments/{assignment.pk}/",
            {"section": other_section.pk},
            format="json",
        )
        self.assertEqual(response.status_code, 200)

    def test_assignment_response_includes_section_headcount(self):
        subject_id, section_id = self._seed_ids()
        self.auth(self.reg_token)
        response = self.client.post(
            "/api/assignments/",
            self._payload(self.prof.id, subject_id, section_id, [{"mode": "sync"}]),
            format="json",
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["section_headcount"], 30)

    def test_rejects_non_curriculum_subject_when_section_has_curriculum(self):
        subject_a = Subject.objects.create(code="CC101", title="Intro", units=3)
        subject_b = Subject.objects.create(code="CC102", title="Non-Curriculum", units=3)
        term = AcademicTerm.objects.create(
            year=2026,
            semester=1,
            start_date="2026-08-01",
            end_date="2026-12-20",
            is_active=True,
        )
        section_with_curr = Section.objects.create(
            name="BSIT-1A", headcount=30, term=term
        )
        SectionSubject.objects.create(
            section=section_with_curr, subject=subject_a, term=term
        )
        section_without_curr = Section.objects.create(
            name="BSIT-1B", headcount=30, term=term
        )
        self.auth(self.reg_token)

        rejected = self.client.post(
            "/api/assignments/",
            self._payload(
                self.prof.id, subject_b.id, section_with_curr.id, [{"mode": "sync"}]
            ),
            format="json",
        )
        self.assertEqual(rejected.status_code, 400)
        self.assertIn("subject", rejected.data)

        accepted = self.client.post(
            "/api/assignments/",
            self._payload(
                self.prof.id, subject_a.id, section_with_curr.id, [{"mode": "sync"}]
            ),
            format="json",
        )
        self.assertEqual(accepted.status_code, 201)

        fallback_accepted = self.client.post(
            "/api/assignments/",
            self._payload(
                self.prof.id, subject_b.id, section_without_curr.id, [{"mode": "sync"}]
            ),
            format="json",
        )
        self.assertEqual(fallback_accepted.status_code, 201)

    def test_dept_head_can_assign_servicing_faculty_to_own_section(self):
        cs_dept = Department.objects.create(name="Department of Computer Studies")
        math_dept = Department.objects.create(name="Math & Natural Sciences")
        cs_head_user = User.objects.create_user(username="cs_head_gned", password="p")
        cs_head_prof = Professors.objects.create(user=cs_head_user, department=cs_dept)
        cs_dept.head = cs_head_user
        cs_dept.save(update_fields=["head"])

        math_user1 = User.objects.create_user(
            username="math_prof1", password="p", first_name="Maria", last_name="Cruz"
        )
        math_prof1 = Professors.objects.create(user=math_user1, department=math_dept)
        math_user2 = User.objects.create_user(
            username="math_prof2", password="p", first_name="Jose", last_name="Reyes"
        )
        math_prof2 = Professors.objects.create(user=math_user2, department=math_dept)

        gned_subj = Subject.objects.create(
            code="GNED 03", title="Mathematics in the Modern World", units=3
        )
        cs_core = Subject.objects.create(
            code="COSC 55", title="Discrete Structures", units=3
        )
        ProfessorSubject.objects.create(
            professor=math_prof1, subject=gned_subj, is_preferred=True
        )
        ProfessorSubject.objects.create(professor=cs_head_prof, subject=cs_core)

        term = AcademicTerm.objects.create(
            year=2026,
            semester=1,
            start_date="2026-08-01",
            end_date="2026-12-20",
            is_active=True,
        )
        cs_section = Section.objects.create(
            name="BSCS 1-A", headcount=35, program="BSCS", term=term
        )
        SectionSubject.objects.create(section=cs_section, subject=gned_subj, term=term)
        SectionSubject.objects.create(section=cs_section, subject=cs_core, term=term)

        hm_dept = Department.objects.create(name="Department of Hospitality Management")
        hm_section = Section.objects.create(
            name="BSHM 1-A", headcount=35, program="BSHM", term=term
        )
        hm_user = User.objects.create_user(username="hm_other", password="p")
        hm_prof = Professors.objects.create(user=hm_user, department=hm_dept)

        self.auth(Token.objects.create(user=cs_head_user))

        # Candidate list for GNED 03 returns Math servicing faculty with flags.
        cand_resp = self.client.get(
            f"/api/profs/?department={cs_dept.id}&subject={gned_subj.id}&term={term.id}"
        )
        self.assertEqual(cand_resp.status_code, 200, cand_resp.data)
        cand_rows = (
            cand_resp.data["results"]
            if isinstance(cand_resp.data, dict) and "results" in cand_resp.data
            else cand_resp.data
        )
        by_id = {row["id"]: row for row in cand_rows}
        self.assertIn(math_prof1.id, by_id)
        self.assertIn(math_prof2.id, by_id)
        self.assertTrue(by_id[math_prof1.id]["is_qualified_for_subject"])
        self.assertTrue(by_id[math_prof1.id]["is_preferred_for_subject"])
        self.assertTrue(by_id[math_prof1.id]["is_servicing_department"])
        self.assertTrue(by_id[math_prof2.id]["is_servicing_department"])

        # Department head can assign qualified or servicing-dept Math faculty to BSCS 1-A.
        create_resp = self.client.post(
            "/api/assignments/",
            self._payload(math_prof1.id, gned_subj.id, cs_section.id, [{"mode": "sync", "duration_slots": 3}]),
            format="json",
        )
        self.assertEqual(create_resp.status_code, 201, create_resp.data)
        assign_id = create_resp.data["id"]

        # Servicing assignment appears in the department head's /api/assignments/ list.
        list_resp = self.client.get(f"/api/assignments/?term={term.id}")
        self.assertEqual(list_resp.status_code, 200)
        list_rows = (
            list_resp.data["results"]
            if isinstance(list_resp.data, dict) and "results" in list_resp.data
            else list_resp.data
        )
        self.assertIn(assign_id, [row["id"] for row in list_rows])

        # Department head can reassign to another Math servicing prof and toggle modality.
        patch_resp = self.client.patch(
            f"/api/assignments/{assign_id}/",
            {"prof": math_prof2.id},
            format="json",
        )
        self.assertEqual(patch_resp.status_code, 200, patch_resp.data)

        mod_resp = self.client.patch(
            f"/api/assignments/{assign_id}/modality/",
            {"mode": "async"},
            format="json",
        )
        self.assertEqual(mod_resp.status_code, 200, mod_resp.data)

        # Unqualified foreign prof on core DCS subject & foreign section still blocked.
        bad_core = self.client.post(
            "/api/assignments/",
            self._payload(hm_prof.id, cs_core.id, cs_section.id, [{"mode": "sync"}]),
            format="json",
        )
        self.assertEqual(bad_core.status_code, 400)

        bad_sec = self.client.post(
            "/api/assignments/",
            self._payload(math_prof1.id, gned_subj.id, hm_section.id, [{"mode": "sync"}]),
            format="json",
        )
        self.assertEqual(bad_sec.status_code, 400)

        del_resp = self.client.delete(f"/api/assignments/{assign_id}/")
        self.assertEqual(del_resp.status_code, 204)


class ProfessorMyAssignmentsTests(ApiTestCase):
    def test_returns_section_headcount(self):
        subject = Subject.objects.create(code="CC101", title="Intro", units=3)
        section = Section.objects.create(name="BSIT-3A", headcount=37)
        make_assignment(self.prof, subject, section, [("sync", 1)])

        self.auth(self.prof_token)
        response = self.client.get("/api/professor/me/assignments/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data[0]["section_headcount"], 37)
        self.assertEqual(response.data[0]["section_name"], "BSIT-3A")


class ScheduleViewTests(ApiTestCase):
    def _seed_and_generate(self):
        term = AcademicTerm.objects.create(
            year=2026, semester=1, is_active=True,
            start_date=date(2026, 8, 1), end_date=date(2026, 12, 15),
        )
        subject = Subject.objects.create(code="CC101", title="Intro", units=3)
        section = Section.objects.create(name="BSIT-3A", headcount=30)
        Room.objects.create(name="R101", capacity=40)
        make_assignment(self.prof, subject, section, [("sync", 1)], term=term)
        AvailabilityWindow.objects.create(
            prof=self.prof, day=0, start_time=time(8, 0), end_time=time(17, 0)
        )
        self.auth(self.reg_token)
        response = self.client.post("/api/schedules/generate", {"algorithm": "greedy"})
        return response.data["run_id"]

    def test_prof_sees_only_own_classes(self):
        run_id = self._seed_and_generate()

        other_user = User.objects.create_user(username="prof2", password="pass12345")
        other = Professors.objects.create(user=other_user, department=self.dept)

        self.auth(Token.objects.create(user=other_user))
        response = self.client.get(f"/api/schedules/runs/{run_id}/classes")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data), 0)

    def test_my_endpoint_returns_own_schedule(self):
        self._seed_and_generate()
        self.auth(self.prof_token)
        response = self.client.get("/api/schedules/my")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]["prof_id"], self.prof.id)

    def test_runs_list_requires_registrar(self):
        self._seed_and_generate()
        self.auth(self.prof_token)
        response = self.client.get("/api/schedules/runs")
        self.assertEqual(response.status_code, 403)

    def test_classes_filter_rejects_non_integer(self):
        run_id = self._seed_and_generate()
        self.auth(self.reg_token)
        response = self.client.get(f"/api/schedules/runs/{run_id}/classes?prof=abc")
        self.assertEqual(response.status_code, 400)
        response = self.client.get(f"/api/schedules/runs/{run_id}/classes?day=abc")
        self.assertEqual(response.status_code, 400)

    def test_classes_include_end_time(self):
        run_id = self._seed_and_generate()
        self.auth(self.reg_token)
        response = self.client.get(f"/api/schedules/runs/{run_id}/classes")
        self.assertEqual(response.status_code, 200)
        for klass in response.data:
            self.assertIn("end_time", klass)
            start = datetime.strptime(klass["start_time"], "%H:%M:%S").time()
            expected_end = (
                datetime.combine(datetime.today(), start)
                + timedelta(hours=klass["duration_slots"])
            ).time()
            actual_end = datetime.strptime(klass["end_time"], "%H:%M:%S").time()
            self.assertEqual(actual_end, expected_end)


class FullScheduleFlowTests(ApiTestCase):
    """End-to-end: login -> catalog -> load -> generate -> read, over real HTTP."""

    def setUp(self):
        super().setUp()
        self.term = AcademicTerm.objects.create(
            year=2026, semester=1, is_active=True,
            start_date=date(2026, 8, 1), end_date=date(2026, 12, 15),
        )

    def _login(self, username, password):
        response = self.client.post(
            "/api/auth/jwt/login/",
            {"email": f"{username}@example.com", "password": password},
        )
        self.assertEqual(response.status_code, 200)
        token = response.data["access"]
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
        return token

    def _post(self, url, payload, expected=201):
        response = self.client.post(url, payload, format="json")
        self.assertEqual(response.status_code, expected, response.data)
        return response.data

    def _seed(self):
        self._login("reg", "pass12345")

        subj1 = self._post(
            "/api/subjects/", {"code": "CS101", "title": "Algorithms", "units": 3}
        )
        subj2 = self._post(
            "/api/subjects/", {"code": "CS102", "title": "Databases", "units": 3}
        )
        sec1 = self._post(
            "/api/sections/", {"name": "BSIT-3A", "headcount": 30, "term": self.term.id}
        )
        sec2 = self._post(
            "/api/sections/", {"name": "BSIT-3B", "headcount": 25, "term": self.term.id}
        )
        it_dept = self._post("/api/departments/", {"name": "IT"})
        room1 = self._post("/api/rooms/", {"name": "R201", "capacity": 40})
        room2 = self._post(
            "/api/rooms/", {"name": "R202", "capacity": 40, "department": it_dept["id"]}
        )

        prof2_user = User.objects.create_user(
            username="e2eprof2", email="e2eprof2@example.com", password="pass12345"
        )
        prof2 = self._post(
            "/api/profs/", {"user": prof2_user.id, "department": it_dept["id"]}
        )
        self._post(
            "/api/assignments/",
            {
                "prof": self.prof.id,
                "subject": subj1["id"],
                "section": sec1["id"],
                "meetings": [{"mode": "sync"}, {"mode": "async"}],
            },
        )
        self._post(
            "/api/assignments/",
            {
                "prof": prof2["id"],
                "subject": subj2["id"],
                "section": sec2["id"],
                "meetings": [{"mode": "sync"}, {"mode": "async"}],
            },
        )

        for prof_id in (self.prof.id, prof2["id"]):
            for day in range(5):
                self._post(
                    "/api/availability-windows/",
                    {
                        "prof": prof_id,
                        "day": day,
                        "start_time": "07:00:00",
                        "end_time": "19:00:00",
                        "is_preferred": True,
                    },
                )

        return prof2

    def test_full_schedule_creation_flow(self):
        prof2 = self._seed()

        metrics = {}
        for algorithm in ["greedy", "min_conflicts", "backtracking"]:
            result = self._post(
                "/api/schedules/generate", {"algorithm": algorithm}
            )
            self.assertTrue(result["feasible"], result)
            self.assertEqual(result["status"], ScheduleRun.Status.FEASIBLE)
            metrics[algorithm] = result

        for algorithm, result in metrics.items():
            self.assertIn(algorithm, ["greedy", "min_conflicts", "backtracking"])

        self._login("e2eprof2", "pass12345")
        response = self.client.get("/api/schedules/my")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data), 2)
        self.assertTrue(all(c["prof_id"] == prof2["id"] for c in response.data))


class AssignmentTermFilterTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        from datetime import date
        self.term1 = AcademicTerm.objects.create(
            year=2026, semester=1, is_active=True,
            start_date=date(2026, 8, 1), end_date=date(2026, 12, 15)
        )
        self.term2 = AcademicTerm.objects.create(
            year=2025, semester=2, is_active=False,
            start_date=date(2025, 8, 1), end_date=date(2025, 12, 15)
        )
        self.auth(self.reg_token)

    def test_assignments_default_to_active_term(self):
        from catalog.models import Section, Subject
        subj = Subject.objects.create(code="CS101", title="Intro", units=3)
        sec1 = Section.objects.create(name="BSIT-1A", headcount=30, term=self.term1)
        sec2 = Section.objects.create(name="BSIT-1B", headcount=30, term=self.term2)
        a1 = Assignment.objects.create(
            prof=self.prof, subject=subj, section=sec1, term=self.term1
        )
        a2 = Assignment.objects.create(
            prof=self.prof, subject=subj, section=sec2, term=self.term2
        )

        response = self.client.get("/api/assignments/")
        self.assertEqual(response.status_code, 200)
        ids = {a["id"] for a in response.data["results"]}
        self.assertIn(a1.id, ids)
        self.assertNotIn(a2.id, ids)

    def test_assignments_filter_by_term_param(self):
        from catalog.models import Section, Subject
        subj = Subject.objects.create(code="CS101", title="Intro", units=3)
        sec1 = Section.objects.create(name="BSIT-1A", headcount=30, term=self.term1)
        sec2 = Section.objects.create(name="BSIT-1B", headcount=30, term=self.term2)
        a1 = Assignment.objects.create(
            prof=self.prof, subject=subj, section=sec1, term=self.term1
        )
        a2 = Assignment.objects.create(
            prof=self.prof, subject=subj, section=sec2, term=self.term2
        )

        response = self.client.get(f"/api/assignments/?term={self.term2.id}")
        self.assertEqual(response.status_code, 200)
        ids = {a["id"] for a in response.data["results"]}
        self.assertIn(a2.id, ids)
        self.assertNotIn(a1.id, ids)


class DashboardTermFilterTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        from datetime import date
        self.term1 = AcademicTerm.objects.create(
            year=2026, semester=1, is_active=True,
            start_date=date(2026, 8, 1), end_date=date(2026, 12, 15)
        )
        self.term2 = AcademicTerm.objects.create(
            year=2025, semester=2, is_active=False,
            start_date=date(2025, 8, 1), end_date=date(2025, 12, 15)
        )
        self.auth(self.reg_token)

    def test_dashboard_defaults_to_active_term(self):
        from catalog.models import Section, Subject
        subj = Subject.objects.create(code="CS101", title="Intro", units=3)
        sec1 = Section.objects.create(name="BSIT-1A", headcount=30, term=self.term1)
        sec2 = Section.objects.create(name="BSIT-1B", headcount=30, term=self.term2)
        Assignment.objects.create(
            prof=self.prof, subject=subj, section=sec1, term=self.term1
        )
        Assignment.objects.create(
            prof=self.prof, subject=subj, section=sec2, term=self.term2
        )

        response = self.client.get("/api/admin/dashboard/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["active_term"]["id"], self.term1.id)
        self.assertEqual(response.data["counts"]["assignments"], 1)

    def test_dashboard_filters_by_term_param(self):
        from catalog.models import Section, Subject
        subj = Subject.objects.create(code="CS101", title="Intro", units=3)
        sec1 = Section.objects.create(name="BSIT-1A", headcount=30, term=self.term1)
        sec2 = Section.objects.create(name="BSIT-1B", headcount=30, term=self.term2)
        Assignment.objects.create(
            prof=self.prof, subject=subj, section=sec1, term=self.term1
        )
        Assignment.objects.create(
            prof=self.prof, subject=subj, section=sec2, term=self.term2
        )

        response = self.client.get(f"/api/admin/dashboard/?term={self.term2.id}")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["active_term"]["id"], self.term2.id)
        self.assertEqual(response.data["counts"]["assignments"], 1)


class ProfessorsTermFilterTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        from datetime import date
        self.term1 = AcademicTerm.objects.create(
            year=2026, semester=1, is_active=True,
            start_date=date(2026, 8, 1), end_date=date(2026, 12, 15)
        )
        self.term2 = AcademicTerm.objects.create(
            year=2025, semester=2, is_active=False,
            start_date=date(2025, 8, 1), end_date=date(2025, 12, 15)
        )
        self.auth(self.reg_token)

    def test_professors_default_to_active_term(self):
        from catalog.models import Section, Subject
        subj = Subject.objects.create(code="CS101", title="Intro", units=3)
        sec1 = Section.objects.create(name="BSIT-1A", headcount=30, term=self.term1)
        sec2 = Section.objects.create(name="BSIT-1B", headcount=30, term=self.term2)
        prof2_user = User.objects.create_user(username="prof2", password="pass12345")
        prof2 = Professors.objects.create(user=prof2_user, department=self.dept)
        Assignment.objects.create(
            prof=self.prof, subject=subj, section=sec1, term=self.term1
        )
        Assignment.objects.create(
            prof=prof2, subject=subj, section=sec2, term=self.term2
        )

        response = self.client.get("/api/profs/")
        self.assertEqual(response.status_code, 200)
        ids = {p["id"] for p in response.data["results"]}
        self.assertIn(self.prof.id, ids)
        self.assertNotIn(prof2.id, ids)

    def test_professors_filter_by_term_param(self):
        from catalog.models import Section, Subject
        subj = Subject.objects.create(code="CS101", title="Intro", units=3)
        sec1 = Section.objects.create(name="BSIT-1A", headcount=30, term=self.term1)
        sec2 = Section.objects.create(name="BSIT-1B", headcount=30, term=self.term2)
        prof2_user = User.objects.create_user(username="prof2b", password="pass12345")
        prof2 = Professors.objects.create(user=prof2_user, department=self.dept)
        Assignment.objects.create(
            prof=self.prof, subject=subj, section=sec1, term=self.term1
        )
        Assignment.objects.create(
            prof=prof2, subject=subj, section=sec2, term=self.term2
        )

        response = self.client.get(f"/api/profs/?term={self.term2.id}")
        self.assertEqual(response.status_code, 200)
        ids = {p["id"] for p in response.data["results"]}
        self.assertIn(prof2.id, ids)
        self.assertNotIn(self.prof.id, ids)


class ScheduleRunDeleteClearApiTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.term = AcademicTerm.objects.create(
            year=2026,
            semester=1,
            is_active=True,
            start_date=date(2026, 8, 1),
            end_date=date(2026, 12, 15),
        )
        self.draft_run = ScheduleRun.objects.create(
            algorithm="greedy",
            status="feasible",
            runtime_ms=120.0,
            term=self.term,
            published=False,
        )
        self.failed_run = ScheduleRun.objects.create(
            algorithm="min_conflicts",
            status="infeasible",
            runtime_ms=250.0,
            term=self.term,
            published=False,
        )
        self.published_run = ScheduleRun.objects.create(
            algorithm="greedy",
            status="feasible",
            runtime_ms=100.0,
            term=self.term,
            published=True,
        )

    def test_registrar_can_delete_unpublished_run(self):
        self.auth(self.reg_token)
        response = self.client.delete(f"/api/schedules/runs/{self.draft_run.id}/")
        self.assertEqual(response.status_code, 204)
        self.assertFalse(ScheduleRun.objects.filter(pk=self.draft_run.id).exists())

    def test_registrar_cannot_delete_published_run(self):
        self.auth(self.reg_token)
        response = self.client.delete(f"/api/schedules/runs/{self.published_run.id}/")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.data.get("detail"),
            "Cannot delete the active published schedule run.",
        )
        self.assertTrue(ScheduleRun.objects.filter(pk=self.published_run.id).exists())

    def test_registrar_can_clear_unpublished_runs_only(self):
        self.auth(self.reg_token)
        response = self.client.delete("/api/schedules/runs/clear/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data.get("deleted"), 2)
        self.assertFalse(ScheduleRun.objects.filter(published=False).exists())
        self.assertTrue(ScheduleRun.objects.filter(pk=self.published_run.id).exists())

    def test_publish_demotes_older_published_runs_same_term(self):
        other_term = AcademicTerm.objects.create(
            year=2025,
            semester=2,
            is_active=False,
            start_date=date(2025, 8, 1),
            end_date=date(2025, 12, 15),
        )
        other_term_pub = ScheduleRun.objects.create(
            algorithm="greedy",
            status="feasible",
            runtime_ms=90.0,
            term=other_term,
            published=True,
        )
        self.auth(self.reg_token)
        response = self.client.patch(
            f"/api/admin/schedules/runs/{self.draft_run.id}/publish/",
            {"published": True},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.draft_run.refresh_from_db()
        self.published_run.refresh_from_db()
        other_term_pub.refresh_from_db()
        self.assertTrue(self.draft_run.published)
        self.assertFalse(self.published_run.published)
        self.assertTrue(other_term_pub.published)

    def test_superseded_published_run_can_be_deleted_and_cleared(self):
        newer_published = ScheduleRun.objects.create(
            algorithm="greedy",
            status="feasible",
            runtime_ms=110.0,
            term=self.term,
            published=True,
        )
        self.auth(self.reg_token)
        # Superseded older published run can be deleted individually
        del_resp = self.client.delete(f"/api/schedules/runs/{self.published_run.id}/")
        self.assertEqual(del_resp.status_code, 204)
        self.assertFalse(ScheduleRun.objects.filter(pk=self.published_run.id).exists())
        # Recreate superseded historical published run and test bulk clear preserves active run
        superseded = ScheduleRun.objects.create(
            algorithm="greedy",
            status="feasible",
            runtime_ms=95.0,
            term=self.term,
            published=True,
        )
        ScheduleRun.objects.filter(pk=superseded.id).update(
            created_at=newer_published.created_at - timedelta(days=1)
        )
        clear_resp = self.client.delete("/api/schedules/runs/clear/")
        self.assertEqual(clear_resp.status_code, 200)
        self.assertFalse(ScheduleRun.objects.filter(pk=superseded.id).exists())
        self.assertTrue(ScheduleRun.objects.filter(pk=newer_published.id).exists())

    def test_non_registrar_forbidden_from_deleting_or_clearing_runs(self):
        self.auth(self.prof_token)
        single = self.client.delete(f"/api/schedules/runs/{self.draft_run.id}/")
        bulk = self.client.delete("/api/schedules/runs/clear/")
        self.assertEqual(single.status_code, 403)
        self.assertEqual(bulk.status_code, 403)
