// pages/registrar/RegistrarMasterDataPage.tsx
// Unified master data management for the registrar: Professors, Rooms,
// Courses (Subjects) and Sections. Each tab is a searchable table with Add /
// Edit / Delete via SlideOverDrawer and ConfirmDialog.
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Trash2, Edit2, Search, X as XIcon, Mail, Lock, Building2, Clock, Timer, Link2 } from 'lucide-react';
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
  useActivateTerm,
  useDeleteTerm,
  useSectionSubjects,
  useCreateSectionSubject,
  useUpdateSectionSubject,
  useDeleteSectionSubject,
} from '../../hooks/Schedule.hooks';
import { SlideOverDrawer } from '../../components/shared/SlideOverDrawer';
import { ConfirmDialog } from '../../components/shared/ConfirmDialog';
import { DesktopRecommendedBanner } from '../../components/shared/DesktopRecommendedBanner';
import { Button, PasswordInput } from '../../components/ui';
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
    <select
      value={value ?? ''}
      onChange={(event) => onChange(event.target.value)}
      aria-label={label}
      disabled={disabled}
      className='h-8 w-full min-w-36 rounded-control border border-border bg-surface px-2 text-xs text-text-primary outline-none transition-colors focus:border-apple-green-400 focus:ring-2 focus:ring-apple-green-100 disabled:cursor-not-allowed disabled:opacity-50'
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
    </select>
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

export default function RegistrarMasterDataPage() {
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
  const activateTerm = useActivateTerm();
  const deleteTerm = useDeleteTerm();
  const createCurriculum = useCreateSectionSubject();
  const updateCurriculum = useUpdateSectionSubject();
  const deleteCurriculum = useDeleteSectionSubject();

  // ---------- derived data ----------
  const profList: TeacherListItem[] = teachers.data ?? [];
  const roomList: Room[] = rooms.data ?? [];
  const courseList: Course[] = courses.data ?? [];
  const sectionList: Section[] = sections.data ?? [];
  const deptList: Department[] = departments.data ?? [];
  const termList = terms.data ?? [];
  const curriculumList = sectionSubjects.data ?? [];

  const matchesStatus = (isActive?: boolean) => {
    if (statusFilter === 'active') return isActive !== false;
    if (statusFilter === 'inactive') return isActive === false;
    return true;
  };
  const hasStatusFilter = [
    'Professors',
    'Rooms',
    'Subjects',
    'Sections',
    'Curriculum',
  ].includes(tab);
  const statusLabel = (rowTab: Tab, active?: boolean) => {
    const isRowActive = active !== false;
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
        ? profList.filter(
            (p) =>
              matchesStatus(p.is_active) &&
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
                  matchesStatus(c.is_active) &&
                  ((c.code || '')
                    .toLowerCase()
                    .includes(search.toLowerCase()) ||
                    (c.title || '').toLowerCase().includes(search.toLowerCase()))
              )
            : tab === 'Sections'
              ? sectionList.filter(
                  (s) =>
                    matchesStatus(s.is_active) &&
                    (s.name || '').toLowerCase().includes(search.toLowerCase())
                )
              : tab === 'Curriculum'
                ? curriculumList.filter(
                    (c) =>
                      matchesStatus(c.is_active) &&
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
          ['Status', row.is_active === false ? 'Inactive' : 'Active'],
        ];
      case 'Rooms':
        return [
          ['Capacity', String(row.capacity ?? '—')],
          ['Type', String(row.room_type_display ?? row.room_type ?? '—')],
          ['Department', String(row.department_name ?? '—')],
          ['Building', String(row.building ?? '—')],
          ['Status', statusLabel('Rooms', row.is_active as boolean | undefined)],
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
          ['Status', statusLabel('Subjects', row.is_active as boolean | undefined)],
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
          ['Status', statusLabel('Sections', row.is_active as boolean | undefined)],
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
          ['Status', statusLabel('Curriculum', row.is_active as boolean | undefined)],
        ];
      default:
        return [
          ['Year', String(row.year ?? '—')],
          ['Semester', String(row.term_type ?? row.semester ?? '—')],
          ['Start', String(row.start_date ?? '—')],
          ['End', String(row.end_date ?? '—')],
          ['Status', row.is_active ? 'Active' : 'Archived'],
        ];
    }
  };

  // ---------- handlers ----------
  const openAdd = () => {
    setSelectedPrereqIds([]);
    setDrawer({ open: true, mode: 'add', tab, item: null });
  };

  const openEdit = (item: Record<string, unknown>) => {
    const prereqs = (item.prerequisites as CoursePrerequisite[] | undefined) ?? [];
    setSelectedPrereqIds(prereqs.map((p) => p.id));
    setDrawer({ open: true, mode: 'edit', tab, item });
  };

  const closeDrawer = () => setDrawer((d) => ({ ...d, open: false }));

  const handleDrawerSave = async (payload: Record<string, unknown>) => {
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
        if (drawer.mode === 'add') {
          await createRoom.mutateAsync(payload as {
            name: string;
            capacity: number;
            department?: number | null;
            building?: string;
            room_type?: string;
          });
        } else {
          await updateRoom.mutateAsync({
            id: Number(drawer.item!.id),
            payload: payload as {
              name: string;
              capacity: number;
              department: number | null;
              building: string;
              room_type: string;
            },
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
          lab_hours: Number(payload.lab_hours),
          semester:
            payload.semester === '' || payload.semester == null
              ? null
              : (Number(payload.semester) as 1 | 2 | 3),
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
          name: String(payload.name ?? ''),
          headcount: Number(payload.headcount),
          program: String(payload.program ?? ''),
          year_level:
            payload.year_level === '' || payload.year_level == null
              ? undefined
              : Number(payload.year_level),
          term:
            payload.term === '' || payload.term == null
              ? null
              : Number(payload.term),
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
        await createCurriculum.mutateAsync({
          section: Number(payload.section),
          subject: Number(payload.subject),
          term:
            payload.term === '' || payload.term == null
              ? null
              : Number(payload.term),
        });
        toast.addToast({
          type: 'success',
          title: 'Curriculum entry created.',
        });
      } else if (tab === 'Academic Terms') {
        await createTerm.mutateAsync({
          year: Number(payload.year),
          semester: Number(payload.semester) as 1 | 2 | 3,
          start_date: String(payload.start_date),
          end_date: String(payload.end_date),
        });
        toast.addToast({ type: 'success', title: 'Academic term created.' });
      }
      closeDrawer();
    } catch (error) {
      toast.addToast({
        type: 'error',
        title: `Failed to ${
          drawer.mode === 'add' ? 'create' : 'update'
        } ${tab.toLowerCase()}.`,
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
        title: `${tabNoun(target)} ${
          nextActive ? 'activated' : 'deactivated'
        }.`,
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
      <div className='flex flex-col gap-3 mb-6 sm:flex-row sm:items-center sm:justify-between'>
        <div>
          <h1 className='text-h2 text-text-primary'>
            Master Data
          </h1>
          <p className='text-body-sm text-text-secondary mt-1'>
            Manage departments, professors, rooms, subjects, sections,
            curriculum and academic terms.
          </p>
        </div>
        <div className='flex flex-nowrap gap-2 overflow-x-auto pb-1 md:flex-wrap md:overflow-visible md:pb-0'>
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
              className={`shrink-0 whitespace-nowrap rounded-control border px-4 py-3 text-sm font-medium transition ${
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
              <select
                aria-label='Filter by status'
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')
                }
                className='h-11 rounded-control border border-border-control bg-surface px-3 text-body text-text-primary outline-none transition focus:border-apple-green-400 focus:ring-2 focus:ring-apple-green-100'
              >
                <option value='all'>All statuses</option>
                <option value='active'>
                  {['Subjects', 'Sections', 'Curriculum'].includes(tab)
                    ? 'Active / Offered'
                    : 'Active'}
                </option>
                <option value='inactive'>
                  {['Subjects', 'Sections', 'Curriculum'].includes(tab)
                    ? 'Inactive / Not Offered'
                    : 'Inactive'}
                </option>
              </select>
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
                    <th className='px-4 py-3'>Name</th>
                    <th className='px-4 py-3'>Email</th>
                    <th className='px-4 py-3'>Role</th>
                    <th className='px-4 py-3'>Department</th>
                    <th className='px-4 py-3 text-right'>Max Daily</th>
                    <th className='px-4 py-3 text-right'>Max Consecutive</th>
                    <th className='px-4 py-3'>Active</th>
                  </>
                )}
                {tab === 'Rooms' && (
                  <>
                    <th className='px-4 py-3'>Name</th>
                    <th className='px-4 py-3'>Capacity</th>
                    <th className='px-4 py-3'>Type</th>
                    <th className='px-4 py-3'>Department</th>
                    <th className='px-4 py-3'>Building</th>
                    <th className='px-4 py-3'>Status</th>
                  </>
                )}
                {tab === 'Subjects' && (
                  <>
                    <th className='px-4 py-3'>Code</th>
                    <th className='px-4 py-3'>Title</th>
                    <th className='px-4 py-3'>Prerequisites</th>
                    <th className='px-4 py-3'>Units</th>
                    <th className='px-4 py-3'>Semester</th>
                    <th className='px-4 py-3'>Lec hours</th>
                    <th className='px-4 py-3'>Lab hours</th>
                    <th className='px-4 py-3'>Status</th>
                  </>
                )}
                {tab === 'Sections' && (
                  <>
                    <th className='px-4 py-3'>Name</th>
                    <th className='px-4 py-3'>Headcount</th>
                    <th className='px-4 py-3'>Program</th>
                    <th className='px-4 py-3'>Year level</th>
                    <th className='px-4 py-3'>Term</th>
                    <th className='px-4 py-3'>Status</th>
                  </>
                )}
                {tab === 'Curriculum' && (
                  <>
                    <th className='px-4 py-3'>Section</th>
                    <th className='px-4 py-3'>Subject</th>
                    <th className='px-4 py-3'>Term</th>
                    <th className='px-4 py-3'>Status</th>
                  </>
                )}
                {tab === 'Academic Terms' && (
                  <>
                    <th className='px-4 py-3'>Term</th>
                    <th className='px-4 py-3'>Year</th>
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
                    colSpan={10}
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
                        <td className='px-4 py-3 text-text-primary truncate font-medium'>
                          {String(row.full_name ?? '')}
                        </td>
                        <td className='px-4 py-3 text-text-tertiary truncate'>
                          {String(row.email ?? '')}
                        </td>
                        <td className='px-4 py-3 text-text-secondary'>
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
                        <td className='px-4 py-3 text-text-secondary text-right font-mono'>
                          {String(row.max_daily_hours ?? '—')}
                        </td>
                        <td className='px-4 py-3 text-text-secondary text-right font-mono'>
                          {String(row.max_consecutive ?? '—')}
                        </td>
                        <td className='px-4 py-3'>
                          <button
                            type='button'
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleActive('Professors', row);
                            }}
                            className={`rounded-full px-2 py-0.5 text-caption font-medium ${
                              row.is_active === false
                                ? 'bg-surface-tertiary text-text-tertiary'
                                : 'bg-apple-green-50 text-apple-green-700'
                            }`}
                          >
                            {row.is_active === false ? 'Inactive' : 'Active'}
                          </button>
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
                        <td className='px-4 py-3 text-text-secondary max-w-xs'>
                          <div className='truncate'>{String(row.title ?? '')}</div>
                          {Boolean(row.description) && (
                            <div className='truncate text-caption text-text-tertiary'>
                              {String(row.description)}
                            </div>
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
                        <td className='px-4 py-3'>
                          <button
                            type='button'
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleActive('Subjects', row);
                            }}
                            className={`whitespace-nowrap rounded-full px-2 py-0.5 text-caption font-medium ${
                              row.is_active === false
                                ? 'bg-surface-tertiary text-text-tertiary'
                                : 'bg-apple-green-50 text-apple-green-700'
                            }`}
                          >
                            {statusLabel('Subjects', row.is_active as boolean | undefined)}
                          </button>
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
                        <td className='px-4 py-3'>
                          <button
                            type='button'
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleActive('Sections', row);
                            }}
                            className={`whitespace-nowrap rounded-full px-2 py-0.5 text-caption font-medium ${
                              row.is_active === false
                                ? 'bg-surface-tertiary text-text-tertiary'
                                : 'bg-apple-green-50 text-apple-green-700'
                            }`}
                          >
                            {statusLabel('Sections', row.is_active as boolean | undefined)}
                          </button>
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
                        <td className='px-4 py-3'>
                          <button
                            type='button'
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleActive('Curriculum', row);
                            }}
                            className={`whitespace-nowrap rounded-full px-2 py-0.5 text-caption font-medium ${
                              row.is_active === false
                                ? 'bg-surface-tertiary text-text-tertiary'
                                : 'bg-apple-green-50 text-apple-green-700'
                            }`}
                          >
                            {statusLabel('Curriculum', row.is_active as boolean | undefined)}
                          </button>
                        </td>
                      </>
                    )}
                    {tab === 'Academic Terms' && (
                      <>
                        <td className='px-4 py-3 text-text-primary truncate font-medium'>
                          {String(row.name ?? '')}
                        </td>
                        <td className='px-4 py-3 text-text-secondary'>
                          {String(row.year ?? '')}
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
                            {row.is_active ? 'Active' : 'Archived'}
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
                            <button
                              type='button'
                              disabled={Boolean(row.is_active) || activateTerm.isPending}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSetActiveTerm(
                                  Number(row.id),
                                  String(row.name ?? 'term')
                                );
                              }}
                              className='whitespace-nowrap rounded border border-border bg-surface-secondary px-2 py-1 text-caption font-medium text-text-secondary transition hover:bg-apple-green-50 hover:text-apple-green-700 disabled:cursor-not-allowed disabled:opacity-50'
                            >
                              {row.is_active ? 'Active' : 'Set Active'}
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
                              >
                                <Trash2 size={16} />
                              </button>
                            )}
                          </>
                        ) : (
                          <>
                        {tab !== 'Curriculum' && (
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
                        )}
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
                      <Button
                        type='button'
                        variant='secondary'
                        size='sm'
                        className='h-8 px-2 text-xs'
                        disabled={Boolean(row.is_active) || activateTerm.isPending}
                        onClick={() =>
                          handleSetActiveTerm(
                            Number(row.id),
                            String(row.name ?? 'term')
                          )
                        }
                      >
                        {row.is_active ? 'Active' : 'Set Active'}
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
                      {['Professors', 'Rooms', 'Subjects', 'Sections', 'Curriculum'].includes(tab) && (
                        <Button
                          type='button'
                          variant='secondary'
                          size='sm'
                          className='h-8 px-2 text-xs'
                          disabled={
                            updateProfessor.isPending ||
                            updateRoom.isPending ||
                            updateSubject.isPending ||
                            updateSection.isPending ||
                            updateCurriculum.isPending
                          }
                          onClick={() =>
                            handleToggleActive(
                              tab as
                                | 'Professors'
                                | 'Rooms'
                                | 'Subjects'
                                | 'Sections'
                                | 'Curriculum',
                              row
                            )
                          }
                        >
                          {row.is_active === false ? 'Activate' : 'Deactivate'}
                        </Button>
                      )}
                      <div className='flex gap-2'>
                        {tab !== 'Curriculum' && (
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
                        )}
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

      <SlideOverDrawer isOpen={drawer.open} onClose={closeDrawer}>
        <div className='flex shrink-0 items-center justify-between border-b border-border px-6 py-4'>
          <div>
            <h2 className='text-sm font-medium text-text-primary'>
              {drawer.mode === 'add' ? 'Add' : 'Edit'} {tabNoun(tab)}
            </h2>
            <p className='text-xs text-text-tertiary'>
              Fill in the essential fields and save.
            </p>
          </div>
          <button
            type='button'
            onClick={closeDrawer}
            className='shrink-0 rounded-full p-1.5 text-text-tertiary transition hover:bg-surface-secondary hover:text-text-primary'
          >
            <XIcon size={16} />
          </button>
        </div>

        <div className='flex-1 overflow-y-auto p-6'>
          <form
            key={`${drawer.tab}-${drawer.mode}-${String(drawer.item?.id ?? 'new')}`}
            onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget as HTMLFormElement;
            const formData = new FormData(form);
            const payload: Record<string, unknown> = {};
            formData.forEach((value, key) => {
              payload[key] = String(value);
            });
            handleDrawerSave(payload);
          }}>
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
                      <select
                        name='department_id'
                        className='h-10 rounded-lg border border-border bg-surface px-3 text-sm text-text-primary outline-none focus:border-apple-green-400 focus:ring-2 focus:ring-apple-green-100 transition-colors appearance-none bg-[url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2716%27 height=%2716%27 viewBox=%270 0 24 24%27 fill=%27none%27 stroke=%27%236b7280%27 stroke-width=%272%27 stroke-linecap=%27round%27 stroke-linejoin=%27round%27%3E%3Cpath d=%27m6 9 6 6 6-6%27/%3E%3C/svg%3E")] bg-right-3 bg-no-repeat pr-10'
                        required={true}
                        aria-required="true"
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
                      </select>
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
                    <select
                      name='room_type'
                      defaultValue={
                        drawer.mode === 'edit'
                          ? String(drawer.item!.room_type ?? 'general')
                          : 'general'
                      }
                      className='h-9 rounded-lg border border-border bg-surface px-2 text-xs text-text-primary outline-none focus:border-apple-green-400'
                    >
                      <option value='lecture'>Lecture</option>
                      <option value='laboratory'>Laboratory</option>
                      <option value='general'>General</option>
                    </select>
                  </div>
                  <div className='flex flex-col gap-1.5 sm:col-span-2'>
                    <label className='text-xs font-medium text-text-secondary'>
                      Department
                    </label>
                    <select
                      name='department'
                      defaultValue={
                        drawer.mode === 'edit' && drawer.item!.department != null
                          ? String(drawer.item!.department)
                          : ''
                      }
                      className='h-9 rounded-lg border border-border bg-surface px-2 text-xs text-text-primary outline-none focus:border-apple-green-400'
                    >
                      <option value=''>None</option>
                      {deptList.map((d) => (
                        <option key={d.id} value={String(d.id)}>
                          {d.name}
                        </option>
                      ))}
                    </select>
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
                    <select
                      aria-label='Add prerequisite subject'
                      value=''
                      onChange={(e) => {
                        const id = Number(e.target.value);
                        if (id && !selectedPrereqIds.includes(id)) {
                          setSelectedPrereqIds((prev) => [...prev, id]);
                        }
                      }}
                      className='h-9 rounded-lg border border-border bg-surface px-2 text-xs text-text-primary outline-none focus:border-apple-green-400'
                    >
                      <option value=''>Add prerequisite subject…</option>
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
                    </select>
                    {selectedPrereqIds.length > 0 && (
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
                    <select
                      name='semester'
                      defaultValue={
                        drawer.mode === 'edit' && drawer.item!.semester != null
                          ? String(drawer.item!.semester)
                          : ''
                      }
                      className='h-9 rounded-lg border border-border bg-surface px-2 text-xs text-text-primary outline-none focus:border-apple-green-400'
                    >
                      <option value=''>Any</option>
                      <option value='1'>1st Semester</option>
                      <option value='2'>2nd Semester</option>
                      <option value='3'>Summer</option>
                    </select>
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
                  <div className='flex flex-col gap-1.5'>
                    <label className='text-xs font-medium text-text-secondary'>
                      Lab hours
                    </label>
                    <input
                      name='lab_hours'
                      type='number'
                      defaultValue={
                        drawer.mode === 'edit'
                          ? Number(drawer.item!.lab_hours ?? 0)
                          : 0
                      }
                      className='h-9 rounded-lg border border-border bg-surface px-2 text-xs text-text-primary outline-none focus:border-apple-green-400'
                    />
                  </div>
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
                    <select
                      name='term'
                      className='h-9 rounded-lg border border-border bg-surface px-2 text-xs text-text-primary outline-none focus:border-apple-green-400'
                      defaultValue={drawer.mode === 'edit' ? String(drawer.item!.term ?? '') : ''}
                    >
                      <option value=''>None</option>
                      {termList.map((term) => (
                        <option key={term.id} value={String(term.id)}>
                          {term.name}
                        </option>
                      ))}
                    </select>
                  </div>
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
                    <select
                      name='section'
                      required
                      defaultValue=''
                      className='h-9 rounded-lg border border-border bg-surface px-2 text-xs text-text-primary outline-none focus:border-apple-green-400'
                    >
                      <option value='' disabled>
                        Select section
                      </option>
                      {sectionList
                        .filter((section) => section.is_active !== false)
                        .map((section) => (
                          <option key={section.id} value={String(section.id)}>
                            {section.name}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div className='flex flex-col gap-1.5 sm:col-span-2'>
                    <label className='text-xs font-medium text-text-secondary'>
                      Subject
                    </label>
                    <select
                      name='subject'
                      required
                      defaultValue=''
                      className='h-9 rounded-lg border border-border bg-surface px-2 text-xs text-text-primary outline-none focus:border-apple-green-400'
                    >
                      <option value='' disabled>
                        Select subject
                      </option>
                      {courseList
                        .filter((course) => course.is_active !== false)
                        .map((course) => (
                          <option key={course.id} value={String(course.id)}>
                            {course.code} — {course.title}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div className='flex flex-col gap-1.5 sm:col-span-2'>
                    <label className='text-xs font-medium text-text-secondary'>
                      Term
                    </label>
                    <select
                      name='term'
                      defaultValue={String(
                        termList.find((term) => term.is_active)?.id ?? ''
                      )}
                      className='h-9 rounded-lg border border-border bg-surface px-2 text-xs text-text-primary outline-none focus:border-apple-green-400'
                    >
                      <option value=''>All terms</option>
                      {termList.map((term) => (
                        <option key={term.id} value={String(term.id)}>
                          {term.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </>
            )}
            {tab === 'Academic Terms' && (
              <div className='grid grid-cols-1 gap-4 sm:grid-cols-2'>
                <div className='flex flex-col gap-1.5'>
                  <label className='text-xs font-medium text-text-secondary'>
                    Year
                  </label>
                  <input
                    name='year'
                    type='number'
                    min={2000}
                    max={2100}
                    required
                    defaultValue={new Date().getFullYear()}
                    className='h-9 rounded-lg border border-border bg-surface px-2 text-xs text-text-primary outline-none focus:border-apple-green-400'
                  />
                </div>
                <div className='flex flex-col gap-1.5'>
                  <label className='text-xs font-medium text-text-secondary'>
                    Semester
                  </label>
                  <select
                    name='semester'
                    defaultValue='1'
                    className='h-9 rounded-lg border border-border bg-surface px-2 text-xs text-text-primary outline-none focus:border-apple-green-400'
                  >
                    <option value='1'>1st Semester</option>
                    <option value='2'>2nd Semester</option>
                    <option value='3'>Summer</option>
                  </select>
                </div>
                <div className='flex flex-col gap-1.5'>
                  <label className='text-xs font-medium text-text-secondary'>
                    Start date
                  </label>
                  <input
                    name='start_date'
                    type='date'
                    required
                    className='h-9 rounded-lg border border-border bg-surface px-2 text-xs text-text-primary outline-none focus:border-apple-green-400'
                  />
                </div>
                <div className='flex flex-col gap-1.5'>
                  <label className='text-xs font-medium text-text-secondary'>
                    End date
                  </label>
                  <input
                    name='end_date'
                    type='date'
                    required
                    className='h-9 rounded-lg border border-border bg-surface px-2 text-xs text-text-primary outline-none focus:border-apple-green-400'
                  />
                </div>
              </div>
            )}
            <div className='mt-6 flex gap-3'>
              <button
                type='button'
                onClick={closeDrawer}
                className='flex-1 h-9 rounded-lg border border-border bg-surface-tertiary px-3 text-xs font-medium text-text-secondary transition hover:bg-surface-secondary'
              >
                Cancel
              </button>
              <button
                type='submit'
                disabled={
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
                  createCurriculum.isPending
                }
                className='flex-1 h-9 rounded-lg bg-apple-green-600 px-3 text-xs font-medium text-white transition hover:bg-apple-green-700 disabled:opacity-60'
              >
                {createRoom.isPending ||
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
                createCurriculum.isPending
                  ? 'Saving…'
                  : 'Save'}
              </button>
            </div>
          </form>
        </div>
      </SlideOverDrawer>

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
