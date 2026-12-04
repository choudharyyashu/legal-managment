import { apiClient } from './apiClient';

export const backupService = {
  async getStatus() {
    const res = await apiClient.get('/backups/status');
    return res?.data || res;
  },

  async getSnapshots() {
    const res = await apiClient.get('/backups/snapshots');
    return res?.data || [];
  },

  async triggerBackup(type = 'Manual On-Demand') {
    const res = await apiClient.post('/backups/trigger', { type });
    return res?.data || res;
  },

  async runTestRestore(snapshotId) {
    const res = await apiClient.post('/backups/test-restore', { snapshotId });
    return res?.data || res;
  },

  async exportPortabilityJson() {
    const res = await apiClient.get('/backups/export');
    return res?.data || res;
  },
};
