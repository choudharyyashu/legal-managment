import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { DocumentController } from './document.controller.js';
import { draftRouter } from './drafts/draft.routes.js';
import { documentEventRouter } from './events/event.routes.js';
import { automationRouter } from './catalog/automation.routes.js';
import { officialFormsRouter } from './official-forms/official-forms.routes.js';
import { requireAuth, requirePermission, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { guardMatterReference } from '../../middleware/matterAccess.js';
import { validateRequest } from '../../middleware/validate.js';
import { assertMatterAccess } from '../../middleware/matterAccess.js';
import { AuthenticatedRequest } from '../auth/auth.types.js';
import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import {
  createDocumentSchema,
  updateDocumentSchema,
  clientVisibilitySchema,
  uploadVersionSchema,
  documentQuerySchema,
} from './document.validation.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 }, // 25 MB max per uploaded document
});

const optionalMultipartOrJson = (req: Request, res: Response, next: NextFunction) => {
  const contentType = req.headers['content-type'] || '';
  if (contentType.includes('multipart/form-data')) {
    upload.single('file')(req, res, (err: any) => {
      if (!err) return next();
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return next(new AppError('Document exceeds the 25 MiB upload limit.', 413, 'FILE_TOO_LARGE'));
      }
      if (err instanceof multer.MulterError) {
        return next(AppError.badRequest('Multipart document upload is invalid.', 'INVALID_MULTIPART_UPLOAD'));
      }
      return next(err);
    });
  } else {
    next();
  }
};

export const documentRouter = Router();

documentRouter.use(requireAuth, blockDemoFirmDataAccess);

// Every route for one stored document: people walled off from its matter are refused.
documentRouter.param('id', async (req: Request, _res: Response, next: NextFunction, id: string) => {
  try {
    const doc = await prisma.document.findFirst({ where: { OR: [{ id }, { documentCode: id }] }, select: { matterId: true } });
    if (doc) await assertMatterAccess(doc.matterId, (req as AuthenticatedRequest).user!);
    next();
  } catch (err) {
    next(err);
  }
});

// Sub-router for automated document drafts, PDF conversion & regeneration
documentRouter.use('/drafts', draftRouter);

// Sub-router for event-driven automatic document draft triggers
documentRouter.use('/events', documentEventRouter);

// Sub-router for the 300-Document Automation Catalog
documentRouter.use('/automations', automationRouter);

// Official USCIS and bankruptcy court forms, filled in from the matter
documentRouter.use('/official-forms', officialFormsRouter);

// Storage health & vault statistics
documentRouter.get(
  '/storage/stats',
  requirePermission('documents:view'),
  DocumentController.getStorageStats
);

// Single-step multipart or base64 document upload + OCR extraction
documentRouter.post(
  '/upload',
  requirePermission('documents:upload'),
  optionalMultipartOrJson,
  guardMatterReference,
  DocumentController.uploadNewDocument
);

// Persisted wet-ink / offline execution recording (draft/document/matter vault)
documentRouter.post(
  '/signatures/wet-ink',
  requirePermission('documents:upload'),
  optionalMultipartOrJson,
  guardMatterReference,
  DocumentController.recordWetInkExecution
);

documentRouter.get(
  '/',
  requirePermission('documents:view'),
  validateRequest({ query: documentQuerySchema }),
  guardMatterReference,
  DocumentController.getDocuments
);

documentRouter.get(
  '/:id',
  requirePermission('documents:view'),
  DocumentController.getDocumentById
);

documentRouter.post(
  '/',
  requirePermission('documents:upload'),
  validateRequest({ body: createDocumentSchema }),
  guardMatterReference,
  DocumentController.createDocument
);

documentRouter.post(
  '/:id/upload',
  requirePermission('documents:upload'),
  optionalMultipartOrJson,
  (req: Request, res: Response, next: NextFunction) => {
    if ((req as any).file) return next();
    return validateRequest({ body: uploadVersionSchema })(req, res, next);
  },
  DocumentController.uploadVersion
);

documentRouter.get(
  '/:id/versions',
  requirePermission('documents:view'),
  DocumentController.getVersions
);

documentRouter.get(
  '/:id/versions/:versionId/download',
  requirePermission('documents:view'),
  DocumentController.downloadDocument
);

documentRouter.post(
  '/:id/versions/:versionId/restore',
  requirePermission('documents:upload'),
  DocumentController.restoreVersion
);

documentRouter.get(
  '/:id/ocr',
  requirePermission('documents:view'),
  DocumentController.getOcrDetails
);

documentRouter.post(
  '/:id/ocr',
  requirePermission('documents:upload'),
  DocumentController.runOcrExtraction
);

documentRouter.get(
  '/:id/verify-integrity',
  requirePermission('documents:view'),
  DocumentController.verifyIntegrity
);

documentRouter.get(
  '/:id/download',
  requirePermission('documents:view'),
  DocumentController.downloadDocument
);

documentRouter.patch(
  '/:id/client-visibility',
  requirePermission('documents:upload'),
  validateRequest({ body: clientVisibilitySchema }),
  DocumentController.setClientVisibility
);

documentRouter.patch(
  '/:id',
  requirePermission('documents:upload'),
  validateRequest({ body: updateDocumentSchema }),
  DocumentController.updateDocument
);

documentRouter.delete(
  '/:id',
  requirePermission('documents:delete'),
  DocumentController.deleteDocument
);
