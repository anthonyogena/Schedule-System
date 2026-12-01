// pages/registrar/services/GenerateManagementService.ts
import type {
  GenerateSchedulePayload,
  GenerateScheduleResponse,
  ResolveUnplacedResponse,
  ScheduledClass,
  UnplacedOptionsResponse,
} from '../types/Types';
import { apiFetch, apiJson } from './http';

class GenerateManagementService {
  async generateSchedule(
    payload: GenerateSchedulePayload
  ): Promise<GenerateScheduleResponse> {
    const response = await apiFetch(`${BASE_URL()}/api/schedules/generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      throw new Error('Unable to generate schedule');
    }

    const data: GenerateScheduleResponse = await response.json();

    return data;
  }

  async getRunClasses(runId: number): Promise<ScheduledClass[]> {
    const data: ScheduledClass[] = await apiJson(
      `${BASE_URL()}/api/schedules/runs/${runId}/classes/`
    );

    return data;
  }

  async publishRun(
    runId: number,
    allowPartial = false
  ): Promise<{ id: number; published: boolean; status: string; partial: boolean }> {
    const response = await apiFetch(
      `${BASE_URL()}/api/admin/schedules/runs/${runId}/publish/`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ published: true, allow_partial: allowPartial }),
      }
    );

    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || 'Unable to publish schedule');
    }

    return await response.json();
  }

  async getUnplacedOptions(
    runId: number,
    meetingId: number,
    allowGeneral: boolean
  ): Promise<UnplacedOptionsResponse> {
    const suffix = allowGeneral ? '?allow_general=1' : '';
    return apiJson(
      `${BASE_URL()}/api/admin/schedules/runs/${runId}/unplaced/${meetingId}/options/${suffix}`
    );
  }

  async resolveUnplaced(
    runId: number,
    meetingId: number,
    payload: {
      day: number;
      start_time: string;
      room_id: number | null;
      allow_general: boolean;
      prof_id?: number | null;
      allow_caps?: boolean;
    }
  ): Promise<ResolveUnplacedResponse> {
    const response = await apiFetch(
      `${BASE_URL()}/api/admin/schedules/runs/${runId}/unplaced/${meetingId}/resolve/`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      }
    );

    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || 'Unable to place this meeting');
    }

    return await response.json();
  }
}

function BASE_URL() {
  return import.meta.env.VITE_API_URL ?? 'http://localhost:8000';
}

export const generateManagementService = new GenerateManagementService();
