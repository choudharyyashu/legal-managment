const day = (value) => (value ? new Date(value).toISOString().split('T')[0] : '');

/**
 * Court, judge and next date of a matter. What was saved in the Litigation Workspace (matter.court) comes first,
 * then what was typed on the matter itself.
 */
export function courtFacts(matter) {
  const court = matter.court || {};
  return {
    courtName: court.courtName || matter.courtName || '',
    judge: court.judge || matter.judge || '',
    nextDate: court.nextDate || day(matter.nextCourtDate),
    nextDateType: court.nextDate ? court.nextDateType : matter.nextCourtDate ? 'Date on the matter has passed' : '',
    isUpcoming: Boolean(court.nextDate),
  };
}
