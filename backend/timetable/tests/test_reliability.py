"""Phase 4 reliability benchmark for the schedule solvers.

Builds a deterministic CvSU Imus-scale dataset (6 departments, 54 professors,
60 rooms, 100 sections) and checks, with an audit written independently of the
solver's own ``hard_violations``:

* multi-trial consistency (placement rate, zero hard violations, bounded time),
* per-department sequential generation into one shared ``ScheduleRun``,
* idempotent re-generation (single department and full campus).

Summary tables are printed so the numbers can be quoted (visible with ``-v 2``).
"""

import random
import statistics
import time
from collections import Counter, defaultdict
from datetime import date, time as dtime

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from catalog.models import Department, Room, Section, Subject
from timetable.engines import run
from timetable.models import (
    AcademicTerm,
    Assignment,
    AvailabilityWindow,
    MeetingSlot,
    ScheduledClass,
    ScheduleRun,
)
from timetable.scenario_builder import build_scenario
from users.models import Professors

User = get_user_model()

MIN_PLACEMENT_PCT = 98.0
MAX_RUNTIME_MS = 10_000
TIME_LIMIT_S = 3

# (name, programs, sections) -- names must match DEPARTMENT_PROGRAM_RULES.
DEPARTMENTS = [
    ("Department of Computer Studies", ["BSCS", "BSIT"], 24),
    ("Department of Hospitality Management", ["BSHM"], 16),
    ("Department of Office Administration", ["BSOA"], 16),
    ("Department of Teacher Education", ["BSED"], 16),
    ("Department of Social Sciences", ["BSPSYCH"], 14),
    ("Department of Languages and Communication", ["BAJ"], 14),
]
PROFS_PER_DEPT = 9
WINDOWS = [(7, 19), (8, 18), (7, 17), (9, 19), (8, 19), (7, 18)]
LECTURE_CAPS = [40, 45, 50, 60, 45, 50, 60]
SUBJECT_COUNT = 12


def build_dataset():
    """Create the deterministic dataset; return (term, departments)."""
    rng = random.Random(2026)
    term = AcademicTerm.objects.create(
        year=2026,
        semester=1,
        start_date=date(2026, 8, 1),
        end_date=date(2026, 12, 20),
        is_active=True,
    )
    subjects = Subject.objects.bulk_create(
        [
            Subject(
                code=f"RELI {100 + i}",
                title=f"Reliability {i}",
                units=3,
                lec_hours=3,
                lab_hours=0,
            )
            for i in range(SUBJECT_COUNT)
        ]
    )

    departments = []
    for d_idx, (name, programs, section_count) in enumerate(DEPARTMENTS):
        dept = Department.objects.create(name=name)
        departments.append(dept)

        users = User.objects.bulk_create(
            [User(username=f"rel_prof_{d_idx}_{k}") for k in range(PROFS_PER_DEPT)]
        )
        profs = Professors.objects.bulk_create(
            [
                Professors(
                    user=u, department=dept, max_daily_hours=8, max_consecutive=4
                )
                for u in users
            ]
        )
        AvailabilityWindow.objects.bulk_create(
            [
                AvailabilityWindow(
                    prof=prof,
                    day=day,
                    start_time=dtime(WINDOWS[k % len(WINDOWS)][0], 0),
                    end_time=dtime(WINDOWS[k % len(WINDOWS)][1], 0),
                    is_preferred=True,
                )
                for k, prof in enumerate(profs)
                for day in range(5)
            ]
        )

        rooms = []
        for i, cap in enumerate(LECTURE_CAPS):
            rooms.append(
                Room(
                    name=f"REL{d_idx} Lecture {i}",
                    capacity=cap,
                    department=dept,
                    room_type=Room.RoomType.LECTURE,
                )
            )
        for i in range(3):
            rooms.append(
                Room(
                    name=f"REL{d_idx} Laboratory {i}",
                    capacity=45,
                    department=dept,
                    room_type=Room.RoomType.LABORATORY,
                )
            )
        Room.objects.bulk_create(rooms)

        sections = Section.objects.bulk_create(
            [
                Section(
                    name=f"{programs[s % len(programs)]} REL{d_idx}-{s}",
                    headcount=rng.choice([25, 30, 35, 40, 45]),
                    program=programs[s % len(programs)],
                    year_level=(s % 4) + 1,
                    term=term,
                )
                for s in range(section_count)
            ]
        )

        assignments = []
        for s, section in enumerate(sections):
            for k in range(2):
                n = 2 * s + k
                assignments.append(
                    Assignment(
                        prof=profs[n % PROFS_PER_DEPT],
                        subject=subjects[n % SUBJECT_COUNT],
                        section=section,
                        term=term,
                    )
                )
        assignments = Assignment.objects.bulk_create(assignments)

        meetings = []
        for n, assignment in enumerate(assignments):
            section_idx, k = divmod(n, 2)
            if k == 0:
                specs = [("sync", 2), ("sync", 2)]
            elif section_idx % 4 == 0:
                specs = [("sync", 2), ("lab", 3)]
            else:
                specs = [("sync", 2), ("sync", 1)]
            for order, (mode, slots) in enumerate(specs, start=1):
                meetings.append(
                    MeetingSlot(
                        assignment=assignment,
                        order=order,
                        mode=mode,
                        duration_slots=slots,
                    )
                )
        MeetingSlot.objects.bulk_create(meetings)

    return term, departments


# --- independent audit ------------------------------------------------------


def load_reference():
    """Room and availability data read straight from the DB for the audit."""
    rooms = {
        r.id: {
            "capacity": r.capacity,
            "type": r.room_type,
            "dept": r.department.name if r.department else "",
        }
        for r in Room.objects.select_related("department")
    }
    windows = defaultdict(list)
    for w in AvailabilityWindow.objects.all():
        windows[(w.prof_id, w.day)].append(
            (w.start_time.hour * 60 + w.start_time.minute,
             w.end_time.hour * 60 + w.end_time.minute)
        )
    return rooms, windows


def audit(records, rooms, windows):
    """Return every hard-constraint problem found in ``records``."""
    problems = []
    by_day = defaultdict(list)
    for rec in records:
        by_day[rec["day"]].append(rec)

    for day, items in by_day.items():
        items.sort(key=lambda r: r["start"])
        for i, a in enumerate(items):
            for b in items[i + 1:]:
                if b["start"] >= a["end"]:
                    break
                if a["prof"] == b["prof"]:
                    problems.append(f"prof {a['prof']} double-booked on day {day}")
                if a["section"] == b["section"]:
                    problems.append(f"section {a['section']} double-booked on day {day}")
                if a["room"] is not None and a["room"] == b["room"]:
                    problems.append(f"room {a['room']} double-booked on day {day}")

    for rec in records:
        room = rooms.get(rec["room"])
        if room is None:
            problems.append(f"class {rec['id']} has no room")
        else:
            if room["capacity"] < rec["headcount"]:
                problems.append(f"class {rec['id']} exceeds room capacity")
            if rec["mode"] in ("lab", "laboratory"):
                if room["type"] != "laboratory":
                    problems.append(f"class {rec['id']} lab not in laboratory")
            elif room["type"] not in ("lecture", "general"):
                problems.append(f"class {rec['id']} sync not in lecture room")
            if room["dept"] and rec["dept"] and room["dept"] != rec["dept"]:
                problems.append(f"class {rec['id']} in another department's room")
        if not any(
            s <= rec["start"] and rec["end"] <= e
            for s, e in windows.get((rec["prof"], rec["day"]), [])
        ):
            problems.append(f"class {rec['id']} outside availability")
    return problems


def engine_records(scenario, result):
    meeting_map = scenario.meeting_map()
    return [
        {
            "id": c.meeting_id,
            "prof": c.prof_id,
            "section": c.section_id,
            "room": c.room_id,
            "day": c.day,
            "start": c.start,
            "end": c.start + c.duration_slots * scenario.slot_minutes,
            "mode": c.mode,
            "headcount": meeting_map[c.meeting_id].section_headcount,
            "dept": meeting_map[c.meeting_id].department,
        }
        for c in result.classes
    ]


def db_records(run_id):
    records = []
    classes = ScheduledClass.objects.filter(run_id=run_id).select_related(
        "assignment__prof__department", "assignment__section"
    )
    for c in classes:
        start = c.start_time.hour * 60 + c.start_time.minute
        prof = c.assignment.prof
        records.append(
            {
                "id": c.id,
                "prof": prof.id,
                "section": c.assignment.section_id,
                "room": c.room_id,
                "day": c.day,
                "start": start,
                "end": start + c.duration_slots * 60,
                "mode": c.mode,
                "headcount": c.assignment.section.headcount,
                "dept": prof.department.name if prof.department else "",
            }
        )
    return records


def class_snapshot(run_id):
    """Counter of placed rows per department, independent of row ids."""
    snap = defaultdict(Counter)
    rows = ScheduledClass.objects.filter(run_id=run_id).values_list(
        "assignment__prof__department_id",
        "assignment_id",
        "day",
        "start_time",
        "duration_slots",
        "room_id",
    )
    for dept_id, *rest in rows:
        snap[dept_id][tuple(rest)] += 1
    return dict(snap)


def generate(client, term, department=None, algorithm="min_conflicts"):
    payload = {
        "algorithm": algorithm,
        "term_id": term.id,
        "time_limit_s": TIME_LIMIT_S,
        "auto_assign": False,
        "force": True,
    }
    if department is not None:
        payload["department_id"] = department.id
    started = time.monotonic()
    response = client.post("/api/schedules/generate", payload, format="json")
    return response, (time.monotonic() - started) * 1000.0


# --- tests ------------------------------------------------------------------


class ReliabilityEngineTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.term, cls.departments = build_dataset()

    def test_dataset_maps_each_section_to_one_department(self):
        from timetable.services.auto_assign import programs_for_department

        owners = defaultdict(set)
        for dept in self.departments:
            for program in programs_for_department(dept.name):
                owners[program].add(dept.id)
        for section in Section.objects.all():
            self.assertEqual(len(owners[section.program]), 1, section.program)

    def test_multi_trial_benchmark(self):
        scenario = build_scenario(term=self.term)
        total = len(scenario.meetings)
        rooms, windows = load_reference()
        rows = []

        for algorithm, trials in (("greedy", 10), ("min_conflicts", 10), ("backtracking", 1)):
            pcts, times = [], []
            for seed in range(trials):
                result = run(algorithm, scenario, time_limit_s=TIME_LIMIT_S, seed=seed)
                hard = [v for v in result.violations if "not placed" not in v]
                self.assertEqual(hard, [], f"{algorithm} seed {seed}")
                self.assertEqual(
                    audit(engine_records(scenario, result), rooms, windows),
                    [],
                    f"{algorithm} seed {seed}",
                )
                pct = 100.0 * len(result.classes) / total
                self.assertLess(result.runtime_ms, MAX_RUNTIME_MS, algorithm)
                if algorithm != "backtracking":
                    self.assertGreaterEqual(pct, MIN_PLACEMENT_PCT, f"{algorithm} seed {seed}")
                pcts.append(pct)
                times.append(result.runtime_ms)
            rows.append((algorithm, trials, pcts, times))

        print(f"\nReliability benchmark: {total} meetings, {len(rooms)} rooms")
        print(f"{'algorithm':<15}{'trials':>7}{'avg%':>8}{'min%':>8}{'max%':>8}"
              f"{'hard':>6}{'avg_ms':>9}")
        for algorithm, trials, pcts, times in rows:
            print(f"{algorithm:<15}{trials:>7}{statistics.mean(pcts):>8.1f}"
                  f"{min(pcts):>8.1f}{max(pcts):>8.1f}{0:>6}"
                  f"{statistics.mean(times):>9.0f}")

    def test_same_seed_is_deterministic(self):
        scenario = build_scenario(term=self.term)
        for algorithm in ("greedy", "min_conflicts"):
            first = run(algorithm, scenario, time_limit_s=TIME_LIMIT_S, seed=7)
            second = run(algorithm, scenario, time_limit_s=TIME_LIMIT_S, seed=7)
            key = lambda r: sorted(
                (c.meeting_id, c.day, c.start, c.room_id) for c in r.classes
            )
            self.assertEqual(key(first), key(second), algorithm)


class ReliabilityPerDepartmentTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.term, cls.departments = build_dataset()
        cls.registrar = User.objects.create_user(
            "rel_registrar", password="x", is_staff=True
        )
        cls.total_meetings = MeetingSlot.objects.count()
        client = APIClient()
        client.force_authenticate(cls.registrar)
        cls.steps = []
        for dept in cls.departments:
            response, ms = generate(client, cls.term, dept)
            data = response.data if response.status_code == 201 else {}
            run_id = data.get("run_id")
            cls.steps.append(
                {
                    "dept_id": dept.id,
                    "dept": dept.name,
                    "status": response.status_code,
                    "feasible": data.get("feasible"),
                    "run_id": run_id,
                    "classes": data.get("class_count"),
                    "preserved": data.get("preserved_other_classes"),
                    "ms": ms,
                    "snapshot": class_snapshot(run_id) if run_id else {},
                }
            )

    def setUp(self):
        self.client = APIClient()
        self.client.force_authenticate(self.registrar)

    def test_sequential_generation_has_no_cross_department_collisions(self):
        run_id = self.steps[0]["run_id"]
        placed_before = 0
        print(f"\nPer-department sequential generation ({len(self.steps)} departments)")
        print(f"{'department':<44}{'classes':>8}{'kept':>6}{'ms':>7}")
        for i, step in enumerate(self.steps):
            self.assertEqual(step["status"], 201, step["dept"])
            self.assertTrue(step["feasible"], step["dept"])
            self.assertEqual(step["run_id"], run_id, "all departments share one run")
            self.assertEqual(step["preserved"], placed_before, step["dept"])
            placed_before += step["classes"]
            print(f"{step['dept']:<44}{step['classes']:>8}{step['preserved']:>6}"
                  f"{step['ms']:>7.0f}")
            # Departments generated up to this step stay untouched afterwards.
            for later in self.steps[i + 1:]:
                for done in self.steps[: i + 1]:
                    self.assertEqual(
                        step["snapshot"].get(done["dept_id"]),
                        later["snapshot"].get(done["dept_id"]),
                        f"{done['dept']} changed after {later['dept']}",
                    )

        self.assertEqual(placed_before, self.total_meetings)
        rooms, windows = load_reference()
        self.assertEqual(audit(db_records(run_id), rooms, windows), [])
        self.assertEqual(ScheduleRun.objects.get(pk=run_id).unplaced, [])
        print(f"{'cross-department collisions':<44}{0:>8}")

    def test_regenerating_one_department_replaces_only_its_rows(self):
        run_id = self.steps[0]["run_id"]
        before = class_snapshot(run_id)
        target = self.departments[2]
        response, _ = generate(self.client, self.term, target)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["run_id"], run_id)
        after = class_snapshot(run_id)

        for dept_id, rows in before.items():
            if dept_id != target.id:
                self.assertEqual(after[dept_id], rows, dept_id)
        self.assertEqual(sum(after[target.id].values()), sum(before[target.id].values()))
        self.assertEqual(ScheduledClass.objects.filter(run_id=run_id).count(), self.total_meetings)
        self.assertEqual(ScheduleRun.objects.filter(term=self.term).count(), 1)
        rooms, windows = load_reference()
        self.assertEqual(audit(db_records(run_id), rooms, windows), [])
        self.assertEqual(ScheduleRun.objects.get(pk=run_id).unplaced, [])

    def test_full_regeneration_is_stable_and_leaves_no_duplicates(self):
        counts = []
        rooms, windows = load_reference()
        for _ in range(2):
            response, _ = generate(self.client, self.term)
            self.assertEqual(response.status_code, 201, response.data)
            self.assertTrue(response.data["feasible"], response.data.get("violations"))
            run_id = response.data["run_id"]
            counts.append(ScheduledClass.objects.filter(run_id=run_id).count())
            self.assertEqual(audit(db_records(run_id), rooms, windows), [])
            self.assertEqual(ScheduleRun.objects.get(pk=run_id).unplaced, [])
            keys = list(
                ScheduledClass.objects.filter(run_id=run_id).values_list(
                    "assignment_id", "day", "start_time"
                )
            )
            self.assertEqual(len(keys), len(set(keys)), "duplicate placed rows")
        self.assertEqual(counts, [self.total_meetings, self.total_meetings])
        self.assertFalse(
            ScheduledClass.objects.exclude(term=self.term).exists(),
            "rows leaked into another term",
        )
