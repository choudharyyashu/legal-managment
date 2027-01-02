import React, { useCallback, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Plus, RefreshCw } from 'lucide-react';
import { PageHeader } from '../../../components/shared/PageHeader';
import { SearchBar } from '../../../components/shared/SearchBar';
import { StatusBadge } from '../../../components/shared/StatusBadge';
import { Button } from '../../../components/ui/Button';
import { DataTable } from '../../../components/ui/DataTable';
import { DatePicker } from '../../../components/ui/DatePicker';
import { Input } from '../../../components/ui/Input';
import { Modal } from '../../../components/ui/Modal';
import { Select } from '../../../components/ui/Select';
import { useToast } from '../../../components/ui/Toast';
import { usePermissions } from '../../../hooks/usePermissions';
import { useReport } from '../../../hooks/useReport';
import { ledgerService } from '../../../services/ledgerService';
import { payableService } from '../../../services/payableService';
import { downloadCsv } from '../../../utils/csv';
import { formatCurrency } from '../../../utils/formatCurrency';
import { dayFromToday, formatDate, localDay } from '../../../utils/formatDate';
import { LoadError } from '../components/LoadError';

const METHODS = ['Check', 'ACH', 'Wire', 'Credit Card', 'Cash'];
const VIEWS = [
  { value: 'unpaid', label: 'Unpaid bills' },
  { value: 'Paid', label: 'Paid bills' },
  { value: 'Void', label: 'Void bills' },
  { value: '', label: 'All bills' },
];
const AGES = [
  ['notDue', 'Not yet due'],
  ['days1to30', '1–30 days late'],
  ['days31to60', '31–60 days late'],
  ['days61to90', '61–90 days late'],
  ['daysOver90', 'Over 90 days late'],
];

/** All pages, so the list, its search and the export never leave a bill out. */
async function loadAll(status) {
  const bills = [];
  for (let page = 1, pages = 1; page <= pages; page++) {
    const res = await payableService.getBills({ page, limit: 200, ...(status ? { status } : {}) });
    bills.push(...res.bills);
    pages = res.pagination.totalPages;
  }
  return bills;
}

/** A form in a dialog that saves once, stays open when saving fails, and says why. */
function FormModal({ title, subtitle, saveLabel, onSave, onClose, children }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await onSave();
    } catch (err) {
      const fields = err?.details || err?.errors;
      setError((Array.isArray(fields) && fields.map((f) => f.message).join(' ')) || err?.message || 'This could not be saved.');
      setSaving(false);
    }
  };
  return (
    <Modal isOpen onClose={saving ? () => {} : onClose} title={title} subtitle={subtitle} size="md">
      <form onSubmit={submit} className="space-y-4">
        {children}
        {error && <p role="alert" className="text-xs text-[#B42318]">{error}</p>}
        <div className="flex justify-end gap-2 pt-3 border-t border-[#D9D6CF]">
          <Button type="button" size="sm" variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" size="sm" variant="primary" disabled={saving}>{saving ? 'Saving…' : saveLabel}</Button>
        </div>
      </form>
    </Modal>
  );
}

function BillForm({ onDone, onClose }) {
  const loadAccounts = useCallback(async () => (await ledgerService.getAccounts()).filter((a) => a.accountType === 'Expense' && a.isActive), []);
  const { data: accounts, error, reload } = useReport(loadAccounts);
  const [form, setForm] = useState({
    vendorName: '', billNumber: '', billDate: localDay(), dueDate: dayFromToday(30), account: '', amount: '', description: '',
  });
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value?.target ? value.target.value : value }));
  const account = form.account || (accounts?.length === 1 ? String(accounts[0].accountNumber) : '');

  return (
    <FormModal
      title="Enter Vendor Bill"
      subtitle="A bill for the firm’s own costs, such as rent, software or office supplies"
      saveLabel="Save bill"
      onClose={onClose}
      onSave={async () => {
        const bill = await payableService.createBill({
          vendorName: form.vendorName, billNumber: form.billNumber, billDate: form.billDate, dueDate: form.dueDate,
          expenseAccountNumber: Number(account), amount: Number(form.amount), description: form.description || undefined,
        });
        onDone(`${bill.billCode} saved.`);
      }}
    >
      <p className="text-xs text-[#667085]">
        A cost of a client’s matter belongs in <Link className="underline text-[#06244B]" to="/billing/expenses">Expenses</Link>,
        so that it can be billed to the client. Do not enter it in both places.
      </p>
      {error && <LoadError message={`The expense accounts could not be loaded: ${error}`} onRetry={reload} />}
      <Input label="Vendor" required maxLength={255} value={form.vendorName} onChange={set('vendorName')} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Input label="Bill number" required maxLength={100} value={form.billNumber} onChange={set('billNumber')} />
        <Input label="Amount" type="number" min="0.01" step="0.01" required value={form.amount} onChange={set('amount')} />
        <DatePicker label="Bill date" required max={localDay()} value={form.billDate} onChange={set('billDate')} />
        <DatePicker label="Due date" required min={form.billDate} value={form.dueDate} onChange={set('dueDate')} />
      </div>
      <Select
        label="Expense account"
        required
        placeholder={accounts ? 'Choose an account' : 'Loading accounts…'}
        options={(accounts ?? []).map((a) => ({ value: String(a.accountNumber), label: `${a.accountNumber} ${a.accountName}` }))}
        value={account}
        onChange={set('account')}
      />
      <Input label="Description" maxLength={500} value={form.description} onChange={set('description')} />
    </FormModal>
  );
}

function PaymentForm({ bill, onDone, onClose }) {
  const [form, setForm] = useState({ amount: bill.balanceDue.toFixed(2), paymentDate: localDay(), paymentMethod: 'Check', reference: '' });
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value?.target ? value.target.value : value }));
  return (
    <FormModal
      title={`Record Payment of ${bill.billCode}`}
      subtitle={`${bill.vendorName}, ${formatCurrency(bill.balanceDue)} still owed`}
      saveLabel="Record payment"
      onClose={onClose}
      onSave={async () => {
        await payableService.recordPayment(bill.id, { ...form, amount: Number(form.amount), reference: form.reference || undefined });
        onDone(`Payment of ${formatCurrency(Number(form.amount))} recorded.`);
      }}
    >
      <p className="text-xs text-[#667085]">
        This records a payment the firm has already made from the operating account. It does not send any money.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Input label="Amount paid" type="number" min="0.01" step="0.01" max={bill.balanceDue} required value={form.amount} onChange={set('amount')} />
        <DatePicker label="Payment date" required min={bill.billDate} max={localDay()} value={form.paymentDate} onChange={set('paymentDate')} />
        <Select label="Paid by" placeholder={null} options={METHODS} value={form.paymentMethod} onChange={set('paymentMethod')} />
        <Input label="Check or reference number" maxLength={100} value={form.reference} onChange={set('reference')} />
      </div>
    </FormModal>
  );
}

function VoidForm({ bill, payment, onDone, onClose }) {
  const [reason, setReason] = useState('');
  return (
    <FormModal
      title={payment ? 'Void Payment' : `Void ${bill.billCode}`}
      subtitle={payment ? `${formatCurrency(payment.amount)} to ${bill.vendorName} on ${formatDate(payment.paymentDate)}` : `${bill.vendorName}, ${formatCurrency(bill.amount)}`}
      saveLabel={payment ? 'Void payment' : 'Void bill'}
      onClose={onClose}
      onSave={async () => {
        if (payment) await payableService.voidPayment(bill.id, payment.id, reason);
        else await payableService.voidBill(bill.id, reason);
        onDone(payment ? 'Payment voided.' : `${bill.billCode} voided.`);
      }}
    >
      <p className="text-xs text-[#667085]">
        A correcting entry is booked in the ledger today. The original entry stays on record, and this cannot be undone.
      </p>
      <Input label="Reason" required minLength={5} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
    </FormModal>
  );
}

function PaymentHistory({ bill, mayRecord, onVoid, onClose }) {
  return (
    <Modal isOpen onClose={onClose} title={`Payments of ${bill.billCode}`} subtitle={`${bill.vendorName}, bill ${bill.billNumber}`} size="lg">
      <ul className="divide-y divide-[#D9D6CF] text-sm">
        {bill.payments.map((p) => (
          <li key={p.id} className="py-3 flex items-start justify-between gap-3">
            <div>
              <p className={`font-semibold text-[#06244B] ${p.isVoided ? 'line-through' : ''}`}>{formatCurrency(p.amount)}</p>
              <p className="text-xs text-[#667085]">
                {formatDate(p.paymentDate)}, {p.paymentMethod}{p.reference ? ` ${p.reference}` : ''}, recorded by {p.recordedByName}
              </p>
              {p.isVoided && <p className="text-xs text-[#B42318]">Void: {p.voidReason}</p>}
            </div>
            {mayRecord && !p.isVoided && (
              <Button size="xs" variant="outline" onClick={() => onVoid(p)}>Void</Button>
            )}
          </li>
        ))}
      </ul>
    </Modal>
  );
}

export function AccountsPayable() {
  const { addToast } = useToast();
  const { hasPermission } = usePermissions();
  const mayRecord = hasPermission('payments:record');
  const [view, setView] = useState('unpaid');
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState(null);

  const load = useCallback(async () => {
    const [bills, aging] = await Promise.all([loadAll(view), payableService.getAging()]);
    return { bills, aging };
  }, [view]);
  const { data, error, loading, reload } = useReport(load);

  const bills = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.bills ?? []).filter((b) => [b.vendorName, b.billNumber, b.billCode].some((v) => v.toLowerCase().includes(q)));
  }, [data, search]);

  const close = () => setDialog(null);
  const done = (message) => {
    close();
    addToast(message, 'success');
    reload();
  };

  const columns = [
    {
      key: 'vendorName',
      label: 'Vendor',
      sortable: true,
      render: (val, b) => (
        <div>
          <span className="font-semibold text-sm text-[#06244B]">{val}</span>
          <span className="block text-[11px] text-[#667085]">{b.billCode}, bill {b.billNumber}</span>
          {b.description && <span className="block text-[11px] text-[#667085]">{b.description}</span>}
        </div>
      ),
    },
    { key: 'expenseAccountName', label: 'Account', sortable: true, render: (val, b) => <span className="text-xs">{b.expenseAccountNumber} {val}</span> },
    { key: 'billDate', label: 'Bill Date', sortable: true, render: (val) => <span className="text-xs whitespace-nowrap">{formatDate(val, { short: true })}</span> },
    { key: 'dueDate', label: 'Due', sortable: true, render: (val) => <span className="text-xs whitespace-nowrap">{formatDate(val, { short: true })}</span> },
    { key: 'amount', label: 'Amount', sortable: true, align: 'right', render: (val) => <span className="text-xs font-semibold">{formatCurrency(val)}</span> },
    { key: 'balanceDue', label: 'Owed', sortable: true, align: 'right', render: (val) => <span className="text-xs font-bold text-[#06244B]">{formatCurrency(val)}</span> },
    { key: 'status', label: 'Status', sortable: true, render: (val, b) => <StatusBadge status={b.isOverdue ? 'Overdue' : val} /> },
    {
      key: 'id',
      label: '',
      align: 'right',
      render: (_, b) => (
        <div className="flex justify-end gap-1">
          {mayRecord && b.balanceDue > 0 && <Button size="xs" variant="primary" onClick={() => setDialog({ type: 'pay', bill: b })}>Record payment</Button>}
          {b.payments.length > 0 && <Button size="xs" variant="outline" onClick={() => setDialog({ type: 'history', bill: b })}>Payments</Button>}
          {mayRecord && b.status === 'Open' && <Button size="xs" variant="outline" onClick={() => setDialog({ type: 'void', bill: b })}>Void</Button>}
        </div>
      ),
    },
  ];

  const handleExport = () =>
    downloadCsv('Heugly_Bludworth_Accounts_Payable', [
      ['Code', 'Vendor', 'Bill number', 'Bill date', 'Due date', 'Account', 'Amount ($)', 'Paid ($)', 'Owed ($)', 'Status'],
      ...bills.map((b) => [b.billCode, b.vendorName, b.billNumber, b.billDate, b.dueDate, b.expenseAccountNumber, b.amount, b.paidAmount, b.balanceDue, b.isOverdue ? `${b.status} (overdue)` : b.status]),
    ]);

  const aging = data?.aging;
  return (
    <div className="space-y-6">
      <PageHeader
        title="Accounts Payable"
        subtitle="Bills the firm owes its vendors, when they are due and what has been paid."
        breadcrumbs={[{ label: 'Billing & Accounting', to: '/billing' }, { label: 'Accounts Payable' }]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" icon={RefreshCw} onClick={reload} disabled={loading}>{loading ? 'Loading…' : 'Refresh'}</Button>
            <Button variant="outline" size="sm" icon={Download} onClick={handleExport} disabled={!data}>Export (CSV)</Button>
            {mayRecord && <Button variant="primary" size="sm" icon={Plus} onClick={() => setDialog({ type: 'new' })}>Enter bill</Button>}
          </div>
        }
      />

      {error && <LoadError message={`The bills could not be loaded: ${error}`} onRetry={reload} />}

      <div className="bg-white rounded border border-[#D9D6CF] shadow-subtle p-5 space-y-4">
        <div>
          <span className="text-xs text-[#667085] uppercase font-semibold">Total owed today</span>
          <p className="text-2xl font-serif font-bold text-[#06244B]">{aging ? formatCurrency(aging.total) : '—'}</p>
        </div>
        <dl className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
          {AGES.map(([key, label]) => (
            <div key={key}>
              <dt className="text-[#667085]">{label}</dt>
              <dd className={`font-bold text-sm ${key !== 'notDue' && aging?.[key] > 0 ? 'text-[#B42318]' : 'text-[#06244B]'}`}>
                {aging ? formatCurrency(aging[key]) : '—'}
              </dd>
            </div>
          ))}
        </dl>
        {aging && aging.difference !== 0 && (
          <p role="alert" className="text-xs text-[#B42318]">
            Account 2000 in the ledger shows {formatCurrency(aging.ledgerBalance)}, which is {formatCurrency(Math.abs(aging.difference))}{' '}
            {aging.difference > 0 ? 'more' : 'less'} than these bills. Look for a manual journal entry on account 2000.
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="w-full sm:w-72"><SearchBar value={search} onChange={setSearch} placeholder="Search vendor or bill number..." /></div>
        <div className="w-44">
          <Select aria-label="Bills to show" placeholder={null} options={VIEWS} value={view} onChange={(e) => setView(e.target.value)} />
        </div>
      </div>

      <DataTable
        columns={columns}
        data={bills}
        pageSize={25}
        loading={loading}
        loadingMessage="Loading bills…"
        emptyMessage={error ? 'No bills to show.' : search ? 'No bills match your search.' : 'No bills here.'}
      />

      {dialog?.type === 'new' && <BillForm onDone={done} onClose={close} />}
      {dialog?.type === 'pay' && <PaymentForm bill={dialog.bill} onDone={done} onClose={close} />}
      {dialog?.type === 'void' && <VoidForm bill={dialog.bill} payment={dialog.payment} onDone={done} onClose={close} />}
      {dialog?.type === 'history' && (
        <PaymentHistory
          bill={dialog.bill}
          mayRecord={mayRecord}
          onVoid={(payment) => setDialog({ type: 'void', bill: dialog.bill, payment })}
          onClose={close}
        />
      )}
    </div>
  );
}
