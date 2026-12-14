import { createBrowserRouter, Navigate, useLocation } from 'react-router-dom';
import HomePage from './pages/HomePage';
import Login from './pages/login/Login';
import ResetPasswordPage from './pages/login/ResetPasswordPage';
import UserGuidePage from './pages/UserGuidePage';
import TeacherLayout from './layouts/TeacherLayout';
import RegistrarLayout from './layouts/RegistrarLayout';
import StudentLayout from './layouts/StudentLayout';
import DepartmentHeadLayout from './layouts/DepartmentHeadLayout';
import TeacherDashboard from './pages/teacher/TeacherDashboardPage';
import TeacherAssignmentPage from './pages/teacher/TeacherAssignmentPage';
import TeacherAssingmentDetailPage from './pages/teacher/TeacherAssingmentDetailPage';
import ProfessorPreferenceDashboard from './pages/teacher/ProfessorPreferenceDashboard';
import DepartmentHeadDashboard from './pages/department-head/DepartmentHeadDashboard';
import DepartmentHeadOverviewPage from './pages/department-head/DepartmentHeadOverviewPage';

import TeacherRoomPage from './pages/teacher/TeacherRoomPage';
import TeacherRoomDetailPage from './pages/teacher/TeacherRoomDetailPage';
import TeacherSchedulesPage from './pages/teacher/TeacherSchedulesPage';
import TeacherProfilePage from './pages/teacher/TeacherProfilePage';
import StudentScheduleLookupPage from './pages/student/StudentScheduleLookupPage';
import RegistrarDashboardPage from './pages/registrar/RegistrarDashboardPage';
import RegistrarScheduleManagementPage from './pages/registrar/RegistrarScheduleManagementPage';
import RegistrarTeacherList from './pages/registrar/RegistrarCreateSchedule';
import RegistrarTeacherAssignment from './pages/registrar/RegistrarTeacherAssignment';
import RegistrarTimetablePage from './pages/registrar/RegistrarTimetablePage';
import RegistrarMasterDataPage from './pages/registrar/RegistrarMasterDataPage';
import ImportArchivePage from './pages/registrar/ImportArchivePage';
import EngineTestPage from './pages/registrar/EngineTestPage';
import AccountSettingsPage from './pages/settings/AccountSettingsPage';
import { RequireAuth } from './components/shared/RequireAuth';
import NotFound from './pages/NotFound';

function LegacyRegistrarDashboardRedirect() {
  const { search } = useLocation();
  const tab = new URLSearchParams(search).get('tab');
  return (
    <Navigate
      to={tab ? `/registrar/master-data?tab=${encodeURIComponent(tab)}` : '/registrar'}
      replace
    />
  );
}

const Router = createBrowserRouter([
  {
    path: '/',
    element: <HomePage />,
  },
  {
    path: '/login',
    element: <Login />,
  },
  {
    path: '/reset-password',
    element: <ResetPasswordPage />,
  },
  {
    path: '/guide',
    element: <UserGuidePage />,
  },
  {
    path: '/settings',
    element: (
      <RequireAuth>
        <AccountSettingsPage />
      </RequireAuth>
    ),
  },
  {
    path: '/teacher/:name',
    element: (
      <RequireAuth requiredRole='professor'>
        <TeacherLayout />
      </RequireAuth>
    ),
    children: [
      {
        index: true,
        element: <TeacherDashboard />,
      },
      {
        path: 'preferences',
        element: (
          <RequireAuth requiredRole='professor'>
            <ProfessorPreferenceDashboard />
          </RequireAuth>
        ),
      },
      {
        path: 'assignments',
        element: (
          <RequireAuth requiredRole='professor'>
            <TeacherAssignmentPage />
          </RequireAuth>
        ),
      },
      {
        path: 'assignments/:assignment-id',
        element: (
          <RequireAuth requiredRole='professor'>
            <TeacherAssingmentDetailPage />
          </RequireAuth>
        ),
      },
      {
        path: 'schedules',
        element: (
          <RequireAuth requiredRole='professor'>
            <TeacherSchedulesPage />
          </RequireAuth>
        ),
      },
      {
        path: 'rooms',
        element: (
          <RequireAuth requiredRole='professor'>
            <TeacherRoomPage />
          </RequireAuth>
        ),
      },
      {
        path: 'rooms/:roomId',
        element: (
          <RequireAuth requiredRole='professor'>
            <TeacherRoomDetailPage />
          </RequireAuth>
        ),
      },
      {
        path: 'profile',
        element: (
          <RequireAuth requiredRole='professor'>
            <TeacherProfilePage />
          </RequireAuth>
        ),
      },
    ],
  },
  {
    path: '/registrar',
    element: (
      <RequireAuth requiredRole='registrar'>
        <RegistrarLayout />
      </RequireAuth>
    ),
    children: [
      {
        index: true,
        element: <RegistrarDashboardPage />,
      },
      {
        path: 'dashboard',
        element: <LegacyRegistrarDashboardRedirect />,
      },
      {
        path: 'schedule-management',
        element: (
          <RequireAuth requiredRole='registrar'>
            <RegistrarScheduleManagementPage />
          </RequireAuth>
        ),
      },
      {
        path: 'history',
        element: (
          <RequireAuth requiredRole='registrar'>
            <ImportArchivePage />
          </RequireAuth>
        ),
      },
      {
        path: 'import-archive',
        element: (
          <RequireAuth requiredRole='registrar'>
            <ImportArchivePage />
          </RequireAuth>
        ),
      },
      {
        path: 'teachers',
        element: (
          <RequireAuth requiredRole='registrar'>
            <RegistrarTeacherList />
          </RequireAuth>
        ),
      },
      {
        path: 'teachers/:teacherId',
        element: (
          <RequireAuth requiredRole='registrar'>
            <RegistrarTeacherAssignment />
          </RequireAuth>
        ),
      },
      {
        path: 'engine-test',
        element: (
          <RequireAuth requiredRole='registrar'>
            <EngineTestPage />
          </RequireAuth>
        ),
      },
      {
        path: 'schedules',
        element: (
          <RequireAuth requiredRole='registrar'>
            <RegistrarTimetablePage />
          </RequireAuth>
        ),
      },
      {
        path: 'timetable',
        element: <Navigate to='/registrar/schedules' replace />,
      },
      {
        path: 'master-data',
        element: (
          <RequireAuth requiredRole='registrar'>
            <RegistrarMasterDataPage />
          </RequireAuth>
        ),
      },
    ],
  },
  {
    path: '/department-head',
    element: (
      <RequireAuth requiredRole='department_head'>
        <DepartmentHeadLayout />
      </RequireAuth>
    ),
    children: [
      {
        index: true,
        element: <DepartmentHeadOverviewPage />,
      },
      {
        path: 'assignments',
        element: <DepartmentHeadDashboard />,
      },
      {
        path: 'my-preferences',
        element: (
          <RequireAuth
            requiredRole='department_head'
            requireProfessorProfile
          >
            <ProfessorPreferenceDashboard />
          </RequireAuth>
        ),
      },
      {
        path: 'schedules',
        element: (
          <RequireAuth requiredRole='department_head'>
            <TeacherSchedulesPage isDepartmentHeadView />
          </RequireAuth>
        ),
      },
      {
        path: 'my-schedules',
        element: <Navigate to='/department-head/schedules' replace />,
      },
      {
        // Legacy PR #85 link; route to the submissions tab in Assignments.
        path: 'submissions',
        element: <Navigate to='/department-head/assignments?tab=submissions' replace />,
      },
    ],
  },
  {
    path: '/student',
    element: <StudentLayout />,
    children: [
      {
        index: true,
        element: <StudentScheduleLookupPage />,
      },
    ],
  },
  {
    path: '*',
    element: <NotFound />,
  },
]);

export default Router;
