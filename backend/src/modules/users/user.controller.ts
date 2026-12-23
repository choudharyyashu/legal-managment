import { Response, NextFunction } from 'express';
import { UserService } from './user.service.js';
import { AuthenticatedRequest } from '../auth/auth.types.js';
import { InvitationService } from '../auth/invitation.service.js';
import { MfaService } from '../auth/mfa.service.js';

export class UserController {
  static async getDirectory(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const users = await UserService.getDirectory();
      res.status(200).json({
        success: true,
        data: users,
      });
    } catch (err) {
      next(err);
    }
  }

  static async getUsers(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await UserService.getUsers(req.query as any);
      res.status(200).json({
        success: true,
        data: result.users,
        pagination: result.pagination,
      });
    } catch (err) {
      next(err);
    }
  }

  static async getUserById(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = await UserService.getUserById(req.params.id);
      res.status(200).json({
        success: true,
        data: { user },
      });
    } catch (err) {
      next(err);
    }
  }

  static async createUser(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = await UserService.createUser(req.body, {
        userId: req.user!.id,
        userName: req.user!.email,
        userRole: req.user!.role,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      res.status(201).json({
        success: true,
        message: 'User account created successfully.',
        data: { user },
      });
    } catch (err) {
      next(err);
    }
  }

  static async updateUser(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = await UserService.updateUser(req.params.id, req.body, {
        userId: req.user!.id,
        userName: req.user!.email,
        userRole: req.user!.role,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      res.status(200).json({
        success: true,
        message: 'User account updated successfully.',
        data: { user },
      });
    } catch (err) {
      next(err);
    }
  }

  static async updateStatus(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = await UserService.setUserStatus(req.params.id, req.body.status, {
        userId: req.user!.id,
        userName: req.user!.email,
        userRole: req.user!.role,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      res.status(200).json({
        success: true,
        message: `User status changed to ${req.body.status}.`,
        data: { user },
      });
    } catch (err) {
      next(err);
    }
  }

  static async deleteUser(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = await UserService.setUserStatus(req.params.id, 'Inactive', {
        userId: req.user!.id,
        userName: req.user!.email,
        userRole: req.user!.role,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      res.status(200).json({
        success: true,
        message: 'User account deactivated successfully.',
        data: { user },
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * Change own password — authenticated user changes their own password
   * POST /users/me/change-password
   */
  static async changeOwnPassword(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      await UserService.changeOwnPassword(
        req.user!.id,
        req.body.currentPassword,
        req.body.newPassword,
        { ipAddress: req.ip, userAgent: req.get('user-agent') }
      );
      res.status(200).json({ success: true, message: 'Password updated successfully.' });
    } catch (err) {
      next(err);
    }
  }

  /**
   * Admin force-set any user's password (super_admin only)
   * PATCH /users/:id/set-password
   */
  static async adminSetPassword(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      await UserService.adminSetPassword(
        req.user!.id,
        req.params.id,
        req.body.newPassword,
        { ipAddress: req.ip, userAgent: req.get('user-agent'), userRole: req.user!.role }
      );
      res.status(200).json({ success: true, message: 'User password has been reset by administrator.' });
    } catch (err) {
      next(err);
    }
  }

  /**
   * Remove a person's authenticator after a lost phone (super_admin only)
   * POST /users/:id/mfa/reset
   */
  static async resetMfa(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await MfaService.resetForUser(
        req.params.id,
        { id: req.user!.id, role: req.user!.role },
        { ipAddress: req.ip, userAgent: req.get('user-agent') }
      );
      res.status(200).json({ success: true, message: 'Authenticator removed.', data });
    } catch (err) {
      next(err);
    }
  }

  /**
   * Generate a single-use invitation for an existing user (super_admin only)
   * POST /users/:id/invitations
   */
  static async createInvitation(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await InvitationService.createInvitation(
        req.params.id,
        { id: req.user!.id, role: req.user!.role },
        { ipAddress: req.ip, userAgent: req.get('user-agent') }
      );
      res.status(201).json({
        success: true,
        message: 'Single-use staff invitation generated.',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * Revoke an unused staff invitation (super_admin only)
   * POST /users/invitations/:invitationId/revoke
   */
  static async listInvitations(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await InvitationService.listUserInvitations(
        req.params.id,
        { id: req.user!.id, role: req.user!.role }
      );
      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  static async revokeInvitation(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await InvitationService.revokeInvitation(
        req.params.invitationId,
        { id: req.user!.id, role: req.user!.role },
        { ipAddress: req.ip, userAgent: req.get('user-agent') }
      );
      res.status(200).json({
        success: true,
        message: 'Invitation revoked successfully.',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  static async getRoles(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const roles = await UserService.getRolesWithPermissions();
      res.status(200).json({ success: true, data: { roles } });
    } catch (err) {
      next(err);
    }
  }

  static async updateRolePermissions(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const permissions = await UserService.updateRolePermissions(
        req.params.roleKey,
        Array.isArray(req.body?.permissions) ? req.body.permissions : [],
        {
          userId: req.user!.id,
          userRole: req.user!.role,
          ipAddress: req.ip,
          userAgent: req.get('user-agent'),
        }
      );
      res.status(200).json({
        success: true,
        message: `Permissions updated for role '${req.params.roleKey}'.`,
        data: { roleKey: req.params.roleKey, permissions },
      });
    } catch (err) {
      next(err);
    }
  }
}

