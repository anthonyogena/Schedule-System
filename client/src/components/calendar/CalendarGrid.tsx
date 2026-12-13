// components/calendar/CalendarGrid.tsx
import { useMemo, useState } from 'react';
import { DAYS, gridRowsForRange } from '../../utils/timeMapping';
import { assignOverlapLanes } from '../../utils/timetableLayout';
import { EventCard } from './EventCard';
import { ClassDetailModal } from './ClassDetailModal';
import type { PublicClass } from '../../types/Types';

const START_HOUR = 7;
const END_HOUR = 20;
const ROW_COUNT = END_HOUR - START_HOUR + 1; // 14 rows

interface CalendarGridProps {
  classes: PublicClass[];
  viewBySection: boolean;
}

export function CalendarGrid({ classes, viewBySection }: CalendarGridProps) {
  const hourLabels = Array.from({ length: ROW_COUNT }, (_, i) => START_HOUR + i);
  const [selectedClass, setSelectedClass] = useState<PublicClass | null>(null);
  const overlapLanes = useMemo(
    () =>
      assignOverlapLanes(
        classes.map((cls) => ({
          cls,
          day: Math.max(0, DAYS.indexOf(cls.day_name as (typeof DAYS)[number])),
          start_time: cls.start_time,
          end_time: cls.end_time,
        }))
      ),
    [classes]
  );

  return (
    <div className='w-full overflow-x-auto overflow-y-auto visible-scrollbar max-h-[calc(100vh-24rem)]'>
      <div className='w-full min-w-[680px]'>
        <div
          className='grid w-full gap-px rounded-card border border-border bg-surface'
          style={{
            gridTemplateColumns: '2.25rem repeat(6, minmax(0, 1fr))',
            gridTemplateRows: `2.5rem repeat(${ROW_COUNT}, 64px)`,
          }}
        >
          {/* Top-left corner */}
          <div className='bg-surface' />

          {/* Day headers (sticky) */}
          {DAYS.map((day: string, idx: number) => (
            <div
              key={day}
              className='sticky top-0 z-10 flex items-center justify-center truncate border-b border-border bg-surface px-0.5 text-[10px] font-medium text-text-primary sm:text-sm'
              style={{ gridColumn: idx + 2 }}
            >
              {day}
            </div>
          ))}

          {/* Hour labels */}
          {hourLabels.map((hour: number) => (
            <div
              key={hour}
              className='bg-surface flex items-start justify-end px-1 pt-1 text-[10px] leading-none text-text-secondary'
              style={{ gridColumn: 1, gridRow: hourLabels.indexOf(hour) + 2 }}
            >
              {hour < 12 ? `${hour}am` : hour === 12 ? '12pm' : `${hour - 12}pm`}
            </div>
          ))}

          {/* Event blocks: direct grid children with proper gridRow spanning */}
          {Array.from(overlapLanes.entries()).map(([slot, laneInfo]) => {
            const cls = slot.cls;
            const dayColumn = slot.day + 2; // day column starts at grid column 2
            const { gridRowStart, gridRowEnd } = gridRowsForRange(
              cls.start_time,
              cls.end_time
            );

            const width =
              viewBySection || laneInfo.laneCount <= 1
                ? '100%'
                : `${100 / laneInfo.laneCount}%`;
            const left =
              viewBySection || laneInfo.laneCount <= 1
                ? '0%'
                : `${(100 / laneInfo.laneCount) * laneInfo.lane}%`;

            return (
              <EventCard
                key={cls.id}
                cls={cls}
                isSingleFilterMode={viewBySection}
                onClick={() => setSelectedClass(cls)}
                style={{
                  position: 'relative',
                  gridColumn: `${dayColumn} / span 1`,
                  gridRow: `${gridRowStart} / span ${Math.max(
                    1,
                    gridRowEnd - gridRowStart
                  )}`,
                  width,
                  left,
                }}
              />
            );
          })}
        </div>
      </div>
      <ClassDetailModal
        cls={selectedClass}
        onClose={() => setSelectedClass(null)}
      />
    </div>
  );
}
