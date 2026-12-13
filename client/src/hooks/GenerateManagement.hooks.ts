import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateAssignmentPayload,
  GenerateSchedulePayload,
  ScheduleCreatePayload,
} from '../types/Types';
import { scheduleService } from '../services/Schedule.service';
import { generateManagementService } from '../services/GenerateManagementService';
import { invalidateScheduleData } from './Schedule.hooks';

export function useTeachers(opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ['registrar-teachers'],
    queryFn: () => scheduleService.getTeachers(),
    enabled: opts?.enabled ?? true,
  });
}

export function useAllAssignments(opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ['registrar-all-assignments'],
    queryFn: () => scheduleService.getAllAssignments(),
    enabled: opts?.enabled ?? true,
  });
}

export function useAllSchedules(opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ['registrar-all-schedules'],
    queryFn: () => scheduleService.getAllSchedules(),
    enabled: opts?.enabled ?? true,
  });
}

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

export function useCreateRegistrarSchedule() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: ScheduleCreatePayload) =>
      scheduleService.createSchedule(payload),
    onSuccess: () => {
      invalidateScheduleData(queryClient);
      queryClient.invalidateQueries({ queryKey: ['run-conflicts'] });
      queryClient.invalidateQueries({ queryKey: ['schedule-runs'] });
    },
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
      ]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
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
      generateManagementService.getRunClasses(runId),
  });
}

export function usePublishRun() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      runId,
      allowPartial = false,
    }: {
      runId: number;
      allowPartial?: boolean;
    }) => generateManagementService.publishRun(runId, allowPartial),
    onSuccess: () => {
      invalidateScheduleData(queryClient);
      queryClient.invalidateQueries({ queryKey: ['schedule-runs'] });
      queryClient.invalidateQueries({ queryKey: ['run-conflicts'] });
      queryClient.invalidateQueries({ queryKey: ['professor-schedule'] });
    },
  });
}

export function useUnplacedOptions(
  runId: number | null | undefined,
  meetingId: number | null,
  allowGeneral: boolean
) {
  return useQuery({
    queryKey: ['unplaced-options', runId, meetingId, allowGeneral],
    queryFn: () =>
      generateManagementService.getUnplacedOptions(
        runId as number,
        meetingId as number,
        allowGeneral
      ),
    enabled: Boolean(runId && meetingId),
  });
}

export function useResolveUnplaced() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      runId,
      meetingId,
      payload,
    }: {
      runId: number;
      meetingId: number;
      payload: {
        day: number;
        start_time: string;
        room_id: number | null;
        allow_general: boolean;
        prof_id?: number | null;
        allow_caps?: boolean;
      };
    }) =>
      generateManagementService.resolveUnplaced(runId, meetingId, payload),
    onSuccess: (_data, variables) => {
      invalidateScheduleData(queryClient);
      queryClient.invalidateQueries({ queryKey: ['schedule-runs'] });
      queryClient.invalidateQueries({
        queryKey: ['run-conflicts', variables.runId],
      });
      queryClient.invalidateQueries({ queryKey: ['professor-schedule'] });
      queryClient.invalidateQueries({ queryKey: ['unplaced-options'] });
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
      queryClient.invalidateQueries({ queryKey: ['schedule-runs'] });
      queryClient.invalidateQueries({ queryKey: ['professor-schedule'] });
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
      queryClient.invalidateQueries({ queryKey: ['schedule-runs'] });
      queryClient.invalidateQueries({ queryKey: ['professor-schedule'] });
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
      queryClient.invalidateQueries({ queryKey: ['schedule-runs'] });
      queryClient.invalidateQueries({ queryKey: ['professor-schedule'] });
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
