import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Cpu,
  FileSpreadsheet,
  Layers,
  ShieldCheck,
} from 'lucide-react';
import { BrandMark } from '../components/shared/BrandMark';
import { CountUp, Reveal } from '../components/shared/Reveal';

const SAMPLE_SLOTS = [
  {
    day: 'Mon',
    time: '08:00 – 09:30',
    code: 'CS 201',
    title: 'Data Structures',
    room: 'RM 304',
    type: 'sync',
    prof: 'Dr. Elena Santos',
  },
  {
    day: 'Tue',
    time: '10:00 – 12:00',
    code: 'CS 201L',
    title: 'Data Structures Lab',
    room: 'LAB 2',
    type: 'lab',
    prof: 'Dr. Elena Santos',
  },
  {
    day: 'Wed',
    time: '13:00 – 14:30',
    code: 'MATH 104',
    title: 'Discrete Mathematics',
    room: 'RM 118',
    type: 'sync',
    prof: 'Prof. Ana Reyes',
  },
  {
    day: 'Thu',
    time: '14:00 – 16:00',
    code: 'IT 305',
    title: 'Database Systems',
    room: 'LAB 1',
    type: 'lab',
    prof: 'Engr. Paolo Lim',
  },
  {
    day: 'Fri',
    time: '10:00 – 11:00',
    code: 'CS 199',
    title: 'Seminar',
    room: 'ASYNC',
    type: 'async',
    prof: 'Prof. Ana Reyes',
  },
] as const;

const ROLES = [
  {
    role: 'Registrars',
    scope: 'Master Data & Publication',
    summary:
      'Manage departments, rooms, subjects, sections, and faculty. Run conflict-free timetable generation, compare engine quality, and publish term schedules.',
    href: '/login',
  },
  {
    role: 'Department Heads',
    scope: 'Load & Room Readiness',
    summary:
      'Review and submit faculty teaching loads, verify room ownership and capacity constraints, and coordinate section assignments before publication.',
    href: '/login',
  },
  {
    role: 'Professors',
    scope: 'Availability & Timetable',
    summary:
      'Set weekly availability and preferred teaching windows, declare busy blocks, and view finalized personal timetables across sync, async, and lab sessions.',
    href: '/login',
  },
  {
    role: 'Students & Public Viewers',
    scope: 'Published Lookup',
    summary:
      'Browse published term schedules by section, subject, or room without signing in.',
    href: '/student',
  },
] as const;

const ENGINES = [
  {
    name: 'greedy',
    label: 'Greedy',
    focus: 'Single-pass baseline',
    detail: 'Constructs a feasible timetable in one pass for rapid iteration and quick feasibility checks.',
    note: 'Greedy — single-pass baseline that places meetings fastest, used for quick feasibility checks.',
  },
  {
    name: 'min_conflicts',
    label: 'Min-Conflicts',
    focus: 'Iterative local repair',
    detail: 'Resolves remaining clashes and improves soft-score quality across weekly spread and preferred windows.',
    note: 'Min-Conflicts — iterative local repair that resolves clashes and improves weekly load spread.',
  },
  {
    name: 'backtracking',
    label: 'Backtracking',
    focus: 'Exhaustive constraint search',
    detail: 'Explores valid assignments systematically when tight room or faculty constraints leave little slack.',
    note: 'Backtracking — exhaustive constraint search used when room or faculty slack is tight.',
  },
] as const;

const STATS = [
  { value: 3, label: 'Interchangeable engines', icon: Layers },
  { value: 1, label: 'Shared evaluation contract', icon: Cpu },
  { value: 0, label: 'Double-bookings, ever', icon: ShieldCheck },
  { value: 2, label: 'Export formats (XLSX & PDF)', icon: FileSpreadsheet },
] as const;

const STEPS = [
  {
    step: '01',
    title: 'Load the workload',
    detail:
      'Import or enter departments, rooms, subjects, sections, and faculty assignments with weekly meetings.',
  },
  {
    step: '02',
    title: 'Generate & compare',
    detail:
      'Run greedy, min-conflicts, or backtracking on the same input and compare runtime, feasibility, and soft score.',
  },
  {
    step: '03',
    title: 'Publish verified',
    detail:
      'Review the conflict-free timetable and publish it for students, faculty, and the public to browse.',
  },
] as const;

function HeroVectors() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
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
          fill="#1e6b47"
          fillOpacity="0.12"
          stroke="currentColor"
          strokeWidth="1"
        />
        <circle cx="110" cy="296" r="5" fill="#1e6b47" fillOpacity="0.35" />
      </svg>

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
          fill="#1e6b47"
          fillOpacity="0.1"
        />
      </svg>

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

const TYPE_STYLES: Record<string, string> = {
  sync: 'bg-success-soft text-success border-success-border',
  lab: 'bg-info-soft text-info border-info-border',
  async: 'bg-warning-soft text-warning border-warning-border',
};

export default function HomePage() {
  const [selectedEngine, setSelectedEngine] =
    useState<string>('greedy');
  const selectedEngineData =
    ENGINES.find((engine) => engine.name === selectedEngine) ?? ENGINES[0];

  return (
    <div className="min-h-screen bg-surface text-text-primary flex flex-col antialiased">
      {/* Top Navigation */}
      <header className="border-b border-border bg-surface/95 backdrop-blur-md sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3 sm:gap-6">
          <Link
            to="/"
            className="flex items-center gap-2 sm:gap-2.5 font-semibold tracking-tight text-text-primary group min-w-0"
          >
            <BrandMark className="transition-transform duration-200 group-hover:scale-105" />
            <span className="text-[15px] tracking-[-0.015em] truncate">
              Schedule Maker
            </span>
            <span className="hidden sm:inline text-xs text-text-tertiary font-normal truncate">
              · Academic Timetable System
            </span>
          </Link>

          <nav className="flex items-center gap-3 sm:gap-6 text-xs sm:text-sm font-medium text-text-secondary shrink-0">
            <Link to="/student" className="hover:text-text-primary transition-colors">
              Schedules
            </Link>
            <Link to="/guide" className="hidden sm:inline hover:text-text-primary transition-colors">
              User Guide
            </Link>
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 rounded-control bg-apple-green-600 px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-medium text-white shadow-[0_1px_2px_rgba(20,82,51,0.22)] hover:bg-apple-green-700 active:scale-[0.985] transition-all duration-150"
            >
              Sign In
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden border-b border-border-light bg-surface-tertiary">
          <HeroVectors />

          <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-20 lg:py-24 grid lg:grid-cols-12 gap-10 lg:gap-14 items-center">
            <div className="lg:col-span-6 space-y-5 sm:space-y-6 animate-rise-in">
              <p className="inline-flex items-center gap-2 text-overline text-apple-green-700">
                <span className="h-1.5 w-1.5 rounded-full bg-apple-green-600" />
                Academic timetable system
              </p>
              <h1 className="font-display text-[1.875rem] sm:text-[3.25rem] font-semibold tracking-[-0.025em] leading-[1.12] sm:leading-[1.08] text-text-primary text-balance">
                Conflict-free academic timetables,{' '}
                <span className="text-apple-green-600">built for every term.</span>
              </h1>
              <p className="text-sm sm:text-[17px] text-text-secondary leading-[1.65] max-w-xl">
                Schedule Maker turns departmental workloads into verified weekly
                schedules—enforcing room capacity, faculty availability, and
                consecutive-hour limits while optimizing teaching quality.
              </p>

              <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3 pt-1">
                <Link
                  to="/login"
                  className="inline-flex items-center justify-center gap-2 rounded-control bg-apple-green-600 px-5 py-3 text-sm font-medium text-white shadow-[0_1px_2px_rgba(20,82,51,0.22)] hover:bg-apple-green-700 active:scale-[0.985] transition-all duration-150"
                >
                  Sign in to portal
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <Link
                  to="/student"
                  className="inline-flex items-center justify-center gap-2 rounded-control border border-border bg-surface px-5 py-3 text-sm font-medium text-text-primary shadow-[0_1px_2px_rgba(29,29,31,0.04)] hover:bg-surface-secondary hover:border-border-control active:scale-[0.985] transition-all duration-150"
                >
                  Browse published schedules
                </Link>
              </div>

              <div className="pt-2 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-medium text-text-tertiary">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-apple-green-600" />
                  Zero double-booking guarantee
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-apple-green-600" />
                  3 interchangeable engines
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <FileSpreadsheet className="w-4 h-4 text-apple-green-600" />
                  XLSX &amp; PDF export
                </span>
              </div>
            </div>

            {/* Sample published schedule preview */}
            <div
              className="lg:col-span-6 animate-rise-in"
              style={{ animationDelay: '90ms' }}
            >
              <div className="rounded-xl border border-border bg-surface shadow-[0_14px_36px_rgba(29,29,31,0.07)] overflow-hidden">
                <div className="px-4 py-3 border-b border-border-light bg-surface-tertiary flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-text-primary">
                      Sample published schedule
                    </p>
                    <p className="text-[11px] text-text-tertiary">
                      First Semester 2026 · Sample weekly timetable
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-pill bg-success-soft text-success border border-success-border px-2 py-0.5 text-[11px] font-medium shrink-0">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    0 hard conflicts
                  </span>
                </div>

                <div className="divide-y divide-border-light">
                  {SAMPLE_SLOTS.map((slot) => (
                    <div
                      key={`${slot.day}-${slot.code}`}
                      className="px-4 py-3 flex items-center justify-between gap-4 text-sm hover:bg-surface-tertiary transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-11 shrink-0 text-xs font-semibold uppercase tracking-wide text-text-tertiary">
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
                          className={`px-2 py-0.5 rounded text-[11px] font-medium border ${TYPE_STYLES[slot.type]}`}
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

                <div className="px-4 py-3 border-t border-border-light bg-surface-tertiary flex items-center justify-between gap-3 text-xs">
                  <span className="text-text-tertiary">42 sections placed this term</span>
                  <Link
                    to="/student"
                    className="inline-flex items-center gap-1 font-medium text-apple-green-700 hover:text-apple-green-800"
                  >
                    Browse all schedules
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Stats bar */}
        <section className="border-b border-border-light bg-surface">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {STATS.map((stat, index) => (
                <Reveal key={stat.label} delay={index * 70}>
                  <div className="flex items-center gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-apple-green-100 bg-apple-green-50 text-apple-green-700">
                      <stat.icon size={18} strokeWidth={1.9} aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-numeric text-text-primary tabular-nums max-sm:text-h3">
                        <CountUp value={stat.value} />
                      </p>
                      <p className="text-caption text-text-tertiary">{stat.label}</p>
                    </div>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* Role-scoped workflows */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20">
          <div className="grid lg:grid-cols-12 gap-12">
            <Reveal className="lg:col-span-4 space-y-3">
              <h2 className="font-display text-xl sm:text-3xl font-semibold tracking-[-0.02em] text-text-primary">
                Built around academic roles
              </h2>
              <p className="text-sm sm:text-base text-text-secondary leading-relaxed">
                Every user sees only the controls, constraints, and schedules
                relevant to their responsibilities.
              </p>
            </Reveal>

            <div className="lg:col-span-8 divide-y divide-border border-t border-b border-border">
              {ROLES.map((item, index) => (
                <Reveal key={item.role} delay={index * 60}>
                  <Link
                    to={item.href}
                    className="group py-5 grid sm:grid-cols-12 gap-2 sm:gap-6 items-baseline hover:bg-surface-tertiary transition-colors -mx-3 px-3 rounded-lg"
                  >
                    <div className="sm:col-span-4">
                      <h3 className="text-base font-semibold text-text-primary flex items-center gap-1.5">
                        {item.role}
                        <ChevronRight className="w-4 h-4 text-text-tertiary opacity-0 group-hover:opacity-100 group-hover:text-apple-green-600 group-hover:translate-x-0.5 transition-all" />
                      </h3>
                      <p className="text-xs font-medium text-apple-green-700 mt-0.5">
                        {item.scope}
                      </p>
                    </div>
                    <p className="sm:col-span-8 text-sm text-text-secondary leading-relaxed">
                      {item.summary}
                    </p>
                  </Link>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* Three scheduling engines */}
        <section className="border-t border-border-light bg-surface-secondary">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20">
            <Reveal className="max-w-2xl mb-10">
              <h2 className="font-display text-xl sm:text-3xl font-semibold tracking-[-0.02em] text-text-primary">
                Three engines, one evaluation contract
              </h2>
              <p className="mt-2 text-sm sm:text-base text-text-secondary leading-relaxed">
                Compare runtime, feasibility, and soft-score quality on the exact
                same dataset before publishing.
              </p>
            </Reveal>

            <div
              className="grid md:grid-cols-3 gap-3"
              role="group"
              aria-label="Select a scheduling engine"
            >
              {ENGINES.map((engine, index) => {
                const active = engine.name === selectedEngine;
                return (
                  <Reveal key={engine.name} delay={index * 70}>
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedEngine(engine.name)}
                      className={`text-left rounded-xl border p-6 space-y-2.5 transition-all duration-150 hover:-translate-y-0.5 ${
                        active
                          ? 'border-apple-green-600 bg-surface shadow-[0_2px_8px_rgba(20,82,51,0.12)] ring-1 ring-apple-green-600'
                          : 'border-border bg-surface hover:border-apple-green-300 hover:shadow-[0_4px_16px_rgba(29,29,31,0.06)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-base font-semibold text-text-primary">
                          {engine.label}
                        </h3>
                        {active ? (
                          <CheckCircle2 className="w-4 h-4 text-apple-green-600 shrink-0" />
                        ) : (
                          <code className="text-xs px-2 py-0.5 rounded bg-surface-secondary text-text-secondary font-mono">
                            {engine.name}
                          </code>
                        )}
                      </div>
                      <p className="text-xs font-medium text-apple-green-700">
                        {engine.focus}
                      </p>
                      <p className="text-sm text-text-secondary leading-relaxed">
                        {engine.detail}
                      </p>
                    </button>
                  </Reveal>
                );
              })}
            </div>

            <p
              className="mt-4 text-sm text-text-secondary"
              role="status"
              aria-live="polite"
            >
              {selectedEngineData.note}
            </p>
          </div>
        </section>

        {/* How it works */}
        <section className="border-t border-border-light bg-surface">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20">
            <Reveal className="max-w-2xl mb-10">
              <h2 className="font-display text-xl sm:text-3xl font-semibold tracking-[-0.02em] text-text-primary">
                How it works
              </h2>
            </Reveal>

            <div className="grid md:grid-cols-3 gap-6">
              {STEPS.map((step, index) => (
                <Reveal key={step.step} delay={index * 70} className="space-y-2.5">
                  <span className="text-overline text-apple-green-600">{step.step}</span>
                  <h3 className="text-base font-semibold text-text-primary">
                    {step.title}
                  </h3>
                  <p className="text-sm text-text-secondary leading-relaxed">
                    {step.detail}
                  </p>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* CTA */}
        <section className="bg-apple-green-800">
          <Reveal className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-16 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
            <div className="max-w-xl space-y-2">
              <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-[-0.02em] text-white">
                Ready to build a conflict-free timetable?
              </h2>
              <p className="text-sm sm:text-base text-white/80 leading-relaxed">
                Sign in to the portal to manage workloads, run the engines, and
                publish verified schedules for your institution.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-3 shrink-0">
              <Link
                to="/login"
                className="inline-flex items-center justify-center gap-2 rounded-control bg-white px-5 py-3 text-sm font-medium text-apple-green-800 hover:bg-apple-green-50 active:scale-[0.985] transition-all duration-150"
              >
                Sign in to portal
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to="/student"
                className="inline-flex items-center justify-center gap-2 rounded-control border border-white/30 px-5 py-3 text-sm font-medium text-white hover:bg-white/10 active:scale-[0.985] transition-all duration-150"
              >
                Browse published schedules
              </Link>
            </div>
          </Reveal>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-border bg-surface">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-12">
          <div className="grid gap-8 sm:grid-cols-[1.4fr_1fr_1fr]">
            <div className="space-y-3">
              <span className="flex items-center gap-2.5">
                <BrandMark />
                <span className="font-semibold text-text-primary">Schedule Maker</span>
              </span>
              <p className="text-sm text-text-tertiary leading-relaxed max-w-xs">
                Academic Timetable System — conflict-free timetables built for
                every term.
              </p>
            </div>

            <div className="space-y-3">
              <p className="text-overline text-text-tertiary">Product</p>
              <nav className="flex flex-col gap-2 text-sm font-medium">
                <Link to="/student" className="text-text-secondary hover:text-text-primary transition-colors">
                  Published Schedules
                </Link>
                <Link to="/login" className="text-text-secondary hover:text-text-primary transition-colors">
                  Portal Sign In
                </Link>
                <Link to="/guide" className="text-text-secondary hover:text-text-primary transition-colors">
                  User Guide
                </Link>
              </nav>
            </div>

            <div className="space-y-3">
              <p className="text-overline text-text-tertiary">System</p>
              <nav className="flex flex-col gap-2 text-sm font-medium">
                <Link to="/guide" className="text-text-secondary hover:text-text-primary transition-colors">
                  Scheduling Engines
                </Link>
                <Link to="/guide" className="text-text-secondary hover:text-text-primary transition-colors">
                  Export Formats
                </Link>
                <Link to="/guide" className="text-text-secondary hover:text-text-primary transition-colors">
                  Documentation
                </Link>
              </nav>
            </div>
          </div>

          <div className="mt-8 pt-6 border-t border-border-light flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-text-tertiary">
            <span>© {new Date().getFullYear()} Schedule Maker · Academic Timetable System</span>
            <span className="inline-flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5" />
              Built for every term
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
