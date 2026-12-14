import { useMemo, useState } from 'react';
import { Plus, X } from 'lucide-react';
import {
  useBulkReplaceAvailability,
  useCreateProfessorAvailability,
  useDeleteProfessorAvailability,
  useProfessorAvailability,
  useUpdateProfessorAvailability,
} from '../../../hooks/Professor.hooks';
import type { AvailabilityWindow } from '../../../types/Types';
import { ConfirmDialog } from '../../../components/shared/ConfirmDialog';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
} from '../../../components/ui';

const DAYS = [
  { index: 0, name: 'Monday' },
  { index: 1, name: 'Tuesday' },
  { index: 2, name: 'Wednesday' },
  { index: 3, name: 'Thursday' },
  { index: 4, name: 'Friday' },
  { index: 5, name: 'Saturday' },
];

const MIN_TIME = '07:00';
const MAX_TIME = '20:00';
const MIN_MINUTES = 7 * 60;
const MAX_MINUTES = 20 * 60;
const MIN_DURATION_MINUTES = 30;

const normalizeTime = (time: string) => time.slice(0, 5);

function minutesToTime(totalMinutes: number) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

const toMinutes = (time: string) => {
  const normalized = normalizeTime(time);
  if (!/^\d{2}:\d{2}$/.test(normalized)) return Number.NaN;
  const [hours, minutes] = normalized.split(':').map(Number);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return Number.NaN;
  return hours * 60 + minutes;
};

function formatDuration(startStr: string, endStr: string): string | null {
  const start = toMinutes(startStr);
  const end = toMinutes(endStr);
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return null;
  const mins = end - start;
  if (mins < 60) return `${mins}m`;
  return `${Number((mins / 60).toFixed(1))}h`;
}

function findNextFreeBlock(
  dayWindows: AvailabilityWindow[]
): { start: number; end: number } | null {
  const existing = dayWindows
    .map((window) => [
      toMinutes(window.start_time),
      toMinutes(window.end_time),
    ] as const)
    .filter(([start, end]) => !Number.isNaN(start) && !Number.isNaN(end) && end > start)
    .sort((a, b) => a[0] - b[0]);

  const gaps: Array<{ start: number; end: number }> = [];
  let cursor = MIN_MINUTES;
  for (const [start, end] of existing) {
    if (start > cursor && start - cursor >= MIN_DURATION_MINUTES) {
      gaps.push({ start: cursor, end: start });
    }
    if (end > cursor) cursor = end;
  }
  if (MAX_MINUTES - cursor >= MIN_DURATION_MINUTES) {
    gaps.push({ start: cursor, end: MAX_MINUTES });
  }
  if (gaps.length === 0) return null;

  const preferredGap =
    existing.length > 0
      ? gaps.find((gap) => gap.start >= existing[existing.length - 1][1]) ??
        gaps[gaps.length - 1]
      : gaps[0];

  if (
    existing.length > 0 &&
    preferredGap.start === 12 * 60 &&
    preferredGap.end >= 17 * 60
  ) {
    return { start: 13 * 60, end: 17 * 60 };
  }

  const start =
    dayWindows.length === 0
      ? Math.max(8 * 60, preferredGap.start)
      : preferredGap.start;
  const end = Math.min(start + 240, preferredGap.end);
  if (end - start < MIN_DURATION_MINUTES) {
    return {
      start: preferredGap.start,
      end: Math.min(preferredGap.start + 240, preferredGap.end),
    };
  }
  return { start, end };
}

const overlaps = (
  startA: number,
  endA: number,
  startB: number,
  endB: number
) => startA < endB && startB < endA;

export default function ProfessorAvailabilityGrid({
  readOnly = false,
  onChange,
}: {
  readOnly?: boolean;
  onChange?: () => void;
}) {
  const { data: availability, isLoading } = useProfessorAvailability({
    enabled: true,
  });
  const createMutation = useCreateProfessorAvailability();
  const updateMutation = useUpdateProfessorAvailability();
  const deleteMutation = useDeleteProfessorAvailability();
  const bulkMutation = useBulkReplaceAvailability();
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<
    Record<number, { start_time: string; end_time: string }>
  >({});
  const [confirmAction, setConfirmAction] = useState<
    { type: 'one'; id: number } | { type: 'all' } | null
  >(null);

  const windows = useMemo(
    () => (Array.isArray(availability) ? availability : []),
    [availability]
  );

  const byDay = useMemo(
    () =>
      DAYS.map((day) => ({
        ...day,
        windows: windows
          .filter((window) => window.day === day.index)
          .sort(
            (a, b) =>
              toMinutes(a.start_time) - toMinutes(b.start_time)
          ),
      })),
    [windows]
  );

  const isSaving =
    createMutation.isPending ||
    updateMutation.isPending ||
    deleteMutation.isPending ||
    bulkMutation.isPending;

  const showError = (err: unknown) =>
    setError(
      err instanceof Error
        ? err.message
        : 'Could not save availability. Please try again.'
    );

  const conflictFor = (
    day: number,
    start: number,
    end: number,
    excludeId?: number
  ) =>
    windows.some(
      (window) =>
        window.day === day &&
        window.id !== excludeId &&
        overlaps(
          start,
          end,
          toMinutes(window.start_time),
          toMinutes(window.end_time)
        )
    );

  const getWindowError = (
    day: number,
    startStr: string,
    endStr: string,
    excludeId?: number
  ): string | null => {
    const start = toMinutes(startStr);
    const end = toMinutes(endStr);
    if (Number.isNaN(start) || Number.isNaN(end)) {
      return 'Enter valid start and end times.';
    }
    if (start < MIN_MINUTES || end > MAX_MINUTES) {
      return 'Times must be between 7:00 AM and 8:00 PM.';
    }
    if (end <= start) {
      return 'End time must be later than start time.';
    }
    if (end - start < MIN_DURATION_MINUTES) {
      return 'Window must be at least 30 minutes long.';
    }
    if (conflictFor(day, start, end, excludeId)) {
      return 'This time overlaps another block on the same day.';
    }
    return null;
  };

  const handleSaveWindow = (
    window: AvailabilityWindow,
    startStr: string,
    endStr: string
  ) => {
    const validationError = getWindowError(
      window.day,
      startStr,
      endStr,
      window.id
    );
    if (validationError) {
      setError(validationError);
      return;
    }
    setError(null);
    updateMutation.mutate(
      {
        id: window.id,
        payload: {
          start_time: normalizeTime(startStr),
          end_time: normalizeTime(endStr),
          is_preferred: window.is_preferred,
        },
      },
      {
        onSuccess: () => {
          setDrafts((prev) => {
            const next = { ...prev };
            delete next[window.id];
            return next;
          });
          onChange?.();
        },
        onError: showError,
      }
    );
  };

  const handleDelete = (id: number) => {
    if (id < 0) return;
    deleteMutation.mutate(id, {
      onSuccess: () => onChange?.(),
      onError: showError,
    });
  };

  const handleToggleDay = (day: number, dayWindows: AvailabilityWindow[]) => {
    setError(null);
    if (dayWindows.length > 0) {
      setDrafts((prev) => {
        const next = { ...prev };
        for (const w of dayWindows) delete next[w.id];
        return next;
      });
      bulkMutation.mutate(
        { deletes: dayWindows.map((w) => w.id), creates: [] },
        { onSettled: () => onChange?.(), onError: showError }
      );
      return;
    }

    createMutation.mutate(
      {
        day,
        start_time: '08:00',
        end_time: '17:00',
        is_preferred: false,
      },
      { onSuccess: () => onChange?.(), onError: showError }
    );
  };

  const handleAdd = (day: number, dayWindows: AvailabilityWindow[]) => {
    const next = findNextFreeBlock(dayWindows);
    if (!next) {
      setError('No free time left on this day.');
      return;
    }
    const startStr = minutesToTime(next.start);
    const endStr = minutesToTime(next.end);
    const validationError = getWindowError(day, startStr, endStr);
    if (validationError) {
      setError(validationError);
      return;
    }
    setError(null);
    createMutation.mutate(
      {
        day,
        start_time: startStr,
        end_time: endStr,
        is_preferred: false,
      },
      { onSuccess: () => onChange?.(), onError: showError }
    );
  };

  const handlePreset = (startHour: number, endHour: number) => {
    const start = startHour * 60;
    const end = endHour * 60;
    const deletes = windows
      .filter((window) =>
        overlaps(
          start,
          end,
          toMinutes(window.start_time),
          toMinutes(window.end_time)
        )
      )
      .map((window) => window.id);

    setError(null);
    setDrafts({});
    bulkMutation.mutate(
      {
        deletes,
        creates: DAYS.map((day) => ({
          day: day.index,
          start_time: minutesToTime(start),
          end_time: minutesToTime(end),
          is_preferred: false,
        })),
      },
      {
        onSettled: () => onChange?.(),
        onError: showError,
      }
    );
  };

  const handleClear = () => {
    setError(null);
    setDrafts({});
    bulkMutation.mutate(
      { deletes: windows.map((window) => window.id), creates: [] },
      {
        onSettled: () => onChange?.(),
        onError: showError,
      }
    );
  };

  if (isLoading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Weekly Availability</CardTitle>
        </CardHeader>
        <CardBody>
          <div className='space-y-2'>
            {DAYS.map((day) => (
              <div
                key={day.index}
                className='h-14 animate-pulse rounded-control border border-border bg-surface-secondary'
              />
            ))}
          </div>
        </CardBody>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className='items-center'>
        <div>
          <CardTitle>Weekly Availability</CardTitle>
          <p className='mt-1 text-body-sm text-text-secondary'>
            Add time windows between 7:00 AM and 8:00 PM (minimum 30 minutes, no overlaps).
          </p>
        </div>
        {!readOnly && (
          <div className='grid w-full grid-cols-1 gap-2 sm:grid-cols-2'>
            <Button
              type='button'
              variant='secondary'
              size='sm'
              className='w-full'
              onClick={() => handlePreset(8, 17)}
              disabled={isSaving}
            >
              Full Week (8 AM–5 PM)
            </Button>
            <Button
              type='button'
              variant='secondary'
              size='sm'
              className='w-full'
              onClick={() => handlePreset(8, 12)}
              disabled={isSaving}
            >
              Mornings (8 AM–12 PM)
            </Button>
            <Button
              type='button'
              variant='secondary'
              size='sm'
              className='w-full'
              onClick={() => handlePreset(13, 17)}
              disabled={isSaving}
            >
              Afternoons (1 PM–5 PM)
            </Button>
            <Button
              type='button'
              variant='danger'
              size='sm'
              className='w-full'
              onClick={() => setConfirmAction({ type: 'all' })}
              disabled={isSaving}
            >
              Clear All
            </Button>
          </div>
        )}
      </CardHeader>

      <CardBody className='flex flex-wrap gap-2 sm:block sm:space-y-3'>
        {error && (
          <Alert tone='danger' title='Invalid time window' className='w-full'>
            {error}
          </Alert>
        )}

        {byDay.map((day) => {
          const isDayAvailable = day.windows.length > 0;
          const nextBlock = findNextFreeBlock(day.windows);
          return (
          <div
            key={day.index}
            className='grow basis-full min-w-0 rounded-control border border-border bg-surface p-2 sm:grow-0 sm:basis-auto sm:p-3'
          >
            <div className='flex flex-wrap items-center justify-between gap-2'>
              <div className='flex min-w-0 items-center gap-3'>
                <h3 className='min-w-0 truncate text-caption font-medium text-text-primary sm:text-body-sm'>
                  {day.name}
                </h3>
                {!readOnly && (
                  <button
                    type='button'
                    role='switch'
                    aria-checked={isDayAvailable}
                    aria-label={`Toggle ${day.name} availability`}
                    disabled={isSaving}
                    onClick={() => handleToggleDay(day.index, day.windows)}
                    className='inline-flex items-center gap-2 rounded-pill py-0.5 text-caption font-medium text-text-secondary transition-colors hover:text-text-primary disabled:opacity-50'
                  >
                    <span
                      aria-hidden='true'
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                        isDayAvailable ? 'bg-apple-green-600' : 'bg-border-control'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 rounded-full bg-surface shadow-sm transition-transform ${
                          isDayAvailable ? 'translate-x-[1.125rem]' : 'translate-x-0.5'
                        }`}
                      />
                    </span>
                    <span
                      className={
                        isDayAvailable ? 'text-apple-green-700' : 'text-text-tertiary'
                      }
                    >
                      {isDayAvailable ? 'Available' : 'Unavailable'}
                    </span>
                  </button>
                )}
              </div>
              {!readOnly && isDayAvailable && (
                <Button
                  type='button'
                  variant='secondary'
                  size='sm'
                  onClick={() => handleAdd(day.index, day.windows)}
                  disabled={isSaving || !nextBlock}
                  title={
                    !nextBlock
                      ? 'No free time left (minimum 30 minutes)'
                      : 'Add another non-overlapping window'
                  }
                  className='max-sm:h-7 max-sm:min-h-0 max-sm:gap-1 max-sm:px-1.5 max-sm:text-caption'
                  icon={<Plus size={14} aria-hidden='true' />}
                >
                  Add split shift
                </Button>
              )}
            </div>

            {day.windows.length === 0 ? (
              <p className='mt-1.5 text-caption italic text-text-tertiary sm:mt-2'>
                Unavailable all day
              </p>
            ) : (
              <div className='mt-1.5 space-y-1.5 sm:mt-2 sm:space-y-2'>
                {day.windows.map((window) => {
                  const savedStart = normalizeTime(window.start_time);
                  const savedEnd = normalizeTime(window.end_time);
                  const draftStart = drafts[window.id]?.start_time ?? savedStart;
                  const draftEnd = drafts[window.id]?.end_time ?? savedEnd;
                  const isDirty = draftStart !== savedStart || draftEnd !== savedEnd;
                  const rowError = getWindowError(
                    window.day,
                    draftStart,
                    draftEnd,
                    window.id
                  );
                  const durationLabel = formatDuration(draftStart, draftEnd);

                  return (
                    <div
                      key={window.id}
                      className='flex flex-wrap items-center gap-1.5 rounded-control border border-border-light bg-surface-secondary p-1.5 sm:gap-2 sm:p-2'
                    >
                      <label className='flex min-w-0 flex-1 basis-32 items-center gap-1.5 text-caption text-text-secondary'>
                        Start
                        <input
                          type='time'
                          min={MIN_TIME}
                          max={MAX_TIME}
                          step={900}
                          aria-label={`${day.name} start time`}
                          value={draftStart}
                          disabled={readOnly || isSaving}
                          onChange={(event) => {
                            const nextStart = event.target.value;
                            setError(null);
                            setDrafts((prev) => ({
                              ...prev,
                              [window.id]: {
                                start_time: nextStart,
                                end_time: prev[window.id]?.end_time ?? savedEnd,
                              },
                            }));
                          }}
                          className='h-9 min-w-0 flex-1 rounded-control border border-border bg-surface px-2 text-caption tabular-nums text-text-primary sm:text-body-sm'
                        />
                      </label>

                      <span className='text-caption text-text-tertiary max-sm:hidden'>to</span>

                      <label className='flex min-w-0 flex-1 basis-32 items-center gap-1.5 text-caption text-text-secondary'>
                        End
                        <input
                          type='time'
                          min={MIN_TIME}
                          max={MAX_TIME}
                          step={900}
                          aria-label={`${day.name} end time`}
                          value={draftEnd}
                          disabled={readOnly || isSaving}
                          onChange={(event) => {
                            const nextEnd = event.target.value;
                            setError(null);
                            setDrafts((prev) => ({
                              ...prev,
                              [window.id]: {
                                start_time:
                                  prev[window.id]?.start_time ?? savedStart,
                                end_time: nextEnd,
                              },
                            }));
                          }}
                          className='h-9 min-w-0 flex-1 rounded-control border border-border bg-surface px-2 text-caption tabular-nums text-text-primary sm:text-body-sm'
                        />
                      </label>

                      {isDirty && !readOnly && (
                        <Button
                          type='button'
                          size='sm'
                          disabled={Boolean(rowError) || isSaving}
                          onClick={() =>
                            handleSaveWindow(window, draftStart, draftEnd)
                          }
                        >
                          Save
                        </Button>
                      )}

                      <Badge tone='neutral' size='sm' className='shrink-0 tabular-nums'>
                        {durationLabel ?? '—'}
                      </Badge>

                      {!readOnly && (
                        <button
                          type='button'
                          disabled={isSaving || window.id < 0}
                          onClick={() =>
                            setConfirmAction({ type: 'one', id: window.id })
                          }
                          aria-label={`Remove ${day.name} availability`}
                          className='ml-auto flex h-8 w-8 items-center justify-center rounded-control border border-border text-text-tertiary transition-colors hover:bg-danger-soft hover:text-danger sm:h-9 sm:w-9'
                        >
                          <X size={14} aria-hidden='true' />
                        </button>
                      )}

                      {rowError && (
                        <p className='w-full text-caption text-danger' role='alert'>
                          {rowError}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          );
        })}
      </CardBody>

      <ConfirmDialog
        isOpen={confirmAction !== null}
        title={
          confirmAction?.type === 'all'
            ? 'Clear all availability'
            : 'Remove availability'
        }
        message={
          confirmAction?.type === 'all'
            ? 'Remove every availability window for all days? This cannot be undone.'
            : 'Remove this availability window? This cannot be undone.'
        }
        confirmText={confirmAction?.type === 'all' ? 'Clear all' : 'Remove'}
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => {
          if (confirmAction?.type === 'all') {
            handleClear();
          } else if (confirmAction?.type === 'one') {
            handleDelete(confirmAction.id);
          }
          setConfirmAction(null);
        }}
      />
    </Card>
  );
}
