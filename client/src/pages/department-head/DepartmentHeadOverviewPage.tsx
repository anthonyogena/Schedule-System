import { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  CalendarDays,
  CheckCircle,
  ClipboardList,
  Clock,
  Download,
  Lock,
} from 'lucide-react';
import { useDepartmentHeadSubmissions } from '../../hooks/Professor.hooks';
import {
  useDepartmentLoadSubmissions,
  useDepartments,
  useExportSchedule,
  useScheduleRuns,
  useTerms,
} from '../../hooks/Schedule.hooks';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  LinkButton,
  LoadingState,
  Modal,
  PageHeader,
  StatCard,
} from '../../components/ui';
import { useToast } from '../../hooks/useToast';

export default function DepartmentHeadOverviewPage() {
  const toast = useToast();
  const departments = useDepartments({ headed: 'me' });
  const { data: terms } = useTerms();
  const { data: submissions, isLoading: submissionsLoading } =
    useDepartmentHeadSubmissions({ enabled: true });
  const { data: scheduleRuns } = useScheduleRuns();
  const exportScheduleMutation = useExportSchedule();

  const [exportOpen, setExportOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState<'pdf' | 'xlsx' | null>(null);

  const dept = (departments.data ?? [])[0] ?? null;

  const activeTerm = useMemo(
    () => (terms ?? []).find((t) => t.is_active) ?? (terms ?? [])[0] ?? null,
    [terms]
  );
  const activeTermId = activeTerm?.id ?? null;

  const { data: loadSubmissions, isLoading: loadsLoading } =
    useDepartmentLoadSubmissions(activeTermId);

  const currentSubmission = useMemo(() => {
    if (!dept) return null;
    return (
      (loadSubmissions ?? []).find((row) => row.department_id === dept.id) ??
      null
    );
  }, [loadSubmissions, dept]);

  const activeRunId = useMemo(() => {
    const runs = scheduleRuns ?? [];
    if (runs.length === 0) return null;
    if (activeTermId) {
      const termRuns = runs.filter((r) => r.term === activeTermId);
      if (termRuns.length > 0) return termRuns[0].id;
    }
    return runs[0].id;
  }, [scheduleRuns, activeTermId]);

  const allPrefItems = useMemo(
    () => (submissions ?? []).flatMap((s) => s.items),
    [submissions]
  );
  const pendingPrefsCount = allPrefItems.filter(
    (item) => item.preference.status === 'submitted'
  ).length;
  const publishedPrefsCount = allPrefItems.filter(
    (item) => item.preference.status === 'published'
  ).length;

  const assignedLoadsCount = currentSubmission?.assignment_count ?? 0;
  const loadStatus = currentSubmission?.status ?? 'draft';
  const loadStatusLabel =
    loadStatus === 'locked'
      ? 'Locked'
      : loadStatus === 'submitted'
        ? 'Submitted'
        : 'Draft';

  const handleExportDepartmentSchedule = async (format: 'pdf' | 'xlsx') => {
    if (!activeRunId) return;
    setExportFormat(format);
    try {
      const blob = await exportScheduleMutation.mutateAsync({
        runId: activeRunId,
        format,
        departmentId: dept?.id ?? null,
      });
      const deptSlug = dept
        ? dept.name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '')
        : 'department';
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `schedule-${deptSlug}.${format}`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
      setExportOpen(false);
    } catch {
      toast.addToast({
        type: 'error',
        title: 'Failed to export department schedule',
      });
    } finally {
      setExportFormat(null);
    }
  };

  const isLoading =
    departments.isLoading || submissionsLoading || (Boolean(activeTermId) && loadsLoading);

  return (
    <section className='w-full space-y-6'>
      <PageHeader
        eyebrow={dept?.name || 'Department Head'}
        title='Department Head Dashboard'
        description='Step 1: Review Preferences → Step 2: Assign Teaching Loads → Step 3: Submit to Registrar'
        actions={
          <Button
            size='sm'
            variant='secondary'
            icon={<Download size={14} aria-hidden='true' />}
            disabled={!activeRunId || exportFormat !== null}
            onClick={() => setExportOpen(true)}
          >
            Export
          </Button>
        }
      />

      {isLoading ? (
        <LoadingState label='Loading department overview…' />
      ) : (
        <>
          {pendingPrefsCount > 0 ? (
            <Alert
              tone='warning'
              title={`${pendingPrefsCount} faculty preference${pendingPrefsCount === 1 ? '' : 's'} awaiting review`}
              action={
                <LinkButton
                  to='/department-head/assignments?tab=submissions'
                  size='sm'
                  variant='secondary'
                >
                  Review submissions
                </LinkButton>
              }
            >
              Approve, publish, or return submitted faculty preferences before finalizing teaching loads.
            </Alert>
          ) : loadStatus === 'draft' && assignedLoadsCount > 0 ? (
            <Alert
              tone='info'
              title='Department teaching loads are still in draft'
              action={
                <LinkButton
                  to='/department-head/assignments?tab=loads'
                  size='sm'
                  variant='secondary'
                >
                  Review &amp; submit
                </LinkButton>
              }
            >
              {assignedLoadsCount} section load{assignedLoadsCount === 1 ? '' : 's'} assigned for{' '}
              {activeTerm?.name ?? 'the active term'}. Submit to the Registrar when ready.
            </Alert>
          ) : null}

          <div className='grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4'>
            <StatCard
              icon={Clock}
              label='Pending Preferences'
              value={pendingPrefsCount}
              hint={`${publishedPrefsCount} published`}
              className='p-4 sm:p-4'
              valueClassName='text-xl font-semibold leading-snug truncate'
            />
            <StatCard
              icon={BookOpen}
              label='Assigned Teaching Loads'
              value={assignedLoadsCount}
              hint='Section loads this term'
              className='p-4 sm:p-4'
              valueClassName='text-xl font-semibold leading-snug truncate'
            />
            <StatCard
              icon={
                loadStatus === 'locked'
                  ? Lock
                  : loadStatus === 'submitted'
                    ? CheckCircle
                    : ClipboardList
              }
              label='Registrar Submission'
              value={loadStatusLabel}
              hint={
                loadStatus === 'locked'
                  ? 'Locked by Registrar'
                  : loadStatus === 'submitted'
                    ? 'Ready for Registrar scheduling'
                    : 'Editable department draft'
              }
              className='p-4 sm:p-4'
              valueClassName='text-xl font-semibold leading-snug truncate'
            />
            <StatCard
              icon={Calendar}
              label='Active Term'
              value={activeTerm?.name ?? 'None'}
              hint={activeTerm?.is_active ? 'Currently active' : 'Latest term'}
              className='p-4 sm:p-4'
              valueClassName='text-xl font-semibold leading-snug truncate'
            />
          </div>

          <div className='grid grid-cols-1 gap-4 md:grid-cols-3'>
            <Card className='flex min-h-[14.5rem] flex-col'>
              <CardBody className='flex flex-1 flex-col justify-between gap-4 p-6'>
                <div className='space-y-2'>
                  <div className='flex items-center justify-between gap-2'>
                    <span className='grid h-9 w-9 place-items-center rounded-control bg-apple-green-50 text-apple-green-700'>
                      <ClipboardList size={17} aria-hidden='true' />
                    </span>
                    <Badge tone={pendingPrefsCount > 0 ? 'warning' : 'neutral'} size='sm'>
                      Step 1
                    </Badge>
                  </div>
                  <h2 className='text-h3 text-text-primary'>Review Preferences</h2>
                  <p className='text-body-sm text-text-secondary'>
                    Approve, publish, or return faculty schedule and subject
                    preferences for the active term.
                  </p>
                  <p className='pt-1 text-caption font-medium text-text-tertiary'>
                    {pendingPrefsCount > 0
                      ? `${pendingPrefsCount} pending review · ${publishedPrefsCount} published`
                      : `${publishedPrefsCount} published · all caught up`}
                  </p>
                </div>
                <LinkButton
                  to='/department-head/assignments?tab=submissions'
                  variant='secondary'
                  size='sm'
                  icon={<ArrowRight size={15} aria-hidden='true' />}
                  className='w-full justify-between'
                >
                  Open submissions ({pendingPrefsCount} pending)
                </LinkButton>
              </CardBody>
            </Card>

            <Card className='flex min-h-[14.5rem] flex-col'>
              <CardBody className='flex flex-1 flex-col justify-between gap-4 p-6'>
                <div className='space-y-2'>
                  <div className='flex items-center justify-between gap-2'>
                    <span className='grid h-9 w-9 place-items-center rounded-control bg-apple-green-50 text-apple-green-700'>
                      <BookOpen size={17} aria-hidden='true' />
                    </span>
                    <Badge tone='success' size='sm'>
                      Steps 2 &amp; 3
                    </Badge>
                  </div>
                  <h2 className='text-h3 text-text-primary'>
                    Manage Teaching Loads
                  </h2>
                  <p className='text-body-sm text-text-secondary'>
                    Add or auto-assign term section loads, configure delivery modes,
                    and submit finalized loads to the Registrar.
                  </p>
                  <p className='pt-1 text-caption font-medium text-text-tertiary'>
                    {assignedLoadsCount} section load{assignedLoadsCount === 1 ? '' : 's'} · Status:{' '}
                    {loadStatusLabel}
                  </p>
                </div>
                <LinkButton
                  to='/department-head/assignments?tab=loads'
                  variant='primary'
                  size='sm'
                  icon={<ArrowRight size={15} aria-hidden='true' />}
                  className='w-full justify-between'
                >
                  Open teaching loads ({assignedLoadsCount})
                </LinkButton>
              </CardBody>
            </Card>

            <Card className='flex min-h-[14.5rem] flex-col'>
              <CardBody className='flex flex-1 flex-col justify-between gap-4 p-6'>
                <div className='space-y-2'>
                  <div className='flex items-center justify-between gap-2'>
                    <span className='grid h-9 w-9 place-items-center rounded-control bg-apple-green-50 text-apple-green-700'>
                      <CalendarDays size={17} aria-hidden='true' />
                    </span>
                    <Badge tone='neutral' size='sm'>
                      Timetable
                    </Badge>
                  </div>
                  <h2 className='text-h3 text-text-primary'>
                    View Department Schedule
                  </h2>
                  <p className='text-body-sm text-text-secondary'>
                    Browse all generated classes for your department by section or
                    switch to your own teaching schedule.
                  </p>
                  <p className='pt-1 text-caption font-medium text-text-tertiary'>
                    {activeRunId
                      ? `Schedule run #${activeRunId} available`
                      : 'No schedule generated yet'}
                  </p>
                </div>
                <LinkButton
                  to='/department-head/schedules'
                  variant='secondary'
                  size='sm'
                  icon={<ArrowRight size={15} aria-hidden='true' />}
                  className='w-full justify-between'
                >
                  Open schedules
                </LinkButton>
              </CardBody>
            </Card>
          </div>
        </>
      )}

      <Modal
        open={exportOpen}
        onClose={() => {
          if (!exportFormat) setExportOpen(false);
        }}
        title='Export department schedule'
        description={
          dept
            ? `Exporting ${dept.name}. Choose a format to download.`
            : 'Choose a format to download your department schedule.'
        }
        size='sm'
        footer={
          <Button
            variant='secondary'
            onClick={() => setExportOpen(false)}
            disabled={exportFormat !== null}
          >
            Cancel
          </Button>
        }
      >
        <div className='grid gap-2'>
          <Button
            variant='secondary'
            onClick={() => handleExportDepartmentSchedule('pdf')}
            loading={exportFormat === 'pdf'}
            disabled={exportFormat !== null}
          >
            PDF
          </Button>
          <Button
            variant='secondary'
            onClick={() => handleExportDepartmentSchedule('xlsx')}
            loading={exportFormat === 'xlsx'}
            disabled={exportFormat !== null}
          >
            Excel (XLSX)
          </Button>
        </div>
      </Modal>
    </section>
  );
}
