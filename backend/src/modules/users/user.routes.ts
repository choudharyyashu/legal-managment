import { Router } from 'express';
import { UserController } from './user.controller.js';
import { requireAuth, requirePermission, requireRole, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import {
  createUserSchema,
  updateUserSchema,
  updateStatusSchema,
  userQuerySchema,
  changePasswordSchema,
  adminSetPasswordSchema,
} from './user.validation.js';

export const userRouter = Router();

// Apply requireAuth and demo firm-data isolation globally across all user management endpoints
userRouter.use(requireAuth, blockDemoFirmDataAccess);

userRouter.get(
  '/directory',
  UserController.getDirectory
);

userRouter.get(
  '/roles',
  requirePermission('roles:view'),
  UserController.getRoles
);

userRouter.put(
  '/roles/:roleKey/permissions',
  requireRole(['super_admin']),
  requirePermission('roles:manage'),
  UserController.updateRolePermissions
);

userRouter.get(
  '/',
  requirePermission('users:view'),
  validateRequest({ query: userQuerySchema }),
  UserController.getUsers
);

// Self password change — any authenticated user can change their own password
userRouter.post(
  '/me/change-password',
  validateRequest({ body: changePasswordSchema }),
  UserController.changeOwnPassword
);

userRouter.get(
  '/:id',
  requirePermission('users:view'),
  UserController.getUserById
);

userRouter.post(
  '/',
  requirePermission('users:manage'),
  validateRequest({ body: createUserSchema }),
  UserController.createUser
);

userRouter.put(
  '/:id',
  requirePermission('users:manage'),
  validateRequest({ body: updateUserSchema }),
  UserController.updateUser
);

userRouter.patch(
  '/:id/status',
  requirePermission('users:manage'),
  validateRequest({ body: updateStatusSchema }),
  UserController.updateStatus
);

// Admin force-set any user's password (super_admin role & permission required)
userRouter.patch(
  '/:id/set-password',
  requireRole(['super_admin']),
  requirePermission('users:manage'),
  validateRequest({ body: adminSetPasswordSchema }),
  UserController.adminSetPassword
);

// Remove a person's authenticator after a lost phone
userRouter.post(
  '/:id/mfa/reset',
  requireRole(['super_admin']),
  requirePermission('users:manage'),
  UserController.resetMfa
);

// Single-use invitation listing, generation & revocation (super_admin role & permission required)
userRouter.get(
  '/:id/invitations',
  requireRole(['super_admin']),
  requirePermission('users:manage'),
  UserController.listInvitations
);

userRouter.post(
  '/:id/invitations',
  requireRole(['super_admin']),
  requirePermission('users:manage'),
  UserController.createInvitation
);

userRouter.post(
  '/invitations/:invitationId/revoke',
  requireRole(['super_admin']),
  requirePermission('users:manage'),
  UserController.revokeInvitation
);

userRouter.delete(
  '/:id',
  requirePermission('users:manage'),
  UserController.deleteUser
);

