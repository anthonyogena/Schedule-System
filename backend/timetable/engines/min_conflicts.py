"""Min-conflicts engine: local search over a fully-assigned schedule.

Starts by placing every meeting (allowing collisions), then repeatedly moves a
random conflicted meeting to the slot that minimizes remaining conflicts.
Seeded for determinism in tests.
"""

import random
import time
from typing import Dict, Optional

from .constraints import count_conflicts, hard_violations
from .scenario import Meeting, Placement, Scenario
from .slots import legal_rooms, legal_time_slots, minutes, overlaps


def _is_async(meeting: Meeting) -> bool:
    mode = (meeting.mode or "").casefold()
    return mode in ("async", "asynchronous")


def _combined_conflicts(
    scenario: Scenario,
    remaining: Dict[int, Placement],
    meeting: Meeting,
    day: int,
    start: int,
    room_id: Optional[int],
) -> int:
    candidate = dict(remaining)
    candidate[meeting.meeting_id] = Placement(
        meeting_id=meeting.meeting_id, day=day, start=start, room_id=room_id
    )
    return count_conflicts(
        scenario, remaining, meeting, day, start, room_id
    ) + len(hard_violations(scenario, candidate))


def _initial_assignment(
    scenario: Scenario, rng: random.Random, deadline: float
) -> Dict[int, Placement]:
    placed: Dict[int, Placement] = {}
    for meeting in scenario.meetings:
        if time.monotonic() >= deadline:
            break
        slots = legal_time_slots(scenario, meeting, {})
        if not slots:
            continue
        day, start = rng.choice(slots)
        room_id = None
        if not _is_async(meeting):
            rooms = legal_rooms(scenario, meeting)
            if not rooms:
                continue
            room_id = rng.choice(rooms).id
        placed[meeting.meeting_id] = Placement(
            meeting_id=meeting.meeting_id, day=day, start=start, room_id=room_id
        )
    return placed


def _conflicted_meetings(scenario: Scenario, placed: Dict[int, Placement]) -> list:
    meeting_map = scenario.meeting_map()
    conflicted = set()
    for meeting_id in placed:
        meeting = meeting_map[meeting_id]
        placement = placed[meeting_id]
        remaining = {k: v for k, v in placed.items() if k != meeting_id}
        if _combined_conflicts(
            scenario,
            remaining,
            meeting,
            placement.day,
            placement.start,
            placement.room_id,
        ) > 0:
            conflicted.add(meeting_id)
    return list(conflicted)


def _violates_non_overlap(
    scenario: Scenario,
    kept: Dict[int, Placement],
    meeting: Meeting,
    placement: Placement,
) -> bool:
    """True when this placement would double-book a prof, section, or room."""
    duration = minutes(scenario, meeting.duration_slots)
    meeting_map = scenario.meeting_map()
    for other_id, other in kept.items():
        if other.day != placement.day:
            continue
        other_meeting = meeting_map[other_id]
        other_duration = minutes(scenario, other_meeting.duration_slots)
        if not overlaps(
            placement.start,
            placement.start + duration,
            other.start,
            other.start + other_duration,
        ):
            continue
        if (
            other_meeting.prof_id == meeting.prof_id
            or other_meeting.section_id == meeting.section_id
            or (
                placement.room_id is not None
                and placement.room_id == other.room_id
            )
        ):
            return True
    return False


def min_conflicts(
    scenario: Scenario,
    time_limit_s: float = 30.0,
    max_iterations: int = 20000,
    seed: int = 0,
) -> Dict[int, Placement]:
    rng = random.Random(seed)
    deadline = time.monotonic() + time_limit_s
    meeting_map = scenario.meeting_map()

    placed = _initial_assignment(scenario, rng, deadline)
    if not placed:
        return placed

    for _ in range(max_iterations):
        if time.monotonic() >= deadline:
            break

        conflicted = _conflicted_meetings(scenario, placed)
        if not conflicted:
            break

        meeting_id = rng.choice(conflicted)
        meeting = meeting_map[meeting_id]
        remaining = {k: v for k, v in placed.items() if k != meeting_id}

        best_conflicts = None
        best_candidates = []
        for day, start in legal_time_slots(scenario, meeting, remaining):
            if _is_async(meeting):
                # Async meetings don't need rooms
                conflicts = _combined_conflicts(
                    scenario, remaining, meeting, day, start, None
                )
                if best_conflicts is None or conflicts < best_conflicts:
                    best_conflicts = conflicts
                    best_candidates = [(day, start, None)]
                elif conflicts == best_conflicts:
                    best_candidates.append((day, start, None))
            else:
                for room in legal_rooms(scenario, meeting):
                    conflicts = _combined_conflicts(
                        scenario, remaining, meeting, day, start, room.id
                    )
                    if best_conflicts is None or conflicts < best_conflicts:
                        best_conflicts = conflicts
                        best_candidates = [(day, start, room.id)]
                    elif conflicts == best_conflicts:
                        best_candidates.append((day, start, room.id))

        if best_candidates:
            day, start, room_id = rng.choice(best_candidates)
            placed[meeting_id] = Placement(
                meeting_id=meeting_id, day=day, start=start, room_id=room_id
            )

    # Guarantee hard non-overlap: a meeting that cannot avoid a prof/section/
    # room clash stays unplaced instead of being written as a double booking.
    kept: Dict[int, Placement] = {}
    for meeting_id in sorted(placed):
        meeting = meeting_map[meeting_id]
        placement = placed[meeting_id]
        if not _violates_non_overlap(scenario, kept, meeting, placement):
            kept[meeting_id] = placement
    return kept
