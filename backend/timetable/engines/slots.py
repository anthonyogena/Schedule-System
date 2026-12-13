"""Shared slot-generation helpers used by every engine."""

from collections import defaultdict
from typing import Dict, List, Tuple

from .scenario import (
    ROOM_TYPE_GENERAL,
    ROOM_TYPE_LABORATORY,
    ROOM_TYPE_LECTURE,
    Meeting,
    Placement,
    RoomRef,
    Scenario,
)


def is_async_meeting(meeting: Meeting) -> bool:
    """True when a meeting runs asynchronously online without a physical room."""
    mode = (meeting.mode or "").casefold()
    return mode in ("async", "asynchronous")


def minutes(scenario: Scenario, slots: int) -> int:
    return slots * scenario.slot_minutes


def hours(scenario: Scenario, slots: int) -> float:
    return slots * scenario.slot_minutes / 60.0


def overlaps(start_a: int, end_a: int, start_b: int, end_b: int) -> bool:
    return start_a < end_b and start_b < end_a


def _windows_by_prof_day(scenario: Scenario) -> Dict[Tuple[int, int], List[Tuple[int, int, bool]]]:
    grouped = defaultdict(list)
    for avail in scenario.availability:
        grouped[(avail.prof_id, avail.day)].append(
            (avail.start, avail.end, avail.is_preferred)
        )
    return grouped


def _busy_by_prof_day(scenario: Scenario) -> Dict[Tuple[int, int], List[Tuple[int, int]]]:
    grouped = defaultdict(list)
    for block in scenario.busy:
        grouped[(block.prof_id, block.day)].append((block.start, block.end))
    return grouped


def covered_by(window: Tuple[int, int, bool], start: int, end: int) -> bool:
    window_start, window_end, _ = window
    return window_start <= start and end <= window_end


def _daily_used(scenario: Scenario, placed: Dict[int, Placement]) -> Dict[Tuple[int, int], int]:
    used = defaultdict(int)
    meeting_map = scenario.meeting_map()
    for placement in placed.values():
        meeting = meeting_map[placement.meeting_id]
        used[(meeting.prof_id, placement.day)] += minutes(scenario, meeting.duration_slots)
    return used


def legal_time_slots(
    scenario: Scenario,
    meeting: Meeting,
    placed: Dict[int, Placement],
    ignore_caps: bool = False,
) -> List[Tuple[int, int]]:
    """Return every (day, start_minute) where this meeting fits the time rules.

    Only checks availability, busy blocks, opening hours, the prof's daily cap
    and the prof's consecutive-hours cap. It deliberately ignores
    prof/section/room overlap, which the engines handle separately so each
    algorithm can make its own conflict decisions.

    ``ignore_caps`` skips the daily/consecutive caps so the Resolve flow can
    offer "near-valid" slots that the registrar may accept explicitly.
    """
    windows = _windows_by_prof_day(scenario)
    busy = _busy_by_prof_day(scenario)
    used = _daily_used(scenario, placed)
    duration = minutes(scenario, meeting.duration_slots)
    max_hours = scenario.max_daily_hours(meeting.prof_id)
    max_consecutive = scenario.max_consecutive(meeting.prof_id)

    # Hour indices this prof already occupies per day, for run-length checks.
    meeting_map = scenario.meeting_map()
    occupied: Dict[int, set] = defaultdict(set)
    for placement in placed.values():
        other = meeting_map[placement.meeting_id]
        if other.prof_id != meeting.prof_id or is_async_meeting(other):
            continue
        day_start = scenario.day_ranges[placement.day][0]
        first = (placement.start - day_start) // scenario.slot_minutes
        occupied[placement.day].update(range(first, first + other.duration_slots))

    meeting_is_async = is_async_meeting(meeting)
    results = []
    for day, (day_start, day_end) in scenario.day_ranges.items():
        if not ignore_caps and used[(meeting.prof_id, day)] + duration > max_hours * 60:
            continue

        start = day_start
        while start + duration <= day_end:
            prof_windows = windows.get((meeting.prof_id, day), [])
            if not any(covered_by(w, start, start + duration) for w in prof_windows):
                start += scenario.slot_minutes
                continue

            prof_busy = busy.get((meeting.prof_id, day), [])
            if any(overlaps(start, start + duration, b_start, b_end) for b_start, b_end in prof_busy):
                start += scenario.slot_minutes
                continue

            if not ignore_caps and not meeting_is_async:
                first = (start - day_start) // scenario.slot_minutes
                left = first - 1
                while left in occupied[day]:
                    left -= 1
                right = first + meeting.duration_slots
                while right in occupied[day]:
                    right += 1
                if (
                    (right - left - 1) * scenario.slot_minutes
                    > max_consecutive * 60
                ):
                    start += scenario.slot_minutes
                    continue

            results.append((day, start))
            start += scenario.slot_minutes

    return results


def cap_breaches(
    scenario: Scenario,
    placed: Dict[int, Placement],
    meeting: Meeting,
    day: int,
    start: int,
) -> List[str]:
    """Labels for the soft caps this placement would exceed, if any.

    Used by the Resolve modal so an intentional override is clearly labelled.
    """
    labels: List[str] = []
    raw_name = (meeting.prof_label or "").strip()
    if raw_name.startswith("demo_"):
        raw_name = raw_name[len("demo_"):]
    prof_display = f"Prof. {raw_name}" if raw_name else "Unassigned professor"
    duration = minutes(scenario, meeting.duration_slots)
    day_start = scenario.day_ranges[day][0]
    used = _daily_used(scenario, placed)

    if (
        used[(meeting.prof_id, day)] + duration
        > scenario.max_daily_hours(meeting.prof_id) * 60
    ):
        labels.append(f"{prof_display} — exceeds daily hour limit")

    meeting_map = scenario.meeting_map()
    occupied: set[int] = set()
    for placement in placed.values():
        if placement.day != day:
            continue
        other = meeting_map[placement.meeting_id]
        if other.prof_id != meeting.prof_id:
            continue
        first = (placement.start - day_start) // scenario.slot_minutes
        occupied.update(range(first, first + other.duration_slots))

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
        labels.append(f"{prof_display} — exceeds consecutive hours")

    return labels


def department_ok(scenario: Scenario, meeting: Meeting, room: RoomRef) -> bool:
    """True when the room's department can host this professor's meeting.

    A blank department on either side means \"no restriction\": a professor
    with no department can teach anywhere, and a room with no department is a
    general room usable by any department.
    """
    if not meeting.department or not room.department:
        return True
    return meeting.department.casefold() == room.department.casefold()


def room_type_ok(meeting: Meeting, room: RoomRef, allow_general: bool = False) -> bool:
    """True when the room type can host this meeting's mode.

    Laboratory meetings need a laboratory room; they never fall back to a
    general lecture room unless the caller explicitly allows the override.
    Synchronous meetings need a lecture or general room.
    Asynchronous meetings are unrestricted.
    """
    mode = (meeting.mode or "").casefold()
    if mode in ("lab", "laboratory"):
        return room.room_type == ROOM_TYPE_LABORATORY or (
            allow_general and room.room_type == ROOM_TYPE_GENERAL
        )
    if mode in ("sync", "synchronous"):
        return room.room_type in (ROOM_TYPE_LECTURE, ROOM_TYPE_GENERAL)
    return True


def room_type_fallback(meeting: Meeting, room: RoomRef) -> bool:
    """True if this meeting is using a room type fallback (lab in general room)."""
    mode = (meeting.mode or "").casefold()
    if mode in ("lab", "laboratory"):
        return room.room_type == ROOM_TYPE_GENERAL
    return False


def legal_rooms(
    scenario: Scenario, meeting: Meeting, allow_general: bool = False
) -> List[RoomRef]:
    """Return all rooms that can host this meeting, prioritizing exact type matches.
    
    Async meetings don't need physical rooms.
    """
    mode = (meeting.mode or "").casefold()
    if mode in ("async", "asynchronous"):
        return []
    
    exact = []
    fallback = []
    for r in scenario.rooms:
        if r.capacity < meeting.section_headcount:
            continue
        if not department_ok(scenario, meeting, r):
            continue
        if room_type_ok(meeting, r, allow_general):
            if room_type_fallback(meeting, r):
                fallback.append(r)
            else:
                exact.append(r)
    # Return exact matches first, then fallback rooms
    return exact + fallback


def is_time_free(
    scenario: Scenario,
    placed: Dict[int, Placement],
    meeting: Meeting,
    day: int,
    start: int,
) -> bool:
    if is_async_meeting(meeting):
        return True
    duration = minutes(scenario, meeting.duration_slots)
    meeting_map = scenario.meeting_map()
    for placement in placed.values():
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
        if other.prof_id == meeting.prof_id or other.section_id == meeting.section_id:
            return False
    return True


def free_rooms(
    scenario: Scenario,
    placed: Dict[int, Placement],
    meeting: Meeting,
    day: int,
    start: int,
    allow_general: bool = False,
) -> List[RoomRef]:
    """Return free rooms for a meeting at a given time, prioritizing exact type matches.
    
    Async meetings don't need physical rooms.
    """
    mode = (meeting.mode or "").casefold()
    if mode in ("async", "asynchronous"):
        return []
    
    duration = minutes(scenario, meeting.duration_slots)
    meeting_map = scenario.meeting_map()
    busy_room_ids = set()
    for placement in placed.values():
        if placement.day != day:
            continue
        other = meeting_map[placement.meeting_id]
        other_duration = minutes(scenario, other.duration_slots)
        if overlaps(
            start, start + duration, placement.start, placement.start + other_duration
        ):
            busy_room_ids.add(placement.room_id)

    exact = []
    fallback = []
    for r in scenario.rooms:
        if r.id in busy_room_ids:
            continue
        if r.capacity < meeting.section_headcount:
            continue
        if not department_ok(scenario, meeting, r):
            continue
        if room_type_ok(meeting, r, allow_general):
            if room_type_fallback(meeting, r):
                fallback.append(r)
            else:
                exact.append(r)
    return exact + fallback
