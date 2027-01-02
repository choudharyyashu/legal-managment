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
import { saveFormData } from '../../bankruptcy/bankruptcy-form-data.js';
import { isAsked, longestAnswer, questionFor, questionsOf } from './bankruptcy-questions.js';
import { bankruptcyValues, FormValues, page } from './bankruptcy-values.js';
import { isCompany } from './company-lines.js';
import { attachmentPdf } from './chapter13-plan.js';
import { FieldValue, fillForm } from './form-filler.js';
import { saveAnswers, splitNotes } from '../../immigration/immigration-form-data.js';
import { formSheet } from './form-sheet.js';
import { blockFacts, checkedAnswers, continuationPdf, immigrationValues, ImmigrationValues, labelFor, mergedFacts, missingOf, profileOf, recordBehind, withoutPrivate } from './immigration-forms.js';
import { derive, has } from './immigration-profile.js';
import { FORMS_CHECKED_ON, OFFICIAL_FORMS, OfficialForm } from './form-library.js';

const names = (field: string | string[]): string[] => (Array.isArray(field) ? field : [field]);

const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;
const todayIso = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Denver' });

/** Why this edition may no longer be filed, or an empty string. */
export function editionProblem(form: OfficialForm, today = todayIso()): string {
  const s = form.superseded;
  return s && day(today) >= day(s.on) ? `Form ${form.number}: from ${s.on} the agency accepts only edition ${s.by}, and the program holds edition ${form.edition}. The form is not made until the new edition is in the program.` : '';
}

/** A hint when nobody has compared the editions for a month. */
export function editionWarning(area: OfficialForm['practiceAreaId'], today = todayIso()): string | null {
  const age = day(today) - day(FORMS_CHECKED_ON[area]);
  return age > 30 ? `The editions were last compared with the agency's pages ${age} days ago. Compare the edition before filing.` : null;
}

/** Individuals and companies file different bankruptcy forms. */
export const fits = (form: OfficialForm, debtorType: unknown): boolean => form.practiceAreaId !== 'pa-bk' || form.debtor === 'any' || (form.debtor === 'company') === isCompany(debtorType);

export class OfficialFormsService {
  static async list(matterId: string, user: AuthenticatedUser) {
    const matter = await MatterService.getMatterByIdOrNumber(matterId, user);
    const bankruptcy = matter.practiceAreaId === 'pa-bk' ? await prisma.bankruptcyCase.findFirst({ where: { matterId: matter.id }, select: { debtorType: true } }) : null;
    const forms = OFFICIAL_FORMS.filter((f) => f.practiceAreaId === matter.practiceAreaId && fits(f, bankruptcy?.debtorType));
    const saved = forms.length
      ? await prisma.document.findMany({
          where: { matterId: matter.id, title: { in: forms.map((f) => this.titleOf(f)) } },
          select: { id: true, documentCode: true, title: true, currentVersion: true },
          orderBy: { createdAt: 'asc' },
        })
      : [];
    return {
      checkedOn: FORMS_CHECKED_ON[matter.practiceAreaId === 'pa-imm' ? 'pa-imm' : 'pa-bk'],
      forms: forms.map((f) => ({ ...this.describe(f), document: saved.find((d) => d.title === this.titleOf(f)) || null })),
    };
  }

  /** What would be printed, for a person to check, correct and complete. */
  static async preview(matterId: string, key: string, user: AuthenticatedUser) {
    const { form, data } = await this.load(matterId, key, user);
    if (data.immigration) return this.previewImmigration(form, data);
    return {
      ...this.describe(form),
      checkedOn: FORMS_CHECKED_ON[form.practiceAreaId],
      people: this.rolesOf(form)
        .filter((role) => data.people[role])
        .map((role) => `${factLabel(`${role}.name`).split(':')[0]}: ${data.people[role]}`),
      facts: this.factsOf(form).map((fact) => {
        const asked = questionFor(fact);
        return {
          fact,
          label: factLabel(fact),
          value: data.facts[fact] || '',
          // Kept with the case; everything else typed on a form is printed there only.
          kept: Boolean(asked && !asked.private),
          ...(asked ? { group: asked.group, options: asked.options, when: asked.when, maxLength: longestAnswer(asked) } : {}),
        };
      }),
      entries: this.entriesOf(form, data),
      toPlace: this.build(form, data.facts, data).open,
      notes: data.notes.filter((n) => this.rolesOf(form).some((role) => n.startsWith(factLabel(`${role}.name`).split(':')[0])) || /^(More than|No bene|This looks|The saved A)/.test(n)),
    };
  }

  /** The same for a USCIS form: the questions about each person, then the questions of this form alone, part by part. */
  private static previewImmigration(form: OfficialForm, data: MatterFacts) {
    const { sheet, source } = data.immigration!;
    const derived = derive(data.facts);
    const roles = new Set<string>();
    const shared = profileOf(sheet)
      // An entry of a list appears once it is used; the questionnaire adds entries.
      .filter((q) => !q.entry || has(data.facts, q.entry) || (q.entry.endsWith('.home') && data.facts[`${q.role}.homeSame`] === 'no'))
      .map((q) => {
        roles.add(q.role);
        const value = data.facts[q.fact] || '';
        return {
          fact: q.fact, label: labelFor(q.fact), value, kept: !q.private, group: `${labelFor(q.fact).split(/[:,]/)[0]}`, maxLength: 200,
          ...(q.options ? { options: q.options.map(([v, en]) => [v, en]) } : {}),
          ...(source[q.fact] ? { source: source[q.fact] } : {}),
          // Filled in from other answers, for example the sponsor who is also the petitioner.
          ...(!value && derived[q.fact] ? { derived: derived[q.fact] } : {}),
        };
      });
    const own = sheet.questions.map((q) => ({ fact: q.fact, label: q.label, value: data.facts[q.fact] || '', kept: !q.private, group: q.group, page: q.page, maxLength: q.maxLength, ...(q.options ? { options: q.options } : {}) }));
    const blocks = blockFacts(form.key).map((b) => ({ ...b, value: data.facts[b.fact] || '', kept: true }));
    return {
      ...this.describe(form),
      checkedOn: FORMS_CHECKED_ON[form.practiceAreaId],
      people: [...roles].filter((r) => data.people[r]).map((r) => `${factLabel(`${r}.name`).split(':')[0]}: ${data.people[r]}`),
      facts: [...shared, ...own, ...blocks],
      states: true,
      signatures: sheet.signatures.length,
      entries: 0,
      toPlace: this.build(form, data.facts, data).open,
      notes: data.notes,
    };
  }

  /**
   * Fills the form and stores it with the matter's documents. A form filled in again becomes a new version of the same
   * document. Answers to the form's questions are kept with the case when the person may edit it; corrections of saved
   * records are only printed.
   */
  static async fill(
    input: { matterId: string; key: string; answers?: Facts },
    user: AuthenticatedUser,
    context: { ipAddress?: string; userAgent?: string } = {}
  ) {
    const { form, data, matter } = await this.load(input.matterId, input.key, user);
    if (data.immigration) return this.fillImmigration(form, data, matter, input.answers || {}, user, context);
    const known = new Set(this.factsOf(form));
    const unknown = Object.keys(input.answers || {}).find((k) => !known.has(k));
    if (unknown) throw AppError.badRequest(`Form ${form.number} does not ask for '${unknown}'.`, 'UNKNOWN_FORM_FACT');

    const facts: Facts = { ...data.facts };
    const tooLong = Object.entries(input.answers || {}).find(([k, v]) => v.length > longestAnswer(questionFor(k)));
    if (tooLong) throw AppError.badRequest(`The answer “${questionFor(tooLong[0])?.label || tooLong[0]}” is too long.`, 'ANSWER_TOO_LONG');
    for (const [k, v] of Object.entries(input.answers || {})) facts[k] = v.trim();
    const kept = Object.fromEntries(Object.entries(input.answers || {}).filter(([k]) => questionFor(k) && !questionFor(k)!.private));
    const mayKeep = (user.permissions || []).includes('matters:edit');
    if (Object.keys(kept).length && mayKeep) await saveFormData(matter.id, { facts: kept }, user);
    const { files: _files, ...made } = await this.make(form, facts, data, matter, user, context, Object.keys(input.answers || {}));
    return {
      ...made,
      answersKept: Object.keys(kept).length ? mayKeep : null,
      missing: this.missingOf(form, facts),
    };
  }

  private static async fillImmigration(form: OfficialForm, data: MatterFacts, matter: any, answers: Facts, user: AuthenticatedUser, context: { ipAddress?: string; userAgent?: string }) {
    const { sheet, records } = data.immigration!;
    const { facts, kept, problem } = checkedAnswers(answers, sheet.questions, form.key);
    if (problem) throw AppError.badRequest(`Form ${form.number}: ${problem}.`, 'FORM_ANSWER_REFUSED');
    const mayKeep = (user.permissions || []).includes('matters:edit');
    if (Object.keys(kept).length && mayKeep) await saveAnswers(matter.id, kept, (fact) => recordBehind(records, fact), user);
    const all: Facts = { ...data.facts, ...facts };
    for (const k of Object.keys(all)) if (!all[k]) delete all[k];
    const { files: _files, ...made } = await this.make(form, all, data, matter, user, context, Object.keys(answers));
    const missing = missingOf(sheet, all);
    return { ...made, answersKept: Object.keys(kept).length ? mayKeep : null, missing: missing.unanswered, unknown: missing.unknown, notApplicable: missing.notApplicable, signatures: sheet.signatures.length };
  }

  /** Fills the blank, with further copies for entries that do not fit, and stores each. */
  static async make(form: OfficialForm, facts: Facts, data: MatterFacts, matter: any, user: AuthenticatedUser, context: { ipAddress?: string; userAgent?: string }, typedFacts: string[] = []) {
    const blocked = editionProblem(form);
    if (blocked) throw new AppError(blocked, 409, 'EDITION_NOT_SUPPORTED');
    const blank = await this.readBlank(form);
    const copies = this.copiesOf(form, data);
    const saved: Array<{ documentId: string | null; title: string; versionLabel: string | null; fileName: string; pdf: Buffer; filled: number }> = [];
    const notPrinted: Array<{ label: string; reason: string }> = [];
    const open = new Set<string>();
    let handed: Buffer | null = null;
    for (let copy = 0; copy < copies; copy++) {
      const built = this.build(form, facts, data, copy, copy === copies - 1);
      const result = await fillForm(blank, built.values, built.prints);
      built.open.forEach((o) => open.add(o));
      notPrinted.push(...result.refused.map((r) => ({ label: built.labels.get(r.field) || this.labelOf(form, r.field), reason: r.reason })));
      const title = this.titleOf(form) + (copy ? ` (continuation ${copy})` : '');
      const fileName = `${form.key.toUpperCase()}${copy ? `_continuation_${copy}` : ''}_${matter.matterNumber}.pdf`;
      const filled = result.filled.length + built.prints.length;
      // Form 121 carries full Social Security numbers, so neither the file nor its text may reach the document store.
      let keep = result.pdf;
      if (data.immigration) {
        // A Social Security number is in the copy handed out now, not in the one that is stored.
        const open = withoutPrivate(data.immigration.sheet, facts);
        if (Object.keys(open).length < Object.keys(facts).length) {
          keep = (await fillForm(blank, this.build(form, open, data).values)).pdf;
          handed = result.pdf;
        }
      }
      const stored = form.confidential ? null : await this.store(form, title, fileName, keep, filled, matter, user, context);
      saved.push({ documentId: stored?.documentId || null, title, versionLabel: stored?.versionLabel || null, fileName, pdf: result.pdf, filled });
      const extra = (built as Partial<ImmigrationValues>).sheet;
      if (extra?.length) {
        const signer = form.key === 'i-864' ? 'sponsor' : form.key === 'i-864a' ? 'household' : form.key === 'g-28' ? 'client' : ['i-130', 'i-129', 'i-140'].includes(form.key) ? 'petitioner' : form.key === 'i-360' ? 'filer' : 'beneficiary';
        const f = derive(facts);
        const who = [f[`${signer}.given`], f[`${signer}.middle`], f[`${signer}.family`]].filter(Boolean).join(' ') || f[`${signer}.company`] || '';
        const more = { title: `${title} (additional sheet)`, fileName: fileName.replace('.pdf', '_additional_sheet.pdf'), pdf: await continuationPdf(form.number, who, f[`${signer}.alienNumber`] || '', extra) };
        const kept = await this.store(form, more.title, more.fileName, more.pdf, extra.length, matter, user, context);
        saved.push({ documentId: kept.documentId, versionLabel: kept.versionLabel, ...more, filled: 0 });
      }
      if (built.attachments?.length) {
        const pdf = await attachmentPdf([facts['debtor.name'], facts['household.filing'] === 'joint' ? [facts['debtor2.given'], facts['debtor2.family']].filter(Boolean).join(' ') : ''].filter(Boolean).join(' and '), facts['case.number'], built.attachments, `${form.number.replace(/^B /, '')}, ${form.title}`);
        const more = { title: `${title} (attachment)`, fileName: fileName.replace('.pdf', '_attachment.pdf'), pdf };
        const kept = await this.store(form, more.title, more.fileName, pdf, built.attachments.length, matter, user, context);
        saved.push({ documentId: kept.documentId, versionLabel: kept.versionLabel, ...more, filled: 0 });
      }
    }
    await createAuditLog({
      userId: user.id,
      userRole: user.role,
      action: 'OFFICIAL_FORM_FILLED',
      resourceType: 'DOCUMENT',
      resourceId: saved[0].documentId || matter.id,
      // Which facts were typed by hand, never what they say.
      details: { form: form.number, edition: form.edition, version: saved[0].versionLabel, copies, fields: saved.reduce((n, s) => n + s.filled, 0), typedFacts },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });
    const [first, ...more] = saved;
    return {
      documentId: first.documentId,
      title: first.title,
      versionLabel: first.versionLabel,
      fileName: first.fileName,
      filledCount: saved.reduce((n, s) => n + s.filled, 0),
      notPrinted,
      toPlace: [...open],
      continuations: more.map(({ documentId, title, versionLabel, fileName }) => ({ documentId, title, versionLabel, fileName })),
      ...(form.confidential || handed ? { pdfBase64: (handed || first.pdf).toString('base64') } : {}),
      files: saved,
    };
  }

  private static async store(form: OfficialForm, title: string, fileName: string, pdf: Buffer, filled: number, matter: any, user: AuthenticatedUser, context: { ipAddress?: string; userAgent?: string }) {
    const revisionNotes = `Official form ${form.number}, edition ${form.edition}. ${filled} fields filled in from the matter; the rest is open. Not reviewed.`;
    return this.storeFile({ title, fileName, pdf, revisionNotes, category: form.practiceAreaId === 'pa-bk' ? 'Bankruptcy' : 'Immigration' }, matter, user, context);
  }

  /** Stores a PDF with the matter's documents. The same title again becomes the next version; earlier ones stay. */
  static async storeFile(file: { title: string; fileName: string; pdf: Buffer; revisionNotes: string; category: string }, matter: any, user: AuthenticatedUser, context: { ipAddress?: string; userAgent?: string }) {
    const actor = { userId: user.id, userRole: user.role, ...context };
    const { title, fileName, pdf, revisionNotes } = file;
    const existing = await prisma.document.findFirst({ where: { matterId: matter.id, title }, select: { id: true }, orderBy: { createdAt: 'asc' } });
    const documentId = existing
      ? existing.id
      : (
          await DocumentService.createDocument(
            { matterId: matter.id, clientId: matter.clientId, title, category: file.category, isPrivileged: false } as any,
            actor,
            user
          )
        ).id;
    const version = await DocumentService.uploadVersion(documentId, { fileName, fileType: 'application/pdf', revisionNotes } as any, actor, pdf, user);
    return { documentId, versionLabel: version.versionLabel };
  }

  /** Every value of one copy of the form. */
  static build(form: OfficialForm, given: Facts, data: MatterFacts, copy = 0, last = true): FormValues | ImmigrationValues {
    if (data.immigration) return immigrationValues(data.immigration.sheet, given);
    const facts = { ...given };
    if (facts['household.filing'] === 'joint') {
      const second = ['given', 'middle', 'family', 'suffix'].map((k) => facts[`debtor2.${k}`]).filter(Boolean);
      if (facts['debtor2.given'] && facts['debtor2.family']) facts['debtor2.name'] = second.join(' ');
    }
    const values = new Map<string, FieldValue>();
    for (const [fact, field] of Object.entries(form.fields)) if (facts[fact]) names(field).forEach((n) => values.set(n, facts[fact]));
    for (const c of form.checks || []) if (facts[c.fact] === c.is) values.set(c.field, true);
    const open: string[] = [];
    for (const { list, slots, continuation } of form.rows || []) {
      const rows = data.rows[list] || [];
      for (const { row, slot } of page(rows, slots.length, continuation ?? slots.length, copy)) {
        for (const [part, field] of Object.entries(slots[slot])) if (row[part]) values.set(field, part === 'hasExempt' ? true : row[part]);
      }
      if (continuation === undefined) open.push(...rows.slice(slots.length).map((row) => `${row.name || row.description}: no line left on the form`));
    }
    if (last) open.push(...(data.toPlace[form.key] || []));
    const own = data.bankruptcy ? bankruptcyValues(form.key, facts, data.bankruptcy, copy, last) : null;
    for (const [k, v] of own?.values || []) values.set(k, v);
    return { values, attachments: own?.attachments, prints: own?.prints || [], open: [...new Set([...(own?.open || []), ...open])], labels: own?.labels || new Map() };
  }

  /** What the form asks and nobody has saved. An income line of a complete list is $0, not unanswered. */
  static missingOf(form: OfficialForm, facts: Facts): string[] {
    return this.factsOf(form)
      .filter((k) => !facts[k] && !(facts['cmi.complete'] === 'yes' && /^cmi\d\./.test(k)) && (!questionFor(k) || isAsked(questionFor(k)!, facts)))
      .map(factLabel);
  }

  /** How many copies of the form the saved entries need. */
  static copiesOf(form: OfficialForm, data: MatterFacts): number {
    const needed = (form.rows || []).map(({ list, slots, continuation }) => {
      const extra = (data.rows[list] || []).length - slots.length;
      return continuation === undefined || extra <= 0 ? 1 : 1 + Math.ceil(extra / (slots.length - continuation));
    });
    return Math.max(1, ...needed);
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

  /** Reads the matter for one form; 'petition' is the petition that fits the debtor. */
  static async load(matterId: string, asked: string, user: AuthenticatedUser) {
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
        bankruptcyCase: { include: { creditors: { orderBy: { creditorName: 'asc' } }, schedules: { orderBy: { createdAt: 'asc' } }, chapter13Plan: true } },
        immigrationCase: { include: { parties: { orderBy: { createdAt: 'asc' } } } },
      },
    });
    const company = isCompany(matter?.bankruptcyCase?.debtorType);
    const key = asked === 'petition' ? (company ? 'b201' : 'b101') : asked;
    const form = OFFICIAL_FORMS.find((f) => f.key === key.toLowerCase() && f.practiceAreaId === matter?.practiceAreaId);
    if (!form) throw AppError.notFound('Official form for the practice area of this matter', 'OFFICIAL_FORM_NOT_FOUND');
    if (form.practiceAreaId === 'pa-bk' && !matter.bankruptcyCase) throw AppError.badRequest('Save the bankruptcy case details first.', 'CASE_DETAILS_MISSING');
    if (form.practiceAreaId === 'pa-imm' && !matter.immigrationCase) throw AppError.badRequest('Save the immigration case details first.', 'CASE_DETAILS_MISSING');
    if (!fits(form, matter.bankruptcyCase?.debtorType)) {
      if (company) throw AppError.badRequest(`Form ${form.number} is for individuals. A company files the 200-series forms.`, 'FORM_FOR_INDIVIDUALS');
      throw AppError.badRequest(`Form ${form.number} is for a company. The debtor of this case is saved as an individual.`, 'FORM_FOR_COMPANIES');
    }
    const firm = await prisma.firmSetting.findUnique({ where: { id: 'default' } });
    const data = matterFacts(matter, firm);
    if (form.practiceAreaId === 'pa-imm') await this.addAnswers(form, matter, data);
    return { form, matter, data };
  }

  /** Puts the answers of the questionnaire and of the forms beside the records, and reads the blank. */
  static async addAnswers(form: OfficialForm, matter: any, data: MatterFacts): Promise<void> {
    const records = data.immigration?.records || { ...data.facts };
    const { answers, old } = splitNotes(matter.immigrationCase.notes);
    const merged = mergedFacts({ ...data, facts: records }, answers, old);
    Object.assign(data, { facts: merged.facts, notes: data.immigration ? data.notes : merged.notes });
    data.immigration = { records, source: merged.source, sheet: await formSheet(form.key, () => this.readBlank(form)) };
  }

  private static titleOf(form: OfficialForm): string {
    return `Official Form ${form.number}: ${form.title}`;
  }

  private static describe(f: OfficialForm) {
    return { key: f.key, catalogId: f.catalogId, number: f.number, title: f.title, edition: f.edition, page: f.page, note: f.note || null, confidential: Boolean(f.confidential), blocked: editionProblem(f) || null, warning: editionWarning(f.practiceAreaId) };
  }

  private static factsOf(form: OfficialForm): string[] {
    const asked = form.practiceAreaId === 'pa-bk' ? questionsOf(form.key).map((x) => x.fact) : [];
    return [...new Set([...(form.checks || []).map((c) => c.fact), ...Object.keys(form.fields), ...asked])];
  }

  private static rolesOf(form: OfficialForm): string[] {
    return [...new Set(this.factsOf(form).map((f) => f.split('.')[0]))];
  }

  private static entriesOf(form: OfficialForm, data: MatterFacts): number {
    return (form.rows || []).reduce((n, r) => n + (data.rows[r.list] || []).length, 0);
  }

  private static labelOf(form: OfficialForm, field: string): string {
    const fact = Object.entries(form.fields).find(([, f]) => names(f).includes(field))?.[0];
    return fact ? factLabel(fact) : field;
  }
}
