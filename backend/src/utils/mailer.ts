/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Transactional Email Delivery Service (SMTP via Nodemailer + M365 Graph Fallback)
 */

import nodemailer, { Transporter } from 'nodemailer';
import { logger } from './logger.js';
import { IntegrationsService } from '../modules/integrations/integrations.service.js';
import { OAuthTokenVaultService } from '../modules/integrations/oauth-token-vault.service.js';
import { M365GraphService } from '../modules/integrations/m365-graph.service.js';

export interface SendEmailInput {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface SendEmailResult {
  sent: boolean;
  provider: 'smtp' | 'm365' | 'none';
  messageId?: string;
  error?: string;
}

function escapeHtml(input: string): string {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export class MailerService {
  private static testTransporter: Transporter | null = null;

  static setTransporterForTesting(transporter: Transporter | null): void {
    this.testTransporter = transporter;
  }

  static isConfigured(): boolean {
    if (this.testTransporter) return true;
    try {
      IntegrationsService.loadSavedConfigurations();
    } catch {
      // Ignore vault load issues during config check
    }
    if ((process.env.SMTP_HOST || '').trim()) return true;
    try {
      return Boolean(OAuthTokenVaultService.getToken('m365')?.accessToken);
    } catch {
      return false;
    }
  }

  private static createSmtpTransporter(): Transporter | null {
    if (this.testTransporter) return this.testTransporter;
    const host = (process.env.SMTP_HOST || '').trim();
    if (!host) return null;

    const port = Number(process.env.SMTP_PORT || 587);
    const secure = process.env.SMTP_SECURE === 'true' || port === 465;
    const user = (process.env.SMTP_USER || '').trim();
    const pass = process.env.SMTP_PASS || '';

    return nodemailer.createTransport({
      host,
      port,
      secure,
      ...(user ? { auth: { user, pass } } : {}),
    });
  }

  static async sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
    // Priority 1: Configured SMTP server (or injected test transporter)
    const transporter = this.createSmtpTransporter();
    if (transporter) {
      try {
        const from =
          (process.env.SMTP_FROM || '').trim() ||
          (process.env.SMTP_USER || '').trim() ||
          'no-reply@utahslawyers.com';

        const info = await transporter.sendMail({
          from,
          to: input.to,
          subject: input.subject,
          text: input.text,
          html: input.html,
        });

        return {
          sent: true,
          provider: 'smtp',
          messageId: info?.messageId,
        };
      } catch (err: any) {
        logger.warn('SMTP email dispatch failed', { error: err?.message || 'SMTP_ERROR' });
        return {
          sent: false,
          provider: 'smtp',
          error: err?.message || 'SMTP dispatch failed',
        };
      }
    }

    // Priority 2: Connected Microsoft 365 Outlook integration
    try {
      IntegrationsService.loadSavedConfigurations();
      const m365Token = OAuthTokenVaultService.getToken('m365');
      if (m365Token?.accessToken) {
        await M365GraphService.sendOutlookEmail({
          to: [input.to],
          subject: input.subject,
          bodyText: input.text,
          bodyHtml: input.html,
        });
        return { sent: true, provider: 'm365' };
      }
    } catch (err: any) {
      logger.warn('M365 Outlook email dispatch failed', { error: err?.message || 'M365_ERROR' });
      return {
        sent: false,
        provider: 'm365',
        error: err?.message || 'M365 Outlook dispatch failed',
      };
    }

    // Priority 3: Neither SMTP nor M365 configured — fail safely without exposing tokens
    logger.warn('EMAIL_DELIVERY_NOT_CONFIGURED: Configure SMTP_HOST/SMTP_USER/SMTP_PASS or Microsoft 365 OAuth to dispatch emails.');
    return {
      sent: false,
      provider: 'none',
      error: 'No SMTP or Microsoft 365 mail provider configured',
    };
  }

  static async sendPasswordResetEmail(params: {
    to: string;
    userName: string;
    resetUrl: string;
  }): Promise<SendEmailResult> {
    const safeName = escapeHtml(params.userName || 'Team Member');
    const safeUrl = escapeHtml(params.resetUrl);
    const subject = 'Heugly & Bludworth LegalPro — Password Reset Request';

    const text = [
      `Hello ${params.userName || 'Team Member'},`,
      '',
      'We received a request to reset your password for your Heugly & Bludworth LegalPro staff account.',
      'Use the single-use link below within 1 hour to set a new password:',
      '',
      params.resetUrl,
      '',
      'If you did not request this password reset, you can safely ignore this email.',
    ].join('\n');

    const html = `
      <div style="font-family: Georgia, 'Times New Roman', serif; color: #06244B; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #D9D6CF; border-radius: 8px; background: #ffffff;">
        <h2 style="margin: 0 0 12px; font-size: 20px; color: #06244B;">Heugly &amp; Bludworth — Password Reset</h2>
        <p style="font-family: Arial, sans-serif; font-size: 14px; color: #202A35; line-height: 1.6;">
          Hello ${safeName},
        </p>
        <p style="font-family: Arial, sans-serif; font-size: 14px; color: #202A35; line-height: 1.6;">
          We received a request to reset the password for your LegalPro account. Click the button below to choose a new password. This link expires in <strong>1 hour</strong> and can only be used once.
        </p>
        <div style="margin: 24px 0;">
          <a href="${safeUrl}" style="display: inline-block; background-color: #9A3B26; color: #ffffff; text-decoration: none; font-family: Arial, sans-serif; font-size: 14px; font-weight: bold; padding: 12px 20px; border-radius: 6px;">
            Reset Your Password
          </a>
        </div>
        <p style="font-family: Arial, sans-serif; font-size: 12px; color: #667085; line-height: 1.5; word-break: break-all;">
          If the button does not work, copy and paste this link into your browser:<br />
          ${safeUrl}
        </p>
        <hr style="border: none; border-top: 1px solid #E4E7EC; margin: 20px 0;" />
        <p style="font-family: Arial, sans-serif; font-size: 12px; color: #667085;">
          If you did not request a password reset, please ignore this message or notify your firm administrator.
        </p>
      </div>
    `;

    return this.sendEmail({
      to: params.to,
      subject,
      text,
      html,
    });
  }
}
