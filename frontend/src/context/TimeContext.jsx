import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { timeService } from '../services/timeService';
import { expenseService } from '../services/expenseService';
import { billingService } from '../services/billingService';
import { trustService } from '../services/trustService';
import { useAuth } from '../hooks/useAuth';

const TimeContext = createContext();

export function TimeProvider({ children }) {
  const { isAuthenticated, currentUser } = useAuth();
  const [timeEntries, setTimeEntries] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [payments, setPayments] = useState([]);
  const [cosmoLexExports, setCosmoLexExports] = useState([]);
  const [reviewSlots, setReviewSlots] = useState([]);
  const [loading, setLoading] = useState(false);

  const canViewInvoices =
    currentUser?.role === 'super_admin' ||
    Boolean(currentUser?.permissions?.includes('billing:view')) ||
    currentUser?.role === 'billing' ||
    currentUser?.role === 'supervisor';

  const normalizeTimeEntry = (t) => {
    const hours = Number(t.hours) || 0;
    const rate = Number(t.rate) || 0;
    const amount = Number((hours * rate).toFixed(2));
    return {
      ...t,
      id: t.id,
      hours,
      rate,
      amount,
      matterId: t.matterId,
      matterName: t.matter?.title || t.matterName || 'Matter',
      userName: t.user?.name || t.userName || 'Staff Member',
      activityType: t.activityType || 'Legal Analysis',
      description: t.description || '',
      date: t.date ? new Date(t.date).toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
      isBillable: t.isBillable !== false,
      status: t.status || 'Submitted',
      reviewComment: t.rejectionComment || t.reviewComment || null,
      exportedToCosmoLex: Boolean(t.isExported || t.exportedToCosmoLex),
    };
  };

  const normalizeExpense = (e) => ({
    ...e,
    id: e.id,
    amount: Number(e.amount) || 0,
    matterId: e.matterId,
    matterName: e.matter?.title || e.matterTitle || e.matterName || 'Matter',
    matterTitle: e.matter?.title || e.matterTitle || e.matterName || 'Matter',
    clientName: e.matter?.client?.name || e.clientName || 'Client',
    category: e.category || 'Other',
    description: e.vendorName ? `${e.category || 'Expense'} — ${e.vendorName}` : (e.description || e.category || ''),
    vendorName: e.vendorName || '',
    date: e.date ? new Date(e.date).toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
    isBillable: e.isBillable !== false,
    status: e.status || 'Unbilled',
  });

  const normalizeInvoice = (i) => ({
    ...i,
    id: i.id,
    invoiceNumber: i.invoiceNumber || i.id,
    clientId: i.clientId,
    clientName: i.client?.name || i.clientName || 'Client',
    matterId: i.matterId,
    matterName: i.matter?.title || i.matterName || 'Matter',
    totalAmount: Number(i.totalAmount) || 0,
    paidAmount: Number(i.paidAmount) || 0,
    balanceDue: Number(i.balanceDue) || 0,
    status: i.status || 'Draft',
    issueDate: i.issueDate ? new Date(i.issueDate).toISOString().split('T')[0] : '',
    dueDate: i.dueDate ? new Date(i.dueDate).toISOString().split('T')[0] : '',
  });

  const normalizePayment = (p) => ({
    id: p.id,
    paymentReference: p.paymentReference,
    invoiceId: p.invoiceId,
    invoiceNumber: p.invoiceNumber,
    clientId: p.clientId,
    clientName: p.clientName,
    amount: Number(p.amount) || 0,
    paymentMethod: p.paymentMethod,
    destinationAccount: p.destinationAccount,
    transactionReference: p.transactionReference,
    receivedDate: p.receivedDate ? new Date(p.receivedDate).toISOString().split('T')[0] : '',
    createdAt: p.createdAt,
  });

  const refreshTimeEntries = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const data = await timeService.getTimeEntries({ limit: 100 });
      const raw = Array.isArray(data?.entries) ? data.entries : [];
      setTimeEntries(raw.map(normalizeTimeEntry));
    } catch (err) {
      console.warn('Failed to load time entries from API:', err?.message);
    }
  }, [isAuthenticated]);

  const refreshExpenses = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const data = await expenseService.getExpenses({ limit: 100 });
      const raw = Array.isArray(data?.expenses) ? data.expenses : [];
      setExpenses(raw.map(normalizeExpense));
    } catch (err) {
      console.warn('Failed to load expenses from API:', err?.message);
    }
  }, [isAuthenticated]);

  const refreshInvoices = useCallback(async () => {
    if (!isAuthenticated || !canViewInvoices) return;
    try {
      const data = await billingService.getInvoices({ limit: 100 });
      const raw = Array.isArray(data?.invoices) ? data.invoices : [];
      setInvoices(raw.map(normalizeInvoice));
    } catch (err) {
      console.warn('Failed to load invoices from API:', err?.message);
    }
  }, [isAuthenticated, canViewInvoices]);

  const refreshPayments = useCallback(async () => {
    if (!isAuthenticated || !canViewInvoices) return;
    try {
      const data = await billingService.getPayments({ limit: 100 });
      const raw = Array.isArray(data?.payments) ? data.payments : (Array.isArray(data) ? data : []);
      setPayments(raw.map(normalizePayment));
    } catch (err) {
      console.warn('Failed to load payments from API:', err?.message);
    }
  }, [isAuthenticated, canViewInvoices]);

  const refreshReviewSlots = useCallback(async (dateStr) => {
    if (!isAuthenticated) return;
    try {
      const data = await timeService.getReviewSlots(dateStr ? { date: dateStr } : {});
      if (Array.isArray(data) && data.length > 0) {
        setReviewSlots(data);
      }
    } catch (err) {
      console.warn('Failed to load review slots from API:', err?.message);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated) {
      refreshTimeEntries();
      refreshExpenses();
      refreshReviewSlots();
      if (canViewInvoices) {
        refreshInvoices();
        refreshPayments();
      }
    } else {
      setTimeEntries([]);
      setExpenses([]);
      setInvoices([]);
      setPayments([]);
      setReviewSlots([]);
    }
  }, [isAuthenticated, canViewInvoices, refreshTimeEntries, refreshExpenses, refreshReviewSlots, refreshInvoices, refreshPayments]);

  const markSlotReviewed = async (slotId, dateStr) => {
    // Optimistic UI update
    setReviewSlots((prev) =>
      prev.map((slot) =>
        slot.id === slotId
          ? {
              ...slot,
              reviewStatus: 'Completed',
              lastReviewedTime: 'Just now (Mountain Time)',
            }
          : slot
      )
    );

    try {
      const result = await timeService.markReviewSlotCompleted(slotId, dateStr ? { date: dateStr } : {});
      if (result) {
        setReviewSlots((prev) =>
          prev.map((slot) => (slot.id === slotId ? { ...slot, ...result } : slot))
        );
      }
    } catch (err) {
      console.error('Failed to persist review slot completion:', err?.message);
      refreshReviewSlots(dateStr);
    }
  };

  const addTimeEntry = async (entryData) => {
    try {
      const payload = {
        matterId: entryData.matterId,
        date: entryData.date || new Date().toISOString().split('T')[0],
        hours: Number(entryData.hours) || 1,
        rate: Number(entryData.rate) || 350,
        activityType: entryData.activityType || 'Legal Analysis',
        activityCode: entryData.activityCode || undefined,
        description: entryData.description || 'Professional legal services rendered.',
        isBillable: entryData.isBillable !== false,
      };

      const created = await timeService.createTimeEntry(payload);
      const normalized = normalizeTimeEntry(created);
      setTimeEntries((prev) => [normalized, ...prev]);
      return normalized;
    } catch (err) {
      throw err;
    }
  };

  const approveTimeEntry = async (id) => {
    const updated = await timeService.approveTimeEntry(id, { status: 'Approved' });
    const normalized = normalizeTimeEntry(updated);
    setTimeEntries((prev) => prev.map((t) => (t.id === id ? normalized : t)));
    return normalized;
  };

  const rejectTimeEntry = async (id, comment = 'Rejection noted during partner review.') => {
    const updated = await timeService.approveTimeEntry(id, { status: 'Rejected', rejectionComment: comment });
    const normalized = normalizeTimeEntry(updated);
    setTimeEntries((prev) => prev.map((t) => (t.id === id ? normalized : t)));
    return normalized;
  };

  const addExpense = async (expenseData) => {
    try {
      const payload = {
        matterId: expenseData.matterId,
        date: expenseData.date || new Date().toISOString().split('T')[0],
        category: expenseData.category || 'Court Filing Fees',
        amount: Number(expenseData.amount) || 0,
        vendorName: (expenseData.vendorName || expenseData.description || '').trim() || undefined,
        isBillable: expenseData.isBillable !== false,
      };

      const created = await expenseService.createExpense(payload);
      const normalized = normalizeExpense(created);
      setExpenses((prev) => [normalized, ...prev]);
      return normalized;
    } catch (err) {
      throw err;
    }
  };

  const updateExpense = async (id, expenseData) => {
    const payload = {
      ...(expenseData.date ? { date: expenseData.date } : {}),
      ...(expenseData.category ? { category: expenseData.category } : {}),
      ...(expenseData.amount !== undefined ? { amount: Number(expenseData.amount) } : {}),
      ...(expenseData.vendorName !== undefined ? { vendorName: expenseData.vendorName.trim() } : {}),
      ...(expenseData.isBillable !== undefined ? { isBillable: expenseData.isBillable } : {}),
    };
    const updated = await expenseService.updateExpense(id, payload);
    const normalized = normalizeExpense(updated);
    setExpenses((prev) => prev.map((e) => (e.id === id ? normalized : e)));
    return normalized;
  };

  const deleteExpense = async (id) => {
    await expenseService.deleteExpense(id);
    setExpenses((prev) => prev.filter((e) => e.id !== id));
  };

  const addInvoice = async (invoiceData) => {
    try {
      const payload = {
        clientId: invoiceData.clientId,
        matterId: invoiceData.matterId,
        issueDate: invoiceData.issueDate || new Date().toISOString().split('T')[0],
        dueDate: invoiceData.dueDate || new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
        notes: invoiceData.notes || undefined,
        lineItems: Array.isArray(invoiceData.lineItems) && invoiceData.lineItems.length > 0
          ? invoiceData.lineItems.map(li => {
              const qty = Number(li.quantity ?? li.hours ?? 1);
              const rate = Number(li.unitRate ?? li.rate ?? (li.amount ? Number(li.amount) / (qty || 1) : 0));
              const validTypes = ['Time', 'Expense', 'FlatFee', 'Adjustment'];
              const itemType = validTypes.includes(li.itemType) ? li.itemType : (li.hours ? 'Time' : 'FlatFee');
              return {
                itemType,
                timeEntryId: li.timeEntryId || undefined,
                expenseId: li.expenseId || undefined,
                description: li.description || 'Legal services rendered',
                quantity: qty > 0 ? qty : 1,
                unitRate: rate >= 0 ? rate : 0,
              };
            })
          : [
              {
                itemType: 'FlatFee',
                description: 'Legal representation and docket management retainer',
                quantity: 1,
                unitRate: Number(invoiceData.totalAmount) || 5000,
              },
            ],
      };

      const created = await billingService.createInvoice(payload);
      const normalized = normalizeInvoice(created);
      setInvoices((prev) => [normalized, ...prev]);

      // Immediately mark invoiced time entries and expenses as 'Billed' in local state
      if (Array.isArray(payload.lineItems)) {
        const billedTimeIds = new Set(payload.lineItems.map(li => li.timeEntryId).filter(Boolean));
        const billedExpIds = new Set(payload.lineItems.map(li => li.expenseId).filter(Boolean));
        if (billedTimeIds.size > 0) {
          setTimeEntries(prev => prev.map(t => billedTimeIds.has(t.id) ? { ...t, status: 'Billed' } : t));
        }
        if (billedExpIds.size > 0) {
          setExpenses(prev => prev.map(e => billedExpIds.has(e.id) ? { ...e, status: 'Billed' } : e));
        }
      }

      return normalized;
    } catch (err) {
      throw err;
    }
  };

  const recordPayment = async (invoiceId, paymentAmount, method, reference) => {
    try {
      const payload = {
        invoiceId,
        amount: Number(paymentAmount) || 0,
        paymentMethod: method || 'Check',
        destinationAccount: method === 'Trust Transfer' ? 'Trust Account (1020)' : 'Operating Account (1010)',
        transactionReference: reference || undefined,
        receivedDate: new Date().toISOString().split('T')[0],
      };

      const { sentForApproval, result } =
        method === 'Trust Transfer'
          ? await trustService.payOrRequest(() => billingService.recordPayment(payload), {
              requestType: 'INVOICE_PAYMENT',
              invoiceId,
              amount: payload.amount,
              ...(reference ? { sourceReference: reference } : {}),
            })
          : { sentForApproval: false, result: await billingService.recordPayment(payload) };
      // Only a request was made: no payment exists yet, so nothing on the screen changes
      if (sentForApproval) return { sentForApproval };

      const payment = result?.payment || result;
      const updatedInvoice = result?.updatedInvoice;
      if (payment?.id) {
        const normalizedPayment = normalizePayment(payment);
        setPayments((prev) => [normalizedPayment, ...prev.filter((p) => p.id !== normalizedPayment.id)]);
      }
      if (updatedInvoice?.id) {
        const normalizedInvoice = normalizeInvoice(updatedInvoice);
        setInvoices((prev) => prev.map((inv) => (inv.id === normalizedInvoice.id ? { ...inv, ...normalizedInvoice } : inv)));
      }
      // Fallback to a full refresh only when the mutation response did not include payment/invoice data
      if (!payment?.id || !updatedInvoice?.id) {
        await Promise.all([refreshInvoices(), refreshPayments()]);
      }
      return { sentForApproval };
    } catch (err) {
      console.warn('Failed to record payment on API:', err?.message);
      throw err;
    }
  };

  const allocatePayments = async ({ clientId, allocations, paymentMethod = 'ACH / Wire', transactionReference }) => {
    const payload = {
      ...(clientId ? { clientId } : {}),
      paymentMethod,
      destinationAccount: paymentMethod === 'Trust Transfer' ? 'Trust Account (1020)' : 'Operating Account (1010)',
      ...(transactionReference ? { transactionReference } : {}),
      receivedDate: new Date().toISOString().split('T')[0],
      allocations: allocations.map((a) => ({
        invoiceId: a.invoiceId,
        amount: Number(Number(a.amount).toFixed(2)),
      })),
    };

    const result = await billingService.allocatePayments(payload);
    const createdPayments = Array.isArray(result?.payments) ? result.payments : [];
    const updatedInvoices = Array.isArray(result?.invoices) ? result.invoices : [];

    if (createdPayments.length > 0) {
      const normalized = createdPayments.map(normalizePayment);
      const ids = new Set(normalized.map((p) => p.id));
      setPayments((prev) => [...normalized, ...prev.filter((p) => !ids.has(p.id))]);
    }
    if (updatedInvoices.length > 0) {
      const byId = new Map(updatedInvoices.map((inv) => {
        const norm = normalizeInvoice(inv);
        return [norm.id, norm];
      }));
      setInvoices((prev) => prev.map((inv) => (byId.has(inv.id) ? { ...inv, ...byId.get(inv.id) } : inv)));
    }
    if (createdPayments.length === 0 || updatedInvoices.length === 0) {
      await Promise.all([refreshInvoices(), refreshPayments()]);
    }
    return result;
  };

  const exportApprovedToCosmoLex = () => {
    throw new Error('Local mock CosmoLex export is disabled. Use the CosmoLex integration workflow with configured server credentials.');
  };

  return (
    <TimeContext.Provider
      value={{
        timeEntries,
        addTimeEntry,
        approveTimeEntry,
        rejectTimeEntry,
        expenses,
        addExpense,
        updateExpense,
        deleteExpense,
        invoices,
        addInvoice,
        payments,
        recordPayment,
        allocatePayments,
        refreshPayments,
        cosmoLexExports,
        exportApprovedToCosmoLex,
        reviewSlots,
        refreshReviewSlots,
        markSlotReviewed,
        loading,
        refreshTimeEntries,
        refreshExpenses,
        refreshInvoices,
      }}
    >
      {children}
    </TimeContext.Provider>
  );
}

export const useTime = () => {
  const context = useContext(TimeContext);
  if (!context) throw new Error('useTime must be used within TimeProvider');
  return context;
};
