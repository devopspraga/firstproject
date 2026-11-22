import { Route, Routes } from 'react-router-dom';
import { AuthProvider } from './auth/AuthProvider';
import { ForgotPasswordPage, ResetPasswordPage } from './auth/PasswordResetPage';
import { LoginPage } from './auth/LoginPage';
import { RequireAuth, RoleRoute } from './auth/RequireAuth';
import { CallsPage } from './features/calls/CallsPage';
import { CustomersPage } from './features/customers/CustomersPage';
import { LeadsPage } from './features/leads/LeadsPage';
import { LeadReportsPage } from './features/reports/LeadReportsPage';
import { TasksPage } from './features/tasks/TasksPage';
import { AppShell } from './layout/AppShell';
import { DashboardPage } from './pages/DashboardPage';
import { TeamsPage } from './pages/TeamsPage';
import { UsersPage } from './pages/UsersPage';

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route element={<LoginPage />} path="/login" />
        <Route element={<ForgotPasswordPage />} path="/forgot-password" />
        <Route element={<ResetPasswordPage />} path="/reset-password" />
        <Route element={<RequireAuth />}>
          <Route element={<AppShell />}>
            <Route element={<DashboardPage />} index />
            <Route element={<CustomersPage />} path="customers" />
            <Route element={<LeadsPage />} path="leads" />
            <Route element={<CallsPage />} path="calls" />
            <Route element={<TasksPage />} path="tasks" />
            <Route element={<RoleRoute allowed={['ADMIN', 'MANAGER']} />}>
              <Route element={<LeadReportsPage />} path="reports/leads" />
              <Route element={<UsersPage />} path="users" />
              <Route element={<TeamsPage />} path="teams" />
            </Route>
          </Route>
        </Route>
        <Route element={<LoginPage />} path="*" />
      </Routes>
    </AuthProvider>
  );
}
