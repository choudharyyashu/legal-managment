export function getDefaultDistrictAndFormDetails(chapter = 'Chapter 7') {
  const formByChapter = {
    'Chapter 7': {
      applicableFormNumber: 'Official Form 101 / Form 122A-1 & 122A-2',
      formEdition: 'Rev. 12/25 Official Bankruptcy Forms',
      formEditionDate: '2025-12-01',
    },
    'Chapter 13': {
      applicableFormNumber: 'Official Form 101 / Form 122C-1 & UT Local Form 2083-1',
      formEdition: 'Rev. 12/25 Official & District Local Forms',
      formEditionDate: '2025-12-01',
    },
    'Chapter 11': {
      applicableFormNumber: 'Official Form 201 / Form 425A (Subchapter V Plan)',
      formEdition: 'Rev. 12/25 Non-Individual Reorganization Forms',
      formEditionDate: '2025-12-01',
    },
  };

  const selected = formByChapter[chapter] || formByChapter['Chapter 7'];
  return {
    courtDistrict: 'District of Utah',
    courtDivision: 'Salt Lake City Division (Central)',
    applicableFormNumber: selected.applicableFormNumber,
    formEdition: selected.formEdition,
    formEditionDate: selected.formEditionDate,
    lastVerifiedDate: '2026-03-18',
  };
}

export function getDefaultPostFilingAdmin(caseItem = {}) {
  const isLiquidation = caseItem.chapter === 'Chapter 7';
  return {
    trusteeNotices: [],
    meetings341: [],
    objections: [],
    planConfirmation: {
      planSubmissionDate: isLiquidation ? 'N/A (Chapter 7 Liquidation)' : 'Pending Filing',
      confirmationHearingDate: isLiquidation ? 'N/A' : (caseItem.confirmationHearingDate || 'To Be Scheduled'),
      planStatus: isLiquidation ? 'Not Applicable (Ch. 7)' : 'Draft / Pending Submission',
      confirmationStatus: isLiquidation ? 'N/A — No Repayment Plan' : 'Pending',
      relatedNotes: isLiquidation
        ? 'Chapter 7 liquidation case; no repayment plan confirmation hearing required under 11 U.S.C. Chapter 7.'
        : 'Initial plan confirmation milestones will update once the Chapter plan and hearing notice are docketed.',
    },
    caseEvents: [],
  };
}
