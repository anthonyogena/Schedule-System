import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateAssignmentPayload,
  Department,
  GenerateSchedulePayload,
  GenerateScheduleResponse,
  ScheduleCreatePayload,
} from '../types/Types';
import { scheduleService } from '../services/Schedule.service';
import { apiJson } from '../services/http';

function invalidateTermDependents(
  queryClient: ReturnType<typeof useQueryClient>
) {
  for (const key of [
    'terms',
    'teachers',
    'schedules',
    'all-assignments',
    'sections',
    'schedule-runs',
    'course-assignments',
    'registrar-all-assignments',
    'registrar-all-schedules',
    'registrar-teachers',
    'all-schedules',
    'run-conflicts',
    'professor-schedule',
    'professor-profile',
    'published-preferences',
    'department-head-submissions',
    'public-terms',
    'public-term-schedule',
    'public-term-sections',
    'student-schedule',
  ]) {
    queryClient.invalidateQueries({ queryKey: [key] });
  }
}

export function invalidateScheduleData(
  queryClient: ReturnType<typeof useQueryClient>
) {
  for (const key of [
    'registrar-all-schedules',
    'registrar-all-assignments',
    'schedules',
    'all-schedules',
    'schedule-runs',
    'all-assignments',
    'course-assignments',
    'professor-profile',
    'professor-schedule',
    'run-conflicts',
    'public-terms',
    'public-term-schedule',
    'public-term-sections',
    'student-schedule',
  ]) {
    queryClient.invalidateQueries({ queryKey: [key] });
  }
}

export function useSchedules(opts?: {
  teacherId?: number;
  departmentId?: number | null;
  scope?: 'department' | 'personal';
  runId?: number | null;
  poll?: boolean;
  enabled?: boolean;
}) {
  const teacherId = opts?.teacherId;
  const departmentId = opts?.departmentId;
  const scope = opts?.scope;
  const runId = opts?.runId;

  return useQuery({
    queryKey: [
      'schedules',
      teacherId,
      departmentId ?? null,
      scope ?? null,
      runId ?? null,
    ],
    queryFn: () =>
      scheduleService.getSchedules(teacherId, departmentId, scope, runId),
    enabled: opts?.enabled ?? true,
    refetchInterval: opts?.poll ? 3000 : false,
  });
}

export function useCourseAssignments(opts?: {
  teacherId?: number;
  enabled?: boolean;
}) {
  const teacherId = opts?.teacherId;

  return useQuery({
    queryKey: ['course-assignments', teacherId],
    queryFn: () => scheduleService.getMyAssignments(),
    enabled: opts?.enabled ?? true,
  });
}

export function useCourseComponents(opts?: {
  enabled?: boolean;
}) {
  return useQuery({
    queryKey: ['course-components'],
    queryFn: () => scheduleService.getCourseComponents(),
    enabled: opts?.enabled ?? true,
  });
}

export function useTerms(opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ['terms'],
    queryFn: () => scheduleService.getTerms(),
    enabled: opts?.enabled ?? true,
  });
}

export function useCreateTerm() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      year: number;
      semester: 1 | 2 | 3;
      start_date: string;
      end_date: string;
    }) => scheduleService.createTerm(payload),
    onSuccess: () => {
      invalidateTermDependents(queryClient);
    },
  });
}

export function useUpdateTerm() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: number;
      payload: Partial<{
        year: number;
        semester: 1 | 2 | 3;
        start_date: string;
        end_date: string;
      }>;
    }) => scheduleService.updateTerm(id, payload),
    onSuccess: () => {
      invalidateTermDependents(queryClient);
    },
  });
}

export function useActivateTerm() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => scheduleService.activateTerm(id),
    onSuccess: () => {
      invalidateTermDependents(queryClient);
    },
  });
}

export function useDeleteTerm() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => scheduleService.deleteTerm(id),
    onSuccess: () => {
      invalidateTermDependents(queryClient);
    },
  });
}

export function useCourses(opts?: {
  departmentId?: number;
  includeInactive?: boolean;
  enabled?: boolean;
}) {
  const departmentId = opts?.departmentId;
  const includeInactive = opts?.includeInactive;
  return useQuery({
    queryKey: ['courses', departmentId ?? null, includeInactive ?? false],
    queryFn: () => scheduleService.getCourses(departmentId, includeInactive),
    enabled: opts?.enabled ?? true,
  });
}

export function useSections(opts?: {
  termId?: number;
  includeInactive?: boolean;
  enabled?: boolean;
}) {
  const termId = opts?.termId;
  const includeInactive = opts?.includeInactive;

  return useQuery({
    queryKey: ['sections', termId, includeInactive ?? false],
    queryFn: () => scheduleService.getSections(termId, includeInactive),
    enabled: opts?.enabled ?? true,
  });
}

export function useRoomTypes(opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ['room-types'],
    queryFn: () => scheduleService.getRoomTypes(),
    enabled: opts?.enabled ?? true,
  });
}

export function useRooms(opts?: {
  includeInactive?: boolean;
  enabled?: boolean;
}) {
  const includeInactive = opts?.includeInactive;
  return useQuery({
    queryKey: ['rooms', includeInactive ?? false],
    queryFn: () => scheduleService.getRooms(includeInactive),
    enabled: opts?.enabled ?? true,
  });
}

export function useRoomSchedule(opts?: {
  roomId?: number;
  enabled?: boolean;
}) {
  return useQuery({
    queryKey: ['room-schedule', opts?.roomId],
    queryFn: () => scheduleService.getRoomSchedule(opts!.roomId!),
    enabled: opts?.enabled ?? false,
  });
}

export function useStudentSchedule(
  section: string,
  term?: string,
  opts?: { enabled?: boolean }
) {
  return useQuery({
    queryKey: ['student-schedule', section, term],
    queryFn: () => scheduleService.getStudentSchedule({ section, term }),
    enabled: opts?.enabled ?? !!section.trim(),
  });
}

export function useTeachers(opts?: {
  termId?: number | null;
  departmentId?: number;
  includeAll?: boolean;
  enabled?: boolean;
}) {
  const termId = opts?.termId ?? undefined;
  const departmentId = opts?.departmentId;
  const includeAll = opts?.includeAll;

  return useQuery({
    queryKey: ['teachers', termId, departmentId, includeAll ?? false],
    queryFn: () =>
      scheduleService.getTeachers(termId, departmentId, includeAll),
    enabled: opts?.enabled ?? true,
  });
}

export function useProfessorsByDepartment(opts?: {
  departmentId?: number;
  enabled?: boolean;
}) {
  const departmentId = opts?.departmentId;

  return useQuery({
    queryKey: ['professors-by-department', departmentId],
    queryFn: () => scheduleService.getTeachers(undefined, departmentId),
    enabled: opts?.enabled ?? Boolean(departmentId),
  });
}

export function useCandidateProfessors(opts?: {
  departmentId?: number;
  subjectId?: number;
  termId?: number;
  enabled?: boolean;
}) {
  const departmentId = opts?.departmentId;
  const subjectId = opts?.subjectId;
  const termId = opts?.termId;

  return useQuery({
    queryKey: [
      'candidate-professors',
      departmentId ?? null,
      subjectId ?? null,
      termId ?? null,
    ],
    queryFn: () =>
      scheduleService.getCandidateProfessors({
        departmentId,
        subjectId: subjectId as number,
        termId,
      }),
    enabled: (opts?.enabled ?? true) && Boolean(subjectId),
  });
}

export function useSubjectsByDepartment(opts?: {
  departmentId?: number;
  enabled?: boolean;
}) {
  const departmentId = opts?.departmentId;

  return useQuery({
    queryKey: ['subjects-by-department', departmentId],
    queryFn: () => scheduleService.getCourses(departmentId),
    enabled: opts?.enabled ?? Boolean(departmentId),
  });
}

export function useAllAssignments(opts?: {
  termId?: number | null;
  departmentId?: number | null;
  enabled?: boolean;
}) {
  const termId = opts?.termId ?? undefined;
  const departmentId = opts?.departmentId ?? undefined;

  return useQuery({
    queryKey: ['all-assignments', termId, departmentId],
    queryFn: () => scheduleService.getAllAssignments(termId, departmentId),
    enabled: opts?.enabled ?? true,
  });
}

export function useAllSchedules(opts?: {
  termId?: number | null;
  poll?: boolean;
  enabled?: boolean;
}) {
  const termId = opts?.termId ?? undefined;

  return useQuery({
    queryKey: ['all-schedules', termId],
    queryFn: () => scheduleService.getAllSchedules(termId),
    enabled: opts?.enabled ?? true,
    refetchInterval: opts?.poll ? 3000 : false,
  });
}

export function useScheduleRuns(opts?: { poll?: boolean; enabled?: boolean }) {
  return useQuery({
    queryKey: ['schedule-runs'],
    queryFn: () => scheduleService.getScheduleRuns(),
    enabled: opts?.enabled ?? true,
    refetchInterval: opts?.poll ? 3000 : false,
  });
}

export function useDeleteScheduleRun() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (runId: number) => scheduleService.deleteScheduleRun(runId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['schedule-runs'] });
      queryClient.invalidateQueries({ queryKey: ['schedules'] });
      queryClient.invalidateQueries({ queryKey: ['run-conflicts'] });
    },
  });
}

export function useClearUnpublishedScheduleRuns() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => scheduleService.clearUnpublishedScheduleRuns(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['schedule-runs'] });
      queryClient.invalidateQueries({ queryKey: ['schedules'] });
      queryClient.invalidateQueries({ queryKey: ['run-conflicts'] });
    },
  });
}

export function useProfessorProfile(opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ['professor-profile'],
    queryFn: () => scheduleService.getProfessorProfile(),
    enabled: opts?.enabled ?? true,
  });
}

export function useProfessorSchedule(opts?: {
  runId?: number;
  enabled?: boolean;
}) {
  return useQuery({
    queryKey: ['professor-schedule', opts?.runId],
    queryFn: () => scheduleService.getProfessorSchedule(opts?.runId),
    enabled: opts?.enabled ?? true,
  });
}

export function useUsers(opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ['users'],
    queryFn: () => scheduleService.getUsers(),
    enabled: opts?.enabled ?? true,
  });
}

export function useDepartments(opts?: {
  headed?: 'me';
  enabled?: boolean;
}) {
  return useQuery({
    queryKey: ['departments', opts?.headed],
    queryFn: () => scheduleService.getDepartments({ headed: opts?.headed }),
    enabled: opts?.enabled ?? true,
  });
}

export function useImportCommit() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      previewToken,
      selectedKeys,
      termId,
      autoAssign,
    }: {
      previewToken: string;
      selectedKeys?: string[];
      termId?: number | null;
      autoAssign?: boolean;
    }) =>
      scheduleService.importCommit(previewToken, selectedKeys, {
        academicTermId: termId,
        autoAssign,
      }),
    onSuccess: () => {
      invalidateScheduleData(queryClient);
      for (const key of [
        'import-batches',
        'terms',
        'teachers',
        'registrar-teachers',
        'users',
        'courses',
        'sections',
        'rooms',
        'departments',
        'professors-by-department',
        'subjects-by-department',
        'section-subjects',
        'professor-subjects',
        'published-preferences',
        'department-head-submissions',
      ]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}

export function useCreateRegistrarSchedule() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      runId,
      payload,
    }: {
      runId: number;
      payload: ScheduleCreatePayload;
    }) => scheduleService.createSchedule(runId, payload),
    onSuccess: () => {
      invalidateScheduleData(queryClient);
      queryClient.invalidateQueries({ queryKey: ['run-conflicts'] });
      queryClient.invalidateQueries({ queryKey: ['schedule-runs'] });
    },
  });
}

export function useCreateSchedule() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      runId,
      payload,
    }: {
      runId: number;
      payload: ScheduleCreatePayload;
    }) => scheduleService.createSchedule(runId, payload),
    onSuccess: () => {
      invalidateScheduleData(queryClient);
      queryClient.invalidateQueries({ queryKey: ['run-conflicts'] });
      queryClient.invalidateQueries({ queryKey: ['schedule-runs'] });
    },
  });
}

/* ---------- Registrar hooks (moved from Registrar.hooks.ts and GenerateManagement.hooks.ts) ---------- */

export function useCourseAssignmentsByTeacher(opts?: {
  teacherId?: number;
  enabled?: boolean;
}) {
  const teacherId = opts?.teacherId;

  return useQuery({
    queryKey: ['registrar-course-assignments', teacherId],
    queryFn: () => scheduleService.getCourseAssignments(teacherId),
    enabled: opts?.enabled ?? true,
  });
}

export function useCreateAssignment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: CreateAssignmentPayload) =>
      scheduleService.createAssignment(payload),
    onSuccess: () => {
      for (const key of [
        'registrar-all-assignments',
        'all-assignments',
        'course-assignments',
        'registrar-course-assignments',
        'schedules',
        'registrar-all-schedules',
        'department-load-submissions',
      ]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}

export function useUpdateAssignment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: number;
      payload: Partial<{
        prof: number;
        subject: number;
        section: number;
        term: number;
        meetings: {
          order: number;
          mode: 'sync' | 'lab' | 'async';
          duration_slots: number;
        }[];
      }>;
    }) => scheduleService.updateAssignment(id, payload),
    onSuccess: () => {
      for (const key of [
        'registrar-all-assignments',
        'all-assignments',
        'course-assignments',
        'registrar-course-assignments',
        'schedules',
        'registrar-all-schedules',
        'department-load-submissions',
      ]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}

export function useDeleteAssignment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => scheduleService.deleteAssignment(id),
    onSuccess: () => {
      for (const key of [
        'registrar-all-assignments',
        'all-assignments',
        'course-assignments',
        'registrar-course-assignments',
        'schedules',
        'registrar-all-schedules',
        'department-load-submissions',
      ]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}

export function useDepartmentLoadSubmissions(termId?: number | null) {
  return useQuery({
    queryKey: ['department-load-submissions', termId ?? null],
    queryFn: () => scheduleService.getDepartmentLoadSubmissions(termId),
  });
}

export function useUpdateDepartmentLoadSubmissionStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      departmentId,
      payload,
    }: {
      departmentId: number;
      payload: {
        term_id?: number | null;
        action: 'submit' | 'reopen' | 'lock' | 'unlock';
        notes?: string;
      };
    }) => scheduleService.updateDepartmentLoadSubmissionStatus(departmentId, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['department-load-submissions'] });
    },
  });
}

export function useImportPreview() {
  return useMutation({
    mutationFn: ({
      file,
      termId,
    }: {
      file: File;
      termId?: number | null;
    }) => scheduleService.importPreview(file, termId),
  });
}

export function useImportBatches(opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ['import-batches'],
    queryFn: () => scheduleService.getImportBatches(),
    enabled: opts?.enabled ?? true,
  });
}

export function useRollbackImportBatch() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (batchId: number) =>
      scheduleService.rollbackImportBatch(batchId),
    onSuccess: () => {
      invalidateScheduleData(queryClient);
      invalidateTermDependents(queryClient);
      for (const key of [
        'import-batches',
        'teachers',
        'registrar-teachers',
        'users',
        'courses',
        'sections',
        'rooms',
        'departments',
        'professors-by-department',
        'subjects-by-department',
        'section-subjects',
        'professor-subjects',
        'published-preferences',
        'department-head-submissions',
        'run-conflicts',
      ]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}

export function useDeleteImportBatch() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (batchId: number) =>
      scheduleService.deleteImportBatch(batchId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['import-batches'] });
    },
  });
}

export function useImportTemplate() {
  return useMutation({
    mutationFn: (format: 'xlsx' | 'csv') =>
      scheduleService.downloadImportTemplate(format),
  });
}

export function useGenerateSchedule() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ['generate-schedule'],
    mutationFn: (payload: GenerateSchedulePayload) =>
      scheduleService.generateSchedule(payload),
    onSettled: () => {
      invalidateScheduleData(queryClient);
    },
  });
}

export function useRunClasses() {
  return useMutation({
    mutationFn: (runId: number) =>
      scheduleService.getRunClasses(runId),
  });
}

export function usePublishRun() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (runId: number) =>
      scheduleService.publishRun(runId),
    onSuccess: () => {
      invalidateScheduleData(queryClient);
      invalidateTermDependents(queryClient);
      queryClient.invalidateQueries({ queryKey: ['run-conflicts'] });
      queryClient.invalidateQueries({ queryKey: ['professor-schedule'] });
    },
  });
}

export function useUpdateScheduledClass() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      runId,
      classId,
      data,
    }: {
      runId: number;
      classId: number;
      data: {
        room?: number | null;
        day?: number;
        start_time?: string;
        duration_slots?: number;
        mode?: string | null;
        prof_id?: number;
        subject_id?: number;
        section_id?: number;
      };
    }) =>
      scheduleService.updateScheduledClass(runId, classId, data),
    onSuccess: () => {
      invalidateScheduleData(queryClient);
      queryClient.invalidateQueries({ queryKey: ['run-conflicts'] });
      queryClient.invalidateQueries({ queryKey: ['professor-schedule'] });
      queryClient.invalidateQueries({ queryKey: ['schedule-runs'] });
    },
  });
}

export function useDeleteScheduledClass() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      runId,
      classId,
    }: {
      runId: number;
      classId: number;
    }) => scheduleService.deleteScheduledClass(runId, classId),
    onSuccess: () => {
      invalidateScheduleData(queryClient);
      queryClient.invalidateQueries({ queryKey: ['run-conflicts'] });
      queryClient.invalidateQueries({ queryKey: ['professor-schedule'] });
      queryClient.invalidateQueries({ queryKey: ['schedule-runs'] });
    },
  });
}

/* ---------- Master Data CRUD hooks ---------- */

export function useCreateRoom() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      name: string;
      capacity: number;
      department?: number | null;
      building?: string;
      room_type?: string;
      is_active?: boolean;
    }) => scheduleService.createRoom(payload),
    onSuccess: () => {
      invalidateScheduleData(queryClient);
      queryClient.invalidateQueries({ queryKey: ['rooms'] });
    },
  });
}

export function useUpdateRoom() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: {
      id: number;
      payload: Partial<{
        name: string;
        capacity: number;
        department: number | null;
        building: string;
        room_type: string;
        is_active: boolean;
      }>;
    }) => scheduleService.updateRoom(id, payload),
    onSuccess: () => {
      invalidateScheduleData(queryClient);
      queryClient.invalidateQueries({ queryKey: ['rooms'] });
    },
  });
}

export function useDeleteRoom() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => scheduleService.deleteRoom(id),
    onSuccess: () => {
      invalidateScheduleData(queryClient);
      queryClient.invalidateQueries({ queryKey: ['rooms'] });
    },
  });
}

export function useCreateSubject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      code: string;
      title: string;
      description?: string;
      prerequisite_ids?: number[];
      units: number;
      lec_hours?: number;
      lab_hours?: number;
      has_lab?: boolean;
      semester?: 1 | 2 | 3 | null;
    }) => scheduleService.createSubject(payload),
    onSuccess: () => {
      invalidateScheduleData(queryClient);
      for (const key of [
        'courses',
        'subjects-by-department',
        'section-subjects',
        'professor-subjects',
        'published-preferences',
      ]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}

export function useUpdateSubject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: {
      id: number;
      payload: Partial<{
        code: string;
        title: string;
        description: string;
        prerequisite_ids: number[];
        units: number;
        lec_hours: number;
        lab_hours: number;
        has_lab: boolean;
        semester: 1 | 2 | 3 | null;
        is_active: boolean;
      }>;
    }) => scheduleService.updateSubject(id, payload),
    onSuccess: () => {
      invalidateScheduleData(queryClient);
      for (const key of [
        'courses',
        'subjects-by-department',
        'section-subjects',
        'professor-subjects',
        'published-preferences',
      ]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}

export function useDeleteSubject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => scheduleService.deleteSubject(id),
    onSuccess: () => {
      invalidateScheduleData(queryClient);
      for (const key of [
        'courses',
        'subjects-by-department',
        'section-subjects',
        'professor-subjects',
        'published-preferences',
      ]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}

export function useCreateSection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      name: string;
      headcount: number;
      program?: string | null;
      year_level?: number | null;
      term?: number | null;
      is_active?: boolean;
    }) => scheduleService.createSection(payload),
    onSuccess: () => {
      invalidateScheduleData(queryClient);
      queryClient.invalidateQueries({ queryKey: ['sections'] });
      queryClient.invalidateQueries({ queryKey: ['section-subjects'] });
    },
  });
}

export function useUpdateSection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: {
      id: number;
      payload: Partial<{
        name: string;
        headcount: number;
        program: string | null;
        year_level: number | null;
        term: number | null;
        is_active: boolean;
      }>;
    }) => scheduleService.updateSection(id, payload),
    onSuccess: () => {
      invalidateScheduleData(queryClient);
      queryClient.invalidateQueries({ queryKey: ['sections'] });
      queryClient.invalidateQueries({ queryKey: ['section-subjects'] });
      queryClient.invalidateQueries({ queryKey: ['public-term-sections'] });
    },
  });
}

export function useDeleteSection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => scheduleService.deleteSection(id),
    onSuccess: () => {
      invalidateScheduleData(queryClient);
      queryClient.invalidateQueries({ queryKey: ['sections'] });
      queryClient.invalidateQueries({ queryKey: ['section-subjects'] });
      queryClient.invalidateQueries({ queryKey: ['public-term-sections'] });
    },
  });
}

export function useCreateProfessor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      user_email: string;
      user_password?: string;
      user_is_staff?: boolean;
      department_id?: number | null;
      max_daily_hours?: number;
      max_consecutive?: number;
      department_head?: boolean;
    }) => scheduleService.createProfessor(payload),
    onSuccess: () => {
      invalidateScheduleData(queryClient);
      for (const key of [
        'teachers',
        'users',
        'registrar-teachers',
        'professors-by-department',
        'department-head-submissions',
        'published-preferences',
      ]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}

export function useUpdateProfessor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: {
      id: number;
      payload: Partial<{
        user_email: string;
        user_password?: string;
        user_is_staff?: boolean;
        department_id: number | null;
        max_daily_hours: number;
        max_consecutive: number;
        department_head: boolean;
        is_active: boolean;
      }>;
    }) => scheduleService.updateProfessor(id, payload),
    onSuccess: () => {
      invalidateScheduleData(queryClient);
      for (const key of [
        'teachers',
        'users',
        'registrar-teachers',
        'professors-by-department',
        'department-head-submissions',
        'published-preferences',
      ]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}

export function useDeleteProfessor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => scheduleService.deleteProfessor(id),
    onSuccess: () => {
      invalidateScheduleData(queryClient);
      for (const key of [
        'teachers',
        'users',
        'registrar-teachers',
        'professors-by-department',
        'department-head-submissions',
        'published-preferences',
      ]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}

export function useCreateDepartment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: { name: string; head?: number | null }) =>
      scheduleService.createDepartment(payload),
    onSuccess: () => {
      invalidateScheduleData(queryClient);
      for (const key of [
        'departments',
        'teachers',
        'registrar-teachers',
        'professors-by-department',
        'rooms',
        'courses',
        'sections',
      ]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}

export function useUpdateDepartment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: number;
      payload: Partial<{ name: string; head: number | null }>;
    }) => scheduleService.updateDepartment(id, payload),
    onSuccess: (updated) => {
      // Apply the PATCH response immediately so head/head_name/head_email do
      // not wait on the refetch.
      queryClient.setQueryData<Department[]>(
        ['departments', undefined],
        (departments) =>
          departments?.map((department) =>
            department.id === updated.id ? updated : department
          )
      );
      queryClient.invalidateQueries({ queryKey: ['departments'] });
      invalidateScheduleData(queryClient);
      for (const key of [
        'teachers',
        'registrar-teachers',
        'professors-by-department',
        'rooms',
        'courses',
        'sections',
      ]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}

export function useDeleteDepartment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => scheduleService.deleteDepartment(id),
    onSuccess: () => {
      invalidateScheduleData(queryClient);
      for (const key of [
        'departments',
        'teachers',
        'registrar-teachers',
        'professors-by-department',
        'rooms',
        'courses',
        'sections',
      ]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}

export function useProfessorSubjects(departmentId?: number) {
  return useQuery({
    queryKey: ['professor-subjects', departmentId],
    queryFn: () => scheduleService.getProfessorSubjects(departmentId as number),
    enabled: Boolean(departmentId),
  });
}

export function useCreateProfessorSubject(departmentId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      professor_id: number;
      subject_id: number;
      is_preferred?: boolean;
      modality?: 'synchronous' | 'asynchronous';
    }) => scheduleService.createProfessorSubject(departmentId, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['professor-subjects', departmentId],
      });
      // The department-scoped subject list is derived from qualifications.
      queryClient.invalidateQueries({ queryKey: ['subjects-by-department'] });
      for (const key of [
        'all-assignments',
        'registrar-all-assignments',
        'course-assignments',
        'registrar-course-assignments',
        'schedules',
        'registrar-all-schedules',
      ]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}

export function useUpdateProfessorSubject(departmentId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      assignmentId,
      payload,
    }: {
      assignmentId: number;
      payload: {
        professor_id?: number;
        subject_id?: number;
        modality?: 'synchronous' | 'asynchronous';
        is_preferred?: boolean;
      };
    }) =>
      scheduleService.updateProfessorSubject(
        departmentId,
        assignmentId,
        payload
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['professor-subjects', departmentId],
      });
      queryClient.invalidateQueries({ queryKey: ['subjects-by-department'] });
      for (const key of [
        'all-assignments',
        'registrar-all-assignments',
        'course-assignments',
        'registrar-course-assignments',
        'schedules',
        'registrar-all-schedules',
      ]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}

export function useDeleteProfessorSubject(departmentId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (assignmentId: number) =>
      scheduleService.deleteProfessorSubject(departmentId, assignmentId),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['professor-subjects', departmentId],
      });
      // The department-scoped subject list is derived from qualifications.
      queryClient.invalidateQueries({ queryKey: ['subjects-by-department'] });
      for (const key of [
        'all-assignments',
        'registrar-all-assignments',
        'course-assignments',
        'registrar-course-assignments',
        'schedules',
        'registrar-all-schedules',
      ]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}

export function useSectionSubjects(opts?: {
  sectionId?: number;
  includeInactive?: boolean;
}) {
  const sectionId = opts?.sectionId;
  const includeInactive = opts?.includeInactive;
  return useQuery({
    queryKey: ['section-subjects', sectionId ?? null, includeInactive ?? false],
    queryFn: () => scheduleService.getSectionSubjects(sectionId, includeInactive),
  });
}

export function useUpdateSectionSubject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: number;
      payload: Partial<{
        section: number;
        subject: number;
        term: number | null;
        is_active: boolean;
      }>;
    }) => scheduleService.updateSectionSubject(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['section-subjects'] });
      for (const key of [
        'all-assignments',
        'registrar-all-assignments',
        'schedules',
        'registrar-all-schedules',
        'schedule-runs',
      ]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}

export function useCreateSectionSubject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      section: number;
      subject: number;
      term?: number | null;
    }) => scheduleService.createSectionSubject(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['section-subjects'] });
      for (const key of [
        'all-assignments',
        'registrar-all-assignments',
        'schedules',
        'registrar-all-schedules',
        'schedule-runs',
      ]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}

export function useDeleteSectionSubject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => scheduleService.deleteSectionSubject(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['section-subjects'] });
      for (const key of [
        'all-assignments',
        'registrar-all-assignments',
        'schedules',
        'registrar-all-schedules',
        'schedule-runs',
      ]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}

export function useAutoAssign() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload?: {
      term_id?: number | null;
      replace_auto?: boolean;
      department_id?: number | null;
    }) => scheduleService.autoAssign(payload),
    onSuccess: () => {
      invalidateScheduleData(queryClient);
      invalidateTermDependents(queryClient);
      for (const key of [
        'all-assignments',
        'registrar-all-assignments',
        'schedule-runs',
        'schedules',
        'registrar-all-schedules',
        'course-assignments',
        'registrar-course-assignments',
        'run-conflicts',
        'professor-schedule',
      ]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}

export function useUpdateAssignmentModality() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      mode,
    }: {
      id: number;
      mode: 'sync' | 'async';
    }) => scheduleService.updateAssignmentModality(id, mode),
    onSuccess: () => {
      for (const key of [
        'all-assignments',
        'registrar-all-assignments',
        'course-assignments',
        'registrar-course-assignments',
        'schedules',
        'registrar-all-schedules',
        'department-head-submissions',
        'published-preferences',
      ]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}

export function useClearScheduledClasses() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (runId: number) =>
      scheduleService.clearScheduledClasses(runId),
    onSuccess: () => {
      invalidateScheduleData(queryClient);
      queryClient.invalidateQueries({ queryKey: ['run-conflicts'] });
      queryClient.invalidateQueries({ queryKey: ['professor-schedule'] });
      queryClient.invalidateQueries({ queryKey: ['schedule-runs'] });
    },
  });
}

export function useExportSchedule() {
  return useMutation({
    mutationFn: (params: {
      runId: number;
      format: string;
      departmentId?: number | null;
    }) => scheduleService.exportSchedule(params),
  });
}

/* ---------- Algorithm comparison hooks ---------- */

export function useCompareAlgorithms() {
  const generateSchedule = useGenerateSchedule();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      timeLimitS,
      termId,
    }: {
      timeLimitS?: number;
      termId?: number;
    }) => {
      const algorithms: GenerateSchedulePayload['algorithm'][] = [
        'greedy',
        'min_conflicts',
        'backtracking',
      ];
      const results: GenerateScheduleResponse[] = [];

      for (const algorithm of algorithms) {
        const result = await generateSchedule.mutateAsync({
          algorithm,
          time_limit_s: timeLimitS,
          term_id: termId,
        });
        results.push(result);
      }

      return results;
    },
    onSuccess: () => {
      invalidateScheduleData(queryClient);
      queryClient.invalidateQueries({ queryKey: ['registrar-all-assignments'] });
      queryClient.invalidateQueries({ queryKey: ['run-conflicts'] });
    },
  });
}

/* ---------- Conflict resolution hooks ---------- */

const BACKEND_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8000';

const fetchConflicts = async (runId: number) => {
  return apiJson(
    `${BACKEND_URL}/api/admin/schedules/runs/${runId}/conflicts/`,
  );
};

export function useGetConflicts() {
  return useMutation({
    mutationFn: fetchConflicts,
  });
}

export function useRunConflicts(runId: number | null | undefined) {
  return useQuery({
    queryKey: ['run-conflicts', runId],
    queryFn: () => fetchConflicts(runId as number),
    enabled: !!runId,
  });
}

export function useResolveConflict() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      conflictId,
      resolutionType,
      resolutionDetails,
    }: {
      conflictId: number;
      resolutionType: string;
      resolutionDetails?: Record<string, unknown>;
    }) => {
      const response = await fetch(
        `/api/admin/conflict-resolutions/${conflictId}/resolve/`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            resolution_type: resolutionType,
            resolution_details: resolutionDetails,
          }),
        },
      );
      if (!response.ok) throw new Error('Failed to resolve conflict');
      return response.json();
    },
    onSuccess: () => {
      invalidateScheduleData(queryClient);
      queryClient.invalidateQueries({ queryKey: ['run-conflicts'] });
      queryClient.invalidateQueries({ queryKey: ['schedule-runs'] });
      queryClient.invalidateQueries({ queryKey: ['professor-schedule'] });
    },
  });
}

export function useIgnoreConflict() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (conflictId: number) => {
      const response = await fetch(
        `/api/admin/conflict-resolutions/${conflictId}/ignore/`,
        {
          method: 'POST',
        },
      );
      if (!response.ok) throw new Error('Failed to ignore conflict');
      return response.json();
    },
    onSuccess: () => {
      invalidateScheduleData(queryClient);
      queryClient.invalidateQueries({ queryKey: ['run-conflicts'] });
      queryClient.invalidateQueries({ queryKey: ['schedule-runs'] });
      queryClient.invalidateQueries({ queryKey: ['professor-schedule'] });
    },
  });
}

/* ---------- Public Schedule Hooks (no auth required) ---------- */

export function usePublicTerms(opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ['public-terms'],
    queryFn: () => scheduleService.getPublicTerms(),
    enabled: opts?.enabled ?? true,
  });
}

export function usePublicTermSchedule(termCode: string, opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ['public-term-schedule', termCode],
    queryFn: () => scheduleService.getPublicTermSchedule(termCode),
    enabled: (opts?.enabled ?? true) && !!termCode,
  });
}

export function usePublicTermSections(termCode: string, opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ['public-term-sections', termCode],
    queryFn: () => scheduleService.getPublicTermSections(termCode),
    enabled: (opts?.enabled ?? true) && !!termCode,
  });
}
