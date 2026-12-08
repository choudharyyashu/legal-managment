/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Dropbox Business Official REST v2 Integration Service
 *
 * Implements:
 * - OAuth 2.0 Authorization URL, Code Exchange & Refresh Token lifecycle
 * - Matter folder creation (`/2/files/create_folder_v2`, idempotent on 409)
 * - File upload & revision (`/2/files/upload` with `mode: update` / `overwrite`, preserving permissions & preventing duplicates)
 * - Revision verification (`/2/files/list_revisions`)
 */

import { AppError } from '../../errors/AppError.js';
import { IntegrationsService } from './integrations.service.js';
import { OAuthTokenVaultService } from './oauth-token-vault.service.js';
import { fetchWithRetry, generatePkcePair } from './http-retry.js';

const DROPBOX_SCOPES = ['account_info.read', 'files.metadata.read', 'files.content.read', 'files.content.write', 'sharing.write'];

export class DropboxService {
  private static getConfig() {
    IntegrationsService.loadSavedConfigurations();
    return {
      appKey: process.env.DROPBOX_APP_KEY,
      appSecret: process.env.DROPBOX_APP_SECRET,
      accessToken: process.env.DROPBOX_ACCESS_TOKEN,
      refreshToken: process.env.DROPBOX_REFRESH_TOKEN,
      rootFolder: process.env.DROPBOX_ROOT_FOLDER || '/Utah-Litigation-Discovery',
    };
  }

  static getAuthorizationUrl(
    redirectUri: string,
    state: string
  ): { authUrl: string; scopes: string[]; codeVerifier: string } {
    const { appKey } = this.getConfig();
    if (!appKey) {
      throw AppError.badRequest('Dropbox App Key is required before starting OAuth.', 'DROPBOX_APP_KEY_MISSING');
    }

    const pkce = generatePkcePair();
    const params = new URLSearchParams({
      client_id: appKey,
      response_type: 'code',
      redirect_uri: redirectUri,
      token_access_type: 'offline',
      scope: DROPBOX_SCOPES.join(' '),
      state,
      code_challenge: pkce.codeChallenge,
      code_challenge_method: pkce.codeChallengeMethod,
    });

    return {
      authUrl: `https://www.dropbox.com/oauth2/authorize?${params.toString()}`,
      scopes: DROPBOX_SCOPES,
      codeVerifier: pkce.codeVerifier,
    };
  }

  static async exchangeAuthorizationCode(code: string, redirectUri: string, codeVerifier?: string) {
    const { appKey, appSecret } = this.getConfig();
    if (!appKey || !appSecret) {
      throw AppError.badRequest('Dropbox App Key and App Secret are required.', 'DROPBOX_CREDENTIALS_MISSING');
    }

    const body = new URLSearchParams({
      code,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
      client_id: appKey,
      client_secret: appSecret,
      ...(codeVerifier ? { code_verifier: codeVerifier } : {}),
    });

    const res = await fetchWithRetry('https://api.dropboxapi.com/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    const data: any = await res.json();
    if (!res.ok || !data.access_token) {
      throw AppError.badRequest(
        `Dropbox OAuth exchange failed: ${data.error_description || data.error || res.status}`,
        'DROPBOX_OAUTH_FAILED'
      );
    }

    const expiresAt = data.expires_in
      ? new Date(Date.now() + Number(data.expires_in) * 1000).toISOString()
      : undefined;

    OAuthTokenVaultService.saveToken({
      providerId: 'dropbox',
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt,
      scopes: DROPBOX_SCOPES,
      updatedAt: new Date().toISOString(),
    });

    process.env.DROPBOX_ACCESS_TOKEN = data.access_token;
    if (data.refresh_token) process.env.DROPBOX_REFRESH_TOKEN = data.refresh_token;

    return { connected: true, hasRefreshToken: Boolean(data.refresh_token), expiresAt };
  }

  static async getValidAccessToken(): Promise<string> {
    const cfg = this.getConfig();
    const stored = OAuthTokenVaultService.getToken('dropbox');

    if (stored?.accessToken && (!stored.expiresAt || new Date(stored.expiresAt).getTime() > Date.now() + 60_000)) {
      return stored.accessToken;
    }

    const refreshToken = stored?.refreshToken || cfg.refreshToken;
    if (refreshToken && cfg.appKey && cfg.appSecret) {
      const body = new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: cfg.appKey,
        client_secret: cfg.appSecret,
      });
      const res = await fetch('https://api.dropboxapi.com/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal: AbortSignal.timeout(10000),
      });
      const data: any = await res.json();
      if (res.ok && data.access_token) {
        const expiresAt = new Date(Date.now() + Number(data.expires_in || 14400) * 1000).toISOString();
        const rotatedRefreshToken = data.refresh_token || refreshToken;
        OAuthTokenVaultService.saveToken({
          providerId: 'dropbox',
          accessToken: data.access_token,
          refreshToken: rotatedRefreshToken,
          expiresAt,
          scopes: stored?.scopes || DROPBOX_SCOPES,
          updatedAt: new Date().toISOString(),
        });
        process.env.DROPBOX_ACCESS_TOKEN = data.access_token;
        if (rotatedRefreshToken) process.env.DROPBOX_REFRESH_TOKEN = rotatedRefreshToken;
        return data.access_token;
      }
    }

    if (cfg.accessToken) return cfg.accessToken;
    throw AppError.badRequest('Dropbox OAuth Access Token or Refresh Token is required.', 'DROPBOX_TOKEN_MISSING');
  }

  static async ensureMatterFolder(matterNumber: string): Promise<string> {
    const token = await this.getValidAccessToken();
    const { rootFolder } = this.getConfig();
    const cleanRoot = rootFolder.startsWith('/') ? rootFolder : `/${rootFolder}`;
    const folderPath = `${cleanRoot.replace(/\/+$/, '')}/${matterNumber}`;

    const res = await fetch('https://api.dropboxapi.com/2/files/create_folder_v2', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: folderPath, autorename: false }),
      signal: AbortSignal.timeout(10000),
    });

    // 409 is idempotent ONLY when folder already exists (path/conflict/folder)
    if (!res.ok) {
      const err: any = await res.json().catch(() => ({}));
      const summary = String(err?.error_summary || '');
      if (res.status === 409 && summary.includes('path/conflict/folder')) {
        return folderPath;
      }
      throw AppError.badRequest(
        `Dropbox create_folder_v2 failed (${res.status}): ${summary || 'Folder error'}`,
        'DROPBOX_FOLDER_FAILED'
      );
    }

    return folderPath;
  }

  /**
   * Uploads or revises a document inside the mapped Dropbox matter folder.
   * Checks prior revision first (`mode: update`) and disables `autorename` to guarantee zero duplicate files.
   */
  static async uploadOrReviseDocument(params: {
    matterNumber: string;
    matterId?: string;
    fileName: string;
    buffer: Buffer;
  }): Promise<{ fileId: string; rev: string; pathDisplay: string; revisionCount: number }> {
    const token = await this.getValidAccessToken();
    const folderPath = await this.ensureMatterFolder(params.matterNumber);
    const safeName = params.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const targetPath = `${folderPath}/${safeName}`;

    // Check existing metadata so revision updates the exact file cleanly
    let existingRev: string | null = null;
    const metaRes = await fetch('https://api.dropboxapi.com/2/files/get_metadata', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: targetPath }),
      signal: AbortSignal.timeout(8000),
    });
    if (metaRes.ok) {
      const meta: any = await metaRes.json();
      existingRev = meta.rev || null;
    }

    const dropboxArg = {
      path: targetPath,
      mode: existingRev ? { '.tag': 'update', update: existingRev } : 'overwrite',
      autorename: false,
      mute: false,
    };

    const asciiSafeArg = JSON.stringify(dropboxArg).replace(/[\u007f-\uffff]/g, (c) =>
      '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4)
    );

    const uploadRes = await fetch('https://content.dropboxapi.com/2/files/upload', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/octet-stream',
        'Dropbox-API-Arg': asciiSafeArg,
      },
      body: new Uint8Array(params.buffer),
      signal: AbortSignal.timeout(15000),
    });

    const uploaded: any = await uploadRes.json().catch(() => ({}));
    if (!uploadRes.ok || !uploaded.id) {
      throw AppError.badRequest(
        `Dropbox upload failed (${uploadRes.status}): ${uploaded?.error_summary || 'Upload error'}`,
        'DROPBOX_UPLOAD_FAILED'
      );
    }

    const revRes = await fetch('https://api.dropboxapi.com/2/files/list_revisions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: uploaded.path_lower || targetPath, mode: 'path', limit: 20 }),
      signal: AbortSignal.timeout(8000),
    });
    const revJson: any = revRes.ok ? await revRes.json() : { entries: [] };
    const revisionCount = Array.isArray(revJson.entries) ? revJson.entries.length : 1;

    OAuthTokenVaultService.setDocumentMapping(`dbx:${params.matterNumber}:${safeName}`, {
      provider: 'dropbox',
      externalId: uploaded.id,
      folderPath,
      lastRev: uploaded.rev,
    });

    OAuthTokenVaultService.appendSyncLog({
      providerId: 'dropbox',
      operation: existingRev ? 'REVISE_DOCUMENT' : 'UPLOAD_DOCUMENT',
      status: 'SUCCESS',
      matterId: params.matterId,
      externalId: uploaded.id,
      details: `${existingRev ? 'Revised' : 'Uploaded'} '${safeName}' at '${targetPath}' (Rev ${uploaded.rev}, History count: ${revisionCount})`,
    });

    return {
      fileId: uploaded.id,
      rev: uploaded.rev,
      pathDisplay: uploaded.path_display || targetPath,
      revisionCount,
    };
  }

  /**
   * Lists files inside a Dropbox matter folder.
   */
  static async listMatterFiles(matterNumber: string): Promise<Array<{ id: string; name: string; pathDisplay: string; rev?: string; size?: number }>> {
    const token = await this.getValidAccessToken();
    const { rootFolder } = this.getConfig();
    const cleanRoot = rootFolder.startsWith('/') ? rootFolder : `/${rootFolder}`;
    const folderPath = `${cleanRoot.replace(/\/+$/, '')}/${matterNumber}`;

    const res = await fetchWithRetry('https://api.dropboxapi.com/2/files/list_folder', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: folderPath, recursive: false }),
    });

    if (res.status === 409) {
      return [];
    }
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw AppError.badRequest(
        `Dropbox list_folder failed (${res.status}): ${data?.error_summary || 'List error'}`,
        'DROPBOX_LIST_FAILED'
      );
    }

    return Array.isArray(data.entries)
      ? data.entries
          .filter((e: any) => e['.tag'] === 'file')
          .map((e: any) => ({
            id: e.id,
            name: e.name,
            pathDisplay: e.path_display || e.path_lower,
            rev: e.rev,
            size: e.size,
          }))
      : [];
  }

  /**
   * Downloads a file from Dropbox using `/2/files/download`.
   */
  static async downloadDocument(pathOrId: string): Promise<{ buffer: Buffer; metadata: any }> {
    const token = await this.getValidAccessToken();
    const asciiSafeArg = JSON.stringify({ path: pathOrId }).replace(/[\u007f-\uffff]/g, (c) =>
      '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4)
    );

    const res = await fetchWithRetry('https://content.dropboxapi.com/2/files/download', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Dropbox-API-Arg': asciiSafeArg,
      },
    });

    if (!res.ok) {
      const err: any = await res.json().catch(() => ({}));
      throw AppError.badRequest(
        `Dropbox download failed (${res.status}): ${err?.error_summary || 'Download error'}`,
        'DROPBOX_DOWNLOAD_FAILED'
      );
    }

    const resultHeader = res.headers.get('dropbox-api-result');
    let metadata: any = null;
    if (resultHeader) {
      try {
        metadata = JSON.parse(resultHeader);
      } catch {
        metadata = null;
      }
    }
    const arrayBuffer = await res.arrayBuffer();
    return { buffer: Buffer.from(arrayBuffer), metadata };
  }
}
