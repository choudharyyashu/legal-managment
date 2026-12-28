import React, { useState, useEffect, useCallback } from 'react';
import {
  Database,
  HardDrive,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Download,
  RotateCcw,
  Terminal,
  Copy,
  Check,
  Server,
  Lock
} from 'lucide-react';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { backupService } from '../../../services/backupService';
import { localDay } from '../../../utils/formatDate';

export function BackupRestoreModal({ isOpen, onClose }) {
  const { addToast } = useToast();
  const [activeTab, setActiveTab] = useState('snapshots');
  const [loading, setLoading] = useState(false);
  const [creatingSnapshot, setCreatingSnapshot] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [drillResult, setDrillResult] = useState(null);
  const [daemonStatus, setDaemonStatus] = useState(null);
  const [snapshots, setSnapshots] = useState([]);
  const [selectedSnapshot, setSelectedSnapshot] = useState('');
  const [hasCopiedCmd, setHasCopiedCmd] = useState(false);
  const [exporting, setExporting] = useState(false);

  const loadBackupData = useCallback(async () => {
    setLoading(true);
    try {
      const [statusRes, snapshotsRes] = await Promise.all([
        backupService.getStatus(),
        backupService.getSnapshots(),
      ]);
      setDaemonStatus(statusRes || null);
      const list = Array.isArray(snapshotsRes) ? snapshotsRes : [];
      setSnapshots(list);
      setSelectedSnapshot((prev) => (prev && list.some((s) => s.id === prev) ? prev : list[0]?.id || ''));
    } catch (err) {
      addToast(err?.response?.data?.error?.message || err?.message || 'Failed to load backup telemetry from server.', 'error');
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    if (isOpen) {
      loadBackupData();
      setDrillResult(null);
    }
  }, [isOpen, loadBackupData]);

  const handleCreateSnapshot = async () => {
    setCreatingSnapshot(true);
    try {
      const newSnap = await backupService.triggerBackup('Manual On-Demand');
      await loadBackupData();
      if (newSnap?.id) {
        setSelectedSnapshot(newSnap.id);
      }
      addToast(`Live database & vault snapshot ${newSnap?.id || ''} created (${newSnap?.recordsCount ?? 0} DB records verified).`, 'success');
    } catch (err) {
      addToast(err?.response?.data?.error?.message || err?.message || 'Failed to create snapshot.', 'error');
    } finally {
      setCreatingSnapshot(false);
    }
  };

  const handleExecuteRestoreDrill = async () => {
    setIsRestoring(true);
    setDrillResult(null);
    try {
      const res = await backupService.runTestRestore(selectedSnapshot || undefined);
      setDrillResult(res);
      await loadBackupData();
      addToast(`${res?.snapshotId}: ${res?.auditStatus}`, res?.success ? 'success' : 'error');
    } catch (err) {
      addToast(err?.response?.data?.error?.message || err?.message || 'Restore verification failed.', 'error');
    } finally {
      setIsRestoring(false);
    }
  };

  const handleExportFirmData = async () => {
    setExporting(true);
    try {
      const payload = await backupService.exportPortabilityJson();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `legalpro-firm-export-${localDay()}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      addToast('Complete live MySQL portability export downloaded (JSON).', 'success');
    } catch (err) {
      addToast(err?.response?.data?.error?.message || err?.message || 'Failed to generate live export.', 'error');
    } finally {
      setExporting(false);
    }
  };

  const cronSetupText = `# 1. Automated Systemd Timer (Linux Ubuntu / Debian)
sudo cp scripts/restic/legal-pro-restic.* /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now legal-pro-restic.timer

# 2. Or standard crontab entry (Runs daily at 02:00 UTC)
0 2 * * * root /opt/legal-pro/scripts/restic/restic-backup.sh >> /var/log/legal-pro-restic.log 2>&1`;

  const handleCopyCron = () => {
    navigator.clipboard?.writeText(cronSetupText);
    setHasCopiedCmd(true);
    addToast('Server Restic cron setup command copied to clipboard.', 'info');
    setTimeout(() => setHasCopiedCmd(false), 2500);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Automated Encrypted Backup & Disaster Recovery"
      subtitle="Utah RPC 1.6 compliance: Live database manifests, document vault checksums, and point-in-time verification."
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4 text-xs">
        <div className="flex items-center gap-2 border-b border-[#D9D6CF] pb-2 overflow-x-auto">
          {[
            { id: 'snapshots', label: `Snapshot Ledger (${snapshots.length})` },
            { id: 'restore', label: 'Point-in-Time Restore Drill' },
            { id: 'daemon', label: 'Server Backup Daemon / Cron' },
            { id: 'export', label: 'Tenant Data Export' }
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 rounded-t text-xs font-semibold whitespace-nowrap transition-colors ${
                activeTab === tab.id
                  ? 'bg-[#06244B] text-white'
                  : 'text-[#667085] hover:text-[#06244B] bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Tab 1: Live Snapshot Logs */}
        {activeTab === 'snapshots' && (
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <span className="font-bold text-sm text-[#06244B] flex items-center gap-1.5">
                  <Lock className="w-4 h-4 text-emerald-700" />
                  Live Verified Snapshots
                </span>
                <span className="text-[11px] text-[#667085]">
                  Manifest checksummed via SHA-256 against live MySQL tables and document vault files.
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" icon={RefreshCw} onClick={loadBackupData} disabled={loading}>
                  Refresh
                </Button>
                <Button size="sm" variant="primary" icon={HardDrive} onClick={handleCreateSnapshot} disabled={creatingSnapshot}>
                  {creatingSnapshot ? 'Creating...' : 'Create Snapshot Now'}
                </Button>
              </div>
            </div>

            <div className="overflow-x-auto border border-[#D9D6CF] rounded">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#F5F0E5] text-[#06244B] font-bold">
                  <tr>
                    <th className="p-2">Snapshot ID</th>
                    <th className="p-2">Timestamp (UTC)</th>
                    <th className="p-2">Type</th>
                    <th className="p-2">Vault Size</th>
                    <th className="p-2">Records</th>
                    <th className="p-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D9D6CF]">
                  {loading ? (
                    <tr><td colSpan={6} className="p-4 text-center text-[#667085]">Loading live snapshots...</td></tr>
                  ) : snapshots.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-4 text-center text-[#667085]">
                        No snapshots recorded yet on this host. Click <strong>Create Snapshot Now</strong> to capture a live manifest.
                      </td>
                    </tr>
                  ) : (
                    snapshots.map(s => (
                      <tr key={s.id} className="hover:bg-slate-50">
                        <td className="p-2 font-mono font-bold text-[#06244B]">{s.id}</td>
                        <td className="p-2">{s.timestamp}</td>
                        <td className="p-2">{s.type}</td>
                        <td className="p-2 font-semibold">{s.size}</td>
                        <td className="p-2 font-mono">{s.recordsCount ?? '—'}</td>
                        <td className="p-2">
                          <span className="bg-emerald-100 text-emerald-800 text-[10px] font-bold px-2 py-0.5 rounded">
                            {s.status}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 2: Live Point-in-Time Restore Drill */}
        {activeTab === 'restore' && (
          <div className="space-y-4">
            <div className="p-3 bg-amber-50 border border-amber-200 rounded text-amber-900">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                <span className="font-bold text-sm">Live Integrity &amp; Recovery Verification Drill</span>
              </div>
              <p className="text-[11px] text-amber-800 mt-1">
                Reads the whole backup back and checks every record count and file. If a separate test database is set up on the server, the database is also rebuilt there. Live data is not changed.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#202A35] uppercase mb-1">
                Select Target Snapshot
              </label>
              <select
                value={selectedSnapshot}
                onChange={(e) => setSelectedSnapshot(e.target.value)}
                className="w-full text-xs p-2 rounded border border-[#D9D6CF] bg-white font-medium"
              >
                {snapshots.length === 0 ? (
                  <option value="">No existing snapshot — drill will capture a baseline snapshot first</option>
                ) : (
                  snapshots.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.id} — {s.timestamp} ({s.size})
                    </option>
                  ))
                )}
              </select>
            </div>

            {drillResult && (
              <div className={`p-3 border rounded space-y-1 ${
                drillResult.checksumMatched ? 'bg-emerald-50 border-emerald-300 text-emerald-900' : 'bg-amber-50 border-amber-300 text-amber-900'
              }`}>
                <div className="font-bold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {drillResult.auditStatus}
                </div>
                <div className="text-[11px]">
                  Snapshot: <span className="font-mono">{drillResult.snapshotId}</span> • Duration: {drillResult.durationMs}ms • SHA-256: <span className="font-mono break-all">{drillResult.integrityChecksum}</span>
                </div>
              </div>
            )}

            <div className="flex justify-end pt-3 border-t border-[#D9D6CF]">
              <Button
                size="sm"
                variant="primary"
                icon={RotateCcw}
                disabled={isRestoring}
                onClick={handleExecuteRestoreDrill}
              >
                {isRestoring ? 'Executing Live Verification...' : 'Execute Recovery Verification'}
              </Button>
            </div>
          </div>
        )}

        {/* Tab 3: Server Daemon Telemetry */}
        {activeTab === 'daemon' && (
          <div className="space-y-4">
            <div className="p-3 bg-slate-50 border border-[#D9D6CF] rounded space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-sm text-[#06244B] flex items-center gap-1.5">
                  <Server className="w-4 h-4 text-[#A4432B]" />
                  Live Server Backup Engine Status
                </span>
                <span className="bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded text-[10px]">
                  {daemonStatus?.active ? 'ACTIVE' : 'CHECKING'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-[#667085] pt-1">
                <div><strong>Engine:</strong> {daemonStatus?.engine || 'Loading...'}</div>
                <div><strong>Encryption:</strong> {daemonStatus?.encryptionStandard || 'AES-256-GCM'}</div>
                <div><strong>Schedule:</strong> {daemonStatus?.schedule || 'Daily at 02:00 UTC'}</div>
                <div><strong>Next Run:</strong> {daemonStatus?.nextScheduledRun || '—'}</div>
                <div className="sm:col-span-2"><strong>Repository Path:</strong> <span className="font-mono">{daemonStatus?.repository || '—'}</span></div>
              </div>
              {daemonStatus?.liveRecordCounts && (
                <div className="pt-2 border-t border-[#D9D6CF] text-[11px] text-[#06244B]">
                  <strong>Live MySQL Row Counts:</strong>{' '}
                  {Object.entries(daemonStatus.liveRecordCounts).map(([tbl, count]) => `${tbl}: ${count}`).join(' • ')}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-xs text-[#06244B] flex items-center gap-1">
                  <Terminal className="w-3.5 h-3.5 text-[#667085]" /> Server Cron / Systemd Timer Command:
                </span>
                <Button size="sm" variant="outline" icon={hasCopiedCmd ? Check : Copy} onClick={handleCopyCron}>
                  {hasCopiedCmd ? 'Copied!' : 'Copy Script'}
                </Button>
              </div>
              <pre className="p-3 bg-[#06244B] text-amber-200 font-mono text-[11px] rounded overflow-x-auto">
                {cronSetupText}
              </pre>
            </div>
          </div>
        )}

        {/* Tab 4: Tenant Data Export */}
        {activeTab === 'export' && (
          <div className="space-y-4">
            <div className="p-3 bg-[#F5F0E5] border border-[#D9D6CF] rounded text-[#06244B]">
              <div className="flex items-center gap-2 font-bold text-sm">
                <Database className="w-4 h-4 text-[#A4432B]" />
                <span>Live Firm Data Portability Export</span>
              </div>
              <p className="text-[11px] text-[#667085] mt-1">
                Downloads live MySQL client, matter, invoice, trust sub-ledger, and table-count records directly from the server database in structured JSON format.
              </p>
            </div>

            <div className="flex justify-end pt-3 border-t border-[#D9D6CF]">
              <Button
                size="sm"
                variant="primary"
                icon={Download}
                disabled={exporting}
                onClick={handleExportFirmData}
              >
                {exporting ? 'Exporting Live Records...' : 'Download Live Firm Export (.JSON)'}
              </Button>
            </div>
          </div>
        )}

        <div className="p-2.5 bg-slate-50 border border-[#D9D6CF] rounded text-[11px] text-[#667085] flex items-center justify-between">
          <span>
            <strong>Utah RPC 1.6 Backup Ledger:</strong> Live snapshot manifests stored on backend host.
          </span>
          <Button size="sm" variant="outline" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Modal>
  );
}

