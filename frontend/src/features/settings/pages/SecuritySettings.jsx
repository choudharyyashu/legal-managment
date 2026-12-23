import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  HardDrive,
  Smartphone,
  Sparkles,
  Database,
  RotateCcw,
  Download,
  Check
} from 'lucide-react';
import { PageHeader } from '../../../components/shared/PageHeader';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { usePermissions } from '../../../hooks/usePermissions';
import { MfaSetupModal } from '../components/MfaSetupModal';
import { BackupRestoreModal } from '../components/BackupRestoreModal';
import { backupService } from '../../../services/backupService';
import { apiClient } from '../../../services/apiClient';

const DEFAULT_SECURITY = {
  mfaRequired: false,
  sessionTimeout: '30',
  ipRestricted: false,
};

export function SecuritySettings() {
  const { addToast } = useToast();
  const permissions = usePermissions();

  const [policy, setPolicy] = useState(DEFAULT_SECURITY);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [loadError, setLoadError] = useState('');

  const setMfaRequired = (val) => setPolicy(prev => ({ ...prev, mfaRequired: val }));
  const sessionTimeout = policy.sessionTimeout;
  const setSessionTimeout = (val) => setPolicy(prev => ({ ...prev, sessionTimeout: typeof val === 'function' ? val(prev.sessionTimeout) : val }));
  const ipRestricted = policy.ipRestricted;
  const setIpRestricted = (val) => setPolicy(prev => ({ ...prev, ipRestricted: typeof val === 'function' ? val(prev.ipRestricted) : val }));

  const [isMfaModalOpen, setIsMfaModalOpen] = useState(false);
  const [isBackupModalOpen, setIsBackupModalOpen] = useState(false);

  const [backupStatus, setBackupStatus] = useState(null);
  const [isDrillRunning, setIsDrillRunning] = useState(false);
  const [drillResult, setDrillResult] = useState(null);

  const loadSettingsAndBackupStatus = useCallback(async () => {
    setLoadError('');
    try {
      const [secRes, bkRes] = await Promise.allSettled([
        apiClient.get('/settings/security'),
        backupService.getStatus(),
      ]);
      if (secRes.status === 'fulfilled' && secRes.value?.data) {
        setPolicy({ ...DEFAULT_SECURITY, ...secRes.value.data });
      } else if (secRes.status === 'rejected') {
        const msg = secRes.reason?.message || 'Failed to load security policy from backend.';
        setLoadError(msg);
      }
      if (bkRes.status === 'fulfilled' && bkRes.value) {
        setBackupStatus(bkRes.value);
      }
    } catch (err) {
      setLoadError(err?.message || 'Failed to load security & backup settings.');
    }
  }, []);

  useEffect(() => {
    loadSettingsAndBackupStatus();
  }, [loadSettingsAndBackupStatus]);

  const handleRunDrill = async () => {
    setIsDrillRunning(true);
    setDrillResult(null);
    try {
      const result = await backupService.runTestRestore();
      setDrillResult(result);
      await loadSettingsAndBackupStatus();
      addToast(`Live backup verification passed (${result?.recordsVerified ?? 0} MySQL records checked in ${result?.durationMs ?? 0}ms).`, 'success');
    } catch (err) {
      addToast(err?.response?.data?.error?.message || err?.message || 'Backup verification failed.', 'error');
    } finally {
      setIsDrillRunning(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!permissions.canEditSettings) {
      addToast('Super Admin authorization required to modify firm security policy.', 'error');
      return;
    }
    setSavingPolicy(true);
    try {
      const res = await apiClient.put('/settings/security', policy);
      if (res?.data) {
        setPolicy({ ...DEFAULT_SECURITY, ...res.data });
      }
      addToast('Firm security policy saved to encrypted server store and audit log.', 'success');
    } catch (err) {
      addToast(err?.response?.data?.error?.message || err?.message || 'Failed to save security policy.', 'error');
    } finally {
      setSavingPolicy(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Security &amp; Data Governance"
        subtitle="Confidentiality controls, session timeout policies, and Utah Rule of Professional Conduct 1.6 compliance."
        breadcrumbs={[{ label: 'Reports & Settings', to: '/settings/users' }, { label: 'Security' }]}
        actions={
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              icon={Smartphone}
              onClick={() => setIsMfaModalOpen(true)}
            >
              Configure MFA (SBO-02)
            </Button>
            <Button
              size="sm"
              variant="primary"
              icon={HardDrive}
              onClick={() => setIsBackupModalOpen(true)}
              className="bg-[#A4432B] hover:bg-[#8B3824]"
            >
              Backups &amp; Disaster Recovery
            </Button>
          </div>
        }
      />

      {/* Automated Backup Schedule & Disaster Recovery Architecture Card (Requirement 8) */}
      {loadError && (
        <div className="p-3 rounded-lg border border-red-300 bg-red-50 text-xs text-red-900 flex items-center justify-between gap-2">
          <span><strong>Security Settings Load Error:</strong> {loadError}</span>
          <Button size="sm" variant="outline" onClick={loadSettingsAndBackupStatus}>Retry</Button>
        </div>
      )}
      <div className="bg-white p-6 rounded-xl border border-[#D9D6CF] shadow-sm space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D9D6CF] pb-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-[#06244B] text-amber-300 rounded-lg shrink-0">
              <Database className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-serif font-bold text-base text-[#06244B]">
                  Automated Restic Daily Backups &amp; Disaster Recovery Architecture
                </h3>
                <span className="text-[10px] font-bold font-mono bg-emerald-100 text-emerald-800 border border-emerald-300 px-2 py-0.5 rounded">
                  RPO: 24h • RTO: &lt;4h
                </span>
              </div>
              <p className="text-xs text-[#667085] mt-0.5">
                Restic AES-256-GCM encrypted snapshots, automated server cron daemon (02:00 UTC), and point-in-time recovery for Utah RPC 1.6 compliance.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              icon={RotateCcw}
              onClick={handleRunDrill}
              disabled={isDrillRunning}
              className="text-xs font-semibold text-[#06244B]"
            >
              {isDrillRunning ? 'Executing Drill...' : 'Run Restore Dry-Run Drill'}
            </Button>
            <Button
              size="sm"
              variant="outline"
              icon={Download}
              onClick={() => setIsBackupModalOpen(true)}
              className="text-xs"
            >
              Snapshot Ledger
            </Button>
          </div>
        </div>

        {/* 4 Live Architecture KPI Cards */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
          <div className="p-3.5 bg-slate-50 border border-[#D9D6CF] rounded-lg space-y-1">
            <span className="text-[10px] uppercase font-bold text-[#667085] block flex items-center justify-between">
              <span>Last Snapshot</span>
              <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
            </span>
            <div className="font-bold text-sm text-[#06244B]">
              {backupStatus?.lastSnapshot?.timestamp || 'No snapshot yet'}
            </div>
            <div className="text-[11px] text-emerald-700 font-semibold flex items-center gap-1">
              <Check className="w-3 h-3" /> {backupStatus?.lastSnapshot ? `${backupStatus.lastSnapshot.size} • ${backupStatus.totalSnapshots} stored` : 'Click Snapshot Ledger to create'}
            </div>
          </div>

          <div className="p-3.5 bg-slate-50 border border-[#D9D6CF] rounded-lg space-y-1">
            <span className="text-[10px] uppercase font-bold text-[#667085] block">Backup Cadence</span>
            <div className="font-bold text-sm text-[#06244B]">{backupStatus?.schedule || 'Daily at 02:00 UTC'}</div>
            <div className="text-[11px] text-[#667085]">Next scheduled: {backupStatus?.nextScheduledRun || 'Checking...'}</div>
          </div>

          <div className="p-3.5 bg-slate-50 border border-[#D9D6CF] rounded-lg space-y-1">
            <span className="text-[10px] uppercase font-bold text-[#667085] block">Verification Method</span>
            <div className="font-bold text-sm text-[#06244B]">AES-256-GCM / SHA-256</div>
            <div className="text-[11px] text-[#667085]">Live manifest + vault checksum verification</div>
          </div>

          <div className="p-3.5 bg-slate-50 border border-[#D9D6CF] rounded-lg space-y-1">
            <span className="text-[10px] uppercase font-bold text-[#667085] block">Recovery SLA Target</span>
            <div className="font-bold text-sm text-[#06244B]">RPO: {backupStatus?.rpoHours ?? 24}h • RTO: &lt; 4h</div>
            <div className="text-[11px] text-emerald-700 font-semibold">
              {drillResult ? `Last Live Check: ${drillResult.durationMs}ms (${drillResult.recordsVerified} records)` : 'Run verification to measure live DB timing'}
            </div>
          </div>
        </div>

        {(isDrillRunning || drillResult) && (
          <div className="p-4 bg-slate-50 border border-[#06244B]/20 rounded-lg space-y-2 text-xs">
            <div className="flex items-center justify-between font-bold text-[#06244B]">
              <span className="flex items-center gap-1.5">
                <RotateCcw className={`w-3.5 h-3.5 text-[#A4432B] ${isDrillRunning ? 'animate-spin' : ''}`} />
                Live Backup &amp; Database Integrity Verification:
              </span>
              {drillResult && (
                <span className={`font-bold px-2 py-0.5 rounded border ${drillResult.checksumMatched ? 'text-emerald-800 bg-emerald-100 border-emerald-300' : 'text-amber-800 bg-amber-100 border-amber-300'}`}>
                  {drillResult.auditStatus}
                </span>
              )}
            </div>
            {drillResult && (
              <div className="text-[11px] text-[#667085] font-mono break-all">
                Snapshot: {drillResult.snapshotId} | Records Verified: {drillResult.recordsVerified} | SHA-256: {drillResult.integrityChecksum}
              </div>
            )}
          </div>
        )}
      </div>

      <form onSubmit={handleSave} className="bg-white p-6 rounded-xl border border-[#D9D6CF] shadow-sm space-y-6">
        <div className="border-b border-[#D9D6CF]/60 pb-4">
          <h3 className="font-serif font-bold text-base text-[#06244B]">
            Authentication &amp; Session Policies (SBO-01, SBO-02, SBO-03)
          </h3>
          <p className="text-xs text-[#667085] mt-0.5">Enforce firm-wide standards for law firm workstations and mobile portal devices.</p>
        </div>

        <div className="space-y-4 text-xs">
          <div className="flex items-center justify-between p-3.5 rounded-lg bg-[#F5F0E5]/60 border border-[#D9D6CF]">
            <div>
              <span className="font-bold text-[#06244B] block text-sm">Two-Factor Authentication (2FA / MFA - TOTP)</span>
              <span className="text-[#667085]">Require an authenticator app for all attorney and staff accounts. When you turn this on, everybody without one is signed out and sets it up at the next sign-in. Set up your own first.</span>
            </div>
            <div className="flex items-center gap-3">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setIsMfaModalOpen(true)}
                className="text-[11px] py-1 bg-white text-[#06244B]"
              >
                Enroll TOTP Key
              </Button>
              <input
                type="checkbox"
                aria-label="Require an authenticator app for all staff accounts"
                checked={policy.mfaRequired}
                onChange={(e) => setMfaRequired(e.target.checked)}
                className="w-4 h-4 rounded text-[#A4432B] focus:ring-[#A4432B] cursor-pointer"
              />
            </div>
          </div>

          <div className="flex items-center justify-between p-3.5 rounded-lg bg-[#F5F0E5]/60 border border-[#D9D6CF]">
            <div>
              <span className="font-bold text-[#06244B] block text-sm">Inactivity Session Timeout</span>
              <span className="text-[#667085]">Automatically lock unattended workstations to prevent unauthorized client record disclosure.</span>
            </div>
            <select
              value={sessionTimeout}
              onChange={(e) => setSessionTimeout(e.target.value)}
              className="p-1.5 rounded border border-[#D9D6CF] bg-white text-xs font-semibold text-[#06244B]"
            >
              <option value="15">15 Minutes</option>
              <option value="30">30 Minutes (Recommended)</option>
              <option value="60">60 Minutes</option>
            </select>
          </div>

          <div className="flex items-center justify-between p-3.5 rounded-lg bg-[#F5F0E5]/60 border border-[#D9D6CF]">
            <div>
              <span className="font-bold text-[#06244B] block text-sm">IP Range Restrictions</span>
              <span className="text-[#667085]">Restrict General Ledger &amp; IOLTA financial accounting export authorizations to firm office VPN ranges.</span>
            </div>
            <input
              type="checkbox"
              checked={ipRestricted}
              onChange={(e) => setIpRestricted(e.target.checked)}
              className="w-4 h-4 rounded text-[#A4432B] focus:ring-[#A4432B] cursor-pointer"
            />
          </div>
        </div>

        {/* AI & Cloud Provider Policy Guidance Card (SBO-12) */}
        <div className="p-4 bg-slate-50 rounded-lg border border-[#D9D6CF] space-y-2">
          <div className="flex items-center gap-2 text-[#06244B] font-bold text-sm">
            <Sparkles className="w-4 h-4 text-[#A4432B]" />
            <span>External AI &amp; Cloud Provider Policy Guidance (SBO-12)</span>
          </div>
          <p className="text-xs text-[#202A35] leading-relaxed">
            Before connecting external AI tools, supervising counsel should confirm written vendor terms aligned with <strong>Utah RPC 1.6 (Confidentiality)</strong> and <strong>ABA Formal Opinion 512</strong>:
          </p>
          <ul className="text-xs text-[#667085] space-y-1 list-disc list-inside">
            <li><strong>No Public Model Training:</strong> Confirm enterprise opt-out so client communications and case files are not used to train public models.</li>
            <li><strong>Zero/Controlled Retention:</strong> Verify API data-retention and logging terms directly with your configured AI vendor.</li>
            <li><strong>Firm Ownership:</strong> Confirm intellectual property and client confidentiality provisions in third-party service agreements.</li>
          </ul>
        </div>

        {/* Compliance Scope Notice */}
        <div className="p-4 bg-[#06244B] text-slate-100 rounded-lg border border-[#0B356D] text-xs flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-amber-300 flex-shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-white">Utah RPC 1.6 &amp; ABA Formal Opinion 477R Reference</p>
            <p className="text-slate-200 mt-0.5 leading-relaxed">
              These controls support firm security governance; actual ethical and regulatory compliance depends on your hosting environment, access administration, and executed vendor agreements.
            </p>
          </div>
        </div>

        <div className="flex justify-end pt-3 border-t border-[#D9D6CF]">
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={!permissions.canEditSettings || savingPolicy}
            className="bg-[#A4432B] hover:bg-[#8B3824]"
          >
            {savingPolicy ? 'Saving...' : 'Save Security Controls'}
          </Button>
        </div>
      </form>

      {/* MFA Modal */}
      <MfaSetupModal
        isOpen={isMfaModalOpen}
        onClose={() => setIsMfaModalOpen(false)}
      />

      {/* Backup & Disaster Recovery Modal */}
      <BackupRestoreModal
        isOpen={isBackupModalOpen}
        onClose={() => setIsBackupModalOpen(false)}
      />
    </div>
  );
}
