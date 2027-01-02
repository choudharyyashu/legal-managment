import React, { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  ShieldAlert,
  UserCheck,
  Shield,
  Stethoscope,
  Briefcase,
  FileText,
  DollarSign,
  Calculator,
  ChevronRight,
  FolderOpen,
  Calendar,
  AlertCircle
} from 'lucide-react';
import { useMatters } from '../../../context/MatterContext';
import { OpenMatterNotice } from '../../../components/shared/OpenMatterNotice';
import { piService } from '../../../services/piService';

export const PI_NAV_ITEMS = [
  { label: 'PI Dashboard', path: '/personal-injury/dashboard', icon: LayoutDashboard },
  { label: 'Incident & Liability', path: '/personal-injury/incident-liability', icon: ShieldAlert },
  { label: 'Client & Damages', path: '/personal-injury/client-damages', icon: UserCheck },
  { label: 'Insurance Tracking', path: '/personal-injury/insurance', icon: Shield },
  { label: 'Medical Treatment & Records', path: '/personal-injury/medical-treatment', icon: Stethoscope },
  { label: 'Vendor Assignments', path: '/personal-injury/vendor-assignments', icon: Briefcase },
  { label: 'Demand Packages', path: '/personal-injury/demand-packages', icon: FileText },
  { label: 'Lien Register', path: '/personal-injury/lien-register', icon: DollarSign },
  { label: 'Settlement Calculator', path: '/personal-injury/settlement-calculator', icon: Calculator },
];

export function PINavigationHeader({
  activeCaseId,
  onCaseChange,
  cases = [],
  title,
  subtitle,
  actions
}) {
  const location = useLocation();
  const { activeMatter, setActiveMatter } = useMatters();

  // If a global activeMatter is set and exists in cases, automatically align activeCaseId if currently default
  useEffect(() => {
    if (activeMatter && onCaseChange && (!activeCaseId || activeCaseId === 'ALL')) {
      const match = cases.find(c => c.id === activeMatter.id || c.matterNumber === activeMatter.matterNumber);
      if (match) {
        onCaseChange(match.id);
      }
    }
  }, [activeMatter, cases, onCaseChange, activeCaseId]);

  // The open matter can belong to another practice area. Its records must not appear, or be saved, on a PI page.
  const isOtherArea = Boolean(activeCaseId) && activeCaseId !== 'ALL' && cases.length > 0 && !cases.some((c) => c.id === activeCaseId);
  useEffect(() => {
    if (isOtherArea) onCaseChange?.('ALL');
  }, [isOtherArea, onCaseChange]);

  const effectiveCaseId = isOtherArea ? 'ALL' : activeCaseId || (activeMatter ? cases.find(c => c.id === activeMatter.id || c.matterNumber === activeMatter.matterNumber)?.id : 'ALL');
  const selectedCase = cases.find(c => c.id === effectiveCaseId) || cases[0];

  // The matters list has no accident date, so it is read from the matter's incident record.
  const [fetchedIncident, setFetchedIncident] = useState({ matterId: null, date: '', location: '' });
  const selectedCaseId = selectedCase?.id;
  const caseHasDate = Boolean(selectedCase?.incidentDate || selectedCase?.dateOfLoss);
  useEffect(() => {
    if (!selectedCaseId || effectiveCaseId === 'ALL' || caseHasDate) return undefined;
    let alive = true;
    piService
      .getIncident(selectedCaseId)
      .then((res) => {
        if (!alive) return;
        const inc = res?.incident ?? res;
        setFetchedIncident({
          matterId: selectedCaseId,
          date: inc?.incidentDate ? String(inc.incidentDate).split('T')[0] : '',
          location: inc?.incidentLocation || '',
        });
      })
      .catch(() => {
        if (alive) setFetchedIncident({ matterId: selectedCaseId, date: '', location: '' });
      });
    return () => {
      alive = false;
    };
  }, [selectedCaseId, effectiveCaseId, caseHasDate]);
  const incidentFor = fetchedIncident.matterId === selectedCaseId ? fetchedIncident : { date: '', location: '' };

  const handleCaseSelect = (val) => {
    onCaseChange?.(val);
    if (val !== 'ALL') {
      const match = cases.find(c => c.id === val);
      if (match) {
        setActiveMatter(match.id);
      }
    }
  };

  return (
    <div className="mb-6 space-y-4">
      <OpenMatterNotice cases={cases} shownId={effectiveCaseId} area="a personal injury" />
      {/* Top Banner & Context Bar */}
      <div className="bg-[#06244B] text-white rounded-xl p-5 shadow-sm border border-[#0B356D]">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1 min-w-0 lg:flex-1 lg:min-w-[20rem]">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-semibold tracking-wider uppercase text-slate-300 font-mono">
              <span className="whitespace-nowrap">Specialty Practice</span>
              <ChevronRight className="w-3.5 h-3.5 text-[#A4432B] shrink-0" />
              <span className="text-white">Personal Injury &amp; Wrongful Death</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-serif font-bold text-white tracking-tight">
              {title || 'Personal Injury Workspace'}
            </h1>
            {subtitle && (
              <p className="text-xs sm:text-sm text-slate-300 max-w-2xl leading-relaxed">
                {subtitle}
              </p>
            )}
          </div>

          {/* Quick Case Switcher & Action Area */}
          <div className="flex flex-wrap items-center gap-2.5 lg:justify-end min-w-0">
            {cases.length > 0 && onCaseChange && (
              <div className="flex items-center gap-2 bg-[#041833] border border-[#0B356D] rounded-lg px-3 py-2 text-xs text-[#F5F0E5]">
                <FolderOpen className="w-4 h-4 text-[#A4432B]" />
                <span className="font-semibold text-slate-300">Active PI Matter:</span>
                <select
                  value={effectiveCaseId || ''}
                  onChange={(e) => handleCaseSelect(e.target.value)}
                  className="bg-transparent text-white font-medium focus:outline-none cursor-pointer pr-1 max-w-[210px] truncate"
                >
                  <option value="ALL" className="bg-[#06244B] text-white">All Active PI Matters ({cases.length})</option>
                  {cases.map((c) => (
                    <option key={c.id} value={c.id} className="bg-[#06244B] text-white">
                      {c.matterNumber} – {c.clientName || c.title}{c.accidentType ? ` (${c.accidentType.split(' ')[0]})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
          </div>
        </div>

        {/* Selected Matter Quick Metadata Strip */}
        {selectedCase && effectiveCaseId !== 'ALL' && (
          <div className="mt-4 pt-3 border-t border-[#0B356D]/80 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs text-slate-300">
            <div>
              <span className="text-slate-400 block">Lead Matter:</span>
              <span className="font-semibold text-white truncate block">
                {selectedCase.matterTitle || selectedCase.title || activeMatter?.title || selectedCase.clientName}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">Accident Date &amp; Location:</span>
              <span className="font-semibold text-white truncate block">
                {selectedCase.incidentDate || selectedCase.dateOfLoss || incidentFor.date || 'Not entered yet'}
                {(selectedCase.incidentLocation || incidentFor.location) ? ` • ${(selectedCase.incidentLocation || incidentFor.location).split(',')[0]}` : ''}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">Case Status:</span>
              <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold bg-[#A4432B] text-white mt-0.5">
                {selectedCase.status || 'Active'}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">Utah SoL Bar Date:</span>
              <span className="font-semibold text-amber-300 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5" />
                {selectedCase.statuteOfLimitations || 'Pending Attorney Review'}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* 9 Dedicated Navigation Tabs */}
      <div className="bg-white rounded-xl border border-[#EAECF0] shadow-sm p-1.5">
        <nav className="flex items-center gap-1 overflow-x-auto no-scrollbar sm:flex-wrap pb-1 sm:pb-0">
          {PI_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = location.pathname === item.path;

            return (
              <NavLink
                key={item.path}
                to={item.path}
                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors duration-150 ${isActive
                    ? 'bg-[#06244B] text-white shadow-sm'
                    : 'text-[#667085] hover:text-[#06244B] hover:bg-slate-100'
                  }`}
              >
                <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-[#A4432B]' : 'text-[#667085]'}`} />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
      </div>
    </div>
  );
}

