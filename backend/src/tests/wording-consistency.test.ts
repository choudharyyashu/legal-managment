/** Typed wording against the matter record. No database, no files. */
import assert from 'node:assert/strict';
import { findWordingConflicts, matterFacts, toIsoDay, typedIncidentDateConflict } from '../modules/documents/drafts/wording-consistency.js';

const facts = matterFacts({
  matterNumber: '26-PI-0105',
  client: { name: 'Elena Zylber' },
  incidents: [{ incidentDate: new Date('2026-12-15T00:00:00Z') }],
  insurancePolicies: [{ insuredName: 'Kiran Apex Transport LLC', claimNumber: 'CLM-2026-8841', policyNumber: 'POL-55-1234' }],
  settlementDisbursements: [{ versions: [{ grossSettlementAmount: '100000.00' }] }],
});
const kinds = (text: string) => findWordingConflicts(text, facts).map((c) => c.kind);
let passed = 0;
const check = (text: string, expected: string[]) => {
  assert.deepEqual(kinds(text), expected, text);
  passed++;
};

// The sentence the client found in the approved letter DFT-26-0097
check('Please be advised that Heugly & Bludworth represents Elena Zylber regarding the October 15, 2026 motor vehicle collision.', ['INCIDENT_DATE']);

for (const wrong of [
  'the collision on October 15, 2026',
  'The crash that occurred in Salt Lake City on or about Oct. 15, 2026 caused injuries.',
  'the accident of 10/15/2026',
  'Date of accident: 2026-10-15',
  'She was injured on 15 October 2026.',
  'the October 15th, 2026 truck accident',
]) check(wrong, ['INCIDENT_DATE']);

for (const right of [
  'regarding the December 15, 2026 motor vehicle collision.',
  'the collision that occurred on 12/15/2026',
  'She was treated on December 20, 2026 after the accident.',
  'Our letter dated December 24, 2026 regarding the accident',
  'She had a prior accident on January 3, 2020.',
  'Records from January 1, 2020 to December 20, 2026',
  'The accident was reported to the carrier on December 18, 2026.',
  'Your response is due January 15, 2027.',
]) check(right, []);

check('The firm represents Maria Lopez in this matter.', ['CLIENT_NAME']);
check('We represent Ms. Zylber.', []);
check('Our firm represents Elena M. Zylber.', []);
check('Your insured, Beta Freight Inc, caused the crash.', ['INSURED_NAME']);
check('Your insured, Kiran Apex Transport, caused the crash.', []);
check('Claim No. CLM-2026-9999', ['CLAIM_NUMBER']);
check('Claim number: clm 2026', []);
check('Claim number CLM-2026-8841, policy number POL-55-1234', []);
check('See matter 26-PI-0102.', ['MATTER_NUMBER']);
check('See related matter 26-PI-0102.', []);
check('The case settled for $95,000.00.', ['SETTLEMENT_AMOUNT']);
check('The case settled for $100,000.', []);
check('Dear [Client Name], on behalf of {{Client.Name}}', ['UNFILLED_PLACEHOLDER', 'UNFILLED_PLACEHOLDER']);

// Nothing on the record, nothing to compare with
assert.deepEqual(findWordingConflicts('the October 15, 2026 collision', matterFacts({})), []);
assert.equal(typedIncidentDateConflict({ accident_date: '2026-12-15' }, facts), null);
assert.equal(typedIncidentDateConflict({ accident_date: '2026-10-15' }, facts)?.kind, 'INCIDENT_DATE');
assert.equal(toIsoDay('February 30, 2026'), null);
assert.equal(toIsoDay('Sept. 5, 2026'), '2026-09-05');
passed += 5;
console.log(`wording-consistency: ${passed} passed`);
