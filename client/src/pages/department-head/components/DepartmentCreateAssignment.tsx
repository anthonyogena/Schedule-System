import { useState, type FormEvent } from 'react';
import { Building2, ClipboardList, Trash2, Zap } from 'lucide-react';
import {
  useAllAssignments,
  useAutoAssign,
  useDepartments,
  useProfessorSubjects,
  useCreateProfessorSubject,
  useDeleteProfessorSubject,
  useProfessorsByDepartment,
  useSubjectsByDepartment,
  useTerms,
  useUpdateAssignmentModality,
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
  SelectField,
  Table,
  TableContainer,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from '../../../components/ui';
import { ConfirmDialog } from '../../../components/shared/ConfirmDialog';
import { useToast } from '../../../hooks/useToast';
import type { AutoAssignResult } from '../../../types/Types';

export default function DepartmentCreateAssignment() {
  const [selectedDeptId, setSelectedDeptId] = useState<number | null>(null);
  const [selectedTermId, setSelectedTermId] = useState<number | null>(null);
  const [autoAssignConfirmOpen, setAutoAssignConfirmOpen] = useState(false);
  const [autoAssignSummary, setAutoAssignSummary] =
    useState<AutoAssignResult | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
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
  const autoAssign = useAutoAssign();
  const updateModality = useUpdateAssignmentModality();

  const isLoadingProfessors = professorsQuery.isLoading;
  const isLoadingSubjects = subjectsQuery.isLoading;
  const professors = professorsQuery.data ?? [];
  const subjects = subjectsQuery.data ?? [];
  const assignments = professorSubjectsQuery.data ?? [];
  const teachingLoads = teachingLoadsQuery.data ?? [];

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
    } catch {
      toast.addToast({
        type: 'error',
        title: 'Auto-assignment failed',
      });
    }
    setAutoAssignConfirmOpen(false);
  };

  const handleToggleModality = async (assignmentId: number, mode: 'sync' | 'async') => {
    try {
      await updateModality.mutateAsync({ id: assignmentId, mode });
      toast.addToast({
        type: 'success',
        title: `Assignment set to ${mode === 'async' ? 'Asynchronous' : 'Synchronous'}.`,
      });
    } catch {
      toast.addToast({
        type: 'error',
        title: 'Failed to update delivery modality.',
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

  const currentDept = deptList.find((d) => d.id === effectiveDeptId);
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

  return (
    <section className='w-full space-y-6'>
      <div>
        <h2 className='text-h3 text-text-primary'>
          {currentDept?.name ?? 'Department'} assignments
        </h2>
        <p className='mt-1 text-body-sm text-text-secondary'>
          Manage professor–subject qualifications and auto-assign teaching
          loads for your department.
        </p>
      </div>

      <Card>
        <CardBody className='flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between'>
          <div className='w-full sm:max-w-xs'>
            <SelectField
              id='loads-academic-term'
              label='Academic term'
              value={String(effectiveTermId ?? '')}
              onChange={(event) => {
                setSelectedTermId(Number(event.target.value) || null);
                setAutoAssignSummary(null);
              }}
              hint='Auto-assignment is scoped to this term.'
            >
              {terms.map((term) => (
                <option key={term.id} value={String(term.id)}>
                  {term.name}
                  {term.is_active ? ' (active)' : ''}
                </option>
              ))}
            </SelectField>
          </div>
          <Button
            onClick={() => setAutoAssignConfirmOpen(true)}
            disabled={!effectiveTermId || !effectiveDeptId}
            loading={autoAssign.isPending}
          >
            <Zap size={16} aria-hidden='true' />
            Auto-Assign Loads
          </Button>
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

      <div className='grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]'>
        <Card className='flex min-w-0 flex-col'>
          <CardHeader>
            <div>
              <CardTitle>Current assignments</CardTitle>
              <p className='mt-1 text-body-sm text-text-secondary'>
                {assignments.length} assignment
                {assignments.length !== 1 ? 's' : ''} on record
              </p>
            </div>
          </CardHeader>

          {assignments.length === 0 ? (
            <EmptyState
              className='py-14'
              icon={ClipboardList}
              title='No assignments yet'
              description='Add a professor–subject assignment using the form.'
            />
          ) : (
            <>
            <div className='hidden max-h-[28rem] overflow-y-auto md:block'>
              <TableContainer className='rounded-none border-0'>
                <Table aria-label='Current professor assignments'>
                  <THead>
                    <TR>
                      <TH>Professor</TH>
                      <TH>Subject</TH>
                      <TH className='w-16 text-right'>Action</TH>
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
              <CardTitle>Add assignment</CardTitle>
              <p className='mt-1 text-body-sm text-text-secondary'>
                Link a professor to a subject they can teach.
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
                defaultValue=''
              >
                <option value=''>Select subject</option>
                {subjects.map((subject) => (
                  <option key={subject.id} value={String(subject.id)}>
                    {subject.code} – {subject.title}
                  </option>
                ))}
              </SelectField>

              <Button
                type='submit'
                className='w-full'
                loading={createProfSubj.isPending}
                disabled={!canSubmit}
              >
                Save assignment
              </Button>
            </form>
          </CardBody>
        </Card>
      </div>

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
          <TableContainer className='rounded-none border-0'>
            <Table aria-label='Department teaching loads'>
              <THead>
                <TR>
                  <TH>Professor</TH>
                  <TH>Subject</TH>
                  <TH>Section</TH>
                  <TH>Meetings</TH>
                  <TH className='text-right'>Modality</TH>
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
                          .map((meeting) => meeting.mode)
                          .join(' + ') || '—'}
                      </TD>
                      <TD>
                        <div className='flex justify-end'>
                          <Button
                            variant='secondary'
                            size='sm'
                            disabled={updateModality.isPending}
                            onClick={() =>
                              handleToggleModality(
                                load.id,
                                isAsync ? 'sync' : 'async'
                              )
                            }
                          >
                            {isAsync ? 'Set Synchronous' : 'Set Asynchronous'}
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
                        .map((meeting) => meeting.mode)
                        .join(' + ') || '—'}
                    </span>
                  </div>
                  <Button
                    variant='secondary'
                    size='sm'
                    className='mt-3 w-full'
                    disabled={updateModality.isPending}
                    onClick={() =>
                      handleToggleModality(load.id, isAsync ? 'sync' : 'async')
                    }
                  >
                    {isAsync ? 'Set Synchronous' : 'Set Asynchronous'}
                  </Button>
                </div>
              );
            })}
          </div>
          </>
        )}
      </Card>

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
    </section>
  );
}
