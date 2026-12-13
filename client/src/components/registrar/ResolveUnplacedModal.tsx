// Shared "Resolve unplaced meeting" dialog: strict slots, intentional
// working-hour overrides, and same-department professor reassignment.
import { useState } from 'react';

import { Alert, Button, Modal, SelectField } from '../ui';
import {
  useResolveUnplaced,
  useUnplacedOptions,
} from '../../hooks/GenerateManagement.hooks';
import type {
  AlternateProfessorOption,
  ResolveUnplacedResponse,
  UnplacedMeeting,
  UnplacedOption,
} from '../../types/Types';

type ResolveUnplacedModalProps = {
  runId: number | null;
  meeting: UnplacedMeeting;
  onClose: () => void;
  onResolved?: (data: ResolveUnplacedResponse) => void;
};

export function ResolveUnplacedModal({
  runId,
  meeting,
  onClose,
  onResolved,
}: ResolveUnplacedModalProps) {
  const [selectedOption, setSelectedOption] =
    useState<UnplacedOption | null>(null);
  const [selectedProf, setSelectedProf] =
    useState<AlternateProfessorOption | null>(null);
  const [allowGeneral, setAllowGeneral] = useState(false);

  const resolveUnplaced = useResolveUnplaced();
  const unplacedOptions = useUnplacedOptions(
    runId,
    meeting.meeting_id,
    allowGeneral
  );

  const handleSubmit = () => {
    if (!runId || !selectedOption) return;
    resolveUnplaced.mutate(
      {
        runId,
        meetingId: meeting.meeting_id,
        payload: {
          day: selectedOption.day,
          start_time: selectedOption.start_time,
          room_id: selectedOption.room_id,
          allow_general: allowGeneral,
          prof_id: selectedOption.prof_id ?? null,
          allow_caps: Boolean(selectedOption.labels?.length),
        },
      },
      {
        onSuccess: (data) => {
          onResolved?.(data);
          onClose();
        },
      }
    );
  };

  const rawProf = (meeting.prof_label ?? '').trim().replace(/^demo_/, '');
  const profDisplay = rawProf ? `Prof. ${rawProf}` : 'Unassigned professor';

  return (
    <Modal
      open
      onClose={() => {
        if (!resolveUnplaced.isPending) onClose();
      }}
      title='Resolve unplaced meeting'
      description={`${meeting.subject_code} — ${meeting.subject_name} · ${meeting.section_name} · ${profDisplay}`}
      size='md'
      footer={
        <>
          <Button
            variant='secondary'
            onClick={onClose}
            disabled={resolveUnplaced.isPending}
          >
            Cancel
          </Button>
          <Button
            onClick={handleSubmit}
            loading={resolveUnplaced.isPending}
            disabled={!selectedOption}
          >
            Place meeting
          </Button>
        </>
      }
    >
      <div className='space-y-3'>
        <p className='text-body-sm text-text-secondary'>{meeting.reason}</p>

        {(unplacedOptions.data?.general_available || allowGeneral) && (
          <label className='flex items-start gap-2 text-body-sm text-text-secondary'>
            <input
              type='checkbox'
              checked={allowGeneral}
              onChange={(event) => {
                setAllowGeneral(event.target.checked);
                setSelectedOption(null);
              }}
              className='mt-0.5 h-4 w-4 rounded border-border text-apple-green-600'
            />
            Allow a general room when no laboratory room is free
          </label>
        )}

        {(unplacedOptions.data?.alternate_professors.length ?? 0) > 0 && (
          <SelectField
            id='unplaced-professor'
            label='Reassign to another professor'
            value={selectedProf?.prof_id ?? ''}
            onChange={(event) => {
              const next = (unplacedOptions.data?.alternate_professors ?? []).find(
                (row) => String(row.prof_id) === event.target.value
              );
              setSelectedProf(next ?? null);
              setSelectedOption(null);
            }}
          >
            <option value=''>{`Keep current professor (${profDisplay})`}</option>
            {(unplacedOptions.data?.alternate_professors ?? []).map((row) => (
              <option key={row.prof_id} value={row.prof_id}>
                {`${row.prof_label} ${
                  row.is_preferred ? '(Preferred)' : '(Same department)'
                }`}
              </option>
            ))}
          </SelectField>
        )}

        {unplacedOptions.isPending ? (
          <p className='text-body-sm text-text-secondary' role='status'>
            Finding conflict-free slots…
          </p>
        ) : unplacedOptions.isError ? (
          <Alert tone='danger'>Unable to load slot suggestions.</Alert>
        ) : (() => {
            const relaxed = selectedProf
              ? []
              : unplacedOptions.data?.relaxed_options ?? [];
            const visible =
              selectedProf?.options ??
              (unplacedOptions.data?.options.length
                ? unplacedOptions.data?.options
                : relaxed) ??
              [];
            if (visible.length === 0) {
              return (
                <Alert tone='warning'>
                  No conflict-free slot for {profDisplay}. Reassign above, or
                  accept a slot that exceeds a working-hour limit.
                </Alert>
              );
            }
            return (
              <>
                {relaxed.length > 0 && (
                  <Alert tone='warning'>
                    These slots have no double-booking, but they exceed{' '}
                    {profDisplay}&rsquo;s consecutive or daily hour limit.
                  </Alert>
                )}
                <ul className='space-y-2'>
                  {visible.map((option) => (
                    <li
                      key={`${option.prof_id ?? 'current'}-${option.day}-${option.start_time}-${option.room_id}`}
                    >
                      <label className='flex cursor-pointer items-center gap-2 rounded-control border border-border bg-surface px-3 py-2 text-body-sm'>
                        <input
                          type='radio'
                          name='unplaced-option'
                          checked={
                            selectedOption?.day === option.day &&
                            selectedOption.start_time === option.start_time &&
                            selectedOption.room_id === option.room_id &&
                            (selectedOption.prof_id ?? null) ===
                              (option.prof_id ?? null)
                          }
                          onChange={() => setSelectedOption(option)}
                          className='text-apple-green-600'
                        />
                        <span>
                          {option.day_display} {option.start_time}–
                          {option.end_time} · {option.room_name}
                          {option.labels?.length ? (
                            <span className='ml-2 text-caption text-danger'>
                              {option.labels.join(' · ')}
                            </span>
                          ) : null}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </>
            );
          })()}

        {resolveUnplaced.error && (
          <Alert tone='danger'>
            {(resolveUnplaced.error as Error).message}
          </Alert>
        )}
      </div>
    </Modal>
  );
}
