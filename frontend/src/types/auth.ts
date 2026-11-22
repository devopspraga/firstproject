export type RoleCode = 'ADMIN' | 'MANAGER' | 'EMPLOYEE';

export interface SessionUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  status: string;
  role: { code: RoleCode; name: string };
}

export interface SessionResponse {
  accessToken: string;
  user: SessionUser;
}
