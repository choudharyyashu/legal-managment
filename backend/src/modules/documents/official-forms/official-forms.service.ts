/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Official USCIS and bankruptcy court forms of one matter.
 */

import crypto from 'crypto';
import fs from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';
import { prisma } from '../../../config/database.js';
import { AppError } from '../../../errors/AppError.js';
import { createAuditLog } from '../../../utils/auditLogger.js';
import { AuthenticatedUser } from '../../auth/auth.types.js';
import { MatterService } from '../../matters/matter.service.js';
import { DocumentService } from '../document.service.js';
import { factLabel, Facts, MatterFacts, matterFacts } from './form-facts.js';
import { fillForm } from './form-filler.js';
import { FORMS_CHECKED_ON, OFFICIAL_FORMS, OfficialForm } from './form-library.js';

const names = (field: string | string[]): string[] => (Array.isArray(field) ? field : [field]);

export class OfficialFormsService {
  static async list(matterId: string, user: AuthenticatedUser) {
    const matter = await MatterService.getMatterByIdOrNumber(matterId, user);
    const forms = OFFICIAL_FORMS.filter((f) => f.practiceAreaId === matter.practiceAreaId);
    const saved = forms.length
      ? await prisma.document.findMany({
          where: { matterId: matter.id, title: { in: forms.map((f) => this.titleOf(f)) } },
          select: { id: true, documentCode: true, title: true, currentVersion: true },
          orderBy: { createdAt: 'asc' },
        })
      : [];
    return {
      checkedOn: FORMS_CHECKED_ON,
      forms: forms.map((f) => ({ ...this.describe(f), document: saved.find((d) => d.title === this.titleOf(f)) || null })),
    };
  }

  /** What would be printed, for a person to check, correct and complete. */
  static async preview(matterId: string, key: string, user: AuthenticatedUser) {
    const { form, data } = await this.load(matterId, key, user);
    return {
      ...this.describe(form),
      checkedOn: FORMS_CHECKED_ON,
      people: this.rolesOf(form)
        .filter((role) => data.people[role])
        .map((role) => `${factLabel(`${role}.name`).split(':')[0]}: ${data.people[role]}`),
      facts: this.factsOf(form).map((fact) => ({ fact, label: factLabel(fact), value: data.facts[fact] || '' })),
      entries: this.entriesOf(form, data),
      toPlace: this.leftOver(form, data),
      notes: data.notes.filter((n) => this.rolesOf(form).some((role) => n.startsWith(factLabel(`${role}.name`).split(':')[0])) || /^(More than|No bene|This looks|The saved A)/.test(n)),
    };
  }

  /**
   * Fills the form and stores it with the matter's documents. A form filled in again becomes a new version of the same
   * document. `answers` are what the person typed or corrected; they are printed, and not written to the records.
   */
  static async fill(
    input: { matterId: string; key: string; answers?: Facts },
    user: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string } = {}
  ) {
    const { form, data, matter } = await this.load(input.matterId, input.key, user);
    const known = new Set(this.factsOf(form));
    const unknown = Object.keys(input.answers || {}).find((k) => !known.has(k));
    if (unknown) throw AppError.badRequest(`Form ${form.number} does not ask for '${unknown}'.`, 'UNKNOWN_FORM_FACT');

    const facts: Facts = { ...data.facts };
    for (const [k, v] of Object.entries(input.answers || {})) facts[k] = v.trim();

    const values = this.valuesFor(form, facts, data);
    const result = await fillForm(await this.readBlank(form), values);

    const title = this.titleOf(form);
    const actor = { userId: user.id, userRole: user.role, ...context };
    const fileName = `${form.key.toUpperCase()}_${matter.matterNumber}.pdf`;
    const revisionNotes = `Official form ${form.number}, edition ${form.edition}. ${result.filled.length} fields filled in from the matter; the rest is open. Not reviewed.`;
    const existing = await prisma.document.findFirst({ where: { matterId: matter.id, title }, select: { id: true }, orderBy: { createdAt: 'asc' } });
    const documentId = existing
      ? existing.id
      : (
          await DocumentService.createDocument(
            { matterId: matter.id, clientId: matter.clientId, title, category: form.practiceAreaId === 'pa-bk' ? 'Bankruptcy' : 'Immigration', isPrivileged: false } as any,
            actor,
            user
          )
        ).id;
    const version = await DocumentService.uploadVersion(documentId, { fileName, fileType: 'application/pdf', revisionNotes } as any, actor, result.pdf, user);

    const missing = [...known].filter((k) => !facts[k]).map(factLabel);
    await createAuditLog({
      userId: user.id,
      userRole: user.role,
      action: 'OFFICIAL_FORM_FILLED',
      resourceType: 'DOCUMENT',
      resourceId: documentId,
      // Which facts were typed by hand, never what they say.
      details: { form: form.number, edition: form.edition, version: version.versionLabel, fields: result.filled.length, typedFacts: Object.keys(input.answers || {}) },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    return {
      documentId,
      title,
      versionLabel: version.versionLabel,
      fileName,
      filledCount: result.filled.length,
      missing,
      notPrinted: result.refused.map((r) => ({ label: this.labelOf(form, r.field), reason: r.reason })),
      toPlace: this.leftOver(form, data),
    };
  }

  /** Field name -> what is printed there. */
  static valuesFor(form: OfficialForm, facts: Facts, data: MatterFacts): Map<string, string | true> {
    const values = new Map<string, string | true>();
    for (const [fact, field] of Object.entries(form.fields)) if (facts[fact]) names(field).forEach((n) => values.set(n, facts[fact]));
    for (const c of form.checks || []) if (facts[c.fact] === c.is) values.set(c.field, true);
    for (const { list, slots } of form.rows || []) {
      (data.rows[list] || []).slice(0, slots.length).forEach((row, i) => {
        for (const [part, field] of Object.entries(slots[i])) if (row[part]) values.set(field, part === 'hasExempt' ? true : row[part]);
      });
    }
    return values;
  }

  static async readBlank(form: OfficialForm): Promise<Buffer> {
    const file = ['assets', path.join('backend', 'assets')].map((d) => path.resolve(process.cwd(), d, 'official-forms', `${form.key}.pdf`)).find((p) => existsSync(p));
    if (!file) throw AppError.internal(`The blank form ${form.number} is missing on the server.`, 'OFFICIAL_FORM_MISSING');
    const blank = await fs.readFile(file);
    if (crypto.createHash('sha256').update(blank).digest('hex') !== form.sha256) {
      throw AppError.internal(`The blank form ${form.number} on the server is not the file that was checked.`, 'OFFICIAL_FORM_CHANGED');
    }
    return blank;
  }

  private static async load(matterId: string, key: string, user: AuthenticatedUser) {
    const { id } = await MatterService.getMatterByIdOrNumber(matterId, user);
    const matter: any = await prisma.matter.findUnique({
      where: { id },
      select: {
        id: true,
        matterNumber: true,
        clientId: true,
        practiceAreaId: true,
        client: { select: { name: true, clientType: true, email: true, phone: true, address: true } },
        responsibleAttorney: { select: { name: true, email: true, phone: true } },
        bankruptcyCase: { include: { creditors: { orderBy: { creditorName: 'asc' } }, schedules: { orderBy: { createdAt: 'asc' } } } },
        immigrationCase: { include: { parties: { orderBy: { createdAt: 'asc' } } } },
      },
    });
    const form = OFFICIAL_FORMS.find((f) => f.key === key.toLowerCase() && f.practiceAreaId === matter?.practiceAreaId);
    if (!form) throw AppError.notFound('Official form for the practice area of this matter', 'OFFICIAL_FORM_NOT_FOUND');
    if (form.practiceAreaId === 'pa-bk' && !matter.bankruptcyCase) throw AppError.badRequest('Save the bankruptcy case details first.', 'CASE_DETAILS_MISSING');
    if (form.practiceAreaId === 'pa-imm' && !matter.immigrationCase) throw AppError.badRequest('Save the immigration case details first.', 'CASE_DETAILS_MISSING');
    if (/corp|company|business|entity|llc|partnership/i.test(matter.bankruptcyCase?.debtorType || '')) {
      throw AppError.badRequest('These are the forms for individuals. A company files the 200-series forms, which are not in the system.', 'FORM_FOR_INDIVIDUALS');
    }
    const firm = await prisma.firmSetting.findUnique({ where: { id: 'default' } });
    return { form, matter, data: matterFacts(matter, firm) };
  }

  private static titleOf(form: OfficialForm): string {
    return `Official Form ${form.number}: ${form.title}`;
  }

  private static describe(f: OfficialForm) {
    return { key: f.key, catalogId: f.catalogId, number: f.number, title: f.title, edition: f.edition, page: f.page, note: f.note || null };
  }

  private static factsOf(form: OfficialForm): string[] {
    return [...new Set([...(form.checks || []).map((c) => c.fact), ...Object.keys(form.fields)])];
  }

  private static rolesOf(form: OfficialForm): string[] {
    return [...new Set(this.factsOf(form).map((f) => f.split('.')[0]))];
  }

  private static entriesOf(form: OfficialForm, data: MatterFacts): number {
    return (form.rows || []).reduce((n, r) => n + Math.min(r.slots.length, (data.rows[r.list] || []).length), 0);
  }

  /** Saved entries this form asks for that a person has to put on it, or on a second copy of it. */
  private static leftOver(form: OfficialForm, data: MatterFacts): string[] {
    const beyond = (form.rows || []).flatMap((r) => (data.rows[r.list] || []).slice(r.slots.length).map((row) => `${row.name || row.description}: no line left on the form`));
    return [...beyond, ...(data.toPlace[form.key] || [])];
  }

  private static labelOf(form: OfficialForm, field: string): string {
    const fact = Object.entries(form.fields).find(([, f]) => names(f).includes(field))?.[0];
    return fact ? factLabel(fact) : field;
  }
}
