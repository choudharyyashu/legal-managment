import React, { useState, useEffect } from 'react';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { Select } from '../../../components/ui/Select';

export const ASSIGNMENT_STATUSES = [
  { value: 'ASSIGNED', label: 'Assigned' },
  { value: 'IN_PROGRESS', label: 'In progress' },
  { value: 'RECEIVED', label: 'Work received' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

export function VendorAssignmentModal({ isOpen, onClose, onSave, assignment, vendors = [], cases = [], defaultCaseId = '' }) {
  const [formData, setFormData] = useState({
    matterId: '',
    vendorId: '',
    vendorMode: 'existing',
    vendorName: '',
    vendorType: 'Medical Chronology',
    contactPerson: '',
    phone: '',
    email: '',
    serviceScope: '',
    authorizedAmount: '',
    dueDate: '',
    notes: '',
    status: 'ASSIGNED',
    invoicedAmount: '',
  });

  useEffect(() => {
    if (assignment) {
      setFormData({
        matterId: assignment.matterId || defaultCaseId || cases[0]?.id || '',
        vendorId: assignment.vendorId || '',
        vendorMode: 'existing',
        vendorName: assignment.vendorName || '',
        vendorType: assignment.vendorType || 'Medical Chronology',
        contactPerson: assignment.vendor?.contactPerson || '',
        phone: assignment.vendor?.phone || '',
        email: assignment.vendor?.email || '',
        serviceScope: assignment.serviceScope || assignment.assignedMatter || '',
        authorizedAmount: assignment.authorizedAmount ?? assignment.feeBudget ?? '',
        dueDate: assignment.dueDate ? String(assignment.dueDate).slice(0, 10) : '',
        notes: assignment.notes || '',
        status: assignment.status || 'ASSIGNED',
        invoicedAmount: assignment.invoicedAmount ?? '',
      });
    } else {
      const hasVendors = vendors.length > 0;
      setFormData({
        matterId: defaultCaseId && defaultCaseId !== 'ALL' ? defaultCaseId : (cases[0]?.id || ''),
        vendorId: hasVendors ? vendors[0].id : '',
        vendorMode: hasVendors ? 'existing' : 'new',
        vendorName: '',
        vendorType: 'Medical Chronology',
        contactPerson: '',
        phone: '',
        email: '',
        serviceScope: '',
        authorizedAmount: '',
        dueDate: '',
        notes: '',
      });
    }
  }, [assignment, vendors, cases, defaultCaseId, isOpen]);

  const isExisting = Boolean(assignment?.id);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (isExisting) {
      onSave({
        id: assignment.id,
        matterId: formData.matterId,
        changes: {
          status: formData.status,
          serviceScope: formData.serviceScope.trim(),
          dueDate: formData.dueDate || null,
          authorizedAmount: Number(formData.authorizedAmount) || 0,
          invoicedAmount: Number(formData.invoicedAmount) || 0,
          notes: formData.notes.trim() || null,
        },
      });
      onClose();
      return;
    }
    const chosenVendor = vendors.find((v) => v.id === formData.vendorId);
    const savedRecord = {
      matterId: formData.matterId,
      vendorId: formData.vendorMode === 'existing' ? formData.vendorId : null,
      createNewVendor: formData.vendorMode === 'new',
      vendorName: formData.vendorMode === 'existing' ? (chosenVendor?.vendorName || '') : formData.vendorName.trim(),
      vendorType: formData.vendorMode === 'existing' ? (chosenVendor?.category || formData.vendorType) : formData.vendorType,
      contactPerson: formData.contactPerson.trim(),
      phone: formData.phone.trim(),
      email: formData.email.trim(),
      serviceScope: formData.serviceScope.trim(),
      authorizedAmount: formData.authorizedAmount ? Number(formData.authorizedAmount) : 0,
      dueDate: formData.dueDate || undefined,
      notes: formData.notes.trim(),
    };

    onSave(savedRecord);
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isExisting ? 'Vendor Assignment' : 'Dispatch New Outside Vendor Assignment'}
      size="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4 max-h-[75vh] overflow-y-auto px-1">
        {isExisting && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select label="Status" value={formData.status} onChange={(e) => setFormData({ ...formData, status: e.target.value })} options={ASSIGNMENT_STATUSES} />
            <Input
              label="Amount Invoiced ($)"
              type="number"
              step="0.01"
              min="0"
              value={formData.invoicedAmount}
              onChange={(e) => setFormData({ ...formData, invoicedAmount: e.target.value })}
            />
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Select
            label="Assigned PI Matter"
            value={formData.matterId}
            disabled={isExisting}
            onChange={(e) => setFormData({ ...formData, matterId: e.target.value })}
            required
            options={cases.map((c) => ({
              value: c.id,
              label: `${c.matterNumber} - ${c.clientName}`,
            }))}
          />

          {!isExisting && (
            <Select
              label="Vendor Source *"
              value={formData.vendorMode}
              onChange={(e) => setFormData({ ...formData, vendorMode: e.target.value })}
              options={[
                ...(vendors.length > 0 ? [{ value: 'existing', label: `Select Existing Directory Vendor (${vendors.length})` }] : []),
                { value: 'new', label: 'Register New Vendor in Directory' },
              ]}
            />
          )}
        </div>

        {!isExisting && formData.vendorMode === 'existing' && vendors.length > 0 ? (
          <Select
            label="Registered Vendor Entity"
            value={formData.vendorId}
            onChange={(e) => setFormData({ ...formData, vendorId: e.target.value })}
            required
            options={vendors.map((v) => ({
              value: v.id,
              label: `${v.vendorName} (${v.category})`,
            }))}
          />
        ) : (
          <div className="space-y-3 p-3 rounded border border-[#D9D6CF] bg-[#F5F0E5]/40">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Vendor / Expert Entity Name"
                value={formData.vendorName}
                disabled={isExisting}
                placeholder="e.g. Apex Med-Legal Chronology Solutions"
                onChange={(e) => setFormData({ ...formData, vendorName: e.target.value })}
                required
              />
              <Select
                label="Vendor Category / Discipline"
                value={formData.vendorType}
                disabled={isExisting}
                onChange={(e) => setFormData({ ...formData, vendorType: e.target.value })}
                required
                options={[
                  { value: 'Medical Record Retrieval', label: 'Medical Record Retrieval' },
                  { value: 'Medical Chronology', label: 'Medical Chronology' },
                  { value: 'Medical Bill Review', label: 'Medical Bill Review' },
                  { value: 'Investigation Services', label: 'Investigation Services' },
                  { value: 'Expert Services', label: 'Expert Services (Biomechanical / Accident Recon)' },
                ]}
              />
            </div>
            {!isExisting && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Input
                  label="Contact Person"
                  value={formData.contactPerson}
                  onChange={(e) => setFormData({ ...formData, contactPerson: e.target.value })}
                />
                <Input
                  label="Phone"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                />
                <Input
                  label="Email"
                  type="email"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                />
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Input
            label="Service Scope"
            value={formData.serviceScope}
            placeholder="e.g. Accident Reconstruction Report"
            onChange={(e) => setFormData({ ...formData, serviceScope: e.target.value })}
            required
          />
          <Input
            label="Authorized Fee Budget ($)"
            type="number"
            step="0.01"
            min="0"
            value={formData.authorizedAmount}
            onChange={(e) => setFormData({ ...formData, authorizedAmount: e.target.value })}
          />
          <Input
            label="Target Delivery Due Date"
            type="date"
            value={formData.dueDate}
            onChange={(e) => setFormData({ ...formData, dueDate: e.target.value })}
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#06244B] uppercase tracking-wider mb-1">
            Assignment Notes
          </label>
          <textarea
            rows={3}
            value={formData.notes}
            onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
            placeholder="Specific instructions, Bates ranges, turnaround targets..."
            className="w-full text-xs p-2.5 rounded border border-[#D9D6CF] focus:outline-none focus:ring-1 focus:ring-[#A4432B]"
          />
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t border-[#D9D6CF]">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary">
            {isExisting ? 'Save Changes' : 'Dispatch Assignment'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

