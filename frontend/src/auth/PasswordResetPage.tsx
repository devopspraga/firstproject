import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { api } from '../services/api';

const emailSchema = z.object({ email: z.string().email() });
const passwordSchema = z
  .object({
    password: z.string().min(12, 'Use at least 12 characters.'),
    confirmPassword: z.string(),
  })
  .refine((value) => value.password === value.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match.',
  });

export function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof emailSchema>>({
    resolver: zodResolver(emailSchema),
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      await api.post('/auth/forgot-password', values);
      setSent(true);
    } catch {
      setError('root', {
        message: 'Password reset delivery is unavailable. Contact your administrator.',
      });
    }
  });

  return (
    <main className="auth-page">
      <section className="auth-card">
        <p className="eyebrow">Account recovery</p>
        <h1>Reset your password</h1>
        <p className="muted">
          {sent
            ? 'If the account exists, reset instructions have been sent.'
            : 'Enter your work email to receive a secure reset link.'}
        </p>
        {!sent && (
          <form className="form-stack" onSubmit={onSubmit} noValidate>
            <label>
              Work email
              <input type="email" autoComplete="email" {...register('email')} />
              {errors.email && (
                <span className="field-error">{errors.email.message}</span>
              )}
            </label>
            {errors.root && <p className="alert-error">{errors.root.message}</p>}
            <button className="primary-button" disabled={isSubmitting}>
              Send reset link
            </button>
          </form>
        )}
        <Link className="text-link" to="/login">
          Return to sign in
        </Link>
      </section>
    </main>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const [done, setDone] = useState(false);
  const token = params.get('token') ?? '';
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof passwordSchema>>({
    resolver: zodResolver(passwordSchema),
  });

  const onSubmit = handleSubmit(async ({ password }) => {
    try {
      await api.post('/auth/reset-password', { token, newPassword: password });
      setDone(true);
    } catch {
      setError('root', {
        message: 'This reset link is invalid or expired. Request a new one.',
      });
    }
  });

  return (
    <main className="auth-page">
      <section className="auth-card">
        <p className="eyebrow">Account recovery</p>
        <h1>Choose a new password</h1>
        {done ? (
          <p className="muted">Your password has been reset successfully.</p>
        ) : (
          <form className="form-stack" onSubmit={onSubmit} noValidate>
            <label>
              New password
              <input
                type="password"
                autoComplete="new-password"
                {...register('password')}
              />
              {errors.password && (
                <span className="field-error">{errors.password.message}</span>
              )}
            </label>
            <label>
              Confirm password
              <input
                type="password"
                autoComplete="new-password"
                {...register('confirmPassword')}
              />
              {errors.confirmPassword && (
                <span className="field-error">{errors.confirmPassword.message}</span>
              )}
            </label>
            {errors.root && <p className="alert-error">{errors.root.message}</p>}
            <button
              className="primary-button"
              disabled={isSubmitting || token.length === 0}
            >
              Reset password
            </button>
          </form>
        )}
        <Link className="text-link" to="/login">
          Return to sign in
        </Link>
      </section>
    </main>
  );
}
