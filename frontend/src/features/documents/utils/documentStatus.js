/** What people read for the review states the backend reports. Only ATTORNEY_APPROVED may ever read as approved. */
export const REVIEW_STATES = {
  DRAFT: { label: 'Draft', hint: 'Required information is still missing.', tone: 'bg-slate-100 text-slate-700 border-slate-300' },
  TECHNICALLY_GENERATED: {
    label: 'Generated, not reviewed',
    hint: 'All fields are filled in. No attorney has reviewed this document.',
    tone: 'bg-sky-100 text-sky-800 border-sky-200',
  },
  AWAITING_ATTORNEY_REVIEW: {
    label: 'Awaiting attorney review',
    hint: 'Sent to the attorney. No decision yet.',
    tone: 'bg-amber-100 text-amber-800 border-amber-200',
  },
  ATTORNEY_APPROVED: { label: 'Attorney approved', hint: 'Approved. The approved file is kept as it is.', tone: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  REJECTED: { label: 'Rejected', hint: 'The attorney rejected this document.', tone: 'bg-rose-100 text-rose-800 border-rose-200' },
  NEEDS_CORRECTION: {
    label: 'Needs correction',
    hint: 'Sent back by the attorney, or the matter changed after it was made.',
    tone: 'bg-orange-100 text-orange-800 border-orange-200',
  },
  CANDIDATE: { label: 'New version, not in use', hint: 'Compare it with the earlier draft and accept or discard it.', tone: 'bg-violet-100 text-violet-800 border-violet-200' },
  REPLACED: { label: 'Replaced', hint: 'A newer version is in use.', tone: 'bg-slate-100 text-slate-600 border-slate-200' },
};

/** A server without review states: only what its stored status proves. */
const FROM_STATUS = {
  Approved: 'ATTORNEY_APPROVED',
  Sent: 'ATTORNEY_APPROVED',
  Signed: 'ATTORNEY_APPROVED',
  Finalized: 'ATTORNEY_APPROVED',
  Rejected: 'REJECTED',
  Candidate: 'CANDIDATE',
  Superseded: 'REPLACED',
  Archived: 'REPLACED',
};

export const reviewStateOf = (draft) => draft?.reviewState || FROM_STATUS[draft?.status] || 'DRAFT';

/** The firm's legal text for a document type, separate from the review of any one document. */
export const WORDING_STATES = {
  NOT_NEEDED: { label: 'No firm wording needed', tone: 'bg-slate-100 text-slate-700 border-slate-200' },
  PER_DRAFT: { label: 'Attorney writes it in each draft', tone: 'bg-slate-100 text-slate-700 border-slate-200' },
  AWAITING_WORDING: { label: 'Attorney wording pending', tone: 'bg-amber-100 text-amber-800 border-amber-200' },
  INCOMPLETE: { label: 'Wording incomplete', tone: 'bg-amber-100 text-amber-800 border-amber-200' },
  AWAITING_REVIEW: { label: 'Wording awaiting approval', tone: 'bg-sky-100 text-sky-800 border-sky-200' },
  APPROVED: { label: 'Wording approved', tone: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  REJECTED: { label: 'Wording rejected', tone: 'bg-rose-100 text-rose-800 border-rose-200' },
  NO_APPROVAL_RECORD: { label: 'No approval on record', tone: 'bg-orange-100 text-orange-800 border-orange-200' },
};

const roleOf = (user) => String(user?.role || '').toLowerCase();
export const isAttorney = (user) => ['attorney', 'super_admin'].includes(roleOf(user));
export const may = (user, permission) => roleOf(user) === 'super_admin' || Boolean(user?.permissions?.includes(permission));

const NOT_A_GAP = ['TRANSMISSION_EVIDENCE', 'SIGNATURE_EVIDENCE', 'REJECTION_NOTICE', 'STALE_SOURCE_NOTICE'];
export const gapsOf = (draft) => (Array.isArray(draft?.missingFieldsFlags) ? draft.missingFieldsFlags : []).filter((x) => x && !NOT_A_GAP.includes(x.type));
export const isWordingGap = (gap) => gap?.reason === 'APPROVED_WORDING_REQUIRED';
