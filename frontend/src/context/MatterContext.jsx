import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { matterService } from '../services/matterService';
import { intakeService } from '../services/intakeService';
import { useAuth } from '../hooks/useAuth';
import { normalizePracticeAreaId } from '../data/practiceAreas';

const MatterContext = createContext();

const ACTIVE_MATTER_STORAGE_KEY = 'hb_active_matter_id';

const normalizeMatter = (m) => ({
  ...m,
  id: m.id,
  matterNumber: m.matterNumber || m.id,
  title: m.title,
  clientName: m.client?.name || m.clientName || 'Client',
  clientId: m.clientId,
  practiceAreaId: normalizePracticeAreaId(m.practiceAreaId) || m.practiceAreaId,
  practiceAreaName: m.practiceArea?.name || m.practiceAreaName || 'Practice Area',
  responsibleAttorneyName: m.responsibleAttorney?.name || m.responsibleAttorneyName || 'Unassigned',
  assignedStaffNames: m.staffAssignments?.map((s) => s.user?.name).filter(Boolean) || m.assignedStaffNames || [],
  assignedStaffIds: m.staffAssignments?.map((s) => s.userId).filter(Boolean) || m.assignedStaffIds || [],
  status: m.status || 'Active',
  billingType: m.billingType || 'Hourly',
  hourlyRate: m.hourlyRate !== null && m.hourlyRate !== undefined ? Number(m.hourlyRate) : 0,
  flatFeeAmount: m.flatFeeAmount !== null && m.flatFeeAmount !== undefined ? Number(m.flatFeeAmount) : 0,
  contingencyPercentage:
    m.contingencyPercentage !== null && m.contingencyPercentage !== undefined ? Number(m.contingencyPercentage) : 0,
  budget: m.budget ? Number(m.budget) : 0,
  totalBilled: m.totalBilled ? Number(m.totalBilled) : 0,
  unbilledHours: m.unbilledHours ? Number(m.unbilledHours) : 0,
  openDate: m.openDate ? new Date(m.openDate).toISOString().split('T')[0] : '',
  isEthicalWallEnabled: Boolean(m.isEthicalWallEnabled),
  ethicalWallExcludedRole: m.ethicalWallExcludedRole || null,
});

// The server lists what is still open on a matter before it closes it. The person decides whether to close it anyway.
const withClosingConfirmation = async (save) => {
  try {
    return await save({});
  } catch (err) {
    if (err?.code !== 'MATTER_HAS_OPEN_ITEMS') throw err;
    if (!window.confirm(`${err.message}\n\nClose this matter anyway?`)) throw new Error('The matter was not closed.');
    return save({ confirmOpenItems: true });
  }
};

export function MatterProvider({ children }) {
  const { isAuthenticated, currentUser } = useAuth();
  const [matters, setMatters] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Active persistent matter context state
  const [activeMatterId, setActiveMatterId] = useState(() => {
    try {
      if (typeof window !== 'undefined') {
        const urlParams = new URLSearchParams(window.location.search);
        const urlMatterId = urlParams.get('matterId');
        if (urlMatterId) return urlMatterId;
        return sessionStorage.getItem(ACTIVE_MATTER_STORAGE_KEY) || null;
      }
    } catch {
      // Fallback
    }
    return null;
  });

  // Verify whether the currently authenticated user is locked out by Utah RPC 1.10 Ethical Wall
  const isEthicalWallRestricted = useCallback((matter) => {
    if (!matter || !currentUser || !matter.isEthicalWallEnabled || currentUser.role === 'super_admin') return false;
    const excluded = String(matter.ethicalWallExcludedRole || '').toLowerCase();
    const role = String(currentUser.role || '').toLowerCase();
    if (!excluded) return false;
    if (excluded === role) return true;
    if (excluded.includes('paralegal') && role === 'paralegal') return true;
    if (excluded.includes('non-assigned') || excluded.includes('attorney')) {
      return matter.responsibleAttorneyId !== currentUser.id;
    }
    return false;
  }, [currentUser]);

  const refreshMatters = useCallback(async (params = {}) => {
    if (!isAuthenticated) return;
    setLoading(true);
    setError(null);
    try {
      const data = await matterService.getMatters({ limit: 100, ...params });
      const rawMatters = Array.isArray(data?.matters) ? data.matters : [];
      const normalized = rawMatters.map(normalizeMatter);
      setMatters(normalized);
      try {
        localStorage.setItem('hb_cached_matters', JSON.stringify(normalized));
      } catch {}
    } catch (err) {
      console.warn('Failed to load matters from API:', err?.message);
      setError(err?.message || 'Failed to load matters');
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated) {
      refreshMatters();
    } else {
      setMatters([]);
      setActiveMatterId(null);
      try {
        sessionStorage.removeItem(ACTIVE_MATTER_STORAGE_KEY);
        localStorage.removeItem('hb_cached_matters');
      } catch {}
    }
  }, [isAuthenticated, refreshMatters]);

  // Resolve active matter object from list
  const activeMatter = useMemo(() => {
    if (!activeMatterId || matters.length === 0) return null;
    const match = matters.find((m) => m.id === activeMatterId || m.matterNumber === activeMatterId);
    if (!match) return null;
    if (isEthicalWallRestricted(match)) return null;
    return match;
  }, [activeMatterId, matters, isEthicalWallRestricted]);

  // Validate activeMatterId persistence against loaded matters list
  useEffect(() => {
    if (activeMatterId && matters.length > 0) {
      const match = matters.find((m) => m.id === activeMatterId || m.matterNumber === activeMatterId);
      if (!match || isEthicalWallRestricted(match)) {
        // Clear invalid or ethically walled matter from session
        setActiveMatterId(null);
        try {
          sessionStorage.removeItem(ACTIVE_MATTER_STORAGE_KEY);
        } catch {}
      }
    }
  }, [activeMatterId, matters, isEthicalWallRestricted]);

  // Explicitly select an active matter
  const setActiveMatter = useCallback((matterOrId) => {
    if (!matterOrId) {
      setActiveMatterId(null);
      try {
        sessionStorage.removeItem(ACTIVE_MATTER_STORAGE_KEY);
        localStorage.removeItem('hb_cached_matters');
      } catch {}
      return;
    }

    const id = typeof matterOrId === 'object' ? (matterOrId.id || matterOrId.matterNumber) : matterOrId;
    const candidate = matters.find((m) => m.id === id || m.matterNumber === id) || (typeof matterOrId === 'object' ? matterOrId : null);

    if (candidate && isEthicalWallRestricted(candidate)) {
      console.warn(`[Ethical Wall Alert - Utah RPC 1.10] Access to matter ${id} is restricted for role: ${currentUser?.role}`);
      return false;
    }

    setActiveMatterId(id);
    try {
      sessionStorage.setItem(ACTIVE_MATTER_STORAGE_KEY, id);
    } catch {}
    return true;
  }, [matters, isEthicalWallRestricted, currentUser?.role]);

  // Clear active context back to firm-wide All-Matters Mode
  const clearActiveMatter = useCallback(() => {
    setActiveMatterId(null);
    try {
      sessionStorage.removeItem(ACTIVE_MATTER_STORAGE_KEY);
    } catch {}
  }, []);

  // Derive client metadata associated with the active matter
  const activeClient = useMemo(() => {
    if (!activeMatter) return null;
    return {
      id: activeMatter.clientId,
      name: activeMatter.clientName,
    };
  }, [activeMatter]);

  const addMatter = async (matterData) => {
    const payload = {
      title: matterData.title,
      clientId: matterData.clientId,
      practiceAreaId: normalizePracticeAreaId(matterData.practiceAreaId) || matterData.practiceAreaId,
      responsibleAttorneyId: matterData.responsibleAttorneyId,
      assignedStaffId: matterData.assignedStaffId || null,
      status: matterData.status || 'Active',
      billingType: matterData.billingType || 'Hourly',
      hourlyRate:
        matterData.billingType === 'Hourly' && matterData.hourlyRate !== '' && matterData.hourlyRate !== null && matterData.hourlyRate !== undefined
          ? Number(matterData.hourlyRate)
          : null,
      flatFeeAmount:
        matterData.billingType === 'Flat Fee' && matterData.flatFeeAmount !== '' && matterData.flatFeeAmount !== null && matterData.flatFeeAmount !== undefined
          ? Number(matterData.flatFeeAmount)
          : null,
      contingencyPercentage:
        matterData.billingType === 'Contingency' &&
        matterData.contingencyPercentage !== '' &&
        matterData.contingencyPercentage !== null &&
        matterData.contingencyPercentage !== undefined
          ? Number(matterData.contingencyPercentage)
          : null,
      budget: matterData.budget ? Number(matterData.budget) : 0,
      courtName: matterData.courtName || null,
      judge: matterData.judge || null,
      caseDocketNumber: matterData.caseDocketNumber || null,
      nextCourtDate: matterData.nextCourtDate || null,
      statuteOfLimitations: matterData.statuteOfLimitations || null,
      description: matterData.description || null,
      isEthicalWallEnabled: Boolean(matterData.isEthicalWallEnabled),
      ethicalWallExcludedRole: matterData.ethicalWallExcludedRole || null,
    };

    const created = await matterService.createMatter(payload);
    const normalized = normalizeMatter(created);
    setMatters((prev) => [normalized, ...prev.filter((m) => m.id !== normalized.id)]);
    return normalized;
  };

  const convertIntakeToMatter = async (intakeId, matterData) => {
    const payload = {
      clientId: matterData.clientId || undefined,
      responsibleAttorneyId: matterData.responsibleAttorneyId,
      assignedStaffId: matterData.assignedStaffId || null,
      title: matterData.title || undefined,
      practiceAreaId: normalizePracticeAreaId(matterData.practiceAreaId) || matterData.practiceAreaId || undefined,
      status: matterData.status || 'Active',
      billingType: matterData.billingType || 'Hourly',
      hourlyRate:
        matterData.billingType === 'Hourly' && matterData.hourlyRate !== '' && matterData.hourlyRate !== null && matterData.hourlyRate !== undefined
          ? Number(matterData.hourlyRate)
          : undefined,
      flatFeeAmount:
        matterData.billingType === 'Flat Fee' && matterData.flatFeeAmount !== '' && matterData.flatFeeAmount !== null && matterData.flatFeeAmount !== undefined
          ? Number(matterData.flatFeeAmount)
          : undefined,
      contingencyPercentage:
        matterData.billingType === 'Contingency' &&
        matterData.contingencyPercentage !== '' &&
        matterData.contingencyPercentage !== null &&
        matterData.contingencyPercentage !== undefined
          ? Number(matterData.contingencyPercentage)
          : undefined,
      budget: matterData.budget ? Number(matterData.budget) : 0,
      courtName: matterData.courtName ?? null,
      judge: matterData.judge ?? null,
      caseDocketNumber: matterData.caseDocketNumber ?? null,
      nextCourtDate: matterData.nextCourtDate ?? null,
      statuteOfLimitations: matterData.statuteOfLimitations ?? null,
      description: matterData.description ?? null,
      isEthicalWallEnabled: Boolean(matterData.isEthicalWallEnabled),
      ethicalWallExcludedRole: matterData.ethicalWallExcludedRole || null,
    };

    const result = await intakeService.convertToMatter(intakeId, payload);
    if (result?.matter) {
      const normalized = normalizeMatter(result.matter);
      setMatters((prev) => [normalized, ...prev.filter((m) => m.id !== normalized.id)]);
      return { ...result, matter: normalized };
    }
    return result;
  };

  const updateMatter = async (id, updatedFields) => {
    try {
      const updated = await withClosingConfirmation((extra) => matterService.updateMatter(id, { ...updatedFields, ...extra }));
      const normalized = normalizeMatter(updated);
      setMatters((prev) => prev.map((m) => (m.id === id || m.matterNumber === id ? { ...m, ...normalized } : m)));
      return normalized;
    } catch (err) {
      throw err;
    }
  };

  const updateMatterStatus = async (id, status, currentStageId = null, options = {}) => {
    try {
      const updated = await withClosingConfirmation((extra) => matterService.updateMatterStatus(id, status, currentStageId, { ...options, ...extra }));
      const normalized = normalizeMatter(updated);
      setMatters((prev) => prev.map((m) => (m.id === id || m.matterNumber === id ? { ...m, ...normalized } : m)));
      return normalized;
    } catch (err) {
      throw err;
    }
  };

  const getMatter = (id) =>
    matters.find((m) => m.id === id || m.matterNumber === id);

  const getMattersByClient = (clientId) =>
    matters.filter((m) => m.clientId === clientId);

  return (
    <MatterContext.Provider
      value={{
        matters,
        loading,
        error,
        activeMatter,
        activeMatterId,
        activeClient,
        setActiveMatter,
        clearActiveMatter,
        refreshMatters,
        addMatter,
        convertIntakeToMatter,
        updateMatter,
        updateMatterStatus,
        getMatter,
        getMattersByClient,
      }}
    >
      {children}
    </MatterContext.Provider>
  );
}

export const useMatters = () => {
  const context = useContext(MatterContext);
  if (!context) throw new Error('useMatters must be used within MatterProvider');
  return context;
};
