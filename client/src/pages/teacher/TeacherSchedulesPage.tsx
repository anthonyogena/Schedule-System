import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Clock3, LayoutGrid, List, MapPin } from 'lucide-react';
import { useDepartments, useSchedules, useTerms } from '../../hooks/Schedule.hooks';
import { useMe } from '../../hooks/useAuth';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  LoadingState,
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
} from '../../components/ui';
import { ClassDetailModal } from '../../components/calendar/ClassDetailModal';
import type { PublicClass, Schedule } from '../../types/Types';
import {
  assignOverlapLanes,
  formatHour,
  formatTime,
  placementFor,
  timeToHours,
  timetableRange,
} from '../../utils/timetableLayout';

const DAYS = [
  { label: 'Monday', short: 'Mon' },
  { label: 'Tuesday', short: 'Tue' },
  { label: 'Wednesday', short: 'Wed' },
  { label: 'Thursday', short: 'Thu' },
  { label: 'Friday', short: 'Fri' },
  { label: 'Saturday', short: 'Sat' },
];

type DayFilter = 'all' | '0' | '1' | '2' | '3' | '4' | '5';

const isAsynchronous = (schedule: Schedule) =>
  schedule.room === null ||
  schedule.mode === 'async' ||
  schedule.mode_display?.toLowerCase() === 'asynchronous';

const cleanProfessorName = (name?: string | null) =>
  (name ?? '').replace(/^demo_/, '').trim();

const programForSchedule = (schedule: Schedule) =>
  (schedule.section_program ?? '').trim().toUpperCase() ||
  schedule.section_name.trim().match(/^[A-Za-z]+/)?.[0]?.toUpperCase() ||
  '';

const splitSubject = (label: string) => {
  const parts = label.split(' - ');
  return {
    code: parts[0] ?? label,
    title: parts.slice(1).join(' - '),
  };
};

function toPublicClass(schedule: Schedule): PublicClass {
  const { code, title } = splitSubject(schedule.subject_label);
  return {
    id: schedule.id,
    day: schedule.day,
    day_name: schedule.day_display,
    start_time: schedule.start_time,
    end_time: schedule.end_time ?? schedule.start_time,
    duration_slots: schedule.duration_slots,
    subject: {
      code,
      title,
      description: schedule.subject_description ?? '',
    },
    section: {
      id: schedule.section_id,
      name: schedule.section_name,
      program: schedule.section_program ?? null,
      year_level: null,
    },
    room: schedule.room_name
      ? { id: schedule.room ?? 0, name: schedule.room_name, building: '' }
      : null,
    professor: {
      id: schedule.prof_id,
      name: cleanProfessorName(schedule.prof_name) || 'Unassigned',
      department: schedule.department_name ?? null,
    },
    mode: schedule.mode,
    mode_display: schedule.mode_display,
    department_name: schedule.department_name ?? null,
  };
}

export default function TeacherSchedulesPage({
  isDepartmentHeadView = false,
}: {
  isDepartmentHeadView?: boolean;
}) {
  const { data: user } = useMe({ enabled: true });
  const teacherId = user?.professor?.id;
  const { data: terms } = useTerms();
  const { data: headedDepartments } = useDepartments({
    headed: 'me',
    enabled: isDepartmentHeadView,
  });
  const headedDepartment = headedDepartments?.[0] ?? null;

  const canTogglePersonal = Boolean(teacherId);
  const [viewScope, setViewScope] = useState<'department' | 'personal'>(
    'department'
  );
  const effectiveScope: 'department' | 'personal' = isDepartmentHeadView
    ? viewScope === 'personal' && canTogglePersonal
      ? 'personal'
      : 'department'
    : 'personal';

  const [dayFilter, setDayFilter] = useState<DayFilter>('all');
  const [programFilter, setProgramFilter] = useState<string>('');
  const [sectionFilter, setSectionFilter] = useState<string>('');
  const [selectedSchedule, setSelectedSchedule] = useState<Schedule | null>(null);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>(() =>
    isDepartmentHeadView
      ? 'list'
      : typeof window !== 'undefined' && window.innerWidth < 768
        ? 'list'
        : 'grid'
  );
  const gridRef = useRef<HTMLDivElement>(null);

  const { data: schedules, isLoading, isError } = useSchedules(
    effectiveScope === 'department'
      ? { scope: 'department', enabled: isDepartmentHeadView }
      : { teacherId, enabled: !!teacherId }
  );

  const resolvedSchedules: Schedule[] = useMemo(
    () => schedules ?? [],
    [schedules]
  );

  const sortedSchedules = useMemo(
    () =>
      [...resolvedSchedules].sort(
        (a, b) =>
          a.day - b.day ||
          timeToHours(a.start_time) - timeToHours(b.start_time)
      ),
    [resolvedSchedules]
  );

  const programOptions = useMemo(() => {
    const programs = new Set<string>();
    for (const schedule of sortedSchedules) {
      const prog = programForSchedule(schedule);
      if (prog) programs.add(prog);
    }
    return Array.from(programs).sort((a, b) => a.localeCompare(b));
  }, [sortedSchedules]);

  const sectionOptions = useMemo(() => {
    const map = new Map<number, string>();
    for (const schedule of sortedSchedules) {
      if (programFilter && programForSchedule(schedule) !== programFilter) {
        continue;
      }
      if (schedule.section_id && schedule.section_name) {
        map.set(schedule.section_id, schedule.section_name);
      }
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [sortedSchedules, programFilter]);

  const scopedSchedules = useMemo(
    () =>
      sortedSchedules.filter((schedule) => {
        if (
          effectiveScope === 'department' &&
          programFilter &&
          programForSchedule(schedule) !== programFilter
        ) {
          return false;
        }
        if (sectionFilter && String(schedule.section_id) !== sectionFilter) {
          return false;
        }
        return true;
      }),
    [sortedSchedules, effectiveScope, programFilter, sectionFilter]
  );

  const filteredSchedules = useMemo(
    () =>
      dayFilter === 'all'
        ? scopedSchedules
        : scopedSchedules.filter(
            (schedule) => String(schedule.day) === dayFilter
          ),
    [scopedSchedules, dayFilter]
  );

  const gridLanes = useMemo(
    () => assignOverlapLanes(filteredSchedules),
    [filteredSchedules]
  );

  const { startHour, endHour } = useMemo(
    () => timetableRange(filteredSchedules),
    [filteredSchedules]
  );

  const hours = useMemo(
    () =>
      Array.from(
        { length: endHour - startHour + 1 },
        (_, index) => startHour + index
      ),
    [startHour, endHour]
  );

  const dayOptions = [
    { value: 'all' as const, label: 'All days', count: scopedSchedules.length },
    ...DAYS.map((day, index) => ({
      value: String(index) as Exclude<DayFilter, 'all'>,
      label: day.short,
      count: scopedSchedules.filter((schedule) => schedule.day === index).length,
    })),
  ];

  useEffect(() => {
    gridRef.current?.scrollTo({ top: 0, left: 0 });
  }, [
    schedules,
    dayFilter,
    programFilter,
    sectionFilter,
    effectiveScope,
    startHour,
    endHour,
  ]);

  const activeTerm = (terms ?? []).find((term) => term.is_active);
  const termLabel = activeTerm?.name ?? 'No active term';
  const showProfInBlock = isDepartmentHeadView && effectiveScope === 'department';
  const showCardView = viewMode === 'list';

  return (
    <section className='w-full space-y-6'>
      <PageHeader
        eyebrow={
          isDepartmentHeadView
            ? headedDepartment?.name || 'Department Head'
            : user?.role === 'department_head'
              ? 'Department Head'
              : 'Teacher'
        }
        title={isDepartmentHeadView ? 'Schedules' : 'My schedules'}
        description={
          isDepartmentHeadView
            ? `${termLabel} · ${
                effectiveScope === 'department'
                  ? 'Viewing entire department schedule'
                  : 'Viewing your personal classes'
              }`
            : termLabel
        }
        actions={
          isDepartmentHeadView && canTogglePersonal ? (
            <SegmentedControl<'department' | 'personal'>
              label='Schedule scope'
              options={[
                { value: 'department', label: 'Department Schedule' },
                { value: 'personal', label: 'My Schedule' },
              ]}
              value={effectiveScope}
              onChange={(next) => {
                setViewScope(next);
                setProgramFilter('');
                setSectionFilter('');
                setDayFilter('all');
                setViewMode(next === 'department' ? 'list' : 'grid');
              }}
            />
          ) : undefined
        }
      />

      {isLoading ? (
        <LoadingState label='Loading schedules…' />
      ) : isError ? (
        <Alert tone='danger' title='Unable to load schedules'>
          Please refresh the page or try again later.
        </Alert>
      ) : resolvedSchedules.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title='No schedules yet'
          description={
            effectiveScope === 'department'
              ? 'No classes have been scheduled for your department in the active term yet.'
              : 'Your weekly timetable will appear here once classes are scheduled.'
          }
        />
      ) : (
        <>
          <div className='space-y-3 rounded-card border border-border bg-surface p-3 sm:p-4'>
            <div className='flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between'>
              {effectiveScope === 'department' ? (
                <div className='flex flex-col gap-3 sm:flex-row sm:items-end'>
                  <SelectField
                    id='dept-schedule-program'
                    label='Program'
                    searchable
                    value={programFilter}
                    onValueChange={(value) => {
                      setProgramFilter(value);
                      setSectionFilter('');
                      setViewMode('list');
                    }}
                    containerClassName='w-full sm:w-40'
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
                    id='dept-schedule-section'
                    label='Section'
                    value={sectionFilter}
                    onValueChange={(value) => {
                      setSectionFilter(value);
                      setViewMode(value === '' ? 'list' : 'grid');
                    }}
                    containerClassName='w-full sm:w-56'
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
              ) : (
                <div className='flex flex-col gap-3 sm:flex-row sm:items-end'>
                  <SelectField
                    id='personal-schedule-section'
                    label='Section'
                    value={sectionFilter}
                    onValueChange={(value) => setSectionFilter(value)}
                    containerClassName='w-full sm:w-56'
                    className='max-sm:h-9'
                  >
                    <option value=''>All Sections</option>
                    {sectionOptions.map(([id, name]) => (
                      <option key={id} value={String(id)}>
                        {name}
                      </option>
                    ))}
                  </SelectField>
                  <p className='text-body-sm text-text-secondary sm:pb-2'>
                    Showing {filteredSchedules.length} class
                    {filteredSchedules.length === 1 ? '' : 'es'}
                  </p>
                </div>
              )}

              <div className='hidden items-center gap-2 lg:flex'>
                <Button
                  type='button'
                  size='sm'
                  variant='secondary'
                  icon={
                    viewMode === 'grid' ? (
                      <List size={15} aria-hidden='true' />
                    ) : (
                      <LayoutGrid size={15} aria-hidden='true' />
                    )
                  }
                  onClick={() => {
                    if (viewMode === 'list') {
                      if (
                        effectiveScope === 'department' &&
                        !sectionFilter &&
                        sectionOptions.length > 0
                      ) {
                        setSectionFilter(String(sectionOptions[0][0]));
                      }
                      setViewMode('grid');
                    } else {
                      setViewMode('list');
                    }
                  }}
                >
                  {viewMode === 'grid' ? 'List View' : 'Grid View'}
                </Button>
              </div>
            </div>

            <SegmentedControl
              label='Filter by day'
              options={dayOptions}
              value={dayFilter}
              onChange={setDayFilter}
            />
          </div>

          {filteredSchedules.length === 0 ? (
            <EmptyState
              icon={CalendarDays}
              title='No classes match your filters'
              description='Choose another program, section, or day to see scheduled classes.'
            />
          ) : (
            <>
              {showCardView && (
                <div className='hidden md:block'>
                  <TableContainer className='max-h-[32rem] overflow-y-auto'>
                    <Table
                      aria-label={
                        effectiveScope === 'department'
                          ? 'Department schedule list'
                          : 'My schedule list'
                      }
                    >
                      <THead>
                        <TR className='hover:bg-transparent'>
                          <TH className='sticky top-0 z-10 bg-surface-tertiary'>Day</TH>
                          <TH className='sticky top-0 z-10 bg-surface-tertiary'>Time</TH>
                          <TH className='sticky top-0 z-10 bg-surface-tertiary'>Course</TH>
                          <TH className='sticky top-0 z-10 bg-surface-tertiary'>Section</TH>
                          {showProfInBlock && (
                            <TH className='sticky top-0 z-10 bg-surface-tertiary'>Professor</TH>
                          )}
                          <TH className='sticky top-0 z-10 bg-surface-tertiary'>Room</TH>
                          <TH className='sticky top-0 z-10 bg-surface-tertiary'>Mode</TH>
                        </TR>
                      </THead>
                      <TBody>
                        {filteredSchedules.map((schedule) => {
                          const isAsync = isAsynchronous(schedule);
                          const { code, title } = splitSubject(schedule.subject_label);
                          return (
                            <TR
                              key={schedule.id}
                              onClick={() => setSelectedSchedule(schedule)}
                              className='cursor-pointer'
                            >
                              <TD className='whitespace-nowrap text-text-secondary'>
                                {schedule.day_display}
                              </TD>
                              <TD className='whitespace-nowrap text-text-secondary'>
                                {formatTime(schedule.start_time)}
                                {schedule.end_time
                                  ? ` – ${formatTime(schedule.end_time)}`
                                  : ''}
                              </TD>
                              <TD>
                                <p className='font-medium text-text-primary'>{code}</p>
                                {title && (
                                  <p className='max-w-[240px] truncate text-caption text-text-secondary'>
                                    {title}
                                  </p>
                                )}
                              </TD>
                              <TD className='whitespace-nowrap text-text-secondary'>
                                {schedule.section_name}
                              </TD>
                              {showProfInBlock && (
                                <TD className='text-text-secondary'>
                                  {cleanProfessorName(schedule.prof_name) || '—'}
                                </TD>
                              )}
                              <TD className='whitespace-nowrap text-text-secondary'>
                                {isAsync
                                  ? 'Online / Async'
                                  : schedule.room_name || 'Unassigned'}
                              </TD>
                              <TD>
                                <Badge tone={isAsync ? 'neutral' : 'green'} size='sm'>
                                  {schedule.mode_display}
                                </Badge>
                              </TD>
                            </TR>
                          );
                        })}
                      </TBody>
                    </Table>
                  </TableContainer>
                </div>
              )}

              <div
                className={
                  showCardView ? 'space-y-3 md:hidden' : 'space-y-3 lg:hidden'
                }
              >
                {filteredSchedules.map((schedule) => (
                <Card
                  key={schedule.id}
                  className='cursor-pointer p-4 transition hover:border-apple-green-300'
                  onClick={() => setSelectedSchedule(schedule)}
                  role='button'
                  tabIndex={0}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      setSelectedSchedule(schedule);
                    }
                  }}
                >
                  <div className='flex flex-wrap items-start justify-between gap-2'>
                    <div className='min-w-0'>
                      <p className='text-body font-semibold text-text-primary'>
                        {schedule.subject_label}
                      </p>
                      <p className='text-body-sm text-text-secondary'>
                        Section {schedule.section_name}
                        {showProfInBlock && schedule.prof_name
                          ? ` · ${cleanProfessorName(schedule.prof_name)}`
                          : ''}
                      </p>
                    </div>
                    <Badge tone={isAsynchronous(schedule) ? 'neutral' : 'green'}>
                      {schedule.mode_display}
                    </Badge>
                  </div>

                  <dl className='mt-3 grid grid-cols-2 gap-3 border-t border-border-light pt-3'>
                    <div className='flex items-start gap-2'>
                      <CalendarDays
                        size={15}
                        className='mt-0.5 shrink-0 text-apple-green-600'
                        aria-hidden='true'
                      />
                      <div>
                        <dt className='text-caption uppercase tracking-wide text-text-tertiary'>
                          Day
                        </dt>
                        <dd className='text-body-sm text-text-primary'>
                          {schedule.day_display}
                        </dd>
                      </div>
                    </div>
                    <div className='flex items-start gap-2'>
                      <Clock3
                        size={15}
                        className='mt-0.5 shrink-0 text-apple-green-600'
                        aria-hidden='true'
                      />
                      <div>
                        <dt className='text-caption uppercase tracking-wide text-text-tertiary'>
                          Time
                        </dt>
                        <dd className='text-body-sm text-text-primary'>
                          {formatTime(schedule.start_time)}
                          {schedule.end_time
                            ? ` – ${formatTime(schedule.end_time)}`
                            : ''}
                        </dd>
                      </div>
                    </div>
                    <div className='col-span-2 flex items-start gap-2'>
                      <MapPin
                        size={15}
                        className='mt-0.5 shrink-0 text-apple-green-600'
                        aria-hidden='true'
                      />
                      <div>
                        <dt className='text-caption uppercase tracking-wide text-text-tertiary'>
                          Room
                        </dt>
                        <dd className='text-body-sm text-text-primary'>
                          {isAsynchronous(schedule)
                            ? 'Online / Async'
                            : schedule.room_name || 'Online / Asynchronous'}
                        </dd>
                      </div>
                    </div>
                  </dl>
                </Card>
                ))}
              </div>
            </>
          )}

          {filteredSchedules.length > 0 && !showCardView && (
            <div
              ref={gridRef}
              className='hidden overflow-auto rounded-card border border-border bg-surface lg:block lg:max-h-[70vh]'
            >
              <div className='min-w-[920px]'>
                <div
                  className='grid gap-px bg-border-light'
                  style={{
                    gridTemplateColumns: '72px repeat(6, minmax(0, 1fr))',
                    gridTemplateRows: `2.75rem repeat(${
                      endHour - startHour + 1
                    }, 5rem)`,
                  }}
                >
                  <div className='sticky left-0 top-0 z-30 bg-surface' />
                  {DAYS.map((day) => (
                    <div
                      key={day.label}
                      className='sticky top-0 z-20 flex items-center justify-center border-b border-border-light bg-surface px-2 text-body-sm font-medium text-text-primary'
                    >
                      {day.label}
                    </div>
                  ))}

                  {hours.map((hour, index) => (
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
                    const placement = placementFor(schedule, startHour);
                    const laneInfo = gridLanes.get(schedule) ?? {
                      lane: 0,
                      laneCount: 1,
                    };
                    const { isCompact, timeLabel: timeRange } = placement;
                    const isAsync = isAsynchronous(schedule);
                    const profLabel = showProfInBlock
                      ? cleanProfessorName(schedule.prof_name)
                      : '';
                    const roomLabel = isAsync
                      ? 'Online / Async'
                      : schedule.room_name ?? 'Online';

                    return (
                      <button
                        key={schedule.id}
                        type='button'
                        onClick={() => setSelectedSchedule(schedule)}
                        className={`flex min-h-0 min-w-0 flex-col justify-between gap-1 overflow-hidden rounded-control border p-1.5 text-left leading-tight transition hover:brightness-95 ${
                          isAsync
                            ? 'border-indigo-300 bg-indigo-50 text-indigo-900'
                            : 'border-apple-green-300 bg-apple-green-50 text-apple-green-900'
                        } ${laneInfo.laneCount > 1 ? 'my-1' : 'm-1'}`}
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
                        title={`${schedule.subject_label} · Section ${schedule.section_name}${
                          profLabel ? ` · ${profLabel}` : ''
                        } · ${timeRange} · ${roomLabel}`}
                      >
                        <div className='min-h-0 min-w-0'>
                          <div className='flex items-start justify-between gap-1'>
                            <p
                              className={`line-clamp-2 text-[11px] font-semibold leading-tight ${
                                isAsync ? 'text-indigo-900' : 'text-apple-green-900'
                              }`}
                            >
                              {schedule.subject_label}
                            </p>
                            <span
                              className={`shrink-0 text-[11px] font-medium leading-tight ${
                                isAsync ? 'text-indigo-700' : 'text-apple-green-700'
                              }`}
                            >
                              {schedule.mode_display}
                            </span>
                          </div>
                          <p
                            className={`line-clamp-1 text-[11px] leading-tight ${
                              isAsync ? 'text-indigo-800' : 'text-apple-green-800'
                            }`}
                          >
                            Section {schedule.section_name}
                            {profLabel ? ` · ${profLabel}` : ''}
                          </p>
                          {!isCompact && (
                            <p
                              className={`line-clamp-2 text-[11px] leading-tight ${
                                isAsync ? 'text-indigo-700' : 'text-apple-green-700'
                              }`}
                            >
                              {roomLabel}
                            </p>
                          )}
                        </div>
                        <p
                          className={`line-clamp-1 text-[11px] font-medium leading-tight ${
                            isAsync ? 'text-indigo-900' : 'text-apple-green-900'
                          }`}
                        >
                          {isCompact ? `${timeRange} • ${roomLabel}` : timeRange}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          <ClassDetailModal
            cls={selectedSchedule ? toPublicClass(selectedSchedule) : null}
            onClose={() => setSelectedSchedule(null)}
          />
        </>
      )}
    </section>
  );
}
