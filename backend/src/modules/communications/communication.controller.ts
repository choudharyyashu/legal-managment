/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Communications Controller - Enhanced for Priority 3
 */

import { Request, Response, NextFunction } from 'express';
import { CommunicationService } from './communication.service.js';

export class CommunicationController {
  static async getCommunications(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = (req as any).user;
      const { matterId, clientId, type, search } = req.query;
      const data = await CommunicationService.getCommunications(
        {
          matterId: matterId ? String(matterId) : undefined,
          clientId: clientId ? String(clientId) : undefined,
          type: type ? String(type) : undefined,
          searchQuery: search ? String(search) : undefined,
        },
        user
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async createCommunication(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = (req as any).user;
      const data = await CommunicationService.createCommunication(req.body, user);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async getUnmatchedQueue(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = (req as any).user;
      const data = await CommunicationService.getUnmatchedQueue(user);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async matchCommunication(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const user = (req as any).user;
      const data = await CommunicationService.matchCommunication(id, req.body, user);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async ingestCommunication(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = (req as any).user;
      const data = await CommunicationService.ingestCommunication(req.body, user);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async reviewAndRecordBilling(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const user = (req as any).user;
      const data = await CommunicationService.reviewAndRecordBilling(id, req.body, user);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async twilioSmsWebhook(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const signature = req.get('x-twilio-signature');
      const fullUrl = `${req.protocol}://${req.get('host')}${req.originalUrl}`;
      if (!CommunicationService.verifyTwilioSignature(fullUrl, req.body, signature)) {
        res.status(403).json({
          success: false,
          error: { code: 'INVALID_TWILIO_SIGNATURE', message: 'Twilio webhook signature verification failed.' },
        });
        return;
      }

      await CommunicationService.handleTwilioWebhookEvent('SMS', req.body || {});
      res.status(200).type('text/xml').send('<?xml version="1.0" encoding="UTF-8"?><Response></Response>');
    } catch (err) {
      next(err);
    }
  }

  static async twilioVoiceWebhook(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const signature = req.get('x-twilio-signature');
      const fullUrl = `${req.protocol}://${req.get('host')}${req.originalUrl}`;
      if (!CommunicationService.verifyTwilioSignature(fullUrl, req.body, signature)) {
        res.status(403).json({
          success: false,
          error: { code: 'INVALID_TWILIO_SIGNATURE', message: 'Twilio webhook signature verification failed.' },
        });
        return;
      }

      await CommunicationService.handleTwilioWebhookEvent('VOICE', req.body || {});
      res.status(200).type('text/xml').send('<?xml version="1.0" encoding="UTF-8"?><Response></Response>');
    } catch (err) {
      next(err);
    }
  }

  static async twilioStatusWebhook(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const signature = req.get('x-twilio-signature');
      const fullUrl = `${req.protocol}://${req.get('host')}${req.originalUrl}`;
      if (!CommunicationService.verifyTwilioSignature(fullUrl, req.body, signature)) {
        res.status(403).json({
          success: false,
          error: { code: 'INVALID_TWILIO_SIGNATURE', message: 'Twilio webhook signature verification failed.' },
        });
        return;
      }

      const data = await CommunicationService.handleTwilioStatusWebhook(req.body || {});
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
}
