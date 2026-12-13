import { Outlet } from 'react-router-dom';
import {
  Calendar,
  CalendarDays,
  Database,
  History,
  LayoutDashboard,
  Users,
} from 'lucide-react';
import { AppShell, type AppNavItem } from '../components/layout/AppShell';

const navItems: AppNavItem[] = [
  {
    icon: LayoutDashboard,
    label: 'Dashboard',
    to: '/registrar',
    end: true,
  },
  {
    icon: Database,
    label: 'Master Data',
    to: '/registrar/master-data',
  },
  {
    icon: Users,
    label: 'Teachers',
    to: '/registrar/teachers',
  },
  {
    icon: Calendar,
    label: 'Schedule Management',
    to: '/registrar/schedule-management',
  },
  {
    icon: History,
    label: 'Import Archive',
    to: '/registrar/import-archive',
  },
  {
    icon: CalendarDays,
    label: 'Schedules',
    to: '/registrar/schedules',
  },
];

export default function RegistrarLayout() {
  return (
    <AppShell
      roleLabel='Registrar'
      logoIcon={LayoutDashboard}
      navItems={navItems}
      userInitials='RC'
      userName='Registrar Office'
    >
      <Outlet />
    </AppShell>
  );
}
