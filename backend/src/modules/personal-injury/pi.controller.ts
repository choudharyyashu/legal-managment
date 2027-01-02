/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Personal Injury Controller
 */

import { Request, Response, NextFunction } from 'express';
import { PersonalInjuryService } from './pi.service.js';
import {
  incidentSchema,
  insurancePolicySchema,
  medicalProviderSchema,
  markIncompleteSchema,
  demandPackageSchema,
  updateRecordsRequestStatusSchema,
  processRemindersSchema,
  processOverdueSchema,
} from './pi.validation.js';
import { PIWorkflowAutomationService } from './pi.workflow.js';

export class PersonalInjuryController {
  static async getIncident(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { matterId } = req.params;
      const user = (req as any).user;
      const data = await PersonalInjuryService.getIncident(matterId, user);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async saveIncident(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { matterId } = req.params;
      const user = (req as any).user;
      const validated = incidentSchema.parse(req.body);
      const context = {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      };

      const result = await PersonalInjuryService.saveIncident(matterId, validated, user, context);
      res.status(200).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  static async getProviders(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { matterId } = req.params;
      const user = (req as any).user;
      const data = await PersonalInjuryService.getProviders(matterId, user);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async addProvider(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { matterId } = req.params;
      const user = (req as any).user;
      const validated = medicalProviderSchema.parse(req.body);
      const context = {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      };

      const result = await PersonalInjuryService.addProvider(matterId, validated, user, context);
      res.status(201).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  static async markRecordsIncomplete(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const id = req.params.id || req.params.requestId;
      const user = (req as any).user;
      const validated = markIncompleteSchema.parse(req.body);
      const context = {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      };

      const result = await PersonalInjuryService.markRecordsIncomplete(id, validated, user, context);
      res.status(200).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  static async getInsurance(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { matterId } = req.params;
      const user = (req as any).user;
      const result = await PersonalInjuryService.getInsurancePolicies(matterId, user);
      res.status(200).json({ success: true, data: result.policies, totalCount: result.totalCount });
    } catch (err) {
      next(err);
    }
  }

  static async createInsurance(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { matterId } = req.params;
      const user = (req as any).user;
      const validated = insurancePolicySchema.parse(req.body);
      const context = {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'] as string | undefined,
      };

      const result = await PersonalInjuryService.createInsurancePolicy(matterId, validated, user, context);
      res.status(201).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  static async getDemands(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { matterId } = req.params;
      const user = (req as any).user;
      const result = await PersonalInjuryService.getDemandPackages(matterId, user);
      res.status(200).json({ success: true, data: result.demands, totalCount: result.totalCount });
    } catch (err) {
      next(err);
    }
  }

  static async createDemand(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { matterId } = req.params;
      const user = (req as any).user;
      const validated = demandPackageSchema.parse(req.body);
      const context = {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'] as string | undefined,
      };

      const result = await PersonalInjuryService.createDemandPackage(matterId, validated, user, context);
      res.status(201).json({
        success: true,
        data: result.demandPackage,
        eventDispatched: result.eventDispatched,
      });
    } catch (err) {
      next(err);
    }
  }

  static async signAuthorization(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const matterId = req.params.matterId;
      const requestId = req.params.requestId || req.params.id;
      const user = (req as any).user;
      const context = {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'] as string | undefined,
      };

      const result = await PersonalInjuryService.recordAuthorizationSignature(
        matterId,
        requestId,
        req.body,
        user,
        context
      );

      res.status(200).json({
        success: true,
        message: `Medical authorization signature evidence successfully linked to request '${result.recordRequest.requestCode}'.`,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  static async updateRecordRequestStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { matterId, requestId } = req.params;
      const user = (req as any).user;
      const validated = updateRecordsRequestStatusSchema.parse(req.body);
      const context = {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'] as string | undefined,
      };

      const result = await PersonalInjuryService.updateRecordRequestStatus(
        matterId,
        requestId,
        validated,
        user,
        context
      );

      res.status(200).json({
        success: true,
        message: `Medical record request '${result.recordRequest.requestCode}' status updated to '${result.recordRequest.status}'.`,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  static async getMatterWorkflowTasks(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { matterId } = req.params;
      const user = (req as any).user;
      const result = await PIWorkflowAutomationService.getMatterWorkflowTasks(matterId, user);
      res.status(200).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  static async processScheduledReminders(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = (req as any).user;
      const context = {
        userId: user.id,
        userRole: user.role,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'] as string | undefined,
      };

      const validated = processRemindersSchema.parse(req.body || {});
      const result = await PIWorkflowAutomationService.processScheduledReminders(
        {
          asOfDate: validated.asOfDate,
          matterId: validated.matterId,
        },
        context
      );

      res.status(200).json({
        success: true,
        message: `Processed reminders for ${result.processedCount} tasks; ${result.triggeredReminders.length} reminders triggered.`,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  static async processOverdueTasks(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = (req as any).user;
      const context = {
        userId: user.id,
        userRole: user.role,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'] as string | undefined,
      };

      const validated = processOverdueSchema.parse(req.body || {});
      const result = await PIWorkflowAutomationService.processOverdueTasks(
        {
          asOfDate: validated.asOfDate,
          matterId: validated.matterId,
        },
        context
      );

      res.status(200).json({
        success: true,
        message: `Evaluated ${result.evaluatedCount} tasks; ${result.escalatedCount} tasks transitioned to Overdue.`,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  // ---------------------------------------------------------------------------
  // LIEN CONTROLLERS
  // ---------------------------------------------------------------------------

  static async getLiens(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { matterId } = req.params;
      const user = (req as any).user;
      const data = await PersonalInjuryService.getLiens(matterId, user);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async createLien(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { matterId } = req.params;
      const user = (req as any).user;
      const data = await PersonalInjuryService.createLien(matterId, req.body, user);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async updateLien(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { matterId, lienId } = req.params;
      const user = (req as any).user;
      const data = await PersonalInjuryService.updateLien(matterId, lienId, req.body, user);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  // ---------------------------------------------------------------------------
  // DAMAGES CONTROLLERS
  // ---------------------------------------------------------------------------

  static async getDamages(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { matterId } = req.params;
      const user = (req as any).user;
      const data = await PersonalInjuryService.getDamages(matterId, user);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async createDamage(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { matterId } = req.params;
      const user = (req as any).user;
      const data = await PersonalInjuryService.createDamage(matterId, req.body, user);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async deleteDamage(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { matterId, damageId } = req.params;
      const user = (req as any).user;
      const result = await PersonalInjuryService.deleteDamage(matterId, damageId, user);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  // ---------------------------------------------------------------------------
  // SETTLEMENT CONTROLLERS
  // ---------------------------------------------------------------------------

  static async getSettlements(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { matterId } = req.params;
      const user = (req as any).user;
      const data = await PersonalInjuryService.getSettlements(matterId, user);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async createSettlement(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { matterId } = req.params;
      const user = (req as any).user;
      const data = await PersonalInjuryService.createSettlement(matterId, req.body, user);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async executeSettlement(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { matterId, versionId } = req.params;
      const user = (req as any).user;
      const lienAllocations = Array.isArray(req.body?.lienAllocations) ? req.body.lienAllocations : undefined;
      const data = await PersonalInjuryService.executeSettlement(matterId, versionId, user, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        lienAllocations,
        clientApprovalDate: req.body?.clientApprovalDate,
        clientApprovalEvidence: req.body?.clientApprovalEvidence,
        signedClosingStatementDocId: req.body?.signedClosingStatementDocId,
        clientAdvancePayee: req.body?.clientAdvancePayee,
        otherDeductionsPayee: req.body?.otherDeductionsPayee,
        holdbackReason: req.body?.holdbackReason,
        settlementDepositIds: req.body?.settlementDepositIds,
      });
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  // ---------------------------------------------------------------------------
  // VENDOR CONTROLLERS
  // ---------------------------------------------------------------------------

  static async getVendors(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = (req as any).user;
      const data = await PersonalInjuryService.getVendors(user);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async createVendor(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = (req as any).user;
      const data = await PersonalInjuryService.createVendor(req.body, user);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async getVendorAssignments(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { matterId } = req.params;
      const user = (req as any).user;
      const data = await PersonalInjuryService.getVendorAssignments(matterId, user);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async createVendorAssignment(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { matterId } = req.params;
      const user = (req as any).user;
      const data = await PersonalInjuryService.createVendorAssignment(matterId, req.body, user);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async updateVendorAssignment(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { matterId, assignmentId } = req.params;
      const data = await PersonalInjuryService.updateVendorAssignment(matterId, assignmentId, req.body, (req as any).user);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  // ---------------------------------------------------------------------------
  // DASHBOARD METRICS
  // ---------------------------------------------------------------------------

  static async getPIDashboardMetrics(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = (req as any).user;
      const data = await PersonalInjuryService.getPIDashboardMetrics(user);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
}
