// components/calendar/FilterBar.tsx
import { useState } from 'react';
import { Search, List, Calendar } from 'lucide-react';
import { Select } from '../ui';

interface FilterBarProps {
  terms: { code: string; name: string }[];
  sections: { id: number; name: string }[];
  professors: { id: number; name: string }[];
  rooms: { id: number; name: string }[];
  departments: { id: string; name: string }[];
  selectedTerm: string;
  selectedSection: number | 'all';
  selectedProfessor: number | 'all';
  selectedRoom: number | 'all';
  selectedDepartment: string;
  searchQuery: string;
  viewMode: 'grid' | 'list';
  showViewToggle: boolean;
  onTermChange: (v: string) => void;
  onSectionChange: (v: number | 'all') => void;
  onProfessorChange: (v: number | 'all') => void;
  onRoomChange: (v: number | 'all') => void;
  onDepartmentChange: (v: string | 'all') => void;
  onSearchChange: (v: string) => void;
  onReset: () => void;
  onToggleView: () => void;
}

export function FilterBar({
  terms, sections, professors, rooms, departments,
  selectedTerm, selectedSection, selectedProfessor, selectedRoom, selectedDepartment,
  searchQuery, viewMode, showViewToggle,
  onTermChange, onSectionChange, onProfessorChange, onRoomChange, onDepartmentChange,
  onSearchChange, onReset, onToggleView,
}: FilterBarProps) {
  const [showMore, setShowMore] = useState(false);
  const hasFilters =
    selectedSection !== 'all' ||
    selectedProfessor !== 'all' ||
    selectedRoom !== 'all' ||
    (selectedDepartment !== '' && selectedDepartment !== 'all') ||
    searchQuery.trim() !== '';

  return (
    <div className='mb-3 rounded-card border border-border bg-surface p-3 sm:mb-6 sm:p-6'>
      {/* Row 1: filters in CSS Grid; advanced filters collapse on mobile */}
      <div className='grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-5'>
        <div className='flex flex-col gap-2'>
          <label className='text-xs font-medium text-text-tertiary uppercase tracking-wide'>
            Academic Term
          </label>
          <Select
            aria-label='Academic Term'
            value={selectedTerm}
            onValueChange={onTermChange}
            className='h-9 sm:h-10 rounded-lg border-border text-xs'
          >
            {terms.map((t) => (
              <option key={t.code} value={t.code}>{t.name}</option>
            ))}
          </Select>
        </div>
        <div className='flex flex-col gap-2'>
          <label className='text-xs font-medium text-text-tertiary uppercase tracking-wide'>
            Section
          </label>
          <Select
            aria-label='Section'
            value={String(selectedSection)}
            onValueChange={(val) => onSectionChange(val === 'all' ? 'all' : Number(val))}
            className='h-9 sm:h-10 rounded-lg border-border text-xs'
          >
            <option value='all'>All Sections</option>
            {sections.map((s) => (
              <option key={s.id} value={String(s.id)}>{s.name}</option>
            ))}
          </Select>
        </div>
        <button
          type='button'
          onClick={() => setShowMore((value) => !value)}
          aria-expanded={showMore}
          className='flex h-9 sm:h-10 w-full items-center justify-center whitespace-nowrap rounded-lg border border-border bg-surface px-3 text-xs text-text-secondary transition hover:bg-surface-secondary md:hidden'
        >
          {showMore ? 'Hide filters' : 'More filters'}
        </button>
        <div
          className={`flex flex-col gap-2 ${
            showMore ? '' : 'hidden md:flex'
          }`}
        >
          <label className='text-xs font-medium text-text-tertiary uppercase tracking-wide'>
            Professor
          </label>
          <Select
            aria-label='Professor'
            value={String(selectedProfessor)}
            onValueChange={(val) => onProfessorChange(val === 'all' ? 'all' : Number(val))}
            className='h-9 sm:h-10 rounded-lg border-border text-xs'
          >
            <option value='all'>All Professors</option>
            {professors.map((p) => (
              <option key={p.id} value={String(p.id)}>{p.name}</option>
            ))}
          </Select>
        </div>
        <div
          className={`flex flex-col gap-2 ${
            showMore ? '' : 'hidden md:flex'
          }`}
        >
          <label className='text-xs font-medium text-text-tertiary uppercase tracking-wide'>
            Room
          </label>
          <Select
            aria-label='Room'
            value={String(selectedRoom)}
            onValueChange={(val) => onRoomChange(val === 'all' ? 'all' : Number(val))}
            className='h-9 sm:h-10 rounded-lg border-border text-xs'
          >
            <option value='all'>All Rooms</option>
            {rooms.map((r) => (
              <option key={r.id} value={String(r.id)}>{r.name}</option>
            ))}
          </Select>
        </div>
        <div
          className={`flex flex-col gap-2 ${
            showMore ? '' : 'hidden md:flex'
          }`}
        >
          <label className='text-xs font-medium text-text-tertiary uppercase tracking-wide'>
            Department
          </label>
          <Select
            aria-label='Department'
            value={selectedDepartment || 'all'}
            onValueChange={onDepartmentChange}
            className='h-9 sm:h-10 rounded-lg border-border text-xs'
          >
            <option value='all'>All Departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </Select>
        </div>
        <div className='flex flex-col gap-2 col-span-1 sm:col-span-2 lg:col-span-3 xl:col-span-5 z-50'>
          <label className='text-xs font-medium text-text-tertiary uppercase tracking-wide'>
            Search
          </label>
          <div className='relative flex-grow'>
            <Search size={14} className='absolute left-3 top-1/2 -translate-y-1/2 text-text-tertiary' />
            <input
              type='text'
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder='Search subject, section, professor…'
              className='h-9 sm:h-10 w-full pl-9 pr-4 rounded-lg border border-border bg-surface text-xs text-text-primary outline-none transition focus:border-apple-green-400 focus:ring-2 focus:ring-apple-green-100 z-50'
            />
          </div>
        </div>
      </div>

      {/* Row 2: action buttons */}
      <div className='mt-2 grid w-full grid-cols-2 gap-2 sm:mt-4 sm:flex sm:w-auto sm:flex-wrap sm:items-end sm:gap-3'>
        <button
          type='button'
          onClick={onReset}
          disabled={!hasFilters}
          className='h-9 sm:h-10 w-full shrink-0 whitespace-nowrap rounded-lg border border-border bg-surface px-3 py-2 text-xs text-text-secondary transition hover:bg-surface-secondary disabled:opacity-40 disabled:cursor-not-allowed sm:w-auto sm:text-sm'
        >
          Reset Filters
        </button>
        {showViewToggle && (
          <button
            type='button'
            onClick={onToggleView}
            className='flex h-9 sm:h-10 w-full shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-border bg-surface px-3 py-2 text-xs text-text-secondary transition hover:bg-surface-secondary sm:w-auto sm:text-sm'
          >
            {viewMode === 'grid' ? <List size={14} className='mr-1' /> : <Calendar size={14} className='mr-1' />}
            {viewMode === 'grid' ? 'List View' : 'Grid View'}
          </button>
        )}
      </div>
    </div>
  );
}
