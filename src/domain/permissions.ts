import type { UserRole } from '../actions/userRoles';

/** The role a built-in command requires, as seeded. */
export type BuiltinCommandPermission = {
  alias: string;
  requiredRole: UserRole;
};
