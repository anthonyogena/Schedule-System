import { ArrowUpRight, CalendarDays, Clock, MapPin } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { Badge } from '../../../components/ui';
import { cn } from '../../../lib/cn';
import { useMe } from '../../../hooks/useAuth';
import type { Schedule } from '../../../types/Types';

export default function DashboardCourseCard({
  schedule,
  className,
}: {
  schedule: Schedule;
  className?: string;
}) {
  const { name } = useParams<{ name: string }>();
  const { data: user } = useMe({ enabled: true });
  const teacher = name ?? user?.username ?? '';

  return (
    <Link
      to={`/teacher/${teacher}/assignments/${schedule.assignment}`}
      className={cn(
        'group flex h-full flex-col gap-3 rounded-card border border-border bg-surface p-3 transition hover:border-apple-green-300 hover:shadow-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-apple-green-600 sm:gap-4 sm:p-5',
        className
      )}
    >
      <div className='flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3'>
        <div className='min-w-0'>
          <div className='flex flex-wrap items-baseline gap-x-2 gap-y-1'>
            <h3 className='min-w-0 break-words text-body font-semibold text-text-primary sm:text-h3'>
              {schedule.subject_label}
            </h3>
            <span className='shrink-0 text-caption text-text-tertiary sm:text-body-sm'>
              Section {schedule.section_name}
            </span>
          </div>
        </div>
        <Badge tone='green' className='self-start'>
          {schedule.mode_display}
        </Badge>
      </div>

      <div className='grid gap-3 border-t border-border-light pt-4 max-sm:hidden sm:grid-cols-2'>
        <div className='flex items-start gap-2'>
          <CalendarDays
            size={16}
            className='mt-0.5 shrink-0 text-apple-green-600'
            aria-hidden='true'
          />
          <div className='min-w-0'>
            <p className='text-caption uppercase tracking-wide text-text-tertiary'>
              Day
            </p>
            <p className='text-body-sm text-text-primary'>
              {schedule.day_display}
            </p>
          </div>
        </div>

        <div className='flex items-start gap-2'>
          <Clock
            size={16}
            className='mt-0.5 shrink-0 text-apple-green-600'
            aria-hidden='true'
          />
          <div className='min-w-0'>
            <p className='text-caption uppercase tracking-wide text-text-tertiary'>
              Time
            </p>
            <p className='text-body-sm text-text-primary'>
              {schedule.start_time}
              {schedule.end_time ? ` – ${schedule.end_time}` : ''}
            </p>
          </div>
        </div>

        <div className='flex items-start gap-2 sm:col-span-2'>
          <MapPin
            size={16}
            className='mt-0.5 shrink-0 text-apple-green-600'
            aria-hidden='true'
          />
          <div className='min-w-0'>
            <p className='text-caption uppercase tracking-wide text-text-tertiary'>
              Room
            </p>
            <p className='text-body-sm text-text-primary'>
              {schedule.room_name || 'Online / Asynchronous'}
            </p>
          </div>
        </div>
      </div>

      <span className='mt-auto inline-flex items-center gap-1.5 text-body-sm font-medium text-apple-green-700 max-sm:hidden'>
        View assignment
        <ArrowUpRight
          size={15}
          className='transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5'
          aria-hidden='true'
        />
      </span>
    </Link>
  );
}
