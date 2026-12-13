"""Helpers for the meetings a scheduler run could not place."""

from catalog.models import ProfessorSubject
from users.models import Professors

from ..models import Assignment, AvailabilityWindow, BusyBlock

from ..analytics.conflicts import audit_conflicts
from ..engines.scenario import (
    DAY_NAMES,
    Availability,
    Busy,
    Meeting,
    Placement,
    Scenario,
)
from ..engines.slots import (
    cap_breaches,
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


def _prof_display(prof_label: str) -> str:
    """Format a professor label for error/reason messages."""
    name = (prof_label or "").strip()
    if name.startswith("demo_"):
        name = name[len("demo_"):]
    return f"Prof. {name}" if name else "Unassigned professor"


def _meeting_from_assignment(
    assignment, mode, duration_slots, meeting_id, prof=None
) -> Meeting:
    prof = prof or assignment.prof
    return Meeting(
        meeting_id=meeting_id,
        assignment_id=assignment.pk,
        prof_id=prof.pk,
        prof_label=str(prof),
        subject_label=str(assignment.subject),
        section_id=assignment.section_id,
        section_name=assignment.section.name,
        section_headcount=assignment.section.headcount,
        duration_slots=duration_slots,
        department=prof.department.name if prof.department else "",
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

        prof_display = _prof_display(meeting.prof_label)
        if not _is_async(meeting) and not rooms:
            reason = (
                f"{prof_display} — no laboratory room with enough capacity is available."
                if _is_lab(meeting)
                else f"{prof_display} — no room with enough capacity is available."
            )
        elif not times:
            has_windows = any(
                window.prof_id == meeting.prof_id
                for window in scenario.availability
            )
            reason = (
                f"{prof_display} — no availability windows were submitted."
                if not has_windows
                else f"{prof_display} — outside availability or daily/consecutive limits."
            )
        else:
            reason = f"{prof_display} — no conflict-free slot was found within the time limit."

        code, title = _split_label(meeting.subject_label)
        entries.append(
            {
                "meeting_id": meeting_id,
                "assignment_id": meeting.assignment_id,
                "prof_label": meeting.prof_label,
                "department": meeting.department,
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


def _assignment_meeting(entry, prof=None):
    assignment = Assignment.objects.select_related(
        "prof__department", "subject", "section"
    ).get(pk=entry["assignment_id"])
    return _meeting_from_assignment(
        assignment,
        entry.get("mode"),
        int(entry.get("duration_slots") or 1),
        0,
        prof=prof,
    )


def _candidate_scenario(scenario, professor):
    """Scenario copy that knows a candidate professor's windows, busy blocks and caps.

    ``build_scenario`` only loads these for professors who already hold an
    assignment in the term, but a reassignment candidate may hold none yet.
    """
    availability = [
        row for row in scenario.availability if row.prof_id != professor.pk
    ] + [
        Availability(
            prof_id=professor.pk,
            day=window.day,
            start=window.start_time.hour * 60 + window.start_time.minute,
            end=window.end_time.hour * 60 + window.end_time.minute,
            is_preferred=window.is_preferred,
        )
        for window in AvailabilityWindow.objects.filter(prof=professor)
    ]
    busy = [
        row for row in scenario.busy if row.prof_id != professor.pk
    ] + [
        Busy(
            prof_id=professor.pk,
            day=block.day,
            start=block.start_time.hour * 60 + block.start_time.minute,
            end=block.end_time.hour * 60 + block.end_time.minute,
        )
        for block in BusyBlock.objects.filter(prof=professor)
    ]
    daily_hours = dict(scenario.prof_daily_hours)
    daily_hours[professor.pk] = professor.max_daily_hours
    max_consecutive = dict(scenario.prof_max_consecutive)
    max_consecutive[professor.pk] = professor.max_consecutive
    return Scenario(
        rooms=scenario.rooms,
        meetings=scenario.meetings,
        availability=availability,
        busy=busy,
        prof_daily_hours=daily_hours,
        prof_max_consecutive=max_consecutive,
        day_ranges=scenario.day_ranges,
        slot_minutes=scenario.slot_minutes,
    )


def _option_rows(
    scenario, placed, meeting, allow_general, limit, ignore_caps=False
):
    """Slot rows for one meeting, excluding every hard overlap."""
    strict_slots = (
        set(legal_time_slots(scenario, meeting, placed)) if ignore_caps else None
    )
    rows = []
    for day, start in legal_time_slots(
        scenario, meeting, placed, ignore_caps=ignore_caps
    ):
        if strict_slots is not None and (day, start) in strict_slots:
            continue
        if not is_time_free(scenario, placed, meeting, day, start):
            continue
        if _is_async(meeting):
            rooms = [None]
        else:
            rooms = free_rooms(
                scenario, placed, meeting, day, start, allow_general
            )
        end = start + minutes(scenario, meeting.duration_slots)
        labels = (
            cap_breaches(scenario, placed, meeting, day, start)
            if ignore_caps
            else []
        )
        for room in rooms:
            rows.append(
                {
                    "day": day,
                    "day_display": DAY_NAMES[day],
                    "start_time": f"{start // 60:02d}:{start % 60:02d}",
                    "end_time": f"{end // 60:02d}:{end % 60:02d}",
                    "room_id": room.id if room else None,
                    "room_name": room.name if room else "No room (async)",
                    "prof_id": meeting.prof_id,
                    "labels": labels,
                }
            )
            if len(rows) >= limit:
                return rows
    return rows


def _alternate_professors(
    scenario, placed, assignment, entry, allow_general, limit=5
):
    """Same-department professors who can host this meeting, preferred first."""
    department_id = assignment.prof.department_id
    if department_id is None:
        return []

    qualified_ids = set(
        ProfessorSubject.objects.filter(
            subject=assignment.subject, professor__department_id=department_id
        ).values_list("professor_id", flat=True)
    )
    # Someone who already holds this subject+section+term cannot take it again
    # (unique_prof_subject_section_term).
    taken_ids = set(
        Assignment.objects.filter(
            subject=assignment.subject,
            section=assignment.section,
            term=assignment.term,
        ).values_list("prof_id", flat=True)
    )

    rows = []
    for professor in (
        Professors.objects.filter(
            user__is_active=True, department_id=department_id
        )
        .exclude(pk=assignment.prof_id)
        .select_related("user", "department")
    ):
        if professor.pk in taken_ids:
            continue
        meeting = _assignment_meeting(entry, prof=professor)
        options = _option_rows(
            _candidate_scenario(scenario, professor), placed, meeting, allow_general, 5
        )
        if not options:
            continue
        rows.append(
            {
                "prof_id": professor.pk,
                "prof_label": str(professor),
                "department": professor.department.name,
                # is_preferred means "has a ProfessorSubject preference link",
                # not the ProfessorSubject.is_preferred flag.
                "is_preferred": professor.pk in qualified_ids,
                "options": options,
            }
        )

    rows.sort(key=lambda row: (not row["is_preferred"], row["prof_label"]))
    return rows[:limit]


def suggest_slots(run, entry, allow_general=False, limit=10):
    """Resolve options for an unplaced meeting.

    Returns strict conflict-free options; when none exist it also returns
    overlap-free slots that only breach the professor's daily/consecutive caps
    and same-department professors who could take the meeting instead.
    """
    empty = {"options": [], "relaxed_options": [], "alternate_professors": []}
    if int(entry.get("assignment_id") or 0) <= 0:
        return empty

    scenario, placed = run_scenario_and_placements(run)
    meeting = _assignment_meeting(entry)
    options = _option_rows(scenario, placed, meeting, allow_general, limit)
    if options:
        return {**empty, "options": options}

    assignment = Assignment.objects.select_related(
        "prof__department", "subject", "section"
    ).get(pk=entry["assignment_id"])
    return {
        "options": [],
        "relaxed_options": _option_rows(
            scenario, placed, meeting, allow_general, limit, ignore_caps=True
        ),
        "alternate_professors": _alternate_professors(
            scenario, placed, assignment, entry, allow_general
        ),
    }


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


def validate_slot(
    run,
    entry,
    day,
    start_time,
    room_id,
    allow_general=False,
    prof_id=None,
    allow_caps=False,
):
    """Return the chosen room, or raise ValueError when the slot is invalid.

    Hard double-booking (professor, section, room) is never relaxed. Only the
    daily/consecutive caps can be waived by the registrar via ``allow_caps``.
    """
    scenario, placed = run_scenario_and_placements(run)
    prof = None
    if prof_id is not None:
        prof = Professors.objects.filter(pk=int(prof_id)).select_related(
            "department"
        ).first()
        if prof is None:
            raise ValueError("That professor does not exist.")
    meeting = _assignment_meeting(entry, prof=prof)
    start = start_time.hour * 60 + start_time.minute
    if prof is not None:
        scenario = _candidate_scenario(scenario, prof)

    prof_display = _prof_display(meeting.prof_label)
    if (day, start) not in legal_time_slots(
        scenario, meeting, placed, ignore_caps=allow_caps
    ):
        raise ValueError(f"{prof_display} — that time is not available for this meeting.")
    if not is_time_free(scenario, placed, meeting, day, start):
        raise ValueError(f"{prof_display} — that time conflicts with another class.")
    if _is_async(meeting):
        return None

    rooms = free_rooms(
        scenario, placed, meeting, day, start, allow_general
    )
    room = next((candidate for candidate in rooms if candidate.id == room_id), None)
    if room is None:
        raise ValueError(f"{prof_display} — that room is not free for this meeting.")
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
