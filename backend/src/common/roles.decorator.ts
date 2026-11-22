import { SetMetadata } from '@nestjs/common';

export const ROLES_KEY = 'connectcrm:roles';
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);
