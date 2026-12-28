/** The court facts saved in the Litigation Workspace, as a matter list shows them. */
export const COURT_SUMMARY_SELECT = {
  courtName: true,
  presidingJudge: true,
  trialDate: true,
  hearings: { orderBy: { hearingDate: 'asc' as const }, select: { hearingDate: true, hearingType: true, judgeName: true, status: true } },
};

export interface CourtSummary {
  courtName: string | null;
  judge: string | null;
  /** The next hearing or trial from today on, as YYYY-MM-DD. */
  nextDate: string | null;
  nextDateType: string | null;
}

const NOT_HAPPENING = /cancel|vacat|complete|held|continued|postpone/i;
const day = (d: Date | string) => new Date(d).toISOString().split('T')[0];

export function courtSummary(litigationCase: any, matterCourtDate?: Date | string | null): CourtSummary {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver' }).format(new Date());
  const hearings = (litigationCase?.hearings ?? []).filter((h: any) => !NOT_HAPPENING.test(h.status || ''));
  const upcoming = [
    ...hearings.map((h: any) => ({ date: day(h.hearingDate), type: h.hearingType, judge: h.judgeName })),
    ...(litigationCase?.trialDate ? [{ date: day(litigationCase.trialDate), type: 'Trial', judge: null }] : []),
    ...(matterCourtDate ? [{ date: day(matterCourtDate), type: 'Court date on the matter', judge: null }] : []),
  ]
    .filter((d) => d.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  return {
    courtName: litigationCase?.courtName || null,
    judge: litigationCase?.presidingJudge || upcoming.find((d) => d.judge)?.judge || null,
    nextDate: upcoming[0]?.date ?? null,
    nextDateType: upcoming[0]?.type ?? null,
  };
}
