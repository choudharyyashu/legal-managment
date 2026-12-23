import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { PasswordService } from '../auth/password.service.js';
import { AuthService } from '../auth/auth.service.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { CreateUserInput, UpdateUserInput, UserQueryInput } from './user.validation.js';
// ChangePasswordInput and AdminSetPasswordInput used only in controller via validation middleware
import { SafeUser } from '../auth/auth.types.js';
import { invalidateAuthUserCache } from '../../utils/authCache.js';

export class UserService {
  /**
   * Generates a unique, sequential user code like USR-001, USR-002, etc.
   */
  private static async generateUserCode(): Promise<string> {
    const count = await prisma.user.count();
    let nextNum = count + 1;
    let candidate = `USR-${String(nextNum).padStart(3, '0')}`;

    // Collision check
    while (await prisma.user.findUnique({ where: { userCode: candidate } })) {
      nextNum++;
      candidate = `USR-${String(nextNum).padStart(3, '0')}`;
    }

    return candidate;
  }

  /**
   * Derives initials from full name (e.g., "Eleanor Heugly" -> "EH")
   */
  private static deriveInitials(name: string): string {
    return name
      .split(/\s+/)
      .map((part) => part[0])
      .filter(Boolean)
      .join('')
      .slice(0, 3)
      .toUpperCase() || 'HB';
  }

  /**
   * Returns active staff directory (safe public firm fields only) for dropdowns like Responsible Attorney / Assigned Staff
   */
  static async getDirectory() {
    const users = await prisma.user.findMany({
      where: { status: 'Active' },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        userCode: true,
        name: true,
        role: true,
        title: true,
        initials: true,
        department: true,
        status: true,
      },
    });
    return users;
  }

  /**
   * Retrieves paginated list of users with filtering and search
   */
  static async getUsers(query: UserQueryInput): Promise<{
    users: SafeUser[];
    pagination: {
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    };
  }> {
    const { search, role, status, page, limit } = query;
    const skip = (page - 1) * limit;

    const where: any = {};

    if (role) where.role = role;
    if (status) where.status = status;

    if (search) {
      where.OR = [
        { name: { contains: search } },
        { email: { contains: search } },
        { userCode: { contains: search } },
        { department: { contains: search } },
        { title: { contains: search } },
      ];
    }

    const [total, rawUsers] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          roleRel: {
            include: {
              permissions: { select: { permissionKey: true } },
            },
          },
        },
      }),
    ]);

    const users = rawUsers.map((u) => {
      const perms = u.roleRel?.permissions.map((p) => p.permissionKey) || [];
      return AuthService.toSafeUser(u, perms);
    });

    return {
      users,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  /**
   * Retrieves single user by UUID
   */
  static async getUserById(id: string): Promise<SafeUser> {
    const user = await prisma.user.findUnique({
      where: { id },
      include: {
        roleRel: {
          include: {
            permissions: { select: { permissionKey: true } },
          },
        },
      },
    });

    if (!user) {
      throw AppError.notFound('User', 'USER_NOT_FOUND');
    }

    const perms = user.roleRel?.permissions.map((p) => p.permissionKey) || [];
    return AuthService.toSafeUser(user, perms);
  }

  /**
   * Creates a new firm user (Administrative Provisioning)
   */
  static async createUser(
    input: CreateUserInput,
    creatorContext: { userId: string; userName: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<SafeUser> {
    const normalizedEmail = input.email.trim().toLowerCase();

    // Verify role privilege escalation guard before any database/CPU work
    if (input.role === 'super_admin' && creatorContext.userRole !== 'super_admin') {
      throw AppError.forbidden(
        'Privilege Escalation Blocked: Only an active Super Admin can provision another Super Admin account.',
        'PRIVILEGE_ESCALATION_BLOCKED'
      );
    }

    // Duplicate-email check, role lookup and bcrypt hashing are independent -> run concurrently
    const [existing, roleRecord, passwordHash] = await Promise.all([
      prisma.user.findUnique({
        where: { email: normalizedEmail },
      }),
      prisma.role.findUnique({
        where: { id: input.role },
        include: { permissions: { select: { permissionKey: true } } },
      }),
      PasswordService.hash(input.password),
    ]);

    if (existing) {
      throw AppError.conflict(`A user account with email '${normalizedEmail}' already exists.`, 'EMAIL_EXISTS');
    }

    if (!roleRecord) {
      throw AppError.badRequest(`Role '${input.role}' does not exist in the system.`, 'INVALID_ROLE');
    }

    const initials = input.initials || this.deriveInitials(input.name);

    let newUser: any = null;
    for (let attempt = 1; !newUser; attempt++) {
      const userCode = await this.generateUserCode();
      try {
        newUser = await prisma.user.create({
          data: {
            userCode,
            name: input.name.trim(),
            email: normalizedEmail,
            passwordHash,
            phone: input.phone?.trim() || null,
            role: input.role,
            title: input.title?.trim() || null,
            initials,
            department: input.department?.trim() || null,
            billingRate: input.billingRate,
            status: input.status,
          },
        });
      } catch (err: any) {
        if (err?.code !== 'P2002') throw err;
        if (await prisma.user.findUnique({ where: { email: normalizedEmail } })) {
          throw AppError.conflict(`A user account with email '${normalizedEmail}' already exists.`, 'EMAIL_EXISTS');
        }
        // Another account took this user code at the same moment: take the next one.
        if (attempt >= 5) throw err;
      }
    }

    const perms = roleRecord.permissions.map((p) => p.permissionKey);

    await createAuditLog({
      userId: creatorContext.userId,
      userName: creatorContext.userName,
      userRole: creatorContext.userRole,
      action: 'USER_CREATED',
      resourceType: 'USER',
      resourceId: newUser.id,
      details: {
        userCode: newUser.userCode,
        email: newUser.email,
        name: newUser.name,
        role: newUser.role,
        status: newUser.status,
      },
      ipAddress: creatorContext.ipAddress,
      userAgent: creatorContext.userAgent,
    });

    return AuthService.toSafeUser(newUser, perms);
  }

  /**
   * Updates existing user profile
   */
  static async updateUser(
    id: string,
    input: UpdateUserInput,
    updaterContext: { userId: string; userName: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<SafeUser> {
    // Local privilege-escalation guard before any I/O
    if (input.role === 'super_admin' && updaterContext.userRole !== 'super_admin') {
      throw AppError.forbidden(
        'Privilege Escalation Blocked: Only an active Super Admin can promote a user to Super Admin.',
        'PRIVILEGE_ESCALATION_BLOCKED'
      );
    }

    const normalizedEmailInput = input.email !== undefined ? input.email.trim().toLowerCase() : undefined;

    // User fetch, role lookup and duplicate-email lookup are independent -> run concurrently
    const [user, roleRecord, existingEmailUser] = await Promise.all([
      prisma.user.findUnique({
        where: { id },
        include: {
          roleRel: {
            include: { permissions: { select: { permissionKey: true } } },
          },
        },
      }),
      input.role
        ? prisma.role.findUnique({
            where: { id: input.role },
            include: { permissions: { select: { permissionKey: true } } },
          })
        : Promise.resolve(null),
      normalizedEmailInput
        ? prisma.user.findUnique({ where: { email: normalizedEmailInput } })
        : Promise.resolve(null),
    ]);

    if (!user) {
      throw AppError.notFound('User', 'USER_NOT_FOUND');
    }

    // Role change check and permission resolution
    let perms: string[] = [];
    if (input.role) {
      if (!roleRecord) {
        throw AppError.badRequest(`Role '${input.role}' does not exist.`, 'INVALID_ROLE');
      }
      perms = roleRecord.permissions.map((p) => p.permissionKey);
    } else if ((user as any).roleRel?.permissions) {
      perms = (user as any).roleRel.permissions.map((p: any) => p.permissionKey);
    } else {
      perms = await AuthService.getRolePermissions(user.role);
    }

    if (normalizedEmailInput && normalizedEmailInput !== user.email.toLowerCase()) {
      if (existingEmailUser && existingEmailUser.id !== user.id) {
        throw AppError.conflict(`Email '${normalizedEmailInput}' is already in use by another account.`, 'EMAIL_EXISTS');
      }
    }

    const rateVal = input.billingRate !== undefined ? input.billingRate : ((input as any).rate !== undefined ? (input as any).rate : undefined);

    if (input.status === 'Inactive') {
      if (user.id === updaterContext.userId) {
        throw AppError.badRequest('Administrators cannot deactivate their own user account.', 'SELF_DEACTIVATION_BLOCKED');
      }
      if (user.role === 'super_admin') {
        const activeAdminCount = await prisma.user.count({
          where: { role: 'super_admin', status: 'Active' },
        });
        if (activeAdminCount <= 1) {
          throw AppError.badRequest(
            'Cannot deactivate the last active Super Admin account. At least one active administrator must remain.',
            'LAST_ADMIN_DEACTIVATION_BLOCKED'
          );
        }
      }
    }

    if (input.role && input.role !== 'super_admin' && user.role === 'super_admin' && user.status === 'Active') {
      const activeAdminCount = await prisma.user.count({ where: { role: 'super_admin', status: 'Active' } });
      if (activeAdminCount <= 1) {
        throw AppError.badRequest(
          'Cannot change the role of the last active Super Admin. At least one active administrator must remain.',
          'LAST_ADMIN_DEMOTION_BLOCKED'
        );
      }
    }

    const shouldRevokeSessions =
      (input.role !== undefined && input.role !== user.role) ||
      (input.email !== undefined && input.email.trim().toLowerCase() !== user.email) ||
      (input.status !== undefined && input.status !== user.status && input.status === 'Inactive');

    const updatedUser = await prisma.user.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.email !== undefined ? { email: input.email.trim().toLowerCase() } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.role !== undefined ? { role: input.role } : {}),
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.initials !== undefined ? { initials: input.initials } : {}),
        ...(input.department !== undefined ? { department: input.department } : {}),
        ...(rateVal !== undefined ? { billingRate: rateVal } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(shouldRevokeSessions ? { tokenVersion: { increment: 1 } } : {}),
      },
    });
    // Role/status changes must be reflected immediately for any cached auth snapshot of this user
    invalidateAuthUserCache(id);

    await createAuditLog({
      userId: updaterContext.userId,
      userName: updaterContext.userName,
      userRole: updaterContext.userRole,
      action: 'USER_UPDATED',
      resourceType: 'USER',
      resourceId: id,
      details: { changes: input },
      ipAddress: updaterContext.ipAddress,
      userAgent: updaterContext.userAgent,
    });

    return AuthService.toSafeUser(updatedUser, perms);
  }

  /**
   * Activates or deactivates a user account
   */
  static async setUserStatus(
    id: string,
    status: 'Active' | 'Inactive',
    updaterContext: { userId: string; userName: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<SafeUser> {
    const user = await prisma.user.findUnique({
      where: { id },
    });

    if (!user) {
      throw AppError.notFound('User', 'USER_NOT_FOUND');
    }

    // Prevent self-deactivation
    if (user.id === updaterContext.userId && status === 'Inactive') {
      throw AppError.badRequest('Administrators cannot deactivate their own user account.', 'SELF_DEACTIVATION_BLOCKED');
    }

    // Prevent deactivation of the last active super_admin
    if (user.role === 'super_admin' && status === 'Inactive') {
      const activeAdminCount = await prisma.user.count({
        where: {
          role: 'super_admin',
          status: 'Active',
        },
      });
      if (activeAdminCount <= 1) {
        throw AppError.badRequest(
          'Cannot deactivate the last active Super Admin account. At least one active administrator must remain.',
          'LAST_ADMIN_DEACTIVATION_BLOCKED'
        );
      }
    }

    const [updatedUser, perms] = await Promise.all([
      prisma.user.update({
        where: { id },
        data: { status },
      }),
      AuthService.getRolePermissions(user.role),
    ]);
    // Deactivation/activation must be enforced on the next request without waiting on cache TTL
    invalidateAuthUserCache(id);

    await createAuditLog({
      userId: updaterContext.userId,
      userName: updaterContext.userName,
      userRole: updaterContext.userRole,
      action: status === 'Active' ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
      resourceType: 'USER',
      resourceId: id,
      details: {
        targetUserCode: user.userCode,
        targetEmail: user.email,
        previousStatus: user.status,
        newStatus: status,
      },
      ipAddress: updaterContext.ipAddress,
      userAgent: updaterContext.userAgent,
    });

    return AuthService.toSafeUser(updatedUser, perms);
  }

  /**
   * Change own password — requires current password verification
   */
  static async changeOwnPassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    updaterContext: { ipAddress?: string; userAgent?: string }
  ): Promise<void> {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw AppError.notFound('User', 'USER_NOT_FOUND');

    const valid = await PasswordService.verify(currentPassword, user.passwordHash);
    if (!valid) {
      throw AppError.unauthorized('Current password is incorrect.', 'INVALID_CURRENT_PASSWORD');
    }

    const strength = PasswordService.validateStrength(newPassword);
    if (!strength.valid) throw AppError.badRequest(strength.reason!, 'WEAK_PASSWORD');

    const newHash = await PasswordService.hash(newPassword);
    // Single atomic UPDATE (no interactive transaction round trips)
    await prisma.user.update({
      where: { id: userId },
      data: {
        passwordHash: newHash,
        tokenVersion: { increment: 1 },
      },
    });
    // tokenVersion changed -> invalidate immediately so old sessions are rejected without cache TTL wait
    invalidateAuthUserCache(userId);

    await createAuditLog({
      userId,
      userName: user.name,
      userRole: user.role,
      action: 'USER_PASSWORD_CHANGED_SELF',
      resourceType: 'USER',
      resourceId: userId,
      details: { userCode: user.userCode },
      ipAddress: updaterContext.ipAddress,
      userAgent: updaterContext.userAgent,
    });
  }

  /**
   * Admin force-set any user's password (super_admin only, no current password needed)
   */
  static async adminSetPassword(
    adminId: string,
    targetUserId: string,
    newPassword: string,
    updaterContext: { ipAddress?: string; userAgent?: string; userRole?: string }
  ): Promise<void> {
    // Only super_admin can force-set passwords
    if (updaterContext.userRole !== 'super_admin') {
      throw AppError.forbidden('Only Super Admin can force-set user passwords.', 'INSUFFICIENT_ROLE');
    }

    const target = await prisma.user.findUnique({ where: { id: targetUserId } });
    if (!target) throw AppError.notFound('User', 'USER_NOT_FOUND');

    const strength = PasswordService.validateStrength(newPassword);
    if (!strength.valid) throw AppError.badRequest(strength.reason!, 'WEAK_PASSWORD');

    const newHash = await PasswordService.hash(newPassword);
    await prisma.user.update({
      where: { id: targetUserId },
      data: {
        passwordHash: newHash,
        tokenVersion: { increment: 1 },
      },
    });
    invalidateAuthUserCache(targetUserId);

    const admin = await prisma.user.findUnique({ where: { id: adminId }, select: { name: true, userCode: true } });

    await createAuditLog({
      userId: adminId,
      userName: admin?.name,
      userRole: 'super_admin',
      action: 'USER_PASSWORD_ADMIN_RESET',
      resourceType: 'USER',
      resourceId: targetUserId,
      details: { targetUserCode: target.userCode, targetEmail: target.email, setByAdmin: admin?.userCode },
      ipAddress: updaterContext.ipAddress,
      userAgent: updaterContext.userAgent,
    });
  }

  /**
   * Lists all RBAC roles and their granted permission keys from MySQL.
   */
  static async getRolesWithPermissions(): Promise<Record<string, string[]>> {
    const roles = await prisma.role.findMany({
      include: { permissions: { select: { permissionKey: true } } },
    });
    const matrix: Record<string, string[]> = {};
    for (const r of roles) {
      // Role.id is the canonical role key (super_admin, attorney, paralegal, billing, supervisor).
      // Role.name is only a human-readable display label.
      matrix[r.id] = r.permissions.map((p) => p.permissionKey);
    }
    return matrix;
  }

  /**
   * Atomically replaces the permission keys for a non-super_admin role in MySQL.
   * Valid permission keys are the universe of keys granted to the immutable super_admin role.
   */
  static async updateRolePermissions(
    roleKey: string,
    permissionKeys: string[],
    adminContext: { userId: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<string[]> {
    if (adminContext.userRole !== 'super_admin') {
      throw AppError.forbidden('Only Super Admin can modify role permissions.', 'INSUFFICIENT_ROLE');
    }
    if (roleKey === 'super_admin') {
      throw AppError.forbidden('Super Admin permissions are immutable and cannot be modified.', 'SUPER_ADMIN_IMMUTABLE');
    }

    const role = await prisma.role.findUnique({ where: { id: roleKey } });
    if (!role) {
      throw AppError.notFound(`Role '${roleKey}' not found.`, 'ROLE_NOT_FOUND');
    }

    const uniqueKeys = Array.from(new Set((permissionKeys || []).map((k) => String(k).trim()).filter(Boolean)));

    const universe = await prisma.rolePermission.findMany({
      where: { roleId: 'super_admin' },
      select: { permissionKey: true },
    });
    const validKeys = new Set(universe.map((p) => p.permissionKey));
    const invalidKeys = uniqueKeys.filter((k) => !validKeys.has(k));
    if (invalidKeys.length > 0) {
      throw AppError.unprocessable(
        `Unknown permission key(s): ${invalidKeys.join(', ')}`,
        { invalidKeys },
        'INVALID_PERMISSION_KEY'
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.rolePermission.deleteMany({ where: { roleId: role.id } });
      if (uniqueKeys.length > 0) {
        await tx.rolePermission.createMany({
          data: uniqueKeys.map((permissionKey) => ({
            roleId: role.id,
            permissionKey,
          })),
        });
      }
    });
    // Role permissions affect every user holding this role -> clear all cached auth snapshots
    invalidateAuthUserCache();

    await createAuditLog({
      userId: adminContext.userId,
      userRole: adminContext.userRole,
      action: 'ROLE_PERMISSIONS_UPDATED',
      resourceType: 'ROLE',
      resourceId: role.id,
      details: { roleKey, permissionsCount: uniqueKeys.length },
      ipAddress: adminContext.ipAddress,
      userAgent: adminContext.userAgent,
    });

    return uniqueKeys;
  }
}

