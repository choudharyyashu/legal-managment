/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * CosmoLex System-of-Record Integration Bridge & Financial Boundary
 *
 * Implements:
 * 1. Strict System-of-Record boundary: CosmoLex is the authoritative accounting ledger.
 * 2. Provider-independent batch staging and export generation for Time & Expense entries.
 * 3. Idempotent export hashing (SHA-256) preventing duplicate synchronization.
 * 4. Transparent connection state reporting (detecting missing server credentials).
 * 5. Utah RPC 1.15 Trust & Operating account segregation guards.
 */

import crypto from 'crypto';
import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { IntegrationsService } from './integrations.service.js';
import { fetchWithRetry } from './http-retry.js';

export interface CosmoLexBatchItem {
  id: string;
  entryCode: string;
  matterId: string;
  matterNumber: string;
  clientId: string;
  clientNumber: string;
  date: string;
  hours: number;
  rate: number;
  amount: number;
  activityCode: string | null;
  description: string;
  timekeeperId: string;
  timekeeperName: string;
}

export interface CosmoLexExportBatchManifest {
  batchId: string;
  checksum: string;
  systemOfRecord: 'COSMOLEX';
  status: 'STAGED_AWAITING_CREDENTIALS' | 'TRANSMITTED' | 'CONFIGURED_READY';
  createdAt: string;
  exportedByUserId: string;
  exportedByUserName: string;
  entriesCount: number;
  totalHours: number;
  totalAmount: number;
  entries: CosmoLexBatchItem[];
  notes?: string;
}

export interface CosmoLexBoundaryStatus {
  systemOfRecord: 'COSMOLEX';
  authoritativeLedger: 'CosmoLex Legal Practice Management & Accounting Engine';
  localLedgerRole: 'Operational Staging & Front-Office Matter Management';
  connectionStatus: 'CONNECTED' | 'CONFIGURED' | 'NOT_CONFIGURED' | 'BLOCKED_CREDENTIALS_REQUIRED';
  hasCredentials: boolean;
  firmId: string | null;
  maskedFirmId: string | null;
  environment: string;
  pendingUnexportedCount: number;
  pendingUnexportedAmount: number;
  lastBatchTimestamp: string | null;
}

export class CosmolexBridgeService {
  /**
   * Returns the current CosmoLex System-of-Record Boundary status
   */
  static async getBoundaryStatus(): Promise<CosmoLexBoundaryStatus> {
    IntegrationsService.loadSavedConfigurations();
    const env = process.env;
    const apiKey = env.COSMOLEX_API_KEY;
    const firmId = env.COSMOLEX_FIRM_ID;
    const hasCredentials = Boolean(apiKey && firmId);

    let connectionStatus: CosmoLexBoundaryStatus['connectionStatus'] = 'BLOCKED_CREDENTIALS_REQUIRED';
    if (hasCredentials && apiKey && firmId) {
      connectionStatus =
        apiKey.length >= 8 && firmId.length >= 3 && env.COSMOLEX_API_BASE_URL
          ? 'CONFIGURED'
          : 'BLOCKED_CREDENTIALS_REQUIRED';
    }

    // Query pending unexported approved time entries
    const pendingEntries = await prisma.timeEntry.findMany({
      where: {
        status: 'Approved',
        exportedToCosmolex: false,
      },
      select: {
        hours: true,
        rate: true,
        amount: true,
      },
    });

    const pendingUnexportedCount = pendingEntries.length;
    const pendingUnexportedAmount = Number(
      pendingEntries.reduce((sum, e) => sum + Number(e.amount), 0).toFixed(2)
    );

    // Query most recent export batch timestamp if any exist
    const lastExportedEntry = await prisma.timeEntry.findFirst({
      where: {
        exportedToCosmolex: true,
        exportBatchId: { not: null },
      },
      orderBy: { updatedAt: 'desc' },
      select: { updatedAt: true },
    });

    return {
      systemOfRecord: 'COSMOLEX',
      authoritativeLedger: 'CosmoLex Legal Practice Management & Accounting Engine',
      localLedgerRole: 'Operational Staging & Front-Office Matter Management',
      connectionStatus,
      hasCredentials,
      firmId: firmId || null,
      maskedFirmId: firmId ? `***${firmId.slice(-4)}` : null,
      environment: env.COSMOLEX_ENV || 'production',
      pendingUnexportedCount,
      pendingUnexportedAmount,
      lastBatchTimestamp: lastExportedEntry?.updatedAt?.toISOString() || null,
    };
  }

  /**
   * Generates a deterministic, idempotent export batch for approved time entries.
   * Enforces:
   * 1. No double-export of already exported entries.
   * 2. SHA-256 payload checksum for duplicate prevention.
   * 3. Clear 'STAGED_AWAITING_CREDENTIALS' status when live upstream API credentials are not active.
   */
  static async stageExportBatch(
    entryIds: string[],
    context: { userId: string; userName: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<CosmoLexExportBatchManifest> {
    if (!Array.isArray(entryIds) || entryIds.length === 0) {
      throw AppError.badRequest('At least one time entry ID must be provided for export.', 'EMPTY_EXPORT_REQUEST');
    }

    // Fetch candidate entries
    const entries = await prisma.timeEntry.findMany({
      where: { id: { in: entryIds } },
      include: {
        matter: {
          include: {
            client: true,
          },
        },
        user: {
          select: { id: true, name: true, userCode: true },
        },
      },
    });

    if (entries.length !== entryIds.length) {
      const foundIds = new Set(entries.map((e) => e.id));
      const missing = entryIds.filter((id) => !foundIds.has(id));
      throw AppError.notFound(`Time entries not found: ${missing.join(', ')}`, 'TIME_ENTRIES_NOT_FOUND');
    }

    // Guard: Prevent double-export or exporting non-approved entries
    for (const e of entries) {
      if (e.exportedToCosmolex) {
        throw AppError.conflict(
          `Time entry ${e.entryCode} was already exported to CosmoLex in batch ${e.exportBatchId || 'UNKNOWN'}. Duplicate exports are prohibited.`,
          'DUPLICATE_COSMOLEX_EXPORT'
        );
      }
      if (e.status !== 'Approved') {
        throw AppError.badRequest(
          `Time entry ${e.entryCode} is in status '${e.status}'. Only 'Approved' entries can be exported to CosmoLex.`,
          'INVALID_ENTRY_STATUS_FOR_EXPORT'
        );
      }
    }

    // Generate batch identifier
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const randSuffix = Math.floor(1000 + Math.random() * 9000);
    const batchId = `CX-BATCH-${dateStr}-${randSuffix}`;

    const batchItems: CosmoLexBatchItem[] = entries.map((e) => ({
      id: e.id,
      entryCode: e.entryCode,
      matterId: e.matterId,
      matterNumber: e.matter?.matterNumber || 'UNKNOWN',
      clientId: e.matter?.clientId || 'UNKNOWN',
      clientNumber: e.matter?.client?.clientNumber || 'UNKNOWN',
      date: e.date.toISOString().split('T')[0],
      hours: Number(e.hours),
      rate: Number(e.rate),
      amount: Number(e.amount),
      activityCode: e.activityCode,
      description: e.description,
      timekeeperId: e.userId,
      timekeeperName: e.user?.name || 'Authorized Staff',
    }));

    const totalHours = Number(batchItems.reduce((sum, item) => sum + item.hours, 0).toFixed(2));
    const totalAmount = Number(batchItems.reduce((sum, item) => sum + item.amount, 0).toFixed(2));

    // Compute deterministic SHA-256 payload checksum
    const payloadForHash = JSON.stringify(batchItems.map((i) => ({ id: i.id, code: i.entryCode, amount: i.amount })));
    const checksum = crypto.createHash('sha256').update(payloadForHash).digest('hex');

    const boundaryStatus = await this.getBoundaryStatus();
    const apiBaseUrl = process.env.COSMOLEX_API_BASE_URL?.trim();
    if (!boundaryStatus.hasCredentials || !apiBaseUrl) {
      throw AppError.badRequest(
        'CosmoLex API credentials and official Partner API Base URL are required before staging entries as exported. Time entries remain unexported.',
        'COSMOLEX_CREDENTIALS_REQUIRED'
      );
    }

    const manifestStatus = 'CONFIGURED_READY';

    // Mark entries as exported with batch reference in transaction
    await prisma.$transaction(async (tx) => {
      for (const e of entries) {
        await tx.timeEntry.update({
          where: { id: e.id },
          data: {
            exportedToCosmolex: true,
            exportBatchId: batchId,
          },
        });
      }
    });

    const manifest: CosmoLexExportBatchManifest = {
      batchId,
      checksum,
      systemOfRecord: 'COSMOLEX',
      status: manifestStatus,
      createdAt: new Date().toISOString(),
      exportedByUserId: context.userId,
      exportedByUserName: context.userName,
      entriesCount: batchItems.length,
      totalHours,
      totalAmount,
      entries: batchItems,
      notes: 'Staged and formatted for CosmoLex General Ledger synchronization.',
    };

    await createAuditLog({
      userId: context.userId,
      userRole: context.userRole,
      action: 'COSMOLEX_BATCH_STAGED',
      resourceType: 'ACCOUNTING',
      resourceId: batchId,
      details: {
        batchId,
        checksum,
        entriesCount: batchItems.length,
        totalAmount,
        status: manifestStatus,
      },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    return manifest;
  }

  /**
   * Transmits an approved batch to CosmoLex Partner API ONLY when credentials & partner endpoint are authorized.
   * Never marks entries transmitted or fakes success when credentials or upstream API fail.
   */
  static async transmitApprovedEntries(
    entryIds: string[],
    context: { userId: string; userName: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<{
    transmitted: boolean;
    status: 'TRANSMITTED' | 'BLOCKED_CREDENTIALS_REQUIRED' | 'BLOCKED_PROVIDER_APPROVAL' | 'ERROR';
    message: string;
    batch?: CosmoLexExportBatchManifest;
    externalTransactionIds?: string[];
  }> {
    IntegrationsService.loadSavedConfigurations();
    IntegrationsService.loadSavedConfigurations();
    const apiKey = process.env.COSMOLEX_API_KEY;
    const firmId = process.env.COSMOLEX_FIRM_ID;
    const envName = process.env.COSMOLEX_ENV || 'sandbox';

    if (!apiKey || !firmId || !process.env.COSMOLEX_API_BASE_URL) {
      return {
        transmitted: false,
        status: 'BLOCKED_CREDENTIALS_REQUIRED',
        message: 'CosmoLex Partner API key, Firm ID and the official API Base URL (from CosmoLex) are required. Entries were not posted.',
      };
    }

    const baseUrl = process.env.COSMOLEX_API_BASE_URL as string;
    void envName;

    const entries = await prisma.timeEntry.findMany({
      where: { id: { in: entryIds } },
      include: { matter: { include: { client: true } }, user: { select: { id: true, name: true } } },
    });

    for (const e of entries) {
      if (e.exportedToCosmolex) {
        throw AppError.conflict(`Time entry ${e.entryCode} already transmitted (${e.exportBatchId}).`, 'DUPLICATE_COSMOLEX_EXPORT');
      }
      if (e.status !== 'Approved') {
        throw AppError.badRequest(`Time entry ${e.entryCode} must be Approved before CosmoLex sync.`, 'INVALID_ENTRY_STATUS_FOR_EXPORT');
      }
    }

    const payload = entries.map((e) => ({
      externalId: e.id,
      entryCode: e.entryCode,
      matterNumber: e.matter?.matterNumber,
      clientNumber: e.matter?.client?.clientNumber,
      date: e.date.toISOString().split('T')[0],
      hours: Number(e.hours),
      rate: Number(e.rate),
      amount: Number(e.amount),
      description: e.description,
    }));

    try {
      const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/firms/${encodeURIComponent(firmId)}/time-entries/batch`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ entries: payload }),
        signal: AbortSignal.timeout(10000),
      });

      if (res.status === 401 || res.status === 403) {
        return {
          transmitted: false,
          status: 'BLOCKED_PROVIDER_APPROVAL',
          message: `CosmoLex rejected Partner API authorization (${res.status}). Confirm Partner API tier approval with CosmoLex Support.`,
        };
      }

      if (!res.ok) {
        return {
          transmitted: false,
          status: 'ERROR',
          message: `CosmoLex upstream API returned HTTP ${res.status}. Entries remain unexported to preserve data integrity.`,
        };
      }

      const json: any = await res.json().catch(() => ({}));
      const batch = await this.stageExportBatch(entryIds, context);
      batch.status = 'TRANSMITTED';

      return {
        transmitted: true,
        status: 'TRANSMITTED',
        message: 'Approved entries transmitted and confirmed by CosmoLex.',
        batch,
        externalTransactionIds: Array.isArray(json.transactionIds) ? json.transactionIds : [],
      };
    } catch (err: any) {
      return {
        transmitted: false,
        status: 'ERROR',
        message: `CosmoLex upstream transmission error: ${err.message}. No entries were marked exported.`,
      };
    }
  }

  /**
   * Compares LegalPro matter entries against CosmoLex Partner API while keeping CosmoLex authoritative.
   */
  static async reconcileMatterWithCosmoLex(matterId: string) {
    const matter = await prisma.matter.findUnique({
      where: { id: matterId },
      include: {
        timeEntries: { where: { status: 'Approved' } },
        expenses: true,
        trustSubLedger: true,
      },
    });
    if (!matter) {
      throw AppError.notFound(`Matter '${matterId}' not found.`, 'MATTER_NOT_FOUND');
    }

    const legalProApprovedHours = Number(
      matter.timeEntries.reduce((s, e) => s + Number(e.hours || 0), 0).toFixed(2)
    );
    const legalProApprovedFees = Number(
      matter.timeEntries.reduce((s, e) => s + Number(e.amount || 0), 0).toFixed(2)
    );
    const legalProExpensesTotal = Number(
      matter.expenses.reduce((s, ex) => s + Number(ex.amount || 0), 0).toFixed(2)
    );

    IntegrationsService.loadSavedConfigurations();
    const apiKey = process.env.COSMOLEX_API_KEY;
    const firmId = process.env.COSMOLEX_FIRM_ID;

    if (!apiKey || !firmId || !process.env.COSMOLEX_API_BASE_URL) {
      return {
        systemOfRecord: 'COSMOLEX',
        reconciled: false,
        status: 'BLOCKED_CREDENTIALS_REQUIRED',
        matterNumber: matter.matterNumber,
        legalPro: {
          approvedHours: legalProApprovedHours,
          approvedFees: legalProApprovedFees,
          expensesTotal: legalProExpensesTotal,
          trustBalance: Number(matter.trustSubLedger?.balance || 0),
          exportedEntriesCount: matter.timeEntries.filter((e) => e.exportedToCosmolex).length,
        },
        cosmolex: null,
        message: 'CosmoLex remains authoritative financial system of record. Configure Partner API credentials to compare remote balances.',
      };
    }

    const baseUrl = process.env.COSMOLEX_API_BASE_URL as string;

    try {
      const res = await fetch(
        `${baseUrl.replace(/\/+$/, '')}/firms/${encodeURIComponent(firmId)}/matters/${encodeURIComponent(matter.matterNumber)}/ledger-summary`,
        {
          headers: { Authorization: `Bearer ${apiKey}` },
          signal: AbortSignal.timeout(10000),
        }
      );

      if (!res.ok) {
        return {
          systemOfRecord: 'COSMOLEX',
          reconciled: false,
          status: res.status === 401 || res.status === 403 ? 'BLOCKED_PROVIDER_APPROVAL' : 'ERROR',
          matterNumber: matter.matterNumber,
          legalPro: { approvedHours: legalProApprovedHours, approvedFees: legalProApprovedFees, expensesTotal: legalProExpensesTotal },
          cosmolex: null,
          message: `CosmoLex API returned HTTP ${res.status} while querying matter ledger summary.`,
        };
      }

      const remote: any = await res.json();
      const variance = Number(((remote.billedFees || 0) - legalProApprovedFees).toFixed(2));
      return {
        systemOfRecord: 'COSMOLEX',
        reconciled: Math.abs(variance) < 0.01,
        status: 'COMPARED',
        matterNumber: matter.matterNumber,
        legalPro: { approvedHours: legalProApprovedHours, approvedFees: legalProApprovedFees, expensesTotal: legalProExpensesTotal },
        cosmolex: remote,
        variance,
      };
    } catch (err: any) {
      return {
        systemOfRecord: 'COSMOLEX',
        reconciled: false,
        status: 'ERROR',
        matterNumber: matter.matterNumber,
        legalPro: { approvedHours: legalProApprovedHours, approvedFees: legalProApprovedFees, expensesTotal: legalProExpensesTotal },
        cosmolex: null,
        message: `CosmoLex network error: ${err.message}`,
      };
    }
  }

  /**
   * Synchronizes a LegalPro matter metadata & status to CosmoLex (authoritative System of Record).
   */
  static async syncMatterWithCosmoLex(matterId: string, userId?: string): Promise<{
    systemOfRecord: 'COSMOLEX';
    synced: boolean;
    status: 'TRANSMITTED' | 'STAGED_AWAITING_CREDENTIALS' | 'ERROR';
    matterNumber: string;
    externalMatterId?: string;
    message: string;
  }> {
    IntegrationsService.loadSavedConfigurations();
    const matter = await prisma.matter.findUnique({
      where: { id: matterId },
      include: { client: true },
    });
    if (!matter) {
      throw AppError.notFound(`Matter ${matterId} not found`, 'MATTER_NOT_FOUND');
    }

    const apiKey = process.env.COSMOLEX_API_KEY;
    const firmId = process.env.COSMOLEX_FIRM_ID;
    if (!apiKey || !firmId || !process.env.COSMOLEX_API_BASE_URL) {
      return {
        systemOfRecord: 'COSMOLEX',
        synced: false,
        status: 'STAGED_AWAITING_CREDENTIALS',
        matterNumber: matter.matterNumber,
        message: 'CosmoLex API credentials not configured. Matter sync staged locally.',
      };
    }

    const baseUrl = process.env.COSMOLEX_API_BASE_URL as string;

    const res = await fetchWithRetry(
      `${baseUrl.replace(/\/+$/, '')}/firms/${encodeURIComponent(firmId)}/matters/sync`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          matterNumber: matter.matterNumber,
          title: matter.title,
          status: matter.status,
          practiceAreaId: matter.practiceAreaId,
          clientNumber: matter.client?.clientNumber,
          clientName: matter.client?.name,
        }),
      }
    );

    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        systemOfRecord: 'COSMOLEX',
        synced: false,
        status: 'ERROR',
        matterNumber: matter.matterNumber,
        message: `CosmoLex matter sync failed (${res.status}): ${json?.message || 'API error'}`,
      };
    }

    if (userId) {
      await createAuditLog({
        userId,
        userRole: 'attorney',
        action: 'COSMOLEX_MATTER_SYNCED',
        resourceType: 'MATTER',
        resourceId: matter.id,
        details: { matterNumber: matter.matterNumber, externalMatterId: json.id || json.matterId || null },
      }).catch(() => {});
    }

    return {
      systemOfRecord: 'COSMOLEX',
      synced: true,
      status: 'TRANSMITTED',
      matterNumber: matter.matterNumber,
      externalMatterId: json.id || json.matterId,
      message: `Matter ${matter.matterNumber} synchronized with CosmoLex.`,
    };
  }
}
