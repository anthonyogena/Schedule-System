"""Pure-Python scheduling data structures.

This module intentionally imports nothing from Django so the solver engines
can run standalone (and be tested without a database).
"""

from dataclasses import dataclass, field
from typing import Dict, List, Optional, Tuple

# Default opening hours, expressed as minutes since midnight.
# Monday-Friday 07:00-19:00, Saturday 07:00-13:00.
DEFAULT_DAY_RANGES: Dict[int, Tuple[int, int]] = {
    0: (7 * 60, 19 * 60),
    1: (7 * 60, 19 * 60),
    2: (7 * 60, 19 * 60),
    3: (7 * 60, 19 * 60),
    4: (7 * 60, 19 * 60),
    5: (7 * 60, 13 * 60),
}

SLOT_MINUTES = 60

DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]

ROOM_TYPE_LABORATORY = "laboratory"
ROOM_TYPE_LECTURE = "lecture"
ROOM_TYPE_GENERAL = "general"


def minutes_to_clock(minutes: int) -> str:
    hour, minute = divmod(minutes, 60)
    return f"{hour:02d}:{minute:02d}"


def room_type_from_name(name: str) -> str:
    """Infer a room type from its name.

    The catalog has no room-type column, so the importer contract is to encode
    the type in the name (for example "CS Lecture Room 1" or
    "CS Computer Laboratory 1").
    """
    normalized = (name or "").casefold()
    if "laboratory" in normalized or "lab" in normalized:
        return ROOM_TYPE_LABORATORY
    if "lecture" in normalized:
        return ROOM_TYPE_LECTURE
    return ROOM_TYPE_GENERAL


@dataclass(frozen=True)
class RoomRef:
    id: int
    name: str
    capacity: int
    department: str = ""
    building: str = ""
    room_type: str = ""

    def __post_init__(self):
        if not self.room_type:
            object.__setattr__(self, "room_type", room_type_from_name(self.name))


@dataclass(frozen=True)
class Availability:
    prof_id: int
    day: int
    start: int
    end: int
    is_preferred: bool = False


@dataclass(frozen=True)
class Busy:
    prof_id: int
    day: int
    start: int
    end: int


@dataclass(frozen=True)
class Meeting:
    meeting_id: int
    assignment_id: int
    prof_id: int
    prof_label: str
    subject_label: str
    section_id: int
    section_name: str
    section_headcount: int
    duration_slots: int
    department: str = ""
    mode: str = ""


@dataclass
class Scenario:
    rooms: List[RoomRef] = field(default_factory=list)
    meetings: List[Meeting] = field(default_factory=list)
    availability: List[Availability] = field(default_factory=list)
    busy: List[Busy] = field(default_factory=list)
    prof_daily_hours: Dict[int, int] = field(default_factory=dict)
    prof_max_consecutive: Dict[int, int] = field(default_factory=dict)
    day_ranges: Dict[int, Tuple[int, int]] = field(
        default_factory=lambda: dict(DEFAULT_DAY_RANGES)
    )
    slot_minutes: int = SLOT_MINUTES
    fixed_meetings: List[Meeting] = field(default_factory=list)
    fixed_placements: Dict[int, Placement] = field(default_factory=dict)

    def __post_init__(self):
        if self.slot_minutes < 1:
            raise ValueError("slot_minutes must be a positive integer")
        for day, (start, end) in self.day_ranges.items():
            if day not in range(len(DAY_NAMES)):
                raise ValueError(f"day_ranges key must be between 0 and 5, got {day}")
            if start < 0 or end <= start:
                raise ValueError(
                    f"day_ranges[{day}] must have 0 <= start < end, got ({start}, {end})"
                )

    def meeting_map(self) -> Dict[int, Meeting]:
        mapping = {m.meeting_id: m for m in self.fixed_meetings}
        mapping.update({m.meeting_id: m for m in self.meetings})
        return mapping

    def room_map(self) -> Dict[int, RoomRef]:
        return {r.id: r for r in self.rooms}

    def max_daily_hours(self, prof_id: int) -> int:
        return self.prof_daily_hours.get(prof_id, 8)

    def max_consecutive(self, prof_id: int) -> int:
        return self.prof_max_consecutive.get(prof_id, 3)


@dataclass(frozen=True)
class Placement:
    meeting_id: int
    day: int
    start: int
    room_id: Optional[int] = None


@dataclass
class PlacedClass:
    assignment_id: int
    meeting_id: int
    prof_id: int
    section_id: int
    day: int
    start: int
    duration_slots: int
    room_id: Optional[int] = None
    mode: str = ""


@dataclass
class RunResult:
    algorithm: str
    feasible: bool
    runtime_ms: float
    soft_score: Optional[float] = None
    classes: List[PlacedClass] = field(default_factory=list)
    violations: List[str] = field(default_factory=list)
    warnings: List[str] = field(default_factory=list)
    unplaced: List[int] = field(default_factory=list)
    breakdown: Dict[str, float] = field(default_factory=dict)
