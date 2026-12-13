// pages/registrar/RegistrarScheduleManagementPage.tsx
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import {
  AlertTriangle,
  ChevronDown,
  Download,
  FileSpreadsheet,
  History,
  Loader2,
  Lock,
  RotateCcw,
  Sparkles,
  Unlock,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  useDepartmentLoadSubmissions,
  useDepartments,
  useImportBatches,
  useImportCommit,
  useImportPreview,
  useImportTemplate,
  useRollbackImportBatch,
  useRunConflicts,
  useTerms,
  useUpdateDepartmentLoadSubmissionStatus,
} from '../../hooks/Schedule.hooks';
import {
  useGenerateSchedule,
  usePublishRun,
} from '../../hooks/GenerateManagement.hooks';
import { useQueryClient } from '@tanstack/react-query';
import { useMe } from '../../hooks/useAuth';
import { useToast } from '../../hooks/useToast';
import { DesktopRecommendedBanner } from '../../components/shared/DesktopRecommendedBanner';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  EmptyState,
  IconButton,
  LinkButton,
  PageHeader,
  SegmentedControl,
  SelectField,
  Table,
  TableContainer,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from '../../components/ui';
import { cn } from '../../lib/cn';
import { apiErrorMessage } from '../../services/http';
import { ResolveUnplacedModal } from '../../components/registrar/ResolveUnplacedModal';
import {
  rememberImportBatch,
  recentImportBatchId,
} from '../../services/recentImport';
import type {
  AutoAssignResult,
  GenerateSchedulePayload,
  GenerateScheduleResponse,
  ImportBatch,
  ImportPreviewItem,
  ImportPreviewResponse,
  UnplacedMeeting,
} from '../../types/Types';

const ALLOWED_EXTENSIONS = ['.xlsx', '.xls', '.csv'];

type PreviewTab =
  | 'all'
  | 'Professors'
  | 'Subjects'
  | 'SectionsRooms'
  | 'Assignments'
  | 'Curriculum'
  | 'Errors';

type PreviewFilter = 'all' | 'create' | 'update' | 'error';

interface SheetItem {
  sheet: string;
  item: ImportPreviewItem;
}

// Mirrors TEMPLATE_ALL_SHEETS / TEMPLATE_COLUMNS in backend/data_transfer/import_utils.py.
const FORMAT_GUIDE_SHEETS = [
  'Departments',
  'Rooms',
  'Subjects',
  'Sections',
  'Professors',
  'ProfessorPreferences (optional)',
];

const FORMAT_GUIDE_COLUMNS = [
  'Departments: name',
  'Rooms: name, capacity, department_name (or department_id)',
  'Subjects: code, title, units',
  'Sections: name, headcount, program',
  'Professors: email, first_name, last_name, department_name (or department_id), max_hours',
  'ProfessorPreferences: professor_email, subject_code, priority, days, start_time, end_time, mode',
];

function validateFile(file: File) {
  const extension = `.${file.name.split('.').pop()?.toLowerCase()}`;
  if (!ALLOWED_EXTENSIONS.includes(extension)) {
    return 'Please upload a valid Excel or CSV file (.xlsx, .xls, .csv).';
  }
  return null;
}

function formatElapsed(totalSeconds: number) {
  return `${Math.floor(totalSeconds / 60)}:${String(
    totalSeconds % 60
  ).padStart(2, '0')}`;
}

function formatAlgorithm(algorithm: string) {
  const labels: Record<string, string> = {
    greedy: 'Greedy',
    min_conflicts: 'Min Conflicts',
    backtracking: 'Backtracking',
  };
  return labels[algorithm] ?? algorithm;
}

function formatRuntime(runtimeMs: number) {
  if (runtimeMs >= 1000) {
    return `${(runtimeMs / 1000).toFixed(2)} s`;
  }
  return `${Math.round(runtimeMs)} ms`;
}

// The engine appends every unplaced meeting label to one violation string.
// Collapse it to a count so the alert stays readable; details live below.
function formatViolation(violation: string) {
  const match = violation.match(/^(\d+) meeting\(s\) not placed/);
  return match
    ? `${match[1]} meeting(s) not placed — see the Unplaced meetings list below.`
    : violation;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function getSelectableImportKeys(result: ImportPreviewResponse): string[] {
  return Object.entries(result.preview_items ?? {}).flatMap(([sheet, items]) =>
    items
      .filter((item) => item.action !== 'error')
      .map((item) => `${sheet}:${item.row}`)
  );
}

function collectSheetItems(result: ImportPreviewResponse): SheetItem[] {
  return Object.entries(result.preview_items ?? {}).flatMap(([sheet, items]) =>
    items.map((item) => ({ sheet, item }))
  );
}

function statusBadgeTone(action: ImportPreviewItem['action']) {
  switch (action) {
    case 'create':
      return 'success' as const;
    case 'update':
      return 'warning' as const;
    default:
      return 'danger' as const;
  }
}

function statusLabel(action: ImportPreviewItem['action']) {
  switch (action) {
    case 'create':
      return 'New';
    case 'update':
      return 'Updated';
    default:
      return 'Error';
  }
}

function detailSegments(sheet: string, item: ImportPreviewItem): string[] {
  const d = item.data as Record<string, unknown>;
  const parts: string[] = [];

  switch (sheet) {
    case 'Professors':
      if (d.email !== undefined) parts.push(String(d.email));
      if (d.first_name !== undefined || d.last_name !== undefined)
        parts.push([d.first_name, d.last_name].filter(Boolean).join(' '));
      if (d.department_name !== undefined)
        parts.push(String(d.department_name));
      else if (d.department_id !== undefined)
        parts.push(`Dept #${d.department_id}`);
      if (d.user_id !== undefined) parts.push(`User #${d.user_id}`);
      break;
    case 'Subjects':
      if (d.code !== undefined) parts.push(String(d.code));
      if (d.title !== undefined) parts.push(String(d.title));
      break;
    case 'Sections':
      if (d.name !== undefined) parts.push(String(d.name));
      if (d.headcount !== undefined) parts.push(`${d.headcount} students`);
      if (d.program !== undefined && d.program !== '')
        parts.push(String(d.program));
      break;
    case 'Rooms':
      if (d.name !== undefined) parts.push(String(d.name));
      if (d.capacity !== undefined) parts.push(`Cap ${d.capacity}`);
      if (d.department_name !== undefined)
        parts.push(String(d.department_name));
      break;
    case 'Assignments':
      if (d.professor_id !== undefined) parts.push(`Prof #${d.professor_id}`);
      if (d.subject_id !== undefined) parts.push(`Subj #${d.subject_id}`);
      if (d.section_id !== undefined) parts.push(`Sec #${d.section_id}`);
      break;
    case 'ProfessorPreferences':
      if (d.professor_email !== undefined) parts.push(String(d.professor_email));
      if (d.subject_code !== undefined) parts.push(String(d.subject_code));
      if (d.days !== undefined && d.days !== '') parts.push(String(d.days));
      if (d.start_time !== undefined && d.end_time !== undefined)
        parts.push(`${d.start_time}–${d.end_time}`);
      if (d.mode !== undefined && d.mode !== '') parts.push(String(d.mode));
      if (d.priority !== undefined) parts.push(`Priority ${d.priority}`);
      break;
    default:
      return Object.entries(d).map(([key, value]) => `${key}: ${value}`);
  }

  return parts;
}

export default function RegistrarScheduleManagementPage() {
  const importPreview = useImportPreview();
  const importCommit = useImportCommit();
  const importTemplate = useImportTemplate();
  const rollbackBatch = useRollbackImportBatch();
  const generateSchedule = useGenerateSchedule();
  const publishRun = usePublishRun();
  const { data: terms } = useTerms();
  const { data: departments } = useDepartments();
  const updateLoadSubmission = useUpdateDepartmentLoadSubmissionStatus();
  const queryClient = useQueryClient();
  const { data: me } = useMe();
  const toast = useToast();
  const isRegistrar = !!me?.is_staff;
  const { data: importBatches, isLoading: batchesLoading } = useImportBatches({
    enabled: isRegistrar,
  });
  // The inline card only shows the spreadsheet committed in this browser session.
  const recentBatchId = me?.id ? recentImportBatchId(me.id) : null;
  const recentBatches = (importBatches ?? []).filter(
    (batch) => batch.id === recentBatchId
  );

  const fileInputRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [previewResult, setPreviewResult] =
    useState<ImportPreviewResponse | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<{
    type: 'success' | 'error';
    message: string;
    termName?: string;
    autoAssignSummary?: AutoAssignResult | null;
    curriculumSkipped?: { semester: number; noSections: number };
  } | null>(null);
  const [importTermId, setImportTermId] = useState<number | null>(null);

  const activeImportTermId =
    (terms ?? []).find((term) => term.is_active)?.id ??
    (terms ?? [])[0]?.id ??
    null;
  const effectiveImportTermId = importTermId ?? activeImportTermId;
  const [rollbackTarget, setRollbackTarget] = useState<ImportBatch | null>(
    null
  );
  const [rollbackFeedback, setRollbackFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [selectedImportKeys, setSelectedImportKeys] = useState<Set<string>>(
    new Set()
  );
  const [previewTab, setPreviewTab] = useState<PreviewTab>('all');
  const [previewFilter, setPreviewFilter] = useState<PreviewFilter>('all');
  const [isGuideOpen, setIsGuideOpen] = useState(false);

  const [algorithm, setAlgorithm] = useState<
    'greedy' | 'min_conflicts' | 'backtracking'
  >('greedy');
  const [timeLimitS, setTimeLimitS] = useState<number | null>(30);
  const [selectedTermId, setSelectedTermId] = useState<number | null>(null);
  const [selectedDepartmentId, setSelectedDepartmentId] = useState<number | null>(null);
  const [selectedImportBatchId, setSelectedImportBatchId] = useState<
    number | null
  >(null);

  const activeGenerateTermId =
    selectedTermId ?? (terms ?? []).find((t) => t.is_active)?.id ?? null;
  const { data: loadSubmissions, isLoading: loadSubmissionsLoading } =
    useDepartmentLoadSubmissions(activeGenerateTermId);

  const [isGenerating, setIsGenerating] = useState(false);
  const [generateAutoAssign, setGenerateAutoAssign] = useState(true);
  const [generateResult, setGenerateResult] =
    useState<GenerateScheduleResponse | null>(null);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [published, setPublished] = useState(false);
  const [resolvingMeeting, setResolvingMeeting] =
    useState<UnplacedMeeting | null>(null);
  const [showAllUnplaced, setShowAllUnplaced] = useState(false);
  const [publishConfirmOpen, setPublishConfirmOpen] = useState(false);

  const { data: conflictDetails, isPending: conflictsPending } =
    useRunConflicts(generateResult?.run_id);
  const conflictBuckets = (conflictDetails ?? {}) as Record<string, unknown[]>;
  const hardOverlaps = [
    'room_conflicts',
    'professor_conflicts',
    'section_conflicts',
  ].reduce((total, key) => total + (conflictBuckets[key]?.length ?? 0), 0);

  useEffect(() => {
    if (!isGenerating) return;

    const interval = setInterval(() => {
      setElapsedSeconds((seconds) => seconds + 1);
    }, 1000);

    return () => clearInterval(interval);
  }, [isGenerating]);

  useEffect(() => {
    if (!generateResult) return;
    resultRef.current?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'auto'
        : 'smooth',
      block: 'start',
    });
  }, [generateResult]);

  const triggerPreview = (
    targetFile: File,
    termId: number | null = effectiveImportTermId
  ) => {
    // The backend ImportPreviewView requires IsRegistrar permission.
    if (!isRegistrar) {
      setPreviewError(
        'Please sign in with a registrar account to preview imports.'
      );
      return;
    }

    setPreviewError(null);
    setImportResult(null);
    importPreview.mutate(
      { file: targetFile, termId },
      {
      onSuccess: (data: ImportPreviewResponse) => {
        setPreviewResult(data);
        setSelectedImportKeys(new Set(getSelectableImportKeys(data)));
        setPreviewTab('all');
        setPreviewFilter('all');
      },
      onError: (error: Error) => {
        setPreviewError(
          error.message.includes('403') || error.message.includes('Forbidden')
            ? 'Access denied: please sign in with a registrar account to preview imports.'
            : error.message
        );
      },
    });
  };

  const selectFile = (nextFile: File) => {
    const error = validateFile(nextFile);
    if (error) {
      setPreviewError(error);
      return;
    }

    setFile(nextFile);
    setPreviewError(null);
    setPreviewResult(null);
    setImportResult(null);
    setSelectedImportKeys(new Set());
    // Dry-run the import as soon as a file is staged.
    triggerPreview(nextFile);
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selectedFile = event.target.files?.[0];
    if (selectedFile) selectFile(selectedFile);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const droppedFile = event.dataTransfer.files?.[0];
    if (droppedFile) selectFile(droppedFile);
  };

  const handleRemoveFile = () => {
    setFile(null);
    setPreviewResult(null);
    setPreviewError(null);
    setImportResult(null);
    setSelectedImportKeys(new Set());
    setPreviewTab('all');
    setPreviewFilter('all');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleDownloadTemplate = (format: 'xlsx' | 'csv') => {
    importTemplate.mutate(format, {
      onSuccess: (blob: Blob) => {
        downloadBlob(
          blob,
          format === 'xlsx'
            ? 'schedule_import_template.xlsx'
            : 'schedule_import_template.zip'
        );
        toast.addToast({
          type: 'success',
          title: `Template downloaded (${
            format === 'xlsx' ? 'Excel' : 'CSV bundle'
          }).`,
          description:
            'Open it in Excel/Sheets or unzip the CSV bundle to fill it in.',
        });
      },
      onError: () => {
        toast.addToast({
          type: 'error',
          title: 'Failed to download template.',
        });
      },
    });
  };

  const toggleImportSelection = (key: string) => {
    setSelectedImportKeys((previous) => {
      const next = new Set(previous);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const handleCommitImport = () => {
    importCommit.mutate(
      {
        previewToken: previewResult?.preview_token ?? '',
        selectedKeys: Array.from(selectedImportKeys),
        termId: effectiveImportTermId,
      },
      {
        onSuccess: (data) => {
          const failed = data.errors?.length ?? 0;
          setImportResult({
            type: failed > 0 ? 'error' : 'success',
            message:
              failed > 0
                ? `Import partially failed: ${failed} row${
                    failed === 1 ? '' : 's'
                  } could not be saved.`
                : `Import committed: ${data.summary.creates} new, ${
                    data.summary.updates
                  } updated.`,
            termName: data.term_name,
            autoAssignSummary: data.auto_assign_summary,
            curriculumSkipped: {
              semester: data.summary.curriculum_skipped_semester ?? 0,
              noSections: data.summary.curriculum_skipped_no_sections ?? 0,
            },
          });
          if (data.batch_id && me?.id) {
            rememberImportBatch(me.id, data.batch_id);
          }
          queryClient.invalidateQueries({ queryKey: ['import-batches'] });
          queryClient.invalidateQueries({ queryKey: ['all-assignments'] });
          queryClient.invalidateQueries({
            queryKey: ['registrar-all-assignments'],
          });
          queryClient.invalidateQueries({
            queryKey: ['registrar-all-schedules'],
          });
          setPreviewResult(null);
          setFile(null);
          setSelectedImportKeys(new Set());
          setPreviewTab('all');
          setPreviewFilter('all');
          if (fileInputRef.current) fileInputRef.current.value = '';
        },
        onError: (error: Error) => {
          setImportResult({
            type: 'error',
            message: error.message || 'Import commit failed.',
          });
        },
      }
    );
  };

  const handleConfirmRollback = () => {
    if (!rollbackTarget) return;
    setRollbackFeedback(null);
    rollbackBatch.mutate(rollbackTarget.id, {
      onSuccess: () => {
        const name = rollbackTarget.filename || `Batch #${rollbackTarget.id}`;
        setRollbackTarget(null);
        setRollbackFeedback({
          type: 'success',
          message: `Rolled back ${name}. Created records were deleted and updated records restored.`,
        });
        toast.addToast({
          type: 'success',
          title: 'Import rolled back',
          description: `${name} has been reverted.`,
        });
      },
      onError: (error: Error) => {
        const message =
          error.message || 'Unable to roll back this import batch.';
        setRollbackTarget(null);
        setRollbackFeedback({
          type: 'error',
          message,
        });
        toast.addToast({
          type: 'error',
          title: 'Rollback blocked',
          description: message,
        });
      },
    });
  };

  const handleGenerate = () => {
    setGenerateError(null);
    setGenerateResult(null);
    setPublished(false);
    setElapsedSeconds(0);
    setShowAllUnplaced(false);
    setIsGenerating(true);

    const payload: GenerateSchedulePayload = {
      algorithm,
      auto_assign: generateAutoAssign,
      ...(timeLimitS !== null && timeLimitS > 0
        ? { time_limit_s: timeLimitS }
        : {}),
      ...(effectiveTermId !== null ? { term_id: effectiveTermId } : {}),
      ...(selectedDepartmentId !== null
        ? { department_id: selectedDepartmentId }
        : {}),
      ...(selectedImportBatchId !== null
        ? { import_batch_id: selectedImportBatchId }
        : {}),
    };

    generateSchedule.mutate(payload, {
      onSuccess: (data) => {
        setGenerateResult(data);
        setIsGenerating(false);
      },
      onError: (error: Error) => {
        setGenerateError(error.message);
        setIsGenerating(false);
      },
    });
  };

  const handlePublish = (allowPartial = false) => {
    if (!generateResult?.run_id) return;
    publishRun.mutate(
      { runId: generateResult.run_id, allowPartial },
      {
        onSuccess: () => {
          setPublished(true);
          setPublishConfirmOpen(false);
          setGenerateError(null);
        },
        onError: (error: Error) => {
          setPublishConfirmOpen(false);
          setGenerateError(error.message || 'Unable to publish schedule.');
        },
      }
    );
  };

  const handleToggleDepartmentLock = async (
    departmentId: number,
    departmentName: string,
    currentlyLocked: boolean
  ) => {
    try {
      await updateLoadSubmission.mutateAsync({
        departmentId,
        payload: {
          term_id: activeGenerateTermId,
          action: currentlyLocked ? 'unlock' : 'lock',
        },
      });
      toast.addToast({
        type: 'success',
        title: currentlyLocked
          ? `${departmentName} unlocked for editing`
          : `${departmentName} teaching load locked`,
      });
    } catch (error) {
      toast.addToast({
        type: 'error',
        title: 'Could not update department lock status',
        description: apiErrorMessage(error) || undefined,
      });
    }
  };

  if (isGenerating) {
    return (
      <section className='w-full space-y-6'>
        <PageHeader
          backTo='/registrar/dashboard'
          backLabel='Back to dashboard'
          eyebrow='Registrar'
          title='Schedule management'
          description='Import academic data and generate schedules for the active term.'
        />

        <Card>
          <CardBody className='space-y-5'>
            <div className='flex items-center gap-3' role='status'>
              <Loader2
                size={20}
                className='animate-spin text-apple-green-600'
                aria-hidden='true'
              />
              <div>
                <h2 className='text-h3 text-text-primary'>
                  Generating academic schedule
                </h2>
                <p className='text-body-sm text-text-secondary'>
                  Processing all assignments for the active academic term.
                </p>
              </div>
            </div>

            <dl className='grid gap-3 sm:grid-cols-3'>
              <div className='rounded-control border border-border bg-surface-secondary p-3'>
                <dt className='text-caption text-text-secondary'>Algorithm</dt>
                <dd className='mt-0.5 text-body font-medium text-apple-green-700'>
                  {algorithm}
                </dd>
              </div>
              <div className='rounded-control border border-border bg-surface-secondary p-3'>
                <dt className='text-caption text-text-secondary'>Time limit</dt>
                <dd className='mt-0.5 text-body font-medium text-apple-green-700'>
                  {timeLimitS} seconds
                </dd>
              </div>
              <div className='rounded-control border border-border bg-surface-secondary p-3'>
                <dt className='text-caption text-text-secondary'>
                  Elapsed time
                </dt>
                <dd
                  className='mt-0.5 text-body font-medium tabular-nums text-apple-green-700'
                  aria-live='polite'
                >
                  {formatElapsed(elapsedSeconds)}
                </dd>
              </div>
            </dl>

            <p className='text-body-sm text-text-secondary'>
              Please wait while the scheduling engine calculates the timetable.
            </p>
          </CardBody>
        </Card>
      </section>
    );
  }

  const activeTerms = (terms ?? []).filter((term) => term.is_active);
  const effectiveTermId = selectedTermId ?? activeTerms[0]?.id ?? null;

  const previewErrors = previewResult?.errors ?? [];
  const sheetItems = previewResult ? collectSheetItems(previewResult) : [];
  const errorRowCount = sheetItems.filter(
    ({ item }) => item.action === 'error'
  ).length;

  const tabFilteredItems: SheetItem[] = (() => {
    switch (previewTab) {
      case 'Professors':
        return sheetItems.filter(({ sheet }) => sheet === 'Professors');
      case 'Subjects':
        return sheetItems.filter(({ sheet }) => sheet === 'Subjects');
      case 'SectionsRooms':
        return sheetItems.filter(
          ({ sheet }) => sheet === 'Sections' || sheet === 'Rooms'
        );
      case 'Assignments':
        return sheetItems.filter(({ sheet }) => sheet === 'Assignments');
      case 'Curriculum':
        return sheetItems.filter(({ sheet }) => sheet === 'Curriculum');
      case 'Errors':
        return sheetItems.filter(({ item }) => item.action === 'error');
      default:
        return sheetItems;
    }
  })();

  const filteredItems =
    previewFilter === 'all'
      ? tabFilteredItems
      : tabFilteredItems.filter(({ item }) => item.action === previewFilter);

  const selectableImportKeys = previewResult
    ? getSelectableImportKeys(previewResult)
    : [];
  const allSelectableSelected =
    selectableImportKeys.length > 0 &&
    selectableImportKeys.every((key) => selectedImportKeys.has(key));

  const importItemKey = ({ sheet, item }: SheetItem) => `${sheet}:${item.row}`;

  return (
    <section className='w-full space-y-6'>
      <PageHeader
        backTo='/registrar/dashboard'
        backLabel='Back to dashboard'
        eyebrow='Registrar'
        title='Schedule management'
        description='Import academic data and generate schedules for the active term.'
      />

      <DesktopRecommendedBanner storageKey='desktop-banner-schedule-mgmt' />

      {importResult && (
        <Alert
          tone={importResult.type === 'success' ? 'success' : 'danger'}
          title={
            importResult.type === 'success'
              ? 'Import complete'
              : 'Import failed'
          }
          action={
            <IconButton
              label='Dismiss import message'
              size='sm'
              onClick={() => setImportResult(null)}
            >
              <X size={16} aria-hidden='true' />
            </IconButton>
          }
        >
          <div className='space-y-1'>
            <p>{importResult.message}</p>
            {importResult.termName && (
              <p className='text-caption'>
                Academic term: {importResult.termName}
              </p>
            )}
            {importResult.autoAssignSummary && (
              <p className='text-caption'>
                Auto-assigned {importResult.autoAssignSummary.created} load
                {importResult.autoAssignSummary.created === 1 ? '' : 's'} ·{' '}
                {importResult.autoAssignSummary.skipped_existing} already
                assigned · {importResult.autoAssignSummary.unmatched} unmatched.
                {importResult.autoAssignSummary.requirements === 0 && (
                  <span className='block text-text-tertiary'>
                    No section-subject requirements were found for this term,
                    so no loads could be auto-assigned.
                  </span>
                )}
              </p>
            )}
            {importResult.curriculumSkipped &&
              (importResult.curriculumSkipped.semester > 0 ||
                importResult.curriculumSkipped.noSections > 0) && (
                <p className='text-caption text-text-tertiary'>
                  {importResult.curriculumSkipped.semester > 0 &&
                    `${
                      importResult.curriculumSkipped.semester
                    } curriculum row${
                      importResult.curriculumSkipped.semester === 1 ? '' : 's'
                    } skipped (semester doesn't match this term). `}
                  {importResult.curriculumSkipped.noSections > 0 &&
                    `${importResult.curriculumSkipped.noSections} skipped (no matching section). `}
                  No section-subject requirements were created, so auto-assign
                  cannot schedule classes.
                </p>
              )}
          </div>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Import academic data</CardTitle>
            <CardDescription className='mt-1'>
              Upload a spreadsheet to create or update courses, sections,
              teachers, and assignments.
            </CardDescription>
          </div>
          <div className='flex flex-row flex-wrap items-center gap-2'>
            <Button
              variant='secondary'
              size='sm'
              onClick={() => handleDownloadTemplate('xlsx')}
              loading={importTemplate.isPending}
              icon={<Download size={14} aria-hidden='true' />}
              className='max-sm:h-8 max-sm:px-2 max-sm:text-xs'
            >
              {importTemplate.isPending ? 'Preparing…' : 'Excel Template'}
            </Button>
            <Button
              variant='secondary'
              size='sm'
              onClick={() => handleDownloadTemplate('csv')}
              loading={importTemplate.isPending}
              icon={<Download size={14} aria-hidden='true' />}
              className='max-sm:h-8 max-sm:px-2 max-sm:text-xs'
            >
              {importTemplate.isPending ? 'Preparing…' : 'Sample CSV'}
            </Button>
          </div>
        </CardHeader>
        <CardBody className='space-y-4'>
          <div className='flex flex-row gap-3 sm:flex-col sm:items-stretch'>
            <SelectField
              id='import-academic-term'
              label='Academic term'
              containerClassName='basis-[calc(50%-0.375rem)] min-w-0 sm:basis-auto'
              value={String(effectiveImportTermId ?? '')}
              onChange={(event) => {
                const nextId = Number(event.target.value) || null;
                setImportTermId(nextId);
                if (file) triggerPreview(file, nextId);
              }}
              hint='Preferences and auto-assignment are scoped to this term.'
            >
              {(terms ?? []).map((term) => (
                <option key={term.id} value={String(term.id)}>
                  {term.name}
                  {term.is_active ? ' (active)' : ''}
                </option>
              ))}
            </SelectField>

            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={cn(
                'flex-1 basis-[calc(50%-0.375rem)] min-w-0 rounded-card border border-dashed p-4 text-center transition-colors sm:p-6',
                isDragging
                  ? 'border-apple-green-500 bg-apple-green-50'
                  : 'border-border-control bg-surface-secondary'
              )}
            >
              <button
                type='button'
                onClick={() => fileInputRef.current?.click()}
                aria-describedby='import-file-hint'
                className='flex w-full flex-col items-center gap-2 rounded-control py-2 text-center'
              >
                <span className='grid h-12 w-12 place-items-center rounded-full bg-apple-green-50 text-apple-green-700'>
                  <UploadCloud size={24} aria-hidden='true' />
                </span>
                <span className='text-body font-medium text-text-primary'>
                  Choose a file or drag and drop
                </span>
                <span
                  id='import-file-hint'
                  className='text-body-sm text-text-secondary'
                >
                  Excel or CSV (.xlsx, .xls, .csv)
                </span>
              </button>
              <input
                ref={fileInputRef}
                type='file'
                accept='.xlsx,.xls,.csv'
                onChange={handleFileChange}
                className='sr-only'
                tabIndex={-1}
              />
            </div>
          </div>

          <div className='rounded-control border border-border bg-surface-secondary'>
            <button
              type='button'
              onClick={() => setIsGuideOpen((open) => !open)}
              aria-expanded={isGuideOpen}
              className='flex w-full items-center justify-between gap-2 px-4 py-3 text-left'
            >
              <span className='text-body-sm font-medium text-text-primary'>
                View required sheets &amp; column format
              </span>
              <ChevronDown
                size={16}
                aria-hidden='true'
                className={cn(
                  'shrink-0 text-text-tertiary transition-transform',
                  isGuideOpen && 'rotate-180'
                )}
              />
            </button>

            {isGuideOpen && (
              <div className='border-t border-border px-4 py-4'>
                <div className='grid gap-3 text-caption sm:grid-cols-2 lg:grid-cols-3'>
                  <div className='rounded-control border border-border bg-surface p-3'>
                    <p className='font-medium text-text-primary'>
                      Expected sheets
                    </p>
                    <ul className='mt-2 list-disc space-y-1 pl-4 leading-relaxed text-text-secondary'>
                      {FORMAT_GUIDE_SHEETS.map((sheet) => (
                        <li key={sheet}>{sheet}</li>
                      ))}
                    </ul>
                  </div>
                  <div className='rounded-control border border-border bg-surface p-3'>
                    <p className='font-medium text-text-primary'>
                      Required columns (per sheet)
                    </p>
                    <ul className='mt-2 list-disc space-y-1 pl-4 leading-relaxed text-text-secondary'>
                      {FORMAT_GUIDE_COLUMNS.map((entry) => (
                        <li key={entry}>{entry}</li>
                      ))}
                    </ul>
                  </div>
                  <div className='rounded-control border border-border bg-surface p-3'>
                    <p className='font-medium text-text-primary'>
                      Allowed values
                    </p>
                    <ul className='mt-2 list-disc space-y-1 pl-4 leading-relaxed text-text-secondary'>
                      <li>
                        Delivery mode:{' '}
                        <span className='font-mono text-text-primary'>
                          async
                        </span>
                        ,{' '}
                        <span className='font-mono text-text-primary'>
                          sync
                        </span>
                        ,{' '}
                        <span className='font-mono text-text-primary'>lab</span>
                      </li>
                      <li>
                        Day:{' '}
                        <span className='font-mono text-text-primary'>0-5</span>{' '}
                        (Mon–Sat)
                      </li>
                      <li>
                        Time format:{' '}
                        <span className='font-mono text-text-primary'>
                          HH:MM
                        </span>{' '}
                        (24-hour)
                      </li>
                      <li>
                        Capacity, headcount, units, max_hours: positive
                        integers
                      </li>
                      <li>
                        Professor rows are keyed by email (lowercase); a new
                        email auto-creates the user account (no password — they
                        use password reset)
                      </li>
                      <li>
                        <span className='font-mono text-text-primary'>
                          program
                        </span>{' '}
                        is optional on Sections; blank derives it from the
                        section name
                      </li>
                      <li>
                        <span className='font-mono text-text-primary'>
                          ProfessorPreferences
                        </span>{' '}
                        (7 columns):{' '}
                        <span className='font-mono text-text-primary'>
                          days
                        </span>{' '}
                        accepts multi-day patterns (
                        <span className='font-mono text-text-primary'>
                          MON,WED,FRI
                        </span>
                        ,{' '}
                        <span className='font-mono text-text-primary'>
                          TUE,THU
                        </span>
                        ,{' '}
                        <span className='font-mono text-text-primary'>
                          MON,WED
                        </span>
                        ,{' '}
                        <span className='font-mono text-text-primary'>
                          MON-FRI
                        </span>
                        ) or single days (
                        <span className='font-mono text-text-primary'>
                          MON..SAT
                        </span>
                        ), times in 24-hour{' '}
                        <span className='font-mono text-text-primary'>
                          HH:MM
                        </span>
                        , and{' '}
                        <span className='font-mono text-text-primary'>
                          mode
                        </span>{' '}
                        (<span className='font-mono text-text-primary'>sync</span>
                        , <span className='font-mono text-text-primary'>lab</span>
                        ,{' '}
                        <span className='font-mono text-text-primary'>
                          async
                        </span>
                        ). Leave{' '}
                        <span className='font-mono text-text-primary'>
                          days
                        </span>
                        ,{' '}
                        <span className='font-mono text-text-primary'>
                          start_time
                        </span>
                        ,{' '}
                        <span className='font-mono text-text-primary'>
                          end_time
                        </span>
                        , and{' '}
                        <span className='font-mono text-text-primary'>
                          mode
                        </span>{' '}
                        blank for 3-column subject-only preferences (backward
                        compatible)
                      </li>
                      <li>
                        Legacy workbooks containing Assignments, Meetings,
                        Availability, or BusyBlocks sheets are still accepted
                      </li>
                      <li>
                        Leave{' '}
                        <span className='font-mono text-text-primary'>id</span>{' '}
                        blank to create; set an existing id to update
                      </li>
                    </ul>
                  </div>
                </div>
                <p className='mt-3 text-caption leading-relaxed text-text-tertiary'>
                  Download the Excel template or CSV bundle above for
                  ready-to-fill sample rows matching this exact schema. Invalid
                  rows are reported in the preview before anything is saved.
                </p>
              </div>
            )}
          </div>

          {file && (
            <div className='flex items-center gap-3 rounded-control border border-border bg-surface p-3'>
              <FileSpreadsheet
                size={20}
                className='shrink-0 text-apple-green-700'
                aria-hidden='true'
              />
              <div className='min-w-0 flex-1'>
                <p className='truncate text-body font-medium text-text-primary'>
                  {file.name}
                </p>
                <p className='text-caption text-text-secondary'>
                  {(file.size / 1024).toFixed(1)} KB
                </p>
              </div>
              <IconButton
                label='Remove selected file'
                size='sm'
                onClick={handleRemoveFile}
              >
                <X size={16} aria-hidden='true' />
              </IconButton>
            </div>
          )}

          {file && importPreview.isPending && (
            <div
              className='flex items-center gap-2 text-body-sm text-text-secondary'
              role='status'
            >
              <Loader2
                size={16}
                className='animate-spin text-apple-green-600'
                aria-hidden='true'
              />
              Analyzing file…
            </div>
          )}

          {previewError && <Alert tone='danger'>{previewError}</Alert>}

          {previewResult && (
            <div className='space-y-4 rounded-card border border-border bg-surface p-4 sm:p-5'>
              <div className='flex flex-wrap items-center justify-between gap-3'>
                <h3 className='text-h3 text-text-primary'>Preview results</h3>
                <div className='flex flex-wrap gap-2'>
                  <Badge tone='success'>
                    {previewResult.summary.creates} new
                  </Badge>
                  <Badge tone='warning'>
                    {previewResult.summary.updates} updated
                  </Badge>
                  <Badge tone={previewErrors.length > 0 ? 'danger' : 'neutral'}>
                    {previewErrors.length} errors
                  </Badge>
                </div>
              </div>

              {previewErrors.length > 0 && (
                <Alert tone='danger' title='Import errors'>
                  <ul className='list-disc space-y-1 pl-4'>
                    {previewErrors.slice(0, 5).map((error, index) => (
                      <li key={index}>
                        {error.sheet} row {error.row}: {error.field} -{' '}
                        {error.message}
                      </li>
                    ))}
                  </ul>
                  {previewErrors.length > 5 && (
                    <p className='mt-1'>
                      and {previewErrors.length - 5} more error
                      {previewErrors.length - 5 === 1 ? '' : 's'}.
                    </p>
                  )}
                </Alert>
              )}

              <SegmentedControl<PreviewTab>
                label='Preview category'
                value={previewTab}
                onChange={setPreviewTab}
                options={[
                  {
                    value: 'all',
                    label: 'All changes',
                    count: sheetItems.length,
                  },
                  {
                    value: 'Professors',
                    label: 'Professors',
                    count: sheetItems.filter(
                      ({ sheet }) => sheet === 'Professors'
                    ).length,
                  },
                  {
                    value: 'Subjects',
                    label: 'Subjects',
                    count: sheetItems.filter(
                      ({ sheet }) => sheet === 'Subjects'
                    ).length,
                  },
                  {
                    value: 'SectionsRooms',
                    label: 'Sections / Rooms',
                    count: sheetItems.filter(
                      ({ sheet }) => sheet === 'Sections' || sheet === 'Rooms'
                    ).length,
                  },
                  {
                    value: 'Assignments',
                    label: 'Assignments',
                    count: sheetItems.filter(
                      ({ sheet }) => sheet === 'Assignments'
                    ).length,
                  },
                  {
                    value: 'Curriculum',
                    label: 'Curriculum',
                    count: sheetItems.filter(
                      ({ sheet }) => sheet === 'Curriculum'
                    ).length,
                  },
                  ...(errorRowCount > 0
                    ? [
                        {
                          value: 'Errors' as const,
                          label: 'Errors',
                          count: errorRowCount,
                        },
                      ]
                    : []),
                ]}
              />

              <SegmentedControl<PreviewFilter>
                label='Filter by status'
                value={previewFilter}
                onChange={setPreviewFilter}
                className='max-w-md'
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'create', label: 'New' },
                  { value: 'update', label: 'Updated' },
                  { value: 'error', label: 'Errors' },
                ]}
              />

              <div className='max-h-72 overflow-x-auto overflow-y-auto rounded-control border border-border'>
                <table className='w-full min-w-[560px] border-collapse text-caption'>
                  <thead>
                    <tr className='sticky top-0 z-10 border-b border-border bg-surface'>
                      {previewTab === 'Errors' ? (
                        <>
                          <th className='px-3 py-2 text-left font-medium text-text-secondary'>
                            Sheet
                          </th>
                          <th className='px-3 py-2 text-left font-medium text-text-secondary'>
                            Row
                          </th>
                          <th className='px-3 py-2 text-left font-medium text-text-secondary'>
                            Field
                          </th>
                          <th className='px-3 py-2 text-left font-medium text-text-secondary'>
                            Message
                          </th>
                        </>
                      ) : (
                        <>
                          <th className='w-8 px-3 py-2 text-left'>
                            <input
                              type='checkbox'
                              aria-label='Select all rows'
                              checked={allSelectableSelected}
                              onChange={(event) =>
                                setSelectedImportKeys(
                                  event.target.checked
                                    ? new Set(selectableImportKeys)
                                    : new Set()
                                )
                              }
                              className='rounded border-border text-apple-green-600 focus:ring-apple-green-500'
                            />
                          </th>
                          <th className='px-3 py-2 text-left font-medium text-text-secondary'>
                            Status
                          </th>
                          <th className='px-3 py-2 text-left font-medium text-text-secondary'>
                            Type
                          </th>
                          <th className='px-3 py-2 text-left font-medium text-text-secondary'>
                            Row
                          </th>
                          <th className='px-3 py-2 text-left font-medium text-text-secondary'>
                            Details
                          </th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredItems.map((entry) => {
                      const { sheet, item } = entry;

                      if (previewTab === 'Errors') {
                        return (
                          <tr
                            key={importItemKey(entry)}
                            className='border-b border-border-light'
                          >
                            <td className='px-3 py-2 text-text-secondary'>
                              {sheet}
                            </td>
                            <td className='px-3 py-2 text-text-secondary'>
                              {item.row}
                            </td>
                            <td className='px-3 py-2 text-text-secondary'>
                              {String(item.data.field ?? '—')}
                            </td>
                            <td className='max-w-xs truncate px-3 py-2 text-danger'>
                              {item.errors.join(', ')}
                            </td>
                          </tr>
                        );
                      }

                      const parts = detailSegments(sheet, item);

                      return (
                        <tr
                          key={importItemKey(entry)}
                          className={cn(
                            'border-b border-border-light hover:bg-surface-secondary',
                            item.action === 'error' && 'bg-danger-soft/40'
                          )}
                        >
                          <td className='px-3 py-2'>
                            <input
                              type='checkbox'
                              aria-label={`Select row ${item.row}`}
                              checked={selectedImportKeys.has(
                                importItemKey(entry)
                              )}
                              disabled={item.action === 'error'}
                              onChange={() =>
                                toggleImportSelection(importItemKey(entry))
                              }
                              className='rounded border-border text-apple-green-600 focus:ring-apple-green-500'
                            />
                          </td>
                          <td className='px-3 py-2'>
                            <Badge tone={statusBadgeTone(item.action)}>
                              {statusLabel(item.action)}
                            </Badge>
                          </td>
                          <td className='px-3 py-2 text-text-secondary'>
                            {sheet}
                          </td>
                          <td className='px-3 py-2 text-text-secondary'>
                            {item.row}
                          </td>
                          <td className='max-w-xs truncate px-3 py-2 text-text-primary'>
                            {parts.length > 0 ? (
                              <>
                                <span>{parts[0]}</span>
                                {parts.length > 1 && (
                                  <span className='text-text-tertiary'>
                                    {' '}
                                    · {parts.slice(1).join(' · ')}
                                  </span>
                                )}
                              </>
                            ) : (
                              <span className='text-text-tertiary'>—</span>
                            )}
                            {item.errors.length > 0 && (
                              <span className='mt-1 block text-caption font-medium text-danger'>
                                {item.errors.join(' · ')}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {filteredItems.length === 0 && (
                  <div className='flex flex-col items-center justify-center py-10 text-body-sm text-text-tertiary'>
                    No items to display.
                  </div>
                )}
              </div>

              <div className='flex flex-wrap items-center justify-end gap-3'>
                {selectedImportKeys.size === 0 && (
                  <p className='mr-auto text-caption text-text-tertiary'>
                    Select at least one row to save.
                  </p>
                )}
                <Button
                  onClick={handleCommitImport}
                  disabled={
                    !previewResult.preview_token || selectedImportKeys.size === 0
                  }
                  loading={importCommit.isPending}
                >
                  {importCommit.isPending ? 'Committing…' : 'Save Import'}
                </Button>
              </div>
            </div>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Recent Import</CardTitle>
            <CardDescription className='mt-1'>
              The spreadsheet imported in this browser session. See Import
              Archive for older imports.
            </CardDescription>
          </div>
        </CardHeader>
        <CardBody className='space-y-4'>
          {rollbackFeedback && (
            <Alert
              tone={rollbackFeedback.type === 'success' ? 'success' : 'danger'}
              title={
                rollbackFeedback.type === 'success'
                  ? 'Rollback complete'
                  : 'Rollback blocked'
              }
              action={
                <IconButton
                  label='Dismiss rollback message'
                  size='sm'
                  onClick={() => setRollbackFeedback(null)}
                >
                  <X size={16} aria-hidden='true' />
                </IconButton>
              }
            >
              {rollbackFeedback.message}
            </Alert>
          )}

          {batchesLoading ? (
            <div
              className='flex items-center gap-2 py-4 text-body-sm text-text-secondary'
              role='status'
            >
              <Loader2
                size={16}
                className='animate-spin text-apple-green-600'
                aria-hidden='true'
              />
              Loading import history…
            </div>
          ) : recentBatches.length === 0 ? (
            <EmptyState
              className='py-8'
              icon={History}
              title='No import yet this session'
              description='Commit a spreadsheet to see it here with rollback controls.'
            />
          ) : (
            <>
            <div className='hidden md:block'>
            <TableContainer>
              <Table aria-label='Import batch history'>
                <THead>
                  <TR>
                    <TH>File</TH>
                    <TH>Committed</TH>
                    <TH>Status</TH>
                    <TH>Summary</TH>
                    <TH className='w-32 text-right'>Action</TH>
                  </TR>
                </THead>
                <TBody>
                  {recentBatches.map((batch) => {
                    const creates = batch.summary?.creates ?? 0;
                    const updates = batch.summary?.updates ?? 0;
                    const isRolledBack = batch.status === 'rolled_back';

                    return (
                      <TR key={batch.id}>
                        <TD>
                          <div className='font-medium text-text-primary'>
                            {batch.filename || `Batch #${batch.id}`}
                          </div>
                          {batch.uploaded_by && (
                            <div className='text-caption text-text-tertiary'>
                              {batch.uploaded_by}
                            </div>
                          )}
                        </TD>
                        <TD className='text-caption text-text-secondary'>
                          {new Date(batch.created_at).toLocaleString()}
                        </TD>
                        <TD>
                          <Badge
                            tone={isRolledBack ? 'neutral' : 'success'}
                            size='sm'
                          >
                            {isRolledBack ? 'Rolled back' : 'Committed'}
                          </Badge>
                        </TD>
                        <TD className='text-caption text-text-secondary'>
                          {creates} new · {updates} updated
                        </TD>
                        <TD className='text-right'>
                          <Button
                            variant='secondary'
                            size='sm'
                            icon={<RotateCcw size={14} aria-hidden='true' />}
                            disabled={isRolledBack || rollbackBatch.isPending}
                            onClick={() => {
                              setRollbackFeedback(null);
                              setRollbackTarget(batch);
                            }}
                          >
                            Rollback
                          </Button>
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            </TableContainer>
            </div>

            <div className='flex flex-wrap gap-3 md:hidden'>
              {recentBatches.map((batch) => {
                const creates = batch.summary?.creates ?? 0;
                const updates = batch.summary?.updates ?? 0;
                const isRolledBack = batch.status === 'rolled_back';
                return (
                  <div
                    key={batch.id}
                    className='grow basis-40 min-w-0 rounded-control border border-border bg-surface p-3'
                  >
                    <div className='flex flex-wrap items-start justify-between gap-2'>
                      <div className='min-w-0'>
                        <p className='truncate text-body-sm font-medium text-text-primary'>
                          {batch.filename || `Batch #${batch.id}`}
                        </p>
                        {batch.uploaded_by && (
                          <p className='truncate text-caption text-text-tertiary'>
                            {batch.uploaded_by}
                          </p>
                        )}
                      </div>
                      <Badge
                        tone={isRolledBack ? 'neutral' : 'success'}
                        size='sm'
                      >
                        {isRolledBack ? 'Rolled back' : 'Committed'}
                      </Badge>
                    </div>
                    <p className='mt-2 text-caption text-text-secondary'>
                      {new Date(batch.created_at).toLocaleString()}
                    </p>
                    <p className='text-caption text-text-secondary'>
                      {creates} new · {updates} updated
                    </p>
                    <Button
                      variant='secondary'
                      size='sm'
                      className='mt-3 w-full'
                      icon={<RotateCcw size={14} aria-hidden='true' />}
                      disabled={isRolledBack || rollbackBatch.isPending}
                      onClick={() => {
                        setRollbackFeedback(null);
                        setRollbackTarget(batch);
                      }}
                    >
                      Rollback
                    </Button>
                  </div>
                );
              })}
            </div>
          </>
          )}
        </CardBody>
      </Card>

      <ConfirmDialog
        open={Boolean(rollbackTarget)}
        onClose={() => {
          if (!rollbackBatch.isPending) setRollbackTarget(null);
        }}
        onConfirm={handleConfirmRollback}
        title='Roll back import batch'
        description={`Roll back ${rollbackTarget?.filename || `Batch #${rollbackTarget?.id ?? ''}`}? Created records will be deleted and updated records restored. Imports referenced by an active ScheduleRun cannot be rolled back.`}
        confirmLabel='Roll back'
        tone='danger'
        loading={rollbackBatch.isPending}
      />

      <Card>
        {(() => {
          const visibleLoadSubmissions = (loadSubmissions ?? []).filter(
            (row) =>
              row.assignment_count > 0 ||
              (row.professor_count ?? 0) > 0 ||
              row.has_programs !== false
          );
          const submittedReadyCount = visibleLoadSubmissions.filter(
            (row) => row.status === 'submitted' || row.status === 'locked'
          ).length;

          return (
            <>
              <CardHeader>
                <div>
                  <div className='flex flex-wrap items-center gap-2'>
                    <CardTitle>Department load readiness</CardTitle>
                    {!loadSubmissionsLoading && visibleLoadSubmissions.length > 0 && (
                      <Badge
                        tone={
                          submittedReadyCount === visibleLoadSubmissions.length
                            ? 'success'
                            : 'neutral'
                        }
                        size='sm'
                      >
                        {submittedReadyCount} of {visibleLoadSubmissions.length}{' '}
                        Submitted
                      </Badge>
                    )}
                  </div>
                  <p className='mt-1 text-body-sm text-text-secondary'>
                    Track teaching load submissions from Department Heads.
                    Locking freezes a department&apos;s teaching loads so they
                    cannot be edited while generating or resolving the schedule.
                  </p>
                </div>
              </CardHeader>
              <CardBody>
                {loadSubmissionsLoading ? (
                  <p className='text-body-sm text-text-secondary'>
                    Loading department readiness…
                  </p>
                ) : visibleLoadSubmissions.length === 0 ? (
                  <p className='text-body-sm text-text-secondary'>
                    No departments found for the selected term.
                  </p>
                ) : (
                  <div className='max-h-72 overflow-y-auto rounded-control border border-border'>
                    <TableContainer className='rounded-none border-0'>
                      <Table aria-label='Department teaching load readiness'>
                        <THead>
                          <TR>
                            <TH className='sticky top-0 z-10 bg-surface-tertiary'>
                              Department
                            </TH>
                            <TH className='sticky top-0 z-10 bg-surface-tertiary'>
                              Loads
                            </TH>
                            <TH className='sticky top-0 z-10 bg-surface-tertiary'>
                              Status
                            </TH>
                            <TH className='sticky top-0 z-10 bg-surface-tertiary'>
                              Submitted
                            </TH>
                            <TH className='sticky top-0 z-10 bg-surface-tertiary text-right'>
                              Action
                            </TH>
                          </TR>
                        </THead>
                        <TBody>
                          {visibleLoadSubmissions.map((row) => {
                            const isLocked = row.status === 'locked';
                            return (
                              <TR key={row.department_id}>
                                <TD className='font-medium text-text-primary'>
                                  {row.department_name}
                                </TD>
                                <TD className='text-text-secondary'>
                                  {row.assignment_count}
                                </TD>
                                <TD>
                                  <Badge
                                    tone={
                                      isLocked
                                        ? 'danger'
                                        : row.status === 'submitted'
                                          ? 'success'
                                          : 'warning'
                                    }
                                    size='sm'
                                  >
                                    {isLocked
                                      ? 'Locked'
                                      : row.status === 'submitted'
                                        ? 'Submitted'
                                        : 'Draft'}
                                  </Badge>
                                </TD>
                                <TD className='text-caption text-text-tertiary'>
                                  {row.submitted_at
                                    ? `${row.submitted_by_name ?? 'Head'} · ${new Date(
                                        row.submitted_at
                                      ).toLocaleDateString()}`
                                    : 'Not yet submitted'}
                                </TD>
                                <TD className='text-right'>
                                  <Button
                                    size='sm'
                                    variant='secondary'
                                    disabled={updateLoadSubmission.isPending}
                                    title={
                                      isLocked
                                        ? 'Unlock to allow Department Head edits'
                                        : 'Freeze teaching loads so they cannot be edited during schedule generation'
                                    }
                                    icon={
                                      isLocked ? (
                                        <Unlock size={14} aria-hidden='true' />
                                      ) : (
                                        <Lock size={14} aria-hidden='true' />
                                      )
                                    }
                                    onClick={() =>
                                      handleToggleDepartmentLock(
                                        row.department_id,
                                        row.department_name,
                                        isLocked
                                      )
                                    }
                                  >
                                    {isLocked ? 'Unlock' : 'Lock'}
                                  </Button>
                                </TD>
                              </TR>
                            );
                          })}
                        </TBody>
                      </Table>
                    </TableContainer>
                  </div>
                )}
              </CardBody>
            </>
          );
        })()}
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Generate schedule</CardTitle>
            <p className='mt-1 text-body-sm text-text-secondary'>
              Run the scheduling engine for all assignments in the active term,
              or for a single imported dataset.
            </p>
          </div>
        </CardHeader>
        <CardBody className='space-y-4'>
          <div className='flex flex-wrap gap-4'>
            <SelectField
              id='schedule-algorithm'
              label='Algorithm'
              containerClassName='basis-[calc(50%-0.5rem)] min-w-0 sm:flex-1 sm:basis-0'
              value={algorithm}
              onChange={(event) => {
                const next = event.target.value as typeof algorithm;
                setAlgorithm(next);
                if (next === 'min_conflicts') setTimeLimitS(10);
              }}
            >
              <option value='greedy'>Greedy</option>
              <option value='min_conflicts'>Min conflicts</option>
              <option value='backtracking'>Backtracking</option>
            </SelectField>

            <SelectField
              id='schedule-time-limit'
              label='Time limit'
              containerClassName='basis-[calc(50%-0.5rem)] min-w-0 sm:flex-1 sm:basis-0'
              value={timeLimitS ?? ''}
              onChange={(event) =>
                setTimeLimitS(event.target.value ? Number(event.target.value) : null)
              }
            >
              <option value='10'>10 seconds</option>
              <option value='30'>30 seconds</option>
              <option value='60'>60 seconds</option>
              <option value='120'>120 seconds</option>
              <option value='300'>300 seconds</option>
              <option value='600'>600 seconds</option>
            </SelectField>

            <SelectField
              id='schedule-term'
              label='Academic term'
              containerClassName='basis-[calc(50%-0.5rem)] min-w-0 sm:flex-1 sm:basis-0'
              value={effectiveTermId ?? ''}
              onChange={(event) =>
                setSelectedTermId(
                  event.target.value ? Number(event.target.value) : null
                )
              }
              disabled={!terms || terms.length === 0}
            >
              <option value=''>Select term…</option>
              {(terms ?? []).map((term) => (
                <option key={term.id} value={term.id}>
                  {`${term.school_year.split('-')[0]} – ${term.term_type}`}
                </option>
              ))}
            </SelectField>

            <SelectField
              id='schedule-department'
              label='Department scope'
              containerClassName='basis-[calc(50%-0.5rem)] min-w-0 sm:flex-1 sm:basis-0'
              value={selectedDepartmentId ?? ''}
              onChange={(event) =>
                setSelectedDepartmentId(
                  event.target.value ? Number(event.target.value) : null
                )
              }
            >
              <option value=''>All departments (full campus)</option>
              {(departments ?? []).map((dept) => (
                <option key={dept.id} value={dept.id}>
                  {dept.name}
                </option>
              ))}
            </SelectField>

            <SelectField
              id='schedule-import-batch'
              label='Dataset / imported file'
              containerClassName='basis-[calc(50%-0.5rem)] min-w-0 sm:flex-1 sm:basis-0'
              value={selectedImportBatchId ?? ''}
              onChange={(event) =>
                setSelectedImportBatchId(
                  event.target.value ? Number(event.target.value) : null
                )
              }
              disabled={batchesLoading}
            >
              <option value=''>All active records</option>
              {(importBatches ?? [])
                .filter((batch) => batch.status === 'committed')
                .map((batch) => (
                  <option key={batch.id} value={batch.id}>
                    {`${batch.filename || `Batch #${batch.id}`} · ${new Date(
                      batch.created_at
                    ).toLocaleDateString()}`}
                  </option>
                ))}
            </SelectField>

            <div className='flex basis-[calc(50%-0.5rem)] items-end min-w-0 sm:flex-1 sm:basis-0'>
              <Button
                onClick={handleGenerate}
                loading={generateSchedule.isPending}
                icon={<Sparkles size={16} aria-hidden='true' />}
                className='w-full'
              >
                {generateSchedule.isPending
                  ? 'Generating…'
                  : 'Generate schedule'}
              </Button>
            </div>
          </div>

          <label className='flex items-start gap-2 rounded-control border border-border bg-surface-secondary px-3 py-2.5'>
            <input
              type='checkbox'
              checked={generateAutoAssign}
              onChange={(event) => setGenerateAutoAssign(event.target.checked)}
              className='mt-0.5 h-4 w-4 rounded border-border text-apple-green-600'
            />
            <span>
              <span className='block text-body-sm font-medium text-text-primary'>
                Auto-assign teaching loads from imported preferences
              </span>
              <span className='block text-caption text-text-tertiary'>
                Creates assignments from published preferences before
                generation. Existing manual assignments are preserved.
                {selectedDepartmentId !== null &&
                  ' Generating one department locks and preserves other departments’ placed classes in the active run.'}
              </span>
            </span>
          </label>

          {generateError && <Alert tone='danger'>{generateError}</Alert>}

          {generateResult && (
            <div
              ref={resultRef}
              className='space-y-4 rounded-card border border-border bg-surface p-4 sm:p-5'
            >
              <div className='flex flex-wrap items-center gap-2'>
                <h3 className='mr-auto text-h3 text-text-primary'>
                  Generation results
                </h3>
                <Badge
                  tone={generateResult.feasible ? 'success' : 'danger'}
                  size='md'
                >
                  {generateResult.feasible ? 'Feasible' : 'Infeasible'}
                </Badge>
                {generateResult.import_batch_filename ? (
                  <Badge tone='neutral' size='md'>
                    {generateResult.import_batch_filename}
                  </Badge>
                ) : null}
                <IconButton
                  label='Dismiss generation results'
                  size='sm'
                  onClick={() => setGenerateResult(null)}
                >
                  <X size={16} aria-hidden='true' />
                </IconButton>
              </div>

              <dl className='grid grid-cols-2 gap-3 sm:grid-cols-3'>
                <div className='rounded-control border border-border bg-surface-secondary p-3'>
                  <dt className='text-caption text-text-secondary'>Run ID</dt>
                  <dd className='mt-0.5 text-body font-medium text-text-primary'>
                    {generateResult.run_id}
                  </dd>
                </div>
                <div className='rounded-control border border-border bg-surface-secondary p-3'>
                  <dt className='text-caption text-text-secondary'>
                    Algorithm
                  </dt>
                  <dd className='mt-0.5 text-body font-medium text-text-primary'>
                    {formatAlgorithm(generateResult.algorithm)}
                  </dd>
                </div>
                <div className='rounded-control border border-border bg-surface-secondary p-3'>
                  <dt className='text-caption text-text-secondary'>Classes</dt>
                  <dd className='mt-0.5 text-body font-medium text-text-primary'>
                    {generateResult.class_count}
                  </dd>
                </div>
                <div className='rounded-control border border-border bg-surface-secondary p-3'>
                  <dt className='text-caption text-text-secondary'>
                    Violations
                  </dt>
                  <dd
                    className={cn(
                      'mt-0.5 text-body font-medium',
                      generateResult.violations.length > 0
                        ? 'text-danger'
                        : 'text-text-primary'
                    )}
                  >
                    {generateResult.violations.length}
                  </dd>
                </div>
                <div className='rounded-control border border-border bg-surface-secondary p-3'>
                  <dt className='text-caption text-text-secondary'>Unplaced</dt>
                  <dd
                    className={cn(
                      'mt-0.5 text-body font-medium',
                      generateResult.unplaced.length > 0
                        ? 'text-danger'
                        : 'text-text-primary'
                    )}
                  >
                    {generateResult.unplaced.length}
                  </dd>
                </div>
                <div className='rounded-control border border-border bg-surface-secondary p-3'>
                  <dt className='text-caption text-text-secondary'>Runtime</dt>
                  <dd className='mt-0.5 text-body font-medium tabular-nums text-text-primary'>
                    {formatRuntime(generateResult.runtime_ms)}
                  </dd>
                </div>
              </dl>

              {generateResult.auto_assign &&
                generateResult.auto_assign.requirements === 0 && (
                  <Alert tone='warning' title='No schedule requirements found'>
                    Auto-assign found no curriculum section-subject links for
                    this term, so the engine had nothing to place. Import a
                    Curriculum for this term&apos;s semester (or activate a
                    term with the matching semester) and generate again.
                  </Alert>
                )}

              {generateResult.auto_assign &&
                (generateResult.auto_assign.requirements ?? 0) > 0 &&
                generateResult.auto_assign.created === 0 && (
                  <Alert tone='warning' title='No teaching loads auto-assigned'>
                    {generateResult.auto_assign.requirements} requirements were
                    found but none could be assigned (
                    {generateResult.auto_assign.unmatched} unmatched). Check
                    professor qualifications and availability.
                  </Alert>
                )}

              {generateResult.soft_score != null && (
                <p className='text-body-sm text-text-secondary'>
                  Soft score:{' '}
                  <span className='font-medium text-text-primary'>
                    {generateResult.soft_score.toFixed(1)}
                  </span>
                </p>
              )}

              {generateResult.violations.length > 0 && (
                <Alert tone='danger' title='Violations'>
                  <ul className='list-disc space-y-1 pl-4'>
                    {generateResult.violations.slice(0, 10).map((violation, index) => (
                      <li key={index}>{formatViolation(violation)}</li>
                    ))}
                  </ul>
                  {generateResult.violations.length > 10 && (
                    <p className='mt-1'>
                      and {generateResult.violations.length - 10} more.
                    </p>
                  )}
                </Alert>
              )}

              {generateResult.unplaced.length > 0 && (
                <Alert tone='warning' title='Unplaced meetings' className='text-caption'>
                  <ul className='max-h-48 space-y-1.5 overflow-y-auto pr-1'>
                    {generateResult.unplaced
                      .slice(0, showAllUnplaced ? undefined : 10)
                      .map((meeting) => (
                      <li
                        key={meeting.meeting_id}
                        className='flex flex-wrap items-start justify-between gap-2'
                      >
                        <span>
                          <span className='font-medium text-text-primary'>
                            {meeting.subject_code} — {meeting.subject_name}
                          </span>
                          <span className='block text-caption text-text-secondary'>
                            {meeting.section_name} ·{' '}
                            {meeting.prof_label?.trim()
                              ? `Prof. ${meeting.prof_label.trim().replace(/^demo_/, '')}`
                              : 'Unassigned professor'}
                            {meeting.mode ? ` · ${meeting.mode}` : ''} ·{' '}
                            {meeting.hours}h
                          </span>
                          <span className='block text-caption text-text-tertiary'>
                            {meeting.reason}
                          </span>
                        </span>
                        <span
                          title={
                            meeting.assignment_id <= 0
                              ? 'This meeting has no saved assignment and cannot be placed.'
                              : 'Place this meeting in a conflict-free slot'
                          }
                        >
                          <Button
                            size='sm'
                            variant='secondary'
                            className='h-8 px-2 text-xs'
                            disabled={meeting.assignment_id <= 0}
                            onClick={() => setResolvingMeeting(meeting)}
                          >
                            Resolve
                          </Button>
                        </span>
                      </li>
                    ))}
                  </ul>
                  {generateResult.unplaced.length > 10 && (
                    <button
                      type='button'
                      onClick={() => setShowAllUnplaced((current) => !current)}
                      className='mt-1 text-caption font-medium text-apple-green-700 hover:underline'
                    >
                      {showAllUnplaced
                        ? 'Show fewer'
                        : `Show all ${generateResult.unplaced.length}`}
                    </button>
                  )}
                </Alert>
              )}

              {(generateResult.feasible ||
                generateResult.violations.length > 0 ||
                generateResult.unplaced.length > 0) && (
                <div className='flex flex-wrap items-center gap-3'>
                  {(generateResult.violations.length > 0 ||
                    generateResult.unplaced.length > 0) && (
                    <LinkButton
                      to='/registrar/schedules'
                      variant='secondary'
                      icon={<AlertTriangle size={16} aria-hidden='true' />}
                    >
                      Review conflicts
                    </LinkButton>
                  )}
                  {published ? (
                    <Button disabled className='flex-1 sm:flex-none'>
                      Published
                    </Button>
                  ) : hardOverlaps === 0 &&
                    generateResult.unplaced.length === 0 ? (
                    <Button
                      onClick={() => handlePublish(false)}
                      loading={publishRun.isPending}
                      disabled={conflictsPending}
                      className='flex-1 sm:flex-none'
                    >
                      {publishRun.isPending
                        ? 'Publishing…'
                        : 'Publish schedule'}
                    </Button>
                  ) : hardOverlaps === 0 ? (
                    <Button
                      variant='secondary'
                      onClick={() => setPublishConfirmOpen(true)}
                      loading={publishRun.isPending}
                      disabled={conflictsPending}
                      className='flex-1 sm:flex-none'
                    >
                      Publish anyway
                    </Button>
                  ) : null}
                </div>
              )}
            </div>
          )}
        </CardBody>
      </Card>

      <ConfirmDialog
        open={publishConfirmOpen}
        onClose={() => setPublishConfirmOpen(false)}
        onConfirm={() => handlePublish(true)}
        title='Publish a partial schedule?'
        description={`${generateResult?.unplaced.length ?? 0} meeting${
          (generateResult?.unplaced.length ?? 0) === 1 ? '' : 's'
        } could not be placed. Publishing now leaves them out of the timetable.`}
        confirmLabel='Publish anyway'
        loading={publishRun.isPending}
      />

      {resolvingMeeting && (
        <ResolveUnplacedModal
          runId={generateResult?.run_id ?? null}
          meeting={resolvingMeeting}
          onClose={() => setResolvingMeeting(null)}
          onResolved={(data) => {
            setGenerateResult((current) => {
              if (!current) return current;
              const remaining = data.unplaced;
              const otherViolations = current.violations.filter(
                (violation) => !violation.toLowerCase().includes('not placed')
              );
              const violations = remaining.length
                ? [
                    ...otherViolations,
                    `${remaining.length} meeting(s) not placed`,
                  ]
                : otherViolations;
              return {
                ...current,
                unplaced: remaining,
                violations,
                feasible:
                  remaining.length === 0 && otherViolations.length === 0,
              };
            });
          }}
        />
      )}
    </section>
  );
}
