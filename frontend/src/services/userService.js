import { apiClient } from './apiClient';

export const userService = {
  async getDirectory() {
    const res = await apiClient.get('/users/directory');
    return Array.isArray(res?.data) ? res.data : [];
  },

  async getUsers(params = {}) {
    const res = await apiClient.get('/users', params);
    const users = Array.isArray(res?.data) ? res.data : (res?.data?.users || []);
    return { users, pagination: res?.pagination || res?.data?.pagination || {} };
  },

  async getUserById(id) {
    const res = await apiClient.get(`/users/${id}`);
    return res?.data?.user;
  },

  async createUser(data) {
    const res = await apiClient.post('/users', data);
    return res?.data?.user;
  },

  async updateUser(id, data) {
    const res = await apiClient.put(`/users/${id}`, data);
    return res?.data?.user;
  },

  async updateStatus(id, status) {
    const res = await apiClient.patch(`/users/${id}/status`, { status });
    return res?.data?.user;
  },

  async deleteUser(id) {
    // Soft-deactivate user via supported PATCH /users/:id/status
    const res = await apiClient.patch(`/users/${id}/status`, { status: 'Inactive' });
    return res?.data?.user;
  },

  /**
   * Authenticated user changes their own password
   */
  async changeOwnPassword(currentPassword, newPassword) {
    const res = await apiClient.post('/users/me/change-password', { currentPassword, newPassword });
    return res?.data;
  },

  /**
   * Super Admin force-sets any user's password (no current password needed)
   */
  async adminSetPassword(userId, newPassword) {
    const res = await apiClient.patch(`/users/${userId}/set-password`, { newPassword });
    return res?.data;
  },

  async resetMfa(userId) {
    const res = await apiClient.post(`/users/${userId}/mfa/reset`, {});
    return res?.data;
  },

  async getUserInvitations(userId) {
    const res = await apiClient.get(`/users/${userId}/invitations`);
    return res?.data?.invitations || res?.invitations || [];
  },

  async createInvitation(userId) {
    const res = await apiClient.post(`/users/${userId}/invitations`, {});
    return res?.data || res;
  },

  async revokeInvitation(invitationId) {
    const res = await apiClient.post(`/users/invitations/${invitationId}/revoke`, {});
    return res?.data || res;
  },

  async getRoles() {
    const res = await apiClient.get('/users/roles');
    return res?.data?.roles || {};
  },

  async updateRolePermissions(roleKey, permissions) {
    const res = await apiClient.put(`/users/roles/${roleKey}/permissions`, { permissions });
    return res?.data?.permissions || permissions;
  },
};
