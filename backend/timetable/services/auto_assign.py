from django.db import transaction
from django.db.models import Q, Sum

from catalog.models import ProfessorSubject, SectionSubject
from users.models import ProfessorPreference, Professors

from ..models import Assignment, AvailabilityWindow, MeetingSlot

# Program code -> subject-code prefixes that belong to that program.
PROGRAM_SUBJECT_PREFIXES = {
    "BSCS": {"COSC", "DCIT", "ITEC", "INSY"},
    "BSIT": {"COSC", "DCIT", "ITEC", "INSY"},
    "BSIS": {"COSC", "DCIT", "ITEC", "INSY"},
    "BSBM": {"BMGT", "SMGT"},
    "BSHM": {"BSHM"},
    "BSED": {"EDUC"},
    "BSOA": {"OFAD"},
    "BSPSYCH": {"PSYC"},
    "BAJ": {"JOUR"},
}

# Shared subjects that every program may take.
GENERAL_EDUCATION_PREFIXES = {
    "GNED",
    "FITT",
    "NSTP",
    "MATH",
    "PHYS",
    "BIO",
    "CHEM",
}

# Ordered keyword rules; the first matching department keyword wins, so
# "Department of Hospitality Management" maps to BSHM only, not BSBM.
DEPARTMENT_PROGRAM_RULES = (
    ("hospitality", {"BSHM"}),
    ("office administration", {"BSOA"}),
    ("teacher education", {"BSED"}),
    ("education", {"BSED"}),
    ("computer", {"BSCS", "BSIT", "BSIS"}),
    ("social sciences", {"BSPSYCH"}),
    ("psychology", {"BSPSYCH"}),
    ("languages", {"BAJ"}),
    ("communication", {"BAJ"}),
    ("management", {"BSBM"}),
)


def subject_prefix(code):
    """Return the leading alphabetic prefix of a subject code ('COSC 50')."""
    token = str(code or "").strip().split(" ")[0]
    return "".join(ch for ch in token if ch.isalpha()).upper()


def programs_for_department(department_name):
    """Program codes served by a department, derived from its name."""
    name = str(department_name or "").casefold()
    for keyword, programs in DEPARTMENT_PROGRAM_RULES:
        if keyword in name:
            return set(programs)
    return set()


def is_subject_eligible(program, subject_code):
    """True when a subject may be taught to the given program.

    Unknown legacy prefixes (CS, CC, IT...) stay eligible; the map only
    excludes prefixes we know belong to a different program.
    """
    prefix = subject_prefix(subject_code)
    if prefix in GENERAL_EDUCATION_PREFIXES:
        return True
    known_prefixes = set(GENERAL_EDUCATION_PREFIXES)
    for prefixes in PROGRAM_SUBJECT_PREFIXES.values():
        known_prefixes.update(prefixes)
    program = str(program or "").strip().upper()
    if (
        not program
        or program not in PROGRAM_SUBJECT_PREFIXES
        or prefix not in known_prefixes
    ):
        # Unknown program/prefix: do not silently drop the requirement.
        return True
    allowed = PROGRAM_SUBJECT_PREFIXES.get(program)
    return bool(allowed and prefix in allowed)


def _subject_hours(subject):
    lec_hours = subject.lec_hours or 0
    lab_hours = subject.lab_hours or 0
    if lec_hours <= 0 and lab_hours <= 0:
        lec_hours = subject.units or 0
    if lec_hours <= 0 and lab_hours <= 0:
        lec_hours = 1
    return lec_hours, lab_hours


def _term_loads(term):
    rows = (
        MeetingSlot.objects.filter(assignment__term=term)
        .values("assignment__prof_id")
        .annotate(hours=Sum("duration_slots"))
    )
    return {row["assignment__prof_id"]: row["hours"] or 0 for row in rows}


def _weekly_cap(professor):
    hours = professor.max_daily_hours
    if hours is None:
        hours = 8
    return hours * 5


def _availability_hours_by_professor():
    """Sum of non-overlapping weekly window hours per professor."""
    per_professor = {}
    rows = AvailabilityWindow.objects.values_list(
        "prof_id", "day", "start_time", "end_time"
    )
    for prof_id, day, start, end in rows:
        start_minutes = start.hour * 60 + start.minute
        end_minutes = end.hour * 60 + end.minute
        if end_minutes <= start_minutes:
            continue
        per_professor.setdefault(prof_id, {}).setdefault(day, []).append(
            (start_minutes, end_minutes)
        )

    totals = {}
    longest = {}
    for prof_id, days in per_professor.items():
        total_minutes = 0
        max_minutes = 0
        for intervals in days.values():
            intervals.sort()
            merged_start, merged_end = intervals[0]
            for start, end in intervals[1:]:
                if start <= merged_end:
                    merged_end = max(merged_end, end)
                else:
                    length = merged_end - merged_start
                    total_minutes += length
                    max_minutes = max(max_minutes, length)
                    merged_start, merged_end = start, end
            length = merged_end - merged_start
            total_minutes += length
            max_minutes = max(max_minutes, length)
        totals[prof_id] = total_minutes / 60
        longest[prof_id] = max_minutes / 60
    return totals, longest


def _effective_cap(professor, availability_hours):
    cap = _weekly_cap(professor)
    available = availability_hours.get(professor.id)
    if available is not None:
        cap = min(cap, available)
    return cap


def _availability_ledger():
    """Mutable per-professor window list used to reserve slot capacity."""
    per_professor = {}
    rows = AvailabilityWindow.objects.values_list(
        "prof_id",
        "day",
        "start_time",
        "end_time",
        "prof__max_daily_hours",
    )
    for prof_id, day, start, end, max_daily_hours in rows:
        start_minutes = start.hour * 60 + start.minute
        end_minutes = end.hour * 60 + end.minute
        if end_minutes <= start_minutes:
            continue
        daily_cap = (max_daily_hours or 8) * 60
        end_minutes = min(end_minutes, start_minutes + daily_cap)
        per_professor.setdefault(prof_id, {}).setdefault(day, []).append(
            (start_minutes, end_minutes)
        )

    ledger = {}
    for prof_id, days in per_professor.items():
        intervals = []
        for windows in days.values():
            windows.sort()
            merged_start, merged_end = windows[0]
            for start, end in windows[1:]:
                if start <= merged_end:
                    merged_end = max(merged_end, end)
                else:
                    intervals.append((merged_start, merged_end))
                    merged_start, merged_end = start, end
            intervals.append((merged_start, merged_end))
        ledger[prof_id] = intervals
    return ledger


def _take_window(ledger, professor_id, needed_hours):
    """Reserve a window long enough for the class; False when none remains."""
    windows = ledger.get(professor_id)
    if windows is None:
        return True
    needed_minutes = int(needed_hours * 60)
    for index, (start, end) in enumerate(windows):
        if end - start >= needed_minutes:
            windows[index] = (start + needed_minutes, end)
            return True
    return False


def _preference_index(term):
    """Return (subject_prefs, section_prefs) for the term.

    Only submitted/published preferences drive allocation; imported rows are
    committed as submitted. Section-specific rows are consulted before
    subject-only rows for the same professor/subject.
    """
    subject_prefs = {}
    section_prefs = {}
    rows = (
        ProfessorPreference.objects.filter(
            term=term, status__in=("submitted", "published")
        )
        .order_by("priority")
        .values("professor_id", "subject_id", "section_id", "priority", "meetings")
    )
    for row in rows:
        meetings = row.get("meetings") or []
        mode = (
            meetings[0].get("mode")
            if meetings and isinstance(meetings[0], dict)
            else None
        )
        entry = {
            "priority": row.get("priority") or 0,
            "mode": mode,
        }
        if row.get("section_id") is None:
            subject_prefs.setdefault(
                (row["professor_id"], row["subject_id"]), entry
            )
        else:
            section_prefs.setdefault(
                (
                    row["professor_id"],
                    row["subject_id"],
                    row["section_id"],
                ),
                entry,
            )
    return subject_prefs, section_prefs


def _preference_for(preferences, professor_id, subject_id, section_id):
    subject_prefs, section_prefs = preferences
    return section_prefs.get(
        (professor_id, subject_id, section_id)
    ) or subject_prefs.get((professor_id, subject_id))


def _qualified_professors(
    requirement,
    loads,
    preferences,
    department=None,
    availability_hours=None,
    longest_window_hours=None,
    needed_slot_hours=0,
):
    availability_hours = availability_hours or {}
    longest_window_hours = longest_window_hours or {}
    # Professors without availability windows stay eligible; matching windows
    # only add preference in scoring.
    available_prof_ids = set(
        AvailabilityWindow.objects.values_list("prof_id", flat=True).distinct()
    )
    qualifications = (
        ProfessorSubject.objects.filter(
            subject=requirement.subject,
            professor__user__is_active=True,
        )
        .select_related("professor__user", "professor__department")
        .order_by("professor_id")
    )
    if department is not None:
        qualifications = qualifications.filter(professor__department=department)

    candidates = []
    for qualification in qualifications:
        professor = qualification.professor
        weekly_cap = _effective_cap(professor, availability_hours)
        assigned_hours = loads.get(professor.id, 0)
        if assigned_hours >= weekly_cap:
            continue
        longest_window = longest_window_hours.get(professor.id)
        if (
            longest_window is not None
            and needed_slot_hours > longest_window
        ):
            continue
        score = _score_professor(
            qualification,
            requirement,
            loads,
            preferences,
            has_availability=professor.id in available_prof_ids,
        )
        candidates.append(
            (-score, assigned_hours, professor.id, professor)
        )

    candidates.sort()
    return candidates


def _subject_departments(subject_id):
    """Departments that claim a subject, derived from its ProfessorSubject links.

    Subjects carry no department field, so the qualification links are the only
    source of truth for "same department" fallback eligibility.
    """
    return set(
        ProfessorSubject.objects.filter(subject_id=subject_id)
        .exclude(professor__department__isnull=True)
        .values_list("professor__department_id", flat=True)
    )


def _department_fallback_professors(
    requirement,
    loads,
    department=None,
    availability_hours=None,
    longest_window_hours=None,
    needed_slot_hours=0,
):
    """Tier 2: any active professor in the subject's department, least-loaded first."""
    availability_hours = availability_hours or {}
    longest_window_hours = longest_window_hours or {}
    department_ids = _subject_departments(requirement.subject_id)
    if not department_ids:
        return []

    professors = Professors.objects.filter(
        user__is_active=True, department_id__in=department_ids
    ).select_related("user", "department")
    if department is not None:
        professors = professors.filter(department=department)

    candidates = []
    for professor in professors:
        # Tier 2 is a capacity fallback: it requires real availability windows.
        if professor.id not in availability_hours:
            continue
        if loads.get(professor.id, 0) >= _effective_cap(professor, availability_hours):
            continue
        longest_window = longest_window_hours.get(professor.id)
        if longest_window is not None and needed_slot_hours > longest_window:
            continue
        # Score 0 for everyone so the sort below is purely least-loaded first.
        candidates.append((0, loads.get(professor.id, 0), professor.id, professor))

    candidates.sort()
    return candidates


def _pick_candidate(
    candidates,
    loads,
    needed_hours,
    availability_hours=None,
    availability_ledger=None,
):
    availability_hours = availability_hours or {}
    for _, _, _, professor in candidates:
        weekly_cap = _effective_cap(professor, availability_hours)
        if loads.get(professor.id, 0) + needed_hours <= weekly_cap:
            if availability_ledger is None or _take_window(
                availability_ledger, professor.id, needed_hours
            ):
                return professor
    return None


def _score_professor(
    qualification, requirement, loads, preferences, has_availability
):
    professor = qualification.professor
    score = 50 if qualification.is_preferred else 0

    if has_availability:
        score += 10

    department = professor.department
    program = requirement.section.program
    if department and program and program.upper() in programs_for_department(
        department.name
    ):
        score += 15

    preference = _preference_for(
        preferences,
        professor.id,
        requirement.subject_id,
        requirement.section_id,
    )
    if preference is not None:
        priority = preference.get("priority") or 0
        # 0 is the model default (unset); only explicit 1..n ranks matter.
        if priority > 0:
            score += max(0, 40 - min(priority, 8) * 5)

    weekly_cap = _weekly_cap(professor)
    if weekly_cap:
        load_ratio = loads.get(professor.id, 0) / weekly_cap
        score += max(0, int((1 - load_ratio) * 10))

    return score


@transaction.atomic
def auto_assign_professors(
    term, replace_auto=False, department=None, section_ids=None, subject_ids=None
):
    if replace_auto:
        stale = Assignment.objects.filter(
            term=term,
            source=Assignment.Source.AUTO,
        )
        if department is not None:
            # Never delete another department's auto loads.
            stale = stale.filter(prof__department=department)
        stale.delete()

    existing_keys = set(
        Assignment.objects.filter(term=term).values_list("section_id", "subject_id")
    )
    # Imported sections are global (term=None) because Section.name is unique;
    # the assignment itself is always written with this term.
    requirements = (
        SectionSubject.objects.filter(
            Q(section__term=term) | Q(section__term__isnull=True),
            Q(term=term) | Q(term__isnull=True),
            is_active=True,
            section__is_active=True,
            subject__is_active=True,
        )
        .filter(Q(subject__semester__isnull=True) | Q(subject__semester=term.semester))
        .select_related("section", "subject")
        .order_by("section_id", "subject__code")
    )

    if department is not None:
        programs = programs_for_department(department.name)
        requirements = (
            requirements.filter(section__program__in=programs)
            if programs
            else requirements.none()
        )

    # Import-batch scope: an empty scope must mean "nothing", never "everything".
    if section_ids is not None:
        requirements = (
            requirements.filter(section_id__in=section_ids)
            if section_ids
            else requirements.none()
        )
    elif subject_ids is not None:
        requirements = (
            requirements.filter(subject_id__in=subject_ids)
            if subject_ids
            else requirements.none()
        )

    loads = _term_loads(term)
    preferences = _preference_index(term)
    availability_hours, longest_window_hours = (
        _availability_hours_by_professor()
    )
    availability_ledger = _availability_ledger()
    requirements = list(requirements)
    total_requirements = len(requirements)

    created = []
    skipped = 0
    unassigned = []

    for requirement in requirements:
        if requirement.term_id != term.id and not is_subject_eligible(
            requirement.section.program, requirement.subject.code
        ):
            # Term-scoped links come from the curriculum, which is authoritative;
            # global legacy links still respect the program/prefix guard.
            continue

        key = (requirement.section_id, requirement.subject_id)
        if key in existing_keys:
            skipped += 1
            continue

        lec_hours, lab_hours = _subject_hours(requirement.subject)
        needed_hours = lec_hours + lab_hours
        candidates = _qualified_professors(
            requirement,
            loads,
            preferences,
            department=department,
            availability_hours=availability_hours,
            longest_window_hours=longest_window_hours,
            needed_slot_hours=max(lec_hours, lab_hours),
        )
        professor = _pick_candidate(
            candidates,
            loads,
            needed_hours,
            availability_hours,
            availability_ledger,
        )

        if professor is None:
            # Tier 1 is exhausted for this requirement; fall back to any active
            # professor in the subject's own department before giving up.
            professor = _pick_candidate(
                _department_fallback_professors(
                    requirement,
                    loads,
                    department=department,
                    availability_hours=availability_hours,
                    longest_window_hours=longest_window_hours,
                    needed_slot_hours=max(lec_hours, lab_hours),
                ),
                loads,
                needed_hours,
                availability_hours,
                availability_ledger,
            )

        if professor is None:
            unassigned.append(
                {
                    "section_id": requirement.section_id,
                    "section_name": requirement.section.name,
                    "subject_id": requirement.subject_id,
                    "subject_code": requirement.subject.code,
                    "subject_title": requirement.subject.title,
                    "reason": "No qualified or same-department professor with capacity.",
                }
            )
            continue

        preference = _preference_for(
            preferences,
            professor.id,
            requirement.subject_id,
            requirement.section_id,
        )
        lecture_mode = (
            MeetingSlot.Mode.ASYNC
            if preference and preference.get("mode") in {"async", "asynchronous"}
            else MeetingSlot.Mode.SYNC
        )

        assignment = Assignment.objects.create(
            prof=professor,
            subject=requirement.subject,
            section=requirement.section,
            term=term,
            source=Assignment.Source.AUTO,
        )

        slots = []
        order = 1
        if lec_hours > 0:
            slots.append(
                MeetingSlot(
                    assignment=assignment,
                    order=order,
                    mode=lecture_mode,
                    duration_slots=lec_hours,
                )
            )
            order += 1
        if lab_hours > 0:
            slots.append(
                MeetingSlot(
                    assignment=assignment,
                    order=order,
                    mode=MeetingSlot.Mode.LAB,
                    duration_slots=lab_hours,
                )
            )
        MeetingSlot.objects.bulk_create(slots)

        loads[professor.id] = loads.get(professor.id, 0) + needed_hours
        existing_keys.add(key)
        created.append(
            {
                "assignment_id": assignment.id,
                "professor_id": professor.id,
                "professor_name": str(professor),
                "section_id": requirement.section_id,
                "section_name": requirement.section.name,
                "subject_id": requirement.subject_id,
                "subject_code": requirement.subject.code,
                "subject_title": requirement.subject.title,
                "lec_hours": lec_hours,
                "lab_hours": lab_hours,
            }
        )

    return {
        "term": term.name,
        "created": len(created),
        "skipped_existing": skipped,
        "unmatched": len(unassigned),
        "requirements": total_requirements,
        # Preserve keys existing callers rely on.
        "created_count": len(created),
        "skipped": skipped,
        "unassigned": unassigned,
        "unassigned_count": len(unassigned),
        "created_items": created,
    }
