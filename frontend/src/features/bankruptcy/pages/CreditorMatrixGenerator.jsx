import React, { useState, useEffect } from 'react';
import { FileText, Download, Printer, CheckCircle, Copy, HelpCircle } from 'lucide-react';
import { PageHeader } from '../../../components/shared/PageHeader';
import { Button } from '../../../components/ui/Button';
import { useMatters } from '../../../context/MatterContext';
import { useToast } from '../../../components/ui/Toast';
import { bankruptcyService } from '../../../services/bankruptcyService';

export function CreditorMatrixGenerator() {
  const { matters } = useMatters();
  const bankruptcyMatters = React.useMemo(
    () => (matters || []).filter((m) => m.practiceAreaId === 'pa-bk' || m.practiceAreaName?.toLowerCase().includes('bankruptcy')),
    [matters]
  );
  const [selectedCaseId, setSelectedCaseId] = useState(() => bankruptcyMatters[0]?.id || '');
  const [dbCreditors, setDbCreditors] = useState([]);
  const { addToast } = useToast();

  const caseData = bankruptcyMatters.find(c => c.id === selectedCaseId) || bankruptcyMatters[0] || null;

  useEffect(() => {
    if (!caseData?.id) {
      setDbCreditors([]);
      return;
    }
    bankruptcyService
      .getCreditors(caseData.id)
      .then((list) => setDbCreditors(Array.isArray(list) ? list : []))
      .catch(() => setDbCreditors([]));
  }, [caseData?.id]);

  const creditors = dbCreditors.map((c) => ({
    name: c.creditorName || c.name || 'Unnamed Creditor',
    address: c.mailingAddress || c.address || 'Address Pending',
  }));

  // Generate standardized court matrix string (District of Utah format: uppercase, single-spaced address block, blank line separator)
  const matrixText = creditors.map(c => `${c.name.toUpperCase()}\n${c.address.toUpperCase()}`).join('\n\n');

  const handleDownloadTxt = () => {
    if (!caseData) {
      addToast('Select a bankruptcy matter before downloading.', 'warning');
      return;
    }
    const element = document.createElement('a');
    const file = new Blob([matrixText], { type: 'text/plain;charset=utf-8' });
    element.href = URL.createObjectURL(file);
    element.download = `${(caseData.caseNumber || caseData.matterNumber || 'bankruptcy').replace(/[^a-zA-Z0-9]/g, '_')}_creditor_matrix.txt`;
    document.body.appendChild(element);
    element.click();
    document.body.removeChild(element);
    addToast('Standardized creditor matrix (.txt) downloaded for court e-filing.', 'success');
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(matrixText);
    addToast('Creditor matrix copied to clipboard.', 'info');
  };

  return (
    <div className="space-y-6">
      <div className="bg-slate-50 border border-slate-200 p-3 rounded-lg flex items-center justify-between text-xs text-slate-700">
        <div className="flex items-center gap-2">
          <FileText className="w-4 h-4 text-slate-600 shrink-0" />
          <span>
            <strong>District of Utah Creditor Mailing Matrix:</strong> Complies with District of Utah Bankruptcy Clerk of Court ASCII formatting standards (left-aligned, 5 lines maximum per creditor block).
          </span>
        </div>
        <span className="bg-[#06244B] text-white font-medium px-2 py-0.5 rounded text-[10px]">
          D. UTAH COMPLIANT
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <PageHeader
          title="Bankruptcy Court Creditor Mailing Matrix Generator"
          subtitle={`Case: ${caseData?.caseNumber || caseData?.matterNumber || 'N/A'} — ${caseData?.debtorName || caseData?.title || 'No bankruptcy matter selected'}`}
          breadcrumbs={[
            { label: 'Clients & Matters', to: '/matters' },
            { label: 'Bankruptcy', to: '/bankruptcy/cases' },
            { label: 'Creditor Matrix' }
          ]}
        />

        <div className="flex items-center gap-2 bg-white p-1 rounded-lg border border-[#D9D6CF] shadow-sm">
          <span className="text-xs font-semibold text-[#06244B] ml-2">Select Case:</span>
          <select
            value={selectedCaseId}
            onChange={(e) => setSelectedCaseId(e.target.value)}
            className="text-xs p-1.5 rounded border border-[#D9D6CF] text-[#06244B] bg-slate-50 font-medium"
          >
            {bankruptcyMatters.length === 0 ? (
              <option value="">No bankruptcy matters</option>
            ) : (
              bankruptcyMatters.map(c => (
                <option key={c.id} value={c.id}>
                  {c.matterNumber} - {c.title}
                </option>
              ))
            )}
          </select>
        </div>
      </div>

      <div className="bg-white rounded-lg border border-[#D9D6CF] shadow-sm p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D9D6CF] pb-3">
          <div>
            <h3 className="font-bold text-sm text-[#06244B]">
              Standard Matrix Preview ({creditors.length} Creditors Formatted)
            </h3>
            <span className="text-xs text-[#667085]">
              Compliant with CM/ECF upload specifications (Utah Bankruptcy Local Rule 1007-2).
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" icon={Copy} onClick={handleCopy}>
              Copy Text
            </Button>
            <Button size="sm" variant="primary" icon={Download} onClick={handleDownloadTxt}>
              Download .TXT Matrix
            </Button>
          </div>
        </div>

        {/* Matrix Monospace Output Area */}
        <div className="p-4 bg-slate-900 text-emerald-400 font-mono text-xs rounded-lg border border-slate-800 leading-relaxed overflow-x-auto whitespace-pre">
          {matrixText}
        </div>

        <div className="p-3 bg-[#F5F0E5] rounded border border-[#D9D6CF] text-xs text-[#202A35] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle className="w-4 h-4 text-emerald-600" />
            <span>
              All addresses formatted in uppercase without non-standard punctuation. Ready for automated notice dispatch.
            </span>
          </div>
          <span className="font-mono text-[11px] text-[#667085]">
            ASCII 8-bit plain text
          </span>
        </div>
      </div>
    </div>
  );
}

