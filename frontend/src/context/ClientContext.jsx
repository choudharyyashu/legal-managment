import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { clientService } from '../services/clientService';
import { intakeService } from '../services/intakeService';
import { useAuth } from '../hooks/useAuth';

const ClientContext = createContext();

export function ClientProvider({ children }) {
  const { isAuthenticated } = useAuth();
  const [clients, setClients] = useState([]);
  const [intakes, setIntakes] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Normalizes a backend client object to ensure compatibility with all UI components
  const normalizeClient = (c) => ({
    ...c,
    id: c.id,
    clientNumber: c.clientNumber || c.id,
    type: c.clientType || c.type || 'Individual',
    assignedAttorneyName: c.assignedAttorney?.name || c.assignedAttorneyName || 'Unassigned',
    totalMatters: c._count?.matters !== undefined ? c._count.matters : (c.totalMatters || 0),
    outstandingBalance: c.outstandingBalance || 0,
    createdAt: c.createdAt ? new Date(c.createdAt).toISOString().split('T')[0] : '',
  });

  // Normalizes an intake object
  const normalizeIntake = (i) => ({
    ...i,
    id: i.id,
    intakeNumber: i.intakeNumber || i.id,
    clientName:
      i.prospectiveClient ||
      i.client?.name ||
      i.clientName ||
      i.contactPerson ||
      i.contactName ||
      'Prospective Client',
    contactName:
      i.contactPerson ||
      i.contactName ||
      i.prospectiveClient ||
      'Prospective Client',
    practiceAreaName: i.practiceArea?.name || i.practiceAreaName || 'General',
    conflictStatus: i.conflictStatus || 'Not Started',
    reviewedBy: i.reviewedByName || i.reviewedBy || null,
    reviewedAt: i.reviewedAt || null,
    convertedToClient: Boolean(i.convertedToClient),
    convertedClientId: i.convertedClientId || null,
    convertedMatterId: i.convertedMatterId || null,
    createdAt: i.createdAt ? new Date(i.createdAt).toISOString().split('T')[0] : '',
  });

  const refreshClients = useCallback(async (params = {}) => {
    if (!isAuthenticated) return;
    setLoading(true);
    setError(null);
    try {
      const data = await clientService.getClients({ limit: 100, ...params });
      const rawClients = Array.isArray(data?.clients) ? data.clients : [];
      const normalized = rawClients.map(normalizeClient);
      setClients(normalized);
      try {
        localStorage.setItem('hb_cached_clients', JSON.stringify(normalized));
      } catch {}
    } catch (err) {
      console.warn('Failed to load clients from API:', err?.message);
      setError(err?.message || 'Failed to load clients');
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  const refreshIntakes = useCallback(async (params = {}) => {
    if (!isAuthenticated) return;
    try {
      const data = await intakeService.getIntakes({ limit: 100, ...params });
      const rawIntakes = Array.isArray(data?.intakes)
        ? data.intakes
        : Array.isArray(data)
        ? data
        : [];
      setIntakes(rawIntakes.map(normalizeIntake));
    } catch (err) {
      console.warn('Failed to load intakes from API:', err?.message);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated) {
      refreshClients();
      refreshIntakes();
    } else {
      setClients([]);
      setIntakes([]);
    }
  }, [isAuthenticated, refreshClients, refreshIntakes]);

  const addClient = async (newClientData) => {
    try {
      const payload = {
        name: newClientData.name,
        clientType: newClientData.type || newClientData.clientType || 'Organization',
        email: newClientData.email,
        phone: newClientData.phone,
        address: newClientData.address || null,
        primaryContact: newClientData.primaryContact || null,
        assignedAttorneyId: newClientData.assignedAttorneyId || null,
        status: newClientData.status || 'Active',
        portalAccessEnabled: Boolean(newClientData.portalAccessEnabled),
        notes: newClientData.notes || null,
      };

      const created = await clientService.createClient(payload);
      const normalized = normalizeClient(created);
      setClients((prev) => [normalized, ...prev.filter((c) => c.id !== normalized.id)]);
      return normalized;
    } catch (err) {
      throw err;
    }
  };

  const updateClient = async (id, updatedFields) => {
    try {
      const updated = await clientService.updateClient(id, updatedFields);
      const normalized = normalizeClient(updated);
      setClients((prev) => prev.map((c) => (c.id === id || c.clientNumber === id ? normalized : c)));
      return normalized;
    } catch (err) {
      throw err;
    }
  };

  const getClient = (id) =>
    clients.find((c) => c.id === id || c.clientNumber === id);

  const addIntake = async (intakeData) => {
    try {
      const created = await intakeService.createIntake(intakeData);
      const normalized = normalizeIntake(created);
      setIntakes((prev) => [normalized, ...prev]);
      return normalized;
    } catch (err) {
      throw err;
    }
  };

  const updateIntake = async (id, intakeData) => {
    try {
      const updated = await intakeService.updateIntake(id, intakeData);
      const normalized = normalizeIntake(updated);
      setIntakes((prev) =>
        prev.map((i) => (i.id === id || i.intakeNumber === id || i.id === normalized.id ? normalized : i))
      );
      return normalized;
    } catch (err) {
      throw err;
    }
  };

  const updateConflictCheck = async (id, status, reviewerName, notes) => {
    const payload = {
      status: status || 'Review Completed',
      notes: notes || `Utah RPC 1.7 Conflict review completed by ${reviewerName || 'Counsel'}.`,
    };
    const result = await intakeService.clearConflict(id, payload);
    if (result?.intake) {
      const normalized = normalizeIntake(result.intake);
      setIntakes((prev) =>
        prev.map((i) => (i.id === id || i.intakeNumber === id || i.id === normalized.id ? normalized : i))
      );
    } else {
      await refreshIntakes();
    }
    return result;
  };

  const applyIntakeUpdate = useCallback((updatedIntake) => {
    if (!updatedIntake?.id) return;
    const normalized = normalizeIntake(updatedIntake);
    setIntakes((prev) => {
      const exists = prev.some(
        (i) => i.id === normalized.id || i.intakeNumber === normalized.intakeNumber || i.id === updatedIntake.id
      );
      if (!exists) return prev;
      return prev.map((i) =>
        i.id === normalized.id || i.intakeNumber === normalized.intakeNumber || i.id === updatedIntake.id
          ? { ...i, ...normalized }
          : i
      );
    });
  }, []);

  const convertIntakeToClient = async (intakeId, data = {}) => {
    const result = await intakeService.convertToClient(intakeId, data);
    if (result?.client) {
      const normalized = normalizeClient(result.client);
      setClients((prev) => [normalized, ...prev.filter((c) => c.id !== normalized.id)]);
    }
    // The conversion response already contains the updated intake -> targeted update instead of full re-fetch
    if (result?.intake) {
      applyIntakeUpdate(result.intake);
    }
    return result;
  };

  const convertIntakeToMatter = async (intakeId, data = {}) => {
    const result = await intakeService.convertToMatter(intakeId, data);
    if (result?.intake) {
      applyIntakeUpdate(result.intake);
    }
    return result;
  };

  const linkIntakeConversion = async (intakeId, data = {}) => {
    const result = await intakeService.linkConversion(intakeId, data);
    applyIntakeUpdate(result?.updatedRecord || result?.intake);
    return result;
  };

  return (
    <ClientContext.Provider
      value={{
        clients,
        loading,
        error,
        refreshClients,
        addClient,
        updateClient,
        getClient,
        intakes,
        refreshIntakes,
        applyIntakeUpdate,
        addIntake,
        updateIntake,
        updateConflictCheck,
        convertIntakeToClient,
        convertIntakeToMatter,
        linkIntakeConversion,
      }}
    >
      {children}
    </ClientContext.Provider>
  );
}

export const useClients = () => {
  const context = useContext(ClientContext);
  if (!context) throw new Error('useClients must be used within ClientProvider');
  return context;
};
