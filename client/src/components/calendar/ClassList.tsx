// components/calendar/ClassList.tsx
import { useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { ModeBadge } from '../../components/shared/ModeBadge';
import { Reveal } from '../../components/shared/Reveal';
import { DAY_LABELS, type PublicClass } from '../../types/Types';
import { ClassDetailModal } from './ClassDetailModal';

const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

interface ClassListProps {
  classes: PublicClass[];
}

export function ClassList({ classes }: ClassListProps) {
  const [selectedClass, setSelectedClass] = useState<PublicClass | null>(null);

  const sorted = [...classes].sort((a: PublicClass, b: PublicClass) => {
    if (a.day !== b.day) return a.day - b.day;
    return a.start_time.localeCompare(b.start_time);
  });

  const days = [0, 1, 2, 3, 4, 5]
    .map((day) => ({ day, items: sorted.filter((c) => c.day === day) }))
    .filter((group) => group.items.length > 0);

  return (
    <>
      <div className='space-y-6'>
        {days.map(({ day, items }, index) => (
          <Reveal key={day} delay={index * 60}>
            <section aria-label={DAY_LABELS[day]}>
            <h3 className='mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-text-tertiary'>
              <span className='inline-flex h-5 w-9 items-center justify-center rounded bg-apple-green-50 text-[11px] font-semibold text-apple-green-700'>
                {DAY_SHORT[day]}
              </span>
              {DAY_LABELS[day]}
            </h3>

            <div className='overflow-hidden rounded-card border border-border bg-surface'>
              {items.map((cls: PublicClass, index: number) => (
                <button
                  key={cls.id}
                  type='button'
                  onClick={() => setSelectedClass(cls)}
                  className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-tertiary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-apple-green-400 sm:gap-4 ${
                    index > 0 ? 'border-t border-border-light' : ''
                  }`}
                >
                  <span className='w-24 shrink-0 text-xs font-medium tabular-nums text-text-secondary'>
                    {cls.start_time} – {cls.end_time}
                  </span>

                  <div className='min-w-0 flex-1'>
                    <p className='truncate text-sm font-medium text-text-primary'>
                      {cls.subject.code} · {cls.subject.title}
                    </p>
                    <p className='truncate text-xs text-text-tertiary'>
                      {[cls.department_name, cls.section.program]
                        .filter(Boolean)
                        .join(' · ') || '—'}{' '}
                      · {cls.section.name}
                    </p>
                  </div>

                  <div className='hidden min-w-0 text-xs text-text-secondary sm:block'>
                    <p className='truncate'>{cls.professor.name}</p>
                    <p className='truncate text-text-tertiary'>
                      {cls.room?.name ?? 'Online / Asynchronous'}
                    </p>
                  </div>

                  <div className='flex shrink-0 items-center gap-2'>
                    <ModeBadge mode={cls.mode_display} />
                    <span className='hidden items-center gap-0.5 text-xs font-medium text-apple-green-700 sm:inline-flex'>
                      View
                      <ArrowUpRight className='h-3.5 w-3.5' />
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </section>
          </Reveal>
        ))}
      </div>

      <ClassDetailModal
        cls={selectedClass}
        onClose={() => setSelectedClass(null)}
      />
    </>
  );
}
