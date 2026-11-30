import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { scheduleService } from '../services/Schedule.service';
import { invalidateScheduleData } from './Schedule.hooks';
import type {
  AvailabilityWindow,
  MeetingPreference,
  GenerateFromPublishedPayload,
  GenerateFromPublishedResponse,
} from '../types/Types';

const AVAILABILITY_KEY = ['professor-availability'] as const;

const normalizeTime = (time: string) => time.slice(0, 5);

function cachedWindows(
  qc: ReturnType<typeof useQueryClient>
): AvailabilityWindow[] {
  const data = qc.getQueryData<AvailabilityWindow[]>(AVAILABILITY_KEY);
  return Array.isArray(data) ? data : [];
}

function optimisticWindow(
  id: number,
  payload: {
    day: number;
    start_time: string;
    end_time: string;
    is_preferred?: boolean;
  }
): AvailabilityWindow {
  return {
    id,
    prof: 0,
    term: 0,
    day: payload.day,
    start_time: normalizeTime(payload.start_time),
    end_time: normalizeTime(payload.end_time),
    is_preferred: Boolean(payload.is_preferred),
  };
}

export function useProfessorPreferences(opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ['professor-preferences'],
    queryFn: () => scheduleService.getProfessorPreferences(),
    enabled: opts?.enabled ?? true,
  });
}

export function useCreateProfessorPreference() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      subject: number;
      section: number;
      meetings: MeetingPreference[];
    }) => scheduleService.createProfessorPreference(payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['professor-preferences'] });
      qc.invalidateQueries({ queryKey: ['department-head-submissions'] });
      qc.invalidateQueries({ queryKey: ['published-preferences'] });
      qc.invalidateQueries({ queryKey: ['professor-profile'] });
    },
  });
}

export function useUpdateProfessorPreference() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: number;
      payload: Partial<{
        subject: number;
        section: number;
        meetings: MeetingPreference[];
      }>;
    }) => scheduleService.updateProfessorPreference(id, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['professor-preferences'] });
      qc.invalidateQueries({ queryKey: ['department-head-submissions'] });
      qc.invalidateQueries({ queryKey: ['published-preferences'] });
      qc.invalidateQueries({ queryKey: ['professor-profile'] });
    },
  });
}

export function useDeleteProfessorPreference() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => scheduleService.deleteProfessorPreference(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['professor-preferences'] });
      qc.invalidateQueries({ queryKey: ['department-head-submissions'] });
      qc.invalidateQueries({ queryKey: ['published-preferences'] });
      qc.invalidateQueries({ queryKey: ['professor-profile'] });
    },
  });
}

export function useSubmitProfessorPreference() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => scheduleService.submitProfessorPreference(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['professor-preferences'] });
      qc.invalidateQueries({ queryKey: ['department-head-submissions'] });
      qc.invalidateQueries({ queryKey: ['published-preferences'] });
      qc.invalidateQueries({ queryKey: ['professor-profile'] });
    },
  });
}

export function useProfessorAvailability(opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ['professor-availability'],
    queryFn: () => scheduleService.getProfessorAvailability(),
    enabled: opts?.enabled ?? true,
  });
}

export function useCreateProfessorAvailability() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      day: number;
      start_time: string;
      end_time: string;
      is_preferred?: boolean;
    }) => scheduleService.createProfessorAvailability(payload),
    onMutate: async (payload) => {
      await qc.cancelQueries({ queryKey: AVAILABILITY_KEY });
      const previous = cachedWindows(qc);
      const tempId = -Date.now();
      qc.setQueryData<AvailabilityWindow[]>(AVAILABILITY_KEY, [
        ...previous,
        optimisticWindow(tempId, payload),
      ]);
      return { previous, tempId };
    },
    onSuccess: (created, _payload, context) => {
      const current = cachedWindows(qc).filter(
        (window) => window.id !== context?.tempId
      );
      qc.setQueryData<AvailabilityWindow[]>(AVAILABILITY_KEY, [
        ...current,
        created,
      ]);
    },
    onError: (_error, _payload, context) => {
      if (context?.previous) {
        qc.setQueryData(AVAILABILITY_KEY, context.previous);
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: AVAILABILITY_KEY });
    },
  });
}

export function useUpdateProfessorAvailability() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: number;
      payload: Partial<{
        day: number;
        start_time: string;
        end_time: string;
        is_preferred: boolean;
      }>;
    }) => scheduleService.updateProfessorAvailability(id, payload),
    onMutate: async ({ id, payload }) => {
      await qc.cancelQueries({ queryKey: AVAILABILITY_KEY });
      const previous =
        cachedWindows(qc);
      qc.setQueryData<AvailabilityWindow[]>(
        AVAILABILITY_KEY,
        previous.map((window) =>
          window.id === id
            ? {
                ...window,
                ...payload,
                start_time: payload.start_time
                  ? normalizeTime(payload.start_time)
                  : window.start_time,
                end_time: payload.end_time
                  ? normalizeTime(payload.end_time)
                  : window.end_time,
              }
            : window
        )
      );
      return { previous };
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) {
        qc.setQueryData(AVAILABILITY_KEY, context.previous);
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: AVAILABILITY_KEY });
    },
  });
}

export function useDeleteProfessorAvailability() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => scheduleService.deleteProfessorAvailability(id),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: AVAILABILITY_KEY });
      const previous =
        cachedWindows(qc);
      qc.setQueryData<AvailabilityWindow[]>(
        AVAILABILITY_KEY,
        previous.filter((window) => window.id !== id)
      );
      return { previous };
    },
    onError: (_error, _id, context) => {
      if (context?.previous) {
        qc.setQueryData(AVAILABILITY_KEY, context.previous);
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: AVAILABILITY_KEY });
    },
  });
}

export function useBulkReplaceAvailability() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      deletes,
      creates,
    }: {
      deletes: number[];
      creates: Array<{
        day: number;
        start_time: string;
        end_time: string;
        is_preferred?: boolean;
      }>;
    }) => {
      await Promise.all(
        deletes.map((id) =>
          scheduleService.deleteProfessorAvailability(id)
        )
      );
      await Promise.all(
        creates.map((payload) =>
          scheduleService.createProfessorAvailability(payload)
        )
      );
    },
    onMutate: async ({ deletes, creates }) => {
      await qc.cancelQueries({ queryKey: AVAILABILITY_KEY });
      const previous =
        cachedWindows(qc);
      const next = previous.filter(
        (window) => !deletes.includes(window.id)
      );
      creates.forEach((payload, index) => {
        next.push(optimisticWindow(-Date.now() - index, payload));
      });
      qc.setQueryData<AvailabilityWindow[]>(AVAILABILITY_KEY, next);
      return { previous };
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) {
        qc.setQueryData(AVAILABILITY_KEY, context.previous);
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: AVAILABILITY_KEY });
    },
  });
}

export function useDepartmentHeadSubmissions(opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ['department-head-submissions'],
    queryFn: () => scheduleService.getDepartmentHeadSubmissions(),
    enabled: opts?.enabled ?? true,
  });
}

export function usePublishPreference() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      action,
      notes,
    }: {
      id: number;
      action: 'publish' | 'reject';
      notes?: string;
    }) => scheduleService.publishPreference(id, action, notes),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['department-head-submissions'] });
      qc.invalidateQueries({ queryKey: ['professor-preferences'] });
      qc.invalidateQueries({ queryKey: ['published-preferences'] });
      qc.invalidateQueries({ queryKey: ['registrar-teachers'] });
      qc.invalidateQueries({ queryKey: ['professor-profile'] });
    },
  });
}

export function useBatchPublishPreferences() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      preferenceIds,
      action,
      notes,
    }: {
      preferenceIds: number[];
      action: 'publish' | 'reject';
      notes?: string;
    }) => scheduleService.batchPublishPreferences(preferenceIds, action, notes),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['department-head-submissions'] });
      qc.invalidateQueries({ queryKey: ['professor-preferences'] });
      qc.invalidateQueries({ queryKey: ['published-preferences'] });
      qc.invalidateQueries({ queryKey: ['registrar-teachers'] });
      qc.invalidateQueries({ queryKey: ['professor-profile'] });
    },
  });
}

export function usePublishedPreferences(termId?: number, opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ['published-preferences', termId],
    queryFn: () => scheduleService.getPublishedPreferences(termId),
    enabled: opts?.enabled ?? true,
  });
}

export function useGenerateFromPublished() {
  const qc = useQueryClient();
  return useMutation<
    GenerateFromPublishedResponse,
    Error,
    GenerateFromPublishedPayload
  >({
    mutationFn: (payload) => scheduleService.generateFromPublished(payload),
    onSuccess: () => {
      invalidateScheduleData(qc);
      qc.invalidateQueries({ queryKey: ['run-conflicts'] });
      qc.invalidateQueries({ queryKey: ['professor-schedule'] });
    },
  });
}