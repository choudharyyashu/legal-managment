import { Router } from 'express';
import { NotificationController } from './notification.controller.js';
import { requireAuth, blockDemoFirmDataAccess } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { updateNotificationPreferencesSchema } from './notification.validation.js';

export const notificationRouter = Router();

notificationRouter.use(requireAuth, blockDemoFirmDataAccess);

notificationRouter.get(
  '/preferences',
  NotificationController.getPreferences
);

notificationRouter.put(
  '/preferences',
  validateRequest({ body: updateNotificationPreferencesSchema }),
  NotificationController.updatePreferences
);

notificationRouter.post(
  '/preferences/reset',
  NotificationController.resetPreferences
);

notificationRouter.get(
  '/alerts',
  NotificationController.getAlerts
);

notificationRouter.get(
  '/feed-state',
  NotificationController.getFeedReadState
);

notificationRouter.post(
  '/feed/read',
  NotificationController.markFeedRead
);
