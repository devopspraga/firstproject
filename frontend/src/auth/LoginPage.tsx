import { zodResolver } from '@hookform/resolvers/zod';
import { Headset } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { useAuthStore } from '../stores/auth.store';
import { api } from '../services/api';
import { SessionResponse } from '../types/auth';

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address.'),
  password: z.string().min(1, 'Enter your password.'),
});
type LoginValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const user = useAuthStore((state) => state.user);
  const setSession = useAuthStore((state) => state.setSession);
  const navigate = useNavigate();
  const location = useLocation();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({ resolver: zodResolver(loginSchema) });

  if (user) return <Navigate to="/" replace />;

  const onSubmit = handleSubmit(async (values) => {
    try {
      const { data } = await api.post<SessionResponse>('/auth/login', values);
      setSession(data.accessToken, data.user);
      const destination = (location.state as { from?: string } | null)?.from ?? '/';
      navigate(destination, { replace: true });
    } catch {
      setError('root', {
        message: 'Sign-in failed. Check your credentials or try again later.',
      });
    }
  });

  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="brand-mark">
          <Headset size={25} aria-hidden="true" />
        </div>
        <p className="eyebrow">Contact center workspace</p>
        <h1>Welcome back</h1>
        <p className="muted">Sign in to continue to ConnectCRM.</p>
        <form className="form-stack" onSubmit={onSubmit} noValidate>
          <label>
            Work email
            <input autoComplete="username" type="email" {...register('email')} />
            {errors.email && (
              <span className="field-error">{errors.email.message}</span>
            )}
          </label>
          <label>
            Password
            <input
              autoComplete="current-password"
              type="password"
              {...register('password')}
            />
            {errors.password && (
              <span className="field-error">{errors.password.message}</span>
            )}
          </label>
          {errors.root && <p className="alert-error">{errors.root.message}</p>}
          <button className="primary-button" disabled={isSubmitting}>
            {isSubmitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <Link className="text-link" to="/forgot-password">
          Forgot password?
        </Link>
      </section>
    </main>
  );
}
