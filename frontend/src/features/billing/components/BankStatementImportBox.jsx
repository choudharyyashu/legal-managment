import React, { useState } from 'react';
import { Upload, CheckCircle2, AlertTriangle, FileSpreadsheet } from 'lucide-react';
import { reconciliationService } from '../../../services/reconciliationService';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { formatCurrency } from '../../../utils/formatCurrency';

export function BankStatementImportBox({
  accountScope,
  reconciliationMonth,
  trustBankAccountId = null,
  onMatchedApplied,
}) {
  const { addToast } = useToast();
  const [fileName, setFileName] = useState('');
  const [csvText, setCsvText] = useState('');
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState(null);

  const handleFilePick = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    const text = await file.text();
    setCsvText(text);
  };

  const handleImport = async () => {
    if (!csvText.trim()) {
      addToast('Choose a bank statement CSV file or paste CSV rows first.', 'warning');
      return;
    }
    setImporting(true);
    try {
      const res = await reconciliationService.importBankStatement({
        accountScope,
        reconciliationMonth,
        fileName: fileName || `${accountScope.toLowerCase()}-${reconciliationMonth}.csv`,
        csvText,
        ...(trustBankAccountId ? { trustBankAccountId } : {}),
      });
      setResult(res);
      addToast(
        `Statement processed: ${res.matchedCount} matched, ${res.unmatchedCount} unmatched, ${res.duplicateCount} duplicate(s) skipped.`,
        res.matchedCount > 0 ? 'success' : 'info'
      );
      if (onMatchedApplied && Array.isArray(res.matchedItemIds) && res.matchedItemIds.length > 0) {
        await onMatchedApplied(res.matchedItemIds, res);
      }
    } catch (err) {
      addToast(err?.response?.data?.error?.message || err?.message || 'Failed to import bank statement CSV.', 'error');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="p-3.5 bg-[#FAF8F5] border border-[#D9D6CF] rounded-lg space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="w-4 h-4 text-[#06244B]" />
          <span className="font-bold text-[#06244B]">
            Import Bank Statement CSV ({accountScope === 'TRUST' ? 'IOLTA Trust' : 'Operating 1010'})
          </span>
        </div>
        <span className="text-[11px] text-[#667085]">
          Columns: Date, Description, Amount (or Debit/Credit), Reference • SHA-256 duplicate protection
        </span>
      </div>

      <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={handleFilePick}
          className="text-xs file:mr-2 file:py-1.5 file:px-3 file:rounded file:border file:border-[#D9D6CF] file:bg-white file:text-[#06244B] file:font-semibold"
        />
        <Button size="sm" variant="primary" icon={Upload} onClick={handleImport} disabled={importing || !csvText.trim()}>
          {importing ? 'Matching Rows...' : 'Import & Auto-Match'}
        </Button>
      </div>

      {result && (
        <div className="p-2.5 bg-white border border-[#D9D6CF] rounded space-y-2">
          <div className="flex flex-wrap gap-3 font-semibold text-[11px]">
            <span className="text-[#06244B]">Total Rows: {result.totalRows}</span>
            <span className="text-emerald-700 inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" /> Matched: {result.matchedCount}
            </span>
            <span className="text-amber-700 inline-flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5" /> Unmatched Exceptions: {result.unmatchedCount}
            </span>
            <span className="text-[#667085]">Duplicates Skipped: {result.duplicateCount}</span>
          </div>
          {Array.isArray(result.lines) && result.lines.some((l) => l.matchStatus === 'UNMATCHED') && (
            <div className="max-h-28 overflow-y-auto border-t border-slate-100 pt-1.5 space-y-1 text-[11px]">
              <div className="font-semibold text-amber-800">Unmatched Bank Lines:</div>
              {result.lines
                .filter((l) => l.matchStatus === 'UNMATCHED')
                .map((l, idx) => (
                  <div key={idx} className="flex justify-between text-[#475467]">
                    <span>
                      {l.isoDate} — {l.description}
                    </span>
                    <span className="font-mono font-semibold">
                      {l.lineType === 'CREDIT' ? '+' : '-'}
                      {formatCurrency(l.amount)}
                    </span>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
