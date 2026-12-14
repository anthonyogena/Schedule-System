# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Primary:** Registrars and department heads managing master data (departments, rooms, subjects, sections, professors, assignments) and generating conflict-free weekly timetables.
- **Secondary:** Professors managing their availability and viewing their timetables, plus public/student viewers browsing published schedules.

## Product Purpose

Schedule Maker turns academic workloads into conflict-free weekly timetables. It enforces hard scheduling rules (no professor, section, or room double-booking; capacity, availability, busy blocks, department room ownership, daily hours, and consecutive-hour limits) while optimizing soft-score quality (weekly load spread, consecutive teaching hours, preferred-window placement).

## Positioning

Three interchangeable scheduling engines (`greedy`, `min_conflicts`, `backtracking`) share one input/output contract, recording runtime, feasibility, and soft-score quality on every run so schedules can be compared and evaluated on the same data.

## Operating Context

- Academic terms (First/Second Semester) with `async`, `sync`, and `lab` weekly meetings.
- Role-based workflows: registrars and department heads manage data, submit loads, and run/publish schedules; professors set availability and view personal schedules; published schedules are publicly viewable.
- Spreadsheet import/export (XLSX/PDF) and registrar analytics (coverage, workload, room utilization, quality, conflict summaries).

## Capabilities and Constraints

- React + Vite SPA (`client/`) backed by a Django REST API (`backend/`).
- No special brand or strict accessibility constraints beyond a clean, readable academic UI.
- Student, enrollment, and program features are not implemented.

## Product Principles

- **Conflict-free by default:** Hard rules are non-negotiable; soft-score quality guides trade-offs.
- **Transparent evaluation:** Every schedule run exposes runtime, feasibility, and quality metrics.
- **Role-scoped clarity:** Registrars, department heads, professors, and public viewers each see only the controls and schedules relevant to their job.
