export type UserRole =
  | 'registrar'
  | 'department_head'
  | 'professor'
  | 'student'
  | 'user';

export interface TeacherProfile {
  id: number;
  user: { id: number; username: string; full_name: string; email: string };
  username: string;
  full_name: string;
  department: number | null;
  department_name: string;
  max_daily_hours: number;
  max_consecutive: number;
}

export interface User {
  id: number;
  username: string;
  email: string;
  first_name?: string;
  last_name?: string;
  role: UserRole;
  is_staff: boolean;
  professor?: {
    id: number;
    department: string | null;
    max_daily_hours: number;
    max_consecutive: number;
  } | null;
  department?: { id: number; name: string } | null;
}

export interface AuthCredentials {
  email: string;
  password: string;
}

export interface TimeSlot {
  id: number;
  label: string;
}

export interface AvailableSlot {
  day_of_week: number;
  day_label?: string;
  time_slot: TimeSlot;
  time_label?: string;
  available: boolean;
  reason?: string;
}

export interface AssignmentComponent {
  id: number;
  label: string;
  room_type: string;
  scheduled: boolean;
  schedule: {
    id: number;
    day_of_week: number;
    time_slot: string;
    room: string;
  } | null;
}

export interface AssignmentComponents {
  assignment_id: number;
  course: { code: string; title: string };
  section: { code: string; student_count: number };
  components: AssignmentComponent[];
}

export interface CourseAssignment {
  id: number;
  course: { id: number; code: string; title: string };
  section: {
    id: number;
    code: string;
    program: string | null;
    year_level: number | null;
    student_count: number;
    academic_term: number;
  };
  type: string;
  scheduled: boolean;
}

export interface ScheduledCourse {
  id: number;

  course: {
    id: number;
    code: string;
    title: string;
  };

  section: {
    id: number;
    code: string;
    program: string | null;
    year_level: number | null;
    student_count: number;
    academic_term: number;
  };

  type: string;

  room: {
    id: number;
    code: string;
  };

  day_of_week: number;

  start_time: string;
  end_time: string | null;
}

export interface RoomType {
  id: number;
  name: string;
}

export interface Room {
  id: number;
  name: string;
  capacity: number;
  department: number | null;
  department_name: string;
  building: string;
  room_type: string;
  room_type_display?: string;
  is_active?: boolean;
}

export interface Department {
  id: number;
  name: string;
  head: number | null;
  head_name: string;
  head_email: string;
}

export interface ProfessorSubject {
  id: number;
  professor: number;
  professor_name: string;
  professor_department_id: number | null;
  professor_department_name: string;
  subject: number;
  subject_code: string;
  subject_title: string;
  is_preferred: boolean;
  modality?: 'synchronous' | 'asynchronous';
}

export interface SectionSubject {
  id: number;
  section: number;
  section_name: string;
  subject: number;
  subject_code: string;
  subject_title: string;
  term: number | null;
  is_active?: boolean;
}

export interface AutoAssignResult {
  term_id: number;
  department_id?: number | null;
  term: string;
  created: number;
  skipped_existing: number;
  unmatched: number;
  requirements?: number;
  created_count: number;
  skipped: number;
  unassigned_count: number;
  created_items: Array<{
    assignment_id: number;
    professor_id: number;
    professor_name: string;
    section_id: number;
    section_name: string;
    subject_id: number;
    subject_code: string;
    subject_title: string;
    lec_hours: number;
    lab_hours: number;
  }>;
  unassigned: Array<{
    section_id: number;
    section_name: string;
    subject_id: number;
    subject_code: string;
    subject_title: string;
    reason: string;
  }>;
}

export const DAY_LABELS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export interface AcademicTerm {
  id: number;
  name: string;
  code?: string;
  school_year: string;
  term_type: string;
  semester?: 1 | 2 | 3;
  start_date: string;
  end_date: string;
  is_active: boolean;
  created_at: string;
}

export interface CoursePrerequisite {
  id: number;
  code: string;
  title: string;
}

export interface Course {
  id: number;
  code: string;
  title: string;
  description?: string;
  prerequisites?: CoursePrerequisite[];
  units: string;
  lec_hours: number;
  lab_hours: number;
  semester?: 1 | 2 | 3 | null;
  semester_display?: string;
  is_active: boolean;
  created_at: string;
}

export interface Section {
  id: number;
  name: string;
  headcount: number;
  program: string | null;
  year_level: number | null;
  term: number | null;
  is_active: boolean;
}

export interface CourseComponent {
  id: number;
  course: Course;
  room_type: RoomType;
  label: string;
  duration: number;
  is_active: boolean;
  created_at: string;
}

export interface CourseAssignmentMeeting {
  id: number;
  order: number;
  mode: string;
  mode_display: string;
  duration_slots: number;
}

export interface CourseAssignmentDetail {
  id: number;
  prof: number;
  subject: number;
  section: number;
  term: number;
  meetings: CourseAssignmentMeeting[];
  prof_name: string;
  subject_label: string;
  subject_description?: string;
  section_name: string;
  section_headcount: number;
  source?: 'manual' | 'auto';
}

export interface Schedule {
  id: number;
  run: number;
  assignment: number;
  assignment_label: string;
  prof_id: number;
  prof_name: string;
  subject_id?: number;
  section_id: number;
  section_name: string;
  section_program?: string | null;
  subject_label: string;
  subject_description?: string;
  room: number | null;
  room_name: string | null;
  day: number;
  day_display: string;
  start_time: string;
  end_time: string | null;
  duration_slots: number;
  mode: string | null;
  mode_display: string | null;
  department_id?: number | null;
  department_name?: string | null;
  term: number | null;
}

export interface ScheduleRun {
  id: number;
  algorithm: string;
  status: 'feasible' | 'infeasible';
  runtime_ms: number;
  soft_score: number | null;
  created_by: number | null;
  created_at: string;
  term: number | null;
  published: boolean;
  class_count: number;
  unplaced?: UnplacedMeeting[];
}

export interface TeacherListItem {
  id: number;
  user_id: number;
  username: string;
  full_name: string;
  email?: string;
  department: number | null;
  department_name: string;
  is_active?: boolean;
  is_department_head?: boolean;
  term_load_hours?: number | null;
  is_qualified_for_subject?: boolean;
  is_preferred_for_subject?: boolean;
  is_servicing_department?: boolean;
}

export interface RegistrarSchedulePayload {
  course_assignment: number;
  course_component: number;
  room: number;
  start_time: string;
  day_of_week: number;
}

export interface ScheduleCreatePayload {
  course_assignment: number;
  course_component?: number;
  room: number;
  start_time: string;
  day_of_week: number;
  duration_slots?: number;
  mode?: string;
}

export interface ImportRecord {
  id: number;
  course_code: string;
  course_title: string;
  section_code: string;
  program: string | null;
  year_level: number | null;
  student_count: number;
  teacher_employee_no: string;
  teacher_full_name: string | null;
  term_name: string;
  term_school_year: string;
  component_type: 'lecture' | 'laboratory';
  is_valid: boolean;
  error_message: string | null;
}

export interface ImportPreviewItem {
  row: number;
  action: 'create' | 'update' | 'error';
  errors: string[];
  data: Record<string, unknown>;
}

export interface ImportPreviewResponse {
  preview_token: string;
  valid: boolean;
  term_name?: string;
  academic_term_id?: number | null;
  summary: {
    creates: number;
    updates: number;
    skipped: number;
    errors: number;
  };
  details: Array<{ model: string; action: string; count: number }>;
  preview_items: Record<string, ImportPreviewItem[]>;
  errors: Array<{ sheet: string; row: number; field: string; message: string }>;
}

export interface ImportCommitResponse {
  committed: boolean;
  summary: { creates: number; updates: number };
  batch_id?: number;
  term_name?: string;
  auto_assign_summary?: AutoAssignResult | null;
  errors?: Array<{ sheet: string; row: number; field: string; message: string }>;
}

export interface ImportBatch {
  id: number;
  filename: string;
  status: 'committed' | 'rolled_back';
  summary: {
    creates?: number;
    updates?: number;
    skipped?: number;
    errors?: number;
  };
  uploaded_by: string | null;
  created_at: string;
}

export interface ImportBatchRollbackResponse {
  id: number;
  status: 'committed' | 'rolled_back';
}

export interface GenerateSchedulePayload {
  algorithm: 'greedy' | 'min_conflicts' | 'backtracking';
  time_limit_s?: number;
  term_id?: number;
  auto_assign?: boolean;
  import_batch_id?: number | null;
  department_id?: number | null;
}

export interface UnplacedMeeting {
  meeting_id: number;
  assignment_id: number;
  prof_label: string;
  subject_code: string;
  subject_name: string;
  section_name: string;
  mode: string;
  duration_slots: number;
  hours: number;
  reason: string;
}

export interface UnplacedOption {
  day: number;
  day_display: string;
  start_time: string;
  end_time: string;
  room_id: number | null;
  room_name: string;
  prof_id?: number | null;
  labels?: string[];
}

export interface AlternateProfessorOption {
  prof_id: number;
  prof_label: string;
  department: string;
  /** Has a ProfessorSubject preference link for this subject (Tier 1). */
  is_preferred: boolean;
  options: UnplacedOption[];
}

export interface UnplacedOptionsResponse {
  meeting: UnplacedMeeting;
  options: UnplacedOption[];
  relaxed_options: UnplacedOption[];
  alternate_professors: AlternateProfessorOption[];
  general_available: boolean;
}

export interface ResolveUnplacedResponse {
  class: Schedule;
  unplaced: UnplacedMeeting[];
  status: 'feasible' | 'infeasible';
  feasible: boolean;
  hard_overlaps: number;
}

export interface GenerateScheduleResponse {
  run_id: number;
  algorithm: string;
  status: 'feasible' | 'infeasible';
  feasible: boolean;
  runtime_ms: number;
  soft_score: number;
  class_count: number;
  violations: string[];
  warnings?: string[];
  unplaced: UnplacedMeeting[];
  auto_assign?: AutoAssignResult;
  import_batch_id?: number | null;
  import_batch_filename?: string;
  department_id?: number | null;
  department_name?: string;
  preserved_other_classes?: number;
  merged_into_existing_run?: boolean;
}

export interface DepartmentLoadSubmission {
  department_id: number;
  department_name: string;
  term_id: number | null;
  status: 'draft' | 'submitted' | 'locked';
  assignment_count: number;
  professor_count?: number;
  has_programs?: boolean;
  submitted_by_name: string | null;
  submitted_at: string | null;
  locked_by_name: string | null;
  locked_at: string | null;
  notes: string;
}

export interface ScheduledClass {
  id: number;
  course_code: string;
  course_title: string;
  teacher_name: string;
  section_code: string;
  room: number;
  room_code: string;
  room_name: string;
  day: number;
  day_of_week: number;
  start_time: string;
  end_time: string;
  duration_slots: number;
}

export interface CreateAssignmentPayload {
  academic_term?: number;
  teacher: number;
  course: number;
  section: number;
  type: 'sync' | 'lab' | 'async';
  duration_slots?: number;
}

export interface ProfessorAssignment {
  id: number;
  subject: { id: number; code: string; title: string; units: string };
  section: {
    id: number;
    name: string;
    headcount: number;
    program: string | null;
    year_level: number | null;
  };
  term: { id: number; code: string; name: string } | null;
  meetings: Array<{ id: number; order: number; mode: string; mode_display: string; duration_slots: number }>;
}

export interface ProfessorProfile {
  id: number;
  user: { id: number; username: string; full_name: string; email: string };
  department: { id: number; name: string } | null;
  max_daily_hours: number;
  max_consecutive: number;
  active_term: { id: number; code: string; name: string } | null;
  assignments: ProfessorAssignment[];
}

export interface PublicClass {
  id: number;
  day: number;
  day_name: string;
  start_time: string;
  end_time: string;
  duration_slots: number;
  subject: { code: string; title: string; description?: string };
  section: { id: number; name: string; program: string | null; year_level: number | null };
  room: { id: number; name: string; building: string } | null;
  professor: { id: number; name: string; department: string | null };
  mode: string | null;
  mode_display: string | null;
  department_name?: string | null;
}

export interface MeetingPreference {
  mode: 'sync' | 'lab' | 'async';
  duration_slots: number;
  preferred_days?: number[];
  preferred_start?: string | null;
  preferred_end?: string | null;
  earliest_start?: string | null;
  latest_end?: string | null;
}

export interface ProfessorPreference {
  id: number;
  professor: number;
  professor_name: string;
  professor_department: string | null;
  department_id: number | null;
  subject: number;
  subject_code: string;
  subject_title: string;
  subject_description?: string;
  section: number | null;
  section_name: string | null;
  term: number;
  term_code: string;
  meetings: MeetingPreference[];
  status: 'draft' | 'submitted' | 'published' | 'rejected';
  submitted_at: string | null;
  published_at: string | null;
  reviewed_by: number | null;
  review_notes: string;
  created_at: string;
  updated_at: string;
}

export interface ProfessorPreferenceListItem {
  id: number;
  professor: number;
  professor_name: string;
  subject: number;
  subject_code: string;
  subject_title: string;
  subject_description?: string;
  section: number | null;
  section_name: string | null;
  term: number;
  term_code: string;
  meetings: MeetingPreference[];
  meeting_count: number;
  total_duration: number;
  status: 'draft' | 'submitted' | 'published' | 'rejected';
  submitted_at: string | null;
  published_at: string | null;
  reviewed_by: number | null;
  review_notes: string;
  created_at: string;
  updated_at: string;
}

export interface PreferenceSubmission {
  id: number;
  department: number;
  department_name: string;
  term: number;
  term_code: string;
  submitted_by: number;
  submitted_by_name: string;
  submitted_at: string;
  status: 'pending' | 'accepted';
  items: SubmissionItem[];
}

export interface SubmissionItem {
  id: number;
  preference: ProfessorPreferenceListItem;
  action: 'publish' | 'reject';
  notes: string;
}

export interface AvailabilityWindow {
  id: number;
  prof: number;
  term: number;
  day: number;
  start_time: string;
  end_time: string;
  is_preferred: boolean;
}

export interface GenerateFromPublishedPayload {
  algorithm: 'greedy' | 'min_conflicts' | 'backtracking';
  time_limit_s?: number;
  term_id?: number;
  force?: boolean;
}

export interface GenerateFromPublishedResponse {
  run_id: number;
  algorithm: string;
  status: 'feasible' | 'infeasible';
  feasible: boolean;
  runtime_ms: number;
  soft_score: number;
  class_count: number;
  violations: string[];
  warnings: string[];
  unplaced: UnplacedMeeting[];
  source: 'published_preferences';
  published_preferences_count: number;
}
