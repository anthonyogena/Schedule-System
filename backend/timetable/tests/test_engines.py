from unittest.mock import patch

from django.test import SimpleTestCase

from timetable.engines import run
from timetable.engines.constraints import hard_violations
from timetable.engines.backtracking import backtracking
from timetable.engines.min_conflicts import _conflicted_meetings
from timetable.engines.scenario import (
    Availability,
    Meeting,
    Placement,
    RoomRef,
    Scenario,
    room_type_from_name,
)
from timetable.engines.scoring import soft_score
from timetable.engines.slots import _daily_used, legal_rooms


def _meeting(
    mid,
    prof_id,
    duration=1,
    section_id=1,
    headcount=20,
    subject="CC101",
    department="",
    mode="",
):
    return Meeting(
        meeting_id=mid,
        assignment_id=mid,
        prof_id=prof_id,
        prof_label=f"Prof{prof_id}",
        subject_label=subject,
        section_id=section_id,
        section_name=f"SEC{section_id}",
        section_headcount=headcount,
        duration_slots=duration,
        department=department,
        mode=mode,
    )


def _room(rid, capacity=30, department="", name=None, room_type=""):
    return RoomRef(
        id=rid,
        name=name or f"R{rid}",
        capacity=capacity,
        department=department,
        room_type=room_type,
    )


def _loose_scenario():
    rooms = [_room(1, 40), _room(2, 40)]
    meetings = [
        _meeting(1, prof_id=1, section_id=1),
        _meeting(2, prof_id=1, section_id=2),
        _meeting(3, prof_id=2, section_id=1),
        _meeting(4, prof_id=2, section_id=2),
    ]
    availability = []
    for prof_id in (1, 2):
        for day in range(5):
            availability.append(
                Availability(prof_id=prof_id, day=day, start=8 * 60, end=17 * 60)
            )
    return Scenario(rooms=rooms, meetings=meetings, availability=availability)


def _trap_scenario():
    """List-coloring trap: greedy fails, backtracking succeeds.

    Three meetings share one section (so they all collide), but each prof has
    different availability. Greedy fills the earliest slots and strands the
    third meeting; CSP revisits and finds the spread-out solution.
    """
    rooms = [_room(1, 30)]
    meetings = [
        _meeting(1, prof_id=1, section_id=1),
        _meeting(2, prof_id=2, section_id=1),
        _meeting(3, prof_id=3, section_id=1),
    ]
    availability = [
        Availability(prof_id=1, day=0, start=8 * 60, end=9 * 60),
        Availability(prof_id=1, day=0, start=10 * 60, end=11 * 60),
        Availability(prof_id=2, day=0, start=8 * 60, end=10 * 60),
        Availability(prof_id=3, day=0, start=8 * 60, end=10 * 60),
    ]
    return Scenario(rooms=rooms, meetings=meetings, availability=availability)


def _dense_three_hour_scenario():
    """3h blocks with max_consecutive=5: two adjacent blocks are a 6h run.

    The cap forces a 1h gap between a professor's 3h meetings, so a schedule
    that packs them back-to-back must be rejected, not persisted.
    """
    rooms = [_room(rid, 40) for rid in (1, 2, 3)]
    meetings = []
    mid = 1
    for prof_id in (1, 2, 3, 4):
        for section_id in (1, 2):
            meetings.append(
                _meeting(mid, prof_id=prof_id, section_id=section_id, duration=3)
            )
            mid += 1
    availability = [
        Availability(prof_id=prof_id, day=day, start=7 * 60, end=19 * 60)
        for prof_id in (1, 2, 3, 4)
        for day in range(5)
    ]
    return Scenario(
        rooms=rooms,
        meetings=meetings,
        availability=availability,
        prof_daily_hours={prof_id: 10 for prof_id in (1, 2, 3, 4)},
        prof_max_consecutive={prof_id: 5 for prof_id in (1, 2, 3, 4)},
    )


class GreedyEngineTests(SimpleTestCase):
    def test_greedy_places_everything_on_loose_scenario(self):
        scenario = _loose_scenario()
        result = run("greedy", scenario)
        self.assertTrue(result.feasible, result.violations)
        self.assertEqual(len(result.classes), 4)
        self.assertFalse(result.violations)

    def test_greedy_misses_trap_solution(self):
        scenario = _trap_scenario()
        result = run("greedy", scenario)
        self.assertFalse(result.feasible)
        self.assertTrue(result.unplaced)


class BacktrackingEngineTests(SimpleTestCase):
    def test_backtracking_solves_loose_scenario(self):
        scenario = _loose_scenario()
        result = run("backtracking", scenario)
        self.assertTrue(result.feasible, result.violations)

    def test_backtracking_solves_trap_greedy_misses(self):
        scenario = _trap_scenario()
        result = run("backtracking", scenario)
        self.assertTrue(result.feasible, result.violations)
        self.assertEqual(len(result.classes), 3)

    def test_best_partial_is_one_coherent_branch(self):
        meetings = [_meeting(mid, prof_id=mid, section_id=mid) for mid in range(1, 5)]
        scenario = Scenario(rooms=[_room(1)], meetings=meetings)

        def candidates(_scenario, placed, meeting):
            first = placed.get(1)
            if first is None:
                return [(0, 0), (0, 60)] if meeting.meeting_id == 1 else [(0, 0)] * 3
            if first.start == 0:
                if meeting.meeting_id == 2:
                    return [(0, 120)]
                if 2 in placed and meeting.meeting_id == 3:
                    return []
                return [(0, 0)] * 2
            if meeting.meeting_id == 3:
                return [(0, 180)]
            if 3 in placed and meeting.meeting_id == 4:
                return [(0, 240)]
            if 4 in placed and meeting.meeting_id == 2:
                return []
            return [(0, 0)] * 2

        with patch("timetable.engines.backtracking._candidates", side_effect=candidates), patch(
            "timetable.engines.backtracking.free_rooms", return_value=[scenario.rooms[0]]
        ):
            partial = backtracking(scenario)

        self.assertEqual(set(partial), {1, 3, 4})


class MinConflictsEngineTests(SimpleTestCase):
    def test_min_conflicts_reaches_feasible_on_loose_scenario(self):
        scenario = _loose_scenario()
        result = run("min_conflicts", scenario, seed=0)
        self.assertTrue(result.feasible, result.violations)

    def test_consecutive_limit_keeps_search_conflicted(self):
        meetings = [
            _meeting(mid, prof_id=1, section_id=mid) for mid in range(1, 6)
        ]
        scenario = Scenario(
            rooms=[_room(1)],
            meetings=meetings,
            availability=[Availability(prof_id=1, day=0, start=7 * 60, end=19 * 60)],
        )
        placed = {
            mid: Placement(
                meeting_id=mid, day=0, start=(6 + mid) * 60, room_id=1
            )
            for mid in range(1, 6)
        }
        self.assertTrue(_conflicted_meetings(scenario, placed))

    def test_min_conflicts_leaves_double_booked_meeting_unplaced(self):
        # One professor, one 1-hour window, one room: only one meeting can fit.
        meetings = [
            _meeting(1, prof_id=1, section_id=1),
            _meeting(2, prof_id=1, section_id=2),
        ]
        scenario = Scenario(
            rooms=[_room(1)],
            meetings=meetings,
            availability=[Availability(prof_id=1, day=0, start=8 * 60, end=9 * 60)],
        )
        result = run("min_conflicts", scenario, seed=0)

        self.assertFalse(any("double-booked" in v for v in result.violations))
        self.assertTrue(result.unplaced)

    def test_min_conflicts_keeps_max_consecutive_on_three_hour_blocks(self):
        result = run("min_conflicts", _dense_three_hour_scenario(), seed=0)

        self.assertEqual(result.violations, [])
        self.assertEqual(len(result.classes), 8)


class ConstraintValidationTests(SimpleTestCase):
    def test_slot_minutes_zero_rejected(self):
        with self.assertRaises(ValueError):
            Scenario(slot_minutes=0)

    def test_invalid_day_range_key_rejected(self):
        with self.assertRaises(ValueError):
            Scenario(day_ranges={6: (7 * 60, 19 * 60)})

    def test_out_of_hours_placement_detected(self):
        scenario = Scenario(
            rooms=[_room(1, 30)],
            meetings=[_meeting(1, prof_id=1)],
            availability=[Availability(prof_id=1, day=0, start=8 * 60, end=17 * 60)],
        )
        placed = {1: Placement(meeting_id=1, day=0, start=20 * 60, room_id=1)}
        violations = hard_violations(scenario, placed)
        self.assertTrue(any("opening hours" in v for v in violations))

    def test_misaligned_start_detected(self):
        scenario = Scenario(
            rooms=[_room(1, 30)],
            meetings=[_meeting(1, prof_id=1)],
            availability=[Availability(prof_id=1, day=0, start=8 * 60, end=17 * 60)],
        )
        placed = {1: Placement(meeting_id=1, day=0, start=8 * 60 + 30, room_id=1)}
        violations = hard_violations(scenario, placed)
        self.assertTrue(any("not aligned" in v for v in violations))

    def test_alignment_is_relative_to_day_start(self):
        scenario = Scenario(
            slot_minutes=45,
            day_ranges={0: (7 * 60, 19 * 60)},
            rooms=[_room(1, 30)],
            meetings=[_meeting(1, prof_id=1)],
            availability=[Availability(prof_id=1, day=0, start=7 * 60, end=19 * 60)],
        )
        aligned = {1: Placement(meeting_id=1, day=0, start=7 * 60, room_id=1)}
        misaligned = {
            1: Placement(meeting_id=1, day=0, start=7 * 60 + 30, room_id=1)
        }
        self.assertFalse(any("not aligned" in v for v in hard_violations(scenario, aligned)))
        self.assertTrue(any("not aligned" in v for v in hard_violations(scenario, misaligned)))

    def test_consecutive_limit_uses_slot_duration(self):
        meetings = [
            _meeting(mid, prof_id=1, section_id=mid) for mid in range(1, 6)
        ]
        scenario = Scenario(
            slot_minutes=45,
            day_ranges={0: (7 * 60, 19 * 60)},
            rooms=[_room(1)],
            meetings=meetings,
            availability=[Availability(prof_id=1, day=0, start=7 * 60, end=19 * 60)],
        )
        placed = {
            mid: Placement(
                meeting_id=mid,
                day=0,
                start=7 * 60 + (mid - 1) * 45,
                room_id=1,
            )
            for mid in range(1, 5)
        }
        four_slots = hard_violations(scenario, placed)
        self.assertFalse(any("consecutive hours" in v for v in four_slots))

        placed[5] = Placement(
            meeting_id=5, day=0, start=7 * 60 + 4 * 45, room_id=1
        )
        five_slots = hard_violations(scenario, placed)
        self.assertTrue(any("consecutive hours" in v for v in five_slots))

    def test_unknown_day_does_not_crash(self):
        scenario = Scenario(
            rooms=[_room(1, 30)],
            meetings=[_meeting(1, prof_id=1)],
            availability=[Availability(prof_id=1, day=0, start=8 * 60, end=17 * 60)],
        )
        placed = {1: Placement(meeting_id=1, day=6, start=8 * 60, room_id=1)}
        violations = hard_violations(scenario, placed)
        self.assertTrue(any("unknown day" in v for v in violations))

    def test_daily_used_is_integer_minutes(self):
        scenario = Scenario(
            slot_minutes=10,
            rooms=[_room(1, 30)],
            meetings=[_meeting(1, prof_id=1, duration=6)],
            availability=[Availability(prof_id=1, day=0, start=0, end=24 * 60)],
        )
        placed = {1: Placement(meeting_id=1, day=0, start=0, room_id=1)}
        used = _daily_used(scenario, placed)
        self.assertEqual(used[(1, 0)], 60)
        self.assertIsInstance(used[(1, 0)], int)


class InfeasibilityTests(SimpleTestCase):
    def test_no_availability_reports_unplaced(self):
        scenario = Scenario(
            rooms=[_room(1, 30)],
            meetings=[_meeting(1, prof_id=1)],
            availability=[],
        )
        result = run("greedy", scenario)
        self.assertFalse(result.feasible)
        self.assertTrue(result.unplaced)
        self.assertTrue(any("not placed" in v for v in result.violations))


class ScoringTests(SimpleTestCase):
    def _spread_scenario(self):
        rooms = [_room(1, 30)]
        meetings = [
            _meeting(1, prof_id=1, section_id=1),
            _meeting(2, prof_id=1, section_id=1),
            _meeting(3, prof_id=1, section_id=1),
            _meeting(4, prof_id=1, section_id=1),
        ]
        availability = [
            Availability(prof_id=1, day=day, start=8 * 60, end=17 * 60)
            for day in range(5)
        ]
        return Scenario(rooms=rooms, meetings=meetings, availability=availability)

    def test_spread_schedule_scores_better_than_clumped(self):
        scenario = self._spread_scenario()

        clumped = {
            1: Placement(meeting_id=1, day=0, start=8 * 60, room_id=1),
            2: Placement(meeting_id=2, day=0, start=9 * 60, room_id=1),
            3: Placement(meeting_id=3, day=0, start=10 * 60, room_id=1),
            4: Placement(meeting_id=4, day=0, start=11 * 60, room_id=1),
        }
        spread = {
            1: Placement(meeting_id=1, day=0, start=8 * 60, room_id=1),
            2: Placement(meeting_id=2, day=1, start=8 * 60, room_id=1),
            3: Placement(meeting_id=3, day=2, start=8 * 60, room_id=1),
            4: Placement(meeting_id=4, day=3, start=8 * 60, room_id=1),
        }

        clumped_score, _ = soft_score(scenario, clumped)
        spread_score, _ = soft_score(scenario, spread)
        self.assertLess(spread_score, clumped_score)


def _department_scenario(meeting_department, room_department):
    rooms = [_room(1, 40, department=room_department)]
    meetings = [_meeting(1, prof_id=1, department=meeting_department)]
    availability = [
        Availability(prof_id=1, day=day, start=8 * 60, end=17 * 60) for day in range(5)
    ]
    return Scenario(rooms=rooms, meetings=meetings, availability=availability)


class DepartmentSolverTests(SimpleTestCase):
    def test_prof_teaches_in_matching_department_room(self):
        result = run("greedy", _department_scenario("CS", "CS"))
        self.assertTrue(result.feasible, result.violations)
        self.assertEqual(len(result.classes), 1)

    def test_prof_rejected_from_other_department_room(self):
        result = run("greedy", _department_scenario("CS", "IT"))
        self.assertFalse(result.feasible)
        self.assertTrue(result.unplaced)

    def test_mismatched_placement_reported_as_violation(self):
        scenario = _department_scenario("CS", "IT")
        placed = {1: Placement(meeting_id=1, day=0, start=8 * 60, room_id=1)}
        violations = hard_violations(scenario, placed)
        self.assertTrue(any("is for IT" in v for v in violations), violations)

    def test_department_and_capacity_violations_reported_together(self):
        rooms = [_room(1, 40, department="IT")]
        meetings = [
            _meeting(1, prof_id=1, headcount=60, department="CS")
        ]
        scenario = Scenario(
            rooms=rooms,
            meetings=meetings,
            availability=[
                Availability(prof_id=1, day=day, start=8 * 60, end=17 * 60)
                for day in range(5)
            ],
        )
        placed = {1: Placement(meeting_id=1, day=0, start=8 * 60, room_id=1)}
        violations = hard_violations(scenario, placed)
        self.assertTrue(any("is for IT" in v for v in violations), violations)
        self.assertTrue(any("too small" in v for v in violations), violations)

    def test_blank_room_is_shared_across_departments(self):
        result = run("greedy", _department_scenario("CS", ""))
        self.assertTrue(result.feasible, result.violations)

    def test_prof_without_department_uses_any_room(self):
        result = run("greedy", _department_scenario("", "CS"))
        self.assertTrue(result.feasible, result.violations)

    def test_department_match_is_case_insensitive(self):
        result = run("greedy", _department_scenario("cs", "CS"))
        self.assertTrue(result.feasible, result.violations)


def _room_type_scenario(mode, room_name):
    rooms = [_room(1, 40, name=room_name)]
    meetings = [_meeting(1, prof_id=1, mode=mode)]
    availability = [
        Availability(prof_id=1, day=day, start=8 * 60, end=17 * 60) for day in range(5)
    ]
    return Scenario(rooms=rooms, meetings=meetings, availability=availability)


class RoomTypeTests(SimpleTestCase):
    def test_room_type_inferred_from_name(self):
        self.assertEqual(room_type_from_name("CS Computer Laboratory 1"), "laboratory")
        self.assertEqual(room_type_from_name("Lab 202"), "laboratory")
        self.assertEqual(room_type_from_name("CS Lecture Room 1"), "lecture")
        self.assertEqual(room_type_from_name("R201"), "general")

    def test_lab_meeting_never_falls_back_to_general_room(self):
        for algorithm in ("greedy", "backtracking", "min_conflicts"):
            with self.subTest(algorithm=algorithm):
                result = run(algorithm, _room_type_scenario("lab", "R201"), seed=0)
                self.assertFalse(result.feasible)
                self.assertTrue(result.unplaced)
                self.assertEqual(len(result.classes), 0)

    def test_lab_meeting_is_placed_in_laboratory(self):
        for algorithm in ("greedy", "backtracking", "min_conflicts"):
            with self.subTest(algorithm=algorithm):
                result = run(algorithm, _room_type_scenario("lab", "Lab 1"), seed=0)
                self.assertTrue(result.feasible, result.violations)
                self.assertEqual(len(result.classes), 1)
                self.assertEqual(result.classes[0].room_id, 1)
                self.assertFalse(result.warnings)

    def test_sync_meeting_is_rejected_from_laboratory_only(self):
        result = run("greedy", _room_type_scenario("sync", "Lab 1"))
        self.assertFalse(result.feasible)
        self.assertTrue(result.unplaced)

    def test_async_meeting_may_use_laboratory(self):
        result = run("greedy", _room_type_scenario("async", "Lab 1"))
        self.assertTrue(result.feasible, result.violations)

    def test_sync_meeting_may_use_general_room(self):
        result = run("greedy", _room_type_scenario("sync", "R201"))
        self.assertTrue(result.feasible, result.violations)

    def test_lab_in_general_room_is_not_a_legal_room(self):
        scenario = _room_type_scenario("lab", "R201")
        self.assertEqual(legal_rooms(scenario, scenario.meetings[0]), [])

    def test_async_meeting_skips_room_and_does_not_block_sync_slot(self):
        # One room, one 2-hour window, same professor & section has both sync and async.
        # Async gets room_id=None and must not block the sync meeting in that window.
        scenario = Scenario(
            rooms=[RoomRef(id=1, name="Lecture 1", capacity=40, department="CS")],
            meetings=[
                Meeting(
                    meeting_id=1,
                    assignment_id=1,
                    prof_id=1,
                    prof_label="Prof A",
                    subject_label="COSC 50",
                    section_id=10,
                    section_name="BSCS 1-A",
                    section_headcount=30,
                    duration_slots=2,
                    department="CS",
                    mode="async",
                ),
                Meeting(
                    meeting_id=2,
                    assignment_id=2,
                    prof_id=1,
                    prof_label="Prof A",
                    subject_label="COSC 60",
                    section_id=10,
                    section_name="BSCS 1-A",
                    section_headcount=30,
                    duration_slots=2,
                    department="CS",
                    mode="sync",
                ),
            ],
            availability=[Availability(prof_id=1, day=0, start=8 * 60, end=10 * 60)],
            day_ranges={0: (7 * 60, 19 * 60)},
        )
        for algorithm in ("greedy", "min_conflicts", "backtracking"):
            with self.subTest(algorithm=algorithm):
                result = run(algorithm, scenario, seed=0)
                self.assertTrue(result.feasible, result.violations)
                self.assertEqual(len(result.classes), 2)
                by_id = {c.meeting_id: c for c in result.classes}
                self.assertIsNone(by_id[1].room_id)
                self.assertEqual(by_id[2].room_id, 1)

