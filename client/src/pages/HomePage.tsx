import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Cpu,
  FileSpreadsheet,
  ShieldCheck,
} from 'lucide-react';
import { BrandMark } from '../components/shared/BrandMark';

const SAMPLE_SLOTS = [
  {
    day: 'Mon',
    time: '08:00 – 09:30',
    code: 'CS 201',
    title: 'Data Structures',
    room: 'RM 304',
    type: 'sync',
    prof: 'Dr. Santos',
  },
  {
    day: 'Tue',
    time: '10:00 – 12:00',
    code: 'CS 201L',
    title: 'Data Structures Lab',
    room: 'LAB 2',
    type: 'lab',
    prof: 'Dr. Santos',
  },
  {
    day: 'Wed',
    time: '13:00 – 14:30',
    code: 'MATH 104',
    title: 'Discrete Mathematics',
    room: 'RM 210',
    type: 'sync',
    prof: 'Prof. Reyes',
  },
  {
    day: 'Thu',
    time: '09:00 – 10:30',
    code: 'ENG 102',
    title: 'Academic Writing',
    room: 'ASYNC',
    type: 'async',
    prof: 'Prof. Cruz',
  },
  {
    day: 'Fri',
    time: '14:00 – 16:00',
    code: 'IT 305',
    title: 'Database Systems',
    room: 'LAB 1',
    type: 'lab',
    prof: 'Engr. Lim',
  },
] as const;

const ROLES = [
  {
    role: 'Registrars',
    scope: 'Master Data & Publication',
    summary:
      'Manage departments, rooms, subjects, sections, and faculty. Run conflict-free timetable generation, compare engine quality, and publish term schedules.',
  },
  {
    role: 'Department Heads',
    scope: 'Load & Room Readiness',
    summary:
      'Review and submit faculty teaching loads, verify room ownership and capacity constraints, and coordinate section assignments before publication.',
  },
  {
    role: 'Professors',
    scope: 'Availability & Timetable',
    summary:
      'Set weekly availability and preferred teaching windows, declare busy blocks, and view finalized personal timetables across sync, async, and lab sessions.',
  },
  {
    role: 'Students & Public Viewers',
    scope: 'Published Lookup',
    summary:
      'Browse published term schedules by section, subject, or room without signing in.',
  },
] as const;

const ENGINES = [
  {
    name: 'greedy',
    label: 'Greedy',
    focus: 'Single-pass baseline',
    detail: 'Constructs a feasible timetable in one pass for rapid iteration and quick feasibility checks.',
  },
  {
    name: 'min_conflicts',
    label: 'Min-Conflicts',
    focus: 'Iterative local repair',
    detail: 'Resolves remaining clashes and improves soft-score quality across weekly spread and preferred windows.',
  },
  {
    name: 'backtracking',
    label: 'Backtracking',
    focus: 'Exhaustive constraint search',
    detail: 'Explores valid assignments systematically when tight room or faculty constraints leave little slack.',
  },
] as const;

function HeroVectors() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      {/* Subtle architectural timetable grid */}
      <svg
        className="absolute inset-0 h-full w-full text-apple-green-700/[0.045]"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <pattern
            id="hero-timetable-grid"
            width="64"
            height="64"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 64 0 L 0 0 0 64"
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
            />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#hero-timetable-grid)" />
      </svg>

      {/* Top-right orbital constraint rings & flowing dashed path */}
      <svg
        className="absolute -right-24 -top-24 h-[560px] w-[560px] text-apple-green-600/20 animate-float-slow"
        viewBox="0 0 440 440"
        fill="none"
      >
        <circle
          cx="220"
          cy="220"
          r="182"
          stroke="currentColor"
          strokeWidth="1"
          strokeDasharray="6 6"
          className="animate-dash-flow"
        />
        <circle cx="220" cy="220" r="128" stroke="currentColor" strokeWidth="1" />
        <path d="M38 220H402M220 38V402" stroke="currentColor" strokeWidth="0.75" />
        <rect
          x="292"
          y="112"
          width="34"
          height="18"
          rx="4"
          fill="#1D8754"
          fillOpacity="0.12"
          stroke="currentColor"
          strokeWidth="1"
        />
        <circle cx="110" cy="296" r="5" fill="#1D8754" fillOpacity="0.35" />
      </svg>

      {/* Bottom-left drifting matrix blocks */}
      <svg
        className="absolute -left-16 bottom-4 h-[360px] w-[360px] text-apple-green-600/15 animate-float-slow-reverse"
        viewBox="0 0 320 320"
        fill="none"
      >
        <rect
          x="44"
          y="44"
          width="216"
          height="216"
          rx="24"
          stroke="currentColor"
          strokeWidth="1"
        />
        <rect
          x="84"
          y="84"
          width="136"
          height="136"
          rx="16"
          stroke="currentColor"
          strokeWidth="1"
          strokeDasharray="5 5"
          className="animate-dash-flow"
        />
        <rect
          x="108"
          y="138"
          width="68"
          height="22"
          rx="5"
          fill="#1D8754"
          fillOpacity="0.1"
        />
      </svg>

      {/* Subtle mid-canvas drifting geometric accent */}
      <svg
        className="hidden lg:block absolute left-[46%] top-12 h-32 w-32 text-apple-green-600/20 animate-drift-x"
        viewBox="0 0 120 120"
        fill="none"
      >
        <path
          d="M20 60H100M60 20V100"
          stroke="currentColor"
          strokeWidth="1"
          strokeDasharray="3 4"
        />
        <rect
          x="46"
          y="46"
          width="28"
          height="28"
          rx="6"
          stroke="currentColor"
          strokeWidth="1.2"
        />
      </svg>
    </div>
  );
}

export default function HomePage() {
  return (
    <div className="min-h-screen bg-surface text-text-primary flex flex-col antialiased">
      {/* Top Navigation */}
      <header className="border-b border-border bg-surface/95 backdrop-blur-md sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-6">
          <Link
            to="/"
            className="flex items-center gap-2.5 font-semibold tracking-tight text-text-primary group"
          >
            <BrandMark className="transition-transform duration-200 group-hover:scale-105" />
            <span className="text-[15px] tracking-[-0.015em]">Schedule Maker</span>
          </Link>

          <nav className="flex items-center gap-6 text-sm font-medium text-text-secondary">
            <Link to="/student" className="hover:text-text-primary transition-colors">
              Published Schedules
            </Link>
            <Link to="/guide" className="hover:text-text-primary transition-colors">
              User Guide
            </Link>
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 rounded-control bg-apple-green-600 px-4 py-2 text-sm font-medium text-white shadow-[0_1px_2px_rgba(21,71,49,0.22)] hover:bg-apple-green-700 active:scale-[0.985] transition-all duration-150"
            >
              Sign In
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero / First Viewport */}
        <section className="relative overflow-hidden border-b border-border-light bg-surface-tertiary">
          <HeroVectors />

          <div className="relative z-10 max-w-6xl mx-auto px-6 py-20 lg:py-28 grid lg:grid-cols-12 gap-12 lg:gap-14 items-center">
            <div className="lg:col-span-6 space-y-7 animate-rise-in">
              <h1 className="font-display text-4xl sm:text-[3.25rem] font-semibold tracking-[-0.025em] leading-[1.08] text-text-primary text-balance">
                Conflict-free academic timetables, built for every term.
              </h1>
              <p className="text-base sm:text-[17px] text-text-secondary leading-[1.65] max-w-xl">
                Schedule Maker turns departmental workloads into verified weekly schedules—enforcing room capacity,
                faculty availability, and consecutive-hour limits while optimizing teaching quality.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  to="/login"
                  className="inline-flex items-center gap-2 rounded-control bg-apple-green-600 px-5 py-3 text-sm font-medium text-white shadow-[0_1px_2px_rgba(21,71,49,0.22)] hover:bg-apple-green-700 active:scale-[0.985] transition-all duration-150"
                >
                  Sign in to Portal
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <Link
                  to="/student"
                  className="inline-flex items-center gap-2 rounded-control border border-border bg-surface px-5 py-3 text-sm font-medium text-text-primary shadow-[0_1px_2px_rgba(29,29,31,0.04)] hover:bg-surface-secondary hover:border-border-control active:scale-[0.985] transition-all duration-150"
                >
                  Browse Published Schedules
                </Link>
              </div>

              <div className="pt-2 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-medium text-text-tertiary">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-apple-green-600" />
                  Zero double-booking guarantee
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Cpu className="w-4 h-4 text-apple-green-600" />
                  3 interchangeable engines
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <FileSpreadsheet className="w-4 h-4 text-apple-green-600" />
                  XLSX &amp; PDF export
                </span>
              </div>
            </div>

            {/* Synthetic Timetable Preview */}
            <div
              className="lg:col-span-6 animate-rise-in"
              style={{ animationDelay: '90ms' }}
            >
              <div className="rounded-xl border border-border bg-surface shadow-[0_14px_36px_rgba(29,29,31,0.07)] overflow-hidden">
                <div className="px-4 py-3 border-b border-border-light bg-surface-secondary flex items-center justify-between text-xs">
                  <span className="font-medium text-text-primary">
                    Sample Timetable Preview · First Semester
                  </span>
                  <span className="inline-flex items-center gap-1 text-success font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    0 Hard Conflicts
                  </span>
                </div>

                <div className="divide-y divide-border-light">
                  {SAMPLE_SLOTS.map((slot) => (
                    <div
                      key={`${slot.day}-${slot.code}`}
                      className="px-4 py-3.5 flex items-center justify-between gap-4 text-sm hover:bg-surface-tertiary transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-10 shrink-0 text-xs font-semibold uppercase tracking-wide text-text-tertiary">
                          {slot.day}
                        </span>
                        <div className="min-w-0">
                          <div className="font-medium text-text-primary truncate">
                            {slot.code} · {slot.title}
                          </div>
                          <div className="text-xs text-text-secondary tabular-nums">
                            {slot.time} · {slot.prof}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`px-2 py-0.5 rounded text-xs font-medium border ${
                            slot.type === 'lab'
                              ? 'bg-info-soft text-info border-info-border'
                              : slot.type === 'async'
                                ? 'bg-warning-soft text-warning border-warning-border'
                                : 'bg-success-soft text-success border-success-border'
                          }`}
                        >
                          {slot.type}
                        </span>
                        <span className="text-xs font-mono text-text-secondary w-14 text-right">
                          {slot.room}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Role-Scoped Workflows (Editorial Ruled Index) */}
        <section className="max-w-6xl mx-auto px-6 py-20">
          <div className="grid lg:grid-cols-12 gap-12">
            <div className="lg:col-span-4 space-y-3">
              <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-[-0.02em] text-text-primary">
                Built around academic roles
              </h2>
              <p className="text-sm sm:text-base text-text-secondary leading-relaxed">
                Every user sees only the controls, constraints, and schedules relevant to their responsibilities.
              </p>
            </div>

            <div className="lg:col-span-8 divide-y divide-border border-t border-b border-border">
              {ROLES.map((item) => (
                <div
                  key={item.role}
                  className="py-5 grid sm:grid-cols-12 gap-2 sm:gap-6 items-baseline"
                >
                  <div className="sm:col-span-4">
                    <h3 className="text-base font-semibold text-text-primary">{item.role}</h3>
                    <p className="text-xs font-medium text-apple-green-700 mt-0.5">{item.scope}</p>
                  </div>
                  <p className="sm:col-span-8 text-sm text-text-secondary leading-relaxed">
                    {item.summary}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Three Scheduling Engines (Specification Strip) */}
        <section className="border-t border-border-light bg-surface-secondary">
          <div className="max-w-6xl mx-auto px-6 py-20">
            <div className="max-w-2xl mb-10">
              <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-[-0.02em] text-text-primary">
                Three engines, one evaluation contract
              </h2>
              <p className="mt-2 text-sm sm:text-base text-text-secondary leading-relaxed">
                Compare runtime, feasibility, and soft-score quality on the exact same dataset before publishing.
              </p>
            </div>

            <div className="rounded-xl border border-border bg-surface divide-y md:divide-y-0 md:divide-x divide-border grid md:grid-cols-3 shadow-[0_2px_8px_rgba(29,29,31,0.03)]">
              {ENGINES.map((engine) => (
                <div key={engine.name} className="p-6 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-base font-semibold text-text-primary">{engine.label}</h3>
                    <code className="text-xs px-2 py-0.5 rounded bg-surface-secondary text-text-secondary font-mono">
                      {engine.name}
                    </code>
                  </div>
                  <p className="text-xs font-medium text-apple-green-700">{engine.focus}</p>
                  <p className="text-sm text-text-secondary leading-relaxed">{engine.detail}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-border bg-surface">
        <div className="max-w-6xl mx-auto px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-text-tertiary">
          <span className="flex items-center gap-2.5">
            <BrandMark size="sm" />
            <span>Schedule Maker · Academic Timetable System</span>
          </span>
          <div className="flex items-center gap-6 font-medium">
            <Link to="/login" className="hover:text-text-primary transition-colors">
              Portal Sign In
            </Link>
            <Link to="/student" className="hover:text-text-primary transition-colors">
              Published Schedules
            </Link>
            <Link
              to="/guide"
              className="inline-flex items-center gap-1 hover:text-text-primary transition-colors"
            >
              <BookOpen className="w-3.5 h-3.5" />
              User Guide
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
