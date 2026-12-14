// pages/registrar/ImportArchivePage.tsx
// Full history of import batches: roll back a committed import or delete an
// old batch log record (imported data is never removed).
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Check, Eye, History, Loader2, RotateCcw, Trash2 } from 'lucide-react';
import { useMe } from '../../hooks/useAuth';
import { useToast } from '../../hooks/useToast';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  EmptyState,
  LinkButton,
  PageHeader,
  Table,
  TableContainer,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from '../../components/ui';
import {
  useClearUnpublishedScheduleRuns,
  useDeleteImportBatch,
  useDeleteScheduleRun,
  useImportBatches,
  useRollbackImportBatch,
  useScheduleRuns,
  useTerms,
} from '../../hooks/Schedule.hooks';
import { usePublishRun } from '../../hooks/GenerateManagement.hooks';
import {
  clearRecentImportBatch,
  recentImportBatchId,
} from '../../services/recentImport';
import { DesktopRecommendedBanner } from '../../components/shared/DesktopRecommendedBanner';
import { formatAlgorithm, formatRuntime } from '../../utils/timetableLayout';
import type { ImportBatch, ScheduleRun } from '../../types/Types';

function batchName(batch: ImportBatch) {
  return batch.filename || `Batch #${batch.id}`;
}

export default function ImportArchivePage() {
  const { data: me } = useMe();
  const toast = useToast();
  const { data: batches, isLoading } = useImportBatches();
  const { data: scheduleRuns, isLoading: runsLoading } = useScheduleRuns();
  const { data: terms } = useTerms();
  const rollbackBatch = useRollbackImportBatch();
  const deleteBatch = useDeleteImportBatch();
  const deleteScheduleRun = useDeleteScheduleRun();
  const clearUnpublishedRuns = useClearUnpublishedScheduleRuns();
  const publishRun = usePublishRun();
  const [rollbackTarget, setRollbackTarget] = useState<ImportBatch | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ImportBatch | null>(null);
  const [deleteRunTarget, setDeleteRunTarget] = useState<ScheduleRun | null>(null);
  const [clearRunsConfirmOpen, setClearRunsConfirmOpen] = useState(false);
  const [publishingRunId, setPublishingRunId] = useState<number | null>(null);

  const handleRollback = () => {
    if (!rollbackTarget) return;
    const name = batchName(rollbackTarget);
    rollbackBatch.mutate(rollbackTarget.id, {
      onSuccess: () => {
        setRollbackTarget(null);
        toast.addToast({
          type: 'success',
          title: 'Import reverted',
          description: `${name} has been reverted.`,
        });
      },
      onError: (error: Error) => {
        setRollbackTarget(null);
        toast.addToast({
          type: 'error',
          title: 'Revert blocked',
          description: error.message || 'Unable to revert this import batch.',
        });
      },
    });
  };

  const handleDelete = () => {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    deleteBatch.mutate(id, {
      onSuccess: () => {
        // Drop the session pointer so the inline card never holds a stale id.
        if (me?.id && recentImportBatchId(me.id) === id) {
          clearRecentImportBatch(me.id);
        }
        setDeleteTarget(null);
        toast.addToast({
          type: 'success',
          title: 'Import record deleted',
          description: 'Imported data was left untouched.',
        });
      },
      onError: (error: Error) => {
        setDeleteTarget(null);
        toast.addToast({
          type: 'error',
          title: 'Could not delete import record',
          description: error.message || 'Unable to delete this batch.',
        });
      },
    });
  };

  const handleDeleteRun = () => {
    if (!deleteRunTarget) return;
    const id = deleteRunTarget.id;
    deleteScheduleRun.mutate(id, {
      onSuccess: () => {
        setDeleteRunTarget(null);
        toast.addToast({
          type: 'success',
          title: `Schedule #${id} deleted`,
        });
      },
      onError: (error: Error) => {
        setDeleteRunTarget(null);
        toast.addToast({
          type: 'error',
          title: 'Could not delete schedule run',
          description: error.message || 'Unable to delete this schedule run.',
        });
      },
    });
  };

  const handleClearUnpublishedRuns = () => {
    clearUnpublishedRuns.mutate(undefined, {
      onSuccess: (result) => {
        setClearRunsConfirmOpen(false);
        toast.addToast({
          type: 'success',
          title: 'Non-active schedule runs cleared',
          description: `Removed ${result.deleted} outdated run${
            result.deleted === 1 ? '' : 's'
          }. Active published schedules were preserved.`,
        });
      },
      onError: (error: Error) => {
        setClearRunsConfirmOpen(false);
        toast.addToast({
          type: 'error',
          title: 'Could not clear schedule runs',
          description: error.message || 'Please try again.',
        });
      },
    });
  };

  const handlePublishRun = (run: ScheduleRun) => {
    setPublishingRunId(run.id);
    const termLabel = run.term
      ? (termNameById.get(run.term) ?? `Term #${run.term}`)
      : 'this term';
    publishRun.mutate(
      { runId: run.id },
      {
        onSuccess: () => {
          setPublishingRunId(null);
          toast.addToast({
            type: 'success',
            title: `Schedule #${run.id} published`,
            description: `Now active for ${termLabel}.`,
          });
        },
        onError: (error: Error) => {
          setPublishingRunId(null);
          toast.addToast({
            type: 'error',
            title: 'Could not publish schedule',
            description:
              error.message || 'Unable to publish this schedule run.',
          });
        },
      }
    );
  };

  const rows = batches ?? [];
  const runs = scheduleRuns ?? [];
  const activePublishedRunIds = new Set<number>();
  const seenPublishedTerms = new Set<number | null>();
  for (const run of [...runs].sort(
    (a, b) =>
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime() ||
      b.id - a.id
  )) {
    const termKey = run.term ?? null;
    if (run.published && !seenPublishedTerms.has(termKey)) {
      seenPublishedTerms.add(termKey);
      activePublishedRunIds.add(run.id);
    }
  }
  const clearableRunsCount = runs.filter(
    (run) => !activePublishedRunIds.has(run.id)
  ).length;
  const termNameById = new Map((terms ?? []).map((term) => [term.id, term.name]));

  return (
    <section className='w-full max-w-7xl px-0 py-0 md:px-6 md:py-6'>
      <PageHeader
        title='History'
        description='Spreadsheet imports and schedule generation runs across terms.'
      />

      <DesktopRecommendedBanner
        storageKey='desktop-banner-import-archive'
        className='mt-4'
      />

      <Card className='mt-6'>
        <CardHeader>
          <div>
            <CardTitle>All import batches</CardTitle>
            <CardDescription className='mt-1'>
              Deleting a record keeps the imported data but removes the ability
              to revert that import.
            </CardDescription>
          </div>
        </CardHeader>
        <CardBody>
          {isLoading ? (
            <div
              className='flex items-center gap-2 py-4 text-body-sm text-text-secondary'
              role='status'
            >
              <Loader2
                size={16}
                className='animate-spin text-apple-green-600'
                aria-hidden='true'
              />
              Loading import batches…
            </div>
          ) : rows.length === 0 ? (
            <EmptyState
              className='py-8'
              icon={History}
              title='No imports yet'
              description='Committed spreadsheets will appear here.'
            />
          ) : (
            <>
              <div className='hidden md:block'>
                <TableContainer>
                  <Table aria-label='Import archive'>
                    <THead>
                      <TR>
                        <TH>File</TH>
                        <TH>Imported</TH>
                        <TH>Status</TH>
                        <TH>Summary</TH>
                        <TH>Uploaded by</TH>
                        <TH className='text-right'>Actions</TH>
                      </TR>
                    </THead>
                    <TBody>
                      {rows.map((batch) => {
                        const isRolledBack = batch.status === 'rolled_back';
                        return (
                          <TR key={batch.id}>
                            <TD className='font-medium text-text-primary'>
                              {batchName(batch)}
                            </TD>
                            <TD className='whitespace-nowrap tabular-nums text-caption text-text-secondary'>
                              {new Date(batch.created_at).toLocaleString()}
                            </TD>
                            <TD>
                              <Badge
                                tone={isRolledBack ? 'neutral' : 'success'}
                                size='sm'
                              >
                                {isRolledBack ? 'Reverted' : 'Committed'}
                              </Badge>
                            </TD>
                            <TD className='text-caption text-text-secondary'>
                              {batch.summary?.creates ?? 0} new ·{' '}
                              {batch.summary?.updates ?? 0} updated
                            </TD>
                            <TD className='text-caption text-text-secondary'>
                              {batch.uploaded_by ?? '—'}
                            </TD>
                            <TD className='whitespace-nowrap'>
                              <div className='flex items-center justify-end gap-1.5'>
                                <button
                                  type='button'
                                  title={
                                    isRolledBack
                                      ? 'Already reverted'
                                      : 'Revert import'
                                  }
                                  aria-label={
                                    isRolledBack
                                      ? `${batchName(batch)} already reverted`
                                      : `Revert ${batchName(batch)}`
                                  }
                                  disabled={
                                    isRolledBack || rollbackBatch.isPending
                                  }
                                  onClick={() => setRollbackTarget(batch)}
                                  className='inline-flex h-8 w-8 items-center justify-center rounded border border-border bg-surface-secondary text-text-secondary transition hover:bg-apple-green-50 hover:text-apple-green-700 disabled:cursor-not-allowed disabled:opacity-50'
                                >
                                  <RotateCcw size={15} aria-hidden='true' />
                                </button>
                                <button
                                  type='button'
                                  title='Delete import record'
                                  aria-label={`Delete ${batchName(batch)}`}
                                  disabled={deleteBatch.isPending}
                                  onClick={() => setDeleteTarget(batch)}
                                  className='inline-flex h-8 w-8 items-center justify-center rounded border border-border bg-surface-secondary text-text-secondary transition hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-50'
                                >
                                  <Trash2 size={15} aria-hidden='true' />
                                </button>
                              </div>
                            </TD>
                          </TR>
                        );
                      })}
                    </TBody>
                  </Table>
                </TableContainer>
              </div>

              <div className='flex flex-wrap gap-3 md:hidden'>
                {rows.map((batch) => {
                  const isRolledBack = batch.status === 'rolled_back';
                  return (
                    <div
                      key={batch.id}
                      className='grow basis-40 min-w-0 rounded-control border border-border bg-surface p-3'
                    >
                      <div className='flex flex-wrap items-start justify-between gap-2'>
                        <p className='truncate text-body-sm font-medium text-text-primary'>
                          {batchName(batch)}
                        </p>
                        <Badge
                          tone={isRolledBack ? 'neutral' : 'success'}
                          size='sm'
                        >
                          {isRolledBack ? 'Reverted' : 'Committed'}
                        </Badge>
                      </div>
                      <p className='mt-2 text-caption text-text-secondary'>
                        {new Date(batch.created_at).toLocaleString()}
                      </p>
                      <p className='text-caption text-text-secondary'>
                        {batch.summary?.creates ?? 0} new ·{' '}
                        {batch.summary?.updates ?? 0} updated
                      </p>
                      <div className='mt-3 flex gap-2'>
                        <Button
                          variant='secondary'
                          size='sm'
                          className='flex-1'
                          icon={<RotateCcw size={14} aria-hidden='true' />}
                          disabled={isRolledBack || rollbackBatch.isPending}
                          onClick={() => setRollbackTarget(batch)}
                        >
                          Revert
                        </Button>
                        <Button
                          variant='danger'
                          size='sm'
                          className='flex-1'
                          icon={<Trash2 size={14} aria-hidden='true' />}
                          disabled={deleteBatch.isPending}
                          onClick={() => setDeleteTarget(batch)}
                        >
                          Delete
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </CardBody>
      </Card>

      <Card className='mt-6'>
        <CardHeader className='items-center'>
          <div>
            <CardTitle>Schedule Generation History</CardTitle>
            <CardDescription className='mt-1'>
              Historical schedule runs across terms. Inspect any run or remove
              outdated drafts.
            </CardDescription>
          </div>
          {clearableRunsCount > 0 && (
            <Button
              variant='danger'
              size='sm'
              icon={<Trash2 size={14} aria-hidden='true' />}
              disabled={clearUnpublishedRuns.isPending}
              onClick={() => setClearRunsConfirmOpen(true)}
            >
              Clear Non-Active
            </Button>
          )}
        </CardHeader>
        <CardBody>
          {runsLoading ? (
            <div
              className='flex items-center gap-2 py-4 text-body-sm text-text-secondary'
              role='status'
            >
              <Loader2
                size={16}
                className='animate-spin text-apple-green-600'
                aria-hidden='true'
              />
              Loading schedule runs…
            </div>
          ) : runs.length === 0 ? (
            <EmptyState
              className='py-8'
              icon={CalendarDays}
              title='No schedule generations yet'
              description='Generated schedule runs will appear here.'
            />
          ) : (
            <>
              <div className='hidden md:block'>
                <TableContainer className='max-h-[28rem] overflow-y-auto'>
                  <Table aria-label='Schedule Generation History'>
                    <THead>
                      <TR>
                        <TH className='sticky top-0 z-10 bg-surface-tertiary'>
                          Schedule #
                        </TH>
                        <TH className='sticky top-0 z-10 bg-surface-tertiary'>
                          Term
                        </TH>
                        <TH className='sticky top-0 z-10 bg-surface-tertiary'>
                          Algorithm
                        </TH>
                        <TH className='sticky top-0 z-10 bg-surface-tertiary'>
                          Status
                        </TH>
                        <TH className='sticky top-0 z-10 bg-surface-tertiary text-right'>
                          Classes
                        </TH>
                        <TH className='sticky top-0 z-10 bg-surface-tertiary text-right'>
                          Runtime
                        </TH>
                        <TH className='sticky top-0 z-10 bg-surface-tertiary'>
                          Generated At
                        </TH>
                        <TH className='sticky top-0 z-10 bg-surface-tertiary text-right'>
                          Actions
                        </TH>
                      </TR>
                    </THead>
                    <TBody>
                      {runs.map((run) => {
                        const termLabel = run.term
                          ? (termNameById.get(run.term) ?? `Term #${run.term}`)
                          : '—';
                        const isActivePublished = activePublishedRunIds.has(run.id);
                        const canPublish =
                          run.status === 'feasible' &&
                          run.class_count > 0 &&
                          !isActivePublished;
                        const statusLabel = isActivePublished
                          ? 'Published (Active)'
                          : run.status === 'feasible'
                            ? 'Feasible'
                            : 'Infeasible';
                        const statusTone = isActivePublished
                          ? 'success'
                          : run.status === 'feasible'
                            ? 'neutral'
                            : 'danger';
                        return (
                          <TR key={run.id}>
                            <TD className='font-medium tabular-nums text-text-primary'>
                              #{run.id}
                            </TD>
                            <TD className='text-caption text-text-secondary'>
                              {termLabel}
                            </TD>
                            <TD className='text-body-sm text-text-primary'>
                              {formatAlgorithm(run.algorithm)}
                            </TD>
                            <TD className='whitespace-nowrap'>
                              <Badge tone={statusTone} size='sm'>
                                {statusLabel}
                              </Badge>
                            </TD>
                            <TD className='text-right tabular-nums text-body-sm text-text-primary'>
                              {run.class_count}
                            </TD>
                            <TD className='text-right tabular-nums text-caption text-text-secondary'>
                              {formatRuntime(run.runtime_ms)}
                            </TD>
                            <TD className='whitespace-nowrap tabular-nums text-caption text-text-secondary'>
                              {new Date(run.created_at).toLocaleString()}
                            </TD>
                            <TD className='whitespace-nowrap'>
                              <div className='flex items-center justify-end gap-1.5'>
                                <Link
                                  to={`/registrar/schedules?run=${run.id}`}
                                  title='View Schedule'
                                  aria-label={`View Schedule #${run.id}`}
                                  className='inline-flex h-8 w-8 items-center justify-center rounded border border-border bg-surface-secondary text-text-secondary transition hover:bg-apple-green-50 hover:text-apple-green-700'
                                >
                                  <Eye size={15} aria-hidden='true' />
                                </Link>
                                {canPublish && (
                                  <button
                                    type='button'
                                    title='Publish schedule'
                                    aria-label={`Publish Schedule #${run.id}`}
                                    disabled={publishRun.isPending}
                                    onClick={() => handlePublishRun(run)}
                                    className='inline-flex h-8 w-8 items-center justify-center rounded border border-border bg-surface-secondary text-text-secondary transition hover:bg-apple-green-50 hover:text-apple-green-700 disabled:cursor-not-allowed disabled:opacity-50'
                                  >
                                    {publishingRunId === run.id ? (
                                      <Loader2
                                        size={15}
                                        className='animate-spin'
                                        aria-hidden='true'
                                      />
                                    ) : (
                                      <Check size={15} aria-hidden='true' />
                                    )}
                                  </button>
                                )}
                                {!isActivePublished && (
                                  <button
                                    type='button'
                                    title='Delete schedule run'
                                    aria-label={`Delete Schedule #${run.id}`}
                                    disabled={deleteScheduleRun.isPending}
                                    onClick={() => setDeleteRunTarget(run)}
                                    className='inline-flex h-8 w-8 items-center justify-center rounded border border-border bg-surface-secondary text-text-secondary transition hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-50'
                                  >
                                    <Trash2 size={15} aria-hidden='true' />
                                  </button>
                                )}
                              </div>
                            </TD>
                          </TR>
                        );
                      })}
                    </TBody>
                  </Table>
                </TableContainer>
              </div>

              <div className='flex flex-wrap gap-3 md:hidden'>
                {runs.map((run) => {
                  const termLabel = run.term
                    ? (termNameById.get(run.term) ?? `Term #${run.term}`)
                    : '—';
                  const isActivePublished = activePublishedRunIds.has(run.id);
                  const canPublish =
                    run.status === 'feasible' &&
                    run.class_count > 0 &&
                    !isActivePublished;
                  const statusLabel = isActivePublished
                    ? 'Published (Active)'
                    : run.status === 'feasible'
                      ? 'Feasible'
                      : 'Infeasible';
                  const statusTone = isActivePublished
                    ? 'success'
                    : run.status === 'feasible'
                      ? 'neutral'
                      : 'danger';
                  return (
                    <div
                      key={run.id}
                      className='grow basis-48 min-w-0 rounded-control border border-border bg-surface p-3'
                    >
                      <div className='flex flex-wrap items-start justify-between gap-2'>
                        <p className='text-body-sm font-medium tabular-nums text-text-primary'>
                          Schedule #{run.id}
                        </p>
                        <Badge tone={statusTone} size='sm'>
                          {statusLabel}
                        </Badge>
                      </div>
                      <p className='mt-1.5 text-caption text-text-secondary'>
                        {termLabel} · {formatAlgorithm(run.algorithm)}
                      </p>
                      <p className='mt-1 text-caption tabular-nums text-text-secondary'>
                        {run.class_count} classes · {formatRuntime(run.runtime_ms)}
                      </p>
                      <p className='mt-1 text-caption text-text-tertiary'>
                        {new Date(run.created_at).toLocaleString()}
                      </p>
                      <div className='mt-3 flex flex-wrap gap-2'>
                        <LinkButton
                          to={`/registrar/schedules?run=${run.id}`}
                          variant='secondary'
                          size='sm'
                          className='flex-1'
                        >
                          View Schedule
                        </LinkButton>
                        {canPublish && (
                          <Button
                            size='sm'
                            loading={publishingRunId === run.id}
                            disabled={publishRun.isPending}
                            onClick={() => handlePublishRun(run)}
                          >
                            Publish
                          </Button>
                        )}
                        {!isActivePublished && (
                          <Button
                            variant='danger'
                            size='sm'
                            icon={<Trash2 size={14} aria-hidden='true' />}
                            disabled={deleteScheduleRun.isPending}
                            onClick={() => setDeleteRunTarget(run)}
                          >
                            Delete
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </CardBody>
      </Card>

      <ConfirmDialog
        open={Boolean(rollbackTarget)}
        onClose={() => {
          if (!rollbackBatch.isPending) setRollbackTarget(null);
        }}
        onConfirm={handleRollback}
        title='Revert import'
        description={`Revert ${
          rollbackTarget ? batchName(rollbackTarget) : ''
        }? Created records will be deleted and updated records restored. Imports referenced by an active ScheduleRun cannot be reverted.`}
        confirmLabel='Revert import'
        tone='danger'
        loading={rollbackBatch.isPending}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!deleteBatch.isPending) setDeleteTarget(null);
        }}
        onConfirm={handleDelete}
        title='Delete import record'
        description={`Delete ${
          deleteTarget ? batchName(deleteTarget) : ''
        }? Imported data is not removed, but this import can no longer be reverted.`}
        confirmLabel='Delete'
        tone='danger'
        loading={deleteBatch.isPending}
      />

      <ConfirmDialog
        open={Boolean(deleteRunTarget)}
        onClose={() => {
          if (!deleteScheduleRun.isPending) setDeleteRunTarget(null);
        }}
        onConfirm={handleDeleteRun}
        title={`Delete Schedule #${deleteRunTarget?.id ?? ''}`}
        description='Delete this non-published schedule run? Generated class slots for this run will be removed, while master data and teaching loads remain untouched.'
        confirmLabel='Delete'
        tone='danger'
        loading={deleteScheduleRun.isPending}
      />

      <ConfirmDialog
        open={clearRunsConfirmOpen}
        onClose={() => {
          if (!clearUnpublishedRuns.isPending) setClearRunsConfirmOpen(false);
        }}
        onConfirm={handleClearUnpublishedRuns}
        title='Clear non-active schedule runs'
        description={`Remove all ${clearableRunsCount} non-active schedule run${
          clearableRunsCount === 1 ? '' : 's'
        } (including outdated test runs and superseded versions)? Active published schedules remain untouched.`}
        confirmLabel='Clear Non-Active'
        tone='danger'
        loading={clearUnpublishedRuns.isPending}
      />
    </section>
  );
}
