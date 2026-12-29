const PRACTICE_AREA_PATHS = [
  '/personal-injury',
  '/immigration',
  '/bankruptcy',
  '/litigation',
  '/probate',
  '/family-law',
  '/criminal',
  '/appeals',
  '/evictions',
];

export const isPracticeAreaPath = (pathname) => PRACTICE_AREA_PATHS.some((path) => pathname.startsWith(path));
