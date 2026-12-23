import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../../auth/auth.types.js';
import { AutomationCatalogService } from './automation-catalog.service.js';
import { TemplateWordingService } from './wording.service.js';
import { AppError } from '../../../errors/AppError.js';

export class AutomationController {
  static async listAutomations(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await AutomationCatalogService.listAutomations(req.query as any);
      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  static async getSummary(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const summary = AutomationCatalogService.getSummary();
      res.status(200).json({
        success: true,
        data: summary,
      });
    } catch (err) {
      next(err);
    }
  }

  static async getAutomationById(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const item = await AutomationCatalogService.getAutomationById(req.params.catalogId);
      res.status(200).json({
        success: true,
        data: item,
      });
    } catch (err) {
      next(err);
    }
  }

  static async materializeCatalog(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const { practiceAreaId, limit } = req.body || {};
      const result = await AutomationCatalogService.materializeCatalog(req.user!.id, {
        practiceAreaId,
        limit: limit ? Number(limit) : undefined,
      });
      res.status(200).json({
        success: true,
        message: `Materialized ${result.totalProcessed} automation templates (${result.createdCount} created, ${result.existingCount} already registered).`,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  /** Without dryRun: false this only lists what would change. */
  static async publishContent(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const { dryRun, catalogIds } = req.body || {};
      const result = await AutomationCatalogService.publishCatalogContent(req.user!, {
        dryRun: dryRun !== false,
        catalogIds: Array.isArray(catalogIds) ? catalogIds.map(String) : undefined,
      });
      res.status(200).json({
        success: true,
        message: result.dryRun
          ? `${result.published.length} template(s) would get version ${result.version}. Nothing was changed.`
          : `${result.published.length} template(s) now use version ${result.version}.`,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  static async getWording(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      res.status(200).json({ success: true, data: await TemplateWordingService.getWording(req.params.catalogId) });
    } catch (err) {
      next(err);
    }
  }

  static async saveWording(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await TemplateWordingService.saveWording(req.params.catalogId, req.body, req.user!, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      res.status(201).json({ success: true, message: 'The wording was saved as a new version. It is not in use until an attorney approves it.', data });
    } catch (err) {
      next(err);
    }
  }

  static reviewWording(decision: 'APPROVE' | 'REJECT') {
    return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
      try {
        const data = await TemplateWordingService.review(req.params.catalogId, req.params.versionId, decision, req.body, req.user!, {
          ipAddress: req.ip,
          userAgent: req.get('user-agent'),
        });
        res.status(200).json({ success: true, message: decision === 'APPROVE' ? 'The wording is approved and in use.' : 'The wording was rejected.', data });
      } catch (err) {
        next(err);
      }
    };
  }

  static async getReviewPackage(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const documents = await TemplateWordingService.reviewPackage(req.query.scope === 'all');
      res.status(200).json({ success: true, data: { total: documents.length, documents } });
    } catch (err) {
      next(err);
    }
  }

  static async triggerAutomation(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const { matterId, customOverrides } = req.body || {};
      if (!matterId) {
        throw AppError.badRequest('matterId is required to trigger a document automation.', 'MATTER_ID_REQUIRED');
      }

      const result = await AutomationCatalogService.triggerAutomation(
        req.params.catalogId,
        matterId,
        req.user!,
        customOverrides || {},
        { ipAddress: req.ip, userAgent: req.get('user-agent') }
      );

      res.status(result.isDuplicate ? 200 : 201).json({
        success: true,
        message: result.isDuplicate
          ? `Active draft '${result.draft.draftCode}' already exists for ${result.automation.catalogId}.`
          : `Automation ${result.automation.catalogId} generated draft '${result.draft.draftCode}'.`,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }
}
