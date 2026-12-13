"""Min-conflicts engine: local search over a fully-assigned schedule.

Starts from a greedy schedule (allowing collisions only for the few meetings
greedy strands), then repeatedly moves a random conflicted meeting to the slot
that minimizes remaining conflicts. Seeded for determinism in tests.
"""

import random
import time
from typing import Dict, Optional

from .constraints import meeting_violation_count
from .greedy import greedy
from .scenario import Meeting, Placement, Scenario
from .slots import legal_rooms, legal_time_slots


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
    # Single-meeting scoring keeps this O(n) instead of validating the whole
    # schedule (O(n^2)) for every slot x room candidate.
    return meeting_violation_count(
        scenario, remaining, meeting, day, start, room_id
    )


def _initial_assignment(
    scenario: Scenario, rng: random.Random, deadline: float
) -> Dict[int, Placement]:
    """Seed local search with greedy's schedule, scattering the leftovers."""
    placed = greedy(
        scenario, time_limit_s=max(0.1, deadline - time.monotonic())
    )
    for meeting in scenario.meetings:
        if meeting.meeting_id in placed:
            continue
        if time.monotonic() >= deadline:
            break
        slots = legal_time_slots(scenario, meeting, scenario.fixed_placements)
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
        if meeting_id in scenario.fixed_placements:
            continue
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

    # Guarantee hard constraints: a meeting that cannot avoid a prof/section/
    # room clash, consecutive-hour breach or daily-cap breach stays unplaced
    # instead of being written with violations.
    kept: Dict[int, Placement] = dict(scenario.fixed_placements)
    for meeting_id in sorted(placed):
        if meeting_id in scenario.fixed_placements:
            continue
        meeting = meeting_map[meeting_id]
        placement = placed[meeting_id]
        if meeting_violation_count(
            scenario, kept, meeting, placement.day, placement.start, placement.room_id
        ):
            continue
        kept[meeting_id] = placement
    return kept
