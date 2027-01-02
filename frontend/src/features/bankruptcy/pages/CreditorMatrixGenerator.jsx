import React, { useState, useEffect } from 'react';
import { FileText, Download, CheckCircle, Copy } from 'lucide-react';
import { PageHeader } from '../../../components/shared/PageHeader';
import { Button } from '../../../components/ui/Button';
import { useMatters } from '../../../context/MatterContext';
import { useCaseChoice } from '../../../hooks/useCaseChoice';
import { useToast } from '../../../components/ui/Toast';
import { bankruptcyService } from '../../../services/bankruptcyService';

export function CreditorMatrixGenerator() {
  const { matters } = useMatters();
  const bankruptcyMatters = React.useMemo(
    () => (matters || []).filter((m) => m.practiceAreaId === 'pa-bk' || m.practiceAreaName?.toLowerCase().includes('bankruptcy')),
    [matters]
  );
  const [selectedCaseId, setSelectedCaseId] = useCaseChoice(bankruptcyMatters);
  const [matrix, setMatrix] = useState({ text: '', listed: 0, problems: [] });
  const [error, setError] = useState('');
  const { addToast } = useToast();

  const caseData = bankruptcyMatters.find(c => c.id === selectedCaseId) || bankruptcyMatters[0] || null;

  const caseId = caseData?.id;
  useEffect(() => {
    let current = true;
    setMatrix({ text: '', listed: 0, problems: [] });
    setError('');
    if (caseId) {
      bankruptcyService
        .getMailingMatrix(caseId)
        .then((m) => current && m && setMatrix(m))
        .catch((err) => current && setError(err?.message || 'The creditors could not be loaded.'));
    }
    return () => {
      current = false;
    };
  }, [caseId]);

  const matrixText = matrix.text;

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
    addToast('The creditor matrix was downloaded as a text file.', 'success');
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
            <strong>District of Utah Creditor Mailing Matrix:</strong> Plain ASCII text, left-aligned, 5 lines maximum per creditor block. Check the clerk's current format before uploading.
          </span>
        </div>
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
              Mailing matrix: {matrix.listed} {matrix.listed === 1 ? 'address' : 'addresses'}
            </h3>
            <span className="text-xs text-[#667085]">
              One block for each name and address. A creditor with several claims at one address is listed once; the claims stay separate on the schedules.
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" icon={Copy} onClick={handleCopy} disabled={!matrixText}>
              Copy Text
            </Button>
            <Button size="sm" variant="primary" icon={Download} onClick={handleDownloadTxt} disabled={!matrixText}>
              Download .TXT Matrix
            </Button>
          </div>
        </div>

        {error && <p role="alert" className="text-xs text-[#B42318]">{error}</p>}
        {matrix.problems.length > 0 && (
          <div className="p-3 bg-amber-50 rounded border border-amber-200 text-xs text-amber-900">
            <p className="font-semibold">Not in the list yet</p>
            <ul className="list-disc pl-5 mt-1 space-y-0.5">{matrix.problems.map((p) => <li key={p}>{p}</li>)}</ul>
          </div>
        )}

        {/* Matrix Monospace Output Area */}
        <div className="p-4 bg-slate-900 text-emerald-400 font-mono text-xs rounded-lg border border-slate-800 leading-relaxed overflow-x-auto whitespace-pre">
          {matrixText || 'No creditor with a complete address is saved yet.'}
        </div>

        <div className="p-3 bg-[#F5F0E5] rounded border border-[#D9D6CF] text-xs text-[#202A35] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle className="w-4 h-4 text-emerald-600" />
            <span>
              Capital letters, at most five lines of 40 characters each. Nothing is sent to the court or to a creditor from here.
            </span>
          </div>
          <span className="font-mono text-[11px] text-[#667085]">
            Plain text
          </span>
        </div>
      </div>
    </div>
  );
}

