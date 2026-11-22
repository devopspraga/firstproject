import axios from 'axios';
import { PropsWithChildren, useEffect, useState } from 'react';
import { refreshSession } from '../services/api';
import { useAuthStore } from '../stores/auth.store';
import { queryClient } from '../services/queryClient';

export function AuthProvider({ children }: PropsWithChildren) {
  const [ready, setReady] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [restoreError, setRestoreError] = useState(false);

  useEffect(() => {
    let mounted = true;
    setReady(false);
    setRestoreError(false);
    void refreshSession()
      .then((data) => {
        useAuthStore.getState().setSession(data.accessToken, data.user);
      })
      .catch((error: unknown) => {
        useAuthStore.getState().clearSession();
        queryClient.clear();
        if (
          mounted &&
          (!axios.isAxiosError(error) ||
            (error.response?.status !== 401 && error.response?.status !== 403))
        ) {
          setRestoreError(true);
        }
      })
      .finally(() => {
        if (mounted) setReady(true);
      });
    return () => {
      mounted = false;
    };
  }, [attempt]);

  if (!ready) {
    return (
      <main className="page-center" aria-live="polite">
        <div className="loading-dot" />
        <span>Restoring your secure session…</span>
      </main>
    );
  }
  if (restoreError) {
    return (
      <main className="page-center" role="alert">
        <p>ConnectCRM could not restore your session. Check the API connection.</p>
        <button
          className="secondary-button"
          onClick={() => setAttempt((value) => value + 1)}
        >
          Try again
        </button>
      </main>
    );
  }
  return children;
}
