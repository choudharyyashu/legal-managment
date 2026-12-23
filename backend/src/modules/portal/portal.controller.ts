import { Request, Response, NextFunction } from 'express';
import { ClientPortalService } from './portal.service.js';
import { AuthenticatedRequest } from '../auth/auth.types.js';
import { TokenService } from '../auth/token.service.js';

export class ClientPortalController {
  static async getBranding(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const branding = await ClientPortalService.getPortalBranding();
      res.json({ success: true, data: branding });
    } catch (err) {
      next(err);
    }
  }

  static async login(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { email, accessCode } = req.body;
      const result = await ClientPortalService.authenticateClient(email, accessCode);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  static async logout(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const authHeader = req.headers.authorization;
      const token =
        authHeader && authHeader.startsWith('Bearer ')
          ? authHeader.split(' ')[1]
          : req.cookies?.portalAccessToken || '';

      let resolvedClientId = req.user?.id;
      if (!resolvedClientId && token) {
        const decoded = await TokenService.verifyAccessToken(token).catch(() => null);
        if (decoded?.role === 'client' && decoded.userId) {
          resolvedClientId = decoded.userId;
        }
      }

      await ClientPortalService.logoutClient(token, resolvedClientId);
      res.clearCookie('portalAccessToken', { path: '/' });
      res.json({ success: true, message: 'Signed out of Client Portal.' });
    } catch (err) {
      next(err);
    }
  }

  static async forgotPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await ClientPortalService.forgotPortalPassword(req.body.email);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  static async resetPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await ClientPortalService.resetPortalPassword(req.body.token, req.body.newAccessCode);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  static async setClientCredential(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await ClientPortalService.setClientCredential(
        req.params.clientId,
        req.body.accessCode,
        req.user
      );
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  static async getMe(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      res.json({ success: true, data: req.user });
    } catch (err) {
      next(err);
    }
  }

  static async getMatters(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const clientId = req.user?.id || (req.user as any)?.clientId;
      const matters = await ClientPortalService.getAuthorizedMatters(clientId);
      res.json({ success: true, data: matters });
    } catch (err) {
      next(err);
    }
  }

  static async getMatterDetail(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const clientId = req.user?.id || (req.user as any)?.clientId;
      const matter = await ClientPortalService.getMatterDetail(clientId, req.params.matterId);
      res.json({ success: true, data: matter });
    } catch (err) {
      next(err);
    }
  }

  static async getMatterDocuments(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const clientId = req.user?.id || (req.user as any)?.clientId;
      const docs = await ClientPortalService.getMatterDocuments(clientId, req.params.matterId);
      res.json({ success: true, data: docs });
    } catch (err) {
      next(err);
    }
  }

  static async getMatterDocumentRequests(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const clientId = req.user?.id || (req.user as any)?.clientId;
      const requests = await ClientPortalService.getMatterDocumentRequests(clientId, req.params.matterId);
      res.json({ success: true, data: requests });
    } catch (err) {
      next(err);
    }
  }

  static async uploadDocument(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const clientId = req.user?.id || (req.user as any)?.clientId;
      const file = (req as any).file;
      const doc = await ClientPortalService.uploadDocument(clientId, req.params.matterId, {
        title: req.body?.title,
        category: req.body?.category,
        fileSizeBytes: req.body?.fileSizeBytes ? Number(req.body.fileSizeBytes) : undefined,
        file,
      });
      res.status(201).json({ success: true, data: doc });
    } catch (err) {
      next(err);
    }
  }

  static async downloadDocument(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const clientId = req.user?.id || (req.user as any)?.clientId;
      const { buffer, fileName, mimeType } = await ClientPortalService.downloadDocument(
        clientId,
        req.params.matterId,
        req.params.documentId
      );
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${fileName.replace(/"/g, '')}"`);
      res.send(buffer);
    } catch (err) {
      next(err);
    }
  }

  static async getMatterMessages(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const clientId = req.user?.id || (req.user as any)?.clientId;
      const messages = await ClientPortalService.getMatterMessages(clientId, req.params.matterId);
      res.json({ success: true, data: messages });
    } catch (err) {
      next(err);
    }
  }

  static async sendMatterMessage(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const clientId = req.user?.id || (req.user as any)?.clientId;
      const message = await ClientPortalService.sendMatterMessage(clientId, req.params.matterId, req.body.body);
      res.status(201).json({ success: true, data: message });
    } catch (err) {
      next(err);
    }
  }

  static async signDocument(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const clientId = req.user?.id || (req.user as any)?.clientId;
      const result = await ClientPortalService.signDocument(clientId, {
        documentId: req.params.documentId || req.body.documentId,
        signerName: req.body.signerName,
        signatureImageBase64: req.body.signatureImageBase64,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  static async getInvoices(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const clientId = req.user?.id || (req.user as any)?.clientId;
      const invoices = await ClientPortalService.getClientInvoices(clientId);
      res.json({ success: true, data: invoices });
    } catch (err) {
      next(err);
    }
  }

  static async getPayments(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const clientId = req.user?.id || (req.user as any)?.clientId;
      const payments = await ClientPortalService.getClientPayments(clientId);
      res.json({ success: true, data: payments });
    } catch (err) {
      next(err);
    }
  }
}
