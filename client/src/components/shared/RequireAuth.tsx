// components/shared/RequireAuth.tsx
import { Navigate } from 'react-router-dom';
import { useMe } from '../../hooks/useAuth';
import { dashboardPathFor } from '../../utils/dashboardRoute';

export function RequireAuth({
  children,
  requiredRole,
  requireProfessorProfile = false,
}: {
  children: React.ReactNode;
  requiredRole?: 'registrar' | 'department_head' | 'professor' | 'student';
  requireProfessorProfile?: boolean;
}) {
  const { data: user, isLoading } = useMe({ enabled: true });

  if (isLoading) {
    return null;
  }

  if (!user) {
    return <Navigate to='/login' replace />;
  }

  const teachingHead =
    user.role === 'department_head' && Boolean(user.professor);
  const hasRequiredRole =
    requiredRole === 'professor'
      ? user.role === 'professor' || teachingHead
      : !requiredRole || user.role === requiredRole;

  if (!hasRequiredRole) {
    return <Navigate to={dashboardPathFor(user)} replace />;
  }

  if (requireProfessorProfile && !user.professor) {
    return <Navigate to='/department-head' replace />;
  }

  return <>{children}</>;
}
