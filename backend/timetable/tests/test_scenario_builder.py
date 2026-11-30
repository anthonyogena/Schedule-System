from datetime import time

from django.contrib.auth.models import User
from django.test import TestCase

from catalog.models import Department, Room, Section, Subject
from timetable.engines import run
from timetable.models import AcademicTerm
from timetable.scenario_builder import (
    build_scenario,
    build_scenario_from_published_preferences,
)
from users.models import Professors


class ScenarioBuilderTests(TestCase):
    def setUp(self):
        # Create active academic term
        self.term = AcademicTerm.objects.create(
            year=2024, semester=1, start_date="2024-08-01", end_date="2024-12-20", is_active=True
        )
        
        self.prof = Professors.objects.create(
            user=User.objects.create_user(username="prof1", password="pass12345")
        )
        self.subject = Subject.objects.create(code="CC101", title="Intro")
        self.section = Section.objects.create(name="BSIT-3A", headcount=30, term=self.term)
        Room.objects.create(name="R201", capacity=40)

    def _assignment(self, spec):
        from timetable.models import Assignment, MeetingSlot

        assignment = Assignment.objects.create(
            prof=self.prof,
            subject=self.subject,
            section=self.section,
            term=self.term,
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

    def test_build_and_solve_feasible_scenario(self):
        from timetable.models import AvailabilityWindow

        self._assignment([("sync", 1), ("sync", 1)])
        for day in range(5):
            AvailabilityWindow.objects.create(
                prof=self.prof,
                day=day,
                start_time=time(8, 0),
                end_time=time(17, 0),
            )

        scenario = build_scenario()
        self.assertEqual(len(scenario.meetings), 2)
        self.assertEqual(scenario.meetings[0].section_headcount, 30)

        result = run("greedy", scenario)
        self.assertTrue(result.feasible, result.violations)
        self.assertEqual(len(result.classes), 2)

    def test_departments_carried_into_scenario(self):
        from timetable.models import AvailabilityWindow

        dept = Department.objects.create(name="CS")
        self.prof.department = dept
        self.prof.save(update_fields=["department"])
        Room.objects.create(name="R202", capacity=40, department=dept)
        self._assignment([("sync", 1)])
        AvailabilityWindow.objects.create(
            prof=self.prof, day=0, start_time=time(8, 0), end_time=time(17, 0)
        )

        scenario = build_scenario()
        self.assertEqual(scenario.meetings[0].department, "CS")
        cs_rooms = [r for r in scenario.rooms if r.name == "R202"]
        self.assertEqual(cs_rooms[0].department, "CS")

    def test_slot_modes_and_durations_carried_into_meetings(self):
        from timetable.models import AvailabilityWindow

        self._assignment([("sync", 1), ("async", 1), ("lab", 3)])
        AvailabilityWindow.objects.create(
            prof=self.prof, day=0, start_time=time(8, 0), end_time=time(17, 0)
        )

        scenario = build_scenario()
        self.assertEqual(len(scenario.meetings), 3)
        self.assertEqual(scenario.meetings[0].duration_slots, 1)
        self.assertEqual(scenario.meetings[0].mode, "sync")
        self.assertEqual(scenario.meetings[1].mode, "async")
        self.assertEqual(scenario.meetings[2].duration_slots, 3)
        self.assertEqual(scenario.meetings[2].mode, "lab")

    def test_room_type_inferred_from_database_name(self):
        Room.objects.create(name="CS Computer Laboratory 1", capacity=40)
        Room.objects.create(name="CS Lecture Room 1", capacity=40)
        Room.objects.create(name="R203", capacity=40)

        scenario = build_scenario()
        room_types = {room.name: room.room_type for room in scenario.rooms}

        self.assertEqual(room_types["CS Computer Laboratory 1"], "laboratory")
        self.assertEqual(room_types["CS Lecture Room 1"], "lecture")
        self.assertEqual(room_types["R203"], "general")

    def test_lab_meeting_is_unplaced_without_laboratory_room(self):
        from timetable.models import AvailabilityWindow

        self._assignment([("lab", 3)])
        for day in range(5):
            AvailabilityWindow.objects.create(
                prof=self.prof,
                day=day,
                start_time=time(8, 0),
                end_time=time(17, 0),
            )

        scenario = build_scenario()
        result = run("greedy", scenario)

        # R201 is a general room; lab meetings never fall back to it.
        self.assertFalse(result.feasible)
        self.assertEqual(len(result.classes), 0)
        self.assertTrue(result.unplaced)

    def test_lab_meeting_is_placed_when_laboratory_room_exists(self):
        from timetable.models import AvailabilityWindow

        Room.objects.create(name="CS Computer Laboratory 1", capacity=40)
        self._assignment([("lab", 3)])
        for day in range(5):
            AvailabilityWindow.objects.create(
                prof=self.prof,
                day=day,
                start_time=time(8, 0),
                end_time=time(17, 0),
            )

        scenario = build_scenario()
        result = run("greedy", scenario)

        self.assertTrue(result.feasible, result.violations)
        lab_room = next(r for r in scenario.rooms if r.name == "CS Computer Laboratory 1")
        self.assertEqual(result.classes[0].room_id, lab_room.id)

    def test_asynchronous_modality_skips_room_but_keeps_hours(self):
        from catalog.models import ProfessorSubject
        from timetable.models import Assignment, AvailabilityWindow
        from users.models import ProfessorPreference

        # Availability is keyed off assignments, so the professor needs one.
        Assignment.objects.create(
            prof=self.prof,
            subject=self.subject,
            section=self.section,
            term=self.term,
        )
        AvailabilityWindow.objects.create(
            prof=self.prof, day=0, start_time=time(8, 0), end_time=time(17, 0)
        )
        ProfessorSubject.objects.create(
            professor=self.prof,
            subject=self.subject,
            modality=ProfessorSubject.Modality.ASYNCHRONOUS,
        )
        ProfessorPreference.objects.create(
            professor=self.prof,
            subject=self.subject,
            section=self.section,
            term=self.term,
            status="published",
            meetings=[
                {"mode": "sync", "duration_slots": 2, "preferred_days": [0]}
            ],
        )

        scenario = build_scenario_from_published_preferences(self.term)
        self.assertEqual(len(scenario.meetings), 1)
        self.assertEqual(scenario.meetings[0].mode, "async")
        self.assertEqual(scenario.meetings[0].duration_slots, 2)

        result = run("greedy", scenario)
        self.assertTrue(result.feasible, result.violations)
        self.assertEqual(len(result.classes), 1)
        self.assertIsNone(result.classes[0].room_id)
        self.assertEqual(result.classes[0].duration_slots, 2)
