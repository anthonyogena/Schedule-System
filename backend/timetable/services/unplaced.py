"""Helpers for the meetings a scheduler run could not place."""

from ..models import Assignment

from ..analytics.conflicts import audit_conflicts
from ..engines.scenario import DAY_NAMES, Meeting, Placement
from ..engines.slots import (
    free_rooms,
    is_time_free,
    legal_rooms,
    legal_time_slots,
    minutes,
)
from ..scenario_builder import build_scenario


def _is_async(meeting: Meeting) -> bool:
    return (meeting.mode or "").casefold() in ("async", "asynchronous")


def _is_lab(meeting: Meeting) -> bool:
    return (meeting.mode or "").casefold() in ("lab", "laboratory")


def _split_label(label: str):
    code, _, title = (label or "").partition(" - ")
    return code, title or code


def _meeting_from_assignment(
    assignment, mode, duration_slots, meeting_id
) -> Meeting:
    return Meeting(
        meeting_id=meeting_id,
        assignment_id=assignment.pk,
        prof_id=assignment.prof_id,
        prof_label=str(assignment.prof),
        subject_label=str(assignment.subject),
        section_id=assignment.section_id,
        section_name=assignment.section.name,
        section_headcount=assignment.section.headcount,
        duration_slots=duration_slots,
        department=(
            assignment.prof.department.name if assignment.prof.department else ""
        ),
        mode=mode,
    )


def describe_unplaced(scenario, meeting_ids):
    """Return readable, persistable details for every unplaced meeting."""
    meeting_map = scenario.meeting_map()
    entries = []
    for meeting_id in meeting_ids:
        meeting = meeting_map[meeting_id]
        times = legal_time_slots(scenario, meeting, {})
        rooms = [] if _is_async(meeting) else legal_rooms(scenario, meeting)

        if not _is_async(meeting) and not rooms:
            reason = (
                "No laboratory room with enough capacity is available."
                if _is_lab(meeting)
                else "No room with enough capacity is available."
            )
        elif not times:
            has_windows = any(
                window.prof_id == meeting.prof_id
                for window in scenario.availability
            )
            reason = (
                "No availability windows were submitted for this professor."
                if not has_windows
                else "Outside the professor's availability or daily/consecutive "
                "limits."
            )
        else:
            reason = "No conflict-free slot was found within the time limit."

        code, title = _split_label(meeting.subject_label)
        entries.append(
            {
                "meeting_id": meeting_id,
                "assignment_id": meeting.assignment_id,
                "prof_label": meeting.prof_label,
                "subject_code": code,
                "subject_name": title,
                "section_name": meeting.section_name,
                "mode": meeting.mode or "",
                "duration_slots": meeting.duration_slots,
                "hours": meeting.duration_slots * scenario.slot_minutes / 60,
                "reason": reason,
            }
        )
    return entries


def run_scenario_and_placements(run):
    """Rebuild the engine scenario around the classes already saved in the run."""
    scenario = build_scenario(term=run.term)
    scenario.meetings = []
    placed = {}
    classes = run.classes.select_related(
        "assignment__prof__department", "assignment__subject", "assignment__section"
    )
    for scheduled in classes:
        meeting = _meeting_from_assignment(
            scheduled.assignment,
            scheduled.mode,
            scheduled.duration_slots,
            scheduled.pk,
        )
        scenario.meetings.append(meeting)
        placed[scheduled.pk] = Placement(
            meeting_id=scheduled.pk,
            day=scheduled.day,
            start=scheduled.start_time.hour * 60 + scheduled.start_time.minute,
            room_id=scheduled.room_id,
        )
    return scenario, placed


def _assignment_meeting(entry):
    assignment = Assignment.objects.select_related(
        "prof__department", "subject", "section"
    ).get(pk=entry["assignment_id"])
    return _meeting_from_assignment(
        assignment,
        entry.get("mode"),
        int(entry.get("duration_slots") or 1),
        0,
    )


def suggest_slots(run, entry, allow_general=False, limit=10):
    """Return conflict-free (day, start, room) options for an unplaced meeting."""
    if int(entry.get("assignment_id") or 0) <= 0:
        return []

    scenario, placed = run_scenario_and_placements(run)
    meeting = _assignment_meeting(entry)

    options = []
    for day, start in legal_time_slots(scenario, meeting, placed):
        if not is_time_free(scenario, placed, meeting, day, start):
            continue
        if _is_async(meeting):
            rooms = [None]
        else:
            rooms = free_rooms(
                scenario, placed, meeting, day, start, allow_general
            )
        end = start + minutes(scenario, meeting.duration_slots)
        for room in rooms:
            options.append(
                {
                    "day": day,
                    "day_display": DAY_NAMES[day],
                    "start_time": f"{start // 60:02d}:{start % 60:02d}",
                    "end_time": f"{end // 60:02d}:{end % 60:02d}",
                    "room_id": room.id if room else None,
                    "room_name": room.name if room else "No room (async)",
                }
            )
            if len(options) >= limit:
                return options
    return options


def general_room_available(run, entry):
    """True when a general-room override can add rooms for this meeting."""
    if int(entry.get("assignment_id") or 0) <= 0:
        return False
    scenario, placed = run_scenario_and_placements(run)
    meeting = _assignment_meeting(entry)
    if _is_async(meeting):
        return False
    return len(legal_rooms(scenario, meeting, allow_general=True)) > len(
        legal_rooms(scenario, meeting)
    )


def validate_slot(run, entry, day, start_time, room_id, allow_general=False):
    """Return the chosen room, or raise ValueError when the slot is invalid."""
    scenario, placed = run_scenario_and_placements(run)
    meeting = _assignment_meeting(entry)
    start = start_time.hour * 60 + start_time.minute

    if (day, start) not in legal_time_slots(scenario, meeting, placed):
        raise ValueError("That time is not available for this meeting.")
    if not is_time_free(scenario, placed, meeting, day, start):
        raise ValueError("That time conflicts with another class.")
    if _is_async(meeting):
        return None

    rooms = free_rooms(
        scenario, placed, meeting, day, start, allow_general
    )
    room = next((candidate for candidate in rooms if candidate.id == room_id), None)
    if room is None:
        raise ValueError("That room is not free for this meeting.")
    return room


def refresh_run_state(run, update_status=True):
    """Recompute feasibility from saved classes and the unplaced list."""
    summary = audit_conflicts(
        run.classes.select_related(
            "assignment__prof__user",
            "assignment__subject",
            "assignment__section",
            "room",
        )
    )["summary"]
    hard_overlaps = summary["double_bookings"]
    unplaced_count = len(run.unplaced or [])
    status = (
        run.Status.FEASIBLE
        if hard_overlaps == 0 and unplaced_count == 0
        else run.Status.INFEASIBLE
    )
    if update_status and run.status != status:
        run.status = status
        run.save(update_fields=["status"])
    return unplaced_count, hard_overlaps
