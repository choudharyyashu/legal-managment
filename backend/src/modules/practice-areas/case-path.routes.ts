/**
 * Routes of the case path.
 *
 * Who may do what: reading needs matters:view, recording needs matters:edit, a ledger may also be written by the people
 * who record payments, and only someone who may approve documents (an attorney or supervisor) confirms a date.
 */
import { Router } from 'express';
import { blockDemoFirmDataAccess, requireAnyPermission, requireAuth, requirePermission } from '../../middleware/auth.js';
import { guardMatterParam } from '../../middleware/matterAccess.js';
import { CasePathService } from './case-path.service.js';
import { handle } from './practice-records.js';

export const casePathRouter = Router();
casePathRouter.use(requireAuth, blockDemoFirmDataAccess);
casePathRouter.param('matterId', guardMatterParam);

const view = requirePermission('matters:view');
const edit = requirePermission('matters:edit');
const user = (req: any) => req.user;
/** The permission for a new row depends on the list: money may be entered by billing. */
const editList = (req: any, res: any, next: any) =>
  CasePathService.isMoneyList(req.params.matterId, req.params.listId)
    .then((money) => (money ? requireAnyPermission(['matters:edit', 'payments:record']) : edit)(req, res, next))
    .catch(next);

casePathRouter.get('/matter/:matterId', view, handle((req) => CasePathService.get(req.params.matterId)));
casePathRouter.post('/matter/:matterId/recalculate', edit, handle(async (req) => {
  await CasePathService.recalculate(req.params.matterId, user(req));
  return CasePathService.get(req.params.matterId);
}));
casePathRouter.put('/matter/:matterId/events/:eventId', edit, handle((req) =>
  CasePathService.recordEvent(req.params.matterId, req.params.eventId, req.body, user(req))));
casePathRouter.delete('/matter/:matterId/events/:eventId', edit, handle((req) =>
  CasePathService.clearEvent(req.params.matterId, req.params.eventId, user(req))));
casePathRouter.post('/matter/:matterId/deadlines/:key/confirm', requirePermission('documents:approve'), handle((req) =>
  CasePathService.confirm(req.params.matterId, req.params.key, req.body, user(req))));

casePathRouter.get('/matter/:matterId/lists/:listId', view, handle((req) => CasePathService.list(req.params.matterId, req.params.listId)));
casePathRouter.post('/matter/:matterId/lists/:listId', editList, handle((req) =>
  CasePathService.addRow(req.params.matterId, req.params.listId, req.body, user(req)), 201));
casePathRouter.patch('/matter/:matterId/lists/:listId/:rowId', edit, handle((req) =>
  CasePathService.updateRow(req.params.matterId, req.params.listId, req.params.rowId, req.body, user(req))));
casePathRouter.delete('/matter/:matterId/lists/:listId/:rowId', edit, handle((req) =>
  CasePathService.removeRow(req.params.matterId, req.params.listId, req.params.rowId, user(req))));
