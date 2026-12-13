export const TIMETABLE_START_HOUR = 7;
export const TIMETABLE_DAY_COUNT = 6;

export interface TimetableSlot {
  day: number;
  start_time: string;
  end_time: string | null;
}

export interface TimetablePlacement {
  dayColumn: number;
  startRow: number;
  endRow: number;
  rowSpan: number;
  startHour: number;
  endHour: number;
  durationHours: number;
  isCompact: boolean;
  timeLabel: string;
}

export function timeToHours(time: string): number {
  const [hours, minutes = '0'] = time.split(':');
  const parsedHours = Number(hours);
  const parsedMinutes = Number(minutes);
  if (!Number.isFinite(parsedHours) || !Number.isFinite(parsedMinutes)) {
    return 0;
  }
  return parsedHours + parsedMinutes / 60;
}

export function timetableRange(
  slots: TimetableSlot[],
  minStartHour = TIMETABLE_START_HOUR,
  minEndHour = 20
): { startHour: number; endHour: number } {
  let startHour = minStartHour;
  let endHour = Math.max(minEndHour, minStartHour + 1);

  for (const slot of slots) {
    const start = timeToHours(slot.start_time);
    const end = slot.end_time ? timeToHours(slot.end_time) : start + 2;
    startHour = Math.min(startHour, Math.floor(start));
    endHour = Math.max(endHour, Math.ceil(end));
  }

  return {
    startHour: Math.max(0, startHour),
    endHour: Math.min(23, Math.max(startHour + 1, endHour)),
  };
}

export function formatHour(hour: number): string {
  const whole = Math.floor(hour);
  const minutes = Math.round((hour - whole) * 60);
  const period = whole < 12 ? 'AM' : 'PM';
  const display = whole % 12 === 0 ? 12 : whole % 12;

  return `${display}:${String(minutes).padStart(2, '0')} ${period}`;
}

export function formatTime(time: string): string {
  return formatHour(timeToHours(time));
}

/**
 * Map a schedule slot to whole CSS grid rows.
 *
 * CSS grid lines are hour boundaries, so half-hour starts are rounded down to
 * the containing hour and the span is measured in whole hours. This keeps
 * manually entered 07:30 classes from producing invalid fractional row lines.
 */
export function placementFor(
  slot: TimetableSlot,
  startHour = TIMETABLE_START_HOUR
): TimetablePlacement {
  const start = timeToHours(slot.start_time);
  const end = slot.end_time ? timeToHours(slot.end_time) : start + 2;
  const safeEnd = Math.max(end, start);

  const startRow = Math.max(2, Math.floor(start - startHour) + 2);
  const durationHours = Math.max(0.5, safeEnd - start);
  const rowSpan = Math.max(1, Math.ceil(durationHours - 1e-9));
  const endRow = startRow + rowSpan;
  const dayColumn = Math.min(
    TIMETABLE_DAY_COUNT + 1,
    Math.max(2, Math.floor(slot.day) + 2)
  );

  return {
    dayColumn,
    startRow,
    endRow,
    rowSpan,
    startHour: start,
    endHour: safeEnd,
    durationHours,
    isCompact: durationHours <= 1,
    timeLabel: slot.end_time
      ? `${formatTime(slot.start_time)} – ${formatTime(slot.end_time)}`
      : formatTime(slot.start_time),
  };
}

export interface OverlapLane {
  lane: number;
  laneCount: number;
}

/**
 * Partition overlapping same-day timetable slots into side-by-side lanes.
 */
export function assignOverlapLanes<T extends TimetableSlot>(
  items: T[]
): Map<T, OverlapLane> {
  const result = new Map<T, OverlapLane>();
  const byDay = new Map<number, Array<{ item: T; start: number; end: number }>>();

  for (const item of items) {
    const start = timeToHours(item.start_time);
    const rawEnd = item.end_time ? timeToHours(item.end_time) : start + 2;
    const end = Math.max(start + 0.5, rawEnd);
    const dayKey = Math.floor(item.day);
    const list = byDay.get(dayKey);
    if (list) list.push({ item, start, end });
    else byDay.set(dayKey, [{ item, start, end }]);
  }

  for (const entries of byDay.values()) {
    entries.sort((a, b) => a.start - b.start || b.end - a.end);
    let cluster: typeof entries = [];
    let clusterEnd = -Infinity;

    const flush = () => {
      if (cluster.length === 0) return;
      const laneEnds: number[] = [];
      const assigned: Array<{ item: T; lane: number }> = [];
      for (const entry of cluster) {
        let lane = laneEnds.findIndex((endTime) => endTime <= entry.start + 1e-6);
        if (lane === -1) {
          lane = laneEnds.length;
          laneEnds.push(entry.end);
        } else {
          laneEnds[lane] = entry.end;
        }
        assigned.push({ item: entry.item, lane });
      }
      const laneCount = laneEnds.length;
      for (const { item, lane } of assigned) {
        result.set(item, { lane, laneCount });
      }
      cluster = [];
      clusterEnd = -Infinity;
    };

    for (const entry of entries) {
      if (cluster.length > 0 && entry.start >= clusterEnd - 1e-6) {
        flush();
      }
      cluster.push(entry);
      clusterEnd = Math.max(clusterEnd, entry.end);
    }
    flush();
  }

  return result;
}

export function formatAlgorithm(algorithm: string): string {
  const labels: Record<string, string> = {
    greedy: 'Greedy',
    min_conflicts: 'Min Conflicts',
    backtracking: 'Backtracking',
  };
  return labels[algorithm] ?? algorithm;
}

export function formatRuntime(runtimeMs: number): string {
  if (runtimeMs < 1000) {
    return `${Math.round(runtimeMs)} ms`;
  }
  if (runtimeMs < 60_000) {
    return `${(runtimeMs / 1000).toFixed(2)} s`;
  }
  const totalSeconds = Math.round(runtimeMs / 1000);
  return `${Math.floor(totalSeconds / 60)}m ${totalSeconds % 60}s`;
}
