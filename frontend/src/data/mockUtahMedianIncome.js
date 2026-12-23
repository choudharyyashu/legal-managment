// Compares income with the median family income that the attorney enters.
// No median figures are stored here: the U.S. Trustee Program changes them, so an old copy gives a wrong result.

export const evaluateMeansTest = (householdSize, grossMonthlyIncome, annualMedian) => {
  const median = Number(annualMedian);
  if (!(median > 0)) return null;

  const annualizedIncome = (Number(grossMonthlyIncome) || 0) * 12;
  return {
    householdSize,
    grossMonthlyIncome: Number(grossMonthlyIncome) || 0,
    annualizedIncome,
    medianAnnualThreshold: median,
    medianMonthlyThreshold: median / 12,
    isBelowMedian: annualizedIncome <= median,
  };
};
