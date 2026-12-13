import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  BookOpen,
  Check,
  CheckCircle,
  ClipboardList,
  Clock,
  Download,
  Eye,
  Layers,
  Search,
  Send,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import {
  useDepartmentHeadSubmissions,
  usePublishPreference,
  useBatchPublishPreferences,
} from '../../hooks/Professor.hooks';
import {
  useDepartments,
  useExportSchedule,
  useGenerateSchedule,
  useProfessorSubjects,
  useScheduleRuns,
  useTerms,
  useUpdateProfessorSubject,
} from '../../hooks/Schedule.hooks';
import type {
  ProfessorPreferenceListItem,
  ProfessorSubject,
} from '../../types/Types';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  EmptyState,
  IconButton,
  Input,
  Modal,
  PageHeader,
  SegmentedControl,
  Select,
  SelectField,
  Separator,
  StatCard,
  Table,
  TableContainer,
  TBody,
  TD,
  TextareaField,
  TH,
  THead,
  TR,
  type SegmentedOption,
} from '../../components/ui';
import { ConfirmDialog } from '../../components/shared/ConfirmDialog';
import { useToast } from '../../hooks/useToast';
import { useMe } from '../../hooks/useAuth';
import DepartmentCreateAssignment from './components/DepartmentCreateAssignment';

type View = 'submissions' | 'modality' | 'assignments' | 'published';
type StatusFilter = 'all' | 'submitted' | 'published' | 'rejected';

const STATUS_TONE = {
  draft: 'neutral',
  submitted: 'warning',
  published: 'success',
  rejected: 'danger',
} as const;

const MODE_LABEL: Record<string, string> = {
  sync: 'Lecture',
  lab: 'Lab',
  async: 'Async',
};

const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function StatusBadge({ status }: { status: string }) {
  const known = status in STATUS_TONE;
  const tone = known
    ? STATUS_TONE[status as keyof typeof STATUS_TONE]
    : 'neutral';
  return (
    <Badge tone={tone} size='sm'>
      {status.charAt(0).toUpperCase() + status.slice(1)}
    </Badge>
  );
}

function ModalityPanel({
  departmentsLoading,
  departmentsError,
  deptList,
  selectedDeptId,
  onSelectDept,
  effectiveDeptId,
}: {
  departmentsLoading: boolean;
  departmentsError: boolean;
  deptList: Array<{ id: number; name: string }>;
  selectedDeptId: number | null;
  onSelectDept: (id: number | null) => void;
  effectiveDeptId: number | null;
}) {
  const toast = useToast();
  const professorSubjectsQuery = useProfessorSubjects(
    effectiveDeptId ?? undefined
  );
  const updateModalityMutation = useUpdateProfessorSubject(
    effectiveDeptId ?? 0
  );
  const [optimisticModalities, setOptimisticModalities] = useState<
    Record<number, 'synchronous' | 'asynchronous'>
  >({});
  const [pendingIds, setPendingIds] = useState<Record<number, boolean>>({});

  const assignments = professorSubjectsQuery.data ?? [];

  const getEffectiveModality = (
    assignment: ProfessorSubject
  ): 'synchronous' | 'asynchronous' =>
    optimisticModalities[assignment.id] ??
    assignment.modality ??
    'synchronous';

  const syncCount = assignments.filter(
    (a) => getEffectiveModality(a) === 'synchronous'
  ).length;
  const asyncCount = assignments.length - syncCount;

  const handleModalityChange = (
    assignment: ProfessorSubject,
    nextModality: 'synchronous' | 'asynchronous'
  ) => {
    const previous = getEffectiveModality(assignment);
    if (previous === nextModality) return;

    setOptimisticModalities((prev) => ({
      ...prev,
      [assignment.id]: nextModality,
    }));
    setPendingIds((prev) => ({ ...prev, [assignment.id]: true }));

    updateModalityMutation.mutate(
      {
        assignmentId: assignment.id,
        payload: { modality: nextModality },
      },
      {
        onSuccess: (updated) => {
          setOptimisticModalities((prev) => {
            const copy = { ...prev };
            delete copy[assignment.id];
            return copy;
          });
          setPendingIds((prev) => {
            const copy = { ...prev };
            delete copy[assignment.id];
            return copy;
          });
          const resolved = updated.modality ?? nextModality;
          toast.addToast({
            type: 'success',
            title: 'Delivery modality updated',
            description:
              resolved === 'asynchronous'
                ? `${assignment.subject_code} (${assignment.professor_name}) set to Asynchronous — no physical room will be allocated.`
                : `${assignment.subject_code} (${assignment.professor_name}) set to Synchronous — requires on-campus room allocation.`,
          });
        },
        onError: () => {
          setOptimisticModalities((prev) => ({
            ...prev,
            [assignment.id]: previous,
          }));
          setPendingIds((prev) => {
            const copy = { ...prev };
            delete copy[assignment.id];
            return copy;
          });
          toast.addToast({
            type: 'error',
            title: 'Could not update modality',
            description: 'Reverted to the previous setting.',
          });
        },
      }
    );
  };

  if (departmentsLoading) {
    return (
      <Card>
        <CardBody className='flex flex-col items-center gap-3 py-14'>
          <div className='h-8 w-8 animate-spin rounded-full border-2 border-border border-t-apple-green-600' />
          <p className='text-body-sm text-text-secondary'>
            Loading department assignments…
          </p>
        </CardBody>
      </Card>
    );
  }

  if (departmentsError) {
    return (
      <Alert tone='danger' title='Unable to load departments'>
        Please try again later.
      </Alert>
    );
  }

  if (deptList.length === 0) {
    return (
      <EmptyState
        icon={Layers}
        title='No department assigned'
        description='You are not assigned as head of any department.'
      />
    );
  }

  return (
    <div className='space-y-4'>
      <Alert tone='info' title='Room allocation impact'>
        <strong>Synchronous (On-Campus)</strong> courses require a physical
        classroom or laboratory during schedule generation.{' '}
        <strong>Asynchronous (Online / No Room)</strong> courses run online and
        do not reserve campus rooms.
      </Alert>

      <div className='grid grid-cols-1 gap-3 sm:grid-cols-3'>
        <StatCard
          icon={Layers}
          label='Total assignments'
          value={assignments.length}
          hint='Professor–subject pairs'
        />
        <StatCard
          icon={CheckCircle}
          label='Synchronous (On-Campus)'
          value={syncCount}
          hint='Requires physical room'
        />
        <StatCard
          icon={Clock}
          label='Asynchronous (Online)'
          value={asyncCount}
          hint='No room allocated'
        />
      </div>

      <Card className='overflow-hidden'>
        <CardHeader className='items-center'>
          <div>
            <CardTitle>Course delivery modality</CardTitle>
            <p className='mt-1 text-body-sm text-text-secondary'>
              Set whether each faculty subject assignment meets on campus or
              asynchronously online.
            </p>
          </div>
          {deptList.length > 1 && (
            <div className='w-full sm:w-64'>
              <SelectField
                id='modality-department'
                label='Department'
                className='appearance-none'
                value={String(selectedDeptId ?? effectiveDeptId ?? '')}
                onChange={(e) => onSelectDept(Number(e.target.value) || null)}
              >
                {deptList.map((dept) => (
                  <option key={dept.id} value={String(dept.id)}>
                    {dept.name}
                  </option>
                ))}
              </SelectField>
            </div>
          )}
        </CardHeader>

        {professorSubjectsQuery.isLoading ? (
          <CardBody className='flex flex-col items-center gap-3 py-14'>
            <div className='h-8 w-8 animate-spin rounded-full border-2 border-border border-t-apple-green-600' />
            <p className='text-body-sm text-text-secondary'>
              Loading professor subject assignments…
            </p>
          </CardBody>
        ) : assignments.length === 0 ? (
          <EmptyState
            className='py-14'
            icon={BookOpen}
            title='No faculty subject assignments yet'
            description='Add professor–subject qualifications in the Faculty Assignments tab to configure delivery modality.'
          />
        ) : (
          <>
            <div className='hidden md:block'>
              <TableContainer className='rounded-none border-0'>
                <Table aria-label='Sync and async delivery modality'>
                  <THead>
                    <TR>
                      <TH>Professor</TH>
                      <TH>Subject</TH>
                      <TH>Room impact</TH>
                      <TH className='w-72'>Delivery modality</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {assignments.map((assignment) => {
                      const modality = getEffectiveModality(assignment);
                      const isAsync = modality === 'asynchronous';
                      const isPending = Boolean(pendingIds[assignment.id]);

                      return (
                        <TR key={assignment.id}>
                          <TD className='font-medium'>
                            {assignment.professor_name}
                          </TD>
                          <TD>
                            <div className='font-medium text-text-primary'>
                              {assignment.subject_code}
                            </div>
                            <div className='text-caption text-text-tertiary'>
                              {assignment.subject_title}
                            </div>
                          </TD>
                          <TD>
                            <Badge tone={isAsync ? 'neutral' : 'success'} size='sm'>
                              {isAsync
                                ? 'No room (Online)'
                                : 'Room required'}
                            </Badge>
                          </TD>
                          <TD>
                            <Select
                              aria-label={`Modality for ${assignment.professor_name} ${assignment.subject_code}`}
                              value={modality}
                              disabled={isPending}
                              onValueChange={(value) =>
                                handleModalityChange(
                                  assignment,
                                  value as 'synchronous' | 'asynchronous'
                                )
                              }
                            >
                              <option value='synchronous'>
                                Synchronous (On-Campus)
                              </option>
                              <option value='asynchronous'>
                                Asynchronous (Online / No Room)
                              </option>
                            </Select>
                          </TD>
                        </TR>
                      );
                    })}
                  </TBody>
                </Table>
              </TableContainer>
            </div>

            <div className='space-y-3 p-3 md:hidden'>
              {assignments.map((assignment) => {
                const modality = getEffectiveModality(assignment);
                const isAsync = modality === 'asynchronous';
                const isPending = Boolean(pendingIds[assignment.id]);

                return (
                  <div
                    key={assignment.id}
                    className='space-y-2.5 rounded-control border border-border bg-surface p-3'
                  >
                    <div className='flex items-start justify-between gap-2'>
                      <div className='min-w-0'>
                        <p className='truncate text-body-sm font-medium text-text-primary'>
                          {assignment.professor_name}
                        </p>
                        <p className='truncate text-caption text-text-secondary'>
                          {assignment.subject_code} · {assignment.subject_title}
                        </p>
                      </div>
                      <Badge tone={isAsync ? 'neutral' : 'success'} size='sm'>
                        {isAsync ? 'No room (Online)' : 'Room required'}
                      </Badge>
                    </div>
                    <Select
                      aria-label={`Modality for ${assignment.professor_name} ${assignment.subject_code}`}
                      value={modality}
                      disabled={isPending}
                      onValueChange={(value) =>
                        handleModalityChange(
                          assignment,
                          value as 'synchronous' | 'asynchronous'
                        )
                      }
                    >
                      <option value='synchronous'>
                        Synchronous (On-Campus)
                      </option>
                      <option value='asynchronous'>
                        Asynchronous (Online / No Room)
                      </option>
                    </Select>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

function PublishedSummaryPanel({
  isLoading,
  publishedItems,
}: {
  isLoading: boolean;
  publishedItems: Array<{ id: number; preference: ProfessorPreferenceListItem }>;
}) {
  if (isLoading) {
    return (
      <Card>
        <CardBody className='flex flex-col items-center gap-3 py-14'>
          <div className='h-8 w-8 animate-spin rounded-full border-2 border-border border-t-apple-green-600' />
          <p className='text-body-sm text-text-secondary'>
            Loading published preferences…
          </p>
        </CardBody>
      </Card>
    );
  }

  return (
    <div className='space-y-4'>
      <Alert
        tone={publishedItems.length > 0 ? 'success' : 'info'}
        title={
          publishedItems.length > 0
            ? `${publishedItems.length} published preference${publishedItems.length !== 1 ? 's' : ''} ready for schedule generation`
            : 'No published preferences yet'
        }
      >
        {publishedItems.length > 0
          ? 'These department-approved preferences are visible to the Registrar and included when generating the term schedule.'
          : 'Publish submitted preferences in the Submissions tab to make them available for the Registrar’s schedule generator.'}
      </Alert>

      <Card className='overflow-hidden'>
        <CardHeader>
          <div>
            <CardTitle>Published department preferences</CardTitle>
            <p className='mt-1 text-body-sm text-text-secondary'>
              Read-only summary of approved preferences for the active term.
            </p>
          </div>
        </CardHeader>

        {publishedItems.length === 0 ? (
          <EmptyState
            className='py-14'
            icon={Send}
            title='Nothing published yet'
            description='Published professor preferences will appear here once reviewed and approved.'
          />
        ) : (
          <>
            <div className='hidden md:block'>
              <TableContainer className='rounded-none border-0'>
                <Table aria-label='Published department preferences'>
                  <THead>
                    <TR>
                      <TH>Professor</TH>
                      <TH>Subject / Section</TH>
                      <TH>Meetings</TH>
                      <TH>Total hours</TH>
                      <TH>Published</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {publishedItems.map((item) => {
                      const pref = item.preference;
                      return (
                        <TR key={pref.id}>
                          <TD className='font-medium'>{pref.professor_name}</TD>
                          <TD>
                            <div className='font-medium text-text-primary'>
                              {pref.subject_code} · {pref.subject_title}
                            </div>
                            <div className='text-caption text-text-tertiary'>
                              {pref.section_name || 'Subject preference (no section)'}
                            </div>
                          </TD>
                          <TD>
                            {pref.meetings.length === 0 ? (
                              <span className='text-caption text-text-tertiary'>
                                Subject preference only
                              </span>
                            ) : (
                              <div className='flex flex-wrap gap-1'>
                                {pref.meetings.map((meeting, index) => (
                                  <Badge key={index} tone='neutral' size='sm'>
                                    {MODE_LABEL[meeting.mode] ?? meeting.mode} ·{' '}
                                    {meeting.duration_slots}h
                                  </Badge>
                                ))}
                              </div>
                            )}
                          </TD>
                          <TD className='font-medium'>{pref.total_duration}h</TD>
                          <TD className='text-caption text-text-secondary'>
                            {pref.published_at
                              ? new Date(pref.published_at).toLocaleDateString()
                              : '—'}
                          </TD>
                        </TR>
                      );
                    })}
                  </TBody>
                </Table>
              </TableContainer>
            </div>

            <div className='space-y-3 p-3 md:hidden'>
              {publishedItems.map((item) => {
                const pref = item.preference;
                return (
                  <div
                    key={pref.id}
                    className='space-y-2 rounded-control border border-border bg-surface p-3'
                  >
                    <div className='flex items-start justify-between gap-2'>
                      <div className='min-w-0'>
                        <p className='truncate text-body-sm font-medium text-text-primary'>
                          {pref.professor_name}
                        </p>
                        <p className='truncate text-caption text-text-secondary'>
                          {pref.subject_code} · {pref.subject_title}
                        </p>
                        <p className='truncate text-caption text-text-tertiary'>
                          {pref.section_name || 'Subject preference (no section)'}
                        </p>
                      </div>
                      <Badge tone='success' size='sm'>
                        {pref.total_duration}h
                      </Badge>
                    </div>
                    {pref.meetings.length > 0 && (
                      <div className='flex flex-wrap gap-1'>
                        {pref.meetings.map((meeting, index) => (
                          <Badge key={index} tone='neutral' size='sm'>
                            {MODE_LABEL[meeting.mode] ?? meeting.mode} ·{' '}
                            {meeting.duration_slots}h
                          </Badge>
                        ))}
                      </div>
                    )}
                    <p className='text-caption text-text-tertiary'>
                      Published:{' '}
                      {pref.published_at
                        ? new Date(pref.published_at).toLocaleDateString()
                        : '—'}
                    </p>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

export default function DepartmentHeadDashboard() {
  const toast = useToast();
  const { data: submissions, isLoading, refetch } = useDepartmentHeadSubmissions({
    enabled: true,
  });
  const departments = useDepartments({ headed: 'me' });
  const publishMutation = usePublishPreference();
  const batchMutation = useBatchPublishPreferences();

  const [selectedDeptId, setSelectedDeptId] = useState<number | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [reviewModalOpen, setReviewModalOpen] = useState(false);
  const [reviewPreference, setReviewPreference] =
    useState<ProfessorPreferenceListItem | null>(null);
  const [reviewAction, setReviewAction] = useState<'publish' | 'reject'>('publish');
  const [reviewNotes, setReviewNotes] = useState('');
  const [rejectConfirm, setRejectConfirm] = useState<{
    ids: number[];
    label: string;
    selfReview?: boolean;
  } | null>(null);
  const [selfReviewConfirm, setSelfReviewConfirm] = useState<{
    label: string;
    onConfirm: () => void;
  } | null>(null);
  const { data: me } = useMe({ enabled: true });
  const isOwnPreference = (pref: ProfessorPreferenceListItem) =>
    Boolean(me?.professor && pref.professor === me.professor.id);

  const location = useLocation();
  const navigate = useNavigate();
  // The routed tab is derived from the URL; the other tabs are pure local
  // state. Selecting the routed tab again clears the local override.
  const routedTab: View = location.pathname.endsWith('/assignments')
    ? 'assignments'
    : 'submissions';
  const [localTab, setLocalTab] = useState<View | null>(null);
  const activeTab = localTab ?? routedTab;

  const handleTabChange = (next: View) => {
    // Only non-routed tabs are remembered locally; 'assignments' is owned by
    // the URL so back/forward navigation always wins over local state.
    setLocalTab(next === 'assignments' || next === routedTab ? null : next);
    if (next === 'assignments') {
      navigate('/department-head/assignments');
    } else if (location.pathname.endsWith('/assignments')) {
      navigate('/department-head');
    }
  };

  const deptList = departments.data ?? [];
  const effectiveDeptId = selectedDeptId ?? deptList[0]?.id ?? null;
  const effectiveDept =
    deptList.find((dept) => dept.id === effectiveDeptId) ?? null;
  const profSubjectsQuery = useProfessorSubjects(effectiveDeptId ?? undefined);
  const { data: terms } = useTerms();
  const { data: scheduleRuns } = useScheduleRuns();
  const exportScheduleMutation = useExportSchedule();
  const generateScheduleMutation = useGenerateSchedule();
  const [exportFormat, setExportFormat] = useState<'pdf' | 'xlsx' | null>(null);

  const activeTermId = useMemo(
    () => (terms ?? []).find((t) => t.is_active)?.id ?? (terms ?? [])[0]?.id ?? null,
    [terms]
  );

  const activeRunId = useMemo(() => {
    const runs = scheduleRuns ?? [];
    if (runs.length === 0) return null;
    if (activeTermId) {
      const termRuns = runs.filter((r) => r.term === activeTermId);
      if (termRuns.length > 0) {
        return termRuns[0].id;
      }
    }
    return runs[0].id;
  }, [scheduleRuns, activeTermId]);

  const handleGenerateDepartmentSchedule = async () => {
    if (!effectiveDeptId || !activeTermId) {
      toast.addToast({
        type: 'warning',
        title: 'Select an active term and department first',
      });
      return;
    }
    try {
      const res = await generateScheduleMutation.mutateAsync({
        algorithm: 'min_conflicts',
        term_id: activeTermId,
        department_id: effectiveDeptId,
        auto_assign: false,
      });
      toast.addToast({
        type: res.feasible ? 'success' : 'warning',
        title: `${effectiveDept?.name ?? 'Department'} schedule generated`,
        description: `Placed ${res.class_count} class(es) · ${res.unplaced.length} unplaced${
          res.preserved_other_classes
            ? ` · preserved ${res.preserved_other_classes} classes from other departments`
            : ''
        }.`,
      });
    } catch (error) {
      toast.addToast({
        type: 'error',
        title: 'Failed to generate department schedule',
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  const handleExportDepartmentSchedule = async (format: 'pdf' | 'xlsx') => {
    if (!activeRunId) {
      toast.addToast({
        type: 'warning',
        title: 'No generated schedule available to export',
      });
      return;
    }
    setExportFormat(format);
    try {
      const blob = await exportScheduleMutation.mutateAsync({
        runId: activeRunId,
        format,
        departmentId: effectiveDeptId,
      });
      const deptSlug = effectiveDept
        ? effectiveDept.name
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
    } catch {
      toast.addToast({
        type: 'error',
        title: 'Failed to export department schedule',
      });
    } finally {
      setExportFormat(null);
    }
  };

  const allItems = useMemo(
    () => (submissions ?? []).flatMap((submission) => submission.items),
    [submissions]
  );

  const submittedCount = allItems.filter(
    (item) => item.preference.status === 'submitted'
  ).length;
  const publishedItems = useMemo(
    () => allItems.filter((item) => item.preference.status === 'published'),
    [allItems]
  );
  const publishedCount = publishedItems.length;
  const rejectedCount = allItems.filter(
    (item) => item.preference.status === 'rejected'
  ).length;

  const normalizedQuery = query.trim().toLowerCase();
  const items = allItems.filter((item) => {
    const pref = item.preference;
    const matchesStatus =
      statusFilter === 'all' || pref.status === statusFilter;
    const matchesQuery =
      !normalizedQuery ||
      pref.professor_name.toLowerCase().includes(normalizedQuery) ||
      pref.subject_code.toLowerCase().includes(normalizedQuery) ||
      pref.subject_title.toLowerCase().includes(normalizedQuery) ||
      (pref.section_name ?? '').toLowerCase().includes(normalizedQuery);
    return matchesStatus && matchesQuery;
  });

  const selectableItems = items.filter(
    (item) => item.preference.status === 'submitted'
  );
  const allSelectableSelected =
    selectableItems.length > 0 &&
    selectableItems.every((item) => selectedIds.includes(item.preference.id));
  const someSelectableSelected = selectableItems.some((item) =>
    selectedIds.includes(item.preference.id)
  );
  const headerCheckboxRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (headerCheckboxRef.current) {
      headerCheckboxRef.current.indeterminate =
        someSelectableSelected && !allSelectableSelected;
    }
  }, [someSelectableSelected, allSelectableSelected]);

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedIds(selectableItems.map((item) => item.preference.id));
      return;
    }
    const selectableIds = new Set(
      selectableItems.map((item) => item.preference.id)
    );
    setSelectedIds((prev) => prev.filter((id) => !selectableIds.has(id)));
  };

  const handleSelect = (id: number, checked: boolean) => {
    setSelectedIds((prev) =>
      checked ? [...prev, id] : prev.filter((itemId) => itemId !== id)
    );
  };

  const handlePublishSelected = () => {
    if (selectedIds.length === 0) return;
    const selectedPrefs = items
      .map((item) => item.preference)
      .filter((pref) => selectedIds.includes(pref.id));
    const publishSelectedNow = () =>
      batchMutation.mutate(
        { preferenceIds: selectedIds, action: 'publish', notes: '' },
        {
          onSuccess: (result) => {
            toast.addToast({
              type: 'success',
              title: 'Preferences published',
              description: `${result.updated} preference${result.updated !== 1 ? 's' : ''} published.`,
            });
            refetch();
            setSelectedIds([]);
          },
          onError: () =>
            toast.addToast({
              type: 'error',
              title: 'Could not publish preferences',
            }),
        }
      );

    if (selectedPrefs.some(isOwnPreference)) {
      setSelfReviewConfirm({
        label:
          'One or more selected preferences are your own. They will be marked "Self-approved".',
        onConfirm: () => {
          setSelfReviewConfirm(null);
          publishSelectedNow();
        },
      });
      return;
    }
    publishSelectedNow();
  };

  const handleRejectSelected = () => {
    if (selectedIds.length === 0) return;
    const selectedPrefs = items
      .map((item) => item.preference)
      .filter((pref) => selectedIds.includes(pref.id));
    setRejectConfirm({
      ids: selectedIds,
      label: `${selectedIds.length} selected preference${selectedIds.length !== 1 ? 's' : ''}`,
      selfReview: selectedPrefs.some(isOwnPreference),
    });
  };

  const confirmReject = () => {
    if (!rejectConfirm) return;
    const { ids } = rejectConfirm;
    batchMutation.mutate(
      { preferenceIds: ids, action: 'reject', notes: '' },
      {
        onSuccess: (result) => {
          toast.addToast({
            type: 'success',
            title: 'Preferences rejected',
            description: `${result.updated} preference${result.updated !== 1 ? 's' : ''} returned to the professor.`,
          });
          refetch();
          setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
          setRejectConfirm(null);
        },
        onError: () => {
          toast.addToast({ type: 'error', title: 'Could not reject preferences' });
          setRejectConfirm(null);
        },
      }
    );
  };

  const handleQuickPublish = (pref: ProfessorPreferenceListItem) => {
    const publishNow = () =>
      publishMutation.mutate(
        { id: pref.id, action: 'publish', notes: '' },
        {
          onSuccess: () => {
            toast.addToast({ type: 'success', title: 'Preference published' });
            setSelectedIds((prev) => prev.filter((id) => id !== pref.id));
            refetch();
          },
          onError: () =>
            toast.addToast({
              type: 'error',
              title: 'Could not publish preference',
            }),
        }
      );

    if (isOwnPreference(pref)) {
      setSelfReviewConfirm({
        label: `You are publishing your own ${pref.subject_code} preference. It will be marked "Self-approved".`,
        onConfirm: () => {
          setSelfReviewConfirm(null);
          publishNow();
        },
      });
      return;
    }
    publishNow();
  };

  const handleOpenReview = (pref: ProfessorPreferenceListItem) => {
    setReviewPreference(pref);
    setReviewAction('publish');
    setReviewNotes('');
    setReviewModalOpen(true);
  };

  const handleReviewConfirm = () => {
    if (!reviewPreference) return;
    publishMutation.mutate(
      { id: reviewPreference.id, action: reviewAction, notes: reviewNotes },
      {
        onSuccess: () => {
          toast.addToast({
            type: 'success',
            title: reviewAction === 'publish' ? 'Preference published' : 'Preference rejected',
          });
          refetch();
          setReviewModalOpen(false);
          setReviewPreference(null);
        },
        onError: () =>
          toast.addToast({
            type: 'error',
            title: 'Could not update preference',
          }),
      }
    );
  };

  const viewOptions: SegmentedOption<View>[] = [
    { value: 'submissions', label: 'Submissions', count: submittedCount },
    {
      value: 'modality',
      label: 'Sync / Async Modality',
      count: profSubjectsQuery.data?.length,
    },
    { value: 'assignments', label: 'Faculty Assignments' },
    { value: 'published', label: 'Published Summary', count: publishedCount },
  ];

  const statusOptions: SegmentedOption<StatusFilter>[] = [
    { value: 'all', label: 'All', count: allItems.length },
    { value: 'submitted', label: 'Submitted', count: submittedCount },
    { value: 'published', label: 'Published', count: publishedCount },
    { value: 'rejected', label: 'Rejected', count: rejectedCount },
  ];

  return (
    <section className='w-full space-y-6'>
      <PageHeader
        title='Department Head Dashboard'
        description='Review professor preferences, configure course delivery modality, and manage faculty assignments.'
        actions={
          <div className='flex flex-wrap items-center gap-2'>
            <Button
              size='sm'
              icon={<Sparkles size={14} aria-hidden='true' />}
              loading={generateScheduleMutation.isPending}
              disabled={!effectiveDeptId || !activeTermId}
              onClick={handleGenerateDepartmentSchedule}
            >
              Generate Dept Schedule
            </Button>
            <Button
              size='sm'
              variant='secondary'
              icon={<Download size={14} aria-hidden='true' />}
              loading={exportFormat === 'pdf'}
              disabled={!activeRunId || exportFormat !== null}
              onClick={() => handleExportDepartmentSchedule('pdf')}
            >
              Export PDF
            </Button>
            <Button
              size='sm'
              variant='secondary'
              icon={<Download size={14} aria-hidden='true' />}
              loading={exportFormat === 'xlsx'}
              disabled={!activeRunId || exportFormat !== null}
              onClick={() => handleExportDepartmentSchedule('xlsx')}
            >
              Export Excel
            </Button>
          </div>
        }
      />

      <SegmentedControl
        label='Dashboard sections'
        options={viewOptions}
        value={activeTab}
        onChange={handleTabChange}
        className='w-full sm:w-fit'
      />

      {activeTab === 'assignments' && <DepartmentCreateAssignment />}

      {activeTab === 'modality' && (
        <ModalityPanel
          departmentsLoading={departments.isLoading}
          departmentsError={departments.isError}
          deptList={deptList}
          selectedDeptId={selectedDeptId}
          onSelectDept={setSelectedDeptId}
          effectiveDeptId={effectiveDeptId}
        />
      )}

      {activeTab === 'published' && (
        <PublishedSummaryPanel
          isLoading={isLoading}
          publishedItems={publishedItems}
        />
      )}

      {activeTab === 'submissions' && (
        <>
          <div className='grid grid-cols-1 gap-3 sm:grid-cols-3'>
            <StatCard
              icon={Clock}
              label='Pending review'
              value={submittedCount}
              hint='Submitted by professors'
            />
            <StatCard
              icon={CheckCircle}
              label='Published'
              value={publishedCount}
              hint='Ready for registrar generation'
            />
            <StatCard
              icon={XCircle}
              label='Rejected'
              value={rejectedCount}
              hint='Returned to professors'
            />
          </div>

          <div className='flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'>
            <div className='relative w-full sm:max-w-xs'>
              <Search
                size={16}
                aria-hidden='true'
                className='pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-tertiary'
              />
              <Input
                aria-label='Search submissions'
                placeholder='Search professor, subject, section'
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className='pl-9'
              />
            </div>
            <SegmentedControl
              label='Filter by status'
              options={statusOptions}
              value={statusFilter}
              onChange={setStatusFilter}
              className='w-full sm:w-auto'
            />
          </div>

          {selectedIds.length > 0 && (
            <Card className='border-apple-green-200 bg-apple-green-50'>
              <div className='flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between'>
                <span className='text-body-sm font-medium text-apple-green-800'>
                  {selectedIds.length} preference
                  {selectedIds.length !== 1 ? 's' : ''} selected
                </span>
                <div className='flex flex-wrap gap-2'>
                  <Button
                    size='sm'
                    onClick={handlePublishSelected}
                    disabled={batchMutation.isPending}
                  >
                    Publish selected
                  </Button>
                  <Button
                    size='sm'
                    variant='danger'
                    onClick={handleRejectSelected}
                    disabled={batchMutation.isPending}
                  >
                    Reject selected
                  </Button>
                  <Button
                    size='sm'
                    variant='secondary'
                    onClick={() => setSelectedIds([])}
                  >
                    Clear
                  </Button>
                </div>
              </div>
            </Card>
          )}

          <Card className='overflow-hidden'>
            {isLoading ? (
              <div className='flex flex-col items-center justify-center gap-3 py-16'>
                <div className='h-8 w-8 animate-spin rounded-full border-2 border-border border-t-apple-green-600' />
                <p className='text-body-sm text-text-secondary'>
                  Loading submissions…
                </p>
              </div>
            ) : items.length === 0 ? (
              <EmptyState
                className='py-14'
                icon={ClipboardList}
                title={
                  allItems.length === 0
                    ? 'No submissions for the active term'
                    : 'No preferences match your filters'
                }
                description={
                  allItems.length === 0
                    ? 'Professor preference submissions will appear here once professors submit their preferences for review.'
                    : 'Try a different search term or status filter.'
                }
                action={
                  allItems.length > 0 ? (
                    <Button
                      variant='secondary'
                      onClick={() => {
                        setQuery('');
                        setStatusFilter('all');
                      }}
                    >
                      Clear filters
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <>
              <div className='hidden md:block'>
              <TableContainer className='rounded-none border-0'>
                <Table aria-label='Professor preference submissions'>
                  <THead>
                    <TR>
                      <TH className='w-12'>
                        <input
                          ref={headerCheckboxRef}
                          type='checkbox'
                          aria-label='Select all submitted preferences'
                          checked={allSelectableSelected}
                          onChange={(e) => handleSelectAll(e.target.checked)}
                          disabled={selectableItems.length === 0}
                          className='h-4 w-4 rounded border-border-control accent-apple-green-600'
                        />
                      </TH>
                      <TH>Professor</TH>
                      <TH>Subject / Section</TH>
                      <TH>Meetings</TH>
                      <TH>Total hours</TH>
                      <TH className='w-28'>Status</TH>
                      <TH className='w-36 text-right'>Actions</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {items.map((item) => {
                      const pref = item.preference;
                      const selectable = pref.status === 'submitted';
                      return (
                        <TR key={pref.id}>
                          <TD>
                            <input
                              type='checkbox'
                              aria-label={`Select ${pref.professor_name}'s ${pref.subject_code} preference`}
                              checked={
                                selectable && selectedIds.includes(pref.id)
                              }
                              onChange={(e) =>
                                handleSelect(pref.id, e.target.checked)
                              }
                              disabled={!selectable}
                              className='h-4 w-4 rounded border-border-control accent-apple-green-600'
                            />
                          </TD>
                          <TD className='font-medium'>
                            <span className='flex items-center gap-1.5'>
                              {pref.professor_name}
                              {isOwnPreference(pref) && (
                                <Badge tone='warning' size='sm'>
                                  Your preference
                                </Badge>
                              )}
                            </span>
                          </TD>
                          <TD>
                            <div className='font-medium text-text-primary'>
                              {pref.subject_code} · {pref.subject_title}
                            </div>
                            <div className='text-caption text-text-tertiary'>
                              {pref.section_name || 'Subject preference (no section)'}
                            </div>
                          </TD>
                          <TD>
                            {pref.meetings.length === 0 ? (
                              <span className='text-caption text-text-tertiary'>
                                Subject preference only
                              </span>
                            ) : (
                              <div className='flex flex-wrap gap-1'>
                                {pref.meetings.map((meeting, index) => (
                                  <Badge key={index} tone='neutral' size='sm'>
                                    {MODE_LABEL[meeting.mode] ?? meeting.mode} ·{' '}
                                    {meeting.duration_slots}h
                                  </Badge>
                                ))}
                              </div>
                            )}
                          </TD>
                          <TD className='font-medium'>{pref.total_duration}h</TD>
                          <TD>
                            <StatusBadge status={pref.status} />
                          </TD>
                          <TD>
                            <div className='flex items-center justify-end gap-1'>
                              <IconButton
                                label='View details'
                                size='sm'
                                onClick={() => handleOpenReview(pref)}
                                disabled={pref.status === 'draft'}
                              >
                                <Eye size={16} />
                              </IconButton>
                              {pref.status === 'submitted' && (
                                <>
                                  <IconButton
                                    label='Publish preference'
                                    size='sm'
                                    variant='primary'
                                    onClick={() => handleQuickPublish(pref)}
                                    disabled={publishMutation.isPending}
                                  >
                                    <Check size={16} />
                                  </IconButton>
                                  <IconButton
                                    label='Reject preference'
                                    size='sm'
                                    variant='danger'
                                    onClick={() =>
                                      setRejectConfirm({
                                        ids: [pref.id],
                                        label: `${pref.professor_name}'s ${pref.subject_code} preference`,
                                        selfReview: isOwnPreference(pref),
                                      })
                                    }
                                    disabled={batchMutation.isPending}
                                  >
                                    <X size={16} />
                                  </IconButton>
                                </>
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

              <div className='space-y-3 p-3 md:hidden'>
                {items.map((item) => {
                  const pref = item.preference;
                  const selectable = pref.status === 'submitted';
                  return (
                    <div
                      key={pref.id}
                      className='rounded-control border border-border bg-surface p-3'
                    >
                      <div className='flex items-start justify-between gap-2'>
                        <label className='flex min-w-0 items-start gap-2'>
                          <input
                            type='checkbox'
                            aria-label={`Select ${pref.professor_name}'s ${pref.subject_code} preference`}
                            checked={
                              selectable && selectedIds.includes(pref.id)
                            }
                            onChange={(e) =>
                              handleSelect(pref.id, e.target.checked)
                            }
                            disabled={!selectable}
                            className='mt-1 h-4 w-4 shrink-0 rounded border-border-control accent-apple-green-600'
                          />
                          <span className='min-w-0'>
                            <span className='flex items-center gap-1.5 truncate text-body-sm font-medium text-text-primary'>
                              {pref.professor_name}
                              {isOwnPreference(pref) && (
                                <Badge tone='warning' size='sm'>
                                  Your preference
                                </Badge>
                              )}
                            </span>
                            <span className='mt-0.5 block truncate text-caption text-text-secondary'>
                              {pref.subject_code} · {pref.subject_title}
                            </span>
                            <span className='block truncate text-caption text-text-tertiary'>
                              {pref.section_name ||
                                'Subject preference (no section)'}
                            </span>
                          </span>
                        </label>
                        <StatusBadge status={pref.status} />
                      </div>

                      <p className='mt-2 text-caption text-text-tertiary'>
                        {pref.total_duration}h total
                        {pref.meetings.length > 0
                          ? ` · ${pref.meetings
                              .map(
                                (meeting) =>
                                  `${MODE_LABEL[meeting.mode] ?? meeting.mode} ${meeting.duration_slots}h`
                              )
                              .join(', ')}`
                          : ' · Subject preference only'}
                      </p>

                      <div className='mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3'>
                        <Button
                          size='sm'
                          variant='secondary'
                          onClick={() => handleOpenReview(pref)}
                          disabled={pref.status === 'draft'}
                          className='w-full'
                        >
                          View details
                        </Button>
                        {pref.status === 'submitted' && (
                          <>
                            <Button
                              size='sm'
                              onClick={() => handleQuickPublish(pref)}
                              disabled={publishMutation.isPending}
                              className='w-full'
                            >
                              Publish
                            </Button>
                            <Button
                              size='sm'
                              variant='danger'
                              onClick={() =>
                                setRejectConfirm({
                                  ids: [pref.id],
                                  label: `${pref.professor_name}'s ${pref.subject_code} preference`,
                                  selfReview: isOwnPreference(pref),
                                })
                              }
                              disabled={batchMutation.isPending}
                              className='w-full'
                            >
                              Reject
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              </>
            )}
          </Card>
        </>
      )}

      <Modal
        open={reviewModalOpen}
        onClose={() => setReviewModalOpen(false)}
        title='Review preference'
        description='Confirm the details before publishing or rejecting this preference.'
        size='lg'
        footer={
          <div className='flex justify-end gap-2'>
            <Button
              variant='secondary'
              onClick={() => setReviewModalOpen(false)}
              disabled={publishMutation.isPending}
            >
              Close
            </Button>
            {reviewPreference?.status === 'submitted' && (
              <Button
                variant={reviewAction === 'publish' ? 'primary' : 'danger'}
                onClick={handleReviewConfirm}
                loading={publishMutation.isPending}
              >
                {reviewAction === 'publish' ? 'Publish' : 'Reject'}
              </Button>
            )}
          </div>
        }
      >
        {reviewPreference && (
          <div className='space-y-5'>
            {isOwnPreference(reviewPreference) && (
              <Alert tone='warning' title='Your own preference'>
                Publishing or rejecting this preference will be recorded as
                &quot;Self-approved&quot; in the review notes.
              </Alert>
            )}
            <div className='grid grid-cols-1 gap-4 sm:grid-cols-2'>
              <div>
                <p className='text-caption text-text-tertiary'>Professor</p>
                <p className='text-body-sm font-medium text-text-primary'>
                  {reviewPreference.professor_name}
                </p>
              </div>
              <div>
                <p className='text-caption text-text-tertiary'>Term</p>
                <p className='text-body-sm font-medium text-text-primary'>
                  {reviewPreference.term_code}
                </p>
              </div>
              <div>
                <p className='text-caption text-text-tertiary'>Subject</p>
                <p className='text-body-sm font-medium text-text-primary'>
                  {reviewPreference.subject_code} · {reviewPreference.subject_title}
                </p>
              </div>
              <div>
                <p className='text-caption text-text-tertiary'>Section</p>
                <p className='text-body-sm font-medium text-text-primary'>
                  {reviewPreference.section_name || 'Subject preference (no section)'}
                </p>
              </div>
            </div>

            <Separator />

            <div>
              <h4 className='mb-2 text-body-sm font-medium text-text-primary'>
                Meetings
              </h4>
              <div className='space-y-2'>
                {reviewPreference.meetings.length === 0 ? (
                  <p className='text-caption text-text-tertiary'>
                    Subject preference only — no specific meeting slots attached.
                  </p>
                ) : (
                  reviewPreference.meetings.map((meeting, index) => (
                    <div
                      key={index}
                      className='rounded-control border border-border bg-surface-secondary p-3'
                    >
                      <div className='flex items-center justify-between gap-2'>
                        <span className='text-body-sm font-medium text-text-primary'>
                          {MODE_LABEL[meeting.mode] ?? meeting.mode}
                        </span>
                        <span className='text-caption text-text-tertiary'>
                          {meeting.duration_slots} hour
                          {meeting.duration_slots !== 1 ? 's' : ''}
                        </span>
                      </div>
                      {meeting.preferred_days && meeting.preferred_days.length > 0 && (
                        <p className='mt-1 text-caption text-text-secondary'>
                          {meeting.preferred_days
                            .map((day) => DAY_LABELS[day])
                            .join(', ')}
                        </p>
                      )}
                      {meeting.preferred_start && meeting.preferred_end && (
                        <p className='text-caption text-text-secondary'>
                          {meeting.preferred_start} – {meeting.preferred_end}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            <Separator />

            {reviewPreference.status === 'submitted' ? (
              <>
                <fieldset>
                  <legend className='mb-2 block text-body-sm font-medium text-text-primary'>
                    Decision
                  </legend>
                  <div className='flex gap-5'>
                    <label className='flex cursor-pointer items-center gap-2'>
                      <input
                        type='radio'
                        name='review-action'
                        value='publish'
                        checked={reviewAction === 'publish'}
                        onChange={() => setReviewAction('publish')}
                        className='accent-apple-green-600'
                      />
                      <span className='text-body-sm text-text-primary'>Publish</span>
                    </label>
                    <label className='flex cursor-pointer items-center gap-2'>
                      <input
                        type='radio'
                        name='review-action'
                        value='reject'
                        checked={reviewAction === 'reject'}
                        onChange={() => setReviewAction('reject')}
                        className='accent-danger'
                      />
                      <span className='text-body-sm text-danger'>Reject</span>
                    </label>
                  </div>
                </fieldset>

                <TextareaField
                  id='review-notes'
                  label='Review notes'
                  hint='Optional. Shared with the professor when rejecting.'
                  rows={3}
                  value={reviewNotes}
                  onChange={(e) => setReviewNotes(e.target.value)}
                  placeholder='Add notes for the professor…'
                />
              </>
            ) : (
              <Alert
                tone={
                  reviewPreference.status === 'published'
                    ? 'success'
                    : reviewPreference.status === 'rejected'
                      ? 'danger'
                      : 'info'
                }
                title={`This preference is ${reviewPreference.status}`}
              >
                It is no longer awaiting review, so no decision is needed.
              </Alert>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(selfReviewConfirm)}
        title='Self-review'
        message={selfReviewConfirm?.label ?? ''}
        confirmText='Continue'
        onCancel={() => setSelfReviewConfirm(null)}
        onConfirm={() => selfReviewConfirm?.onConfirm()}
      />

      <ConfirmDialog
        isOpen={Boolean(rejectConfirm)}
        title='Reject preferences'
        message={`Reject ${rejectConfirm?.label ?? ''}? The professor will be able to revise and resubmit.${
          rejectConfirm?.selfReview
            ? ' This includes your own preference and will be recorded as "Self-approved".'
            : ''
        }`}
        confirmText='Reject'
        onCancel={() => setRejectConfirm(null)}
        onConfirm={confirmReject}
      />
    </section>
  );
}
