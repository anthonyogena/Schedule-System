// pages/registrar/ImportArchivePage.tsx
// Full history of import batches: roll back a committed import or delete an
// old batch log record (imported data is never removed).
import { useState } from 'react';
import { History, Loader2, RotateCcw, Trash2 } from 'lucide-react';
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
  useDeleteImportBatch,
  useImportBatches,
  useRollbackImportBatch,
} from '../../hooks/Schedule.hooks';
import {
  clearRecentImportBatch,
  recentImportBatchId,
} from '../../services/recentImport';
import { DesktopRecommendedBanner } from '../../components/shared/DesktopRecommendedBanner';
import type { ImportBatch } from '../../types/Types';

function batchName(batch: ImportBatch) {
  return batch.filename || `Batch #${batch.id}`;
}

export default function ImportArchivePage() {
  const { data: me } = useMe();
  const toast = useToast();
  const { data: batches, isLoading } = useImportBatches();
  const rollbackBatch = useRollbackImportBatch();
  const deleteBatch = useDeleteImportBatch();
  const [rollbackTarget, setRollbackTarget] = useState<ImportBatch | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ImportBatch | null>(null);

  const handleRollback = () => {
    if (!rollbackTarget) return;
    const name = batchName(rollbackTarget);
    rollbackBatch.mutate(rollbackTarget.id, {
      onSuccess: () => {
        setRollbackTarget(null);
        toast.addToast({
          type: 'success',
          title: 'Import rolled back',
          description: `${name} has been reverted.`,
        });
      },
      onError: (error: Error) => {
        setRollbackTarget(null);
        toast.addToast({
          type: 'error',
          title: 'Rollback blocked',
          description: error.message || 'Unable to roll back this import batch.',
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

  const rows = batches ?? [];

  return (
    <section className='w-full max-w-7xl px-0 py-0 md:px-6 md:py-6'>
      <PageHeader
        title='Import Archive'
        description='Every committed spreadsheet import. Roll one back, or delete old log records.'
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
              to roll that import back.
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
                            <TD className='text-caption text-text-secondary'>
                              {new Date(batch.created_at).toLocaleString()}
                            </TD>
                            <TD>
                              <Badge
                                tone={isRolledBack ? 'neutral' : 'success'}
                                size='sm'
                              >
                                {isRolledBack ? 'Rolled back' : 'Committed'}
                              </Badge>
                            </TD>
                            <TD className='text-caption text-text-secondary'>
                              {batch.summary?.creates ?? 0} new ·{' '}
                              {batch.summary?.updates ?? 0} updated
                            </TD>
                            <TD className='text-caption text-text-secondary'>
                              {batch.uploaded_by ?? '—'}
                            </TD>
                            <TD>
                              <div className='flex justify-end gap-2'>
                                <Button
                                  variant='secondary'
                                  size='sm'
                                  icon={
                                    <RotateCcw size={14} aria-hidden='true' />
                                  }
                                  disabled={
                                    isRolledBack || rollbackBatch.isPending
                                  }
                                  onClick={() => setRollbackTarget(batch)}
                                >
                                  Rollback
                                </Button>
                                <Button
                                  variant='danger'
                                  size='sm'
                                  icon={<Trash2 size={14} aria-hidden='true' />}
                                  disabled={deleteBatch.isPending}
                                  onClick={() => setDeleteTarget(batch)}
                                >
                                  Delete
                                </Button>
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
                          {isRolledBack ? 'Rolled back' : 'Committed'}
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
                          Rollback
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

      <ConfirmDialog
        open={Boolean(rollbackTarget)}
        onClose={() => {
          if (!rollbackBatch.isPending) setRollbackTarget(null);
        }}
        onConfirm={handleRollback}
        title='Roll back import batch'
        description={`Roll back ${
          rollbackTarget ? batchName(rollbackTarget) : ''
        }? Created records will be deleted and updated records restored. Imports referenced by an active ScheduleRun cannot be rolled back.`}
        confirmLabel='Roll back'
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
        }? Imported data is not removed, but this import can no longer be rolled back.`}
        confirmLabel='Delete'
        tone='danger'
        loading={deleteBatch.isPending}
      />
    </section>
  );
}
