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
} from '../../components/ui';
import type { Schedule } from '../../types/Types';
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
  const [sectionFilter, setSectionFilter] = useState<string>('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'list' : 'grid'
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

  const sectionOptions = useMemo(() => {
    const map = new Map<number, string>();
    for (const schedule of sortedSchedules) {
      if (schedule.section_id && schedule.section_name) {
        map.set(schedule.section_id, schedule.section_name);
      }
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [sortedSchedules]);

  const scopedSchedules = useMemo(
    () =>
      effectiveScope === 'department' && sectionFilter
        ? sortedSchedules.filter(
            (schedule) => String(schedule.section_id) === sectionFilter
          )
        : sortedSchedules,
    [sortedSchedules, effectiveScope, sectionFilter]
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

  const synchronousSchedules = useMemo(
    () => filteredSchedules.filter((schedule) => !isAsynchronous(schedule)),
    [filteredSchedules]
  );
  const gridLanes = useMemo(
    () => assignOverlapLanes(synchronousSchedules),
    [synchronousSchedules]
  );

  const asynchronousSchedules = useMemo(
    () => filteredSchedules.filter((schedule) => isAsynchronous(schedule)),
    [filteredSchedules]
  );

  const { startHour, endHour } = useMemo(
    () => timetableRange(synchronousSchedules),
    [synchronousSchedules]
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
  }, [schedules, dayFilter, sectionFilter, effectiveScope, startHour, endHour]);

  const activeTerm = (terms ?? []).find((term) => term.is_active);
  const termLabel = activeTerm?.name ?? 'No active term';
  const showProfInBlock = isDepartmentHeadView && effectiveScope === 'department';
  const showCardView = isDepartmentHeadView && viewMode === 'list';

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
                setSectionFilter('');
                setDayFilter('all');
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
          {isDepartmentHeadView ? (
            <div className='space-y-3 rounded-card border border-border bg-surface p-3 sm:p-4'>
              <div className='flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between'>
                {effectiveScope === 'department' ? (
                  <SelectField
                    id='dept-schedule-section'
                    label='Section'
                    value={sectionFilter}
                    onValueChange={(value) => setSectionFilter(value)}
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
                ) : (
                  <p className='text-body-sm text-text-secondary'>
                    Showing {filteredSchedules.length} personal class
                    {filteredSchedules.length === 1 ? '' : 'es'}
                  </p>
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
                    onClick={() =>
                      setViewMode((prev) => (prev === 'grid' ? 'list' : 'grid'))
                    }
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
          ) : (
            <div className='lg:hidden'>
              <SegmentedControl
                label='Filter by day'
                options={dayOptions}
                value={dayFilter}
                onChange={setDayFilter}
              />
            </div>
          )}

          <div
            className={
              showCardView ? 'grid gap-3 md:grid-cols-2' : 'space-y-3 lg:hidden'
            }
          >
            {filteredSchedules.length === 0 ? (
              <EmptyState
                icon={CalendarDays}
                title='No classes match your filters'
                description='Choose another section or day to see scheduled classes.'
              />
            ) : (
              filteredSchedules.map((schedule) => (
                <Card key={schedule.id} className='p-4'>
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
                    <Badge tone='green'>{schedule.mode_display}</Badge>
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
                          {schedule.room_name || 'Online / Asynchronous'}
                        </dd>
                      </div>
                    </div>
                  </dl>
                </Card>
              ))
            )}
          </div>

          {synchronousSchedules.length > 0 && !showCardView && (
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

                  {synchronousSchedules.map((schedule) => {
                    const placement = placementFor(schedule, startHour);
                    const laneInfo = gridLanes.get(schedule) ?? {
                      lane: 0,
                      laneCount: 1,
                    };
                    const { isCompact, timeLabel: timeRange } = placement;
                    const profLabel = showProfInBlock
                      ? cleanProfessorName(schedule.prof_name)
                      : '';

                    return (
                      <div
                        key={schedule.id}
                        className={`flex min-h-0 min-w-0 flex-col justify-between gap-1 overflow-hidden rounded-control border border-apple-green-300 bg-apple-green-50 p-1.5 leading-tight ${
                          laneInfo.laneCount > 1 ? 'my-1' : 'm-1'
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
                        title={`${schedule.subject_label} · Section ${schedule.section_name}${
                          profLabel ? ` · ${profLabel}` : ''
                        } · ${timeRange} · ${schedule.room_name ?? 'Online'}`}
                      >
                        <div className='min-h-0 min-w-0'>
                          <div className='flex items-start justify-between gap-1'>
                            <p className='line-clamp-2 text-[11px] font-semibold leading-tight text-apple-green-900'>
                              {schedule.subject_label}
                            </p>
                            <span className='shrink-0 text-[11px] font-medium leading-tight text-apple-green-700'>
                              {schedule.mode_display}
                            </span>
                          </div>
                          <p className='line-clamp-1 text-[11px] leading-tight text-apple-green-800'>
                            Section {schedule.section_name}
                            {profLabel ? ` · ${profLabel}` : ''}
                          </p>
                          {!isCompact && (
                            <p className='line-clamp-2 text-[11px] leading-tight text-apple-green-700'>
                              {schedule.room_name ?? 'Online'}
                            </p>
                          )}
                        </div>
                        <p className='line-clamp-1 text-[11px] font-medium leading-tight text-apple-green-900'>
                          {isCompact
                            ? `${timeRange} • ${schedule.room_name ?? 'Online'}`
                            : timeRange}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {asynchronousSchedules.length > 0 && (
            <Card className='p-4'>
              <h2 className='text-h3 text-text-primary'>
                Asynchronous Classes
              </h2>
              <p className='mt-1 text-body-sm text-text-secondary'>
                No room or fixed class slot — these are completed online.
              </p>
              <ul className='mt-3 space-y-2'>
                {asynchronousSchedules.map((schedule) => (
                  <li
                    key={schedule.id}
                    className='rounded-control border border-border-light bg-surface-secondary p-3'
                  >
                    <div className='flex flex-wrap items-start justify-between gap-2'>
                      <div className='min-w-0'>
                        <p className='text-body-sm font-semibold text-text-primary'>
                          {schedule.subject_label}
                        </p>
                        <p className='text-caption text-text-secondary'>
                          Section {schedule.section_name}
                          {showProfInBlock && schedule.prof_name
                            ? ` · ${cleanProfessorName(schedule.prof_name)}`
                            : ''}
                        </p>
                      </div>
                      <Badge tone='neutral'>{schedule.mode_display}</Badge>
                    </div>
                    <p className='mt-1 text-caption text-text-tertiary'>
                      {schedule.day_display} ·{' '}
                      {formatTime(schedule.start_time)}
                      {schedule.end_time
                        ? ` – ${formatTime(schedule.end_time)}`
                        : ''}
                    </p>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}
    </section>
  );
}
