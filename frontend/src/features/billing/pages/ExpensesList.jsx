import React, { useState } from 'react';
import { Receipt, Plus, Edit2, Trash2 } from 'lucide-react';
import { useTime } from '../../../context/TimeContext';
import { useMatters } from '../../../context/MatterContext';
import { useToast } from '../../../components/ui/Toast';
import { PageHeader } from '../../../components/shared/PageHeader';
import { DataTable } from '../../../components/ui/DataTable';
import { StatusBadge } from '../../../components/shared/StatusBadge';
import { Button } from '../../../components/ui/Button';
import { SearchBar } from '../../../components/shared/SearchBar';
import { Modal } from '../../../components/ui/Modal';
import { Input } from '../../../components/ui/Input';
import { Select } from '../../../components/ui/Select';
import { DatePicker } from '../../../components/ui/DatePicker';
import { formatDate } from '../../../utils/formatDate';
import { formatCurrency } from '../../../utils/formatCurrency';

export function ExpensesList() {
  const { expenses, addExpense, updateExpense, deleteExpense } = useTime();
  const { matters } = useMatters();
  const { addToast } = useToast();

  const [searchQuery, setSearchQuery] = useState('');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Add / Edit expense form
  const [category, setCategory] = useState('Court Filing Fees');
  const [matterId, setMatterId] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [vendorName, setVendorName] = useState('');
  const [description, setDescription] = useState('');

  React.useEffect(() => {
    if (matters.length > 0 && !matterId) {
      setMatterId(matters[0].id);
    }
  }, [matters, matterId]);

  const openAddModal = () => {
    setEditingExpense(null);
    setCategory('Court Filing Fees');
    setMatterId(matters[0]?.id || '');
    setAmount('');
    setDate(new Date().toISOString().split('T')[0]);
    setVendorName('');
    setDescription('');
    setIsAddModalOpen(true);
  };

  const openEditModal = (exp) => {
    setEditingExpense(exp);
    setCategory(exp.category || 'Court Filing Fees');
    setMatterId(exp.matterId || matters[0]?.id || '');
    setAmount(String(exp.amount ?? ''));
    setDate(exp.date || new Date().toISOString().split('T')[0]);
    setVendorName(exp.vendorName || '');
    setDescription(exp.description || '');
    setIsAddModalOpen(true);
  };

  const filteredExpenses = expenses.filter((e) => {
    const q = searchQuery.toLowerCase();
    return (
      (e.vendorName || '').toLowerCase().includes(q) ||
      (e.description || '').toLowerCase().includes(q) ||
      (e.matterTitle || '').toLowerCase().includes(q) ||
      (e.category || '').toLowerCase().includes(q)
    );
  });

  const totalExpenseAmount = filteredExpenses.reduce((sum, e) => sum + (e.amount || 0), 0);

  const handleSaveExpense = async (e) => {
    e.preventDefault();
    if (!amount || parseFloat(amount) <= 0 || !matterId) {
      addToast('Please provide a positive amount and select a matter.', 'error');
      return;
    }
    const resolvedVendor = (vendorName || description || '').trim();
    if (!resolvedVendor) {
      addToast('Please provide a Payee / Vendor name so closing statements identify the payee.', 'error');
      return;
    }

    try {
      setIsSubmitting(true);
      if (editingExpense) {
        await updateExpense(editingExpense.id, {
          category,
          amount: parseFloat(amount),
          date,
          vendorName: resolvedVendor,
        });
        addToast(`Expense ${editingExpense.expenseCode || ''} updated.`, 'success');
      } else {
        const matter = matters.find((m) => m.id === matterId);
        await addExpense({
          category,
          matterId,
          matterTitle: matter?.title || 'Matter',
          clientId: matter?.clientId || '',
          clientName: matter?.clientName || '',
          amount: parseFloat(amount),
          date,
          vendorName: resolvedVendor,
          description: description.trim() || resolvedVendor,
        });
        addToast(`Expense disbursement of ${formatCurrency(amount)} recorded for ${resolvedVendor}.`, 'success');
      }
      setIsAddModalOpen(false);
      setEditingExpense(null);
      setAmount('');
      setVendorName('');
      setDescription('');
    } catch (err) {
      console.error('Failed to save expense:', err);
      addToast(err?.response?.data?.message || err?.message || 'Failed to save expense disbursement.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteExpense = async (exp) => {
    if (exp.status === 'Billed') {
      addToast('Billed expenses cannot be deleted.', 'error');
      return;
    }
    try {
      await deleteExpense(exp.id);
      addToast(`Expense ${exp.expenseCode || ''} deleted.`, 'success');
    } catch (err) {
      addToast(err?.response?.data?.message || err?.message || 'Failed to delete expense.', 'error');
    }
  };

  const columns = [
    {
      key: 'date',
      label: 'Date',
      sortable: true,
      render: (val) => <span className="text-xs font-semibold text-[#06244B]">{formatDate(val, { short: true })}</span>,
    },
    {
      key: 'category',
      label: 'Disbursement Category',
      sortable: true,
      render: (val) => (
        <span className="text-xs font-semibold px-2 py-0.5 rounded bg-[#F5F0E5] text-[#06244B] border border-[#D9D6CF]">
          {val}
        </span>
      ),
    },
    {
      key: 'matterTitle',
      label: 'Matter & Client',
      render: (val, row) => (
        <div>
          <span className="font-semibold text-xs text-[#06244B] block max-w-xs truncate">{val}</span>
          <span className="text-[11px] text-[#667085]">{row.clientName}</span>
        </div>
      ),
    },
    {
      key: 'vendorName',
      label: 'Payee / Vendor',
      render: (val, row) => (
        <span className="text-xs font-medium text-[#202A35] max-w-md block line-clamp-2">
          {val || row.description || '—'}
        </span>
      ),
    },
    {
      key: 'amount',
      label: 'Amount ($)',
      sortable: true,
      align: 'right',
      render: (val) => <span className="text-xs font-bold text-[#B42318]">{formatCurrency(val)}</span>,
    },
    {
      key: 'status',
      label: 'Status',
      sortable: true,
      render: (val) => <StatusBadge status={val} />,
    },
    {
      key: 'actions',
      label: 'Actions',
      render: (_val, row) => (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={row.status === 'Billed'}
            onClick={() => openEditModal(row)}
            className="p-1.5 rounded border border-[#D9D6CF] text-[#06244B] hover:bg-slate-50 disabled:opacity-40"
            title={row.status === 'Billed' ? 'Billed expenses are locked' : 'Edit Expense'}
          >
            <Edit2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={row.status === 'Billed'}
            onClick={() => handleDeleteExpense(row)}
            className="p-1.5 rounded border border-[#D9D6CF] text-rose-700 hover:bg-rose-50 disabled:opacity-40"
            title={row.status === 'Billed' ? 'Billed expenses are locked' : 'Delete Expense'}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Matter Expenses &amp; Disbursements"
        subtitle="Record out-of-pocket litigation expenses, filing fees, expert witness retainers, and medical records costs."
        breadcrumbs={[{ label: 'Billing & Accounting', to: '/billing' }, { label: 'Expenses' }]}
        actions={
          <Button
            variant="primary"
            size="sm"
            icon={Plus}
            onClick={openAddModal}
          >
            Add Expense
          </Button>
        }
      />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="max-w-md w-full">
          <SearchBar
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search expenses by payee, category, or matter..."
          />
        </div>

        <div className="p-3 bg-white rounded border border-[#D9D6CF] text-xs flex items-center gap-3">
          <span className="text-[#667085]">Total Disbursements:</span>
          <span className="font-serif font-bold text-base text-[#B42318]">{formatCurrency(totalExpenseAmount)}</span>
        </div>
      </div>

      <DataTable
        columns={columns}
        data={filteredExpenses}
        pageSize={8}
      />

      <Modal
        isOpen={isAddModalOpen}
        onClose={() => { setIsAddModalOpen(false); setEditingExpense(null); }}
        title={editingExpense ? `Edit Expense ${editingExpense.expenseCode || ''}` : 'Record Matter Expense'}
        subtitle="Log advanced disbursement with payee details for billing & settlement closing statements."
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSaveExpense} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Select
                label="Expense Category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                options={[
                  { value: 'Court Filing Fee', label: 'Court Filing Fee' },
                  { value: 'Medical Records Retrieval', label: 'Medical Records Retrieval' },
                  { value: 'Expert Witness Fee', label: 'Expert Witness Fee' },
                  { value: 'Deposition Transcript', label: 'Deposition Transcript / Video' },
                  { value: 'Service of Process', label: 'Service of Process / Constable' },
                  { value: 'Travel & Mileage', label: 'Travel & Mileage' },
                  { value: 'Document Investigation', label: 'Document & Public Records Search' },
                ]}
              />
            </div>

            <div>
              <Select
                label="Related Matter"
                required
                disabled={Boolean(editingExpense)}
                value={matterId}
                onChange={(e) => setMatterId(e.target.value)}
                options={matters.map((m) => ({ value: m.id, label: `${m.matterNumber} - ${m.title}` }))}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Input
                label="Amount ($)"
                type="number"
                step="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
              />
            </div>

            <div>
              <DatePicker
                label="Disbursement Date"
                required
                value={date}
                onChange={setDate}
              />
            </div>
          </div>

          <div>
            <Input
              label="Payee / Vendor Name *"
              required
              value={vendorName}
              onChange={(e) => setVendorName(e.target.value)}
              placeholder="e.g. Third District Court, Ciox Health, Biomechanics Experts LLC"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#202A35] uppercase mb-1">
              Purpose / Notes (Optional)
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Initial complaint filing fee or records retrieval invoice #..."
              className="w-full text-sm p-3 rounded border border-[#D9D6CF] focus:outline-none focus:border-[#06244B]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-[#D9D6CF]">
            <Button size="sm" variant="outline" type="button" onClick={() => setIsAddModalOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving...' : (editingExpense ? 'Save Changes' : 'Save Expense Disbursement')}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
