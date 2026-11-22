import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuthStore } from '../stores/auth.store';

export function RequireAuth() {
  const user = useAuthStore((state) => state.user);
  const location = useLocation();
  return user ? (
    <Outlet />
  ) : (
    <Navigate to="/login" replace state={{ from: location.pathname }} />
  );
}

export function RoleRoute({ allowed }: { allowed: string[] }) {
  const role = useAuthStore((state) => state.user?.role.code);
  return role && allowed.includes(role) ? <Outlet /> : <Navigate to="/" replace />;
}
