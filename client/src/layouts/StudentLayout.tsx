// layouts/StudentLayout.tsx
import { Outlet, Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { BrandMark } from '../components/shared/BrandMark';

export default function StudentLayout() {
  return (
    <div className='min-h-screen bg-surface-secondary text-text-primary flex flex-col'>
      <header className='border-b border-border bg-surface/95 backdrop-blur-md sticky top-0 z-20'>
        <div className='mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6'>
          <div className='flex items-center gap-3 min-w-0'>
            <Link
              to='/'
              className='inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-surface text-text-secondary hover:bg-surface-secondary hover:text-text-primary transition-colors'
              title='Back to Home'
            >
              <ArrowLeft size={15} />
            </Link>
            <div className='flex items-center gap-2.5 min-w-0'>
              <BrandMark />
              <div className='min-w-0'>
                <span className='block truncate text-sm font-semibold tracking-tight text-text-primary'>
                  Published Class Schedule
                </span>
                <span className='block truncate text-[11px] text-text-tertiary'>
                  Schedule Maker · Public Timetable Lookup
                </span>
              </div>
            </div>
          </div>

          <div className='flex items-center gap-3 sm:gap-4 text-xs font-medium shrink-0'>
            <Link
              to='/guide'
              className='hidden sm:inline text-text-secondary hover:text-text-primary transition-colors'
            >
              User Guide
            </Link>
            <Link
              to='/login'
              className='rounded-control bg-apple-green-600 px-3.5 py-2 text-white shadow-[0_1px_2px_rgba(21,71,49,0.22)] hover:bg-apple-green-700 active:scale-[0.985] transition-all duration-150'
            >
              Sign In
            </Link>
          </div>
        </div>
      </header>
      <main className='mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 py-4 sm:py-6 md:py-8 animate-rise-in'>
        <Outlet />
      </main>
    </div>
  );
}
