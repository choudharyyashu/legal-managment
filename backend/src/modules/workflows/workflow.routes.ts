import { Router } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest } from '../auth/auth.types.js';
import { handle } from '../practice-areas/practice-records.js';
import { workflowRuleSchema, WorkflowRulesService } from './workflow-rules.service.js';
import { WorkflowVersionsService } from './workflow-versions.service.js';
import { WorkflowController } from './workflow.controller.js';
import { requireAuth, requireAnyPermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { guardRecord } from '../../middleware/matterAccess.js';
import {
  stageQuerySchema,
  createStageSchema,
  updateStageSchema,
  updateStageChecklistSchema,
  addAutomationRuleSchema,
  toggleMatterChecklistSchema,
} from './workflow.validation.js';

export const workflowRouter = Router();

const guardMatter = guardRecord(async (id) => id);

workflowRouter.use(requireAuth, blockDemoFirmDataAccess);

// 1. Get all workflow stages across practice areas (database-driven)
workflowRouter.get(
  '/stages',
  validateRequest({ query: stageQuerySchema }),
  WorkflowController.getWorkflowStages
);

// 2. Get single stage by ID
workflowRouter.get(
  '/stages/:id',
  requireAnyPermission(['matters:view', 'checklists:view', 'templates:view', 'templates:manage']),
  WorkflowController.getStageById
);

// 3. Create a new stage (Admin / Template Manager RBAC only)
workflowRouter.post(
  '/stages',
  requireAnyPermission(['templates:manage', 'admin:manage']),
  validateRequest({ body: createStageSchema }),
  WorkflowController.createStage
);

// 4. Update full stage (Admin / Template Manager RBAC only)
workflowRouter.put(
  '/stages/:id',
  requireAnyPermission(['templates:manage', 'admin:manage']),
  validateRequest({ body: updateStageSchema }),
  WorkflowController.updateStage
);

// 5. Update master checklist SOP items for a stage (Admin / Template Manager RBAC only)
workflowRouter.put(
  '/stages/:id/checklist',
  requireAnyPermission(['templates:manage', 'admin:manage']),
  validateRequest({ body: updateStageChecklistSchema }),
  WorkflowController.updateStageChecklist
);

// 6. Add automation rule to stage autoTasks (Admin / Template Manager RBAC only)
workflowRouter.post(
  '/stages/:id/rules',
  requireAnyPermission(['templates:manage', 'admin:manage']),
  validateRequest({ body: addAutomationRuleSchema }),
  WorkflowController.addAutomationRule
);

// Branches, parallel tasks and escalations
const MANAGES = requireAnyPermission(['templates:manage', 'admin:manage']);
const VIEWS = requireAnyPermission(['matters:view', 'checklists:view', 'templates:view', 'templates:manage']);
const userOf = (req: unknown) => (req as AuthenticatedRequest).user!;

workflowRouter.get('/rules', VIEWS, handle((req) => WorkflowRulesService.list(req.query.practiceAreaId as string | undefined)));
workflowRouter.post('/rules', MANAGES, validateRequest({ body: workflowRuleSchema }), handle((req) =>
  WorkflowRulesService.save(null, req.body, userOf(req)), 201));
workflowRouter.put('/rules/:id', MANAGES, validateRequest({ body: workflowRuleSchema }), handle((req) =>
  WorkflowRulesService.save(req.params.id, req.body, userOf(req))));
workflowRouter.delete('/rules/:id', MANAGES, handle((req) => WorkflowRulesService.remove(req.params.id, userOf(req))));

// dryRun only counts what would be escalated
workflowRouter.post(
  '/escalations/run',
  MANAGES,
  validateRequest({ body: z.object({ dryRun: z.boolean().default(false), practiceAreaId: z.string().max(50).optional() }) }),
  handle((req) => WorkflowRulesService.runEscalations(req.body))
);

// Saved versions of a practice area's workflow
workflowRouter.get('/versions/:practiceAreaId', VIEWS, handle((req) => WorkflowVersionsService.list(req.params.practiceAreaId)));
workflowRouter.post(
  '/versions/:practiceAreaId',
  MANAGES,
  validateRequest({ body: z.object({ note: z.string().trim().max(300).default('') }) }),
  handle((req) => WorkflowVersionsService.save(req.params.practiceAreaId, req.body.note, userOf(req)), 201)
);
workflowRouter.post('/versions/:practiceAreaId/:versionId/restore', MANAGES, handle((req) =>
  WorkflowVersionsService.restore(req.params.practiceAreaId, req.params.versionId, userOf(req))));

// 7. Get individual matter checklist progress
workflowRouter.get(
  '/matters/:id/checklist',
  guardMatter,
  requireAnyPermission(['matters:view', 'checklists:view', 'tasks:view_own', 'tasks:view_team']),
  WorkflowController.getMatterChecklistProgress
);

// 8. Record/toggle matter checklist gatekeeper completion
workflowRouter.post(
  '/matters/:id/checklist/toggle',
  guardMatter,
  requireAnyPermission(['matters:edit', 'checklists:manage', 'tasks:edit']),
  validateRequest({ body: toggleMatterChecklistSchema }),
  WorkflowController.toggleMatterChecklist
);
