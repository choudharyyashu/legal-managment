import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { authService } from '../services/authService';
import { userService } from '../services/userService';
import { DEFAULT_ROLE_PERMISSIONS } from '../config/permissions';

const AuthContext = createContext();

export function AuthProvider({ children }) {
  const [currentUser, setCurrentUser] = useState(() => authService.getCachedUser() || null);
  const [isAuthenticated, setIsAuthenticated] = useState(() => authService.hasToken());
  const [loading, setLoading] = useState(true);
  const [allUsers, setAllUsers] = useState([]);
  // False until the first roster request ends, so pages can tell "still loading" from "no users"
  const [usersLoaded, setUsersLoaded] = useState(false);
  const [rolePermissions, setRolePermissions] = useState(DEFAULT_ROLE_PERMISSIONS);

  // Load real firm staff from backend (/users for super_admin, /users/directory for all authenticated staff)
  const refreshUsers = useCallback(async (roleHint) => {
    try {
      const effectiveRole = roleHint || authService.getCachedUser()?.role;
      if (effectiveRole === 'super_admin') {
        const data = await userService.getUsers({ limit: 100 });
        if (Array.isArray(data?.users) && data.users.length > 0) {
          setAllUsers(data.users);
          return;
        }
      }
      const directory = await userService.getDirectory();
      if (Array.isArray(directory) && directory.length > 0) {
        setAllUsers(directory);
      }
    } catch (err) {
      console.warn('Could not fetch remote users list:', err?.message);
    } finally {
      setUsersLoaded(true);
    }
  }, []);

  // Merge a single created/updated user into the roster without re-fetching the entire user list
  const applyUserToRoster = useCallback((user) => {
    if (!user?.id) return;
    setAllUsers((prev) => {
      const exists = prev.some((u) => u.id === user.id);
      if (!exists) return [user, ...prev];
      return prev.map((u) => (u.id === user.id ? { ...u, ...user } : u));
    });
  }, []);

  // Validate session on mount or token change
  useEffect(() => {
    let isMounted = true;

    async function initSession() {
      if (!authService.hasToken()) {
        if (isMounted) setLoading(false);
        return;
      }

      try {
        const user = await authService.getMe();
        if (isMounted && user) {
          setCurrentUser(user);
          setIsAuthenticated(true);
          if (Array.isArray(user.permissions)) {
            setRolePermissions((prev) => ({ ...prev, [user.role]: user.permissions }));
          }
          // Staff roster and (when permitted) role matrix are independent -> fetch concurrently
          const canViewRoles =
            user.role === 'super_admin' || (Array.isArray(user.permissions) && user.permissions.includes('roles:view'));
          await Promise.all([
            refreshUsers(user.role),
            canViewRoles
              ? userService
                  .getRoles()
                  .then((dbRoles) => {
                    if (isMounted && dbRoles && Object.keys(dbRoles).length > 0) {
                      setRolePermissions((prev) => ({ ...prev, ...dbRoles }));
                    }
                  })
                  .catch(() => {
                    // Keep baseline permissions if user lacks roles:view
                  })
              : Promise.resolve(),
          ]);
        }
      } catch (err) {
        console.warn('Session verification error:', err?.message);
        if (isMounted) {
          setIsAuthenticated(false);
          setUsersLoaded(true);
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    initSession();

    // Listen for unauthorized 401 / SESSION_INVALIDATED events dispatched by apiClient
    const handleUnauthorized = () => {
      if (isMounted) {
        setIsAuthenticated(false);
        setCurrentUser(null);
        setAllUsers([]);
        setUsersLoaded(false);
      }
      if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
        window.location.replace('/login');
      }
    };
    window.addEventListener('hb:auth:unauthorized', handleUnauthorized);

    return () => {
      isMounted = false;
      window.removeEventListener('hb:auth:unauthorized', handleUnauthorized);
    };
  }, [refreshUsers]);

  // Login handler connecting to backend /auth/login
  const login = async (email, password) => {
    if (!email || !password) {
      return {
        success: false,
        message: 'Email and password are required.',
      };
    }
    return startSession(() => authService.login(email.trim(), password));
  };

  // Second step of the sign-in. `enroll` is true when this is the first code of a new authenticator.
  const submitMfaCode = (mfaToken, code, enroll) =>
    startSession(() => (enroll ? authService.confirmMfaEnrollment(mfaToken, code) : authService.loginWithMfaCode(mfaToken, code)));

  const startSession = async (request) => {
    try {
      const data = await request();
      if (data?.mfaToken) {
        return { success: false, mfa: { token: data.mfaToken, enroll: Boolean(data.mfaSetupRequired) } };
      }
      if (data?.user) {
        setCurrentUser(data.user);
        setIsAuthenticated(true);
        if (Array.isArray(data.user.permissions)) {
          setRolePermissions((prev) => ({ ...prev, [data.user.role]: data.user.permissions }));
        }
        // Sync full users roster and roles in background without blocking immediate login redirect
        refreshUsers(data.user.role);
        if (data.user.role === 'super_admin' || (Array.isArray(data.user.permissions) && data.user.permissions.includes('roles:view'))) {
          userService.getRoles()
            .then((dbRoles) => {
              if (dbRoles && Object.keys(dbRoles).length > 0) {
                setRolePermissions((prev) => ({ ...prev, ...dbRoles }));
              }
            })
            .catch(() => {});
        }
        return {
          success: true,
          user: data.user,
        };
      }
      return {
        success: false,
        message: 'Invalid server response: No user object returned.',
      };
    } catch (err) {
      return {
        success: false,
        code: err?.code,
        message: err?.message || 'Login failed: Please verify your email and password.',
      };
    }
  };

  // Logout handler connecting to backend /auth/logout
  const logout = async () => {
    try {
      await authService.logout();
    } finally {
      setIsAuthenticated(false);
      setCurrentUser(null);
      try {
        localStorage.removeItem('hb_cached_clients');
        localStorage.removeItem('hb_cached_matters');
        localStorage.removeItem('hb_cached_dashboard_metrics');
        localStorage.removeItem('hb_cached_recent_docs_count');
      } catch {}
    }
  };

  // Add new firm user via backend /users
  const addUser = async (userData) => {
    try {
      if (!userData.password || String(userData.password).length < 8) {
        return { success: false, message: 'A unique initial password (minimum 8 characters) is required for new accounts.' };
      }
      const created = await userService.createUser({
        name: userData.name,
        email: userData.email,
        password: userData.password,
        role: userData.role || 'attorney',
        phone: userData.phone,
        title: userData.title,
        department: userData.department,
        billingRate: parseFloat(userData.rate || userData.billingRate) || 0,
        status: userData.status || 'Active',
      });
      applyUserToRoster(created);
      refreshUsers().catch(() => {});
      return { success: true, user: created };
    } catch (err) {
      return { success: false, message: err?.message || 'Failed to create user' };
    }
  };

  // Update existing user via backend /users/:id
  const updateUser = async (userId, updatedFields) => {
    try {
      const payload = { ...updatedFields };
      if (payload.rate !== undefined && payload.billingRate === undefined) {
        payload.billingRate = parseFloat(payload.rate) || 0;
      }
      const updated = await userService.updateUser(userId, payload);
      // Targeted state update from the mutation response (no blocking full-list re-fetch)
      applyUserToRoster(updated);
      refreshUsers().catch(() => {});
      if (userId === currentUser?.id) {
        setCurrentUser((prev) => ({ ...prev, ...updated }));
      }
      return { success: true, user: updated };
    } catch (err) {
      return { success: false, message: err?.message || 'Failed to update user' };
    }
  };

  // Toggle user Active / Inactive status via backend /users/:id/status
  const toggleUserStatus = async (userId) => {
    if (userId === currentUser?.id) {
      return {
        success: false,
        message: 'Security Violation: You cannot deactivate your own logged-in account.',
      };
    }

    try {
      const target = allUsers.find((u) => u.id === userId);
      const newStatus = target?.status === 'Active' ? 'Inactive' : 'Active';
      const updated = await userService.updateStatus(userId, newStatus);
      applyUserToRoster(updated || { id: userId, status: updated?.status || newStatus });
      refreshUsers().catch(() => {});
      return { success: true, status: updated?.status || newStatus };
    } catch (err) {
      return { success: false, message: err?.message || 'Failed to update user status' };
    }
  };

  // Deactivate user via backend soft deactivation
  const deleteUser = async (userId) => {
    if (userId === currentUser?.id) {
      return {
        success: false,
        message: 'Security Violation: You cannot deactivate your own logged-in account.',
      };
    }

    try {
      const updated = await userService.deleteUser(userId);
      applyUserToRoster(updated || { id: userId, status: 'Inactive' });
      refreshUsers().catch(() => {});
      return { success: true, user: updated };
    } catch (err) {
      return { success: false, message: err?.message || 'Failed to deactivate user' };
    }
  };

  const resetPassword = async (userId) => {
    const user = allUsers.find((u) => u.id === userId);
    if (!user?.email) {
      return { success: false, message: 'User email not found.' };
    }
    try {
      const res = await authService.forgotPassword(user.email);
      const emailSent = Boolean(res?.emailSent ?? res?.data?.emailSent);
      const emailConfigured = res?.emailConfigured ?? res?.data?.emailConfigured;
      const message =
        res?.message ||
        res?.data?.message ||
        (emailSent
          ? `Password reset email dispatched to ${user.email}.`
          : 'Email delivery is not configured. Use Set Password or Single-Use Invitation instead.');
      return {
        success: emailSent || emailConfigured === true,
        emailSent,
        emailConfigured,
        message,
      };
    } catch (err) {
      return {
        success: false,
        message: err?.message || 'Failed to dispatch password reset email.',
      };
    }
  };

  const updateRolePermission = async (roleKey, permissionKey, granted) => {
    if (roleKey === 'super_admin') {
      return {
        success: false,
        message: 'Super Admin permissions are immutable and cannot be revoked.',
      };
    }

    const currentRolePerms = rolePermissions[roleKey] || [];
    const updatedPerms = granted
      ? Array.from(new Set([...currentRolePerms, permissionKey]))
      : currentRolePerms.filter((k) => k !== permissionKey);

    try {
      const savedPerms = await userService.updateRolePermissions(roleKey, updatedPerms);
      setRolePermissions((prev) => ({
        ...prev,
        [roleKey]: savedPerms,
      }));
      return { success: true };
    } catch (err) {
      return {
        success: false,
        message: err?.message || 'Failed to persist role permission update.',
      };
    }
  };

  const resetRolePermissionsToDefault = async () => {
    try {
      const entries = Object.entries(DEFAULT_ROLE_PERMISSIONS).filter(([roleKey]) => roleKey !== 'super_admin');
      await Promise.all(
        entries.map(([roleKey, perms]) => userService.updateRolePermissions(roleKey, perms))
      );
      setRolePermissions(DEFAULT_ROLE_PERMISSIONS);
      return { success: true };
    } catch (err) {
      return {
        success: false,
        message: err?.message || 'Failed to reset role permissions in database.',
      };
    }
  };

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        isAuthenticated,
        loading,
        login,
        submitMfaCode,
        logout,
        allUsers,
        usersLoaded,
        addUser,
        updateUser,
        toggleUserStatus,
        deleteUser,
        resetPassword,
        rolePermissions,
        updateRolePermission,
        resetRolePermissionsToDefault,
        refreshUsers,
        isSuperAdmin: currentUser?.role === 'super_admin',
        isAttorney: currentUser?.role === 'attorney',
        isParalegal: currentUser?.role === 'paralegal',
        isBilling: currentUser?.role === 'billing',
        isSupervisor: currentUser?.role === 'supervisor',
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
