import React, { useState, useEffect, useCallback } from 'react';
import { BookOpen, Clock, Search, ShieldCheck, AlertTriangle, RefreshCw } from 'lucide-react';
import { researchService } from '../../../services/researchService';
import { Button } from '../../../components/ui/Button';

export function MatterResearchPanel({ matter }) {
  const [loading, setLoading] = useState(false);
  const [chronologyData, setChronologyData] = useState(null);
  const [citationInput, setCitationInput] = useState('Utah R. Prof. Cond. 1.15');
  const [citationResult, setCitationResult] = useState(null);
  const [corpusQuery, setCorpusQuery] = useState('');
  const [authorities, setAuthorities] = useState([]);
  const [passageText, setPassageText] = useState('');
  const [depositionAnalysis, setDepositionAnalysis] = useState(null);

  const loadChronology = useCallback(async () => {
    if (!matter?.id) return;
    setLoading(true);
    try {
      const data = await researchService.getMatterChronology(matter.id);
      setChronologyData(data || null);
    } catch {
      setChronologyData(null);
    } finally {
      setLoading(false);
    }
  }, [matter?.id]);

  useEffect(() => {
    loadChronology();
    researchService.searchCorpus('').then(setAuthorities).catch(() => setAuthorities([]));
  }, [loadChronology]);

  const handleVerifyCitation = async (e) => {
    e.preventDefault();
    if (!citationInput.trim()) return;
    const res = await researchService.verifyCitation(citationInput).catch(() => null);
    setCitationResult(res);
  };

  const handleSearchCorpus = async (q) => {
    setCorpusQuery(q);
    const list = await researchService.searchCorpus(q).catch(() => []);
    setAuthorities(list);
  };

  const handleAnalyzePassage = async (e) => {
    e.preventDefault();
    if (!passageText.trim()) return;
    const res = await researchService
      .analyzeDeposition({
        passage: passageText,
        witnessName: 'Deponent',
        transcriptTitle: `${matter?.matterNumber || 'Matter'} Transcript`,
        pageNumber: 1,
        startLine: 1,
        endLine: 12,
      })
      .catch(() => null);
    setDepositionAnalysis(res);
  };

  return (
    <div className="space-y-6">
      {/* Case Summary & Chronology */}
      <div className="bg-white p-5 rounded border border-[#D9D6CF] shadow-subtle space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D9D6CF]/60 pb-3">
          <div>
            <h3 className="font-serif text-base font-bold text-[#06244B] flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#A4432B]" />
              Source-Linked Case Summary &amp; Chronology
            </h3>
            <p className="text-[11px] text-[#667085]">
              Compiled directly from matter records, OCR-indexed PDFs, communications, workflow stages, and tasks.
            </p>
          </div>
          <Button size="sm" variant="outline" icon={RefreshCw} onClick={loadChronology} disabled={loading}>
            {loading ? 'Building...' : 'Refresh Chronology'}
          </Button>
        </div>

        {chronologyData?.summary?.summaryBullets?.length > 0 && (
          <div className="p-3 bg-[#F5F0E5]/70 border border-[#D9D6CF] rounded text-xs space-y-1">
            {chronologyData.summary.summaryBullets.map((b, idx) => (
              <div key={idx} className="text-[#06244B] font-medium">
                • {b}
              </div>
            ))}
          </div>
        )}

        <div className="space-y-2 max-h-80 overflow-y-auto">
          {(chronologyData?.chronology || []).length === 0 ? (
            <p className="text-xs text-[#667085] py-4 text-center">
              No dated documents, communications, or tasks found yet to build a chronology.
            </p>
          ) : (
            chronologyData.chronology.map((entry, idx) => (
              <div key={idx} className="p-3 rounded border border-[#D9D6CF]/80 bg-white flex flex-col sm:flex-row sm:items-start justify-between gap-2 text-xs">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-[#A4432B]">{entry.eventDate}</span>
                    <span className="font-semibold text-[#06244B]">{entry.sourceDocument}</span>
                    {(entry.tags || []).slice(0, 2).map((t) => (
                      <span key={t} className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] text-[#344054]">
                        {t}
                      </span>
                    ))}
                  </div>
                  <p className="text-[#202A35] leading-relaxed">{entry.summary}</p>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Utah Authority & Citation Verification + Deposition Issue Spotter */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white p-5 rounded border border-[#D9D6CF] shadow-subtle space-y-3 text-xs">
          <h4 className="font-serif text-sm font-bold text-[#06244B] flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[#06244B]" />
            Citation Check Against the Built-in List
          </h4>
          <form onSubmit={handleVerifyCitation} className="flex gap-2">
            <input
              type="text"
              value={citationInput}
              onChange={(e) => setCitationInput(e.target.value)}
              placeholder="e.g. Utah Code Ann. § 78B-6-802"
              className="flex-1 p-2 border border-[#D9D6CF] rounded text-xs"
            />
            <Button size="sm" variant="primary" type="submit">
              Verify
            </Button>
          </form>

          {citationResult && (
            <div className={`p-3 rounded border ${citationResult.isVerified ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
              <div className="font-bold flex items-center gap-1.5">
                {citationResult.isVerified ? <ShieldCheck className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
                <span>{citationResult.isVerified ? 'In the built-in list' : citationResult.recommendedAuthority ? 'Not a full match' : 'Not in the built-in list'}</span>
              </div>
              <p className="mt-1 text-[11px]">
                {citationResult.isVerified
                  ? `${citationResult.authorityRecord?.title}. ${citationResult.warning || ''}`
                  : citationResult.warning}
              </p>
            </div>
          )}

          <div className="pt-2 border-t border-[#D9D6CF]/60 space-y-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#667085]" />
              <input
                type="text"
                value={corpusQuery}
                onChange={(e) => handleSearchCorpus(e.target.value)}
                placeholder="Filter the built-in list (confirm each entry at its source)..."
                className="w-full pl-8 pr-3 py-1.5 border border-[#D9D6CF] rounded text-xs"
              />
            </div>
            <div className="max-h-40 overflow-y-auto space-y-1.5">
              {authorities.map((a) => (
                <div key={a.citation} className="p-2 rounded bg-slate-50 border border-slate-200">
                  <div className="font-bold text-[#06244B]">{a.citation}</div>
                  <div className="text-[11px] text-[#475467]">{a.summaryOfLaw}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="bg-white p-5 rounded border border-[#D9D6CF] shadow-subtle space-y-3 text-xs">
          <h4 className="font-serif text-sm font-bold text-[#06244B]">Deposition Transcript Issue-Spotter</h4>
          <form onSubmit={handleAnalyzePassage} className="space-y-2">
            <textarea
              rows={4}
              value={passageText}
              onChange={(e) => setPassageText(e.target.value)}
              placeholder="Paste deposition testimony passage (checks admissions, pre-existing injury references, or contradictions)..."
              className="w-full p-2 border border-[#D9D6CF] rounded text-xs"
            />
            <Button size="sm" variant="primary" type="submit">
              Analyze Passage
            </Button>
          </form>

          {depositionAnalysis && (
            <div className="p-3 bg-blue-50 border border-blue-200 rounded space-y-1.5 text-blue-950">
              <div className="font-bold">Category: {depositionAnalysis.issueCategory} ({depositionAnalysis.lineRange})</div>
              <p className="text-[11px]">{depositionAnalysis.analysisNotes}</p>
              {(depositionAnalysis.followUpTasks || []).length > 0 && (
                <ul className="list-disc pl-4 text-[11px] space-y-0.5">
                  {depositionAnalysis.followUpTasks.map((t, i) => (
                    <li key={i}>{t}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
