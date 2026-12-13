"""Build an engines Scenario from Django ORM rows.

This is the only Django-touching piece of the solver. It stays out of the
``engines`` package so that package remains importable without a database.
"""

from django.db.models import Q

from catalog.models import ProfessorSubject, Room
from users.models import Professors, ProfessorPreference

from .engines.scenario import Availability, Busy, Meeting, Placement, RoomRef, Scenario
from .models import AcademicTerm, Assignment, AvailabilityWindow, BusyBlock
from .services.auto_assign import programs_for_department


def _to_minutes(value):
    return value.hour * 60 + value.minute


def department_assignment_q(department, prefix=""):
    """Return a Q matching Assignment rows belonging to a department."""
    programs = programs_for_department(department.name)
    query = Q(**{f"{prefix}prof__department_id": department.id})
    if programs:
        query |= Q(**{f"{prefix}section__program__in": programs})
    return query


def get_active_term():
    """Get the currently active academic term."""
    return AcademicTerm.objects.filter(is_active=True).first()


def build_scenario(
    term=None,
    section_ids=None,
    assignment_ids=None,
    department=None,
    locked_classes=None,
) -> Scenario:
    """
    Build a scenario for the given term.
    If term is None, uses the active term.

    ``section_ids`` / ``assignment_ids`` optionally narrow the scenario to an
    import batch. ``department`` scopes generation to one department while
    optional ``locked_classes`` preserve other departments' placed slots.
    """
    if term is None:
        term = get_active_term()
        if term is None:
            raise ValueError("No active term found. Set a term as active or pass one explicitly.")

    rooms = [
        RoomRef(
            id=r.pk,
            name=r.name,
            capacity=r.capacity,
            department=r.department.name if r.department else "",
            building=r.building or "",
            # Default/imported rooms infer their type from the name; only an
            # explicit lecture/laboratory choice overrides that.
            room_type=r.room_type if r.room_type in ("lecture", "laboratory") else "",
        )
        for r in Room.objects.filter(is_active=True).select_related("department")
    ]

    meetings = []
    meeting_id = 1
    assignments = Assignment.objects.select_related(
        "prof__user", "prof__department", "subject", "section"
    ).prefetch_related("meetings").filter(
        term=term,
        section__is_active=True,
        subject__is_active=True,
        prof__user__is_active=True,
    )
    if department is not None:
        assignments = assignments.filter(department_assignment_q(department))
    if section_ids is not None or assignment_ids is not None:
        assignments = assignments.filter(
            Q(section_id__in=section_ids or [])
            | Q(pk__in=assignment_ids or [])
        )
    for assignment in assignments:
        headcount = assignment.section.headcount
        dept_name = (
            assignment.prof.department.name if assignment.prof.department else ""
        )
        for slot in assignment.meetings.all():
            meetings.append(
                Meeting(
                    meeting_id=meeting_id,
                    assignment_id=assignment.pk,
                    prof_id=assignment.prof_id,
                    prof_label=str(assignment.prof),
                    subject_label=str(assignment.subject),
                    section_id=assignment.section_id,
                    section_name=assignment.section.name,
                    section_headcount=headcount,
                    duration_slots=slot.duration_slots,
                    department=dept_name,
                    mode=slot.mode,
                )
            )
            meeting_id += 1

    fixed_meetings = []
    fixed_placements = {}
    if locked_classes:
        for idx, sc in enumerate(locked_classes, start=1):
            fid = -idx
            sc_assign = sc.assignment
            dept_name = (
                sc_assign.prof.department.name if sc_assign.prof.department else ""
            )
            fixed_meetings.append(
                Meeting(
                    meeting_id=fid,
                    assignment_id=sc.assignment_id,
                    prof_id=sc_assign.prof_id,
                    prof_label=str(sc_assign.prof),
                    subject_label=str(sc_assign.subject),
                    section_id=sc_assign.section_id,
                    section_name=sc_assign.section.name,
                    section_headcount=sc_assign.section.headcount,
                    duration_slots=sc.duration_slots,
                    department=dept_name,
                    mode=sc.mode or "",
                )
            )
            fixed_placements[fid] = Placement(
                meeting_id=fid,
                day=sc.day,
                start=_to_minutes(sc.start_time),
                room_id=sc.room_id,
            )

    prof_ids = (
        set(Assignment.objects.filter(term=term).values_list("prof_id", flat=True))
        | {m.prof_id for m in meetings}
        | {m.prof_id for m in fixed_meetings}
    )

    availability = [
        Availability(
            prof_id=window.prof_id,
            day=window.day,
            start=_to_minutes(window.start_time),
            end=_to_minutes(window.end_time),
            is_preferred=window.is_preferred,
        )
        for window in AvailabilityWindow.objects.filter(prof_id__in=prof_ids)
    ]

    busy = [
        Busy(
            prof_id=block.prof_id,
            day=block.day,
            start=_to_minutes(block.start_time),
            end=_to_minutes(block.end_time),
        )
        for block in BusyBlock.objects.filter(prof_id__in=prof_ids)
    ]

    profs_qs = Professors.objects.filter(pk__in=prof_ids)
    prof_daily_hours = {prof.pk: prof.max_daily_hours for prof in profs_qs}
    prof_max_consecutive = {prof.pk: prof.max_consecutive for prof in profs_qs}

    return Scenario(
        rooms=rooms,
        meetings=meetings,
        availability=availability,
        busy=busy,
        prof_daily_hours=prof_daily_hours,
        prof_max_consecutive=prof_max_consecutive,
        fixed_meetings=fixed_meetings,
        fixed_placements=fixed_placements,
    )


def build_scenario_from_published_preferences(term=None) -> Scenario:
    """
    Build a scenario from published ProfessorPreferences for the given term.
    Uses published preferences as HARD constraints - engine MUST place these meetings.
    """
    if term is None:
        term = get_active_term()
        if term is None:
            raise ValueError("No active term found. Set a term as active or pass one explicitly.")

    rooms = [
        RoomRef(
            id=r.pk,
            name=r.name,
            capacity=r.capacity,
            department=r.department.name if r.department else "",
            building=r.building or "",
            room_type=r.room_type if r.room_type in ("lecture", "laboratory") else "",
        )
        for r in Room.objects.filter(is_active=True).select_related("department")
    ]

    meetings = []
    meeting_id = 1

    prefs = ProfessorPreference.objects.filter(
        term=term,
        status="published",
        # Imported preferred-subject rows have no section/meetings and cannot
        # be placed; ignore them instead of crashing on pref.section.
        section__isnull=False,
        section__is_active=True,
        subject__is_active=True,
        professor__user__is_active=True,
    ).select_related(
        "professor__department", "professor__user", "subject", "section"
    )

    # Department heads mark a professor-subject assignment asynchronous; those
    # meetings keep their duration (teaching load / section hours) but need no
    # physical room, which the engines infer from mode="async".
    modalities = {
        (prof_id, subject_id): modality
        for prof_id, subject_id, modality in ProfessorSubject.objects.filter(
            professor__assignments__term=term
        ).values_list("professor_id", "subject_id", "modality")
    }

    for pref in prefs:
        headcount = pref.section.headcount
        department = pref.professor.department.name if pref.professor.department else ""
        prof_label = str(pref.professor)
        subject_label = str(pref.subject)
        asynchronous = (
            modalities.get((pref.professor_id, pref.subject_id)) == "asynchronous"
        )

        for slot in pref.meetings:
            meetings.append(
                Meeting(
                    meeting_id=meeting_id,
                    assignment_id=0,
                    prof_id=pref.professor_id,
                    prof_label=prof_label,
                    subject_label=subject_label,
                    section_id=pref.section_id,
                    section_name=pref.section.name,
                    section_headcount=headcount,
                    duration_slots=slot["duration_slots"],
                    department=department,
                    mode="async" if asynchronous else slot["mode"],
                )
            )
            meeting_id += 1

    availability = [
        Availability(
            prof_id=window.prof_id,
            day=window.day,
            start=_to_minutes(window.start_time),
            end=_to_minutes(window.end_time),
            is_preferred=window.is_preferred,
        )
        for window in AvailabilityWindow.objects.filter(prof__assignments__term=term).distinct()
    ]

    busy = [
        Busy(
            prof_id=block.prof_id,
            day=block.day,
            start=_to_minutes(block.start_time),
            end=_to_minutes(block.end_time),
        )
        for block in BusyBlock.objects.filter(prof__assignments__term=term).distinct()
    ]

    prof_daily_hours = {
        prof.pk: prof.max_daily_hours for prof in Professors.objects.filter(assignments__term=term).distinct()
    }
    prof_max_consecutive = {
        prof.pk: prof.max_consecutive for prof in Professors.objects.filter(assignments__term=term).distinct()
    }

    return Scenario(
        rooms=rooms,
        meetings=meetings,
        availability=availability,
        busy=busy,
        prof_daily_hours=prof_daily_hours,
        prof_max_consecutive=prof_max_consecutive,
    )
