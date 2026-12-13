"""Hard-constraint validation shared by all engines."""

from collections import defaultdict
from typing import Dict, List, Optional, Tuple

from .scenario import Meeting, Placement, Scenario, minutes_to_clock
from .slots import (
    _busy_by_prof_day,
    _daily_used,
    _windows_by_prof_day,
    covered_by,
    department_ok,
    is_async_meeting,
    minutes,
    overlaps,
    room_type_ok,
    room_type_fallback,
)


def _consecutive_hours_violation(
    scenario: Scenario,
    meeting_map: Dict[int, Meeting],
    valid_placed: Dict[int, Placement],
    placement: Placement,
) -> str | None:
    """Check if the given placement creates >max_consecutive hours of consecutive teaching."""
    day = placement.day
    day_start, day_end = scenario.day_ranges[day]
    meeting = meeting_map[placement.meeting_id]
    if is_async_meeting(meeting):
        return None
    prof_id = meeting.prof_id
    max_consecutive = scenario.max_consecutive(prof_id)

    # Collect all start positions for this professor on this day
    prof_placements: List[Tuple[int, int]] = []  # (start, duration_slots)
    for other_id, other_placement in valid_placed.items():
        other_meeting = meeting_map[other_id]
        if other_meeting.prof_id != prof_id or is_async_meeting(other_meeting):
            continue
        if other_placement.day != day:
            continue
        prof_placements.append((other_placement.start, other_meeting.duration_slots))

    # Sort by start time
    prof_placements.sort(key=lambda x: x[0])

    # Check if this placement creates a consecutive run
    my_start = placement.start
    my_duration_slots = meeting.duration_slots

    # Build the set of occupied hour indices for this professor on this day
    occupied: set[int] = set()
    for start, duration_slots in prof_placements:
        if start >= day_start and start < day_end:
            for slot in range(duration_slots):
                hour_idx = (start - day_start) // scenario.slot_minutes + slot
                occupied.add(hour_idx)

    # Add this placement's hours
    for slot in range(my_duration_slots):
        hour_idx = (my_start - day_start) // scenario.slot_minutes + slot
        occupied.add(hour_idx)

    # Find the longest consecutive run starting from my_start
    run_length = 0
    hour = (my_start - day_start) // scenario.slot_minutes
    while hour in occupied:
        run_length += 1
        hour += 1

    if run_length * scenario.slot_minutes > max_consecutive * 60:
        consecutive_hours = run_length * scenario.slot_minutes / 60
        return (
            f"{_label(meeting_map, placement.meeting_id)} teaches "
            f"{consecutive_hours:g}-consecutive hours on {_day(day)} "
            f"(exceeds {max_consecutive}-hour limit)"
        )
    return None


def hard_violations(scenario: Scenario, placed: Dict[int, Placement]) -> List[str]:
    """Return a human-readable list of every hard-rule violation."""
    meeting_map = scenario.meeting_map()
    room_map = scenario.room_map()
    violations: List[str] = []

    unplaced = [m for m in scenario.meetings if m.meeting_id not in placed]
    if unplaced:
        labels = ", ".join(_label(meeting_map, m.meeting_id) for m in unplaced)
        violations.append(f"{len(unplaced)} meeting(s) not placed: {labels}")

    valid_placed: Dict[int, Placement] = {}
    for meeting_id, placement in placed.items():
        if placement.day not in scenario.day_ranges:
            violations.append(
                f"{_label(meeting_map, meeting_id)} on unknown day {placement.day}"
            )
        else:
            valid_placed[meeting_id] = placement

    by_day = defaultdict(list)
    for placement in valid_placed.values():
        by_day[placement.day].append(placement)

    fixed_ids = set(scenario.fixed_placements.keys())

    for day, placements in by_day.items():
        for i in range(len(placements)):
            for j in range(i + 1, len(placements)):
                a = placements[i]
                b = placements[j]
                if a.meeting_id in fixed_ids and b.meeting_id in fixed_ids:
                    continue
                meeting_a = meeting_map[a.meeting_id]
                meeting_b = meeting_map[b.meeting_id]
                if is_async_meeting(meeting_a) or is_async_meeting(meeting_b):
                    continue
                duration_a = minutes(scenario, meeting_a.duration_slots)
                duration_b = minutes(scenario, meeting_b.duration_slots)
                if not overlaps(
                    a.start, a.start + duration_a, b.start, b.start + duration_b
                ):
                    continue

                if meeting_a.prof_id == meeting_b.prof_id:
                    violations.append(
                        f"{meeting_a.prof_label} double-booked on {_day(day)}"
                    )
                if meeting_a.section_id == meeting_b.section_id:
                    violations.append(
                        f"section {meeting_a.section_name} double-booked on {_day(day)}"
                    )
                if a.room_id == b.room_id:
                    violations.append(f"room {a.room_id} double-booked on {_day(day)}")

    windows = _windows_by_prof_day(scenario)
    busy = _busy_by_prof_day(scenario)
    used = _daily_used(scenario, valid_placed)
    max_hours = {
        prof_id: scenario.max_daily_hours(prof_id)
        for prof_id in {meeting_map[p.meeting_id].prof_id for p in valid_placed.values()}
    }

    for placement in valid_placed.values():
        if placement.meeting_id in fixed_ids:
            continue
        meeting = meeting_map[placement.meeting_id]
        duration = minutes(scenario, meeting.duration_slots)

        day_start, day_end = scenario.day_ranges[placement.day]
        if (placement.start - day_start) % scenario.slot_minutes != 0:
            violations.append(
                f"{_label(meeting_map, meeting.meeting_id)} start "
                f"{minutes_to_clock(placement.start)} not aligned to "
                f"{scenario.slot_minutes}-minute grid"
            )
        if placement.start < day_start or placement.start + duration > day_end:
            violations.append(
                f"{_label(meeting_map, meeting.meeting_id)} outside opening hours "
                f"on {_day(placement.day)}"
            )

        room = room_map.get(placement.room_id)
        mode = (meeting.mode or "").casefold()
        is_async = mode in ("async", "asynchronous")
        
        if room is None:
            if not is_async:
                violations.append(
                    f"{_label(meeting_map, meeting.meeting_id)} has no assigned room"
                )
        else:
            if not is_async:
                if not department_ok(scenario, meeting, room):
                    violations.append(
                        f"{_label(meeting_map, meeting.meeting_id)} room {room.name} is for "
                        f"{room.department} but {meeting.prof_label} is {meeting.department}"
                    )
                if room.capacity < meeting.section_headcount:
                    violations.append(
                        f"{_label(meeting_map, meeting.meeting_id)} room {room.name} "
                        f"(cap {room.capacity}) too small for section {meeting.section_name} "
                        f"(headcount {meeting.section_headcount})"
                    )
                if not room_type_ok(meeting, room):
                    violations.append(
                        f"{_label(meeting_map, meeting.meeting_id)} room {room.name} "
                        f"has room type {room.room_type} but the meeting mode is "
                        f"{meeting.mode or 'unspecified'}"
                    )

        prof_windows = windows.get((meeting.prof_id, placement.day), [])
        if not any(
            covered_by(w, placement.start, placement.start + duration) for w in prof_windows
        ):
            violations.append(
                f"{_label(meeting_map, meeting.meeting_id)} outside "
                f"{meeting.prof_label}'s availability on {_day(placement.day)}"
            )

        prof_busy = busy.get((meeting.prof_id, placement.day), [])
        if any(
            overlaps(placement.start, placement.start + duration, b_start, b_end)
            for b_start, b_end in prof_busy
        ):
            violations.append(
                f"{_label(meeting_map, meeting.meeting_id)} inside "
                f"{meeting.prof_label}'s busy block on {_day(placement.day)}"
            )

        daily_minutes = used[(meeting.prof_id, placement.day)]
        if daily_minutes > max_hours[meeting.prof_id] * 60:
            violations.append(
                f"{meeting.prof_label} exceeds daily limit "
                f"({daily_minutes / 60:g}h > {max_hours[meeting.prof_id]}h) "
                f"on {_day(placement.day)}"
            )

        consec_violation = _consecutive_hours_violation(
            scenario, meeting_map, valid_placed, placement
        )
        if consec_violation is not None:
            violations.append(consec_violation)

    return violations


def is_feasible(scenario: Scenario, placed: Dict[int, Placement]) -> bool:
    return not hard_violations(scenario, placed)


def soft_violations(scenario: Scenario, placed: Dict[int, Placement]) -> List[str]:
    """Return a human-readable list of soft-rule violations (warnings)."""
    from .slots import room_type_fallback
    
    meeting_map = scenario.meeting_map()
    room_map = scenario.room_map()
    warnings: List[str] = []
    
    for placement in placed.values():
        if placement.meeting_id in scenario.fixed_placements:
            continue
        meeting = meeting_map[placement.meeting_id]
        room = room_map.get(placement.room_id)
        if room and room_type_fallback(meeting, room):
            warnings.append(
                f"{_label(meeting_map, meeting.meeting_id)} room {room.name} "
                f"is a general room used for lab meeting (fallback)"
            )
    
    return warnings


def count_conflicts(
    scenario: Scenario,
    placed: Dict[int, Placement],
    meeting: Meeting,
    day: int,
    start: int,
    room_id: Optional[int],
) -> int:
    """Count how many already-placed meetings this candidate collides with."""
    if is_async_meeting(meeting):
        return 0
    meeting_map = scenario.meeting_map()
    duration = minutes(scenario, meeting.duration_slots)
    conflicts = 0
    for placement in placed.values():
        if placement.meeting_id == meeting.meeting_id:
            continue
        if placement.day != day:
            continue
        other = meeting_map[placement.meeting_id]
        if is_async_meeting(other):
            continue
        other_duration = minutes(scenario, other.duration_slots)
        if not overlaps(
            start, start + duration, placement.start, placement.start + other_duration
        ):
            continue
        if (
            other.prof_id == meeting.prof_id
            or other.section_id == meeting.section_id
            or (room_id is not None and placement.room_id == room_id)
        ):
            conflicts += 1
    return conflicts


def meeting_violation_count(
    scenario: Scenario,
    placed: Dict[int, Placement],
    meeting: Meeting,
    day: int,
    start: int,
    room_id: Optional[int] = None,
) -> int:
    """Count hard-rule breaches caused by placing one meeting at (day, start).

    O(len(placed)): only the candidate meeting is evaluated, so local-search
    engines can score thousands of candidates per second. ``hard_violations``
    stays the authoritative whole-schedule validator.
    """
    if day not in scenario.day_ranges:
        return 1

    meeting_map = scenario.meeting_map()
    duration = minutes(scenario, meeting.duration_slots)
    violations = 0
    daily_minutes = 0
    occupied: set[int] = set()
    day_start = scenario.day_ranges[day][0]
    candidate_is_async = is_async_meeting(meeting)

    for meeting_id, placement in placed.items():
        if meeting_id == meeting.meeting_id:
            continue
        if placement.day != day:
            continue
        other = meeting_map[meeting_id]
        other_duration = minutes(scenario, other.duration_slots)
        other_is_async = is_async_meeting(other)
        if (
            not candidate_is_async
            and not other_is_async
            and overlaps(
                start, start + duration, placement.start, placement.start + other_duration
            )
            and (
                other.prof_id == meeting.prof_id
                or other.section_id == meeting.section_id
                or (room_id is not None and placement.room_id == room_id)
            )
        ):
            violations += 1
        if other.prof_id == meeting.prof_id:
            daily_minutes += other_duration
            if not other_is_async:
                first = (placement.start - day_start) // scenario.slot_minutes
                occupied.update(range(first, first + other.duration_slots))

    if daily_minutes + duration > scenario.max_daily_hours(meeting.prof_id) * 60:
        violations += 1

    if not candidate_is_async:
        first = (start - day_start) // scenario.slot_minutes
        occupied.update(range(first, first + meeting.duration_slots))
        run_start = first
        while run_start - 1 in occupied:
            run_start -= 1
        run_end = first
        while run_end in occupied:
            run_end += 1
        if (run_end - run_start) * scenario.slot_minutes > (
            scenario.max_consecutive(meeting.prof_id) * 60
        ):
            violations += 1

    return violations


def _label(meeting_map: Dict[int, Meeting], meeting_id: int) -> str:
    meeting = meeting_map[meeting_id]
    return f"{meeting.subject_label}/{meeting.section_name}"


def _day(day: int) -> str:
    from .scenario import DAY_NAMES

    return DAY_NAMES[day]
