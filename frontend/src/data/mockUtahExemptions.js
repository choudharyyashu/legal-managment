// Kinds of property for the exemptions worksheet.
// No dollar limits or citations are stored here: the attorney enters the current ones.

export const UTAH_EXEMPTION_CATEGORIES = [
  { id: 'homestead', name: 'Homestead (Primary Residence)' },
  { id: 'motor-vehicle', name: 'Motor Vehicle' },
  { id: 'tools-of-trade', name: 'Tools of the Trade / Professional Equipment' },
  { id: 'household-furnishings', name: 'Household Goods, Furniture & Appliances' },
  { id: 'retirement-accounts', name: 'Retirement Accounts (ERISA, 401k, 403b, IRA)' },
  { id: 'other', name: 'Other Property' },
];

/** exemptionLimit: a dollar amount, or null when the law sets no dollar limit. Returns null while it is not entered. */
export const calculateExemptionEquity = ({ fairMarketValue, securedLiens, exemptionLimit }) => {
  const noLimit = exemptionLimit === null;
  if (!noLimit && (exemptionLimit === '' || exemptionLimit === undefined || !(Number(exemptionLimit) >= 0))) return null;

  const fmv = Number(fairMarketValue) || 0;
  const liens = Number(securedLiens) || 0;
  const rawEquity = Math.max(0, fmv - liens);
  const appliedExemption = noLimit ? rawEquity : Math.min(rawEquity, Number(exemptionLimit));
  const unexemptExposedEquity = rawEquity - appliedExemption;

  return {
    fairMarketValue: fmv,
    securedLiens: liens,
    rawEquity,
    appliedExemption,
    unexemptExposedEquity,
    isFullyProtected: unexemptExposedEquity === 0,
  };
};
