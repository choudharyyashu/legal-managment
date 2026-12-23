/**
 * Workflow branches, parallel tasks, stage tasks made by the server, escalations and saved versions, on a real database
 * and the real HTTP API. Run with TEST_DATABASE_URL pointing at a local test database.
 */
import assert from 'node:assert/strict';
import { startIsolated } from './isolated-harness.js';

const DAY = 86_400_000;

async function main() {
  const { prisma, api, tokens, users, newClient, newMatter, test, finish, run } = await startIsolated();
  const { super_admin: SA, attorney: AT, paralegal: PL } = tokens;
  const { WorkflowRulesService } = await import('../modules/workflows/workflow-rules.service.js');
  const client = await newClient('Workflow');
  const area = 'pa-prob';
  const stage = (order: number, items: string[], autoTasks: object[] = [], practiceAreaId = area) =>
    prisma.workflowStage.create({
      data: { id: `wf-${run}-${practiceAreaId}-${order}`, practiceAreaId, stageName: `Flow ${order}`, stageCode: `F${order}`, stageOrder: 900 + order, requiredFields: items, autoTasks: autoTasks as any, isActive: true },
    });
  const s1 = await stage(1, ['Will located']);
  const s2 = await stage(2, ['Notice sent'], [{ title: `Send notice ${run}`, role: 'paralegal', dueDays: 5, priority: 'High' }, { title: `Review notice ${run}`, role: 'attorney', dueDays: 9, priority: 'Medium' }]);
  const s3 = await stage(3, []);
  const foreign = await stage(1, [], [], 'pa-fam');
  const inStage = async (title: string, stageId = s1.id, extra: object = {}) => {
    const m = await newMatter(client.id, area, title, extra);
    await prisma.matter.update({ where: { id: m.id }, data: { currentStageId: stageId } });
    return m;
  };
  const tick = (id: string, stageId: string, itemText: string) => api('POST', `/workflows/matters/${id}/checklist/toggle`, AT, { stageId, itemText, completed: true });
  const move = (id: string, currentStageId: string, extra: object = { createStageTasks: true }) =>
    api('PATCH', `/matters/${id}/status`, AT, { status: 'Active', currentStageId, ...extra });
  const rule = (body: object, token = SA) => api('POST', '/workflows/rules', token, { practiceAreaId: area, ...body });
  const branch = { ruleType: 'BRANCH', name: 'Small estate path', stageId: s1.id, config: { targetStageId: s3.id, action: 'No notice needed' } };

  await test('Only template managers may change rules, and a rule must fit its practice area', async () => {
    assert.equal((await rule(branch, PL)).status, 403);
    assert.equal((await rule({ ...branch, stageId: foreign.id })).code, 'INVALID_STAGE');
    assert.equal((await rule({ ...branch, config: { targetStageId: foreign.id } })).code, 'INVALID_STAGE');
    assert.equal((await rule({ ...branch, stageId: s3.id, config: { targetStageId: s1.id } })).code, 'INVALID_BRANCH');
    assert.equal((await rule({ ...branch, ruleType: 'TRUST_APPROVAL' })).status, 422, 'the trust rule is out of reach here');
    assert.equal(await prisma.workflowRule.count({ where: { practiceAreaId: area } }), 0);
  });

  await test('A branch lets a matter skip the stages between, but not its own checklist', async () => {
    const m = await inStage('Branch');
    await tick(m.id, s1.id, 'Will located');
    assert.equal((await move(m.id, s3.id)).code, 'STAGE_REQUIREMENTS_INCOMPLETE');
    const made = await rule(branch);
    assert.equal(made.status, 201, made.message);
    const unready = await inStage('Branch unready');
    assert.equal((await move(unready.id, s3.id)).code, 'STAGE_REQUIREMENTS_INCOMPLETE', 'the stage being left still counts');
    assert.equal((await move(m.id, s3.id)).status, 200);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'MATTER_STATUS_UPDATED', resourceId: m.id }, orderBy: { timestamp: 'desc' } });
    assert.equal((log.details as any).branchRule, 'Small estate path');

    const off = await api('PUT', `/workflows/rules/${made.data.id}`, SA, { ...branch, practiceAreaId: area, isActive: false });
    assert.equal(off.status, 200, off.message);
    const later = await inStage('Branch off');
    await tick(later.id, s1.id, 'Will located');
    assert.equal((await move(later.id, s3.id)).code, 'STAGE_REQUIREMENTS_INCOMPLETE');
    assert.equal((await api('DELETE', `/workflows/rules/${made.data.id}`, SA)).status, 200);
    assert.equal((await api('DELETE', `/workflows/rules/${made.data.id}`, SA)).status, 404);
  });

  await test('Entering a stage creates its tasks, parallel tasks and milestone once, for the right people', async () => {
    const p = await rule({ ruleType: 'PARALLEL_TASK', name: `Open estate account ${run}`, stageId: s2.id, config: { role: 'paralegal', dueDays: 3, priority: 'Low', track: 'Banking' } });
    assert.equal(p.status, 201, p.message);
    const m = await inStage('Tasks');
    await prisma.matterStaffAssignment.create({ data: { matterId: m.id, userId: users.paralegal, assignmentRole: 'paralegal' } });
    await tick(m.id, s1.id, 'Will located');
    const moved = await move(m.id, s2.id);
    assert.equal(moved.status, 200, moved.message);
    assert.deepEqual([moved.data.matter.stageTasks.created.length, moved.data.matter.stageTasks.failed], [3, []]);
    const tasks = await prisma.task.findMany({ where: { matterId: m.id }, orderBy: { dueDate: 'asc' } });
    assert.deepEqual(tasks.map((x) => [x.title, x.assignedToUserId, x.priority]), [
      [`Open estate account ${run}`, users.paralegal, 'Low'],
      [`Send notice ${run}`, users.paralegal, 'High'],
      [`Review notice ${run}`, users.attorney, 'Medium'],
    ]);
    assert.equal(await prisma.calendarEvent.count({ where: { matterId: m.id, title: 'Flow 2 Milestone' } }), 1);

    assert.equal((await move(m.id, s1.id)).status, 200);
    assert.equal(await prisma.task.count({ where: { matterId: m.id } }), 3, 'going back creates nothing');
    const again = await move(m.id, s2.id);
    assert.deepEqual(again.data.matter.stageTasks.created, [], 'open tasks are not created twice');
    assert.equal(await prisma.task.count({ where: { matterId: m.id } }), 3);

    const old = await inStage('Older screen');
    await tick(old.id, s1.id, 'Will located');
    assert.equal((await move(old.id, s2.id, {})).status, 200);
    assert.equal(await prisma.task.count({ where: { matterId: old.id } }), 0, 'an older screen that makes its own tasks gets no second set');
  });

  await test('On a walled-off matter the task does not go to someone who is screened', async () => {
    const m = await inStage('Walled', s1.id, { isEthicalWallEnabled: true });
    await tick(m.id, s1.id, 'Will located');
    const moved = await move(m.id, s2.id);
    assert.equal(moved.status, 200, moved.message);
    const tasks = await prisma.task.findMany({ where: { matterId: m.id } });
    assert.ok(tasks.length >= 2 && tasks.every((x) => x.assignedToUserId === users.attorney), JSON.stringify(tasks.map((x) => x.assignedToUserId)));
  });

  await test('Escalation: overdue tasks and stalled stages each reach a supervisor once', async () => {
    const day = (n: number) => new Date(Date.now() - n * DAY);
    const m = await inStage('Escalate', s3.id);
    const closed = await inStage('Closed', s3.id);
    await prisma.matter.update({ where: { id: closed.id }, data: { status: 'Concluded' } });
    const task = (matterId: string, title: string, late: number, status = 'Not Started') =>
      prisma.task.create({ data: { taskCode: `T-${title}-${run}`, matterId, title, assignedToUserId: users.paralegal, createdByUserId: users.attorney, dueDate: day(late), priority: 'Medium', status } as any });
    await task(m.id, 'Late', 5);
    await task(m.id, 'Just late', 1);
    await task(m.id, 'Late but done', 9, 'Completed');
    await task(closed.id, 'Late on closed', 9);
    await prisma.matterStageHistory.create({ data: { matterId: m.id, toStageId: s3.id, transitionedByUserId: users.attorney, transitionedAt: day(20), verifiedGatekeepers: [] } as any });
    const over = await rule({ ruleType: 'ESCALATION', name: 'Three days late', stageId: s3.id, config: { trigger: 'TASK_OVERDUE', days: 3, role: 'attorney', priority: 'Urgent' } });
    const stall = await rule({ ruleType: 'ESCALATION', name: 'Two weeks still', stageId: s3.id, config: { trigger: 'STAGE_STALLED', days: 14, role: 'attorney' } });
    assert.deepEqual([over.status, stall.status], [201, 201], over.message + stall.message);

    const dry = await api('POST', '/workflows/escalations/run', SA, { dryRun: true, practiceAreaId: area });
    assert.equal(dry.status, 200, dry.message);
    assert.deepEqual(dry.data.rules.map((r: any) => [r.due, r.created]), [[1, 0], [1, 0]]);
    assert.equal((await api('POST', '/workflows/escalations/run', PL, {})).status, 403);

    // Two servers checking at the same moment.
    await Promise.all([WorkflowRulesService.runEscalations({ practiceAreaId: area }), WorkflowRulesService.runEscalations({ practiceAreaId: area })]);
    const made = await prisma.task.findMany({ where: { matterId: { in: [m.id, closed.id] }, taskCode: { startsWith: 'ESC-' } }, orderBy: { title: 'asc' } });
    assert.deepEqual(made.map((x) => [x.title, x.matterId, x.assignedToUserId, x.priority]), [
      ['No movement: Flow 3', m.id, users.attorney, 'High'],
      ['Overdue: Late', m.id, users.attorney, 'Urgent'],
    ]);
    assert.equal((await WorkflowRulesService.runEscalations({ practiceAreaId: area })).created, 0, 'nothing is escalated twice');
    const muchLater = await WorkflowRulesService.runEscalations({ practiceAreaId: area, now: Date.now() + 30 * DAY, dryRun: true });
    assert.equal(muchLater.rules[0].due, 1, 'only "Just late" is new; escalations are not escalated');
  });

  await test('Versions: a saved workflow can be put back, and the restore can be undone', async () => {
    const url = `/workflows/versions/${area}`;
    const saved = await api('POST', url, SA, { note: 'Before the change' });
    assert.equal(saved.status, 201, saved.message);
    assert.equal(saved.data.ruleCount, 3);
    assert.equal((await api('POST', url, PL, {})).status, 403);

    const edit = await api('PUT', `/workflows/stages/${s2.id}`, SA, { stageName: 'Renamed', requiredFields: ['Something else'] });
    assert.equal(edit.status, 200, edit.message);
    assert.ok(await prisma.auditLog.findFirst({ where: { action: 'WORKFLOW_STAGE_UPDATED', resourceId: s2.id } }), 'a stage change is on record');
    for (const r of (await api('GET', `/workflows/rules?practiceAreaId=${area}`, AT)).data) await api('DELETE', `/workflows/rules/${r.id}`, SA);
    const added = await stage(4, []);

    const back = await api('POST', `${url}/${saved.data.id}/restore`, SA);
    assert.equal(back.status, 200, back.message);
    const now = await prisma.workflowStage.findUniqueOrThrow({ where: { id: s2.id } });
    assert.deepEqual([now.stageName, now.requiredFields], ['Flow 2', ['Notice sent']]);
    assert.equal((await api('GET', `/workflows/rules?practiceAreaId=${area}`, AT)).data.length, 3);
    assert.ok(await prisma.workflowStage.findUnique({ where: { id: added.id } }), 'a stage added later is not removed');

    const list = (await api('GET', url, AT)).data;
    assert.equal(list.length, 3);
    assert.match(list[1].note, /^Before restoring/);
    assert.equal((await api('POST', `${url}/${list[1].id}/restore`, SA)).status, 200);
    assert.equal((await prisma.workflowStage.findUniqueOrThrow({ where: { id: s2.id } })).stageName, 'Renamed');
    assert.equal((await api('POST', `/workflows/versions/pa-fam/${saved.data.id}/restore`, SA)).status, 404);
  });

  await finish();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
