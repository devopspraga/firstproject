import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { useAuthStore } from '../stores/auth.store';
import { SessionResponse } from '../types/auth';
import { queryClient } from './queryClient';

const baseURL = import.meta.env.VITE_API_URL ?? '/api/v1';

export const api = axios.create({
  baseURL,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
});

type RetriableConfig = InternalAxiosRequestConfig & { _retry?: boolean };
let refreshPromise: Promise<SessionResponse> | null = null;

api.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

export function refreshSession(): Promise<SessionResponse> {
  if (!refreshPromise) {
    refreshPromise = axios
      .post<SessionResponse>(`${baseURL}/auth/refresh`, undefined, {
        withCredentials: true,
      })
      .then(({ data }) => {
        useAuthStore.getState().setSession(data.accessToken, data.user);
        return data;
      })
      .catch((error: unknown) => {
        useAuthStore.getState().clearSession();
        queryClient.clear();
        throw error;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

async function refreshAccessToken(): Promise<string> {
  const session = await refreshSession();
  return session.accessToken;
}

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const request = error.config as RetriableConfig | undefined;
    const isAuthRequest = request?.url?.includes('/auth/');
    if (error.response?.status !== 401 || !request || request._retry || isAuthRequest) {
      return Promise.reject(error);
    }

    request._retry = true;
    try {
      const accessToken = await refreshAccessToken();
      request.headers.Authorization = `Bearer ${accessToken}`;
      return await api(request);
    } catch {
      return Promise.reject(error);
    }
  },
);
