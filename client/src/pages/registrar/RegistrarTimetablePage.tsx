// pages/registrar/RegistrarTimetablePage.tsx
// Standalone timetable view for the registrar: view, add, edit, delete, clear schedules.
import { useId, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useIsMutating } from '@tanstack/react-query';
import {
  AlertTriangle,
  CalendarDays,
  Download,
  LayoutGrid,
  List,
  Pencil,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  useSchedules,
  useScheduleRuns,
  useTeachers,
  useCourses,
  useSections,
  useRooms,
  useDepartments,
  useRunConflicts,
} from '../../hooks/Schedule.hooks';
import {
  useDeleteScheduledClass,
  useUpdateScheduledClass,
  useClearScheduledClasses,
  useExportSchedule,
  usePublishRun,
} from '../../hooks/GenerateManagement.hooks';
import { useToast } from '../../hooks/useToast';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  IconButton,
  LinkButton,
  LoadingState,
  Modal,
  PageHeader,
  SegmentedControl,
  SelectField,
  Table,
  TableContainer,
  TBody,
  TD,
  TH,
  THead,
  TR,
  TextField,
  type SegmentedOption,
} from '../../components/ui';
import type {
  Schedule,
  TeacherListItem,
  Course,
  Section,
  UnplacedMeeting,
} from '../../types/Types';
import { ResolveUnplacedModal } from '../../components/registrar/ResolveUnplacedModal';
import { DAY_LABELS } from '../../types/Types';
import {
  assignOverlapLanes,
  formatHour,
  placementFor,
  timetableRange,
} from '../../utils/timetableLayout';

const cleanTeacherName = (name: string) => name.replace(/^demo_/, '');

const splitSubject = (label: string) => {
  const parts = label.split(' - ');
  return {
    code: parts[0] ?? '',
    title: parts.slice(1).join(' - '),
  };
};

const TIME_SLOTS = [
  { label: '07:00', hour: 7 },
  { label: '08:00', hour: 8 },
  { label: '09:00', hour: 9 },
  { label: '10:00', hour: 10 },
  { label: '11:00', hour: 11 },
  { label: '12:00', hour: 12 },
  { label: '13:00', hour: 13 },
  { label: '14:00', hour: 14 },
  { label: '15:00', hour: 15 },
  { label: '16:00', hour: 16 },
];

const MODE_OPTIONS = [
  { value: 'sync', label: 'Synchronous' },
  { value: 'async', label: 'Asynchronous' },
  { value: 'lab', label: 'Laboratory' },
];

const DURATION_OPTIONS = [1, 2, 3];

type DayFilter = 'all' | '0' | '1' | '2' | '3' | '4';

type ConflictEntry = {
  class_id?: number;
  classes?: Array<{ id: number }>;
};
type ConflictDetails = Record<string, ConflictEntry[]>;

const CONFLICT_LABELS: Record<string, string> = {
  room_conflicts: 'Room double-bookings',
  professor_conflicts: 'Professor double-bookings',
  section_conflicts: 'Section double-bookings',
  capacity_violations: 'Rooms too small',
  availability_violations: 'Outside availability',
  consecutive_violations: 'Consecutive hours',
  daily_hours_violations: 'Daily hours',
};

const HARD_CONFLICT_KEYS = new Set([
  'room_conflicts',
  'professor_conflicts',
  'section_conflicts',
]);

type ConflictReason = {
  key: string;
  label: string;
  isHard: boolean;
};

type ClassConflictMeta = {
  reasons: ConflictReason[];
  hasHardConflict: boolean;
};

const conflictReasonsByClassId = (details: ConflictDetails | undefined) => {
  const map = new Map<number, ClassConflictMeta>();
  const add = (id: number | undefined, key: string, label: string, isHard: boolean) => {
    if (!id) return;
    const existing = map.get(id) ?? { reasons: [], hasHardConflict: false };
    if (!existing.reasons.some((item) => item.key === key)) {
      existing.reasons.push({ key, label, isHard });
    }
    if (isHard) existing.hasHardConflict = true;
    map.set(id, existing);
  };
  Object.entries(details ?? {}).forEach(([key, entries]) => {
    const label = CONFLICT_LABELS[key] ?? key;
    const isHard = HARD_CONFLICT_KEYS.has(key);
    entries.forEach((entry) => {
      add(entry.class_id, key, label, isHard);
      entry.classes?.forEach((item) => add(item.id, key, label, isHard));
    });
  });
  return map;
};

const IGNORED_SOFT_STORAGE_PREFIX = 'registrar-ignored-soft-conflicts:';

function readIgnoredSoftIds(runId: number | null): number[] {
  if (runId === null || typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem(`${IGNORED_SOFT_STORAGE_PREFIX}${runId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is number => typeof item === 'number')
      : [];
  } catch {
    return [];
  }
}

function writeIgnoredSoftIds(runId: number | null, ids: number[]) {
  if (runId === null || typeof window === 'undefined') return;
  try {
    if (ids.length === 0) {
      window.sessionStorage.removeItem(`${IGNORED_SOFT_STORAGE_PREFIX}${runId}`);
    } else {
      window.sessionStorage.setItem(
        `${IGNORED_SOFT_STORAGE_PREFIX}${runId}`,
        JSON.stringify(ids)
      );
    }
  } catch {
    // Ignore sessionStorage errors in private browsing or restricted frames.
  }
}

const programForSchedule = (schedule: Schedule) =>
  (schedule.section_program ?? '').trim().toUpperCase() ||
  schedule.section_name.trim().match(/^[A-Za-z]+/)?.[0]?.toUpperCase() ||
  '';

const formatTime = (value: string | null) =>
  value ? value.replace(/:00$/, '').slice(0, 5) : '—';

function calculateEndTime(startTime: string, durationSlots: number) {
  if (!startTime) return '—';
  const [hours, minutes] = startTime.split(':').map(Number);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return '—';
  const end = new Date(0, 0, 0, hours + durationSlots, minutes);
  return `${String(end.getHours()).padStart(2, '0')}:${String(
    end.getMinutes()
  ).padStart(2, '0')}`;
}

export default function RegistrarTimetablePage() {
  const editFormId = useId();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawRunParam = searchParams.get('run');
  const requestedRunId =
    rawRunParam && Number.isFinite(Number(rawRunParam)) && Number(rawRunParam) > 0
      ? Number(rawRunParam)
      : null;

  const { data: teachersData } = useTeachers();
  const { data: coursesData } = useCourses();
  const { data: sectionsData } = useSections();
  const { data: roomsData } = useRooms();

  const updateScheduledClassMutation = useUpdateScheduledClass();
  const deleteScheduledClassMutation = useDeleteScheduledClass();
  const clearScheduledClassesMutation = useClearScheduledClasses();
  const exportScheduleMutation = useExportSchedule();
  const publishRunMutation = usePublishRun();

  const teachers: TeacherListItem[] = teachersData ?? [];
  const courses: Course[] = coursesData ?? [];
  const sections: Section[] = sectionsData ?? [];
  const rooms = (roomsData ?? []) as { id: number; name: string }[];

  const [editingClassId, setEditingClassId] = useState<number | null>(null);
  const [editProfId, setEditProfId] = useState<number | null>(null);
  const [editSubjectId, setEditSubjectId] = useState<number | null>(null);
  const [editSectionId, setEditSectionId] = useState<number | null>(null);
  const [editRoom, setEditRoom] = useState<number | null>(null);
  const [editDay, setEditDay] = useState<number | null>(null);
  const [editStartTime, setEditStartTime] = useState('');
  const [editDurationSlots, setEditDurationSlots] = useState(1);
  const [editMode, setEditMode] = useState('sync');

  const [actionError, setActionError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [dayFilter, setDayFilter] = useState<DayFilter>('all');
  const [departmentFilter, setDepartmentFilter] = useState<
    number | 'all' | null
  >(null);
  const [programFilter, setProgramFilter] = useState<string>('');
  const [sectionFilter, setSectionFilter] = useState<number | null>(null);
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [resolvingMeeting, setResolvingMeeting] =
    useState<UnplacedMeeting | null>(null);
  const [showOnlyConflicts, setShowOnlyConflicts] = useState(false);
  const [dismissedConflictSignature, setDismissedConflictSignature] = useState<
    string | null
  >(null);
  const [ignoredOverrides, setIgnoredOverrides] = useState<
    Record<number, number[]>
  >({});

  const { data: departmentsData } = useDepartments();
  const departments = departmentsData ?? [];
  const effectiveDepartmentId =
    departmentFilter === 'all'
      ? null
      : (departmentFilter ?? departments[0]?.id ?? null);
  const generationInFlight =
    useIsMutating({ mutationKey: ['generate-schedule'] }) > 0;
  const { data: schedules, isLoading } = useSchedules({
    departmentId: effectiveDepartmentId,
    runId: requestedRunId,
    poll: generationInFlight,
  });
  const { data: campusSchedules } = useSchedules({
    runId: requestedRunId,
    poll: generationInFlight,
  });
  const { data: scheduleRuns } = useScheduleRuns({ poll: generationInFlight });

  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportFormat, setExportFormat] = useState<string | null>(null);

  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Schedule | null>(null);

  const scheduleList = schedules ?? [];
  const campusScheduleList = campusSchedules ?? [];
  const totalClasses = campusScheduleList.length;
  const runId = requestedRunId ?? scheduleList[0]?.run ?? campusScheduleList[0]?.run ?? null;
  const activeRun =
    scheduleRuns?.find((run) => run.id === runId) ?? scheduleRuns?.[0] ?? null;
  const viewedRun =
    runId !== null
      ? (scheduleRuns?.find((run) => run.id === runId) ?? null)
      : null;
  const activePublishedRunIds = new Set<number>();
  const seenPublishedTerms = new Set<number | null>();
  for (const run of [...(scheduleRuns ?? [])].sort(
    (a, b) =>
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime() ||
      b.id - a.id
  )) {
    const termKey = run.term ?? null;
    if (run.published && !seenPublishedTerms.has(termKey)) {
      seenPublishedTerms.add(termKey);
      activePublishedRunIds.add(run.id);
    }
  }
  const isViewedRunActivePublished = Boolean(
    viewedRun && activePublishedRunIds.has(viewedRun.id)
  );
  const canPublishViewedRun = Boolean(
    viewedRun &&
      viewedRun.status === 'feasible' &&
      viewedRun.class_count > 0 &&
      !isViewedRunActivePublished
  );

  const handlePublishViewedRun = () => {
    if (!viewedRun || !canPublishViewedRun) return;
    publishRunMutation.mutate(
      { runId: viewedRun.id },
      {
        onSuccess: () => {
          toast.addToast({
            type: 'success',
            title: `Schedule #${viewedRun.id} published`,
            description: 'This schedule is now the active published timetable.',
          });
        },
        onError: (error: Error) => {
          const msg = error.message || 'Unable to publish schedule.';
          setActionError(msg);
          toast.addToast({
            type: 'error',
            title: 'Could not publish schedule',
            description: msg,
          });
        },
      }
    );
  };
  const unplacedMeetings = activeRun?.unplaced ?? [];
  const programOptions = Array.from(
    new Set(scheduleList.map(programForSchedule).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b));
  const sectionOptions = Array.from(
    new Map(
      scheduleList
        .filter((schedule) => !programFilter || programForSchedule(schedule) === programFilter)
        .map((schedule) => [schedule.section_id, schedule.section_name])
    ).entries()
  ).sort((a, b) => a[1].localeCompare(b[1]));

  const { data: conflictDetails } = useRunConflicts(runId);
  const conflicts = conflictDetails as ConflictDetails | undefined;
  const conflictMetaMap = conflictReasonsByClassId(conflicts);
  const conflictTotal = Object.values(conflicts ?? {}).reduce(
    (total, entries) => total + entries.length,
    0
  );
  const conflictSignature = `${runId ?? 'none'}:${conflictTotal}:${JSON.stringify(
    conflicts ?? {}
  )}`;
  const ignoredSoftIds =
    runId !== null
      ? (ignoredOverrides[runId] ?? readIgnoredSoftIds(runId))
      : [];
  const ignoredSoftSet = new Set(ignoredSoftIds);
  const isClassIgnoredSoft = (classId: number) => {
    const meta = conflictMetaMap.get(classId);
    return Boolean(meta && !meta.hasHardConflict && ignoredSoftSet.has(classId));
  };
  const activeConflictClassIds = new Set(
    Array.from(conflictMetaMap.keys()).filter((id) => !isClassIgnoredSoft(id))
  );
  const conflictSchedules = campusScheduleList
    .filter((schedule) => conflictMetaMap.has(schedule.id))
    .sort(
      (a, b) => a.day - b.day || a.start_time.localeCompare(b.start_time)
    );
  const visibleConflictSchedules = conflictSchedules.filter(
    (schedule) => !isClassIgnoredSoft(schedule.id)
  );
  const ignoredSoftCount =
    conflictSchedules.length - visibleConflictSchedules.length;

  const handleIgnoreSoftConflict = (classId: number) => {
    if (runId === null || isClassIgnoredSoft(classId)) return;
    const meta = conflictMetaMap.get(classId);
    if (!meta || meta.hasHardConflict) return;
    const nextIds = Array.from(new Set([...ignoredSoftIds, classId]));
    writeIgnoredSoftIds(runId, nextIds);
    setIgnoredOverrides((prev) => ({ ...prev, [runId]: nextIds }));
    if (showOnlyConflicts && visibleConflictSchedules.length <= 1) {
      setShowOnlyConflicts(false);
    }
  };

  const handleRestoreIgnoredSoftConflicts = () => {
    if (runId === null) return;
    writeIgnoredSoftIds(runId, []);
    setIgnoredOverrides((prev) => ({ ...prev, [runId]: [] }));
  };

  const normalizedSearch = search.trim().toLowerCase();
  const searchedSchedules = scheduleList.filter((schedule) => {
    if (showOnlyConflicts && !activeConflictClassIds.has(schedule.id)) {
      return false;
    }
    if (programFilter && programForSchedule(schedule) !== programFilter) {
      return false;
    }
    if (sectionFilter !== null && schedule.section_id !== sectionFilter) {
      return false;
    }
    if (!normalizedSearch) return true;
    const cleaned = cleanTeacherName(schedule.prof_name).toLowerCase();
    return (
      cleaned.includes(normalizedSearch) ||
      schedule.prof_name.toLowerCase().includes(normalizedSearch)
    );
  });

  const filteredSchedules = searchedSchedules
    .filter(
      (schedule) =>
        dayFilter === 'all' || schedule.day === Number(dayFilter)
    )
    .sort((a, b) => {
      if (a.day !== b.day) return a.day - b.day;
      return a.start_time.localeCompare(b.start_time);
    });

  const dayOptions: SegmentedOption<DayFilter>[] = [
    {
      value: 'all',
      label: 'All days',
      count: searchedSchedules.length,
    },
    ...DAY_LABELS.map((label, index) => ({
      value: String(index) as DayFilter,
      label: label.slice(0, 3),
      count: searchedSchedules.filter((schedule) => schedule.day === index)
        .length,
    })),
  ];

  const handleOpenEdit = (schedule: Schedule) => {
    setEditingClassId(schedule.id);
    setEditProfId(schedule.prof_id ?? null);
    setEditSubjectId(schedule.subject_id ?? null);
    setEditSectionId(schedule.section_id ?? null);
    setEditRoom(schedule.room ?? null);
    setEditDay(schedule.day);
    setEditStartTime(schedule.start_time.slice(0, 5));
    setEditDurationSlots(schedule.duration_slots ?? 1);
    setEditMode(schedule.mode ?? 'sync');
  };

  const closeEditModal = () => {
    setEditingClassId(null);
    setEditProfId(null);
    setEditSubjectId(null);
    setEditSectionId(null);
    setEditRoom(null);
    setEditDay(null);
    setEditStartTime('');
    setEditDurationSlots(1);
    setEditMode('sync');
  };

  const handleSaveEdit = () => {
    if (editingClassId === null) return;

    const current =
      campusScheduleList.find((schedule) => schedule.id === editingClassId) ??
      scheduleList.find((schedule) => schedule.id === editingClassId);
    if (!current) return;

    const updateData: {
      room?: number | null;
      day?: number;
      start_time?: string;
      duration_slots?: number;
      mode?: string | null;
      prof_id?: number;
      subject_id?: number;
      section_id?: number;
    } = {};

    if (editRoom !== null && editRoom !== current.room) {
      updateData.room = editRoom;
    }
    if (editDay !== null && editDay !== current.day) {
      updateData.day = editDay;
    }
    if (
      editStartTime &&
      editStartTime !== current.start_time.slice(0, 5)
    ) {
      updateData.start_time = editStartTime;
    }
    if (editDurationSlots !== (current.duration_slots ?? 1)) {
      updateData.duration_slots = editDurationSlots;
    }
    if (editMode && editMode !== (current.mode ?? 'sync')) {
      updateData.mode = editMode;
    }
    if (editProfId !== null && editProfId !== current.prof_id) {
      updateData.prof_id = editProfId;
    }
    if (editSubjectId !== null && editSubjectId !== current.subject_id) {
      updateData.subject_id = editSubjectId;
    }
    if (editSectionId !== null && editSectionId !== current.section_id) {
      updateData.section_id = editSectionId;
    }

    if (Object.keys(updateData).length === 0) {
      closeEditModal();
      return;
    }

    updateScheduledClassMutation.mutate(
      {
        runId: current.run,
        classId: editingClassId,
        data: updateData,
      },
      {
        onSuccess: () => closeEditModal(),
        onError: (error: Error) => {
          setActionError(error.message || 'Failed to update class.');
        },
      }
    );
  };

  const handleConfirmDelete = () => {
    if (!pendingDelete) return;
    deleteScheduledClassMutation.mutate(
      { runId: pendingDelete.run, classId: pendingDelete.id },
      {
        onSuccess: () => setPendingDelete(null),
        onError: (error: Error) => {
          setPendingDelete(null);
          setActionError(error.message || 'Failed to delete class.');
        },
      }
    );
  };

  const handleConfirmClear = () => {
    if (!runId) return;
    clearScheduledClassesMutation.mutate(runId, {
      onSuccess: () => setClearConfirmOpen(false),
      onError: (error: Error) => {
        setClearConfirmOpen(false);
        setActionError(error.message || 'Failed to clear schedules.');
      },
    });
  };

  const selectedDepartment =
    departments.find((department) => department.id === effectiveDepartmentId) ??
    null;

  const handleExport = async (format: string) => {
    const exportRunId =
      runId ?? campusScheduleList[0]?.run ?? activeRun?.id ?? null;
    if (!exportRunId) {
      setActionError('No schedule data available to export.');
      setExportOpen(false);
      return;
    }

    setExportFormat(format);
    setExporting(true);

    try {
      const blob = await exportScheduleMutation.mutateAsync({
        runId: exportRunId,
        format,
        departmentId: effectiveDepartmentId,
      });
      const deptSlug = selectedDepartment
        ? selectedDepartment.name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '')
        : '';
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = deptSlug
        ? `timetable-${deptSlug}.${format}`
        : `timetable.${format}`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
      setExportOpen(false);
    } catch {
      setActionError('Failed to export timetable.');
      setExportOpen(false);
    } finally {
      setExporting(false);
      setExportFormat(null);
    }
  };

  const clearFilters = () => {
    setSearch('');
    setDayFilter('all');
    setDepartmentFilter('all');
    setProgramFilter('');
    setSectionFilter(null);
    setViewMode('list');
    setShowOnlyConflicts(false);
  };

  const toggleOnlyConflicts = () => {
    if (!showOnlyConflicts) {
      setSearch('');
      setDayFilter('all');
      setDepartmentFilter('all');
      setProgramFilter('');
      setSectionFilter(null);
      setViewMode('list');
    }
    setShowOnlyConflicts(!showOnlyConflicts);
  };

  const gridLanes = assignOverlapLanes(filteredSchedules);
  const { startHour: gridStartHour, endHour: gridEndHour } =
    timetableRange(filteredSchedules);
  const gridHours = Array.from(
    { length: gridEndHour - gridStartHour + 1 },
    (_, index) => gridStartHour + index
  );

  if (isLoading) {
    return (
      <section className='w-full space-y-6'>
        <PageHeader
          eyebrow='Registrar'
          title='Schedules'
          description='Review and adjust generated class schedules by department.'
        />
        <LoadingState label='Loading schedules…' />
      </section>
    );
  }

  return (
    <section className='w-full space-y-6'>
      <PageHeader
        eyebrow='Registrar'
        title='Schedules'
        description={
          selectedDepartment
            ? `${selectedDepartment.name} · ${filteredSchedules.length} visible (${totalClasses} total in run)`
            : `${totalClasses} scheduled class${totalClasses === 1 ? '' : 'es'} in the active run.`
        }
        actions={
          <>
            <Button
              variant='danger'
              icon={<Trash2 size={16} aria-hidden='true' />}
              onClick={() => setClearConfirmOpen(true)}
              disabled={totalClasses === 0}
              className='hidden md:inline-flex'
            >
              Clear all
            </Button>
            <Button
              variant='secondary'
              icon={<Download size={16} aria-hidden='true' />}
              onClick={() => setExportOpen(true)}
              disabled={totalClasses === 0}
              className='max-sm:h-9 max-sm:px-3 max-sm:text-body-sm'
            >
              Export
            </Button>
            <LinkButton
              to='/registrar/schedule-management'
              variant='secondary'
              icon={<RefreshCw size={16} aria-hidden='true' />}
              className='max-sm:h-9 max-sm:px-3 max-sm:text-body-sm'
            >
              Generate
            </LinkButton>
          </>
        }
      />

      {requestedRunId !== null && (
        <Alert
          tone='info'
          title={`Viewing Schedule #${requestedRunId}`}
          action={
            <div className='flex flex-wrap items-center gap-2'>
              {canPublishViewedRun && (
                <Button
                  size='sm'
                  loading={publishRunMutation.isPending}
                  onClick={handlePublishViewedRun}
                >
                  Publish Schedule
                </Button>
              )}
              <Button
                size='sm'
                variant='secondary'
                onClick={() => {
                  const next = new URLSearchParams(searchParams);
                  next.delete('run');
                  setSearchParams(next, { replace: true });
                }}
              >
                Return to latest
              </Button>
            </div>
          }
        >
          You are inspecting a previous schedule generation run.
        </Alert>
      )}

      {requestedRunId === null && canPublishViewedRun && viewedRun && (
        <Alert
          tone='info'
          title={`Schedule #${viewedRun.id} is ready to publish`}
          action={
            <Button
              size='sm'
              loading={publishRunMutation.isPending}
              onClick={handlePublishViewedRun}
            >
              Publish Schedule
            </Button>
          }
        >
          This feasible schedule has not been published yet.
        </Alert>
      )}

      {actionError && (
        <Alert
          tone='danger'
          title='Something went wrong'
          action={
            <IconButton
              label='Dismiss error'
              size='sm'
              onClick={() => setActionError(null)}
            >
              <X size={16} aria-hidden='true' />
            </IconButton>
          }
        >
          {actionError}
        </Alert>
      )}

      {conflictTotal > 0 &&
        dismissedConflictSignature !== conflictSignature &&
        (visibleConflictSchedules.length === 0 && ignoredSoftCount > 0 ? (
          <Card className='flex flex-wrap items-center justify-between gap-2 border-border bg-surface-secondary px-4 py-2.5'>
            <p className='text-body-sm text-text-secondary'>
              {ignoredSoftCount} soft schedule warning
              {ignoredSoftCount === 1 ? '' : 's'} ignored for this run.
            </p>
            <Button
              size='sm'
              variant='secondary'
              onClick={handleRestoreIgnoredSoftConflicts}
            >
              Restore ignored ({ignoredSoftCount})
            </Button>
          </Card>
        ) : (
          <Card className='border-danger/40 bg-danger-soft/20 p-4'>
            <div className='flex flex-wrap items-start justify-between gap-2'>
              <div className='flex min-w-0 flex-wrap items-center gap-2'>
                <AlertTriangle
                  size={17}
                  className='shrink-0 text-danger'
                  aria-hidden='true'
                />
                <h2 className='text-body font-semibold text-text-primary'>
                  Schedule conflicts
                </h2>
                <Badge tone='danger' size='sm'>
                  {visibleConflictSchedules.length}
                </Badge>
                <div className='flex flex-wrap gap-1.5'>
                  {Object.entries(conflicts ?? {})
                    .filter(([, entries]) => entries.length > 0)
                    .map(([key, entries]) => (
                      <Badge key={key} tone='neutral' size='sm'>
                        {CONFLICT_LABELS[key] ?? key}: {entries.length}
                      </Badge>
                    ))}
                </div>
              </div>
              <div className='flex shrink-0 flex-wrap items-center gap-1.5'>
                {ignoredSoftCount > 0 && (
                  <Button
                    size='sm'
                    variant='ghost'
                    onClick={handleRestoreIgnoredSoftConflicts}
                  >
                    Restore ignored ({ignoredSoftCount})
                  </Button>
                )}
                <Button
                  size='sm'
                  variant='secondary'
                  aria-pressed={showOnlyConflicts}
                  onClick={toggleOnlyConflicts}
                >
                  {showOnlyConflicts ? 'Show all classes' : 'Show only conflicts'}
                </Button>
                <IconButton
                  label='Dismiss conflicts'
                  size='sm'
                  onClick={() =>
                    setDismissedConflictSignature(conflictSignature)
                  }
                >
                  <X size={16} aria-hidden='true' />
                </IconButton>
              </div>
            </div>

            {visibleConflictSchedules.length > 0 && (
              <ul className='mt-3 max-h-56 divide-y divide-border-light overflow-y-auto rounded-control border border-border-light bg-surface'>
                {visibleConflictSchedules.map((schedule) => {
                  const subject = splitSubject(schedule.subject_label);
                  const meta = conflictMetaMap.get(schedule.id);
                  const reasons = meta?.reasons ?? [];
                  const canIgnore = Boolean(meta && !meta.hasHardConflict);
                  return (
                    <li
                      key={schedule.id}
                      className='flex flex-wrap items-center justify-between gap-2 px-3 py-2'
                    >
                      <div className='min-w-0'>
                        <p className='truncate text-body-sm font-medium text-text-primary'>
                          {subject.code} · {schedule.section_name} ·{' '}
                          {schedule.prof_name?.trim()
                            ? cleanTeacherName(schedule.prof_name)
                            : 'Unassigned professor'}
                        </p>
                        <div className='mt-0.5 flex flex-wrap items-center gap-1.5 text-caption text-text-secondary'>
                          <span>
                            {schedule.day_display} {formatTime(schedule.start_time)}–
                            {formatTime(schedule.end_time)} ·{' '}
                            {schedule.room_name ?? 'Online / Async'}
                          </span>
                          {reasons.map((reason) => (
                            <Badge
                              key={reason.key}
                              tone={reason.isHard ? 'danger' : 'warning'}
                              size='sm'
                            >
                              {reason.label}
                            </Badge>
                          ))}
                        </div>
                      </div>
                      <div className='flex shrink-0 items-center gap-1.5'>
                        {canIgnore && (
                          <Button
                            size='sm'
                            variant='ghost'
                            onClick={() => handleIgnoreSoftConflict(schedule.id)}
                          >
                            Ignore
                          </Button>
                        )}
                        <Button
                          size='sm'
                          variant='secondary'
                          icon={<Pencil size={13} aria-hidden='true' />}
                          onClick={() => handleOpenEdit(schedule)}
                        >
                          Edit
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        ))}

      {unplacedMeetings.length > 0 && (
        <Card className='border-warning-border bg-warning-soft/30 p-4'>
          <div className='flex flex-wrap items-center justify-between gap-2'>
            <div className='flex min-w-0 flex-wrap items-center gap-2'>
              <AlertTriangle
                size={17}
                className='shrink-0 text-warning'
                aria-hidden='true'
              />
              <h2 className='text-body font-semibold text-text-primary'>
                Unplaced classes
              </h2>
              <Badge tone='warning' size='sm'>
                {unplacedMeetings.length}
              </Badge>
              <span className='text-caption text-text-secondary'>
                Resolve individually or re-run with auto-assign.
              </span>
            </div>
            <LinkButton
              to='/registrar/schedule-management'
              size='sm'
              variant='secondary'
              className='whitespace-nowrap'
              icon={<Sparkles size={14} aria-hidden='true' />}
            >
              Re-run with auto-assign
            </LinkButton>
          </div>
          <ul className='mt-3 max-h-48 divide-y divide-border-light overflow-y-auto rounded-control border border-border-light bg-surface'>
            {unplacedMeetings.map((meeting) => (
              <li
                key={meeting.meeting_id}
                className='flex flex-wrap items-center justify-between gap-2 px-3 py-2'
              >
                <div className='min-w-0'>
                  <p className='truncate text-body-sm font-medium text-text-primary'>
                    {meeting.subject_code} — {meeting.subject_name}
                  </p>
                  <p className='text-caption text-text-secondary'>
                    {meeting.section_name} ·{' '}
                    {meeting.prof_label?.trim()
                      ? `Prof. ${cleanTeacherName(meeting.prof_label.trim())}`
                      : 'Unassigned professor'}{' '}
                    · {meeting.hours}h
                  </p>
                  {meeting.reason && (
                    <p className='text-caption text-text-tertiary'>
                      {meeting.reason}
                    </p>
                  )}
                </div>
                <Button
                  size='sm'
                  variant='secondary'
                  className='shrink-0 whitespace-nowrap'
                  disabled={meeting.assignment_id <= 0}
                  onClick={() => setResolvingMeeting(meeting)}
                >
                  Resolve
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className='space-y-2 rounded-card border border-border bg-surface p-2.5 sm:p-4'>
            <div className='flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between'>
              <div className='flex flex-col gap-2 sm:flex-row sm:items-end'>
                <TextField
                  id='timetable-search'
                  label='Filter by professor'
                  type='search'
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder='Search professor…'
                  containerClassName='w-full sm:max-w-xs'
                  className='max-sm:h-9'
                />
                <SelectField
                  id='timetable-department'
                  label='Department'
                  value={
                    effectiveDepartmentId === null
                      ? 'all'
                      : String(effectiveDepartmentId)
                  }
                  onChange={(event) => {
                    const value = event.target.value;
                    setDepartmentFilter(
                      value === 'all' || value === '' ? 'all' : Number(value)
                    );
                    setProgramFilter('');
                    setSectionFilter(null);
                    setViewMode('list');
                  }}
                  containerClassName='w-full sm:max-w-xs'
                  className='max-sm:h-9'
                >
                  <option value='all'>All Departments</option>
                  {departments.map((department) => (
                    <option key={department.id} value={String(department.id)}>
                      {department.name}
                    </option>
                  ))}
                </SelectField>
                <SelectField
                  id='timetable-program'
                  label='Program'
                  searchable
                  value={programFilter}
                  onChange={(event) => {
                    setProgramFilter(event.target.value);
                    setSectionFilter(null);
                    setViewMode('list');
                  }}
                  containerClassName='w-full sm:max-w-[10rem]'
                  className='max-sm:h-9'
                >
                  <option value=''>All Programs</option>
                  {programOptions.map((program) => (
                    <option key={program} value={program}>
                      {program}
                    </option>
                  ))}
                </SelectField>
                <SelectField
                  id='timetable-section'
                  label='Section'
                  value={sectionFilter === null ? '' : String(sectionFilter)}
                  onChange={(event) => {
                    const value = event.target.value;
                    const nextSection = value === '' ? null : Number(value);
                    setSectionFilter(nextSection);
                    setViewMode(nextSection === null ? 'list' : 'grid');
                  }}
                  containerClassName='w-full sm:max-w-xs'
                  className='max-sm:h-9'
                >
                  <option value=''>All Sections</option>
                  {sectionOptions.map(([id, name]) => (
                    <option key={id} value={String(id)}>
                      {name}
                    </option>
                  ))}
                </SelectField>
              </div>
              <div className='flex flex-wrap items-center justify-between gap-2 sm:justify-end'>
                <p className='text-caption text-text-secondary'>
                  Showing {filteredSchedules.length} of{' '}
                  {selectedDepartment ? scheduleList.length : totalClasses} classes
                </p>
                <Button
                  type='button'
                  size='sm'
                  variant='secondary'
                  className='hidden lg:inline-flex'
                  icon={
                    viewMode === 'list' ? (
                      <LayoutGrid size={15} aria-hidden='true' />
                    ) : (
                      <List size={15} aria-hidden='true' />
                    )
                  }
                  onClick={() => {
                    if (viewMode === 'list') {
                      if (sectionFilter === null && sectionOptions.length > 0) {
                        setSectionFilter(sectionOptions[0][0]);
                      }
                      setViewMode('grid');
                    } else {
                      setViewMode('list');
                    }
                  }}
                >
                  {viewMode === 'list' ? 'Grid View' : 'List View'}
                </Button>
              </div>
            </div>
            <SegmentedControl<DayFilter>
              options={dayOptions}
              value={dayFilter}
              onChange={setDayFilter}
              label='Filter timetable by day'
            />
          </div>

          {campusScheduleList.length === 0 ? (
            <EmptyState
              icon={CalendarDays}
              title='No scheduled classes yet'
              description='Generate a schedule on the Schedule Management page to populate the timetable.'
              action={
                <LinkButton
                  to='/registrar/schedule-management'
                  icon={<Sparkles size={16} aria-hidden='true' />}
                >
                  Generate a schedule
                </LinkButton>
              }
            />
          ) : filteredSchedules.length === 0 ? (
            <EmptyState
              icon={CalendarDays}
              title='No classes match your filters'
              description='Try a different professor, department, section, or day.'
              action={
                <Button variant='secondary' onClick={clearFilters}>
                  Clear filters
                </Button>
              }
            />
          ) : (
            <>
              {viewMode === 'grid' && filteredSchedules.length > 0 && (
                <div className='hidden overflow-auto rounded-card border border-border bg-surface lg:block lg:max-h-[68vh]'>
                  <div className='min-w-[920px]'>
                    <div
                      className='grid gap-px bg-border-light'
                      style={{
                        gridTemplateColumns: '72px repeat(6, minmax(0, 1fr))',
                        gridTemplateRows: `2.75rem repeat(${
                          gridEndHour - gridStartHour + 1
                        }, 5rem)`,
                      }}
                    >
                      <div className='sticky left-0 top-0 z-30 bg-surface' />
                      {DAY_LABELS.map((day) => (
                        <div
                          key={day}
                          className='sticky top-0 z-20 flex items-center justify-center border-b border-border-light bg-surface px-2 text-body-sm font-medium text-text-primary'
                        >
                          {day}
                        </div>
                      ))}

                      {gridHours.map((hour, index) => (
                        <div
                          key={hour}
                          className='sticky left-0 z-10 border-b border-border-light bg-surface'
                          style={{ gridColumn: 1, gridRow: index + 2 }}
                        >
                          <span className='flex h-full w-full items-start justify-end px-2 pt-1.5 text-caption leading-none text-text-secondary'>
                            {formatHour(hour)}
                          </span>
                        </div>
                      ))}

                      {filteredSchedules.map((schedule) => {
                        const placement = placementFor(schedule, gridStartHour);
                        const laneInfo = gridLanes.get(schedule) ?? {
                          lane: 0,
                          laneCount: 1,
                        };
                        const subject = splitSubject(schedule.subject_label);
                        const hasConflict = activeConflictClassIds.has(schedule.id);
                        const isAsync =
                          schedule.room === null ||
                          schedule.mode === 'async' ||
                          schedule.mode_display?.toLowerCase() === 'asynchronous';
                        return (
                          <button
                            key={schedule.id}
                            type='button'
                            onClick={() => handleOpenEdit(schedule)}
                            className={`flex min-h-0 min-w-0 flex-col justify-between gap-0.5 overflow-hidden rounded-control border p-1.5 text-left leading-tight transition hover:brightness-95 ${
                              laneInfo.laneCount > 1 ? 'my-1' : 'm-1'
                            } ${
                              hasConflict
                                ? 'border-danger/60 bg-danger-soft/60 text-danger'
                                : isAsync
                                  ? 'border-indigo-300 bg-indigo-50 text-indigo-900'
                                  : 'border-apple-green-300 bg-apple-green-50 text-apple-green-900'
                            }`}
                            style={{
                              gridColumn: placement.dayColumn,
                              gridRow: `${placement.startRow} / span ${placement.rowSpan}`,
                              ...(laneInfo.laneCount > 1
                                ? {
                                    width: `calc(${100 / laneInfo.laneCount}% - 4px)`,
                                    marginLeft: `calc(${
                                      (100 / laneInfo.laneCount) * laneInfo.lane
                                    }% + 2px)`,
                                  }
                                : {}),
                            }}
                            title={`${subject.code} · ${schedule.section_name} · ${cleanTeacherName(
                              schedule.prof_name
                            )} · ${placement.timeLabel} · ${
                              isAsync ? 'Online / Async' : schedule.room_name ?? 'Online'
                            } (Click to edit)`}
                          >
                            <div className='min-h-0 min-w-0'>
                              <p className='truncate text-[11px] font-semibold'>
                                {subject.code} · {schedule.section_name}
                              </p>
                              <p className='truncate text-[11px] opacity-85'>
                                {cleanTeacherName(schedule.prof_name)}
                              </p>
                            </div>
                            <p className='truncate text-[10px] font-medium opacity-80'>
                              {placement.timeLabel} ·{' '}
                              {isAsync ? 'Online / Async' : schedule.room_name ?? 'Online'}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              <div className={viewMode === 'list' || filteredSchedules.length === 0 ? 'hidden lg:block' : 'hidden'}>
                <TableContainer className='max-h-[65vh] overflow-y-auto'>
                  <Table className='min-w-[900px]'>
                    <THead>
                      <TR className='hover:bg-transparent'>
                        <TH className='sticky top-0 z-10 bg-surface-tertiary'>
                          Day
                        </TH>
                        <TH className='sticky top-0 z-10 bg-surface-tertiary'>
                          Time
                        </TH>
                        <TH className='sticky top-0 z-10 bg-surface-tertiary'>
                          Course
                        </TH>
                        <TH className='sticky top-0 z-10 bg-surface-tertiary'>
                          Section
                        </TH>
                        <TH className='sticky top-0 z-10 bg-surface-tertiary'>
                          Professor
                        </TH>
                        <TH className='sticky top-0 z-10 bg-surface-tertiary'>
                          Room
                        </TH>
                        <TH className='sticky top-0 z-10 bg-surface-tertiary'>
                          Mode
                        </TH>
                        <TH className='sticky top-0 z-10 bg-surface-tertiary text-right'>
                          Actions
                        </TH>
                      </TR>
                    </THead>
                    <TBody>
                      {filteredSchedules.map((schedule) => {
                        const subject = splitSubject(schedule.subject_label);
                        return (
                          <TR
                            key={schedule.id}
                            className={
                              activeConflictClassIds.has(schedule.id)
                                ? 'bg-danger-soft/40'
                                : undefined
                            }
                          >
                            <TD className='whitespace-nowrap text-text-secondary'>
                              {DAY_LABELS[schedule.day ?? 0]}
                            </TD>
                            <TD className='whitespace-nowrap text-text-secondary'>
                              {formatTime(schedule.start_time)} –{' '}
                              {formatTime(schedule.end_time)}
                            </TD>
                            <TD>
                              <p className='font-medium text-text-primary'>
                                {subject.code}
                              </p>
                              <p className='max-w-[220px] truncate text-caption text-text-secondary'>
                                {subject.title || '—'}
                              </p>
                            </TD>
                            <TD className='text-text-secondary'>
                              {schedule.section_name}
                            </TD>
                            <TD className='text-text-secondary'>
                              {cleanTeacherName(schedule.prof_name)}
                            </TD>
                            <TD className='text-text-secondary'>
                              {schedule.room_name ?? schedule.room ?? '—'}
                            </TD>
                            <TD>
                              <Badge tone='neutral'>
                                {schedule.mode_display ??
                                  schedule.mode ??
                                  '—'}
                              </Badge>
                            </TD>
                            <TD>
                              <div className='flex items-center justify-end gap-1'>
                                <Button
                                  variant='secondary'
                                  size='sm'
                                  icon={
                                    <Pencil size={14} aria-hidden='true' />
                                  }
                                  onClick={() => handleOpenEdit(schedule)}
                                >
                                  Edit
                                </Button>
                                <IconButton
                                  label={`Delete ${subject.code} on ${
                                    DAY_LABELS[schedule.day ?? 0]
                                  }`}
                                  variant='ghost'
                                  size='sm'
                                  onClick={() => setPendingDelete(schedule)}
                                >
                                  <Trash2 size={16} aria-hidden='true' />
                                </IconButton>
                              </div>
                            </TD>
                          </TR>
                        );
                      })}
                    </TBody>
                  </Table>
                </TableContainer>
              </div>

              <div className='space-y-3 lg:hidden'>
                {DAY_LABELS.map((dayLabel, dayIndex) => {
                  const dayClasses = filteredSchedules.filter(
                    (schedule) => schedule.day === dayIndex
                  );
                  if (dayClasses.length === 0) return null;

                  return (
                    <section key={dayLabel} className='space-y-1.5'>
                      <h2 className='flex items-center gap-2 text-body font-semibold text-text-primary'>
                        {dayLabel}
                        <Badge tone='neutral' size='sm'>
                          {dayClasses.length}
                        </Badge>
                      </h2>
                      <ul className='space-y-1.5'>
                        {dayClasses.map((schedule) => {
                          const subject = splitSubject(schedule.subject_label);
                          return (
                            <li key={schedule.id}>
                              <Card
                                className={
                                  activeConflictClassIds.has(schedule.id)
                                    ? 'border-danger/40 bg-danger-soft/40 p-3 sm:p-4'
                                    : 'p-3 sm:p-4'
                                }
                              >
                                <div className='flex items-start justify-between gap-2'>
                                  <div className='min-w-0'>
                                    <p className='text-body font-semibold text-text-primary'>
                                      {subject.code}
                                    </p>
                                    <p className='line-clamp-1 text-caption text-text-secondary'>
                                      {subject.title || '—'}
                                    </p>
                                  </div>
                                  <Badge tone='neutral' size='sm'>
                                    {schedule.mode_display ??
                                      schedule.mode ??
                                      '—'}
                                  </Badge>
                                </div>
                                <dl className='mt-2 grid grid-cols-2 gap-x-3 gap-y-0.5 text-caption'>
                                  <div>
                                    <dt className='text-text-tertiary'>Time</dt>
                                    <dd className='text-text-primary'>
                                      {formatTime(schedule.start_time)} –{' '}
                                      {formatTime(schedule.end_time)}
                                    </dd>
                                  </div>
                                  <div>
                                    <dt className='text-text-tertiary'>Room</dt>
                                    <dd className='text-text-primary'>
                                      {schedule.room_name ??
                                        schedule.room ??
                                        '—'}
                                    </dd>
                                  </div>
                                  <div>
                                    <dt className='text-text-tertiary'>Section</dt>
                                    <dd className='text-text-primary'>
                                      {schedule.section_name}
                                    </dd>
                                  </div>
                                  <div>
                                    <dt className='text-text-tertiary'>Professor</dt>
                                    <dd className='text-text-primary'>
                                      {cleanTeacherName(schedule.prof_name)}
                                    </dd>
                                  </div>
                                </dl>
                                <div className='mt-2 flex gap-2'>
                                  <Button
                                    variant='secondary'
                                    size='sm'
                                    className='flex-1'
                                    icon={
                                      <Pencil size={14} aria-hidden='true' />
                                    }
                                    onClick={() => handleOpenEdit(schedule)}
                                  >
                                    Edit
                                  </Button>
                                  <IconButton
                                    label={`Delete ${subject.code} on ${dayLabel}`}
                                    variant='secondary'
                                    size='sm'
                                    onClick={() => setPendingDelete(schedule)}
                                  >
                                    <Trash2 size={16} aria-hidden='true' />
                                  </IconButton>
                                </div>
                              </Card>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  );
                })}
              </div>
            </>
          )}

      <Modal
        open={exportOpen}
        onClose={() => {
          if (!exporting) setExportOpen(false);
        }}
        title='Export timetable'
        description={
          selectedDepartment
            ? `Exporting ${selectedDepartment.name}. Choose a format to download.`
            : 'Exporting all departments. Choose a format to download.'
        }
        size='sm'
        footer={
          <Button
            variant='secondary'
            onClick={() => setExportOpen(false)}
            disabled={exporting}
          >
            Cancel
          </Button>
        }
      >
        <div className='grid gap-2'>
          <Button
            variant='secondary'
            onClick={() => handleExport('csv')}
            loading={exporting && exportFormat === 'csv'}
            disabled={exporting}
          >
            CSV
          </Button>
          <Button
            variant='secondary'
            onClick={() => handleExport('xlsx')}
            loading={exporting && exportFormat === 'xlsx'}
            disabled={exporting}
          >
            Excel (XLSX)
          </Button>
          <Button
            variant='secondary'
            onClick={() => handleExport('pdf')}
            loading={exporting && exportFormat === 'pdf'}
            disabled={exporting}
          >
            PDF
          </Button>
        </div>
      </Modal>

      <ConfirmDialog
        open={clearConfirmOpen}
        onClose={() => setClearConfirmOpen(false)}
        onConfirm={handleConfirmClear}
        title='Clear all schedules?'
        description={`This removes all ${totalClasses} scheduled class${
          totalClasses === 1 ? '' : 'es'
        } from the active run. This action cannot be undone.`}
        confirmLabel='Clear all'
        loading={clearScheduledClassesMutation.isPending}
      />

      <ConfirmDialog
        open={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
        onConfirm={handleConfirmDelete}
        title='Delete scheduled class?'
        description={
          pendingDelete
            ? `${splitSubject(pendingDelete.subject_label).code} · Section ${
                pendingDelete.section_name
              } on ${DAY_LABELS[pendingDelete.day ?? 0]} at ${formatTime(
                pendingDelete.start_time
              )} will be removed from the timetable.`
            : ''
        }
        confirmLabel='Delete class'
        loading={deleteScheduledClassMutation.isPending}
      />

      {editingClassId !== null && (
        <Modal
          open
          onClose={closeEditModal}
          title='Edit class'
          description='Update the class details and save your changes.'
          size='lg'
          footer={
            <>
              <Button
                variant='secondary'
                onClick={closeEditModal}
                disabled={updateScheduledClassMutation.isPending}
              >
                Cancel
              </Button>
              <Button
                type='submit'
                form={editFormId}
                loading={updateScheduledClassMutation.isPending}
              >
                Save changes
              </Button>
            </>
          }
        >
          <form
            id={editFormId}
            onSubmit={(event) => {
              event.preventDefault();
              handleSaveEdit();
            }}
            className='grid gap-4 sm:grid-cols-2'
          >
            <SelectField
              id='edit-professor'
              label='Professor'
              value={editProfId ?? ''}
              onChange={(event) =>
                setEditProfId(
                  event.target.value ? Number(event.target.value) : null
                )
              }
            >
              <option value=''>Select professor</option>
              {teachers.map((teacher) => (
                <option key={teacher.id} value={teacher.id}>
                  {teacher.full_name}
                </option>
              ))}
            </SelectField>

            <SelectField
              id='edit-subject'
              label='Subject'
              value={editSubjectId ?? ''}
              onChange={(event) =>
                setEditSubjectId(
                  event.target.value ? Number(event.target.value) : null
                )
              }
            >
              <option value=''>Select subject</option>
              {courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.code} — {course.title}
                </option>
              ))}
            </SelectField>

            <SelectField
              id='edit-section'
              label='Section'
              value={editSectionId ?? ''}
              onChange={(event) =>
                setEditSectionId(
                  event.target.value ? Number(event.target.value) : null
                )
              }
            >
              <option value=''>Select section</option>
              {sections.map((section) => (
                <option key={section.id} value={section.id}>
                  {section.name}
                </option>
              ))}
            </SelectField>

            <SelectField
              id='edit-room'
              label='Room'
              value={editRoom ?? ''}
              onChange={(event) =>
                setEditRoom(
                  event.target.value ? Number(event.target.value) : null
                )
              }
            >
              <option value=''>Select room</option>
              {rooms.map((room) => (
                <option key={room.id} value={room.id}>
                  {room.name || `Room ${room.id}`}
                </option>
              ))}
            </SelectField>

            <SelectField
              id='edit-day'
              label='Day'
              value={editDay ?? ''}
              onChange={(event) =>
                setEditDay(
                  event.target.value ? Number(event.target.value) : null
                )
              }
            >
              {DAY_LABELS.map((day, index) => (
                <option key={day} value={index}>
                  {day}
                </option>
              ))}
            </SelectField>

            <SelectField
              id='edit-start-time'
              label='Start time'
              value={editStartTime}
              onChange={(event) => setEditStartTime(event.target.value)}
            >
              <option value=''>Select time</option>
              {TIME_SLOTS.map((slot) => (
                <option key={slot.label} value={slot.label}>
                  {slot.label}
                </option>
              ))}
            </SelectField>

            <SelectField
              id='edit-duration'
              label='Duration'
              value={editDurationSlots}
              onChange={(event) =>
                setEditDurationSlots(Number(event.target.value))
              }
            >
              {DURATION_OPTIONS.map((duration) => (
                <option key={duration} value={duration}>
                  {duration} slot{duration === 1 ? '' : 's'}
                </option>
              ))}
            </SelectField>

            <SelectField
              id='edit-mode'
              label='Mode'
              value={editMode}
              onChange={(event) => setEditMode(event.target.value)}
            >
              {MODE_OPTIONS.map((mode) => (
                <option key={mode.value} value={mode.value}>
                  {mode.label}
                </option>
              ))}
            </SelectField>

            <TextField
              id='edit-end-time'
              label='End time'
              value={calculateEndTime(editStartTime, editDurationSlots)}
              readOnly
              hint='Calculated from the start time and duration.'
              containerClassName='sm:col-span-2'
            />
          </form>
        </Modal>
      )}

      {resolvingMeeting && (
        <ResolveUnplacedModal
          runId={activeRun?.id ?? null}
          meeting={resolvingMeeting}
          onClose={() => setResolvingMeeting(null)}
        />
      )}
    </section>
  );
}
