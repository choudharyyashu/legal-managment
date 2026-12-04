/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Timing Web API v1 Activity Import & Deduplication Service
 *
 * Uses official Timing Web API v1 (`https://web.timingapp.com/api/v1/time-entries`)
 * and guarantees idempotent re-imports via SuggestedBillingCapture.sourceIdentifier @unique.
 */

import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { IntegrationsService } from './integrations.service.js';
import { OAuthTokenVaultService } from './oauth-token-vault.service.js';

export interface TimingActivityImportResult {
  fetched: number;
  imported: number;
  matchedToMatter: number;
  queuedUnmatched: number;
  duplicatesSkipped: number;
}

export class TimingService {
  static async importActivities(options: {
    startDate?: string;
    endDate?: string;
    daysBack?: number;
    userId?: string;
  } = {}): Promise<TimingActivityImportResult> {
    IntegrationsService.loadSavedConfigurations();
    const token = process.env.TIMING_API_TOKEN;
    if (!token) {
      throw AppError.badRequest(
        'Timing API Token (TIMING_API_TOKEN) is required to import desktop time entries.',
        'TIMING_TOKEN_MISSING'
      );
    }

    let effectiveStartDate = options.startDate;
    if (!effectiveStartDate && options.daysBack !== undefined) {
      const days = Number(options.daysBack);
      if (!Number.isFinite(days) || days < 1 || days > 365) {
        throw AppError.badRequest('daysBack must be a number between 1 and 365.', 'INVALID_DAYS_BACK');
      }
      effectiveStartDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
    }

    const params = new URLSearchParams({ include_child_projects: 'true' });
    if (effectiveStartDate) params.set('start_date_min', effectiveStartDate);
    if (options.endDate) params.set('start_date_max', options.endDate);
    const teamId = (process.env.TIMING_TEAM_ID || '').trim();
    if (teamId) {
      params.set('team_id', teamId);
    }

    const res = await fetch(`https://web.timingapp.com/api/v1/time-entries?${params.toString()}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      const err: any = await res.json().catch(() => ({}));
      throw AppError.badRequest(
        `Timing API request failed (${res.status}): ${err.message || 'Check Timing Web API Token'}`,
        'TIMING_API_ERROR'
      );
    }

    const json: any = await res.json();
    const entries: any[] = Array.isArray(json.data) ? json.data : [];

    const activeMatters = await prisma.matter.findMany({
      where: { status: 'Active' },
      select: { id: true, matterNumber: true, title: true, hourlyRate: true },
    });

    let imported = 0;
    let matchedToMatter = 0;
    let queuedUnmatched = 0;
    let duplicatesSkipped = 0;

    for (const entry of entries) {
      const rawExtId = String(entry.self || entry.id || `${entry.start_date}_${entry.duration}`).replace(/^\/api\/v1\/time-entries\//, '');
      const sourceIdentifier = `timing:${rawExtId}`;

      const exists = await prisma.suggestedBillingCapture.findUnique({ where: { sourceIdentifier } });
      if (exists) {
        duplicatesSkipped++;
        continue;
      }

      const durationSeconds = Math.max(60, Math.round(Number(entry.duration || 0)));
      const suggestedHours = Number(Math.max(0.1, Math.ceil(durationSeconds / 360) / 10).toFixed(2));
      const projectTitle = String(entry.project?.title || '');
      const notesAndTitle = `${projectTitle} ${entry.title || ''} ${entry.notes || ''}`.trim();

      const matchedMatter = activeMatters.find(
        (m) =>
          (m.matterNumber && notesAndTitle.includes(m.matterNumber)) ||
          (projectTitle && m.title.toLowerCase() === projectTitle.toLowerCase())
      );

      await prisma.suggestedBillingCapture.create({
        data: {
          sourceType: 'Timing',
          sourceIdentifier,
          matterId: matchedMatter ? matchedMatter.id : null,
          date: entry.start_date ? new Date(entry.start_date) : new Date(),
          actualDurationSeconds: durationSeconds,
          suggestedHours,
          matchConfidence: matchedMatter ? 92 : 0,
          activityDescription: entry.title || entry.notes || projectTitle || 'Timing Desktop Activity',
          detectedRate: matchedMatter?.hourlyRate ? Number(matchedMatter.hourlyRate) : 350,
          isConverted: false,
          isDismissed: false,
        },
      });

      imported++;
      if (matchedMatter) matchedToMatter++;
      else queuedUnmatched++;
    }

    OAuthTokenVaultService.appendSyncLog({
      providerId: 'timing',
      operation: 'IMPORT_TIMING_ACTIVITIES',
      status: 'SUCCESS',
      details: `Fetched ${entries.length}, Imported ${imported}, Matched ${matchedToMatter}, Unmatched ${queuedUnmatched}, Duplicates Skipped ${duplicatesSkipped}`,
    });

    return {
      fetched: entries.length,
      imported,
      matchedToMatter,
      queuedUnmatched,
      duplicatesSkipped,
    };
  }
}
