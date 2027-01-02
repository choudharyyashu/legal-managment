/**
 * Every practice area from its first event to its closing, on a real database and the real HTTP API, with fictional
 * people. Each step states its input, the expected result and the actual one. Set REPORT_FILE to keep them as a table.
 */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { courtDate, Span } from '../modules/practice-areas/court-days.js';
import { addDays, firmDay } from '../utils/firm-time.js';
import { startIsolated } from './isolated-harness.js';

interface Step { area: string; matter: string; what: string; input: string; expected: string; actual: string; ok: boolean }

async function main() {
  const t = await startIsolated({ backgroundDrafts: true });
  const { prisma, api, tokens, users, newClient, newMatter, signInAgain, test, finish } = t;
  const PL = tokens.paralegal;
  const published = await api('POST', '/documents/automations/publish-content', tokens.super_admin, { dryRun: false });
  assert.equal(published.status, 200, published.message);
  const client = await newClient('Journey Client');
  const today = firmDay();
  const day = (n: number) => addDays(today, n);
  const steps: Step[] = [];
  const text = (v: any) => (typeof v === 'string' ? v : JSON.stringify(v));

  /** One line of the report. Fails when the actual result is not the expected one. */
  const journey = (area: string, m: any) => {
    const check = (what: string, input: any, expected: any, actual: any) => {
      const ok = JSON.stringify(actual) === JSON.stringify(expected);
      steps.push({ area, matter: m.matterNumber, what, input: text(input), expected: text(expected), actual: text(actual), ok });
      assert.deepEqual(actual, expected, `${area}: ${what}`);
    };
    const base = `/case-path/matter/${m.id}`;
    const call = async (method: string, url: string, body?: any, token = tokens.attorney) => {
      const r = await api(method, url, token, body);
      assert.ok(r.status < 300, `${area}: ${method} ${url} ${JSON.stringify(body)}: ${r.status} ${r.message}`);
      return r.data;
    };
    const path = () => call('GET', base);
    const event = (id: string, date: string, detail?: string) => call('PUT', `${base}/events/${id}`, { date, ...(detail ? { detail } : {}) });
    const add = (list: string, body: any, token?: string) => call('POST', `${base}/lists/${list}`, body, token);
    const due = async (key: string) => (await path()).deadlines.find((d: any) => d.key === key || d.key.startsWith(`${key}:`));
    /** The date follows from the event, its task carries the same date, and it waits for an attorney. */
    const rule = async (key: string, from: string, span: Span, label: string) => {
      const d = await due(key);
      assert.ok(d, `${area}: ${key} is missing`);
      const task = d.task && (await prisma.task.findFirstOrThrow({ where: { taskCode: d.task.code } }));
      const expected = courtDate(from, span);
      check(`Deadline: ${label}`, { from, count: span }, { due: expected, taskDue: expected, review: 'needed' },
        { due: d.due, taskDue: task ? task.dueDate.toISOString().slice(0, 10) : 'no task', review: d.review ? 'done' : 'needed' });
      return d;
    };
    /** The same page after signing out and in again. */
    const reopen = async () => {
      const before = await path();
      await signInAgain('attorney');
      check('Open the record again after signing out and in', 'sign out, sign in, open', 'same record', JSON.stringify(await path()) === JSON.stringify(before) ? 'same record' : 'different record');
    };
    const mayNot = async (what: string, method: string, url: string, body: any, token = PL) =>
      check(`Permission: ${what}`, `${method} as another role`, 403, (await api(method, url, token, body)).status);
    const refused = async (what: string, method: string, url: string, body: any, code = 400) =>
      check(`Refused: ${what}`, body, code, (await api(method, url, tokens.attorney, body)).status);
    const document = async (catalogId: string, because: string) => {
      const until = Date.now() + 30000;
      let found: any = null;
      while (!found && Date.now() < until) {
        found = await prisma.documentDraft.findFirst({ where: { matterId: m.id, template: { templateCode: { contains: catalogId } } }, select: { status: true } });
        if (!found) await new Promise((done) => setTimeout(done, 250));
      }
      check(`Document starts: ${because}`, because, `${catalogId} draft`, found ? `${catalogId} draft` : 'no draft');
    };
    const close = async (missing: string[]) => {
      const r = await api('PUT', `/matters/${m.id}`, tokens.attorney, { status: 'Concluded' });
      const details = r.body?.error?.details || r.body?.details || {};
      check('Closing names what is missing', { status: 'Concluded' }, missing, r.code === 'MATTER_HAS_OPEN_ITEMS' ? details.practiceItems : [`${r.status} ${r.code}`]);
    };
    const conclude = async () => {
      check('Nothing of the practice area is missing any more', 'open the closing list', [], (await path()).closing);
      const r = await api('PUT', `/matters/${m.id}`, tokens.attorney, { status: 'Concluded', confirmOpenItems: true });
      check('The matter is closed', { status: 'Concluded' }, 'Concluded', r.status < 300 ? (await prisma.matter.findUniqueOrThrow({ where: { id: m.id } })).status : `${r.status} ${r.message}`);
    };
    return { check, call, path, event, add, due, rule, reopen, mayNot, refused, document, close, conclude, base };
  };
  const open = async (area: string, title: string, extra: object = {}) => newMatter(client.id, area, title, extra);

  await test('Appeals: order, notice, record, briefs, decision, mandate', async () => {
    const m = await open('pa-app', 'State v. Journey');
    const j = journey('Appeals', m);
    const url = `/appeals/matter/${m.id}`;
    const order = day(-20);
    await j.refused('an order without saying which', 'PUT', `${j.base}/events/order`, { date: order });
    await j.refused('an order in the future', 'PUT', `${j.base}/events/order`, { date: day(1), detail: 'x' });
    await j.event('order', order, 'Final judgment of 3rd District Court');
    await j.rule('app-notice', order, { days: 30 }, 'notice of appeal');
    await j.event('order', day(-15), 'Final judgment of 3rd District Court');
    const moved = await j.rule('app-notice', day(-15), { days: 30 }, 'notice of appeal after the order date was corrected');
    j.check('The old date stays visible', 'order date corrected', courtDate(order, { days: 30 }), moved.previousDue);
    await j.mayNot('a paralegal cannot confirm a date', 'POST', `${j.base}/deadlines/app-notice/confirm`, {});
    await j.refused('another date without a reason', 'POST', `${j.base}/deadlines/app-notice/confirm`, { date: day(5) });
    await j.call('POST', `${j.base}/deadlines/app-notice/confirm`, { note: 'Checked against the docket' });
    j.check('Attorney review is recorded', 'attorney confirms', 'Checked against the docket', (await j.due('app-notice')).review.note);
    await j.event('order', day(-14), 'Final judgment of 3rd District Court');
    j.check('A new order date needs a new review', { order: day(-14) }, null, (await j.due('app-notice')).review);

    j.check('Required facts are asked for first', 'notice of appeal without case details', 'CASE_DETAILS_REQUIRED', (await api('PUT', `${j.base}/events/notice`, tokens.attorney, { date: day(-10) })).code);
    await j.call('POST', url, { appellateCourt: 'Utah Court of Appeals', status: 'Notice filed', appellantRole: 'Appellant', appellateDocketNumber: '20270001-CA' });
    await j.refused('a notice before the order', 'PUT', `${j.base}/events/notice`, { date: day(-16) });
    await j.event('notice', day(-10));
    const notice = await j.due('app-notice');
    j.check('The task is completed when the notice is filed', { notice: day(-10) }, 'Completed', notice.task.status);
    await j.rule('app-docketing', day(-10), { days: 21 }, 'docketing statement');
    await j.event('docketing', day(-8));
    await j.rule('app-transcript', day(-8), { days: 21 }, 'transcript');
    await j.event('transcript', day(-7));
    await j.event('briefing', day(-6));
    await j.rule('app-opening', day(-6), { days: 40 }, "appellant's brief");
    await j.call('POST', `${j.base}/deadlines/app-opening/confirm`, {});
    j.check('The confirmed date is the one in the docket', 'attorney confirms', courtDate(day(-6), { days: 40 }), String((await j.call('GET', url)).openingBriefDeadline).slice(0, 10));
    await j.event('openingBrief', day(-5));
    await j.rule('app-appellee', day(-5), { days: 30 }, "appellee's brief");
    await j.event('appelleeBrief', day(-4));
    await j.rule('app-reply', day(-4), { days: 30 }, 'reply brief');
    await j.event('replyBrief', day(-3));
    await j.event('argument', day(-3));
    await j.close(['No decision is recorded', 'No remittitur (mandate) is recorded']);
    await j.event('decision', day(-2), 'Affirmed');
    await j.rule('app-rehearing', day(-2), { days: 14 }, 'petition for rehearing');
    await j.document('CAT-290', 'the decision is recorded');
    await j.event('remittitur', day(-1));
    await j.reopen();
    await j.conclude();
  });

  await test('Probate: all seven stages', async () => {
    const m = await open('pa-prob', 'Estate of Journey');
    const j = journey('Probate', m);
    const url = `/probate/matter/${m.id}`;
    await j.refused('estate without the date of death', 'POST', url, { decedentName: 'Ada Journey' });
    await j.call('POST', url, { decedentName: 'Ada Journey', dateOfDeath: day(-60), hasWill: true });
    await j.mayNot('a paralegal cannot record an appointment', 'PUT', `${j.base}/events/appointment`, { date: day(-25) });
    await j.event('petition', day(-28));
    await j.event('appointment', day(-25));
    await j.rule('pro-inventory', day(-25), { months: 3 }, 'inventory');
    await j.rule('pro-heirs', day(-25), { days: 30 }, 'notice to heirs');
    await j.event('heirsTold', day(-24));
    await j.event('published', day(-20));
    await j.rule('pro-claims-end', day(-20), { months: 3 }, 'last day for claims');
    await j.rule('pro-claims-answer', day(-20), { months: 3, days: 60 }, 'answer to claims');
    const asset = await j.call('POST', `${url}/assets`, { assetType: 'Bank Account', description: 'Savings', estimatedValue: 10000 });
    await j.call('POST', `${url}/beneficiaries`, { name: 'Kim Journey', relationship: 'Child', sharePercent: 100 });
    const claim = await j.call('POST', `${url}/claims`, { claimantName: 'City Hospital', claimAmount: 1200, receivedDate: day(-15) });
    await j.document('CAT-233', 'a creditor claim is entered');
    await j.event('inventory', day(-12));
    await j.close(['No final accounting is recorded', 'The distribution is not recorded as made', 'The discharge of the personal representative is not recorded', '1 creditor claim has no decision']);
    await j.call('PATCH', `${url}/claims/${claim.id}`, { status: 'Allowed', allowedAmount: 1000, decisionDate: day(-11) });
    await j.document('CAT-234', 'the claim is allowed');
    await j.event('claimsReviewed', day(-11));
    for (const [entryType, amount] of [['OPENING_BALANCE', 10000], ['DISBURSEMENT', 1000], ['DISTRIBUTION', 8900]] as const) {
      await j.call('POST', `${url}/account-entries`, { entryDate: day(-10), entryType, amount, description: entryType });
    }
    await j.call('PATCH', `${url}/claims/${claim.id}`, { paidAmount: 1000, paidDate: day(-10) });
    await j.event('taxes', day(-9));
    await j.event('accounting', day(-8));
    await j.event('distributionApproved', day(-7));
    await j.event('distributed', day(-6));
    await j.event('closingFiled', day(-5));
    await j.close(['The discharge of the personal representative is not recorded', 'The estate account shows $100.00 instead of zero']);
    await j.call('POST', `${url}/account-entries`, { entryDate: day(-6), entryType: 'DISTRIBUTION', amount: 100, description: 'Last payment' });
    await j.event('discharge', day(-2), 'Order of discharge');
    const stages = new Set((await j.path()).events.filter((e: any) => e.date).map((e: any) => e.stage));
    j.check('All seven stages are recorded', 'twelve events', 7, stages.size);
    assert.ok(asset.id);
    await j.reopen();
    await j.conclude();
  });

  await test('Family: parties, children, disclosures, temporary orders, decree', async () => {
    const m = await open('pa-fam', 'Journey v. Journey');
    const j = journey('Family Law', m);
    const url = `/family-law/matter/${m.id}`;
    await j.refused('a family case without its type', 'POST', url, { notes: 'x' });
    await j.call('POST', url, { caseType: 'Divorce', hasMinorChildren: true });
    await j.mayNot('a paralegal cannot add a party', 'POST', `${j.base}/lists/parties`, { name: 'X', role: 'Other' });
    await j.refused('a party without a role', 'POST', `${j.base}/lists/parties`, { name: 'Sam Journey' });
    await j.add('parties', { name: 'Sam Journey', role: 'Petitioner', isClient: true });
    await j.add('parties', { name: 'Lee Journey', role: 'Respondent', attorneyName: 'R. Counsel' });
    await j.refused('a child born in the future', 'POST', `${j.base}/lists/children`, { name: 'Kid', birthDate: day(40), livesWith: 'Petitioner' });
    await j.add('children', { name: 'Kid Journey', birthDate: '2018-05-04', livesWith: 'Petitioner', parentTime: 'Every other weekend' });
    await j.event('petition', day(-29));
    await j.rule('fam-waiting', day(-29), { days: 30 }, 'waiting period');
    await j.event('served', day(-20));
    await j.rule('fam-answer', day(-20), { days: 21 }, 'answer');
    await j.event('answer', day(-10));
    await j.rule('fam-disclosure', day(-10), { days: 14 }, 'financial declaration');
    const row = await j.add('disclosures', { party: 'Respondent', documentType: 'Financial declaration', dueDate: day(4), status: 'Requested' });
    await j.rule('fam-disclosure-row', day(4), { days: 0 }, 'disclosure of the other party');
    await j.close(['No decree or final order is recorded', '1 financial disclosure is still open']);
    await j.refused('received without a date', 'PATCH', `${j.base}/lists/disclosures/${row.id}`, { status: 'Received' });
    await j.call('PATCH', `${j.base}/lists/disclosures/${row.id}`, { status: 'Received', receivedDate: day(-1) });
    j.check('The task of a received disclosure is completed', { receivedDate: day(-1) }, 'Completed', (await j.due('fam-disclosure-row')).task.status);
    await j.call('POST', `${url}/orders`, { orderTitle: 'Temporary support', orderType: 'Temporary Order', entryDate: day(-9) });
    j.check('A temporary order does not end the case', 'temporary order', ['No decree or final order is recorded'], (await j.path()).closing);
    await j.event('mediation', day(-5));
    await j.document('CAT-258', 'the mediation date is saved');
    await j.call('POST', `${url}/orders`, { orderTitle: 'Decree of divorce', orderType: 'Decree of Divorce', entryDate: day(-1) });
    await j.document('CAT-262', 'the decree is entered');
    await j.event('decree', day(-1));
    await j.reopen();
    await j.conclude();
  });

  await test('Criminal: charges, custody, arraignment, discovery, motions, plea, disposition', async () => {
    const m = await open('pa-crim', 'State v. Hill');
    const j = journey('Criminal Defense', m);
    const url = `/criminal/matter/${m.id}`;
    await j.refused('a case without custody status', 'POST', url, { defendantName: 'Sam Hill' });
    await j.call('POST', url, { defendantName: 'Sam Hill', custodyStatus: 'In custody', status: 'Charged' });
    await j.event('arrest', day(-30));
    await j.event('information', day(-29));
    const charge = await j.call('POST', `${url}/charges`, { countNumber: 1, statuteCode: '76-6-404', chargeTitle: 'Theft', severityClass: 'Class A' });
    await j.add('custody', { effectiveDate: day(-30), custodyStatus: 'In custody', place: 'County jail' });
    await j.add('custody', { effectiveDate: day(-28), custodyStatus: 'Released on bail', bailAmount: 2500 });
    j.check('The custody status follows the last entry', 'released on bail', ['Released on bail', 2500], await j.call('GET', url).then((c: any) => [c.custodyStatus, Number(c.bailAmount)]));
    await j.event('arraignment', day(-27));
    await j.event('discoveryRequest', day(-10));
    await j.rule('cri-discovery', day(-10), { days: 14 }, 'follow up on discovery');
    await j.event('discoveryReceived', day(-4));
    await j.refused('a ruling without its date', 'POST', `${j.base}/lists/motions`, { title: 'Suppress', filedBy: 'Defense', ruling: 'Denied' });
    const motion = await j.add('motions', { title: 'Motion to suppress', filedBy: 'Defense', filedDate: day(-9), responseDueDate: day(6), ruling: 'Pending' });
    await j.rule('cri-motion-response', day(6), { days: 0 }, 'response to the motion');
    await j.call('PATCH', `${j.base}/lists/motions/${motion.id}`, { ruling: 'Denied', rulingDate: day(-3) });
    const offer = await j.call('POST', `${url}/plea-offers`, { offerDate: day(-8), offerTerms: 'Plead to attempt', expiresOn: day(5) });
    await j.document('CAT-274', 'a plea offer is entered');
    await j.rule('cri-plea', day(5), { days: 0 }, 'the offer expires');
    await j.call('PATCH', `${url}/plea-offers/${offer.id}`, { conveyedToClientOn: day(-7), clientDecision: 'Accepted', clientDecisionOn: day(-6), status: 'Accepted' });
    await j.event('trial', day(60));
    await j.rule('cri-trial-motions', day(60), { days: -28 }, 'motions before trial');
    await j.event('outcome', day(-5), 'Count 1: guilty plea to attempt');
    await j.rule('cri-sentence', day(-5), { days: 45 }, 'sentencing');
    await j.close(['1 charge has no disposition', 'Neither a sentence nor a dismissal is recorded']);
    await j.event('sentence', day(-2));
    await j.rule('cri-appeal', day(-2), { days: 30 }, 'appeal');
    await j.refused('a sentence on a count that does not exist', 'POST', `${j.base}/lists/sentences`, { countNumber: 9, sentenceDate: day(-2) });
    await j.add('sentences', { countNumber: 1, sentenceDate: day(-2), probation: '12 months', fine: 500 });
    await j.call('PATCH', `${url}/charges/${charge.id}`, { plea: 'Guilty', disposition: 'Convicted of attempt' });
    await j.document('CAT-280', 'the disposition is saved');
    await j.mayNot('a paralegal cannot change a charge', 'PATCH', `${url}/charges/${charge.id}`, { plea: 'Not Guilty' });
    await j.reopen();
    await j.conclude();
  });

  await test('Eviction: notice, service, possession, rent ledger, judgment, collection', async () => {
    const m = await open('pa-evict', 'Oak LLC v. Tenant');
    const j = journey('Evictions', m);
    const url = `/evictions/matter/${m.id}`;
    await j.refused('an eviction without tenant and rent', 'POST', url, { propertyAddress: '9 Oak St' });
    await j.call('POST', url, { propertyAddress: '9 Oak St', tenantName: 'Tom Tenant', landlordName: 'Oak LLC', monthlyRent: 900 });
    const notice = { noticeType: 'Three-day pay or vacate', reason: 'Nonpayment of rent', noticeDays: 3, businessDays: true };
    await j.refused('too short a notice for unpaid rent', 'POST', `${j.base}/lists/notices`, { ...notice, businessDays: false });
    await j.refused('relying on a notice without proof of service', 'POST', `${j.base}/lists/notices`, { ...notice, reliedOn: true });
    await j.add('notices', { ...notice, reliedOn: true, servedDate: day(-25), servedBy: 'P. Server', serviceMethod: 'Personal delivery', proofOfService: 'Declaration of 12/8' });
    await j.rule('evi-notice', day(-25), { courtDays: 3 }, 'end of the notice period');
    j.check('The case record shows the notice', 'notice relied on', [notice.noticeType, day(-25)], await j.call('GET', url).then((c: any) => [c.noticeType, String(c.noticeServedDate).slice(0, 10)]));

    const ledger = `${j.base}/lists/rentLedger`;
    await j.add('rentLedger', { entryDate: day(-62), entryType: 'Rent charge', description: 'Rent', amount: 900.1 });
    await j.add('rentLedger', { entryDate: day(-32), entryType: 'Rent charge', description: 'Rent', amount: 900.2 });
    await j.add('rentLedger', { entryDate: day(-31), entryType: 'Late fee', description: 'Late fee', amount: 75 });
    const paid = await j.add('rentLedger', { entryDate: day(-30), entryType: 'Payment', description: 'Part payment', amount: 300.3, reference: 'CHK-1' }, tokens.billing);
    j.check('Rent balance', '900.10 + 900.20 + 75.00 - 300.30', 1575, (await j.path()).totals.rentBalance);
    await j.refused('the same payment twice', 'POST', ledger, { entryDate: day(-30), entryType: 'Payment', description: 'Again', amount: 300.3, reference: 'chk-1' });
    await j.refused('changing a ledger entry', 'PATCH', `${ledger}/${paid.id}`, { amount: 1 }, 409);
    await j.add('rentLedger', { entryDate: day(-29), entryType: 'Payment reversed', description: 'Check returned', amount: 300.3, reference: 'CHK-1' });
    j.check('Rent balance after the returned check', 'reverse 300.30', 1875.3, (await j.path()).totals.rentBalance);
    await j.call('POST', url, { outstandingBalance: 1 });
    j.check('The balance cannot be typed over', { outstandingBalance: 1 }, 1875.3, Number((await j.call('GET', url)).outstandingBalance));
    await j.mayNot('a paralegal cannot write to the ledger', 'POST', ledger, { entryDate: day(-1), entryType: 'Payment', description: 'x', amount: 1 });

    await j.event('complaint', courtDate(day(-25), { courtDays: 3 }));
    j.check('A complaint on the last day of the notice is shown as too early', 'complaint on the last day', [true, false], await j.due('evi-notice').then((d: any) => [d.tooEarly, d.late]));
    await j.event('complaint', day(-18));
    j.check('A complaint after the notice period is neither early nor late', { complaint: day(-18) }, [false, false], await j.due('evi-notice').then((d: any) => [d.tooEarly, d.late]));
    await j.event('summons', day(-17));
    await j.event('summonsServed', day(-4));
    await j.rule('evi-answer', day(-4), { courtDays: 3 }, "the tenant's answer");
    await j.event('answer', day(-3));
    await j.event('hearing', day(-3));
    await j.document('CAT-297', 'the occupancy hearing is set');
    await j.event('writ', day(-3));
    await j.event('writServed', day(-2));
    await j.rule('evi-vacate', day(-2), { days: 3 }, 'the tenant moves out');
    await j.refused('collecting before there is a judgment', 'POST', `${j.base}/lists/collections`, { entryDate: day(-1), entryType: 'Payment', amount: 1, reference: 'A' });
    await j.close(['It is not recorded that the landlord has possession again', 'Neither a judgment nor a dismissal is recorded']);
    await j.event('possession', day(-1), 'Keys returned');
    await j.add('judgments', { judgmentDate: day(-3), judgmentType: 'After hearing', rent: 1875.3, damages: 200, costs: 124.7 });
    await j.rule('evi-appeal', day(-3), { days: 10 }, 'appeal of the judgment');
    await j.add('collections', { entryDate: day(-2), entryType: 'Payment', amount: 1000, reference: 'G-1' }, tokens.billing);
    await j.refused('collecting more than is owed', 'POST', `${j.base}/lists/collections`, { entryDate: day(-1), entryType: 'Payment', amount: 1200.01, reference: 'G-2' });
    const t1 = (await j.path()).totals;
    j.check('Judgment and what was collected', '1875.30 + 200.00 + 124.70, paid 1000.00', [2200, 1000, 1200], [t1.judgmentTotal, t1.collectedTotal, t1.judgmentBalance]);
    await j.close(['$1,200.00 of the judgment is not collected']);
    await j.refused('a closing review with other figures', 'POST', `${url}/closure-review`, { judgmentAmount: 2200, totalCollected: 2200 });
    await j.add('collections', { entryDate: day(-1), entryType: 'Garnishment', amount: 1200, reference: 'G-3' });
    await j.call('POST', `${url}/closure-review`, { judgmentAmount: 2200, totalCollected: 2200 });
    await j.reopen();
    await j.conclude();
  });

  await test('Civil: service, pleadings, discovery, depositions, trial dates', async () => {
    const m = await open('pa-civ', 'Journey v. Acme');
    const j = journey('Civil Litigation', m);
    const url = `/litigation/matter/${m.id}`;
    await j.event('complaint', day(-28)).catch(async () => {
      await j.call('POST', url, { litigationStage: 'Pleadings', filingDate: day(-28) });
    });
    await j.mayNot('a paralegal cannot add a party to be served', 'POST', `${url}/service-parties`, { partyName: 'Acme LLC' });
    const party = await j.call('POST', `${url}/service-parties`, { partyName: 'Acme LLC' });
    await j.rule('civ-service', day(-28), { days: 120 }, 'service on Acme LLC');
    await j.document('CAT-043', 'a party to be served is added');
    await j.refused('served without a date', 'PATCH', `${url}/service-parties/${party.id}`, { status: 'Served' });
    await j.call('PATCH', `${url}/service-parties/${party.id}`, { status: 'Served', serviceDate: day(-20) });
    await j.rule('civ-answer', day(-20), { days: 21 }, 'answer of Acme LLC');
    await j.call('PATCH', `${url}/service-parties/${party.id}`, { serviceDate: day(-18) });
    await j.rule('civ-answer', day(-18), { days: 21 }, 'answer after the service date was corrected');
    await j.event('answer', day(-5));
    await j.rule('civ-disclosures-plaintiff', day(-5), { days: 14 }, 'initial disclosures');
    await j.refused('a pleading without its party', 'POST', `${url}/pleadings`, { title: 'Motion' });
    await j.call('POST', `${url}/pleadings`, { title: 'Motion to compel', pleadingType: 'Motion', filingParty: 'Acme LLC', filedDate: day(-4), responseDueDate: day(10), status: 'Filed' });
    await j.rule('civ-pleading', day(10), { days: 0 }, 'response to the motion');
    const request = await j.call('POST', `${url}/discovery`, { title: 'First set', category: 'Production', propoundingParty: 'Journey', respondingParty: 'Acme LLC', dueDate: day(20) });
    await j.rule('civ-discovery', day(20), { days: 0 }, 'discovery response');
    const at = (n: number) => ({ startTime: `${day(n)}T18:00:00.000Z`, endTime: `${day(n)}T20:00:00.000Z` });
    const dep = await j.call('POST', '/calendar/events', { title: 'Deposition: Ann Lee', eventType: 'Deposition', ...at(40), location: 'Office', isCourtAppearance: false, matterId: m.id });
    await j.rule('civ-dep-notice', day(40), { days: -14 }, 'deposition notice');
    await j.document('CAT-080', 'a deposition is put on the calendar');
    await j.call('PUT', `/calendar/events/${(dep.event || dep).id}`, { title: 'Deposition: Ann Lee', ...at(50), location: 'Office' });
    await j.rule('civ-dep-notice', day(50), { days: -14 }, 'deposition notice after the deposition moved');
    await j.rule('civ-dep-transcript', day(50), { days: 21 }, 'transcript');
    await j.event('trial', day(120));
    await j.rule('civ-pretrial', day(120), { days: -28 }, 'pretrial disclosures');
    await j.rule('civ-objections', day(120), { days: -14 }, 'objections');
    await j.document('CAT-091', 'the trial date is set');
    await j.event('trial', day(150));
    await j.rule('civ-pretrial', day(150), { days: -28 }, 'pretrial disclosures after the trial moved');
    await j.close(['Neither a judgment nor a dismissal is recorded', '1 discovery request is still open']);
    await j.call('PATCH', `${url}/discovery/${request.id}`, { completedDate: day(-1), status: 'Completed' });
    await j.call('POST', `${url}/judgments`, { judgmentTitle: 'Judgment for plaintiff', judgmentType: 'Bench Judgment', prevailingParty: 'Journey', judgmentAmount: 5000, judgmentDate: day(-1) });
    await j.rule('civ-appeal', day(-1), { days: 30 }, 'appeal');
    await j.reopen();
    await j.conclude();
  });

  await test('Personal injury: bills, liens, reductions, holdback, expense and reversal, payees and ledgers', async () => {
    const pi = (title: string) => open('pa-pi', title, { billingType: 'Contingency', hourlyRate: null, contingencyPercentage: 30 });
    const SA = tokens.super_admin;
    const m = await pi('26-PI-0104 scenario');
    const j = journey('Personal Injury', m);
    const url = `/pi/matters/${m.id}`;
    const expense = (amount: number, vendorName: string, more: object = {}, id = m.id) => api('POST', '/expenses', SA, { matterId: id, date: day(-3), category: 'Expert Fee', amount, vendorName, ...more });
    const save = async (body: object = {}) => {
      const s = await j.call('POST', `${url}/settlements`, { grossSettlementAmount: 100000, contingencyFeePercentage: 30, ...body });
      return s.versions.find((v: any) => v.versionNumber === s.currentVersionNumber) || s.versions[0];
    };
    const net = async (body?: object) => Number((await save(body)).netClientRecovery);
    const lien = (lienholderName: string, asserted: number, payoff: number) => j.call('POST', `${url}/liens`, { lienholderName, assertedAmount: asserted, verifiedAmount: asserted, negotiatedAmount: payoff, finalPayoffAmount: payoff, status: 'Written Payoff Confirmed' });

    assert.equal((await expense(3000, 'Expert')).status, 201);
    const first = await lien('IHC', 10000, 7000);
    await j.document('CAT-138', 'a lien is added with its amount');
    j.check('Net to client', 'gross 100,000; fee 30%; costs 3,000; lien 7,000', 60000, await net());
    await j.call('PATCH', `${url}/liens/${(first.lien || first).id}`, { negotiatedAmount: 6500, finalPayoffAmount: 6500 });
    j.check('Net after only the lien was reduced', 'lien 6,500', 60500, await net());
    const extra = await expense(125, 'Courier');
    assert.equal(extra.status, 201, extra.message);
    j.check('Net after one recoverable expense', 'expense 125', 60375, await net());
    const twice = await expense(125, 'Courier');
    j.check('The same expense entered twice is stopped', 'expense 125 again', [409, 'DUPLICATE_EXPENSE'], [twice.status, twice.code]);
    j.check('Net is unchanged', 'after the refused duplicate', 60375, await net());
    const second = await expense(125, 'Courier', { confirmDuplicate: true });
    j.check('A second, separate expense can be confirmed', 'confirmed', 60250, second.status === 201 ? await net() : second.message);
    await api('DELETE', `/expenses/${second.data.expense.id}`, SA);
    j.check('Net after that expense is taken back', 'remove 125', 60375, await net());
    const cost = (await prisma.generalLedgerEntry.findMany({ where: { matterId: m.id, accountNumber: 5000 } })) as any[];
    j.check('The cost account holds what was really spent', '3,000 + 125 + 125 - 125', 3125, cost.reduce((n, e) => n + Number(e.debit) - Number(e.credit), 0));
    await lien('Medicare', 2000, 1500);
    j.check('Net with a second lien', 'second lien 1,500', 58875, await net());
    const v = await save({ otherDeductions: 1000 });
    j.check('Net with a holdback', 'hold back 1,000', 57875, Number(v.netClientRecovery));
    await j.mayNot('a paralegal cannot pay out', 'POST', `${url}/settlements/${v.id}/execute`, {});
    await j.close(['2 liens are not recorded as paid, waived or rejected', 'The settlement has not been paid out'].slice(0, 2));
    const paid = await api('POST', `${url}/settlements/${v.id}/execute`, tokens.billing, { holdbackReason: 'Until the last hospital bill is confirmed', clientApprovalDate: day(-1), clientApprovalEvidence: 'Signed in the office' });
    assert.equal(paid.status, 201, paid.message);
    const lines = (role: string) => paid.data.execution.lines.filter((l: any) => l.disbursementRole === role).map((l: any) => [l.payeeName, Number(l.amount)]);
    j.check('Payees of the liens', 'pay out', [['IHC', 6500], ['Medicare', 1500]], lines('LIEN_PAYOFF').sort());
    j.check('Fee, costs and client', 'pay out', [30000, 3125, 57875], ['ATTORNEY_FEE', 'LITIGATION_COSTS', 'CLIENT_NET'].map((r) => lines(r)[0][1]));
    j.check('The holdback is paid to nobody', 'pay out', [], lines('OTHER_DEDUCTIONS'));
    const trust = async () => Number((await prisma.trustSubLedger.findUniqueOrThrow({ where: { matterId: m.id } })).balance);
    j.check('Only the holdback is left in trust', '100,000 in, 99,000 out', 1000, await trust());
    const again = await api('POST', `${url}/settlements/${v.id}/execute`, tokens.billing, { holdbackReason: 'again' });
    j.check('Paying out again posts nothing', 'same version again', [true, 1000], [again.data.idempotent, await trust()]);
    const ties = await Promise.all(paid.data.execution.lines.map((l: any) => prisma.trustTransaction.findUnique({ where: { id: l.trustTransactionId } })));
    j.check('Every line has its own trust entry of the same amount', 'compare statement and ledger', true, ties.every((x: any, i) => Math.abs(Number(x?.amount)) === Number(paid.data.execution.lines[i].amount)) && new Set(ties.map((x: any) => x.id)).size === ties.length);
    const held = await api('PUT', `/matters/${m.id}`, tokens.attorney, { status: 'Concluded', confirmOpenItems: true });
    j.check('A matter with money in trust is not closed', 'holdback still in trust', 'MATTER_HAS_TRUST_BALANCE', held.code);
    const release = await api('POST', '/trust/disbursements', tokens.billing, { matterId: m.id, amount: 1000, sourceReference: `HOLD-${m.id.slice(0, 8)}`, purpose: 'Release of the holdback to the client', destinationAccount: 'Journey Client' });
    j.check('The holdback is released later', 'pay 1,000 to the client', [201, 0], [release.status, release.status < 300 ? await trust() : release.message]);
    await j.document('CAT-146', 'a lienholder is paid');
    await j.reopen();
    await j.conclude();

    const f = await pi('26-PI-0105 scenario');
    const k = journey('Personal Injury', f);
    const fu = `/pi/matters/${f.id}`;
    const provider = await k.call('POST', `${fu}/providers`, { providerName: 'City Clinic', facilityAddress: '1 Main St' });
    const bill = await k.call('POST', `${fu}/treatment-bills`, { providerId: (provider.provider || provider).id, serviceDate: day(-90), totalBilled: 4000, description: 'Visit' });
    k.check('The provider balance comes from the bill', 'bill 4,000', 4000, Number((bill.bill || bill).cachedBalanceOwed ?? (bill.bill || bill).balanceOwed));
    // Medical requests: no request goes out without the signed authorization, and missing records are chased.
    await k.document('CAT-098', 'a treating provider is added');
    const request = provider.recordRequest;
    k.check('The records request starts as a draft', { provider: 'City Clinic' }, ['Drafted', false], [request.status, request.authorizationSigned]);
    await k.refused('sending the records request without a signed authorization', 'PATCH', `${fu}/records-requests/${request.id}/status`, { status: 'Sent' });
    await k.refused('incomplete records without saying what is missing', 'POST', `${fu}/records-requests/${request.id}/incomplete`, {}, 422);
    const chased = await k.call('POST', `${fu}/records-requests/${request.id}/incomplete`, { deficiencyNotes: 'X-ray report is missing', outstandingRecords: ['X-ray report'] });
    k.check('Missing records get a follow-up task', 'X-ray report is missing', ['Incomplete', true], [chased.recordRequest.status, Boolean(chased.followUpTask)]);
    // Damages, demand, and what the insurer answers
    await k.refused('an injury without where it is', 'POST', `${fu}/damages`, { treatmentSummary: 'Neck pain' });
    await k.call('POST', `${fu}/damages`, { injuryCategory: 'SPINE', anatomicalLocation: 'Neck', severityGrade: 'MILD', futureTreatmentProjected: true });
    await k.document('CAT-127', 'future treatment is expected');
    const policy = await k.call('POST', `${fu}/insurance`, { insuranceCompany: 'Bear Mutual', coverageType: 'Liability' });
    await k.document('CAT-103', 'a policy is saved without its number or limits');
    const claim = await k.call('PATCH', `${fu}/insurance/${(policy.policy || policy).id}`, { claimNumber: 'BM-1', policyLimits: '100,000' });
    k.check('The claim number is kept on the policy', 'BM-1', 'BM-1', (claim.policy || claim).claimNumber);
    await k.refused('a demand of zero', 'POST', `${fu}/demands`, { demandTitle: 'Demand', recipientCarrier: 'Bear Mutual', demandedAmount: 0, deadlineDate: day(30) }, 422);
    const demandPackage = await k.call('POST', `${fu}/demands`, { demandTitle: 'Demand', recipientCarrier: 'Bear Mutual', claimNumber: 'BM-1', demandedAmount: 50000, deadlineDate: day(30) });
    await k.document('CAT-131', 'a demand is started');
    const answered = await k.call('PATCH', `${fu}/demands/${demandPackage.id}`, { counterOfferAmount: 20000 });
    k.check("The insurer's offer is kept with the demand", 'offer 20,000', [50000, 20000], [Number(answered.demandedAmount), Number(answered.counterOfferAmount)]);
    await k.document('CAT-135', 'an offer of the insurer is recorded');
    await k.event('complaint', day(-20)).catch(() => k.call('POST', `/litigation/matter/${f.id}`, { litigationStage: 'Pleadings', filingDate: day(-20) }));
    await k.event('trial', day(100));
    await k.rule('civ-pretrial', day(100), { days: -28 }, 'pretrial disclosures of an injury case in court');
    await k.reopen();
  });

  await test('Bankruptcy and immigration: required facts, permissions, documents, closing', async () => {
    const b = await open('pa-bk', 'Journey Chapter 7');
    const j = journey('Bankruptcy', b);
    const url = `/bankruptcy/matter/${b.id}`;
    await j.refused('a case without its chapter', 'POST', url, { notes: 'x' });
    await j.call('POST', url, { chapter: 'Chapter 7' });
    await j.mayNot('a paralegal cannot change the case', 'POST', url, { notes: 'x' });
    await j.document('CAT-152', 'the chapter is saved');
    await j.close(['Neither a discharge nor a dismissal is recorded']);
    await j.call('POST', url, { dischargeDate: day(-1) });
    await j.document('CAT-184', 'the discharge date is saved');
    await j.reopen();
    await j.conclude();

    const i = await open('pa-imm', 'Journey family petition');
    const k = journey('Immigration', i);
    const iu = `/immigration/matter/${i.id}`;
    await k.call('POST', iu, { visaCategory: 'Family-Based Adjustment of Status', beneficiaryName: 'Ana Journey' });
    await k.mayNot('a paralegal cannot add a receipt', 'POST', `${iu}/receipts`, { receiptNumber: 'IOE0000000001', formType: 'I-130', filingDate: day(-20) });
    await k.refused('a receipt without its form', 'POST', `${iu}/receipts`, { receiptNumber: 'IOE0000000001', filingDate: day(-20) });
    const number = `IOE${String(Date.now()).slice(-10)}`;
    const receipt = await k.call('POST', `${iu}/receipts`, { receiptNumber: number, formType: 'I-130', filingDate: day(-20) });
    await k.document('CAT-191', 'the case category is chosen');
    await k.close(['1 USCIS receipt has no decision date']);
    await k.call('PATCH', `${iu}/receipts/${receipt.id}`, { decisionDate: day(-1), currentStatus: 'Case Was Approved' });
    await k.reopen();
    await k.conclude();
  });

  await test('Two people saving at the same moment lose nothing', async () => {
    const m = await open('pa-fam', 'Same moment');
    const j = journey('Family Law', m);
    await j.call('POST', `/family-law/matter/${m.id}`, { caseType: 'Divorce' });
    await Promise.all([1, 2, 3, 4, 5].map((n) => j.add('parties', { name: `Person ${n}`, role: 'Other' })));
    j.check('Five parties saved at once', '5 requests together', 5, (await j.call('GET', `${j.base}/lists/parties`)).length);
    await Promise.all([j.event('petition', day(-3)), j.call('PUT', `/matters/${m.id}/overview-panels`, { panels: { note: 'kept' } }).catch(() => null)]);
    j.check('The petition is kept', 'event and page panels saved together', day(-3), (await j.path()).events.find((e: any) => e.id === 'petition').date);
    j.check('One task for each deadline', 'petition', 1, await prisma.task.count({ where: { matterId: m.id, title: { contains: 'waiting period' } } }));
  });

  const file = process.env.REPORT_FILE;
  if (file) writeFileSync(file, JSON.stringify({ made: new Date().toISOString(), attorney: users.attorney, steps }, null, 1));
  console.log(`${steps.filter((s) => s.ok).length} of ${steps.length} steps gave the expected result`);
  await finish();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
