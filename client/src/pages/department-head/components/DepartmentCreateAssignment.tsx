import { useState, type FormEvent } from 'react';
import { Building2, ClipboardList, Edit2, Lock, Plus, Send, Trash2, Unlock, Zap } from 'lucide-react';
import {
  useAllAssignments,
  useAutoAssign,
  useCreateAssignment,
  useDeleteAssignment,
  useDepartmentLoadSubmissions,
  useDepartments,
  useProfessorSubjects,
  useCreateProfessorSubject,
  useDeleteProfessorSubject,
  useProfessorsByDepartment,
  useSections,
  useSubjectsByDepartment,
  useTerms,
  useUpdateAssignment,
  useUpdateAssignmentModality,
  useUpdateDepartmentLoadSubmissionStatus,
} from '../../../hooks/Schedule.hooks';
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
  Modal,
  SelectField,
  Table,
  TableContainer,
  TBody,
  TD,
  TextField,
  TH,
  THead,
  TR,
} from '../../../components/ui';
import { ConfirmDialog } from '../../../components/shared/ConfirmDialog';
import { useToast } from '../../../hooks/useToast';
import { apiErrorMessage } from '../../../services/http';
import type { AutoAssignResult, CourseAssignmentDetail } from '../../../types/Types';

const DEPARTMENT_PROGRAM_RULES: [string, string[]][] = [
  ['hospitality', ['BSHM']],
  ['office administration', ['BSOA']],
  ['teacher education', ['BSED']],
  ['education', ['BSED']],
  ['computer', ['BSCS', 'BSIT', 'BSIS']],
  ['social sciences', ['BSPSYCH']],
  ['psychology', ['BSPSYCH']],
  ['languages', ['BAJ']],
  ['communication', ['BAJ']],
  ['management', ['BSBM']],
];

function departmentPrograms(deptName?: string): string[] {
  const lower = (deptName ?? '').toLowerCase();
  for (const [kw, progs] of DEPARTMENT_PROGRAM_RULES) {
    if (lower.includes(kw)) return progs;
  }
  return [];
}

export default function DepartmentCreateAssignment({
  section = 'loads',
}: {
  section?: 'loads' | 'qualifications';
}) {
  const [selectedDeptId, setSelectedDeptId] = useState<number | null>(null);
  const [selectedTermId, setSelectedTermId] = useState<number | null>(null);
  const [qualSubjectId, setQualSubjectId] = useState('');
  const [autoAssignConfirmOpen, setAutoAssignConfirmOpen] = useState(false);
  const [autoAssignSummary, setAutoAssignSummary] =
    useState<AutoAssignResult | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    id: number;
    label: string;
  } | null>(null);
  const [loadModalOpen, setLoadModalOpen] = useState(false);
  const [editingLoad, setEditingLoad] = useState<CourseAssignmentDetail | null>(null);
  const [loadProfId, setLoadProfId] = useState('');
  const [loadSubjectId, setLoadSubjectId] = useState('');
  const [loadSectionId, setLoadSectionId] = useState('');
  const [loadMode, setLoadMode] = useState<'sync' | 'lab' | 'async'>('sync');
  const [loadDuration, setLoadDuration] = useState(2);
  const [deleteLoadTarget, setDeleteLoadTarget] = useState<{
    id: number;
    label: string;
  } | null>(null);
  const toast = useToast();

  const departments = useDepartments({ headed: 'me' });
  const deptList = departments.data ?? [];
  const termsQuery = useTerms();
  const terms = termsQuery.data ?? [];

  const effectiveDeptId = selectedDeptId ?? deptList[0]?.id ?? null;
  const activeTermId = terms.find((term) => term.is_active)?.id ??
    terms[0]?.id ??
    null;
  const effectiveTermId = selectedTermId ?? activeTermId;

  const professorsQuery = useProfessorsByDepartment({
    departmentId: effectiveDeptId ?? undefined,
  });
  const subjectsQuery = useSubjectsByDepartment({
    departmentId: effectiveDeptId ?? undefined,
  });
  const professorSubjectsQuery = useProfessorSubjects(
    effectiveDeptId ?? undefined
  );
  const createProfSubj = useCreateProfessorSubject(effectiveDeptId ?? 0);
  const deleteProfSubj = useDeleteProfessorSubject(effectiveDeptId ?? 0);
  const teachingLoadsQuery = useAllAssignments({
    termId: effectiveTermId,
    departmentId: effectiveDeptId,
    enabled: Boolean(effectiveDeptId),
  });
  const sectionsQuery = useSections({ includeInactive: false });
  const loadSubmissionsQuery = useDepartmentLoadSubmissions(effectiveTermId);
  const updateSubmissionStatus = useUpdateDepartmentLoadSubmissionStatus();
  const createLoad = useCreateAssignment();
  const updateLoad = useUpdateAssignment();
  const deleteLoad = useDeleteAssignment();
  const autoAssign = useAutoAssign();
  const updateModality = useUpdateAssignmentModality();

  const isLoadingProfessors = professorsQuery.isLoading;
  const isLoadingSubjects = subjectsQuery.isLoading;
  const professors = professorsQuery.data ?? [];
  const subjects = subjectsQuery.data ?? [];
  const assignments = professorSubjectsQuery.data ?? [];
  const teachingLoads = teachingLoadsQuery.data ?? [];
  const currentSubmission = (loadSubmissionsQuery.data ?? []).find(
    (row) => row.department_id === effectiveDeptId
  );
  const loadStatus = currentSubmission?.status ?? 'draft';
  const isLoadLocked = loadStatus === 'submitted' || loadStatus === 'locked';

  const currentDept = deptList.find((d) => d.id === effectiveDeptId);
  const allowedPrograms = departmentPrograms(currentDept?.name);
  const deptSections = (sectionsQuery.data ?? []).filter((sec) => {
    if (allowedPrograms.length === 0) return true;
    const prog = (sec.program ?? '').toUpperCase();
    return prog ? allowedPrograms.includes(prog) : true;
  });

  const closeDelete = () => setDeleteTarget(null);

  const handleAutoAssign = async () => {
    if (!effectiveDeptId || !effectiveTermId) return;
    try {
      const result = await autoAssign.mutateAsync({
        term_id: effectiveTermId,
        department_id: effectiveDeptId,
      });
      setAutoAssignSummary(result);
      toast.addToast({
        type: 'success',
        title: 'Auto-assignment complete',
        description: `${result.created} created · ${result.skipped_existing} already assigned · ${result.unmatched} unmatched.`,
      });
    } catch (error) {
      toast.addToast({
        type: 'error',
        title: 'Auto-assignment failed',
        description: apiErrorMessage(error) || undefined,
      });
    }
    setAutoAssignConfirmOpen(false);
  };

  const handleSubmissionAction = async (action: 'submit' | 'reopen') => {
    if (!effectiveDeptId || !effectiveTermId) return;
    try {
      await updateSubmissionStatus.mutateAsync({
        departmentId: effectiveDeptId,
        payload: { term_id: effectiveTermId, action },
      });
      toast.addToast({
        type: 'success',
        title:
          action === 'submit'
            ? 'Teaching load submitted to Registrar'
            : 'Teaching load reopened for editing',
      });
    } catch (error) {
      toast.addToast({
        type: 'error',
        title:
          action === 'submit'
            ? 'Could not submit teaching load'
            : 'Could not reopen teaching load',
        description: apiErrorMessage(error) || undefined,
      });
    }
  };

  const openAddLoadModal = () => {
    setEditingLoad(null);
    setLoadProfId('');
    setLoadSubjectId('');
    setLoadSectionId('');
    setLoadMode('sync');
    setLoadDuration(2);
    setLoadModalOpen(true);
  };

  const openEditLoadModal = (load: CourseAssignmentDetail) => {
    const firstSlot = load.meetings[0];
    setEditingLoad(load);
    setLoadProfId(String(load.prof));
    setLoadSubjectId(String(load.subject));
    setLoadSectionId(String(load.section));
    setLoadMode(
      firstSlot?.mode === 'lab'
        ? 'lab'
        : firstSlot?.mode === 'async'
          ? 'async'
          : 'sync'
    );
    setLoadDuration(firstSlot?.duration_slots ?? 2);
    setLoadModalOpen(true);
  };

  const handleSaveLoad = async () => {
    if (!loadProfId || !loadSubjectId || !loadSectionId) {
      toast.addToast({
        type: 'warning',
        title: 'Select professor, subject, and section.',
      });
      return;
    }
    try {
      if (editingLoad) {
        await updateLoad.mutateAsync({
          id: editingLoad.id,
          payload: {
            prof: Number(loadProfId),
            subject: Number(loadSubjectId),
            section: Number(loadSectionId),
            ...(effectiveTermId ? { term: effectiveTermId } : {}),
            meetings: [
              {
                order: 1,
                mode: loadMode,
                duration_slots: Math.max(1, loadDuration),
              },
            ],
          },
        });
        toast.addToast({ type: 'success', title: 'Teaching load updated.' });
      } else {
        await createLoad.mutateAsync({
          teacher: Number(loadProfId),
          course: Number(loadSubjectId),
          section: Number(loadSectionId),
          academic_term: effectiveTermId ?? undefined,
          type: loadMode,
          duration_slots: Math.max(1, loadDuration),
        });
        toast.addToast({ type: 'success', title: 'Teaching load created.' });
      }
      setLoadModalOpen(false);
    } catch (error) {
      toast.addToast({
        type: 'error',
        title: editingLoad
          ? 'Failed to update teaching load.'
          : 'Failed to create teaching load.',
        description: apiErrorMessage(error) || undefined,
      });
    }
  };

  const handleDeleteLoad = async () => {
    if (!deleteLoadTarget) return;
    try {
      await deleteLoad.mutateAsync(deleteLoadTarget.id);
      toast.addToast({ type: 'success', title: 'Teaching load removed.' });
    } catch (error) {
      toast.addToast({
        type: 'error',
        title: 'Failed to remove teaching load.',
        description: apiErrorMessage(error) || undefined,
      });
    }
    setDeleteLoadTarget(null);
  };

  const handleToggleModality = async (assignmentId: number, mode: 'sync' | 'async') => {
    try {
      await updateModality.mutateAsync({ id: assignmentId, mode });
      toast.addToast({
        type: 'success',
        title: `Assignment set to ${mode === 'async' ? 'Asynchronous' : 'Synchronous'}.`,
      });
    } catch (error) {
      toast.addToast({
        type: 'error',
        title: 'Failed to update delivery modality.',
        description: apiErrorMessage(error) || undefined,
      });
    }
  };

  const handleSave = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!effectiveDeptId) return;
    const form = e.currentTarget;
    const formData = new FormData(form);
    const professorId = Number(formData.get('professor_id'));
    const subjectId = Number(formData.get('subject_id'));

    if (!professorId || !subjectId) {
      toast.addToast({
        type: 'warning',
        title: 'Select a professor and a subject.',
      });
      return;
    }

    try {
      await createProfSubj.mutateAsync({
        professor_id: professorId,
        subject_id: subjectId,
        is_preferred: false,
      });
      toast.addToast({ type: 'success', title: 'Assignment created.' });
      form.reset();
      setQualSubjectId('');
    } catch {
      toast.addToast({ type: 'error', title: 'Failed to create assignment.' });
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || !effectiveDeptId) return;

    try {
      await deleteProfSubj.mutateAsync(deleteTarget.id);
      toast.addToast({ type: 'success', title: 'Assignment deleted.' });
    } catch {
      toast.addToast({ type: 'error', title: 'Failed to delete assignment.' });
    }
    setDeleteTarget(null);
  };

  const canSubmit =
    Boolean(effectiveDeptId) &&
    !isLoadingProfessors &&
    !isLoadingSubjects &&
    professors.length > 0 &&
    subjects.length > 0;

  if (departments.isLoading) {
    return (
      <Card>
        <CardBody className='flex flex-col items-center gap-3 py-14'>
          <div className='h-8 w-8 animate-spin rounded-full border-2 border-border border-t-apple-green-600' />
          <p className='text-body-sm text-text-secondary'>Loading departments…</p>
        </CardBody>
      </Card>
    );
  }

  if (departments.isError) {
    return (
      <Alert tone='danger' title='Unable to load departments'>
        Please try again later.
      </Alert>
    );
  }

  if (deptList.length === 0) {
    return (
      <EmptyState
        icon={Building2}
        title='No department assigned'
        description='You are not assigned as head of any department.'
      />
    );
  }

  const showLoads = section === 'loads';
  const showQualifications = section === 'qualifications';

  return (
    <section className='w-full space-y-6'>
      <div>
        <h2 className='text-h3 text-text-primary'>
          {currentDept?.name ?? 'Department'}{' '}
          {showQualifications ? 'subject qualifications' : 'teaching loads'}
        </h2>
        <p className='mt-1 text-body-sm text-text-secondary'>
          {showQualifications
            ? 'Define which subjects each professor is eligible to teach before auto-assigning term loads.'
            : 'Assign term section loads manually or via auto-assign, then submit your department loads to the Registrar.'}
        </p>
      </div>

      {showLoads && (
        <>
          <Card>
        <CardBody className='space-y-4'>
          <div className='flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between'>
            <div className='w-full sm:max-w-xs'>
              <SelectField
                id='loads-academic-term'
                label='Academic term'
                value={String(effectiveTermId ?? '')}
                onChange={(event) => {
                  setSelectedTermId(Number(event.target.value) || null);
                  setAutoAssignSummary(null);
                }}
                hint='Auto-assignment and Registrar submission are scoped to this term.'
              >
                {terms.map((term) => (
                  <option key={term.id} value={String(term.id)}>
                    {term.name}
                    {term.is_active ? ' (active)' : ''}
                  </option>
                ))}
              </SelectField>
            </div>
            <div className='flex flex-wrap items-center gap-2'>
              <Button
                variant='secondary'
                onClick={openAddLoadModal}
                disabled={!effectiveTermId || !effectiveDeptId || isLoadLocked}
                icon={<Plus size={16} aria-hidden='true' />}
              >
                Add Teaching Load
              </Button>
              <Button
                onClick={() => setAutoAssignConfirmOpen(true)}
                disabled={!effectiveTermId || !effectiveDeptId || isLoadLocked}
                loading={autoAssign.isPending}
              >
                <Zap size={16} aria-hidden='true' />
                Auto-Assign Loads
              </Button>
            </div>
          </div>

          <div className='flex flex-col gap-3 rounded-control border border-border bg-surface-secondary px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between'>
            <div className='flex flex-wrap items-center gap-2'>
              <span className='text-body-sm font-medium text-text-primary'>
                Registrar Handoff:
              </span>
              <Badge
                tone={
                  loadStatus === 'locked'
                    ? 'danger'
                    : loadStatus === 'submitted'
                      ? 'success'
                      : 'warning'
                }
                size='sm'
              >
                {loadStatus === 'locked'
                  ? 'Locked by Registrar'
                  : loadStatus === 'submitted'
                    ? 'Submitted to Registrar'
                    : 'Draft (Editable)'}
              </Badge>
              {currentSubmission?.submitted_at && loadStatus !== 'draft' && (
                <span className='text-caption text-text-tertiary'>
                  Submitted {new Date(currentSubmission.submitted_at).toLocaleString()}
                </span>
              )}
            </div>
            <div className='flex flex-wrap items-center gap-2'>
              {loadStatus === 'draft' && (
                <Button
                  size='sm'
                  onClick={() => handleSubmissionAction('submit')}
                  disabled={teachingLoads.length === 0 || updateSubmissionStatus.isPending}
                  loading={updateSubmissionStatus.isPending}
                  icon={<Send size={14} aria-hidden='true' />}
                >
                  Submit to Registrar
                </Button>
              )}
              {loadStatus === 'submitted' && (
                <Button
                  size='sm'
                  variant='secondary'
                  onClick={() => handleSubmissionAction('reopen')}
                  disabled={updateSubmissionStatus.isPending}
                  loading={updateSubmissionStatus.isPending}
                  icon={<Unlock size={14} aria-hidden='true' />}
                >
                  Reopen for Editing
                </Button>
              )}
              {loadStatus === 'locked' && (
                <span className='inline-flex items-center gap-1 text-caption text-text-secondary'>
                  <Lock size={13} aria-hidden='true' />
                  Ask the Registrar to unlock if changes are needed.
                </span>
              )}
            </div>
          </div>
        </CardBody>
      </Card>

      {autoAssignSummary && (
        <Alert tone='success' title='Auto-assign summary'>
          {autoAssignSummary.created} created ·{' '}
          {autoAssignSummary.skipped_existing} already assigned ·{' '}
          {autoAssignSummary.unmatched} unmatched.
          {autoAssignSummary.requirements === 0 && (
            <span className='mt-1 block text-caption text-text-secondary'>
              No section-subject requirements were found for this term, so no
              loads could be auto-assigned.
            </span>
          )}
        </Alert>
      )}

      {teachingLoadsQuery.isError && (
        <Alert tone='danger' title='Unable to load teaching loads'>
          Refresh the page or try again later.
        </Alert>
      )}
        </>
      )}

      {showQualifications && (
        <>
          <Alert tone='info' title='About subject qualifications'>
            Qualifications define which subjects a professor is eligible to teach.
            Actual section assignments for the term are managed in Teaching Loads.
          </Alert>

          <div className='grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]'>
            <Card className='flex min-w-0 flex-col'>
              <CardHeader>
                <div>
                  <CardTitle>Qualified subjects</CardTitle>
                  <p className='mt-1 text-body-sm text-text-secondary'>
                    {assignments.length} qualification
                    {assignments.length !== 1 ? 's' : ''} on record
                  </p>
                </div>
              </CardHeader>

              {assignments.length === 0 ? (
                <EmptyState
                  className='py-14'
                  icon={ClipboardList}
                  title='No qualifications yet'
                  description='Link a professor to an eligible subject using the form.'
                />
              ) : (
            <>
            <div className='hidden max-h-[28rem] overflow-y-auto md:block'>
              <TableContainer className='rounded-none border-0'>
                <Table aria-label='Current professor assignments'>
                  <THead>
                    <TR>
                      <TH className='sticky top-0 z-10 bg-surface-tertiary'>Professor</TH>
                      <TH className='sticky top-0 z-10 bg-surface-tertiary'>Subject</TH>
                      <TH className='sticky top-0 z-10 w-16 bg-surface-tertiary text-right'>Action</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {assignments.map((assignment) => (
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
                          <div className='flex justify-end'>
                            <IconButton
                              label={`Delete assignment for ${assignment.professor_name}`}
                              variant='ghost'
                              size='sm'
                              className='text-text-tertiary hover:text-danger'
                              onClick={() =>
                                setDeleteTarget({
                                  id: assignment.id,
                                  label: `${assignment.professor_name} · ${assignment.subject_code}`,
                                })
                              }
                            >
                              <Trash2 size={16} />
                            </IconButton>
                          </div>
                        </TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </TableContainer>
            </div>

            <div className='space-y-3 px-4 pb-4 md:hidden'>
              {assignments.map((assignment) => (
                <div
                  key={assignment.id}
                  className='rounded-control border border-border bg-surface p-3'
                >
                  <p className='truncate text-body-sm font-medium text-text-primary'>
                    {assignment.professor_name}
                  </p>
                  <p className='mt-0.5 truncate text-caption text-text-secondary'>
                    {assignment.subject_code} · {assignment.subject_title}
                  </p>
                  <Button
                    variant='danger'
                    size='sm'
                    className='mt-3 w-full'
                    icon={<Trash2 size={14} aria-hidden='true' />}
                    onClick={() =>
                      setDeleteTarget({
                        id: assignment.id,
                        label: `${assignment.professor_name} · ${assignment.subject_code}`,
                      })
                    }
                  >
                    Delete assignment
                  </Button>
                </div>
              ))}
            </div>
            </>
          )}
        </Card>

        <Card className='h-fit'>
          <CardHeader>
            <div>
              <CardTitle>Add qualification</CardTitle>
              <p className='mt-1 text-body-sm text-text-secondary'>
                Mark a professor as qualified to teach a subject.
              </p>
            </div>
          </CardHeader>
          <CardBody>
            <form onSubmit={handleSave} className='space-y-4'>
              <SelectField
                id='assignment-department'
                label='Department'
                value={String(effectiveDeptId ?? '')}
                onChange={(e) => {
                  const id = Number(e.target.value) || null;
                  setSelectedDeptId(id);
                  setQualSubjectId('');
                  setAutoAssignSummary(null);
                }}
              >
                {deptList.map((dept) => (
                  <option key={dept.id} value={String(dept.id)}>
                    {dept.name}
                  </option>
                ))}
              </SelectField>

              <SelectField
                id='assignment-professor'
                name='professor_id'
                label='Professor'
                required
                disabled={isLoadingProfessors || professors.length === 0}
                hint={
                  isLoadingProfessors
                    ? 'Loading professors…'
                    : professors.length === 0
                      ? 'No professors available for this department.'
                      : undefined
                }
                defaultValue=''
              >
                <option value=''>Select professor</option>
                {professors.map((professor) => (
                  <option key={professor.id} value={String(professor.id)}>
                    {professor.full_name} ({professor.username})
                  </option>
                ))}
              </SelectField>

              <div>
                <SelectField
                  id='assignment-subject'
                  name='subject_id'
                  label='Subject'
                  required
                  disabled={isLoadingSubjects || subjects.length === 0}
                  hint={
                    isLoadingSubjects
                      ? 'Loading subjects…'
                      : subjects.length === 0
                        ? 'No subjects available for this department.'
                        : undefined
                  }
                  value={qualSubjectId}
                  onChange={(e) => setQualSubjectId(e.target.value)}
                >
                  <option value=''>Select subject</option>
                  {subjects.map((subject) => (
                    <option key={subject.id} value={String(subject.id)}>
                      {subject.code} – {subject.title}
                    </option>
                  ))}
                </SelectField>
                {(() => {
                  const selectedQualDesc = subjects
                    .find((subject) => String(subject.id) === qualSubjectId)
                    ?.description?.trim();
                  return selectedQualDesc ? (
                    <p className='mt-1.5 text-caption text-text-secondary'>
                      {selectedQualDesc}
                    </p>
                  ) : null;
                })()}
              </div>

              <Button
                type='submit'
                className='w-full'
                loading={createProfSubj.isPending}
                disabled={!canSubmit}
              >
                Save qualification
              </Button>
            </form>
          </CardBody>
        </Card>
      </div>
        </>
      )}

      {showLoads && (
        <Card>
        <CardHeader>
          <div>
            <CardTitle>Teaching loads</CardTitle>
            <p className='mt-1 text-body-sm text-text-secondary'>
              {teachingLoads.length} assignment
              {teachingLoads.length !== 1 ? 's' : ''} for the selected term.
              Existing manual assignments are preserved by auto-assignment.
            </p>
          </div>
        </CardHeader>
        {teachingLoadsQuery.isLoading ? (
          <CardBody className='flex items-center gap-2 py-8 text-body-sm text-text-secondary'>
            <div className='h-5 w-5 animate-spin rounded-full border-2 border-border border-t-apple-green-600' />
            Loading teaching loads…
          </CardBody>
        ) : teachingLoads.length === 0 ? (
          <EmptyState
            className='py-10'
            icon={ClipboardList}
            title='No teaching loads yet'
            description='Use Auto-Assign Loads to assign qualified professors, or add qualifications first.'
          />
        ) : (
          <>
          <div className='hidden md:block'>
          <TableContainer className='max-h-[32rem] overflow-y-auto rounded-none border-0'>
            <Table aria-label='Department teaching loads'>
              <THead>
                <TR>
                  <TH className='sticky top-0 z-10 bg-surface-tertiary'>Professor</TH>
                  <TH className='sticky top-0 z-10 bg-surface-tertiary'>Subject</TH>
                  <TH className='sticky top-0 z-10 bg-surface-tertiary'>Section</TH>
                  <TH className='sticky top-0 z-10 bg-surface-tertiary'>Meetings</TH>
                  <TH className='sticky top-0 z-10 bg-surface-tertiary text-right'>Actions</TH>
                </TR>
              </THead>
              <TBody>
                {teachingLoads.map((load) => {
                  const isAsync = load.meetings.some(
                    (meeting) => meeting.mode === 'async'
                  );
                  return (
                    <TR key={load.id}>
                      <TD className='font-medium'>{load.prof_name}</TD>
                      <TD>{load.subject_label}</TD>
                      <TD>{load.section_name}</TD>
                      <TD className='text-caption text-text-tertiary'>
                        {load.meetings
                          .map((meeting) => `${meeting.mode} (${meeting.duration_slots}h)`)
                          .join(' + ') || '—'}
                      </TD>
                      <TD>
                        <div className='flex items-center justify-end gap-1.5'>
                          <Button
                            variant='secondary'
                            size='sm'
                            disabled={updateModality.isPending || isLoadLocked}
                            onClick={() =>
                              handleToggleModality(
                                load.id,
                                isAsync ? 'sync' : 'async'
                              )
                            }
                          >
                            {isAsync ? 'Set Synchronous' : 'Set Asynchronous'}
                          </Button>
                          <IconButton
                            label={`Edit teaching load for ${load.prof_name}`}
                            variant='ghost'
                            size='sm'
                            disabled={isLoadLocked}
                            onClick={() => openEditLoadModal(load)}
                          >
                            <Edit2 size={15} />
                          </IconButton>
                          <IconButton
                            label={`Remove teaching load for ${load.prof_name}`}
                            variant='ghost'
                            size='sm'
                            className='text-text-tertiary hover:text-danger'
                            disabled={isLoadLocked}
                            onClick={() =>
                              setDeleteLoadTarget({
                                id: load.id,
                                label: `${load.prof_name} · ${load.subject_label} (${load.section_name})`,
                              })
                            }
                          >
                            <Trash2 size={15} />
                          </IconButton>
                        </div>
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </TableContainer>
          </div>

          <div className='space-y-2 px-4 pb-4 md:hidden'>
            {teachingLoads.map((load) => {
              const isAsync = load.meetings.some(
                (meeting) => meeting.mode === 'async'
              );
              return (
                <div
                  key={load.id}
                  className='rounded-control border border-border bg-surface p-3'
                >
                  <p className='break-words text-body-sm font-medium text-text-primary'>
                    {load.prof_name}
                  </p>
                  <p className='mt-0.5 break-words text-caption text-text-secondary'>
                    {load.subject_label}
                  </p>
                  <div className='mt-2 flex items-center gap-2'>
                    <Badge tone='neutral' size='sm'>
                      {load.section_name}
                    </Badge>
                    <span className='text-caption text-text-tertiary'>
                      {load.meetings
                        .map((meeting) => `${meeting.mode} (${meeting.duration_slots}h)`)
                        .join(' + ') || '—'}
                    </span>
                  </div>
                  <div className='mt-3 flex flex-wrap gap-2'>
                    <Button
                      variant='secondary'
                      size='sm'
                      className='flex-1'
                      disabled={updateModality.isPending || isLoadLocked}
                      onClick={() =>
                        handleToggleModality(load.id, isAsync ? 'sync' : 'async')
                      }
                    >
                      {isAsync ? 'Set Synchronous' : 'Set Asynchronous'}
                    </Button>
                    <Button
                      variant='secondary'
                      size='sm'
                      disabled={isLoadLocked}
                      onClick={() => openEditLoadModal(load)}
                    >
                      Edit
                    </Button>
                    <Button
                      variant='danger'
                      size='sm'
                      disabled={isLoadLocked}
                      onClick={() =>
                        setDeleteLoadTarget({
                          id: load.id,
                          label: `${load.prof_name} · ${load.subject_label} (${load.section_name})`,
                        })
                      }
                    >
                      Remove
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
          </>
        )}
      </Card>
      )}

      <ConfirmDialog
        isOpen={autoAssignConfirmOpen}
        onCancel={() => setAutoAssignConfirmOpen(false)}
        title='Auto-assign teaching loads'
        message={`Auto-assign loads for ${currentDept?.name ?? 'this department'} in ${terms.find((term) => term.id === effectiveTermId)?.name ?? 'the selected term'}? Existing manual assignments are preserved and only missing section-subject loads are created.`}
        onConfirm={handleAutoAssign}
        confirmText='Auto-assign'
      />

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onCancel={closeDelete}
        title='Delete assignment'
        message={`Delete the assignment for ${deleteTarget?.label ?? 'this professor'}? This cannot be undone.`}
        onConfirm={handleDelete}
        confirmText='Delete'
      />

      <ConfirmDialog
        isOpen={Boolean(deleteLoadTarget)}
        onCancel={() => setDeleteLoadTarget(null)}
        title='Remove teaching load'
        message={`Remove teaching load ${deleteLoadTarget?.label ?? ''}? This cannot be undone.`}
        onConfirm={handleDeleteLoad}
        confirmText='Remove'
      />

      <Modal
        open={loadModalOpen}
        onClose={() => {
          if (!createLoad.isPending && !updateLoad.isPending) {
            setLoadModalOpen(false);
          }
        }}
        title={editingLoad ? 'Edit teaching load' : 'Add teaching load'}
        description={`Assign a ${currentDept?.name ?? 'department'} faculty member to a subject and section.`}
        size='md'
        footer={
          <>
            <Button
              variant='secondary'
              onClick={() => setLoadModalOpen(false)}
              disabled={createLoad.isPending || updateLoad.isPending}
            >
              Cancel
            </Button>
            <Button
              onClick={handleSaveLoad}
              loading={createLoad.isPending || updateLoad.isPending}
            >
              {editingLoad ? 'Save changes' : 'Add load'}
            </Button>
          </>
        }
      >
        <div className='space-y-4'>
          <SelectField
            id='load-prof'
            label='Professor'
            value={loadProfId}
            onChange={(e) => setLoadProfId(e.target.value)}
            required
          >
            <option value=''>Select professor…</option>
            {professors.map((prof) => (
              <option key={prof.id} value={String(prof.id)}>
                {prof.full_name} ({prof.username})
              </option>
            ))}
          </SelectField>
          <div>
            <SelectField
              id='load-subject'
              label='Subject'
              value={loadSubjectId}
              onChange={(e) => setLoadSubjectId(e.target.value)}
              required
            >
              <option value=''>Select subject…</option>
              {subjects.map((subj) => (
                <option key={subj.id} value={String(subj.id)}>
                  {subj.code} – {subj.title}
                </option>
              ))}
            </SelectField>
            {(() => {
              const selectedLoadDesc = subjects
                .find((subj) => String(subj.id) === loadSubjectId)
                ?.description?.trim();
              return selectedLoadDesc ? (
                <p className='mt-1.5 text-caption text-text-secondary'>
                  {selectedLoadDesc}
                </p>
              ) : null;
            })()}
          </div>
          <SelectField
            id='load-section'
            label='Section'
            value={loadSectionId}
            onChange={(e) => setLoadSectionId(e.target.value)}
            required
          >
            <option value=''>Select section…</option>
            {deptSections.map((sec) => (
              <option key={sec.id} value={String(sec.id)}>
                {sec.name} (cap {sec.headcount})
              </option>
            ))}
          </SelectField>
          <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
            <SelectField
              id='load-mode'
              label='Meeting mode'
              value={loadMode}
              onChange={(e) =>
                setLoadMode(e.target.value as 'sync' | 'lab' | 'async')
              }
            >
              <option value='sync'>Synchronous (Lecture)</option>
              <option value='lab'>Laboratory</option>
              <option value='async'>Asynchronous (Online)</option>
            </SelectField>
            <TextField
              id='load-duration'
              label='Duration (hours)'
              type='number'
              min={1}
              max={6}
              value={String(loadDuration)}
              onChange={(e) => setLoadDuration(Math.max(1, Number(e.target.value) || 1))}
            />
          </div>
        </div>
      </Modal>
    </section>
  );
}
