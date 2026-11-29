from django.db import transaction
from django.db.models import Q, Sum

from catalog.models import ProfessorSubject, SectionSubject
from users.models import ProfessorPreference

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


def _qualified_professors(requirement, loads, preferences, department=None):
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
        weekly_cap = _weekly_cap(professor)
        assigned_hours = loads.get(professor.id, 0)
        if assigned_hours >= weekly_cap:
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


def _pick_candidate(candidates, loads, needed_hours):
    for _, _, _, professor in candidates:
        weekly_cap = _weekly_cap(professor)
        if loads.get(professor.id, 0) + needed_hours <= weekly_cap:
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
def auto_assign_professors(term, replace_auto=False, department=None):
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

    loads = _term_loads(term)
    preferences = _preference_index(term)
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
            requirement, loads, preferences, department=department
        )
        professor = _pick_candidate(candidates, loads, needed_hours)

        if professor is None:
            unassigned.append(
                {
                    "section_id": requirement.section_id,
                    "section_name": requirement.section.name,
                    "subject_id": requirement.subject_id,
                    "subject_code": requirement.subject.code,
                    "subject_title": requirement.subject.title,
                    "reason": "No qualified professor with capacity.",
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
