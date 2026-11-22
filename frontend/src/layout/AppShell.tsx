import {
  Activity,
  Building2,
  ChartColumn,
  ContactRound,
  Headset,
  LayoutDashboard,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Sparkles,
  Sun,
  ListTodo,
  Users,
} from 'lucide-react';
import { FormEvent, PropsWithChildren, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AssistantPanel } from '../features/assistant/AssistantPanel';
import { api } from '../services/api';
import { useAssistantStore } from '../stores/assistant.store';
import { useAuthStore } from '../stores/auth.store';

interface MenuItem {
  label: string;
  to: string;
  icon: typeof LayoutDashboard;
  roles: string[];
  group: 'Workspace' | 'Administration';
}

const menu: MenuItem[] = [
  {
    label: 'Dashboard',
    to: '/',
    icon: LayoutDashboard,
    roles: ['ADMIN', 'MANAGER', 'EMPLOYEE'],
    group: 'Workspace',
  },
  {
    label: 'Customers',
    to: '/customers',
    icon: ContactRound,
    roles: ['ADMIN', 'MANAGER', 'EMPLOYEE'],
    group: 'Workspace',
  },
  {
    label: 'Leads',
    to: '/leads',
    icon: Activity,
    roles: ['ADMIN', 'MANAGER', 'EMPLOYEE'],
    group: 'Workspace',
  },
  {
    label: 'Calls',
    to: '/calls',
    icon: Headset,
    roles: ['ADMIN', 'MANAGER', 'EMPLOYEE'],
    group: 'Workspace',
  },
  {
    label: 'Tasks',
    to: '/tasks',
    icon: ListTodo,
    roles: ['ADMIN', 'MANAGER', 'EMPLOYEE'],
    group: 'Workspace',
  },
  {
    label: 'Lead reports',
    to: '/reports/leads',
    icon: ChartColumn,
    roles: ['ADMIN', 'MANAGER'],
    group: 'Administration',
  },
  {
    label: 'Users',
    to: '/users',
    icon: Users,
    roles: ['ADMIN', 'MANAGER'],
    group: 'Administration',
  },
  {
    label: 'Teams',
    to: '/teams',
    icon: Building2,
    roles: ['ADMIN', 'MANAGER'],
    group: 'Administration',
  },
];

function NavigationLink({
  children,
  collapsed,
  label,
  to,
}: PropsWithChildren<{ to: string; label: string; collapsed: boolean }>) {
  return (
    <NavLink
      aria-label={collapsed ? label : undefined}
      className={({ isActive }) => `nav-link${isActive ? ' nav-link-active' : ''}`}
      end={to === '/'}
      title={collapsed ? label : undefined}
      to={to}
    >
      {children}
    </NavLink>
  );
}

export function AppShell() {
  const user = useAuthStore((state) => state.user);
  const clearSession = useAuthStore((state) => state.clearSession);
  const assistantOpen = useAssistantStore((state) => state.open);
  const setAssistantOpen = useAssistantStore((state) => state.setOpen);
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [signOutError, setSignOutError] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [darkMode, setDarkMode] = useState(
    () => window.localStorage.getItem('connectcrm-theme') === 'dark',
  );
  const initials = user
    ? `${user.firstName[0] ?? ''}${user.lastName[0] ?? ''}`.toUpperCase()
    : '';
  const visibleMenu = menu.filter((item) => item.roles.includes(user?.role.code ?? ''));

  useEffect(() => {
    document.documentElement.classList.toggle('theme-dark', darkMode);
    window.localStorage.setItem('connectcrm-theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  useEffect(() => {
    setGlobalSearch('');
  }, [location.pathname]);

  async function signOut() {
    try {
      await api.post('/auth/logout');
      setSignOutError(false);
      clearSession();
      queryClient.clear();
      navigate('/login', { replace: true });
    } catch {
      setSignOutError(true);
    }
  }

  function submitGlobalSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const search = globalSearch.trim();
    if (search) navigate(`/customers?search=${encodeURIComponent(search)}`);
  }

  return (
    <div className={`app-frame${darkMode ? ' app-frame-dark' : ''}`}>
      <aside className={`sidebar${collapsed ? ' sidebar-collapsed' : ''}`}>
        <div className="sidebar-brand">
          <span className="brand-mark brand-mark-small">
            <Headset size={19} aria-hidden="true" />
          </span>
          {!collapsed && <span>ConnectCRM</span>}
        </div>
        <button
          aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'}
          className="sidebar-toggle"
          onClick={() => setCollapsed((value) => !value)}
          title={collapsed ? 'Expand navigation' : 'Collapse navigation'}
        >
          {collapsed ? (
            <PanelLeftOpen size={17} aria-hidden="true" />
          ) : (
            <PanelLeftClose size={17} aria-hidden="true" />
          )}
          {!collapsed && <span>Collapse</span>}
        </button>
        {(['Workspace', 'Administration'] as const).map((group) => {
          const groupItems = visibleMenu.filter((item) => item.group === group);
          if (!groupItems.length) return null;
          return (
            <div className="sidebar-group" key={group}>
              {!collapsed && <div className="sidebar-section-label">{group}</div>}
              <nav aria-label={group} className="sidebar-nav">
                {groupItems.map(({ label, to, icon: Icon }) => (
                  <NavigationLink collapsed={collapsed} key={to} label={label} to={to}>
                    <Icon size={18} aria-hidden="true" />
                    <span>{label}</span>
                  </NavigationLink>
                ))}
              </nav>
            </div>
          );
        })}
        <div className="sidebar-bottom">
          <span className="sidebar-status-dot" />
          {!collapsed && <span>Secure workspace</span>}
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <div className="topbar-context">
            <Activity size={17} aria-hidden="true" />
            <span>Contact center</span>
          </div>
          <form className="global-search" onSubmit={submitGlobalSearch} role="search">
            <Search size={16} aria-hidden="true" />
            <label className="sr-only" htmlFor="global-search-input">
              Search customers
            </label>
            <input
              id="global-search-input"
              onChange={(event) => setGlobalSearch(event.target.value)}
              placeholder="Search customers"
              value={globalSearch}
            />
            <kbd>Enter</kbd>
          </form>
          <div className="topbar-user">
            {signOutError && (
              <span className="field-error" role="alert">
                Sign-out failed. Please retry.
              </span>
            )}
            <button
              aria-expanded={assistantOpen}
              aria-haspopup="dialog"
              className="secondary-button assistant-toggle"
              onClick={() => setAssistantOpen(!assistantOpen)}
              title="Ask the CRM assistant"
            >
              <Sparkles size={16} aria-hidden="true" />
              <span>Assistant</span>
            </button>
            <button
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              className="icon-button theme-toggle"
              onClick={() => setDarkMode((value) => !value)}
              title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {darkMode ? (
                <Sun size={17} aria-hidden="true" />
              ) : (
                <Moon size={17} aria-hidden="true" />
              )}
            </button>
            <div className="avatar" aria-hidden="true">
              {initials}
            </div>
            <div className="topbar-identity">
              <strong>
                {user?.firstName} {user?.lastName}
              </strong>
              <span>{user?.role.name}</span>
            </div>
            <button
              aria-label="Sign out"
              className="icon-button"
              onClick={signOut}
              title="Sign out"
            >
              <LogOut size={17} aria-hidden="true" />
            </button>
          </div>
        </header>
        <main className="main-content">
          <Outlet />
        </main>
      </div>
      <AssistantPanel />
    </div>
  );
}
