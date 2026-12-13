// components/calendar/ClassList.tsx
import { useState } from 'react';
import { ModeBadge } from '../../components/shared/ModeBadge';
import { formatCompactTime } from '../../utils/timeMapping';
import type { PublicClass } from '../../types/Types';
import { ClassDetailModal } from './ClassDetailModal';

interface ClassListProps {
  classes: PublicClass[];
}

export function ClassList({ classes }: ClassListProps) {
  const [selectedClass, setSelectedClass] = useState<PublicClass | null>(null);
  const sorted = [...classes].sort((a: PublicClass, b: PublicClass) => {
    if (a.day !== b.day) return a.day - b.day;
    return a.start_time.localeCompare(b.start_time);
  });

  const DAY_LABELS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  return (
    <>
      <div className='hidden rounded-card border border-border bg-surface overflow-x-auto md:block'>
        <table className='w-full text-xs'>
          <thead className='sticky top-0 z-10 bg-surface border-b border-border'>
            <tr className='text-left text-[10px] text-text-secondary uppercase'>
              <th className='px-2 py-2 sm:px-3'>Day</th>
              <th className='px-2 py-2 sm:px-3'>Time</th>
              <th className='px-2 py-2 sm:px-3'>Course</th>
              <th className='hidden px-2 py-2 sm:table-cell sm:px-3'>Section</th>
              <th className='hidden px-2 py-2 sm:table-cell sm:px-3'>Professor</th>
              <th className='hidden px-2 py-2 sm:table-cell sm:px-3'>Room</th>
              <th className='px-2 py-2 sm:px-3'>Mode</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((cls: PublicClass) => (
              <tr
                key={cls.id}
                onClick={() => setSelectedClass(cls)}
                tabIndex={0}
                role='button'
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    setSelectedClass(cls);
                  }
                }}
                className='cursor-pointer border-b border-border-light transition-colors hover:bg-surface-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-apple-green-400'
              >
                <td className='px-2 py-2 text-text-secondary sm:px-3'>{DAY_LABELS[cls.day]}</td>
                <td className='px-2 py-2 text-text-secondary sm:px-3'>
                  {formatCompactTime(cls.start_time, cls.end_time)}
                </td>
                <td className='max-w-[160px] truncate px-2 py-2 text-text-primary sm:px-3'>
                  {cls.subject.code} - {cls.subject.title}
                </td>
                <td className='hidden px-2 py-2 text-text-secondary truncate sm:table-cell sm:px-3'>
                  {cls.section.name}
                </td>
                <td className='hidden px-2 py-2 text-text-secondary truncate sm:table-cell sm:px-3'>
                  {cls.professor.name}
                </td>
                <td className='hidden px-2 py-2 text-text-secondary truncate sm:table-cell sm:px-3'>
                  {cls.room?.name ?? 'Online / Asynchronous'}
                </td>
                <td className='px-2 py-2 sm:px-3'>
                  <ModeBadge mode={cls.mode_display} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className='space-y-2.5 md:hidden'>
        {sorted.map((cls: PublicClass) => (
          <li key={cls.id}>
            <button
              type='button'
              onClick={() => setSelectedClass(cls)}
              className='w-full rounded-card border border-border bg-surface p-3.5 text-left transition-colors hover:border-apple-green-300'
            >
              <div className='flex items-start justify-between gap-2'>
                <div className='min-w-0'>
                  <p className='text-body-sm font-semibold text-text-primary'>
                    {cls.subject.code}
                  </p>
                  <p className='line-clamp-2 text-caption text-text-secondary'>
                    {cls.subject.title}
                  </p>
                </div>
                <ModeBadge mode={cls.mode_display} />
              </div>

              <dl className='mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-border-light pt-2.5 text-caption'>
                <div>
                  <dt className='text-text-tertiary'>Day</dt>
                  <dd className='text-text-primary'>{DAY_LABELS[cls.day]}</dd>
                </div>
                <div>
                  <dt className='text-text-tertiary'>Time</dt>
                  <dd className='text-text-primary'>
                    {formatCompactTime(cls.start_time, cls.end_time)}
                  </dd>
                </div>
                <div>
                  <dt className='text-text-tertiary'>Section</dt>
                  <dd className='text-text-primary'>{cls.section.name}</dd>
                </div>
                <div>
                  <dt className='text-text-tertiary'>Room</dt>
                  <dd className='text-text-primary'>
                    {cls.room?.name ?? 'Online / Asynchronous'}
                  </dd>
                </div>
                <div className='col-span-2'>
                  <dt className='text-text-tertiary'>Professor</dt>
                  <dd className='text-text-primary'>{cls.professor.name}</dd>
                </div>
              </dl>
            </button>
          </li>
        ))}
      </ul>

      <ClassDetailModal
        cls={selectedClass}
        onClose={() => setSelectedClass(null)}
      />
    </>
  );
}
