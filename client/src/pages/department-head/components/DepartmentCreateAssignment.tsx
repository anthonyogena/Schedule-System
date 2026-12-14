import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ClipboardList,
  Edit2,
  Lock,
  Pencil,
  Plus,
  Send,
  Trash2,
  Unlock,
  Zap,
} from 'lucide-react';
import {
  useAllAssignments,
  useAutoAssign,
  useCandidateProfessors,
  useCourses,
  useCreateAssignment,
  useDeleteAssignment,
  useDepartmentLoadSubmissions,
  useDepartments,
  useProfessorSubjects,
  useCreateProfessorSubject,
  useUpdateProfessorSubject,
  useDeleteProfessorSubject,
  useProfessorsByDepartment,
  useSectionSubjects,
  useSections,
  useSubjectsByDepartment,
  useTerms,
  useUpdateAssignment,
  useUpdateAssignmentModality,
  useUpdateDepartmentLoadSubmissionStatus,
} from '../../../hooks/Schedule.hooks';
import { useDepartmentHeadSubmissions } from '../../../hooks/Professor.hooks';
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
import type {
  AutoAssignResult,
  Course,
  CourseAssignmentDetail,
  ProfessorSubject,
  SectionSubject,
} from '../../../types/Types';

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

function defaultHoursForSubject(course?: Course): number {
  if (!course) return 2;
  const totalContact = (course.lec_hours || 0) + (course.lab_hours || 0);
  if (totalContact > 0) return Math.min(6, Math.max(1, totalContact));
  const units = Math.round(Number(course.units));
  if (Number.isFinite(units) && units > 0) return Math.min(6, Math.max(1, units));
  return 2;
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
  const [editingQual, setEditingQual] = useState<ProfessorSubject | null>(null);
  const [editQualProfId, setEditQualProfId] = useState('');
  const [editQualSubjectId, setEditQualSubjectId] = useState('');
  const [loadModalOpen, setLoadModalOpen] = useState(false);
  const [editingLoad, setEditingLoad] = useState<CourseAssignmentDetail | null>(null);
  const [loadProfId, setLoadProfId] = useState('');
  const [hasManualProfPick, setHasManualProfPick] = useState(false);
  const [loadSubjectId, setLoadSubjectId] = useState('');
  const [loadSectionId, setLoadSectionId] = useState('');
  const [loadMode, setLoadMode] = useState<'sync' | 'lab' | 'async'>('sync');
  const [loadDuration, setLoadDuration] = useState(2);
  const [deleteLoadTarget, setDeleteLoadTarget] = useState<{
    id: number;
    label: string;
  } | null>(null);
  const [unassignedModalOpen, setUnassignedModalOpen] = useState(false);
  const [submitConfirmOpen, setSubmitConfirmOpen] = useState(false);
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
  const updateProfSubj = useUpdateProfessorSubject(effectiveDeptId ?? 0);
  const deleteProfSubj = useDeleteProfessorSubject(effectiveDeptId ?? 0);
  const teachingLoadsQuery = useAllAssignments({
    termId: effectiveTermId,
    departmentId: effectiveDeptId,
    enabled: Boolean(effectiveDeptId),
  });
  const sectionsQuery = useSections({ includeInactive: false });
  const sectionSubjectsQuery = useSectionSubjects({ includeInactive: false });
  const allCoursesQuery = useCourses({ includeInactive: false });
  const candidateProfsQuery = useCandidateProfessors({
    departmentId: effectiveDeptId ?? undefined,
    subjectId: loadSubjectId ? Number(loadSubjectId) : undefined,
    termId: effectiveTermId ?? undefined,
    enabled: loadModalOpen && Boolean(loadSubjectId),
  });
  const deptSubmissionsQuery = useDepartmentHeadSubmissions({
    enabled: section === 'loads',
  });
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

  const deptSectionIds = new Set(deptSections.map((sec) => sec.id));
  const seenOfferings = new Set<string>();
  const deptOfferings: SectionSubject[] = [];
  for (const item of sectionSubjectsQuery.data ?? []) {
    if (!deptSectionIds.has(item.section)) continue;
    if (item.term !== null && item.term !== effectiveTermId) continue;
    const key = `${item.section}:${item.subject}`;
    if (seenOfferings.has(key)) continue;
    seenOfferings.add(key);
    deptOfferings.push(item);
  }
  const assignedOfferingKeys = new Set(
    teachingLoads.map((load) => `${load.section}:${load.subject}`)
  );
  const unassignedOfferings = deptOfferings.filter(
    (item) => !assignedOfferingKeys.has(`${item.section}:${item.subject}`)
  );

  const courseById = new Map<number, Course>();
  for (const subj of subjects) {
    courseById.set(subj.id, subj);
  }
  for (const course of allCoursesQuery.data ?? []) {
    courseById.set(course.id, course);
  }

  const deptPreferences = (deptSubmissionsQuery.data ?? [])
    .flatMap((submission) => submission.items.map((item) => item.preference))
    .filter(
      (pref) =>
        pref.status !== 'rejected' &&
        (!effectiveTermId || pref.term === effectiveTermId)
    );

  const rankProfessorsForSubject = (
    subjectId: number | null,
    sectionId: number | null,
    excludeLoadId?: number
  ) => {
    const candidateMap = new Map<number, (typeof professors)[number]>();
    for (const prof of professors) {
      candidateMap.set(prof.id, prof);
    }
    if (subjectId !== null && candidateProfsQuery.data) {
      for (const candidate of candidateProfsQuery.data) {
        candidateMap.set(candidate.id, candidate);
      }
    }
    const candidatePool = Array.from(candidateMap.values());
    const hasOwnQualified =
      subjectId !== null &&
      candidatePool.some(
        (prof) =>
          prof.department === effectiveDeptId &&
          (Boolean(prof.is_qualified_for_subject) ||
            assignments.some(
              (qual) => qual.professor === prof.id && qual.subject === subjectId
            ))
      );
    const isCrossDeptSubject =
      subjectId !== null &&
      candidatePool.some((prof) => Boolean(prof.is_servicing_department)) &&
      !hasOwnQualified;

    return candidatePool
      .map((prof) => {
        const isOwnDept = prof.department === effectiveDeptId;
        const localHours = teachingLoads
          .filter((load) => load.prof === prof.id && load.id !== excludeLoadId)
          .reduce(
            (sum, load) =>
              sum +
              load.meetings.reduce(
                (slotSum, meeting) => slotSum + (meeting.duration_slots || 0),
                0
              ),
            0
          );
        const editingHours =
          editingLoad && editingLoad.prof === prof.id && editingLoad.id === excludeLoadId
            ? editingLoad.meetings.reduce(
                (slotSum, meeting) => slotSum + (meeting.duration_slots || 0),
                0
              )
            : 0;
        const currentHours =
          typeof prof.term_load_hours === 'number'
            ? Math.max(0, prof.term_load_hours - editingHours)
            : localHours;
        const isQualified =
          subjectId !== null &&
          (Boolean(prof.is_qualified_for_subject) ||
            assignments.some(
              (qual) => qual.professor === prof.id && qual.subject === subjectId
            ));
        const isPreferred =
          subjectId !== null &&
          (Boolean(prof.is_preferred_for_subject) ||
            assignments.some(
              (qual) =>
                qual.professor === prof.id &&
                qual.subject === subjectId &&
                qual.is_preferred
            ) ||
            deptPreferences.some(
              (pref) =>
                pref.professor === prof.id &&
                pref.subject === subjectId &&
                (pref.section === null ||
                  sectionId === null ||
                  pref.section === sectionId)
            ));
        const isServicing = !isOwnDept && Boolean(prof.is_servicing_department);
        const tier =
          isQualified && isPreferred
            ? 0
            : isQualified
              ? 1
              : isPreferred
                ? 2
                : isCrossDeptSubject
                  ? isServicing
                    ? 3
                    : 4
                  : isOwnDept
                    ? 3
                    : 4;
        return {
          prof,
          currentHours,
          isQualified,
          isPreferred,
          isServicing,
          isOwnDept,
          tier,
        };
      })
      .sort((a, b) => {
        if (a.tier !== b.tier) return a.tier - b.tier;
        if (!isCrossDeptSubject && a.isOwnDept !== b.isOwnDept) {
          return a.isOwnDept ? -1 : 1;
        }
        if (a.currentHours !== b.currentHours) {
          return a.currentHours - b.currentHours;
        }
        return a.prof.full_name.localeCompare(b.prof.full_name);
      });
  };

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

  const openAddLoadModal = (prefill?: { subjectId?: string; sectionId?: string }) => {
    if (isLoadLocked) return;
    const prefillSubjId = prefill?.subjectId ?? '';
    const prefillSecId = prefill?.sectionId ?? '';
    const subjCourse = prefillSubjId
      ? courseById.get(Number(prefillSubjId))
      : undefined;
    const ranked = prefillSubjId
      ? rankProfessorsForSubject(
          Number(prefillSubjId),
          prefillSecId ? Number(prefillSecId) : null
        )
      : [];
    const topRecommended = ranked.find(
      (entry) => entry.isQualified || entry.isPreferred
    );

    setEditingLoad(null);
    setHasManualProfPick(false);
    setLoadSectionId(prefillSecId);
    setLoadSubjectId(prefillSubjId);
    setLoadProfId(topRecommended ? String(topRecommended.prof.id) : '');
    setLoadMode(
      subjCourse && subjCourse.lab_hours > 0 && subjCourse.lec_hours === 0
        ? 'lab'
        : 'sync'
    );
    setLoadDuration(defaultHoursForSubject(subjCourse));
    setLoadModalOpen(true);
  };

  const openEditLoadModal = (load: CourseAssignmentDetail) => {
    if (isLoadLocked) return;
    const firstSlot = load.meetings[0];
    setEditingLoad(load);
    setHasManualProfPick(true);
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
    const selectedSectionNum = loadSectionId ? Number(loadSectionId) : null;
    const selectedSubjectNum = loadSubjectId ? Number(loadSubjectId) : null;
    const rankedForSave = rankProfessorsForSubject(
      selectedSubjectNum,
      selectedSectionNum,
      editingLoad?.id
    );
    const autoProf =
      !editingLoad && !hasManualProfPick && selectedSubjectNum !== null
        ? rankedForSave.find(
            (entry) =>
              entry.isQualified || entry.isPreferred || entry.isServicing
          )
        : undefined;
    const effectiveProfId =
      loadProfId || (autoProf ? String(autoProf.prof.id) : '');
    if (!effectiveProfId || !loadSubjectId || !loadSectionId) {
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
            prof: Number(effectiveProfId),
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
          teacher: Number(effectiveProfId),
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
    if (!effectiveDeptId || isLoadLocked) return;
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
    if (!deleteTarget || !effectiveDeptId || isLoadLocked) return;

    try {
      await deleteProfSubj.mutateAsync(deleteTarget.id);
      toast.addToast({ type: 'success', title: 'Assignment deleted.' });
    } catch {
      toast.addToast({ type: 'error', title: 'Failed to delete assignment.' });
    }
    setDeleteTarget(null);
  };

  const openEditQualModal = (qual: ProfessorSubject) => {
    if (isLoadLocked) return;
    setEditingQual(qual);
    setEditQualProfId(String(qual.professor));
    setEditQualSubjectId(String(qual.subject));
  };

  const handleSaveQualEdit = async () => {
    if (isLoadLocked) return;
    if (!editingQual || !editQualProfId || !editQualSubjectId) {
      toast.addToast({
        type: 'warning',
        title: 'Select both a professor and a subject.',
      });
      return;
    }
    try {
      await updateProfSubj.mutateAsync({
        assignmentId: editingQual.id,
        payload: {
          professor_id: Number(editQualProfId),
          subject_id: Number(editQualSubjectId),
        },
      });
      toast.addToast({ type: 'success', title: 'Qualification updated.' });
      setEditingQual(null);
    } catch (error) {
      toast.addToast({
        type: 'error',
        title: 'Failed to update qualification.',
        description: apiErrorMessage(error) || undefined,
      });
    }
  };

  const canSubmit =
    Boolean(effectiveDeptId) &&
    !isLoadingProfessors &&
    !isLoadingSubjects &&
    professors.length > 0 &&
    subjects.length > 0;

  if (departments.isLoading) {
    return (
      <Card className='rounded-2xl'>
        <CardBody className='flex flex-col items-center gap-3 py-14'>
          <div className='h-8 w-8 animate-spin rounded-full border-2 border-border border-t-apple-green-600' />
          <p className='text-body-sm text-text-secondary'>Loading departments…</p>
        </CardBody>
      </Card>
    );
  }

  if (departments.isError) {
    return (
      <Alert className='rounded-xl' tone='danger' title='Unable to load departments'>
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

      {isLoadLocked && (
        <Alert
          className='rounded-xl'
          tone={loadStatus === 'locked' ? 'warning' : 'info'}
          title={
            loadStatus === 'locked'
              ? 'Teaching loads locked by Registrar'
              : 'Teaching loads submitted — read-only while under Registrar review'
          }
          action={
            loadStatus === 'submitted' ? (
              <Button
                size='sm'
                variant='secondary'
                className='rounded-lg'
                icon={<Unlock size={14} aria-hidden='true' />}
                loading={updateSubmissionStatus.isPending}
                onClick={() => handleSubmissionAction('reopen')}
              >
                Reopen for Editing
              </Button>
            ) : undefined
          }
        >
          {loadStatus === 'locked'
            ? 'Add, Auto-Assign, Edit, and Delete controls on both Teaching Loads and Subject Qualifications are disabled while locked. Ask the Registrar to unlock if changes are needed.'
            : 'Add, Auto-Assign, Edit, and Delete controls on both Teaching Loads and Subject Qualifications are disabled while your submission is under Registrar review. Reopen for editing if you need to make changes.'}
        </Alert>
      )}

      {showLoads && (
        <>
          <Card className='rounded-2xl'>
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
                onClick={() => openAddLoadModal()}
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

          <div className='flex flex-col gap-3 rounded-xl border border-border bg-surface-secondary px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between'>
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
                  onClick={() => {
                    if (unassignedOfferings.length > 0) {
                      setSubmitConfirmOpen(true);
                      return;
                    }
                    handleSubmissionAction('submit');
                  }}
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

          {deptOfferings.length > 0 && (
            <div
              className={
                unassignedOfferings.length === 0
                  ? 'flex flex-wrap items-center justify-between gap-2 rounded-xl border border-success-border bg-success-soft px-3.5 py-2.5 text-success'
                  : 'flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning-border bg-warning-soft px-3.5 py-2.5 text-warning'
              }
            >
              <div className='flex flex-wrap items-center gap-2'>
                {unassignedOfferings.length === 0 ? (
                  <>
                    <CheckCircle2 size={16} className='shrink-0' aria-hidden='true' />
                    <Badge tone='success' size='sm'>
                      Complete
                    </Badge>
                    <span className='text-body-sm font-medium'>
                      All {deptOfferings.length} section offerings assigned
                    </span>
                  </>
                ) : (
                  <>
                    <AlertTriangle size={16} className='shrink-0' aria-hidden='true' />
                    <Badge tone='warning' size='sm'>
                      {unassignedOfferings.length} unassigned
                    </Badge>
                    <span className='text-body-sm font-medium'>
                      {unassignedOfferings.length} of {deptOfferings.length} section offerings still unassigned
                    </span>
                  </>
                )}
              </div>
              {unassignedOfferings.length > 0 && (
                <div className='flex flex-wrap items-center gap-2'>
                  <Button
                    variant='secondary'
                    size='sm'
                    onClick={() => setUnassignedModalOpen(true)}
                  >
                    View unassigned
                  </Button>
                  <Button
                    size='sm'
                    disabled={!effectiveTermId || !effectiveDeptId || isLoadLocked}
                    loading={autoAssign.isPending}
                    onClick={() => setAutoAssignConfirmOpen(true)}
                    icon={<Zap size={14} aria-hidden='true' />}
                  >
                    Auto-assign
                  </Button>
                </div>
              )}
            </div>
          )}
        </CardBody>
      </Card>

      {autoAssignSummary && (
        <Alert className='rounded-xl' tone='success' title='Auto-assign summary'>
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
        <Alert className='rounded-xl' tone='danger' title='Unable to load teaching loads'>
          Refresh the page or try again later.
        </Alert>
      )}
        </>
      )}

      {showQualifications && (
        <>
          <Alert className='rounded-xl' tone='info' title='About subject qualifications'>
            Qualifications define which subjects a professor is eligible to teach.
            Actual section assignments for the term are managed in Teaching Loads.
          </Alert>

          <div className='grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]'>
            <Card className='flex min-w-0 flex-col rounded-2xl'>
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
            <div className='hidden p-4 pt-3 md:block'>
              <TableContainer className='max-h-[28rem] overflow-y-auto rounded-xl border border-border'>
                <Table aria-label='Current professor assignments'>
                  <THead>
                    <TR>
                      <TH className='sticky top-0 z-10 bg-surface-tertiary'>Professor</TH>
                      <TH className='sticky top-0 z-10 bg-surface-tertiary'>Subject</TH>
                      <TH className='sticky top-0 z-10 w-24 bg-surface-tertiary text-right'>Actions</TH>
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
                          <div className='flex items-center justify-end gap-1.5'>
                            <button
                              type='button'
                              disabled={isLoadLocked}
                              title={`Edit qualification for ${assignment.professor_name}`}
                              aria-label={`Edit qualification for ${assignment.professor_name}`}
                              onClick={() => openEditQualModal(assignment)}
                              className='inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-surface-secondary text-text-secondary transition hover:bg-apple-green-50 hover:text-apple-green-700 disabled:cursor-not-allowed disabled:opacity-45'
                            >
                              <Pencil size={15} aria-hidden='true' />
                            </button>
                            <button
                              type='button'
                              disabled={isLoadLocked}
                              title={`Delete assignment for ${assignment.professor_name}`}
                              aria-label={`Delete assignment for ${assignment.professor_name}`}
                              onClick={() =>
                                setDeleteTarget({
                                  id: assignment.id,
                                  label: `${assignment.professor_name} · ${assignment.subject_code}`,
                                })
                              }
                              className='inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-surface-secondary text-text-secondary transition hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-45'
                            >
                              <Trash2 size={15} aria-hidden='true' />
                            </button>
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
                  className='rounded-xl border border-border bg-surface p-3'
                >
                  <p className='truncate text-body-sm font-medium text-text-primary'>
                    {assignment.professor_name}
                  </p>
                  <p className='mt-0.5 truncate text-caption text-text-secondary'>
                    {assignment.subject_code} · {assignment.subject_title}
                  </p>
                  <div className='mt-3 flex gap-2'>
                    <Button
                      variant='secondary'
                      size='sm'
                      className='flex-1'
                      disabled={isLoadLocked}
                      icon={<Pencil size={14} aria-hidden='true' />}
                      onClick={() => openEditQualModal(assignment)}
                    >
                      Edit
                    </Button>
                    <Button
                      variant='danger'
                      size='sm'
                      className='flex-1'
                      disabled={isLoadLocked}
                      icon={<Trash2 size={14} aria-hidden='true' />}
                      onClick={() =>
                        setDeleteTarget({
                          id: assignment.id,
                          label: `${assignment.professor_name} · ${assignment.subject_code}`,
                        })
                      }
                    >
                      Delete
                    </Button>
                  </div>
                </div>
              ))}
            </div>
            </>
          )}
        </Card>

        <Card className='h-fit rounded-2xl'>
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
                disabled={isLoadLocked || isLoadingProfessors || professors.length === 0}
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
                  disabled={isLoadLocked || isLoadingSubjects || subjects.length === 0}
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
                disabled={!canSubmit || isLoadLocked}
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
        <Card className='rounded-2xl'>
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
          <div className='hidden p-4 pt-3 md:block'>
          <TableContainer className='max-h-[32rem] overflow-y-auto rounded-xl border border-border'>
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
                      <TD className='max-w-xs'>
                        <div className='font-medium text-text-primary'>
                          {load.subject_label}
                        </div>
                        {load.subject_description?.trim() && (
                          <p className='mt-0.5 line-clamp-1 text-xs text-text-tertiary'>
                            {load.subject_description.trim()}
                          </p>
                        )}
                      </TD>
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

          <div className='space-y-2.5 px-4 pb-4 md:hidden'>
            {teachingLoads.map((load) => {
              const isAsync = load.meetings.some(
                (meeting) => meeting.mode === 'async'
              );
              return (
                <div
                  key={load.id}
                  className='rounded-xl border border-border bg-surface p-3.5'
                >
                  <p className='break-words text-body-sm font-medium text-text-primary'>
                    {load.prof_name}
                  </p>
                  <p className='mt-0.5 break-words text-caption text-text-secondary'>
                    {load.subject_label}
                  </p>
                  {load.subject_description?.trim() && (
                    <p className='mt-0.5 line-clamp-1 text-xs text-text-tertiary'>
                      {load.subject_description.trim()}
                    </p>
                  )}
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

      <ConfirmDialog
        isOpen={submitConfirmOpen}
        onCancel={() => setSubmitConfirmOpen(false)}
        title='Unassigned curriculum offerings remain'
        message={`${unassignedOfferings.length} of ${deptOfferings.length} section offerings still have no assigned professor for this term. Submit teaching loads to the Registrar anyway?`}
        onConfirm={() => {
          setSubmitConfirmOpen(false);
          handleSubmissionAction('submit');
        }}
        confirmText='Submit anyway'
        cancelText='Review unassigned'
      />

      <Modal
        open={unassignedModalOpen}
        onClose={() => setUnassignedModalOpen(false)}
        title='Unassigned curriculum offerings'
        description={`${unassignedOfferings.length} of ${deptOfferings.length} section offerings do not yet have a teaching load for ${terms.find((term) => term.id === effectiveTermId)?.name ?? 'the selected term'}.`}
        size='lg'
        footer={
          <>
            <Button
              variant='secondary'
              size='sm'
              onClick={() => setUnassignedModalOpen(false)}
            >
              Close
            </Button>
            {unassignedOfferings.length > 0 && !isLoadLocked && (
              <Button
                size='sm'
                onClick={() => {
                  setUnassignedModalOpen(false);
                  setAutoAssignConfirmOpen(true);
                }}
                icon={<Zap size={14} aria-hidden='true' />}
              >
                Auto-Assign All
              </Button>
            )}
          </>
        }
      >
        {unassignedOfferings.length === 0 ? (
          <p className='text-body-sm text-text-secondary'>
            All curriculum offerings for this term are assigned.
          </p>
        ) : (
          <TableContainer className='max-h-80 overflow-y-auto rounded-xl border border-border'>
            <Table aria-label='Unassigned curriculum offerings'>
              <THead>
                <TR className='hover:bg-transparent'>
                  <TH className='sticky top-0 z-10 bg-surface-tertiary'>Subject</TH>
                  <TH className='sticky top-0 z-10 bg-surface-tertiary'>Section</TH>
                  <TH className='sticky top-0 z-10 bg-surface-tertiary text-right'>
                    Action
                  </TH>
                </TR>
              </THead>
              <TBody>
                {unassignedOfferings.map((offering) => (
                  <TR key={offering.id}>
                    <TD>
                      <div className='font-medium text-text-primary'>
                        {offering.subject_code}
                      </div>
                      <div className='text-caption text-text-tertiary'>
                        {offering.subject_title}
                      </div>
                    </TD>
                    <TD className='whitespace-nowrap text-body-sm text-text-secondary'>
                      {offering.section_name}
                    </TD>
                    <TD className='text-right'>
                      <Button
                        size='sm'
                        variant='secondary'
                        disabled={isLoadLocked}
                        onClick={() => {
                          setUnassignedModalOpen(false);
                          openAddLoadModal({
                            subjectId: String(offering.subject),
                            sectionId: String(offering.section),
                          });
                        }}
                      >
                        Assign
                      </Button>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </TableContainer>
        )}
      </Modal>

      <Modal
        open={loadModalOpen}
        onClose={() => {
          if (!createLoad.isPending && !updateLoad.isPending) {
            setLoadModalOpen(false);
          }
        }}
        title={editingLoad ? 'Edit teaching load' : 'Add teaching load'}
        description={`Assign a ${currentDept?.name ?? 'department'} faculty member to a subject and section.`}
        size='lg'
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
        {(() => {
          const selectedSectionNum = loadSectionId ? Number(loadSectionId) : null;
          const selectedSubjectNum = loadSubjectId ? Number(loadSubjectId) : null;
          const sectionCurriculumMap = new Map<number, SectionSubject>();
          if (selectedSectionNum !== null) {
            for (const row of sectionSubjectsQuery.data ?? []) {
              if (row.section !== selectedSectionNum) continue;
              if (row.term !== null && row.term !== effectiveTermId) continue;
              if (!sectionCurriculumMap.has(row.subject)) {
                sectionCurriculumMap.set(row.subject, row);
              }
            }
          }
          const sectionCurriculumRows = Array.from(sectionCurriculumMap.values());
          const sectionHasCurriculum =
            selectedSectionNum !== null && sectionCurriculumRows.length > 0;
          const alreadyAssignedSubjects = new Set(
            selectedSectionNum !== null
              ? teachingLoads
                  .filter(
                    (load) =>
                      load.section === selectedSectionNum &&
                      load.id !== editingLoad?.id
                  )
                  .map((load) => load.subject)
              : []
          );

          const modalSubjectOptions: Array<{
            id: number;
            code: string;
            title: string;
            description?: string;
          }> = sectionHasCurriculum
            ? sectionCurriculumRows
                .filter(
                  (row) =>
                    !alreadyAssignedSubjects.has(row.subject) ||
                    row.subject === editingLoad?.subject ||
                    row.subject === selectedSubjectNum
                )
                .map((row) => {
                  const course = courseById.get(row.subject);
                  return {
                    id: row.subject,
                    code: course?.code ?? row.subject_code,
                    title: course?.title ?? row.subject_title,
                    description: course?.description,
                  };
                })
            : subjects
                .filter(
                  (subj) =>
                    !alreadyAssignedSubjects.has(subj.id) ||
                    subj.id === editingLoad?.subject ||
                    subj.id === selectedSubjectNum
                )
                .map((subj) => ({
                  id: subj.id,
                  code: subj.code,
                  title: subj.title,
                  description: subj.description,
                }));

          if (
            selectedSubjectNum !== null &&
            !modalSubjectOptions.some((opt) => opt.id === selectedSubjectNum)
          ) {
            const extra = courseById.get(selectedSubjectNum);
            if (extra) {
              modalSubjectOptions.unshift({
                id: extra.id,
                code: extra.code,
                title: extra.title,
                description: extra.description,
              });
            }
          }

          const rankedProfessors = rankProfessorsForSubject(
            selectedSubjectNum,
            selectedSectionNum,
            editingLoad?.id
          );
          const recommendedProfessors = rankedProfessors
            .filter(
              (entry) =>
                entry.isQualified || entry.isPreferred || entry.isServicing
            )
            .slice(0, 5);
          const resolvedLoadProfId =
            loadProfId ||
            (!editingLoad &&
            !hasManualProfPick &&
            selectedSubjectNum !== null &&
            recommendedProfessors[0]
              ? String(recommendedProfessors[0].prof.id)
              : '');
          const selectedLoadDesc =
            modalSubjectOptions
              .find((subj) => subj.id === selectedSubjectNum)
              ?.description?.trim() ??
            courseById.get(selectedSubjectNum ?? -1)?.description?.trim();

          return (
            <div className='space-y-4'>
              <SelectField
                id='load-section'
                label='Section'
                value={loadSectionId}
                onChange={(e) => {
                  const nextSecId = e.target.value;
                  setLoadSectionId(nextSecId);
                  if (!nextSecId || !loadSubjectId) return;
                  const nextSecNum = Number(nextSecId);
                  const nextSubjNum = Number(loadSubjectId);
                  const nextCurr = (sectionSubjectsQuery.data ?? []).filter(
                    (row) =>
                      row.section === nextSecNum &&
                      (row.term === null || row.term === effectiveTermId)
                  );
                  const alreadyInNext = teachingLoads.some(
                    (load) =>
                      load.section === nextSecNum &&
                      load.subject === nextSubjNum &&
                      load.id !== editingLoad?.id
                  );
                  const notInCurr =
                    nextCurr.length > 0 &&
                    !nextCurr.some((row) => row.subject === nextSubjNum);
                  if (alreadyInNext || notInCurr) {
                    setLoadSubjectId('');
                  }
                }}
                hint={
                  selectedSectionNum !== null && !sectionHasCurriculum
                    ? 'No curriculum rows configured for this section — showing department subjects.'
                    : undefined
                }
                required
              >
                <option value=''>Select section…</option>
                {deptSections.map((sec) => (
                  <option key={sec.id} value={String(sec.id)}>
                    {sec.name} (cap {sec.headcount})
                  </option>
                ))}
              </SelectField>

              <div>
                <SelectField
                  id='load-subject'
                  label='Subject'
                  value={loadSubjectId}
                  onChange={(e) => {
                    const nextSubjId = e.target.value;
                    setLoadSubjectId(nextSubjId);
                    if (!editingLoad && nextSubjId) {
                      const nextSubjNum = Number(nextSubjId);
                      const course = courseById.get(nextSubjNum);
                      setLoadDuration(defaultHoursForSubject(course));
                      setLoadMode(
                        course && course.lab_hours > 0 && course.lec_hours === 0
                          ? 'lab'
                          : 'sync'
                      );
                      setHasManualProfPick(false);
                      setLoadProfId('');
                    }
                  }}
                  required
                >
                  <option value=''>Select subject…</option>
                  {modalSubjectOptions.map((subj) => (
                    <option key={subj.id} value={String(subj.id)}>
                      {subj.code} – {subj.title}
                    </option>
                  ))}
                </SelectField>
                {selectedLoadDesc && (
                  <p className='mt-1.5 text-caption text-text-secondary'>
                    {selectedLoadDesc}
                  </p>
                )}
              </div>

              <div className='space-y-2'>
                <SelectField
                  id='load-prof'
                  label='Professor'
                  value={resolvedLoadProfId}
                  onChange={(e) => {
                    setLoadProfId(e.target.value);
                    setHasManualProfPick(Boolean(e.target.value));
                  }}
                  hint={
                    candidateProfsQuery.isFetching
                      ? 'Loading department & servicing faculty candidates…'
                      : undefined
                  }
                  required
                >
                  <option value=''>Select professor…</option>
                  {rankedProfessors.map(
                    ({
                      prof,
                      currentHours,
                      isQualified,
                      isPreferred,
                      isOwnDept,
                    }) => {
                      const tags: string[] = [];
                      if (!isOwnDept && prof.department_name) {
                        tags.push(prof.department_name);
                      }
                      if (isQualified) tags.push('Qualified');
                      if (isPreferred) tags.push('Preferred');
                      return (
                        <option key={prof.id} value={String(prof.id)}>
                          {prof.full_name}
                          {tags.length > 0 ? ` · ${tags.join(' · ')}` : ''} ({currentHours}h load)
                        </option>
                      );
                    }
                  )}
                </SelectField>

                {selectedSubjectNum !== null &&
                  (recommendedProfessors.length > 0 ? (
                    <div className='rounded-xl border border-border bg-surface-secondary/70 p-2.5'>
                      <p className='text-caption font-medium text-text-secondary'>
                        Recommended for this subject
                      </p>
                      <div className='mt-2 max-h-48 space-y-1.5 overflow-y-auto'>
                        {recommendedProfessors.map(
                          ({
                            prof,
                            currentHours,
                            isQualified,
                            isPreferred,
                            isServicing,
                            isOwnDept,
                          }) => {
                            const selected = resolvedLoadProfId === String(prof.id);
                            return (
                              <button
                                key={prof.id}
                                type='button'
                                onClick={() => {
                                  setLoadProfId(String(prof.id));
                                  setHasManualProfPick(true);
                                }}
                                className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left transition ${
                                  selected
                                    ? 'border-apple-green-600 bg-apple-green-50 ring-1 ring-apple-green-200'
                                    : 'border-border bg-surface hover:border-apple-green-400 hover:bg-apple-green-50/40'
                                }`}
                              >
                                <div className='min-w-0'>
                                  <p className='truncate text-body-sm font-medium text-text-primary'>
                                    {prof.full_name}
                                  </p>
                                  <p className='truncate text-xs text-text-tertiary'>
                                    {prof.department_name ||
                                      currentDept?.name ||
                                      'Department faculty'}
                                  </p>
                                </div>
                                <div className='flex shrink-0 items-center gap-1.5'>
                                  {isQualified && (
                                    <Badge tone='success' size='sm'>
                                      Qualified
                                    </Badge>
                                  )}
                                  {isPreferred && (
                                    <Badge tone='info' size='sm'>
                                      Preferred
                                    </Badge>
                                  )}
                                  {!isOwnDept && isServicing && !isQualified && (
                                    <Badge tone='warning' size='sm'>
                                      Servicing
                                    </Badge>
                                  )}
                                  <Badge tone='neutral' size='sm'>
                                    {currentHours}h load
                                  </Badge>
                                </div>
                              </button>
                            );
                          }
                        )}
                      </div>
                    </div>
                  ) : (
                    !candidateProfsQuery.isFetching && (
                      <p className='text-caption text-text-tertiary'>
                        No professors are marked qualified or preferred for this subject yet.
                      </p>
                    )
                  ))}
              </div>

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
                  onChange={(e) =>
                    setLoadDuration(Math.max(1, Number(e.target.value) || 1))
                  }
                />
              </div>
            </div>
          );
        })()}
      </Modal>

      <Modal
        open={Boolean(editingQual)}
        onClose={() => {
          if (!updateProfSubj.isPending) setEditingQual(null);
        }}
        title='Edit qualification'
        description='Update the qualified professor or subject for this record.'
        size='md'
        footer={
          <>
            <Button
              variant='secondary'
              onClick={() => setEditingQual(null)}
              disabled={updateProfSubj.isPending}
            >
              Cancel
            </Button>
            <Button
              onClick={handleSaveQualEdit}
              loading={updateProfSubj.isPending}
            >
              Save changes
            </Button>
          </>
        }
      >
        <div className='space-y-4'>
          <SelectField
            id='edit-qual-prof'
            label='Professor'
            value={editQualProfId}
            onChange={(e) => setEditQualProfId(e.target.value)}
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
              id='edit-qual-subject'
              label='Subject'
              value={editQualSubjectId}
              onChange={(e) => setEditQualSubjectId(e.target.value)}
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
              const selectedEditDesc = subjects
                .find((subj) => String(subj.id) === editQualSubjectId)
                ?.description?.trim();
              return selectedEditDesc ? (
                <p className='mt-1.5 text-caption text-text-secondary'>
                  {selectedEditDesc}
                </p>
              ) : null;
            })()}
          </div>
        </div>
      </Modal>
    </section>
  );
}
