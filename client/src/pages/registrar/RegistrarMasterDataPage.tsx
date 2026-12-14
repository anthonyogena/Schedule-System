// pages/registrar/RegistrarMasterDataPage.tsx
// Unified master data management for the registrar: Professors, Rooms,
// Courses (Subjects) and Sections. Each tab is a searchable table with Add /
// Edit / Delete via SlideOverDrawer and ConfirmDialog.
import { useId, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Trash2, Edit2, Pencil, Search, X as XIcon, Mail, Lock, Building2, Clock, Timer, Link2, CheckCircle2 } from 'lucide-react';
import {
  useCourses,
  useDepartments,
  useRooms,
  useSections,
  useTeachers,
  useProfessorsByDepartment,
  useTerms,
  useCreateDepartment,
  useUpdateDepartment,
  useDeleteDepartment,
  useCreateRoom,
  useUpdateRoom,
  useDeleteRoom,
  useCreateSubject,
  useUpdateSubject,
  useDeleteSubject,
  useCreateSection,
  useUpdateSection,
  useDeleteSection,
  useCreateProfessor,
  useUpdateProfessor,
  useDeleteProfessor,
  useCreateTerm,
  useUpdateTerm,
  useActivateTerm,
  useDeleteTerm,
  useSectionSubjects,
  useCreateSectionSubject,
  useUpdateSectionSubject,
  useDeleteSectionSubject,
} from '../../hooks/Schedule.hooks';
import { useAllAssignments, useAllSchedules } from '../../hooks/Registrar.hooks';
import { ConfirmDialog } from '../../components/shared/ConfirmDialog';
import { DesktopRecommendedBanner } from '../../components/shared/DesktopRecommendedBanner';
import { Button, Modal, PasswordInput, Select, SelectField, TextField } from '../../components/ui';
import { useToast } from '../../hooks/useToast';
import { scheduleService } from '../../services/Schedule.service';
import { apiErrorMessage } from '../../services/http';
import type {
  Course,
  CoursePrerequisite,
  Department,
  Room,
  Section,
  TeacherListItem,
} from '../../types/Types';

function DepartmentHeadSelect({
  departmentId,
  value,
  onChange,
  label,
  disabled = false,
}: {
  departmentId: number;
  value: number | null;
  onChange: (headId: string) => void;
  label: string;
  disabled?: boolean;
}) {
  const { data } = useProfessorsByDepartment({ departmentId });
  const professors = (data ?? []).filter(
    (professor) => professor.is_active !== false
  );

  return (
    <Select
      value={value ?? ''}
      onValueChange={onChange}
      aria-label={label}
      disabled={disabled}
      className='h-8 w-full min-w-36 px-2 text-xs'
    >
      {professors.length === 0 ? (
        <option value='' disabled>
          No active professors
        </option>
      ) : (
        <>
          <option value=''>Unassign</option>
          {professors.map((professor) => (
            <option key={professor.id} value={professor.user_id}>
              {professor.full_name || professor.username}
            </option>
          ))}
        </>
      )}
    </Select>
  );
}

type Tab =
  | 'Departments'
  | 'Professors'
  | 'Rooms'
  | 'Subjects'
  | 'Sections'
  | 'Curriculum'
  | 'Academic Terms';

const TAB_SLUGS: Record<Tab, string> = {
  Departments: 'departments',
  Professors: 'professors',
  Rooms: 'rooms',
  Subjects: 'subjects',
  Sections: 'sections',
  Curriculum: 'curriculum',
  'Academic Terms': 'terms',
};

// "Curriculum" keeps its noun; the other tabs are pluralised.
function tabNoun(tab: Tab): string {
  return tab === 'Curriculum' ? 'Curriculum' : tab.slice(0, -1);
}

function tabFromSlug(value: string | null): Tab | null {
  const slug = (value ?? '').toLowerCase();
  const match = (Object.keys(TAB_SLUGS) as Tab[]).find(
    (tab) => TAB_SLUGS[tab] === slug
  );
  return match ?? null;
}

function formatSchoolYearInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 4) return digits;
  return `${digits.slice(0, 4)}-${digits.slice(4)}`;
}

function parseSchoolYear(value: string): { startYear: number; endYear: number } | null {
  const match = value.trim().match(/^(\d{4})-(\d{4})$/);
  if (!match) return null;
  const startYear = Number(match[1]);
  const endYear = Number(match[2]);
  if (startYear < 2000 || startYear > 2100 || endYear !== startYear + 1) {
    return null;
  }
  return { startYear, endYear };
}

export default function RegistrarMasterDataPage() {
  const drawerFormId = useId();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  // Tab is derived from the URL; selecting a tab only updates the param.
  const tab: Tab = tabFromSlug(tabParam) ?? 'Professors';

  const selectTab = (next: Tab) => {
    setStatusFilter('all');
    setSearchParams({ tab: TAB_SLUGS[next] });
  };
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [selectedPrereqIds, setSelectedPrereqIds] = useState<number[]>([]);
  const [modalIsActive, setModalIsActive] = useState(true);
  const [subjectHasLab, setSubjectHasLab] = useState(false);
  const [subjectLabHours, setSubjectLabHours] = useState('0');
  const currentYear = new Date().getFullYear();
  const [termYearInput, setTermYearInput] = useState<string>(
    `${currentYear}-${currentYear + 1}`
  );
  const [termStartDate, setTermStartDate] = useState('');
  const [termEndDate, setTermEndDate] = useState('');
  const [drawer, setDrawer] = useState<{
    open: boolean;
    mode: 'add' | 'edit';
    tab: Tab;
    item: Record<string, unknown> | null;
  }>({ open: false, mode: 'add', tab: 'Professors', item: null });
  const [deleteTarget, setDeleteTarget] = useState<{
    tab: Tab;
    id: number;
    label: string;
  } | null>(null);
  const [setupLinkFallback, setSetupLinkFallback] = useState<{
    name: string;
    url: string;
  } | null>(null);
  const [setupLinkPendingId, setSetupLinkPendingId] = useState<number | null>(
    null
  );
  const toast = useToast();

  const departments = useDepartments();
  const teachers = useTeachers({ includeAll: true });
  const rooms = useRooms({ includeInactive: true });
  const courses = useCourses({ includeInactive: true });
  const sections = useSections({ includeInactive: true });
  const terms = useTerms();
  const sectionSubjects = useSectionSubjects({ includeInactive: true });
  const allAssignmentsQuery = useAllAssignments({ enabled: true });
  const allSchedulesQuery = useAllSchedules({ enabled: true });

  const createDepartment = useCreateDepartment();
  const updateDepartment = useUpdateDepartment();
  const deleteDepartment = useDeleteDepartment();
  const createRoom = useCreateRoom();
  const updateRoom = useUpdateRoom();
  const deleteRoom = useDeleteRoom();
  const createSubject = useCreateSubject();
  const updateSubject = useUpdateSubject();
  const deleteSubject = useDeleteSubject();
  const createSection = useCreateSection();
  const updateSection = useUpdateSection();
  const deleteSection = useDeleteSection();
  const createProfessor = useCreateProfessor();
  const updateProfessor = useUpdateProfessor();
  const deleteProfessor = useDeleteProfessor();
  const createTerm = useCreateTerm();
  const updateTerm = useUpdateTerm();
  const activateTerm = useActivateTerm();
  const deleteTerm = useDeleteTerm();
  const createCurriculum = useCreateSectionSubject();
  const updateCurriculum = useUpdateSectionSubject();
  const deleteCurriculum = useDeleteSectionSubject();

  const isSavingDrawer =
    createRoom.isPending ||
    updateRoom.isPending ||
    createSubject.isPending ||
    updateSubject.isPending ||
    createSection.isPending ||
    updateSection.isPending ||
    createProfessor.isPending ||
    updateProfessor.isPending ||
    createDepartment.isPending ||
    updateDepartment.isPending ||
    createTerm.isPending ||
    updateTerm.isPending ||
    createCurriculum.isPending ||
    updateCurriculum.isPending;

  // ---------- derived data ----------
  const profList: TeacherListItem[] = teachers.data ?? [];
  const roomList: Room[] = rooms.data ?? [];
  const courseList: Course[] = courses.data ?? [];
  const sectionList: Section[] = sections.data ?? [];
  const deptList: Department[] = departments.data ?? [];
  const termList = terms.data ?? [];
  const curriculumList = sectionSubjects.data ?? [];
  const activeTerm = termList.find((term) => term.is_active);
  const activeTermAssignments = (allAssignmentsQuery.data ?? []).filter(
    (assignment) => !activeTerm || assignment.term === activeTerm.id
  );
  const activeTermSchedules = allSchedulesQuery.data ?? [];

  const matchesStatus = (isActive?: boolean) => {
    if (statusFilter === 'active') return isActive !== false;
    if (statusFilter === 'inactive') return isActive === false;
    return true;
  };
  const hasStatusFilter = tab === 'Rooms';
  const statusLabel = (rowTab: Tab, active?: boolean) => {
    const isRowActive = active !== false;
    if (rowTab === 'Rooms') {
      return isRowActive ? 'Available' : 'Unavailable';
    }
    if (rowTab === 'Subjects' || rowTab === 'Sections' || rowTab === 'Curriculum') {
      return isRowActive ? 'Active / Offered' : 'Inactive / Not Offered';
    }
    return isRowActive ? 'Active' : 'Inactive';
  };

  const rows = (
    tab === 'Departments'
      ? deptList.filter((department) =>
          (department.name || '')
            .toLowerCase()
            .includes(search.toLowerCase())
        )
      : tab === 'Professors'
        ? profList.filter((p) =>
            (p.full_name || p.username || '')
              .toLowerCase()
              .includes(search.toLowerCase())
          )
        : tab === 'Rooms'
          ? roomList.filter(
              (r) =>
                matchesStatus(r.is_active) &&
                (r.name || '').toLowerCase().includes(search.toLowerCase())
            )
          : tab === 'Subjects'
            ? courseList.filter(
                (c) =>
                  (c.code || '')
                    .toLowerCase()
                    .includes(search.toLowerCase()) ||
                  (c.title || '').toLowerCase().includes(search.toLowerCase())
              )
            : tab === 'Sections'
              ? sectionList.filter((s) =>
                  (s.name || '').toLowerCase().includes(search.toLowerCase())
                )
              : tab === 'Curriculum'
                ? curriculumList.filter((c) =>
                    `${c.section_name} ${c.subject_code} ${c.subject_title}`
                      .toLowerCase()
                      .includes(search.toLowerCase())
                  )
                : termList.filter((t) =>
                    (t.name || '').toLowerCase().includes(search.toLowerCase())
                  )
  ) as unknown as Record<string, unknown>[];

  const deleteTargetFor = (row: Record<string, unknown>) => ({
    tab,
    id: Number(String(row.id ?? '')),
    label:
      tab === 'Departments'
        ? String(row.name ?? '')
        : tab === 'Professors'
          ? String(row.full_name ?? '')
          : tab === 'Rooms'
            ? String(row.name ?? '')
            : tab === 'Subjects'
              ? String(row.code ?? '')
              : tab === 'Curriculum'
                ? `${row.section_name} – ${row.subject_code}`
                : String(row.name ?? ''),
  });

  const cardFields = (row: Record<string, unknown>): [string, string][] => {
    switch (tab) {
      case 'Departments':
        return [['Head', String(row.head_name || '—')]];
      case 'Professors':
        return [
          ['Email', String(row.email ?? '—')],
          [
            'Role',
            row.is_staff
              ? 'Registrar'
              : row.is_department_head
                ? 'Dept Head'
                : 'Professor',
          ],
          ['Department', String(row.department_name ?? '—')],
          ['Max daily', String(row.max_daily_hours ?? '—')],
          ['Max consecutive', String(row.max_consecutive ?? '—')],
        ];
      case 'Rooms':
        return [
          ['Capacity', String(row.capacity ?? '—')],
          ['Type', String(row.room_type_display ?? row.room_type ?? '—')],
          ['Department', String(row.department_name ?? '—')],
          ['Building', String(row.building ?? '—')],
          ['Availability', statusLabel('Rooms', row.is_active as boolean | undefined)],
        ];
      case 'Subjects': {
        const prereqs = (row.prerequisites as CoursePrerequisite[] | undefined) ?? [];
        return [
          ['Title', String(row.title ?? '—')],
          ['Description', String(row.description || '—')],
          ['Prerequisites', prereqs.length ? prereqs.map((p) => p.code).join(', ') : '—'],
          ['Units', String(row.units ?? '—')],
          ['Semester', String(row.semester_display ?? row.semester ?? 'Any')],
          ['Lec hours', String(row.lec_hours ?? '—')],
          ['Lab hours', String(row.lab_hours ?? '—')],
        ];
      }
      case 'Sections':
        return [
          ['Headcount', String(row.headcount ?? '—')],
          ['Program', String(row.program ?? '—')],
          ['Year level', String(row.year_level ?? '—')],
          [
            'Term',
            termList.find((term) => term.id === Number(row.term))?.name ??
              String(row.term ?? '—'),
          ],
        ];
      case 'Curriculum':
        return [
          ['Section', String(row.section_name ?? '—')],
          [
            'Subject',
            `${row.subject_code ?? ''} — ${row.subject_title ?? ''}`,
          ],
          [
            'Term',
            termList.find((term) => term.id === Number(row.term))?.name ??
              'All terms',
          ],
        ];
      default: {
        const yearNum = Number(row.year);
        return [
          [
            'Academic Year',
            Number.isFinite(yearNum) && yearNum > 0
              ? `AY ${yearNum}–${yearNum + 1}`
              : '—',
          ],
          ['Semester', String(row.term_type ?? row.semester ?? '—')],
          ['Start', String(row.start_date ?? '—')],
          ['End', String(row.end_date ?? '—')],
          ['Status', row.is_active ? 'Active' : 'Inactive'],
        ];
      }
    }
  };

  const parsedSchoolYear = parseSchoolYear(termYearInput);
  const schoolYearError =
    termYearInput.trim().length > 0 && !parsedSchoolYear
      ? 'Enter a valid school year in YYYY-YYYY format (e.g., 2026-2027).'
      : undefined;
  const termMinDate = parsedSchoolYear
    ? `${parsedSchoolYear.startYear}-01-01`
    : undefined;
  const termMaxDate = parsedSchoolYear
    ? `${parsedSchoolYear.endYear}-12-31`
    : undefined;
  const termStartDateError =
    termStartDate &&
    termMinDate &&
    termMaxDate &&
    (termStartDate < termMinDate || termStartDate > termMaxDate)
      ? `Start date must fall within AY ${parsedSchoolYear!.startYear}–${parsedSchoolYear!.endYear} (${termMinDate} to ${termMaxDate}).`
      : undefined;
  const termEndDateError =
    termEndDate &&
    termMinDate &&
    termMaxDate &&
    (termEndDate < termMinDate || termEndDate > termMaxDate)
      ? `End date must fall within AY ${parsedSchoolYear!.startYear}–${parsedSchoolYear!.endYear} (${termMinDate} to ${termMaxDate}).`
      : termStartDate && termEndDate && termEndDate <= termStartDate
        ? 'End date must be after start date.'
        : undefined;
  const hasTermValidationError =
    tab === 'Academic Terms' &&
    (!parsedSchoolYear ||
      Boolean(schoolYearError || termStartDateError || termEndDateError));

  const editingId = drawer.mode === 'edit' ? Number(drawer.item?.id ?? 0) : 0;
  const roomHasActiveSchedules =
    tab === 'Rooms' &&
    drawer.mode === 'edit' &&
    activeTermSchedules.some((schedule) => schedule.room === editingId);
  const sectionHasActiveUsage =
    tab === 'Sections' &&
    drawer.mode === 'edit' &&
    (activeTermAssignments.some((assignment) => assignment.section === editingId) ||
      activeTermSchedules.some((schedule) => schedule.section_id === editingId));
  const subjectHasActiveUsage =
    tab === 'Subjects' &&
    drawer.mode === 'edit' &&
    (activeTermAssignments.some((assignment) => assignment.subject === editingId) ||
      activeTermSchedules.some((schedule) => schedule.subject_id === editingId));
  const profHasActiveUsage =
    tab === 'Professors' &&
    drawer.mode === 'edit' &&
    (activeTermAssignments.some((assignment) => assignment.prof === editingId) ||
      activeTermSchedules.some((schedule) => schedule.prof_id === editingId));
  const isOnlyActiveTerm =
    tab === 'Academic Terms' &&
    drawer.mode === 'edit' &&
    Boolean(drawer.item?.is_active) &&
    termList.filter((term) => term.is_active).length <= 1;

  const modalActiveError =
    !modalIsActive && drawer.mode === 'edit'
      ? tab === 'Rooms' && roomHasActiveSchedules
        ? 'This room has scheduled classes in the active term and cannot be marked Unavailable.'
        : tab === 'Sections' && sectionHasActiveUsage
          ? 'This section has active teaching loads or scheduled classes in the current term and cannot be marked inactive.'
          : tab === 'Subjects' && subjectHasActiveUsage
            ? 'This subject has active teaching loads or scheduled classes in the current term and cannot be marked inactive.'
            : tab === 'Professors' && profHasActiveUsage
              ? 'This professor has active teaching loads or scheduled classes in the current term and cannot be marked inactive.'
              : tab === 'Academic Terms' && isOnlyActiveTerm
                ? 'Cannot deactivate the only active term. Activate another term instead.'
                : undefined
      : undefined;

  const parsedLabHours = Number(subjectLabHours);
  const subjectLabError =
    tab === 'Subjects' &&
    subjectHasLab &&
    (!Number.isFinite(parsedLabHours) || parsedLabHours < 1)
      ? 'Lab hours must be at least 1 when laboratory component is checked.'
      : undefined;

  // ---------- handlers ----------
  const openAdd = () => {
    const year = new Date().getFullYear();
    setSelectedPrereqIds([]);
    setModalIsActive(true);
    setSubjectHasLab(false);
    setSubjectLabHours('0');
    setTermYearInput(`${year}-${year + 1}`);
    setTermStartDate('');
    setTermEndDate('');
    setDrawer({ open: true, mode: 'add', tab, item: null });
  };

  const openEdit = (item: Record<string, unknown>) => {
    const prereqs = (item.prerequisites as CoursePrerequisite[] | undefined) ?? [];
    const editYear = Number(item.year);
    const resolvedYear =
      Number.isFinite(editYear) && editYear >= 2000
        ? editYear
        : new Date().getFullYear();
    const initialLabHours = Number(item.lab_hours ?? 0);
    setSelectedPrereqIds(prereqs.map((p) => p.id));
    setModalIsActive(item.is_active !== false);
    setSubjectHasLab(initialLabHours > 0);
    setSubjectLabHours(String(Number.isFinite(initialLabHours) ? initialLabHours : 0));
    setTermYearInput(`${resolvedYear}-${resolvedYear + 1}`);
    setTermStartDate(String(item.start_date ?? ''));
    setTermEndDate(String(item.end_date ?? ''));
    setDrawer({ open: true, mode: 'edit', tab, item });
  };

  const closeDrawer = () => setDrawer((d) => ({ ...d, open: false }));

  const handleDrawerSave = async (payload: Record<string, unknown>) => {
    if (modalActiveError || subjectLabError) {
      toast.addToast({
        type: 'error',
        title: `Cannot save ${tabNoun(tab).toLowerCase()}.`,
        description: modalActiveError || subjectLabError,
      });
      return;
    }
    try {
      if (tab === 'Departments') {
        if (drawer.mode === 'add') {
          await createDepartment.mutateAsync({
            name: String(payload.name ?? ''),
          });
        } else {
          await updateDepartment.mutateAsync({
            id: Number(drawer.item!.id),
            payload: { name: String(payload.name ?? '') },
          });
        }
        toast.addToast({
          type: 'success',
          title: `Department ${
            drawer.mode === 'add' ? 'created' : 'updated'
          }.`,
        });
      } else if (tab === 'Professors') {
        const professorPayload: {
          user_email: string;
          user_password?: string;
          user_is_staff?: boolean;
          department_id: number | null;
          max_daily_hours: number;
          max_consecutive: number;
          department_head?: boolean;
          is_active?: boolean;
        } = {
          user_email: payload.user_email as string,
          user_password: (payload.user_password as string) || undefined,
          department_id: payload.department_id ? Number(payload.department_id) : null,
          max_daily_hours: Number(payload.max_daily_hours) || 8,
          max_consecutive: Number(payload.max_consecutive) || 4,
        };
        if (drawer.mode === 'add') {
          // New professors always start with the professor role; edits never
          // change role/staff flags (managed elsewhere).
          professorPayload.user_is_staff = false;
          professorPayload.department_head = false;
        } else {
          professorPayload.is_active = modalIsActive;
        }

        if (drawer.mode === 'add') {
          await createProfessor.mutateAsync(professorPayload);
        } else {
          await updateProfessor.mutateAsync({
            id: Number(drawer.item!.id),
            payload: professorPayload,
          });
        }
        toast.addToast({
          type: 'success',
          title: `Professor ${drawer.mode === 'add' ? 'created' : 'updated'}.`,
        });
      } else if (tab === 'Rooms') {
        const roomPayload = {
          name: String(payload.name ?? '').trim(),
          capacity: Number(payload.capacity),
          department:
            payload.department === '' || payload.department == null
              ? null
              : Number(payload.department),
          building: String(payload.building ?? '').trim(),
          room_type: String(payload.room_type ?? 'general'),
          is_active: modalIsActive,
        };
        if (drawer.mode === 'add') {
          await createRoom.mutateAsync(roomPayload);
        } else {
          await updateRoom.mutateAsync({
            id: Number(drawer.item!.id),
            payload: roomPayload,
          });
        }
        toast.addToast({
          type: 'success',
          title: `Room ${drawer.mode === 'add' ? 'created' : 'updated'}.`,
        });
      } else if (tab === 'Subjects') {
        // FormData yields strings; blank semester means "offered any term"
        // and must be sent as null, not "".
        const subjectPayload = {
          code: String(payload.code ?? ''),
          title: String(payload.title ?? ''),
          description: String(payload.description ?? '').trim(),
          prerequisite_ids: selectedPrereqIds,
          units: Number(payload.units),
          lec_hours: Number(payload.lec_hours),
          lab_hours: subjectHasLab ? Number(subjectLabHours) : 0,
          has_lab: subjectHasLab,
          semester:
            payload.semester === '' || payload.semester == null
              ? null
              : (Number(payload.semester) as 1 | 2 | 3),
          ...(drawer.mode === 'edit' ? { is_active: modalIsActive } : {}),
        };
        if (drawer.mode === 'add') {
          await createSubject.mutateAsync(subjectPayload);
        } else {
          await updateSubject.mutateAsync({
            id: Number(drawer.item!.id),
            payload: subjectPayload,
          });
        }
        const mismatch =
          Number(subjectPayload.lec_hours) + Number(subjectPayload.lab_hours) !==
          Number(subjectPayload.units);
        toast.addToast({
          type: mismatch ? 'warning' : 'success',
          title: `Subject ${drawer.mode === 'add' ? 'created' : 'updated'}.`,
          description: mismatch
            ? 'Units is the reference; lec + lab differs from units.'
            : undefined,
        });
      } else if (tab === 'Sections') {
        // FormData yields strings; blank year_level must be omitted (DRF
        // rejects '') and blank term becomes null so the pick clears.
        const sectionPayload = {
          name: String(payload.name ?? '').trim(),
          headcount: Number(payload.headcount),
          program: String(payload.program ?? '').trim(),
          year_level:
            payload.year_level === '' || payload.year_level == null
              ? undefined
              : Number(payload.year_level),
          term:
            payload.term === '' || payload.term == null
              ? null
              : Number(payload.term),
          is_active: drawer.mode === 'edit' ? modalIsActive : true,
        };
        if (drawer.mode === 'add') {
          await createSection.mutateAsync(sectionPayload);
        } else {
          await updateSection.mutateAsync({
            id: Number(drawer.item!.id),
            payload: sectionPayload,
          });
        }
        toast.addToast({
          type: 'success',
          title: `Section ${drawer.mode === 'add' ? 'created' : 'updated'}.`,
        });
      } else if (tab === 'Curriculum') {
        const curriculumPayload = {
          section: Number(payload.section),
          subject: Number(payload.subject),
          term:
            payload.term === '' || payload.term == null
              ? null
              : Number(payload.term),
          ...(drawer.mode === 'edit' ? { is_active: modalIsActive } : {}),
        };
        if (drawer.mode === 'add') {
          await createCurriculum.mutateAsync(curriculumPayload);
        } else {
          await updateCurriculum.mutateAsync({
            id: Number(drawer.item!.id),
            payload: curriculumPayload,
          });
        }
        toast.addToast({
          type: 'success',
          title: `Curriculum entry ${
            drawer.mode === 'add' ? 'created' : 'updated'
          }.`,
        });
      } else if (tab === 'Academic Terms') {
        if (!parsedSchoolYear) {
          toast.addToast({
            type: 'error',
            title: 'Invalid academic term.',
            description:
              'Enter a valid school year in YYYY-YYYY format (e.g., 2026-2027).',
          });
          return;
        }
        if (termStartDateError || termEndDateError) {
          toast.addToast({
            type: 'error',
            title: 'Invalid academic term.',
            description: termStartDateError || termEndDateError,
          });
          return;
        }
        const termPayload = {
          year: parsedSchoolYear.startYear,
          semester: Number(payload.semester) as 1 | 2 | 3,
          start_date: termStartDate,
          end_date: termEndDate,
        };
        if (drawer.mode === 'add') {
          await createTerm.mutateAsync(termPayload);
        } else {
          const termId = Number(drawer.item!.id);
          await updateTerm.mutateAsync({
            id: termId,
            payload: termPayload,
          });
          if (!drawer.item?.is_active && modalIsActive) {
            await activateTerm.mutateAsync(termId);
          }
        }
        toast.addToast({
          type: 'success',
          title: `Academic term ${
            drawer.mode === 'add' ? 'created' : 'updated'
          }.`,
        });
      }
      closeDrawer();
    } catch (error) {
      toast.addToast({
        type: 'error',
        title: `Failed to ${
          drawer.mode === 'add' ? 'create' : 'update'
        } ${tabNoun(tab).toLowerCase()}.`,
        description: apiErrorMessage(error) || undefined,
      });
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      if (deleteTarget.tab === 'Departments') {
        await deleteDepartment.mutateAsync(deleteTarget.id);
      } else if (deleteTarget.tab === 'Professors') {
        await deleteProfessor.mutateAsync(deleteTarget.id);
      } else if (deleteTarget.tab === 'Rooms') {
        await deleteRoom.mutateAsync(deleteTarget.id);
      } else if (deleteTarget.tab === 'Subjects') {
        await deleteSubject.mutateAsync(deleteTarget.id);
      } else if (deleteTarget.tab === 'Sections') {
        await deleteSection.mutateAsync(deleteTarget.id);
      } else if (deleteTarget.tab === 'Curriculum') {
        await deleteCurriculum.mutateAsync(deleteTarget.id);
      } else if (deleteTarget.tab === 'Academic Terms') {
        await deleteTerm.mutateAsync(deleteTarget.id);
      }
      toast.addToast({
        type: 'success',
        title: `${deleteTarget.label} deleted.`,
      });
    } catch (error) {
      toast.addToast({
        type: 'error',
        title: `Failed to delete ${deleteTarget.label}.`,
        description: apiErrorMessage(error) || undefined,
      });
    }
    setDeleteTarget(null);
  };

  const handleToggleActive = async (
    target: 'Professors' | 'Rooms' | 'Subjects' | 'Sections' | 'Curriculum',
    row: Record<string, unknown>
  ) => {
    const id = Number(row.id);
    const nextActive = row.is_active === false;
    try {
      if (target === 'Professors') {
        await updateProfessor.mutateAsync({
          id,
          payload: { is_active: nextActive },
        });
      } else if (target === 'Rooms') {
        await updateRoom.mutateAsync({
          id,
          payload: { is_active: nextActive },
        });
      } else if (target === 'Subjects') {
        await updateSubject.mutateAsync({
          id,
          payload: { is_active: nextActive },
        });
      } else if (target === 'Sections') {
        await updateSection.mutateAsync({
          id,
          payload: { is_active: nextActive },
        });
      } else {
        await updateCurriculum.mutateAsync({
          id,
          payload: { is_active: nextActive },
        });
      }
      toast.addToast({
        type: 'success',
        title:
          target === 'Rooms'
            ? `Room marked ${nextActive ? 'available' : 'unavailable'}.`
            : `${tabNoun(target)} ${nextActive ? 'activated' : 'deactivated'}.`,
      });
    } catch (error) {
      toast.addToast({
        type: 'error',
        title: `Failed to update ${tabNoun(target).toLowerCase()}.`,
        description: apiErrorMessage(error) || undefined,
      });
    }
  };

  const handleSetActiveTerm = async (id: number, name: string) => {
    try {
      await activateTerm.mutateAsync(id);
      toast.addToast({
        type: 'success',
        title: `${name} is now the active term.`,
      });
    } catch (error) {
      toast.addToast({
        type: 'error',
        title: 'Failed to activate academic term.',
        description: apiErrorMessage(error) || undefined,
      });
    }
  };

  const handleAssignHead = async (department: Department, headId: string) => {    try {
      await updateDepartment.mutateAsync({
        id: department.id,
        payload: { head: headId ? Number(headId) : null },
      });
      toast.addToast({
        type: 'success',
        title: headId
          ? `Head assigned to ${department.name}.`
          : `Head unassigned from ${department.name}.`,
      });
    } catch (error) {
      toast.addToast({
        type: 'error',
        title: 'Failed to update department head.',
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  const handleCopySetupLink = async (professorId: number, name: string) => {
    setSetupLinkPendingId(professorId);
    try {
      const { setup_url: setupUrl } =
        await scheduleService.createProfessorSetupLink(professorId);
      try {
        if (!navigator.clipboard) {
          throw new Error('Clipboard unavailable');
        }
        await navigator.clipboard.writeText(setupUrl);
        setSetupLinkFallback(null);
        toast.addToast({
          type: 'success',
          title: 'Setup link copied.',
          description: 'The link expires in 24 hours.',
        });
      } catch {
        setSetupLinkFallback({ name, url: setupUrl });
        toast.addToast({
          type: 'warning',
          title: 'Could not access the clipboard.',
          description: 'Select and copy the link shown below.',
        });
      }
    } catch (error) {
      toast.addToast({
        type: 'error',
        title: 'Failed to create setup link.',
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setSetupLinkPendingId(null);
    }
  };

  // ---------- render helpers ----------
  const isActive = (t: Tab) => tab === t;

  return (
    <section className='w-full max-w-7xl px-0 py-0 md:px-6 md:py-6'>
      <div className='mb-6 space-y-4'>
        <div>
          <h1 className='text-h2 text-text-primary'>
            Master Data
          </h1>
          <p className='text-body-sm text-text-secondary mt-1'>
            Manage departments, professors, rooms, subjects, sections,
            curriculum and academic terms.
          </p>
        </div>
        <div className='flex flex-nowrap gap-2 overflow-x-auto pb-1'>
          {[
            'Departments',
            'Professors',
            'Rooms',
            'Subjects',
            'Sections',
            'Curriculum',
            'Academic Terms',
          ].map((t) => (
            <button
              key={t}
              type='button'
              onClick={() => selectTab(t as Tab)}
              className={`shrink-0 whitespace-nowrap rounded-control border px-3.5 py-2.5 text-sm font-medium transition ${
                isActive(t as Tab)
                  ? 'border-apple-green-300 bg-apple-green-100 text-apple-green-700'
                  : 'border-border bg-surface text-text-secondary hover:bg-surface-secondary hover:text-text-primary'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      <DesktopRecommendedBanner
        storageKey='desktop-banner-master-data'
        className='mb-4'
      />

      <div className='rounded-card border border-border bg-surface p-3 md:p-6'>
        <div className='mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between'>
          <div className='flex w-full flex-col gap-2 sm:flex-row sm:items-center'>
            <div className='relative w-full sm:max-w-xs'>
              <Search size={16} className='pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-text-tertiary' />
              <input
                type='text'
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Search ${tab.toLowerCase()}…`}
                className='h-11 w-full rounded-control border border-border-control bg-surface pl-10 pr-4 text-body text-text-primary outline-none transition focus:border-apple-green-400 focus:ring-2 focus:ring-apple-green-100'
              />
            </div>
            {hasStatusFilter && (
              <div className='w-full sm:w-52'>
                <Select
                  aria-label='Filter by availability'
                  value={statusFilter}
                  onValueChange={(val) =>
                    setStatusFilter(val as 'all' | 'active' | 'inactive')
                  }
                >
                  <option value='all'>All availability</option>
                  <option value='active'>Available</option>
                  <option value='inactive'>Unavailable</option>
                </Select>
              </div>
            )}
          </div>
          <button
            type='button'
            onClick={openAdd}
            className='flex h-11 w-full shrink-0 items-center justify-center gap-2 rounded-control bg-apple-green-600 px-4 text-body font-medium text-white transition hover:bg-apple-green-700 sm:w-auto'
          >
            <Plus size={16} />
            Add {tabNoun(tab)}
          </button>
        </div>

        <div className='hidden max-h-[calc(100vh-14rem)] overflow-auto rounded-card border border-border bg-surface md:block'>
          <table className='w-full min-w-[820px] border-collapse text-body'>
            <thead className='sticky top-0 z-10 bg-surface-tertiary text-text-secondary'>
              <tr className='border-b border-border text-left text-overline uppercase'>
                <th className='px-4 py-3'>#</th>
                {tab === 'Departments' && (
                  <>
                    <th className='px-4 py-3 whitespace-nowrap'>Name</th>
                    <th className='px-4 py-3 whitespace-nowrap'>Head</th>
                    <th className='px-4 py-3 whitespace-nowrap'>Assign Head</th>
                  </>
                )}
                {tab === 'Professors' && (
                  <>
                    <th className='min-w-[180px] whitespace-nowrap px-4 py-3'>Name</th>
                    <th className='px-4 py-3'>Email</th>
                    <th className='px-4 py-3'>Role</th>
                    <th className='px-4 py-3'>Department</th>
                    <th className='whitespace-nowrap px-4 py-3 text-center'>Daily Limit (hrs)</th>
                    <th className='whitespace-nowrap px-4 py-3 text-center'>Continuous Limit (hrs)</th>
                  </>
                )}
                {tab === 'Rooms' && (
                  <>
                    <th className='px-4 py-3'>Name</th>
                    <th className='px-4 py-3'>Capacity</th>
                    <th className='px-4 py-3'>Type</th>
                    <th className='px-4 py-3'>Department</th>
                    <th className='px-4 py-3'>Building</th>
                    <th className='px-4 py-3'>Availability</th>
                  </>
                )}
                {tab === 'Subjects' && (
                  <>
                    <th className='px-4 py-3'>Code</th>
                    <th className='px-4 py-3'>Title</th>
                    <th className='min-w-[200px] px-4 py-3'>Description</th>
                    <th className='px-4 py-3'>Prerequisites</th>
                    <th className='px-4 py-3'>Units</th>
                    <th className='px-4 py-3'>Semester</th>
                    <th className='px-4 py-3'>Lec hours</th>
                    <th className='px-4 py-3'>Lab hours</th>
                  </>
                )}
                {tab === 'Sections' && (
                  <>
                    <th className='px-4 py-3'>Name</th>
                    <th className='px-4 py-3'>Headcount</th>
                    <th className='px-4 py-3'>Program</th>
                    <th className='px-4 py-3'>Year level</th>
                    <th className='px-4 py-3'>Term</th>
                  </>
                )}
                {tab === 'Curriculum' && (
                  <>
                    <th className='px-4 py-3'>Section</th>
                    <th className='px-4 py-3'>Subject</th>
                    <th className='px-4 py-3'>Term</th>
                  </>
                )}
                {tab === 'Academic Terms' && (
                  <>
                    <th className='px-4 py-3'>Term</th>
                    <th className='px-4 py-3'>Academic Year</th>
                    <th className='px-4 py-3'>Semester</th>
                    <th className='px-4 py-3'>Start</th>
                    <th className='px-4 py-3'>End</th>
                    <th className='px-4 py-3'>Status</th>
                  </>
                )}
                <th className='px-4 py-3 text-right'>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={11}
                    className='px-3 py-8 text-center text-text-secondary'
                  >
                    No {tab.toLowerCase()} found.
                  </td>
                </tr>
              ) : (
                rows.map((row, idx) => (
                  <tr
                    key={String(row.id ?? idx)}
                    className='border-b border-border-light hover:bg-surface-tertiary'
                  >
                    <td className='px-4 py-3 text-text-tertiary'>{idx + 1}</td>
                    {tab === 'Departments' && (
                      <>
                        <td className='px-4 py-3 text-text-primary truncate'>
                          {String(row.name ?? '')}
                        </td>
                        <td className='px-4 py-3 text-text-secondary truncate'>
                          {String(row.head_name || '—')}
                        </td>
                        <td className='px-4 py-3'>
                          <DepartmentHeadSelect
                            departmentId={Number(row.id)}
                            value={(row.head as number | null) ?? null}
                            onChange={(headId) =>
                              handleAssignHead(
                                row as unknown as Department,
                                headId
                              )
                            }
                            label={`Assign head for ${String(
                              row.name ?? 'department'
                            )}`}
                            disabled={
                              updateDepartment.isPending &&
                              updateDepartment.variables?.id ===
                                Number(row.id)
                            }
                          />
                        </td>
                      </>
                    )}
{tab === 'Professors' && (
                      <>
                        <td className='min-w-[180px] whitespace-nowrap px-4 py-3 font-medium text-text-primary'>
                          {String(row.full_name ?? '')}
                        </td>
                        <td className='px-4 py-3 text-text-tertiary truncate'>
                          {String(row.email ?? '')}
                        </td>
                        <td className='whitespace-nowrap px-4 py-3 text-text-secondary'>
                          <span className={`inline-flex items-center px-2 py-1 rounded-full text-caption font-medium ${
                            row.is_staff ? 'bg-apple-green-50 text-apple-green-700' :
                            row.is_department_head ? 'bg-apple-green-50 text-apple-green-700' :
                            'bg-surface-secondary text-text-primary'
                          }`}>
                            {row.is_staff ? 'Registrar' : row.is_department_head ? 'Dept Head' : 'Professor'}
                          </span>
                        </td>
                        <td className='px-4 py-3 text-text-secondary truncate'>
                          {String(row.department_name ?? '—')}
                        </td>
                        <td className='px-4 py-3 text-center font-mono tabular-nums text-text-secondary'>
                          {String(row.max_daily_hours ?? '—')}
                        </td>
                        <td className='px-4 py-3 text-center font-mono tabular-nums text-text-secondary'>
                          {String(row.max_consecutive ?? '—')}
                        </td>
                      </>
                    )}
                    {tab === 'Rooms' && (
                      <>
                        <td className='px-4 py-3 text-text-primary truncate'>
                          {String(row.name ?? '')}
                        </td>
                        <td className='px-4 py-3 text-text-secondary'>
                          {String(row.capacity ?? '')}
                        </td>
                        <td className='px-4 py-3 text-text-secondary truncate'>
                          {String(row.room_type_display ?? row.room_type ?? '—')}
                        </td>
                        <td className='px-4 py-3 text-text-secondary truncate'>
                          {String(row.department_name ?? '—')}
                        </td>
                        <td className='px-4 py-3 text-text-secondary truncate'>
                          {String(row.building ?? '—')}
                        </td>
                        <td className='px-4 py-3'>
                          <button
                            type='button'
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleActive('Rooms', row);
                            }}
                            className={`whitespace-nowrap rounded-full px-2 py-0.5 text-caption font-medium ${
                              row.is_active === false
                                ? 'bg-surface-tertiary text-text-tertiary'
                                : 'bg-apple-green-50 text-apple-green-700'
                            }`}
                          >
                            {statusLabel('Rooms', row.is_active as boolean | undefined)}
                          </button>
                        </td>
                      </>
                    )}
                    {tab === 'Subjects' && (
                      <>
                        <td className='px-4 py-3 text-text-primary truncate font-medium'>
                          {String(row.code ?? '')}
                        </td>
                        <td className='max-w-xs px-4 py-3 text-text-secondary'>
                          <div className='truncate'>{String(row.title ?? '')}</div>
                        </td>
                        <td className='max-w-xs px-4 py-3 text-caption text-text-secondary'>
                          {row.description ? (
                            <span className='line-clamp-2'>{String(row.description)}</span>
                          ) : (
                            <span className='italic text-text-tertiary'>—</span>
                          )}
                        </td>
                        <td className='px-4 py-3 text-text-secondary'>
                          {((row.prerequisites as CoursePrerequisite[] | undefined) ?? []).length > 0 ? (
                            <div className='flex flex-wrap gap-1'>
                              {((row.prerequisites as CoursePrerequisite[]) ?? []).map((p) => (
                                <span
                                  key={p.id}
                                  title={p.title}
                                  className='inline-flex items-center rounded border border-border bg-surface-secondary px-1.5 py-0.5 text-caption font-medium text-text-primary'
                                >
                                  {p.code}
                                </span>
                              ))}
                            </div>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className='px-4 py-3 text-text-secondary'>
                          {String(row.units ?? '')}
                        </td>
                        <td className='px-4 py-3 text-text-secondary'>
                          {String(row.semester_display ?? row.semester ?? 'Any')}
                        </td>
                        <td className='px-4 py-3 text-text-secondary'>
                          {String(row.lec_hours ?? '')}
                        </td>
                        <td className='px-4 py-3 text-text-secondary'>
                          {String(row.lab_hours ?? '')}
                        </td>
                      </>
                    )}
                    {tab === 'Sections' && (
                      <>
                        <td className='px-4 py-3 text-text-primary truncate'>
                          {String(row.name ?? '')}
                        </td>
                        <td className='px-4 py-3 text-text-secondary'>
                          {String(row.headcount ?? '')}
                        </td>
                        <td className='px-4 py-3 text-text-secondary truncate'>
                          {String(row.program ?? '—')}
                        </td>
                        <td className='px-4 py-3 text-text-secondary'>
                          {String(row.year_level ?? '—')}
                        </td>
                        <td className='px-4 py-3 text-text-secondary'>
                          {termList.find((term) => term.id === Number(row.term))?.name ?? String(row.term ?? '—')}
                        </td>
                      </>
                    )}
                    {tab === 'Curriculum' && (
                      <>
                        <td className='px-4 py-3 text-text-primary truncate'>
                          {String(row.section_name ?? '')}
                        </td>
                        <td className='px-4 py-3 text-text-secondary truncate'>
                          {String(row.subject_code ?? '')} —{' '}
                          {String(row.subject_title ?? '')}
                        </td>
                        <td className='px-4 py-3 text-text-secondary'>
                          {termList.find(
                            (term) => term.id === Number(row.term)
                          )?.name ?? 'All terms'}
                        </td>
                      </>
                    )}
                    {tab === 'Academic Terms' && (
                      <>
                        <td className='px-4 py-3 text-text-primary truncate font-medium'>
                          {String(row.name ?? '')}
                        </td>
                        <td className='whitespace-nowrap px-4 py-3 text-text-secondary tabular-nums'>
                          {Number.isFinite(Number(row.year)) && Number(row.year) > 0
                            ? `AY ${Number(row.year)}–${Number(row.year) + 1}`
                            : '—'}
                        </td>
                        <td className='px-4 py-3 text-text-secondary'>
                          {String(row.term_type ?? row.semester ?? '')}
                        </td>
                        <td className='px-4 py-3 text-text-secondary'>
                          {String(row.start_date ?? '')}
                        </td>
                        <td className='px-4 py-3 text-text-secondary'>
                          {String(row.end_date ?? '')}
                        </td>
                        <td className='px-4 py-3'>
                          <span
                            className={`rounded-full px-2 py-0.5 text-caption font-medium ${
                              row.is_active
                                ? 'bg-apple-green-50 text-apple-green-700'
                                : 'bg-surface-tertiary text-text-tertiary'
                            }`}
                          >
                            {row.is_active ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                      </>
                    )}
                    <td className='px-4 py-3 text-right'>
                      <div className='flex items-center justify-end gap-1.5'>
                        {tab === 'Professors' && (
                          <button
                            type='button'
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCopySetupLink(
                                Number(row.id),
                                String(row.full_name ?? row.username ?? '')
                              );
                            }}
                            disabled={setupLinkPendingId === Number(row.id)}
                            className='flex h-9 w-9 items-center justify-center rounded border border-border bg-surface-secondary text-text-secondary transition hover:bg-apple-green-50 hover:text-apple-green-700 disabled:opacity-50'
                            title='Copy setup link'
                            aria-label={`Copy setup link for ${String(
                              row.full_name ?? 'professor'
                            )}`}
                          >
                            <Link2 size={16} />
                          </button>
                        )}
                        {tab === 'Academic Terms' ? (
                          <>
                            {!row.is_active && (
                              <button
                                type='button'
                                disabled={activateTerm.isPending}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleSetActiveTerm(
                                    Number(row.id),
                                    String(row.name ?? 'term')
                                  );
                                }}
                                className='flex h-9 w-9 items-center justify-center rounded border border-border bg-surface-secondary text-text-secondary transition hover:bg-apple-green-50 hover:text-apple-green-700 disabled:cursor-not-allowed disabled:opacity-50'
                                title='Set Active'
                                aria-label={`Set ${String(row.name ?? 'term')} as active`}
                              >
                                <CheckCircle2 size={16} />
                              </button>
                            )}
                            <button
                              type='button'
                              onClick={(e) => {
                                e.stopPropagation();
                                openEdit(row);
                              }}
                              className='flex h-9 w-9 items-center justify-center rounded border border-border bg-surface-secondary text-text-secondary text-caption transition hover:bg-apple-green-50 hover:text-apple-green-700'
                              title='Edit'
                              aria-label={`Edit ${String(row.name ?? 'term')}`}
                            >
                              <Pencil size={16} />
                            </button>
                            {!row.is_active && (
                              <button
                                type='button'
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDeleteTarget(deleteTargetFor(row));
                                }}
                                className='h-9 w-9 rounded border border-border bg-surface-secondary text-text-secondary flex items-center justify-center text-caption transition hover:bg-red-50 hover:text-red-700'
                                title='Delete'
                                aria-label={`Delete ${String(row.name ?? 'term')}`}
                              >
                                <Trash2 size={16} />
                              </button>
                            )}
                          </>
                        ) : (
                          <>
                        <button
                          type='button'
                          onClick={(e) => {
                            e.stopPropagation();
                            openEdit(row);
                          }}
                          className='h-9 w-9 rounded border border-border bg-surface-secondary text-text-secondary flex items-center justify-center text-caption transition hover:bg-apple-green-50 hover:text-apple-green-700'
                          title='Edit'
                        >
                          <Edit2 size={16} />
                        </button>
                        <button
                          type='button'
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleteTarget(deleteTargetFor(row));
                          }}
                          className='h-9 w-9 rounded border border-border bg-surface-secondary text-text-secondary flex items-center justify-center text-caption transition hover:bg-red-50 hover:text-red-700'
                          title='Delete'
                        >
                          <Trash2 size={16} />
                        </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className='space-y-3 md:hidden'>
          {rows.length === 0 ? (
            <p className='py-8 text-center text-text-secondary'>
              No {tab.toLowerCase()} found.
            </p>
          ) : (
            rows.map((row, idx) => (
              <div
                key={String(row.id ?? idx)}
                className='rounded-card border border-border bg-surface p-4'
              >
                <p className='break-words text-body font-semibold text-text-primary'>
                  {String(
                    row.name ?? row.full_name ?? row.code ?? row.section_name ?? ''
                  )}
                </p>
                {tab === 'Subjects' && (
                  <p className='break-words text-body-sm text-text-tertiary'>
                    {String(row.title ?? '')}
                  </p>
                )}
                {tab === 'Curriculum' && (
                  <p className='break-words text-body-sm text-text-tertiary'>
                    {String(row.subject_code ?? '')} —{' '}
                    {String(row.subject_title ?? '')}
                  </p>
                )}

                <dl className='mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-body-sm'>
                  {cardFields(row).map(([label, value]) => (
                    <div key={label} className='min-w-0'>
                      <dt className='text-text-tertiary'>{label}</dt>
                      <dd className='break-words text-text-secondary'>{value}</dd>
                    </div>
                  ))}
                </dl>

                {tab === 'Departments' && (
                  <div className='mt-3'>
                    <DepartmentHeadSelect
                      departmentId={Number(row.id)}
                      value={(row.head as number | null) ?? null}
                      onChange={(headId) =>
                        handleAssignHead(row as unknown as Department, headId)
                      }
                      label={`Assign head for ${String(
                        row.name ?? 'department'
                      )}`}
                      disabled={
                        updateDepartment.isPending &&
                        updateDepartment.variables?.id === Number(row.id)
                      }
                    />
                  </div>
                )}

                <div className='mt-2.5 flex flex-wrap gap-2 border-t border-border pt-2.5'>
                  {tab === 'Academic Terms' ? (
                    <>
                      {!row.is_active && (
                        <Button
                          type='button'
                          variant='secondary'
                          size='sm'
                          className='h-8 px-2 text-xs'
                          disabled={activateTerm.isPending}
                          onClick={() =>
                            handleSetActiveTerm(
                              Number(row.id),
                              String(row.name ?? 'term')
                            )
                          }
                        >
                          Set Active
                        </Button>
                      )}
                      <Button
                        type='button'
                        variant='secondary'
                        size='sm'
                        className='h-8 px-2 text-xs'
                        icon={<Pencil size={14} aria-hidden='true' />}
                        onClick={() => openEdit(row)}
                      >
                        Edit
                      </Button>
                      {!row.is_active && (
                          <Button
                            type='button'
                            variant='danger'
                            size='sm'
                            className='h-8 px-2 text-xs'
                            onClick={() => setDeleteTarget(deleteTargetFor(row))}
                          >
                            Delete
                          </Button>
                        )}
                      </>
                    ) : (
                      <>
                        {tab === 'Professors' && (
                          <Button
                            type='button'
                            variant='secondary'
                            size='sm'
                            className='h-8 px-2 text-xs'
                            icon={<Link2 size={14} aria-hidden='true' />}
                            disabled={setupLinkPendingId === Number(row.id)}
                            onClick={() =>
                              handleCopySetupLink(
                                Number(row.id),
                                String(row.full_name ?? row.username ?? '')
                              )
                            }
                          >
                            Setup link
                          </Button>
                        )}
                        {tab === 'Rooms' && (
                          <Button
                            type='button'
                            variant='secondary'
                            size='sm'
                            className='h-8 px-2 text-xs'
                            disabled={updateRoom.isPending}
                            onClick={() => handleToggleActive('Rooms', row)}
                          >
                            {row.is_active === false ? 'Mark Available' : 'Mark Unavailable'}
                          </Button>
                        )}
                        <div className='flex gap-2'>
                          <Button
                            type='button'
                            variant='secondary'
                            size='sm'
                            className='h-8 px-2 text-xs'
                            icon={<Edit2 size={14} aria-hidden='true' />}
                            onClick={() => openEdit(row)}
                          >
                            Edit
                          </Button>
                        <Button
                          type='button'
                          variant='danger'
                          size='sm'
                          className='h-8 px-2 text-xs'
                          icon={<Trash2 size={14} aria-hidden='true' />}
                          onClick={() => setDeleteTarget(deleteTargetFor(row))}
                        >
                          Delete
                        </Button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {setupLinkFallback && (
          <div className='mt-3 rounded-lg border border-border bg-surface-secondary p-3'>
            <p className='text-caption text-text-secondary'>
              Clipboard unavailable. Copy this setup link for{' '}
              <span className='font-medium text-text-primary'>
                {setupLinkFallback.name}
              </span>{' '}
              (expires in 24 hours):
            </p>
            <input
              readOnly
              autoFocus
              value={setupLinkFallback.url}
              onFocus={(event) => event.currentTarget.select()}
              aria-label='Professor setup link'
              className='mt-2 h-9 w-full rounded-control border border-border bg-surface px-2 text-xs text-text-primary outline-none focus:border-apple-green-400 focus:ring-2 focus:ring-apple-green-100'
            />
          </div>
        )}
      </div>

      <Modal
        open={drawer.open}
        onClose={closeDrawer}
        title={`${drawer.mode === 'add' ? 'Add' : 'Edit'} ${tabNoun(tab)}`}
        description='Fill in the essential fields and save.'
        size='md'
        footer={
          <>
            <Button
              type='button'
              variant='secondary'
              size='sm'
              onClick={closeDrawer}
            >
              Cancel
            </Button>
            <Button
              type='submit'
              form={drawerFormId}
              size='sm'
              disabled={
                hasTermValidationError ||
                Boolean(modalActiveError) ||
                Boolean(subjectLabError)
              }
              loading={isSavingDrawer}
            >
              {isSavingDrawer ? 'Saving…' : 'Save'}
            </Button>
          </>
        }
      >
        <form
          id={drawerFormId}
          key={`${drawer.tab}-${drawer.mode}-${String(drawer.item?.id ?? 'new')}`}
          className='space-y-4'
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget as HTMLFormElement;
            const formData = new FormData(form);
            const payload: Record<string, unknown> = {};
            formData.forEach((value, key) => {
              payload[key] = String(value);
            });
            handleDrawerSave(payload);
          }}
        >
            {tab === 'Professors' && (
              <>
                <div className='space-y-6'>
                  <div className='grid grid-cols-1 gap-4 sm:grid-cols-2'>
                    <div className='flex flex-col gap-1.5 sm:col-span-2'>
                      <label className='flex items-center gap-1.5 text-xs font-medium text-text-secondary'>
                        <Mail size={14} className='text-text-tertiary' />
                        Email (account)
                      </label>
                      <input
                        name='user_email'
                        type='email'
                        autoComplete='email'
                        defaultValue={drawer.mode === 'edit' ? String((drawer.item as Record<string, unknown> | null)?.email ?? '') : ''}
                        required={drawer.mode === 'add'}
                        className='h-10 rounded-lg border border-border bg-surface px-3 text-sm text-text-primary outline-none focus:border-apple-green-400 focus:ring-2 focus:ring-apple-green-100 transition-colors'
                        placeholder='professor@university.edu'
                        aria-describedby={drawer.mode === 'add' ? 'email-hint' : undefined}
                      />
                      {drawer.mode === 'add' && (
                        <p id='email-hint' className='text-caption text-text-tertiary'>Creates or links to a user account. Used for login.</p>
                      )}
                    </div>

                    <div className='flex flex-col gap-1.5 sm:col-span-2'>
                      <label className='flex items-center gap-1.5 text-xs font-medium text-text-secondary'>
                        <Lock size={14} className='text-text-tertiary' />
                        Password
                      </label>
                      <PasswordInput
                        name='user_password'
                        autoComplete={drawer.mode === 'add' ? 'new-password' : 'current-password'}
                        placeholder={drawer.mode === 'edit' ? 'Leave blank to keep current' : 'Auto-generated if empty (min 8 chars)'}
                        className='h-10 text-sm'
                        minLength={8}
                      />
                      {drawer.mode === 'edit' && (
                        <p className='text-caption text-text-tertiary'>Leave blank to keep current password.</p>
                      )}
                    </div>

                    <div className='flex flex-col gap-1.5 sm:col-span-2'>
                      <label className='flex items-center gap-1.5 text-xs font-medium text-text-secondary'>
                        <Building2 size={14} className='text-text-tertiary' />
                        Department
                      </label>
                      <Select
                        name='department_id'
                        aria-label='Department'
                        className='h-10 rounded-lg border-border text-sm'
                        required={true}
                        aria-required='true'
                        defaultValue={
                          drawer.mode === 'edit'
                            ? String(
                                (drawer.item as Record<string, unknown> | null)
                                  ?.department ?? ''
                              )
                            : ''
                        }
                      >
                        <option value=''>Select department</option>
                        {deptList.map((d) => (
                          <option key={d.id} value={String(d.id)}>
                            {d.name}
                          </option>
                        ))}
                      </Select>
                      <p className='text-caption text-text-tertiary'>Links this professor to a department.</p>
                    </div>

                    <div className='flex flex-col gap-1.5'>
                      <label className='flex items-center gap-1.5 text-xs font-medium text-text-secondary'>
                        <Clock size={14} className='text-text-tertiary' />
                        Max daily hours
                      </label>
                      <input
                        name='max_daily_hours'
                        type='number'
                        min={1}
                        max={12}
                        defaultValue={
                          drawer.mode === 'edit'
                            ? Number((drawer.item as Record<string, unknown> | null)?.max_daily_hours) || 8
                            : 8
                        }
                        className='h-10 rounded-lg border border-border bg-surface px-3 text-sm text-text-primary outline-none focus:border-apple-green-400 focus:ring-2 focus:ring-apple-green-100 transition-colors'
                        aria-describedby='max-daily-hint'
                      />
                      <p id='max-daily-hint' className='text-caption text-text-tertiary'>Maximum teaching hours per day (1-12).</p>
                    </div>

                    <div className='flex flex-col gap-1.5'>
                      <label className='flex items-center gap-1.5 text-xs font-medium text-text-secondary'>
                        <Timer size={14} className='text-text-tertiary' />
                        Max consecutive slots
                      </label>
                      <input
                        name='max_consecutive'
                        type='number'
                        min={1}
                        max={8}
                        defaultValue={
                          drawer.mode === 'edit'
                            ? Number((drawer.item as Record<string, unknown> | null)?.max_consecutive) || 4
                            : 4
                        }
                        className='h-10 rounded-lg border border-border bg-surface px-3 text-sm text-text-primary outline-none focus:border-apple-green-400 focus:ring-2 focus:ring-apple-green-100 transition-colors'
                        aria-describedby='max-consec-hint'
                      />
                      <p id='max-consec-hint' className='text-caption text-text-tertiary'>Maximum consecutive teaching hours (1-8).</p>
                    </div>
                  </div>
                  {drawer.mode === 'edit' && (
                    <div className='space-y-1.5'>
                      <label className='flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-surface-secondary/50 px-3 py-2.5'>
                        <input
                          type='checkbox'
                          checked={modalIsActive}
                          onChange={(event) => setModalIsActive(event.target.checked)}
                          className='h-4 w-4 rounded border-border accent-apple-green-600'
                        />
                        <span className='text-xs font-medium text-text-primary'>
                          Active professor account
                        </span>
                      </label>
                      {modalActiveError && (
                        <p className='text-caption text-danger' role='alert'>
                          {modalActiveError}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </>
            )}
            {tab === 'Departments' && (
              <>
                <div className='grid grid-cols-1 gap-4 sm:grid-cols-2'>
                  <div className='flex flex-col gap-1.5 sm:col-span-2'>
                    <label className='text-xs font-medium text-text-secondary'>
                      Department name
                    </label>
                    <input
                      name='name'
                      type='text'
                      defaultValue={
                        drawer.mode === 'edit'
                          ? String(drawer.item?.name ?? '')
                          : ''
                      }
                      required
                      autoComplete='off'
                      placeholder='Computer Science'
                      className='h-10 rounded-lg border border-border bg-surface px-3 text-sm text-text-primary outline-none focus:border-apple-green-400 focus:ring-2 focus:ring-apple-green-100 transition-colors'
                    />
                  </div>
                </div>
              </>
            )}
            {tab === 'Rooms' && (
              <>
                <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
                  <div className='flex flex-col gap-1.5 sm:col-span-2'>
                    <label className='text-xs font-medium text-text-secondary'>
                      Room name
                    </label>
                    <input
                      name='name'
                      type='text'
                      defaultValue={
                        drawer.mode === 'edit'
                          ? String(drawer.item!.name ?? '')
                          : ''
                      }
                      className='h-9 rounded-lg border border-border bg-surface px-2 text-xs text-text-primary outline-none focus:border-apple-green-400'
                    />
                  </div>
                  <div className='flex flex-col gap-1.5'>
                    <label className='text-xs font-medium text-text-secondary'>
                      Capacity
                    </label>
                    <input
                      name='capacity'
                      type='number'
                      defaultValue={
                        drawer.mode === 'edit'
                          ? Number(drawer.item!.capacity) || ''
                          : ''
                      }
                      className='h-9 rounded-lg border border-border bg-surface px-2 text-xs text-text-primary outline-none focus:border-apple-green-400'
                    />
                  </div>
                  <div className='flex flex-col gap-1.5 sm:col-span-2'>
                    <label className='text-xs font-medium text-text-secondary'>
                      Room type
                    </label>
                    <Select
                      name='room_type'
                      aria-label='Room type'
                      defaultValue={
                        drawer.mode === 'edit'
                          ? String(drawer.item!.room_type ?? 'general')
                          : 'general'
                      }
                      className='h-9 rounded-lg border-border text-xs'
                    >
                      <option value='lecture'>Lecture</option>
                      <option value='laboratory'>Laboratory</option>
                      <option value='general'>General</option>
                    </Select>
                  </div>
                  <div className='flex flex-col gap-1.5 sm:col-span-2'>
                    <label className='text-xs font-medium text-text-secondary'>
                      Department
                    </label>
                    <Select
                      name='department'
                      aria-label='Department'
                      defaultValue={
                        drawer.mode === 'edit' && drawer.item!.department != null
                          ? String(drawer.item!.department)
                          : ''
                      }
                      className='h-9 rounded-lg border-border text-xs'
                    >
                      <option value=''>None</option>
                      {deptList.map((d) => (
                        <option key={d.id} value={String(d.id)}>
                          {d.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className='flex flex-col gap-1.5 sm:col-span-2'>
                    <label className='text-xs font-medium text-text-secondary'>
                      Building
                    </label>
                    <input
                      name='building'
                      type='text'
                      defaultValue={
                        drawer.mode === 'edit'
                          ? String(drawer.item!.building ?? '')
                          : ''
                      }
                      className='h-9 rounded-lg border border-border bg-surface px-2 text-xs text-text-primary outline-none focus:border-apple-green-400'
                    />
                  </div>
                  <div className='space-y-1.5 sm:col-span-2'>
                    <label className='flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-surface-secondary/50 px-3 py-2.5'>
                      <input
                        type='checkbox'
                        checked={modalIsActive}
                        onChange={(event) => setModalIsActive(event.target.checked)}
                        className='h-4 w-4 rounded border-border accent-apple-green-600'
                      />
                      <div>
                        <p className='text-xs font-medium text-text-primary'>
                          {modalIsActive ? 'Available' : 'Unavailable'}
                        </p>
                        <p className='text-caption text-text-tertiary'>
                          Allow this room to be assigned in timetable scheduling.
                        </p>
                      </div>
                    </label>
                    {modalActiveError && (
                      <p className='text-caption text-danger' role='alert'>
                        {modalActiveError}
                      </p>
                    )}
                  </div>
                </div>
              </>
            )}
            {tab === 'Subjects' && (
              <>
                <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
                  <div className='flex flex-col gap-1.5 sm:col-span-2'>
                    <label className='text-xs font-medium text-text-secondary'>
                      Subject code
                    </label>
                    <input
                      name='code'
                      type='text'
                      defaultValue={
                        drawer.mode === 'edit'
                          ? String(drawer.item!.code ?? '')
                          : ''
                      }
                      className='h-9 rounded-lg border border-border bg-surface px-2 text-xs text-text-primary outline-none focus:border-apple-green-400'
                    />
                  </div>
                  <div className='flex flex-col gap-1.5 sm:col-span-2'>
                    <label className='text-xs font-medium text-text-secondary'>
                      Title
                    </label>
                    <input
                      name='title'
                      type='text'
                      defaultValue={
                        drawer.mode === 'edit'
                          ? String(drawer.item!.title ?? '')
                          : ''
                      }
                      className='h-9 rounded-lg border border-border bg-surface px-2 text-xs text-text-primary outline-none focus:border-apple-green-400'
                    />
                  </div>
                  <div className='flex flex-col gap-1.5 sm:col-span-2'>
                    <label className='text-xs font-medium text-text-secondary'>
                      Description
                    </label>
                    <textarea
                      name='description'
                      rows={3}
                      defaultValue={
                        drawer.mode === 'edit'
                          ? String(drawer.item!.description ?? '')
                          : ''
                      }
                      placeholder='Optional course description and scope…'
                      className='rounded-lg border border-border bg-surface px-2.5 py-2 text-xs text-text-primary outline-none focus:border-apple-green-400'
                    />
                  </div>
                  <div className='flex flex-col gap-1.5 sm:col-span-2'>
                    <label className='text-xs font-medium text-text-secondary'>
                      Prerequisites
                    </label>
                    <Select
                      aria-label='Add prerequisite subject'
                      value=''
                      onValueChange={(val) => {
                        if (val === 'none') {
                          setSelectedPrereqIds([]);
                          return;
                        }
                        const id = Number(val);
                        if (id && !selectedPrereqIds.includes(id)) {
                          setSelectedPrereqIds((prev) => [...prev, id]);
                        }
                      }}
                      className='h-9 rounded-lg border-border text-xs'
                    >
                      <option value=''>Add prerequisite subject…</option>
                      <option value='none'>None (No prerequisites)</option>
                      {courseList
                        .filter(
                          (c) =>
                            c.id !== Number(drawer.item?.id ?? -1) &&
                            !selectedPrereqIds.includes(c.id)
                        )
                        .map((c) => (
                          <option key={c.id} value={String(c.id)}>
                            {c.code} — {c.title}
                          </option>
                        ))}
                    </Select>
                    {selectedPrereqIds.length === 0 ? (
                      <div className='mt-1 flex flex-wrap gap-1.5'>
                        <span className='inline-flex items-center rounded-full border border-border bg-surface-tertiary px-2.5 py-0.5 text-xs text-text-tertiary'>
                          None
                        </span>
                      </div>
                    ) : (
                      <div className='mt-1 flex flex-wrap gap-1.5'>
                        {selectedPrereqIds.map((id) => {
                          const match = courseList.find((c) => c.id === id);
                          return (
                            <span
                              key={id}
                              className='inline-flex items-center gap-1 rounded-full border border-border bg-surface-secondary px-2 py-0.5 text-xs text-text-primary'
                            >
                              {match ? match.code : `#${id}`}
                              <button
                                type='button'
                                aria-label={`Remove prerequisite ${match?.code ?? id}`}
                                onClick={() =>
                                  setSelectedPrereqIds((prev) =>
                                    prev.filter((item) => item !== id)
                                  )
                                }
                                className='text-text-tertiary hover:text-danger'
                              >
                                <XIcon size={12} />
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  <div className='flex flex-col gap-1.5'>
                    <label className='text-xs font-medium text-text-secondary'>
                      Units
                    </label>
                    <input
                      name='units'
                      type='number'
                      defaultValue={
                        drawer.mode === 'edit'
                          ? Number(drawer.item!.units ?? 3)
                          : 3
                      }
                      className='h-9 rounded-lg border border-border bg-surface px-2 text-xs text-text-primary outline-none focus:border-apple-green-400'
                    />
                  </div>
                  <div className='flex flex-col gap-1.5'>
                    <label className='text-xs font-medium text-text-secondary'>
                      Semester
                    </label>
                    <Select
                      name='semester'
                      aria-label='Semester'
                      defaultValue={
                        drawer.mode === 'edit' && drawer.item!.semester != null
                          ? String(drawer.item!.semester)
                          : ''
                      }
                      className='h-9 rounded-lg border-border text-xs'
                    >
                      <option value=''>Any</option>
                      <option value='1'>1st Semester</option>
                      <option value='2'>2nd Semester</option>
                      <option value='3'>Summer</option>
                    </Select>
                  </div>
                  <div className='flex flex-col gap-1.5'>
                    <label className='text-xs font-medium text-text-secondary'>
                      Lec hours
                    </label>
                    <input
                      name='lec_hours'
                      type='number'
                      defaultValue={
                        drawer.mode === 'edit'
                          ? Number(drawer.item!.lec_hours ?? drawer.item!.units ?? 3)
                          : 3
                      }
                      className='h-9 rounded-lg border border-border bg-surface px-2 text-xs text-text-primary outline-none focus:border-apple-green-400'
                    />
                  </div>
                  <div className='flex flex-col gap-1.5 sm:col-span-2'>
                    <label className='flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-surface-secondary/50 px-3 py-2'>
                      <input
                        type='checkbox'
                        checked={subjectHasLab}
                        onChange={(event) => {
                          const checked = event.target.checked;
                          setSubjectHasLab(checked);
                          if (!checked) {
                            setSubjectLabHours('0');
                          } else if (Number(subjectLabHours) < 1) {
                            setSubjectLabHours('1');
                          }
                        }}
                        className='h-4 w-4 rounded border-border accent-apple-green-600'
                      />
                      <span className='text-xs font-medium text-text-primary'>
                        Has laboratory component
                      </span>
                    </label>
                  </div>
                  <div className='flex flex-col gap-1.5'>
                    <label className='text-xs font-medium text-text-secondary'>
                      Lab hours
                    </label>
                    <input
                      name='lab_hours'
                      type='number'
                      min={subjectHasLab ? 1 : 0}
                      disabled={!subjectHasLab}
                      value={subjectHasLab ? subjectLabHours : '0'}
                      onChange={(event) => setSubjectLabHours(event.target.value)}
                      className='h-9 rounded-lg border border-border bg-surface px-2 text-xs text-text-primary outline-none focus:border-apple-green-400 disabled:cursor-not-allowed disabled:bg-surface-secondary disabled:text-text-disabled'
                    />
                    {subjectLabError && (
                      <p className='text-caption text-danger' role='alert'>
                        {subjectLabError}
                      </p>
                    )}
                  </div>
                  {drawer.mode === 'edit' && (
                    <div className='space-y-1.5 sm:col-span-2'>
                      <label className='flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-surface-secondary/50 px-3 py-2.5'>
                        <input
                          type='checkbox'
                          checked={modalIsActive}
                          onChange={(event) => setModalIsActive(event.target.checked)}
                          className='h-4 w-4 rounded border-border accent-apple-green-600'
                        />
                        <span className='text-xs font-medium text-text-primary'>
                          Active / Offered subject
                        </span>
                      </label>
                      {modalActiveError && (
                        <p className='text-caption text-danger' role='alert'>
                          {modalActiveError}
                        </p>
                      )}
                    </div>
                  )}
                </div>
                <p className='mt-3 text-xs text-text-secondary'>Units is the reference; lec + lab may differ.</p>
              </>
            )}
            {tab === 'Sections' && (
              <>
                <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
                  <div className='flex flex-col gap-1.5 sm:col-span-2'>
                    <label className='text-xs font-medium text-text-secondary'>
                      Section name
                    </label>
                    <input
                      name='name'
                      type='text'
                      required
                      placeholder='e.g., BSCS 1-A'
                      defaultValue={
                        drawer.mode === 'edit'
                          ? String(drawer.item!.name ?? '')
                          : ''
                      }
                      className='h-9 rounded-lg border border-border bg-surface px-2 text-xs text-text-primary outline-none focus:border-apple-green-400'
                    />
                  </div>
                  <div className='flex flex-col gap-1.5 sm:col-span-2'>
                    <label className='text-xs font-medium text-text-secondary'>
                      Program
                    </label>
                    <input
                      name='program'
                      type='text'
                      maxLength={20}
                      placeholder='e.g., BSCS'
                      defaultValue={
                        drawer.mode === 'edit'
                          ? String(drawer.item!.program ?? '')
                          : ''
                      }
                      className='h-9 rounded-lg border border-border bg-surface px-2 text-xs text-text-primary outline-none focus:border-apple-green-400'
                    />
                  </div>
                  <div className='flex flex-col gap-1.5'>
                    <label className='text-xs font-medium text-text-secondary'>
                      Headcount
                    </label>
                    <input
                      name='headcount'
                      type='number'
                      min={1}
                      required
                      defaultValue={
                        drawer.mode === 'edit'
                          ? Number(drawer.item!.headcount) || ''
                          : ''
                      }
                      className='h-9 rounded-lg border border-border bg-surface px-2 text-xs text-text-primary outline-none focus:border-apple-green-400'
                    />
                  </div>
                  <div className='flex flex-col gap-1.5'>
                    <label className='text-xs font-medium text-text-secondary'>
                      Year level
                    </label>
                    <input
                      name='year_level'
                      type='number'
                      min={1}
                      max={6}
                      defaultValue={
                        drawer.mode === 'edit' && drawer.item!.year_level != null
                          ? Number(drawer.item!.year_level) || ''
                          : ''
                      }
                      className='h-9 rounded-lg border border-border bg-surface px-2 text-xs text-text-primary outline-none focus:border-apple-green-400'
                    />
                  </div>
                  <div className='flex flex-col gap-1.5 sm:col-span-2'>
                    <label className='text-xs font-medium text-text-secondary'>
                      Term
                    </label>
                    <Select
                      name='term'
                      aria-label='Term'
                      className='h-9 rounded-lg border-border text-xs'
                      defaultValue={drawer.mode === 'edit' ? String(drawer.item!.term ?? '') : ''}
                    >
                      <option value=''>None</option>
                      {termList.map((term) => (
                        <option key={term.id} value={String(term.id)}>
                          {term.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                  {drawer.mode === 'edit' && (
                    <div className='space-y-1.5 sm:col-span-2'>
                      <label className='flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-surface-secondary/50 px-3 py-2.5'>
                        <input
                          type='checkbox'
                          checked={modalIsActive}
                          onChange={(event) => setModalIsActive(event.target.checked)}
                          className='h-4 w-4 rounded border-border accent-apple-green-600'
                        />
                        <div>
                          <p className='text-xs font-medium text-text-primary'>
                            {modalIsActive ? 'Active / Offered' : 'Inactive / Not Offered'}
                          </p>
                          <p className='text-caption text-text-tertiary'>
                            Include this section in active term scheduling.
                          </p>
                        </div>
                      </label>
                      {modalActiveError && (
                        <p className='text-caption text-danger' role='alert'>
                          {modalActiveError}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </>
            )}
            {tab === 'Curriculum' && (
              <>
                <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
                  <div className='flex flex-col gap-1.5 sm:col-span-2'>
                    <label className='text-xs font-medium text-text-secondary'>
                      Section
                    </label>
                    <Select
                      name='section'
                      aria-label='Section'
                      required
                      defaultValue={
                        drawer.mode === 'edit' && drawer.item!.section != null
                          ? String(drawer.item!.section)
                          : ''
                      }
                      className='h-9 rounded-lg border-border text-xs'
                    >
                      <option value='' disabled>
                        Select section
                      </option>
                      {sectionList
                        .filter(
                          (section) =>
                            section.is_active !== false ||
                            (drawer.mode === 'edit' &&
                              Number(drawer.item!.section) === section.id)
                        )
                        .map((section) => (
                          <option key={section.id} value={String(section.id)}>
                            {section.name}
                          </option>
                        ))}
                    </Select>
                  </div>
                  <div className='flex flex-col gap-1.5 sm:col-span-2'>
                    <label className='text-xs font-medium text-text-secondary'>
                      Subject
                    </label>
                    <Select
                      name='subject'
                      aria-label='Subject'
                      required
                      defaultValue={
                        drawer.mode === 'edit' && drawer.item!.subject != null
                          ? String(drawer.item!.subject)
                          : ''
                      }
                      className='h-9 rounded-lg border-border text-xs'
                    >
                      <option value='' disabled>
                        Select subject
                      </option>
                      {courseList
                        .filter(
                          (course) =>
                            course.is_active !== false ||
                            (drawer.mode === 'edit' &&
                              Number(drawer.item!.subject) === course.id)
                        )
                        .map((course) => (
                          <option key={course.id} value={String(course.id)}>
                            {course.code} — {course.title}
                          </option>
                        ))}
                    </Select>
                  </div>
                  <div className='flex flex-col gap-1.5 sm:col-span-2'>
                    <label className='text-xs font-medium text-text-secondary'>
                      Term
                    </label>
                    <Select
                      name='term'
                      aria-label='Term'
                      defaultValue={
                        drawer.mode === 'edit'
                          ? drawer.item!.term != null
                            ? String(drawer.item!.term)
                            : ''
                          : String(termList.find((term) => term.is_active)?.id ?? '')
                      }
                      className='h-9 rounded-lg border-border text-xs'
                    >
                      <option value=''>All terms</option>
                      {termList.map((term) => (
                        <option key={term.id} value={String(term.id)}>
                          {term.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                  {drawer.mode === 'edit' && (
                    <div className='sm:col-span-2'>
                      <label className='flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-surface-secondary/50 px-3 py-2.5'>
                        <input
                          type='checkbox'
                          checked={modalIsActive}
                          onChange={(event) => setModalIsActive(event.target.checked)}
                          className='h-4 w-4 rounded border-border accent-apple-green-600'
                        />
                        <span className='text-xs font-medium text-text-primary'>
                          Active / Offered curriculum entry
                        </span>
                      </label>
                    </div>
                  )}
                </div>
              </>
            )}
            {tab === 'Academic Terms' && (
              <div className='space-y-4'>
                <div className='grid grid-cols-1 gap-4 sm:grid-cols-2'>
                  <TextField
                    id='term-school-year'
                    name='school_year'
                    label='School Year'
                    type='text'
                    inputMode='numeric'
                    maxLength={9}
                    required
                    placeholder='2026-2027'
                    value={termYearInput}
                    onChange={(event) =>
                      setTermYearInput(formatSchoolYearInput(event.target.value))
                    }
                    error={schoolYearError}
                    hint={
                      !schoolYearError && parsedSchoolYear
                        ? `Covers AY ${parsedSchoolYear.startYear}–${parsedSchoolYear.endYear}`
                        : undefined
                    }
                    className='h-10 text-sm tabular-nums'
                  />
                  <SelectField
                    id='term-semester'
                    name='semester'
                    label='Semester'
                    required
                    defaultValue={
                      drawer.mode === 'edit' && drawer.item!.semester != null
                        ? String(drawer.item!.semester)
                        : '1'
                    }
                    className='h-10 text-sm'
                  >
                    <option value='1'>1st Semester</option>
                    <option value='2'>2nd Semester</option>
                    <option value='3'>Summer</option>
                  </SelectField>
                </div>
                <div className='grid grid-cols-1 gap-4 sm:grid-cols-2'>
                  <TextField
                    id='term-start-date'
                    name='start_date'
                    label='Start date'
                    type='date'
                    required
                    min={termMinDate}
                    max={termMaxDate}
                    value={termStartDate}
                    onChange={(event) => setTermStartDate(event.target.value)}
                    error={termStartDateError}
                    className='h-10 text-sm'
                  />
                  <TextField
                    id='term-end-date'
                    name='end_date'
                    label='End date'
                    type='date'
                    required
                    min={termMinDate}
                    max={termMaxDate}
                    value={termEndDate}
                    onChange={(event) => setTermEndDate(event.target.value)}
                    error={termEndDateError}
                    className='h-10 text-sm'
                  />
                </div>
                {drawer.mode === 'edit' && (
                  <div className='space-y-1.5'>
                    <label className='flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-surface-secondary/50 px-3 py-2.5'>
                      <input
                        type='checkbox'
                        checked={modalIsActive}
                        onChange={(event) => setModalIsActive(event.target.checked)}
                        className='h-4 w-4 rounded border-border accent-apple-green-600'
                      />
                      <div>
                        <p className='text-xs font-medium text-text-primary'>
                          Active academic term
                        </p>
                        {isOnlyActiveTerm && (
                          <p className='text-caption text-text-tertiary'>
                            Activate another term first to switch away from the active term.
                          </p>
                        )}
                      </div>
                    </label>
                    {modalActiveError && (
                      <p className='text-caption text-danger' role='alert'>
                        {modalActiveError}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={deleteTarget !== null}
        title='Delete'
        message={
          deleteTarget?.tab === 'Academic Terms'
            ? `Delete "${deleteTarget?.label}"? Its sections, assignments and schedules will also be removed. This cannot be undone.`
            : `Are you sure you want to delete "${deleteTarget?.label}"? This cannot be undone. If this record is used in historical schedules, deletion will be blocked—mark it Inactive instead to preserve past schedules.`
        }
        confirmText='Delete'
        cancelText='Cancel'
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
