// components/calendar/ClassDetailCard.tsx
import { CalendarDays, Clock, DoorOpen, GraduationCap, MapPin, User } from 'lucide-react';
import { ModeBadge } from '../../components/shared/ModeBadge';
import { formatCompactTime } from '../../utils/timeMapping';
import type { PublicClass } from '../../types/Types';

function DetailRow({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className='flex items-start gap-2.5'>
      <span className='mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-control bg-apple-green-50 text-apple-green-700'>
        {icon}
      </span>
      <div className='min-w-0'>
        <p className='text-caption uppercase tracking-wide text-text-tertiary'>
          {label}
        </p>
        <p className='break-words text-body text-text-primary'>{value}</p>
      </div>
    </div>
  );
}

export function ClassDetailCard({ cls }: { cls: PublicClass }) {
  const { subject, section, professor, room } = cls;

  return (
    <div className='space-y-4'>
      <div className='flex flex-wrap items-start justify-between gap-2'>
        <div className='min-w-0'>
          <p className='text-h3 text-text-primary'>{subject.code}</p>
          <p className='mt-0.5 break-words text-body-sm text-text-secondary'>
            {subject.title}
          </p>
        </div>
        <ModeBadge mode={cls.mode_display} />
      </div>

      <div className='rounded-control border border-border-light bg-surface-tertiary px-3 py-2.5'>
        <p className='text-caption font-medium uppercase tracking-wide text-text-tertiary'>
          Description
        </p>
        {subject.description?.trim() ? (
          <p className='mt-1 break-words text-body-sm text-text-secondary'>
            {subject.description.trim()}
          </p>
        ) : (
          <p className='mt-1 text-body-sm italic text-text-tertiary'>
            No description provided.
          </p>
        )}
      </div>

      <div className='grid gap-3 rounded-card border border-border bg-surface-secondary p-3 sm:grid-cols-2 sm:p-4'>
        <DetailRow
          icon={<CalendarDays size={16} aria-hidden='true' />}
          label='Day'
          value={cls.day_name}
        />
        <DetailRow
          icon={<Clock size={16} aria-hidden='true' />}
          label='Time'
          value={formatCompactTime(cls.start_time, cls.end_time)}
        />
        <DetailRow
          icon={<GraduationCap size={16} aria-hidden='true' />}
          label='Section'
          value={
            <>
              {section.name}
              {section.program ? ` · ${section.program}` : ''}
              {section.year_level != null ? ` · Year ${section.year_level}` : ''}
            </>
          }
        />
        <DetailRow
          icon={<User size={16} aria-hidden='true' />}
          label='Professor'
          value={professor.name}
        />
        <DetailRow
          icon={<MapPin size={16} aria-hidden='true' />}
          label='Room'
          value={room?.name ?? 'Unassigned'}
        />
        <DetailRow
          icon={<DoorOpen size={16} aria-hidden='true' />}
          label='Building'
          value={room?.building ?? '—'}
        />
        {cls.department_name && (
          <div className='sm:col-span-2'>
            <DetailRow
              icon={<GraduationCap size={16} aria-hidden='true' />}
              label='Department'
              value={cls.department_name}
            />
          </div>
        )}
      </div>
    </div>
  );
}
