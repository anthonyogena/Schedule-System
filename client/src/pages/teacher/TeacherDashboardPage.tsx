import {
  BookOpen,
  Building2,
  CalendarDays,
  Clock,
  Settings,
} from 'lucide-react';
import { useParams } from 'react-router-dom';

import { useCourseAssignments, useSchedules, useTerms } from '../../hooks/Schedule.hooks';
import { useMe } from '../../hooks/useAuth';
import DashboardCourseCard from './components/DashboardCourseCard';
import {
  Badge,
  Card,
  CardSkeleton,
  EmptyState,
  LinkButton,
  PageHeader,
  StatCard,
} from '../../components/ui';

const DAY_ORDER = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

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
  const { data: terms } = useTerms();
  const activeTerm = (terms ?? []).find((term) => term.is_active);

  const resolvedAssignments = assignments ?? [];
  const resolvedSchedules = schedules ?? [];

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
              <LinkButton
                to={`/teacher/${teacher}/assignments`}
                variant='secondary'
                size='sm'
              >
                View all assignments
              </LinkButton>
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
                <Card className='overflow-hidden border-border'>
                  <div className='divide-y divide-border-light'>
                    {sortedSchedules.map((schedule) => (
                      <div
                        key={schedule.id}
                        className='flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between hover:bg-surface-tertiary transition-colors'
                      >
                        <div className='flex items-center gap-3 min-w-0'>
                          <span className='w-12 shrink-0 rounded-md bg-apple-green-50 px-2 py-1 text-center text-xs font-semibold text-apple-green-800'>
                            {schedule.day_display}
                          </span>
                          <div className='min-w-0'>
                            <p className='truncate text-sm font-semibold text-text-primary'>
                              {schedule.subject_label ?? 'Course'}
                            </p>
                            <p className='text-xs text-text-secondary tabular-nums'>
                              {schedule.start_time} – {schedule.end_time}
                              {schedule.section_name ? ` · Sec. ${schedule.section_name}` : ''}
                            </p>
                          </div>
                        </div>
                        <div className='flex items-center gap-2 shrink-0 sm:pl-4'>
                          {schedule.room_name && (
                            <span className='rounded-md border border-border bg-surface-secondary px-2.5 py-0.5 font-mono text-xs text-text-secondary'>
                              {schedule.room_name}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </Card>

                <div className='grid grid-cols-1 gap-4 pt-2 md:grid-cols-2 lg:grid-cols-3'>
                  {sortedSchedules.map((schedule) => (
                    <DashboardCourseCard key={schedule.id} schedule={schedule} />
                  ))}
                </div>
              </>
            )}
          </section>
        </>
      )}
    </section>
  );
}
