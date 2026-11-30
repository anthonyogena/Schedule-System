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

const START_HOUR = 7;
const END_HOUR = 21;
const HOURS = Array.from(
  { length: END_HOUR - START_HOUR + 1 },
  (_, index) => START_HOUR + index
);

function formatHour(hour: number) {
  const h = hour % 12 || 12;
  return `${h}:00 ${hour < 12 ? 'AM' : 'PM'}`;
}

const timeValue = (hour: number) => `${String(hour).padStart(2, '0')}:00`;

const normalizeTime = (time: string) => time.slice(0, 5);

const toMinutes = (time: string) => {
  const [hours, minutes] = normalizeTime(time).split(':').map(Number);
  return hours * 60 + minutes;
};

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

  const validate = (day: number, start: number, end: number, excludeId?: number) => {
    if (end <= start) {
      setError('End time must be later than start time.');
      return false;
    }
    if (conflictFor(day, start, end, excludeId)) {
      setError('This time overlaps another block on the same day.');
      return false;
    }
    setError(null);
    return true;
  };

  const handleUpdate = (
    window: AvailabilityWindow,
    patch: Partial<{
      start_time: string;
      end_time: string;
      is_preferred: boolean;
    }>
  ) => {
    const start = toMinutes(patch.start_time ?? window.start_time);
    let end = toMinutes(patch.end_time ?? window.end_time);
    if (end <= start) end = Math.min(start + 60, END_HOUR * 60);
    if (!validate(window.day, start, end, window.id)) return;

    updateMutation.mutate(
      {
        id: window.id,
        payload: {
          start_time: timeValue(Math.floor(start / 60)),
          end_time: timeValue(Math.floor(end / 60)),
          is_preferred: patch.is_preferred ?? window.is_preferred,
        },
      },
      { onSuccess: () => onChange?.(), onError: showError }
    );
  };

  const handlePreferred = (window: AvailabilityWindow) => {
    updateMutation.mutate(
      {
        id: window.id,
        payload: { is_preferred: !window.is_preferred },
      },
      { onSuccess: () => onChange?.(), onError: showError }
    );
  };

  const handleDelete = (id: number) => {
    if (id < 0) return;
    deleteMutation.mutate(id, {
      onSuccess: () => onChange?.(),
      onError: showError,
    });
  };

  const nextFreeBlock = (day: number) => {
    const existing = windows
      .filter((window) => window.day === day)
      .map((window) => [
        toMinutes(window.start_time),
        toMinutes(window.end_time),
      ])
      .sort((a, b) => a[0] - b[0]);

    let start = 8 * 60;
    for (const [existingStart, existingEnd] of existing) {
      if (start + 240 <= existingStart) break;
      if (start < existingEnd) start = existingEnd;
    }
    const end = Math.min(start + 240, END_HOUR * 60);
    return { start, end };
  };

  const handleAdd = (day: number) => {
    const { start, end } = nextFreeBlock(day);
    if (start >= END_HOUR * 60 || !validate(day, start, end)) {
      setError('No free time left on this day.');
      return;
    }
    createMutation.mutate(
      {
        day,
        start_time: timeValue(Math.floor(start / 60)),
        end_time: timeValue(Math.floor(end / 60)),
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
    bulkMutation.mutate(
      {
        deletes,
        creates: DAYS.map((day) => ({
          day: day.index,
          start_time: timeValue(startHour),
          end_time: timeValue(endHour),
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
            Add exact time windows per day. Times must not overlap.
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

      <CardBody className='space-y-3'>
        {error && (
          <Alert tone='danger' title='Invalid time window'>
            {error}
          </Alert>
        )}

        {byDay.map((day) => (
          <div
            key={day.index}
            className='rounded-control border border-border bg-surface p-3'
          >
            <div className='flex items-center justify-between gap-2'>
              <h3 className='text-body-sm font-medium text-text-primary'>
                {day.name}
              </h3>
              {!readOnly && (
                <Button
                  type='button'
                  variant='secondary'
                  size='sm'
                  onClick={() => handleAdd(day.index)}
                  disabled={isSaving}
                  icon={<Plus size={14} aria-hidden='true' />}
                >
                  Add hours
                </Button>
              )}
            </div>

            {day.windows.length === 0 ? (
              <p className='mt-2 text-caption text-text-tertiary'>
                No availability set.
              </p>
            ) : (
              <div className='mt-2 space-y-2'>
                {day.windows.map((window) => {
                  const start = toMinutes(window.start_time);
                  const end = toMinutes(window.end_time);
                  const endOptions = HOURS.filter(
                    (hour) => hour * 60 > start
                  );
                  return (
                    <div
                      key={window.id}
                      className='flex flex-wrap items-center gap-2 rounded-control border border-border-light bg-surface-secondary p-2'
                    >
                      <label className='flex items-center gap-1 text-caption text-text-secondary'>
                        Start
                        <select
                          aria-label={`${day.name} start time`}
                          value={normalizeTime(window.start_time)}
                          disabled={readOnly || isSaving}
                          onChange={(event) =>
                            handleUpdate(window, {
                              start_time: event.target.value,
                            })
                          }
                          className='h-11 rounded-control border border-border bg-surface px-2 text-body-sm text-text-primary sm:h-9'
                        >
                          {HOURS.filter((hour) => hour < END_HOUR).map(
                            (hour) => (
                              <option key={hour} value={timeValue(hour)}>
                                {formatHour(hour)}
                              </option>
                            )
                          )}
                        </select>
                      </label>

                      <span className='text-caption text-text-tertiary'>to</span>

                      <label className='flex items-center gap-1 text-caption text-text-secondary'>
                        End
                        <select
                          aria-label={`${day.name} end time`}
                          value={normalizeTime(window.end_time)}
                          disabled={readOnly || isSaving}
                          onChange={(event) =>
                            handleUpdate(window, {
                              end_time: event.target.value,
                            })
                          }
                          className='h-11 rounded-control border border-border bg-surface px-2 text-body-sm text-text-primary sm:h-9'
                        >
                          {endOptions.map((hour) => (
                            <option key={hour} value={timeValue(hour)}>
                              {formatHour(hour)}
                            </option>
                          ))}
                        </select>
                      </label>

                      <button
                        type='button'
                        disabled={readOnly || isSaving}
                        onClick={() => handlePreferred(window)}
                        aria-pressed={window.is_preferred}
                        className={`rounded-pill px-2.5 py-1 text-caption font-medium transition-colors ${
                          window.is_preferred
                            ? 'bg-apple-green-600 text-white'
                            : 'border border-apple-green-300 bg-apple-green-50 text-apple-green-700'
                        }`}
                      >
                        {window.is_preferred ? 'Preferred' : 'Available'}
                      </button>

                      {!readOnly && (
                        <button
                          type='button'
                          disabled={isSaving || window.id < 0}
                          onClick={() =>
                            setConfirmAction({ type: 'one', id: window.id })
                          }
                          aria-label={`Remove ${day.name} availability`}
                          className='ml-auto flex h-11 w-11 items-center justify-center rounded-control border border-border text-text-tertiary transition-colors hover:bg-danger-soft hover:text-danger sm:h-9 sm:w-9'
                        >
                          <X size={14} aria-hidden='true' />
                        </button>
                      )}

                      {end <= start && (
                        <p className='w-full text-caption text-danger'>
                          End time must be later than start time.
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ))}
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
