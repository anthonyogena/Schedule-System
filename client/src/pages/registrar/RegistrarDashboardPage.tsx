import { useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  CheckCircle,
  Clock,
  Download,
  Users,
  Play,
  RefreshCw,
  Plus,
  Search,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  useTeachers,
  useAllAssignments,
  useAllSchedules,
} from '../../hooks/Registrar.hooks';
import { useExportSchedule } from '../../hooks/GenerateManagement.hooks';
import { useDepartmentLoadSubmissions, useTerms } from '../../hooks/Schedule.hooks';
import { usePublishedPreferences, useGenerateFromPublished } from '../../hooks/Professor.hooks';
import type {
  CourseAssignmentDetail,
  Schedule,
  TeacherListItem,
  GenerateFromPublishedResponse,
} from '../../types/Types';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardSkeleton,
  EmptyState,
  LinkButton,
  LoadingState,
  Modal,
  PageHeader,
  Select,
  StatCard,
  Table,
  TableContainer,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from '../../components/ui';

function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/);
  return (
    parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')
  ).toUpperCase();
}

export default function RegistrarDashboardPage() {
  const {
    data: teachers,
    isLoading: teachersLoading,
    error: teachersError,
    refetch: refetchTeachers,
  } = useTeachers({ enabled: true });

  const {
    data: assignments,
    isLoading: assignmentsLoading,
    error: assignmentsError,
    refetch: refetchAssignments,
  } = useAllAssignments({ enabled: true });

  const {
    data: schedules,
    isLoading: schedulesLoading,
    error: schedulesError,
    refetch: refetchSchedules,
  } = useAllSchedules({ enabled: true });

  const { data: publishedPreferences, refetch: refetchPublished } = usePublishedPreferences(undefined, { enabled: true });
  const generateFromPublishedMutation = useGenerateFromPublished();
  const { data: terms } = useTerms();
  const activeTerm = (terms ?? []).find((term) => term.is_active);
  const termLabel = activeTerm?.name ?? 'No active term';
  const { data: loadSubmissions } = useDepartmentLoadSubmissions(activeTerm?.id ?? null);
  const totalDeptSubmissions = (loadSubmissions ?? []).length;
  const submittedDeptCount = (loadSubmissions ?? []).filter(
    (row) => row.status === 'submitted' || row.status === 'locked'
  ).length;

  const exportScheduleMutation = useExportSchedule();
  const [exportPanelOpen, setExportPanelOpen] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [generatePanelOpen, setGeneratePanelOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [generateAlgorithm, setGenerateAlgorithm] = useState<
    'greedy' | 'min_conflicts' | 'backtracking'
  >('greedy');
  const [generateTimeLimit, setGenerateTimeLimit] = useState(30);
  const [generateForce, setGenerateForce] = useState(false);
  const [lastGenerateResult, setLastGenerateResult] = useState<GenerateFromPublishedResponse | null>(null);
  const [teacherSearch, setTeacherSearch] = useState('');
  const [teacherFilter, setTeacherFilter] = useState<'all' | 'pending' | 'scheduled'>('all');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [selectedTeacher, setSelectedTeacher] = useState<TeacherListItem | null>(null);

  const loading = teachersLoading || assignmentsLoading || schedulesLoading;
  const error = teachersError || assignmentsError || schedulesError;

  const teachersList: TeacherListItem[] = teachers ?? [];
  const allAssignments: CourseAssignmentDetail[] = assignments ?? [];
  const allSchedules: Schedule[] = schedules ?? [];
  const selectedTeacherAssignments = selectedTeacher
    ? allAssignments.filter(
        (assignment: CourseAssignmentDetail) =>
          assignment.prof === selectedTeacher.id
      )
    : [];
  const departmentOptions = Array.from(
    new Set(
      teachersList
        .map((teacher) => teacher.department_name)
        .filter((name): name is string => Boolean(name))
    )
  ).sort((a, b) => a.localeCompare(b));

  const scheduledAssignmentIds = new Set(
    allSchedules.map((schedule: Schedule) => schedule.assignment)
  );
  const unscheduledCount = allAssignments.filter(
    (assignment: CourseAssignmentDetail) =>
      !scheduledAssignmentIds.has(assignment.id)
  ).length;
  const runId = allSchedules.length > 0 ? allSchedules[0].run : null;
  const publishedCount = publishedPreferences?.length ?? 0;

  async function handleExport(format: string) {
    if (!runId) {
      setExportError('No schedule data is available to export yet.');
      return;
    }

    setExportError(null);
    setExportingFormat(format);

    try {
      const blob = await exportScheduleMutation.mutateAsync({ runId, format });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `timetable.${format === 'xlsx' ? 'xlsx' : format}`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
      setExportPanelOpen(false);
    } catch {
      setExportError('Failed to export the timetable. Please try again.');
    } finally {
      setExportingFormat(null);
    }
  }

  function retryAll() {
    refetchTeachers();
    refetchAssignments();
    refetchSchedules();
  }

  if (error) {
    return (
      <div className='space-y-6'>
        <PageHeader
          title='Registrar dashboard'
          description={termLabel}
        />
        <Alert
          tone='danger'
          title='Failed to load registrar data'
          action={
            <Button variant='secondary' size='sm' onClick={retryAll}>
              Retry
            </Button>
          }
        >
          {error.message ?? 'Unable to load data from the API.'}
        </Alert>
      </div>
    );
  }

  return (
    <div className='space-y-6'>
      <PageHeader
        eyebrow='Registrar Office'
        title='Registrar Dashboard'
        description={`${termLabel} · Teaching load coverage, faculty assignments, and schedule generation.`}
        actions={
          <div className='flex w-full flex-row flex-wrap items-center gap-2 max-sm:items-stretch lg:w-auto'>
            <LinkButton
              to='/registrar/master-data?tab=professors'
              variant='secondary'
              icon={<Plus size={17} aria-hidden='true' />}
              className='flex-1 min-w-0 whitespace-normal text-center text-xs leading-tight max-sm:h-auto max-sm:py-2 sm:text-body'
            >
              Manage Teachers
            </LinkButton>
            <LinkButton
              to='/registrar/schedules'
              variant='secondary'
              icon={<CalendarDays size={17} aria-hidden='true' />}
              className='flex-1 min-w-0 whitespace-normal text-center text-xs leading-tight max-sm:h-auto max-sm:py-2 sm:text-body'
            >
              View schedules
            </LinkButton>
            <Button
              variant='primary'
              icon={<Download size={17} aria-hidden='true' />}
              onClick={() => {
                setExportError(null);
                setExportPanelOpen(true);
              }}
              disabled={!runId}
              title={!runId ? 'No schedule data to export yet' : undefined}
              className='flex-1 min-w-0 whitespace-normal text-center text-xs leading-tight max-sm:h-auto max-sm:py-2 sm:text-body'
            >
              Export
            </Button>
            {publishedCount > 0 && (
              <Button
                variant='secondary'
                icon={<Play size={17} aria-hidden='true' />}
                onClick={() => {
                  setGenerateError(null);
                  setGeneratePanelOpen(true);
                }}
                className='flex-1 min-w-0 whitespace-normal text-center text-xs leading-tight max-sm:h-auto max-sm:py-2 sm:text-body'
              >
                Generate from Published
              </Button>
            )}
          </div>
        }
      />

      {loading ? (
        <>
          <div className='flex flex-wrap gap-3'>
            {Array.from({ length: 4 }).map((_, index) => (
              <CardSkeleton key={index} className='grow shrink basis-40 min-w-0' />
            ))}
          </div>
          <LoadingState label='Loading teachers and assignments…' />
        </>
      ) : (
        <>
          {totalDeptSubmissions > 0 && (
            <Alert
              tone={submittedDeptCount === totalDeptSubmissions ? 'success' : 'info'}
              title={`Department teaching loads: ${submittedDeptCount} of ${totalDeptSubmissions} submitted`}
              action={
                <LinkButton
                  to='/registrar/schedule-management'
                  variant='secondary'
                  size='sm'
                >
                  Schedule Management
                </LinkButton>
              }
            >
              {submittedDeptCount === totalDeptSubmissions
                ? `All departments have submitted teaching loads for ${termLabel}.`
                : `${totalDeptSubmissions - submittedDeptCount} department${
                    totalDeptSubmissions - submittedDeptCount === 1 ? '' : 's'
                  } still preparing draft loads for ${termLabel}.`}
            </Alert>
          )}

          <div className='grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4'>
            <StatCard
              icon={Users}
              label='Teachers'
              value={teachersList.length}
              hint='Active teaching staff'
            />
            <StatCard
              icon={BookOpen}
              label='Assignments'
              value={allAssignments.length}
              hint='Course sections this term'
            />
            <StatCard
              icon={Clock}
              label='Unscheduled'
              value={unscheduledCount}
              hint={unscheduledCount > 0 ? 'Needs timetable placement' : 'All assignments placed'}
            />
            <StatCard
              icon={Activity}
              label='Schedules created'
              value={allSchedules.length}
              hint='Classes placed in timetable'
            />
          </div>

          {allAssignments.length > 0 && (
            <Card className='border-border bg-surface p-4 sm:p-5'>
              <div className='flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'>
                <div className='space-y-1'>
                  <div className='flex items-center gap-2'>
                    <h2 className='text-sm font-semibold text-text-primary'>
                      Term Scheduling Readiness
                    </h2>
                    <Badge
                      tone={unscheduledCount === 0 ? 'success' : 'warning'}
                      size='sm'
                    >
                      {allAssignments.length - unscheduledCount} / {allAssignments.length} assigned
                    </Badge>
                  </div>
                  <p className='text-xs text-text-secondary'>
                    {unscheduledCount === 0
                      ? 'All course assignments have placed timetable meetings.'
                      : `${unscheduledCount} course assignment${unscheduledCount === 1 ? '' : 's'} still need timetable placement.`}
                  </p>
                </div>
                <div className='flex flex-wrap items-center gap-2'>
                  <LinkButton
                    to='/registrar/master-data'
                    variant='secondary'
                    size='sm'
                  >
                    Master Data
                  </LinkButton>
                  <LinkButton
                    to='/registrar/schedule-management'
                    variant='secondary'
                    size='sm'
                  >
                    Schedule Management
                  </LinkButton>
                </div>
              </div>
              <div className='mt-3 h-2 w-full overflow-hidden rounded-full bg-surface-secondary'>
                <div
                  className='h-full rounded-full bg-apple-green-600 transition-all'
                  style={{
                    width: `${Math.round(
                      ((allAssignments.length - unscheduledCount) / allAssignments.length) * 100
                    )}%`,
                  }}
                />
              </div>
            </Card>
          )}

          {publishedCount > 0 && lastGenerateResult && (
            <Card className='bg-apple-green-50 border-apple-green-200'>
              <div className='flex items-center justify-between'>
                <div className='flex items-center gap-3'>
                  <span className='grid h-10 w-10 place-items-center rounded-full bg-apple-green-100 text-apple-green-700'>
                    <CheckCircle size={20} />
                  </span>
                  <div>
                    <h3 className='text-body font-semibold text-apple-green-800'>
                      Last Generation: {new Date().toLocaleDateString()}
                    </h3>
                    <p className='text-caption text-apple-green-700'>
                      {lastGenerateResult.class_count} classes placed · {lastGenerateResult.feasible ? 'Feasible' : 'Infeasible'}
                      {lastGenerateResult.unplaced.length > 0 && ` · ${lastGenerateResult.unplaced.length} unplaced`}
                    </p>
                  </div>
                </div>
                <div className='flex gap-2'>
                  <Button variant='secondary' size='sm' icon={<RefreshCw size={14} />} onClick={() => { setGenerateError(null); setGeneratePanelOpen(true); }}>
                    Regenerate
                  </Button>
                  <Button variant='primary' size='sm' icon={<Download size={14} />} onClick={() => { if (lastGenerateResult.run_id) handleExport('xlsx'); }} disabled={!lastGenerateResult.run_id}>
                    Export
                  </Button>
                </div>
              </div>
            </Card>
          )}

          <section className='space-y-4'>
            <div className='flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between'>
              <div>
                <h2 className='text-h2 text-text-primary'>
                  Faculty &amp; Teaching Loads
                </h2>
                <p className='mt-0.5 text-body-sm text-text-secondary'>
                  Select a faculty member to inspect or adjust their timetable.
                </p>
              </div>
              <div className='flex flex-wrap items-center gap-2'>
                <div className='relative w-full sm:w-56'>
                  <Search
                    size={15}
                    aria-hidden='true'
                    className='pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-tertiary'
                  />
                  <input
                    type='search'
                    value={teacherSearch}
                    onChange={(e) => setTeacherSearch(e.target.value)}
                    placeholder='Search faculty…'
                    aria-label='Search faculty'
                    className='h-9 w-full rounded-lg border border-border bg-surface pl-8 pr-3 text-sm text-text-primary placeholder:text-text-tertiary focus:border-apple-green-600 focus:outline-none'
                  />
                </div>
                <div className='w-full sm:w-48'>
                  <Select
                    aria-label='Filter by department'
                    value={departmentFilter}
                    onValueChange={setDepartmentFilter}
                    className='h-9 rounded-lg border-border text-sm'
                  >
                    <option value=''>All departments</option>
                    {departmentOptions.map((dept) => (
                      <option key={dept} value={dept}>
                        {dept}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className='inline-flex rounded-lg border border-border bg-surface-secondary p-0.5 text-xs font-medium'>
                  {(['all', 'pending', 'scheduled'] as const).map((filterKey) => (
                    <button
                      key={filterKey}
                      type='button'
                      onClick={() => setTeacherFilter(filterKey)}
                      className={`rounded-md px-2.5 py-1 capitalize transition-colors ${
                        teacherFilter === filterKey
                          ? 'bg-surface text-text-primary shadow-sm'
                          : 'text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      {filterKey}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {(() => {
              const filteredTeachers = teachersList.filter((teacher: TeacherListItem) => {
                const matchesSearch =
                  !teacherSearch.trim() ||
                  teacher.full_name.toLowerCase().includes(teacherSearch.toLowerCase()) ||
                  (teacher.department_name ?? '').toLowerCase().includes(teacherSearch.toLowerCase());
                if (!matchesSearch) return false;
                if (departmentFilter && teacher.department_name !== departmentFilter) {
                  return false;
                }
                if (teacherFilter === 'all') return true;
                const tAssignments = allAssignments.filter((a: CourseAssignmentDetail) => a.prof === teacher.id);
                const tUnscheduled = tAssignments.filter(
                  (a: CourseAssignmentDetail) => !allSchedules.some((s: Schedule) => s.assignment === a.id)
                ).length;
                return teacherFilter === 'pending' ? tUnscheduled > 0 : tUnscheduled === 0;
              });

              if (filteredTeachers.length === 0) {
                return (
                  <EmptyState
                    icon={Users}
                    title={teachersList.length === 0 ? 'No teachers yet' : 'No matching faculty'}
                    description={
                      teachersList.length === 0
                        ? 'Teachers will appear here once they are added to the system.'
                        : 'Try clearing your search or filters.'
                    }
                  />
                );
              }

              return (
                <TableContainer className='max-h-[26rem] overflow-y-auto'>
                  <Table>
                    <THead>
                      <TR className='hover:bg-transparent'>
                        <TH className='sticky top-0 z-10 bg-surface-tertiary'>Professor</TH>
                        <TH className='sticky top-0 z-10 bg-surface-tertiary'>Department</TH>
                        <TH className='sticky top-0 z-10 bg-surface-tertiary'>Loads</TH>
                        <TH className='sticky top-0 z-10 bg-surface-tertiary'>Status</TH>
                        <TH className='sticky top-0 z-10 bg-surface-tertiary text-right'>
                          Actions
                        </TH>
                      </TR>
                    </THead>
                    <TBody>
                      {filteredTeachers.map((teacher: TeacherListItem) => {
                        const teacherAssignments = allAssignments.filter(
                          (assignment: CourseAssignmentDetail) =>
                            assignment.prof === teacher.id
                        );
                        const teacherUnscheduled = teacherAssignments.filter(
                          (assignment: CourseAssignmentDetail) =>
                            !allSchedules.some(
                              (schedule: Schedule) =>
                                schedule.assignment === assignment.id
                            )
                        ).length;

                        return (
                          <TR key={teacher.id}>
                            <TD>
                              <div className='flex min-w-0 items-center gap-3'>
                                <span className='grid h-8 w-8 shrink-0 place-items-center rounded-full bg-apple-green-50 text-caption font-semibold text-apple-green-700'>
                                  {initialsOf(teacher.full_name)}
                                </span>
                                <Link
                                  to={`/registrar/teachers/${teacher.id}`}
                                  className='truncate font-medium text-text-primary hover:text-apple-green-700 hover:underline'
                                >
                                  {teacher.full_name}
                                </Link>
                              </div>
                            </TD>
                            <TD className='text-body-sm text-text-secondary'>
                              {teacher.department_name || '—'}
                            </TD>
                            <TD className='whitespace-nowrap text-body-sm tabular-nums text-text-secondary'>
                              {teacherAssignments.length}{' '}
                              {teacherAssignments.length === 1
                                ? 'assignment'
                                : 'assignments'}
                            </TD>
                            <TD className='whitespace-nowrap'>
                              {teacherUnscheduled > 0 ? (
                                <Badge tone='warning'>
                                  {teacherUnscheduled} pending
                                </Badge>
                              ) : (
                                <Badge tone='success'>All scheduled</Badge>
                              )}
                            </TD>
                            <TD className='text-right'>
                              <div className='flex items-center justify-end gap-1.5'>
                                <button
                                  type='button'
                                  disabled={teacherAssignments.length === 0}
                                  onClick={() => setSelectedTeacher(teacher)}
                                  title='View teaching loads'
                                  className='inline-flex h-8 items-center whitespace-nowrap rounded-md border border-border bg-surface-secondary px-2.5 text-xs font-medium text-text-secondary transition-colors hover:bg-apple-green-50 hover:text-apple-green-700 disabled:cursor-not-allowed disabled:opacity-45'
                                >
                                  View Loads
                                </button>
                                <Link
                                  to={`/registrar/teachers/${teacher.id}`}
                                  className='inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-surface-secondary text-text-secondary transition-colors hover:bg-apple-green-50 hover:text-apple-green-700'
                                  title='View teacher assignments'
                                  aria-label={`View teacher assignments for ${teacher.full_name}`}
                                >
                                  <ArrowUpRight size={15} aria-hidden='true' />
                                </Link>
                              </div>
                            </TD>
                          </TR>
                        );
                      })}
                    </TBody>
                  </Table>
                </TableContainer>
              );
            })()}
          </section>
        </>
      )}

      <Modal
        open={exportPanelOpen}
        onClose={() => {
          if (!exportingFormat) setExportPanelOpen(false);
        }}
        title='Export timetable'
        description='Choose a format to download the current timetable.'
        size='sm'
      >
        <div className='space-y-4'>
          {exportError && <Alert tone='danger'>{exportError}</Alert>}

          <div className='grid gap-2'>
            {[
              { format: 'csv', label: 'CSV spreadsheet' },
              { format: 'xlsx', label: 'Excel workbook (XLSX)' },
              { format: 'pdf', label: 'PDF document' },
            ].map((option) => (
              <Button
                key={option.format}
                variant='secondary'
                className='w-full justify-between'
                loading={exportingFormat === option.format}
                disabled={exportingFormat !== null && exportingFormat !== option.format}
                onClick={() => handleExport(option.format)}
              >
                {option.label}
                <Download size={16} aria-hidden='true' />
              </Button>
            ))}
          </div>

          <p className='text-caption text-text-tertiary'>
            Exports use the most recently generated schedule.
          </p>
        </div>
      </Modal>

      <Modal
        open={generatePanelOpen}
        onClose={() => {
          if (!generating) setGeneratePanelOpen(false);
        }}
        title='Generate Schedule from Published Preferences'
        description='Choose algorithm and options to generate a timetable from professor preferences.'
        size='md'
      >
        <div className='space-y-4'>
          {generateError && <Alert tone='danger'>{generateError}</Alert>}

          <div className='space-y-4'>
            <div>
              <label className='block text-body-sm font-medium mb-1'>Algorithm</label>
              <select
                value={generateAlgorithm}
                onChange={(e) =>
                  setGenerateAlgorithm(
                    e.target.value as
                      | 'greedy'
                      | 'min_conflicts'
                      | 'backtracking'
                  )
                }
                className='w-full p-3 border border-border-control rounded-control text-text-primary bg-surface focus:outline-none focus:ring-2 focus:ring-apple-green-400'
                disabled={generating}
              >
                <option value='greedy'>Greedy (fast, good for most cases)</option>
                <option value='min_conflicts'>Min Conflicts (iterative improvement)</option>
                <option value='backtracking'>Backtracking (exhaustive, slower)</option>
              </select>
            </div>

            <div>
              <label className='block text-body-sm font-medium mb-1'>Time Limit (seconds)</label>
              <input
                type='number'
                value={generateTimeLimit}
                min={5}
                max={300}
                onChange={(e) =>
                  setGenerateTimeLimit(Number(e.target.value) || 30)
                }
                className='w-full p-3 border border-border-control rounded-control text-text-primary bg-surface focus:outline-none focus:ring-2 focus:ring-apple-green-400'
                disabled={generating}
              />
            </div>

            <label className='flex items-center gap-2 cursor-pointer'>
              <input
                type='checkbox'
                checked={generateForce}
                onChange={(e) => setGenerateForce(e.target.checked)}
                className='text-apple-green-600'
                disabled={generating}
              />
              <span className='text-body-sm text-text-secondary'>
                Force generation even if feasibility check fails
              </span>
            </label>
          </div>

          <div className='flex justify-end gap-3 pt-4'>
            <Button variant='secondary' onClick={() => setGeneratePanelOpen(false)} disabled={generating}>
              Cancel
            </Button>
            <Button
              variant='primary'
              icon={<Play size={16} />}
              onClick={async () => {
                setGenerating(true);
                setGenerateError(null);
                try {
                  const result = await generateFromPublishedMutation.mutateAsync({
                    algorithm: generateAlgorithm,
                    time_limit_s: generateTimeLimit,
                    force: generateForce,
                  });
                  setLastGenerateResult(result);
                  setGeneratePanelOpen(false);
                  refetchPublished();
                  refetchSchedules();
                } catch (err) {
                  setGenerateError(err instanceof Error ? err.message : 'Generation failed');
                } finally {
                  setGenerating(false);
                }
              }}
              disabled={generating}
              loading={generating}
            >
              Generate Schedule
            </Button>
          </div>
        </div>
      </Modal>
      <Modal
        open={selectedTeacher !== null}
        onClose={() => setSelectedTeacher(null)}
        title={
          selectedTeacher
            ? `${selectedTeacher.full_name} — Teaching Loads`
            : 'Teaching Loads'
        }
        description={
          selectedTeacher
            ? `${selectedTeacher.department_name || 'No department'} · ${
                selectedTeacherAssignments.length
              } ${
                selectedTeacherAssignments.length === 1
                  ? 'assignment'
                  : 'assignments'
              }`
            : undefined
        }
        size='xl'
        footer={
          <>
            <Button
              type='button'
              variant='secondary'
              size='sm'
              onClick={() => setSelectedTeacher(null)}
            >
              Close
            </Button>
            {selectedTeacher && (
              <LinkButton
                to={`/registrar/teachers/${selectedTeacher.id}`}
                size='sm'
                icon={<ArrowUpRight size={15} aria-hidden='true' />}
              >
                Open in Teachers
              </LinkButton>
            )}
          </>
        }
      >
        {selectedTeacherAssignments.length === 0 ? (
          <p className='text-body-sm text-text-tertiary'>
            No assignments this term.
          </p>
        ) : (
          <TableContainer>
            <Table className='min-w-[680px]'>
              <THead>
                <TR className='hover:bg-transparent'>
                  <TH className='min-w-[15rem]'>Subject</TH>
                  <TH>Section</TH>
                  <TH>Mode</TH>
                  <TH>Schedule &amp; Room</TH>
                  <TH>Status</TH>
                </TR>
              </THead>
              <TBody>
                {selectedTeacherAssignments.map(
                  (assignment: CourseAssignmentDetail) => {
                    const assignmentSchedules = allSchedules.filter(
                      (item: Schedule) => item.assignment === assignment.id
                    );
                    const deliveryMode =
                      Array.from(
                        new Set(
                          (assignment.meetings ?? [])
                            .map((meeting) => meeting.mode_display)
                            .filter(Boolean)
                        )
                      ).join(' / ') || 'Class';

                    return (
                      <TR key={assignment.id}>
                        <TD className='min-w-[15rem] font-medium text-text-primary'>
                          {assignment.subject_label}
                        </TD>
                        <TD className='whitespace-nowrap text-body-sm text-text-secondary'>
                          {assignment.section_name}
                        </TD>
                        <TD className='whitespace-nowrap text-body-sm text-text-secondary'>
                          {deliveryMode}
                        </TD>
                        <TD className='text-body-sm text-text-secondary'>
                          {assignmentSchedules.length > 0 ? (
                            <div className='space-y-0.5'>
                              {assignmentSchedules.map((schedule) => (
                                <div key={schedule.id} className='whitespace-nowrap'>
                                  {schedule.day_display}, {schedule.start_time}
                                  {schedule.room_name
                                    ? ` · ${schedule.room_name}`
                                    : ''}
                                </div>
                              ))}
                            </div>
                          ) : (
                            <span className='text-text-tertiary'>Unscheduled</span>
                          )}
                        </TD>
                        <TD className='whitespace-nowrap'>
                          <Badge
                            tone={
                              assignmentSchedules.length > 0
                                ? 'success'
                                : 'warning'
                            }
                          >
                            {assignmentSchedules.length > 0
                              ? 'Scheduled'
                              : 'Pending'}
                          </Badge>
                        </TD>
                      </TR>
                    );
                  }
                )}
              </TBody>
            </Table>
          </TableContainer>
        )}
      </Modal>
    </div>
  );
}
