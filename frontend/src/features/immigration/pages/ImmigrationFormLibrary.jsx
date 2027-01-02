import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../../../components/shared/PageHeader';
import { DataTable } from '../../../components/ui/DataTable';
import { Button } from '../../../components/ui/Button';
import { SearchBar } from '../../../components/shared/SearchBar';
import { Modal } from '../../../components/ui/Modal';
import { USCIS_STANDARD_FORMS, describeFee, feeSourceOf } from '../../../data/uscisFormCatalog';

const Use = ({ form }) => (
  <span className={`inline-block px-2 py-0.5 rounded border text-[11px] font-semibold ${form.referenceOnly ? 'bg-slate-100 border-slate-300 text-slate-700' : 'bg-emerald-50 border-emerald-300 text-emerald-900'}`}>
    {form.referenceOnly ? 'Reference only' : 'Official PDF is filled in'}
  </span>
);

export function ImmigrationFormLibrary() {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);
  const wanted = search.trim().toLowerCase();
  const forms = USCIS_STANDARD_FORMS.filter((f) => [f.code, f.title, f.category].some((t) => t.toLowerCase().includes(wanted)));

  const columns = [
    {
      key: 'code',
      label: 'Form',
      sortable: true,
      render: (val, row) => (
        <div>
          <span className="font-bold text-sm text-[#06244B] whitespace-nowrap">{val}</span>
          <span className="block text-[11px] text-[#667085]">{row.agency}</span>
        </div>
      ),
    },
    {
      key: 'title',
      label: 'Title',
      sortable: true,
      render: (val, row) => (
        <div>
          <button type="button" onClick={() => setSelected(row)} className="font-bold text-xs text-[#06244B] hover:text-[#A4432B] text-left block">{val}</button>
          <span className="text-[11px] text-[#667085]">{row.category}</span>
        </div>
      ),
    },
    { key: 'referenceOnly', label: 'In this program', render: (_, row) => <Use form={row} /> },
    {
      key: 'editionDate',
      label: 'Edition',
      render: (val, row) => (
        <div>
          <span className="text-xs text-[#202A35] font-mono">{val}</span>
          {row.editionNote && <span className="text-[11px] text-[#A4432B] block max-w-[160px]">{row.editionNote}</span>}
        </div>
      ),
    },
    { key: 'filingFee', label: 'Fee', sortable: true, render: (_, row) => <span className="font-semibold text-xs text-[#06244B]">{describeFee(row)}</span> },
    { key: 'actions', label: '', align: 'right', render: (_, row) => <Button size="sm" variant="outline" onClick={() => setSelected(row)}>Details</Button> },
  ];

  const filled = USCIS_STANDARD_FORMS.filter((f) => !f.referenceOnly).length;
  return (
    <div className="space-y-6">
      <PageHeader
        title="Immigration Form Library"
        subtitle={`${filled} USCIS forms are filled in as the agency’s own PDF. A form marked “Reference only” is listed for information; the program does not make it.`}
        breadcrumbs={[{ label: 'Clients & Matters', to: '/matters' }, { label: 'Immigration', to: '/immigration/cases' }, { label: 'Form Library' }]}
        actions={
          <Link to="/immigration/cases?forms=open">
            <Button size="sm">Fill in forms for a matter</Button>
          </Link>
        }
      />

      <div className="max-w-md">
        <SearchBar value={search} onChange={setSearch} placeholder="Search by form number (e.g. I-130, I-485)..." />
      </div>

      <DataTable columns={columns} data={forms} keyField="id" emptyMessage="No forms found matching your search." />

      <Modal isOpen={Boolean(selected)} onClose={() => setSelected(null)} title={`${selected?.code}: ${selected?.title}`} subtitle={`${selected?.agency}, edition ${selected?.editionDate}`} maxWidth="max-w-xl">
        {selected && (
          <div className="space-y-4 text-xs text-[#202A35]">
            <Use form={selected} />
            <p>{selected.description}</p>
            {selected.referenceOnly && <p>This is a form of the immigration court, not of USCIS. Prepare it outside this program.</p>}
            <div className="p-3 bg-[#F5F0E5] rounded border border-[#D9D6CF] space-y-1">
              <p><strong className="text-[#06244B]">Fee:</strong> {describeFee(selected)}. {selected.feeNote}</p>
              <p><strong className="text-[#06244B]">Online:</strong> {selected.onlineFilingAvailable ? 'USCIS also accepts this form online. The program makes the paper form; for online filing it serves as a worksheet.' : 'Not with a USCIS online account.'}</p>
              <p>
                <a href={feeSourceOf(selected).url} target="_blank" rel="noreferrer" className="text-[#A4432B] underline">{feeSourceOf(selected).label}</a>, checked {feeSourceOf(selected).checkedOn}. Compare it on the day of filing.
              </p>
            </div>
            <div>
              <p className="font-bold text-[#06244B]">Often asked for with it</p>
              <ul className="mt-1 space-y-1 list-disc pl-5">{selected.mandatoryAttachments.map((a) => <li key={a}>{a}</li>)}</ul>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
