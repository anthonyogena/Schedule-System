import { useState } from 'react';
import {
  BookOpen,
  Building2,
  CalendarDays,
  Clock,
  Settings,
} from 'lucide-react';
import { useParams } from 'react-router-dom';

import { useCourseAssignments, useSchedules, useTerms } from '../../hooks/Schedule.hooks';
import { useProfessorPreferences } from '../../hooks/Professor.hooks';
import { useMe } from '../../hooks/useAuth';
import { ClassDetailModal } from '../../components/calendar/ClassDetailModal';
import type { PublicClass, Schedule } from '../../types/Types';
import {
  Alert,
  Badge,
  Card,
  CardSkeleton,
  EmptyState,
  LinkButton,
  PageHeader,
  SegmentedControl,
  StatCard,
} from '../../components/ui';

type AgendaDayFilter = 'all' | '0' | '1' | '2' | '3' | '4' | '5';

const AGENDA_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_ORDER = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function toPublicClass(schedule: Schedule): PublicClass {
  const parts = schedule.subject_label.split(' - ');
  return {
    id: schedule.id,
    day: schedule.day,
    day_name: schedule.day_display,
    start_time: schedule.start_time,
    end_time: schedule.end_time ?? schedule.start_time,
    duration_slots: schedule.duration_slots,
    subject: {
      code: parts[0] ?? schedule.subject_label,
      title: parts.slice(1).join(' - '),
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
      name: (schedule.prof_name ?? '').replace(/^demo_/, '').trim() || 'Unassigned',
      department: schedule.department_name ?? null,
    },
    mode: schedule.mode,
    mode_display: schedule.mode_display,
    department_name: schedule.department_name ?? null,
  };
}

export default function TeacherDashboard() {
  const { name } = useParams<{ name: string }>();
  const { data: user } = useMe({ enabled: true });
  const teacher = name ?? user?.username ?? '';
  const teacherId = user?.professor?.id;

  const { data: assignments, isLoading: assignmentsLoading } = useCourseAssignments({
    teacherId,
    enabled: !!teacherId,
  });

  const { data: schedules, isLoading: schedulesLoading } = useSchedules({
    teacherId,
    enabled: !!teacherId,
  });
  const { data: preferences } = useProfessorPreferences({
    enabled: !!teacherId,
  });
  const { data: terms } = useTerms();
  const activeTerm = (terms ?? []).find((term) => term.is_active);
  const [selectedSchedule, setSelectedSchedule] = useState<Schedule | null>(null);
  const [dayFilter, setDayFilter] = useState<AgendaDayFilter>('all');

  const resolvedAssignments = assignments ?? [];
  const resolvedSchedules = schedules ?? [];
  const returnedPreferences = (preferences ?? []).filter(
    (pref) => pref.status === 'rejected'
  );

  const scheduledAssignmentIds = new Set(resolvedSchedules.map((s) => s.assignment));
  const scheduledCount = resolvedAssignments.filter((a) => scheduledAssignmentIds.has(a.id)).length;
  const unscheduledCount = resolvedAssignments.length - scheduledCount;
  const coveragePct =
    resolvedAssignments.length > 0
      ? Math.round((scheduledCount / resolvedAssignments.length) * 100)
      : 0;

  const sortedSchedules = [...resolvedSchedules].sort((a, b) => {
    const dayDiff =
      DAY_ORDER.indexOf(a.day_display?.slice(0, 3) ?? '') -
      DAY_ORDER.indexOf(b.day_display?.slice(0, 3) ?? '');
    if (dayDiff !== 0) return dayDiff;
    return (a.start_time ?? '').localeCompare(b.start_time ?? '');
  });

  const dayOptions = [
    { value: 'all' as const, label: 'All', count: sortedSchedules.length },
    ...AGENDA_DAYS.map((label, index) => ({
      value: String(index) as Exclude<AgendaDayFilter, 'all'>,
      label,
      count: sortedSchedules.filter((s) => s.day === index).length,
    })),
  ];

  const visibleSchedules =
    dayFilter === 'all'
      ? sortedSchedules
      : sortedSchedules.filter((s) => String(s.day) === dayFilter);

  const loading = assignmentsLoading || schedulesLoading;

  return (
    <section className='w-full space-y-6'>
      <PageHeader
        eyebrow='Faculty Portal'
        title='Faculty Dashboard'
        description={
          activeTerm
            ? `Active Term: ${activeTerm.name} · Teaching load, weekly schedule, and availability.`
            : 'No active academic term configured'
        }
        actions={
          <div className='grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center'>
            <LinkButton
              to={`/teacher/${teacher}/preferences`}
              variant='secondary'
              size='sm'
              icon={<Settings size={15} aria-hidden='true' />}
              className='justify-center'
            >
              Preferences &amp; Availability
            </LinkButton>
            <LinkButton
              to={`/teacher/${teacher}/rooms`}
              variant='secondary'
              size='sm'
              icon={<Building2 size={15} aria-hidden='true' />}
              className='justify-center'
            >
              Rooms
            </LinkButton>
            <LinkButton
              to={`/teacher/${teacher}/schedules`}
              variant='primary'
              size='sm'
              icon={<CalendarDays size={15} aria-hidden='true' />}
              className='col-span-2 justify-center sm:col-span-1'
            >
              Full Timetable
            </LinkButton>
          </div>
        }
      />

      {loading ? (
        <div className='grid grid-cols-1 gap-4 sm:grid-cols-3'>
          <CardSkeleton className='h-full' />
          <CardSkeleton className='h-full' />
          <CardSkeleton className='h-full' />
        </div>
      ) : (
        <>
          {returnedPreferences.length > 0 ? (
            <Alert
              tone='warning'
              title={`${returnedPreferences.length} preference${returnedPreferences.length === 1 ? '' : 's'} returned for revision`}
              action={
                <LinkButton
                  to={`/teacher/${teacher}/preferences`}
                  variant='secondary'
                  size='sm'
                >
                  Review &amp; resubmit
                </LinkButton>
              }
            >
              {returnedPreferences[0]?.review_notes?.trim()
                ? `Feedback: "${returnedPreferences[0].review_notes.trim()}"`
                : 'Your department chair returned one or more preferences with feedback.'}
            </Alert>
          ) : resolvedSchedules.length > 0 ? (
            <Alert
              tone='success'
              title={
                activeTerm
                  ? `${activeTerm.name} schedule published`
                  : 'Active term schedule published'
              }
              action={
                <LinkButton
                  to={`/teacher/${teacher}/schedules`}
                  variant='secondary'
                  size='sm'
                >
                  Open My Schedules
                </LinkButton>
              }
            >
              You have {resolvedSchedules.length} confirmed class meeting
              {resolvedSchedules.length === 1 ? '' : 's'} on your timetable.
            </Alert>
          ) : null}

          <div className='grid grid-cols-1 gap-4 sm:grid-cols-3'>
            <StatCard
              icon={BookOpen}
              label='Assigned courses'
              value={resolvedAssignments.length}
              hint='Across all sections this term'
            />
            <StatCard
              icon={CalendarDays}
              label='Scheduled classes'
              value={resolvedSchedules.length}
              hint='Confirmed weekly meetings'
            />
            <StatCard
              icon={Clock}
              label='Unscheduled'
              value={unscheduledCount}
              hint={unscheduledCount > 0 ? 'Awaiting timetable slot' : 'All courses placed'}
            />
          </div>

          {resolvedAssignments.length > 0 && (
            <Card className='border-border bg-surface p-4 sm:p-5'>
              <div className='flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'>
                <div className='space-y-1'>
                  <div className='flex items-center gap-2'>
                    <h2 className='text-sm font-semibold text-text-primary'>
                      Teaching Load Status
                    </h2>
                    <Badge tone={unscheduledCount === 0 ? 'success' : 'warning'} size='sm'>
                      {scheduledCount} / {resolvedAssignments.length} scheduled
                    </Badge>
                  </div>
                  <p className='text-xs text-text-secondary'>
                    {unscheduledCount === 0
                      ? 'All of your assigned courses have confirmed timetable slots.'
                      : `${unscheduledCount} assigned course${unscheduledCount === 1 ? '' : 's'} still awaiting placement.`}
                  </p>
                </div>
                <LinkButton
                  to={`/teacher/${teacher}/preferences`}
                  variant='secondary'
                  size='sm'
                >
                  Update Availability
                </LinkButton>
              </div>
              <div className='mt-3 h-2 w-full overflow-hidden rounded-full bg-surface-secondary'>
                <div
                  className='h-full rounded-full bg-apple-green-600 transition-all'
                  style={{ width: `${coveragePct}%` }}
                />
              </div>
            </Card>
          )}

          {/* Weekly Timetable Agenda */}
          <section className='space-y-3'>
            <div className='flex flex-wrap items-center justify-between gap-3'>
              <div>
                <h2 className='text-h2 text-text-primary'>Weekly Teaching Agenda</h2>
                <p className='text-body-sm text-text-secondary'>
                  Chronological view of your scheduled classes this term
                </p>
              </div>
              <div className='flex flex-wrap items-center gap-2'>
                <LinkButton
                  to={`/teacher/${teacher}/assignments`}
                  variant='secondary'
                  size='sm'
                >
                  View all assignments
                </LinkButton>
                <LinkButton
                  to={`/teacher/${teacher}/schedules`}
                  variant='secondary'
                  size='sm'
                >
                  Open My Schedules
                </LinkButton>
              </div>
            </div>

            {sortedSchedules.length === 0 ? (
              <EmptyState
                icon={CalendarDays}
                title='No classes scheduled yet'
                description='Your scheduled classes will appear here once the registrar publishes the timetable.'
                action={
                  <LinkButton
                    to={`/teacher/${teacher}/assignments`}
                    variant='secondary'
                  >
                    View my assignments
                  </LinkButton>
                }
              />
            ) : (
              <>
                <SegmentedControl
                  label='Filter agenda by day'
                  options={dayOptions}
                  value={dayFilter}
                  onChange={setDayFilter}
                  className='w-full sm:w-fit'
                />

                <Card className='overflow-hidden border-border'>
                  {visibleSchedules.length === 0 ? (
                    <p className='px-4 py-6 text-center text-body-sm text-text-secondary'>
                      No classes scheduled for this day.
                    </p>
                  ) : (
                    <div className='divide-y divide-border-light'>
                      {visibleSchedules.map((schedule) => (
                        <button
                          key={schedule.id}
                          type='button'
                          onClick={() => setSelectedSchedule(schedule)}
                          className='flex w-full cursor-pointer flex-col gap-2 px-4 py-3.5 text-left transition-colors hover:bg-surface-tertiary sm:flex-row sm:items-center sm:justify-between'
                        >
                          <div className='flex min-w-0 items-center gap-3'>
                            <span className='inline-flex min-w-[6.25rem] shrink-0 items-center justify-center rounded-md bg-apple-green-50 px-2.5 py-1 text-xs font-semibold text-apple-green-800'>
                              {schedule.day_display}
                            </span>
                            <div className='min-w-0'>
                              <p className='truncate text-sm font-semibold text-text-primary'>
                                {schedule.subject_label ?? 'Course'}
                              </p>
                              {schedule.subject_description?.trim() && (
                                <p className='mt-0.5 line-clamp-1 text-xs text-text-tertiary'>
                                  {schedule.subject_description.trim()}
                                </p>
                              )}
                              <p className='text-xs text-text-secondary tabular-nums'>
                                {schedule.start_time} – {schedule.end_time}
                                {schedule.section_name ? ` · Sec. ${schedule.section_name}` : ''}
                              </p>
                            </div>
                          </div>
                          <div className='flex shrink-0 items-center gap-2 sm:pl-4'>
                            {schedule.room_name && (
                              <span className='rounded-md border border-border bg-surface-secondary px-2.5 py-0.5 font-mono text-xs text-text-secondary'>
                                {schedule.room_name}
                              </span>
                            )}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </Card>
              </>
            )}
          </section>

          <ClassDetailModal
            cls={selectedSchedule ? toPublicClass(selectedSchedule) : null}
            onClose={() => setSelectedSchedule(null)}
          />
        </>
      )}
    </section>
  );
}
